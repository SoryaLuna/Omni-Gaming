'use strict';
// Installer un jeu Epic sur le disque choisi, via Legendary : progression, annulation, lancement, synchronisation.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { EventEmitter } = require('events');
const epic = require('../src/core/epic');
const lib = require('../src/core/library');
const disks = require('../src/core/disks');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const GO = 1024 ** 3;
const tick = (ms) => new Promise(r => setTimeout(r, ms || 5));

function fakeChild() {
  const c = new EventEmitter();
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  c.stderr.destroy = () => { c.stderrDestroyed = true; };
  c.unref = () => { c.unrefed = true; };
  c.kill = () => { c.killed = true; setImmediate(() => c.emit('close', null)); };
  return c;
}

async function tmp() { return fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-epi-')); }

test('progression : lignes de Legendary lues (pourcentage, temps restant, débit)', () => {
  const p = epic.parseProgress('[DLManager] INFO: = Progress: 3.45% (47/1359), Running for 00:00:10, ETA: 01:04:12');
  assert.deepStrictEqual(p, { percent: 3.45, etaSeconds: 3600 + 4 * 60 + 12 });
  assert.strictEqual(epic.parseProgress('[DLManager] INFO:  + Download\t- 2.50 MiB/s (raw) / 14.18 MiB/s (decompressed)').speed, 2.5 * 1048576);
  assert.strictEqual(epic.parseProgress('[DLManager] INFO:  - Cache usage: 10.00 MiB, active tasks: 4'), null);
  assert.strictEqual(epic.parseProgress('= Progress: 250.00% (1/1), Running for 00:00:01, ETA: 00:00:00').percent, 100);
  assert.strictEqual(epic.parseProgress(''), null);
});

test('installed.json de Legendary : jeux lus, DLC et noms douteux ignorés', async () => {
  const dir = await tmp();
  assert.deepStrictEqual(await epic.readInstalledFromLegendary(dir), [], 'pas de fichier = rien d\'installé');
  const json = '\uFEFF' + JSON.stringify({
    Anemone: { app_name: 'Anemone', title: 'World of Goo', install_path: 'D:\\Epic Games\\WorldOfGoo', install_size: 123456, executable: 'WorldOfGoo.exe', is_dlc: false },
    Dlc1: { app_name: 'Dlc1', title: 'Extension', install_path: 'D:\\x', is_dlc: true },
    '--evil': { app_name: '--evil', title: 'Piège', install_path: 'D:\\y' },
    SansDossier: { app_name: 'SansDossier', title: 'Vide' }
  });
  await fsp.writeFile(path.join(dir, 'installed.json'), json);
  assert.deepStrictEqual(await epic.readInstalledFromLegendary(dir), [
    { appName: 'Anemone', title: 'World of Goo', installPath: 'D:\\Epic Games\\WorldOfGoo', installSize: 123456, executable: 'WorldOfGoo.exe' }
  ]);
  await fsp.writeFile(path.join(dir, 'installed.json'), 'pas du json');
  assert.deepStrictEqual(await epic.readInstalledFromLegendary(dir), []);
});

test('installation : commande exacte, progression, fin normale', async () => {
  const dir = await tmp();
  const spawned = [];
  const child = fakeChild();
  const lgd = epic.createLegendary({
    resolveTool: async () => ({ ok: true, path: '/outils/legendary' }), configDir: dir, env: { PATH: 'x' },
    spawn: (file, args, o) => { spawned.push([file, args, o]); return child; }
  });
  const seen = [];
  const job = await lgd.startInstall('Anemone', 'D:\\Epic Games', p => seen.push(p));
  assert.strictEqual(spawned[0][0], '/outils/legendary');
  assert.deepStrictEqual(spawned[0][1], ['-y', 'install', 'Anemone', '--base-path', 'D:\\Epic Games', '--skip-dlcs', '--skip-sdl']);
  assert.strictEqual(spawned[0][2].env.LEGENDARY_CONFIG_PATH, dir);
  assert.strictEqual(spawned[0][2].windowsHide, true);
  // une ligne coupée en deux morceaux, puis séparée par \r : tout est quand même lu
  child.stderr.emit('data', '[DLManager] INFO: = Progress: 10.00% (1/10), Running for 00:00:01, ETA: 00:');
  child.stderr.emit('data', '00:09\r[DLManager] INFO:  + Download\t- 4.00 MiB/s (raw) / 8.00 MiB/s (decompressed)\n');
  child.stderr.emit('data', '[cli] INFO: Installation finished\n');
  child.emit('close', 0);
  const r = await job.done;
  assert.deepStrictEqual(seen, [{ percent: 10, etaSeconds: 9 }, { speed: 4 * 1048576 }]);
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.canceled, false);
  assert.ok(/Installation finished/.test(r.tail));
});

