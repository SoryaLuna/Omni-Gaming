'use strict';
// 2.1.1 : les réglages du bureau sous Linux (valeur actuelle, choix, remettre un seul réglage). Rien n'est exécuté : les commandes sont fausses.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../src/core/pcsetup/catalog-linux');
const { createLinuxSetup } = require('../src/core/pcsetup/linux');

const HOME = '/home/quelquun';
const ok = (stdout) => ({ code: 0, stdout: stdout || '', stderr: '' });
const ko = () => ({ code: 1, stdout: '', stderr: '' });

function setup(desktop) {
  const bins = new Set(['kreadconfig6', 'kwriteconfig6', 'plasma-apply-colorscheme', 'gsettings', 'xdg-settings', 'gnome-extensions', 'gdbus', 'pgrep']);
  const kde = { 'kdeglobals/General/ColorScheme': 'BreezeLight' };
  const gs = { 'org.gnome.desktop.interface/color-scheme': "'default'" };
  const calls = [];
  const exts = { list: [], on: [] };
  const exec = async (file, a) => {
    const name = path.basename(file);
    calls.push([name, a]);
    if (name === 'systemd-run') { const i = a.indexOf('--'); return exec(a[i + 1], a.slice(i + 2)); }
    if (name === 'kreadconfig6') return ok((kde[a[1] + '/' + a[3] + '/' + a[5]] || '') + '\n');
    if (name === 'kwriteconfig6') { const k = a[1] + '/' + a[3] + '/' + a[5]; if (a[6] === '--delete') delete kde[k]; else kde[k] = a[6]; return ok(); }
    if (name === 'plasma-apply-colorscheme') { kde['kdeglobals/General/ColorScheme'] = a[0]; return ok(); }
    if (name === 'gsettings') { const k = a[1] + '/' + a[2]; if (a[0] === 'get') return ok((gs[k] === undefined ? 'false' : gs[k]) + '\n'); gs[k] = a[3]; return ok(); }
    if (name === 'gnome-extensions') {
      if (a[0] === 'list') return ok((a[1] === '--enabled' ? exts.on : exts.list).join('\n') + '\n');
      if (a[0] === 'enable') { if (!exts.on.includes(a[1])) exts.on.push(a[1]); return ok(); }
      if (a[0] === 'disable') { exts.on = exts.on.filter(x => x !== a[1]); return ok(); }
      if (a[0] === 'uninstall') { exts.list = exts.list.filter(x => x !== a[1]); return ok(); }
    }
    if (name === 'gdbus') { exts.list.push(a[a.length - 1]); return ok("('successful',)\n"); }
    if (name === 'pgrep') return ko();
    return ko();
  };
  const svc = createLinuxSetup({
    userData: fs.mkdtempSync(path.join(os.tmpdir(), 'omni-reg-')), home: HOME, exec,
    env: { HOME, PATH: '/usr/bin', XDG_CURRENT_DESKTOP: desktop },
    exists: async (p) => p.startsWith('/run/current-system/sw/bin/') && bins.has(path.basename(p)),
    readFile: async () => 'NAME="GLF OS"\nID=glf-os\n',
    readdir: async (d) => { if (d !== '/run/current-system/sw/bin') throw new Error('absent'); return Array.from(bins); },
    launch: async () => {}, openExternal: async () => {}, send: () => {}, log: () => {}
  });
  return { svc, kde, gs, exts, calls };
}

test('chaque réglage a sa valeur actuelle et un choix d\'avance', async () => {
  const { svc } = setup('KDE');
  const st = await svc.state();
  const dark = st.settings.find(x => x.id === 'kdedark');
  assert.deepStrictEqual(dark.choices.map(c => c.code), ['dark', 'light']);
  assert.strictEqual(dark.choice, 'dark');
  assert.strictEqual(dark.current, 'Clair');
  assert.strictEqual(dark.changed, false);
  assert.ok(st.settings.every(x => x.kind === 'guide' || x.choices.length >= 1));
  const guide = st.settings.find(x => x.kind === 'guide');
  assert.ok(guide.steps.length >= 3 && guide.open === 'keyboard');
});

test('le choix demandé est appliqué, et un seul réglage peut être remis comme avant', async () => {
  const { svc, gs } = setup('GNOME');
  const r = await svc.applySettings(['gnomedark', 'gnomeworkspaces'], { values: { gnomeworkspaces: 'n3' } });
  assert.strictEqual(r.failed, 0);
  assert.strictEqual(gs['org.gnome.desktop.wm.preferences/num-workspaces'], '3');
  assert.strictEqual(r.undoCount, 2);
  let st = await svc.state();
  assert.strictEqual(st.settings.find(x => x.id === 'gnomeworkspaces').changed, true);
  const u = await svc.undo('gnomeworkspaces');
  assert.strictEqual(u.done, 1);
  assert.strictEqual(u.undoCount, 1);
  st = await svc.state();
  assert.strictEqual(st.settings.find(x => x.id === 'gnomeworkspaces').changed, false);
  assert.strictEqual(st.settings.find(x => x.id === 'gnomedark').changed, true);
  await svc.undo();
  assert.match(gs['org.gnome.desktop.interface/color-scheme'], /^'?default'?$/);
});

test('une extension installée par Omni est retirée par « Remettre comme avant »', async () => {
  const { svc, exts } = setup('GNOME');
  const x = C.SETTINGS.find(s => s.id === 'gnomeext-caffeine');
  const r = await svc.applySettings([x.id], {});
  assert.strictEqual(r.failed, 0);
  assert.ok(exts.on.includes(x.uuid));
  await svc.undo(x.id);
  assert.ok(!exts.list.includes(x.uuid));
});

test('l\'écran transmet les choix, et « Remettre comme avant » peut viser un seul réglage', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(read('src/renderer/premier.js'), /call\('pcApply', settingIds, \{ restore, values \}\)/);
  assert.match(read('src/renderer/premier.js'), /call\('pcUndo', x\.id\)/);
  assert.match(read('src/main.js'), /on\('pcUndo', \(id\) => pcSetup\(\)\.undo\(/);
});

test('2.1.3 : GNOME, la confirmation d\'arrêt et de redémarrage peut être retirée, puis remise', async () => {
  const { svc, gs } = setup('GNOME');
  gs['org.gnome.SessionManager/logout-prompt'] = 'true';
  let st = await svc.state();
  const one = st.settings.find(x => x.id === 'gnomelogout');
  assert.deepStrictEqual(one.choices.map(c => c.code), ['no', 'yes']);
  assert.strictEqual(one.current, 'Demander confirmation');
  const r = await svc.applySettings(['gnomelogout'], {});
  assert.strictEqual(r.failed, 0);
  assert.strictEqual(gs['org.gnome.SessionManager/logout-prompt'], 'false');
  await svc.undo('gnomelogout');
  assert.strictEqual(gs['org.gnome.SessionManager/logout-prompt'], 'true');
});
