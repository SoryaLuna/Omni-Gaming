'use strict';
// 1.1.8 : logo du .exe dans la barre des tâches ; la roue du mode bureau aussi en mode console ; pavé de la DualSense ; Social ; journal.
// Aucun vrai Windows, aucune vraie manette, aucun vrai réseau : tout est simulé.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { EventEmitter } = require('events');
const zipshortcut = require('../src/core/zipshortcut');
const wintaskbar = require('../src/core/wintaskbar');
const Touch = require('../src/shared/touchpad');
const { ExeUpdater } = require('../src/core/exeupdate');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const win = path.win32;

// ---------- logo dans la barre des tâches ----------

test('1.1.8 logo : le .exe emporte un fichier .ico à côté de lui, sans retirer celui de la fenêtre', () => {
  const build = JSON.parse(read('package.json')).build;
  const extra = build.extraResources.find(e => e.to === 'omni-icon.ico');
  assert.ok(extra, 'omni-icon.ico est livré');
  // electron-builder retire de l'application les fichiers pris en « extraResources » : la source ne doit donc pas être dans src.
  assert.strictEqual(extra.from, 'build/icon.ico');
  assert.ok(fs.readFileSync(path.join(ROOT, 'build/icon.ico')).equals(fs.readFileSync(path.join(ROOT, 'src/assets/icon.ico'))), 'les deux icônes sont identiques');
});

test('1.1.8 logo : Creer-exe.bat essaie de garder l\'icône avant d\'y renoncer', () => {
  const bat = read('windows/Creer-exe.bat');
  const keep = bat.indexOf('signExecutable=false');
  const drop = bat.indexOf('signAndEditExecutable=false');
  assert.ok(keep > 0 && drop > 0 && keep < drop);
});

