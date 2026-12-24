-- D69: a recipient may accept or revoke again after an attempt that provably did not happen.
-- 0007's guard fixed an acceptance's request and revoke request for good and treated `failed` as
-- final, while the services retry with a new request. So after one failed attempt an offer could
-- not be accepted until it expired, and a retried revocation landed on the network but could not
-- be recorded. Two steps are newly allowed, both only once the old request ended without success:
--   * failed -> pending with a different accept request;
--   * a different revoke request on an acceptance that is still live.
-- Everything else is as in 0007.
create or replace function keo_acceptance_guard() returns trigger language plpgsql as $$
declare r transaction_requests%rowtype; retry boolean := false; revoke_retry boolean := false;
begin
  if tg_op = 'UPDATE' and old.status = 'failed' and new.status = 'pending'
     and new.accept_request_id is not null
     and new.accept_request_id is distinct from old.accept_request_id then
    retry := exists (select 1 from transaction_requests
                      where id = old.accept_request_id
                        and status in ('failed','expired','cancelled'));
  end if;
  if tg_op = 'UPDATE' and old.status = 'confirmed' and old.revoke_request_id is not null
     and new.revoke_request_id is not null then
    revoke_retry := exists (select 1 from transaction_requests
                             where id = old.revoke_request_id
                               and status in ('failed','expired','cancelled'));
  end if;
  if tg_op = 'UPDATE' and (new.collection_id <> old.collection_id or new.recipient_id <> old.recipient_id
       or new.offer_digest <> old.offer_digest or new.offer_id is distinct from old.offer_id
       or (old.accept_request_id is not null and new.accept_request_id is distinct from old.accept_request_id
           and not retry)
       or (old.revoke_request_id is not null and new.revoke_request_id is distinct from old.revoke_request_id
           and not revoke_retry)
       or (old.check_code_verified_at is not null and new.check_code_verified_at is distinct from old.check_code_verified_at)) then
    raise exception 'an acceptance''s identity and evidence cannot change' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and old.status in ('failed','revoked','expired') and new.status <> old.status
     and not retry then
    raise exception 'acceptance status % is final', old.status using errcode = 'restrict_violation';
  end if;
  if new.status in ('confirmed','revoked') then
    select * into r from transaction_requests where id = new.accept_request_id;
    if not found or r.operation <> 'factory.accept' or r.status <> 'confirmed'
       or r.collection_id <> new.collection_id or r.offer_digest is distinct from new.offer_digest
       or r.actor_user_id <> new.recipient_id then
      raise exception 'an acceptance is confirmed only by its own confirmed transaction' using errcode = 'check_violation';
    end if;
  end if;
  if new.status = 'revoked' then
    select * into r from transaction_requests where id = new.revoke_request_id;
    if not found or r.operation <> 'factory.revoke' or r.status <> 'confirmed'
       or r.collection_id <> new.collection_id or r.offer_digest is distinct from new.offer_digest then
      raise exception 'an acceptance is revoked only by its own confirmed revocation' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
