'use strict';
// 1.4.9 : CachyOS (Flatpak, paquets des dépôts et AUR). Rien n'est installé pour de vrai : « pacman », « pkexec », « paru » et le terminal
// sont faux, soit dans la fonction qui exécute, soit en petits programmes posés dans un dossier à part (pour essayer le vrai script du terminal).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../src/core/pcsetup/catalog-linux');
const { createLinuxSetup } = require('../src/core/pcsetup/linux');
const { defaultExec } = require('../src/core/exec');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const CACHY = 'NAME="CachyOS Linux"\nID=cachyos\nID_LIKE=arch\n';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v149-'));
const last = (sent, id) => sent.filter(p => p.id === id).pop();

// Un faux CachyOS. o : bins, installed (paquets déjà là), pkexec (code rendu), gone (plus dans les dépôts), needed (retrait refusé), term (false : rien ne s'ouvre).
function fake(o) {
  const opt = o || {};
  const calls = [], sent = [], launched = [];
  const bins = new Set(opt.bins || ['flatpak', 'pacman', 'pkexec', 'konsole']);
  const installed = new Set(opt.installed || ['base-devel', 'steam']);
  const userData = tmp();
  const exec = async (file, args) => {
    const name = path.basename(file);
    calls.push([name, args]);
    if (name === 'flatpak') return { code: 0, stdout: '', stderr: '' };
    if (name === 'pacman' && args[0] === '-Qq') return { code: 0, stdout: Array.from(installed).join('\n'), stderr: '' };
    if (name === 'pacman' && args[0] === '-Si') return { code: (opt.gone || []).includes(args[1]) ? 1 : 0, stdout: '', stderr: '' };
    if (name === 'pkexec') {
      if (opt.pkexec) return { code: opt.pkexec, stdout: '', stderr: '' };
      const names = args.slice(args.indexOf('--noconfirm') + 1);
      if (args.includes('-S')) { names.forEach(n => installed.add(n)); if (names.includes('paru')) bins.add('paru'); return { code: 0, stdout: '', stderr: '' }; }
      if (names.some(n => (opt.needed || []).includes(n))) return { code: 1, stdout: '', stderr: 'error: failed to prepare transaction (could not satisfy dependencies)' };
      names.forEach(n => installed.delete(n));
      return { code: 0, stdout: '', stderr: '' };
    }
    if (name === 'konsole') {
      if (opt.term === false) return { code: 1, stdout: '', stderr: 'cannot open display' };
      const [mark, helper, ...names] = args.slice(args.indexOf('bash') + 2);
      assert.ok(helper === 'paru' || helper === 'yay');
      fs.writeFileSync(mark + '.debut', '');
      names.filter(n => !(opt.refused || []).includes(n)).forEach(n => installed.add(n));
      fs.writeFileSync(mark, '');
      return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 1, stdout: '', stderr: 'inconnu' };
  };
  const svc = createLinuxSetup({
    userData, home: '/home/quelquun', exec,
    env: { HOME: '/home/quelquun', PATH: '/usr/bin', LANG: opt.lang || 'fr_FR.UTF-8', XDG_CURRENT_DESKTOP: opt.desktop || 'KDE' },
    exists: async (p) => p.startsWith('/usr/bin/') && bins.has(path.basename(p)),
    readFile: async () => opt.osRelease || CACHY,
    readdir: async (d) => { if (d !== '/usr/bin') throw new Error('absent'); return Array.from(bins); },
    launch: async (f, a) => { launched.push([path.basename(f), a]); }, openExternal: async () => {},
    send: (p) => sent.push(p), log: () => {}, pollMs: 5, openWait: 200
  });
  const roots = () => calls.filter(c => c[0] === 'pkexec').map(c => c[1].join(' '));
  return { svc, calls, sent, launched, installed, userData, roots };
}
const record = (f) => JSON.parse(fs.readFileSync(path.join(f.userData, 'pc-linux.json'), 'utf8')).installed;

