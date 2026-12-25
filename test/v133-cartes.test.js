'use strict';
// 1.3.3 : raretés du booster, collection de cartes, roue « Ma bibliothèque » et sauvegarde de la collection.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const rarity = require('../src/shared/rarity');
const booster = require('../src/renderer/roue/booster.js');
const cardbox = require('../src/core/cardbox');
const roucards = require('../src/core/roucards');
const biblio = require('../src/renderer/roue/bibliotheque.js');
const backup = require('../src/core/backup');
const zip = require('../src/core/zip');
const cards = require('../src/renderer/cartes.js');
const { JsonFile } = require('../src/core/store');

test('les chances demandées : 59,9 / 25 / 10 / 3,5 / 1 / 0,5 / 0,1 %', () => {
  assert.deepStrictEqual(rarity.LIST.map(r => r.weight), [599, 250, 100, 35, 10, 5, 1]);
  assert.strictEqual(rarity.LIST.reduce((s, r) => s + r.weight, 0), 1000);
  const count = {};
  for (let x = 0; x < 1000; x++) { const id = rarity.draw(() => x); count[id] = (count[id] || 0) + 1; }
  assert.deepStrictEqual(rarity.LIST.map(r => count[r.id]), [599, 250, 100, 35, 10, 5, 1]);
  assert.strictEqual(rarity.LIST[6].name, 'Omni');
});

test('booster de la Roue (1.3.4) : cartes « Commune » ou « Peu commune », la gagnante « Rare »', () => {
  for (let x = 0; x < 849; x++) assert.ok(['commune', 'peucommune'].includes(rarity.draw(n => { assert.strictEqual(n, 849); return x; }, null, rarity.WHEEL_MAX)));
  const deal = booster.dealRarities(1, rarity, () => 0);
  assert.strictEqual(deal.length, booster.SIZE);
  assert.deepStrictEqual(deal.slice(0, 9), Array(9).fill('commune'));
  assert.strictEqual(deal[9], 'rare');
  assert.deepStrictEqual(booster.dealRarities(3, rarity, n => n - 1).slice(-4), ['peucommune', 'rare', 'rare', 'rare']);
});

const NOON = new Date(2026, 11, 24, 12, 0, 0).getTime();
const first = () => 0;                 // hasard fixé : toujours le premier choix
const onePack = (lib, pick) => cardbox.openBooster(cardbox.empty(), lib, NOON, pick || first).data;

const games = () => [
  { id: 'a', title: 'Hades', cover: 'https://x/hades.jpg', sources: [{ launcher: 'Steam', installed: true }] },
  { id: 'b', title: 'HADES™', sources: [{ launcher: 'Epic' }] },
  { id: 'c', title: 'Portal 2', sources: [{ launcher: 'Steam' }] },
  { id: 'd', title: 'Blender', software: true, sources: [{ launcher: 'Steam' }] }
];

test('une case par jeu (deux launchers = une case), les logiciels ne comptent pas', () => {
  const list = cardbox.libraryList(games());
  assert.deepStrictEqual(list, [{ name: 'Hades', installed: true }, { name: 'Portal 2', installed: false }]);
  const v = cardbox.view(cardbox.empty(), games());
  assert.strictEqual(v.slots.length, 2);
  assert.deepStrictEqual(v.slots[0].launchers, ['Steam', 'Epic']);
  assert.strictEqual(v.slots[0].owned, false);
});

test('les 10 cartes d\'un booster sont rangées, avec au moins une « Holo », la plus rare en dernier', () => {
  const r = cardbox.openBooster(cardbox.empty(), games(), NOON, first);
  assert.ok(r.ok);
  assert.strictEqual(r.cards.length, 10);
  assert.deepStrictEqual(r.cards[9], { name: 'Hades', rarity: 'holo', isNew: false });
  assert.deepStrictEqual(r.cards.filter(c => c.isNew).map(c => c.name), ['Hades', 'Portal 2']);
  assert.strictEqual(r.data.packs, 1);
  const v = cardbox.view(r.data, games());
  const hades = v.slots.find(s => s.title === 'Hades');
  assert.strictEqual(hades.best, 'holo');
  assert.strictEqual(hades.total, 9);
  assert.strictEqual(v.slots.find(s => s.title === 'Portal 2').total, 1);
});

test('avec au moins 10 jeux, un booster n\'a pas deux fois le même ; la plus rare est la dernière', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: 'g' + i, title: 'Jeu ' + i, sources: [{ launcher: 'Steam' }] }));
  let n = 0;
  const r = cardbox.openBooster(cardbox.empty(), many, NOON, max => (max === 1000 ? [0, 999, 700, 0, 0, 0, 0, 0, 0, 0][n++] : 0));
  assert.strictEqual(new Set(r.cards.map(c => c.name)).size, 10);
  assert.strictEqual(r.cards[9].rarity, 'omni');
  assert.strictEqual(r.cards.filter(c => c.rarity === 'omni').length, 1);
});

