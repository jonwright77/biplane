'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../server');

test('login, duplicate names, spectating and promotion',
  { skip: typeof WebSocket === 'undefined' && 'needs Node 22+ for its WebSocket client' }, async () => {
    const server = createServer();
    await new Promise(r => server.listen(0, r));
    const url = `ws://127.0.0.1:${server.address().port}`;
    const join = async name => {
      const ws = new WebSocket(url), c = { ws, slot: null, state: null, error: null };
      ws.onmessage = e => {
        const m = JSON.parse(e.data);
        if (m.t === 'welcome') c.slot = m.slot;
        if (m.t === 'state') c.state = m;
        if (m.t === 'error') c.error = m.message;
      };
      await new Promise(r => { ws.onopen = r; });
      ws.send(JSON.stringify({ t: 'login', name }));
      await until(() => c.slot !== null || c.error);
      return c;
    };
    const until = async f => {
      for (let i = 0; i < 200; i++) { if (f()) return; await new Promise(r => setTimeout(r, 10)); }
      assert.fail(`timed out: ${f}`);
    };
    const a = await join('ann'), b = await join('bob'), dup = await join('Ann'), c = await join('cat');
    try {
      assert.deepEqual([a.slot, b.slot, c.slot], [0, 1, -1]);
      assert.match(dup.error, /already/);
      await until(() => c.state?.phase === 'countdown');
      a.ws.send('not json'); a.ws.send('null');
      a.ws.close();
      await until(() => c.slot === 0 && b.state.players[0]?.name === 'CAT');
      const base = url.replace('ws', 'http');
      assert.equal((await fetch(base)).status, 200);
      assert.equal((await fetch(base + '/../server.js')).status, 404);
    } finally {
      for (const x of [a, b, c, dup]) x.ws.close();
      server.closeAllConnections();
      server.close();
    }
  });
