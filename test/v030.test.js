'use strict';
// 0.30.0 : retours d'un testeur (succès/métadonnées sur un autre PC, retour d'Omni après un jeu, quitter pendant un jeu, ...).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const steam = require('../src/core/steam');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// ---------- Succès et métadonnées : ce que Steam a répondu, dit en un mot ----------

test('classifyStatsResponse : succès, profil privé, jeu sans succès, connexion demandée, vide', () => {
  assert.strictEqual(steam.classifyStatsResponse('<playerstats><achievements><achievement closed="1"><name>A</name></achievement></achievements></playerstats>'), 'ok');
  assert.strictEqual(steam.classifyStatsResponse('<response><error><![CDATA[This profile is private.]]></error></response>'), 'private');
  assert.strictEqual(steam.classifyStatsResponse('<playerstats><error><![CDATA[Requested app has no stats]]></error></playerstats>'), 'nostats');
  assert.strictEqual(steam.classifyStatsResponse('<!DOCTYPE html><html><body>Sign in to Steam</body></html>'), 'login');
  assert.strictEqual(steam.classifyStatsResponse('<html><body>Bonjour</body></html>'), 'unknown');
  assert.strictEqual(steam.classifyStatsResponse(''), 'empty');
  assert.strictEqual(steam.classifyStatsResponse(null), 'empty');
  assert.strictEqual(steam.classifyStatsResponse('n\'importe quoi'), 'unknown');
});

test('fetchStoreDetails : le code HTTP est gardé dans « detail » (pour le journal)', async () => {
  const limited = await steam.fetchStoreDetails('220', { fetchImpl: async () => ({ ok: false, status: 403 }) });
  assert.strictEqual(limited.status, 'ratelimited');
  assert.strictEqual(limited.detail, 'HTTP 403');
  const broken = await steam.fetchStoreDetails('220', { fetchImpl: async () => ({ ok: false, status: 500 }) });
  assert.strictEqual(broken.status, 'error');
  assert.strictEqual(broken.detail, 'HTTP 500');
});

// ---------- Retour d'Omni et « quitter » pendant un jeu ----------

test('main.js : le suivi des fenêtres de jeu est branché sur le service (et plus sur les boutiques)', () => {
  const m = read('src/main.js');
  const at = m.indexOf('service = new Service(');
  assert.ok(at > 0);
  const svc = m.slice(at);
  assert.ok(/gameWindow\.onRunning\(/.test(svc), 'la fin d\'une partie doit faire revenir Omni');
  assert.ok(/gameWindow\.launched\(/.test(svc), 'le lancement doit réduire Omni');
  const shops = m.slice(m.indexOf('shopView = createShopView('), at);
  assert.ok(!/gameWindow\.(onRunning|launched)/.test(shops), 'plus de branchement inutile côté boutiques');
});

test('console : plus de bouton « Quitter » grisé pendant un jeu, une demande à trois réponses à la place', () => {
  const c = read('src/renderer/console.js');
  assert.ok(!/exitBlocked/.test(c));
  assert.ok(!/disabled:\s*!canExit\(\)/.test(c));
  assert.ok(/function leave\(opts\)/.test(c));
  assert.ok(/Le jeu est fermé/.test(c) && /quand même/.test(c));
  assert.ok(/forgetRunning/.test(read('src/preload.js')) && /on\('forgetRunning'/.test(read('src/main.js')));
});

async function make(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v030-'));
  const events = []; const logs = [];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: (c, p) => events.push([c, p]), enrichDelayMs: 0, log: m => logs.push(m)
  }, extra || {}));
  await svc.init();
  return { svc, events, logs };
}
const tick = () => new Promise(r => setImmediate(r));

test('le contrôle des parties se fait toutes les 10 secondes (retour d\'Omni plus rapide qu\'avant)', async () => {
  const { svc } = await make();
  assert.strictEqual(svc.track.pollMs, 10000);
  assert.strictEqual(svc.track.flushEvery, 60);
});

