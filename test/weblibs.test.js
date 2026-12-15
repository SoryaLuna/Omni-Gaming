'use strict';
// Comptes lus par session web (Battle.net, EA) : lecture des réponses, connexion, synchronisation sans doublon.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const weblibs = require('../src/core/weblibs');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { emptyLibrary } = require('../src/core/library');

const json = (status, data, url) => ({ ok: status >= 200 && status < 300, status, url: url || '', text: typeof data === 'string' ? data : JSON.stringify(data) });

// Faux « fetch avec la session » : réponses fixes par début d'adresse ; on garde la trace des appels.
function fakeFetch(routes) {
  const calls = [];
  const fn = async (partition, url, opts) => {
    calls.push({ partition, url, headers: (opts && opts.headers) || {}, method: opts && opts.method, body: opts && opts.body });
    for (const [prefix, res] of Object.entries(routes)) {
      if (url.startsWith(prefix)) return typeof res === 'function' ? res(url, opts) : res;
    }
    return json(404, 'introuvable', url);
  };
  fn.calls = calls;
  return fn;
}

const BN_URL = 'https://account.battle.net/api/games-and-subs';
const BN_OK = { games: [
  { titleId: 5730135, localizedGameName: 'Diablo III', gameAccountName: 'x' },
  { titleId: 1, localizedGameName: 'World of Warcraft' },
  { titleId: 2, localizedGameName: 'Diablo III' },
  { titleId: 3, localizedGameName: 'Jeu Blizzard futur' },
  { titleId: 4, localizedGameName: 'Battle.net' },
  { titleId: 5 }
], subs: [] };

test('Battle.net : lecture de la liste (doublons, Battle.net lui-même et entrées sans nom ignorés)', () => {
  const g = weblibs.parseBattlenetGames(BN_OK);
  assert.deepStrictEqual(g.map(x => x.title), ['Diablo III', 'World of Warcraft', 'Jeu Blizzard futur']);
  assert.strictEqual(g[0].id, 'D3', 'même identifiant que la détection locale');
  assert.strictEqual(g[0].installUri, 'battlenet://D3');
  assert.strictEqual(g[2].id, 'Jeu Blizzard futur');
  assert.strictEqual(g[2].installUri, 'battlenet://', 'code inconnu : on ouvre simplement l\'application Battle.net');
  // Autre forme : liste quelconque dont les objets ont un nom
  assert.deepStrictEqual(weblibs.parseBattlenetGames({ zut: [{ gameName: 'StarCraft II' }] }).map(x => x.title), ['StarCraft II']);
  assert.deepStrictEqual(weblibs.parseBattlenetGames(null), []);
  assert.deepStrictEqual(weblibs.parseBattlenetGames({ games: 'pas une liste' }), []);
});

test('EA : titres lisibles et jeux de base seulement', () => {
  assert.strictEqual(weblibs.titleFromOfferPath('/battlefield/battlefield-4/standard-edition'), 'Battlefield 4');
  assert.strictEqual(weblibs.titleFromOfferPath('/fifa/fifa-ii'), 'Fifa II');
  assert.strictEqual(weblibs.titleFromOfferPath(''), '');
  const g = weblibs.parseEaEntitlements({ entitlements: [
    { offerId: 'A', offerType: 'basegame', offerPath: '/battlefield/battlefield-4/standard-edition' },
    { offerId: 'B', offerType: 'DLC', offerPath: '/battlefield/battlefield-4/dlc-china-rising' },
    { offerId: 'C', displayName: 'Mass Effect Legendary Edition' },
    { offerId: 'D', offerType: 'Basegame', offerPath: '/battlefield/battlefield-4/premium' },
    { offerId: 'E' }
  ] });
  assert.deepStrictEqual(g.map(x => [x.id, x.title]), [['A', 'Battlefield 4'], ['C', 'Mass Effect Legendary Edition']]);
  assert.deepStrictEqual(weblibs.parseEaEntitlements(null), []);
  // 0.28 : « Installer » ouvre la bibliothèque de l'application EA (le lien d'un jeu précis, avec l'identifiant d'offre, est refusé par l'appli EA :
  // « Vous n'avez pas accès à ceci »). Aucun identifiant venu du réseau n'entre donc plus dans un lien.
  assert.strictEqual(weblibs.EA_LIBRARY_URI, 'origin2://library/open');
  assert.strictEqual(g[0].installUri, 'origin2://library/open');
  assert.ok(g.every(x => !/offerIds|autoDownload/.test(x.installUri)), 'plus de lien de jeu précis');
});

