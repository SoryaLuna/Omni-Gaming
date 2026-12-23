'use strict';
// 1.1.3 : blocage des mises à jour d'un outil et messages reçus (Discord, Element, chat Steam).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { ToolManager } = require('../src/core/tools');
const { createShopView, parseMessage, describePageLog } = require('../src/shop-view');

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-lot4-'));
function fakeGithub(releases, repo) {
  const calls = [];
  const byTag = { get: tag => releases.find(r => r.tag === tag) };
  const latest = () => releases[releases.length - 1];
  const asset = (r, name) => {
    const bytes = Buffer.from(r.bytes || ('binaire-' + r.tag));
    return {
      name, size: bytes.length, digest: r.digest === null ? null : 'sha256:' + (r.badDigest || sha(bytes)),
      browser_download_url: r.url || ('https://github.com/' + repo + '/releases/download/' + r.tag + '/' + name), bytes
    };
  };
  const names = ['legendary_windows_x64.exe', 'legendary_linux_x64'];
  const impl = async (url) => {
    calls.push(url);
    let m = /api\.github\.com\/repos\/([^/]+\/[^/]+)\/releases\/(latest|tags\/(.+))$/.exec(url);
    if (m) {
      if (impl.down) throw new Error('réseau coupé');
      if (impl.status) return { ok: false, status: impl.status };
      const r = m[2] === 'latest' ? latest() : byTag.get(decodeURIComponent(m[3]));
      if (!r) return { ok: false, status: 404 };
      return { ok: true, status: 200, json: async () => ({ tag_name: r.tag, prerelease: !!r.prerelease, draft: false, assets: names.map(n => { const a = asset(r, n); return { name: a.name, size: a.size, digest: a.digest, browser_download_url: a.browser_download_url }; }) }) };
    }
    m = /releases\/download\/([^/]+)\/(.+)$/.exec(url);
    if (m) {
      const r = byTag.get(m[1]);
      const a = asset(r, m[2]);
      let bytes = a.bytes;
      if (r.truncated) bytes = bytes.subarray(0, 3);
      return { ok: true, status: 200, headers: { get: () => String(bytes.length) }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    }
    return { ok: false, status: 404 };
  };
  impl.calls = calls;
  return impl;
}

const REPO = 'legendary-gl/legendary';
const only = (extra) => Object.assign({
  legendary: { label: 'Legendary', usedFor: 'Epic Games', repo: REPO, validated: { version: '0.21.1', tag: '0.21.1' },
    assets: { 'linux-x64': 'legendary_linux_x64', 'win32-x64': 'legendary_windows_x64.exe' } }
}, extra);

function make(releases, opts) {
  const gh = fakeGithub(releases, REPO);
  const execs = [];
  const mgr = new ToolManager(Object.assign({
    dir: tmp(), fetchImpl: gh, platform: 'linux', arch: 'x64', tools: only(),
    exec: async (file, args) => { execs.push([file, args]); return { code: 0, stdout: 'legendary version "x"', stderr: '' }; }
  }, opts || {}));
  mgr.gh = gh; mgr.execs = execs;
  return mgr;
}


test('outil bloqué : ni mise à jour automatique ni bouton « Mettre à jour » ; débloqué, elle reprend', async () => {
  const releases = [{ tag: '0.21.1' }, { tag: '0.21.2' }];
  let t = 1e12;
  const mgr = make(releases, { now: () => t });
  await mgr.init();
  releases.pop();
  assert.equal((await mgr.install('legendary')).ok, true);
  releases.push({ tag: '0.21.2' });
  await mgr.setLock('legendary', true);
  t += 2 * 86400e3;
  assert.deepEqual(await mgr.autoUpdate(), []);
  await mgr.check('legendary');
  let st = mgr.status()[0];
  assert.deepEqual([st.locked, st.installable, st.installed], [true, false, '0.21.1']);
  const refused = await mgr.install('legendary');
  assert.equal(refused.ok, false);
  assert.match(refused.message, /bloquées/);
  await mgr.setLock('legendary', false);
  t += 2 * 86400e3;
  const done = await mgr.autoUpdate();
  assert.equal(done[0].ok, true, JSON.stringify(done));
  assert.equal(mgr.status()[0].installed, '0.21.2');
});

test('message reçu : titre et début nettoyés ; rien d\'autre n\'est accepté, rien dans le journal', () => {
  assert.deepEqual(parseMessage('[omni-msg] ' + JSON.stringify({ t: 'Léa\u202e', b: 'Salut\nça va ?' })), { title: 'Léa', body: 'Salut ça va ?' });
  for (const bad of ['', 'autre', '[omni-msg] pas du json', '[omni-msg] {"b":"sans titre"}', '[omni-msg] null']) assert.equal(parseMessage(bad), null, bad);
  assert.equal(describePageLog('[omni-msg] {"t":"voice","b":"screen share"}', 2), null);
});

test('message reçu : seulement depuis le site de la page, une fois par seconde, jamais écrit dans le journal', () => {
  const wcs = [], got = [], logs = [];
  const fakeSession = { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} }, on() {}, getUserAgent: () => 'x', setUserAgent() {}, flushStorageData() {}, cookies: { get: async () => [], flushStore: async () => {} } }) };
  class View {
    constructor(o) {
      const h = {};
      const wc = { id: 1, url: '', h, prefs: o.webPreferences, on: (ev, fn) => { (h[ev] = h[ev] || []).push(fn); }, setWindowOpenHandler() {}, loadURL(u) { this.url = u; return Promise.resolve(); }, getURL() { return this.url; }, getTitle: () => '', isLoading: () => false, setAudioMuted() {}, setZoomFactor() {}, isDestroyed: () => false, close() {}, executeJavaScript: () => Promise.resolve(), navigationHistory: { canGoBack: () => false, canGoForward: () => false } };
      wcs.push(wc); this.webContents = wc;
    }
    setBounds() {}
  }
  let t = 10000;
  const sv = createShopView({ WebContentsView: View, session: fakeSession, getWindow: () => ({ contentView: { addChildView() {}, removeChildView() {} } }), openExternal: async () => {}, emit: () => {}, log: m => logs.push(m), now: () => t, sweepEveryMs: 1e9, socialPreload: '/x/social-preload.js', onMessage: m => got.push(m) });
  sv.show('soc-steam', { x: 0, y: 0, width: 800, height: 600 });
  const wc = wcs[0];
  assert.equal(wc.prefs.preload, '/x/social-preload.js');
  const say = (title) => { for (const fn of wc.h['console-message']) fn({ level: 'info', message: '[omni-msg] ' + JSON.stringify({ t: title, b: 'secret-du-message' }) }); };
  say('Léa'); say('trop vite');
  t += 1500; wc.url = 'https://exemple.invalid/'; say('faux site');
  t += 1500; wc.url = 'https://steamcommunity.com/chat/'; sv.hide(); say('Tom');
  assert.deepEqual(got.map(m => [m.id, m.title, m.visible, m.covered]), [['soc-steam', 'Léa', true, true], ['soc-steam', 'Tom', false, false]]);
  assert.ok(!logs.join(' ').includes('secret-du-message'));
  sv.destroy();
});

