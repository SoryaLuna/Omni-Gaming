'use strict';
// 1.1.7 : icône de la barre des tâches (version zip), roue à la manette, pop-ups des pages de discussion, page Social en console.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Z = require('../src/core/zipshortcut');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// Un faux Windows : des fichiers en mémoire et les deux fonctions de raccourci d'Electron.
function fakeWindows(links, others) {
  const files = new Map(Object.entries(links || {}));
  for (const f of others || []) files.set(f, null);
  return {
    files,
    fs: { existsSync: f => files.has(f), mkdirSync: () => {}, unlinkSync: f => files.delete(f) },
    shell: {
      writeShortcutLink: (f, op, o) => { assert.ok(op === 'create' || op === 'replace'); files.set(f, o); return true; },
      readShortcutLink: f => files.get(f)
    }
  };
}
const OPTS = {
  appData: 'C:\\Users\\Marie\\AppData\\Roaming',
  localAppData: 'C:\\Users\\Marie\\AppData\\Local',
  execPath: 'C:\\Omni Gaming\\node_modules\\electron\\dist\\electron.exe',
  appPath: 'C:\\Omni Gaming',
  iconFile: 'C:\\Omni Gaming\\src\\assets\\icon.ico'
};
const PROGRAMS = 'C:\\Users\\Marie\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\';
const leftover = { target: OPTS.execPath, args: '', appUserModelId: 'fr.omnigaming.app' };

test('1.1.7 : le raccourci de la version zip porte le logo d\'Omni et les valeurs qu\'Electron attend (il ne le réécrit pas)', () => {
  const w = fakeWindows();
  Z.prepare(OPTS, w);
  const link = w.files.get(PROGRAMS + 'Omni Gaming (zip).lnk');
  assert.strictEqual(link.icon, OPTS.iconFile);
  assert.strictEqual(link.target, OPTS.execPath);
  assert.strictEqual(link.cwd, 'C:\\Omni Gaming\\node_modules\\electron\\dist');
  assert.strictEqual(link.appUserModelId, 'fr.omnigaming.app.zip');
  assert.match(link.toastActivatorClsid, /^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/);
  assert.strictEqual(link.args, '"C:\\Omni Gaming"');
  Z.prepare(OPTS, w);   // deuxième lancement : remplacé, pas en double
  assert.strictEqual(w.files.size, 1);
});

test('1.1.7 : l\'ancien « Omni Gaming.lnk » au logo Electron est retiré, ou rendu à la version installée ; un autre raccourci n\'est pas touché', () => {
  let w = fakeWindows({ [PROGRAMS + 'Omni Gaming.lnk']: leftover });
  Z.prepare(OPTS, w);
  assert.ok(!w.files.has(PROGRAMS + 'Omni Gaming.lnk'));

  const exe = 'C:\\Users\\Marie\\AppData\\Local\\Programs\\Omni Gaming\\Omni Gaming.exe';
  w = fakeWindows({ [PROGRAMS + 'Omni Gaming.lnk']: leftover }, [exe]);
  Z.prepare(OPTS, w);
  assert.strictEqual(w.files.get(PROGRAMS + 'Omni Gaming.lnk').target, exe);
  assert.strictEqual(w.files.get(PROGRAMS + 'Omni Gaming.lnk').appUserModelId, 'fr.omnigaming.app');

  const real = { target: exe, args: '', appUserModelId: 'fr.omnigaming.app' };
  w = fakeWindows({ [PROGRAMS + 'Omni Gaming.lnk']: real });
  Z.prepare(OPTS, w);
  assert.strictEqual(w.files.get(PROGRAMS + 'Omni Gaming.lnk'), real);
  assert.strictEqual(Z.isLeftover(null), false);
});

test('1.1.7 : main.js ne prépare ce raccourci que pour la version zip sous Windows, et le démarrage avec Windows garde son nom', () => {
  const main = read('src/main.js');
  assert.match(main, /const ZIP_WIN = process\.platform === 'win32' && app\.isPackaged === false;/);
  assert.match(main, /if \(ZIP_WIN\) \{\s*try \{\s*const done = zipshortcut\.prepare/);
  assert.ok(main.indexOf('zipshortcut.prepare') < main.indexOf('await tools.init()'), 'avant toute notification');
  assert.strictEqual((main.match(/setLoginItemSettings\(\{ openAtLogin: \w+, name: 'fr\.omnigaming\.app'/g) || []).length, 2);
});

test('1.1.7 : avec le pop-up des messages, une page de discussion ouverte n\'est plus fermée ; sans pop-up, « Rester ouvert » décide', () => {
  const { chatKeptOpen } = require('../src/shop-view');
  for (const id of ['discord', 'element', 'soc-steam']) {
    assert.strictEqual(chatKeptOpen({ msgPopup: true }, id), true, id);
    assert.strictEqual(chatKeptOpen({ msgPopup: false }, id), false, id);
  }
  assert.strictEqual(chatKeptOpen({ msgPopup: false, steamChatKeepOpen: true }, 'soc-steam'), true);
  assert.strictEqual(chatKeptOpen({ msgPopup: false, discordKeepOpen: true }, 'discord'), true);
  assert.strictEqual(chatKeptOpen(null, 'discord'), false);
  assert.match(read('src/main.js'), /getKeepOpen: \(id\) => chatKeptOpen\(service && service\.settings, id\)/);
});

test('1.1.7 : page Social, les deux barres de réglages sont dans un seul bloc (plus de chevauchement)', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /chatBars\(dbar, \.\.\.Object\.values\(keepBars\)\)/);
  assert.match(app, /chatBars\(dbar, kbar\)/);
  for (const f of ['src/renderer/pages.css', 'src/renderer/studio.css']) {
    assert.ok(!/\.shop-page(:has\(#shop-tabs\))?>\.discord-bar/.test(read(f)), f);
  }
});

test('1.1.7 : roue à la manette, cadre visible, rangées du clavier, liste des roues et vrai clavier', () => {
  const omni = read('src/renderer/roue/omni.js'), css = read('src/renderer/roue/omni.css'), host = read('src/renderer/roue-host.js');
  assert.match(css, /html\.omni-console :focus:not\(dialog\), html\.omni-pad :focus:not\(dialog\) \{ outline:/);
  assert.match(omni, /if \(box\.id === 'omni-kb'\) \{ moveKb\(box, dx, dy\); return; \}/);
  assert.match(omni, /el\.tabIndex = 0; el\.setAttribute\('role', 'button'\)/);   // 1.1.8 : les boutons de la roue sont ceux du bureau
  assert.match(omni, /R\.tell\('kb', \{ on: true \}\)/);
  assert.match(omni, /R\.tell\('kb', \{ on: false \}\)/);
  assert.match(host, /send\(\{ t: 'type', key: e\.key, shift: e\.shiftKey \}\)/);
  assert.match(host, /pad: \(k\) => \{ grab\(\); return send\(\{ t: 'pad', k \}\); \}/);
});