test('adresses : seules les adresses https du service sont lues', () => {
  const p = weblibs.PLATFORMS['Battle.net'];
  assert.strictEqual(weblibs.isAllowedUrl(p, 'https://account.battle.net/api/x'), true);
  assert.strictEqual(weblibs.isAllowedUrl(p, 'http://account.battle.net/api/x'), false);
  assert.strictEqual(weblibs.isAllowedUrl(p, 'https://battle.net.evil.example/'), false);
  assert.strictEqual(weblibs.isAllowedUrl(weblibs.PLATFORMS.EA, 'https://gateway.ea.com/proxy/identity/pids/me'), true);
  assert.strictEqual(weblibs.isAllowedUrl(weblibs.PLATFORMS.EA, 'https://api1.origin.com/ecommerce2/x'), true);
  assert.strictEqual(weblibs.isAllowedUrl(weblibs.PLATFORMS.EA, 'https://autre.example/'), false);
});

function bnAccount(routes, extra) {
  const f = fakeFetch(routes);
  const logs = [];
  const acct = weblibs.createWebAccount(Object.assign({
    platform: weblibs.PLATFORMS['Battle.net'], fetchSession: f, log: m => logs.push(m),
    openLogin: async () => ({ ok: true }), clear: async () => {}
  }, extra || {}));
  return { acct, f, logs };
}

test('Battle.net : connecté, déconnecté, réponse inattendue', async () => {
  const ok = bnAccount({ [BN_URL]: json(200, BN_OK) });
  const st = await ok.acct.status();
  assert.deepStrictEqual([st.loggedIn, st.count], [true, 3]);
  assert.strictEqual(ok.f.calls[0].partition, 'persist:shop-battlenet');
  assert.ok(ok.logs.length === 1 && /Connexion Battle\.net : connecté/.test(ok.logs[0]), 'la vérification d\'état ne note que l\'état (0.39.0), une seule fois : ' + ok.logs.join('|'));
  await ok.acct.status();
  assert.strictEqual(ok.logs.length, 1, 'inchangé : pas de nouvelle ligne');
  const r = await ok.acct.fetchOwned();
  assert.strictEqual(r.games.length, 3);
  assert.ok(ok.logs.some(l => /HTTP 200/.test(l)) && ok.logs.some(l => /champs reçus : games\[6\], subs\[0\] → 3 jeu/.test(l)), ok.logs.join('|'));

  for (const res of [json(401, ''), json(403, ''), json(200, '<html>connexion</html>'), json(200, '{}', 'https://account.battle.net/login?x=1')]) {
    const out = bnAccount({ [BN_URL]: res });
    const s = await out.acct.status();
    assert.strictEqual(s.loggedIn, false);
    assert.strictEqual(s.code, 'login', JSON.stringify(res).slice(0, 60));
  }
  const bad = bnAccount({ [BN_URL]: json(500, 'erreur') });
  const sb = await bad.acct.status();
  assert.deepStrictEqual([sb.loggedIn, sb.code], [false, 'format']);
  assert.match(sb.message, /HTTP 500/);
  const weird = bnAccount({ [BN_URL]: json(200, { autre: 1 }) });
  assert.strictEqual((await weird.acct.status()).code, 'format', 'réponse JSON sans liste de jeux');
});

const EA_AUTH = 'https://accounts.ea.com/connect/auth';
const EA_ME = 'https://gateway.ea.com/proxy/identity/pids/me';
const EA_ENT = 'https://api1.origin.com/ecommerce2/consolidatedentitlements/';
const EA_JUNO = 'https://service-aggregation-layer.juno.ea.com/graphql';
const juno = items => json(200, { data: { me: { ownedGameProducts: { items } } } });
const prod = (id, name, gameType, methods) => ({ originOfferId: 'O' + id, product: { id, name, gameSlug: name.toLowerCase().replace(/ /g, '-'), baseItem: { gameType }, gameProductUser: { ownershipMethods: methods || ['ASSOCIATION'], entitlementId: 'E' + id } } });

function eaAccount(routes) {
  const f = fakeFetch(routes);
  const logs = [];
  const acct = weblibs.createWebAccount({ platform: weblibs.PLATFORMS.EA, fetchSession: f, log: m => logs.push(m), openLogin: async () => ({ ok: true }), clear: async () => {} });
  return { acct, f, logs };
}

