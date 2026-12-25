'use strict';
const assert = require('assert');
const http = require('http');
process.env.PORT = '0';
const { server } = require('../server.js');

async function main() {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body) => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    return { status: r.status, data: await r.json() };
  };

  const health = await (await fetch(base + '/healthz')).json();
  assert.equal(health.ok, true);

  // malformed requests get an answer instead of crashing the process
  const nullBody = await fetch(base + '/api/rooms', { method: 'POST', body: 'null' });
  assert.equal(nullBody.status, 201);
  const badUrl = await new Promise((resolve, reject) => {
    http.get({ port: server.address().port, path: '//' }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject);
  });
  assert.equal(badUrl, 400);

  const room = await post('/api/rooms', { pattern: 'any-line', autoSeconds: 0 });
  assert.equal(room.status, 201);
  const { code, hostToken } = room.data;
  assert.match(code, /^[A-Z0-9]{4}$/);

  const qr = await fetch(`${base}/api/rooms/${code}/qr.svg`);
  assert.equal(qr.status, 200);
  assert.match(await qr.text(), /<svg/);

  const ana = await post(`/api/rooms/${code}/join`, { name: 'Ana' });
  const bob = await post(`/api/rooms/${code}/join`, { name: 'Bob' });
  assert.equal(ana.data.card.length, 25);
  assert.equal(ana.data.card[12], 0);
  // columns within the right ranges
  ana.data.card.forEach((n, i) => { if (n) { const c = i % 5; assert.ok(n > c * 15 && n <= (c + 1) * 15, `n=${n} col=${c}`); } });

  // reconnect keeps the same card
  const ana2 = await post(`/api/rooms/${code}/join`, { playerToken: ana.data.playerToken });
  assert.deepEqual(ana2.data.card, ana.data.card);


  // players cannot draw
  const forbidden = await post(`/api/rooms/${code}/draw`, { playerToken: ana.data.playerToken });
  assert.equal(forbidden.status, 403);

  await post(`/api/rooms/${code}/start`, { hostToken });

  // false bingo before enough balls
  const fake = await post(`/api/rooms/${code}/bingo`, { playerToken: ana.data.playerToken });
  assert.equal(fake.data.ok, false);

  // draw until someone can call bingo (max 75)
  let winner = null;
  for (let i = 0; i < 75 && !winner; i++) {
    await post(`/api/rooms/${code}/draw`, { hostToken });
    for (const p of [ana.data, bob.data]) {
      const r = await post(`/api/rooms/${code}/bingo`, { playerToken: p.playerToken });
      if (r.data.ok) { winner = p; break; }
    }
  }
  assert.ok(winner, 'someone should have won within 75 balls');

  const state = await (await fetch(`${base}/api/rooms/${code}/state`)).json();
  assert.equal(state.winners.length, 1);
  assert.equal(state.status, 'paused');

  // new round clears balls and deals new cards
  await post(`/api/rooms/${code}/new-round`, { hostToken });
  const state2 = await (await fetch(`${base}/api/rooms/${code}/state`)).json();
  assert.equal(state2.called.length, 0);
  assert.equal(state2.round, 2);
  assert.equal(state2.status, 'lobby');

  // a long call delays the next automatic ball; a stale hold does nothing
  await post(`/api/rooms/${code}/config`, { hostToken, autoSeconds: 1 });
  await post(`/api/rooms/${code}/start`, { hostToken });
  const s = (await post(`/api/rooms/${code}/draw`, { hostToken })).data;
  await post(`/api/rooms/${code}/hold`, { hostToken, ball: s.lastBall, ms: 2000 });
  const count = async () => (await (await fetch(`${base}/api/rooms/${code}/state`)).json()).called.length;
  await new Promise(r => setTimeout(r, 1500));
  assert.equal(await count(), 1);
  await post(`/api/rooms/${code}/hold`, { hostToken, ball: -1, ms: 9000 });
  await new Promise(r => setTimeout(r, 800));
  assert.equal(await count(), 2);
  await post(`/api/rooms/${code}/pause`, { hostToken });

  // recent balls are hidden from players unless the host turns them on
  assert.equal(state.config.showRecent, false);
  assert.equal((await post(`/api/rooms/${code}/config`, { hostToken, showRecent: true })).data.config.showRecent, true);

  // test room: with every pattern, all players win on the very next ball, round after round
  const T = '/api/rooms/XYZW', host = { hostToken: 'test' };
  const aborter = new AbortController();
  const events = await fetch(base + T + '/events?hostToken=test', { signal: aborter.signal });
  events.body.pipeTo(new WritableStream()).catch(() => {}); // keep reading, or fetch drops the host connection
  for (const pattern of ['any-line', 'row', 'column', 'diagonal', 'four-corners', 'full-card']) {
    await post(T + '/config', { ...host, pattern });
    for (let k = 0; k < 10; k++) {
      await post(T + '/new-round', host);
      const two = [await post(T + '/join', { name: 'A' }), await post(T + '/join', { name: 'B' })].map(r => r.data);
      for (const p of two) {
        assert.equal(new Set(p.card).size, 25);
        p.card.forEach((n, i) => { if (n) assert.equal(Math.floor((n - 1) / 15), i % 5); });
        assert.equal((await post(T + '/bingo', { playerToken: p.playerToken })).data.ok, false);
      }
      await post(T + '/draw', host);
      for (const p of two) assert.equal((await post(T + '/bingo', { playerToken: p.playerToken })).data.ok, true, pattern);
    }
  }
  assert.equal((await (await fetch(base + T + '/state')).json()).hosted, true);
  // someone arriving after the winning ball gets a fresh round
  const late = (await post(T + '/join', { name: 'C' })).data;
  assert.equal((await post(T + '/bingo', { playerToken: late.playerToken })).data.ok, false);
  aborter.abort();

  console.log('smoke test OK - room', code, 'winner after', state.winners[0].atBall, 'balls');
  server.close(); server.closeAllConnections();
}
main().catch(e => { console.error(e); process.exit(1); });
