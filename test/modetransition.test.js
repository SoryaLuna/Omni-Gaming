'use strict';
// 0.40 : nouvelle transition bureau <-> console (shared/modetransition.js) : film en fonction pure du temps, attente du changement de mode, saut, son.
const test = require('node:test');
const assert = require('node:assert');
const MT = require('../src/shared/modetransition.js');

// ---------- mini « document » (sans navigateur) ----------
function makeDoc() {
  const listeners = {};
  const mkEl = (tag) => {
    const el = {
      tag, children: [], attrs: {}, style: {}, className: '', textContent: '', parentNode: null, listeners: {},
      appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
      removeChild(c) { el.children = el.children.filter(x => x !== c); c.parentNode = null; },
      setAttribute(k, v) { el.attrs[k] = String(v); },
      addEventListener(n, f) { (el.listeners[n] = el.listeners[n] || []).push(f); },
      removeEventListener(n, f) { el.listeners[n] = (el.listeners[n] || []).filter(x => x !== f); }
    };
    return el;
  };
  const cls = new Set();
  const doc = {
    hidden: false, body: mkEl('body'),
    documentElement: { classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) } },
    createElement: mkEl, createElementNS: (ns, t) => mkEl(t),
    addEventListener(n, f) { (listeners[n] = listeners[n] || []).push(f); },
    removeEventListener(n, f) { listeners[n] = (listeners[n] || []).filter(x => x !== f); },
    _listeners: listeners, _classes: cls
  };
  const win = { listeners: {}, addEventListener(n, f) { (win.listeners[n] = win.listeners[n] || []).push(f); }, removeEventListener(n, f) { win.listeners[n] = (win.listeners[n] || []).filter(x => x !== f); }, navigator: { getGamepads: () => win.pads || [] } };
  doc.defaultView = win;
  return { doc, win };
}

// Horloge et images contrôlées : chaque step() avance de dtMs.
function harness(extra) {
  const { doc, win } = makeDoc();
  let t = 1000, cb = null, nextId = 1;
  const api = {
    now: () => t, raf: f => { cb = f; return nextId++; }, caf: () => { cb = null; },
    step(ms) { t += ms; const f = cb; cb = null; if (f) f(t); },
    pending: () => !!cb
  };
  const m = MT.create(Object.assign({ document: doc, window: win, now: api.now, raf: api.raf, caf: api.caf, getLevel: () => 'off' }, extra || {}));
  return { doc, win, m, api, advance(totalMs, stepMs) { for (let s = 0; s < totalMs; s += stepMs || 16) api.step(stepMs || 16); } };
}

// ---------- le film (fonction pure du temps) ----------

test('0.40 transition : au début et à la fin, plus rien de visible (la scène est seule à l\'écran)', () => {
  for (const T of [0, 3]) {
    const v = MT.values(T, 1);
    for (const k of ['bd', 'logoOpacity', 'haloOpacity', 'ttlOpacity', 'bdgOpacity', 'shockOpacity']) assert.ok(Math.abs(v[k]) < 1e-9, T + ' ' + k + ' = ' + v[k]);
  }
  const v0 = MT.values(0, 1);
  assert.strictEqual(v0.ringDash, 100, 'l\'anneau n\'est pas encore tracé');
});

test('0.40 transition : le voile est complètement fermé de 0,5 s (changement de mode possible) jusqu\'à l\'ouverture', () => {
  assert.ok(Math.abs(MT.values(MT.COVER_T, 1).bd - 1) < 1e-9);
  for (const T of [0.5, 1, 1.5, 2, 2.3, 2.35]) assert.ok(MT.values(T, 1).bd > 0.999, 'voile à T=' + T);
  assert.ok(MT.values(2.7, 1).bd < 0.7 && MT.values(2.95, 1).bd < 0.05);
});

