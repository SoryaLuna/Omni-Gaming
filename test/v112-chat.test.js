'use strict';
// 1.1.2 : « Jouer » sur une invitation du chat Steam.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createShopView, isSteamInvite } = require('../src/shop-view');

test('1.1.2 chat Steam : seules les formes exactes des liens de jeu passent', () => {
  for (const ok of ['steam://joinlobby/730/109775241234567890/76561198000000000', 'steam://run/440//+connect%201.2.3.4:27015', 'steam://rungameid/570', 'steam://connect/1.2.3.4:27015', 'steam://rungame/730/76561202255233023/+gcconnectG1234']) assert.ok(isSteamInvite(ok), ok);
  for (const bad of ['steam://uninstall/730', 'steam://open/console', 'steam://run/440//" -x', 'steam://run/440//..%5C', 'steam://joinlobby/x/1', 'file:///c:/x', 'https://steamcommunity.com/', 'steam://connect/1.2.3.4:27015/motdepasse', '']) assert.ok(!isSteamInvite(bad), bad);
});

test('1.1.2 chat Steam : le lien n\'est ouvert que depuis la page du chat Steam, une fois', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'shop-view.js'), 'utf8');
  assert.match(src, /id !== 'soc-steam' \|\| !isSteamInvite\(url\)/);
  assert.match(src, /!sameSite\(shop, wc\.getURL\(\)\)/);
  assert.match(src, /now\(\) - lastJoin < 3000/);
  const opened = [];
  const wcs = [];
  const fakeSession = { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} }, on() {}, getUserAgent: () => 'x', setUserAgent() {}, flushStorageData() {}, cookies: { get: async () => [], flushStore: async () => {} } }) };
  class View {
    constructor() {
      const h = {};
      const wc = { id: 1, url: '', h, on: (ev, fn) => { (h[ev] = h[ev] || []).push(fn); }, setWindowOpenHandler(fn) { this.open = fn; }, loadURL(u) { this.url = u; return Promise.resolve(); }, getURL() { return this.url; }, getTitle: () => '', isLoading: () => false, setAudioMuted() {}, setZoomFactor() {}, isDestroyed: () => false, close() {}, executeJavaScript: () => Promise.resolve(), navigationHistory: { canGoBack: () => false, canGoForward: () => false } };
      wcs.push(wc); this.webContents = wc;
    }
    setBounds() {}
  }
  let t = 10000;
  const sv = createShopView({ WebContentsView: View, session: fakeSession, getWindow: () => ({ contentView: { addChildView() {}, removeChildView() {} } }), openExternal: async u => { opened.push(u); }, emit: () => {}, log: () => {}, now: () => t, sweepEveryMs: 1e9 });
  sv.show('soc-steam', { x: 0, y: 0, width: 800, height: 600 });
  const wc = wcs[0];
  const go = (url) => { let stopped = false; for (const fn of wc.h['will-navigate']) fn({ preventDefault: () => { stopped = true; } }, url); return stopped; };
  return Promise.resolve().then(async () => {
    assert.equal(go('steam://joinlobby/730/1234/5678'), true, 'la page ne navigue jamais vers steam://');
    await new Promise(r => setImmediate(r));
    assert.deepEqual(opened, ['steam://joinlobby/730/1234/5678']);
    go('steam://joinlobby/730/1234/5678');
    t += 5000; wc.url = 'https://exemple.invalid/'; go('steam://rungameid/570');
    wc.url = 'https://steamcommunity.com/chat/'; t += 5000; wc.open({ url: 'steam://rungameid/570' });
    await new Promise(r => setImmediate(r));
    assert.deepEqual(opened, ['steam://joinlobby/730/1234/5678', 'steam://rungameid/570']);
    sv.destroy();
  });
});