test('installation : annulation, échec, erreur de démarrage, arguments refusés', async () => {
  const dir = await tmp();
  const logs = [];
  let child = fakeChild();
  const lgd = epic.createLegendary({ resolveTool: async () => ({ ok: true, path: '/x/l' }), configDir: dir, log: m => logs.push(m), spawn: () => child });
  const job = await lgd.startInstall('Anemone', '/mnt/jeux/Epic Games');
  job.cancel();
  const canceled = await job.done;
  assert.strictEqual(canceled.canceled, true);
  assert.ok(child.killed);
  assert.ok(!logs.some(l => /install/.test(l)), 'une annulation n\'est pas une erreur');

  child = fakeChild();
  const j2 = await lgd.startInstall('Anemone', '/mnt/jeux');
  child.stderr.emit('data', '[cli] ERROR: Not enough available disk space! 100 MiB < 200 MiB\n');
  child.emit('close', 1);
  const failed = await j2.done;
  assert.strictEqual(failed.code, 1);
  assert.ok(/Not enough available disk space/.test(failed.tail));
  assert.ok(logs.some(l => /Legendary install : code 1/.test(l) && /Not enough/.test(l)));

  child = fakeChild();
  const j3 = await lgd.startInstall('Anemone', '/mnt/jeux');
  child.emit('error', new Error('spawn EACCES'));
  assert.strictEqual((await j3.done).code, -1);

  for (const bad of [['--version', '/mnt/x'], ['a b', '/mnt/x'], ['', '/mnt/x'], ['Anemone', 'relatif/dossier'], ['Anemone', '-x'], ['Anemone', '']]) {
    await assert.rejects(() => lgd.startInstall(bad[0], bad[1]), /invalide/, JSON.stringify(bad));
  }
  const none = epic.createLegendary({ resolveTool: async () => ({ ok: false }), configDir: dir, spawn: () => fakeChild() });
  await assert.rejects(() => none.startInstall('Anemone', '/mnt/x'), e => e.code === 'notool');
  assert.strictEqual((await none.launch('Anemone')).ok, false);
});

