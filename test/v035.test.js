'use strict';
// 0.35 : mise en ligne sur GitHub, installateur .exe et mise à jour automatique de l'application installée.
// Rien n'est testé sur le vrai GitHub ni sur un vrai Windows : le module electron-updater est remplacé par une fausse pièce qui émet les mêmes événements.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { ExeUpdater, shortError, compareVersions, cleanVersion } = require('../src/core/exeupdate');
const release = require('../scripts/preparer-release');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Fausse pièce « electron-updater » : checkForUpdates() émet ce qu'émettrait le vrai module, selon le scénario.
function fakeUpdater(opts) {
  const o = opts || {};
  const u = new EventEmitter();
  u.calls = [];
  u.checkForUpdates = async () => {
    u.calls.push('check');
    if (o.reject) throw o.reject;
    if (o.hang) return new Promise(() => {});
    const info = { version: o.latest || '0.35.0', releaseNotes: o.notes };
    if (o.latest && o.latest !== '0.35.0') {
      u.emit('update-available', info);
      if (u.autoDownload) { u.emit('download-progress', { percent: 42 }); u.emit('update-downloaded', info); }
    } else u.emit('update-not-available', info);
    return { updateInfo: info };
  };
  u.downloadUpdate = async () => { u.calls.push('download'); const info = { version: o.latest }; u.emit('update-downloaded', info); };
  u.quitAndInstall = (silent, run) => { u.calls.push('install:' + silent + ':' + run); };
  return u;
}
function make(extra) {
  const logs = [];
  const u = (extra && extra.autoUpdater) || fakeUpdater(extra);
  const up = new ExeUpdater(Object.assign({ autoUpdater: u, isPackaged: true, platform: 'win32', installed: '0.35.0', log: m => logs.push(m), getAuto: () => true }, (extra && extra.deps) || {}));
  return { up, u, logs };
}

// ---------------- le module de mise à jour ----------------

test('0.35 : la mise à jour par GitHub ne s\'active que dans l\'application installée sous Windows, avec le module présent', async () => {
  assert.strictEqual(make().up.supported(), true);
  assert.strictEqual(make({ deps: { isPackaged: false } }).up.supported(), false, 'lancée avec Demarrer.bat : l\'ancienne méthode reste');
  assert.strictEqual(make({ deps: { platform: 'linux' } }).up.supported(), false);
  assert.strictEqual(make({ deps: { autoUpdater: null } }).up.supported(), false, 'module absent : rien ne casse');
  const st = await make({ deps: { isPackaged: false } }).up.status();
  assert.strictEqual(st.supported, false);
  assert.strictEqual(st.mode, 'exe');
});

test('0.35 : une version plus récente est trouvée, téléchargée toute seule (réglage automatique) puis prête à s\'installer', async () => {
  const { up, u, logs } = make({ latest: '0.36.0', notes: '<p>Bonne <b>nouvelle</b></p>' });
  const st = await up.check();
  assert.strictEqual(st.checked, true);
  assert.strictEqual(st.available, '0.36.0');
  assert.strictEqual(st.pending, '0.36.0', 'téléchargée et vérifiée par le module');
  assert.strictEqual(st.notes, 'Bonne nouvelle', 'pas de balises dans les notes');
  assert.strictEqual(u.autoDownload, true);
  assert.strictEqual(u.autoInstallOnAppQuit, true, 'installée quand on ferme Omni Gaming');
  assert.strictEqual(u.allowDowngrade, false);
  assert.strictEqual(u.allowPrerelease, false);
  assert.ok(logs.some(l => /0\.36\.0 trouvée sur GitHub/.test(l)), logs.join('|'));
  assert.ok(logs.some(l => /téléchargée et vérifiée/.test(l)));
});

test('0.35 : réglage automatique coupé : la version est annoncée mais pas téléchargée avant un clic', async () => {
  const { up, u } = make({ latest: '0.36.0', deps: { getAuto: () => false } });
  const st = await up.check();
  assert.strictEqual(u.autoDownload, false);
  assert.strictEqual(st.available, '0.36.0');
  assert.strictEqual(st.pending, null);
  assert.strictEqual(await up.autoCheck(), null, 'la vérification discrète est coupée');
  const r = await up.run();
  assert.ok(r.ok && /téléchargé/.test(r.message), r.message);
  assert.strictEqual((await up.status()).pending, '0.36.0');
  assert.ok(u.calls.includes('download'));
});