test('1.4.9 : la liste des paquets de CachyOS est propre, et rien à distance ne vient de l\'AUR', () => {
  const ok = /^[a-z0-9][a-z0-9@._+-]*$/;
  for (const x of C.SOFTWARE) {
    if (!x.arch) { assert.ok(x.flatpak || x.page, x.id + ' : sans paquet, il faut un Flatpak ou sa page'); continue; }   // 2.1.1 : AppImage ou fichier à télécharger
    for (const n of [x.arch.name].concat(x.arch.alt, x.arch.fr ? [x.arch.fr] : [])) assert.match(n, ok, x.id);
  }
  assert.strictEqual(C.software('anydesk').arch, undefined);
  assert.ok(!C.software('rustdesk').arch.aur, 'RustDesk vient des dépôts');
  assert.ok(C.software('chrome').arch.aur && !C.software('steam').arch.aur);
});

test('1.4.9 : sur CachyOS, Flatpak et paquets ; Nix est ignoré ; ailleurs rien ne change', async () => {
  const f = fake({ bins: ['flatpak', 'pacman', 'pkexec', 'nix'] });
  assert.deepStrictEqual((await f.svc.state()).sources, { flatpak: true, nix: false, arch: true });
  const g = fake({ bins: ['flatpak', 'pacman', 'pkexec'], osRelease: 'ID=arch\n' });
  assert.deepStrictEqual((await g.svc.state()).sources, { flatpak: true, nix: false });
  const d = await fake({ installed: ['steam', 'libreoffice-still'] }).svc.detect();
  assert.strictEqual(d.where.steam, 'arch');
  assert.strictEqual(d.where.libre, 'arch', 'l\'autre paquet de LibreOffice compte aussi');
});

test('1.4.9 : les paquets partent ensemble (un seul mot de passe), avec paru pour l\'AUR, puis le terminal', async () => {
  const f = fake({});
  const r = await f.svc.install(['ark', 'firefox', 'chrome', 'xiv'], { mode: 'auto', prefer: 'arch' });
  assert.deepStrictEqual([r.done, r.failed, r.left], [4, 0, 0]);
  assert.deepStrictEqual(f.roots(), ['/usr/bin/pacman -S --needed --noconfirm ark firefox firefox-i18n-fr paru']);
  const term = f.calls.filter(c => c[0] === 'konsole');
  assert.strictEqual(term.length, 1, 'un seul terminal pour tout l\'AUR');
  assert.deepStrictEqual(term[0][1].slice(0, 3), ['--nofork', '-e', 'bash']);
  assert.deepStrictEqual(term[0][1].slice(-3), ['paru', 'google-chrome', 'xivlauncher-bin']);
  assert.strictEqual(last(f.sent, 'ark').detail, 'Installé en paquet CachyOS.');
  assert.strictEqual(last(f.sent, 'chrome').detail, 'Installé depuis l\'AUR.');
  assert.deepStrictEqual(record(f).firefox, { arch: ['firefox', 'firefox-i18n-fr'] });
  assert.ok(!fs.existsSync(path.join(f.userData, 'omni-aur-fini')), 'le repère est effacé');
});

test('1.4.9 : en anglais, pas de paquet du français ; base-devel est ajouté seulement s\'il manque', async () => {
  const f = fake({ lang: 'en_US.UTF-8', installed: [], bins: ['flatpak', 'pacman', 'pkexec', 'konsole', 'paru'] });
  await f.svc.install(['firefox', 'spotify'], { mode: 'auto', prefer: 'arch' });
  assert.deepStrictEqual(f.roots(), ['/usr/bin/pacman -S --needed --noconfirm firefox base-devel']);
});

test('1.4.9 : mot de passe refusé : rien n\'est installé et aucun terminal ne s\'ouvre', async () => {
  for (const code of [126, 127]) {
    const f = fake({ pkexec: code });
    const r = await f.svc.install(['ark', 'chrome', 'pdfarranger'], { mode: 'semi', prefer: 'flatpak', formats: { ark: 'arch', chrome: 'arch' } });
    assert.deepStrictEqual([r.done, r.failed], [1, 2], 'le Flatpak choisi est quand même fait');
    assert.strictEqual(last(f.sent, 'ark').detail, 'Mot de passe non donné : rien n\'a été fait.');
    assert.strictEqual(last(f.sent, 'chrome').status, 'fail');
    assert.ok(!f.calls.some(c => c[0] === 'konsole'));
  }
});

