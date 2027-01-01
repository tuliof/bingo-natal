'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const tts = require('./tts.js');

const PORT = process.env.PORT || 3000;
// Public base URL used in QR codes / join links, e.g. https://bingo.tulio.ca
// Falls back to the request Host header when unset.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');


const PATTERNS = ['row', 'column', 'diagonal', 'four-corners', 'full-card', 'any-line'];
const THEMES = ['christmas', 'newyear', 'normal'];
const rooms = new Map(); // code -> room
// Permanent practice room: everyone is one ball away from winning and the next ball is that one.
// Its host token is public on purpose (/r/XYZW?host=1).
const TEST_CODE = 'XYZW';
const TEST_HOST_TOKEN = 'test';

const rand = (n) => crypto.randomBytes(n).toString('hex');
function roomCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join(''); }
  while (rooms.has(code) || code === TEST_CODE);
  return code;
}
function shuffled(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function makeCard() {
  // columns B I N G O -> 1-15, 16-30, 31-45, 46-60, 61-75 ; center free (0)
  const cols = [];
  for (let c = 0; c < 5; c++) {
    const pool = Array.from({ length: 15 }, (_, i) => c * 15 + i + 1);
    cols.push(shuffled(pool).slice(0, 5));
  }
  const card = [];
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) card.push(cols[c][r]);
  card[12] = 0;
  return card;
}
const letter = (n) => 'BINGO'[Math.floor((n - 1) / 15)];

function patternCells(pattern) {
  const lines = [];
  for (let r = 0; r < 5; r++) lines.push([0, 1, 2, 3, 4].map(c => r * 5 + c));
  const cols = [];
  for (let c = 0; c < 5; c++) cols.push([0, 1, 2, 3, 4].map(r => r * 5 + c));
  const diags = [[0, 6, 12, 18, 24], [4, 8, 12, 16, 20]];
  switch (pattern) {
    case 'row': return lines;
    case 'column': return cols;
    case 'diagonal': return diags;
    case 'four-corners': return [[0, 4, 20, 24]];
    case 'full-card': return [Array.from({ length: 25 }, (_, i) => i)];
    case 'any-line': return [...lines, ...cols, ...diags];
    default: return [...lines, ...cols, ...diags];
  }
}
function hasBingo(room, player) {
  const called = new Set(room.called);
  return patternCells(room.config.pattern).some(cells =>
    cells.every(i => player.card[i] === 0 || called.has(player.card[i])));
}

