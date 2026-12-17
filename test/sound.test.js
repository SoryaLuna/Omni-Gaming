'use strict';
// Sons du mode console (shared/sound.js) : deux packs (« ps5 », « xbox »), volume de 0 à 100, réverbération, anti-rafale, aucune erreur si l'audio manque.
const test = require('node:test');
const assert = require('node:assert');
const Sound = require('../src/shared/sound');

// Faux contexte audio, aussi complet que celui du navigateur (les nœuds facultatifs peuvent être retirés pour tester le repli).
function fakeAudio(opts) {
  const o = opts || {};
  const rec = { created: 0, oscillators: [], gains: [], sources: 0, convolvers: 0, resumes: 0 };
  const param = (v) => {
    const p = { value: v === undefined ? 0 : v, targets: [], sets: [], ramps: [] };
    p.setValueAtTime = (x, t) => { p.sets.push([x, t]); };
    p.linearRampToValueAtTime = (x, t) => { p.ramps.push([x, t]); };
    p.exponentialRampToValueAtTime = (x, t) => { p.ramps.push([x, t]); };
    p.setTargetAtTime = (x, t) => { p.targets.push([x, t]); };
    return p;
  };
  class FakeContext {
    constructor() {
      rec.created++;
      if (o.throwOnCreate) throw new Error('pas de périphérique');
      this.state = o.state || 'running'; this.currentTime = 10; this.sampleRate = 8000; this.destination = { kind: 'destination' };
    }
    resume() { rec.resumes++; this.state = 'running'; return o.rejectResume ? Promise.reject(new Error('refusé')) : Promise.resolve(); }
    createOscillator() {
      const osc = { type: 'sine', freqs: [], frequency: param(0), connect() {}, disconnect() {}, start(t) { osc.started = t; }, stop(t) { osc.stopped = t; } };
      const set = osc.frequency.setValueAtTime; osc.frequency.setValueAtTime = (v, t) => { osc.freqs.push(v); set(v, t); };
      const ramp = osc.frequency.exponentialRampToValueAtTime; osc.frequency.exponentialRampToValueAtTime = (v, t) => { osc.freqs.push(v); ramp(v, t); };
      rec.oscillators.push(osc);
      return osc;
    }
    createGain() { const g = { gain: param(1), connect() {}, disconnect() {} }; rec.gains.push(g); return g; }
  }
  if (!o.noFilter) FakeContext.prototype.createBiquadFilter = function () { return { type: '', Q: param(), frequency: param(), connect() {}, disconnect() {} }; };
  if (!o.noReverb) {
    FakeContext.prototype.createConvolver = function () { rec.convolvers++; return { buffer: null, connect() {}, disconnect() {} }; };
    FakeContext.prototype.createBuffer = function (ch, len, rate) { return { sampleRate: rate, getChannelData() { return new Float32Array(len); } }; };
  }
  if (!o.noLimiter) FakeContext.prototype.createDynamicsCompressor = function () { return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {}, disconnect() {} }; };
  if (!o.noPanner) FakeContext.prototype.createStereoPanner = function () { return { pan: param(), connect() {}, disconnect() {} }; };
  if (!o.noReverb && !o.noFilter) FakeContext.prototype.createBufferSource = function () { rec.sources++; return { buffer: null, connect() {}, disconnect() {}, start() {}, stop() {} }; };
  return { Ctor: FakeContext, rec };
}
const make = (a, extra) => Sound.create(Object.assign({ AudioContext: a.Ctor, getVolume: () => 55, getPack: () => 'ps5', now: () => 0 }, extra || {}));

