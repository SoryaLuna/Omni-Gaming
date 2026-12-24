'use strict';
// 1.2.10 : Flatpak (lancer sur l'ordinateur, voir ses dossiers, mise à jour, désinstallation), AppImage sans FUSE2, dossier de travail des jeux GOG.
const test = require('node:test');
const assert = require('node:assert');
const nodefs = require('fs');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');

const flathost = require('../src/core/flathost');
const { FlatpakUpdater, INSTALL, assetName } = require('../src/core/flatpakupdate');
const { ExeUpdater } = require('../src/core/exeupdate');
const selfmanage = require('../src/core/selfmanage');
const autostart = require('../src/core/autostart');
const power = require('../src/core/power');
const out = require('../src/core/linuxgameout');
const { Service } = require('../src/core/service');

const ROOT = path.join(__dirname, '..');
const read = (...p) => nodefs.readFileSync(path.join(ROOT, ...p), 'utf8');
const ID = 'io.github.SoryaLuna.OmniGaming';
const linux = process.platform === 'linux';
const HOST_ENV = 'HOME=/home/lea\0PATH=/usr/bin:/bin\0LANG=fr_FR.UTF-8\0';

function makeHost(extra) {
  const calls = [];
  const host = flathost.createHost(Object.assign({
    platform: 'linux', env: { FLATPAK_ID: ID, HOME: '/home/lea', PATH: '/app/bin', TMPDIR: '/run/x', ZYPAK_BIN: '1' },
    existsSync: f => f === '/.flatpak-info' || f === '/home/lea/Bureau',
    execFileSync: () => HOST_ENV,
    exec: async (f, a) => { calls.push([f, a]); return { code: 0, stdout: '' }; }
  }, extra));
  return { host, calls };
}

test('Flatpak : reconnu seulement sous Linux, dans un vrai bac à sable', () => {
  const no = { existsSync: () => false, execFileSync: () => HOST_ENV };
  assert.equal(flathost.createHost(Object.assign({ platform: 'win32', env: { FLATPAK_ID: ID } }, no, { existsSync: () => true })), null);
  assert.equal(flathost.createHost(Object.assign({ platform: 'linux', env: {} }, no, { existsSync: () => true })), null);
  assert.equal(flathost.createHost(Object.assign({ platform: 'linux', env: { FLATPAK_ID: ID } }, no)), null);
  const { host } = makeHost();
  assert.equal(host.home, '/home/lea');
  assert.equal(host.env.OMNI_FLATPAK, ID);
  assert.equal(host.env.PATH, '/usr/bin:/bin', 'les réglages de l\'ordinateur, pas ceux du bac à sable');
  assert.deepEqual(host.command, ['flatpak', 'run', ID]);
});

test('Flatpak : on ne transmet à l\'ordinateur que ce qu\'Omni ajoute, jamais les réglages du bac à sable', () => {
  const { host } = makeHost();
  const a = host.args('umu-run', ['/j/a.exe', '-x y'], { cwd: '/j', env: Object.assign({}, host.env, { TMPDIR: '/run/x', ZYPAK_BIN: '1', PATH: '/app/bin', WINEPREFIX: '/p', PROTONPATH: '/q' }), watch: true });
  assert.deepEqual(a, ['--host', '--watch-bus', '--directory=/j', '--env=WINEPREFIX=/p', '--env=PROTONPATH=/q', 'umu-run', '/j/a.exe', '-x y']);
});

test('Flatpak : les dossiers cachés par le bac à sable sont demandés à l\'ordinateur, pas les autres', async () => {
  for (const p of ['/usr/bin/steam', '/var/lib/flatpak', '/etc/os-release', '/run/current-system/sw/bin/env', '/home/lea/.local/share/flatpak/exports']) assert.ok(flathost.hidden(p), p);
  for (const p of ['/home/lea/.steam', '/run/media/lea/Jeux', '/var/home/lea', '/var/mnt/jeux', '/mnt/jeux', '/home/lea/.var/app/com.valvesoftware.Steam']) assert.ok(!flathost.hidden(p), p);
  const { host, calls } = makeHost();
  assert.equal(await host.exists('/usr/bin/steam'), true);
  assert.deepEqual(calls[0], ['flatpak-spawn', ['--host', '--watch-bus', '--directory=/home/lea', 'test', '-e', '/usr/bin/steam']]);
});

