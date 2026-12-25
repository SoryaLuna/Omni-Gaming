'use strict';
// 1.2.13 : correctifs tirés des essais sous GLF-OS.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const linuxprep = require('../src/core/linuxprep');
const sysupdate = require('../src/core/sysupdate');
const battery = require('../src/core/battery');
const gog = require('../src/core/gog');
const { parseFree } = require('../src/core/extras');
const { createShopView, titleCount } = require('../src/shop-view');
const Service = require('../src/core/service').Service || require('../src/core/service');

const flush = () => new Promise(r => setImmediate(r));
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- « D3D Error » ----------
function prefixIo(files) {
  return {
    files,
    readHead: async f => (f in files ? String(files[f]).slice(0, 128) : null),
    readFile: async f => { if (!(f in files)) throw new Error('absent'); return files[f]; },
    writeFile: async (f, text) => { files[f] = text; }
  };
}

const DLLS = linuxprep.VERBS.flatMap(v => ['drive_c/windows/system32/' + v + '.dll', 'drive_c/windows/syswow64/' + v + '.dll']);

test('1.2.13 préparation : la vraie DLL de Microsoft est ajoutée une fois, puis plus rien', async () => {
  const sys = '/p/' + DLLS[0], wow = '/p/' + DLLS[1];
  const io = prefixIo({ [sys]: 'MZ Wine builtin DLL', [wow]: 'MZ Wine placeholder DLL', '/p/winetricks.log': 'd3dcompiler_47\nvcrun2022\n' });
  for (const f of DLLS.slice(2)) io.files['/p/' + f] = 'MZ vraie';   // 1.2.14 : « d3dcompiler_43 » est déjà là ici
  const calls = [];
  const run = async list => { calls.push(list); io.files[sys] = 'MZ vraie'; io.files[wow] = 'MZ vraie'; return { code: 0 }; };
  const r = await linuxprep.prepare({ prefix: '/p', toolKey: 'GE', io, run });
  assert.deepEqual(calls, [['winetricks', 'd3dcompiler_47']]);
  assert.ok(r.done && r.ok);
  assert.ok(!io.files['/p/winetricks.log'].split('\n').includes('d3dcompiler_47'), 'winetricks accepte de recommencer');
  assert.deepEqual(await linuxprep.prepare({ prefix: '/p', toolKey: 'GE', io, run }), { done: false, ok: true });
  assert.equal(calls.length, 1);
});

test('1.2.13 préparation : après trois échecs avec le même Proton, le jeu se lance sans insister', async () => {
  const io = prefixIo({});
  let n = 0;
  const run = async () => { n++; return { code: 1 }; };
  for (let i = 0; i < 5; i++) await linuxprep.prepare({ prefix: '/p', toolKey: 'GE', io, run });
  assert.equal(n, linuxprep.MAX_FAILS);
  await linuxprep.prepare({ prefix: '/p', toolKey: 'GE-nouveau', io, run });
  assert.equal(n, linuxprep.MAX_FAILS + 1);
});

// ---------- Berserk Boy ----------
test('1.2.13 GOG : l\'ancienne liste de fichiers est oubliée quand le jeu n\'est plus sur le disque', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-1213-'));
  const manifest = path.join(dir, 'config', 'heroic_gogdl', 'manifests', '123');
  await fsp.mkdir(path.dirname(manifest), { recursive: true });
  await fsp.writeFile(manifest, '{}');
  const logs = [];
  const g = gog.createGogdl({ resolveTool: async () => ({ ok: true, path: '/x/gogdl' }), authFile: path.join(dir, 'auth.json'), platform: 'linux', env: { HOME: dir, GOGDL_CONFIG_PATH: path.join(dir, 'config') }, log: m => logs.push(m) });
  assert.equal(g.manifestFile('123'), manifest);
  assert.equal(await g.forget('123'), true);
  assert.ok(!fs.existsSync(manifest));
  assert.equal(await g.forget('123'), false);
  assert.equal(await g.forget('../x'), false);
  assert.equal(logs.length, 1);
});

