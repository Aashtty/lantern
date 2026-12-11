import http from 'node:http';
import { WebSocketServer } from 'ws';
import { randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, extname, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.env.PORT === undefined ? 4173 : Number(process.env.PORT);
const serverDir = dirname(fileURLToPath(import.meta.url));
const packagedDist = resolve(serverDir, 'dist');
const root = existsSync(packagedDist) ? packagedDist : resolve(serverDir, '../dist');
const ttl = 15 * 60 * 1000;
const attempts = new Map();
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const addresses = () => Object.values(networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${server.address()?.port || port}`);
const makeCode = () => String(randomInt(100000, 1000000));
let room = { code: makeCode(), expires: Date.now() + ttl, host: null, guest: null };
const send = (ws, value) => { if (ws?.readyState === 1) ws.send(JSON.stringify(value)); };
const isLocal = req => ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '');
function freshRoom() { if (!room.guest && Date.now() > room.expires) { room.code = makeCode(); room.expires = Date.now() + ttl; } }
function tooManyGuesses(ip) { const now = Date.now(), recent = (attempts.get(ip) || []).filter(t => now - t < 60000); attempts.set(ip, [...recent, now]); return recent.length >= 5; }

const server = http.createServer(async (req, res) => {
  let path; try { path = new URL(req.url || '/', 'http://localhost').pathname; } catch { res.writeHead(400).end(); return; }
  if (path === '/api/session') {
    freshRoom(); const host = isLocal(req);
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ host, code: host ? room.code : null, addresses: host ? addresses() : [], expires: room.expires })); return;
  }
  const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try { if (!(await stat(file)).isFile()) throw new Error('not file'); res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream'); res.setHeader('Cache-Control', path === '/' ? 'no-store' : 'public, max-age=3600'); res.end(await readFile(file)); }
  catch { res.writeHead(404).end('Not found. Run npm run build first.'); }
});

const wss = new WebSocketServer({ server, path: '/signal', maxPayload: 16384 });
wss.on('connection', (ws, req) => {
  ws.role = null; ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw.toString()); } catch { send(ws, { v: 1, kind: 'error', message: 'Invalid signaling message' }); return; }
    if (!msg || msg.v !== 1 || typeof msg.kind !== 'string') return;
    if (msg.kind === 'join' && !ws.role) {
      freshRoom();
      const ip = req.socket.remoteAddress || 'unknown';
      if (msg.role === 'host' && isLocal(req) && !room.host) { room.host = ws; ws.role = 'host'; }
      else if (msg.role === 'guest' && typeof msg.code === 'string' && msg.code === room.code && Date.now() < room.expires && room.host && !room.guest && !tooManyGuesses(ip)) { room.guest = ws; ws.role = 'guest'; }
      else { const busy = (msg.role === 'host' && !!room.host) || (msg.role === 'guest' && !!room.guest); if (msg.role === 'guest' && !busy) tooManyGuesses(ip); send(ws, { v: 1, kind: 'error', message: busy ? 'Waiting for previous session to close' : 'Wrong or expired room code', retryable: busy }); return; }
      send(ws, { v: 1, kind: 'joined', role: ws.role });
      if (room.host && room.guest) { send(room.host, { v: 1, kind: 'peer-ready' }); send(room.guest, { v: 1, kind: 'peer-ready' }); }
      return;
    }
    if (!ws.role) return;
    const other = ws.role === 'host' ? room.guest : room.host;
    if (msg.kind === 'pair-confirm' && typeof msg.confirmed === 'boolean') { send(other, { v: 1, kind: 'pair-confirm', confirmed: msg.confirmed }); return; }
    if (msg.kind === 'signal' && ['offer', 'answer', 'ice'].includes(msg.signalType)) { const serialized = JSON.stringify(msg.data); if (typeof serialized === 'string' && serialized.length < 12000) send(other, { v: 1, kind: 'signal', signalType: msg.signalType, data: msg.data }); }
  });
  ws.on('close', () => { if (ws.role && room[ws.role] === ws) { room[ws.role] = null; send(ws.role === 'host' ? room.guest : room.host, { v: 1, kind: 'peer-left' }); } });
});
setInterval(() => { for (const [ip, times] of attempts) { const recent = times.filter(t => Date.now() - t < 60000); if (recent.length) attempts.set(ip, recent); else attempts.delete(ip); } for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 10000).unref();
server.listen(port, '0.0.0.0', () => console.log(`\nLantern is ready.\nHost PC: http://localhost:${server.address().port}\nSecond PC: ${addresses().join(', ') || 'No LAN address detected'}\nRoom code: ${room.code}\nKeep this terminal open while sharing. Both PCs need the same LAN.\n`));
export { server };
