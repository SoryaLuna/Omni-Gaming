'use strict';
// 0.38.2 : succès Steam (jeton « communauté » d'abord, progression de tous les jeux d'un coup, test de lecture), détection des jeux en cours sous Linux
// et par Steam, Omni reste affiché sur un écran secondaire, mémoire de la position de la fenêtre, pop-up « Nouveautés ».
// Aucun vrai Steam, aucun vrai réseau, aucune vraie fenêtre : tout est simulé.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const steam = require('../src/core/steam');
const playsession = require('../src/core/playsession');
const procwatch = require('../src/core/procwatch');
const windowstate = require('../src/core/windowstate');
const nouveautes = require('../src/core/nouveautes');
const { createGameWindow } = require('../src/core/gamewindow');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sha1 = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
const pkg = JSON.parse(read('package.json'));

const SID = '76561198000000001';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = aud => 'eyJ0eXAiOiJKV1QifQ.' + b64({ aud, exp: Math.floor(Date.now() / 1000) + 3600 }) + '.signature';
const T_STORE = jwt(['web:store']);
const T_HELP = jwt(['web:help']);
const T_COMM = jwt(['web:community', 'web']);

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0382-'));
  const logs = [];
  const events = [];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau dans ce test'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0, achDelayMs: 0, achAfterGameMs: -1,
    emit: (ch, p) => events.push([ch, p]),
    log: m => logs.push(m)
  }, extra || {}));
  await svc.init();
  return { svc, logs, events, dir };
}
const add = (svc, title, id, extra) => lib.upsert(svc.library, Object.assign({ title, launcher: 'Steam', externalId: id }, extra || {}));
const srcOf = (svc, title) => svc.library.games.find(g => g.title === title).sources[0];

// Faux Steam : l'API de progression répond selon le jeton ; « refuse » = jetons refusés (HTTP 400).
function progressFetch(state) {
  return async (url, opts) => {
    state.urls.push(url);
    state.calls = state.calls || [];
    state.calls.push({ url, opts });
    const u = new URL(url);
    const tok = u.searchParams.get('access_token');
    if (state.refuse && state.refuse.has(tok)) {
      return { ok: false, status: 400, headers: { get: () => '' }, text: async () => JSON.stringify({ error: 'refus ' + tok }), json: async () => ({}) };
    }
    if (/GetOwnedGames/.test(url)) {
      return { ok: true, status: 200, json: async () => ({ response: { games: [{ appid: 10, name: 'Mon jeu', playtime_forever: 600 }, { appid: 11, name: 'Autre', playtime_forever: 0 }] } }) };
    }
    if (/GetAchievementsProgress/.test(url)) {
      // 0.39.0 : l'API de progression n'accepte que POST (en GET : HTTP 405, comme chez les testeurs)
      if (!opts || opts.method !== 'POST') return { ok: false, status: 405, headers: { get: () => '' }, text: async () => 'This API must be called with a HTTP POST request', json: async () => ({}) };
      const form = new URLSearchParams(String(opts.body || ''));
      let ids = [];
      if (form.get('input_json')) ids = (JSON.parse(form.get('input_json')).appids || []).map(String);
      else ids = Array.from(form.entries()).filter(([k]) => k.startsWith('appids[')).map(([, v]) => v);
      return { ok: true, status: 200, json: async () => ({ response: { achievement_progress: ids.filter(i => state.prog[i]).map(i => Object.assign({ appid: Number(i) }, state.prog[i])) } }) };
    }
    if (/GetPlayerAchievements/.test(url)) {
      return { ok: false, status: 400, headers: { get: () => '' }, text: async () => JSON.stringify({ playerstats: { error: 'Requested app has no stats', success: false } }), json: async () => ({}) };
    }
    throw new Error('adresse inattendue : ' + url);
  };
}
function sessionWith(tokens, loggedIn) {
  return {
    status: async () => ({ loggedIn: loggedIn !== false, steamId: SID }),
    cookieTokens: async () => tokens.slice(),
    fetchText: async url => ({ ok: true, status: 200, url, text: '<html><body>page</body></html>' })
  };
}

// ---------- Succès Steam ----------

test('0.38.2 succès : le jeton de la communauté passe avant ceux de la boutique et de l\'aide, l\'ordre des autres est gardé', () => {
  assert.deepStrictEqual(steam.preferCommunityTokens([T_STORE, T_HELP, T_COMM]), [T_COMM, T_STORE, T_HELP]);
  assert.deepStrictEqual(steam.preferCommunityTokens([T_HELP, T_STORE]), [T_HELP, T_STORE], 'sans jeton communauté : rien ne bouge');
  const odd = 'pas-un-jeton';
  assert.deepStrictEqual(steam.preferCommunityTokens([odd, T_STORE, T_COMM]), [T_COMM, odd, T_STORE], 'les autres gardent leur ordre d\'origine');
  assert.deepStrictEqual(steam.preferCommunityTokens(null), []);
});

