'use strict';
// 0.40.3 : icône d'Omni Gaming dans la barre des tâches de Windows.
// Windows garde l'icône d'un raccourci épinglé (et un cache d'icônes) : après une mise à jour, la barre des tâches peut montrer l'ancien logo.
// On dit donc à Windows, pour la fenêtre elle-même, quelle icône et quelle commande de relance utiliser (setAppDetails d'Electron).
// L'icône est celle du programme (intégrée à omni-gaming.exe au moment de la fabrication de l'installateur). Rien n'est supprimé sur le PC :
// Omni Gaming ne vide jamais le cache d'icônes de Windows.
// 1.1.6 : lancé par Demarrer.bat (version zip), le programme est « electron.exe » : on donne alors le fichier « icon.ico » d'Omni,
// sinon la barre des tâches affiche le logo d'Electron.
const APP_ID = 'fr.omnigaming.app';

// Renvoie les réglages à donner à win.setAppDetails, ou null (hors Windows, ou sans icône disponible).
// appId, relaunchCommand et relaunchDisplayName vont ensemble (Electron les ignore s'il en manque un).
function appDetails(opts) {
  const o = opts || {};
  if (o.platform !== 'win32') return null;
  if (!o.packaged) {
    if (!o.iconFile) return null;   // jamais l'icône d'electron.exe
    const d = { appId: o.appId || APP_ID, appIconPath: String(o.iconFile), appIconIndex: 0 };
    // Épinglée à la barre des tâches, l'icône relance Omni par Demarrer.bat.
    if (o.launcher) { d.relaunchCommand = '"' + String(o.launcher).replace(/"/g, '') + '"'; d.relaunchDisplayName = 'Omni Gaming'; }
    return d;
  }
  if (!o.execPath) return null;
  const exe = String(o.execPath);
  return {
    appId: o.appId || APP_ID,
    // 1.1.8 : le fichier « omni-icon.ico » livré à côté du programme quand il existe (le .exe peut avoir été fabriqué sans son icône).
    appIconPath: o.iconFile ? String(o.iconFile) : exe,
    appIconIndex: 0,
    relaunchCommand: '"' + exe.replace(/"/g, '') + '"',
    relaunchDisplayName: 'Omni Gaming'
  };
}

module.exports = { appDetails, APP_ID };
