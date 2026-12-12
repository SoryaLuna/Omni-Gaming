'use strict';
// Place nécessaire avant d'installer, suivi des téléchargements Steam, désinstallation.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { EventEmitter } = require('events');
const epic = require('../src/core/epic');
const steam = require('../src/core/steam');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const GO = 1024 ** 3;
const tick = (ms) => new Promise(r => setTimeout(r, ms || 5));
const T0 = '2026-01-01T00:00:00.000Z';
async function tmp() { return fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-spc-')); }

// ---------- Legendary : taille avant installation, désinstallation ----------

function sizeChild(output) {
  const c = new EventEmitter();
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  c.written = '';
  c.stdin = { write: (t) => { c.written += t; setImmediate(() => { c.stderr.emit('data', output); c.emit('close', 0); }); }, end: () => {} };
  c.kill = () => { c.killed = true; setImmediate(() => c.emit('close', null)); };
  return c;
}

test('Legendary : tailles lues, confirmation refusée, dossier de travail supprimé', async () => {
  const root = await tmp();
  const calls = [];
  const out = '[cli] INFO: Install size: 20591.50 MiB\n[cli] INFO: Download size: 12288.00 MiB (Compression savings: 40.3%)\n[cli] INFO: Reusable size: 0.00 MiB (chunks) / 0.00 MiB (unchanged / skipped)\n';
  let child;
  const lgd = epic.createLegendary({
    resolveTool: async () => ({ ok: true, path: '/x/legendary' }), configDir: path.join(root, 'cfg'), tmpDir: root,
    spawn: (f, a, o) => { calls.push([f, a, o]); child = sizeChild(out); return child; }
  });
  const r = await lgd.installSize('Salt');
  assert.deepStrictEqual(r, { installBytes: Math.round(20591.5 * 1048576), downloadBytes: 12288 * 1048576 });
  const args = calls[0][1];
  assert.deepStrictEqual(args.slice(0, 2), ['install', 'Salt']);
  assert.ok(!args.includes('-y') && !args.includes('--yes'), 'jamais de confirmation automatique');
  assert.ok(args.includes('--ignore-free-space') && args.includes('--skip-dlcs') && args.includes('--skip-sdl'));
  assert.strictEqual(child.written, 'n\n', 'la question « installer ? » reçoit « n »');
  const base = args[args.indexOf('--base-path') + 1];
  assert.ok(base.startsWith(root), 'dossier de travail temporaire');
  await assert.rejects(() => fsp.access(base), 'supprimé après usage');
  assert.deepStrictEqual(epic.parseSizeLines('rien'), null);
  await assert.rejects(() => lgd.installSize('--x'), /invalide/);
});

test('Legendary : aucune taille lue -> null ; trop long -> processus arrêté', async () => {
  const root = await tmp();
  const logs = [];
  let child;
  const lgd = epic.createLegendary({
    resolveTool: async () => ({ ok: true, path: '/x/l' }), configDir: path.join(root, 'cfg'), tmpDir: root, log: m => logs.push(m),
    spawn: () => { child = sizeChild('[cli] ERROR: No saved credentials\n'); return child; }
  });
  assert.strictEqual(await lgd.installSize('Salt'), null);
  assert.ok(logs.some(l => /aucune taille lue/.test(l)));
  const slow = epic.createLegendary({
    resolveTool: async () => ({ ok: true, path: '/x/l' }), configDir: path.join(root, 'cfg'), tmpDir: root, sizeTimeoutMs: 20,
    spawn: () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.stdin = { write() {}, end() {} }; c.kill = () => { c.killed = true; setImmediate(() => c.emit('close', null)); }; child = c; return c; }
  });
  assert.strictEqual(await slow.installSize('Salt'), null);
  assert.ok(child.killed);
});

