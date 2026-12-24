'use strict';
// 1.2.11 : dans le Flatpak, pas d'interrupteur « Raccourci dans le menu » (il n'aurait aucun effet).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('1.2.11 : l\'interrupteur du raccourci est masqué dans le Flatpak, et seulement là', () => {
  assert.ok(read('src/main.js').includes('flatpak: !!FLAT, trayHost'), 'la page sait qu\'elle est dans le Flatpak');
  const app = read('src/renderer/app.js');
  assert.ok(app.includes('if (st.flatpak !== undefined) S.flatpak = !!st.flatpak;'));
  assert.ok(app.includes("isLinux() && !S.flatpak ? switchRow('s-menuentry'"));
});