test('0.38.2 succès : la progression de plusieurs jeux se lit en une demande ; réponses fantaisistes ignorées ; refus expliqué sans le jeton', async () => {
  const st = { urls: [], prog: { '10': { unlocked: 3, total: 12 }, '11': { unlocked: 20, total: 5 }, '12': { unlocked: 0, total: 0 }, '99': { unlocked: 1, total: 2 } } };
  const r = await steam.fetchAchievementsProgress({ accessToken: T_COMM, steamId: SID, appids: ['10', '11', '12', 'x', '10'], fetchImpl: progressFetch(st) });
  assert.deepStrictEqual(r.byApp, { '10': { unlocked: 3, total: 12 } }, 'plus d\'obtenus que de succès, total nul : écartés');
  assert.strictEqual(r.asked, 3);
  assert.strictEqual(st.urls.length, 1);
  assert.match(st.urls[0], /GetAchievementsProgress/);
  assert.strictEqual(st.calls[0].opts.method, 'POST', 'la progression se demande en POST (Steam refuse GET avec HTTP 405)');
  assert.deepStrictEqual(JSON.parse(new URLSearchParams(st.calls[0].opts.body).get('input_json')).appids, [10, 11, 12]);

  const refused = { urls: [], prog: {}, refuse: new Set([T_STORE]) };
  await assert.rejects(() => steam.fetchAchievementsProgress({ accessToken: T_STORE, steamId: SID, appids: ['10'], fetchImpl: progressFetch(refused) }), e => {
    assert.strictEqual(e.status, 400);
    assert.ok(!e.message.includes(T_STORE), 'le jeton n\'est jamais dans le message');
    assert.match(e.message, /HTTP 400/);
    return true;
  });
  await assert.rejects(() => steam.fetchAchievementsProgress({ accessToken: T_COMM, steamId: SID, appids: ['10'], fetchImpl: async () => ({ ok: true, json: async () => ({ bizarre: 1 }) }) }), /illisible/);
  await assert.rejects(() => steam.fetchAchievementsProgress({ accessToken: '', steamId: SID, appids: ['10'], fetchImpl: progressFetch(st) }), /incomplets/);
  const many = Array.from({ length: 250 }, (_, i) => String(1000 + i));
  const big = await steam.fetchAchievementsProgress({ accessToken: T_COMM, steamId: SID, appids: many, fetchImpl: progressFetch({ urls: [], prog: {} }) });
  assert.strictEqual(big.asked, steam.PROGRESS_BATCH, 'au plus 100 jeux par demande');
});

