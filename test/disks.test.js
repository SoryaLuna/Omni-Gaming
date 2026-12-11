'use strict';
// Détection des disques et répartition Steam / Epic.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const disks = require('../src/core/disks');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const GO = 1024 ** 3;

// Le disque de la capture : nom, lettre, 931,5 Go dont 35,3 Go libres.
const PS_OUT = JSON.stringify([
  { DeviceID: 'C:', VolumeName: 'Système', Size: 476 * GO, FreeSpace: 120 * GO, DriveType: 3 },
  { DeviceID: 'D:', VolumeName: 'D_Steam', Size: 931.5 * GO, FreeSpace: 35.3 * GO, DriveType: 3 },
  { DeviceID: 'E:', VolumeName: 'E_EA_Epic_Gog', Size: 931.5 * GO, FreeSpace: 120.7 * GO, DriveType: 3 },
  { DeviceID: 'H:', VolumeName: null, Size: null, FreeSpace: null, DriveType: 2 }, // lecteur de cartes vide
  { DeviceID: 'Z:', VolumeName: 'Réseau é', Size: 2000 * GO, FreeSpace: 500 * GO, DriveType: 4 }
]);

test('Windows : disques lus avec leur nom, leur espace libre, utilisé et total', async () => {
  const calls = [];
  const list = await disks.listDisks({
    platform: 'win32',
    exec: async (file, args) => { calls.push([file, args]); return { code: 0, stdout: '\uFEFF' + PS_OUT }; }
  });
  assert.strictEqual(calls[0][0], 'powershell.exe');
  assert.ok(calls[0][1].includes('-NoProfile') && calls[0][1].includes('-NonInteractive'));
  assert.deepStrictEqual(list.map(d => d.id), ['C:', 'D:', 'E:', 'Z:'], 'lecteur vide ignoré');
  const d = list.find(x => x.id === 'D:');
  assert.strictEqual(d.label, 'D_Steam');
  assert.strictEqual(d.mount, 'D:\\');
  assert.strictEqual(Math.round(d.total / GO * 10) / 10, 931.5);
  assert.strictEqual(Math.round(d.free / GO * 10) / 10, 35.3);
  assert.strictEqual(d.used, d.total - d.free);
  assert.strictEqual(list.find(x => x.id === 'Z:').kind, 'network');
  assert.strictEqual(list.find(x => x.id === 'Z:').label, 'Réseau é');
  // un seul disque : PowerShell renvoie un objet et non une liste
  const one = disks.parseWindowsJson(JSON.stringify({ DeviceID: 'C:', VolumeName: '', Size: 100 * GO, FreeSpace: 10 * GO, DriveType: 3 }));
  assert.strictEqual(one.length, 1);
  assert.strictEqual(disks.parseWindowsJson('pas du json'), null);
});

test('Windows : PowerShell indisponible -> repli sur les lettres de lecteur', async () => {
  const present = { 'C:\\': { blocks: 1000, bsize: GO / 100, bavail: 400 }, 'D:\\': { blocks: 2000, bsize: GO / 100, bavail: 50 } };
  const list = await disks.listDisks({
    platform: 'win32',
    exec: async () => { throw new Error('powershell.exe introuvable'); },
    statfs: async (p) => { if (!present[p]) throw new Error('ENOENT'); return present[p]; }
  });
  assert.deepStrictEqual(list.map(d => d.id), ['C:', 'D:']);
  assert.strictEqual(list[1].label, '');
  assert.strictEqual(list[1].free, 50 * GO / 100);
  const bad = await disks.listDisks({ platform: 'win32', exec: async () => ({ code: 1, stdout: '' }), statfs: async () => { throw new Error('x'); } });
  assert.deepStrictEqual(bad, []);
});

const MOUNTS = [
  'sysfs /sys sysfs rw 0 0',
  'proc /proc proc rw 0 0',
  'tmpfs /run tmpfs rw 0 0',
  '/dev/nvme0n1p2 / ext4 rw 0 0',
  '/dev/nvme0n1p1 /boot/efi vfat rw 0 0',
  '/dev/nvme0n1p2 /var/lib/docker/overlay2 ext4 rw 0 0',
  '/dev/sda1 /mnt/Jeux\\040Steam ntfs3 rw 0 0',
  '/dev/sda1 /mnt/jeux-bind ntfs3 rw 0 0',
  '/dev/sdb1 /mnt/petit ext4 rw 0 0',
  '/dev/loop3 /snap/core/1 squashfs ro 0 0',
  'nas:/export /mnt/nas nfs4 rw 0 0'
].join('\n');

