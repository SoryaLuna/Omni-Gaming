'use strict';
// 1.1 (Linux) : Heroic ouvert pour installer les jeux GOG / Epic / Amazon, Faugus Launcher lu et lancé, Lutris : Battle.net / Epic / itch.io.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const apps = require('../src/core/linuxapps');
const lg = require('../src/core/linuxgames');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-110-'));
const put = (root, rel, content) => { const p = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content)); return p; };
const exists = async p => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
const readFile = f => fs.promises.readFile(f, 'utf8');

// ---------- liens et programmes ----------

test('lien Heroic : Epic, GOG et Amazon seulement, identifiant contrôlé', () => {
  assert.equal(apps.heroicLink({ launcher: 'Epic', externalId: 'Ibis' }), 'heroic://launch?appName=Ibis&runner=legendary');
  assert.equal(apps.heroicLink({ launcher: 'GOG', externalId: 1207664643 }), 'heroic://launch?appName=1207664643&runner=gog');
  assert.equal(apps.heroicLink({ launcher: 'Amazon', externalId: 'amzn1.adg.product.abc-12' }), 'heroic://launch?appName=amzn1.adg.product.abc-12&runner=nile');
  assert.equal(apps.heroicLink({ launcher: 'Steam', externalId: '620' }), '');
  assert.equal(apps.heroicLink({ launcher: 'EA', externalId: 'x' }), '');
  assert.equal(apps.heroicLink({ launcher: 'GOG', externalId: '7&runner=sideload' }), '', 'pas d\'injection de paramètres');
  assert.equal(apps.heroicLink({ launcher: 'GOG', externalId: '' }), '');
  assert.equal(apps.heroicLink(null), '');
  assert.deepEqual(apps.faugusArgs('ab12-CD_3'), ['--game', 'ab12-CD_3']);
  assert.deepEqual(apps.faugusArgs('a b'), []);
  assert.deepEqual(apps.faugusArgs('--help'), [], 'un identifiant ne peut pas passer pour une option');
  assert.equal(lg.launchLink({ via: 'faugus', gameid: '-x' }), '');
});

test('environnement propre : les dossiers de l\'AppImage ne passent pas aux autres programmes', () => {
  const e = apps.cleanEnv({
    APPDIR: '/tmp/.mount_Omni1', APPIMAGE: '/home/u/Omni.AppImage', ARGV0: 'x', OWD: '/home/u',
    PATH: '/tmp/.mount_Omni1/usr/bin:/usr/bin:/bin', LD_LIBRARY_PATH: '/tmp/.mount_Omni1/usr/lib', XDG_DATA_DIRS: '/tmp/.mount_Omni1/usr/share:/usr/share',
    GSETTINGS_SCHEMA_DIR: '/tmp/.mount_Omni1/usr/share/glib-2.0/schemas', HOME: '/home/u'
  });
  assert.equal(e.PATH, '/usr/bin:/bin');
  assert.equal(e.LD_LIBRARY_PATH, undefined);
  assert.equal(e.XDG_DATA_DIRS, '/usr/share');
  assert.equal(e.GSETTINGS_SCHEMA_DIR, undefined);
  assert.equal(e.APPDIR, undefined); assert.equal(e.APPIMAGE, undefined);
  assert.equal(e.HOME, '/home/u');
  // hors AppImage : rien ne change
  assert.deepEqual(apps.cleanEnv({ PATH: '/usr/bin', HOME: '/h' }), { PATH: '/usr/bin', HOME: '/h' });
  // un dossier qui commence seulement pareil n'est pas un dossier de l'AppImage
  assert.equal(apps.cleanEnv({ APPDIR: '/tmp/a', PATH: '/tmp/ab/bin:/tmp/a/bin' }).PATH, '/tmp/ab/bin');
});

