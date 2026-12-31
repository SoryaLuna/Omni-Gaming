'use strict';
// « Changer d'écran » sous Windows : le déplacement échouait et Omni parlait de Wayland (un système Linux).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const screens = require('../src/core/screens.js');

// Une fausse fenêtre Windows : agrandie, elle ne bouge pas ; « capricieuse », la première demande ne fait rien.
function fake({ max = false, lazy = 0 } = {}) {
  const w = { x: 0, max, asked: 0, calls: [] };
  w.isMaximized = () => w.max;
  w.unmaximize = () => { w.max = false; w.calls.push('unmaximize'); };
  w.maximize = () => { w.max = true; w.calls.push('maximize'); };
  w.setBounds = r => { w.asked++; if (!w.max && w.asked > lazy) w.x = r.x; };
  return w;
}
const run = w => screens.placeWindow(w, { x: 2000, y: 0, width: 800, height: 600 }, () => w.x === 2000, async () => {});

test('une fenêtre agrandie est désagrandie le temps du déplacement, puis ré-agrandie', async () => {
  const w = fake({ max: true });
  assert.strictEqual(await run(w), true);
  assert.deepStrictEqual(w.calls, ['unmaximize', 'maximize']);
});

test('deuxième essai quand la première demande tombe à côté', async () => {
  const w = fake({ lazy: 1 });
  assert.strictEqual(await run(w), true);
  assert.strictEqual(w.asked, 2);
  assert.deepStrictEqual(w.calls, []);
});

test('une fenêtre qui refuse : trois essais, puis on le dit', async () => {
  const w = fake({ lazy: 99 });
  assert.strictEqual(await run(w), false);
  assert.strictEqual(w.asked, 3);
});

test('le message ne parle de Wayland que sous Wayland', () => {
  const con = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/console.js'), 'utf8');
  assert.match(con, /wayland \? 'Sur ce système \(Wayland\)[^\n]+: 'Omni n\\'a pas réussi à passer sur l\\'autre écran\.'/);
});

test('main.js : si l\'essai rapide rate, un second essai avec les temps d\'attente d\'avant la 2.1.1', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src/main.js'), 'utf8');
  assert.match(main, /if \(slow\) \{ ask\(\); return wait\(ev, 2000\)\.then\(\(\) => pause\(120\)\); \}/);
  assert.match(main, /const ok = \(await attempt\(false\)\) \|\| \(await attempt\(true\)\);/);
});