test('« le jeu est fermé » : la partie est oubliée tout de suite, le suivi s\'arrête, le temps déjà joué est gardé', async () => {
  const { svc, events } = await make({
    isProcessRunning: async () => true,                    // un programme d'aide resté ouvert : Omni croirait la partie sans fin
    sleep: async () => { await tick(); },
    track: { startWaitMs: 9000, startPollMs: 3000, pollMs: 30000, flushEvery: 1, minSeconds: 60 }
  });
  const g = lib.upsert(svc.library, { title: 'Jeu', launcher: 'EA', externalId: 'J', exe: 'E:\\Jeux\\J\\Jeu.exe', installed: true, hours: 1 }, '2026-12-01T10:00:00Z').game;
  assert.strictEqual((await svc.launch(g.id, 0, 'play')).ok, true);
  for (let i = 0; i < 50 && !(svc.running.get(g.id) && svc.running.get(g.id).state === 'running'); i++) await tick();
  assert.strictEqual(svc.running.get(g.id).state, 'running');
  const r = svc.forgetRunning(g.id);
  assert.deepStrictEqual(r, { ok: true, cleared: 1 });
  assert.strictEqual(svc.runningList().length, 0);
  assert.deepStrictEqual(events.filter(e => e[0] === 'game').pop()[1], { running: [] });
  await svc.idle();                                         // la boucle de suivi s'arrête : sinon ce test ne finirait jamais
  assert.strictEqual(svc.tracking.size, 0);
  assert.strictEqual(svc.forgetRunning('inconnu').cleared, 0);
});

test('« le jeu est fermé » puis jeu relancé : la nouvelle partie est bien suivie', async () => {
  let running = true;
  const { svc } = await make({
    isProcessRunning: async () => running,
    sleep: async () => { await tick(); },
    track: { startWaitMs: 9000, startPollMs: 3000, pollMs: 30000, flushEvery: 1000, minSeconds: 60 }
  });
  const g = lib.upsert(svc.library, { title: 'Jeu', launcher: 'EA', externalId: 'J', exe: 'E:\\Jeux\\J\\Jeu.exe', installed: true }, '2026-12-01T10:00:00Z').game;
  await svc.launch(g.id, 0, 'play');
  for (let i = 0; i < 50 && !(svc.running.get(g.id) && svc.running.get(g.id).state === 'running'); i++) await tick();
  svc.forgetRunning(g.id);
  await svc.launch(g.id, 0, 'play');                        // relancé avant que l'ancien suivi ait fini de s'éteindre
  for (let i = 0; i < 50 && !(svc.running.get(g.id) && svc.running.get(g.id).state === 'running'); i++) await tick();
  assert.ok(svc.running.get(g.id), 'la nouvelle partie est notée en cours');
  running = false;                                          // le jeu se ferme pour de bon
  await svc.idle();
  assert.strictEqual(svc.runningList().length, 0);
  assert.strictEqual(svc.tracking.size, 0);
});

test('programmes d\'aide ignorés pour savoir si un jeu tourne (service anti-triche, rapport de plantage)', () => {
  const script = require('../src/core/procwatch').buildPathScript('E:\\Jeux\\X');
  const skip = new RegExp(/-notmatch '([^']+)'/.exec(script)[1], 'i');   // le vrai filtre du script, essayé sur des noms de programmes
  for (const n of ['BEService.exe', 'BEService_x64.exe', 'EasyAntiCheat.exe', 'EasyAntiCheat_EOS.exe', 'UnityCrashHandler64.exe', 'crashpad_handler.exe', 'unins000.exe', 'vcredist_x64.exe', 'CrashReportClient.exe']) assert.ok(skip.test(n), n);
  assert.ok(!skip.test('Hades.exe') && !skip.test('Game-Win64-Shipping.exe'));
});

// ---------- Steam Famille : le nom de qui possède le jeu ----------

const XML = name => '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><profile><steamID64>76561198000000001</steamID64><steamID><![CDATA[' + name + ']]></steamID><privacyState>private</privacyState></profile>';

