'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { emptyLibrary } = require('../src/core/library');

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-svc-'));
  const calls = { external: [], spawn: [], events: [] };
  const deps = Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau dans ce test'); },
    openExternal: async u => { calls.external.push(u); },
    spawnDetached: async (exe, args, cwd) => { calls.spawn.push({ exe, args, cwd }); },
    fileExists: async () => true,
    emit: (c, p) => calls.events.push([c, p]),
    sleep: async () => {},
    enrichDelayMs: 0
  }, extra || {});
  const svc = new Service(deps);
  await svc.init();
  return { svc, calls, dir };
}

async function fakeSteam(dir) {
  const steamDir = path.join(dir, 'Steam');
  await fsp.mkdir(path.join(steamDir, 'steamapps'), { recursive: true });
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'libraryfolders.vdf'), '"libraryfolders"\n{\n "0"\n {\n  "path" "' + steamDir.replace(/\\/g, '\\\\') + '"\n }\n}\n');
  const acf = (id, name, flags) => '"AppState"\n{\n "appid" "' + id + '"\n "name" "' + name + '"\n "StateFlags" "' + flags + '"\n "installdir" "' + name + '"\n}\n';
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_220.acf'), acf(220, 'Half-Life 2', 4));
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_400.acf'), acf(400, 'Portal', 4));
  return steamDir;
}

test('premier démarrage : bibliothèque vide, réglages par défaut', async () => {
  const { svc } = await makeService();
  const st = svc.getState();
  assert.deepStrictEqual(st.games, []);
  assert.strictEqual(st.settings.theme, 'sombre');
  assert.strictEqual(st.settings.autoEnrich, true);
});

test('réglages : sons du mode console (off / faible / moyen / fort) et animation de transition, valeurs invalides refusées', async () => {
  const { svc, dir } = await makeService();
  assert.strictEqual(svc.settings.consoleSound, 'medium', 'sons « moyens » par défaut');
  assert.strictEqual(svc.settings.modeTransition, true, 'animation active par défaut');
  await svc.saveSettings({ consoleSound: 'high', modeTransition: false });
  assert.strictEqual(svc.settings.consoleSound, 'high');
  assert.strictEqual(svc.settings.modeTransition, false);
  await svc.saveSettings({ consoleSound: 'très fort', modeTransition: 'oui' });
  assert.strictEqual(svc.settings.consoleSound, 'high', 'valeur inconnue ignorée');
  assert.strictEqual(svc.settings.modeTransition, false, 'seul un vrai oui / non est accepté');
  await svc.saveSettings({ consoleSound: 'off' });
  const again = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: null, openExternal: null, spawnDetached: null, fileExists: null
  });
  await again.init();
  assert.strictEqual(again.settings.consoleSound, 'off');
  assert.strictEqual(again.settings.modeTransition, false);
  // un fichier de réglages abîmé retrouve des valeurs sûres
  await fsp.writeFile(path.join(dir, 'settings.json'), JSON.stringify({ consoleSound: 42, modeTransition: 'x' }));
  const broken = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: null, openExternal: null, spawnDetached: null, fileExists: null
  });
  await broken.init();
  assert.strictEqual(broken.settings.consoleSound, 'medium');
  assert.strictEqual(broken.settings.modeTransition, true);
});

test('réglages : thème valide seulement, valeurs nettoyées, conservés après redémarrage', async () => {
  const { svc, dir } = await makeService();
  await svc.saveSettings({ theme: 'noir', steamId: '  123  ', steamApiKey: ' abc ' });
  await svc.saveSettings({ theme: 'inexistant' });   // 0.38 : « rose » est devenu un thème valide
  assert.strictEqual(svc.settings.theme, 'noir');
  assert.strictEqual(svc.settings.steamId, '123');
  const again = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: null, openExternal: null, spawnDetached: null, fileExists: null
  });
  await again.init();
  assert.strictEqual(again.settings.theme, 'noir');
  assert.strictEqual(again.settings.steamApiKey, 'abc');
});

