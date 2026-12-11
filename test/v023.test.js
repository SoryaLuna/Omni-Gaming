'use strict';
// Nouveautés de la 0.23 : date de sortie, sagas, studios, tris, achat, provenance.
const test = require('node:test');
const assert = require('node:assert');
const F = require('../src/shared/filter');
const lib = require('../src/core/library');

test('date de sortie : formats français, anglais, ISO et année seule ; inconnue = 0', () => {
  const k = d => F.releaseKey({ releaseDate: d });
  assert.strictEqual(k('12 mars 2026'), Date.UTC(2026, 2, 12));
  assert.strictEqual(k('1er août 2019'), Date.UTC(2019, 7, 1));
  assert.strictEqual(k('Mar 12, 2026'), Date.UTC(2026, 2, 12));
  assert.strictEqual(k('2019-05-03'), Date.UTC(2019, 4, 3));
  assert.strictEqual(k('2019'), Date.UTC(2019, 0, 1));
  assert.strictEqual(k('Décembre 2021'), Date.UTC(2021, 11, 1));
  assert.strictEqual(k('Bientôt'), 0);
  assert.strictEqual(k(''), 0);
  assert.strictEqual(F.releaseKey({}), 0);
  assert.ok(k('12 mars 2026') > k('2026'), 'un jour précis est après le 1er janvier de la même année');
});

test('studios : « Valve Corporation » et « Valve, Inc. » sont le même studio ; casse et accents ignorés', () => {
  assert.strictEqual(F.studioKey('Valve Corporation'), F.studioKey('Valve'));
  assert.strictEqual(F.studioKey('Supergiant Games, Inc.'), F.studioKey('supergiant games'));
  assert.strictEqual(F.studioKey('Ubisoft Montréal'), F.studioKey('UBISOFT MONTREAL'));
  assert.notStrictEqual(F.studioKey('Ubisoft Montréal'), F.studioKey('Ubisoft Québec'));
  assert.strictEqual(F.studioKey(''), '');
  assert.deepStrictEqual(F.studiosOf({ developers: ['Valve', 'Valve Corporation', ' ', 'Autre Studio'] }), ['Valve', 'Autre Studio']);
});

const G = (title, o) => Object.assign({ id: title, title, sources: [{ launcher: 'Steam' }], developers: [], genres: [] }, o || {});

test('filtre par studio : seulement les jeux des studios cochés, formes équivalentes comprises', () => {
  const games = [G('A', { developers: ['Valve Corporation'] }), G('B', { developers: ['Valve'] }), G('C', { developers: ['Autre'] }), G('D', {})];
  const f = F.blankFilter();
  f.studios = ['Valve'];
  assert.deepStrictEqual(F.apply(games, f).map(g => g.title).sort(), ['A', 'B']);
  f.studios = ['Valve', 'Autre'];
  assert.strictEqual(F.apply(games, f).length, 3);
  assert.strictEqual(F.activeCount(f), 2);
  f.studios = [];
  assert.strictEqual(F.apply(games, f).length, 4);
  // collection « Studios » : les formes équivalentes sont réunies
  const many = [G('1', { developers: ['Valve'] }), G('2', { developers: ['Valve Corporation'] }), G('3', { developers: ['Valve, Inc.'] })];
  const col = F.collections(many).find(c => c.kind === 'studio');
  assert.ok(col && col.count === 3 && col.name === 'Valve', JSON.stringify(col && [col.name, col.count]));
  // liste à cocher : seulement les studios de la bibliothèque, formes réunies, les plus fournis d'abord
  assert.deepStrictEqual(F.studioFacet(many.concat([G('4', { developers: ['Autre'] }), G('5', { developers: ['Autre'] }), G('6', {})])), [{ value: 'Valve', count: 3 }, { value: 'Autre', count: 2 }]);
});

test('tris : date de sortie (récents d\'abord, inconnues à la fin) et plus anciens d\'abord', () => {
  const games = [
    G('Zelda II', { releaseDate: '1988', sagaName: 'Zelda' }),
    G('Zelda I', { releaseDate: '1986', sagaName: 'Zelda' }),
    G('Zelda Prequel', { releaseDate: '2011', sagaName: 'Zelda' }),
    G('Mario', { releaseDate: '1985', sagaName: 'Mario' }),
    G('Zeta', { releaseDate: '12 mars 2026' }),
    G('Alpha', { releaseDate: 'Bientôt' }),
    G('Beta', { releaseDate: '2020' })
  ];
  const sorted = sort => { const f = F.blankFilter(); f.sort = sort; return F.apply(games, f).map(g => g.title); };
  assert.deepStrictEqual(sorted('release'), ['Zeta', 'Beta', 'Zelda Prequel', 'Zelda II', 'Zelda I', 'Mario', 'Alpha']);
  assert.deepStrictEqual(sorted('releaseasc'), ['Mario', 'Zelda I', 'Zelda II', 'Zelda Prequel', 'Beta', 'Zeta', 'Alpha']);
});