test('trouver Heroic : natif (PATH ou dossier habituel), sinon Flatpak, sinon rien', async () => {
  const home = tmp(); const bin = tmp();
  assert.equal(await apps.find('heroic', { home, env: { PATH: bin }, exists }), null);
  put(bin, 'heroic', '#!/bin/sh');
  const nat = await apps.find('heroic', { home, env: { PATH: bin + ':relatif' }, exists });
  assert.equal(nat.kind, 'natif'); assert.equal(nat.file, path.join(bin, 'heroic')); assert.deepEqual(nat.args, []);
  // Flatpak : le dossier de données de Heroic + la commande flatpak
  const home2 = tmp(); const bin2 = tmp();
  fs.mkdirSync(path.join(home2, '.var', 'app', 'com.heroicgameslauncher.hgl'), { recursive: true });
  assert.equal(await apps.find('heroic', { home: home2, env: { PATH: bin2 }, exists: async p => !/^\/(usr|run)\//.test(p) && exists(p) }), null, 'sans la commande flatpak');   // le vrai « flatpak » de la machine ne compte pas
  put(bin2, 'flatpak', '#!/bin/sh');
  const fp = await apps.find('heroic', { home: home2, env: { PATH: bin2 }, exists });
  assert.equal(fp.kind, 'flatpak'); assert.deepEqual(fp.args, ['run', 'com.heroicgameslauncher.hgl']);
  // l'environnement rendu est nettoyé
  const withApp = await apps.find('heroic', { home, env: { PATH: '/tmp/.mount_X/usr/bin:' + bin, APPDIR: '/tmp/.mount_X' }, exists });
  assert.equal(withApp.env.APPDIR, undefined);
  assert.equal(withApp.env.PATH, bin);
  // Faugus : natif et Flatpak
  const home3 = tmp(); const bin3 = tmp();
  put(bin3, 'faugus-launcher', '#!/bin/sh');
  assert.equal((await apps.find('faugus', { home: home3, env: { PATH: bin3 }, exists })).file, path.join(bin3, 'faugus-launcher'));
  assert.equal(await apps.find('inconnu', { home, env: {}, exists }), null);
});

// ---------- service : installer / mettre à jour via Heroic ----------

async function mkService(extra) {
  const dir = tmp();
  const calls = { spawn: [], open: [], logs: [] };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: m => calls.logs.push(m), emit: () => {},
    spawnDetached: async (file, args, cwd, env) => { calls.spawn.push({ file, args, cwd, env }); },
    openExternal: async uri => { calls.open.push(uri); },
    fileExists: async () => true
  }, extra || {}));
  await svc.init();
  return { svc, calls };
}
const HEROIC = { kind: 'natif', file: '/usr/bin/heroic', args: [], env: { PATH: '/usr/bin' } };
const addGame = (svc, src, title) => { lib.upsert(svc.library, Object.assign({ title: title || 'Jeu test' }, src), '2026-01-01'); const g = svc.library.games[svc.library.games.length - 1]; return { g, i: g.sources.length - 1 }; };

