'use strict';
// 1.0.2 (test) : Steam téléchargé par Aurelia, QR de connexion, page « Téléchargements ». Aucun réseau, aucun vrai programme : tout est simulé.
const test = require('node:test');
const { after } = test;
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const sd = require('../src/core/steamdl');
const qr = require('../src/shared/qr');
const lib = require('../src/core/library');
const disksCore = require('../src/core/disks');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { ToolManager } = require('../src/core/tools');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const GO = 1024 ** 3;
const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-i102-'));
const tick = (ms) => new Promise(r => setTimeout(r, ms || 5));

const CHILDREN = [];
// À la fin du fichier, tout faux programme encore « en route » est terminé (sinon la boucle de suivi garderait le test ouvert).
after(() => { for (const c of CHILDREN) if (!c.closed) c.emit('close', 1); });
function fakeChild() {
  const c = new EventEmitter();
  CHILDREN.push(c);
  c.on('close', () => { c.closed = true; });
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  // 1.1.1 : l'entrée standard (stdin) existe et note ce qu'on y écrit et si on l'a fermée.
  c.stdin = Object.assign(new EventEmitter(), { written: [], ended: false, write(s) { this.written.push(String(s)); return true; }, end() { this.ended = true; } });
  c.pid = 777;
  c.kill = () => { c.killed = true; setImmediate(() => c.emit('close', null)); };
  c.unref = () => {};
  return c;
}

const TOOL = { ok: true, path: 'C:\\outils\\aurelia.exe', version: '0.6.2' };
const jline = o => JSON.stringify(o) + '\n';

// Un faux Aurelia : « exec » répond aux commandes courtes, « spawn » rend des programmes qu'on pilote à la main.
function fakeAurelia(over) {
  const st = Object.assign({ account: { account_name: 'moi', steam_id: '76561190000000000' }, loggedIn: true, list: [], dry: { app_id: 620, platform: 'windows', download_size: 6 * GO, disk_size: 10 * GO, depot_count: 3 }, execs: [], spawns: [], files: new Map(), stopCalls: 0 }, over);
  const exec = async (file, args, opts) => {
    st.execs.push({ file, args, env: opts && opts.env });
    const a = args.join(' ');
    if (a === 'account --json') return st.loggedIn ? { code: 0, stdout: JSON.stringify(st.account), stderr: '' } : { code: 1, stdout: JSON.stringify({ error: 'not logged in — run `aurelia login` first' }), stderr: '' };
    if (a === 'install list --json') return { code: 0, stdout: JSON.stringify(typeof st.list === 'function' ? st.list() : st.list), stderr: '' };
    if (args[0] === 'install' && args.includes('--dry-run')) return { code: 0, stdout: JSON.stringify(st.dry), stderr: '' };
    if (args[0] === 'install' && args[1] === 'stop') { st.stopCalls++; return { code: 0, stdout: '', stderr: '' }; }
    if (args[0] === 'logout') { st.loggedIn = false; return { code: 0, stdout: '', stderr: '' }; }
    if (args[0] === 'daemon') { st.daemonStop = true; return { code: 0, stdout: '', stderr: '' }; }
    return { code: 1, stdout: '', stderr: 'commande inconnue' };
  };
  const spawn = (file, args, opts) => { const c = fakeChild(); c.file = file; c.args = args; c.opts = opts; st.spawns.push(c); return c; };
  const fsx = {
    async mkdir() {},
    async readFile(p) { const k = String(p).replace(/\\/g, '/').toLowerCase(); if (!st.files.has(k)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } return st.files.get(k); }
  };
  const aurelia = sd.createAurelia({ resolveTool: async () => TOOL, configDir: 'C:\\Users\\moi\\AppData\\Roaming\\Omni Gaming\\aurelia', exec, spawn, fs: fsx, log: m => (st.logs = st.logs || []).push(m), env: { AURELIA_PASSWORD: 'secret-a-ne-pas-passer', PATH: 'x' }, platform: 'win32', pollMs: 5, clock: (() => { let t = 0; return () => (t += 1000); })(), sleep: ms => tick(Math.min(ms, 5)), loginTimeoutMs: 0 });
  return { st, aurelia, exec, spawn };
}
const acf = flags => '"AppState"\n{\n\t"appid"\t"620"\n\t"name"\t"Portal 2"\n\t"StateFlags"\t"' + flags + '"\n\t"installdir"\t"Portal 2"\n}\n';
const manifestKey = (lib, id) => (lib + '\\steamapps\\appmanifest_' + id + '.acf').replace(/\\/g, '/').toLowerCase();

// ---------- lecture de ce qu'écrit Aurelia ----------

test('QR : seule une adresse https de s.team est dessinée', () => {
  assert.equal(sd.qrUrl('https://s.team/q/1/12345?x=1'), 'https://s.team/q/1/12345?x=1');
  for (const bad of ['http://s.team/q/1/1', 'https://s.team.evil.example/q/1', 'https://evil.example/s.team', 'javascript:alert(1)', 'https://user:pw@s.team/q/1', '', null, 'https://s.team/' + 'a'.repeat(500)]) assert.equal(sd.qrUrl(bad), '', String(bad).slice(0, 40));
});

test('connexion --json : QR, confirmation, succès, erreur ; le reste est ignoré', () => {
  assert.deepEqual(sd.parseLoginLine(jline({ event: 'qr_challenge', url: 'https://s.team/q/1/9' })), { type: 'qr', url: 'https://s.team/q/1/9' });
  assert.equal(sd.parseLoginLine(jline({ event: 'qr_challenge', url: 'https://autre.example/q' })), null);
  assert.deepEqual(sd.parseLoginLine(jline({ event: 'guard_required', type: 'email' })), { type: 'guard', guard: 'email' });
  assert.deepEqual(sd.parseLoginLine(jline({ event: 'guard_required', type: 'inconnu' })), { type: 'guard', guard: 'device' });
  assert.deepEqual(sd.parseLoginLine(jline({ logged_in: true, account: 'Jo<script>' })), { type: 'ok', account: 'Joscript' });
  assert.equal(sd.parseLoginLine(jline({ error: 'refusé' })).type, 'error');
  for (const x of ['', 'texte', '{pas du json', '[1]', 'null']) assert.equal(sd.parseLoginLine(x), null);
});