test('0.38.2 succès : la passe « progression » remplit les nombres de tous les jeux, essaie le jeton communauté d\'abord et ne laisse rien fuir dans le journal', async () => {
  const st = { urls: [], prog: { '10': { unlocked: 4, total: 10 }, '11': { unlocked: 0, total: 8 }, '12': { unlocked: 7, total: 7 } }, refuse: new Set([T_STORE, T_HELP]) };
  const { svc, logs } = await makeService({ steamSession: sessionWith([T_STORE, T_HELP, T_COMM]), fetchImpl: progressFetch(st) });
  add(svc, 'A', '10', { hours: 5 });
  add(svc, 'B', '11', { hours: 2 });
  add(svc, 'C', '12', { hours: 9 });
  add(svc, 'Sans succès', '13', { hours: 1 });
  lib.upsert(svc.library, { title: 'Autre launcher', launcher: 'GOG', externalId: '77' });
  const r = await svc._achievementProgressPass();
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual([r.asked, r.got, r.filled, r.changed], [4, 3, 3, 0]);
  assert.strictEqual(st.urls.length, 1, 'une seule demande pour tous les jeux');
  assert.ok(st.urls[0].includes('access_token=' + encodeURIComponent(T_COMM)), 'le jeton de la communauté est essayé en premier');
  const a = srcOf(svc, 'A').achievements;
  assert.deepStrictEqual([a.unlocked, a.total, a.countOnly, a.hoursAt], [4, 10, true, 5]);
  assert.strictEqual(srcOf(svc, 'Sans succès').achievements, undefined, 'jeu absent de la réponse : rien d\'inventé');
  assert.ok(logs.some(l => /progression lue pour 4 jeux \(3 avec succès, 3 nouveau/.test(l)), logs.join('\n'));
  assert.ok(!logs.some(l => l.includes(T_COMM) || l.includes(T_STORE) || /access_token=[A-Za-z0-9]/.test(l)), 'aucun jeton dans le journal');
  // les jeux dont le nombre n'a pas bougé ne sont pas touchés
  const again = await svc._achievementProgressPass();
  assert.deepStrictEqual([again.filled, again.changed], [0, 0]);
});

test('0.38.2 succès : un nombre qui change écarte l\'ancienne liste et met le jeu en file pour une relecture détaillée', async () => {
  const st = { urls: [], prog: { '10': { unlocked: 6, total: 10 }, '11': { unlocked: 2, total: 8 } } };
  const { svc, logs } = await makeService({ steamSession: sessionWith([T_COMM]), fetchImpl: progressFetch(st) });
  add(svc, 'A', '10');
  add(svc, 'B', '11');
  srcOf(svc, 'A').achievements = { unlocked: 4, total: 10, list: [{ name: 'x', done: true }], fetchedAt: 1, lang: 'fr' };
  srcOf(svc, 'B').achievements = { unlocked: 2, total: 8, list: [{ name: 'y', done: false }], fetchedAt: 1, lang: 'fr' };
  const r = await svc._achievementProgressPass();
  assert.deepStrictEqual([r.filled, r.changed], [0, 1]);
  assert.deepStrictEqual(r.reread.map(x => x.title), ['A']);
  assert.strictEqual(srcOf(svc, 'A').achievements.list, undefined, 'l\'ancienne liste ne correspond plus');
  assert.strictEqual(srcOf(svc, 'A').achievements.unlocked, 6);
  assert.ok(Array.isArray(srcOf(svc, 'B').achievements.list), 'jeu inchangé : liste gardée');
  assert.ok(logs.some(l => /Succès Steam \(jeu 10, via progression\) : 4 -> 6 obtenus sur 10/.test(l)), logs.join('\n'));
});

test('0.38.2 succès : si tous les jetons sont refusés, la progression s\'arrête (2 échecs = pause de 30 minutes) sans jamais lever d\'erreur', async () => {
  const st = { urls: [], prog: {}, refuse: new Set([T_STORE, T_COMM]) };
  let now = 1_800_000_000_000;
  const { svc, logs } = await makeService({ steamSession: sessionWith([T_STORE, T_COMM]), fetchImpl: progressFetch(st) });
  svc.clock = () => now;
  add(svc, 'A', '10', { hours: 1 });
  const r1 = await svc._achievementProgressPass();
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(st.urls.length, 4, 'les deux jetons essayés, chacun avec les deux formes de la demande (0.39.0)');
  const r2 = await svc._achievementProgressPass();
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(svc._progPaused(), true);
  const before = st.urls.length;
  await svc._achievementProgressPass();
  assert.strictEqual(st.urls.length, before, 'en pause : aucune demande');
  assert.ok(logs.some(l => /réessayée dans 30 minutes/.test(l)));
  now += 31 * 60 * 1000;
  assert.strictEqual(svc._progPaused(), false, 'après 30 minutes, on réessaie');
  assert.ok(!logs.some(l => l.includes(T_STORE) || l.includes(T_COMM)));
});

test('0.38.2 succès : « Synchroniser » lance d\'abord la progression, puis relit en détail seulement ce qui a changé', async () => {
  const st = { urls: [], prog: { '10': { unlocked: 5, total: 10 } } };
  const { svc } = await makeService({ steamSession: sessionWith([T_COMM]), fetchImpl: progressFetch(st) });
  add(svc, 'A', '10', { hours: 3 });
  const res = await svc.refreshAchievements();
  assert.deepStrictEqual(res.progress, { asked: 1, got: 1, filled: 1, changed: 0 });
  assert.strictEqual(srcOf(svc, 'A').achievements.unlocked, 5);
  assert.strictEqual(res.checked, 0, 'nombres à jour : rien à relire jeu par jeu');
});

test('0.38.2 succès : « Tester la lecture des succès » raconte chaque méthode, sans jeton ni identifiant de compte', async () => {
  const st = { urls: [], prog: { '10': { unlocked: 2, total: 6 } }, refuse: new Set([T_STORE]) };
  const { svc, logs } = await makeService({ steamSession: sessionWith([T_STORE, T_COMM]), fetchImpl: progressFetch(st) });
  add(svc, 'Mon jeu', '10', { hours: 30 });
  const r = await svc.achievementsDiagnose('');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.progress, true);
  const text = r.lines.join('\n');
  assert.match(text, /Connexion à Steam dans Omni : oui/);
  assert.match(text, /Jeu testé : Mon jeu \(numéro Steam 10\)/);
  assert.match(text, /2 jeton\(s\) de connexion : web:community\+web ; web:store/, 'jetons décrits par leur audience, celui de la communauté d\'abord');
  assert.match(text, /Progression \(API\) avec le jeton web:community\+web : OK, 2 sur 6/);
  assert.match(text, /Progression \(API\) avec le jeton web:store : refusée -> .*HTTP 400/);
  assert.match(text, /Liste des jeux et heures de jeu \(API\) avec le jeton web:community\+web : OK, 2 jeux, 1 avec des heures/);
  assert.match(text, /Liste des jeux et heures de jeu \(API\) avec le jeton web:store : refusée -> Steam a répondu avec une erreur \(400\)/);
  assert.match(text, /Résultat : au moins une méthode de lecture des succès fonctionne \(progression, jeu par jeu\)\. La liste des jeux avec les heures de jeu se lit\./);
  for (const forbidden of [T_STORE, T_COMM, SID]) {
    assert.ok(!text.includes(forbidden), 'rapport propre');
    assert.ok(!logs.join('\n').includes(forbidden), 'journal propre');
  }
  assert.ok(logs.some(l => /^Diagnostic succès Steam : /.test(l)));
  assert.ok(!/sautée pendant 24 h/.test(text), 'méthode par jeton en service : pas de remarque');
  svc.settings.steamTokenDead = { at: Date.now(), steamId: SID };
  const dead = (await svc.achievementsDiagnose('')).lines.join('\n');
  assert.match(dead, /la méthode par jeton a été refusée lors d'une synchronisation récente ; elle est sautée pendant 24 h \(la liste des jeux vient alors de la boutique, sans les heures de jeu\)/);

  const noOwned = await makeService({ steamSession: sessionWith([T_COMM]), fetchImpl: progressFetch({ urls: [], prog: {}, refuse: new Set([T_COMM]) }) });
  add(noOwned.svc, 'Mon jeu', '10', { hours: 3 });
  const rNo = (await noOwned.svc.achievementsDiagnose('')).lines.join('\n');
  assert.match(rNo, /Résultat : aucune méthode de lecture des succès ne fonctionne/);
  assert.match(rNo, /La liste des jeux avec les heures de jeu ne se lit pas par les jetons : les heures peuvent manquer ou ne pas bouger\./);

  const none = await makeService({ steamSession: sessionWith([T_STORE], false) });
  const r2 = await none.svc.achievementsDiagnose('');
  assert.strictEqual(r2.ok, false);
  assert.match(r2.lines.join('\n'), /connecte-toi à Steam/);

  const empty = await makeService({ steamSession: sessionWith([T_COMM]) });
  const r3 = await empty.svc.achievementsDiagnose('');
  assert.strictEqual(r3.ok, false);
  assert.match(r3.lines.join('\n'), /aucun jeu Steam/);
});

// ---------- Détection des jeux en cours ----------

test('0.38.2 jeu en cours : un dossier posix sûr, ou un jeu Steam, suffit à le surveiller', () => {
  assert.strictEqual(playsession.safePosixDir('/home/moi/.steam/steamapps/common/Hades'), '/home/moi/.steam/steamapps/common/Hades');
  assert.strictEqual(playsession.safePosixDir('/home/moi/Jeux/Un/'), '/home/moi/Jeux/Un');
  for (const bad of ['/home', '/home/moi', '/home/moi/Jeux', '/mnt/disque/Games', '/run/media/moi/DISQUE', '/home/moi/.local/share/Steam/steamapps/common', '/home/moi/../etc/x/y', 'Jeux/relatif/a/b', '', null, '/home/moi/a"b/c']) {
    assert.strictEqual(playsession.safePosixDir(bad), '', String(bad));
  }
  assert.strictEqual(playsession.safePosixDir('/run/media/moi/DISQUE/Jeux/Hades'), '/run/media/moi/DISQUE/Jeux/Hades');
  const t = playsession.watchTarget({ launcher: 'Steam', externalId: '1145360', installPath: '/home/moi/.local/share/Steam/steamapps/common/Hades' });
  assert.strictEqual(t.appid, '1145360');
  assert.strictEqual(t.posixDir, '/home/moi/.local/share/Steam/steamapps/common/Hades');
  const onlyId = playsession.watchTarget({ launcher: 'Steam', externalId: '620' });
  assert.deepStrictEqual(onlyId, { exe: '', dir: '', appid: '620' });
  assert.strictEqual(playsession.watchTarget({ launcher: 'GOG', externalId: '5' }), null);
});

async function fakeProc(entries) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-proc-'));
  for (const e of entries) {
    const d = path.join(root, String(e.pid));
    await fsp.mkdir(d, { recursive: true });
    if (e.exe) await fsp.symlink(e.exe, path.join(d, 'exe'));
    if (e.cmdline !== undefined) await fsp.writeFile(path.join(d, 'cmdline'), e.cmdline.join('\0') + '\0');
    if (e.environ) await fsp.writeFile(path.join(d, 'environ'), Object.entries(e.environ).map(([k, v]) => k + '=' + v).join('\0') + '\0');
  }
  await fsp.mkdir(path.join(root, 'self'), { recursive: true });
  await fsp.writeFile(path.join(root, 'cpuinfo'), 'x');
  return root;
}

