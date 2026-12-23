'use strict';
// 0.39.0 : l'ergonomie. Aucun vrai Steam, aucun vrai réseau, aucune vraie fenêtre : tout est simulé.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { spawn } = require('child_process');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const steam = require('../src/core/steam');
const playsession = require('../src/core/playsession');
const procwatch = require('../src/core/procwatch');
const scan = require('../src/core/scan');
const { Vault, relOk, versionIdFor, isoFromId, nameOfId, NAME_RE, LEGACY_RE } = require('../src/core/saves/vault');
const { createGameWindow } = require('../src/core/gamewindow');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v039-'));
const rm = d => fs.rmSync(d, { recursive: true, force: true });

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0390-'));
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

// ---------- Succès Steam : progression en POST ----------

test('0.39.0 succès : la progression est demandée en POST (input_json), puis en champs à plat si Steam refuse la première forme', async () => {
  const calls = [];
  const SID = '76561198000000001';
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    if (!opts || opts.method !== 'POST') return { ok: false, status: 405, headers: { get: () => '' }, text: async () => 'This API must be called with a HTTP POST request', json: async () => ({}) };
    const form = new URLSearchParams(String(opts.body));
    if (form.get('input_json')) return { ok: false, status: 400, headers: { get: () => '' }, text: async () => '{"error":"mauvaise forme"}', json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ response: { achievement_progress: [{ appid: 10, unlocked: 3, total: 12 }] } }) };
  };
  const r = await steam.fetchAchievementsProgress({ accessToken: 'jeton-bidon', steamId: SID, appids: ['10'], fetchImpl });
  assert.deepStrictEqual(r.byApp, { '10': { unlocked: 3, total: 12 } });
  assert.strictEqual(calls.length, 2, 'forme officielle refusée (400) : une seule autre forme essayée');
  assert.ok(calls.every(c => c.opts.method === 'POST'));
  assert.ok(calls.every(c => !String(c.opts.body).includes('jeton-bidon')), 'le jeton est dans l\'adresse, jamais dans le corps');
});

// ---------- Jeux Xbox / Microsoft Store : le programme surveillé n'est plus « explorer.exe » ----------

test('0.39.0 suivi : un programme de lancement (explorer.exe…) n\'est jamais surveillé ; le vrai programme du jeu (MicrosoftGame.config) l\'est', () => {
  const xbox = { launcher: 'Xbox', exe: 'C:\\Windows\\explorer.exe', args: 'shell:AppsFolder\\X!Game', installPath: 'D:\\XboxGames\\Forza Horizon 5', watchExe: 'ForzaHorizon5.exe' };
  assert.deepStrictEqual(playsession.watchTarget(xbox), { exe: 'ForzaHorizon5.exe', dir: 'D:\\XboxGames\\Forza Horizon 5' });
  const sansExe = Object.assign({}, xbox, { watchExe: '' });
  assert.deepStrictEqual(playsession.watchTarget(sansExe), { exe: '', dir: 'D:\\XboxGames\\Forza Horizon 5' }, 'explorer.exe jamais surveillé : seul le dossier du jeu l\'est');
  assert.strictEqual(playsession.watchTarget({ launcher: 'Manuel', exe: 'C:\\Windows\\System32\\cmd.exe' }), null);
  assert.deepStrictEqual(playsession.watchTarget({ launcher: 'Manuel', exe: 'D:\\Jeux\\X\\x.exe' }), { exe: 'x.exe', dir: 'D:\\Jeux\\X' });
  for (const w of ['explorer.exe', 'CMD.EXE', 'powershell.exe', 'steam.exe', 'EpicGamesLauncher.exe', 'Battle.net.exe']) assert.strictEqual(playsession.isWrapper(w), true, w);
  for (const g of ['ForzaHorizon5.exe', 'Launcher.exe', 'game.exe']) assert.strictEqual(playsession.isWrapper(g), false, g);
  const cfg = scan.parseMicrosoftGameConfig('<Identity Name="Microsoft.624F8B84B80"/><ExecutableList><Executable Name="ForzaHorizon5.exe" Id="Game" TargetDeviceFamily="PC"/></ExecutableList>');
  assert.strictEqual(cfg.exeName, 'ForzaHorizon5.exe');
  assert.strictEqual(scan.parseMicrosoftGameConfig('<Identity Name="A"/><Executable Name="..\\..\\evil.exe;x" Id="G"/>').exeName, '', 'nom douteux : ignoré');
  assert.ok(read('src/core/library.js').includes("'watchExe'"), 'le champ est conservé dans la bibliothèque');
});

test('0.39.0 suivi : un jeu Xbox dont seul explorer.exe tourne est vu comme FERMÉ (avant : « jamais fini », Omni ne revenait pas)', async () => {
  const { svc } = await makeService({
    isProcessRunning: async name => name.toLowerCase() === 'explorer.exe',   // l'explorateur tourne toujours
    isPathRunning: async () => false
  });
  lib.upsert(svc.library, { title: 'Forza', launcher: 'Xbox', externalId: 'X.Forza', installed: true, installPath: 'D:\\XboxGames\\Forza Horizon 5', exe: 'C:\\Windows\\explorer.exe', args: 'shell:AppsFolder\\P!Game' });
  const g = svc.library.games[0];
  const target = playsession.watchTarget(g.sources[0]);
  assert.strictEqual(await svc._isRunning(target), false);
});

// ---------- Fenêtre : journal quand le jeu n'est jamais reconnu ----------

