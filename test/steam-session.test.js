'use strict';
// La fenêtre de connexion Steam, testée avec un faux « electron » (la vraie fenêtre ne peut pas s'ouvrir ici).
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const { EventEmitter } = require('events');

function makeFakeElectron(state) {
  class FakeWebContents extends EventEmitter {
    setWindowOpenHandler(fn) { state.openHandler = fn; }
    executeJavaScript(code) { state.scripts = (state.scripts || []).concat([code]); return Promise.resolve(/fetch\(/.test(code) ? state.innerReply : state.pageText); }
    getURL() { return state.lastUrl || ''; }
  }
  class FakeWindow extends EventEmitter {
    constructor(opts) {
      super();
      this.opts = opts;
      this.webContents = new FakeWebContents();
      this.destroyed = false;
      state.windows.push(this);
    }
    loadURL(url) {
      state.loaded.push(url); state.lastUrl = url;
      if (state.finishLoad) setTimeout(() => this.webContents.emit('did-finish-load'), 5);
      return Promise.resolve();
    }
    isDestroyed() { return this.destroyed; }
    close() { if (this.destroyed) return; this.destroyed = true; this.emit('closed'); }
  }
  const ses = {
    cookies: { get: async () => state.cookies, flushStore: async () => { state.flushed = true; } },
    setPermissionRequestHandler(fn) { state.permHandler = fn; },
    getUserAgent: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ma-ludotheque/0.3.1 Chrome/140.0.0.0 Electron/45.3.3 Safari/537.36',
    setUserAgent(ua) { state.ua = ua; },
    clearStorageData: async () => { state.cleared = true; state.cookies = []; },
    fetch: async (url, init) => { state.fetches.push({ url, init }); return { ok: true, status: 200, url, text: async () => 'corps' }; }
  };
  return { BrowserWindow: FakeWindow, session: { fromPartition: (p) => { state.partition = p; return ses; } } };
}

function load(state) {
  const orig = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return makeFakeElectron(state);
    return orig.call(this, request, ...rest);
  };
  try {
    delete require.cache[require.resolve('../src/steam-session')];
    return require('../src/steam-session');
  } finally {
    Module._load = orig;
  }
}

const freshState = () => ({ windows: [], loaded: [], fetches: [], cookies: [] });
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('adresses : seules les pages Steam s\'ouvrent, seules deux adresses se lisent', () => {
  const m = load(freshState());
  assert.ok(m.isSteamPage('https://steamcommunity.com/login/home/'));
  assert.ok(m.isSteamPage('https://login.steampowered.com/jwt/finalizelogin'));
  assert.ok(!m.isSteamPage('http://steamcommunity.com/'));
  assert.ok(!m.isSteamPage('https://steamcommunity.com.evil.example/'));
  assert.ok(!m.isSteamPage('https://example.com/steamcommunity.com'));
  assert.ok(!m.isSteamPage('file:///C:/secret'));
  assert.ok(m.isReadableUrl('https://steamcommunity.com/profiles/76561198000000001/games/?tab=all'));
  assert.ok(m.isReadableUrl('https://store.steampowered.com/dynamicstore/userdata/'));
  assert.ok(!m.isReadableUrl('https://login.steampowered.com/'));
  assert.ok(!m.isReadableUrl('https://example.com/'));
});

test('état : connecté seulement si le cookie de connexion contient un identifiant Steam', async () => {
  const state = freshState();
  const { createSteamSession } = load(state);
  const sess = createSteamSession({});
  assert.deepStrictEqual(await sess.status(), { loggedIn: false, steamId: '' });
  state.cookies = [{ name: 'steamLoginSecure', value: 'bidon' }];
  assert.strictEqual((await sess.status()).loggedIn, false);
  state.cookies = [{ name: 'steamLoginSecure', value: '76561198000000001%7C%7Cjeton' }];
  assert.deepStrictEqual(await sess.status(), { loggedIn: true, steamId: '76561198000000001' });
  assert.strictEqual(state.partition, 'persist:steam', 'session séparée du reste de l\'application');
  assert.ok(!/Electron|ma-ludotheque/.test(state.ua), 'se présente comme Chrome : ' + state.ua);
  assert.ok(/Chrome\/140/.test(state.ua) && /Safari/.test(state.ua));
  let granted = 'non appelé';
  state.permHandler(null, 'media', ok => { granted = ok; });
  assert.strictEqual(granted, false, 'aucune permission accordée');
});

