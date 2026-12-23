'use strict';
// 1.1.3, lot 5d : recherche automatique ou manuelle par launcher, anciens dossiers, amis Steam.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const choice = require('../src/core/detectchoice');
const oldfolders = require('../src/core/oldfolders');
const datadir = require('../src/core/datadir');
const friends = require('../src/core/steamfriends');

const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'omni-5d-'));
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const game = (id, title, sources, extra) => Object.assign({ id, key: title.toLowerCase(), title, sources }, extra || {});
const sample = () => [
  game('a', 'Alpha', [{ launcher: 'Epic', externalId: 'ea1', installed: true }], { favorite: true, note: 'à finir' }),
  game('b', 'Beta', [{ launcher: 'Epic', externalId: 'ea2' }, { launcher: 'Steam', externalId: '10' }]),
  game('c', 'Gamma', [{ launcher: 'Epic', exe: 'C:/jeux/gamma.exe' }]),
  game('d', 'Delta', [{ launcher: 'GOG', externalId: '7' }])
];

async function makeService(extra) {
  const dir = await tmp();
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: () => {}, emit: () => {}, fileExists: async () => true, openExternal: async () => {}, spawnDetached: async () => {},
    fetchImpl: async () => { throw new Error('pas de réseau'); }
  }, extra || {}));
  await svc.init();
  svc.library.games.push(...sample().map(g => lib.recompute(g)));
  return { svc, dir };
}

test('détection : seuls les jeux trouvés tout seuls sont mis de côté, puis reviennent avec favoris et notes', () => {
  const L = { games: sample() };
  assert.equal(choice.countFound(L, ['Epic']), 1, 'Alpha seulement (Beta reste par Steam, Gamma a été ajouté à la main)');
  assert.equal(choice.park(L, ['Epic']), 1);
  assert.deepEqual(L.games.map(g => g.id), ['b', 'c', 'd']);
  assert.deepEqual(L.games[0].sources.map(s => s.launcher), ['Steam']);
  choice.restore(L, ['Epic']);
  assert.deepEqual(L.games.map(g => g.id).sort(), ['a', 'b', 'c', 'd']);
  const a = L.games.find(g => g.id === 'a');
  assert.equal(a.favorite, true);
  assert.equal(a.note, 'à finir');
  assert.deepEqual(L.games.find(g => g.id === 'b').sources.map(s => s.launcher).sort(), ['Epic', 'Steam']);
  assert.deepEqual(L.parked, []);
});

test('détection : confirmation d\'abord, puis retrait et déconnexion ; le choix et les jeux mis de côté survivent au redémarrage', async () => {
  const { svc, dir } = await makeService();
  let out = 0;
  svc.epicStatus = async () => ({ ok: true, loggedIn: out === 0 });
  svc.epicLogout = async () => { out++; return { ok: true }; };
  const ask = await svc.detectApply(['Epic'], false);
  assert.equal(ask.needConfirm, true);
  assert.equal(ask.removed, 1);
  assert.deepEqual(ask.disconnect, ['Epic']);
  assert.equal(svc.library.games.length, 4, 'rien n\'est touché avant la confirmation');
  assert.equal(out, 0);
  const done = await svc.detectApply(['Epic'], true);
  assert.equal(done.ok, true);
  assert.equal(out, 1);
  assert.equal(svc.library.games.length, 3);
  assert.deepEqual(svc.detectInfo().off, ['Epic']);
  const again = new Service({ libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})), platform: 'win32', log: () => {}, emit: () => {}, fileExists: async () => true });
  await again.init();
  assert.equal(again.isOff('Epic'), true);
  const back = await again.detectApply([], false);
  assert.equal(back.changed, true);
  assert.deepEqual(back.enabled, ['Epic']);
  assert.equal(again.library.games.find(g => g.id === 'a').favorite, true);
});