test('0.35 : à jour, ou version plus ancienne annoncée : rien à faire, jamais de retour en arrière', async () => {
  const a = make({ latest: '0.35.0' });
  let st = await a.up.check();
  assert.strictEqual(st.available, null);
  const r = await a.up.run();
  assert.ok(/à jour \(version 0\.35\.0\)/.test(r.message), r.message);
  const b = make({ latest: '0.30.0' });
  st = await b.up.check();
  assert.strictEqual(st.available, null);
  assert.strictEqual(b.up.installNow().ok, false);
});

test('0.35 : « Redémarrer et installer » n\'agit que si une version est déjà téléchargée, et une seule fois demandée au module', async () => {
  const none = make({ latest: '0.35.0' });
  await none.up.check();
  const r0 = none.up.installNow();
  assert.strictEqual(r0.ok, false);
  assert.ok(!none.u.calls.some(c => c.startsWith('install')));
  const ready = make({ latest: '0.36.0' });
  await ready.up.check();
  const r1 = ready.up.installNow();
  assert.strictEqual(r1.ok, true);
  assert.deepStrictEqual(ready.u.calls.filter(c => c.startsWith('install')), ['install:true:true'], 'silencieux, puis Omni Gaming se relance');
  assert.ok(ready.logs.some(l => /installation de la version 0\.36\.0/.test(l)));
});

test('0.35 : pas d\'Internet, ou GitHub qui refuse : message court en français, sans adresse ni jeton, et le programme continue', async () => {
  const net = make({ reject: new Error('net::ERR_INTERNET_DISCONNECTED https://api.github.com/repos/x/y/releases?token=ghp_secret') });
  const st = await net.up.check();
  assert.strictEqual(st.lastError, 'vérification impossible (pas de connexion à Internet)');
  assert.strictEqual(st.available, null);
  const r = await net.up.run();
  assert.strictEqual(r.ok, false);
  assert.ok(!/ghp_|https?:/.test(net.logs.join('\n') + st.lastError));
  assert.strictEqual(shortError(new Error('HTTP 403 rate limit exceeded')), 'GitHub limite temporairement les demandes (réessaie plus tard)');
  assert.strictEqual(shortError(new Error('Cannot find latest.yml in the latest release artifacts (https://github.com/o/r/releases/download/v1/latest.yml): HTTP 404')), 'aucune version publiée pour le moment');
  assert.strictEqual(shortError(new Error("ENOENT: no such file or directory, open 'C:\\x\\resources\\app-update.yml'")), 'cette copie a été fabriquée sans adresse de mise à jour');
  assert.ok(shortError(new Error('a'.repeat(500))).length <= 160);
  assert.strictEqual(shortError(null), 'erreur');
});

test('0.35 : une erreur signalée par le module (événement « error ») est gardée et journalisée', async () => {
  const { up, u, logs } = make({ latest: '0.35.0' });
  await up.check();
  u.emit('error', new Error('ECONNRESET'));
  const st = await up.status();
  assert.match(st.lastError, /pas de connexion à Internet/);
  assert.ok(logs.some(l => /vérification impossible/.test(l)));
});

test('0.35 : une vérification qui ne répond pas est abandonnée au bout du délai (le bouton ne reste pas bloqué)', async () => {
  const { up } = make({ hang: true, deps: { timeoutMs: 40 } });
  const st = await up.check();
  assert.match(st.lastError, /délai dépassé/);
  assert.strictEqual(st.busy, false);
  const again = await up.check();
  assert.match(again.lastError, /délai dépassé/, 'on peut réessayer');
});

test('0.35 : les événements du module ne sont branchés qu\'une fois, même après plusieurs vérifications', async () => {
  const { up, u } = make({ latest: '0.35.0' });
  await up.check(); await up.check(); await up.check();
  assert.strictEqual(u.listenerCount('update-available'), 1);
  assert.strictEqual(u.listenerCount('error'), 1);
});