test('Legendary : désinstallation sans lancer le programme de désinstallation du jeu', async () => {
  const root = await tmp();
  const seen = [];
  const mk = (code, stderr) => epic.createLegendary({
    resolveTool: async () => ({ ok: true, path: '/x/l' }), configDir: path.join(root, 'cfg'), log: () => {},
    exec: async (f, a) => { seen.push(a); return { code, stdout: '', stderr: stderr || '' }; }
  });
  assert.deepStrictEqual(await mk(0).uninstall('Salt'), { ok: true });
  assert.deepStrictEqual(seen[0], ['-y', 'uninstall', 'Salt', '--skip-uninstaller']);
  await assert.rejects(() => mk(1, 'ERROR: boom').uninstall('Salt'), e => /n'a pas pu désinstaller/.test(e.message) && /boom/.test(e.tail));
  await assert.rejects(() => mk(0).uninstall('--keep-files'), /invalide/);
});

// ---------- Service : place nécessaire ----------

function manifest(id, name, extra) {
  const lines = ['"AppState"', '{', ' "appid" "' + id + '"', ' "name" "' + name + '"', ' "installdir" "' + name + '"'];
  for (const [k, v] of Object.entries(extra || {})) lines.push(' "' + k + '" "' + v + '"');
  lines.push('}', '');
  return lines.join('\n');
}

async function makeService(extra) {
  const dir = await tmp();
  const steamDir = path.join(dir, 'Steam');
  await fsp.mkdir(path.join(steamDir, 'steamapps'), { recursive: true });
  let now = 1000000;
  const state = { opened: [], fetched: [], events: [], installSizeCalls: 0, loggedIn: true, tool: true, lgdInstalled: [], uninstalled: [], uninstallFail: false };
  const legendary = {
    status: async () => ({ loggedIn: state.loggedIn, account: 'J' }),
    listOwned: async () => [],
    installed: async () => state.lgdInstalled,
    installSize: async () => { state.installSizeCalls++; return { installBytes: 20 * GO, downloadBytes: 12 * GO }; },
    uninstall: async (app) => {
      if (state.uninstallFail) { const e = new Error('x'); e.tail = 'ERROR'; throw e; }
      state.uninstalled.push(app);
      state.lgdInstalled = state.lgdInstalled.filter(x => x.appName !== app);
      return { ok: true };
    }
  };
  const fetchImpl = async (url) => {
    state.fetched.push(url);
    const id = new URL(url).searchParams.get('appids');
    const bodies = {
      '1245620': { success: true, data: { pc_requirements: { minimum: '<ul><li><strong>Storage:</strong> 60 GB available space</li></ul>' } } },
      '400': { success: true, data: { pc_requirements: [] } },
      '620': { success: false }
    };
    if (id === '999') return { ok: false, status: 429, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ [id]: bodies[id] || { success: false } }) };
  };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    steamOpts: { platform: 'linux', home: path.join(dir, 'home') },
    fetchImpl, platform: 'linux', log: () => {},
    emit: (c, p) => state.events.push([c, p]),
    openExternal: async (u) => { state.opened.push(u); },
    clock: () => now,
    epic: { readInstalled: async () => ({ found: false, games: [], warnings: [] }), toolReady: async () => state.tool, legendary }
  }, extra));
  await svc.init();
  svc.settings.steamDir = steamDir;
  return { svc, state, dir, steamDir, advance: (ms) => { now += ms; } };
}

