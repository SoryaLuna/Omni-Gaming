'use strict';
// 0.40.3 : succès Steam jeu par jeu avec la clé API personnelle (méthode officielle), messages clairs, aucun secret dans le journal.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const steam = require('../src/core/steam');

const KEY = 'ABCDEF0123456789ABCDEF0123456789';
const SID = '76561198000000001';

async function setup(settings, fetchImpl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-succes-'));
  const logs = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => logs.push(m), emit: () => {}, fetchImpl,
    fileExists: async () => false
  });
  await svc.init();
  Object.assign(svc.settings, settings);
  lib.upsert(svc.library, { title: 'Jeu Un', launcher: 'Steam', externalId: '111', hours: 3 }, new Date().toISOString());
  return { svc, logs, id: svc.library.games[0].id };
}

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => '' } });

test('succès : la clé API personnelle lit la liste détaillée (adresse officielle avec « key= »)', async () => {
  const urls = [];
  const { svc, id, logs } = await setup({ steamApiKey: KEY, steamId: SID }, async (url) => {
    urls.push(url);
    return json(200, { playerstats: { success: true, achievements: [{ apiname: 'A1', achieved: 1, unlocktime: 1700000000, name: 'Premier pas', description: 'Commence' }, { apiname: 'A2', achieved: 0, name: 'Maître', description: '' }] } });
  });
  const r = await svc.loadAchievements(id, 0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.achievements.unlocked, 1);
  assert.strictEqual(r.achievements.total, 2);
  const u = new URL(urls[0]);
  assert.match(u.pathname, /GetPlayerAchievements/);
  assert.strictEqual(u.searchParams.get('key'), KEY);
  assert.strictEqual(u.searchParams.get('steamid'), SID);
  assert.strictEqual(u.searchParams.get('appid'), '111');
  assert.ok(!u.searchParams.has('access_token'));
  assert.ok(logs.every(l => !l.includes(KEY)), 'la clé n\'est jamais dans le journal');
});

test('succès : profil privé -> message qui dit quoi faire, pas « pas de succès », clé absente du journal', async () => {
  const { svc, id, logs } = await setup({ steamApiKey: KEY, steamId: SID }, async (url) => {
    if (/GetPlayerAchievements/.test(url)) return json(403, { playerstats: { error: 'Profile is not public', success: false } });
    return { ok: true, status: 200, text: async () => '<html></html>', headers: { get: () => '' } };
  });
  const r = await svc.loadAchievements(id, 0);
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /profil Steam est privé/);
  assert.match(r.message, /Détails des jeux/);
  assert.ok(logs.every(l => !l.includes(KEY)));
});

test('succès : clé refusée (401) -> message « Steam refuse ta clé API », clé absente du journal', async () => {
  const { svc, id, logs } = await setup({ steamApiKey: KEY, steamId: SID }, async (url) => {
    if (/GetPlayerAchievements/.test(url)) return json(401, { error: 'Unauthorized' });
    return { ok: true, status: 200, text: async () => '<html></html>', headers: { get: () => '' } };
  });
  const r = await svc.loadAchievements(id, 0);
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /refuse ta clé API/);
  assert.ok(logs.every(l => !l.includes(KEY)));
});

test('succès : jeu sans succès (« no stats ») avec la clé -> noté, message clair', async () => {
  const { svc, id } = await setup({ steamApiKey: KEY, steamId: SID }, async () => json(400, { playerstats: { error: 'Requested app has no stats', success: false } }));
  const r = await svc.loadAchievements(id, 0);
  assert.strictEqual(r.none, true);
  assert.strictEqual(svc.library.games[0].sources[0].achievements.total, 0);
});

test('succès : une clé mal formée n\'est jamais envoyée à Steam', async () => {
  const urls = [];
  const { svc, id } = await setup({ steamApiKey: 'pas-une-clé', steamId: SID }, async (url) => { urls.push(url); return { ok: true, status: 200, text: async () => '<html></html>', headers: { get: () => '' } }; });
  await svc.loadAchievements(id, 0);
  assert.ok(urls.every(u => !/GetPlayerAchievements/.test(u) && !u.includes('pas-une-cl')));
});

test('succès : sans clé, le message d\'échec propose d\'indiquer la clé API', async () => {
  const { svc, id } = await setup({ steamApiKey: '', steamId: SID }, async () => ({ ok: true, status: 200, text: async () => '<html><body>Steam</body></html>', headers: { get: () => '' } }));
  const r = await svc.loadAchievements(id, 0);
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /clé API Steam/);
});

test('succès : fetchAchievementsViaKey refuse un SteamID ou un jeu mal formé', async () => {
  await assert.rejects(() => steam.fetchAchievementsViaKey({ apiKey: KEY, steamId: '123', appid: '1', fetchImpl: async () => { throw new Error('ne doit pas être appelé'); } }), /incomplets/);
  await assert.rejects(() => steam.fetchAchievementsViaKey({ apiKey: '', steamId: SID, appid: '1', fetchImpl: async () => { throw new Error('ne doit pas être appelé'); } }), /incomplets/);
});
