'use strict';
// 1.1.4 (demandé) : « tout supprimer » : ce qui est coché est copié et vérifié avant toute suppression ; désinstallation complète.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const M = require('../src/core/selfmanage');
const steam = require('../src/core/steamshortcut');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function put(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text || 'x'); }
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-purge-'));
  const userData = path.join(root, 'AppData', 'Omni Gaming');
  const documentsDir = path.join(root, 'Documents');
  const desktopDir = path.join(root, 'Bureau');
  fs.mkdirSync(desktopDir);
  fs.mkdirSync(userData, { recursive: true });
  const omni = path.join(documentsDir, 'Omni');
  put(path.join(omni, 'Mes Données', 'bibliotheque.json'), '{"games":[1]}');
  put(path.join(omni, 'Mes Données', 'reglages.json'), '{}');
  put(path.join(omni, 'Sauvegarde jeux', 'Jeu', 'a.sav'), 'partie');
  put(path.join(omni, 'Roue Des choix', 'Sauvegarde', 'r.json'), 'roue');
  put(path.join(userData, 'gog', 'auth.json'), 'secret');
  return { root, userData, documentsDir, desktopDir, omni };
}
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

test('tout coché : copie sur le Bureau, sans les connexions, et rien n\'est écrasé la fois suivante', () => {
  const w = world();
  assert.deepStrictEqual(M.KEEP.filter(k => M.keepSources(w)[k]), ['library', 'saves', 'wheels']);
  const r = M.keepData(Object.assign({ keep: M.KEEP }, w));
  assert.deepStrictEqual([r.ok, r.where, path.basename(r.folder)], [true, 'desktop', 'Omni Gaming données']);
  assert.deepStrictEqual(walk(r.folder).map(f => path.relative(r.folder, f).split(path.sep).join('/')).sort(),
    ['Bibliothèque et réglages/bibliotheque.json', 'Bibliothèque et réglages/reglages.json', 'Roue Des choix/Sauvegarde/r.json', 'Sauvegarde jeux/Jeu/a.sav']);
  const again = M.keepData(Object.assign({ keep: ['wheels'] }, w));
  assert.strictEqual(path.basename(again.folder), 'Omni Gaming données (2)');
  assert.deepStrictEqual(M.keepData(Object.assign({ keep: [] }, w)), { ok: true, folder: '', where: '' });
});

test('Bureau impossible : la copie va dans Documents ; les deux impossibles : « ok » faux et rien ne reste à moitié', () => {
  const w = world();
  const onDesktop = f => String(f).startsWith(w.desktopDir + path.sep);
  const noDesktop = Object.assign({}, fs, { copyFileSync: (a, b) => { if (onDesktop(b)) throw new Error('refusé'); return fs.copyFileSync(a, b); } });
  const r = M.keepData(Object.assign({ keep: M.KEEP, fsx: noDesktop }, w));
  assert.deepStrictEqual([r.ok, r.where], [true, 'documents']);
  assert.deepStrictEqual(fs.readdirSync(w.desktopDir), [], 'la copie commencée est retirée');
  const short = Object.assign({}, fs, { copyFileSync: (a, b) => { fs.copyFileSync(a, b); fs.truncateSync(b, 1); } });   // copie incomplète
  const bad = M.keepData(Object.assign({ keep: ['saves'], fsx: short }, w));
  assert.strictEqual(bad.ok, false);
  assert.deepStrictEqual(fs.readdirSync(w.desktopDir), []);
});

test('après la suppression : « Omni » disparaît s\'il est vide, reste si la personne y a mis autre chose', { skip: process.platform !== 'linux' }, () => {
  for (const extra of [false, true]) {
    const w = world();
    if (extra) put(path.join(w.omni, 'mes notes.txt'), 'à moi');
    const paths = M.fullRemovalPaths({ userData: w.userData, documentsDir: w.documentsDir, platform: 'linux', env: {}, home: w.root });
    const cmd = M.cleanupCommand({ platform: 'linux', pid: 999999999, paths, emptyDirs: M.emptyAfter(w.documentsDir) });
    assert.strictEqual(spawnSync(cmd.file, cmd.args, { cwd: w.root }).status, 0);
    assert.strictEqual(fs.existsSync(w.userData), false);
    assert.strictEqual(fs.existsSync(w.omni), extra);
    assert.strictEqual(fs.existsSync(w.documentsDir), true);
  }
});