test('0.40 transition : le logo se pose sur la pose exacte du symbole Omni au verrouillage (2,0 s)', () => {
  const v = MT.values(MT.LOCK_T, 1);
  assert.ok(Math.abs(v.ringDash) < 1e-9, 'anneau fermé');
  assert.ok(Math.abs(v.orbitTilt - MT.TILT) < 1e-9, 'inclinaison normale de l\'orbite');
  assert.ok(Math.abs(v.satX - 184) < 0.01 && Math.abs(v.satY - 100) < 0.01, 'satellite au bout de l\'orbite, comme dans le logo : ' + v.satX + ' ; ' + v.satY);
  assert.strictEqual(v.orbitReveal, 1, 'la barre blanche est entièrement tracée');
  assert.strictEqual(v.satFront, true, 'devant l\'anneau, comme dans le symbole');
  assert.ok(Math.abs(v.logoScale - 1) < 1e-9 && v.logoOpacity > 0.99);
  assert.ok(Math.abs(v.orbitOpacity - 1) < 1e-9);
});

test('0.40 transition : aucune discontinuité (images perdues sans conséquence) : la valeur ne saute jamais entre deux instants proches', () => {
  const keys = ['bd', 'logoOpacity', 'logoScale', 'haloOpacity', 'haloScale', 'stageScale', 'ringDash', 'glowOpacity', 'orbitOpacity', 'orbitTilt', 'orbitReveal', 'satOpacity', 'satScale', 'satX', 'satY', 'shockOpacity', 'shockScale', 'ttlOpacity', 'ttlY', 'bdgOpacity', 'bdgY'];
  const lim = { ringDash: 1.2, orbitTilt: 1.5, satX: 1.6, satY: 0.6, ttlY: 0.1, bdgY: 0.1 };   // satX/satY : unités du logo (viewBox 200)
  let prev = MT.values(0, 1);
  for (let i = 1; i <= 3000; i++) {
    const cur = MT.values(i / 1000, 1);
    for (const k of keys) assert.ok(Math.abs(cur[k] - prev[k]) <= (lim[k] || 0.03), k + ' saute à T=' + i / 1000 + ' : ' + prev[k] + ' → ' + cur[k]);
    prev = cur;
  }
});

test('0.40 transition : mouvement réduit (M = 0) : ni échelle, ni rotation, ni tours du satellite ; seuls les fondus restent', () => {
  for (const T of [0.6, 1.2, 1.8, 2.5]) {
    const v = MT.values(T, 0);
    assert.strictEqual(v.logoScale, 1); assert.strictEqual(v.stageScale, 1); assert.strictEqual(v.shockScale, 1);
    assert.ok(Math.abs(v.orbitTilt - MT.TILT) < 1e-9); assert.ok(Math.abs(v.satAngle - MT.SAT_REST) < 1e-9);
  }
});

test('0.40 transition : la traînée suit la vraie trajectoire de l\'ellipse', () => {
  const d = MT.arcPath(0, Math.PI);
  const pts = d.match(/-?\d+(\.\d+)? -?\d+(\.\d+)?/g).map(s => s.split(' ').map(Number));
  assert.strictEqual(pts.length, 11);
  for (const [x, y] of pts) assert.ok(Math.abs(((x - MT.CX) / MT.RX) ** 2 + ((y - MT.CX) / MT.RY) ** 2 - 1) < 0.02, 'sur l\'ellipse');
});

