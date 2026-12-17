-- Prompt 14: passkey accounts, single-use ceremony challenges, sessions, pending wallets,
-- account-bound drafts and collection public codes. Forward-only; earlier migrations untouched.
-- Stored: public WebAuthn data only. Never biometric data, private keys, seed phrases or passwords.

-- ---------------------------------------------------------------- accounts
-- The WebAuthn user handle: 32 random bytes (base64url), never the account id, a name or a wallet.
alter table users add column webauthn_user_handle text unique
  check (webauthn_user_handle ~ '^[A-Za-z0-9_-]{43}$');
alter table users add column updated_at timestamptz not null default now();
-- Synthetic (demonstration) users never hold credentials or sessions.
alter table users add constraint users_handle_not_synthetic
  check (webauthn_user_handle is null or not is_synthetic);

-- ---------------------------------------------------------------- credentials
-- A credential belongs to an ACCOUNT. A wallet may not exist yet (provisioning is Prompt 15).
alter table passkey_credentials add column user_id uuid references users(id) on delete cascade;
update passkey_credentials p set user_id = w.user_id from wallets w where w.id = p.wallet_id;
alter table passkey_credentials alter column user_id set not null;
alter table passkey_credentials alter column wallet_id drop not null;
alter table passkey_credentials add column sign_count bigint not null default 0
  check (sign_count >= 0 and sign_count <= 4294967295);
alter table passkey_credentials add column transports text[] not null default '{}';
alter table passkey_credentials add column device_type text
  check (device_type in ('singleDevice','multiDevice'));
alter table passkey_credentials add column backed_up boolean not null default false;
-- ES256 (P-256) only: the same curve a Stellar smart account verifies (secp256r1).
alter table passkey_credentials add column cose_alg integer not null default -7 check (cose_alg = -7);
alter table passkey_credentials add column last_used_at timestamptz;
alter table passkey_credentials add constraint passkey_credentials_id_shape
  check (credential_id ~ '^[A-Za-z0-9_-]+$' and length(credential_id) between 16 and 1366);
alter table passkey_credentials add constraint passkey_credentials_rp_shape
  check (rp_id ~ '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$');
create index passkey_credentials_user_idx on passkey_credentials(user_id);

-- ---------------------------------------------------------------- ceremony challenges
-- Single use: consumption is one conditional UPDATE, so concurrent submissions cannot both win.
-- `binding_hash` is SHA-256 of the random value in the browser's HttpOnly ceremony cookie.
create table auth_challenges (
  id uuid primary key default gen_random_uuid(),
  ceremony text not null check (ceremony in ('registration','authentication')),
  binding_hash hash64 not null unique,
  challenge text not null unique check (challenge ~ '^[A-Za-z0-9_-]{43}$'),
  rp_id text not null,
  -- Registration only: the proposed account, applied only after the response verifies.
  display_name text check (display_name is null or length(display_name) between 1 and 80),
  user_handle text check (user_handle is null or user_handle ~ '^[A-Za-z0-9_-]{43}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '10 minutes'),
  check ((ceremony = 'registration') = (display_name is not null and user_handle is not null))
);
create index auth_challenges_expiry_idx on auth_challenges(expires_at);

-- ---------------------------------------------------------------- sessions
alter table auth_sessions add column authenticated_at timestamptz not null default now();
alter table auth_sessions add column last_seen_at timestamptz not null default now();
alter table auth_sessions add column revoked_reason text
  check (revoked_reason in ('signed_out','signed_out_everywhere','rotated','replaced'));
alter table auth_sessions add constraint auth_sessions_revocation
  check ((revoked_at is null) = (revoked_reason is null));
alter table auth_sessions add constraint auth_sessions_lifetime
  check (expires_at <= created_at + interval '30 days');
create index auth_sessions_user_idx on auth_sessions(user_id);

-- ---------------------------------------------------------------- wallets: explicit pending state
-- No address is ever invented: a wallet is 'pending' (no address) until a deployment is confirmed.
alter table wallets alter column address drop not null;
alter table wallets add column status text not null default 'deployed'
  check (status in ('pending','deployed','failed'));
alter table wallets alter column status set default 'pending';
alter table wallets add column credential_id uuid references passkey_credentials(id) on delete set null;
alter table wallets add column updated_at timestamptz not null default now();
alter table wallets add constraint wallets_status_address
  check ((status = 'deployed') = (address is not null));
create unique index wallets_one_smart_account_idx on wallets(user_id, network)
  where kind = 'smart-account' and status <> 'failed';

-- ---------------------------------------------------------------- account-bound drafts
-- The organizer's unsent creation form (apps/web lib/draft.ts `Draft`), keyed per owner so one
-- account's draft ids can never collide with, reveal or overwrite another's. Optimistic revision.
create table account_drafts (
  owner_id uuid not null references users(id) on delete cascade,
  draft_id text not null check (draft_id ~ '^[a-z0-9]{6,24}$'),
  revision integer not null check (revision >= 1),
  body jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) < 32768),
  -- Set once, when the terms are locked into a real collection record; never changed after.
  collection_id uuid unique references collections(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, draft_id)
);

create function keo_account_draft_guard() returns trigger language plpgsql as $$
begin
  if old.collection_id is not null and (
       new.collection_id is distinct from old.collection_id or new.owner_id <> old.owner_id) then
    raise exception 'a locked draft cannot be re-pointed' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger account_drafts_guard before update on account_drafts
  for each row execute function keo_account_draft_guard();

-- ---------------------------------------------------------------- collection public codes
-- The contribution-link code (/c/<code>): random, opaque and unrelated to the id or any name.
alter table collections add column public_code text unique
  check (public_code ~ '^[a-z0-9]{12,24}$');

-- ---------------------------------------------------------------- row-level security (D37)
-- Default deny for the new tables, like every other table: no policies, so Supabase `anon` and
-- `authenticated` roles read nothing. The server's privileged role enforces account ownership.
alter table auth_challenges enable row level security;
alter table account_drafts enable row level security;
