'use strict';
// 1.1.3 : liens omni://, raccourci dans le menu, ajout à Steam, import/export, captures, synchro par dossier.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const sc = require('../src/core/shortcut');
const lib = require('../src/core/library');
const imports = require('../src/core/imports');
const { listCaptures } = require('../src/core/captures');
const vdf = require('../src/core/steamshortcut');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'omni-5c-'));
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const exists = async p => { try { await fsp.access(p); return true; } catch (e) { return false; } };

async function makeService(extra, now) {
  const dir = await tmp();
  const written = [];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: () => {}, emit: () => {}, clock: now || (() => Date.now()), fileExists: exists,
    openExternal: async () => {}, spawnDetached: async () => {},
    shortcuts: { write: async (g, src, where) => { written.push(where); } },
    backup: { readFile: f => fsp.readFile(f), writeFile: (f, d) => fsp.writeFile(f, d), mkdir: d => fsp.mkdir(d, { recursive: true }), exists, desktopDir: dir }
  }, extra));
  await svc.init();
  return { svc, dir, written };
}

test('lien omni:// : un identifiant de jeu seulement', () => {
  assert.deepEqual(sc.parseArgs(['omni.exe', 'omni://launch/abc-123']), { gameId: 'abc-123', launcher: '' });
  assert.deepEqual(sc.parseArgs(['omni.exe', '--x', 'omni://launch/abc/']), { gameId: 'abc', launcher: '' });
  assert.equal(sc.parseArgs(['omni://launch/../../x']), null);
  assert.equal(sc.parseArgs(['omni://delete/abc']), null);
  assert.equal(sc.parseArgs(['https://launch/abc']), null);
  assert.ok(sc.isLaunchArg('omni://launch/abc'));
});

test('raccourci : Bureau par défaut, menu sur demande', async () => {
  const { svc, written } = await makeService();
  lib.upsert(svc.library, { title: 'Portal 2', launcher: 'Steam', externalId: '620', installed: true }, '2026-01-01T00:00:00.000Z');
  const id = svc.library.games[0].id;
  assert.equal((await svc.createShortcut(id, 0)).ok, true);
  assert.match((await svc.createShortcut(id, 0, 'menu')).message, /ajouté au menu/);
  assert.deepEqual(written, ['desktop', 'menu']);
});

test('ajout à Steam : fichier binaire relu à l\'identique, jamais de doublon, refus si inconnu', () => {
  const first = vdf.addOmni(null, { exe: 'C:\\Omni\\Omni Gaming.exe', dir: 'C:\\Omni', options: '--omni-console' });
  const root = vdf.parse(first);
  assert.equal(root[0][1].toString(), 'shortcuts');
  assert.equal(root[0][2].length, 1);
  assert.ok(vdf.build(root).equals(first));
  assert.equal(vdf.addOmni(first, { exe: 'x', dir: 'y' }), null);
  // Un autre jeu déjà présent est conservé octet pour octet.
  const other = vdf.build([[0, Buffer.from('shortcuts'), [[0, Buffer.from('0'), [[1, Buffer.from('AppName'), Buffer.from('Autre jeu é')], [2, Buffer.from('appid'), Buffer.from([1, 2, 3, 128])]]]]]]);
  const both = vdf.addOmni(other, { exe: '/a/Omni.AppImage', dir: '/a', options: '--omni-console' });
  const list = vdf.parse(both)[0][2];
  assert.equal(list.length, 2);
  assert.ok(vdf.build([[0, Buffer.from('x'), list[0][2]]]).includes(Buffer.from('Autre jeu é')));
  assert.equal(list[1][1].toString(), '1');
  assert.ok(vdf.appId('"a"', 'Omni Gaming') >= 0x80000000);
  assert.throws(() => vdf.parse(Buffer.from([7, 65, 0, 8])));
  assert.throws(() => vdf.parse(first.subarray(0, first.length - 3)));
});

