'use strict';
// Format réel d'une base Playnite complète (≈ 84 champs, « Name » en dernier, objets imbriqués).
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { emptyLibrary } = require('../src/core/library');
const lib = require('../src/core/library');
const csv = require('../src/core/csv');
const steam = require('../src/core/steam');
const { canonicalGenres, featuresToCategories } = require('../src/core/genres');

function playniteGame(over) {
  const g = {};
  for (let i = 0; i < 70; i++) g['Champ' + i] = i % 3 === 0 ? { Id: 'x', Nom: 'y' } : null;
  Object.assign(g, {
    Id: 'id-' + Math.random(), GameId: '', Source: null, Genres: [], Features: [], Tags: [], Categories: [],
    Developers: [], Publishers: [], ReleaseDate: null, Playtime: 0, IsInstalled: false, Favorite: false, Hidden: false,
    LastActivity: null, Added: '2026-11-24T04:23:05.61+01:00', CompletionStatus: null, Description: null,
    Icon: 'C:\\Users\\moi\\AppData\\Roaming\\Playnite\\library\\files\\abc\\icon.png',
    CoverImage: 'C:\\Users\\moi\\AppData\\Roaming\\Playnite\\library\\files\\abc\\cover.png'
  }, over, { Name: over.Name }); // Name en dernier, comme dans le vrai fichier
  delete g.Name; g.Name = over.Name;
  return g;
}

const SAMPLE = [
  playniteGame({ Name: 'Portal 2', GameId: '620', Source: { Id: 's', Name: 'Steam' }, Genres: [{ Id: '1', Name: 'Shooter' }, { Id: '2', Name: 'Puzzle' }],
    Features: [{ Id: 'f', Name: 'Single Player' }, { Id: 'g', Name: 'Co-Operative' }, { Id: 'h', Name: 'Steam Cloud' }],
    ReleaseDate: { ReleaseDate: '2011-4-19' }, Playtime: 7200, Favorite: true, LastActivity: '2025-06-21T08:46:52+02:00', IsInstalled: true }),
  playniteGame({ Name: 'Portal 2', GameId: 'Portal2_ep', Source: { Id: 'e', Name: 'Epic' }, Genres: [{ Id: '1', Name: 'Puzzle' }] }),
  playniteGame({ Name: 'Little Nightmares II', GameId: '860510', Source: { Id: 's2', Name: 'Steam Family Sharing' }, Genres: [{ Id: '3', Name: 'Adventure' }] }),
  playniteGame({ Name: 'Jeu masqué', Source: { Id: 'g', Name: 'GOG' }, Hidden: true })
];

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-real-'));
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  }, extra || {}));
  await svc.init();
  return { svc, dir };
}

test('JSON Playnite complet : le nom (dernière clé) est bien trouvé, pas un chemin d\'image', () => {
  const p = csv.readAny(JSON.stringify(SAMPLE));
  assert.ok(p.headers.length > 80, 'plus de 80 colonnes conservées');
  const m = csv.guessMapping(p.headers);
  assert.strictEqual(m.title, 'Name');
  assert.strictEqual(m.launcher, 'Source');
  assert.strictEqual(m.externalId, 'GameId');
  const r = csv.rowsToGames(p.rows, m, { playtimeUnit: 'seconds' });
  assert.strictEqual(r.games.length, 3);
  assert.strictEqual(r.hidden, 1);
  const portal = r.games[0];
  assert.strictEqual(portal.title, 'Portal 2');
  assert.strictEqual(portal.launcher, 'Steam');
  assert.strictEqual(portal.hours, 2);
  assert.strictEqual(portal.releaseDate, '19/04/2011');
  assert.strictEqual(portal.favorite, true);
  assert.ok(portal.lastPlayed.startsWith('2025-06-2'));
  assert.deepStrictEqual(portal.categories, ['Solo', 'Coop']);
  assert.deepStrictEqual(portal.genres, ['Shooter', 'Puzzle']);
});

test('genres : traduits et dédoublonnés, fonctionnalités inconnues ignorées', () => {
  assert.deepStrictEqual(canonicalGenres(['Adventure', 'Aventure', 'Indie', 'Racing']), ['Aventure', 'Indépendant', 'Course']);
  assert.deepStrictEqual(canonicalGenres(['Turn-based strategy (TBS)']), ['Stratégie', 'Tour par tour']);
  assert.deepStrictEqual(canonicalGenres(['Genre inventé']), ['Genre inventé']);
  assert.deepStrictEqual(featuresToCategories(['Single Player', 'Steam Cloud', 'Split Screen']), ['Solo', 'Écran partagé']);
});

test('import Playnite complet : doublons Steam/Epic regroupés, favori, dernière partie, masqués ignorés', async () => {
  const { svc } = await makeService();
  const p = svc.csvPreview(JSON.stringify(SAMPLE), 'games.json');
  assert.ok(p.ok);
  assert.strictEqual(p.mapping.title, 'Name');
  const r = await svc.csvCommit(p.token, p.mapping, { playtimeUnit: 'seconds' });
  assert.ok(r.ok, r.message);
  assert.match(r.message, /masqué/);
  const games = svc.getState().games;
  assert.strictEqual(games.length, 2, 'Portal 2 (2 launchers) + Little Nightmares II');
  const portal = games.find(g => g.title === 'Portal 2');
  assert.deepStrictEqual(portal.sources.map(s => s.launcher).sort(), ['Epic', 'Steam']);
  assert.strictEqual(portal.favorite, true);
  assert.ok(portal.genres.includes('Tir') && portal.genres.includes('Puzzle'));
  assert.strictEqual(portal.genres.filter(g => g === 'Puzzle').length, 1);
  const ln = games.find(g => g.title === 'Little Nightmares II');
  assert.strictEqual(ln.sources[0].launcher, 'Steam', 'Steam Family Sharing devient Steam');
  assert.ok(ln.cover.includes('860510'));
});

test('import : une colonne « nom » pleine de chemins d\'images est refusée', async () => {
  const { svc, dir } = await makeService();
  const p = svc.csvPreview(JSON.stringify(SAMPLE), 'g.json');
  const r = await svc.csvCommit(p.token, Object.assign({}, p.mapping, { title: 'Icon' }), {});
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /chemins de fichiers/);
  assert.strictEqual(svc.getState().games.length, 0);
});