test('Flatpak : la liste des programmes de l\'ordinateur est relue (nom, ligne de commande, repères Steam)', async () => {
  const snap = 'E\t/proc/42/exe\t/usr/bin/wine\0C/proc/42/cmdline:wine\0C/proc/42/cmdline:C:\\jeu.exe\0S/proc/42/stat:42 (jeu.exe) S 1\0V/proc/42/environ:SteamAppId=5\0';
  const { host } = makeHost({ exec: async () => ({ code: 0, stdout: snap }) });
  const p = host.procFs().promises;
  assert.deepEqual(await p.readdir('/proc'), ['42']);
  assert.equal(await p.readlink('/proc/42/exe'), '/usr/bin/wine');
  const read1 = async f => { const h = await p.open(f); const b = Buffer.alloc(100); const r = await h.read(b, 0, 100, 0); return b.toString('utf8', 0, r.bytesRead); };
  assert.equal(await read1('/proc/42/cmdline'), 'wine\0C:\\jeu.exe');
  assert.equal(await read1('/proc/42/environ'), 'SteamAppId=5');
  await assert.rejects(p.readlink('/proc/43/exe'), { code: 'ENOENT' });
});

test('Flatpak : la demande de liste des programmes marche avec le vrai « sh » de Linux', { skip: !linux }, () => {
  const text = execFileSync('/bin/sh', ['-c', flathost.SNAPSHOT], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const me = flathost.parseSnapshot(text).get(String(process.pid));
  assert.ok(me && me.exe && me.cmdline.length && me.stat.startsWith(process.pid + ' ('), 'le programme de test est retrouvé');
});

test('Flatpak : dossiers Bureau et Téléchargements de la personne', () => {
  const { host } = makeHost({ readFileSync: () => 'XDG_DESKTOP_DIR="$HOME/Bureau"\nXDG_DOWNLOAD_DIR="$HOME/absent"\nXDG_DOCUMENTS_DIR="$HOME/"\n' });
  assert.deepEqual(host.userDirs(), { desktop: '/home/lea/Bureau' });
});

test('Flatpak : un programme lancé sans l\'attendre ne retient pas Omni ouvert dans le bac à sable', async () => {
  const spawned = [];
  const { host } = makeHost({ spawn: (f, a) => { spawned.push(a); return { once: (e, cb) => { if (e === 'spawn') cb(); }, on: () => {}, unref: () => {} }; } });
  await host.spawnDetached('steam', ['-silent'], '/home/lea');
  host.relaunch(['--omni-console']);
  assert.deepEqual(spawned[0], ['--host', '--directory=/home/lea', 'setsid', '-f', 'steam', '-silent']);
  assert.deepEqual(spawned[1].slice(2), ['setsid', '-f', 'sh', '-c', 'sleep 2; exec flatpak run "$@"', 'omni', ID, '--omni-console']);
});

// ---------- Mise à jour ----------

const BODY = Buffer.from('contenu du flatpak');
const SUM = crypto.createHash('sha256').update(BODY).digest('hex');
const URL_OK = 'https://github.com/SoryaLuna/Omni-Gaming/releases/download/v1.3.0/' + assetName('1.3.0');

async function makeUpdater(asset, installed, extra) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-fp-'));
  const release = { tag_name: 'v1.3.0', body: 'notes', assets: [Object.assign({ name: assetName('1.3.0'), size: BODY.length, digest: 'sha256:' + SUM, browser_download_url: URL_OK }, asset)] };
  const events = [];
  const spawned = [];
  let quit = 0;
  const u = new FlatpakUpdater(Object.assign({
    host: { id: ID, home: dir }, installed: installed || '1.2.0', dir, quit: () => { quit++; },
    spawn: (f, a) => { spawned.push([f, a]); return { on: () => {}, unref: () => {} }; },
    fetchImpl: async url => /api\.github/.test(url) ? { ok: true, status: 200, json: async () => release } : { ok: true, status: 200, body: new Response(BODY).body }
  }, extra));
  for (const e of ['update-available', 'update-not-available', 'update-downloaded', 'error']) u.on(e, () => events.push(e));
  u.autoDownload = false;
  return { u, dir, events, spawned, quits: () => quit };
}

