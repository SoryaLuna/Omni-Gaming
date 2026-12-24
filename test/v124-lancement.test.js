'use strict';
// 1.2.4 : un jeu Steam installé par Omni ne partait pas depuis Omni sur GLF-OS (AppImage lancée par « appimage-run »).
//  - les launchers sont démarrés hors de la bulle de l'AppImage ;
//  - un jeu lancé par Steam est reconnu par sa ligne de commande, et derrière un raccourci de dossier ;
//  - après une installation, Omni prévient si Steam était déjà ouvert.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const linuxopen = require('../src/core/linuxopen');
const procwatch = require('../src/core/procwatch');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const posix = process.platform !== 'win32';
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'omni-v124-'));
const HOST = ['/run/current-system/sw/bin/systemd-run', '/run/current-system/sw/bin/steam', '/run/current-system/sw/bin/xdg-open', '/usr/bin/xdg-open'];
const fake = (over) => {
  const calls = [];
  const o = Object.assign({
    env: { APPIMAGE: '/x/OmniGaming.AppImage', APPDIR: '/tmp/appdir', PATH: '/usr/bin:/run/current-system/sw/bin', DISPLAY: ':0', LD_LIBRARY_PATH: '/tmp/appdir/usr/lib' },
    exists: async p => HOST.includes(p),
    exec: async (file, args, opts) => { calls.push({ file, args, env: opts.env }); return { code: 0 }; }
  }, over);
  return { o, calls };
};

test('lien Steam : confié à la session, hors de l\'AppImage, avec le « steam » du système', async () => {
  const { o, calls } = fake();
  assert.deepEqual(await linuxopen.openLink('steam://rungameid/1234', o), { ok: true });
  assert.equal(calls[0].file, '/run/current-system/sw/bin/systemd-run');
  assert.deepEqual(calls[0].args, ['--user', '--collect', '--quiet', '--property=Type=exec', '--property=KillMode=process', '--setenv=DISPLAY=:0',
    '--', '/run/current-system/sw/bin/steam', '-silent', 'steam://rungameid/1234']);
  assert.equal(calls[0].env.APPIMAGE, undefined);
  assert.equal(calls[0].env.LD_LIBRARY_PATH, undefined);
});

test('lien Lutris : par « xdg-open » du système ; lien refusé ou sans AppImage : ancienne méthode', async () => {
  const a = fake();
  assert.equal((await linuxopen.openLink('lutris:rungameid/4', a.o)).ok, true);
  assert.deepEqual(a.calls[0].args.slice(-2), ['/run/current-system/sw/bin/xdg-open', 'lutris:rungameid/4']);
  const b = fake();
  assert.equal((await linuxopen.openLink('https://example.com/', b.o)).ok, false);
  assert.equal((await linuxopen.openLink('steam://run/1 ; rm -rf x', b.o)).ok, false);
  const c = fake({ env: { PATH: '/usr/bin' } });
  assert.deepEqual(await linuxopen.openLink('steam://rungameid/1', c.o), { ok: false, reason: '' });
  assert.equal(b.calls.length + c.calls.length, 0);
});

test('systemd-run absent ou en échec : signalé, pour repasser à l\'ancienne méthode', async () => {
  const a = fake({ exists: async () => false });
  assert.equal((await linuxopen.openLink('steam://rungameid/1', a.o)).ok, false);
  const b = fake({ exec: async () => ({ code: 1 }) });
  assert.deepEqual(await linuxopen.openLink('steam://rungameid/1', b.o), { ok: false, reason: 'code 1' });
});

test('jeu Steam reconnu par « SteamLaunch AppId= », même si l\'environnement du programme est illisible', { skip: !posix }, async () => {
  const proc = await tmp();
  await fs.mkdir(path.join(proc, '4242'));
  await fs.writeFile(path.join(proc, '4242', 'cmdline'), ['/h/.local/share/Steam/ubuntu12_32/reaper', 'SteamLaunch', 'AppId=1234', '--', 'jeu'].join('\0') + '\0');
  assert.equal(await procwatch.linuxSteamRunning('1234', { procRoot: proc }), true);
  assert.equal(await procwatch.linuxSteamRunning('123', { procRoot: proc }), false);
});

