'use strict';
// 1.4.5 : « Premier démarrage du PC ». Les commandes Windows sont fabriquées et vérifiées ici sans Windows : la liste est fermée, rien de personnel
// ne sort, l'annulation n'accepte que ce qu'Omni a écrit, et le disque de Windows n'est jamais formaté.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const C = require('../src/core/pcsetup/catalog');
const S = require('../src/core/pcsetup/scripts');
const { createPcSetup } = require('../src/core/pcsetup/service');
const ON = require('../src/core/onboarding');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const decode = (b64) => Buffer.from(b64, 'base64').toString('utf16le');

test('liste : identifiants uniques, profils cohérents, l\'UAC jamais dans un profil', () => {
  for (const list of [C.SOFTWARE, C.SETTINGS, C.BLOAT]) {
    const ids = list.map(x => x.id);
    assert.strictEqual(new Set(ids).size, ids.length);
    for (const x of list) { assert.match(x.id, /^[a-z0-9]+$/); assert.ok(x.name && x.desc, x.id); }
  }
  assert.strictEqual(C.SOFTWARE.length, 68);   // tous les logiciels du projet « Premier Démarrage »
  for (const x of C.SOFTWARE) {
    assert.ok(C.CATEGORIES.some(c => c.id === x.cat), x.id);
    assert.ok(['winget', 'store', 'page', 'feature'].includes(x.method), x.id);
    for (const id of x.ids) assert.match(id, /^[A-Za-z0-9.+-]+$/);
    if (x.method === 'page') assert.match(x.url, /^https:\/\//);
  }
  for (const p of C.PROFILES) {
    for (const id of p.software) assert.ok(C.software(id), p.id + ' ' + id);
    for (const id of p.settings) assert.ok(C.setting(id), p.id + ' ' + id);
    assert.ok(!p.settings.includes('uac'));
  }
  assert.ok(C.setting('uac').danger);
});

test('réglages : la partie « ordinateur » demande l\'autorisation, jamais la partie « utilisateur »', () => {
  const all = C.SETTINGS.map(x => x.id);
  const user = S.settingsScript(all, 'user', { undoFile: 'C:\\u\\a.txt' });
  const admin = S.settingsScript(all, 'admin', { undoFile: 'C:\\u\\a.txt', res: 'C:\\t\\r.txt', restore: true });
  assert.doesNotMatch(user, /Set-Val 'HKEY_LOCAL_MACHINE/);
  assert.doesNotMatch(admin, /Set-Val 'HKEY_CURRENT_USER/);
  assert.match(admin, /Checkpoint-Computer/);
  assert.match(admin, /SystemRestorePointCreationFrequency -ErrorAction SilentlyContinue/);   // la limite de Windows est remise ensuite
  for (const s of C.SETTINGS) assert.strictEqual(!!s.admin, S.hasPart(S.settingParts(s).admin), s.id);
  assert.match(S.settingsScript(['ext'], 'user', { undoFile: "C:\\Users\\l'ami\\a.txt" }), /\$U = 'C:\\Users\\l''ami\\a.txt'/);
  assert.strictEqual(S.settingsScript(['inconnu'], 'user', {}).includes('inconnu'), false);
});

test('annulation : seules les lignes qu\'Omni sait avoir écrites sont rejouées', () => {
  const ext = C.setting('ext').ops[0];
  const lines = [
    'dword\t' + ext.key + '\t' + ext.name + '\t1',
    '﻿absent\t' + C.setting('startfolder').ops[0].key + '\tAllowPinnedFolderSettings',
    'sz\t' + C.MOUSE_KEY + '\tMouseSpeed\t1',
    'keycreated\t' + C.CTX_KEYS[0],
    'plan\t381b4222-f694-41f0-9685-ff5bb260df2e',
    'dword\tHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\x\tStart\t4',
    'keycreated\tHKEY_LOCAL_MACHINE\\SOFTWARE',
    'sz\t' + C.MOUSE_KEY + '\tMouseSpeed\t1\'; calc',
    'dword\t' + ext.key + '\t' + ext.name + '\t1; calc'
  ];
  const e = S.parseUndo(lines.join('\r\n'));
  assert.deepStrictEqual(e.map(x => x.type), ['dword', 'absent', 'sz', 'keycreated', 'plan']);
  assert.ok(S.isAdminEntry(e[1]) && !S.isAdminEntry(e[0]));
  const sc = S.undoScript(e, '');
  assert.ok(sc.indexOf('powercfg /setactive') < sc.indexOf("SetValue('" + ext.key), 'la plus récente d\'abord');
  assert.doesNotMatch(sc, /calc|SYSTEM\\CurrentControlSet/);
});

test('disques : Windows, Omni et un disque sans identifiant sont verrouillés ; le formatage revérifie le disque', () => {
  const letters = S.protectedLetters({ systemDrive: 'C:', pageFiles: ['E:\\pagefile.sys'] }, ['D:\\Omni\\Omni.exe', '']);
  assert.deepStrictEqual(Array.from(letters).sort(), ['C', 'D', 'E']);
  const disk = (o) => Object.assign({ number: 2, id: 'eui.0025385A1', size: 1000204886016, system: false, parts: [] }, o);
  assert.match(S.diskLock(disk({ system: true }), letters), /Windows/);
  assert.match(S.diskLock(disk({ parts: [{ letter: 'd' }] }), letters), /Windows ou Omni/);
  assert.match(S.diskLock(disk({ id: '' }), letters), /identifiant/);
  assert.strictEqual(S.diskLock(disk({ parts: [{ letter: 'F' }] }), letters), '');
  const sc = S.formatScript(disk({ id: "A'B" }), { letter: 'F', fs: 'NTFS', label: "Jeux'; calc $x", letters }, 'C:\\t\\r.txt');
  assert.match(sc, /IsSystem -or \$d\.IsBoot/);
  assert.match(sc, /-cne 'A''B' -or \[long\]\$d\.Size -ne 1000204886016/);
  assert.match(sc, /-NewFileSystemLabel 'Jeux calc x'/);
  assert.ok(sc.indexOf('refusé') < sc.indexOf('Clear-Disk'), 'toutes les vérifications avant d\'effacer');
  assert.throws(() => S.formatScript(disk(), { letter: 'D', letters }, ''), /réservée/);
  assert.throws(() => S.formatScript(disk({ number: '2; calc' }), { letters }, ''), /invalide/);
});

test('commandes élevées : assez courtes pour passer par la ligne de commande de Windows', () => {
  const a = S.settingsScript(C.SETTINGS.map(x => x.id), 'admin', { undoFile: 'C:\\Users\\' + 'x'.repeat(100), res: 'C:\\Temp\\' + 'y'.repeat(100), restore: true });
  assert.ok(S.elevateScript(a).length < 32000);
  assert.ok(S.elevateScript(S.bloatRemoveScript(C.BLOAT.map(x => x.id), 'C:\\Temp\\r.txt')).length < 32000);
  assert.throws(() => S.elevateScript('x'.repeat(20000)), /longue/);
});

test('syntaxe PowerShell (quand PowerShell est là)', (t) => {
  const exe = process.env.OMNI_PWSH || 'pwsh';
  try { execFileSync(exe, ['-NoProfile', '-Command', '1'], { stdio: 'ignore' }); } catch (e) { t.skip('PowerShell absent'); return; }
  const undo = S.parseUndo(['keycreated\t' + C.CTX_KEYS[0], 'sz\t' + C.MOUSE_KEY + '\tMouseSpeed\t1'].join('\n'));
  const all = [
    S.settingsScript(C.SETTINGS.map(x => x.id), 'user', { undoFile: 'C:\\a.txt' }), S.settingsScript(C.SETTINGS.map(x => x.id), 'admin', { undoFile: 'C:\\a.txt', res: 'C:\\r.txt', restore: true }),
    S.broadcastScript(), S.undoScript(undo, ''), S.programsScript(), S.bloatListScript(), S.bloatRemoveScript(C.BLOAT.map(x => x.id), 'C:\\r.txt'), S.disksScript(''),
    S.formatScript({ number: 1, id: 'x', size: 5 }, { letters: new Set(['C']) }, 'C:\\r.txt'), S.hardwareScript(), S.windowsUpdatesScript(), S.elevateScript('1')
  ];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-ps-'));
  all.forEach((s, i) => fs.writeFileSync(path.join(dir, i + '.ps1'), s));
  const check = "$n = 0; foreach ($f in Get-ChildItem -LiteralPath '" + dir + "' -Filter *.ps1) { $t = $null; $e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$t, [ref]$e); $n += $e.Count }; $n";
  assert.strictEqual(String(execFileSync(exe, ['-NoProfile', '-Command', check])).trim(), '0');
  for (let i = 0; i < all.length; i++) fs.unlinkSync(path.join(dir, i + '.ps1'));
  fs.rmdirSync(dir);
});

// Un faux Windows : winget et PowerShell répondent, les commandes élevées écrivent dans leur fichier de résultats.
function fake(over) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-pc-test-'));
  const calls = [], sent = [], opened = [];
  const o = Object.assign({ refuse: false, disks: null, winget: 0, adminLines: () => [] }, over || {});
  const exec = async (file, args) => {
    calls.push([file, args]);
    if (file === 'winget') return { code: args[0] === 'install' || args[0] === 'upgrade' ? o.winget : 0, stdout: '', stderr: '' };
    const last = args[args.length - 1];
    if (args.includes('-EncodedCommand')) {
      const sc = decode(last);
      if (/Get-Disk \| Sort-Object/.test(sc)) return { code: 0, stdout: o.disks ? 'PD\tdisks\tok\t' + JSON.stringify(o.disks) + '\r\n' : '', stderr: '' };
      const ids = Array.from(sc.matchAll(/Out-Res '([a-z]+)' 'ok'/g), m => m[1]);
      return { code: 0, stdout: ids.map(id => 'PD\t' + id + '\tok\t').join('\r\n'), stderr: '' };
    }
    if (o.refuse) return { code: 1, stdout: 'PD-REFUSED\r\n', stderr: '' };
    const inner = decode(/-EncodedCommand ([A-Za-z0-9+/=]+)/.exec(last)[1]);
    const res = /\$Res = '([^']*)'/.exec(inner)[1];
    fs.appendFileSync(res, o.adminLines(inner).map(l => 'PD\t' + l.join('\t') + '\r\n').join(''));
    return { code: 0, stdout: '', stderr: '' };
  };
  const svc = createPcSetup({ platform: o.platform || 'win32', userData: dir, tmpDir: dir, exec, env: { SystemDrive: 'C:', USERPROFILE: 'C:\\Users\\Camille', USERNAME: 'Camille' },
    send: (p) => sent.push(p), openExternal: async (u) => opened.push(u), keepPaths: () => ['C:\\Omni\\Omni.exe'] });
  return { svc, calls, sent, opened, dir, elevated: () => calls.filter(c => c[1].includes('-Command')).length };
}

