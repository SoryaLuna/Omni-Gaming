'use strict';
// 1.1.2 : thèmes du bureau et de la console séparés, synchronisation après une partie.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Service, DEFAULT_SETTINGS } = require('../src/core/service');
const lib = require('../src/core/library');
const { JsonFile } = require('../src/core/store');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

async function make(dir) {
  const s = new Service({ libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})), platform: 'win32', log: () => {}, emit: () => {} });
  await s.init();
  return s;
}

test('1.1.2 : le thème de la console se choisit à part, tous les thèmes sont permis, et le bureau ne bouge pas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-th112-'));
  const s = await make(dir);
  await s.saveSettings({ theme: 'sombre' });
  await s.saveSettings({ consoleTheme: 'clair' });
  assert.equal(s.getState().settings.consoleTheme, 'clair');
  assert.equal(s.getState().settings.theme, 'sombre');
  await s.saveSettings({ theme: 'noir' });
  assert.equal(s.getState().settings.consoleTheme, 'clair', 'changer le bureau ne change pas la console');
  assert.equal(DEFAULT_SETTINGS.autoSyncAfterGame, true);
  await s.saveSettings({ autoSyncAfterGame: false });
  assert.equal(s.getState().settings.autoSyncAfterGame, false);
});

test('1.1.2 : interface : la console part du thème du bureau une fois, les pastilles suivent le mode, synchronisation après une partie', () => {
  const app = read('src/renderer/app.js');
  for (const bit of ['function splitThemes()', 'splitThemes();', 'function redrawThemeDots()', 'function syncAfterGame(before, now)', 'syncAfterGame(before, S.running)', 's-syncgame']) assert.ok(app.includes(bit), bit);
  assert.ok(read('src/renderer/console.js').includes('A.redrawThemeDots()'));
});

test('1.1.2 pages cachées : un appel silencieux (micro ouvert) n\'est pas coupé ; micro fermé, la page se ferme', async () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'shop-view.js'), 'utf8');
  const pick = (name) => new RegExp('^const ' + name + " = '(.*)';$", 'm').exec(src)[1].replace(/\\'/g, '\'');
  // le script posé dans la page retient les micros ouverts, la question répond oui tant qu'un micro est en marche
  const track = { readyState: 'live' };
  const page = { navigator: { mediaDevices: { getUserMedia: () => Promise.resolve({ getAudioTracks: () => [track] }) } } };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(pick('MIC_WATCH_JS'), page);
  assert.strictEqual(vm.runInContext(pick('MIC_CHECK_JS'), page), false, 'aucun appel');
  await page.navigator.mediaDevices.getUserMedia({ audio: true });
  assert.strictEqual(vm.runInContext(pick('MIC_CHECK_JS'), page), true, 'appel en cours');
  track.readyState = 'ended';
  assert.strictEqual(vm.runInContext(pick('MIC_CHECK_JS'), page), false, 'raccroché');
  // Discord : la liste déjà tenue par le réglage « Micro » est utilisée
  page.__omni = { tracks: [{ readyState: 'live' }] };
  assert.strictEqual(vm.runInContext(pick('MIC_CHECK_JS'), page), true);
  assert.match(src, /if \(keepsAlive\(id\) && typeof wc\.executeJavaScript === 'function'\)/);
  assert.match(src, /if \(id === current \|\| views\.get\(id\) !== entry \|\| !entry\.hiddenAt\) continue;/);
});
