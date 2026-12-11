'use strict';
const test = require('node:test');
const assert = require('node:assert');
const W = require('../src/shared/whattoplay');

let n = 0;
const game = (title, o) => Object.assign({
  id: 'g' + (++n), title, genres: [], categories: [], description: '', releaseDate: '2018-05-01', favorite: false, addedAt: '2020-01-01T00:00:00Z',
  sources: [{ launcher: 'Steam', externalId: String(1000 + n), installed: false, hours: 0 }]
}, o || {});
const installed = (title, o) => game(title, Object.assign({ sources: [{ launcher: 'Steam', externalId: String(5000 + (++n)), installed: true, hours: 0 }] }, o || {}));
const rng0 = () => 0;

function library() {
  return [
    installed('Forest Quest', { genres: ['Aventure', 'RPG'], categories: ['Solo'], description: 'An open world adventure in a fantasy kingdom with dragons.' }),
    installed('Pixel Puzzle', { genres: ['Puzzle', 'Indépendant', 'Occasionnel'], categories: ['Solo'], description: 'A relaxing pixel art puzzle game.', releaseDate: '2012-02-02' }),
    installed('Speed Racer', { genres: ['Course automobile', 'Sport'], categories: ['Solo', 'Multijoueur'], description: 'Racing at full speed.' }),
    game('Zombie Siege', { genres: ['Action', 'Tir'], categories: ['Solo', 'Coop'], description: 'Survival shooter with zombies. Co-op up to four players.' }),
    game('Tiny Farm', { genres: ['Simulation', 'Occasionnel', 'Indépendant'], categories: ['Solo'], description: 'A cozy farming game. Relax and chill.', releaseDate: '2021-03-03' }),
    game('Mega Epic 5', { genres: ['Action', 'RPG', 'Aventure'], categories: ['Solo'], description: 'Huge open world with loot and levels.', releaseDate: '2022-06-06' }),
    game('Mega Epic 4', { genres: ['Action', 'RPG', 'Aventure'], categories: ['Solo'], description: 'Huge open world with loot and levels.', releaseDate: '2019-06-06' }),
    game('Tactics Master', { genres: ['Stratégie', 'Tour par tour'], categories: ['Solo', 'Multijoueur'], description: 'Turn-based strategy.' }),
    game('Mystery Manor', { genres: ['Point-and-click', 'Aventure'], categories: ['Solo'], description: 'A dark mystery with a great story.', releaseDate: '2009-09-09' }),
    game('Fight Club Arena', { genres: ['Combat', 'Action'], categories: ['Solo', 'Multijoueur'], description: 'Fighting game.' }),
    game('Dungeon Dash Beta', { genres: ['Action'], description: 'Test build.' }),
    game('Forest Quest Original Soundtrack', { genres: [] })
  ];
}

test('la banque de questions est assez fournie et bien formée', () => {
  assert.ok(W.QUESTIONS.length >= 12, 'au moins 12 questions pour en tirer 5 à 10');
  const ids = new Set();
  for (const q of W.QUESTIONS) {
    assert.ok(q.id && q.text && !ids.has(q.id), 'identifiant unique : ' + q.id);
    ids.add(q.id);
    assert.ok(q.options.length >= 2, q.id + ' : au moins deux réponses');
    const oid = new Set();
    for (const o of q.options) {
      assert.ok(o.id && o.label && !oid.has(o.id), q.id + ' : réponse sans identifiant ou en double');
      oid.add(o.id);
      if (!o.any) {
        const has = o.hard || o.g || o.ng || o.c || o.w || o.hours || o.year || o.fav || o.pad || o.added || o.idle;
        assert.ok(has, q.id + '/' + o.id + ' : une réponse sans critère ne sert à rien');
      }
    }
  }
  assert.ok(W.MIN_Q === 5 && W.MAX_Q === 10);
});

