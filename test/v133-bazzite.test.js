'use strict';
// 1.3.3 : Bazzite. Steam et Lutris y sont livrés avec le système ; Heroic et Faugus s'installent par Flatpak, sans mot de passe.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLauncherInstall } = require('../src/core/launcherinstall');
const { prettyName } = require('../src/core/linuxdesktop');

const BAZZITE = 'NAME="Bazzite"\nPRETTY_NAME="Bazzite"\nID=bazzite\nID_LIKE="fedora"\nVARIANT_ID=bazzite\n';

function fake(present, env = {}) {
  const calls = [];
  const ctl = createLauncherInstall({
    platform: 'linux', env: Object.assign({ PATH: '/usr/bin' }, env), home: '/home/x', release: '6.19.0',
    readFile: async () => BAZZITE, exists: async f => present.includes(f), log: () => {},
    exec: async (file, args) => { calls.push([file].concat(args)); return { code: 0, stdout: '', stderr: '' }; }
  });
  return { ctl, calls };
}

test('1.3.3 Bazzite : Steam et Lutris du système sont vus comme installés ; Heroic et Faugus ont « Installer »', async () => {
  for (const env of [{}, { OMNI_FLATPAK: '1' }]) {
    const st = await fake(['/usr/bin/steam', '/usr/bin/lutris', '/usr/bin/flatpak'], env).ctl.list();
    assert.equal(st.bazzite, true);
    assert.equal(st.method, 'flatpak');
    assert.equal(st.system, 'Bazzite');
    assert.deepEqual(st.items.map(i => [i.id, i.installed, i.action]), [['steam', true, ''], ['heroic', false, 'install'], ['lutris', true, ''], ['faugus', false, 'install']]);
  }
});

test('1.3.3 Bazzite : jamais de deuxième Steam ou Lutris en Flatpak', async () => {
  const { ctl, calls } = fake(['/usr/bin/flatpak']);
  const st = await ctl.list();
  for (const id of ['steam', 'lutris']) {
    const item = st.items.find(i => i.id === id);
    assert.equal(item.action, 'page', id);
    assert.match(item.warn, /Bazzite/);
    const r = await ctl.install(id);
    assert.equal(r.ok, false);
  }
  assert.deepEqual(calls, []);
});

test('1.3.3 Bazzite : Heroic est installé par Flatpak pour le compte seulement', async () => {
  const { ctl, calls } = fake(['/usr/bin/flatpak']);
  await ctl.install('heroic');
  assert.ok(calls.some(c => c.join(' ') === '/usr/bin/flatpak install --user -y --noninteractive flathub com.heroicgameslauncher.hgl'));
  assert.ok(!calls.flat().some(a => /pkexec|sudo|rpm-ostree/.test(a)));
  assert.equal(prettyName(BAZZITE), 'Bazzite');
});
