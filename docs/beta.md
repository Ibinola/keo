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
- Before enabling any Testnet payments, configure separate beta sponsor and treasury identities and a new envelope key per [hosting](hosting.md). Check network, funding and fees first. With owner approval, update the switches in the staging Blueprint. Verify one contribution and one payout against Stellar Testnet. Hosting does not change fee caps.

## Control access

The seven-day invitation cookie opens the site. Account authentication still requires a passkey. Codes are reusable bearer credentials and can be forwarded. Share privately and never put them in URLs. Remove a digest and restart the service to revoke that code and its cookies. To close access entirely, suspend the beta web service. Static assets and liveness/readiness probes are public.

For rollback, disable new grants and sponsorship, suspend automatic deploys and restore the last working staging commit with the same database and hostname. Preserve keys and check pending transactions before any retry. Never reset the hosted database.
