'use strict';
// 1.2.17 : sous Linux, les sauvegardes des jeux Windows sont dans le « faux Windows » (drive_c) de Proton ou Wine. Vrai disque, dossiers temporaires.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('../src/core/saves/manifest');
const R = require('../src/core/saves/resolve');
const P = require('../src/core/saves/prefixes');
const { SaveManager } = require('../src/core/saves/manager');
const linuxrun = require('../src/core/linuxrun');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-pfx-'));
const rm = d => fs.rmSync(d, { recursive: true, force: true });
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const read = f => fs.readFileSync(f, 'utf8');
const user = (prefix, ...more) => path.join(prefix, 'drive_c', 'users', 'steamuser', ...more);

const MANIFEST = [
  'Omni Jeu:',
  '  files:',
  '    <winAppData>/OmniJeu/Saves:',
  '      tags:',
  '        - save',
  '      when:',
  '        - os: windows',
  'Vapeur Jeu:',
  '  files:',
  '    <winDocuments>/My Games/Vapeur:',
  '      tags:',
  '        - save',
  '      when:',
  '        - os: windows',
  '    <base>/profil:',
  '      tags:',
  '        - save',
  '      when:',
  '        - os: windows',
  '  steam:',
  '    id: 4444',
  'Chez Soi:',
  '  files:',
  '    <home>/ChezSoi:',
  '      tags:',
  '        - save',
  '      when:',
  '        - os: windows',
  ''
].join('\n');

const entries = async () => M.parseManifest(MANIFEST, { os: 'linux' });
const byName = async n => (await entries()).entries.find(e => e.name === n);

test('les chemins « Windows » sont gardés sous Linux et trouvés dans le dossier Proton d\'Omni', async () => {
  const home = tmp();
  try {
    const game = { id: 'e1', title: 'Omni Jeu', sources: [{ launcher: 'GOG', externalId: '1234', installed: true, omniInstalled: 'gogdl', installPath: path.join(home, 'Jeux', 'OmniJeu') }] };
    const prefix = linuxrun.prefixFor(home, 'GOG', '1234');
    put(user(prefix, 'AppData', 'Roaming', 'OmniJeu', 'saves', 'slot1.sav'), 'partie');   // « saves » en minuscules : la casse ne compte pas
    const e = await byName('Omni Jeu');
    assert.ok(e.files.length, 'la règle Windows n\'est plus jetée sous Linux');
    const ctx = R.makeContext({ platform: 'linux', homedir: home, env: {} });
    const worlds = await P.forGame(game, { home, env: {} });
    assert.deepStrictEqual(worlds, [{ prefix, users: ['steamuser'] }]);
    const loc = await R.locate(game, e, ctx, { worlds });
    assert.deepStrictEqual(loc.items.map(x => x.ph + ':' + x.rel), ['winAppData:OmniJeu/saves/slot1.sav']);
    assert.deepStrictEqual(loc.world, { prefix, user: 'steamuser' });
    const back = R.targetFor('winAppData', 'OmniJeu/Saves/slot1.sav', game, e, ctx, { world: loc.world });
    assert.strictEqual(back, user(prefix, 'AppData', 'Roaming', 'OmniJeu', 'saves', 'slot1.sav'), 'remis dans le dossier existant, sans en créer un second');
    assert.strictEqual(R.targetFor('winAppData', 'OmniJeu/a.sav', game, e, ctx), null, 'sans faux Windows, on ne devine pas');
  } finally { rm(home); }
});

test('jeu Steam : compatdata de sa bibliothèque, dossier d\'installation compris', async () => {
  const home = tmp();
  try {
    const lib = path.join(home, 'disque2', 'SteamLibrary');
    const install = path.join(lib, 'steamapps', 'common', 'Vapeur');
    const prefix = path.join(lib, 'steamapps', 'compatdata', '4444', 'pfx');
    put(user(prefix, 'Documents', 'My Games', 'Vapeur', 'a.sav'), 'a');
    put(path.join(install, 'profil', 'p.dat'), 'p');
    const game = { id: 's1', title: 'Vapeur Jeu', sources: [{ launcher: 'Steam', externalId: '4444', installed: true, installPath: install }] };
    const worlds = await P.forGame(game, { home, env: {} });
    assert.deepStrictEqual(worlds.map(w => w.prefix), [prefix]);
    const ctx = R.makeContext({ platform: 'linux', homedir: home, env: {} });
    const loc = await R.locate(game, await byName('Vapeur Jeu'), ctx, { worlds });
    assert.deepStrictEqual(loc.items.map(x => x.ph + ':' + x.rel).sort(), ['base:profil/p.dat', 'winDocuments:My Games/Vapeur/a.sav']);
  } finally { rm(home); }
});