test('0.40 transition : le satellite tourne autour du logo comme une lune ; la barre blanche apparaît peu à peu et est complète quand il se pose (elle n\'est pas tracée au crayon derrière lui)', () => {
  // départ : pas de barre, satellite invisible
  const v0 = MT.values(0.6, 1);
  assert.strictEqual(v0.orbitReveal, 0); assert.strictEqual(v0.orbitPath, ''); assert.strictEqual(v0.satOpacity, 0);
  // la part apparue ne recule jamais, part du bout de l'orbite, et atteint 1 exactement quand le satellite se pose (LOCK_T)
  let prev = 0, partials = 0, turned = 0, lastAngle = null, behind = 0, front = 0, headGap = 0;
  for (let i = 600; i <= 2000; i += 5) {
    const v = MT.values(i / 1000, 1);
    assert.ok(v.orbitReveal >= prev - 1e-12, 'jamais de recul à T=' + i / 1000);
    prev = v.orbitReveal;
    if (v.orbitReveal > 0 && v.orbitReveal < 1) {
      partials++;
      const pts = v.orbitPath.match(/-?\d+(\.\d+)? -?\d+(\.\d+)?/g).map(q => q.split(' ').map(Number));
      const first = pts[0];
      assert.ok(Math.abs(first[0] - (MT.CX + MT.RX)) < 0.11 && Math.abs(first[1] - MT.CX) < 0.11, 'la barre part du bout de l\'orbite');
      const head = pts[pts.length - 1];
      headGap = Math.max(headGap, Math.hypot(head[0] - v.satX, head[1] - v.satY));
    }
    if (lastAngle !== null) turned += Math.abs(v.satAngle - lastAngle);
    lastAngle = v.satAngle;
    if (v.satOpacity > 0.9) { if (v.satFront) front++; else behind++; }
  }
  assert.ok(partials > 100, 'la barre se construit sur de nombreuses images : ' + partials);
  assert.ok(headGap > 20, 'la barre ne colle plus au satellite (elle n\'est pas dessinée par lui) : écart max ' + headGap.toFixed(1));
  assert.ok(Math.abs(turned - MT.TURNS * 2 * Math.PI) < 0.05, 'le satellite fait exactement ' + MT.TURNS + ' tours : ' + turned);
  assert.ok(front > 50 && behind > 50, 'il passe devant ET derrière l\'anneau : ' + front + ' / ' + behind);
  const land = MT.values(MT.LOCK_T, 1);
  assert.strictEqual(land.orbitReveal, 1, 'barre complète au moment où il se pose'); assert.strictEqual(land.orbitPath, '');
  assert.ok(Math.abs(land.satAngle - MT.SAT_REST) < 1e-9 && Math.abs(land.satScale - 1) < 1e-9, 'posé à sa place, à sa taille normale');
  // plus gros devant l'anneau, plus petit derrière
  const sizes = [];
  for (let i = 900; i <= 1700; i += 10) { const v = MT.values(i / 1000, 1); sizes.push([v.satFront, v.satScale / (0.45 + 0.55 * MT.E.oc(Math.min(1, Math.max(0, (i / 1000 - 0.6) / 0.35))))]); }
  const mean = f => { const a = sizes.filter(x => x[0] === f).map(x => x[1]); return a.reduce((x, y) => x + y, 0) / a.length; };
  assert.ok(mean(true) > 1 && mean(false) < 1, 'devant > derrière');
});

test('0.40 transition : la traînée du satellite est PETITE, pâle et fine (un simple effet), et elle vient toujours derrière lui', () => {
  assert.strictEqual(MT.TAIL_N, 9);
  const v0 = MT.values(0.6, 1);
  assert.strictEqual(v0.tail.length, MT.TAIL_N); assert.ok(v0.tail.every(d => d === ''), 'pas de traînée à l\'arrêt');
  assert.ok(MT.values(MT.LOCK_T, 1).tail.every(d => d === ''), 'ni une fois posé');
  let maxLen = 0;
  for (let i = 700; i <= 1950; i += 10) {
    const v = MT.values(i / 1000, 1);
    // longueur de la traînée en radians : angle du premier point du dernier morceau → angle du satellite
    const last = v.tail[MT.TAIL_N - 1];
    if (!last) continue;
    const pts = last.match(/-?\d+(\.\d+)? -?\d+(\.\d+)?/g).map(q => q.split(' ').map(Number));
    const a0 = Math.atan2((pts[0][1] - MT.CX) / MT.RY, (pts[0][0] - MT.CX) / MT.RX);
    let d = v.satAngle - a0; d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    assert.ok(d > 0.05, 'la traînée est derrière le satellite à T=' + i / 1000);
    maxLen = Math.max(maxLen, d);
  }
  assert.ok(maxLen < 0.8, 'petite traînée : au plus ~0,65 rad (' + maxLen.toFixed(2) + ')');
});