test('pages sociales : le script de notification est bien présent dans les deux préchargements', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  const hook = s => s.slice(s.indexOf("var element = /"), s.indexOf('} catch (e) { /* la page reste intacte */ }', s.indexOf("var element = /")));
  assert.ok(hook(read('social-preload.js')).length > 500);
  assert.equal(hook(read('social-preload.js')), hook(read('discord-preload.js')));
});

test('script de notification : le message est signalé ; Discord n\'affiche rien du système, Element garde sa notification', () => {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'social-preload.js'), 'utf8');
  const run = (hostname) => {
    const said = [], real = [];
    function Real(title) { real.push(title); }
    Real.permission = 'granted';
    Real.requestPermission = () => Promise.resolve('granted');
    const ctx = { window: { Notification: Real }, location: { hostname }, console: { info: x => said.push(x) }, require: () => ({ contextBridge: { executeInMainWorld: ({ func }) => { ctx.__f = func; } } }) };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    vm.runInContext('__f()', ctx);
    new ctx.window.Notification('Léa', { body: 'coucou' });
    return { said, real, perm: ctx.window.Notification.permission };
  };
  const d = run('discord.com');
  assert.deepEqual(parseMessage(d.said[0]), { title: 'Léa', body: 'coucou' });
  assert.deepEqual([d.real.length, d.perm], [0, 'granted']);
  const e = run('app.element.io');
  assert.deepEqual([e.said.length, e.real.length], [1, 1]);
  const other = run('exemple.invalid');
  assert.equal(other.said.length, 0);
});
