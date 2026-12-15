# E7: recipient-only release

Throwaway experiment, not the product contract. Results and evidence: [docs/experiments.md](../../docs/experiments.md) (E7).

- `pot/`: Soroban contract. `__constructor(organizer, recipient, token, deadline, terms_hash)` needs both the organizer's and the recipient's authorization; `release(caller)` pays the whole settlement-token balance to the fixed recipient (rules D04). No setter, admin, withdraw, sweep or upgrade function.
- `run.mjs`: testnet run. Generates its own accounts and a `KEOTEST` asset (Friendbot only). Pot C also moves 0.05 Circle testnet USDC from the maintainer's `keo-e1` treasury and returns it, so that part needs the maintainer identity.

```bash
cd experiments/e7
npm ci
npm run build   # stellar contract build (project-local CLI 30.0.1)
npm test        # cargo test: 17 contract tests; needs the build first (creation tests deploy the wasm)
npm run live    # testnet run; writes evidence-<date>.json
```
