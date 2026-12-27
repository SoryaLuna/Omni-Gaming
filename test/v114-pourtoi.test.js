'use strict';
// 1.1.4 (demandé) : « Pour toi » : menu principal, tri et images de la liste de souhaits, jeux offerts Epic + GOG, avis de 17 h.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Extras, parseFree, parseGogFree, msUntilParis, imageUrl } = require('../src/core/extras');
const { sortWish, priceValue } = require('../src/shared/wishsort');
const shops = require('../src/core/shops');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const NOW = Date.parse('2026-12-22T12:00:00Z');
const memory = data => ({ data: data || {}, async load() {}, async save() {} });
const epic = { data: { Catalog: { searchStore: { elements: [{
  id: 'c', title: 'Celeste', price: { totalPrice: { originalPrice: 1999 } }, catalogNs: { mappings: [{ pageSlug: 'celeste' }] },
  keyImages: [{ type: 'Thumbnail', url: 'https://cdn1.epicgames.com/t.jpg' }, { type: 'OfferImageWide', url: 'https://cdn1.epicgames.com/w.jpg' }],
  promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-21T16:00:00Z', endDate: '2026-12-28T16:00:00Z', discountSetting: { discountPercentage: 0 } }] }] }
}] } } } };
const gog = { products: [
  { id: '7', slug: 'un_jeu', title: 'Un jeu', price: { base: '9,99 €', final: '0,00 €' }, coverHorizontal: 'https://images.gog-statics.com/a.png' },
  { id: '8', slug: 'solde', title: 'En solde', price: { base: '9,99 €', final: '4,99 €' } },
  { id: '9', slug: 'gratuit', title: 'Toujours gratuit', price: { base: '0,00 €', final: '0,00 €' } }
] };

test('jeux offerts : Epic donne son image, GOG seulement les jeux payants passés à zéro', () => {
  const [c] = parseFree(epic, NOW);
  assert.deepStrictEqual([c.store, c.img], ['epic', 'https://cdn1.epicgames.com/w.jpg']);
  assert.deepStrictEqual(parseGogFree(gog).map(g => [g.id, g.store, g.slug, g.img]), [['gog:7', 'gog', 'un_jeu', 'https://images.gog-statics.com/a.png']]);
  assert.deepStrictEqual(parseGogFree(null), []);
  assert.strictEqual(imageUrl('https://evil.example/a.png'), '');
  assert.strictEqual(imageUrl('http://cdn1.epicgames.com/a.png'), '');
});

test('jeux offerts : les deux boutiques, une alerte chacune ; une boutique muette garde sa liste', async () => {
  const notes = [];
  let gogUp = true;
  const x = new Extras({
    file: memory(), now: () => NOW, notify: (t, n, k) => notes.push([t, n, k]),
    fetchImpl: async url => url.includes('catalog.gog.com') ? { ok: gogUp, json: async () => gog } : { ok: true, json: async () => epic }
  });
  await x.load();
  const r = await x.free(true, true);
  assert.deepStrictEqual(r.fresh.map(g => g.title), ['Celeste', 'Un jeu']);
  assert.deepStrictEqual(notes, [['Jeu offert sur Epic : {}', 'Celeste', 'free'], ['Jeu offert sur GOG : {}', 'Un jeu', 'free']]);
  gogUp = false;
  const again = await x.free(true, true);
  assert.deepStrictEqual(again.games.map(g => g.title), ['Celeste', 'Un jeu']);
  assert.deepStrictEqual(again.fresh, []);
});

test('17 h à Paris : hiver, été, et le lendemain une fois l\'heure passée', () => {
  assert.strictEqual(msUntilParis(Date.parse('2026-12-22T15:00:00Z'), 17, 2), (3600 + 120) * 1000);
  assert.strictEqual(msUntilParis(Date.parse('2026-07-22T14:00:00Z'), 17, 2), (3600 + 120) * 1000);
  assert.strictEqual(msUntilParis(Date.parse('2026-12-22T17:00:00Z'), 17, 2), (23 * 3600 + 120) * 1000);
  assert.strictEqual(msUntilParis(Date.parse('2026-12-22T16:02:00Z'), 17, 2), 86400000);
});

test('liste de souhaits : tri par réduction, prix ou nom', () => {
  const list = [{ name: 'Zelda', price: '59,99€', off: 0 }, { name: 'abc', price: '', off: 0 }, { name: 'Mario', price: '4,99€', off: 75 }, { name: 'Éden', price: '1 234,50 €', off: 10 }];
  assert.deepStrictEqual(sortWish(list, 'off').map(w => w.name), ['Mario', 'Éden', 'abc', 'Zelda']);
  assert.deepStrictEqual(sortWish(list, 'price').map(w => w.name), ['Mario', 'Zelda', 'Éden', 'abc']);
  assert.deepStrictEqual(sortWish(list, 'name').map(w => w.name), ['abc', 'Éden', 'Mario', 'Zelda']);
  assert.strictEqual(priceValue('1.234,50€'), 1234.5);
  assert.strictEqual(priceValue('$8.99'), 8.99);
  assert.strictEqual(priceValue(''), Infinity);
});

test('liste de souhaits : l\'image vient de Steam, y compris pour les jeux ajoutés avant', async () => {
  const x = new Extras({
    file: memory({ wish: [{ appid: '620', name: 'Portal 2', price: '', was: '', off: 0 }] }), now: () => NOW,
    fetchImpl: async url => ({ ok: true, json: async () => url.includes('filters=basic') ? { 620: { success: true, data: { name: 'Portal 2', header_image: 'https://shared.akamai.steamstatic.com/h.jpg' } } } : {} })
  });
  await x.load();
  await x.wishPrices(false);
  assert.strictEqual(x.wishlist()[0].img, 'https://shared.akamai.steamstatic.com/h.jpg');
});

test('Boutique : la page des jeux offerts d\'Epic, GOG et Amazon s\'ouvre dans la boutique elle-même', () => {
  for (const id of ['epic', 'gog', 'amazon']) for (const lang of ['fr', 'en']) assert.ok(shops.pageAllowed(id, shops.FREE_PAGES[id][lang]), id + ' ' + lang);
  assert.match(read('src/renderer/app.js'), /id: 'shop-free'/);
  // 1.4.4 (maquettes de la 2.0 validées) : au bureau, ces rubriques sont des onglets (Boutiques, Jeux, Social) ou un menu (Cartes).
  assert.match(read('src/renderer/app.js'), /\[\['free', 'Jeux offerts'\], \['wish', 'Souhaits'\]\]/);
  assert.match(read('src/renderer/app.js'), /\['cartes', 'Cartes', 'cards', 'view'\]/);
});

test('statistiques : plus de « null » écrit en bas de page', () => {
  assert.match(read('src/renderer/extras.js'), /\]\.filter\(Boolean\)\);\s*\}/);
});
