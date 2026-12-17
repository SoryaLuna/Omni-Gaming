'use strict';
// 0.40.3 : détection Linux (Heroic natif et Flatpak, Lutris, deuxième fichier de bibliothèques Steam, disques montés), sur de faux dossiers personnels.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const lg = require('../src/core/linuxgames');
const lib = require('../src/core/library');
const steam = require('../src/core/steam');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-lnx-'));
const put = (root, rel, content) => { const p = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content)); return p; };
const exists = async p => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
const readFile = f => fs.promises.readFile(f, 'utf8');

test('Heroic natif : jeux Epic (Legendary) installés, extensions (DLC) écartées, dossier absent écarté', async () => {
  const home = tmp();
  const g1 = path.join(home, 'Games', 'Heroic', 'Wonderlands');
  const g2 = path.join(home, 'Games', 'Heroic', 'Dlc');
  fs.mkdirSync(g1, { recursive: true }); fs.mkdirSync(g2, { recursive: true });
  put(home, '.config/heroic/legendaryConfig/legendary/installed.json', {
    Ibis: { app_name: 'Ibis', title: 'Tiny Tina\'s Wonderlands', install_path: g1, is_dlc: false },
    Dlc1: { app_name: 'Dlc1', title: 'Pack', install_path: g2, is_dlc: true },
    Gone: { app_name: 'Gone', title: 'Débranché', install_path: '/mnt/disque-absent/Gone', is_dlc: false }
  });
  const r = await lg.readHeroic({ home, env: {}, exists, readFile });
  assert.equal(r.found, true);
  assert.deepEqual(r.games.map(g => g.appName), ['Ibis']);
  assert.ok(r.lines.some(l => /Débranché.*introuvable/.test(l)));
});

test('Heroic Flatpak : lu aussi, avec GOG et Amazon (formats tolérants)', async () => {
  const home = tmp();
  const base = '.var/app/com.heroicgameslauncher.hgl/config/heroic';
  const a = path.join(home, 'Games', 'Heroic', 'Witcher'); fs.mkdirSync(a, { recursive: true });
  const b = path.join(home, 'Games', 'Heroic', 'Cult'); fs.mkdirSync(b, { recursive: true });
  put(home, base + '/gog_store/installed.json', { installed: [{ appName: '1207664643', install_path: a, platform: 'windows' }] });
  put(home, base + '/nile_config/nile/installed.json', [{ id: 'amzn1.adg.product.abc', path: b, version: '1' }]);
  const r = await lg.readHeroic({ home, env: {}, exists, readFile });
  assert.deepEqual(r.games.map(g => g.runner + ':' + g.appName).sort(), ['gog:1207664643', 'nile:amzn1.adg.product.abc']);
  assert.ok(r.dirs[0].includes('.var/app/com.heroicgameslauncher.hgl'));
});

test('Heroic : XDG_CONFIG_HOME est respecté ; fichier abîmé = avertissement, pas de plantage ; Heroic absent = une ligne claire', async () => {
  const home = tmp(); const cfg = tmp();
  put(cfg, 'heroic/legendaryConfig/legendary/installed.json', '{ pas du json');
  const r = await lg.readHeroic({ home, env: { XDG_CONFIG_HOME: cfg }, exists, readFile });
  assert.equal(r.found, true);
  assert.equal(r.games.length, 0);
  assert.ok(r.warnings.length === 1);
  const none = await lg.readHeroic({ home: tmp(), env: {}, exists, readFile });
  assert.equal(none.found, false);
  assert.match(none.lines[0], /Heroic : non installé/);
});

test('Lutris : « lutris -o -j », jeux Steam et entrées sans dossier ignorés, repli sur Flatpak', async () => {
  const home = tmp();
  const dir = path.join(home, 'Games', 'cyber'); fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(home, '.local', 'share', 'lutris'), { recursive: true });
  const list = [
    { id: 4, slug: 'cyberpunk', name: 'Cyberpunk 2077', runner: 'wine', service: 'gog', service_id: '1423049311', directory: dir },
    { id: 5, slug: 'portal', name: 'Portal', runner: 'steam', directory: dir },
    { id: 6, slug: 'vide', name: 'Sans dossier', runner: 'linux', directory: '' },
    { id: 7, slug: 'parti', name: 'Parti', runner: 'wine', directory: '/mnt/absent/x' }
  ];
  const calls = [];
  const exec = async (cmd, args) => { calls.push(cmd); return cmd === 'lutris' ? { code: -1, error: 'ENOENT', stdout: '' } : { code: 0, stdout: 'avertissement\n' + JSON.stringify(list) + '\n' }; };
  const r = await lg.readLutris({ home, env: {}, exists, exec });
  assert.deepEqual(calls, ['lutris', 'flatpak']);
  assert.deepEqual(r.games.map(g => g.title), ['Cyberpunk 2077']);
  assert.equal(lg.launchLink(r.games[0]), 'lutris:rungameid/4');
  assert.ok(r.lines.some(l => /Parti.*introuvable/.test(l)));
  // Lutris absent : la commande n'est même pas lancée
  const none = await lg.readLutris({ home: tmp(), env: {}, exists, exec: async () => { throw new Error('ne doit pas être appelé'); } });
  assert.equal(none.found, false);
});

