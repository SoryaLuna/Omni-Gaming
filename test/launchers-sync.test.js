'use strict';
// Synchronisation des autres launchers (détection sur le PC), connexion GOG / Amazon, lancement, boutiques.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { emptyLibrary } = require('../src/core/library');

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-ls-'));
  const calls = { external: [], spawn: [], logs: [] };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau dans ce test'); },
    openExternal: async u => { calls.external.push(u); },
    spawnDetached: async (exe, args, cwd) => { calls.spawn.push({ exe, args, cwd }); },
    fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0,
    log: m => calls.logs.push(m)
  }, extra || {}));
  await svc.init();
  return { svc, calls, dir };
}

const gameOf = (svc, title) => svc.library.games.find(g => g.title === title);
const srcOf = (svc, title, launcher) => gameOf(svc, title).sources.find(s => s.launcher === launcher);

function scanResult() {
  return {
    platform: 'win32', warnings: ['Xbox : un avertissement.'], report: [],
    launchers: {
      GOG: { ok: true, games: [{ launcher: 'GOG', externalId: '1207658930', title: 'The Witcher', installed: true, installPath: 'D:\\GOG\\Witcher', exe: 'C:\\Program Files (x86)\\GOG Galaxy\\GalaxyClient.exe', args: '/command=runGame /gameId=1207658930 "/path=D:\\GOG\\Witcher"' }] },
      Ubisoft: { ok: true, games: [{ launcher: 'Ubisoft', externalId: '720', title: 'Far Cry 6', installed: true, installPath: 'D:\\Ubisoft\\FC6', launchUri: 'uplay://launch/720/0' }] },
      'Battle.net': { ok: false, games: [] },
      EA: { ok: true, games: [] },
      Xbox: { ok: true, games: [{ launcher: 'Xbox', externalId: 'Microsoft.Halo_8wekyb3d8bbwe!App', title: 'Halo', installed: true, installPath: 'D:\\XboxGames\\Halo', exe: 'C:\\Windows\\explorer.exe', args: 'shell:AppsFolder\\Microsoft.Halo_8wekyb3d8bbwe!App' }] }
    }
  };
}

test('détection : les jeux trouvés sont ajoutés, installés et lançables', async () => {
  const { svc, calls } = await makeService({ launchers: { scan: async () => scanResult() } });
  const r = await svc.syncAll();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.added, 3);
  assert.ok(r.warnings.includes('Xbox : un avertissement.'));
  assert.match(r.message, /GOG : 1 jeu installé/);
  assert.match(r.message, /3 nouveaux jeux ajoutés/);
  for (const [title, launcher] of [['The Witcher', 'GOG'], ['Far Cry 6', 'Ubisoft'], ['Halo', 'Xbox']]) {
    assert.strictEqual(srcOf(svc, title, launcher).installed, true, title);
  }
  const wit = gameOf(svc, 'The Witcher');
  const l1 = await svc.launch(wit.id, 0);
  assert.strictEqual(l1.ok, true, l1.message);
  assert.deepStrictEqual(calls.spawn[0], { exe: 'C:\\Program Files (x86)\\GOG Galaxy\\GalaxyClient.exe', args: ['/command=runGame', '/gameId=1207658930', '/path=D:\\GOG\\Witcher'], cwd: calls.spawn[0].cwd });
  const l2 = await svc.launch(gameOf(svc, 'Far Cry 6').id, 0);
  assert.strictEqual(l2.ok, true);
  assert.strictEqual(calls.external.at(-1), 'uplay://launch/720/0');
  const l3 = await svc.launch(gameOf(svc, 'Halo').id, 0);
  assert.strictEqual(l3.ok, true);
  assert.deepStrictEqual(calls.spawn[1].args, ['shell:AppsFolder\\Microsoft.Halo_8wekyb3d8bbwe!App']);
});

