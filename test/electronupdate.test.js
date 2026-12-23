'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { ElectronUpdater, parseVersion, compareVersions, plan } = require('../src/core/electronupdate');

const TAGS = { latest: '46.1.0', '46-x-y': '46.1.0', '45-x-y': '45.6.0', '44-x-y': '44.12.0', beta: '47.0.0-beta.1', alpha: '47.0.0-alpha.3' };

async function makeUpdater(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-el-'));
  await fsp.mkdir(path.join(dir, 'node_modules', 'electron'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'node_modules', 'electron', 'package.json'), '{}');
  const logs = [];
  const u = new ElectronUpdater(Object.assign({
    appDir: dir, installed: '45.5.0', chrome: '156.0.8078.109', isPackaged: false,
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify(TAGS) }),
    log: m => logs.push(m)
  }, extra || {}));
  return { u, dir, logs };
}

test('versions : seules les versions stables sont comprises, comparaison numérique', () => {
  assert.deepStrictEqual(parseVersion('45.6.0'), [45, 6, 0]);
  assert.strictEqual(parseVersion('47.0.0-beta.1'), null);
  assert.strictEqual(parseVersion('45.6.0 & del *'), null);
  assert.strictEqual(parseVersion(''), null);
  assert.strictEqual(compareVersions('45.10.0', '45.9.9'), 1, 'pas de comparaison alphabétique');
  assert.strictEqual(compareVersions('45.5.0', '45.5.0'), 0);
  assert.strictEqual(compareVersions('44.12.0', '45.0.0'), -1);
});

test('plan : on propose la même série, jamais une série plus récente', () => {
  const p = plan('45.5.0', TAGS);
  assert.strictEqual(p.sameMajor, '45.6.0');
  assert.strictEqual(p.latest, '46.1.0');
  assert.strictEqual(p.newerMajor, 46);
  const ok = plan('45.6.0', TAGS);
  assert.strictEqual(ok.sameMajor, null, 'déjà à jour dans la série');
  const last = plan('46.1.0', TAGS);
  assert.strictEqual(last.newerMajor, null);
  assert.strictEqual(plan('45.5.0', { latest: '45.5.0-beta.2', '45-x-y': '45.9.0-beta.1' }).sameMajor, null, 'une préversion n\'est jamais proposée');
  assert.strictEqual(plan('n/a', TAGS).sameMajor, null);
});

test('vérification : état, versions installées et mise à jour disponible', async () => {
  const { u } = await makeUpdater();
  const before = await u.status();
  assert.strictEqual(before.supported, true);
  assert.strictEqual(before.checked, false);
  assert.strictEqual(before.installed, '45.5.0');
  assert.strictEqual(before.chrome, '156.0.8078.109');
  const st = await u.check(1000);
  assert.strictEqual(st.available, '45.6.0');
  assert.strictEqual(st.newerMajor, 46);
  assert.strictEqual(st.checkedAt, 1000);
  assert.strictEqual(st.lastError, '');
});

test('vérification : une erreur réseau est dite en clair et ne casse rien', async () => {
  const { u, logs } = await makeUpdater({ fetchImpl: async () => { throw new Error('hors ligne'); } });
  const st = await u.check();
  assert.match(st.lastError, /hors ligne/);
  assert.strictEqual(st.available, null);
  assert.ok(logs.some(l => /Electron/.test(l)));
  const bad = await makeUpdater({ fetchImpl: async () => ({ ok: true, status: 200, text: async () => '[1,2]' }) });
  assert.match((await bad.u.check()).lastError, /inattendue/);
  const big = await makeUpdater({ fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'x'.repeat(300 * 1024) }) });
  assert.match((await big.u.check()).lastError, /trop grande/);
});

test('préparation : écrit seulement un numéro de version valide, plus récent, de la même série', async () => {
  const { u, dir } = await makeUpdater();
  assert.strictEqual((await u.schedule('46.1.0')).ok, false, 'autre série refusée');
  assert.strictEqual((await u.schedule('45.5.0')).ok, false, 'déjà installée');
  assert.strictEqual((await u.schedule('45.4.0')).ok, false, 'plus ancienne');
  assert.strictEqual((await u.schedule('45.6.0 & calc')).ok, false, 'texte non numérique refusé');
  assert.strictEqual((await u.schedule('45.7.0-beta.1')).ok, false);
  await assert.rejects(fsp.readFile(path.join(dir, 'maj-electron.txt')), 'rien n\'a été écrit');
  const r = await u.schedule('45.6.0');
  assert.strictEqual(r.ok, true);
  assert.strictEqual((await fsp.readFile(path.join(dir, 'maj-electron.txt'), 'utf8')).trim(), '45.6.0');
  assert.strictEqual((await u.status()).pending, '45.6.0');
  await u.cancel();
  assert.strictEqual((await u.status()).pending, null);
});