test('0.35 : numéros de version : comparaison par nombres, « v » ignoré, texte douteux ignoré', () => {
  assert.strictEqual(compareVersions('0.10.0', '0.9.0'), 1);
  assert.strictEqual(compareVersions('v0.35.0', '0.35.0'), 0);
  assert.strictEqual(compareVersions('0.35.0', '1.0.0'), -1);
  assert.strictEqual(cleanVersion('v0.35.0'), '0.35.0');
  assert.strictEqual(cleanVersion('0.35.0-beta.1'), '');
  assert.strictEqual(cleanVersion('<script>'), '');
});

// ---------------- l'écran Options et la liaison avec le programme principal ----------------

test('0.35 : le bouton « Redémarrer et installer » est relié (écran, canal, programme principal)', () => {
  const preload = read('src/preload.js');
  const main = read('src/main.js');
  const app = read('src/renderer/app.js');
  assert.ok(/'appInstallNow'/.test(preload));
  assert.ok(/on\('appInstallNow'/.test(main));
  assert.ok(/id: 'btn-app-install'/.test(app) && /call\('appInstallNow'\)/.test(app));
  assert.ok(/function appUpd\(\)/.test(main) && /exeUpdater\.supported\(\) \? exeUpdater : appUpdater/.test(main));
  assert.ok(!/await appUpdater\.(run|status|autoCheck)\(\)/.test(main), 'tout passe par appUpd()');
});

test('0.35 : le module electron-updater n\'est chargé que dans l\'application installée, dans un try, jamais au démarrage de la version « dossier »', () => {
  const main = read('src/main.js');
  assert.ok(/if \(app\.isPackaged && process\.platform === 'win32'\) \{\s*try \{ autoUpdaterModule = require\('electron-updater'\)\.autoUpdater; \}/.test(main));
  for (const f of ['src/main.js', 'src/core/exeupdate.js', 'src/core/service.js']) {
    assert.ok(!/^(const|let|var) .*require\('electron-updater'\)/m.test(read(f)), f + ' : chargement au démarrage interdit');
  }
});

test('0.35 : le mode console n\'a pas bougé', () => {
  const crypto = require('crypto');
  const sha = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
  assert.strictEqual(sha('src/renderer/console.js'), '04972c9a91a415d6502cd514e404a29e5e612428');
  assert.strictEqual(sha('src/renderer/console.css'), '88732c7d8e777bc0b1194d5c000a18b994390a44');
});

// ---------------- l'outil de publication ----------------

test('0.35 : le numéro de version doit avoir la forme 1.2.3', () => {
  assert.strictEqual(release.checkVersion('0.35.0'), '0.35.0');
  assert.strictEqual(release.checkVersion(' 1.2.3 '), '1.2.3');
  for (const bad of ['', '1.2', 'v1.2.3', '1.2.3-beta', '1.2.3.4', null, 'a.b.c']) assert.throws(() => release.checkVersion(bad), /forme 1\.2\.3/);
});

test('0.35 : le dépôt GitHub est lu dans « proprietaire/depot » et rien d\'autre n\'est accepté', () => {
  assert.deepStrictEqual(release.parseSlug('marie-exemple/omni-gaming'), { owner: 'marie-exemple', repo: 'omni-gaming' });
  assert.deepStrictEqual(release.parseSlug('a/b.c_d'), { owner: 'a', repo: 'b.c_d' });
  for (const bad of ['', 'sans-barre', 'a/b/c', '/b', 'a/', 'a b/c', '-a/b', 'a/b c', '../x', null]) assert.throws(() => release.parseSlug(bad), /dépôt GitHub/, String(bad));
});

test('0.35 : « withPublish » ajoute seulement l\'adresse de publication (GitHub, version publiée d\'emblée) sans rien changer d\'autre', () => {
  const pkg = JSON.parse(read('package.json'));
  const before = JSON.stringify(pkg);
  const out = release.withPublish(pkg, 'marie-exemple/omni-gaming');
  assert.strictEqual(JSON.stringify(pkg), before, 'l\'original n\'est pas modifié');
  assert.deepStrictEqual(out.build.publish, [{ provider: 'github', owner: 'marie-exemple', repo: 'omni-gaming', releaseType: 'release' }]);
  const o2 = JSON.parse(JSON.stringify(out)); delete o2.build.publish;
  assert.deepStrictEqual(o2, pkg);
});

test('0.35 : l\'outil de publication écrit package.json et le fichier de sortie de GitHub', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-rel-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '1.4.2', build: { appId: 'a.b' } }));
    const out = path.join(dir, 'sortie.txt');
    const logs = [];
    const r = release.main({ GITHUB_REPOSITORY: 'moi/mon-depot', GITHUB_OUTPUT: out }, dir, m => logs.push(m));
    assert.deepStrictEqual(r, { version: '1.4.2', tag: 'v1.4.2' });
    assert.strictEqual(fs.readFileSync(out, 'utf8'), 'version=1.4.2\ntag=v1.4.2\n');
    const pk = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.strictEqual(pk.build.publish[0].owner, 'moi');
    assert.strictEqual(pk.build.publish[0].repo, 'mon-depot');
    assert.strictEqual(pk.build.appId, 'a.b');
    assert.ok(/1\.4\.2/.test(logs[0]));
    assert.throws(() => release.main({}, dir, () => {}), /dépôt GitHub/);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', version: 'abc' }));
    assert.throws(() => release.main({ GITHUB_REPOSITORY: 'moi/mon-depot' }, dir, () => {}), /forme 1\.2\.3/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------- les fichiers du projet ----------------

test('0.35 : package.json : licence libre, module de mise à jour, installateur seul, aucune adresse GitHub personnelle écrite en dur', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.license, 'GPL-3.0-or-later');
  assert.ok(/^\^6\./.test(pkg.dependencies['electron-updater']), 'electron-updater est une dépendance du programme (pas seulement de développement)');
  assert.ok(!pkg.devDependencies['electron-updater']);
  assert.deepStrictEqual(pkg.build.win.target.map(t => t.target), ['nsis'], 'seul l\'installateur peut se mettre à jour');
  assert.strictEqual(pkg.build.nsis.deleteAppDataOnUninstall, false);
  assert.strictEqual(pkg.build.nsis.oneClick, false);
  assert.strictEqual(pkg.build.publish, undefined, 'l\'adresse est ajoutée par GitHub au moment de la fabrication');
  assert.strictEqual(pkg.repository, undefined);
  assert.ok(/^\d+\.\d+\.\d+$/.test(pkg.version));
  assert.ok(!pkg.devDependencies['electron-builder'], 'installé à la demande (Creer-exe.bat et GitHub), pour ne pas alourdir Demarrer.bat');
});

