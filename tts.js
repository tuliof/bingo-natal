'use strict';
// Ball-calling voice. The backend talks to an OpenAI-compatible TTS server; browsers can
// only ask for "ball N in language L, voice V", never for free text, so the public endpoint
// cannot be used to generate arbitrary audio. Every clip is generated once and cached.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const calls = require('./calls.js');

const env = process.env;
const readKey = () => {
  if (!env.TTS_API_KEY_FILE) return env.TTS_API_KEY || '';
  try { return fs.readFileSync(env.TTS_API_KEY_FILE, 'utf8').trim(); }
  catch (e) { console.error('cannot read TTS_API_KEY_FILE:', e.code); return ''; }
};
const cfg = {
  baseUrl: (env.TTS_BASE_URL || '').replace(/\/$/, ''),
  apiKey: readKey(),
  model: env.TTS_MODEL || 'tts-1',
  format: env.TTS_FORMAT || 'mp3',
  speed: parseFloat(env.TTS_SPEED || '1') || 1,
  cacheDir: env.TTS_CACHE_DIR || '',
};
const MIME = { mp3: 'audio/mpeg', wav: 'audio/wav', opus: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac' };
const LANGS = ['pt', 'en']; // also the warm-up order
// TTS_VOICES_PT="id:Label,id2:Label 2"
function voiceList(lang) {
  const list = (env[`TTS_VOICES_${lang.toUpperCase()}`] || env.TTS_VOICES || env.TTS_VOICE || 'alloy').split(',').map((v) => {
    const [id, ...label] = v.split(':');
    return { id: id.trim(), label: label.join(':').trim() || id.trim() };
  }).filter((v) => v.id);
  return list;
}
const VOICES = { pt: voiceList('pt'), en: voiceList('en') };
const PACKS = [ // pre-recorded announcer packs: public/voices-audio/<id>.mp3 (joke+call) and
  // <id>-plain.mp3 (call only), each cut by its .json offsets
  { id: 'david', label: 'David' }, { id: 'leo', label: 'Léo' },
  { id: 'celina', label: 'Celina' }, { id: 'maria', label: 'Maria' },
];
// Start of every audio frame in an mp3 (MPEG-1 layer III), so a clip is cut exactly between
// frames. The ID3 tag and the Info frame are left out: the latter claims the whole pack's length.
const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], HZ = [44100, 48000, 32000];
function mp3Frames(b) {
  let at = b.toString('latin1', 0, 3) === 'ID3' ? 10 + (b[6] << 21 | b[7] << 14 | b[8] << 7 | b[9]) : 0, hz = 44100;
  const starts = [];
  while (at + 4 <= b.length && b[at] === 0xff && (b[at + 1] & 0xfe) === 0xfa) {
    hz = HZ[b[at + 2] >> 2 & 3];
    const size = Math.floor(144000 * KBPS[b[at + 2] >> 4] / hz) + (b[at + 2] >> 1 & 1);
    if (!(size > 4)) break;
    if (starts.length || !/Info|Xing/.test(b.toString('latin1', at, at + 64))) starts.push(at);
    at += size;
  }
  starts.push(Math.min(at, b.length));
  return { starts, seconds: 1152 / hz };
}
const packCache = {};
function loadPack(id) {
  const file = path.join(__dirname, 'public', 'voices-audio', id);
  const audio = fs.readFileSync(file + '.mp3');
  return { audio, ...mp3Frames(audio), offsets: JSON.parse(fs.readFileSync(file + '.json', 'utf8')) };
}
// One ball (or 'win', the 76th entry) out of the voice's single mp3.
async function packClip(id, name, plain) {
  const key = plain ? id + '-plain' : id;
  const { audio, starts, seconds, offsets } = packCache[key] ||= loadPack(key);
  const [start, length] = offsets[name === 'win' ? 75 : name - 1];
  const frame = (t) => starts[Math.min(starts.length - 1, Math.round(t / seconds))];
  return audio.subarray(frame(start), frame(start + length));
}
// New Year quips (generic), classic nicknames and the 13/22 specials, same sprite layout.
const CLASSIC_BALLS = [1,2,3,4,6,7,8,9,10,12,13,15,18,22,24,25,31,33,40,44,45,52,55];
const SPECIAL_BALLS = [13,22];
async function spriteClip(id, kind, index) {
  const key = `${id}-${kind}`;
  const { audio, starts, seconds, offsets } = packCache[key] ||= loadPack(key);
  const [start, length] = offsets[index];
  const frame = (t) => starts[Math.min(starts.length - 1, Math.round(t / seconds))];
  return audio.subarray(frame(start), frame(start + length));
}
const isPack = (id) => PACKS.some((v) => v.id === id);
function quip(voiceId) { // random generic New Year quip
  if (!isPack(voiceId)) return Promise.reject(new Error('no quips'));
  return spriteClip(voiceId, 'quips', crypto.randomInt(25));
}
function classic(ball, voiceId) { // nickname/special for this ball, or reject
  if (!isPack(voiceId)) return Promise.reject(new Error('no classics'));
  const si = SPECIAL_BALLS.indexOf(ball);
  if (si >= 0 && crypto.randomInt(2)) return spriteClip(voiceId, 'specials', si);
  const ci = CLASSIC_BALLS.indexOf(ball);
  if (ci >= 0) return spriteClip(voiceId, 'classics', ci);
  return Promise.reject(new Error('no classic for ball'));
}
const enabled = !!cfg.baseUrl || PACKS.length > 0;