test('0.39.0 fenêtre : jeu jamais reconnu après avoir réduit Omni -> une ligne claire dans le journal, Omni n\'est pas ramené de force', () => {
  const logs = [];
  const state = { min: false, restored: 0 };
  const win = { isDestroyed: () => false, isMinimized: () => state.min, minimize: () => { state.min = true; }, restore: () => { state.min = false; state.restored++; }, show() {}, focus() {}, setAlwaysOnTop() {}, moveTop() {} };
  const timers = [];
  const gw = createGameWindow({ getWin: () => win, enabled: () => true, log: m => logs.push(m), setTimeout: fn => { timers.push(fn); return {}; }, clearTimeout: () => {} });
  gw.launched({ tracked: true });
  timers.shift()();                       // le délai passe : Omni se réduit
  assert.strictEqual(state.min, true);
  gw.onRunning([{ id: 'a', state: 'starting' }]);
  gw.onRunning([]);                       // « n'a pas démarré »
  assert.strictEqual(state.restored, 0, 'pas de retour forcé devant un jeu peut-être en cours');
  assert.ok(logs.some(l => /n'a pas été reconnu/.test(l)));
  gw.onRunning([]);
  assert.strictEqual(logs.filter(l => /n'a pas été reconnu/.test(l)).length, 1, 'dite une seule fois');
});

// ---------- Forcer la fermeture ----------

test('0.39.0 fermeture forcée (Windows) : le script cible le dossier ou le programme du jeu, jamais un programme de lancement', async () => {
  const calls = [];
  const exec = async (file, args) => { calls.push({ file, args }); return { code: 0, stdout: 'ForzaHorizon5.exe\r\ngamelaunchhelper.exe\r\n', stderr: '' }; };
  const r = await procwatch.killGame({ exe: 'ForzaHorizon5.exe', dir: 'D:\\XboxGames\\Forza Horizon 5' }, exec, 'win32');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.killed, 2);
  const script = Buffer.from(calls[0].args[calls[0].args.length - 1], 'base64').toString('utf16le');
  assert.match(script, /Stop-Process/);
  assert.match(script, /-notmatch \$w/, 'les programmes de lancement sont exclus');
  const b64 = s => Buffer.from(s, 'utf8').toString('base64');
  assert.ok(script.includes(b64('D:\\XboxGames\\Forza Horizon 5')) && script.includes(b64('ForzaHorizon5.exe')));
  assert.ok(script.includes(b64(playsession.WRAPPER_RE.source)));
  // trop large ou inconnu : refusé, aucune commande lancée
  calls.length = 0;
  const none = await procwatch.killGame({ exe: 'explorer.exe', dir: 'C:\\Jeux' }, exec, 'win32');
  assert.strictEqual(none.ok, false);
  assert.strictEqual(calls.length, 0);
  assert.strictEqual((await procwatch.killGame(null, exec, 'win32')).ok, false);
});

test('0.39.0 fermeture forcée (Linux) : SIGTERM puis SIGKILL seulement pour ce qui reste ; jamais Omni ni un autre dossier', { skip: process.platform !== 'linux' }, async () => {
  const root = tmp();
  try {
    const gameDir = path.join(root, 'jeux', 'steamapps', 'common', 'MonJeu');
    fs.mkdirSync(gameDir, { recursive: true });
    const exe = path.join(gameDir, 'jeu.sh');
    // un faux « jeu » qui ignore SIGTERM : il faudra le SIGKILL
    fs.writeFileSync(exe, '#!/bin/sh\ntrap "" TERM\nwhile true; do sleep 1; done\n', { mode: 0o755 });
    const other = spawn('sleep', ['30'], { stdio: 'ignore', detached: true });    // un autre programme, hors du dossier du jeu
    const child = spawn(exe, [], { cwd: gameDir, stdio: 'ignore', detached: true });
    await new Promise(r => setTimeout(r, 400));
    const sent = [];
    const kill = (pid, sig) => { sent.push([pid, sig]); process.kill(pid, sig); };
    const target = { posixDir: gameDir };
    const res = await procwatch.killGame(target, async () => ({ code: 1, stdout: '' }), 'linux', { kill, graceMs: 300 });
    assert.strictEqual(res.ok, true);
    assert.ok(res.killed >= 1);
    assert.ok(sent.some(([pid, sig]) => pid === child.pid && sig === 'SIGTERM'));
    assert.ok(sent.some(([pid, sig]) => pid === child.pid && sig === 'SIGKILL'), 'le jeu qui ignore SIGTERM reçoit SIGKILL');
    assert.ok(!sent.some(([pid]) => pid === other.pid || pid === process.pid), 'rien d\'autre n\'est touché');
    await new Promise(r => setTimeout(r, 200));
    let alive = true; try { process.kill(other.pid, 0); } catch (e) { alive = false; }
    assert.strictEqual(alive, true, 'l\'autre programme tourne toujours');
    try { process.kill(other.pid, 'SIGKILL'); } catch (e) { /* déjà fini */ }
    // dossier inconnu ou trop large : rien n'est fermé
    const bad = await procwatch.killGame({ posixDir: '/home/moi' }, async () => ({ code: 1, stdout: '' }), 'linux', { kill });
    assert.strictEqual(bad.ok, false);
  } finally { rm(root); }
});

test('0.39.0 fermeture forcée : le service ferme les programmes du jeu en cours, remet le suivi à zéro et dit combien', async () => {
  const killed = [];
  const { svc, events } = await makeService({ killGame: async t => { killed.push(t); return { ok: true, killed: 2 }; } });
  lib.upsert(svc.library, { title: 'Jeu', launcher: 'Manuel', exe: 'D:\\Jeux\\X\\x.exe', installed: true });
  const g = svc.library.games[0];
  svc._setRunning(g, g.sources[0], 'running');
  assert.deepStrictEqual(svc.runningList().map(r => r.id), [g.id]);
  assert.ok(!('target' in svc.runningList()[0]), 'la cible n\'est pas envoyée à l\'interface');
  const r = await svc.forceCloseGame(g.id);
  assert.strictEqual(r.ok, true);
  assert.match(r.message, /2 programmes/);
  assert.deepStrictEqual(killed[0], { exe: 'x.exe', dir: 'D:\\Jeux\\X' });
  assert.strictEqual(svc.runningList().length, 0);
  assert.ok(events.some(([c, p]) => c === 'game' && p.running.length === 0));
  const again = await svc.forceCloseGame(g.id);
  assert.strictEqual(again.ok, false, 'plus aucun jeu en cours');
});

// ---------- Sauvegardes : noms de dossiers lisibles ----------

test('0.39.0 sauvegardes : les versions se nomment « AAAA-MM-JJ HHhMMmSSs » (date puis heure), les anciens noms sont convertis', () => {
  const id = versionIdFor(new Date(2026, 11, 15, 14, 30, 5).getTime());
  assert.strictEqual(id, '2026-12-15 14h30m05s');
  assert.ok(NAME_RE.test(id));
  assert.ok(!/[<>:"/\\|?*]/.test(id), 'caractères permis dans un nom de dossier Windows');
  const legacy = 'v-2026-12-09T14-02-11-123Z';
  assert.ok(LEGACY_RE.test(legacy));
  assert.strictEqual(isoFromId(legacy), '2026-12-09T14:02:11.123Z');
  const local = nameOfId(legacy);
  assert.ok(NAME_RE.test(local));
  assert.strictEqual(Date.parse(isoFromId(local)), Math.floor(Date.parse(isoFromId(legacy)) / 1000) * 1000);
  assert.strictEqual(nameOfId('2026-12-15 14h30m05s'), '2026-12-15 14h30m05s');
  // classement : la plus ancienne en haut, la plus récente en bas, dans l'Explorateur
  const a = versionIdFor(new Date(2026, 0, 31, 23, 0, 0).getTime());
  const b = versionIdFor(new Date(2026, 1, 1, 8, 0, 0).getTime());
  assert.ok(a < b);
});

test('0.39.0 sauvegardes : les anciens dossiers de versions sont renommés sans toucher aux fichiers, puis restaurables ; une nouvelle sauvegarde prend le nouveau nom', async () => {
  const root = tmp();
  try {
    const base = path.join(root, 'pc', 'AppData');
    fs.mkdirSync(path.join(base, 'Jeu'), { recursive: true });
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'AAAA');
    const mk = () => new Vault({ dir: path.join(root, 'coffre'), now: () => Date.UTC(2026, 11, 9, 12, 0, 0) });
    const GAME = { key: 'jeu', title: 'Jeu' };
    const item = () => { const abs = path.join(base, 'Jeu', 'a.sav'); const st = fs.statSync(abs); return [{ ph: 'winAppData', rel: 'Jeu/a.sav', abs, size: st.size, mtimeMs: Math.round(st.mtimeMs) }]; };
    const v1 = mk();
    const r1 = await v1.backup(GAME, item(), { reason: 'manuel' });
    assert.strictEqual(r1.status, 'created');
    const gdir = v1.gameDir(GAME.key, GAME.title);
    // on fabrique l'état d'avant la 0.39 : on remet un ancien nom à cette version
    const legacy = 'v-2026-12-09T12-00-00-000Z';
    fs.renameSync(path.join(gdir, r1.versionId), path.join(gdir, legacy));
    const marker = path.join(gdir, legacy, 'files', 'winAppData', 'Jeu', 'a.sav');
    assert.strictEqual(fs.readFileSync(marker, 'utf8'), 'AAAA');

    const v2 = mk();                                  // « redémarrage » : une nouvelle session
    const games = await v2.games();
    assert.strictEqual(games.length, 1);
    const names = fs.readdirSync(gdir).filter(n => !n.endsWith('.json'));
    assert.ok(!names.some(n => LEGACY_RE.test(n)), 'plus aucun ancien nom : ' + names.join(','));
    assert.ok(names.some(n => NAME_RE.test(n)));
    assert.strictEqual(games[0].versions.length, 1);
    assert.strictEqual(games[0].versions[0].ok, true);
    assert.strictEqual(games[0].versions[0].createdAt, '2026-12-09T12:00:00.000Z', 'la date réelle ne bouge pas');
    const newId = games[0].versions[0].id;
    assert.strictEqual(fs.readFileSync(path.join(gdir, newId, 'files', 'winAppData', 'Jeu', 'a.sav'), 'utf8'), 'AAAA', 'contenu intact');
    assert.strictEqual((await v2.verify(gdir, newId)).ok, true);

    // le vrai fichier de jeu est modifié, puis on restaure sous le nouveau nom
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'ZZ');
    const rr = await v2.restore(gdir, { versionId: newId, resolveTarget: (ph, rel) => (relOk(ph, rel) ? path.join(base, ...rel.split('/')) : null) });
    assert.strictEqual(rr.ok, true);
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'a.sav'), 'utf8'), 'AAAA');
    // nouvelle sauvegarde : nouveau nom lisible, et le classement mêle bien ancien et nouveau
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'BBBB');
    const v3 = new Vault({ dir: path.join(root, 'coffre'), now: () => Date.UTC(2026, 11, 15, 13, 30, 5) });
    const r3 = await v3.backup(GAME, item(), { reason: 'manuel' });
    assert.ok(NAME_RE.test(r3.versionId), r3.versionId);
    const list = await v3.versions(gdir);
    assert.strictEqual(list[0].id, r3.versionId, 'la plus récente en premier');
    assert.strictEqual(list.length, 2);
  } finally { rm(root); }
});

