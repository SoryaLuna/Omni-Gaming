'use strict';
// 1.0.1 (test) : installation intégrée Epic / GOG / Amazon (Windows). Aucun réseau, aucun vrai programme : tout est simulé.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const dlrun = require('../src/core/dlrun');
const gog = require('../src/core/gog');
const amazon = require('../src/core/amazon');
const epic = require('../src/core/epic');
const lib = require('../src/core/library');
const disksCore = require('../src/core/disks');
const { Installer, describeFailure } = require('../src/core/installer');
const inst = require('../src/core/service-install');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const GO = 1024 ** 3;
const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-i101-'));
const tick = (ms) => new Promise(r => setTimeout(r, ms || 5));

// Faux programme : on envoie des lignes, puis on le termine.
function fakeChild() {
  const c = new EventEmitter();
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  c.pid = 4242;
  c.kill = () => { c.killed = true; setImmediate(() => c.emit('close', null)); };
  c.unref = () => {};
  return c;
}

// ---------- lecture de l'avancement ----------

test('gogdl : l\'avancement est recalculé depuis les octets (le format du premier nombre n\'a pas d\'importance)', () => {
  const a = dlrun.parseGogProgress('= Progress: 12.50 125/1000, Running for 00:00:10, ETA: 00:01:20');
  assert.deepEqual([a.percent, a.etaSeconds, a.bytesDone, a.bytesTotal], [12.5, 80, 125, 1000]);
  const b = dlrun.parseGogProgress('= Progress: 0.50 % 500/1000, Running for 00:00:10, ETA: 01:00:00');
  assert.deepEqual([b.percent, b.etaSeconds], [50, 3600]);
  assert.equal(dlrun.parseGogProgress(' + Download\t- 2.00 MiB/s (raw) / 4.00 MiB/s (decompressed)').speed, 2 * 1048576);
  assert.equal(dlrun.parseGogProgress('= Downloaded: 1.00 MiB'), null);
  assert.equal(dlrun.parseGogProgress('= Progress: 100.00 1000/1000, ETA: 00:00:00').percent, 100);
});

test('Nile : lecture tolérante (pourcentage, débit, temps restant), sinon rien', () => {
  assert.deepEqual(dlrun.parseNileProgress('Downloading 42.5% done at 3.2 MiB/s ETA 00:02:10'), { percent: 42.5, speed: Math.round(3.2 * 1048576), etaSeconds: 130 });
  assert.equal(dlrun.parseNileProgress('Verifying files'), null);
  assert.equal(dlrun.parseNileProgress('150%'), null);
});

test('runDownload : lignes lues, dernières lignes gardées, annulation = arrêt du programme et de ses enfants', async () => {
  let child;
  const seen = [];
  const logs = [];
  const run = dlrun.runDownload({ file: 'x', args: ['a'], spawn: () => (child = fakeChild()), parseLine: dlrun.parseGogProgress, onProgress: p => seen.push(p), log: m => logs.push(m), label: 'gogdl download', platform: 'linux' });
  child.stderr.emit('data', '= Progress: 10.00 10/100, Running for 00:00:01, ETA: 00:00:09\r= Progress: 20.00 20/');
  child.stderr.emit('data', '100, Running for 00:00:02, ETA: 00:00:08\n');
  child.emit('close', 1);
  const r = await run.done;
  assert.deepEqual(seen.map(p => p.percent), [10, 20], 'une ligne coupée en deux est recollée');
  assert.equal(r.code, 1);
  assert.ok(r.tail.includes('ETA: 00:00:08'));
  assert.ok(logs.some(l => /gogdl download : code 1/.test(l)));
  // annulation
  const run2 = dlrun.runDownload({ file: 'x', spawn: () => (child = fakeChild()), platform: 'linux' });
  run2.cancel();
  const r2 = await run2.done;
  assert.equal(r2.canceled, true);
  assert.equal(child.killed, true);
  // programme introuvable
  const run3 = dlrun.runDownload({ file: 'x', spawn: () => { const c = fakeChild(); setImmediate(() => c.emit('error', new Error('ENOENT'))); return c; } });
  assert.equal((await run3.done).code, -1);
});

test('killTree : sous Windows, taskkill /T /F est demandé ; ailleurs, seulement kill()', () => {
  const calls = [];
  const c = fakeChild();
  dlrun.killTree(c, 'win32', (f, a) => calls.push([f, a]));
  assert.equal(c.killed, true);
  assert.deepEqual(calls, [['taskkill', ['/pid', '4242', '/T', '/F']]]);
  const c2 = fakeChild();
  dlrun.killTree(c2, 'linux', (f, a) => calls.push([f, a]));
  assert.equal(calls.length, 1);
  assert.doesNotThrow(() => dlrun.killTree(null, 'win32'));
});

// ---------- GOG ----------

