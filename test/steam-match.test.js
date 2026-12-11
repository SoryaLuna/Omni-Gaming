'use strict';
// Recherche d'une fiche Steam pour un jeu d'un autre launcher (FFXIV, The Division…), lien manuel, SteamDB.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const steam = require('../src/core/steam');
const { sameGameLoose, titleWords } = require('../src/core/normalize');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { emptyLibrary } = require('../src/core/library');

const search = (items) => async (url) => {
  assert.ok(/storesearch/.test(url));
  return { ok: true, status: 200, json: async () => ({ items }) };
};
const item = (id, name) => ({ type: 'app', id, name });

test('titres : mots comparés sans parenthèses, ™®, ni nom du créateur devant', () => {
  assert.deepStrictEqual(titleWords('Final Fantasy XIV (XIVLauncher)'), ['final', 'fantasy', 'xiv']);
  assert.deepStrictEqual(titleWords("Tom Clancy's The Division"), ['division']);
  assert.deepStrictEqual(titleWords('Sid Meier’s Civilization® VI'), ['civilization', 'vi']);
  assert.strictEqual(sameGameLoose('Final Fantasy XIV (XIVLauncher)', 'FINAL FANTASY XIV Online'), true);
  assert.strictEqual(sameGameLoose('The Division', "Tom Clancy's The Division"), true);
  assert.strictEqual(sameGameLoose('Elden Ring', 'ELDEN RING Deluxe Edition'), true);
  // jamais un autre jeu
  for (const [a, b] of [['Portal', 'Portal 2'], ['The Division', "Tom Clancy's The Division 2"], ['Hades', 'Hades II'], ['Doom', 'DOOM Eternal'], ['Cyberpunk 2077', 'Cyberpunk 2077: Phantom Liberty'], ['Portal', 'Portal: Revolution']]) {
    assert.strictEqual(sameGameLoose(a, b), false, a + ' / ' + b);
  }
});

test('recherche Steam : jeux connus, même nom, nom très proche ; ambigu ou autre jeu = rien', async () => {
  const none = async () => { throw new Error('pas de réseau attendu'); };
  assert.strictEqual((await steam.findStoreAppByTitle('Final Fantasy XIV (XIVLauncher)', { fetchImpl: none })).id, '39210');
  assert.strictEqual((await steam.findStoreAppByTitle('Final Fantasy XIV', { fetchImpl: none })).id, '39210');
  assert.strictEqual((await steam.findStoreAppByTitle('The Division', { fetchImpl: none })).id, '365590');
  assert.strictEqual((await steam.findStoreAppByTitle("Tom Clancy's The Division 2", { fetchImpl: none })).id, '2221490');
  // même nom
  let r = await steam.findStoreAppByTitle('Alien: Isolation', { fetchImpl: search([item(1, 'Alien: Isolation - Collection'), item(214490, 'Alien: Isolation')]) });
  assert.deepStrictEqual([r.status, r.id, !!r.loose], ['ok', '214490', false]);
  // nom très proche, un seul candidat
  r = await steam.findStoreAppByTitle('Elden Ring', { fetchImpl: search([item(1245620, 'ELDEN RING Deluxe Edition'), item(2778580, 'ELDEN RING NIGHTREIGN')]) });
  assert.deepStrictEqual([r.status, r.id, r.loose], ['ok', '1245620', true]);
  // deux fiches proches différentes : on ne devine pas
  r = await steam.findStoreAppByTitle('Anno 1800', { fetchImpl: search([item(1, 'Anno 1800 Complete Edition'), item(2, 'Anno 1800 Deluxe Edition')]) });
  assert.strictEqual(r.status, 'missing');
  // Portal ne devient pas Portal 2
  r = await steam.findStoreAppByTitle('Portal', { fetchImpl: search([item(620, 'Portal 2')]) });
  assert.strictEqual(r.status, 'missing');
  // les parenthèses ne sont pas envoyées à Steam
  let sent = '';
  await steam.findStoreAppByTitle('Mon Jeu (Epic)', { fetchImpl: async (u) => { sent = u; return { ok: true, status: 200, json: async () => ({ items: [] }) }; } });
  assert.ok(/term=Mon\+Jeu(&|$)/.test(sent), sent);
  // limite de débit : on le dit
  assert.strictEqual((await steam.findStoreAppByTitle('Zzz', { fetchImpl: async () => ({ ok: false, status: 429 }) })).status, 'ratelimited');
});

test('numéro Steam collé : nombre seul, lien SteamDB, lien Steam ; le reste est refusé', () => {
  assert.strictEqual(steam.parseSteamAppId('39210'), '39210');
  assert.strictEqual(steam.parseSteamAppId(' https://steamdb.info/app/39210/ '), '39210');
  assert.strictEqual(steam.parseSteamAppId('steamdb.info/app/365590/charts/'), '365590');
  assert.strictEqual(steam.parseSteamAppId('https://store.steampowered.com/app/365590/Tom_Clancys_The_Division/'), '365590');
  assert.strictEqual(steam.parseSteamAppId('https://evil.example/app/123/'), '');
  assert.strictEqual(steam.parseSteamAppId('javascript:alert(1)'), '');
  assert.strictEqual(steam.parseSteamAppId('abc'), '');
  assert.strictEqual(steam.parseSteamAppId(''), '');
});

