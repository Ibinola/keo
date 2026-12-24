# Hosting (Prompt 18)

Status, 22 Dec 2026: **the public site is not deployed.** The domain `givewithkeo.com` is registered, and a separate invitation-only beta runs at `beta.givewithkeo.com` with sponsorship on and grants off ([beta.md](beta.md)). The production service described here does not exist yet. Nothing on this page is live until the [activation checklist](#activation-checklist-25-dec) is done and its checks pass.

Decisions: D55 (Render and PostgreSQL, superseding the Supabase part of D26), D56 (durable coordination), D57 (operational switches), D58 (canonical origin and runtime). See [decisions.md](decisions.md).

## Architecture

| Part     | Choice                                                                                                                                    |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Web      | One Render web service `keo-web`, Node 22.13.1, plan `0.5c-512mb` (Starter, 0.5 CPU, 512 MB), Frankfurt. Next.js server plus the indexer. |
| Database | Render PostgreSQL 18 `keo-db`, plan `0.1c-256mb` (Basic 256 MB), 1 GB disk, Frankfurt, private network only (`ipAllowList: []`).          |
| Network  | Stellar Testnet only. Existing factory and Circle test USDC; no new contract, asset or factory.                                           |
| Config   | [render.yaml](../render.yaml) (Blueprint). Secrets are dashboard-only (`sync: false`).                                                    |
| Local    | Unchanged: PGlite under `.local/`, the credential-free simulated demo, and the localhost passkey RP.                                      |

What the code guarantees (tested, see [progress.md](progress.md#prompt-18-hosting-readiness-21-dec)):

- **Fails closed.** Hosted mode refuses to start work without a valid `DATABASE_URL` and never falls back to PGlite. TLS for the database is `verify` (full certificate checks) unless the host is a private single-label host (Render internal) or loopback; `ssl*` URL parameters are refused because they would override that choice.
- **Migrations** are forward-only, checksummed and serialised across processes by a PostgreSQL advisory lock. They run in the pre-deploy command and again (as a no-op) at startup. Nothing is ever dropped or reset on a hosted database.
- **Coordination** (D56). Every state-changing chain step holds a durable lease: `signer:<key>` (sequence numbers), `wallet:<account>`, `collection:<id>` (activation), `request:<id>` (approval), `contribution:<collection>:<account>`, `release:<collection>` (D54), `grant:<account>`, `recover:<signer>` and `indexer`. Leases expire by the database clock (60 s, renewed every 15 s), carry a fencing token checked again just before signing, and are never held inside a database transaction across a network call. A crashed holder blocks others only until expiry; signed envelopes are stored before sending, so recovery is by hash, never by re-signing.
- **Abuse limits** are durable fixed windows in the database (shared by every process). The client key comes from `X-Forwarded-For` read from the right (`KEO_PROXY_HOPS`), only when `KEO_TRUST_PROXY=1`; addresses are hashed, never stored. D19 grant limits (1 per wallet, 3 per client per day, 40 per day, 5 USDC, 20 USDC floor) and D35 sponsor limits are unchanged.
- **Origin.** Every host other than `givewithkeo.com` (including `www.` and `*.onrender.com`) gets a 308 redirect to the canonical origin; writes there get 421. Passkey RP ID is `givewithkeo.com`, the only trusted origin is `https://givewithkeo.com`, and the app refuses to start unless `NEXT_PUBLIC_APP_ORIGIN`, the first passkey origin and the RP ID agree. Health checks pass on any host.
- **Headers.** HSTS (hosted only), `nosniff`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, COOP, a Permissions-Policy that allows passkeys only for this origin. API responses are `no-store`; session cookies are `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`.
- **Shutdown.** With `NEXT_MANUAL_SIG_HANDLE=true`, SIGTERM stops the indexer, waits up to 40 s for running chain steps, closes the pool and exits (Render waits up to 60 s).
- **Switches** (D57). `KEO_SPONSORSHIP=off` stops new sponsored transactions; `KEO_GRANTS=off` stops new grants. `KEO_RATES=off` stops asking for exchange rates (D73): estimates then say "Estimate unavailable" once the stored rate is 48 hours old, and payments go on. It is on by default and needs no key, only outgoing HTTPS to `open.er-api.com`. Each is independent; recovery of already signed transactions continues. Changing either restarts the service on Render.

Measured locally (hosted build, PostgreSQL 16, indexer reading live Testnet): about 190 MB RSS idle and 245 MB peak under 64 concurrent page loads. 512 MB is adequate for the hackathon load; upgrade only if Render's metrics show sustained use above about 400 MB (needs approval).

## Costs

| Item                                | Monthly                            |
| ----------------------------------- | ---------------------------------- |
| Web service `0.5c-512mb` (Starter)  | $7.00                              |
| PostgreSQL `0.1c-256mb` (Basic 256) | $6.00                              |
| Storage 1 GB                        | $0.30                              |
| **Total**                           | **$13.30**, before usage and taxes |
| Hobby workspace                     | $0 (one member, 2 custom domains)  |
| Domain (Spaceship, maintainer)      | separate                           |

Render bills compute by the second; outbound bandwidth beyond the plan allowance is extra. No workers, extra databases or other services are configured.

## Secrets and accounts

Hosted keys are **new, Testnet-only and hosted-only**. Do not reuse the local sponsor (`experiments/e4/.local/`) or `keo-e1`: two environments signing with one account would collide on sequence numbers, and a separate key can be revoked alone.

| Variable                     | What                                                 | How to make it (maintainer, locally; paste only into Render)                                                                                                     |
| ---------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FEE_SPONSOR_SECRET`         | Hosted fee sponsor, test XLM only                    | `.tools/bin/stellar keys generate keo-host-sponsor --network testnet --fund`, then `.tools/bin/stellar keys show keo-host-sponsor`                               |
| `TEST_FUNDS_TREASURY_SECRET` | Hosted grant treasury (different account), test USDC | `.tools/bin/stellar keys generate keo-host-treasury --network testnet --fund`; add a USDC trustline; fund from the Circle faucet. Leave empty to disable grants. |
| `KEO_ENVELOPE_KEY`           | 32 random bytes, base64                              | `openssl rand -base64 32`                                                                                                                                        |

A grant needs the treasury to hold at least 25 test USDC (5 granted, 20 floor). The faucet gives 20 per address every 2 hours, so two requests are needed before the first grant.

## Activation checklist (25 Dec)

Do these in order. Stop at the first failure and use [Rollback](#rollback-and-recovery).

**1. Before paying** (no cost)

1. Confirm `main` CI is green on the commit you will deploy.
2. Buy `givewithkeo.com` at Spaceship. Confirm it with `whois -h whois.verisign-grs.com givewithkeo.com` (registrar Spaceship).
3. Make the three secrets above. Keep them out of the repository, chat and screenshots.

**2. Render** (paid from here; needs your confirmation)

1. Create a Render account, Hobby workspace, and connect GitHub with access to `Ibinola/keo` only.
2. New, Blueprint, pick `Ibinola/keo`, branch `main`. Render reads [render.yaml](../render.yaml) and lists `keo-web` (Frankfurt, `0.5c-512mb`) and `keo-db` (Frankfurt, `0.1c-256mb`, PostgreSQL 18, 1 GB). Check both plans and regions before applying.
3. Enter `FEE_SPONSOR_SECRET`, `TEST_FUNDS_TREASURY_SECRET` and `KEO_ENVELOPE_KEY` when prompted. Apply. Render creates the database first, then builds, runs `npm run db:migrate:hosted` and starts the service.
4. Wait for the deploy to show Live. The pre-deploy log must say `applied: 0001_core.sql, …, 0013_fx_snapshots.sql`.

At this point the app answers only on `https://keo-web.onrender.com` (or the name Render assigned) and redirects every page to `https://givewithkeo.com`, which is not yet connected. That is expected.

**3. Domain**

1. Render, `keo-web`, Settings, Custom Domains: `givewithkeo.com` and `www.givewithkeo.com` are listed (from the Blueprint). Note the exact targets Render shows.
2. Spaceship, Domains, `givewithkeo.com`, DNS (Advanced DNS). Keep every unrelated record (MX, TXT for mail or verification). Remove any `AAAA` record for `@` and `www`, and any parking `A` or `CNAME` record for them. Then add:

   | Type                        | Host  | Value                                            | TTL    |
   | --------------------------- | ----- | ------------------------------------------------ | ------ |
   | `ALIAS` (if offered) or `A` | `@`   | `keo-web.onrender.com`, or `216.24.57.1` for `A` | 30 min |
   | `CNAME`                     | `www` | `keo-web.onrender.com`                           | 30 min |

   Use the values Render's Custom Domains panel shows if they differ (Render documents `216.24.57.1` for apex `A` records). If a `CAA` record exists, it must allow `letsencrypt.org` and `pki.goog`.

3. Render, Custom Domains, Verify both. Wait until both show a certificate issued.

**4. Verify** (record the outputs in progress.md)

```bash
curl -sS https://givewithkeo.com/api/health
curl -sS https://givewithkeo.com/api/health/ready
curl -sSI https://www.givewithkeo.com/how-it-works | grep -iE '^(HTTP|location)'
curl -sSI https://keo-web.onrender.com/sign-in | grep -iE '^(HTTP|location)'
curl -sSI http://givewithkeo.com/ | grep -iE '^(HTTP|location)'
curl -sSI https://givewithkeo.com/ | grep -iE 'strict-transport|content-security|x-frame'
curl -sS https://givewithkeo.com/api/health/client
curl -sS -H 'X-Forwarded-For: 203.0.113.9' https://givewithkeo.com/api/health/client
echo | openssl s_client -connect givewithkeo.com:443 -servername givewithkeo.com 2>/dev/null | openssl x509 -noout -subject -issuer -dates
```

Expect: `{"status":"ok",…"environment":"hosted","database":"hosted-configured"}`; `{"status":"ready"}`; `308` to `https://givewithkeo.com/…` for `www` and the Render host; HTTPS redirect for `http://`; HSTS present; `trustProxy: true`, `shared: false`, and **the same `key` with and without the forged header** (if the key changes, set `KEO_TRUST_PROXY=0` and report it); a valid certificate for `givewithkeo.com`.

Then in a browser (Safari or Chrome with Touch ID, and a phone):

1. `https://givewithkeo.com`: home, how it works, demo (simulated, labelled), at 320, 375, 390 and 1440 px.
2. Create an account with a passkey, sign out, sign in, cancel a passkey prompt (nothing happens), and sign in as a second person in another browser (sees none of the first person's data).
3. Profile: set up the wallet (sponsored), then request test funds if the treasury holds at least 25 USDC.
4. Create a collection, share the invitation (link must start with `https://givewithkeo.com/invite#`), accept as the second person, confirm the check code, open it; pay in; check the receipt; release; open the explorer links.
5. Restart the service (Render, Manual Deploy, Restart) and confirm the account, collection and receipts are still there.

Passkeys made on `localhost` do not work on `givewithkeo.com` (a passkey belongs to one RP ID); everyone registers again on the public site.

## Operations

- Pause: set `KEO_SPONSORSHIP=off` or `KEO_GRANTS=off` in Render Environment and save (the service restarts). New steps answer "paused"; nothing is signed.
- Logs show error codes only: no keys, envelopes, tokens, URLs or bodies.
- Treasury: `curl -s https://horizon-testnet.stellar.org/accounts/<treasury G address>` before funded tests. Never lower the floor or limits to run a test.
- A Render deploy overlaps the old and new instance for about a minute; leases and the advisory migration lock make that safe.

## Rollback and recovery

- **Bad deploy:** Render, `keo-web`, Events, pick the last good deploy, Rollback. Turn auto-deploy off (Settings) until a fix passes CI. Migrations are forward-only and additive, so an earlier build of this hosting line runs against the newer schema. Do not roll back to a commit before Prompt 18: it has no PostgreSQL driver and would refuse to start.
- **Failed migration:** the pre-deploy step fails, the previous deploy keeps serving, and the migration's transaction is rolled back. Fix forward in a new migration; never edit an applied one (the checksum refuses it).
- **Stuck chain step:** leases expire within 60 s. Uncertain transactions are settled by **Check now** (by hash, never re-signed).
- **Backup:** check Render's Recovery tab for point-in-time recovery on the Basic plan on 25 Dec. For a logical backup, add your IP temporarily under `keo-db` Networking, then `pg_dump --format=custom --no-owner "<external URL>?sslmode=verify-full&sslrootcert=system" > keo-$(date +%F).dump` (Render's certificate must verify; if it does not, use the dashboard export instead of weakening TLS), and remove the IP rule.
- **Restore:** create a new database, `pg_restore --no-owner -d "<new URL>" keo-<date>.dump`, point `DATABASE_URL` at it, redeploy. Never restore over the live database.
- **Stop paying:** suspend `keo-web` and `keo-db` in Render (data kept while the database exists), or delete them after a backup.

## Risks and limits

- The apex service (`render.yaml`) is not deployed. Its claims come from local tests against PostgreSQL 16 and 18 (CI), a hosted-mode production build and Render's documentation. The private beta runs the same code on Render ([beta.md](beta.md)).
- Render does not document the `X-Forwarded-For` shape. On the beta service (22 Dec) the rightmost entry was a rotating Cloudflare address, so with `KEO_PROXY_HOPS=1` one visitor was spread over many keys and visitors could share one: limits were looser, not only stricter. The beta Blueprint uses `2`. `render.yaml` still has `1`; change it once the beta check gives one steady key with and without a forged header.
- One instance. Render's Basic database has no high availability; a database outage makes the app answer 503 on readiness and refuse writes.
- `givewithkeo.com` is registered; only the `beta` host points to Keo. The apex address does not.
- Hosted grants depend on a funded hosted treasury (faucet, maintainer only).
