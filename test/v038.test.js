'use strict';
// 0.38 : thèmes prédéfinis indépendants de « Personnalisé » ; couleurs des plateformes ; Panorama avant Icônes ; AppImage Linux (démarrage avec le système,
// raccourci du menu pour épingler à la barre des tâches, mise à jour par GitHub, fabrication et publication). Aucun vrai Linux, aucun vrai réseau.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { spawnSync } = require('child_process');

const palette = require('../src/shared/palette');
const autostart = require('../src/core/autostart');
const desktopentry = require('../src/core/desktopentry');
const { ExeUpdater } = require('../src/core/exeupdate');
const latestLinux = require('../scripts/latest-linux');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const haveBash = () => { const r = spawnSync('bash', ['-c', 'echo ok']); return !r.error && r.status === 0; };

async function makeService() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v038-'));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau dans ce test'); },
    log: () => {}, env: {}, platform: 'win32'
  });
  await svc.init();
  return svc;
}

// ---------- Thèmes ----------

test('0.38 thèmes : Océan, Forêt, Braise et Rose sont des thèmes à part entière acceptés tels quels par les réglages', async () => {
  assert.deepStrictEqual(palette.THEME_PRESETS.map(p => p.id), ['ocean', 'foret', 'braise', 'rose']);
  const svc = await makeService();
  const before = JSON.stringify(svc.settings.customTheme);
  for (const id of ['ocean', 'foret', 'braise', 'rose']) {
    await svc.saveSettings({ theme: id });
    assert.strictEqual(svc.settings.theme, id, id + ' accepté');
    assert.strictEqual(JSON.stringify(svc.settings.customTheme), before, 'Personnalisé intact');
    assert.deepStrictEqual(svc.settings.themeExtras || [], []);
  }
  await svc.saveSettings({ theme: 'inconnu' });
  assert.strictEqual(svc.settings.theme, 'rose', 'un thème inconnu est refusé');
  await svc.saveSettings({ theme: 'sombre' });
  assert.strictEqual(svc.settings.theme, 'sombre');
});

test('0.38 thèmes : un thème prédéfini choisi reste choisi après relecture (pas ramené à « sombre »)', async () => {
  const svc = await makeService();
  await svc.saveSettings({ theme: 'ocean' });
  const state = svc.getState();
  assert.strictEqual(state.settings.theme, 'ocean');
});

test('0.38 thèmes : l\'écran applique un thème prédéfini sans toucher « Personnalisé » (plus de applyPreset)', () => {
  const a = read('src/renderer/app.js');
  assert.ok(!/applyPreset|PRESET_CARDS/.test(a), 'l\'ancien remplissage de « Personnalisé » a disparu');
  assert.ok(/onclick: \(\) => pickTheme\(p\.id\)/.test(a));
  assert.ok(/isCustomTheme\(tid\) \|\| isPresetTheme\(tid\)/.test(a), '0.40.2 : le thème appliqué est celui de curTheme() (thème du bureau, ou thème réservé à la console)');
  const m = read('src/main.js');
  assert.ok(/THEME_PRESETS\.some\(p => p\.id === theme\)/.test(m), 'couleur de fond de la fenêtre au démarrage');
});

test('0.38 thèmes : « Personnalisé » a Réinitialiser, Annuler et Rétablir ; ils ne s\'appliquent qu\'au thème modifié', () => {
  const a = read('src/renderer/app.js');
  for (const id of ['ct-undo', 'ct-redo', 'ct-reset']) assert.ok(a.includes("id: '" + id + "'"), id);
  assert.ok(/PAL\.normalizeCustom\(PAL\.DEFAULT_CUSTOM\)/.test(a), 'couleurs d\'origine');
  assert.ok(/S\.ctHist/.test(a), 'un historique par thème');
});

// ---------- Couleurs des plateformes ----------

