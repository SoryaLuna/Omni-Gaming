'use strict';
// 1.2.12 : retours des essais du Flatpak (GLF-OS) : umu trop ancien, numéro de jeu Amazon, Steam qui ne voit pas un jeu tout juste installé.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const { Service } = require('../src/core/service');
const lib = require('../src/core/library');
const linuxopen = require('../src/core/linuxopen');
const out = require('../src/core/linuxgameout');
const { createNile } = require('../src/core/amazon');
const { ToolManager, TOOLS } = require('../src/core/tools');
const { JsonFile } = require('../src/core/store');

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'omni-1212-'));
const BUY = '1f0c2e9a-achat';
const GAME = 'amzn1.adg.product.jeu';

async function nileDir(extra) {
  const dir = await tmp();
  await fs.mkdir(path.join(dir, 'nile'), { recursive: true });
  await fs.writeFile(path.join(dir, 'nile', 'library.json'), JSON.stringify([{ id: BUY, product: { id: GAME, title: 'Jeu' } }]));
  if (extra) await fs.writeFile(path.join(dir, 'nile', 'installed.json'), JSON.stringify(extra));
  return dir;
}

// Faux Nile : fait « work » puis s'arrête avec le code donné, en écrivant « says ».
function fakeSpawn(calls, o) {
  return (file, args) => {
    calls.push(args);
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.stderr.destroy = () => {}; c.unref = () => {}; c.kill = () => {};
    setImmediate(async () => {
      if (o && o.work) await o.work();
      if (o && o.says) c.stderr.emit('data', o.says + '\n');
      c.emit('close', 0);
    });
    return c;
  };
}

test('Amazon : Nile reçoit le numéro du jeu, pas celui de l\'achat (installer, jouer, désinstaller)', async () => {
  const dir = await nileDir([{ id: GAME, path: '/jeux/a' }]);
  const calls = [];
  const execs = [];
  const nile = createNile({
    configDir: dir, resolveTool: async () => ({ ok: true, path: '/x/nile' }), env: {}, log: () => {}, launchWindowMs: 1000,
    spawn: fakeSpawn(calls), exec: async (f, a) => { execs.push(a); return { code: 0, stdout: a[0] === 'list-updates' ? '["' + GAME + '"]' : '', stderr: '' }; }
  });
  const job = await nile.startInstall(BUY, path.join(await tmp(), 'Jeu'), () => {}, { mode: 'update' });
  await job.done;
  assert.deepStrictEqual(calls[0].slice(0, 2), ['update', GAME]);
  assert.strictEqual((await nile.launch(BUY)).ok, true);
  assert.deepStrictEqual(calls[1], ['launch', GAME]);
  await nile.uninstall(BUY);
  assert.deepStrictEqual(execs[0], ['uninstall', GAME]);
  assert.deepStrictEqual(await nile.installed(), [{ id: BUY, installPath: '/jeux/a', productId: GAME }]);
  assert.ok((await nile.checkUpdates()).includes(BUY));
});

test('Amazon : « réussi » sans aucun fichier = échec, avec la raison dans le journal', async () => {
  const dir = await nileDir();
  const logs = [];
  const make = work => createNile({ configDir: dir, resolveTool: async () => ({ ok: true, path: '/x/nile' }), env: {}, log: m => logs.push(m),
    spawn: fakeSpawn([], { work, says: 'Couldn\'t find what you are looking for' }) });
  const empty = path.join(await tmp(), 'Jeu');
  const bad = await (await make().startInstall(BUY, empty, () => {})).done;
  assert.strictEqual(bad.code, -1);
  assert.ok(logs.some(m => /rien n'a été téléchargé .*Couldn't find/.test(m)), logs.join(' / '));

  const full = path.join(await tmp(), 'Jeu');
  const good = await (await make(async () => { await fs.mkdir(full, { recursive: true }); await fs.writeFile(path.join(full, 'jeu.exe'), 'x'); }).startInstall(BUY, full, () => {})).done;
  assert.strictEqual(good.code, 0);
});

function stopper(o) {
  const state = { up: o.up, ran: [], direct: [] };
  const opts = {
    env: { APPIMAGE: '/x.AppImage', PATH: '/usr/bin' }, sleep: async () => {},
    exists: async f => /\/(pgrep|steam|systemd-run)$/.test(f),
    running: async () => state.up,
    exec: async (f, a) => {
      state.ran.push([f, a]);
      if (/pgrep$/.test(f)) return { code: o.game ? 0 : 1 };
      if (a.includes('-shutdown') && !o.stubborn) state.up = false;
      return { code: 0 };
    },
    direct: async (f, a) => state.direct.push([f, a])
  };
  return { state, opts };
}

