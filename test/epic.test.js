'use strict';
// Epic Games : lecture du launcher officiel, réponses de Legendary, connexion, synchronisation.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const Module = require('module');
const { EventEmitter } = require('events');
const epic = require('../src/core/epic');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-epic-'));

const item = (o) => JSON.stringify(Object.assign({
  FormatVersion: 0, bIsIncompleteInstall: false, AppCategories: ['public', 'games', 'applications'],
  InstallLocation: 'C:\\Program Files\\Epic Games\\' + (o.DisplayName || 'X'), LaunchExecutable: 'Game.exe'
}, o));

const LIST = JSON.stringify([
  {
    app_name: 'Fortnite', app_title: 'Fortnite', asset_infos: {}, base_urls: [],
    metadata: {
      id: '4fe75bbc5a674f4f9b356b5c90567da5', namespace: 'fn', title: 'Fortnite', developer: 'Epic Games', description: 'Bataille royale.',
      keyImages: [
        { type: 'DieselGameBox', url: 'https://cdn1.epicgames.com/offer/fn/large.jpg' },
        { type: 'DieselGameBoxTall', url: 'https://cdn1.epicgames.com/offer/fn/tall_1200x1600.jpg' }
      ],
      customAttributes: { 'com.epicgames.app.productSlug': { type: 'STRING', value: 'fortnite/home' } },
      categories: [{ path: 'games' }]
    },
    dlcs: [{ app_name: 'FortniteDLC', app_title: 'Pack', metadata: { mainGameItem: { id: 'x' } } }]
  },
  {
    app_name: 'Sugar', app_title: 'Hades', metadata: {
      id: 'cat-hades', namespace: 'ns-hades',
      keyImages: [{ type: 'Thumbnail', url: 'http://cdn1.epicgames.com/insecure.jpg' }, { type: 'DieselGameBox', url: 'https://evil.example/x.jpg' }],
      customAttributes: { 'com.epicgames.app.productSlug': { type: 'STRING', value: '../../evil' } }
    }
  },
  { app_name: '', app_title: 'Sans identifiant' },
  'bizarre'
]);

// ---------- Launcher Epic (fichiers .item) ----------

test('launcher Epic : jeux installés lus, DLC, installations incomplètes et outils ignorés', async () => {
  const dir = await tmp();
  await fsp.writeFile(path.join(dir, 'A.item'), item({ AppName: 'Fortnite', DisplayName: 'Fortnite', CatalogNamespace: 'fn', CatalogItemId: '4fe75bbc5a674f4f9b356b5c90567da5' }));
  await fsp.writeFile(path.join(dir, 'B.item'), item({ AppName: 'Sugar', DisplayName: 'Hades', CatalogNamespace: '', CatalogItemId: '' }));
  await fsp.writeFile(path.join(dir, 'C.item'), item({ AppName: 'FnDLC', DisplayName: 'Pack', MainGameAppName: 'Fortnite' }));
  await fsp.writeFile(path.join(dir, 'D.item'), item({ AppName: 'Half', DisplayName: 'Moitié', bIsIncompleteInstall: true }));
  await fsp.writeFile(path.join(dir, 'E.item'), item({ AppName: 'UE_5.4', DisplayName: 'Unreal Engine', AppCategories: ['engines'] }));
  await fsp.writeFile(path.join(dir, 'F.item'), '{ abîmé');
  await fsp.writeFile(path.join(dir, 'notes.txt'), 'rien');
  const r = await epic.readInstalledFromLauncher(dir);
  assert.strictEqual(r.found, true);
  assert.deepStrictEqual(r.games.map(g => g.title).sort(), ['Fortnite', 'Hades']);
  const fn = r.games.find(g => g.appName === 'Fortnite');
  assert.strictEqual(fn.launchUri, 'com.epicgames.launcher://apps/fn%3A4fe75bbc5a674f4f9b356b5c90567da5%3AFortnite?action=launch&silent=true');
  assert.strictEqual(r.games.find(g => g.appName === 'Sugar').launchUri, 'com.epicgames.launcher://apps/Sugar?action=launch&silent=true');
  assert.ok(/1 fiche du launcher illisible/.test(r.warnings.join(' ')));
});

