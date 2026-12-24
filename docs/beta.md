# Private beta checklist

Use [the staging Blueprint](../render.staging.yaml) on the staging branch. This is a separate paid service and PostgreSQL database. Confirm the current price with the owner before applying. Keep the apex domain, www, main deployment, temporary phone tunnel and localhost builds unchanged.

## Prepare

1. Confirm the staging commit passed GitHub CI. Check that the Blueprint source and web service both use staging.
2. Run `node scripts/beta-invite.mjs` once per tester. Store each code securely. Only the digest goes into Render. Join digests with commas for `KEO_BETA_INVITES`. Start with the owner's code.
3. In Render, create a Blueprint from Ibinola/keo using branch staging and path `render.staging.yaml`. Confirm only keo-beta-web and keo-beta-db are proposed. Start with no chain credentials. Leave both funding switches off.
4. In Spaceship, add only the beta CNAME pointing to the hostname Render assigns to keo-beta-web. Follow Render's domain verification instructions. Wait for TLS and verify the exact hostname before creating a passkey.

## Acceptance

- Check /api/health for hosted and testnet, and /api/health/ready for ready. Verify the proxy address handling in [hosting](hosting.md) using an invited session.
- In a fresh browser visit /profile and a collection link. Expect an invitation prompt. Verify a bad code fails. Check that an unauthenticated API request receives 403.
- Enter a valid code in Safari. Create a fresh account, sign out, sign back in, save a draft, restart the beta service and confirm the same account and draft remain. Phone tunnel and localhost passkeys stay on their original hosts.
- Test at mobile and desktop widths. Check the review checkbox, lock action, cancelled sign-in, FAQ, automatic checks, cover suggestions and photo upload.
- Turn on sponsorship first, alone, with [Sponsorship only](#sponsorship-only). Grants come later and need their own treasury identity ([hosting](hosting.md#secrets-and-accounts)) and approval. After both, verify one contribution and one payout against Stellar Testnet. Hosting does not change fee caps.

## Sponsorship only

Done on 22 December; grants followed the same evening with their own treasury. Both switches are on in the staging Blueprint. The steps stay here for a new environment. Render applies Blueprint file changes at once, without waiting for CI.

**Gate.** Do not activate while a new wallet is quoted above the 0.11 XLM cap; every wallet setup would be refused. See [network fees](network-fees.md#check-before-activation).

**Keys.** The maintainer makes these in a terminal at the main checkout, which has the project CLI. Use new names. Never reuse `keo-e1`, the local sponsor, the phone-test sponsor or a future production key. Never put a value in chat, a screenshot or the repository.

1. Create and fund the sponsor (test XLM from Friendbot):

   ```bash
   .tools/bin/stellar keys generate keo-beta-sponsor --network testnet --fund
   ```

2. Note its public address. This one is safe to share and is what balance checks use:

   ```bash
   .tools/bin/stellar keys public-key keo-beta-sponsor
   ```

3. In Render open `keo-beta-web`, then Environment. Copy the secret without showing it, then paste it as `FEE_SPONSOR_SECRET`:

   ```bash
   .tools/bin/stellar keys secret keo-beta-sponsor | pbcopy
   ```

4. Make the envelope key and paste it as `KEO_ENVELOPE_KEY`:

   ```bash
   openssl rand -base64 32 | tr -d '\n' | pbcopy
   ```

5. Choose "Save only", so nothing restarts yet. Clear the clipboard:

   ```bash
   pbcopy < /dev/null
   ```

The envelope key encrypts stored signed transactions. Keep it for the life of this database: replacing it makes pending ones unreadable. The sponsor's secret also stays in the local Stellar CLI configuration in plain text; protect that computer account.

**Order.** Enter the keys first, then merge. Render does not ask for `sync: false` values when an existing Blueprint updates. If a key is missing, sign-in and drafts still work, but every network step reports that it is not configured.

**After activation.** Check readiness, that grants are still paused, one fresh wallet on the iPhone, its fee on Testnet and the sponsor balance.

**Turn off.** Set `KEO_SPONSORSHIP` to `off` in the staging Blueprint. Keep both keys so steps already sent can be reconciled.

## Control access

The seven-day invitation cookie opens the site. Account authentication still requires a passkey. Codes are reusable bearer credentials and can be forwarded. Share privately and never put them in URLs. Remove a digest and restart the service to revoke that code and its cookies. To close access entirely, suspend the beta web service. Static assets and liveness/readiness probes are public.

For rollback, disable new grants and sponsorship, suspend automatic deploys and restore the last working staging commit with the same database and hostname. Preserve keys and check pending transactions before any retry. Never reset the hosted database.