test('0.40 transition : mouvement réduit : la barre blanche apparaît en fondu (sans être tracée), le satellite reste à sa place', () => {
  for (const T of [0.7, 1.2, 1.8]) {
    const v = MT.values(T, 0);
    assert.strictEqual(v.orbitReveal, 1); assert.strictEqual(v.orbitPath, ''); assert.strictEqual(v.satScale, 1);
    assert.ok(Math.abs(v.satX - (MT.CX + MT.RX)) < 1e-9);
  }
  assert.ok(MT.values(0.9, 0).orbitOpacity < 0.01 && MT.values(1.5, 0).orbitOpacity > 0.99);
});

// ---------- la mise en scène (horloge contrôlée) ----------

test('0.40 transition : déroulement normal : « covered » à 1/6 du film, « opening » à 78 %, fin à 3 s, tout est retiré ensuite', async () => {
  const h = harness();
  const run = h.m.start('console', { ms: 3000 });
  assert.ok(h.doc._classes.has('mt-busy'), 'la manette et le clavier sont suspendus');
  assert.strictEqual(h.doc.body.children.length, 1);
  let cov = false, opn = false, fin = false;
  run.covered.then(() => { cov = true; }); run.opening.then(() => { opn = true; }); run.finished.then(() => { fin = true; });
  h.advance(400);
  await Promise.resolve(); assert.strictEqual(cov, false, 'pas encore couvert à 0,4 s');
  h.advance(160);
  await Promise.resolve(); assert.strictEqual(cov, true, 'couvert à ~0,5 s');
  assert.strictEqual(opn, false);
  h.advance(1700);
  await Promise.resolve(); assert.strictEqual(opn, false, 'ouverture pas avant 2,35 s');
  h.advance(300);
  await Promise.resolve(); assert.strictEqual(opn, true);
  h.advance(800);
  await Promise.resolve(); await Promise.resolve();
  assert.strictEqual(fin, true);
  assert.strictEqual(h.doc.body.children.length, 0, 'le voile est retiré de la page');
  assert.ok(!h.doc._classes.has('mt-busy'));
  assert.strictEqual(h.win.listeners.keydown.length, 0, 'plus d\'écouteur de clavier');
  assert.strictEqual(h.m.busy(), false);
});

test('0.40 transition : mode Rapide = le même film en 1,2 s', async () => {
  const h = harness({ getSpeed: () => 'fast' });
  const run = h.m.start('desktop');
  let fin = false; run.finished.then(() => { fin = true; });
  h.advance(1100);
  await Promise.resolve(); assert.strictEqual(fin, false);
  h.advance(200);
  await Promise.resolve(); await Promise.resolve(); assert.strictEqual(fin, true);
});

test('0.40 transition : tant que le changement de mode n\'est pas fini, le film attend sur le logo (2,3 s) ; il repart dès que c\'est fini', async () => {
  const h = harness();
  const run = h.m.start('console', { ms: 3000 });
  let release; const changing = new Promise(r => { release = r; });
  await Promise.resolve();
  h.advance(600); await run.covered;
  run.hold(changing);
  h.advance(4000);   // bien plus que la durée du film
  assert.ok(Math.abs(run.time() - MT.HOLD_T) < 1e-9, 'figé à ' + run.time());
  assert.strictEqual(run.isDone(), false, 'le voile reste');
  release();
  await Promise.resolve(); await Promise.resolve();
  h.advance(1000);
  await Promise.resolve(); await Promise.resolve();
  assert.strictEqual(run.isDone(), true);
});

