'use strict';
// 2.1.1 : connexion automatique et menu de démarrage sous Linux. Les scripts sont lancés sur un FAUX système (dossier d'essai) et avec de
// fausses commandes : aucun fichier de la machine n'est touché.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const ST = require('../src/core/pcsetup/startup-linux');
const DK = require('../src/core/pcsetup/disks-linux');
const { createLinuxSetup } = require('../src/core/pcsetup/linux');

const skip = process.platform === 'win32' ? 'sh absent sous Windows' : false;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-st-'));
const put = (root, file, text) => { const f = path.join(root, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const get = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const sh = (script, env) => spawnSync('sh', ['-c', script], { env: Object.assign({ PATH: '/usr/bin:/bin' }, env), encoding: 'utf8' });
const readOf = (root, env) => ST.analyzeRead(sh(DK.fill(DK.scriptText('startup-read.sh'), { ROOT: DK.sq(root) }), env).stdout);

test('CachyOS : le menu est caché puis remis comme avant', { skip }, () => {
  const r = tmp();
  put(r, 'boot/limine.conf', 'timeout: 5\n/Entrée\n    protocol: linux\n');
  const ctx = { distro: 'cachyos', desktop: 'kde', root: r, read: readOf(r) };
  const [, menu] = ST.items(ctx);
  assert.equal(menu.now, 'show');
  const hide = ST.plan('startmenu', 'hide', ctx);
  assert.doesNotMatch(hide.script, /@[A-Z]+@/);
  const done = sh(hide.script);
  assert.equal(done.status, 0, done.stdout + done.stderr);
  assert.match(get(r, 'boot/limine.conf'), /timeout: 1\n/);
  assert.match(get(r, 'boot/limine.conf'), /quiet: yes\n/);
  const before = hide.keep(done.stdout);
  assert.deepEqual(before, ['limine:5:absent']);
  assert.equal(ST.check('startmenu', 'hide', readOf(r)), true);
  assert.equal(sh(ST.plan('startmenu', 'restore', ctx, before).script).status, 0);
  assert.equal(get(r, 'boot/limine.conf'), 'timeout: 5\n/Entrée\n    protocol: linux\n');
  assert.ok(ST.plan('startmenu', 'restore', ctx, ['rm -rf:1:2']).error);
});

test('CachyOS avec SDDM : activer, relire, désactiver', { skip }, () => {
  const r = tmp();
  put(r, 'usr/share/wayland-sessions/plasma.desktop', '[Desktop Entry]\n');
  const env = { OMNI_TEST_DM: 'sddm', OMNI_TEST_ACCOUNT: 'essai' };
  const ctx = { distro: 'cachyos', desktop: 'kde', root: r, read: readOf(r, env) };
  const [auto] = ST.items(ctx);
  assert.deepEqual(auto.choices.map(c => c.code), ['off', 'on', 'relogin']);
  assert.equal(auto.now, 'off');
  assert.ok(!JSON.stringify(ST.items(ctx)).includes('essai'), 'le nom du compte n\'arrive pas à la page');
  const on = ST.plan('startautologin', 'on', ctx);
  assert.equal(sh(on.script).status, 0);
  assert.match(get(r, 'etc/sddm.conf.d/zz-omni-autologin.conf'), /User=essai\nSession=plasma\.desktop\nRelogin=false\n/);
  assert.deepEqual(on.keep(''), ['off']);
  const after = Object.assign({}, ctx, { read: readOf(r, env) });
  assert.equal(ST.items(after)[0].now, 'on');
  assert.equal(sh(ST.plan('startautologin', 'restore', after, ['off']).script).status, 0);
  assert.equal(fs.existsSync(path.join(r, 'etc/sddm.conf.d/zz-omni-autologin.conf')), false);
});

test('GDM : activer, puis remettre exactement ; un autre compte n\'est pas touché', { skip }, () => {
  const r = tmp();
  put(r, 'etc/gdm/custom.conf', '# GDM\n[daemon]\nWaylandEnable=true\n\n[security]\n');
  const env = { OMNI_TEST_DM: 'gdm', OMNI_TEST_ACCOUNT: 'essai' };
  const ctx = { distro: 'bazzite', desktop: 'gnome', root: r, read: readOf(r, env) };
  const [auto, menu] = ST.items(ctx);
  assert.equal(auto.now, 'off');
  assert.ok(menu.unavailable, 'menu de Bazzite pas pris en charge');
  const on = ST.plan('startautologin', 'on', ctx);
  const done = sh(on.script);
  assert.equal(done.status, 0, done.stdout + done.stderr);
  assert.match(get(r, 'etc/gdm/custom.conf'), /\[daemon\]\nAutomaticLogin=essai\nAutomaticLoginEnable=True\nWaylandEnable=true/);
  const before = on.keep(done.stdout);
  assert.deepEqual(before, ['gdm:absent:absent']);
  const after = Object.assign({}, ctx, { read: readOf(r, env) });
  assert.equal(ST.check('startautologin', 'on', after.read), true);
  assert.equal(sh(ST.plan('startautologin', 'restore', after, before).script).status, 0);
  assert.equal(get(r, 'etc/gdm/custom.conf'), '# GDM\n[daemon]\nWaylandEnable=true\n\n[security]\n');
  put(r, 'etc/gdm/custom.conf', '[daemon]\nAutomaticLoginEnable=True\nAutomaticLogin=autre\n');
  const other = Object.assign({}, ctx, { read: readOf(r, env) });
  assert.ok(ST.items(other)[0].unavailable);
  assert.ok(ST.plan('startautologin', 'off', other).error);
});

// GLF OS : les lignes vont dans omni.nix.
function nixRoot() {
  const r = tmp();
  put(r, 'etc/configuration.nix', '{ config, ... }:\n{\n  imports = [ ./hardware-configuration.nix ./customConfig ];\n}\n');
  const bin = path.join(r, 'bin');
  fs.mkdirSync(bin);
  const cmd = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  cmd('systemctl', 'echo inactive');
  cmd('id', 'if [ "$2" = 1000 ]; then echo essai; else exit 1; fi');
  cmd('nixos-rebuild', 'echo "$*" >> "' + r + '/rebuild.log"; [ ! -e "' + r + '/casse" ]');
  return r;
}
const nixRun = (r, id, choice) => {
  const ctx = { distro: 'glf', desktop: 'gnome', etc: path.join(r, 'etc'), saves: path.join(r, 'saves') };
  const plan = ST.plan(id, choice, ctx);
  assert.doesNotMatch(plan.script, /@[A-Z]+@/);
  return sh(plan.script, { PATH: path.join(r, 'bin') + ':/usr/bin:/bin', PKEXEC_UID: '1000' }).stdout;
};

test('GLF OS : connexion automatique et menu dans omni.nix, retirés un par un', { skip }, () => {
  const r = nixRoot();
  assert.match(nixRun(r, 'startautologin', 'on'), /OMNI:OK\s*$/);
  let omni = get(r, 'etc/omni.nix');
  assert.ok(omni.includes('services.displayManager.autoLogin.user = lib.mkForce "essai"; # Omni connexion'), omni);
  assert.ok(omni.includes('"getty@tty1".enable = lib.mkForce false'), 'GNOME : sans cela l\'ouverture automatique échoue');
  assert.match(nixRun(r, 'startmenu', 'hide'), /OMNI:OK\s*$/);
  omni = get(r, 'etc/omni.nix');
  assert.ok(omni.includes('autoLogin.enable = lib.mkForce true') && omni.includes('boot.loader.timeout = lib.mkForce 0; # Omni menu'), omni);
  assert.deepEqual(ST.nixState(omni), { auto: 'on', menu: 'hide' });
  assert.match(nixRun(r, 'startautologin', 'restore'), /OMNI:OK\s*$/);
  omni = get(r, 'etc/omni.nix');
  assert.ok(!omni.includes('autoLogin') && !omni.includes('getty') && omni.includes('boot.loader.timeout'), omni);
  assert.match(get(r, 'rebuild.log'), /^boot --flake .*#GLF-OS\n/);
  assert.doesNotMatch(get(r, 'rebuild.log'), /switch/);
  // le système ne se reconstruit pas : tout est remis
  const conf = get(r, 'etc/configuration.nix'), kept = omni;
  fs.writeFileSync(path.join(r, 'casse'), '');
  assert.match(nixRun(r, 'startmenu', 'show'), /OMNI:62\s*$/);
  assert.equal(get(r, 'etc/omni.nix'), kept);
  assert.equal(get(r, 'etc/configuration.nix'), conf);
});

test('page Linux : le groupe « Démarrage » s\'applique avec pkexec et s\'annule', { skip }, async () => {
  const calls = [], dir = tmp();
  let omni = '';
  const svc = createLinuxSetup({
    userData: dir, home: '/home/essai', env: { HOME: '/home/essai', PATH: '/usr/bin', XDG_CURRENT_DESKTOP: 'GNOME' },
    exists: async (p) => /\/(pkexec|sh|id|gsettings)$/.test(p),
    readFile: async (f) => { if (/os-release/.test(f)) return 'ID=glfos\n'; if (/omni\.nix$/.test(f)) return omni; throw new Error('absent'); },
    exec: async (file, args) => {
      const name = path.basename(file);
      calls.push([name, args]);
      if (name === 'pkexec') { omni = /KIND='auto'/.test(args[2]) && /CHOICE='on'/.test(args[2]) ? '  services.displayManager.autoLogin.enable = lib.mkForce true; # Omni connexion\n' : ''; return { code: 0, stdout: 'OMNI:OK\n', stderr: '' }; }
      if (name === 'sh') return { code: 0, stdout: 'DM inconnu\nGDM absent absent\nUTILISATEUR essai\n', stderr: '' };
      return { code: 1, stdout: '', stderr: '' };
    }
  });
  const st = await svc.state();
  assert.ok(st.groups.some(g => g.id === 'startup'));
  assert.deepEqual(st.settings.filter(s => s.group === 'startup').map(s => [s.id, s.choice]), [['startautologin', 'off'], ['startmenu', 'show']]);
  // coché sans choisir : l'état actuel est gardé, rien n'est lancé
  assert.equal((await svc.applySettings(['startautologin'], {})).done, 1);
  assert.equal(calls.filter(c => c[0] === 'pkexec').length, 0);
  const r = await svc.applySettings(['startautologin'], { values: { startautologin: 'on' } });
  assert.deepEqual([r.done, r.failed, r.undoCount], [1, 0, 1]);
  assert.equal((await svc.state()).settings.find(s => s.id === 'startautologin').changed, true);
  const u = await svc.undo('startautologin');
  assert.deepEqual([u.done, u.undoCount], [1, 0]);
  assert.match(calls.filter(c => c[0] === 'pkexec')[1][1][2], /CHOICE='restore'/);
});