test('déjà installé : reconnu par son nom dans Windows, même sur un autre disque (Battle.net, Minecraft, Star Citizen, TFT)', () => {
  const found = C.present({ apps: ['Battle.net', 'Minecraft Launcher', 'RSI Launcher 2.4.0', 'VLC media player', 'OBS Studio (64bit)', 'Git', 'Steamworks'], riot: ['league_of_legends.live', 'Riot Client'] });
  assert.deepStrictEqual(found, ['battlenet', 'minecraft', 'rsi', 'lol', 'tft', 'obs', 'vlc']);
  assert.deepStrictEqual(C.present(null), []);
});

test('hors de Windows, rien ne s\'exécute', async () => {
  const f = fake({ platform: 'linux' });
  assert.strictEqual(f.svc.state().windows, false);
  assert.strictEqual((await f.svc.install(['firefox'])).ok, false);
  assert.strictEqual((await f.svc.format({ confirm: 'FORMATER', number: 1 })).ok, false);
  assert.strictEqual(f.calls.length, 0);
});

test('installation : winget pour la liste, la page officielle sinon, un identifiant inconnu est ignoré', async () => {
  const f = fake();
  const r = await f.svc.install(['firefox', 'battlenet', 'whatsapp', 'rogue', 'rm -rf']);
  assert.deepStrictEqual([r.ok, r.done, r.failed], [true, 3, 0]);
  const inst = f.calls.filter(c => c[0] === 'winget' && c[1][0] === 'install').map(c => c[1]);
  // 2.0.1 : Battle.net passe par winget, avec son dossier (avant : page officielle, l'installation échouait depuis le premier démarrage).
  assert.deepStrictEqual(inst.map(a => a[3]), ['Mozilla.Firefox', 'Blizzard.BattleNet', '9NKSQGP7F2NH']);
  assert.deepStrictEqual(inst[1].slice(-2), ['--location', 'C:\\Program Files (x86)\\Battle.net']);
  assert.strictEqual(inst[2][5], 'msstore');
  assert.strictEqual(f.opened.length, 1);
  assert.deepStrictEqual(f.sent.map(s => s.id + ':' + s.status), ['firefox:run', 'firefox:ok', 'battlenet:run', 'battlenet:ok', 'whatsapp:run', 'whatsapp:ok', 'rogue:run', 'rogue:skip']);
});