test('vider la bibliothèque : tout est retiré, réglages gardés, persiste', async () => {
  const { svc } = await makeService();
  await svc.saveSettings({ theme: 'noir' });
  await svc.addManual({ title: 'Jeu A', launcher: 'Manuel', exe: 'C:\\Jeux\\a.exe' });
  const r = await svc.resetLibrary();
  assert.strictEqual(r.count, 1);
  assert.strictEqual(svc.getState().games.length, 0);
  assert.strictEqual(svc.getState().settings.theme, 'noir');
});

// ---------- Steam : jeux possédés par la connexion (fenêtre web, sans clé API) ----------

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<gamesList>\n<steamID64>76561198000000001</steamID64>\n<steamID><![CDATA[Moi]]></steamID>\n<games>\n' +
  '<game><appID>620</appID><name><![CDATA[Portal 2]]></name><logo><![CDATA[http://x/y.jpg]]></logo><storeLink><![CDATA[https://store.steampowered.com/app/620]]></storeLink><hoursOnRecord>1,234.5</hoursOnRecord></game>\n' +
  '<game><appID>730</appID><name><![CDATA[Counter-Strike 2 &amp; Co]]></name></game>\n' +
  '</games>\n</gamesList>';

const GAMES_JSON = { rgGames: [
  { appid: 620, name: 'Portal 2', playtime_forever: 74070, rtime_last_played: 1750000000 },
  { appid: 730, name: 'Counter-Strike 2 & "Co"', playtime_forever: 0 },
  { appid: 'x', name: 'Ignoré' }, { appid: 5, name: '' }
], strProfileName: 'Moi' };
const esc = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const PAGE = '<html><body><div id="gameslist_config" data-profile-gameslist="' + esc(JSON.stringify(GAMES_JSON)) + '"></div></body></html>';
const LOGIN_PAGE = '<html><head><title>Steam Community :: Sign In</title></head><body><a href="https://steamcommunity.com/login/home/">login/home</a></body></html>';

test('cookie de connexion : l\'identifiant Steam est lu, rien d\'autre', () => {
  assert.strictEqual(steam.steamIdFromCookie('76561198000000001%7C%7CeyJhbGciOi.xxx'), '76561198000000001');
  assert.strictEqual(steam.steamIdFromCookie('76561198000000001||abc'), '76561198000000001');
  assert.strictEqual(steam.steamIdFromCookie('n\'importe quoi'), '');
  assert.strictEqual(steam.steamIdFromCookie(''), '');
});

test('page des jeux Steam : attribut data-profile-gameslist lu (entités HTML décodées)', () => {
  const { games, info } = steam.parseGamesPage(PAGE);
  assert.deepStrictEqual(games.map(g => [g.appid, g.name, g.hours]), [['620', 'Portal 2', 1234.5], ['730', 'Counter-Strike 2 & "Co"', 0]]);
  assert.ok(games[0].lastPlayed.startsWith('2025-06-1'));
  assert.strictEqual(info.count, 2);
  assert.throws(() => steam.parseGamesPage(LOGIN_PAGE), e => e.code === 'login');
  assert.throws(() => steam.parseGamesPage('<html>autre chose</html>'), e => e.code === 'format');
  assert.throws(() => steam.parseGamesPage('<div data-profile-gameslist="{pas du json"></div>'), e => e.code === 'format');
  assert.throws(() => steam.parseGamesPage('<div data-profile-gameslist="{&quot;rgGames&quot;:[]}"></div>'), e => e.code === 'empty');
});

test('XML du profil Steam : jeux, heures, entités lues ; erreurs claires', () => {
  const g = steam.parseProfileGamesXml(XML);
  assert.deepStrictEqual(g.map(x => [x.appid, x.name, x.hours]), [['620', 'Portal 2', 1234.5], ['730', 'Counter-Strike 2 & Co', 0]]);
  assert.throws(() => steam.parseProfileGamesXml('<response><error><![CDATA[This profile is private.]]></error></response>'), /private/);
  assert.throws(() => steam.parseProfileGamesXml('<html>Sign In</html>'), /liste des jeux/);
});

function fakeSession(opts) {
  const o = Object.assign({ loggedIn: true, steamId: '76561198000000001', pages: {}, loginResult: null }, opts);
  const calls = { fetch: [], page: [], xhr: [], login: 0, logout: 0, refresh: 0 };
  return {
    calls,
    status: async () => ({ loggedIn: o.loggedIn, steamId: o.loggedIn ? o.steamId : '' }),
    login: async () => { calls.login++; if (o.loginResult && o.loginResult.ok) o.loggedIn = true; return o.loginResult || { ok: false, canceled: true }; },
    logout: async () => { calls.logout++; o.loggedIn = false; },
    diagnose: async () => 'steamcommunity.com : valide encore 10 h ; store.steampowered.com : expiré depuis 3 h · jeton de renouvellement présent',
    fetchTextFromPage: async (url) => {
      calls.xhr.push(url);
      const key = Object.keys(o.xhr || {}).find(k => url.includes(k));
      if (key) return { ok: true, status: 200, url, text: o.xhr[key] };
      const k2 = o.refreshed ? Object.keys(o.refreshGives || {}).find(k => url.includes(k)) : null;
      if (k2) return { ok: true, status: 200, url, text: o.refreshGives[k2] };
      return { ok: true, status: 200, url, text: o.htmlXhr ? '<!DOCTYPE html><html><head><title>Steam : accès refusé 76561198000000001</title></head><body>' + 'x'.repeat(300) + '</body></html>' : '{"success":1,"data":{}}' };
    },
    fetchTextInPage: async (url) => {
      calls.page.push(url);
      const key = Object.keys(o.inPage || {}).find(k => url.includes(k));
      if (!key && !o.refreshed) return { ok: true, status: 200, url, text: '{"success":1,"data":{}}' };
      const k2 = key || Object.keys(o.refreshGives || {}).find(k => url.includes(k));
      return { ok: true, status: 200, url, text: k2 ? (o.inPage[k2] || o.refreshGives[k2]) : '{"success":1,"data":{}}' };
    },
    refresh: async () => { calls.refresh++; o.refreshed = true; return { ok: true, renewed: true }; },
    fetchText: async (url) => {
      calls.fetch.push(url);
      const key = Object.keys(o.pages).find(k => url.includes(k));
      if (!key) return { ok: false, status: 404, url, text: '' };
      const p = o.pages[key];
      return { ok: p.status === undefined || p.status < 400, status: p.status || 200, url: p.url || url, text: p.text };
    }
  };
}

