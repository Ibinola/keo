# Contract builds and Testnet deployment

Build provenance and deployment evidence for the M1 contracts ([factory](../contracts/factory/README.md), [pot](../contracts/pot/README.md)). Decisions: D22, D23, D28, D29. Stellar Testnet only; no mainnet, no real funds.

## Release build (D29)

| Item            | Value                                                                             |
| --------------- | --------------------------------------------------------------------------------- |
| Rust            | 1.100.1 (`20ddd0171 2026-11-25`), pinned in `rust-toolchain.toml`                 |
| Target          | `wasm32v1-none`                                                                   |
| Soroban SDK     | 30.0.0 (locked in `contracts/Cargo.lock`)                                         |
| Stellar CLI     | 30.0.1 (`f2a7b741`), project-local `.tools/bin/stellar`; build optimizes          |
| Factory wasm    | `e818826658460d01826377ccd4754ceae3d140465dc21201a141354f9eb8d5a5` (10,133 bytes) |
| Pot wasm        | `3d54961efd9312e25e32bb7ac60a503a06eb3ce129b0a4badc6b2bd329b48200` (5,604 bytes)  |
| Expected hashes | `contracts/release.sha256`, enforced by CI and `npm run test:contracts`           |

```sh
cd contracts
../.tools/bin/stellar contract build --locked
node ../scripts/verify-wasm.mjs      # or: (cd target/wasm32v1-none/release && sha256sum -c ../../../release.sha256)
```

Reproducibility, checked 16 Dec: the same hashes come from a macOS arm64 build, a fresh clone built at a different path with a separate target directory, and CI's Linux x86_64 build. Building the same source with Rust 1.97.1 gives pot `63c730a2…e6ec` and factory `c68399df…de79`, the hashes recorded in Prompt 09A: the floating `stable` channel was the only cause of the earlier mismatch.

## Testnet deployment (16 Dec 2026)

Stellar Testnet (`Test SDF Network ; September 2015`, protocol 30, RPC 30.0.1). Built and deployed from commit `eb8f45a`; the contract sources and `Cargo.lock` are unchanged since the reviewed commit `2901925`. Deployer: `keo-e1` (`GC724N5VIFPS6R5AGQH45SQACR2QTRGJFVML5LCCBNY353TAOZHESSD2`); the factory has no admin, so the deployer holds no power over it. Evidence files: [deployment.json](../contracts/testnet/evidence/deployment.json), [acceptance.json](../contracts/testnet/evidence/acceptance.json); their provenance (source commit `eb8f45a`, evidence commit `f059412`, SHA-256 of each file, the three runs) is recorded in [deployments.json](../contracts/testnet/deployments.json) (D31). These files are historical and never edited.

