'use strict';
// Commandes d'alimentation du mode console : éteindre, redémarrer, redémarrer puis rouvrir Omni Gaming en mode console.
// Ce fichier ne lance rien : il prépare les commandes (fichier + arguments, jamais de ligne de commande à interpréter),
// ce qui permet de les tester. main.js les exécute après une confirmation à l'écran.

const ACTIONS = ['shutdown', 'restart', 'restartConsole'];
const RUN_ONCE_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce';
const RUN_ONCE_NAME = 'OmniGamingConsole';
const CONSOLE_FLAG = '--omni-console';

// Texte écrit dans RunOnce : le programme à rouvrir à la prochaine ouverture de session Windows (Windows l'efface ensuite tout seul).
function runOnceValue(o) {
  const exec = String(o.execPath || '');
  const app = String(o.appPath || '');
  if (!exec || /["\r\n]/.test(exec) || /["\r\n]/.test(app)) return null;
  return o.defaultApp && app ? '"' + exec + '" "' + app + '" ' + CONSOLE_FLAG : '"' + exec + '" ' + CONSOLE_FLAG;
}

// o : { platform, execPath, appPath, defaultApp }. Retourne { ok, steps: [{ file, args }] } ou { ok: false, message }.
function powerCommand(kind, o) {
  const opt = o || {};
  const platform = opt.platform || process.platform;
  if (!ACTIONS.includes(kind)) return { ok: false, message: 'Action inconnue.' };
  if (platform === 'win32') {
    const off = { file: 'shutdown.exe', args: ['/s', '/t', '0'] };
    const reboot = { file: 'shutdown.exe', args: ['/r', '/t', '0'] };
    if (kind === 'shutdown') return { ok: true, steps: [off] };
    if (kind === 'restart') return { ok: true, steps: [reboot] };
    const value = runOnceValue(opt);
    if (!value) return { ok: false, message: 'Chemin du programme illisible : impossible de préparer la réouverture en mode console.' };
    return { ok: true, steps: [{ file: 'reg.exe', args: ['add', RUN_ONCE_KEY, '/v', RUN_ONCE_NAME, '/t', 'REG_SZ', '/d', value, '/f'] }, reboot] };
  }
  if (platform === 'linux') {
    if (kind === 'shutdown') return { ok: true, steps: [{ file: 'systemctl', args: ['poweroff'] }] };
    if (kind === 'restart') return { ok: true, steps: [{ file: 'systemctl', args: ['reboot'] }] };
    return { ok: false, message: 'Redémarrer puis rouvrir en mode console n\'est prévu que sous Windows.' };
  }
  return { ok: false, message: 'Cette action n\'est pas disponible sur ce système.' };
}

// Commande qui annule la réouverture préparée (si le redémarrage échoue après l'écriture de RunOnce).
function cancelRunOnce(platform) {
  return (platform || process.platform) === 'win32'
    ? { file: 'reg.exe', args: ['delete', RUN_ONCE_KEY, '/v', RUN_ONCE_NAME, '/f'] }
    : null;
}

module.exports = { ACTIONS, CONSOLE_FLAG, RUN_ONCE_KEY, RUN_ONCE_NAME, powerCommand, runOnceValue, cancelRunOnce };
