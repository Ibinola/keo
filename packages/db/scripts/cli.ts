// Local development database commands: migrate | reset | seed | status. Local PGlite only.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseServerEnv, isKeoError } from '@keo/shared';
import {
  openPglite,
  migrate,
  resolveLocalDatabase,
  resetLocalDatabase,
  adoptLocalDatabase,
  markNewLocalDatabase,
  createDemoSession,
  loadAccounting,
} from '../src/index';

const root = resolve(import.meta.dirname, '..', '..', '..');
try {
  process.loadEnvFile(resolve(root, '.env'));
} catch {
  /* no .env: defaults apply */
}

async function main() {
  const cmd = process.argv[2];
  if (!['migrate', 'reset', 'seed', 'adopt'].includes(cmd ?? '')) {
    console.error('usage: migrate | reset | seed | adopt');
    process.exitCode = 2;
    return;
  }
  const dir = resolveLocalDatabase(parseServerEnv(process.env), root);
  if (cmd === 'adopt') {
    adoptLocalDatabase(dir);
    console.log('registered the existing directory as a Keo development database');
    return;
  }
  if (cmd === 'reset') resetLocalDatabase(dir);
  mkdirSync(resolve(dir, '..'), { recursive: true });
  markNewLocalDatabase(dir);
  const db = await openPglite(dir);
  try {
    if (cmd === 'migrate' || cmd === 'reset' || cmd === 'seed') {
      const applied = await migrate(db);
      console.log(applied.length ? `applied: ${applied.join(', ')}` : 'database is up to date');
    }
    if (cmd === 'seed') {
      const s = await createDemoSession(db, { label: 'Local synthetic demo' });
      const a = await loadAccounting(db, s.collectionId);
      console.log(
        `seeded synthetic session ${s.sessionId}: ${a.registeredMembers} members, ${a.contributorCount} contributors, ${a.transactionCount} payments (synthetic rows, not blockchain evidence)`,
      );
    }
  } finally {
    await db.close();
  }
}

main().catch((e) => {
  console.error(isKeoError(e) ? `${e.code}: ${e.userMessage}` : 'failed');
  process.exitCode = 1;
});
