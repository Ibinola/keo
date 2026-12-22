// npm run verify:replay: runs Codex's checker for the eight recorded transactions, unchanged, and
// keeps its exit code (0 passed, 1 failed, 2 live check incomplete). The checker also prints the
// records as JSON on stdout; that is left out here so its status lines stay readable.
// Options are passed on: -- --offline, --horizon or --rpc.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const checker = resolve(import.meta.dirname, '..', 'evidence', 'replay', 'check.cjs');
const r = spawnSync(process.execPath, [checker, ...process.argv.slice(2)], {
  cwd: resolve(import.meta.dirname, '..'),
  stdio: ['ignore', 'ignore', 'inherit'],
});
process.exitCode = r.status ?? 1;