test('1.4.9 : un paquet disparu des dépôts ne fait pas échouer les autres', async () => {
  const f = fake({ gone: ['ark', 'firefox-i18n-fr'] });
  const r = await f.svc.install(['ark', 'firefox'], { mode: 'auto', prefer: 'arch' });
  assert.deepStrictEqual([r.done, r.failed], [1, 1]);
  assert.deepStrictEqual(f.roots(), ['/usr/bin/pacman -S --needed --noconfirm firefox']);
  assert.strictEqual(last(f.sent, 'ark').detail, 'Ce paquet n\'est plus dans les dépôts de CachyOS.');
});

test('1.4.9 : terminal qui ne s\'ouvre pas, ou paquet refusé dans le terminal : c\'est dit', async () => {
  const f = fake({ term: false });
  await f.svc.install(['chrome'], { mode: 'auto', prefer: 'flatpak', formats: {} });
  assert.strictEqual(last(f.sent, 'chrome').detail, 'Installé en Flatpak.', 'Flatpak reste la forme par défaut');
  await f.svc.install(['spotify'], { mode: 'manual', prefer: 'arch', formats: { spotify: 'arch' } });
  assert.strictEqual(last(f.sent, 'spotify').detail, 'Aucun terminal n\'a pu s\'ouvrir : rien n\'a été installé depuis l\'AUR.');
  const g = fake({ refused: ['google-chrome'] });
  await g.svc.install(['chrome'], { mode: 'auto', prefer: 'arch' });
  assert.strictEqual(last(g.sent, 'chrome').status, 'fail');
});

test('1.4.9 : ce qui n\'a qu\'une forme prend celle-là', async () => {
  const f = fake({});
  await f.svc.install(['davinci', 'peazip'], { mode: 'auto', prefer: 'flatpak' });
  assert.strictEqual(last(f.sent, 'davinci').detail, 'Pas proposé en Flatpak : installé en paquet CachyOS.');
  await f.svc.install(['peazip'], { mode: 'auto', prefer: 'arch' });
  assert.strictEqual(last(f.sent, 'peazip').detail, 'Pas proposé en paquet CachyOS : installé en Flatpak.');
});

test('1.4.9 : retirer : seulement ce qu\'Omni a posé, d\'un seul mot de passe, et sans casser ce dont d\'autres ont besoin', async () => {
  const f = fake({ installed: ['base-devel', 'firefox'] });
  await f.svc.install(['ark', 'firefox', 'okular'], { mode: 'auto', prefer: 'arch' });
  assert.deepStrictEqual(record(f).firefox, { arch: ['firefox-i18n-fr'] }, 'Firefox était déjà là : seul le français est d\'Omni');
  const list = await f.svc.bloatList();
  assert.deepStrictEqual(list.items.map(x => x.desc), ['Paquet CachyOS', 'Paquet CachyOS', 'Paquet CachyOS']);
  f.calls.length = 0;
  const r = await f.svc.bloatRemove(['ark', 'firefox', 'okular']);
  assert.deepStrictEqual([r.done, r.failed], [3, 0]);
  assert.deepStrictEqual(f.roots(), ['/usr/bin/pacman -Rns --noconfirm ark firefox-i18n-fr okular']);
  assert.ok(f.installed.has('firefox'), 'Firefox reste');

  const g = fake({ needed: ['ark'] });
  await g.svc.install(['ark', 'okular'], { mode: 'auto', prefer: 'arch' });
  const s = await g.svc.bloatRemove(['ark', 'okular']);
  assert.deepStrictEqual([s.done, s.failed], [1, 1]);
  assert.strictEqual(last(g.sent, 'ark').detail, 'D\'autres programmes en ont besoin.');
  assert.ok(record(g).ark && !record(g).okular);
});

