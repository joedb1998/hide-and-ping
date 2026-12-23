const http = require('http'), fs = require('fs'), path = require('path'), { WebSocketServer } = require('ws'), { randomInt } = require('crypto'), { Hub } = require('./public/game.js');
const PUB = path.join(__dirname, 'public'), PORT = process.env.PORT || 3000, VERSION = process.env.RENDER_GIT_COMMIT || 'dev';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.apk': 'application/vnd.android.package-archive', '.webmanifest': 'application/manifest+json' };

// Picture and text shown when someone pastes the link into a chat.
function shareTags(req) {
  const host = /^[\w.:-]+$/.test(req.headers.host || '') ? req.headers.host : 'localhost', url = process.env.RENDER_EXTERNAL_URL || 'https://' + host;
  return `<meta name="description" content="Real-life hide and seek on a live map."><meta property="og:type" content="website"><meta property="og:title" content="Hide and Ping"><meta property="og:description" content="You're invited to a game of real-life hide and seek."><meta property="og:url" content="${url}/"><meta property="og:image" content="${url}/share.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">`;
}

const server = http.createServer((req, res) => {
  let p; try { p = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (p === '/healthz') return res.end('ok');
  if (p === '/api/pos' && req.method === 'POST') {
    let body = ''; req.on('data', d => { body += d; if (body.length > 2000) req.destroy(); });
    req.on('end', () => { let r = { on: false }; try { r = hub.native(JSON.parse(body) || {}); } catch {} res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(r)); });
    return;
  }
  if (p === '/version') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); return res.end(VERSION); }
  if (p === '/config.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' }); return res.end('window.PRACTICE_ONLY = false;window.APP_VERSION = ' + JSON.stringify(VERSION) + ';' + (process.env.TILE_URL ? 'window.TILE_URL = ' + JSON.stringify(process.env.TILE_URL) + ';' : '')); }
  const file = path.join(PUB, p === '/' ? 'index.html' : p);
  if (!file.startsWith(PUB + path.sep)) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (e, buf) => {
    if (e) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': /^\/(maplibre-|leaflet\/)/.test(p) ? 'public, max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
    res.end(p === '/' || p === '/index.html' ? String(buf).replace('<!--share-->', shareTags(req)) : buf);
  });
});

const hub = new Hub({ send: (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m)), rand: () => randomInt(2 ** 40) / 2 ** 40 });
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });
wss.on('connection', ws => {
  ws.alive = true; let budget = 40, tries = 0;
  const refill = setInterval(() => budget = Math.min(40, budget + 10), 1000);
  ws.on('pong', () => ws.alive = true);
  ws.on('message', d => { if (budget-- <= 0) return; let m; try { m = JSON.parse(d); } catch { return; }
    if (m && m.t === 'join' && ++tries > 15) return ws.close();   // stops people guessing room codes
    hub.handle(ws, m); });
  ws.on('close', () => { clearInterval(refill); hub.close(ws); });
  ws.on('error', () => {});
});
setInterval(() => hub.tick(), 500);
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 20000);
module.exports = new Promise(ok => server.listen(PORT, () => { console.log('Hide and Ping is running on http://localhost:' + PORT); ok(PORT); }));
