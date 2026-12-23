'use strict';
// Boutiques dans la fenêtre : vues séparées, sessions séparées, https seulement, rien de téléchargé, rien d'accordé.
const test = require('node:test');
const assert = require('node:assert');
const { createShopView, browserAgent, cleanRect, isHttps, discordPageKind, describeDiag, describePageLog, PAGE_SIZE_FIX_JS, TOKEN_PRESENT_JS } = require('../src/shop-view');
const shops = require('../src/core/shops');

function fakeEnv(extra) {
  const env = { sessions: new Map(), views: [], added: [], removed: [], opened: [], events: [], logs: [] };
  class FakeContents {
    constructor() { this.id = ++FakeContents.n; this.h = {}; this.url = ''; this.loads = []; this.hist = { back: false, fwd: false }; this.closed = false; this.calls = []; this.loading = false; }
    on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); }
    emit(ev, ...a) { for (const fn of this.h[ev] || []) fn(...a); }
    setWindowOpenHandler(fn) { this.openHandler = fn; }
    loadURL(u) { this.loads.push(u); this.url = u; return Promise.resolve(); }
    getURL() { return this.url; }
    getTitle() { return 'Titre de ' + this.url; }
    isLoading() { return this.loading; }
    reload() { this.calls.push('reload'); }
    stop() { this.calls.push('stop'); }
    close() { this.closed = true; }
    isDestroyed() { return this.closed; }
    setAudioMuted(m) { this.muted = m; this.calls.push('muted:' + m); }
    setZoomFactor(z) { this.zoom = z; this.calls.push('zoom:' + z); }
    executeJavaScript(code, gesture) { this.scripts = (this.scripts || []).concat(code); this.gestures = (this.gestures || []).concat(gesture === true); return Promise.resolve(); }
    get navigationHistory() { const s = this; return { canGoBack: () => s.hist.back, canGoForward: () => s.hist.fwd, goBack: () => s.calls.push('back'), goForward: () => s.calls.push('forward') }; }
  }
  FakeContents.n = 100;
  class FakeView {
    constructor(opts) { this.opts = opts; this.webContents = new FakeContents(); this.bounds = null; env.views.push(this); }
    setBounds(b) { this.bounds = b; }
  }
  const session = {
    fromPartition(p) {
      if (!env.sessions.has(p)) {
        const h = {};
        env.sessions.set(p, {
          partition: p, h, ua: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140 ma-ludotheque/0.10.0 Electron/45.5.0 Safari/537.36',
          setPermissionRequestHandler(fn) { this.perm = fn; }, setPermissionCheckHandler(fn) { this.check = fn; },
          setDisplayMediaRequestHandler(fn, opts) { this.display = fn; this.displayOpts = opts; },
          webRequest: { onBeforeRequest: (_filter, cb) => { env.sessions.get(p).beforeRequest = cb; }, onBeforeSendHeaders: (_filter, cb) => { env.sessions.get(p).sendHeaders = cb; } },
          on(ev, fn) { h[ev] = fn; }, getUserAgent() { return this.ua; }, setUserAgent(u) { this.ua = u; },
          flushed: 0, cookiesFlushed: 0, storagePath: '/nulle-part/Partitions/' + p.replace('persist:', ''),
          flushStorageData() { this.flushed++; },
          cookies: { get: async () => [{}, {}], flushStore: async () => { env.sessions.get(p).cookiesFlushed++; } }
        });
      }
      return env.sessions.get(p);
    }
  };
  const win = { contentView: { addChildView: v => env.added.push(v), removeChildView: v => env.removed.push(v) } };
  env.sv = createShopView(Object.assign({
    WebContentsView: FakeView, session, getWindow: () => win,
    openExternal: async u => { env.opened.push(u); }, emit: (c, p) => env.events.push([c, p]), log: m => env.logs.push(m),
    getDiscordPrefs: () => env.prefs || null
  }, extra || {}));
  return env;
}

test('aides : https seulement, agent de navigateur sans « Electron », cadre borné', () => {
  assert.ok(isHttps('https://store.steampowered.com/') && !isHttps('http://x.example/') && !isHttps('file:///c:/x') && !isHttps('javascript:alert(1)') && !isHttps('pas une adresse'));
  const ua = browserAgent('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140 ma-ludotheque/0.10.0 Electron/45.5.0 Safari/537.36');
  assert.ok(!/Electron|ma-ludotheque/.test(ua) && /Chrome\/140/.test(ua) && /Safari/.test(ua), ua);
  // depuis la 0.16 le programme s'appelle « Omni Gaming » : son nom ne doit pas non plus apparaître dans la signature
  const ua2 = browserAgent('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140 Omni-Gaming/0.16.0 Electron/45.5.0 Safari/537.36');
  assert.ok(!/Electron|omni/i.test(ua2) && /Chrome\/140/.test(ua2) && /Safari/.test(ua2), ua2);
  assert.deepStrictEqual(cleanRect({ x: 10.4, y: -5, width: 800.6, height: 'abc' }), { x: 10, y: 0, width: 801, height: 0 });
  assert.deepStrictEqual(cleanRect(null), { x: 0, y: 0, width: 0, height: 0 });
});

test('afficher une boutique : vue isolée, session à part, page de la boutique chargée, position donnée', () => {
  const env = fakeEnv();
  const r = env.sv.show('steam', '', { x: 250.2, y: 180, width: 1100, height: 650 });
  assert.strictEqual(r.ok, true);
  const v = env.views[0];
  assert.deepStrictEqual(v.opts.webPreferences, { partition: 'persist:shop-steam', contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false });
  assert.ok(!('preload' in v.opts.webPreferences), 'aucun accès à l\'application depuis la page');
  assert.deepStrictEqual(v.bounds, { x: 250, y: 180, width: 1100, height: 650 });
  assert.deepStrictEqual(v.webContents.loads, ['https://store.steampowered.com/']);
  assert.strictEqual(env.added[0], v);
  const ses = env.sessions.get('persist:shop-steam');
  let granted = 'x'; ses.perm({}, 'geolocation', ok => { granted = ok; });
  assert.strictEqual(granted, false, 'aucune permission accordée');
  assert.strictEqual(ses.check(), false);
  assert.ok(!/Electron/.test(ses.ua));
  let prevented = false; ses.h['will-download']({ preventDefault: () => { prevented = true; } });
  assert.strictEqual(prevented, true, 'aucun téléchargement');
  assert.deepStrictEqual(env.events.at(-1)[0], 'shop');
  assert.strictEqual(env.events.at(-1)[1].id, 'steam');
  assert.deepStrictEqual(env.sv.show('inconnue', '', {}), { ok: false, message: 'Boutique inconnue.' });
});

test('chaque boutique a sa propre session ; changer de boutique retire l\'ancienne vue, la retrouver garde la page', () => {
  const env = fakeEnv();
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  env.sv.show('gog', '', { x: 0, y: 0, width: 10, height: 10 });
  assert.deepStrictEqual([...env.sessions.keys()].sort(), ['persist:shop-gog', 'persist:shop-steam']);
  assert.strictEqual(env.removed[0], env.views[0], 'la vue Steam est retirée');
  assert.strictEqual(env.added[1], env.views[1]);
  env.views[0].webContents.url = 'https://store.steampowered.com/app/220/';
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  assert.strictEqual(env.views.length, 2, 'pas de nouvelle vue');
  assert.strictEqual(env.views[0].webContents.loads.length, 1, 'la page déjà ouverte n\'est pas rechargée');
  assert.strictEqual(env.views[0].webContents.getURL(), 'https://store.steampowered.com/app/220/');
});

test('recherche : ouvre la recherche de la boutique, texte encodé', () => {
  const env = fakeEnv();
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  env.sv.show('steam', 'Half-Life 2 & co', { x: 0, y: 0, width: 10, height: 10 });
  assert.strictEqual(env.views[0].webContents.loads.at(-1), 'https://store.steampowered.com/search/?term=Half-Life%202%20%26%20co');
  env.sv.show('ea', 'fifa', { x: 0, y: 0, width: 10, height: 10 });
  assert.strictEqual(env.views[1].webContents.loads.at(-1), 'https://www.ea.com/fr-fr/games', 'sans recherche propre : accueil');
});

test('navigation : seul https passe, les fenêtres demandées s\'ouvrent dans la même vue', () => {
  const env = fakeEnv();
  env.sv.show('epic', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  const ev = () => { const e = { prevented: false, preventDefault() { this.prevented = true; } }; return e; };
  for (const bad of ['http://store.epicgames.com/', 'file:///C:/Windows/win.ini', 'javascript:alert(1)', 'steam://run/220', 'data:text/html,x']) {
    const e = ev(); wc.emit('will-navigate', e, bad);
    assert.strictEqual(e.prevented, true, bad);
    const e2 = ev(); wc.emit('will-redirect', e2, bad);
    assert.strictEqual(e2.prevented, true, 'redirection ' + bad);
  }
  const ok = ev(); wc.emit('will-navigate', ok, 'https://www.epicgames.com/id/login');
  assert.strictEqual(ok.prevented, false);
  assert.deepStrictEqual(wc.openHandler({ url: 'https://accounts.epicgames.com/login' }), { action: 'deny' });
  assert.strictEqual(wc.loads.at(-1), 'https://accounts.epicgames.com/login');
  const before = wc.loads.length;
  assert.deepStrictEqual(wc.openHandler({ url: 'file:///C:/x' }), { action: 'deny' });
  assert.strictEqual(wc.loads.length, before, 'une fenêtre non https est ignorée');
});

test('barre : précédent, suivant, actualiser, navigateur (seulement un site de boutique), position', async () => {
  const env = fakeEnv();
  assert.strictEqual((await env.sv.nav('reload')).ok, false, 'rien d\'affiché');
  env.sv.show('gog', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  wc.hist = { back: true, fwd: false };
  await env.sv.nav('back'); await env.sv.nav('forward'); await env.sv.nav('reload'); await env.sv.nav('stop');
  assert.deepStrictEqual(wc.calls, ['back', 'reload', 'stop'], 'suivant ignoré tant qu\'il n\'y a pas de page suivante');
  assert.deepStrictEqual(await env.sv.nav('nimporte'), { ok: false, message: 'Action inconnue.' });
  wc.url = 'https://www.gog.com/fr/game/the_witcher';
  await env.sv.nav('browser');
  assert.strictEqual(env.opened.at(-1), 'https://www.gog.com/fr/game/the_witcher');
  wc.url = 'https://paiement.example/pay';
  await env.sv.nav('browser');
  assert.strictEqual(env.opened.at(-1), 'https://www.gog.com/fr/', 'hors des boutiques connues : l\'accueil de la boutique');
  env.sv.setBounds({ x: 5, y: 6, width: 700, height: 500 });
  assert.deepStrictEqual(env.views[0].bounds, { x: 5, y: 6, width: 700, height: 500 });
  // les événements de la page remontent à l'interface (état des boutons)
  wc.hist = { back: true, fwd: true }; wc.loading = true;
  wc.emit('did-navigate');
  const last = env.events.at(-1)[1];
  assert.deepStrictEqual([last.id, last.canGoBack, last.canGoForward, last.loading], ['gog', true, true, true]);
});

test('masquer et fermer : la vue est retirée de la fenêtre, puis les pages sont fermées', () => {
  const env = fakeEnv();
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  env.sv.show('xbox', '', { x: 0, y: 0, width: 10, height: 10 });
  assert.deepStrictEqual(env.sv.hide(), { ok: true });
  assert.strictEqual(env.removed.at(-1), env.views[1]);
  assert.strictEqual(env.sv.snapshot().id, null);
  assert.deepStrictEqual(env.sv.hide(), { ok: true }, 'masquer deux fois ne casse rien');
  env.sv.destroy();
  assert.ok(env.views.every(v => v.webContents.closed));
  assert.strictEqual(env.sv._views.size, 0);
});

test('toutes les boutiques de la liste s\'affichent en https', () => {
  const env = fakeEnv();
  for (const s of shops.SHOPS) {
    assert.strictEqual(env.sv.show(s.id, '', { x: 0, y: 0, width: 10, height: 10 }).ok, true, s.id);
  }
  for (const v of env.views) assert.ok(v.webContents.loads.every(u => u.startsWith('https://')));
});

test('Discord : le micro (audio) est autorisé pour discord.com seulement, tout le reste reste refusé ; les boutiques n\'ont rien', () => {
  const env = fakeEnv();
  assert.strictEqual(env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 }).ok, true);
  const ses = env.sessions.get('persist:shop-discord');
  const ask = (perm, url, types) => { let r = 'x'; ses.perm({}, perm, ok => { r = ok; }, { requestingUrl: url, mediaTypes: types }); return r; };
  assert.strictEqual(ask('media', 'https://discord.com/channels/@me', ['audio']), true, 'micro sur discord.com');
  assert.strictEqual(ask('media', 'https://discord.com/channels/@me', ['audio', 'video']), false, 'pas de caméra');
  assert.strictEqual(ask('media', 'https://discord.com/channels/@me', ['video']), false);
  assert.strictEqual(ask('media', 'https://evil.example/', ['audio']), false, 'autre site');
  assert.strictEqual(ask('media', 'https://discord.com.evil.example/', ['audio']), false, 'faux sous-domaine');
  assert.strictEqual(ask('media', 'http://discord.com/', ['audio']), false, 'http refusé');
  assert.strictEqual(ask('geolocation', 'https://discord.com/', []), false);
  assert.strictEqual(ask('notifications', 'https://discord.com/', []), false);
  assert.strictEqual(ask('display-capture', 'https://discord.com/', []), true, 'partage d\'écran : permis pour Discord (0.30), la source se choisit dans Omni');
  assert.strictEqual(ask('display-capture', 'https://discord.com.evil.example/', []), false);
  assert.strictEqual(ask('display-capture', 'http://discord.com/', []), false);
  assert.strictEqual(ses.check({}, 'media', 'https://discord.com', { mediaType: 'audio' }), true);
  assert.strictEqual(ses.check({}, 'media', 'https://discord.com', { mediaType: 'video' }), false);
  assert.strictEqual(ses.check({}, 'clipboard-read', 'https://discord.com', {}), false);
  // une boutique ordinaire n'obtient jamais le micro
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  const st = env.sessions.get('persist:shop-steam');
  let r = 'x'; st.perm({}, 'media', ok => { r = ok; }, { requestingUrl: 'https://store.steampowered.com/', mediaTypes: ['audio'] });
  assert.strictEqual(r, false);
});

