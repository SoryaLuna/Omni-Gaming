'use strict';
// 2.0 : NixOS et GLF-OS sans Steam du système (les jeux Epic, GOG et Amazon ne partaient pas : « env: python3 : aucun fichier »).
// Rien de réel n'est installé : faux système, faux « nix ».
const test = require('node:test');
const assert = require('node:assert/strict');
const { createNixUmu } = require('../src/core/nixumu');
const { gameLines } = require('../src/core/linuxgameout');

const HOME = '/home/moi';
const SW = '/run/current-system/sw/bin/';
function fake(o) {
  const opt = Object.assign({ nixos: true, steamRun: false, umu: false, nix: true, fail: '', sandboxed: false, env: {} }, o);
  const calls = [], said = [], lines = [];
  const present = new Set([].concat(opt.nixos ? ['/etc/NIXOS'] : [], opt.nix ? [SW + 'nix'] : [], opt.steamRun ? [SW + 'steam-run'] : [], opt.umu ? [SW + 'umu-run'] : []));
  const exec = async (file, args) => {
    if (file === 'test') return { code: present.has(args[1]) ? 0 : 1, stdout: '', stderr: '' };
    calls.push([file, ...args]);
    if (opt.fail === 'add' && args.includes('add')) return { code: 1, stdout: '', stderr: "error: unrecognised command 'add'" };
    if (opt.fail === 'all') return { code: 1, stdout: '', stderr: 'error: unable to download ' + HOME + '/x' };
    if (opt.fail === 'unfree' && !args.includes('--impure')) return { code: 1, stdout: '', stderr: 'error: Package has an unfree license' };
    present.add(HOME + '/.nix-profile/bin/umu-run');
    return { code: 0, stdout: '', stderr: '' };
  };
  const nix = createNixUmu({ exec, exists: async p => { if (opt.sandboxed) return false; return present.has(p); }, env: opt.env, home: HOME, sandboxed: opt.sandboxed, log: l => lines.push(l), notify: m => said.push(m) });
  return { nix, calls, said, lines };
}

