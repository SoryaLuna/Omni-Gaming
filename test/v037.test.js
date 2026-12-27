'use strict';
// 0.37 : succès Steam relus après les synchronisations ; Panorama (taille / espace requis) ; Discord et Element dans Social ; mises à jour (progression,
// fréquence, fenêtre d'annonce). Aucun vrai Steam, aucun vrai réseau : tout est simulé.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const crypto = require('crypto');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v037-'));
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

const xmlWith = (done, total) => '<playerstats><achievements>' + Array.from({ length: total }, (_, i) => '<achievement closed="' + (i < done ? 1 : 0) + '"><name>S' + i + '</name></achievement>').join('') + '</achievements></playerstats>';
const SID = '76561198000000001';
function fakeSession(state) {
  return {
    status: async () => ({ loggedIn: true, steamId: SID }),
    fetchText: async url => {
      const id = /stats\/(\d+)\//.exec(url)[1];
      state.urls.push(url);
      if (state.fail && state.fail.has(id)) throw new Error('Steam ne répond pas');
      const d = state.done[id] || [0, 3];
      return { ok: true, status: 200, url, text: xmlWith(d[0], d[1]) };
    }
  };
}
const add = (svc, title, id, extra) => lib.upsert(svc.library, Object.assign({ title, launcher: 'Steam', externalId: id }, extra || {}));
const srcOf = (svc, title) => svc.library.games.find(g => g.title === title).sources[0];

test('0.37 succès : jeux à relire = ceux dont les heures ont changé, jamais lus, lus avant la 0.37, puis les jeux jamais lancés ; pas ceux à jour, ni les jeux sans succès récents', async () => {
  const { svc } = await makeService();
  const t0 = 1_800_000_000_000;
  svc.clock = () => t0;
  add(svc, 'Changé', '1', { hours: 12, lastPlayed: '2026-12-01' });
  srcOf(svc, 'Changé').achievements = { unlocked: 1, total: 5, fetchedAt: t0 - 1000, lang: 'fr', hoursAt: 10, lastAt: '2026-12-01', localAt: 0 };
  add(svc, 'Jamais lu', '2', { hours: 3 });
  add(svc, 'Jamais joué', '3');
  add(svc, 'Ancien', '4', { hours: 5 });
  srcOf(svc, 'Ancien').achievements = { unlocked: 2, total: 5, fetchedAt: t0 - 5 * 3600 * 1000, lang: 'fr' };
  add(svc, 'À jour', '5', { hours: 5, lastPlayed: '2026-11-30' });
  srcOf(svc, 'À jour').achievements = { unlocked: 2, total: 5, fetchedAt: t0 - 1000, lang: 'fr', hoursAt: 5, lastAt: '2026-11-30', localAt: 0 };
  add(svc, 'Sans succès', '6', { hours: 5 });
  srcOf(svc, 'Sans succès').achievements = { unlocked: 0, total: 0, fetchedAt: t0 - 1000 };
  add(svc, 'Sans succès ancien', '7', { hours: 5 });
  srcOf(svc, 'Sans succès ancien').achievements = { unlocked: 0, total: 0, fetchedAt: t0 - 8 * 24 * 3600 * 1000 };
  add(svc, 'À jour mais vieux', '8', { hours: 5 });
  srcOf(svc, 'À jour mais vieux').achievements = { unlocked: 2, total: 5, fetchedAt: t0 - 9 * 24 * 3600 * 1000, lang: 'fr', hoursAt: 5, lastAt: '', localAt: 0 };
  lib.upsert(svc.library, { title: 'Autre launcher', launcher: 'GOG', externalId: '9', hours: 9 });
  const order = svc._achievementCandidates().map(c => c.title);
  // 0.40.2 : les jeux jamais lancés (et jamais lus) viennent en tout dernier au lieu d'être oubliés
  assert.deepStrictEqual(order, ['Changé', 'Jamais lu', 'Ancien', 'Sans succès ancien', 'À jour mais vieux', 'Jamais joué']);
});