async function makeService(fetchImpl) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-match-'));
  const external = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    dataDir: dir, now: () => '2026-12-04T10:00:00.000Z', fetchImpl,
    openExternal: async (u) => { external.push(u); }, env: {}, platform: 'win32', log: () => {}
  });
  await svc.init();
  return { svc, external };
}

const details = (appid) => async (url) => {
  assert.ok(/appdetails/.test(url) && url.includes('appids=' + appid), url);
  return { ok: true, status: 200, json: async () => ({ [appid]: { success: true, data: { genres: [{ description: 'RPG' }, { description: 'Action' }], categories: [{ description: 'Un joueur' }, { description: 'Compatibilité totale avec la manette' }], short_description: 'Un jeu.', developers: ['Square Enix'], publishers: ['Square Enix'], release_date: { date: '2013' }, header_image: 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + appid + '/header.jpg' } } }) };
};

test('lien manuel : un jeu hors Steam reçoit image, genres, modes (dont Manette) ; SteamDB s\'ouvre dans le navigateur', async () => {
  const { svc, external } = await makeService(details('39210'));
  await svc.addManual({ title: 'Final Fantasy XIV', launcher: 'Manuel', exe: 'C:\\Jeux\\ffxiv.exe' });
  const g = svc.library.games[0];
  assert.strictEqual((await svc.openSteamDb(g.id)).ok, false, 'pas de numéro connu pour l\'instant');
  assert.strictEqual((await svc.linkSteamApp(g.id, 'n’importe quoi')).ok, false);
  const r = await svc.linkSteamApp(g.id, 'https://steamdb.info/app/39210/');
  assert.strictEqual(r.ok, true, r.message);
  assert.strictEqual(g.meta.matchedSteamId, '39210');
  assert.ok(g.genres.includes('RPG') && g.genres.includes('Action'));
  assert.ok(g.categories.includes('Solo') && g.categories.includes('Manette'));
  assert.ok(/steamstatic\.com\/steam\/apps\/39210\/library_600x900\.jpg$/.test(g.cover), 'image Steam : ' + g.cover);
  assert.deepStrictEqual(g.sources.map(s => s.launcher), ['Manuel'], 'les sources ne sont pas touchées');
  assert.strictEqual((await svc.openSteamDb(g.id)).ok, true);
  assert.deepStrictEqual(external, ['https://steamdb.info/app/39210/']);
  // retrait du lien
  assert.strictEqual((await svc.linkSteamApp(g.id, '')).ok, true);
  assert.strictEqual(g.meta.matchedSteamId, undefined);
});

test('lien manuel : un jeu qui a déjà une image garde la sienne ; un jeu Steam ne peut pas être relié ailleurs ; fiche absente = message clair', async () => {
  const { svc } = await makeService(details('365590'));
  await svc.addManual({ title: 'The Division', launcher: 'Ubisoft', exe: 'C:\\x.exe' });
  const g = svc.library.games[0];
  require('../src/core/library').applyRaw(g, { cover: 'https://example.com/own.jpg' });   // image déjà connue (autre source)
  const before = g.cover;
  assert.strictEqual(before, 'https://example.com/own.jpg');
  assert.strictEqual((await svc.linkSteamApp(g.id, '365590')).ok, true);
  assert.strictEqual(g.cover, before, 'l\'image existante n\'est pas remplacée');
  const none = (await makeService(async () => ({ ok: true, status: 200, json: async () => ({ 1: { success: false } }) }))).svc;
  await none.addManual({ title: 'Truc', launcher: 'Manuel', exe: 'C:\\y.exe' });
  const t = await none.linkSteamApp(none.library.games[0].id, '1');
  assert.deepStrictEqual([t.ok, /pas de fiche publique/.test(t.message)], [false, true]);
  const lim = (await makeService(async () => ({ ok: false, status: 429 }))).svc;
  await lim.addManual({ title: 'Truc', launcher: 'Manuel', exe: 'C:\\y.exe' });
  assert.strictEqual((await lim.linkSteamApp(lim.library.games[0].id, '1')).ok, false);
});

test('récupération automatique : un jeu hors Steam déjà « vérifié sans résultat » est revérifié une fois avec la nouvelle recherche, les jeux trouvés ne sont pas refaits', async () => {
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    if (/storesearch/.test(url)) return { ok: true, status: 200, json: async () => ({ items: [] }) };
    return details('39210')(url);
  };
  const { svc } = await makeService(f);
  await svc.addManual({ title: 'Final Fantasy XIV (XIVLauncher)', launcher: 'Manuel', exe: 'C:\\a.exe' });
  await svc.addManual({ title: 'Jeu Perso Introuvable', launcher: 'Manuel', exe: 'C:\\b.exe' });
  const [ffxiv, perso] = svc.library.games;
  ffxiv.meta.titleChecked = true;   // ancien résultat : rien trouvé avec la recherche d'avant
  const r1 = await svc.enrichSteam();
  assert.strictEqual(ffxiv.meta.matchedSteamId, '39210', r1.message);
  assert.ok(ffxiv.genres.includes('RPG') && /39210\/library_600x900/.test(ffxiv.cover));
  assert.strictEqual(perso.meta.titleChecked, true);
  const n1 = calls.length;
  const r2 = await svc.enrichSteam();
  assert.strictEqual(r2.total, 0, 'plus rien à faire la fois suivante');
  assert.strictEqual(calls.length, n1);
});
