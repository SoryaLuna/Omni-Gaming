'use strict';
// 1.2.1 : premiers ajouts Linux (GLF-OS d'abord) et retouches demandées du mode console.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ld = require('../src/core/linuxdesktop');
const { createTrayMode } = require('../src/tray');

const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('1.2.1 : le bureau dit s\'il sait afficher l\'icône près de l\'horloge (dbus-send, puis gdbus, puis KDE)', async () => {
  const seen = [];
  const answer = (map) => async (file, args, o) => { seen.push({ file, env: o.env }); return map[file] || { code: -1, stdout: '' }; };
  assert.strictEqual(await ld.trayHost({ env: { PATH: '/usr/bin' }, exec: answer({ 'dbus-send': { code: 0, stdout: 'method return\n   boolean true\n' } }) }), true);
  assert.strictEqual(await ld.trayHost({ env: {}, exec: answer({ 'dbus-send': { code: 0, stdout: '   boolean false' } }) }), false);
  assert.strictEqual(await ld.trayHost({ env: {}, exec: answer({ gdbus: { code: 0, stdout: '(true,)\n' } }) }), true);
  // GNOME sans extension : la réponse « false » l'emporte sur le nom du bureau ; aucun outil : seul KDE est sûr.
  assert.strictEqual(await ld.trayHost({ env: { XDG_CURRENT_DESKTOP: 'GNOME' }, exec: answer({}) }), false);
  assert.strictEqual(await ld.trayHost({ env: { XDG_CURRENT_DESKTOP: 'KDE' }, exec: answer({}) }), true);
  seen.length = 0;
  await ld.trayHost({ env: { APPDIR: '/tmp/.mount_x', LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib', PATH: '/usr/bin' }, exec: answer({}) });
  assert.ok(seen.length && seen.every(s => !s.env.APPDIR && !s.env.LD_LIBRARY_PATH), 'les dossiers de l\'AppImage ne sont pas passés aux programmes du système');
});

test('1.2.1 : la ligne Linux de journal.txt (distribution, bureau, programmes), sans chemin ni nom d\'utilisateur', async () => {
  const files = new Set(['/run/current-system/sw/bin/steam', '/run/current-system/sw/bin/wine', '/home/sorya/.var/app/com.heroicgameslauncher.hgl']);
  const line = await ld.describe({
    env: { XDG_CURRENT_DESKTOP: 'KDE', XDG_SESSION_TYPE: 'wayland', PATH: '' }, home: '/home/sorya', appImage: true, tray: true,
    readFile: async f => { assert.strictEqual(f, '/etc/os-release'); return 'NAME="GLF OS"\nPRETTY_NAME="GLF OS 26.05 (Essai)"\n'; },
    exists: async f => files.has(f)
  });
  assert.strictEqual(line, 'Linux : GLF OS 26.05 (Essai) · bureau KDE · affichage wayland · AppImage · icône près de l\'horloge possible · trouvés : Steam, Heroic (Flatpak), Wine');
  assert.ok(!line.includes('/') && !line.includes('sorya'));
  const empty = await ld.describe({ env: {}, home: '', appImage: false, tray: false, readFile: async () => { throw new Error('non'); }, exists: async () => false });
  assert.strictEqual(empty, 'Linux : distribution inconnue · bureau inconnu · affichage inconnu · sans AppImage · pas d\'icône près de l\'horloge · trouvés : aucun');
});

function parts(platform, trayOk, extra) {
  const state = { hidden: 0 };
  const win = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, hide: () => { state.hidden++; }, show() {}, restore() {}, focus() {} };
  class Tray { setToolTip() {} setContextMenu() {} on() {} destroy() {} isDestroyed() { return false; } }
  const image = { isEmpty: () => false, resize: (o) => { state.sizes = (state.sizes || []).concat(o.width); return image; }, addRepresentation() {}, toPNG: () => Buffer.alloc(0) };
  const d = Object.assign({
    platform, trayHost: () => trayOk, app: { quit() {} }, Tray, Menu: { buildFromTemplate: x => x }, nativeImage: { createFromPath: () => image }, Notification: null,
    iconPath: 'i.png', getWin: () => win, getSettings: () => ({ closeToTray: true, trayHintShown: true }), getUiMode: () => 'bureau', saveSettings() {}
  }, extra || {});
  return { d, state };
}
const close = (p) => { let stopped = false; createTrayMode(p.d).onWindowClose({ preventDefault: () => { stopped = true; } }); return stopped; };

test('1.2.1 : sous Linux, la croix réduit près de l\'horloge seulement si le bureau sait afficher l\'icône', () => {
  let p = parts('linux', true);
  assert.strictEqual(close(p), true);
  assert.strictEqual(p.state.hidden, 1);
  assert.deepStrictEqual(p.state.sizes, [22, 44]);
  assert.strictEqual(close(parts('linux', false)), false, 'pas d\'icône possible : la croix ferme vraiment');
  assert.strictEqual(close(parts('linux', true, { getUiMode: () => 'console' })), false, 'mode console : se ferme comme avant');
  assert.strictEqual(close(parts('linux', true, { getSettings: () => ({ closeToTray: false }) })), false, 'réglage coupé');
  assert.strictEqual(close(parts('darwin', true)), false);
});

test('1.2.1 : mode console, progression en bas à droite et carte d\'aide cachée quand il n\'y a rien à dire', () => {
  const app = src('renderer/app.js');
  assert.ok(!app.includes('busy-slot'), 'plus de bandeau dans les pages');
  assert.ok(app.includes("class: 'busy-pop'"), 'petite fenêtre en bas à droite');
  assert.ok(/\.busy-pop\{position:fixed;right:16px;bottom:16px/.test(src('renderer/styles.css')));
  assert.ok(src('renderer/console.js').includes("classList.toggle('vide'"));
  assert.ok(src('renderer/options.css').includes('.c-help.vide{visibility:hidden}'));
  assert.ok(/\.nav-item\{height:46px/.test(src('renderer/ps5.css')), 'boutons à la taille de « Clavier / souris »');
  assert.ok(/\.c-padpill\{[^}]*height:46px/.test(src('renderer/console.css')));
});
