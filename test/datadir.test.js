'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pickUserDataDir } = require('../src/core/datadir');

const AD = path.join('/', 'roaming');
const has = (...dirs) => { const s = new Set(dirs.map(d => path.join(AD, d, 'donnees'))); return p => s.has(p); };

test('nouvelle installation : dossier « Omni Gaming »', () => {
  assert.strictEqual(pickUserDataDir(AD, has()), path.join(AD, 'Omni Gaming'));
  assert.strictEqual(pickUserDataDir(AD, null), path.join(AD, 'Omni Gaming'));
});

test('ancien dossier « Ma Ludotheque » avec des données : on le garde (rien ne disparaît au changement de nom)', () => {
  assert.strictEqual(pickUserDataDir(AD, has('Ma Ludotheque')), path.join(AD, 'Ma Ludotheque'));
  assert.strictEqual(pickUserDataDir(AD, has('ma-ludotheque')), path.join(AD, 'ma-ludotheque'));
});

test('un dossier « Omni Gaming » vide ne prend pas la place de l\'ancien, qui contient la bibliothèque', () => {
  const exists = p => p === path.join(AD, 'Omni Gaming') || p === path.join(AD, 'Ma Ludotheque', 'donnees');
  assert.strictEqual(pickUserDataDir(AD, exists), path.join(AD, 'Ma Ludotheque'));
});

test('« Omni Gaming » avec des données est prioritaire', () => {
  assert.strictEqual(pickUserDataDir(AD, has('Omni Gaming', 'Ma Ludotheque')), path.join(AD, 'Omni Gaming'));
});