test('réglages : autorisation refusée = seuls les réglages « utilisateur » sont faits', async () => {
  const f = fake({ refuse: true });
  const r = await f.svc.applySettings(['ext', 'startfolder', 'taskview'], { restore: true });
  assert.deepStrictEqual([r.done, r.failed, r.refused], [1, 2, true]);
  const last = (id) => f.sent.filter(s => s.id === id).pop().status;
  assert.strictEqual(last('ext'), 'ok');
  assert.strictEqual(last('startfolder'), 'fail');
  assert.strictEqual(last('taskview'), 'fail');   // moitié faite : comptée comme ratée
});

test('annulation refusée : ce qui n\'a pas été annulé reste noté', async () => {
  const f = fake({ refuse: true });
  const file = path.join(f.dir, 'pc-annulation.txt');
  const ext = C.setting('ext').ops[0], lm = C.setting('startfolder').ops[0];
  fs.writeFileSync(file, 'dword\t' + ext.key + '\t' + ext.name + '\t1\r\ndword\t' + lm.key + '\t' + lm.name + '\t0\r\n');
  const r = await f.svc.undo();
  assert.strictEqual(r.undoCount >= 1, true);
  assert.match(fs.readFileSync(file, 'utf8'), /HKEY_LOCAL_MACHINE/);
});

