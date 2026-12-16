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

## Testnet deployment

Pending (Prompt 09B Phase 2).
