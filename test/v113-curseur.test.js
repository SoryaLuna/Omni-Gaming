'use strict';
// 1.1.3 : curseur à la manette dans les pages web (Boutique, Social) : dessiné dans la page, clics et défilement envoyés à la vue.
const test = require('node:test');
const assert = require('node:assert');
const { createShopView } = require('../src/shop-view');

function env() {
  const out = { scripts: [], events: [] };
  class Contents {
    on() {} setWindowOpenHandler() {} loadURL() { return Promise.resolve(); } getURL() { return ''; } getTitle() { return ''; } isLoading() { return false; }
    reload() {} stop() {} close() {} isDestroyed() { return false; } setAudioMuted() {} setZoomFactor() {} getZoomFactor() { return 2; } focus() { out.focused = true; }
    executeJavaScript(js) { out.scripts.push(js); return Promise.resolve(); }
    sendInputEvent(e) { out.events.push(e); }
    get navigationHistory() { return { canGoBack: () => false, canGoForward: () => false }; }
  }
  class View { constructor() { this.webContents = new Contents(); this.b = { x: 0, y: 0, width: 800, height: 600 }; } setBounds(b) { this.b = b; } getBounds() { return this.b; } }
  const ses = { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} }, on() {}, getUserAgent: () => 'Chrome/140 Safari/1', setUserAgent() {} };
  out.sv = createShopView({ WebContentsView: View, session: { fromPartition: () => ses }, getWindow: () => ({ contentView: { addChildView() {}, removeChildView() {} } }), openExternal: async () => {}, emit() {}, log() {}, getDiscordPrefs: () => null });
  return out;
}

test('1.1.3 curseur web : sans page affichée, rien ne se passe', () => {
  const e = env();
  assert.equal(e.sv.pointer('click').ok, false);
  assert.equal(e.events.length, 0);
});

test('1.1.3 curseur web : au centre, borné à la page, clic et défilement comme une souris', () => {
  const e = env();
  e.sv.show('steam', '', { x: 0, y: 60, width: 800, height: 600 });
  assert.equal(e.sv.pointer('show').ok, true);
  assert.deepEqual(e.events.pop(), { type: 'mouseMove', x: 400, y: 300 });
  assert.match(e.scripts.pop(), /__omniPtr.*translate\(200\.0px,150\.0px\)/s);   // zoom 2 : points de la vue → points de la page
  e.sv.pointer('move', 5000, -5000);
  assert.deepEqual(e.events.pop(), { type: 'mouseMove', x: 798, y: 1 });
  e.sv.pointer('click');
  assert.equal(e.focused, true);
  assert.deepEqual(e.events.slice(-2).map(x => x.type), ['mouseDown', 'mouseUp']);
  e.sv.pointer('scroll', 120);
  assert.deepEqual(e.events.pop(), { type: 'mouseWheel', deltaX: 0, deltaY: -120, canScroll: true, x: 798, y: 1 });
  e.sv.pointer('hide');
  assert.match(e.scripts.pop(), /e\.remove\(\)/);
  assert.equal(e.sv.pointer('rien').ok, false);
});