test('« account », « install --dry-run », « install list » : lecture tolérante', () => {
  assert.deepEqual(sd.parseAccount({ account_name: 'moi', steam_id: '1' }), { loggedIn: true, account: 'moi' });
  assert.deepEqual(sd.parseAccount({ steam_id: '7656119' }), { loggedIn: true, account: '' });
  assert.deepEqual(sd.parseAccount({ error: 'not logged in' }), { loggedIn: false, account: '' });
  assert.deepEqual(sd.parseAccount(null), { loggedIn: false, account: '' });
  assert.deepEqual(sd.parseDryRun({ download_size: 100, disk_size: 300 }), { downloadBytes: 100, installBytes: 300 });
  assert.equal(sd.parseDryRun({ error: 'x' }), null);
  assert.equal(sd.parseDryRun({}), null);
  const list = sd.parseInstallList([{ app_id: 620, name: 'Portal 2', downloaded_bytes: 50, total_bytes: 200, percent: 25, status: 'downloading', is_downloading: true }, { app_id: 'x' }, null, { app_id: 10, status: 'done' }]);
  assert.equal(list.length, 2);
  assert.deepEqual(sd.progressOf(list[0]), { bytesDone: 50, bytesTotal: 200, percent: 25 });
  assert.equal(list[0].active, true);
  assert.equal(list[1].active, false, '« done » n\'est plus actif');
  assert.equal(sd.parseInstallList({ installs: [{ app_id: 5, total_bytes: 10 }] })[0].appId, '5');
  assert.deepEqual(sd.parseInstallList('?'), []);
  assert.equal(sd.libraryOk('D:\\SteamLibrary'), true);
  for (const bad of ['', '-x', 'relatif\\x', 'D:\\a\\..\\b', 'D:\\a\u0000', '/home/x']) assert.equal(sd.libraryOk(bad), false, bad);
});

// ---------- le module Aurelia ----------

test('état de la connexion : connecté, déconnecté, programme muet', async () => {
  const { st, aurelia } = fakeAurelia();
  assert.deepEqual(await aurelia.status(), { loggedIn: true, account: 'moi' });
  st.loggedIn = false;
  assert.deepEqual(await aurelia.status(), { loggedIn: false, account: '' });
  const mute = sd.createAurelia({ resolveTool: async () => TOOL, configDir: 'C:\\c', exec: async () => ({ code: 2, stdout: '', stderr: 'boum' }), fs: { mkdir: async () => {} }, platform: 'win32' });
  await assert.rejects(mute.status(), /ne répond pas/);
  const none = sd.createAurelia({ resolveTool: async () => ({ ok: false }), configDir: 'C:\\c', fs: { mkdir: async () => {} } });
  await assert.rejects(none.status(), e => e.code === 'notool');
});

test('commandes : dossier de l\'outil isolé, jamais de mot de passe donné, arguments en liste', async () => {
  const { st, aurelia } = fakeAurelia();
  await aurelia.status();
  const e = st.execs[0];
  assert.equal(e.file, TOOL.path);
  assert.deepEqual(e.args, ['account', '--json']);
  assert.equal(e.env.AURELIA_CONFIG_DIR, 'C:\\Users\\moi\\AppData\\Roaming\\Omni Gaming\\aurelia');
  assert.equal(e.env.AURELIA_PASSWORD, undefined, 'AURELIA_PASSWORD n\'est jamais transmis');
  assert.deepEqual(await aurelia.sizeOf('620'), { downloadBytes: 6 * GO, installBytes: 10 * GO });
  assert.deepEqual(st.execs.at(-1).args, ['install', '620', '--dry-run', '--json']);
  assert.equal(await aurelia.sizeOf('62 0; rm'), null, 'numéro invalide refusé sans rien lancer');
  assert.equal(st.execs.filter(x => x.args.includes('rm')).length, 0);
});

test('connexion par QR : les QR successifs sont transmis, le succès est lu, annuler arrête le programme', async () => {
  const { st, aurelia } = fakeAurelia();
  const seen = [];
  const run = await aurelia.startQrLogin({ onQr: u => seen.push(['qr', u]), onGuard: g => seen.push(['guard', g]) });
  const child = st.spawns[0];
  assert.deepEqual(child.args, ['login', '--qr', '--json']);
  assert.equal(child.opts.env.AURELIA_PASSWORD, undefined);
  child.stdout.emit('data', jline({ event: 'qr_challenge', url: 'https://s.team/q/1/1' }) + jline({ event: 'qr_challenge', url: 'https://s.team/q/1/2' }).slice(0, 20));
  child.stdout.emit('data', jline({ event: 'qr_challenge', url: 'https://s.team/q/1/2' }).slice(20) + jline({ event: 'qr_challenge', url: 'http://faux.example/q' }) + jline({ event: 'guard_required', type: 'device_confirmation' }));
  child.stdout.emit('data', jline({ logged_in: true, account: 'moi' }));
  child.emit('close', 0);
  const r = await run.done;
  assert.deepEqual(r, { ok: true, account: 'moi' });
  assert.deepEqual(seen, [['qr', 'https://s.team/q/1/1'], ['qr', 'https://s.team/q/1/2'], ['guard', 'device_confirmation']]);

  const b = await aurelia.startQrLogin({});
  b.cancel();
  const rb = await b.done;
  assert.equal(rb.ok, false); assert.equal(rb.canceled, true);
  assert.equal(st.spawns[1].killed, true);

  const c = await aurelia.startQrLogin({});
  st.spawns[2].stdout.emit('data', jline({ error: 'QR expiré' }));
  st.spawns[2].emit('close', 1);
  const rc = await c.done;
  assert.equal(rc.ok, false);
  assert.match(rc.message, /Steam a refusé/);
});

