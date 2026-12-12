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