test('détection : un launcher décoché n\'est plus relu par la synchronisation', async () => {
  const { svc } = await makeService();
  svc.settings.detectOff = ['Epic', 'GOG', 'Steam', 'Amazon', 'itch.io'];
  for (const fn of ['_syncSteam', '_syncEpic', '_syncGog', '_syncAmazon', '_syncItch']) {
    const r = await svc[fn]();
    assert.equal(r.skipped, true, fn);
  }
  const code = read('src/core/service.js') + read('src/core/service-heroic.js');
  assert.ok((code.match(/this\.isOff\(/g) || []).length >= 9, 'les autres lectures automatiques sont filtrées aussi');
});

test('détection : un réglage ordinaire ne peut pas écrire « detectOff », et une connexion réussie recoche le launcher', async () => {
  const { svc } = await makeService();
  await svc.saveSettings({ detectOff: ['Steam'] });
  assert.equal(svc.isOff('Steam'), false);
  await svc.detectApply(['Epic'], true);
  svc.epicStatus = async () => ({ ok: true, loggedIn: true });
  await svc.detectAfterLogin('Epic', { ok: false });
  assert.equal(svc.isOff('Epic'), true);
  await svc.detectAfterLogin('Epic', { ok: true });
  assert.equal(svc.isOff('Epic'), false);
  assert.ok(svc.library.games.some(g => g.id === 'a'));
});

test('anciens dossiers : tout est copié sauf caches et verrous ; l\'ancien reste ; le nouveau est ensuite utilisé', async () => {
  const appData = await tmp();
  const from = path.join(appData, 'Ma Ludotheque');
  const put = async (rel, text) => { const f = path.join(from, rel); await fsp.mkdir(path.dirname(f), { recursive: true }); await fsp.writeFile(f, text); };
  await put('donnees/bibliotheque.json', '{}');
  await put('Local State', 'etat');
  await put('Partitions/epic/Network/Cookies', 'biscuit');
  await put('Partitions/epic/Cache/x', 'cache');
  await put('Cache/y', 'cache');
  await put('lockfile', '1');
  await put('legendary/Cache/garde', 'outil');
  const exists = p => fs.existsSync(p);
  assert.equal(datadir.pickUserDataDir(appData, exists), from);
  const found = oldfolders.find({ appData, userData: from });
  assert.equal(found.currentOld, true);
  oldfolders.requestMove(from);
  assert.equal(oldfolders.takeMove(from), true);
  assert.equal(oldfolders.takeMove(from), false, 'une seule fois');
  const to = path.join(appData, 'Omni Gaming');
  assert.deepEqual(oldfolders.applyMove({ from, to }), { done: true, error: '' });
  for (const rel of ['donnees/bibliotheque.json', 'Local State', 'Partitions/epic/Network/Cookies', 'legendary/Cache/garde']) assert.ok(exists(path.join(to, rel)), rel);
  for (const rel of ['Cache', 'Partitions/epic/Cache', 'lockfile', 'donnees.en-cours']) assert.ok(!exists(path.join(to, rel)), rel);
  assert.ok(exists(path.join(from, 'donnees/bibliotheque.json')), 'ancien gardé');
  assert.equal(datadir.pickUserDataDir(appData, exists), to);
  const after = oldfolders.find({ appData, userData: to });
  assert.equal(after.currentOld, false);
  assert.deepEqual(after.old, [from]);
});

test('anciens dossiers : une copie interrompue ne change pas le dossier utilisé', async () => {
  const appData = await tmp();
  const from = path.join(appData, 'ma-ludotheque');
  await fsp.mkdir(path.join(from, 'donnees'), { recursive: true });
  await fsp.writeFile(path.join(from, 'donnees', 'reglages.json'), '{}');
  const to = path.join(appData, 'Omni Gaming');
  const broken = Object.assign({}, fs, { renameSync: () => { throw new Error('disque plein'); } });
  const r = oldfolders.applyMove({ from, to, fsx: broken });
  assert.equal(r.done, false);
  assert.equal(datadir.pickUserDataDir(appData, p => fs.existsSync(p)), from);
});

test('amis Steam : en jeu d\'abord, liste privée expliquée, clé jamais rendue', async () => {
  const key = 'A'.repeat(32);
  const me = '76561198000000001';
  const ids = ['76561198000000002', '76561198000000003', '76561198000000004'];
  const fetchImpl = async (url) => ({
    ok: true, status: 200,
    json: async () => url.includes('GetFriendList') ? { friendslist: { friends: ids.map(steamid => ({ steamid })) } }
      : { response: { players: [
        { steamid: ids[0], personaname: 'Zoé', personastate: 0, avatarmedium: 'https://evil.example/a.jpg' },
        { steamid: ids[1], personaname: 'Ana', personastate: 1, avatarmedium: 'https://avatars.steamstatic.com/abc_medium.jpg' },
        { steamid: ids[2], personaname: 'Bob', personastate: 1, gameextrainfo: 'Portal 2' }
      ] } }
  });
  const r = await friends.fetchFriends({ apiKey: key, steamId: me, fetchImpl });
  assert.deepEqual(r.friends.map(f => [f.name, f.state]), [['Bob', 'ingame'], ['Ana', 'online'], ['Zoé', 'offline']]);
  assert.equal(r.friends[2].avatar, '', 'image d\'une autre origine refusée');
  assert.ok(!JSON.stringify(r).includes(key));
  const closed = await friends.fetchFriends({ apiKey: key, steamId: me, fetchImpl: async () => ({ ok: false, status: 401 }) });
  assert.deepEqual(closed, { ok: false, reason: 'private' });
  const down = await friends.fetchFriends({ apiKey: key, steamId: me, fetchImpl: async (u) => { throw new Error(u); } });
  assert.deepEqual(down, { ok: false, reason: 'offline' });
  assert.equal((await friends.fetchFriends({ apiKey: '', steamId: me, fetchImpl })).reason, 'key');
  for (const n of ['steamFriends', 'oldDirsInfo', 'oldDirsMove', 'oldDirsOpen', 'detectInfo', 'detectApply']) {
    assert.ok(read('src/preload.js').includes("'" + n + "'"), n);
    assert.ok(read('src/main.js').includes("on('" + n + "'"), n);
  }
});
