'use strict';
// 1.3.2 : sur CachyOS, « Installer » prend le paquet du système ; le mot de passe est demandé par le système (« pkexec »), jamais par Omni.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLauncherInstall } = require('../src/core/launcherinstall');

const CACHY = 'NAME="CachyOS Linux"\nPRETTY_NAME="CachyOS"\nID=cachyos\n';
const BASE = ['/usr/bin/pacman', '/usr/bin/pkexec', '/usr/bin/systemd-run'];

// Faux système : « present » = fichiers qui existent ; « answer(file, args) » = ce que rend la commande.
function fake({ osRelease = CACHY, present = BASE, env = {}, answer } = {}) {
  const calls = [];
  const logs = [];
  const ctl = createLauncherInstall({
    platform: 'linux', env: Object.assign({ PATH: '/usr/bin' }, env), home: '/home/x', release: '6.19.0',
    readFile: async () => osRelease, exists: async (f) => present.includes(f), log: (m) => logs.push(m),
    exec: async (file, args) => { calls.push([file].concat(args)); return answer ? answer(file, args) : { code: 0, stdout: '', stderr: '' }; }
  });
  return { ctl, calls, logs };
}

test('1.3.2 CachyOS sans Flatpak : les quatre launchers ont un bouton « Installer »', async () => {
  const st = await fake().ctl.list();
  assert.equal(st.method, 'pacman');
  assert.equal(st.tool, true);
  assert.equal(st.cachy, true);
  assert.deepEqual(st.items.map(i => i.action), ['install', 'install', 'install', 'install']);
  assert.ok(st.items.every(i => !i.warn), 'l\'avertissement sur la version Flatpak de Steam ne concerne pas le paquet du système');
});

test('1.3.2 CachyOS : « Installer » = pkexec pacman, le bon paquet, rien d\'autre', async () => {
  const wanted = { steam: 'steam', heroic: 'heroic-games-launcher', lutris: 'lutris', faugus: 'faugus-launcher' };
  for (const [id, pkg] of Object.entries(wanted)) {
    const { ctl, calls } = fake();
    const r = await ctl.install(id);
    assert.equal(r.ok, true, id);
    assert.deepEqual(calls, [
      ['/usr/bin/pkexec', '--disable-internal-agent', '/usr/bin/pacman', '-S', '--needed', '--noconfirm', pkg],
      ['/usr/bin/pacman', '-Q', pkg]
    ]);
    assert.ok(!calls.flat().some(a => /^-S[yu]/.test(a)), 'jamais de mise à jour du système');
  }
});

test('1.3.2 CachyOS depuis l\'AppImage ou le Flatpak : la commande sort de la bulle par « systemd-run »', async () => {
  for (const env of [{ APPIMAGE: '/home/x/O.AppImage' }, { OMNI_FLATPAK: '1' }]) {
    const { ctl, calls } = fake({ env });
    await ctl.install('steam');
    assert.equal(calls[0][0], '/usr/bin/systemd-run');
    assert.deepEqual(calls[0].slice(calls[0].indexOf('--') + 1, calls[0].indexOf('--') + 3), ['/usr/bin/pkexec', '--disable-internal-agent']);
  }
});

test('1.3.2 CachyOS : chaque échec a un message clair', async () => {
  const cases = [
    [{ code: 126 }, /mot de passe n'a pas été donné/],
    [{ code: 127 }, /fenêtre de mot de passe/],
    [{ code: 1, stderr: 'error: failed to init transaction (unable to lock database)' }, /déjà en cours/],
    [{ code: 1, stderr: 'erreur : impossible de verrouiller la base de données' }, /déjà en cours/],
    [{ code: 1, stderr: 'error: failed retrieving file \'steam.pkg.tar.zst\' : The requested URL returned error: 404' }, /mises à jour du système/],
    [{ code: 1, stderr: 'autre chose /home/x/fichier' }, /n'a pas abouti/]
  ];
  for (const [res, msg] of cases) {
    const { ctl, logs } = fake({ answer: () => Object.assign({ stdout: '', stderr: '' }, res) });
    const r = await ctl.install('steam');
    assert.equal(r.ok, false);
    assert.match(r.message, msg);
    assert.ok(!logs.join('\n').includes('/home/x'), 'pas de dossier personnel dans le journal');
  }
});

test('1.3.2 : ailleurs que sur CachyOS, rien ne change (Flatpak)', async () => {
  for (const osRelease of ['ID=arch\n', 'ID=glf-os\nID_LIKE=nixos\n', 'ID=bazzite\nID_LIKE="fedora"\n']) {
    const withFlatpak = fake({ osRelease, present: BASE.concat('/usr/bin/flatpak') });
    assert.equal((await withFlatpak.ctl.list()).method, 'flatpak', osRelease);
    await withFlatpak.ctl.install('steam');
    assert.ok(withFlatpak.calls.every(c => c[0] === '/usr/bin/flatpak'), osRelease);
    const without = fake({ osRelease });
    assert.ok((await without.ctl.list()).items.every(i => i.action === 'page'), osRelease);
  }
});

test('1.3.2 CachyOS sans « pkexec » : on retombe sur Flatpak ou la page officielle', async () => {
  const { ctl } = fake({ present: ['/usr/bin/pacman'] });
  const st = await ctl.list();
  assert.equal(st.method, 'flatpak');
  assert.ok(st.items.every(i => i.action === 'page'));
});
