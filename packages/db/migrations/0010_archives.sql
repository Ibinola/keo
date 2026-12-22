-- 0010 Personal archive (D67). One row means "this person put this collection away". It is a
-- preference about that person's own list: it changes nothing about the collection, its money or
-- anyone else's access, and it is ignored while anything is unfinished. Additive only: no existing
-- table, row or trigger changes, and an older server simply does not read it.
create table collection_archives (
  user_id       uuid not null references users(id) on delete cascade,
  collection_id uuid not null references collections(id) on delete cascade,
  archived_at   timestamptz not null default now(),
  primary key (user_id, collection_id)
);

-- Server-side only, like every other table: no client role reads or writes these.
alter table collection_archives enable row level security;
