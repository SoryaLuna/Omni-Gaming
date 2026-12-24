'use strict';
// 1.2.2 : Linux — choix du Proton, jeux Steam et GOG en version Linux, EA / Ubisoft / Battle.net dans Faugus et Lutris.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const proton = require('../src/core/proton');
const stores = require('../src/core/linuxstores');
const gog = require('../src/core/gog');
const sd = require('../src/core/steamdl');
const lib = require('../src/core/library');
const linuxgames = require('../src/core/linuxgames');
const { defaultExec } = require('../src/core/exec');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const P = path.posix;
const posix = process.platform !== 'win32';
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'omni-122-'));
const put = async (file, text) => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, text); };

// ---------- Réglage de compatibilité de Steam ----------

const VDF = ['"InstallConfigStore"', '{', '\t"Software"', '\t{', '\t\t"Valve"', '\t\t{', '\t\t\t"Steam"', '\t\t\t{', '\t\t\t\t"AutoUpdateWindowEnabled"\t\t"0"',
  '\t\t\t\t"CompatToolMapping"', '\t\t\t\t{', '\t\t\t\t\t"0"', '\t\t\t\t\t{', '\t\t\t\t\t\t"name"\t\t"proton_experimental"', '\t\t\t\t\t\t"config"\t\t""', '\t\t\t\t\t\t"priority"\t\t"75"', '\t\t\t\t\t}',
  '\t\t\t\t}', '\t\t\t}', '\t\t}', '\t}', '\t"Autre"\t\t"a \\"b\\" c"', '}', ''].join('\n');

test('Proton dans Steam : ajouter, changer et retirer le choix d\'un jeu sans toucher au reste', () => {
  assert.deepEqual(proton.mappings(VDF), { 0: 'proton_experimental' });
  const added = proton.setMapping(VDF, '620', 'GE-Proton10-1');
  assert.deepEqual(proton.mappings(added), { 0: 'proton_experimental', 620: 'GE-Proton10-1' });
  const changed = proton.setMapping(added, '620', 'proton_9');
  assert.equal(proton.mappings(changed)['620'], 'proton_9');
  assert.equal(proton.setMapping(changed, '620', ''), VDF, 'retirer le choix rend le fichier d\'origine');
  assert.equal(proton.setMapping(VDF, '620', ''), VDF);
  assert.throws(() => proton.setMapping(VDF, '620', 'x"\n{'), /Nom de Proton/);
  assert.throws(() => proton.setMapping(VDF, '../1', 'proton_9'), /Numéro/);
  assert.throws(() => proton.setMapping('"Autre"\n{\n}\n', '620', 'proton_9'), /rien n'a été changé/);
  const none = VDF.replace(/\t\t\t\t"CompatToolMapping"[\s\S]*?\n\t\t\t\t}\n/, '');
  assert.deepEqual(proton.mappings(proton.setMapping(none, '10', 'proton_9')), { 10: 'proton_9' });
});

test('Proton dans Steam : l\'ancien fichier est gardé à côté', { skip: !posix }, async () => {
  const dir = await tmp();
  await put(path.join(dir, 'config', 'config.vdf'), VDF);
  assert.deepEqual(await proton.applyMapping(dir, '620', 'proton_9'), { changed: true });
  assert.equal(await fs.readFile(path.join(dir, 'config', 'config.vdf.omni-backup'), 'utf8'), VDF);
  assert.equal(proton.mappings(await fs.readFile(path.join(dir, 'config', 'config.vdf'), 'utf8'))['620'], 'proton_9');
});

// ---------- Détection et téléchargement ----------

async function fakeProton(root, name, vdfName) {
  await put(path.join(root, name, 'proton'), '#!/usr/bin/env python3\n');
  if (vdfName) await put(path.join(root, name, 'compatibilitytool.vdf'), '"compatibilitytools"\n{\n\t"compat_tools"\n\t{\n\t\t"' + vdfName + '"\n\t\t{\n\t\t\t"display_name" "' + vdfName + '"\n\t\t}\n\t}\n}\n');
}

