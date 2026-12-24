'use strict';
// Omni Gaming 1.2.5 : « Jouer » à un jeu Steam sans voir la fenêtre de Steam. « -silent » (option officielle) : Steam reste près de l'horloge.
// Steam tourne quand même : le jeu en a besoin (aucune protection n'est contournée). Sous Linux, voir core/linuxopen.js.
const path = require('path').win32;

// Seulement « jouer » : pour installer ou désinstaller, la fenêtre de Steam doit s'afficher.
const PLAY_RE = /^steam:\/\/rungameid\/\d{1,20}$/;

// Windows. o : { steamDir(), exists(fichier), spawn(exe, args, dossier), log }. Renvoie true si Steam a reçu la demande.
async function launchWindows(uri, o) {
  if (!PLAY_RE.test(String(uri || ''))) return false;
  try {
    const dir = await o.steamDir();
    if (!dir) return false;
    const exe = path.join(dir, 'steam.exe');
    if (!(await o.exists(exe))) return false;
    await o.spawn(exe, ['-silent', '--', uri], dir);
    return true;
  } catch (e) {
    if (o.log) o.log('Lancement : Steam discret impossible (' + (e && e.message ? e.message : e) + ') ; ancienne méthode.');
    return false;
  }
}

module.exports = { PLAY_RE, launchWindows };