test('fiche : date d\'achat et saga modifiables (valeurs contrôlées)', () => {
  const l = lib.emptyLibrary();
  const g = lib.upsert(l, { title: 'Hades', launcher: 'Steam', externalId: '1' }, '2026-12-01T10:00:00Z').game;
  lib.updateGame(l, g.id, { purchasedAt: '2024-03-09', sagaName: '  Hades  ' }, '2026-12-02T10:00:00Z');
  assert.strictEqual(g.purchasedAt, '2024-03-09');
  assert.strictEqual(g.sagaName, 'Hades');
  lib.updateGame(l, g.id, { purchasedAt: '09/03/2024' }, '2026-12-02T10:00:00Z');
  assert.strictEqual(g.purchasedAt, '2024-03-09', 'date invalide ignorée');
  lib.updateGame(l, g.id, { purchasedAt: '', sagaName: '' }, '2026-12-02T10:00:00Z');
  assert.strictEqual(g.purchasedAt, ''); assert.strictEqual(g.sagaName, '');
  lib.updateGame(l, g.id, { purchasedAt: '2024-13-45' }, '2026-12-02T10:00:00Z');
  assert.strictEqual(g.purchasedAt, '', 'date impossible refusée');
});

test('fiche : provenance d\'un launcher choisie à la main (Steam Famille) — jamais écrasée par la synchronisation ; hors Steam aussi', () => {
  const l = lib.emptyLibrary();
  const g = lib.upsert(l, { title: 'Portal', launcher: 'Steam', externalId: '400', origin: 'owned', ownerId: '1' }, '2026-12-01T10:00:00Z').game;
  assert.strictEqual(g.sources[0].origin, 'owned');
  lib.updateSource(l, g.id, 0, { origin: 'family' });
  assert.strictEqual(g.sources[0].origin, 'family');
  assert.strictEqual(g.sources[0].originManual, true);
  lib.upsert(l, { title: 'Portal', launcher: 'Steam', externalId: '400', origin: 'owned', ownerId: '1' }, '2026-12-02T10:00:00Z');
  assert.strictEqual(g.sources[0].origin, 'family', 'la synchro ne défait pas ton choix');
  assert.strictEqual(F.isFamily(g), true);
  lib.updateSource(l, g.id, 0, { origin: '' });   // retour au choix automatique
  assert.strictEqual(g.sources[0].originManual, undefined);
  lib.upsert(l, { title: 'Portal', launcher: 'Steam', externalId: '400', origin: 'owned', ownerId: '1' }, '2026-12-03T10:00:00Z');
  assert.strictEqual(g.sources[0].origin, 'owned');
  lib.updateSource(l, g.id, 0, { origin: 'nimporte' });
  assert.strictEqual(g.sources[0].origin, 'owned', 'valeur inconnue ignorée');
});

test('heures saisies à la main : un temps mesuré plus grand est remis à zéro (ta valeur fait foi)', () => {
  const l = lib.emptyLibrary();
  const g = lib.upsert(l, { title: 'X', launcher: 'Steam', externalId: '9', hours: 5 }, '2026-12-01T10:00:00Z').game;
  g.sources[0].localHours = 8;
  assert.strictEqual(F.gameHours(g), 8);
  lib.updateSource(l, g.id, 0, { hours: 3 });
  assert.strictEqual(g.sources[0].hours, 3);
  assert.strictEqual(g.sources[0].localHours, 0);
  assert.strictEqual(F.gameHours(g), 3);
});

test('fiche : studio et éditeur modifiables (couche utilisateur), rétablissables ; la synchro ne les écrase pas', () => {
  const l = lib.emptyLibrary();
  const g = lib.upsert(l, { title: 'Hades', launcher: 'Steam', externalId: '1', developers: ['Supergiant Games'], publishers: ['Supergiant Games'] }, '2026-12-01T10:00:00Z').game;
  lib.updateGame(l, g.id, { developers: 'Supergiant, Autre', publishers: 'Moi' }, '2026-12-02T10:00:00Z');
  assert.deepStrictEqual(g.developers, ['Supergiant', 'Autre']);
  assert.deepStrictEqual(g.publishers, ['Moi']);
  lib.upsert(l, { title: 'Hades', launcher: 'Steam', externalId: '1', developers: ['Supergiant Games, Inc.'] }, '2026-12-03T10:00:00Z');
  assert.deepStrictEqual(g.developers, ['Supergiant', 'Autre'], 'ta version reste');
  lib.updateGame(l, g.id, { reset: ['developers'] }, '2026-12-04T10:00:00Z');
  assert.ok(g.developers.includes('Supergiant Games, Inc.'), 'l\'original (boutique) réapparaît');
  assert.deepStrictEqual(F.studiosOf(g), ['Supergiant Games'], 'les deux écritures comptent pour un seul studio');
});

