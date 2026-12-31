'use strict';
// 2.1.1 (signalé) : sur GLF OS, ni « Mettre à jour GLF OS » ni la réparation Wi-Fi n'ouvraient la fenêtre de mot de passe.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLinuxSetup } = require('../src/core/pcsetup/linux');
const { createAsRoot, WRAPPED_PKEXEC } = require('../src/core/asroot');

const SW = '/run/current-system/sw/bin/';

test('NixOS / GLF OS : la mise à jour passe par le « pkexec » qui sait ouvrir la fenêtre, pas par la copie de sw/bin', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-mdp-'));
  const present = ['/etc/NIXOS', WRAPPED_PKEXEC, SW + 'pkexec', SW + 'systemctl'];
  const calls = [];
  const setup = createLinuxSetup({
    userData, home: '/home/moi', env: { PATH: SW.slice(0, -1) + ':/run/wrappers/bin', OMNI_FLATPAK: 'x' },
    exists: async p => present.includes(p), readFile: async f => (/os-release$/.test(f) ? 'ID=glfos\n' : ''),
    exec: async (file, args) => { calls.push([file, ...args]); return { code: 0, stdout: '', stderr: '' }; }
  });
  assert.equal((await setup.systemUpdate()).ok, true);
  const asked = calls.find(c => /pkexec$/.test(c[0]));
  assert.deepEqual(asked, [WRAPPED_PKEXEC, SW + 'systemctl', 'start', 'glfos-update.service']);
  fs.rmSync(userData, { recursive: true, force: true });
});

test('Flatpak : la demande de mot de passe part directement, sans « systemd-run » ; l\'AppImage le garde', async () => {
  const present = [WRAPPED_PKEXEC, SW + 'sh', SW + 'systemd-run'];
  const run = async env => {
    const calls = [];
    const root = createAsRoot({ env, dirs: [SW.slice(0, -1)], exists: async p => present.includes(p), exec: async file => { calls.push(file); return { code: 0 }; } });
    await root.run('true', 'omni-essai');
    return calls[0];
  };
  assert.equal(await run({ OMNI_FLATPAK: 'io.github.SoryaLuna.OmniGaming' }), WRAPPED_PKEXEC);
  assert.equal(await run({ APPIMAGE: '/x/Omni.AppImage' }), SW + 'systemd-run');
});