test('0.35 : LICENSE est bien le texte de la GPL version 3', () => {
  const t = read('LICENSE');
  assert.ok(/GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/.test(t));
  assert.ok(t.length > 30000);
});

test('0.35 : .gitignore écarte ce qui ne doit pas partir sur GitHub', () => {
  const g = read('.gitignore').split(/\r?\n/);
  for (const x of ['node_modules/', 'dist/', 'maj-omni/']) assert.ok(g.includes(x), x);
});

test('0.35 : la fabrication automatique : tests d\'abord, version déjà publiée = rien, jeton fourni par GitHub, aucun secret écrit', () => {
  const w = read('.github/workflows/release.yml');
  assert.ok(/runs-on: windows-latest/.test(w) && /runs-on: ubuntu-latest/.test(w));
  assert.ok(/needs: tests/.test(w));
  assert.ok(/node --test test\/\*\.test\.js/.test(w));
  assert.ok(/permissions:\s+contents: write/.test(w));
  assert.ok(/branches: \[main, master\]/.test(w));
  assert.ok(/node scripts\/preparer-release\.js/.test(w));
  assert.ok(/npx electron-builder --win --x64 --publish always/.test(w));
  assert.ok(/gh release view/.test(w) && /latest\.yml/.test(w), 'une version déjà publiée n\'est pas refabriquée');
  assert.ok(/GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/.test(w));
  assert.ok(!/ghp_|github_pat_/.test(w));
  assert.ok(/notes-de-version\.md/.test(w));
  assert.ok(fs.existsSync(path.join(ROOT, 'notes-de-version.md')));
  const secrets = w.match(/secrets\.[A-Z_]+/g) || [];
  assert.deepStrictEqual([...new Set(secrets)], ['secrets.GITHUB_TOKEN']);
});

