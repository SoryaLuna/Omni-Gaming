'use strict';
// 1.4.8 : Bazzite (Flatpak seul) et GNOME sur Bazzite comme sur CachyOS ; le nom du gagnant quand il ne se lit pas sur la roue ;
// l'ordre haut / bas de l'accueil en mode console. Rien n'est exécuté : les commandes sont fausses et relevées.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../src/core/pcsetup/catalog-linux');
const { createLinuxSetup } = require('../src/core/pcsetup/linux');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const BAZZITE = 'NAME="Bazzite"\nID=bazzite\nID_LIKE="fedora"\n';
const CACHY = 'NAME="CachyOS Linux"\nID=cachyos\nID_LIKE=arch\n';

function fake(o) {
  const opt = o || {};
  const calls = [], sent = [], opened = [], launched = [];
  const bins = new Set(opt.bins || ['flatpak']);
  const exec = async (file, args) => {
    const name = path.basename(file);
    calls.push([name, args]);
    if (name === 'flatpak') return { code: 0, stdout: '', stderr: '' };
    if (name === 'nix') return { code: 0, stdout: '{"elements":{},"version":3}', stderr: '' };
    return { code: 1, stdout: '', stderr: 'inconnu' };
  };
  const svc = createLinuxSetup({
    userData: fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v148-')), home: '/home/quelquun', exec,
    env: { HOME: '/home/quelquun', PATH: '/usr/bin', XDG_CURRENT_DESKTOP: opt.desktop || 'KDE' },
    exists: async (p) => p.startsWith('/usr/bin/') && bins.has(path.basename(p)),
    readFile: async () => opt.osRelease || BAZZITE,
    readdir: async (d) => { if (d !== '/usr/bin') throw new Error('absent'); return Array.from(bins); },
    launch: async (f, a) => { launched.push([path.basename(f), a]); }, openExternal: async (u) => { opened.push(u); },
    send: (p) => sent.push(p), log: () => {}
  });
  return { svc, calls, sent, opened, launched };
}
const last = (sent, id) => sent.filter(p => p.id === id).pop();

test('1.4.8 : sur Bazzite, Flatpak seul, même quand Nix est là', async () => {
  const f = fake({ bins: ['flatpak', 'nix'] });
  const st = await f.svc.state();
  assert.strictEqual(st.distro.id, 'bazzite');
  assert.deepStrictEqual(st.sources, { flatpak: true, nix: false });
  await f.svc.install(['ark', 'vlc'], { mode: 'semi', prefer: 'nix', formats: { vlc: 'nix' } });
  assert.ok(!f.calls.some(c => c[0] === 'nix'), 'Nix n\'est jamais appelé sur Bazzite');
  for (const id of ['org.kde.ark', 'org.videolan.VLC']) assert.ok(f.calls.some(c => c[0] === 'flatpak' && c[1][0] === 'install' && c[1].includes(id) && c[1].includes('--user')), id);
});

test('1.4.8 : sur Bazzite, ce qui n\'a pas de Flatpak ouvre sa page officielle, sans compter comme un échec', async () => {
  const f = fake({});
  const r = await f.svc.install(['btop', 'davinci'], { mode: 'auto', prefer: 'flatpak' });
  assert.strictEqual(r.failed, 0);
  assert.strictEqual(last(f.sent, 'btop').status, 'skip');
  assert.deepStrictEqual(f.opened, ['https://github.com/aristocratos/btop', 'https://www.blackmagicdesign.com/products/davinciresolve']);
  await f.svc.openWindows('page:7zip');
  assert.strictEqual(f.opened[2], 'https://www.7-zip.org/download.html');
});