test('0.39.0 sauvegardes : importer un coffre à l\'ancien format donne des noms lisibles ; le main accepte les deux formes d\'identifiant', async () => {
  const root = tmp();
  try {
    const src = path.join(root, 'ancien');
    const g = path.join(src, 'Jeu [abcd1234]');
    const legacy = 'v-2026-12-09T12-00-00-000Z';
    fs.mkdirSync(path.join(g, legacy, 'files', 'winAppData', 'Jeu'), { recursive: true });
    fs.writeFileSync(path.join(g, legacy, 'files', 'winAppData', 'Jeu', 'a.sav'), 'AAAA');
    const crypto = require('crypto');
    const sha = crypto.createHash('sha256').update('AAAA').digest('hex');
    const files = [{ ph: 'winAppData', rel: 'Jeu/a.sav', abs: 'x', size: 4, sha256: sha, mtimeMs: 1 }];
    fs.writeFileSync(path.join(g, legacy, 'version.json'), JSON.stringify({ format: 1, createdAt: '2026-12-09T12:00:00.000Z', files, totalBytes: 4, treeHash: 'h' }));
    fs.writeFileSync(path.join(g, 'game.json'), JSON.stringify({ format: 1, key: 'jeu', title: 'Jeu' }));
    const dst = path.join(root, 'neuf');
    const v = new Vault({ dir: dst, now: () => Date.UTC(2026, 11, 15, 12, 0, 0) });
    const res = await v.mergeInto(src, dst, {});
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.added, 1, JSON.stringify(res));
    const gd = fs.readdirSync(dst).map(n => path.join(dst, n))[0];
    const names = fs.readdirSync(gd).filter(n => NAME_RE.test(n) || LEGACY_RE.test(n));
    assert.strictEqual(names.length, 1);
    assert.ok(NAME_RE.test(names[0]), names[0]);
    const again = await v.mergeInto(src, dst, {});
    assert.strictEqual(again.added, 0, 'déjà importé : rien de plus');
  } finally { rm(root); }
  const main = read('src/main.js');
  const m = /const VERSION_ID = (\/.*\/);/.exec(main);
  const re = eval(m[1]);   // eslint-disable-line no-eval
  assert.ok(re.test('2026-12-15 14h30m05s') && re.test('v-2026-12-09T14-02-11-123Z') && !re.test('../x') && !re.test('2026-12-15 14h30m05s/../x'));
});

// ---------- Mises à jour : décompte de 3 s, annulation, raccourci Linux, relance ----------
const { EventEmitter } = require('events');
const { ExeUpdater } = require('../src/core/exeupdate');
const desktopentry = require('../src/core/desktopentry');

function fakeUpdater(latest) {
  const u = new EventEmitter();
  u.calls = [];
  const info = () => ({ version: latest, releaseNotes: '' });
  u.checkForUpdates = async () => { u.calls.push('check'); u.emit('update-available', info()); if (u.autoDownload) u.emit('update-downloaded', info()); return { updateInfo: info() }; };
  u.downloadUpdate = async () => { u.calls.push('download'); u.emit('update-downloaded', info()); };
  u.quitAndInstall = (a, b) => u.calls.push('install:' + a + ':' + b);
  return u;
}
function makeUp(deps, latest) {
  const u = fakeUpdater(latest || '0.39.0');
  const up = new ExeUpdater(Object.assign({ autoUpdater: u, isPackaged: true, platform: 'win32', installed: '0.38.2', log: () => {}, getAuto: () => true, restartMs: 40, getAutoRestart: () => true, canAutoRestart: () => true }, deps || {}));
  return { up, u };
}
const wait = ms => new Promise(r => setTimeout(r, ms));