test('Flatpak : une nouvelle version est téléchargée, vérifiée, puis installée par l\'ordinateur', async () => {
  const t = await makeUpdater();
  await t.u.checkForUpdates();
  await t.u.downloadUpdate();
  assert.deepEqual(t.events, ['update-available', 'update-downloaded']);
  const file = path.join(t.dir, assetName('1.3.0'));
  assert.equal(await fs.readFile(file, 'utf8'), BODY.toString());
  t.u.quitAndInstall();
  t.u.installOnQuit();
  assert.equal(t.spawned.length, 1, 'une seule installation');
  assert.equal(t.quits(), 1);
  const [cmd, a] = t.spawned[0];
  assert.equal(cmd, 'flatpak-spawn');
  assert.deepEqual(a, ['--host', '--directory=/', 'setsid', '-f', 'sh', '-c', INSTALL, 'omni-maj', ID, file, path.join(t.dir, 'maj.log'), '1']);
});

test('Flatpak : fichier modifié, sans empreinte, venu d\'ailleurs ou plus ancien : rien n\'est installé', async () => {
  const bad = await makeUpdater({ digest: 'sha256:' + '0'.repeat(64) });
  await bad.u.checkForUpdates();
  await assert.rejects(bad.u.downloadUpdate(), /empreinte/);
  assert.deepEqual((await fs.readdir(bad.dir)), [], 'aucun fichier gardé');
  bad.u.quitAndInstall();
  assert.equal(bad.spawned.length, 0);

  const none = await makeUpdater({ digest: null });
  await none.u.checkForUpdates();
  await assert.rejects(none.u.downloadUpdate(), /empreinte/);

  const elsewhere = await makeUpdater({ browser_download_url: 'https://exemple.invalid/x.flatpak' });
  await elsewhere.u.checkForUpdates();
  assert.deepEqual(elsewhere.events, ['update-not-available']);

  const same = await makeUpdater({}, '1.3.0');
  await same.u.checkForUpdates();
  assert.deepEqual(same.events, ['update-not-available']);
});

test('Flatpak : le script d\'installation choisit la bonne portée, note un échec et rouvre Omni si demandé', { skip: !linux }, async () => {
  const run = async (mode, again) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni fp-'));
    const bin = path.join(dir, 'bin');
    await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'flatpak'), '#!/bin/sh\necho "$*" >> "' + dir + '/appels"\ncase "$1" in info) [ "' + mode + '" != systeme ] ;; install) [ "' + mode + '" != echec ] ;; *) exit 0 ;; esac\n', { mode: 0o755 });
    const file = path.join(dir, 'neuf.flatpak');
    await fs.writeFile(file, 'x');
    const r = spawnSync('/bin/sh', ['-c', INSTALL, 'omni-maj', ID, file, path.join(dir, 'maj.log'), again ? '1' : ''], { env: { PATH: bin + ':/usr/bin:/bin' } });
    assert.equal(r.status, 0);
    return { dir, file, calls: (await fs.readFile(path.join(dir, 'appels'), 'utf8')).trim().split('\n') };
  };
  const user = await run('perso', true);
  assert.ok(user.calls.includes('install --user -y --noninteractive --or-update --bundle ' + user.file), user.calls.join('|'));
  assert.equal(user.calls.at(-1), 'run ' + ID);
  assert.equal(nodefs.existsSync(user.file), false, 'fichier effacé après réussite');
  const system = await run('systeme', false);
  assert.ok(system.calls.some(c => c.startsWith('install --system ')), system.calls.join('|'));
  assert.ok(!system.calls.some(c => c.startsWith('run ')));
  const failed = await run('echec', false);
  const logged = [];
  const u = new FlatpakUpdater({ host: { id: ID, home: failed.dir }, dir: failed.dir, log: m => logged.push(m) });
  assert.equal(await u.reportLast(), true);
  assert.match(logged[0], /échoué/);
  assert.equal(await u.reportLast(), false, 'signalé une seule fois');
});