test('un booster par heure : un seul au début, puis un de plus à chaque heure, 8 en réserve au plus', () => {
  const H = cardbox.HOUR;
  const data = cardbox.empty();
  assert.deepStrictEqual(cardbox.boosterStatus(cardbox.boosterState(data.booster, NOON), NOON), { stock: 1, opened: 0, max: 8, canOpen: true, nextAt: NOON + H });
  const one = cardbox.openBooster(data, games(), NOON, first);
  assert.deepStrictEqual(one.status, { stock: 0, opened: 1, max: 8, canOpen: false, nextAt: NOON + H });
  const no = cardbox.openBooster(data, games(), NOON + H - 1, first);
  assert.strictEqual(no.ok, false);
  assert.strictEqual(no.reason, 'stock');
  assert.strictEqual(cardbox.boosterState(data.booster, NOON + H).stock, 1);
  assert.strictEqual(cardbox.boosterState(data.booster, NOON + 3 * H + 10).stock, 3);
  const full = cardbox.boosterState(data.booster, NOON + 40 * H);
  assert.strictEqual(full.stock, 8);
  assert.strictEqual(cardbox.boosterStatus(full, NOON + 40 * H).nextAt, 0, 'réserve pleine : pas de décompte');
});

test('8 boosters ouverts par jour au plus ; le compteur repart le lendemain', () => {
  const data = cardbox.empty();
  data.booster = { stock: 8, nextAt: NOON, day: '2026-12-24', opened: 0 };
  for (let i = 0; i < 8; i++) assert.ok(cardbox.openBooster(data, games(), NOON + i, first).ok, 'booster ' + i);
  assert.strictEqual(data.booster.stock, 0);
  assert.strictEqual(data.booster.nextAt, NOON + cardbox.HOUR, 'réserve pleine puis entamée : l\'heure repart');
  const later = NOON + 5 * cardbox.HOUR;
  const no = cardbox.openBooster(data, games(), later, first);
  assert.strictEqual(no.reason, 'day');
  assert.strictEqual(no.status.stock, 5, 'la réserve continue de se remplir');
  assert.strictEqual(data.packs, 8);
  const tomorrow = new Date(2026, 11, 25, 9, 0, 0).getTime();
  const yes = cardbox.openBooster(data, games(), tomorrow, first);
  assert.ok(yes.ok);
  assert.strictEqual(yes.status.opened, 1);
});

test('horloge reculée : jamais plus d\'une heure d\'attente ; bibliothèque vide : rien n\'est compté', () => {
  const data = cardbox.empty();
  data.booster = { stock: 0, nextAt: NOON + 500 * cardbox.HOUR, day: '2027-01-10', opened: 3 };
  const st = cardbox.boosterState(data.booster, NOON);
  assert.strictEqual(st.nextAt, NOON + cardbox.HOUR);
  assert.strictEqual(st.opened, 0);
  const fresh = cardbox.empty();
  const r = cardbox.openBooster(fresh, [], NOON, first);
  assert.strictEqual(r.reason, 'empty');
  assert.strictEqual(fresh.booster, undefined);
  assert.strictEqual(fresh.packs, 0);
});

test('importer une sauvegarde ne touche pas à la réserve de boosters de cet ordinateur', () => {
  const here = cardbox.empty();
  here.booster = { stock: 2, nextAt: NOON, day: '2026-12-24', opened: 4 };
  const other = onePack(games());
  cardbox.merge(here, other);
  assert.deepStrictEqual(here.booster, { stock: 2, nextAt: NOON, day: '2026-12-24', opened: 4 });
});

test('un jeu retiré de la bibliothèque garde sa carte', () => {
  const v = cardbox.view(onePack(games()), games().filter(g => g.id !== 'c'));
  const gone = v.slots.find(s => s.title === 'Portal 2');
  assert.ok(gone && gone.owned && !gone.inLibrary);
  assert.deepStrictEqual(gone.launchers, ['Steam']);
});

test('la collection est gardée sur le disque', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-cartes-'));
  const file = path.join(dir, 'collection-cartes.json');
  const store = cardbox.createStore(new JsonFile(file, cardbox.empty));
  assert.strictEqual((await store.booster(NOON)).stock, 1);
  assert.strictEqual((await cardbox.createStore(new JsonFile(file, cardbox.empty)).booster(NOON + cardbox.HOUR)).stock, 2, 'l\'heure court depuis la première visite');
  await store.open(games(), NOON + 1, first);
  const again = cardbox.createStore(new JsonFile(file, cardbox.empty));
  assert.strictEqual(cardbox.view(await again.data(), games()).slots[0].best, 'holo');
  assert.strictEqual((await again.booster(NOON + 2)).opened, 1);
});

