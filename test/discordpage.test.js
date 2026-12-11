'use strict';
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const dc = require('../src/core/discordpage');

test('Discord : zoom borné de 50 % à 200 %, par pas de 10 %, retour à 100 %', () => {
  assert.strictEqual(dc.cleanZoom('abc'), 1);
  assert.strictEqual(dc.cleanZoom(0), 0.5);
  assert.strictEqual(dc.cleanZoom(5), 2);
  assert.strictEqual(dc.cleanZoom(1.234), 1.23);
  assert.strictEqual(dc.stepZoom(1, 1), 1.1);
  assert.strictEqual(dc.stepZoom(1.1, 1), 1.2);   // pas d'erreur d'arrondi flottant
  assert.strictEqual(dc.stepZoom(0.5, -1), 0.5);
  assert.strictEqual(dc.stepZoom(2, 1), 2);
  assert.strictEqual(dc.stepZoom(1.7, 0), 1);
  assert.deepStrictEqual(dc.cleanPrefs(null), { mic: true, audio: true, screen: true, zoom: 1 });
  assert.deepStrictEqual(dc.cleanPrefs({ mic: false, audio: false, zoom: '1.5' }), { mic: false, audio: false, screen: true, zoom: 1.5 });
  assert.strictEqual(dc.cleanPrefs({ screen: false }).screen, false);
});

// Faux navigateur : une piste audio avec un « enabled » comme MediaStreamTrack, et getUserMedia qui en rend une.
function fakeBrowser() {
  class Track { constructor() { this._en = true; this.readyState = 'live'; } get enabled() { return this._en; } set enabled(v) { this._en = !!v; } }
  const tracks = [];
  const ctx = {
    MediaStreamTrack: Track,
    navigator: { mediaDevices: { getUserMedia: async () => { const t = new Track(); tracks.push(t); return { getAudioTracks: () => [t], getVideoTracks: () => [] }; } } }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const run = on => vm.runInContext(dc.micScript(on), ctx);
  return { ctx, tracks, run };
}

test('Discord : coupure du micro sans recharger, la sourdine propre de Discord est respectée', async () => {
  const b = fakeBrowser();
  b.run(true);                                            // surveillance posée, micro autorisé
  await b.ctx.navigator.mediaDevices.getUserMedia({ audio: true });
  const t = b.tracks[0];
  assert.strictEqual(t.enabled, true);
  b.run(false);                                           // interrupteur « Accès micro » coupé
  assert.strictEqual(t.enabled, false, 'piste en sourdine, sans rechargement');
  t.enabled = true;                                       // Discord essaie de rouvrir le micro : refusé tant que l'interrupteur est coupé
  assert.strictEqual(t.enabled, false);
  b.run(true);
  assert.strictEqual(t.enabled, true, 'rétabli : Discord voulait le micro ouvert');
  t.enabled = false;                                      // sourdine de Discord (bouton micro de Discord)
  b.run(false); b.run(true);
  assert.strictEqual(t.enabled, false, 'la sourdine de Discord n\'est pas écrasée');
  // une piste ouverte pendant que l'interrupteur est coupé démarre en sourdine
  b.run(false);
  await b.ctx.navigator.mediaDevices.getUserMedia({ audio: true });
  assert.strictEqual(b.tracks[1].enabled, false);
  b.run(true);
  assert.strictEqual(b.tracks[1].enabled, true);
});

test('Discord : le script ne casse rien si le navigateur n\'a pas de micro, et ne se pose qu\'une fois', () => {
  const ctx = { window: null, navigator: {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  assert.doesNotThrow(() => { vm.runInContext(dc.micScript(true), ctx); vm.runInContext(dc.micScript(false), ctx); });
  const b = fakeBrowser();
  b.run(true);
  const first = b.ctx.navigator.mediaDevices.getUserMedia;
  b.run(false); b.run(true);
  assert.strictEqual(b.ctx.navigator.mediaDevices.getUserMedia, first, 'getUserMedia n\'est enveloppé qu\'une fois');
});
