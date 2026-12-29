'use strict';
// 2.0.1 : le « Premier démarrage » reprend le projet « Premier Démarrage » : compte local, mises à jour de Windows installées depuis Omni,
// barre des tâches, progression, reprise après un plantage. Tout est vérifié ici sans Windows (faux winget, faux PowerShell).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../src/core/pcsetup/catalog');
const S = require('../src/core/pcsetup/scripts');
const R = require('../src/core/pcsetup/resume');
const { createPcSetup } = require('../src/core/pcsetup/service');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const decode = (b64) => Buffer.from(b64, 'base64').toString('utf16le');
const SECRET = 'Mot-De-Passe-Secret-42';
const BLOB = Buffer.from('chiffre-par-windows-'.repeat(6)).toString('base64');

function fake(over) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-201-'));
  const calls = [], sent = [], logged = [], scripts = [];
  const o = Object.assign({ refuse: false, adminLines: () => [], stream: null }, over || {});
  const exec = async (file, args, opts) => {
    calls.push([file, args, opts || {}]);
    if (file !== 'powershell.exe') return { code: 0, stdout: '', stderr: '' };
    const last = args[args.length - 1];
    if (args.includes('-EncodedCommand')) {
      const sc = decode(last);
      scripts.push(sc);
      if (/ProtectedData\]::Protect/.test(sc)) return { code: 0, stdout: BLOB, stderr: '' };
      return { code: 0, stdout: 'ok\r\n', stderr: '' };
    }
    if (o.refuse) return { code: 1, stdout: 'PD-REFUSED\r\n', stderr: '' };
    const inner = decode(/-EncodedCommand ([A-Za-z0-9+/=]+)/.exec(last)[1]);
    scripts.push(inner);
    const res = /\$Res = '([^']*)'/.exec(inner)[1];
    fs.appendFileSync(res, o.adminLines(inner).map(l => 'PD\t' + l.join('\t') + '\r\n').join(''));
    return { code: 0, stdout: '', stderr: '' };
  };
  const svc = createPcSetup({ platform: 'win32', userData: dir, tmpDir: dir, exec, stream: o.stream, env: { SystemDrive: 'C:', USERPROFILE: 'C:\\Users\\Camille', USERNAME: 'Camille' },
    send: (p) => sent.push(p), log: (l) => logged.push(l), openExternal: async () => {}, keepPaths: () => [] });
  return { svc, calls, sent, logged, scripts, dir };
}
const files = (dir) => fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');

test('compte local : le mot de passe n\'est ni dans une ligne de commande, ni dans le journal, ni sur le disque', async () => {
  const f = fake({ adminLines: () => [['account', 'ok', '']] });
  const r = await f.svc.createAccount({ name: 'Camille 2', password: SECRET, admin: true });
  assert.deepStrictEqual(r, { ok: true });
  const commands = JSON.stringify(f.calls.map(c => [c[0], c[1]])) + f.scripts.join('\n');
  assert.ok(!commands.includes(SECRET), 'jamais dans une commande');
  assert.ok(!commands.includes(Buffer.from(SECRET, 'utf16le').toString('base64')));
  assert.strictEqual(f.calls[0][2].env.OMNI_PWD, SECRET, 'il passe par une variable du premier PowerShell, sans droits');
  assert.strictEqual(f.calls[1][2].env, undefined, 'pas dans celui qui a les droits');
  assert.ok(!JSON.stringify([f.logged, f.sent]).includes(SECRET));
  assert.ok(!files(f.dir).includes(SECRET));
  assert.ok(!f.logged.join(' ').includes('Camille'), 'le nom du compte n\'est pas noté');
  const make = f.scripts[1];
  assert.ok(make.includes("New-LocalUser -Name $n") && make.includes(BLOB) && make.includes("S-1-5-32-544"));
});

test('compte local : sans mot de passe, sans droits d\'administrateur, noms refusés, autorisation refusée', async () => {
  const f = fake({ adminLines: () => [['account', 'ok', '']] });
  await f.svc.createAccount({ name: 'Jeux', noPassword: true, admin: false });
  assert.strictEqual(f.scripts.length, 1);
  assert.ok(f.scripts[0].includes('-NoPassword') && !f.scripts[0].includes('S-1-5-32-544'));
  for (const bad of ['', 'a/b', 'x'.repeat(21), 'fin.', 'a"b', '...']) assert.strictEqual((await f.svc.createAccount({ name: bad, noPassword: true })).ok, false, bad);
  assert.strictEqual((await f.svc.createAccount({ name: 'Jeux' })).ok, false, 'mot de passe demandé');
  assert.strictEqual(f.scripts.length, 1, 'rien n\'est lancé pour un refus');
  assert.ok(S.accountScript({ name: "l'ami", blob: '', admin: false }, 'r').includes("$n = 'l''ami'"));
  assert.match((await fake({ refuse: true }).svc.createAccount({ name: 'Jeux', noPassword: true })).message, /Autorisation refusée/);
  const taken = fake({ adminLines: () => [['account', 'fail', 'PD-EXISTS']] });
  assert.match((await taken.svc.createAccount({ name: 'Jeux', noPassword: true })).message, /existe déjà/);
});

