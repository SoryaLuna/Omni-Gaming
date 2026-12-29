// 2.0.1 (demandé) : « Bienvenue sur Omni X.Y » revient à chaque nouvelle version, avec ses nouveautés.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../src/core/onboarding');
const N = require('../src/core/nouveautes');

const done = v => O.apply(O.prepare(null, v), { done: true }, v);

test('le titre annonce la version publique ; un essai annonce celle qu\'il prépare', () => {
  assert.equal(O.welcomeLabel('2.0.0'), '2.0');
  assert.equal(O.welcomeLabel('2.0.1'), '2.1');
  assert.equal(O.welcomeLabel('2.1.0'), '2.1');
  assert.equal(O.welcomeLabel('2.2.0'), '2.2');
});

test('après une mise à jour publique : une fois par version, pas davantage', () => {
  let o = O.prepare(done('2.0.0'), '2.1.0');
  assert.ok(O.isWelcomePending(o, '2.1.0'));
  o = O.apply(o, { welcome: true }, '2.1.0');
  assert.ok(!O.isWelcomePending(o, '2.1.0'));
  o = O.prepare(o, '2.2.0');
  assert.ok(O.isWelcomePending(o, '2.2.0'), 'de nouveau à la version suivante');
});

test('première installation : l\'écran complet, puis plus rien', () => {
  const o = done('2.1.0');
  assert.ok(!O.isPending(o, '2.1.0'));
  assert.ok(!O.isWelcomePending(o, '2.1.0'));
});

test('un essai : l\'écran complet, puis l\'écran des nouveautés, et de nouveau à l\'essai suivant', () => {
  let o = O.prepare(done('2.0.0'), '2.0.1');
  assert.ok(O.isPending(o, '2.0.1'));
  assert.ok(!O.isWelcomePending(o, '2.0.1'), 'pas les deux à la fois');
  o = O.apply(o, { done: true }, '2.0.1');
  assert.ok(O.isWelcomePending(o, '2.0.1'));
  o = O.apply(o, { welcome: true }, '2.0.1');
  assert.ok(!O.isWelcomePending(o, '2.0.1'));
  o = O.prepare(o, '2.0.2');
  o = O.apply(o, { done: true }, '2.0.2');
  assert.ok(O.isWelcomePending(o, '2.0.2'));
});

test('les lignes existent pour la version en préparation, et chaque système ne voit que les siennes', () => {
  const items = N.welcomeNews(O.welcomeLabel('2.0.1'), 'win32');
  assert.ok(items.length >= 4 && items.length <= 8);
  for (const i of items) assert.ok(i.icon && i.title && i.title.length < 50 && i.text && i.text.length < 140, i.title);
  assert.ok(!N.welcomeNews('2.0', 'win32').some(i => i.title === 'Sous Linux'));
  assert.ok(N.welcomeNews('2.0', 'linux').some(i => i.title === 'Sous Linux'));
  assert.deepEqual(N.welcomeNews('9.9', 'win32'), [], 'rien à annoncer : pas d\'écran');
});
