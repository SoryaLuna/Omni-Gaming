'use strict';
// 1.1.2 : raccourci d'un jeu sur le Bureau (demande : « proposer de créer un raccourci sur le bureau pour lancer le jeu »).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const sc = require('../src/core/shortcut');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('1.1.2 raccourci : nom de fichier sûr, arguments relus, demandes mal formées ignorées', () => {
  assert.equal(sc.safeName('Half-Life: Alyx?'), 'Half-Life Alyx');
  assert.equal(sc.safeName('..\\..\\x'), 'x');
  assert.equal(sc.safeName('CON'), 'CON (jeu)');
  assert.equal(sc.safeName(''), 'Jeu');
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const args = sc.launchArgs(id, 'Battle.net');
  assert.deepEqual(sc.parseArgs(['omni.exe', '--autre'].concat(args)), { gameId: id, launcher: 'Battle.net' });
  assert.equal(sc.parseArgs(['omni.exe']), null);
  assert.equal(sc.parseArgs(['--omni-jeu=../../x']), null);
  assert.equal(sc.parseArgs(['--omni-jeu=abc', '--omni-boutique=%E0%A4%A']).launcher, '');
  assert.throws(() => sc.launchArgs('a b', 'Steam'));
  assert.ok(args.every(sc.isLaunchArg));
  assert.equal(sc.winQuote('C:\\Mon dossier\\app'), '"C:\\Mon dossier\\app"');
  assert.throws(() => sc.winQuote('a" --x'));
});

test('1.1.2 raccourci : fichier Linux avec le bon programme, les bons arguments et le logo d\'Omni', () => {
  const t = sc.linuxEntry('Portal 2\nExec=mauvais', ['/home/u/Omni Gaming.AppImage', '--omni-jeu=abc']);
  assert.match(t, /^\[Desktop Entry\]\n/);
  assert.match(t, /\nName=Portal 2 Exec=mauvais\n/);
  assert.equal(t.match(/\nExec=/g).length, 1);
  assert.ok(t.includes('Exec="/home/u/Omni Gaming.AppImage" "--omni-jeu=abc"'));
  assert.ok(t.includes('\nIcon=omni-gaming\n'));
});

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-r112-'));
  const state = { written: [], opened: [], logs: [], now: 1000000 };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => state.logs.push(m), emit: () => {}, clock: () => state.now,
    openExternal: async u => { state.opened.push(u); }, spawnDetached: async () => {},
    shortcuts: { write: async (g, src) => { state.written.push([g.title, src.launcher]); } }
  }, extra));
  await svc.init();
  lib.upsert(svc.library, { title: 'Portal 2', launcher: 'Steam', externalId: '620', installUri: 'steam://install/620' }, '2026-01-01T00:00:00.000Z');
  return { svc, state, g: svc.library.games[0] };
}

test('1.1.2 raccourci : seulement pour un jeu installé ; coché à l\'installation, il est créé dès que le jeu est là (une seule fois)', async () => {
  const found = [];
  const { svc, state, g } = await makeService({ launchers: { scan: async () => ({ launchers: {} }) } });
  assert.equal((await svc.createShortcut(g.id, 0)).ok, false);
  assert.equal(svc.settings.shortcutOnInstall, false, 'rien n\'est coché au départ');
  await svc.saveSettings({ shortcutOnInstall: true });
  assert.equal(svc.settings.shortcutOnInstall, true);
  assert.equal((await svc.wantShortcut(g.id, 0, true)).ok, true);
  await svc.checkPendingInstalls();
  assert.deepEqual(state.written, [], 'pas encore installé');
  g.sources[0].installed = true;   // détecté (synchronisation, surveillance ou téléchargement)
  await svc.checkPendingInstalls();
  await svc.checkPendingInstalls();
  assert.deepEqual(state.written, [['Portal 2', 'Steam']]);
  assert.equal(g.sources[0].wantShortcut, undefined);
  const r = await svc.createShortcut(g.id, 0);
  assert.equal(r.ok, true);
  assert.match(r.message, /Raccourci « Portal 2 » créé/);
});

test('1.1.2 raccourci : écriture refusée = message clair ; lancement demandé par le raccourci', async () => {
  const { svc, state, g } = await makeService({ shortcuts: { write: async () => { throw new Error('refusé'); } } });
  g.sources[0].installed = true;
  assert.match((await svc.createShortcut(g.id, 0)).message, /pas pu créer le raccourci/);
  assert.equal((await svc.launchShortcut({ gameId: 'inconnu', launcher: '' })).ok, false);
  const r = await svc.launchShortcut({ gameId: g.id, launcher: 'Epic' });   // boutique absente : la première installée
  assert.equal(r.ok, true);
  assert.deepEqual(state.opened, ['steam://rungameid/620']);
  g.sources[0].installed = false;
  assert.match((await svc.launchShortcut({ gameId: g.id, launcher: 'Steam' })).message, /n'est pas installé/);
});

test('1.1.2 raccourci : câblage (programme, pont, interface)', () => {
  const main = read('src/main.js');
  for (const bit of ['shortcut.parseArgs(process.argv)', 'shortcut.parseArgs(argv)', 'writeShortcutLink', 'on(\'createShortcut\'', 'on(\'wantShortcut\'', '!shortcut.isLaunchArg(a)']) assert.ok(main.includes(bit), bit);
  const pre = read('src/preload.js');
  for (const bit of ['\'createShortcut\'', '\'wantShortcut\'', 'api.onNotice']) assert.ok(pre.includes(bit), bit);
  const app = read('src/renderer/app.js');
  for (const bit of ['shortcutCheck(g, index)', 'btn-shortcut', '!S.console && g.sources.some', 'onNotice']) assert.ok(app.includes(bit), bit);
});
