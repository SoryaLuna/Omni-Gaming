// 1.1.3 : désinstaller un jeu depuis Omni sans son launcher (désinstalleur de Windows, Corbeille, Aurelia).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('../src/core/desinstall');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

test('1.1.3 désinstalleur : ligne du registre lue sans interpréteur de commandes', () => {
  assert.deepEqual(D.parseUninstall('"C:\\Jeux\\X\\unins000.exe" /SILENT'), { file: 'C:\\Jeux\\X\\unins000.exe', rest: '/SILENT' });
  assert.deepEqual(D.parseUninstall('C:\\Program Files\\Jeu\\Uninstall.exe -u "a b"'), { file: 'C:\\Program Files\\Jeu\\Uninstall.exe', rest: '-u "a b"' });
  assert.deepEqual(D.parseUninstall('MsiExec.exe /I{12345678-1234-1234-1234-123456789ABC}'), { file: 'msiexec.exe', rest: '/x {12345678-1234-1234-1234-123456789ABC}' });
  for (const bad of ['', 'cmd.exe /c del x', '"C:\\Windows\\System32\\cmd.exe" /c x', '"C:\\a\\powershell.exe" -c x', 'rundll32.exe x,y', 'uninstall', 'x.exe', 'MsiExec.exe /X']) assert.equal(D.parseUninstall(bad), null, bad);
});

test('1.1.3 désinstalleur : trouvé par le dossier du jeu, jamais par le seul nom', () => {
  const entries = [
    { DisplayName: 'Jeu', InstallLocation: '', UninstallString: '"C:\\Autre\\unins000.exe"' },
    { DisplayName: 'Jeu', InstallLocation: 'D:\\Jeux\\Jeu\\', UninstallString: '"D:\\Jeux\\Jeu\\unins000.exe"' }
  ];
  assert.equal(D.matchEntry(entries, { installPath: 'd:\\jeux\\jeu', title: 'Jeu' }), entries[1]);
  assert.equal(D.matchEntry(entries, { installPath: 'E:\\Ailleurs\\Jeu', title: 'Jeu' }), null);
  const two = [{ DisplayName: 'DirectX', InstallLocation: 'D:\\J', UninstallString: '"D:\\J\\a.exe"' }, { DisplayName: 'Outil', InstallLocation: 'D:\\J', UninstallString: '"D:\\J\\b.exe"' }];
  assert.equal(D.matchEntry(two, { installPath: 'D:\\J', title: 'Autre chose' }), null, 'deux candidats et aucun au bon nom : on ne choisit pas');
});

test('1.1.3 Corbeille : les dossiers partagés ou du système sont refusés', () => {
  const env = { USERPROFILE: 'C:\\Users\\a', ProgramFiles: 'C:\\Program Files', SystemRoot: 'C:\\Windows' };
  const ok = (d, o) => D.safeTrashFolder(d, Object.assign({ title: 'Hades', env }, o)).ok;
  assert.equal(ok('D:\\Jeux\\Hades'), true);
  assert.equal(ok('D:\\Hades'), true, 'à la racine seulement si le dossier porte le nom du jeu');
  for (const bad of ['D:\\', 'D:\\Divers', 'D:\\Jeux\\steamapps\\common', 'C:\\Program Files', 'C:\\Users\\a', 'C:\\Users\\a\\Desktop', 'C:\\Windows\\System32',
    'C:\\Program Files\\WindowsApps\\x', 'D:\\Jeux\\..\\Windows', '\\\\serveur\\partage\\Hades', '/home/a/Hades']) assert.equal(ok(bad), false, bad);
  assert.equal(ok('D:\\Jeux\\Hades', { otherPaths: ['D:\\Jeux\\Hades\\Extension'] }), false, 'contient un autre jeu');
  assert.equal(ok('D:\\Jeux\\Saga\\Hades', { otherPaths: ['D:\\Jeux\\Saga'] }), false, 'est dans le dossier d\'un autre jeu');
});

test('1.1.3 désinstalleur : le chemin reste un simple texte dans PowerShell (apostrophes doublées)', () => {
  const s = D.startScript({ file: 'D:\\Jeux\\L\'île ‘x’\\u.exe', rest: '/S' });
  assert.match(s, /Start-Process -FilePath 'D:\\Jeux\\L''île ‘‘x’’\\u\.exe' -ArgumentList '\/S'/);
});

