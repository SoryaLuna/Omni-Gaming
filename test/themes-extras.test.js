'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { cleanThemeExtras, validTheme, THEMES, DEFAULT_SETTINGS } = require('../src/core/service');

test('thèmes supplémentaires : identifiants valides, nom limité, couleurs nettoyées', () => {
  const out = cleanThemeExtras([
    { id: 'x1', name: '  Mon   thème  ', bg: '#112233', surface: '#223344', accent: '#ff00aa', text: '#ffffff' },
    { id: 'x1', name: 'doublon' },
    { id: 'perso', name: 'interdit' },
    { id: 'x2', name: 'N'.repeat(100), bg: 'pas une couleur' },
    null, 'texte', { id: 'x3' }
  ]);
  assert.deepStrictEqual(out.map(x => x.id), ['x1', 'x2', 'x3']);
  assert.strictEqual(out[0].name, 'Mon thème');
  assert.strictEqual(out[1].name.length, 40);
  assert.match(out[1].bg, /^#[0-9A-F]{6}$/i, 'couleur invalide remplacée par la valeur par défaut');
  assert.match(out[2].name, /^Personnalisé \d+$/);
});

test('thèmes supplémentaires : pas de limite pratique (500) et liste vide si autre chose qu\'un tableau', () => {
  const many = Array.from({ length: 600 }, (_, i) => ({ id: 'x' + (i + 1) }));
  assert.strictEqual(cleanThemeExtras(many).length, 500);
  assert.deepStrictEqual(cleanThemeExtras('x'), []);
  assert.deepStrictEqual(cleanThemeExtras(undefined), []);
});

test('un thème est valide s\'il est de base ou s\'il existe dans la liste', () => {
  const extras = cleanThemeExtras([{ id: 'x4' }]);
  assert.ok(THEMES.every(t => validTheme(t, extras)));
  assert.ok(validTheme('x4', extras));
  assert.ok(!validTheme('x5', extras));
  assert.ok(!validTheme('n\'importe quoi', []));
  assert.deepStrictEqual(DEFAULT_SETTINGS.themeExtras, []);
});
