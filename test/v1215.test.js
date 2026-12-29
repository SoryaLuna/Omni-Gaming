'use strict';
// 1.2.15 : fin de partie reconnue plus vite ; succès Steam qui ne bloquent plus sur les mêmes jeux ; messages du journal moins alarmants.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const steam = require('../src/core/steam');
const journal = require('../src/core/journal');
const { buildAppInfo } = require('./helpers/appinfo');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SID = '76561198000000001';

async function make(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v1215-'));
  const logs = [];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau dans ce test'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0, achDelayMs: 0, achAfterGameMs: -1,
    emit: () => {}, log: m => logs.push(m)
  }, extra || {}));
  await svc.init();
  return { svc, logs, dir };
}
const tick = () => new Promise(r => setImmediate(r));
const until = async cond => { for (let i = 0; i < 200 && !cond(); i++) await tick(); assert.ok(cond(), 'attente trop longue'); };

// ---------- Fin de partie ----------

test('1.2.15 : revenir sur Omni écourte l\'attente ; le jeu fermé est confirmé par un second relevé rapproché', async () => {
  let now = 0;
  const waits = [];
  let running = true;
  const { svc } = await make({
    clock: () => now,
    sleep: ms => new Promise(resolve => waits.push({ ms, resolve })),
    isProcessRunning: async () => running,
    track: { startWaitMs: 9000, startPollMs: 3000, pollMs: 3600000, recheckMs: 4000, flushEvery: 1000, minSeconds: 1 }
  });
  const g = lib.upsert(svc.library, { title: 'Jeu', launcher: 'EA', externalId: 'J', exe: 'E:\\Jeux\\J\\Jeu.exe', installed: true }, '2026-12-01T10:00:00Z').game;
  assert.strictEqual((await svc.launch(g.id, 0, 'play')).ok, true);
  await until(() => waits.length === 1);
  assert.strictEqual(waits[0].ms, 3600000);
  now = 500; svc.checkRunningNow(); await tick();
  assert.strictEqual(waits.length, 1, 'pas deux relevés coup sur coup');
  now = 1800000; svc.checkRunningNow();                    // le jeu tourne encore : le temps passé est compté
  await until(() => waits.length === 2);
  assert.strictEqual(waits[1].ms, 3600000);
  running = false; now += 60000; svc.checkRunningNow();    // le joueur ferme le jeu et revient sur Omni
  await until(() => waits.length === 3);
  assert.strictEqual(waits[2].ms, 4000, 'second relevé rapproché');
  waits[2].resolve();
  await svc.idle();
  assert.strictEqual(svc.runningList().length, 0);
  assert.strictEqual(g.sources[0].hours, 0.5, 'la demi-heure jouée est comptée, pas plus');
});