test('repère périmé ou abîmé : il est effacé tout seul', async () => {
  const { u, dir } = await makeUpdater();
  await fsp.writeFile(path.join(dir, 'maj-electron.txt'), '45.5.0\n');   // déjà installée (mise à jour faite)
  assert.strictEqual((await u.status()).pending, null);
  await assert.rejects(fsp.readFile(path.join(dir, 'maj-electron.txt')));
  await fsp.writeFile(path.join(dir, 'maj-electron.txt'), 'n\'importe quoi & del');
  assert.strictEqual((await u.status()).pending, null);
  await assert.rejects(fsp.readFile(path.join(dir, 'maj-electron.txt')));
});

test('installation non prévue (exe empaqueté ou sans node_modules) : rien n\'est préparé', async () => {
  const packaged = await makeUpdater({ isPackaged: true });
  assert.strictEqual((await packaged.u.status()).supported, false);
  assert.strictEqual((await packaged.u.schedule('45.6.0')).ok, false);
  const bare = await makeUpdater({ exists: () => false });
  assert.strictEqual((await bare.u.status()).supported, false);
  assert.strictEqual((await bare.u.schedule('45.6.0')).ok, false);
  assert.strictEqual(await packaged.u.autoCheck(), null);
});

test('automatique : option cochée = la mise à jour est préparée ; décochée = aucune vérification', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, status: 200, text: async () => JSON.stringify(TAGS) }; };
  const off = await makeUpdater({ fetchImpl, getAuto: () => false });
  assert.strictEqual(await off.u.autoCheck(), null);
  assert.strictEqual(calls, 0, 'aucune requête en arrière-plan sans l\'option');
  const on = await makeUpdater({ fetchImpl, getAuto: () => true });
  const st = await on.u.autoCheck();
  assert.strictEqual(calls, 1);
  assert.strictEqual(st.pending, '45.6.0');
  assert.ok(on.logs.some(l => /automatique/.test(l)));
  await on.u.autoCheck();
  assert.strictEqual((await fsp.readFile(path.join(on.dir, 'maj-electron.txt'), 'utf8')).trim(), '45.6.0', 'inchangé au second passage');
  // à jour : rien à préparer
  const uptodate = await makeUpdater({ fetchImpl, getAuto: () => true, installed: '45.6.0' });
  assert.strictEqual((await uptodate.u.autoCheck()).pending, null);
});

test('Demarrer.bat : applique le repère, vérifie le numéro, revient en arrière si l\'installation échoue', async () => {
  const fs = require('fs');
  const buf = fs.readFileSync(path.join(__dirname, '..', 'Demarrer.bat'));
  assert.ok(buf.every(b => b < 128), 'ASCII seulement (sinon l\'invite de commandes Windows affiche des symboles)');
  const bat = buf.toString('ascii');
  assert.ok(!/[^\r]\n/.test(bat), 'fins de ligne Windows (CRLF)');
  assert.match(bat, /if exist "maj-electron\.txt" call :maj_electron/);
  assert.match(bat, /findstr \/r \/x "\[0-9\]\[0-9\]\*\\\.\[0-9\]\[0-9\]\*\\\.\[0-9\]\[0-9\]\*"/, 'le numéro est validé avant d\'être utilisé');
  assert.match(bat, /npm install electron@%EV% --no-save/);
  assert.match(bat, /echoue[\s\S]*npm install --no-audit --no-fund/, 'repli sur la version précédente');
  assert.ok(bat.indexOf('del "maj-electron.txt"') < bat.indexOf('npm install electron@'), 'le repère est effacé avant l\'installation : pas de boucle');
  assert.ok(bat.indexOf('\r\n:maj_electron\r\n') > bat.indexOf('call npm start'), 'la fonction est définie après le démarrage normal');
});

// ----- 0.23 : Electron téléchargé à l'avance, pendant que l'application tourne -----

