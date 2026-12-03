// Serves the deals site from ./public, and can re-scan on a timer.
//   npm run serve                      -> http://localhost:8080
//   npm start                          -> serve + scan every 120 minutes
//   node src/server.js --port 3000 --scan-every 60
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, log } from './util.js';
import { runScan } from './scan.js';

const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const PORT = Number(arg('--port', process.env.PORT || 8080));
const SCAN_EVERY_MIN = Number(arg('--scan-every', 0));
const PUBLIC = path.join(ROOT, 'public');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.normalize(path.join(PUBLIC, urlPath));
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return send(res, 404, 'Not found');
  const ext = path.extname(file);
  res.writeHead(200, {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.json' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(file).pipe(res);
});

function send(res, code, msg) {
  res.writeHead(code, { 'Content-Type': 'text/plain' });
  res.end(msg);
}

server.listen(PORT, () => log(`Deals site running at http://localhost:${PORT}`));

if (SCAN_EVERY_MIN > 0) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runScan(); } catch (e) { log('Scan failed:', e.message); }
    running = false;
  };
  tick();
  setInterval(tick, SCAN_EVERY_MIN * 60_000);
  log(`Scanning every ${SCAN_EVERY_MIN} minutes`);
}
