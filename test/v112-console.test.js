'use strict';
// 1.1.2 : notes du mode console (menu du haut, surbrillance, « Forcer la fermeture », défilement, fond, curseur).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const TP = require('../src/shared/touchpad');
const PT = require('../src/shared/pointer');

// rapport simulé : longueur donnée, un doigt écrit à l'endroit voulu
function report(len, at, { down, id, x, y }) {
  const b = new Uint8Array(len);
  b[at] = (down ? 0 : 0x80) | id;
  b[at + 1] = x & 0xff; b[at + 2] = ((x >> 8) & 0x0f) | ((y & 0x0f) << 4); b[at + 3] = y >> 4;
  return new DataView(b.buffer);
}

test('1.1.2 pavé tactile : position lue au bon endroit (DualSense et DualShock 4, câble et Bluetooth)', () => {
  const p = { down: true, id: 5, x: 1500, y: 700 };
  for (const [pid, rid, len, at] of [[0x0ce6, 0x01, 63, 32], [0x0ce6, 0x31, 77, 33], [0x09cc, 0x01, 63, 34], [0x09cc, 0x11, 77, 36]]) {
    assert.deepEqual(TP.parse(pid, rid, report(len, at, p)), p, pid + '/' + rid);
  }
  assert.equal(TP.parse(0x0ce6, 0x01, new DataView(new ArrayBuffer(9))), null, 'petit rapport Bluetooth sans pavé');
  assert.equal(TP.parse(0x0001, 0x01, report(63, 32, p)), null);
  assert.equal(TP.supported(0x054c, 0x0ce6), true);
  assert.equal(TP.supported(0x045e, 0x0ce6), false, 'seulement Sony');
});

test('1.1.2 pavé tactile : poser le doigt ne fait pas sauter le curseur', () => {
  const t = TP.createTracker();
  assert.equal(t({ down: true, id: 1, x: 100, y: 100 }), null);
  assert.deepEqual(t({ down: true, id: 1, x: 130, y: 90 }), { dx: 30, dy: -10 });
  assert.equal(t({ down: false, id: 1, x: 130, y: 90 }), null);
  assert.equal(t({ down: true, id: 2, x: 900, y: 500 }), null, 'autre doigt : pas de saut');
});

test('1.1.2 curseur : zone morte du stick, plus vite à fond, reste dans la fenêtre', () => {
  assert.deepEqual(PT.velocity(0.1, 0.05, 1920), { x: 0, y: 0 });
  const half = PT.velocity(0.5, 0, 1920).x, full = PT.velocity(1, 0, 1920).x;
  assert.ok(half > 0 && full > half * 2.5 && full <= PT.SPEED);
});

test('1.1.2 mode console : cinq sections en haut, plus d\'Options dans le tour LB / RB', () => {
  const js = read('src/renderer/console.js');
  assert.ok(js.includes("const SECTIONS = ['installed', 'library', 'collections', 'cartes', 'media'];"));   // 1.4.5 (maquette validée)
  for (const bit of ["['collections', 'Collections', 'layers', 'view']", "['cartes', 'Cartes', 'cards', 'view']", "['media', 'Multimédia', 'tv', 'view']"]) assert.ok(js.includes(bit), bit);
  assert.ok(!js.includes("goSection('settings')") && !js.includes("SECTIONS.indexOf('settings')"));
});

test('1.1.2 mode console : accueil, curseur, autorisation de la manette', () => {
  const js = read('src/renderer/console.js');
  for (const bit of ["id: 'h-force'", 'c-home-force', "11: 'cursor'", "17: 'touch'", 'pointerStick(now, lx, ly)']) assert.ok(js.includes(bit), bit);
  const main = read('src/main.js');
  assert.ok(main.includes("d.deviceType === 'hid'") && main.includes('vendorId === 0x054c') && main.includes("startsWith('file://')"), 'seules les manettes Sony, seulement pour la page d\'Omni');
  const idx = read('src/renderer/index.html');
  assert.ok(idx.indexOf('shared/pointer.js') > 0 && idx.indexOf('shared/touchpad.js') < idx.indexOf('src="console.js"'));
});

test('1.1.2 mode console : surbrillance aux couleurs du thème, fond du jeu masqué hors accueil, défilement gardé', () => {
  for (const f of ['src/renderer/ps5.css', 'src/renderer/options.css', 'src/renderer/dock.css', 'src/renderer/pages.css']) {
    assert.ok(!read(f).includes('background:var(--text);color:var(--bg)'), f + ' : plus d\'inversion blanc / noir');
  }
  assert.ok(read('src/renderer/ps5.css').includes('html.console.ui-fx:not(.on-art) #c-bg .bg-layer'));
  assert.ok(read('src/renderer/app.js').includes('if (place) backToPlace(view, place);'));
});