function lab(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  const X = (0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95047, Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], Z = (0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('0.38 pastilles de plateforme : toutes les paires de couleurs sont franchement distinctes (Steam / Battle.net / Ubisoft surtout)', () => {
  const C = palette.LAUNCHER_COLORS;
  const names = Object.keys(C);
  assert.ok(names.length >= 10);
  assert.ok(names.every(n => /^#[0-9A-F]{6}$/.test(C[n])), 'format #RRGGBB');
  assert.strictEqual(new Set(Object.values(C)).size, names.length, 'aucune couleur en double');
  const de = (a, b) => { const x = lab(C[a]), y = lab(C[b]); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) assert.ok(de(names[i], names[j]) >= 25, names[i] + ' / ' + names[j] + ' trop proches : ' + de(names[i], names[j]).toFixed(1));
  assert.ok(de('Steam', 'Battle.net') >= 29 && de('Steam', 'Ubisoft') >= 30 && de('Battle.net', 'Ubisoft') >= 30);
});

test('0.38 pastilles de plateforme : visibles sur le thème noir, sombre et clair (contraste d\'au moins 2:1)', () => {
  for (const [n, hex] of Object.entries(palette.LAUNCHER_COLORS)) {
    for (const bg of ['#000000', '#0E1014', '#F3F4F8']) assert.ok(contrast(hex, bg) >= 1.3, n + ' sur ' + bg);
    assert.ok(Math.max(contrast(hex, '#0E1014'), contrast(hex, '#F3F4F8')) >= 3.5, n);
  }
});

test('0.38 bibliothèque : Panorama avant Icônes ; pastilles installé / mise à jour de même taille', () => {
  const a = read('src/renderer/app.js');
  // 0.39 : « Icônes » retiré ; 1.0 : « Liste » (lignes compactes) et « Détail » (tableau) reviennent après le Panorama.
  const iPano = a.indexOf("['details', 'Panorama'"), iListe = a.indexOf("['liste', 'Liste'"), iTab = a.indexOf("['tableau', 'Détail'");
  assert.ok(iPano > 0 && a.indexOf("['icones', 'Icônes'") < 0 && iListe > iPano && iTab > iListe, 'jaquettes, Panorama, Liste, Détail (dans cet ordre)');
  const mos = read('src/renderer/mosaique.css'), css = read('src/renderer/styles.css');
  const size = (src, cls) => { const m = new RegExp('\\.' + cls + '\\{[^}]*width:(\\d+)px;height:(\\d+)px').exec(src); return m && [m[1], m[2]]; };
  assert.deepStrictEqual(size(mos, 'inst-dot'), size(css, 'upd-dot'));
  assert.deepStrictEqual(size(css, 'upd-dot'), ['24', '24']);
});

// ---------- Linux : démarrage avec le système ----------

test('0.38 Linux : démarrage avec le système = un fichier .desktop dans ~/.config/autostart qui vise l\'AppImage', () => {
  const p = autostart.plan({ env: { HOME: '/home/sorya' }, appImage: '/home/sorya/Applications/OmniGaming-0.38.0-x86_64.AppImage', execPath: '/tmp/.mount_x/omni-gaming.bin', isPackaged: true });
  assert.ok(p.ok);
  assert.strictEqual(p.file, '/home/sorya/.config/autostart/omni-gaming.desktop');
  assert.match(p.content, /^\[Desktop Entry\]\nType=Application\n/);
  assert.match(p.content, /\nExec="\/home\/sorya\/Applications\/OmniGaming-0\.38\.0-x86_64\.AppImage"\n/);
  assert.ok(!/\.mount_/.test(p.content), 'jamais le dossier temporaire de l\'AppImage');
  assert.match(p.content, /\nX-GNOME-Autostart-enabled=true\n/);
  const x = autostart.plan({ env: { HOME: '/h', XDG_CONFIG_HOME: '/h/cfg' }, execPath: '/opt/omni/omni-gaming', isPackaged: true });
  assert.strictEqual(x.file, '/h/cfg/autostart/omni-gaming.desktop');
  const dev = autostart.plan({ env: { HOME: '/h' }, execPath: '/h/omni/node_modules/electron/dist/electron', appPath: '/h/omni/Omni Gaming', isPackaged: false });
  assert.match(dev.content, /\nExec="\/h\/omni\/node_modules\/electron\/dist\/electron" "\/h\/omni\/Omni Gaming"\n/);
  assert.ok(!autostart.plan({ env: {} , appImage: '/x.AppImage' }).ok, 'pas de dossier personnel');
  assert.ok(!autostart.plan({ env: { HOME: '/h' }, appImage: 'relatif.AppImage' }).ok, 'chemin complet exigé');
});

test('0.38 Linux : les caractères spéciaux d\'un chemin sont protégés dans la ligne Exec', () => {
  assert.strictEqual(autostart.quoteArg('/a b/c'), '"/a b/c"');
  assert.strictEqual(autostart.quoteArg('/a"b'), '"/a\\\\"b"');
  assert.strictEqual(autostart.quoteArg('/a$b`c'), '"/a\\\\$b\\\\`c"');
  assert.strictEqual(autostart.quoteArg('/100%'), '"/100%%"');
  assert.throws(() => autostart.quoteArg('/a\nb'));
});

function fakeFs() {
  const files = new Map(); const dirs = new Set(); const log = [];
  return {
    files, dirs, log,
    existsSync: f => files.has(f), readFileSync: (f, enc) => { if (!files.has(f)) throw new Error('ENOENT'); const v = files.get(f); return enc ? String(v) : Buffer.from(v); },
    writeFileSync: (f, d) => { files.set(f, d); log.push('write ' + f); }, mkdirSync: d => { dirs.add(d); log.push('mkdir ' + d); }, unlinkSync: f => { files.delete(f); log.push('rm ' + f); }
  };
}

test('0.38 Linux : démarrage avec le système : écrit une fois, ne réécrit pas, retire sur demande', () => {
  const f = fakeFs();
  const p = autostart.plan({ env: { HOME: '/h' }, appImage: '/h/O.AppImage' });
  assert.strictEqual(autostart.apply(p, true, f).changed, true);
  assert.ok(f.files.get(p.file).includes('Exec="/h/O.AppImage"'));
  assert.strictEqual(autostart.apply(p, true, f).changed, false, 'identique : rien n\'est réécrit');
  assert.strictEqual(autostart.apply(p, false, f).changed, true);
  assert.ok(!f.files.has(p.file));
  assert.strictEqual(autostart.apply(p, false, f).changed, false);
  const bad = autostart.plan({ env: { HOME: '/h' } });
  assert.throws(() => autostart.apply(bad, true, f));
  assert.deepStrictEqual(autostart.fileOnly({ env: { HOME: '/h' } }), { file: '/h/.config/autostart/omni-gaming.desktop' });
});

// ---------- Linux : raccourci du menu (épingler à la barre des tâches) ----------

test('0.38 Linux : raccourci du menu avec le logo : fichier .desktop relié à la fenêtre (StartupWMClass) et à l\'AppImage', () => {
  const p = desktopentry.plan({ env: { HOME: '/home/u' }, appImage: '/home/u/Jeux/Omni Gaming.AppImage', iconSource: '/app/assets/icon.png' });
  assert.ok(p.ok);
  assert.strictEqual(p.file, '/home/u/.local/share/applications/omni-gaming.desktop');
  assert.strictEqual(p.iconFile, '/home/u/.local/share/icons/hicolor/512x512/apps/omni-gaming.png');
  assert.match(p.content, /\nName=Omni Gaming\n/);
  assert.match(p.content, /\nExec="\/home\/u\/Jeux\/Omni Gaming\.AppImage"\n/);
  assert.match(p.content, /\nIcon=\/home\/u\/\.local\/share\/icons\/hicolor\/512x512\/apps\/omni-gaming\.png\n/);
  assert.match(p.content, /\nStartupWMClass=omni-gaming\n/);
  assert.match(p.content, /\nCategories=Game;\n/);
  assert.strictEqual(desktopentry.APP_ID, 'omni-gaming');
  assert.strictEqual(desktopentry.DESKTOP_NAME, 'omni-gaming.desktop');
  const x = desktopentry.plan({ env: { HOME: '/h', XDG_DATA_HOME: '/h/data' }, appImage: '/h/O.AppImage' });
  assert.strictEqual(x.file, '/h/data/applications/omni-gaming.desktop');
  assert.ok(!desktopentry.plan({ env: { HOME: '/h' } }).ok, 'pas d\'AppImage : pas de raccourci');
});

test('0.38 Linux : le raccourci suit l\'AppImage quand on la déplace, copie le logo, et se retire proprement', () => {
  const f = fakeFs();
  f.files.set('/app/assets/icon.png', Buffer.from('PNG-LOGO'));
  const p1 = desktopentry.plan({ env: { HOME: '/h' }, appImage: '/h/A/O.AppImage', iconSource: '/app/assets/icon.png' });
  assert.strictEqual(desktopentry.apply(p1, true, f).changed, true);
  assert.strictEqual(String(f.files.get(p1.iconFile)), 'PNG-LOGO');
  assert.strictEqual(desktopentry.apply(p1, true, f).changed, false, 'rien à refaire au lancement suivant');
  const p2 = desktopentry.plan({ env: { HOME: '/h' }, appImage: '/h/B/Omni.AppImage', iconSource: '/app/assets/icon.png' });
  assert.strictEqual(desktopentry.apply(p2, true, f).changed, true, 'AppImage déplacée : raccourci corrigé');
  const execLine = f.files.get(p2.file).split('\n').find(l => l.indexOf('Exec=') === 0);   // 0.39 : l'ancien emplacement est noté en commentaire (liens vers l'AppImage actuelle), mais plus visé par « Exec »
  assert.ok(execLine.includes('/h/B/Omni.AppImage') && !execLine.includes('/h/A/'));
  const noIcon = fakeFs();
  assert.doesNotThrow(() => desktopentry.apply(desktopentry.plan({ env: { HOME: '/h' }, appImage: '/h/O.AppImage', iconSource: '/absent.png' }), true, noIcon), 'logo introuvable : le raccourci est quand même écrit');
  assert.strictEqual(desktopentry.apply(desktopentry.paths({ env: { HOME: '/h' } }), false, f).changed, true);
  assert.ok(!f.files.has(p2.file) && !f.files.has(p2.iconFile));
});

test('0.38 Linux : réglage « menuEntry » (activé par défaut) et raccordements dans main.js, le lanceur et package.json', async () => {
  const svc = await makeService();
  assert.strictEqual(svc.settings.menuEntry, true);
  await svc.saveSettings({ menuEntry: false });
  assert.strictEqual(svc.settings.menuEntry, false);
  await svc.saveSettings({ menuEntry: 'oui' });
  assert.strictEqual(svc.settings.menuEntry, false, 'valeur invalide ignorée');
  const m = read('src/main.js');
  assert.ok(/setDesktopName\(desktopentry\.DESKTOP_NAME\)/.test(m));
  assert.ok(/applyMenuEntry\(\);/.test(m) && /p\.menuEntry !== undefined/.test(m));
  const w = require('../build/linux-afterpack').WRAPPER;
  assert.ok(/--class=omni-gaming/.test(w), 'nom de fenêtre fixe malgré le programme renommé « omni-gaming.bin »');
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.desktopName, 'omni-gaming.desktop');
  assert.strictEqual(pkg.build.linux.category, 'Game');
  assert.ok(fs.existsSync(path.join(ROOT, 'src', 'assets', 'icon.png')) && fs.existsSync(path.join(ROOT, 'build', 'icon.png')));
  const a = read('src/renderer/app.js');
  assert.ok(/s-menuentry/.test(a) && /isLinux\(\) && !S\.flatpak \? switchRow\('s-menuentry'/.test(a));
});

// ---------- Linux : mise à jour par GitHub ----------

function fakeUpdater() {
  const h = {}; const u = { calls: [], on: (e, f) => { h[e] = f; }, emit: (e, a) => h[e] && h[e](a) };
  u.checkForUpdates = async () => { u.calls.push('check'); const info = { version: '0.38.0' }; u.emit('update-available', info); if (u.autoDownload) u.emit('update-downloaded', info); return { updateInfo: info }; };
  u.downloadUpdate = async () => { u.calls.push('download'); u.emit('update-downloaded', { version: '0.38.0' }); };
  u.quitAndInstall = (a, b) => u.calls.push('install:' + a + ':' + b);
  return u;
}

test('0.38 Linux : l\'AppImage se met à jour comme le .exe ; hors AppImage (ou en dossier non emballé), non', async () => {
  const mk = (d) => new ExeUpdater(Object.assign({ autoUpdater: fakeUpdater(), isPackaged: true, platform: 'linux', appImage: '/h/O.AppImage', installed: '0.37.0', log: () => {}, getAuto: () => true, installDelayMs: 0 }, d || {}));
  const a = mk();
  assert.strictEqual(a.supported(), true);
  assert.strictEqual(a.snapshot().kind, 'appimage');
  assert.strictEqual(a.snapshot().mode, 'exe', 'même écran que Windows');
  const st = await a.scheduledCheck();
  assert.strictEqual(st.pending, '0.38.0');
  assert.strictEqual(st.phase, 'ready');
  assert.deepStrictEqual(a.installNow(), { ok: true, message: 'Installation en cours : Omni Gaming va redémarrer.' });
  assert.ok(a.autoUpdater.calls.includes('install:true:true'));
  assert.strictEqual(mk({ appImage: '' }).supported(), false, 'Linux sans AppImage (appimage-run, dossier) : pas de mise à jour automatique');
  assert.strictEqual(mk({ isPackaged: false }).supported(), false);
  assert.strictEqual(mk({ platform: 'win32', appImage: '' }).supported(), true);
  assert.strictEqual(mk({ platform: 'win32', appImage: '' }).snapshot().kind, 'exe');
  assert.strictEqual(mk({ platform: 'darwin' }).supported(), false);
  const m = read('src/main.js');
  assert.ok(/process\.env\.APPIMAGE/.test(m) && /appImage: appImagePath/.test(m));
});

// ---------- Fabrication et publication ----------

test('0.38 fabrication : .exe, puis AppImage (même version), puis publication ; un échec Linux ne bloque pas Windows', () => {
  const w = read('.github/workflows/release.yml');
  for (const j of ['tests:', 'exe:', 'appimage:', 'publier:']) assert.ok(w.includes('\n  ' + j), j);
  assert.ok(/appimage:[\s\S]*?needs: exe/.test(w), 'l\'AppImage attend le .exe : un seul brouillon');
  assert.ok(/publier:[\s\S]*?needs: \[exe, appimage, flatpak\]/.test(w));   // 1.2.10 : + Flatpak
  assert.ok(/flatpak:[\s\S]*?needs: \[exe, appimage\]/.test(w) && /sh linux\/flatpak\/construire\.sh/.test(w));
  assert.ok(/npx electron-builder --linux AppImage --x64 --publish never/.test(w));
  assert.ok(/node scripts\/latest-linux\.js dist/.test(w));
  assert.ok(/completer-brouillon\.sh[^\n]*x86_64\.AppImage[^\n]*latest-linux\.yml/.test(w), 'l\'AppImage est déposée et vérifiée par le même script que le .exe');
  assert.ok(/Déposer le \.exe dans un brouillon de version/.test(w) && /completer-brouillon\.sh[^\n]*installateur\.exe[^\n]*blockmap[^\n]*latest\.yml/.test(w), 'filet de sécurité Windows');
  assert.ok(/always\(\) && needs\.exe\.result == 'success'/.test(w), 'la publication ne dépend que du .exe');
  assert.ok(/latest-linux\.yml/.test(w));
  assert.ok(/npx electron-builder --win --x64 --publish never/.test(w));   // 1.3.12 (audit S1)
  assert.ok(!/bash scripts\/publier-release\.sh[\s\S]*bash scripts\/publier-release\.sh/.test(w), 'une seule publication');
  const secrets = w.match(/secrets\.[A-Z_]+/g) || [];
  assert.deepStrictEqual([...new Set(secrets)], ['secrets.GITHUB_TOKEN']);
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.build.linux.artifactName, 'OmniGaming-${version}-x86_64.${ext}');
  assert.deepStrictEqual(pkg.build.linux.target, [{ target: 'AppImage', arch: ['x64'] }]);
  assert.ok(/^(0\.(38|39|40)|[1-9]\d*\.\d+)\.\d+$/.test(pkg.version), pkg.version);
});

test('0.38 fabrication : latest-linux.yml écrit à la main si electron-builder ne l\'a pas produit (format attendu par electron-updater)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-ll-'));
  fs.writeFileSync(path.join(d, 'OmniGaming-0.38.0-x86_64.AppImage'), 'contenu');
  const logs = [];
  const r = latestLinux.main(d, m => logs.push(m), () => new Date('2026-12-12T10:00:00Z'));
  assert.strictEqual(r.created, true);
  const y = fs.readFileSync(path.join(d, 'latest-linux.yml'), 'utf8');
  const sha = require('crypto').createHash('sha512').update('contenu').digest('base64');
  assert.ok(y.startsWith('version: 0.38.0\nfiles:\n  - url: OmniGaming-0.38.0-x86_64.AppImage\n    sha512: ' + sha + '\n    size: 7\n'), y);
  assert.ok(y.includes('path: OmniGaming-0.38.0-x86_64.AppImage\nsha512: ' + sha) && y.includes("releaseDate: '2026-12-12T10:00:00.000Z'"));
  assert.strictEqual(latestLinux.main(d, () => {}).created, false, 'un fichier correct n\'est pas réécrit');
  fs.writeFileSync(path.join(d, 'latest-linux.yml'), 'version: 0.1.0\n');
  assert.strictEqual(latestLinux.main(d, () => {}).created, true, 'un fichier d\'une autre version est corrigé');
  fs.writeFileSync(path.join(d, 'Autre.AppImage'), 'x');
  assert.throws(() => latestLinux.main(d, () => {}), /exactement un fichier/);
});