test('EA : le jeton sert au service Juno de l\'application EA (GraphQL) ; rien du jeton dans le journal', async () => {
  const out = eaAccount({
    [EA_AUTH]: json(200, { access_token: 'SECRET-TOKEN', token_type: 'Bearer', expires_in: 3600 }),
    [EA_JUNO]: juno([
      prod('1', 'FIFA 23', 'BASE_GAME'),
      prod('2', 'Battlefield 4', 'BASE_GAME'),
      prod('3', 'Battlefield 4 Premium Pack', 'BASE_GAME'),
      prod('4', 'The Sims 4 Cats & Dogs', 'DLC'),
      prod('5', 'Jeu Game Pass', 'BASE_GAME', ['XGP_VAULT']),
      prod('6', 'Apex Legends', 'BASE_GAME', ['ASSOCIATION', 'XGP_VAULT']),
      prod('7', 'fifa 23', 'BASE_GAME'),
      { originOfferId: 'x', product: null }
    ])
  });
  const r = await out.acct.fetchOwned();
  assert.deepStrictEqual(r.games.map(g => g.title), ['FIFA 23', 'Battlefield 4', 'Apex Legends'], 'extensions, packs, Game Pass seul et doublons écartés');
  assert.strictEqual(out.f.calls.length, 2, 'jeton + liste : plus besoin d\'identité ni de l\'ancienne adresse');
  const c = out.f.calls[1];
  assert.strictEqual(c.url, EA_JUNO);
  assert.strictEqual(c.method, 'POST');
  assert.strictEqual(c.headers.Authorization, 'Bearer SECRET-TOKEN');
  assert.strictEqual(c.headers['Content-Type'], 'application/json');
  const q = JSON.parse(c.body).query;
  assert.match(q, /ownedGameProducts/);
  assert.match(q, /platforms: \[PC\]/);
  assert.ok(!out.logs.join('\n').includes('SECRET-TOKEN'), 'le jeton n\'apparaît jamais dans le journal');
  assert.ok(out.logs.some(l => /EA : jeton de session, HTTP 200/.test(l)));
  assert.ok(out.logs.some(l => /service Juno\), HTTP 200/.test(l)));
  assert.ok(out.logs.some(l => /3 jeu\(x\) lisible/.test(l)));
});

test('EA : si Juno refuse, on journalise la raison et on essaie l\'ancienne méthode', async () => {
  const bad = eaAccount({
    [EA_AUTH]: json(200, { access_token: 'T' }),
    [EA_JUNO]: json(400, { errors: [{ message: 'PersistedQueryNotFound' }] }),
    [EA_ME]: json(200, { pid: { pidId: 123456 } }),
    [EA_ENT]: json(200, { entitlements: [{ offerId: 'A', offerType: 'basegame', offerPath: '/fifa/fifa-23/standard' }] })
  });
  const r = await bad.acct.fetchOwned();
  assert.deepStrictEqual(r.games.map(g => g.title), ['Fifa 23']);
  assert.ok(bad.logs.some(l => /Juno signale : PersistedQueryNotFound/.test(l)));
  assert.ok(bad.f.calls[3].url.includes('/123456?'), bad.f.calls[3].url);

  const down = eaAccount({ [EA_AUTH]: json(200, { access_token: 'T' }), [EA_JUNO]: () => { throw new Error('réseau coupé'); }, [EA_ME]: json(404, 'non') });
  const s = await down.acct.status();
  assert.strictEqual(s.code, 'format');
  const loud = eaAccount({ [EA_AUTH]: json(200, { access_token: 'T' }), [EA_JUNO]: json(403, '<html>Accès refusé</html>'), [EA_ME]: json(404, 'non') });
  await assert.rejects(loud.acct.fetchOwned(), /service de l'application EA a refusé/);
  assert.ok(loud.logs.some(l => /autre chose que du JSON : <html>Accès refusé/.test(l)));
  assert.ok(loud.logs.some(l => /HTTP 403/.test(l)));
  const broken = eaAccount({ [EA_AUTH]: json(200, { access_token: 'T' }), [EA_JUNO]: () => { throw new Error('réseau coupé'); }, [EA_ME]: json(404, 'non') });
  await assert.rejects(broken.acct.fetchOwned(), /EA n'a pas donné la liste/);
  assert.ok(broken.logs.some(l => /Juno injoignable : réseau coupé/.test(l)));
});

test('EA : lecture de la réponse Juno', () => {
  assert.strictEqual(weblibs.parseEaJuno(null), null);
  assert.strictEqual(weblibs.parseEaJuno({ data: { me: null } }), null, 'réponse sans liste : on tentera l\'autre méthode');
  assert.deepStrictEqual(weblibs.parseEaJuno({ data: { me: { ownedGameProducts: { items: [] } } } }), [], 'compte sans jeu : liste vide, pas une erreur');
  const g = weblibs.parseEaJuno({ data: { me: { ownedGameProducts: { items: [{ originOfferId: 'Origin.OFR.1', product: { name: '', gameSlug: 'mass-effect-legendary-edition' } }] } } } });
  assert.deepStrictEqual(g.map(x => [x.id, x.title]), [['Origin.OFR.1', 'Mass Effect Legendary Edition']]);
  assert.ok(weblibs.isAllowedUrl(weblibs.PLATFORMS.EA, weblibs.EA_JUNO_URL));
});

test('EA : pas connecté, ou une étape change de forme', async () => {
  const notIn = eaAccount({ [EA_AUTH]: json(200, { error: 'login_required' }) });
  const s1 = await notIn.acct.status();
  assert.deepStrictEqual([s1.loggedIn, s1.code], [false, 'login']);
  assert.strictEqual(notIn.f.calls.length, 1, 'on s\'arrête dès que le jeton manque');

  const noMe = eaAccount({ [EA_AUTH]: json(200, { access_token: 't' }), [EA_ME]: json(404, 'non') });
  assert.strictEqual((await noMe.acct.status()).code, 'format');

  const gone = eaAccount({ [EA_AUTH]: json(200, { access_token: 't' }), [EA_JUNO]: json(404, 'non'), [EA_ME]: json(200, { pid: { pidId: 1 } }), [EA_ENT]: json(404, 'plus là') });
  const s3 = await gone.acct.status();
  assert.strictEqual(s3.code, 'format');
  assert.match(s3.message, /HTTP 404/);
});

test('connexion : la fenêtre surveille la connexion, une fermeture à la main est vérifiée quand même', async () => {
  let polled = null;
  let loggedIn = false;
  let userLogsIn = true;
  const f = async () => (loggedIn ? json(200, BN_OK) : json(401, ''));
  const logs = [];
  const acct = weblibs.createWebAccount({
    platform: weblibs.PLATFORMS['Battle.net'], fetchSession: f, log: m => logs.push(m), clear: async () => {},
    openLogin: async (platform, poll) => { polled = poll; if (userLogsIn) loggedIn = true; return { canceled: true }; }
  });
  const r = await acct.login();
  assert.strictEqual(r.ok, true, 'fenêtre fermée mais connexion faite');
  assert.strictEqual(r.count, 3);
  assert.strictEqual(await polled(), true, 'la fonction de surveillance dit si on est connecté');

  loggedIn = false;
  userLogsIn = false;
  const r2 = await acct.login();
  assert.deepStrictEqual([r2.ok, r2.canceled], [false, true]);
  assert.match(r2.message, /annulée/);

  // Fenêtre terminée, mais la liste est illisible : on le dit
  const acct2 = weblibs.createWebAccount({ platform: weblibs.PLATFORMS['Battle.net'], fetchSession: async () => json(500, 'x'), log: m => logs.push(m), clear: async () => {}, openLogin: async () => ({ ok: true }) });
  const r3 = await acct2.login();
  assert.strictEqual(r3.ok, false);
  assert.match(r3.message, /HTTP 500/);
  assert.ok(logs.some(l => /Connexion Battle\.net : Battle\.net a répondu/.test(l)), 'détails dans le journal');
});

// ---------- Service ----------

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-web-'));
  const logs = [];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0, log: m => logs.push(m)
  }, extra || {}));
  await svc.init();
  return { svc, logs };
}