test('connexion de secours : la fenêtre noire d\'Aurelia (Windows seulement), l\'outil est cité entre guillemets', async () => {
  const { st, aurelia } = fakeAurelia();
  assert.deepEqual(await aurelia.openLoginWindow(), { ok: true });
  const c = st.spawns[0];
  assert.equal(c.file, 'cmd.exe');
  assert.deepEqual(c.args.slice(0, 5), ['/d', '/c', 'start', '"Aurelia - Steam"', 'cmd']);
  assert.equal(c.args[5], '/k');
  assert.equal(c.args[6], '""C:\\outils\\aurelia.exe" login"');
  assert.equal(c.opts.windowsVerbatimArguments, true);
  assert.equal(c.opts.windowsHide, false);
  assert.ok(!c.args.join(' ').includes('--password') && !/-p\b/.test(c.args.join(' ')));
  const lin = sd.createAurelia({ resolveTool: async () => TOOL, configDir: '/c', fs: { mkdir: async () => {} }, platform: 'linux', spawn: () => { throw new Error('ne doit pas être appelé'); } });
  assert.equal((await lin.openLoginWindow()).ok, false);
});

test('téléchargement : bonnes commandes, avancement lu dans « install list », fin vérifiée dans l\'appmanifest de Steam', async () => {
  const { st, aurelia } = fakeAurelia();
  const lib = 'D:\\SteamLibrary';
  st.list = () => [{ app_id: 620, name: 'Portal 2', downloaded_bytes: 5 * GO, total_bytes: 10 * GO, percent: 50, status: 'downloading', is_downloading: true }];
  const progress = [];
  const run = await aurelia.startInstall('620', lib, p => progress.push(p));
  const child = st.spawns[0];
  assert.deepEqual(child.args, ['install', '620', '--library', lib]);
  assert.equal(child.opts.env.AURELIA_CONFIG_DIR.includes('Omni Gaming'), true);
  await tick(40);
  assert.ok(progress.some(p => p.percent === 50 && p.bytesDone === 5 * GO && p.bytesTotal === 10 * GO), 'avancement lu dans install list');
  st.list = () => [{ app_id: 620, downloaded_bytes: 8 * GO, total_bytes: 10 * GO, status: 'downloading', is_downloading: true }];
  await tick(30);
  assert.ok(progress.some(p => p.speed > 0 && p.etaSeconds > 0), 'débit et temps restant calculés');
  child.stderr.emit('data', '[#####-----] 60% 12.5 MiB/s ETA 00:01:10\n');
  assert.ok(progress.some(p => p.percent === 60), 'les lignes écrites par l\'outil servent aussi');
  st.files.set(manifestKey(lib, '620'), acf(4));
  child.emit('close', 0);
  assert.equal((await run.done).code, 0);
  const n = progress.length;
  await tick(30);
  assert.equal(progress.length, n, 'plus d\'avancement envoyé après la fin');
});

test('téléchargement : « --restart-steam » seulement si la personne l\'a demandé ; numéro et dossier invalides refusés', async () => {
  const { st, aurelia } = fakeAurelia();
  await aurelia.startInstall('620', 'D:\\Lib', () => {}, { restartSteam: true });
  assert.deepEqual(st.spawns[0].args, ['install', '620', '--library', 'D:\\Lib', '--restart-steam']);
  await assert.rejects(aurelia.startInstall('620; calc', 'D:\\Lib', () => {}), e => e.code === 'invalid');
  await assert.rejects(aurelia.startInstall('620', '--help', () => {}), e => e.code === 'invalid');
  await assert.rejects(aurelia.startInstall('620', '..\\autre', () => {}), e => e.code === 'invalid');
  assert.equal(st.spawns.length, 1);
});

test('téléchargement : programme détaché (il rend la main, Aurelia continue) = on suit jusqu\'à la fin ; fin sans jeu installé = échec clair', async () => {
  const { st, aurelia } = fakeAurelia();
  const lib = 'D:\\SteamLibrary';
  let polls = 0;
  st.list = () => { polls++; if (polls >= 4) st.files.set(manifestKey(lib, '620'), acf(4)); return polls < 4 ? [{ app_id: 620, downloaded_bytes: 1, total_bytes: 10, status: 'downloading', is_downloading: true }] : []; };
  const run = await aurelia.startInstall('620', lib, () => {});
  st.spawns[0].emit('close', 0);
  assert.equal((await run.done).code, 0);

  const b = fakeAurelia();
  const run2 = await b.aurelia.startInstall('620', lib, () => {});
  b.st.spawns[0].emit('close', 0);
  const r2 = await run2.done;
  assert.equal(r2.code, 1);
  assert.match(r2.tail, /Steam ne voit pas le jeu comme installé/);
});

test('téléchargement : erreur de l\'outil = code et dernières lignes ; annulation = « install stop » + arrêt du programme', async () => {
  const { st, aurelia } = fakeAurelia();
  const run = await aurelia.startInstall('620', 'D:\\Lib', () => {});
  st.spawns[0].stderr.emit('data', 'Error: not logged in — run `aurelia login` first\n');
  st.spawns[0].emit('close', 1);
  const r = await run.done;
  assert.equal(r.code, 1);
  assert.match(r.tail, /not logged in/);

  const b = await aurelia.startInstall('730', 'D:\\Lib', () => {});
  b.cancel();
  const rb = await b.done;
  assert.equal(rb.canceled, true);
  assert.ok(st.execs.some(e => e.args.join(' ') === 'install stop 730'), 'Aurelia est prévenu');
  assert.equal(st.spawns[1].killed, true);
});

test('fermeture : l\'arrière-plan d\'Aurelia est arrêté seulement s\'il a servi', async () => {
  const a = fakeAurelia();
  await a.aurelia.shutdown();
  assert.equal(a.st.daemonStop, undefined, 'jamais lancé : rien à arrêter');
  await a.aurelia.status();
  await a.aurelia.shutdown();
  assert.equal(a.st.daemonStop, true);
});

// ---------- le service ----------