test('Flatpak : l\'écran des mises à jour est le même que pour le .exe et l\'AppImage', () => {
  const up = new ExeUpdater({ autoUpdater: { on: () => {} }, isPackaged: true, platform: 'linux', appImage: '', flatpak: true, installed: '1.2.0', log: () => {}, getAuto: () => true });
  assert.equal(up.supported(), true);
  assert.equal(up.snapshot().kind, 'flatpak');
  const main = read('src', 'main.js');
  assert.match(main, /new FlatpakUpdater\(\{/);
  assert.match(main, /flatUpdater\.installOnQuit\(\)/);
});

// ---------- Démarrage, désinstallation ----------

test('Flatpak : démarrage avec le système et « redémarrer l\'ordinateur puis rouvrir Omni » passent par « flatpak run »', () => {
  const p = autostart.plan({ env: { HOME: '/home/lea' }, command: ['flatpak', 'run', ID] });
  assert.ok(p.ok);
  assert.match(p.content, new RegExp('\\nExec="?flatpak"? "?run"? "?' + ID.replace(/\./g, '\\.')));
  const e = power.onceEntry({ env: { HOME: '/home/lea' }, command: ['flatpak', 'run', ID] }, 'console');
  assert.ok(e && JSON.stringify(e).includes(ID), JSON.stringify(e));
});

test('Flatpak : la désinstallation retire le Flatpak puis les seuls fichiers donnés', { skip: !linux }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni des-'));
  const bin = path.join(dir, 'bin');
  await fs.mkdir(bin);
  await fs.writeFile(path.join(bin, 'flatpak'), '#!/bin/sh\necho "$*" >> "' + dir + '/appels"\n', { mode: 0o755 });
  const data = path.join(dir, 'données; rm -rf x');
  const keep = path.join(dir, 'garder');
  const empty = path.join(dir, 'vide');
  for (const d of [data, keep, empty]) await fs.mkdir(d);
  const c = selfmanage.flatpakCleanup({ appId: ID, paths: [data], emptyDirs: [empty] });
  assert.equal(c.file, 'flatpak-spawn');
  const i = c.args.indexOf('sh');
  const r = spawnSync('/bin/sh', c.args.slice(i + 1), { env: { PATH: bin + ':/usr/bin:/bin' } });
  assert.equal(r.status, 0, String(r.stderr));
  assert.ok((await fs.readFile(path.join(dir, 'appels'), 'utf8')).includes('uninstall -y --noninteractive ' + ID));
  assert.equal(nodefs.existsSync(data), false);
  assert.equal(nodefs.existsSync(empty), false);
  assert.equal(nodefs.existsSync(keep), true);
});

// ---------- Lancer un jeu ----------

const BIN = n => '/usr/bin/' + n;
const OWN = { kind: 'umu', path: '/home/lea/.config/Omni Gaming/outils/umu/umu-run', own: true };

function makeOut(o) {
  const state = { exec: [], logged: [] };
  const api = out.createGameOut(Object.assign({
    env: { PATH: '/usr/bin' }, home: '/home/lea', now: () => 1, sandboxed: true,
    exists: async f => ['systemd-run', 'true', 'env'].map(BIN).includes(f),
    exec: async (f, a) => { state.exec.push(a.slice(a.indexOf('--') + 1)); return { code: 0 }; },
    spawn: async () => {}, python: async () => null,
    fs: { mkdir: async () => {}, readdir: async () => [], writeFile: async () => {}, readFile: async () => '', unlink: async () => {} },
    later: () => {}
  }, o));
  return { api, state, say: m => state.logged.push(m) };
}

test('Flatpak : le jeu est confié à l\'ordinateur, sans « steam-run » hors NixOS', async () => {
  const { api, say, state } = makeOut();
  const g = await api.prepare(OWN, say);
  assert.equal(g.outside, true, state.logged.join(' / '));
  assert.equal(g.flatpak, true);
  const w = g.wrapper({ WINEPREFIX: '/p' }, [], 'Epic');
  assert.ok(w.startsWith('\'flatpak-spawn\' \'--host\' \'' + BIN('systemd-run') + '\''), w);
  assert.ok(w.endsWith('\'--\' \'' + OWN.path + '\''), w);
});

test('Flatpak avec Wine seul : le jeu part aussi sur l\'ordinateur ; les jetons Amazon suivent sans être écrits dans la commande', async () => {
  const wine = { kind: 'wine', path: '/usr/bin/wine' };
  const g = await makeOut().api.prepare(wine, () => {});
  assert.equal(g.outside, false);
  assert.equal(g.flatpak, true);
  assert.ok(g.wrapper({ WINEPREFIX: '/p' }, [], 'GOG').startsWith('\'flatpak-spawn\' \'--host\' \'--env=WINEPREFIX=/p\' \'setsid\' \'-f\' \'/bin/sh\''));
  const amazon = g.wrapper({}, [], 'Amazon');
  for (const k of out.AMAZON_ENV) assert.ok(amazon.includes('--env=' + k + '="$' + k + '"'), k);
  assert.equal(await makeOut({ sandboxed: false }).api.prepare(wine, () => {}), null, 'sans Flatpak ni AppImage, rien ne change');
});

test('GOG : le jeu démarre dans le dossier demandé par GOG', async () => {
  const s = Object.create(Service.prototype);
  s.platform = 'linux';
  s.linuxRun = null;
  s.installFs = { readFile: async () => JSON.stringify({ playTasks: [{ isPrimary: true, type: 'FileTask', path: 'bin\\jeu.exe', workingDir: 'bin' }] }) };
  const src = { launcher: 'GOG', installPath: '/jeux/a', externalId: '123' };
  assert.equal(await s._gogWorkDir(src, '/jeux/a/bin/jeu.exe'), '/jeux/a/bin');
  assert.equal(await s._gogWorkDir(src, '/jeux/a/autre.exe'), '');
  assert.equal(await s._gogWorkDir(Object.assign({}, src, { launcher: 'Epic' }), '/jeux/a/bin/jeu.exe'), '');
});

// ---------- Fabrication ----------

test('1.2.10 fabrication : AppImage sans FUSE2, recette Flatpak cohérente avec le programme', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.build.toolsets.appimage, '1.0.3');
  const yml = read('linux', 'flatpak', ID + '.yml');
  assert.match(yml, new RegExp('^app-id: ' + ID.replace(/\./g, '\\.') + '$', 'm'));
  assert.equal(flathost.APP_ID, ID);
  for (const a of ['--filesystem=host', '--filesystem=~/.var/app', '--talk-name=org.freedesktop.Flatpak', '--device=all', '--filesystem=/run/udev:ro', '--share=network']) assert.ok(yml.includes('  - ' + a + '\n'), a);
  const sh = read('linux', 'flatpak', 'omni-gaming.sh');
  assert.match(sh, /export TMPDIR="\$XDG_RUNTIME_DIR\/app\/\$FLATPAK_ID"/);
  assert.match(sh, /exec zypak-wrapper \/app\/omni\/omni-gaming\.bin /);
  for (const f of ['construire.sh', 'omni-gaming.sh', ID + '.yml', ID + '.desktop']) assert.ok(!read('linux', 'flatpak', f).includes('\r'), f);
});