test('Linux : « Installer » un jeu GOG / Epic / Amazon ouvre Heroic sur ce jeu (pas le launcher officiel)', async () => {
  for (const [launcher, id] of [['GOG', '1207664643'], ['Epic', 'Ibis'], ['Amazon', 'amzn1.adg.product.x']]) {
    const { svc, calls } = await mkService({ linuxApps: { find: async () => HEROIC } });
    const { g, i } = addGame(svc, { launcher, externalId: id, installed: false, installUri: 'goggalaxy://openGameView/' + id });
    const r = await svc.launch(g.id, i, 'install');
    assert.equal(r.ok, true, launcher);
    assert.deepEqual(calls.open, [], 'le lien du launcher officiel n\'est pas ouvert');
    assert.equal(calls.spawn.length, 1);
    assert.equal(calls.spawn[0].file, '/usr/bin/heroic');
    assert.deepEqual(calls.spawn[0].args, [], '1.1.3 : Heroic est ouvert normalement (son lien d\'installation n\'affiche rien)');
    assert.equal(r.copy, 'Jeu test', 'le nom du jeu est rendu pour la recherche de Heroic');
    assert.deepEqual(calls.spawn[0].env, HEROIC.env, 'environnement propre transmis');
    assert.match(r.message, /Heroic s'ouvre/);
  }
});

test('Linux : Heroic en Flatpak = « flatpak run … », sans lien', async () => {
  const { svc, calls } = await mkService({ linuxApps: { find: async () => ({ kind: 'flatpak', file: '/usr/bin/flatpak', args: ['run', 'com.heroicgameslauncher.hgl'], env: {} }) } });
  const { g, i } = addGame(svc, { launcher: 'GOG', externalId: '5', installed: false, installUri: 'goggalaxy://openGameView/5' });
  await svc.launch(g.id, i, 'install');
  assert.deepEqual(calls.spawn[0].args, ['run', 'com.heroicgameslauncher.hgl']);
});

test('Linux : Heroic introuvable = l\'ouverture est demandée au système, avec un message clair ; une erreur de lancement est annoncée', async () => {
  const a = await mkService({ linuxApps: { find: async () => null } });
  const ga = addGame(a.svc, { launcher: 'Epic', externalId: 'Ibis', installed: false, installUri: 'com.epicgames.launcher://apps/x' });
  const r = await a.svc.launch(ga.g.id, ga.i, 'install');
  assert.equal(r.ok, true);
  assert.deepEqual(a.calls.open, ['heroic://ping']);
  assert.match(r.message, /Heroic/);
  assert.match(r.message, /pas installé/);
  const b = await mkService({ linuxApps: { find: async () => HEROIC }, spawnDetached: async () => { throw new Error('EACCES'); } });
  const gb = addGame(b.svc, { launcher: 'GOG', externalId: '9', installed: false, installUri: 'goggalaxy://openGameView/9' });
  const r2 = await b.svc.launch(gb.g.id, gb.i, 'install');
  assert.equal(r2.ok, false);
  assert.match(r2.message, /Heroic n'a pas pu s'ouvrir : EACCES/);
  // sans le dispositif de recherche de Heroic (il n'est branché que par main.js, sous Linux) : l'ancien comportement, le lien du launcher
  const c = await mkService();
  const gc = addGame(c.svc, { launcher: 'GOG', externalId: '9', installed: false, installUri: 'goggalaxy://openGameView/9' });
  assert.equal((await c.svc.launch(gc.g.id, gc.i, 'install')).ok, true);
  assert.deepEqual(c.calls.open, ['goggalaxy://openGameView/9']);
});

test('Linux : identifiant inhabituel = Heroic s\'ouvre quand même (seul le nom sert) ; « Mettre à jour » ouvre seulement Heroic', async () => {
  const { svc, calls } = await mkService({ linuxApps: { find: async () => HEROIC } });
  const a = addGame(svc, { launcher: 'GOG', externalId: 'a b', installed: false, installUri: 'goggalaxy://x' }, 'Un');
  const r = await svc.launch(a.g.id, a.i, 'install');
  assert.equal(r.ok, true);
  assert.equal(r.copy, 'Un');
  assert.deepEqual(calls.spawn[0].args, []);
  const b = addGame(svc, { launcher: 'Amazon', externalId: 'amzn1.adg.product.z', installed: true, detectedBy: 'heroic' }, 'Deux');
  const u = await svc.launch(b.g.id, b.i, 'update');
  assert.equal(u.ok, true);
  assert.deepEqual(calls.spawn[1].args, [], 'Heroic seul, sans lien');
  assert.match(u.message, /mise à jour/);
  // mise à jour d'un jeu non installé : pas de route Heroic
  const c = addGame(svc, { launcher: 'GOG', externalId: '3', installed: false }, 'Trois');
  const n = await svc.launch(c.g.id, c.i, 'update');
  assert.equal(n.ok, false);
  assert.equal(calls.spawn.length, 2, 'la mise à jour refusée ne lance rien');
});

test('Windows : rien ne change (le launcher officiel reçoit toujours son lien) ; Steam et EA non plus sous Linux', async () => {
  const w = await mkService({ platform: 'win32', linuxApps: { find: async () => { throw new Error('ne doit pas être appelé'); } } });
  const gw = addGame(w.svc, { launcher: 'GOG', externalId: '5', installed: false, installUri: 'goggalaxy://openGameView/5' });
  const r = await w.svc.launch(gw.g.id, gw.i, 'install');
  assert.equal(r.ok, true);
  assert.deepEqual(w.calls.open, ['goggalaxy://openGameView/5']);
  assert.equal(w.calls.spawn.length, 0);
  const l = await mkService({ linuxApps: { find: async () => HEROIC } });
  const st = addGame(l.svc, { launcher: 'Steam', externalId: '620', installed: false }, 'Portal 2');
  await l.svc.launch(st.g.id, st.i, 'install');
  assert.deepEqual(l.calls.open, ['steam://install/620']);
  assert.equal(l.calls.spawn.length, 0);
  // un jeu GOG déjà installé : « Installer » ne passe pas par Heroic
  const inst = addGame(l.svc, { launcher: 'GOG', externalId: '1', installed: true, installUri: 'goggalaxy://x' }, 'Installé');
  const r2 = await l.svc.launch(inst.g.id, inst.i, 'install');
  assert.equal(r2.ok, false);
  assert.equal(l.calls.spawn.length, 0);
});

// ---------- Faugus Launcher ----------

test('Faugus : games.json (nouvel emplacement, ancien, Flatpak) ; fichier du jeu absent écarté ; pas d\'identifiant = signalé', async () => {
  const home = tmp();
  const dir = path.join(home, 'Games', 'bnet'); fs.mkdirSync(dir, { recursive: true });
  const exe1 = put(dir, 'Overwatch.exe', 'x');
  const exe2 = put(path.join(home, 'Games', 'ea'), 'Apex.exe', 'x');
  put(home, '.local/share/faugus-launcher/games.json', [
    { gameid: 'ow-123', title: 'Overwatch 2', path: exe1, prefix: home + '/Faugus/ow', runner: 'GE-Proton' },
    { gameid: 'gone', title: 'Débranché', path: '/mnt/absent/x.exe' },
    { title: 'Sans identifiant', path: exe2 },
    { gameid: 'x', title: '', path: exe1 }
  ]);
  put(home, '.var/app/io.github.Faugus.faugus-launcher/config/faugus-launcher/games.json', [{ gameid: 'fp-1', title: 'Jeu Flatpak', path: exe2 }]);
  const r = await lg.readFaugus({ home, env: {}, exists, readFile });
  assert.equal(r.found, true);
  assert.deepEqual(r.games.map(g => g.title), ['Overwatch 2', 'Sans identifiant', 'Jeu Flatpak']);
  assert.equal(r.games[0].gameid, 'ow-123');
  assert.equal(r.games[0].installPath, dir);
  assert.equal(r.games[1].gameid, '');
  assert.ok(r.lines.some(l => /Débranché.*introuvable/.test(l)));
  assert.ok(r.lines.some(l => /Sans identifiant.*pas d'identifiant/.test(l)));
  assert.ok(r.lines.some(l => /flatpak \(ancien emplacement\)/.test(l)));
  // XDG_DATA_HOME respecté ; fichier abîmé = avertissement
  const data = tmp();
  put(data, 'faugus-launcher/games.json', '{ pas du json');
  const bad = await lg.readFaugus({ home: tmp(), env: { XDG_DATA_HOME: data }, exists, readFile });
  assert.equal(bad.found, true); assert.equal(bad.warnings.length, 1); assert.equal(bad.games.length, 0);
  // Faugus absent : une ligne claire
  const none = await lg.readFaugus({ home: tmp(), env: {}, exists, readFile });
  assert.equal(none.found, false);
  assert.match(none.lines[0], /Faugus Launcher : aucun fichier games\.json/);
  // détection globale : Heroic, Lutris et Faugus ensemble
  const all = await lg.detect({ home, env: {}, exists, readFile });
  assert.equal(all.games.filter(g => g.via === 'faugus').length, 3);
});

test('Faugus : relié par le titre à EA / Battle.net (jamais à Steam), lien interne « faugus:run/… », lancement par library.launchCommand', () => {
  const L = { games: [
    { id: 'o', title: 'Overwatch 2', sources: [{ launcher: 'Battle.net', externalId: 'Pro' }] },
    { id: 'a', title: 'Apex Legends', sources: [{ launcher: 'EA', externalId: 'o-1' }, { launcher: 'Steam', externalId: '1172470' }] },
    { id: 's', title: 'Portal 2', sources: [{ launcher: 'Steam', externalId: '620' }] }
  ] };
  const m = lg.match({ via: 'faugus', gameid: 'ow-123', title: 'Overwatch 2' }, L);
  assert.equal(m.src.launcher, 'Battle.net'); assert.equal(m.how, 'titre');
  assert.equal(lg.match({ via: 'faugus', gameid: 'p', title: 'Apex Legends' }, L).src.launcher, 'EA');
  assert.equal(lg.match({ via: 'faugus', gameid: 'p', title: 'Portal 2' }, L), null);
  assert.equal(lg.launchLink({ via: 'faugus', gameid: 'ow-123' }), 'faugus:run/ow-123');
  assert.equal(lg.launchLink({ via: 'faugus', gameid: '' }), '');
  assert.equal(lg.launchLink({ via: 'faugus', gameid: 'a;b' }), '');
  const src = { launcher: 'Battle.net', installed: true, detectedBy: 'faugus', altLaunchUri: 'faugus:run/ow-123', installUri: 'battlenet://Pro' };
  assert.deepEqual(lib.launchCommand(src, 'play'), { type: 'faugus', gameid: 'ow-123' });
  assert.equal(lib.launchCommand(Object.assign({}, src, { altLaunchUri: 'faugus:run/a;b' }), 'play'), null);
  assert.equal(lib.launchCommand(Object.assign({}, src, { installed: false }), 'play'), null);
  assert.equal(lib.launchCommand(Object.assign({}, src, { detectedBy: 'launcher-scan' }), 'play'), null, 'seulement quand c\'est Faugus qui a vu le jeu');
});

test('service : un jeu Battle.net / EA installé par Faugus passe à « installé » et se lance avec « Jouer »', async () => {
  const detect = {
    lines: [], warnings: [],
    games: [
      { via: 'faugus', gameid: 'ow-123', title: 'Overwatch 2', installPath: '/home/x/Games/bnet', executable: '/home/x/Games/bnet/Overwatch.exe' },
      { via: 'faugus', gameid: 'ap-1', title: 'Apex Legends', installPath: '/home/x/Games/ea', executable: '/home/x/Games/ea/Apex.exe' },
      { via: 'faugus', gameid: 'zz', title: 'Pas dans la bibliothèque', installPath: '/home/x/Games/zz', executable: '/home/x/Games/zz/z.exe' }
    ]
  };
  const faugusBin = { kind: 'natif', file: '/usr/bin/faugus-launcher', args: [], env: { HOME: '/home/x' } };
  const asked = [];
  const { svc, calls } = await mkService({ linuxDetect: async () => detect, linuxApps: { find: async n => { asked.push(n); return faugusBin; } } });
  const ow = addGame(svc, { launcher: 'Battle.net', externalId: 'Pro', installed: false, installUri: 'battlenet://Pro' }, 'Overwatch 2');
  const ap = addGame(svc, { launcher: 'EA', externalId: 'o-1', installed: false, installUri: 'origin2://library/open' }, 'Apex Legends');
  const r = await svc._syncLinuxLaunchers();
  assert.equal(r.ok, true);
  assert.match(r.message, /Heroic \/ Lutris \/ Faugus : 2 jeu\(x\) installé\(s\) retrouvé\(s\)/);
  const s1 = ow.g.sources[0]; const s2 = ap.g.sources[0];
  assert.equal(s1.installed, true); assert.equal(s1.detectedBy, 'faugus'); assert.equal(s1.altLaunchUri, 'faugus:run/ow-123');
  assert.equal(s1.installPath, '/home/x/Games/bnet');
  assert.equal(s2.installed, true);
  assert.deepEqual(svc.detect.linux.notInLibrary.map(n => n.title), ['Pas dans la bibliothèque']);
  assert.match(svc.detectionReport().text, /\[Battle\.net\] Overwatch 2 — lu dans Faugus Launcher/);
  // Jouer : « faugus-launcher --game ow-123 » avec l'environnement propre
  const p = await svc.launch(ow.g.id, 0, 'play');
  assert.equal(p.ok, true);
  assert.deepEqual(asked, ['faugus']);
  assert.equal(calls.spawn[0].file, '/usr/bin/faugus-launcher');
  assert.deepEqual(calls.spawn[0].args, ['--game', 'ow-123']);
  assert.deepEqual(calls.spawn[0].env, faugusBin.env);
  assert.deepEqual(calls.open, []);
  assert.ok(ow.g.lastLaunchedAt);
  // Faugus introuvable au moment de jouer : message clair, pas de « dernier lancement »
  svc.linuxApps = { find: async () => null };
  const q = await svc.launch(ap.g.id, 0, 'play');
  assert.equal(q.ok, false);
  assert.match(q.message, /Faugus Launcher est introuvable/);
  assert.ok(!ap.g.lastLaunchedAt);
  // Faugus (Flatpak)
  svc.linuxApps = { find: async () => ({ kind: 'flatpak', file: '/usr/bin/flatpak', args: ['run', 'io.github.Faugus.faugus-launcher'], env: {} }) };
  await svc.launch(ap.g.id, 0, 'play');
  assert.deepEqual(calls.spawn[1].args, ['run', 'io.github.Faugus.faugus-launcher', '--game', 'ap-1']);
});

test('service : un jeu vu par Heroic ET Faugus garde le premier ; un jeu désormais sans identifiant perd son ancien lien', async () => {
  const detect = { lines: [], warnings: [], games: [
    { via: 'heroic', runner: 'gog', appName: '7', title: 'Alpha', installPath: '/x/Alpha' },
    { via: 'faugus', gameid: 'f7', title: 'Alpha', installPath: '/y/Alpha', executable: '/y/Alpha/a.exe' }
  ] };
  const { svc } = await mkService({ linuxDetect: async () => detect });
  const a = addGame(svc, { launcher: 'GOG', externalId: '7', installed: false }, 'Alpha');
  await svc._syncLinuxLaunchers();
  const s = a.g.sources[0];
  assert.equal(s.detectedBy, 'heroic');
  assert.equal(s.altLaunchUri, 'heroic://launch?appName=7&runner=gog');
  assert.equal(s.installPath, '/x/Alpha');
  // plus tard, seul Faugus (sans identifiant) voit le jeu : l'ancien lien Heroic ne reste pas
  detect.games = [{ via: 'faugus', gameid: '', title: 'Alpha', installPath: '/y/Alpha', executable: '/y/Alpha/a.exe' }];
  await svc._syncLinuxLaunchers();
  assert.equal(s.detectedBy, 'faugus');
  assert.equal(s.altLaunchUri, undefined);
});

// ---------- Lutris ----------

test('Lutris : Battle.net, Epic (egs) et itch.io sont reconnus par leur service', () => {
  const L = { games: [
    { id: 'o', title: 'Overwatch 2', sources: [{ launcher: 'Battle.net', externalId: 'Pro' }] },
    { id: 'f', title: 'Fortnite', sources: [{ launcher: 'Epic', externalId: 'Fortnite' }] },
    { id: 'i', title: 'Celeste', sources: [{ launcher: 'itch.io', externalId: '55' }] }
  ] };
  assert.equal(lg.match({ via: 'lutris', service: 'battlenet', serviceId: 'pro', title: 'Overwatch 2' }, L).src.launcher, 'Battle.net');
  assert.equal(lg.match({ via: 'lutris', service: 'egs', serviceId: 'zzz', title: 'Fortnite' }, L).src.launcher, 'Epic');
  assert.equal(lg.match({ via: 'lutris', service: 'itchio', serviceId: '55', title: 'x' }, L).how, 'identifiant');
  assert.equal(lg.match({ via: 'lutris', service: 'battlenet', serviceId: 'pro', title: 'Fortnite' }, L), null, 'un jeu Battle.net de Lutris n\'est pas relié à un jeu Epic');
});

test('Battle.net / EA vus par Lutris : le bouton « Jouer » est possible (lien de Lutris)', async () => {
  const detect = { lines: [], warnings: [], games: [{ via: 'lutris', id: 21, title: 'Overwatch 2', runner: 'wine', service: 'battlenet', serviceId: 'Pro', installPath: '/home/x/Games/ow' }] };
  const { svc, calls } = await mkService({ linuxDetect: async () => detect });
  const ow = addGame(svc, { launcher: 'Battle.net', externalId: 'Pro', installed: false, installUri: 'battlenet://Pro' }, 'Overwatch 2');
  await svc._syncLinuxLaunchers();
  const s = ow.g.sources[0];
  assert.deepEqual(lib.launchCommand(s, 'play'), { type: 'uri', uri: 'lutris:rungameid/21' });
  assert.equal((await svc.launch(ow.g.id, 0, 'play')).ok, true);
  assert.deepEqual(calls.open, ['lutris:rungameid/21']);
});

// ---------- interface ----------

test('interface : le bouton « Jouer » existe pour un jeu vu par Heroic / Lutris / Faugus même sans lien du launcher d\'origine', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  assert.match(app, /const viaLinuxLauncher = \(src\) => !!src\.altLaunchUri && \(src\.detectedBy === 'heroic' \|\| src\.detectedBy === 'lutris' \|\| src\.detectedBy === 'faugus'\)/);
  assert.match(app, /const canLaunch = \(src\) => !!\(src\.installed && \(steamId\(src\) \|\| src\.exe \|\| src\.launchUri \|\| src\.legendaryApp \|\| viaLinuxLauncher\(src\)\)\)/);
  assert.match(app, /'faugus': 'Faugus Launcher'/);
});

test('branchements : main.js (linuxApps seulement sous Linux, environnement propre), journal et aucune écriture dans Heroic / Faugus', () => {
  const root = path.join(__dirname, '..', 'src');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.match(main, /linuxApps: process\.platform === 'linux'/);
  assert.match(main, /function spawnDetached\(exe, args, cwd, env\)/);
  const code = fs.readFileSync(path.join(root, 'core', 'linuxapps.js'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/writeFile|appendFile|unlink|\.rename|rmdir|\.rm\(|mkdir|copyFile|spawn|child_process|exec\(/.test(code), 'linuxapps.js ne lance rien lui-même et n\'écrit rien');
  const g = fs.readFileSync(path.join(root, 'core', 'linuxgames.js'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/writeFile|appendFile|unlink|\.rename|rmdir|\.rm\(|mkdir|copyFile|spawn|child_process/.test(g), 'lecture seule');
});

test('Panorama : la position de la liste de gauche est retenue en quittant la bibliothèque et rétablie au retour d\'une fiche', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  assert.match(app, /S\.libListScroll = pl \? pl\.scrollTop : 0;/);
  assert.match(app, /if \(backToLibrary && S\.libListScroll > 0\) \{[\s\S]{0,120}pl\.scrollTop = S\.libListScroll;/);
});
