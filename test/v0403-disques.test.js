'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ds = require('../src/core/diskscan');

const mk = (root, rel, content) => {
  const p = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content == null ? '' : content);
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-disk-'));
const io = { fs: { readdir: (d, o) => fs.promises.readdir(d, o), readFile: (f) => fs.promises.readFile(f, 'utf8') } };

test('0.40.3 disques : Epic (.egstore + .mancpn), GOG, EA, Amazon, Steam et Xbox sont reconnus', async () => {
  const r = tmp();
  mk(r, 'Games/Tiny Tinas Wonderlands/.egstore/ABC.mancpn', JSON.stringify({ AppName: 'Fortnite_x', CatalogNamespace: 'ns1', CatalogItemId: 'item1' }));
  mk(r, 'Games/Tiny Tinas Wonderlands/Game.exe', 'x');
  mk(r, 'Games/GOG Games/Witcher 3/goggame-1207664643.info', JSON.stringify({ gameId: '1207664643', name: 'The Witcher 3' }));
  mk(r, 'Games/EA Games/Apex/__Installer/installerdata.xml', '<DiPManifest><gameTitles><gameTitle>Apex Legends</gameTitle></gameTitles></DiPManifest>');
  mk(r, 'Amazon Games/Library/Cult/fuel.json', '{"Main":{}}');
  mk(r, 'SteamLibrary/steamapps/appmanifest_620.acf', '"AppState"\n{\n\t"appid"\t"620"\n\t"name"\t"Portal 2"\n\t"installdir"\t"Portal 2"\n\t"StateFlags"\t"4"\n}');
  mk(r, 'XboxGames/Forza/Content/MicrosoftGame.config', '<Game/>');
  const res = await ds.scanRoot(r, io);
  const by = l => res.hits.filter(h => h.launcher === l);
  assert.equal(by('Epic').length, 1);
  assert.equal(by('Epic')[0].appName, 'Fortnite_x');
  assert.equal(by('Epic')[0].catalogItemId, 'item1');
  assert.equal(by('GOG')[0].externalId, '1207664643');
  assert.equal(by('GOG')[0].title, 'The Witcher 3');
  assert.equal(by('EA')[0].title, 'Apex Legends');
  assert.equal(by('Amazon').length, 1);
  assert.equal(by('Steam')[0].externalId, '620');
  assert.ok(by('Steam')[0].installPath.endsWith(path.join('common', 'Portal 2')));
  assert.equal(by('Xbox')[0].title, 'Forza');
  assert.equal(res.timeout, false);
});

test('0.40.3 disques : un jeu Steam « pas installé » (StateFlags sans le bit 4) est ignoré', async () => {
  const r = tmp();
  mk(r, 'SteamLibrary/steamapps/appmanifest_1.acf', '"AppState"\n{\n\t"name"\t"Demi-installé"\n\t"installdir"\t"X"\n\t"StateFlags"\t"1026"\n}');
  const res = await ds.scanRoot(r, io);
  assert.equal(res.hits.length, 0);
});

test('0.40.3 disques : on n\'entre ni dans la corbeille, ni dans Windows, ni dans les dossiers sans rapport avec les jeux', async () => {
  const r = tmp();
  mk(r, '$Recycle.Bin/Jeux/.egstore/a.mancpn', '{}');
  mk(r, '$Recycle.Bin/Jeux/x.exe', 'x');
  mk(r, 'Windows/Games/.egstore/a.mancpn', '{}');
  mk(r, 'Windows/Games/x.exe', 'x');
  mk(r, 'Photos/Vacances/Games/.egstore/a.mancpn', '{}');
  mk(r, 'Photos/Vacances/Games/x.exe', 'x');
  const res = await ds.scanRoot(r, io);
  assert.equal(res.hits.length, 0);
});

