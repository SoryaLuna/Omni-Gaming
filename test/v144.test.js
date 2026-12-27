'use strict';
// 1.4.4 : nouveau menu du bureau et page « Accueil » (premier morceau de la 2.0).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

const app = read('src/renderer/app.js');

test('1.4.4 menu : les huit entrées des maquettes, dans l’ordre', () => {
  const at = app.indexOf(': [\n      [\'accueil\'');
  const list = app.slice(at, app.indexOf('];', at));
  assert.deepStrictEqual([...list.matchAll(/\['(\w+)', '([^']+)'/g)].map(m => m[2]),
    ['Accueil', 'Jeux', 'Collections', 'Cartes', 'Roue', 'Multimédia', 'Boutiques', 'Social']);
});

test('1.4.4 : la page et sa feuille de style sont branchées, et la feuille ne touche que le bureau', () => {
  const html = read('src/renderer/index.html');
  assert.match(html, /<link rel="stylesheet" href="bureau\.css">/);
  assert.match(html, /<script src="app\.js"><\/script>\s*<script src="bureau\.js"><\/script>/);
  const css = read('src/renderer/bureau.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '');
  for (const block of css.split('}')) {
    if (!block.includes('{')) continue;
    for (const sel of block.split('{')[0].split(',')) assert.match(sel.trim(), /^html(\.ui-studio)?(:not\(\.console\)|\.console \.side-tools)/, sel);
  }
});

test('1.4.4 : la page ouverte en premier est « Accueil », réglable sur « Jeux », et rien d’autre n’est accepté', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v144-'));
  const s = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    emit: () => {}, log: () => {}, spawnDetached: async () => {}
  });
  await s.init();
  assert.strictEqual(s.settings.startPage, 'accueil');
  await s.saveSettings({ startPage: 'library' });
  assert.strictEqual(s.settings.startPage, 'library');
  await s.saveSettings({ startPage: '<autre>' });
  assert.strictEqual(s.settings.startPage, 'library');
});

test('1.4.4 : le mode console garde sa page « Pour toi » ; le bureau n’y va plus', () => {
  assert.match(read('src/renderer/console.js'), /A\.showView\('foryou'\)/);
  assert.match(app, /if \(!S\.console && view === 'foryou'\) view = 'cartes';/);
  assert.match(read('src/renderer/extras.js'), /if \(A\(\)\.S\.console\) showView\('foryou'\); else window\.OmniBureau\.openNotifs\(\);/);
});
