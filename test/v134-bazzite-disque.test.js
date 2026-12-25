// Omni Gaming 1.3.4 : Bazzite — le disque proposé pour installer les jeux Epic, GOG et Amazon.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const disks = require('../src/core/disks');
const linuxrun = require('../src/core/linuxrun');

const BAZZITE = [
  'composefs / overlay ro,seclabel 0 0',
  '/dev/nvme0n1p3 /sysroot btrfs ro 0 0',
  '/dev/nvme0n1p3 /etc btrfs rw 0 0',
  '/dev/nvme0n1p3 /var btrfs rw 0 0',
  '/dev/nvme0n1p3 /var/home btrfs rw 0 0',
  '/dev/nvme0n1p2 /boot ext4 rw 0 0',
  '/dev/nvme0n1p1 /boot/efi vfat rw 0 0',
  '/dev/sda1 /var/mnt/jeux ext4 rw 0 0'
].join('\n');

const list = () => disks.listDisks({
  platform: 'linux', home: '/home/moi',
  readFile: async () => BAZZITE,
  realpath: async p => (p === '/home/moi' ? '/var/home/moi' : p),
  statfs: async () => ({ blocks: 1e8, bsize: 4096, bavail: 5e7 })
});

test('Bazzite : ni /sysroot (verrouillé) ni /boot ne sont proposés, et le disque du système s\'appelle « Système »', async () => {
  const l = await list();
  assert.deepStrictEqual(l.map(d => d.mount).sort(), ['/var', '/var/mnt/jeux']);
  assert.strictEqual(l.find(d => d.mount === '/var').label, 'Système');
  assert.strictEqual(l.find(d => d.mount === '/var/mnt/jeux').label, 'jeux');
});

test('Bazzite : les jeux s\'installent dans le dossier personnel, ou dans « Omni Games » sur le second disque', async () => {
  const l = await list();
  const system = l.find(d => d.mount === '/var'), games = l.find(d => d.mount === '/var/mnt/jeux');
  assert.strictEqual(linuxrun.installBase('/home/moi', system, l, 'Epic'), '/home/moi/Omni Games/Epic');
  assert.strictEqual(linuxrun.installBase('/home/moi', games, l, 'Epic'), '/var/mnt/jeux/Omni Games/Epic');
});

test('Bazzite : un dossier écrit avec /home ou /var/home est bien rattaché au disque du système', async () => {
  const l = await list();
  for (const p of ['/home/moi/.local/share/Steam', '/var/home/moi/.local/share/Steam']) assert.strictEqual(disks.diskFor(l, p, 'linux').mount, '/var', p);
});
