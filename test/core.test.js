'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');

const { parseVdf } = require('../src/core/vdf');
const { normalizeTitle } = require('../src/core/normalize');
const { canonicalLauncher } = require('../src/core/launchers');
const csv = require('../src/core/csv');
const lib = require('../src/core/library');
const steam = require('../src/core/steam');
const { JsonFile } = require('../src/core/store');
const F = require('../src/shared/filter');

async function tmpDir() {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-'));
}

test('vdf : appmanifest', () => {
  const t = '"AppState"\n{\n\t"appid"\t\t"220"\n\t"name"\t\t"Half-Life 2"\n\t"StateFlags"\t\t"4"\n\t"installdir"\t\t"Half-Life 2"\n}\n';
  const o = parseVdf(t);
  assert.strictEqual(o.AppState.appid, '220');
  assert.strictEqual(o.AppState.name, 'Half-Life 2');
});

test('vdf : libraryfolders avec chemins Windows', () => {
  const t = '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n\t\t"apps"\n\t\t{\n\t\t\t"220"\t\t"1234"\n\t\t}\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"D:\\\\Jeux\\\\SteamLibrary"\n\t}\n}\n';
  const o = parseVdf(t);
  assert.strictEqual(o.libraryfolders['0'].path, 'C:\\Program Files (x86)\\Steam');
  assert.strictEqual(o.libraryfolders['1'].path, 'D:\\Jeux\\SteamLibrary');
});

test('normalizeTitle : accents, ™, majuscules, article', () => {
  assert.strictEqual(normalizeTitle('Étoile Morne™'), normalizeTitle('etoile  morne'));
  assert.strictEqual(normalizeTitle('The Witcher 3: Wild Hunt'), normalizeTitle('Witcher 3 - Wild Hunt'));
  assert.notStrictEqual(normalizeTitle('Forge Lunaire'), normalizeTitle('Brume Rouge'));
  assert.strictEqual(normalizeTitle('™'), '');
});

test('canonicalLauncher', () => {
  assert.strictEqual(canonicalLauncher('Epic Games Store'), 'Epic');
  assert.strictEqual(canonicalLauncher('GOG GALAXY'), 'GOG');
  assert.strictEqual(canonicalLauncher('Ubisoft Connect'), 'Ubisoft');
  assert.strictEqual(canonicalLauncher('Battle.net'), 'Battle.net');
  assert.strictEqual(canonicalLauncher(''), 'Manuel');
  assert.strictEqual(canonicalLauncher('Itch.io'), 'itch.io');   // 1.0 : itch.io est un launcher connu
  assert.strictEqual(canonicalLauncher('Launcher inconnu'), 'Launcher inconnu');
});

test('csv : point-virgule, guillemets, durée', () => {
  const text = '\uFEFFName;Source;Playtime;Genres\r\n"Étoile; Morne";Steam;7200;"Action, RPG"\r\nBrume Rouge;GOG;3600;Aventure\r\n';
  const r = csv.readCsv(text);
  assert.strictEqual(r.delimiter, ';');
  assert.strictEqual(r.rows.length, 2);
  assert.strictEqual(r.rows[0].Name, 'Étoile; Morne');
  const map = csv.guessMapping(r.headers);
  assert.strictEqual(map.title, 'Name');
  assert.strictEqual(map.launcher, 'Source');
  assert.strictEqual(map.hours, 'Playtime');
  const { games } = csv.rowsToGames(r.rows, map, { playtimeUnit: csv.guessPlaytimeUnit(map.hours) });
  assert.strictEqual(games[0].hours, 2);
  assert.deepStrictEqual(games[0].genres, ['Action', 'RPG']);
  assert.strictEqual(games[1].launcher, 'GOG');
});

test('csv : durées diverses', () => {
  assert.strictEqual(csv.parseDuration('12:30:00', 'seconds'), 12.5);
  assert.strictEqual(csv.parseDuration('2h 30m', 'seconds'), 2.5);
  assert.strictEqual(csv.parseDuration('90', 'minutes'), 1.5);
  assert.strictEqual(csv.parseDuration('3,5', 'hours'), 3.5);
  assert.strictEqual(csv.parseDuration('abc', 'hours'), 0);
});

