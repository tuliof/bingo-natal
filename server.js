'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
// Public base URL used in QR codes / join links, e.g. https://bingo.tulio.ca
// Falls back to the request Host header when unset.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');

// Optional local TTS (OpenAI-compatible /v1/audio/speech, e.g. Kokoro-FastAPI,
// openedai-speech, LocalAI). When TTS_BASE_URL is unset, the host browser
// falls back to speechSynthesis. The API key never leaves the server.
const TTS = {
  baseUrl: (process.env.TTS_BASE_URL || '').replace(/\/$/, ''),
  apiKey: process.env.TTS_API_KEY || '',
  model: process.env.TTS_MODEL || 'tts-1',
  voice: process.env.TTS_VOICE || 'alloy',
  format: process.env.TTS_FORMAT || 'mp3',
  speed: parseFloat(process.env.TTS_SPEED || '1') || 1,
};

const PATTERNS = ['row', 'column', 'diagonal', 'four-corners', 'full-card', 'any-line'];
const rooms = new Map(); // code -> room

const rand = (n) => crypto.randomBytes(n).toString('hex');
function roomCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join(''); }
  while (rooms.has(code));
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

function publicState(room) {
  return {
    code: room.code,
    status: room.status, // lobby | playing | paused | finished
    config: room.config,
    called: room.called,
    lastBall: room.called.length ? room.called[room.called.length - 1] : null,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, ready: p.ready, connected: p.connected,
      wins: p.wins, cardCode: p.cardCode,
    })),
    winners: room.winners,
    round: room.round,
  };
}
function broadcast(room) {
  const data = `data: ${JSON.stringify(publicState(room))}\n\n`;
  for (const res of room.listeners) { try { res.write(data); } catch {} }
}
function scheduleAuto(room) {
  clearTimeout(room.timer);
  if (room.status === 'playing' && room.config.autoSeconds > 0) {
    room.timer = setTimeout(() => { drawBall(room); }, room.config.autoSeconds * 1000);
  }
}
function drawBall(room) {
  if (room.status !== 'playing') return null;
  const remaining = room.deck.filter(n => !room.called.includes(n));
  if (!remaining.length) { room.status = 'finished'; broadcast(room); return null; }
  const ball = remaining[crypto.randomInt(remaining.length)];
  room.called.push(ball);
  broadcast(room);
  scheduleAuto(room);
  return ball;
}
function newRound(room) {
  room.called = [];
  room.winners = [];
  room.deck = Array.from({ length: 75 }, (_, i) => i + 1);
  room.round += 1;
  room.status = 'lobby';
  for (const p of room.players.values()) {
    p.card = makeCard(); p.cardCode = rand(2).toUpperCase(); p.ready = false;
  }
  clearTimeout(room.timer);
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
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(res, file) {
  const full = path.join(__dirname, 'public', file);
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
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

  if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true, rooms: rooms.size, tts: !!TTS.baseUrl });

  // POST /api/tts {text} -> audio from the configured local TTS server.
  // 501 when unconfigured or on any upstream failure: client falls back to speechSynthesis.
  if (req.method === 'POST' && url.pathname === '/api/tts') {
    if (!TTS.baseUrl) return sendJson(res, 501, { error: 'tts not configured' });
    const body = await readBody(req);
    const text = String(body.text || '').slice(0, 200).trim();
    if (!text) return sendJson(res, 400, { error: 'empty text' });
    try {
      const upstream = await fetch(`${TTS.baseUrl}/v1/audio/speech`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(TTS.apiKey ? { Authorization: `Bearer ${TTS.apiKey}` } : {}),
        },
        body: JSON.stringify({ model: TTS.model, voice: TTS.voice, input: text, response_format: TTS.format, speed: TTS.speed }),
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) return sendJson(res, 501, { error: `tts responded ${upstream.status}` });
      const audio = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': upstream.headers.get('content-type') || `audio/${TTS.format}`,
        'Cache-Control': 'no-store',
      });
      return res.end(audio);
    } catch (e) {
      return sendJson(res, 501, { error: 'tts unavailable' });
    }
  }
  if (url.pathname === '/' ) return serveStatic(res, 'index.html');
  if (parts[0] === 'r' && parts[1]) return serveStatic(res, 'index.html'); // join link /r/CODE
  if (parts[0] === 'public') return serveStatic(res, parts.slice(1).join('/'));

  // POST /api/rooms  {pattern, autoSeconds, voice}
  if (req.method === 'POST' && url.pathname === '/api/rooms') {
    const body = await readBody(req);
    const config = {
      pattern: PATTERNS.includes(body.pattern) ? body.pattern : 'any-line',
      autoSeconds: Math.min(120, Math.max(0, parseInt(body.autoSeconds, 10) || 0)),
      voice: body.voice !== false,
    };
    const room = {
      code: roomCode(), hostToken: rand(16), config,
      status: 'lobby', called: [], deck: Array.from({ length: 75 }, (_, i) => i + 1),
      players: new Map(), listeners: new Set(), winners: [], round: 1, timer: null,
      createdAt: Date.now(),
    };
    rooms.set(room.code, room);
    return sendJson(res, 201, { code: room.code, hostToken: room.hostToken, joinUrl: `${baseUrl(req)}/r/${room.code}` });
  }

  // /api/rooms/:code/...
  if (parts[0] === 'api' && parts[1] === 'rooms' && parts[2]) {
    const room = rooms.get(parts[2].toUpperCase());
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
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
      req.on('close', () => { clearInterval(ping); room.listeners.delete(res); });
      return;
    }

    if (req.method === 'POST' && action === 'join') {
      // reconnect with existing token
      if (player) { player.connected = true; broadcast(room); return sendJson(res, 200, { playerId: player.id, playerToken: player.token, card: player.card, cardCode: player.cardCode, name: player.name }); }
      const name = String(body.name || '').trim().slice(0, 24) || 'Player';
      const p = {
        id: rand(4), token: rand(16), name, ready: false, connected: true,
        card: makeCard(), cardCode: rand(2).toUpperCase(), wins: 0,
      };
      room.players.set(p.id, p);
      broadcast(room);
      return sendJson(res, 201, { playerId: p.id, playerToken: p.token, card: p.card, cardCode: p.cardCode, name: p.name });
    }

    if (req.method === 'POST' && action === 'ready') {
      if (!player) return sendJson(res, 403, { error: 'player not found' });
      player.ready = !!body.ready;
      broadcast(room);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && action === 'bingo') {
      if (!player) return sendJson(res, 403, { error: 'player not found' });
      if (room.status !== 'playing' && room.status !== 'paused') return sendJson(res, 409, { error: 'game is not running' });
      if (room.winners.some(w => w.playerId === player.id)) return sendJson(res, 200, { ok: true, already: true });
      if (!hasBingo(room, player)) return sendJson(res, 200, { ok: false, error: 'pattern not matched yet' });
      player.wins += 1;
      room.winners.push({ playerId: player.id, name: player.name, cardCode: player.cardCode, atBall: room.called.length });
      room.status = 'paused';
      clearTimeout(room.timer);
      broadcast(room);
      return sendJson(res, 200, { ok: true });
    }

    // host-only actions
    if (req.method === 'POST' && ['start', 'draw', 'pause', 'resume', 'config', 'new-round', 'kick'].includes(action)) {
      if (!isHost) return sendJson(res, 403, { error: 'host only' });
      if (action === 'config') {
        if (PATTERNS.includes(body.pattern)) room.config.pattern = body.pattern;
        if (body.autoSeconds !== undefined) room.config.autoSeconds = Math.min(120, Math.max(0, parseInt(body.autoSeconds, 10) || 0));
        if (body.voice !== undefined) room.config.voice = !!body.voice;
        broadcast(room); scheduleAuto(room);
      }
      if (action === 'start') {
        if (room.status === 'lobby') { room.status = 'playing'; broadcast(room); scheduleAuto(room); }
      }
      if (action === 'draw') { if (room.status === 'lobby') room.status = 'playing'; drawBall(room); }
      if (action === 'pause') { if (room.status === 'playing') { room.status = 'paused'; clearTimeout(room.timer); broadcast(room); } }
      if (action === 'resume') { if (room.status === 'paused') { room.status = 'playing'; broadcast(room); scheduleAuto(room); } }
      if (action === 'new-round') newRound(room);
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
  for (const [code, room] of rooms) if (room.createdAt < cutoff) { clearTimeout(room.timer); rooms.delete(code); }
}, 3600 * 1000).unref();

if (require.main === module) {
  server.listen(PORT, () => console.log(`bingo-natal listening on port ${PORT}${PUBLIC_URL ? ` (PUBLIC_URL=${PUBLIC_URL})` : ''}`));
}
module.exports = { server, rooms, makeCard, hasBingo, letter };