function fakeAccount(state) {
  return {
    status: async () => ({ loggedIn: state.loggedIn, account: state.account || '', count: (state.games || []).length, code: state.code, message: state.message }),
    login: async () => (state.loginResult || { ok: true, account: 'Moi#1234' }),
    logout: async () => { state.loggedIn = false; },
    fetchOwned: async () => { if (state.fetchError) throw state.fetchError; return { games: state.games || [], account: state.account || '' }; }
  };
}

test('service : état, connexion et déconnexion d\'un compte web', async () => {
  const st = { loggedIn: false, code: 'login' };
  const { svc } = await makeService({ webAccounts: { 'Battle.net': fakeAccount(st) } });
  assert.deepStrictEqual((await svc.webStatus('Battle.net')).loggedIn, false);
  assert.strictEqual((await svc.webStatus('Inconnu')).available, false);
  st.loggedIn = true; st.account = 'Moi#1234';
  assert.strictEqual((await svc.webStatus('Battle.net')).loggedIn, false, 'le résultat est gardé quelques minutes');
  assert.strictEqual((await svc.webStatus('Battle.net', true)).loggedIn, true, 'sauf si on force');
  const out = await svc.webLogout('Battle.net');
  assert.strictEqual(out.ok, true);
  assert.strictEqual((await svc.webStatus('Battle.net')).loggedIn, false);
  const li = await svc.webLogin('Battle.net');
  assert.deepStrictEqual([li.ok, li.account], [true, 'Moi#1234']);
  assert.strictEqual((await svc.webStatus('Battle.net')).loggedIn, true);
  assert.strictEqual((await svc.webLogin('Inconnu')).ok, false);
  st.loginResult = { ok: false, canceled: true, message: 'Connexion annulée.' };
  const c = await svc.webLogin('Battle.net');
  assert.deepStrictEqual([c.ok, c.canceled], [false, true]);
});

test('service : synchronisation des jeux possédés, sans doublon avec les jeux détectés sur le PC', async () => {
  const st = { loggedIn: true, games: weblibs.parseBattlenetGames(BN_OK) };
  const scan = { platform: 'win32', warnings: [], report: [], launchers: { 'Battle.net': { ok: true, games: [{ launcher: 'Battle.net', externalId: 'D3', title: 'Diablo III', installed: true, installPath: 'D:\\Blizzard\\Diablo III', launchUri: 'battlenet://D3' }] } } };
  const { svc } = await makeService({ webAccounts: { 'Battle.net': fakeAccount(st) }, launchers: { scan: async () => scan } });
  const r = await svc.syncAll();
  assert.strictEqual(r.ok, true, r.message);
  assert.match(r.message, /Battle\.net : 3 jeux possédés/);
  assert.strictEqual(svc.library.games.length, 3);
  const d3 = svc.library.games.find(g => g.title === 'Diablo III');
  assert.strictEqual(d3.sources.filter(s => s.launcher === 'Battle.net').length, 1, 'une seule source Battle.net');
  assert.strictEqual(d3.sources[0].installed, true, 'toujours installé');
  const wow = svc.library.games.find(g => g.title === 'World of Warcraft');
  assert.strictEqual(wow.sources[0].installed, false);
  assert.strictEqual(wow.sources[0].installUri, 'battlenet://WoW');
  // Seconde synchronisation : rien de nouveau
  const r2 = await svc.syncAll();
  assert.match(r2.message, /0 nouveau jeu ajouté/);
  assert.strictEqual(svc.library.games.length, 3);
});