test('Discord : les interrupteurs micro et sortie audio commandent les permissions (sans recharger), le reste reste refusé', () => {
  const env = fakeEnv();
  assert.strictEqual(env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 }).ok, true);
  const ses = env.sessions.get('persist:shop-discord');
  const ask = (perm, url, types) => { let r; ses.perm({}, perm, v => { r = v; }, { requestingUrl: url, mediaTypes: types }); return r; };
  const U = 'https://discord.com/channels/@me';
  assert.strictEqual(ask('media', U, ['audio']), true, 'micro actif par défaut');
  assert.strictEqual(ask('speaker-selection', U, []), true, 'choix de la sortie audio actif par défaut');
  env.sv.setDiscord({ mic: false });
  assert.strictEqual(ask('media', U, ['audio']), false, 'micro coupé : refusé');
  assert.strictEqual(ses.check({}, 'media', 'https://discord.com', { mediaType: 'audio' }), false);
  assert.strictEqual(ask('speaker-selection', U, []), true, 'la sortie audio reste permise');
  env.sv.setDiscord({ mic: true, audio: false });
  assert.strictEqual(ask('media', U, ['audio']), true);
  assert.strictEqual(ask('speaker-selection', U, []), false, 'sortie audio coupée : refusé');
  assert.strictEqual(ask('speaker-selection', 'https://discord.com.evil.example/', []), false);
  assert.strictEqual(ask('media', U, ['audio', 'video']), false, 'jamais la caméra');
  assert.strictEqual(ask('display-capture', U, []), true);
  env.sv.setDiscord({ screen: false });
  assert.strictEqual(ask('display-capture', U, []), false, 'interrupteur « Partage d\'écran » coupé');
});

test('Discord : son coupé, zoom et sourdine du micro appliqués tout de suite et rétablis à chaque chargement', () => {
  const env = fakeEnv();
  env.prefs = { mic: false, audio: false, zoom: 1.3 };   // réglages enregistrés de l'utilisateur
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  assert.deepStrictEqual(env.sv.discordPrefs(), { mic: false, audio: false, screen: true, zoom: 1.3 });
  wc.emit('dom-ready');
  assert.strictEqual(wc.muted, true, 'sortie audio coupée au chargement');
  assert.strictEqual(wc.zoom, 1.3);
  const lastMic = () => wc.scripts.filter(c => /__omni\.mic=/.test(c)).pop();
  assert.ok(/__omni\.mic=false/.test(lastMic()), 'micro en sourdine');
  // les interrupteurs agissent sans recharger la page
  const loads = wc.loads.length;
  let p = env.sv.setDiscord({ audio: true, mic: true });
  assert.strictEqual(wc.muted, false);
  assert.ok(/__omni\.mic=true/.test(lastMic()));
  p = env.sv.setDiscord({ zoomStep: 1 });
  assert.strictEqual(p.zoom, 1.4); assert.strictEqual(wc.zoom, 1.4);
  p = env.sv.setDiscord({ zoomStep: -1 }); p = env.sv.setDiscord({ zoomStep: -1 });
  assert.strictEqual(p.zoom, 1.2);
  p = env.sv.setDiscord({ zoomStep: 0 });
  assert.strictEqual(p.zoom, 1, 'retour à 100 %');
  assert.strictEqual(env.sv.setDiscord({ zoom: 9 }).zoom, 2, 'borné à 200 %');
  assert.strictEqual(env.sv.setDiscord({ zoom: 0.1 }).zoom, 0.5, 'borné à 50 %');
  assert.strictEqual(wc.loads.length, loads, 'aucun rechargement');
});

test('Discord : les autres boutiques n\'ont ni micro ni sortie audio, et rien ne se passe sans vue Discord', () => {
  const env = fakeEnv();
  assert.deepStrictEqual(env.sv.setDiscord({ mic: false }), { mic: false, audio: true, screen: true, zoom: 1 }, 'réglage mémorisé même sans page ouverte');
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  const ses = env.sessions.get('persist:shop-steam');
  let r; ses.perm({}, 'media', v => { r = v; }, { requestingUrl: 'https://store.steampowered.com/', mediaTypes: ['audio'] });
  assert.strictEqual(r, false);
  ses.perm({}, 'speaker-selection', v => { r = v; }, { requestingUrl: 'https://store.steampowered.com/', mediaTypes: [] });
  assert.strictEqual(r, false);
});

test('plus d\'accès rapides Discord : l\'action « quick:… » est refusée', async () => {
  const env = fakeEnv();
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  const n = wc.loads.length;
  assert.strictEqual((await env.sv.nav('quick:dm')).ok, false);
  assert.strictEqual((await env.sv.nav('quick:home')).ok, false);
  assert.strictEqual(wc.loads.length, n, 'rien n\'est chargé');
});

test('page précise d\'une boutique (fiche d\'un jeu) : acceptée seulement en https sur le site de CETTE boutique', () => {
  const env = fakeEnv();
  const R = { x: 0, y: 0, width: 10, height: 10 };
  env.sv.show('steam', '', R, 'https://store.steampowered.com/app/227300');
  const wc = env.views[0].webContents;
  assert.strictEqual(wc.loads[wc.loads.length - 1], 'https://store.steampowered.com/app/227300', 'la page du jeu est chargée, pas l\'accueil');
  const n = wc.loads.length;
  env.sv.show('steam', '', R, 'https://evil.example.com/app/1');
  env.sv.show('steam', '', R, 'http://store.steampowered.com/app/1');
  env.sv.show('steam', '', R, 'https://store.epicgames.com/fr/p/x');
  assert.strictEqual(wc.loads.length, n, 'adresse étrangère, non https ou d\'une autre boutique : ignorée, la page reste telle quelle');
  env.sv.show('epic', '', R, 'https://store.epicgames.com/fr/p/rocket-league');
  assert.strictEqual(env.views[1].webContents.loads[0], 'https://store.epicgames.com/fr/p/rocket-league');
});

test('Instant Gaming : le lien partenaire est ajouté à chaque page principale, sans boucle ni écrasement', () => {
  const env = fakeEnv();
  env.sv.show('instant', '', { x: 0, y: 0, width: 10, height: 10 });
  const ses = env.sessions.get('persist:shop-instant');
  assert.ok(ses && ses.beforeRequest, 'un filtre de requêtes est branché même sans bloqueur de publicités');
  const run = (url, type) => { let out; ses.beforeRequest({ url, resourceType: type || 'mainFrame', webContentsId: env.views[0].webContents.id }, r => { out = r; }); return out; };
  assert.strictEqual(run('https://www.instant-gaming.com/fr/123-acheter-x/').redirectURL, 'https://www.instant-gaming.com/fr/123-acheter-x/?igr=SoryaLuna');
  assert.strictEqual(run('https://www.instant-gaming.com/fr/123-acheter-x/').redirectURL, undefined, 'la même adresse n\'est pas réécrite deux fois de suite (pas de boucle)');
  assert.strictEqual(run('https://www.instant-gaming.com/fr/9-y/?igr=SoryaLuna').redirectURL, undefined, 'déjà bon');
  assert.strictEqual(run('https://www.instant-gaming.com/img/a.png', 'image').redirectURL, undefined, 'seulement les pages, jamais images ni scripts');
});

// ---------- 0.27.0 ----------

test('0.27 : le lien Rockstar mène à la liste des jeux de la boutique', () => {
  assert.strictEqual(shops.shopUrl('rockstar', ''), 'https://store.rockstargames.com/fr/view-all-games');
  assert.ok(shops.HOSTS.includes('store.rockstargames.com'));
});

test('0.27 : Instant Gaming — pas de lien partenaire sur la connexion, le compte, le panier ni le paiement', () => {
  for (const p of ['/fr/login/', '/fr/register/', '/en/account/orders', '/fr/cart/', '/fr/checkout/', '/fr/api/user', '/fr/ajax/login', '/fr/password/forgot']) {
    const u = 'https://www.instant-gaming.com' + p;
    assert.strictEqual(shops.withAffiliate(u), u, p);
  }
  assert.strictEqual(shops.withAffiliate('https://www.instant-gaming.com/fr/'), 'https://www.instant-gaming.com/fr/?igr=SoryaLuna');
  assert.strictEqual(shops.withAffiliate('https://www.instant-gaming.com/fr/1234-acheter-login-the-game/'), 'https://www.instant-gaming.com/fr/1234-acheter-login-the-game/?igr=SoryaLuna', 'un titre contenant « login » reste une page de jeu');
});

test('0.27 : GOG, Instant Gaming, Ubisoft et Rockstar reçoivent une page non retouchée (pas de script anti-clé d\'accès)', () => {
  for (const id of ['gog', 'instant', 'ubisoft', 'rockstar']) assert.ok(shops.UNTOUCHED.includes(id), id);
  for (const id of ['steam', 'epic', 'amazon', 'ea', 'battlenet', 'xbox', 'discord']) assert.ok(!shops.UNTOUCHED.includes(id), id + ' garde le blocage des clés d\'accès');
});