test('lancement par Legendary : échec immédiat expliqué, sinon le jeu continue tout seul', async () => {
  const dir = await tmp();
  let child = fakeChild();
  const calls = [];
  // Fenêtre d'observation LONGUE pour les deux échecs : ils sont constatés dès que le programme se ferme, sans attendre la fin de la fenêtre
  // (avec 30 ms seulement, une machine chargée pouvait laisser la fenêtre se terminer avant la fermeture simulée : le test échouait au hasard).
  const mk = ms => epic.createLegendary({
    resolveTool: async () => ({ ok: true, path: '/x/l' }), configDir: dir, launchWindowMs: ms,
    spawn: (f, a) => { calls.push(a); return child; }, log: () => {}
  });
  const lgd = mk(20000);
  // on attend que le programme ait VRAIMENT lancé Legendary (il prépare d'abord un dossier sur le disque, ce qui peut être lent sur une machine chargée) :
  // le lancement et l'écoute de sa fermeture se font au même instant, donc ensuite la fermeture simulée est forcément vue
  const lance = async n => { for (let i = 0; i < 5000 && calls.length < n; i++) await tick(2); assert.ok(calls.length >= n, 'Legendary aurait dû être lancé'); await tick(1); };
  let p = lgd.launch('Anemone');
  await lance(1); child.stderr.emit('data', '[cli] ERROR: No saved credentials\n'); child.emit('close', 1);
  let r = await p;
  assert.strictEqual(r.ok, false);
  assert.ok(/connexion à Epic a expiré/.test(r.message));
  assert.deepStrictEqual(calls[0], ['launch', 'Anemone']);

  child = fakeChild();
  p = lgd.launch('Anemone');
  await lance(2); child.emit('close', 2);
  r = await p;
  assert.strictEqual(r.ok, false);
  assert.ok(/n'a pas pu lancer le jeu/.test(r.message));

  child = fakeChild();
  const lgdCourt = mk(30); // fenêtre courte : le jeu ne se ferme pas, donc il « tourne encore » (une machine lente ne peut que rendre ce cas plus sûr)
  r = await lgdCourt.launch('Anemone'); // le jeu tourne encore après la fenêtre d'observation
  assert.strictEqual(r.ok, true);
  assert.ok(child.unrefed && child.stderrDestroyed);
  assert.strictEqual((await lgd.launch('--help')).ok, false);
});

test('lancement : un jeu installé par Omni Gaming se lance par Legendary', () => {
  const src = { launcher: 'Epic', externalId: 'Anemone', installed: true, legendaryApp: 'Anemone', launchUri: '' };
  assert.deepStrictEqual(lib.launchCommand(src, 'play'), { type: 'legendary', app: 'Anemone' });
  assert.strictEqual(lib.launchCommand(src, 'install'), null);
  // la synchronisation donne aussi un lien du launcher Epic aux jeux possédés : Legendary reste prioritaire
  const both = Object.assign({}, src, { launchUri: 'com.epicgames.launcher://apps/a%3Ab%3AAnemone?action=launch&silent=true' });
  assert.deepStrictEqual(lib.launchCommand(both, 'play'), { type: 'legendary', app: 'Anemone' });
  // sans installation par Legendary : le lien du launcher
  assert.strictEqual(lib.launchCommand(Object.assign({}, both, { legendaryApp: '' }), 'play').type, 'uri');
  assert.strictEqual(lib.launchCommand(Object.assign({}, src, { installed: false }), 'play'), null);
});

// ---------- Service ----------

async function makeService(extra) {
  const dir = await tmp();
  const state = { installed: [], started: [], launched: [], loggedIn: true, tool: true, jobs: [], launcherFound: false, launcherGames: [], registered: [], registerFail: false };
  const fakeDisks = [
    disks.makeDisk('D:', 'D:\\', 'D_Steam', 931.5 * GO, 35.3 * GO),
    disks.makeDisk('E:', 'E:\\', 'E_EA_Epic_Gog', 931.5 * GO, 120.7 * GO)
  ];
  const events = [];
  const logs = [];
  const legendary = {
    status: async () => ({ loggedIn: state.loggedIn, account: 'Joueur' }),
    listOwned: async () => [],
    installed: async () => state.installed,
    startInstall: async (appName, folder, onProgress) => {
      let finish;
      const job = { appName, folder, onProgress, canceled: false, done: new Promise(r => { finish = r; }), finish, cancel() { job.canceled = true; finish({ code: null, canceled: true, tail: '' }); } };
      state.started.push(job);
      return job;
    },
    launch: async (app) => { state.launched.push(app); return { ok: true }; },
    registerInLauncher: async (p) => {
      if (state.registerFail) { const e = new Error('x'); e.tail = 'ERROR'; throw e; }
      state.registered.push(p);
      // Legendary écrit une fiche par jeu dans le dossier du launcher (sauf si on simule qu'il n'a rien écrit)
      if (!state.registerNoEffect) state.launcherGames = state.installed.map(x => ({ appName: x.appName, title: x.title, installPath: x.installPath }));
      return { ok: true };
    }
  };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => logs.push(m), emit: (c, p) => events.push([c, p]),
    epic: {
      readInstalled: async () => ({ found: state.launcherFound, games: state.launcherGames, warnings: [] }),
      toolReady: async () => state.tool, manifestsPath: 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests', legendary
    },
    disks: { list: async () => fakeDisks },
    spawnDetached: async () => {}
  }, extra));
  await svc.init();
  lib.upsert(svc.library, { title: 'World of Goo', launcher: 'Epic', externalId: 'Anemone' }, '2026-01-01T00:00:00.000Z');
  const g = svc.library.games[0];
  return { svc, state, events, logs, g };
}

