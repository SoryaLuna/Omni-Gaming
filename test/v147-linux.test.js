'use strict';
// 1.4.7 : « Premier démarrage » sous Linux (GLF OS, CachyOS, Bazzite ; KDE et GNOME). Rien n'est exécuté : les commandes sont fausses et relevées.
// Ce qui compte : liste fermée, aucun passage administrateur, rien de personnel à l'écran, réglages annulables, seul ce qu'Omni a installé se retire.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../src/core/pcsetup/catalog-linux');
const { createLinuxSetup, desktopOf, distroOf } = require('../src/core/pcsetup/linux');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const HOME = '/home/quelquun';

// Faux système : « bins » les programmes présents, « kde » les clés de KDE, « gs » celles de GNOME.
function fake(o) {
  const opt = o || {};
  const calls = [], sent = [], opened = [], launched = [];
  const bins = new Set(opt.bins || ['flatpak', 'nix', 'kreadconfig6', 'kwriteconfig6', 'plasma-apply-colorscheme', 'pgrep', 'lsblk']);
  const kde = Object.assign({ 'kdeglobals/General/ColorScheme': 'BreezeLight' }, opt.kde);
  const gs = Object.assign({ 'org.gnome.desktop.interface/color-scheme': "'default'" }, opt.gs);
  const flatpaks = new Set(opt.flatpaks || []);
  const profile = Object.assign({}, opt.profile);
  const ok = (stdout) => ({ code: 0, stdout: stdout || '', stderr: '' });
  const ko = (stderr, code) => ({ code: code || 1, stdout: '', stderr: stderr || '' });
  const answer = (name, a, o2) => {
    if (name === 'flatpak') {
      if (a[0] === 'list') return ok(Array.from(flatpaks).join('\n') + '\n');
      if (a[0] === 'remote-add') return ok();
      if (a[0] === 'install') { if (opt.failFlatpak) return ko('error: Unable to download summary', 1); flatpaks.add(a[a.length - 1]); return ok(); }
      if (a[0] === 'uninstall') { flatpaks.delete(a[a.length - 1]); return ok(); }
      if (a[0] === 'update') return ok();
    }
    if (name === 'nix') {
      const i = a.indexOf('profile');
      const verb = a[i + 1];
      if (verb === 'list') return ok(JSON.stringify({ elements: profile, version: 3 }));
      if (verb === 'add' && opt.oldNix) return ko("error: 'add' is not a recognised command");
      if (verb === 'add' || verb === 'install') {
        const attr = a[i + 2].replace('nixpkgs#', '');
        const unfree = C.SOFTWARE.find(x => x.nix === attr).unfree;
        if (unfree && !(o2 && o2.env && o2.env.NIXPKGS_ALLOW_UNFREE === '1') && !opt.bubble) return ko('error: unfree');
        profile[attr.split('.').pop()] = { attrPath: 'legacyPackages.x86_64-linux.' + attr };
        return ok();
      }
      if (verb === 'remove') { delete profile[a[i + 2]]; return ok(); }
      if (verb === 'upgrade') return ok();
    }
    if (name === 'kreadconfig6') return ok((kde[a[1] + '/' + a[3] + '/' + a[5]] || '') + '\n');
    if (name === 'kwriteconfig6') { const k = a[1] + '/' + a[3] + '/' + a[5]; if (a[6] === '--delete') delete kde[k]; else kde[k] = a[6]; return ok(); }
    if (name === 'plasma-apply-colorscheme') { kde['kdeglobals/General/ColorScheme'] = a[0]; return ok(); }
    if (name === 'gsettings') { const k = a[1] + '/' + a[2]; if (a[0] === 'get') return ok((gs[k] === undefined ? 'false' : gs[k]) + '\n'); gs[k] = a[3]; return ok(); }
    if (name === 'pgrep') return { code: (opt.running || []).includes(a[1]) ? 0 : 1, stdout: '', stderr: '' };
    if (name === 'lsblk') return ok(opt.lsblk || '{"blockdevices":[]}');
    if (name === 'kbuildsycoca6') return ok();
    return ko('inconnu : ' + name);
  };
  const exec = async (file, args, o2) => {
    const name = path.basename(file);
    calls.push([name, args, o2]);
    if (name === 'systemd-run') {
      const i = args.indexOf('--');
      return answer(path.basename(args[i + 1]), args.slice(i + 2), o2);
    }
    return answer(name, args, o2);
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-linux-'));
  const svc = createLinuxSetup({
    userData: dir, home: HOME, exec, env: Object.assign({ HOME, PATH: '/usr/bin', XDG_CURRENT_DESKTOP: opt.desktop || 'KDE' }, opt.env),
    exists: async (p) => p.startsWith('/run/current-system/sw/bin/') && bins.has(path.basename(p)),
    readFile: async () => opt.osRelease || 'NAME="GLF OS"\nID=glf-os\n',
    readdir: async (d) => { if (d !== '/run/current-system/sw/bin') throw new Error('absent'); return Array.from(bins); },
    launch: async (f, a) => { launched.push([path.basename(f), a]); }, openExternal: async (u) => { opened.push(u); },
    send: (p) => sent.push(p), log: () => {}
  });
  return { svc, calls, sent, opened, launched, kde, gs, flatpaks, profile, dir, bins };
}
const nixCalls = (f) => f.calls.filter(c => c[0] === 'nix' && c[1].includes('profile') && !c[1].includes('list'));

test('1.4.7 liste Linux : fermée, chaque logiciel a au moins une forme, profils cohérents', () => {
  const ids = C.SOFTWARE.map(x => x.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  assert.ok(ids.length >= 55);
  for (const x of C.SOFTWARE) {
    assert.match(x.id, /^[a-z0-9]+$/);
    assert.ok(x.name && x.desc && (x.flatpak || x.nix || x.arch || x.page), x.id);   // 2.1.1 : certains ne sont que dans l'AUR ou sur leur page
    if (x.flatpak) assert.match(x.flatpak, /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)+$/, x.id);
    if (x.nix) assert.match(x.nix, /^[A-Za-z0-9_.-]+$/, x.id);
    assert.ok(C.CATEGORIES.some(c => c.id === x.cat), x.id);
  }
  for (const p of C.PROFILES) for (const id of p.software) assert.ok(C.software(id), p.id + ' ' + id);
  for (const s of C.SETTINGS) assert.ok(['kde', 'gnome'].includes(s.desktop) && (s.kind !== 'keys' || s.keys.length), s.id);   // 2.1.1 : navigateur, extensions, aide clavier
  for (const s of C.SETTINGS) for (const q of s.choices) assert.ok(s.kind !== 'keys' || q.values.length === s.keys.length, s.id + ' ' + q.code);
});

test('1.4.7 le système est reconnu : GLF OS, CachyOS, Bazzite, NixOS ; KDE ou GNOME', () => {
  assert.strictEqual(distroOf('ID=nixos\nPRETTY_NAME="GLF OS 26.11"\n').id, 'glf');
  assert.strictEqual(distroOf('NAME="CachyOS Linux"\nID=cachyos\nID_LIKE=arch\n').id, 'cachyos');
  assert.strictEqual(distroOf('NAME="Bazzite"\nID=bazzite\nID_LIKE="fedora"\n').id, 'bazzite');
  assert.strictEqual(distroOf('ID=nixos\nNAME=NixOS\nHOME_URL="https://glf.example/"\n').id, 'nixos');
  assert.strictEqual(distroOf('ID=debian\n').id, 'linux');
  assert.strictEqual(desktopOf({ XDG_CURRENT_DESKTOP: 'KDE' }), 'kde');
  assert.strictEqual(desktopOf({ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }), 'gnome');
  assert.strictEqual(desktopOf({ DESKTOP_SESSION: 'plasma' }), 'kde');
  assert.strictEqual(desktopOf({ XDG_CURRENT_DESKTOP: 'XFCE' }), '');
});

test('1.4.7 état : réglages du bureau reconnu seulement, système et formes disponibles', async () => {
  const k = await fake().svc.state();
  assert.deepStrictEqual([k.linux, k.windows, k.desktop, k.distro.name, k.sources.flatpak, k.sources.nix], [true, false, 'kde', 'GLF OS', true, true]);
  assert.ok(k.settings.length && k.settings.every(s => s.id.startsWith('kde') || s.group === 'startup'));   // 2.1.1 : « Démarrage »
  const g = await fake({ desktop: 'GNOME', bins: ['flatpak'] }).svc.state();
  assert.ok(g.settings.length && g.settings.every(s => s.id.startsWith('gnome') || s.group === 'startup'));
  assert.strictEqual(g.sources.nix, false);
  const none = await fake({ desktop: 'XFCE' }).svc.state();
  assert.deepStrictEqual([none.settings.length, none.groups.length], [0, 0]);
});

test('1.4.7 déjà là : Flatpak, profil Nix ou programme du système', async () => {
  const f = fake({ flatpaks: ['org.videolan.VLC'], profile: { gimp: { attrPath: 'legacyPackages.x86_64-linux.gimp' } }, bins: ['flatpak', 'nix', 'steam'] });
  const r = await f.svc.detect();
  assert.deepStrictEqual([r.where.vlc, r.where.gimp, r.where.steam], ['flatpak', 'nix', 'system']);
  assert.deepStrictEqual(r.installed.sort(), ['gimp', 'steam', 'vlc']);
});

test('1.4.7 installation « Auto » : la forme préférée, sinon l\'autre ; non libre dit à Nix ; jamais administrateur', async () => {
  const f = fake();
  const r = await f.svc.install(['vlc', 'btop', 'rm -rf'], { mode: 'auto', prefer: 'flatpak' });
  assert.deepStrictEqual([r.ok, r.done, r.failed], [true, 2, 0]);
  assert.ok(f.flatpaks.has('org.videolan.VLC'));
  assert.ok(f.profile.btop);
  assert.strictEqual(f.sent.filter(s => s.id === 'btop').pop().detail, 'Pas proposé en Flatpak : installé en paquet Nix.');
  const inst = f.calls.find(c => c[0] === 'flatpak' && c[1][0] === 'install')[1];
  assert.deepStrictEqual(inst, ['install', '--user', '-y', '--noninteractive', 'flathub', 'org.videolan.VLC']);
  await f.svc.install(['discord'], { mode: 'auto', prefer: 'nix' });
  const d = nixCalls(f).pop();
  assert.ok(d[1].includes('--impure') && d[1].includes('nixpkgs#discord'));
  assert.strictEqual(d[2].env.NIXPKGS_ALLOW_UNFREE, '1');
  await f.svc.install(['firefox'], { mode: 'auto', prefer: 'nix' });
  assert.ok(!nixCalls(f).pop()[1].includes('--impure'));   // un logiciel libre n'ouvre rien
  for (const c of f.calls) assert.ok(!['sudo', 'pkexec', 'run0'].includes(c[0]) && !c[1].some(a => /sudo|pkexec/.test(a)), c[0]);
});

test('1.4.7 « Semi auto » : la forme de chaque logiciel ; ancien Nix (« install ») ; échec expliqué', async () => {
  const f = fake({ oldNix: true });
  const r = await f.svc.install(['vlc', 'gimp'], { mode: 'semi', prefer: 'flatpak', formats: { vlc: 'nix', gimp: 'flatpak' } });
  assert.strictEqual(r.done, 2);
  assert.ok(f.profile.vlc && f.flatpaks.has('org.gimp.GIMP'));
  assert.deepStrictEqual(nixCalls(f).map(c => c[1][c[1].indexOf('profile') + 1]), ['add', 'install']);
  const g = fake({ failFlatpak: true });
  const x = await g.svc.install(['vlc'], { prefer: 'flatpak' });
  assert.strictEqual(x.failed, 1);
  assert.strictEqual(g.sent.pop().detail, 'Le téléchargement n\'a pas marché : vérifie ta connexion.');
  const none = fake({ bins: [] });
  assert.strictEqual((await none.svc.install(['vlc'])).ok, false);
});

test('1.4.7 depuis l\'AppImage, les commandes partent hors de la « bulle » avec leurs réglages', async () => {
  const f = fake({ bubble: true, env: { APPIMAGE: '/x/Omni.AppImage', APPDIR: '/tmp/.mount', DISPLAY: ':0' }, bins: ['flatpak', 'nix', 'systemd-run'] });
  await f.svc.install(['discord'], { prefer: 'nix' });
  const c = f.calls.find(x => x[0] === 'systemd-run' && x[1].includes('nixpkgs#discord'));
  for (const a of ['--user', '--pipe', '--wait', '--setenv=DISPLAY=:0', '--setenv=NIXPKGS_ALLOW_UNFREE=1', '--']) assert.ok(c[1].includes(a), a);
  assert.ok(!c[2].env.APPDIR);
});

test('1.4.7 réglages KDE : appliqués, vérifiés, puis remis comme avant ; Dolphin ouvert = refus', async () => {
  const f = fake();
  const r = await f.svc.applySettings(['kdedark', 'kdenumlock', 'gnomedark']);
  assert.deepStrictEqual([r.done, r.failed, r.undoCount], [2, 0, 2]);
  assert.strictEqual(f.kde['kdeglobals/General/ColorScheme'], 'BreezeDark');
  assert.strictEqual(f.kde['kcminputrc/Keyboard/NumLock'], '0');
  await f.svc.applySettings(['kdedark']);   // déjà fait : l'original gardé ne change pas
  const u = await f.svc.undo();
  assert.deepStrictEqual([u.done, u.failed, u.undoCount], [2, 0, 0]);
  assert.strictEqual(f.kde['kdeglobals/General/ColorScheme'], 'BreezeLight');
  assert.ok(!('kcminputrc/Keyboard/NumLock' in f.kde));
  const d = fake({ running: ['dolphin'] });
  const x = await d.svc.applySettings(['kdedolphin']);
  assert.strictEqual(x.failed, 1);
  assert.ok(!d.calls.some(c => c[0] === 'kwriteconfig6'));
});

test('1.4.7 réglages GNOME : appliqués puis remis ; un réglage de KDE est ignoré sous GNOME', async () => {
  const f = fake({ desktop: 'GNOME', bins: ['gsettings'] });
  const r = await f.svc.applySettings(['gnomedark', 'kdedark']);
  assert.deepStrictEqual([r.done, r.failed], [1, 0]);
  assert.strictEqual(f.gs['org.gnome.desktop.interface/color-scheme'], "'prefer-dark'");
  await f.svc.undo();
  assert.strictEqual(f.gs['org.gnome.desktop.interface/color-scheme'], "'default'");
});

test('1.4.7 retirer : seulement ce qu\'Omni a installé, sans effacer les données', async () => {
  const f = fake({ flatpaks: ['org.mozilla.firefox'] });
  await f.svc.install(['vlc'], { prefer: 'flatpak' });
  await f.svc.install(['gimp'], { prefer: 'nix' });
  const l = await f.svc.bloatList();
  assert.deepStrictEqual(l.present.sort(), ['gimp', 'vlc']);   // Firefox n'a pas été installé par Omni
  const r = await f.svc.bloatRemove(['vlc', 'gimp', 'firefox']);
  assert.deepStrictEqual([r.done, r.failed], [2, 0]);
  assert.ok(f.flatpaks.has('org.mozilla.firefox') && !f.flatpaks.has('org.videolan.VLC') && !f.profile.gimp);
  const un = f.calls.find(c => c[0] === 'flatpak' && c[1][0] === 'uninstall')[1];
  assert.ok(!un.includes('--delete-data') && un.includes('--user'));
  assert.deepStrictEqual((await f.svc.bloatList()).present, []);
});

test('1.4.7 disques : seulement montrés, celui du système marqué, aucun nom d\'utilisateur', async () => {
  const lsblk = JSON.stringify({ blockdevices: [
    { name: 'nvme0n1', type: 'disk', size: 500e9, model: 'SSD', tran: 'nvme', children: [{ name: 'p1', type: 'part', size: 1e9, mountpoints: ['/boot'], fstype: 'vfat' }, { name: 'p2', type: 'part', size: 499e9, mountpoints: ['/', '/nix/store'], fstype: 'ext4' }] },
    { name: 'sda', type: 'disk', size: 1e12, model: 'Jeux', tran: 'sata', children: [{ name: 'sda1', type: 'part', size: 1e12, mountpoints: ['/run/media/quelquun/Jeux'], fstype: 'ext4', label: 'Jeux' }] },
    { name: 'zram0', type: 'disk', size: 8e9 }] });
  const f = fake({ lsblk });
  const r = await f.svc.disks();
  assert.deepStrictEqual(r.disks.map(d => [d.name, d.locked]), [['SSD', 'Disque du système'], ['Jeux', '']]);
  assert.ok(!JSON.stringify(r).includes('quelquun'));
  assert.strictEqual((await f.svc.format({ confirm: 'FORMATER', number: 1 })).ok, false);
});

test('1.4.7 mises à jour, comptes, disques et pages : programmes du bureau et adresses sûres', async () => {
  const f = fake({ bins: ['flatpak', 'nix', 'systemsettings', 'partitionmanager'], profile: { gimp: { attrPath: 'legacyPackages.x86_64-linux.gimp' } } });
  assert.deepStrictEqual(await f.svc.windowsUpdates(), { ok: true, linux: true, distro: 'glf' });
  assert.strictEqual((await f.svc.upgradeAll()).message, 'Les logiciels sont à jour.');
  assert.ok(f.calls.some(c => c[0] === 'flatpak' && c[1][0] === 'update') && f.calls.some(c => c[0] === 'nix' && c[1].includes('upgrade')));
  await f.svc.openWindows('accounts');
  await f.svc.openWindows('disks');
  await f.svc.openWindows('page:vlc');
  await f.svc.openWindows('page:btop');
  assert.deepStrictEqual(f.launched, [['systemsettings', ['kcm_users']], ['partitionmanager', []]]);
  assert.deepStrictEqual(f.opened, ['https://flathub.org/apps/org.videolan.VLC', 'https://search.nixos.org/packages?query=btop']);
  assert.strictEqual((await f.svc.openWindows('page:inconnu')).ok, false);
});

test('1.4.7 branché dans l\'application et dans la page (Windows et Linux)', () => {
  const main = read('src/main.js');
  assert.match(main, /process\.platform === 'linux'\) \{[^\n]*\n\s+pcCtl = createLinuxSetup\(/);
  const p = read('src/renderer/premier.js');
  assert.match(p, /const isLin = \(\) => S\.platform === 'linux'/);
  assert.match(p, /if \(!isWin\(\) && !isLin\(\)\) return null;/);
  assert.match(read('src/renderer/onboarding.js'), /S\.platform === 'win32' \|\| S\.platform === 'linux'/);
});

test('1.4.7 sans trousseau sous Linux, « Lecture » ne dit pas que les secrets sont chiffrés', () => {
  const h = read('src/lecture/host.js');
  assert.match(h, /getSelectedStorageBackend\(\) === 'basic_text'/);
  assert.match(h, /isEncryptionAvailable\(\) && !plainOnly\(\)/);
});
