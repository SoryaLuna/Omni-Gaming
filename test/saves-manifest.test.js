'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/core/saves/manifest');

// Extrait écrit dans le même style que le vrai manifeste Ludusavi (YAML « serde » : clés entre guillemets quand il le faut, {} vides…).
const SAMPLE = `
7 Days to Die:
  files:
    <home>/.local/share/7DaysToDie/Saves:
      when:
        - os: linux
      tags:
        - save
    <winAppData>/7DaysToDie/Saves:
      when:
        - os: windows
      tags:
        - save
    <winAppData>/7DaysToDie/GeneratedWorlds:
      tags:
        - config
  installDir:
    7 Days To Die: {}
  steam:
    id: 251570
  gog:
    id: 1423049311
  id:
    steamExtra:
      - 294420
Baldur's Gate 3:
  files:
    <winLocalAppData>/Larian Studios/Baldur's Gate 3/PlayerProfiles:
      tags:
        - save
      when:
        - os: windows
          store: steam
        - os: windows
          store: gog
    <base>/Data/Saves:
      tags:
        - save
  installDir:
    Baldurs Gate 3: {}
  steam:
    id: 1086940
"Warhammer 40,000: Space Marine":
  files:
    <winDocuments>/THQ/Warhammer 40,000 Space Marine:
      tags: [save, config]
  installDir:
    Warhammer 40000 Space Marine: {}
  steam:
    id: 55150
Space Marine Alias:
  alias: "Warhammer 40,000: Space Marine"
Registry Only Game:
  registry:
    HKEY_CURRENT_USER/Software/Foo:
      tags:
        - save
Mac Only Game:
  files:
    <home>/Library/Application Support/Mac:
      when:
        - os: mac
      tags:
        - save
Untagged Game:
  files:
    <base>/save.dat: {}
  steam:
    id: 99
# commentaire
Weird Notes Game:
  files:
    <base>/s.sav:
      tags:
        - save
  notes: |
    Ligne un
    Ligne deux: avec deux points
  steam:
    id: 1234
`;

// Un petit texte YAML, découpé en lignes comme le fait parseManifest.
const yaml = text => M.parseLines(text.split('\n').map(l => M.stripComment(l)).filter(l => l.trim()).map(l => ({ indent: l.length - l.trimStart().length, text: l.trimStart() })));

test('YAML : tableaux, listes d\'objets, {} , [] et guillemets', () => {
  const v = yaml('a:\n  b:\n    - os: windows\n      store: steam\n    - os: linux\n  c: {}\n  d: [x, "y, z"]\n  e: "q\\"r"\n  f: \'it\'\'s\'\n  g: 12\n  h: true\n  i:\n  j: ~\n');
  assert.deepStrictEqual(v, { a: { b: [{ os: 'windows', store: 'steam' }, { os: 'linux' }], c: {}, d: ['x', 'y, z'], e: 'q"r', f: 'it\'s', g: 12, h: true, i: null, j: null } });
});

test('YAML : liste au même niveau que sa clé, commentaires, lignes vides', () => {
  const v = yaml('# début\nk:\n- a\n- b\n\nm: 1 # fin\n');
  assert.deepStrictEqual(v, { k: ['a', 'b'], m: 1 });
});

test('YAML : clés avec deux-points dans un chemin Windows ou entre guillemets', () => {
  const v = yaml('"C:/Users/x: y/z":\n  t: 1\nD:/jeux/a.sav:\n  t: 2\n');
  assert.deepStrictEqual(v, { 'C:/Users/x: y/z': { t: 1 }, 'D:/jeux/a.sav': { t: 2 } });
});

test('parseManifest (Windows) : jeux, ids, dossiers, fichiers filtrés par système', async () => {
  const r = await M.parseManifest(SAMPLE, { os: 'windows' });
  assert.strictEqual(r.skipped, 0);
  const by = Object.fromEntries(r.entries.map(e => [e.name, e]));
  assert.ok(by['7 Days to Die']);
  assert.deepStrictEqual(by['7 Days to Die'].steam, [251570, 294420]);
  assert.deepStrictEqual(by['7 Days to Die'].gog, [1423049311]);
  assert.deepStrictEqual(by['7 Days to Die'].dirs, ['7 Days To Die']);
  const paths = by['7 Days to Die'].files.map(f => f.p);
  assert.ok(paths.includes('<winAppData>/7DaysToDie/Saves'));
  assert.ok(!paths.includes('<home>/.local/share/7DaysToDie/Saves'), 'le chemin Linux est écarté sous Windows');
  const cfg = by['7 Days to Die'].files.find(f => f.p.endsWith('GeneratedWorlds'));
  assert.strictEqual(cfg.t, 'c');
  assert.strictEqual(by['7 Days to Die'].files.find(f => f.p.endsWith('Saves')).t, 's');
});

test('parseManifest : conditions « store », clés entre guillemets, étiquettes en ligne', async () => {
  const r = await M.parseManifest(SAMPLE, { os: 'windows' });
  const bg = r.entries.find(e => e.name === 'Baldur\'s Gate 3');
  const prof = bg.files.find(f => f.p.includes('PlayerProfiles'));
  assert.deepStrictEqual(prof.w, [{ os: 'windows', store: 'steam' }, { os: 'windows', store: 'gog' }]);
  assert.strictEqual(bg.files.find(f => f.p === '<base>/Data/Saves').w, undefined);
  const wh = r.entries.find(e => e.name === 'Warhammer 40,000: Space Marine');
  assert.ok(wh, 'nom avec deux-points entre guillemets');
  assert.strictEqual(wh.files[0].t, 's');
});