test('GOG : « info » lu avec tolérance, langue choisie, nom de dossier jamais un chemin', () => {
  const j = { size: { '*': { download_size: 1000, disk_size: 2000 }, 'fr-FR': { download_size: 1500, disk_size: 2500 } }, folder_name: 'The Witcher', languages: ['en-US', 'fr-FR', 'de-DE', 'pas une langue!'] };
  assert.deepEqual(gog.parseInfo(j, 'fr-FR'), { installBytes: 2500, downloadBytes: 1500, languages: ['en-US', 'fr-FR', 'de-DE'], folderName: 'The Witcher' });
  assert.equal(gog.parseInfo(j, 'ja-JP').installBytes, 2000, 'langue absente : taille générale');
  assert.deepEqual(gog.parseInfo(null, ''), { installBytes: 0, downloadBytes: 0, languages: [], folderName: '' });
  for (const bad of ['..', '.', 'a\\b', 'a/b', '..\\x']) assert.equal(gog.parseInfo({ folder_name: bad }, '').folderName, '', bad);
  assert.equal(gog.pickLang(['en-US', 'fr-FR'], 'fr'), 'fr-FR');
  assert.equal(gog.pickLang(['en-US', 'de-DE'], 'fr'), 'en-US');
  assert.equal(gog.pickLang(['de-DE'], 'fr'), 'de-DE');
  assert.equal(gog.pickLang([], 'fr'), '');
});

test('GOG : goggame-<id>.info → fichier à lancer, toujours dans le dossier du jeu', () => {
  const dir = 'D:\\Omni Games\\GOG\\Jeu';
  const info = JSON.stringify({ playTasks: [
    { category: 'document', name: 'Manuel', path: 'manual.pdf', type: 'FileTask' },
    { category: 'game', isPrimary: true, name: 'Play', path: 'bin/jeu.exe', arguments: '-windowed', workingDir: 'bin', type: 'FileTask' },
    { category: 'game', name: 'Autre', path: 'other.exe', type: 'FileTask' }] });
  assert.deepEqual(gog.parseGameInfo(info, dir), { exe: 'D:\\Omni Games\\GOG\\Jeu\\bin\\jeu.exe', args: '-windowed', workDir: 'D:\\Omni Games\\GOG\\Jeu\\bin' });
  assert.equal(gog.parseGameInfo(JSON.stringify({ playTasks: [{ isPrimary: true, path: '..\\..\\evil.exe', type: 'FileTask' }] }), dir), null, 'sortie du dossier refusée');
  assert.equal(gog.parseGameInfo(JSON.stringify({ playTasks: [{ isPrimary: true, path: 'C:\\Windows\\system32\\cmd.exe', type: 'FileTask' }] }), dir), null, 'chemin absolu ailleurs refusé');
  assert.equal(gog.parseGameInfo(JSON.stringify({ playTasks: [{ isPrimary: true, path: 'x.exe', type: 'URLTask' }] }), dir), null);
  assert.equal(gog.parseGameInfo('pas du json', dir), null);
});

test('GOG : dossier du jeu retrouvé après le téléchargement', async () => {
  const base = await tmp();
  await fsp.mkdir(path.join(base, 'Un Jeu'), { recursive: true });
  await fsp.writeFile(path.join(base, 'Un Jeu', 'goggame-123.info'), '{}');
  assert.equal(await gog.findInstallDir(base, '123', 'Un Jeu'), path.join(base, 'Un Jeu'));
  assert.equal(await gog.findInstallDir(base, '123', ''), path.join(base, 'Un Jeu'), 'sans nom de dossier : on cherche le fichier goggame');
  assert.equal(await gog.findInstallDir(base, '999', ''), '');
  assert.equal(await gog.findInstallDir(path.join(base, 'absent'), '123', ''), '');
});

test('gogdl : installation = « download » dans le dossier choisi, jamais de mot de passe ni de code dans la commande', async () => {
  const calls = [];
  const g = gog.createGogdl({
    resolveTool: async () => ({ ok: true, path: 'C:\\tools\\gogdl.exe' }), authFile: path.join(await tmp(), 'gog', 'auth.json'), log: () => {},
    spawn: (f, a, o) => { calls.push([f, a, o]); return fakeChild(); }, platform: 'linux'
  });
  const base = 'D:\\Omni Games\\GOG';
  const run = await g.startInstall('1207658930', base, 'fr', () => {}, { lang: 'fr-FR' });
  const [file, args, opts] = calls[0];
  assert.equal(file, 'C:\\tools\\gogdl.exe');
  assert.deepEqual(args.slice(2), ['download', '1207658930', '--platform', 'windows', '--path', base, '--skip-dlcs', '--lang', 'fr-FR']);
  assert.equal(args[0], '--auth-config-path');
  assert.equal(opts.env.PYTHONUNBUFFERED, '1');
  assert.ok(!args.some(x => /password|token|code/i.test(x)));
  run.cancel();
  const g2 = await g.startInstall('1207658930', base, 'fr', () => {}, {});
  assert.ok(!calls[1][1].includes('--lang'), 'sans langue connue, gogdl prend sa langue par défaut');
  g2.cancel();
  for (const bad of ['abc', '12;34', '--x', '', '1 2']) await assert.rejects(() => g.startInstall(bad, base, 'fr', () => {}), /invalide/, bad);
  for (const bad of ['', '-rf', 'relatif\\dossier', '..']) await assert.rejects(() => g.startInstall('123', bad, 'fr', () => {}), /invalide/, bad);
  await assert.rejects(() => gog.createGogdl({ resolveTool: async () => ({ ok: false }), authFile: path.join(os.tmpdir(), 'x', 'a.json') }).startInstall('123', base, 'fr'), e => e.code === 'notool');
});