test('0.27 : « Accueil » repart de la boutique ; page bloquée : vue reconstruite à neuf, même session', async () => {
  const env = fakeEnv();
  env.sv.show('ubisoft', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  wc.url = 'https://store.ubisoft.com/fr/home';
  assert.strictEqual((await env.sv.nav('home')).ok, true);
  assert.strictEqual(wc.loads.at(-1), 'https://store.ubisoft.com/fr/', 'accueil de la boutique');
  assert.strictEqual(env.views.length, 1, 'page saine : pas de reconstruction');
  wc.emit('unresponsive');
  assert.strictEqual(env.sv.snapshot().stuck, true);
  const r = await env.sv.nav('home');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(env.views.length, 2, 'nouvelle vue');
  assert.strictEqual(env.views[1].opts.webPreferences.partition, 'persist:shop-ubisoft', 'même session : la connexion est gardée');
  assert.ok(env.removed.includes(env.views[0]) && env.views[0].webContents.closed, 'ancienne vue retirée et fermée');
  assert.strictEqual(env.views[1].webContents.loads[0], 'https://store.ubisoft.com/fr/');
  assert.strictEqual(env.sv.snapshot().stuck, false);
});

test('0.27 : actualiser une page vide repart de l\'accueil ; une page en échec est rechargée sans le cache ; une coupure passagère est retentée une fois', async () => {
  const env = fakeEnv();
  env.sv.show('epic', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  wc.url = '';
  await env.sv.nav('reload');
  assert.strictEqual(wc.loads.at(-1), 'https://store.epicgames.com/fr/', 'page vide : accueil');
  wc.url = 'https://store.epicgames.com/fr/p/x';
  wc.reloadIgnoringCache = () => wc.calls.push('hard');
  wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', wc.url, true);
  assert.strictEqual(env.sv.snapshot().failed, 'name not resolved');
  await env.sv.nav('reload');
  assert.ok(wc.calls.includes('hard'), 'en échec : rechargement sans cache');
  wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', wc.url, true);   // annulation normale : ignorée
  wc.emit('did-start-navigation', {}, wc.url, false, true);
  assert.strictEqual(env.sv.snapshot().failed, '', 'une nouvelle navigation efface l\'échec');
  const calls = wc.calls.length;
  wc.emit('did-fail-load', {}, -101, 'ERR_CONNECTION_RESET', wc.url, true);
  wc.emit('did-fail-load', {}, -101, 'ERR_CONNECTION_RESET', wc.url, true);
  await new Promise(r => setTimeout(r, 1700));
  assert.strictEqual(wc.calls.filter(c => c === 'reload').length, 1, 'une seule nouvelle tentative automatique');
});


// ---------- 0.29 : la connexion (cookies + stockage de la page, où Discord la garde) est écrite sur le disque ----------

test('0.29 : après un chargement ou un changement de page, les cookies et le stockage de la session sont écrits sur le disque (sans attendre l\'écriture périodique)', async () => {
  const env = fakeEnv({ flushAfterMs: 10 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const ses = env.sessions.get('persist:shop-discord');
  assert.strictEqual(ses.flushed, 0, 'pas avant que la page ait chargé');
  env.views[0].webContents.emit('did-finish-load');
  env.views[0].webContents.emit('did-navigate-in-page');   // Discord est une page unique : se connecter change l'adresse sans recharger
  await new Promise(r => setTimeout(r, 60));
  assert.strictEqual(ses.flushed, 1, 'deux événements rapprochés : une seule écriture');
  assert.strictEqual(ses.cookiesFlushed, 1);
});

test('0.29 : flushAll (avant de quitter) écrit toutes les boutiques ouvertes et note dans le journal ce que Discord a sur le disque, sans aucune valeur', async () => {
  const env = fakeEnv({ flushAfterMs: 100000 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  env.sv.show('steam', '', { x: 0, y: 0, width: 800, height: 600 });
  await env.sv.flushAll();
  assert.strictEqual(env.sessions.get('persist:shop-discord').flushed, 1);
  assert.strictEqual(env.sessions.get('persist:shop-steam').flushed, 1);
  await new Promise(r => setTimeout(r, 30));
  const lines = env.logs.filter(l => /^Discord : session sur le disque/.test(l));
  assert.strictEqual(lines.length, 2, 'au démarrage puis avant la fermeture : ' + JSON.stringify(env.logs));
  assert.ok(/au démarrage/.test(lines[0]) && /avant la fermeture/.test(lines[1]));
  assert.ok(/2 cookie\(s\)/.test(lines[0]), lines[0]);
  assert.ok(!/(token|jeton|=)/i.test(lines.join(' ')), 'aucune valeur dans le journal');
});


// ---------- 0.29 : GOG / Cloudflare — en-têtes « client hints » d'un vrai Chrome, dès la première requête ----------

test('0.29 : un cadre de la vérification qui ne charge pas, et un message d\'erreur de la vérification, sont notés dans le journal (sans adresse complète ni jeton), 12 lignes au plus', () => {
  const env = fakeEnv({});
  env.sv.show('gog', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/orchestrate?secret=ABCDEF', false);
  wc.emit('console-message', {}, 3, 'Turnstile error 600010 token=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789');
  wc.emit('console-message', {}, 1, 'turnstile : information sans importance');
  wc.emit('console-message', {}, 3, 'Une autre erreur sans rapport');
  const lines = env.logs.filter(l => /^Boutique gog : (un cadre|message de la)/.test(l));
  assert.strictEqual(lines.length, 2, JSON.stringify(env.logs));
  assert.ok(/challenges\.cloudflare\.com/.test(lines[0]) && !/orchestrate|secret|ABCDEF/.test(lines[0]), lines[0]);
  assert.ok(/600010/.test(lines[1]) && !/AbCdEf/.test(lines[1]), lines[1]);
  for (let i = 0; i < 30; i++) wc.emit('did-fail-load', {}, -2, 'ERR_FAILED', 'https://x.example/' + i, false);
  assert.ok(env.logs.filter(l => /^Boutique gog : /.test(l) && /cadre|vérification/.test(l)).length <= 12, 'borné');
});

// ---------- 0.29.1 : Discord garde sa connexion (la page ne la réécrit qu'à sa fermeture) ----------

test('0.31 : avant de quitter, la page de Discord est fermée POUR DE VRAI (navigation vers une page vide : vrai « beforeunload »), PUIS la session est écrite sur le disque', async () => {
  const env = fakeEnv({ flushAfterMs: 100000, saveLoginSettleMs: 5, saveLoginEveryMs: 100000, unloadWaitMs: 200 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  env.sv.show('steam', '', { x: 0, y: 0, width: 800, height: 600 });
  const order = [];
  const dwc = env.views.find(v => /discord\.com/.test(v.webContents.url)).webContents;
  const swc = env.views.find(v => /steam/.test(v.webContents.url)).webContents;
  const ses = env.sessions.get('persist:shop-discord');
  const load0 = dwc.loadURL.bind(dwc);
  dwc.loadURL = (u) => { order.push('fermeture:' + u); return load0(u); };
  const flush0 = ses.flushStorageData;
  ses.flushStorageData = function () { order.push('disque'); return flush0.call(this); };
  await env.sv.flushAll();
  assert.deepStrictEqual(order.slice(0, 2), ['fermeture:about:blank', 'disque'], 'la page d\'abord, le disque ensuite : ' + order.join());
  assert.ok(!(dwc.scripts || []).some(c => /dispatchEvent/.test(c)), 'plus aucun faux événement : Discord les ignore (isTrusted)');
  assert.ok(!swc.loads.includes('about:blank'), 'les autres boutiques ne sont pas fermées');
  assert.ok(env.logs.some(l => /Discord : la page a été fermée proprement/.test(l)), JSON.stringify(env.logs));
});

test('0.31 : si la page n\'est pas sur le site de Discord (page d\'erreur, autre site), elle n\'est pas touchée ; la session est quand même écrite', async () => {
  const env = fakeEnv({ flushAfterMs: 100000, saveLoginSettleMs: 5, saveLoginEveryMs: 100000 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  wc.url = 'https://discord.com.evil.example/app';
  wc.loads.length = 0;
  await env.sv.flushAll();
  assert.deepStrictEqual(wc.loads, [], 'un site qui n\'est pas Discord n\'est pas navigué');
  assert.strictEqual(env.sessions.get('persist:shop-discord').flushed, 1, 'la session est écrite quand même');
  assert.ok(env.logs.some(l => /rien à fermer/.test(l)), JSON.stringify(env.logs));
});

test('0.31 : pendant l\'utilisation, la session est écrite régulièrement et la connexion est vérifiée (oui / non) SANS fermer la page ; arrêt propre à la fermeture', async () => {
  const env = fakeEnv({ flushAfterMs: 100000, saveLoginSettleMs: 1, saveLoginEveryMs: 30 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  wc.scripts = [];
  wc.loads.length = 0;
  await new Promise(r => setTimeout(r, 140));
  assert.ok(wc.scripts.filter(c => /localStorage/.test(c)).length >= 2, 'vérifiée plusieurs fois');
  assert.deepStrictEqual(wc.loads, [], 'la page n\'est jamais fermée pendant l\'utilisation');
  assert.ok(env.sessions.get('persist:shop-discord').flushed >= 2, 'et écrite sur le disque à chaque fois');
  env.sv.destroy();
  const after = wc.scripts.length;
  await new Promise(r => setTimeout(r, 100));
  assert.strictEqual(wc.scripts.length, after, 'plus rien après la fermeture');
});

test('0.31 : une boutique qui n\'est pas Discord n\'est jamais fermée ni sondée, même en fin de programme', async () => {
  const env = fakeEnv({ flushAfterMs: 100000, saveLoginSettleMs: 1, saveLoginEveryMs: 20 });
  env.sv.show('steam', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  wc.scripts = [];
  wc.loads.length = 0;
  await env.sv.flushAll();
  await new Promise(r => setTimeout(r, 80));
  assert.ok(!(wc.scripts || []).some(c => /localStorage/.test(c)));
  assert.deepStrictEqual(wc.loads, []);
});

test('0.31 : Discord reconstruit (« Accueil » sur une page bloquée) : l\'ancienne page est fermée pour de vrai AVANT que la nouvelle ne s\'ouvre', async () => {
  const env = fakeEnv({ flushAfterMs: 100000, saveLoginSettleMs: 5, saveLoginEveryMs: 100000, unloadWaitMs: 200 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const oldWc = env.views[0].webContents;
  oldWc.loads.length = 0;
  env.sv._views.get('discord').stuck = true;
  const events = [];
  const load0 = oldWc.loadURL.bind(oldWc);
  oldWc.loadURL = (u) => { events.push('ancienne:' + u); return load0(u); };
  const closeOld = oldWc.close.bind(oldWc);
  oldWc.close = () => { events.push('ancienne fermée'); closeOld(); };
  await env.sv.nav('home');
  assert.strictEqual(env.views.length, 2, 'une vue neuve');
  assert.deepStrictEqual(events, ['ancienne:about:blank', 'ancienne fermée'], 'fermeture vraie, puis suppression');
  assert.ok(oldWc.closed);
  assert.ok(/discord\.com/.test(env.views[1].webContents.loads[0]), 'la nouvelle page s\'ouvre ensuite');
});

// ---------- 0.31 : correction de la taille de fenêtre vue par Discord + mesures du partage d'écran ----------

test('0.31 : la vue de Discord (et elle seule) reçoit le script de démarrage ; le secours de taille part dès que le document est prêt', () => {
  const env = fakeEnv({ discordPreload: '/chemin/discord-preload.js' });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  env.sv.show('steam', '', { x: 0, y: 0, width: 800, height: 600 });
  const dv = env.views.find(v => /discord/.test(v.webContents.url));
  const sv = env.views.find(v => /steam/.test(v.webContents.url));
  assert.strictEqual(dv.opts.webPreferences.preload, '/chemin/discord-preload.js');
  assert.ok(!('preload' in sv.opts.webPreferences), 'aucun script de démarrage ailleurs');
  assert.strictEqual(dv.opts.webPreferences.contextIsolation, true);
  assert.strictEqual(dv.opts.webPreferences.nodeIntegration, false);
  dv.webContents.emit('dom-ready');
  assert.ok(dv.webContents.scripts.includes(PAGE_SIZE_FIX_JS), 'secours de taille');
});

test('0.31 : la correction de taille donne à la page une taille de fenêtre égale à la sienne (plus de faux « outils de développement »), au démarrage et en secours', () => {
  const vm = require('vm');
  const fs = require('fs');
  const path = require('path');
  const mk = () => {
    const win = { innerWidth: 900, innerHeight: 600 };
    Object.defineProperty(win, 'outerWidth', { configurable: true, enumerable: true, get() { return 1280; }, set() {} });
    Object.defineProperty(win, 'outerHeight', { configurable: true, enumerable: true, get() { return 720; }, set() {} });
    return win;
  };
  // secours : exécuté par Omni dans la page
  const w1 = mk(); w1.window = w1;
  vm.runInNewContext(PAGE_SIZE_FIX_JS, w1);
  assert.strictEqual(w1.outerWidth - w1.innerWidth, 0);
  assert.strictEqual(w1.outerHeight - w1.innerHeight, 0);
  w1.innerWidth = 700;
  assert.strictEqual(w1.outerWidth, 700, 'suit la taille de la page');
  // script de démarrage : exécuté « dans le monde principal » de la page de Discord
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'discord-preload.js'), 'utf8');
  let func = null;
  const fakeRequire = n => { if (n === 'electron') return { contextBridge: { executeInMainWorld: o => { func = o.func; } } }; throw new Error('module inattendu ' + n); };
  vm.runInNewContext(src, { require: fakeRequire, console });
  assert.strictEqual(typeof func, 'function');
  const logs = [];
  const w2 = mk();
  w2.location = { hostname: 'discord.com' };
  w2.console = { info: m => logs.push(m) };
  w2.setTimeout = fn => { fn(); return 1; };
  w2.navigator = {};
  const runIn = Object.assign(w2, { window: w2 });
  vm.runInNewContext('(' + func.toString() + ')()', runIn);
  assert.strictEqual(w2.outerWidth - w2.innerWidth, 0);
  assert.strictEqual(w2.outerHeight - w2.innerHeight, 0);
  const win = logs.find(l => /\[omni-diag\] win /.test(l));
  assert.ok(win, 'écart réel noté : ' + JSON.stringify(logs));
  assert.deepStrictEqual(JSON.parse(win.replace('[omni-diag] win ', '')), { w: 380, h: 120 }, 'l\'écart d\'origine est mesuré avant la correction');
  // un autre site n'est pas touché
  const w3 = mk(); w3.location = { hostname: 'example.com' }; w3.console = { info() {} }; w3.setTimeout = fn => fn(); w3.navigator = {};
  vm.runInNewContext('(' + func.toString() + ')()', Object.assign(w3, { window: w3 }));
  assert.strictEqual(w3.outerWidth, 1280, 'hors Discord : intact');
});

test('0.31 : les mesures de la page (écart de taille, partage d\'écran) deviennent des lignes de journal sûres ; tout le reste est ignoré', () => {
  assert.strictEqual(describeDiag('une autre ligne de la console'), null);
  assert.strictEqual(describeDiag('[omni-diag] gdm ok pas du json'), null);
  assert.strictEqual(describeDiag('[omni-diag] inconnu {"a":1}'), null);
  const win = describeDiag('[omni-diag] win {"w":380,"h":120}');
  assert.ok(/380 × 120 px/.test(win.text) && /aurait été effacée/.test(win.text), win.text);
  assert.ok(/pas de risque/.test(describeDiag('[omni-diag] win {"w":0,"h":0}').text));
  const ok = describeDiag('[omni-diag] gdm ok {"want":"v1ao","v":1,"a":1,"w":1920,"h":1080,"fps":30,"surface":"monitor"}');
  assert.strictEqual(ok.kind, 'ok'); assert.strictEqual(ok.audio, true); assert.strictEqual(ok.wantsAudio, true);
  assert.ok(/vidéo : 1, son : 1, 1920×1080, 30 images\/s/.test(ok.text), ok.text);
  const err = describeDiag('[omni-diag] gdm error {"want":"v1a1","name":"NotReadableError","msg":"Could not start video source <script>alert(1)</script>"}');
  assert.strictEqual(err.kind, 'error'); assert.strictEqual(err.wantsAudio, true);
  assert.ok(/NotReadableError/.test(err.text) && !/[<>]/.test(err.text), err.text);
  assert.ok(/s'est arrêtée au bout de 3 s/.test(describeDiag('[omni-diag] gdm ended {"kind":"video","after":3}').text));
  assert.ok(/sans image reçue/.test(describeDiag('[omni-diag] gdm state {"after":4,"v":"live","muted":true,"a":"live"}').text));
  assert.strictEqual(describeDiag('[omni-diag] gdm ok {"want":"v1a0","v":1,"a":0}').audio, false);
});

test('0.31 : les mesures de la page arrivent dans le journal (ancienne ET nouvelle forme de l\'événement), et un échec AVEC le son décoche la case la fois suivante', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  wc.emit('console-message', { message: '[omni-diag] win {"w":300,"h":90}', level: 'info' });
  wc.emit('console-message', {}, 1, '[omni-diag] gdm ok {"want":"v1a1","v":1,"a":1,"w":1280,"h":720,"fps":30,"surface":"monitor"}');
  assert.ok(env.logs.some(l => /écart de taille vu par la page/.test(l)));
  assert.ok(env.logs.some(l => /la page a reçu le flux/.test(l)));
  const ses = env.sessions.get('persist:shop-discord');
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, () => {});
  await flush();
  assert.deepStrictEqual(env.events.filter(e => e[0] === 'screenpick').pop()[1].audioDefault, true, '0.32 : cochée au départ (le partage est relancé sans le son s\'il échoue)');
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick').pop()[1].audioNote, '');
  wc.emit('console-message', {}, 1, '[omni-diag] gdm error {"want":"v1a1","name":"NotReadableError","msg":"x"}');
  assert.ok(env.logs.some(l => /la case « son » sera décochée/.test(l)));
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, () => {});
  await flush();
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick').pop()[1].audioDefault, false, 'décochée par précaution');
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick').pop()[1].audioNote, 'failed', 'avec le mot qui explique l\'échec');
  // un partage avec le son qui réussit rétablit la case
  wc.emit('console-message', {}, 1, '[omni-diag] gdm ok {"want":"v1a1","v":1,"a":1,"w":1,"h":1,"fps":1,"surface":"monitor"}');
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, () => {});
  await flush();
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick').pop()[1].audioNote, '', 'un partage avec le son réussi efface la note d\'échec');
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick').pop()[1].audioDefault, true, 'et recoche la case');
  // mesure fausse ou d'un autre site : rien dans le journal
  const n = env.logs.length;
  wc.emit('console-message', {}, 1, 'Discord : faux message de la page');
  assert.strictEqual(env.logs.length, n);
});

test('0.31 : le message « avertissement » de la vérification de GOG est lu aussi avec la forme récente de l\'événement (objet unique)', () => {
  const env = fakeEnv({});
  env.sv.show('gog', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  wc.emit('console-message', { level: 'error', message: 'Turnstile error 600010' });
  wc.emit('console-message', { level: 'info', message: 'turnstile : information' });
  const lines = env.logs.filter(l => /message de la vérification/.test(l));
  assert.strictEqual(lines.length, 1, JSON.stringify(env.logs));
});

// ---------- 0.29.1 : GOG / Cloudflare — l'agent de navigateur des cadres vient de l'agent global (app.userAgentFallback) ----------

test('0.29.1 : l\'agent global ne contient plus « Electron » ni le nom d\'Omni (les cadres d\'une autre origine, comme la vérification de GOG, le lisent ici)', () => {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) omni-gaming/0.29.1 Chrome/146.0.0.0 Electron/45.7.0 Safari/537.36';
  const clean = browserAgent(ua);
  assert.strictEqual(clean, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36');
  assert.strictEqual(browserAgent(clean), clean, 'déjà propre : inchangé');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const at = src.indexOf('app.userAgentFallback = browserAgent(');
  assert.ok(at > 0, 'réglé dans main.js');
  assert.ok(at < src.indexOf('app.whenReady()'), 'avant le démarrage : avant toute page');
});

test('0.29.1 : plus de réglage d\'identité par le débogueur (il ne répondait jamais) : aucune vue n\'attache le débogueur, et la page se charge tout de suite', async () => {
  const env = fakeEnv({});
  env.sv.show('gog', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  assert.strictEqual(wc.loads.length, 1, 'page demandée sans attendre');
  assert.ok(!env.logs.some(l => /identité du navigateur/i.test(l)), JSON.stringify(env.logs));
});

// ---------- 0.30 : partage d'écran de Discord, avec le son ----------

function fakeCapturer(list) {
  const img = { isEmpty: () => false, toJPEG: () => Buffer.from('jpeg'), toDataURL: () => 'data:image/png;base64,AA==' };
  return { calls: [], getSources(o) { this.calls.push(o); return Promise.resolve(list || [
    { id: 'screen:0:0', name: 'Écran 1', thumbnail: img },
    { id: 'window:42:0', name: 'Hades\u0000  II', thumbnail: img },
    { id: 'window:43:0', name: '   ', thumbnail: img }
  ]); } };
}
const flush = () => new Promise(r => setImmediate(r));

test('partage d\'écran : la page de Discord demande, Omni propose, l\'utilisateur choisit, le son de l\'ordinateur est en option', async () => {
  const cap = fakeCapturer();
  const env = fakeEnv({ desktopCapturer: cap, platform: 'win32', screenAnswerDelayMs: 0 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const ses = env.sessions.get('persist:shop-discord');
  assert.strictEqual(typeof ses.display, 'function', 'gestionnaire branché pour Discord');
  assert.deepStrictEqual(ses.displayOpts, { useSystemPicker: false }, 'notre choix, pas celui du système');
  const answers = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true, videoRequested: true }, r => answers.push(r));
  await flush();
  assert.strictEqual(answers.length, 0, 'rien n\'est répondu avant le choix');
  const ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  assert.strictEqual(ev.audio, true);
  assert.deepStrictEqual(ev.sources.map(s => [s.id, s.kind, s.name]), [['screen:0:0', 'screen', 'Écran 1'], ['window:42:0', 'window', 'Hades II']], 'fenêtre sans nom ignorée, nom nettoyé');
  assert.ok(ev.sources.every(s => /^data:image\/jpeg;base64,/.test(s.thumb)));
  assert.deepStrictEqual(cap.calls[0].types, ['screen', 'window']);
  // choix d'une fenêtre avec le son
  const r = env.sv.resolveScreenPick(ev.token, 'window:42:0', true);
  assert.deepStrictEqual(r, { ok: true, audio: true });
  assert.strictEqual(answers.length, 1);
  assert.strictEqual(answers[0].video.id, 'window:42:0');
  assert.strictEqual(answers[0].audio, 'loopback');
  assert.ok(env.logs.some(l => /partage d'écran lancé \(une fenêtre, son de l'ordinateur : oui\)/.test(l)));
  assert.strictEqual(env.sv.resolveScreenPick(ev.token, 'screen:0:0', false).ok, false, 'une seule réponse par demande');
});

test('0.31 : la réponse à la page part un court instant après le clic (la vue de Discord revient d\'abord), et une annulation entre-temps la refuse', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 40 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const ses = env.sessions.get('persist:shop-discord');
  const answers = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => answers.push(r));
  await flush();
  let ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  assert.deepStrictEqual(env.sv.resolveScreenPick(ev.token, 'screen:0:0', false), { ok: true, audio: false });
  assert.strictEqual(answers.length, 0, 'pas encore');
  assert.strictEqual(env.sv.resolveScreenPick(ev.token, 'screen:0:0', false).ok, false, 'une seule réponse');
  await new Promise(r => setTimeout(r, 90));
  assert.strictEqual(answers.length, 1);
  assert.strictEqual(answers[0].video.id, 'screen:0:0');
  // fermeture d'Omni pendant l'attente : la page reçoit un refus, jamais un flux
  ses.display({ securityOrigin: 'https://discord.com' }, r => answers.push(r));
  await flush();
  ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  env.sv.resolveScreenPick(ev.token, 'screen:0:0', false);
  env.sv.destroy();
  assert.deepStrictEqual(answers[1], {}, 'refusée');
  await new Promise(r => setTimeout(r, 90));
  assert.strictEqual(answers.length, 2, 'aucune réponse tardive');
});

test('partage d\'écran : sans le son, sur un autre système que Windows, ou annulé', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'linux', screenAnswerDelayMs: 0 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const ses = env.sessions.get('persist:shop-discord');
  const answers = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => answers.push(r));
  await flush();
  let ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  assert.strictEqual(ev.audio, false, 'le son de l\'ordinateur n\'est proposé que sous Windows');
  env.sv.resolveScreenPick(ev.token, 'screen:0:0', true);
  assert.deepStrictEqual(Object.keys(answers[0]), ['video'], 'jamais de son hors Windows');
  // annulation
  ses.display({ securityOrigin: 'https://discord.com' }, r => answers.push(r));
  await flush();
  ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  assert.deepStrictEqual(env.sv.resolveScreenPick(ev.token, '', false), { ok: true, cancelled: true });
  assert.deepStrictEqual(answers[1], {}, 'la page reçoit un refus');
  // identifiant inconnu : refus aussi
  ses.display({ securityOrigin: 'https://discord.com' }, r => answers.push(r));
  await flush();
  ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  assert.strictEqual(env.sv.resolveScreenPick(ev.token, 'window:999:0', false).ok, false);
  assert.deepStrictEqual(answers[2], {});
});

test('partage d\'écran : refusé pour une autre page, interrupteur coupé, ou liste vide ; une nouvelle demande remplace l\'ancienne', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const ses = env.sessions.get('persist:shop-discord');
  const out = [];
  ses.display({ securityOrigin: 'https://evil.example' }, r => out.push(['evil', r]));
  ses.display({ securityOrigin: 'https://discord.com.evil.example' }, r => out.push(['faux', r]));
  assert.deepStrictEqual(out.map(o => o[1]), [{}, {}]);
  assert.ok(!env.events.some(e => e[0] === 'screenpick'), 'aucune liste envoyée pour une page étrangère');
  env.sv.setDiscord({ screen: false });
  ses.display({ securityOrigin: 'https://discord.com' }, r => out.push(['off', r]));
  assert.deepStrictEqual(out[2][1], {}, 'interrupteur coupé');
  env.sv.setDiscord({ screen: true });
  // une demande en attend une autre : la première est refusée
  const first = []; const second = [];
  ses.display({ securityOrigin: 'https://discord.com' }, r => first.push(r));
  await flush();
  ses.display({ securityOrigin: 'https://discord.com' }, r => second.push(r));
  assert.deepStrictEqual(first, [{}], 'ancienne demande refusée');
  await flush();
  // couper l'interrupteur pendant le choix annule la demande en cours
  env.sv.setDiscord({ screen: false });
  assert.deepStrictEqual(second, [{}]);
  // rien à partager
  const empty = fakeEnv({ desktopCapturer: fakeCapturer([]), platform: 'win32' });
  empty.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const got = [];
  empty.sessions.get('persist:shop-discord').display({ securityOrigin: 'https://discord.com' }, r => got.push(r));
  await flush();
  assert.deepStrictEqual(got, [{}]);
});

test('partage d\'écran : sans réponse au bout du délai, la demande est refusée ; les autres boutiques n\'ont rien', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenPickTimeoutMs: 20 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const got = [];
  env.sessions.get('persist:shop-discord').display({ securityOrigin: 'https://discord.com' }, r => got.push(r));
  await new Promise(r => setTimeout(r, 80));
  assert.deepStrictEqual(got, [{}]);
  assert.ok(env.logs.some(l => /pas de choix au bout de 2 minutes/.test(l)));
  assert.ok(env.events.some(e => e[0] === 'screenpick' && e[1].close === true), 'la fenêtre d\'Omni ferme son choix');
  const other = fakeEnv({ desktopCapturer: fakeCapturer() });
  other.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  assert.strictEqual(other.sessions.get('persist:shop-steam').display, undefined, 'pas de partage d\'écran ailleurs');
});

// ---------- 0.30 : diagnostic de la connexion Discord (jamais la valeur, seulement oui / non / inconnu) ----------

test('Discord : le journal dit si la connexion est dans le stockage de la page (oui / non / inconnu), sans valeur', async () => {
  for (const [answer, rx] of [[true, /la connexion est dans le stockage de la page \(oui\)/], [false, /la connexion n'est PAS dans le stockage de la page \(non\)/], [undefined, /la connexion n'a pas pu être vérifiée/], ['secret-abc', /la connexion n'a pas pu être vérifiée/]]) {
    const env = fakeEnv({ flushAfterMs: 100000, saveLoginSettleMs: 1, saveLoginEveryMs: 100000, unloadWaitMs: 100 });
    env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
    const dwc = env.views[0].webContents;
    dwc.executeJavaScript = (code) => { dwc.scripts = (dwc.scripts || []).concat(code); return Promise.resolve(/localStorage/.test(code) ? answer : true); };
    await env.sv.flushAll();
    const line = env.logs.find(l => /Discord : la connexion /.test(l));
    assert.ok(line && rx.test(line) && /avant de fermer la page/.test(line), JSON.stringify(env.logs));
    assert.ok(!/secret-abc/.test(env.logs.join('\n')), 'aucune valeur dans le journal');
  }
});

test('Discord : une page connectée est vérifiée 8 s après le chargement (la connexion doit être dans le stockage) ; sur l\'écran de connexion, pas de vérification', async () => {
  const env = fakeEnv({ pageNoteDelayMs: 5, flushAfterMs: 100000, saveLoginEveryMs: 100000 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  wc.executeJavaScript = (code) => { wc.scripts = (wc.scripts || []).concat(code); return Promise.resolve(/localStorage/.test(code) ? true : undefined); };
  wc.url = 'https://discord.com/channels/@me';
  wc.emit('did-finish-load');
  await new Promise(r => setTimeout(r, 50));
  assert.ok(env.logs.some(l => /page connectée, la connexion est dans le stockage de la page \(oui\)/.test(l)), JSON.stringify(env.logs));
  const env2 = fakeEnv({ pageNoteDelayMs: 5, flushAfterMs: 100000, saveLoginEveryMs: 100000 });
  env2.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc2 = env2.views[0].webContents;
  wc2.url = 'https://discord.com/login';
  wc2.emit('did-finish-load');
  await new Promise(r => setTimeout(r, 50));
  assert.ok(!env2.logs.some(l => /page connectée, la connexion/.test(l)));
});

test('Discord : le contrôle ne renvoie qu\'un booléen (la valeur ne quitte jamais la page) et passe par un cadre vide', () => {
  assert.ok(/getItem\("token"\)/.test(TOKEN_PRESENT_JS) && /iframe/.test(TOKEN_PRESENT_JS));
  assert.ok(/return v!==null&&v!==undefined&&String\(v\)\.length>0;/.test(TOKEN_PRESENT_JS));
  assert.ok(!/return v;/.test(TOKEN_PRESENT_JS) && !/console|fetch|XMLHttp|sendBeacon/.test(TOKEN_PRESENT_JS), 'rien n\'est envoyé ni écrit');
  const vm = require('vm');
  // simulation : un cadre dont le stockage contient (ou non) la connexion
  const run = (value) => {
    const doc = { createElement: () => ({ style: {}, contentWindow: { localStorage: { getItem: () => value } }, parentNode: null }), body: { appendChild: f => { f.parentNode = { removeChild() {} }; } } };
    return vm.runInNewContext(TOKEN_PRESENT_JS, { document: doc });
  };
  assert.strictEqual(run('"abc"'), true);
  assert.strictEqual(run(null), false);
  assert.strictEqual(run(''), false);
  assert.strictEqual(vm.runInNewContext(TOKEN_PRESENT_JS, { document: { createElement() { throw new Error('x'); } } }), null);
});

test('Discord : le journal dit si la page est connectée ou sur l\'écran de connexion 8 s après le chargement (chemin seulement)', async () => {
  assert.strictEqual(discordPageKind('https://discord.com/login?redirect_to=%2Fchannels%2F123'), 'sur l\'écran de connexion (non connectée)');
  assert.strictEqual(discordPageKind('https://discord.com/channels/@me'), 'connectée (channels)');
  assert.strictEqual(discordPageKind('https://discord.com/app'), 'connectée (app)');
  assert.strictEqual(discordPageKind('https://discord.com/'), 'sur la page d\'accueil');
  assert.strictEqual(discordPageKind('pas une adresse'), 'illisible');
  const env = fakeEnv({ pageNoteDelayMs: 5, flushAfterMs: 100000, saveLoginEveryMs: 100000 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  wc.url = 'https://discord.com/channels/@me/123456789012345678';
  wc.emit('did-finish-load');
  await new Promise(r => setTimeout(r, 40));
  const line = env.logs.find(l => /après le chargement, la page est/.test(l));
  assert.ok(line && /connectée \(channels\)/.test(line), JSON.stringify(env.logs));
  assert.ok(!/1234567890/.test(env.logs.join('\n')), 'aucun identifiant dans le journal');
  for (let i = 0; i < 12; i++) { wc.emit('did-finish-load'); await new Promise(r => setTimeout(r, 12)); }
  assert.ok(env.logs.filter(l => /après le chargement, la page est/.test(l)).length <= 6, 'au plus 6 lignes');
});

test('0.31.1 : pendant le choix du partage d\'écran, la vue de Discord reste dans la fenêtre (hors de l\'écran) au lieu d\'être retirée ; après le choix elle revient à sa place et reprend le focus', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0 });
  env.sv.show('discord', '', { x: 10, y: 20, width: 800, height: 600 });
  const v = env.views[0];
  const focus = [];
  v.webContents.focus = () => focus.push('discord');
  const ses = env.sessions.get('persist:shop-discord');
  const answers = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => answers.push(r));
  await flush();
  const removedBefore = env.removed.length;
  assert.deepStrictEqual(env.sv.hide(), { ok: true, parked: true }, 'la fenêtre de choix demande de masquer la vue : elle est « garée »');
  assert.strictEqual(env.removed.length, removedBefore, 'la vue n\'est PAS retirée de la fenêtre (la page ne devient pas « cachée » pour le moteur)');
  assert.ok(v.bounds.x <= -10000 && v.bounds.width >= 300, 'poussée hors de l\'écran : ' + JSON.stringify(v.bounds));
  assert.strictEqual(env.sv.snapshot().id, 'discord', 'toujours la page affichée pour Omni');
  env.sv.setBounds({ x: 10, y: 20, width: 700, height: 500 });
  assert.ok(v.bounds.x <= -10000, 'un changement de taille de la fenêtre ne la ramène pas devant la fenêtre de choix');
  const ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  assert.deepStrictEqual(env.sv.resolveScreenPick(ev.token, 'screen:0:0', false), { ok: true, audio: false });
  env.sv.show('discord', '', { x: 10, y: 20, width: 700, height: 500 });
  assert.deepStrictEqual(v.bounds, { x: 10, y: 20, width: 700, height: 500 }, 'revenue à sa place, à la taille actuelle');
  assert.deepStrictEqual(focus, ['discord'], 'la page reprend le focus');
  assert.strictEqual(answers.length, 1);
  assert.strictEqual(env.added.length, 1, 'jamais ajoutée une seconde fois');
  // hors choix de partage : masquer retire la vue comme avant
  assert.deepStrictEqual(env.sv.hide(), { ok: true });
  assert.strictEqual(env.removed.length, removedBefore + 1);
});

test('0.31.1 : annulation du choix, ou une autre boutique affichée : pas de vue garée, rien ne reste hors de l\'écran', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const ses = env.sessions.get('persist:shop-discord');
  ses.display({ securityOrigin: 'https://discord.com' }, () => {});
  await flush();
  const ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  assert.strictEqual(env.sv.hide().parked, true);
  env.sv.resolveScreenPick(ev.token, '', false);   // annulé
  assert.deepStrictEqual(env.sv.hide(), { ok: true }, 'plus de choix en attente : retirée normalement (même appel qu\'avant)');
  assert.strictEqual(env.removed.length, 1);
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  assert.deepStrictEqual(env.views[0].bounds, { x: 0, y: 0, width: 800, height: 600 }, 'bien remise à sa place');
  // une boutique ordinaire n\'est jamais « garée »
  env.sv.show('steam', '', { x: 0, y: 0, width: 800, height: 600 });
  ses.display({ securityOrigin: 'https://discord.com' }, () => {});
  await flush();
  assert.deepStrictEqual(env.sv.hide(), { ok: true });
});

test('0.31.1 : « gdm call » et la visibilité de la page sont notés ; la visibilité « cachée » saute aux yeux', () => {
  const call = describeDiag('[omni-diag] gdm call {"want":"v1a1","vis":"visible","foc":true}');
  assert.strictEqual(call.kind, 'call');
  assert.ok(/la page demande le flux/.test(call.text) && /page visible, au premier plan/.test(call.text), call.text);
  assert.ok(/page CACHÉE, sans le focus/.test(describeDiag('[omni-diag] gdm ok {"want":"v1a0","v":1,"a":0,"vis":"hidden","foc":false}').text));
  assert.ok(!/page /.test(describeDiag('[omni-diag] gdm ok {"want":"v1a0","v":1,"a":0}').text.replace('la page a reçu', '')), 'ancien format toujours lu');
});

test('0.31.1 : lignes de la console de Discord sur la voix et le partage : seulement ce sujet, sans adresse, identifiant, jeton ni nombre long', () => {
  assert.strictEqual(describePageLog('[GatewaySocket] connecté', 'info'), null, 'hors sujet : ignoré');
  assert.strictEqual(describePageLog('[omni-diag] win {"w":1}'), null, 'les mesures d\'Omni ont leur propre voie');
  assert.strictEqual(describePageLog('Stream auth token abc', 'info'), null, 'un message qui parle de jeton n\'est jamais gardé');
  const a = describePageLog('[RTCConnection(123456789012345678, 876543210987654321)] state RTC_CONNECTED via https://c-par01.discord.media:443/path?x=1 ip 192.168.1.20 id AbCdEfGhIjKlMnOpQrStUv', 'warning');
  assert.ok(/^Discord \(page, avertissement\) : /.test(a), a);
  assert.ok(/RTC_CONNECTED/.test(a) && /c-par01\.discord\.media/.test(a), a);
  assert.ok(!/12345678|192\.168|AbCdEf|\/path|x=1/.test(a), a);
  assert.ok(/x\.x\.x\.x/.test(a));
  assert.ok(describePageLog('voice stream ' + 'x'.repeat(500), 'error').length < 150);
  assert.ok(/erreur/.test(describePageLog('screen share failed', 3)));
  assert.strictEqual(describePageLog('', 'info'), null);
});

test('0.31.1 : la page de Discord écrit dans le journal ce qu\'elle dit de la voix et du partage (sans doublons, 40 lignes au plus) ; les autres pages jamais', () => {
  const env = fakeEnv();
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  wc.emit('console-message', { message: '[RTCConnection(1)] state RTC_CONNECTING', level: 'info' });
  wc.emit('console-message', { message: '[RTCConnection(1)] state RTC_CONNECTING', level: 'info' });
  wc.emit('console-message', {}, 3, 'Stream failed: NotAllowedError');
  wc.emit('console-message', { message: 'rien à voir', level: 'info' });
  const lines = env.logs.filter(l => /^Discord \(page/.test(l));
  assert.strictEqual(lines.length, 2, lines.join(' | '));
  assert.ok(/RTC_CONNECTING/.test(lines[0]) && /erreur/.test(lines[1]) && /NotAllowedError/.test(lines[1]));
  for (let i = 0; i < 60; i++) wc.emit('console-message', { message: 'voice event ' + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26)), level: 'info' });
  assert.ok(env.logs.filter(l => /^Discord \(page/.test(l)).length <= 40, 'plafonné');
  const before = env.logs.length;
  env.views[1].webContents.emit('console-message', { message: 'voice stream rtc', level: 'info' });
  assert.strictEqual(env.logs.length, before, 'la boutique Steam n\'est pas écoutée');
});


// ---------- 0.32 : le son de l'ordinateur dans le partage d'écran ----------

test('0.32 : un échec du son (« retry ») fait relancer le MÊME partage sans le son, avec un geste de l\'utilisateur, sans reposer la question', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  const ses = env.sessions.get('persist:shop-discord');
  const answers = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => answers.push(r));
  await flush();
  const ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  assert.strictEqual(ev.audioDefault, true);
  env.sv.resolveScreenPick(ev.token, 'screen:0:0', true);
  assert.strictEqual(answers[0].audio, 'loopback');
  // la page dit : le son n'a pas démarré, et garde sa demande en attente
  wc.emit('console-message', {}, 1, '[omni-diag] gdm error {"want":"v1a1","st":"B","name":"NotReadableError","msg":"Could not start audio source","retry":1}');
  assert.ok(wc.scripts.some(c => /__omniRetry/.test(c)), 'Omni demande à la page de relancer');
  assert.strictEqual(wc.gestures[wc.gestures.length - 1], true, 'avec un geste de l\'utilisateur (sans quoi la page refuserait)');
  // une seule relance par partage
  const n = wc.scripts.length;
  wc.emit('console-message', {}, 1, '[omni-diag] gdm error {"want":"v1a1","st":"B","name":"NotReadableError","msg":"x","retry":1}');
  assert.strictEqual(wc.scripts.length, n);
  // la page redemande, cette fois sans le son : réponse immédiate, même écran, aucun nouveau choix
  const before = env.events.filter(e => e[0] === 'screenpick').length;
  const again = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: false }, r => again.push(r));
  await flush();
  assert.strictEqual(again.length, 1);
  assert.strictEqual(again[0].video.id, 'screen:0:0');
  assert.ok(!('audio' in again[0]), 'sans le son');
  const evs = env.events.filter(e => e[0] === 'screenpick');
  assert.strictEqual(evs.length, before + 1, 'seulement l\'avis à l\'utilisateur, pas de nouvelle fenêtre de choix');
  assert.ok(evs[evs.length - 1][1].notice && !evs[evs.length - 1][1].sources, 'avis : le son n\'a pas pu être partagé');
  assert.ok(env.logs.some(l => /relancé SANS le son/.test(l)));
  // la case est décochée la fois suivante
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, () => {});
  await flush();
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick').pop()[1].audioDefault, false);
});

