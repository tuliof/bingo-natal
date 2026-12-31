'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function main() {
  const calls = [];
  let fail = false;
  const upstream = http.createServer((req, res) => {
    let d = ''; req.on('data', c => { d += c; }); req.on('end', () => {
      calls.push({ auth: req.headers.authorization, ...JSON.parse(d) });
      if (fail) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'audio/mpeg' }); res.end('audio:' + JSON.parse(d).input);
    });
  });
  await new Promise(r => upstream.listen(0, r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bingo-tts-'));
  fs.writeFileSync(path.join(dir, 'key'), 'secret\n');
  Object.assign(process.env, { TTS_BASE_URL: `http://127.0.0.1:${upstream.address().port}`, TTS_API_KEY_FILE: path.join(dir, 'key'), TTS_VOICES_PT: 'pt-voice:Vovô,pt-two', TTS_CACHE_DIR: dir });
  const { server } = require('../server.js');
  const tts = require('../tts.js');
  await new Promise(r => server.listen(0, r));
  const get = (p, o) => fetch(`http://127.0.0.1:${server.address().port}${p}`, o);

  // concurrent requests for one ball generate it once, with the key and the language voice
  const rs = await Promise.all([1, 2, 3].map(() => get('/api/tts/pt/58')));
  for (const r of rs) { assert.equal(r.status, 200); assert.equal(await r.text(), 'audio:Letra G, número cinquenta e oito.'); }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].auth, 'Bearer secret');
  assert.equal(calls[0].voice, 'pt-voice');
  assert.equal(fs.readdirSync(dir).filter(f => f.endsWith('.mp3')).length, 1);
  assert.deepEqual((await (await get('/api/voices')).json()).pt.map(v => v.id), ['david', 'leo', 'celina', 'maria']); // pre-recorded packs always ready

  // each pack clip is cut exactly: as long as its entry says, and starting on a frame
  for (const id of ['david', 'leo', 'celina', 'maria']) {
    const offsets = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'voices-audio', id + '.json'), 'utf8'));
    assert.equal(offsets.length, 76);
    for (const n of [1, 15, 16, 46, 75, 'win']) {
      const clip = Buffer.from(await (await get(`/api/tts/pt/${n}?voice=${id}`)).arrayBuffer());
      assert.equal(clip.readUInt16BE(0) & 0xfffe, 0xfffa, `${id} ${n} starts on a frame`);
      assert.ok(!clip.subarray(0, 64).includes('Info'), `${id} ${n} has no header of the whole pack`);
      assert.ok(Math.abs(clip.length / 8000 - offsets[n === 'win' ? 75 : n - 1][1]) < 0.06, `${id} ${n} length`);
    }
  }

  // nothing but the 75 balls in two languages
  for (const p of ['/api/tts/pt/0', '/api/tts/pt/76', '/api/tts/fr/1', '/api/tts/pt/1x', '/api/tts/pt', '/api/tts/pt/1/2']) assert.equal((await get(p)).status, 404, p);
  assert.equal((await get('/api/tts', { method: 'POST', body: '{"text":"anything"}' })).status, 404);
  assert.equal(calls.length, 1);

  assert.equal((await get('/api/tts/pt/win')).status, 503); // not recorded yet

  // a failure is reported and not cached
  fail = true; assert.equal((await get('/api/tts/en/7')).status, 503);
  fail = false; assert.equal(await (await get('/api/tts/en/7')).text(), 'audio:Letter B, number seven.');

  // everything is generated once: 2 pt voices and 1 en voice, plain + joke + cheer
  await tts.warm();
  assert.deepEqual(tts.progress(), { ready: 687, total: 687 });
  assert.equal(new Set(calls.map(c => c.voice + c.input)).size, 687);
  for (const c of calls) if (!/bingo[ ,!]/i.test(c.input) || /(Letra|Letter) [BINGO],/.test(c.input)) assert.match(c.input, /(Letra [BINGO], número|Letter [BINGO], number) [\p{L} -]+\.$/u);
  // local TTS voices are not offered any more, only the pre-recorded packs
  assert.deepEqual((await (await get('/api/voices')).json()).pt.map(v => v.id), ['david', 'leo', 'celina', 'maria']);
  assert.deepEqual((await (await get('/api/voices')).json()).en, []);

  // the listening page: every clip is listed once and can be played exactly
  assert.equal((await get('/vozes')).status, 200);
  const lib = await (await get('/api/library')).json();
  assert.deepEqual(lib.pt.map((v) => [v.id, v.clips.length]), [['david', 76], ['leo', 76], ['celina', 76], ['maria', 76]]);
  assert.deepEqual(lib.en, []);
  const before = calls.length;
  for (const v of [lib.pt[0]]) for (const c of v.clips) {
    const r = await get(`/api/tts/pt/${c.ball}?voice=${v.id}&clip=${c.kind}`);
    assert.equal(r.status, 200, `${v.id} ${c.ball} ${c.kind}`);
  }
  for (const q of ['1?voice=david&clip=joke', '1?voice=nobody&clip=plain', '1?voice=pt-voice&clip=x', 'win?voice=pt-voice&clip=plain', '1?clip=plain']) assert.equal((await get('/api/tts/pt/' + q)).status, 404, q);

  // plain pack calls, New Year quips and classic nicknames are cut from their sprites
  for (const id of ['david', 'leo', 'celina', 'maria']) {
    for (const [kind, count] of [['plain', 75], ['quips', 25], ['classics', 23], ['specials', 2]]) {
      const offsets = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'voices-audio', `${id}-${kind}.json`), 'utf8'));
      assert.equal(offsets.length, count, `${id}-${kind} offsets`);
    }
    const plain = Buffer.from(await (await get(`/api/tts/pt/22?voice=${id}&quick=1`)).arrayBuffer());
    assert.equal(plain.readUInt16BE(0) & 0xfffe, 0xfffa, `${id} plain starts on a frame`);
    const quip = Buffer.from(await (await get(`/api/tts/pt/quip?voice=${id}`)).arrayBuffer());
    assert.equal(quip.readUInt16BE(0) & 0xfffe, 0xfffa, `${id} quip starts on a frame`);
    for (const ball of [13, 22, 33]) {
      const classic = Buffer.from(await (await get(`/api/tts/pt/${ball}?voice=${id}&classic=1`)).arrayBuffer());
      assert.equal(classic.readUInt16BE(0) & 0xfffe, 0xfffa, `${id} classic ${ball} starts on a frame`);
    }
    assert.equal((await get(`/api/tts/pt/5?voice=${id}&classic=1`)).status, 503, `${id} ball 5 has no classic`);
  }
  assert.equal((await get('/api/tts/pt/quip?voice=nobody')).status, 503);
  assert.equal(calls.length, before, 'listening never generates audio');

  // calls vary, and always end with the ball; one voice when asked, all of them otherwise
  const hear = async (q) => { const set = new Set(); for (let i = 0; i < 60; i++) set.add(await (await get('/api/tts/pt/22' + q)).text()); return [...set]; };
  const one = await hear('?voice=pt-two'), mix = await hear('?voice=nope');
  assert.equal(one.length, 2);
  assert.equal(mix.length, 3); // same joke in both voices, two cheers
  for (const x of mix) assert.ok(x.endsWith('Letra I, número vinte e dois.'), x);
  const quick = await hear('?voice=pt-two&quick=1');
  assert.deepEqual(quick, ['audio:Letra I, número vinte e dois.']);
  assert.match(await (await get('/api/tts/pt/win?voice=pt-two')).text(), /bingo/i);
  assert.equal(calls.length, 688); // 687 + the failed call
  fs.rmSync(dir, { recursive: true }); server.close(); upstream.close(); upstream.closeAllConnections(); server.closeAllConnections();
  console.log('tts test OK');
}
main().catch(e => { console.error(e); process.exit(1); });