test('Steam : détection locale seule (sans clé)', async () => {
  const { svc, dir } = await makeService();
  svc.settings.steamDir = await fakeSteam(dir);
  const r = await svc.syncSteam();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.added, 2);
  assert.strictEqual(svc.library.games.length, 2);
  const hl = svc.library.games.find(g => g.title === 'Half-Life 2');
  assert.strictEqual(hl.sources[0].installed, true);
  assert.ok(hl.cover.includes('/220/'));
  // relancer ne duplique rien
  const r2 = await svc.syncSteam();
  assert.strictEqual(r2.added, 0);
  assert.strictEqual(svc.library.games.length, 2);
});

test('Steam : avec clé API, jeux non installés + heures, et désinstallation détectée', async () => {
  const body = { response: { games: [
    { appid: 220, name: 'Half-Life 2', playtime_forever: 120 },
    { appid: 400, name: 'Portal', playtime_forever: 60 },
    { appid: 500, name: 'Left 4 Dead', playtime_forever: 0 }
  ] } };
  const { svc, dir } = await makeService({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => body }) });
  const steamDir = await fakeSteam(dir);
  Object.assign(svc.settings, { steamDir, steamApiKey: 'K', steamId: '76561198000000000' });
  let r = await svc.syncSteam();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(svc.library.games.length, 3);
  const l4d = svc.library.games.find(g => g.title === 'Left 4 Dead');
  assert.strictEqual(l4d.sources[0].installed, false);
  assert.strictEqual(svc.library.games.find(g => g.title === 'Half-Life 2').sources[0].hours, 2);
  // Portal est désinstallé entre deux synchronisations
  await fsp.rm(path.join(steamDir, 'steamapps', 'appmanifest_400.acf'));
  r = await svc.syncSteam();
  assert.strictEqual(svc.library.games.find(g => g.title === 'Portal').sources[0].installed, false);
  assert.strictEqual(svc.library.games.find(g => g.title === 'Half-Life 2').sources[0].installed, true);
});

test('Steam : clé refusée mais disque lu -> synchronisation partielle avec avertissement clair', async () => {
  const { svc, dir } = await makeService({ fetchImpl: async () => ({ ok: false, status: 403 }) });
  Object.assign(svc.settings, { steamDir: await fakeSteam(dir), steamApiKey: 'MAUVAISE', steamId: '76561198000000000' });
  const r = await svc.syncSteam();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(svc.library.games.length, 2);
  assert.ok(r.warnings.some(w => /clé/i.test(w)));
});

test('Steam : ni Steam ni clé -> message utile, rien de cassé', async () => {
  const { svc, dir } = await makeService({ steamOpts: { platform: 'linux', home: '/nulle/part', exists: async () => false } });
  const r = await svc.syncSteam();
  assert.strictEqual(r.ok, false);
  assert.ok(/Options/.test(r.message));
  assert.strictEqual(svc.library.games.length, 0);
  assert.strictEqual(svc.busy, null);
});

test('enrichissement : genres/catégories ajoutés, arrêt propre si Steam limite', async () => {
  let n = 0;
  const fetchImpl = async url => {
    n++;
    const id = new URL(url).searchParams.get('appids');
    if (n === 3) return { ok: false, status: 429 };
    return { ok: true, status: 200, json: async () => ({ [id]: { success: true, data: {
      genres: [{ description: 'Action' }], categories: [{ description: 'Solo' }], short_description: 'Desc ' + id, developers: ['Dev'], publishers: [], release_date: { date: '2004' }
    } } }) };
  };
  const { svc, dir, calls } = await makeService({ fetchImpl });
  for (const [id, name] of [['1', 'A'], ['2', 'B'], ['3', 'C']]) {
    const lib = require('../src/core/library');
    lib.upsert(svc.library, { title: name, launcher: 'Steam', externalId: id });
  }
  const r = await svc.enrichSteam();
  assert.strictEqual(r.state, 'ratelimited');
  assert.strictEqual(r.done, 2);
  const a = svc.library.games.find(g => g.title === 'A');
  assert.deepStrictEqual(a.genres, ['Action']);
  assert.deepStrictEqual(a.categories, ['Solo']);
  assert.strictEqual(a.description, 'Desc 1');
  assert.strictEqual(svc.library.games.find(g => g.title === 'C').meta.steamChecked, undefined);
  assert.strictEqual(svc.busy, null);
  assert.ok(calls.events.some(([c, p]) => c === 'enrich' && p.state === 'ratelimited'));
  // reprise : seul C reste à faire
  n = 10;
  const r2 = await svc.enrichSteam();
  assert.strictEqual(r2.total, 1);
  assert.strictEqual(r2.state, 'done');
});