test('launcher Epic absent : rien de trouvé, aucun message ; dossier seulement sous Windows', async () => {
  const r = await epic.readInstalledFromLauncher(path.join(await tmp(), 'nexiste-pas'));
  assert.deepStrictEqual(r, { found: false, games: [], warnings: [] });
  assert.strictEqual(epic.manifestsDir({ platform: 'linux' }), null);
  assert.strictEqual(epic.manifestsDir({ platform: 'win32', env: { ProgramData: 'D:\\PD' } }), path.join('D:\\PD', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests'));
  assert.ok(/^com\.epicgames\.launcher:\/\/apps\/.+\?action=launch$/.test(epic.launchUri('Sugar', 'a', 'b', true)), 'installation : le launcher s\'ouvre sur le jeu');
});

// ---------- Réponses de Legendary ----------

test('Legendary : liste des jeux possédés (pochette réduite, page boutique, DLC et adresses douteuses écartés)', () => {
  const games = epic.parseOwned('[cli] INFO: avant le JSON\n' + LIST);
  assert.deepStrictEqual(games.map(g => g.appName), ['Fortnite', 'Sugar']);
  const fn = games[0];
  assert.strictEqual(fn.cover, 'https://cdn1.epicgames.com/offer/fn/tall_1200x1600.jpg?h=480&quality=medium&resize=1&w=360');
  assert.strictEqual(fn.coverFallback, 'https://cdn1.epicgames.com/offer/fn/tall_1200x1600.jpg');
  assert.strictEqual(fn.storeUrl, 'https://store.epicgames.com/p/fortnite');
  assert.deepStrictEqual(fn.developers, ['Epic Games']);
  assert.ok(/fn%3A4fe75bbc/.test(fn.launchUri));
  const hades = games[1];
  assert.strictEqual(hades.title, 'Hades');
  assert.strictEqual(hades.cover, '', 'image http ou hors Epic refusée');
  assert.strictEqual(hades.storeUrl, '', 'adresse boutique douteuse refusée');
  assert.throws(() => epic.parseOwned(''), /rien renvoyé/);
  assert.throws(() => epic.parseOwned('{"account":"x"}'), /inattendue/);
});

test('Legendary : état de connexion et code de connexion', () => {
  assert.deepStrictEqual(epic.parseStatus('{"account": "Joueur", "games_available": 12}'), { loggedIn: true, account: 'Joueur' });
  assert.deepStrictEqual(epic.parseStatus('{"account": "<not logged in>"}'), { loggedIn: false, account: '' });
  assert.strictEqual(epic.codeFromUrl('https://localhost/launcher/authorized?code=abcdef0123456789'), 'abcdef0123456789');
  assert.strictEqual(epic.codeFromUrl('https://www.epicgames.com/?code=abcdef0123456789'), '', 'seulement l\'adresse de fin « localhost »');
  assert.strictEqual(epic.codeFromUrl('https://localhost/?code=<script>'), '');
  assert.strictEqual(epic.codeFromRedirectPage('{"redirectUrl":"x","authorizationCode":"0123456789abcdef","sid":null}'), '0123456789abcdef');
  assert.strictEqual(epic.codeFromRedirectPage('{"authorizationCode":null}'), '');
  assert.strictEqual(epic.codeFromRedirectPage('<html>'), '');
});

test('Legendary : commandes lancées avec son propre dossier, code jamais journalisé, session expirée reconnue', async () => {
  const dir = await tmp();
  const calls = [];
  const logs = [];
  let answers = {};
  const fake = epic.createLegendary({
    resolveTool: async () => ({ ok: true, path: '/outils/legendary' }),
    configDir: path.join(dir, 'legendary'),
    env: { PATH: '/bin' },
    log: m => logs.push(m),
    exec: async (file, args, opts) => { calls.push({ file, args, env: opts.env }); return answers[args[0]] || { code: 0, stdout: '', stderr: '' }; }
  });
  answers.status = { code: 0, stdout: '{"account":"Joueur"}', stderr: '' };
  answers.auth = { code: 1, stdout: '', stderr: 'boum' };
  const st = await fake.auth('CODE-SECRET-123456');
  assert.strictEqual(st.account, 'Joueur');
  assert.deepStrictEqual(calls[0].args, ['auth', '--code=CODE-SECRET-123456']);
  assert.strictEqual(calls[0].env.LEGENDARY_CONFIG_PATH, path.join(dir, 'legendary'));
  assert.strictEqual(calls[0].env.PATH, '/bin');
  assert.ok(!logs.join(' ').includes('CODE-SECRET'), 'le code n\'apparaît jamais dans le journal');
  answers.list = { code: 0, stdout: LIST, stderr: '' };
  assert.strictEqual((await fake.listOwned()).length, 2);
  assert.deepStrictEqual(calls[calls.length - 1].args, ['list', '--json', '--third-party']);
  answers.list = { code: 1, stdout: '', stderr: '[cli] ERROR: Login failed, cannot continue!' };
  await assert.rejects(() => fake.listOwned(), e => e.code === 'login');
  answers.status = { code: 0, stdout: '{"account":"<not logged in>"}', stderr: '' };
  await assert.rejects(() => fake.auth('AUTRE-CODE-123456'), e => e.code === 'auth');
  const none = epic.createLegendary({ resolveTool: async () => ({ ok: false }), configDir: dir, exec: async () => assert.fail('ne doit pas être lancé') });
  await assert.rejects(() => none.status(), e => e.code === 'notool');
});

// ---------- Service : synchronisation, connexion, lancement ----------

async function makeService(epicDeps) {
  const dir = await tmp();
  const calls = { external: [] };
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async u => { calls.external.push(u); },
    spawnDetached: async () => {},
    fileExists: async () => true,
    steamOpts: { platform: 'linux', home: path.join(dir, 'home-vide') },
    epic: epicDeps,
    enrichDelayMs: 0
  });
  await svc.init();
  return { svc, calls, dir };
}

