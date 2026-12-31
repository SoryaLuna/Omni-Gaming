'use strict';
// 2.1.1 : sous Linux, les avis d'Omni sont retirés quand on revient sur lui (la pastille de GNOME ne s'additionne plus).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createNotices } = require('../src/core/notices');

const fake = () => ({ shown: 0, closed: 0, on() {}, show() { this.shown++; }, close() { this.closed++; } });

test('Linux : les avis sont retirés au retour sur Omni, une seule fois', () => {
  const n = createNotices({ platform: 'linux', isFocused: () => false });
  const a = fake(), b = fake();
  n.show(a); n.show(b);
  assert.deepStrictEqual([a.shown, b.shown, a.closed, n.size()], [1, 1, 0, 2]);
  n.clear(); n.clear();
  assert.deepStrictEqual([a.closed, b.closed, n.size()], [1, 1, 0]);
});

test('Linux : Omni déjà devant, l\'avis se retire tout seul ; la liste reste courte', () => {
  const waiting = [];
  const n = createNotices({ platform: 'linux', isFocused: () => true, setTimeout: (fn) => { waiting.push(fn); } });
  const a = fake();
  n.show(a);
  assert.strictEqual(a.closed, 0);
  waiting.forEach(fn => fn());
  assert.deepStrictEqual([a.closed, n.size()], [1, 0]);
  const many = createNotices({ platform: 'linux', isFocused: () => false });
  for (let i = 0; i < 60; i++) many.show(fake());
  assert.strictEqual(many.size(), 40);
});

test('Windows : rien ne change', () => {
  const n = createNotices({ platform: 'win32', isFocused: () => true });
  const a = fake();
  n.show(a); n.clear();
  assert.deepStrictEqual([a.shown, a.closed, n.size()], [1, 0, 0]);
});

test('tous les avis d\'Omni passent par la même porte', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const created = main.match(/new Notification\(/g).length;
  const shown = main.match(/notices\.show\(/g).length - 1;   // moins la porte de la zone de notification
  assert.strictEqual(shown, created);
  assert.ok(main.includes("win.on('focus', () => notices.clear());"));
});