test('enrichissement : une fiche modifiée à la main n\'est pas écrasée', async () => {
  const fetchImpl = async url => ({ ok: true, status: 200, json: async () => ({ 1: { success: true, data: { genres: [{ description: 'Action' }], categories: [] } } }) });
  const { svc } = await makeService({ fetchImpl });
  require('../src/core/library').upsert(svc.library, { title: 'A', launcher: 'Steam', externalId: '1' });
  await svc.updateGame(svc.library.games[0].id, { genres: 'Mon genre' });
  await svc.enrichSteam();
  assert.deepStrictEqual(svc.library.games[0].genres, ['Mon genre']);
});

test('ajout manuel : validations, lancement et heures', async () => {
  const { svc, calls } = await makeService();
  assert.strictEqual((await svc.addManual({ title: '' })).ok, false);
  assert.strictEqual((await svc.addManual({ title: 'X' })).ok, false); // pas de .exe
  const r = await svc.addManual({ title: 'Mon jeu', exe: 'C:\\Jeux\\mon jeu\\jeu.exe', args: '-windowed', hours: '3,5', genres: 'Action, RPG' });
  assert.strictEqual(r.ok, true);
  const g = svc.library.games[0];
  assert.strictEqual(g.sources[0].hours, 3.5);
  assert.deepStrictEqual(g.genres, ['Action', 'RPG']);
  const l = await svc.launch(g.id, 0);
  assert.strictEqual(l.ok, true);
  assert.deepStrictEqual(calls.spawn[0].args, ['-windowed']);
  assert.ok(g.lastLaunchedAt);
});

test('lancement : Steam par protocole, exe absent, protocole interdit', async () => {
  let exists = true;
  const { svc, calls } = await makeService({ fileExists: async () => exists });
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'S', launcher: 'Steam', externalId: '220' });
  lib.upsert(svc.library, { title: 'M', launcher: 'Manuel', exe: 'C:\\a.exe' });
  lib.upsert(svc.library, { title: 'Evil', launcher: 'Manuel', launchUri: 'file:///C:/Windows/System32/calc.exe' });
  const [s, m, evil] = svc.library.games;
  assert.strictEqual((await svc.launch(s.id, 0)).ok, true);
  assert.strictEqual(calls.external[0], 'steam://rungameid/220');
  assert.strictEqual((await svc.launch(s.id, 0, 'install')).ok, true);
  assert.strictEqual(calls.external[1], 'steam://install/220');
  exists = false;
  const miss = await svc.launch(m.id, 0);
  assert.strictEqual(miss.ok, false);
  assert.ok(/introuvable/i.test(miss.message));
  assert.strictEqual(calls.spawn.length, 0);
  const bad = await svc.launch(evil.id, 0);
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(calls.external.length, 2);
  assert.strictEqual((await svc.launch('inconnu', 0)).ok, false);
});

test('lancement : une erreur du système est expliquée, pas une plantage', async () => {
  const { svc } = await makeService({ openExternal: async () => { throw new Error('boum'); } });
  require('../src/core/library').upsert(svc.library, { title: 'S', launcher: 'Steam', externalId: '1' });
  const r = await svc.launch(svc.library.games[0].id, 0);
  assert.strictEqual(r.ok, false);
  assert.ok(r.message.includes('boum'));
});