test('Linux : disques lus dans /proc/self/mounts (espaces, doublons, mini-partitions, snaps, réseau)', async () => {
  const sizes = {
    '/': { blocks: 100, bsize: 4 * GO, bavail: 40 }, '/mnt/Jeux Steam': { blocks: 250, bsize: 4 * GO, bavail: 100 },
    '/mnt/petit': { blocks: 1, bsize: 1024, bavail: 1 }, '/mnt/nas': { blocks: 50, bsize: 4 * GO, bavail: 5 }
  };
  const list = await disks.listDisks({
    platform: 'linux', readFile: async () => MOUNTS,
    statfs: async (p) => { if (!sizes[p]) throw new Error('ENOENT'); return sizes[p]; }
  });
  assert.deepStrictEqual(list.map(d => d.id), ['/', '/mnt/nas', '/mnt/Jeux Steam']);
  const root = list[0];
  assert.strictEqual(root.label, 'Système (/)');
  assert.strictEqual(root.total, 400 * GO);
  assert.strictEqual(root.free, 160 * GO);
  assert.strictEqual(list.find(d => d.id === '/mnt/Jeux Steam').label, 'Jeux Steam');
  assert.strictEqual(list.find(d => d.id === '/mnt/nas').kind, 'network');
  assert.ok(!list.some(d => /jeux-bind|petit|snap|docker|efi/.test(d.id)));
});

test('macOS : disques lus avec « df »', async () => {
  const out = 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s1s1 971350180 15000000 400000000 4% /\n/dev/disk3s5 971350180 500000000 400000000 56% /Volumes/Jeux Rapides\nmap auto_home 0 0 0 100% /System/Volumes/Data/home\n/dev/disk3s6 971350180 1 1 1% /System/Volumes/VM\n';
  const list = await disks.listDisks({ platform: 'darwin', exec: async () => ({ code: 0, stdout: out }) });
  assert.deepStrictEqual(list.map(d => d.id), ['/', '/Volumes/Jeux Rapides']);
  assert.strictEqual(list[1].label, 'Jeux Rapides');
});

test('disque d\'un dossier : lettre Windows, ou point de montage le plus précis', () => {
  const win = [{ id: 'C:', mount: 'C:\\' }, { id: 'D:', mount: 'D:\\' }];
  assert.strictEqual(disks.diskFor(win, 'd:\\SteamLibrary\\steamapps', 'win32').id, 'D:');
  assert.strictEqual(disks.diskFor(win, 'F:\\Jeux', 'win32'), null);
  assert.strictEqual(disks.diskFor(win, '\\\\nas\\partage', 'win32'), null);
  const nix = [{ id: '/', mount: '/' }, { id: '/mnt/jeux', mount: '/mnt/jeux' }];
  assert.strictEqual(disks.diskFor(nix, '/mnt/jeux/Steam', 'linux').id, '/mnt/jeux');
  assert.strictEqual(disks.diskFor(nix, '/mnt/jeux', 'linux').id, '/mnt/jeux');
  assert.strictEqual(disks.diskFor(nix, '/mnt/jeux-autre/x', 'linux').id, '/', 'préfixe de nom différent : pas le même disque');
  assert.strictEqual(disks.diskFor(nix, '', 'linux'), null);
});

test('répartition : ce que prennent Steam et Epic sur chaque disque, le reste en « autres »', () => {
  const base = [
    disks.makeDisk('D:', 'D:\\', 'D_Steam', 931.5 * GO, 35.3 * GO),
    disks.makeDisk('E:', 'E:\\', 'E_EA_Epic_Gog', 931.5 * GO, 120.7 * GO)
  ];
  const o = disks.buildOverview({
    platform: 'win32', disks: base,
    steamLibraries: [
      { path: 'D:\\Steam', games: [{ sizeOnDisk: 400 * GO }, { sizeOnDisk: 100 * GO }] },
      { path: 'E:\\SteamLibrary', games: [{ sizeOnDisk: 50 * GO }] },
      { path: 'Q:\\absent', games: [{ sizeOnDisk: 1 * GO }] }
    ],
    epicGames: [{ installPath: 'E:\\Epic Games\\A', installSize: 80 * GO }, { installPath: 'E:\\Epic Games\\B', installSize: 0 }, { installPath: 'F:\\x', installSize: 5 * GO }]
  });
  const d = o.disks.find(x => x.id === 'D:');
  assert.deepStrictEqual([d.steam.games, d.steam.bytes / GO, d.epic.games], [2, 500, 0]);
  assert.ok(Math.abs(d.other / GO - (931.5 - 35.3 - 500)) < 0.001);
  const e = o.disks.find(x => x.id === 'E:');
  assert.deepStrictEqual([e.steam.bytes / GO, e.epic.bytes / GO, e.epic.games], [50, 80, 2]);
  assert.deepStrictEqual(o.steamLibraries.map(l => [l.path, l.diskId, l.games]), [['D:\\Steam', 'D:', 2], ['E:\\SteamLibrary', 'E:', 1], ['Q:\\absent', '', 1]]);
  // les disques d'entrée ne sont pas modifiés
  assert.strictEqual(base[0].steam, undefined);
});