test('gogdl : « info » donne la taille sans rien télécharger', async () => {
  const seen = [];
  const g = gog.createGogdl({
    resolveTool: async () => ({ ok: true, path: '/x/gogdl' }), authFile: path.join(await tmp(), 'a.json'), log: () => {},
    exec: async (f, a) => { seen.push(a); return { code: 0, stdout: 'avertissement\n' + JSON.stringify({ size: { '*': { download_size: 5 * GO, disk_size: 9 * GO } }, folder_name: 'Jeu', languages: ['en-US', 'fr-FR'] }) + '\n', stderr: '' }; }
  });
  const r = await g.info('123', 'fr');
  assert.deepEqual([r.installBytes, r.downloadBytes, r.lang, r.folderName], [9 * GO, 5 * GO, 'fr-FR', 'Jeu']);
  assert.deepEqual(seen[0].slice(2), ['info', '123', '--platform', 'windows', '--skip-dlcs']);
  await assert.rejects(() => g.info('abc', 'fr'), /invalide/);
  const bad = gog.createGogdl({ resolveTool: async () => ({ ok: true, path: '/x' }), authFile: path.join(os.tmpdir(), 'x', 'a.json'), log: () => {}, exec: async () => ({ code: 1, stdout: '', stderr: 'boom' }) });
  assert.equal(await bad.info('123', 'fr'), null);
});

// ---------- Amazon ----------

test('Nile : installation dans le dossier exact, lancement, désinstallation ; entrées refusées', async () => {
  const calls = [];
  const dir = await tmp();
  const n = amazon.createNile({
    resolveTool: async () => ({ ok: true, path: 'C:\\tools\\nile.exe' }), configDir: dir, log: () => {}, launchWindowMs: 20,
    spawn: (f, a, o) => { calls.push([f, a, o]); return fakeChild(); },
    exec: async (f, a) => { calls.push([f, a]); return { code: 0, stdout: '', stderr: '' }; }, platform: 'linux'
  });
  const run = await n.startInstall('amzn1.adg.product.ABC', 'D:\\Omni Games\\Amazon\\Un Jeu', () => {});
  assert.deepEqual(calls[0][1], ['install', 'amzn1.adg.product.ABC', '--path', 'D:\\Omni Games\\Amazon\\Un Jeu']);
  assert.equal(calls[0][2].env.NILE_CONFIG_PATH, dir);
  assert.equal(calls[0][2].env.PYTHONUNBUFFERED, '1');
  run.cancel();
  const l = await n.launch('amzn1.adg.product.ABC');
  assert.deepEqual(l, { ok: true });
  assert.deepEqual(calls[1][1], ['launch', 'amzn1.adg.product.ABC']);
  assert.deepEqual(await n.uninstall('amzn1.adg.product.ABC'), { ok: true });
  assert.deepEqual(calls[2][1], ['uninstall', 'amzn1.adg.product.ABC']);
  for (const bad of ['', '-x', 'a b', 'a;b']) {
    await assert.rejects(() => n.startInstall(bad, 'D:\\x\\y', () => {}), /invalide/, bad);
    assert.equal((await n.launch(bad)).ok, false);
  }
  for (const bad of ['', '--path', 'relatif']) await assert.rejects(() => n.startInstall('abc', bad, () => {}), /invalide/, bad);
  // lancement qui échoue tout de suite
  const failing = amazon.createNile({ resolveTool: async () => ({ ok: true, path: '/x' }), configDir: dir, log: () => {}, launchWindowMs: 2000,
    spawn: () => { const c = fakeChild(); setImmediate(() => { c.stderr.emit('data', 'ERROR: not logged in\n'); c.emit('close', 1); }); return c; } });
  const f = await failing.launch('abc');
  assert.equal(f.ok, false);
  assert.match(f.message, /connexion à Amazon a expiré/);
});

// ---------- File d'installation ----------

function manualRunner() {
  const jobs = [];
  const runner = async (job, onProgress) => {
    let finish;
    const run = { job, onProgress, done: new Promise(r => { finish = r; }), finish, cancelled: false, cancel() { run.cancelled = true; finish({ code: null, canceled: true, tail: '' }); } };
    jobs.push(run);
    return run;
  };
  return { jobs, runner };
}