test('sons : volume et anciens niveaux se convertissent, valeurs inconnues = valeurs par défaut', () => {
  assert.strictEqual(Sound.normalizeLevel('n\'importe quoi'), 'medium');
  assert.strictEqual(Sound.normalizeLevel('low'), 'low');
  assert.strictEqual(Sound.normalizePack('xbox'), 'xbox');
  assert.strictEqual(Sound.normalizePack('autre'), 'ps5');
  assert.strictEqual(Sound.cleanVolume(130), 100);
  assert.strictEqual(Sound.cleanVolume(-5), 0);
  assert.strictEqual(Sound.cleanVolume('42.4'), 42);
  assert.strictEqual(Sound.cleanVolume(undefined, 'high'), 100, 'ancien niveau « fort »');
  assert.strictEqual(Sound.cleanVolume(undefined, 'off'), 0);
  assert.strictEqual(Sound.cleanVolume(undefined, undefined), Sound.DEFAULT_VOLUME);
  assert.strictEqual(Sound.cleanVolume('abc', 'low'), Sound.LEVEL_VOLUME.low);
  assert.deepStrictEqual([0, 20, 55, 90].map(Sound.volumeToLevel), ['off', 'low', 'medium', 'high']);
  let last = -1;
  for (let v = 0; v <= 100; v += 5) { const g = Sound.volumeGain(v); assert.ok(g >= last, 'courbe croissante'); last = g; }
  assert.strictEqual(Sound.volumeGain(0), 0);
  assert.ok(Sound.volumeGain(100) <= 1.5 + 1e-9);
  assert.ok(Sound.transitionGain(100) <= 0.2 + 1e-9, 'son de transition plafonné');
});

test('sons : volume 0 (ou « off ») ne joue rien et ne crée même pas de contexte audio', () => {
  for (const mk of [() => ({ getVolume: () => 0 }), () => ({ getVolume: undefined, getLevel: () => 'off' })]) {
    const a = fakeAudio();
    const p = Sound.create(Object.assign({ AudioContext: a.Ctor, now: () => 0 }, mk()));
    for (const n of ['move', 'tab', 'ok', 'back', 'enter', 'leave']) assert.strictEqual(p.play(n), false, n);
    assert.strictEqual(a.rec.created, 0);
    assert.strictEqual(a.rec.oscillators.length, 0);
  }
});

test('sons : chaque son de navigation joue dans chaque pack, court, avec des fréquences agréables', () => {
  for (const pack of Sound.PACKS) {
    for (const name of ['move', 'tab', 'ok', 'back']) {
      const a = fakeAudio();
      const p = make(a, { getPack: () => pack });
      assert.strictEqual(p.play(name), true, pack + ' ' + name);
      assert.ok(a.rec.oscillators.length >= 2, pack + ' ' + name + ' : plusieurs voix');
      for (const o of a.rec.oscillators) {
        for (const f of o.freqs) assert.ok(f >= 60 && f <= 9000, pack + ' ' + name + ' : ' + f + ' Hz');
        assert.ok(o.stopped - o.started <= 1.1, pack + ' ' + name + ' : voix courte (' + (o.stopped - o.started) + ' s)');
        assert.ok(o.started >= 10, 'jamais dans le passé');
      }
      const maxEnd = Math.max(...a.rec.oscillators.map(o => o.stopped)) - 10;
      assert.ok(maxEnd <= 1.1, pack + ' ' + name + ' : tout est fini en ' + maxEnd.toFixed(2) + ' s');
    }
  }
});

test('sons : les deux packs sont différents, un pack inconnu retombe sur « ps5 », le volume règle le gain maître', () => {
  const freqsOf = (pack) => { const a = fakeAudio(); make(a, { getPack: () => pack }).play('ok'); return a.rec.oscillators.map(o => Math.round(o.freqs[0])).join(','); };
  assert.notStrictEqual(freqsOf('ps5'), freqsOf('xbox'));
  assert.strictEqual(freqsOf('inconnu'), freqsOf('ps5'));
  const master = (vol) => { const a = fakeAudio(); make(a, { getVolume: () => vol }).play('ok'); return a.rec.gains[0].gain.targets.pop()[0]; };
  assert.ok(Math.abs(master(20) - Sound.volumeGain(20)) < 1e-9);
  assert.ok(Math.abs(master(90) - Sound.volumeGain(90)) < 1e-9);
  assert.ok(master(20) < master(55) && master(55) < master(90), 'plus fort quand on monte le volume');
});