test('service : session expirée ou liste illisible = avertissement, pas d\'échec global', async () => {
  const st = { loggedIn: true, fetchError: Object.assign(new Error('x'), { code: 'login' }) };
  const { svc, logs } = await makeService({ webAccounts: { EA: fakeAccount(st) } });
  const r = await svc.syncAll();
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /Ta connexion à EA a expiré/);
  assert.strictEqual((await svc.webStatus('EA')).loggedIn, false);

  st.loggedIn = true;
  st.fetchError = Object.assign(new Error('EA a répondu, mais la liste n\'a pas le format attendu.'), { code: 'format' });
  await svc.webStatus('EA', true);
  const r2 = await svc.syncAll();
  assert.strictEqual(r2.ok, false);
  assert.match(r2.message, /pas le format attendu/);
  assert.ok(logs.some(l => /EA : liste des jeux illisible/.test(l)));
});

test('EA : l\'adresse de connexion est celle du site ea.com (l\'ancienne était refusée : « response_type is invalid »)', () => {
  const u = new URL(weblibs.PLATFORMS.EA.loginUrl);
  assert.strictEqual(u.protocol, 'https:');
  assert.strictEqual(u.hostname, 'accounts.ea.com');
  assert.strictEqual(u.searchParams.get('client_id'), 'EADOTCOM-WEB-SERVER');
  assert.strictEqual(u.searchParams.get('response_type'), 'code');
  assert.strictEqual(u.searchParams.get('redirect_uri'), 'https://www.ea.com/login_check');
  assert.notStrictEqual(u.searchParams.get('client_id'), 'ORIGIN_JS_SDK', 'ORIGIN_JS_SDK n\'accepte pas response_type=code');
  assert.ok(weblibs.isAllowedUrl(weblibs.PLATFORMS.EA, weblibs.PLATFORMS.EA.loginUrl), 'la fenêtre de connexion peut ouvrir cette adresse');
});

// ---------- Rockstar ----------

const RS_HOME = 'https://socialclub.rockstargames.com/';
const RS_DATA = 'https://socialclub.rockstargames.com/ajax/getGoogleTagManagerSetupData';
const RS_CHECK = 'https://signin.rockstargames.com/connect/check/socialclub';
const HOME_HTML = '<html><form><input name="__RequestVerificationToken" type="hidden" value="TOKEN-ABC" /></form></html>';

function rockstarAccount(routes) {
  // Adresses les plus précises d'abord (la page d'accueil est un préfixe de l'adresse des données).
  const all = Object.entries(Object.assign({ [RS_CHECK]: json(200, '<html></html>', 'https://www.rockstargames.com/') }, routes)).sort((a, b) => b[0].length - a[0].length);
  const f = fakeFetch(Object.fromEntries(all));
  const logs = [];
  const acct = weblibs.createWebAccount({ platform: weblibs.PLATFORMS.Rockstar, fetchSession: f, log: m => logs.push(m), openLogin: async () => ({ ok: true }), clear: async () => {} });
  return { acct, f, logs };
}

test('Rockstar : lecture de la liste (launcher ignoré, titres connus, identifiants inconnus signalés)', () => {
  const r = weblibs.parseRockstarOwned({ loginState: 'true', gamesOwned: 'Launcher_PC|GTAV_PC|RDR2_PC|GTAV_PC|LAN_PC|NOUVEAU_PC|AutreChose' });
  assert.deepStrictEqual(r.games.map(g => g.title), ['Grand Theft Auto V', 'Red Dead Redemption 2', 'L.A. Noire']);
  assert.deepStrictEqual(r.unknown, ['NOUVEAU_PC']);
  assert.deepStrictEqual(weblibs.parseRockstarOwned({}).games, []);
  assert.deepStrictEqual(weblibs.parseRockstarOwned({ gamesOwned: ['MP3_PC', 'Bully_PC'] }).games.map(g => g.title), ['Max Payne 3', 'Bully: Scholarship Edition']);
  assert.strictEqual(weblibs.tokenFromHtml(HOME_HTML), 'TOKEN-ABC');
  assert.strictEqual(weblibs.tokenFromHtml('<input value="T2" name="__RequestVerificationToken">'), 'T2');
  assert.strictEqual(weblibs.tokenFromHtml('<html></html>'), '');
});

