-- Prompt 15: chain evidence for wallets, factory offers, recipient acceptance and activation, the
-- D19 grant limits, and the treasury grant guard on INSERT as well as UPDATE. Forward-only and
-- additive; earlier migrations are untouched. If existing data already breaks a new rule the
-- migration stops with a clear message and changes nothing (no row is deleted or rewritten).

-- ---------------------------------------------------------------- precondition checks
do $$
declare n bigint;
begin
  select count(*) into n from treasury_grants g
    join treasury_accounts t on t.id = g.treasury_id
    left join transaction_requests r on r.id = g.transaction_request_id
   where g.transaction_request_id is not null and (
         r.id is null or r.operation <> 'grant.send' or r.network <> t.network
      or r.asset_id is distinct from t.asset_id or r.amount_base is distinct from g.amount_base
      or (r.intent::jsonb ->> 'wallet') is distinct from g.wallet_address
      or r.demo_session_id is distinct from t.demo_session_id);
  if n > 0 then
    raise exception 'migration 0007 stopped: % grant(s) linked to a transaction request that is not their own (no rows were changed)', n;
  end if;
end $$;

-- ---------------------------------------------------------------- transaction requests
-- The single authorization entry the sponsor prepared (public data: who must sign which call) and
-- the ledger after which its signature is void. Set once; never changed afterwards.
alter table transaction_requests
  add column prepared_entry text check (prepared_entry is null or length(prepared_entry) <= 8192),
  add column signature_expiration_ledger bigint check (signature_expiration_ledger is null or signature_expiration_ledger > 0),
  add column signer_address text check (signer_address is null or signer_address ~ '^[GC][A-Z2-7]{55}$');
create index transaction_requests_actor_day_idx on transaction_requests(actor_user_id, created_at);
create index transaction_requests_created_idx on transaction_requests(created_at);

create function keo_tx_prepared_guard() returns trigger language plpgsql as $$
begin
  if (old.prepared_entry is not null and new.prepared_entry is distinct from old.prepared_entry)
     or (old.signature_expiration_ledger is not null and new.signature_expiration_ledger is distinct from old.signature_expiration_ledger)
     or (old.signer_address is not null and new.signer_address is distinct from old.signer_address) then
    raise exception 'a prepared authorization cannot change' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger transaction_requests_prepared_guard before update on transaction_requests
  for each row execute function keo_tx_prepared_guard();

-- ---------------------------------------------------------------- wallets: deployment evidence
alter table wallets
  add column deploy_request_id uuid references transaction_requests(id),
  add column wasm_hash hash64,
  add column verified_at timestamptz,
  add column failure_reason text check (failure_reason is null or length(failure_reason) <= 200);

-- A wallet becomes 'deployed' only with its own confirmed deployment request (operation
-- wallet.deploy, same account, network and address) and an on-chain verification time and code
-- hash. A deployed wallet never changes address, status, credential or evidence.
create function keo_wallet_guard() returns trigger language plpgsql as $$
declare r transaction_requests%rowtype;
begin
  if old.status = 'deployed' and (
       new.status <> 'deployed' or new.address is distinct from old.address
    or new.credential_id is distinct from old.credential_id
    or new.deploy_request_id is distinct from old.deploy_request_id
    or new.wasm_hash is distinct from old.wasm_hash) then
    raise exception 'a deployed wallet cannot change' using errcode = 'restrict_violation';
  end if;
  if new.status = 'deployed' and old.status <> 'deployed' then
    if new.deploy_request_id is null or new.verified_at is null or new.wasm_hash is null then
      raise exception 'a wallet is deployed only with verified deployment evidence' using errcode = 'check_violation';
    end if;
    select * into r from transaction_requests where id = new.deploy_request_id;
    if not found or r.operation <> 'wallet.deploy' or r.status <> 'confirmed'
       or r.actor_user_id <> new.user_id or r.network <> new.network
       or (r.intent::jsonb ->> 'address') is distinct from new.address then
      raise exception 'a wallet is deployed only by its own confirmed deployment' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger wallets_guard before update on wallets
  for each row execute function keo_wallet_guard();

