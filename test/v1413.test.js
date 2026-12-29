'use strict';
// 1.4.13 : avec deux PC, une synchro effaçait sur le téléphone les cartes venues de l'autre. Les collections s'additionnent désormais partout.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const cardbox = require('../src/core/cardbox');
const roucards = require('../src/core/roucards');
const P = new Function(require('../android/bundle').bundle() + '\nreturn OmniModules;')()('android/web/core');

const coll = titles => ({ v: 1, packs: titles.length, cards: Object.fromEntries(titles.map(t => [roucards.key(t), { title: t, launchers: [], cover: '', first: '', last: '', counts: { rare: 1 } }])) });
const list = c => Object.values(c.cards).map(x => x.title + '×' + Object.values(x.counts).reduce((a, b) => a + b, 0)).sort().join(', ');

// Un PC comme le programme le fait : la collection du téléphone d'abord, puis ses boosters pas encore envoyés.
function sync(state, pc) {
  const ask = fetch => JSON.parse(JSON.stringify(P.demand(state, '1.4.13', [], fetch)));
  for (const fetch of [true, false]) {
    const demand = ask(fetch);
    if (demand.cards) cardbox.merge(pc, demand.cards);
    cardbox.addBoosters(pc, demand.boosters);
    P.received(state, { cards: cardbox.clean(pc), ack: pc.phone || [] });
  }
}

test('téléphone, Windows, Linux : tout s\'additionne, rien n\'est effacé ni doublé', () => {
  const windows = coll(['Hades', 'Celeste']), linux = coll(['Terraria']);
  const state = P.repair(null);
  state.pending = [{ id: 'tel-000000000000000000000001', at: '2026-12-26T10:00:00.000Z', cards: [{ title: 'Balatro', rarity: 'holo', cover: '', launchers: [] }] }];
  const all = 'Balatro×1, Celeste×1, Hades×1, Terraria×1';
  sync(state, linux);
  assert.equal(list(state.cards), 'Balatro×1, Terraria×1');
  sync(state, windows);
  assert.equal(list(state.cards), all, 'les cartes venues de Linux restent sur le téléphone');
  assert.equal(list(windows), all);
  for (const pc of [linux, windows, linux]) sync(state, pc);
  assert.equal(list(linux), all);
  assert.equal(list(windows), all);
  assert.equal(list(state.cards), all, 'plusieurs synchros ne doublent rien');
  assert.equal(state.pending.length, 0);
});

test('le premier tour (lecture seule) n\'envoie ni cartes ni boosters ; le fichier exporté les contient', () => {
  const state = P.repair(null);
  state.cards = coll(['Hades']);
  assert.equal(JSON.parse(JSON.stringify(P.demand(state, '1.4.13', [], true))).cards, undefined);
  assert.equal(list(P.demand(state, '1.4.13', []).cards), 'Hades×1');
});

test('PC : la collection du téléphone est fusionnée, par le QR code comme par un fichier', () => {
  const main = read('src/main.js');
  // 2.0.1 (demandé) : la case « Cartes » du QR code ; l'ordre ne change pas, la collection d'abord, puis les boosters.
  assert.match(main, /const gained = choice\.cards \? await phoneCards\(demand\.cards\) : 0;[^\n]*\n\s+const r = choice\.cards \? await phoneApply\(demand\.boosters\) : \{ packs: 0 \};/);
  assert.match(main, /const gained = choice\.cards \? await phoneCards\(data\.cards\) : 0;/);
  assert.match(main, /const r = await cardStore\.merge\(cards\);/);
  assert.match(read('src/renderer/app.js'), /ev\.cards \? h\('span', null, 'Cartes ajoutées depuis le téléphone : ' \+ ev\.cards/);
});
