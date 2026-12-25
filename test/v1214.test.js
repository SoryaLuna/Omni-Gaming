'use strict';
// 1.2.14 : suite des essais sous GLF-OS (20XX, menu « Réglages » de Social, Flatpak ou AppImage à côté de la version).
const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');

const linuxprep = require('../src/core/linuxprep');
const out = require('../src/core/linuxgameout');
const lib = require('../src/core/library');
const disksCore = require('../src/core/disks');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const HOME = '/home/lea';
const GO = 1024 ** 3;
const REAL = 'MZ vraie DLL de Microsoft';
const FAKE = 'MZ Wine builtin DLL';

function prefixIo(files) {
  return {
    files,
    readHead: async f => (f in files ? String(files[f]).slice(0, 128) : null),
    readFile: async f => { if (!(f in files)) throw new Error('absent'); return files[f]; },
    writeFile: async (f, text) => { files[f] = text; }
  };
}
const dll = (v, where) => '/p/drive_c/windows/' + where + '/' + v + '.dll';
const putReal = (io, verb) => { io.files[dll(verb, 'system32')] = REAL; io.files[dll(verb, 'syswow64')] = REAL; };

test('1.2.14 « D3D Error » : d3dcompiler_47 puis d3dcompiler_43 de Microsoft', async () => {
  const io = prefixIo({});
  const calls = [], told = [];
  const run = async list => { calls.push(list); for (const v of list.slice(1)) putReal(io, v); return { code: 0 }; };
  const r = await linuxprep.prepare({ prefix: '/p', toolKey: 'GE', io, run, start: t => told.push(t) });
  assert.deepEqual(calls, [['winetricks', 'd3dcompiler_47', 'd3dcompiler_43']]);
  assert.deepEqual(told, [['d3dcompiler_47', 'd3dcompiler_43']]);
  assert.ok(r.done && r.ok);
  assert.deepEqual(await linuxprep.prepare({ prefix: '/p', toolKey: 'GE', io, run }), { done: false, ok: true });
});

test('1.2.14 un jeu préparé par la 1.2.13 : seul « 43 » est ajouté (« umu-run » refuse un ajout déjà fait)', async () => {
  const io = prefixIo({ '/p/winetricks.log': 'd3dcompiler_47\nvcrun2022\n', '/p/omni-preparation.json': JSON.stringify({ tool: 'GE', fails: 3 }) });
  putReal(io, 'd3dcompiler_47');
  io.files[dll('d3dcompiler_43', 'system32')] = FAKE;
  io.files[dll('d3dcompiler_43', 'syswow64')] = FAKE;
  const calls = [];
  const run = async list => { calls.push(list); putReal(io, 'd3dcompiler_43'); return { code: 0 }; };
  const r = await linuxprep.prepare({ prefix: '/p', toolKey: 'GE', io, run });
  assert.deepEqual(calls, [['winetricks', 'd3dcompiler_43']]);
  assert.ok(r.ok);
  assert.ok(io.files['/p/winetricks.log'].split('\n').includes('d3dcompiler_47'), 'ce qui est déjà fait reste noté');
});

test('1.2.14 la DLL de Microsoft est préférée, sans toucher à un choix fait sur la fiche du jeu', () => {
  assert.equal(linuxprep.overrides(undefined), 'd3dcompiler_47=n,b;d3dcompiler_43=n,b');
  assert.equal(linuxprep.overrides('winmm=n,b'), 'winmm=n,b;d3dcompiler_47=n,b;d3dcompiler_43=n,b');
  assert.equal(linuxprep.overrides('d3dcompiler_47=b'), 'd3dcompiler_47=b;d3dcompiler_43=n,b');
  assert.equal(linuxprep.overrides('d3dcompiler_43,d3dcompiler_47=n'), 'd3dcompiler_43,d3dcompiler_47=n');
});

