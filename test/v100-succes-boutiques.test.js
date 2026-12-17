'use strict';
// 1.0 : (1) les succès Steam ne sautent plus entre deux méthodes de lecture ; (2) Steam et les boutiques suivent la langue d'Omni Gaming.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const shops = require('../src/core/shops');

const KEY = 'ABCDEF0123456789ABCDEF0123456789';
const SID = '76561198000000001';

async function setup(settings, fetchImpl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v100-'));
  const logs = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => logs.push(m), emit: () => {}, fetchImpl,
    fileExists: async () => false
  });
  await svc.init();
  Object.assign(svc.settings, settings);
  lib.upsert(svc.library, { title: 'Jeu Un', launcher: 'Steam', externalId: '111', hours: 3 }, new Date().toISOString());
  return { svc, logs, id: svc.library.games[0].id };
}
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => '' } });
const xml = (done, total) => '<playerstats><achievements>' + Array.from({ length: total }, (_, i) => '<achievement closed="' + (i < done ? 1 : 0) + '"><name>Succès ' + i + '</name><description>d</description></achievement>').join('') + '</achievements></playerstats>';
const apiBody = (done, total) => ({ playerstats: { success: true, achievements: Array.from({ length: total }, (_, i) => ({ apiname: 'A' + i, achieved: i < done ? 1 : 0, unlocktime: i < done ? 1700000000 : 0, name: 'Succès ' + i, description: 'd' })) } });

test('_achKeep : une AUTRE méthode ne fait jamais baisser un nombre déjà lu ; la même méthode, si', async () => {
  const { svc, logs } = await setup({});
  const src = { externalId: '111', achievements: { unlocked: 18, total: 18, via: 'API' } };
  assert.strictEqual(svc._achKeep(src, { unlocked: 0, total: 18 }, 'page'), true, 'la page voit 0 sur 18 : on garde 18');
  assert.strictEqual(svc._achKeep(src, { unlocked: 0, total: 0 }, 'page'), true, 'la page ne voit « aucun succès » : on garde 18');
  assert.strictEqual(svc._achKeep(src, { unlocked: 5, total: 18 }, 'API'), false, 'même méthode : la correction est acceptée');
  assert.strictEqual(svc._achKeep(src, { unlocked: 18, total: 18 }, 'page'), false, 'autant : rien à protéger');
  assert.strictEqual(svc._achKeep(src, { unlocked: 20, total: 20 }, 'page'), false, 'plus : accepté');
  assert.strictEqual(svc._achKeep({ externalId: '1', achievements: { unlocked: 0, total: 10, via: 'API' } }, { unlocked: 0, total: 10 }, 'page'), false, 'rien à perdre');
  assert.strictEqual(svc._achKeep({ externalId: '1', achievements: { unlocked: 7, total: 10 } }, { unlocked: 0, total: 10 }, 'page'), false, 'lecture d\'avant la 1.0 (méthode inconnue) : acceptée une fois');
  assert.strictEqual(logs.filter(l => /on garde 18/.test(l)).length, 1, 'le journal le dit une seule fois par jeu et par méthode');
});