test('place nécessaire : Steam (fiche boutique), mise en cache, absent ou limité', async () => {
  const { svc, state } = await makeService();
  for (const [t, id] of [['ELDEN RING', '1245620'], ['Portal', '400'], ['Portal 2', '620'], ['Limité', '999']]) lib.upsert(svc.library, { title: t, launcher: 'Steam', externalId: id }, T0);
  const gid = (t) => svc.library.games.find(g => g.title === t).id;
  const r = await svc.requiredSpace(gid('ELDEN RING'), 0);
  assert.deepStrictEqual(r, { ok: true, bytes: 60 * GO, kind: 'editeur' });
  await svc.requiredSpace(gid('ELDEN RING'), 0);
  assert.strictEqual(state.fetched.length, 1, 'mis en cache');
  assert.ok(/l=english/.test(state.fetched[0]));
  assert.strictEqual((await svc.requiredSpace(gid('Portal'), 0)).ok, false, 'configuration requise vide');
  assert.strictEqual((await svc.requiredSpace(gid('Portal 2'), 0)).ok, false);
  assert.strictEqual((await svc.requiredSpace(gid('Limité'), 0)).ok, false);
  await svc.requiredSpace(gid('Limité'), 0);
  assert.strictEqual(state.fetched.filter(u => /appids=999/.test(u)).length, 2, 'une limitation de Steam n\'est pas mise en cache');
  assert.strictEqual((await svc.requiredSpace('inconnu', 0)).ok, false);
});

test('place nécessaire : Epic (Legendary), seulement si connecté', async () => {
  const { svc, state } = await makeService();
  lib.upsert(svc.library, { title: 'Celeste', launcher: 'Epic', externalId: 'Salt' }, T0);
  const id = svc.library.games[0].id;
  const r = await svc.requiredSpace(id, 0);
  assert.deepStrictEqual(r, { ok: true, bytes: 20 * GO, downloadBytes: 12 * GO, kind: 'legendary' });
  await svc.requiredSpace(id, 0);
  assert.strictEqual(state.installSizeCalls, 1, 'mis en cache');
  const b = await makeService();
  lib.upsert(b.svc.library, { title: 'Celeste', launcher: 'Epic', externalId: 'Salt' }, T0);
  b.state.loggedIn = false;
  assert.strictEqual((await b.svc.requiredSpace(b.svc.library.games[0].id, 0)).ok, false);
  assert.strictEqual(b.state.installSizeCalls, 0, 'rien n\'est lancé sans connexion');
});

// ---------- Service : téléchargements Steam ----------