test('1.2.14 journal : les fichiers Direct3D chargés sont résumés, sans chemin', () => {
  const text = [
    'trace:loaddll:build_module Loaded L"C:\\\\windows\\\\system32\\\\kernel32.dll" at 000000007B600000: builtin',
    '0024:trace:loaddll:build_module Loaded L"C:\\\\windows\\\\system32\\\\d3d11.dll" at 00006FFFF0000000: native',
    '0024:trace:loaddll:load_dll Loaded L"Z:\\\\home\\\\lea\\\\Omni Games\\\\Jeu\\\\d3dx11_43.dll" at 0000000180000000: builtin',
    '0024:trace:loaddll:build_module Loaded L"C:\\\\windows\\\\syswow64\\\\D3DCompiler_43.dll" at 10000000: native',
    'trace:loaddll:free_modref Unloaded module L"C:\\\\windows\\\\system32\\\\d3d11.dll" : native',
    'ProtonFixes[1] INFO: Using global defaults'
  ].join('\n');
  const lines = out.gameLines(text, HOME);
  assert.equal(lines[0], 'Fichiers Direct3D chargés : d3dcompiler_43 (natif), d3dx11_43 (Proton), d3d11 (natif)');
  assert.ok(!lines.some(l => /loaddll|lea|kernel32/.test(l)), lines.join(' | '));
  assert.ok(lines.length > 1, 'le reste est recopié comme avant');
});

async function launchService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-1214-'));
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: () => {}, emit: () => {},
    gog: { toolReady: async () => true, gogdl: { status: async () => ({ loggedIn: true }) } },
    disks: { list: async () => [disksCore.makeDisk('/', '/', 'Système (/)', 500 * GO, 100 * GO)] },
    installProbeMs: 0, fileExists: async () => true, spawnDetached: async () => { throw new Error('pas de lancement direct sous Linux'); }
  }, extra));
  await svc.init();
  return svc;
}

test('1.2.14 lancement : préparation, DLL préférées, et les fichiers chargés notés juste après la préparation', async () => {
  const prefixFiles = {};
  const started = [], waited = [];
  const linuxGameOut = { prepare: async () => ({
    wait: async (env, keys, list) => {
      waited.push(list);
      const prefix = env.WINEPREFIX;
      for (const v of list.slice(1)) for (const w of ['system32', 'syswow64']) prefixFiles[prefix + '/drive_c/windows/' + w + '/' + v + '.dll'] = REAL;
      return { code: 0 };
    },
    start: async env => { started.push(Object.assign({}, env)); return true; },
    lines: async () => [], reset: async () => {}, watch: () => {}
  }) };
  const svc = await launchService({
    linuxGameOut,
    linuxRun: {
      home: HOME, env: { PATH: '/usr/bin' }, exists: async f => f === '/usr/bin/umu-run', mkdir: async () => {}, readdir: async () => ['Game.exe'], spawn: async () => {},
      readHead: async f => (f in prefixFiles ? prefixFiles[f] : null), readFile: async () => { throw new Error('absent'); }, writeFile: async () => {}
    }
  });
  lib.upsert(svc.library, { title: 'Jeu GOG', launcher: 'GOG', externalId: '123', installUri: 'goggalaxy://x/123' }, '2026-01-01T00:00:00.000Z');
  const g = svc.library.games.find(x => x.title === 'Jeu GOG');
  Object.assign(g.sources[0], { installed: true, exe: '/home/lea/Omni Games/GOG/Jeu/Game.exe', installPath: '/home/lea/Omni Games/GOG/Jeu' });
  assert.equal((await svc.launch(g.id, 0, 'play')).ok, true);
  assert.deepEqual(waited, [['winetricks', 'd3dcompiler_47', 'd3dcompiler_43']]);
  assert.equal(started[0].WINEDLLOVERRIDES, 'd3dcompiler_47=n,b;d3dcompiler_43=n,b');
  assert.equal(started[0].WINEDEBUG, '-all,+loaddll');
  svc.launching.clear();   // le garde-fou du double clic ne compte pas ici
  assert.equal((await svc.launch(g.id, 0, 'play')).ok, true);
  assert.equal(waited.length, 1, 'préparation une seule fois');
  assert.equal(started[1].WINEDEBUG, undefined);
});