test('0.39.0 mise à jour : version prête → décompte visible (restartIn), puis installation toute seule', async () => {
  const { up, u } = makeUp();
  await up.scheduledCheck();
  const st = up.snapshot();
  assert.strictEqual(st.phase, 'ready');
  assert.ok(st.restartIn > 0 && st.restartIn <= 40, 'décompte en cours : ' + st.restartIn);
  assert.ok(!u.calls.some(c => c.startsWith('install')), 'pas encore installée');
  await wait(90);
  assert.deepStrictEqual(u.calls.filter(c => c.startsWith('install')), ['install:true:true']);
  assert.strictEqual(up.snapshot().phase, 'installing');
  assert.strictEqual(up.snapshot().restartIn, 0);
});

test('0.39.0 mise à jour : « Annuler » arrête le décompte (rien n\'est installé, pas de nouveau décompte pour cette version) ; « Redémarrer » reste possible', async () => {
  const { up, u } = makeUp({ restartMs: 60 });
  await up.scheduledCheck();
  assert.ok(up.snapshot().restartIn > 0);
  const r = up.cancelRestart();
  assert.strictEqual(r.ok, true);
  assert.match(r.message, /quand tu fermeras Omni Gaming/);
  assert.strictEqual(up.snapshot().restartIn, 0);
  await wait(120);
  assert.ok(!u.calls.some(c => c.startsWith('install')), 'annulé : jamais installé tout seul');
  await up.scheduledCheck();   // une nouvelle recherche ne relance pas le décompte pour la même version
  assert.strictEqual(up.snapshot().restartIn, 0);
  assert.strictEqual(up.installNow().ok, true, 'le bouton « Redémarrer et installer » marche toujours');
});

test('0.39.0 mise à jour : pas de redémarrage automatique pendant une partie, avec le réglage coupé, ni en mode console ; elle s\'installe alors à la fermeture', async () => {
  for (const deps of [{ canAutoRestart: () => false }, { getAutoRestart: () => false }]) {
    const { up, u } = makeUp(deps);
    await up.scheduledCheck();
    assert.strictEqual(up.snapshot().phase, 'ready');
    assert.strictEqual(up.snapshot().restartIn, 0);
    await wait(90);
    assert.ok(!u.calls.some(c => c.startsWith('install')));
  }
  const { up: byDefault } = makeUp({ getAutoRestart: undefined, canAutoRestart: undefined });
  await byDefault.scheduledCheck();
  assert.strictEqual(byDefault.snapshot().restartIn, 0, 'sans réglage branché, rien ne redémarre tout seul');
});

test('0.39.0 mise à jour : « Télécharger et installer » passe aussi par le décompte ; une erreur ou « Redémarrer » l\'arrête', async () => {
  const { up, u } = makeUp({ getAuto: () => false });
  await up.scheduledCheck();
  assert.strictEqual(up.snapshot().phase, 'available');
  await up.stage({ install: true });
  assert.ok(up.snapshot().restartIn > 0);
  await wait(90);
  assert.strictEqual(u.calls.filter(c => c.startsWith('install')).length, 1);
  // l'installation lancée à la main efface le décompte
  const b = makeUp({ restartMs: 500 });
  await b.up.scheduledCheck();
  assert.ok(b.up.snapshot().restartIn > 0);
  b.up.installNow();
  assert.strictEqual(b.up.snapshot().restartIn, 0);
  await wait(30);
  assert.strictEqual(b.u.calls.filter(c => c.startsWith('install')).length, 1, 'une seule installation');
  // notification du système : seulement quand aucun décompte n'est en cours
  const seen = [];
  const n = makeUp({ onReady: v => seen.push(v), getAutoRestart: () => false });
  await n.up.scheduledCheck();
  assert.deepStrictEqual(seen, ['0.39.0']);
  const m = makeUp({ onReady: v => seen.push('x' + v) });
  await m.up.scheduledCheck();
  assert.deepStrictEqual(seen, ['0.39.0'], 'décompte en cours : pas de notification en plus');
});

test('0.39.0 mise à jour Linux : le raccourci suit l\'AppImage à chaque version, et les anciens noms redirigent vers le fichier actuel', () => {
  const files = new Map(), links = new Map();
  const dirs = new Set(['/h/A', '/h']);
  const x = {
    readFileSync: f => { if (!files.has(f)) throw new Error('ENOENT'); return files.get(f); },
    writeFileSync: (f, c) => files.set(f, c), mkdirSync() {}, existsSync: f => files.has(f) || links.has(f) || dirs.has(f),
    lstatSync: f => { if (links.has(f)) return { isSymbolicLink: () => true }; if (files.has(f)) return { isSymbolicLink: () => false }; throw new Error('ENOENT'); },
    readlinkSync: f => links.get(f), unlinkSync: f => links.delete(f), symlinkSync: (t, f) => links.set(f, t)
  };
  const A = v => '/h/A/OmniGaming-' + v + '-x86_64.AppImage';
  const run = v => { files.set(A(v), 'bin'); const p = desktopentry.plan({ env: { HOME: '/h' }, appImage: A(v) }); return { p, r: desktopentry.apply(p, true, x) }; };
  run('0.38.2');
  files.delete(A('0.38.2'));
  const s2 = run('0.39.0');
  assert.deepStrictEqual(s2.r.linked, [A('0.38.2')]);
  assert.strictEqual(links.get(A('0.38.2')), A('0.39.0'), 'l\'ancien nom épinglé retrouve Omni Gaming');
  assert.strictEqual(desktopentry.execPathOf(files.get(s2.p.file)), A('0.39.0'));
  files.delete(A('0.39.0'));
  run('0.40.0');
  assert.strictEqual(links.get(A('0.38.2')), A('0.40.0'), 'la chaîne reste valable : les anciens noms visent toujours le dernier fichier');
  assert.strictEqual(links.get(A('0.39.0')), A('0.40.0'));
  assert.deepStrictEqual(run('0.40.0').r, { changed: false, linked: [] }, 'rien à refaire au démarrage suivant');
  // un vrai fichier à l'ancien emplacement n'est jamais touché
  files.set(A('0.38.2'), 'vrai fichier'); links.delete(A('0.38.2'));
  run('0.40.0');
  assert.strictEqual(files.get(A('0.38.2')), 'vrai fichier');
  assert.ok(!links.has(A('0.38.2')));
  // chemins refusés : relatifs, pas .AppImage, retours à la ligne
  assert.deepStrictEqual(desktopentry.cleanHistory(['rel/x.AppImage', '/h/x.sh', '/h/a\nb.AppImage', '/h/ok.AppImage', '/h/ok.AppImage', '/h/cur.AppImage'], '/h/cur.AppImage'), ['/h/ok.AppImage']);
  const m = read('src/main.js');
  assert.match(m, /onAppImageMoved: dest =>/);
  assert.ok(read('src/core/exeupdate.js').includes("on('appimage-filename-updated'"));
});