test('détection : un jeu désinstallé n\'est plus « installé » seulement si le launcher a été lu correctement', async () => {
  let scan = scanResult();
  const { svc } = await makeService({ launchers: { scan: async () => scan } });
  await svc.syncAll();
  // Battle.net a échoué (ok:false) : on ne touche à rien. GOG est lu et ne contient plus le jeu : il n'est plus installé.
  scan = scanResult();
  scan.launchers.GOG.games = [];
  scan.launchers['Battle.net'] = { ok: false, games: [] };
  const r = await svc.syncAll();
  assert.strictEqual(r.ok, true, 'le scan a trouvé d\'autres jeux');
  assert.strictEqual(srcOf(svc, 'The Witcher', 'GOG').installed, false);
  assert.strictEqual(srcOf(svc, 'Far Cry 6', 'Ubisoft').installed, true);
  // Si GOG échoue au scan, l'état précédent reste.
  scan = scanResult();
  scan.launchers.GOG = { ok: false, games: [] };
  await svc.syncAll();
  assert.strictEqual(srcOf(svc, 'The Witcher', 'GOG').installed, false, 'inchangé (pas de nouvelle lecture)');
  scan = scanResult();
  await svc.syncAll();
  assert.strictEqual(srcOf(svc, 'The Witcher', 'GOG').installed, true);
  assert.strictEqual(svc.library.games.length, 3, 'pas de doublon');
});

test('détection : un jeu ajouté à la main (sans identifiant) n\'est pas touché', async () => {
  const { svc } = await makeService({ launchers: { scan: async () => scanResult() } });
  await svc.addManual({ title: 'Mon vieux jeu', launcher: 'GOG', exe: 'C:\\Jeux\\vieux.exe', installed: true });
  await svc.syncAll();
  const s = srcOf(svc, 'Mon vieux jeu', 'GOG');
  assert.ok(s, 'toujours là');
  assert.strictEqual(s.installed, true);
});

test('détection : sans launcher trouvé ou hors Windows, rien ne casse', async () => {
  const none = await makeService({ launchers: { scan: async () => ({ skipped: true, launchers: {}, warnings: [] }) } });
  const r = await none.svc.syncAll();
  assert.strictEqual(r.ok, false);
  const boom = await makeService({ launchers: { scan: async () => { throw new Error('PowerShell absent'); } } });
  const r2 = await boom.svc.syncAll();
  assert.strictEqual(r2.ok, false);
  assert.match(r2.message, /détection des autres launchers a échoué/);
  assert.ok(boom.calls.logs.some(l => /PowerShell absent/.test(l)));
});

function fakeGog(over) {
  const state = { toolInstalled: true, installs: 0, logins: 0, cleared: 0, loggedIn: false };
  const o = Object.assign({}, over);
  const gog = {
    toolReady: async () => state.toolInstalled,
    installTool: async () => { state.installs++; state.toolInstalled = true; return { ok: true }; },
    openLogin: async () => { state.logins++; return o.window || { ok: true, code: 'CODE12345678901234567' }; },
    clearLogin: async () => { state.cleared++; },
    gogdl: {
      auth: async code => { if (o.authError) { const e = new Error('GOG a refusé la connexion.'); e.code = 'auth'; throw e; } state.code = code; state.loggedIn = true; return { accessToken: 'TOK', userId: '42' }; },
      credentials: async () => (state.loggedIn ? { accessToken: 'TOK', userId: '42' } : null),
      status: async () => ({ loggedIn: state.loggedIn, userId: state.loggedIn ? '42' : '' }),
      logout: async () => { state.loggedIn = false; }
    }
  };
  return { gog, state };
}