test('préparation à l\'avance : npm télécharge dans maj-electron-prep ; le repère n\'est écrit que si tout est en place', async () => {
  const fs = require('fs');
  const runs = [];
  const run = async (cmd, args, o) => {
    runs.push([cmd, args, o && o.cwd]);
    const prep = path.join(o.cwd, 'node_modules', 'electron');
    fs.mkdirSync(prep, { recursive: true });
    fs.writeFileSync(path.join(prep, 'package.json'), JSON.stringify({ version: '45.6.0' }));
    fs.writeFileSync(path.join(prep, 'path.txt'), 'electron.exe');
    return { code: 0, out: '' };
  };
  const { u, dir } = await makeUpdater({ run, getAuto: () => true });
  const st = await u.autoCheck();
  assert.strictEqual(runs.length, 1);
  assert.strictEqual(runs[0][0], 'npm');
  assert.ok(runs[0][1].includes('electron@45.6.0') && runs[0][1].includes('--no-save'));
  assert.ok(runs[0][1].some(a => /maj-electron-prep/.test(a)), 'dossier à part, pas node_modules en service');
  assert.strictEqual(st.pending, '45.6.0');
  assert.strictEqual((await fsp.readFile(path.join(dir, 'maj-electron.txt'), 'utf8')).trim(), '45.6.0');
  assert.strictEqual(await u.prepared('45.6.0'), true);
  assert.strictEqual(await u.prepared('45.7.0'), false);
  // déjà prêt : pas de second téléchargement
  await u.prepare('45.6.0');
  assert.strictEqual(runs.length, 1);
});

test('préparation à l\'avance : échec de npm → rien n\'est programmé, dossier nettoyé, message clair, nouvel essai possible', async () => {
  const fs = require('fs');
  const run = async (cmd, args, o) => { fs.writeFileSync(path.join(o.cwd, 'reste.tmp'), 'x'); return { code: 1, out: 'ECONNRESET' }; };
  const { u, dir } = await makeUpdater({ run, getAuto: () => true });
  const st = await u.autoCheck();
  assert.strictEqual(st.pending, null);
  assert.ok(!fs.existsSync(path.join(dir, 'maj-electron.txt')));
  assert.ok(!fs.existsSync(path.join(dir, 'maj-electron-prep')), 'dossier de préparation nettoyé');
  const r = await u.prepare('45.6.0');
  assert.strictEqual(r.ok, false);
  assert.ok(/Nouvel essai/.test(r.message), r.message);
  // npm « réussit » mais n'a rien posé : refusé aussi
  const empty = await makeUpdater({ run: async () => ({ code: 0, out: '' }) });
  assert.strictEqual((await empty.u.prepare('45.6.0')).ok, false);
});

test('préparation à l\'avance : versions refusées avant toute commande', async () => {
  let n = 0;
  const { u } = await makeUpdater({ run: async () => { n++; return { code: 0, out: '' }; } });
  for (const v of ['46.1.0', '45.5.0', '45.4.0', '45.6.0 & calc', '45.7.0-beta.1', '']) assert.strictEqual((await u.prepare(v)).ok, false, v);
  assert.strictEqual(n, 0);
});

test('sans commande injectée (ou chemin douteux) : repli sur l\'installation au prochain lancement, comme avant', async () => {
  const { u, dir } = await makeUpdater();
  const r = await u.prepare('45.6.0');
  assert.strictEqual(r.ok, true);
  assert.strictEqual((await fsp.readFile(path.join(dir, 'maj-electron.txt'), 'utf8')).trim(), '45.6.0');
});

