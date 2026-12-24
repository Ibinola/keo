// Runs a command for the length of a test and always stops it, however the test ends.
import { spawn } from 'node:child_process';

/**
 * Starts `node <args>`, waits until it prints `ready`, runs `use(app)` and stops it: also when it
 * never becomes ready, when `use` throws (a browser that does not start, for example), and when
 * this process is interrupted. The command gets SIGINT, as with Ctrl+C, and cleans up after itself.
 */
export async function withDemo(
  { args, cwd, env = {}, ready = 'Keo is ready', readyMs = 180_000, stopMs = 15_000 },
  use,
) {
  const child = spawn(process.execPath, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const app = { output: '', stop: null, pid: child.pid };
  const exited = new Promise((r) => {
    child.once('exit', (code, signal) => r(signal ?? code));
    child.once('error', () => r('not started'));
  });
  let stopping = null;
  /** Resolves with the exit code; rejects when the command had to be killed. */
  app.stop = () =>
    (stopping ??= (async () => {
      child.kill('SIGINT');
      let timer;
      const late = new Promise((r) => (timer = setTimeout(r, stopMs, 'late')));
      const how = await Promise.race([exited, late]);
      clearTimeout(timer);
      if (how !== 'late') return how;
      child.kill('SIGKILL');
      await exited;
      throw new Error(`the command did not stop within ${stopMs} ms of SIGINT; killed`);
    })());

  const onExit = () => void child.kill('SIGINT'); // last resort; it then stops by itself
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  const onSignal = () =>
    void app.stop().then(
      () => process.exit(130),
      () => process.exit(130),
    );
  process.on('exit', onExit);
  for (const s of signals) process.on(s, onSignal);

  let timer;
  try {
    await new Promise((done, fail) => {
      for (const s of [child.stdout, child.stderr])
        s.on('data', (d) => {
          app.output += d;
          if (app.output.includes(ready)) done();
        });
      void exited.then((code) => fail(new Error(`the command stopped (${code})\n${app.output}`)));
      timer = setTimeout(
        () => fail(new Error(`not ready after ${readyMs} ms\n${app.output}`)),
        readyMs,
      );
    });
    return await use(app);
  } finally {
    clearTimeout(timer);
    try {
      await app.stop();
    } finally {
      process.off('exit', onExit);
      for (const s of signals) process.off(s, onSignal);
    }
  }
}
