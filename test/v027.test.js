'use strict';
// Version 0.27.0 : bouton « Mettre à jour », collections personnelles, modes d'affichage, détection du PC, fréquence d'images…
const test = require('node:test');
const assert = require('node:assert');
const lib = require('../src/core/library');
const F = require('../src/shared/filter.js');

test('mise à jour : chaque launcher ouvre son propre endroit, seulement pour un jeu installé', () => {
  const U = (launcher, extra) => lib.launchCommand(Object.assign({ launcher, installed: true }, extra || {}), 'update');
  assert.deepStrictEqual(U('Steam', { externalId: '220' }), { type: 'uri', uri: 'steam://nav/downloads' });
  assert.deepStrictEqual(U('Epic'), { type: 'uri', uri: 'com.epicgames.launcher://' });
  assert.deepStrictEqual(U('GOG', { externalId: '1207658924' }), { type: 'uri', uri: 'goggalaxy://openGameView/1207658924' });
  assert.deepStrictEqual(U('GOG', { externalId: 'a&b' }), { type: 'uri', uri: 'goggalaxy://' }, 'identifiant douteux : on ouvre seulement Galaxy');
  assert.strictEqual(U('Amazon').uri, 'amazon-games://');
  assert.strictEqual(U('EA').uri, 'origin2://library/open');
  assert.strictEqual(U('Ubisoft').uri, 'uplay://');
  assert.strictEqual(U('Battle.net').uri, 'battlenet://');
  assert.strictEqual(U('Xbox').uri, 'ms-windows-store://downloadsandupdates');
  assert.strictEqual(U('Rockstar'), null);
  assert.strictEqual(U('Manuel'), null, 'jeu ajouté à la main : pas de launcher à ouvrir');
  assert.strictEqual(U('Epic', { legendaryApp: 'Sugar' }), null, 'jeu Epic installé par Omni (Legendary) : le launcher Epic ne le connaît pas');
  assert.strictEqual(lib.launchCommand({ launcher: 'Steam', externalId: '220', installed: false }, 'update'), null, 'pas installé : pas de mise à jour');
  // tous les liens ouverts sont d'un protocole autorisé
  for (const l of lib.UPDATE_LAUNCHERS) {
    const c = U(l, { externalId: '1' });
    assert.ok(c && lib.LAUNCH_PROTOCOLS.includes(/^([a-z0-9.+-]+:)/i.exec(c.uri)[1].toLowerCase()), l);
  }
});

test('mise à jour : la liste de l\'interface est la même que celle du programme', () => {
  assert.deepStrictEqual(F.UPDATE_LAUNCHERS, lib.UPDATE_LAUNCHERS);
  for (const launcher of ['Steam', 'Epic', 'GOG', 'Amazon', 'EA', 'Ubisoft', 'Battle.net', 'Xbox', 'Rockstar', 'Manuel', 'Riot', 'XIVLauncher']) {
    for (const extra of [{}, { legendaryApp: 'x' }]) {
      const src = Object.assign({ launcher, installed: true, externalId: '5' }, extra);
      assert.strictEqual(F.canUpdate(src), !!lib.launchCommand(src, 'update'), launcher + JSON.stringify(extra));
    }
  }
  assert.strictEqual(F.canUpdate({ launcher: 'Steam', installed: false }), false);
  assert.strictEqual(F.updateIndex({ sources: [{ launcher: 'Manuel', installed: true }, { launcher: 'Steam', installed: true }] }), 1);
  assert.strictEqual(F.updateIndex({ sources: [{ launcher: 'Steam', installed: false }] }), -1);
  assert.strictEqual(F.updateIndex({}), -1);
});

// ---------- Cadence des animations ----------
const FR = require('../src/shared/framerate.js');

function simulate(pacer, screenHz, seconds) {
  // requestAnimationFrame arrive à la cadence du moteur (ici 360 Hz) ; on compte les passages acceptés
  let n = 0;
  const step = 1000 / 360;
  for (let t = 1000; t < 1000 + seconds * 1000; t += step) if (pacer.due(t)) n++;
  return Math.round(n / seconds);
}

