# Keo replay verification • 22 December 2026

Keep this folder together. The SDK is already pinned in Keo. Run from the Keo repository root after npm ci, replacing DEMO_DIR with the location of this folder. Standalone users can install @stellar/stellar-sdk@17.4.0 in a separate directory and run the commands from there. Tested on Node 24.

    node DEMO_DIR/check.cjs --offline
    node DEMO_DIR/check.cjs
    node DEMO_DIR/check.cjs --horizon
    node DEMO_DIR/check.cjs --rpc
    node DEMO_DIR/evidence.test.cjs
    node DEMO_DIR/evidence.test.cjs --live-fallback

The last test simulates RPC NOT_FOUND for all eight records and queries real Testnet Horizon. Run the offline tests in CI. External services can expire or be unavailable.

The default command checks the archive first and then requests each transaction from Testnet RPC, using Testnet Horizon when RPC history or access is unavailable. A contradictory transaction fails verification. The checker never submits transactions or loads application credentials. Status goes to stderr. Successful runs emit the replay JSON on stdout. Exit 0 means the chosen mode passed, 1 means failure, and 2 means live verification was incomplete. A saved snapshot is never silently substituted for a live result.

## What can be verified

For each hash, the checker compares the live success result, ledger, time and envelope digest. It recalculates the transaction hash for Stellar Testnet and verifies the source signature. It checks the wallet authorization address and invocation, not the biometric method. Names and the B deadline come from project records.

Horizon omits the full event metadata. archive.json includes each returned transaction result and the Stellar InvokeHostFunctionSuccessPreImage encoded in XDR. This contains the original ordered events and return value from RPC transaction metadata. Their SHA-256 digest must equal the success value in the matching live result. The checks connect the accepted terms, collection creation, member payment identifiers and payout events to verified.json.

If both providers lose history, --offline still checks snapshot integrity and event consistency. It cannot establish independent ledger inclusion. The digest pinned in check.cjs guards against accidental changes, not coordinated replacement of this whole package. Keep the reviewed version in source control. No raw signed envelopes are distributed here.

## Integration

Use one copy of this folder. Keep the redesigned simulated collection flow as the primary action. Link Keo.html as the secondary recorded Testnet walkthrough. For a live check, run the CLI server-side or from the repository, report the time and source, and mark unavailable records clearly. Do not bundle the verifier into browser code. The replay HTML needs no network to render.
