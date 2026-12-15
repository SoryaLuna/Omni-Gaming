'use strict';
// 0.34.1 : la synchronisation Steam utilise le jeton web de la session (cookie « steamLoginSecure ») : heures de jeu du compte, derniers lancements,
// succès, sans dépendre des pages de Steam qui ne donnent plus de jeton.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const Module = require('module');
const { EventEmitter } = require('events');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { emptyLibrary } = require('../src/core/library');
const steam = require('../src/core/steam');

const b64url = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ID = '76561198000000001';
const nowSec = () => Math.floor(Date.now() / 1000);
const jwt = (aud, expIn, sig) => b64url({ alg: 'EdDSA', typ: 'JWT' }) + '.' + b64url({ sub: ID, aud, exp: nowSec() + expIn }) + '.' + (sig || 'signature-secrete');
const cookie = (token) => ID + '%7C%7C' + encodeURIComponent(token);

// ---- le cookie ----
test('0.34.1 : le jeton web est la partie du cookie qui suit « || » ; un cookie sans jeton web donne rien', () => {
  const t = jwt(['web:store'], 3600);
  assert.strictEqual(steam.tokenFromCookie(cookie(t)), t);
  assert.strictEqual(steam.tokenFromCookie(ID + '||' + t), t);
  assert.strictEqual(steam.tokenFromCookie(ID + '%7C%7Cpas-un-jeton'), '');
  assert.strictEqual(steam.tokenFromCookie('bidon'), '');
  assert.strictEqual(steam.tokenFromCookie(''), '');
  assert.strictEqual(steam.tokenFromCookie(null), '');
});

// ---- la session lit ses cookies (faux electron) ----
function loadSession(state) {
  const ses = {
    cookies: { get: async () => state.cookies },
    setPermissionRequestHandler() {}, getUserAgent: () => 'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36', setUserAgent() {}
  };
  const orig = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { BrowserWindow: class extends EventEmitter {}, session: { fromPartition: () => ses } };
    return orig.call(this, request, ...rest);
  };
  try { delete require.cache[require.resolve('../src/steam-session')]; return require('../src/steam-session'); } finally { Module._load = orig; }
}

test('0.34.1 : jetons de la session : seulement les valides, les plus durables d\'abord, boutique et communauté, jamais d\'autre site', async () => {
  const state = { cookies: [] };
  const { createSteamSession } = loadSession(state);
  const sess = createSteamSession({});
  assert.deepStrictEqual(await sess.cookieTokens(), []);
  const store = jwt(['web:store'], 3600, 'sig-boutique');
  const comm = jwt(['web:community'], 80000, 'sig-communaute');
  const old = jwt(['web:store'], -60, 'sig-expiree');
  state.cookies = [
    { name: 'steamLoginSecure', value: cookie(store), domain: 'store.steampowered.com' },
    { name: 'steamLoginSecure', value: cookie(comm), domain: '.steamcommunity.com' },
    { name: 'steamLoginSecure', value: cookie(old), domain: 'help.steampowered.com' },
    { name: 'steamLoginSecure', value: cookie(jwt(['web'], 9999, 'sig-etrangere')), domain: 'example.com' },
    { name: 'steamLoginSecure', value: ID + '%7C%7Cpas-un-jeton', domain: 'checkout.steampowered.com' },
    { name: 'steamRefresh_steam', value: 'secret-renouvellement', domain: 'login.steampowered.com' }
  ];
  assert.deepStrictEqual(await sess.cookieTokens(), [comm, store]);
});

// ---- la synchronisation ----
function fakeSession(tokens, extra) {
  const calls = { fetch: [], page: [], xhr: [], refresh: 0, cookieTokens: 0 };
  return Object.assign({
    calls,
    status: async () => ({ loggedIn: true, steamId: ID }),
    login: async () => ({ ok: false, canceled: true }), logout: async () => {},
    diagnose: async () => 'store.steampowered.com : valide encore 2 h · jeton de renouvellement présent',
    cookieTokens: async () => { calls.cookieTokens++; return tokens; },
    fetchTextFromPage: async (url) => { calls.xhr.push(url); return { ok: true, status: 200, url, text: '<html><head><title>Compte de quelquun</title></head></html>' }; },
    fetchTextInPage: async (url) => { calls.page.push(url); return { ok: true, status: 200, url, text: '<html><head><title>Compte de quelquun</title></head></html>' }; },
    refresh: async () => { calls.refresh++; return { ok: true, renewed: false }; },
    fetchText: async (url) => {
      calls.fetch.push(url);
      if (/pointssummary|clientjstoken/.test(url)) return { ok: true, status: 200, url, text: /clientjstoken/.test(url) ? JSON.stringify({ logged_in: true, token: 'code-a-usage-unique-pas-un-jwt' }) : '<html><head><title>Compte de quelquun</title></head></html>' };
      if (/dynamicstore\/userdata/.test(url)) return { ok: true, status: 200, url, text: JSON.stringify({ rgOwnedApps: [620, 730] }) };
      return { ok: false, status: 404, url, text: '' };
    }
  }, extra || {});
}
const API_GAMES = { response: { game_count: 3, games: [
  { appid: 620, name: 'Portal 2', playtime_forever: 74070, rtime_last_played: 1750000000 },
  { appid: 1245620, name: 'ELDEN RING', playtime_forever: 600 },
  { appid: 730, name: 'Counter-Strike 2', playtime_forever: 0 }
] } };
async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0341-'));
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