test('0.40.3 disques : profondeur limitée à 3 et jeu posé directement à la racine reconnu', async () => {
  const r = tmp();
  mk(r, 'MonJeu/.egstore/a.mancpn', '{"AppName":"abc"}');
  mk(r, 'MonJeu/x.exe', 'x');
  mk(r, 'Games/a/b/c/d/Deep/.egstore/a.mancpn', '{"AppName":"deep"}');
  mk(r, 'Games/a/b/c/d/Deep/x.exe', 'x');
  mk(r, 'Program Files (x86)/GOG Galaxy/Games/Profond/goggame-9.info', '{"gameId":"9","name":"Profond"}');
  const res = await ds.scanRoot(r, io);
  assert.deepEqual(res.hits.map(h => h.appName || h.title).sort(), ['Profond', 'abc']);   // le GOG de « Program Files (x86)\\GOG Galaxy\\Games » (4 niveaux de dossiers « jeux ») est trouvé, pas « Deep »
});

test('0.40.3 disques : le temps maximum par disque est respecté et signalé', async () => {
  const r = tmp();
  for (let i = 0; i < 5; i++) mk(r, 'Games/J' + i + '/.egstore/a.mancpn', '{"AppName":"a' + i + '"}');
  for (let i = 0; i < 5; i++) mk(r, 'Games/J' + i + '/x.exe', 'x');
  let t = 0;
  const res = await ds.scanRoot(r, Object.assign({ now: () => (t += 1000), budgetMs: 2500 }, io));
  assert.equal(res.timeout, true);
});

test('0.40.3 disques : un dossier illisible est compté mais ne casse rien', async () => {
  const r = tmp();
  mk(r, 'Games/Ok/.egstore/a.mancpn', '{"AppName":"ok"}');
  mk(r, 'Games/Ok/x.exe', 'x');
  const failing = { fs: { readdir: (d, o) => (/Nope/.test(d) ? Promise.reject(new Error('EACCES')) : fs.promises.readdir(d, o)), readFile: io.fs.readFile } };
  mk(r, 'Games/Nope/y.txt', 'x');
  const res = await ds.scanRoot(r, failing);
  assert.equal(res.hits.length, 1);
  assert.ok(res.errors >= 1);
});

test('0.40.3 disques : plusieurs racines, rapport par disque', async () => {
  const a = tmp(), b = tmp();
  mk(a, 'Games/A/.egstore/x.mancpn', '{"AppName":"a"}');
  mk(a, 'Games/A/x.exe', 'x');
  mk(b, 'Jeux/B/goggame-5.info', '{"gameId":"5","name":"B"}');
  const res = await ds.findOnDisks([{ path: a, label: 'A:' }, { path: b, label: 'B:' }, { path: path.join(a, 'nope-inexistant'), label: 'C:' }], io);
  assert.equal(res.hits.length, 2);
  assert.equal(res.disks.length, 3);
  assert.equal(res.disks[0].found, 1);
  assert.equal(res.disks[2].found, 0);
});

test('0.40.3 disques : le jeu trouvé est relié au bon jeu de la bibliothèque (identifiant, catalogue, titre proche, nom du dossier)', () => {
  const lib = { games: [
    { id: 'g1', title: 'Tiny Tina\'s Wonderlands', sources: [{ launcher: 'Epic', externalId: 'Spearmint', installUri: 'com.epicgames.launcher://apps/ns1%3Aitem1%3ASpearmint?action=launch' }] },
    { id: 'g2', title: 'The Witcher 3: Wild Hunt', sources: [{ launcher: 'GOG', externalId: '1207664643' }] },
    { id: 'g3', title: 'Apex Legends™', sources: [{ launcher: 'EA', externalId: 'x' }] },
    { id: 'g4', title: 'Cult of the Lamb', sources: [{ launcher: 'Amazon', externalId: 'zzz' }] }
  ] };
  assert.equal(ds.matchHit({ launcher: 'Epic', title: 'Autre', installPath: 'D:\\x', catalogNamespace: 'ns1', catalogItemId: 'item1' }, lib).game.id, 'g1');
  assert.equal(ds.matchHit({ launcher: 'GOG', title: 'x', installPath: 'D:\\y', externalId: '1207664643' }, lib).how, 'identifiant');
  assert.equal(ds.matchHit({ launcher: 'EA', title: 'Apex Legends', installPath: 'D:\\z' }, lib).game.id, 'g3');
  assert.equal(ds.matchHit({ launcher: 'Amazon', title: 'Cult Of The Lamb', installPath: path.join('D:', 'Games', 'Cult of the Lamb') }, lib).game.id, 'g4');
  assert.equal(ds.matchHit({ launcher: 'Amazon', title: 'Library', installPath: path.join('D:', 'Amazon Games', 'Cult of the Lamb') }, lib).how, 'nom du dossier');
  // un autre launcher : pas de rapprochement
  assert.equal(ds.matchHit({ launcher: 'Steam', title: 'Apex Legends', installPath: 'D:\\z' }, lib), null);
  assert.equal(ds.matchHit({ launcher: 'EA', title: 'Inconnu', installPath: 'D:\\inconnu' }, lib), null);
});