test('0.37 succès : la relecture trouve les nouveaux succès, note la date, enregistre une fois, et un jeu inchangé n\'est plus redemandé', async () => {
  const st = { urls: [], done: { '10': [2, 4], '11': [0, 3] } };
  const { svc, logs, events } = await makeService({ steamSession: fakeSession(st) });
  add(svc, 'Jeu A', '10', { hours: 20, lastPlayed: '2026-12-10' });
  add(svc, 'Jeu B', '11', { hours: 1 });
  let r = await svc.refreshAchievements();
  assert.deepStrictEqual([r.checked, r.changed, r.failed], [2, 1, 0]);
  const a = srcOf(svc, 'Jeu A').achievements;
  assert.deepStrictEqual([a.unlocked, a.total, a.hoursAt, a.lastAt], [2, 4, 20, '2026-12-10']);
  assert.ok(events.some(e => e[0] === 'library' && e[1].reason === 'achievements'));
  assert.deepStrictEqual((await svc.refreshAchievements()), { checked: 0, changed: 0, failed: 0, newly: 0, stopped: '' }, 'rien à relire : aucune demande');
  assert.strictEqual(st.urls.length, 2);

  // le joueur joue, Steam compte plus d'heures, un succès tombe
  srcOf(svc, 'Jeu A').hours = 22;
  st.done['10'] = [3, 4];
  r = await svc.refreshAchievements();
  assert.deepStrictEqual([r.checked, r.changed, r.newly], [1, 1, 1]);
  assert.strictEqual(srcOf(svc, 'Jeu A').achievements.unlocked, 3);
  assert.ok(logs.some(l => /Succès Steam \(jeu 10, via page\) : 2 -> 3 obtenus sur 4/.test(l)), logs.join('\n'));
  assert.ok(!logs.some(l => /access_token|steamLoginSecure/i.test(l)));
  assert.strictEqual(new Set(st.urls).size, st.urls.length, 'chaque demande a une adresse différente (aucun cache)');
});

test('0.37 succès : 5 échecs de suite = on arrête sans insister ; un seul échec ne bloque pas les autres', async () => {
  const st = { urls: [], done: {}, fail: new Set(['1', '2', '3', '4', '5', '6']) };
  const { svc } = await makeService({ steamSession: fakeSession(st) });
  for (let i = 1; i <= 8; i++) add(svc, 'J' + i, String(i), { hours: i });
  const r = await svc.refreshAchievements();
  assert.strictEqual(r.failed, 5);
  assert.match(r.stopped, /ne répond pas/);
  assert.strictEqual(st.urls.length, 5);

  const st2 = { urls: [], done: {}, fail: new Set(['2']) };
  const b = await makeService({ steamSession: fakeSession(st2) });
  for (let i = 1; i <= 4; i++) add(b.svc, 'K' + i, String(i), { hours: i });
  const r2 = await b.svc.refreshAchievements();
  assert.deepStrictEqual([r2.checked, r2.failed, r2.stopped], [4, 1, '']);
});

test('0.37 succès : « Synchroniser » (Steam seul ou tout) lance la relecture en arrière-plan, seulement si Steam a réussi', async () => {
  const { svc } = await makeService();
  let n = 0;
  svc.refreshAchievements = () => { n++; return Promise.resolve({}); };
  svc._syncSteam = async () => ({ ok: true, message: 'ok', warnings: [] });
  await svc.syncSteam();
  assert.strictEqual(n, 1);
  svc._syncEpic = async () => ({ ok: false, skipped: true, warnings: [] });
  svc._syncLaunchers = async () => ({ ok: false, skipped: true, warnings: [] });
  svc._syncGog = async () => ({ ok: false, skipped: true, warnings: [] });
  svc._syncAmazon = async () => ({ ok: false, skipped: true, warnings: [] });
  svc._syncWeb = async () => ({ ok: false, skipped: true, warnings: [] });
  await svc.syncAll();
  assert.strictEqual(n, 2);
  svc._syncSteam = async () => ({ ok: false, message: 'Steam : liste non récupérée', warnings: [] });
  await svc.syncSteam();
  await svc.syncAll();
  assert.strictEqual(n, 2, 'Steam en échec : pas de relecture');
});

