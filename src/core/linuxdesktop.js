'use strict';
// 1.2.1 (Linux, GLF-OS d'abord) : ce qu'Omni Gaming sait du bureau Linux. Lecture seule : rien n'est écrit ni modifié.
//  - trayHost : le bureau sait-il afficher une icône près de l'horloge ? (KDE Plasma : oui ; GNOME : avec l'extension AppIndicator).
//    Sans cela, la croix de la fenêtre doit fermer Omni : une fenêtre cachée ne doit jamais rester sans moyen de la rouvrir.
//  - describe : une ligne pour journal.txt (distribution, bureau, Wayland ou X11, programmes de jeu trouvés). Aucun chemin ni nom d'utilisateur.
// Tout est injecté (commande, fichiers, variables d'environnement) : testable sans vrai bureau.
const path = require('path').posix;
const { cleanEnv } = require('./linuxapps');
const { searchDirs } = require('./linuxrun');

const WATCHER = 'org.kde.StatusNotifierWatcher';
const NIX_BIN = '/run/current-system/sw/bin';

const QUESTIONS = [
  ['dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.NameHasOwner', 'string:' + WATCHER], /boolean\s+(true|false)/],
  ['gdbus', ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.NameHasOwner', WATCHER], /\((true|false),?\)/]
];

const isKde = env => /(^|:)KDE(:|$)/i.test(String((env && env.XDG_CURRENT_DESKTOP) || ''));

// o : { env, exec(file, args, options) => { code, stdout } }
async function trayHost(o) {
  const env = cleanEnv((o && o.env) || {});
  for (const [name, args, answer] of QUESTIONS) {
    for (const file of [name, path.join(NIX_BIN, name)]) {
      let r = null;
      try { r = await o.exec(file, args, { env, timeout: 2000 }); } catch (e) { r = null; }
      const m = r && r.code === 0 ? answer.exec(String(r.stdout)) : null;
      if (m) return m[1] === 'true';
    }
  }
  return isKde(env);   // ni dbus-send ni gdbus : KDE Plasma sait toujours le faire
}

const short = (t, n) => String(t == null ? '' : t).replace(/[\u0000-\u001f"\\/]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 60);

function prettyName(text) {
  const m = /^PRETTY_NAME=(.*)$/m.exec(String(text || ''));
  return m ? short(m[1].replace(/^['"]|['"]$/g, '')) : '';
}

// Programmes de jeu cherchés : nom affiché, commande, identifiant Flatpak.
const TOOLS = [
  ['Steam', 'steam', 'com.valvesoftware.Steam'],
  ['Heroic', 'heroic', 'com.heroicgameslauncher.hgl'],
  ['Faugus', 'faugus-launcher', 'io.github.Faugus.faugus-launcher'],
  ['Lutris', 'lutris', 'net.lutris.Lutris'],
  ['umu', 'umu-run', ''],
  ['Wine', 'wine', '']
];

async function findTools(o) {
  const home = o.home || '';
  const dirs = searchDirs(cleanEnv(o.env || {}), home);
  const found = [];
  for (const [label, bin, flatpak] of TOOLS) {
    let here = '';
    for (const d of dirs) if (await o.exists(path.join(d, bin))) { here = label; break; }
    if (!here && flatpak && home && await o.exists(path.join(home, '.var', 'app', flatpak))) here = label + ' (Flatpak)';
    if (here) found.push(here);
  }
  return found;
}

// o : { env, home, exists, readFile, appImage, flatpak, tray }
async function describe(o) {
  let distro = '';
  for (const f of ['/etc/os-release', '/usr/lib/os-release']) {
    try { distro = prettyName(await o.readFile(f)); } catch (e) { distro = ''; }
    if (distro) break;
  }
  const env = o.env || {};
  const session = short(env.XDG_SESSION_TYPE || (env.WAYLAND_DISPLAY ? 'wayland' : env.DISPLAY ? 'x11' : ''), 12) || 'inconnu';
  let tools = [];
  try { tools = await findTools(o); } catch (e) { tools = []; }
  return 'Linux : ' + [
    distro || 'distribution inconnue',
    'bureau ' + (short(env.XDG_CURRENT_DESKTOP || env.DESKTOP_SESSION, 30) || 'inconnu'),
    'affichage ' + session,
    o.flatpak ? 'Flatpak' : o.appImage ? 'AppImage' : 'sans AppImage',
    o.tray ? 'icône près de l\'horloge possible' : 'pas d\'icône près de l\'horloge',
    'trouvés : ' + (tools.join(', ') || 'aucun')
  ].join(' · ');
}

module.exports = { trayHost, describe, findTools, prettyName, isKde };
