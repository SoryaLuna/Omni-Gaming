'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ps = require('../src/core/playsession');

test('partie : comment reconnaître un jeu (nom du .exe et/ou dossier d\'installation), jamais un dossier trop large', () => {
  assert.deepStrictEqual(ps.watchTarget({ exe: 'E:\\Jeux\\ME\\MassEffect.exe' }), { exe: 'MassEffect.exe', dir: 'E:\\Jeux\\ME' });
  assert.deepStrictEqual(ps.watchTarget({ launcher: 'Steam', installPath: 'D:\\SteamLibrary\\steamapps\\common\\Hades' }), { exe: '', dir: 'D:\\SteamLibrary\\steamapps\\common\\Hades' });
  assert.deepStrictEqual(ps.watchTarget({ exe: 'C:\\g\\a.exe', installPath: 'D:\\Jeux\\Un\\Jeu\\' }), { exe: 'a.exe', dir: 'D:\\Jeux\\Un\\Jeu' });
  assert.strictEqual(ps.watchTarget({ launcher: 'GOG', launchUri: 'goggalaxy://openGameView/11' }), null, 'rien à reconnaître');
  assert.strictEqual(ps.watchTarget(null), null);
  assert.strictEqual(ps.watchTarget({ installPath: 'D:\\Jeux' }), null, 'dossier trop large');
  assert.strictEqual(ps.watchTarget({ installPath: 'C:\\Windows\\System32' }), null);
  assert.strictEqual(ps.watchTarget({ installPath: 'C:\\' }), null);
  assert.strictEqual(ps.watchTarget({ installPath: 'jeux/relatif' }), null, 'chemin relatif refusé');
  assert.strictEqual(ps.watchTarget({ exe: 'a b;calc.exe' }), null, 'nom de programme suspect refusé');
  assert.strictEqual(ps.watchTarget({ exe: 'run.bat' }), null);
});

test('partie : un processus est « dans le dossier du jeu » seulement s\'il est dedans (pas un dossier voisin)', () => {
  const dir = 'D:\\SteamLibrary\\steamapps\\common\\Hades';
  assert.strictEqual(ps.inDir('D:\\SteamLibrary\\steamapps\\common\\Hades\\x64\\Hades.exe', dir), true);
  assert.strictEqual(ps.inDir('d:/steamlibrary/steamapps/common/hades/Hades.exe', dir + '\\'), true, 'casse et barres ignorées');
  assert.strictEqual(ps.inDir('D:\\SteamLibrary\\steamapps\\common\\Hades II\\Hades2.exe', dir), false, 'dossier voisin');
  assert.strictEqual(ps.inDir('', dir), false);
  assert.strictEqual(ps.inDir('C:\\x.exe', ''), false);
  assert.ok(ps.isHelper('unins000.exe') && ps.isHelper('vcredist_x64.exe') && ps.isHelper('CrashReportClient.exe'));
  assert.ok(!ps.isHelper('Hades.exe'));
});

const procwatch = require('../src/core/procwatch');

test('processus : la commande PowerShell reçoit le dossier en base64 (jamais en clair), seulement sous Windows', async () => {
  const dir = 'D:\\Jeux\\Un "jeu" ; calc.exe\\Dossier';
  const script = procwatch.buildPathScript(dir);
  assert.ok(!script.includes('calc.exe') && !script.includes(dir), 'pas de texte du dossier dans la commande');
  assert.ok(script.includes(Buffer.from(dir, 'utf8').toString('base64')));
  let seen;
  const exec = async (file, args) => { seen = { file, args }; return { code: 0, stdout: '1\r\n' }; };
  assert.strictEqual(await procwatch.pathRunning('D:\\SteamLibrary\\steamapps\\common\\Hades', exec, 'win32'), true);
  assert.strictEqual(seen.file, 'powershell.exe');
  assert.ok(seen.args.includes('-EncodedCommand') && seen.args.includes('-NoProfile'));
  assert.strictEqual(await procwatch.pathRunning('D:\\SteamLibrary\\steamapps\\common\\Hades', async () => ({ code: 0, stdout: '0' }), 'win32'), false);
  assert.strictEqual(await procwatch.pathRunning('D:\\SteamLibrary\\steamapps\\common\\Hades', async () => ({ code: 1, stdout: '1' }), 'win32'), false, 'erreur : pas en cours');
  assert.strictEqual(await procwatch.pathRunning('D:\\Jeux', exec, 'win32'), false, 'dossier trop large : jamais interrogé');
  assert.strictEqual(await procwatch.pathRunning('D:\\SteamLibrary\\steamapps\\common\\Hades', exec, 'linux'), false);
  assert.strictEqual(await procwatch.exeRunning('Hades.exe', async () => ({ code: 0, stdout: '"hades.exe","123","Console","1","50 K"' }), 'win32'), true);
  assert.strictEqual(await procwatch.exeRunning('a;b.exe', exec, 'win32'), false);
});