test('dossier du jeu derrière un raccourci (« ~/.steam/steam ») : le programme est reconnu', { skip: !posix }, async () => {
  const root = await tmp();
  const real = path.join(await fs.realpath(root), 'reel', 'common', 'Jeu');
  await fs.mkdir(real, { recursive: true });
  await fs.symlink(path.join(await fs.realpath(root), 'reel'), path.join(root, 'raccourci'));
  const proc = await tmp();
  await fs.mkdir(path.join(proc, '77'));
  await fs.writeFile(path.join(proc, '77', 'cmdline'), path.join(real, 'jeu.x86_64') + '\0');
  const viaLink = path.join(root, 'raccourci', 'common', 'Jeu');
  assert.equal(await procwatch.linuxPathRunning(viaLink, { procRoot: proc }), true);
  assert.deepEqual(await procwatch.linuxGamePids({ posixDir: viaLink }, { procRoot: proc }), [77]);
});

test('dossier de Steam vu par Omni : sans nom d\'utilisateur dans le texte', { skip: !posix }, async () => {
  const home = await tmp();
  await fs.mkdir(path.join(home, '.local', 'share', 'Steam', 'steamapps'), { recursive: true });
  await fs.mkdir(path.join(home, '.local', 'share', 'Steam', 'appcache'), { recursive: true });
  await fs.mkdir(path.join(home, '.steam'));
  await fs.symlink(path.join(home, '.local', 'share', 'Steam'), path.join(home, '.steam', 'steam'));
  const text = await linuxopen.steamFacts({ home });
  assert.equal(text, '~/.steam/steam : raccourci, steamapps oui, appcache oui, config non ; ~/.local/share/Steam : steamapps oui, appcache oui, config non');
});

test('installation terminée alors que Steam est ouvert : Omni demande de le rouvrir', async () => {
  const dir = await tmp();
  let running = true;
  const make = () => {
    const svc = new Service({
      libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
      platform: 'linux', log: () => {}, emit: () => {},
      proton: { home: dir, env: {}, fs, steamRunning: async () => running }
    });
    svc._steamDownloadedState = async () => ({ installPath: path.join(dir, 'jeu'), sizeOnDisk: 1 });
    return svc;
  };
  const svc = make();
  await svc.init();
  lib.upsert(svc.library, { title: 'Jeu', launcher: 'Steam', externalId: '10' }, '2026-01-01T00:00:00.000Z');
  const g = svc.library.games[0];
  const r = await svc._completeOmniInstall(g, g.sources[0], { appId: '10', library: dir, os: 'linux' });
  assert.match(r.warning, /Steam est ouvert : ferme-le complètement/);
  running = false;
  assert.equal((await svc._completeOmniInstall(g, g.sources[0], { appId: '10', library: dir, os: 'linux' })).warning, '');
});

test('Heroic, Faugus et Lutris : ouverts hors de l\'AppImage quand c\'est possible', async () => {
  const dir = await tmp();
  const outside = [];
  const spawned = [];
  let ok = true;
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: () => {}, emit: () => {},
    linuxApps: { find: async () => ({ file: '/usr/bin/lutris', args: [], env: {} }) },
    linuxOutside: { run: async (f, a) => { outside.push([f, a]); return ok; } },
    spawnDetached: async (f, a) => spawned.push([f, a])
  });
  assert.equal(await svc._runLinuxApp('lutris', ['lutris:rungameid/4']), true);
  assert.deepEqual(outside, [['/usr/bin/lutris', ['lutris:rungameid/4']]]);
  assert.equal(spawned.length, 0);
  ok = false;
  await svc._runLinuxApp('lutris', []);
  assert.deepEqual(spawned, [['/usr/bin/lutris', []]]);
});