async function makeService(extra) {
  const dir = await tmp();
  const steamDir = path.join(dir, 'Steam');
  await fsp.mkdir(path.join(steamDir, 'steamapps'), { recursive: true });
  const fa = fakeAurelia();
  const state = { tool: true, events: [], logs: [], installTool: 0 };
  const fakeDisks = [disksCore.makeDisk('C:', 'C:\\', 'Windows', 500 * GO, 5 * GO), disksCore.makeDisk('D:', 'D:\\', 'Jeux', 931 * GO, 400 * GO), disksCore.makeDisk('F:', 'F:\\', 'Vide', 1000 * GO, 900 * GO)];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({ steamDir })),
    platform: 'win32', log: m => state.logs.push(m), emit: (c, p) => state.events.push([c, p]),
    steamdl: { toolReady: async () => state.tool, installTool: async () => { state.installTool++; state.tool = true; return { ok: true }; }, aurelia: fa.aurelia },
    disks: { list: async () => fakeDisks }, installProbeMs: 0, spawnDetached: async () => {}
  }, extra));
  await svc.init();
  // bibliothèques de Steam : C: (principale) et D:\SteamLibrary ; rien sur F:
  svc.storageOverview = async () => ({ ok: true, disks: fakeDisks.map(d => Object.assign({}, d, { steam: { bytes: 0, games: 0, libraries: d.id === 'C:' ? ['C:\\Program Files (x86)\\Steam'] : d.id === 'D:' ? ['D:\\SteamLibrary'] : [] }, epic: { bytes: 0, games: 0 } })) });
  Object.assign(state, { dir, steamDir });
  return { svc, state, fa };
}
const T0 = '2026-01-01T00:00:00.000Z';
function addGame(svc, launcher, externalId, title, more) {
  lib.upsert(svc.library, Object.assign({ title, launcher, externalId, installUri: launcher === 'Steam' ? 'steam://install/' + externalId : 'x:' }, more || {}), T0);
  return svc.library.games.find(g => g.title === title);
}

test('connexion Steam (téléchargements) : état, QR (événements), déconnexion', async () => {
  const { svc, state, fa } = await makeService();
  let st = await svc.steamDlStatus(true);
  assert.deepEqual([st.available, st.toolReady, st.loggedIn, st.account, st.supported], [true, true, true, 'moi', true]);
  fa.st.loggedIn = false;
  assert.equal((await svc.steamDlStatus()).loggedIn, true, 'réponse gardée en mémoire quelques minutes');
  assert.equal((await svc.steamDlStatus(true)).loggedIn, false);

  const p = svc.steamDlLogin();
  await tick(20);
  const child = fa.st.spawns.find(c => c.args[0] === 'login');
  child.stdout.emit('data', jline({ event: 'qr_challenge', url: 'https://s.team/q/1/42' }));
  fa.st.loggedIn = true;
  child.stdout.emit('data', jline({ logged_in: true, account: 'moi' }));
  child.emit('close', 0);
  const r = await p;
  assert.equal(r.ok, true);
  assert.deepEqual(state.events.filter(e => e[0] === 'steamqr').map(e => e[1].state), ['starting', 'qr', 'ok']);
  assert.equal(state.events.find(e => e[0] === 'steamqr' && e[1].state === 'qr')[1].url, 'https://s.team/q/1/42');
  assert.equal(svc.steamDlBusy, false);

  const out = await svc.steamDlLogout();
  assert.equal(out.ok, true);
  assert.equal((await svc.steamDlStatus()).loggedIn, false);

  fa.st.loggedIn = false;
  state.tool = false;
  const p2 = svc.steamDlLogin();   // l'outil manquant est installé d'abord
  await tick(20);
  assert.equal(state.installTool, 1);
  fa.st.spawns.at(-1).emit('close', 1);
  assert.equal((await p2).ok, false);
});

test('connexion Steam : Windows et Linux (1.2.2), pas ailleurs ; annuler depuis l\'interface', async () => {
  const lin = await makeService({ platform: 'linux' });
  assert.equal((await lin.svc.steamDlStatus()).available, true);
  const mac = await makeService({ platform: 'darwin' });
  assert.equal((await mac.svc.steamDlStatus()).available, false);
  assert.equal((await mac.svc.steamDlLogin()).ok, false);
  const { svc, fa } = await makeService();
  fa.st.loggedIn = false;
  const p = svc.steamDlLogin();
  await tick(20);
  assert.equal((await svc.steamDlLogin()).ok, false, 'deux connexions en même temps : refusé');
  svc.steamDlLoginCancel();
  const r = await p;
  assert.equal(r.ok, false); assert.equal(r.canceled, true);
});