test('GLF-OS sans Steam du système : « umu-launcher » est installé par Nix, une seule fois, puis utilisé', async () => {
  const a = fake();
  const r = await a.nix.ensure('Jeu');
  assert.deepEqual(r, { ok: true, path: HOME + '/.nix-profile/bin/umu-run' });
  assert.deepEqual(a.calls, [[SW + 'nix', '--extra-experimental-features', 'nix-command flakes', 'profile', 'add', 'nixpkgs#umu-launcher']]);
  assert.match(a.said[0], /« Jeu » : Omni installe d'abord/);
  assert.deepEqual(await a.nix.ensure('Jeu'), r);
  assert.equal(a.calls.length, 1, 'déjà installé : rien à refaire');
});

test('rien n\'est installé quand le système sait déjà lancer les jeux', async () => {
  for (const o of [{ nixos: false }, { steamRun: true }]) {
    const a = fake(o);
    assert.deepEqual(await a.nix.ensure('Jeu'), { ok: true });
    assert.equal(a.calls.length, 0);
  }
  const b = fake({ umu: true });
  assert.deepEqual(await b.nix.ensure('Jeu'), { ok: true, path: SW + 'umu-run' });
  assert.equal(b.calls.length, 0);
});

test('Flatpak : les fichiers sont cherchés sur l\'ordinateur ; ancien Nix et paquet « non libre » pris en charge', async () => {
  const a = fake({ sandboxed: true, fail: 'add' });
  assert.equal((await a.nix.ensure('Jeu')).ok, true);
  assert.deepEqual(a.calls.map(c => c[4]), ['add', 'install']);
  const b = fake({ fail: 'unfree' });
  assert.equal((await b.nix.ensure('Jeu')).ok, true);
  assert.ok(b.calls[1].includes('--impure'));
});

test('échec et demandes en même temps : un message clair, pas de nom de compte dans le journal', async () => {
  const a = fake({ fail: 'all' });
  const [one, two] = await Promise.all([a.nix.ensure('Un'), a.nix.ensure('Deux')]);
  assert.equal(one.ok, false);
  assert.equal(two.ok, false);
  assert.match([one.message, two.message].join(' '), /installe encore/);
  assert.match([one.message, two.message].join(' '), /n'a pas pu être installé/);
  assert.equal(a.calls.length, 1);
  assert.ok(a.lines.join().includes('~/x') && !a.lines.join().includes(HOME));
  assert.equal((await a.nix.ensure('Trois')).ok, false, 'un nouvel essai reste possible ensuite');
  assert.equal(a.calls.length, 2);
});

test('« python3 » introuvable : la ligne est bien gardée dans le journal', () => {
  assert.ok(gameLines('env: ‘python3’: Aucun fichier ou dossier de ce nom\n', HOME)[0].includes('python3'));
});

test('le lancement passe par l\'« umu-run » installé par Nix, hors du Flatpak ; « python3 » introuvable est annoncé à l\'écran', async () => {
  const { createGameOut } = require('../src/core/linuxgameout');
  const run = [], notes = [], timers = [];
  const nixUmu = HOME + '/.nix-profile/bin/umu-run';
  let written = '';
  const api = createGameOut({ env: { PATH: '/usr/bin' }, home: HOME, now: () => 1, sandboxed: true,
    exists: async f => [SW + 'systemd-run', SW + 'true', SW + 'env'].includes(f),
    exec: async (f, a) => { run.push(a.slice(a.indexOf('--') + 1)); return { code: 0 }; },
    spawn: async () => {}, python: async () => null, notify: (m, e) => notes.push([m, e]),
    fs: { mkdir: async () => {}, readdir: async () => [], writeFile: async () => {}, readFile: async () => written, unlink: async () => {} },
    later: (fn, ms) => timers.push([ms, fn]) });
  const g = await api.prepare({ kind: 'umu', path: nixUmu, nix: true }, () => {});
  assert.equal(g.outside, true);
  assert.ok(g.wrapper({ WINEPREFIX: '/p' }, [], 'Epic').endsWith('\'--\' \'' + nixUmu + '\''));
  written = 'env: ‘python3’: Aucun fichier ou dossier de ce nom\n';
  g.watch('Jeu');
  for (const [, fn] of timers.sort((x, y) => x[0] - y[0])) await fn();
  assert.equal(notes.length, 1);
  assert.match(notes[0][0], /« Jeu » n'a pas démarré : il manque un programme/);
  assert.equal(notes[0][1], true);
});

test('pare-feu : proposé seulement là où il y en a un à ouvrir, pour le seul port de la synchro', async () => {
  const F = require('../src/core/firewall');
  const make = (o) => {
    const calls = []; let memo = 0;
    const present = [].concat(o.nixos ? ['/etc/NIXOS', '/run/wrappers/bin/pkexec', SW + 'sh'] : ['/usr/bin/pkexec', '/usr/bin/sh'], o.tool ? [SW + 'nixos-firewall-tool'] : [], o.ufw ? ['/usr/bin/ufw'] : []);
    const fw = F.createFirewall({ env: {}, dirs: ['/usr/bin', SW.slice(0, -1)], exists: async p => present.includes(p), readFile: async () => o.conf || 'ENABLED=yes\n',
      exec: async (file, args) => { calls.push([file, ...args]); return { code: o.code || 0, stdout: '', stderr: '' }; },
      memo: { get: async () => memo, set: async p => { memo = p; } } });
    return { fw, calls };
  };
  const glf = make({ nixos: true, tool: true });
  assert.deepEqual(await glf.fw.state(47831), { ok: true, show: true, kind: 'nixos', opened: false });
  assert.equal((await glf.fw.open(47831)).ok, true);
  assert.equal(glf.calls[0][0], '/run/wrappers/bin/pkexec');
  assert.deepEqual(glf.calls[0].slice(-3), [F.OPEN.nixos, 'omni-pare-feu', '47831']);
  assert.equal((await glf.fw.state(47831)).opened, true);
  assert.equal((await make({ nixos: true }).fw.state(47831)).show, false, 'pare-feu désactivé : pas de bouton');
  const arch = make({ ufw: true });
  assert.equal((await arch.fw.state(47831)).kind, 'ufw');
  await arch.fw.open(47831);
  assert.equal((await arch.fw.state(47831)).opened, true);
  assert.equal((await arch.fw.close(47831)).ok, true);
  assert.equal((await arch.fw.state(47831)).opened, false);
  assert.equal((await make({ ufw: true, conf: 'ENABLED=no\n' }).fw.state(47831)).show, false);
  assert.equal((await make({}).fw.state(47831)).show, false, 'ni NixOS ni ufw : rien');
  for (const bad of [0, 80, 70000, '47831; rm', undefined]) {
    const a = make({ ufw: true });
    assert.equal((await a.fw.open(bad)).ok, false);
    assert.equal(a.calls.length, 0);
  }
  assert.match((await make({ ufw: true, code: 126 }).fw.open(47831)).message, /mot de passe n'a pas été donné/);
});

test('pare-feu : les scripts, exécutés par un vrai « sh » avec de faux outils', t => {
  if (process.platform !== 'linux') { t.skip('Linux'); return; }
  const fs = require('fs'), os = require('os'), path = require('path');
  const { execFileSync } = require('child_process');
  const F = require('../src/core/firewall');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-200-'));
  const log = path.join(dir, 'log');
  for (const n of ['nixos-firewall-tool', 'ufw']) fs.writeFileSync(path.join(dir, n), '#!/bin/sh\necho "' + n + ' $*" >> "' + log + '"\n', { mode: 0o755 });
  for (const s of [F.OPEN.nixos, F.OPEN.ufw, F.CLOSE_UFW]) execFileSync('sh', ['-c', s, 'omni-pare-feu', '47831'], { env: { PATH: dir + ':/usr/bin:/bin' } });
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['nixos-firewall-tool open tcp 47831', 'ufw allow 47831/tcp comment Omni (telephone)', 'ufw delete allow 47831/tcp']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('2.0 : Steam en Flatpak est fermé par « flatpak run … -shutdown » (journal GLF-OS)', async () => {
  const linuxopen = require('../src/core/linuxopen');
  const run = async flatpakRunning => {
    const state = { up: true, ran: [] };
    const got = await linuxopen.closeSteam({
      env: { PATH: '/usr/bin' }, sleep: async () => {}, running: async () => state.up,
      exists: async f => /\/(pgrep|flatpak)$/.test(f) || (!flatpakRunning && /\/steam$/.test(f)),
      exec: async (f, a) => {
        if (/pgrep$/.test(f)) return { code: 1 };
        if (a[0] === 'ps') return { code: 0, stdout: flatpakRunning ? 'org.mozilla.firefox\ncom.valvesoftware.Steam\n' : 'org.mozilla.firefox\n' };
        return { code: 0 };
      },
      direct: async (f, a) => { state.ran.push([f, a]); state.up = false; }
    });
    return { got, ran: state.ran };
  };
  const boxed = await run(true);
  assert.strictEqual(boxed.got, 'closed');
  assert.match(boxed.ran[0][0], /flatpak$/);
  assert.deepStrictEqual(boxed.ran[0][1], ['run', 'com.valvesoftware.Steam', '-shutdown']);
  const native = await run(false);
  assert.strictEqual(native.got, 'closed');
  assert.match(native.ran[0][0], /steam$/);
  assert.deepStrictEqual(native.ran[0][1], ['-shutdown']);
});

test('2.0 : un jeu qui ne démarre pas du tout ramène Omni devant (le message se voit)', () => {
  const { createGameWindow } = require('../src/core/gamewindow');
  const timers = [];
  let min = false, restored = 0;
  const win = { isDestroyed: () => false, isMinimized: () => min, minimize: () => { min = true; }, restore: () => { min = false; restored++; },
    show: () => {}, focus: () => {}, isFocused: () => !min, setAlwaysOnTop: () => {}, moveTop: () => {} };
  const gw = createGameWindow({ getWin: () => win, setTimeout: fn => { timers.push(fn); return 0; }, clearTimeout: () => {} });
  gw.launched({ tracked: true });
  timers.shift()();   // délai après le lancement : Omni se réduit
  assert.strictEqual(min, true);
  gw.failed();
  assert.strictEqual(min, false);
  assert.strictEqual(restored, 1);
  gw.onRunning([]);
  assert.strictEqual(min, false);
});

// ---------- « Autoriser la manette » (journal GLF-OS : « souris indisponible (EACCES) ») ----------
function mouseBox(o) {
  const { createMouseAccess } = require('../src/core/mouseaccess');
  const opt = Object.assign({ pkexec: true, code: 0, grants: true }, o);
  const state = { ok: false, ran: [] };
  const present = new Set(['/etc/NIXOS', '/bin/sh'].concat(opt.pkexec ? ['/run/wrappers/bin/pkexec'] : []));
  const access = createMouseAccess({
    env: {}, dirs: ['/bin'], exists: async p => present.has(p), available: async () => state.ok,
    exec: async (file, args) => { state.ran.push([file, ...args]); if (opt.code === 0 && opt.grants) state.ok = true; return { code: opt.code, stdout: '', stderr: '' }; }
  });
  return { access, state };
}

test('manette : le bouton n\'est proposé que si le mot de passe système existe et que le droit manque', async () => {
  const a = mouseBox();
  assert.equal(await a.access.can(), true);
  assert.deepEqual(await a.access.allow(), { ok: true });
  assert.equal(a.state.ran.length, 1);
  assert.equal(a.state.ran[0][0], '/run/wrappers/bin/pkexec');
  assert.equal(await a.access.can(), false, 'le droit est là : plus de bouton');
  assert.equal(await mouseBox({ pkexec: false }).access.can(), false);
});

test('manette : mot de passe refusé ou droit toujours absent, rien n\'est annoncé comme réussi', async () => {
  assert.match((await mouseBox({ code: 126 }).access.allow()).message, /mot de passe n'a pas été donné/);
  assert.match((await mouseBox({ code: 127 }).access.allow()).message, /fenêtre de mot de passe/);
  const r = await mouseBox({ grants: false }).access.allow();
  assert.equal(r.ok, false);
});

test('manette : le script, exécuté par un vrai « sh » avec de faux outils', t => {
  if (process.platform !== 'linux') { t.skip('Linux'); return; }
  const fs = require('fs'), os = require('os'), path = require('path');
  const { execFileSync } = require('child_process');
  const { SCRIPT } = require('../src/core/mouseaccess');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-200m-'));
  const log = path.join(dir, 'log');
  for (const n of ['modprobe', 'setfacl', 'chown']) fs.writeFileSync(path.join(dir, n), '#!/bin/sh\necho "' + n + ' $*" >> "' + log + '"\n', { mode: 0o755 });
  // « /dev/uinput » remplacé par « /dev/null » : présent partout, et les faux outils ne le touchent pas
  const script = SCRIPT.split('/dev/uinput').join('/dev/null').replace('PATH="$PATH:/run/current-system/sw/bin"', 'PATH="$PATH"');
  execFileSync('sh', ['-c', script, 'omni-manette'], { env: { PATH: dir + ':/usr/bin:/bin', PKEXEC_UID: '1000' } });
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['modprobe uinput', 'setfacl -m u:1000:rw /dev/null']);
  fs.writeFileSync(log, '');
  assert.throws(() => execFileSync('sh', ['-c', script, 'omni-manette'], { env: { PATH: dir + ':/usr/bin:/bin' }, stdio: 'ignore' }), 'sans PKEXEC_UID, rien');
  assert.equal(fs.readFileSync(log, 'utf8'), '');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('2.0 : les onglets des Boutiques et du Social gardent la sélection quand ils sont redessinés', () => {
  const js = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  assert.match(js, /function keepTab\(\.\.\.rows\)/);
  assert.match(js, /const back = keepTab\(tabs, moreRow\);/);
  assert.match(js, /const back = keepTab\(tabs\);/);
});