// Players one ball away from the winning pattern, and the balls that would do it.
function oneAway(room) {
  const called = new Set(room.called), cells = patternCells(room.config.pattern);
  let players = 0; const balls = new Set();
  for (const p of room.players.values()) {
    const mine = new Set();
    for (const line of cells) {
      const missing = line.map(i => p.card[i]).filter(n => n !== 0 && !called.has(n));
      if (missing.length === 1) mine.add(missing[0]);
    }
    if (mine.size) { players++; mine.forEach(n => balls.add(n)); }
  }
  return { players, balls };
}
function publicState(room) {
  return {
    code: room.code,
    status: room.status, // lobby | playing | paused | finished
    config: room.config,
    called: room.called,
    lastBall: room.called.length ? room.called[room.called.length - 1] : null,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, connected: p.connected,
      wins: p.wins, cardCode: p.cardCode,
      // only when the host turned it on: this player's card is complete and BINGO was not pressed yet
      ...(room.config.tellWin && room.status !== 'lobby' && !room.winners.some(w => w.playerId === p.id) && hasBingo(room, p) ? { complete: true } : {}),
    })),
    winners: room.winners,
    suspense: !!room.suspense, oneAway: room.status === 'playing' ? oneAway(room).players : 0,
    round: room.round,
    ...(room.test ? { test: true, hosted: room.hosts > 0 } : {}),
  };
}
function broadcast(room) {
  const data = `data: ${JSON.stringify(publicState(room))}\n\n`;
  for (const res of room.listeners) { try { res.write(data); } catch {} }
}
const SUSPENSE_MS = 3200; // suspense shown before a ball that could end the round
// Cancels the next draw and the suspense that announces it.
function stopDraw(room) {
  clearTimeout(room.timer); clearTimeout(room.suspenseTimer);
  room.suspense = false;
}
function scheduleAuto(room, ms = room.config.autoSeconds * 1000) {
  const wasTense = room.suspense;
  stopDraw(room);
  if (wasTense) broadcast(room);
  if (room.status !== 'playing' || room.config.autoSeconds <= 0) return;
  // Someone is one ball away: stretch this draw and flag suspense for the last
  // seconds so the host screen can announce it. The draw itself stays random.
  const tense = room.config.autoSeconds >= 3 && oneAway(room).players > 0 && room.called.length > 0;
  const delay = tense ? ms + SUSPENSE_MS : ms;
  if (tense) room.suspenseTimer = setTimeout(() => { room.suspense = true; broadcast(room); }, Math.max(0, delay - SUSPENSE_MS));
  room.timer = setTimeout(() => { drawBall(room); }, delay);
}
function drawBall(room) {
  if (room.status !== 'playing') return null;
  const remaining = room.deck.filter(n => !room.called.includes(n));
  if (!remaining.length) { room.status = 'finished'; broadcast(room); return null; }
  const ball = room.test && remaining.includes(room.test.ball) ? room.test.ball : remaining[crypto.randomInt(remaining.length)];
  room.suspense = false;
  room.called.push(ball);
  broadcast(room);
  scheduleAuto(room);
  return ball;
}
function newRoom(code, config, hostToken = rand(16)) {
  const room = {
    code, hostToken, config,
    status: 'lobby', called: [], deck: Array.from({ length: 75 }, (_, i) => i + 1),
    players: new Map(), listeners: new Set(), hosts: 0, winners: [], round: 1, timer: null,
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  return room;
}
function readConfig(body, base) {
  return {
    pattern: PATTERNS.includes(body.pattern) ? body.pattern : base.pattern,
    autoSeconds: body.autoSeconds === undefined ? base.autoSeconds : Math.min(120, Math.max(0, parseInt(body.autoSeconds, 10) || 0)),
    voice: body.voice === undefined ? base.voice : !!body.voice,
    showRecent: body.showRecent === undefined ? base.showRecent : !!body.showRecent, // last balls on the players' phones
    tellWin: body.tellWin === undefined ? base.tellWin : !!body.tellWin, // tell players when their card is complete
    theme: THEMES.includes(body.theme) ? body.theme : base.theme,
  };
}
const DEFAULTS = { pattern: 'any-line', autoSeconds: 0, voice: true, showRecent: false, tellWin: false, theme: 'christmas' };
function findRoom(code) {
  if (code === TEST_CODE && !rooms.has(code)) testRound(newRoom(code, { ...DEFAULTS }, TEST_HOST_TOKEN));
  return rooms.get(code);
}
function dealCard(room) {
  if (!room.test) return makeCard();
  const { cells, base } = room.test;
  const taken = new Set(cells.map(i => base[i]));
  const card = makeCard();
  for (let c = 0; c < 5; c++) {
    const pool = shuffled(Array.from({ length: 15 }, (_, i) => c * 15 + i + 1).filter(n => !taken.has(n)));
    for (let r = 0; r < 5; r++) { const i = r * 5 + c; if (i !== 12) card[i] = cells.includes(i) ? base[i] : pool.pop(); }
  }
  return card;
}
function testRound(room) {
  const options = patternCells(room.config.pattern);
  const cells = options[crypto.randomInt(options.length)];
  const base = makeCard();
  const need = shuffled(cells.filter(i => base[i] !== 0).map(i => base[i]));
  room.test = { cells, base, ball: need[0] };
  newRound(room);
  room.called = need.slice(1);
  room.status = 'playing';
  broadcast(room);
  scheduleAuto(room);
}
// Alone in the test room, nobody can press "draw": the server plays the host.
function testAutoplay(room) {
  if (room.hosts) return; // a connected host's own timer (if any) keeps running
  stopDraw(room);
  room.timer = setTimeout(() => { if (!room.hosts) drawBall(room); }, 5000);
}
function newRound(room) {
  room.called = [];
  room.winners = [];
  room.deck = Array.from({ length: 75 }, (_, i) => i + 1);
  room.round += 1;
  room.status = 'lobby';
  for (const p of room.players.values()) {
    p.card = dealCard(room); p.cardCode = rand(2).toUpperCase();
  }
  stopDraw(room);
  broadcast(room);
}

// ---- HTTP helpers ----
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 65536) req.destroy(); });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(data); } catch {}
      // valid JSON can still be null, a number or a string: always hand back an object
      resolve(body && typeof body === 'object' ? body : {});
    });
    req.on('close', () => resolve({})); // aborted or oversized body
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };
function serveStatic(res, file) {
  const full = path.join(__dirname, 'public', file);
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': /\.(woff2|mp3|webp)$/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(buf);
  });
}
function baseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${req.headers.host}`;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);

  if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true, rooms: rooms.size, tts: tts.enabled, ttsClips: tts.enabled ? tts.progress() : null });

  // GET /api/voices -> { pt: [{id, label}], en: [...] }, only voices ready to use
  if (req.method === 'GET' && url.pathname === '/api/voices') return sendJson(res, 200, tts.enabled ? tts.voices() : { pt: [], en: [] });

  // GET /api/library -> every recorded clip of every voice, for the listening page (/vozes)
  if (req.method === 'GET' && url.pathname === '/api/library') return sendJson(res, 200, tts.enabled ? tts.library() : { pt: [], en: [] });

  // GET /api/tts/:lang/:ball?voice=id&clip=kind -> that exact clip from the library, or 404.
  // GET /api/tts/:lang/win?voice=id -> victory shout.
  // GET /api/tts/:lang/:ball?voice=id&quick -> audio calling that ball, a different joke each time. 501 when unconfigured, 503 when the
  // TTS server fails: the client falls back to speechSynthesis.
  if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'tts') {
    if (!tts.enabled) return sendJson(res, 501, { error: 'tts not configured' });
    const ball = /^\d{1,2}$/.test(parts[3] || '') ? Number(parts[3]) : 0;
    if (parts.length !== 4 || !tts.LANGS.includes(parts[2]) || (!['win','quip'].includes(parts[3]) && (ball < 1 || ball > 75))) return sendJson(res, 404, { error: 'no such ball' });
    let audio;
    if (url.searchParams.has('clip')) {
      try { audio = await tts.exact(ball || 'win', parts[2], url.searchParams.get('voice'), url.searchParams.get('clip')); }
      catch { return sendJson(res, 404, { error: 'no such clip' }); }
    } else try { const voice = url.searchParams.get('voice');
      audio = await (parts[3] === 'quip' ? tts.quip(voice)
        : url.searchParams.has('classic') ? tts.classic(ball, voice)
        : ball ? tts.call(ball, parts[2], voice, url.searchParams.has('quick')) : tts.win(parts[2], voice)); } catch { return sendJson(res, 503, { error: 'tts unavailable' }); }
    res.writeHead(200, { 'Content-Type': tts.contentType, 'Content-Length': audio.length, 'Cache-Control': 'no-store' });
    return res.end(audio);
  }
  if (url.pathname === '/' ) return serveStatic(res, 'index.html');
  if (url.pathname === '/vozes' || url.pathname === '/voices') return serveStatic(res, 'voices.html'); // listen to every clip
  if (parts[0] === 'r' && parts[1]) return serveStatic(res, 'index.html'); // join link /r/CODE
  if (parts[0] === 'public') return serveStatic(res, parts.slice(1).join('/'));

  // POST /api/rooms  {pattern, autoSeconds, voice}
  if (req.method === 'POST' && url.pathname === '/api/rooms') {
    const body = await readBody(req);
    const room = newRoom(roomCode(), readConfig(body, DEFAULTS));
    return sendJson(res, 201, { code: room.code, hostToken: room.hostToken, joinUrl: `${baseUrl(req)}/r/${room.code}` });
  }

  // /api/rooms/:code/...
  if (parts[0] === 'api' && parts[1] === 'rooms' && parts[2]) {
    const room = findRoom(parts[2].toUpperCase());
    if (!room) return sendJson(res, 404, { error: 'room not found' });
    const action = parts[3];
    const body = req.method === 'POST' ? await readBody(req) : {};
    const isHost = body.hostToken && body.hostToken === room.hostToken;
    const player = body.playerToken ? [...room.players.values()].find(p => p.token === body.playerToken) : null;

    if (req.method === 'GET' && action === 'state') return sendJson(res, 200, publicState(room));

    if (req.method === 'GET' && action === 'qr.svg') {
      const svg = await QRCode.toString(`${baseUrl(req)}/r/${room.code}`, { type: 'svg', margin: 1, width: 512 });
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
      return res.end(svg);
    }

    if (req.method === 'GET' && action === 'events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`data: ${JSON.stringify(publicState(room))}\n\n`);
      room.listeners.add(res);
      const hosting = url.searchParams.get('hostToken') === room.hostToken;
      if (hosting && room.hosts++ === 0 && room.test) { stopDraw(room); broadcast(room); scheduleAuto(room); }
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
      req.on('close', () => {
        clearInterval(ping); room.listeners.delete(res);
        // the last host left the test room: stop automatic drawing, or a forgotten room draws forever
        if (hosting && --room.hosts === 0 && room.test) { room.config = { ...room.config, autoSeconds: 0 }; stopDraw(room); }
      });
      return;
    }

    if (req.method === 'POST' && action === 'join') {
      // reconnect with existing token
      if (player) { player.connected = true; broadcast(room); return sendJson(res, 200, { playerId: player.id, playerToken: player.token, card: player.card, cardCode: player.cardCode, name: player.name }); }
      if (room.test) {
        if (!room.listeners.size) room.players.clear();
        else if (room.players.size >= 20) room.players.delete(room.players.keys().next().value);
        if (room.called.includes(room.test.ball)) testRound(room);
        testAutoplay(room);
      }
      const name = String(body.name || '').trim().slice(0, 24) || 'Player';
      const p = {
        id: rand(4), token: rand(16), name, connected: true,
        card: dealCard(room), cardCode: rand(2).toUpperCase(), wins: 0,
      };
      room.players.set(p.id, p);
      broadcast(room);
      return sendJson(res, 201, { playerId: p.id, playerToken: p.token, card: p.card, cardCode: p.cardCode, name: p.name });
    }

    if (req.method === 'POST' && action === 'bingo') {
      if (!player) return sendJson(res, 403, { error: 'player not found' });
      if (room.status !== 'playing' && room.status !== 'paused') return sendJson(res, 409, { error: 'game is not running' });
      if (room.winners.some(w => w.playerId === player.id)) return sendJson(res, 200, { ok: true, already: true });
      if (!hasBingo(room, player)) return sendJson(res, 200, { ok: false, error: 'pattern not matched yet' });
      player.wins += 1;
      room.winners.push({ playerId: player.id, name: player.name, cardCode: player.cardCode, atBall: room.called.length });
      room.status = 'paused';
      stopDraw(room);
      broadcast(room);
      return sendJson(res, 200, { ok: true });
    }

    // host-only actions
    if (req.method === 'POST' && ['start', 'draw', 'pause', 'resume', 'config', 'new-round', 'kick', 'hold'].includes(action)) {
      if (!isHost) return sendJson(res, 403, { error: 'host only' });
      if (action === 'config') {
        const before = room.config.pattern;
        room.config = readConfig(body, room.config);
        if (room.test && room.config.pattern !== before) testRound(room);
        broadcast(room); scheduleAuto(room);
      }
      if (action === 'start') {
        if (room.status === 'lobby') { room.status = 'playing'; broadcast(room); scheduleAuto(room); }
      }
      if (action === 'draw') { if (room.status === 'lobby' || room.status === 'paused') room.status = 'playing'; drawBall(room); }
      if (action === 'pause') { if (room.status === 'playing') { room.status = 'paused'; stopDraw(room); broadcast(room); } }
      if (action === 'resume') { if (room.status === 'paused') { room.status = 'playing'; broadcast(room); scheduleAuto(room); } }
      // the caller is still talking about this ball: next automatic draw in body.ms
      if (action === 'hold' && body.ball === room.called[room.called.length - 1]) {
        // the interval counts from the end of the call, so the limit is a long call plus the interval
        scheduleAuto(room, Math.min(12000 + room.config.autoSeconds * 1000, Math.max(0, Number(body.ms) || 0)));
      }
      if (action === 'new-round') { if (room.test) testRound(room); else newRound(room); }
      if (action === 'kick' && body.playerId) { room.players.delete(body.playerId); broadcast(room); }
      return sendJson(res, 200, publicState(room));
    }
  }

  res.writeHead(404); res.end('not found');
}

// One bad request must never take the process (and every open room) down.
const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    const badUrl = e.code === 'ERR_INVALID_URL';
    if (!badUrl) console.error('request failed:', e);
    if (res.headersSent) return res.destroy();
    sendJson(res, badUrl ? 400 : 500, { error: badUrl ? 'bad request' : 'internal error' });
  });
});

// cleanup rooms idle > 12h
setInterval(() => {
  const cutoff = Date.now() - 12 * 3600 * 1000;
  for (const [code, room] of rooms) if (room.createdAt < cutoff) { stopDraw(room); rooms.delete(code); }
}, 3600 * 1000).unref();

if (require.main === module) {
  tts.warm();
  server.listen(PORT, () => console.log(`bingo-natal listening on port ${PORT}${PUBLIC_URL ? ` (PUBLIC_URL=${PUBLIC_URL})` : ''}`));
}
module.exports = { server, rooms, makeCard, hasBingo, letter };