test('0.39.0 relance après mise à jour : la nouvelle Omni attend l\'ancienne (verrou « une seule fenêtre ») au lieu de se fermer', () => {
  const m = read('src/main.js');
  assert.match(m, /APPIMAGE_SILENT_INSTALL === 'true'/);
  assert.match(m, /function waitForInstanceLock\(maxMs\)/);
  assert.match(m, /if \(app\.requestSingleInstanceLock\(\)\) \{\s*bootInstance\(\);\s*\} else if \(isUpdateRelaunch\(\)\) \{\s*waitForInstanceLock\(15000\)/);
  // un lancement normal en double se ferme toujours tout de suite
  assert.match(m, /\} else \{\s*app\.quit\(\);\s*\}/);
  assert.match(m, /action === 'cancel-restart'/);
  assert.match(m, /getAutoRestart: \(\) => !service \|\| service\.settings\.appAutoRestart !== false/);
  assert.match(m, /uiMode !== 'console'/);
});

// ---------- Bibliothèque : modes d'affichage, « Lancés récemment » ----------

test('0.39.0 bibliothèque : « Icônes » et « Liste » sont retirés ; les anciens réglages retombent sur Jaquettes / Panorama', async () => {
  for (const [old, now] of [['icones', 'jaquettes'], ['liste', 'liste'], ['tableau', 'tableau'], ['jaquettes', 'jaquettes'], ['details', 'details'], ['bizarre', 'details']]) {   // 1.0 : « Liste » et « Détail » (tableau) existent de nouveau
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0390vm-'));
    try {
      await fsp.writeFile(path.join(dir, 'settings.json'), JSON.stringify({ viewMode: old, viewModeV034: true }));
      const svc = new Service({
        libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
        settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
        fetchImpl: async () => { throw new Error('pas de réseau'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
        sleep: async () => {}, enrichDelayMs: 0, achDelayMs: 0, achAfterGameMs: -1, emit: () => {}, log: () => {}
      });
      await svc.init();
      assert.strictEqual(svc.settings.viewMode, now, old + ' → ' + now);
      // les réglages enregistrés par une ancienne fenêtre passent aussi
      await svc.saveSettings({ viewMode: 'liste' });
      assert.strictEqual(svc.settings.viewMode, 'liste');
      await svc.saveSettings({ viewMode: 'bizarre' });
      assert.strictEqual(svc.settings.viewMode, 'liste', 'une valeur inconnue est ignorée');
      await svc.saveSettings({ viewMode: 'icones' });
      assert.strictEqual(svc.settings.viewMode, 'jaquettes');
    } finally { rm(dir); }
  }
  const app = read('src/renderer/app.js');
  assert.ok(!/\['icones', 'Icônes'/.test(app));
  assert.match(app, /const LEGACY_VIEW = \{ icones: 'jaquettes' \}/);
});

test('0.39.0 bibliothèque : « Lancés récemment » : installés d\'abord, puis désinstallés ; chacun du plus récent au plus ancien', () => {
  const F = require('../src/shared/filter');
  const mk = (title, installed, last, added) => { const l = lib.emptyLibrary(); lib.upsert(l, { title, launcher: 'Steam', externalId: title, installed }, added || '2026-01-01T00:00:00.000Z'); const g = l.games[0]; if (last) g.lastLaunchedAt = last; return g; };
  const games = [
    mk('A désinstallé récent', false, '2026-12-14T10:00:00.000Z'),
    mk('B installé ancien', true, '2026-12-01T10:00:00.000Z'),
    mk('C installé récent', true, '2026-12-13T10:00:00.000Z'),
    mk('D désinstallé ancien', false, '2026-11-01T10:00:00.000Z'),
    mk('E installé jamais lancé', true, null)
  ];
  const out = F.apply(games, Object.assign(F.blankFilter(), { sort: 'played' })).map(g => g.title);
  assert.deepStrictEqual(out, ['C installé récent', 'B installé ancien', 'E installé jamais lancé', 'A désinstallé récent', 'D désinstallé ancien']);
  // cliquer sur « Jouer » met le jeu en tête tout de suite (date de lancement), la fin de partie ne fait que l'actualiser
  const before = games[1].lastLaunchedAt;
  games[1].lastLaunchedAt = '2026-12-15T09:00:00.000Z';
  assert.strictEqual(F.apply(games, Object.assign(F.blankFilter(), { sort: 'played' }))[0].title, 'B installé ancien');
  assert.ok(before < games[1].lastLaunchedAt);
});

test('0.39.0 panorama : bouton « Fiche du jeu » visible, images chargées en parallèle et préchargées pour les voisins', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /id: 'md-full'[^\n]*onclick: \(\) => openGame\(g\.id\)[^\n]*'Fiche du jeu'\)/);
  assert.match(app, /const early = urls\.slice\(0, 4\)\.map\(u => mdProbe\(u\)\)/);
  assert.match(app, /function mdPrefetchNeighbours\(g, box\)/);
  assert.ok(/mdPrefetchNeighbours\(g, box\);\s*\n\s*return;/.test(app) && /show\(found\);\s*\n\s*mdPrefetchNeighbours\(g, box\);/.test(app));
  assert.match(read('src/renderer/mosaique.css'), /\.md-fiche\{/);
});

// ---------- Steam Famille : bibliothèque partagée ----------

const ME = '76561198000000001', MOM = '76561198000000002', DAD = '76561198000000003';
function famFetch(state) {
  const json = (o, st) => ({ ok: (st || 200) < 400, status: st || 200, headers: { get: () => '' }, json: async () => o, text: async () => JSON.stringify(o) });
  return async (url) => {
    const u = new URL(url);
    state.calls.push(u.pathname + '?' + Array.from(u.searchParams.keys()).join(','));
    if (u.searchParams.get('access_token') !== 'jeton') return json({}, 401);
    if (u.pathname.includes('GetFamilyGroupForUser')) return json(state.group || { response: {} });
    if (u.pathname.includes('GetSharedLibraryApps')) return json(state.shared || { response: {} });
    return json({}, 404);
  };
}

test('0.39.0 Steam Famille : groupe puis jeux partagés (sans les siens ni les doublons) ; pas de groupe → rien ; jeton refusé → erreur claire', async () => {
  const st = { calls: [], group: { response: { family_groupid: '123456', family_group: { members: [{ steamid: ME }, { steamid: MOM }, { steamid: DAD }] } } },
    shared: { response: { apps: [{ appid: 220, name: 'Half-Life 2', owner_steamids: [MOM] }, { appid: 440, name: 'Team Fortress 2', owner_steamids: [DAD, MOM] }, { appid: 220, name: 'doublon', owner_steamids: [MOM] }, { appid: 'x', name: 'mauvais' }, { appid: 7, name: '' }, { appid: 9, name: 'À moi aussi', owner_steamids: [ME, MOM] }] } } };
  const r = await steam.fetchFamilyShared({ accessToken: 'jeton', steamId: ME, fetchImpl: famFetch(st) });
  assert.strictEqual(r.member, true);
  assert.deepStrictEqual(r.members, [MOM, DAD]);
  assert.deepStrictEqual(r.apps.map(a => [a.appid, a.name, a.owners]), [['220', 'Half-Life 2', [MOM]], ['440', 'Team Fortress 2', [DAD, MOM]], ['9', 'À moi aussi', [MOM]]]);
  assert.ok(st.calls[1].includes('family_groupid') && st.calls[1].includes('include_own'));
  const none = await steam.fetchFamilyShared({ accessToken: 'jeton', steamId: ME, fetchImpl: famFetch({ calls: [], group: { response: { is_not_member_of_any_group: true } } }) });
  assert.deepStrictEqual(none, { member: false, groupId: '', members: [], apps: [] });
  await assert.rejects(() => steam.fetchFamilyShared({ accessToken: 'mauvais', steamId: ME, fetchImpl: famFetch({ calls: [] }) }), /refusé la demande \(HTTP 401\)/);
  await assert.rejects(() => steam.fetchFamilyShared({ accessToken: '', steamId: ME, fetchImpl: famFetch({ calls: [] }) }), /Pas de jeton web/);
});

test('0.39.0 Steam Famille : la synchronisation ajoute les jeux partagés (non installés) avec leur propriétaire, sans toucher à ce qu\'on possède ni aux choix faits à la main', async () => {
  const st = { calls: [], group: { response: { family_groupid: '55', family_group: { members: [{ steamid: ME }, { steamid: MOM }] } } },
    shared: { response: { apps: [{ appid: 220, name: 'Half-Life 2', owner_steamids: [MOM] }, { appid: 10, name: 'Je le possède', owner_steamids: [MOM] }, { appid: 30, name: 'Choisi à la main', owner_steamids: [MOM] }] } } };
  const { svc, dir } = await makeService({ fetchImpl: famFetch(st) });
  try {
    const L = lib.emptyLibrary();
    lib.upsert(L, { title: 'Je le possède', launcher: 'Steam', externalId: '10', origin: 'owned', ownerId: ME }, '2026-12-01T00:00:00.000Z');
    lib.upsert(L, { title: 'Choisi à la main', launcher: 'Steam', externalId: '30', origin: 'owned', ownerId: ME }, '2026-12-01T00:00:00.000Z');
    L.games.find(g => g.title === 'Choisi à la main').sources[0].originManual = true;
    const owned = [{ appid: '10', name: 'Je le possède' }];
    Object.defineProperty(owned, 'webToken', { value: 'jeton', enumerable: false });
    const r = await svc._steamFamilyShared({ owned, ownedBy: 'connexion', me: ME, L, now: '2026-12-15T00:00:00.000Z' });
    assert.deepStrictEqual([r.count, r.added], [1, 1]);
    const F = require('../src/shared/filter');
    const hl = L.games.find(g => g.title === 'Half-Life 2');
    assert.strictEqual(F.isFamily(hl), true);
    assert.strictEqual(F.familyOwnerOf(hl), MOM);
    assert.strictEqual(hl.sources[0].installed === true, false, 'non installé : on le voit, on ne l\'a pas');
    assert.strictEqual(F.isFamily(L.games.find(g => g.title === 'Je le possède')), false);
    assert.strictEqual(F.isFamily(L.games.find(g => g.title === 'Choisi à la main')), false);
    // sans jeton (clé API, ou jeton indisponible) : une note claire, aucune requête
    st.calls.length = 0;
    const api = await svc._steamFamilyShared({ owned: [], ownedBy: 'api', me: ME, L, now: '2026-12-15T00:00:00.000Z' });
    assert.match(api.note, /clé API/);
    assert.strictEqual(st.calls.length, 0);
    // réglage coupé : le code de synchronisation ne l'appelle pas
    assert.match(read('src/core/service.js'), /this\.settings\.steamFamilyShared !== false && me/);
  } finally { rm(dir); }
});

test('0.39.0 Steam Famille : « Steam famille - Nom » dans les jaquettes, le Panorama, les lignes et les fiches', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /return 'Steam famille' \+ \(name \? ' - ' \+ name : ''\)/);
  assert.ok(/class: 'fam-line'[^\n]*familyLabel\(g\)/.test(app), 'jaquettes');
  assert.ok(/class: 'md-fam'[^\n]*familyLabel\(g\)/.test(app), 'Panorama');
  assert.ok(/class: 'lv-fam'[^\n]*familyLabel\(g\)/.test(app), 'lignes');
  assert.ok(/id: 'md-b-family' \}, familyLabel\(g\)/.test(app) && /id: 'badge-family'[^\n]*familyLabel\(g\)/.test(app), 'fiches');
});