test('0.32 : pas de relance sans partage avec le son, après un partage réussi, ou trop tard ; une nouvelle demande sans le son passe par le choix normal', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0, screenRetryWindowMs: 30 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  const ses = env.sessions.get('persist:shop-discord');
  // erreur sans partage préalable : rien à relancer
  wc.emit('console-message', {}, 1, '[omni-diag] gdm error {"want":"v1a1","st":"B","name":"NotReadableError","msg":"x","retry":1}');
  assert.ok(!wc.scripts || !wc.scripts.some(c => /__omniRetry/.test(c)));
  // erreur de la page SANS demande de relance (annulation, refus…) : rien non plus
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, () => {});
  await flush();
  let ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  env.sv.resolveScreenPick(ev.token, 'screen:0:0', true);
  wc.emit('console-message', {}, 1, '[omni-diag] gdm error {"want":"v1a1","st":"B","name":"AbortError","msg":"x","retry":0}');
  assert.ok(!wc.scripts || !wc.scripts.some(c => /__omniRetry/.test(c)));
  // partage réussi : plus de relance possible ensuite
  wc.emit('console-message', {}, 1, '[omni-diag] gdm ok {"want":"v1a1","st":"B","v":1,"a":1,"w":1,"h":1,"fps":1,"surface":"monitor"}');
  wc.emit('console-message', {}, 1, '[omni-diag] gdm error {"want":"v1a1","st":"B","name":"NotReadableError","msg":"x","retry":1}');
  assert.ok(!wc.scripts || !wc.scripts.some(c => /__omniRetry/.test(c)));
  // une demande sans le son qui n'a rien à voir avec un échec : le choix est reposé normalement
  const before = env.events.filter(e => e[0] === 'screenpick' && e[1].sources).length;
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: false }, () => {});
  await flush();
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick' && e[1].sources).length, before + 1);
  // relance demandée mais la page redemande trop tard : le choix est reposé
  ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  env.sv.resolveScreenPick(ev.token, 'screen:0:0', false);
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, () => {});
  await flush();
  ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  env.sv.resolveScreenPick(ev.token, 'screen:0:0', true);
  wc.emit('console-message', {}, 1, '[omni-diag] gdm error {"want":"v1a1","st":"B","name":"NotReadableError","msg":"x","retry":1}');
  await new Promise(r => setTimeout(r, 60));
  const n = env.events.filter(e => e[0] === 'screenpick' && e[1].sources).length;
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: false }, () => {});
  await flush();
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick' && e[1].sources).length, n + 1, 'trop tard : nouveau choix');
});

