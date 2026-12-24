'use strict';
// 1.2.8 : jeux Epic, GOG et Amazon démarrés hors de la bulle de l'AppImage ; installation Steam quand le jeu a une version Linux.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { Service } = require('../src/core/service');
const lib = require('../src/core/library');
const disksCore = require('../src/core/disks');
const out = require('../src/core/linuxgameout');
const { Installer } = require('../src/core/installer');
const { JsonFile } = require('../src/core/store');

const GO = 1024 ** 3;
const HOME = '/home/lea';
const HOST = ['systemd-run', 'umu-run', 'true', 'env'].map(n => '/run/current-system/sw/bin/' + n);

// Découpe comme « shlex.split » (Legendary et Nile) : apostrophes, et « \' » hors apostrophes.
function split(text) {
  const words = [];
  let word = null;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '\'') quoted = false; else word += c; continue; }
    if (c === '\'') { quoted = true; word = word || ''; continue; }
    if (c === '\\') { word = (word || '') + text[++i]; continue; }
    if (c === ' ') { if (word !== null) words.push(word); word = null; continue; }
    word = (word || '') + c;
  }
  if (word !== null) words.push(word);
  return words;
}

function makeOut(extra) {
  const state = { exec: [], files: new Map(), timers: [], code: 0 };
  const api = out.createGameOut(Object.assign({
    env: { APPIMAGE: '/x.AppImage', DISPLAY: ':0', PATH: '/usr/bin' }, home: HOME, now: () => 1,
    exists: async f => HOST.includes(f),
    exec: async (f, a, o) => { state.exec.push({ f, a, o }); return { code: state.code }; },
    fs: {
      mkdir: async () => {}, readdir: async () => [], writeFile: async (f, t) => { state.files.set(f, t); },
      readFile: async f => { if (!state.files.has(f)) throw new Error('absent'); return state.files.get(f); }, unlink: async f => { state.files.delete(f); }
    },
    later: (fn) => state.timers.push(fn)
  }, extra));
  return { api, state };
}

const UMU = { kind: 'umu', path: '/run/current-system/sw/bin/umu-run' };

test('hors de la bulle seulement avec l\'AppImage, un « umu-run » du système et une session qui accepte', async () => {
  assert.equal(await makeOut({ env: { PATH: '/usr/bin' } }).api.prepare(UMU), null, 'sans AppImage');
  assert.equal(await makeOut().api.prepare({ kind: 'wine', path: '/usr/bin/wine' }), null, 'Wine');
  assert.equal((await makeOut({ exists: async () => false }).api.prepare(UMU)).outside, false, 'rien sur le système');
  const refused = makeOut();
  refused.state.code = 1;
  assert.equal((await refused.api.prepare(UMU)).outside, false, 'systemd-run refuse : ancienne méthode');
  assert.equal((await makeOut().api.prepare(UMU)).outside, true);
});

test('« --wrapper » : systemd-run puis umu-run, réglages du jeu transmis, commande absente du journal du système', async () => {
  const { api } = makeOut();
  const o = await api.prepare(UMU);
  const env = { DISPLAY: ':0', WINEPREFIX: '/home/lea/Omni Games/Prefixes/Epic-l\'abc', GAMEID: 'umu-default', STORE: 'egs', PROTONPATH: '/p/GE', MANGOHUD: '1', AUTRE: 'x' };
  const w = split(o.wrapper(env, ['MANGOHUD'], 'Epic'));
  assert.equal(w[0], '/run/current-system/sw/bin/env');
  assert.ok(w.includes('LD_LIBRARY_PATH'));
  assert.ok(w.indexOf('/run/current-system/sw/bin/systemd-run') > 0);
  for (const x of ['--user', '--expand-environment=no', '--same-dir', '--description=Omni Gaming : jeu', '--setenv=WINEPREFIX=' + env.WINEPREFIX, '--setenv=PROTONPATH=/p/GE', '--setenv=STORE=egs', '--setenv=MANGOHUD=1', '--setenv=DISPLAY=:0']) assert.ok(w.includes(x), x);
  assert.ok(!w.some(x => /AUTRE|FUEL/.test(x)));
  assert.deepEqual(w.slice(-2), ['--', '/run/current-system/sw/bin/umu-run']);
  const amazon = split(o.wrapper(env, [], 'Amazon'));
  assert.ok(amazon.includes('--setenv=FUEL_DIR'), 'Amazon : valeur recopiée par systemd-run, pas écrite dans la commande');
});