test('file : un téléchargement à la fois, avancement, fin, doublon refusé', async () => {
  const { jobs, runner } = manualRunner();
  const events = [];
  const finished = [];
  const q = new Installer({ runners: { GOG: runner }, emit: (c, p) => events.push(p), throttleMs: 0, probeMs: 0, onFinish: async (job) => { finished.push(job.appId); return { message: 'ok ' + job.appId }; } });
  const a = q.enqueue({ launcher: 'GOG', appId: '1', title: 'Un', gameId: 'g1', base: 'D:\\x' });
  const b = q.enqueue({ launcher: 'GOG', appId: '2', title: 'Deux', gameId: 'g2', base: 'D:\\x' });
  assert.equal(q.enqueue({ launcher: 'GOG', appId: '1', title: 'Un', gameId: 'g1', base: 'D:\\x' }), a, 'même jeu : la tâche en cours est renvoyée');
  await tick();
  assert.deepEqual([a.state, b.state], ['running', 'waiting']);
  assert.equal(jobs.length, 1);
  jobs[0].onProgress({ percent: 40, speed: 1000, etaSeconds: 30 });
  assert.deepEqual([a.percent, a.speed, a.etaSeconds], [40, 1000, 30]);
  jobs[0].finish({ code: 0, canceled: false, tail: '' });
  await tick(20);
  assert.equal(a.state, 'done');
  assert.equal(a.percent, 100);
  assert.deepEqual(finished, ['1']);
  assert.equal(b.state, 'running', 'le suivant démarre');
  assert.equal(q.snapshot().items.find(x => x.id === a.id).message, 'ok 1');
  jobs[1].finish({ code: 1, canceled: false, tail: 'ERROR: No space left on device' });
  await q.idle();
  assert.equal(b.state, 'error');
  assert.match(b.message, /Pas assez de place/);
  assert.ok(events.length > 3, 'des mises à jour sont envoyées à l\'interface');
});

test('file : annulation (en attente et en cours), arrêt de tout à la fermeture', async () => {
  const { jobs, runner } = manualRunner();
  const q = new Installer({ runners: { Epic: runner }, emit: () => {}, throttleMs: 0, probeMs: 0 });
  const a = q.enqueue({ launcher: 'Epic', appId: 'A', title: 'A', gameId: 'g', base: 'D:\\x' });
  const b = q.enqueue({ launcher: 'Epic', appId: 'B', title: 'B', gameId: 'g', base: 'D:\\x' });
  const c = q.enqueue({ launcher: 'Epic', appId: 'C', title: 'C', gameId: 'g', base: 'D:\\x' });
  await tick();
  assert.equal(q.cancel(b.id), true);
  assert.equal(b.state, 'canceled');
  assert.equal(q.cancel(a.id), true);
  await tick(20);
  assert.equal(a.state, 'canceled');
  assert.ok(jobs[0].cancelled);
  assert.match(a.message, /fichiers déjà reçus sont gardés/);
  await tick(20);
  assert.equal(c.state, 'running', 'après une annulation, le suivant démarre (B annulé est sauté)');
  q.cancelAll();
  await q.idle();
  assert.equal(c.state, 'canceled');
  assert.equal(q.cancel('inconnu'), false);
});

test('file : sans pourcentage, la taille du dossier sert d\'avancement ; programme introuvable = erreur claire', async () => {
  const { jobs, runner } = manualRunner();
  let bytes = 0;
  const q = new Installer({ runners: { Amazon: runner }, emit: () => {}, throttleMs: 0, probeMs: 10, probe: async () => bytes });
  const j = q.enqueue({ launcher: 'Amazon', appId: 'X', title: 'X', gameId: 'g', base: 'D:\\x', bytesTotal: 1000 });
  await tick();
  bytes = 250;
  await tick(40);
  assert.equal(j.bytesDone, 250);
  assert.equal(j.percent, 25);
  jobs[0].onProgress({ percent: 80 });
  bytes = 999;
  await tick(40);
  assert.equal(j.percent, 80, 'un vrai pourcentage prime sur la taille du dossier');
  jobs[0].finish({ code: 0, canceled: false, tail: '' });
  await q.idle();
  const bad = new Installer({ runners: {}, emit: () => {} });
  const k = bad.enqueue({ launcher: 'GOG', appId: '1', title: 'A', gameId: 'g', base: 'x' });
  await bad.idle();
  assert.equal(k.state, 'error');
});

