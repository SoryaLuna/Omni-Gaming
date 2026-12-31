'use strict';
// 2.1.1 : les disques sous Linux. L'analyse et les demandes sont testées sans machine ; les scripts sont lancés avec de FAUSSES commandes
// (blkid, mount, nixos-rebuild…) sur des fichiers d'essai : aucun disque n'est touché.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const DK = require('../src/core/pcsetup/disks-linux');

const LSBLK = { blockdevices: [
  { kname: 'nvme0n1', type: 'disk', size: 5e11, model: 'SSD', tran: 'nvme', children: [
    { kname: 'nvme0n1p1', path: '/dev/nvme0n1p1', type: 'part', size: 1e9, fstype: 'vfat', partuuid: 'aaaaaaaa-0001', parttype: 'c12a7328-f81f-11d2-ba4b-00a0c93ec93b', mountpoints: ['/boot'] },
    { kname: 'nvme0n1p2', path: '/dev/nvme0n1p2', type: 'part', size: 4e11, fstype: 'ext4', partuuid: 'aaaaaaaa-0002', mountpoints: ['/', '/nix/store'] },
    { kname: 'nvme0n1p3', path: '/dev/nvme0n1p3', type: 'part', size: 9e10, fstype: 'ext4', partuuid: 'aaaaaaaa-0003', mountpoints: [null] }] },
  { kname: 'sda', type: 'disk', size: 2e12, model: 'Jeux', tran: 'sata', children: [
    { kname: 'sda1', path: '/dev/sda1', type: 'part', size: 1e12, fstype: 'ext4', label: 'Jeux Steam', uuid: '44444444-4444', partuuid: 'bbbbbbbb-0001', mountpoints: ['/run/media/quelquun/Jeux Steam'] },
    { kname: 'sda2', path: '/dev/sda2', type: 'part', size: 1e12, fstype: 'ntfs', uuid: '5555aaaa', partuuid: 'bbbbbbbb-0002', mountpoints: [null] }] },
  { kname: 'sdb', type: 'disk', size: 5e11, model: 'Clé', tran: 'usb', rm: true, children: [
    { kname: 'sdb1', path: '/dev/sdb1', type: 'part', size: 5e11, fstype: null, partuuid: 'cccccccc-0001', mountpoints: [null] }] },
  { kname: 'zram0', type: 'disk', size: 8e9 }] };
const found = () => DK.analyze(LSBLK, '# fichier\nUUID=1234-abcd /mnt/pris ext4 defaults 0 0\n');
const part = (key) => { for (const d of found().disks) for (const p of d.parts) if (p.key === key) return { d, p }; return null; };
const acts = (key) => { const x = part(key); return DK.actionsFor(x.d, x.p); };
const who = { uid: 1000, gid: 100 };

test('disques : le système n\'est jamais proposé, et rien n\'est formaté sur son disque', () => {
  assert.equal(part('aaaaaaaa-0002').p.state, 'system');
  assert.deepEqual(acts('aaaaaaaa-0002'), []);
  assert.deepEqual(acts('aaaaaaaa-0001'), []);
  assert.deepEqual(acts('aaaaaaaa-0003'), ['add']);
  assert.deepEqual(acts('bbbbbbbb-0001'), ['add', 'rights']);
  assert.deepEqual(acts('bbbbbbbb-0002'), ['add', 'format']);
  assert.deepEqual(acts('cccccccc-0001'), ['format']);
  assert.match(DK.plan({ key: 'aaaaaaaa-0003', action: 'format', name: 'x', word: 'FORMATER' }, found(), who).error || '', /./);
});