test('playable : ignore bandes originales et bêtas, garde un seul exemplaire (l\'installé de préférence)', () => {
  const a = game('Same Game'); const b = installed('Same Game');
  const list = W.playable([a, b, game('Soundtrack Hero Original Soundtrack'), game('Thing Beta')]);
  const titles = list.map(g => g.title);
  assert.ok(!titles.some(t => /Soundtrack/.test(t)));
  assert.strictEqual(titles.filter(t => t === 'Same Game').length, 1);
  assert.strictEqual(list.find(g => g.title === 'Same Game').id, b.id);
});

test('rank : « déjà installé » ne garde que les jeux installés', () => {
  const r = W.rank(library(), [{ q: 'install', picks: ['installed'] }], { rng: rng0 });
  assert.ok(r.length >= 3);
  assert.ok(r.every(x => x.game.sources.some(s => s.installed)));
});

test('rank : « gros jeu à installer » exclut les jeux installés et les petits', () => {
  const r = W.rank(library(), [{ q: 'install', picks: ['big'] }], { rng: rng0 });
  const titles = r.map(x => x.game.title);
  assert.ok(titles.includes('Mega Epic 5'));
  assert.ok(!titles.includes('Forest Quest'));      // installé
  assert.ok(!titles.includes('Tiny Farm'));         // petit jeu indépendant
  assert.ok(!titles.includes('Mystery Manor'));     // ancien
});

test('rank : « rapide à télécharger » garde les petits jeux non installés', () => {
  const r = W.rank(library(), [{ q: 'install', picks: ['quick'] }], { rng: rng0 });
  const titles = r.map(x => x.game.title);
  assert.ok(titles.includes('Tiny Farm'));
  assert.ok(titles.includes('Mystery Manor'));
  assert.ok(!titles.includes('Mega Epic 5'));
  assert.ok(!titles.includes('Pixel Puzzle'));      // installé
});

test('rank : taille réelle connue prioritaire sur l\'estimation', () => {
  const g = game('Big Indie', { genres: ['Indépendant', 'Puzzle'] });
  const small = W.rank([g], [{ q: 'install', picks: ['quick'] }], { rng: rng0 });
  assert.strictEqual(small.length, 1);
  const real = W.rank([g], [{ q: 'install', picks: ['quick'] }], { rng: rng0, sizes: { [g.id]: 40 * 1024 * 1024 * 1024 } });
  assert.strictEqual(real.length, 0);
});

test('rank : les envies font remonter les bons jeux', () => {
  const lib = library();
  const adv = W.rank(lib, [{ q: 'mood', picks: ['adventure'] }], { rng: rng0 });
  assert.ok(['Forest Quest', 'Mystery Manor', 'Mega Epic 5', 'Mega Epic 4'].includes(adv[0].game.title));
  const race = W.rank(lib, [{ q: 'mood', picks: ['race'] }], { rng: rng0 });
  assert.strictEqual(race[0].game.title, 'Speed Racer');
  const survive = W.rank(lib, [{ q: 'mood', picks: ['survival'] }], { rng: rng0 });
  assert.strictEqual(survive[0].game.title, 'Zombie Siege');
  const chill = W.rank(lib, [{ q: 'mood', picks: ['chill'] }], { rng: rng0 });
  assert.ok(['Tiny Farm', 'Pixel Puzzle'].includes(chill[0].game.title));
});

test('rank : plusieurs envies cochées s\'additionnent, « peu importe » ne change rien', () => {
  const lib = library();
  const both = W.rank(lib, [{ q: 'mood', picks: ['race', 'think'] }], { rng: rng0 }).slice(0, 3).map(r => r.game.title);
  assert.ok(both.includes('Speed Racer') && (both.includes('Tactics Master') || both.includes('Pixel Puzzle')));
  const a = W.rank(lib, [], { rng: rng0 }).map(r => r.game.id);
  const b = W.rank(lib, [{ q: 'mood', picks: ['any'] }], { rng: rng0 }).map(r => r.game.id);
  assert.deepStrictEqual(a, b);
});

