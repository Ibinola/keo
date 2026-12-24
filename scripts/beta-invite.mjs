import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '..', '.local', 'invites');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const code = randomBytes(16).toString('hex');
const digest = createHash('sha256').update(code).digest('hex');
const file = resolve(dir, digest.slice(0, 12) + '.secret');
writeFileSync(file, code + '\n', { mode: 0o600, flag: 'wx' });
console.log('Private tester code saved in', file);
console.log('Add this digest to KEO_BETA_INVITES', digest);