async function steamDirWith(games) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-steam-'));
  const steamDir = path.join(dir, 'Steam');
  await fsp.mkdir(path.join(steamDir, 'steamapps'), { recursive: true });
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'libraryfolders.vdf'), '"libraryfolders"\n{\n "0"\n {\n  "path" "' + steamDir.replace(/\\/g, '\\\\') + '"\n }\n}\n');
  for (const [id, name] of games) {
    await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_' + id + '.acf'), '"AppState"\n{\n "appid" "' + id + '"\n "name" "' + name + '"\n "StateFlags" "4"\n "installdir" "x"\n}\n');
  }
  return steamDir;
}

test('Steam connecté : jeux possédés (même non installés) + installés, sans clé API', async () => {
  const sess = fakeSession({ pages: { '/games/?tab=all': { text: PAGE } } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m) });
  await svc.saveSettings({ steamDir: await steamDirWith([['730', 'Counter-Strike 2']]) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedBy, 'connexion');
  assert.strictEqual(res.ownedCount, 2);
  assert.strictEqual(res.installedCount, 1);
  assert.ok(sess.calls.fetch.some(u => u.includes('/profiles/76561198000000001/games/?tab=all')));
  const games = svc.getState().games;
  assert.strictEqual(games.length, 2);
  assert.strictEqual(games.find(g => g.title === 'Portal 2').sources[0].installed, false);
  assert.strictEqual(games.find(g => g.title === 'Portal 2').sources[0].hours, 1234.5);
  assert.strictEqual(games.find(g => g.title.startsWith('Counter-Strike')).sources[0].installed, true);
  assert.ok(logs.some(l => /2 jeux lus/.test(l)));
  assert.ok(!logs.join(' ').includes('76561198000000001'), 'l\'identifiant n\'est pas écrit dans le journal');
});

test('Steam connecté : la page change -> repli sur le XML', async () => {
  const sess = fakeSession({ pages: { 'xml=1': { text: XML }, '/games/?tab=all': { text: '<html>nouvelle page</html>' } } });
  const { svc } = await makeService({ steamSession: sess });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 2);
});

test('Steam connecté : session expirée -> message qui dit de se reconnecter, installés gardés', async () => {
  const sess = fakeSession({ pages: { '/games/': { text: LOGIN_PAGE } } });
  const { svc } = await makeService({ steamSession: sess });
  await svc.saveSettings({ steamDir: await steamDirWith([['220', 'Half-Life 2']]) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.installedCount, 1);
  assert.strictEqual(res.ownedCount, 0);
  assert.ok(res.warnings.some(w => /page « Connexion »/.test(w) && /expiré/.test(w)), res.warnings.join(' | '));
});

test('Steam connecté : format inconnu des deux côtés -> explication + piste Playnite, rien de cassé', async () => {
  const sess = fakeSession({ pages: { '/games/': { text: '<html>?</html>' } } });
  const { svc } = await makeService({ steamSession: sess });
  await svc.saveSettings({ steamDir: await steamDirWith([['220', 'Half-Life 2']]) });
  const res = await svc.syncSteam();
  assert.ok(res.ok);
  assert.ok(res.warnings.some(w => /aucune des méthodes/.test(w) && /journal\.txt/.test(w) && /Playnite/.test(w)), res.warnings.join(' | '));
  assert.strictEqual(svc.getState().games.length, 1);
});

test('Steam non connecté et sans clé : le message propose de se connecter (page Connexion)', async () => {
  const sess = fakeSession({ loggedIn: false });
  const { svc } = await makeService({ steamSession: sess });
  await svc.saveSettings({ steamDir: await steamDirWith([['220', 'Half-Life 2']]) });
  const res = await svc.syncSteam();
  assert.ok(res.ok);
  assert.ok(res.warnings.some(w => /connecte-toi à Steam dans la page « Connexion »/.test(w)));
  assert.strictEqual(sess.calls.fetch.length, 0, 'aucune requête sans connexion');
});

test('connexion / déconnexion / état par le service', async () => {
  const sess = fakeSession({ loggedIn: false, loginResult: { ok: true, steamId: '76561198000000001' } });
  const { svc } = await makeService({ steamSession: sess });
  assert.deepStrictEqual(await svc.steamStatus(), { ok: true, available: true, loggedIn: false, steamId: '' });
  const r = await svc.steamLogin();
  assert.ok(r.ok && r.loggedIn);
  assert.strictEqual((await svc.steamStatus()).loggedIn, true);
  await svc.steamLogout();
  assert.strictEqual((await svc.steamStatus()).loggedIn, false);
  const c = await (await makeService({ steamSession: fakeSession({ loggedIn: false, loginResult: { ok: false, canceled: true } }) })).svc.steamLogin();
  assert.strictEqual(c.ok, false);
  assert.strictEqual(c.canceled, true);
  assert.deepStrictEqual((await (await makeService()).svc.steamStatus()).available, false);
});

test('clé API + connexion : la clé est utilisée avec l\'identifiant du compte connecté', async () => {
  const sess = fakeSession({ pages: {} });
  const urls = [];
  const { svc } = await makeService({
    steamSession: sess,
    fetchImpl: async (u) => { urls.push(u); return { ok: true, status: 200, json: async () => ({ response: { games: [{ appid: 620, name: 'Portal 2', playtime_forever: 60 }] } }) }; }
  });
  await svc.saveSettings({ steamApiKey: 'CLE' });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedBy, 'api');
  assert.ok(urls[0].includes('steamid=76561198000000001'));
});

// ---------- Steam connecté : jeton web de la session + API officielle (méthode actuelle) ----------

const b64url = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOKEN = b64url({ alg: 'EdDSA', typ: 'JWT' }) + '.' + b64url({ sub: '76561198000000001', aud: ['web'] }) + '.signature-secrete';
const TOKEN_PAGE = JSON.stringify({ success: 1, data: { webapi_token: TOKEN } });
const API_GAMES = { response: { game_count: 3, games: [
  { appid: 620, name: 'Portal 2', playtime_forever: 74070, rtime_last_played: 1750000000 },
  { appid: 1245620, name: 'ELDEN RING', playtime_forever: 600 },
  { appid: 730, name: 'Counter-Strike 2', playtime_forever: 0 }
] } };

test('jeton web : l\'identifiant du compte est lu dans le jeton', () => {
  assert.strictEqual(steam.steamIdFromToken(TOKEN), '76561198000000001');
  assert.strictEqual(steam.steamIdFromToken('pas.un.jeton'), '');
  assert.strictEqual(steam.steamIdFromToken(''), '');
});

