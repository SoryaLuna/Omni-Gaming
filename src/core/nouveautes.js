'use strict';
// Pop-up « Nouveautés » (0.38.2 ; 0.39.0 : entrée en haut ; 1.0 : seule la version 1.0 reste ici, les anciennes sont dans docs/historique-des-versions.md) : à la première ouverture après une installation ou une mise à jour, Omni Gaming montre en français simple ce qui a changé,
// pour que celles et ceux qui ne vont jamais sur GitHub le sachent quand même.
//
// Les notes sont écrites à la main ici (dans src/, donc dans l'application installée : notes-de-version.md, lui, n'y est pas). À chaque nouvelle version,
// on ajoute UNE entrée EN HAUT de NOTES (un test vérifie que la première entrée est bien la version du programme).
// Fonctions pures (testées) : le processus principal fournit la version installée et la dernière version déjà vue.

const NOTES = [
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
  },
  {
    version: '1.0.0',
    title: 'Omni Gaming 1.0 : langues, accueil guidé, itch.io et nouveaux affichages',
    items: [
      'Langues : Omni Gaming existe en français et en English (United States), au bureau comme en mode console. Les boutiques et le Social s\'ouvrent dans la même langue. Tu choisis dans Options › Général (ou à la première ouverture).',
      'Premier lancement : un écran de bienvenue pas à pas (langue, mode bureau ou console, connexion de tes comptes, mises à jour, quelques conseils). Chaque étape peut être passée. Il s\'affiche aussi une fois si tu viens d\'une version 0.40.3 ou plus ancienne.',
      'itch.io : connexion par clé API (ton mot de passe n\'est jamais vu), jeux possédés et jeux installés avec l\'application itch, et la boutique itch.io dans Boutiques. Pas encore essayé avec une vraie application itch : dis-moi ce qui ne va pas.',
      'Bibliothèque : deux nouvelles vues, « Liste » (une ligne par jeu) et « Détail » (un tableau qu\'on trie en cliquant sur une colonne) ; les favoris passent toujours en premier ; un filtre « Logiciel » pour les outils qui ne sont pas des jeux ; l\'espace requis et l\'espace utilisé sur la fiche d\'un jeu.',
      'Mode console : une barre de volume dans le Centre de contrôle (carte Son : glisse, molette, flèches ou LB / RB, et X pour couper le son), le choix du style des sons, trois styles d\'icônes, de petites lumières flottantes en fond (avec un interrupteur), la batterie d\'un PC portable, des onglets plus logiques et le clavier QWERTY avec l\'anglais.',
      'Mémoire : la bibliothèque ne garde plus que les jeux proches de l\'écran, et les pages de boutique ou de social que tu n\'utilises plus se ferment après 10 minutes (Discord et Element restent ouverts). Ctrl + R redémarre Omni Gaming (après confirmation) pour tout libérer. Au repos, quelques centaines de Mo.',
      'Corrections : tes clés API Steam et itch.io sont rangées dans un fichier privé, les fichiers .bat se lancent bien sous Windows, les jaquettes itch.io s\'affichent, et un message te propose de continuer ou de redémarrer après une erreur imprévue. Succès Steam : le nombre ne saute plus. Pas essayé sur un vrai Windows, un vrai Linux ni à la manette : dis-moi ce qui ne va pas.'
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