test('disques : la demande est vérifiée avant de fabriquer la commande', () => {
  const ask = (more) => DK.plan(Object.assign({ key: 'bbbbbbbb-0002', action: 'add', name: 'donnees' }, more), found(), who);
  assert.ok(ask({}).script);
  assert.ok(ask({ name: 'a b' }).error && ask({ name: '../x' }).error && ask({ name: 'x\';rm -rf /' }).error);
  assert.ok(ask({ name: 'pris' }).error, 'nom déjà dans fstab');
  assert.ok(ask({ key: 'inconnue' }).error);
  assert.ok(ask({ action: 'format', word: 'formater' }).error, 'le mot exact');
  const f = ask({ action: 'format', word: 'FORMATER' });
  assert.match(f.script, /FORMAT=1/);
  assert.match(f.script, /FS='ext4'/);
  assert.doesNotMatch(f.script, /@[A-Z]+@/);
  assert.match(ask({}).script, /OPT='uid=1000,gid=100,umask=022,nofail,x-gvfs-show'/);
  assert.match(ask({}).script, /FS='ntfs3'/);
  assert.doesNotMatch(DK.plan({ key: 'bbbbbbbb-0002', action: 'add', name: 'donnees' }, found(), Object.assign({ nixos: true }, who)).script, /@[A-Z]+@/);
});

// ----- Les scripts, avec de fausses commandes -----
function fakeBin(root) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  const put = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  put('stat', 'case "$*" in *%F*) echo "block special file" ;; *) exec /usr/bin/stat "$@" ;; esac');
  put('blkid', 'case "$2" in PARTUUID) echo "BBBBBBBB-0002" ;; UUID) echo "5555AAAA" ;; esac');
  put('findmnt', 'case "$*" in *--verify*) exit 0 ;; *) exit 1 ;; esac');
  put('mountpoint', '[ -e "' + root + '/monte" ]');
  put('mount', 'touch "' + root + '/monte"; echo "$*" >> "' + root + '/mount.log"');
  for (const n of ['wipefs', 'udevadm', 'umount', 'systemctl', 'setfacl']) put(n, 'exit 0');
  put('mkfs.ext4', 'echo "$*" >> "' + root + '/mkfs.log"');
  put('uname', 'echo machine-essai');
  put('nixos-rebuild', 'echo "$*" >> "' + root + '/rebuild.log"; if [ -e "' + root + '/casse" ]; then echo "error: rien ne va" >&2; exit 1; fi; exit 0');
  return bin;
}
function runScript(root, script) {
  const dir = path.join(root, 'mnt', 'donnees');
  const r = spawnSync('sh', ['-c', script.replace(/^DIR=.*$/m, 'DIR=\'' + dir + '\'')], { env: { PATH: fakeBin0(root) + ':/usr/bin:/bin' }, encoding: 'utf8' });
  return { out: r.stdout, err: r.stderr, dir };
}
const fakeBin0 = (root) => (fs.existsSync(path.join(root, 'bin')) ? path.join(root, 'bin') : fakeBin(root));
const root = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-dk-'));
const skip = process.platform === 'win32' ? 'sh absent sous Windows' : false;
const request = { key: 'bbbbbbbb-0002', action: 'add', name: 'donnees' };

test('script fstab : une ligne ajoutée, l\'ancien fichier sauvegardé', { skip }, () => {
  const r = root(), fstab = path.join(r, 'fstab');
  fs.writeFileSync(fstab, 'UUID=aa / ext4 defaults 0 1\n');
  const got = runScript(r, DK.plan(request, found(), Object.assign({ fstab }, who)).script);
  assert.match(got.out, /OMNI:OK\s*$/, got.out + got.err);
  const after = fs.readFileSync(fstab, 'utf8');
  assert.ok(after.startsWith('UUID=aa / ext4 defaults 0 1\n'));
  assert.ok(after.includes('UUID=5555AAAA ' + got.dir + ' ntfs3 uid=1000,gid=100,umask=022,nofail,x-gvfs-show 0 0\n'));
  assert.equal(fs.readdirSync(r).filter(n => /^fstab\.omni-.*\.bak$/.test(n)).length, 1);
  assert.equal(DK.parseFstab(after).length, 2);
});

