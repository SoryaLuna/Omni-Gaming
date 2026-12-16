'use strict';
// Pop-up « Nouveautés » (0.38.2 ; 0.39.0 : entrée en haut) : à la première ouverture après une installation ou une mise à jour, Omni Gaming montre en français simple ce qui a changé,
// pour que celles et ceux qui ne vont jamais sur GitHub le sachent quand même.
//
// Les notes sont écrites à la main ici (dans src/, donc dans l'application installée : notes-de-version.md, lui, n'y est pas). À chaque nouvelle version,
// on ajoute UNE entrée EN HAUT de NOTES (un test vérifie que la première entrée est bien la version du programme).
// Fonctions pures (testées) : le processus principal fournit la version installée et la dernière version déjà vue.

const NOTES = [
  {
    version: '0.40.3',
    title: 'Jeux installés mieux détectés, choix du mode au redémarrage',
    items: [
      'Jeux installés : Omni Gaming cherche aussi sur tes autres disques (Options › Outils › « Détection des jeux installés »), lit le nouveau launcher Epic, et considère « installé » un jeu dont tu as choisi le .exe à la main. Sous Linux, il lit aussi Heroic et Lutris. Lecture seule, et aucun jeu n\'est ajouté sans toi.',
      'Un bouton « Tester la détection des jeux installés » affiche un rapport clair (ce qui a été lu, retenu, écarté, et d\'où vient chaque « installé »). Tu peux le copier pour me l\'envoyer : ton nom d\'utilisateur du PC y est remplacé par « <utilisateur> ».',
      'Mode console : « Éteindre » et « Redémarrer » ouvrent la même fenêtre avec deux grandes cartes : au prochain démarrage, Omni Gaming s\'ouvre en mode console ou en mode bureau (ton dernier choix est rappelé). Windows et Linux.',
      'Mode console : la barre d\'aide du bas se clique à la souris. Nouvelle entrée « Écran » dans le menu du bas (avec au moins deux écrans) pour choisir l\'écran du mode console, avec « Garder cet écran ? » et un retour automatique au bout de 10 secondes.',
      'Succès Steam : si tu as mis ta clé API Steam, Omni Gaming l\'utilise d\'abord (méthode officielle, plus fiable) ; l\'ancienne méthode reste en secours. Le test de lecture dit clairement si ton profil est privé.',
      'Windows : l\'icône de la barre des tâches est celle du nouveau logo, et le raccourci du Bureau est recréé à l\'installation. Si l\'ancien logo reste sur une icône épinglée, détache-la et épingle-la à nouveau.',
      'Linux : un lien stable vers l\'AppImage évite que le raccourci, le démarrage automatique et l\'épingle cassent à chaque mise à jour (si ton épingle date d\'avant, épingle-la à nouveau une seule fois).'
    ]
  },
  {
    version: '0.40.2',
    title: 'Options du mode console, thèmes du prototype, succès et jeux installés',
    items: [
      'Mode console : le menu Options remplace entièrement l\'ancienne page « Réglages ». Connexion, Système et Options ont la même forme : la liste des catégories à gauche, les réglages à droite (la seule partie qui défile) et, en bas, une carte qui explique le réglage choisi. « Retour » ramène à la page d\'où tu viens.',
      'Mode console : « À quoi jouer ? », Social et Boutiques sont maintenant de vraies pages qui occupent tout l\'écran, comme au bureau. L\'espace vide qui apparaissait au-dessus de la Bibliothèque et des Collections après un passage par les Options est corrigé. À l\'accueil, le nom à côté de la miniature disparaît (il est déjà en bas) et le flou du fond est encore plus léger.',
      'Thèmes : Noir OLED, Océan, Forêt, Braise et Rose prennent les couleurs du prototype (au bureau comme en console), avec leur petite phrase. Réservés à la console : Sombre PS5, Clair PS5, Sombre Xbox Series, Clair Xbox Series. Les vignettes ont toutes la même taille. Pastilles de thème en haut à droite : Noir OLED, Sombre, Clair, Personnalisé (+ une pastille si tu choisis un autre thème).',
      'Clavier en mode console : « précédent / suivant » est sur les touches A et E (AZERTY) ou Q et E (QWERTY), selon la position des touches ; les flèches pour naviguer. Boutons de manette dessinés (croix, rond, carré, triangle, menu, stick, LB / RB…) au lieu de caractères qui s\'affichaient mal sous Windows.',
      'Succès Steam : lus pour tous tes jeux (possédés, installés, Steam Famille), pas seulement ceux auxquels tu as joué ; les jeux installés ou joués d\'abord, les autres au fil des synchronisations. Après la fermeture d\'un jeu, ses succès sont relus deux fois (peu après, puis quelques minutes plus tard).',
      'Jeux installés sans passer par Omni : la détection d\'Epic est plus tolérante (fiches avec BOM ou catégorie inhabituelle, identifiant différent, liste LauncherInstalled.dat) et le journal dit ce qui a été lu. Bureau : page Connexion plus soignée ; « Éléments refusés » affichait un texte technique à la place du nombre : corrigé.'
    ]
  },
  {
    version: '0.40.1',
    title: 'Barre de défilement du Panorama et orbite du satellite',
    items: [
      'Bibliothèque en mode Panorama : la barre de défilement de la liste des jeux a maintenant le même style que celles du reste d\'Omni Gaming (fine, arrondie, sans fond clair), dans tous les thèmes.',
      'Transition bureau <-> console : l\'orbite du logo ne se redresse plus au départ, elle garde son inclinaison pendant tout le film. Le satellite, avec sa petite traînée, tourne dessus sans que l\'orbite bouge.',
      'Le guide Linux ne parlait plus que des anciens « essais » : il est remis à jour. Rien d\'autre ne change ; tes jeux et tes réglages sont intacts.'
    ]
  },
  {
    version: '0.40.0',
    title: 'Nouveau logo, nouvelle interface et mode console refait',
    items: [
      'Nouvelle interface, pour le bureau comme pour la console : une barre en haut, des filtres dans un tiroir, une grande fiche de jeu, une mise en page qui s\'adapte à toutes les tailles d\'écran. L\'ancien style n\'existe plus ; « À quoi jouer ? » devient une page, et Social passe avant Boutiques avec sa page web en grand.',
      'Nouveau logo : un anneau en dégradé avec une orbite blanche et son satellite (barre du haut, transition, icône). Transition bureau <-> console : le logo garde son animation, le satellite tourne autour comme une lune, avec une petite traînée, et dessine la ligne blanche jusqu\'à sa place. Signature sonore de 3 secondes ; « Animations réduites » la coupe.',
      'Mode console : le bouton « Options » en haut a disparu (Start / Menu, M, C ou Échap sur l\'accueil ouvre le menu du bas : Collections, Favoris, À quoi jouer ?, Social, Boutique, Options, Arrêt…). Boutons et raccourcis en verre, dans le même style que ce menu ; les touches s\'affichent aux couleurs de ta manette (Xbox, PlayStation). Flou du fond un peu réduit, sons de navigation accordés à la signature.',
      'La taille de l\'interface est maintenant séparée : une pour le bureau, une pour la console (Options › Apparence : sur le bureau tu vois les deux lignes ; en mode console, tu règles celle de la console). « Voir en direct » est retiré (la miniature de chaque taille reste). L\'onglet « Essais » aussi : durée de la transition, « Voir la transition » et « Effets du fond » sont dans Options › Mode console.',
      'Accessibilité : la police OpenDyslexic est maintenant fournie avec Omni Gaming (elle est bien différente de « Lisible »), et « Ne pas compter sur la couleur » est activé au départ (les pastilles des lanceurs portent leur lettre). Si tu l\'avais décoché, ton choix est gardé.',
      'Le zip est rangé par usage : après l\'avoir copié, lance windows\\Nettoyer-ancienne-version.bat. Pas essayé sur un vrai Windows ni un vrai Linux, ni écouté au haut-parleur (captures et tests automatiques seulement) : dis-moi ce qui ne te plaît pas.'
    ]
  },
  {
    version: '0.39.0',
    title: 'Options mieux rangées, Aide, accessibilité et mode console plus pratique',
    items: [
      'Options : les réglages sont rangés en cartes sur plusieurs colonnes (plus besoin de défiler sur un écran Full HD) et une barre « Rechercher un réglage » trouve tout de suite le bon. Nouvel onglet « Aide » (comment ça marche, légende des icônes, raccourcis, questions fréquentes) ; le petit « ? » à côté du bouton du mode console y mène.',
      'Nouvel onglet « Accessibilité » : police et espacement adaptés à la dyslexie, filtres pour les différentes formes de daltonisme, mode sans couleur (achromatopsie), contraste renforcé, contour de sélection épais, animations réduites, zones à cliquer plus grandes. Les thèmes s\'aperçoivent en direct et les tailles d\'interface en miniature, avant de les garder.',
      'Bibliothèque : le mode Panorama a un bouton « Fiche du jeu » et affiche ses grandes images bien plus vite ; les affichages « Icône » et « Liste » sont retirés (ton choix passe automatiquement à « Jaquettes » ou « Panorama ») ; « Lancés récemment » met les jeux installés avant les autres ; un trophée d\'or marque les jeux terminés à 100 %.',
      'Steam Famille : Omni lit maintenant la liste des jeux partagés par ta famille avec ta connexion Steam (désactivable dans Options › Général) et écrit « Steam famille » suivi du nom du propriétaire. Je n\'ai pas pu essayer avec un vrai compte Steam : dis-moi si la liste est bien celle de ta famille.',
      'Jeux : un bandeau « … est en cours » avec un bouton « Forcer la fermeture » (bureau et console) pour les jeux qui ne se ferment pas bien ; retour d\'Omni corrigé pour Forza Horizon lancé depuis le Microsoft Store ; les sauvegardes de jeux sont rangées dans des dossiers datés (« 2026-12-15 14h30m05s »).',
      'Mises à jour : quand la nouvelle version est prête, Omni redémarre tout seul après un décompte de 3 secondes que tu peux annuler (désactivable). Sous Linux, l\'AppImage se relance bien après la mise à jour et le raccourci épinglé à la barre des tâches suit le nouveau fichier.',
      'Mode console : Ctrl + F ouvre la recherche, la souris met en surbrillance ce qu\'elle survole, et un bouton « Trier » (comme sur le bureau) apparaît dans la bibliothèque. Element peut maintenant utiliser le micro, le partage d\'écran et les notifications, comme Discord.'
    ]
  },
  {
    version: '0.38.2',
    title: 'Omni Gaming retrouve sa place et revient après le jeu',
    items: [
      'Omni Gaming se souvient de sa position et de sa taille : au démarrage, il se remet là où tu l\'avais laissé, y compris sur un deuxième écran. Si cet écran n\'est plus branché, il s\'ouvre au centre comme avant.',
      'Quand tu lances un jeu, Omni Gaming se réduit puis revient devant quand tu fermes le jeu. Ça marche maintenant aussi sous Linux, et la détection du jeu en cours est plus fiable (pour un jeu Steam, c\'est Steam qui dit quel jeu tourne).',
      'Si Omni Gaming est sur un écran secondaire, il reste affiché pendant que tu joues, puisque le jeu s\'ouvre sur l\'écran principal.',
      'Succès Steam : une nouvelle façon, plus rapide, de lire le nombre de succès débloqués de tous tes jeux d\'un coup, et un bouton « Tester la lecture des succès » sur la page Connexion, à côté de Steam. Il affiche un rapport sans aucun mot de passe ni jeton, que tu peux copier et envoyer si les succès ne se mettent pas à jour.',
      'Ce pop-up : les nouveautés s\'affichent une fois à chaque nouvelle version. Tu peux les relire à tout moment dans Options › Outils.'
    ]
  },
  {
    version: '0.38.1',
    title: 'Linux : Epic et GOG sans Python, Steam mieux trouvé',
    items: [
      'Sous Linux, Epic et GOG fonctionnent aussi quand le système n\'a pas Python (GLF-OS, NixOS…) : Omni Gaming télécharge tout seul un Python autonome, une seule fois, et le garde dans son propre dossier.',
      'Les messages d\'erreur des outils disent ce que le système a vraiment répondu, ce qui aide à comprendre un problème.',
      'Linux : plus d\'endroits où chercher Steam (dossier personnalisé, Debian/Ubuntu, paquet Snap, Flatpak).',
      'Succès Steam : le journal est beaucoup moins bavard.',
      'Les vérifications automatiques de la publication sont devenues plus fiables.'
    ]
  },
  {
    version: '0.38.0',
    title: 'Omni Gaming existe sous Linux',
    items: [
      'Version Linux (AppImage) avec le même numéro de version que Windows : même interface, mode console, thèmes, filtres, boutiques et succès.',
      'Mises à jour automatiques de l\'AppImage, raccourci dans le menu des applications pour l\'épingler à la barre des tâches, et démarrage avec le PC.',
      'Nouveaux thèmes prédéfinis (Océan, Forêt, Braise, Rose) et thème personnalisé avec « Annuler » / « Rétablir ».',
      'Nouvelles couleurs de plateformes, plus faciles à distinguer.'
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
function latest(current, count) {
  const cur = cleanSeen(current);
  return NOTES.filter(n => !cur || compare(n.version, cur) <= 0).slice(0, Math.max(1, count || MAX_SHOWN)).map(copyNote);
}

// Notes à montrer maintenant : celles de toutes les versions plus récentes que la dernière vue, jusqu'à la version installée.
// Rien d'enregistré (première installation, ou première fois avec cette fonction) : seulement la version installée.
function pending(seen, current) {
  const cur = cleanSeen(current);
  if (!cur) return [];
  const last = cleanSeen(seen);
  if (last && compare(last, cur) >= 0) return [];   // déjà vue (ou version plus ancienne qu'avant : retour en arrière, rien à annoncer)
  if (!last) return latest(cur, 1);
  return NOTES.filter(n => compare(n.version, last) > 0 && compare(n.version, cur) <= 0).slice(0, MAX_SHOWN).map(copyNote);
}

module.exports = { NOTES, MAX_SHOWN, cleanSeen, compare, latest, pending };
