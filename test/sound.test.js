'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Sound = require('../src/shared/sound');

// Faux contexte audio : enregistre ce qui serait joué.
function fakeAudio(opts) {
  const o = opts || {};
  const rec = { created: 0, oscillators: [], resumes: 0 };
  class FakeContext {
    constructor() { rec.created++; if (o.throwOnCreate) throw new Error('pas de périphérique'); this.state = o.state || 'running'; this.currentTime = 10; this.destination = {}; }
    resume() { rec.resumes++; this.state = 'running'; return o.rejectResume ? Promise.reject(new Error('refusé')) : Promise.resolve(); }
    createOscillator() {
      const osc = { type: '', calls: [], frequency: { setValueAtTime(v, t) { osc.calls.push(['f', v, t]); }, exponentialRampToValueAtTime(v, t) { osc.calls.push(['fto', v, t]); } }, connect() {}, start(t) { osc.started = t; }, stop(t) { osc.stopped = t; } };
      rec.oscillators.push(osc);
      return osc;
    }
    createGain() {
      const g = { peak: 0, gain: { setValueAtTime() {}, exponentialRampToValueAtTime(v) { if (v > g.peak) g.peak = v; } }, connect() {} };
      rec.lastGain = g;
      (rec.gains = rec.gains || []).push(g);
      return g;
    }
  }
  return { Ctor: FakeContext, rec };
}

test('sons : réglage inconnu = « moyen », « off » ne joue rien et ne crée même pas de contexte audio', () => {
  assert.strictEqual(Sound.normalizeLevel('n\'importe quoi'), 'medium');
  assert.strictEqual(Sound.normalizeLevel(undefined), 'medium');
  assert.strictEqual(Sound.normalizeLevel('low'), 'low');
  const a = fakeAudio();
  const p = Sound.create({ AudioContext: a.Ctor, getLevel: () => 'off' });
  assert.strictEqual(p.play('move'), false);
  assert.strictEqual(a.rec.created, 0);
  assert.strictEqual(a.rec.oscillators.length, 0);
});

test('sons : chaque son joue ses notes, du plus faible au plus fort selon le réglage', () => {
  const peaks = {};
  for (const level of ['low', 'medium', 'high']) {
    const a = fakeAudio();
    const p = Sound.create({ AudioContext: a.Ctor, getLevel: () => level, now: () => 0 });
    assert.strictEqual(p.play('ok'), true, level);
    assert.strictEqual(a.rec.oscillators.length, Sound.SOUNDS.ok.length);
    peaks[level] = Math.max(...a.rec.gains.map(g => g.peak));
    assert.ok(peaks[level] > 0 && peaks[level] <= Sound.LEVELS[level], 'jamais plus fort que le volume maître');
  }
  assert.ok(peaks.low < peaks.medium && peaks.medium < peaks.high);
  assert.ok(peaks.high <= 0.2, 'volume maître plafonné');
});

test('sons : le glissando, le décalage des notes et l\'arrêt sont programmés', () => {
  const a = fakeAudio();
  const p = Sound.create({ AudioContext: a.Ctor, getLevel: () => 'medium', now: () => 0 });
  p.play('enter');
  const first = a.rec.oscillators[0];
  assert.deepStrictEqual(first.calls.map(c => c[0]), ['f', 'fto']);
  assert.strictEqual(first.started, 10);
  assert.ok(first.stopped > 10.3 && first.stopped < 10.4);
  assert.strictEqual(a.rec.oscillators[1].type, 'triangle');
  assert.ok(a.rec.oscillators[1].started > 10, 'seconde note légèrement décalée');
});

test('sons : anti-rafale (une manette qui répète une direction ne crépite pas), sons différents indépendants', () => {
  let t = 1000;
  const a = fakeAudio();
  const p = Sound.create({ AudioContext: a.Ctor, getLevel: () => 'medium', now: () => t });
  assert.strictEqual(p.play('move'), true);
  t += 10;
  assert.strictEqual(p.play('move'), false, 'trop rapproché');
  assert.strictEqual(p.play('ok'), true, 'un autre son passe');
  t += 40;
  assert.strictEqual(p.play('move'), true, 'assez d\'écart');
  assert.strictEqual(a.rec.created, 1, 'un seul contexte audio réutilisé');
});

test('sons : contexte suspendu = repris ; reprise refusée ou périphérique absent = silence, sans erreur', async () => {
  const s = fakeAudio({ state: 'suspended', rejectResume: true });
  const p = Sound.create({ AudioContext: s.Ctor, getLevel: () => 'medium', now: () => 0 });
  assert.strictEqual(p.play('tab'), true);
  assert.strictEqual(s.rec.resumes, 1);
  await new Promise(r => setImmediate(r));   // la promesse refusée est absorbée (sinon le test échouerait)

  const bad = fakeAudio({ throwOnCreate: true });
  const q = Sound.create({ AudioContext: bad.Ctor, getLevel: () => 'medium', now: () => 0 });
  assert.strictEqual(q.play('move'), false);
  assert.strictEqual(q.play('ok'), false);
  assert.strictEqual(bad.rec.created, 1, 'pas de nouvel essai à chaque touche');

  const none = Sound.create({ AudioContext: undefined, getLevel: () => 'medium' });
  assert.strictEqual(none.play('move'), false);
  assert.strictEqual(Sound.create({ AudioContext: fakeAudio().Ctor, getLevel: () => 'medium' }).play('inconnu'), false);
});

test('sons : tous les sons sont courts et dans des fréquences agréables', () => {
  for (const [name, notes] of Object.entries(Sound.SOUNDS)) {
    assert.ok(notes.length >= 1, name);
    for (const n of notes) {
      assert.ok(n.f >= 150 && n.f <= 1500 && (!n.to || (n.to >= 150 && n.to <= 1500)), name + ' : fréquence');
      assert.ok(n.at + n.d <= 0.5, name + ' : durée');
      assert.ok(n.g > 0 && n.g <= 1, name + ' : force');
    }
    assert.ok(Sound.SOUNDS[name] && name in { move: 1, tab: 1, ok: 1, back: 1, enter: 1, leave: 1 }, name);
  }
  for (const name of Object.keys(Sound.SOUNDS)) assert.ok(name in { move: 1, tab: 1, ok: 1, back: 1, enter: 1, leave: 1 });
});