test('Steam connecté : jeton web -> API officielle, tous les jeux (même non installés), le jeton reste secret', async () => {
  const sess = fakeSession({ pages: { 'steamcommunity.com/pointssummary/ajaxgetasyncconfig': { text: TOKEN_PAGE } } });
  const logs = [];
  const urls = [];
  const { svc } = await makeService({
    steamSession: sess,
    log: m => logs.push(m),
    fetchImpl: async (u) => { urls.push(u); return { ok: true, status: 200, json: async () => API_GAMES }; }
  });
  await svc.saveSettings({ steamDir: await steamDirWith([['730', 'Counter-Strike 2']]) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedBy, 'connexion');
  assert.strictEqual(res.ownedCount, 3);
  assert.strictEqual(res.installedCount, 1);
  assert.ok(urls[0].includes('/IPlayerService/GetOwnedGames/v1/') && urls[0].includes('access_token=') && urls[0].includes('steamid=76561198000000001'));
  assert.ok(!urls[0].includes('key='), 'pas de clé API');
  const games = svc.getState().games;
  assert.strictEqual(games.length, 3);
  assert.strictEqual(games.find(g => g.title === 'ELDEN RING').sources[0].installed, false);
  assert.strictEqual(games.find(g => g.title === 'ELDEN RING').sources[0].hours, 10);
  assert.ok(logs.some(l => /3 jeux reçus par l'API/.test(l)));
  assert.ok(!logs.join('\n').includes(TOKEN) && !logs.join('\n').includes('signature-secrete'), 'le jeton n\'est jamais écrit dans le journal');
});

test('jeton web : le site de la communauté ne le donne pas -> la boutique est essayée', async () => {
  const sess = fakeSession({ pages: { 'store.steampowered.com/pointssummary/ajaxgetasyncconfig': { text: TOKEN_PAGE }, 'steamcommunity.com/pointssummary': { text: '<html>connexion</html>' } } });
  const { svc } = await makeService({ steamSession: sess, fetchImpl: async () => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 3);
});

test('jeton web refusé (401) : message « reconnecte-toi », jeux installés gardés', async () => {
  const sess = fakeSession({ pages: { 'pointssummary/ajaxgetasyncconfig': { text: TOKEN_PAGE }, '/games/': { text: '<html>?</html>' } } });
  const { svc } = await makeService({ steamSession: sess, fetchImpl: async () => ({ ok: false, status: 401 }) });
  await svc.saveSettings({ steamDir: await steamDirWith([['220', 'Half-Life 2']]) });
  const res = await svc.syncSteam();
  assert.ok(res.ok);
  assert.strictEqual(res.installedCount, 1);
  assert.ok(res.warnings.some(w => /page « Connexion »/.test(w) && /expiré/.test(w)), res.warnings.join(' | '));
});

test('jeton absent par requête directe (cas de ton journal du 2 décembre) : une vraie page de Steam le donne, jeux possédés importés', async () => {
  const sess = fakeSession({ pages: { '/games/': { text: '<html>?</html>' } }, inPage: { 'store.steampowered.com/pointssummary/ajaxgetasyncconfig': 'Pretty-print\n' + TOKEN_PAGE } });
  sess.calls.xhr = [];
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 3);
  assert.strictEqual(sess.calls.refresh, 0, 'pas de renouvellement quand la page suffit');
  const j = logs.join('\n');
  assert.ok(/jeton absent par requête directe/.test(j) && /jeton store\.steampowered\.com \(page\) -> HTTP 200, reçu/.test(j), j);
  assert.ok(sess.calls.xhr.length === 6, 'la requête interne est essayée d\'abord : trois pages de Steam puis trois adresses de jeton');
  assert.ok(!j.includes(TOKEN) && !j.includes('signature-secrete'), 'le jeton n\'est jamais écrit dans le journal');
});

test('jeton par requête interne depuis une page de Steam : la méthode qui imite le site, sans lire la page', async () => {
  const sess = fakeSession({ pages: { '/games/': { text: '<html>?</html>' } }, xhr: { 'store.steampowered.com/pointssummary/ajaxgetasyncconfig': TOKEN_PAGE } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 3);
  assert.strictEqual(sess.calls.page.length, 0, 'inutile de lire une page entière');
  assert.strictEqual(sess.calls.refresh, 0);
  assert.ok(/jeton store\.steampowered\.com \(requête interne\) -> HTTP 200, reçu/.test(logs.join('\n')));
  assert.ok(!logs.join('\n').includes('signature-secrete'));
});

test('réponse HTML au lieu des données : le titre de la page est noté dans le journal, sans identifiant ni jeton', async () => {
  const sess = fakeSession({ pages: { 'pointssummary/ajaxgetasyncconfig': { text: '<html><head><title>Steam Community :: Erreur ' + TOKEN + '</title></head></html>' } }, htmlXhr: true, inPage: {} });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => { throw new Error('pas de réseau'); } });
  await svc.syncSteam();
  const j = logs.join('\n');
  assert.ok(/réponse non JSON \(\d+ caractères\) titre « Steam Community »/.test(j), j);
  assert.ok(!/Erreur/.test(j), 'ce qui suit « :: » (souvent un pseudo) n\'est jamais noté');
  assert.ok(/titre « Steam : accès refusé <id> »/.test(j), j);
  assert.ok(!j.includes('signature-secrete') && !j.includes('76561198000000001'));
});

test('jeton toujours absent : la session est renouvelée par le site de Steam, puis le jeton est relu', async () => {
  const sess = fakeSession({ pages: { '/games/': { text: '<html>?</html>' } }, inPage: {}, refreshGives: { 'store.steampowered.com/pointssummary/ajaxgetasyncconfig': TOKEN_PAGE } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 3);
  assert.strictEqual(sess.calls.refresh, 1);
  const j = logs.join('\n');
  assert.ok(/état de la session -> .*jeton de renouvellement présent/.test(j), j);
  assert.ok(/renouvellement -> session renouvelée/.test(j), j);
});

test('jeton introuvable partout : message « reconnecte-toi », jeux installés gardés, forme de la réponse dans le journal', async () => {
  const sess = fakeSession({ pages: { 'pointssummary/ajaxgetasyncconfig': { text: JSON.stringify({ success: 1, data: { logged_in: false, other: 1 } }) } }, inPage: {} });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => { throw new Error('pas de réseau'); } });
  await svc.saveSettings({ steamDir: await steamDirWith([['220', 'Half-Life 2']]) });
  const res = await svc.syncSteam();
  assert.ok(res.ok);
  assert.strictEqual(res.installedCount, 1);
  assert.ok(res.warnings.some(w => /reconnecte-toi/.test(w) && /Connexion/.test(w)), res.warnings.join(' | '));
  assert.ok(/champs : success,data > logged_in,other/.test(logs.join('\n')), 'noms des champs seulement');
});

test('toutes les méthodes échouent : message clair, détails dans le journal (formes de page, sans données personnelles)', async () => {
  const sess = fakeSession({ pages: { '/games/': { text: '<html><div data-foo="x" data-profile-games-v2="1">rgGames</div></html>' } } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => { throw new Error('pas de réseau'); } });
  const res = await svc.syncSteam();
  assert.ok(res.warnings.some(w => /aucune des méthodes/.test(w) && /journal\.txt/.test(w)), res.warnings.join(' | '));
  const j = logs.join('\n');
  assert.ok(/jeton .* absent/.test(j));
  assert.ok(/profile-games-v2/.test(j) && /rgGames/.test(j), 'les indices sur le nouveau format sont dans le journal');
});

test('cookie de connexion : fin de validité du jeton lue (jamais le jeton), illisible = 0', () => {
  const exp = 1900000000;
  const jwt = b64url({ alg: 'EdDSA' }) + '.' + b64url({ sub: '76561198000000001', exp }) + '.sig';
  assert.strictEqual(steam.cookieTokenExpiry('76561198000000001%7C%7C' + jwt), exp);
  assert.strictEqual(steam.cookieTokenExpiry('76561198000000001||' + jwt), exp);
  assert.strictEqual(steam.cookieTokenExpiry('76561198000000001%7C%7Cpas-un-jeton'), 0);
  assert.strictEqual(steam.cookieTokenExpiry('bidon'), 0);
  assert.strictEqual(steam.cookieTokenExpiry(''), 0);
});

const TOKEN2 = b64url({ alg: 'EdDSA', typ: 'JWT' }) + '.' + b64url({ sub: '76561198000000001', aud: ['client', 'web'] }) + '.autre-signature';

test('jeton : lu dans une réponse JSON ou dans le code d\'une page de Steam (guillemets &quot;), jamais inventé', () => {
  assert.strictEqual(steam.tokenFromText(TOKEN_PAGE), TOKEN);
  assert.strictEqual(steam.tokenFromText(JSON.stringify({ logged_in: true, steamid: '76561198000000001', token: TOKEN2 })), TOKEN2);
  assert.strictEqual(steam.tokenFromText('Pretty-print\n' + TOKEN_PAGE), TOKEN);
  const html = '<html><body><div id="application_config" data-userinfo="{&quot;logged_in&quot;:true}" data-loyalty_webapi_token="&quot;' + TOKEN + '&quot;" data-store_user_config="{&quot;webapi_token&quot;:&quot;' + TOKEN2 + '&quot;}"></div></body></html>';
  assert.strictEqual(steam.tokenFromText(html), TOKEN2, 'la configuration de la boutique (data-store_user_config) est la source de référence');
  assert.strictEqual(steam.tokenFromText('<html><div data-loyalty_webapi_token="&quot;' + TOKEN + '&quot;"></div></html>'), TOKEN);
  assert.strictEqual(steam.tokenFromText('{"logged_in":false}'), '');
  assert.strictEqual(steam.tokenFromText('<html><title>Compte</title></html>'), '');
  assert.strictEqual(steam.tokenFromText(''), '');
});

test('Steam : « clientjstoken » de la communauté donne le jeton quand l\'ancienne adresse ne répond plus', async () => {
  const sess = fakeSession({ pages: {
    'pointssummary/ajaxgetasyncconfig': { text: '<html><head><title>Compte de quelqu\'un</title></head></html>' },
    'chat/clientjstoken': { text: JSON.stringify({ logged_in: true, steamid: '76561198000000001', token: TOKEN }) }
  } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 3);
  const j = logs.join('\n');
  assert.ok(/clientjstoken steamcommunity\.com -> HTTP 200, reçu/.test(j), j);
  assert.ok(/réponse non JSON \(\d+ caractères\) titre « Compte … »/.test(j));
  assert.ok(!/quelqu'un/.test(j), 'le nom du compte n\'est jamais noté');
  assert.ok(!j.includes('signature-secrete'));
});

test('Steam : le jeton est lu dans le code de la page de la boutique (data-loyalty_webapi_token)', async () => {
  const html = '<!DOCTYPE html><html><head><title>Steam Store</title></head><body><div id="application_config" data-userinfo="{&quot;logged_in&quot;:true}" data-loyalty_webapi_token="&quot;' + TOKEN + '&quot;"></div></body></html>';
  const sess = fakeSession({ pages: { 'pointssummary/ajaxgetasyncconfig': { text: '<html><head><title>Compte</title></head></html>' }, 'store.steampowered.com/': { text: html } } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 3);
  const j = logs.join('\n');
  assert.ok(/page store\.steampowered\.com\/ -> HTTP 200, \d+ caractères, titre « Steam Store », jeton trouvé, attributs : userinfo,loyalty_webapi_token/.test(j), j);
  assert.ok(!j.includes('signature-secrete'));
});

test('Steam : un jeton refusé par l\'API n\'arrête pas la recherche, la source suivante est essayée', async () => {
  const sess = fakeSession({ pages: {
    'steamcommunity.com/pointssummary/ajaxgetasyncconfig': { text: TOKEN_PAGE },
    'chat/clientjstoken': { text: JSON.stringify({ logged_in: true, token: TOKEN2 }) }
  } });
  const seen = [];
  const { svc } = await makeService({ steamSession: sess, fetchImpl: async (u) => {
    seen.push(u);
    return /access_token=[^&]*autre-signature/.test(u) ? { ok: true, status: 200, json: async () => API_GAMES } : { ok: false, status: 403 };
  } });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 3);
  // 0.39 : la lecture de la Steam Famille fait une demande de plus (IFamilyGroupsService) : on ne compte que la lecture des jeux possédés
  assert.strictEqual(seen.filter(u => !/IFamilyGroupsService/.test(u)).length, 2, 'premier jeton refusé, second accepté');
});

// --- 0.19.4 : le journal du 2 décembre montrait un jeton « reçu » mais refusé, et aucun jeton dans les pages de la boutique ---

// Un vrai jeton de Steam : l'en-tête est écrit avec des espaces ({ "typ": "JWT", "alg": "EdDSA" }), d'où un début « eyAi… » (et non « eyJ… »).
const STEAM_HEADER = 'eyAidHlwIjogIkpXVCIsICJhbGciOiAiRWREU0EiIH0';
const TOKEN3 = STEAM_HEADER + '.' + b64url({ sub: '76561198000000001', aud: ['web', 'derive'], exp: Math.floor(Date.now() / 1000) + 86400 }) + '.signature-reelle';
const STORE_HTML = cfg => '<!DOCTYPE html><html><head><title>Bienvenue sur Steam</title></head><body><div id="application_config" data-config="{}" data-userinfo="{&quot;logged_in&quot;:true,&quot;account_name&quot;:&quot;monnomsecret&quot;}" data-store_user_config="' + cfg + '"></div></body></html>';

test('jeton de Steam « eyAi… » : lu dans data-store_user_config de la page de la boutique (la cause du journal du 2 décembre)', () => {
  assert.ok(TOKEN3.startsWith('eyAi'));
  assert.strictEqual(steam.tokenFromText(STORE_HTML('{&quot;webapi_token&quot;:&quot;' + TOKEN3 + '&quot;,&quot;shoppingcart&quot;:{}}')), TOKEN3);
  assert.strictEqual(steam.tokenFromText('{"data":{"webapi_token":"' + TOKEN3 + '"}}'), TOKEN3);
  assert.strictEqual(steam.tokenFromText('<html><div data-loyalty_webapi_token="&quot;' + TOKEN3 + '&quot;"></div></html>'), TOKEN3);
  assert.strictEqual(steam.tokenFromText(STORE_HTML('{&quot;webapi_token&quot;:&quot;&quot;}')), '', 'jeton vide : rien d\'inventé');
  assert.strictEqual(steam.tokenFromText(STORE_HTML('{&quot;webapi_token&quot;:&quot;pas-un-jeton&quot;}')), '');
});

test('jeton : audience et durée lues (jamais la valeur)', () => {
  const i = steam.tokenInfo(TOKEN3);
  assert.deepStrictEqual(i.aud, ['web', 'derive']);
  assert.ok(i.hours > 23 && i.hours <= 24, String(i.hours));
  assert.deepStrictEqual(steam.tokenInfo('pas.un.jeton'), { aud: [], hours: null });
  assert.deepStrictEqual(steam.tokenInfo(''), { aud: [], hours: null });
});

test('Steam connecté : jeton « eyAi… » dans la page de la boutique -> API officielle, tous les jeux importés, le jeton reste secret', async () => {
  const sess = fakeSession({ pages: { 'store.steampowered.com/': { text: STORE_HTML('{&quot;webapi_token&quot;:&quot;' + TOKEN3 + '&quot;}') } } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 3);
  assert.strictEqual(sess.calls.refresh, 0);
  assert.strictEqual(sess.calls.xhr.length, 0, 'la lecture directe suffit');
  const j = logs.join('\n');
  assert.ok(/page store\.steampowered\.com\/ -> HTTP 200, \d+ caractères, titre « Bienvenue sur Steam », jeton trouvé/.test(j), j);
  assert.ok(!j.includes('signature-reelle') && !j.includes('monnomsecret') && !j.includes(TOKEN3));
});

test('jeton absent de la configuration de la boutique : le journal dit seulement quels champs elle contient', async () => {
  const sess = fakeSession({ pages: { 'store.steampowered.com/': { text: STORE_HTML('{&quot;webapi_token&quot;:&quot;&quot;,&quot;shoppingcart&quot;:{}}') } } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => { throw new Error('pas de réseau'); } });
  await svc.syncSteam();
  const j = logs.join('\n');
  assert.ok(/store_user_config : champs webapi_token,shoppingcart ; webapi_token vide/.test(j), j);
  assert.ok(!j.includes('monnomsecret'));
});

test('jeton refusé : le journal note le statut HTTP et l\'audience du jeton, pas sa valeur', async () => {
  const sess = fakeSession({ pages: { 'chat/clientjstoken': { text: JSON.stringify({ logged_in: true, token: TOKEN3 }) } } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => ({ ok: false, status: 403 }) });
  await svc.syncSteam();
  const j = logs.join('\n');
  assert.ok(/API avec le jeton refusée -> Steam a refusé la session\. \(HTTP 403\) \(jeton : audience web,derive, valide encore 2[34](\.\d)? h\)/.test(j), j);
  assert.ok(!j.includes('signature-reelle'));
});

test('titres de pages dans le journal : jamais de nom de compte ni de pseudo', async () => {
  const sess = fakeSession({ pages: {
    'store.steampowered.com/': { text: '<html><head><title>Compte de compteexemple42</title></head></html>' },
    'steamcommunity.com/my/': { text: '<html><head><title>Communauté Steam :: Marie Exemple</title></head></html>' }
  } });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async () => { throw new Error('pas de réseau'); } });
  await svc.syncSteam();
  const j = logs.join('\n');
  assert.ok(/titre « Compte … »/.test(j) && /titre « Communauté Steam »/.test(j), j);
  assert.ok(!/compteexemple42|Marie Exemple/.test(j), 'aucun nom dans le journal');
});

// --- Route de secours : la boutique donne les applications possédées, ses noms et types sont publics ---

const USERDATA = JSON.stringify({ rgWishlist: [1], rgOwnedPackages: [5, 6], rgOwnedApps: [620, 1245620, 730, 99999, 440, 1245621], rgFollowedApps: [] });
const ITEMS = { response: { store_items: [
  { item_type: 0, id: 620, success: 1, name: 'Portal 2', appid: 620, type: 0 },
  { item_type: 0, id: 1245620, success: 1, name: 'ELDEN RING', appid: 1245620, type: 0 },
  { item_type: 0, id: 730, success: 1, name: 'Counter-Strike 2', appid: 730, type: 0 },
  { item_type: 0, id: 1245621, success: 1, name: 'ELDEN RING Bande-son', appid: 1245621, type: 4 },
  { item_type: 0, id: 440, success: 1, name: 'Team Fortress 2 Outil', appid: 440, type: 1 },
  { item_type: 0, id: 99999, success: 2 }
] } };

test('Steam connecté, jeton refusé : la boutique donne la liste (jeux seulement, sans DLC ni outils), les heures sont inconnues', async () => {
  const sess = fakeSession({ pages: {
    'store.steampowered.com/dynamicstore/userdata': { text: USERDATA },
    'chat/clientjstoken': { text: JSON.stringify({ logged_in: true, token: TOKEN3 }) }
  }, inPage: {} });
  const logs = [];
  const urls = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async (u) => {
    urls.push(u);
    if (/IPlayerService/.test(u)) return { ok: false, status: 401 };
    return { ok: true, status: 200, json: async () => ITEMS };
  } });
  await svc.saveSettings({ steamDir: await steamDirWith([['730', 'Counter-Strike 2']]) });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedBy, 'connexion');
  assert.strictEqual(res.ownedCount, 3, 'Portal 2, ELDEN RING, Counter-Strike 2 : ni la bande-son ni l\'outil');
  const games = svc.getState().games;
  assert.ok(!games.some(g => /Bande-son|Outil/.test(g.title)));
  assert.strictEqual(games.find(g => g.title === 'ELDEN RING').sources[0].installed, false);
  const items = urls.find(u => /IStoreBrowseService\/GetItems/.test(u));
  assert.ok(items, 'la boutique est interrogée');
  const input = JSON.parse(new URL(items).searchParams.get('input_json'));
  assert.deepStrictEqual(input.ids.map(x => x.appid), [620, 1245620, 730, 99999, 440, 1245621]);
  assert.ok(!/access_token|key=/.test(items), 'interrogation anonyme');
  const j = logs.join('\n');
  assert.ok(/6 applications possédées/.test(j) && /type 0 × 3, type 1 × 1, type 4 × 1 -> 3 jeux/.test(j) && /3 jeux obtenus par la boutique/.test(j), j);
  assert.ok(!j.includes('signature-reelle'));
});