test('Steam : la prise en charge de la manette (totale / partielle) devient une catégorie Omni', () => {
  const steam = require('../src/core/steam');
  assert.deepStrictEqual(steam.mapCategory('Prise en charge totale de la manette'), ['Manette']);
  assert.deepStrictEqual(steam.mapCategory('Full controller support'), ['Manette']);
  assert.deepStrictEqual(steam.mapCategory('Prise en charge partielle de la manette'), ['Manette partielle']);
  assert.deepStrictEqual(steam.mapCategory('Partial Controller Support'), ['Manette partielle']);
  assert.deepStrictEqual(steam.mapCategory('Jeu solo'), ['Solo']);
});

test('plusieurs plateformes à la fois : le jeu doit être sur l\'une des plateformes cochées', () => {
  const mk = (title, ...ls) => ({ id: title, title, sources: ls.map(l => ({ launcher: l })), genres: [], developers: [] });
  const games = [mk('A', 'Steam'), mk('B', 'Epic'), mk('C', 'GOG'), mk('D', 'Steam', 'Epic')];
  const f = F.blankFilter();
  f.launchers = ['Steam', 'GOG'];
  assert.deepStrictEqual(F.apply(games, f).map(g => g.title).sort(), ['A', 'C', 'D']);
  assert.strictEqual(F.activeCount(f), 2);
  f.launchers = [];
  assert.strictEqual(F.apply(games, f).length, 4);
  f.launcher = 'Epic';   // ancien filtre à une seule plateforme : toujours compris
  assert.deepStrictEqual(F.apply(games, f).map(g => g.title).sort(), ['B', 'D']);
});

test('saut alphabétique : lettre d\'un titre, lettres présentes, lettre suivante / précédente', () => {
  assert.strictEqual(F.letterOf('Éclipse'), 'E');
  assert.strictEqual(F.letterOf('  « Alan Wake »'), 'A');
  assert.strictEqual(F.letterOf('7 Days to Die'), '#');
  assert.strictEqual(F.letterOf(''), '#');
  assert.strictEqual(F.letterOf(null), '#');
  const list = ['7 Days', 'Alan', 'Alice', 'Bastion', 'Celeste', 'Cuphead', 'Hades', 'Zelda'].map(title => ({ title }));
  assert.deepStrictEqual(F.lettersOf(list), ['#', 'A', 'B', 'C', 'H', 'Z']);
  assert.strictEqual(F.letterIndex(list, 'C'), 4);
  assert.strictEqual(F.letterIndex(list, 'Q'), -1);
  // suivant
  let r = F.stepLetter(list, 1, 1);               // sur Alan → B
  assert.deepStrictEqual([r.letter, r.index], ['B', 3]);
  r = F.stepLetter(list, 7, 1);                    // sur Zelda → on reboucle sur #
  assert.deepStrictEqual([r.letter, r.index], ['#', 0]);
  // précédent : d'abord le début de la lettre en cours, puis la lettre d'avant
  r = F.stepLetter(list, 2, -1);                   // sur Alice (2e du A) → début des A
  assert.deepStrictEqual([r.letter, r.index], ['A', 1]);
  r = F.stepLetter(list, 1, -1);                   // sur Alan (début des A) → #
  assert.deepStrictEqual([r.letter, r.index], ['#', 0]);
  r = F.stepLetter(list, 0, -1);                   // début de la liste → on reboucle sur Z
  assert.deepStrictEqual([r.letter, r.index], ['Z', 7]);
  assert.strictEqual(F.stepLetter([], 0, 1), null);
  // Maj + lettre : la lettre elle-même, sinon la suivante présente
  assert.strictEqual(F.nearestLetter(list, 'H'), 'H');
  assert.strictEqual(F.nearestLetter(list, 'D'), 'H');
  assert.strictEqual(F.nearestLetter(list, 'Y'), 'Z');
  assert.strictEqual(F.nearestLetter(list.slice(0, 3), 'M'), 'A', 'après la dernière lettre : la dernière présente');
  assert.strictEqual(F.nearestLetter([], 'A'), '');
});

test('manette : prise en charge d\'après les catégories (totale, partielle, inconnue)', () => {
  assert.strictEqual(F.padSupport({ categories: ['Solo', 'Manette'] }), 'full');
  assert.strictEqual(F.padSupport({ categories: ['Solo', 'Manette partielle'] }), 'partial');
  assert.strictEqual(F.padSupport({ categories: ['Solo'] }), '');
  assert.strictEqual(F.padSupport({}), '');
});
