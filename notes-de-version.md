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
