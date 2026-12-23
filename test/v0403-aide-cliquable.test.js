'use strict';
// 0.40.3 : la barre d'aide du bas du mode console se clique à la souris (même en mode manette).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const con = read('src/renderer/console.js');
const dock = read('src/renderer/dock.css');

test('aide du bas : chaque touche simple devient un vrai bouton qui fait ce que fait la touche', () => {
  assert.match(con, /const HINT_ACT = \{ r3: \['cursor'\], ok: \['ok'\], back: \['back'\], x: \['x'\], y: \['y'\], menu: \['menu'\], lt: \['lt', 'rt'\], lbrb: \['lb', 'rb'\] \};/);
  assert.match(con, /h\('button', \{\s*type: 'button', class: 'c-hint click'/);
  assert.match(con, /onclick: \(e\) => hintClick\(acts, e\)/);
  assert.match(con, /function hintClick\(acts, ev\)/);
  assert.match(con, /\n    act\(k\);\n  \}/, 'le clic passe par act(), comme une touche (son compris)');
});

test('aide du bas : les touches « maintenues » ou le stick (Saut par lettre, Défiler) ne sont pas cliquables', () => {
  const m = /const HINT_ACT = \{([^}]*)\}/.exec(con);
  assert.ok(!/\baz\b|\brs\b/.test(m[1]));
  assert.match(con, /if \(!acts\) \{ box\.appendChild\(h\('span', \{ class: 'c-hint'/);
});

test('aide du bas : le clic ne prend pas le focus (la sélection reste), la barre reste hors de la navigation manette / clavier', () => {
  assert.match(con, /onmousedown: \(e\) => e\.preventDefault\(\)/);
  assert.match(con, /tabindex: '-1'/);
  // la navigation manette ne regarde que #side, #main, une fenêtre ou le menu : jamais #c-hints
  const i = con.indexOf('function scopeEls');
  assert.match(con.slice(i, i + 400), /\[\$\('#side'\), \$\('#main'\)\]/);
});

test('aide du bas : deux touches = deux zones (moitié gauche précédent, moitié droite suivant)', () => {
  assert.match(con, /ev\.clientX < r\.left \+ r\.width \/ 2 \? acts\[0\] : acts\[1\]/);
  assert.match(con, /clique à gauche \(précédent\) ou à droite \(suivant\)/);
});

test('aide du bas : style (survol, appui, focus clavier) dans dock.css, console.css inchangé', () => {
  assert.match(dock, /html\.console #c-hints button\.c-hint:hover\{background:/);
  assert.match(dock, /cursor:pointer/);
  assert.ok(!/button\.c-hint/.test(read('src/renderer/console.css')));
});
