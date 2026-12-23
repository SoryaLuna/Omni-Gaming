'use strict';
// 1.1.5 : les DLC de GOG ne sont pas des jeux ; un jeu GOG installé retrouve son fichier à lancer (« Lancement non configuré »).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const gog = require('../src/core/gog');
const scan = require('../src/core/scan');
const ds = require('../src/core/diskscan');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-115-'));
const mk = (root, rel, content) => { const p = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content == null ? '' : content); return p; };
const io = { fs: { readdir: (d, o) => fs.promises.readdir(d, o), readFile: f => fs.promises.readFile(f, 'utf8') } };
const BASE = { gameId: '100', rootGameId: '100', name: 'Mon Jeu', playTasks: [{ type: 'FileTask', isPrimary: true, path: 'jeu.exe' }] };
const DLC = { gameId: '2', rootGameId: '100', name: 'Mon Jeu - Extension', playTasks: [] };

test('un DLC se reconnaît à son fichier goggame (rootGameId différent de gameId)', () => {
  assert.equal(gog.isDlcInfo(DLC), true);
  assert.equal(gog.isDlcInfo(JSON.stringify(DLC)), true);
  assert.equal(gog.isDlcInfo(BASE), false);
  assert.equal(gog.isDlcInfo('pas du json'), false);
  assert.equal(scan.parseGogInfo(JSON.stringify(DLC)).dlc, true);
  assert.equal(scan.parseGogInfo(JSON.stringify(BASE)).dlc, undefined);
  assert.deepEqual(scan.parseGogGames([{ subkeys: [{ name: '2', values: { path: 'D:\\GOG\\J', gameName: 'Ext', dependsOn: '100' } }] }]).map(g => g.dependsOn), ['100']);
});

test('types des produits : par paquets de 50, produit absent noté « unknown », erreur sans effet', async () => {
  const urls = [];
  const ids = Array.from({ length: 60 }, (_, i) => String(i + 1));
  const out = await gog.fetchTypes(ids.concat(['abc', '1;x']), async u => { urls.push(u); return { status: 200, json: async () => [{ id: 1, game_type: 'game' }, { id: 2, game_type: 'DLC' }] }; });
  assert.equal(urls.length, 2);
  assert.ok(urls[0].startsWith('https://api.gog.com/products?ids=1,2,'));
  assert.equal(out['1'], 'game');
  assert.equal(out['2'], 'dlc');
  assert.equal(out['3'], 'unknown');
  assert.equal(Object.keys(out).includes('abc'), false);
  assert.deepEqual(await gog.fetchTypes(['1'], async () => { throw new Error('coupé'); }), {});
  assert.deepEqual(await gog.fetchTypes(['1'], async () => ({ status: 503, json: async () => [] })), {});
});

test('recherche sur les disques : le fichier d\'un DLC ne prend plus la place du jeu', async () => {
  const r = tmp();
  mk(r, 'Games/MonJeu/goggame-2.info', JSON.stringify(DLC));       // lu AVANT celui du jeu (ordre des noms)
  mk(r, 'Games/MonJeu/goggame-100.info', JSON.stringify(BASE));
  mk(r, 'Games/MonJeu/jeu.exe', 'x');
  const res = await ds.findOnDisks([{ path: r, label: 'D:' }], io);
  assert.deepEqual(res.hits.map(h => h.externalId), ['100']);
  assert.deepEqual(res.dlcIds, ['2']);
});

async function mkService(extra) {
  const dir = tmp();
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'linux', log: () => {}, emit: () => {}
  }, extra || {}));
  await svc.init();
  return svc;
}
const add = (svc, id, title, more) => lib.upsert(svc.library, Object.assign({ title, launcher: 'GOG', externalId: id, installUri: 'goggalaxy://openGameView/' + id }, more || {}), '2026-01-01T00:00:00.000Z').game;

test('service : les DLC pris pour des jeux sont retirés (sauf fiche à laquelle tu as touché), le jeu retrouve son programme', async () => {
  const d = tmp();
  mk(d, 'MonJeu/goggame-100.info', JSON.stringify(BASE));
  mk(d, 'MonJeu/jeu.exe', 'x');
  const asked = [];
  const svc = await mkService({ fetchImpl: async u => { asked.push(u); return { status: 200, json: async () => [{ id: 100, game_type: 'game' }, { id: 2, game_type: 'dlc' }, { id: 3, game_type: 'dlc' }] }; } });
  add(svc, '100', 'Mon Jeu', { installed: true, installPath: path.join(d, 'MonJeu') });
  add(svc, '2', 'Mon Jeu - Extension', { installed: true, installPath: path.join(d, 'MonJeu') });
  const note = add(svc, '3', 'Mon Jeu - Bande son', { installed: true, installPath: path.join(d, 'MonJeu') });
  note.favorite = true;
  assert.equal(await svc._tidyGog(), true);
  assert.deepEqual(svc.library.games.map(g => g.title).sort(), ['Mon Jeu', 'Mon Jeu - Bande son']);
  assert.equal(svc.library.games.find(g => g.favorite).sources[0].installed, false);
  const src = svc.library.games.find(g => g.title === 'Mon Jeu').sources[0];
  assert.equal(src.exe, path.join(d, 'MonJeu', 'jeu.exe'));
  assert.equal(svc.library.gogTypes['2'], 'dlc');
  await svc._tidyGog();
  assert.equal(asked.length, 1, 'GOG n\'est interrogé qu\'une fois par numéro');
  assert.equal(svc.library.games.length, 2);
});

test('service : la liste des jeux possédés n\'ajoute pas les DLC', async () => {
  const page = { page: 1, totalPages: 1, products: [{ id: 100, title: 'Mon Jeu' }, { id: 2, title: 'Mon Jeu - Extension' }] };
  const svc = await mkService({
    platform: 'win32',
    fetchImpl: async u => ({ status: 200, ok: true, json: async () => (u.includes('api.gog.com/products') ? [{ id: 100, game_type: 'game' }, { id: 2, game_type: 'dlc' }] : page) }),
    gog: { toolReady: async () => true, gogdl: { status: async () => ({ loggedIn: true, userId: '1' }), credentials: async () => ({ accessToken: 't' }) } }
  });
  const r = await svc._syncGog();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(svc.library.games.map(g => g.title), ['Mon Jeu']);
});