| Item                   | Value                                                                                                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Factory                | [`CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4`](https://stellar.expert/explorer/testnet/contract/CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4)                                                                |
| Factory executable     | wasm `e818826658460d01826377ccd4754ceae3d140465dc21201a141354f9eb8d5a5`                                                                                                                                                                |
| Pinned pot wasm        | `3d54961efd9312e25e32bb7ac60a503a06eb3ce129b0a4badc6b2bd329b48200`                                                                                                                                                                     |
| Allowlist              | Circle testnet USDC only: SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (D30)                                                                                                                                         |
| Token identity         | Issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` as listed on Circle's USDC address page (read 16 Dec); SAC ID derived from `USDC:<issuer>` matches; on-chain `decimals` 7, `symbol` USDC, executable `stellar_asset` |
| Pot A (main)           | [`CDLEQ3X5WPPQEZ6UJXZHYUNB2OUD7AAVKRNRDH4IF5NB6FBS5STHE26B`](https://stellar.expert/explorer/testnet/contract/CDLEQ3X5WPPQEZ6UJXZHYUNB2OUD7AAVKRNRDH4IF5NB6FBS5STHE26B)                                                                |
| Pot B (short deadline) | [`CB3TXI2VMDH74335KBMODL5AZ7ROSWFFVDVSYLPUTB274SAYKBO32XFH`](https://stellar.expert/explorer/testnet/contract/CB3TXI2VMDH74335KBMODL5AZ7ROSWFFVDVSYLPUTB274SAYKBO32XFH)                                                                |

| Step                | Transaction                                                                                                                | Ledger  | Fee charged (XLM) | CPU instructions | Write bytes |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------- | ---------------- | ----------- |
| upload pot wasm     | [`2dd389d0…`](https://stellar.expert/explorer/testnet/tx/2dd389d009c2f0579f49a15737085e4e38599c1c36f31aadc44b021ab554bcb4) | 6277375 | 1.9843645         | 5,818,273        | 5,704       |
| upload factory wasm | [`3114058b…`](https://stellar.expert/explorer/testnet/tx/3114058be56296c22de8548e98222dc592a01982414b2856a5adf43061e610b0) | 6277376 | 3.2136844         | 9,626,194        | 10,236      |
| deploy factory      | [`8905e728…`](https://stellar.expert/explorer/testnet/tx/8905e72877fdbb21fe98eadf9c6a3eaa38933fffb4c7001482291f8b3a891902) | 6277377 | 79.7638796        | 1,081,722        | 256         |

Independent read-back through RPC after deployment: network passphrase, factory executable hash, `pot_wasm_hash()` and `allowed_tokens()` all equal the values above.

Storage and TTL: the network's `max_entry_ttl` is 3,110,400 ledgers, equal to the contracts' 180-day `TTL_EXTEND`; host 30.0.1 clamps persistent and instance extensions to the maximum (only temporary entries would fail, and none are used). After the run (ledger 6,277,447) the factory instance and code live until ledger 9,387,776, the pot code until 9,387,802 and the pot instances until 9,387,802 (A) and 9,387,816 (B), about 180 days. The pot code was uploaded with the 7-day minimum (live until 6,398,334); the first pot constructor's instance extension also extended that shared code entry, which is why pot A's creation cost 50.24 XLM and pot B's 1.15 XLM.

### Acceptance tests with ordinary accounts

Accounts (Friendbot-funded; keys only in the Stellar CLI config, outside the repository): organizer `GANCSQWQ…43FX`, recipient `GBWJ3SYY…C6UM`, stranger `GAJWVUOK…YSWY`, members `GCCSD2MY…XATE` and `GBUVH7M7…HEHEM`; treasury `keo-e1`. Full keys are in `acceptance.json`. Ordinary-account signatures were used both ways: the recipient signed an address-credential authorization entry for `accept` A (submitted and paid by the treasury account, not the Keo sponsor service), and every other success was signed by its source account. Successes are submitted transactions whose status and resulting state were read back through RPC; expected failures are simulations (nothing was submitted to obtain a failure).

| #                                                            | Transaction                                                                                                                | Ledger  | Fee charged (XLM) | Result      |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------- | ----------- |
| 1 USDC trustline GBWJ3S                                      | [`bb835e8f…`](https://stellar.expert/explorer/testnet/tx/bb835e8f999d62260523b6b293b554e8aba5a38a78c671d55ecb9b272e0e3e18) | 6277389 | 0.0000100         |             |
| 2 USDC trustline GCCSD2                                      | [`404c4e11…`](https://stellar.expert/explorer/testnet/tx/404c4e11b2343ee075b4e4651b3d078261148cccc2b177415705a0e029ce9ec7) | 6277390 | 0.0000100         |             |
| 3 USDC trustline GBUVH7                                      | [`68d23987…`](https://stellar.expert/explorer/testnet/tx/68d239873073345e73686b1023698702097a8d348951836d2985110a80e23dd0) | 6277391 | 0.0000100         |             |
| 4 treasury funds member1                                     | [`3eff6ba6…`](https://stellar.expert/explorer/testnet/tx/3eff6ba63b62bd3fa8ee8a17e842745431afbdb7027e037be5bdbd99dd7980da) | 6277398 | 0.0000100         |             |
| 5 treasury funds member2                                     | [`7983f333…`](https://stellar.expert/explorer/testnet/tx/7983f333e71946e3d2eb65afa90ac5b46ff08fbf6dcbab2b5ae95167c07d74d1) | 6277399 | 0.0000100         |             |
| 6 recipient accepts offer A (signed entry, treasury submits) | [`f71cb437…`](https://stellar.expert/explorer/testnet/tx/f71cb4371ac5b144a63bb92b3e1cf3bbc1a7944a44c0361dc938ef948f18bf65) | 6277401 | 0.0382823         | `f5b16bb1…` |
| 7 organizer creates pot A                                    | [`72f05b98…`](https://stellar.expert/explorer/testnet/tx/72f05b98be1188c8dc171bb83abb6805a8b849b6aa85ce47d93e650ae3670f27) | 6277403 | 50.2398333        | `CDLEQ3X5…` |
| 8 member pays 1500000 to CDLEQ3 #1                           | [`cadd94df…`](https://stellar.expert/explorer/testnet/tx/cadd94dfc33c72cb4151e7b92051182c34be9edef220dd0f01656e91f1d3c872) | 6277405 | 0.0404624         |             |
| 9 member pays 1000000 to CDLEQ3 #2                           | [`043add2d…`](https://stellar.expert/explorer/testnet/tx/043add2dd6c55ea36c3d80ac7b112c05157b67d21f77ddf4d9eb51081c6fd73a) | 6277406 | 0.0006718         |             |
| 10 member pays 500000 to CDLEQ3 #1                           | [`6555c47d…`](https://stellar.expert/explorer/testnet/tx/6555c47da25100c13fa0446f1f451d8475dd203ce992b3f90377397a819d57ad) | 6277407 | 0.0006718         |             |
| 11 organizer releases pot A before the deadline              | [`63466194…`](https://stellar.expert/explorer/testnet/tx/63466194b2a9fe68223b20a7fe4d7c4f36c121fd4d5e24decf0a1a6348c54e6e) | 6277409 | 0.0008869         | `3000000`   |
| 12 stranger releases empty pot A                             | [`201ed13e…`](https://stellar.expert/explorer/testnet/tx/201ed13e3105572c50f5d88b6ee7606c4f003ebefbf5e10951e027fa7416b7cb) | 6277410 | 0.0002380         | `0`         |
| 13 member pays 500000 to CDLEQ3 #2                           | [`ac0c538e…`](https://stellar.expert/explorer/testnet/tx/ac0c538e6aa407e00b3b6ca0ed34257530efa6e7be45fb463b5105c75b459f02) | 6277411 | 0.0006718         |             |
| 14 stranger releases late payment from pot A                 | [`8afdf89d…`](https://stellar.expert/explorer/testnet/tx/8afdf89dcd5c6f73b590fe644c87f0c8bb6017f3df9631903b8ba24ffe05b382) | 6277412 | 0.0008869         | `500000`    |
| 15 recipient accepts offer C                                 | [`b49bda2d…`](https://stellar.expert/explorer/testnet/tx/b49bda2df0d5cb31255c136f9eba92fb7c4ee730a1df95c721854b89a89d6317) | 6277413 | 0.0378382         | `1afdcbf8…` |
| 16 recipient revokes offer C                                 | [`9d31d4da…`](https://stellar.expert/explorer/testnet/tx/9d31d4daff913c56d740c0c095da9c2029e1bd4ad939d5dbbfda81f98f885258) | 6277414 | 0.0005371         |             |
| 17 recipient accepts offer D (expires in 40 s)               | [`38086056…`](https://stellar.expert/explorer/testnet/tx/38086056a74349e59958a839057aef67839d6a67c17179c3eb73a2db706bf61b) | 6277415 | 0.0378382         | `74ecb3ec…` |
| 18 recipient accepts offer B (source-account signature)      | [`d620f29c…`](https://stellar.expert/explorer/testnet/tx/d620f29c193aa77a680913114acf931b3287b140aab469e9cc2b1344387ec400) | 6277416 | 0.0378382         | `e4c464f5…` |
| 19 organizer creates pot B (deadline in about 120 s)         | [`bec0ee3f…`](https://stellar.expert/explorer/testnet/tx/bec0ee3f1a484833b0d7d42a3ab71a4e7d1532eab5b9cd7f2a5290f540eb2ece) | 6277417 | 1.1545331         | `CB3TXI2V…` |
| 20 organizer releases empty pot B                            | [`916dea95…`](https://stellar.expert/explorer/testnet/tx/916dea9562cfe40ab14c71ffd4bf896420385f0b555b1be0c9e146b3eabd336a) | 6277418 | 0.0002374         | `0`         |
| 21 member pays 500000 to CB3TXI #1                           | [`c44ea817…`](https://stellar.expert/explorer/testnet/tx/c44ea817a0f0f1a8cb39cb22d07fcb81172db591a19d2b3e45c6b6e53c3eda57) | 6277419 | 0.0404624         |             |
| 22 stranger releases pot B after the deadline                | [`42bc1fca…`](https://stellar.expert/explorer/testnet/tx/42bc1fca47432f87f8172ce2fa7ffe59bb02f91b65fe65a9725dbb6578318dff) | 6277442 | 0.0008869         | `500000`    |
| 23 recipient returns 0.40 USDC to the treasury               | [`b3692cdc…`](https://stellar.expert/explorer/testnet/tx/b3692cdc776d8e1794a5daf15a2100755e28c57c35daca2247d31d6a7bf0e021) | 6277444 | 0.0000100         |             |

Transactions 1 to 3 come from a first run that stopped after the trustlines because of a script bug (a balance query on accounts without a trustline); no USDC had moved. They are stored in `acceptance.json` under `earlierRunTxs` and are a separate, interrupted run (`acceptance-2026-12-16-interrupted`); transactions 4 to 23 are the complete run.

| Test (architecture)      | Shown                                                                                                                                                                                                                                                                            | How                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 1 Unauthorized creation* | `create` before acceptance: `#10 NotAccepted`; stranger signing the recipient's `accept` entry, `create` without or with a stranger's signature in the organizer entry: `Error(Auth, InvalidAction)`                                                                             | Simulated                       |
| 1 Accept, then create    | Recipient accepts exact offer A (tx 6); organizer creates pot A at the predicted `pot_address` (tx 7)                                                                                                                                                                            | Submitted                       |
| 2 Altered terms*         | Acceptance of A cannot create A with another deadline, terms hash, salt, expiry, recipient or organizer (`#10`), or token (native XLM SAC, `#2 TokenNotAllowed`)                                                                                                                 | Simulated                       |
| Revoked or expired       | Revoked acceptance C (txs 15, 16): `#10`; expired offer D (tx 17, 40 s window): `#3 OfferExpired`; signature past its expiration ledger: `Error(Auth, InvalidInput)`                                                                                                             | Simulated after submitted setup |
| 9 Replay*                | Second `create` of A and a new `accept` of A: `#8 SaltUsed`; replaying the recipient's signed entry: `Error(Auth, ExistingValue)` (nonce consumed)                                                                                                                               | Simulated                       |
| Verification rules       | Network, factory executable hash, `is_pot`, registry record = offer A, pot executable = pinned hash, `config()` = record and factory, token = Circle USDC; a non-pot address is not registered                                                                                   | Read-back                       |
| 5 Missing authorization* | Stranger release of A before the deadline: `#1 NotAuthorized`; naming the organizer without its signature or with a stranger's: `Error(Auth, InvalidAction)`                                                                                                                     | Simulated                       |
| Contributions            | Three USDC transfers to pot A's W addresses (member 1 twice, member 2 once; txs 8 to 10)                                                                                                                                                                                         | Submitted                       |
| 6 Organizer release      | 3,000,000 base units to the fixed recipient (tx 11); recipient +3,000,000, pot 0                                                                                                                                                                                                 | Submitted, read-back            |
| 7 Repeated releases*     | Empty public release returns 0, state unchanged (tx 12); late payment (tx 13) released by the stranger (tx 14)                                                                                                                                                                   | Submitted, read-back            |
| 7 Zero balance           | Empty organizer release of pot B returns 0, `is_public` stays false, stranger still refused (`#1`)                                                                                                                                                                               | Submitted, simulated            |
| 7 Deadline*              | Pot B: stranger refused at ledger time 1,797,410,749 < deadline 1,797,410,849 (simulated); stranger release succeeded in ledger 6,277,442, closed 15 s after the deadline (tx 22). The exact `deadline - 1` / `deadline` boundary was not hit live; it is covered by local tests | Simulated, submitted            |

### Reconciliation (exact integer base units, 7 decimals)

E3 accounting (`experiments/e3/lib.mjs`) rebuilt each pot from RPC `transfer` events alone, with every event fed twice to show replay safety:

| Pot | Payments | Contributors | Per member                                           | Paid in   | `state().released` | Payouts | Balance after |
| --- | -------- | ------------ | ---------------------------------------------------- | --------- | ------------------ | ------- | ------------- |
| A   | 4        | 2            | #1: 2 payments, 2,000,000; #2: 2 payments, 1,500,000 | 3,500,000 | 3,500,000          | 2       | 0             |
| B   | 1        | 1            | #1: 1 payment, 500,000                               | 500,000   | 500,000            | 1       | 0             |

The recipient received exactly 4,000,000 (0.40 USDC) and returned it to the treasury (tx 23). Members ended at 0. Treasury USDC: 18.2975000 before and after.

| Account                        | XLM at start (treasury: before deployment; others: Friendbot) | XLM after the run            | USDC after          |
| ------------------------------ | ------------------------------------------------------------- | ---------------------------- | ------------------- |
| `keo-e1` treasury and deployer | 9,999.2579474                                                 | 9,914.2577166                | 18.2975000          |
| Organizer                      | 10,000.0000000                                                | 9,948.6045093                | none (no trustline) |
| Recipient                      | 10,000.0000000                                                | 9,999.8859283                | 0                   |
| Stranger                       | 10,000.0000000                                                | 9,999.9979882                | none (no trustline) |
| Members 1, 2                   | 10,000.0000000 each                                           | 9,999.9183934; 9,999.9986464 | 0; 0                |

Fees, by run (corrected in Prompt 10; the 09B text gave the combined acceptance figure as the run's own):

| Run                                  | Transactions | Fees (XLM)  |
| ------------------------------------ | ------------ | ----------- |
| Deployment                           | 3            | 84.9619285  |
| Acceptance, interrupted (trustlines) | 3            | 0.0000300   |
| Acceptance, complete                 | 20           | 51.6328067  |
| All recorded runs                    | 26           | 136.5947652 |

The factory deploy (79.76) is almost all rent for 180 days of factory code and instance; pot A's creation (50.24) includes 180-day rent on the shared pot code. `feesTotalStroops` in `acceptance.json` covers the complete run only. Typical costs: `accept` 0.038 XLM (45-day acceptance entry), `create` 1.15 XLM, first transfer into a pot 0.040 XLM (new balance entry), later transfers 0.00067 XLM, `release` 0.00089 XLM, empty `release` 0.00024 XLM.

### Read-only verification

```sh
npm run verify:deployment            # add -- --json for a machine-readable report
```

No wallet, keys, signing, faucet or submitted transaction: only RPC simulations of view functions, RPC ledger-entry and transaction reads, and public Horizon reads (override with `KEO_RPC_URL`, `KEO_HORIZON_URL`). It checks the evidence files against [deployments.json](../contracts/testnet/deployments.json); network identity; factory and pot executables against the deployed release; the pinned pot hash and USDC-only allowlist; the token's derived contract ID, decimals and type; registry membership, records and pot configuration; every recorded transaction's status, ledger and fee on RPC and Horizon; per-member payment reconciliation and payouts from Horizon's balance changes; live pot state; and storage lifetimes. Results are `verified`, `changed` (a live value moved in a way the contracts allow, such as a later payment), `failed`, `unavailable` or `info`. Unavailable is never a pass: exit code 0 means nothing failed or was unavailable, 1 means a failure, 2 means some evidence could not be read. RPC keeps transactions about 7 days; Horizon keeps Testnet history from ledger 128, so transaction checks keep working after RPC retention ends. A Testnet reset would make the deployment checks fail, correctly. The live balance and state checks describe the time of the run; immutable facts (executables, configuration, registry, recorded transactions) do not change. Validation rules have offline tests: `npm run test:deployment`. Results on 16 Dec: [assurance.md](assurance.md#read-only-verification-npm-run-verifydeployment).

### Reproduce (no secrets in the repository)

```sh
cd contracts
../.tools/bin/stellar contract build --locked && node ../scripts/verify-wasm.mjs
npm --prefix testnet ci
node testnet/deploy.mjs --new-deployment   # a new factory; needs CLI identity keo-e1 with XLM
node testnet/acceptance.mjs                 # creates keo09b-* identities via Friendbot; needs 0.40 USDC in keo-e1, all returned
```

Since Prompt 10 each run writes its own `evidence/<kind>-<UTC run id>.json` with its source commit and status (`running`, then `complete`); nothing is overwritten and no run copies another's transactions. `acceptance.mjs` reads `evidence/deployment.json` unless `--deployment <file>` (a path from the repository root) names another. A new deployment or run is added to `deployments.json` by hand, as a new entry. These script changes are syntax-checked and unit-tested, but have not been run against the network (no transactions in Prompt 10).

### Limitations

- Ordinary (G) accounts only in this run. Passkey smart-account `accept`, `create` and `revoke` through the restricted sponsor are shown separately in Prompt 11 (below).
- Expected failures were simulated, not submitted. The exact deadline boundary was not demonstrated live.
- The app-side verifier (`packages/shared`) and terms hash recomputation (D24) do not exist; the verification rules were checked by this script.
- `KEOTEST` is not on this factory's allowlist; its factory is a later milestone. Unaudited contracts; testnet only.
- The RPC keeps about 7 days of transactions; after that, use the explorer links or Horizon.

## Passkey factory proof (Prompt 11, 16 Dec 2026)

Verdict: **passed**. Two passkey smart accounts completed the mandatory recipient acceptance and organizer creation on the deployed factory `CBQJTPET…MTZ4` (no new factory, no contract change), each approval a real Touch ID WebAuthn assertion with user verification, every transaction built, simulated, capped and paid by the restricted sponsor (D35). The four factory transactions were first recorded "uncertain" by a harness bug and then confirmed read-only (below). Test fixture; Testnet only.

| Item                | Value                                                                                                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication      | WebAuthn platform authenticator, `userVerification: required`, Touch ID; origin `http://localhost:5174`, RP ID `localhost`; the Claude desktop app's built-in browser (Chrome 156 engine) on one Mac |
| Dorcas (organizer)  | `CDGAEZA2INMSTLTWYJA7YKKM7QT54XCFZR744CAXRXONLGDZIEUX4W7F`, new credential (ID hash `9cf8d14a…`)                                                                                                     |
| Nafiu (recipient)   | `CBNUCIJQG6QMSE3XMND5HYSVDEA23H2I23IO7NYGL334WCIFYAYNCEX7`, new credential (ID hash `e9872cb7…`)                                                                                                     |
| Account code        | OZ stellar-accounts v0.8.0 wasm `c514d35e…b9e1`, WebAuthn verifier `CC7EKIHQ…OM3F`                                                                                                                   |
| Sponsor (fee payer) | `GC7ZLFZR…X736`; treasury `keo-e1` is a separate identity and was not used                                                                                                                           |
| Collection          | "Nafiu's Wedding", Minimum, ₦2,000 at the demo rate ₦1,600 = 1 USDC: 12,500,000 base units; Circle testnet USDC                                                                                      |
| Offer digest        | `e0dbb8f129464bf58cc86bfa5953e93eef1af5f8c08b2c324df5661e16b45669`                                                                                                                                   |
| Terms hash (D24 v1) | `068b31e49ab7cd6856b7efc6f8e525cfb32891f02805db588c99679d1c278a09`; canonical terms and blinding published in the evidence (fixture only; production keeps the blinding private)                     |
| New pot             | `CDSAT4QDYWTDWHZNWDIT5WCKVXWY7SNZ2MQMDLW5VALFXOFORYXWDTOV`, pinned pot wasm `3d54961e…8200`, registered, created ledger 6,278,767                                                                    |
| Source              | harness commit `1fe8d47`; `@stellar/stellar-sdk` 17.4.0, `smart-account-kit` 0.11.1, `@simplewebauthn/browser` 13.3.0, Stellar CLI 30.0.1, Node 24.7.0                                               |

| Transaction                                     | Hash                                                                                                                         | Ledger    | Fee (stroops) | Sponsor cap |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------- | ------------- | ----------- |
| Dorcas wallet deployment (passkey registration) | [367ee001…c180](https://stellar.expert/explorer/testnet/tx/367ee0017be142d72b5392abfce4d6a6fbad91bc7e8d2bc19bf23e0d432ac180) | 6,278,570 | 426,370       | E5 policy   |
| Nafiu wallet deployment (passkey registration)  | [e0c14879…33b3](https://stellar.expert/explorer/testnet/tx/e0c148795b86ab20cec7c318c3f484ce8093feff055db1d6a34e4e4c345c33b3) | 6,278,573 | 426,370       | E5 policy   |
| A. Nafiu `factory.accept` (main)                | [c0afcf80…82f5](https://stellar.expert/explorer/testnet/tx/c0afcf80275d63e94e423e58e9246c0ad687bd89c6290a9fcaa818f88d4d82f5) | 6,278,738 | 1,236,863     | 3,000,000   |
| B. Dorcas `factory.create` (main)               | [d2cefd1c…f614](https://stellar.expert/explorer/testnet/tx/d2cefd1cc26c1a1d4eee801b16ee663a48984bde73030f600a672868a15ff614) | 6,278,767 | 12,470,201    | 30,000,000  |
| Nafiu `factory.accept` (revocation check)       | [08569712…b974](https://stellar.expert/explorer/testnet/tx/0856971271371defaec09b4870663357746ea60eeffe0b367ca71af86e69b974) | 6,279,072 | 392,705       | 3,000,000   |
| Nafiu `factory.revoke` (revocation check)       | [16039d0a…d9e4](https://stellar.expert/explorer/testnet/tx/16039d0a66a1ea7aed5c87eaf4775d7300ddd790c8a2bd0ebe8066f78766d9e4) | 6,279,097 | 11,826        | 3,000,000   |

Factory transactions 14,111,595 stroops (1.4111595 XLM), wallet deployments 852,740 (0.0852740 XLM), all paid by the sponsor; its balance fell by exactly the four factory fees (9,999.4768544 → 9,998.0656949 XLM). Dorcas and Nafiu held 0 XLM and 0 USDC before and after. Fee caps came from enforce-mode simulation with passkey signatures (accept minimum resource fee 1,425,539; create 14,343,350 stroops), about 2× observed; the 50 XLM storage-rent case would be refused (F3).

**On-chain authorization.** Each factory envelope carries one address-credential entry from the expected party (Nafiu for `accept`/`revoke`, Dorcas for `create`) for exactly that function, with one `External` WebAuthn signer whose key embeds that role's own credential ID; the smart account's `__check_auth` verified the P-256 signature in the transaction. Before submission the genuine signatures were also tested in enforce-mode simulation: one flipped bit, changed offer terms (deadline + 1 s) and the signature presented as the other party's authorization all failed with `Error(Auth, InvalidAction)`.

**Negative and consistency checks** (evidence: `passkey-…a303c7.json`, `passkeyrecovery-…05ca92.json`): create before acceptance `#10`; accept of an expired offer `#3`; sponsor refuses `release`, an unknown offer and an inherited property name; a deliberately cancelled Touch ID prompt (`NotAllowedError`) submitted nothing; after creation the acceptance is consumed, a duplicate create fails `#8`, and replaying the consumed create or accept signature fails `Error(Auth, InvalidInput)`; after the confirmed revoke `is_accepted` is false, create fails `#10`, and replaying Nafiu's earlier acceptance cannot restore it (D34). Not run live: "create with changed terms while an acceptance is stored", because the automatic post-accept step was skipped by the bug below; it is covered by the genuine-signature tamper check above and by contract tests.

**Uncertain outcomes and recovery.** SDK 17 `Transaction.hash()` returns a `Uint8Array`, whose `toString('hex')` gives comma-separated decimals. The sponsor stored and polled that string, swallowed the resulting RPC errors and reported all four (successful) transactions as uncertain after 60 s. Each was sent once; nothing was resubmitted and no extra approval was requested. `experiments/e4/p11-recover.mjs` then confirmed them read-only (RPC and Horizon, recomputed envelope hashes, decoded authorization, views, replay simulations): 39 of 39 checks. The original run file is unchanged (status `running`). Two earlier recovery files are kept and marked superseded: their authorization check wrongly expected a 65-byte signer key (the OZ key data is the 65-byte P-256 key plus the credential ID); the second was an operator sequencing error. Fix: `submission.mjs` (explicit 64-hex hash, RPC hash cross-check, counted poll errors, reconcile by hash before any resend of the identical envelope, single-use requests) with 5 offline regression tests.

**Debug runs (not evidence).** Before the real run, two dry runs with a Chrome DevTools virtual authenticator submitted no factory transaction but deployed four throwaway sponsor-paid wallets: `CDFEJSRO…6WQV`, `CD5NPIRC…CUXE`, `CCMNWCDY…4PKU`, `CDEEG2LT…54VR`.

**Reproduce.** `npm --prefix experiments/e4 ci && npm --prefix experiments/e4 run p11` (needs Google-Chrome-class WebAuthn with a platform authenticator and the E5 sponsor key in `experiments/e4/.local/`, created and Friendbot-funded on first start), open <http://localhost:5174/p11>, create both wallets, then approve in order: Nafiu accept, Dorcas create, Nafiu accept and revoke of the second offer. Each server start writes a new `evidence/passkey-<run id>.json`. Verify without keys: `npm run verify:deployment`.

**Limitations.** Both passkeys are on one Mac and one person acted in both roles: separate accounts and credentials, not independent people or cross-device use. The RP ID is `localhost`, so these passkeys cannot be used on a hosted origin; a hosted app needs its own RP ID and new credentials (and a domain change would orphan credentials again). Local harness and sponsor (in-memory rate limits and request store), not the production app, authentication service or sponsor. The harness relies on one internal kit helper (`resolveConnectedContextRuleIds`) to pick the context rule. No USDC moved and no release was made. K02, K03 and K06 remain app work.

## App journey on Testnet (Prompt 15, 17 Dec 2026)

Verdict: **passed with a virtual passkey**. The signed-in app (production build, `next start` on `http://localhost:3200`, RP ID `localhost`) ran the whole journey against the deployed factory `CBQJTPET…MTZ4`: two accounts in separate browser contexts deployed their passkey wallets, the organizer invited the recipient, the recipient joined and accepted, withdrew (revoke confirmed, `is_accepted` false), was invited again and accepted again, read a check code that the organizer confirmed after one wrong attempt, and the organizer opened the collection; then one account ran a self-collection (accept and create, both its own passkey). Every approval was a fresh WebAuthn assertion from a **Chrome DevTools virtual authenticator** (user verification on), not Touch ID. Command: `KEO_E2E_TESTNET=1 npm run test:e2e` with the sponsor, envelope key and treasury from the environment (22 of 22 steps). All hashes below were re-read from Horizon (`successful: true`, source = sponsor `GC7ZLFZR…X736`) and both pots from the factory (`is_pot`, pot wasm `3d54961e…8200`, stored organizer and recipient).

| Step                                            | Transaction                                                                                                                  | Ledger    | Fee (stroops) | Cap        |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------- | ------------- | ---------- |
| Organizer wallet `CB6H7UUT…GWKO` deployed       | [c0de6f4f…97d1](https://stellar.expert/explorer/testnet/tx/c0de6f4fb814b2f9bc2ca0416ff582ed09cb15ef7e4504365f47994dc05497d1) | 6,296,068 | 507,178       | 1,100,000  |
| Recipient wallet `CCNT45J6…TTEW` deployed       | [32109b71…12f8](https://stellar.expert/explorer/testnet/tx/32109b71accad7acbfab5901a2f1b0584807f17a5bae9137da4b88fa4a5912f8) | 6,296,070 | 507,178       | 1,100,000  |
| Recipient `factory.accept`                      | [d8fb3a76…c969](https://stellar.expert/explorer/testnet/tx/d8fb3a763aa635f4284f33d34ee7e6de3e90ce447ea42df68b4292254575c969) | 6,296,072 | 1,479,101     | 3,000,000  |
| Recipient `factory.revoke` (D34)                | [896ed60d…ef09](https://stellar.expert/explorer/testnet/tx/896ed60d3c6f836815ae54d436dcbb91cd5842702f3837c5b8d8b3de0fe5ef09) | 6,296,074 | 11,844        | 3,000,000  |
| Recipient `factory.accept` (new offer)          | [6702e9e4…5d23](https://stellar.expert/explorer/testnet/tx/6702e9e48efff153514b20a038c4f4dfb5f047baf67754aa5058b02023e55d23) | 6,296,076 | 468,148       | 3,000,000  |
| Organizer `factory.create`, pot `CB5MGZGT…I6G5` | [30c863ab…ccf4](https://stellar.expert/explorer/testnet/tx/30c863ab171becc0c481a6d13b280d780b6dcc461b492286ecf645fd81b3ccf4) | 6,296,078 | 14,944,835    | 30,000,000 |
| Self-collection `accept`                        | [ec0bb3b6…2301](https://stellar.expert/explorer/testnet/tx/ec0bb3b64296cbfd84ba5a7705e0b3dca518521e725645e7fd70ae9b51552301) | 6,296,080 | 468,148       | 3,000,000  |
| Self-collection `create`, pot `CB6MALST…UT5S`   | [fb911b4b…4147](https://stellar.expert/explorer/testnet/tx/fb911b4b9f19cae83bfa547487b0960621a3eb71e290a4f43cd23d7e946a4147) | 6,296,082 | 13,933,863    | 30,000,000 |

The self-collection acceptance was recovered from the sponsor history and matched to the identical offer in the next creation. Run `npm run verify:deployment` to check [all eight transactions](../contracts/testnet/evidence/app-20261217.json), both wallet executables and default signer fingerprints, and both registered pots. Full pot IDs: two-party `CB5MGZGTBJYYXZJ3J5ZEHGFJPNXMK4WLRO342LO6EH2FB7ZWVSWSI6G5`, self `CB6MALST664OOX6KGCDBJW5XQCNBS562ZU7FU2PX3LS5J7H4ZEVXUT5S`. Sponsor balance afterwards: 9,989.7640294 XLM.

**Grant.** The request was refused with `GRANT_REFUSED`: the treasury `keo-e1` holds 18.2975 USDC, below the 20 USDC floor. No limit was lowered, no faucet called and no other asset used. No grant transaction exists yet.

**Earlier runs the same day (not the recorded evidence).** While the test itself was being fixed (a transient RPC failure, then a test race on page reload), earlier runs of the same script and one direct service probe also used the sponsor: wallets `CCYNVCME…LELN` (probe), `CAWGNTB5…KTHL`, `CAH3AE7J…66BN`, `CCYEUAUW…GECL`, `CB5KKS7Z…EKGX`; pots `CBFZLC3N…TROH` (self-collection), `CCF6DJ4Z…OWEA` and `CCK7BFQ4…2XWA` (a complete earlier pass). The interrupted run may also have submitted an acceptance before it stopped. Only the complete earlier pass was re-read on Horizon (all successful).

**Limitations.** Virtual authenticator only; real Touch ID in the app is untested (P11 proved it in the harness). Both "people" are automated browser contexts on one machine. Local server, in-memory request rate buckets and one PGlite directory. No contributions, releases or hosted origin.

## Indexer read-only probe (Prompt 16, 19 Dec 2026)

`npm run probe:index` (no keys, nothing signed or sent) against `https://soroban-testnet.stellar.org`, RPC retention then ledgers 6,216,361 to 6,337,320:

| Stream                                                    | From ledger | Result                                                                |
| --------------------------------------------------------- | ----------- | --------------------------------------------------------------------- |
| factory `CBQJTPET…MTZ4` (`created`)                       | 6,277,377   | caught up to 6,337,320, 6 pages, 13 pots, no gap                      |
| pot `CB5MGZGT…I6G5` (created in tx `30c863ab…`, P15)      | 6,296,078   | caught up, 5 pages, 0 transfers; indexed 0 = live balance 0 test USDC |
| pot `CB6MALST…UT5S` (created in tx `fb911b4b…`, P15 self) | 6,296,082   | caught up, 5 pages, 0 transfers; indexed 0 = live balance 0 test USDC |

Finding: one `getEvents` request scans at most 10,000 ledgers and its cursor (`<TOID>-<index>`) encodes how far it scanned; at the head it returns the same cursor again. Coverage is now derived from the cursor (D51). No contribution transaction has been sent from the app yet.

## Live funded contribution on Testnet (Prompt 16, 20 Dec 2026)

Two accounts in the user's own Chrome (real Touch ID passkeys, no virtual authenticator), the app server on port 3100 with an isolated database and the in-process indexer on. Network: Test SDF Network ; September 2015. Pot wasm, factory and Circle test USDC as in D30/D51. Every request below was sent once (`sends = 1`); none was uncertain or retried. A first attempt in the built-in browser (organizer "Dorcas Live") was abandoned after that browser could no longer use a passkey for localhost; its four confirmed transactions are kept for transparency and the collection was never opened.

| Step (Chrome run)                                 | Transaction                                                                                                                       | Ledger  | Fee (stroops) |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------- |
| organizer wallet `CAIVAH…VIDRUC`                  | [`3f08e892…70aa469`](https://stellar.expert/explorer/testnet/tx/3f08e892a0386ff7cd421655c588a8f562652cbe45fc4ca9c79649f8570aa469) | 6346957 | 693,500       |
| grant 5 test USDC (D19, treasury)                 | [`0e9c649c…07913bb`](https://stellar.expert/explorer/testnet/tx/0e9c649ceabe9d6a7d7ba2cc758a159c3ada050fe3703b23ebe3993ec07913bb) | 6346961 | 687,335       |
| recipient wallet `CCHSEC…ELHQYX`                  | [`086cd4e9…265388e`](https://stellar.expert/explorer/testnet/tx/086cd4e9ccfe7366ae2e027b1c0c4a1b685905ea3c6ecbd1b1c8c17d1265388e) | 6346986 | 693,500       |
| recipient `accept` (passkey)                      | [`5b6621e5…1c0af10`](https://stellar.expert/explorer/testnet/tx/5b6621e530c07b9a0899ecb74ecb429470fa3567a5f30aedb6ae8e5671c0af10) | 6346994 | 2,036,969     |
| organizer `create` (passkey), pot `CA5TTN…QXUA3F` | [`db0906d3…4acd235`](https://stellar.expert/explorer/testnet/tx/db0906d32c575bf453baae2d88c44daf4ffa37945628800dcede5554a4acd235) | 6347014 | 20,909,583    |
| **guided contribution, 1.00 test USDC (passkey)** | [`8e9aaf23…959a466`](https://stellar.expert/explorer/testnet/tx/8e9aaf231e98fec127855c328a181e3ef7e1c9f72888861fec2512d9f959a466) | 6347068 | 693,893       |

Abandoned first run (built-in browser): wallets [`a60f95f9…99baf109`](https://stellar.expert/explorer/testnet/tx/a60f95f913e2123879ea5a7f58497b6d6f1192e4a7b682c0c84f56b299baf109) and [`6bea5155…bb56d0e`](https://stellar.expert/explorer/testnet/tx/6bea51552ea9fd450fc864eee8bff23f875f72d5a84c6c5f10fe75139bb56d0e), grant [`beadf286…0bda64fc61`](https://stellar.expert/explorer/testnet/tx/beadf286ebc7d89a23d13113ab63293fe34e48862478a274dbe5330bda64fc61), accept [`70398e10…b4229c5d`](https://stellar.expert/explorer/testnet/tx/70398e105e4ed6e8fd8addc8ceeca8078b48b0318620b23c5094a99bb4229c5d). Treasury `keo-e1`: 38.2975 USDC before, 28.2975 after (two 5 USDC grants, above the 20 USDC floor).

Checked independently of the app on 20 Dec (Horizon and Soroban RPC):

- Contribution transaction successful, one operation, fee paid by the Keo sponsor account (not the member). Effects: 1.0000000 USDC debited from the organizer wallet, 1.0000000 USDC credited to the pot.
- Pot `balance` read from the token contract: 10000000 base units (1.0000000 USDC). The app's reconciliation rows (before and after): reconciled at 0 = 0, then 1.0000000 = 1.0000000 at comparable coverage.
- Indexed event: ledger 6347068, 10000000 base units, `to_muxed_id` 1, same hash; credited to member 1 only, once, by hash + exact event details. The member address is the W address (pot + member number 1), so attribution is to an address, never a verified person.
- Timing (app-measured, one sample): signing to credit 5 s (target 30 s or less); ledger close 09:29:56 UTC, indexed and credited 09:29:57 UTC. Indexer polling every 5 s; the guarded POST after sending did the sync.
- Verification gate: three pot verifications `verified` (activation check, Check now, pre-payment re-check) before the payment was signed.

Not covered by this run: the release (payout) flow, a second contributing member, Minimum and Flexible payments on a live pot (deterministic tests only), mobile viewport screenshots, and the live panel at 375 and 1440 px.

## Live Minimum collection, second member (Prompt 16 follow-up, 20 Dec 2026)

Same setup as above (Chrome, real Touch ID, port 3100, isolated database). A self-collection (organizer is the recipient, D32), type Minimum, 1.00 test USDC minimum, closes 23 Dec 2026; pot `CBKMQI…H7DN6P`. Two accounts: organizer "Dorcas Chrome" (member 1) and a new account "Tunde Chrome" (member 2, wallet `CCSOZT…5HB7AB`).

| Step                                       | Transaction                                                                                                                       | Ledger  | Fee (stroops) |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------- |
| recipient `accept` (passkey)               | [`aed16c13…01bcc19`](https://stellar.expert/explorer/testnet/tx/aed16c1368a5d7b38e8fe1958f2311bd872da8d9bef0cfc8b357066a101bcc19) | 6347743 | 657,341       |
| organizer `create` (passkey)               | [`38bf75df…cd26ea`](https://stellar.expert/explorer/testnet/tx/38bf75df1aa0959c7e700ea3412d3a4a401492f75847f7e5250692beb3cd26ea)  | 6347898 | 19,767,940    |
| **member 1 pays 1.50 test USDC (passkey)** | [`886254a9…978a2f`](https://stellar.expert/explorer/testnet/tx/886254a92481e684dd9da4d85d713f447e1791e8784de7c86e5323c909978a2f)  | 6347916 | 703,531       |
| member 2 wallet deploy                     | [`e40a348b…aeb773`](https://stellar.expert/explorer/testnet/tx/e40a348b7accacf957e2badffc96c6315a7b1d921f9c6923913d5e7d5aaeb773)  | 6347932 | 703,314       |
| member 2 grant 5 test USDC (D19)           | [`b0da6df7…cf6014`](https://stellar.expert/explorer/testnet/tx/b0da6df7cb64b933161582ea4fe3a5ac01ed47cc8ec32971566f24b23dcf6014)  | 6347938 | 697,229       |

Results (live):

- Minimum rule: 0.50 was refused by the guided check ("The smallest amount is 1.00 test USDC"); 1.50 was accepted and credited to member 1 in 7 s from signing. Pot balance read from the token contract: 15000000 base units (1.5 USDC), equal to the counted total; reconciliation `reconciled` before and after.
- Second member: joined through the organizer's contribution link as member 2 (the new link card on the organizer page worked live), passed the live pot check, and has a funded wallet. Treasury `keo-e1` 23.2975 USDC after the third grant (above the 20 USDC floor).
- **Member 2's payment first refused, then confirmed after D52.** Four attempts of 1.00 test USDC were refused after the passkey approval and before signing: `POLICY_REJECTED fee 1637843 above the cap 1100000` (then 1,639,492). All four requests are `cancelled` with `sends = 0` and no hash; nothing moved. On the maintainer's decision the guided-payment fee cap was raised to 2,000,000 stroops (D52; other caps and limits unchanged). The next attempt confirmed: [`3f91d947…9366ed`](https://stellar.expert/explorer/testnet/tx/3f91d947dcc13db5409ba50fa9d7f7a2134fd5749558bb53f65a952bc99366ed), ledger 6348333, fee actually charged 1,430,147 stroops (about double member 1's 703,531, so the higher cost is real, not a simulation glitch; why a second member's wallet costs more is still not explained). Credited to member 2 only, once, in 7 s from signing; indexed event `to_muxed_id` 2.
- Pot balance read from the token contract after both payments: 25000000 base units (2.5 USDC) = 1.50 (member 1) + 1.00 (member 2), matching the counted total in the app ("Collected so far 2.50", reconciliation `reconciled`).

Not covered: a Flexible payment on a live pot, the release flow. The panel lists the four cancelled "Not sent" attempts next to the receipts (cosmetic; they remain in the payment history).

### Why member 2's payment cost twice as much (found 20 Dec)

Read from the confirmed transactions' ledger changes on Soroban RPC (`getTransaction`, `resultMetaXdr`). Same CPU and write bytes in both payments; the difference is entirely **rent**:

| Payment                                       | Rent charged | What the rent paid for                                                                                                   |
| --------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| member 1, `886254a9…978a2f` (703,531 total)   | 691,217      | creating the pot's balance entry (about 30 days); the wallet's own entries were already fresh from earlier signing       |
| member 2, `3f91d947…9366ed` (1,430,147 total) | 1,419,035    | extending the TTL of the wallet's `SignerData` and `ContextRuleData` entries to about 30 days (ledger 6348333 + 518,400) |

Member 2's wallet had only been deployed and funded (by the treasury grant), never used to sign. The first signature from a new wallet makes the account contract extend its read-only rule entries (two entries, about 0.7M each); the organizer's wallet had already done this when it signed `accept` and `create`. So the cost is a one-off per wallet per about 30 days, paid by the sponsor, not a fault: the same pattern shows in the first factory calls (accept 2,036,969 before the wallet's entries were fresh, 657,341 once they were). The first payment ever to a pot instead pays for the pot's balance entry (about 0.69M). A 1.10M cap therefore refuses any first payment from a never-signed wallet; the maximum simulated cost seen is 1.65M, inside D52's 2.0M.

## Live release (payout) on Testnet (D53, 20 Dec 2026)

Live, not simulated. Local server on port 3100 with the `.local/live16` database, Chrome with real Touch ID, signed in as the organizer "Dorcas Chrome". Collection "Live minimum pot" (Minimum, closes 23 Dec 2026 12:00 WAT), so before the deadline only the organizer may release (D04).

| Fact                                   | Value                                                                                           |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Pot                                    | `CBKMQIDTNP5XB2QAHEDDNV5OKUADT6Z2V3BSXSDHVCQN7TJ7FUH7DN6P`                                      |
| Caller and recipient (self-collection) | `CAIVAHFHLIC346RGRO7ZK4MMKE35EYKVYVHW7NXLD4YK3V2J5AVIDRUC`                                      |
| Release transaction                    | `6204d41cd3118e1ff71c72a5fdc399d6d7e219133b0361b43a574d5d4cf6548e`, ledger 6,348,981, `SUCCESS` |
| Amount                                 | 25,000,000 base units (2.50 test USDC), the whole balance                                       |
| Fee charged to the sponsor             | 14,675 stroops (cap 2,000,000)                                                                  |
| Sends for the request                  | 1                                                                                               |
| Prepared to confirmed                  | 12:08:57 to 12:09:23 UTC (includes the Touch ID approval)                                       |

Checked independently of the app:

- `getTransaction` events: USDC SAC `transfer` from the pot to `CAIVAH…VIDRUC` for 25,000,000, and the pot's `released` event with `caller` `CAIVAH…VIDRUC`, `amount` and `total` 25,000,000 and `payouts` 1.
- Live reads after the release (project-local CLI, simulation only): pot USDC balance `0`; pot `state` `{"payouts":1,"released":"25000000"}`; recipient wallet USDC balance `50000000`.
- Keo's database: one `released` chain event for the hash (counted once); reconciliation before the release 25,000,000 = 25,000,000 and after it 0 = 0, both `reconciled`.

The review screen showed the amount, the recipient account and the D04 reason before the passkey prompt. Found during the run and fixed afterwards: before "Check now", the release card showed the balance from an older reconciliation (1.50 instead of 2.50); it now shows no amount until the stored balance equals what Keo has counted. Not run live: a release by a non-organizer (after the deadline or for late funds) and a refused release; those are covered by offline tests only.

## Prompt 17 verification and Testnet e2e (20 Dec 2026)

**Repeatable verification of the Prompt 16 runs.** `contracts/testnet/evidence/app-20261220.json` (registered in `deployments.json` as `app16`) records both live pots (offers from the app database), the 13 transactions of the Chrome run and the 4 of the abandoned first run. `npm run verify:deployment` now checks, read-only, for P16-fixed and P16-minimum: pinned pot code, registry record = accepted offer (organizer, recipient, token, deadline, terms hash, salt), config, live state and balance, every transaction's success, ledger and fee on RPC and Horizon, and a rebuild of each pot from Horizon transfers (member attribution by member number, payments in − payouts = recorded balance, no payout to anyone but the recipient). Result on 20 Dec: **138 verified, 0 failed, 0 unavailable**. When RPC retention passes these ledgers, RPC reports them unavailable and Horizon still confirms; a check confirmed by no source is reported unavailable, never verified.

**Index probe** (`npm run probe:index`, read-only): now reports received, released and remaining separately using the production accounting (`computeAccounting`; payouts are never added to payments in). 20 Dec: P16-fixed received 10,000,000, released 0, remaining 10,000,000 = live balance; P16-minimum received 25,000,000 (member 1: 15,000,000, member 2: 10,000,000), released 25,000,000 in 1 payout, remaining 0 = live balance; both Prompt 15 pots 0. Factory caught up to ledger 6,350,754, 29 pots created, no gap.

**Testnet e2e, virtual authenticator (not Touch ID).** `KEO_E2E_TESTNET=1 KEO_E2E_GRANT=refused KEO_E2E_PORT=3201 npm run test:e2e`: 22 passed, 0 failed. The grant was refused live (`409 GRANT_REFUSED`: treasury below floor), so no USDC moved. The release panel on the real empty pot was checked with the check request held back: busy status line shown, every other panel action disabled, ready again after the response. Transactions (sponsored):

| Step                              | Transaction                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| wallet `CAFLE3…KY5XW4M`           | [`f651d17c…045b30fd`](https://stellar.expert/explorer/testnet/tx/f651d17cbbd1d6d66d1e86310e2213f005abcb721043db7d0eabef60045b30fd)   |
| wallet `CCCP4E…S7J6KRLL`          | [`02da856e…337dec72`](https://stellar.expert/explorer/testnet/tx/02da856ef75479b06c8ccf2f4f1c86fc835ffd4fef2136cfe3829dd1337dec72)   |
| accept                            | [`ed3168e9…dd7eb722`](https://stellar.expert/explorer/testnet/tx/ed3168e9c3ba45884d7ebaa7ec61d5c4fb1cc1dc18d701d4d0f870a7dd7eb722)   |
| revoke                            | [`846c6f74…7dec82`](https://stellar.expert/explorer/testnet/tx/846c6f7455ae764ab7c84599ae2c15e47e20c8aa1c3da6cc8d675e7986dbae82)     |
| accept again                      | [`eb0a16b5…dd1d4f6`](https://stellar.expert/explorer/testnet/tx/eb0a16b5855439f23f8d3fefb09098625e20a3832a1f70e22fe17a375ed1d4f6)    |
| create, pot `CDIS37…TDYT4K`       | [`15c58b81…2499f771`](https://stellar.expert/explorer/testnet/tx/15c58b819e38eca60b342e838ef14772d2a22db29e75d60d6eadff352499f771)   |
| self accept                       | [`26373c65…4aeb9a6f`](https://stellar.expert/explorer/testnet/tx/26373c651f983788180c6c956a7cc2df997b0750b5d4a2809bf1263b4aeb9a6f)   |
| self create, pot `CDIYNJ…77A2ZG7` | [`93e56c18…2967c3e2a5`](https://stellar.expert/explorer/testnet/tx/93e56c18896ab382e6c37770060ac00e6d73c35d0bb6184f9ffd132967c3e2a5) |

**Balances, 20 Dec (Horizon, read-only).** Treasury `keo-e1` 23.2975 USDC: a 5 USDC grant would leave 18.2975, below the D19 20 USDC floor, so every grant is refused until the maintainer adds faucet funds. The funded browser step (`KEO_E2E_GRANT=confirmed`) is therefore still not verified end to end. Sponsor 9,951.7 XLM.

**Not run live (blocked):** releases by a non-organizer after the deadline (scenario B) and for late funds (scenario C), and a three-account organizer release (scenario A). The only funded wallets are the maintainer's real Touch ID wallets, which need physical approval; the checklist is in [progress.md](progress.md#prompt-17-payout-reliability-and-verification-20-dec). These paths are covered by offline tests only.
