'use strict';
// 1.2.9 : « umu-run » d'Omni hors de l'AppImage (GLF-OS), erreurs toujours recopiées, aucun lien Windows sous Linux, ancienne trace Amazon effacée.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { Service } = require('../src/core/service');
const lib = require('../src/core/library');
const out = require('../src/core/linuxgameout');
const { createNile } = require('../src/core/amazon');
const { JsonFile } = require('../src/core/store');

const HOME = '/home/lea';
const BIN = n => '/run/current-system/sw/bin/' + n;
const OWN = { kind: 'umu', path: '/home/lea/.config/omni/outils/umu/1.3.0/umu-run', own: true };
const PY = '/home/lea/.config/omni/outils/python/bin/python3';

function makeOut(o) {
  const state = { exec: [], spawned: [], files: new Map(), timers: [], logged: [] };
  const api = out.createGameOut(Object.assign({
    env: { APPIMAGE: '/x.AppImage', PATH: '/usr/bin' }, home: HOME, now: () => 1,
    exists: async f => ['systemd-run', 'true', 'env', 'steam-run'].map(BIN).includes(f),
    exec: async (f, a) => { state.exec.push(a.slice(a.indexOf('--') + 1)); return { code: state.fail && state.fail(a) ? 127 : 0 }; },
    spawn: async (f, a, cwd, env) => { state.spawned.push({ f, a, cwd, env }); },
    python: async () => ({ path: PY }),
    fs: {
      mkdir: async () => {}, readdir: async () => [], writeFile: async (f, t) => { state.files.set(f, t); },
      readFile: async f => { if (!state.files.has(f)) throw new Error('absent'); return state.files.get(f); }, unlink: async f => { state.files.delete(f); }
    },
    later: fn => state.timers.push(fn)
  }, o));
  return { api, state, say: m => state.logged.push(m) };
}

test('sans « umu-run » sur le système : celui d\'Omni part hors de l\'AppImage avec « steam-run »', async () => {
  const { api, say } = makeOut();
  const o = await api.prepare(OWN, say);
  assert.equal(o.outside, true);
  const w = o.wrapper({ WINEPREFIX: '/p' }, [], 'GOG');
  assert.ok(w.endsWith('\'--\' \'' + BIN('steam-run') + '\' \'' + OWN.path + '\''), w);
});

test('Python absent de « steam-run » : essai avec le Python d\'Omni ; sinon dans l\'AppImage, avec les erreurs recopiées', async () => {
  const first = makeOut();
  first.state.fail = a => a.includes('--version') && !a.includes(PY);
  const o = await first.api.prepare(OWN, first.say);
  assert.equal(o.outside, true);
  assert.ok(o.wrapper({}, [], 'Epic').endsWith('\'' + BIN('steam-run') + '\' \'' + PY + '\' \'' + OWN.path + '\''));

  const none = makeOut();
  none.state.fail = a => a.includes('--version');
  const n = await none.api.prepare(OWN, none.say);
  assert.equal(n.outside, false);
  assert.ok(none.state.logged.some(m => /à l'intérieur de l'AppImage .*steam-run/.test(m)), none.state.logged.join(' / '));
  await n.start({ WINEPREFIX: '/p' }, [], '/jeux/x', '/jeux/x/a.exe', ['-y']);
  const s = none.state.spawned[0];
  assert.equal(s.f, '/bin/sh');
  assert.deepEqual(s.a, ['-c', out.CAPTURE, [...none.state.files.keys()][0], OWN.path, '/jeux/x/a.exe', '-y']);
  n.watch('Jeu');
  none.state.files.set(s.a[2], 'Traceback (most recent call last):\nFileNotFoundError: pressure-vessel\n');
  for (const t of none.state.timers) await t();
  assert.ok(none.state.logged.some(m => /FileNotFoundError/.test(m)));
});

test('la capture de l\'AppImage écrit vraiment les erreurs dans le fichier', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni capture-'));
  const file = path.join(dir, 'jeu.log');
  require('child_process').execFileSync('/bin/sh', ['-c', out.CAPTURE, file, '/bin/sh', '-c', 'echo sortie; echo erreur >&2']);
  assert.match(await fs.readFile(file, 'utf8'), /sortie[\s\S]*erreur/);
});

