'use strict';
// Emplacement des données de l'utilisateur (bibliothèque, réglages, journal).
// Depuis la 0.25.0 : Documents/Omni/Mes Données (facile à trouver, à copier, à sauvegarder).
// Ce qui reste dans le dossier de l'application (AppData) : les connexions aux comptes, les sessions des fenêtres de boutiques et les
// outils (Legendary, gogdl, Nile) — ils ne se déplacent pas et n'ont rien à faire dans un dossier synchronisé.
//
// Règles de sécurité :
//  - rien n'est jamais supprimé : l'ancien dossier est gardé tel quel, avec un petit fichier « DEPLACE.txt » qui explique ;
//  - chaque fichier est copié sous un nom provisoire, comparé à l'original (taille + empreinte), puis seulement renommé ;
//  - au moindre doute (copie impossible, dossier non inscriptible…) on continue avec l'ancien dossier, donc sans perte ;
//  - si le nouveau dossier a disparu alors que le déplacement avait eu lieu, on se replie sur l'ancien (qui contient toujours les données).
const path = require('path');
const nodefs = require('fs');
const crypto = require('crypto');

const OMNI_DIR = 'Omni';
const DATA_DIR_NAME = 'Mes Données';
const SAVES_DIR_NAME = 'Sauvegarde jeux';
const MOVED_MARKER = 'DEPLACE.txt';
// Fichiers déplacés. Les fichiers « .bak » (dernière copie de sécurité) suivent leur fichier principal.
const MOVED_FILES = ['bibliotheque.json', 'reglages.json', 'journal.txt'];
const WITH_BAK = new Set(['bibliotheque.json', 'reglages.json']);

function omniRoot(documentsDir) { return path.join(documentsDir, OMNI_DIR); }
function newDataDir(documentsDir) { return path.join(omniRoot(documentsDir), DATA_DIR_NAME); }
function savesDir(documentsDir) { return path.join(omniRoot(documentsDir), SAVES_DIR_NAME); }

function hasData(fsx, dir) {
  return fsx.existsSync(path.join(dir, 'bibliotheque.json')) || fsx.existsSync(path.join(dir, 'reglages.json'));
}

function sha256(fsx, file) {
  return crypto.createHash('sha256').update(fsx.readFileSync(file)).digest('hex');
}

function filesToMove() {
  const list = [];
  for (const f of MOVED_FILES) { list.push(f); if (WITH_BAK.has(f)) list.push(f + '.bak'); }
  return list;
}

// Lecture seule, avant le verrou d'instance : où se trouve le fichier de réglages ? (nouveau dossier s'il y a déjà des données, sinon ancien)
function peekDataDir({ documentsDir, oldDir, fsx }) {
  const x = fsx || nodefs;
  try { if (documentsDir && hasData(x, newDataDir(documentsDir))) return newDataDir(documentsDir); } catch (e) { /* ancien dossier */ }
  return oldDir;
}

// Décide du dossier de données et déplace si nécessaire.
// -> { dir, state, message }
//    state : 'nouveau' (déjà déplacé), 'neuf' (première installation), 'migre' (déplacement fait à l'instant),
//            'ancien' (on reste dans l'ancien dossier : documents introuvables, copie impossible…), 'repli' (déplacé avant, mais nouveau dossier perdu)
function resolveDataDir({ documentsDir, oldDir, fsx, now }) {
  const x = fsx || nodefs;
  const stamp = typeof now === 'function' ? now() : new Date();
  if (!documentsDir) return { dir: oldDir, state: 'ancien', message: 'Dossier Documents introuvable : les données restent dans l\'ancien dossier.' };
  const target = newDataDir(documentsDir);
  try {
    if (hasData(x, target)) return { dir: target, state: 'nouveau', message: '' };
  } catch (e) { /* on continue */ }

  let oldHas = false;
  try { oldHas = hasData(x, oldDir); } catch (e) { oldHas = false; }

  if (!oldHas) {
    // Première installation : on crée directement le bon dossier.
    try {
      x.mkdirSync(target, { recursive: true });
      return { dir: target, state: 'neuf', message: '' };
    } catch (e) {
      return { dir: oldDir, state: 'ancien', message: 'Impossible de créer ' + target + ' (' + (e && e.message ? e.message : e) + ') : les données restent dans l\'ancien dossier.' };
    }
  }

  if (x.existsSync(path.join(oldDir, MOVED_MARKER))) {
    return { dir: oldDir, state: 'repli', message: 'Le dossier ' + target + ' est introuvable : on continue avec l\'ancien dossier, qui contient toujours les données.' };
  }

  // Déplacement : copie vérifiée, puis seulement bascule.
  const made = [];
  const cleanup = () => { for (const f of made) { try { x.rmSync(f, { force: true }); } catch (e) { /* tant pis */ } } };
  try {
    x.mkdirSync(target, { recursive: true });
    const tmpSuffix = '.deplacement-' + process.pid;
    const copied = [];
    for (const name of filesToMove()) {
      const src = path.join(oldDir, name);
      if (!x.existsSync(src)) continue;
      const tmp = path.join(target, name + tmpSuffix);
      made.push(tmp);
      x.copyFileSync(src, tmp);
      if (x.statSync(tmp).size !== x.statSync(src).size || sha256(x, tmp) !== sha256(x, src)) throw new Error('la copie de ' + name + ' ne correspond pas à l\'original');
      copied.push([tmp, path.join(target, name)]);
    }
    for (const [tmp, fin] of copied) { x.renameSync(tmp, fin); made.push(fin); }
    // Dernière vérification : le fichier principal est bien lisible à son nouvel emplacement.
    if (!hasData(x, target)) throw new Error('aucun fichier de données dans le nouveau dossier');
  } catch (e) {
    cleanup();
    return { dir: oldDir, state: 'ancien', message: 'Déplacement annulé (' + (e && e.message ? e.message : e) + ') : les données restent dans l\'ancien dossier.' };
  }
  try {
    x.writeFileSync(path.join(oldDir, MOVED_MARKER), markerText(target, stamp), 'utf8');
  } catch (e) { /* le déplacement est fait ; l'absence de note n'est pas grave */ }
  return { dir: target, state: 'migre', message: 'Données copiées vers ' + target + ' (l\'ancien dossier est conservé).' };
}

function markerText(target, date) {
  const d = date instanceof Date ? date.toISOString() : String(date);
  return [
    'Omni Gaming a déplacé ses données (' + d + ').',
    '',
    'Nouvel emplacement : ' + target,
    '',
    'Les fichiers de ce dossier (bibliotheque.json, reglages.json, journal.txt) sont des COPIES d\'avant le déplacement :',
    'Omni Gaming ne s\'en sert plus. Une fois que tu as vérifié que tout fonctionne, tu peux les supprimer.',
    'Les connexions aux comptes et les outils restent dans ce dossier d\'application : ne les supprime pas.',
    ''
  ].join('\r\n');
}

module.exports = {
  OMNI_DIR, DATA_DIR_NAME, SAVES_DIR_NAME, MOVED_MARKER, MOVED_FILES,
  omniRoot, newDataDir, savesDir, peekDataDir, resolveDataDir, filesToMove
};