test('Proton détectés : Steam, bibliothèques, Nix (GLF-OS) ; GE d\'abord, les plus récents en tête', { skip: !posix }, async () => {
  const home = await tmp();
  const store = path.join(home, 'store');
  const tools = path.join(home, '.local', 'share', 'Steam', 'compatibilitytools.d');
  await fakeProton(tools, 'GE-Proton9-5', 'GE-Proton9-5');
  await fakeProton(tools, 'GE-Proton10-1', 'GE-Proton10-1');
  await fakeProton(tools, 'UMU-Proton-9.0-4e');
  await fakeProton(path.join(home, '.local', 'share', 'Steam', 'steamapps', 'common'), 'Proton 9.0 (Beta)');
  await fakeProton(store, 'abcdefghijklmnopqrstuvwxyz012345-proton-ge-bin-GE-Proton10-9-steamcompattool', 'GE-Proton');
  await fs.mkdir(path.join(tools, 'pas-un-proton'), { recursive: true });
  const list = await proton.detect({ home, env: {}, nixStore: store });
  assert.deepEqual(list.map(t => t.id), ['GE-Proton10-9', 'GE-Proton10-1', 'GE-Proton9-5', 'UMU-Proton-9.0-4e', 'Proton 9.0 (Beta)']);
  assert.equal(list.at(-1).internal, 'proton_9');
  assert.equal(list[0].source, 'systeme');
  assert.equal(proton.pickAuto(list).id, 'GE-Proton10-9');
  assert.equal(proton.choose(list, 'GE-Proton9-5').id, 'GE-Proton9-5');
  assert.equal(proton.choose(list, 'GE-Proton8-1').id, 'GE-Proton10-9', 'disparu : le plus récent de la même famille');
  assert.equal(proton.choose(list, 'UMU-Proton').id, 'UMU-Proton-9.0-4e');
});

test('Proton téléchargé : page officielle, empreinte vérifiée, supprimable ; un fichier abîmé est rejeté', { skip: !posix }, async () => {
  const home = await tmp();
  const src = await tmp();
  await fakeProton(src, 'GE-Proton99-1', 'GE-Proton99-1');
  execFileSync('tar', ['-czf', path.join(src, 'a.tar.gz'), '-C', src, 'GE-Proton99-1']);
  const bytes = await fs.readFile(path.join(src, 'a.tar.gz'));
  const base = 'https://github.com/GloriousEggroll/proton-ge-custom/releases/download/GE-Proton99-1/';
  const release = { tag_name: 'GE-Proton99-1', assets: [
    { name: 'GE-Proton99-1-x86_64.tar.gz', size: bytes.length, browser_download_url: base + 'GE-Proton99-1-x86_64.tar.gz' },
    { name: 'GE-Proton99-1-x86_64.sha512sum', browser_download_url: base + 'GE-Proton99-1-x86_64.sha512sum' }] };
  let good = crypto.createHash('sha512').update(bytes).digest('hex');
  const fetchImpl = async url => {
    if (url.startsWith('https://api.github.com/repos/GloriousEggroll/')) return { ok: true, json: async () => release };
    if (url.endsWith('.sha512sum')) return { ok: true, text: async () => good + '  GE-Proton99-1-x86_64.tar.gz\n' };
    return { ok: true, body: (async function * () { yield bytes; })() };
  };
  const o = { home, env: { PATH: process.env.PATH }, fetchImpl, exec: defaultExec, list: [] };
  const real = good;
  good = '0'.repeat(128);
  await assert.rejects(proton.install('ge', o), /empreinte/);
  good = real;
  const phases = new Set();
  const r = await proton.install('ge', Object.assign({ onProgress: p => phases.add(p.phase) }, o));
  assert.equal(r.ok, true);
  assert.equal(r.tool.id, 'GE-Proton99-1');
  assert.equal(r.tool.removable, true);
  assert.deepEqual([...phases], ['download', 'extract']);
  const root = path.join(home, '.local', 'share', 'Steam', 'compatibilitytools.d');
  assert.deepEqual(await fs.readdir(root), ['GE-Proton99-1'], 'aucun fichier temporaire ne reste');
  assert.equal(await proton.remove({ removable: true, path: path.join(src, 'GE-Proton99-1') }), false, 'jamais un Proton qu\'Omni n\'a pas installé');
  assert.equal(await proton.remove(r.tool), true);
  assert.deepEqual(await fs.readdir(root), []);
  const evil = async () => ({ ok: true, json: async () => ({ tag_name: 'x', assets: release.assets.map(a => Object.assign({}, a, { browser_download_url: 'https://example.org/' + a.name })) }) });
  await assert.rejects(proton.latest('ge', evil), /refusé/);
});