test('installInfo Steam : connecté et non installé = installation par Omni ; sinon le client Steam (avec une phrase claire)', async () => {
  const { svc, state, fa } = await makeService();
  const g = addGame(svc, 'Steam', '620', 'Portal 2');
  assert.deepEqual(await svc.installInfo(g.id, 0), { native: true });
  fa.st.loggedIn = false; svc.steamDlCache = null;
  const a = await svc.installInfo(g.id, 0);
  assert.equal(a.native, false); assert.match(a.message, /connecte-toi d'abord à Steam/);
  state.tool = false;
  assert.equal((await svc.installInfo(g.id, 0)).native, false);
  state.tool = true; fa.st.loggedIn = true; svc.steamDlCache = null;
  const fam = addGame(svc, 'Steam', '70', 'Jeu prêté', { origin: 'family', ownerId: '76561198000000000' });
  assert.equal((await svc.installInfo(fam.id, 0)).native, false, 'Steam Famille : le client Steam');
  g.sources[0].installed = true;
  assert.equal((await svc.installInfo(g.id, 0)).native, false, 'déjà installé');
  const lin = await makeService({ platform: 'linux' });
  const gl = addGame(lin.svc, 'Steam', '620', 'Portal 2');
  assert.deepEqual(await lin.svc.installInfo(gl.id, 0), { native: false, reason: 'platform' });
});

test('installGame Steam : la bibliothèque vient du disque cliqué ; fin = Steam voit le jeu installé', async () => {
  const { svc, state, fa } = await makeService();
  const g = addGame(svc, 'Steam', '620', 'Portal 2');
  fa.st.list = () => [{ app_id: 620, downloaded_bytes: 5 * GO, total_bytes: 6 * GO, percent: 83, status: 'downloading', is_downloading: true }];
  assert.equal((await svc.installGame(g.id, 0, 'F:')).ok, false, 'F: n\'a pas de bibliothèque Steam');
  assert.match((await svc.installGame(g.id, 0, 'F:')).message, /pas de bibliothèque Steam sur F:/);
  assert.equal((await svc.installGame(g.id, 0, 'Z:')).ok, false);
  assert.equal((await svc.installGame(g.id, 0, 'C:')).ok, false, 'C: n\'a que 5 Go libres : refus avant de lancer');
  assert.equal(fa.st.spawns.length, 0);
  const r = await svc.installGame(g.id, 0, 'D:');
  assert.equal(r.ok, true);
  await tick(20);
  const child = fa.st.spawns[0];
  assert.deepEqual(child.args, ['install', '620', '--library', 'D:\\SteamLibrary']);
  assert.equal((await svc.installGame(g.id, 0, 'D:')).ok, false, 'déjà en cours');
  const items = svc.installsList().items;
  assert.equal(items.length, 1); assert.equal(items[0].launcher, 'Steam');
  assert.equal(items[0].bytesTotal, 6 * GO, 'taille du téléchargement lue par « install --dry-run »');
  // fin : Steam doit avoir écrit l'appmanifest (ici, dans la vraie bibliothèque simulée du dossier Steam de test)
  await fsp.writeFile(path.join(state.steamDir, 'steamapps', 'appmanifest_620.acf'), acf(4));
  fa.st.files.set(manifestKey('D:\\SteamLibrary', '620'), acf(4));
  child.emit('close', 0);
  await svc.installer.idle();
  const it = svc.installsList().items[0];
  assert.equal(it.state, 'done');
  assert.match(it.message, /Steam le voit/);
  assert.equal(g.sources[0].installed, true);
  assert.ok(g.sources[0].installPath.endsWith(path.join('common', 'Portal 2')));
  assert.equal(g.sources[0].omniInstalled, undefined, 'un jeu Steam reste un jeu Steam : lancement et désinstallation par le client Steam');
  assert.ok(state.events.some(e => e[0] === 'library' && e[1].reason === 'install'));
});

test('installGame Steam : fin sans que Steam voie le jeu = avertissement clair, jeu pas marqué installé', async () => {
  const { svc, fa } = await makeService();
  const g = addGame(svc, 'Steam', '620', 'Portal 2');
  assert.equal((await svc.installGame(g.id, 0, 'D:')).ok, true);
  await tick(20);
  fa.st.files.set(manifestKey('D:\\SteamLibrary', '620'), acf(4));   // Aurelia a écrit son manifeste…
  fa.st.spawns[0].emit('close', 0);                                  // … mais le dossier Steam lu par Omni n'en a pas
  await svc.installer.idle();
  const it = svc.installsList().items[0];
  assert.equal(it.state, 'done');
  assert.match(it.message, /Steam ne montre pas encore/);
  assert.match(it.message, /Redémarrer Steam/);
  assert.equal(g.sources[0].installed, false);
});

test('installGame Steam : échec et annulation ; jeux Steam Famille jamais téléchargés par Omni', async () => {
  const { svc, fa } = await makeService();
  const g = addGame(svc, 'Steam', '620', 'Portal 2');
  await svc.installGame(g.id, 0, 'D:');
  await tick(20);
  fa.st.spawns[0].stderr.emit('data', 'Error: no space left on device\n');
  fa.st.spawns[0].emit('close', 1);
  await svc.installer.idle();
  assert.equal(svc.installsList().items[0].state, 'error');
  assert.match(svc.installsList().items[0].message, /Pas assez de place/);
  assert.equal(g.sources[0].installed, false);
  assert.equal((await svc.installGame(g.id, 0, 'D:')).ok, true);
  await tick(20);
  const id = svc.installsList().items.at(-1).id;
  svc.installCancel(id);
  await svc.installer.idle();
  assert.equal(svc.installsList().items.at(-1).state, 'canceled');
  assert.ok(fa.st.stopCalls >= 1);
  const fam = addGame(svc, 'Steam', '70', 'Jeu prêté', { origin: 'family', ownerId: '76561198000000000' });
  assert.equal((await svc.installGame(fam.id, 0, 'D:')).ok, false);
});

test('« Redémarrer Steam après un téléchargement » : option transmise à Aurelia, désactivée par défaut', async () => {
  const a = await makeService();
  assert.equal(a.svc.settings.steamDlRestart, false);
  const g = addGame(a.svc, 'Steam', '620', 'Portal 2');
  await a.svc.installGame(g.id, 0, 'D:');
  await tick(20);
  assert.ok(!a.fa.st.spawns[0].args.includes('--restart-steam'));
  await a.svc.saveSettings({ steamDlRestart: true });
  assert.equal((await a.svc.steamDlStatus()).restart, true);
  const b = await makeService();
  await b.svc.saveSettings({ steamDlRestart: true });
  const g2 = addGame(b.svc, 'Steam', '620', 'Portal 2');
  await b.svc.installGame(g2.id, 0, 'D:');
  await tick(20);
  assert.ok(b.fa.st.spawns[0].args.includes('--restart-steam'));
  await b.svc.saveSettings({ steamDlRestart: 'oui' });
  assert.equal(b.svc.settings.steamDlRestart, true, 'valeur non booléenne ignorée');
});

test('place nécessaire Steam : la taille exacte d\'Aurelia seulement dans la fenêtre Installer (« precise »), sinon la fiche du magasin', async () => {
  const { svc, fa } = await makeService({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ '620': { success: true, data: { pc_requirements: { minimum: '<strong>Storage:</strong> 8 GB available space' } } } }) }) });
  const g = addGame(svc, 'Steam', '620', 'Portal 2');
  const quick = await svc.requiredSpace(g.id, 0);
  assert.notEqual(quick.kind, 'aurelia');
  assert.equal(fa.st.execs.filter(e => e.args.includes('--dry-run')).length, 0, 'pas de requête réseau Aurelia pour l\'affichage simple');
  const precise = await svc.requiredSpace(g.id, 0, true);
  assert.deepEqual([precise.ok, precise.bytes, precise.downloadBytes, precise.kind], [true, 10 * GO, 6 * GO, 'aurelia']);
  await svc.requiredSpace(g.id, 0, true);
  assert.equal(fa.st.execs.filter(e => e.args.includes('--dry-run')).length, 1, 'gardé en mémoire');
});

test('désinstallation et lancement Steam : toujours par le client Steam', async () => {
  const opened = [];
  const { svc } = await makeService({ openExternal: async u => { opened.push(u); } });
  const g = addGame(svc, 'Steam', '620', 'Portal 2');
  g.sources[0].installed = true;
  const r = await svc.uninstall(g.id, 0);
  assert.equal(r.ok, true);
  assert.deepEqual(opened, ['steam://uninstall/620']);
  assert.equal(lib.launchCommand(g.sources[0]).type !== 'nile', true);
});

