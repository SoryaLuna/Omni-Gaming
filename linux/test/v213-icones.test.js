// SPDX-License-Identifier: GPL-3.0-or-later
// 2.1.3 (demandé) : une seule famille d'icônes (Phosphor, MIT) pour le bureau, la console, la roue et Android.
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const I = require('../src/shared/icons.js');

test('icônes : chaque dessin existe en trait et plein, des formes seulement, rien d\'actif', () => {
  for (const [name, ph] of Object.entries(I.NAMES)) {
    for (const set of [I.LINE, I.FULL]) {
      assert.ok(typeof set[ph] === 'string' && set[ph].length > 20, name);
      assert.ok(!/<script|<foreignObject|\son\w+\s*=|javascript:|href=|url\(/i.test(set[ph]), name + ' : rien d\'actif');
      assert.ok(/^(<(path|circle|rect|line)\b[^<>]*\/>)+$/.test(set[ph]), name);
    }
  }
  assert.strictEqual(I.inner('icône-inconnue'), '');
  assert.match(I.inner('home'), /^<g class="oi-line">.+<\/g><g class="oi-full">.+<\/g>$/);
  for (const n of I.ALWAYS_LINE) assert.strictEqual(I.inner(n), I.LINE[I.NAMES[n]], n + ' : toujours en trait');
  for (const n of I.ALWAYS_FULL) assert.strictEqual(I.inner(n), I.FULL[I.NAMES[n]], n + ' : toujours plein');
  assert.match(I.svg('home', 16), /^<svg class="oi" width="16" height="16" viewBox="0 0 256 256" fill="currentColor"/);
  assert.match(read('src/shared/LICENCE-Phosphor.txt'), /MIT License[\s\S]+Phosphor Icons/);
});

test('icônes : tous les noms utilisés par l\'interface existent dans la famille', () => {
  const used = new Set();
  for (const f of ['app.js', 'bureau.js', 'console.js', 'console-affichage.js', 'cartes.js', 'media.js', 'extras.js', 'premier.js', 'onboarding.js']) {
    let js;
    try { js = read('src/renderer/' + f); } catch { continue; }
    for (const m of js.matchAll(/(?<![\w.])icon\('([a-z0-9-]+)'/g)) used.add(m[1]);
  }
  const con = read('src/renderer/console.js');
  const at = con.indexOf('const TAB_ICON = {');
  for (const m of con.slice(at, con.indexOf('};', at)).matchAll(/\w+: '([a-z0-9-]+)'/g)) used.add(m[1]);
  const app = read('src/renderer/app.js');
  for (const m of app.matchAll(/\['(?:grid|tiles|tiles4)', '|'(split|rows|table)', '[^']+ :/g)) if (m[1]) used.add(m[1]);
  assert.ok(used.size > 20);
  assert.deepStrictEqual([...used].filter(n => !I.has(n)), []);
});

test('icônes : branchées partout, sans choix de style dans les Options', () => {
  const html = read('src/renderer/index.html');
  assert.ok(html.indexOf('../shared/icons.js') > 0 && html.indexOf('../shared/icons.js') < html.indexOf('src="app.js"'));
  assert.ok(!html.includes('iconpack.js'), 'l\'ancien jeu d\'icônes n\'est plus chargé');
  const app = read('src/renderer/app.js');
  assert.ok(!/s-iconstyle|ICON_STYLE_CHOICES|s-iconprev|OmniIconPack|const ICONS = \{/.test(app));
  const css = read('src/renderer/styles.css');
  assert.ok(css.includes('.oi-full{display:var(--oi-full,none)}') && css.includes('[aria-current="page"]'), 'plein quand le bouton est choisi');
  const roue = read('src/renderer/roue/roue.html');
  assert.ok(!/<symbol id="i-[\w-]+" viewBox="0 0 24 24"/.test(roue), 'la roue a les mêmes icônes');
  const ui = read('android/web/ui.js');
  assert.ok(ui.includes('window.OmniIcons') && !/const LINE = \{/.test(ui));
  assert.ok(read('android/web/index.html').indexOf('icons.js') < read('android/web/index.html').indexOf('src="ui.js"'));
  assert.match(read('android/construire-apk.sh'), /src\/shared\/icons\.js" "\$ICI\/\.\.\/src\/shared\/LICENCE-Phosphor\.txt" "\$T\/assets\/"/);
});
