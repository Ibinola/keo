// Drops leftover throwaway test databases (keo_t_*) on the PostgreSQL named by
// KEO_TEST_DATABASE_URL. Test databases only: it refuses any other name.
import pg from 'pg';

const url = process.env.KEO_TEST_DATABASE_URL;
if (!url) {
  console.log('KEO_TEST_DATABASE_URL not set: nothing to clean');
  process.exit(0);
}
const c = new pg.Client({ connectionString: url });
await c.connect();
const { rows } = await c.query(
  "select datname from pg_database where datname ~ '^keo_t_[0-9a-f]{16}$'",
);
for (const { datname } of rows) await c.query(`drop database if exists ${datname} with (force)`);
await c.end();
console.log(`dropped ${rows.length} test database(s)`);
