'use strict';
// 2.0.2 (demandé) : les versions de test donnent 2 boosters d'essai en plus, ouvrables après la limite du jour ;
// et un booster de la collection ramène à la page « Cartes », pas à « Pour toi ».
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const cardbox = require('../src/core/cardbox');

const H = cardbox.HOUR, NOON = new Date(2026, 11, 29, 12, 0).getTime();
const games = Array.from({ length: 30 }, (_, i) => ({ id: 'g' + i, title: 'Jeu ' + i, sources: [{ launcher: 'Steam', installed: true }] }));
const pick = n => Math.floor(Math.random() * n);

test('version de test : 8 boosters puis 2 boosters d\'essai, pas un de plus', async () => {
  const file = { data: cardbox.empty(), load: async () => {}, save: async () => {} };
  const store = cardbox.createStore(file);
  assert.ok(await store.testBoosters('2.0.2', NOON));
  for (let i = 0; i < 8; i++) assert.ok((await store.open(games, NOON + i, pick)).ok, 'booster ' + (i + 1));
  let st = await store.booster(NOON + 10);
  assert.deepStrictEqual({ stock: st.stock, opened: st.opened, canOpen: st.canOpen, bonus: st.bonus }, { stock: 0, opened: 8, canOpen: true, bonus: 2 });
  assert.ok((await store.open(games, NOON + 11, pick)).ok);
  assert.ok((await store.open(games, NOON + 12, pick)).ok);
  st = await store.booster(NOON + 13);
  assert.strictEqual(st.canOpen, false);
  assert.strictEqual(st.bonus, undefined);
  assert.strictEqual((await store.open(games, NOON + 14, pick)).reason, 'day');
});

test('version publique : aucun booster d\'essai', async () => {
  const file = { data: cardbox.empty(), load: async () => {}, save: async () => {} };
  const store = cardbox.createStore(file);
  assert.ok(!(await store.testBoosters('2.1.0', NOON)));
  const st = await store.booster(NOON + H);
  assert.strictEqual(st.bonus, undefined);
});

test('après un booster de la collection : la page « Cartes », au bureau comme en mode console', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/renderer/roue-host.js'), 'utf8');
  assert.match(src, /A\(\)\.showView\(pack \? 'cartes' : 'what'\)/);
});