test('import Heroic : Epic, GOG, Amazon et jeux ajoutés, sans les DLC', async () => {
  const home = '/home/u';
  const files = {
    '/home/u/.config/heroic/store_cache/legendary_library.json': JSON.stringify({ library: [{ app_name: 'Sugar', title: 'Celeste' }, { app_name: 'd', title: 'DLC', install: { is_dlc: true } }] }),
    '/home/u/.config/heroic/store_cache/gog_library.json': JSON.stringify({ games: [{ app_name: '1207658924', title: 'Fallout' }] }),
    '/home/u/.config/heroic/sideload_apps/library.json': JSON.stringify({ games: [{ app_name: 'z', title: 'Mon jeu', install: { executable: '/jeux/a.sh' } }] })
  };
  const r = await imports.readHeroic({ platform: 'linux', env: {}, home, readFile: async f => { if (!files[f]) throw new Error('absent'); return files[f]; } });
  assert.equal(r.found, true);
  assert.deepEqual(r.games.map(g => [g.launcher, g.title, g.externalId]), [['Epic', 'Celeste', 'Sugar'], ['GOG', 'Fallout', '1207658924'], ['Manuel', 'Mon jeu', '']]);
  assert.equal((await imports.readHeroic({ platform: 'linux', env: {}, home, readFile: async () => { throw new Error('rien'); } })).found, false);
  const { svc } = await makeService();
  const first = await svc.importGames(r.games, 'Heroic');
  assert.equal(first.added, 3);
  assert.equal((await svc.importGames(r.games, 'Heroic')).added, 0);
});

test('import GOG Galaxy : base SQLite lue en lecture seule', async t => {
  let DatabaseSync;
  try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) { return t.skip('SQLite intégré absent de ce Node'); }
  const file = path.join(await tmp(), 'g.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE GamePieceTypes(id INTEGER, type TEXT); CREATE TABLE GamePieces(releaseKey TEXT, gamePieceTypeId INTEGER, value TEXT); CREATE TABLE LibraryReleases(releaseKey TEXT)');
  db.exec("INSERT INTO GamePieceTypes VALUES (1,'title'),(2,'originalTitle')");
  db.exec("INSERT INTO LibraryReleases VALUES ('steam_620'),('origin_OFB:1'),('generic_1'),('gog_5')");
  db.exec(`INSERT INTO GamePieces VALUES ('steam_620',1,'{"title":"Portal 2"}'),('steam_620',2,'{"title":"Portal 2"}'),('origin_OFB:1',2,'{"title":"Titanfall"}'),('generic_1',1,'{"title":"Ignoré"}'),('gog_5',1,'{"title":null}'),('gog_9',1,'{"title":"Pas possédé"}')`);
  db.close();
  const games = imports.readGalaxy(file).sort((a, b) => a.title.localeCompare(b.title));
  assert.deepEqual(games.map(g => [g.launcher, g.title, g.externalId]), [['Steam', 'Portal 2', '620'], ['EA', 'Titanfall', '']]);
});

test('export : CSV relu par l\'import d\'Omni, formules neutralisées', async () => {
  const games = [{ title: '=CMD()', notes: 'a, "b"', favorite: true, status: 'done', genres: ['RPG'], sources: [{ launcher: 'GOG', hours: 3, installed: true }] }];
  const csvText = imports.exportCsv(games);
  assert.ok(csvText.includes('\n =CMD(),GOG,3,oui,RPG,Terminé,oui,"a, ""b"""'));
  const r = require('../src/core/csv').readAny(csvText);
  assert.equal(r.rows.length, 1);
  assert.equal(JSON.parse(imports.exportJson(games))[0].launcher, 'GOG');
});

test('captures : Steam, barre de jeu et dossier choisi, les plus récentes d\'abord', async () => {
  const root = await tmp();
  const put = async (file, days) => { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, 'x'); const d = new Date(Date.now() - days * 86400000); await fsp.utimes(file, d, d); };
  await put(path.join(root, 'steam', 'userdata', '123', '760', 'remote', '620', 'screenshots', 'a.jpg'), 3);
  await put(path.join(root, 'steam', 'userdata', '123', '760', 'remote', '620', 'screenshots', 'thumbnails', 'a.jpg'), 0);
  await put(path.join(root, 'mes', 'Hades', 'b.png'), 1);
  await put(path.join(root, 'mes', 'notes.txt'), 0);
  const list = await listCaptures({ fs: fsp, platform: process.platform, steamDir: path.join(root, 'steam'), videosDir: '', extraDir: path.join(root, 'mes'), names: id => (id === '620' ? 'Portal 2' : '') });
  assert.deepEqual(list.map(c => c.game), ['Hades', 'Portal 2']);
});