test('1.2.14 ces réglages suivent le jeu hors de la bulle (AppImage et Flatpak)', async () => {
  const api = out.createGameOut({
    env: { APPIMAGE: '/x.AppImage', PATH: '/usr/bin' }, home: HOME, now: () => 1,
    exists: async f => ['systemd-run', 'umu-run', 'true', 'env'].some(n => f === '/run/current-system/sw/bin/' + n),
    exec: async () => ({ code: 0 }),
    fs: { mkdir: async () => {}, readdir: async () => [], writeFile: async () => {}, readFile: async () => '', unlink: async () => {} }
  });
  const o = await api.prepare({ kind: 'umu', path: '/run/current-system/sw/bin/umu-run' });
  const w = o.wrapper({ WINEPREFIX: '/p', WINEDLLOVERRIDES: 'd3dcompiler_47=n,b', WINEDEBUG: '+loaddll' }, [], 'Epic');
  assert.ok(w.includes('--setenv=WINEDLLOVERRIDES=d3dcompiler_47=n,b'), w);
  assert.ok(w.includes('--setenv=WINEDEBUG=+loaddll'), w);
});

// ---------- « Réglages » de Social et Discord : menu déroulant par-dessus la page ----------
function fakeShops(extra) {
  const { createShopView } = require('../src/shop-view');
  const env = { views: [] };
  class Contents {
    constructor() { this.h = {}; this.url = ''; this.shots = 0; }
    on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); }
    emit(ev, ...a) { for (const fn of this.h[ev] || []) fn(...a); }
    setWindowOpenHandler() {}
    loadURL(u) { this.url = u; return Promise.resolve(); }
    getURL() { return this.url; }
    getTitle() { return 'Page'; }
    isLoading() { return false; }
    focus() {}
    close() {}
    isDestroyed() { return false; }
    setAudioMuted() {}
    setZoomFactor() {}
    executeJavaScript() { return Promise.resolve(); }
    capturePage() { this.shots++; return Promise.resolve({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,QUJD' }); }
    get navigationHistory() { return { canGoBack: () => false, canGoForward: () => false }; }
  }
  class View {
    constructor() { this.webContents = new Contents(); this.bounds = null; env.views.push(this); }
    setBounds(b) { this.bounds = b; }
    setVisible(v) { this.visible = v; }
  }
  const ses = () => ({
    setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {},
    webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} }, on() {}, getUserAgent: () => 'Mozilla/5.0 Chrome/140 Safari/537.36', setUserAgent() {},
    flushStorageData() {}, cookies: { get: async () => [], flushStore: async () => {} }
  });
  const sessions = new Map();
  env.sv = createShopView(Object.assign({
    WebContentsView: View, session: { fromPartition: p => { if (!sessions.has(p)) sessions.set(p, ses()); return sessions.get(p); } },
    getWindow: () => ({ contentView: { addChildView() {}, removeChildView() {} }, webContents: { focus() {} } }),
    emit() {}, log() {}, openExternal: async () => {}
  }, extra || {}));
  return env;
}
const RECT = { x: 12, y: 110, width: 900, height: 600 };