test('Demarrer.bat : mise en place rapide d\'Electron déjà prêt, avec retour arrière ; mise à jour d\'Omni avec copie de sécurité', async () => {
  const fs = require('fs');
  const buf = fs.readFileSync(path.join(__dirname, '..', 'Demarrer.bat'));
  assert.ok(buf.every(b => b < 128), 'ASCII seulement');
  const bat = buf.toString('ascii');
  assert.ok(!/[^\r]\n/.test(bat), 'fins de ligne Windows (CRLF)');
  // Omni
  assert.match(bat, /if exist "maj-omni\\pret\.txt" call :maj_omni/);
  assert.ok(bat.indexOf('call :maj_omni') < bat.indexOf('call :maj_electron'), 'Omni d\'abord, puis Electron');
  assert.ok(bat.indexOf('call :maj_omni') < bat.indexOf('call npm start'));
  assert.match(bat, /del "maj-omni\\pret\.txt"[\s\S]*robocopy "maj-omni\\%OV%"/, 'repère effacé avant la copie : pas de boucle');
  assert.match(bat, /robocopy "\." "maj-omni\\precedent" \/E \/XD node_modules maj-omni/, 'copie de sécurité du code, sans node_modules');
  assert.match(bat, /\/XF Demarrer\.bat/, 'Demarrer.bat n\'est pas remplacé pendant qu\'il s\'exécute');
  assert.match(bat, /\/XD node_modules maj-omni maj-electron-prep/, 'ni node_modules, ni les dossiers de préparation ne sont écrasés');
  assert.match(bat, /if errorlevel 8 goto :maj_omni_retour/, 'robocopy : code 8 et plus = échec');
  assert.match(bat, /:maj_omni_retour[\s\S]*robocopy "maj-omni\\precedent" "\."/, 'retour à la version précédente');
  assert.match(bat, /findstr \/r \/x[\s\S]*if not exist "maj-omni\\%OV%\\package\.json" exit \/b 0/, 'numéro validé, dossier présent');
  // Electron prêt à l'avance
  assert.match(bat, /if not exist "maj-electron-prep\\node_modules\\electron\\path\.txt" goto :maj_electron_npm/);
  assert.match(bat, /move "node_modules\\electron" "node_modules\\electron\.old"/);
  assert.match(bat, /:maj_electron_retour[\s\S]*move "node_modules\\electron\.old" "node_modules\\electron"/, 'retour arrière si le moteur ne démarre pas');
  assert.match(bat, /:maj_electron_npm[\s\S]*npm install electron@%EV% --no-save/, 'repli : installation classique');
  // chaque étiquette appelée existe
  for (const m of bat.matchAll(/goto :(\w+)/g)) if (m[1] !== 'eof') assert.ok(bat.includes('\r\n:' + m[1] + '\r\n'), 'étiquette manquante : ' + m[1]);
});

test('1.1.1 : npm réussit mais n\'a pas téléchargé le moteur (path.txt absent) : Omni lance lui-même install.js ; sinon le message dit la vraie raison', async () => {
  const fs = require('fs');
  const put = (o, v) => {
    const d = path.join(o.cwd.endsWith('electron') ? path.dirname(path.dirname(o.cwd)) : o.cwd, 'node_modules', 'electron');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ version: v }));
    return d;
  };
  // 1) npm pose le paquet sans moteur ; « node install.js » écrit path.txt
  const calls = [];
  const run = async (cmd, args, o) => {
    calls.push(cmd);
    if (cmd === 'npm') { put(o, '45.6.0'); return { code: 0, out: 'added 13 packages in 3s' }; }
    if (cmd === 'node') { fs.writeFileSync(path.join(o.cwd, 'path.txt'), 'dist/electron.exe'); return { code: 0, out: '' }; }
    return { code: 1, out: '' };
  };
  const a = await makeUpdater({ run });
  const ra = await a.u.prepare('45.6.0');
  assert.strictEqual(ra.ok, true, ra.message);
  assert.deepStrictEqual(calls, ['npm', 'node']);
  // 2) le moteur ne vient pas même après install.js : la raison exacte est donnée (pas « npm a échoué »)
  const b = await makeUpdater({ run: async (cmd, args, o) => { if (cmd === 'npm') { put(o, '45.6.0'); return { code: 0, out: 'added 13 packages in 3s' }; } return { code: 0, out: '' }; } });
  const rb = await b.u.prepare('45.6.0');
  assert.strictEqual(rb.ok, false);
  assert.ok(/path\.txt absent/.test(rb.message) && !/npm a échoué/.test(rb.message), rb.message);
  // 3) mauvaise version posée
  const c = await makeUpdater({ run: async (cmd, args, o) => { put(o, '45.5.9'); return { code: 0, out: '' }; } });
  const rc = await c.u.prepare('45.6.0');
  assert.ok(/45\.5\.9 au lieu de 45\.6\.0/.test(rc.message), rc.message);
  // 4) npm lui-même échoue : on le dit avec son code
  const d = await makeUpdater({ run: async () => ({ code: 1, out: 'ECONNRESET' }) });
  assert.ok(/npm a échoué \(code 1\)/.test((await d.u.prepare('45.6.0')).message));
});