test('synchronisation Epic : jeux installés par Legendary reconnus, puis oubliés si désinstallés', async () => {
  const { svc, state } = await makeService();
  state.installed = [
    { appName: 'Anemone', title: 'World of Goo', installPath: 'E:\\Epic Games\\WorldOfGoo', installSize: 1, executable: 'g.exe' },
    { appName: 'Inconnu', title: 'Jeu hors liste', installPath: 'E:\\Epic Games\\Inconnu', installSize: 1, executable: 'i.exe' }
  ];
  const r = await svc._syncEpic();
  assert.ok(r.ok, JSON.stringify(r));
  const goo = svc.library.games.find(x => x.title === 'World of Goo').sources[0];
  assert.deepStrictEqual([goo.installed, goo.legendaryApp, goo.installPath], [true, 'Anemone', 'E:\\Epic Games\\WorldOfGoo']);
  assert.ok(svc.library.games.some(x => x.title === 'Jeu hors liste'));
  // désinstallé en dehors d’Omni Gaming
  state.installed = [state.installed[1]];
  await svc._syncEpic();
  const after = svc.library.games.find(x => x.title === 'World of Goo').sources[0];
  assert.deepStrictEqual([after.installed, after.legendaryApp], [false, '']);
  // fichier illisible : on ne touche à rien et on prévient
  state.installed = null;
  const { svc: s2 } = await makeService({ epic: { readInstalled: async () => ({ found: true, games: [], warnings: [] }), toolReady: async () => true, legendary: { status: async () => ({ loggedIn: false }), installed: async () => { throw new Error('EACCES'); } } } });
  const r2 = await s2._syncEpic();
  assert.ok(r2.warnings.some(w => /EACCES/.test(w)));
});

test('service : un jeu installé par Legendary et enregistré dans le launcher Epic reste géré par Legendary', async () => {
  const { svc, state } = await makeService({
    epic: null
  });
  svc.epic = {
    readInstalled: async () => ({ found: true, warnings: [], games: [{ appName: 'Anemone', title: 'World of Goo', namespace: 'n', catalogItemId: 'c', installPath: 'C:\\Epic\\Goo', launchUri: epic.launchUri('Anemone', 'n', 'c') }] }),
    toolReady: async () => true,
    legendary: { status: async () => ({ loggedIn: false }), installed: async () => [{ appName: 'Anemone', title: 'World of Goo', installPath: 'E:\\x', installSize: 1, executable: 'g.exe' }] }
  };
  await svc._syncEpic();
  const s = svc.library.games.find(x => x.title === 'World of Goo').sources[0];
  assert.ok(s.launchUri.startsWith('com.epicgames.launcher://'), 'le launcher Epic le connaît aussi');
  assert.strictEqual(s.legendaryApp, 'Anemone', 'Omni Gaming le lance et le désinstalle avec Legendary');
  assert.strictEqual(s.installed, true);
  assert.deepStrictEqual(lib.launchCommand(s, 'play'), { type: 'legendary', app: 'Anemone' });
  void state;
});

// ---------- Enregistrement dans le launcher Epic ----------

test('Legendary : enregistrement dans le launcher Epic (export seulement, une fois)', async () => {
  const dir = await tmp();
  const seen = [];
  const mk = (code) => epic.createLegendary({
    resolveTool: async () => ({ ok: true, path: '/x/l' }), configDir: dir, log: () => {},
    exec: async (f, a) => { seen.push(a); return { code, stdout: '', stderr: code ? 'ERROR: boom' : '' }; }
  });
  const dirPath = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';
  assert.strictEqual((await mk(0).registerInLauncher(dirPath)).ok, true);
  assert.deepStrictEqual(seen[0], ['-y', 'egl-sync', '--export-only', '--one-shot', '--egl-manifest-path', dirPath]);
  await assert.rejects(() => mk(1).registerInLauncher(dirPath), e => /n'a pas pu enregistrer/.test(e.message) && /boom/.test(e.tail));
  for (const bad of ['', '--migrate', 'relatif']) await assert.rejects(() => mk(0).registerInLauncher(bad), /invalide/);
});