// ---------- Steam et GOG en version Linux ----------

test('Aurelia : systèmes du jeu et « --platform » à l\'installation', async () => {
  const calls = [];
  const spawned = [];
  const a = sd.createAurelia({
    resolveTool: async () => ({ ok: true, path: '/o/aurelia' }), configDir: '/c', platform: 'linux', env: { PATH: '/usr/bin' }, fs: { mkdir: async () => {} }, pollMs: 100000,
    exec: async (f, args) => { calls.push(args); return { code: 0, stdout: JSON.stringify({ platforms: ['Windows', 'Linux'] }), stderr: '' }; },
    spawn: (f, args) => { spawned.push(args); const { EventEmitter } = require('events'); const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.stdin = { end() {}, write() {}, on() {} }; c.kill = () => {}; setImmediate(() => c.emit('close', 0)); return c; }
  });
  assert.deepEqual(await a.platforms('620'), ['windows', 'linux']);
  assert.equal(await a.platforms('x'), null);
  const run = await a.startInstall('620', '/home/a/SteamLibrary', () => {}, { build: 'linux' });
  await run.done;
  assert.deepEqual(spawned[0], ['install', '620', '--library', '/home/a/SteamLibrary', '--platform', 'linux']);
});

test('GOG : la réponse pour la version Linux (tailles à la racine) ; sans version Linux : null', async () => {
  const dir = await tmp();
  let out = JSON.stringify({ download_size: 500, disk_size: 900, languages: ['en-US'], folder_name: 'Jeu', versionName: '1.2.3', builds: null });
  const calls = [];
  const g = gog.createGogdl({ resolveTool: async () => ({ ok: true, path: '/o/gogdl' }), authFile: path.join(dir, 'auth.json'), exec: async (f, args) => { calls.push(args); return { code: 0, stdout: out, stderr: '' }; } });
  const info = await g.info('123', 'fr', 'linux');
  assert.equal(info.installBytes, 900);
  assert.equal(info.downloadBytes, 500);
  assert.equal(info.folderName, 'Jeu');
  assert.ok(calls[0].join(' ').includes('--platform linux'));
  out = '{}';
  assert.equal(await g.info('123', 'fr', 'linux'), null);
});

// ---------- EA, Ubisoft, Battle.net dans Faugus et Lutris ----------

const REG = ['WINE REGISTRY Version 2', '', '[Software\\\\Wow6432Node\\\\Ubisoft\\\\Launcher\\\\Installs\\\\720] 1700000000', '#time=1d0',
  '"InstallDir"="C:/Program Files (x86)/Ubisoft/Ubisoft Game Launcher/games/Far Cry 5/"', '',
  '[Software\\\\Wow6432Node\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Uninstall\\\\Uplay Install 720] 1700000000', '"DisplayName"="Far Cry 5"', '',
  '[Software\\\\Wow6432Node\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Uninstall\\\\Diablo IV] 1700000000', '"DisplayName"="Diablo IV"',
  '"InstallLocation"="C:\\\\Program Files (x86)\\\\diablo iv"', '"Publisher"="Blizzard Entertainment"', '',
  '[Software\\\\Autre] 1700000000', '"InstallDir"="C:\\\\x"', ''].join('\n');