test('boutique : page Steam seulement pour Steam', async () => {
  const { svc, calls } = await makeService();
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'S', launcher: 'Steam', externalId: '220' });
  lib.upsert(svc.library, { title: 'G', launcher: 'GOG', externalId: 'x' });
  const [s, g] = svc.library.games;
  const open = await svc.openStore(s.id, 0);
  assert.strictEqual(open.ok, true);
  // 0.24 : renvoyée à l'interface, qui l'affiche dans l'onglet Boutiques (Steam), sans ouvrir le navigateur
  assert.deepStrictEqual({ shop: open.shop, url: open.url }, { shop: 'steam', url: 'https://store.steampowered.com/app/220' });
  assert.strictEqual(calls.external.length, 0);
  assert.strictEqual((await svc.openStore(g.id, 0)).ok, false);
});

test('import CSV de bout en bout (export Playnite)', async () => {
  const { svc } = await makeService();
  await svc.addManual({ title: 'Brume Rouge', exe: 'C:\\b.exe' });
  const text = 'Name,Source,Playtime,Genres,Categories\n"Brume Rouge",GOG,7200,"Aventure",Favoris\nCendres de Verre,Epic Games,3600,Action,\n,Steam,0,,\n';
  const p = svc.csvPreview(text, 'export.csv');
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.total, 3);
  assert.strictEqual(p.mapping.title, 'Name');
  const c = await svc.csvCommit(p.token, p.mapping, { playtimeUnit: p.playtimeUnit });
  assert.strictEqual(c.ok, true);
  assert.strictEqual(c.added, 1);
  assert.strictEqual(c.merged, 1);
  assert.strictEqual(c.skipped, 1);
  assert.strictEqual(svc.library.games.length, 2);
  const br = svc.library.games.find(g => g.title === 'Brume Rouge');
  assert.strictEqual(br.sources.length, 2); // Manuel + GOG = doublon détecté
  assert.deepStrictEqual(br.categories, ['Favoris']);
  assert.strictEqual((await svc.csvCommit(p.token, p.mapping, {})).ok, false); // déjà consommé
  assert.strictEqual(svc.csvPreview('', 'vide.csv').ok, false);
});

test('suppression et modification persistent sur disque', async () => {
  const { svc, dir } = await makeService();
  await svc.addManual({ title: 'A', exe: 'C:\\a.exe' });
  await svc.addManual({ title: 'B', exe: 'C:\\b.exe' });
  const id = svc.library.games[0].id;
  await svc.updateGame(id, { favorite: true, notes: 'super' });
  await svc.removeGame(svc.library.games[1].id);
  const onDisk = JSON.parse(await fsp.readFile(path.join(dir, 'library.json'), 'utf8'));
  assert.strictEqual(onDisk.games.length, 1);
  assert.strictEqual(onDisk.games[0].favorite, true);
  assert.strictEqual(onDisk.games[0].notes, 'super');
});

const PLAYNITE_JSON_SERVICE = JSON.stringify([
  { Name: 'Half-Life 2', Playtime: 7200, Genres: ['Action'], Sources: 'Steam', SteamId: '220', Description: 'Culte' },
  { Name: 'Witcher 3', Playtime: 3600, Genres: ['RPG'], Sources: 'GOG', SteamId: '' },
  { Name: 'Mon vieux jeu', Sources: 'Unknown' }
]);

test('import JSON Playnite de bout en bout : Steam relié, pochette, lancement après détection', async () => {
  const { svc, dir, calls } = await makeService();
  const p = svc.csvPreview(PLAYNITE_JSON_SERVICE, 'games_export.json');
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.format, 'JSON');
  assert.strictEqual(p.total, 3);
  const c = await svc.csvCommit(p.token, p.mapping, { playtimeUnit: p.playtimeUnit });
  assert.strictEqual(c.added, 3);
  const hl = svc.library.games.find(g => g.title === 'Half-Life 2');
  assert.strictEqual(hl.sources[0].externalId, '220');
  assert.ok(hl.cover.includes('/220/'), 'pochette Steam déduite du numéro');
  assert.strictEqual(hl.description, 'Culte');
  assert.strictEqual(svc.library.games.find(g => g.title === 'Mon vieux jeu').sources[0].launcher, 'Manuel');
  // Pas encore détecté comme installé : on ne le lance pas à l'aveugle, on propose d'installer
  assert.strictEqual((await svc.launch(hl.id, 0)).ok, true); // steam://rungameid reste possible côté service
  // la détection locale rattache ensuite le même jeu (pas de doublon)
  svc.settings.steamDir = await fakeSteam(dir);
  await svc.syncSteam();
  assert.strictEqual(svc.library.games.filter(g => g.title === 'Half-Life 2').length, 1);
  assert.strictEqual(hl.sources.length, 1);
  assert.strictEqual(hl.sources[0].installed, true);
});

