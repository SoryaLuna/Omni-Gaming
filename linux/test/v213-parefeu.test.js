// SPDX-License-Identifier: GPL-3.0-or-later
// 2.1.3 (demandé) : le pare-feu d'abord sur l'écran du téléphone, et « Garder le pare-feu ouvert » sous GLF OS / NixOS.
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const F = require('../src/core/firewall');
const DK = require('../src/core/pcsetup/disks-linux');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function make(o) {
  const calls = [];
  const present = ['/etc/NIXOS', '/run/wrappers/bin/pkexec', '/run/current-system/sw/bin/sh', '/run/current-system/sw/bin/nixos-firewall-tool', '/etc/nixos/configuration.nix'];
  const fw = F.createFirewall({ env: {}, dirs: ['/run/current-system/sw/bin'], exists: async p => present.includes(p),
    readFile: async f => (f === '/etc/os-release' ? 'ID=glfos\n' : (o.omni || '')),
    exec: async (file, args, opts) => { calls.push({ file, args, opts }); return { code: o.code || 0, stdout: o.said || 'OMNI:OK\n', stderr: '' }; },
    memo: { get: async () => 0, set: async () => {} } });
  return { fw, calls };
}

test('pare-feu gardé : proposé sous GLF OS, un seul mot de passe, le temps de reconstruire', async () => {
  const a = make({});
  assert.deepEqual(await a.fw.state(47831), { ok: true, show: true, kind: 'nixos', opened: false, canKeep: true });
  const r = await a.fw.keep(47831);
  assert.equal(r.ok, true);
  assert.equal(a.calls.length, 1);
  const script = a.calls[0].args.find(x => x.includes('nix_write'));
  assert.ok(script.includes("FLAKE='GLF-OS'") && script.includes('KEEP=1') && script.includes('PORT=47831'));
  assert.ok(a.calls[0].opts.timeout >= 30 * 60 * 1000);
});

test('pare-feu gardé : lu dans omni.nix, et retirable', async () => {
  const a = make({ omni: '{ lib, ... }:\n{\n  networking.firewall.allowedTCPPorts = [ 47831 ]; # Omni telephone\n}\n' });
  assert.deepEqual(await a.fw.state(47831), { ok: true, show: true, kind: 'nixos', opened: true, kept: true });
  assert.equal((await a.fw.unkeep(47831)).ok, true);
  assert.ok(a.calls[0].args.find(x => x.includes('nix_write')).includes('KEEP=0'));
});

test('pare-feu gardé : les erreurs sont dites simplement', async () => {
  assert.equal((await make({ said: 'OMNI:62\n', code: 62 }).fw.keep(47831)).message, DK.CODES[62]);
  assert.match((await make({ said: ' ', code: 126 }).fw.keep(47831)).message, /mot de passe n'a pas été donné/);
  for (const bad of [0, 80, '47831; rm', undefined]) {
    const a = make({});
    assert.equal((await a.fw.keep(bad)).ok, false);
    assert.equal(a.calls.length, 0);
  }
});

test('pare-feu gardé : le script, exécuté par un vrai « sh » avec de faux outils', t => {
  if (process.platform !== 'linux') { t.skip('Linux'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-213-'));
  const etc = path.join(dir, 'etc'), bin = path.join(dir, 'bin'), log = path.join(dir, 'log');
  fs.mkdirSync(etc); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(etc, 'configuration.nix'), '{ config, ... }:\n{\n  imports = [ ./hardware-configuration.nix ];\n}\n');
  fs.writeFileSync(path.join(etc, 'omni.nix'), '{ lib, ... }:\n{\n  boot.loader.timeout = lib.mkForce 0; # Omni menu\n}\n');
  for (const n of ['nixos-rebuild', 'nixos-firewall-tool', 'systemctl']) fs.writeFileSync(path.join(bin, n), '#!/bin/sh\necho "' + n + ' $*" >> "' + log + '"\n', { mode: 0o755 });
  const run = keep => {
    const script = DK.fill(DK.scriptText('phone-firewall.sh'), Object.assign(DK.nixValues({ etc, saves: path.join(dir, 'saves') }), { KEEP: keep, PORT: '47831', NOW: '47831' }))
      .replace('PATH=/run/wrappers/bin:/run/current-system/sw/bin:$PATH', 'PATH=' + bin + ':$PATH');
    return String(execFileSync('sh', ['-c', script], { env: { PATH: bin + ':/usr/bin:/bin' } })).trim();
  };
  const omni = () => fs.readFileSync(path.join(etc, 'omni.nix'), 'utf8');
  assert.match(run('1'), /OMNI:OK$/);
  assert.ok(omni().includes('networking.firewall.allowedTCPPorts = [ 47831 ]; # Omni telephone'));
  assert.ok(omni().includes('# Omni menu'), 'les autres ajouts sont gardés');
  assert.ok(fs.readFileSync(path.join(etc, 'configuration.nix'), 'utf8').includes('./omni.nix'));
  const said = fs.readFileSync(log, 'utf8');
  assert.ok(said.includes('nixos-rebuild boot') && said.includes('nixos-firewall-tool open tcp 47831'));
  assert.match(run('0'), /OMNI:OK$/);
  assert.ok(!omni().includes('Omni telephone') && omni().includes('# Omni menu'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('écran du téléphone : le pare-feu avant le Wi-Fi, et les deux nouvelles actions autorisées', () => {
  const app = read('src/renderer/app.js');
  assert.ok(app.includes('qr, status, parts, bar, books, fire, wifi)'));
  assert.ok(app.includes("'Garder le pare-feu ouvert'") && app.includes('Commence par ouvrir le pare-feu.'));
  for (const n of ['phoneFirewallKeep', 'phoneFirewallUnkeep']) assert.ok(read('src/preload.js').includes("'" + n + "'") && read('src/main.js').includes("on('" + n + "'"), n);
});
