-- 0013 Daily reference rates (F16, D73). One row per provider update, for every visitor. Used for
-- local currency estimates and to convert what an organizer typed in a draft. Locking a draft still
-- writes its own rate_snapshots row, exactly as before, so locked terms never depend on this table.
-- Additive only: no existing table, row or trigger changes, and an older server ignores it.
create table fx_snapshots (
  id             uuid primary key default gen_random_uuid(),
  provider       text not null check (provider = 'exchangerate-api'),
  -- The provider's own times, not Keo's.
  updated_at     timestamptz not null,
  next_update_at timestamptz not null check (next_update_at > updated_at),
  -- Units per US dollar x 10^6. The dollar itself is the base and is always exactly one.
  ngn_micro      bigint not null check (ngn_micro > 0),
  gbp_micro      bigint not null check (gbp_micro > 0),
  eur_micro      bigint not null check (eur_micro > 0),
  fetched_at     timestamptz not null default now(),
  unique (provider, updated_at)
);
create trigger fx_snapshots_append_only before update or delete on fx_snapshots
  for each row execute function keo_forbid_mutation();

-- When the provider may next be asked. Taking the turn moves it forward first, so several requests,
-- processes or a server that dies in between never ask twice.
create table fx_refreshes (
  provider  text primary key,
  not_before timestamptz not null
);

-- Server-side only, like every other table: no client role reads or writes these.
alter table fx_snapshots enable row level security;
alter table fx_refreshes enable row level security;
