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
  console.log(`E4/E5 on http://localhost:${PORT} (sponsor ${kp.publicKey()})`),
);
