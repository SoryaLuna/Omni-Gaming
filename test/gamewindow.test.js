'use strict';
// 0.25 : Omni Gaming passe au second plan quand un jeu se lance, et revient à la fin de la partie.
const test = require('node:test');
const assert = require('node:assert');
const { createGameWindow } = require('../src/core/gamewindow');

function fakeWin() {
  const w = { calls: [], min: false, destroyed: false,
    isDestroyed() { return this.destroyed; }, isMinimized() { return this.min; },
    minimize() { this.min = true; this.calls.push('minimize'); }, restore() { this.min = false; this.calls.push('restore'); },
    show() { this.calls.push('show'); }, focus() { this.calls.push('focus'); this.focused = true; }, setAlwaysOnTop(v) { this.calls.push('top:' + v); },
    moveTop() { this.calls.push('moveTop'); }, focused: true, isFocused() { return this.focused; } };
  return w;
}
function fakeTimers() {
  const q = [];
  return { setTimeout: (fn, ms) => { const t = { fn, ms, off: false }; q.push(t); return t; }, clearTimeout: t => { if (t) t.off = true; }, fire() { for (const t of q.splice(0)) if (!t.off) t.fn(); }, q };
}

test('jeu reconnu : Omni se réduit tout de suite, puis revient devant à la fin de la partie', () => {
  const w = fakeWin(); const tm = fakeTimers(); const logs = [];
  const gw = createGameWindow({ getWin: () => w, log: m => logs.push(m), setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched();
  gw.onRunning([{ id: 'a', state: 'starting' }]);
  assert.strictEqual(w.min, false, 'tant que le jeu n\'est pas reconnu, rien ne bouge');
  gw.onRunning([{ id: 'a', state: 'running' }]);
  assert.strictEqual(w.min, true);
  assert.ok(w.calls.includes('top:false'));
  tm.fire();
  assert.strictEqual(w.calls.filter(c => c === 'minimize').length, 1, 'le délai ne réduit pas une seconde fois');
  gw.onRunning([]);
  assert.strictEqual(w.min, false);
  assert.deepStrictEqual(w.calls.slice(-6), ['restore', 'show', 'top:true', 'focus', 'moveTop', 'top:false'], 'retour « de force » : au-dessus un instant, puis retiré');
});

test('jeu non suivi : réduction après le délai, jamais de retour automatique', () => {
  const w = fakeWin(); const tm = fakeTimers();
  const gw = createGameWindow({ getWin: () => w, setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched();
  gw.onRunning([{ id: 'x', state: 'starting' }]);
  assert.strictEqual(w.min, false);
  tm.fire();
  assert.strictEqual(w.min, true);
  gw.onRunning([]);   // fin de la « période de grâce » : on ne sait pas si le jeu tourne encore
  assert.strictEqual(w.min, true, 'Omni ne revient pas devant un jeu dont on ne sait rien');
});

test('fenêtre réduite par l\'utilisateur : Omni ne la ramène pas', () => {
  const w = fakeWin(); w.min = true; const tm = fakeTimers();
  const gw = createGameWindow({ getWin: () => w, setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.onRunning([{ id: 'a', state: 'running' }]);
  gw.onRunning([]);
  assert.deepStrictEqual(w.calls, []);
  assert.strictEqual(w.min, true);
});

test('réglage désactivé : aucune action', () => {
  const w = fakeWin(); const tm = fakeTimers();
  const gw = createGameWindow({ getWin: () => w, enabled: () => false, setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched(); tm.fire();
  gw.onRunning([{ id: 'a', state: 'running' }]);
  gw.onRunning([]);
  assert.deepStrictEqual(w.calls, []);
});

test('fenêtre détruite ou erreur du système : aucune exception', () => {
  const w = fakeWin(); w.destroyed = true;
  const gw = createGameWindow({ getWin: () => w });
  assert.doesNotThrow(() => { gw.onRunning([{ id: 'a', state: 'running' }]); gw.onRunning([]); });
  const w2 = fakeWin(); w2.minimize = () => { throw new Error('refus'); };
  const gw2 = createGameWindow({ getWin: () => w2 });
  assert.doesNotThrow(() => gw2.onRunning([{ id: 'a', state: 'running' }]));
  assert.strictEqual(gw2.state().minimizedByUs, false);
});

test('deux parties : la seconde, détectée plus tard, ne fait pas revenir Omni entre les deux', () => {
  const w = fakeWin(); const tm = fakeTimers();
  const gw = createGameWindow({ getWin: () => w, setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.onRunning([{ id: 'a', state: 'running' }]);
  gw.onRunning([{ id: 'a', state: 'running' }, { id: 'b', state: 'running' }]);
  assert.strictEqual(w.calls.filter(c => c === 'minimize').length, 1);
  gw.onRunning([{ id: 'b', state: 'running' }]);
  assert.strictEqual(w.min, true, 'une partie reste en cours : Omni ne revient pas');
  gw.onRunning([]);
  assert.strictEqual(w.min, false);
});

// ---- 0.30 : le retour d'Omni ne dépend plus de qui a réduit la fenêtre, et il est vérifié ----

test('0.30 : fenêtre déjà réduite par Windows à l\'ouverture du jeu : Omni revient quand même à la fin', () => {
  const w = fakeWin(); const tm = fakeTimers();
  const gw = createGameWindow({ getWin: () => w, setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched();
  w.min = true;                                            // le jeu en plein écran a déjà fait réduire Omni
  gw.onRunning([{ id: 'a', state: 'running' }]);
  assert.strictEqual(gw.state().minimizedByUs, false);
  gw.onRunning([]);
  assert.strictEqual(w.min, false, 'Omni est ramené devant');
  assert.ok(w.calls.includes('focus'));
});

test('0.30 : une seule remontée par partie', () => {
  const w = fakeWin(); const tm = fakeTimers();
  const gw = createGameWindow({ getWin: () => w, setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched();
  gw.onRunning([{ id: 'a', state: 'running' }]);
  gw.onRunning([]);
  const n = w.calls.filter(c => c === 'focus').length;
  gw.onRunning([]);
  assert.strictEqual(w.calls.filter(c => c === 'focus').length, n, 'pas de seconde remontée');
});

test('0.30 : si Windows refuse le premier plan, Omni insiste une fois', () => {
  const w = fakeWin(); const tm = fakeTimers(); const logs = [];
  w.focus = function () { this.calls.push('focus'); };    // le système refuse : la fenêtre n'a pas le focus
  w.focused = false;
  const gw = createGameWindow({ getWin: () => w, log: m => logs.push(m), setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched();
  gw.onRunning([{ id: 'a', state: 'running' }]);
  gw.onRunning([]);
  const before = w.calls.filter(c => c === 'focus').length;
  tm.fire();                                               // le contrôle
  assert.ok(w.calls.filter(c => c === 'focus').length > before, 'nouvel essai');
  assert.ok(logs.some(m => /nouvel essai/.test(m)));
});

test('0.30 : le focus de la page est redonné après le retour', () => {
  const w = fakeWin(); let n = 0;
  const gw = createGameWindow({ getWin: () => w, afterFront: () => { n++; } });
  gw.launched();
  gw.onRunning([{ id: 'a', state: 'running' }]);
  gw.onRunning([]);
  assert.ok(n >= 1);
});

test('0.30 : jeu jamais reconnu (le suivi se vide sans « running ») : pas de retour, et la partie est oubliée', () => {
  const w = fakeWin(); const tm = fakeTimers();
  const gw = createGameWindow({ getWin: () => w, setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched();
  gw.onRunning([{ id: 'a', state: 'starting' }]);
  gw.onRunning([]);
  assert.strictEqual(gw.state().session, false);
  assert.ok(!w.calls.includes('focus'));
});

test('0.30 : jeu non suivi (ni programme ni dossier connus) : Omni ne se met pas au second plan, puisqu\'il ne saurait pas revenir', () => {
  const w = fakeWin(); const tm = fakeTimers(); const logs = [];
  const gw = createGameWindow({ getWin: () => w, log: m => logs.push(m), setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched({ tracked: false });
  tm.fire();
  assert.strictEqual(w.min, false);
  assert.deepStrictEqual(w.calls, []);
  assert.ok(logs.some(m => /n'est pas suivi/.test(m)));
  gw.launched({ tracked: true });
  tm.fire();
  assert.strictEqual(w.min, true, 'jeu suivi : comme avant');
});