test('téléchargements Steam : avancement lu dans les manifestes, débit, états, fin', async () => {
  const { svc, state, steamDir, advance } = await makeService();
  const acf = (id) => path.join(steamDir, 'steamapps', 'appmanifest_' + id + '.acf');
  lib.upsert(svc.library, { title: 'ELDEN RING', launcher: 'Steam', externalId: '1245620' }, T0);
  await fsp.writeFile(acf(220), manifest(220, 'Half-Life 2', { StateFlags: 4, BytesToDownload: 1000, BytesDownloaded: 1000 }));
  await fsp.writeFile(acf(400), manifest(400, 'Portal', { StateFlags: 6, BytesToDownload: 5 * GO, BytesDownloaded: 0 })); // mise à jour pas commencée
  await fsp.writeFile(acf(1245620), manifest(1245620, 'ELDEN RING', { StateFlags: 1026, BytesToDownload: 40 * GO, BytesDownloaded: 4 * GO }));
  await fsp.writeFile(acf(620), manifest(620, 'Portal 2', { StateFlags: 1538, BytesToDownload: 10 * GO, BytesDownloaded: 1 * GO })); // 1024 + 512 + 2 : en pause
  let r = await svc.pollSteamDownloads();
  assert.deepStrictEqual(r.items.map(i => i.name).sort(), ['ELDEN RING', 'Portal 2']);
  const elden = r.items.find(i => i.name === 'ELDEN RING');
  assert.strictEqual(elden.percent, 10);
  assert.strictEqual(elden.speed, 0);
  assert.strictEqual(elden.state, 'waiting', 'premier relevé : pas encore de mouvement observé');
  assert.ok(elden.gameId, 'relié au jeu de la bibliothèque');
  assert.strictEqual(r.items.find(i => i.name === 'Portal 2').state, 'paused');
  assert.ok(state.events.some(e => e[0] === 'steamdl'));
  // 10 secondes plus tard : +1 Go
  advance(10000);
  await fsp.writeFile(acf(1245620), manifest(1245620, 'ELDEN RING', { StateFlags: 1026, BytesToDownload: 40 * GO, BytesDownloaded: 5 * GO }));
  const before = state.events.length;
  r = await svc.pollSteamDownloads();
  const e2 = r.items.find(i => i.name === 'ELDEN RING');
  assert.strictEqual(e2.percent, 12.5);
  assert.strictEqual(e2.speed, Math.round(GO / 10));
  assert.strictEqual(e2.state, 'running');
  assert.strictEqual(e2.etaSeconds, Math.round(35 * GO / (GO / 10)));
  assert.strictEqual(r.items[0].name, 'ELDEN RING', 'les téléchargements actifs d\'abord');
  assert.ok(state.events.length > before);
  // rien ne change : pas de nouvel événement
  const n = state.events.length;
  await svc.pollSteamDownloads();
  assert.strictEqual(state.events.length, n);
  // le débit est gardé quelques secondes, puis l'état redevient « en attente »
  advance(5000);
  assert.strictEqual((await svc.pollSteamDownloads()).items.find(i => i.name === 'ELDEN RING').state, 'running');
  advance(30000);
  assert.strictEqual((await svc.pollSteamDownloads()).items.find(i => i.name === 'ELDEN RING').state, 'waiting');
  // terminé : le jeu quitte la liste
  await fsp.writeFile(acf(1245620), manifest(1245620, 'ELDEN RING', { StateFlags: 4, BytesToDownload: 40 * GO, BytesDownloaded: 40 * GO }));
  r = await svc.pollSteamDownloads();
  assert.deepStrictEqual(r.items.map(i => i.name), ['Portal 2']);
  assert.deepStrictEqual(svc.getState().steamDl.items.map(i => i.name), ['Portal 2']);
  // aucun dossier Steam : liste vide, pas d'erreur
  const none = await makeService();
  none.svc.settings.steamDir = path.join(none.dir, 'absent');
  assert.deepStrictEqual((await none.svc.pollSteamDownloads()).items, []);
});

test('surveillance : démarre, se relance et s\'arrête', async () => {
  const { svc, steamDir } = await makeService();
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_10.acf'), manifest(10, 'Jeu', { StateFlags: 1026, BytesToDownload: 100, BytesDownloaded: 10 }));
  // on compte les relevés en cours : un relevé déjà commencé au moment de l'arrêt se termine toujours (c'est voulu), et pouvait lire le dossier APRÈS la suppression du fichier
  let enCours = 0;
  const vrai = svc.pollSteamDownloads.bind(svc);
  svc.pollSteamDownloads = async () => { enCours++; try { return await vrai(); } finally { enCours--; } };
  svc.startDownloadWatch(10, 20);
  for (let i = 0; i < 400 && svc.steamDl.items.length !== 1; i++) await tick(20); // la machine peut être chargée : on attend, sans durée fixe
  assert.strictEqual(svc.steamDl.items.length, 1);
  svc.stopDownloadWatch();
  assert.strictEqual(svc.dlTimer, null);
  for (let i = 0; i < 400 && enCours > 0; i++) await tick(5); // le relevé éventuellement en cours se termine, puis plus aucun ne démarre
  assert.strictEqual(enCours, 0);
  await fsp.unlink(path.join(steamDir, 'steamapps', 'appmanifest_10.acf'));
  await tick(60);
  assert.strictEqual(svc.steamDl.items.length, 1, 'plus de relevé une fois arrêtée');
});

// ---------- Service : désinstaller ----------