test('0.34.1 : le jeton de la session donne tout de suite les heures de jeu du compte, sans toucher aux pages de Steam', async () => {
  const token = jwt(['web:store'], 3600, 'signature-reelle-boutique');
  const sess = fakeSession([token]);
  const logs = [];
  const urls = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async (u) => { urls.push(u); return { ok: true, status: 200, json: async () => API_GAMES }; } });
  const res = await svc.syncSteam();
  assert.ok(res.ok, res.message);
  assert.strictEqual(res.ownedBy, 'connexion');
  assert.strictEqual(res.ownedCount, 3);
  const owned = urls.filter(x => !/IFamilyGroupsService/.test(x));   // 0.39 : la Steam Famille a sa propre demande, après celle-ci
  assert.strictEqual(owned.length, 1);
  const u = new URL(owned[0]);
  assert.ok(/IPlayerService\/GetOwnedGames\/v1/.test(u.pathname));
  assert.strictEqual(u.searchParams.get('access_token'), token, 'le jeton de la session est envoyé à l\'API de Steam');
  assert.strictEqual(u.searchParams.get('steamid'), ID);
  assert.strictEqual(sess.calls.fetch.length, 0, 'aucune page de Steam lue');
  assert.strictEqual(sess.calls.xhr.length + sess.calls.page.length, 0, 'aucune fenêtre cachée');
  assert.strictEqual(sess.calls.refresh, 0);
  const games = svc.getState().games;
  assert.strictEqual(games.find(g => g.title === 'Portal 2').sources[0].hours, 1234.5, 'heures du compte');
  assert.ok(games.find(g => g.title === 'Portal 2').sources[0].lastPlayed, 'dernière partie du compte');
  assert.strictEqual(svc.getState().settings.steamTokenDead || null, null);
  const j = logs.join('\n');
  assert.ok(/1 jeton\(s\) de connexion valide\(s\)/.test(j) && /audience web:store/.test(j), j);
  assert.ok(/3 jeux reçus par l'API avec le jeton/.test(j), j);
  assert.ok(!j.includes('signature-reelle-boutique') && !j.includes(token), 'le jeton n\'est jamais écrit dans le journal');
});

test('0.34.1 : un jeton refusé (401) passe au suivant ; tous refusés -> repli sur la boutique, journal sans jeton, méthode lente sautée 24 h mais jeton de la session retenté', async () => {
  const t1 = jwt(['web:community'], 80000, 'sig-un'), t2 = jwt(['web:store'], 3600, 'sig-deux');
  const sess = fakeSession([t1, t2]);
  const logs = [];
  let now = Date.UTC(2026, 11, 11, 10, 0, 0);
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), clock: () => now, fetchImpl: async (u) => {
    if (/IPlayerService/.test(u)) return { ok: false, status: 401 };
    return { ok: true, status: 200, json: async () => ({ response: { store_items: [
      { item_type: 0, id: 620, success: 1, name: 'Portal 2', appid: 620, type: 0 }, { item_type: 0, id: 730, success: 1, name: 'Counter-Strike 2', appid: 730, type: 0 }] } }) };
  } });
  const r1 = await svc.syncSteam();
  assert.ok(r1.ok, r1.message);
  let j = logs.join('\n');
  assert.strictEqual((j.match(/API avec le jeton refusée/g) || []).length, 2, 'les deux jetons de la session (le code à usage unique des anciennes méthodes n\'est pas envoyé)');
  assert.ok(/audience web:community/.test(j) && /audience web:store/.test(j));
  assert.ok(/code reçu ignoré : ce n'est pas un jeton web/.test(j), 'le code à usage unique du chat n\'est pas envoyé à l\'API');
  assert.ok(!/sig-un|sig-deux/.test(j));
  assert.ok(svc.getState().settings.steamTokenDead, 'méthode lente mise en pause');
  const dead = svc.getState().settings.steamTokenDead;
  // 1 h plus tard : pause, mais les jetons de la session sont retentés (une requête chacun), sans fenêtre cachée ni page
  logs.length = 0; now += 3600 * 1000;
  const shopFetches = () => sess.calls.fetch.filter(u => !/\/stats\//.test(u)).length;   // 0.40.2 : la relecture des succès (page « stats ») tourne en arrière-plan, elle ne compte pas ici
  const fetchesBefore = shopFetches();
  await svc.syncSteam();
  j = logs.join('\n');
  assert.strictEqual((j.match(/API avec le jeton refusée/g) || []).length, 2, j);
  assert.ok(/méthode par jeton ignorée/.test(j));
  assert.ok(!/clientjstoken|pointssummary/.test(j));
  assert.strictEqual(shopFetches() - fetchesBefore, 1, 'seulement la liste de la boutique');
  assert.deepStrictEqual(svc.getState().settings.steamTokenDead, dead, 'la pause de 24 h n\'est pas prolongée');
});