async function make(extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-des-'));
  const s = new Service(Object.assign({ libraryFile: new JsonFile(path.join(dir, 'l.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 's.json'), () => ({})), platform: 'win32', env: { 'ProgramFiles(x86)': 'C:\\PF86' }, log: () => {}, emit: () => {}, openExternal: async () => {} }, extra));
  await s.init();
  return s;
}
function add(s, title, launcher, installPath, externalId) {
  lib.upsert(s.library, { title, launcher, externalId: externalId || title, installed: true, installPath });
  return s.library.games.find(g => g.title === title);
}
function fakeWin(present, entries) {
  const done = { exec: [], trash: [] };
  return {
    done,
    exec: async (file, args) => {
      done.exec.push([file, args]);
      const script = Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
      return /Get-ItemProperty/.test(script) ? { code: 0, stdout: JSON.stringify(entries || []), stderr: '' } : { code: 0, stdout: '', stderr: '', script };
    },
    exists: async p => present.includes(p),
    trash: async p => { done.trash.push(p); }
  };
}

test('1.1.3 jeu sans désinstalleur : Corbeille après confirmation, et le jeu repasse à « à installer »', async () => {
  const w = fakeWin(['D:\\Jeux\\Alpha'], []);
  const s = await make({ winUninstall: w });
  const g = add(s, 'Alpha', 'Ubisoft', 'D:\\Jeux\\Alpha');
  const plan = await s.uninstallPlan(g.id, 0);
  assert.equal(plan.kind, 'trash');
  assert.equal(plan.path, 'D:\\Jeux\\Alpha');
  const direct = await s.uninstall(g.id, 0);
  assert.equal(direct.ok, false, 'sans confirmation du genre montré, rien n\'est supprimé');
  assert.equal(w.done.trash.length, 0);
  const r = await s.uninstall(g.id, 0, 'trash');
  assert.equal(r.ok, true);
  assert.deepEqual(w.done.trash, ['D:\\Jeux\\Alpha']);
  assert.equal(g.sources[0].installed, false);
});

test('1.1.3 jeu avec désinstalleur : il est ouvert, rien d\'autre n\'est supprimé', async () => {
  const w = fakeWin(['D:\\Jeux\\Beta', 'D:\\Jeux\\Beta\\unins000.exe'], [{ DisplayName: 'Beta', InstallLocation: 'D:\\Jeux\\Beta', UninstallString: '"D:\\Jeux\\Beta\\unins000.exe"' }]);
  const s = await make({ winUninstall: w });
  const g = add(s, 'Beta', 'GOG', 'D:\\Jeux\\Beta');
  const plan = await s.uninstallPlan(g.id, 0);
  assert.equal(plan.kind, 'uninstaller');
  assert.equal(plan.cmd, undefined, 'la commande ne part pas vers l\'interface');
  assert.equal((await s.uninstall(g.id, 0, 'trash')).ok, false, 'le genre confirmé doit être le bon');
  const r = await s.uninstall(g.id, 0, 'uninstaller');
  assert.equal(r.ok, true);
  const script = Buffer.from(w.done.exec[w.done.exec.length - 1][1].slice(-1)[0], 'base64').toString('utf16le');
  assert.match(script, /Start-Process -FilePath 'D:\\Jeux\\Beta\\unins000\.exe'/);
  assert.equal(w.done.trash.length, 0);
  assert.equal(g.sources[0].installed, true, 'pas avant que le désinstalleur ait fini');
});

test('1.1.3 jeu Steam sans le programme Steam : Aurelia désinstalle', async () => {
  const gone = [];
  const s = await make({ winUninstall: fakeWin([], []), steamdl: { toolReady: async () => true, aurelia: { status: async () => ({ loggedIn: true }), uninstall: async id => gone.push(id) } } });
  s._steamDir = async () => null;
  const g = add(s, 'Gamma', 'Steam', 'D:\\SteamLibrary\\steamapps\\common\\Gamma', '620');
  assert.equal((await s.uninstallPlan(g.id, 0)).kind, 'aurelia');
  const r = await s.uninstall(g.id, 0, 'aurelia');
  assert.equal(r.ok, true);
  assert.deepEqual(gone, ['620']);
  assert.equal(g.sources[0].installed, false);
});

test('1.1.3 jeu Steam avec le programme Steam : comme avant', async () => {
  const opened = [];
  const s = await make({ winUninstall: fakeWin(['C:\\Steam\\steam.exe'], []), openExternal: async u => opened.push(u) });
  s._steamDir = async () => 'C:\\Steam';
  const g = add(s, 'Delta', 'Steam', 'C:\\Steam\\steamapps\\common\\Delta', '70');
  assert.equal((await s.uninstallPlan(g.id, 0)).kind, 'steam');
  assert.equal((await s.uninstall(g.id, 0)).ok, true);
  assert.deepEqual(opened, ['steam://uninstall/70']);
});