test('1.4.9 : mises à jour : Flatpak par Omni, le reste par Cachy-Update', async () => {
  const f = fake({ bins: ['flatpak', 'pacman', 'pkexec', 'konsole', 'cachy-update'] });
  assert.deepStrictEqual(await f.svc.windowsUpdates(), { ok: true, linux: true, distro: 'cachyos', tool: true });
  assert.strictEqual((await f.svc.upgradeAll()).message, 'Les Flatpak sont à jour. Le reste se met à jour avec Cachy-Update.');
  assert.ok(!f.calls.some(c => c[0] === 'pkexec'), 'Omni ne met pas le système à jour lui-même');
  assert.deepStrictEqual(await f.svc.openWindows('system-update'), { ok: true });
  assert.strictEqual(f.launched[0][0], 'konsole');
  assert.match(f.launched[0][1].join(' '), /^-e bash -c cachy-update; /);
  assert.deepStrictEqual(await fake({}).svc.windowsUpdates(), { ok: true, linux: true, distro: 'cachyos' });
});

test('1.4.9 : GNOME sur CachyOS : le terminal de GNOME, et on l\'attend', async () => {
  const f = fake({ desktop: 'GNOME', bins: ['flatpak', 'pacman', 'pkexec', 'paru', 'gnome-terminal'] });
  await f.svc.install(['spotify'], { mode: 'auto', prefer: 'arch' });
  const call = f.calls.find(c => c[0] === 'gnome-terminal');
  assert.deepStrictEqual(call[1].slice(0, 3), ['--wait', '--', 'bash']);
});

test('1.4.9 : le vrai script du terminal, avec de faux programmes', { skip: process.platform === 'win32' }, async () => {
  const dir = tmp(), bin = path.join(dir, 'bin'), state = path.join(dir, 'paquets'), seen = path.join(dir, 'paru.txt');
  fs.mkdirSync(bin);
  fs.writeFileSync(state, 'base-devel\n');
  const tool = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  tool('pacman', 'case "$1" in -Qq) cat "' + state + '" ;; -Si) exit 0 ;; esac');
  tool('pkexec', 'shift; shift 3; for p in "$@"; do echo "$p" >> "' + state + '"; done');
  tool('paru', 'echo "$*" >> "' + seen + '"; for p in "$@"; do :; done; echo "$p" >> "' + state + '"');
  tool('konsole', 'shift; shift; exec "$@"');
  const sent = [];
  const svc = createLinuxSetup({
    userData: path.join(dir, 'Omni Gaming'), home: dir, exec: defaultExec,
    env: { HOME: dir, PATH: bin + ':/usr/bin:/bin', LANG: 'fr_FR.UTF-8', XDG_CURRENT_DESKTOP: 'KDE' },
    exists: async (p) => fs.existsSync(p), readFile: async () => CACHY, readdir: async (d) => fs.readdirSync(d),
    launch: async () => {}, openExternal: async () => {}, send: (p) => sent.push(p), log: () => {}, pollMs: 20,
    tr: (x) => (x === 'Appuie sur Entrée pour fermer cette fenêtre.' ? 'Press "Enter" to close; it\'s done $(id)' : x)
  });
  const r = await svc.install(['spotify', 'chrome'], { mode: 'auto', prefer: 'arch' });
  assert.deepStrictEqual([r.done, r.failed], [2, 0]);
  assert.strictEqual(fs.readFileSync(seen, 'utf8'), '-S --needed -- spotify\n-S --needed -- google-chrome\n');
  const script = path.join(dir, 'Omni Gaming', 'omni-aur.sh');
  const shown = await defaultExec('bash', [script, path.join(dir, 'repere'), 'true'], {});
  assert.ok(shown.stdout.includes('Press "Enter" to close; it\'s done $(id)'), 'une traduction n\'est jamais exécutée');
  assert.ok(shown.stdout.includes('appuie sur la touche q'));
  assert.ok(fs.existsSync(path.join(dir, 'repere')), 'le repère de fin est écrit à la fermeture');
});

test('1.4.9 : l\'écran dit d\'où vient chaque paquet et où se tape le mot de passe', () => {
  const src = read('src/renderer/premier.js');
  for (const t of ['CachyOS / AUR', 'Installer depuis l\\\'AUR', 'Installer en paquet CachyOS', 'jamais dans Omni.', 'Ouvrir Cachy-Update']) assert.ok(src.includes(t), t);
  assert.ok(read('src/main.js').includes('tr: (x) => i18n.tr(x)'));
});