test('0.35 : l\'étape « tests » de GitHub n\'a besoin d\'aucun composant à installer', () => {
  // La fabrication lance « node --test » sur un PC vierge, sans « npm install » : aucun test ne doit exiger electron ou un autre module.
  for (const f of fs.readdirSync(path.join(ROOT, 'test'))) {
    if (!f.endsWith('.test.js')) continue;
    const src = fs.readFileSync(path.join(ROOT, 'test', f), 'utf8');
    for (const m of src.matchAll(/require\('([^'./][^']*)'\)/g)) {
      const name = m[1];
      if (name.startsWith('node:') || require('module').builtinModules.includes(name.replace(/^node:/, '').split('/')[0])) continue;
      assert.fail(f + ' demande le module « ' + name + ' », absent d\'un PC vierge');
    }
  }
});

test('0.35 : Creer-exe.bat reste en ASCII avec des fins de ligne Windows, et ne cite plus le .exe « portable »', () => {
  const b = fs.readFileSync(path.join(ROOT, 'Creer-exe.bat'));
  assert.ok([...b].every(c => c < 128), 'ASCII seulement');
  assert.strictEqual(b.toString('latin1').split('\n').length - 1, b.toString('latin1').split('\r\n').length - 1, 'CRLF partout');
  assert.ok(!/-portable|portable\.exe/i.test(b.toString('latin1')));
});

test('0.35 : le README et les notes de version existent, en français, sans aucun nom ni identifiant personnel', () => {
  for (const f of ['README.md', 'notes-de-version.md']) {
    const t = read(f);
    assert.ok(t.length > (f === 'README.md' ? 500 : 150), f);
    assert.ok(!/(ghp_|github_pat_|password|mot de passe : )/i.test(t.replace(/mots de passe/gi, '')), f);
  }
  assert.ok(/GPL/.test(read('README.md')));
  assert.ok(/Releases/.test(read('README.md')));
});

test('0.35 : LISEZ-MOI (BOM + fins de ligne Windows) décrit la 0.35.0 avant la 0.34.0, et dit ce qui n\'a pas pu être essayé', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'LISEZ-MOI.txt'));
  assert.deepStrictEqual(Array.from(raw.slice(0, 3)), [0xef, 0xbb, 0xbf], 'BOM');
  const txt = raw.toString('utf8');
  assert.ok(!/[^\r]\n/.test(txt), 'fins de ligne Windows partout');
  assert.ok(/OMNI GAMING – version 0\.\d+\.\d+/.test(txt));
  assert.ok(txt.indexOf('NOUVEAUTÉS DE LA 0.35.0') > 0 && txt.indexOf('NOUVEAUTÉS DE LA 0.35.0') < txt.indexOf('NOUVEAUTÉS DE LA 0.34.0'));
  assert.ok(/CE QUI N'A PAS PU ÊTRE ESSAYÉ \(0\.35\.0\)/.test(txt));
  const v = JSON.parse(read('package.json')).version.split('.').map(Number);
  assert.ok(v[0] === 0 && v[1] >= 35, 'version ' + v.join('.'));
});

test('0.35 : une notification « mise à jour prête » n\'est envoyée qu\'une fois par version, et son échec ne gêne rien', async () => {
  const got = [];
  const a = make({ latest: '0.36.0', deps: { onReady: v => got.push(v) } });
  await a.up.check();
  a.u.emit('update-downloaded', { version: '0.36.0' });
  await a.up.check();
  assert.deepStrictEqual(got, ['0.36.0']);
  a.u.emit('update-downloaded', { version: '0.37.0' });
  assert.deepStrictEqual(got, ['0.36.0', '0.37.0']);
  const b = make({ latest: '0.36.0', deps: { onReady: () => { throw new Error('pas de notifications'); } } });
  const st = await b.up.check();
  assert.strictEqual(st.pending, '0.36.0');
  const m = read('src/main.js');
  assert.ok(/onReady: v => \{\s*if \(Notification\.isSupported\(\)\)/.test(m));
});

test('0.35 : .gitattributes : aucune conversion de fins de ligne (les .bat et LISEZ-MOI.txt restent en fins de ligne Windows sur GitHub)', () => {
  const t = read('.gitattributes').split(/\r?\n/).filter(l => l && !l.startsWith('#'));
  assert.deepStrictEqual(t, ['* -text']);
});
