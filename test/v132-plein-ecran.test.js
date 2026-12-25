'use strict';
// 1.3.2 : une vidéo ou un partage d'écran en plein écran couvre toute la fenêtre d'Omni ; Échap (la page) ou B à la manette en sort.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createShopView } = require('../src/shop-view');

function env() {
  const e = { views: [], js: [], resize: new Set(), size: { width: 1920, height: 1080 } };
  const ses = { setPermissionRequestHandler(fn) { e.request = fn; }, setPermissionCheckHandler(fn) { e.check = fn; }, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {}, onHeadersReceived() {} }, on() {}, getUserAgent: () => 'x', setUserAgent() {}, flushStorageData() {}, cookies: { get: async () => [], flushStore: async () => {} } };
  class View {
    constructor() {
      const h = {};
      const wc = { h, url: '', on: (ev, fn) => { (h[ev] = h[ev] || []).push(fn); }, emit: ev => (h[ev] || []).forEach(f => f({})), setWindowOpenHandler() {}, loadURL(u) { this.url = u; return Promise.resolve(); }, getURL() { return this.url; }, getTitle: () => '', isLoading: () => false, setAudioMuted() {}, setZoomFactor() {}, isDestroyed: () => false, close() {}, focus() {}, executeJavaScript: c => { e.js.push(c); return Promise.resolve(); }, navigationHistory: { canGoBack: () => false, canGoForward: () => false } };
      this.webContents = wc; e.views.push(this);
    }
    setBounds(r) { this.bounds = r; }
    getBounds() { return this.bounds; }
  }
  const win = { contentView: { addChildView() {}, removeChildView() {} }, getContentBounds: () => Object.assign({ x: 5, y: 5 }, e.size), on: (ev, fn) => { if (ev === 'resize') e.resize.add(fn); }, removeListener: (ev, fn) => e.resize.delete(fn), webContents: { focus() {} } };
  e.sv = createShopView({ WebContentsView: View, session: { fromPartition: () => ses }, getWindow: () => win, emit: () => {}, log: () => {}, sweepEveryMs: 1e9 });
  return e;
}
const RECT = { x: 200, y: 100, width: 900, height: 600 };
const FULL = { x: 0, y: 0, width: 1920, height: 1080 };

test('1.3.2 plein écran : accordé aux pages https (Discord, Element, chat Steam, boutiques), rien d\'autre n\'est élargi', () => {
  for (const id of ['discord', 'element', 'soc-steam', 'steam']) {
    const e = env();
    e.sv.show(id, '', RECT);
    let got;
    e.request(null, 'fullscreen', v => { got = v; }, { requestingUrl: 'https://www.youtube.com/embed/x' });
    assert.equal(got, true, id);
    e.request(null, 'fullscreen', v => { got = v; }, { requestingUrl: 'http://exemple.fr/' });
    assert.equal(got, false, id);
    for (const perm of ['automatic-fullscreen', 'geolocation', 'clipboard-read', 'openExternal']) {
      e.request(null, perm, v => { got = v; }, { requestingUrl: 'https://discord.com/app' });
      assert.equal(got, false, id + ' ' + perm);
    }
    e.sv.destroy();
  }
});

test('1.3.2 plein écran : la page couvre la fenêtre, puis revient à sa place', () => {
  const e = env();
  e.sv.show('discord', '', RECT);
  const v = e.views[0];
  v.webContents.emit('enter-html-full-screen');
  assert.deepEqual(v.bounds, FULL);
  assert.equal(e.sv.snapshot().full, true);
  e.sv.setBounds(RECT);
  assert.deepEqual(v.bounds, FULL, 'la place renvoyée par l\'interface ne rétrécit pas le plein écran');
  e.size = { width: 2560, height: 1440 };
  e.resize.forEach(f => f());
  assert.deepEqual(v.bounds, { x: 0, y: 0, width: 2560, height: 1440 }, 'suit la taille de la fenêtre');
  v.webContents.emit('leave-html-full-screen');
  assert.deepEqual(v.bounds, RECT);
  assert.equal(e.sv.snapshot().full, false);
  assert.equal(e.resize.size, 0, 'la fenêtre n\'est plus suivie');
  e.sv.destroy();
});

test('1.3.2 plein écran : B, un changement de page ou un menu d\'Omni en sortent', () => {
  for (const leave of [sv => sv.exitFull(), sv => sv.hide(), sv => sv.show('element', '', RECT), sv => sv.cover(true)]) {
    const e = env();
    e.sv.show('discord', '', RECT);
    e.views[0].webContents.emit('enter-html-full-screen');
    e.js.length = 0;
    leave(e.sv);
    assert.ok(e.js.some(c => c.includes('exitFullscreen')), 'la page quitte le plein écran');
    assert.equal(e.resize.size, 0);
    assert.notEqual(e.sv.snapshot().full, true);
    e.sv.destroy();
  }
});

test('1.3.2 plein écran : branché à la manette et au clavier', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  assert.match(read('main.js'), /on\('webFullExit'/);
  assert.match(read('preload.js'), /'webFullExit'/);
  assert.match(read('renderer/console.js'), /if \(k === 'back'\) \{ call\('webFullExit'\)/);
  assert.equal((read('renderer/app.js').match(/S\.shopFull = !!info\.full;/g) || []).length, 2);
});

test('1.3.2 console : le menu « Réglages » des discussions existe aussi à la manette', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', f), 'utf8');
  const app = read('app.js');
  assert.match(app, /function chatMenuButton\(block\) \{\s*S\.chatMenuOpen = false;[^\n]*\n\s*if \(!block\) return null;/);
  assert.match(app, /buildLaunchersCard, closeChatMenu,/);
  const js = read('console.js');
  assert.match(js, /A\.closeChatMenu\(true\)/);
  assert.match(js, /drop \? \[drop\] : \[\$\('#side'\), \$\('#main'\)\]/);
  assert.match(js, /if \(chatDrop\(\) && !modalOpen\(\) && !guideOpen\(\)\) \{ rowNav\(dir, a, els\); return; \}/);
  assert.match(read('pages.css'), /html\.console \.chat-drop \.discord-bar\{flex-direction:column/);
});