-- ---------------------------------------------------------------- recipient binding
-- The recipient may be bound, released (decline, replacement) or rebound only while nothing is
-- accepted on-chain: invitation pending, or after a confirmed revocation or an expired approval.
create or replace function keo_collection_guard() returns trigger language plpgsql as $$
begin
  if old.state in ('active','abandoned') and new.state <> old.state then
    raise exception 'collection state % is terminal', old.state using errcode = 'restrict_violation';
  end if;
  if old.state <> 'draft' and (
       new.organizer_id is distinct from old.organizer_id
    or new.type is distinct from old.type
    or new.title is distinct from old.title
    or new.asset_id is distinct from old.asset_id
    or new.factory_id is distinct from old.factory_id
    or new.network is distinct from old.network
    or new.settlement_amount_base is distinct from old.settlement_amount_base
    or new.goal_base is distinct from old.goal_base
    or new.expected_members is distinct from old.expected_members
    or new.deadline_unix is distinct from old.deadline_unix
    or new.entered_amount_minor is distinct from old.entered_amount_minor
    or new.entered_currency is distinct from old.entered_currency
    or new.rate_snapshot_id is distinct from old.rate_snapshot_id
    or new.terms_snapshot_id is distinct from old.terms_snapshot_id
    or new.terms_hash is distinct from old.terms_hash
    or new.salt is distinct from old.salt) then
    raise exception 'terms and recipient are frozen after the draft stage' using errcode = 'restrict_violation';
  end if;
  if new.recipient_id is distinct from old.recipient_id and
     old.state not in ('draft','invitation_pending','revoked','approval_expired') then
    raise exception 'the recipient cannot be changed' using errcode = 'restrict_violation';
  end if;
  if old.pot_address is not null and new.pot_address is distinct from old.pot_address then
    raise exception 'pot address cannot change' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;

-- A real (non-synthetic) collection becomes active only through its own confirmed factory.create.
create function keo_activation_guard() returns trigger language plpgsql as $$
declare n bigint;
begin
  if new.state = 'active' and old.state <> 'active' and not new.is_synthetic then
    select count(*) into n from transaction_requests r
     where r.collection_id = new.id and r.operation = 'factory.create' and r.status = 'confirmed'
       and r.tx_hash = new.created_tx_hash;
    if n <> 1 then
      raise exception 'a collection is active only through its own confirmed creation' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger collections_activation_guard before update on collections
  for each row execute function keo_activation_guard();

alter table invitations add column declined_at timestamptz;