const memory = new Map(); // key -> Buffer
const pending = new Map(); // key -> Promise<Buffer>
const onDisk = new Set();
if (cfg.cacheDir) try { for (const f of fs.readdirSync(cfg.cacheDir)) onDisk.add(f); } catch (e) { console.error('cannot read TTS_CACHE_DIR:', e.code); }
let queue = Promise.resolve(); // one request at a time: home TTS servers are small

// A clip is {lang, voice, text, key}; the key changes with anything that changes the audio.
function makeClip(n, lang, voice, text) {
  const id = [cfg.model, voice, cfg.format, cfg.speed, text].join('|');
  return { voice, text, key: `${lang}-${n}-${crypto.createHash('sha256').update(id).digest('hex').slice(0, 12)}.${cfg.format}` };
}
const CLIPS = {}; // CLIPS[lang][n] = { plain: [clip per voice], fun: [[joke, cheer] per voice] }
for (const lang of LANGS) {
  CLIPS[lang] = [null];
  for (let n = 1; n <= 75; n++) CLIPS[lang].push({
    plain: VOICES[lang].map((v) => makeClip(n, lang, v.id, calls.plain(n, lang))),
    fun: VOICES[lang].map((v, i) => [makeClip(n, lang, v.id, calls.joke(n, lang)), makeClip(n, lang, v.id, calls.cheer(n, lang, i))]),
  });
}
const WIN_CLIPS = {}; // WIN_CLIPS[lang][voice] = [clip per victory shout]
for (const lang of LANGS) WIN_CLIPS[lang] = VOICES[lang].map((v) => calls.WINS[lang].map((text) => makeClip('win', lang, v.id, text)));
const isReady = (c) => memory.has(c.key) || onDisk.has(c.key);
async function generate({ key, voice, text }) {
  const r = await fetch(`${cfg.baseUrl}/v1/audio/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
    body: JSON.stringify({ model: cfg.model, voice, input: text, response_format: cfg.format, speed: cfg.speed }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`tts responded ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length) throw new Error('tts returned no audio');
  memory.set(key, buf);
  if (cfg.cacheDir) {
    const file = path.join(cfg.cacheDir, key);
    try { fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file); onDisk.add(key); }
    catch (e) { console.error('tts cache write failed:', e.code); }
  }
  return buf;
}
function fetchClip(c) {
  if (memory.has(c.key)) return Promise.resolve(memory.get(c.key));
  if (pending.has(c.key)) return pending.get(c.key);
  const p = onDisk.has(c.key)
    ? fs.promises.readFile(path.join(cfg.cacheDir, c.key)).then((buf) => { memory.set(c.key, buf); return buf; })
    : queue.then(() => generate(c));
  if (!onDisk.has(c.key)) queue = p.catch(() => {});
  pending.set(c.key, p);
  const done = () => pending.delete(c.key);
  p.then(done, done);
  return p;
}
// Audio Buffer calling ball n: a random fun call among those already generated (one voice,
// or any voice when voiceId is not in the list), else a plain call. quick = plain only.
function call(n, lang, voiceId, quick) {
  if (lang === 'pt' && PACKS.some((v) => v.id === voiceId)) return packClip(voiceId, n, quick);
  const { plain, fun } = CLIPS[lang][n];
  const i = VOICES[lang].findIndex((v) => v.id === voiceId);
  const pick = (list) => list[crypto.randomInt(list.length)];
  const jokes = quick ? [] : (i >= 0 ? fun[i] : fun.flat()).filter(isReady);
  if (jokes.length) return fetchClip(pick(jokes));
  if (i >= 0) return fetchClip(plain[i]);
  const plains = plain.filter(isReady);
  return fetchClip(plains.length ? pick(plains) : plain[0]);
}
// Victory shout; rejects when none is recorded yet (the music plays anyway).
function win(lang, voiceId) {
  if (lang === 'pt' && PACKS.some((v) => v.id === voiceId)) return packClip(voiceId, 'win');
  const i = VOICES[lang].findIndex((v) => v.id === voiceId);
  const options = (i >= 0 ? WIN_CLIPS[lang][i] : WIN_CLIPS[lang].flat()).filter(isReady);
  return options.length ? fetchClip(options[crypto.randomInt(options.length)]) : Promise.reject(new Error('not recorded yet'));
}
// Voices whose joke is recorded for all 75 balls; the rest are still being generated.
function voices() {
  const out = {};
  // Only the pre-recorded ElevenLabs packs are offered; local TTS voices were removed.
  for (const lang of LANGS) out[lang] = lang === 'pt' ? [...PACKS] : [];
  return out;
}
// Every recorded clip, for the listening page: { pt: [{ id, label, clips: [{ ball, kind, text }] }] }.
// kind: plain, joke, cheer; for the victory shouts (ball 'win'), win0, win1...
function clipsOf(lang, voiceId) {
  const i = VOICES[lang].findIndex((v) => v.id === voiceId), list = [];
  if (i < 0) return list;
  for (let n = 1; n <= 75; n++) {
    const { plain, fun } = CLIPS[lang][n];
    list.push({ ball: n, kind: 'joke', clip: fun[i][0] }, { ball: n, kind: 'cheer', clip: fun[i][1] }, { ball: n, kind: 'plain', clip: plain[i] });
  }
  WIN_CLIPS[lang][i].forEach((clip, k) => list.push({ ball: 'win', kind: 'win' + k, clip }));
  return list.filter((c) => isReady(c.clip));
}
function library() {
  const out = {};
  for (const lang of LANGS) {
    const packs = lang !== 'pt' ? [] : PACKS.map((v) => ({ ...v, clips: [
      ...Array.from({ length: 75 }, (_, k) => ({ ball: k + 1, kind: 'plain', text: calls.plain(k + 1, lang) })),
      { ball: 'win', kind: 'win0', text: 'Bingo! Temos um vencedor! Parabéns!' }] }));
    out[lang] = packs.filter((v) => v.clips.length);
  }
  return out;
}
// One exact clip from the library; rejects when it does not exist (never generates audio).
async function exact(name, lang, voiceId, kind) {
  if (lang === 'pt' && PACKS.some((v) => v.id === voiceId)) {
    if (kind === (name === 'win' ? 'win0' : 'plain')) return packClip(voiceId, name);
  } else {
    const found = clipsOf(lang, voiceId).find((c) => c.ball === name && c.kind === kind);
    if (found) return fetchClip(found.clip);
  }
  throw new Error('no such clip');
}
// Generation order: plain calls first (always something to play), then one voice at a time.
function plan() {
  const list = [];
  const each = (lang, pick) => { for (const c of CLIPS[lang].slice(1)) list.push(pick(c)); };
  for (const lang of LANGS) VOICES[lang].forEach((v, i) => each(lang, (c) => c.plain[i]));
  for (const lang of LANGS) list.push(...WIN_CLIPS[lang].flat());
  for (const kind of [0, 1]) for (const lang of LANGS) VOICES[lang].forEach((v, i) => each(lang, (c) => c.fun[i][kind]));
  return list;
}
const PLAN = plan();
const progress = () => ({ ready: PLAN.filter(isReady).length, total: PLAN.length });
// Generate every missing clip in the background; retry later if the server is down.
async function warm() {
  if (!enabled) return;
  let failed = 0;
  for (const c of PLAN) {
    if (isReady(c)) continue;
    try { await fetchClip(c); } catch (e) { if (!failed++) console.error('tts warm-up:', e.message); }
    if (failed >= 3) break;
  }
  if (failed) setTimeout(warm, 5 * 60 * 1000).unref();
  else console.log(`tts ready: ${progress().ready} clips`);
}
module.exports = { enabled, call, win, quip, classic, warm, voices, library, exact, progress, LANGS, contentType: MIME[cfg.format] || 'application/octet-stream' };
