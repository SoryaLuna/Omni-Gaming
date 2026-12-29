// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 (demandé) : les choix du premier démarrage et d'Omni, gardés sur le téléphone puis repris sur un PC.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');
const F = require('../src/core/pcsetup/setupfile');
const { createPcSetup } = require('../src/core/pcsetup/service');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

const settings = { lang: 'fr', theme: 'sombre', consoleStyle: 'omni', steamApiKey: 'CLE-SECRETE', steamId: '76561190000000000', steamDir: 'C:\\Steam', backupDir: 'C:\\Users\\Essai', itchApiKey: 'x', steamPeople: { a: 1 }, userCats: [{ name: 'perso' }], syncDir: 'D:\\x' };
const premier = { v: 1, page: 'install', sel: ['firefox', 'steam', 'pas-un-logiciel'], opts: ['ext'], bloat: ['bing-news-inconnu'], tb: { pos: 'top', al: 'left' }, mode: 'auto', base: 'C:\\Users\\Essai\\x<', paths: {},
  format: { number: 0, word: 'FORMATER' }, acct: { name: 'Essai', pwd: 'abc' }, pwd: 'abc' };

test('2.0.1 le fichier de choix ne contient ni compte, ni mot de passe, ni clé, ni disque', () => {
  const file = F.build({ name: '  PC   windows \n maman ', premier, settings, version: '2.0.1' });
  assert.equal(file.name, 'PC windows maman');
  assert.deepStrictEqual(file.premier.sel, ['firefox', 'steam']);
  assert.deepStrictEqual(Object.keys(file.omni).sort(), ['consoleStyle', 'lang', 'theme']);
  const text = JSON.stringify(file);
  for (const bad of ['CLE-SECRETE', '76561190000000000', 'Essai', 'FORMATER', '"format"', '"acct"', '"pwd"', 'userCats', 'steamPeople']) assert.ok(!text.includes(bad), bad);
});

test('2.0.1 un fichier qui revient du téléphone est revérifié en entier', () => {
  const file = F.build({ name: 'PC', premier, settings, version: '2.0.1' });
  const back = F.clean(Object.assign({}, file, { omni: Object.assign({ steamApiKey: 'autre', updateFeedUrl: 'https://exemple.invalid' }, file.omni), extra: 1 }));
  assert.deepStrictEqual(Object.keys(back.omni).sort(), ['consoleStyle', 'lang', 'theme']);
  assert.equal(back.extra, undefined);
  for (const bad of [null, 'x', {}, { app: 'omni', kind: 'choix', v: 2, system: 'windows' }, { app: 'omni', kind: 'choix', v: 1, system: 'linux' }]) assert.equal(F.clean(bad), null);
  assert.equal(F.clean(Object.assign({}, file, { omni: { theme: 'x'.repeat(300000) } })), null);
  // sans premier démarrage terminé : seulement les réglages d'Omni
  assert.equal(F.build({ name: '', premier: null, settings, version: '2.0.1' }).premier, null);
  assert.equal(F.build({ name: '', premier: null, settings, version: '2.0.1' }).name, 'PC Windows');
});

test('2.0.1 les choix du dernier premier démarrage sont gardés sur le PC, en liste fermée', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-choix-'));
  try {
    const svc = createPcSetup({ platform: 'win32', userData: dir, tmpDir: dir, exec: async () => ({ code: 0 }), env: {}, send: () => {}, openExternal: async () => {}, keepPaths: () => [] });
    assert.equal(svc.choicesLast(), null);
    assert.equal(svc.choicesKeep(premier).ok, true);
    assert.deepStrictEqual(svc.choicesLast().sel, ['firefox', 'steam']);
    const text = fs.readFileSync(path.join(dir, 'pc-choix.json'), 'utf8');
    assert.ok(!/pwd|FORMATER|Essai"|acct/.test(text), text);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('2.0.1 le câblage : le QR code des choix, côté PC et côté téléphone', () => {
  const main = read('src/main.js');
  assert.match(main, /on\('pcChoicesStart'/);
  assert.match(main, /setupFile\.clean\(demand\.choix\)/);
  assert.match(main, /canSkip\(demand\.version\)/);   // une ancienne application est prévenue
  const phone = read('android/web/app.js');
  assert.match(phone, /kind === 'choix'/);
  assert.match(phone, /read\('choix', \[\]\)/);
  assert.match(read('src/preload.js'), /'pcChoicesKeep', 'pcChoicesStart'/);
  const ui = read('src/renderer/premier.js');
  for (const id of ['pd-choix-load', 'pd-choix-save', 'pd-choix-apply']) assert.ok(ui.includes(id), id);
});