test('library : même jeu sur deux launchers = un seul jeu', () => {
  const l = lib.emptyLibrary();
  lib.upsert(l, { title: 'Étoile Morne', launcher: 'Steam', externalId: '111', hours: 10 });
  const r = lib.upsert(l, { title: 'Etoile Morne™', launcher: 'GOG', externalId: 'g-9', hours: 5 });
  assert.strictEqual(l.games.length, 1);
  assert.strictEqual(r.created, false);
  assert.strictEqual(l.games[0].sources.length, 2);
  assert.strictEqual(F.gameHours(l.games[0]), 15);
});

test('library : réimport ne crée pas de doublon et garde les modifications', () => {
  const l = lib.emptyLibrary();
  lib.upsert(l, { title: 'Jeu A', launcher: 'Steam', externalId: '1', hours: 1, genres: ['Action'] });
  lib.updateGame(l, l.games[0].id, { genres: ['Mon genre'] });
  lib.upsert(l, { title: 'Jeu A', launcher: 'Steam', externalId: '1', hours: 3, genres: ['Action', 'RPG'] });
  assert.strictEqual(l.games.length, 1);
  assert.strictEqual(l.games[0].sources.length, 1);
  assert.strictEqual(l.games[0].sources[0].hours, 3);
  assert.deepStrictEqual(l.games[0].genres, ['Mon genre']);
});

test('library : jeux manuels sans identifiant', () => {
  const l = lib.emptyLibrary();
  lib.upsert(l, { title: 'Mon jeu', launcher: 'Manuel', exe: 'C:\\Jeux\\a.exe' });
  lib.upsert(l, { title: 'Mon jeu', launcher: 'Manuel', exe: 'C:\\Jeux\\a.exe' });
  assert.strictEqual(l.games.length, 1);
  assert.strictEqual(l.games[0].sources.length, 1);
  assert.strictEqual(lib.upsert(l, { title: '  ', launcher: 'Steam' }), null);
});

test('library : suppression', () => {
  const l = lib.emptyLibrary();
  lib.upsert(l, { title: 'X', launcher: 'Steam', externalId: '5' });
  lib.upsert(l, { title: 'X', launcher: 'GOG', externalId: 'a' });
  const id = l.games[0].id;
  assert.ok(lib.removeSource(l, id, 0));
  assert.strictEqual(l.games.length, 1);
  assert.ok(lib.removeSource(l, id, 0));
  assert.strictEqual(l.games.length, 0);
});

test('launchCommand : Steam, protocole autorisé, exe, refus', () => {
  assert.deepStrictEqual(lib.launchCommand({ launcher: 'Steam', externalId: '220' }), { type: 'uri', uri: 'steam://rungameid/220' });
  assert.deepStrictEqual(lib.launchCommand({ launcher: 'Steam', externalId: '220' }, 'install'), { type: 'uri', uri: 'steam://install/220' });
  assert.deepStrictEqual(lib.launchCommand({ launcher: 'Ubisoft', launchUri: 'uplay://launch/123/0' }), { type: 'uri', uri: 'uplay://launch/123/0' });
  assert.strictEqual(lib.launchCommand({ launcher: 'Manuel', launchUri: 'javascript:alert(1)' }), null);
  assert.strictEqual(lib.launchCommand({ launcher: 'Manuel', launchUri: 'file:///C:/Windows/System32/cmd.exe' }), null);
  assert.deepStrictEqual(lib.launchCommand({ launcher: 'Manuel', exe: 'C:\\a.exe', args: '-windowed "mon dossier"' }),
    { type: 'exe', exe: 'C:\\a.exe', args: ['-windowed', 'mon dossier'] });
  assert.strictEqual(lib.launchCommand({ launcher: 'Epic', externalId: 'abc' }), null);
});