// ---------- outil, QR, interface ----------

test('Aurelia est un outil géré : dépôt officiel, fichier Windows, mêmes vérifications que les autres', () => {
  const { TOOLS } = require('../src/core/tools');
  assert.ok(TOOLS && TOOLS.aurelia, 'aurelia dans TOOLS');
  assert.equal(TOOLS.aurelia.repo, 'Drackrath/Aurelia');
  assert.equal(TOOLS.aurelia.assets['win32-x64'], 'aurelia_windows_x86_64.exe');
  assert.equal(TOOLS.aurelia.assets['linux-x64'], 'aurelia_linux_x86_64', '1.2.2 : installation intégrée sous Linux aussi');
  assert.match(TOOLS.aurelia.validated.version, /^\d+\.\d+\.\d+$/);
  const t = new ToolManager({ dir: os.tmpdir(), platform: 'win32', arch: 'x64', tools: TOOLS });
  assert.ok(t.status().some(x => x.name === 'aurelia' && x.supported));
});

test('QR code : tailles, motifs fixes, résultat identique d\'une fois sur l\'autre', () => {
  const q = qr.encode('https://s.team/q/1/1234567890123456789');
  assert.equal(q.version, 3); assert.equal(q.size, 29);
  const row = y => q.modules[y].map(c => (c ? '1' : '0')).join('');
  assert.equal(row(0).slice(0, 7), '1111111', 'motif de repérage en haut à gauche');
  assert.equal(row(0).slice(-7), '1111111');
  assert.equal(row(q.size - 1).slice(0, 7), '1111111');
  assert.equal(row(6).slice(8, 21), '1010101010101'.slice(0, 13), 'ligne de synchronisation');
  const again = qr.encode('https://s.team/q/1/1234567890123456789');
  assert.deepEqual(again.modules, q.modules);
  // Contrôle de non-régression : cette matrice a été relue avec succès par un lecteur de QR (OpenCV) lors de la mise au point.
  const sig = crypto.createHash('sha1').update(q.modules.map(r => r.map(c => (c ? 1 : 0)).join('')).join('\n')).digest('hex');
  assert.equal(sig, GOLDEN_QR);
  assert.equal(qr.encode('a').version, 1);
  assert.ok(qr.encode('x'.repeat(200)).version >= 9);
  assert.throws(() => qr.encode('x'.repeat(2000)), /trop long/);
  assert.equal(qr.encode('é').version, 1, 'texte accentué : octets UTF-8');
});
const GOLDEN_QR = '7f8016521d2c9342a014669bf613268293b17e7e';

