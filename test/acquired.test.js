'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { toDay, acquiredFrom } = require('../src/core/acquired');
const lib = require('../src/core/library');
const F = require('../src/shared/filter');

test('date d\'ajout : texte ISO, secondes, millisecondes ; refuse le futur, le passé lointain et le reste', () => {
  const now = Date.parse('2026-06-15T12:00:00Z');
  assert.strictEqual(toDay('2024-03-09T18:22:00.000Z', now), '2024-03-09');
  assert.strictEqual(toDay(1710000000, now), '2024-03-09');
  assert.strictEqual(toDay(1710000000000, now), '2024-03-09');
  assert.strictEqual(toDay('1710000000', now), '2024-03-09');
  assert.strictEqual(toDay('2030-01-01', now), '', 'futur refusé');
  assert.strictEqual(toDay('1970-01-02', now), '', 'avant 1995 refusé');
  assert.strictEqual(toDay('bientôt', now), '');
  assert.strictEqual(toDay(null, now), '');
  assert.strictEqual(toDay({}, now), '');
});

test('date d\'ajout : seuls les champs qui ont ce sens sont lus (jamais une date de création ou de mise à jour)', () => {
  assert.strictEqual(acquiredFrom({ grantDate: '2023-11-24T10:00:00Z' }), '2023-11-24');
  assert.strictEqual(acquiredFrom({ createdDate: '2023-11-24T10:00:00Z', lastModifiedDate: '2024-01-01T00:00:00Z' }), '');
  assert.strictEqual(acquiredFrom(null, { acquisitionDate: '2022-02-02T00:00:00Z' }), '2022-02-02');
  assert.strictEqual(acquiredFrom(), '');
});

test('fiche : « Ajouté le » vient du launcher (la plus ancienne), sinon rien ; la date de première vue par Omni n\'est plus utilisée', () => {
  const l = lib.emptyLibrary();
  const g = lib.upsert(l, { title: 'Hades', launcher: 'GOG', externalId: '1', acquiredAt: '2024-05-05' }, '2026-12-01T10:00:00Z').game;
  assert.strictEqual(F.acquiredOf(g), '2024-05-05');
  lib.upsert(l, { title: 'Hades', launcher: 'Steam', externalId: '2', acquiredAt: '2023-01-02' }, '2026-12-02T10:00:00Z');
  assert.strictEqual(F.acquiredOf(g), '2023-01-02', 'la plus ancienne des dates');
  const h = lib.upsert(l, { title: 'Sans date', launcher: 'Epic', externalId: '3' }, '2026-12-03T10:00:00Z').game;
  assert.strictEqual(F.acquiredOf(h), '');
  assert.ok(h.addedAt, 'Omni garde sa propre date de première vue (tri « ajout récent »)');
});