test('boutique : plus de 100 applications -> plusieurs demandes de 100 au plus', async () => {
  const many = Array.from({ length: 230 }, (_, i) => 1000 + i);
  const sess = fakeSession({ pages: { 'dynamicstore/userdata': { text: JSON.stringify({ rgOwnedApps: many }) } } });
  const sizes = [];
  const games = await steam.fetchOwnedViaStore(sess, async (u) => {
    const ids = JSON.parse(new URL(u).searchParams.get('input_json')).ids;
    sizes.push(ids.length);
    return { ok: true, status: 200, json: async () => ({ response: { store_items: ids.map(x => ({ id: x.appid, appid: x.appid, success: 1, name: 'Jeu ' + x.appid, type: 0 })) } }) };
  }, () => {});
  assert.deepStrictEqual(sizes, [100, 100, 30]);
  assert.strictEqual(games.length, 230);
});

test('boutique : réponse sans application possédée = session non reconnue (pas une bibliothèque vide)', () => {
  assert.throws(() => steam.parseOwnedApps(JSON.stringify({ rgOwnedApps: [], rgWishlist: [] })), e => e.code === 'login');
  assert.throws(() => steam.parseOwnedApps('<html>connexion</html>'), e => e.code === 'format');
  assert.deepStrictEqual(steam.parseOwnedApps(JSON.stringify({ rgOwnedApps: [10, '20', 10, 'x'] })), ['10', '20']);
});

