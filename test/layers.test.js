'use strict';
// Métadonnées : infos brutes des boutiques d'un côté, modifications de l'utilisateur de l'autre.
const test = require('node:test');
const assert = require('node:assert');
const lib = require('../src/core/library');

const NOW = '2026-12-01T10:00:00.000Z';

test('une modification à la main survit à une nouvelle synchronisation, et l\'information brute continue de se mettre à jour', () => {
  const l = lib.emptyLibrary();
  const { game } = lib.upsert(l, { title: 'Hades', launcher: 'Steam', externalId: '1145360', genres: ['Action'], description: 'Description Steam v1' }, NOW);
  assert.deepStrictEqual(game.genres, ['Action']);
  lib.updateGame(l, game.id, { genres: ['Mon rogue-like'], description: 'Ma description' }, NOW);
  assert.deepStrictEqual([game.genres, game.description], [['Mon rogue-like'], 'Ma description']);
  assert.deepStrictEqual(game.user, { genres: ['Mon rogue-like'], description: 'Ma description' });
  // Nouvelle synchronisation : Steam envoie d'autres genres et une autre description
  lib.upsert(l, { title: 'Hades', launcher: 'Steam', externalId: '1145360', genres: ['Indépendant'], description: 'Description Steam v2' }, NOW);
  assert.deepStrictEqual(game.genres, ['Mon rogue-like'], 'ta version est affichée');
  assert.strictEqual(game.description, 'Ma description');
  assert.deepStrictEqual(game.raw.genres.sort(), ['Action', 'Indépendant'].sort(), 'la couche brute a bien reçu les nouveautés');
  assert.strictEqual(game.raw.description, 'Description Steam v1', 'une description déjà connue n\'est pas remplacée à chaque passage');
});

test('« Rétablir les infos d\'origine » : ta modification disparaît, l\'information de la boutique revient', () => {
  const l = lib.emptyLibrary();
  const { game } = lib.upsert(l, { title: 'Celeste', launcher: 'Steam', externalId: '504230', genres: ['Plateforme'], tags: ['Difficile'] }, NOW);
  lib.updateGame(l, game.id, { genres: ['Autre'], tags: ['Mes tags'] }, NOW);
  assert.deepStrictEqual(game.tags, ['Mes tags']);
  lib.updateGame(l, game.id, { reset: ['genres'] }, NOW);
  assert.deepStrictEqual(game.genres, ['Plateforme']);
  assert.deepStrictEqual(game.tags, ['Mes tags'], 'seul le champ demandé est rétabli');
  assert.deepStrictEqual(Object.keys(game.user), ['tags']);
  assert.deepStrictEqual(game.userEdited, { tags: true }, 'ancienne forme gardée en cohérence');
  lib.updateGame(l, game.id, { reset: ['tags', 'inconnu'] }, NOW);
  assert.deepStrictEqual(game.user, {});
  assert.deepStrictEqual(game.tags, ['Difficile']);
});

test('remettre exactement la valeur d\'origine ne garde aucune modification', () => {
  const l = lib.emptyLibrary();
  const { game } = lib.upsert(l, { title: 'Inside', launcher: 'Steam', externalId: '304430', genres: ['Aventure'], description: 'Texte' }, NOW);
  lib.updateGame(l, game.id, { genres: ['aventure'], description: 'Texte' }, NOW);
  assert.deepStrictEqual(game.user, {}, 'identique à l\'original (casse ignorée) : rien à retenir');
});

test('ancienne bibliothèque : les champs modifiés passent dans « user », le reste dans « raw »', () => {
  const l = {
    version: 1,
    games: [{
      id: 'a', title: 'Vieux jeu', key: 'vieux jeu', sources: [], genres: ['Mon genre'], tags: ['Tag Steam'], categories: [], developers: ['Studio'], publishers: [],
      releaseDate: '2020', description: 'Texte', cover: '', coverFallback: '', favorite: true, notes: 'note', userEdited: { genres: true }, meta: {}
    }]
  };
  lib.migrate(l);
  const g = l.games[0];
  assert.strictEqual(l.version, 2);
  assert.deepStrictEqual(g.user, { genres: ['Mon genre'] });
  assert.deepStrictEqual(g.raw.genres, [], 'l\'original était perdu avant cette version');
  assert.deepStrictEqual(g.raw.tags, ['Tag Steam']);
  assert.deepStrictEqual([g.genres, g.tags, g.developers, g.releaseDate, g.favorite, g.notes], [['Mon genre'], ['Tag Steam'], ['Studio'], '2020', true, 'note']);
  lib.migrate(l);   // deux fois de suite : rien ne change
  assert.deepStrictEqual(g.user, { genres: ['Mon genre'] });
  // Après migration, une synchronisation ne touche pas à ta version
  lib.upsert(l, { title: 'Vieux jeu', launcher: 'Steam', externalId: '9', genres: ['Action'] }, NOW);
  assert.deepStrictEqual(g.genres, ['Mon genre']);
  assert.deepStrictEqual(g.raw.genres, ['Action']);
});

