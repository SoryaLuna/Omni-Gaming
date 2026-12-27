'use strict';
// Pop-up « Nouveautés » (0.38.2 ; 0.39.0 : entrée en haut ; 1.0 : les anciennes versions sont dans docs/historique-des-versions.md ; 1.1.1 : la version en cours et la précédente publique) : à la première ouverture après une installation ou une mise à jour, Omni montre en français simple ce qui a changé,
// pour que celles et ceux qui ne vont jamais sur GitHub le sachent quand même.
//
// Les notes sont écrites à la main ici (dans src/, donc dans l'application installée : notes-de-version.md, lui, n'y est pas). À chaque nouvelle version,
// on ajoute UNE entrée EN HAUT de NOTES (un test vérifie que la première entrée est bien la version du programme).
// Fonctions pures (testées) : le processus principal fournit la version installée et la dernière version déjà vue.

const NOTES = [
  {
    version: '2.0.0',
    title: 'Omni 2.0 : sur ton téléphone, cartes neuves et mode console revu',
    items: [
      'Omni arrive sur Android : tes jeux, tes collections, la roue, les boosters et la Lecture dans ta poche. Un QR code sur le PC les envoie au téléphone, et les cartes gagnées des deux côtés s\'additionnent.',
      'Les cartes des boosters sont redessinées, et les pages du classeur se tournent avec un bruit de papier, au bureau comme en mode console.',
      'Mode console : style PS5 ou Xbox, clavier à l\'écran, Options rangées comme au bureau avec une recherche, et des déplacements à la manette qui ne sautent plus de rangée.',
      '« Lecture », dans Multimédia : ajoute tes sites et reprends là où tu t\'étais arrêté, sur le PC comme sur le téléphone.',
      '« Premier démarrage du PC » installe tes logiciels et propose des réglages pour Windows ou Linux. Les réglages peuvent être annulés.',
      'Linux : les jeux Epic, GOG et Amazon repartent sur GLF OS, un bouton ouvre le pare-feu pour le téléphone, et un autre autorise la manette à servir de souris sur les sites.'
    ]
  },
  {
    version: '1.4.0',
    title: 'Omni 1.4 : Multimédia à la manette et cartes à collectionner',
    items: [
      'Nouvelle page « Multimédia » : Netflix, Prime Video, HBO Max, Disney+, Spotify et tes propres sites s\'ouvrent depuis Omni, au bureau comme en mode console.',
      'Tu les commandes à la manette. « Select » maintenu ramène à Omni sans fermer la page, « Select + Start » maintenus la ferment. Avec plusieurs écrans, Omni te demande sur lequel l\'afficher.',
      'Un antipub (AdGuard ou uBlock Origin) s\'ajoute tout seul, et un mini lecteur apparaît quand quelque chose joue. « Ranger » et « Afficher les masquées » organisent tes plateformes.',
      'YouTube s\'ouvre en fenêtre ordinaire, sinon il coupe ses vidéos au bout d\'une minute environ. Sous Windows, la manette y déplace la souris ; sous Linux, prends la souris et le clavier.',
      '« Pour toi » > « Collection de cartes » : un booster par heure, sept raretés et un classeur à remplir. La Roue des choix a aussi une roue « Ma bibliothèque », toujours à jour.',
      'Discord, Element et Chat Steam : les liens s\'ouvrent dans ton navigateur, et les vidéos passent en vrai plein écran.',
      'Corrections : Social et Boutiques après une coupure d\'Internet, démarrage bloqué par un jeu abîmé, messages plus clairs, et installation des jeux et des launchers sur Bazzite et CachyOS.'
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
