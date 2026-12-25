'use strict';
// 1.3.1 : les liens cliqués dans Discord, Element et le chat Steam partent dans le navigateur de l'ordinateur.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createShopView, webLink } = require('../src/shop-view');
const linuxopen = require('../src/core/linuxopen');

const tick = () => new Promise(r => setImmediate(r));

function env() {
  const e = { wcs: [], web: [], other: [], logs: [], t: 10000 };
  const ses = { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {}, onHeadersReceived() {} }, on() {}, getUserAgent: () => 'x', setUserAgent() {}, flushStorageData() {}, cookies: { get: async () => [], flushStore: async () => {} } };
  class View {
    constructor() {
      const h = {};
      const wc = { id: e.wcs.length + 1, url: '', loads: [], h, on: (ev, fn) => { (h[ev] = h[ev] || []).push(fn); }, setWindowOpenHandler(fn) { this.open = fn; }, loadURL(u) { this.url = u; this.loads.push(u); return Promise.resolve(); }, getURL() { return this.url; }, getTitle: () => '', isLoading: () => false, setAudioMuted() {}, setZoomFactor() {}, isDestroyed: () => false, close() {}, focus() {}, executeJavaScript: () => Promise.resolve(), navigationHistory: { canGoBack: () => false, canGoForward: () => false } };
      e.wcs.push(wc); this.webContents = wc;
    }
    setBounds() {}
  }
  e.sv = createShopView({ WebContentsView: View, session: { fromPartition: () => ses }, getWindow: () => ({ contentView: { addChildView() {}, removeChildView() {} } }), openExternal: async u => { e.other.push(u); }, openWebLink: async u => { e.web.push(u); }, emit: () => {}, log: l => e.logs.push(l), now: () => e.t, sweepEveryMs: 1e9 });
  e.open = id => { e.sv.show(id, '', { x: 0, y: 0, width: 800, height: 600 }); return e.wcs.at(-1); };
  return e;
}

test('1.3.1 liens : seules les pages web ordinaires sont données au navigateur', () => {
  assert.equal(webLink('https://exemple.fr/page?a=1#b'), 'https://exemple.fr/page?a=1#b');
  assert.equal(webLink('http://exemple.fr'), 'http://exemple.fr/');
  assert.equal(webLink('https://exemple.fr/?x=${HOME}'), 'https://exemple.fr/?x=%24{HOME}', '« $ » codé');
  for (const bad of ['file:///C:/x', 'javascript:alert(1)', 'steam://run/570', 'discord://-/channels', 'data:text/html,x', 'about:blank', '', 'pas une adresse', 'https://nom:secret@exemple.fr/', 'https://exemple.fr/' + 'a'.repeat(2100)]) assert.equal(webLink(bad), '', bad.slice(0, 60));
});

test('1.3.1 Discord : un lien cliqué ouvre le navigateur et Discord reste affiché', async () => {
  const e = env();
  const wc = e.open('discord');
  const loads = wc.loads.length;
  for (const [url, disposition] of [['https://exemple.fr/article', 'foreground-tab'], ['http://exemple.fr/', 'new-window'], ['https://cdn.discordapp.com/attachments/1/2/a.png', 'background-tab'], ['https://support.discord.com/hc', 'foreground-tab']]) {
    e.t += 2000;
    assert.deepEqual(wc.open({ url, disposition }), { action: 'deny' }, url);
  }
  await tick();
  assert.equal(wc.loads.length, loads, 'la vue de Discord n\'a rien chargé d\'autre');
  assert.deepEqual(e.web, ['https://exemple.fr/article', 'http://exemple.fr/', 'https://cdn.discordapp.com/attachments/1/2/a.png', 'https://support.discord.com/hc']);
  assert.ok(!e.logs.some(l => /exemple\.fr|discordapp/.test(l)), 'jamais l\'adresse dans le journal');
  // pas d'onglets en rafale
  e.t += 2000;
  wc.open({ url: 'https://a.example/' }); wc.open({ url: 'https://b.example/' });
  await tick();
  assert.equal(e.web.length, 5);
  // autre chose qu'une page web : refusé, comme avant
  e.t += 2000;
  assert.deepEqual(wc.open({ url: 'file:///etc/passwd' }), { action: 'deny' });
  await tick();
  assert.equal(e.web.length, 5);
  assert.equal(e.other.length, 0);
  e.sv.destroy();
});

test('1.3.1 Element et chat Steam : même règle ; les pages de Steam restent dans le chat, les boutiques ne changent pas', async () => {
  const e = env();
  const element = e.open('element');
  element.open({ url: 'https://exemple.fr/e', disposition: 'foreground-tab' });
  const steam = e.open('soc-steam');
  const loads = steam.loads.length;
  e.t += 2000;
  steam.open({ url: 'https://steamcommunity.com/id/quelquun', disposition: 'foreground-tab' });
  assert.equal(steam.loads.length, loads + 1, 'un profil Steam reste dans Omni');
  e.t += 2000;
  steam.open({ url: 'https://steamcommunity.com/linkfilter/?url=https%3A%2F%2Fexemple.fr', disposition: 'new-window' });
  e.t += 2000;
  steam.open({ url: 'https://exemple.fr/s', disposition: 'new-window' });
  const gog = e.open('gog');
  const before = gog.loads.length;
  gog.open({ url: 'https://exemple.fr/g', disposition: 'foreground-tab' });
  await tick();
  assert.equal(gog.loads.length, before + 1, 'boutique : lien dans la même vue, comme avant');
  assert.deepEqual(e.web, ['https://exemple.fr/e', 'https://steamcommunity.com/linkfilter/?url=https%3A%2F%2Fexemple.fr', 'https://exemple.fr/s']);
  e.sv.destroy();
});

test('1.3.1 Linux : depuis l\'AppImage, le navigateur part hors de la « bulle »', async () => {
  const calls = [];
  const exec = async (file, args) => { calls.push([file, args]); return { code: 0 }; };
  const exists = async p => p === '/usr/bin/systemd-run' || p === '/usr/bin/xdg-open';
  const app = { APPIMAGE: '/a/Omni.AppImage', PATH: '/usr/bin' };
  assert.deepEqual(await linuxopen.openWeb('https://exemple.fr/?a=1', { env: app, exec, exists }), { ok: true });
  assert.equal(calls[0][0], '/usr/bin/systemd-run');
  assert.deepEqual(calls[0][1].slice(-3), ['--', '/usr/bin/xdg-open', 'https://exemple.fr/?a=1']);
  // sans AppImage (ou adresse refusée) : rien ici, le système s'en charge
  assert.equal((await linuxopen.openWeb('https://exemple.fr/', { env: { PATH: '/usr/bin' }, exec, exists })).ok, false);
  for (const bad of ['steam://run/570', 'https://exemple.fr/$HOME', '--help']) assert.equal((await linuxopen.openWeb(bad, { env: app, exec, exists })).ok, false, bad);
  assert.equal(calls.length, 1);
});

test('1.3.1 liens : branchés dans Omni', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /async function openWebLink\(uri\) \{\s+const url = webLink\(uri\);/);
  assert.match(main, /openExternal,\s+openWebLink,\s+onCtrlR/);
});