test('0.34.1 : un jeton de la session accepté pendant la pause remet la méthode complète en jeu', async () => {
  const token = jwt(['web:store'], 3600);
  const sess = fakeSession([token]);
  let accept = false;
  const { svc } = await makeService({ steamSession: sess, fetchImpl: async (u) => {
    if (/IPlayerService/.test(u)) return accept ? { ok: true, status: 200, json: async () => API_GAMES } : { ok: false, status: 401 };
    return { ok: true, status: 200, json: async () => ({ response: { store_items: [{ item_type: 0, id: 620, success: 1, name: 'Portal 2', appid: 620, type: 0 }] } }) };
  } });
  await svc.syncSteam();
  assert.ok(svc.getState().settings.steamTokenDead);
  accept = true;
  const r = await svc.syncSteam();
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.ownedCount, 3);
  assert.strictEqual(svc.getState().settings.steamTokenDead || null, null);
});

test('0.34.1 : session sans méthode « cookieTokens » (ancienne) : rien ne casse, les anciennes méthodes servent', async () => {
  const sess = fakeSession([]);
  delete sess.cookieTokens;
  const { svc } = await makeService({ steamSession: sess, fetchImpl: async (u) => /IPlayerService/.test(u) ? { ok: false, status: 401 } : { ok: true, status: 200, json: async () => ({ response: { store_items: [{ item_type: 0, id: 620, success: 1, name: 'Portal 2', appid: 620, type: 0 }] } }) } });
  const r = await svc.syncSteam();
  assert.ok(r.ok, r.message);
});

