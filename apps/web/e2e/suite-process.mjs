// What a browser suite starts, it stops: its server, its browser and its database, and nothing else,
// however the suite ends (a browser that does not start, a failed setup, a test that throws, Ctrl+C).
// The demo's own test uses demo-process.mjs, where `npm run demo` cleans up after itself.
import { spawn } from 'node:child_process';
import { constants } from 'node:os';

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * Runs `use(own)`. `own(stop, lastResort)` registers something this run has just made: `stop` (may
 * be async) runs once, last made first, when `use` returns or throws, on SIGINT, SIGTERM or SIGHUP,
 * and after an error outside `use`. One failing `stop` never skips the others; the first failure is
 * reported. `lastResort` (synchronous) runs instead if the process ends before that is done.
 */
export async function withCleanup(use) {
  const made = [];
  let cleaning = null;
  const cleanup = () =>
    (cleaning ??= (async () => {
      const problems = [];
      while (made.length) {
        const item = made.at(-1);
        try {
          await item.stop();
        } catch (e) {
          problems.push(e);
        }
        made.splice(made.indexOf(item), 1);
      }
      return problems;
    })());
  const own = (stop, lastResort = () => undefined) => {
    if (cleaning) {
      lastResort(); // made while the run was already ending
      throw new Error('the suite is stopping');
    }
    made.push({ stop, lastResort });
  };

  const end = (code) => void cleanup().finally(() => process.exit(code));
  const handlers = Object.fromEntries(
    SIGNALS.map((s) => [s, () => end(128 + constants.signals[s])]),
  );
  const onError = (e) => {
    console.error(e);
    end(1);
  };
  const onExit = () => {
    for (const item of made.splice(0).reverse()) {
      try {
        item.lastResort();
      } catch {
        // the process is ending: try the rest
      }
    }
  };
  for (const s of SIGNALS) process.on(s, handlers[s]);
  process.on('uncaughtException', onError);
  process.on('exit', onExit);

  const finish = async () => {
    const problems = await cleanup();
    for (const s of SIGNALS) process.off(s, handlers[s]);
    process.off('uncaughtException', onError);
    process.off('exit', onExit);
    for (const e of problems) console.error('cleanup problem:', e);
    return problems[0];
  };
  let result;
  try {
    result = await use(own);
  } catch (e) {
    await finish();
    throw e; // the first failure is the one to report
  }
  const problem = await finish();
  if (problem) throw problem;
  return result;
}

/**
 * Starts a server in its own process group. `stop()` ends that group only: SIGTERM, then SIGKILL
 * after `graceMs` (resolves with 'killed'). Safe to call twice, and once the server has ended by
 * itself it signals nothing.
 */
export function startServer(command, args, { graceMs = 10_000, ...options } = {}) {
  const child = spawn(command, args, { stdio: 'ignore', ...options, detached: true });
  let running = child.pid !== undefined;
  const signal = (name) => {
    try {
      process.kill(-child.pid, name);
    } catch (e) {
      // Nothing left to signal. macOS says EPERM when only exiting processes are left in the group.
      if (e.code !== 'ESRCH' && e.code !== 'EPERM') throw e;
    }
  };
  const ended = new Promise((r) => {
    child.once('exit', (code, name) => {
      if (running) signal('SIGKILL'); // whatever the server itself left behind in its group
      running = false;
      r(name ?? `exit code ${code}`);
    });
    child.once('error', (e) => {
      if (child.pid === undefined) r(e.message);
    });
  });
  let stopping = null;
  return {
    child,
    /** Last resort, synchronous. */
    kill: () => running && signal('SIGKILL'),
    stop: () =>
      (stopping ??= (async () => {
        if (!running) return 'stopped';
        signal('SIGTERM');
        let killed = false;
        const timer = setTimeout(() => {
          killed = true;
          if (running) signal('SIGKILL');
        }, graceMs);
        await ended;
        clearTimeout(timer);
        return killed ? 'killed' : 'stopped';
      })()),
    /** Waits until `url` answers. Fails at once when this server ends, whoever else may answer. */
    async ready(url, ms = 60_000) {
      const until = Date.now() + ms;
      let how = null;
      void ended.then((h) => (how = h));
      for (;;) {
        const ok = await fetch(url, { signal: globalThis.AbortSignal.timeout(5_000) }).then(
          (r) => r.ok,
          () => false,
        );
        await new Promise((r) => setTimeout(r, ok ? 0 : 250));
        if (how !== null) throw new Error(`the server stopped (${how})`);
        if (ok) return;
        if (Date.now() > until) throw new Error('server did not start');
      }
    },
  };
}

/** Playwright would otherwise end this process on a signal before the server has stopped. */
export const BROWSER = {
  channel: 'chrome',
  handleSIGINT: false,
  handleSIGTERM: false,
  handleSIGHUP: false,
};
