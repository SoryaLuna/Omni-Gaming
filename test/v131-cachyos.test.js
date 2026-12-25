'use strict';
// 1.3.1 : CachyOS est reconnu, la page « Launchers » indique le bouton qui installe tout d'un coup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createLauncherInstall } = require('../src/core/launcherinstall');

const listFor = osRelease => createLauncherInstall({ platform: 'linux', env: { PATH: '/usr/bin' }, home: '/home/x', release: '6.19.0', exists: async () => false, readFile: async () => osRelease, exec: async () => ({ code: 1, out: '' }) }).list();

test('1.3.1 CachyOS : reconnu par « os-release », pas les autres systèmes', async () => {
  const cachy = await listFor('NAME="CachyOS Linux"\nPRETTY_NAME="CachyOS"\nID=cachyos\n');
  assert.equal(cachy.cachy, true);
  assert.equal(cachy.system, 'CachyOS');
  for (const other of ['ID=arch\n', 'ID=glf-os\nID_LIKE=nixos\n', 'ID=bazzite\nID_LIKE="fedora"\n', 'ID_LIKE=cachyos\n', '']) assert.equal((await listFor(other)).cachy, false, other);
});

test('1.3.1 CachyOS : l\'astuce est affichée et traduite', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  assert.match(app, /if \(st\.cachy && missing\.length\)/);
  const en = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'lang-en.js'), 'utf8');
  assert.match(en, /Sur CachyOS, « Installer » suffit/);   // 1.3.2 : Omni installe lui-même les launchers
});