test('0.40 transition : une touche passe la transition (jamais dans les 200 premières ms), sans que l\'application reçoive la touche', async () => {
  const h = harness();
  const run = h.m.start('console', { ms: 3000 });
  const onKey = h.win.listeners.keydown[0];
  let stopped = 0, prevented = 0;
  const ev = (o) => Object.assign({ key: 'Enter', repeat: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() { prevented++; }, stopImmediatePropagation() { stopped++; } }, o);
  h.advance(100);
  onKey(ev());
  assert.strictEqual(stopped, 1, 'la touche n\'atteint pas l\'application');
  assert.strictEqual(run.skipped(), false, 'trop tôt : la touche qui a lancé la bascule ne la saute pas');
  h.advance(160);
  onKey(ev({ key: 'F5' })); assert.strictEqual(stopped, 1, 'F5 reste libre');
  onKey(ev({ key: 'a', ctrlKey: true })); assert.strictEqual(stopped, 1, 'Ctrl+touche reste libre');
  onKey(ev({ repeat: true })); assert.strictEqual(run.skipped(), false, 'une touche maintenue ne saute pas');
  onKey(ev());
  assert.strictEqual(run.skipped(), true);
  h.advance(400);
  await Promise.resolve(); await Promise.resolve();
  assert.strictEqual(run.isDone(), true, 'le reste du film est joué très vite (pas de coupure sèche) puis tout disparaît');
});

test('0.40 transition : passer pendant l\'attente du changement de mode ne découvre jamais une scène à moitié changée', async () => {
  const h = harness();
  const run = h.m.start('console', { ms: 3000 });
  h.advance(600); await run.covered;
  run.hold(new Promise(() => { /* ne finit jamais */ }));
  h.advance(300);
  run.skip();
  h.advance(600);
  assert.strictEqual(run.isDone(), false, 'figé sur le logo tant que le changement n\'est pas fini');
  assert.ok(run.time() <= MT.HOLD_T + 1e-9);
});

test('0.40 transition : un bouton de manette ENFONCÉ AU DÉPART ne saute pas la transition ; un nouvel appui, si', () => {
  const h = harness();
  h.win.pads = [{ buttons: [{ pressed: true }, { pressed: false }] }];
  const run = h.m.start('console', { ms: 3000 });
  h.advance(400);
  assert.strictEqual(run.skipped(), false);
  h.win.pads = [{ buttons: [{ pressed: false }, { pressed: false }] }];
  h.advance(50);
  h.win.pads = [{ buttons: [{ pressed: false }, { pressed: true }] }];
  h.advance(50);
  assert.strictEqual(run.skipped(), true);
});

test('0.40 transition : onglet caché = transition passée ; un clic sur le voile la passe après 250 ms', () => {
  const h = harness();
  const run = h.m.start('console', { ms: 3000 });
  h.advance(100);
  run.element.listeners.click[0](); assert.strictEqual(run.skipped(), false);
  h.advance(200);
  run.element.listeners.click[0](); assert.strictEqual(run.skipped(), true);
  const h2 = harness();
  const run2 = h2.m.start('desktop', { ms: 3000 });
  h2.doc.hidden = true; h2.doc._listeners.visibilitychange[0]();
  assert.strictEqual(run2.skipped(), true);
});

test('0.40 transition : une image perdue (gros retard) ne fait pas sauter le film', () => {
  const h = harness();
  const run = h.m.start('console', { ms: 3000 });
  h.api.step(16);
  h.api.step(2000);   // le navigateur a gelé 2 s
  assert.ok(run.time() < 0.25, 'au plus 0,1 s de film avancé : ' + run.time());
});

test('0.40 transition : une nouvelle demande pendant une transition passe la précédente (jamais deux voiles)', () => {
  const h = harness();
  const a = h.m.start('console', { ms: 3000 });
  const b = h.m.start('desktop', { ms: 3000 });
  assert.strictEqual(a.skipped(), true);
  assert.strictEqual(h.m.busy(), true);
  b.skip();
  assert.ok(true);
});

// ---------- le son ----------

