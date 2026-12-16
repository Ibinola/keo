// Local E4/E5 server: serves the passkey page and the sponsor endpoint on http://localhost:5174.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { loadSponsor, sponsor } from './sponsor.mjs';

const PORT = Number(process.env.PORT ?? 5174);
const kp = await loadSponsor();
const files = {
  '/': ['web/index.html', 'text/html'],
  '/app.js': ['web/dist/app.js', 'text/javascript'],
};
// Prompt 11 harness, only with KEO_P11=1 (it opens a new evidence file per server start).
const p11 =
  process.env.KEO_P11 === '1'
    ? (await import('./p11.mjs')).createP11(kp, { dryRun: process.env.KEO_P11_DRY_RUN === '1' })
    : null;
if (p11) {
  files['/p11'] = ['web/p11.html', 'text/html'];
  files['/p11.js'] = ['web/dist/p11.js', 'text/javascript'];
}
const P11_ACTIONS = {
  wallet: (b) => p11.walletThenSetup(b),
  offer: (b) => p11.makeOffer(b.id, { title: b.title }),
  prepare: (b) => p11.prepare(b),
  submit: (b, ip) => p11.submitThenCheck(b, ip),
  resolve: (b) => p11.resolve(b.requestId),
  cancelled: (b) => p11.cancelled(b),
  prechecks: (b) => p11.preChecks(b.offerId),
  acceptchecks: (b) => p11.afterAcceptChecks(b.offerId),
  revokedchecks: (b) => p11.revokedChecks(b.offerId),
  unsupported: () => p11.unsupported(),
  finish: () => p11.finish(),
};

createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/relay') {
      let raw = '';
      for await (const c of req) {
        raw += c;
        if (raw.length > 64_000) return res.writeHead(413).end();
      }
      await writeFile(new URL('./.local/last-request.json', import.meta.url), raw);
      const out = await sponsor(kp, JSON.parse(raw), req.socket.remoteAddress);
      res
        .writeHead(out.status, { 'content-type': 'application/json' })
        .end(JSON.stringify(out.json));
      return;
    }
    if (p11 && req.url === '/p11/state' && req.method === 'GET')
      return res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(p11.state()));
    const action = p11 && req.method === 'POST' && /^\/p11\/([a-z]+)$/.exec(req.url)?.[1];
    if (action && Object.hasOwn(P11_ACTIONS, action)) {
      let raw = '';
      for await (const c of req) {
        raw += c;
        if (raw.length > 64_000) return res.writeHead(413).end();
      }
      let out;
      try {
        out = await P11_ACTIONS[action](JSON.parse(raw || '{}'), req.socket.remoteAddress);
      } catch (e) {
        console.error('[p11]', action, e);
        out = { ok: false, error: String(e.message ?? e).slice(0, 300) };
      }
      return res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(out, (k, v) => (typeof v === 'bigint' ? String(v) : v)));
    }
    const f = files[req.url.split('?')[0]];
    if (req.method === 'GET' && f)
      return res
        .writeHead(200, { 'content-type': f[1] })
        .end(await readFile(new URL(f[0], import.meta.url)));
    res.writeHead(404).end();
  } catch (e) {
    console.error(e);
    res
      .writeHead(500, { 'content-type': 'application/json' })
      .end(JSON.stringify({ success: false, error: 'internal error' }));
  }
}).listen(PORT, 'localhost', () =>
  console.log(
    `E4/E5 on http://localhost:${PORT} (sponsor ${kp.publicKey()})${p11 ? `; P11 at /p11, evidence ${p11.file}` : ''}`,
  ),
);