test('0.34.1 : jeton qui n\'est pas un jeton web : le journal dit pourquoi l\'audience est illisible (sans la valeur)', () => {
  const d = steam.describeToken('code-a-usage-unique-0123456789');
  assert.ok(/ce n'est pas un jeton web : 30 caractères/.test(d), d);
  assert.ok(!/usage-unique/.test(d));
  assert.ok(/audience web:store/.test(steam.describeToken(jwt(['web:store'], 3600))));
});

// ---- les succès ----
const ACH = { playerstats: { steamID: ID, gameName: 'Portal 2', success: true, achievements: [
  { apiname: 'A1', achieved: 1, unlocktime: 1700000000, name: 'Premier pas', description: 'Finir le tutoriel' },
  { apiname: 'A2', achieved: 0, unlocktime: 0, name: 'Secret', description: '' }
] } };

test('0.34.1 : succès par l\'API avec le jeton de la session : noms français, dates, jamais le jeton dans le journal', async () => {
  const token = jwt(['web:store'], 3600, 'sig-succes');
  const sess = fakeSession([token]);
  const logs = [];
  const urls = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async (u) => {
    urls.push(u);
    if (/GetOwnedGames/.test(u)) return { ok: true, status: 200, json: async () => API_GAMES };
    return { ok: true, status: 200, json: async () => ACH };
  } });
  await svc.syncSteam();
  const g = svc.getState().games.find(x => x.title === 'Portal 2');
  const r = await svc.loadAchievements(g.id, 0);
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual([r.achievements.unlocked, r.achievements.total], [1, 2]);
  assert.strictEqual(r.achievements.list[0].name, 'Premier pas');
  assert.strictEqual(r.achievements.list[0].at, 1700000000);
  assert.strictEqual(r.achievements.list[1].done, false);
  assert.strictEqual(r.achievements.lang, 'fr');
  const u = new URL(urls.find(x => /GetPlayerAchievements/.test(x)));
  assert.strictEqual(u.searchParams.get('appid'), '620');
  assert.strictEqual(u.searchParams.get('l'), 'french');
  assert.strictEqual(u.searchParams.get('access_token'), token);
  assert.strictEqual(sess.calls.fetch.filter(x => /stats\//.test(x)).length, 0, 'la page XML n\'est pas lue quand l\'API répond');
  assert.ok(!logs.join('\n').includes(token));
});

test('0.34.1 : jeu sans succès (HTTP 400 « no stats ») : noté, message clair, pas de page XML', async () => {
  const sess = fakeSession([jwt(['web:store'], 3600)]);
  const { svc } = await makeService({ steamSession: sess, fetchImpl: async (u) => {
    if (/GetOwnedGames/.test(u)) return { ok: true, status: 200, json: async () => API_GAMES };
    return { ok: false, status: 400, json: async () => ({ playerstats: { error: 'Requested app has no stats', success: false } }) };
  } });
  await svc.syncSteam();
  const g = svc.getState().games.find(x => x.title === 'Portal 2');
  const r = await svc.loadAchievements(g.id, 0);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.none, true);
  assert.deepStrictEqual([g.sources[0].achievements.unlocked, g.sources[0].achievements.total], [0, 0]);
  assert.strictEqual(sess.calls.fetch.filter(x => /stats\//.test(x)).length, 0);
});

test('0.34.1 : API des succès refusée -> repli sur la page XML de la communauté, avec une ligne de journal sans jeton', async () => {
  const token = jwt(['web:store'], 3600, 'sig-xyz');
  const xml = '<playerstats><achievements><achievement closed="1"><name>Via XML</name><description>d</description></achievement></achievements></playerstats>';
  const sess = fakeSession([token], {});
  const origFetch = sess.fetchText;
  sess.fetchText = async (url) => /stats\//.test(url) ? (sess.calls.fetch.push(url), { ok: true, status: 200, url, text: xml }) : origFetch(url);
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async (u) => {
    if (/GetOwnedGames/.test(u)) return { ok: true, status: 200, json: async () => API_GAMES };
    return { ok: false, status: 401, json: async () => ({}) };
  } });
  await svc.syncSteam();
  const g = svc.getState().games.find(x => x.title === 'Portal 2');
  const r = await svc.loadAchievements(g.id, 0);
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.achievements.list[0].name, 'Via XML');
  const j = logs.join('\n');
  assert.ok(/l'API avec le jeton de la session n'a pas répondu -> .*HTTP 401/.test(j), j);
  assert.ok(!j.includes(token) && !/access_token=eyA/.test(j));
});

test('0.34.1 : une page web au lieu du XML n\'est plus prise pour « reconnecte-toi » ; une vraie page de connexion, si', () => {
  assert.strictEqual(steam.classifyStatsResponse('<html><head><title>Communauté Steam :: Pseudo</title></head><body><a href="/login/home/">login</a></body></html>'), 'html');
  assert.strictEqual(steam.classifyStatsResponse('<html><head><title>Sign In</title></head><body></body></html>'), 'login');
  assert.strictEqual(steam.classifyStatsResponse('<!DOCTYPE html><html><body>Sign in to Steam</body></html>'), 'login');
});

test('0.34.1 : succès par l\'API : formes de réponse inattendues -> erreur claire, rien d\'inventé', async () => {
  const f = j => async () => ({ ok: true, status: 200, json: async () => j });
  const base = { accessToken: jwt(['web'], 100), steamId: ID, appid: '620' };
  await assert.rejects(steam.fetchAchievementsViaToken(Object.assign({ fetchImpl: f({ autre: 1 }) }, base)), /illisible/);
  await assert.rejects(steam.fetchAchievementsViaToken(Object.assign({ fetchImpl: f({ playerstats: { success: false, error: 'Profile is not public' } }) }, base)), /Profile is not public/);
  assert.deepStrictEqual(await steam.fetchAchievementsViaToken(Object.assign({ fetchImpl: f({ playerstats: { success: false, error: 'Requested app has no stats' } }) }, base)), { none: true });
  await assert.rejects(steam.fetchAchievementsViaToken({ accessToken: '', steamId: ID, appid: '620', fetchImpl: f({}) }), /incomplets/);
  const e = await steam.fetchAchievementsViaToken(Object.assign({ fetchImpl: async () => ({ ok: false, status: 403 }) }, base)).catch(x => x);
  assert.strictEqual(e.code, 'login');
  assert.strictEqual(e.status, 403);
});

