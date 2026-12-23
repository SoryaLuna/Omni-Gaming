'use strict';
// Contenu de l'onglet « Aide » (Options > Aide) : comment fonctionne Omni Gaming, légende des petites icônes, raccourcis, questions fréquentes.
// Module pur (aucune dépendance au navigateur) : chargé par la page, et testé par Node (chaque nom de bouton cité doit exister dans l'application).
// Règle : on n'y décrit QUE ce que l'application fait vraiment ; tout nom de bouton ou de page est écrit exactement comme à l'écran.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniHelp = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // kind : 'text' (paragraphes + étapes), 'terms' (terme : explication), 'legend' (petite icône : sens), 'keys' (touche : action), 'faq' (question : réponse)
  const SECTIONS = [
    {
      id: 'start', title: 'Premiers pas', kind: 'text',
      paras: [
        'Omni Gaming réunit tes jeux (Steam, Epic, GOG, Amazon, EA, Ubisoft, Battle.net, Xbox, Rockstar…) dans une seule bibliothèque. Il ne remplace pas tes launchers : pour installer un jeu, il ouvre le launcher concerné ou, sous Windows, télécharge lui-même certains jeux ; pour mettre à jour, il ouvre le launcher ; pour lancer un jeu, il le démarre directement.',
        'Rien n\'est modifié dans tes jeux ni dans tes launchers : Omni Gaming lit seulement ce qu\'ils montrent (jeux installés sur ce PC, liste de ton compte). La connexion à tes comptes se fait sur le site officiel de chaque launcher ; une seule exception, les téléchargements Steam (voir « Ce qu\'Omni fait avec tes données »).'
      ],
      steps: [
        'Ouvre la page « Connexion » et connecte tes comptes (Steam, Epic, GOG…). C\'est facultatif : les jeux déjà installés sur ce PC sont trouvés tout seuls.',
        'Clique sur « Synchroniser » dans la bibliothèque : tes jeux arrivent de tous les launchers, les doublons sont regroupés.',
        'Les descriptions, genres et images se complètent ensuite automatiquement (Options > Mes jeux).',
        'Clique sur un jeu pour ouvrir sa fiche, puis sur « Lancer » ou « Installer ».'
      ]
    },
    {
      id: 'library', title: 'La bibliothèque', kind: 'terms',
      items: [
        ['Affichages', '« Jaquettes » (grandes images) ou « Panorama » (liste à gauche, grande fiche à droite). Le bouton d\'affichage est en haut à droite de la bibliothèque.'],
        ['Recherche', 'La loupe en haut cherche un jeu ou un launcher. Raccourci : Ctrl + F, ou la touche « / ».'],
        ['Raccourcis clavier', 'Ctrl + F cherche un jeu et Ctrl + R redémarre Omni. Options > Manette et clavier permet d\'en choisir d\'autres et d\'en ajouter.'],
        ['Onglets rapides', 'Tous, Installés, Favoris, Récemment joués, Doublons et Steam Famille : un clic pour filtrer. Les jeux installés passent avant les jeux non installés dans « Récemment joués ».'],
        ['Filtres et tri', 'Le bouton « Filtres », à gauche de « Toutes les plateformes », montre ou cache « Trié par », les genres, les catégories, le studio et le temps de jeu ; les filtres actifs s\'affichent en pastilles que tu peux retirer une à une.'],
        ['Favoris et catégories', 'L\'étoile met un jeu en favori. L\'icône « calques » range un jeu dans tes propres catégories (« Mes catégories »), que tu retrouves dans « Collections ».'],
        ['Fiche d\'un jeu', 'Succès, temps de jeu, dernier lancement, taille sur le disque, description, sources (un jeu possédé sur plusieurs launchers n\'a qu\'une fiche). « Modifier les infos » corrige titre, genres, studio, heures… sans être écrasé par les mises à jour.'],
        ['Collections', 'Regroupements automatiques (genres, sagas…) et tes catégories personnelles.'],
        ['À quoi jouer ?', 'Quelques questions rapides, puis 1 à 3 jeux de ta bibliothèque qui correspondent à ton envie du moment. Le bouton « Roue des choix » ouvre aussi une roue à tirer au sort.'],
        ['Roue des choix', 'Écris tes choix (jeux, films, repas…) et tourne la roue. Au bureau tu crées et modifies tes roues ; en mode console tu en choisis une, tu peux en importer une (bouton « Importer ») et tu joues à la manette. Le mode Soirée rend moins probables les choix déjà tirés. L\'image à partager reprend le style et les couleurs de la roue. Tes sauvegardes vont dans Documents > Omni > Roue Des choix.']
      ]
    },
    {
      id: 'legend', title: 'Légende : les petites icônes', kind: 'legend',
      items: [
        ['inst', 'Pastille verte avec une coche', 'Le jeu est installé sur ce PC.'],
        ['upd', 'Pastille orange avec une flèche', 'Une mise à jour est disponible : elle se télécharge dans le launcher (le bouton « Mettre à jour » l\'ouvre).'],
        ['gold', 'Trophée d\'or', 'Tous les succès du jeu sont obtenus (100 %).'],
        ['fav', 'Étoile', 'Jeu en favori.'],
        ['dup', 'Sur 2 launchers (ou plus)', 'Tu possèdes ce jeu sur plusieurs launchers : une seule fiche les regroupe.'],
        ['family', 'Steam Famille', 'Jeu prêté par un proche de ta famille Steam : tu y joues sans le posséder. Le nom du propriétaire est affiché quand Omni le connaît.'],
        ['dots', 'Petits ronds de couleur', 'Un rond par launcher qui possède ce jeu (couleur propre à chaque launcher).'],
        ['run', 'Bandeau « … est en cours »', 'Un jeu lancé depuis Omni est en cours. Le bouton « Forcer la fermeture » sert quand un jeu ne se ferme pas complètement.']
      ]
    },
    {
      id: 'play', title: 'Lancer, installer, mettre à jour', kind: 'terms',
      items: [
        ['Lancer', 'Démarre le jeu depuis le launcher qui le possède. Pendant la partie, Omni se réduit pour laisser la place au jeu (réglable dans Options > Mode console) et revient devant à la fin de la partie. Si Omni est sur un autre écran que le jeu, il reste affiché.'],
        ['Après la partie', 'Omni synchronise tout seul (heures de jeu, succès). Pour l\'arrêter : Options > Mes jeux > « Synchroniser après chaque partie ».'],
        ['Temps de jeu', 'Omni compte le temps pendant lequel le programme du jeu tourne (il regarde seulement si le programme est ouvert). Pour Steam, il garde aussi les heures de Steam et affiche la plus grande des deux, sans jamais les additionner.'],
        ['Installer', 'Sous Windows, selon le jeu, Omni le télécharge lui-même (tu choisis le disque) ou passe par son launcher ou par Heroic. Quand plusieurs façons sont possibles, une fenêtre te laisse choisir : « Directement dans Omni », « Via Heroic », « Via Steam », « Via Epic Games Launcher » ou « Via Aurelia ». Avec Heroic, Omni l\'ouvre et copie le nom du jeu : colle-le dans sa recherche (Ctrl + V), ouvre le jeu et clique sur « Installer ». Quand le launcher s\'ouvre, une petite fenêtre rappelle d\'abord la place disponible (Options > Mises à jour et PC > « Rappeler l\'espace disponible avant d\'installer un jeu »). Sous Linux, Omni peut aussi télécharger les jeux Epic, GOG et Amazon (voir la question sur Linux). Une fois le jeu installé, Omni le remarque tout seul, sans synchroniser.'],
        ['Raccourci sur le Bureau', 'Au bureau, la fiche d\'un jeu installé propose « Raccourci sur le Bureau » : une icône qui lance ce jeu. Tu peux aussi cocher la case du raccourci au moment d\'installer un jeu.'],
        ['Succès', 'Les succès Steam se lisent avec ta connexion Steam. Si les nombres ne bougent pas : page « Connexion » > « Tester la lecture des succès » ; dans la fiche, « Actualiser les succès ».'],
        ['Sauvegardes de jeux', 'Options > Sauvegardes et données > Sauvegardes de jeux : Omni copie les sauvegardes de tes jeux (base publique Ludusavi / PCGamingWiki) dans Documents > Omni > Sauvegarde jeux, avec les 5 dernières versions (nom du dossier : date puis heure). « Restaurer » remet chaque fichier à l\'endroit exact où le jeu l\'attend sur ce PC ; ce qui existait juste avant est mis de côté, et « Annuler la dernière restauration » le remet.']
      ]
    },
    {
      id: 'console', title: 'Mode console et manette', kind: 'keys',
      intro: 'Le mode console passe l\'application en plein écran avec une grande interface pensée pour une télé. Bouton « Passer en mode console » en haut (ou Options > Mode console) ; il se pilote à la manette, au clavier ou à la souris. En haut : « Accueil », « Bibliothèque », « Collections », « Favoris » et « À quoi jouer ? » ; tout le reste est dans le menu du bas.',
      items: [
        ['A / Entrée / clic', 'Valider, ouvrir, lancer'],
        ['B / Échap', 'Retour (sur l\'accueil, il ouvre le menu du bas)'],
        ['X', 'Détails du jeu'],
        ['Y', 'Ajouter ou retirer des favoris'],
        ['LB / RB  ou  A / E', 'Passer d\'une section à l\'autre (les cinq du haut, ou les pages des réglages). Au clavier, c\'est la position des touches : A et E sur un clavier AZERTY, Q et E sur un clavier QWERTY'],
        ['LT / RT', 'Page précédente / suivante'],
        ['Bouton Menu (≡)  ou  M  ou  C', 'Ouvrir le menu du bas (pages, Activité, Manette, Son, Arrêt)'],
        ['R3 (stick droit enfoncé)', 'Curseur à la manette, aussi dans les Boutiques et Social : stick gauche pour le déplacer, A pour cliquer, B pour le quitter, stick droit pour faire défiler. Avec une manette Sony, le pavé tactile le déplace aussi.'],
        ['Ctrl + F', 'Rechercher un jeu (bibliothèque)'],
        ['Changer les boutons', 'Options > Manette et clavier > « Boutons de la manette » : deux boutons s\'échangent.'],
        ['Dans la roue des choix', 'A : tourner · X : soirée · Y : style · LB / RB : mode · LT / RT : changer de roue · B : retour']
      ]
    },
    {
      id: 'data', title: 'Ce qu\'Omni fait avec tes données', kind: 'text',
      paras: [
        'Sur ton PC : ta bibliothèque, tes réglages et le journal sont dans Documents › Omni › Mes Données. Les connexions à tes comptes (jetons et cookies) et tes clés d\'API sont dans le dossier de l\'application. Omni ne les chiffre pas lui-même : c\'est ta session Windows ou Linux qui les protège.',
        'Tes mots de passe : la connexion aux launchers se fait sur leur page officielle, Omni ne les voit pas. Une exception : les cases Steam « téléchargements » de la page Connexion, où le mot de passe est donné à Aurelia puis oublié (le QR code reste possible). Le journal ne contient ni mot de passe, ni jeton, ni code, et tu peux l\'effacer.',
        'Vers Internet : les launchers et boutiques que tu ouvres ou connectes (tes jeux, les téléchargements), la boutique Steam (images, descriptions, actualités, prix de ta liste de souhaits ; ton identifiant Steam si tu importes ta liste), la boutique Epic (jeux offerts), ProtonDB (numéro Steam du jeu, sur sa fiche), l\'API Steam avec ta clé (onglet « Amis »), GitHub et npm (mises à jour d\'Omni, de ses outils et d\'Electron).',
        'Avec un dossier de synchronisation choisi, Omni y écrit « omni-synchro.zip » : préférences, favoris, notes, suivi et catégories, sans connexions, clés ni chemins des jeux. L\'import depuis Heroic ou GOG Galaxy lit seulement leur liste de jeux.',
        'Omni n\'a pas de serveur à lui : aucune statistique ni aucun suivi ne sont envoyés à son auteur. Les liens Instant Gaming portent son identifiant partenaire (un achat le soutient).'
      ]
    },
    {
      id: 'faq', title: 'Questions fréquentes', kind: 'faq',
      items: [
        ['Une mise à jour pose problème : comment revenir en arrière ?', 'Options > Mises à jour et PC > « Versions précédentes » ouvre la page des versions. Télécharge la version d\'avant et installe-la par-dessus : tes données sont gardées.'],
        ['Omni ne revient pas devant quand je ferme un jeu.', 'Omni se réduit au lancement et revient quand il reconnaît que le jeu est fermé. Si le jeu n\'est pas reconnu (programme introuvable, jeu qui se relance lui-même…), Omni reste réduit : clique sur son icône dans la barre des tâches. Le journal (Options > Mises à jour et PC > « Voir le journal ») dit alors « le jeu n\'a pas été reconnu » ; envoie ces lignes pour qu\'on corrige le cas. Tu peux aussi décocher « Mettre Omni Gaming au second plan quand un jeu se lance » dans Options > Mode console.'],
        ['Omni croit qu\'un jeu tourne encore alors qu\'il est fermé.', 'Un petit bandeau « … est en cours » apparaît en bas de la fenêtre. « Forcer la fermeture » ferme de force les programmes du jeu (tu confirmes avant) ; en mode console, la fenêtre « Quitter » propose aussi « Le jeu est fermé » pour simplement oublier la partie.'],
        ['Mes succès Steam ne sont pas à jour.', 'Vérifie que tu es connecté à Steam (page « Connexion »). Le bouton « Tester la lecture des succès » (page « Connexion ») explique ce que Steam répond ; son rapport peut être copié et envoyé. Dans une fiche, « Actualiser les succès » relit un jeu. Certains jeux n\'ont pas de succès, ou pas de texte en français (c\'est l\'éditeur qui fournit les traductions, Omni ne traduit rien lui-même). Pour que la liste détaillée des succès se lise de façon fiable, indique ta clé API Steam (gratuite) dans Options, et mets « Détails des jeux » sur Public dans la confidentialité de ton profil Steam.'],
        ['Un jeu installé n\'apparaît pas comme « installé ».', 'Options > Mes jeux > « Tester la détection des jeux installés » : Omni relit ton PC et te dit, launcher par launcher, ce qu\'il a trouvé, ce qu\'il a écarté et pourquoi. « Copier le rapport » le met dans ton presse-papiers (ton nom d\'utilisateur est remplacé par « <utilisateur> »). Tu peux aussi, dans la fiche du jeu, « Modifier les infos » et indiquer le fichier à lancer : s\'il existe, le jeu passe à « installé ».'],
        ['Le logo n\'est pas à jour dans la barre des tâches de Windows.', 'Windows garde l\'ancienne icône d\'un raccourci épinglé. Détache Omni Gaming de la barre des tâches (clic droit > Détacher), puis rouvre-le et épingle-le de nouveau. Omni Gaming ne vide jamais le cache d\'icônes de Windows à ta place.'],
        ['Je dois me reconnecter à un launcher à chaque démarrage.', 'Omni garde les connexions d\'un démarrage à l\'autre. Si l\'une se perd quand même (Battle.net, par exemple), copie le journal (Options > Mises à jour et PC > « Voir le journal ») : les lignes qui commencent par « Connexion » et le nom du launcher disent ce que le site répond, sans jamais montrer un mot de passe.'],
        ['La taille de l\'interface change aussi dans l\'autre mode ?', 'Non : le mode bureau et le mode console ont chacun leur taille. Options > Apparence règle celle du bureau (et, plus bas, celle de la console sans y entrer) ; dans le mode console, Réglages > Taille de l\'interface règle celle de la console. L\'un ne touche jamais l\'autre.'],
        ['Où sont les filtres de la bibliothèque ?', 'Derrière le bouton « Filtres », à gauche de « Toutes les plateformes ». Le nombre de filtres choisis est écrit sur le bouton, les filtres actifs restent affichés en pastilles, et la touche Échap les referme.'],
        ['Dans le mode console, où sont Social, Boutique, Options et l\'arrêt du PC ?', 'Dans le menu du bas. Appuie sur Menu (≡ ou Start) à la manette, sur M ou C au clavier (ou sur Échap / B depuis l\'accueil) : il montre toutes les pages et le bouton « Arrêt » (éteindre et redémarrer, avec le choix du mode console ou bureau au prochain démarrage ; quitter le mode console ; quitter Omni ; toujours avec une confirmation). Social et Boutique s\'ouvrent sur tout l\'écran : utilise la souris et le clavier (ou le curseur à la manette : appuie sur R3, le stick droit enfoncé), puis « Retour ».'],
        ['Omni Gaming prend beaucoup de mémoire (RAM).', 'Au repos, Omni Gaming en utilise quelques centaines de Mo. Quand les boutiques, le Social et une grande bibliothèque d\'images restent ouverts, il peut monter jusqu\'à environ 2 Go. Pour la libérer : redémarre Omni Gaming avec Ctrl + R (il demande « Redémarrer Omni ? » avant), il se rouvre dans le même mode. Tu ne perds rien.'],
        ['Comment changer la langue ?', 'Options > Général > Langue : Français ou English (United States). Le changement est immédiat, au bureau comme en mode console ; les boutiques et le Social s\'ouvrent dans la même langue. Seul le journal technique reste en français.'],
        ['Comment connecter itch.io ?', 'Page « Connexion » > itch.io : colle ta clé API itch.io (créée sur le site d\'itch.io, dans tes paramètres). Omni Gaming ne voit jamais ton mot de passe. Tes jeux possédés sont lus avec cette clé, et les jeux installés avec l\'application itch sont trouvés tout seuls.'],
        ['Où sont mes données ?', 'Ta bibliothèque et tes réglages sont dans Documents > Omni > Mes Données ; les sauvegardes de jeux dans Documents > Omni > Sauvegarde jeux. Options > Sauvegardes et données permet d\'exporter et d\'importer (utile pour changer de PC).'],
        ['Comment restaurer une sauvegarde de jeu ?', 'Options > Sauvegardes et données > Sauvegardes de jeux, ouvre le jeu, choisis une version et clique sur « Restaurer ». Ferme le jeu avant. Chaque fichier est vérifié ; si la version est abîmée, rien n\'est changé.'],
        ['Comment désinstaller un jeu ?', 'Sur sa fiche, « Désinstaller ». Si son launcher n\'est pas installé (Windows), Omni ouvre le désinstalleur du jeu, ou met son dossier à la Corbeille, toujours après confirmation.'],
        ['Comment désinstaller Omni ou le remettre à zéro ?', 'Options > Sauvegardes et données > « Remise à zéro et désinstallation ». Tu peux remettre Omni à zéro, le désinstaller en gardant tes données ou en supprimant tout, et le réinstaller. Tes jeux et leurs sauvegardes ne sont jamais supprimés.'],
        ['Comment mettre en pause ou reprendre un téléchargement ?', 'Page « Téléchargements » : « Mettre en pause », « Reprendre », « Passer en premier ». La liste est gardée si tu fermes Omni ou éteins le PC, et un téléchargement coupé par Internet reprend tout seul.'],
        ['Comment mettre à jour ou réparer un jeu ?', 'Pour un jeu installé par Omni : « Mettre à jour » ou « Vérifier les fichiers » sur sa fiche, ou « Chercher les mises à jour » en bas de la page « Téléchargements ». Les autres jeux sont mis à jour par leur launcher.'],
        ['Où voir les DLC d\'un jeu ?', 'Sur sa fiche, cadre « DLC » (Steam, Epic, GOG), jeu installé ou pas. « Possédé » demande d\'être connecté à la boutique dans la page « Connexion ».'],
        ['Installer un jeu Epic, GOG ou Amazon sous Linux, ça marche comment ?', 'Omni télécharge la version Windows du jeu dans « Omni Games » (dossier personnel, ou le disque choisi), puis le lance avec Proton (« umu-launcher ») ou Wine. Il faut en avoir un installé. Chaque jeu a son dossier Proton dans « Omni Games/Prefixes » : il contient souvent tes sauvegardes, il n\'est pas supprimé avec le jeu. Tous les jeux ne marchent pas sous Linux.'],
        ['Comment être prévenu quand un message arrive ?', 'Dans Social, les interrupteurs « Pop-up des messages » et « Aperçu du texte » sous la page. Les messages n\'arrivent que si la page est ouverte : ouvre-la une fois après avoir lancé Omni ; avec le pop-up activé, elle reste ensuite ouverte. Dans Discord, active aussi les notifications de bureau dans ses réglages.'],
        ['Comment empêcher un outil (Legendary, gogdl, Nile, Aurelia) de se mettre à jour ?', 'Options > Comptes et boutiques > « Bloquer les mises à jour » sur sa ligne. « Revenir à la version » remet la précédente si une mise à jour pose problème. Pour Electron, coupe « Mettre à jour Electron automatiquement ».'],
        ['Comment effacer le journal ?', 'Bouton « Effacer le journal », à côté de « Voir le journal » (cette page, ou la page Système).'],
        ['Comment mettre à jour Omni Gaming ?', 'Options > Mises à jour et PC : Omni cherche les mises à jour selon la fréquence choisie (et à chaque démarrage). Quand une mise à jour est prête, Omni redémarre tout seul après un décompte de 3 secondes (tu vois ce décompte, tu peux l\'annuler). Les nouveautés s\'affichent dans une fenêtre « Nouveautés » après la mise à jour.'],
        ['Les jeux de ma famille Steam n\'apparaissent pas.', 'Omni voit tout de suite les jeux de la famille qui sont installés sur ce PC. Pour la liste complète des jeux partagés, connecte-toi à Steam (page « Connexion ») : Omni la lit avec ta session, en lecture seule, et affiche « Steam famille » suivi du nom du propriétaire quand il est connu. Si Steam ne donne pas la liste (famille non configurée, réponse refusée), seuls les jeux installés restent visibles et le journal le note. Cette lecture se coupe dans Options > Mes jeux > « Inclure les jeux de la Steam Famille ».'],
        ['Le texte est difficile à lire (dyslexie, daltonisme…).', 'Options > Accessibilité : police OpenDyslexic fournie avec Omni (ou « Lisible »), espacement du texte adapté à la dyslexie, filtres pour les différentes formes de daltonisme, mode sans couleur (achromatopsie), contraste renforcé, animations réduites, grandes zones à cliquer.'],
        ['Le jeu ne se lance pas sur le bon écran.', 'En mode console, ouvre le menu du bas > « Changer d\'écran » (avec 2 écrans ou plus) : choisis l\'écran, puis active « Écran principal ». L\'écran principal suit alors Omni Gaming et les jeux s\'y lancent. « Remettre l\'écran principal d\'avant » revient en arrière ; Omni le fait aussi si l\'écran choisi n\'est plus détecté.'],
        ['Le thème du mode console change-t-il celui du bureau ?', 'Non : chaque mode garde son thème. Change-le dans Options > Apparence depuis le mode concerné.'],
        ['L\'écran s\'assombrit et montre le logo d\'Omni : c\'est normal ?', 'Oui, c\'est l\'écran de veille du mode console (il protège aussi les écrans OLED). N\'importe quel bouton le réveille. Tu le règles dans Options > Mode console > « Écran de veille ».'],
        ['Comment économiser la batterie ?', 'Options > Général > « Économie d\'énergie » : animations, particules et synchronisations répétées coupées. « Automatique » : seulement sur batterie, à 20 % ou moins.'],
        ['Le bouton « Jouer » du chat Steam fonctionne-t-il ?', 'Oui : dans Social, une invitation à jouer du chat Steam s\'ouvre avec Steam.'],
        ['Est-ce que l\'application envoie mes données quelque part ?', 'Non. Omni Gaming n\'a pas de serveur à lui : il parle seulement aux sites des launchers et aux boutiques pour lire tes jeux et leurs informations. Le code est ouvert (licence GPL-3.0-or-later) sur GitHub.']
      ]
    }
  ];

  const norm = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // Tous les textes d'une section, collés (pour la recherche de réglage).
  // 1.1.9 : au bureau les paramètres sont rangés autrement ; la console garde ses onglets, donc ces phrases-là y gardent les anciens chemins.
  const CONSOLE = {
    ['Les descriptions, genres et images se complètent ensuite automatiquement (Options > Mes jeux).']: 'Les descriptions, genres et images se complètent ensuite automatiquement (Options > Général).',
    ['Ctrl + F cherche un jeu et Ctrl + R redémarre Omni. Options > Manette et clavier permet d\'en choisir d\'autres et d\'en ajouter.']: 'Ctrl + F cherche un jeu et Ctrl + R redémarre Omni. Options > Accessibilité permet d\'en choisir d\'autres et d\'en ajouter.',
    ['Omni synchronise tout seul (heures de jeu, succès). Pour l\'arrêter : Options > Mes jeux > « Synchroniser après chaque partie ».']: 'Omni synchronise tout seul (heures de jeu, succès). Pour l\'arrêter : Options > Général > « Synchroniser après chaque partie ».',
    ['Sous Windows, selon le jeu, Omni le télécharge lui-même (tu choisis le disque) ou passe par son launcher ou par Heroic. Quand plusieurs façons sont possibles, une fenêtre te laisse choisir : « Directement dans Omni », « Via Heroic », « Via Steam », « Via Epic Games Launcher » ou « Via Aurelia ». Avec Heroic, Omni l\'ouvre et copie le nom du jeu : colle-le dans sa recherche (Ctrl + V), ouvre le jeu et clique sur « Installer ». Quand le launcher s\'ouvre, une petite fenêtre rappelle d\'abord la place disponible (Options > Mises à jour et PC > « Rappeler l\'espace disponible avant d\'installer un jeu »). Sous Linux, Omni peut aussi télécharger les jeux Epic, GOG et Amazon (voir la question sur Linux). Une fois le jeu installé, Omni le remarque tout seul, sans synchroniser.']: 'Sous Windows, selon le jeu, Omni le télécharge lui-même (tu choisis le disque) ou passe par son launcher ou par Heroic. Quand plusieurs façons sont possibles, une fenêtre te laisse choisir : « Directement dans Omni », « Via Heroic », « Via Steam », « Via Epic Games Launcher » ou « Via Aurelia ». Avec Heroic, Omni l\'ouvre et copie le nom du jeu : colle-le dans sa recherche (Ctrl + V), ouvre le jeu et clique sur « Installer ». Quand le launcher s\'ouvre, une petite fenêtre rappelle d\'abord la place disponible (Options > Système > « Rappeler l\'espace disponible avant d\'installer un jeu »). Sous Linux, Omni peut aussi télécharger les jeux Epic, GOG et Amazon (voir la question sur Linux). Une fois le jeu installé, Omni le remarque tout seul, sans synchroniser.',
    ['Options > Sauvegardes et données > Sauvegardes de jeux : Omni copie les sauvegardes de tes jeux (base publique Ludusavi / PCGamingWiki) dans Documents > Omni > Sauvegarde jeux, avec les 5 dernières versions (nom du dossier : date puis heure). « Restaurer » remet chaque fichier à l\'endroit exact où le jeu l\'attend sur ce PC ; ce qui existait juste avant est mis de côté, et « Annuler la dernière restauration » le remet.']: 'Options > Données > Sauvegardes de jeux : Omni copie les sauvegardes de tes jeux (base publique Ludusavi / PCGamingWiki) dans Documents > Omni > Sauvegarde jeux, avec les 5 dernières versions (nom du dossier : date puis heure). « Restaurer » remet chaque fichier à l\'endroit exact où le jeu l\'attend sur ce PC ; ce qui existait juste avant est mis de côté, et « Annuler la dernière restauration » le remet.',
    ['Options > Manette et clavier > « Boutons de la manette » : deux boutons s\'échangent.']: 'Options > Accessibilité > « Boutons de la manette » : deux boutons s\'échangent.',
    ['Options > Mises à jour et PC > « Versions précédentes » ouvre la page des versions. Télécharge la version d\'avant et installe-la par-dessus : tes données sont gardées.']: 'Options > Outils > « Versions précédentes » ouvre la page des versions. Télécharge la version d\'avant et installe-la par-dessus : tes données sont gardées.',
    ['Omni se réduit au lancement et revient quand il reconnaît que le jeu est fermé. Si le jeu n\'est pas reconnu (programme introuvable, jeu qui se relance lui-même…), Omni reste réduit : clique sur son icône dans la barre des tâches. Le journal (Options > Mises à jour et PC > « Voir le journal ») dit alors « le jeu n\'a pas été reconnu » ; envoie ces lignes pour qu\'on corrige le cas. Tu peux aussi décocher « Mettre Omni Gaming au second plan quand un jeu se lance » dans Options > Mode console.']: 'Omni se réduit au lancement et revient quand il reconnaît que le jeu est fermé. Si le jeu n\'est pas reconnu (programme introuvable, jeu qui se relance lui-même…), Omni reste réduit : clique sur son icône dans la barre des tâches. Le journal (Options > Système > « Voir le journal ») dit alors « le jeu n\'a pas été reconnu » ; envoie ces lignes pour qu\'on corrige le cas. Tu peux aussi décocher « Mettre Omni Gaming au second plan quand un jeu se lance » dans Options > Mode console.',
    ['Options > Mes jeux > « Tester la détection des jeux installés » : Omni relit ton PC et te dit, launcher par launcher, ce qu\'il a trouvé, ce qu\'il a écarté et pourquoi. « Copier le rapport » le met dans ton presse-papiers (ton nom d\'utilisateur est remplacé par « <utilisateur> »). Tu peux aussi, dans la fiche du jeu, « Modifier les infos » et indiquer le fichier à lancer : s\'il existe, le jeu passe à « installé ».']: 'Options > Outils > « Tester la détection des jeux installés » : Omni relit ton PC et te dit, launcher par launcher, ce qu\'il a trouvé, ce qu\'il a écarté et pourquoi. « Copier le rapport » le met dans ton presse-papiers (ton nom d\'utilisateur est remplacé par « <utilisateur> »). Tu peux aussi, dans la fiche du jeu, « Modifier les infos » et indiquer le fichier à lancer : s\'il existe, le jeu passe à « installé ».',
    ['Omni garde les connexions d\'un démarrage à l\'autre. Si l\'une se perd quand même (Battle.net, par exemple), copie le journal (Options > Mises à jour et PC > « Voir le journal ») : les lignes qui commencent par « Connexion » et le nom du launcher disent ce que le site répond, sans jamais montrer un mot de passe.']: 'Omni garde les connexions d\'un démarrage à l\'autre. Si l\'une se perd quand même (Battle.net, par exemple), copie le journal (Options > Système > « Voir le journal ») : les lignes qui commencent par « Connexion » et le nom du launcher disent ce que le site répond, sans jamais montrer un mot de passe.',
    ['Ta bibliothèque et tes réglages sont dans Documents > Omni > Mes Données ; les sauvegardes de jeux dans Documents > Omni > Sauvegarde jeux. Options > Sauvegardes et données permet d\'exporter et d\'importer (utile pour changer de PC).']: 'Ta bibliothèque et tes réglages sont dans Documents > Omni > Mes Données ; les sauvegardes de jeux dans Documents > Omni > Sauvegarde jeux. Options > Données permet d\'exporter et d\'importer (utile pour changer de PC).',
    ['Options > Sauvegardes et données > Sauvegardes de jeux, ouvre le jeu, choisis une version et clique sur « Restaurer ». Ferme le jeu avant. Chaque fichier est vérifié ; si la version est abîmée, rien n\'est changé.']: 'Options > Données > Sauvegardes de jeux, ouvre le jeu, choisis une version et clique sur « Restaurer ». Ferme le jeu avant. Chaque fichier est vérifié ; si la version est abîmée, rien n\'est changé.',
    ['Options > Sauvegardes et données > « Remise à zéro et désinstallation ». Tu peux remettre Omni à zéro, le désinstaller en gardant tes données ou en supprimant tout, et le réinstaller. Tes jeux et leurs sauvegardes ne sont jamais supprimés.']: 'Options > Données > « Remise à zéro et désinstallation ». Tu peux remettre Omni à zéro, le désinstaller en gardant tes données ou en supprimant tout, et le réinstaller. Tes jeux et leurs sauvegardes ne sont jamais supprimés.',
    ['Options > Comptes et boutiques > « Bloquer les mises à jour » sur sa ligne. « Revenir à la version » remet la précédente si une mise à jour pose problème. Pour Electron, coupe « Mettre à jour Electron automatiquement ».']: 'Options > Outils > « Bloquer les mises à jour » sur sa ligne. « Revenir à la version » remet la précédente si une mise à jour pose problème. Pour Electron, coupe « Mettre à jour Electron automatiquement ».',
    ['Options > Mises à jour et PC : Omni cherche les mises à jour selon la fréquence choisie (et à chaque démarrage). Quand une mise à jour est prête, Omni redémarre tout seul après un décompte de 3 secondes (tu vois ce décompte, tu peux l\'annuler). Les nouveautés s\'affichent dans une fenêtre « Nouveautés » après la mise à jour.']: 'Options > Outils : Omni cherche les mises à jour selon la fréquence choisie (et à chaque démarrage). Quand une mise à jour est prête, Omni redémarre tout seul après un décompte de 3 secondes (tu vois ce décompte, tu peux l\'annuler). Les nouveautés s\'affichent dans une fenêtre « Nouveautés » après la mise à jour.',
    ['Omni voit tout de suite les jeux de la famille qui sont installés sur ce PC. Pour la liste complète des jeux partagés, connecte-toi à Steam (page « Connexion ») : Omni la lit avec ta session, en lecture seule, et affiche « Steam famille » suivi du nom du propriétaire quand il est connu. Si Steam ne donne pas la liste (famille non configurée, réponse refusée), seuls les jeux installés restent visibles et le journal le note. Cette lecture se coupe dans Options > Mes jeux > « Inclure les jeux de la Steam Famille ».']: 'Omni voit tout de suite les jeux de la famille qui sont installés sur ce PC. Pour la liste complète des jeux partagés, connecte-toi à Steam (page « Connexion ») : Omni la lit avec ta session, en lecture seule, et affiche « Steam famille » suivi du nom du propriétaire quand il est connu. Si Steam ne donne pas la liste (famille non configurée, réponse refusée), seuls les jeux installés restent visibles et le journal le note. Cette lecture se coupe dans Options > Général > « Inclure les jeux de la Steam Famille ».'
  };

  function textOf(sec) {
    const parts = [sec.title, sec.intro || ''].concat(sec.paras || [], sec.steps || []);
    for (const it of sec.items || []) parts.push(Array.isArray(it) ? it.join(' ') : String(it));
    return parts.join(' ');
  }

  // Sections qui contiennent la requête (accents et majuscules ignorés) ; requête vide : tout.
  function search(query) {
    const q = norm(query).trim();
    if (!q) return SECTIONS.slice();
    return SECTIONS.filter(s => norm(textOf(s)).includes(q));
  }

  return { SECTIONS, CONSOLE, search, textOf, norm };
});