// ---------- jeux offerts Epic ----------
test('1.2.13 jeux offerts : un cadeau d\'un jour à 0 € est annoncé, un jeu toujours gratuit ne l\'est pas', () => {
  const now = Date.parse('2026-12-23T17:00:00Z');
  const el = (title, start, end, slug) => ({
    title, id: title, urlSlug: slug, price: { totalPrice: { originalPrice: 0, discountPrice: 0 } }, keyImages: [],
    promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: start, endDate: end, discountSetting: { discountPercentage: 0 } }] }], upcomingPromotionalOffers: [] }
  });
  const data = { data: { Catalog: { searchStore: { elements: [
    el('Cadeau du jour', '2026-12-23T16:00:00Z', '2026-12-24T16:00:00Z', 'holidaysale-mysterygame8-2026'),
    el('Toujours gratuit', '2026-12-18T16:00:00Z', '2027-01-08T16:00:00Z', 'free-to-play')
  ] } } } };
  assert.deepEqual(parseFree(data, now).map(g => g.title), ['Cadeau du jour']);
});

// ---------- économie d'énergie ----------
test('1.2.13 batterie (Linux) : débranché ou branché, lu dans le système ; les manettes ne comptent pas', async () => {
  const sys = files => ({
    readdir: async () => Array.from(new Set(Object.keys(files).map(f => f.split('/')[0]))),
    readFile: async f => { const k = f.replace('/sys/class/power_supply/', ''); if (!(k in files)) throw new Error('absent'); return files[k] + '\n'; }
  });
  const base = { 'ACAD/type': 'Mains', 'BAT0/type': 'Battery', 'BAT0/capacity': '80', 'BAT0/status': 'Discharging', 'manette/type': 'Battery', 'manette/scope': 'Device', 'manette/capacity': '5' };
  assert.deepEqual(await battery.linuxState(sys(Object.assign({ 'ACAD/online': '0' }, base))), { charging: false, level: 0.8 });
  assert.deepEqual(await battery.linuxState(sys(Object.assign({ 'ACAD/online': '1' }, base))), { charging: true, level: 0.8 });
  assert.equal(await battery.linuxState(sys({ 'ACAD/type': 'Mains', 'ACAD/online': '1' })), null);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  assert.match(app, /return !!\(battery && battery\.charging === false\);/);
});

// ---------- messages ----------
test('1.2.13 messages : le compteur du titre est lu (Discord, Element), le simple point ne compte pas', () => {
  assert.equal(titleCount('(2) Discord | #salon'), 2);
  assert.equal(titleCount('Element [3] | Mon salon'), 3);
  assert.equal(titleCount('• Discord | #salon'), 0);
  assert.equal(titleCount('Element | Salon [2024]'), 0);
  assert.equal(titleCount(''), 0);
});

function chatEnv(extra) {
  const env = { views: [], got: [], logs: [] };
  class View {
    constructor(opts) {
      const h = {};
      this.opts = opts;
      this.webContents = { id: env.views.length + 1, url: '', h, on: (ev, fn) => { (h[ev] = h[ev] || []).push(fn); }, emit: (ev, ...a) => { for (const fn of h[ev] || []) fn(...a); }, setWindowOpenHandler() {}, loadURL(u) { this.url = u; return Promise.resolve(); }, getURL() { return this.url; }, getTitle: () => '', isLoading: () => false, setAudioMuted() {}, setZoomFactor() {}, isDestroyed: () => false, close() {}, executeJavaScript: () => Promise.resolve(), navigationHistory: { canGoBack: () => false, canGoForward: () => false } };
      env.views.push(this);
    }
    setBounds(b) { this.bounds = b; }
  }
  const session = { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} }, on() {}, getUserAgent: () => 'x', setUserAgent() {}, flushStorageData() {}, cookies: { get: async () => [], flushStore: async () => {} } }) };
  env.added = [];
  env.sv = createShopView(Object.assign({ WebContentsView: View, session, getWindow: () => ({ contentView: { addChildView: v => env.added.push(v), removeChildView() {} } }), openExternal: async () => {}, emit: () => {}, log: m => env.logs.push(m), onMessage: m => env.got.push(m), sweepEveryMs: 1e9 }, extra || {}));
  return env;
}

test('1.2.13 messages : une page « Rester ouvert » est chargée sans être affichée ; son compteur annonce un nouveau message', async () => {
  const env = chatEnv({ titleSettleMs: 0, titleDelayMs: 0 });
  assert.deepEqual(env.sv.warm('steam'), { ok: false }, 'une boutique n\'est jamais chargée d\'avance');
  assert.deepEqual(env.sv.warm('element'), { ok: true });
  assert.equal(env.added.length, 0);
  const wc = env.views[0].webContents;
  assert.match(wc.url, /^https:\/\/app\.element\.io/);
  wc.emit('page-title-updated', {}, 'Element [1] | Salon');
  await wait(10);
  assert.deepEqual(env.got.map(m => [m.id, m.fromTitle, m.visible]), [['element', true, false]]);
  wc.emit('page-title-updated', {}, 'Element | Salon');
  wc.emit('page-title-updated', {}, 'Element [1] | Salon');
  await wait(10);
  assert.equal(env.got.length, 1, 'le même compte n\'est pas répété');
  env.sv.destroy();
});

