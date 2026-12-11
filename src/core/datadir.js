'use strict';
// Dossier des données (bibliothèque, réglages, connexions, sessions des fenêtres de connexion).
// Electron le range sous le nom de l'application. Quand le programme s'appelait « Ma Ludothèque », ce dossier s'appelait donc
// « Ma Ludotheque » : en changeant le nom du programme (version 0.16), il aurait changé, et tout aurait semblé disparu.
// Règle : si un ancien dossier existe, on continue de s'en servir ; sinon (nouvelle installation) on utilise « Omni Gaming ».
const path = require('path');

const NEW_NAME = 'Omni Gaming';
const OLD_NAMES = ['Ma Ludotheque', 'ma-ludotheque'];

// exists(chemin) -> booléen (passé en paramètre pour pouvoir tester sans disque).
// Un dossier compte comme « ancien » seulement s'il contient déjà des données (sous-dossier « donnees ») : un dossier vide, créé par
// Electron au démarrage, ne doit jamais prendre la place de la vraie bibliothèque.
function pickUserDataDir(appDataDir, exists) {
  const ex = typeof exists === 'function' ? exists : () => false;
  const current = path.join(appDataDir, NEW_NAME);
  const hasData = p => ex(path.join(p, 'donnees'));
  if (hasData(current)) return current;
  for (const n of OLD_NAMES) {
    const p = path.join(appDataDir, n);
    if (hasData(p)) return p;
  }
  return current;
}

module.exports = { pickUserDataDir, NEW_NAME, OLD_NAMES };