test('connexion : la fenêtre est sûre, bloque les sites étrangers et se ferme dès que le cookie apparaît', async () => {
  const state = freshState();
  const { createSteamSession, LOGIN_URL } = load(state);
  const parent = {};
  const sess = createSteamSession({ getParent: () => parent, pollMs: 20, storeWaitMs: 150 });
  const p = sess.login();
  const again = sess.login();
  assert.strictEqual(p, again, 'une seule fenêtre à la fois');
  assert.strictEqual(state.windows.length, 1);
  const w = state.windows[0];
  assert.strictEqual(w.opts.webPreferences.partition, 'persist:steam');
  assert.strictEqual(w.opts.webPreferences.nodeIntegration, false);
  assert.strictEqual(w.opts.webPreferences.contextIsolation, true);
  assert.strictEqual(w.opts.webPreferences.sandbox, true);
  assert.strictEqual(w.opts.parent, parent);
  assert.strictEqual(w.opts.modal, true);
  assert.strictEqual(state.loaded[0], LOGIN_URL);
  assert.deepStrictEqual(state.openHandler(), { action: 'deny' });
  let prevented = 0;
  w.webContents.emit('will-navigate', { preventDefault: () => prevented++ }, 'https://example.com/');
  w.webContents.emit('will-navigate', { preventDefault: () => prevented++ }, 'https://steamcommunity.com/id/moi');
  assert.strictEqual(prevented, 1, 'seul le site étranger est bloqué');
  await sleep(100);
  assert.strictEqual(w.destroyed, false, 'toujours ouverte tant que la connexion n\'est pas faite');
  state.cookies = [{ name: 'steamLoginSecure', value: '76561198000000001%7C%7Cjeton', domain: 'steamcommunity.com' }];
  await sleep(60);
  assert.strictEqual(w.destroyed, false, 'elle attend un peu que la session de la boutique arrive aussi');
  state.cookies.push({ name: 'steamLoginSecure', value: '76561198000000001%7C%7Cjeton', domain: 'store.steampowered.com' });
  const t0 = Date.now();
  const r = await p;
  assert.ok(Date.now() - t0 < 140, 'se ferme dès que la session de la boutique est là');
  assert.deepStrictEqual(r, { ok: true, steamId: '76561198000000001' });
  assert.strictEqual(w.destroyed, true);
  assert.strictEqual(state.flushed, true, 'session enregistrée sur le disque');

  // la boutique ne répond pas : on ferme quand même après le délai
  const state2 = freshState();
  const m2 = load(state2);
  const s2 = m2.createSteamSession({ pollMs: 20, storeWaitMs: 100 });
  const p2 = s2.login();
  state2.cookies = [{ name: 'steamLoginSecure', value: '76561198000000001%7C%7Cjeton', domain: '.steamcommunity.com' }];
  assert.deepStrictEqual(await p2, { ok: true, steamId: '76561198000000001' });
});

test('connexion : fenêtre fermée sans se connecter = annulation, et on peut recommencer', async () => {
  const state = freshState();
  const { createSteamSession } = load(state);
  const sess = createSteamSession({});
  const p = sess.login();
  state.windows[0].close();
  assert.deepStrictEqual(await p, { ok: false, canceled: true });
  const p2 = sess.login();
  assert.strictEqual(state.windows.length, 2);
  state.windows[1].close();
  await p2;
});