test('registre de Wine : jeux Ubisoft et Battle.net lus, le reste ignoré', () => {
  const games = stores.registryGames(REG);
  assert.deepEqual(games.map(g => [g.launcher, g.title]), [['Ubisoft', 'Far Cry 5'], ['Battle.net', 'Diablo IV']]);
  assert.equal(games[1].winPath, 'C:\\Program Files (x86)\\diablo iv');
});

async function faugusHome() {
  const home = await tmp();
  const prefix = path.join(home, 'Faugus', 'ubisoft-connect');
  const pf = path.join(prefix, 'drive_c', 'Program Files (x86)');
  const exe = path.join(pf, 'Ubisoft', 'Ubisoft Game Launcher', 'UbisoftConnect.exe');
  await put(exe, 'x');
  await put(path.join(pf, 'Battle.net', 'Battle.net.exe'), 'x');
  await fs.mkdir(path.join(pf, 'Ubisoft', 'Ubisoft Game Launcher', 'games', 'Far Cry 5'), { recursive: true });
  await fs.mkdir(path.join(pf, 'Diablo IV'), { recursive: true });   // casse différente de celle du registre
  await put(path.join(prefix, 'system.reg'), REG);
  await put(path.join(home, '.local', 'share', 'faugus-launcher', 'games.json'), JSON.stringify([{ gameid: 'ubisoft-connect', title: 'Ubisoft Connect', path: exe, prefix }]));
  return { home, prefix };
}
const fsDeps = home => ({
  home, env: {}, exists: async p => { try { await fs.access(p); return true; } catch (e) { return false; } },
  readFile: f => fs.readFile(f, 'utf8'), readdir: d => fs.readdir(d)
});

test('Faugus : Ubisoft Connect et Battle.net trouvés, avec leurs jeux', { skip: !posix }, async () => {
  const { home, prefix } = await faugusHome();
  const r = await linuxgames.detect(fsDeps(home));
  assert.deepEqual(r.stores.launchers.Ubisoft, { app: 'faugus', open: 'faugus:run/ubisoft-connect', prefix });
  assert.equal(r.stores.launchers['Battle.net'].open, '', 'pas de raccourci propre à Battle.net');
  assert.deepEqual(r.stores.games.map(g => [g.launcher, g.title, g.open]), [['Ubisoft', 'Far Cry 5', 'faugus:run/ubisoft-connect'], ['Battle.net', 'Diablo IV', '']]);
  assert.equal(r.stores.games[1].installPath, P.join(prefix, 'drive_c', 'Program Files (x86)', 'Diablo IV'));
});

test('Lutris : préfixe et programme lus dans la fiche du jeu', () => {
  const cfg = stores.parseLutrisConfig('game:\n  exe: \'/home/a/Games/ea-app/drive_c/Program Files/EA/EADesktop.exe\'\n  prefix: /home/a/Games/ea-app\nsystem:\n  prefix: /autre\n');
  assert.equal(cfg.prefix, '/home/a/Games/ea-app');
  const [p] = stores.prefixesOf([], [{ id: 4, slug: 'ea-app', title: 'EA app', runner: 'wine', installPath: '/home/a/Games/ea-app' }], [Object.assign({ slug: 'ea-app' }, cfg)]);
  assert.equal(p.prefix, '/home/a/Games/ea-app');
  assert.equal(stores.launcherEntry('EA', p.entries).open, 'lutris:rungameid/4');
  assert.equal(stores.launcherEntry('Ubisoft', p.entries), null);
});

