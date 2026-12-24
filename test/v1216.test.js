'use strict';
// 1.2.16 : pop-up des messages (la page sait quand elle est cachée) et, sous KDE, Omni Gaming mis devant après une partie.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createShopView } = require('../src/shop-view');
const { createGameWindow } = require('../src/core/gamewindow');
const kdefront = require('../src/core/kdefront');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// ---------- la page sait si elle est à l'écran ----------
function chatEnv(winState) {
  const env = { views: [], got: [] };
  class View {
    constructor() {
      const h = {};
      const sent = [];
      this.webContents = { url: '', h, sent, on: (ev, fn) => { (h[ev] = h[ev] || []).push(fn); }, emit: (ev, ...a) => { for (const fn of h[ev] || []) fn(...a); }, setWindowOpenHandler() {}, loadURL(u) { this.url = u; return Promise.resolve(); }, getURL() { return this.url; }, getTitle: () => '', isLoading: () => false, setAudioMuted() {}, setZoomFactor() {}, isDestroyed: () => false, close() {}, focus() {}, executeJavaScript(code) { sent.push(code); return Promise.resolve(); }, navigationHistory: { canGoBack: () => false, canGoForward: () => false } };
      env.views.push(this);
    }
    setBounds() {}
  }
  const session = { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} }, on() {}, getUserAgent: () => 'x', setUserAgent() {}, flushStorageData() {}, cookies: { get: async () => [], flushStore: async () => {} } }) };
  const win = Object.assign({ min: false, shown: true, front: true, contentView: { addChildView() {}, removeChildView() {} }, isMinimized() { return this.min; }, isVisible() { return this.shown; }, isFocused() { return this.front; } }, winState || {});
  env.win = win;
  env.sv = createShopView({ WebContentsView: View, session, getWindow: () => win, openExternal: async () => {}, emit: () => {}, log: () => {}, onMessage: m => env.got.push(m), sweepEveryMs: 1e9 });
  return env;
}
const states = wc => wc.sent.map(c => /__omniEcran\((\w+,\w+)\)/.exec(c)).filter(Boolean).map(m => m[1]);
const last = wc => states(wc).slice(-1)[0];

test('1.2.16 messages : une page chargée en arrière-plan se sait cachée ; affichée, devant ; quittée, cachée à nouveau', () => {
  const env = chatEnv();
  env.sv.warm('discord');
  const wc = env.views[0].webContents;
  wc.emit('dom-ready');
  assert.equal(last(wc), 'false,false', 'arrière-plan : ni visible ni devant');
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  assert.equal(last(wc), 'true,true');
  env.sv.hide();
  assert.equal(last(wc), 'false,false');
  env.sv.destroy();
});

test('1.2.16 messages : fenêtre d\'Omni derrière = page visible mais pas devant ; réduite ou cachée = page cachée', () => {
  const env = chatEnv();
  env.sv.show('discord', '', { x: 0, y: 0, width: 800, height: 600 });
  const wc = env.views[0].webContents;
  const n = () => states(wc).length;
  env.win.front = false; env.sv.screenChanged();
  assert.equal(last(wc), 'true,false');
  const before = n(); env.sv.screenChanged(); assert.equal(n(), before, 'rien n\'a changé : rien n\'est redit');
  env.win.min = true; env.sv.screenChanged();
  assert.equal(last(wc), 'false,false');
  env.win.min = false; env.win.shown = false; env.sv.screenChanged();
  assert.equal(last(wc), 'false,false');
  env.win.shown = true; env.win.front = true; env.sv.screenChanged();
  assert.equal(last(wc), 'true,true');
  wc.emit('did-finish-load');
  assert.equal(n() > before, true, 'un nouveau document est toujours prévenu');
  env.sv.destroy();
});

test('1.2.16 messages : une boutique n\'est pas concernée', () => {
  const env = chatEnv();
  env.sv.show('gog', '', { x: 0, y: 0, width: 800, height: 600 });
  env.views[0].webContents.emit('dom-ready');
  assert.deepEqual(states(env.views[0].webContents), []);
  env.sv.destroy();
});