// ---------- Element : micro, partage d'écran, notifications ----------

test('0.39.0 Element : micro (audio seulement), partage d\'écran et notifications pour ses pages et celles de Jitsi ; jamais la caméra ni un autre site', () => {
  const sv = require('../src/shop-view');
  const shops = require('../src/core/shops');
  const el = shops.findShop('element');
  const ok = (perm, url, types) => sv.socialAllowed(el, perm, url, types);
  assert.strictEqual(ok('media', 'https://app.element.io/', ['audio']), true);
  assert.strictEqual(ok('media', 'https://meet.element.io/room', ['audio']), true, 'appel de groupe (Jitsi) dans la page');
  assert.strictEqual(ok('media', 'https://app.element.io/', ['audio', 'video']), false, 'jamais la caméra');
  assert.strictEqual(ok('media', 'https://app.element.io/', ['video']), false);
  assert.strictEqual(ok('display-capture', 'https://app.element.io/'), true);
  assert.strictEqual(ok('notifications', 'https://app.element.io/'), true);
  assert.strictEqual(ok('speaker-selection', 'https://app.element.io/'), true);
  assert.strictEqual(ok('geolocation', 'https://app.element.io/'), false);
  assert.strictEqual(ok('notifications', 'https://pirate.example/', null), false, 'un autre site n\'a rien');
  assert.strictEqual(ok('media', 'https://element.io.pirate.example/', ['audio']), false, 'un faux sous-domaine non plus');
  assert.strictEqual(ok('media', 'http://app.element.io/', ['audio']), false, 'seulement https');
  // les autres pages sociales (chat Steam) n'ont toujours rien
  const chat = shops.findShop('soc-steam');
  assert.strictEqual(sv.socialAllowed(chat, 'media', 'https://steamcommunity.com/chat/', ['audio']), false);
  assert.strictEqual(sv.socialAllowed(chat, 'notifications', 'https://steamcommunity.com/chat/', null), false);
  // Discord garde son propre jeu de règles (interrupteurs de la page)
  const dc = shops.findShop('discord');
  assert.strictEqual(sv.discordAllowed({ mic: true, audio: true, screen: true }, dc, 'media', 'https://discord.com/app', ['audio']), true);
  assert.strictEqual(sv.discordAllowed({ mic: true, audio: true, screen: true }, dc, 'notifications', 'https://discord.com/app', null), false);
  const sh = read('src/shop-view.js');
  assert.match(sh, /function hasScreen\(id\)/);
  assert.match(sh, /keepsAlive\(id\)\) prefsWeb\.backgroundThrottling = false/);   // 1.0 : keepsAlive(id) = Discord ou Element
  assert.match(sh, /const keepsAlive = \(id\) => id === 'discord' \|\| id === 'element';/);
});