test('Windows Update : les deux choix puis l\'installation dans la même autorisation, avec la progression', async () => {
  const f = fake({ adminLines: () => [['wu-fast', 'ok', ''], ['wu-other', 'ok', ''], ['wu-total', 'ok', '2'], ['wu-later', 'ok', '1'],
    ['wu-1', 'run', 'Mise à jour A'], ['wu-1', 'install', 'Mise à jour A'], ['wu-1', 'ok', 'Mise à jour A'], ['wu-2', 'run', 'B'], ['wu-2', 'fail', 'B'], ['wu-end', 'ok', '1']] });
  const r = await f.svc.wuInstall({ fast: true, other: true });
  assert.deepStrictEqual(r, { ok: true, total: 2, done: 1, failed: 1, later: 1, restart: true });
  assert.strictEqual(f.scripts.length, 1);
  const sc = f.scripts[0];
  assert.ok(sc.indexOf('IsContinuousInnovationOptedIn') < sc.indexOf('CreateUpdateSearcher'), 'les choix avant la recherche');
  assert.ok(sc.includes('AddService2') && sc.includes('AcceptEula') && sc.includes('CanRequestUserInput'));
  assert.deepStrictEqual(f.sent.map(p => p.id + ':' + p.status), ['wu-1:run', 'wu-1:install', 'wu-1:ok', 'wu-2:run', 'wu-2:fail']);
  assert.ok(f.sent.every(p => p.kind === 'wu' && p.total === 2));
  const none = fake({ adminLines: () => [['wu-total', 'ok', '0'], ['wu-later', 'ok', '0'], ['wu-end', 'ok', '0']] });
  assert.deepStrictEqual(await none.svc.wuInstall({}), { ok: true, total: 0, done: 0, failed: 0, later: 0, restart: false });
  assert.ok(!none.scripts[0].includes('IsContinuousInnovationOptedIn'), 'case décochée : rien n\'est changé');
  assert.match((await fake({ refuse: true }).svc.wuInstall({})).message, /refusée/);
  assert.strictEqual((await fake({}).svc.wuInstall({})).ok, false, 'sans réponse de Windows, ce n\'est pas « fait »');
});

test('les commandes élevées nouvelles tiennent dans la ligne de commande de Windows', () => {
  const long = 'C:\\Users\\' + 'x'.repeat(120) + '\\AppData\\Local\\Temp\\omni-pc-0123456789abcdef.txt';
  assert.ok(S.elevateScript(S.wuInstallScript(long, { fast: true, other: true })).length < 32000);
  assert.ok(S.elevateScript(S.accountScript({ name: 'x'.repeat(20), blob: 'A'.repeat(1200), admin: true }, long)).length < 32000);
});

test('l\'Explorateur n\'est redémarré que sur demande', async () => {
  const f = fake();
  assert.strictEqual((await f.svc.explorer('start')).ok, true);
  assert.ok(!/Stop-Process/.test(f.scripts[0]));
  await f.svc.explorer('restart');
  assert.match(f.scripts[1], /Stop-Process -Name explorer/);
  assert.ok(!/Stop-Process -Name explorer/.test(S.broadcastScript()));
});

test('barre des tâches : les choix de l\'aperçu sont des réglages connus, annulables, cachés de la liste', () => {
  const places = { tbposleft: 0, tbpostop: 1, tbposright: 2, tbposbottom: 3 };
  for (const [id, v] of Object.entries(places)) {
    const x = C.setting(id);
    assert.ok(x.hidden, id);
    assert.deepStrictEqual([x.ops[0].name, x.ops[0].value], ['TaskbarLocation', v]);
  }
  assert.strictEqual(C.setting('tbalcenter').ops[0].value, 1);
  assert.strictEqual(C.setting('tbleft').ops[0].value, 0);
  const undo = S.parseUndo('absent\t' + C.setting('tbpostop').ops[0].key + '\tTaskbarLocation');
  assert.strictEqual(undo.length, 1);
});