// ---------- script de la page ----------
function pageScript(file, hostname) {
  const listeners = [];
  const fired = [];
  class Doc { hasFocus() { return true; } }
  Object.defineProperty(Doc.prototype, 'visibilityState', { configurable: true, get() { return 'visible'; } });
  const document = new Doc();
  document.dispatchEvent = e => { fired.push('document:' + e.type); return true; };
  const asked = [];
  const navigator = { permissions: { query: d => { asked.push(d.name); return Promise.resolve({ state: 'denied' }); } } };
  const window = { Document: Doc, navigator, addEventListener: (type, fn, cap) => listeners.push({ type, fn, cap }), dispatchEvent: e => { fired.push('window:' + e.type); return true; } };
  const ctx = { window, document, navigator, Document: Doc, Event: class { constructor(type) { this.type = type; } }, location: { hostname }, console: { info: () => {} }, require: () => ({ contextBridge: { executeInMainWorld: ({ func }) => { ctx.__f = func; } } }) };
  window.window = window;
  vm.createContext(ctx);
  vm.runInContext(read(file), ctx);
  vm.runInContext('__f()', ctx);
  return { ctx, window, document, navigator, fired, asked, listeners };
}

for (const [file, host] of [['src/discord-preload.js', 'discord.com'], ['src/social-preload.js', 'app.element.io'], ['src/social-preload.js', 'steamcommunity.com']]) {
  test('1.2.16 messages : ' + host + ' se croit cachée tant qu\'Omni ne l\'affiche pas', () => {
    const p = pageScript(file, host);
    assert.equal(p.document.visibilityState, 'hidden');
    assert.equal(p.document.hidden, true);
    assert.equal(p.document.hasFocus(), false);
    p.window.__omniEcran(true, true);
    assert.equal(p.document.visibilityState, 'visible');
    assert.equal(p.document.hidden, false);
    assert.equal(p.document.hasFocus(), true);
    assert.deepEqual(p.fired.slice(-2), ['document:visibilitychange', 'window:focus']);
    p.window.__omniEcran(true, false);
    assert.equal(p.document.visibilityState, 'visible');
    assert.equal(p.document.hasFocus(), false);
    p.window.__omniEcran(false, true);
    assert.equal(p.document.hasFocus(), false, 'cachée : jamais devant');
    assert.deepEqual(p.fired.slice(-1), ['window:blur']);
    // un « focus » du moteur ne passe pas tant que la page n'est pas devant
    const guard = p.listeners.find(l => l.type === 'focus' && l.cap === true);
    let stopped = 0;
    guard.fn({ isTrusted: true, target: p.window, stopImmediatePropagation: () => stopped++ });
    guard.fn({ isTrusted: true, target: {}, stopImmediatePropagation: () => stopped++ });
    assert.equal(stopped, 1, 'seul le focus de la fenêtre est retenu, pas celui d\'un champ');
    p.window.__omniEcran(true, true);
    guard.fn({ isTrusted: true, target: p.window, stopImmediatePropagation: () => stopped++ });
    assert.equal(stopped, 1);
  });
}

test('1.2.16 messages : « alertes autorisées » est répondu à Discord ; le reste est demandé au moteur ; Element garde la vraie réponse', async () => {
  const d = pageScript('src/discord-preload.js', 'discord.com');
  assert.equal((await d.navigator.permissions.query({ name: 'notifications' })).state, 'granted');
  assert.equal((await d.navigator.permissions.query({ name: 'microphone' })).state, 'denied');
  assert.deepEqual(d.asked, ['microphone']);
  const e = pageScript('src/social-preload.js', 'app.element.io');
  assert.equal((await e.navigator.permissions.query({ name: 'notifications' })).state, 'denied');
});

test('1.2.16 messages : les deux préchargements ont le même bloc ; un autre site n\'est pas touché', () => {
  const block = s => s.slice(s.indexOf('// ---- à l\'écran ou non'), s.indexOf('})();', s.indexOf('// ---- à l\'écran ou non')));
  assert.ok(block(read('src/social-preload.js')).length > 800);
  assert.equal(block(read('src/social-preload.js')), block(read('src/discord-preload.js')));
  const other = pageScript('src/social-preload.js', 'exemple.invalid');
  assert.equal(other.window.__omniEcran, undefined);
  assert.equal(other.document.visibilityState, 'visible');
});

