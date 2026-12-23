'use strict';
// 1.1.5 : « service.steamLogin is not a function » — une variable du service portait le nom d'une de ses méthodes et l'écrasait.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Service } = require('../src/core/service');

test('aucune propriété du service ne porte le nom d\'une de ses méthodes', () => {
  const names = new Set(Object.getOwnPropertyNames(Service.prototype).filter(n => n !== 'constructor' && typeof Object.getOwnPropertyDescriptor(Service.prototype, n).value === 'function'));
  assert.ok(names.has('steamLogin') && names.has('steamDlPasswordLogin'));
  const dir = path.join(__dirname, '..', 'src', 'core');
  const found = [];
  for (const f of fs.readdirSync(dir).filter(f => /^(service.*|shortcut)\.js$/.test(f))) {
    for (const x of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\bthis\.([A-Za-z_$][\w$]*)\s*(?:\|\||\?\?)?=(?![=>])/g)) if (names.has(x[1])) found.push(f + ' : this.' + x[1]);
  }
  assert.deepEqual(found, []);
});

test('aucun nom de compte n\'est affiché : l\'interface ne lit jamais « account »', () => {
  const dir = path.join(__dirname, '..', 'src', 'renderer');
  const found = [];
  for (const f of fs.readdirSync(dir, { recursive: true }).filter(f => String(f).endsWith('.js'))) {
    for (const x of fs.readFileSync(path.join(dir, String(f)), 'utf8').matchAll(/\b(?:st|res|r|s|status)\.(?:account|accountName)\b/g)) found.push(f + ' : ' + x[0]);
  }
  assert.deepEqual(found, []);
});
