'use strict';
// Commandes d'alimentation du mode console : éteindre ou redémarrer, en choisissant le mode (console ou bureau) du prochain démarrage d'Omni Gaming.
// Ce fichier ne lance rien : il prépare les commandes (fichier + arguments, jamais de ligne de commande à interpréter),
// ce qui permet de les tester. main.js les exécute après une confirmation à l'écran.
//
// 0.40.3 : une seule fenêtre « Éteindre / Redémarrer » avec deux grandes cartes (mode console, mode bureau) ; le choix ne vaut que pour le prochain démarrage.
//  - Windows : une valeur RunOnce (Windows l'efface tout seul après la prochaine ouverture de session) lance Omni Gaming avec --omni-console ou --omni-bureau.
//  - Linux  : un petit fichier ~/.config/autostart/omni-gaming-prochain-demarrage.desktop (le dossier lu par KDE Plasma, GNOME, Xfce…) ; Omni Gaming
//             le retire dès qu'il démarre, ou tout de suite si l'extinction échoue.
//  - Dans les deux cas, un fichier daté (core/nextstart.js) sert de filet si le drapeau se perd.

const path = require('path');
const { quoteArg } = require('./autostart');

const ACTIONS = ['shutdown', 'restart', 'restartConsole'];   // « restartConsole » : ancien nom de « restart + mode console »
const RUN_ONCE_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce';
const RUN_ONCE_NAME = 'OmniGamingConsole';
const CONSOLE_FLAG = '--omni-console';
const DESKTOP_FLAG = '--omni-bureau';
const START_MODES = ['console', 'bureau'];
const ONCE_FILE = 'omni-gaming-prochain-demarrage.desktop';

function flagFor(mode) { return mode === 'bureau' ? DESKTOP_FLAG : CONSOLE_FLAG; }

// Lit un mode demandé dans une ligne de commande : 'console', 'bureau' ou '' (aucun). Si les deux drapeaux sont là, le bureau gagne (le plus prudent).
function modeFromArgv(argv) {
  const a = Array.isArray(argv) ? argv : [];
  if (a.includes(DESKTOP_FLAG)) return 'bureau';
  if (a.includes(CONSOLE_FLAG)) return 'console';
  return '';
}

// Texte écrit dans RunOnce : le programme à rouvrir à la prochaine ouverture de session Windows (Windows l'efface ensuite tout seul).
function runOnceValue(o, mode) {
  const exec = String(o.execPath || '');
  const app = String(o.appPath || '');
  if (!exec || /["\r\n]/.test(exec) || /["\r\n]/.test(app)) return null;
  const flag = flagFor(mode);
  return o.defaultApp && app ? '"' + exec + '" "' + app + '" ' + flag : '"' + exec + '" ' + flag;
}

// Fichier de démarrage automatique « une seule fois » (Linux). stable : le lien stable de l'AppImage s'il existe.
function onceEntry(o, mode) {
  const home = o.home || (o.env && o.env.HOME) || '';
  const env = o.env || {};
  const xdg = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : (home ? path.join(home, '.config') : '');
  if (!xdg) return null;
  const parts = o.command || (o.appImage ? [o.appImage] : (o.isPackaged && o.execPath ? [o.execPath] : (o.execPath && o.appPath ? [o.execPath, o.appPath] : null)));
  if (!parts || (!o.command && !parts.every(p => path.isAbsolute(String(p))))) return null;   // « command » : Flatpak
  let exec;
  try { exec = parts.concat([flagFor(mode)]).map(quoteArg).join(' '); } catch (e) { return null; }
  const dir = path.join(xdg, 'autostart');
  return {
    dir, file: path.join(dir, ONCE_FILE),
    content: ['[Desktop Entry]', 'Type=Application', 'Version=1.0', 'Name=Omni Gaming (prochain démarrage)', 'Comment=Ouvre Omni Gaming une seule fois, dans le mode choisi',
      'Exec=' + exec, 'Icon=omni-gaming', 'Terminal=false', 'Categories=Game;', 'StartupNotify=false', 'X-GNOME-Autostart-enabled=true', 'X-GNOME-Autostart-Delay=3', ''].join('\n')
  };
}

// o : { platform, execPath, appPath, defaultApp, home, env, appImage, isPackaged, startMode }.
// Retourne { ok, steps: [{ file, args }], once? } ou { ok: false, message }. « once » : fichier à écrire AVANT les étapes (Linux), à retirer si elles échouent.
function powerCommand(kind, o) {
  const opt = o || {};
  const platform = opt.platform || process.platform;
  if (!ACTIONS.includes(kind)) return { ok: false, message: 'Action inconnue.' };
  let mode = START_MODES.includes(opt.startMode) ? opt.startMode : '';
  let what = kind;
  if (kind === 'restartConsole') { what = 'restart'; mode = mode || 'console'; }
  if (platform === 'win32') {
    const off = { file: 'shutdown.exe', args: ['/s', '/t', '0'] };
    const reboot = { file: 'shutdown.exe', args: ['/r', '/t', '0'] };
    const last = what === 'shutdown' ? off : reboot;
    if (!mode) return { ok: true, steps: [last] };
    const value = runOnceValue(opt, mode);
    if (!value) return { ok: false, message: 'Chemin du programme illisible : impossible de préparer la réouverture d\'Omni Gaming.' };
    return { ok: true, steps: [{ file: 'reg.exe', args: ['add', RUN_ONCE_KEY, '/v', RUN_ONCE_NAME, '/t', 'REG_SZ', '/d', value, '/f'] }, last] };
  }
  if (platform === 'linux') {
    const last = { file: 'systemctl', args: [what === 'shutdown' ? 'poweroff' : 'reboot'] };
    if (!mode) return { ok: true, steps: [last] };
    const once = onceEntry(opt, mode);
    if (!once) return { ok: false, message: 'Chemin du programme introuvable : impossible de préparer la réouverture d\'Omni Gaming au prochain démarrage.' };
    return { ok: true, steps: [last], once };
  }
  return { ok: false, message: 'Cette action n\'est pas disponible sur ce système.' };
}

// Commande qui annule la réouverture préparée (si l'extinction échoue après l'écriture de RunOnce).
function cancelRunOnce(platform) {
  return (platform || process.platform) === 'win32'
    ? { file: 'reg.exe', args: ['delete', RUN_ONCE_KEY, '/v', RUN_ONCE_NAME, '/f'] }
    : null;
}

// Chemin du fichier « prochain démarrage » de Linux (pour le retirer au démarrage d'Omni Gaming ou si l'extinction échoue).
function onceFilePath(o) {
  const e = onceEntry(Object.assign({ appImage: '/x' }, o || {}, { appImage: '/x' }), 'console');
  return e ? e.file : '';
}

module.exports = { ACTIONS, START_MODES, CONSOLE_FLAG, DESKTOP_FLAG, RUN_ONCE_KEY, RUN_ONCE_NAME, ONCE_FILE, flagFor, modeFromArgv, powerCommand, runOnceValue, onceEntry, onceFilePath, cancelRunOnce };