test('0.32 : si Electron refuse la réponse avec le son, la page reçoit quand même l\'image (sinon elle attendrait sans fin)', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const ses = env.sessions.get('persist:shop-discord');
  const seen = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => { seen.push(r); if (r.audio) throw new TypeError('audio non pris en charge'); });
  await flush();
  const ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  env.sv.resolveScreenPick(ev.token, 'screen:0:0', true);
  assert.strictEqual(seen.length, 2, 'deux essais : avec le son, puis sans');
  assert.strictEqual(seen[1].video.id, 'screen:0:0');
  assert.ok(!('audio' in seen[1]));
  assert.ok(env.logs.some(l => /partage d'écran impossible \(audio non pris en charge\) : nouvel essai sans le son/.test(l)));
  assert.ok(env.events.some(e => e[0] === 'screenpick' && e[1].notice));
  // si même l'image est refusée : la page reçoit un refus
  const seen2 = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => { seen2.push(r); if (seen2.length < 3) throw new Error('refus'); });
  await flush();
  const ev2 = env.events.filter(e => e[0] === 'screenpick' && e[1].sources).pop()[1];
  env.sv.resolveScreenPick(ev2.token, 'screen:0:0', true);
  assert.strictEqual(seen2.length, 3);
  assert.deepStrictEqual(seen2[2], {}, 'refus propre');
});

