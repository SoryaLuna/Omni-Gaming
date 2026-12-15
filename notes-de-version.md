## Omni Gaming 0.39.0

Mot d'ordre : **ergonomie**. Windows et Linux ont le même numéro de version (0.39.0).

### Options : rangées en cartes, avec recherche et Aide
- **Cartes sur plusieurs colonnes** (1 à 3 selon la largeur de la fenêtre) : sur un écran Full HD (ou 1440p avec l'échelle automatique), aucun onglet n'a besoin de défiler, sauf « Aide » (beaucoup de texte). Les onglets sont gardés.
- **« Rechercher un réglage »** en haut des Options : tape quelques lettres, seules les cartes qui contiennent le mot restent affichées (accents et majuscules ignorés).
- **Nouvel onglet « Aide »** : Premiers pas, la bibliothèque, légende des petites icônes, lancer / installer / mettre à jour, mode console et manette, questions fréquentes. Il est cherchable comme le reste. Un petit **« ? »** à côté du bouton « Passer en mode console » ouvre directement Options › Aide. Les noms de boutons cités dans l'Aide sont vérifiés par un test : ils doivent exister dans l'application.
- **Aperçu en direct** : survoler un thème l'essaie sur toute l'interface ; les tailles d'interface ont un bouton « Voir en direct (5 s) » qui revient seul à la taille actuelle.

### Accessibilité (Options › Accessibilité)
- Police lisible (Verdana / Tahoma) ou **police pour dyslexie** (OpenDyslexic si elle est installée sur le système ; elle ne peut pas être fournie avec l'application, qui n'a pas d'accès à Internet au moment de sa fabrication : à défaut, une police sans empattement très ouverte est utilisée), espacement des lettres, des mots et des lignes.
- **Daltonisme** : filtres pour la protanopie, la deutéranopie et la tritanopie (matrices de correction appliquées à toute la fenêtre) ; **achromatopsie** : interface en niveaux de gris ; la première lettre du launcher s'ajoute alors dans les petits ronds de couleur (cette option, « Ne pas compter sur la couleur », s'active aussi seule).
- Contraste renforcé, contour de sélection épais, animations réduites (déjà automatique si le système le demande), grandes zones à cliquer, bouton « Tout remettre par défaut ».
- Les filtres de couleur n'ont été vérifiés que par calcul et par capture d'écran ici : seul un œil concerné peut dire s'ils aident vraiment. Dis-moi ce qui ne va pas.

### Bibliothèque
- **Panorama** : bouton visible « Fiche du jeu » ; les grandes images arrivent bien plus vite (recherche des images en parallèle, au lieu d'une après l'autre ; les jeux voisins sont préparés d'avance pour que flèche Haut / Bas soit presque immédiate).
- **Les affichages « Icône » et « Liste » sont supprimés.** Il reste « Jaquettes » et « Panorama ». Si tu utilisais « Icône », tu passes à « Jaquettes » ; si tu utilisais « Liste », tu passes à « Panorama » (migration automatique, rien à faire).
- **Tri « Lancés récemment »** : les jeux installés passent avant les jeux non installés, puis le plus récent d'abord.
- **Trophée d'or** sur les jeux dont tous les succès sont obtenus (100 %).
- **Steam Famille** : jeux partagés lus avec la session Steam (IFamilyGroupsService) ; chaque jeu est marqué « Steam famille - Nom du propriétaire » dans tous les affichages. Désactivable : Options › Général › « Inclure les jeux de la Steam Famille ». Sans connexion Steam, ou si Steam ne donne pas la liste, seuls les jeux installés restent visibles.

### Jeux : lancement, fermeture, sauvegardes
- **Forza Horizon (Microsoft Store) et jeux lancés par un programme intermédiaire** : Omni sait maintenant que « explorer.exe » (ou un autre programme de lancement) n'est pas le jeu, et surveille le vrai programme du jeu (lu dans le fichier MicrosoftGame.config du dossier du jeu). Sans cela, Omni ne revenait pas devant à la fermeture du jeu. Les jeux déjà dans la bibliothèque prennent ce réglage à la prochaine synchronisation. Sous Linux (Nexus Launcher) et Steam, la détection existante est conservée.
- **Bouton « Forcer la fermeture »** (bureau et mode console) quand Omni croit qu'un jeu tourne : bandeau « … est en cours » en bas de la fenêtre ; confirmation avant de fermer les programmes du jeu.
- **Sauvegardes de jeux** : les dossiers de versions s'appellent « 2026-12-15 14h30m05s » (date puis heure, lisible). Les anciens dossiers sont reconnus et gardés.
- **Battle.net « pas connecté »** : seulement du diagnostic ajouté (le journal dit maintenant combien de cookies le site a posés et lesquels, jamais leur contenu).

### Mises à jour
- **Redémarrage automatique** quand la mise à jour est prête : un décompte de 3 secondes est visible, avec un bouton « Annuler » ; pas de redémarrage si une partie est en cours, si la fenêtre est réduite ou en mode console. Désactivable (Options › Outils).
- **Linux** : l'AppImage ne se relançait pas après la mise à jour parce que le nouveau processus démarrait avant que l'ancien soit sorti : il attend maintenant sa place (jusqu'à 15 s). Le raccourci du menu / de la barre des tâches suit le nouveau fichier, et les anciens noms de fichier redirigent vers le fichier actuel (le raccourci épinglé ne casse plus).

### Mode console (seulement ce qui était demandé)
- **Ctrl + F** ouvre la recherche (depuis l'accueil, passe d'abord à la Bibliothèque).
- **La souris met en surbrillance** l'élément survolé (jaquettes, pastilles, boutons), au même contour que le clavier ou la manette ; seulement quand la souris bouge, jamais pendant une saisie ; la ligne de jeux de l'accueil se contente d'un contour (elle ne se recentre pas sous le curseur).
- **Bouton « Trier »** (mêmes six tris que le bureau) dans la Bibliothèque, utilisable à la souris, au clavier et à la manette. Le saut par lettre n'est proposé que pour le tri A → Z.
- Le reste du mode console (navigation à la manette, accueil, fiches, fond d'écran) n'a pas bougé.

### Discord / Element
- **Element** peut utiliser le micro (audio seulement, jamais la caméra), le partage d'écran (la source se choisit dans Omni Gaming, jamais par la page ; le son de l'ordinateur n'est possible que sous Windows) et les **notifications** (seulement pour les pages https d'Element et de Jitsi, qu'Element utilise pour les appels de groupe). Discord garde ses propres interrupteurs.
- Discord sous Windows avait déjà micro et partage d'écran avec son ; sous Linux, le son de l'ordinateur ne peut pas être capté par Electron (limite d'Electron), seule l'image est partagée.

### Pas fait, et pourquoi
- **Les langues** (traduire l'interface) : abandonné pour cette version, trop gros pour être fait proprement ; pas commencé.
- **Optimisation de la mémoire** : un plan seulement (aucun code changé) : voir la réponse dans la conversation. Rien ne touche à Documents › Omni › Mes Données.
- **Messagerie / appels internes entre utilisateurs (P2P)** : faisable mais c'est un projet à part, après la 1.0.

### Ce qui n'a pas pu être vérifié (honnêtement)
- **Steam Famille** et **Battle.net** : pas d'accès à Steam ni à Battle.net ici. Le format de réponse de Steam pour la famille est écrit d'après sa description ; le code refuse proprement une réponse inattendue.
- **Forza Horizon sur un vrai PC**, **micro et partage d'écran sous Linux**, **la relance de l'AppImage après une vraie mise à jour** (electron-updater n'est pas installé ici : testé avec une copie fidèle de son comportement), **les filtres de daltonisme sur un vrai écran**.

## Omni Gaming 0.38.2

### Succès Steam : une lecture qui ne dépend plus d'un seul jeton
- **Nouvelle lecture « progression » : tous les jeux d'un coup.** Omni Gaming demande maintenant à Steam, par l'API officielle `IPlayerService/GetAchievementsProgress` et le jeton de ta session, le nombre de succès obtenus / total de tous tes jeux, par paquets de 100. C'est ce que Steam utilise pour sa propre page de succès. La liste détaillée d'un jeu est lue quand tu ouvres sa fiche, ou quand son nombre de succès a changé.
- **Le jeton « communauté » est essayé en premier.** La session Steam contient plusieurs jetons (boutique, aide, communauté, paiement). Les succès sont des données de la communauté : avec la 0.38.1, seuls les deux premiers jetons étaient essayés (boutique et aide), jamais celui de la communauté. C'est une piste pour le défaut « les succès ne bougent que chez moi » : **elle n'est pas prouvée** (voir plus bas).
- **Nouveau bouton « Tester la lecture des succès »** (page « Connexion », à côté de Steam). Il essaie chaque méthode sur un de tes jeux (et la lecture de la liste des jeux avec les heures de jeu) et écrit en français ce que Steam a répondu (jetons décrits par leur type seulement, jamais leur valeur ; aucun mot de passe, aucun identifiant de compte). Le bouton « Copier le rapport » permet de l'envoyer. Les mêmes lignes sont aussi dans `journal.txt` (« Diagnostic succès Steam »).
- Si l'API de progression refuse deux fois de suite, elle est laissée tranquille 30 minutes (les succès sont lus jeu par jeu en attendant).

### Fenêtre
- **Omni Gaming se souvient de sa position et de sa taille** (et de « agrandie »). Au démarrage il se remet là où tu l'avais laissé, y compris sur un deuxième écran. Si cet écran n'est plus branché (ou si la position est absurde), il s'ouvre au centre comme avant, jamais hors de vue. Rien n'est enregistré en mode console (plein écran) ni quand la fenêtre est réduite. La position d'un PC n'est pas incluse dans les exports de sauvegarde.
- **Omni ne se réduit plus s'il est sur un écran secondaire** : le jeu s'ouvre sur l'écran principal, Omni reste affiché à côté. Sur l'écran principal, il se réduit pendant le jeu et revient devant à la fin, comme avant.
- **Réduction au lancement d'un jeu et retour à la fin : aussi sous Linux.**
- **Détection plus fiable du jeu en cours.** Pour un jeu Steam, Omni demande à Steam quel jeu tourne (Windows : valeur `RunningAppID` du registre de Steam, en lecture seule ; Linux : variable `SteamGameId` des programmes lancés par Steam). Sous Linux, Omni reconnaît aussi un programme lancé depuis le dossier du jeu (y compris un jeu Windows lancé par Wine / Proton). Quand Omni n'a aucun moyen de reconnaître un jeu, il ne se réduit pas (il ne saurait pas revenir) : le principe n'a pas changé. Limite connue : si un jeu a bien été lancé mais n'est jamais reconnu comme « en cours » (par exemple un lanceur intermédiaire), Omni reste réduit dans la barre des tâches, car il ne ramène jamais sa fenêtre devant un jeu dont il ne sait pas s'il tourne encore ; un clic sur son icône suffit.

### Pop-up « Nouveautés »
- **Après une installation ou une mise à jour, un pop-up résume les nouveautés** (une seule fois par version ; si tu as sauté des versions, les 3 dernières au plus). Il s'affiche en mode bureau, jamais en mode console. On peut le rouvrir à tout moment : Options › Outils › « Voir les nouveautés de cette version ». Le texte est dans l'application elle-même (`src/core/nouveautes.js`), pas besoin d'aller sur GitHub.

### Ce qui n'a pas pu être vérifié (honnêtement)
- **Les vraies réponses de Steam** : l'environnement où le programme est écrit n'a pas accès à Steam. Le format de réponse de `GetAchievementsProgress` est écrit d'après sa description (`achievement_progress` : `appid`, `unlocked`, `total`) et lu avec prudence, mais pas vu en vrai. **La cause exacte du défaut chez les testeurs n'est pas prouvée.** Après la 0.38.2, un testeur peut cliquer sur « Tester la lecture des succès », copier le rapport et l'envoyer avec son `journal.txt` : ce rapport dira quelle méthode marche pour lui.
- **La détection des jeux sur un vrai Windows et un vrai Linux** : testée avec de faux processus et un vrai petit programme sous Linux, pas avec un vrai jeu Steam (Flatpak, Proton, Wine…).
- Les heures de jeu qui « ne bougent pas » chez les testeurs : une cause possible est que la méthode par jeton soit refusée pour eux. Omni lit alors la liste des jeux par la boutique, qui ne contient pas les heures de jeu (et les succès, eux aussi lus avec le jeton, ne bougent pas). Le rapport du bouton « Tester la lecture des succès » indique maintenant si la liste des jeux avec les heures se lit par chaque jeton. Ce n'est pas prouvé : seul un rapport de testeur le dira.

## Omni Gaming 0.38.1

### Linux : Epic et GOG fonctionnent aussi quand le système n'a pas Python (GLF-OS, NixOS…)
- Sur Linux, **Legendary (Epic) et gogdl (GOG) sont de petits programmes Python** : ils demandent que Python 3 soit installé. Sur GLF-OS et NixOS, ce n'est pas le cas d'office : le bouton « Installer » échouait avec « ne démarre pas correctement (code de sortie 127) », c'est-à-dire « programme introuvable ».
- **Omni Gaming s'en occupe tout seul** : il cherche d'abord un Python 3.10 ou plus récent déjà présent sur le système ; s'il n'y en a pas, il télécharge le **Python autonome officiel** (projet « python-build-standalone », dépôt `astral-sh` sur github.com, environ 20 Mo, **une seule fois**), vérifie son empreinte SHA-256, le range dans son propre dossier d'outils (rien n'est installé sur le système) et lance Legendary et gogdl avec lui.
- **Les messages d'erreur disent maintenant ce que le système a répondu** (par exemple « env: python3: No such file or directory »), dans la page Outils et dans `journal.txt`.
- Les outils qui n'avaient pas pu s'installer avec la 0.38.0 sont réessayés dès le premier démarrage de la 0.38.1. Si le Python utilisé disparaît plus tard (mise à jour du système…), l'outil est remis en marche au démarrage suivant.
- Windows n'est pas touché : Legendary et gogdl y sont de vrais .exe.

### Steam
- **Linux : plus d'endroits où chercher Steam** (dossier de données personnalisé, Steam de Debian/Ubuntu, Steam en paquet Snap, en plus du dossier classique et de Flatpak).
- **Succès Steam : le journal est beaucoup moins bavard.** Une relecture de 150 jeux ne produit plus 150 fois la même ligne. Quand l'API refuse, le journal dit ce que Steam a répondu (sans jamais écrire le jeton), et après 3 refus de suite, Omni lit les succès par la page de la communauté pendant 30 minutes avant de réessayer l'API.

### Fiabilité de la publication
- **La vérification « ce fichier est-il déjà sur la page de la version ? » ne se trompe plus.** Elle pouvait, très rarement et au hasard, conclure à tort qu'un fichier manquait (un défaut connu des commandes enchaînées par un tuyau avec le réglage « pipefail »). Les scripts de publication et le fichier de fabrication lisent maintenant la liste directement.
- Les tests automatiques de GitHub sont devenus plus stables : plusieurs tests dépendaient de petits délais ou d'un hasard (une fausse empreinte qui pouvait par hasard être juste) et échouaient parfois sans raison.

## Omni Gaming 0.38.0

### Version Linux (AppImage) — nouveau
- **Omni Gaming existe maintenant sous Linux**, en fichier **AppImage**, publié sur cette page avec la version Windows, **avec le même numéro de version** (`OmniGaming-0.38.0-x86_64.AppImage`). Visé : CachyOS et les distributions basées sur Arch, Bazzite, Nobara et les basées sur Fedora, GLF-OS et les basées sur Nix. Le guide `GUIDE-LINUX-NIXOS.txt` explique l'ouverture, distribution par distribution.
- Même interface bureau et mode console, mêmes thèmes, mêmes filtres, même Social, mêmes boutiques, mêmes succès ; Steam est détecté (dossier classique ou Flatpak), ses jeux se lancent et s'installent par Steam ; Epic, GOG et Amazon passent par leurs petits outils Linux ; sauvegardes, disques, système et extinction/redémarrage depuis le mode console fonctionnent.
- **Mises à jour automatiques de l'AppImage**, comme le .exe sous Windows (même barre de progression, même fenêtre d'annonce, mêmes réglages « toutes les 1 jour / 1 semaine / 1 mois »).
- **Épinglable à la barre des tâches** (KDE Plasma, GNOME, Xfce…) avec le logo d'Omni Gaming : au premier lancement, Omni Gaming ajoute un raccourci « Omni Gaming » (avec son logo) à ton menu d'applications. Interrupteur dans Options › Général › Démarrage et fermeture.
- **« Démarrer Omni Gaming au démarrage du PC »** existe aussi sous Linux (petit fichier dans `~/.config/autostart`).
- Ce qui ne peut pas être identique (ces launchers n'existent que sous Windows) : détection locale d'EA app, Ubisoft Connect, Battle.net et Xbox ; lancement des jeux Windows hors Steam ; suivi du temps de jeu par surveillance des programmes ; réduction dans la zone de notification ; minimisation de la fenêtre au lancement d'un jeu.

### Apparence
- **Les thèmes prédéfinis (Océan, Forêt, Braise, Rose) sont de vrais thèmes à part**, comme Noir OLED, Sombre et Clair : en choisir un n'écrase plus ton thème « Personnalisé » et il apparaît bien coché. Un bouton « Créer un thème personnalisé à partir de celui-ci » en fait une copie à régler soi-même.
- **Thème personnalisé : « Annuler », « Rétablir » et « Réinitialiser les couleurs »** (retour aux couleurs d'origine, annulable). Chaque thème a son historique ; faire glisser la roue de couleurs ne compte que pour une étape ; Ctrl+Z / Ctrl+Y fonctionnent.

### Bibliothèque
- Les pastilles « Installé » (coche verte) et « Mise à jour disponible » (flèche orange) ont maintenant **exactement la même taille**.
- **Nouvelles couleurs des plateformes**, inspirées de la couleur principale de chaque launcher et choisies pour ne plus se confondre : Steam bleu acier, Battle.net bleu ciel vif, Ubisoft indigo, GOG pourpre, EA orange-rouge, Riot rouge cramoisi, Amazon orange, Rockstar jaune, Xbox vert, XIVLauncher turquoise. Les pastilles de plateforme sont un peu plus grandes.
- Le mode d'affichage **Panorama passe avant Icônes**.