test('liens de lancement : valides et sans injection', () => {
  assert.equal(lg.launchLink({ via: 'heroic', runner: 'legendary', appName: 'Ibis' }), 'heroic://launch?appName=Ibis&runner=legendary');
  assert.equal(lg.launchLink({ via: 'heroic', runner: 'gog', appName: 'a b&c' }), '');
  assert.equal(lg.launchLink({ via: 'lutris', id: 12 }), 'lutris:rungameid/12');
  assert.equal(lg.launchLink({ via: 'lutris', id: '12;rm' }), '');
});

test('relier un jeu de Heroic / Lutris à la bibliothèque : identifiant, titre ; jamais à une source Steam', () => {
  const L = { games: [
    { id: 'e', title: 'Tiny Tina\'s Wonderlands', sources: [{ launcher: 'Steam', externalId: '1' }, { launcher: 'Epic', externalId: 'Ibis' }] },
    { id: 'g', title: 'Cyberpunk 2077', sources: [{ launcher: 'GOG', externalId: '1423049311' }] },
    { id: 's', title: 'Portal 2', sources: [{ launcher: 'Steam', externalId: '620' }] }
  ] };
  assert.equal(lg.match({ via: 'heroic', runner: 'legendary', appName: 'Ibis', title: '' }, L).src.launcher, 'Epic');
  assert.equal(lg.match({ via: 'lutris', service: 'gog', serviceId: '1423049311', title: 'x' }, L).how, 'identifiant');
  assert.equal(lg.match({ via: 'lutris', service: '', title: 'Cyberpunk 2077', runner: 'wine' }, L).how, 'titre');
  assert.equal(lg.match({ via: 'lutris', service: '', title: 'Portal 2', runner: 'wine' }, L), null, 'une copie de Lutris ne rend pas « installé » un jeu Steam');
  assert.equal(lg.match({ via: 'heroic', runner: 'sideload', appName: 'zz', title: 'Inconnu' }, L), null);
});

test('lancement : un jeu vu par Heroic / Lutris se lance par leur lien, seulement s\'il est installé', () => {
  const src = { launcher: 'Epic', installed: true, detectedBy: 'heroic', altLaunchUri: 'heroic://launch?appName=Ibis&runner=legendary', launchUri: 'com.epicgames.launcher://apps/a%3Ab%3AIbis?action=launch' };
  assert.deepEqual(lib.launchCommand(src, 'play'), { type: 'uri', uri: src.altLaunchUri });
  assert.equal(lib.launchCommand(Object.assign({}, src, { installed: false }), 'play').uri, src.launchUri);
  assert.deepEqual(lib.launchCommand({ launcher: 'GOG', installed: true, detectedBy: 'lutris', altLaunchUri: 'lutris:rungameid/4' }, 'play'), { type: 'uri', uri: 'lutris:rungameid/4' });
  assert.equal(lib.launchCommand({ launcher: 'GOG', installed: true, detectedBy: 'lutris', altLaunchUri: 'lutris:rungameid/4;x' }, 'play'), null);
  assert.equal(lib.launchCommand({ launcher: 'GOG', installed: true, detectedBy: 'launcher-scan', altLaunchUri: 'lutris:rungameid/4' }, 'play'), null, 'seulement quand c\'est Heroic ou Lutris qui a vu le jeu');
  assert.ok(lib.LAUNCH_PROTOCOLS.includes('heroic:') && lib.LAUNCH_PROTOCOLS.includes('lutris:'));
});

test('Steam : les deux fichiers libraryfolders.vdf sont lus', async () => {
  const dir = tmp();
  put(dir, 'steamapps/libraryfolders.vdf', '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"' + dir + '"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"/mnt/jeux/SteamA"\n\t}\n}\n');
  put(dir, 'config/libraryfolders.vdf', '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"' + dir + '"\n\t}\n\t"2"\n\t{\n\t\t"path"\t\t"/run/media/u/SteamB"\n\t}\n}\n');
  const libs = await steam.readLibraryFolders(dir);
  assert.deepEqual(libs, [dir, '/mnt/jeux/SteamA', '/run/media/u/SteamB']);
  // un seul des deux fichiers : pas de problème
  const d2 = tmp();
  put(d2, 'config/libraryfolders.vdf', '"libraryfolders"\n{\n\t"1"\n\t{\n\t\t"path"\t\t"/mnt/x"\n\t}\n}\n');
  assert.deepEqual(await steam.readLibraryFolders(d2), [d2, '/mnt/x']);
});

