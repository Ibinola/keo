// Checks the built contract wasm against contracts/release.sha256 (D29). Exits non-zero on any
// mismatch or missing file. Usage: node scripts/verify-wasm.mjs [wasm directory]
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.argv[2] ?? join(root, 'contracts/target/wasm32v1-none/release');
const lines = readFileSync(join(root, 'contracts/release.sha256'), 'utf8').trim().split('\n');
let failed = false;
for (const line of lines) {
  const m = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line);
  if (!m) throw new Error(`malformed line in release.sha256: ${line}`);
  const [, expected, file] = m;
  let actual;
  try {
    actual = createHash('sha256')
      .update(readFileSync(join(dir, file)))
      .digest('hex');
  } catch (e) {
    console.error(`MISSING ${file}: ${e.message}`);
    failed = true;
    continue;
  }
  const ok = actual === expected;
  failed ||= !ok;
  console.log(
    `${ok ? 'OK      ' : 'MISMATCH'} ${file} ${actual}${ok ? '' : ` (expected ${expected})`}`,
  );
}
if (failed) {
  console.error(
    'Wasm differs from contracts/release.sha256. Check rust-toolchain.toml, Cargo.lock and the Stellar CLI version.',
  );
  process.exit(1);
}