function fakeEpic(o) {
  const st = Object.assign({
    tool: true, loggedIn: false, installTool: { ok: true }, window: { ok: true, code: 'abcdef0123456789' },
    installed: { found: true, games: [], warnings: [] }, owned: [], listError: null, counts: {}
  }, o);
  const count = k => { st.counts[k] = (st.counts[k] || 0) + 1; };
  st.deps = {
    readInstalled: async () => { count('readInstalled'); return st.installed; },
    toolReady: async () => st.tool,
    installTool: async () => { count('installTool'); if (st.installTool.ok) st.tool = true; return st.installTool; },
    openLogin: async () => { count('openLogin'); return st.window; },
    clearLogin: async () => { count('clearLogin'); },
    legendary: {
      status: async () => { count('status'); return { loggedIn: st.loggedIn, account: st.loggedIn ? 'Joueur' : '' }; },
      auth: async (code) => { count('auth'); st.code = code; st.loggedIn = true; return { loggedIn: true, account: 'Joueur' }; },
      logout: async () => { count('logout'); st.loggedIn = false; },
      listOwned: async () => { count('listOwned'); if (st.listError) throw st.listError; return st.owned; }
    }
  };
  return st;
}

test('Epic sans connexion : les jeux installés avec le launcher Epic arrivent, lançables et sans doublon', async () => {
  const fe = fakeEpic({
    installed: { found: true, warnings: [], games: [{ appName: 'Sugar', title: 'Hades', namespace: 'ns', catalogItemId: 'cat', installPath: 'C:\\Jeux\\Hades', launchUri: epic.launchUri('Sugar', 'ns', 'cat') }] }
  });
  const { svc, calls } = await makeService(fe.deps);
  // Hades déjà présent via un import Playnite, sans identifiant Epic
  lib.upsert(svc.library, { title: 'Hades', launcher: 'Epic' });
  lib.upsert(svc.library, { title: 'Hades', launcher: 'Steam', externalId: '1145360' });
  const r = await svc.syncAll();
  assert.ok(r.ok, r.message);
  assert.ok(/Epic : 1 jeu installé/.test(r.message), r.message);
  assert.strictEqual(fe.counts.listOwned, undefined, 'pas connecté : Legendary n\'est pas interrogé');
  const hades = svc.library.games.filter(g => g.title === 'Hades');
  assert.strictEqual(hades.length, 1);
  const epicSources = hades[0].sources.filter(s => s.launcher === 'Epic');
  assert.strictEqual(epicSources.length, 1, 'la source Epic importée est complétée, pas dupliquée');
  assert.strictEqual(epicSources[0].externalId, 'Sugar');
  assert.strictEqual(epicSources[0].installed, true);
  const i = hades[0].sources.indexOf(epicSources[0]);
  const l = await svc.launch(hades[0].id, i, 'play');
  assert.ok(l.ok, l.message);
  assert.strictEqual(calls.external[0], 'com.epicgames.launcher://apps/ns%3Acat%3ASugar?action=launch&silent=true');
});