test('Heroic, Faugus et Lutris : leur dossier est lu dans leurs fiches', async () => {
  const home = tmp();
  try {
    const hp = path.join(home, 'Games', 'Heroic', 'Prefixes', 'default', 'Jeu H');
    put(path.join(hp, 'pfx', 'drive_c', 'users', 'steamuser', '.ici'), '');
    put(path.join(home, '.var', 'app', 'com.heroicgameslauncher.hgl', 'config', 'heroic', 'GamesConfig', '999.json'), JSON.stringify({ 999: { winePrefix: hp }, version: 'v0' }));
    const fp = path.join(home, 'Faugus', 'jeu-f');
    put(path.join(fp, 'drive_c', 'users', 'marie', '.ici'), '');
    put(path.join(home, '.local', 'share', 'faugus-launcher', 'games.json'), JSON.stringify([{ gameid: 'jeu-f', title: 'Jeu F', path: '/x/JeuF/f.exe', prefix: fp }]));
    const lp = path.join(home, 'Games', 'jeu-l');
    put(path.join(lp, 'drive_c', 'users', 'marie', '.ici'), '');
    put(path.join(home, '.config', 'lutris', 'games', 'jeu-l-1690000000.yml'), 'game:\n  exe: ' + lp + '/drive_c/JeuL/l.exe\n  prefix: ' + lp + '\n');
    const o = { home, env: {}, userName: 'marie' };
    o.apps = await P.readApps(o);
    const h = await P.forGame({ id: 'h', title: 'Autre nom', sources: [{ launcher: 'GOG', externalId: '999', installed: true, detectedBy: 'heroic' }] }, o);
    assert.deepStrictEqual(h, [{ prefix: path.join(hp, 'pfx'), users: ['steamuser'] }]);
    const f = await P.forGame({ id: 'f', title: 'Jeu F', sources: [{ launcher: 'EA', externalId: 'x', installed: true, detectedBy: 'faugus' }] }, o);
    assert.deepStrictEqual(f.map(w => w.prefix), [fp]);
    const l = await P.forGame({ id: 'l', title: 'Jeu L', sources: [{ launcher: 'Manuel', externalId: 'y', installed: true }] }, o);
    assert.deepStrictEqual(l.map(w => w.prefix), [lp]);
    assert.deepStrictEqual(await P.forGame({ id: 'z', title: 'Rien du tout', sources: [] }, o), []);
  } finally { rm(home); }
});

function manager(home, games, extra) {
  return new SaveManager(Object.assign({
    dataDir: path.join(home, 'data'), vaultDir: () => path.join(home, 'coffre'), getGames: () => games, getSettings: () => ({}),
    findSteamDir: async () => '', documentsDir: () => path.join(home, 'Documents'), platform: 'linux', env: {}, homedir: home, osUserName: 'marie', log: () => {}, emit: () => {}
  }, extra || {}));
}
const rules = home => put(path.join(home, 'data', 'manifest.yaml'), MANIFEST);
const meta = home => put(path.join(home, 'data', 'meta.json'), JSON.stringify({ fetchedAt: new Date().toISOString(), entries: 3, os: 'linux' }));

test('gestionnaire (Linux) : une ancienne liste filtrée est refaite, puis copie et restauration dans le dossier Proton', async () => {
  const home = tmp();
  try {
    rules(home); meta(home);
    put(path.join(home, 'data', 'index-linux.json'), JSON.stringify({ version: 1, os: 'linux', entries: [] }));   // liste de la 1.2.16
    const game = { id: 'e1', title: 'Omni Jeu', sources: [{ launcher: 'Epic', externalId: 'abc', installed: true, omniInstalled: 'legendary' }] };
    const prefix = linuxrun.prefixFor(home, 'Epic', 'abc');
    const save = user(prefix, 'AppData', 'Roaming', 'OmniJeu', 'Saves', 's.sav');
    put(save, 'niveau 5');
    const m = manager(home, [game]);
    const scan = await m.scan();
    assert.deepStrictEqual(scan.rows.map(r => [r.title, r.files]), [['Omni Jeu', 1]], JSON.stringify(scan));
    const b = await m.backup(['e1']);
    assert.strictEqual(b.created, 1, b.message);
    fs.writeFileSync(save, 'partie perdue');
    const r = await m.restore('e1');
    assert.strictEqual(r.ok, true, r.message);
    assert.strictEqual(read(save), 'niveau 5');
    const u = await m.undoRestore('e1');
    assert.strictEqual(u.ok, true, u.message);
    assert.strictEqual(read(save), 'partie perdue');
    m.stop();
  } finally { rm(home); }
});

