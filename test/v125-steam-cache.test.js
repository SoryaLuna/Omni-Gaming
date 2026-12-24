'use strict';
// 1.2.5 : « Jouer » ne montre plus la fenêtre de Steam ; « Fermer le jeu » ferme aussi un jeu Steam lancé avec Proton depuis l'AppImage.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const steamquiet = require('../src/core/steamquiet');
const linuxopen = require('../src/core/linuxopen');
const procwatch = require('../src/core/procwatch');

const posix = process.platform !== 'win32';

test('Windows : « Jouer » démarre Steam sans sa fenêtre', async () => {
  const calls = [];
  const o = { steamDir: async () => 'C:\\Steam', exists: async () => true, spawn: async (...a) => calls.push(a) };
  assert.equal(await steamquiet.launchWindows('steam://rungameid/620', o), true);
  assert.deepEqual(calls, [['C:\\Steam\\steam.exe', ['-silent', '--', 'steam://rungameid/620'], 'C:\\Steam']]);
});

test('Windows : installer, désinstaller, Steam introuvable ou en échec : ancienne méthode', async () => {
  const calls = [];
  const base = { steamDir: async () => 'C:\\Steam', exists: async () => true, spawn: async (...a) => calls.push(a) };
  for (const uri of ['steam://install/620', 'steam://uninstall/620', 'steam://rungameid/620 -x', 'heroic://launch']) assert.equal(await steamquiet.launchWindows(uri, base), false, uri);
  assert.equal(await steamquiet.launchWindows('steam://rungameid/620', Object.assign({}, base, { steamDir: async () => '' })), false);
  assert.equal(await steamquiet.launchWindows('steam://rungameid/620', Object.assign({}, base, { exists: async () => false })), false);
  assert.equal(await steamquiet.launchWindows('steam://rungameid/620', Object.assign({}, base, { spawn: async () => { throw new Error('non'); } })), false);
  assert.equal(calls.length, 0);
});

test('Linux : « -silent » pour jouer seulement, pas pour installer', async () => {
  const calls = [];
  const o = { env: { APPIMAGE: '/x.AppImage', PATH: '/bin' }, exists: async p => /\/(systemd-run|steam)$/.test(p), exec: async (f, a) => { calls.push(a.slice(a.indexOf('--') + 2)); return { code: 0 }; } };
  await linuxopen.openLink('steam://rungameid/620', o);
  await linuxopen.openLink('steam://install/620', o);
  assert.deepEqual(calls, [['-silent', 'steam://rungameid/620'], ['steam://install/620']]);
});

test('Linux : fermer un jeu Proton = les programmes descendus du « reaper », pas Steam ni les autres jeux', { skip: !posix }, async () => {
  const proc = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-v125-'));
  const add = async (pid, parent, args) => {
    await fs.mkdir(path.join(proc, String(pid)));
    await fs.writeFile(path.join(proc, String(pid), 'cmdline'), args.join('\0') + '\0');
    await fs.writeFile(path.join(proc, String(pid), 'stat'), pid + ' (un (nom) bizarre) S ' + parent + ' 1 1 0\n');
  };
  await add(100, 1, ['/s/ubuntu12_32/steam']);
  await add(200, 100, ['/s/ubuntu12_32/reaper', 'SteamLaunch', 'AppId=620', '--', 'x']);
  await add(201, 200, ['pressure-vessel']);
  await add(202, 201, ['S:\\common\\Jeu\\Jeu.exe']);
  await add(203, 200, ['wineserver']);
  await add(300, 100, ['/s/ubuntu12_32/reaper', 'SteamLaunch', 'AppId=999', '--', 'x']);
  await add(301, 300, ['autre.exe']);
  const pids = await procwatch.linuxGamePids({ appid: '620' }, { procRoot: proc });
  assert.deepEqual(pids.sort(), [201, 202, 203]);
  assert.deepEqual(await procwatch.linuxGamePids({ appid: '62' }, { procRoot: proc }), []);
});
