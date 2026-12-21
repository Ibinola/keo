// Child process for coordination.test.ts: takes a 2 s lease, reports it, then hangs until killed.
// Not a test file (no .test suffix).
import { openPostgres, tryAcquireLease } from '../src/index';

const db = await openPostgres({ url: process.env.KEO_LEASE_URL!, tls: 'off', max: 1 });
const token = await tryAcquireLease(db, 'signer:crash', 'child', 2_000);
if (!token) process.exit(2);
process.stdout.write('held\n');
setInterval(() => undefined, 1_000);