test('jeux des launchers Linux : ajoutés à la bibliothèque, ouverts avec Faugus, retirés quand ils disparaissent', { skip: !posix }, async () => {
  const { home } = await faugusHome();
  const dir = await tmp();
  const spawned = [];
  let detected = () => linuxgames.detect(fsDeps(home));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: () => {}, emit: () => {}, fileExists: async () => true,
    linuxDetect: () => detected(),
    linuxApps: { find: async name => (name === 'faugus' ? { file: '/usr/bin/faugus-launcher', args: [], env: {} } : null) },
    spawnDetached: async (f, a) => spawned.push([f, a])
  });
  await svc.init();
  const r = await svc._syncLinuxLaunchers();
  assert.equal(r.ok, true, JSON.stringify(r));
  const game = svc.library.games.find(g => g.title === 'Far Cry 5');
  assert.equal(game.sources[0].launcher, 'Ubisoft');
  assert.equal(game.sources[0].installed, true);
  assert.equal(svc.settings.linuxStores.Ubisoft.open, 'faugus:run/ubisoft-connect');
  assert.equal((await svc.launch(game.id, 0, 'play')).ok, true);
  assert.deepEqual(spawned[0], ['/usr/bin/faugus-launcher', ['--game', 'ubisoft-connect']]);
  // « Installer » un autre jeu Ubisoft : le launcher officiel s'ouvre ; un jeu EA (absent) : Faugus s'ouvre avec une phrase claire.
  lib.upsert(svc.library, { title: 'Anno', launcher: 'Ubisoft', externalId: '9' }, '2026-01-01T00:00:00.000Z');
  lib.upsert(svc.library, { title: 'Jeu EA', launcher: 'EA', externalId: '1' }, '2026-01-01T00:00:00.000Z');
  const anno = svc.library.games.find(g => g.title === 'Anno');
  const ea = svc.library.games.find(g => g.title === 'Jeu EA');
  assert.match((await svc.launch(anno.id, 0, 'install')).message, /Ubisoft Connect s'ouvre \(avec Faugus\)/);
  assert.match((await svc.launch(ea.id, 0, 'install')).message, /EA app n'y a pas été trouvé/);
  assert.deepEqual(spawned.at(-1), ['/usr/bin/faugus-launcher', []]);
  detected = async () => ({ games: [], lines: [], warnings: [], stores: { launchers: {}, games: [], lines: [] } });
  await svc._syncLinuxLaunchers();
  assert.equal(game.sources[0].installed, false);
});

test('choix du Proton d\'un jeu Steam : attend la fermeture de Steam, puis écrit', { skip: !posix }, async () => {
  const home = await tmp();
  const dir = await tmp();
  const steamDir = path.join(home, '.local', 'share', 'Steam');
  await put(path.join(steamDir, 'config', 'config.vdf'), VDF);
  await fakeProton(path.join(steamDir, 'compatibilitytools.d'), 'GE-Proton10-1', 'GE-Proton10-1');
  let running = true;
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: () => {}, emit: () => {},
    proton: { home, env: {}, fs, steamRunning: async () => running }
  });
  svc._steamDir = async () => steamDir;
  await svc.init();
  lib.upsert(svc.library, { title: 'Portal 2', launcher: 'Steam', externalId: '620', installed: true }, '2026-01-01T00:00:00.000Z');
  const g = svc.library.games[0];
  const info = await svc.protonForGame(g.id, 0);
  assert.equal(info.ok, true);
  assert.equal(info.steam, true);
  assert.deepEqual(info.list.map(t => t.id), ['GE-Proton10-1']);
  const r = await svc.protonSetGame(g.id, 0, 'GE-Proton10-1');
  assert.match(r.message, /Steam est ouvert/);
  assert.equal(g.sources[0].protonPending, true);
  assert.equal(proton.mappings(await fs.readFile(path.join(steamDir, 'config', 'config.vdf'), 'utf8'))['620'], undefined);
  running = false;
  await svc._applyPendingProton();
  assert.equal(g.sources[0].protonPending, undefined);
  assert.equal(proton.mappings(await fs.readFile(path.join(steamDir, 'config', 'config.vdf'), 'utf8'))['620'], 'GE-Proton10-1');
  await svc.protonSetGame(g.id, 0, '');
  assert.equal(proton.mappings(await fs.readFile(path.join(steamDir, 'config', 'config.vdf'), 'utf8'))['620'], undefined);
  assert.equal((await svc.protonSetGame(g.id, 0, 'inconnu')).ok, false);
});