test('1.2.16 messages : la fenêtre prévient les pages ; le journal dit ce qui est fait, sans expéditeur ni texte', () => {
  const main = read('src/main.js');
  assert.match(main, /\['focus', 'blur', 'minimize', 'restore', 'show', 'hide'\]\) win\.on\(ev, \(\) => \{ if \(shopView && shopView\.screenChanged\) shopView\.screenChanged\(\); \}\);/);
  const show = main.slice(main.indexOf('const showMessage = (m) =>'), main.indexOf('shopView = createShopView('));
  const note = show.split('\n').find(l => l.includes('const note = how =>'));
  assert.ok(note && /msgNotes < 30/.test(note));
  assert.ok(!/m\.title|m\.body|msg\./.test(note), 'ni expéditeur ni texte dans le journal');
  for (const l of show.split('\n').filter(l => /note\('/.test(l))) assert.ok(!/note\([^)]*(title|body)/.test(l));
});

// ---------- KDE : Omni devant après une partie ----------
function fakeWin() {
  const w = { min: false, focused: false, isDestroyed: () => false, isMinimized() { return this.min; }, minimize() { this.min = true; }, restore() { this.min = false; }, show() {}, focus() {}, setAlwaysOnTop() {}, moveTop() {}, isFocused() { return this.focused; } };
  return w;
}
function fakeTimers() {
  const q = [];
  return { setTimeout: (fn, ms) => { const t = { fn, ms, off: false }; q.push(t); return t; }, clearTimeout: t => { if (t) t.off = true; }, fire() { for (const t of q.splice(0)) if (!t.off) t.fn(); } };
}
const tick = () => new Promise(r => setImmediate(r));
function playOnce(win, activate) {
  const tm = fakeTimers(); const logs = []; let after = 0;
  const gw = createGameWindow({ getWin: () => win, log: m => logs.push(m), setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout, activate, afterFront: () => after++ });
  gw.launched(); gw.onRunning([{ id: 'a', state: 'running' }]); gw.onRunning([]);
  return { tm, logs, after: () => after };
}

test('1.2.16 KDE : la fenêtre qui n\'est pas passée devant le demande au bureau, puis le journal dit le résultat', async () => {
  const w = fakeWin(); let asked = 0;
  const run = playOnce(w, async () => { asked++; w.focused = true; return true; });
  run.tm.fire();               // contrôle : pas devant
  await tick(); await tick();
  assert.equal(asked, 1);
  run.tm.fire();               // vérification après la demande
  assert.ok(run.logs.includes('Fenêtre : KDE a mis Omni Gaming devant.'));
  const w2 = fakeWin();
  const no = playOnce(w2, async () => true);
  no.tm.fire(); await tick(); await tick(); no.tm.fire();
  assert.ok(no.logs.some(l => /KDE n'a pas mis Omni Gaming devant/.test(l)));
});

test('1.2.16 KDE : fenêtre déjà devant, ou rien à demander : aucune demande', async () => {
  const w = fakeWin(); w.focused = true; let asked = 0;
  const run = playOnce(w, async () => { asked++; return true; });
  run.tm.fire(); await tick(); await tick();
  assert.equal(asked, 0);
  const no = playOnce(fakeWin(), async () => false);
  no.tm.fire(); await tick(); await tick(); no.tm.fire();
  assert.ok(!no.logs.some(l => /KDE/.test(l)), 'hors KDE, rien n\'est dit');
});

function kde(env, exec) {
  const calls = []; const files = {}; const logs = [];
  const k = kdefront.createKdeFront({
    env, dir: '/home/x/.config/Omni Gaming', log: m => logs.push(m),
    writeFile: async (f, t) => { files[f] = t; },
    exec: async (file, args) => { calls.push([file, args]); return exec ? exec(file, args) : { code: 0, stdout: args.includes('loadScript') ? 'i 4\n' : '' }; }
  });
  return { k, calls, files, logs };
}

test('1.2.16 KDE : le script est chargé, lancé puis retiré chez KWin ; hors KDE rien n\'est tenté', async () => {
  const gnome = kde({ XDG_CURRENT_DESKTOP: 'GNOME' });
  assert.equal(await gnome.k.activate(), false);
  assert.equal(gnome.calls.length, 0);
  assert.equal(gnome.k.available(), false);
  const run = kde({ XDG_CURRENT_DESKTOP: 'KDE' });
  assert.equal(await run.k.activate(), true);
  const file = '/home/x/.config/Omni Gaming/kwin-devant.js';
  assert.equal(run.files[file], kdefront.SCRIPT);
  assert.deepEqual(run.calls.map(c => c[0]), ['busctl', 'busctl', 'busctl', 'busctl']);
  assert.deepEqual(run.calls[1][1], ['--user', 'call', 'org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting', 'loadScript', 'ss', file, kdefront.PLUGIN]);
  assert.deepEqual(run.calls[2][1], ['--user', 'call', 'org.kde.KWin', '/Scripting/Script4', 'org.kde.kwin.Script', 'run']);
  assert.equal(run.calls[3][1][5], 'unloadScript');
});

test('1.2.16 KDE : sans busctl, dbus-send ; Plasma 5 ; un refus est noté une seule fois', async () => {
  const noBusctl = kde({ XDG_CURRENT_DESKTOP: 'KDE' }, (file, args) => (/busctl/.test(file) ? { code: -1, stdout: '' } : { code: 0, stdout: args.some(a => /loadScript$/.test(a)) ? 'method return time=1.0 sender=:1.2 -> destination=:1.3 serial=5 reply_serial=2\n   int32 0\n' : '' }));
  assert.equal(await noBusctl.k.activate(), true);
  assert.ok(noBusctl.calls.some(c => c[0] === 'dbus-send' && c[1].includes('/Scripting/Script0')));
  const five = kde({ XDG_CURRENT_DESKTOP: 'KDE' }, (file, args) => ({ code: args.includes('/Scripting/Script2') ? 1 : 0, stdout: args.includes('loadScript') ? 'i 2\n' : '' }));
  assert.equal(await five.k.activate(), true);
  assert.ok(five.calls.some(c => c[1].includes('/2') && c[1].includes('run')));
  const refused = kde({ XDG_CURRENT_DESKTOP: 'KDE' }, (file, args) => ({ code: 0, stdout: args.includes('loadScript') ? 'i -1\n' : '' }));
  assert.equal(await refused.k.activate(), false);
  assert.equal(await refused.k.activate(), false);
  assert.equal(refused.logs.length, 1);
  assert.equal(kdefront.scriptNumber('b true'), null);
});

test('1.2.16 KDE : le script n\'active que la fenêtre d\'Omni Gaming (Plasma 6 et 5)', () => {
  for (const six of [true, false]) {
    const win = (cls, caption, extra) => Object.assign({ resourceClass: cls, desktopFileName: '', resourceName: '', caption, normalWindow: true, minimized: true }, extra || {});
    const list = [win('steam', 'Steam'), win('omni-gaming', 'Connexion à GOG'), win('io.github.SoryaLuna.OmniGaming', 'Omni Gaming'), win('firefox', 'Omni Gaming - GitHub'), win('omni-gaming', 'menu', { normalWindow: false })];
    const workspace = six ? { windowList: () => list, activeWindow: null } : { clientList: () => list, activeClient: null };
    vm.runInNewContext(kdefront.SCRIPT, { workspace });
    const chosen = six ? workspace.activeWindow : workspace.activeClient;
    assert.equal(chosen, list[2]);
    assert.equal(list[2].minimized, false);
    assert.deepEqual([list[0].minimized, list[3].minimized], [true, true]);
  }
  const none = { windowList: () => [], activeWindow: 'inchangé' };
  vm.runInNewContext(kdefront.SCRIPT, { workspace: none });
  assert.equal(none.activeWindow, 'inchangé');
});

test('1.2.16 pop-up : au même endroit que les téléchargements, au bureau (bas à droite) comme en mode console (haut à droite)', () => {
  const css = read('src/renderer/styles.css');
  assert.match(css, /\n#omni-msgs\{position:fixed;right:16px;bottom:16px;/);
  assert.match(css, /\n\.dl-tray\{position:fixed;right:16px;bottom:16px;/);
  assert.match(css, /\nhtml\.console #omni-msgs\{top:78px;bottom:auto;right:14px;/);
  assert.match(css, /\nhtml\.console \.dl-tray\{top:78px;bottom:auto;right:14px;/);
  // les messages ne cachent pas le panneau : au bureau au-dessus de lui, en mode console en dessous
  const app = read('src/renderer/app.js');
  const src = app.slice(app.indexOf('  function placeMsgs() {'), app.indexOf('\n  }\n', app.indexOf('  function placeMsgs() {')) + 4);
  const run = (console, els) => {
    const box = { style: {} };
    const document = { getElementById: id => (id === 'omni-msgs' ? box : els[id] || null) };
    vm.runInNewContext(src + 'placeMsgs();', { document, S: { console }, window: { innerHeight: 800 }, Math });
    return box.style;
  };
  const el = (top, height) => ({ offsetHeight: height, getBoundingClientRect: () => ({ top, bottom: top + height }) });
  assert.deepEqual(run(false, {}), { top: '', bottom: '' });
  assert.deepEqual(run(false, { 'dl-tray': el(684, 100) }), { top: '', bottom: '126px' });
  assert.deepEqual(run(false, { 'dl-tray': el(684, 100), 'busy-pop': el(600, 74) }), { top: '', bottom: '210px' });
  assert.deepEqual(run(true, { 'dl-tray': el(78, 120) }), { top: '208px', bottom: '' });
});