test('journal : les erreurs de Proton sont recopiées, jamais un jeton ni un nom de compte', async () => {
  const lines = out.gameLines([
    'INFO: umu-launcher version 1.4',
    'bwrap: Can\'t create new namespace',
    'ERROR: -AUTH_PASSWORD=0123456789abcdef0123456789abcdef failed',
    'wine: cannot open -epicusername=Lea',
    'error: /home/lea/Omni Games/x 0123456789abcdef0123456789abcdef lea@example.org',
    'ligne sans intérêt'
  ].join('\n'), HOME);
  const all = lines.join('\n');
  assert.match(all, /bwrap/);
  assert.doesNotMatch(all, /AUTH|epicusername|0123456789abcdef|example\.org|\/home\/lea|\blea\b/);
  const { api, state } = makeOut();
  const o = await api.prepare(UMU);
  const logged = [];
  const p = (await api.prepare(UMU, m => logged.push(m)));
  p.watch('Jeu');
  state.files.set([...state.files.keys()][0], 'pressure-vessel: error\n');
  for (const t of state.timers) await t();
  assert.ok(logged.some(m => /pressure-vessel: error/.test(m)), logged.join(' / '));
  assert.equal(state.files.size, 0, 'le fichier provisoire est effacé');
  assert.ok(o);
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

test('Epic et GOG avec l\'AppImage : Legendary reçoit le nouveau « --wrapper », le .exe de GOG part par systemd-run', async () => {
  const seen = { wrapper: [], start: [], watch: [] };
  const linuxGameOut = { prepare: async () => ({
    wrapper: (env, keys, launcher) => { seen.wrapper.push({ env, keys, launcher }); return '\'systemd-run\' \'--\' \'umu-run\''; },
    start: async (env, keys, cwd, exe, args) => { seen.start.push({ cwd, exe, args }); return true; },
    watch: t => seen.watch.push(t)
  }) };
  const { svc, state } = await makeService({ linuxGameOut });
  const g = add(svc, 'Epic', 'abc', 'Jeu Epic');
  Object.assign(g.sources[0], { installed: true, legendaryApp: 'abc', omniInstalled: 'legendary', env: 'MANGOHUD=1' });
  assert.equal((await svc.launch(g.id, 0, 'play')).ok, true);
  assert.deepEqual(state.launched[0][1].args, ['--no-wine', '--wrapper', '\'systemd-run\' \'--\' \'umu-run\'']);
  assert.deepEqual(seen.wrapper[0].keys, ['MANGOHUD']);
  const h = add(svc, 'GOG', '123', 'Jeu GOG');
  Object.assign(h.sources[0], { installed: true, exe: '/home/lea/Omni Games/GOG/Jeu/Game.exe', installPath: '/home/lea/Omni Games/GOG/Jeu' });
  assert.equal((await svc.launch(h.id, 0, 'play')).ok, true);
  assert.deepEqual(seen.start[0], { cwd: '/home/lea/Omni Games/GOG/Jeu', exe: '/home/lea/Omni Games/GOG/Jeu/Game.exe', args: [] });
  assert.equal(state.spawned.length, 0);
  assert.deepEqual(seen.watch, ['Jeu Epic', 'Jeu GOG']);
});

test('Steam ouvert et jeu avec une version Linux : Omni télécharge la version Linux', async () => {
  const { svc } = await makeService();
  const calls = [];
  const why = 'Error: Steam is running and would swap app 1794680\'s Windows build for its Linux build. Close Steam and run the command again, or add -r.';
  svc.steamdl = { aurelia: { startInstall: async (id, library, onProgress, x) => { calls.push(x.build); return { done: Promise.resolve(x.build === 'linux' ? { code: 0 } : { code: 89, tail: why }), cancel() {} }; } } };
  const job = { appId: '1794680', library: '/l', mode: 'install' };
  const r = await svc._steamRun(job, () => {});
  assert.equal((await r.done).code, 0);
  assert.deepEqual(calls, ['', 'linux']);
  assert.equal(job.os, 'linux');
  assert.match(Installer.describeFailure('Steam', why), /Steam est ouvert/);
});
