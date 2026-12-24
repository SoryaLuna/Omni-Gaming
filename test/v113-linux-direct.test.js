'use strict';
// 1.1.3 : installation directe et lancement sous Linux (Epic, GOG, Amazon) avec Proton (umu) ou Wine.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { Service } = require('../src/core/service');
const lib = require('../src/core/library');
const disksCore = require('../src/core/disks');
const gogCore = require('../src/core/gog');
const run = require('../src/core/linuxrun');
const inst = require('../src/core/service-install');
const { JsonFile } = require('../src/core/store');

const GO = 1024 ** 3;
const HOME = '/home/lea';

test('lanceur : umu-run d\'abord, sinon wine, sinon rien ; dossiers NixOS compris', async () => {
  const has = list => async f => list.includes(f);
  assert.deepEqual(await run.findRunner({ env: { PATH: '/usr/bin' }, home: HOME, exists: has(['/usr/bin/wine', '/run/current-system/sw/bin/umu-run']) }), { kind: 'umu', path: '/run/current-system/sw/bin/umu-run' });
  assert.deepEqual(await run.findRunner({ env: { PATH: '/usr/bin' }, home: HOME, exists: has(['/usr/bin/wine']) }), { kind: 'wine', path: '/usr/bin/wine' });
  assert.equal(await run.findRunner({ env: { PATH: '/usr/bin' }, home: HOME, exists: has([]) }), null);
});

test('dossier d\'installation : le dossier personnel pour son disque, la racine pour les autres ; préfixe par jeu', () => {
  const disks = [{ mount: '/' }, { mount: '/mnt/jeux' }];
  assert.equal(run.installBase(HOME, disks[0], disks, 'GOG'), '/home/lea/Omni Games/GOG');
  assert.equal(run.installBase(HOME, disks[1], disks, 'Epic'), '/mnt/jeux/Omni Games/Epic');
  assert.equal(run.installBase(HOME, { mount: '/home' }, [{ mount: '/' }, { mount: '/home' }], 'GOG'), '/home/lea/Omni Games/GOG', 'partition /home : le dossier personnel');
  assert.equal(run.prefixFor(HOME, 'GOG', '../../x'), '/home/lea/Omni Games/Prefixes/GOG-__.._x');
  assert.deepEqual(run.storeArgs('Epic', { kind: 'umu', path: '/usr/bin/umu-run' }, '/p'), ['--no-wine', '--wrapper', '\'/usr/bin/umu-run\'']);
  assert.deepEqual(run.storeArgs('Amazon', { kind: 'wine', path: '/usr/bin/wine' }, '/p'), ['--wine', '/usr/bin/wine', '--wine-prefix', '/p']);
});

test('dossier géré sous Linux : seulement <…>/Omni Games/<boutique>/<jeu>', () => {
  assert.equal(inst.isManagedPath('/home/lea/Omni Games/GOG/Jeu', 'GOG'), true);
  assert.equal(inst.isManagedPath('/mnt/jeux/Omni Games/GOG/Jeu/data', 'GOG'), true);
  for (const bad of ['/', '/home/lea', '/home/lea/Omni Games', '/home/lea/Omni Games/GOG', '/home/lea/Omni Games/Epic/Jeu', '/home/lea/Omni Games/GOG/../..', 'relatif/Omni Games/GOG/X']) assert.equal(inst.isManagedPath(bad, 'GOG'), false, bad);
});

test('GOG sous Linux : le programme reste dans le dossier du jeu, majuscules retrouvées', async () => {
  const dir = '/home/lea/Omni Games/GOG/Jeu';
  const info = gogCore.parseGameInfo(JSON.stringify({ playTasks: [{ type: 'FileTask', isPrimary: true, path: 'Bin\\Game.exe' }] }), dir);
  assert.equal(info.exe, dir + '/Bin/Game.exe');
  assert.equal(gogCore.parseGameInfo(JSON.stringify({ playTasks: [{ path: '..\\..\\x.exe' }] }), dir), null);
  assert.equal(gogCore.parseGameInfo(JSON.stringify({ playTasks: [{ path: 'C:\\Windows\\x.exe' }] }), dir), null);
  const tree = { [dir]: ['bin'], [dir + '/bin']: ['GAME.EXE'] };
  assert.equal(await run.fixCase(dir, info.exe, async d => tree[d]), dir + '/bin/GAME.EXE');
});