test('boutique : format de réponse inattendu (pas de champ « type ») -> rien d\'inventé, la suite est essayée', async () => {
  const sess = fakeSession({ pages: { 'dynamicstore/userdata': { text: USERDATA } } });
  await assert.rejects(
    steam.fetchOwnedViaStore(sess, async () => ({ ok: true, status: 200, json: async () => ({ response: { store_items: [{ id: 620, name: 'Portal 2' }] } }) }), () => {}),
    /aucun jeu/
  );
});

// --- 0.26 : méthode « jeton » sautée après un refus, applications inconnues de la boutique, rapport de synchronisation, réparation ---

function storeSession() {
  return fakeSession({ pages: {
    'store.steampowered.com/dynamicstore/userdata': { text: USERDATA },
    'chat/clientjstoken': { text: JSON.stringify({ logged_in: true, token: TOKEN3 }) }
  }, inPage: {} });
}

test('jeton refusé : la méthode est sautée pendant 24 h, puis retentée ; une nouvelle connexion la remet en jeu', async () => {
  const sess = storeSession();
  const logs = [];
  let now = Date.UTC(2026, 11, 9, 10, 0, 0);
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), clock: () => now, fetchImpl: async (u) => {
    if (/IPlayerService/.test(u)) return { ok: false, status: 401 };
    return { ok: true, status: 200, json: async () => ITEMS };
  } });
  const r1 = await svc.syncSteam();
  assert.ok(r1.ok, r1.message);
  assert.ok(/API avec le jeton refusée/.test(logs.join('\n')), 'premier essai : la méthode par jeton est tentée');
  assert.ok(svc.getState().settings.steamTokenDead && svc.getState().settings.steamTokenDead.steamId === '76561198000000001');
  const shopFetches = () => sess.calls.fetch.filter(u => !/\/stats\//.test(u)).length;   // 0.40.2 : la relecture des succès (page « stats ») tourne en arrière-plan, elle ne compte pas ici
  const fetchesAfterFirst = shopFetches();

  logs.length = 0; now += 3600 * 1000;   // une heure plus tard
  const r2 = await svc.syncSteam();
  assert.ok(r2.ok, r2.message);
  const j2 = logs.join('\n');
  assert.ok(/méthode par jeton ignorée/.test(j2), j2);
  assert.ok(!/API avec le jeton refusée|clientjstoken/.test(j2), 'plus aucun essai de jeton');
  assert.strictEqual(sess.calls.refresh, 1, 'pas de renouvellement de session la deuxième fois');
  assert.ok(shopFetches() - fetchesAfterFirst <= 2, 'seulement la liste de la boutique');
  assert.strictEqual(r2.ownedCount, 3);

  logs.length = 0; now += 25 * 3600 * 1000;   // plus de 24 h
  await svc.syncSteam();
  assert.ok(/API avec le jeton refusée/.test(logs.join('\n')), 'après 24 h : nouvel essai');

  // une nouvelle connexion remet la méthode complète en jeu
  now += 1000;
  assert.ok(svc.getState().settings.steamTokenDead);
  sess.login = async () => ({ ok: true, steamId: '76561198000000001' });
  await svc.steamLogin();
  assert.strictEqual(svc.getState().settings.steamTokenDead, null);
});