function fakeWin(files) {
  const store = new Map(Object.entries(files || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const writes = [];
  return {
    writes,
    fs: { existsSync: f => store.has(String(f).toLowerCase()), mkdirSync: () => {} },
    shell: {
      readShortcutLink: f => store.get(String(f).toLowerCase()),
      writeShortcutLink: (f, mode, link) => { writes.push({ f, mode, link }); store.set(String(f).toLowerCase(), link); return true; }
    }
  };
}
const APPDATA = 'C:\\Users\\a\\AppData\\Roaming';
const EXE = 'C:\\Users\\a\\AppData\\Local\\Programs\\Omni Gaming\\Omni Gaming.exe';
const ICO = 'C:\\Users\\a\\AppData\\Local\\Programs\\Omni Gaming\\resources\\omni-icon.ico';
const START = win.join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Omni.lnk');
const DESKTOP = 'C:\\Users\\a\\Desktop';
const args = { appData: APPDATA, desktop: DESKTOP, execPath: EXE, iconFile: ICO, installed: true };

test('1.1.8 raccourcis : celui du menu Démarrer est créé avec le logo, une seule fois ; rien n\'est ajouté au bureau', () => {
  const w = fakeWin({});
  assert.strictEqual(zipshortcut.prepareInstalled(args, w).length, 1);
  assert.strictEqual(w.writes.length, 1);
  assert.strictEqual(w.writes[0].f, START);
  assert.strictEqual(w.writes[0].link.icon, ICO);
  assert.strictEqual(w.writes[0].link.appUserModelId, 'fr.omnigaming.app');
  assert.strictEqual(w.writes[0].link.toastActivatorClsid, zipshortcut.INSTALLED.clsid);
  assert.deepStrictEqual(zipshortcut.prepareInstalled(args, w), [], 'déjà bon : on n\'y retouche pas');
});

test('1.1.8 raccourcis : l\'ancien raccourci du zip est réparé, celui d\'un autre programme est laissé', () => {
  const pinned = win.join(APPDATA, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar', 'Omni Gaming.lnk');
  const desk = win.join(DESKTOP, 'Omni Gaming.lnk');
  const w = fakeWin({
    [pinned]: { target: 'D:\\omni\\node_modules\\electron\\dist\\electron.exe', appUserModelId: 'fr.omnigaming.app' },
    [desk]: { target: 'C:\\Windows\\notepad.exe' }
  });
  zipshortcut.prepareInstalled(args, w);
  assert.deepStrictEqual(w.writes.map(x => x.f).sort(), [START, pinned].sort());
  assert.strictEqual(w.writes.find(x => x.f === pinned).link.target, EXE);
});

test('1.1.8 barre des tâches : le programme installé désigne le fichier .ico', () => {
  const d = wintaskbar.appDetails({ platform: 'win32', packaged: true, execPath: EXE, iconFile: ICO });
  assert.strictEqual(d.appIconPath, ICO);
  assert.strictEqual(wintaskbar.appDetails({ platform: 'win32', packaged: true, execPath: EXE, iconFile: '' }).appIconPath, EXE);
});

// ---------- roue en mode console ----------

test('roue, mode console : depuis la 1.4.5, la maquette validée (grands boutons) ; rien n\'est perdu', () => {
  // La 1.1.8 gardait l'écran du bureau en mode console. La maquette « mode console 2.0 » (validée) range les boutons du bureau :
  // ils restent tous à portée par « Mes choix », « Changer de roue », « Mode soirée » et « Plus ».
  const pre = read('src/renderer/roue/omni-pre.js');
  assert.match(pre, /'omni-desktop'/);
  const css = read('src/renderer/roue/omni.css');
  for (const rule of css.match(/html\.omni-console[^{}]*\{[^{}]*\}/g) || []) {
    if (/\.omni-help/.test(rule)) continue;
    if (/display:\s*none/.test(rule)) assert.match(rule, /^html\.omni-console\.omni-tv/, rule);   // rangé seulement sous la roue à grands boutons
  }
  const js = read('src/renderer/roue/omni.js');
  for (const label of ['Tourner la roue', 'Mes choix', 'Changer de roue', 'Mode soirée', 'Plus']) assert.ok(js.includes("'" + label + "'"), label);
  for (const label of ['Roue', 'Cartes', 'Dé', 'Pièce', 'Tournoi', 'Couper le son', 'Dossiers et roues', 'Stats', 'Historique', 'Réglages', 'Fichier : importer, exporter', 'Aide']) assert.ok(js.includes(label), label);
  assert.match(css, /\.toast \{ bottom: calc\(var\(--sab\)/);
});

// ---------- DualSense sans fil ----------

function fakePad(productId) {
  const features = [];
  let handler = null;
  const dev = { vendorId: 0x054c, productId, opened: false, open: async function () { this.opened = true; },
    addEventListener: (n, f) => { handler = f; }, receiveFeatureReport: async r => features.push(r) };
  return { dev, features, send: (reportId, bytes) => handler({ reportId, data: new DataView(bytes.buffer) }) };
}

test('1.1.8 DualSense : au démarrage on écoute sans changer son mode ; en mode console, le pavé est demandé', async () => {
  const p = fakePad(0x0ce6);
  const c = Touch.connect({ hid: { getDevices: async () => [p.dev], addEventListener() {} } });
  await c.listen();
  assert.deepStrictEqual(p.features, []);
  await c.refresh();
  assert.deepStrictEqual(p.features, [0x05]);
});

test('1.1.8 DualSense : en Bluetooth « rapports complets », la manette reste lue (boutons, sticks, pavé)', async () => {
  const p = fakePad(0x0ce6);
  const nav = { getGamepads: () => [null] };
  const moves = [];
  const c = Touch.connect({ hid: { getDevices: async () => [p.dev], addEventListener() {} }, navigator: nav, onMove: (x, y) => moves.push([x, y]) });
  await c.refresh();
  const d = new Uint8Array(77);
  d[1] = 255; d[2] = 128; d[3] = 128; d[4] = 128;      // stick gauche à droite
  d[8] = 0x28; d[10] = 0x02;                           // croix ; appui sur le pavé
  d[33] = 0x01; d[34] = 100; d[36] = 10;               // un doigt sur le pavé
  p.send(0x31, d);
  const pad = nav.getGamepads().filter(Boolean)[0];
  assert.ok(pad);
  assert.strictEqual(pad.mapping, 'standard');
  assert.deepStrictEqual(pad.buttons.map((b, i) => (b.pressed ? i : null)).filter(x => x !== null), [0, 17]);
  assert.ok(pad.axes[0] > 0.9);
  d[34] = 150;
  p.send(0x31, d);
  assert.deepStrictEqual(moves, [[50, 0]]);
  assert.strictEqual(Touch.parsePad(0x0ce6, 0x01, new DataView(d.buffer)), null, 'en USB, le navigateur la lit lui-même');
});

// ---------- Social, journal ----------

test('1.1.8 Social en console : boutons plus petits, sur cette page seulement', () => {
  assert.match(read('src/renderer/pages.css'), /html\.console\.c-fullpage \.shop-page:has\(#social-tabs\) \.btn\{height:38px/);
});

test('1.1.8 journal : un .exe fabriqué à la main le dit une fois, sans parler d\'erreur', async () => {
  const u = new EventEmitter();
  u.checkForUpdates = async () => { const e = new Error("ENOENT: no such file or directory, open 'C:\\x\\resources\\app-update.yml'"); u.emit('error', e); throw e; };
  const logs = [];
  const up = new ExeUpdater({ autoUpdater: u, isPackaged: true, platform: 'win32', installed: '1.1.8', log: m => logs.push(m), getAuto: () => true });
  await up.check();
  await up.check();
  assert.strictEqual(logs.length, 1, logs.join(' | '));
  assert.doesNotMatch(logs[0], /impossible|erreur|échec/i);
});

test('1.1.8 journal : sans connexion Steam, les succès sont laissés de côté (pas de faux « Steam ne répond pas »)', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v118-'));
  const logs = [];
  let asked = 0;
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { asked++; throw new Error('pas de réseau dans ce test'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0, achDelayMs: 0, achAfterGameMs: -1, emit: () => {}, log: m => logs.push(m)
  });
  await svc.init();
  for (let i = 0; i < 8; i++) lib.upsert(svc.library, { title: 'Jeu ' + i, launcher: 'Steam', externalId: String(100 + i), hours: 2 });
  const r = await svc.refreshAchievements();
  await svc.refreshAchievements();
  assert.strictEqual(r.failed, 0);
  assert.strictEqual(asked, 0);
  assert.strictEqual(logs.filter(l => /mise de côté/.test(l)).length, 1, logs.join(' | '));
  assert.ok(!logs.some(l => /ne répond pas/.test(l)));
});
