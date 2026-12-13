'use strict';
// A tiny stand-in for the messenger (web client + backend) used only to
// smoke-test the simulator itself. No real crypto: it mimics the shape of the
// flow (QR login, state in localStorage + IndexedDB, search, send, ack).
const http = require('http');
const fs = require('fs');

const PAGE = `<!doctype html><meta charset="utf-8"><title>mock messenger</title>
<div id="login" hidden>scan the QR</div>
<div id="app" hidden>
  <div id="chat-list">chats</div>
  <input id="search"><div id="results"></div>
  <div id="chat" hidden><div id="messages"></div><input id="composer"></div>
</div>
<script>
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('keys', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const idbGet = async () => { const db = await idb(); return new Promise((ok) => { const q = db.transaction('k').objectStore('k').get('identity'); q.onsuccess = () => ok(q.result); }); };
const idbPut = async (v) => { const db = await idb(); return new Promise((ok) => { const t = db.transaction('k', 'readwrite'); t.objectStore('k').put(v, 'identity'); t.oncomplete = ok; }); };
const post = (url, body) => fetch(url, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());

async function login() {
  document.getElementById('login').hidden = false;
  const { qrId } = await post('/api/auth/v1/qr/request', {});
  for (;;) {
    const s = await fetch('/api/auth/v1/qr/status?id=' + qrId).then((r) => r.json());
    if (s.approved) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const { token, userId } = await post('/api/auth/v1/qr/complete', { qrId });
  localStorage.setItem('token', token);
  await idbPut({ userId });
}
async function main() {
  if (!localStorage.getItem('token') || !(await idbGet())) await login();
  const me = await idbGet();
  document.getElementById('login').hidden = true;
  document.getElementById('app').hidden = false;
  new WebSocket('ws://' + location.host + '/socket.io/');
  document.getElementById('search').addEventListener('input', (e) => {
    const el = document.getElementById('results');
    el.innerHTML = '';
    if (!e.target.value) return;
    const item = document.createElement('div');
    item.className = 'result'; item.textContent = e.target.value;
    item.onclick = () => { document.getElementById('chat').hidden = false; };
    el.append(item);
  });
  document.getElementById('composer').addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const text = e.target.value; e.target.value = '';
    const bubble = document.createElement('div');
    bubble.className = 'msg out'; bubble.textContent = text;
    document.getElementById('messages').append(bubble);
    await post('/api/send', { from: me.userId, text });
    bubble.classList.add('acked');
  });
}
main();
</script>`;

function start({ port = 0, receiverLog }) {
  const qr = new Map();
  let nextQr = 1;
  const json = (res, body) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const read = (req) =>
    new Promise((resolve) => {
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => resolve(data ? JSON.parse(data) : {}));
    });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(PAGE);
    }
    if (url.pathname === '/api/auth/v1/qr/request') {
      const qrId = String(nextQr++);
      qr.set(qrId, { approved: false });
      return json(res, { qrId });
    }
    if (url.pathname === '/api/auth/v1/qr/approve') {
      const { qrId, userId } = await read(req);
      qr.set(qrId, { approved: true, userId });
      return json(res, { ok: true });
    }
    if (url.pathname === '/api/auth/v1/qr/status') return json(res, qr.get(url.searchParams.get('id')) || {});
    if (url.pathname === '/api/auth/v1/qr/complete') {
      const { qrId } = await read(req);
      return json(res, { token: 't-' + qrId, userId: qr.get(qrId).userId });
    }
    if (url.pathname === '/api/send') {
      const { text } = await read(req);
      // Deliver "to the phone" 20-60 ms later, logged like `adb logcat -v epoch`.
      setTimeout(() => {
        const now = Date.now();
        const stamp = `${Math.floor(now / 1000)}.${String(now % 1000).padStart(3, '0')}`;
        fs.appendFileSync(receiverLog, `${stamp}  1234  1234 D Messenger: received ${text}\n`);
      }, 20 + Math.random() * 40);
      return json(res, { ok: true });
    }
    res.writeHead(404);
    res.end();
  });
  // Accept the WebSocket upgrade just enough for the client to count as connected.
  server.on('upgrade', (req, socket) => {
    const key = require('crypto').createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
    socket.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

module.exports = { start };