test('1.2.14 menu par-dessus la page : son image, puis la page est garée, puis remise à sa place', async () => {
  const env = fakeShops();
  env.sv.show('discord', '', RECT);
  const view = env.views[0];
  assert.deepEqual(view.bounds, RECT);
  assert.deepEqual(await env.sv.picture(), { ok: true, image: 'data:image/png;base64,QUJD' });
  assert.deepEqual(view.bounds, RECT, 'l\'image ne déplace rien');
  assert.deepEqual(env.sv.cover(true), { ok: true });
  assert.equal(view.bounds.x, -30000);
  assert.deepEqual(await env.sv.picture(), { ok: false, image: '' }, 'déjà garée : pas de nouvelle image');
  env.sv.setBounds({ x: 12, y: 110, width: 700, height: 500 });
  assert.equal(view.bounds.x, -30000, 'la fenêtre redimensionnée ne la fait pas revenir sous le menu');
  assert.deepEqual(env.sv.cover(false), { ok: true });
  assert.deepEqual(view.bounds, { x: 12, y: 110, width: 700, height: 500 });
  env.sv.setBounds(RECT);
  assert.deepEqual(env.sv.cover(false), { ok: true });
  assert.deepEqual(view.bounds, RECT, 'rien à remettre : rien ne change');
});

test('1.2.14 menu : une page réaffichée ou quittée n\'est plus considérée comme couverte', async () => {
  const env = fakeShops();
  env.sv.show('discord', '', RECT);
  env.sv.cover(true);
  env.sv.show('discord', '', RECT);
  assert.deepEqual(env.views[0].bounds, RECT, 'afficher la page la remet à sa place');
  env.sv.cover(true);
  env.sv.hide();
  assert.deepEqual(env.sv.cover(false), { ok: true });
  assert.deepEqual(env.sv.cover(true), { ok: false }, 'aucune page affichée');
  assert.deepEqual(await env.sv.picture(), { ok: false, image: '' });
});

test('1.2.14 menu : une page qui n\'a pas pu s\'ouvrir n\'est pas photographiée (Omni explique au milieu)', async () => {
  const env = fakeShops();
  env.sv.show('discord', '', RECT);
  const view = env.views[0];
  view.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', 'https://discord.com/app', true);
  assert.equal(view.visible, false);
  assert.deepEqual(await env.sv.picture(), { ok: false, image: '' });
  assert.equal(view.webContents.shots, 0);
});

test('1.2.14 menu « Réglages » : branché entre la page et Omni, bureau et console (1.3.2)', () => {
  const fs = require('fs');
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(read('src/preload.js'), /'shopPicture', 'shopCover'/);
  assert.match(read('src/main.js'), /on\('shopPicture', \(\) => shopView\.picture\(\)\);/);
  assert.match(read('src/main.js'), /on\('shopCover', v => shopView\.cover\(v === true\)\);/);
  const app = read('src/renderer/app.js');
  assert.match(app, /if \(!block\) return null;/);   // 1.3.2 (demandé) : la console a le même menu
  assert.match(app, /class: 'plat-menu chat-drop', id: 'chat-drop'/);
  assert.equal(app.split('chatMenu ? null : chatBlock').length - 1, 2, 'Boutiques/Discord et Social');
  assert.match(app, /if \(covered\) closeChatMenu\(false\);/);
});

test('1.2.14 « Mises à jour et PC » : Flatpak ou AppImage à côté de la version (Linux)', () => {
  const fs = require('fs');
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const main = read('src/main.js'), app = read('src/renderer/app.js');
  assert.match(main, /const PACK = process\.platform !== 'linux' \? '' : FLAT \? 'Flatpak' : process\.env\.APPIMAGE \? 'AppImage' : '';/);
  assert.match(main, /appImage: PACK === 'AppImage'/);
  assert.match(app, /'Version ' \+ cur\.installed \+ \(packName\(\) \? ' · ' \+ packName\(\) : ''\)/);
  const { toText } = require('../src/core/sysinfo');
  const info = { app: { version: '1.2.14', pack: 'Flatpak' }, os: {}, memory: {}, gpus: [], disks: [], screens: [], notes: [] };
  assert.match(toText(info), /Omni Gaming 1\.2\.14 \(Flatpak\) — Electron/);
});
