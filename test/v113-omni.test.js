// 1.1.3 : remise à zéro, désinstallation et réinstallation d'Omni. Les jeux, leurs sauvegardes et les roues ne sont jamais supprimés.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const M = require('../src/core/selfmanage');

function put(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text || 'x'); }
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-reset-'));
  const appData = path.join(root, 'AppData');
  const userData = path.join(appData, 'Omni Gaming');
  const documentsDir = path.join(root, 'Documents');
  const omni = path.join(documentsDir, 'Omni');
  const files = {
    lib: path.join(omni, 'Mes Données', 'bibliotheque.json'), settings: path.join(omni, 'Mes Données', 'reglages.json'),
    save: path.join(omni, 'Sauvegarde jeux', 'Jeu', 'a.sav'), wheel: path.join(omni, 'Roue Des choix', 'Sauvegarde', 'r.json'),
    token: path.join(userData, 'gog', 'auth.json'), cookies: path.join(userData, 'Partitions', 'steam', 'Cookies'), tool: path.join(userData, 'donnees', 'outils', 'x.exe'),
    old: path.join(appData, 'Ma Ludotheque', 'donnees', 'bibliotheque.json'), lock: path.join(userData, 'lockfile')
  };
  for (const f of Object.values(files)) put(f, f.endsWith('bibliotheque.json') ? '{"games":[1]}' : 'x');
  return { root, appData, userData, documentsDir, omni, files };
}

test('1.1.3 remise à zéro : données et connexions effacées, copie de la bibliothèque, sauvegardes et roues gardées', () => {
  const w = world();
  M.requestReset(w.userData);
  assert.equal(M.takeReset(w.userData), true);
  assert.equal(M.takeReset(w.userData), false, 'la demande ne sert qu\'une fois');
  const r = M.applyReset({ userData: w.userData, appData: w.appData, documentsDir: w.documentsDir, now: () => new Date(2026, 11, 22, 10, 5, 0) });
  assert.equal(r.done, true);
  assert.deepEqual(r.errors, []);
  for (const gone of ['lib', 'settings', 'token', 'cookies', 'tool', 'old']) assert.equal(fs.existsSync(w.files[gone]), false, gone);
  for (const kept of ['save', 'wheel', 'lock']) assert.equal(fs.existsSync(w.files[kept]), true, kept);
  assert.equal(fs.readFileSync(path.join(r.copy, 'bibliotheque.json'), 'utf8'), '{"games":[1]}');
  assert.equal(require('../src/core/datadir').pickUserDataDir(w.appData, fs.existsSync), w.userData, 'même dossier d\'application au démarrage suivant');
});

test('1.1.3 remise à zéro : sans copie possible, rien n\'est effacé', () => {
  const w = world();
  const fsx = Object.assign({}, fs, { copyFileSync: () => { throw new Error('disque plein'); } });
  const r = M.applyReset({ userData: w.userData, appData: w.appData, documentsDir: w.documentsDir, fsx });
  assert.equal(r.done, false);
  for (const f of Object.values(w.files)) assert.equal(fs.existsSync(f), true, f);
});

test('1.1.3 réinstaller à zéro : annuler l\'installateur n\'efface rien', () => {
  const w = world();
  M.requestReset(w.userData, fs, '111');
  assert.equal(M.takeReset(w.userData, fs, '111'), false, 'même installation');
  M.requestReset(w.userData, fs, '111');
  assert.equal(M.takeReset(w.userData, fs, '222'), true, 'Omni a été réinstallé');
});

test('1.1.3 désinstaller en supprimant tout : jamais un dossier entier de Windows ni ceux de la personne', () => {
  const P = path;
  const list = M.fullRemovalPaths({ userData: '/h/.config/Omni Gaming', appData: '/h/.config', documentsDir: '/h/Documents', platform: 'linux', env: {}, home: '/h' });
  assert.ok(list.includes(P.join('/h/Documents', 'Omni', 'Mes Données')));
  assert.ok(list.includes('/h/.local/share/omni-gaming') && list.includes('/h/.config/autostart/omni-gaming.desktop'));
  // 1.1.4 (demandé) : sauvegardes et roues partent aussi, mais seulement après la copie de ce qui est coché (voir v114-desinstallation).
  assert.ok(list.includes(P.join('/h/Documents', 'Omni', 'Sauvegarde jeux')) && list.includes(P.join('/h/Documents', 'Omni', 'Roue Des choix')));
  for (const p of list) assert.ok(p !== '/h/Documents/Omni' && p !== '/h/Documents' && p !== '/h/.config' && p !== '/h', p);
});

test('1.1.3 nettoyage après fermeture : les chemins restent de simples arguments', () => {
  const win = M.cleanupCommand({ platform: 'win32', pid: 42, paths: ['C:\\Users\\l\'ami\\AppData\\Roaming\\Omni Gaming'], uninstaller: 'C:\\P\\Uninstall Omni Gaming.exe' });
  // 1.1.4 : un premier PowerShell lance le second (Start-Process), qui reçoit le nettoyage encodé.
  const script = Buffer.from(/'-EncodedCommand','([A-Za-z0-9+/=]+)'$/.exec(win.args[win.args.length - 1])[1], 'base64').toString('utf16le');
  assert.match(script, /Wait-Process -Id 42/);
  assert.match(script, /Remove-Item -LiteralPath 'C:\\Users\\l''ami\\AppData\\Roaming\\Omni Gaming' -Recurse -Force/);
  assert.ok(script.indexOf('Remove-Item') < script.indexOf('Start-Process'), 'le désinstalleur vient après');
  if (process.platform !== 'linux') return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-clean-'));
  const doomed = path.join(root, 'a $(touch piege) `b`');
  put(path.join(doomed, 'f'));
  put(path.join(root, 'garde'));
  const cmd = M.cleanupCommand({ platform: 'linux', pid: 999999999, paths: [doomed] });
  const r = spawnSync(cmd.file, cmd.args, { cwd: root });
  assert.equal(r.status, 0);
  assert.equal(fs.existsSync(doomed), false);
  assert.equal(fs.existsSync(path.join(root, 'garde')), true);
  assert.equal(fs.existsSync(path.join(root, 'piege')), false, 'rien n\'est interprété');
});

test('1.1.3 réinstaller : seul un installateur d\'Omni est accepté ; la page et le programme sont branchés', () => {
  assert.equal(M.isOmniInstaller('C:\\x\\OmniGaming-1.2.0-installateur.exe'), true);
  assert.equal(M.isOmniInstaller('C:\\x\\OmniGaming-1.2.0-installateur (1).exe'), true);
  assert.equal(M.isOmniInstaller('C:\\x\\autre.exe'), false);
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const main = read('src/main.js'), preload = read('src/preload.js'), app = read('src/renderer/app.js');
  for (const n of ['omniInfo', 'omniReset', 'omniUninstall', 'omniReinstall', 'uninstallPlan']) {
    assert.ok(preload.includes('\'' + n + '\''), n);
    assert.ok(main.includes('on(\'' + n + '\''), n);
  }
  assert.ok(main.indexOf('applyPendingReset();') < main.indexOf('app.on(\'session-created\''), 'avant toute page');
  assert.match(app, /buildOmniCard\(\)/);
});
