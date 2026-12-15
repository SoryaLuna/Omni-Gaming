'use strict';
// 0.40.1 : barre de défilement du Panorama au style d'Omni, orbite de la transition qui garde son axe, guide Linux remis à jour.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('0.40.1 barres de défilement : aucune règle « scrollbar-width » autre que « none » (elle désactive la barre d\'Omni et ramène la barre native)', () => {
  const dir = path.join(ROOT, 'src/renderer');
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.css'))) {
    const css = read('src/renderer/' + f).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/scrollbar-(width|color)\s*:\s*([^;}]+)/g)) {
      assert.strictEqual(m[1] === 'width' && m[2].trim() === 'none', true, f + ' : scrollbar-' + m[1] + ':' + m[2]);
    }
  }
});

test('0.40.1 barres de défilement : la barre d\'Omni (styles.css) est toujours définie et la liste du Panorama défile dans son propre cadre', () => {
  const base = read('src/renderer/styles.css');
  assert.match(base, /::-webkit-scrollbar-thumb\{background:var\(--dash\)/);
  assert.match(base, /::-webkit-scrollbar\{width:14px;height:14px;background:transparent\}/);
  const studio = read('src/renderer/studio.css');
  assert.match(studio, /\.md-list\.grid\{[^}]*overflow-y:auto[^}]*\}/);
});

test('0.40.1 transition : l\'orbite garde son inclinaison (plus de redressement de 70°)', () => {
  const src = read('src/shared/modetransition.js');
  assert.match(src, /orbitTilt: TILT,/);
  assert.ok(!/orbitTilt: TILT - 70/.test(src));
});
