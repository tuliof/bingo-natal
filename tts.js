'use strict';
// Ball-calling voice. The backend talks to an OpenAI-compatible TTS server; browsers can
// only ask for "ball N in language L", never for free text, so the public endpoint cannot
// be used to generate arbitrary audio. Every clip is generated once and cached.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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
  voices: {
    en: env.TTS_VOICE_EN || env.TTS_VOICE || 'alloy',
    pt: env.TTS_VOICE_PT || env.TTS_VOICE || 'alloy',
  },
  format: env.TTS_FORMAT || 'mp3',
  speed: parseFloat(env.TTS_SPEED || '1') || 1,
  cacheDir: env.TTS_CACHE_DIR || '',
};
const MIME = { mp3: 'audio/mpeg', wav: 'audio/wav', opus: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac' };
const LANGS = ['en', 'pt'];
const enabled = !!cfg.baseUrl;

// Numbers are spelled out: TTS models read words more reliably than digits.
const WORDS = {
  en: {
    small: 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '),
    tens: ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy'], join: '-',
  },
  pt: {
    small: 'zero um dois três quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove'.split(' '),
    tens: ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta'], join: ' e ',
  },
};
function numberWords(n, lang) {
  const w = WORDS[lang];
  if (n < 20) return w.small[n];
  return w.tens[Math.floor(n / 10)] + (n % 10 ? w.join + w.small[n % 10] : '');
}
function phrase(n, lang) {
  const letter = 'BINGO'[Math.floor((n - 1) / 15)];
  return lang === 'pt' ? `Letra ${letter}, número ${numberWords(n, lang)}.` : `Letter ${letter}, number ${numberWords(n, lang)}.`;
}

const memory = new Map(); // key -> Buffer
const pending = new Map(); // key -> Promise<Buffer>
let queue = Promise.resolve(); // one request at a time: home TTS servers are small

function clipKey(n, lang) {
  const id = [cfg.model, cfg.voices[lang], cfg.format, cfg.speed, phrase(n, lang)].join('|');
  return `${lang}-${n}-${crypto.createHash('sha256').update(id).digest('hex').slice(0, 12)}.${cfg.format}`;
}
function cached(key) {
  if (memory.has(key)) return memory.get(key);
  if (!cfg.cacheDir) return null;
  try { const buf = fs.readFileSync(path.join(cfg.cacheDir, key)); memory.set(key, buf); return buf; } catch { return null; }
}
async function generate(n, lang, key) {
  const r = await fetch(`${cfg.baseUrl}/v1/audio/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
    body: JSON.stringify({ model: cfg.model, voice: cfg.voices[lang], input: phrase(n, lang), response_format: cfg.format, speed: cfg.speed }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`tts responded ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length) throw new Error('tts returned no audio');
  memory.set(key, buf);
  if (cfg.cacheDir) {
    const file = path.join(cfg.cacheDir, key);
    try { fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file); }
    catch (e) { console.error('tts cache write failed:', e.code); }
  }
  return buf;
}
// Resolves to an audio Buffer; rejects when the TTS server fails.
function clip(n, lang) {
  const key = clipKey(n, lang);
  const hit = cached(key);
  if (hit) return Promise.resolve(hit);
  if (pending.has(key)) return pending.get(key);
  const p = queue.then(() => generate(n, lang, key));
  queue = p.catch(() => {});
  pending.set(key, p);
  const done = () => pending.delete(key);
  p.then(done, done);
  return p;
}
function ready() {
  let count = 0;
  for (const lang of LANGS) for (let n = 1; n <= 75; n++) if (cached(clipKey(n, lang))) count++;
  return count;
}
// Generate every missing clip in the background; retry later if the server is down.
async function warm() {
  if (!enabled) return;
  let failed = 0;
  for (let n = 1; n <= 75; n++) for (const lang of LANGS) {
    try { await clip(n, lang); } catch (e) { if (!failed++) console.error('tts warm-up:', e.message); }
    if (failed >= 3) break;
  }
  if (failed) setTimeout(warm, 5 * 60 * 1000).unref();
  else console.log(`tts ready: ${ready()} clips`);
}
module.exports = { enabled, clip, warm, ready, phrase, LANGS, contentType: MIME[cfg.format] || 'application/octet-stream' };
