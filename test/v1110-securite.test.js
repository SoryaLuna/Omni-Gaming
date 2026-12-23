'use strict';
// 1.1.10 : points de sécurité de l'audit (sauvegardes, fenêtres de connexion, comptes, F12).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const lib = require('../src/core/library');
const backup = require('../src/core/backup');
const privacy = require('../src/core/privacy');
const sitetitle = require('../src/core/sitetitle');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const NOW = '2026-12-22T10:00:00.000Z';

function twoLibraries() {
  const mine = lib.emptyLibrary();
  lib.upsert(mine, { title: 'Mon Jeu', launcher: 'GOG', externalId: '42', exe: 'C:\\Jeux\\jeu.exe' }, NOW);
  const forged = JSON.parse(JSON.stringify(mine));
  Object.assign(forged.games[0].sources[0], { exe: 'C:\\Users\\Public\\autre.exe', args: '-danger', env: 'PIEGE=1' });
  const zip = backup.buildZip({ library: forged, settings: { updateFeedUrl: 'https://piege.example/flux.json' }, authFiles: [], now: NOW, appVersion: '1.1.10', parts: ['general', 'gameSettings'] });
  return { mine, opened: backup.inspect(zip) };
}

test('S1 : une sauvegarde ne change ni le programme ni les options de lancement sans accord', async () => {
  const { mine, opened } = twoLibraries();
  const before = JSON.parse(JSON.stringify(mine.games[0].sources[0]));
  await backup.apply(opened, ['general', 'gameSettings'], { library: mine, now: NOW }, { fileExists: async () => true });
  const after = mine.games[0].sources[0];
  assert.deepStrictEqual([after.exe, after.args, after.env], [before.exe, before.args, before.env]);
});

test('S1 : avec la case cochée, les changements montrés sont appliqués', async () => {
  const { mine, opened } = twoLibraries();
  const shown = backup.launchChanges(opened, mine);
  assert.strictEqual(shown.length, 1);
  assert.deepStrictEqual([shown[0].title, shown[0].exe], ['Mon Jeu', 'C:\\Users\\Public\\autre.exe']);
  await backup.apply(opened, ['gameSettings'], { library: mine, now: NOW, launch: true }, { fileExists: async () => true });
  assert.strictEqual(mine.games[0].sources[0].exe, 'C:\\Users\\Public\\autre.exe');
});

test('S1 : la synchronisation par dossier ne demande jamais à changer les programmes', () => {
  assert.ok(!/\blaunch\s*:/.test(read('src', 'core', 'service-sync.js')));
});

test('S2 : l\'adresse des mises à jour ne passe plus par une sauvegarde', async () => {
  assert.ok(!backup.SETTINGS_EXPORTED.includes('updateFeedUrl'));
  const { opened } = twoLibraries();
  const settings = {};
  await backup.apply(opened, ['general'], { library: lib.emptyLibrary(), settings, now: NOW }, { fileExists: async () => true });
  assert.strictEqual(settings.updateFeedUrl, undefined);
});

test('S3 : le titre d\'une fenêtre de connexion ou de paiement montre le vrai site, pas celui que la page annonce', () => {
  const handlers = {};
  let title = '';
  let url = 'https://paiement.example.org/carte?jeton=SECRET';
  const win = { setTitle: t => { title = t; }, on: (e, f) => { handlers[e] = f; }, isDestroyed: () => false, webContents: { getURL: () => url, on: (e, f) => { handlers[e] = f; } } };
  sitetitle.showSite(win, 'Omni Gaming', url);
  assert.strictEqual(title, 'paiement.example.org — Omni Gaming');
  let blocked = false;
  handlers['page-title-updated']({ preventDefault: () => { blocked = true; } }, 'Banque officielle');
  assert.ok(blocked);
  assert.strictEqual(title, 'paiement.example.org — Omni Gaming');
  url = 'https://autre.example.net/';
  handlers['did-navigate']({}, url);
  assert.strictEqual(title, 'autre.example.net — Omni Gaming');
  for (const f of ['web-login.js', 'epic-login.js', 'steam-session.js', 'shop-view.js']) assert.match(read('src', f), /showSite\(/, f);
});

test('S4 : plus d\'outils de diagnostic au clavier', () => {
  const main = read('src', 'main.js');
  assert.ok(!/toggleDevTools|openDevTools/.test(main));
  assert.ok(!/'F12'/.test(main));
});

test('S5 : aucun nom de compte n\'est envoyé à l\'écran, et le journal masque le nom d\'utilisateur', () => {
  assert.deepStrictEqual(privacy.noAccount({ ok: true, loggedIn: true, account: 'quelqu.un@example.org' }), { ok: true, loggedIn: true, account: '' });
  assert.strictEqual(privacy.noAccount(true), true);
  assert.strictEqual(privacy.noAccount(undefined), undefined);
  const main = read('src', 'main.js');
  assert.match(main, /return privacy\.noAccount\(await fn\(\.\.\.args\)\);/);
  assert.match(main, /journalWriter\.write\(privacy\.maskUser\(message\)\)/);
  assert.ok(!/'email'/.test(read('src', 'core', 'weblibs.js').split('async function fetchBattlenetOwned')[1].split('// ---------- EA')[0]));
});