function etc(r, imports) {
  const d = path.join(r, 'etc');
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'configuration.nix'), '{ config, ... }:\n{\n  # ./hardware-configuration.nix : en commentaire, ignoré\n  ' + imports + '\n  time.timeZone = "Europe/Paris";\n}\n');
  return d;
}
const nix = (r, dir) => DK.plan(request, found(), Object.assign({ nixos: true, etc: dir, saves: path.join(r, 'saves') }, who)).script;

test('script NixOS : fichier à part, appelé une seule fois par configuration.nix', { skip }, () => {
  const r = root(), d = etc(r, 'imports = [ ./hardware-configuration.nix ];');
  const got = runScript(r, nix(r, d));
  assert.match(got.out, /OMNI:OK\s*$/, got.out + got.err);
  const conf = fs.readFileSync(path.join(d, 'configuration.nix'), 'utf8');
  assert.equal(conf.split('./omni.nix').length, 2);
  assert.ok(conf.includes('imports = [ ./hardware-configuration.nix ./omni.nix ];'));
  assert.ok(conf.includes('# ./hardware-configuration.nix : en commentaire'));
  const file = fs.readFileSync(path.join(d, 'omni.nix'), 'utf8');
  assert.ok(file.includes('fileSystems."' + got.dir + '" = { device = "/dev/disk/by-uuid/5555AAAA"; fsType = "ntfs3"; options = [ "uid=1000" "gid=100" "umask=022" "nofail" "x-gvfs-show" ]; }; # Omni disque'), file);
  // jamais « switch » : la configuration est préparée pour le prochain démarrage, puis le disque est monté tout de suite
  assert.match(fs.readFileSync(path.join(r, 'rebuild.log'), 'utf8'), /^boot\n/);
  assert.match(fs.readFileSync(path.join(r, 'mount.log'), 'utf8'), /-t ntfs3 -o uid=1000,gid=100,umask=022,nofail,x-gvfs-show \/dev\/disk\/by-uuid\/5555AAAA /);
  // une deuxième fois : déjà ajouté, rien ne change
  assert.match(runScript(r, nix(r, d)).out, /OMNI:48/);
});

test('script NixOS : si le système ne se reconstruit pas, tout est remis', { skip }, () => {
  const r = root(), d = etc(r, 'imports =\n    [\n      ./hardware-configuration.nix\n    ];');
  const before = fs.readFileSync(path.join(d, 'configuration.nix'), 'utf8');
  fs.writeFileSync(path.join(r, 'casse'), '');
  const got = runScript(r, nix(r, d));
  assert.match(got.out, /OMNI:62\s*$/, got.out + got.err);
  assert.equal(fs.readFileSync(path.join(d, 'configuration.nix'), 'utf8'), before);
  assert.equal(fs.existsSync(path.join(d, 'omni.nix')), false);
});

test('script NixOS : rien pendant une mise à jour du système, et le nom « GLF-OS » est utilisé', { skip }, () => {
  const r = root(), d = etc(r, 'imports = [ ./hardware-configuration.nix ];');
  const bin = fakeBin0(r);
  fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\necho activating\n', { mode: 0o755 });
  const script = DK.plan(request, found(), Object.assign({ nixos: true, etc: d, saves: path.join(r, 'saves'), flake: 'GLF-OS' }, who)).script;
  assert.match(runScript(r, script).out, /OMNI:63/);
  assert.equal(fs.existsSync(path.join(d, 'omni.nix')), false);
  fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\necho inactive\n', { mode: 0o755 });
  assert.match(runScript(r, script).out, /OMNI:OK\s*$/);
  assert.match(fs.readFileSync(path.join(r, 'rebuild.log'), 'utf8'), /^boot --flake .*#GLF-OS\n/);
});

test('script NixOS : une configuration inconnue n\'est pas touchée', { skip }, () => {
  const r = root(), d = etc(r, 'imports = [ ./autre.nix ];');
  const before = fs.readFileSync(path.join(d, 'configuration.nix'), 'utf8');
  assert.match(runScript(r, nix(r, d)).out, /OMNI:61/);
  assert.equal(fs.readFileSync(path.join(d, 'configuration.nix'), 'utf8'), before);
});
