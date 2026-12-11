'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createGuard, SETTLE_MS, TAKEOVER_MS } = require('../src/shared/inputguard');

test('au départ : la manette fonctionne', () => {
  const g = createGuard();
  assert.strictEqual(g.suspended(1000), false);
  assert.strictEqual(g.canExit(), true);
});

test('un jeu en cours bloque la manette, puis 500 ms de sécurité après sa fermeture', () => {
  const g = createGuard();
  g.setRunning([{ id: 'a', title: 'Hades', state: 'running' }], 1000);
  assert.strictEqual(g.suspended(1001), true);
  assert.strictEqual(g.reason(1001), 'game');
  assert.strictEqual(g.canExit(), false);
  assert.strictEqual(g.gameTitle(), 'Hades');
  g.setRunning([], 5000);                                  // le jeu se ferme
  assert.strictEqual(g.suspended(5000), true, 'tout de suite après : encore ignorée');
  assert.strictEqual(g.reason(5200), 'settle');
  assert.strictEqual(g.suspended(5000 + SETTLE_MS - 1), true);
  assert.strictEqual(g.suspended(5000 + SETTLE_MS), false, 'puis la manette revient');
  assert.strictEqual(g.canExit(), true);
});

test('perte du focus : manette ignorée ; retour du focus : 500 ms de sécurité', () => {
  const g = createGuard();
  g.setFocus(false, 100);
  assert.strictEqual(g.suspended(101), true);
  assert.strictEqual(g.reason(101), 'focus');
  g.setFocus(true, 2000);
  assert.strictEqual(g.suspended(2100), true);
  assert.strictEqual(g.suspended(2500), false);
});

test('jeu fermé mais fenêtre toujours sans focus : reste ignorée, la sécurité ne démarre qu\'au vrai retour', () => {
  const g = createGuard();
  g.setRunning([{ id: 'a' }], 0);
  g.setFocus(false, 10);
  g.setRunning([], 100);                                   // jeu fermé, mais Omni n'a pas encore le focus
  assert.strictEqual(g.suspended(10000), true);
  g.setFocus(true, 10000);
  assert.strictEqual(g.suspended(10200), true);
  assert.strictEqual(g.suspended(10500), false);
});

test('deux jeux : tant que l\'un tourne, bloqué ; données invalides ignorées', () => {
  const g = createGuard();
  g.setRunning([{ id: 'a' }, { id: 'b' }], 0);
  g.setRunning([{ id: 'b' }], 50);
  assert.strictEqual(g.suspended(60), true);
  assert.strictEqual(g.count(), 1);
  g.setRunning(null, 100);
  assert.strictEqual(g.count(), 0);
  g.setRunning([null, {}, { id: '' }], 100);
  assert.strictEqual(g.count(), 0);
});

// ---- 0.30 : la manette ne reste pas morte quand Omni est resté devant ----

test('0.30 : jeu « en cours » mais Omni reste devant plus de quelques secondes : la manette revient (avec la sécurité de 500 ms)', () => {
  const g = createGuard();
  g.setFocus(true, 0);
  g.setRunning([{ id: 'a', title: 'Hades', state: 'running' }], 0);
  assert.strictEqual(g.suspended(200), true);
  assert.strictEqual(g.reason(200), 'game');
  assert.strictEqual(g.suspended(TAKEOVER_MS - 1), true);
  assert.strictEqual(g.suspended(TAKEOVER_MS + 1), true, 'sécurité après le déblocage');
  assert.strictEqual(g.suspended(TAKEOVER_MS + SETTLE_MS + 5), false);
  assert.strictEqual(g.canExit(), false, 'le jeu est toujours noté en cours : la sortie demande confirmation');
});

test('0.30 : pendant le démarrage d\'un jeu (starting) le blocage reste complet', () => {
  const g = createGuard();
  g.setRunning([{ id: 'a', state: 'starting' }], 0);
  assert.strictEqual(g.suspended(60000), true);
  assert.strictEqual(g.reason(60000), 'game');
});

test('0.30 : le compte à rebours repart si Omni perd puis retrouve le focus', () => {
  const g = createGuard();
  g.setRunning([{ id: 'a', state: 'running' }], 0);
  g.setFocus(false, 3000);
  g.setFocus(true, 9000);                                 // revient à 9 s : il faut encore attendre
  assert.strictEqual(g.suspended(9000 + TAKEOVER_MS - 1), true);
  assert.strictEqual(g.reason(9000 + TAKEOVER_MS - 1), 'game');
  assert.strictEqual(g.suspended(9000 + TAKEOVER_MS + 1), true);
  assert.strictEqual(g.suspended(9000 + TAKEOVER_MS + SETTLE_MS + 5), false);
});

test('0.30 : le délai compte depuis que le jeu est « en cours », pas depuis que la fenêtre est devant (restée devant depuis longtemps)', () => {
  const g = createGuard();
  g.setFocus(true, 0);
  g.suspended(100000);                                    // Omni est devant depuis 100 s, aucun jeu
  g.setRunning([{ id: 'a', state: 'starting' }], 100000);
  g.setRunning([{ id: 'a', state: 'running' }], 105000);  // le jeu vient d'être reconnu
  assert.strictEqual(g.suspended(105200), true, 'pas de reprise immédiate');
  assert.strictEqual(g.suspended(105000 + TAKEOVER_MS - 1), true);
  assert.strictEqual(g.reason(105000 + TAKEOVER_MS - 1), 'game');
  assert.strictEqual(g.suspended(105000 + TAKEOVER_MS + 1), true, 'sécurité');
  assert.strictEqual(g.suspended(105000 + TAKEOVER_MS + SETTLE_MS + 5), false);
});