test('essai réel sur ce système (Linux) : au moins un disque cohérent', async function () {
  if (process.platform !== 'linux') return;
  const list = await disks.listDisks();
  for (const d of list) {
    assert.ok(d.total > 0 && d.free >= 0 && d.free <= d.total, JSON.stringify(d));
    assert.strictEqual(d.used, d.total - d.free);
  }
});

// ---------- Service : stockage ----------

test('service : aperçu du stockage = disques + bibliothèques Steam + jeux Epic', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-disk-'));
  const steamDir = path.join(dir, 'Steam');
  const second = path.join(dir, 'Autre', 'SteamLibrary');
  await fsp.mkdir(path.join(steamDir, 'steamapps'), { recursive: true });
  await fsp.mkdir(path.join(second, 'steamapps'), { recursive: true });
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'libraryfolders.vdf'),
    '"libraryfolders"\n{\n "0"\n {\n  "path" "' + steamDir + '"\n }\n "1"\n {\n  "path" "' + second + '"\n }\n}\n');
  const acf = (id, name, size) => '"AppState"\n{\n "appid" "' + id + '"\n "name" "' + name + '"\n "StateFlags" "4"\n "installdir" "' + name + '"\n "SizeOnDisk" "' + size + '"\n}\n';
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_220.acf'), acf(220, 'Half-Life 2', 10 * GO));
  await fsp.writeFile(path.join(second, 'steamapps', 'appmanifest_400.acf'), acf(400, 'Portal', 5 * GO));
  await fsp.writeFile(path.join(second, 'steamapps', 'appmanifest_620.acf'), acf(620, 'Portal 2', 7 * GO));
  const fakeDisks = [disks.makeDisk(dir, dir, 'Principal', 100 * GO, 40 * GO), disks.makeDisk(path.join(dir, 'Autre'), path.join(dir, 'Autre'), 'Autre', 200 * GO, 150 * GO)];
  const logs = [];
  const make = (extra) => new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    steamOpts: { platform: 'linux', home: path.join(dir, 'home') },
    settings: {}, platform: 'linux', log: m => logs.push(m),
    epic: { readInstalled: async () => ({ found: true, games: [{ installPath: path.join(dir, 'Epic', 'A'), installSize: 20 * GO }] }) },
    disks: { list: async () => fakeDisks }
  }, extra));
  const svc = make();
  await svc.init();
  svc.settings.steamDir = steamDir;
  const r = await svc.storageOverview();
  assert.ok(r.ok, r.message);
  const main = r.disks.find(d => d.label === 'Principal');
  const other = r.disks.find(d => d.label === 'Autre');
  assert.deepStrictEqual([main.steam.games, main.steam.bytes / GO, main.epic.games, main.epic.bytes / GO], [1, 10, 1, 20]);
  assert.deepStrictEqual([other.steam.games, other.steam.bytes / GO], [2, 12]);
  assert.strictEqual(r.steamLibraries.length, 2);
  assert.strictEqual(r.steamLibraries[1].diskId, other.id);
  // sans détection de disques, ou si elle échoue : message clair, rien ne casse
  const none = make({ disks: undefined });
  await none.init();
  assert.strictEqual((await none.storageOverview()).ok, false);
  const broken = make({ disks: { list: async () => { throw new Error('PowerShell bloqué'); } } });
  await broken.init();
  const rb = await broken.storageOverview();
  assert.strictEqual(rb.ok, false);
  assert.ok(/pas pu lire la liste de tes disques/.test(rb.message));
  assert.ok(logs.some(l => /PowerShell bloqué/.test(l)));
  // le réglage de la fenêtre d'installation est conservé
  assert.strictEqual(svc.settings.installDialog, true);
  await svc.saveSettings({ installDialog: false });
  assert.strictEqual(svc.settings.installDialog, false);
});