test('sauvegarde : la collection est exportée, et l\'importer deux fois ne double rien', () => {
  const data = onePack(games());
  const buf = backup.buildZip({ library: { games: [] }, settings: {}, authFiles: [], cards: data, parts: ['cards'] });
  const opened = backup.inspect(buf);
  assert.deepStrictEqual(opened.available.map(a => [a.id, a.count]), [['cards', 2]]);
  const incoming = JSON.parse(zip.readZip(buf).find(e => e.name === 'parts/cards.json').data.toString('utf8'));
  const here = cardbox.empty();
  assert.strictEqual(cardbox.merge(here, incoming).games, 2);
  assert.strictEqual(cardbox.merge(here, incoming).games, 0);
  assert.strictEqual(cardbox.view(here, games()).slots[0].total, 9);
});

test('import : des cartes bizarres sont relues et nettoyées', () => {
  const out = cardbox.clean({ packs: -4, cards: {
    __x: { title: 'constructor', counts: { rare: 2, faux: 9 }, cover: 'javascript:alert(1)', first: 'hier', launchers: ['Steam', 5] },
    y: { title: '', counts: { rare: 1 } }, z: { title: 'Sans carte', counts: {} }
  } });
  assert.deepStrictEqual(Object.keys(out.cards), ['constructor']);
  assert.deepStrictEqual(out.cards.constructor, { title: 'constructor', counts: { rare: 2 }, cover: '', first: '', last: '', launchers: ['Steam'] });
  assert.strictEqual(out.packs, 0);
  const merged = cardbox.merge(cardbox.empty(), out);
  assert.strictEqual(merged.games, 1);
  assert.strictEqual(cardbox.view(merged.data, []).slots.length, 1);
});

test('la page de la collection : filtres et tris', () => {
  const slot = (title, owned, best, total, launcher, last) => ({ title, owned, best, total, launchers: [launcher], last });
  const slots = () => [slot('C', true, 'rare', 1, 'Epic', '2026-01-02'), slot('A', false, '', 0, 'Steam', ''), slot('B', true, 'omni', 3, 'GOG', '2026-03-01')];
  const names = (f, s) => cards.select(slots(), f, s, rarity.index).map(x => x.title).join('');
  assert.strictEqual(names('all', 'name'), 'ABC');
  assert.strictEqual(names('got', 'name'), 'BC');
  assert.strictEqual(names('miss', 'name'), 'A');
  assert.strictEqual(names('all', 'rarity'), 'BCA');
  assert.strictEqual(names('all', 'copies'), 'BCA');
  assert.strictEqual(names('all', 'date'), 'BCA');
  assert.strictEqual(names('all', 'launcher'), 'CBA');
});

// ----- la roue « Ma bibliothèque » -----
const state = extra => Object.assign({ removed: {}, added: [], kept: {}, installedOnly: false }, extra);
const lib = [{ name: 'Hades', installed: true }, { name: 'Portal 2', installed: false }];

test('la roue reconnaît les noms comme Omni', () => {
  for (const n of ['Final Fantasy XIV', 'Pokémon™ & Co', 'Halo: Reach', '  THE  Witcher III ', 'Control (2019)', 'Ōkami HD']) assert.strictEqual(biblio.key(n), roucards.key(n), n);
});

test('elle se remplit sans doublon et suit la bibliothèque', () => {
  const first = biblio.sync([], lib.concat({ name: 'HADES', installed: false }), state());
  assert.deepStrictEqual(first.lines, ['Hades', 'Portal 2']);
  const more = biblio.sync(['Hades (40%) [rogue]', 'Portal 2', 'Pizza', 'hades'], lib.concat({ name: 'Celeste' }), state(first));
  assert.deepStrictEqual(more.lines, ['Hades (40%) [rogue]', 'Portal 2', 'Pizza', 'Celeste']);
  const less = biblio.sync(more.lines, [lib[0]], state(more));
  assert.deepStrictEqual(less.lines, ['Hades (40%) [rogue]', 'Pizza']);
});

test('un jeu retiré à la main ne revient pas ; remis à la main, il est de nouveau suivi', () => {
  const s = state({ removed: { hades: 'Hades' }, added: ['portal 2'] });
  const r = biblio.sync(['Portal 2'], lib, s);
  assert.deepStrictEqual(r.lines, ['Portal 2']);
  assert.deepStrictEqual(r.removed, { hades: 'Hades' });
  const back = biblio.sync(['Portal 2', 'Hades'], lib, state(r));
  assert.deepStrictEqual(back.removed, {});
});

