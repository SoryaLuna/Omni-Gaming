'use strict';
// 1.4.3 : le programme s'appelle « Omni », PC et Android portent le même numéro, sons du tirage par cartes, 8 boosters de test.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const pkg = JSON.parse(read('package.json'));

test('1.4.3 nom : « Omni » à l’écran ; 1.4.8 : aussi sur le programme et les fichiers, sans toucher aux données ni aux repères cachés', () => {
  assert.strictEqual(pkg.productName, 'Omni');
  assert.strictEqual(pkg.build.productName, 'Omni');
  assert.strictEqual(pkg.build.nsis.shortcutName, 'Omni');
  assert.strictEqual(pkg.build.win.executableName, 'Omni', '1.4.8 (demandé) : « Omni.exe »');
  assert.strictEqual(pkg.build.appId, 'fr.omnigaming.app');
  assert.match(pkg.build.nsis.artifactName, /^Omni-/);
  assert.match(pkg.build.linux.artifactName, /^Omni-/);
  assert.match(read('src/core/datadir.js'), /const NEW_NAME = 'Omni Gaming';/, 'les données restent où elles sont');
  assert.match(read('src/core/backup.js'), /const APP = 'Omni Gaming';/, 'les anciennes sauvegardes restent relues, et l’inverse');
});

test('1.4.3 nom : aucune ancienne appellation dans les pages affichées', () => {
  for (const f of ['src/renderer/index.html', 'src/renderer/app.js', 'src/renderer/console.js', 'src/shared/lang-en.js', 'android/web/app.js']) {
    const lines = read(f).split('\n').filter(l => /Omni Gaming/.test(l) && !/s'appelle maintenant|is now called/.test(l));
    assert.deepStrictEqual(lines, [], f);
  }
});

test('1.4.3 nom : une entrée Steam ajoutée sous l’ancien nom n’est pas doublée', () => {
  const vdf = require('../src/core/steamshortcut');
  const old = vdf.build(vdf.parse(vdf.addOmni(null, { exe: '/a/omni', dir: '/a' })));
  assert.strictEqual(vdf.addOmni(old, { exe: '/b/autre', dir: '/b' }), null);
  const renamed = Buffer.from(old.toString('latin1').replace('\x00Omni\x00', '\x00Omni Gaming\x00'), 'latin1');
  assert.ok(renamed.includes('Omni Gaming'));
  assert.strictEqual(vdf.addOmni(renamed, { exe: '/b/autre', dir: '/b' }), null);
  assert.ok(vdf.removeOmni(renamed, '/a/omni'), 'et elle se retire toujours');
});

test('1.4.3 nom : un raccourci de jeu créé sous l’ancien nom est toujours reconnu', () => {
  const self = require('../src/core/selfmanage');
  assert.ok(self.isOwnDesktopEntry('[Desktop Entry]\nComment=Omni Gaming\nExec=x --omni-jeu=1\n'));
  assert.ok(self.isOwnDesktopEntry('[Desktop Entry]\nComment=Omni\nExec=x --omni-jeu=1\n'));
});

test('1.4.3 numéro : PC et Android identiques (un 4e nombre = correction d’essai pour Android seul)', () => {
  const manifest = read('android/AndroidManifest.xml');
  const [, name, extra] = /android:versionName="(\d+\.\d+\.\d+)(?:\.(\d+))?"/.exec(manifest);
  assert.equal(name, pkg.version);
  const [a, b, c] = pkg.version.split('.').map(Number);
  assert.ok(manifest.includes('android:versionCode="' + (a * 10000 + b * 100 + c + Number(extra || 0)) + '"'));
});

test('1.4.3 roue : le tirage par cartes a ses propres sons, la roue garde les siens', () => {
  const js = read('src/renderer/roue/omni.js');
  assert.match(js, /function cardSound\(speed, t\)/);
  assert.match(js, /if \(S\.mode === 'cards'\) return cardSound\(speed, audio\.currentTime\);/);
});

test('1.4.3 boosters de test : 8 en réserve, une seule fois par version de test, jamais sur une version publique', async () => {
  const cardbox = require('../src/core/cardbox');
  assert.ok(cardbox.isTestVersion('1.4.3'));
  assert.ok(!cardbox.isTestVersion('2.0.0'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni143-'));
  const { JsonFile } = require('../src/core/store');
  const store = cardbox.createStore(new JsonFile(path.join(dir, 'collection-cartes.json'), cardbox.empty));
  assert.ok(!(await store.testBoosters('2.0.0', 500)), 'version publique : rien');
  assert.ok(await store.testBoosters('1.4.3', 1000));
  assert.strictEqual((await store.booster(1000)).stock, 8);
  assert.ok(!(await store.testBoosters('1.4.3', 2000)), 'une seule fois');
});
