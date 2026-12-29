'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const C = require('../android/web/core');

const booster = id => ({ id, at: '2026-12-01T10:00:00.000Z', cards: [{ title: 'Alpha', rarity: 'commune', cover: '', launchers: [] }] });

test('2.0.1 : entre deux appareils Android, les boosters pas encore arrivés sur le PC passent, sans jamais compter deux fois', () => {
  const state = C.emptyCards();
  state.pending = [booster('tel-aaaaaaaaaaaa')];
  C.received(state, { cards: state.cards, pending: [booster('tel-bbbbbbbbbbbb'), booster('tel-aaaaaaaaaaaa'), { id: 'x' }] });
  assert.deepEqual(state.pending.map(b => b.id), ['tel-aaaaaaaaaaaa', 'tel-bbbbbbbbbbbb']);
  // le PC en a reçu un : il ne revient plus, même si l'autre appareil le propose encore
  C.received(state, { cards: state.cards, ack: ['tel-aaaaaaaaaaaa'] });
  C.received(state, { cards: state.cards, pending: [booster('tel-aaaaaaaaaaaa')] });
  assert.deepEqual(state.pending.map(b => b.id), ['tel-bbbbbbbbbbbb']);
  assert.ok(C.repair(state).acked.includes('tel-aaaaaaaaaaaa'), 'la liste des boosters confirmés est gardée');
});

test('2.0.1 : la liste de jeux ne part que si elle est plus récente, et sa date est gardée avec elle', () => {
  const lib = { app: 'omni-gaming', kind: 'phone', v: 1, at: '2026-12-20T00:00:00.000Z', games: [{ id: 'g1', t: 'Jeu' }], cats: [] };
  const state = C.emptyCards();
  const newer = C.hostPack({ library: lib, libAt: '2026-01-01T00:00:00.000Z', state, version: '2.0.1' });
  assert.equal(newer.host, 'android');
  assert.equal(newer.games.length, 1);
  assert.deepEqual(newer.skip, []);
  const older = C.hostPack({ library: lib, libAt: '2027-01-01T00:00:00.000Z', state, version: '2.0.1' });
  assert.deepEqual(older.games, []);
  const before = Object.assign({}, lib, { at: '2027-01-01T00:00:00.000Z' });
  const kept = C.keepSkipped(older, before);
  assert.equal(kept.games.length, 1);
  assert.equal(kept.at, '2027-01-01T00:00:00.000Z');
  assert.doesNotThrow(() => C.library(newer));
});

test('2.0.1 : les fichiers « Choix de mes PC » se réunissent, un par nom, le plus récent gagne', () => {
  const f = (name, at) => ({ name, at });
  assert.deepEqual(C.mergeChoices([f('A', '1'), f('B', '1')], [f('A', '2'), f('C', '1'), { at: '9' }]), [f('A', '2'), f('B', '1'), f('C', '1')]);
});

test('2.0.1 : l\'application Android peut montrer un QR code (porte locale, chiffrée)', () => {
  const root = path.join(__dirname, '..', 'android');
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  const host = read('java/io/github/soryaluna/omnigaming/Host.java');
  assert.match(host, /Sync\.localAddress\(socket\.getInetAddress\(\)\.getHostAddress\(\)\)/);
  assert.match(host, /Sync\.unseal\(key, body, Sync\.AAD_REQUEST\)/);
  assert.match(read('web/index.html'), /<script src="qrcode\.js"><\/script>/);
  assert.match(read('web/app.js'), /id: 'host-show'/);
});