test('lecture : envoie la session, refuse les autres adresses ; déconnexion efface tout', async () => {
  const state = freshState();
  const { createSteamSession } = load(state);
  const sess = createSteamSession({});
  const r = await sess.fetchText('https://steamcommunity.com/profiles/76561198000000001/games/?tab=all');
  assert.deepStrictEqual([r.ok, r.status, r.text], [true, 200, 'corps']);
  assert.strictEqual(state.fetches[0].init.credentials, 'include');
  await assert.rejects(sess.fetchText('https://example.com/'), /non autorisée/);
  assert.strictEqual(state.fetches.length, 1);
  state.cookies = [{ name: 'steamLoginSecure', value: '76561198000000001%7C%7Cx' }];
  await sess.logout();
  assert.strictEqual(state.cleared, true);
  assert.strictEqual((await sess.status()).loggedIn, false);
});

// ---------- Renouvellement de la session (le jeton de connexion dure environ 24 h) ----------

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cookieValue = exp => '76561198000000001%7C%7C' + b64({ alg: 'EdDSA' }) + '.' + b64({ sub: '76561198000000001', exp }) + '.sig-secrete';
const nowSec = () => Math.floor(Date.now() / 1000);

test('renouvellement : la boutique s\'ouvre dans une fenêtre cachée et sûre, et se ferme dès que le jeton est renouvelé', async () => {
  const state = freshState();
  const { createSteamSession } = load(state);
  state.cookies = [{ name: 'steamLoginSecure', value: cookieValue(nowSec() - 3600), domain: 'store.steampowered.com' }];
  const sess = createSteamSession({ pollMs: 20, refreshSettleMs: 5000, refreshMaxMs: 3000 });
  const p = sess.refresh();
  assert.strictEqual(p, sess.refresh(), 'un seul renouvellement à la fois');
  await sleep(30);
  const w = state.windows[0];
  assert.strictEqual(state.windows.length, 1);
  assert.strictEqual(w.opts.show, false, 'fenêtre cachée');
  assert.strictEqual(w.opts.webPreferences.partition, 'persist:steam');
  assert.strictEqual(w.opts.webPreferences.nodeIntegration, false);
  assert.strictEqual(w.opts.webPreferences.sandbox, true);
  assert.strictEqual(state.loaded[0], 'https://store.steampowered.com/');
  let prevented = 0;
  w.webContents.emit('will-navigate', { preventDefault: () => prevented++ }, 'https://example.com/');
  assert.strictEqual(prevented, 1, 'aucun site étranger');
  state.cookies = [{ name: 'steamLoginSecure', value: cookieValue(nowSec() + 86000), domain: 'store.steampowered.com' }];
  const t0 = Date.now();
  assert.deepStrictEqual(await p, { ok: true, renewed: true });
  assert.ok(Date.now() - t0 < 1000, 'ne patiente pas une fois le jeton renouvelé');
  assert.strictEqual(w.destroyed, true);
  assert.strictEqual(state.flushed, true, 'session enregistrée sur le disque');
});

test('renouvellement : sans changement visible, la page chargée suffit après un court délai ; sans page, le délai maximal ferme la fenêtre', async () => {
  const state = freshState();
  const { createSteamSession } = load(state);
  state.cookies = [{ name: 'steamLoginSecure', value: 'illisible', domain: 'store.steampowered.com' }];
  const sess = createSteamSession({ pollMs: 20, refreshSettleMs: 40, refreshMaxMs: 2000 });
  const p = sess.refresh();
  await sleep(20);
  state.windows[0].webContents.emit('did-finish-load');
  assert.deepStrictEqual(await p, { ok: true, renewed: false });
  assert.strictEqual(state.windows[0].destroyed, true);

  const state2 = freshState();
  const s2 = load(state2).createSteamSession({ pollMs: 20, refreshMaxMs: 80 });
  const r = await s2.refresh();
  assert.deepStrictEqual(r, { ok: false, reason: 'délai dépassé' });
  assert.strictEqual(state2.windows[0].destroyed, true);
  // et on peut recommencer
  const p3 = s2.refresh();
  await sleep(30);
  assert.strictEqual(state2.windows.length, 2);
  await p3;
});

