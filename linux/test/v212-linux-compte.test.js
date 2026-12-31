'use strict';
// 2.1.2 (demandé) : sous Linux, créer un compte depuis Omni. Le mot de passe ne passe que par l'entrée standard.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { loginOf, goodName } = require('../src/core/pcsetup/account-linux');
const { createLinuxSetup } = require('../src/core/pcsetup/linux');
const { defaultExec } = require('../src/core/exec');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'pcsetup', 'scripts', 'account.sh'), 'utf8');

test('nom de connexion tiré du nom affiché ; noms refusés', () => {
  assert.equal(loginOf('Élodie Durand'), 'elodiedurand');
  assert.equal(loginOf('2 Joueurs'), 'joueurs');
  assert.equal(loginOf('***'), '');
  assert.equal(goodName('Maman'), true);
  for (const bad of ['', '***', 'a:b', 'a,b', 'a\nb', 'x'.repeat(33)]) assert.equal(goodName(bad), false, JSON.stringify(bad));
});

test('createAccount : le mot de passe n\'est jamais dans les arguments, ni dans le journal', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-compte-'));
  const calls = [], lines = [];
  let code = 0;
  const setup = createLinuxSetup({
    userData, home: '/home/moi', env: { PATH: '/usr/bin' }, log: l => lines.push(l),
    exists: async p => p === '/usr/bin/pkexec', readFile: async () => '',
    exec: async (file, args, opts) => { calls.push({ file, args, input: opts && opts.input }); return { code, stdout: '', stderr: '' }; }
  });
  assert.equal((await setup.createAccount({ name: 'Essai Un', password: 's3cret: mot', admin: false })).ok, true);
  const c = calls[0];
  assert.equal(c.file, '/usr/bin/pkexec');
  assert.deepEqual(c.args.slice(-4), ['omni-compte', 'essaiun', 'Essai Un', '0']);
  assert.ok(!c.args.some(a => a.includes('s3cret')));
  assert.equal(c.input, 's3cret: mot\n');
  assert.ok(!lines.join('\n').includes('s3cret') && !lines.join('\n').includes('Essai'));
  for (const [n, re] of [[10, /déjà pris/], [126, /non donné/], [127, /n'a pas pu s'ouvrir/], [12, /n'a pas été créé/]]) {
    code = n;
    assert.match((await setup.createAccount({ name: 'Essai', password: 'abc' })).message, re);
  }
  code = 14;
  const r = await setup.createAccount({ name: 'Essai', password: 'abc' });
  assert.ok(r.ok && /sans les droits/.test(r.message));
  const before = calls.length;
  assert.equal((await setup.createAccount({ name: 'Essai', password: '' })).ok, false);
  assert.equal((await setup.createAccount({ name: 'a:b', password: 'abc' })).ok, false);
  assert.equal(calls.length, before, 'rien n\'est lancé avec une saisie refusée');
  fs.rmSync(userData, { recursive: true, force: true });
});

test('le script de création, avec de fausses commandes', { skip: process.platform !== 'linux' }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-compte-sh-'));
  const fake = (name, body) => fs.writeFileSync(path.join(d, name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  fake('getent', '[ "$2" = pris ]');
  fake('useradd', 'echo "useradd $*" >> "' + d + '/log"');
  fake('chpasswd', 'cat >> "' + d + '/shadow"');
  fake('usermod', 'echo "usermod $*" >> "' + d + '/log"');
  const script = SCRIPT.replace(/^PATH=.*$/m, 'PATH="' + d + ':$PATH"');
  const run = (args, input) => spawnSync('/bin/sh', ['-c', script, 'omni-compte'].concat(args), { input, encoding: 'utf8' });
  assert.equal(run(['pris', 'Pris', '0'], 'x\n').status, 10);
  assert.equal(run(['../x', 'X', '0'], 'x\n').status, 2);
  assert.equal(run(['essai', 'Essai', '0'], '\n').status, 11);
  assert.equal(run(['essai', 'Essai Un', '1'], 'a b:c\\d\n').status, 0);
  assert.equal(fs.readFileSync(path.join(d, 'shadow'), 'utf8'), 'essai:a b:c\\d\n');
  const log = fs.readFileSync(path.join(d, 'log'), 'utf8');
  assert.match(log, /useradd -m .*-c Essai Un essai/);
  assert.match(log, /usermod -a -G wheel essai/);
  fs.rmSync(d, { recursive: true, force: true });
});

test('« input » arrive bien au programme lancé', { skip: process.platform !== 'linux' }, async () => {
  const r = await defaultExec('/bin/cat', [], { input: 'bonjour\n' });
  assert.equal(r.stdout, 'bonjour\n');
  assert.equal(execFileSync('/bin/true').length, 0);
});