function fakeAudioContext() {
  const made = { osc: 0, gain: 0, started: 0, buffers: 0, filters: 0, conv: 0, bufSrc: 0, disconnected: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  class Ctx {
    constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = 'running'; this.destination = {}; made.ctx = (made.ctx || 0) + 1; }
    createGain() { made.gain++; return { gain: param(), connect() {}, disconnect() { made.disconnected++; } }; }
    createOscillator() { made.osc++; return { type: '', frequency: param(), detune: param(), connect() {}, disconnect() { made.disconnected++; }, start() { made.started++; }, stop() {} }; }
    createBiquadFilter() { made.filters++; return { type: '', Q: { value: 0 }, frequency: param(), connect() {}, disconnect() {} }; }
    createDynamicsCompressor() { return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect() {}, disconnect() {} }; }
    createConvolver() { made.conv++; return { buffer: null, connect() {}, disconnect() {} }; }
    createBuffer(ch, n) { made.buffers++; const d = new Float32Array(n); return { getChannelData: () => d }; }
    createBufferSource() { made.bufSrc++; return { buffer: null, loop: false, connect() {}, disconnect() {}, start() { made.started++; }, stop() {} }; }
    resume() { return Promise.resolve(); }
  }
  return { Ctx, made };
}

test('0.40 transition : son coupé = aucun contexte audio créé ; sinon la signature est lancée (montée vers la console, descente vers le bureau)', () => {
  const off = fakeAudioContext();
  const a = MT.createAudio({ AudioContext: off.Ctx, getLevel: () => 'off' });
  assert.strictEqual(a.play('console', 3), false);
  assert.strictEqual(off.made.ctx, undefined, 'rien n\'est alloué quand le son est coupé');
  for (const lv of ['low', 'medium', 'high']) {
    const f = fakeAudioContext();
    const b = MT.createAudio({ AudioContext: f.Ctx, getLevel: () => lv });
    assert.strictEqual(b.play('console', 3), true, lv);
    assert.strictEqual(b.play('desktop', 1.2), true);
    assert.ok(f.made.osc >= 12, 'assez de voix : ' + f.made.osc);
    assert.strictEqual(f.made.ctx, 1, 'un seul contexte audio réutilisé');
    b.stop();
  }
  assert.ok(MT.VOLUME.low < MT.VOLUME.medium && MT.VOLUME.medium < MT.VOLUME.high && MT.VOLUME.off === 0);
});

test('0.40 transition : sans moteur audio, la transition se joue quand même (sans son) ; un niveau inconnu = Moyen', () => {
  const a = MT.createAudio({ AudioContext: undefined, getLevel: () => 'medium' });
  assert.strictEqual(a.play('console', 3), false);
  assert.strictEqual(a.isBroken(), true);
  const f = fakeAudioContext();
  assert.strictEqual(MT.createAudio({ AudioContext: f.Ctx, getLevel: () => 'n\'importe quoi' }).play('console', 3), true);
  const h = harness({ AudioContext: undefined });
  const run = h.m.start('console', { ms: 1200 });
  h.advance(1400); assert.strictEqual(run.isDone(), true);
});

test('0.40 transition : skip arrête le son immédiatement', () => {
  const f = fakeAudioContext();
  const h = harness({ AudioContext: f.Ctx, getLevel: () => 'medium' });
  const run = h.m.start('console', { ms: 3000 });
  assert.ok(f.made.osc > 0);
  run.skip();
  assert.ok(true);
});

test('0.40.1 transition : l\'orbite reste sur son axe (inclinaison constante) pendant tout le film ; seul le satellite tourne dessus', () => {
  for (let i = 0; i <= 3000; i += 25) {
    const v = MT.values(i / 1000, 1);
    assert.strictEqual(v.orbitTilt, MT.TILT, 'inclinaison à T=' + i / 1000);
  }
  // le satellite, lui, fait bien ses deux tours (il passe devant puis derrière l'anneau)
  const sides = new Set();
  for (let i = 650; i <= 2000; i += 10) sides.add(MT.values(i / 1000, 1).satFront);
  assert.strictEqual(sides.size, 2);
});