// ---------- Mode console : seulement ce qui était demandé ----------

test('0.39.0 mode console : Ctrl+F, survol à la souris, bouton « Trier » (mêmes tris que le bureau), bouton « Forcer la fermeture » — et la manette garde ses habitudes', () => {
  const con = read('src/renderer/console.js');
  const css = read('src/renderer/console.css');
  const app = read('src/renderer/app.js');
  assert.match(con, /\/\^f\$\/i\.test\(e\.key\)/, 'Ctrl+F');
  assert.match(con, /function hoverFocus\(t\)/);
  assert.match(con, /el\.classList\.contains\('r-tile'\)/, 'la ligne de jeux de l\'accueil ne fuit pas sous le curseur');
  assert.match(con, /isTyping\(a\)/, 'jamais pendant une saisie');
  assert.match(con, /function openSortMenu\(\)/);
  assert.match(con, /A\.SORTS/);
  assert.ok(/SORTS, doLaunch/.test(app), 'la liste des tris du bureau est donnée au mode console');
  assert.match(con, /id: 'c-leave-force'/);
  assert.match(css, /\.c-sortbtn/);
  // les touches de la manette n'ont pas changé : même table de boutons, même navigation
  assert.match(con, /const BTN = \{ 0: 'ok', 1: 'back', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 9: 'menu', 11: 'cursor', 16: 'menu', 17: 'touch', 12: 'up', 13: 'down', 14: 'left', 15: 'right' \};/);   // 1.1.2 : R3 et pavé tactile = curseur
  // le saut par lettre ne s'applique qu'au tri A → Z
  assert.match(con, /sortId\(\) === 'az' \? F\.apply\(S\.games, S\.filter\) : null/);
  // chaque tri du bureau est un tri que le filtre sait faire
  const F = require('../src/shared/filter');
  const ids = [...app.matchAll(/\['(played|az|long|release|releaseasc|added)', '/g)].map(m => m[1]);
  assert.strictEqual(new Set(ids).size, 6);
  const games = [
    { id: 'a', title: 'Zelda', addedAt: '2026-01-01', sources: [{ launcher: 'Steam', externalId: '1', installed: true, hours: 1, lastPlayed: '2026-12-01' }] },
    { id: 'b', title: 'Alan Wake', addedAt: '2026-03-01', sources: [{ launcher: 'Steam', externalId: '2', installed: true, hours: 9, lastPlayed: '2026-12-10' }] }
  ];
  for (const sort of ids) {
    const f = F.blankFilter(); f.sort = sort;
    const out = F.apply(games, f);
    assert.strictEqual(out.length, 2, sort);
  }
  const fa = F.blankFilter(); fa.sort = 'az';
  assert.deepStrictEqual(F.apply(games, fa).map(g => g.id), ['b', 'a']);
});

// ---------- Aide : chaque nom de bouton cité existe vraiment ----------

test('0.39.0 Aide : tout ce qui est écrit entre « » existe dans l\'application (aucun bouton imaginaire), la recherche trouve, les sections sont complètes', () => {
  const H = require('../src/shared/helpdata');
  const files = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|html)$/.test(e.name) && e.name !== 'helpdata.js') files.push(p); } };
  walk(path.join(ROOT, 'src'));
  const code = files.map(f => fs.readFileSync(f, 'utf8')).join('\n').replace(/\\'/g, '\'');
  const texts = [];
  for (const s of H.SECTIONS) texts.push(H.textOf(s));
  const quoted = new Set();
  for (const t of texts) for (const m of t.matchAll(/«\s*([^»]+?)\s*»/g)) quoted.add(m[1]);
  // phrases d'exemple ou renvois à un nom variable : ce ne sont pas des boutons
  const NOT_BUTTONS = new Set(['… est en cours', 'Connexion']);
  const missing = [...quoted].filter(q => !NOT_BUTTONS.has(q) && !code.includes(q));
  assert.deepStrictEqual(missing, [], 'cités dans l\'Aide mais absents de l\'application : ' + missing.join(' | '));
  assert.ok(code.includes('est en cours') && code.includes('Connexion '), 'les deux exceptions existent bel et bien (bandeau, lignes du journal)');
  assert.deepStrictEqual(H.SECTIONS.map(s => s.id), ['start', 'library', 'legend', 'play', 'console', 'data', 'faq']);
  for (const s of H.SECTIONS) assert.ok(H.textOf(s).length > 200, s.id);
  assert.ok(H.search('daltonisme').some(s => s.id === 'faq'));
  assert.ok(H.search('DALTONISME ').length >= 1, 'majuscules et espaces ignorés');
  assert.ok(H.search('Echap').length >= 1 && H.search('échap').length === H.search('echap').length, 'accents ignorés');
  assert.strictEqual(H.search('').length, H.SECTIONS.length);
  assert.strictEqual(H.search('zzzzqqqq').length, 0);
  // ce que l'Aide promet pour la Steam Famille et les affichages correspond au code
  const help = texts.join('\n');
  assert.ok(!/Icônes?»|« ?Liste ?»/.test(help), 'les affichages retirés ne sont plus cités');
  assert.ok(/Ctrl \+ F/.test(help));
  assert.ok(code.includes('Inclure les jeux de la Steam Famille') && help.includes('Inclure les jeux de la Steam Famille'));
});

// ---------- Accessibilité ----------