test('messages d\'échec : connexion, réseau, place, sinon message général (le détail va au journal)', () => {
  assert.match(describeFailure('GOG', 'ERROR: invalid_grant'), /connexion à GOG a expiré/);
  assert.match(describeFailure('Epic', 'requests.exceptions.ConnectionError: Max retries'), /connexion à Internet/);
  assert.match(describeFailure('Epic', 'OSError: [Errno 28] No space left on device'), /Pas assez de place/);
  assert.match(describeFailure('Epic', 'Traceback…'), /détails dans journal\.txt/);
  assert.doesNotMatch(describeFailure('Epic', 'téléchargé 403 fichiers'), /expiré/, 'un nombre dans la sortie n\'est pas une erreur de connexion');
});

// ---------- Service ----------

function fakeFs() {
  const files = new Map();
  const dirs = new Set();
  const norm = p => String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return {
    files, dirs, removed: [], made: [],
    async mkdir(p) { dirs.add(norm(p)); this.made.push(p); },
    async access(p) { if (!files.has(norm(p)) && !dirs.has(norm(p))) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } },
    async stat(p) { if (!dirs.has(norm(p))) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } return { isDirectory: () => true }; },
    async readdir(p) { const b = norm(p) + '/'; const out = new Set(); for (const k of [...dirs, ...files.keys()]) if (k.startsWith(b)) out.add(k.slice(b.length).split('/')[0]); return [...out]; },
    async readFile(p) { const k = norm(p); if (!files.has(k)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } return files.get(k); },
    async rm(p) { this.removed.push(p); dirs.delete(norm(p)); }
  };
}

async function makeService(extra) {
  const dir = await tmp();
  const ffs = fakeFs();
  const state = { loggedIn: true, tool: true, started: [], legInstalled: [], nileInstalled: [], launched: [], nileUnlaunched: [], uninstalled: [], logs: [], events: [] };
  const mkRun = (rec) => {
    let finish;
    const run = Object.assign(rec, { done: new Promise(r => { finish = r; }), finish, cancel() { run.canceled = true; finish({ code: null, canceled: true, tail: '' }); } });
    state.started.push(run);
    return run;
  };
  const epicApi = {
    status: async () => ({ loggedIn: true, account: 'J' }), listOwned: async () => [], installed: async () => state.legInstalled,
    installSize: async () => ({ installBytes: 20 * GO, downloadBytes: 12 * GO }),
    startInstall: async (appName, base, onProgress) => mkRun({ kind: 'epic', appName, base, onProgress }),
    launch: async (a) => { state.launched.push(['epic', a]); return { ok: true }; }
  };
  const gogApi = {
    status: async () => ({ loggedIn: true }), credentials: async () => ({ accessToken: 't', userId: '1' }),
    info: async () => ({ installBytes: 10 * GO, downloadBytes: 6 * GO, languages: ['en-US', 'fr-FR'], lang: 'fr-FR', folderName: 'Mon Jeu GOG' }),
    startInstall: async (id, base, appLang, onProgress, extraOpts) => mkRun({ kind: 'gog', id, base, appLang, onProgress, extraOpts })
  };
  const nileApi = {
    status: async () => ({ loggedIn: true, account: 'A' }), listOwned: async () => [], installed: async () => state.nileInstalled,
    startInstall: async (id, p, onProgress) => mkRun({ kind: 'amazon', id, path: p, onProgress }),
    launch: async (id) => { state.launched.push(['nile', id]); return { ok: true }; },
    uninstall: async (id) => { state.uninstalled.push(['nile', id]); state.nileInstalled = state.nileInstalled.filter(x => x.id !== id); return { ok: true }; }
  };
  const fakeDisks = [disksCore.makeDisk('C:', 'C:\\', 'Windows', 500 * GO, 5 * GO), disksCore.makeDisk('D:', 'D:\\', 'Jeux', 931 * GO, 400 * GO), disksCore.makeDisk('E:', 'E:\\', 'USB', 64 * GO, 60 * GO, 'removable')];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => state.logs.push(m), emit: (c, p) => state.events.push([c, p]),
    epic: { readInstalled: async () => ({ found: false, games: [], warnings: [] }), toolReady: async () => state.tool, legendary: epicApi },
    gog: { toolReady: async () => state.tool, gogdl: gogApi, installTool: async () => ({ ok: true }) },
    amazon: { toolReady: async () => state.tool, nile: nileApi },
    disks: { list: async () => fakeDisks }, installFs: ffs, installProbeMs: 0,
    fileExists: async p => { try { await ffs.access(p); return true; } catch (e) { return false; } },
    spawnDetached: async () => {}
  }, extra));
  await svc.init();
  state.dir = dir;
  return { svc, state, ffs, epicApi, gogApi, nileApi };
}

const T0 = '2026-01-01T00:00:00.000Z';
function addGame(svc, launcher, externalId, title) {
  lib.upsert(svc.library, { title, launcher, externalId, installUri: launcher === 'GOG' ? 'goggalaxy://openGameView/' + externalId : 'x:' }, T0);
  return svc.library.games.find(g => g.title === title);
}