test('succès : la page de la communauté qui voit 0 sur 18 n\'efface plus les 18 sur 18 lus par la clé API', async () => {
  let mode = 'api';
  const { svc, id, logs } = await setup({ steamApiKey: KEY, steamId: SID }, async (url) => {
    if (/GetPlayerAchievements/.test(url)) return mode === 'api' ? json(200, apiBody(18, 18)) : json(403, { playerstats: { error: 'Profile is not public', success: false } });
    return { ok: true, status: 200, text: async () => xml(0, 18), headers: { get: () => '' } };
  });
  let r = await svc.loadAchievements(id, 0);
  assert.strictEqual(r.achievements.unlocked, 18);
  assert.strictEqual(svc.library.games[0].sources[0].achievements.via, 'clé API');
  // la clé disparaît (profil privé pour elle) : la page répond « 0 sur 18 »
  mode = 'page'; svc.settings.steamApiKey = '';
  r = await svc.loadAchievements(id, 0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(svc.library.games[0].sources[0].achievements.unlocked, 18, '18 sur 18 gardés');
  assert.ok(logs.some(l => /on garde 18/.test(l)), 'le journal dit pourquoi');
});

test('succès : la progression groupée qui voit moins ne fait pas baisser une lecture détaillée', async () => {
  const { svc } = await setup({});
  const src = svc.library.games[0].sources[0];
  src.achievements = svc._stampAchievements(src, { unlocked: 18, total: 18, list: [{ name: 'a', desc: '', done: true }] }, 'API');
  assert.strictEqual(svc._achKeep(src, { unlocked: 0, total: 18 }, 'progression'), true);
  assert.strictEqual(svc._achKeep(src, { unlocked: 18, total: 18 }, 'progression'), false);
  assert.strictEqual(src.achievements.list.length, 1, 'la liste détaillée n\'est pas touchée');
});

test('langue : les requêtes Steam suivent la langue d\'Omni Gaming', async () => {
  const urls = [];
  const { svc, id } = await setup({ steamApiKey: KEY, steamId: SID, lang: 'en-US' }, async (url, init) => {
    urls.push({ url: String(url), headers: (init && init.headers) || {} });
    return json(200, apiBody(1, 2));
  });
  assert.strictEqual(svc.steamLang(), 'english');
  await svc.loadAchievements(id, 0);
  const u = new URL(urls[0].url);
  assert.strictEqual(u.searchParams.get('l'), 'english');
  assert.strictEqual(svc.library.games[0].sources[0].achievements.lang, 'en', 'marque de langue : changer de langue fait relire la liste');
  svc.settings.lang = 'fr';
  assert.strictEqual(svc.steamLang(), 'french');
});

test('boutiques : adresses anglaises (en-US), françaises par défaut, recherche encodée, hôtes autorisés', () => {
  assert.strictEqual(shops.shopUrl('epic', 'x'), 'https://store.epicgames.com/fr/browse?q=x', 'sans langue : comme avant');
  assert.strictEqual(shops.shopUrl('epic', 'x', 'fr'), 'https://store.epicgames.com/fr/browse?q=x');
  assert.strictEqual(shops.shopUrl('epic', 'x', 'en'), 'https://store.epicgames.com/en-US/browse?q=x');
  assert.strictEqual(shops.shopUrl('gog', 'a&b', 'en'), 'https://www.gog.com/en/games?query=a%26b');
  assert.strictEqual(shops.shopUrl('steam', '', 'en'), 'https://store.steampowered.com/?l=english');
  assert.strictEqual(shops.shopUrl('steam', '', 'fr'), 'https://store.steampowered.com/?l=french', 'Steam retient la langue : on la redemande en français');
  assert.strictEqual(shops.shopUrl('steam', ''), 'https://store.steampowered.com/', 'sans langue : comme avant');
  assert.strictEqual(shops.shopUrl('ea', 'fifa', 'en'), 'https://www.ea.com/games', 'sans recherche : accueil anglais');
  assert.strictEqual(shops.shopUrl('instant', 'zelda', 'en'), 'https://www.instant-gaming.com/en/search/?q=zelda&igr=SoryaLuna', 'lien partenaire conservé');
  assert.strictEqual(shops.shopUrl('inconnue', '', 'en'), '');
  for (const s of shops.SHOPS) {
    for (const u of [s.home, s.search, s.en && s.en.home, s.en && s.en.search, s.fr && s.fr.home].filter(Boolean)) {
      assert.strictEqual(new URL(u).protocol, 'https:', u);
      assert.ok(shops.HOSTS.includes(new URL(u).hostname), 'hôte connu : ' + u);
    }
    if (s.launcher && s.id !== 'amazon') assert.ok(s.en, 'version anglaise pour ' + s.id);
  }
});