test('1.2.15 et 2.0.2 : sans retour sur Omni, le jeu fermé est confirmé par un second relevé rapproché ; Linux contrôle toutes les 6 secondes', async () => {
  const waits = [];
  let running = true;
  const { svc } = await make({
    sleep: ms => new Promise(resolve => waits.push({ ms, resolve })),
    isProcessRunning: async () => running
  });
  assert.strictEqual(svc.track.pollMs, 10000);
  const g = lib.upsert(svc.library, { title: 'Jeu', launcher: 'EA', externalId: 'J', exe: 'E:\\Jeux\\J\\Jeu.exe', installed: true }, '2026-12-01T10:00:00Z').game;
  await svc.launch(g.id, 0, 'play');
  await until(() => waits.length === 1);
  running = false; waits[0].resolve();
  await until(() => waits.length === 2);
  assert.strictEqual(waits[1].ms, 3000, '2.0.2 (demandé : revenir plus vite) : la confirmation n\'attend plus un relevé ordinaire');
  waits[1].resolve();
  await svc.idle();
  const main = read('src/main.js');
  assert.match(main, /track: process\.platform === 'linux' \? \{ pollMs: 6000 \} : \{\}/);
  assert.match(main, /win\.on\('focus', \(\) => \{[\s\S]{0,700}service\.checkRunningNow\(\)/);
});

// ---------- Succès Steam ----------

const xml = (done, total) => '<playerstats><achievements>' + Array.from({ length: total }, (_, i) => '<achievement closed="' + (i < done ? 1 : 0) + '"><name>S' + i + '</name></achievement>').join('') + '</achievements></playerstats>';
const PAGE = '<!DOCTYPE html><html><head><title>Steam Community :: Profil</title></head><body></body></html>';
function session(state) {
  return {
    status: async () => ({ loggedIn: true, steamId: SID }),
    fetchText: async url => {
      const id = /stats\/(\d+)\//.exec(url)[1];
      state.urls.push(id);
      if (state.status && state.status[id]) return { ok: false, status: state.status[id], url, text: PAGE };
      return { ok: true, status: 200, url, text: state.none.has(id) ? PAGE : xml(1, 3) };
    }
  };
}
const add = (svc, id, extra) => lib.upsert(svc.library, Object.assign({ title: 'Jeu ' + id, launcher: 'Steam', externalId: id, hours: 2 }, extra || {})).game.sources[0];

test('1.2.15 succès : les jeux sans succès lisibles ne bloquent plus la file et ne sont redemandés qu\'au bout de 7 jours', async () => {
  let now = 1_800_000_000_000;
  const st = { urls: [], none: new Set(['1', '2', '3', '4', '5', '6', '7']) };
  const { svc, logs } = await make({ steamSession: session(st), clock: () => now });
  const src = {};
  for (let i = 1; i <= 10; i++) src[i] = add(svc, String(i));
  let r = await svc.refreshAchievements();
  assert.deepStrictEqual([r.checked, r.failed, r.unread, r.stopped], [10, 0, 7, ''], 'tous les jeux sont essayés');
  assert.strictEqual(src[9].achievements.total, 3, 'les jeux après les jeux sans succès sont bien lus');
  assert.ok(src[1].achMiss && !src[9].achMiss);
  assert.ok(logs.some(l => /10 jeu\(x\) relu\(s\), \d+ avec des changements \(\+\d+ succès\), 7 sans succès à lire/.test(l)), logs.join('\n'));
  assert.ok(!logs.some(l => /ne répond pas/.test(l)));
  st.urls.length = 0;
  r = await svc.refreshAchievements();
  assert.deepStrictEqual([r.checked, st.urls.length], [0, 0], 'rien n\'est redemandé');
  src[1].hours = 5;                                             // le jeu a été relancé : on redemande
  r = await svc.refreshAchievements();
  assert.deepStrictEqual(st.urls, ['1']);
  now += 8 * 24 * 3600 * 1000; st.urls.length = 0; st.none = new Set(['1', '2']);
  await svc.refreshAchievements();
  assert.ok(st.urls.includes('3'), 'une semaine après : nouvel essai');
  assert.strictEqual(src[3].achMiss, undefined, 'lu cette fois : la mise de côté est oubliée');
});

test('1.2.15 succès : « trop de demandes » ou panne de Steam restent des échecs (arrêt au bout de 5)', async () => {
  const st = { urls: [], none: new Set(), status: {} };
  for (let i = 1; i <= 8; i++) st.status[i] = i % 2 ? 429 : 503;
  const { svc } = await make({ steamSession: session(st) });
  for (let i = 1; i <= 8; i++) add(svc, String(i));
  const r = await svc.refreshAchievements();
  assert.deepStrictEqual([r.failed, st.urls.length], [5, 5]);
  assert.match(r.stopped, /ne répond pas/);
  assert.ok(svc.library.games.every(g => !g.sources[0].achMiss), 'ce n\'est pas la faute des jeux');
});

const jwt = p => ['x', Buffer.from(JSON.stringify(p)).toString('base64url'), 'y'].join('.');
const TOKEN = jwt({ aud: ['web:community'], exp: 4_000_000_000, sub: SID });
function progress(prog) {
  return async (url, opts) => {
    if (!/GetAchievementsProgress/.test(url)) throw new Error('adresse inattendue');
    const ids = JSON.parse(new URLSearchParams(String(opts.body)).get('input_json')).appids.map(String);
    return { ok: true, status: 200, json: async () => ({ response: { achievement_progress: ids.filter(i => prog[i]).map(i => Object.assign({ appid: Number(i) }, prog[i])) } }) };
  };
}

test('1.2.15 succès : un jeu que Steam dit sans succès (total 0) est noté sans lire sa page', async () => {
  const st = { urls: [], none: new Set() };
  const prog = { '10': { unlocked: 4, total: 10 }, '13': { unlocked: 0, total: 0 } };
  const ses = Object.assign(session(st), { cookieTokens: async () => [TOKEN] });
  const { svc } = await make({ steamSession: ses, fetchImpl: progress(prog) });
  const a = add(svc, '10'), b = add(svc, '13');
  const r = await svc.refreshAchievements();
  assert.strictEqual(r.failed, 0);
  assert.deepStrictEqual(st.urls, [], 'aucune page lue');
  assert.strictEqual(b.achievements.total, 0);
  assert.strictEqual(a.achievements.total, 10);
  assert.deepStrictEqual(steam.PROGRESS_BATCH, 100);
});

test('1.2.15 succès : la progression qui compte autrement que la page du jeu ne redemande le jeu qu\'une fois', async () => {
  const prog = { '10': { unlocked: 4, total: 10 } };
  const ses = { status: async () => ({ loggedIn: true, steamId: SID }), cookieTokens: async () => [TOKEN], fetchText: async () => { throw new Error('non utilisé'); } };
  const { svc } = await make({ steamSession: ses, fetchImpl: progress(prog) });
  const s = add(svc, '10');
  const page = () => ({ unlocked: 4, total: 12, list: [{ name: 'S', achieved: true }], via: 'page', fetchedAt: 1, hoursAt: 2, lastAt: '', localAt: 0 });
  s.achievements = page();
  let r = await svc._achievementProgressPass();
  assert.deepStrictEqual([r.changed, r.reread.length], [1, 1], 'première fois : relu');
  s.achievements = page();                                     // la relecture par la page redonne 4 sur 12
  r = await svc._achievementProgressPass();
  assert.deepStrictEqual([r.changed, r.reread.length], [0, 0], 'ensuite : plus de faux changement');
  assert.strictEqual(s.achievements.total, 12);
  prog['10'] = { unlocked: 5, total: 10 };                     // un vrai nouveau succès
  r = await svc._achievementProgressPass();
  assert.deepStrictEqual([r.changed, r.reread.length], [1, 1]);
});

// ---------- Journal ----------

test('1.2.15 journal : le message « game drive » de Proton n\'est pas une erreur ; les vraies erreurs le restent', () => {
  assert.strictEqual(journal.levelOf('Jeu :   Proton: Error: unable to use parent for game drive, path /home'), 'INFO');
  assert.strictEqual(journal.levelOf('Jeu :   Proton: Error: wine failed'), 'ERREUR');
});

async function steamFolder(dir, withAppInfo) {
  await fsp.mkdir(path.join(dir, 'steamapps'), { recursive: true });
  await fsp.mkdir(path.join(dir, 'userdata', '39734274', 'config'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'userdata', '39734274', 'config', 'localconfig.vdf'),
    '"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" { "1145360" { "LastPlayed" "1700000500" "Playtime" "6000" } } } } } }');
  if (withAppInfo) {
    await fsp.mkdir(path.join(dir, 'appcache'), { recursive: true });
    await fsp.writeFile(path.join(dir, 'appcache', 'appinfo.vdf'), buildAppInfo(0x29, { 1145360: { appid: 1145360, common: { name: 'Hades', type: 'Game' } } }));
  }
}

test('1.2.15 Steam (local) : appinfo.vdf cherché dans les autres dossiers Steam ; sinon message simple, sans alarme', async () => {
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-home-'));
  const first = path.join(home, '.steam', 'steam'), second = path.join(home, '.local', 'share', 'Steam');
  await steamFolder(first, false);
  await steamFolder(second, true);
  const steamOpts = { platform: 'linux', env: {}, home };
  assert.deepStrictEqual(await steam.listSteamDirs(steamOpts), [first, second]);
  assert.strictEqual(await steam.findSteamDir(steamOpts), first);
  const a = await make({ steamOpts });
  await a.svc.syncSteam();
  assert.ok(a.svc.library.games.some(g => g.title === 'Hades'), 'nom trouvé dans le second dossier');
  assert.ok(!a.logs.some(l => /appinfo/.test(l)), a.logs.join('\n'));

  await fsp.rm(path.join(second, 'appcache'), { recursive: true, force: true });
  const b = await make({ steamOpts });
  await b.svc.syncSteam();
  const lines = b.logs.filter(l => /appinfo/.test(l));
  assert.strictEqual(lines.length, 1);
  assert.ok(/n'a pas de fichier appinfo\.vdf/.test(lines[0]), lines[0]);
  assert.strictEqual(journal.levelOf(lines[0]), 'INFO');
});

test('1.2.15 Steam Famille : le nombre d\'autres membres vient aussi des propriétaires des jeux partagés', async () => {
  const OTHER = '76561198111111111';
  const fetchImpl = async url => ({
    ok: true, status: 200,
    json: async () => /GetFamilyGroupForUser/.test(url) ? { response: { family_groupid: '5', family_group: {} } }
      : /GetSharedLibraryApps/.test(url) ? { response: { apps: [{ appid: 10, name: 'Partagé', owner_steamids: [OTHER] }] } } : {}
  });
  const { svc, logs } = await make({ fetchImpl });
  svc._learnPeople = async () => {};
  await svc._steamFamilyShared({ owned: Object.assign([], { webToken: 'jeton-bidon' }), ownedBy: 'connexion', me: SID, L: svc.library, now: '2026-12-01T10:00:00Z' });
  assert.ok(logs.some(l => /1 jeu\(x\) partagé\(s\) par 1 autre\(s\) membre\(s\)/.test(l)), logs.join('\n'));
});