test('0.39.0 accessibilité : réglages nettoyés, classes posées, matrices de couleur valides ; l\'achromatopsie ajoute la lettre des launchers', () => {
  const A = require('../src/shared/a11y');
  assert.deepStrictEqual(A.clean(null), A.DEFAULTS);
  assert.deepStrictEqual(A.clean({ font: 'n\'importe quoi', spacing: 42, color: 'rouge', contrast: 'oui' }), A.DEFAULTS, 'valeurs fantaisistes : retour aux valeurs de départ');
  assert.strictEqual(A.DEFAULTS.nocolor, true, '0.40 : « Ne pas compter sur la couleur » est activé par défaut');
  assert.deepStrictEqual(A.classesOf(A.DEFAULTS), ['a11y-nocolor'], 'seule la lettre des launchers est active au départ');
  assert.strictEqual(A.clean({ nocolor: false }).nocolor, false, 'un choix enregistré « décoché » est respecté');
  assert.strictEqual(A.clean({}).nocolor, true, 'jamais réglé : activé');
  const all = A.classesOf({ font: 'dyslexic', spacing: 'wide', color: 'deutan', nocolor: true, contrast: true, focus: true, calm: true, targets: true });
  assert.ok(all.length >= 8 && all.every(c => c.startsWith('a11y-')), all.join(' '));
  const mono = A.classesOf({ color: 'mono' });
  assert.ok(mono.includes('a11y-cvd-mono') && mono.includes('a11y-nocolor'), mono.join(' '));
  for (const kind of ['protan', 'deutan', 'tritan']) {
    const v = A.filterValues(kind).trim().split(/\s+/).map(Number);
    assert.strictEqual(v.length, 20, kind);
    assert.ok(v.every(Number.isFinite), kind);
    // chaque ligne RVB de la matrice garde le blanc blanc (la somme des 3 coefficients vaut 1) : aucune dominante de couleur
    for (let r = 0; r < 3; r++) assert.ok(Math.abs(v[r * 5] + v[r * 5 + 1] + v[r * 5 + 2] - 1) < 0.02, kind + ' ligne ' + r);
  }
  const css = read('src/renderer/styles.css');
  for (const c of ['a11y-font-dyslexic', 'a11y-sp-wide', 'a11y-cvd-mono', 'a11y-nocolor', 'a11y-contrast', 'a11y-focus', 'a11y-calm', 'a11y-targets']) assert.ok(css.includes(c), c);
  assert.ok(/applyA11y\(\);?/.test(read('src/renderer/app.js')));
});

// ---------- Options : onglets, recherche, aide ----------

test('0.39.0 Options : onglets Accessibilité et Aide, recherche d\'un réglage, « ? » du mode console, bouton « Forcer la fermeture »', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /\['acces', 'Accessibilité'/);
  assert.match(app, /\['aide', 'Aide'/);
  assert.ok(app.indexOf("['aide', 'Aide'") > app.indexOf("['donnees', 'Données'"), 'Aide est le dernier onglet');
  assert.match(app, /Rechercher un réglage/);
  assert.match(app, /id="btn-console-help"|btn-console-help/);
  assert.match(read('src/renderer/index.html'), /id="btn-console-help"/);
  assert.match(app, /S\.optsTab = 'aide'/);
  assert.match(app, /id: 'btn-force-close'/);
  assert.match(app, /s-steamfamily/);
  const html = read('src/renderer/index.html');
  assert.ok(html.includes('shared/helpdata.js') && html.includes('shared/a11y.js'), 'les deux modules sont chargés par la page');
  // le pont : toutes les actions utilisées existent des deux côtés
  const pre = read('src/preload.js'), main = read('src/main.js');
  for (const n of ['forceCloseGame']) { assert.ok(pre.includes("'" + n + "'"), 'preload : ' + n); assert.ok(main.includes("on('" + n + "'"), 'main : ' + n); }   // 0.40 : « previewUiScale » (Voir en direct) supprimé
});

test('0.39.0 réglages : « Steam Famille » et « redémarrage automatique » sont des interrupteurs enregistrés (vrai par défaut, un non-booléen est ignoré)', async () => {
  const { svc } = await makeService();
  assert.strictEqual(svc.settings.steamFamilyShared, true);
  assert.strictEqual(svc.settings.appAutoRestart, true);
  await svc.saveSettings({ steamFamilyShared: false, appAutoRestart: false });
  assert.strictEqual(svc.settings.steamFamilyShared, false);
  assert.strictEqual(svc.settings.appAutoRestart, false);
  await svc.saveSettings({ steamFamilyShared: 'oui', appAutoRestart: 3 });
  assert.strictEqual(svc.settings.steamFamilyShared, false, 'valeur absurde ignorée');
  assert.strictEqual(svc.settings.appAutoRestart, false);
  const a = await svc.saveSettings({ a11y: { color: 'tritan', calm: true } });
  assert.strictEqual(svc.settings.a11y.color, 'tritan');
  await svc.saveSettings({ a11y: { font: 'nimportequoi' } });
  assert.strictEqual(svc.settings.a11y.font, 'default');
  assert.strictEqual(svc.settings.a11y.color, 'tritan', 'un réglage envoyé seul ne remet pas les autres à zéro');
  void a;
});

// ---------- Version, notes, documents ----------

test('0.39.0 version : package.json, notes de version, nouveautés, LISEZ-MOI (double BOM + CRLF) et guide Linux à la même version', () => {
  assert.match(pkg.version, /^(0\.(39|40)|[1-9]\d*\.\d+)\.\d+$/);   // 0.40.0 : la version a avancé ; les notes de la 0.39.0 restent dans les documents
  assert.match(read('docs/historique-des-versions.md'), /^## Omni Gaming 0\.39\.0\r?\n/m);
  assert.ok(read('docs/historique-des-versions.md').includes('## Omni Gaming 0.39.0'), 'la 0.39.0 reste dans l\'historique (le pop-up ne montre plus que la version en cours)');
  const raw = fs.readFileSync(path.join(ROOT, 'LISEZ-MOI.txt'));
  assert.deepStrictEqual([...raw.slice(0, 6)], [0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf], 'double BOM d\'origine conservé');
  const txt = raw.toString('utf8');
  assert.ok(/version \d+\.\d+\.\d+/.test(txt.slice(0, 200)) && txt.includes('NOUVEAUTÉS DE LA 0.39.0'));
  assert.ok(!/[^\r]\n/.test(txt), 'LISEZ-MOI.txt : fins de ligne CRLF partout');
  const guide = read('linux/GUIDE-LINUX-NIXOS.txt');
  assert.ok(/\d+\.\d+\.\d+/.test(guide.split('\n').slice(0, 8).join('\n')) && guide.includes('NOUVEAUTÉS DE LA 0.39.0'));
  assert.ok(!/\r/.test(guide), 'guide Linux : fins de ligne LF');
  for (const f of ['scripts/publier-release.sh', 'scripts/completer-brouillon.sh', 'linux/construire-appimage.sh', 'linux/demarrer.sh', 'linux/lancer-appimage.sh', 'linux/lancer-nixos.sh']) {
    if (fs.existsSync(path.join(ROOT, f))) assert.ok(!/\r/.test(read(f)), f + ' : LF');
  }
  for (const f of ['Demarrer.bat', 'windows/Creer-exe.bat', 'windows/verifier-node.bat']) {
    const b = fs.readFileSync(path.join(ROOT, f));
    assert.ok(![...b].some(c => c > 127), f + ' : ASCII seulement');
    assert.ok(!/[^\r]\n/.test(b.toString('latin1')), f + ' : CRLF');
  }
});