test('Epic connecté : jeux possédés + installés fusionnés, pochette, page boutique, installation par le launcher', async () => {
  const owned = epic.parseOwned(LIST);
  const fe = fakeEpic({
    loggedIn: true, owned,
    installed: { found: true, warnings: [], games: [{ appName: 'Fortnite', title: 'Fortnite', namespace: 'fn', catalogItemId: '4fe75bbc5a674f4f9b356b5c90567da5', installPath: 'C:\\Fn', launchUri: owned[0].launchUri }] }
  });
  const { svc, calls } = await makeService(fe.deps);
  const r = await svc.syncEpic();
  assert.ok(r.ok, r.message);
  assert.ok(/2 jeux possédés, 1 jeu installé · 2 nouveaux jeux ajoutés/.test(r.message), r.message);
  const fn = svc.library.games.find(g => g.title === 'Fortnite');
  assert.strictEqual(fn.sources.length, 1);
  assert.strictEqual(fn.sources[0].installed, true);
  assert.ok(fn.cover.startsWith('https://cdn1.epicgames.com/'));
  const hades = svc.library.games.find(g => g.title === 'Hades');
  assert.strictEqual(hades.sources[0].installed, false);
  const inst = await svc.launch(hades.id, 0, 'install');
  assert.ok(inst.ok, inst.message);
  assert.strictEqual(calls.external[0], 'com.epicgames.launcher://apps/ns-hades%3Acat-hades%3ASugar?action=launch');
  const store = await svc.openStore(fn.id, 0);
  assert.ok(store.ok);
  // 0.24 : la page du jeu s'ouvre dans l'onglet Boutiques de l'application (plus dans le navigateur)
  assert.deepStrictEqual({ shop: store.shop, url: store.url }, { shop: 'epic', url: 'https://store.epicgames.com/p/fortnite' });
  assert.strictEqual(calls.external.length, 1, 'rien n\'est ouvert dans le navigateur');
  // un jeu désinstallé disparaît des installés à la synchronisation suivante
  fe.installed = { found: true, warnings: [], games: [] };
  await svc.syncEpic();
  assert.strictEqual(svc.library.games.find(g => g.title === 'Fortnite').sources[0].installed, false);
});