test('0.34.1 : aucun jeton valide (session restée fermée plus de 24 h) : la session est renouvelée AVANT tout essai, puis le nouveau jeton sert', async () => {
  const token = jwt(['web:store'], 3600, 'sig-renouvele');
  let renewed = false;
  const sess = fakeSession([], {});
  sess.cookieTokens = async () => { sess.calls.cookieTokens++; return renewed ? [token] : []; };
  sess.refresh = async () => { sess.calls.refresh++; renewed = true; return { ok: true, renewed: true }; };
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async (u) => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  const r = await svc.syncSteam();
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.ownedCount, 3);
  assert.strictEqual(sess.calls.refresh, 1);
  assert.strictEqual(sess.calls.fetch.length + sess.calls.xhr.length + sess.calls.page.length, 0, 'aucune page essayée avant le renouvellement');
  const j = logs.join('\n');
  assert.ok(/aucun jeton de connexion valide, renouvellement de la session/.test(j) && /session renouvelée/.test(j), j);
  assert.ok(!j.includes(token));
});

test('0.34.1 : pendant la pause de la méthode lente, une session sans jeton valide est aussi renouvelée une fois', async () => {
  const token = jwt(['web:store'], 3600);
  let renewed = false, calls = 0;
  const sess = fakeSession([], {});
  sess.cookieTokens = async () => (renewed ? [token] : []);
  sess.refresh = async () => { calls++; renewed = true; return { ok: true, renewed: true }; };
  const { svc } = await makeService({ steamSession: sess, fetchImpl: async () => ({ ok: true, status: 200, json: async () => API_GAMES }) });
  svc.settings.steamTokenDead = { at: svc.clock(), steamId: ID };
  const r = await svc.syncSteam();
  assert.ok(r.ok, r.message);
  assert.strictEqual(calls, 1);
  assert.strictEqual(r.ownedCount, 3);
  assert.strictEqual(svc.getState().settings.steamTokenDead || null, null);
});

test('0.34.1 : refus de l\'API : le journal note le code de résultat de Steam (« x-eresult »), jamais le jeton', async () => {
  const token = jwt(['web:store'], 3600, 'sig-refus');
  const sess = fakeSession([token]);
  const logs = [];
  const { svc } = await makeService({ steamSession: sess, log: m => logs.push(m), fetchImpl: async (u) => {
    if (/IPlayerService/.test(u)) return { ok: false, status: 401, headers: { get: n => (n === 'x-eresult' ? '15' : null) } };
    return { ok: true, status: 200, json: async () => ({ response: { store_items: [{ item_type: 0, id: 620, success: 1, name: 'Portal 2', appid: 620, type: 0 }] } }) };
  } });
  await svc.syncSteam();
  const j = logs.join('\n');
  assert.ok(/API avec le jeton refusée -> Steam a refusé la session\. \(HTTP 401, code Steam 15\)/.test(j), j);
  assert.ok(!j.includes('sig-refus'));
});

test('0.34.1 : noms des membres de la Steam Famille : lus avec la session (moins limitée), demande anonyme en secours', async () => {
  const xml = n => '<profile><steamID><![CDATA[' + n + ']]></steamID></profile>';
  const asked = [];
  const r1 = await steam.fetchPersonaNames(['76561198000000002'], {
    fetchImpl: async () => { throw new Error('ne doit pas servir'); },
    readText: async (u) => { asked.push(u); return { ok: true, status: 200, text: xml('Maman') }; }
  });
  assert.deepStrictEqual(r1.names, { '76561198000000002': 'Maman' });
  assert.ok(/profiles\/76561198000000002\/\?xml=1/.test(asked[0]));
  // la session ne répond pas : la demande anonyme prend le relais
  const r2 = await steam.fetchPersonaNames(['76561198000000003'], {
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => xml('Papa') }),
    readText: async () => { throw new Error('session muette'); }
  });
  assert.deepStrictEqual(r2.names, { '76561198000000003': 'Papa' });
  // 429 : on s'arrête sans insister
  let n = 0;
  const r3 = await steam.fetchPersonaNames(['76561198000000004', '76561198000000005'], {
    fetchImpl: async () => { n++; return { ok: false, status: 429, text: async () => '' }; }
  });
  assert.strictEqual(n, 1);
  assert.deepStrictEqual(r3.names, {});
});