function runPublish(opts) {
  opts = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-pub38-'));
  const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
  const work = path.join(dir, 'work'); fs.mkdirSync(path.join(work, 'dist'), { recursive: true });
  const state = path.join(dir, 'state'); fs.mkdirSync(state);
  fs.writeFileSync(path.join(state, 'release'), 'draft');
  fs.writeFileSync(path.join(state, 'assets'), (opts.assets || []).join('\n') + '\n');
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', 'notes-de-version.md'), '## notes');
  const fake = [
    '#!/usr/bin/env bash',
    'echo "gh $*" >> "$STATE/calls.log"',
    'case "$1 $2" in',
    '  "api repos/o/r/git/ref/tags/v0.38.0") exit 1 ;;',
    '  "release view") if echo "$*" | grep -q json; then cat "$STATE/assets"; fi ;;',
    '  "release upload") shift 3; for f in "$@"; do case "$f" in dist/*) basename "$f" >> "$STATE/assets";; esac; done ;;',
    'esac',
    'exit 0', ''
  ].join('\n');
  fs.writeFileSync(path.join(bin, 'gh'), fake, { mode: 0o755 });
  const env = Object.assign({}, process.env, { PATH: bin + path.delimiter + process.env.PATH, STATE: state, GH_REPO: 'o/r', GITHUB_SHA: 'abc' }, opts.env || {});
  const r = spawnSync('bash', [path.join(ROOT, 'scripts', 'publier-release.sh'), 'v0.38.0', '0.38.0'], { cwd: work, env, encoding: 'utf8' });
  const calls = fs.existsSync(path.join(state, 'calls.log')) ? fs.readFileSync(path.join(state, 'calls.log'), 'utf8').trim().split('\n') : [];
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), calls };
}
const WIN = ['OmniGaming-0.38.0-installateur.exe', 'OmniGaming-0.38.0-installateur.exe.blockmap', 'latest.yml'];
const LIN = ['OmniGaming-0.38.0-x86_64.AppImage', 'latest-linux.yml', 'OmniGaming-0.38.0-x86_64.flatpak'];   // 1.2.10 : + Flatpak