test('import : messages clairs pour HTML et JSON cassé', async () => {
  const { svc } = await makeService();
  const h = svc.csvPreview('<html><body>Mes jeux</body></html>', 'export.html');
  assert.strictEqual(h.ok, false);
  assert.ok(/HTML/.test(h.message) && /JSON/.test(h.message));
  assert.ok(/illisible/.test(svc.csvPreview('[{"Name":', 'x.json').message));
  assert.ok(/liste de jeux/.test(svc.csvPreview('{"a":1}', 'x.json').message));
});

test('enrichissement : favoris, jeux récents puis très joués passent en premier', async () => {
  const order = [];
  const fetchImpl = async url => {
    const id = new URL(url).searchParams.get('appids');
    order.push(id);
    return { ok: true, status: 200, json: async () => ({ [id]: { success: true, data: { genres: [{ description: 'Action' }], short_description: 'D' + id } } }) };
  };
  const { svc } = await makeService({ fetchImpl });
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'Jamais lancé', launcher: 'Steam', externalId: '1' });
  lib.upsert(svc.library, { title: 'Beaucoup joué', launcher: 'Steam', externalId: '2', hours: 300, lastPlayed: '2020-01-01T00:00:00.000Z' });
  lib.upsert(svc.library, { title: 'Joué hier', launcher: 'Steam', externalId: '3', hours: 2, lastPlayed: '2026-11-30T00:00:00.000Z' });
  lib.upsert(svc.library, { title: 'Favori', launcher: 'Steam', externalId: '4' });
  svc.library.games.find(g => g.title === 'Favori').favorite = true;
  await svc.enrichSteam();
  assert.deepStrictEqual(order, ['4', '3', '2', '1']);
});

test('enrichissement : si Steam demande de ralentir, on attend puis on reprend tout seul', async () => {
  let n = 0;
  const fetchImpl = async url => {
    n++;
    const id = new URL(url).searchParams.get('appids');
    if (n === 3) return { ok: false, status: 429 };   // un seul refus au milieu
    return { ok: true, status: 200, json: async () => ({ [id]: { success: true, data: { genres: [{ description: 'Action' }], short_description: 'D' + id } } }) };
  };
  const { svc, calls } = await makeService({ fetchImpl, enrichRateRetries: 3, enrichRateWaitMs: 3000 });
  const lib = require('../src/core/library');
  for (const [id, name] of [['1', 'A'], ['2', 'B'], ['3', 'C'], ['4', 'D']]) lib.upsert(svc.library, { title: name, launcher: 'Steam', externalId: id });
  const r = await svc.enrichSteam();
  assert.strictEqual(r.state, 'done');
  assert.strictEqual(r.done, 4, 'les 4 fiches sont récupérées sans intervention');
  assert.ok(calls.events.some(([c, p]) => c === 'enrich' && p.state === 'waiting' && p.resumeAt), 'l\'attente est annoncée');
  assert.ok(svc.library.games.every(g => g.meta.steamChecked));
});

test('enrichissement : on peut arrêter pendant l\'attente imposée par Steam', async () => {
  const fetchImpl = async () => ({ ok: false, status: 429 });
  let svcRef;
  const { svc } = await makeService({
    fetchImpl, enrichRateRetries: 5, enrichRateWaitMs: 5000,
    sleep: async () => { svcRef.cancelEnrich(); }
  });
  svcRef = svc;
  require('../src/core/library').upsert(svc.library, { title: 'A', launcher: 'Steam', externalId: '1' });
  const r = await svc.enrichSteam();
  assert.strictEqual(r.state, 'cancelled');
  assert.strictEqual(svc.busy, null);
});

