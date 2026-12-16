-- Keo core schema. Plain PostgreSQL: runs on Supabase and on local PGlite.
-- Money is numeric(39,0) base units (D25); every i128 fits. Timestamps are timestamptz (UTC).
-- Off-chain tables are projections and workflow state: balances and transaction results on the
-- chain stay authoritative. No biometric, passkey private, wallet secret or password data.

create domain base_units as numeric(39,0)
  check (value >= 0 and value <= 170141183460469231731687303715884105727);
create domain hash64 as text check (value ~ '^[0-9a-f]{64}$');
create domain network_id as text check (value = 'testnet');
create domain currency_code as text check (value in ('NGN','GBP','USD','EUR'));

create function keo_forbid_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'table % is append-only', tg_table_name using errcode = 'restrict_violation';
end $$;

-- ---------------------------------------------------------------- demo sessions (isolation, D10)
create table demo_sessions (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(label) between 1 and 80),
  seed_name text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at > created_at)
);

-- ---------------------------------------------------------------- users, wallets, credentials
create table users (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (length(display_name) between 1 and 80),
  -- Viewer-specific display preference; never changes any settlement obligation.
  display_currency currency_code not null default 'NGN',
  is_synthetic boolean not null default false,
  demo_session_id uuid references demo_sessions(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (demo_session_id is null or is_synthetic)
);
create index users_demo_session_idx on users(demo_session_id);

create table wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  network network_id not null,
  address text not null check (address ~ '^[GC][A-Z2-7]{55}$'),
  kind text not null check (kind in ('smart-account','classic')),
  created_at timestamptz not null default now(),
  unique (network, address),
  check ((kind = 'smart-account') = (left(address, 1) = 'C'))
);
create index wallets_user_idx on wallets(user_id);

-- Public WebAuthn credential references only. The private key never leaves the user's device.
create table passkey_credentials (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references wallets(id) on delete cascade,
  rp_id text not null,
  credential_id text not null,
  public_key_hex text not null check (public_key_hex ~ '^[0-9a-f]+$'),
  label text,
  created_at timestamptz not null default now(),
  unique (rp_id, credential_id)
);

-- Authentication sessions: interface only until the authentication milestone. Token stored hashed.
create table auth_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash hash64 not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > created_at)
);

-- ---------------------------------------------------------------- assets, factories, rates
create table assets (
  id uuid primary key default gen_random_uuid(),
  network network_id not null,
  kind text not null check (kind in ('circle-usdc','keotest')),
  code text not null,
  issuer text not null check (issuer ~ '^G[A-Z2-7]{55}$'),
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  decimals smallint not null check (decimals between 0 and 18),
  unique (network, code, issuer, contract_id),
  unique (network, contract_id),
  -- KEOTEST is never USDC, and only the Circle issuer's asset may be called USDC.
  check ((kind = 'keotest' and code = 'KEOTEST') or (kind = 'circle-usdc' and code = 'USDC'))
);

create table factories (
  id uuid primary key default gen_random_uuid(),
  network network_id not null,
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  pot_wasm_hash hash64 not null,
  unique (network, contract_id)
);

create table rate_snapshots (
  id uuid primary key default gen_random_uuid(),
  currency currency_code not null,
  per_unit_micro bigint not null check (per_unit_micro > 0),
  source text not null check (source in ('demo','manual','live')),
  label text not null,
  rounding_policy text not null,
  captured_at timestamptz not null,
  created_at timestamptz not null default now()
);
create trigger rate_snapshots_append_only before update or delete on rate_snapshots
  for each row execute function keo_forbid_mutation();

-- ---------------------------------------------------------------- collections
create table collections (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references users(id),
  recipient_id uuid references users(id),
  state text not null default 'draft' check (state in (
    'draft','invitation_pending','acceptance_pending','accepted','revocation_pending','revoked',
    'approval_expired','activation_pending','active','abandoned')),
  type text not null check (type in ('fixed','minimum','flexible')),
  title text not null check (length(title) between 1 and 120),
  network network_id not null,
  asset_id uuid not null references assets(id),
  factory_id uuid not null references factories(id),
  -- Fixed amount or Minimum floor, fixed at freezing; null for Flexible.
  settlement_amount_base base_units,
  goal_base base_units,
  expected_members integer not null check (expected_members between 1 and 100000),
  -- The deadline is committed as unix seconds (terms, offer, contract); deadline_at is derived (UTC).
  deadline_unix bigint not null check (deadline_unix > 0),
  deadline_at timestamptz generated always as (to_timestamp(deadline_unix)) stored,
  -- The organizer's original entry, kept beside the immutable settlement amount.
  entered_amount_minor bigint check (entered_amount_minor >= 0),
  entered_currency currency_code not null,
  rate_snapshot_id uuid not null references rate_snapshots(id),
  terms_snapshot_id uuid,
  terms_hash hash64,
  salt hash64,
  offer_expires_at timestamptz,
  pot_address text check (pot_address is null or pot_address ~ '^C[A-Z2-7]{55}$' or is_synthetic),
  created_tx_hash hash64,
  next_member_number bigint not null default 1 check (next_member_number >= 1),
  is_self_collection boolean generated always as (recipient_id is not null and recipient_id = organizer_id) stored,
  is_synthetic boolean not null default false,
  demo_session_id uuid references demo_sessions(id) on delete cascade,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((type = 'flexible') = (settlement_amount_base is null)),
  check (settlement_amount_base is null or settlement_amount_base > 0),
  check (state = 'draft' or terms_snapshot_id is not null),
  check (state in ('draft','abandoned','invitation_pending','revoked','approval_expired') or recipient_id is not null),
  check ((state = 'active') = (activated_at is not null)),
  check (state <> 'active' or (pot_address is not null and created_tx_hash is not null) or is_synthetic),
  check (demo_session_id is null or is_synthetic)
);
create unique index collections_pot_idx on collections(network, pot_address) where pot_address is not null;
create index collections_organizer_idx on collections(organizer_id);
create index collections_recipient_idx on collections(recipient_id);
create index collections_demo_idx on collections(demo_session_id);