function gogFetch() {
  return async (url, opts) => {
    const json = body => ({ ok: true, status: 200, json: async () => body });
    if (url.startsWith('https://embed.gog.com/userData.json')) return json({ username: 'joueur42' });
    if (url.startsWith('https://embed.gog.com/account/getFilteredProducts')) {
      assert.strictEqual(opts.headers.Authorization, 'Bearer TOK');
      return json({ totalPages: 1, products: [{ id: 1207658930, title: 'The Witcher', slug: 'the_witcher', image: '//images.gog-statics.com/w' }, { id: 1207659001, title: 'Cyberpunk 2077', slug: 'cyberpunk_2077', image: '//images.gog-statics.com/c' }] });
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test('GOG : connexion (outil déjà prêt), nom du compte, jeux possédés ajoutés, déconnexion', async () => {
  const { gog, state } = fakeGog();
  const { svc } = await makeService({ gog, fetchImpl: gogFetch() });
  assert.deepStrictEqual(await svc.gogStatus(true), { ok: true, available: true, toolReady: true, loggedIn: false, account: '' });
  const r = await svc.gogLogin();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.account, 'joueur42');
  assert.strictEqual(state.code, 'CODE12345678901234567');
  assert.strictEqual((await svc.gogStatus()).account, 'joueur42');
  const s = await svc.syncAll();
  assert.strictEqual(s.ok, true);
  assert.match(s.message, /GOG : 2 jeux possédés · 2 nouveaux jeux ajoutés/);
  const w = srcOf(svc, 'The Witcher', 'GOG');
  assert.strictEqual(w.externalId, '1207658930');
  assert.strictEqual(w.installed, false);
  assert.strictEqual(w.installUri, 'goggalaxy://openGameView/1207658930');
  assert.strictEqual(w.storeUrl, 'https://www.gog.com/game/the_witcher');
  assert.strictEqual(gameOf(svc, 'The Witcher').cover, 'https://images.gog-statics.com/w.jpg');
  const out = await svc.gogLogout();
  assert.strictEqual(out.ok, true);
  assert.strictEqual(state.cleared, 1);
  assert.strictEqual((await svc.gogStatus()).loggedIn, false);
  assert.strictEqual(svc.library.games.length, 2, 'les jeux restent dans la bibliothèque');
});

test('GOG : le jeu détecté sur le PC et le jeu possédé ne font qu\'une seule fiche, installée', async () => {
  const { gog } = fakeGog();
  const { svc, calls } = await makeService({ gog, fetchImpl: gogFetch(), launchers: { scan: async () => scanResult() } });
  await svc.gogLogin();
  await svc.syncAll();
  const wit = svc.library.games.filter(g => g.title === 'The Witcher');
  assert.strictEqual(wit.length, 1);
  assert.strictEqual(wit[0].sources.length, 1);
  assert.strictEqual(wit[0].sources[0].installed, true);
  assert.strictEqual(wit[0].sources[0].installUri, 'goggalaxy://openGameView/1207658930');
  assert.strictEqual((await svc.launch(wit[0].id, 0)).ok, true);
  assert.ok(calls.spawn.length === 1, 'lancé par GOG Galaxy, pas par l\'adresse d\'installation');
  const inst = await svc.launch(gameOf(svc, 'Cyberpunk 2077').id, 0, 'install');
  assert.strictEqual(inst.ok, true);
  assert.strictEqual(calls.external.at(-1), 'goggalaxy://openGameView/1207659001');
});

test('GOG : outil absent installé au premier clic ; échecs expliqués', async () => {
  const a = fakeGog();
  a.state.toolInstalled = false;
  const { svc } = await makeService({ gog: a.gog, fetchImpl: gogFetch() });
  assert.strictEqual((await svc.gogStatus()).toolReady, false);
  assert.strictEqual((await svc.gogLogin()).ok, true);
  assert.strictEqual(a.state.installs, 1);

  const b = fakeGog({ window: { ok: false, canceled: true } });
  const sb = await makeService({ gog: b.gog });
  const rb = await sb.svc.gogLogin();
  assert.deepStrictEqual([rb.ok, rb.canceled], [false, true]);

  const c = fakeGog({ authError: true });
  const sc = await makeService({ gog: c.gog });
  const rc = await sc.svc.gogLogin();
  assert.strictEqual(rc.ok, false);
  assert.match(rc.message, /refusé/);
  assert.ok(!sc.calls.logs.join('\n').includes('CODE12345678901234567'), 'le code n\'est pas journalisé');

  const d = fakeGog();
  d.state.toolInstalled = true;
  d.gog.installTool = async () => ({ ok: false, message: 'hors ligne' });
  d.state.toolInstalled = false;
  const sd = await makeService({ gog: d.gog });
  assert.match((await sd.svc.gogLogin()).message, /gogdl n'a pas pu être installé : hors ligne/);
});

test('GOG : connexion expirée pendant la synchronisation = message de reconnexion, rien d\'effacé', async () => {
  const { gog, state } = fakeGog();
  const { svc } = await makeService({ gog, fetchImpl: gogFetch() });
  await svc.gogLogin();
  await svc.syncAll();
  state.loggedIn = true;
  gog.gogdl.credentials = async () => null;
  const r = await svc.syncAll();
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /GOG a expiré|connexion à GOG a expiré/);
  assert.strictEqual(svc.library.games.length, 2);
});

function fakeAmazon(over) {
  const o = over || {};
  const state = { toolInstalled: true, loggedIn: false, registered: null, windowUrl: null, cleared: 0 };
  const data = { url: 'https://www.amazon.com/ap/signin?x=1', clientId: 'a'.repeat(40), codeVerifier: 'V'.repeat(43), serial: 'ab12'.repeat(8) };
  const amazon = {
    toolReady: async () => state.toolInstalled,
    installTool: async () => { state.toolInstalled = true; return { ok: true }; },
    openLogin: async url => { state.windowUrl = url; return o.window || { ok: true, code: 'ANcode123456' }; },
    clearLogin: async () => { state.cleared++; },
    nile: {
      status: async () => ({ loggedIn: state.loggedIn, account: state.loggedIn ? 'Moi' : '' }),
      prepareLogin: async () => data,
      register: async (d, code) => { state.registered = { d, code }; state.loggedIn = true; return { loggedIn: true, account: 'Moi' }; },
      logout: async () => { state.loggedIn = false; },
      listOwned: async () => [
        { id: 'amzn1.adg.product.AAA', title: 'Jeu Prime', cover: 'https://m.media-amazon.com/a.png', developers: ['Studio'], publishers: [], releaseDate: '2021-02-03', genres: ['Action'] },
        { id: 'amzn1.adg.product.BBB', title: 'Autre Jeu', cover: '', developers: [], publishers: [], releaseDate: '', genres: [] }
      ]
    }
  };
  return { amazon, state, data };
}

test('Amazon : connexion en deux étapes, jeux ajoutés, lancement par adresse, déconnexion', async () => {
  const { amazon, state, data } = fakeAmazon();
  const { svc, calls } = await makeService({ amazon });
  const r = await svc.amazonLogin();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(state.windowUrl, data.url);
  assert.deepStrictEqual(state.registered, { d: data, code: 'ANcode123456' });
  const s = await svc.syncAll();
  assert.match(s.message, /Amazon : 2 jeux possédés · 2 nouveaux jeux ajoutés/);
  const g = gameOf(svc, 'Jeu Prime');
  assert.strictEqual(g.cover, 'https://m.media-amazon.com/a.png');
  assert.deepStrictEqual(g.developers, ['Studio']);
  assert.strictEqual(srcOf(svc, 'Jeu Prime', 'Amazon').installed, false);
  assert.strictEqual((await svc.launch(g.id, 0, 'install')).ok, true);
  assert.strictEqual(calls.external.at(-1), 'amazon-games://play/amzn1.adg.product.AAA');
  await svc.amazonLogout();
  assert.strictEqual((await svc.amazonStatus()).loggedIn, false);
  assert.strictEqual(state.cleared, 1);
});

test('Amazon : fenêtre fermée, code refusé, bibliothèque illisible', async () => {
  const a = fakeAmazon({ window: { ok: false, canceled: true } });
  const ra = await (await makeService({ amazon: a.amazon })).svc.amazonLogin();
  assert.deepStrictEqual([ra.ok, ra.canceled], [false, true]);
  assert.strictEqual(a.state.registered, null);

  const b = fakeAmazon();
  b.amazon.nile.register = async () => { const e = new Error('Amazon a refusé la connexion.'); e.code = 'auth'; throw e; };
  const sb = await makeService({ amazon: b.amazon });
  assert.match((await sb.svc.amazonLogin()).message, /refusé/);
  assert.ok(!sb.calls.logs.join('\n').includes('ANcode123456'));

  const c = fakeAmazon();
  const sc = await makeService({ amazon: c.amazon });
  await sc.svc.amazonLogin();
  c.amazon.nile.listOwned = async () => { throw new Error('format inattendu'); };
  const r = await sc.svc.syncAll();
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /Amazon : format inattendu/);
});

test('boutiques : la liste est dans l\'état (l\'ouverture se fait dans la page Boutiques, plus par le navigateur)', async () => {
  const { svc } = await makeService();
  const st = svc.getState();
  assert.ok(st.shops.length >= 6);
  assert.deepStrictEqual(Object.keys(st.shops[0]).sort(), ['about', 'canSearch', 'free', 'id', 'label', 'launcher', 'standalone']);
  assert.strictEqual(svc.openShop, undefined, 'plus de méthode d\'ouverture dans le navigateur : la page Boutiques affiche les boutiques elle-même');
});

// ---------- Connexion de secours « par mon navigateur » ----------

test('GOG par le navigateur : la page s\'ouvre, l\'adresse collée donne le code, gogdl se connecte', async () => {
  const { gog, state } = fakeGog();
  const opened = [];
  const { svc, calls } = await makeService({ gog, fetchImpl: gogFetch(), openLoginBrowser: async u => { opened.push(u); } });
  const a = await svc.gogLoginManual('start');
  assert.strictEqual(a.ok, true);
  assert.match(opened[0], /^https:\/\/auth\.gog\.com\/auth\?client_id=/);
  const b = await svc.gogLoginManual('finish', 'https://embed.gog.com/on_login_success?origin=client&code=ABCDEFGHIJKLMNOP1234');
  assert.strictEqual(b.ok, true);
  assert.strictEqual(b.account, 'joueur42');
  assert.strictEqual(state.code, 'ABCDEFGHIJKLMNOP1234');
  assert.ok(!calls.logs.join('\n').includes('ABCDEFGHIJKLMNOP1234'), 'le code n\'est pas journalisé');
  assert.strictEqual((await svc.gogStatus()).loggedIn, true);
});

test('GOG par le navigateur : code seul accepté, texte sans code et refus expliqués, navigateur indisponible', async () => {
  const { gog, state } = fakeGog();
  const { svc } = await makeService({ gog, openLoginBrowser: async () => {}, fetchImpl: gogFetch() });
  const none = await svc.gogLoginManual('finish', 'bonjour, je n\'ai pas de code');
  assert.strictEqual(none.ok, false);
  assert.match(none.message, /ne trouve pas de code/);
  assert.strictEqual((await svc.gogLoginManual('finish', '  ZYXWVUTSRQPONMLK9876  ')).ok, true);
  assert.strictEqual(state.code, 'ZYXWVUTSRQPONMLK9876');
  assert.strictEqual((await svc.gogLoginManual('autre')).ok, false);

  const bad = fakeGog({ authError: true });
  const sb = await makeService({ gog: bad.gog, openLoginBrowser: async () => {} });
  assert.match((await sb.svc.gogLoginManual('finish', 'https://embed.gog.com/on_login_success?origin=client&code=ABCDEFGHIJKLMNOP1234')).message, /refusé/);

  const nb = await makeService({ gog: fakeGog().gog, openLoginBrowser: async () => { throw new Error('Lien non autorisé.'); } });
  assert.match((await nb.svc.gogLoginManual('start')).message, /pas pu ouvrir ton navigateur : Lien non autorisé/);
});

test('GOG : codeFromText reconnaît l\'adresse, le paramètre code et le code seul, rien d\'autre', () => {
  const g = require('../src/core/gog');
  assert.strictEqual(g.codeFromText('https://embed.gog.com/on_login_success?origin=client&code=ABCDEFGHIJKLMNOP1234'), 'ABCDEFGHIJKLMNOP1234');
  assert.strictEqual(g.codeFromText('"https://embed.gog.com/on_login_success?origin=client&code=ABCDEFGHIJKLMNOP1234"'), 'ABCDEFGHIJKLMNOP1234');
  assert.strictEqual(g.codeFromText('embed.gog.com/on_login_success?origin=client&code=ABCDEFGHIJKLMNOP1234'), 'ABCDEFGHIJKLMNOP1234');
  assert.strictEqual(g.codeFromText('ABCDEFGHIJKLMNOP1234'), 'ABCDEFGHIJKLMNOP1234');
  assert.strictEqual(g.codeFromText('https://exemple.test/?code=ABCDEFGHIJKLMNOP1234'), '', 'un autre site n\'est pas accepté');
  for (const bad of ['', null, undefined, 'court', 'deux mots', 'x'.repeat(5000)]) assert.strictEqual(g.codeFromText(bad), '');
});

test('Amazon par le navigateur : la page de Nile s\'ouvre, l\'adresse collée est confiée à Nile', async () => {
  const { amazon, state, data } = fakeAmazon();
  const opened = [];
  const { svc, calls } = await makeService({ amazon, openLoginBrowser: async u => { opened.push(u); } });
  const early = await svc.amazonLoginManual('finish', 'x');
  assert.strictEqual(early.ok, false);
  assert.match(early.message, /Ouvrir dans mon navigateur/);
  assert.strictEqual((await svc.amazonLoginManual('start')).ok, true);
  assert.strictEqual(opened[0], data.url);
  const url = 'https://www.amazon.com/ap/maplanding?openid.oa2.authorization_code=ANcode1234567890XYZ&openid.mode=id_res';
  const r = await svc.amazonLoginManual('finish', url);
  assert.strictEqual(r.ok, true, r.message);
  assert.deepStrictEqual(state.registered, { d: data, code: 'ANcode1234567890XYZ' });
  assert.ok(!calls.logs.join('\n').includes('ANcode1234567890XYZ'));
  assert.strictEqual((await svc.amazonLoginManual('finish', url)).ok, false, 'les données de connexion ne servent qu\'une fois');
});

test('Amazon : codeFromText reconnaît l\'adresse d\'Amazon et le code seul, pas un autre site', () => {
  const a = require('../src/core/amazon');
  assert.strictEqual(a.codeFromText('https://www.amazon.fr/ap/maplanding?openid.oa2.authorization_code=ANcode1234567890XYZ&x=1'), 'ANcode1234567890XYZ');
  assert.strictEqual(a.codeFromText('openid.oa2.authorization_code=ANcode1234567890XYZ'), 'ANcode1234567890XYZ');
  assert.strictEqual(a.codeFromText('ANcode1234567890XYZ'), 'ANcode1234567890XYZ');
  assert.strictEqual(a.codeFromText('https://amazon.evil.example/?openid.oa2.authorization_code=ANcode1234567890XYZ'), 'ANcode1234567890XYZ', 'le code extrait reste soumis à Nile, qui le vérifie');
  for (const bad of ['', null, 'bonjour', 'deux mots ici']) assert.strictEqual(a.codeFromText(bad), '');
});

// ---------- Xbox : plus de connexion au compte, seulement les jeux installés sur le PC ----------

test('Xbox : plus de connexion au compte ; les jeux installés détectés restent, et l\'ancien identifiant d\'application est oublié', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-xb-'));
  const settingsPath = path.join(dir, 'settings.json');
  await fsp.writeFile(settingsPath, JSON.stringify({ xboxClientId: '12345678-abcd-1234-abcd-1234567890ab', theme: 'clair' }));
  const { svc } = await makeService({ settingsFile: new JsonFile(settingsPath, () => ({})), launchers: { scan: async () => scanResult() } });
  assert.strictEqual(svc.xboxStatus, undefined);
  assert.strictEqual(svc.xboxLoginStart, undefined);
  assert.strictEqual('xboxClientId' in svc.settings, false, 'ancien réglage retiré');
  assert.strictEqual(svc.settings.theme, 'clair', 'les autres réglages sont gardés');
  const r = await svc.syncAll();
  assert.ok(!/historique du compte/.test(r.message || ''), r.message);
  assert.strictEqual(srcOf(svc, 'Halo', 'Xbox').installed, true, 'le jeu Xbox installé reste détecté');
});

