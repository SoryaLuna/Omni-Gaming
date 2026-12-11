'use strict';
// Synchronisation Steam : secours LOCAL (dernières parties, heures, jeux joués non installés) et détection « Steam Famille ».
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const F = require('../src/shared/filter');
const { buildAppInfo } = require('./helpers/appinfo');

const ME = '76561198000000002';
const OTHER = '76561198111111111';

async function fakeSteam(dir) {
  const steamDir = path.join(dir, 'Steam');
  await fsp.mkdir(path.join(steamDir, 'steamapps'), { recursive: true });
  await fsp.mkdir(path.join(steamDir, 'config'), { recursive: true });
  await fsp.mkdir(path.join(steamDir, 'appcache'), { recursive: true });
  await fsp.mkdir(path.join(steamDir, 'userdata', '39734274', 'config'), { recursive: true });
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'libraryfolders.vdf'), '"libraryfolders"\n{\n "0"\n {\n  "path" "' + steamDir.replace(/\\/g, '\\\\') + '"\n }\n}\n');
  const acf = (id, name, owner, played) => '"AppState"\n{\n "appid" "' + id + '"\n "name" "' + name + '"\n "StateFlags" "4"\n "installdir" "' + name + '"\n' + (owner ? ' "LastOwner" "' + owner + '"\n' : '') + (played ? ' "LastPlayed" "' + played + '"\n' : '') + '}\n';
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_220.acf'), acf(220, 'Half-Life 2', ME, 1700000000));
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_400.acf'), acf(400, 'Portal', OTHER, 0));
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_570.acf'), acf(570, 'Dota 2', '', 0));
  await fsp.writeFile(path.join(steamDir, 'config', 'loginusers.vdf'), '"users" { "' + ME + '" { "AccountName" "me" "MostRecent" "1" } }');
  await fsp.writeFile(path.join(steamDir, 'userdata', '39734274', 'config', 'localconfig.vdf'),
    '"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" { "220" { "LastPlayed" "1690000000" "Playtime" "600" } "1145360" { "LastPlayed" "1700000500" "Playtime" "6000" } "99999" { "Playtime" "60" } } } } } }');
  await fsp.writeFile(path.join(steamDir, 'appcache', 'appinfo.vdf'), buildAppInfo(0x29, { 1145360: { appid: 1145360, common: { name: 'Hades', type: 'Game' } } }));
  return steamDir;
}

async function make(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-fam-'));
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true, emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  }, extra || {}));
  await svc.init();
  svc.settings.steamDir = await fakeSteam(dir);
  return { svc, dir };
}

const steamSrc = (svc, id) => svc.library.games.flatMap(g => g.sources).find(s => s.launcher === 'Steam' && s.externalId === String(id));

test('Steam sans connexion : les fichiers locaux donnent dernières parties, heures et jeux joués non installés', async () => {
  const { svc } = await make();
  const r = await svc.syncSteam();
  assert.strictEqual(r.ok, true, r.message);
  // Half-Life 2 : installé ; Steam local donne 10 h (600 min) et la dernière partie la plus récente entre manifeste et localconfig
  const hl2 = steamSrc(svc, 220);
  assert.strictEqual(hl2.hours, 10);
  assert.strictEqual(hl2.lastPlayed, new Date(1700000000 * 1000).toISOString(), 'la plus récente des deux dates');
  // Hades : jamais installé ici, mais joué (localconfig) et connu de appinfo.vdf → ajouté avec ses heures
  const hades = steamSrc(svc, 1145360);
  assert.ok(hades, 'jeu joué non installé ajouté');
  assert.strictEqual(hades.hours, 100);
  assert.strictEqual(hades.installed, false);
  assert.strictEqual(hades.lastPlayed, new Date(1700000500 * 1000).toISOString());
  assert.strictEqual(steamSrc(svc, 99999), undefined, 'nom inconnu de appinfo : pas ajouté');
  assert.strictEqual(r.localAdded, 1);
  assert.ok(/infos locales de Steam/.test(r.message), r.message);
  // F.lastPlayedAt / gameHours voient ces valeurs
  const g = svc.library.games.find(x => x.sources.includes(hades));
  assert.strictEqual(F.gameHours(g), 100);
  assert.ok(F.lastPlayedAt(g));
});

test('Steam Famille : un jeu installé dont la licence appartient à un autre compte est marqué « famille » ; les tiens non', async () => {
  const { svc } = await make();
  await svc.syncSteam();
  assert.strictEqual(steamSrc(svc, 220).origin, 'owned');
  assert.strictEqual(steamSrc(svc, 220).ownerId, ME);
  const portal = steamSrc(svc, 400);
  assert.strictEqual(portal.origin, 'family');
  assert.strictEqual(portal.ownerId, OTHER);
  assert.strictEqual(steamSrc(svc, 570).origin, undefined, 'propriétaire inconnu : rien d\'affirmé');
  const gp = svc.library.games.find(x => x.sources.includes(portal));
  assert.strictEqual(F.isFamily(gp), true);
  assert.strictEqual(F.isFamily(svc.library.games.find(x => x.sources.includes(steamSrc(svc, 220)))), false);
});

test('Steam Famille : la liste de ton compte fait foi (un jeu de ta liste n\'est jamais « famille »), et le choix manuel n\'est jamais écrasé', async () => {
  const { svc } = await make({ steamSession: { status: async () => ({ loggedIn: true, steamId: ME }) } });
  svc.settings.steamApiKey = 'k';
  svc.settings.steamId = ME;
  const real = require('../src/core/steam');
  const orig = real.fetchOwnedGames; const origRes = real.resolveSteamId;
  real.fetchOwnedGames = async () => [{ appid: '220', name: 'Half-Life 2', hours: 11, lastPlayed: '' }, { appid: '400', name: 'Portal', hours: 0, lastPlayed: '' }];
  real.resolveSteamId = async id => id;
  try {
    await svc.syncSteam();
    assert.strictEqual(steamSrc(svc, 400).origin, 'owned', 'Portal est dans ta liste : à toi, malgré LastOwner');
    // choix manuel : « famille » forcé sur Dota 2, résiste à la synchro suivante
    const dota = steamSrc(svc, 570);
    dota.origin = 'family'; dota.originManual = true;
    await svc.syncSteam();
    assert.strictEqual(steamSrc(svc, 570).origin, 'family');
    assert.strictEqual(steamSrc(svc, 220).hours, 11, 'la valeur de l\'API (11 h) reste, le local (10 h) ne la diminue pas');
  } finally { real.fetchOwnedGames = orig; real.resolveSteamId = origRes; }
});

test('Steam local : un dossier Steam sans fichiers locaux ne casse rien', async () => {
  const { svc, dir } = await make();
  await fsp.rm(path.join(dir, 'Steam', 'userdata'), { recursive: true });
  await fsp.rm(path.join(dir, 'Steam', 'appcache'), { recursive: true });
  const r = await svc.syncSteam();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.localAdded || 0, 0);
  assert.ok(steamSrc(svc, 400));
});
