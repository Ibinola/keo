-- Prompt 12B: a treasury grant is confirmed only by its own confirmed transaction request, and
-- final states are final. Forward-only; existing rows are not rewritten. If existing data already
-- breaks the new rule the migration stops and changes nothing.
do $$
declare n bigint;
begin
  select count(*) into n from treasury_grants g
   where g.status = 'confirmed'
     and not exists (select 1 from transaction_requests r where r.id = g.transaction_request_id and r.status = 'confirmed');
  if n > 0 then
    raise exception 'migration 0005 stopped: % confirmed grant(s) lack a confirmed transaction; resolve them manually (no rows were changed)', n;
  end if;
  select count(*) into n from (select 1 from treasury_grants where transaction_request_id is not null
    group by transaction_request_id having count(*) > 1) x;
  if n > 0 then
    raise exception 'migration 0005 stopped: % transaction request(s) linked to several grants (no rows were changed)', n;
  end if;
end $$;

create unique index treasury_grants_request_idx on treasury_grants(transaction_request_id)
  where transaction_request_id is not null;

create function keo_grant_guard() returns trigger language plpgsql as $$
declare r transaction_requests%rowtype;
begin
  if new.treasury_id is distinct from old.treasury_id
     or new.wallet_address is distinct from old.wallet_address
     or new.amount_base is distinct from old.amount_base then
    raise exception 'a grant''s treasury, wallet and amount cannot change' using errcode = 'restrict_violation';
  end if;
  if old.transaction_request_id is not null and new.transaction_request_id is distinct from old.transaction_request_id then
    raise exception 'a grant''s transaction request cannot change' using errcode = 'restrict_violation';
  end if;
  if old.status in ('confirmed','failed') and new.status <> old.status then
    raise exception 'grant status % is final', old.status using errcode = 'restrict_violation';
  end if;
  if new.transaction_request_id is not null then
    select * into r from transaction_requests where id = new.transaction_request_id;
    if not found then
      raise exception 'linked transaction request does not exist' using errcode = 'check_violation';
    end if;
    if new.status = 'confirmed' and r.status <> 'confirmed' then
      raise exception 'a grant is confirmed only by its confirmed transaction' using errcode = 'check_violation';
    end if;
    if new.status = 'failed' and r.status not in ('failed','expired','cancelled') then
      raise exception 'a submitted grant is released only by a final failure' using errcode = 'check_violation';
    end if;
  elsif new.status in ('confirmed','submitted','uncertain') then
    raise exception 'grant status % needs a linked transaction request', new.status using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger treasury_grants_guard before update on treasury_grants
  for each row execute function keo_grant_guard();
