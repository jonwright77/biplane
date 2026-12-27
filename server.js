'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { accept } = require('./websocket');
const { Game } = require('./game');

const TICK = 1 / 60;
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/client.js': ['client.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

function createServer() {
  const game = new Game();
  const clients = new Set(); // in join order, so the longest-waiting spectator is next up

  const server = http.createServer((req, res) => {
    const file = FILES[req.url.split('?')[0]];
    if (!file) { res.writeHead(404); return res.end('Not found'); }
    fs.readFile(path.join(__dirname, 'public', file[0]), (err, data) => {
      if (err) { res.writeHead(500); return res.end('Error'); }
      res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  });

  server.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    const conn = accept(req, socket);
    if (!conn) return;
    const client = { conn, name: null, slot: -1 };
    clients.add(client);
    conn.on('message', text => onMessage(client, text));
    conn.on('close', () => {
      clients.delete(client);
      if (client.slot >= 0) { game.removePlayer(client.slot); fillSlots(); }
    });
  });

  const send = (client, msg) => client.conn.send(JSON.stringify(msg));

  function onMessage(client, text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'login' && !client.name) login(client, msg.name);
    else if (msg.t === 'keys' && client.slot >= 0) game.setKeys(client.slot, msg.k & 63);
  }

  function login(client, raw) {
    const name = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9 \-.!]/g, '').trim().slice(0, 12);
    if (!name) return send(client, { t: 'error', message: 'Enter a callsign (letters and numbers).' });
    if ([...clients].some(c => c.name === name)) {
      return send(client, { t: 'error', message: `${name} is already flying. Pick another callsign.` });
    }
    client.name = name;
    // Re-insert so queue order is login order, not page-open order.
    clients.delete(client);
    clients.add(client);
    fillSlots();
    send(client, { t: 'welcome', slot: client.slot });
  }

  function fillSlots() {
    for (const slot of [0, 1]) {
      if (game.players[slot]) continue;
      const next = [...clients].find(c => c.name && c.slot < 0);
      if (!next) return;
      next.slot = slot;
      game.addPlayer(slot, next.name);
      send(next, { t: 'welcome', slot });
    }
  }

  // Fixed 60 Hz simulation, 30 Hz broadcast.
  let last = process.hrtime.bigint(), owed = 0, ticks = 0;
  const loop = setInterval(() => {
    const now = process.hrtime.bigint();
    owed = Math.min(owed + Number(now - last) / 1e9, 0.25);
    last = now;
    let due = false;
    while (owed >= TICK) {
      owed -= TICK;
      game.step(TICK);
      if (++ticks % 2 === 0) due = true;
    }
    if (!due) return;
    const state = JSON.stringify(game.snapshot());
    for (const c of clients) if (c.name && c.conn.backlog < 65536) c.conn.send(state);
  }, 5);

  // Notice players whose machine or wifi vanished without closing the connection.
  const heartbeat = setInterval(() => {
    for (const { conn } of [...clients]) {
      if (!conn.alive) conn.finish();
      else { conn.alive = false; conn.ping(); }
    }
  }, 4000);

  server.on('close', () => { clearInterval(loop); clearInterval(heartbeat); });
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8080;
  const server = createServer();
  server.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use. Choose another, e.g.  node server.js with PORT=8090`);
    } else console.error(err.message);
    process.exit(1);
  });
  server.listen(port, () => {
    const lan = Object.values(os.networkInterfaces()).flat()
      .filter(i => i.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${port}`);
    console.log('\n  BIPLANE DUEL is ready for take-off\n');
    console.log(`  On this computer:   http://localhost:${port}`);
    for (const url of lan) console.log(`  On your network:    ${url}`);
    console.log('\n  Press Ctrl+C to stop.\n');
  });
}

module.exports = { createServer };
