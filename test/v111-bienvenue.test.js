'use strict';
// 1.1.1 : sur une version de test (dernier chiffre ≠ 0), l'écran de bienvenue revient une fois après chaque mise à jour ; les versions publiques ne changent pas.
const test = require('node:test');
const assert = require('node:assert');
const ob = require('../src/core/onboarding');

test('version de test : dernier chiffre différent de 0', () => {
  for (const v of ['1.1.1', '1.2.1', '1.2.2', '1.0.9']) assert.strictEqual(ob.isTestVersion(v), true, v);
  for (const v of ['1.1.0', '1.2.0', '2.0.0', '', null, 'abc']) assert.strictEqual(ob.isTestVersion(v), false, String(v));
});

test('une version de test : l\'écran revient une fois, se termine, puis ne revient plus pour cette version', () => {
  // quelqu'un qui avait terminé l'écran de bienvenue avec la 1.0.0
  let s = ob.prepare({ v: ob.VERSION, startedIn: '1.0.0', startedFor: ob.VERSION, step: 0, mode: 'console', accounts: true }, '1.1.0');
  assert.strictEqual(ob.isPending(s, '1.1.0'), false, 'version publique : rien ne change');
  s = ob.prepare(s, '1.1.1');
  assert.strictEqual(ob.isPending(s, '1.1.1'), true, 'première fois avec la 1.1.1 : il revient');
  assert.strictEqual(s.mode, 'console', 'ses choix précédents sont gardés');
  s = ob.prepare(s, '1.1.1');
  assert.strictEqual(ob.isPending(s, '1.1.1'), true, 'redémarrage sans l\'avoir terminé : il reste');
  s = ob.apply(s, { done: true }, '1.1.1');
  assert.strictEqual(ob.isPending(s, '1.1.1'), false);
  s = ob.prepare(s, '1.1.1');
  assert.strictEqual(ob.isPending(s, '1.1.1'), false, 'terminé : ne revient pas à chaque démarrage de la même version');
  s = ob.prepare(s, '1.2.1');
  assert.strictEqual(ob.isPending(s, '1.2.1'), true, 'nouvelle version de test : il revient');
  s = ob.apply(s, { done: true }, '1.2.1');
  s = ob.prepare(s, '1.2.2');
  assert.strictEqual(ob.isPending(s, '1.2.2'), true, 'et encore pour la suivante');
});

test('les versions publiques gardent la règle de la 1.0 : jamais de retour une fois terminé, ni en passant de test à public', () => {
  let s = ob.prepare({}, '1.2.0');
  assert.strictEqual(ob.isPending(s, '1.2.0'), true, 'installation neuve');
  s = ob.apply(s, { done: true }, '1.2.0');
  for (const v of ['1.2.0', '1.3.0', '2.0.0']) { s = ob.prepare(s, v); assert.strictEqual(ob.isPending(s, v), false, v); }
  // test → public : pas de retour
  let t = ob.prepare({ v: 1, startedIn: '1.0.0', startedFor: 1 }, '1.1.1');
  t = ob.apply(t, { done: true }, '1.1.1');
  t = ob.prepare(t, '1.2.0');
  assert.strictEqual(ob.isPending(t, '1.2.0'), false);
});

test('testSeen est conservé et nettoyé (texte court seulement) ; « Revoir l\'écran de bienvenue » marche encore', () => {
  assert.strictEqual(ob.clean({ testSeen: 12 }).testSeen, '');
  assert.strictEqual(ob.clean({ testSeen: 'x'.repeat(50) }).testSeen.length, 20);
  let s = ob.prepare({ v: 1, startedIn: '1.0.0', startedFor: 1 }, '1.1.1');
  s = ob.apply(s, { done: true }, '1.1.1');
  s = ob.apply(s, { restart: true }, '1.1.1');
  assert.strictEqual(ob.isPending(s, '1.1.1'), true);
  assert.strictEqual(s.testSeen, '1.1.1');
});

test('1.2.0 (demandé) : exceptionnellement, l\'écran revient une fois pour tout le monde, puis plus avec les versions suivantes', () => {
  assert.strictEqual(ob.VERSION, 2);
  // quelqu'un de la 1.1.0 (ou d'une version de test) qui l'avait terminé
  let s = ob.prepare({ v: 1, startedIn: '1.0.0', startedFor: 1, step: 0, mode: 'console', accounts: true, testSeen: '1.1.10' }, '1.2.0');
  assert.strictEqual(ob.isPending(s, '1.2.0'), true);
  assert.deepStrictEqual([s.step, s.mode, s.accounts], [0, 'console', true], 'repart au début, ses choix sont gardés');
  s = ob.apply(s, { done: true }, '1.2.0');
  for (const v of ['1.2.0', '1.3.0', '2.0.0']) { s = ob.prepare(s, v); assert.strictEqual(ob.isPending(s, v), false, v); }
});
