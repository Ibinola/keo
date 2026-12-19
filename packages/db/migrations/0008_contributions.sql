-- Prompt 16: live contributions, indexing and verification (D51). Forward-only and additive;
-- earlier migrations are untouched and no existing row is rewritten or deleted.

-- ---------------------------------------------------------------- indexer checkpoints
-- The RPC's own continuation cursor is stored apart from the last event id (they differ: the
-- cursor may point past the final event of a page, or into a ledger with no events). Rows written
-- before this migration keep rpc_cursor null and are replayed from last_ledger by ledger; event id
-- uniqueness absorbs the duplicates, so a legacy replay never double-counts.
alter table indexer_cursors
  add column rpc_cursor text check (rpc_cursor is null or length(rpc_cursor) between 1 and 200),
  -- Highest ledger the stream has provably scanned (all events up to it are stored).
  add column covered_ledger bigint check (covered_ledger is null or covered_ledger >= 0),
  -- Where the stream must start (a pot's creation ledger); fixed once set.
  add column start_ledger bigint check (start_ledger is null or start_ledger >= 0),
  -- The RPC no longer held ledgers before this one when the stream started: a history gap.
  add column gap_before_ledger bigint check (gap_before_ledger is null or gap_before_ledger >= 0);

create function keo_cursor_coverage_guard() returns trigger language plpgsql as $$
begin
  if old.covered_ledger is not null and (new.covered_ledger is null or new.covered_ledger < old.covered_ledger) then
    raise exception 'indexer coverage cannot move backwards' using errcode = 'restrict_violation';
  end if;
  if old.start_ledger is not null and new.start_ledger is distinct from old.start_ledger then
    raise exception 'a stream start ledger is fixed' using errcode = 'restrict_violation';
  end if;
  -- A continuation is dropped only when a retention gap is recorded in the same update.
  if old.rpc_cursor is not null and new.rpc_cursor is null
     and coalesce(new.gap_before_ledger, 0) <= coalesce(old.gap_before_ledger, 0) then
    raise exception 'a continuation cursor is never dropped' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger indexer_cursors_coverage_guard before update on indexer_cursors
  for each row execute function keo_cursor_coverage_guard();

-- ---------------------------------------------------------------- events
-- The sending address, kept only to match Keo's own submitted payment to its event. It is never
-- shown as the identity of a person (D16).
alter table chain_events
  add column from_address text check (from_address is null or from_address ~ '^[GCM][A-Z2-7]{55,68}$');
create index chain_events_tx_idx on chain_events(network, tx_hash);

-- Pots the approved factory reported creating (factory `created` events).
create table factory_pots (
  network network_id not null,
  pot_address text not null check (pot_address ~ '^C[A-Z2-7]{55}$'),
  factory_address text not null check (factory_address ~ '^C[A-Z2-7]{55}$'),
  event_id text not null,
  -- Any account the factory accepted: smart wallets (C) and classic accounts (G), as live
  -- Testnet history shows (pots created by the Prompt 10 acceptance runs have G parties).
  organizer text not null check (organizer ~ '^[GC][A-Z2-7]{55}$'),
  recipient text not null check (recipient ~ '^[GC][A-Z2-7]{55}$'),
  ledger bigint not null check (ledger > 0),
  tx_hash hash64 not null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (network, pot_address),
  unique (network, event_id)
);
create trigger factory_pots_append_only before update on factory_pots
  for each row execute function keo_forbid_mutation();

-- ---------------------------------------------------------------- pot verification
create table pot_verifications (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  checked_at timestamptz not null default now(),
  status text not null check (status in ('verified','mismatch','unavailable')),
  ledger bigint check (ledger is null or ledger > 0),
  reason text check (reason is null or length(reason) <= 200),
  -- Public technical proof only (contract ids, code hashes, ledger): never secrets or personal data.
  proof jsonb not null default '{}'::jsonb check (pg_column_size(proof) < 4096),
  check ((status = 'verified') = (reason is null))
);
create index pot_verifications_idx on pot_verifications(collection_id, checked_at desc);
create trigger pot_verifications_append_only before update on pot_verifications
  for each row execute function keo_forbid_mutation();

-- Reconciliation results now say WHY a balance and the projection differ (or could not be compared).
alter table reconciliation_runs
  add column outcome text check (outcome is null or outcome in ('reconciled','lag','mismatch','unavailable','history_gap')),
  add column balance_ledger bigint,
  add column covered_ledger bigint;

-- ---------------------------------------------------------------- guided contributions
create table contribution_attempts (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  member_id uuid not null references members(id),
  user_id uuid not null references users(id),
  request_id uuid not null unique references transaction_requests(id),
  payer text not null check (payer ~ '^C[A-Z2-7]{55}$'),
  pot_address text not null check (pot_address ~ '^C[A-Z2-7]{55}$'),
  destination text not null check (destination ~ '^W[A-Z2-7]{68}$'),
  member_number bigint not null check (member_number >= 1),
  amount_base base_units not null check (amount_base > 0),
  credited_event uuid unique references chain_events(id),
  credited_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((credited_event is null) = (credited_at is null)),
  check (credited_at is null or resolved_at is not null)
);
-- One unresolved attempt per member: no second payment while one may still land.
create unique index contribution_attempts_open_idx on contribution_attempts(member_id) where resolved_at is null;
create index contribution_attempts_collection_idx on contribution_attempts(collection_id, created_at);

-- An attempt is credited only by the indexed event of its own transaction with the exact details
-- (same transaction hash, pot, member number, amount, payer and settlement token). Its facts never
-- change, and a credit or resolution is never undone.
create function keo_contribution_guard() returns trigger language plpgsql as $$
declare e chain_events%rowtype; r transaction_requests%rowtype; token text; mnum bigint; muser uuid;
begin
  if tg_op = 'INSERT' then
    select member_number, user_id into mnum, muser from members where id = new.member_id and collection_id = new.collection_id;
    if mnum is null or mnum <> new.member_number or muser is distinct from new.user_id then
      raise exception 'attempt member does not match' using errcode = 'check_violation';
    end if;
    select * into r from transaction_requests where id = new.request_id;
    if r.operation <> 'contribution.transfer' or r.actor_user_id <> new.user_id
       or r.collection_id is distinct from new.collection_id or r.amount_base is distinct from new.amount_base then
      raise exception 'attempt request does not match' using errcode = 'check_violation';
    end if;
    if new.credited_event is not null or new.resolved_at is not null then
      raise exception 'a new attempt starts unresolved' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.collection_id <> old.collection_id or new.member_id <> old.member_id or new.user_id <> old.user_id
     or new.request_id <> old.request_id or new.payer <> old.payer or new.pot_address <> old.pot_address
     or new.destination <> old.destination or new.member_number <> old.member_number
     or new.amount_base <> old.amount_base or new.created_at <> old.created_at then
    raise exception 'attempt facts are immutable' using errcode = 'restrict_violation';
  end if;
  if (old.credited_event is not null and new.credited_event is distinct from old.credited_event)
     or (old.resolved_at is not null and new.resolved_at is distinct from old.resolved_at) then
    raise exception 'a credited or resolved attempt is final' using errcode = 'restrict_violation';
  end if;
  if new.credited_event is not null and old.credited_event is null then
    select * into e from chain_events where id = new.credited_event;
    select * into r from transaction_requests where id = new.request_id;
    select a.contract_id into token from collections c join assets a on a.id = c.asset_id where c.id = new.collection_id;
    if e.id is null or e.name <> 'transfer' or e.is_synthetic or r.status <> 'confirmed'
       or e.tx_hash is distinct from r.tx_hash or e.pot_address <> new.pot_address
       or e.muxed_id is distinct from new.member_number::numeric or e.amount <> new.amount_base
       or e.from_address is distinct from new.payer or e.token_contract_id <> token
       or e.collection_id is distinct from new.collection_id then
      raise exception 'credit does not match the attempt''s own transaction' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger contribution_attempts_guard before insert or update on contribution_attempts
  for each row execute function keo_contribution_guard();
create trigger contribution_attempts_no_delete before delete on contribution_attempts
  for each row execute function keo_forbid_mutation();

alter table factory_pots enable row level security;
alter table pot_verifications enable row level security;
alter table contribution_attempts enable row level security;