test('sons : le volume changé en cours de route est pris en compte au son suivant', () => {
  let vol = 80;
  const a = fakeAudio();
  let t = 0;
  const p = Sound.create({ AudioContext: a.Ctor, getVolume: () => vol, getPack: () => 'ps5', now: () => t });
  p.play('ok'); t += 500; vol = 10; p.play('ok');
  const targets = a.rec.gains[0].gain.targets.map(x => x[0]);
  assert.strictEqual(targets.length, 2);
  assert.ok(targets[1] < targets[0]);
  vol = 0; t += 500;
  assert.strictEqual(p.play('ok'), false, 'à zéro : plus rien');
});

test('sons : le changement de mode garde sa signature (montée / descente, deux voix pour « enter »)', () => {
  const a = fakeAudio();
  const p = make(a);
  assert.strictEqual(p.play('enter'), true);
  const [first, second] = a.rec.oscillators;
  assert.strictEqual(first.freqs.length, 2, 'glissando : départ + arrivée');
  assert.ok(first.freqs[1] > first.freqs[0], 'enter monte');
  assert.strictEqual(second.type, 'triangle');
  assert.ok(second.started > first.started, 'seconde voix légèrement décalée');
  assert.ok(first.stopped > 10.3 && first.stopped < 10.4);
  const b = fakeAudio();
  make(b).play('leave');
  assert.ok(b.rec.oscillators[0].freqs[1] < b.rec.oscillators[0].freqs[0], 'leave descend');
});

test('sons : anti-rafale (une manette qui répète une direction ne crépite pas), sons différents indépendants', () => {
  let t = 1000;
  const a = fakeAudio();
  const p = Sound.create({ AudioContext: a.Ctor, getVolume: () => 55, now: () => t });
  assert.strictEqual(p.play('move'), true);
  t += 10;
  assert.strictEqual(p.play('move'), false, 'trop rapproché');
  assert.strictEqual(p.play('ok'), true, 'un autre son passe');
  t += 40;
  assert.strictEqual(p.play('move'), true, 'assez d\'écart');
  assert.strictEqual(a.rec.created, 1, 'un seul contexte audio réutilisé');
});

test('sons : au plus trois déplacements en même temps (le plus ancien s\'éteint vite), la réverbération n\'est fabriquée qu\'une fois par pack', () => {
  let t = 1000;
  const a = fakeAudio();
  const p = Sound.create({ AudioContext: a.Ctor, getVolume: () => 55, getPack: () => 'ps5', now: () => t });
  for (let i = 0; i < 6; i++) { assert.strictEqual(p.play('move', { dir: i % 2 ? 1 : -1 }), true); t += 40; }
  const faded = a.rec.gains.filter(g => g.gain.targets.length && g.gain.targets[0][0] === 0).length;
  assert.ok(faded >= 3, 'les déplacements les plus anciens sont coupés en fondu (' + faded + ')');
  assert.strictEqual(a.rec.convolvers, 1, 'une réverbération pour le pack ps5');
});

test('sons : contexte suspendu = repris ; reprise refusée ou périphérique absent = silence, sans erreur', async () => {
  const s = fakeAudio({ state: 'suspended', rejectResume: true });
  const p = make(s);
  assert.strictEqual(p.play('tab'), true);
  assert.strictEqual(s.rec.resumes, 1);
  await new Promise(r => setImmediate(r));   // la promesse refusée est absorbée (sinon le test échouerait)

  const bad = fakeAudio({ throwOnCreate: true });
  const q = make(bad);
  assert.strictEqual(q.play('move'), false);
  assert.strictEqual(q.play('ok'), false);
  assert.strictEqual(bad.rec.created, 1, 'pas de nouvel essai à chaque touche');

  const none = Sound.create({ AudioContext: undefined, getVolume: () => 55 });
  assert.strictEqual(none.play('move'), false);
  assert.strictEqual(make(fakeAudio()).play('inconnu'), false);
});

test('sons : un navigateur sans filtre, réverbération, limiteur ni panoramique joue quand même', () => {
  const a = fakeAudio({ noFilter: true, noReverb: true, noLimiter: true, noPanner: true });
  const p = make(a);
  for (const n of ['move', 'tab', 'ok', 'back', 'enter', 'leave']) { assert.strictEqual(p.play(n), true, n); }
  assert.strictEqual(a.rec.convolvers, 0);
});