test('steam : détection depuis un faux dossier Steam', async () => {
  const dir = await tmpDir();
  const lib2 = path.join(dir, 'Autre');
  await fsp.mkdir(path.join(dir, 'steamapps', 'common'), { recursive: true });
  await fsp.mkdir(path.join(lib2, 'steamapps'), { recursive: true });
  const vdf = '"libraryfolders"\n{\n "0"\n {\n  "path" "' + dir.replace(/\\/g, '\\\\') + '"\n }\n "1"\n {\n  "path" "' + lib2.replace(/\\/g, '\\\\') + '"\n }\n}\n';
  await fsp.writeFile(path.join(dir, 'steamapps', 'libraryfolders.vdf'), vdf);
  const acf = (id, name, flags) => '"AppState"\n{\n "appid" "' + id + '"\n "name" "' + name + '"\n "StateFlags" "' + flags + '"\n "installdir" "' + name + '"\n "SizeOnDisk" "1000"\n}\n';
  await fsp.writeFile(path.join(dir, 'steamapps', 'appmanifest_220.acf'), acf(220, 'Half-Life 2', 4));
  await fsp.writeFile(path.join(dir, 'steamapps', 'appmanifest_228980.acf'), acf(228980, 'Steamworks Common Redistributables', 4));
  await fsp.writeFile(path.join(lib2, 'steamapps', 'appmanifest_400.acf'), acf(400, 'Portal', 1026));
  await fsp.writeFile(path.join(lib2, 'steamapps', 'appmanifest_9.acf'), 'pas un fichier valide {{{');
  const found = await steam.findSteamDir({ platform: 'linux', home: path.join(dir, 'x'), exists: async p => p === path.join(dir, 'x', '.steam', 'steam', 'steamapps') });
  assert.strictEqual(found, path.join(dir, 'x', '.steam', 'steam'));
  const r = await steam.readInstalledGames(dir);
  assert.strictEqual(r.libraries.length, 2);
  const names = r.games.map(g => g.name).sort();
  assert.deepStrictEqual(names, ['Half-Life 2', 'Portal']);
  assert.strictEqual(r.games.find(g => g.appid === '220').installed, true);
  assert.strictEqual(r.games.find(g => g.appid === '400').installed, false); // téléchargement en cours : pas encore installé
});

test('steam : reconnaissance de l\'identifiant', async () => {
  assert.strictEqual(await steam.resolveSteamId('76561198000000000'), '76561198000000000');
  assert.strictEqual(await steam.resolveSteamId('https://steamcommunity.com/profiles/76561198000000001/'), '76561198000000001');
  await assert.rejects(() => steam.resolveSteamId(''), /identifiant/i);
  await assert.rejects(() => steam.resolveSteamId('monpseudo', { fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }), /clé API/);
  const id = await steam.resolveSteamId('https://steamcommunity.com/id/monpseudo', {
    apiKey: 'K', fetchImpl: async url => { assert.ok(url.includes('vanityurl=monpseudo')); return { ok: true, json: async () => ({ response: { success: 1, steamid: '76561198000000002' } }) }; }
  });
  assert.strictEqual(id, '76561198000000002');
});

test('steam : jeux possédés et erreurs claires', async () => {
  const ok = { ok: true, json: async () => ({ response: { games: [{ appid: 220, name: 'Half-Life 2', playtime_forever: 90, rtime_last_played: 1700000000 }, { appid: 5 }] } }) };
  const games = await steam.fetchOwnedGames({ apiKey: 'k', steamId: '1', fetchImpl: async () => ok });
  assert.strictEqual(games.length, 1);
  assert.strictEqual(games[0].hours, 1.5);
  await assert.rejects(() => steam.fetchOwnedGames({ apiKey: 'k', steamId: '1', fetchImpl: async () => ({ ok: false, status: 403 }) }), /clé/i);
  await assert.rejects(() => steam.fetchOwnedGames({ apiKey: 'k', steamId: '1', fetchImpl: async () => ({ ok: true, json: async () => ({ response: {} }) }) }), /public/i);
});

test('steam : fiche boutique', async () => {
  const body = { 220: { success: true, data: {
    genres: [{ description: 'Action' }], categories: [{ description: 'Solo' }, { description: 'Multijoueur' }, { description: 'Coopération' }, { description: 'Succès Steam' }],
    short_description: 'Un <b>jeu</b> &amp; plus', developers: ['Valve'], publishers: ['Valve'], release_date: { date: '16 nov. 2004' }, header_image: 'https://shared.fastly.steamstatic.com/x/220/header.jpg'
  } } };
  const r = await steam.fetchStoreDetails('220', { fetchImpl: async () => ({ ok: true, status: 200, json: async () => body }) });
  assert.strictEqual(r.status, 'ok');
  assert.deepStrictEqual(r.data.genres, ['Action']);
  assert.deepStrictEqual(r.data.categories, ['Solo', 'Multijoueur', 'Coop']);
  assert.strictEqual(r.data.description, 'Un jeu & plus');
  assert.strictEqual(r.data.headerImage, 'https://shared.fastly.steamstatic.com/x/220/header.jpg');
  const rl = await steam.fetchStoreDetails('220', { fetchImpl: async () => ({ ok: false, status: 429 }) });
  assert.strictEqual(rl.status, 'ratelimited');
});