test('Rockstar : connecté (jeton de page envoyé), pas de jeton secret dans le journal', async () => {
  const out = rockstarAccount({
    [RS_HOME]: json(200, HOME_HTML, RS_HOME),
    [RS_DATA]: json(200, { loginState: 'true', gamesOwned: 'Launcher_PC|GTAV_PC|RDR2_PC' }, RS_DATA)
  });
  const r = await out.acct.fetchOwned();
  assert.strictEqual(r.games.length, 2);
  const data = out.f.calls.find(c => c.url.startsWith(RS_DATA));
  assert.strictEqual(data.headers.RequestVerificationToken, 'TOKEN-ABC');
  assert.strictEqual(data.partition, 'persist:shop-rockstar');
  assert.ok(out.logs.some(l => /liste des jeux, HTTP 200/.test(l)) && out.logs.some(l => /2 jeu\(x\) lisible/.test(l)), out.logs.join('|'));
  assert.ok(!out.logs.join('\n').includes('TOKEN-ABC'));
  assert.deepStrictEqual((await out.acct.status()).loggedIn, true);
});

test('Rockstar : pas connecté, réponse inattendue, identifiants inconnus', async () => {
  const off = rockstarAccount({ [RS_HOME]: json(200, HOME_HTML, RS_HOME), [RS_DATA]: json(200, { loginState: 'false', gamesOwned: '' }) });
  assert.strictEqual((await off.acct.status()).code, 'login');
  const html = rockstarAccount({ [RS_HOME]: json(200, HOME_HTML, RS_HOME), [RS_DATA]: json(200, '<html>Connexion</html>') });
  assert.strictEqual((await html.acct.status()).code, 'login');
  const denied = rockstarAccount({ [RS_HOME]: json(200, HOME_HTML, RS_HOME), [RS_DATA]: json(403, '') });
  assert.strictEqual((await denied.acct.status()).code, 'login');
  const weird = rockstarAccount({ [RS_HOME]: json(200, HOME_HTML, RS_HOME), [RS_DATA]: json(200, { loginState: 'true', autre: 1 }) });
  assert.strictEqual((await weird.acct.status()).code, 'format');
  const none = rockstarAccount({ [RS_HOME]: json(200, HOME_HTML, RS_HOME), [RS_DATA]: json(200, { loginState: 'true', gamesOwned: 'Launcher_PC' }) });
  assert.deepStrictEqual((await none.acct.status()).loggedIn, true, 'connecté, aucun jeu');
  assert.ok(weblibs.PLATFORMS.Rockstar.hosts.test('socialclub.rockstargames.com'));
  assert.ok(!weblibs.PLATFORMS.Rockstar.hosts.test('rockstargames.com.evil.example'));
});

// ---------- Ubisoft ----------

const UBI_LOGIN_DATA = { ticket: 'TICKET-SECRET', sessionId: 'SESS-1', nameOnPlatform: 'Joueur', expiration: '2999-01-01T00:00:00.000Z', profileId: 'p' };
const UBI_GAMES = { data: { viewer: { id: 'u', ownedGames: { totalCount: 4, nodes: [
  { id: 'g1', spaceId: 's1', name: 'Far Cry 6', viewer: { meta: { id: 'm', ownedPlatformGroups: [[{ id: 'a', name: 'PC', type: 'PC' }]] } } },
  { id: 'g2', spaceId: 's2', name: 'Assassin\'s Creed Valhalla', viewer: { meta: { ownedPlatformGroups: [[{ name: 'Ubisoft Connect', type: 'UPLAY' }]] } } },
  { id: 'g3', spaceId: 's3', name: 'Jeu PlayStation', viewer: { meta: { ownedPlatformGroups: [[{ name: 'PlayStation 5', type: 'PS5' }]] } } },
  { id: 'g4', spaceId: 's4', name: 'Sans plateforme', viewer: { meta: { ownedPlatformGroups: [] } } },
  { id: 'g5', name: 'Far Cry 6' }, { id: 'g6' }
] } } } };

function ubisoftAccount(opts) {
  const o = opts || {};
  const f = fakeFetch({ 'https://public-ubiservices.ubi.com/v1/profiles/me/uplay/graphql': o.graphql || json(200, UBI_GAMES) });
  const logs = [];
  const reads = [];
  const acct = weblibs.createWebAccount({
    platform: weblibs.PLATFORMS.Ubisoft, fetchSession: f, log: m => logs.push(m), openLogin: async () => ({ ok: true }), clear: async () => {},
    readPage: async (partition, url, script) => { reads.push({ partition, url, script }); if (o.readError) throw new Error(o.readError); return o.stored === undefined ? JSON.stringify({ login: JSON.stringify(UBI_LOGIN_DATA), last: '' }) : o.stored; }
  });
  return { acct, f, logs, reads };
}

