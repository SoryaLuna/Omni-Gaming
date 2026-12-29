'use strict';
// 1.4.11 : audit (stabilité, vitesse, ménage) et retours sur le mode console. Rien de réel n'est touché : dossiers provisoires et faux programmes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-1411-'));
const { JsonFile, SplitJsonFile, patient, writeWhole } = require('../src/core/store');

test('enregistrer : un fichier tenu un instant par l\'antivirus ou OneDrive est réessayé, une autre erreur passe tout de suite', async () => {
  const held = code => Object.assign(new Error(code), { code });
  let n = 0;
  assert.equal(await patient(async () => { if (++n < 4) throw held(['EPERM', 'EBUSY', 'EACCES'][n - 1]); return 'ok'; }, [1, 1, 1, 1]), 'ok');
  assert.equal(n, 4);
  n = 0;
  await assert.rejects(patient(async () => { n++; throw held('ENOSPC'); }, [1, 1]), /ENOSPC/);
  assert.equal(n, 1, 'disque plein : inutile d\'insister');
  n = 0;
  await assert.rejects(patient(async () => { n++; throw held('EPERM'); }, [1, 1]), /EPERM/);
  assert.equal(n, 3);
});

test('enregistrer : cinquante demandes d\'affilée ne font que deux écritures, et la dernière valeur est gardée', async () => {
  const dir = tmp();
  for (const make of [f => new JsonFile(f, () => ({ n: 0 })), f => new SplitJsonFile(f, () => ({ n: 0 }), { keys: ['cle'], secretFile: path.join(dir, 'prive.json') })]) {
    const f = make(path.join(dir, 'a.json'));
    await f.load();
    let writes = 0;
    const real = f._writeNow.bind(f);
    f._writeNow = async x => { writes++; await new Promise(r => setTimeout(r, 5)); return real(x); };
    f.data.n = 1;
    f.save();
    await new Promise(r => setImmediate(r));
    for (let i = 2; i <= 50; i++) { f.data.n = i; f.save(); }
    await f.queue;
    assert.ok(writes <= 2, writes + ' écritures');
    assert.equal(JSON.parse(fs.readFileSync(f.file, 'utf8')).n, 50);
    f.data.n = 51;
    await f.save();
    assert.equal(JSON.parse(fs.readFileSync(f.file, 'utf8')).n, 51, 'et on peut encore enregistrer après');
  }
  await writeWhole(path.join(dir, 'b.json'), 'été');
  assert.equal(fs.readFileSync(path.join(dir, 'b.json'), 'utf8'), 'été');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('synchronisation par dossier : un fichier pas encore entièrement copié n\'est pas écrasé', async () => {
  const { methods, FILE } = require('../src/core/service-sync');
  const dir = tmp(), file = path.join(dir, FILE), written = [];
  const svc = Object.assign({}, methods, {
    settings: { syncDir: dir, syncHash: '', syncStamp: '' }, library: { games: [], userCats: [] }, log: () => {}, now: () => Date.now(),
    backupDeps: { readFile: f => fsp.readFile(f), writeFile: async f => { written.push(f); }, mkdir: d => fsp.mkdir(d, { recursive: true }) }
  });
  fs.writeFileSync(file, 'PK moitié de fichier');
  for (let i = 0; i < 4; i++) {
    const r = await svc.syncFolder();
    assert.equal(r.ok, false);
    assert.match(r.message, /pas encore complet/);
  }
  assert.equal(written.length, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), 'PK moitié de fichier');
  assert.equal(svc.syncUnread, 4, 'au passage suivant, il sera considéré comme abîmé et remplacé');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Steam sous Linux : « -silent » seulement quand il est fermé ; déjà ouvert, il reçoit le lien seul', async () => {
  const { openLink } = require('../src/core/linuxopen');
  const run = async running => {
    const calls = [];
    await openLink('steam://rungameid/620', {
      env: { APPIMAGE: '/x.AppImage', PATH: '/bin' }, exists: async p => /\/(systemd-run|steam)$/.test(p), running,
      exec: async (f, a) => { calls.push(a.slice(a.indexOf('--') + 2)); return { code: 0 }; }
    });
    return calls[0];
  };
  assert.deepEqual(await run(async () => true), ['steam://rungameid/620']);
  assert.deepEqual(await run(async () => false), ['-silent', 'steam://rungameid/620']);
  assert.deepEqual(await run(async () => { throw new Error('non'); }), ['-silent', 'steam://rungameid/620']);
});

test('programme principal : aucune page n\'a de permission par défaut, et l\'affichage arrêté se rouvre', () => {
  const main = read('src/main.js');
  assert.match(main, /const onSessionCreated = ses => \{ denyByDefault\(ses\);/);
  assert.match(main, /setPermissionRequestHandler\(\(_wc, _perm, cb\) => cb\(false\)\)/);
  assert.match(main, /on\('render-process-gone', \(_e, d\) => uiGone\(d && d\.reason\)\)/);
  assert.match(main, /if \(uiStops\.length < 3\) \{\s+START_MODE = uiMode === 'console' \? 'console' : 'bureau';/, 'même mode qu\'avant, et pas de boucle sans fin');
});

test('mode console : carte « Style » (Cinéma, Mosaïque), aide du bas au milieu qui ne dépasse pas, progression devant', () => {
  const js = read('src/renderer/console.js'), css = read('src/renderer/console2.css');
  assert.match(js, /CS\.STYLES\.map/);   // 2.0.2 : « Cinéma » et « Mosaïque »
  assert.deepEqual(require('../src/shared/consolestyle.js').STYLES.map(x => [x.id, x.label]), [['ps5', 'Cinéma'], ['xbox', 'Mosaïque']]);
  assert.ok(!js.includes('Couleurs de la console'));
  assert.match(js, /for \(const cls of \['serre', 'serre2'\]\)/);
  assert.match(css, /#c-hints\{left:20px;right:20px;margin:0 auto;/);
  assert.match(css, /html\.console \.busy-pop\{z-index:95\}/);
});

test('Android : l\'application ne se ferme plus quand le système arrête le moteur des pages', () => {
  const dir = 'android/java/io/github/soryaluna/omnigaming/';
  for (const f of ['MainActivity.java', 'lecture/ReaderActivity.java', 'lecture/CodeActivity.java']) assert.match(read(dir + f), /public boolean onRenderProcessGone\(WebView view, RenderProcessGoneDetail detail\)[\s\S]{0,160}return true;/, f);
  assert.match(read(dir + 'WebGone.java'), /now - before < 10000\) screen\.finish\(\);/);
  const build = read('android/construire-apk.sh');
  assert.match(build, /-d "\$T\/stubs"/);
  assert.match(build, /dalvik-exchange --dex --output="\$T\/classes\.dex" "\$T\/obj"/, 'les classes « stubs » ne vont pas dans l\'APK');
});

test('mise à jour automatique : composant « semver » corrigé, ici et dans la fabrication', () => {
  const lock = JSON.parse(read('build/fabrication/package-lock.json')).packages;
  assert.ok(!lock['node_modules/electron-updater/node_modules/semver'], 'plus d\'ancienne copie à côté');
  assert.equal(lock['node_modules/semver'].version, '7.8.6');
  assert.equal(JSON.parse(read('package.json')).overrides['electron-updater'].semver, '7.8.6');
});