test('store : sauvegarde, copie .bak et récupération', async () => {
  const dir = await tmpDir();
  const file = path.join(dir, 'd', 'library.json');
  const a = new JsonFile(file, () => ({ n: 0 }));
  await a.load();
  a.data.n = 1; await a.save();
  a.data.n = 2; await a.save();
  await fsp.writeFile(file, '{ cassé');
  const b = new JsonFile(file, () => ({ n: 0 }));
  await b.load();
  assert.strictEqual(b.data.n, 1);
  assert.ok(b.recovered && /sauvegarde/i.test(b.recovered));
  const files = await fsp.readdir(path.dirname(file));
  assert.ok(files.some(f => f.includes('corrompu')));
  const c = new JsonFile(path.join(dir, 'neuf.json'), () => ({ n: 7 }));
  await c.load();
  assert.strictEqual(c.data.n, 7);
});

test('store : écritures simultanées', async () => {
  const dir = await tmpDir();
  const a = new JsonFile(path.join(dir, 'x.json'), () => ({ n: 0 }));
  await a.load();
  const ps = [];
  for (let i = 1; i <= 20; i++) { a.data.n = i; ps.push(a.save()); }
  await Promise.all(ps);
  const b = new JsonFile(path.join(dir, 'x.json'), () => ({ n: 0 }));
  await b.load();
  assert.strictEqual(b.data.n, 20);
});

test('filtres : recherche, genres, tags, heures, doublons', () => {
  const l = lib.emptyLibrary();
  lib.upsert(l, { title: 'Étoile Morne', launcher: 'Steam', externalId: '1', hours: 4, genres: ['RPG'], tags: ['Histoire', 'Atmosphère'], categories: ['Solo'] });
  lib.upsert(l, { title: 'Étoile Morne', launcher: 'GOG', externalId: 'g', hours: 2 });
  lib.upsert(l, { title: 'Cendres de Verre', launcher: 'Epic', externalId: 'c', hours: 60, genres: ['Action'], tags: ['Histoire'], categories: ['Coop'] });
  lib.upsert(l, { title: 'Brume Rouge', launcher: 'GOG', externalId: 'b', hours: 20, genres: ['Aventure'], tags: ['Atmosphère'] });
  const games = l.games;
  const run = patch => F.apply(games, Object.assign(F.blankFilter(), patch)).map(g => g.title);
  assert.strictEqual(run({}).length, 3);
  assert.deepStrictEqual(run({ query: 'etoile' }), ['Étoile Morne']);
  assert.deepStrictEqual(run({ query: 'epic' }), ['Cendres de Verre']);
  assert.deepStrictEqual(run({ genres: ['Action', 'RPG'], sort: 'az' }), ['Cendres de Verre', 'Étoile Morne']);
  assert.deepStrictEqual(run({ tags: ['Histoire', 'Atmosphère'], tagMode: 'all' }), ['Étoile Morne']);
  assert.strictEqual(run({ tags: ['Histoire', 'Atmosphère'], tagMode: 'any' }).length, 3);
  assert.deepStrictEqual(run({ hours: ['Plus de 50 h'] }), ['Cendres de Verre']);
  assert.deepStrictEqual(run({ hours: ['Moins de 10 h'] }), ['Étoile Morne']);
  assert.deepStrictEqual(run({ dupOnly: true }), ['Étoile Morne']);
  assert.deepStrictEqual(run({ launcher: 'GOG', sort: 'az' }), ['Brume Rouge', 'Étoile Morne']);
  assert.strictEqual(F.activeCount(Object.assign(F.blankFilter(), { genres: ['a'], dupOnly: true })), 2);
  // égalité (2 jeux chacun) : ordre alphabétique
  assert.deepStrictEqual(F.facet(games, g => g.tags), [{ value: 'Atmosphère', count: 2 }, { value: 'Histoire', count: 2 }]);
  assert.strictEqual(F.facet(games, g => g.genres)[0].count, 1);
});

