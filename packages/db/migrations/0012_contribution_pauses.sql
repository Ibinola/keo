-- 0012 Pause contributions (F15, D72). One row means "the organizer has paused new payments through
-- Keo". No row means payments are accepted whenever they are otherwise allowed, so every existing
-- collection keeps accepting them. It is not part of the lifecycle or of the locked terms, and it
-- changes nothing about the recipient, the closing date or who may send the money. Who paused and
-- resumed, and when, stays in audit_log. Additive only: no existing table, row or trigger changes,
-- and an older server simply does not read it.
create table contribution_pauses (
  collection_id uuid primary key references collections(id) on delete cascade,
  paused_at     timestamptz not null default now()
);

-- Server-side only, like every other table: no client role reads or writes these.
alter table contribution_pauses enable row level security;
