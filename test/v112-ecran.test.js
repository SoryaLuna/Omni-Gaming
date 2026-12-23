'use strict';
// 1.1.2 : écran principal qui suit l'écran de la console.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../src/core/primary');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const disp = (id, label, x, w, h) => ({ id, label, bounds: { x, y: 0, width: w, height: h }, size: { width: w, height: h }, scaleFactor: 1 });
const PC = disp(1, 'Dell', 0, 2560, 1440);
const TV = disp(2, 'LG TV', 2560, 3840, 2160);

test('1.1.2 écran principal : un écran retenu est retrouvé même si sa place change ; absent = null', () => {
  const memo = P.memoOf(TV);
  assert.equal(P.findDisplay(memo, [PC, disp(2, 'LG TV', -3840, 3840, 2160)]).id, 2);
  assert.equal(P.findDisplay(memo, [PC, disp(77, 'LG TV', 0, 3840, 2160)]).id, 77, 'numéro changé : le nom et la taille suffisent');
  assert.equal(P.findDisplay(memo, [PC]), null);
  const a = P.memoOf(disp(5, '', 0, 1920, 1080));
  assert.equal(P.findDisplay(a, [disp(8, '', 0, 1920, 1080), disp(9, '', 1920, 1920, 1080)]), null, 'deux écrans identiques sans nom : on ne devine pas');
  assert.equal(P.cleanMemo({ before: a }), null);
  assert.ok(P.cleanMemo({ before: a, chosen: memo }));
});

test('1.1.2 écran principal : Windows, script sans rien de libre (deux nombres), réponses lues', async () => {
  assert.equal(P.windowsScript('1; calc', 0), null);
  assert.ok(P.windowsScript(3000.4, -10).endsWith('[OmniScreen]::SetPrimary(3000, -10)'));
  const calls = [];
  const exec = out => async (file, args) => { calls.push([file, args]); return { code: 0, stdout: out }; };
  assert.deepEqual(await P.setPrimary({ platform: 'win32', exec: exec('ok\r\n'), point: { x: 3000, y: 10 } }), { ok: true });
  assert.equal(calls[0][0], 'powershell.exe');
  assert.ok(calls[0][1].includes('-EncodedCommand'));
  assert.equal((await P.setPrimary({ platform: 'win32', exec: exec('already'), point: { x: 1, y: 1 } })).already, true);
  assert.equal((await P.setPrimary({ platform: 'win32', exec: exec('error -1'), point: { x: 1, y: 1 } })).reason, 'failed');
  assert.equal((await P.setPrimary({ platform: 'darwin', exec: exec('ok') })).reason, 'unsupported');
});

test('1.1.2 écran principal : Linux, KDE (kscreen-doctor) et X11 (xrandr)', async () => {
  const k = JSON.stringify({ outputs: [
    { name: 'DP-1', enabled: true, connected: true, pos: { x: 0, y: 0 }, size: { width: 2560, height: 1440 }, priority: 1 },
    { name: 'HDMI-A-1', enabled: true, connected: true, pos: { x: 2560, y: 0 }, size: { width: 3840, height: 2160 }, priority: 2 }
  ] });
  const calls = [];
  const exec = async (file, args) => { calls.push([file].concat(args).join(' ')); return { code: 0, stdout: args[0] === '-j' ? k : '' }; };
  const env = { XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'KDE' };
  const r = await P.setPrimary({ platform: 'linux', env, exec, display: TV });
  assert.equal(r.ok, true);
  assert.equal(r.previous.name, 'DP-1');
  assert.deepEqual(calls, ['kscreen-doctor -j', 'kscreen-doctor output.HDMI-A-1.priority.1']);
  assert.equal(P.displayOfOutput(r.previous, [PC, TV]).id, 1);

  const x = 'Screen 0\nDP-1 connected primary 2560x1440+0+0 (normal)\nHDMI-1 connected 3840x2160+2560+0 (normal)\nDP-2 disconnected\n';
  const xcalls = [];
  const xexec = async (file, args) => { xcalls.push([file].concat(args).join(' ')); return { code: 0, stdout: x }; };
  assert.equal((await P.setPrimary({ platform: 'linux', env: { XDG_SESSION_TYPE: 'x11' }, exec: xexec, display: TV })).ok, true);
  assert.equal(xcalls[1], 'xrandr --output HDMI-1 --primary');
  assert.equal(P.supported('linux', { XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'GNOME' }), false);
  assert.equal(P.supported('linux', env), true);
});

test('1.1.2 écran principal : réglages (désactivé par défaut, mémoire vérifiée) et branchement', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-prim-'));
  const s = new Service({ libraryFile: new JsonFile(path.join(dir, 'l.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 's.json'), () => ({})), platform: 'win32', log: () => {}, emit: () => {} });
  await s.init();
  assert.equal(s.getState().settings.screenPrimaryFollow, false);
  await s.saveSettings({ screenPrimaryFollow: true, screenPrimaryMemo: { before: P.memoOf(PC), chosen: P.memoOf(TV) } });
  assert.equal(s.getState().settings.screenPrimaryMemo.chosen.label, 'LG TV');
  await s.saveSettings({ screenPrimaryMemo: { before: 'x' } });
  assert.equal(s.getState().settings.screenPrimaryMemo, null);
  const m = read('src/main.js');
  for (const bit of ["on('setPrimaryFollow'", "on('restorePrimary'", "on('makePrimary'", 'checkPrimary();', 'delete p.screenPrimaryMemo']) assert.ok(m.includes(bit), bit);
  const con = read('src/renderer/console.js');
  for (const bit of ['function screenPanel()', "id: 'sc-follow'", "id: 'sc-restore'", "call('setPrimaryFollow', on)"]) assert.ok(con.includes(bit), bit);
});