test('0.37 succès : un jeu Steam fermé = ses succès sont relus peu après (Steam les envoie à la fermeture)', async () => {
  const st = { urls: [], done: { '77': [1, 3] } };
  const { svc } = await makeService({ steamSession: fakeSession(st), achAfterGameMs: 5 });
  add(svc, 'Jeu', '77', { hours: 2 });
  const g = svc.library.games[0];
  svc._scheduleAchievementsAfterGame(g.id);
  for (let i = 0; i < 40 && !st.urls.length; i++) await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(st.urls.length, 1);
  await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(srcOf(svc, 'Jeu').achievements.unlocked, 1);
  const off = await makeService({ steamSession: fakeSession(st), achAfterGameMs: -1 });
  add(off.svc, 'Jeu', '77', { hours: 2 });
  off.svc._scheduleAchievementsAfterGame(off.svc.library.games[0].id);
  await new Promise(r => setTimeout(r, 30));
  assert.strictEqual(st.urls.length, 1, 'délai négatif = désactivé');
});

test('0.37 succès : la lecture de Steam par la session ne garde rien en cache (« no-store », en-têtes, adresse changeante)', () => {
  const src = read('src/steam-session.js');
  assert.match(src, /cache: 'no-store'/);
  assert.match(src, /'Cache-Control': 'no-cache'/);
  assert.match(src, /extraHeaders: 'Cache-Control: no-cache\\nPragma: no-cache'/);
  assert.match(src, /cache:"no-store"/, 'requête interne de la page');
  assert.match(read('src/core/service.js'), /xml=1&l=' \+ this\.steamLang\(\) \+ '&t=' \+ this\.clock\(\)/);
  assert.match(read('src/renderer/app.js'), /ACH_FRESH = 30 \* 60 \* 1000/);
});

// ---------- Panorama : taille sur le disque / espace requis ----------

function storeFetch(bytesText, calls) {
  return async url => {
    calls.push(url);
    const id = /appids=(\d+)/.exec(url)[1];
    return { ok: true, status: 200, json: async () => ({ [id]: { success: true, data: { pc_requirements: { minimum: '<ul><li><strong>Storage:</strong> ' + bytesText + ' available space</li></ul>' } } } }) };
  };
}

test('0.37 Panorama : espace requis d\'un jeu Steam non installé (fiche Steam), gardé en mémoire', async () => {
  const calls = [];
  const { svc } = await makeService({ fetchImpl: storeFetch('50 GB', calls) });
  add(svc, 'Gros jeu', '555');
  const g = svc.library.games[0];
  const r = await svc.requiredSpace(g.id, 0);
  assert.deepStrictEqual([r.ok, r.bytes, r.kind], [true, 50 * 1024 ** 3, 'editeur']);
  await svc.requiredSpace(g.id, 0);
  assert.strictEqual(calls.length, 1, 'une seule demande à la boutique');
});

test('0.37 Panorama : un jeu GOG dont la fiche Steam est connue reprend l\'espace demandé sur Steam ; sans fiche connue : inconnu', async () => {
  const calls = [];
  const { svc } = await makeService({ fetchImpl: storeFetch('12,5 GB', calls) });
  lib.upsert(svc.library, { title: 'Jeu GOG', launcher: 'GOG', externalId: '77' });
  lib.upsert(svc.library, { title: 'Autre jeu', launcher: 'GOG', externalId: '78' });
  const g = svc.library.games.find(x => x.title === 'Jeu GOG');
  g.meta = { matchedSteamId: '4242' };
  const r = await svc.requiredSpace(g.id, 0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.bytes, Math.round(12.5 * 1024 ** 3));
  assert.match(calls[0], /appids=4242/);
  const other = await svc.requiredSpace(svc.library.games.find(x => x.title === 'Autre jeu').id, 0);
  assert.strictEqual(other.ok, false);
  assert.strictEqual(calls.length, 1);
});

test('0.37 Panorama : « Espace requis » pour un jeu non installé, « Taille sur le disque » pour un jeu installé ; le mode console n\'est pas touché', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /stat\(installed \? 'Taille sur le disque' : 'Espace requis'/);
  assert.match(app, /function mdWatchNeed\(g\)/);
  assert.match(app, /call\('requiredSpace', g\.id, needSourceIndex\(g\)\)/);
  assert.match(app, /mdWatchSize\(g\);\s+mdWatchNeed\(g\);/);
  const h = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
  const lock = require('./console-lock');   // 0.39.0 : le mode console a changé exprès (voir test/console-lock.js)
  assert.strictEqual(h('src/renderer/console.js'), lock.js);
  assert.strictEqual(h('src/renderer/console.css'), lock.css);
});