test('synchro par dossier : favoris et notes passent d\'un appareil à l\'autre, sans connexions ni chemins', async () => {
  const shared = await tmp();
  let now = Date.parse('2026-12-22T10:00:00Z');
  const a = await makeService({}, () => now);
  const b = await makeService({}, () => now);
  for (const { svc } of [a, b]) lib.upsert(svc.library, { title: 'Celeste', launcher: 'Epic', externalId: 'Sugar', installPath: 'D:\\secret' }, '2026-01-01T00:00:00.000Z');
  a.svc.library.games[0].favorite = true;
  a.svc.library.games[0].notes = 'Chapitre 4';
  await a.svc.saveSettings({ syncDir: shared, theme: 'clair', steamApiKey: 'CLE-SECRETE' });
  await b.svc.saveSettings({ syncDir: shared });
  assert.equal((await a.svc.syncFolder()).pushed, true);
  const zip = await fsp.readFile(path.join(shared, 'omni-synchro.zip'));
  const { readZip } = require('../src/core/zip');
  const all = readZip(zip).map(e => e.data.toString('utf8')).join('\n');
  assert.ok(!all.includes('CLE-SECRETE') && !all.includes('secret'), 'ni clé ni chemin');
  now += 60000;
  const got = await b.svc.syncFolder();
  assert.equal(got.pulled, true);
  assert.equal(b.svc.library.games[0].favorite, true);
  assert.equal(b.svc.library.games[0].notes, 'Chapitre 4');
  assert.equal(b.svc.settings.theme, 'clair');
  // Rien de nouveau : on ne réécrit pas le fichier en boucle.
  now += 60000;
  const again = await b.svc.syncFolder();
  assert.deepEqual([again.pulled, again.pushed], [false, false]);
  now += 60000;
  const back = await a.svc.syncFolder();
  assert.equal(back.pushed, false);
});

test('synchro par dossier : des changements faits des deux côtés sont tous gardés, même avec une horloge en retard', async () => {
  const shared = await tmp();
  let na = Date.parse('2026-12-22T10:00:00Z'), nb = na - 3600000;   // le second appareil retarde d'une heure
  const a = await makeService({}, () => (na += 1000));
  const b = await makeService({}, () => (nb += 1000));
  for (const { svc } of [a, b]) for (const title of ['Celeste', 'Hades']) lib.upsert(svc.library, { title, launcher: 'Epic', externalId: title }, '2026-01-01T00:00:00.000Z');
  const game = (x, title) => x.svc.library.games.find(g => g.title === title);
  await a.svc.saveSettings({ syncDir: shared });
  await b.svc.saveSettings({ syncDir: shared });
  await a.svc.syncFolder();
  await b.svc.syncFolder();
  await a.svc.syncFolder();
  game(a, 'Celeste').favorite = true;
  game(b, 'Hades').notes = 'Niveau 3';
  await a.svc.syncFolder();
  await b.svc.syncFolder();
  await a.svc.syncFolder();
  for (const x of [a, b]) {
    assert.equal(game(x, 'Celeste').favorite, true);
    assert.equal(game(x, 'Hades').notes, 'Niveau 3');
  }
  assert.deepEqual([(await a.svc.syncFolder()).pushed, (await b.svc.syncFolder()).pushed], [false, false]);
});

test('branchements : ponts fermés, aucun chemin ne vient de la page pour les captures', () => {
  const pre = read('src/preload.js'), main = read('src/main.js');
  for (const n of ['capturesList', 'captureOpen', 'captureFolder', 'capturesPickDir', 'importHeroic', 'importGalaxy', 'exportLibrary', 'syncPickDir', 'syncStop', 'syncNow', 'addToSteam']) {
    assert.ok(pre.includes('\'' + n + '\''), n);
    assert.ok(main.includes('on(\'' + n + '\''), n);
  }
  assert.ok(main.includes('captureList[Math.floor(Number(id))]'));
});

test('succès : une lecture faite est notée, la fiche ne relit pas Steam en boucle', () => {
  const app = read('src/renderer/app.js');
  assert.ok(app.includes("S.ach[key] = { state: 'done'"));
  assert.ok(app.includes("st.state === 'done' && (Date.now() - st.at > ACH_FRESH"));
});

test('thèmes : tout ce que le changement de thème appelle existe dans l\'interface', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /const reducedMotion = \(\) =>/);
  assert.ok(app.indexOf('const reducedMotion') < app.indexOf('function fadeTheme'));
});