test('filtres : favoris comptent comme catégorie', () => {
  const l = lib.emptyLibrary();
  lib.upsert(l, { title: 'A', launcher: 'Steam', externalId: '1' });
  lib.upsert(l, { title: 'B', launcher: 'Steam', externalId: '2' });
  lib.updateGame(l, l.games[0].id, { favorite: true });
  const r = F.apply(l.games, Object.assign(F.blankFilter(), { categories: ['Favoris'] }));
  assert.deepStrictEqual(r.map(g => g.title), ['A']);
});

test('filtres : « Favoris » et « Récemment joués » se combinent avec les autres', () => {
  const l = lib.emptyLibrary();
  lib.upsert(l, { title: 'A', launcher: 'Steam', externalId: '1', lastPlayed: '2025-05-01T10:00:00Z', installed: true });
  lib.upsert(l, { title: 'B', launcher: 'Steam', externalId: '2' });
  lib.upsert(l, { title: 'C', launcher: 'GOG', externalId: '3', lastPlayed: '2025-06-01T10:00:00Z', installed: true });
  lib.updateGame(l, l.games.find(g => g.title === 'A').id, { favorite: true });
  lib.updateGame(l, l.games.find(g => g.title === 'B').id, { favorite: true });
  const titles = (patch) => F.apply(l.games, Object.assign(F.blankFilter(), patch)).map(g => g.title).sort();
  assert.deepStrictEqual(titles({ favOnly: true }), ['A', 'B']);
  assert.deepStrictEqual(titles({ recentOnly: true }), ['A', 'C']);
  assert.deepStrictEqual(titles({ favOnly: true, recentOnly: true }), ['A']);
  assert.deepStrictEqual(titles({ recentOnly: true, launcher: 'GOG' }), ['C']);
  assert.deepStrictEqual(F.apply(l.games, Object.assign(F.blankFilter(), { recentOnly: true, sort: 'played' })).map(g => g.title), ['A', 'C'], '1.0 : les favoris passent toujours en premier, quel que soit le tri (A est favori)');
  assert.strictEqual(F.activeCount(Object.assign(F.blankFilter(), { favOnly: true, recentOnly: true })), 2);
  assert.strictEqual(F.activeCount(F.blankFilter()), 0);
});

// ---------- Import JSON (format de l'extension playnite-json : games_export.json) ----------

const PLAYNITE_JSON = JSON.stringify([
  { Id: 'a1', Name: 'Half-Life 2', Description: '<p>Un <b>classique</b> &amp; plus</p>', Platform: 'PC (Windows)', Playtime: 7200, LastPlayed: '2025-03-01T10:00:00', Genres: ['Action', 'FPS'], Sources: 'Steam', ReleaseDate: '2004-11-16T00:00:00', CommunityHubUrl: null, Added: '2024-01-01T00:00:00', SteamId: '220', CoverArtUrl: 'C:\\x.jpg', CommunityScore: 96, CriticScore: null, UserScore: null },
  { Id: 'a2', Name: 'Witcher 3', Description: null, Platform: 'PC (Windows)', Playtime: 3600, Genres: ['RPG'], Sources: 'GOG', ReleaseDate: null, SteamId: '', CoverArtUrl: null },
  { Id: 'a3', Name: 'Mon vieux jeu', Platform: 'PC (Windows)', Playtime: null, Genres: null, Sources: 'Unknown', SteamId: '999' },
  { Id: 'a4', Name: 'Cyberpunk 2077', Playtime: 0, Genres: [], Sources: 'GOG', SteamId: '1091500' }
]);