test('0.32 : les lignes de mesure disent quelle méthode a été essayée et quelles options du son la page demande', () => {
  const call = describeDiag('[omni-diag] gdm call {"want":"v1ao","vis":"visible","foc":true,"ak":"restrictOwnAudio:oui,echoCancellation:non","strip":1}');
  assert.ok(/options du son : restrictOwnAudio:oui,echoCancellation:non/.test(call.text) && /retire les options « sans écho »/.test(call.text), call.text);
  assert.ok(!/retire les options/.test(describeDiag('[omni-diag] gdm call {"want":"v1a0","ak":"","strip":0}').text));
  const evil = describeDiag('[omni-diag] gdm call {"want":"v1ao","ak":"<b>x</b>;DROP","strip":0}');
  assert.ok(!/[<>;]/.test(evil.text), evil.text);
  assert.ok(/essai sans les options « sans écho »/.test(describeDiag('[omni-diag] gdm ok {"want":"v1ao","st":"B","v":1,"a":1,"w":1,"h":1,"fps":1,"surface":"monitor"}').text));
  assert.ok(/essai SANS le son/.test(describeDiag('[omni-diag] gdm ok {"want":"v1ao","st":"C","v":1,"a":0,"w":1,"h":1,"fps":1,"surface":"monitor"}').text));
  const err = describeDiag('[omni-diag] gdm error {"want":"v1ao","st":"B","name":"NotReadableError","msg":"x","retry":1}');
  assert.strictEqual(err.retry, true);
  assert.strictEqual(describeDiag('[omni-diag] gdm error {"want":"v1ao","name":"AbortError","msg":"x","retry":0}').retry, false);
});

test('0.32 : la page de Discord — les options « sans écho » sont retirées, un échec du son laisse Omni relancer sans le son, une annulation n\'est jamais relancée', async () => {
  const vm = require('vm'), fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'discord-preload.js'), 'utf8');
  let func = null;
  vm.runInNewContext(src, { require: n => { if (n === 'electron') return { contextBridge: { executeInMainWorld: o => { func = o.func; } } }; throw new Error('module inattendu ' + n); }, console });
  const logs = [];
  const calls = [];
  let mode = 'ok';
  const timers = [];
  const fakeTrack = { getSettings: () => ({ width: 1280, height: 720, frameRate: 30, displaySurface: 'monitor' }), addEventListener() {}, readyState: 'live', muted: false };
  const stream = (audio) => ({ getVideoTracks: () => [fakeTrack], getAudioTracks: () => (audio ? [fakeTrack] : []), getTracks: () => [fakeTrack] });
  const w = {
    location: { hostname: 'discord.com' }, outerWidth: 1280, outerHeight: 800, innerWidth: 900, innerHeight: 700,
    console: { info: m => logs.push(m) }, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: i => { if (timers[i - 1]) timers[i - 1].fn = null; },
    document: { visibilityState: 'visible', hasFocus: () => true },
    navigator: { mediaDevices: { getDisplayMedia(c) {
      calls.push(JSON.parse(JSON.stringify(c)));
      if (mode === 'ok') return Promise.resolve(stream(!!c.audio));
      if (mode === 'abort') return Promise.reject(Object.assign(new Error('Permission denied'), { name: 'AbortError' }));
      if (mode === 'audiofail') return c.audio ? Promise.reject(Object.assign(new Error('Could not start audio source'), { name: 'NotReadableError' })) : Promise.resolve(stream(false));
      return Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    } } },
    Promise, Object, JSON, String, Math, Date, Number, Array, Error
  };
  w.window = w;
  vm.runInNewContext('(' + func.toString() + ')()', w);
  const md = w.navigator.mediaDevices;
  // 1. options « sans écho » retirées, les autres gardées
  await md.getDisplayMedia({ video: { frameRate: 30 }, audio: { echoCancellation: false, restrictOwnAudio: true, suppressLocalAudioPlayback: true } });
  assert.deepStrictEqual(calls[0].audio, { echoCancellation: false });
  assert.deepStrictEqual(calls[0].video, { frameRate: 30 });
  // 2. seules les options « sans écho » : « audio: true » simple
  await md.getDisplayMedia({ video: true, audio: { suppressLocalAudioPlayback: true } });
  assert.strictEqual(calls[1].audio, true);
  // 3. sans option à retirer, ou sans son : la demande part telle quelle
  await md.getDisplayMedia({ video: true, audio: true });
  assert.strictEqual(calls[2].audio, true);
  await md.getDisplayMedia({ video: true, audio: false });
  assert.strictEqual(calls[3].audio, false);
  const callLog = logs.filter(l => /gdm call/.test(l)).map(l => JSON.parse(l.replace('[omni-diag] gdm call ', '')));
  assert.strictEqual(callLog[0].strip, 1);
  assert.strictEqual(callLog[0].ak, 'echoCancellation:non,restrictOwnAudio:oui,suppressLocalAudioPlayback:oui');
  assert.strictEqual(callLog[2].strip, 0);
  // 4. le son ne démarre pas : la promesse de la page reste en attente jusqu'à la relance faite par Omni
  mode = 'audiofail';
  let settled = '';
  const pending = md.getDisplayMedia({ video: true, audio: { restrictOwnAudio: true } }).then(s => { settled = 'ok:' + s.getAudioTracks().length; }, e => { settled = 'err:' + e.name; });
  await new Promise(r => setImmediate(r));
  assert.strictEqual(settled, '', 'en attente');
  const errLine = logs.filter(l => /gdm error/.test(l)).pop();
  assert.ok(/"retry":1/.test(errLine) && /"st":"B"/.test(errLine), errLine);
  assert.strictEqual(typeof w.__omniRetry, 'function', 'Omni peut relancer');
  w.__omniRetry();
  await pending;
  assert.strictEqual(settled, 'ok:0', 'le partage démarre, sans le son');
  assert.deepStrictEqual(calls[calls.length - 1].audio, false);
  assert.ok(logs.some(l => /gdm ok/.test(l) && /"st":"C"/.test(l)));
  assert.strictEqual(w.__omniRetry, undefined, 'une seule relance');
  // 5. personne ne relance : au bout de 2,5 s la page reçoit l'erreur d'origine
  settled = '';
  const pending2 = md.getDisplayMedia({ video: true, audio: true }).then(() => { settled = 'ok'; }, e => { settled = 'err:' + e.name; });
  await new Promise(r => setImmediate(r));
  const t = timers.filter(x => x.fn && x.ms === 2500).pop();
  assert.ok(t, 'minuterie de 2,5 s');
  t.fn();
  await pending2;
  assert.strictEqual(settled, 'err:NotReadableError');
  assert.strictEqual(w.__omniRetry, undefined);
  // 6. une annulation (ou tout autre refus) n'est JAMAIS relancée
  mode = 'abort';
  const n = calls.length;
  await assert.rejects(md.getDisplayMedia({ video: true, audio: true }), e => e.name === 'AbortError');
  assert.strictEqual(calls.length, n + 1, 'un seul appel');
  assert.strictEqual(w.__omniRetry, undefined);
});

