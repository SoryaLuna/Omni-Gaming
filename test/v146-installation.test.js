'use strict';
// 1.4.6 : « Comment installer ? » (Auto, Semi auto, Manuel) et AdwCleaner refusé par winget quand Omni est lancé en administrateur.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createPcSetup, cleanLocation } = require('../src/core/pcsetup/service');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Faux winget : « code(args) » dit ce qu'il répond.
function fake(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-inst-'));
  const calls = [], opened = [], sent = [];
  const exec = async (file, args) => {
    if (file !== 'winget') return { code: 0, stdout: '', stderr: '' };
    if (args[0] === 'install') { calls.push(args); return { code: code ? code(args) : 0, stdout: '', stderr: '' }; }
    return { code: 0, stdout: '', stderr: '' };
  };
  const svc = createPcSetup({ platform: 'win32', userData: dir, tmpDir: dir, exec, env: {}, send: (p) => sent.push(p), openExternal: async (u) => opened.push(u) });
  return { svc, calls, opened, sent, dir };
}
const idOf = (args) => args[args.indexOf('--id') + 1];

test('dossier choisi : un vrai chemin Windows, rien d\'étrange, jamais dans le dossier de Windows', () => {
  assert.strictEqual(cleanLocation('D:\\Programmes'), 'D:\\Programmes');
  assert.strictEqual(cleanLocation(' D:/Jeux/Epic Games Launcher/ '), 'D:\\Jeux\\Epic Games Launcher');
  for (const bad of ['', 'Programmes', 'C:\\', 'C:\\Windows\\x', 'c:\\windows', 'D:\\a\\..\\b', 'D:\\a|b', 'D:\\a"b', 'D:\\a\nb', 'D:\\x.', '\\\\serveur\\partage', 'D:\\' + 'a'.repeat(250)])
    assert.strictEqual(cleanLocation(bad), '', bad);
});

test('Auto : silencieux, aux emplacements habituels', async () => {
  const f = fake();
  assert.strictEqual((await f.svc.install(['firefox'])).ok, true);
  assert.ok(f.calls[0].includes('--silent') && f.calls[0].includes('--disable-interactivity'));
  assert.ok(!f.calls[0].includes('--location') && !f.calls[0].includes('--interactive'));
  const g = fake();
  await g.svc.install(['firefox'], { mode: 'inconnu', paths: { firefox: 'D:\\X' } });
  assert.ok(g.calls[0].includes('--silent') && !g.calls[0].includes('--location'));
});

test('Semi auto : le dossier choisi est donné à winget, sauf là où le logiciel l\'impose', async () => {
  const f = fake();
  const r = await f.svc.install(['firefox', 'discord', 'vcpp'], { mode: 'semi', paths: { firefox: 'D:/Programmes/Firefox', discord: 'D:\\Programmes\\Discord', vcpp: 'D:\\Programmes\\vc' } });
  assert.strictEqual(r.ok, true);
  const where = f.calls.filter(a => a.includes('--location')).map(a => [idOf(a), a[a.indexOf('--location') + 1]]);
  assert.deepStrictEqual(where, [['Mozilla.Firefox', 'D:\\Programmes\\Firefox']]);
  assert.ok(f.calls.every(a => a.includes('--silent')));
  assert.ok(f.sent.some(p => p.id === 'firefox' && /ignore le dossier/.test(p.detail)), 'le logiciel qui n\'a pas utilisé le dossier est signalé');
});

test('Semi auto : un dossier inutilisable arrête tout, avant la moindre installation', async () => {
  const f = fake();
  const r = await f.svc.install(['firefox'], { mode: 'semi', paths: { firefox: 'C:\\Windows\\System32' } });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /dossier/i);
  assert.strictEqual(f.calls.length, 0);
});

test('Manuel : la fenêtre d\'installation s\'ouvre, sans emplacement imposé', async () => {
  const f = fake();
  await f.svc.install(['firefox', '7zip'], { mode: 'manual', paths: { firefox: 'D:\\X' } });
  assert.strictEqual(f.calls.length, 2);
  for (const a of f.calls) assert.ok(a.includes('--interactive') && !a.includes('--silent') && !a.includes('--disable-interactivity') && !a.includes('--location'));
});

test('AdwCleaner refusé quand Omni est en administrateur : essai pour tout le PC, puis page officielle', async () => {
  const ADMIN = -1978335107;
  const ok = fake((a) => (a.includes('--scope') ? 0 : ADMIN >>> 0));
  const r1 = await ok.svc.install(['adw']);
  assert.deepStrictEqual([r1.done, r1.failed], [1, 0]);
  assert.deepStrictEqual(ok.calls[1].slice(-2), ['--scope', 'machine']);
  assert.strictEqual(ok.opened.length, 0);
  const no = fake(() => ADMIN);
  const r2 = await no.svc.install(['adw']);
  assert.strictEqual(r2.failed, 0);
  assert.strictEqual(no.opened.length, 1);
  assert.match(no.opened[0], /^https:\/\//);
  assert.ok(no.sent.some(p => p.id === 'adw' && p.status === 'skip' && /administrateur/.test(p.detail)));
});

test('écran : l\'étape « Comment installer ? » est branchée de bout en bout', () => {
  const ui = read('src/renderer/premier.js');
  // 2.1.1 : sous Linux l'assistant a les mêmes étapes que sous Windows ; « Comment installer ? » reste une page, sous « Vérification ».
  assert.match(ui, /mode: 'Comment installer \?'/);
  assert.match(ui, /mode: pageMode/);
  assert.match(ui, /STEP_OF = \{ mode: 'verify'/);
  for (const m of ['auto', 'semi', 'manual']) assert.ok(ui.includes('[\'' + m + '\', '), m);
  assert.match(ui, /call\('pcInstall', ids, P\.installOpts\)/);
  assert.match(read('src/main.js'), /on\('pcInstall', \(ids, opts\) => pcSetup\(\)\.install\(ids, /);
});