async function makeService(extra) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-v129-'));
  const state = { opened: [], logged: [] };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: m => state.logged.push(m), emit: () => {}, openExternal: async u => { state.opened.push(u); }, fileExists: async () => true
  }, extra));
  await svc.init();
  return { svc, state };
}

function amazonGame(svc, over) {
  lib.upsert(svc.library, { title: 'Double Cross', launcher: 'Amazon', externalId: 'a6b71b20', launchUri: 'amazon-games://play/a6b71b20', installUri: 'amazon-games://play/a6b71b20' }, '2026-01-01T00:00:00.000Z');
  const g = svc.library.games[0];
  Object.assign(g.sources[0], { installed: true, installPath: '/home/lea/Games/Double Cross', detectedBy: 'disk-search' }, over);
  return g;
}

test('jeu installé avec Heroic : lancé par Heroic, même retrouvé d\'abord sur le disque ; jamais « amazon-games:// »', async () => {
  const seen = { games: [{ via: 'heroic', runner: 'nile', appName: 'a6b71b20', title: '', installPath: '/home/lea/Games/Double Cross' }], lines: [] };
  const { svc, state } = await makeService({ linuxDetect: async () => seen });
  const g = amazonGame(svc);
  assert.equal((await svc.launch(g.id, 0, 'play')).ok, true);
  assert.deepEqual(state.opened, ['heroic://launch?appName=a6b71b20&runner=nile']);
});

test('jeu qu\'aucun programme ne connaît : un message clair, et rien n\'est ouvert', async () => {
  const { svc, state } = await makeService({ linuxDetect: async () => ({ games: [], lines: ['  nile : 0 entrée(s), 0 retenue(s)'] }) });
  const g = amazonGame(svc);
  const r = await svc.launch(g.id, 0, 'play');
  assert.equal(r.ok, false);
  assert.match(r.message, /ni Heroic, ni Lutris, ni Faugus/);
  assert.deepEqual(state.opened, []);
  assert.ok(state.logged.some(m => /nile : 0 entrée/.test(m)));
});

test('Amazon : une trace dont le dossier a disparu est effacée avant l\'installation, pas les autres', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-nile-'));
  const nile = path.join(dir, 'nile');
  const kept = path.join(dir, 'jeu-present');
  await fs.mkdir(path.join(nile, 'manifests'), { recursive: true });
  await fs.mkdir(kept);
  await fs.writeFile(path.join(kept, 'a.exe'), 'x');
  await fs.writeFile(path.join(nile, 'manifests', 'parti.raw'), 'x');
  await fs.writeFile(path.join(nile, 'installed.json'), JSON.stringify([{ id: 'parti', path: path.join(dir, 'absent') }, { id: 'la', path: kept }]));
  const child = () => { const E = require('events'); const c = new E(); c.stdout = new E(); c.stderr = new E(); c.stdout.setEncoding = c.stderr.setEncoding = () => {}; c.pid = 0; c.kill = () => {}; setImmediate(() => { c.emit('exit', 0); c.emit('close', 0); }); return c; };
  const api = createNile({ configDir: dir, resolveTool: async () => ({ ok: true, path: '/bin/true' }), spawn: child, env: {} });
  const records = async () => JSON.parse(await fs.readFile(path.join(nile, 'installed.json'), 'utf8')).map(e => e.id);
  await api.startInstall('la', path.join(dir, 'x'), () => {});
  assert.deepEqual(await records(), ['parti', 'la']);
  await api.startInstall('parti', path.join(dir, 'y'), () => {}, { mode: 'repair' });
  assert.deepEqual(await records(), ['parti', 'la']);
  await api.startInstall('parti', path.join(dir, 'y'), () => {});
  assert.deepEqual(await records(), ['la']);
  await assert.rejects(fs.access(path.join(nile, 'manifests', 'parti.raw')));
});
