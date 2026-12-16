-- Terms v2 (D39) and database-level terms integrity (Prompt 12A). Forward-only: 0001 and 0002 are
-- untouched. Existing version 1 snapshots stay exactly as stored and remain verifiable; only NEW
-- snapshots must be version 2, and the database now re-derives every committed economic field
-- from the collection, asset, factory and rate rows instead of trusting the supplied document.

do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'terms_snapshots'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%version%';
  if c is not null then execute format('alter table terms_snapshots drop constraint %I', c); end if;
end $$;
alter table terms_snapshots add constraint terms_snapshots_version_check check (version in ('1', '2'));

create function keo_terms_snapshot_guard() returns trigger language plpgsql as $$
declare
  t jsonb;
  c collections%rowtype;
  a assets%rowtype;
  f factories%rowtype;
  r rate_snapshots%rowtype;
  rec record;
  n numeric;
  d numeric;
begin
  if new.version <> '2' then
    raise exception 'terms version % is read-only: new terms use version 2', new.version
      using errcode = 'restrict_violation';
  end if;
  begin
    t := new.canonical::jsonb;
  exception when others then
    raise exception 'terms are not valid JSON' using errcode = 'check_violation';
  end;
  if jsonb_typeof(t) is distinct from 'object'
     or (select count(*) from jsonb_object_keys(t)) <> 22
     or not (t ?& array['amount_base','blinding','deadline','entered_currency','entered_decimals','entered_minor',
        'expected_members','factory','goal_base','network','rate_captured_at','rate_decimals','rate_direction',
        'rate_micro','rate_source','rounding','salt','settlement_decimals','title','token','type','v'])
     or exists (select 1 from jsonb_each(t) e where jsonb_typeof(e.value) <> 'string') then
    raise exception 'terms document has the wrong shape' using errcode = 'check_violation';
  end if;

  select * into c from collections where id = new.collection_id;
  if not found or c.state <> 'draft' or c.terms_snapshot_id is not null then
    raise exception 'terms can only be frozen once, from the draft stage' using errcode = 'restrict_violation';
  end if;
  select * into a from assets where id = c.asset_id;
  select * into f from factories where id = c.factory_id;
  select * into r from rate_snapshots where id = c.rate_snapshot_id;
  if r.currency::text <> c.entered_currency::text then
    raise exception 'rate currency differs from the entry currency' using errcode = 'check_violation';
  end if;

  for rec in select * from (values
    ('v', '2'),
    ('network', case c.network::text when 'testnet' then 'Test SDF Network ; September 2015' end),
    ('factory', f.contract_id),
    ('token', a.contract_id),
    ('type', c.type),
    ('amount_base', coalesce(c.settlement_amount_base, 0)::text),
    ('goal_base', coalesce(c.goal_base, 0)::text),
    ('expected_members', c.expected_members::text),
    ('deadline', c.deadline_unix::text),
    ('title', normalize(c.title, NFC)),
    ('settlement_decimals', a.decimals::text),
    ('entered_minor', coalesce(c.entered_amount_minor, 0)::text),
    ('entered_decimals', '2'),
    ('entered_currency', c.entered_currency::text),
    ('rate_micro', r.per_unit_micro::text),
    ('rate_decimals', '6'),
    ('rate_direction', 'entered_currency_per_settlement_unit'),
    ('rate_source', r.source),
    ('rate_captured_at', to_char(r.captured_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
    ('rounding', r.rounding_policy)
  ) as x(k, v) loop
    if t ->> rec.k is distinct from rec.v then
      raise exception 'terms.% differs from the collection', rec.k using errcode = 'check_violation';
    end if;
  end loop;

  if t ->> 'salt' !~ '^[0-9a-f]{64}$' or t ->> 'blinding' !~ '^[0-9a-f]{64}$' or t ->> 'salt' = t ->> 'blinding' then
    raise exception 'salt and blinding must be distinct 32-byte hex values' using errcode = 'check_violation';
  end if;
  if r.rounding_policy <> 'required-ceil-contribution-half-up-v1' then
    raise exception 'unsupported rounding policy' using errcode = 'check_violation';
  end if;

  -- The required amount must be exactly what the entry and rate imply (ceiling, D08).
  if c.type = 'flexible' then
    if coalesce(c.entered_amount_minor, 0) <> 0 then
      raise exception 'a flexible collection has no required amount' using errcode = 'check_violation';
    end if;
  else
    n := c.entered_amount_minor::numeric * power(10::numeric, a.decimals) * 1000000;
    d := 100::numeric * r.per_unit_micro;
    if c.settlement_amount_base is null or div(n + d - 1, d) <> c.settlement_amount_base then
      raise exception 'settlement amount does not match entry and rate' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger terms_snapshots_guard before insert on terms_snapshots
  for each row execute function keo_terms_snapshot_guard();

-- The collection row and its snapshot must agree on hash and public salt, whatever order they
-- were written in (checked at commit, so a single transaction may insert the snapshot first).
create function keo_collection_terms_link() returns trigger language plpgsql as $$
declare s terms_snapshots%rowtype;
begin
  if new.terms_snapshot_id is null then
    if new.terms_hash is not null or new.salt is not null then
      raise exception 'terms hash without a snapshot' using errcode = 'check_violation';
    end if;
    return null;
  end if;
  select * into s from terms_snapshots where id = new.terms_snapshot_id;
  if not found or s.collection_id <> new.id or s.terms_hash is distinct from new.terms_hash
     or (s.canonical::jsonb) ->> 'salt' is distinct from new.salt then
    raise exception 'collection and terms snapshot disagree' using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger collections_terms_link after insert or update on collections
  deferrable initially deferred for each row execute function keo_collection_terms_link();
