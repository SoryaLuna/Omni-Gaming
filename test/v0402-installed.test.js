'use strict';
// 0.40.2 : un jeu installé directement dans le launcher Epic (sans passer par Omni Gaming) doit être reconnu à la synchronisation,
// même quand sa fiche est un peu atypique (BOM, catégorie inhabituelle, identifiant différent) ou n'apparaît que dans LauncherInstalled.dat.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const epic = require('../src/core/epic');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-inst-'));
const NOW = '2026-01-01T00:00:00.000Z';

const item = o => JSON.stringify(Object.assign({
  FormatVersion: 0, bIsIncompleteInstall: false, AppCategories: ['public', 'games', 'applications'],
  InstallLocation: 'D:\\Epic\\' + (o.DisplayName || 'X'), MainGameAppName: o.AppName
}, o));

async function setup({ items, dat, owned }) {
  const dir = await tmp();
  const man = path.join(dir, 'Manifests');
  await fsp.mkdir(man);
  let i = 0;
  for (const it of items || []) await fsp.writeFile(path.join(man, 'f' + (i++) + '.item'), it.text !== undefined ? it.text : item(it));
  const datFile = path.join(dir, 'LauncherInstalled.dat');
  if (dat) await fsp.writeFile(datFile, dat);
  const logs = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => logs.push(m), emit: () => {},
    epic: {
      readInstalled: async () => {
        const r = await epic.readInstalledFromLauncher(man);
        r.dat = await epic.readInstalledDat(datFile);
        return r;
      },
      toolReady: async () => true,
      legendary: { status: async () => ({ loggedIn: !!owned }), listOwned: async () => owned || [], installed: async () => [] }
    }
  });
  await svc.init();
  return { svc, logs };
}

const ownedHades = { appName: 'Min', title: 'Hades', namespace: 'ns1', catalogItemId: 'cat1' };

test('Epic installé hors d\'Omni : le jeu possédé passe à « installé » à la synchronisation', async () => {
  const { svc } = await setup({ owned: [ownedHades], items: [{ AppName: 'Min', DisplayName: 'Hades', CatalogNamespace: 'ns1', CatalogItemId: 'cat1' }] });
  const r = await svc._syncEpic();
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(svc.library.games.length, 1, 'pas de doublon');
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
  assert.strictEqual(svc.library.games[0].sources[0].installPath, 'D:\\Epic\\Hades');
});

test('Epic : une fiche écrite avec un BOM est lue (elle n\'est plus « illisible »)', async () => {
  const { svc } = await setup({ owned: [ownedHades], items: [{ text: '\uFEFF' + item({ AppName: 'Min', DisplayName: 'Hades', CatalogNamespace: 'ns1', CatalogItemId: 'cat1' }) }] });
  const r = await svc._syncEpic();
  assert.ok(!(r.warnings || []).some(w => /illisible/.test(w)), 'aucun avertissement de fiche illisible');
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
});

test('Epic : une fiche sans la catégorie « games » est retenue si le jeu est déjà dans ta bibliothèque', async () => {
  const { svc } = await setup({ owned: [ownedHades], items: [{ AppName: 'Min', DisplayName: 'Hades', AppCategories: ['public', 'applications'] }] });
  await svc._syncEpic();
  assert.strictEqual(svc.library.games.length, 1);
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
});

test('Epic : une extension (DLC) ou un outil inconnu n\'est jamais ajouté à la bibliothèque', async () => {
  const { svc } = await setup({
    owned: [ownedHades],
    items: [
      { AppName: 'MinDLC', DisplayName: 'Hades - Pack', MainGameAppName: 'Min' },
      { AppName: 'UE_5.4', DisplayName: 'Unreal Engine 5.4', AppCategories: ['applications'] }
    ]
  });
  await svc._syncEpic();
  assert.deepStrictEqual(svc.library.games.map(g => g.title), ['Hades']);
  assert.strictEqual(svc.library.games[0].sources[0].installed, false);
});

test('Epic : identifiant différent mais même catalogue → le jeu possédé est marqué installé, sans doublon', async () => {
  const { svc } = await setup({
    owned: [ownedHades],
    items: [{ AppName: 'MinEdition', DisplayName: 'Hades (édition spéciale)', CatalogNamespace: 'ns1', CatalogItemId: 'cat1' }]
  });
  // première synchronisation : la bibliothèque connaît déjà le jeu avec son adresse d'installation (ns1/cat1)
  lib.upsert(svc.library, { title: 'Hades', launcher: 'Epic', externalId: 'Min', installUri: epic.launchUri('Min', 'ns1', 'cat1', true) }, NOW);
  await svc._syncEpic();
  assert.strictEqual(svc.library.games.length, 1, 'un seul jeu Hades');
  assert.strictEqual(svc.library.games[0].sources.length, 1);
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
});