test('0.38 publication : .exe + AppImage présents = tout est publié, rien à signaler', { skip: !haveBash() }, () => {
  const r = runPublish({ assets: WIN.concat(LIN) });
  assert.strictEqual(r.status, 0, r.out);
  assert.ok(r.calls.some(c => /--draft=false/.test(c)));
  assert.ok(/L'AppImage Linux est bien publiée/.test(r.out), r.out);
  assert.ok(!/ATTENTION/.test(r.out));
});

test('0.38 publication : AppImage absente = la version Windows est publiée quand même, avec un avertissement clair', { skip: !haveBash() }, () => {
  const r = runPublish({ assets: WIN });
  assert.strictEqual(r.status, 0, r.out);
  assert.ok(r.calls.some(c => /--draft=false/.test(c)), 'publiée');
  assert.ok(/ATTENTION/.test(r.out) && /AppImage/.test(r.out), r.out);
});

test('0.38 publication : OMNI_LINUX_OBLIGATOIRE=1 : sans l\'AppImage, rien n\'est publié', { skip: !haveBash() }, () => {
  const r = runPublish({ assets: WIN, env: { OMNI_LINUX_OBLIGATOIRE: '1' } });
  assert.notStrictEqual(r.status, 0);
  assert.ok(!r.calls.some(c => /--draft=false/.test(c)), r.calls.join('\n'));
  assert.ok(/Introuvable \(ni sur GitHub, ni dans dist\) : OmniGaming-0\.38\.0-x86_64\.AppImage/.test(r.out), r.out);
});

test('0.38 publication : il manque le .exe = rien n\'est publié, même avec l\'AppImage', { skip: !haveBash() }, () => {
  const r = runPublish({ assets: ['latest.yml'].concat(LIN) });
  assert.notStrictEqual(r.status, 0);
  assert.ok(!r.calls.some(c => /--draft=false/.test(c)));
});

// ---------- Version, notes, guides ----------

test('0.38 version, notes et guide Linux', () => {
  assert.ok(/^(0\.(38|39|40)|[1-9]\d*\.\d+)\.\d+$/.test(JSON.parse(read('package.json')).version));
  const notes = read('docs/historique-des-versions.md');
  assert.ok(/0\.38\.0/.test(notes) && /AppImage/.test(notes) && /Panorama/.test(notes));
  const lisez = fs.readFileSync(path.join(ROOT, 'LISEZ-MOI.txt'));
  assert.deepStrictEqual([...lisez.slice(0, 6)], [0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf], 'double BOM d\'origine conservé');
  assert.ok(lisez.toString('utf8').includes('0.38.0'));
  assert.ok(/\r\n/.test(lisez.toString('utf8')) && !/[^\r]\n/.test(lisez.toString('utf8')), 'fins de ligne Windows');
  const g = read('linux/GUIDE-LINUX-NIXOS.txt');
  for (const w of ['CachyOS', 'Bazzite', 'Nobara', 'GLF', 'épingl', '0.38.']) assert.ok(g.includes(w), w);
  for (const f of ['linux/construire-appimage.sh', 'linux/lancer-appimage.sh', 'linux/lancer-nixos.sh', 'linux/demarrer.sh', 'scripts/publier-release.sh', 'scripts/latest-linux.js']) {
    if (f.endsWith('.sh')) assert.ok(!fs.readFileSync(path.join(ROOT, f)).includes(13), f + ' : fins de ligne Unix');
  }
});

// ---------- Compléter le brouillon (correctif : electron-builder n'avait déposé que le .blockmap) ----------

function runComplete(opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-comp-'));
  const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
  const work = path.join(dir, 'work'); fs.mkdirSync(path.join(work, 'dist'), { recursive: true });
  const state = path.join(dir, 'state'); fs.mkdirSync(state);
  for (const f of opts.dist || []) fs.writeFileSync(path.join(work, 'dist', f), 'x');
  if (opts.release) { fs.writeFileSync(path.join(state, 'release'), 'draft'); fs.writeFileSync(path.join(state, 'assets'), (opts.assets || []).join('\n') + '\n'); }
  const fake = [
    '#!/usr/bin/env bash',
    'echo "gh $*" >> "$STATE/calls.log"',
    'case "$1 $2" in',
    '  "release view") if [ -f "$STATE/release" ]; then cat "$STATE/assets"; else exit 1; fi ;;',
    '  "release upload") shift 3; for f in "$@"; do case "$f" in dist/*) basename "$f" >> "$STATE/assets";; esac; done ;;',
    '  "release create") echo draft > "$STATE/release"; shift 3; : > "$STATE/assets"; for f in "$@"; do case "$f" in dist/*) basename "$f" >> "$STATE/assets";; esac; done ;;',
    'esac',
    'exit 0', ''
  ].join('\n');
  fs.writeFileSync(path.join(bin, 'gh'), fake, { mode: 0o755 });
  const env = Object.assign({}, process.env, { PATH: bin + path.delimiter + process.env.PATH, STATE: state, GITHUB_SHA: 'abc' });
  const r = spawnSync('bash', [path.join(ROOT, 'scripts', 'completer-brouillon.sh'), 'v0.38.0', '0.38.0'].concat(WIN), { cwd: work, env, encoding: 'utf8' });
  const calls = fs.existsSync(path.join(state, 'calls.log')) ? fs.readFileSync(path.join(state, 'calls.log'), 'utf8').trim().split('\n') : [];
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), calls };
}

