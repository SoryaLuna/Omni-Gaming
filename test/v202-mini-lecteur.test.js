'use strict';
// 2.0.2 (demandé) : « Mes fichiers » : le lecteur se réduit en mini lecteur et continue de jouer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('2.0.2 : réduit, le lecteur rend le clavier et la manette à Omni ; il se rouvre depuis le menu de la console', () => {
  const player = read('src/renderer/player.js');
  assert.match(player, /function minimize\(\)/);
  assert.match(player, /if \(!st \|\| st\.mini\) return;\n\s+if \(k === 'back'/, 'réduit, la manette ne va plus au lecteur');
  assert.match(player, /isFull: \(\) => !!st && !st\.mini/);
  const consoleJs = read('src/renderer/console.js');
  assert.match(consoleJs, /OmniPlayer\.isFull\(\)\) \{ window\.OmniPlayer\.pad\(k\); return; \}/);
  assert.equal((consoleJs.match(/closeGuide\(true\); (?:window\.OmniPlayer|P)\.reopen\(\)/g) || []).length, 2, 'les deux menus (Cinéma et Mosaïque) rouvrent le lecteur');
  assert.match(player, /if \(st\) \{ expand\(\); return; \}/, 'réduit, « rouvrir » l\'agrandit');
  assert.match(read('src/renderer/app.js'), /!before\.length && S\.running\.length\) \{ if \(window\.OmniPlayer\) window\.OmniPlayer\.pause\(\);/, 'la musique s\'arrête quand un jeu démarre');
});