test('Epic : LauncherInstalled.dat suffit à retrouver un jeu connu quand sa fiche manque', async () => {
  const { svc, logs } = await setup({
    owned: [ownedHades], items: [],
    dat: JSON.stringify({ InstallationList: [{ InstallLocation: 'D:\\Epic\\Hades', AppName: 'Min', AppVersion: '1' }, { InstallLocation: 'D:\\Epic\\UE', AppName: 'UE_5.4' }] })
  });
  await svc._syncEpic();
  assert.deepStrictEqual(svc.library.games.map(g => g.title), ['Hades'], 'l\'outil n\'est pas ajouté');
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
  assert.strictEqual(svc.library.games[0].sources[0].installPath, 'D:\\Epic\\Hades');
  assert.ok(logs.some(l => /Epic : 0 fiche\(s\) lue\(s\)/.test(l) && /LauncherInstalled\.dat : 2 entrée/.test(l)), 'le journal dit ce qui a été lu');
});

test('Epic : un jeu désinstallé disparaît bien de « installé » (le launcher fait foi)', async () => {
  const { svc } = await setup({ owned: [ownedHades], items: [] , dat: JSON.stringify({ InstallationList: [] }) });
  lib.upsert(svc.library, { title: 'Hades', launcher: 'Epic', externalId: 'Min', installed: true, installPath: 'D:\\Epic\\Hades' }, NOW);
  await svc._syncEpic();
  assert.strictEqual(svc.library.games[0].sources[0].installed, false);
});

test('Epic : une installation incomplète n\'est pas comptée installée', async () => {
  const { svc } = await setup({ owned: [ownedHades], items: [{ AppName: 'Min', DisplayName: 'Hades', bIsIncompleteInstall: true }] });
  await svc._syncEpic();
  assert.strictEqual(svc.library.games[0].sources[0].installed, false);
});

test('Epic : installedDatPath et readInstalledDat (Windows seulement, fichier absent ou cassé sans erreur)', async () => {
  assert.strictEqual(epic.installedDatPath({ platform: 'linux' }), null);
  assert.ok(/Epic[\\/]UnrealEngineLauncher[\\/]LauncherInstalled\.dat$/.test(epic.installedDatPath({ platform: 'win32', env: { ProgramData: 'C:\\ProgramData' } })));
  assert.deepStrictEqual(await epic.readInstalledDat(null), { found: false, entries: [], warnings: [] });
  assert.strictEqual((await epic.readInstalledDat(path.join(await tmp(), 'absent.dat'))).found, false);
  const f = path.join(await tmp(), 'x.dat');
  await fsp.writeFile(f, '{ pas du json');
  const bad = await epic.readInstalledDat(f);
  assert.strictEqual(bad.found, false);
  assert.ok(bad.warnings.length === 1);
});

// ---------- Les autres launchers (GOG, Ubisoft, EA, Battle.net, Rockstar, Xbox) ----------

async function launcherService(scan) {
  const dir = await tmp();
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: () => {}, emit: () => {},
    launchers: { scan: async () => scan }
  });
  await svc.init();
  return svc;
}

for (const name of ['GOG', 'Ubisoft', 'EA', 'Battle.net', 'Rockstar', 'Xbox']) {
  test('installé hors d\'Omni — ' + name + ' : le jeu déjà possédé (autre identifiant, même titre) passe à « installé », sans doublon', async () => {
    const svc = await launcherService({ launchers: { [name]: { ok: true, games: [{ title: 'Super Jeu', externalId: 'local-1', installPath: 'D:\\Jeux\\Super Jeu' }] } } });
    lib.upsert(svc.library, { title: 'Super Jeu', launcher: name, externalId: 'web-1' }, NOW);
    const r = await svc._syncLaunchers();
    assert.ok(r.ok, JSON.stringify(r));
    assert.strictEqual(svc.library.games.length, 1);
    assert.ok(svc.library.games[0].sources.some(s => s.installed && s.installPath === 'D:\\Jeux\\Super Jeu'));
    assert.strictEqual(require('../src/shared/filter').isInstalled(svc.library.games[0]), true);
  });
}

test('installé hors d\'Omni — un titre légèrement différent (®, ™, majuscules, ponctuation) est rattaché au même jeu', async () => {
  const svc = await launcherService({ launchers: { Ubisoft: { ok: true, games: [{ title: 'Assassin\u2019s Creed\u00AE Valhalla', externalId: '5059', installPath: 'D:\\U\\ACV' }] } } });
  lib.upsert(svc.library, { title: 'Assassin\'s Creed Valhalla', launcher: 'Ubisoft', externalId: 'abc-web' }, NOW);
  await svc._syncLaunchers();
  assert.strictEqual(svc.library.games.length, 1, JSON.stringify(svc.library.games.map(g => g.title)));
  assert.strictEqual(svc.library.games[0].sources.some(s => s.installed), true);
});