test('Ubisoft : donnée de connexion (JSON, base64, vide, expirée)', () => {
  const ok = weblibs.parseUbiLogin(JSON.stringify(UBI_LOGIN_DATA));
  assert.deepStrictEqual([ok.ticket, ok.sessionId, ok.account, ok.expired], ['TICKET-SECRET', 'SESS-1', 'Joueur', false]);
  assert.ok(!ok.shape.includes('TICKET-SECRET'), 'les champs seulement, jamais les valeurs');
  const b64 = weblibs.parseUbiLogin(Buffer.from(JSON.stringify(UBI_LOGIN_DATA)).toString('base64'));
  assert.strictEqual(b64.ticket, 'TICKET-SECRET');
  const dbl = weblibs.parseUbiLogin(JSON.stringify(JSON.stringify(UBI_LOGIN_DATA)));
  assert.strictEqual(dbl.ticket, 'TICKET-SECRET');
  assert.strictEqual(weblibs.parseUbiLogin(JSON.stringify(Object.assign({}, UBI_LOGIN_DATA, { expiration: '2001-01-01T00:00:00Z' }))).expired, true);
  assert.strictEqual(weblibs.parseUbiLogin(JSON.stringify({ autre: 1 })).ticket, '');
  for (const bad of ['', null, 'pas du json', '[]']) assert.ok(!weblibs.parseUbiLogin(bad) || !weblibs.parseUbiLogin(bad).ticket);
});

test('Ubisoft : lecture des jeux (PC seulement quand Ubisoft indique la plateforme, doublons et entrées sans nom ignorés)', () => {
  const r = weblibs.parseUbiGames(UBI_GAMES);
  assert.deepStrictEqual(r.games.map(g => g.title), ['Far Cry 6', 'Assassin\'s Creed Valhalla', 'Sans plateforme']);
  assert.strictEqual(r.nonPc, 1);
  assert.strictEqual(weblibs.parseUbiGames({ data: {} }), null);
  assert.strictEqual(weblibs.parseUbiGames(null), null);
});

test('Ubisoft : connecté — la page du site est lue, le jeton part en en-tête, rien de secret dans le journal', async () => {
  const out = ubisoftAccount();
  const r = await out.acct.fetchOwned();
  assert.strictEqual(r.games.length, 3);
  assert.strictEqual(r.account, 'Joueur');
  assert.strictEqual(out.reads[0].partition, 'persist:shop-ubisoft');
  assert.strictEqual(out.reads[0].url, weblibs.UBI_STORAGE_URL);
  const call = out.f.calls[0];
  assert.strictEqual(call.method, 'POST');
  assert.strictEqual(call.headers.Authorization, 'Ubi_v1 t=TICKET-SECRET');
  assert.strictEqual(call.headers['Ubi-AppId'], weblibs.UBI_APP_ID);
  assert.strictEqual(call.headers['Ubi-SessionId'], 'SESS-1');
  assert.match(call.body, /"operationName":"AllGames"/);
  assert.ok(out.logs.some(l => /liste des jeux, HTTP 200/.test(l)) && out.logs.some(l => /3 jeu\(x\) possédé\(s\) sur PC, 1 pour une autre plateforme/.test(l)), out.logs.join('|'));
  assert.ok(!out.logs.join('\n').includes('TICKET-SECRET'));
  assert.strictEqual((await out.acct.status()).loggedIn, true);
});

test('Ubisoft : pas connecté, session expirée ou refusée, réponse inattendue, page illisible', async () => {
  assert.strictEqual((await ubisoftAccount({ stored: JSON.stringify({ login: '', last: '' }) }).acct.status()).code, 'login');
  assert.strictEqual((await ubisoftAccount({ stored: '' }).acct.status()).code, 'login');
  assert.strictEqual((await ubisoftAccount({ stored: JSON.stringify({ login: JSON.stringify(Object.assign({}, UBI_LOGIN_DATA, { expiration: '2001-01-01T00:00:00Z' })) }) }).acct.status()).code, 'login');
  assert.strictEqual((await ubisoftAccount({ graphql: json(401, '') }).acct.status()).code, 'login');
  assert.strictEqual((await ubisoftAccount({ graphql: json(200, { data: { viewer: {} } }) }).acct.status()).code, 'format');
  assert.strictEqual((await ubisoftAccount({ graphql: json(500, 'erreur') }).acct.status()).code, 'format');
  const down = await ubisoftAccount({ readError: 'page trop lente' }).acct.status();
  assert.deepStrictEqual([down.loggedIn, down.code], [false, 'error']);
  const gql = ubisoftAccount({ graphql: json(200, { errors: [{ message: 'AccessDenied' }], data: null }) });
  await gql.acct.status();
  await assert.rejects(() => gql.acct.fetchOwned());
  assert.ok(gql.logs.some(l => /GraphQL signale : AccessDenied/.test(l)), gql.logs.join('|'));
  assert.ok(!weblibs.PLATFORMS.Ubisoft.hosts.test('ubisoft.com.evil.example'));
});