async function makeService(extra) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-linux-'));
  const state = { started: [], spawned: [], launched: [], files: new Set(['/usr/bin/umu-run']), made: [], removed: [] };
  const mk = rec => { let finish; const r = Object.assign(rec, { done: new Promise(x => { finish = x; }), cancel() { finish({ canceled: true }); } }); r.finish = finish; state.started.push(r); return r; };
  const installFs = {
    mkdir: async d => { state.made.push(d); }, rm: async d => { state.removed.push(d); }, access: async () => {},
    stat: async () => ({ isDirectory: () => true }), readdir: async () => [],
    readFile: async () => JSON.stringify({ playTasks: [{ type: 'FileTask', isPrimary: true, path: 'Game.exe', arguments: '-x' }] })
  };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: () => {}, emit: () => {},
    epic: { toolReady: async () => true, legendary: { status: async () => ({ loggedIn: true }), installed: async () => [], installSize: async () => ({ installBytes: GO }), startInstall: async (a, base) => mk({ a, base }), launch: async (a, x) => { state.launched.push([a, x]); return { ok: true }; } } },
    gog: { toolReady: async () => true, gogdl: { status: async () => ({ loggedIn: true }), info: async (id, lang, os) => (os === 'linux' ? null : { installBytes: GO, downloadBytes: GO, languages: [], folderName: 'Jeu' }), startInstall: async (id, base) => mk({ id, base }) } },   // 1.2.2 : jeu sans version Linux
    disks: { list: async () => [disksCore.makeDisk('/', '/', 'Système (/)', 500 * GO, 100 * GO)] },
    installFs, installProbeMs: 0, fileExists: async () => true, spawnDetached: async () => { throw new Error('pas de lancement direct d\'un .exe sous Linux'); },
    linuxRun: { home: HOME, env: { PATH: '/usr/bin' }, exists: async f => state.files.has(f), mkdir: async d => state.made.push(d), readdir: async () => ['Game.exe'], spawn: async (f, a, cwd, env) => state.spawned.push({ f, a, cwd, env }) }
  }, extra));
  await svc.init();
  return { svc, state };
}

function add(svc, launcher, id, title) {
  lib.upsert(svc.library, { title, launcher, externalId: id, installUri: 'goggalaxy://x/' + id }, '2026-01-01T00:00:00.000Z');
  return svc.library.games.find(g => g.title === title);
}

test('installation puis lancement d\'un jeu GOG sous Linux', async () => {
  const { svc, state } = await makeService();
  const g = add(svc, 'GOG', '123', 'Jeu GOG');
  const info = await svc.installInfo(g.id, 0);
  assert.equal(info.native, true, JSON.stringify(info));
  assert.equal(info.runner, true);
  assert.deepEqual(info.dirs, { '/': '/home/lea/Omni Games/GOG' });
  const r = await svc.installGame(g.id, 0, '/', {});
  assert.equal(r.ok, true, JSON.stringify(r));
  await new Promise(x => setTimeout(x, 20));
  assert.equal(state.started[0].base, '/home/lea/Omni Games/GOG');
  state.started[0].finish({ code: 0 });
  await new Promise(x => setTimeout(x, 60));
  const s = g.sources[0];
  assert.equal(s.installed, true, JSON.stringify(s));
  assert.equal(s.exe, '/home/lea/Omni Games/GOG/Jeu/Game.exe');
  const l = await svc.launch(g.id, 0, 'play');
  assert.equal(l.ok, true, JSON.stringify(l));
  assert.match(l.message, /Au premier lancement, Proton/);
  assert.equal(state.spawned[0].f, '/usr/bin/umu-run');
  assert.deepEqual(state.spawned[0].a, [s.exe, '-x']);
  assert.equal(state.spawned[0].env.WINEPREFIX, '/home/lea/Omni Games/Prefixes/GOG-123');
  assert.equal(state.spawned[0].env.STORE, 'gog');
  const u = await svc.uninstall(g.id, 0);
  assert.equal(u.ok, true, JSON.stringify(u));
  assert.deepEqual(state.removed, ['/home/lea/Omni Games/GOG/Jeu']);
});

test('Epic sous Linux : Legendary reçoit Proton ; sans Proton ni Wine, un message clair', async () => {
  const { svc, state } = await makeService();
  const g = add(svc, 'Epic', 'abc', 'Jeu Epic');
  Object.assign(g.sources[0], { installed: true, legendaryApp: 'abc', omniInstalled: 'legendary' });
  const r = await svc.launch(g.id, 0, 'play');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(state.launched[0][1].args, ['--no-wine', '--wrapper', '\'/usr/bin/umu-run\'']);
  assert.equal(state.launched[0][1].env.GAMEID, 'umu-default');
  state.files.clear();
  const no = await svc.launch(g.id, 0, 'play');
  assert.equal(no.ok, false);
  assert.match(no.message, /umu-launcher/);
});
