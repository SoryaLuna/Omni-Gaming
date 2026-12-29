'use strict';
// Omni Android 0.0.4 : rond du menu recentré, 8 boosters de test. (Le bouton « Menu » de la roue a été remplacé en 0.0.5.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const P = require('../android/web/core.js');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const NOW = new Date(2026, 11, 26, 15, 0, 0).getTime();
const games = Array.from({ length: 30 }, (_, i) => ({ id: 'g' + i, title: 'Jeu ' + i, launcher: 'steam', launchers: ['steam'], genres: [], cover: '', header: '' }));
const pick = n => Math.floor(n / 2);

test('Android 0.0.4 boosters de test : 8 à chaque nouvelle version de test, une seule fois', () => {
  const state = P.emptyCards(), prefs = {};
  state.booster = { stock: 0, nextAt: NOW + 3600000, day: '2026-12-26', opened: 8 };   // la journée est finie
  assert.equal(P.boosterStatus(state, NOW).canOpen, false);
  assert.equal(P.testBoosters(state, prefs, '0.0.4', NOW), true);
  const s = P.boosterStatus(state, NOW);
  assert.deepEqual([s.stock, s.opened, s.canOpen], [8, 0, true]);
  for (let i = 0; i < 8; i++) assert.equal(P.openBooster(state, games, NOW, pick).ok, true, 'booster ' + (i + 1));
  for (let i = 0; i < 2; i++) assert.equal(P.openBooster(state, games, NOW, pick).ok, true, 'booster d\'essai ' + (i + 1));   // 2.0.2
  assert.equal(P.openBooster(state, games, NOW, pick).ok, false, 'pas de onzième');
  assert.equal(P.testBoosters(state, prefs, '0.0.4', NOW), false, 'pas une deuxième fois pour la même version');
  assert.equal(P.boosterStatus(state, NOW).stock, 0);
  assert.equal(P.testBoosters(state, prefs, '0.0.5', NOW), true, 'nouvelle version de test');
});

test('Android 0.0.4 boosters de test : rien pour une version publique', () => {
  for (const version of ['1.0.0', '0.1.0', '2.3.0', '', 'x']) {
    const state = P.emptyCards(), prefs = {};
    assert.equal(P.testBoosters(state, prefs, version, NOW), false, version);
    assert.equal(state.booster, null);
  }
  assert.match(read('android/web/app.js'), /P\.testBoosters\(S\.cards, S\.prefs, VERSION/);
});

test('Android 0.0.4 : le rond du menu du bas n\'est plus décalé', () => {
  assert.ok(!/\.nicon \.arc \{[^}]*transform-origin/.test(read('android/web/app.css')), 'pas de centre de rotation ajouté à un arc déjà tourné');
});
