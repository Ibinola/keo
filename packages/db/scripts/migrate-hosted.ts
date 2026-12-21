// Hosted migrations (Render pre-deploy command, D55). Forward-only: applies pending migrations to
// DATABASE_URL under the advisory lock and nothing else. It never resets, seeds or drops, and it
// refuses to run without hosted configuration. Prints migration names only, never the URL.
import { isKeoError, parseServerEnv } from '@keo/shared';
import { migrate, openHostedDatabase } from '../src/index';

async function main() {
  const env = parseServerEnv(process.env);
  if (env.KEO_APP_ENV !== 'hosted') throw new Error('KEO_APP_ENV must be hosted');
  const db = await openHostedDatabase(env);
  try {
    const applied = await migrate(db);
    console.log(applied.length ? `applied: ${applied.join(', ')}` : 'database is up to date');
  } finally {
    await db.close();
  }
}

main().catch((e) => {
  console.error(isKeoError(e) ? `${e.code}: ${e.detail ?? e.userMessage}` : 'migration failed');
  process.exitCode = 1;
});
