'use strict';
// 1.1.2 : la bibliothèque se met à jour toute seule après un téléchargement ou une installation (retour : « il ne s'affiche pas comme installé »).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { PENDING_MAX_MS, WATCH_MAX_MS } = require('../src/core/service-watch');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const acf = (flags, id, name) => '"AppState"\n{\n\t"appid"\t\t"' + (id || '620') + '"\n\t"name"\t\t"' + (name === undefined ? 'Portal 2' : name) + '"\n\t"StateFlags"\t\t"' + flags + '"\n\t"installdir"\t\t"Portal 2"\n\t"SizeOnDisk"\t\t"1000"\n}\n';

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-i112-'));
  const steamDir = path.join(dir, 'Steam');
  await fsp.mkdir(path.join(steamDir, 'steamapps'), { recursive: true });
  const state = { events: [], logs: [], now: 1000000, dir, steamDir, opened: [] };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({ steamDir })),
    platform: 'win32', log: m => state.logs.push(m), emit: (c, p) => state.events.push([c, p]), clock: () => state.now,
    openExternal: async u => { state.opened.push(u); }, spawnDetached: async () => {}
  }, extra));
  await svc.init();
  return { svc, state };
}
function add(svc, launcher, externalId, title, more) {
  lib.upsert(svc.library, Object.assign({ title, launcher, externalId, installUri: launcher === 'Steam' ? 'steam://install/' + externalId : 'x://' + externalId }, more || {}), '2026-01-01T00:00:00.000Z');
  return svc.library.games.find(g => g.title === title);
}
const libraryEvents = s => s.events.filter(e => e[0] === 'library' && e[1] && e[1].reason === 'install').length;
const manifest = (s, text) => fsp.writeFile(path.join(s.steamDir, 'steamapps', 'appmanifest_620.acf'), text);

test('1.1.2 téléchargement pas encore retrouvé : noté, réessayé, puis « installé » sans « Synchroniser »', async () => {
  const listed = [];
  const { svc, state } = await makeService({ epic: { legendary: { installed: async () => listed } } });
  const g = add(svc, 'Epic', 'app1', 'Jeu Epic');
  const job = { gameId: g.id, launcher: 'Epic', appId: 'app1', base: 'G:\\Omni Games\\Epic' };
  const r = await svc._installFinished(job);
  assert.match(r.warning, /réessaie tout seul/);
  assert.equal(g.sources[0].installed, false);
  assert.ok(g.sources[0].omniPending);
  assert.equal(await svc.checkPendingInstalls(), 0, 'toujours pas listé');
  listed.push({ appName: 'app1', title: 'Jeu Epic', installPath: 'G:\\Omni Games\\Epic\\Jeu', installSize: 5 });
  assert.equal(await svc.checkPendingInstalls(), 1);
  assert.equal(g.sources[0].installed, true);
  assert.equal(g.sources[0].legendaryApp, 'app1');
  assert.equal(g.sources[0].omniPending, undefined);
  assert.equal(libraryEvents(state), 1, 'l\'interface est prévenue');
  const saved = JSON.parse(await fsp.readFile(path.join(state.dir, 'lib.json'), 'utf8'));
  assert.equal(saved.games[0].sources[0].installed, true, 'enregistré');
});

test('1.1.2 attente abandonnée après sept jours, et gardée après un redémarrage avant cela', async () => {
  const { svc, state } = await makeService({ epic: { legendary: { installed: async () => [] } } });
  const g = add(svc, 'Epic', 'app1', 'Jeu Epic');
  await svc._installFinished({ gameId: g.id, launcher: 'Epic', appId: 'app1' });
  const saved = JSON.parse(await fsp.readFile(path.join(state.dir, 'lib.json'), 'utf8'));
  assert.ok(saved.games[0].sources[0].omniPending, 'gardé sur le disque');
  state.now += PENDING_MAX_MS + 1;
  await svc.checkPendingInstalls();
  assert.equal(g.sources[0].omniPending, undefined);
});