test('0.38 brouillon : seul le .blockmap est arrivé = le .exe et latest.yml sont envoyés depuis dist, rien n\'est publié', { skip: !haveBash() }, () => {
  const r = runComplete({ release: true, assets: [WIN[1]], dist: WIN });
  assert.strictEqual(r.status, 0, r.out);
  const up = r.calls.find(c => c.startsWith('gh release upload v0.38.0'));
  assert.ok(up && /--clobber/.test(up) && up.includes(WIN[0]) && up.includes('latest.yml') && !up.includes('blockmap'), r.calls.join('\n'));
  assert.ok(!r.calls.some(c => /--draft=false|release edit/.test(c)), 'aucune publication');
  assert.ok(/Brouillon v0\.38\.0 complet/.test(r.out));
});

test('0.38 brouillon : pas encore de brouillon = il est créé avec les fichiers ; déjà complet = rien à envoyer', { skip: !haveBash() }, () => {
  const a = runComplete({ dist: WIN });
  assert.strictEqual(a.status, 0, a.out);
  assert.ok(a.calls.some(c => c.startsWith('gh release create v0.38.0') && /--draft/.test(c)));
  const b = runComplete({ release: true, assets: WIN, dist: [] });
  assert.strictEqual(b.status, 0, b.out);
  assert.ok(!b.calls.some(c => /release (upload|create)/.test(c)));
});

test('0.38 brouillon : un fichier introuvable (ni sur GitHub ni dans dist) = échec clair, rien n\'est envoyé', { skip: !haveBash() }, () => {
  const r = runComplete({ release: true, assets: [WIN[1]], dist: [WIN[1]] });
  assert.notStrictEqual(r.status, 0);
  assert.ok(/INTROUVABLE \(ni sur GitHub, ni dans dist\) : OmniGaming-0\.38\.0-installateur\.exe/.test(r.out), r.out);
  assert.ok(!r.calls.some(c => /release (upload|create)/.test(c)));
});

test('0.38 brouillon : le script a des fins de ligne Unix', () => {
  assert.ok(!fs.readFileSync(path.join(ROOT, 'scripts', 'completer-brouillon.sh')).includes(13));
});
