'use strict';
// 2.0.1 : les cases sous le QR code (ce qui se synchronise avec le téléphone).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const choice = require('../src/core/phonechoice');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const P = new Function(require('../android/bundle').bundle() + '\nreturn OmniModules;')()('android/web/core');

const full = () => ({
  app: 'omni-gaming', kind: 'phone', v: 1, games: [{ id: 'g1', t: 'Un jeu' }], cats: [{ id: 'c1', name: 'Favoris', games: ['g1'] }],
  wheels: [{ name: 'Ce soir', items: ['A', 'B'] }], cards: { v: 1, packs: 2, cards: { x: {} } }, media: { custom: [{ name: 'Site', url: 'https://example.org' }], hidden: ['a'] },
  lectures: { reads: [] }, ack: ['b1']
});

test('2.0.1 synchro : tout est coché au départ, et le choix est gardé proprement', () => {
  assert.deepStrictEqual(choice.clean(null), { cards: true, games: true, wheels: true, cats: true, media: true, reading: true });
  assert.deepStrictEqual(choice.clean({ cards: false, autre: 1, media: 'non' }), { cards: false, games: true, wheels: true, cats: true, media: true, reading: true });
  assert.strictEqual(choice.canSkip('2.0.0'), false);
  assert.strictEqual(choice.canSkip('2.0.1'), true);
  assert.strictEqual(choice.canSkip('2.1.0'), true);
  assert.strictEqual(choice.canSkip(undefined), false);
});

test('2.0.1 synchro : une partie décochée ne part pas, et le téléphone garde la sienne', () => {
  assert.strictEqual(choice.trim(full(), {}).skip, undefined);
  const out = choice.trim(full(), { games: false, cats: false, wheels: false, media: false, cards: false, reading: false });
  assert.deepStrictEqual(out.skip.slice().sort(), ['cards', 'cats', 'games', 'media', 'reading', 'wheels']);
  assert.deepStrictEqual([out.games, out.cats, out.wheels, out.media, out.cards.cards, out.lectures], [[], [], [], { custom: [], hidden: [] }, {}, undefined]);
  assert.deepStrictEqual(out.ack, ['b1'], 'les boosters déjà reçus restent confirmés');
  const kept = P.keepSkipped(out, full());
  for (const key of ['games', 'cats', 'wheels', 'media']) assert.deepStrictEqual(kept[key], full()[key], key);
  const lib = P.library(kept);
  assert.strictEqual(lib.games.length, 1);
  assert.strictEqual(lib.cats.length, 1);
  assert.strictEqual(P.library(P.keepSkipped(out, null)).games.length, 0, 'premier échange sans la liste de jeux : rien, sans erreur');
});

test('2.0.1 synchro : les cases sont sous le QR code, et le PC applique le choix à la réception comme à l\'envoi', () => {
  const app = read('src/renderer/app.js'), main = read('src/main.js');
  assert.match(app, /id: 'phone-choice'/);
  for (const k of choice.KEYS) assert.ok(app.includes('[\'' + k + '\', '), k);
  assert.match(main, /choice\.cards \? await phoneCards/);
  assert.match(main, /choice\.wheels \? await mergeWheels/);
  assert.match(main, /choice\.reading \? lectureSync/);
  assert.match(main, /demand\.books && choice\.reading/);
  assert.match(read('src/core/service.js'), /s\.phoneSync = phonechoice\.clean/);
});
