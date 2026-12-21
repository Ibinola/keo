-- 0009 Cross-process coordination (Prompt 18, D56). Hosted deployments briefly run an old and a new
-- server side by side, so in-memory queues are not enough. Leases are short, renewed while held,
-- expire by the DATABASE clock (one clock for every process), and carry a fencing token that
-- increases on every acquisition so a holder can confirm it still owns the lease before an
-- irreversible step. No database transaction is held across a network call.

create sequence coordination_fence;

create table coordination_leases (
  name        text primary key check (length(name) between 1 and 200),
  holder      text not null check (length(holder) between 1 and 200),
  token       bigint not null,
  acquired_at timestamptz not null default now(),
  expires_at  timestamptz not null
);

-- Durable fixed-window request counters for abuse limits (shared by every process). Keys are
-- route-group names plus a hash of the client key: no addresses are stored.
create table rate_windows (
  key          text not null check (length(key) between 1 and 200),
  window_start timestamptz not null,
  hits         integer not null check (hits > 0),
  primary key (key, window_start)
);
create index rate_windows_age_idx on rate_windows(window_start);

-- Server-side only, like every other table: no client role reads or writes these.
alter table coordination_leases enable row level security;
alter table rate_windows enable row level security;