test('copie faite sous Windows : remise dans le dossier Proton ; message clair si le jeu n\'a jamais été lancé', async () => {
  const home = tmp();
  try {
    rules(home); meta(home);
    const game = { id: 'c1', title: 'Chez Soi', sources: [{ launcher: 'GOG', externalId: '55', installed: true, omniInstalled: 'gogdl' }] };
    const m = manager(home, [game]);
    const win = path.join(home, 'pc-windows');
    put(path.join(win, 'x.sav'), 'depuis Windows');
    const made = await m.getVault().backup({ key: M.nameKey('Chez Soi'), title: 'Chez Soi' }, [{ ph: 'home', rel: 'ChezSoi/x.sav', abs: path.join(win, 'x.sav'), size: 14, mtimeMs: 1700000000000 }], {});
    assert.strictEqual(made.ok, true, made.message);
    // « abs » doit ressembler à un chemin Windows, comme dans une copie venue d'un autre PC.
    const vg = (await m.getVault().games())[0];
    const vf = path.join(vg.dir, vg.versions[0].id);
    const json = fs.readdirSync(vf).find(n => n.endsWith('.json'));
    const info = JSON.parse(read(path.join(vf, json)));
    info.files[0].abs = 'C:\\Users\\Marie\\ChezSoi\\x.sav';
    fs.writeFileSync(path.join(vf, json), JSON.stringify(info));

    const early = await m.restore('c1');
    assert.strictEqual(early.ok, false);
    assert.ok(/une fois sur ce PC/.test(early.message), early.message);
    assert.ok(!fs.existsSync(path.join(home, 'ChezSoi')), 'rien n\'est posé dans le dossier personnel de Linux');

    const prefix = linuxrun.prefixFor(home, 'GOG', '55');
    fs.mkdirSync(user(prefix), { recursive: true });
    const r = await m.restore('c1');
    assert.strictEqual(r.ok, true, r.message);
    assert.strictEqual(read(user(prefix, 'ChezSoi', 'x.sav')), 'depuis Windows');
    assert.ok(!fs.existsSync(path.join(home, 'ChezSoi')));
    const u = await m.undoRestore('c1');
    assert.strictEqual(u.ok, true, u.message);
    assert.ok(!fs.existsSync(user(prefix, 'ChezSoi', 'x.sav')), 'annuler retire le fichier ajouté, au même endroit');
    m.stop();
  } finally { rm(home); }
});

test('targetFor : seuls les vrais points de départ sont acceptés', () => {
  const ctx = R.makeContext({ platform: 'linux', homedir: '/home/marie', env: {} });
  const world = { prefix: '/home/marie/pfx', user: 'steamuser' };
  for (const ph of ['os', 'p', 'wine', 'whenOs', 'steamDir', 'osUserName', 'game', '__proto__', 'constructor']) {
    assert.strictEqual(R.targetFor(ph, 'a.sav', { id: 'a', title: 'A', sources: [] }, null, ctx, { world }), null, ph);
  }
  assert.strictEqual(R.targetFor('winDir', '../../x', { id: 'a', title: 'A', sources: [] }, null, ctx, { world }), null);
});

// ---------- Désinstallation (Flatpak) ----------
const { spawnSync } = require('node:child_process');
const selfmanage = require('../src/core/selfmanage');