async function mkService(detectResult) {
  const dir = tmp();
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: () => {}, emit: () => {},
    linuxDetect: async () => detectResult
  });
  await svc.init();
  return svc;
}

test('service : un jeu installé par Heroic passe à « installé », se lance par Heroic ; un jeu inconnu est signalé sans être ajouté', async () => {
  const svc = await mkService({
    lines: ['Heroic (natif) : /home/x/.config/heroic'], warnings: [],
    games: [
      { via: 'heroic', runner: 'legendary', appName: 'Ibis', title: 'Tiny Tina\'s Wonderlands', installPath: '/home/x/Games/Heroic/Wonderlands' },
      { via: 'lutris', id: 9, title: 'Jeu Inconnu', runner: 'wine', service: '', serviceId: '', installPath: '/home/x/Games/inconnu' }
    ]
  });
  lib.upsert(svc.library, { title: 'Tiny Tina\'s Wonderlands', launcher: 'Epic', externalId: 'Ibis', installed: false, launchUri: 'com.epicgames.launcher://apps/a%3Ab%3AIbis?action=launch' }, '2026-01-01');
  const r = await svc._syncLinuxLaunchers();
  assert.equal(r.ok, true);
  const s = svc.library.games[0].sources[0];
  assert.equal(s.installed, true);
  assert.equal(s.detectedBy, 'heroic');
  assert.equal(s.installPath, '/home/x/Games/Heroic/Wonderlands');
  assert.deepEqual(lib.launchCommand(s, 'play'), { type: 'uri', uri: 'heroic://launch?appName=Ibis&runner=legendary' });
  assert.equal(svc.library.games.length, 1);
  assert.deepEqual(svc.detect.linux.notInLibrary.map(n => n.title), ['Jeu Inconnu']);
  const txt = svc.detectionReport().text;
  assert.match(txt, /LINUX\n {2}Heroic \(natif\)/);
  assert.match(txt, /Installé dans Lutris mais pas dans ta bibliothèque : Jeu Inconnu/);
  assert.match(txt, /\[Epic\] Tiny Tina's Wonderlands — lu dans Heroic/);
});

test('service : un jeu déjà installé par son launcher n\'est pas modifié ; hors Linux, rien ne se passe', async () => {
  const svc = await mkService({ lines: [], warnings: [], games: [{ via: 'heroic', runner: 'gog', appName: '7', title: 'Alpha', installPath: '/x/Alpha' }] });
  lib.upsert(svc.library, { title: 'Alpha', launcher: 'GOG', externalId: '7', installed: true, installPath: '/ailleurs/Alpha', detectedBy: 'launcher-scan' }, '2026-01-01');
  await svc._syncLinuxLaunchers();
  const s = svc.library.games[0].sources[0];
  assert.equal(s.detectedBy, 'launcher-scan');
  assert.equal(s.installPath, '/ailleurs/Alpha');
  assert.equal(s.altLaunchUri, undefined);
  svc.platform = 'win32';
  assert.equal((await svc._syncLinuxLaunchers()).skipped, true);
});

test('Linux : les disques montés à part sont examinés, pas « / », et la liste « avec les dossiers ajoutés » suit les réglages', () => {
  const ds = require('../src/core/diskscan');
  const disks = [{ mount: '/', kind: 'fixed' }, { mount: '/mnt/jeux', kind: 'fixed' }, { mount: '/run/media/marie/SSD', kind: 'fixed' }, { mount: '/boot', kind: 'fixed' }];
  const r = ds.pickRoots({ platform: 'linux', disks, home: '/home/marie', exists: p => p === '/home/marie/Jeux', extra: ['/data/jeux'] });
  assert.deepEqual(r.map(x => x.path), ['/mnt/jeux', '/run/media/marie/SSD', '/home/marie/Jeux', '/data/jeux']);
});

test('branchements : preload, main (linuxDetect, Linux seulement), étape de synchronisation', () => {
  const root = path.join(__dirname, '..', 'src');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.match(main, /linuxDetect: process\.platform === 'linux'/);
  const svc = fs.readFileSync(path.join(root, 'core', 'service.js'), 'utf8');
  assert.ok(svc.indexOf("_step('Heroic, Lutris et Faugus (Linux)'") > svc.indexOf("_step('EA, Ubisoft, Rockstar…'") && svc.indexOf("_step('Heroic, Lutris et Faugus (Linux)'") < svc.indexOf("_step('Recherche sur les disques'"));
  const src = fs.readFileSync(path.join(root, 'core', 'linuxgames.js'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/writeFile|appendFile|unlink|\.rename|rmdir|\.rm\(|mkdir|copyFile|spawn|child_process/.test(src), 'lecture seule');
});