test('1.4.8 : la liste dit où trouver chaque logiciel sans Flatpak', () => {
  for (const x of C.SOFTWARE) {
    if (x.flatpak) continue;
    assert.ok(/^https:\/\//.test(x.page || ''), x.id);
  }
  assert.strictEqual(C.software('ark').flatpak, 'org.kde.ark');
});

test('1.4.8 : GLF OS garde les deux formes', async () => {
  const f = fake({ bins: ['flatpak', 'nix'], osRelease: 'NAME="GLF OS"\nID=glf-os\n' });
  assert.deepStrictEqual((await f.svc.state()).sources, { flatpak: true, nix: true });
});

test('1.4.8 : GNOME sur Bazzite et sur CachyOS : réglages GNOME, outils du système', async () => {
  for (const [osRelease, id] of [[BAZZITE, 'bazzite'], [CACHY, 'cachyos']]) {
    const f = fake({ desktop: 'GNOME', osRelease, bins: ['flatpak', 'gsettings', 'gnome-control-center', 'gnome-disks'] });
    const st = await f.svc.state();
    assert.strictEqual(st.distro.id, id);
    assert.strictEqual(st.desktop, 'gnome');
    assert.ok(st.settings.length >= 5 && st.settings.every(x => x.id.startsWith('gnome') || x.group === 'startup'), id + ' : réglages GNOME');   // 2.1.1 : « Démarrage »
    assert.deepStrictEqual(await f.svc.openWindows('accounts'), { ok: true });
    assert.deepStrictEqual(await f.svc.openWindows('disks'), { ok: true });
    assert.deepStrictEqual(f.launched, [['gnome-control-center', ['system', 'users']], ['gnome-disks', []]]);
  }
});

test('1.4.8 : Bazzite en KDE n\'a que « Disques » de GNOME : c\'est lui qui s\'ouvre', async () => {
  const f = fake({ bins: ['flatpak', 'systemsettings', 'gnome-disks'] });
  await f.svc.openWindows('disks');
  assert.deepStrictEqual(f.launched, [['gnome-disks', []]]);
});

test('1.4.8 : avec une seule forme, « Semi auto » (choisir la forme) n\'est pas proposé', () => {
  const src = read('src/renderer/premier.js');
  assert.ok(src.includes("MODES_LINUX.filter(m => !(m[0] === 'semi' && oneForm()))"));
  assert.ok(src.includes('modesHere().map('));
});

test('1.4.8 : la roue montre le nom quand il ne se lit pas, jusqu\'au prochain lancer', () => {
  const js = read('src/renderer/roue/omni.js'), css = read('src/renderer/roue/omni.css');
  assert.ok(js.includes('if (G.comp) return true;'), 'beaucoup de choix : nom affiché');
  assert.ok(js.includes('unreadable(winnerIndex)) showName(pop);'));
  assert.ok(js.includes('if (v) hideName();'), 'il part au lancer suivant');
  assert.ok(/\.winner\.omni-name \{[^}]*pointer-events: none/.test(css), 'il ne bloque aucun bouton');
});

test('1.4.8 : accueil console : haut et bas suivent l\'ordre à l\'écran', () => {
  const src = read('src/renderer/console.js');
  assert.ok(src.includes("if (dir === 'down') focusEl($('#media-row .mr-item') || (xboxStyle() ? $('#x-cats .x-cat') : $('#h-play')));"));
  assert.ok(src.includes("if (dir === 'up' && a0.id === 'h-read') { focusEl($('#h-play')); return; }"));
  assert.ok(src.includes("focusEl(dir === 'up' ? game : $(xboxStyle() ? '#x-cats .x-cat' : '#h-play'));"));
});

// ---------- 1.4.8 : « Omni Gaming » le moins possible ----------
const vdf = require('../src/core/steamshortcut');
const self = require('../src/core/selfmanage');

test('1.4.8 nom : les fichiers à télécharger s\'appellent Omni-…', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const n of [pkg.build.linux.artifactName, pkg.build.win.artifactName, pkg.build.nsis.artifactName]) assert.match(n, /^Omni-\$\{version\}/);
  for (const f of ['linux/flatpak/construire.sh', 'scripts/publier-release.sh', '.github/workflows/release.yml', 'src/core/flatpakupdate.js', 'scripts/latest-linux.js', 'README.md']) assert.ok(!/OmniGaming-/.test(read(f)), f);
});

test('1.4.8 nom : l\'ancien désinstallateur et l\'ancien installateur restent reconnus', () => {
  const has = name => ({ existsSync: p => p.endsWith('\\' + name) });
  assert.match(self.findUninstaller('C:\\P\\Omni\\Omni.exe', has('Uninstall Omni.exe')), /Uninstall Omni\.exe$/);
  assert.match(self.findUninstaller('C:\\P\\Omni Gaming\\Omni.exe', has('Uninstall Omni Gaming.exe')), /Uninstall Omni Gaming\.exe$/);
  assert.strictEqual(self.findUninstaller('C:\\P\\x.exe', { existsSync: () => false }), '');
  for (const n of ['Omni-1.5.0-installateur.exe', 'OmniGaming-1.4.0-installateur (1).exe']) assert.ok(self.isOmniInstaller(n), n);
  assert.ok(!self.isOmniInstaller('Autre-1.0.0-installateur.exe'));
});

test('1.4.8 nom : l\'entrée Steam suit « Omni.exe » sans être doublée, et se retire toujours', () => {
  const dir = 'C:\\Users\\a\\AppData\\Local\\Programs\\Omni Gaming';
  const before = vdf.addOmni(null, { exe: dir + '\\Omni Gaming.exe', dir });
  const exe = dir + '\\Omni.exe';
  const after = vdf.renameExe(before, exe);
  assert.ok(after && after.includes('"' + exe + '"') && !after.includes('Omni Gaming.exe'));
  assert.strictEqual(vdf.renameExe(after, exe), null, 'une seule fois');
  assert.ok(vdf.addOmni(before, { exe, dir }).includes('"' + exe + '"'), '« Ajouter à Steam » la corrige aussi');
  assert.strictEqual(vdf.addOmni(after, { exe, dir }), null);
  assert.ok(vdf.removeOmni(before, exe), 'l\'ancienne entrée part avec « tout supprimer »');
  assert.strictEqual(vdf.renameExe(before, 'D:\\ailleurs\\Omni.exe'), null, 'une autre copie n\'est pas touchée');
});

test('1.4.8 nom : les raccourcis de la version installée suivent', () => {
  const zip = read('src/core/zipshortcut.js');
  assert.ok(zip.includes("['Omni', 'Omni Gaming', 'omni-gaming'].flatMap"));
  const re = new RegExp(/const isOmniExe = t => \/(.+)\/i\.test/.exec(zip)[1], 'i');
  for (const t of ['C:\\x\\Omni Gaming.exe', 'C:\\Users\\a\\AppData\\Local\\Programs\\Omni\\Omni.exe', 'C:\\Users\\a\\AppData\\Local\\Programs\\omni-gaming\\Omni.exe']) assert.ok(re.test(t), t);
  assert.ok(!re.test('C:\\Jeux\\Autre\\Omni.exe'), 'un autre programme nommé omni.exe n\'est pas pris');
});
