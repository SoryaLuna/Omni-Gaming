'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pickNext } = require('../src/shared/spatial');

// grille de 3 colonnes × 2 lignes (tuiles 100×100, espacées de 20) : indices 0 1 2 / 3 4 5
const grid = [];
for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) grid.push({ left: x * 120, top: y * 120, right: x * 120 + 100, bottom: y * 120 + 100 });

test('grille : les quatre directions', () => {
  assert.strictEqual(pickNext(grid, 0, 'right'), 1);
  assert.strictEqual(pickNext(grid, 1, 'right'), 2);
  assert.strictEqual(pickNext(grid, 2, 'right'), -1, 'bord droit : pas de voisin');
  assert.strictEqual(pickNext(grid, 4, 'left'), 3);
  assert.strictEqual(pickNext(grid, 0, 'left'), -1);
  assert.strictEqual(pickNext(grid, 1, 'down'), 4);
  assert.strictEqual(pickNext(grid, 4, 'up'), 1);
  assert.strictEqual(pickNext(grid, 3, 'down'), -1);
  assert.strictEqual(pickNext(grid, 0, 'up'), -1);
});

test('menu à gauche et grille à droite : on passe de l\'un à l\'autre sur la même ligne', () => {
  const rail = [0, 1, 2, 3].map(i => ({ left: 0, top: 100 + i * 70, right: 220, bottom: 160 + i * 70 }));
  const tiles = [0, 1, 2, 3].map(i => ({ left: 300 + (i % 2) * 120, top: 100 + Math.floor(i / 2) * 150, right: 400 + (i % 2) * 120, bottom: 230 + Math.floor(i / 2) * 150 }));
  const all = rail.concat(tiles);          // 0-3 : menu, 4-7 : tuiles
  assert.strictEqual(pickNext(all, 4, 'left'), 0, 'à gauche de la première tuile : le menu, au même niveau');
  assert.strictEqual(pickNext(all, 6, 'left'), 3, 'seconde ligne : l\'entrée du menu la plus proche en hauteur');
  assert.strictEqual(pickNext(all, 0, 'right'), 4);
  assert.strictEqual(pickNext(all, 1, 'down'), 2);
});

test('éléments de tailles différentes : on préfère celui qui est aligné', () => {
  // une rangée d\'onglets au-dessus de la grille : monter depuis la 3e colonne mène à l\'onglet situé au-dessus, pas au plus proche en distance brute
  const pills = [{ left: 0, top: 0, right: 80, bottom: 40 }, { left: 90, top: 0, right: 170, bottom: 40 }, { left: 180, top: 0, right: 260, bottom: 40 }];
  const tiles = [{ left: 0, top: 60, right: 100, bottom: 160 }, { left: 120, top: 60, right: 220, bottom: 160 }, { left: 240, top: 60, right: 340, bottom: 160 }];
  const all = pills.concat(tiles);
  assert.strictEqual(pickNext(all, 5, 'up'), 2);
  assert.strictEqual(pickNext(all, 3, 'up'), 0);
  assert.strictEqual(pickNext(all, 0, 'down'), 3);
});

test('cas limites', () => {
  assert.strictEqual(pickNext([], 0, 'up'), -1);
  assert.strictEqual(pickNext([{ left: 0, top: 0, right: 10, bottom: 10 }], 0, 'right'), -1);
  assert.strictEqual(pickNext(grid, -1, 'right'), 0, 'rien n\'est sélectionné : on commence par le premier');
  assert.strictEqual(pickNext(grid, 99, 'down'), 0);
});