// ---------- Succès Steam (à la demande) ----------

test('Steam : succès lus dans la page « statistiques » du profil (obtenus / total), rien si le jeu n\'en a pas', async () => {
  const steam = require('../src/core/steam');
  const xml = '<playerstats><achievements><achievement closed="1"><name>A</name></achievement><achievement closed="0"><name>B</name></achievement><achievement closed="1"><name>C</name></achievement></achievements></playerstats>';
  assert.deepStrictEqual(steam.parseSteamAchievements(xml), { unlocked: 2, total: 3, list: [{ name: 'A', desc: '', done: true }, { name: 'B', desc: '', done: false }, { name: 'C', desc: '', done: true }] });
  assert.deepStrictEqual(steam.parseSteamAchievements('<achievements><achievement closed="1"></achievement><achievement closed="0"></achievement></achievements>'), { unlocked: 1, total: 2 }, 'sans noms : seulement les nombres');
  assert.strictEqual(steam.parseSteamAchievements('<playerstats><error><![CDATA[Could not retrieve game stats.]]></error></playerstats>'), null);
  assert.strictEqual(steam.parseSteamAchievements('<html>connexion</html>'), null);
  assert.strictEqual(steam.parseSteamAchievements(''), null);

  const urls = [], langs = [];
  const sess = { status: async () => ({ loggedIn: true, steamId: '76561198000000001' }), fetchText: async (u, o) => { urls.push(u); langs.push(o && o.language); return { ok: true, status: 200, url: u, text: xml }; } };
  const { svc } = await makeService({ steamSession: sess });
  const L = svc.library;
  require('../src/core/library').upsert(L, { title: 'Portal', launcher: 'Steam', externalId: '400', hours: 3 });
  require('../src/core/library').upsert(L, { title: 'Jeu GOG', launcher: 'GOG', externalId: '5' });
  const portal = L.games.find(g => g.title === 'Portal');
  const r = await svc.loadAchievements(portal.id, 0);
  assert.strictEqual(r.ok, true, r.message);
  assert.strictEqual(portal.sources[0].achievements.unlocked, 2);
  assert.strictEqual(portal.sources[0].achievements.total, 3);
  assert.deepStrictEqual(portal.sources[0].achievements.list.map(x => [x.name, x.done]), [['A', true], ['B', false], ['C', true]]);
  assert.ok(Number.isFinite(portal.sources[0].achievements.fetchedAt), 'date du chargement notée (pour recharger de temps en temps)');
  assert.ok(/^https:\/\/steamcommunity\.com\/profiles\/76561198000000001\/stats\/400\/\?xml=1&l=french&t=\d+$/.test(urls[0]), urls[0]);   // 0.37 : « t » = adresse différente à chaque demande (pas de cache)
  assert.deepStrictEqual(langs, ['french'], 'la session reçoit la langue demandée (cookie Steam_Language)');
  assert.strictEqual(portal.sources[0].achievements.lang, 'fr', 'marque : lus en français');
  assert.strictEqual((await svc.loadAchievements(L.games.find(g => g.title === 'Jeu GOG').id, 0)).ok, false, 'Steam seulement');
  assert.strictEqual((await svc.loadAchievements('inconnu', 0)).ok, false);

  const none = await makeService({ steamSession: { status: async () => ({ loggedIn: true, steamId: '76561198000000001' }), fetchText: async u => ({ ok: true, status: 200, url: u, text: '<playerstats><error>x</error></playerstats>' }) } });
  require('../src/core/library').upsert(none.svc.library, { title: 'Sans succès', launcher: 'Steam', externalId: '9' });
  const rn = await none.svc.loadAchievements(none.svc.library.games[0].id, 0);
  assert.strictEqual(rn.ok, false);
  assert.strictEqual(rn.none, true, 'connecté : « pas de statistiques » = le jeu n\'a pas de succès');
  const mark = none.svc.library.games[0].sources[0].achievements;
  assert.deepStrictEqual([mark.unlocked, mark.total, Number.isFinite(mark.fetchedAt)], [0, 0, true], 'noté, pour ne pas redemander à chaque ouverture');

  // sans session : impossible de distinguer « pas de succès » d'un profil privé, le message le dit
  const anon = await makeService({ settings: {}, fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<playerstats><error>x</error></playerstats>' }) });
  anon.svc.settings.steamId = '76561198000000001';
  require('../src/core/library').upsert(anon.svc.library, { title: 'Sans session', launcher: 'Steam', externalId: '9' });
  const ra = await anon.svc.loadAchievements(anon.svc.library.games[0].id, 0);
  assert.strictEqual(ra.ok, false);
  assert.ok(!ra.none);
  assert.match(ra.message, /n'en a peut-être pas/);
  assert.strictEqual(anon.svc.library.games[0].sources[0].achievements, undefined, 'rien de noté : le profil est peut-être seulement privé');

  const off = await makeService({ steamSession: { status: async () => ({ loggedIn: false, steamId: '' }) } });
  require('../src/core/library').upsert(off.svc.library, { title: 'X', launcher: 'Steam', externalId: '9' });
  assert.match((await off.svc.loadAchievements(off.svc.library.games[0].id, 0)).message, /Connecte-toi à Steam/);
});

test('Steam : succès détaillés (nom, description, icône, date) ; seules les images de Steam sont gardées', () => {
  const steam = require('../src/core/steam');
  const xml = '<playerstats><achievements>'
    + '<achievement closed="1"><iconClosed><![CDATA[https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/70/a.jpg]]></iconClosed><iconOpen>https://cdn.cloudflare.steamstatic.com/b.jpg</iconOpen><name><![CDATA[Premier sang & gloire]]></name><apiname>X</apiname><description><![CDATA[Tuer un ennemi]]></description><unlockTimestamp>1700000000</unlockTimestamp></achievement>'
    + '<achievement closed="0"><iconClosed>http://evil.example/x.jpg</iconClosed><iconOpen>https://evil.example/y.jpg</iconOpen><name>Secret &amp; caché</name><description></description></achievement>'
    + '<achievement closed="0"><iconOpen>https://cdn.cloudflare.steamstatic.com/c.jpg</iconOpen><name>Verrouillé</name><description>À faire</description></achievement>'
    + '</achievements></playerstats>';
  const a = steam.parseSteamAchievements(xml);
  assert.deepStrictEqual([a.unlocked, a.total], [1, 3]);
  assert.deepStrictEqual(a.list[0], { name: 'Premier sang & gloire', desc: 'Tuer un ennemi', done: true, icon: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/70/a.jpg', at: 1700000000 });
  assert.deepStrictEqual(a.list[1], { name: 'Secret & caché', desc: '', done: false }, 'icône d\'un autre site refusée');
  assert.deepStrictEqual(a.list[2], { name: 'Verrouillé', desc: 'À faire', done: false, icon: 'https://cdn.cloudflare.steamstatic.com/c.jpg' });
  const many = '<achievements>' + Array.from({ length: 450 }, (_, i) => '<achievement closed="' + (i % 2) + '"><name>N' + i + '</name></achievement>').join('') + '</achievements>';
  const m = steam.parseSteamAchievements(many);
  assert.strictEqual(m.total, 450);
  assert.strictEqual(m.list.length, 400, 'liste plafonnée, nombres exacts');
});