test('service : synchronisation Ubisoft et Rockstar, sans doublon avec les jeux installés', async () => {
  const scan = { platform: 'win32', warnings: [], report: [], launchers: {
    Ubisoft: { ok: true, games: [{ launcher: 'Ubisoft', externalId: '720', title: 'Far Cry 6', installed: true, installPath: 'D:\\Ubisoft\\FC6', launchUri: 'uplay://launch/720/0' }] },
    Rockstar: { ok: true, games: [{ launcher: 'Rockstar', externalId: 'Grand Theft Auto V', title: 'Grand Theft Auto V', installed: true, installPath: 'D:\\Rockstar\\GTAV' }] }
  } };
  const ub = ubisoftAccount();
  const rs = rockstarAccount({ [RS_HOME]: json(200, HOME_HTML, RS_HOME), [RS_DATA]: json(200, { loginState: 'true', gamesOwned: 'GTAV_PC|RDR2_PC' }) });
  const { svc } = await makeService({ webAccounts: { Ubisoft: ub.acct, Rockstar: rs.acct }, launchers: { scan: async () => scan } });
  const r = await svc.syncAll();
  assert.strictEqual(r.ok, true, r.message);
  assert.match(r.message, /Ubisoft : 3 jeux possédés/);
  assert.match(r.message, /Rockstar : 2 jeux possédés/);
  const fc = svc.library.games.filter(g => g.title === 'Far Cry 6');
  assert.strictEqual(fc.length, 1);
  assert.strictEqual(fc[0].sources.filter(s => s.launcher === 'Ubisoft').length, 1);
  assert.strictEqual(fc[0].sources[0].externalId, '720', 'l\'identifiant de la détection locale est gardé');
  assert.strictEqual(fc[0].sources[0].installed, true);
  const gta = svc.library.games.filter(g => g.title === 'Grand Theft Auto V');
  assert.strictEqual(gta.length, 1);
  assert.strictEqual(gta[0].sources[0].installed, true);
  assert.ok(svc.library.games.find(g => g.title === 'Red Dead Redemption 2'));
});

test('connexion : Ubisoft et Rockstar ouvrent la page officielle', () => {
  assert.match(weblibs.PLATFORMS.Ubisoft.loginUrl, /^https:\/\/connect\.ubisoft\.com\/login\?appId=[0-9a-f-]{36}&genomeId=[0-9a-f-]{36}&/);
  assert.match(weblibs.PLATFORMS.Rockstar.loginUrl, /^https:\/\/socialclub\.rockstargames\.com\/$/, 'on part du Social Club (bouton « Se connecter »), pas de la connexion du lanceur');
  assert.ok(weblibs.isAllowedUrl(weblibs.PLATFORMS.Rockstar, weblibs.PLATFORMS.Rockstar.loginUrl));
  assert.ok(weblibs.PLATFORMS.Ubisoft.pollMs >= 5000, 'lecture d\'une page cachée : pas toutes les 3 secondes');
});

test('connexion non reconnue : le journal note les NOMS des cookies du site, jamais leur contenu', async () => {
  const logs = [];
  const f = async () => ({ ok: false, status: 401, url: '', text: '' });
  let asked = null;
  const acct = weblibs.createWebAccount({
    platform: weblibs.PLATFORMS.Rockstar, fetchSession: f, log: m => logs.push(m), openLogin: async () => ({ ok: true }), clear: async () => {},
    cookieNames: async (partition, hosts) => { asked = [partition, hosts.test('socialclub.rockstargames.com'), hosts.test('example.com')]; return ['BearerToken', 'RMT', 'RMT', 'TS01abc']; }
  });
  const r = await acct.login();
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(asked, ['persist:shop-rockstar', true, false]);
  const line = logs.find(l => /cookies du site présents/.test(l));
  assert.ok(line && /BearerToken, RMT, TS01abc$/.test(line), logs.join('|'));
});

test('connexion non reconnue : une erreur de lecture des cookies ne change rien au résultat', async () => {
  const acct = weblibs.createWebAccount({
    platform: weblibs.PLATFORMS.Rockstar, fetchSession: async () => ({ ok: false, status: 401, url: '', text: '' }), log: () => {}, openLogin: async () => ({ ok: true }), clear: async () => {},
    cookieNames: async () => { throw new Error('boum'); }
  });
  const r = await acct.login();
  assert.strictEqual(r.ok, false);
});

test('0.27 : EA (Juno) — chaque jeu a son lien « Installer » (identifiant d\'offre propre seulement)', () => {
  const g = weblibs.parseEaJuno({ data: { me: { ownedGameProducts: { items: [
    { originOfferId: 'Origin.OFR.50.0001234', product: { id: 'p1', name: 'Mass Effect', baseItem: { gameType: 'BASE_GAME' } } },
    { originOfferId: 'x&evil=1', product: { id: 'p2', name: 'Jeu Louche', baseItem: { gameType: 'BASE_GAME' } } },
    { product: { id: 'p3', name: 'Sans Offre', baseItem: { gameType: 'BASE_GAME' } } }
  ] } } } });
  assert.ok(g.every(x => x.installUri === 'origin2://library/open'), 'tous les jeux EA : le bouton ouvre la bibliothèque de l\'appli EA, jamais un lien contenant un identifiant venu du réseau');
});