test('applications inconnues de la boutique : un vrai jeu est retrouvé par sa fiche, les DLC et fiches absentes sont ignorés, le journal donne les numéros', async () => {
  const sess = fakeSession({ pages: {
    'store.steampowered.com/dynamicstore/userdata': { text: JSON.stringify({ rgOwnedApps: [620, 99999, 88888] }) },
    'chat/clientjstoken': { text: JSON.stringify({ logged_in: true, token: TOKEN3 }) }
  }, inPage: {} });
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async (u) => {
    if (/IPlayerService/.test(u)) return { ok: false, status: 401 };
    if (/api\/appdetails/.test(u)) {
      const id = new URL(u).searchParams.get('appids');
      if (id === '99999') return { ok: true, status: 200, json: async () => ({ 99999: { success: true, data: { type: 'game', name: 'Vieux Jeu Retiré', genres: [{ description: 'Action' }], short_description: 'Un jeu.' } } }) };
      return { ok: true, status: 200, json: async () => ({ [id]: { success: false } }) };
    }
    return { ok: true, status: 200, json: async () => ({ response: { store_items: [
      { item_type: 0, id: 620, success: 1, name: 'Portal 2', appid: 620, type: 0 },
      { item_type: 0, id: 99999, success: 2 },
      { item_type: 0, id: 88888, success: 2 }
    ] } }) };
  } });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedCount, 2, 'Portal 2 + le jeu retrouvé');
  assert.ok(svc.getState().games.some(g => g.title === 'Vieux Jeu Retiré'));
  assert.ok(/applications inconnues de la boutique : 1 jeu retrouvé par sa fiche, 1 application ignorée/.test(res.message), res.message);
  const j = logs.join('\n');
  assert.ok(/2 application\(s\) possédée\(s\) inconnue\(s\) de la boutique \(numéros : 99999, 88888\)/.test(j), j);
  assert.ok(/2 application\(s\) inconnue\(s\) de la boutique -> 1 jeu\(x\) retrouvé\(s\) par leur fiche, 1 ignorée\(s\)/.test(j), j);
});