test('rank : « jamais lancé », « favoris », « récent », « coop » agissent', () => {
  const lib = library();
  lib[0].sources[0].hours = 50;     // Forest Quest beaucoup joué
  assert.ok(W.rank(lib, [{ q: 'fresh', picks: ['loved'] }], { rng: rng0 })[0].game.title === 'Forest Quest');
  assert.notStrictEqual(W.rank(lib, [{ q: 'fresh', picks: ['new'] }], { rng: rng0 })[0].game.title, 'Forest Quest');
  const fav = lib.find(g => g.title === 'Tactics Master'); fav.favorite = true;
  assert.strictEqual(W.rank(lib, [{ q: 'fav', picks: ['fav'] }], { rng: rng0 })[0].game.title, 'Tactics Master');
  const rec = W.rank(lib, [{ q: 'era', picks: ['recent'] }], { rng: rng0 }).slice(0, 2).map(r => r.game.title).sort();
  assert.deepStrictEqual(rec, ['Mega Epic 5', 'Tiny Farm']);
  assert.strictEqual(W.rank(lib, [{ q: 'company', picks: ['coop'] }], { rng: rng0 })[0].game.title, 'Zombie Siege');
});

test('rank : le hasard ne bouscule pas un net écart de score', () => {
  const lib = library();
  for (let i = 0; i < 20; i++) {
    const r = W.rank(lib, [{ q: 'mood', picks: ['race'] }], { rng: Math.random });
    assert.strictEqual(r[0].game.title, 'Speed Racer');
  }
});

test('nextQuestion : « installation » d\'abord, puis les envies ; 5 à 10 questions, jamais deux fois la même', () => {
  const lib = library();
  const answers = [];
  const asked = [];
  let q;
  while ((q = W.nextQuestion(lib, answers, { rng: rng0 }))) {
    assert.ok(!asked.includes(q.id), 'question répétée : ' + q.id);
    asked.push(q.id);
    const pick = q.options.find(o => !o.any) || q.options[0];
    answers.push({ q: q.id, picks: [pick.id] });
    assert.ok(asked.length <= 10);
  }
  assert.strictEqual(asked[0], 'install');
  assert.strictEqual(asked[1], 'mood');
  assert.ok(asked.length >= 5 && asked.length <= 10, 'nombre de questions : ' + asked.length);
});

test('nextQuestion : s\'arrête à 10 questions au plus', () => {
  const lib = library();
  const answers = W.QUESTIONS.slice(0, 10).map(q => ({ q: q.id, picks: ['any'] }));
  assert.strictEqual(W.nextQuestion(lib, answers, { rng: rng0 }), null);
});

test('nextQuestion : bibliothèque vide ou sans jeu qui convienne → null', () => {
  assert.strictEqual(W.nextQuestion([], [], {}), null);
  assert.strictEqual(W.nextQuestion(null, [], {}), null);
});

test('suggest : 1 à 3 jeux, pas deux de la même saga', () => {
  const lib = library();
  const r = W.suggest(lib, [{ q: 'mood', picks: ['adventure', 'rpg'] }], { rng: rng0 });
  assert.ok(r.picks.length >= 1 && r.picks.length <= 3);
  const titles = r.picks.map(p => p.game.title);
  assert.ok(!(titles.includes('Mega Epic 5') && titles.includes('Mega Epic 4')), 'deux jeux de la même saga : ' + titles.join(', '));
  assert.ok(r.picks.every(p => Array.isArray(p.reasons)));
});

test('suggest : un seul jeu quand l\'un domine nettement', () => {
  const lib = library();
  const r = W.suggest(lib, [{ q: 'mood', picks: ['race'] }, { q: 'company', picks: ['versus'] }, { q: 'think', picks: ['reflex'] }], { rng: rng0 });
  assert.strictEqual(r.picks[0].game.title, 'Speed Racer');
});