test('« Installés seulement » : les autres sont mis de côté et reviennent avec leur poids', () => {
  const on = biblio.sync(['Hades', 'Portal 2 (60%)'], lib, state({ installedOnly: true, added: ['hades', 'portal 2'] }));
  assert.deepStrictEqual(on.lines, ['Hades']);
  const off = biblio.sync(on.lines, lib, state(on));
  assert.deepStrictEqual(off.lines, ['Hades', 'Portal 2 (60%)']);
});

test('un nom avec crochets ou une année entre parenthèses n\'est pas pris pour une étiquette ou un poids', () => {
  assert.strictEqual(biblio.safeName('Control (2019)'), 'Control 2019');
  assert.strictEqual(biblio.safeName('=== Jeu [Demo]'), 'Jeu Demo');
  const r = biblio.sync([], [{ name: 'Control (2019)' }], state());
  assert.deepStrictEqual(biblio.sync(r.lines, [{ name: 'Control (2019)' }], state(r)).lines, ['Control 2019']);
});

test('la roue et Omni connaissent les nouvelles demandes', () => {
  const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.ok(!read('src/preload.js').includes('roueCollect') && !read('src/renderer/roue/booster.js').includes("ask('collect'"), 'la Roue ne remplit plus la collection');
  for (const name of ['boosterOpen', 'roueLibrary', 'cardsView']) {
    assert.ok(read('src/preload.js').includes("'" + name + "'"), name);
    assert.ok(read('src/main.js').includes("on('" + name + "'"), name);
  }
  const served = read('src/core/roue.js');
  for (const file of ['shared/rarity.js', 'renderer/roue/bibliotheque.js', 'renderer/roue/cartes.css']) assert.ok(served.includes("'" + file + "'"), file);
  const page = read('src/renderer/roue/roue.html');
  assert.ok(page.includes('src="../../shared/rarity.js"') && page.includes('src="bibliotheque.js"') && page.includes('href="cartes.css"'));
});

test('le classeur : 9 pochettes par page, une ou deux pages, jamais au-delà de la fin', () => {
  assert.strictEqual(cards.PER_PAGE, 9);
  assert.deepStrictEqual(cards.spreadOf(22, 0, 1), { total: 3, first: 0, last: 0, end: 2 });
  assert.deepStrictEqual(cards.spreadOf(22, 1, 2), { total: 3, first: 0, last: 1, end: 2 });   // à deux pages, on part de la gauche
  assert.deepStrictEqual(cards.spreadOf(22, Infinity, 2), { total: 3, first: 2, last: 2, end: 2 });
  assert.deepStrictEqual(cards.spreadOf(22, -5, 1), { total: 3, first: 0, last: 0, end: 2 });
  assert.deepStrictEqual(cards.spreadOf(0, 3, 2), { total: 1, first: 0, last: 0, end: 0 });
  assert.strictEqual(cards.twoPages(1180, 880), true);    // bureau large
  assert.strictEqual(cards.twoPages(867, 1080), false);   // mode console : une page, cartes plus grandes
  assert.strictEqual(cards.twoPages(942, 700), true);
});

test('sous le bouton « Ouvrir un booster » : réserve, compteur du jour et attente', () => {
  const t = (s, p) => s.replace(/\{(\w)\}/g, (_, k) => p[k]);
  assert.strictEqual(cards.boosterText({ stock: 2, opened: 3, max: 8, nextAt: NOON + 41 * 60000 }, NOON, t), 'Boosters en réserve : 2 · Ouverts aujourd\'hui : 3 sur 8 · Prochain booster dans 41 min.');
  assert.strictEqual(cards.boosterText({ stock: 8, opened: 0, max: 8, nextAt: 0 }, NOON, t), 'Boosters en réserve : 8 · Ouverts aujourd\'hui : 0 sur 8');
  assert.ok(cards.boosterText({ stock: 4, opened: 8, max: 8, nextAt: NOON + 1 }, NOON, t).endsWith('Reviens demain : la limite du jour est atteinte.'));
});

test('une carte jamais tirée ne montre rien : ni nom, ni image, ni rareté', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'renderer', 'cartes.js'), 'utf8');
  const pocket = src.slice(src.indexOf('function pocket('), src.indexOf('async function tab('));
  const empty = pocket.split('\n').find(l => l.includes('!slot.owned'));
  assert.ok(empty.includes("'Pochette vide'"));
  assert.ok(!/title|picture|launchers|onclick/.test(empty), 'la pochette vide ne reçoit ni nom, ni image, ni clic');
  assert.ok(src.includes('R().LIST.filter(r => slot.counts[r.id])'), 'en grand : seulement les raretés déjà tirées');
});
