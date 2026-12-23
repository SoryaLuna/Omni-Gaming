'use strict';
// 1.1.4 : mode bureau : icônes des raccourcis de jeux, filtres toujours affichés.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const icon = require('../src/core/shortcuticon');
const shortcut = require('../src/core/shortcut');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('1.1.4 : icône carrée, jaquette centrée et sans déformation', () => {
  assert.deepEqual(icon.fit(600, 900), { width: 171, height: 256 });
  assert.deepEqual(icon.fit(900, 600), { width: 256, height: 171 });
  const img = Buffer.alloc(2 * 4 * 4, 255);   // 2 × 4 pixels opaques
  const sq = icon.squareBitmap(img, 2, 4, 4);
  assert.equal(sq.length, 4 * 4 * 4);
  const alpha = [];
  for (let i = 3; i < sq.length; i += 4) alpha.push(sq[i] ? 1 : 0);
  assert.deepEqual(alpha, [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0]);
  assert.equal(icon.squareBitmap(img, 8, 1, 4), null, 'trop large : refusé');
});

test('1.1.4 : fichier .ico lisible et nom sûr', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const ico = icon.icoFromPng(png);
  assert.deepEqual([ico.readUInt16LE(2), ico.readUInt16LE(4), ico.readUInt8(6), ico.readUInt32LE(14), ico.readUInt32LE(18)], [1, 1, 0, png.length, 22]);
  assert.ok(ico.subarray(22).equals(png));
  assert.equal(icon.fileName('../a b', 'win32'), 'ab.ico');
  assert.equal(icon.fileName('', 'linux'), 'omni.png');
});

test('1.1.4 : raccourci Linux avec l\'image du jeu ; main.js écrit l\'icône', () => {
  assert.match(shortcut.linuxEntry('Hades', ['/opt/omni'], '/home/x/icones/g1.png'), /^Icon=\/home\/x\/icones\/g1\.png$/m);
  assert.match(shortcut.linuxEntry('Hades', ['/opt/omni'], 'x\nExec=rm'), /^Icon=omni-gaming$/m);
  const main = read('src/main.js');
  assert.match(main, /async function shortcutIcon\(g\)/);
  assert.match(main, /options\.icon = icon; options\.iconIndex = 0;/);
});

test('1.1.4 : plus de bouton « Filtres », les filtres restent affichés', () => {
  assert.ok(!read('src/renderer/app.js').includes('btn-lib-filters'));
  assert.ok(!read('src/renderer/studio.css').includes('.fopen'));
});

test('1.1.4 : liste des DLC entière et suivi en un clic dans Panorama', () => {
  const app = read('src/renderer/app.js');
  assert.ok(!app.includes('DLC_FIRST') && !app.includes('dlc-more'));
  assert.match(app, /window\.OmniExtras\.statusRow\(g\)/);
  assert.match(read('src/renderer/styles.css'), /html:not\(\.console\) \.dlc-list\{max-height:340px;overflow-y:auto/);
  assert.match(read('src/renderer/extras.js'), /statusButtons\(g, 'chip', 'md-st-'\)/);
});