-- Immutable terms snapshots: the exact canonical text, checked against its SHA-256 by the database.
create table terms_snapshots (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  version text not null check (version = '1'),
  canonical text not null,
  terms_hash hash64 not null,
  created_at timestamptz not null default now(),
  check (encode(sha256(convert_to(canonical, 'UTF8')), 'hex') = terms_hash),
  unique (collection_id, terms_hash)
);
create trigger terms_snapshots_append_only before update on terms_snapshots
  for each row execute function keo_forbid_mutation();
alter table collections add foreign key (terms_snapshot_id) references terms_snapshots(id) deferrable initially deferred;

-- After the draft stage, terms and parties are frozen; active and abandoned are terminal.
create function keo_collection_guard() returns trigger language plpgsql as $$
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
  -- The recipient may be bound once (null to a user) while still invited; never changed after.
  if new.recipient_id is distinct from old.recipient_id and (
       old.recipient_id is not null or old.state not in ('draft','invitation_pending')) then
    raise exception 'the recipient cannot be changed' using errcode = 'restrict_violation';
  end if;
  if old.pot_address is not null and new.pot_address is distinct from old.pot_address then
    raise exception 'pot address cannot change' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger collections_guard before update on collections
  for each row execute function keo_collection_guard();

-- ---------------------------------------------------------------- members, invitations, acceptances
create table members (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  member_number bigint not null check (member_number >= 1),
  user_id uuid references users(id),
  display_name text not null check (length(display_name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (collection_id, member_number)
);
create unique index members_user_idx on members(collection_id, user_id) where user_id is not null;

create table invitations (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  kind text not null check (kind in ('recipient','member')),
  token_hash hash64 not null unique,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  consumed_by uuid references users(id),
  revoked_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
create index invitations_collection_idx on invitations(collection_id);

create table recipient_acceptances (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  recipient_id uuid not null references users(id),
  offer_digest hash64 not null,
  status text not null default 'pending' check (status in ('pending','confirmed','failed','revoked','expired')),
  accept_tx_hash hash64,
  -- Hash of the 6-digit check code; null for self-collections (no out-of-band confirmation).
  check_code_hash hash64,
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (collection_id, offer_digest)
);

-- ---------------------------------------------------------------- chain events, indexer
create table chain_events (
  id uuid primary key default gen_random_uuid(),
  network network_id not null,
  event_id text not null,            -- the RPC event id; the dedupe key
  collection_id uuid references collections(id) on delete cascade,
  pot_address text not null,
  name text not null check (name in ('transfer','released')),
  token_contract_id text not null,   -- asset isolation: which token emitted it
  asset text not null,               -- SEP-11 string as emitted
  muxed_id numeric(20,0) check (muxed_id >= 0 and muxed_id < 18446744073709551616),
  amount base_units not null,
  ledger bigint,
  tx_hash text,
  closed_at timestamptz,
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now(),
  unique (network, event_id),
  -- Synthetic fixture rows are never blockchain evidence: they carry no transaction hash.
  check ((is_synthetic and tx_hash is null) or (not is_synthetic and coalesce(tx_hash ~ '^[0-9a-f]{64}$', false)))
);
create index chain_events_collection_idx on chain_events(collection_id, closed_at);
create index chain_events_pot_idx on chain_events(network, pot_address);

create table indexer_cursors (
  network network_id not null,
  stream text not null,
  last_ledger bigint not null check (last_ledger >= 0),
  last_event_id text,
  updated_at timestamptz not null default now(),
  primary key (network, stream)
);

create table reconciliation_runs (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  checked_at timestamptz not null default now(),
  onchain_balance_base base_units not null,
  projected_balance_base base_units not null,
  matches boolean generated always as (onchain_balance_base = projected_balance_base) stored
);
create index reconciliation_collection_idx on reconciliation_runs(collection_id, checked_at desc);

-- ---------------------------------------------------------------- audit
create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_user_id uuid,
  action text not null,
  subject_type text not null,
  subject_id text not null,
  details jsonb not null default '{}'::jsonb check (pg_column_size(details) < 4096)
);
create index audit_subject_idx on audit_log(subject_type, subject_id);
create trigger audit_log_append_only before update or delete on audit_log
  for each row execute function keo_forbid_mutation();
