'use strict';
// 0.25 : sagas détectées automatiquement (liste intégrée + titre), saisie manuelle prioritaire ; 0.26 : les jeux d'une saga sont rangés par date de sortie.
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/shared/sagas');
const F = require('../src/shared/filter');

let n = 0;
const G = (title, extra) => Object.assign({ id: 'g' + (++n), title, sources: [{ launcher: 'Steam', installed: false }], genres: [], categories: [] }, extra || {});
const names = (grp) => grp.games.map(g => g.title);
const groupOf = (games, name) => S.index(games).groups.find(x => x.name === name);

test('titre simplifié : sans ®™, édition, remastered, parenthèses', () => {
  assert.strictEqual(S.baseTitle('Batman™ Arkham City - Game of the Year Edition'), 'batman arkham city');
  assert.strictEqual(S.baseTitle('Tomb Raider GOTY'), 'tomb raider');
  assert.strictEqual(S.baseTitle('BioShock 2 Remastered'), 'bioshock 2');
  assert.strictEqual(S.baseTitle('DOOM (2016)'), 'doom');
  assert.strictEqual(S.baseTitle('Fallout 3: Game of the Year Edition'), 'fallout 3');
  assert.strictEqual(S.numberOf('Dark Souls III'), 3);
  assert.strictEqual(S.numberOf('Borderlands 2'), 2);
  assert.strictEqual(S.numberOf('Hades'), 0);
});

test('détection par le titre : suites numérotées, sous-titres, deux premiers mots', () => {
  const games = [G('Torchlight'), G('Torchlight II'), G('Borderlandish 2'), G('Borderlandish: The Pre-Sequel'), G('Solitaire Duel'), G('Rainbow Six Siege'), G('Rainbow Six Extraction')];
  const idx = S.index(games);
  const cols = idx.groups.filter(x => x.collection).map(x => x.name).sort();
  assert.deepStrictEqual(cols, ['Borderlandish', 'Rainbow Six', 'Torchlight']);
  assert.strictEqual(S.sagaNameOf(games, games[4]), '', 'un jeu seul n\'est dans aucune saga');
});

test('une saga demande deux jeux différents : deux éditions du même jeu, une bêta ou une bande originale n\'en font pas une', () => {
  const games = [G('Barony'), G('Barony (Beta)'), G('Control'), G('Control Ultimate Edition'), G('Chivalry 2'), G('Chivalry 2 - Public Testing'),
    G('Q.U.B.E. 2'), G('Q.U.B.E. 2 Soundtrack'), G('Hellblade: Senua\'s Sacrifice'), G('Hellblade: Senua\'s Sacrifice VR Edition')];
  assert.deepStrictEqual(S.index(games).groups.filter(x => x.collection), []);
});

test('pas de fausse saga avec un mot de liaison ou un mot courant en commun', () => {
  const games = [G('Guild of Ascension'), G('Guild of Dungeoneering'), G('Tower of Fantasy'), G('Tower of Time'), G('Heroes of Loot'), G('Heroes of the Lance'),
    G('Dead Cells'), G('Dead Space Remake'), G('Black Desert'), G('Black Book'), G('Planet Zoo'), G('Planet Coaster'), G('Portal 2'), G('Portal Knights'), G('LEGO The Hobbit'), G('LEGO The Lord of the Rings')];
  const found = S.index(games).groups.filter(x => x.collection).map(x => x.name);
  assert.deepStrictEqual(found.filter(x => !/Dead Space/.test(x)), [], found.join(', '));
});

test('préfixe d\'éditeur ignoré (Marvel\'s, Tom Clancy\'s, Sid Meier\'s) et nom d\'affichage avec les vraies majuscules', () => {
  const sp = [G('Marvel’s Spider-Man Remastered'), G('Marvel\'s Spider-Man: Miles Morales'), G('Marvel\'s Spider-Man 2')];
  assert.strictEqual(S.index(sp).groups[0].name, 'Spider-Man');
  const cl = [G('Tom Clancy\'s Rainbow Six Siege'), G('Tom Clancy\'s Rainbow Six Extraction')];
  assert.strictEqual(S.index(cl).groups[0].name, 'Rainbow Six');
  const wg = [G('Wallace & Gromit: Muzzled!'), G('Wallace & Gromit: The Last Resort')];
  assert.strictEqual(S.index(wg).groups[0].name, 'Wallace & Gromit');
  const vm = [G('Vampire: The Masquerade - Reckoning of New York'), G('Vampire: The Masquerade - Swansong')];
  assert.strictEqual(S.index(vm).groups[0].name, 'Vampire: The Masquerade');
});

test('deux clés qui se contiennent donnent une seule saga (Naruto…)', () => {
  const games = [G('NARUTO SHIPPUDEN: Ultimate Ninja STORM 2'), G('NARUTO SHIPPUDEN: Ultimate Ninja STORM 4'), G('NARUTO SHIPPUDEN: Ultimate Ninja STORM 3 Full Burst'), G('NARUTO SHIPPUDEN: Ultimate Ninja STORM Revolution')];
  const cols = S.index(games).groups.filter(x => x.collection);
  assert.strictEqual(cols.length, 1);
  assert.strictEqual(cols[0].count, 4);
});

