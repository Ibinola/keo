// Evidence files for Testnet runs (Prompt 10). Each run writes only its own file, named by kind and
// a UTC run id (for example acceptance-20261216T084353Z.json). An existing file is never
// overwritten, a completed run is never written again, and no run copies another run's
// transactions. The 09B files (deployment.json, acceptance.json) are historical and stay as they
// are; deployments.json links every file to its deployment, source commit and runs. No SDK here.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

/** UTC run id with second precision: 2026-12-16T08:43:53.087Z -> 20261216T084353Z. */
export const runId = (d = new Date()) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');

export function evidenceName(kind, id) {
  if (!/^[a-z]+$/.test(kind)) throw new Error(`invalid evidence kind: ${kind}`);
  if (!/^\d{8}T\d{6}Z$/.test(id)) throw new Error(`invalid run id: ${id}`);
  return `${kind}-${id}.json`;
}

/**
 * Writer for one run. `write` saves progress (status "running", so an interruption leaves an
 * honest partial file); `complete` saves the final state once. Refuses an existing file.
 */
export function createRunWriter(dir, kind, id, serialize = (d) => JSON.stringify(d, null, 2)) {
  const file = join(dir, evidenceName(kind, id));
  if (existsSync(file)) throw new Error(`${file} exists: evidence is never overwritten`);
  let done = false;
  const put = (data, status) => {
    if (done) throw new Error(`${file}: run already complete`);
    writeFileSync(file, `${serialize({ ...data, runId: id, status })}\n`);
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