test('enrichissement : après trop de refus consécutifs on s\'arrête quand même', async () => {
  const fetchImpl = async () => ({ ok: false, status: 429 });
  const { svc } = await makeService({ fetchImpl, enrichRateRetries: 2, enrichRateWaitMs: 1000 });
  require('../src/core/library').upsert(svc.library, { title: 'A', launcher: 'Steam', externalId: '1' });
  const r = await svc.enrichSteam();
  assert.strictEqual(r.state, 'ratelimited');
  assert.ok(!svc.library.games[0].meta.steamChecked);
});

test('réglage « synchronisation verticale désactivée » : booléen seulement, éteint par défaut', async () => {
  const { svc } = await makeService();
  assert.strictEqual(svc.settings.vsyncOff, false);
  await svc.saveSettings({ vsyncOff: true });
  assert.strictEqual(svc.settings.vsyncOff, true);
  await svc.saveSettings({ vsyncOff: 'oui' });
  assert.strictEqual(svc.settings.vsyncOff, true, 'une valeur invalide est ignorée');
});

// ---------- 0.27.0 ----------

test('0.27 : installer un jeu Amazon alors que l\'application est fermée — la demande est renvoyée une fois l\'application démarrée', async () => {
  let up = false; let polls = 0;
  const { svc, calls } = await makeService({
    platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\Moi\\AppData\\Local' },
    isProcessRunning: async exe => { assert.strictEqual(exe, 'Amazon Games.exe'); polls++; if (polls >= 3) up = true; return up && polls > 2; },
    followUp: { startWaitMs: 10, pollMs: 1, settleMs: 0 }
  });
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'Jeu Amazon', launcher: 'Amazon', externalId: 'amzn1.adg.product.X', launchUri: 'amazon-games://play/amzn1.adg.product.X', installUri: 'amazon-games://play/amzn1.adg.product.X' });
  const r = await svc.launch(svc.library.games[0].id, 0, 'install');
  assert.strictEqual(r.ok, true);
  assert.match(r.message, /Recherche de mises à jour/);
  // 0.28 : l'application est d'abord démarrée SANS lien d'installation (comme un double-clic) : avec le lien, elle restait bloquée sur « Recherche de mises à jour »
  assert.strictEqual(calls.external.length, 0, 'aucun lien envoyé avant que l\'application soit prête');
  assert.strictEqual(calls.spawn.length, 1, 'le programme est démarré seul');
  assert.match(calls.spawn[0].exe, /Amazon Games[\\/]App[\\/]Amazon Games\.exe$/);
  assert.deepStrictEqual(calls.spawn[0].args, []);
  await svc.idle();
  assert.deepStrictEqual(calls.external, ['amazon-games://play/amzn1.adg.product.X'], 'l\'installation n\'est demandée qu\'une fois l\'application prête');
});

test('0.28 : Amazon introuvable à l\'endroit habituel — l\'application est démarrée par son lien nu, jamais par le lien d\'installation', async () => {
  let polls = 0;
  const { svc, calls } = await makeService({
    platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\Moi\\AppData\\Local' }, fileExists: async () => false,
    isProcessRunning: async () => ++polls > 2, followUp: { startWaitMs: 10, pollMs: 1, settleMs: 0 }
  });
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'Jeu Amazon', launcher: 'Amazon', externalId: 'X', installUri: 'amazon-games://play/X' });
  await svc.launch(svc.library.games[0].id, 0, 'install');
  assert.deepStrictEqual(calls.external, ['amazon-games://'], 'lien nu d\'abord');
  assert.strictEqual(calls.spawn.length, 0);
  await svc.idle();
  assert.deepStrictEqual(calls.external, ['amazon-games://', 'amazon-games://play/X']);
});

