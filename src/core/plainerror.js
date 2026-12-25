'use strict';
// Omni Gaming 1.3.12 (audit B7) : une erreur du système dite avec des mots simples. Avant, l'écran montrait par exemple « ENOSPC: no space left on
// device, write », ou un chemin complet avec le nom d'utilisateur de l'ordinateur. Le détail technique reste dans journal.txt.
const { maskUser } = require('./privacy');

const SAID = {
  ENOSPC: 'Le disque est plein : Omni n\'a pas pu enregistrer. Libère un peu de place, puis recommence.',
  EDQUOT: 'Le disque est plein : Omni n\'a pas pu enregistrer. Libère un peu de place, puis recommence.',
  EROFS: 'Ce dossier est protégé : Omni n\'a pas le droit d\'y écrire.',
  EACCES: 'Ce dossier est protégé : Omni n\'a pas le droit d\'y écrire.',
  EPERM: 'Ce dossier est protégé : Omni n\'a pas le droit d\'y écrire.',
  EBUSY: 'Un fichier est utilisé par un autre programme. Réessaie dans un instant.',
  ENOENT: 'Un fichier ou un dossier est introuvable : il a peut-être été déplacé ou supprimé.'
};

function plainError(e) {
  const said = e && SAID[e.code];
  if (said) return said;
  return 'Erreur inattendue : ' + maskUser(e && e.message ? e.message : e);
}

module.exports = { plainError, SAID };