test('0.33 : où le son se perd-il — niveau du son reçu, piste branchée par la page, octets envoyés (nombres seulement, la page n\'en souffre pas)', async () => {
  const vm = require('vm'), fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'discord-preload.js'), 'utf8');
  let func = null;
  vm.runInNewContext(src, { require: n => { if (n === 'electron') return { contextBridge: { executeInMainWorld: o => { func = o.func; } } }; throw new Error('module inattendu ' + n); }, console });
  const logs = [];
  const timers = [];
  const vtrack = { id: 'v1', kind: 'video', getSettings: () => ({ width: 1920, height: 1080, frameRate: 60, displaySurface: 'monitor' }), addEventListener() {}, readyState: 'live', muted: false };
  const atrack = { id: 'a1', kind: 'audio', label: 'System Audio', enabled: true, getSettings: () => ({}), addEventListener() {}, readyState: 'live', muted: false };
  const other = { id: 'm1', kind: 'audio', label: 'micro' };
  const stream = { getVideoTracks: () => [vtrack], getAudioTracks: () => [atrack], getTracks: () => [vtrack, atrack] };
  const stats = new Map([['x', { type: 'outbound-rtp', bytesSent: 48213, packetsSent: 301 }], ['y', { type: 'candidate-pair' }]]);
  class FakePC {
    addTrack(t) { this.added = (this.added || []).concat([t.id]); return { getStats: () => Promise.resolve(stats) }; }
    addTransceiver(t) { return { sender: { getStats: () => Promise.resolve(stats) } }; }
  }
  class FakeSender { replaceTrack(t) { return Promise.resolve('remplacée:' + t.id); } getStats() { return Promise.resolve(stats); } }
  let ctxClosed = 0;
  class FakeAC {
    constructor() { this.state = 'running'; }
    createAnalyser() { return { fftSize: 0, getFloatTimeDomainData(b) { for (let i = 0; i < b.length; i++) b[i] = i === 3 ? -0.25 : 0; } }; }
    createMediaStreamSource() { return { connect() {} }; }
    close() { ctxClosed++; }
  }
  const w = {
    location: { hostname: 'discord.com' }, outerWidth: 1280, outerHeight: 800, innerWidth: 900, innerHeight: 700,
    console: { info: m => logs.push(m) },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {},
    setInterval: (fn, ms) => { timers.push({ fn, ms, iv: true }); return timers.length; }, clearInterval: i => { if (timers[i - 1]) timers[i - 1].fn = null; },
    document: { visibilityState: 'visible', hasFocus: () => true },
    navigator: { mediaDevices: { getDisplayMedia: () => Promise.resolve(stream) } },
    AudioContext: FakeAC, MediaStream: function (tr) { this.tracks = tr; }, Float32Array,
    RTCPeerConnection: FakePC, RTCRtpSender: FakeSender,
    Promise, Object, JSON, String, Math, Date, Number, Array, Error
  };
  w.window = w;
  vm.runInNewContext('(' + func.toString() + ')()', w);
  const pc0 = new w.RTCPeerConnection();
  assert.strictEqual(pc0.addTrack.__omni, undefined, 'rien n\'est modifié tant qu\'aucun partage avec le son n\'a commencé');
  await w.navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  const ok = JSON.parse(logs.find(l => /gdm ok/.test(l)).replace('[omni-diag] gdm ok ', ''));
  assert.strictEqual(ok.a, 1); assert.strictEqual(ok.al, 'System Audio'); assert.strictEqual(ok.am, 0); assert.strictEqual(ok.ae, 1);
  // la page de Discord branche d'autres pistes : rien de noté ; la piste partagée : notée, et ses octets sont lus 6 s plus tard
  const pc = new w.RTCPeerConnection();
  const s1 = pc.addTrack(other);
  assert.ok(s1 && typeof s1.getStats === 'function', 'le résultat de la page est rendu tel quel');
  assert.ok(!logs.some(l => /gdm send/.test(l)), 'une autre piste n\'est pas notée');
  const s2 = pc.addTrack(atrack);
  assert.ok(s2 && typeof s2.getStats === 'function');
  assert.deepStrictEqual(pc.added, ['m1', 'a1'], 'la page a bien reçu ses appels');
  assert.ok(logs.some(l => /gdm send \{"ev":"addTrack","sender":1\}/.test(l)));
  const t6 = timers.filter(x => x.fn && x.ms === 6000).pop();
  assert.ok(t6, 'lecture des octets envoyés après 6 s');
  t6.fn();
  await new Promise(r => setImmediate(r));
  const sent = JSON.parse(logs.filter(l => /gdm send/.test(l)).pop().replace('[omni-diag] gdm send ', ''));
  assert.deepStrictEqual(sent, { after: 6, bytes: 48213, packets: 301 });
  // remplacement de piste et émetteur de transceiver
  const sn = new w.RTCRtpSender();
  assert.strictEqual(await sn.replaceTrack(atrack), 'remplacée:a1');
  assert.ok(logs.some(l => /gdm send \{"ev":"replaceTrack","sender":1\}/.test(l)));
  pc.addTransceiver(atrack);
  assert.ok(logs.some(l => /gdm send \{"ev":"addTransceiver","sender":1\}/.test(l)));
  // niveau du son : une écoute locale pendant 2,5 s, une crête de 250 sur 1000, puis la fermeture du contexte
  const probe = timers.filter(x => x.fn && x.ms === 800).pop();
  assert.ok(probe, 'première mesure à 0,8 s');
  probe.fn();
  const iv = timers.filter(x => x.iv && x.fn).pop();
  iv.fn(); iv.fn();
  const stop = timers.filter(x => x.fn && x.ms === 2500).pop();
  stop.fn();
  const lvl = JSON.parse(logs.filter(l => /gdm level/.test(l)).pop().replace('[omni-diag] gdm level ', ''));
  assert.strictEqual(lvl.t, 2); assert.strictEqual(lvl.peak, 250); assert.strictEqual(lvl.n, 2); assert.strictEqual(lvl.live, 'live');
  assert.strictEqual(ctxClosed, 1);
  assert.ok(timers.some(x => x.ms === 10000), 'seconde mesure vers 10 s');
  // le texte du journal
  const t1 = describeDiag('[omni-diag] gdm level ' + JSON.stringify(lvl));
  assert.ok(/crête 250 sur 1000/.test(t1.text) && !/SILENCE/.test(t1.text), t1.text);
  assert.ok(/SILENCE/.test(describeDiag('[omni-diag] gdm level {"t":10,"peak":0,"avg":0,"n":25,"ctx":"running","live":"live"}').text));
  assert.ok(/vers 10 s/.test(describeDiag('[omni-diag] gdm level {"t":10,"peak":5,"avg":1,"n":25,"ctx":"running","live":"live"}').text));
  assert.ok(/impossible/.test(describeDiag('[omni-diag] gdm level {"t":2,"err":"NotAllowedError"}').text));
  assert.ok(/branché la piste son/.test(describeDiag('[omni-diag] gdm send {"ev":"addTrack","sender":1}').text));
  assert.ok(/48213 octets, 301 paquets/.test(describeDiag('[omni-diag] gdm send {"after":6,"bytes":48213,"packets":301}').text));
  assert.ok(/RIEN n'est envoyé/.test(describeDiag('[omni-diag] gdm send {"after":6,"bytes":0,"packets":0}').text));
  assert.ok(/piste son « System Audio »/.test(describeDiag('[omni-diag] gdm ok ' + JSON.stringify(ok)).text));
  assert.ok(/muette/.test(describeDiag('[omni-diag] gdm state {"after":4,"v":"live","muted":false,"a":"live","am":1}').text));
});

test('0.33.1 : si le son de l\'ordinateur ne démarre pas, la page note les sorties son vues (sortie par défaut en premier) ; une annulation ne note rien', async () => {
  const vm = require('vm'), fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'discord-preload.js'), 'utf8');
  let func = null;
  vm.runInNewContext(src, { require: n => { if (n === 'electron') return { contextBridge: { executeInMainWorld: o => { func = o.func; } } }; throw new Error('module inattendu ' + n); }, console });
  const logs = [];
  let mode = 'notreadable';
  const devs = [
    { kind: 'audioinput', deviceId: 'default', label: 'Micro (Realtek)' },
    { kind: 'audiooutput', deviceId: 'abc123', label: 'Casque USB (Logitech G435) é?' },
    { kind: 'audiooutput', deviceId: 'default', label: 'Par défaut - Haut-parleurs (Realtek(R) Audio)' },
    { kind: 'audiooutput', deviceId: 'communications', label: 'Communications - Casque' },
    { kind: 'videoinput', deviceId: 'cam', label: 'Camera' }
  ];
  const w = {
    location: { hostname: 'discord.com' }, outerWidth: 1280, outerHeight: 800, innerWidth: 900, innerHeight: 700,
    console: { info: m => logs.push(m) },
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
    document: { visibilityState: 'visible', hasFocus: () => true },
    navigator: { mediaDevices: {
      getDisplayMedia: () => {
        const e = new Error(mode === 'abort' ? 'Invalid capture constraints' : 'Could not start audio source');
        e.name = mode === 'abort' ? 'AbortError' : 'NotReadableError';
        return Promise.reject(e);
      },
      enumerateDevices: () => Promise.resolve(devs)
    } },
    MediaStream: function () {}, Float32Array,
    Promise, Object, JSON, String, Math, Date, Number, Array, Error
  };
  w.window = w;
  vm.runInNewContext('(' + func.toString() + ')()', w);
  const md = w.navigator.mediaDevices;
  // la page reçoit toujours son erreur d'origine (ici sans relance : personne n'appelle __omniRetry, 2,5 s plus tard — minuterie simulée absente)
  md.getDisplayMedia({ video: true, audio: { echoCancellation: false } }).catch(() => {});
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  const line = logs.find(l => /gdm devices/.test(l));
  assert.ok(line, 'sorties son notées après l\'échec du son');
  const o = JSON.parse(line.replace('[omni-diag] gdm devices ', ''));
  assert.strictEqual(o.n, 3); assert.strictEqual(o.i, 1);
  assert.strictEqual(o.out[0].d, 'd', 'la sortie par défaut vient en premier');
  assert.ok(o.out.every(x => /^[A-Za-z0-9 ._()-]*$/.test(x.l)), 'noms nettoyés : lettres, chiffres, espaces');
  assert.ok(!/abc123|cam/.test(line), 'aucun identifiant d\'appareil n\'est écrit');
  const t = describeDiag(line);
  assert.ok(t && t.kind === 'devices' && /PAR DÉFAUT/.test(t.text) && /3/.test(t.text) && /communications/.test(t.text), t && t.text);
  assert.ok(!/gdm devices/.test(t.text));
  // une annulation de l'utilisateur ou un partage sans le son : rien n'est noté
  logs.length = 0; mode = 'abort';
  await md.getDisplayMedia({ video: true, audio: true }).catch(() => {});
  await new Promise(r => setImmediate(r));
  assert.ok(!logs.some(l => /gdm devices/.test(l)), 'une annulation ne note pas les appareils');
  mode = 'notreadable';
  await md.getDisplayMedia({ video: true, audio: false }).catch(() => {});
  await new Promise(r => setImmediate(r));
  assert.ok(!logs.some(l => /gdm devices/.test(l)), 'sans le son : pas de mesure');
  // texte du journal : liste vide ou entrée inconnue
  assert.ok(/cachés/.test(describeDiag('[omni-diag] gdm devices {"n":0,"i":0,"out":[]}').text));
  assert.strictEqual(describeDiag('[omni-diag] gdm devices nonsense'), null);
});

// ---------- 0.34 : deux méthodes pour capter le son de l'ordinateur (surround 7.1 : « Could not start audio source ») ----------

const ERR_AUDIO = '[omni-diag] gdm error {"want":"v1a1","st":"B","name":"NotReadableError","msg":"Could not start audio source","retry":1}';
async function startShare(env, ses) {
  const answers = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => answers.push(r));
  await flush();
  const ev = env.events.filter(e => e[0] === 'screenpick').pop()[1];
  env.sv.resolveScreenPick(ev.token, 'screen:0:0', true);
  return answers;
}

test('0.34 : Windows 11 — d\'abord le son par application (sans celui d\'Omni), puis toute la sortie son, puis sans le son', async () => {
  const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0, winBuild: 22631 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  const ses = env.sessions.get('persist:shop-discord');
  const answers = await startShare(env, ses);
  assert.strictEqual(answers[0].audio, 'loopbackWithoutChrome', 'première méthode : par application');
  assert.ok(env.logs.some(l => /partage d'écran lancé \(un écran, son de l'ordinateur : oui\) ; méthode « son des applications sans celui d'Omni », Windows build 22631/.test(l)), env.logs.slice(-3).join(' | '));
  // 1er échec : la page doit redemander AVEC le son (pas sans), et la case « son » n'est pas encore décochée
  wc.emit('console-message', {}, 1, ERR_AUDIO);
  const js = wc.scripts.filter(c => /__omniRetry/.test(c));
  assert.strictEqual(js.length, 1);
  assert.ok(/__omniRetry\(true\)/.test(js[0]), 'relance AVEC le son');
  assert.strictEqual(wc.gestures[wc.gestures.length - 1], true, 'avec un geste de l\'utilisateur');
  assert.ok(env.logs.some(l => /la méthode « son des applications sans celui d'Omni » n'a pas démarré : nouvel essai du son avec la méthode « toute la sortie son »/.test(l)));
  assert.ok(!env.logs.some(l => /case « son » sera décochée/.test(l)), 'pas encore d\'échec définitif');
  // la page redemande avec le son : réponse tout de suite, même écran, méthode suivante, pas de nouveau choix
  const picks = env.events.filter(e => e[0] === 'screenpick').length;
  const second = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => second.push(r));
  await flush();
  assert.strictEqual(second.length, 1);
  assert.strictEqual(second[0].video.id, 'screen:0:0');
  assert.strictEqual(second[0].audio, 'loopback', 'deuxième méthode : toute la sortie son');
  assert.strictEqual(env.events.filter(e => e[0] === 'screenpick').length, picks, 'aucune nouvelle fenêtre de choix');
  assert.ok(env.logs.some(l => /partage d'écran relancé avec le son \(méthode « toute la sortie son »\)/.test(l)));
  // 2e échec : plus de méthode ; relance SANS le son, la case est décochée
  wc.emit('console-message', {}, 1, '[omni-diag] gdm error {"want":"v1a1","st":"R","name":"NotReadableError","msg":"Could not start audio source","retry":1}');
  const js2 = wc.scripts.filter(c => /__omniRetry/.test(c));
  assert.strictEqual(js2.length, 2);
  assert.ok(!/__omniRetry\(true\)/.test(js2[1]), 'cette fois sans le son');
  assert.ok(env.logs.some(l => /case « son » sera décochée/.test(l)));
  const third = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: false }, r => third.push(r));
  await flush();
  assert.ok(!('audio' in third[0]) && third[0].video.id === 'screen:0:0');
  const notice = env.events.filter(e => e[0] === 'screenpick').pop()[1].notice;
  assert.ok(/surround \(7\.1\)/.test(notice) && /stéréo/.test(notice), notice);
});

