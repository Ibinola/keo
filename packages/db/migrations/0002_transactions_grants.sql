-- Durable transaction requests (D25, D35) and treasury grant reservations.

create table transaction_requests (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null check (length(idempotency_key) between 8 and 128),
  actor_user_id uuid not null references users(id),
  collection_id uuid references collections(id) on delete cascade,
  operation text not null,
  network network_id not null,
  intent text not null,               -- canonical JSON of the intended action
  intent_hash hash64 not null,        -- idempotent replays must carry the same intent
  status text not null default 'prepared' check (status in (
    'prepared','awaiting_authorization','submitting','submitted','uncertain','confirmed','failed','expired','cancelled')),
  tx_hash hash64,
  -- Restricted: the signed envelope is kept only so an identical retry stays possible.
  -- Never selected by customer-facing queries; cleared when the request is final.
  envelope text,
  max_time bigint,
  sends integer not null default 0 check (sends >= 0),
  ledger bigint,
  fee_charged base_units,
  error text,
  error_history jsonb not null default '[]'::jsonb,
  expires_at timestamptz,
  demo_session_id uuid references demo_sessions(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (actor_user_id, idempotency_key),
  -- A request that may have reached the network always has its transaction hash.
  check (status not in ('submitting','submitted','uncertain','confirmed') or tx_hash is not null),
  -- A confirmed transaction has no active error (Prompt 11 stale-error bug, enforced).
  check (status <> 'confirmed' or error is null),
  check (status <> 'confirmed' or (ledger is not null and fee_charged is not null)),
  check (envelope is null or tx_hash is not null)
);
create unique index transaction_requests_hash_idx on transaction_requests(network, tx_hash) where tx_hash is not null;
create index transaction_requests_status_idx on transaction_requests(status) where status in ('submitting','submitted','uncertain');

create table transaction_request_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references transaction_requests(id) on delete cascade,
  at timestamptz not null default now(),
  event_type text not null,
  from_status text not null,
  to_status text not null,
  detail text
);
create index transaction_request_events_idx on transaction_request_events(request_id, id);
create trigger transaction_request_events_append_only before update on transaction_request_events
  for each row execute function keo_forbid_mutation();

create table treasury_accounts (
  id uuid primary key default gen_random_uuid(),
  network network_id not null,
  asset_id uuid not null references assets(id),
  address text not null check (address ~ '^G[A-Z2-7]{55}$'),
  observed_base base_units not null,        -- last balance read from the chain
  observed_at timestamptz not null,
  floor_base base_units not null,           -- never spent below this
  per_wallet_base base_units not null check (per_wallet_base > 0),
  committed_base base_units not null default 0, -- reserved or spent since the observation
  demo_session_id uuid references demo_sessions(id) on delete cascade,
  unique (network, address, asset_id, demo_session_id)
);

create table treasury_grants (
  id uuid primary key default gen_random_uuid(),
  treasury_id uuid not null references treasury_accounts(id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^[GC][A-Z2-7]{55}$'),
  amount_base base_units not null check (amount_base > 0),
  status text not null default 'reserved' check (status in ('reserved','submitted','uncertain','confirmed','failed')),
  transaction_request_id uuid references transaction_requests(id),
  reserved_at timestamptz not null default now(),
  settled_at timestamptz
);
-- One live grant per wallet per treasury; a provably failed one releases the slot.
create unique index treasury_grants_wallet_idx on treasury_grants(treasury_id, wallet_address)
  where status <> 'failed';

-- Row-level security: enabled everywhere with NO policies, so every non-owner role (Supabase
-- `anon` and `authenticated`) is denied by default. The server uses a privileged role that
-- bypasses RLS; per-user policies arrive with real authentication and are not faked here.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> 'keo_migrations' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
