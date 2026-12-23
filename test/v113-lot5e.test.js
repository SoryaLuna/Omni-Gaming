'use strict';
// 1.1.3, lot 5e : boutons de manette échangeables, raccourcis réglables, retour à la version précédente, choix rapide.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const PM = require('../src/shared/padmap');
const K = require('../src/shared/keys');
const safestart = require('../src/core/safestart');
const W = require('../src/shared/whattoplay');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const BASE = { 0: 'ok', 1: 'back', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 9: 'menu', 11: 'cursor', 16: 'menu', 17: 'touch', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

test('manette : échanger deux boutons ; flèches, Guide et pavé ne bougent pas ; réglage abîmé = boutons d\'origine', () => {
  const map = PM.assign({}, 'ok', 1);
  assert.equal(map.ok, 1);
  assert.equal(map.back, 0, 'échange');
  const t = PM.table(BASE, map);
  assert.equal(t[1], 'ok');
  assert.equal(t[0], 'back');
  assert.equal(t[12], 'up');
  assert.equal(t[16], 'menu');
  assert.equal(t[17], 'touch');
  assert.equal(PM.glyphFor(map, 'ok'), 'back', 'l\'icône montrée est celle du bouton réel');
  assert.equal(PM.assign(map, 'ok', 12).ok, 1, 'une flèche ne se donne pas');
  assert.deepEqual(PM.clean({ ok: 3, y: 3 }), PM.DEFAULTS);
  const moved = PM.assign({}, 'menu', 8);
  assert.equal(PM.table(BASE, moved)[9], undefined, 'l\'ancien bouton est libéré');
  assert.equal(PM.glyphFor(moved, 'menu'), '');
  assert.match(read('src/renderer/console.js'), /window\.OmniPadCapture/);
});

test('raccourcis : pas de lettre seule ni de combinaison système, jamais deux actions sur la même', () => {
  const ev = (key, o) => Object.assign({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, o);
  assert.equal(K.fromEvent(ev('s')), '');
  assert.equal(K.fromEvent(ev('s', { ctrlKey: true })), 'Ctrl+S');
  assert.equal(K.fromEvent(ev('F5')), 'F5');
  assert.equal(K.fromEvent(ev('c', { ctrlKey: true })), '');
  assert.equal(K.fromEvent(ev('F12')), '');
  assert.equal(K.fromEvent(ev('Control', { ctrlKey: true })), '');
  const map = K.assign({}, 'sync', 'Ctrl+F');
  assert.equal(map.sync, 'Ctrl+F');
  assert.equal(map.search, '');
  assert.equal(K.actionOf(map, 'Ctrl+F'), 'sync');
  assert.equal(K.clean(null).restart, 'Ctrl+R');
});

test('raccourcis : « Redémarrer » suit le réglage aussi dans le programme', () => {
  const src = /^function isCtrlR\(input\) \{[\s\S]*?^\}/m.exec(read('src/main.js'))[0];
  const withKeys = restart => new Function('service', src + '; return isCtrlR;')({ settings: { keys: { restart } } });
  const k = (key, o) => Object.assign({ type: 'keyDown', key, control: false, shift: false, alt: false, meta: false }, o);
  assert.equal(withKeys('F9')(k('F9')), true);
  assert.equal(withKeys('F9')(k('r', { control: true })), false);
  assert.equal(withKeys('')(k('r', { control: true })), false);
});

test('retour en arrière : proposé après deux démarrages ratés qui suivent une mise à jour, pas avant', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-boot-'));
  assert.equal(safestart.begin(dir, '1.1.2').offer, false);
  safestart.ok(dir);
  assert.equal(safestart.begin(dir, '1.1.3').offer, false, 'premier essai de la nouvelle version');
  assert.equal(safestart.begin(dir, '1.1.3').offer, false, 'un échec');
  const third = safestart.begin(dir, '1.1.3');
  assert.deepEqual([third.offer, third.previous], [true, '1.1.2']);
  safestart.ok(dir);
  assert.equal(safestart.begin(dir, '1.1.3').offer, false, 'un démarrage réussi remet le compteur à zéro');
  const fresh = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-boot-'));
  for (let i = 0; i < 4; i++) assert.equal(safestart.begin(fresh, '1.1.3').offer, false, 'première installation : rien à proposer');
});

test('À quoi jouer : le choix rapide s\'appuie sur les vraies questions', () => {
  const app = read('src/renderer/app.js');
  const block = app.slice(app.indexOf('function quickChoice()'), app.indexOf('function start()', app.indexOf('function quickChoice()')));
  const pairs = [...block.matchAll(/\['([a-z0-9]+)', '([a-z]+)', '[A-ZÉ0-9]/g)];
  assert.ok(pairs.length >= 10);
  for (const [, id, q] of pairs) assert.ok(W.optionsFor(q, [id]).length === 1, q + '/' + id);
});