test('0.28 : « Installer » un jeu EA ouvre la bibliothèque de l\'application EA (même avec un ancien lien de jeu enregistré)', async () => {
  const { svc, calls } = await makeService();
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'Jeu EA', launcher: 'EA', externalId: 'p1', installUri: 'origin2://game/launch?offerIds=Origin.OFR.50.0001380&autoDownload=1' });
  lib.upsert(svc.library, { title: 'Sans lien', launcher: 'EA', externalId: 'p2' });
  const r = await svc.launch(svc.library.games.find(g => g.title === 'Jeu EA').id, 0, 'install');
  assert.strictEqual(r.ok, true);
  assert.match(r.message, /bibliothèque/);
  const r2 = await svc.launch(svc.library.games.find(g => g.title === 'Sans lien').id, 0, 'install');
  assert.strictEqual(r2.ok, true);
  assert.deepStrictEqual(calls.external, ['origin2://library/open', 'origin2://library/open']);
  // un jeu EA déjà installé n'a pas de bouton « Installer » : pas de lien d'installation
  const inst = lib.upsert(svc.library, { title: 'Déjà là', launcher: 'EA', externalId: 'p3', installed: true }).game;
  const r3 = await svc.launch(inst.id, 0, 'install');
  assert.strictEqual(r3.ok, false);
});

test('0.27 : application Amazon déjà ouverte, ou jeu d\'un autre launcher : un seul envoi', async () => {
  const { svc, calls } = await makeService({ isProcessRunning: async () => true, followUp: { startWaitMs: 5, pollMs: 1, settleMs: 0 } });
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'A', launcher: 'Amazon', externalId: 'a', installUri: 'amazon-games://play/a' });
  lib.upsert(svc.library, { title: 'S', launcher: 'Steam', externalId: '220' });
  await svc.launch(svc.library.games[0].id, 0, 'install');
  await svc.launch(svc.library.games[1].id, 0, 'install');
  await svc.idle();
  assert.deepStrictEqual(calls.external, ['amazon-games://play/a', 'steam://install/220']);
  const off = await makeService({ isProcessRunning: async () => false, followUp: { startWaitMs: 5, pollMs: 1, settleMs: 0 } });
  lib.upsert(off.svc.library, { title: 'S', launcher: 'Steam', externalId: '220' });
  await off.svc.launch(off.svc.library.games[0].id, 0, 'install');
  await off.svc.idle();
  assert.strictEqual(off.calls.external.length, 1, 'seul Amazon est concerné');
});

test('0.27 : Amazon qui ne démarre jamais — pas de second envoi, trace dans le journal', async () => {
  const logs = [];
  const { svc, calls } = await makeService({ isProcessRunning: async () => false, followUp: { startWaitMs: 3, pollMs: 1, settleMs: 0 }, log: m => logs.push(m) });
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'A', launcher: 'Amazon', externalId: 'a', installUri: 'amazon-games://play/a' });
  await svc.launch(svc.library.games[0].id, 0, 'install');
  await svc.idle();
  assert.deepStrictEqual(calls.external, ['amazon-games://'], 'jamais le lien d\'installation tant que l\'application n\'a pas démarré (seulement son lien nu)');
  assert.ok(logs.some(l => /n'a pas démarré/.test(l)), logs.join(' | '));
});

test('0.27 : « Mettre à jour » ouvre le launcher, sans compter une partie ni changer la dernière date de lancement', async () => {
  const { svc, calls } = await makeService();
  const lib = require('../src/core/library');
  lib.upsert(svc.library, { title: 'Portal', launcher: 'Steam', externalId: '400', installed: true });
  lib.upsert(svc.library, { title: 'Perso', launcher: 'Manuel', exe: 'C:\\a.exe', installed: true });
  const [p, m] = svc.library.games;
  const r = await svc.launch(p.id, 0, 'update');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(calls.external, ['steam://nav/downloads']);
  assert.match(r.message, /Steam s'ouvre/);
  assert.ok(!p.lastLaunchedAt, 'ce n\'est pas une partie');
  const no = await svc.launch(m.id, 0, 'update');
  assert.strictEqual(no.ok, false);
  assert.match(no.message, /mise à jour/);
  assert.strictEqual(calls.external.length, 1);
});
