'use strict';
// 1.1.2 : sons enregistrés du pack « ps5 » (shared/sons-ps5.js), branchés sur shared/sound.js et le mode console.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Sound = require('../src/shared/sound');
const samples = require('../src/shared/sons-ps5');
const { build } = require('../scripts/faire-sons');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const tick = () => new Promise(r => setImmediate(r));

// Faux contexte audio : decodeAudioData rend une promesse, chaque son démarré est noté avec la taille du fichier décodé.
function fakeAudio(opts) {
  const o = opts || {};
  const played = [];
  const rec = { decoded: 0, oscillators: 0 };
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  class Ctx {
    constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 8000; this.destination = {}; }
    createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
    createOscillator() { rec.oscillators++; return { type: '', frequency: param(), connect() {}, disconnect() {}, start() {}, stop() {} }; }
    createBufferSource() { const s = { buffer: null, connect() {}, disconnect() {}, start() { if (s.buffer) played.push(s.buffer.size); }, stop() {} }; return s; }
  }
  if (!o.noDecode) Ctx.prototype.decodeAudioData = function (ab) { rec.decoded++; return Promise.resolve({ size: ab.byteLength, duration: 1 }); };
  return { Ctx, played, rec };
}
let clock = 0;
const make = (a, extra) => Sound.create(Object.assign({ AudioContext: a.Ctx, getVolume: () => 55, getPack: () => 'ps5', now: () => (clock += 400), samples }, extra || {}));
const size = f => Buffer.from(samples[f], 'base64').length;

test('1.1.2 sons : le fichier utilisé par Omni correspond aux sons de assets/sons-ps5, et chaque événement a son son', () => {
  assert.strictEqual(read('src/shared/sons-ps5.js'), build(), 'relancer : node scripts/faire-sons.js');
  const all = Object.values(Sound.SAMPLE_FILES).flat();
  assert.strictEqual(all.length, 13);
  for (const f of all) {
    assert.ok(samples[f], f);
    assert.strictEqual(Buffer.from(samples[f], 'base64').slice(0, 4).toString(), 'OggS', f);
  }
  const html = read('src/renderer/index.html');
  assert.ok(html.indexOf('shared/sons-ps5.js') > 0 && html.indexOf('shared/sons-ps5.js') < html.indexOf('shared/sound.js'));
});

test('1.1.2 sons : pack « ps5 » : le bon son selon la direction et l\'action, sans synthèse', async () => {
  const a = fakeAudio();
  let t = 1000;
  const s = make(a, { now: () => t });
  const got = async (name, extra) => { t += 400; const n = a.played.length; assert.strictEqual(s.play(name, extra), true, name); await tick(); assert.strictEqual(a.played.length, n + 1, name); return a.played[n]; };
  assert.ok([size('navigation_haut_1'), size('navigation_haut_2')].includes(await got('move', { dir: -1, key: 'up' })));
  assert.ok([size('navigation_bas_1'), size('navigation_bas_2')].includes(await got('move', { dir: 1, key: 'down' })));
  assert.strictEqual(await got('move', { dir: -1, key: 'left' }), size('navigation_gauche'));
  assert.strictEqual(await got('move', { dir: 1, key: 'right' }), size('navigation_droite'));
  assert.strictEqual(await got('move'), size('navigation_droite'), 'sans direction');
  for (const [name, file] of [['ok', 'valider'], ['back', 'retour'], ['tab', 'onglet'], ['edge', 'bord_de_liste'], ['open', 'ouvrir_panneau'], ['close', 'fermer_panneau'], ['launch', 'lancer_jeu']]) {
    assert.strictEqual(await got(name), size(file), name);
  }
  assert.strictEqual(a.rec.oscillators, 0, 'aucune synthèse');
  assert.strictEqual(a.rec.decoded, 13, 'chaque fichier est décodé une seule fois');
});

test('1.1.2 sons : « Jouer » ne fait pas entendre deux sons ; le pack « xbox » et l\'absence de décodage gardent la synthèse', async () => {
  const a = fakeAudio();
  let t = 1000;
  const s = Sound.create({ AudioContext: a.Ctx, getVolume: () => 55, getPack: () => 'ps5', now: () => t, samples });
  assert.strictEqual(s.play('launch'), true);
  assert.strictEqual(s.play('ok'), false, 'le son de validation est retenu juste après le lancement');
  t += 500;
  assert.strictEqual(s.play('ok'), true);

  const x = fakeAudio();
  const sx = make(x, { getPack: () => 'xbox' });
  for (const n of ['edge', 'open', 'close', 'launch']) assert.strictEqual(sx.play(n), false, n + ' : rien avec le pack xbox');
  assert.strictEqual(sx.play('ok'), true);
  assert.strictEqual(x.rec.decoded, 0);
  assert.ok(x.rec.oscillators > 0);

  const n = fakeAudio({ noDecode: true });
  const sn = make(n);
  assert.strictEqual(sn.play('ok'), true);
  assert.ok(n.rec.oscillators > 0, 'synthèse de secours');
  assert.strictEqual(sn.play('open'), false, 'rien à jouer : l\'appelant garde son son habituel');

  const m = make(fakeAudio(), { samples: null });
  assert.strictEqual(m.play('edge'), false);
});

test('1.1.2 sons : le mode console signale le bord de liste, les panneaux et le lancement', () => {
  const js = read('src/renderer/console.js');
  for (const bit of ['samples: window.LudoSonsPs5', 'Snd.play(\'open\')', 'Snd.play(\'close\')', 'Snd.play(\'edge\')', 'Snd.play(\'launch\')', 'key: k }']) assert.ok(js.includes(bit), bit);
});