test('parseManifest : alias gardé, registre seul et autre système écartés, sans étiquette = ""', async () => {
  const r = await M.parseManifest(SAMPLE, { os: 'windows' });
  const names = r.entries.map(e => e.name);
  assert.ok(names.includes('Space Marine Alias'));
  assert.strictEqual(r.entries.find(e => e.name === 'Space Marine Alias').alias, 'Warhammer 40,000: Space Marine');
  assert.ok(!names.includes('Registry Only Game'), 'le registre Windows n\'est jamais lu');
  assert.ok(!names.includes('Mac Only Game'));
  assert.strictEqual(r.entries.find(e => e.name === 'Untagged Game').files[0].t, '');
  assert.ok(names.includes('Weird Notes Game'), 'un champ notes sur plusieurs lignes ne gêne pas');
  assert.deepStrictEqual(r.entries.find(e => e.name === 'Weird Notes Game').steam, [1234]);
});

test('parseManifest (Linux) : chemins Linux et Windows gardés (jeux lancés avec Proton), mac écarté', async () => {
  const r = await M.parseManifest(SAMPLE, { os: 'linux' });
  const g = r.entries.find(e => e.name === '7 Days to Die');
  const saves = g.files.filter(f => f.p.includes('Saves'));
  assert.ok(saves.some(f => f.p === '<home>/.local/share/7DaysToDie/Saves'), 'le chemin Linux reste');
  assert.ok(saves.filter(f => f.p !== '<home>/.local/share/7DaysToDie/Saves').every(f => !f.w || f.w.some(c => !c.os || c.os === 'windows' || c.os === 'linux')), 'les autres gardent leur condition « windows »');
  assert.ok(!r.entries.some(e => e.name === 'Mac Only Game'));
});

test('parseManifest : une entrée abîmée est sautée, les autres restent', async () => {
  const bad = 'Bon:\n  files:\n    <base>/a:\n      tags: [save]\nMauvais:\n  files:\n    <base>/b:\n      when: [{os: windows\nSuivant:\n  files:\n    <base>/c:\n      tags: [save]\n';
  const r = await M.parseManifest(bad, { os: 'windows' });
  const names = r.entries.map(e => e.name);
  assert.ok(names.includes('Bon') && names.includes('Suivant'));
});

test('parseManifest : texte vide, fins de ligne Windows, gros fichier sans erreur', async () => {
  assert.deepStrictEqual((await M.parseManifest('', {})).entries, []);
  const crlf = await M.parseManifest(SAMPLE.replace(/\n/g, '\r\n'), { os: 'windows' });
  assert.ok(crlf.entries.find(e => e.name === '7 Days to Die'));
  let big = '';
  for (let i = 0; i < 3000; i++) big += 'Jeu ' + i + ':\n  files:\n    <winAppData>/Jeu' + i + '/save:\n      tags:\n        - save\n  steam:\n    id: ' + (1000 + i) + '\n';
  const t0 = Date.now();
  const r = await M.parseManifest(big, { os: 'windows' });
  assert.strictEqual(r.entries.length, 3000);
  assert.ok(Date.now() - t0 < 5000);
});

test('nameKey : ™ ® accents, ponctuation et « & » ne gênent pas la comparaison', () => {
  assert.strictEqual(M.nameKey('Baldur\'s Gate 3™'), M.nameKey('Baldurs Gate 3'));
  assert.strictEqual(M.nameKey('Warhammer 40,000: Space Marine'), 'warhammer 40 000 space marine');
  assert.strictEqual(M.nameKey('Tom & Jerry'), M.nameKey('Tom and Jerry'));
  assert.strictEqual(M.nameKey('Pokémon'), 'pokemon');
});

test('buildLookup : Steam d\'abord, puis GOG, puis le nom ; un alias mène au jeu principal ; pas de faux jeu', async () => {
  const r = await M.parseManifest(SAMPLE, { os: 'windows' });
  const L = M.buildLookup(r.entries);
  assert.strictEqual(L.find({ title: 'Autre nom', sources: [{ launcher: 'Steam', externalId: '251570' }] }).name, '7 Days to Die');
  assert.strictEqual(L.find({ title: 'x', sources: [{ launcher: 'GOG', externalId: '1423049311' }] }).name, '7 Days to Die');
  assert.strictEqual(L.find({ title: 'Baldurs Gate 3', sources: [{ launcher: 'Epic', externalId: 'abc' }] }).name, 'Baldur\'s Gate 3');
  assert.strictEqual(L.find({ title: 'Space Marine Alias', sources: [] }).name, 'Warhammer 40,000: Space Marine');
  assert.strictEqual(L.find({ title: 'Jeu inconnu', sources: [{ launcher: 'Steam', externalId: '5' }] }), null);
  assert.strictEqual(L.find({ title: 'Registry Only Game', sources: [] }), null);
});