// ---------- Social : Discord et Element avant « Chat Steam » ----------

test('0.37 Social : Element est une page sociale à session séparée ; il passe avant le chat Steam (0.39 : micro, partage d\'écran et notifications, jamais la caméra)', () => {
  const shopsCore = require('../src/core/shops');
  assert.deepStrictEqual(shopsCore.SOCIAL.map(x => x.id), ['element', 'soc-steam']);
  const el = shopsCore.findShop('element');
  assert.strictEqual(el.home, 'https://app.element.io/');
  assert.strictEqual(shopsCore.partitionOf('element'), 'persist:shop-element');
  assert.deepStrictEqual(el.permissions, ['microphone', 'screen', 'notifications'], '0.39 : micro, partage d\'écran, notifications ; pas de caméra');
  assert.ok(el.social, 'pas de bloqueur de publicités sur une page sociale');
  assert.ok(shopsCore.HOSTS.includes('app.element.io'));
  assert.notStrictEqual(shopsCore.partitionOf('element'), shopsCore.partitionOf('discord'), 'sessions séparées');
});

test('0.37 Social : la connexion d\'Element est écrite sur le disque comme celle de Discord (gardien de sessions)', () => {
  const main = read('src/main.js');
  assert.match(main, /partition: 'persist:shop-element', url: 'https:\/\/app\.element\.io\/', label: 'Element', mode: 'flush'/);
});