test('diagnostic : durée de validité des jetons et jeton de renouvellement, jamais la valeur des cookies', async () => {
  const state = freshState();
  const { createSteamSession } = load(state);
  state.cookies = [
    { name: 'steamLoginSecure', value: cookieValue(nowSec() - 7200), domain: 'store.steampowered.com' },
    { name: 'steamLoginSecure', value: cookieValue(nowSec() + 36000), domain: '.steamcommunity.com' },
    { name: 'steamRefresh_steam', value: 'secret-de-renouvellement', domain: 'login.steampowered.com' }
  ];
  const d = await createSteamSession({}).diagnose();
  assert.ok(/store\.steampowered\.com : expiré depuis 2 h/.test(d), d);
  assert.ok(/steamcommunity\.com : valide encore 10 h/.test(d), d);
  assert.ok(/jeton de renouvellement présent/.test(d), d);
  assert.ok(!/secret|sig-secrete|7656119/.test(d), 'aucune valeur de cookie');
  state.cookies = [];
  assert.ok(/aucun cookie de connexion/.test(await createSteamSession({}).diagnose()));
});

test('page cachée : lit le texte d\'une page de Steam dans la même session, refuse les autres adresses, se ferme toujours', async () => {
  const state = freshState();
  const { createSteamSession } = load(state);
  state.finishLoad = true;
  state.pageText = 'Pretty-print\n{"success":1,"data":{"webapi_token":"abc"}}';
  const sess = createSteamSession({ pageSettleMs: 10, pageMaxMs: 500 });
  const r = await sess.fetchTextInPage('https://store.steampowered.com/pointssummary/ajaxgetasyncconfig');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.text, state.pageText);
  assert.strictEqual(r.url, 'https://store.steampowered.com/pointssummary/ajaxgetasyncconfig');
  const w = state.windows[0];
  assert.strictEqual(w.opts.show, false);
  assert.strictEqual(w.opts.webPreferences.partition, 'persist:steam');
  assert.strictEqual(w.opts.webPreferences.sandbox, true);
  assert.strictEqual(w.opts.webPreferences.nodeIntegration, false);
  assert.strictEqual(w.destroyed, true);
  await assert.rejects(() => sess.fetchTextInPage('https://example.com/'), /non autorisée/);
  assert.strictEqual(state.windows.length, 1, 'aucune fenêtre pour une adresse étrangère');
  // sans fin de chargement : délai maximal, fenêtre fermée
  state.finishLoad = false;
  await assert.rejects(() => sess.fetchTextInPage('https://steamcommunity.com/'), /délai dépassé/);
  assert.strictEqual(state.windows[1].destroyed, true);
});

test('requête interne : page légère du même site, puis requête du site vers lui-même ; autre site refusé', async () => {
  const state = freshState();
  const { createSteamSession } = load(state);
  state.finishLoad = true;
  state.innerReply = { status: 200, text: '{"success":1,"data":{"webapi_token":"abc"}}' };
  const sess = createSteamSession({ pageSettleMs: 10, pageMaxMs: 500 });
  const url = 'https://store.steampowered.com/pointssummary/ajaxgetasyncconfig';
  const r = await sess.fetchTextFromPage(url);
  assert.deepStrictEqual([r.ok, r.status, r.url, r.text], [true, 200, url, state.innerReply.text]);
  assert.strictEqual(state.loaded[0], 'https://store.steampowered.com/robots.txt', 'page légère du même site');
  const w = state.windows[0];
  assert.strictEqual(w.opts.show, false);
  assert.strictEqual(w.opts.webPreferences.partition, 'persist:steam');
  assert.strictEqual(w.opts.webPreferences.sandbox, true);
  assert.ok(state.scripts[0].includes(JSON.stringify(url)) && /credentials:"include"/.test(state.scripts[0]));
  assert.strictEqual(w.destroyed, true);
  await assert.rejects(() => sess.fetchTextFromPage('https://example.com/x'), /non autorisée/);
  await assert.rejects(() => sess.fetchTextFromPage(url, 'https://steamcommunity.com/'), /non autorisée/, 'la page et l\'adresse doivent être du même site');
  state.innerReply = { status: 403, text: 'refusé' };
  const bad = await sess.fetchTextFromPage('https://steamcommunity.com/pointssummary/ajaxgetasyncconfig');
  assert.deepStrictEqual([bad.ok, bad.status], [false, 403]);
});