test('1.2.13 messages : ce qui était déjà non lu au chargement n\'est pas annoncé', async () => {
  const env = chatEnv({ titleSettleMs: 60000, titleDelayMs: 0 });
  env.sv.warm('discord');
  const wc = env.views[0].webContents;
  wc.emit('page-title-updated', {}, '(4) Discord | Amis');
  await wait(10);
  assert.equal(env.got.length, 0);
  env.sv.destroy();
});

// ---------- double lancement ----------
test('1.2.13 « Jouer » deux fois de suite : le jeu n\'est lancé qu\'une fois (Linux)', async () => {
  const s = Object.create(Service.prototype);
  let now = 1000, n = 0, release;
  Object.defineProperty(s, 'library', { value: { games: [{ id: 'a', title: 'Jeu' }] } });
  Object.assign(s, { launching: new Map(), clock: () => now, platform: 'linux', linuxGameOut: {} });
  s._launchNow = () => { n++; return new Promise(r => { release = r; }); };
  const first = s.launch('a', 0, 'play');
  await flush();
  assert.match((await s.launch('a', 0, 'play')).message, /déjà en train de démarrer/);
  release({ ok: true });
  await first;
  assert.match((await s.launch('a', 0, 'play')).message, /déjà/);
  assert.equal(n, 1);
  now += 16000;
  const again = s.launch('a', 0, 'play');
  release({ ok: true });
  await again;
  assert.equal(n, 2);
});

// ---------- mises à jour du système ----------
function fakeExec(table) {
  const calls = [];
  const exec = async (file, args) => {
    const line = [file].concat(args).join(' ');
    calls.push(line);
    const hit = table[line];
    if (hit === undefined) return { code: 1, stdout: '', stderr: '' };
    return Object.assign({ code: 0, stdout: '', stderr: '' }, hit);
  };
  return { exec, calls };
}

test('1.2.13 système : GLF-OS, une mise à jour installée en arrière-plan demande un redémarrage', async () => {
  const t = {
    'test -e /run/booted-system': {},
    'readlink -f /nix/var/nix/profiles/system': { stdout: '/nix/store/new\n' },
    'readlink -f /run/booted-system': { stdout: '/nix/store/old\n' },
    'readlink -f /run/current-system': { stdout: '/nix/store/old\n' }
  };
  const r = await sysupdate.check({ platform: 'linux', exec: fakeExec(t).exec });
  assert.deepEqual([r.system, r.restart], ['nixos', true]);
  t['readlink -f /nix/var/nix/profiles/system'] = { stdout: '/nix/store/old\n' };
  assert.equal((await sysupdate.check({ platform: 'linux', exec: fakeExec(t).exec })).restart, false);
});

test('1.2.13 système : Bazzite, CachyOS et Windows ; lecture seule', async () => {
  const bazzite = fakeExec({ 'test -e /run/ostree-booted': {}, 'rpm-ostree status --json': { stdout: JSON.stringify({ deployments: [{ booted: false, checksum: 'abc' }, { booted: true }] }) } });
  assert.equal((await sysupdate.check({ platform: 'linux', exec: bazzite.exec })).restart, true);
  const cachy = fakeExec({ 'test -e /usr/bin/pacman': {}, 'uname -r': { stdout: '6.12-cachyos\n' }, 'test -e /usr/lib/modules/6.12-cachyos': {}, 'checkupdates ': {} , 'checkupdates': { stdout: 'a 1 -> 2\nb 1 -> 2\n' } });
  assert.deepEqual(await sysupdate.check({ platform: 'linux', exec: cachy.exec }), { system: 'arch', restart: false, available: 2, id: '' });
  const win = fakeExec({ ['reg.exe query ' + sysupdate.WIN_KEY]: {} });
  assert.equal((await sysupdate.check({ platform: 'win32', exec: win.exec })).restart, true);
  for (const line of bazzite.calls.concat(cachy.calls, win.calls)) assert.ok(!/^(sudo|pkexec|systemctl|shutdown)|\b(upgrade|install)\b| -Sy/.test(line), line);
});
