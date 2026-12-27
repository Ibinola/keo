// npm run demo: the judge demonstration, from a fresh clone, with nothing to configure.
//
// - Builds the production app and serves it on this computer only (127.0.0.1).
// - Creates a database of its own under .local/ (scripts/demo-db.mjs) and removes only that one.
// - Never reads signing keys: the app gets an explicit environment (scripts/demo-env.mjs), so
//   variables in your shell and any .env file are ignored.
// - Needs no network after `npm ci`. Explorer links open the public internet when you press them.
//
// Options: --port <n> (or KEO_DEMO_PORT), --no-open.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDemoDatabase } from './demo-db.mjs';
import { DEMO_FIRST_PORT, demoEnv, freePort, nodeIsSupported, portArg } from './demo-env.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const WEB = resolve(ROOT, 'apps', 'web');
const NEXT = resolve(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const POSIX = process.platform !== 'win32';

const fail = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};

const { engines } = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
if (!nodeIsSupported(process.versions.node, engines.node))
  fail(`Keo needs Node.js ${engines.node}. This is ${process.versions.node}.`);
if (!existsSync(NEXT)) fail('Dependencies are missing. Run "npm ci" first, then "npm run demo".');

const args = process.argv.slice(2);
let wanted;
try {
  wanted = portArg(args, process.env.KEO_DEMO_PORT);
} catch (e) {
  fail(e.message);
}
const port = await freePort(wanted);
if (port === null)
  fail(
    wanted === null
      ? `No free port found from ${DEMO_FIRST_PORT}. Choose one: npm run demo -- --port 4567`
      : `Port ${wanted} is in use. Choose another: npm run demo -- --port 4567`,
  );

const base = `http://localhost:${port}`;
let database = null; // created below, once every way out of this process removes it
let env = null;

let child = null;
let stopping = false;
const run = (nextArgs, stdio) => {
  child = spawn(process.execPath, [NEXT, ...nextArgs], {
    cwd: WEB,
    env,
    stdio,
    detached: POSIX, // own process group, so stopping also ends Next's own children
  });
  const exit = new Promise((r) => {
    child.once('exit', (code) => r(code ?? 1));
    child.once('error', () => r(1));
  });
  return { child, exit };
};

const signal = (name) => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (POSIX) process.kill(-child.pid, name);
    else child.kill(name);
  } catch {
    // Already gone.
  }
};

async function stop(code) {
  if (stopping) return;
  stopping = true;
  const running = child && child.exitCode === null && child.signalCode === null;
  if (running) {
    const gone = new Promise((r) => child.once('exit', r));
    signal('SIGTERM');
    const force = setTimeout(() => signal('SIGKILL'), 5_000);
    await gone;
    clearTimeout(force);
  }
  process.exit(code); // the exit handler removes the database
}
for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(name, () => void stop(0));
// Every exit comes through here, an unexpected error included.
process.on('exit', () => {
  signal('SIGKILL');
  database?.remove();
});

try {
  database = createDemoDatabase(ROOT, port);
} catch (e) {
  fail(e.message);
}
env = demoEnv(process.env, port, database.dir);

console.log('\nKeo demo: building the app. This is the slow part.');
let log = '';
const build = run(['build'], ['ignore', 'pipe', 'pipe']);
for (const s of [build.child.stdout, build.child.stderr]) s.on('data', (d) => (log += d));
if ((await build.exit) !== 0 && !stopping) {
  console.error(log);
  fail('The build failed. The output is above.');
}

if (!stopping) {
  const server = run(['start', '-p', String(port), '-H', '127.0.0.1'], ['ignore', 'pipe', 'pipe']);
  log = '';
  for (const s of [server.child.stdout, server.child.stderr])
    s.on('data', (d) => (log = (log + d).slice(-8_000)));
  void server.exit.then((code) => {
    if (stopping) return;
    console.error(log);
    console.error('\nThe demo server stopped unexpectedly. The output is above.');
    void stop(code || 1);
  });

  let ready = false;
  for (let i = 0; i < 120 && !ready && !stopping; i++) {
    ready = await fetch(`http://127.0.0.1:${port}/api/health/ready`).then(
      (r) => r.ok,
      () => false,
    );
    if (!ready) await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready && !stopping) {
    console.error(log);
    console.error('\nThe demo server did not become ready. The output is above.');
    await stop(1);
  }

  if (!stopping) {
    console.log(`
Keo is ready:  ${base}/start

  Run a birthday collection   ${base}/start        hands-on, simulated, no account
  Recorded transactions       ${base}/evidence     eight, from Stellar Testnet
  About this demo             ${base}/about-demo   what is real and what is not

No keys are loaded and nothing here can send a transaction.
Optional read-only checks of the test network, in another terminal, with internet:
npm run verify:replay and npm run verify:deployment
Press Ctrl+C to stop. This run's database (${database.dir}) is then deleted.
`);
    if (process.stdout.isTTY && !process.env.CI && !args.includes('--no-open')) {
      const [cmd, ...rest] =
        process.platform === 'darwin'
          ? ['open']
          : process.platform === 'win32'
            ? ['cmd', '/c', 'start', '']
            : ['xdg-open'];
      spawn(cmd, [...rest, `${base}/start`], { stdio: 'ignore', detached: true })
        .on('error', () => undefined) // no browser to open: the address is printed above
        .unref();
    }
  }
}