test('câblage Steam / Aurelia : IPC, préchargement, interface, tests de sécurité', () => {
  const main = read('src/main.js');
  const pre = read('src/preload.js');
  for (const n of ['steamDlStatus', 'steamDlLogin', 'steamDlLoginCancel', 'steamDlLoginWindow', 'steamDlLogout', 'steamDlPasswordLogin', 'steamDlGuardCode']) {
    assert.ok(main.includes("on('" + n + "'"), n + ' dans main.js');
    assert.ok(pre.includes("'" + n + "'"), n + ' dans preload.js');
  }
  assert.ok(pre.includes('api.onSteamQr') && pre.includes("ipcRenderer.on('steamqr'"));
  assert.ok(main.includes("tools.resolve('aurelia')") && main.includes("path.join(app.getPath('userData'), 'aurelia')"), 'session d\'Aurelia hors du dossier « donnees »');
  assert.ok(read('src/renderer/index.html').includes('../shared/qr.js'));
  for (const f of ['src/core/steamdl.js', 'src/core/service-steam.js']) {
    const t = read(f);
    assert.ok(!/shell\s*:\s*true/.test(t), f + ' : jamais de shell');
    assert.ok(!/execSync/.test(t) && !/exec\(\s*['"`]/.test(t), f + ' : jamais de commande en texte');
    assert.ok(!/log\([^)]*(token|password|secret|cookie|refresh)/i.test(t), f + ' : pas de secret dans le journal');
    // 1.1.5 : l'identifiant passe sur la ligne de commande (choix validé), JAMAIS le mot de passe.
    assert.ok(!/['"`]-p['"`]|['"`]--password/.test(t), f + ' : jamais de mot de passe sur la ligne de commande');
  }
});

test('page « Téléchargements » : bureau (menu, page, pastille), menu du mode console (demandé), verrou de la console à jour', () => {
  const app = read('src/renderer/app.js');
  const con = read('src/renderer/console.js');
  for (const k of ["['downloads', 'Téléchargements', 'down', 'view']", "else if (view === 'downloads') renderDownloads();", 'function renderDownloads', 'function paintDownloads', 'function steamClientRows', 'dl-badge', 'dlHistory', "S.view === 'downloads' ? [] : trayRows()", "call('installCancel', it.id)", 'onSteamQr']) assert.ok(app.includes(k), k);
  assert.ok(con.includes("['downloads', 'Téléchargements', 'down'") && con.includes("view === 'downloads'"), 'entrée « Téléchargements » du menu du bas');
  assert.ok(/1\.0\.2 \(demandé/.test(read('test/console-lock.js')), 'le changement de console.js est noté dans le verrou');
  assert.equal(crypto.createHash('sha1').update(fs.readFileSync(path.join(root, 'src/renderer/console.css'))).digest('hex'), require('./console-lock').css, 'console.css inchangé');
  const css = read('src/renderer/styles.css');
  for (const k of ['.dl-page{', '.dl-card{', '.qr-canvas{', '.conn-sub{']) assert.ok(css.includes(k), k);
  // pas de style de page de téléchargements ajouté aux fichiers réservés à la console
  assert.ok(!read('src/renderer/dock.css').includes('.dl-page'));
});

// ---------- 1.1.1 : ce que montre le journal du 18 décembre ----------

test('1.1.1 connexion par QR : l\'entrée standard d\'Aurelia reste ouverte (fermée, Aurelia abandonne : « stdin closed »), et « cancel » lui est écrit si on annule', async () => {
  const { st, aurelia } = fakeAurelia();
  const run = await aurelia.startQrLogin({});
  const child = st.spawns[0];
  assert.deepEqual(child.opts.stdio, ['pipe', 'pipe', 'pipe'], 'stdin n\'est plus « ignore »');
  assert.equal(child.stdin.ended, false, 'jamais fermée par Omni Gaming');
  assert.deepEqual(child.stdin.written, [], 'rien d\'écrit tant qu\'on n\'annule pas (surtout pas de mot de passe)');
  run.cancel();
  await run.done;
  assert.deepEqual(child.stdin.written, ['cancel\n']);
  assert.equal(child.killed, true);
});

test('1.1.1 état de la connexion : « pas connecté » (code 77) n\'est pas une erreur du journal ; une réponse sur plusieurs lignes est lue ; code 0 illisible = connecté, avec une ligne de journal sans valeurs', async () => {
  const mk = (res, logs) => sd.createAurelia({ resolveTool: async () => TOOL, configDir: 'C:\\c', exec: async () => res, fs: { mkdir: async () => {} }, platform: 'win32', log: m => logs.push(m) });
  let logs = [];
  assert.deepEqual(await mk({ code: 77, stdout: '', stderr: '' }, logs).status(), { loggedIn: false, account: '' });
  assert.deepEqual(await mk({ code: 77, stdout: JSON.stringify({ error: 'not logged in' }), stderr: '' }, logs).status(), { loggedIn: false, account: '' });
  assert.equal(logs.length, 0, 'code 77 : rien dans le journal');
  assert.deepEqual(await mk({ code: 0, stdout: JSON.stringify({ account_name: 'moi', steam_id: '7656' }, null, 2), stderr: '' }, logs).status(), { loggedIn: true, account: 'moi' }, 'JSON indenté sur plusieurs lignes');
  assert.equal(logs.length, 0);
  assert.deepEqual(await mk({ code: 0, stdout: 'Logged in as SecretName\n', stderr: '' }, logs).status(), { loggedIn: true, account: '' });
  assert.equal(logs.length, 1);
  assert.ok(!/SecretName/.test(logs[0]), 'le journal ne contient pas ce que dit Aurelia, seulement sa forme');
  logs = [];
  assert.deepEqual(await mk({ code: 0, stdout: JSON.stringify({ truc: 1, machin: 'x' }, null, 2), stderr: '' }, logs).status(), { loggedIn: true, account: '' });
  assert.match(logs[0], /truc, machin/);
  assert.ok(!/"x"/.test(logs[0]), 'noms des champs seulement');
  await assert.rejects(mk({ code: 2, stdout: '', stderr: 'boum' }, []).status(), /ne répond pas/);
});

test('1.1.1 anyJson : un JSON sur une ou plusieurs lignes, avec ou sans avertissements autour', () => {
  const { anyJson } = require('../src/core/exec');
  assert.deepEqual(anyJson('{"a":1}'), { a: 1 });
  assert.deepEqual(anyJson('{\n  "a": 1,\n  "b": [1, 2]\n}\n'), { a: 1, b: [1, 2] });
  assert.deepEqual(anyJson('warning: x\n{\n  "a": 1\n}\nfin'), { a: 1 });
  assert.deepEqual(anyJson('warning {x}\n{"a":2}'), { a: 2 }, 'accolades dans un avertissement : retombe sur la dernière ligne JSON');
  assert.deepEqual(anyJson('[1,2]'), [1, 2]);
  for (const x of ['', 'texte', null, undefined, '{pas du json', '12']) assert.equal(anyJson(x), undefined, String(x));
});

// ---------- 1.1.5 : identifiant et mot de passe tapés dans Omni ----------

test('mot de passe : donné seulement par la variable d\'environnement du programme de connexion, jamais sur la ligne de commande', async () => {
  const { st, aurelia } = fakeAurelia();
  const seen = [];
  const run = await aurelia.startPasswordLogin({ username: ' Joueur ', password: 'S3cret !é', code: '' }, { onGuard: g => seen.push(g), onWait: () => seen.push('wait') });
  const child = st.spawns[0];
  assert.deepEqual(child.args, ['login', '--json', '-u', 'Joueur']);
  assert.equal(child.opts.env.AURELIA_PASSWORD, 'S3cret !é');
  assert.equal(child.opts.env.AURELIA_NO_DAEMON, '1');
  assert.equal(JSON.stringify(child.args).includes('S3cret'), false);
  // Aurelia écrit ses événements sur la sortie d'erreur, le résultat sur la sortie normale.
  child.stderr.emit('data', jline({ event: 'awaiting_confirmation' }) + jline({ event: 'guard_required', type: 'device' }));
  assert.equal(run.sendCode('pas un code !'), false);
  assert.equal(run.sendCode('AB12C'), true);
  assert.equal(run.sendCode('AB12C'), false, 'le code n\'est demandé qu\'une fois');
  child.stdout.emit('data', jline({ logged_in: true, account: 'Joueur' }));
  child.emit('close', 0);
  assert.deepEqual(await run.done, { ok: true, account: 'Joueur' });
  assert.deepEqual(seen, ['wait', 'device']);
  assert.ok(child.stdin.written.join('').includes('AB12C\n'));
  // le programme suivant n'hérite pas du mot de passe
  await aurelia.status();
  assert.equal(st.execs.at(-1).env.AURELIA_PASSWORD, undefined);
});

test('mot de passe refusé par Steam : message en français, rien du mot de passe dans le journal', async () => {
  const logs = [];
  const { st, aurelia } = fakeAurelia({ log: m => logs.push(m) });
  const run = await aurelia.startPasswordLogin({ username: 'moi', password: 'motdepasse-faux' }, {});
  const child = st.spawns[0];
  child.stderr.emit('data', '2026-12-22T12:53:03Z ERROR Error while reading message error=InvalidHeader motdepasse-faux\n');
  child.stdout.emit('data', jline({ error: 'login failed: Remote returned an error code: InvalidPassword', type: 'auth' }));
  child.emit('close', 1);
  const r = await run.done;
  assert.equal(r.ok, false);
  assert.match(r.message, /refusé le nom de compte ou le mot de passe/);
  assert.equal(logs.join('\n').includes('motdepasse-faux'), false);
  assert.equal(sd.loginErrorText('RateLimitExceeded').includes('trop de tentatives'), true);
  assert.equal(sd.loginErrorText('autre chose'), '');
});

test('mot de passe : formulaire incomplet ou douteux refusé sans rien lancer ; code facultatif transmis avec -g', async () => {
  const { st, aurelia } = fakeAurelia();
  for (const form of [{}, { username: 'moi' }, { password: 'x' }, { username: '-x', password: 'x' }, { username: 'moi', password: 'a\nb' }, { username: 'moi', password: 'x', code: '; rm' }]) {
    await assert.rejects(aurelia.startPasswordLogin(form, {}), e => e.code === 'invalid');
  }
  assert.equal(st.spawns.length, 0);
  const run = await aurelia.startPasswordLogin({ username: 'moi', password: 'x', code: 'AB12C' }, {});
  assert.deepEqual(st.spawns[0].args, ['login', '--json', '-u', 'moi', '-g', 'AB12C']);
  run.cancel();
  assert.equal((await run.done).canceled, true);
});

test('service : connexion par mot de passe, puis code demandé à l\'écran', async () => {
  const { svc, state, fa } = await makeService();
  fa.st.loggedIn = false;
  const p = svc.steamDlPasswordLogin({ username: 'moi', password: 'secret-xyz', code: '' });
  await tick(20);
  const child = fa.st.spawns.find(c => c.args[0] === 'login');
  child.stderr.emit('data', jline({ event: 'guard_required', type: 'email' }));
  assert.equal(svc.steamDlGuardCode('AB12C').ok, true);
  fa.st.loggedIn = true;
  child.stdout.emit('data', jline({ logged_in: true, account: 'moi' }));
  child.emit('close', 0);
  const r = await p;
  assert.equal(r.ok, true);
  assert.equal(svc.steamDlBusy, false);
  assert.deepEqual(state.events.filter(e => e[0] === 'steamqr').map(e => e[1]), [{ state: 'password-start' }, { state: 'password-guard', guard: 'email' }]);
  assert.equal(JSON.stringify([state.events, svc.settings, svc.library]).includes('secret-xyz'), false);
  assert.equal((await svc.steamDlPasswordLogin({ username: 'moi', password: '' })).ok, false);
});

test('1.1.5 : Steam attend le téléphone et la personne tape un code : la connexion repart avec -g, le mot de passe toujours hors de la ligne de commande', async () => {
  const { st, aurelia } = fakeAurelia();
  const run = await aurelia.startPasswordLogin({ username: 'moi', password: 'S3cret !é' }, {});
  const first = st.spawns[0];
  first.stderr.emit('data', jline({ event: 'confirmation_methods', methods: ['device', 'device_confirmation'] }) + jline({ event: 'awaiting_confirmation' }));
  assert.equal(run.sendCode('AB12C'), true);
  await tick(20);
  const second = st.spawns.filter(c => c.args[0] === 'login')[1];
  assert.deepEqual(second.args, ['login', '--json', '-u', 'moi', '-g', 'AB12C']);
  assert.equal(second.opts.env.AURELIA_PASSWORD, 'S3cret !é');
  assert.equal(JSON.stringify(second.args).includes('S3cret'), false);
  first.emit('close', 1);   // le premier essai, arrêté, ne termine pas la connexion
  second.stderr.emit('data', jline({ event: 'confirmation_methods', methods: ['device', 'device_confirmation'] }));
  assert.equal(run.sendCode('ZZ99Z'), false, 'un seul code par essai');
  second.stdout.emit('data', jline({ logged_in: true, account: 'moi' }));
  second.emit('close', 0);
  assert.deepEqual(await run.done, { ok: true, account: 'moi' });
});

test('1.1.5 : code tapé avant qu\'Aurelia le demande : gardé puis donné à sa demande ; annuler termine la connexion', async () => {
  const { st, aurelia } = fakeAurelia();
  const run = await aurelia.startPasswordLogin({ username: 'moi', password: 'p' }, {});
  const child = st.spawns[0];
  assert.equal(run.sendCode('AB12C'), true);
  assert.equal(child.stdin.written.join('').includes('AB12C'), false);
  child.stderr.emit('data', jline({ event: 'confirmation_methods', methods: ['email'] }));
  child.stderr.emit('data', jline({ event: 'guard_required', type: 'email' }));
  assert.ok(child.stdin.written.join('').includes('AB12C\n'));
  assert.equal(st.spawns.filter(c => c.args[0] === 'login').length, 1);
  run.cancel();
  assert.equal((await run.done).canceled, true);
  assert.equal(run.sendCode('AB12C'), false);
});

test('1.1.5 : « daemon is shutting down » juste après la connexion : on réessaie, puis on se passe du programme de fond', async () => {
  const busy = { code: 2, stdout: JSON.stringify({ error: 'the aurelia daemon is shutting down; run the command again in a moment' }), stderr: '' };
  const ok = { code: 0, stdout: JSON.stringify({ account_name: 'moi' }), stderr: '' };
  for (const refusals of [2, 99]) {
    const envs = [];
    const exec = async (file, args, opts) => { envs.push(opts.env.AURELIA_NO_DAEMON); return (opts.env.AURELIA_NO_DAEMON || envs.length > refusals) ? ok : busy; };
    const aurelia = sd.createAurelia({ resolveTool: async () => TOOL, configDir: 'C:\\a', exec, fs: { async mkdir() {} }, log: () => {}, env: {}, platform: 'win32', sleep: async () => {} });
    assert.deepEqual(await aurelia.status(), { loggedIn: true, account: 'moi' });
    assert.equal(envs.length, refusals === 2 ? 3 : 5);
    assert.equal(envs.at(-1), refusals === 2 ? undefined : '1');
  }
});

test('1.1.5 : connexion réussie mais relecture impossible : Aurelia est crue', async () => {
  const { svc, fa } = await makeService();
  fa.st.loggedIn = false;
  const p = svc.steamDlPasswordLogin({ username: 'moi', password: 'p' });
  await tick(20);
  const child = fa.st.spawns.find(c => c.args[0] === 'login');
  svc.steamdl.aurelia.status = async () => { throw new Error('Aurelia : illisible'); };
  child.stdout.emit('data', jline({ logged_in: true, account: 'moi' }));
  child.emit('close', 0);
  const r = await p;
  assert.equal(r.ok, true, r.message);
  assert.equal(r.account, 'moi');
});

