'use strict';
// 1.1.4 : sons « Orbite » (style « Xbox »), joués comme ceux du pack « ps5 ».
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Sound = require('../src/shared/sound');
const ps5 = require('../src/shared/sons-ps5');
const orbite = require('../src/shared/sons-orbite');
const { build } = require('../scripts/faire-sons');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const tick = () => new Promise(r => setImmediate(r));

function fakeAudio() {
  const played = [];
  const rec = { decoded: 0, oscillators: 0 };
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  class Ctx {
    constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 8000; this.destination = {}; }
    createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
    createOscillator() { rec.oscillators++; return { type: '', frequency: param(), connect() {}, disconnect() {}, start() {}, stop() {} }; }
    createBufferSource() { const s = { buffer: null, connect() {}, disconnect() {}, start() { if (s.buffer) played.push(s.buffer.size); }, stop() {} }; return s; }
  }
  Ctx.prototype.decodeAudioData = function (ab) { rec.decoded++; return Promise.resolve({ size: ab.byteLength, duration: 1 }); };
  return { Ctx, played, rec };
}

test('1.1.4 sons : les 13 sons « Orbite » sont ceux de assets/sons-orbite, chargés avant le moteur', () => {
  assert.strictEqual(read('src/shared/sons-orbite.js'), build('orbite'), 'relancer : node scripts/faire-sons.js');
  for (const f of Object.values(Sound.SAMPLE_FILES).flat()) {
    assert.ok(orbite[f], f);
    assert.strictEqual(Buffer.from(orbite[f], 'base64').slice(0, 4).toString(), 'OggS', f);
  }
  const html = read('src/renderer/index.html');
  assert.ok(html.indexOf('shared/sons-orbite.js') > 0 && html.indexOf('shared/sons-orbite.js') < html.indexOf('shared/sound.js'));
  assert.match(read('src/renderer/console.js'), /samplesXbox: window\.LudoSonsOrbite/);
});

test('1.1.4 sons : le style « Xbox » joue « Orbite », « PS5 » ses sons à lui, sans synthèse', async () => {
  const a = fakeAudio();
  let pack = 'xbox', t = 1000;
  const s = Sound.create({ AudioContext: a.Ctx, getVolume: () => 55, getPack: () => pack, now: () => t, samples: ps5, samplesXbox: orbite });
  const size = (set, f) => Buffer.from(set[f], 'base64').length;
  const got = async (name, extra) => { t += 1000; const n = a.played.length; assert.strictEqual(s.play(name, extra), true, name); await tick(); assert.strictEqual(a.played.length, n + 1, name); return a.played[n]; };
  for (const [name, file] of [['ok', 'valider'], ['back', 'retour'], ['tab', 'onglet'], ['edge', 'bord_de_liste'], ['open', 'ouvrir_panneau'], ['close', 'fermer_panneau'], ['launch', 'lancer_jeu']]) {
    assert.strictEqual(await got(name), size(orbite, file), name);
  }
  assert.strictEqual(await got('move', { dir: -1, key: 'left' }), size(orbite, 'navigation_gauche'));
  pack = 'ps5';
  assert.strictEqual(await got('ok'), size(ps5, 'valider'));
  assert.strictEqual(a.rec.oscillators, 0);
});

test('1.1.4 sons : un thème Xbox ou PS5 choisi en mode console change le style des sons', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /const soundPack = !S\.console \? '' : \/\^xbox-\/\.test\(id\) \? 'xbox' : \/\^ps5-\/\.test\(id\) \? 'ps5' : '';/);
});

test('1.1.4 sons : une seule fois, un thème Xbox déjà choisi passe aux sons Orbite', async () => {
  const os = require('os');
  const fsp = require('fs/promises');
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const lib = require('../src/core/library');
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-sons-'));
  const make = async () => {
    const s = new Service({ libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})), platform: 'win32', log() {} });
    await s.init();
    return s;
  };
  await fsp.writeFile(path.join(dir, 'set.json'), JSON.stringify({ consoleTheme: 'xbox-sombre', consoleSoundPack: 'ps5' }));
  const s = await make();
  assert.strictEqual(s.settings.consoleSoundPack, 'xbox');
  await s.saveSettings({ consoleSoundPack: 'ps5' });
  const again = await make();
  assert.strictEqual(again.settings.consoleSoundPack, 'ps5', 'le choix fait ensuite est gardé');
});
