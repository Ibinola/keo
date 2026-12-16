-- Prompt 12A integrity hardening. Forward-only; never deletes or merges rows. If existing data
-- already violates a new rule the migration stops with a clear message and changes nothing.

-- ------------------------------------------------ treasury uniqueness (NULL demo_session_id)
-- The old UNIQUE(network, address, asset_id, demo_session_id) treats NULLs as distinct, so the
-- same non-demo treasury could be inserted twice.
do $$
declare dup bigint;
begin
  select count(*) into dup from (
    select 1 from treasury_accounts where demo_session_id is null
     group by network, address, asset_id having count(*) > 1) x;
  if dup > 0 then
    raise exception 'migration 0004 stopped: % duplicate non-demo treasury account group(s) exist; resolve them manually (no rows were changed)', dup;
  end if;
end $$;
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'treasury_accounts'::regclass and contype = 'u' loop
    execute format('alter table treasury_accounts drop constraint %I', c);
  end loop;
end $$;
create unique index treasury_accounts_global_idx on treasury_accounts(network, address, asset_id)
  where demo_session_id is null;
create unique index treasury_accounts_session_idx on treasury_accounts(network, address, asset_id, demo_session_id)
  where demo_session_id is not null;

-- ------------------------------------------------ transaction request identity
-- Identity is the complete authoritative context, not just the intent text. Rows created before
-- this migration keep context_version 1 and are compared on the columns they always had.
alter table transaction_requests
  add column asset_id uuid references assets(id),
  add column terms_hash hash64,
  add column amount_base base_units,
  add column offer_digest hash64,
  add column context_version smallint not null default 1 check (context_version in (1, 2)),
  add column signed_at timestamptz;

create function keo_tx_request_guard() returns trigger language plpgsql as $$
begin
  if new.idempotency_key is distinct from old.idempotency_key
     or new.actor_user_id is distinct from old.actor_user_id
     or new.collection_id is distinct from old.collection_id
     or new.operation is distinct from old.operation
     or new.network is distinct from old.network
     or new.intent is distinct from old.intent
     or new.intent_hash is distinct from old.intent_hash
     or new.asset_id is distinct from old.asset_id
     or new.terms_hash is distinct from old.terms_hash
     or new.amount_base is distinct from old.amount_base
     or new.offer_digest is distinct from old.offer_digest
     or new.context_version is distinct from old.context_version
     or new.demo_session_id is distinct from old.demo_session_id then
    raise exception 'a transaction request''s identity cannot change' using errcode = 'restrict_violation';
  end if;
  if old.tx_hash is not null and new.tx_hash is distinct from old.tx_hash then
    raise exception 'a transaction hash cannot change' using errcode = 'restrict_violation';
  end if;
  if old.status in ('confirmed','failed','expired','cancelled') and new.status <> old.status then
    raise exception 'transaction request status % is final', old.status using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger transaction_requests_guard before update on transaction_requests
  for each row execute function keo_tx_request_guard();

-- ------------------------------------------------ indexer cursor never moves backwards
create function keo_cursor_guard() returns trigger language plpgsql as $$
begin
  if new.last_ledger < old.last_ledger then
    raise exception 'indexer cursor cannot move to an earlier ledger' using errcode = 'restrict_violation';
  end if;
  if new.last_ledger = old.last_ledger and old.last_event_id is not null and new.last_event_id is null then
    raise exception 'indexer cursor cannot lose its event position' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger indexer_cursors_guard before update on indexer_cursors
  for each row execute function keo_cursor_guard();