test('0.40.3 disques : la recherche ne modifie rien (aucun écriture dans le code)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'diskscan.js'), 'utf8');
  assert.ok(!/writeFile|appendFile|unlink|\.rename|rmdir|\.rm\(|mkdir|copyFile|spawn|child_process/.test(src.replace(/\/\/.*$/gm, '')));
});

test('0.40.3 disques : libellé de disque', () => {
  assert.equal(ds.rootLabel('d:\\'), 'D:');
  assert.equal(ds.rootLabel('/mnt/jeux'), '/mnt/jeux');
});

// ---------- quels dossiers examiner ----------

test('0.40.3 disques : Windows = chaque lettre de disque, réseau seulement si demandé, dossiers ajoutés en plus', () => {
  const disks = [{ mount: 'C:\\', kind: 'fixed' }, { mount: 'D:\\', kind: 'fixed' }, { mount: 'E:\\', kind: 'removable' }, { mount: 'Z:\\', kind: 'network' }];
  const r = ds.pickRoots({ platform: 'win32', disks, extra: ['F:\\Jeux'] });
  assert.deepEqual(r.map(x => x.path), ['C:\\', 'D:\\', 'E:\\', 'F:\\Jeux']);
  assert.ok(ds.pickRoots({ platform: 'win32', disks, network: true }).some(x => x.path === 'Z:\\'));
});

test('0.40.3 disques : Linux = disques montés à part et ~/Games, jamais « / » ni les dossiers du système', () => {
  const disks = [{ mount: '/', kind: 'fixed' }, { mount: '/mnt/jeux', kind: 'fixed', label: 'jeux' }, { mount: '/run/media/u/USB', kind: 'fixed' }, { mount: '/nix/store', kind: 'fixed' }, { mount: '/var/lib/x', kind: 'fixed' }, { mount: '/mnt/nas', kind: 'network' }];
  const r = ds.pickRoots({ platform: 'linux', disks, home: '/home/u', exists: p => p === '/home/u/Games' });
  assert.deepEqual(r.map(x => x.path), ['/mnt/jeux', '/run/media/u/USB', '/home/u/Games']);
});

// ---------- branchement dans le service ----------

const { Service } = require('../src/core/service');
const lib = require('../src/core/library');
const { JsonFile } = require('../src/core/store');

async function mkService(roots, extraDeps) {
  const dir = tmp();
  const logs = [];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => logs.push(m), emit: () => {},
    diskFinder: { roots: async (o) => (typeof roots === 'function' ? roots(o) : roots), fs: io.fs }
  }, extraDeps || {}));
  await svc.init();
  return { svc, logs };
}

test('0.40.3 disques : un jeu absent des launchers mais présent sur un disque passe à « installé » ; un jeu inconnu est seulement signalé', async () => {
  const d = tmp();
  mk(d, 'Games/Tiny Tinas Wonderlands/.egstore/a.mancpn', JSON.stringify({ AppName: 'Ibis', CatalogNamespace: 'ns1', CatalogItemId: 'it1' }));
  mk(d, 'Games/Tiny Tinas Wonderlands/Game.exe', 'x');
  mk(d, 'Games/Jeu Inconnu/.egstore/b.mancpn', JSON.stringify({ AppName: 'Zed' }));
  mk(d, 'Games/Jeu Inconnu/Game.exe', 'x');
  const { svc } = await mkService([{ path: d, label: 'D:' }]);
  lib.upsert(svc.library, { title: 'Tiny Tina\'s Wonderlands', launcher: 'Epic', externalId: 'Ibis', installed: false, installUri: 'com.epicgames.launcher://apps/ns1%3Ait1%3AIbis?action=launch' }, '2026-01-01');
  const before = svc.library.games.length;
  const r = await svc._syncDiskSearch();
  assert.equal(r.ok, true);
  assert.match(r.message, /Tiny Tina/);
  const s = svc.library.games[0].sources[0];
  assert.equal(s.installed, true);
  assert.equal(s.detectedBy, 'disk-search');
  assert.ok(s.installPath.endsWith('Tiny Tinas Wonderlands'));
  assert.equal(svc.library.games.length, before, 'rien n\'est ajouté sans ton accord');
  assert.deepEqual(svc.detect.disks.notInLibrary.map(n => n.title), ['Jeu Inconnu']);
  assert.match(svc.detectionReport().text, /Trouvé sur le disque mais pas dans ta bibliothèque : Jeu Inconnu/);
});