test('progression : téléchargement d\'un logiciel et mise à jour de tous les logiciels', async () => {
  const stream = async (file, args, onText) => {
    if (args[0] === 'upgrade') { onText('(1/2) Trouvé VLC media player [VideoLAN.VLC]\n'); onText('(1/2) Trouvé VLC media player [VideoLAN.VLC]\n...(2/2) Found 7-Zip [7zip.7zip]\n'); }
    else { onText('  ██▒▒  12.5 MB / 40.1 MB'); onText('  ██▒▒  12.5 MB / 40.1 MB'); onText('  ████  40.1 MB / 40.1 MB'); }
    return { code: 0 };
  };
  const f = fake({ stream });
  await f.svc.install(['firefox']);
  assert.deepStrictEqual(f.sent.map(p => p.status + ' ' + p.detail), ['run ', 'run Téléchargement : 12.5 Mo sur 40.1 Mo', 'run Téléchargement : 40.1 Mo sur 40.1 Mo', 'ok ']);
  f.sent.length = 0;
  assert.strictEqual((await f.svc.upgradeAll()).ok, true);
  assert.deepStrictEqual(f.sent.map(p => [p.done, p.total, p.detail]), [[1, 2, 'VLC media player'], [2, 2, '7-Zip']]);
});

test('reprise : seuls des choix connus sont gardés, jamais de mot de passe ni de nom de compte', () => {
  const f = fake();
  const state = { v: 1, host: 'onb', page: 'settings', sel: ['firefox', 'inconnu'], opts: ['ext', 'tbpostop', '../x'], tb: { pos: 'top', al: 'nimporte' }, mode: 'semi', base: 'D:\\Programmes',
    paths: { firefox: 'D:\\Programmes\\Firefox', inconnu: 'D:\\x', libre: '\\\\serveur\\x' }, acct: { name: 'Camille', pwd: SECRET }, password: SECRET, disk: { number: 1 }, confirm: 'FORMATER' };
  assert.deepStrictEqual(f.svc.resumeSave(state), { ok: true });
  const text = files(f.dir);
  for (const no of [SECRET, 'Camille', 'FORMATER', 'inconnu', 'serveur', 'disk']) assert.ok(!text.includes(no), no);
  const back = f.svc.resumeLoad().state;
  assert.deepStrictEqual([back.page, back.host, back.sel, back.opts, back.tb, back.paths, back.wuFast], ['settings', 'onb', ['firefox'], ['ext', 'tbpostop'], { pos: 'top', al: '' }, { firefox: 'D:\\Programmes\\Firefox' }, true]);
  f.svc.resumeClear();
  assert.strictEqual(f.svc.resumeLoad().state, null);
  fs.writeFileSync(path.join(f.dir, 'pc-reprise.json'), '{abîmé');
  assert.strictEqual(f.svc.resumeLoad().state, null);
  assert.strictEqual(R.clean({ v: 1, page: 'format' }), null, 'on ne revient jamais sur un formatage');
});

test('branchements : les nouveaux appels existent côté page et côté application', () => {
  const main = read('src/main.js'), pre = read('src/preload.js'), page = read('src/renderer/premier.js');
  for (const n of ['pcWuOptions', 'pcWuInstall', 'pcRestart', 'pcCreateAccount', 'pcExplorer', 'pcResumeGet', 'pcResumeSave', 'pcResumeClear']) {
    assert.ok(main.includes("on('" + n + "'"), n);
    assert.ok(pre.includes("'" + n + "'"), n);
    assert.ok(page.includes(n), n + ' utilisé');
  }
  // L'instantané de reprise ne lit jamais la partie « compte ».
  const snap = page.slice(page.indexOf('const snapshot = ()'), page.indexOf('function saveResume'));
  assert.ok(snap.length > 50 && !/acct|pwd/.test(snap));
  assert.ok(read('src/renderer/app.js').includes('OmniPremier.maybeResume()'));
});

test('2.0.1 après le premier démarrage, les launchers déjà installés sont masqués à l\'étape d\'Omni', () => {
  const read = (p) => require('fs').readFileSync(require('path').join(__dirname, '..', p), 'utf8');
  assert.match(read('src/renderer/onboarding.js'), /st\.premierRan = true/);
  assert.match(read('src/renderer/onboarding.js'), /hideInstalled: !!st\.premierRan/);
  assert.match(read('src/renderer/app.js'), /if \(!\(hide && it\.installed\)\) list\.appendChild/);
});