test('Flatpak : un bac à sable qui traîne est arrêté, puis Omni est désinstallé', { skip: process.platform !== 'linux' }, () => {
  const dir = tmp();
  try {
    const bin = path.join(dir, 'bin');
    put(path.join(bin, 'flatpak'), '#!/bin/sh\necho "$1" >> "' + dir + '/appels"\nif [ "$1" = ps ] && [ ! -e "' + dir + '/tue" ]; then echo io.test.App; fi\nif [ "$1" = kill ]; then : > "' + dir + '/tue"; fi\n');
    fs.chmodSync(path.join(bin, 'flatpak'), 0o755);
    const c = selfmanage.flatpakCleanup({ appId: 'io.test.App', paths: [], emptyDirs: [], patience: 2 });
    const t0 = Date.now();
    const r = spawnSync('/bin/sh', c.args.slice(c.args.indexOf('sh') + 1), { env: { PATH: bin + ':/usr/bin:/bin' } });
    assert.strictEqual(r.status, 0, String(r.stderr));
    const calls = read(path.join(dir, 'appels')).trim().split('\n');
    assert.deepStrictEqual(calls.filter(x => x !== 'ps'), ['kill', 'uninstall']);
    assert.ok(Date.now() - t0 < 8000);
  } finally { rm(dir); }
});

// ---------- Page « Système » sous Linux ----------
const sysinfo = require('../src/core/sysinfo');
const sl = require('../src/core/sysinfo-linux');

function fakeSystem(files, extra) {
  const dirs = {};
  for (const f of Object.keys(files)) {
    let cur = f;
    while (cur !== '/') { const up = path.posix.dirname(cur); (dirs[up] = dirs[up] || new Set()).add(path.posix.basename(cur)); cur = up; }
  }
  return Object.assign({
    readFile: async f => { if (files[f] === undefined) throw new Error('ENOENT'); return files[f]; },
    readdir: async d => { if (!dirs[d]) throw new Error('ENOENT'); return [...dirs[d]]; },
    realpath: async p => (p === '/sys/block/sdb' ? '/sys/devices/pci0000:00/0000:00:14.0/usb2/2-1/host/block/sdb' : '/sys/devices/pci0000:00/x' + p.slice(p.lastIndexOf('/'))),
    exec: async () => ({ code: 1, stdout: '' }),
    gpuInfo: async () => ({ auxAttributes: { glRenderer: 'ANGLE (AMD, AMD Radeon RX 6700 XT (radeonsi, navi22, LLVM 19.1.7, DRM 3.59), OpenGL 4.6)' } })
  }, extra || {});
}

const PC = {
  '/etc/os-release': 'NAME=NixOS\nPRETTY_NAME="GLF-OS 26.05"\n',
  '/sys/class/dmi/id/sys_vendor': 'LENOVO\n',
  '/sys/class/dmi/id/product_name': '82WK\n',
  '/sys/class/dmi/id/product_version': 'Legion Pro 5 16IRX8\n',
  '/sys/class/dmi/id/board_vendor': 'LENOVO\n',
  '/sys/class/dmi/id/board_name': 'LNVNB161216\n',
  '/sys/class/dmi/id/chassis_type': '10\n',
  '/proc/cpuinfo': 'processor: 0\nphysical id\t: 0\ncore id\t: 0\n\nprocessor: 1\nphysical id\t: 0\ncore id\t: 0\n\nprocessor: 2\nphysical id\t: 0\ncore id\t: 1\n',
  '/sys/class/drm/card0/dev': '226:0',
  '/sys/class/drm/card1/device/vendor': '0x1002\n',
  '/sys/class/drm/card1/device/device': '0x73df\n',
  '/sys/class/drm/card1/device/uevent': 'DRIVER=amdgpu\nPCI_SLOT_NAME=0000:03:00.0\n',
  '/sys/class/drm/card1/device/mem_info_vram_total': '12884901888\n',
  '/sys/class/drm/card1-HDMI-A-1/status': 'connected',
  '/sys/block/nvme0n1/size': '2000409264\n',
  '/sys/block/nvme0n1/device/model': 'Samsung SSD 990 PRO 1TB   \n',
  '/sys/block/sdb/size': '3907029168\n',
  '/sys/block/sdb/device/model': 'Elements\n',
  '/sys/block/loop0/size': '999999999\n',
  '/sys/block/zram0/size': '999999999\n'
};