test('cadence : les boucles d\'Omni Gaming suivent la fréquence de l\'écran, pas celle du moteur (360 Hz)', () => {
  for (const hz of [60, 75, 120, 144, 165, 180, 240]) {
    const got = simulate(FR.createPacer({ getHz: () => hz }), hz, 5);
    assert.ok(got >= hz * 0.85 && got <= hz * 1.15, hz + ' Hz → ' + got + ' passages/s');
  }
  let hz = 60;
  const p = FR.createPacer({ getHz: () => hz });
  assert.ok(Math.abs(simulate(p, 60, 3) - 60) <= 6);
  hz = 180;   // la fenêtre passe sur un écran 180 Hz : la cadence suit sans redémarrer
  assert.ok(Math.abs(simulate(p, 180, 3) - 180) <= 18);
});

test('cadence : écran inconnu = 60, valeurs absurdes ignorées', () => {
  assert.ok(Math.abs(simulate(FR.createPacer({ getHz: () => 0 }), 60, 3) - 60) <= 6, 'inconnu → 60');
  assert.ok(Math.abs(simulate(FR.createPacer({ getHz: () => NaN }), 60, 3) - 60) <= 6);
  assert.strictEqual(FR.cleanHz(144.4), 144);
  assert.strictEqual(FR.cleanHz(5), 0);
  assert.strictEqual(FR.cleanHz(100000), 0);
  assert.strictEqual(FR.cleanHz('abc'), 0);
  const p = FR.createPacer({ getHz: () => 60 });
  assert.strictEqual(p.due(5000), true);
  assert.strictEqual(p.due(100), true, 'horloge repartie de zéro : on repart');
  assert.strictEqual(p.due('x'), true);
});

test('cadence : le suivi de l\'écran n\'a plus de réglage « sans limite » (0.30)', () => {
  assert.strictEqual(FR.hurts, undefined);
  const p = FR.createPacer({ getHz: () => 144, unlimited: () => true });   // l'ancienne option est ignorée
  assert.ok(Math.abs(simulate(p, 360, 2) - 144) <= 6);
});

// ----- Mes catégories (liste de jeux créée par l'utilisateur) -----

test('catégories perso : noms nettoyés, doublons et valeurs absurdes écartés, identifiants stables', () => {
  const out = F.cleanUserCats([
    { id: 'c1', name: 'Coop', games: ['a', 'b', 'a', '', null] },
    { name: 'coop', games: ['z'] },                 // même nom (sans tenir compte de la casse) : écartée
    { id: 'c1', name: '  À   finir  ', games: ['c'] },   // identifiant déjà pris : un nouveau est donné
    { id: '../x', name: 'Mauvais id', games: [] },
    { name: '   ' }, null, 42, 'texte',
    { name: 'x'.repeat(90), games: 'pas une liste' }
  ]);
  assert.deepStrictEqual(out.map(c => c.name), ['Coop', 'À finir', 'Mauvais id', 'x'.repeat(F.USERCAT_NAME_MAX)]);
  assert.deepStrictEqual(out[0].games, ['a', 'b']);
  assert.strictEqual(new Set(out.map(c => c.id)).size, out.length, 'identifiants tous différents');
  assert.ok(out.every(c => /^c[0-9a-z]{1,12}$/.test(c.id)));
  assert.deepStrictEqual(out[3].games, []);
  assert.deepStrictEqual(F.cleanUserCats('pas une liste'), []);
  const many = Array.from({ length: 200 }, (_, i) => ({ name: 'Cat ' + i, games: [] }));
  assert.strictEqual(F.cleanUserCats(many).length, F.USERCAT_MAX, 'au plus ' + F.USERCAT_MAX + ' catégories');
});