test('0.34 : le son passe avec la première méthode (ou avec la deuxième) : c\'est écrit dans le journal, plus de relance ensuite', async () => {
  let env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0, winBuild: 26100 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  let wc = env.views[0].webContents;
  let ses = env.sessions.get('persist:shop-discord');
  let answers = await startShare(env, ses);
  assert.strictEqual(answers[0].audio, 'loopbackWithoutChrome');
  wc.emit('console-message', {}, 1, '[omni-diag] gdm ok {"want":"v1a1","st":"B","v":1,"a":1,"w":1280,"h":720,"fps":30,"surface":"monitor"}');
  assert.ok(env.logs.some(l => /le son de l'ordinateur est partagé \(méthode « son des applications sans celui d'Omni »\)/.test(l)));
  wc.emit('console-message', {}, 1, ERR_AUDIO);
  assert.ok(!(wc.scripts || []).some(c => /__omniRetry/.test(c)), 'plus de relance après un partage réussi');

  env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0, winBuild: 22000 });
  env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  wc = env.views[0].webContents;
  ses = env.sessions.get('persist:shop-discord');
  await startShare(env, ses);
  wc.emit('console-message', {}, 1, ERR_AUDIO);
  const second = [];
  ses.display({ securityOrigin: 'https://discord.com', audioRequested: true }, r => second.push(r));
  await flush();
  assert.strictEqual(second[0].audio, 'loopback');
  wc.emit('console-message', {}, 1, '[omni-diag] gdm ok {"want":"v1a1","st":"R","v":1,"a":1,"w":1280,"h":720,"fps":30,"surface":"monitor"}');
  assert.ok(env.logs.some(l => /le son de l'ordinateur est partagé \(méthode « toute la sortie son »\)/.test(l)));
  assert.ok(!env.logs.some(l => /case « son » sera décochée/.test(l)), 'réussi : la case reste cochée');
  assert.ok(/nouvel essai avec le son \(autre méthode\)/.test(describeDiag('[omni-diag] gdm ok {"want":"v1a1","st":"R","v":1,"a":1,"w":1,"h":1,"fps":1,"surface":"monitor"}').text));
});

test('0.34 : Windows 10 ancien ou version inconnue : une seule méthode (toute la sortie son) ; Linux : jamais de son', async () => {
  for (const build of [19045, 0, undefined]) {
    const env = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'win32', screenAnswerDelayMs: 0, winBuild: build });
    env.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
    const wc = env.views[0].webContents;
    const ses = env.sessions.get('persist:shop-discord');
    const answers = await startShare(env, ses);
    assert.strictEqual(answers[0].audio, 'loopback', 'build ' + build);
    wc.emit('console-message', {}, 1, ERR_AUDIO);
    const js = wc.scripts.filter(c => /__omniRetry/.test(c));
    assert.strictEqual(js.length, 1);
    assert.ok(!/__omniRetry\(true\)/.test(js[0]), 'pas d\'autre méthode : on passe directement au partage sans le son');
  }
  const lin = fakeEnv({ desktopCapturer: fakeCapturer(), platform: 'linux', screenAnswerDelayMs: 0, winBuild: 22631 });
  lin.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const answers = await startShare(lin, lin.sessions.get('persist:shop-discord'));
  assert.ok(!('audio' in answers[0]));
});

test('0.34 : le script de la page relance AVEC le son quand Omni le demande (__omniRetry(true)), sans le son sinon', () => {
  const fs = require('fs'), path = require('path');
  const pre = fs.readFileSync(path.join(__dirname, '..', 'src', 'discord-preload.js'), 'utf8');
  assert.ok(/function \(withSound\)/.test(pre) && /if \(withSound === true\) go\(cFirst, 'R'\); else go\(noAudio\(c\), 'C'\);/.test(pre));
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(/winBuild: process\.platform === 'win32'/.test(main) && /split\('\.'\)\[2\]/.test(main));
});

// ----- 1.0 (audit P2) : une boutique masquée depuis plus de 10 minutes est fermée, la mémoire est rendue -----
test('P2 : une boutique masquée depuis 10 minutes est fermée (connexion écrite avant), l\'affichée et Discord/Element ne le sont jamais', async () => {
  let t = 1000000;
  const env = fakeEnv({ now: () => t, sweepEveryMs: 3600000 });
  const R = { x: 0, y: 0, width: 100, height: 100 };
  env.sv.show('steam', '', R);
  env.sv.show('epic', '', R);          // Steam passe à l'arrière
  env.sv.show('discord', '', R);       // Epic passe à l'arrière
  env.sv.show('element', '', R);       // Discord passe à l'arrière
  env.sv.show('gog', '', R);           // Element passe à l'arrière ; GOG est à l'écran
  const [steam, epic, discord, element, gog] = env.views;
  assert.deepStrictEqual(await env.sv.sweepIdle(), [], 'rien n\'est fermé tout de suite');
  t += 9 * 60 * 1000;
  assert.deepStrictEqual(await env.sv.sweepIdle(), [], 'ni après 9 minutes');
  t += 2 * 60 * 1000;                  // 11 minutes
  const closed = await env.sv.sweepIdle();
  assert.deepStrictEqual(closed.sort(), ['epic', 'steam'], 'Steam et Epic fermées ; Discord et Element gardées ; GOG est affichée');
  assert.strictEqual(steam.webContents.closed, true);
  assert.strictEqual(epic.webContents.closed, true);
  assert.strictEqual(discord.webContents.closed, false, 'Discord reste ouverte (appels, notifications)');
  assert.strictEqual(element.webContents.closed, false, 'Element reste ouverte');
  assert.strictEqual(gog.webContents.closed, false, 'la boutique à l\'écran n\'est jamais fermée');
  assert.ok(env.sessions.get('persist:shop-steam').cookiesFlushed >= 1, 'la connexion de Steam est écrite sur le disque avant la fermeture');
  assert.ok(env.logs.some(l => /Boutique steam : fermée après 11 min/.test(l)));
  assert.ok(!env.sv._views.has('steam') && !env.sv._views.has('epic') && env.sv._views.has('discord'));
  env.sv.destroy();
});

test('P2 : une boutique fermée se rouvre à neuf quand on y revient ; une page qui joue du son n\'est pas fermée', async () => {
  let t = 5000000;
  const env = fakeEnv({ now: () => t, sweepEveryMs: 3600000 });
  const R = { x: 0, y: 0, width: 100, height: 100 };
  env.sv.show('steam', '', R);
  env.sv.show('epic', '', R);
  env.views[0].webContents.isCurrentlyAudible = () => true;     // Steam joue une vidéo
  t += 30 * 60 * 1000;
  assert.deepStrictEqual(await env.sv.sweepIdle(), [], 'une page qui joue du son reste ouverte');
  env.views[0].webContents.isCurrentlyAudible = () => false;
  assert.deepStrictEqual(await env.sv.sweepIdle(), ['steam'], 'dès qu\'elle se tait, elle est fermée');
  const before = env.views.length;
  const r = env.sv.show('steam', '', R);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(env.views.length, before + 1, 'une vue neuve est créée au retour');
  assert.strictEqual(env.views[before].webContents.loads.length, 1, 'elle charge l\'accueil de la boutique');
  assert.strictEqual(env.views[before].opts.webPreferences.partition, 'persist:shop-steam', 'même session : la connexion est retrouvée');
  assert.deepStrictEqual(await env.sv.sweepIdle(), [], 'la boutique affichée n\'est pas fermée');
  env.sv.destroy();
});

test('P2 : le minuteur ne retient pas le programme et s\'arrête avec destroy()', () => {
  const env = fakeEnv({ sweepEveryMs: 20 });
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  env.sv.destroy();
  assert.strictEqual(env.sv._views.size, 0);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'shop-view.js'), 'utf8');
  assert.match(src, /sweeper\.unref\(\)/);
  assert.match(src, /if \(sweeper\) \{ clearInterval\(sweeper\); sweeper = null; \}/);
});

test('1.1.1 pop-up de paiement : un vrai window.open (disposition « new-window ») s\'ouvre dans une petite fenêtre https sans accès à l\'application, les liens ordinaires restent dans la même vue, Discord garde l\'ancien comportement', () => {
  const env = fakeEnv();
  env.sv.show('steam', '', { x: 0, y: 0, width: 10, height: 10 });
  const wc = env.views[0].webContents;
  const before = wc.loads.length;
  // lien « nouvel onglet » : même vue, comme avant
  assert.deepStrictEqual(wc.openHandler({ url: 'https://store.steampowered.com/x', disposition: 'foreground-tab' }), { action: 'deny' });
  assert.strictEqual(wc.loads.length, before + 1);
  // vrai pop-up : fenêtre autorisée, réglages sûrs
  const r = wc.openHandler({ url: 'https://checkout.steampowered.com/checkout/approvetxn/1', disposition: 'new-window' });
  assert.strictEqual(r.action, 'allow');
  assert.strictEqual(wc.loads.length, before + 1, 'la boutique n\'est pas remplacée par la page de paiement');
  const wp = r.overrideBrowserWindowOptions.webPreferences;
  assert.deepStrictEqual([wp.nodeIntegration, wp.contextIsolation, wp.sandbox], [false, true, true]);
  // pas d'http, pas de file:
  for (const bad of ['http://x.example/', 'file:///C:/x', 'javascript:1']) assert.deepStrictEqual(wc.openHandler({ url: bad, disposition: 'new-window' }), { action: 'deny' }, bad);
  // la fenêtre créée : https seulement, ses propres pop-ups restent dans la même fenêtre, fermée avec la boutique
  const child = { webContents: { h: {}, loads: [], on(ev, fn) { this.h[ev] = fn; }, setWindowOpenHandler(fn) { this.open = fn; }, loadURL(u) { this.loads.push(u); return Promise.resolve(); } }, h: {}, closed: false, on(ev, fn) { this.h[ev] = fn; }, close() { this.closed = true; this.h.closed && this.h.closed(); }, removeMenu() {} };
  wc.emit('did-create-window', child);
  const e = { prevented: false, preventDefault() { this.prevented = true; } };
  child.webContents.h['will-navigate'](e, 'http://pas-https.example/');
  assert.strictEqual(e.prevented, true);
  assert.deepStrictEqual(child.webContents.open({ url: 'https://paypal.example/ok' }), { action: 'deny' });
  assert.strictEqual(child.webContents.loads.at(-1), 'https://paypal.example/ok');
  env.sv.destroy();
  assert.strictEqual(child.closed, true, 'la fenêtre de paiement se ferme avec la boutique');
  // Discord / Element : ancien comportement
  const env2 = fakeEnv();
  env2.sv.show('discord', '', { x: 0, y: 0, width: 10, height: 10 });
  const dwc = env2.views[0].webContents;
  assert.deepStrictEqual(dwc.openHandler({ url: 'https://discord.com/x', disposition: 'new-window' }), { action: 'deny' });
});

test('1.1.1 « Rester ouvert » : sans réglage, Discord et Element se ferment comme les boutiques après 10 min hors de l\'écran ; avec le réglage, ou si du son est détecté, ils restent', async () => {
  let t = 1000000;
  const keep = { discord: false, element: false };
  const env = fakeEnv({ now: () => t, sweepEveryMs: 3600000, getKeepOpen: id => !!keep[id] });
  const R = { x: 0, y: 0, width: 100, height: 100 };
  env.sv.show('discord', '', R);
  env.sv.show('element', '', R);       // Discord passe à l'arrière
  env.sv.show('gog', '', R);           // Element passe à l'arrière
  const [discord, element, gog] = env.views;
  discord.webContents.isCurrentlyAudible = () => true;   // un appel est en cours sur Discord
  t += 11 * 60 * 1000;
  assert.deepStrictEqual(await env.sv.sweepIdle(), ['element'], 'Element se ferme ; Discord reste : du son est détecté');
  assert.strictEqual(discord.webContents.closed, false);
  assert.ok(env.logs.some(l => /Boutique discord : reste ouverte \(du son est détecté\)/.test(l)));
  assert.strictEqual(env.logs.filter(l => /reste ouverte/.test(l)).length, 1, 'une seule ligne, pas une par minute');
  discord.webContents.isCurrentlyAudible = () => false;
  assert.deepStrictEqual(await env.sv.sweepIdle(), ['discord'], 'le son s\'arrête : Discord se ferme à son tour');
  // avec « Rester ouvert »
  const env2 = fakeEnv({ now: () => t, sweepEveryMs: 3600000, getKeepOpen: id => id === 'discord' });
  env2.sv.show('discord', '', R); env2.sv.show('element', '', R); env2.sv.show('gog', '', R);
  t += 11 * 60 * 1000;
  assert.deepStrictEqual(await env2.sv.sweepIdle(), ['element'], 'Discord « Rester ouvert » : gardée ; Element : fermée');
  assert.strictEqual(gog.webContents.closed, false);
});

test('1.1.1 « Rester ouvert » : réglages Discord et Element enregistrés tels quels (oui / non seulement)', async () => {
  const fs = require('fs'), path = require('path');
  const svc = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'service.js'), 'utf8');
  assert.ok(/discordKeepOpen: false, elementKeepOpen: false/.test(svc), 'désactivés par défaut');
  assert.ok(/typeof p\.discordKeepOpen === 'boolean'/.test(svc) && /typeof p\.elementKeepOpen === 'boolean'/.test(svc));
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(/getKeepOpen: \(id\)/.test(main));
});