test('formatage : il faut écrire FORMATER, jamais le disque de Windows, et la taille doit correspondre', async () => {
  const disks = { systemDrive: 'C:', pageFiles: [], disks: [
    { number: 0, name: 'A', id: 'a', size: 100, system: true, parts: [{ letter: 'C' }] },
    { number: 1, name: 'B', id: 'b', size: 200, system: false, parts: [{ letter: 'D' }] }] };
  const f = fake({ disks, adminLines: () => [['format', 'ok', 'D']] });
  assert.strictEqual((await f.svc.format({ number: 1, size: 200 })).ok, false);
  assert.strictEqual(f.calls.length, 0, 'sans le mot, rien n\'est lu ni fait');
  assert.match((await f.svc.format({ number: 0, size: 100, confirm: 'FORMATER' })).message, /Windows/);
  assert.match((await f.svc.format({ number: 1, size: 201, confirm: 'FORMATER' })).message, /changé/);
  assert.strictEqual(f.elevated(), 0);
  const r = await f.svc.format({ number: 1, size: 200, confirm: 'FORMATER', letter: 'D', fs: 'NTFS', label: 'Jeux' });
  assert.deepStrictEqual([r.ok, r.letter, f.elevated()], [true, 'D', 1]);
  const view = await f.svc.disks();
  assert.deepStrictEqual(view.disks.map(d => !!d.locked), [true, false]);
  assert.ok(!('id' in view.disks[1]), 'l\'identifiant du disque ne va pas à l\'écran');
});

test('aucun nom d\'utilisateur dans ce qui revient à l\'écran', async () => {
  const f = fake({ adminLines: () => [['copilot', 'fail', 'Accès refusé à C:\\Users\\Camille\\AppData']] });
  await f.svc.bloatRemove(['copilot']);
  assert.ok(f.sent.some(s => s.status === 'fail'));
  assert.ok(!JSON.stringify(f.sent).includes('Camille'));
});

test('branchements : mêmes noms côté page et côté application, question à l\'accueil, carte dans les Options', () => {
  const main = read('src/main.js'), pre = read('src/preload.js');
  for (const n of ['pcState', 'pcDetect', 'pcInstall', 'pcStop', 'pcApply', 'pcUndo', 'pcBloatList', 'pcBloatRemove', 'pcDisks', 'pcFormat', 'pcWindowsUpdates', 'pcUpgradeAll', 'pcOpen']) {
    assert.ok(main.includes("on('" + n + "'"), n);
    assert.ok(pre.includes("'" + n + "'"), n);
  }
  assert.ok(read('src/renderer/index.html').includes('premier.js'));
  assert.ok(read('src/renderer/onboarding.js').includes('Premier démarrage du PC ?'));
  assert.ok(read('src/renderer/app.js').includes('OmniPremier.card()'));
  // 2.0.1 (demandé) : le compte local se crée depuis Omni ; la commande Windows n'est jamais fabriquée par la page.
  assert.doesNotMatch(read('src/renderer/premier.js'), /New-LocalUser|ConvertTo-SecureString/);
});

test('accueil : la réponse « Premier démarrage » est gardée', () => {
  assert.strictEqual(ON.clean({ premier: 'yes' }).premier, 'yes');
  assert.strictEqual(ON.clean({ premier: 'peut-être' }).premier, undefined);
  assert.strictEqual(ON.apply({ premier: 'yes' }, { premier: null }, '1.4.5').premier, undefined);
  assert.strictEqual(ON.apply({}, { premier: 'no' }, '1.4.5').premier, 'no');
});
