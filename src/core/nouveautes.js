'use strict';
// Pop-up « Nouveautés » (0.38.2 ; 0.39.0 : entrée en haut ; 1.0 : les anciennes versions sont dans docs/historique-des-versions.md ; 1.1.1 : la version en cours et la précédente publique) : à la première ouverture après une installation ou une mise à jour, Omni Gaming montre en français simple ce qui a changé,
// pour que celles et ceux qui ne vont jamais sur GitHub le sachent quand même.
//
// Les notes sont écrites à la main ici (dans src/, donc dans l'application installée : notes-de-version.md, lui, n'y est pas). À chaque nouvelle version,
// on ajoute UNE entrée EN HAUT de NOTES (un test vérifie que la première entrée est bien la version du programme).
// Fonctions pures (testées) : le processus principal fournit la version installée et la dernière version déjà vue.

const NOTES = [
  {
    version: '1.2.0',
    title: 'Omni Gaming 1.2 : installations, Roue des choix, « Pour toi »',
    items: [
      'Windows : installe tes jeux Epic, GOG, Amazon et Steam depuis Omni, sur le disque de ton choix. La page « Téléchargements » permet de mettre en pause, reprendre et changer l\'ordre.',
      'Steam : pour les téléchargements, connecte-toi avec le QR code, ou tape ton mot de passe dans Omni : il est donné à l\'outil Aurelia puis oublié.',
      'La « Roue des choix » est intégrée, au bureau comme à la manette, avec un booster : un paquet de 10 cartes à déchirer, la dernière désigne le jeu.',
      'Nouvelle page « Pour toi » : notifications, jeux offerts, liste de souhaits Steam, statistiques, captures et amis. La fiche d\'un jeu montre aussi ses DLC et son suivi.',
      'Mode console : curseur à la manette, sons façon PS5 ou Xbox, écran de veille et boutons échangeables. Au bureau, les Options sont rangées par rubriques à gauche.',
      'Sécurité : une sauvegarde importée ne change plus le programme d\'un jeu sans ton accord, les fenêtres de connexion affichent le nom du site et F12 ne fait plus rien.',
      'Linux : Omni peut installer directement les jeux Epic, GOG et Amazon, lancés avec Proton ou Wine. Pas encore essayé avec un vrai compte sur un vrai PC.'
    ]
  },
  {
    version: '1.1.0',
    title: 'Omni Gaming 1.1 : Heroic, Faugus et Lutris sous Linux, Panorama',
    items: [
      'Linux : « Installer » un jeu GOG, Epic ou Amazon ouvre maintenant Heroic sur ce jeu, au lieu de chercher les launchers officiels (qui n\'existent pas sous Linux). Heroic te demande de confirmer l\'installation ; il faut être connecté à la boutique dans Heroic. Pas encore essayé avec un vrai Heroic.',
      'Linux : les jeux EA, Battle.net… installés avec Faugus Launcher (natif ou Flatpak) sont reconnus après une synchronisation et se lancent avec « Jouer », au bureau comme en mode console. Omni Gaming ne fait que lire la liste de Faugus. Pas encore essayé avec un vrai Faugus.',
      'Linux : Lutris est aussi reconnu pour Battle.net, Epic et itch.io, et le bouton « Jouer » apparaît pour un jeu vu par Heroic, Lutris ou Faugus même quand le launcher d\'origine n\'a pas de lien de lancement (EA, Battle.net).',
      'Linux : « Mettre à jour » ouvre aussi Heroic pour GOG, Epic et Amazon ; si Heroic, Faugus ou Lutris est introuvable, un message te le dit. Rien ne change sous Windows ni pour les jeux Steam.',
      'Panorama (Windows et Linux) : en revenant de la fiche d\'un jeu, la liste de gauche reste au même endroit au lieu de remonter tout en haut.'
    ]
  }
];

const VERSION_RE = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const MAX_SHOWN = 3;   // jamais plus de trois versions d'un coup : un pop-up, pas un roman

// Dernière version vue, telle qu'enregistrée : « 0.38.2 » ou rien.
function cleanSeen(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return VERSION_RE.test(s) ? s : '';
}

// -1, 0, 1 ; une version illisible vaut 0.0.0.
function compare(a, b) {
  const p = v => { const m = VERSION_RE.exec(String(v || '').trim()); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]; };
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

const copyNote = n => ({ version: n.version, title: n.title, items: n.items.slice() });

// Les dernières notes (de la plus récente à la plus ancienne), sans dépasser la version installée.
function latest(current, count, notes) {
  const cur = cleanSeen(current);
  return (notes || NOTES).filter(n => !cur || compare(n.version, cur) <= 0).slice(0, Math.max(1, count || MAX_SHOWN)).map(copyNote);
}

// Notes à montrer maintenant : celles de toutes les versions plus récentes que la dernière vue, jusqu'à la version installée.
// Rien d'enregistré (première installation, ou première fois avec cette fonction) : seulement la version installée.
function pending(seen, current, notes) {
  const cur = cleanSeen(current);
  if (!cur) return [];
  const last = cleanSeen(seen);
  if (last && compare(last, cur) >= 0) return [];   // déjà vue (ou version plus ancienne qu'avant : retour en arrière, rien à annoncer)
  if (!last) return latest(cur, 1, notes);
  return (notes || NOTES).filter(n => compare(n.version, last) > 0 && compare(n.version, cur) <= 0).slice(0, MAX_SHOWN).map(copyNote);
}

module.exports = { NOTES, MAX_SHOWN, cleanSeen, compare, latest, pending };