test('Epic : session expirée -> message clair, installés gardés ; rien du tout -> message', async () => {
  const err = new Error('x');
  err.code = 'login';
  const fe = fakeEpic({ loggedIn: true, listError: err, installed: { found: true, warnings: [], games: [{ appName: 'A', title: 'Alpha', launchUri: epic.launchUri('A') }] } });
  const { svc } = await makeService(fe.deps);
  const r = await svc.syncEpic();
  assert.ok(r.ok);
  assert.ok(r.warnings.some(w => /connexion à Epic a expiré/.test(w) && /page « Connexion »/.test(w)), r.warnings.join(' | '));
  assert.ok(svc.library.games.some(g => g.title === 'Alpha'));
  const empty = fakeEpic({ installed: { found: false, games: [], warnings: [] } });
  const s2 = (await makeService(empty.deps)).svc;
  const r2 = await s2.syncEpic();
  assert.strictEqual(r2.ok, false);
  assert.ok(/Aucun jeu Epic/.test(r2.message));
  const r3 = await s2.syncAll();
  assert.strictEqual(r3.ok, false, 'ni Steam ni Epic');
  assert.ok(/Steam n'a pas été trouvé/.test(r3.message) && !/Epic/.test(r3.message), r3.message);
});

test('connexion Epic : Legendary installé au premier clic, code transmis, état mémorisé, déconnexion complète', async () => {
  const fe = fakeEpic({ tool: false });
  const { svc } = await makeService(fe.deps);
  assert.deepStrictEqual(await svc.epicStatus(), { ok: true, available: true, toolReady: false, loggedIn: false, account: '' });
  const r = await svc.epicLogin();
  assert.ok(r.ok, r.message);
  assert.strictEqual(fe.counts.installTool, 1);
  assert.strictEqual(fe.code, 'abcdef0123456789');
  const st = await svc.epicStatus();
  assert.strictEqual(st.loggedIn, true);
  assert.strictEqual(st.account, 'Joueur');
  assert.strictEqual(fe.counts.status, undefined, 'état mémorisé : Legendary n\'est pas relancé pour rien');
  await svc.epicLogout();
  assert.strictEqual(fe.counts.logout, 1);
  assert.strictEqual(fe.counts.clearLogin, 1);
  assert.strictEqual((await svc.epicStatus()).loggedIn, false);
});

test('connexion Epic : fenêtre fermée, outil impossible à installer, code refusé', async () => {
  let fe = fakeEpic({ window: { ok: false, canceled: true } });
  let svc = (await makeService(fe.deps)).svc;
  let r = await svc.epicLogin();
  assert.deepStrictEqual([r.ok, r.canceled, r.message], [false, true, 'Connexion annulée.']);
  assert.strictEqual(fe.counts.auth, undefined);

  fe = fakeEpic({ tool: false, installTool: { ok: false, message: 'Pas de connexion à GitHub pour le moment.' } });
  svc = (await makeService(fe.deps)).svc;
  r = await svc.epicLogin();
  assert.strictEqual(r.ok, false);
  assert.ok(/Legendary n'a pas pu être installé : Pas de connexion à GitHub/.test(r.message));
  assert.strictEqual(fe.counts.openLogin, undefined, 'pas de fenêtre sans l\'outil');

  fe = fakeEpic();
  fe.deps.legendary.auth = async () => { const e = new Error('Epic a refusé la connexion.'); e.code = 'auth'; throw e; };
  svc = (await makeService(fe.deps)).svc;
  r = await svc.epicLogin();
  assert.strictEqual(r.ok, false);
  assert.ok(/refusé/.test(r.message));
});

test('sans module Epic (tests, autres systèmes) : tout reste utilisable', async () => {
  const { svc } = await makeService(undefined);
  assert.strictEqual((await svc.epicStatus()).available, false);
  assert.strictEqual((await svc.epicLogin()).ok, false);
  const r = await svc.syncAll();
  assert.strictEqual(r.ok, false);
});

// ---------- Fenêtre de connexion (faux Electron) ----------

function loadLogin(state) {
  class FakeWebContents extends EventEmitter {
    setWindowOpenHandler(fn) { state.openHandler = fn; }
    setUserAgent(ua) { state.ua = ua; }
    getURL() { return state.url || ''; }
    async executeJavaScript() { return state.body || ''; }
  }
  class FakeWindow extends EventEmitter {
    constructor(opts) { super(); this.opts = opts; this.webContents = new FakeWebContents(); this.destroyed = false; state.windows.push(this); }
    loadURL(url) { state.loaded.push(url); return Promise.resolve(); }
    isDestroyed() { return this.destroyed; }
    close() { if (this.destroyed) return; this.destroyed = true; this.emit('closed'); }
  }
  const ses = { setPermissionRequestHandler(fn) { state.perm = fn; }, clearStorageData: async () => { state.cleared = true; } };
  const fake = { BrowserWindow: FakeWindow, session: { fromPartition: p => { state.partition = p; return ses; } } };
  const orig = Module._load;
  Module._load = function (request, ...rest) { return request === 'electron' ? fake : orig.call(this, request, ...rest); };
  try {
    delete require.cache[require.resolve('../src/epic-login')];
    return require('../src/epic-login');
  } finally {
    Module._load = orig;
  }
}

test('fenêtre Epic : page officielle, code lu sur l\'adresse de fin (jamais ouverte), session séparée', async () => {
  const state = { windows: [], loaded: [] };
  const m = loadLogin(state);
  const logs = [];
  const login = m.createEpicLogin({ log: x => logs.push(x) });
  const p = login.login();
  assert.strictEqual(login.login(), p, 'une seule fenêtre à la fois');
  const w = state.windows[0];
  assert.strictEqual(w.opts.webPreferences.partition, 'persist:epic');
  assert.strictEqual(w.opts.webPreferences.sandbox, true);
  assert.strictEqual(w.opts.webPreferences.nodeIntegration, false);
  assert.strictEqual(w.opts.webPreferences.preload, undefined);
  assert.strictEqual(state.loaded[0], 'https://www.epicgames.com/id/login?responseType=code');
  assert.ok(/EpicGamesLauncher/.test(state.ua));
  assert.deepStrictEqual(state.openHandler(), { action: 'deny' });
  let blocked = false;
  w.webContents.emit('will-navigate', { preventDefault: () => { blocked = true; } }, 'http://exemple.test/');
  assert.ok(blocked, 'page non https refusée');
  blocked = false;
  w.webContents.emit('will-navigate', { preventDefault: () => { blocked = true; } }, 'https://accounts.google.com/o/oauth2');
  assert.ok(!blocked, 'connexion avec Google permise');
  let stopped = false;
  w.webContents.emit('will-redirect', { preventDefault: () => { stopped = true; } }, 'https://localhost/launcher/authorized?code=abcdef0123456789');
  const r = await p;
  assert.deepStrictEqual(r, { ok: true, code: 'abcdef0123456789' });
  assert.ok(stopped, 'l\'adresse localhost n\'est pas ouverte');
  assert.ok(w.destroyed, 'la fenêtre se ferme toute seule');
  assert.ok(!logs.join(' ').includes('abcdef0123456789'));
  let granted = 'non';
  state.perm(null, 'media', v => { granted = v; });
  assert.strictEqual(granted, false);
  await login.clear();
  assert.ok(state.cleared);
});

test('fenêtre Epic : code lu dans la page JSON de fin, ou fenêtre fermée = annulé', async () => {
  const state = { windows: [], loaded: [] };
  const m = loadLogin(state);
  const login = m.createEpicLogin({});
  let p = login.login();
  state.url = 'https://www.epicgames.com/id/api/redirect?clientId=x&responseType=code';
  state.body = '{"redirectUrl":"https://localhost/launcher/authorized?code=zz","authorizationCode":"0123456789abcdef","sid":null}';
  state.windows[0].webContents.emit('did-finish-load');
  assert.deepStrictEqual(await p, { ok: true, code: '0123456789abcdef' });
  p = login.login();
  state.windows[1].close();
  assert.deepStrictEqual(await p, { ok: false, canceled: true });
  assert.ok(m.isRedirectPage('https://www.epicgames.com/id/api/redirect?x=1'));
  assert.ok(!m.isRedirectPage('https://evil.example/id/api/redirect'));
});