test('désinstaller (Steam) : Steam s\'ouvre, puis la bibliothèque se met à jour toute seule', async () => {
  const { svc, state, steamDir, advance } = await makeService();
  lib.upsert(svc.library, { title: 'Portal', launcher: 'Steam', externalId: '400', installed: true, installPath: 'x' }, T0);
  const id = svc.library.games[0].id;
  const acf = path.join(steamDir, 'steamapps', 'appmanifest_400.acf');
  await fsp.writeFile(acf, manifest(400, 'Portal', { StateFlags: 4, BytesToDownload: 1, BytesDownloaded: 1 }));
  const r = await svc.uninstall(id, 0);
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual(state.opened, ['steam://uninstall/400']);
  assert.strictEqual(svc.library.games[0].sources[0].installed, true, 'pas encore : Steam n\'a rien fait');
  await svc.pollSteamDownloads();
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
  await fsp.unlink(acf); // Steam a désinstallé
  await svc.pollSteamDownloads();
  assert.strictEqual(svc.library.games[0].sources[0].installed, false);
  assert.ok(state.events.some(e => e[0] === 'library'));
  assert.strictEqual(svc.pendingUninstalls.size, 0);
  // annulée dans Steam : on arrête de surveiller après 10 minutes sans changer l'état
  lib.upsert(svc.library, { title: 'Portal 2', launcher: 'Steam', externalId: '620', installed: true }, T0);
  await fsp.writeFile(path.join(steamDir, 'steamapps', 'appmanifest_620.acf'), manifest(620, 'Portal 2', { StateFlags: 4 }));
  await svc.uninstall(svc.library.games.find(g => g.title === 'Portal 2').id, 0);
  advance(11 * 60 * 1000);
  await svc.pollSteamDownloads();
  assert.strictEqual(svc.pendingUninstalls.size, 0);
  assert.strictEqual(svc.library.games.find(g => g.title === 'Portal 2').sources[0].installed, true);
  assert.strictEqual((await svc.uninstall(id, 0)).ok, false, 'déjà désinstallé');
});

test('désinstaller (Epic, installé par Omni Gaming) : fichiers supprimés par Legendary', async () => {
  const { svc, state } = await makeService();
  state.lgdInstalled = [{ appName: 'Salt', title: 'Celeste', installPath: '/jeux/Celeste', installSize: 1, executable: 'c.exe' }];
  lib.upsert(svc.library, { title: 'Celeste', launcher: 'Epic', externalId: 'Salt', installed: true, installPath: '/jeux/Celeste', legendaryApp: 'Salt' }, T0);
  const id = svc.library.games[0].id;
  state.uninstallFail = true;
  const bad = await svc.uninstall(id, 0);
  assert.strictEqual(bad.ok, false);
  assert.ok(/a échoué/.test(bad.message));
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
  state.uninstallFail = false;
  const ok = await svc.uninstall(id, 0);
  assert.ok(ok.ok, ok.message);
  assert.deepStrictEqual(state.uninstalled, ['Salt']);
  const s = svc.library.games[0].sources[0];
  assert.deepStrictEqual([s.installed, s.installPath, s.legendaryApp], [false, '', '']);
});

test('désinstaller (Epic installé par le launcher, ou autre launcher) : explication, rien de supprimé', async () => {
  const { svc, state } = await makeService();
  lib.upsert(svc.library, { title: 'Fortnite', launcher: 'Epic', externalId: 'Fortnite', installed: true, installPath: 'C:\\Fn' }, T0);
  lib.upsert(svc.library, { title: 'Mon jeu', launcher: 'Manuel', externalId: 'm1', installed: true }, T0);
  const r = await svc.uninstall(svc.library.games.find(g => g.title === 'Fortnite').id, 0);
  assert.strictEqual(r.ok, false);
  assert.ok(/launcher Epic/.test(r.message));
  const m = await svc.uninstall(svc.library.games.find(g => g.title === 'Mon jeu').id, 0);
  assert.strictEqual(m.ok, false);
  assert.deepStrictEqual(state.uninstalled, []);
  assert.deepStrictEqual(state.opened, []);
  assert.strictEqual((await svc.uninstall('inconnu', 0)).ok, false);
});