test('fiche absente dans la région : retentée une fois comme depuis les États-Unis (si demandé)', async () => {
  const urls = [];
  const fetchImpl = async (u) => {
    urls.push(u);
    const q = new URL(u).searchParams;
    if (q.get('cc') === 'us') return { ok: true, status: 200, json: async () => ({ 5: { success: true, data: { type: 'game', name: 'X', genres: [{ description: 'RPG' }], short_description: 'ok' } } }) };
    return { ok: true, status: 200, json: async () => ({ 5: { success: false } }) };
  };
  const plain = await steam.fetchStoreDetails('5', { fetchImpl });
  assert.strictEqual(plain.status, 'missing');
  assert.strictEqual(urls.length, 1, 'sans l\'option : une seule demande');
  const fb = await steam.fetchStoreDetails('5', { fetchImpl, regionFallback: true });
  assert.strictEqual(fb.status, 'ok');
  assert.strictEqual(fb.type, 'game');
  assert.strictEqual(fb.name, 'X');
  assert.deepStrictEqual(fb.data.genres, ['RPG']);
  const rl = await steam.fetchStoreDetails('5', { fetchImpl: async () => ({ status: 429, ok: false }), regionFallback: true });
  assert.strictEqual(rl.status, 'ratelimited');
});

test('rapport de synchronisation : une ligne par étape, une étape qui plante n\'arrête pas les autres', async () => {
  const sess = storeSession();
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async (u) => {
    if (/IPlayerService/.test(u)) return { ok: false, status: 401 };
    return { ok: true, status: 200, json: async () => ITEMS };
  } });
  svc._syncEpic = async () => { throw new Error('boum secret-123'); };
  const res = await svc.syncAll();
  assert.ok(res.ok, res.message);
  const rep = svc.getState().settings.syncReport;
  const by = Object.fromEntries(rep.steps.map(x => [x.name, x]));
  assert.strictEqual(by['Steam'].status, 'ok');
  assert.ok(/3 jeux possédés/.test(by['Steam'].message), by['Steam'].message);
  assert.strictEqual(by['Epic Games'].status, 'error');
  assert.ok(/erreur inattendue/.test(by['Epic Games'].message));
  assert.ok(rep.at);
  assert.ok(/Rapport : Steam -> OK/.test(logs.join('\n')) && /Rapport : Epic Games -> PROBLÈME/.test(logs.join('\n')));
  // le rapport est enregistré avec les réglages
  const raw = JSON.parse(JSON.stringify(svc.settings));
  assert.strictEqual(raw.syncReport.steps.length, rep.steps.length);
});

test('récupération des descriptions : compteurs dans le rapport, puis « Réparer » remet en file les jeux sans description ni genre', async () => {
  const logs = [];
  let phase = 1;
  const { svc } = await makeService({ log: m => logs.push(m), fetchImpl: async (u) => {
    if (/api\/appdetails/.test(u)) {
      const id = new URL(u).searchParams.get('appids');
      if (id === '10') return { ok: true, status: 200, json: async () => ({ 10: { success: true, data: { type: 'game', name: 'A', genres: [{ description: 'Action' }], short_description: 'Un jeu d\'action.' } } }) };
      if (id === '20') return phase === 1 ? { ok: true, status: 200, json: async () => ({ 20: { success: false } }) } : { ok: true, status: 200, json: async () => ({ 20: { success: true, data: { type: 'game', name: 'B', genres: [{ description: 'RPG' }], short_description: 'Un RPG.' } } }) };
      return { ok: false, status: 500 };
    }
    return { ok: false, status: 404 };
  } });
  for (const [id, name] of [['10', 'Jeu A'], ['20', 'Jeu B'], ['30', 'Jeu C']]) lib.upsert(svc.library, { title: name, launcher: 'Steam', externalId: id }, new Date().toISOString());
  const r = await svc.enrichSteam();
  assert.strictEqual(r.state, 'done');
  const e = svc.getState().settings.syncReport.enrich;
  assert.deepStrictEqual([e.total, e.ok, e.missing, e.failed], [3, 1, 1, 1]);
  assert.ok(e.problems.some(p => /Steam 20 : fiche absente/.test(p)) && e.problems.some(p => /Steam 30 : erreur de lecture/.test(p)), e.problems.join('|'));
  assert.ok(/Métadonnées : 1 fiche récupérée sur 3/.test(logs.join('\n')));
  assert.strictEqual(svc.missingMetadata().length, 2);

  phase = 2;   // Steam « répare » la fiche du jeu B ; le jeu C reste en erreur
  const rep = await svc.repairMetadata();
  assert.ok(rep.ok, rep.message);
  assert.strictEqual(rep.missing, 1, 'il reste le jeu C');
  assert.ok(/1 jeu n'a toujours ni description ni genre/.test(rep.message), rep.message);
  const b = svc.getState().games.find(g => g.title === 'Jeu B');
  assert.deepStrictEqual(b.genres, ['RPG']);

  const none = await makeService({});
  const rr = await none.svc.repairMetadata();
  assert.ok(rr.ok && /Rien à réparer/.test(rr.message));
});
