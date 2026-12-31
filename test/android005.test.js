'use strict';
// Omni Android 0.0.5 : listes à choisir d'Omni (plus de fenêtres grises), nouvel écran de la roue avec son tiroir, recherche en bas de la page Jeux.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const page = require('../android/roue-page.js');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('Android 0.0.5 ou plus : version', () => {
  const manifest = read('android/AndroidManifest.xml');
  assert.ok(Number(/android:versionCode="(\d+)"/.exec(manifest)[1]) >= 5);
  assert.match(manifest, /android:versionName="\d+\.\d+\.\d+(\.\d+)?"/);
});

test('Android 0.0.5 : plus aucune liste grise d\'Android', () => {
  for (const f of ['ui.js', 'app.js', 'media.js', 'cards.js', 'roue.js', 'index.html']) assert.ok(!/el\('select'|createElement\('select'\)|<select/.test(read('android/web/' + f)), f);
  assert.match(read('android/web/ui.js'), /function picker\(/);
  const mobile = read('android/web/roue-mobile.js');
  assert.match(mobile, /window\.omniPick/);
  assert.match(mobile, /select\s*\{[^}]*pointer-events:\s*none/, 'les listes de la roue ne s\'ouvrent plus toutes seules');
});

test('Android 0.0.5 roue : le nouvel écran est mis dans l\'APK, sans toucher à la roue du PC', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-roue5-'));
  page.build(dir);
  const html = fs.readFileSync(path.join(dir, 'renderer', 'roue', 'roue.html'), 'utf8');
  assert.match(html, /<script src="roue-mobile\.js"><\/script>\s*<script src="roue-tel\.js"><\/script>/);
  for (const f of page.OWN) assert.ok(fs.existsSync(path.join(dir, 'renderer', 'roue', f)), f);
  const tel = read('android/web/roue-tel.js');
  assert.ok(!tel.includes('\r'), 'LF');
  assert.match(tel, /omni-booster-only/, 'jamais sur l\'écran des boosters');
  assert.match(tel, /MOBQ/, 'même limite de taille que la roue du PC');
  assert.ok(!/console\./.test(tel));
  const wheel = read('src/renderer/roue/roue.html');
  assert.ok(!/om-tel|omniSheet|roue-tel/.test(wheel), 'la roue du PC ne change pas');
  // ce dont le nouvel écran a besoin dans la page de la roue : si la roue du PC change, ce test le dit
  const scripts = wheel + ['omni.js', 'bibliotheque.js'].map(f => read('src/renderer/roue/' + f)).join('\n');
  const needed = ['addNewWheel', 'announce', 'backClose', 'closeSheet', 'copyHistory', 'deleteWheel', 'gotoWheel', 'newNightScope', 'onSettingsChange', 'openCtl', 'openHelp', 'openTree', 'parseOptions', 'renderHistory', 'renderModeBar', 'resetWeights', 'resetWheel', 'rowLines', 'rowsChanged', 'setDrawMode', 'setSpinning', 'shareText', 'showTab', 'sortList', 'spin', 'spinLabel', 'splitLine', 'toast', 'toggleSoiree', 'undo', 'undoRemove', 'updateWheel'];
  for (const name of needed) assert.ok(new RegExp('function ' + name + '\\s*\\(|\\b' + name + ' = \\(').test(scripts), name + ' : la page de la roue a changé, revoir roue-tel.js');
});

test('Android 0.0.5 : le menu de l\'application laisse la place au tiroir, sur téléphone seulement', () => {
  assert.match(read('android/web/roue-tel.js'), /t: 'drawer'/);
  assert.match(read('android/web/roue.js'), /m\.t === 'drawer'/);
  assert.match(read('android/web/app.css'), /@media \(max-width: 719px\) \{ body\.roue-tiroir #nav \{ display: none; \} \}/);
});

test('Android 0.0.5 page Jeux : recherche et filtre en bas', () => {
  const app = read('android/web/app.js');
  assert.match(app, /findbar/);
  assert.match(app, /U\.picker\('Afficher'/);
  assert.match(read('android/web/app.css'), /\.findbar/);
});