test('1.1.2 Steam : téléchargé dans une bibliothèque que Steam ne liste pas = « installé » quand même, et la synchronisation ne l\'efface pas', async () => {
  const { svc, state } = await makeService();
  const g = add(svc, 'Steam', '620', 'Portal 2');
  const library = path.join(state.dir, 'Autre');
  await fsp.mkdir(path.join(library, 'steamapps'), { recursive: true });
  await fsp.writeFile(path.join(library, 'steamapps', 'appmanifest_620.acf'), acf(4));
  const r = await svc._installFinished({ gameId: g.id, launcher: 'Steam', appId: '620', library });
  assert.match(r.message, /est installé/);
  assert.equal(g.sources[0].installed, true);
  assert.equal(g.sources[0].manifestOnly, library);
  await svc.syncSteam();
  assert.equal(g.sources[0].installed, true, 'la synchronisation garde le jeu');
  await svc._verifyOmniInstalls();
  assert.equal(g.sources[0].installed, true);
  await fsp.rm(path.join(library, 'steamapps', 'appmanifest_620.acf'));
  await svc._verifyOmniInstalls();
  assert.equal(g.sources[0].installed, false, 'fiche disparue : de nouveau « à installer »');
  assert.equal(g.sources[0].manifestOnly, undefined);
});

test('1.1.2 installation par le launcher Steam : surveillée, puis détectée toute seule', async () => {
  const { svc, state } = await makeService();
  const g = add(svc, 'Steam', '620', 'Portal 2');
  const r = await svc.launch(g.id, 0, 'install');
  assert.equal(r.ok, true);
  assert.equal(svc.watchedInstalls.size, 1);
  await manifest(state, acf(1026));   // en cours de téléchargement
  assert.equal(await svc.checkPendingInstalls(), 0);
  await manifest(state, acf(4));
  assert.equal(await svc.checkPendingInstalls(), 1);
  assert.equal(g.sources[0].installed, true);
  assert.equal(svc.watchedInstalls.size, 0);
  assert.equal(libraryEvents(state), 1);
});

test('1.1.2 installation par Epic ou par un autre launcher : détectée sans synchronisation ; la surveillance s\'arrête après douze heures', async () => {
  const found = { epic: [], gog: [] };
  const { svc, state } = await makeService({
    epic: { readInstalled: async () => ({ found: true, games: found.epic }) },
    launchers: { scan: async () => ({ launchers: { GOG: { ok: true, games: found.gog } } }) }
  });
  const e = add(svc, 'Epic', 'appE', 'Jeu Epic');
  const o = add(svc, 'GOG', '12', 'Jeu GOG');
  const u = add(svc, 'Ubisoft', '7', 'Jamais installé');
  svc._watchInstall(e, e.sources[0]);
  svc._watchInstall(o, o.sources[0]);
  svc._watchInstall(u, u.sources[0]);
  found.epic.push({ appName: 'appE', installPath: 'C:\\Epic\\Jeu', launchUri: 'com.epicgames.launcher://apps/appE' });
  found.gog.push({ externalId: '12', installPath: 'C:\\GOG\\Jeu', exe: 'C:\\GOG\\Jeu\\jeu.exe' });
  assert.equal(await svc.checkPendingInstalls(), 2);
  assert.equal(e.sources[0].installed, true);
  assert.equal(o.sources[0].exe, 'C:\\GOG\\Jeu\\jeu.exe');
  assert.equal(u.sources[0].installed, false);
  assert.equal(svc.watchedInstalls.size, 1);
  state.now += WATCH_MAX_MS + 1;
  await svc.checkPendingInstalls();
  assert.equal(svc.watchedInstalls.size, 0);
});

test('1.1.2 téléchargement Steam qui se termine : la fiche passe à « installé » au relevé suivant', async () => {
  const { svc, state } = await makeService();
  const g = add(svc, 'Steam', '620', 'Portal 2');
  await manifest(state, acf(1026) .replace('"SizeOnDisk"\t\t"1000"', '"SizeOnDisk"\t\t"0"\n\t"BytesToDownload"\t\t"100"\n\t"BytesDownloaded"\t\t"10"'));
  await svc.pollSteamDownloads();
  assert.equal(svc.steamDl.items.length, 1, 'le téléchargement est suivi');
  await manifest(state, acf(4));
  state.now += 3000;
  await svc.pollSteamDownloads();
  assert.equal(g.sources[0].installed, true);
  assert.equal(libraryEvents(state), 1);
});

test('1.1.2 câblage : la surveillance démarre avec Omni, reprend au retour sur la fenêtre et s\'arrête à la fermeture', () => {
  const main = read('src/main.js');
  for (const bit of ['service.startInstallWatch()', 'service.stopInstallWatch()', 'service.checkPendingInstalls()']) assert.ok(main.includes(bit), bit);
});