-- ---------------------------------------------------------------- factory offers
-- The exact Offer both parties sign (contracts/factory Offer). Derived by the server from the
-- collection's frozen terms and the parties' verified wallets; checked again here on insert.
create table collection_offers (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  recipient_id uuid not null references users(id),
  organizer_address text not null check (organizer_address ~ '^C[A-Z2-7]{55}$'),
  recipient_address text not null check (recipient_address ~ '^C[A-Z2-7]{55}$'),
  token text not null check (token ~ '^C[A-Z2-7]{55}$'),
  deadline_unix bigint not null check (deadline_unix > 0),
  terms_hash hash64 not null,
  salt hash64 not null,
  expires_at_unix bigint not null check (expires_at_unix > 0),
  digest hash64 not null unique,
  status text not null default 'open' check (status in ('open','accepted','revoked','consumed','expired','abandoned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index collection_offers_live_idx on collection_offers(collection_id)
  where status in ('open','accepted');

create function keo_offer_guard() returns trigger language plpgsql as $$
declare c collections%rowtype; tok text; org text; rec text;
begin
  if tg_op = 'UPDATE' then
    if new.collection_id <> old.collection_id or new.recipient_id <> old.recipient_id
       or new.organizer_address <> old.organizer_address or new.recipient_address <> old.recipient_address
       or new.token <> old.token or new.deadline_unix <> old.deadline_unix or new.terms_hash <> old.terms_hash
       or new.salt <> old.salt or new.expires_at_unix <> old.expires_at_unix or new.digest <> old.digest then
      raise exception 'an offer cannot change' using errcode = 'restrict_violation';
    end if;
    if old.status in ('revoked','consumed','expired','abandoned') and new.status <> old.status then
      raise exception 'offer status % is final', old.status using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  select * into c from collections where id = new.collection_id;
  select contract_id into tok from assets where id = c.asset_id;
  select address into org from wallets where user_id = c.organizer_id and network = c.network
    and kind = 'smart-account' and status = 'deployed';
  select address into rec from wallets where user_id = new.recipient_id and network = c.network
    and kind = 'smart-account' and status = 'deployed';
  if c.is_synthetic or c.recipient_id is distinct from new.recipient_id
     or c.terms_hash is distinct from new.terms_hash or c.salt is distinct from new.salt
     or c.deadline_unix <> new.deadline_unix or tok is distinct from new.token
     or org is distinct from new.organizer_address or rec is distinct from new.recipient_address then
    raise exception 'an offer must match the collection terms and the parties'' verified wallets' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger collection_offers_guard before insert or update on collection_offers
  for each row execute function keo_offer_guard();

-- ---------------------------------------------------------------- recipient acceptances
-- One row per offer. Confirmed only by its own confirmed factory.accept request. The six-digit
-- check code is stored only as a hash; attempts are counted and locked.
alter table recipient_acceptances
  add column offer_id uuid references collection_offers(id),
  add column accept_request_id uuid references transaction_requests(id),
  add column revoke_request_id uuid references transaction_requests(id),
  add column check_code_attempts integer not null default 0 check (check_code_attempts between 0 and 5),
  add column check_code_verified_at timestamptz,
  add column check_code_locked_at timestamptz;

create function keo_acceptance_guard() returns trigger language plpgsql as $$
declare r transaction_requests%rowtype;
begin
  if tg_op = 'UPDATE' and (new.collection_id <> old.collection_id or new.recipient_id <> old.recipient_id
       or new.offer_digest <> old.offer_digest or new.offer_id is distinct from old.offer_id
       or (old.accept_request_id is not null and new.accept_request_id is distinct from old.accept_request_id)
       or (old.revoke_request_id is not null and new.revoke_request_id is distinct from old.revoke_request_id)
       or (old.check_code_verified_at is not null and new.check_code_verified_at is distinct from old.check_code_verified_at)) then
    raise exception 'an acceptance''s identity and evidence cannot change' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and old.status in ('failed','revoked','expired') and new.status <> old.status then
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
create trigger recipient_acceptances_guard before insert or update on recipient_acceptances
  for each row execute function keo_acceptance_guard();

-- ---------------------------------------------------------------- treasury grants (D19, D25)
alter table treasury_grants
  add column user_id uuid references users(id),
  add column client_key_hash hash64;
-- D19: one grant per wallet for life (0002) and per account; a provably failed one frees the slot.
create unique index treasury_grants_user_idx on treasury_grants(treasury_id, user_id)
  where status <> 'failed' and user_id is not null;
create index treasury_grants_day_idx on treasury_grants(treasury_id, reserved_at);

-- Replaces the 0005 UPDATE-only guard: the same rules now apply on INSERT, so a grant row can
-- never be created as submitted, uncertain or confirmed (or linked at all) without matching,
-- valid transaction evidence: its own grant.send request with the treasury's network, asset and
-- session, the grant's exact amount and wallet, and for confirmed a confirmed request with a hash.
create or replace function keo_grant_guard() returns trigger language plpgsql as $$
declare r transaction_requests%rowtype; t treasury_accounts%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.treasury_id is distinct from old.treasury_id
       or new.wallet_address is distinct from old.wallet_address
       or new.amount_base is distinct from old.amount_base
       or new.user_id is distinct from old.user_id
       or new.client_key_hash is distinct from old.client_key_hash then
      raise exception 'a grant''s treasury, wallet, account and amount cannot change' using errcode = 'restrict_violation';
    end if;
    if old.transaction_request_id is not null and new.transaction_request_id is distinct from old.transaction_request_id then
      raise exception 'a grant''s transaction request cannot change' using errcode = 'restrict_violation';
    end if;
    if old.status in ('confirmed','failed') and new.status <> old.status then
      raise exception 'grant status % is final', old.status using errcode = 'restrict_violation';
    end if;
  elsif new.status <> 'reserved' or new.settled_at is not null then
    raise exception 'a grant starts reserved' using errcode = 'check_violation';
  end if;
  if new.transaction_request_id is not null then
    select * into r from transaction_requests where id = new.transaction_request_id;
    select * into t from treasury_accounts where id = new.treasury_id;
    if not found or r.id is null or r.operation <> 'grant.send' or r.network <> t.network
       or r.asset_id is distinct from t.asset_id or r.amount_base is distinct from new.amount_base
       or (r.intent::jsonb ->> 'wallet') is distinct from new.wallet_address
       or r.demo_session_id is distinct from t.demo_session_id then
      raise exception 'linked transaction request does not belong to this grant' using errcode = 'check_violation';
    end if;
    if new.status = 'confirmed' and (r.status <> 'confirmed' or r.tx_hash is null or r.ledger is null) then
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
drop trigger treasury_grants_guard on treasury_grants;
create trigger treasury_grants_guard before insert or update on treasury_grants
  for each row execute function keo_grant_guard();

alter table collection_offers enable row level security;