test('JSON Playnite : colonnes reconnues automatiquement', () => {
  const r = csv.readAny(PLAYNITE_JSON);
  assert.strictEqual(r.delimiter, 'json');
  assert.strictEqual(r.rows.length, 4);
  const m = csv.guessMapping(r.headers);
  assert.strictEqual(m.title, 'Name');
  assert.strictEqual(m.launcher, 'Sources');
  assert.strictEqual(m.hours, 'Playtime');
  assert.strictEqual(m.genres, 'Genres');
  assert.strictEqual(m.externalId, 'SteamId');
  assert.strictEqual(m.description, 'Description');
  assert.strictEqual(m.releaseDate, 'ReleaseDate');
  assert.strictEqual(m.tags, undefined);
  assert.strictEqual(csv.guessPlaytimeUnit(m.hours), 'seconds');
});

test('JSON Playnite : jeux convertis (Steam relié à son numéro, SteamId ignoré hors Steam)', () => {
  const r = csv.readAny(PLAYNITE_JSON);
  const m = csv.guessMapping(r.headers);
  const { games, skipped } = csv.rowsToGames(r.rows, m, { playtimeUnit: 'seconds' });
  assert.strictEqual(skipped, 0);
  const [hl, w3, old, cp] = games;
  assert.strictEqual(hl.externalId, '220');
  assert.strictEqual(hl.hours, 2);
  assert.deepStrictEqual(hl.genres, ['Action', 'FPS']);
  assert.strictEqual(hl.description, 'Un classique & plus');
  assert.strictEqual(hl.releaseDate, '16/11/2004');
  assert.strictEqual(w3.externalId, undefined, 'pas de SteamId vide');
  assert.strictEqual(old.launcher, 'Unknown');
  assert.strictEqual(old.externalId, undefined, 'SteamId ignoré pour un jeu hors Steam');
  assert.strictEqual(cp.externalId, undefined, 'SteamId ignoré pour un jeu GOG');
  assert.strictEqual(require('../src/core/launchers').canonicalLauncher(old.launcher), 'Manuel');
});

test('JSON : racine enveloppée, objets imbriqués, liste de noms', () => {
  const wrapped = csv.readAny(JSON.stringify({ version: 2, library: { games: [{ title: 'A', source: { Name: 'Epic' }, genres: [{ Name: 'RPG' }, { Name: 'Action' }] }, { title: 'B' }] } }));
  assert.strictEqual(wrapped.rows.length, 2);
  assert.strictEqual(wrapped.rows[0].source, 'Epic');
  assert.strictEqual(wrapped.rows[0].genres, 'RPG;Action');
  const names = csv.readAny(JSON.stringify(['Jeu 1', 'Jeu 2']));
  assert.strictEqual(names.rows.length, 2);
  assert.strictEqual(names.rows[1].Name, 'Jeu 2');
});

test('fichiers non pris en charge : HTML, JSON cassé, JSON sans jeux', () => {
  assert.strictEqual(csv.readAny('<!DOCTYPE html><html><body><table></table></body></html>').error, 'html');
  assert.strictEqual(csv.readAny('[{"Name": "A",').error, 'json');
  assert.strictEqual(csv.readAny('{"a": 1, "b": "x"}').error, 'empty');
  assert.strictEqual(csv.readAny('Name;Source\nA;Steam\n').delimiter, ';'); // le CSV marche toujours
});

test('Récents : un jeu désinstallé disparaît de la liste (il reste dans la bibliothèque)', () => {
  const F = require('../src/shared/filter');
  const g = (title, installed, last) => ({ id: title, title, sources: [{ launcher: 'Steam', installed, hours: 1, lastPlayed: last }], genres: [], tags: [], categories: [] });
  const games = [g('A', true, '2026-11-01T10:00:00Z'), g('B', false, '2026-11-02T10:00:00Z'), g('C', true, null)];
  const f = F.blankFilter(); f.recentOnly = true; f.sort = 'played';
  assert.deepStrictEqual(F.apply(games, f).map(x => x.title), ['A']);
  assert.strictEqual(F.isRecent(games[1]), false);
  assert.strictEqual(F.apply(games, F.blankFilter()).length, 3, 'la bibliothèque, elle, garde les trois');
});

test('« Pour toi » : retiré en 0.26 (plus de suggestions ni de collection « Pour toi »)', () => {
  assert.strictEqual(F.suggestions, undefined);
  assert.strictEqual(F.forYouSet, undefined);
  assert.ok(!F.COLLECTION_KINDS.some(([k]) => k === 'suggest'));
  assert.ok(!('forYou' in F.blankFilter()));
});