test('0.38.2 jeu en cours (Linux) : un programme lancé depuis le dossier du jeu est reconnu, pas un dossier voisin, pas un installateur', async () => {
  const dir = '/home/moi/Jeux/Hades';
  const procRoot = await fakeProc([
    { pid: 101, exe: '/usr/bin/bash', cmdline: ['bash'] },
    { pid: 102, exe: '/home/moi/Jeux/Hades II/Hades2', cmdline: ['/home/moi/Jeux/Hades II/Hades2'] },
    { pid: 103, exe: '/home/moi/Jeux/Hades/unins000', cmdline: ['unins000'] }
  ]);
  const o = { procRoot };
  assert.strictEqual(await procwatch.pathRunning(dir, null, 'linux', o), false, 'voisin et installateur ne comptent pas');
  const withGame = await fakeProc([
    { pid: 201, exe: '/home/moi/Jeux/Hades/Hades', cmdline: ['/home/moi/Jeux/Hades/Hades'] }
  ]);
  assert.strictEqual(await procwatch.pathRunning(dir, null, 'linux', { procRoot: withGame }), true);
  const wine = await fakeProc([
    { pid: 301, exe: '/usr/bin/wine64-preloader', cmdline: ['Z:\\home\\moi\\Jeux\\Hades\\Hades.exe', '-x'] }
  ]);
  assert.strictEqual(await procwatch.pathRunning(dir, null, 'linux', { procRoot: wine }), true, 'jeu Windows lancé par Wine / Proton');
  assert.strictEqual(await procwatch.pathRunning('/home', null, 'linux', { procRoot: withGame }), false, 'dossier trop large : jamais cherché');
  assert.strictEqual(await procwatch.pathRunning(dir, null, 'linux', { procRoot: '/n/existe/pas' }), false, 'pas de /proc : « pas en cours »');
  assert.strictEqual(await procwatch.pathRunning('D:\\Jeux\\Hades', null, 'linux', { procRoot: withGame }), false, 'chemin Windows sous Linux : refusé');
});

test('0.38.2 jeu Steam en cours (Linux) : SteamGameId dans l\'environnement du programme, le bon numéro seulement', async () => {
  const procRoot = await fakeProc([
    { pid: 11, exe: '/usr/bin/bash', environ: { HOME: '/home/moi' } },
    { pid: 12, exe: '/x/jeu', environ: { SteamGameId: '1145360', SteamAppId: '1145360' } },
    { pid: 13, exe: '/x/autre', environ: { SteamGameId: '11453600' } }
  ]);
  assert.strictEqual(await procwatch.steamAppRunning('1145360', null, 'linux', { procRoot }), true);
  assert.strictEqual(await procwatch.steamAppRunning('114536', null, 'linux', { procRoot }), false, 'pas de confusion entre numéros qui se ressemblent');
  assert.strictEqual(await procwatch.steamAppRunning('620', null, 'linux', { procRoot }), false);
  assert.strictEqual(await procwatch.steamAppRunning('abc', null, 'linux', { procRoot }), false);
  assert.strictEqual(await procwatch.steamAppRunning('1145360', null, 'darwin', { procRoot }), false);
});