test('Steam : fermé proprement, sauf pendant un jeu', async () => {
  const off = stopper({ up: false });
  assert.strictEqual(await linuxopen.closeSteam(off.opts), 'closed');
  assert.strictEqual(off.state.ran.length, 0);

  const busy = stopper({ up: true, game: true });
  assert.strictEqual(await linuxopen.closeSteam(busy.opts), 'busy');
  assert.ok(!busy.state.ran.some(([, a]) => a.includes('-shutdown')));
  assert.ok(busy.state.ran[0][1].includes('SteamLaunc[h] AppId='), 'la recherche ne se trouve pas elle-même');

  const ok = stopper({ up: true });
  assert.strictEqual(await linuxopen.closeSteam(ok.opts), 'closed');
  assert.ok(ok.state.ran.some(([f, a]) => /systemd-run$/.test(f) && a.includes('-shutdown')));

  const stubborn = stopper({ up: true, stubborn: true });
  assert.strictEqual(await linuxopen.closeSteam(stubborn.opts), 'failed');
});

test('« Jouer » après une installation faite Steam ouvert : Omni redémarre Steam, une seule fois', async () => {
  const dir = await tmp();
  let state = 'busy';
  let closes = 0;
  const opened = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: () => {}, emit: () => {}, openExternal: async u => opened.push(u),
    proton: { home: dir, env: {}, fs, steamRunning: async () => true },
    linuxOutside: { facts: async () => '', closeSteam: async () => { closes++; return state; } }
  });
  await svc.init();
  svc._steamDownloadedState = async () => ({ installPath: path.join(dir, 'jeu'), sizeOnDisk: 1 });
  lib.upsert(svc.library, { title: 'Jeu', launcher: 'Steam', externalId: '10', launchUri: 'steam://rungameid/10' }, '2026-01-01T00:00:00.000Z');
  const g = svc.library.games[0];
  const done = await svc._completeOmniInstall(g, g.sources[0], { appId: '10', library: dir, os: 'linux' });
  assert.match(done.warning, /Omni le redémarrera au premier « Jouer »/);
  assert.strictEqual(g.sources[0].steamStale, true);

  const refused = await svc.launch(g.id, 0, 'play');
  assert.strictEqual(refused.ok, false);
  assert.match(refused.message, /Un jeu Steam est encore ouvert/);
  assert.strictEqual(opened.length, 0);

  state = 'closed';
  assert.strictEqual((await svc.launch(g.id, 0, 'play')).ok, true);
  assert.deepStrictEqual(opened, ['steam://rungameid/10']);
  assert.ok(!('steamStale' in g.sources[0]));
  await svc.launch(g.id, 0, 'play');
  assert.strictEqual(closes, 2);
});

test('umu : une version trop ancienne est remplacée tout de suite, sauf si ses mises à jour sont bloquées', async () => {
  const make = async (current, locked) => {
    const def = { label: 'umu-launcher', usedFor: 'Proton', repo: 'a/b', validated: { version: '1.4.4', tag: '1.4.4' }, assets: { 'linux-x64': 'u' }, required: true };
    const m = new ToolManager({ dir: await tmp(), platform: 'linux', arch: 'x64', tools: { umu: def } });
    await m.init();
    Object.assign(m._entry('umu'), { current, locked, lastCheck: new Date().toISOString() });
    const installs = [];
    m.install = async name => { installs.push(name); return { ok: true, message: 'fait' }; };
    return { m, installs };
  };
  const old = await make('1.3.0', false);
  await old.m.ensureInstalled();
  assert.deepStrictEqual(old.installs, ['umu']);
  assert.strictEqual(await old.m.requireMinimum('umu'), null, 'pas deux essais dans la même heure');
  for (const [v, locked] of [['1.4.4', false], ['1.3.0', true]]) {
    const t = await make(v, locked);
    assert.strictEqual(await t.m.requireMinimum('umu'), null, v + ' ' + locked);
    assert.deepStrictEqual(t.installs, []);
  }
  assert.strictEqual(TOOLS.umu.validated.version, '1.4.4');
});

test('jeu qui ne démarre pas faute de moteur : l\'écran le dit', async () => {
  const files = new Map();
  const timers = [];
  const said = [];
  const BIN = n => '/run/current-system/sw/bin/' + n;
  const api = out.createGameOut({
    env: { APPIMAGE: '/x.AppImage', PATH: '/usr/bin' }, home: '/home/lea', now: () => 1,
    exists: async f => ['systemd-run', 'true', 'env', 'steam-run'].map(BIN).includes(f),
    exec: async () => ({ code: 0 }), spawn: async () => {}, python: async () => ({ path: '/py' }),
    fs: { mkdir: async () => {}, readdir: async () => [], writeFile: async (f, t) => files.set(f, t), readFile: async f => files.get(f), unlink: async () => {} },
    later: fn => timers.push(fn), notify: (message, error) => said.push([message, error])
  });
  const o = await api.prepare({ kind: 'umu', path: '/p/umu-run', own: true }, () => {});
  const file = [...files.keys()][0] || (await (async () => { await o.start({}, [], '/j', '/j/a.exe', []); return [...files.keys()][0]; })());
  o.watch('Jeu');
  files.set(file, 'INFO: Downloading steamrt4 (latest), please wait...\n');
  await timers[0]();
  assert.strictEqual(said[0][1], false);
  files.set(file, 'ValueError: Digest mismatched: SteamLinuxRuntime_4.tar.xz\n');
  for (const t of timers.slice(1)) await t();
  assert.strictEqual(said.length, 2);
  assert.strictEqual(said[1][1], true);
  assert.match(said[1][0], /« Jeu » n'a pas démarré/);
});
