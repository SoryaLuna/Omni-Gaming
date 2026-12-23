'use strict';
// 0.40.3 : icône de la barre des tâches Windows (setAppDetails), raccourci de bureau recréé à chaque mise à jour, aide.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { appDetails, APP_ID } = require('../src/core/wintaskbar');

const root = path.join(__dirname, '..');

test('icône : réglages donnés à Windows (identifiant, icône du programme, commande de relance, nom) seulement pour le programme installé', () => {
  const d = appDetails({ platform: 'win32', packaged: true, execPath: 'C:\\Users\\Marie\\AppData\\Local\\Programs\\Omni Gaming\\Omni Gaming.exe' });
  assert.strictEqual(d.appId, 'fr.omnigaming.app');
  assert.strictEqual(d.appIconPath, 'C:\\Users\\Marie\\AppData\\Local\\Programs\\Omni Gaming\\Omni Gaming.exe');
  assert.strictEqual(d.appIconIndex, 0);
  assert.strictEqual(d.relaunchCommand, '"C:\\Users\\Marie\\AppData\\Local\\Programs\\Omni Gaming\\Omni Gaming.exe"');
  assert.strictEqual(d.relaunchDisplayName, 'Omni Gaming');
  assert.strictEqual(appDetails({ platform: 'linux', packaged: true, execPath: '/x' }), null);
  assert.strictEqual(appDetails({ platform: 'win32', packaged: false, execPath: 'C:\\electron.exe' }), null, 'en développement, l\'icône d\'Electron ne doit pas servir');
  assert.strictEqual(appDetails({ platform: 'win32', packaged: true, execPath: '' }), null);
});

test('icône (1.1.6) : lancé par Demarrer.bat, la barre des tâches reçoit le fichier icon.ico d\'Omni, jamais electron.exe', () => {
  const d = appDetails({ platform: 'win32', packaged: false, execPath: 'C:\\Omni\\node_modules\\electron\\dist\\electron.exe', iconFile: 'C:\\Omni\\src\\assets\\icon.ico', launcher: 'C:\\Omni Gaming\\Demarrer.bat' });
  assert.strictEqual(d.appIconPath, 'C:\\Omni\\src\\assets\\icon.ico');
  assert.strictEqual(d.relaunchCommand, '"C:\\Omni Gaming\\Demarrer.bat"');
  assert.strictEqual(d.relaunchDisplayName, 'Omni Gaming');
  assert.ok(!JSON.stringify(d).includes('electron.exe'));
  assert.strictEqual(appDetails({ platform: 'linux', packaged: false, iconFile: '/x.ico' }), null);
  const ico = fs.readFileSync(path.join(root, 'src', 'assets', 'icon.ico'));
  assert.strictEqual(ico.readUInt16LE(2), 1, 'un vrai fichier .ico');
  assert.ok(ico.equals(fs.readFileSync(path.join(root, 'build', 'icon.ico'))), 'le même logo que l\'installateur');
});

test('icône : l\'identifiant est le même que celui d\'electron-builder et de main.js ; relance + nom vont ensemble', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.build.appId, APP_ID);
  const main = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
  assert.ok(main.includes("setAppUserModelId('" + APP_ID + "')"));
  assert.match(main, /win\.setAppDetails\(details\)/);
  const d = appDetails({ platform: 'win32', packaged: true, execPath: 'C:\\a\\b.exe' });
  assert.ok(d.relaunchCommand && d.relaunchDisplayName);
});

test('icône : le raccourci du bureau est recréé à chaque installation (il reprend la nouvelle icône) ; aucune ligne qui efface le cache d\'icônes', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.build.nsis.createDesktopShortcut, 'always');
  assert.strictEqual(pkg.build.nsis.createStartMenuShortcut, true);
  assert.strictEqual(pkg.build.win.icon, 'build/icon.ico');
  assert.ok(!fs.existsSync(path.join(root, 'build', 'installer.nsh')), 'pas de script NSIS personnalisé non vérifié');
  for (const f of ['src/main.js', 'src/core/wintaskbar.js']) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/ie4uinit|iconcache/i.test(t), f + ' ne touche jamais au cache d\'icônes de Windows');
  }
});

test('icône : l\'aide intégrée explique quoi faire quand le logo n\'est pas à jour', () => {
  const h = require('../src/shared/helpdata.js');
  const faq = h.SECTIONS.find(s => s.id === 'faq').items.map(x => x[0]);
  assert.ok(faq.some(q => /logo.*barre des tâches/i.test(q)));
  assert.ok(faq.some(q => /installé.*n'apparaît pas/i.test(q)));
});