test('parseProfileName : pseudo lu dans le profil public (même privé), nettoyé ; rien d\'inventé', () => {
  assert.strictEqual(steam.parseProfileName(XML('Papa  Ours')), 'Papa Ours');
  assert.strictEqual(steam.parseProfileName('<profile><steamID>A &amp; B</steamID></profile>'), 'A & B');
  assert.strictEqual(steam.parseProfileName('<response><error>Profil introuvable</error></response>'), '');
  assert.strictEqual(steam.parseProfileName('<html>Connexion</html>'), '');
  assert.strictEqual(steam.parseProfileName(''), '');
  assert.strictEqual(steam.parseProfileName('<profile><steamID>76561198000000001</steamID></profile>'), '', 'un identifiant n\'est pas un pseudo');
  assert.strictEqual(steam.parseProfileName(XML('x'.repeat(200))).length, 64);
});

test('fetchPersonaNames : sans clé (profil XML), avec clé (un seul lot), échecs sans exception', async () => {
  const urls = [];
  const ok = await steam.fetchPersonaNames(['76561198000000001', '76561198000000002', 'pas-un-id', '76561198000000001'], {
    fetchImpl: async u => { urls.push(u); return { ok: true, status: 200, text: async () => XML(/0002/.test(u) ? 'Maman' : 'Papa') }; }
  });
  assert.deepStrictEqual(ok.names, { '76561198000000001': 'Papa', '76561198000000002': 'Maman' });
  assert.strictEqual(ok.asked, 2);
  assert.ok(urls.every(u => /^https:\/\/steamcommunity\.com\/profiles\/\d{17}\/\?xml=1/.test(u)));

  const keyUrls = [];
  const withKey = await steam.fetchPersonaNames(['76561198000000001', '76561198000000002'], {
    apiKey: 'CLE-SECRETE',
    fetchImpl: async u => { keyUrls.push(u); return { ok: true, status: 200, json: async () => ({ response: { players: [{ steamid: '76561198000000001', personaname: 'Papa' }, { steamid: '76561198000000002', personaname: 'Maman' }] } }) }; }
  });
  assert.strictEqual(keyUrls.length, 1, 'un seul appel pour tout le lot');
  assert.deepStrictEqual(withKey.names, { '76561198000000001': 'Papa', '76561198000000002': 'Maman' });

  const limited = await steam.fetchPersonaNames(['76561198000000001', '76561198000000002'], { fetchImpl: async () => ({ ok: false, status: 429 }) });
  assert.deepStrictEqual(limited.names, {});
  assert.strictEqual(limited.detail, 'profil : HTTP 429');
  const boom = await steam.fetchPersonaNames(['76561198000000001'], { apiKey: 'CLE-SECRETE', fetchImpl: async u => { throw new Error('échec sur ' + u); } });
  assert.deepStrictEqual(boom.names, {});
  assert.ok(!/CLE-SECRETE/.test(JSON.stringify(boom)), 'la clé ne sort jamais dans le détail');
  assert.deepStrictEqual((await steam.fetchPersonaNames([], {})).names, {});
});

test('Steam Famille : le service apprend le pseudo, le garde, et ne redemande pas ce qui a échoué avant 6 h', async () => {
  let calls = 0;
  const { svc, logs } = await make({
    fetchImpl: async u => { calls++; return /0001/.test(u) ? { ok: true, status: 200, text: async () => XML('Papa') } : { ok: false, status: 404 }; }
  });
  const n = await svc._learnPeople(['76561198000000001', '76561198000000002', 'x'], '');
  assert.strictEqual(n, 1);
  assert.strictEqual(svc.settings.steamPeople['76561198000000001'], 'Papa');
  assert.strictEqual(calls, 2);
  assert.strictEqual(await svc._learnPeople(['76561198000000001', '76561198000000002'], ''), 0);
  assert.strictEqual(calls, 2, 'connu ou échoué récemment : aucune nouvelle demande');
  assert.ok(logs.some(l => /Steam Famille : 1 nom\(s\) trouvé\(s\) sur 2/.test(l)));
  assert.ok(!logs.some(l => /Papa/.test(l)), 'aucun pseudo dans le journal');
});

