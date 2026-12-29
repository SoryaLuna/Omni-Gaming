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

test('2.0.2 sons : ils suivent le style du mode console (plus le thème), sauf choix fait dans les Options', () => {
  const app = read('src/renderer/app.js');
  assert.ok(!/const soundPack = !S\.console/.test(app), 'choisir un thème ne change plus les sons');
  const CS = require('../src/shared/consolestyle.js');
  assert.strictEqual(CS.soundPack({ consoleStyle: '', consoleSoundPack: 'auto' }), 'ps5');
  assert.strictEqual(CS.soundPack({ consoleStyle: 'xbox', consoleSoundPack: 'auto' }), 'xbox');
  assert.strictEqual(CS.soundPack({ consoleStyle: 'xbox', consoleSoundPack: 'omni' }), 'omni', 'les nouveaux sons restent au choix');
  assert.strictEqual(CS.iconStyle({ consoleStyle: 'xbox' }), 'xbox');
  assert.strictEqual(CS.iconStyle({ consoleStyle: 'xbox', consoleIconStyle: 'classic' }), 'classic');
});

test('2.0.2 réglages : en venant de la 2.0 ou de la 2.0.1, le style, les sons et les icônes sont gardés', async () => {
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
  const load = async (saved) => { await fsp.writeFile(path.join(dir, 'set.json'), JSON.stringify(saved)); return make(); };
  const see = s => [s.settings.consoleStyle, s.settings.consoleSoundPack, s.settings.consoleIconStyle, s.settings.autoSyncEvery];
  // depuis la 2.0 : ce qui allait avec le style le suit ; un autre choix reste
  assert.deepStrictEqual(see(await load({ consoleStyle: 'xbox', consoleSoundPack: 'xbox', consoleIconStyle: 'xbox', autoSyncEvery: 60 })), ['xbox', 'auto', 'auto', 240]);
  assert.deepStrictEqual(see(await load({ consoleStyle: 'xbox', consoleSoundPack: 'ps5', consoleIconStyle: 'classic', autoSyncEvery: 30 })), ['xbox', 'ps5', 'classic', 30]);
  // depuis la 2.0.1 : les noms d'avant reviennent ; les trois styles retirés reposent la question ; un son choisi reste
  assert.deepStrictEqual(see(await load({ styles201: true, consoleStyle: 'mosaique', consoleSoundPack: 'auto', autoSyncEvery: 60 })), ['xbox', 'auto', 'auto', 60]);
  assert.strictEqual((await load({ styles201: true, consoleStyle: 'cinema' })).settings.consoleStyle, 'ps5');
  for (const id of ['omni', 'hybride', 'portable']) assert.strictEqual((await load({ styles201: true, consoleStyle: id })).settings.consoleStyle, '', id);
  const s = await load({ styles201: true, consoleStyle: 'omni', consoleSoundPack: 'hybride' });
  assert.strictEqual(s.settings.consoleSoundPack, 'hybride');
  await s.saveSettings({ consoleSoundPack: 'ps5' });
  assert.strictEqual((await make()).settings.consoleSoundPack, 'ps5', 'le choix fait ensuite est gardé');
});
