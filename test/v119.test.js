'use strict';
// 1.1.9 : les vieux raccourcis des versions zip (souvent nommés « Electron ») ne prennent plus la place du logo d'Omni. Windows simulé.
const test = require('node:test');
const assert = require('node:assert');
const zipshortcut = require('../src/core/zipshortcut');
const win = require('path').win32;

function fakeWin(files) {
  const store = new Map(Object.entries(files));
  const writes = [], removed = [];
  const low = f => String(f).toLowerCase();
  const find = f => [...store.keys()].find(k => low(k) === low(f));
  return {
    writes, removed, store,
    fs: {
      existsSync: f => !!find(f),
      readdirSync: d => { const n = [...store.keys()].filter(k => low(win.dirname(k)) === low(d)).map(k => win.basename(k)); if (!n.length) throw new Error('ENOENT'); return n; },
      unlinkSync: f => { removed.push(f); store.delete(find(f)); }
    },
    shell: {
      readShortcutLink: f => store.get(find(f)),
      writeShortcutLink: (f, mode, link) => { writes.push({ f, mode, link }); store.set(find(f) || f, link); return true; }
    }
  };
}
const APPDATA = 'C:\\Users\\a\\AppData\\Roaming';
const DESKTOP = 'C:\\Users\\a\\Desktop';
const START = win.join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const BAR = win.join(APPDATA, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
const EXE = 'C:\\Users\\a\\AppData\\Local\\Programs\\Omni Gaming\\Omni Gaming.exe';
const OLD = 'C:\\Users\\a\\Desktop\\OmniGaming-1.1.3\\node_modules\\electron\\dist\\electron.exe';
const stale = { target: OLD, appUserModelId: 'fr.omnigaming.app' };
const replacement = zipshortcut.installedOptions(EXE, 'C:\\ico\\omni-icon.ico');

test('1.1.9 : le raccourci « Electron » est retiré du menu Démarrer et du bureau, même si son dossier existe encore', () => {
  const w = fakeWin({ [win.join(START, 'Electron.lnk')]: stale, [win.join(DESKTOP, 'Electron.lnk')]: stale, [OLD]: {} });
  const done = zipshortcut.sweep({ appData: APPDATA, desktop: DESKTOP, replacement }, w);
  assert.strictEqual(w.removed.length, 2);
  assert.strictEqual(done.length, 2);
  assert.match(done[0], /« Electron » \(menu Démarrer\) retiré/);
});

test('1.1.9 : épinglé à la barre, il est réparé (pas supprimé) pour ouvrir le programme installé', () => {
  const w = fakeWin({ [win.join(BAR, 'Electron.lnk')]: stale });
  zipshortcut.sweep({ appData: APPDATA, desktop: DESKTOP, replacement }, w);
  assert.deepStrictEqual(w.removed, []);
  assert.strictEqual(w.writes[0].link.target, EXE);
  assert.strictEqual(w.writes[0].link.appUserModelId, 'fr.omnigaming.app');
});

test('1.1.9 : les autres raccourcis ne sont jamais touchés', () => {
  const w = fakeWin({
    [win.join(START, 'Electron autre appli.lnk')]: { target: OLD, appUserModelId: 'autre.appli' },
    [win.join(START, 'Omni Gaming.lnk')]: { target: EXE, appUserModelId: 'fr.omnigaming.app' },
    [win.join(START, 'Omni Gaming (zip).lnk')]: { target: OLD, appUserModelId: 'fr.omnigaming.app.zip' },
    [win.join(DESKTOP, 'Jeu.lnk')]: { target: 'D:\\jeu.exe' }, [OLD]: {}
  });
  assert.deepStrictEqual(zipshortcut.sweep({ appData: APPDATA, desktop: DESKTOP, replacement }, w), []);
  assert.deepStrictEqual(w.removed, []);
});

test('1.1.9 : un raccourci zip cassé est retiré ; dossiers absents et raccourci illisible ne gênent pas', () => {
  const w = fakeWin({ [win.join(START, 'Omni Gaming (zip).lnk')]: { target: OLD, appUserModelId: 'fr.omnigaming.app.zip' }, [win.join(START, 'Abîmé.lnk')]: stale });
  w.shell.readShortcutLink = (orig => f => { if (/Abîmé/.test(f)) throw new Error('illisible'); return orig(f); })(w.shell.readShortcutLink);
  const done = zipshortcut.sweep({ appData: APPDATA, desktop: '', replacement: null }, w);
  assert.strictEqual(done.length, 1);
  assert.strictEqual(w.removed.length, 1);
});