// ---------- Succès Steam : le journal dit ce que Steam a répondu (sans identifiant), et la personne sait quoi faire ----------

const SID = '76561198000000009';
async function steamGame(extra) {
  const ctx = await make(extra);
  const g = lib.upsert(ctx.svc.library, { title: 'Jeu Steam', launcher: 'Steam', externalId: '220', installed: true }, '2026-12-01T10:00:00Z').game;
  return Object.assign(ctx, { g });
}

test('succès Steam : profil privé sans connexion → message clair + journal « réponse : private » (aucun identifiant)', async () => {
  const { svc, g, logs } = await steamGame({
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<response><error><![CDATA[This profile is private.]]></error></response>' })
  });
  svc.settings.steamId = SID;
  const r = await svc.loadAchievements(g.id, 0);
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /profil Steam est privé/);
  const line = logs.find(l => /Succès Steam : pas de succès lisibles/.test(l));
  assert.ok(line && /réponse : private/.test(line) && /connecté à Steam dans Omni : non/.test(line) && /identifiant renseigné : oui/.test(line), JSON.stringify(logs));
  assert.ok(!logs.join('\n').includes(SID), 'jamais l\'identifiant dans le journal');
});

test('succès Steam : connexion expirée (page de connexion reçue) → « reconnecte-toi » ; jeu sans succès → noté une fois', async () => {
  const html = { loggedIn: true, steamId: SID, fetchText: async () => ({ text: '<!DOCTYPE html><html><head><title>Sign in</title></head><body>login</body></html>' }) };
  const a = await steamGame({ steamSession: Object.assign({ status: async () => ({ loggedIn: true, steamId: SID }) }, html) });
  const r = await a.svc.loadAchievements(a.g.id, 0);
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /demande de te reconnecter/);
  assert.ok(a.logs.some(l => /réponse : login ; connecté à Steam dans Omni : oui/.test(l)));

  const none = await steamGame({ steamSession: { status: async () => ({ loggedIn: true, steamId: SID }), fetchText: async () => ({ text: '<playerstats><error><![CDATA[Requested app has no stats]]></error></playerstats>' }) } });
  const rn = await none.svc.loadAchievements(none.g.id, 0);
  assert.strictEqual(rn.none, true);
  assert.match(rn.message, /pas de succès/);
});

test('métadonnées Steam : un refus de Steam (403, 429) est expliqué dans le journal avec le code reçu', async () => {
  const { svc, g, logs } = await steamGame({ fetchImpl: async () => ({ ok: false, status: 403 }), enrichRateRetries: 0 });
  g.sources[0].installed = true;
  await svc.enrichSteam(false).catch(() => {});
  const all = logs.join('\n');
  assert.ok(/Métadonnées : 0 fiche récupérée sur 1/.test(all) && /Steam a demandé de ralentir \(HTTP 403\)/.test(all), all);
  assert.ok(!/76561198/.test(all));
});

test('le service dit si la partie est suivie (programme ou dossier connus) quand il prévient la fenêtre', async () => {
  const seen = [];
  const { svc } = await make({ isProcessRunning: async () => false, onLaunched: (g, src, info) => seen.push(info), track: { startWaitMs: 0, startPollMs: 1, pollMs: 1, flushEvery: 1000, minSeconds: 60, untrackedGraceMs: 5 }, sleep: async () => {} });
  const a = lib.upsert(svc.library, { title: 'Suivi', launcher: 'EA', externalId: 'A', exe: 'E:\\Jeux\\A\\A.exe', installed: true }, '2026-12-01T10:00:00Z').game;
  const b = lib.upsert(svc.library, { title: 'Inconnu', launcher: 'EA', externalId: 'B', launchUri: 'origin2://game/launch?offerIds=1', installed: true }, '2026-12-01T10:00:00Z').game;
  await svc.launch(a.id, 0, 'play');
  await svc.launch(b.id, 0, 'play');
  assert.deepStrictEqual(seen, [{ tracked: true }, { tracked: false }]);
  await svc.idle();
});