test('page Système (Linux) : distribution, ordinateur, cœurs, carte graphique et disques', async () => {
  const info = await sysinfo.collect({
    platform: 'linux', linux: fakeSystem(PC), screens: [], app: {},
    osModule: { totalmem: () => 17179869184, freemem: () => 1, release: () => '6.18.2', arch: () => 'x64', cpus: () => [{ model: 'CPU Test', speed: 2000 }, {}, {}] }
  });
  assert.strictEqual(info.os.name, 'GLF-OS 26.05');
  assert.deepStrictEqual(info.machine, { model: 'LENOVO Legion Pro 5 16IRX8', kind: 'portable' });
  assert.strictEqual(info.board, 'LENOVO LNVNB161216');
  assert.strictEqual(info.cpu.cores, 2);
  assert.strictEqual(info.cpu.threads, 3);
  assert.deepStrictEqual(info.gpus.map(g => [g.name, g.vramBytes, g.driver, g.integrated]), [['AMD Radeon RX 6700 XT', 12884901888, 'amdgpu', false]]);
  assert.deepStrictEqual(info.disks.map(d => [d.name, d.kind]), [['Samsung SSD 990 PRO 1TB', 'SSD NVMe'], ['Elements', 'disque USB']]);
  assert.deepStrictEqual(info.notes, []);
  const t = sysinfo.toText(info);
  assert.match(t, /noyau 6\.18\.2/);
  assert.match(t, /AMD Radeon RX 6700 XT, 12 Go, pilote amdgpu/);
});

test('page Système (Linux) : NVIDIA et puce intégrée, sans nom dans l\'affichage', async () => {
  const two = fakeSystem({
    '/sys/class/drm/card0/device/vendor': '0x8086', '/sys/class/drm/card0/device/device': '0xa788', '/sys/class/drm/card0/device/uevent': 'DRIVER=i915\nPCI_SLOT_NAME=0000:00:02.0\n',
    '/sys/class/drm/card1/device/vendor': '0x10de', '/sys/class/drm/card1/device/device': '0x2860', '/sys/class/drm/card1/device/uevent': 'DRIVER=nvidia\nPCI_SLOT_NAME=0000:01:00.0\n',
    '/proc/driver/nvidia/gpus/0000:01:00.0/information': 'Model: \t\t NVIDIA GeForce RTX 4070 Laptop GPU\nIRQ: 1\n',
    '/proc/driver/nvidia/version': 'NVRM version: NVIDIA UNIX x86_64 Kernel Module  590.44.01  Tue\n',
    '/run/current-system/sw/share/hwdata/pci.ids': '# liste\n8086  Intel Corporation\n\ta788  Raptor Lake-S UHD Graphics\n10de  NVIDIA Corporation\n\t2860  AD106M [GeForce RTX 4070 Max-Q / Mobile]\n'
  }, { gpuInfo: async () => null, exec: async file => (file === 'nvidia-smi' ? { code: 0, stdout: 'NVIDIA GeForce RTX 4070 Laptop GPU, 8188\n' } : { code: 1, stdout: '' }) });
  const r = await sl.collect(two, { chassisKind: () => '', integratedName: /\b(uhd|iris)\b/i });
  assert.deepStrictEqual(r.gpus.map(g => [g.name, g.driver, g.integrated, g.vramBytes]), [
    ['Intel Raptor Lake-S UHD Graphics', 'i915', true, 0],
    ['NVIDIA GeForce RTX 4070 Laptop GPU', 'nvidia 590.44.01', false, 8188 * 1048576]
  ]);
});

test('page Système (Linux) : noms lus proprement, et rien d\'inventé si le système ne dit rien', async () => {
  assert.strictEqual(sl.rendererName('ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3070/PCIe/SSE2, OpenGL 4.6.0 NVIDIA 565.77)'), 'NVIDIA GeForce RTX 3070');
  assert.strictEqual(sl.rendererName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'), '');
  assert.strictEqual(sl.lspciName('03:00.0 "VGA compatible controller" "Advanced Micro Devices, Inc. [AMD/ATI]" "Navi 22 [Radeon RX 6700 XT]" -rc1 "x" "y"', '0x1002'), 'AMD Radeon RX 6700 XT');
  const empty = await sysinfo.collect({ platform: 'linux', linux: fakeSystem({}), screens: [] });
  assert.strictEqual(empty.os.name, 'Linux');
  assert.deepStrictEqual([empty.gpus, empty.disks, empty.board, empty.machine.model], [[], [], '', '']);
  assert.ok(empty.notes.length === 1);
});
