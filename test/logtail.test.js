'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tail, redact } = require('../src/core/logtail');

test('journal : seules les dernières lignes sont gardées, sans lignes vides', () => {
  const text = Array.from({ length: 400 }, (_, i) => 'ligne ' + i).join('\r\n\r\n');
  const t = tail(text, { maxLines: 5 });
  assert.deepStrictEqual(t.split('\n'), ['ligne 395', 'ligne 396', 'ligne 397', 'ligne 398', 'ligne 399']);
  assert.strictEqual(tail('', {}), '');
  assert.strictEqual(tail(null), '');
});

test('journal : tout ce qui ressemble à un secret ou à une identité est masqué', () => {
  assert.ok(!/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH/.test(redact('jeton=abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ')));
  assert.strictEqual(redact('compte : jean.dupont@exemple.fr connecté'), 'compte : «e-mail» connecté');
  assert.strictEqual(redact('C:\\Users\\Jean\\AppData\\Roaming\\Omni Gaming'), 'C:\\Users\\«utilisateur»\\AppData\\Roaming\\Omni Gaming');
  assert.strictEqual(redact('/home/jean/jeux'), '/home/«utilisateur»/jeux');
  assert.strictEqual(redact('GET account.battle.net/api → HTTP 403'), 'GET account.battle.net/api → HTTP 403', 'une ligne normale ne change pas');
});

test('journal : la taille reste sous la limite de la copie, en coupant sur une ligne entière', () => {
  const text = Array.from({ length: 150 }, (_, i) => 'x'.repeat(200) + i).join('\n');
  const t = tail(text, { maxLines: 150, maxChars: 5000 });
  assert.ok(t.length <= 5000);
  assert.ok(t.split('\n').every(l => /^x{200}\d+$/.test(l) || /^«…»/.test(l)), 'pas de ligne coupée en deux');
});