test('Windows : désinstalleur silencieux, restes du registre, dossier vide seulement', () => {
  const cmd = M.cleanupCommand({ platform: 'win32', pid: 7, paths: ['C:\\x\\Omni Gaming'], uninstaller: 'C:\\P\\Uninstall Omni Gaming.exe', silent: true, emptyDirs: ['C:\\x\\Documents\\Omni'] });
  assert.strictEqual(cmd.wait, true);
  assert.ok(cmd.args.join(' ').length < 30000, 'ligne de commande assez courte');
  const script = Buffer.from(/'-EncodedCommand','([A-Za-z0-9+/=]+)'$/.exec(cmd.args[cmd.args.length - 1])[1], 'base64').toString('utf16le');
  assert.match(script, /Start-Process -FilePath 'C:\\P\\Uninstall Omni Gaming\.exe' -ArgumentList '\/S'/);
  assert.match(script, /Notifications\\Settings\\fr\.omnigaming\.app/);
  assert.match(script, /-and -not \(Get-ChildItem -LiteralPath 'C:\\x\\Documents\\Omni' -Force\)\) \{ Remove-Item -LiteralPath 'C:\\x\\Documents\\Omni' -Force \}/);
  assert.ok(!/Remove-Item -LiteralPath 'C:\\x\\Documents\\Omni' -Recurse/.test(script));
});

test('raccourcis : seuls ceux qui lancent Omni avec un jeu sont retirés', () => {
  const exe = 'C:\\P\\Omni Gaming\\Omni Gaming.exe';
  assert.ok(M.isOwnShortcut({ target: 'c:\\p\\omni gaming\\omni gaming.exe', args: '--omni-jeu=abc' }, exe));
  assert.ok(!M.isOwnShortcut({ target: exe, args: '' }, exe), 'le raccourci d\'Omni lui-même : le désinstalleur s\'en charge');
  assert.ok(!M.isOwnShortcut({ target: 'C:\\Autre\\jeu.exe', args: '--omni-jeu=abc' }, exe));
  assert.ok(M.isOwnDesktopEntry('[Desktop Entry]\nComment=Omni Gaming\nExec="/a/Omni.AppImage" "--omni-jeu=x"\n'));
  assert.ok(!M.isOwnDesktopEntry('[Desktop Entry]\nComment=Autre\nExec=jeu --omni-jeu=x\n'));
});

test('Steam : seule l\'entrée « Omni Gaming » de ce programme est retirée, les autres jeux restent', () => {
  const S = s => Buffer.from(s);
  const other = [0, S('0'), [[1, S('AppName'), S('Mon émulateur')], [1, S('Exe'), S('"C:\\emu.exe"')]]];
  const start = steam.build([[0, S('shortcuts'), [other]]]);
  const added = steam.addOmni(start, { exe: 'C:\\P\\Omni Gaming.exe', dir: 'C:\\P', options: '' });
  assert.strictEqual(steam.removeOmni(added, 'C:\\ailleurs\\Omni Gaming.exe'), null);
  assert.deepStrictEqual(steam.removeOmni(added, 'c:\\p\\omni gaming.exe'), start);
  assert.strictEqual(steam.removeOmni(start, 'C:\\P\\Omni Gaming.exe'), null);
  assert.strictEqual(steam.removeOmni(null, 'x'), null);
});

test('la copie passe avant toute suppression, et une fenêtre de confirmation n\'efface plus la suivante', () => {
  const main = read('src/main.js');
  const at = main.indexOf('on(\'omniUninstall\'');
  const body = main.slice(at, main.indexOf('on(\'omniReinstall\'', at));
  for (const later of ['shell.trashItem', 'removeOwnShortcuts()', 'fullRemovalPaths', 'cleanupCommand']) assert.ok(body.indexOf('keepData') < body.indexOf(later), later);
  assert.match(read('src/renderer/app.js'), /if \(overlay\.parentNode === root\) \{/);
});