test('liste intégrée : les jeux d\'une saga sont rangés par date de sortie (plus d\'ordre d\'histoire)', () => {
  const fo = [G('Fallout 4', { releaseDate: '10 nov. 2015' }), G('Fallout: New Vegas', { releaseDate: '19 oct. 2010' }), G('Fallout 3: Game of the Year Edition', { releaseDate: '28 oct. 2008' }), G('Fallout 76', { releaseDate: '14 nov. 2018' })];
  assert.deepStrictEqual(names(groupOf(fo, 'Fallout')), ['Fallout 3: Game of the Year Edition', 'Fallout: New Vegas', 'Fallout 4', 'Fallout 76']);
  const bs = [G('BioShock 2', { releaseDate: '2010' }), G('BioShock', { releaseDate: '2007' }), G('BioShock Infinite', { releaseDate: '2013' })];
  assert.deepStrictEqual(names(groupOf(bs, 'BioShock')), ['BioShock', 'BioShock 2', 'BioShock Infinite']);
  // même mois : le jour décide ; une date inconnue passe à la fin
  const mix = [G('Mafia III: Definitive Edition'), G('Mafia II: Definitive Edition', { releaseDate: '2020-05-19' }), G('Mafia: Definitive Edition', { releaseDate: '2020-09-25' })];
  assert.deepStrictEqual(names(groupOf(mix, 'Mafia')), ['Mafia II: Definitive Edition', 'Mafia: Definitive Edition', 'Mafia III: Definitive Edition']);
});

test('à date égale ou sans date : numéro dans le titre, puis titre', () => {
  const games = [G('Torchlight II', { releaseDate: '20 sept. 2012' }), G('Torchlight', { releaseDate: '27 oct. 2009' }), G('Torchlight III', { releaseDate: '2020' })];
  assert.deepStrictEqual(names(S.index(games).groups[0]), ['Torchlight', 'Torchlight II', 'Torchlight III']);
  const noDate = [G('Evoland 2'), G('Evoland')];
  assert.deepStrictEqual(names(S.index(noDate).groups[0]), ['Evoland', 'Evoland 2']);
});

test('saisie à la main : prioritaire sur tout, regroupe des jeux sans rapport, « - » sort un jeu de toute saga', () => {
  const a = G('Fallout 4', { sagaName: 'Mon univers', releaseDate: '2015' });
  const b = G('Hades', { sagaName: 'mon  univers', releaseDate: '2018' });   // même saga (majuscules et espaces ignorés)
  const c = G('Fallout 3', { sagaName: '-' });
  const d = G('Fallout: New Vegas');
  const games = [a, b, c, d];
  const idx = S.index(games);
  assert.deepStrictEqual(names(groupOf(games, 'Mon univers')), ['Fallout 4', 'Hades'], 'rangés par date de sortie');
  assert.strictEqual(idx.byId.get(c.id), undefined, '« - » : aucune saga');
  assert.strictEqual(idx.byId.get(d.id).name, 'Fallout');
  assert.strictEqual(idx.byId.get(b.id).position, 2);
});

test('plus de tri « Saga / chronologique » : un tri inconnu retombe sur l\'ordre par défaut (ajout récent)', () => {
  assert.ok(!F.SORTS || !Object.keys(F.SORTS).includes('saga'));
  const games = [G('B', { addedAt: '2026-01-01T00:00:00Z' }), G('A', { addedAt: '2026-02-01T00:00:00Z' })];
  const f = F.blankFilter(); f.sort = 'saga';
  assert.deepStrictEqual(F.apply(games, f).map(g => g.title), ['A', 'B']);
});

test('collections « Sagas » : par ordre alphabétique, uniquement à partir de deux jeux ; filtre et tri sur un sous-ensemble inchangés', () => {
  const games = [G('Torchlight'), G('Torchlight II'), G('Alan Wake'), G('Alan Wake\'s American Nightmare'), G('Hades')];
  const cols = F.collections(games).filter(c => c.kind === 'saga');
  assert.deepStrictEqual(cols.map(c => c.name), ['Alan Wake', 'Torchlight']);
  assert.deepStrictEqual(cols.map(c => c.id), ['saga:Alan Wake', 'saga:Torchlight']);
  assert.deepStrictEqual(cols[1].games.map(g => g.title), ['Torchlight', 'Torchlight II']);
});

test('la détection ne casse rien sur une grosse bibliothèque (1 646 jeux, rapide)', () => {
  const games = [];
  for (let i = 0; i < 1646; i++) games.push(G('Jeu numéro ' + (i % 400) + ' épisode ' + i));
  const t0 = Date.now();
  S.build(games);
  assert.ok(Date.now() - t0 < 1500, 'trop lent : ' + (Date.now() - t0) + ' ms');
  assert.strictEqual(S.index(games), S.index(games), 'index mis en cache pour un même tableau');
});