test('suggest : sans aucun jeu installé, le filtre est relâché et on le dit', () => {
  const lib = library().filter(g => !g.sources.some(s => s.installed));
  const r = W.suggest(lib, [{ q: 'install', picks: ['installed'] }, { q: 'mood', picks: ['action'] }], { rng: rng0 });
  assert.strictEqual(r.relaxed, true);
  assert.ok(r.picks.length >= 1);
});

test('suggest : bibliothèque vide → aucune proposition, sans erreur', () => {
  const r = W.suggest([], [{ q: 'install', picks: ['installed'] }], { rng: rng0 });
  assert.deepStrictEqual(r.picks, []);
  assert.strictEqual(W.suggest(undefined, undefined).picks.length, 0);
});

test('suggest : « autre proposition » exclut les jeux déjà proposés', () => {
  const lib = library();
  const a = W.suggest(lib, [{ q: 'mood', picks: ['adventure'] }], { rng: rng0 });
  const b = W.suggest(lib, [{ q: 'mood', picks: ['adventure'] }], { rng: rng0, exclude: a.picks.map(p => p.game.id) });
  assert.ok(b.picks.length >= 1);
  assert.ok(b.picks.every(p => !a.picks.some(x => x.game.id === p.game.id)));
});

test('jeux sans genre, sans description ni source : aucune erreur', () => {
  const odd = [{ id: 'x1', title: 'Bizarre' }, { id: 'x2', title: 'Autre', sources: [] }, { id: 'x3', title: 'Troisième', genres: null, categories: null, description: null, sources: null }];
  const answers = W.QUESTIONS.map(q => ({ q: q.id, picks: [q.options[0].id] }));
  assert.doesNotThrow(() => W.rank(odd, answers, {}));
  assert.doesNotThrow(() => W.suggest(odd, answers, {}));
  assert.doesNotThrow(() => W.nextQuestion(odd, [], {}));
});

test('sizeClass : estimation selon le genre et l\'année', () => {
  assert.strictEqual(W.sizeClass(game('A', { genres: ['Puzzle', 'Indépendant'] })), 'small');
  assert.strictEqual(W.sizeClass(game('B', { genres: ['Action', 'RPG'], releaseDate: '2021-01-01' })), 'big');
  assert.strictEqual(W.sizeClass(game('C', { genres: [] })), 'unknown');
  assert.strictEqual(W.sizeClass(game('D', { genres: ['Action'], releaseDate: '2003-01-01' })), 'small');
});

test('question « joué récemment ou laissé de côté » : trie selon la date du dernier lancement', () => {
  const now = Date.parse('2026-06-15T12:00:00Z');
  const day = 86400000;
  const iso = n => new Date(now - n * day).toISOString();
  const recent = { id: 'a', title: 'Récent', lastLaunchedAt: iso(5), sources: [] };
  const dusty = { id: 'b', title: 'Oublié', lastLaunchedAt: iso(400), sources: [] };
  const never = { id: 'c', title: 'Jamais', sources: [] };
  const q = W.QUESTIONS.find(x => x.id === 'lastplay');
  assert.ok(q, 'la question existe');
  const opt = id => q.options.find(o => o.id === id);
  assert.ok(W.optionScore(opt('recent'), recent, now) > 0 && W.optionScore(opt('recent'), dusty, now) === 0 && W.optionScore(opt('recent'), never, now) === 0);
  assert.ok(W.optionScore(opt('dusty'), dusty, now) > 0 && W.optionScore(opt('dusty'), recent, now) === 0);
  assert.ok(W.optionScore(opt('never'), never, now) > 0 && W.optionScore(opt('never'), recent, now) === 0);
});

test('plusieurs questions de goûts acceptent plusieurs réponses', () => {
  for (const id of ['mood', 'company', 'look', 'world', 'view']) assert.ok(W.QUESTIONS.find(q => q.id === id).multi, id + ' : plusieurs réponses');
});
