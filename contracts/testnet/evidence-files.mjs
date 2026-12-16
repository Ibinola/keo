// Evidence files for Testnet runs (Prompt 10, hardened in Prompt 11). Each run writes only its own
// file, named by kind and a UTC run id with a random suffix (for example
// passkey-20261216T084353Z-3fa9c1.json). The file is reserved with an exclusive create, so two runs
// can never share it; every later write goes to a temporary file that is renamed over it (atomic on
// one filesystem), so a crash leaves either the previous or the new state, never a torn file. A
// completed run, or any file not reserved by this writer, is never written again, and no run copies
// another run's transactions. The 09B files (deployment.json, acceptance.json) are historical and
// stay as they are; deployments.json links every file to its deployment, source commit and runs.
// No SDK here.
import { closeSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

/** UTC run id with second precision: 2026-12-16T08:43:53.087Z -> 20261216T084353Z. */
export const runId = (d = new Date()) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');

/** Run id plus 24 random bits: collision-resistant across runs started in the same second. */
export const uniqueRunId = (d = new Date(), suffix = randomBytes(3).toString('hex')) =>
  `${runId(d)}-${suffix}`;

export function evidenceName(kind, id) {
  if (!/^[a-z]+$/.test(kind)) throw new Error(`invalid evidence kind: ${kind}`);
  if (!/^\d{8}T\d{6}Z(-[0-9a-f]{6})?$/.test(id)) throw new Error(`invalid run id: ${id}`);
  return `${kind}-${id}.json`;
}

/**
 * Writer for one run. `write` saves progress (status "running", so an interruption leaves an
 * honest partial file); `complete` saves the final state once. Refuses an existing file, and
 * refuses to write if the file on disk is no longer this run's running file.
 */
export function createRunWriter(dir, kind, id, serialize = (d) => JSON.stringify(d, null, 2)) {
  const file = join(dir, evidenceName(kind, id));
  try {
    closeSync(openSync(file, 'wx')); // exclusive: fails if any file of that name exists
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error(`${file} exists: evidence is never overwritten`);
    throw e;
  }
  let done = false;
  let reserved = true; // empty until the first write
  const put = (data, status) => {
    if (done) throw new Error(`${file}: run already complete`);
    const onDisk = readFileSync(file, 'utf8');
    if (!(reserved && onDisk === '')) {
      let prev;
      try {
        prev = JSON.parse(onDisk);
      } catch {
        prev = null;
      }
      if (prev?.runId !== id || prev?.status !== 'running')
        throw new Error(`${file}: not this run's running file; refusing to overwrite`);
    }
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      writeFileSync(tmp, `${serialize({ ...data, runId: id, status })}\n`, { flag: 'wx' });
      renameSync(tmp, file);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
    reserved = false;
  };
  return {
    file,
    write: (data) => put(data, 'running'),
    complete: (data) => {
      put(data, 'complete');
      done = true;
    },
  };
}

/** Source commit of the scripts that produced the evidence, and whether the tree was dirty. */
export function sourceProvenance(cwd) {
  try {
    const git = (a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
    return { commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain']) !== '' };
  } catch {
    return { commit: null, dirty: null };
  }
}
