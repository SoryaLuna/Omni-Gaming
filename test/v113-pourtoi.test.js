'use strict';
// 1.1.3 : « Pour toi » : statistiques, jeux offerts par Epic, liste de souhaits, notifications.
const test = require('node:test');
const assert = require('node:assert');
const { Extras, stats, parseFree, parsePrice, wishId } = require('../src/core/extras');

const NOW = Date.parse('2026-12-22T12:00:00Z');
const memory = () => ({ data: {}, async load() {}, async save() {} });
const offer = (start, end, pct) => [{ promotionalOffers: [{ startDate: start, endDate: end, discountSetting: { discountPercentage: pct } }] }];
const epic = elements => ({ data: { Catalog: { searchStore: { elements } } } });
const celeste = { id: 'c', title: 'Celeste', price: { totalPrice: { originalPrice: 1999 } }, catalogNs: { mappings: [{ pageSlug: 'celeste' }] }, promotions: { promotionalOffers: offer('2026-12-21T16:00:00Z', '2026-12-28T16:00:00Z', 0) } };

async function make(answers, notes) {
  const x = new Extras({
    file: memory(), now: () => NOW, notify: (t, n) => notes && notes.push(n),
    fetchImpl: async url => { const k = Object.keys(answers).find(a => url.includes(a)); return { ok: !!k, json: async () => answers[k](url) }; }
  });
  await x.load();
  return x;
}

test('statistiques : total par launcher, année en cours seulement, parties récentes', () => {
  const games = [{ title: 'A', sources: [{ launcher: 'Steam', hours: 10, localHours: 12 }, { launcher: 'GOG', hours: 3 }] }, { title: 'B', sources: [{ launcher: 'GOG' }] }];
  const s = stats(games, [{ at: '2025-05-01T10:00:00Z', title: 'A', minutes: 600 }, { at: '2026-12-01T10:00:00Z', title: 'A', minutes: 90 }], NOW);
  assert.strictEqual(s.total, 15);
  assert.strictEqual(s.played, 1);
  assert.deepStrictEqual(s.launchers, [{ launcher: 'Steam', hours: 12 }, { launcher: 'GOG', hours: 3 }]);
  assert.strictEqual(s.yearHours, 1.5);
  assert.strictEqual(s.months[11], 1.5);
  assert.strictEqual(s.yearGames, 1);
  assert.strictEqual(s.recent.length, 2);
});

test('jeux offerts : seuls les jeux payants à 0 % du prix, en cours ou à venir', () => {
  const soon = { id: 's', title: 'Inside', price: { totalPrice: { originalPrice: 999 } }, productSlug: 'inside/home', promotions: { upcomingPromotionalOffers: offer('2026-12-23T16:00:00Z', '2026-12-24T16:00:00Z', 0) } };
  const sale = { id: 'x', title: 'Soldé', price: { totalPrice: { originalPrice: 999 } }, promotions: { promotionalOffers: offer('2026-12-21T16:00:00Z', '2026-12-28T16:00:00Z', 50) } };
  const free = { id: 'f', title: 'Toujours gratuit', price: { totalPrice: { originalPrice: 0 } }, promotions: { promotionalOffers: offer('2026-12-21T16:00:00Z', '2026-12-28T16:00:00Z', 0) } };
  const list = parseFree(epic([soon, sale, free, celeste, { title: 'cassé' }]), NOW);
  assert.deepStrictEqual(list.map(g => [g.title, g.now, g.slug]), [['Celeste', true, 'celeste'], ['Inside', false, 'inside']]);
  assert.deepStrictEqual(parseFree(null, NOW), []);
});

test('jeux offerts : une seule alerte par jeu', async () => {
  const notes = [];
  const x = await make({ freeGamesPromotions: () => epic([celeste]) }, notes);
  await x.free(true, true);
  await x.free(true, true);
  assert.deepStrictEqual(notes, ['Celeste']);
  assert.strictEqual(x.notifs().unread, 1);
  await x.readNotifs(false);
  assert.strictEqual(x.notifs().unread, 0);
  await x.readNotifs(true);
  assert.strictEqual(x.notifs().list.length, 0);
});

test('liste de souhaits : numéro ou lien Steam, import, prix et soldes', async () => {
  assert.strictEqual(wishId('https://store.steampowered.com/app/620/Portal_2/'), '620');
  assert.strictEqual(wishId(' 620 '), '620');
  assert.strictEqual(wishId('portal'), '');
  assert.deepStrictEqual(parsePrice({ success: true, data: { price_overview: { final_formatted: '4,99€', initial_formatted: '9,99€', discount_percent: 50 } } }), { price: '4,99€', was: '9,99€', off: 50 });
  assert.strictEqual(parsePrice({ success: true, data: [] }), null);
  let off = 0;
  const notes = [];
  const x = await make({
    GetWishlist: () => ({ response: { items: [{ appid: 620 }, { appid: 400 }] } }),
    'filters=basic': url => { const id = /appids=(\d+)/.exec(url)[1]; return { [id]: { success: true, data: { name: 'Jeu ' + id } } }; },
    'filters=price_overview': () => ({ 620: { success: true, data: { price_overview: { final_formatted: '4€', discount_percent: off } } } })
  }, notes);
  assert.strictEqual((await x.wishImport('123')).ok, false);
  assert.ok((await x.wishImport('76561198000000000')).ok);
  assert.deepStrictEqual(x.wishlist().map(w => w.name), ['Jeu 620', 'Jeu 400']);
  off = 40;
  await x.wishPrices(true);
  await x.wishPrices(true);
  assert.deepStrictEqual(notes, ['Jeu 620']);
  await x.wishRemove('620');
  assert.strictEqual(x.wishlist().length, 1);
  assert.strictEqual((await x.wishAdd('rien')).ok, false);
});

test('une partie de moins d\'une minute n\'est pas gardée', async () => {
  const x = await make({});
  await x.addSession({ title: 'A', launcher: 'GOG', minutes: 0.5 });
  await x.addSession({ title: 'A', launcher: 'GOG', minutes: 12 });
  assert.strictEqual(x.data.sessions.length, 1);
});