test('catégories perso : chaque jeu connaît les siennes, le filtre et les collections suivent', () => {
  const games = ['a', 'b', 'c'].map(id => ({ id, title: id.toUpperCase(), sources: [{ launcher: 'Steam', externalId: id }] }));
  F.setUserCats([{ id: 'c1', name: 'Coop', games: ['a', 'b'] }, { id: 'c2', name: 'À finir', games: ['b'] }, { id: 'c3', name: 'Vide', games: [] }], games);
  assert.deepStrictEqual(games.map(g => g.userCats), [['c1'], ['c1', 'c2'], []]);
  const f = F.blankFilter();
  f.userCats = ['c2'];
  assert.deepStrictEqual(F.apply(games, f).map(g => g.id), ['b']);
  assert.strictEqual(F.activeCount(f), 1);
  f.userCats = ['c1', 'c2'];
  assert.deepStrictEqual(F.apply(games, f).map(g => g.id).sort(), ['a', 'b'], 'plusieurs catégories : l\'une OU l\'autre');
  const cols = F.collections(games);
  const perso = cols.filter(c => c.kind === 'perso');
  assert.deepStrictEqual(perso.map(c => c.id + ':' + c.count), ['perso:c1:2', 'perso:c2:1', 'perso:c3:0'], 'les catégories vides existent aussi, dans l\'ordre de création');
  assert.strictEqual(cols[0].kind, 'perso', 'Mes catégories en premier');
  assert.strictEqual(F.userCatName('c2'), 'À finir');
  // un jeu retiré de la bibliothèque ne laisse pas de trace dans les listes affichées
  F.setUserCats([{ id: 'c1', name: 'Coop', games: ['a', 'disparu'] }], games);
  assert.deepStrictEqual(games.map(g => g.userCats), [['c1'], [], []]);
  F.setUserCats([], games);
});

test('catégories perso : enregistrées dans les réglages, sauvegardées, et le mode d\'affichage est validé', async () => {
  const { SETTINGS_EXPORTED } = require('../src/core/backup');
  assert.ok(SETTINGS_EXPORTED.includes('userCats') && SETTINGS_EXPORTED.includes('viewMode'), 'dans la sauvegarde');
  const os = require('node:os');
  const path = require('node:path');
  const fsp = require('node:fs/promises');
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const { emptyLibrary } = require('../src/core/library');
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-cats-'));
  const make = async () => {
    const svc = new Service({
      libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
      settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
      fetchImpl: async () => { throw new Error('pas de réseau'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
      emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
    });
    await svc.init();
    return svc;
  };
  try {
    const svc = await make();
    assert.deepStrictEqual(svc.settings.userCats, []);
    assert.strictEqual(svc.settings.viewMode, 'details', '0.34 : « Panorama » (identifiant details) est la vue par défaut');
    await svc.saveSettings({ userCats: [{ id: 'c1', name: 'Coop', games: ['a'] }, { name: 'coop' }, { name: 'Soirée', games: ['b', 'b'] }], viewMode: 'details' });
    assert.deepStrictEqual(svc.settings.userCats.map(c => c.name), ['Coop', 'Soirée']);
    assert.deepStrictEqual(svc.settings.userCats[1].games, ['b']);
    assert.strictEqual(svc.settings.viewMode, 'details');
    await svc.saveSettings({ viewMode: 'nimporte', userCats: 'pas une liste' });
    assert.strictEqual(svc.settings.viewMode, 'details', 'mode inconnu : on garde l\'ancien');
    assert.strictEqual(svc.settings.userCats.length, 2, 'valeur absurde : on garde les catégories');
    const again = await make();
    assert.strictEqual(again.settings.viewMode, 'details', 'relu au redémarrage');
    assert.deepStrictEqual(again.settings.userCats.map(c => c.name), ['Coop', 'Soirée']);
    await again.saveSettings({ userCats: [] });
    assert.deepStrictEqual(again.settings.userCats, [], 'vider la liste est permis');
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
});
