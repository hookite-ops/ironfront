// 강철 전선 서버: 정적 파일 + 방 코드 1대1 중계(WebSocket)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const ROOT = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2 * 1024 * 1024 });
const rooms = new Map();
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() { let c; do { c = Array.from({ length: 4 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join(''); } while (rooms.has(c)); return c; }
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(typeof o === 'string' ? o : JSON.stringify(o)); };

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    const text = raw.toString();
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'create') {
      const code = newCode(); rooms.set(code, { host: ws, guest: null });
      ws.room = code; ws.role = 'host'; send(ws, { t: 'created', code }); return;
    }
    if (m.t === 'join') {
      const code = String(m.code || '').toUpperCase(); const r = rooms.get(code);
      if (!r || r.guest) { send(ws, { t: 'joinfail', why: r ? 'full' : 'nope' }); return; }
      r.guest = ws; ws.room = code; ws.role = 'guest';
      send(ws, { t: 'joined' }); send(r.host, { t: 'peer' }); return;
    }
    const r = rooms.get(ws.room); if (!r) return;
    send(ws.role === 'host' ? r.guest : r.host, text); // 나머지는 상대에게 그대로 전달
  });
  ws.on('close', () => {
    const r = rooms.get(ws.room); if (!r) return;
    const peer = ws.role === 'host' ? r.guest : r.host;
    send(peer, { t: 'left' });
    if (ws.role === 'host') rooms.delete(ws.room); else r.guest = null;
  });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); }), 25000);

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => console.log('ironfront on', PORT));
