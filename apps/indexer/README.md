# apps/indexer

Not a separate process. The indexer runs inside the web server, the single owner of the local PGlite directory (D51): `apps/web/src/server/chain/worker.ts`, started by `apps/web/src/instrumentation.ts` when the chain is configured. Set `KEO_INDEXER=off` to disable it. Read-only Testnet probe: `npm run probe:index`.
