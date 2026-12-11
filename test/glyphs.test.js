'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/shared/glyphs');

test('reconnaissance au numéro de fabricant, puis au nom', () => {
  assert.strictEqual(G.detect('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), 'xbox');
  assert.strictEqual(G.detect('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'), 'xbox');
  assert.strictEqual(G.detect('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'), 'playstation');
  assert.strictEqual(G.detect('Wireless Controller'), 'playstation');
  assert.strictEqual(G.detect('DualSense Wireless Controller'), 'playstation');
  assert.strictEqual(G.detect('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'), 'nintendo');
  assert.strictEqual(G.detect('Nintendo Switch Pro Controller'), 'nintendo');
  assert.strictEqual(G.detect('Joy-Con (L)'), 'nintendo');
  assert.strictEqual(G.detect({ id: 'Bidule', vendorId: '57E' }), 'nintendo', 'numéro de fabricant donné à part, sans zéro devant');
  assert.strictEqual(G.detect('Logitech Gamepad F310'), '', 'inconnue');
  assert.strictEqual(G.detect(''), '');
  assert.strictEqual(G.detect(null), '');
});

test('le fabricant l\'emporte sur le nom', () => {
  assert.strictEqual(G.detect('Xbox style (Vendor: 054c Product: 09cc)'), 'playstation');
});

test('famille affichée : choix manuel > manette reconnue > Xbox', () => {
  assert.strictEqual(G.resolve('auto', 'Wireless Controller'), 'playstation');
  assert.strictEqual(G.resolve('xbox', 'Wireless Controller'), 'xbox');
  assert.strictEqual(G.resolve('nintendo', ''), 'nintendo');
  assert.strictEqual(G.resolve('auto', 'Logitech Gamepad F310'), 'xbox');
  assert.strictEqual(G.resolve(undefined, ''), 'xbox');
  assert.strictEqual(G.resolve('nimporte', 'Pro Controller (Vendor: 057e)'), 'nintendo', 'valeur inconnue = automatique');
});

test('icônes : Xbox A B X Y, PlayStation ✕ ○ □ △, Nintendo à la place physique (le bas s\'appelle B)', () => {
  const four = f => ['ok', 'back', 'x', 'y'].map(k => G.label(f, k));
  assert.deepStrictEqual(four('xbox'), ['A', 'B', 'X', 'Y']);
  assert.deepStrictEqual(four('playstation'), ['✕', '○', '□', '△']);
  assert.deepStrictEqual(four('nintendo'), ['B', 'A', 'Y', 'X']);
  assert.strictEqual(G.label('playstation', 'lbrb'), 'L1·R1');
  assert.strictEqual(G.label('nintendo', 'lt'), 'ZL·ZR');
  assert.strictEqual(G.label('nintendo', 'menu'), '+');
  assert.strictEqual(G.label('xbox', 'inconnu'), 'inconnu');
});

test('réglage : cycle et texte', () => {
  assert.strictEqual(G.next('auto'), 'xbox');
  assert.strictEqual(G.next('nintendo'), 'auto');
  assert.strictEqual(G.next('???'), 'auto');
  assert.strictEqual(G.describe('auto', 'Wireless Controller'), 'Auto (PlayStation)');
  assert.strictEqual(G.describe('auto', ''), 'Auto');
  assert.strictEqual(G.describe('nintendo', ''), 'Nintendo');
});
