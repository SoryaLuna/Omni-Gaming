'use strict';
// 1.4.5 : écrans du bureau et du mode console des maquettes « 2.0 », page « Lecture », « Premier démarrage » (voir v145-premier.test.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const { stats } = require('../src/core/extras');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

test('1.4.5 statistiques : les six derniers mois, à cheval sur deux années en janvier', () => {
  const at = (y, m) => new Date(y, m, 10, 12).toISOString();
  const r = stats([], [{ title: 'A', at: at(2026, 7), minutes: 90 }, { title: 'A', at: at(2027, 0), minutes: 60 }, { title: 'A', at: at(2026, 6), minutes: 600 }], new Date(2027, 0, 20).getTime());
  assert.deepStrictEqual(r.lastMonths.map(m => m.year + '-' + m.month + ':' + m.hours),
    ['2026-7:1.5', '2026-8:0', '2026-9:0', '2026-10:0', '2026-11:0', '2027-0:1']);
});

test('1.4.5 mode console : le style choisi (PS5 ou Xbox) est gardé, rien d’autre n’est accepté', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v145-'));
  const s = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    emit: () => {}, log: () => {}, spawnDetached: async () => {}
  });
  await s.init();
  assert.strictEqual(s.settings.consoleStyle, '');
  await s.saveSettings({ consoleStyle: 'xbox' });
  assert.strictEqual(s.settings.consoleStyle, 'xbox');
  await s.saveSettings({ consoleStyle: '<autre>' });
  assert.strictEqual(s.settings.consoleStyle, 'xbox');
});

test('1.4.5 accueil : la carte « Lecture » et la deuxième rangée des jeux installés', () => {
  const bureau = read('src/renderer/bureau.js');
  assert.match(bureau, /id: 'acc-row2'/);
  assert.match(bureau, /h\('h2', null, 'Lecture'\)/);
});

test('1.4.5 Lecture : les mêmes fichiers de lecture sur PC et sur Android, et aucune donnée d’Omni vers l’espace en ligne', () => {
  assert.match(read('android/construire-apk.sh'), /src\/lecture\/assets\/position\.js/);
  const cloud = read('src/lecture/core/cloud.js') + read('src/lecture/core/syncer.js');
  assert.doesNotMatch(cloud, /require\('\.\.\/\.\.\/core/);   // la synchronisation de Lecture n'importe rien du reste d'Omni
  assert.match(cloud, /vault\.seal\(/);
});

test('1.4.5 numéro : Android 10405 ou plus', () => {
  const manifest = read('android/AndroidManifest.xml');
  assert.ok(Number(/android:versionCode="(\d+)"/.exec(manifest)[1]) >= 10405);
});
