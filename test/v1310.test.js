'use strict';
// 1.3.10 : au bout d'une rangée coulissante, la manette la fait avancer. Le comportement a été essayé dans un vrai Chrome sur de fausses
// rangées (flèches fixes, flèches au survol, sans flèche) ; ici, seuls les ordres échangés avec Omni sont vérifiés.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const pilot = require('../src/core/mediapilot');
const mediaPad = require('../src/core/mediapad');

const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('souris posée sans clic (flèches qui n\'apparaissent qu\'au survol) : positions vérifiées, comprise par les deux pilotes', () => {
  assert.deepStrictEqual(pilot.checkCommand(JSON.stringify({ t: 'hover', x: 900, y: 300, autre: 1 })), { t: 'hover', x: 900, y: 300 });
  assert.strictEqual(pilot.checkCommand(JSON.stringify({ t: 'hover', x: 'a', y: 1 })), null);
  assert.strictEqual(pilot.checkCommand(JSON.stringify({ t: 'hover', x: -5, y: 3 })).x, 0);
  assert.ok(src('core/mediapilot.js').includes("c.t === 'hover'") && src('core/mediabidi.js').includes("c.t === 'hover'"));
});

test('journal : « page » quand une rangée a tourné', () => {
  const ok = pilot.checkCommand(JSON.stringify({ t: 'nav', d: 'right', how: 'page', a: 'a.card 10,20 190x110', b: 'a.card 60,20 190x110', y: 0, v: '1280x800' }));
  assert.ok(ok && ok.how === 'page');
});

test('page : la rangée coulissante est dans le script envoyé, et les appuis attendent la fin du glissement', () => {
  const code = mediaPad.source({ lang: 'fr' });
  for (const n of ['turnRow', 'turning(performance.now())', 'if (paging && !mouse && !kb']) assert.ok(code.includes(n), n);
  assert.doesNotThrow(() => new Function(code));
});