// ---------- Infos des jeux des autres launchers, par titre exact ----------
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

async function makeService(fetchImpl) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-enr-'));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  });
  await svc.init();
  return svc;
}

const j = data => ({ ok: true, status: 200, json: async () => data });

test('jeux d\'un autre launcher : fiche Steam trouvée par titre exact, sources intactes, modification manuelle gardée', async () => {
  const urls = [];
  const fetchImpl = async url => {
    urls.push(url);
    if (/storesearch/.test(url)) {
      const term = new URL(url).searchParams.get('term');
      if (term === 'The Witcher 3: Wild Hunt') return j({ total: 2, items: [{ type: 'app', id: 292030, name: 'The Witcher® 3: Wild Hunt' }, { type: 'app', id: 1, name: 'Autre chose' }] });
      if (term === 'Jeu Maison') return j({ total: 1, items: [{ type: 'app', id: 5, name: 'Jeu Maison Deluxe' }] });
      return j({ total: 0, items: [] });
    }
    if (/appdetails/.test(url)) {
      return j({ 292030: { success: true, data: { genres: [{ description: 'RPG' }], short_description: 'Un jeu de rôle.', developers: ['CD PROJEKT RED'], publishers: [], release_date: { date: '18 mai 2015' }, header_image: 'https://cdn.akamai.steamstatic.com/steam/apps/292030/header.jpg', categories: [] } } });
    }
    return { ok: false, status: 404 };
  };
  const svc = await makeService(fetchImpl);
  const L = svc.library;
  const w = lib.upsert(L, { title: 'The Witcher 3: Wild Hunt', launcher: 'GOG', externalId: '1207664643', installed: true }, NOW).game;
  const m = lib.upsert(L, { title: 'Jeu Maison', launcher: 'Manuel', exe: 'C:\\jeu.exe', installed: true }, NOW).game;
  const rare = lib.upsert(L, { title: 'Titre Introuvable', launcher: 'Epic', externalId: 'abc' }, NOW).game;
  lib.updateGame(L, w.id, { genres: ['Mon genre'] }, NOW);
  const r = await svc.enrichSteam();
  assert.strictEqual(r.ok, true, r.message);
  assert.deepStrictEqual(w.sources.map(s => [s.launcher, s.externalId]), [['GOG', '1207664643']], 'aucune source Steam n\'est ajoutée');
  assert.strictEqual(w.description, 'Un jeu de rôle.');
  assert.deepStrictEqual(w.raw.genres, ['RPG']);
  assert.deepStrictEqual(w.genres, ['Mon genre'], 'ta modification passe avant');
  assert.strictEqual(w.meta.header, 'https://cdn.akamai.steamstatic.com/steam/apps/292030/header.jpg');
  assert.strictEqual(w.meta.matchedSteamId, '292030');
  assert.deepStrictEqual([m.description, m.meta.titleChecked], ['', true], 'pas de correspondance exacte : rien n\'est deviné');
  assert.strictEqual(m.sources.length, 1);
  assert.strictEqual(rare.meta.titleChecked, true);
  const n = urls.length;
  await svc.enrichSteam();
  assert.strictEqual(urls.length, n, 'chaque jeu n\'est cherché qu\'une fois');
});

test('jeux d\'un autre launcher : limite de Steam atteinte = on s\'arrête et on reprendra', async () => {
  const svc = await makeService(async () => ({ ok: false, status: 429 }));
  lib.upsert(svc.library, { title: 'Un jeu', launcher: 'GOG', externalId: '1' }, NOW);
  const r = await svc.enrichSteam();
  assert.strictEqual(r.state, 'ratelimited');
  assert.ok(!svc.library.games[0].meta.titleChecked, 'sera réessayé');
});