test('0.40.3 disques : un jeu déjà « installé » n\'est pas touché ; réglage coupé = pas de recherche, sauf « Examiner maintenant »', async () => {
  const d = tmp();
  mk(d, 'Games/Alpha/goggame-7.info', JSON.stringify({ gameId: '7', name: 'Alpha' }));
  const { svc } = await mkService([{ path: d, label: 'D:' }]);
  lib.upsert(svc.library, { title: 'Alpha', launcher: 'GOG', externalId: '7', installed: true, installPath: 'C:\\Ailleurs\\Alpha', detectedBy: 'launcher-scan' }, '2026-01-01');
  await svc._syncDiskSearch();
  const s = svc.library.games[0].sources[0];
  assert.equal(s.installPath, 'C:\\Ailleurs\\Alpha');
  assert.equal(s.detectedBy, 'launcher-scan');
  // réglage coupé
  s.installed = false;
  await svc.saveSettings({ diskSearch: false });
  const r = await svc._syncDiskSearch();
  assert.equal(r.skipped, true);
  assert.equal(svc.library.games[0].sources[0].installed, false);
  assert.equal(svc.detect.disks, null);
  // « Examiner maintenant » cherche quand même
  const out = await svc.diskSearchNow();
  assert.equal(out.ok, true);
  assert.equal(svc.library.games[0].sources[0].installed, true);
  assert.match(out.text, /RECHERCHE SUR LES DISQUES\n {2}Durée/);
});

test('0.40.3 disques : les réglages sont nettoyés (dossiers complets seulement, sans doublon, 20 au plus)', async () => {
  const { svc } = await mkService([]);
  await svc.saveSettings({ diskSearchFolders: ['D:\\Jeux', 'd:\\jeux\\', 'pas un chemin', '/mnt/jeux', 42, '', '\\\\NAS\\jeux'], diskSearchNetwork: true });
  assert.deepEqual(svc.settings.diskSearchFolders, ['D:\\Jeux', '/mnt/jeux', '\\\\NAS\\jeux']);
  assert.equal(svc.settings.diskSearchNetwork, true);
  await svc.saveSettings({ diskSearchFolders: Array.from({ length: 40 }, (_, i) => 'D:\\J' + i) });
  assert.equal(svc.settings.diskSearchFolders.length, 20);
  assert.equal(svc.settings.diskSearch, true, 'activé par défaut');
});

test('0.40.3 disques : disque trop long = jeux déjà trouvés gardés + avertissement dans le rapport', async () => {
  const d = tmp();
  for (let i = 0; i < 4; i++) { mk(d, 'Games/J' + i + '/goggame-' + (10 + i) + '.info', JSON.stringify({ gameId: String(10 + i), name: 'J' + i })); }
  let t = 0;
  const { svc } = await mkService([{ path: d, label: 'D:' }]);
  svc.diskFinder.now = () => (t += 8000);
  await svc._syncDiskSearch();
  assert.ok(svc.detect.disks.warnings.some(w => /limite de temps/.test(w)));
});

test('0.40.3 disques : la synchronisation complète passe par la recherche sur les disques (en dernier)', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'service.js'), 'utf8');
  const i = src.indexOf("_step('EA, Ubisoft, Rockstar…'");
  const j = src.indexOf("_step('Recherche sur les disques'");
  assert.ok(i > 0 && j > i);
});