test('0.38.2 jeu en cours : un vrai programme lancé avec SteamGameId est vu pendant qu\'il tourne, plus après', { skip: process.platform !== 'linux' }, async () => {
  const d = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-jeu-'));
  const dir = path.join(d, 'steamapps', 'common', 'MonJeu');
  await fsp.mkdir(dir, { recursive: true });
  const bin = path.join(dir, 'monjeu');
  await fsp.writeFile(bin, '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 });
  await fsp.writeFile(bin, '#!/bin/sh\nsleep 30\n', { mode: 0o755 });
  // détaché : on arrête tout le groupe à la fin (le « sleep » enfant garde SteamGameId et resterait sinon orphelin)
  const child = spawn(bin, [], { env: Object.assign({}, process.env, { SteamGameId: '424243' }), stdio: 'ignore', detached: true });
  const exited = new Promise(r => child.on('exit', r));
  try {
    let seen = false;
    for (let i = 0; i < 200 && !seen; i++) { await new Promise(r => setTimeout(r, 50)); seen = await procwatch.steamAppRunning('424243', null, 'linux'); }   // jusqu'à 10 s : machine très chargée
    assert.strictEqual(seen, true, 'repéré par Steam');
    assert.strictEqual(await procwatch.pathRunning(dir, null, 'linux'), true, 'repéré par son dossier');
    assert.strictEqual(await procwatch.pathRunning(dir + '-voisin', null, 'linux'), false);
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { /* déjà arrêté */ }
    await exited;
  }
  let gone = false;
  for (let i = 0; i < 100 && !gone; i++) { gone = !(await procwatch.steamAppRunning('424243', null, 'linux')); if (!gone) await new Promise(r => setTimeout(r, 50)); }
  assert.strictEqual(gone, true, 'arrêté : plus en cours');
  assert.strictEqual(await procwatch.pathRunning(dir, null, 'linux'), false);
});

test('0.38.2 jeu Steam en cours (Windows) : le registre de Steam dit quel jeu tourne', async () => {
  const reg = hex => async (file, args) => {
    assert.strictEqual(file, 'reg');
    assert.deepStrictEqual(args, ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID']);
    return { code: 0, stdout: '\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    RunningAppID    REG_DWORD    0x' + hex + '\r\n\r\n' };
  };
  assert.strictEqual(await procwatch.steamAppRunning('1145360', reg((1145360).toString(16)), 'win32'), true);
  assert.strictEqual(await procwatch.steamAppRunning('620', reg((1145360).toString(16)), 'win32'), false, 'un autre jeu tourne');
  assert.strictEqual(await procwatch.steamAppRunning('0', reg('0'), 'win32'), false, '0 = aucun jeu');
  assert.strictEqual(await procwatch.steamAppRunning('620', async () => ({ code: 1, stdout: '' }), 'win32'), false);
  assert.strictEqual(await procwatch.steamAppRunning('620; calc', reg('26c'), 'win32'), false, 'numéro suspect refusé');
});

test('0.38.2 jeu en cours : Steam est interrogé en premier, puis le programme et les dossiers', async () => {
  const calls = [];
  const { svc } = await makeService({
    isSteamAppRunning: async id => { calls.push('steam:' + id); return id === '620'; },
    isProcessRunning: async n => { calls.push('exe:' + n); return n === 'a.exe'; },
    isPathRunning: async d => { calls.push('dir:' + d); return d === '/x/y/z'; }
  });
  assert.strictEqual(await svc._isRunning({ appid: '620', exe: 'b.exe' }), true);
  assert.deepStrictEqual(calls, ['steam:620']);
  calls.length = 0;
  assert.strictEqual(await svc._isRunning({ appid: '10', exe: 'a.exe' }), true);
  assert.deepStrictEqual(calls, ['steam:10', 'exe:a.exe']);
  calls.length = 0;
  assert.strictEqual(await svc._isRunning({ posixDir: '/x/y/z' }), true);
  assert.strictEqual(await svc._isRunning({ posixDir: '/x/y/autre' }), false);
  const broken = await makeService({ isSteamAppRunning: async () => { throw new Error('boum'); } });
  assert.strictEqual(await broken.svc._isRunning({ appid: '1' }), false, 'une panne de lecture n\'arrête rien');
});

// ---------- Fenêtre : écran secondaire, Linux ----------

function fakeWin() {
  return { calls: [], min: false, destroyed: false,
    isDestroyed() { return this.destroyed; }, isMinimized() { return this.min; },
    minimize() { this.min = true; this.calls.push('minimize'); }, restore() { this.min = false; this.calls.push('restore'); },
    show() { this.calls.push('show'); }, focus() { this.calls.push('focus'); }, setAlwaysOnTop(v) { this.calls.push('top:' + v); },
    moveTop() { this.calls.push('moveTop'); }, isFocused() { return true; } };
}
function fakeTimers() {
  const q = [];
  return { setTimeout: (fn, ms) => { const t = { fn, ms, off: false }; q.push(t); return t; }, clearTimeout: t => { if (t) t.off = true; }, fire() { for (const t of q.splice(0)) if (!t.off) t.fn(); } };
}

test('0.38.2 fenêtre : sur un écran secondaire, Omni reste affiché pendant le jeu et ne vole pas le focus à la fin', () => {
  const w = fakeWin(); const tm = fakeTimers(); const logs = [];
  let secondary = true;
  const gw = createGameWindow({ getWin: () => w, keepVisible: () => secondary ? 'il est sur un écran secondaire' : '', log: m => logs.push(m), setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched();
  gw.onRunning([{ id: 'a', state: 'running' }]);
  tm.fire();
  assert.strictEqual(w.min, false, 'pas réduit');
  assert.deepStrictEqual(w.calls, []);
  assert.strictEqual(logs.filter(l => /reste affiché \(il est sur un écran secondaire\)/.test(l)).length, 1, 'une seule ligne de journal par partie');
  gw.onRunning([]);
  assert.deepStrictEqual(w.calls, [], 'fin de partie : rien à ramener, pas de focus volé');

  // écran principal : comme avant
  secondary = false;
  gw.launched();
  gw.onRunning([{ id: 'b', state: 'running' }]);
  assert.strictEqual(w.min, true);
  gw.onRunning([]);
  assert.strictEqual(w.min, false);
  assert.deepStrictEqual(w.calls.slice(-6), ['restore', 'show', 'top:true', 'focus', 'moveTop', 'top:false']);
});

test('0.38.2 fenêtre : une panne de la règle « écran secondaire » ne bloque pas la réduction', () => {
  const w = fakeWin(); const tm = fakeTimers();
  const gw = createGameWindow({ getWin: () => w, keepVisible: () => { throw new Error('écran inconnu'); }, setTimeout: tm.setTimeout, clearTimeout: tm.clearTimeout });
  gw.launched();
  gw.onRunning([{ id: 'a', state: 'running' }]);
  assert.strictEqual(w.min, true);
});

test('0.38.2 fenêtre : main.js active la réduction sous Linux et applique la règle de l\'écran secondaire (écran principal comparé à celui de la fenêtre)', () => {
  const main = read('src/main.js');
  assert.match(main, /enabled: \(\) => \(process\.platform === 'win32' \|\| process\.platform === 'linux'\) && /);
  assert.match(main, /keepVisible: onSecondaryScreen/);
  assert.match(main, /screen\.getDisplayMatching\(win\.getBounds\(\)\)/);
  assert.match(main, /screen\.getPrimaryDisplay\(\)/);
  assert.match(main, /isSteamAppRunning: appid => procwatch\.steamAppRunning\(appid, sysExec, undefined, procOpts\(\)\)/);   // 1.2.10 : « sysExec » = l'ordinateur, même depuis un Flatpak
});

// ---------- Mémoire de la position de la fenêtre ----------

const D1 = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const D2 = { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };

test('0.38.2 position : la dernière place est reprise quand elle est visible, y compris sur un deuxième écran', () => {
  const on1 = windowstate.pick({ x: 100, y: 80, width: 1440, height: 900, maximized: false }, [D1, D2]);
  assert.deepStrictEqual(on1, { bounds: { x: 100, y: 80, width: 1440, height: 900 }, maximized: false, displayId: 1 });
  const on2 = windowstate.pick({ x: 2200, y: 100, width: 1600, height: 1000, maximized: true }, [D1, D2]);
  assert.deepStrictEqual(on2, { bounds: { x: 2200, y: 100, width: 1600, height: 1000 }, maximized: true, displayId: 2 });
});

test('0.38.2 position : jamais hors de vue (écran débranché, position absurde) ; trop grande ou débordante : ramenée dans l\'écran', () => {
  assert.strictEqual(windowstate.pick({ x: 2200, y: 100, width: 1600, height: 1000 }, [D1]), null, 'le 2e écran n\'est plus là');
  assert.strictEqual(windowstate.pick({ x: -32000, y: -32000, width: 1440, height: 900 }, [D1, D2]), null, 'position d\'une fenêtre réduite');
  assert.strictEqual(windowstate.pick({ x: 1500, y: 100, width: 1440, height: 900 }, [D1]).bounds.x, 480, 'débordait à droite : décalée pour tout voir');
  assert.deepStrictEqual(windowstate.pick({ x: 100, y: 700, width: 1440, height: 900 }, [D1]).bounds, { x: 100, y: 140, width: 1440, height: 900 }, 'débordait en bas (barre des tâches) : remontée');
  assert.strictEqual(windowstate.pick({ x: 1850, y: 100, width: 1440, height: 900 }, [D1]), null, 'à peine visible (70 pixels) : on repart du centre');
  assert.strictEqual(windowstate.pick({ x: 100, y: 1030, width: 1440, height: 900 }, [D1]), null, 'barre de titre sous le bord de l\'écran : on repart du centre');
  const big = windowstate.pick({ x: 0, y: 0, width: 5000, height: 4000 }, [D1]);
  assert.deepStrictEqual(big.bounds, { x: 0, y: 0, width: 1920, height: 1040 }, 'plus grande que l\'écran : limitée à la zone utile');
  assert.strictEqual(windowstate.pick({ x: 100, y: 100, width: 1440, height: 900 }, []), null);
  assert.strictEqual(windowstate.pick(null, [D1]), null);
});

test('0.38.2 position : un réglage abîmé est ignoré (jamais d\'exception)', () => {
  for (const bad of [undefined, null, 5, 'x', [], {}, { x: 'a', y: 0, width: 800, height: 600 }, { x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 99999, height: 600 }, { x: 1e9, y: 0, width: 800, height: 600 }, { x: NaN, y: 0, width: 800, height: 600 }, { x: '', y: 0, width: 800, height: 600 }]) {
    assert.strictEqual(windowstate.clean(bad), null, JSON.stringify(bad));
    assert.strictEqual(windowstate.pick(bad, [D1]), null);
  }
  assert.deepStrictEqual(windowstate.clean({ x: '10.4', y: 20, width: 800.6, height: 600, maximized: 'oui' }), { x: 10, y: 20, width: 801, height: 600, maximized: false }, 'agrandie seulement si c\'est exactement vrai');
});

test('0.38.2 position : rien n\'est enregistré en plein écran, réduite ou en mode console ; agrandie : on garde la taille normale', () => {
  assert.strictEqual(windowstate.shouldSave({ fullScreen: false, minimized: false, console: false }), true);
  assert.strictEqual(windowstate.shouldSave({ fullScreen: true }), false);
  assert.strictEqual(windowstate.shouldSave({ minimized: true }), false);
  assert.strictEqual(windowstate.shouldSave({ console: true }), false);
  assert.strictEqual(windowstate.shouldSave({ destroyed: true }), false);
  assert.deepStrictEqual(windowstate.snapshot({ maximized: true, bounds: { x: 0, y: 0, width: 1920, height: 1040 }, normalBounds: { x: 100, y: 80, width: 1440, height: 900 } }), { x: 100, y: 80, width: 1440, height: 900, maximized: true });
  assert.deepStrictEqual(windowstate.snapshot({ maximized: false, bounds: { x: 5, y: 6, width: 1000, height: 700 } }), { x: 5, y: 6, width: 1000, height: 700, maximized: false });
  assert.strictEqual(windowstate.snapshot({ maximized: false, bounds: { x: -32000, y: -32000, width: 160, height: 28 } }), null, 'taille de fenêtre réduite : refusée');
});

test('0.38.2 position : le réglage est nettoyé au chargement et à l\'enregistrement, et n\'est pas dans les exports de sauvegarde', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0382s-'));
  await fsp.writeFile(path.join(dir, 'settings.json'), JSON.stringify({ windowState: { x: 'bizarre' }, whatsNewSeen: '<script>' }));
  const svc = new Service({ libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})), fetchImpl: async () => { throw new Error('non'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true, log: () => {} });
  await svc.init();
  assert.strictEqual(svc.settings.windowState, null);
  assert.strictEqual(svc.settings.whatsNewSeen, '');
  await svc.saveSettings({ windowState: { x: 10, y: 20, width: 1000, height: 700, maximized: true }, whatsNewSeen: '0.38.2' });
  assert.deepStrictEqual(svc.settings.windowState, { x: 10, y: 20, width: 1000, height: 700, maximized: true });
  assert.strictEqual(svc.settings.whatsNewSeen, '0.38.2');
  await svc.saveSettings({ windowState: { x: 10, width: 1 }, whatsNewSeen: 5 });
  assert.strictEqual(svc.settings.windowState, null, 'valeur abîmée : effacée');
  assert.strictEqual(svc.settings.whatsNewSeen, '0.38.2', 'type incorrect : ignoré');
  const saved = JSON.parse(await fsp.readFile(path.join(dir, 'settings.json'), 'utf8'));
  assert.strictEqual(saved.whatsNewSeen, '0.38.2');
  const backup = read('src/core/backup.js');
  assert.ok(!/SETTINGS_EXPORTED = \[[^\]]*(windowState|whatsNewSeen)/.test(backup), 'la position d\'un PC n\'a rien à faire sur un autre');
});

test('0.38.2 position : main.js la reprend au démarrage (hors mode console), l\'enregistre sans bruit et sans toucher au mode console', () => {
  const main = read('src/main.js');
  assert.match(main, /restoredWindowPlace\(uiMode\)/);
  assert.match(main, /if \(mode === 'console' \|\| !service \|\| !service\.settings\.windowState\) return null;/);
  assert.match(main, /windowstate\.pick\(service\.settings\.windowState, all\)/);
  assert.match(main, /for \(const ev of \['move', 'resize', 'maximize', 'unmaximize'\]\) win\.on\(ev, rememberWindowPlaceSoon\)/);
  assert.match(main, /win\.on\('close', \(\) => \{ rememberWindowPlace\(\); \}\)/);
  assert.match(main, /win\.maximize\(\)/);
  assert.match(main, /windowstate\.shouldSave\(\{ destroyed: false, fullScreen: win\.isFullScreen\(\), minimized: win\.isMinimized\(\), console: uiMode === 'console' \}\)/);
  assert.match(main, /\{ x: place\.bounds\.x, y: place\.bounds\.y \}/);
});

// ---------- Pop-up « Nouveautés » ----------

test('0.38.2 nouveautés : la première entrée est la version du programme, toutes en français simple et bien formées', () => {
  assert.strictEqual(nouveautes.NOTES[0].version, pkg.version, 'à chaque version : ajouter une entrée EN HAUT de src/core/nouveautes.js');
  const seen = new Set();
  for (const n of nouveautes.NOTES) {
    assert.match(n.version, /^\d+\.\d+\.\d+$/);
    assert.ok(!seen.has(n.version), 'pas de doublon');
    seen.add(n.version);
    assert.ok(n.title && n.title.length < 80, n.version);
    assert.ok(n.items.length >= 3 && n.items.length <= 7, 'ni vide ni roman : ' + n.version);
    for (const it of n.items) assert.ok(typeof it === 'string' && it.length > 20 && it.length < 420, it);
  }
  const order = nouveautes.NOTES.map(n => n.version);
  assert.deepStrictEqual(order, order.slice().sort((a, b) => nouveautes.compare(b, a)), 'de la plus récente à la plus ancienne');
});

test('0.38.2 nouveautés : montré une seule fois par version, les versions sautées sont regroupées (3 au plus), première installation = la dernière seulement', () => {
  // Depuis la 1.0 le pop-up ne garde que la version en cours : la logique est essayée sur une fausse liste (troisième paramètre).
  const FAKE = ['0.38.2', '0.38.1', '0.38.0'].map(v => ({ version: v, title: 'Version ' + v, items: ['un élément assez long pour la liste ' + v, 'deux éléments assez longs ' + v, 'trois éléments assez longs ' + v] }));
  const P = (seen, cur) => nouveautes.pending(seen, cur, FAKE);
  assert.deepStrictEqual(P('', '0.38.2').map(n => n.version), ['0.38.2'], 'rien d\'enregistré (installation neuve, ou première fois avec cette fonction)');
  assert.deepStrictEqual(P('0.38.2', '0.38.2'), [], 'déjà vu');
  assert.deepStrictEqual(P('0.38.1', '0.38.2').map(n => n.version), ['0.38.2']);
  assert.deepStrictEqual(P('0.37.0', '0.38.2').map(n => n.version), ['0.38.2', '0.38.1', '0.38.0'], 'versions sautées : toutes, de la plus récente à la plus ancienne');
  assert.deepStrictEqual(P('0.30.0', '0.38.2').map(n => n.version), ['0.38.2', '0.38.1', '0.38.0'], 'jamais plus de 3');
  assert.deepStrictEqual(P('0.39.0', '0.38.2'), [], 'retour à une version plus ancienne : rien à annoncer');
  assert.deepStrictEqual(P('0.38.1', '0.38.5').map(n => n.version), ['0.38.2'], 'version sans note à elle : on montre les notes qui existent');
  assert.deepStrictEqual(P('0.38.1', ''), []);
  assert.deepStrictEqual(P('n\'importe quoi', '0.38.2').map(n => n.version), ['0.38.2']);
  assert.deepStrictEqual(nouveautes.latest('0.38.2', 2, FAKE).map(n => n.version), ['0.38.2', '0.38.1']);
  assert.deepStrictEqual(nouveautes.pending('1.1.0', '1.2.0').map(n => n.version), ['1.2.0'], 'vraie liste : de la 1.1 à la 1.2, on montre la 1.2');
  const copy = P('', '0.38.2')[0];
  copy.items.push('x');
  assert.ok(!FAKE[0].items.includes('x'), 'ce qu\'on rend est une copie');
  assert.strictEqual(nouveautes.cleanSeen(' 0.38.2 '), '0.38.2');
  assert.strictEqual(nouveautes.cleanSeen('0.38'), '');
  assert.strictEqual(nouveautes.cleanSeen(null), '');
});

test('0.38.2 nouveautés : branché partout (interface bureau seulement, bouton dans Options › Outils, IPC, texte inclus dans l\'application installée)', () => {
  const main = read('src/main.js');
  const preload = read('src/preload.js');
  const app = read('src/renderer/app.js');
  assert.match(main, /on\('whatsNew', \(force\) =>/);
  assert.match(main, /on\('whatsNewSeen', async \(\) =>/);
  assert.match(preload, /'whatsNew', 'whatsNewSeen'/);
  assert.match(app, /async function openWhatsNew\(force\)/);
  assert.match(app, /if \(S\.console\) return;/, 'jamais en mode console');
  assert.match(app, /id: 'btn-whatsnew', onclick: \(\) => openWhatsNew\(true\)/);
  assert.match(app, /onClose: \(\) => \{ if \(force !== true\) call\('whatsNewSeen'\); \}/, 'seulement le pop-up automatique compte comme « vu »');
  assert.match(app, /scheduleWhatsNew\(\);/);
  assert.ok(fs.existsSync(path.join(ROOT, 'src/core/nouveautes.js')), 'sous src/ : embarqué par electron-builder');
  assert.ok(pkg.build.files.includes('src/**/*'));
  assert.match(read('src/renderer/styles.css'), /\.wn-list\{/);
});

// ---------- Interface : bouton de test des succès, version, documents ----------

test('0.38.2 interface : le bouton « Tester la lecture des succès » existe et copie le rapport', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /id: 'btn-steam-ach-test', onclick: runAchTest\b/);
  assert.match(app, /'Copier le rapport', primary: true, id: 'ach-diag-copy'/);
  assert.match(read('src/preload.js'), /'achievementsDiagnose'/);
  assert.match(read('src/main.js'), /on\('achievementsDiagnose'/);
});

test('0.38.2 version : package.json, notes de version, LISEZ-MOI et guide Linux à la même version ; mode console intact', () => {
  assert.match(pkg.version, /^(0\.(38|39|40)|[1-9]\d*\.\d+)\.\d+$/);   // 0.39.0 : la version a avancé ; les notes de la 0.38.2 restent dans les documents
  assert.match(read('docs/historique-des-versions.md'), /\n## Omni Gaming 0\.38\.2\r?\n/);
  const lisez = fs.readFileSync(path.join(ROOT, 'LISEZ-MOI.txt'), 'utf8');
  assert.ok(lisez.includes('0.38.2') && lisez.includes('NOUVEAUTÉS DE LA 0.38.2'));
  assert.ok(read('linux/GUIDE-LINUX-NIXOS.txt').includes('0.38.2'));
  assert.ok(!/0\.38\.1/.test(read('linux/GUIDE-LINUX-NIXOS.txt').split('\n').slice(0, 12).join('\n')), 'en-tête du guide : plus l\'ancienne version');
  const lock = require('./console-lock');   // 0.39.0 : le mode console a changé exprès (voir test/console-lock.js)
  assert.strictEqual(sha1('src/renderer/console.js'), lock.js, 'le mode console n\'a pas bougé sans le dire');
  assert.strictEqual(sha1('src/renderer/console.css'), lock.css, 'le mode console n\'a pas bougé sans le dire');
});