test('0.37 Social : le menu bureau n\'a plus « Discord » ; la page Social a Discord, Element, Chat Steam (0.40 : aussi en mode console)', () => {
  const app = read('src/renderer/app.js');
  assert.ok(!/\['discord', 'Discord'/.test(app), 'plus de Discord dans le menu bureau');
  // 1.4.4 (maquettes de la 2.0 validées) : Boutiques puis Social.
  assert.match(app, /\['shops', 'Boutiques', 'shop', 'view'\],\s*\['social', 'Social', 'users', 'view'\]/);
  assert.match(app, /socialTab: 'discord'/);
  assert.match(app, /const withChat = true;/);   // 0.40 : le mode console a les mêmes onglets (son menu n'a plus de raccourci Discord)
  assert.match(app, /hasDiscord \? \[\{ id: 'discord', label: 'Discord', web: true \}\] : \[\]/);
  // la vue « discord » existe toujours (page à part) ; en mode console elle prend aussi tout l'écran
  assert.match(app, /else if \(isShopView\(view\)\) renderShops\(view\)/);
  assert.match(read('src/renderer/console.js'), /const FULL_VIEWS = \['shops', 'social', 'instant', 'discord'\];/);
});

// ---------- Mises à jour : progression, fréquence, recherche au démarrage, fenêtre d'annonce ----------

const { EventEmitter } = require('events');
const { ExeUpdater } = require('../src/core/exeupdate');
const schedule = require('../src/core/updateschedule');

function fakeUpd(o) {
  const u = new EventEmitter();
  u.calls = [];
  const info = () => ({ version: o.latest, releaseNotes: o.notes });
  u.checkForUpdates = async () => {
    u.calls.push('check');
    if (o.reject) throw o.reject;
    if (o.latest && o.latest !== '0.36.0') {
      u.emit('update-available', info());
      if (u.autoDownload) u._download();
    } else u.emit('update-not-available', info());
    return { updateInfo: info() };
  };
  u._download = () => {
    for (const [p, t, sp] of [[10, 8, 3], [55, 47, 4], [100, 86, 4]]) u.emit('download-progress', { percent: p, transferred: t * 1048576, total: 86 * 1048576, bytesPerSecond: sp * 1048576 });
    u.emit('update-downloaded', info());
  };
  u.downloadUpdate = async () => { u.calls.push('download'); if (o.failDownload) { const e = new Error('net::ERR_INTERNET_DISCONNECTED'); u.emit('error', e); throw e; } u._download(); };
  u.quitAndInstall = (silent, run) => { u.calls.push('install:' + silent + ':' + run); };
  return u;
}
function makeUpd(o, deps) {
  const u = fakeUpd(o || { latest: '0.37.0' });
  const seen = [];
  const up = new ExeUpdater(Object.assign({ autoUpdater: u, isPackaged: true, platform: 'win32', installed: '0.36.0', log: () => {}, getAuto: () => true, installDelayMs: 0, onChange: () => { seen.push(up.snapshot()); } }, deps || {}));
  return { up, u, seen };
}

test('0.37 Mises à jour : avec le téléchargement automatique, la progression (pourcentage, octets, vitesse) arrive étape par étape jusqu\'à « prête »', async () => {
  const { up, seen } = makeUpd({ latest: '0.37.0' });
  const st = await up.scheduledCheck();
  assert.strictEqual(st.phase, 'ready');
  const phases = Array.from(new Set(seen.map(s => s.phase)));
  assert.ok(phases.includes('downloading') && phases.includes('verifying') && phases.includes('ready'), phases.join(','));
  const mid = seen.find(s => s.phase === 'downloading' && s.progress === 55);
  assert.deepStrictEqual([mid.transferred, mid.total, mid.speed], [47 * 1048576, 86 * 1048576, 4 * 1048576]);
  assert.ok(seen.filter(s => s.phase === 'downloading').every(s => s.progress < 100));
  assert.strictEqual(seen.find(s => s.progress === 100 && s.phase === 'verifying').phase, 'verifying');
  assert.strictEqual(st.pending, '0.37.0');
});

test('0.37 Mises à jour : sans téléchargement automatique, la recherche prévue annonce la version (phase « available ») sans rien télécharger', async () => {
  const { up, u } = makeUpd({ latest: '0.37.0', notes: '<p>Succès corrigés</p>' }, { getAuto: () => false });
  const st = await up.scheduledCheck();
  assert.strictEqual(st.phase, 'available');
  assert.strictEqual(st.available, '0.37.0');
  assert.match(st.notes, /Succès corrigés/);
  assert.ok(!u.calls.includes('download'));
  assert.strictEqual(await up.autoCheck(), null, 'l\'ancienne recherche automatique ne se fait toujours qu\'avec le téléchargement automatique');
});

test('0.37 Mises à jour : « Télécharger et installer » installe tout seul dès que le fichier est vérifié (une seule fois)', async () => {
  const { up, u, seen } = makeUpd({ latest: '0.37.0' }, { getAuto: () => false });
  await up.scheduledCheck();
  const r = await up.stage({ install: true });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(u.calls.filter(c => c !== 'check'), ['download', 'install:true:true']);
  assert.strictEqual(up.snapshot().phase, 'installing');
  assert.ok(seen.some(s => s.phase === 'installing'));
  await up.stage({ install: true });
  assert.strictEqual(u.calls.filter(c => c.startsWith('install')).length, 2, 'une demande de plus après « prête » relance l\'installation demandée, pas un second téléchargement');
  assert.strictEqual(u.calls.filter(c => c === 'download').length, 1);
});

test('0.37 Mises à jour : « Installer dès que c\'est prêt » pendant un téléchargement automatique ne relance pas de téléchargement', async () => {
  const { up, u } = makeUpd({ latest: '0.37.0' });
  up.init();
  up.available = '0.37.0'; up.downloading = true;
  const r = await up.stage({ install: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(up.installAfter, true);
  assert.strictEqual(up.snapshot().installAfter, true);
  assert.ok(!u.calls.includes('download'));
  u.emit('update-downloaded', { version: '0.37.0' });
  assert.ok(u.calls.includes('install:true:true'));
});

test('0.37 Mises à jour : un téléchargement qui échoue dit « téléchargement impossible », sans rien installer', async () => {
  const { up, u } = makeUpd({ latest: '0.37.0', failDownload: true }, { getAuto: () => false });
  await up.scheduledCheck();
  const r = await up.stage({ install: true });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /téléchargement impossible \(pas de connexion à Internet\)/);
  assert.strictEqual(up.snapshot().phase, 'error');
  assert.strictEqual(up.installAfter, false);
  assert.ok(!u.calls.some(c => c.startsWith('install')));
});

test('0.37 Mises à jour : « Redémarrer et installer » passe en phase « installing » ; un échec la fait revenir', async () => {
  const { up, u } = makeUpd({ latest: '0.37.0' });
  await up.scheduledCheck();
  const r = up.installNow();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(up.snapshot().phase, 'installing');
  const bad = makeUpd({ latest: '0.37.0' });
  await bad.up.scheduledCheck();
  bad.u.quitAndInstall = () => { throw new Error('boom'); };
  const r2 = bad.up.installNow();
  assert.strictEqual(r2.ok, false);
  assert.notStrictEqual(bad.up.snapshot().phase, 'installing');
});

test('0.37 Mises à jour : fréquence « 1 jour / 1 semaine / 1 mois » et recherche à chaque démarrage', () => {
  const DAY = 86400000;
  const now = 1_800_000_000_000;
  assert.deepStrictEqual(Object.keys(schedule.EVERY), ['day', 'week', 'month']);
  assert.strictEqual(schedule.cleanEvery('semaine'), 'day');
  assert.strictEqual(schedule.cleanEvery('week'), 'week');
  assert.strictEqual(schedule.isDue({ every: 'day', last: 0, now }), true, 'jamais cherché');
  assert.strictEqual(schedule.isDue({ every: 'day', last: now - 23 * 3600e3, now }), false);
  assert.strictEqual(schedule.isDue({ every: 'day', last: now - 25 * 3600e3, now }), true);
  assert.strictEqual(schedule.isDue({ every: 'week', last: now - 6 * DAY, now }), false);
  assert.strictEqual(schedule.isDue({ every: 'week', last: now - 7 * DAY, now }), true);
  assert.strictEqual(schedule.isDue({ every: 'month', last: now - 20 * DAY, now }), false);
  assert.strictEqual(schedule.isDue({ every: 'month', last: now - 31 * DAY, now }), true);
  assert.strictEqual(schedule.isDue({ every: 'month', last: now + DAY, now }), true, 'horloge remise en arrière : on cherche');
  // au démarrage : toujours si la case est cochée, sinon seulement si le délai est passé
  assert.strictEqual(schedule.shouldCheck({ startup: true, atStart: true, every: 'month', last: now - 3600e3, now }), true);
  assert.strictEqual(schedule.shouldCheck({ startup: true, atStart: false, every: 'month', last: now - 3600e3, now }), false);
  assert.strictEqual(schedule.shouldCheck({ startup: true, atStart: false, every: 'day', last: now - 2 * DAY, now }), true);
  assert.strictEqual(schedule.shouldCheck({ startup: false, atStart: true, every: 'week', last: now - 3600e3, now }), false, 'en cours d\'utilisation : seulement le délai');
  assert.strictEqual(schedule.shouldCheck({ startup: false, atStart: true, every: 'week', last: now - 8 * DAY, now }), true);
});

test('0.37 Mises à jour : réglages (fréquence, démarrage) : valeurs par défaut, contrôle des valeurs, sauvegarde exportable', async () => {
  const { svc } = await makeService({});
  assert.deepStrictEqual([svc.settings.appUpdateEvery, svc.settings.appUpdateAtStart, svc.settings.appUpdateLastCheck], ['day', true, 0]);
  await svc.saveSettings({ appUpdateEvery: 'week', appUpdateAtStart: false });
  assert.deepStrictEqual([svc.settings.appUpdateEvery, svc.settings.appUpdateAtStart], ['week', false]);
  await svc.saveSettings({ appUpdateEvery: 'chaque-minute', appUpdateAtStart: 'oui', appUpdateLastCheck: -5 });
  assert.deepStrictEqual([svc.settings.appUpdateEvery, svc.settings.appUpdateAtStart, svc.settings.appUpdateLastCheck], ['week', false, 0], 'valeurs refusées');
  await svc.saveSettings({ appUpdateLastCheck: 1700000000000 });
  assert.strictEqual(svc.settings.appUpdateLastCheck, 1700000000000);
  const backup = require('../src/core/backup');
  const src = fs.readFileSync(path.join(ROOT, 'src/core/backup.js'), 'utf8');
  assert.match(src, /'appUpdateEvery', 'appUpdateAtStart'/);
  assert.ok(!/appUpdateLastCheck/.test(src.slice(src.indexOf('SETTINGS_EXPORTED'), src.indexOf('];', src.indexOf('SETTINGS_EXPORTED')))), 'l\'heure de la dernière recherche n\'est pas exportée');
  assert.ok(backup);
});

test('0.37 Mises à jour : branchements (messages vers la fenêtre, recherche prévue au démarrage puis toutes les 30 min, actions de la fenêtre)', () => {
  const main = read('src/main.js');
  const pre = read('src/preload.js');
  assert.match(pre, /'appUpdateAct'/);
  assert.match(pre, /api\.onAppUpdate = /);
  assert.match(pre, /ipcRenderer\.on\('appupdate', handler\)/);
  assert.match(main, /on\('appUpdateAct', async action =>/);
  assert.match(main, /exeUpdater\.stage\(\{ install: true \}\)/);
  assert.match(main, /onChange: \(\) => pushAppUpdate\(\)/);
  assert.match(main, /win\.webContents\.send\('appupdate', exeUpdater\.snapshot\(\)\)/);
  assert.match(main, /setTimeout\(\(\) => \{ appUpdateTick\(true\); \}, 25 \* 1000\)/);
  assert.match(main, /setInterval\(\(\) => \{ appUpdateTick\(false\); \}, 30 \* 60 \* 1000\)/);
  assert.match(main, /updateSchedule\.shouldCheck\(\{ startup: !!startup, atStart: s\.appUpdateAtStart !== false, every: s\.appUpdateEvery, last: s\.appUpdateLastCheck/);
  // l'heure de la dernière recherche n'est gardée que si la recherche a réussi (pas d'Internet : on réessaie plus tôt)
  assert.match(main, /if \(ok\) await service\.saveSettings\(\{ appUpdateLastCheck: Date\.now\(\) \}\)/);
  // plus de recherche d'Omni Gaming dans la boucle des outils (toutes les 6 h) : le nouveau réglage la remplace
  assert.ok(!/await appUpd\(\)\.autoCheck\(\);/.test(main));
  // IPC : chaque nom du pont a son gestionnaire
  const names = /const NAMES = \[([\s\S]*?)\];/.exec(pre)[1].match(/'([A-Za-z]+)'/g).map(x => x.slice(1, -1));
  for (const n of names) assert.ok(new RegExp("on\\('" + n + "'").test(main), 'gestionnaire absent : ' + n);
});

test('0.37 Mises à jour : interface (barre de progression, fenêtre d\'annonce bureau seulement, choix de fréquence)', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /segmented\('app-every', \[\['day', '1 jour'\], \['week', '1 semaine'\], \['month', '1 mois'\]\]/);
  assert.match(app, /switchRow\('app-at-start', 'Rechercher aussi à chaque démarrage'/);
  assert.match(app, /'Rechercher les mises à jour toutes les…'/);
  assert.match(app, /function updMaybeOpen\(\)/);
  assert.match(app, /if \(!st \|\| UPD\.pop \|\| S\.console \|\| st\.mode !== 'exe' \|\| !st\.supported\) return;/);
  assert.match(app, /Installation en cours… Omni va se fermer, puis se rouvrir tout seul/);
  assert.match(app, /window\.api\.onAppUpdate\(st =>/);
  assert.match(read('src/renderer/styles.css'), /\.upd-bar\.indeterminate \.upd-fill/);
});
