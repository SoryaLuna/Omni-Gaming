'use strict';
// 1.2.3 : retours des essais sur GLF-OS.
//  - dans l'AppImage sous NixOS, « / » est virtuel et /nix, /home… sont montés séparément depuis le même disque ;
//  - la dernière version d'UMU-Proton a des noms de fichiers avec une lettre et « -x86_64 ».
const test = require('node:test');
const assert = require('assert');
const disks = require('../src/core/disks');
const diskscan = require('../src/core/diskscan');
const linuxrun = require('../src/core/linuxrun');
const proton = require('../src/core/proton');

const NIXOS_APPIMAGE = [
  'tmpfs / tmpfs rw,nosuid,nodev 0 0',
  '/dev/nvme0n1p2 /nix btrfs ro,relatime,subvol=/@nix 0 0',
  'proc /proc proc rw 0 0',
  '/dev/nvme0n1p2 /etc/nixos btrfs rw,relatime,subvol=/@ 0 0',
  '/dev/nvme0n1p2 /home btrfs rw,relatime,subvol=/@home 0 0',
  '/dev/nvme0n1p2 /var btrfs rw,relatime,subvol=/@ 0 0',
  '/dev/nvme0n1p1 /boot vfat rw 0 0',
  '/dev/sda1 /run/media/moi/Jeux ext4 rw 0 0'
].join('\n');

const list = text => disks.listDisks({
  platform: 'linux', home: '/home/moi', readFile: async () => text,
  statfs: async m => (m === '/boot' ? { blocks: 100, bsize: 4096, bavail: 50 } : { blocks: 100000000, bsize: 4096, bavail: 90000000 })
});

test('NixOS / GLF-OS (AppImage) : la bibliothèque Steam de /home est bien sur le disque du système', async () => {
  const d = await list(NIXOS_APPIMAGE);
  assert.deepStrictEqual(d.map(x => x.mount), ['/home', '/run/media/moi/Jeux']);
  assert.strictEqual(d[0].label, 'Système');
  assert.strictEqual(disks.diskFor(d, '/home/moi/.local/share/Steam', 'linux'), d[0]);
  assert.strictEqual(disks.diskFor(d, '/nix/store/x', 'linux'), d[0]);
  assert.strictEqual(disks.diskFor(d, '/run/media/moi/Jeux/SteamLibrary', 'linux'), d[1]);
  const o = disks.buildOverview({ platform: 'linux', disks: d, steamLibraries: [{ path: '/home/moi/.steam/steam', games: [] }] });
  assert.deepStrictEqual(o.disks[0].steam.libraries, ['/home/moi/.steam/steam']);
});

test('NixOS / GLF-OS : les jeux GOG et Epic vont dans le dossier personnel, pas dans /nix', async () => {
  const d = await list(NIXOS_APPIMAGE);
  assert.strictEqual(linuxrun.installBase('/home/moi', d[0], d, 'GOG'), '/home/moi/Omni Games/GOG');
  assert.strictEqual(linuxrun.installBase('/home/moi', d[1], d, 'GOG'), '/run/media/moi/Jeux/Omni Games/GOG');
});

test('Linux classique : « / » et /home du même disque restent un seul disque, présenté sous « / »', async () => {
  const d = await list('/dev/sda2 / btrfs rw 0 0\n/dev/sda2 /home btrfs rw 0 0\n');
  assert.deepStrictEqual(d.map(x => x.mount), ['/']);
  assert.strictEqual(d[0].label, 'Système (/)');
  assert.strictEqual(linuxrun.installBase('/home/moi', d[0], d, 'GOG'), '/home/moi/Omni Games/GOG');
});

test('recherche des jeux : le disque du système n\'est pas fouillé en entier', async () => {
  const d = await list(NIXOS_APPIMAGE);
  const roots = diskscan.pickRoots({ platform: 'linux', disks: d, home: '/home/moi', exists: () => false }).map(r => r.path);
  assert.deepStrictEqual(roots, ['/run/media/moi/Jeux']);
});

const release = (repo, tag, names) => ({
  tag_name: tag,
  assets: names.map(name => ({ name, size: 1000, browser_download_url: 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name }))
});
const reply = body => ({ ok: true, json: async () => body });

test('UMU-Proton : noms avec une lettre et « -x86_64 » (dernière version)', async () => {
  const repo = 'Open-Wine-Components/umu-proton';
  const tag = 'UMU-Proton-11.0-2e';
  const info = await proton.latest('umu', async () => reply(release(repo, tag, [
    tag + '-aarch64.sha512sum', tag + '-aarch64.tar.gz', tag + '-x86_64.sha512sum', tag + '-x86_64.tar.gz'])));
  assert.strictEqual(info.name, tag + '-x86_64.tar.gz');
  assert.ok(info.sumUrl.endsWith('/' + tag + '-x86_64.sha512sum'));
  for (const old of ['UMU-Proton-10.0-4', 'UMU-Proton-9.0-4e', 'UMU-Proton-9.0-3.2']) {
    assert.ok(proton.KINDS.umu.asset.test(old + '.tar.gz'), old);
  }
});

test('si la version « dernière » n\'a pas les fichiers, la précédente qui les a est prise', async () => {
  const repo = 'CachyOS/proton-cachyos';
  const good = release(repo, 'cachyos-11.0-20261204-slr', ['proton-cachyos-11.0-20261204-slr-x86_64.tar.xz', 'proton-cachyos-11.0-20261204-slr-x86_64.sha512sum']);
  const other = release(repo, 'cachyos-11.0-20261205-base', ['proton-cachyos-11.0-20261205-base-x86_64.tar.xz']);
  const asked = [];
  const info = await proton.latest('cachyos', async url => {
    asked.push(url.split('/releases')[1]);
    return reply(url.endsWith('/latest') ? other : [other, Object.assign({}, good, { prerelease: true }), good]);
  });
  assert.strictEqual(info.tag, 'cachyos-11.0-20261204-slr');
  assert.deepStrictEqual(asked, ['/latest', '?per_page=15']);
});