test('installInfo : seulement Windows, seulement Epic / GOG / Amazon connectés et non installés', async () => {
  const { svc, state } = await makeService();
  const gG = addGame(svc, 'GOG', '123', 'Jeu GOG');
  const gS = addGame(svc, 'Steam', '620', 'Portal 2');
  assert.deepEqual(await svc.installInfo(gG.id, 0), { native: true });
  assert.equal((await svc.installInfo(gS.id, 0)).native, false, 'Steam : le client Steam installe');
  assert.equal((await svc.installInfo('inconnu', 0)).native, false);
  state.tool = false;
  const t = await svc.installInfo(gG.id, 0);
  assert.equal(t.native, false);
  assert.match(t.message, /connecte-toi d'abord à GOG/);
  state.tool = true;
  gG.sources[0].installed = true;
  assert.equal((await svc.installInfo(gG.id, 0)).native, false, 'déjà installé');
  const lin = await makeService({ platform: 'linux' });
  const gL = addGame(lin.svc, 'GOG', '123', 'Jeu GOG');
  assert.deepEqual(await lin.svc.installInfo(gL.id, 0), { native: false, reason: 'platform' });
});

test('installGame GOG : le dossier vient du disque cliqué, pas de l\'interface ; la fin met la bibliothèque à jour (exe lu dans goggame-*.info)', async () => {
  const { svc, state, ffs } = await makeService();
  const g = addGame(svc, 'GOG', '123', 'Jeu GOG');
  assert.equal((await svc.installGame(g.id, 0, 'Z:')).ok, false, 'disque inconnu');
  assert.equal((await svc.installGame(g.id, 0, 'E:')).ok, false, 'disque amovible refusé');
  assert.equal((await svc.installGame(g.id, 0, 'D:\\evil')).ok, false, 'un chemin n\'est pas un identifiant de disque');
  const small = await svc.installGame(g.id, 0, 'C:');
  assert.equal(small.ok, false);
  assert.match(small.message, /Pas assez de place sur C:/, 'taille connue (gogdl info) > place libre');
  const r = await svc.installGame(g.id, 0, 'D:');
  assert.equal(r.ok, true, JSON.stringify(r));
  await tick();
  const run = state.started[0];
  assert.equal(run.base, 'D:\\Omni Games\\GOG');
  assert.deepEqual(ffs.made, ['D:\\Omni Games\\GOG']);
  assert.equal(run.extraOpts.lang, 'fr-FR');
  assert.equal((await svc.installGame(g.id, 0, 'D:')).ok, false, 'déjà en cours');
  // le jeu est téléchargé : le fichier goggame-123.info est dans le dossier
  ffs.dirs.add('d:/omni games/gog/mon jeu gog');
  ffs.files.set('d:/omni games/gog/mon jeu gog/goggame-123.info', JSON.stringify({ playTasks: [{ isPrimary: true, category: 'game', path: 'jeu.exe', arguments: '-fs', type: 'FileTask' }] }));
  run.finish({ code: 0, canceled: false, tail: '' });
  await svc.installer.idle();
  const s = svc.library.games[0].sources[0];
  assert.equal(s.installed, true);
  assert.equal(s.omniInstalled, 'gogdl');
  assert.ok(/Mon Jeu GOG$/i.test(s.installPath.replace(/[\\/]+$/, '')), s.installPath);
  assert.ok(/jeu\.exe$/.test(s.exe), s.exe);
  assert.equal(s.args, '-fs');
  assert.ok(state.events.some(([c, p]) => c === 'library' && p.reason === 'install'));
  // il se lance par son .exe
  assert.equal(lib.launchCommand(s, 'play').type, 'exe');
});

test('installGame GOG : jeu téléchargé mais fichier à lancer introuvable = installé + avertissement clair', async () => {
  const { svc, state, ffs } = await makeService();
  const g = addGame(svc, 'GOG', '123', 'Jeu GOG');
  await svc.installGame(g.id, 0, 'D:');
  await tick();
  ffs.dirs.add('d:/omni games/gog/mon jeu gog');
  state.started[0].finish({ code: 0, canceled: false, tail: '' });
  await svc.installer.idle();
  const s = svc.library.games[0].sources[0];
  assert.equal(s.installed, true);
  assert.equal(s.exe, '');
  assert.match(svc.installsList().items[0].message, /indique-le dans la fiche/);
});

test('installGame Amazon : dossier exact au nom du jeu (caractères interdits retirés), lancement par Nile, désinstallation par Nile', async () => {
  const { svc, state } = await makeService();
  const g = addGame(svc, 'Amazon', 'amzn1.adg.product.ABC', 'Mon: Jeu? <Amazon>');
  const r = await svc.installGame(g.id, 0, 'D:');
  assert.equal(r.ok, true, JSON.stringify(r));
  await tick();
  const run = state.started[0];
  assert.equal(run.path, 'D:\\Omni Games\\Amazon\\Mon Jeu Amazon');
  state.nileInstalled = [{ id: 'amzn1.adg.product.ABC', installPath: 'D:\\Omni Games\\Amazon\\Mon Jeu Amazon' }];
  run.finish({ code: 0, canceled: false, tail: '' });
  await svc.installer.idle();
  const s = svc.library.games[0].sources[0];
  assert.deepEqual([s.installed, s.omniInstalled, s.nileApp], [true, 'nile', 'amzn1.adg.product.ABC']);
  s.launchUri = 'amazon-games://play/amzn1.adg.product.ABC';
  assert.deepEqual(lib.launchCommand(s, 'play'), { type: 'nile', app: 'amzn1.adg.product.ABC' }, 'Nile prime sur le lien de l\'application Amazon Games');
  assert.equal((await svc.launch(g.id, 0, 'play')).ok, true);
  assert.deepEqual(state.launched, [['nile', 'amzn1.adg.product.ABC']]);
  assert.equal(lib.updateCommand(s), null);
  const u = await svc.uninstall(g.id, 0);
  assert.equal(u.ok, true, JSON.stringify(u));
  assert.deepEqual([s.installed, s.installPath, s.nileApp, s.omniInstalled], [false, '', undefined, undefined]);
});

test('installGame Epic : Legendary installe dans <disque>\\Omni Games\\Epic ; le jeu est repris de sa liste à la fin', async () => {
  const { svc, state } = await makeService();
  const g = addGame(svc, 'Epic', 'Salt', 'Sel');
  const r = await svc.installGame(g.id, 0, 'D:');
  assert.equal(r.ok, true, JSON.stringify(r));
  await tick();
  const run = state.started[0];
  assert.deepEqual([run.kind, run.appName, run.base], ['epic', 'Salt', 'D:\\Omni Games\\Epic']);
  run.onProgress({ percent: 12.5, speed: 2 * 1048576 });
  assert.equal(svc.installsList().items[0].percent, 12.5);
  state.legInstalled = [{ appName: 'Salt', title: 'Sel', installPath: 'D:\\Omni Games\\Epic\\Sel', installSize: 20 * GO, executable: 'sel.exe' }];
  run.finish({ code: 0, canceled: false, tail: '' });
  await svc.installer.idle();
  const s = svc.library.games[0].sources[0];
  assert.deepEqual([s.installed, s.legendaryApp, s.omniInstalled, s.sizeOnDisk], [true, 'Salt', 'legendary', 20 * GO]);
  assert.deepEqual(lib.launchCommand(s, 'play'), { type: 'legendary', app: 'Salt' });
});

test('installGame : place connue trop petite = refus avant de créer quoi que ce soit ; échec = jeu pas installé', async () => {
  const { svc, state, ffs } = await makeService();
  const g = addGame(svc, 'Epic', 'Salt', 'Sel');   // 20 Go nécessaires, C: n'en a que 5 libres
  const r = await svc.installGame(g.id, 0, 'C:');
  assert.equal(r.ok, false);
  assert.match(r.message, /il faut 20 Go et il en reste 5/);
  assert.deepEqual(ffs.made, []);
  await svc.installGame(g.id, 0, 'D:');
  await tick();
  state.started[0].finish({ code: 1, canceled: false, tail: 'ERROR: boom' });
  await svc.installer.idle();
  assert.equal(svc.library.games[0].sources[0].installed, false);
  assert.equal(svc.installsList().items[0].state, 'error');
  svc.stopInstalls();
});

test('synchronisation : un jeu installé par Omni Gaming reste installé tant que son dossier existe, sinon il redevient « à installer »', async () => {
  const { svc, ffs } = await makeService();
  const g = addGame(svc, 'GOG', '123', 'Jeu GOG');
  Object.assign(g.sources[0], { installed: true, installPath: 'D:\\Omni Games\\GOG\\Mon Jeu GOG', exe: 'D:\\Omni Games\\GOG\\Mon Jeu GOG\\jeu.exe', omniInstalled: 'gogdl', detectedBy: 'omni-gogdl' });
  ffs.dirs.add('d:/omni games/gog/mon jeu gog');
  // le scan des autres launchers (GOG Galaxy installé, mais sans ce jeu) ne doit pas l'effacer
  svc.scanner = { scan: async () => ({ launchers: { GOG: { ok: true, games: [] } }, report: [], warnings: [] }) };
  await svc._syncLaunchers();
  assert.equal(g.sources[0].installed, true);
  assert.equal(await svc._verifyManualInstalls(), 0);
  ffs.dirs.delete('d:/omni games/gog/mon jeu gog');
  assert.equal(await svc._verifyManualInstalls(), 1);
  assert.deepEqual([g.sources[0].installed, g.sources[0].installPath, g.sources[0].omniInstalled], [false, '', undefined]);
});

test('désinstallation GOG : seulement dans <disque>\\Omni Games\\GOG\\<jeu> ; ailleurs, on explique et on ne supprime rien', async () => {
  const { svc, ffs } = await makeService();
  const g = addGame(svc, 'GOG', '123', 'Jeu GOG');
  const s = g.sources[0];
  Object.assign(s, { installed: true, installPath: 'D:\\Jeux\\Mon Jeu', omniInstalled: 'gogdl' });
  const refused = await svc.uninstall(g.id, 0);
  assert.equal(refused.ok, false);
  assert.match(refused.message, /ne supprime que les jeux qu'il a installés/);
  assert.deepEqual(ffs.removed, []);
  for (const bad of ['D:\\', 'D:\\Omni Games', 'D:\\Omni Games\\GOG', 'D:\\Omni Games\\Epic\\X', 'D:\\Omni Games\\GOG\\..\\..\\Windows', 'relatif\\Omni Games\\GOG\\X']) assert.equal(inst.isManagedPath(bad, 'GOG'), false, bad);
  assert.equal(inst.isManagedPath('D:\\Omni Games\\GOG\\Mon Jeu', 'GOG'), true);
  assert.equal(inst.isManagedPath('d:/omni games/gog/Mon Jeu/data', 'GOG'), true);
  s.installPath = 'D:\\Omni Games\\GOG\\Mon Jeu';
  const ok = await svc.uninstall(g.id, 0);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.deepEqual(ffs.removed, ['D:\\Omni Games\\GOG\\Mon Jeu']);
  assert.deepEqual([s.installed, s.installPath, s.omniInstalled], [false, '', undefined]);
});

test('nom de dossier sûr (caractères interdits, noms réservés de Windows, point final, longueur)', () => {
  assert.equal(inst.safeFolderName('Mon: Jeu? <2>', 'x'), 'Mon Jeu 2');
  assert.equal(inst.safeFolderName('CON', 'x'), 'CON_');
  assert.equal(inst.safeFolderName('Jeu...', 'x'), 'Jeu');
  assert.equal(inst.safeFolderName('???', 'amazon-1'), 'amazon-1');
  assert.equal(inst.safeFolderName('a'.repeat(200), 'x').length, 80);
  assert.ok(!/[\\/:*?"<>|]/.test(inst.safeFolderName('a\\b/c', 'x')));
});

test('place nécessaire GOG : lue par gogdl « info », gardée en mémoire', async () => {
  const { svc, gogApi } = await makeService();
  let n = 0;
  const orig = gogApi.info;
  gogApi.info = async (...a) => { n++; return orig(...a); };
  const g = addGame(svc, 'GOG', '123', 'Jeu GOG');
  const r = await svc.requiredSpace(g.id, 0);
  assert.deepEqual([r.ok, r.bytes, r.kind], [true, 10 * GO, 'gogdl']);
  await svc.requiredSpace(g.id, 0);
  assert.equal(n, 1);
});

// ---------- Câblage ----------

test('câblage : IPC, préchargement, interface, styles et verrou de la console', () => {
  const main = read('src/main.js');
  const pre = read('src/preload.js');
  for (const n of ['installInfo', 'installGame', 'installCancel', 'installsList']) {
    assert.ok(main.includes("on('" + n + "'"), n + ' dans main.js');
    assert.ok(pre.includes("'" + n + "'"), n + ' dans preload.js');
  }
  assert.ok(pre.includes('api.onInstalls') && pre.includes("ipcRenderer.on('installs'"));
  assert.ok(main.includes('service.stopInstalls()'), 'les téléchargements s\'arrêtent à la fermeture');
  const app = read('src/renderer/app.js');
  for (const k of ['installNativeDialog', 'renderTray', 'onInstalls', "call('installInfo'", "call('installGame'", "call('installCancel'", 'omniInstalled']) assert.ok(app.includes(k), k);
  const css = read('src/renderer/styles.css');
  for (const k of ['.dl-tray{', '.dl-fill{', '.disk-row.on{', 'html.console .dl-tray']) assert.ok(css.includes(k), k);
  assert.match(css, /prefers-reduced-motion[^}]*\.dl-bar\.indet/);
});

test('sécurité : aucun mot de passe, jeton ni code dans les commandes ou le journal des nouveaux modules', () => {
  for (const f of ['src/core/dlrun.js', 'src/core/installer.js', 'src/core/service-install.js']) {
    const t = read(f);
    assert.ok(!/shell\s*:\s*true/.test(t), f + ' : jamais de shell');
    assert.ok(!/exec\(\s*['"`]/.test(t) && !/execSync/.test(t), f + ' : jamais de commande en texte');
    assert.ok(!/log\([^)]*(token|password|secret|cookie)/i.test(t), f + ' : pas de secret dans le journal');
  }
  assert.ok(read('src/core/gog.js').includes("'--skip-dlcs'") && !/--password/.test(read('src/core/gog.js')), 'gogdl : pas d\'option --password');
});
