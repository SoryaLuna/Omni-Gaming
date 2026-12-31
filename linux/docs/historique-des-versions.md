# Historique détaillé des versions

Ce fichier garde le détail de chaque version (le texte court affiché sur la page GitHub d'une version est dans `notes-de-version.md`).

## Omni 2.2.0 (détail complet)

Version publique pour **Windows, Linux et Android**. Elle réunit les versions d'essai 2.1.1 à 2.1.8 (détail ci-dessous), après un audit du code.

- **Linux de retour** : les travaux AppImage et Flatpak de `release.yml` sont remis, et leurs fichiers attendus par `publier-release.sh`. Le Flatpak 2.0.0 n'accepte que l'adresse `SoryaLuna/Omni-Gaming` : le dépôt doit porter ce nom au moment de la publication.
- **Copies de secours des sauvegardes en ligne** : les 5 plus récentes par jeu sont gardées. Seuls les dossiers faits par Omni (nom = date, contenu `PC` et `En ligne`) sont effacés.
- **Radio (PC)** : une redirection vers une adresse du PC ou du réseau de la maison est refusée.
- **Radio (Android)** : nouveau canal de notification (importance ordinaire, sans son ni vibration), catégorie « transport », affichage immédiat : essai de correction de la barre **Pause** / **Arrêter** absente sur un appareil.
- **Audit** : commandes système, mots de passe, journal, sauvegardes, lecteur de livres et données personnelles relus ; commentaires remis au propre.

### Ce qui n'a pas pu être vérifié

Aucun vrai Windows, Linux, téléphone ni manette sur la machine de fabrication. La correction de la barre de la radio sur Android est un essai. Le formatage de disques et le menu de démarrage sous Linux n'ont jamais été essayés sur un vrai PC. Aucune mise à jour depuis une version publiée n'a pu être essayée.

## Omni 2.1.8 (détail complet)

Version d'essai demandée après les essais de la 2.1.7. Windows (ZIP) et Linux (Flatpak). Rien n'est publié sur GitHub. Android inchangé.

- **Sauvegardes GOG introuvables** (`core/cloudsaves.js`) : le « numéro en ligne » du jeu n'était lu que dans `goggame-<id>.info`. Quand il n'y figure pas, Omni concluait « pas de sauvegarde en ligne » sans rien dire après l'installation. Trois sources maintenant : la liste du jeu gardée par gogdl, ce fichier, puis la fiche du jeu chez GOG. « Pas de sauvegarde en ligne » n'est affiché que quand GOG le répond ; une fiche injoignable est un échec, réessayé.
- **Jeux GOG déjà installés** : revus une fois à l'ouverture d'Omni (le classement de la 2.1.7 n'est pas repris).
- **Journal** : une ligne par recherche (après installation, jeu déjà installé, au lancement) avec le résultat et, en cas d'échec, une raison courte (code de sortie de l'outil, réseau, code HTTP). Ni chemin, ni identifiant, ni sortie d'outil.
- **Premier démarrage, Linux** : l'écran du QR code « Mes choix sur le téléphone » a les blocs **Réparer la liaison Wi-Fi** et **Ouvrir le pare-feu**, les mêmes que la fenêtre du téléphone.

### Ce qui n'a pas pu être vérifié

Aucun compte GOG réel : la correction est essayée avec de faux outils et de fausses réponses de GOG. Aucun vrai Linux ni téléphone pour les deux boutons.

## Omni 2.1.7 (détail complet)

Version d'essai demandée après la 2.1.6, d'après une maquette confirmée. Windows (ZIP) et Linux (Flatpak). Rien n'est publié sur GitHub. Android inchangé.

- **Au lancement** d'un jeu Epic ou GOG téléchargé par Omni (`core/cloudsaves.js` : `beforeLaunch` ; `core/service-cloudsaves.js`) : la version en ligne est lue dans un dossier provisoire (3 minutes au plus). Identique, ou rien en ligne : le jeu part. Aucune partie sur l'appareil : la version en ligne est récupérée. Deux parties différentes : fenêtre de choix, sauf choix retenu. Illisible (réseau) : le jeu part avec la partie de l'appareil.
- **Choix retenu** : par jeu et par appareil, jamais exporté. Il n'est pas appliqué quand la dernière partie de l'appareil n'a peut-être pas été envoyée ; avec « Toujours en ligne », pas non plus quand la partie de l'appareil a changé depuis la dernière fois que les deux étaient identiques.
- **À la fermeture** (`send`) : envoi seulement si la version en ligne est restée celle du lancement ; copie de secours des deux, envoi relu et comparé. Pas d'envoi après une fermeture forcée, ni si le jeu n'a pas été vu à l'écran, ni si le jeu tourne encore. « Jouer » attend la fin de l'envoi.
- **Jeux déjà installés** (`sweepSaves`) : 25 secondes après l'ouverture d'Omni, récupération seulement là où il n'y a aucune partie, une fois par jeu (réessayée si elle échoue).
- **Raccourci du Bureau** : quand une question est nécessaire, la fenêtre d'Omni s'affiche.

### Ce qui n'a pas pu être vérifié

Aucun compte Epic ni GOG réel, aucun vrai Windows ni Linux, aucune manette : lancement, envoi et récupération sont essayés avec de faux outils ; les écrans avec une fausse bibliothèque.

## Omni 2.1.6 (détail complet)

Version d'essai demandée après les essais de la 2.1.5. Windows (ZIP) et Linux (Flatpak). Rien n'est publié sur GitHub. Android inchangé.

- **Sauvegardes en ligne récupérées après un téléchargement** (`core/cloudsaves.js` : `restore` ; `core/service-cloudsaves.js`) : juste après le téléchargement d'un jeu Epic ou GOG par Omni (bureau ou console, y compris quand Omni le retrouve un peu plus tard), la version en ligne est lue dans un dossier provisoire. Elle n'est recopiée que s'il n'y a aucun fichier de partie sur l'appareil ; sinon rien n'est écrit et un message renvoie vers **Sauvegarde en ligne**. Copie de secours et vérification comme pour la récupération à la main. Jeu sans sauvegarde en ligne ou rien en ligne : aucun message. Un jeu à la fois ; « Jouer » et la comparaison à la main attendent la fin. Aucun envoi automatique.
- **Linux** : quand il y a quelque chose à récupérer, le « faux Windows » du jeu est créé sans lancer le jeu (`umu-run ""`, ou `wineboot` avec Wine), hors du Flatpak comme un lancement. La préparation habituelle (fichiers de Microsoft) se fait toujours au premier lancement.

## Omni 2.1.5 (détail complet)

Version d'essai faite à partir des notes après la 2.1.4. Windows (ZIP), Linux (Flatpak), Android (APK). Rien n'est publié sur GitHub.

- **Radio** (`core/radio.js`, `core/service-radio.js`, `renderer/radio.js`) : annuaire libre Radio Browser (l'application ne signale pas les écoutes à l'annuaire). Sur PC, la page ne reçoit jamais l'adresse d'un flux : elle écoute par l'adresse privée `omni-radio://`, qui ne sert que les radios données par l'annuaire ou gardées en favoris. Adresses locales et flux HLS refusés. Favoris compris dans la sauvegarde d'Omni (partie « Réglages généraux »).
- **Radio ajoutée à la main** (PC, mode console, Android) : nom et adresse du flux. L'adresse est essayée avant d'être gardée (page web, adresse du PC ou de la maison, format `.m3u8` et adresse sans son refusés ; les listes `.pls` et `.m3u` sont suivies). Retirer une telle radio demande une confirmation.
- **Radio sur Android** (`RadioService.java`, `Radios.java`, `web/radio.js`) : lecteur natif dans un service de lecture (notification, boutons du casque, pause pendant un appel et quand le casque est débranché, arrêt après 30 minutes de pause). `android/attrs` déclare `foregroundServiceType`, absent du SDK 23 utilisé pour compiler. Favoris gardés sur le téléphone. Android 13 et plus : l'autorisation d'afficher des notifications est demandée à la première écoute (le premier APK 2.1.5 ne la demandait pas : la barre de la radio n'apparaissait pas). APK 2.1.5.1 (Android seul) : fermer complètement Omni (le retirer des applications récentes) arrête la radio, qui continuait sinon.
- **Sauvegardes en ligne** (`core/cloudsaves.js`, `core/service-cloudsaves.js`) : jeux Epic téléchargés avec Legendary et jeux GOG téléchargés avec gogdl. Les outils ne font que télécharger dans un dossier vide ou lire pour envoyer ; c'est Omni qui recopie dans le dossier de la partie. Copie de secours vérifiée des deux côtés avant toute action, nouvel affichage si quelque chose a changé entre-temps, envoi relu et comparé après coup, dossiers trop larges refusés (Documents, AppData, dossier du jeu entier…). La sortie des outils n'est pas journalisée. Rien n'est automatique.
- **Détection Epic** : quand plusieurs listes d'Epic donnent des dossiers différents pour un même jeu, le dossier qui contient des fichiers est retenu ; le journal dit pourquoi un jeu repasse à « à installer ».
- **Forcer la fermeture** : pastille dans la barre du haut (bureau et console) à la place du bandeau.
- **Cartes** : fond des statistiques plus sombre sur la grande carte chromatique.

### Ce qui n'a pas pu être vérifié

Aucun compte Epic ni GOG réel, aucun vrai Windows ni Linux, aucune manette sur la machine de fabrication : les sauvegardes en ligne sont essayées avec de faux outils. La radio est essayée avec un faux annuaire et un son d'essai : aucune vraie radio (réseau fermé), et aucun vrai téléphone (lecture écran éteint, notification). La cause exacte du jeu Epic vu comme désinstallé n'est pas confirmée sur le PC concerné.

## Omni 2.1.4 (détail complet)

Version d'essai faite après les essais de la 2.1.3. Windows (ZIP), Linux (Flatpak), Android (APK). Rien n'est publié sur GitHub.

- **Changement d'écran (Windows)** : fenêtre agrandie désagrandie le temps du déplacement, demande répétée jusqu'à trois fois (`placeWindow`, `core/screens.js`), second essai avec les temps d'attente d'avant la 2.1.1, détails de chaque échec notés dans le journal. Le message ne parle plus de Wayland hors de Wayland.
- **Téléphone (Linux)** : ligne « Nécessite un redémarrage pour devenir définitif. » sous « Garder le pare-feu ouvert ».

### Ce qui n'a pas pu être vérifié

Aucun vrai Windows sur la machine de fabrication. La cause de l'échec du changement d'écran n'est pas identifiée : le code du déplacement est le même en 2.1.2 et 2.1.3, et l'échec se produit avec Electron 45.8.2 comme avec 45.8.3. Les disques et le menu de démarrage ne sont essayés qu'avec de fausses commandes.

## Omni 2.1.3 (détail complet)

Version d'essai faite à partir des notes après la 2.1.2. Windows (ZIP), Linux (Flatpak), Android (APK). Rien n'est publié sur GitHub.

- **Icônes** : une seule famille (Phosphor, licence MIT, fournie dans `LICENCE-Phosphor.txt`) pour le bureau, la console et Android. La forme pleine marque le bouton choisi. Le choix du style des icônes et ses anciens dessins sont retirés.
- **Finitions (plug-ins Design et Design d'interface)** : anciens signes remplacés par les icônes, flèches de la page Social, choix rapides plus grands en mode console, alignements sur tablette.
- **Roue** : tous les textes au tutoiement, traductions anglaises alignées.
- **Réglages du Premier démarrage** : les boutons de choix sont dans la case.
- **Disques** : « Autoriser à écrire » ; nom de chaque disque dans « Ton PC ».
- **GNOME** : réglage `org.gnome.SessionManager logout-prompt`, avec « Remettre comme avant ».
- **Téléphone (Linux)** : pare-feu en premier ; « Garder le pare-feu ouvert » et « Ne plus garder ouvert » (`scripts/phone-firewall.sh`).

### Ce qui n'a pas pu être vérifié

Aucun vrai Linux, Windows, téléphone ni manette sur la machine de fabrication. Les disques, le pare-feu et le réglage GNOME sont essayés avec de fausses commandes.

## Omni 2.1.2 (détail complet)

Version d'essai faite à partir de la fiche d'essai 2.1.1. Windows (ZIP), Linux (Flatpak), Android (APK). Rien n'est publié sur GitHub.

- **Fenêtre de mot de passe (Linux)** : deux causes. `pkexec` était pris dans `/run/current-system/sw/bin` (copie sans droits) au lieu de `/run/wrappers/bin` ; dans le Flatpak, certaines demandes passaient par `systemd-run`. Les deux sont corrigées.
- **Nouveau compte sous Linux** : `scripts/account.sh`, lancé par `pkexec` ; le mot de passe arrive par l'entrée standard. Groupe `wheel` pour un administrateur. Pas de compte sans mot de passe.
- **Bloc « Ton PC »** : aussi sous Windows.
- **Options** : une règle plaçait **Aide** tout en bas.
- **Relecture design** (plug-ins Design et Design d'interface) : « Ton PC » plus compact au bureau, nom de connexion à côté du nom, formulaire montré en entier, fenêtre de mot de passe annoncée, accord du nombre de réglages.
- **Android** : seul le numéro de version change.

### Ce qui n'a pas pu être vérifié

Aucun vrai Linux, Windows, téléphone ni manette sur la machine de fabrication. La création de compte a été essayée avec de fausses commandes.

## Omni 2.1.1 (détail complet)

Version d'essai (demandé) : tout ce qui est prévu pour la 2.2, à corriger petit à petit. Windows (ZIP), Linux (Flatpak), Android (APK). Rien n'est publié sur GitHub.

- **Mode console** : affichages du bureau (`console-affichage.js`, styles dans `affichage.css`, `console.css` inchangé) ; « Lecteur » seulement pendant une lecture ; « Pour toi » avec LB / RB ; Options rangées (« Écrans et fluidité », « Mon PC et mises à jour ») ; après une mise en favori, l'écran suit le jeu.
- **Changer d'écran** : l'écoute du plein écran est posée avant la demande, ce qui supprime deux attentes de 2 secondes. Si « d'un écran à l'autre » désignait les pages d'Omni, ce point reste à reprendre.
- **Bureau** : « Synchroniser » sur l'accueil avec la date ; feuille du classeur découpée en bandes, jaquettes voisines chargées d'avance ; prix de la liste de souhaits actualisés avec la synchronisation ; le lecteur ne passe plus derrière les pages web.
- **Android** : corbeille à côté de chaque roue.
- **Linux, réglages et assistant** : mêmes étapes que sous Windows ; réglages avec valeur actuelle et retour un par un.
- **Linux, disques** : ajout (fstab ou `omni.nix`), formatage en ext4 avec « FORMATER », jamais le disque du système.
- **Linux, démarrage** : connexion automatique et menu de démarrage ; sous NixOS, lignes dans `/etc/nixos/omni.nix` et `nixos-rebuild boot` (jamais `switch`) ; rien pendant une mise à jour du système.
- **GLF OS** : « Mettre à jour GLF OS » lance `glfos-update.service`, le service officiel.
- **Notifications (Linux)** : les avis d'Omni sont retirés au retour sur Omni (`core/notices.js`).
- **Pas repris** : la création d'un compte Linux reste dans les réglages du système ; le déplacement des dossiers du compte vers un autre disque n'est pas repris.

### Ce qui n'a pas pu être vérifié

Aucun vrai Linux, Windows, téléphone ni manette sur la machine de fabrication. Les disques, le démarrage et la mise à jour de GLF OS ont été essayés avec de fausses commandes sur des fichiers d'essai, jamais sur un vrai système. La pastille de GNOME n'a pas pu être observée.

## Omni 2.1.0 (détail complet)

Version publique pour **Windows et Android**. Elle réunit les versions d'essai 2.0.1, 2.0.2 et 2.0.3 (détail ci-dessous).

- **Linux en pause** : `release.yml` saute les travaux AppImage et Flatpak jusqu'à la 2.2, et `publier-release.sh` ne les attend pas.
- **Adresse du dépôt** : `SoryaLuna/Omni` partout dans le programme ; GitHub renvoie vers le nom actuel du dépôt. Le Flatpak 2.0.0 n'accepte que l'ancienne adresse (`SoryaLuna/Omni-Gaming`) : le dépôt reprend ce nom pour qu'il puisse se mettre à jour à la 2.2. Le Flatpak accepte désormais toute adresse du compte du projet.

### Ce qui n'a pas pu être vérifié

La mise à jour depuis l'application Android (elle demande une version publiée) : le choix du fichier, le téléchargement et la vérification de l'empreinte ont été essayés, pas l'installation sur un appareil.

Au premier démarrage sous Windows : les mises à jour de Windows, la création de compte, le retrait de logiciels et le formatage sur un vrai PC.

## Omni 2.0.3 (détail complet)

Version d'essai (demandé).

- **Lecteur de « Mes fichiers »** : nouvelle présentation (liste avec onglets Musique et Vidéos, recherche, pochette ou image, barre de lecture), plein écran ou mini lecteur demandé à chaque lancement, lecture aléatoire, répétition, volume gardé tant qu'Omni reste ouvert, durée des titres lue une fois puis enregistrée. Bouton « Lecteur » dans la barre du haut et entrée « Lecteur » dans les menus de la console.
- **Lecture, sites** : pochette de l'affiche de la série quand Omni la connaît, sinon de la première page du chapitre en cours (PC et Android).
- **Lecture, manette** : en mode console, la manette est relayée aux sites et aux livres ouverts dans Omni (`lecture/padrelay.js`).
- **Lecture, marque-pages** : la phrase marquée reste surlignée ; le message de confirmation est lisible dans les trois ambiances.
- **Outils des boutiques** : la version la plus récente est installée ; « Chercher les mises à jour et installer » met à jour tous les outils ; « Choisir une version » permet de revenir en arrière (les mises à jour automatiques de cet outil sont alors bloquées).

### Ce qui n'a pas pu être vérifié

Aucun vrai Windows, téléphone ni manette sur la machine de fabrication : la manette et le lecteur ont été essayés avec une manette simulée. Les nouvelles versions des outils démarrent, mais aucun jeu n'a été téléchargé avec elles (il faut un compte). Les autres limites de la 2.0.2 restent les mêmes.

## Omni 2.0.2 (détail complet)

Version d'essai (demandé). La 2.0 reste la base : les cinq styles du mode console de la 2.0.1 sont retirés.

- **Mode console** : retour aux deux styles de la 2.0, nommés **Cinéma** (ancien PS5) et **Mosaïque** (ancien Xbox). Les sons Nébuleuse, Bulles et Clochettes restent au choix.
- **EPUB** : nouvelle mise en page (colonnes, une ou deux pages selon l'écran), police Literata (licence SIL OFL, jointe), titres de chapitres lus dans la table des matières, lettrine, ambiances Papier, Sépia et Nuit, ruban de marque-page ; place gardée quand la taille du texte ou l'écran change.
- **Manette dans le lecteur** : en mode console, la fenêtre d'Omni garde la manette quand un livre est ouvert (`lecture/host.js`).
- **Mini lecteur** (« Mes fichiers ») : « Réduire » (touche Y ou R) ; la manette reste à Omni ; « Lecteur » dans le menu de la console pour le rouvrir ; lecture mise en pause quand un jeu démarre.
- **Retour après un jeu** : la fermeture est confirmée par un second relevé rapproché, les relevés restent rapprochés quand Steam tarde à noter la fermeture, et la surveillance des programmes du jeu n'est plus abandonnée après une minute ; le journal note la fermeture vue et la fin de partie.
- **Cartes** : après un booster, retour à « Collection de cartes » ; bloc du haut de la page plus compact en mode console ; deux boosters d'essai de plus dans les versions d'essai.

### Ce qui n'a pas pu être vérifié

Aucun vrai Windows, téléphone ni manette sur la machine de fabrication. La manette dans le lecteur et le mini lecteur ont été essayés avec une manette simulée. Le retour après un jeu a été essayé avec une horloge simulée. Les autres limites de la 2.0.1 restent les mêmes.

## Omni 2.0.1 (détail complet)

Version d'essai (demandé), préparée pour Windows et Android. Les demandes propres à Linux sont pour plus tard.

- **Livres** : PDF (pdf.js), EPUB (lecteur d'Omni), CBZ et CBR (libarchive en WebAssembly), sur PC et Android, avec marque-pages et place reprise. Chaque livre est rangé sous son empreinte : le même livre n'est jamais renvoyé. Échange par morceaux sur le QR code (`core/bookshare.js`), fenêtre ouverte jusqu'à la fin. Aucun déverrouillage de livre protégé.
- **Mode console** : styles Omni (par défaut), Cinéma, Mosaïque, Hybride et Portable, sons propres à chacun ; « A » lance le jeu depuis l'accueil ; raccourcis de streaming ; flèche « bas » du menu corrigée ; clavier du Social sur « Y ».
- **Mes fichiers** (Multimédia) : lecteur MP3, MP4 et autres formats lus par le navigateur intégré.
- **QR code** : cases Cartes, Liste de jeux, Roues, Collections, Multimédia, Lecture, gardées ; choix du premier démarrage envoyables au téléphone (`pc-choix.json`, sans compte ni mot de passe).
- **Synchronisation** : toutes les 4 heures par défaut et après la fermeture d'un jeu ; ligne « continue en arrière-plan » après la connexion Steam.
- **Premier démarrage (Windows)** : mises à jour Windows et logiciels avec progression, vérification, compte local (mot de passe transmis à Windows par variable d'environnement, jamais enregistré), retrait des logiciels préinstallés, formatage confirmé par « FORMATER » avec disque système bloqué, reprise après un arrêt, Battle.net corrigé, launchers déjà installés masqués.
- **Outils des boutiques** : « Choisir une version » (liste des versions publiées sur GitHub, empreinte vérifiée) ; une version plus ancienne que la dernière bloque les mises à jour automatiques.
- **Actualités** : français ou anglais, au choix pour tous les jeux.
- **Android** : mise à jour depuis les versions GitHub (empreinte, nom du paquet et numéro vérifiés), QR code entre deux appareils Android, réglage du son remis une fois et touches de volume sur le son de l'application.
- **Cartes et logo** : couleurs des boosters, satellite du dos et logo officiel corrigés.
- **Écran « Bienvenue sur Omni 2.1 »** : reprend désormais les grandes nouveautés à chaque version publique.

### Ce qui n'a pas pu être vérifié

Aucun vrai Windows, téléphone ni manette sur la machine de fabrication. Mises à jour de Windows, création de compte, retrait de logiciels et formatage essayés avec de faux outils seulement. QR code entre appareils Android essayé entre deux pages simulées et un petit serveur d'essai, pas entre deux vrais appareils. La mise à jour Android ne pourra être essayée pour de vrai qu'à la prochaine version publique avec un APK. La cause exacte du son coupé sur certains appareils n'a pas été trouvée dans le code. La bibliothèque qui lit les CBR (libarchive 3.7.7, isolée en WebAssembly) a des failles connues corrigées dans la 3.8.0.

## Omni 2.0.0 (détail complet)

Version publique. Elle réunit les versions d'essai 1.4.1 à 1.4.16 (détail plus bas) et ajoute, à la demande :

- **Bienvenue** : écran « Bienvenue sur Omni 2.0 », une seule fois, après la mise à jour ou à la première installation (PC).
- **GLF OS et NixOS, jeux Epic, GOG et Amazon** : sans le Steam du système, `umu-run` ne trouvait pas `python3`. Omni installe `umu-launcher` de nixpkgs avec `nix profile` (`core/nixumu.js`) et l'utilise.
- **Téléphone et pare-feu** (Linux) : bouton « Ouvrir le pare-feu » pour le port 47831 (`core/firewall.js`, `pkexec`). NixOS : jusqu'au redémarrage ; `ufw` : règle gardée, refermable.
- **Manette en souris** (Linux) : quand `/dev/uinput` est refusé, bouton « Autoriser la manette » (`core/mouseaccess.js`) : droit donné à la personne connectée jusqu'au redémarrage.
- **Mode console** : le classeur a la même page qui tourne qu'au bureau, avec son bruit ; page « Cartes » : bouton « Synchroniser (QR code) » et touche X.
- **Audit** : Steam en Flatpak fermé par sa propre commande ; Omni revient devant quand un jeu ne démarre pas ; dans les Options en style PS5, « bas » ne saute plus le curseur du volume ; la sélection reste sur l'onglet à l'ouverture des Boutiques et du Social ; la page « Ce qu'Omni fait avec vos données » parle du téléphone, de la Lecture et du pare-feu.
- **Présentation** : README réorganisé, nouvelles captures.

### Ce qui n'a pas pu être vérifié

Aucune vraie manette, aucun vrai Windows ni Linux, aucun téléphone réel sur la machine de fabrication. Les boutons « Ouvrir le pare-feu » et « Autoriser la manette » ont été essayés avec de faux outils seulement. L'installation de `umu-launcher` par Nix a été confirmée à la main sur GLF OS, pas encore par Omni lui-même. Déplacements essayés par un parcours automatique (styles PS5 et Xbox).

## Omni 1.4.16 (détail complet)

Version d'essai (demandé, maquettes validées).

- **Cartes** : nouvelle apparence des cartes des boosters (sept raretés et dos), commune au PC et au téléphone (`src/shared/tcg.js`, `tcg.css`) ; cartes retournées une par une à l'ouverture. La carte de la roue ne change pas de principe.
- **Classeur** (bureau) : la page tourne autour des anneaux, avec un bruit de papier fabriqué par le programme et un bouton pour le couper (préférence locale).
- **Social** : bouton « Cacher / Afficher les amis Steam » au bureau et en mode console (touche X) ; le choix est gardé sur le PC, séparément pour les deux modes.
- **Menu console** : « Amis » devient « Social ».
- **Barre du haut Xbox** : tuiles avec icônes, cloche des notifications (pastille), bouton Menu carré.
- **Options du mode console** : mêmes rubriques qu'au bureau, « Connexion » et « Système » réunies dedans ; PS5 : liste à gauche avec titres de groupe ; Xbox : groupes en haut (LB / RB), rubriques à gauche, réglages en tuiles ; recherche d'un réglage ; la barre du haut est masquée sur cette page. La carte d'aide du bas ne paraît que s'il y a plus à lire.
- **Manette** : pour haut et bas, la rangée la plus proche d'abord, puis l'élément le plus proche dans cette rangée (avant : un saut vers un élément mieux aligné mais plus loin) ; en style Xbox, les tuiles des réglages se parcourent comme à l'écran ; au clavier, les flèches sortent de la case de recherche.
- **Données personnelles** : phrases citées retirées des commentaires et des documents, noms d'exemple neutres dans les essais.

### Ce qui n'a pas pu être vérifié

Aucune vraie manette, aucun vrai Windows ni Linux, aucun téléphone réel ; le bruit des pages n'a pas été écouté. Déplacements essayés par un parcours automatique de chaque élément dans les quatre directions (styles PS5 et Xbox), sur une machine d'essai.

## Omni 1.4.15 (détail complet)

Version d'essai (demandé).

- **Cause** (Linux, certaines cartes Wi-Fi, téléphone Android) : après un échange, une liaison Wi-Fi directe (TDLS) reste ouverte entre le téléphone et le PC, à moitié montée. Les diffusions du PC arrivent au téléphone, ses réponses directes non : la poignée de main TCP échoue avant qu'Omni reçoive quoi que ce soit. `iw dev wlan0 station dump` montrait le téléphone en « TDLS peer: yes » ; après `wpa_cli set tdls_disabled 1`, trois synchros d'affilée ont réussi.
- **PC (Linux)** : `core/wifitdls.js` repère la liaison, et la coupe à la demande (`pkexec`), avec un script dans `/etc/NetworkManager/dispatcher.d/90-omni-tdls`. Annulable.
- **Téléphone** : `WifiManager.setTdlsEnabled(adresse du PC, false)` avant et après chaque envoi.
- **Roue du téléphone** (demandé) : le bouton « Choix » s'appelle « Options », avec trois points ; il ouvre toujours la même liste.

### Ce qui n'a pas pu être vérifié

Le bouton de réparation n'a été essayé qu'avec de faux outils. La demande faite par le téléphone n'a pas été essayée sur un vrai téléphone. Systèmes sans interface de commande de wpa_supplicant (Fedora, Bazzite probablement) : pas de bouton, seulement un avertissement.

## Omni 1.4.14 (détail complet)

Version d'essai (demandé).

- **Page Cartes** (bureau) : « Synchroniser (QR code) » et « Importer ».
- **Attente** : 90 s après la lecture, 20 s après l'envoi des cartes (8 s auparavant, trop court quand le téléphone essaie d'abord des adresses muettes).
- **Garde-fous** : huit secondes au plus pour la mémoire de la roue et la liste des plateformes.
- **Journal** : chaque demande et chaque refus, le port, la version d'Omni.

### Ce qui n'a pas pu être vérifié

La panne « le téléphone n'atteint pas le PC » signalée sous Linux n'est pas résolue par cette version : le navigateur du téléphone ne joint pas non plus le PC. Aucun essai sur matériel réel.

## Omni 1.4.13 (détail complet)

Version d'essai (demandé).

- **Cause** : après un échange, le téléphone remplaçait sa collection par celle du PC, et n'envoyait au PC que les boosters pas encore arrivés quelque part. Avec deux PC, les cartes propres à l'un disparaissaient du téléphone et n'arrivaient jamais sur l'autre.
- **Correction** (choix : « tout s'additionne ») : le téléphone envoie toute sa collection ; le PC la fusionne (plus grand nombre d'exemplaires par rareté), ajoute les nouveaux boosters et renvoie le tout ; le téléphone fusionne à son tour. Même chose par le fichier « Sans Wi-Fi commun ».
- **Essai** : vrai code du téléphone et vrai programme PC, Linux puis Windows puis Linux : trois collections identiques.

### Ce qui n'a pas pu être vérifié

Aucun essai sur un vrai Windows, un vrai Linux de bureau ni un vrai téléphone. Deux cartes identiques gagnées séparément sur deux appareils comptent pour le plus grand des deux nombres, pas pour leur somme.

## Omni 1.4.12 (détail complet)

Version d'essai (demandé).

- **Synchronisation** : le téléphone envoie en deux temps (liste, puis cartes et roues). Depuis la 1.4.6, le PC fermait sa fenêtre après la première réponse : le second envoi échouait. La porte reste ouverte jusqu'à huit secondes sans nouvelle demande. Reproduit puis vérifié avec le code Java du téléphone.
- **Clavier de la recherche** : depuis « Synchroniser », « gauche » ne bougeait pas à la manette ; « Rechercher un jeu » et « Trier » étaient inatteignables.
- **Clavier à l'écran** (`shared/osk.js`) : champs d'Omni, pages de la Boutique et du Social (la page est raccourcie au-dessus du clavier), Lecture, fenêtres ordinaires (Omni passe devant, puis s'efface et tape le texte). Mots de passe compris (demandé) : affichés en points, ni gardés ni écrits.
- **Linux** : la frappe suit la disposition du clavier du système (libxkbcommon), lue dans KDE, GNOME ou `localectl`. Vérifiée caractère par caractère en français, belge, américain, allemand et suisse. Un caractère que la disposition n'a pas est signalé à l'écran.
- **Windows** : frappe par `SendKeys`, seulement si la fenêtre du navigateur est devant.
- **Mode console** : pages étroites sur toute la largeur ; rubriques de « Pour toi » fixes ; déplacements rangée par rangée.

### Ce qui n'a pas pu être vérifié

Aucun essai sur un vrai Windows, un vrai Linux de bureau, un vrai téléphone ni une vraie manette. La frappe dans une fenêtre ordinaire n'a pas été essayée dans un vrai navigateur, ni le script Windows. Les fenêtres de connexion des launchers (fenêtres à part) n'ont pas le clavier à l'écran.

## Omni 1.4.11 (détail complet)

Version d'essai (demandé ; retours : thèmes du menu PS5 à remplacer par PS5 et Xbox, notifications cachées derrière le menu, boutons du bas qui dépassent, Steam qui s'ouvre sans arrêt sous Linux).

- **Affichage arrêté** : la page principale d'Omni est rouverte dans le même mode (essayé en la faisant planter exprès) ; trois arrêts en une minute : proposition de redémarrer.
- **Fichiers** (`core/store.js`) : nouvel essai (EPERM, EACCES, EBUSY, moins de 2 secondes), écriture forcée sur le disque avant le remplacement, demandes d'enregistrement regroupées. Même chose pour les sauvegardes de jeux et la roue.
- **Synchronisation par dossier** : un fichier présent mais illisible n'est plus écrasé tout de suite (quatre passages d'attente).
- **Steam sous Linux** : relecture de tout ce qui peut lancer Steam. Rien ne l'ouvre en boucle. Trois durcissements : aucune page web n'a de permission par défaut (dont « ouvrir un autre programme »), « -silent » n'est plus envoyé à un Steam déjà ouvert, et chaque demande est notée dans le journal. Steam a son propre réglage qui le met devant avec le bouton Xbox ou PS : ajouté à l'aide.
- **Mode console** : carte « Style », aide au milieu (`fitHints`), progression devant et à droite de l'aide, haut et bas entre un bouton du menu et sa carte.
- **Android** : `onRenderProcessGone` (Android 8 et plus) dans les trois écrans, page mise en pause en arrière-plan, bouton « Liste » de la roue, noms de collections très longs. Numéro interne 10411, nouvel APK.
- **Composants** : `semver` 7.8.6 pour la mise à jour automatique (alerte GHSA-rfgr-cjwv-66j6), aussi dans la fabrication sur GitHub.
- **Ménage** : 17 règles de style, 5 morceaux de code et 55 traductions qui ne servaient plus.
- **Mesures** (bibliothèque de 3 000 jeux, sans carte graphique) : chaque page s'ouvre en moins de 0,25 seconde ; défilement à 60 images par seconde ; mémoire stable après huit tours de toutes les pages.
- **Contrôles** : 712 clics automatiques en français et en anglais, toutes les pages du mode console à la fausse manette dans les deux styles, 32 commandes PowerShell relues par PowerShell, sept pages du téléphone en quatre tailles.

### Ce qui n'a pas pu être vérifié

Aucun essai sur un vrai Windows, un vrai Linux de bureau, un vrai téléphone ni une vraie manette. Steam n'a pas pu être lancé : la cause de son ouverture chez l'utilisateur n'est pas prouvée. La réouverture de la page sur Android n'a pas été provoquée sur un appareil.

## Omni 1.4.10 (détail complet)

Version d'essai (demandé) : manette dans la fenêtre « Réglages » de Prime Video, Prime Video sous Linux, et manette sous Linux.

- **Manette, fenêtres de Multimédia** : parcours rangée par rangée (la règle de « Filtres et tri »), pour ne plus sauter de bouton. Le menu « Ouvrir avec » ouvrait une liste que la manette ne commande pas : A passe maintenant au choix suivant.
- **Prime Video sous Linux** : la page pilotée par Omni répondait « indisponible ». Essai de l'utilisateur : avec « Utiliser la manette » coupé, le site s'ouvre. Sous Linux, Prime Video s'ouvre donc en fenêtre ordinaire ; l'interrupteur reste là pour réessayer. Sous Windows, rien ne change. Omni ne maquille pas son navigateur piloté pour tromper le site.
- **La manette en souris sous Linux** (`core/linuxmouse.js`) : même comportement que sous Windows. Un script Python crée une souris et un clavier virtuels (« uinput ») ; Python est celui du système, sinon celui qu'Omni télécharge déjà pour ses outils. Aucun mot de passe. Si le système refuse, Omni le dit et la fenêtre reste ouverte.
- **Limite** : Linux ne dit pas quelle fenêtre est devant. Omni n'envoie rien quand lui-même est devant ou qu'un jeu lancé par lui tourne ; si l'on passe à un autre programme pendant que la fenêtre reste ouverte, la manette y déplace aussi la souris.
- **Android** : numéro interne 10410, sans nouvel APK (celui de la 1.4.5 reste valable).

### Ce qui n'a pas pu être vérifié

La manette a été jouée avec une fausse manette, pas une vraie. La souris virtuelle est vérifiée avec un faux « uinput » (les réglages et les événements sont relus), jamais sur un vrai Linux : ni le droit d'accès sur CachyOS, Bazzite et GLF-OS, ni la vitesse du curseur, ni la fermeture d'un navigateur Flatpak avec Select + Start. La cause exacte du refus chez Amazon n'est pas connue.

## Omni 1.4.9 (détail complet)

Version d'essai (demandé).

- **Deux façons d'installer sur CachyOS** : Flatpak (proposé par défaut) ou « CachyOS / AUR ». Un paquet présent dans les dépôts officiels de CachyOS est pris là (un seul `pkexec pacman` pour tout le lot) ; sinon il vient de l'AUR. Noms repris du projet « Premier Démarrage Linux », vérifiés alors sur un vrai CachyOS.
- **AUR** : toujours dans un terminal (Konsole, Ptyxis, GNOME Terminal…), sans réponse automatique, contenu des paquets affiché sans pagineur. `paru` et `base-devel` sont ajoutés avec `pacman` s'ils manquent. Aucun logiciel de prise en main à distance depuis l'AUR (AnyDesk reste en page officielle ou en Flatpak s'il existe).
- **Ce qu'Omni retient** : seulement les paquets qu'il a réellement installés, pour ne jamais retirer ce qui était déjà là.
- **Mises à jour** : les Flatpak par Omni ; le système et l'AUR avec Cachy-Update (ou arch-update), ouvert dans un terminal.
- **Messages d'erreur** : base pacman occupée, paquet disparu, dépôts en retard (mettre à jour d'abord), dépendance qui empêche un retrait.
- **Roue en mode console** : les quatre tirages passent sur deux rangées quand la colonne est trop étroite pour leurs noms (largeur mesurée, à douze tailles de fenêtre).
- **Android** : numéro interne 10409, sans nouvel APK (celui de la 1.4.5 reste valable).

### Ce qui n'a pas pu être vérifié

Aucun essai sur un vrai CachyOS : `pacman`, `pkexec`, `paru` et le terminal ont été remplacés par de faux programmes. GNOME sur CachyOS et Windows n'ont pas été essayés.

## Omni 1.4.8 (détail complet)

Version d'essai (demandé).

- **Roue des choix** : le nom du gagnant écrit au centre de la roue était caché par le bouton au logo. Quand le nom ne se lit pas sur sa part (mode compact, nom coupé ou lettres de moins de 11 points), un bandeau l'affiche en bas de la roue jusqu'au tour suivant. Rien de changé pour une petite roue.
- **Mode console** : de la rangée des jeux, « bas » va à Multimédia, puis à la suite (« Mes jeux / Collections » en style Xbox, « Jouer » puis « Continuer à lire » en style PS5) ; « haut » fait le chemin inverse.
- **Bazzite** : Flatpak seul, même quand Nix est présent ; « Semi auto » (choisir la forme) n'est proposé que s'il y a deux formes ; les logiciels sans Flatpak (btop, DaVinci Resolve, 7-Zip, UnRAR) ouvrent leur page officielle. Ark ajouté en Flatpak.
- **GNOME** : réglages et outils du système vérifiés sur des systèmes simulés Bazzite et CachyOS.
- **Nom** : fichiers `Omni-…`, programme Windows `Omni.exe`, logo sans « Gaming ». Les identifiants cachés ne changent pas (données, réglages, identifiant Flatpak et Windows), rien n'est perdu. Désinstallateur, raccourcis, entrée Steam et raccourci de la version zip reconnaissent l'ancien et le nouveau nom.
- **Android** : numéro interne 10408, sans nouvel APK (celui de la 1.4.5 reste valable).

### Ce qui n'a pas pu être vérifié

Aucun essai sur un vrai Bazzite ni sur un vrai CachyOS. Sous Windows, rien n'a été essayé sur un vrai PC : la mise à jour avec le changement de nom (raccourcis, icône épinglée, démarrage automatique, Steam) est à essayer. La mise à jour automatique d'un Flatpak d'avant la 1.4.8 ne trouvera pas les nouveaux fichiers.

## Omni 1.4.7 (détail complet)

Version d'essai pour Linux, GLF OS d'abord (demandé).

- **Premier démarrage sous Linux** : même écran que sous Windows, avec son propre moteur (`src/core/pcsetup/linux.js`) et sa liste fermée (`catalog-linux.js`, reprise du projet « Premier Démarrage Linux »). Omni ne passe jamais administrateur : Flatpak « --user » ou « nix profile », pour le compte seulement. Depuis l'AppImage, les commandes partent hors de la « bulle » (`systemd-run --user`).
- **Comment installer ?** : au lieu des dossiers (Windows), le choix porte sur la forme. Auto, Semi auto (logiciel par logiciel), Manuel (un par un : installer, voir sa page, passer).
- **Réglages** : 5 pour KDE Plasma, 6 pour GNOME ; la valeur d'avant est gardée et remise par « Remettre comme avant ».
- **Disques** : montrés seulement ; le formatage reste dans le gestionnaire de partitions.
- **Paquets non libres** (Chrome, Discord, Steam, Lutris, XIVLauncher…) : autorisation donnée à Nix pour la commande seulement.
- **Lecture** : sans trousseau sous Linux, le texte dit « seulement brouillés » au lieu de « chiffrés ».
- **Android** : numéro interne 10407, sans nouvel APK (celui de la 1.4.5 reste valable).

Vérifié sur la machine de fabrication (Ubuntu) : commandes `nix profile` avec un paquet minuscule, noms des paquets dans NixOS 26.11, réglages de KDE et de GNOME appliqués puis remis, écrans sous KDE et GNOME.

### Ce qui n'a pas pu être vérifié

- Un vrai GLF OS : aucune installation réelle en Flatpak ou depuis nixpkgs (téléchargements non autorisés sur la machine de fabrication), l'effet des réglages à l'écran, les disques, les fenêtres du système.
- CachyOS et Bazzite : reconnus, mais rien n'y a été essayé.

## Omni 1.4.6 (détail complet)

Version d'essai pour Windows, sur les retours de la fiche « essais 1.4.5 ».

- **« Comment installer ? »** (demandé) : étape entre les réglages et l'installation. **Auto** : winget en silencieux, emplacements habituels. **Semi auto** : disque fixe et dossier commun, puis un dossier par logiciel (`--location`) ; messageries, composants, Microsoft Store et pages officielles imposent le leur ; un dossier resté vide est signalé. **Manuel** : `--interactive`, les fenêtres s'ouvrent une à une. Le dossier tapé est vérifié avant toute installation (chemin « X:\… », jamais dans Windows).
- **AdwCleaner** (code winget -1978335107) : le paquet s'installe « pour l'utilisateur » et winget le refuse depuis un Omni lancé en administrateur. Omni réessaie pour tout le PC (`--scope machine`), puis ouvre la page officielle.
- **Mode console, page Jeux** : X ouvre « Filtres et tri » (maquette « X Filtres et tri ») au lieu de la fiche ; les choix restent le temps de la séance, avec une pastille « Effacer les filtres ».
- **Retours 1.4.5** : détection des logiciels déjà installés (nom dans Windows et dossiers Riot) ; grands écrans ; titre « Jeux » retiré ; roue au bureau et en console (modes visibles) ; console 20 % plus petite ; rangée « Multimédia » ; menu PS5 refait ; titres qui débordaient ; PS5 et Xbox côte à côte avec proposition des sons ; fenêtre du téléphone fermée après la synchronisation.
- **Android** : numéro interne 10406, sans nouvel APK (celui de la 1.4.5 reste valable).

### Ce qui n'a pas pu être vérifié

- Un vrai Windows : les trois façons d'installer (les commandes winget sont vérifiées, pas leur effet ; certains installeurs peuvent ignorer le dossier choisi ou rester silencieux en mode Manuel), AdwCleaner, une vraie manette et un vrai grand écran.

## Omni 1.4.5 (détail complet)

Version d'essai pour Windows et Android (demandé, avec une fiche d'essai « En route vers la 2.0 »).

- **Accueil** : deuxième rangée « Installés sur ce PC » ; carte « Lecture » sous « Regarder, écouter ».
- **Zip de test** : nommé `Omni-…` (l'installateur et l'AppImage gardent le nom `OmniGaming-…`, qui sert aux mises à jour).
- **Lecture** (projet « Marque-Page 2.0 » intégré) : dans Multimédia sur PC, bouton à part sur Android. Sites ajoutés par l'utilisateur, aucun nom de site dans le code. Synchronisation par QR code avec l'échange habituel, ou par Koofr, qui ne reçoit que les lectures et les sites de lecture, chiffrés.
- **Écrans du bureau** (maquettes validées) : filtres en listes déroulantes, roue allégée, cartes en grille ou en classeur, heures par mois, rubriques d'Options « Bibliothèque » et « Mon PC et mises à jour ». Les derniers chiffres de l'identifiant Steam ne sont plus affichés.
- **Mode console** : accueil et menu façon PS5 ou Xbox (sans logo ni image de Sony ou Microsoft), barre Accueil / Jeux / Collections / Cartes / Multimédia ; Favoris et « À quoi jouer ? » passent dans le menu ; roue simplifiée (X : choix, Y : autre roue, le reste sous « Plus »). Les réglages de la console gardent leur présentation. Le verrou de `console.js` et `console.css` (`test/console-lock.js`) a été mis à jour.
- **Premier démarrage du PC** (projet « Premier Démarrage » intégré, Windows) : logiciels, réglages avec annulation, mises à jour, applications inutiles, formatage, comptes. Différences avec le projet d'origine : les pilotes NVIDIA et AMD et quelques logiciels ouvrent la page officielle ; pas de mémo PDF ; les comptes se créent dans les réglages de Windows (Omni ne demande aucun mot de passe) ; la position de la barre des tâches n'est pas reproduite ; les deux réglages sans retour possible sont marqués « Sans annulation ».
- **Android** : numéro interne 10405, autorisation « état du réseau » (synchronisation de Lecture).
- **Tests** : six anciens tests décrivaient l'ancienne présentation (autorisations Android, rubriques d'Options, barre et rubriques du mode console, roue de la console) ; ils suivent maintenant les maquettes validées.

### Ce qui n'a pas pu être vérifié

- Un vrai Windows : en particulier le Premier démarrage (installations, réglages, autorisation de Windows, formatage). La syntaxe des commandes a été vérifiée, pas leur effet.
- Un vrai téléphone ou une vraie tablette Android, la caméra et le QR code.
- De vrais sites de lecture, un vrai compte Koofr, les amis Steam, une vraie manette.

## Omni 1.4.4 (détail complet)

Version d'essai. Premier morceau de la 2.0, numéroté dans la suite des 1.4 (demandé).

- **Menu du bureau** (maquettes validées) : huit entrées et quatre boutons à droite. « Connexion », « À quoi jouer ? », « Pour toi », « Téléchargements », « Options » et « + » ne sont plus des entrées de texte.
- **Accueil** : nouvelle page, ouverte en premier (réglage « Page ouverte en premier »). La carte « Continuer à lire » des maquettes viendra avec le lecteur.
- **Rangement de « Pour toi »** : chaque rubrique a rejoint sa page ; le mode console garde « Pour toi » tel quel.
- **Corrections** : nom de la roue et barre des Boutiques coupés à 1280 pixels de large ; la page de la roue dépassait de la fenêtre.
- **Tests** : quatre anciens tests décrivaient l'ancien menu (ordre Social / Boutiques, « Pour toi » dans le menu, amis hors de la page Social) ; ils suivent maintenant les maquettes validées.
- **Android** : numéro interne 10404, aucun autre changement.

### Ce qui n'a pas pu être vérifié

- Un vrai Windows, avec de vrais comptes, de vraies jaquettes et une vraie manette.
- Les boutiques, le Social et les plateformes vidéo en ligne : la machine de test n'y a pas accès.
- Un vrai téléphone ou une vraie tablette Android.

## Omni 1.4.3 (détail complet)

Version d'essai. PC et application Android portent maintenant le même numéro (avant : PC 1.4.2, Android 0.0.5).

- **Nom** (demandé) : tout ce qui s'affiche dit « Omni ». Ne changent pas, pour ne rien casser : l'identifiant de l'application, le dossier des données, le fichier « Omni Gaming.exe » et son désinstallateur, les noms des fichiers publiés (`OmniGaming-…`), l'adresse du dépôt, l'identifiant écrit dans les sauvegardes. Raccourcis Windows : l'installateur les renomme ; le dossier des raccourcis de jeux du menu Démarrer est repris ; l'entrée Steam ajoutée sous l'ancien nom n'est pas doublée.
- **Sons des cartes** (demandé) : le mode Cartes n'avait que le « clac » de la roue et la fanfare. Il a maintenant un mélange, une sortie de carte et un retournement, fabriqués par le programme (aucun fichier son ajouté). Même code sur PC et Android.
- **8 boosters de test sur PC** (demandé) : une fois par version de test, comme sur Android.
- **Android** : numéro interne 10403 (la mise à jour se pose par-dessus la 0.0.5). Contient la 0.0.5 (nouvel écran de la roue).

### Ce qui n'a pas pu être vérifié

- Les sons à l'oreille : ils ont été vérifiés par mesure sur une machine de test, pas écoutés.
- Le renommage sur un vrai Windows ou un vrai Linux : raccourcis, entrée dans Steam, mise à jour depuis une version nommée « Omni Gaming ».
- Un vrai téléphone ou une vraie tablette Android.

## Omni Gaming 1.4.2 (détail complet)

Version d'essai (demandé). Côté PC : 1.4.2. Application Android : 0.0.2.

- **Animations et fluidité** (application Android) : transitions entre les pages, la jaquette « vole » vers la fiche et revient, jeux chargés par paquets de 60, position gardée au retour. La mise en page générale reste la même. Les animations se coupent si Android demande de les réduire.
- **Icônes du bas** : style « Anneau » (choisi parmi des maquettes) : la page ouverte est dans un anneau Omni avec son satellite.
- **Roue des choix** : comme celle du PC, lancée au doigt dans les deux sens, avec lumières, « clics », vibrations, confettis. Le gagnant est tiré au sort d'abord (avec les pourcentages), puis la roue s'arrête dessus. Roues créées sur le téléphone : un nom, un choix par ligne.
- **Roues vers le PC** (demandé) : à chaque échange, les roues du téléphone sont ajoutées à celles du PC (`core/phonewheels.js`). Même nom et mêmes choix : rien n'est ajouté. Même nom, choix différents : « Nom (téléphone) ». Une roue modifiée sur le téléphone seulement est mise à jour ; modifiée sur le PC seulement, le PC la renvoie au téléphone. Rien n'est jamais supprimé sur le PC.
- **Correction** : depuis la 1.4.1, les roues faites sur le PC n'arrivaient pas sur le téléphone. La page de la roue est un cadre dans la page d'Omni, et sa mémoire est séparée de celle d'une fenêtre ouverte directement sur elle, où Omni regardait. Omni passe maintenant par une page cachée avec le même cadre (`renderer/roue-porte.html`). Vu dans la vraie application : roue créée par la page de la roue, reçue sur le téléphone ; roues du téléphone visibles dans la page de la roue.
- **Boosters et cartes** : paquet à déchirer, cartes à retourner, éclats selon la rareté, classeur qui se tourne au doigt, carte qui s'incline.
- **Multimédia** : grandes cartes, icônes des applications installées, ordre et masquage, choix « appli » ou « sans pub » pour chaque carte. YouTube et les sites ajoutés s'ouvrent par défaut sans pub.
- **Antipub** (demandé) : une application Android ne peut pas filtrer les autres applications. Choix de l'auteur : Firefox avec uBlock Origin. Omni ouvre les sites dans Firefox, donne la page d'uBlock Origin et copie les blocages à coller dans « Mes filtres ». Une liste de départ peut être ajoutée à la construction (`OMNI_BLOCAGES`), hors du dépôt.
- **Autorisation ajoutée** : vibration.

### Contrôles faits

- Suite de tests complète ; nouveaux tests pour la fusion des roues, l'arrêt de la roue, les blocages et le Multimédia.
- Écrans de l'application essayés dans Chrome, en taille téléphone et tablette, avec un faux pont Android et le vrai code d'échange du PC.

### Ce qui n'a pas pu être vérifié

- L'application sur un vrai téléphone ou une vraie tablette Android : fluidité, vibrations, icônes des applications, ouverture dans Firefox, ajout des blocages dans uBlock Origin.
- L'échange sur un vrai réseau de maison.

### Application Android 0.0.5 (PC inchangé : 1.4.2)

Demandé après essai de la 0.0.4 : remplacer les fenêtres grises d'Android par des listes dans l'esprit d'Omni, rendre les menus de la roue pratiques sur téléphone, et pouvoir allumer la soirée rapidement. Fait d'après la maquette choisie.

- **Listes à choisir** : un panneau Omni qui monte du bas remplace toutes les listes grises d'Android, dans l'application et dans la roue.
- **Roue, écran au repos** : la roue en grand, deux puces (mes roues, façon de tirer), le rond **Soirée** (allumée ou éteinte en un toucher), le bouton **Tourner** et le rond **Choix**.
- **Résultat** : une carte avec **Relancer**, **Pas ce soir** et **C'est parti**.
- **Tiroir** (glisser vers le haut) : Choix, Soirée, Résultats, Réglages. Il prend la place du menu de l'application tant qu'il est ouvert ; glisser vers le bas ou la touche retour le referme, glisser de côté change d'onglet.
- **Choix** : toucher une ligne pour la modifier (nom, chance, pas ce soir, supprimer), la glisser vers la gauche pour la supprimer, champ d'ajout fixé en bas.
- **Page Jeux** : la recherche et le filtre passent dans une barre en bas, sous le pouce.
- En grand écran, la roue garde la présentation du PC. La roue du PC ne change pas.
- Pas repris de la maquette : la couleur choisie pour chaque choix (la roue ne sait pas le faire, les couleurs viennent de la palette).
- Contrôles faits : suite de tests complète ; écrans, boutons et gestes essayés dans Chrome de 320 × 568 à 1280 × 752, avec un faux pont Android.
- Ce qui n'a pas pu être vérifié : un vrai téléphone ou une vraie tablette Android (gestes au doigt, clavier, touche retour, sons, vibrations).

### Application Android 0.0.4 (PC inchangé : 1.4.2)

- Page Roue : une seule barre en bas. La barre d'onglets de la roue devient un bouton **Menu** qui ouvre 6 grandes cases (Choix, Soirée, Stats, Historique, Aide, Réglages) ; dans chaque page, **Menu** revient aux cases et la croix revient à la roue. La touche retour du téléphone ferme d'abord le menu. En grand écran, les onglets restent sur le côté. La roue du PC ne change pas.
- L'aide de la roue et les écrans de premier démarrage parlent du menu, plus d'onglets.
- Rond de l'icône choisie, dans le menu du bas : recentré (il était décalé par un second centre de rotation).
- Très petits téléphones : le texte « Tourner la roue » n'est plus coupé.
- Versions de test : 8 boosters en réserve et compte du jour remis à zéro, une seule fois par version.
- Ce qui n'a pas pu être vérifié : un vrai téléphone Android (gestes, touche retour, sons).

### Application Android 0.0.3 (PC inchangé : 1.4.2)

Demandé après essai de la 0.0.2 sur téléphone.

- **Icônes du bas** recentrées dans leur anneau.
- **Filtres** de la bibliothèque, des collections et des cartes en menus déroulants.
- **Roue des choix** : la page de la roue du PC, dans sa version téléphone (styles, règles, soirée, statistiques, dés, pièce, cartes), à la place de la roue propre à l'application. Elle est recopiée dans l'APK au moment de la construction (`android/roue-page.js`). Les roues s'échangent dans les deux sens : modifiées ou renommées d'un côté, elles le sont de l'autre, sans doublon ; une roue supprimée sur le téléphone n'y revient pas et reste sur le PC. Les roues créées avec la 0.0.2 sont reprises.
- **Boosters** : le tirage du PC (mêmes animations, mêmes sons).
- **Multimédia** : choix du navigateur, Firefox (par défaut, avec uBlock Origin), Brave (bloqueur intégré) ou celui du téléphone. Les blocages se copient et se collent à la main : une application ne peut pas écrire dans les réglages d'un autre navigateur. La liste des blocages n'est pas publiée. En option, le DNS privé `dns.adguard-dns.com` d'Android.

Contrôles faits : suite de tests complète, avec de nouveaux tests (`test/android003.test.js`) ; application essayée dans Chrome à la taille 360 × 780 avec un faux pont Android et le vrai code d'échange du PC.

Ce qui n'a pas pu être vérifié : un vrai téléphone (roue, sons, vibrations, téléchargement des jaquettes pour les cartes, enregistrement de fichiers depuis la roue, ouverture dans Firefox et Brave, chemins des réglages de Brave et de Firefox).

## Omni Gaming 1.4.1 (détail complet)

Version d'essai (demandé). Côté PC : 1.4.1. Application Android : 0.0.1.

- **Application Android** (dossier `android/`) : accueil en grille, fiche d'un jeu (lecture seule), collections (mes catégories, sagas, genres, bibliothèque, boutiques), Roue des choix (« Ma bibliothèque » et les roues du PC), boosters et classeur, Multimédia (ouvre l'application de la plateforme, sinon le site), tablette avec la fiche à droite. Même code que le PC pour les raretés, les sagas, les filtres et les cartes. Construite sans Android Studio (`android/construire-apk.sh`). En français seulement.
- **Échange par QR code** : « Connecter mon téléphone… » (Options > Sauvegardes et données). Un petit serveur sur le réseau local, ouvert seulement tant que la fenêtre est affichée (10 minutes au plus, fermé après 20 demandes refusées), port 47831 si possible. La clé est neuve à chaque ouverture et n'est que dans le QR code ; tout est chiffré avec elle dans les deux sens.
- **Ce qui part vers le téléphone** : titres, boutiques, temps de jeu, genres, description courte, jaquettes, catégories, roues, cartes, sites de Multimédia. Ni compte, ni mot de passe, ni jeton, ni chemin du PC, ni note.
- **Cartes** : les boosters ouverts sur le téléphone sont ajoutés à la collection du PC, une seule fois chacun. Chaque appareil a sa propre réserve (un par heure, huit au plus, huit ouverts par jour).
- **Sans réseau commun** : un fichier `.omni` dans chaque sens.
- **Pas dans la 0.0.1** : connexion aux comptes des boutiques depuis le téléphone (prévue plus tard), modification des fiches.
- **Signature** : l'APK est signé avec une clé gardée hors du dépôt ; une mise à jour ne s'installe par-dessus que si elle est signée avec la même clé. Google prévoit d'exiger en 2027 la vérification des développeurs pour installer des applications hors de sa boutique.

### Contrôles faits

- Suite de tests complète ; nouveaux tests pour l'échange et la logique du téléphone.
- Échange réel entre le code du PC et le code Java de l'application (1 500 jeux, boosters aller et retour, mauvaise clé, PC absent).
- Écrans de l'application vus dans Chrome, en taille téléphone et tablette, avec un faux pont Android ; lecture du QR code par une caméra simulée.
- Bouton, QR code et fichiers essayés dans la vraie application (Electron, machine de test).

### Ce qui n'a pas pu être vérifié

- L'application sur un vrai téléphone ou une vraie tablette Android (installation, caméra, ouverture des autres applications, enregistrement de fichier).
- L'échange sur un vrai réseau de maison, et la demande du pare-feu de Windows.

## Omni Gaming 1.4.0 (détail complet)

Version publique. Elle réunit les versions d'essai 1.3.1 à 1.3.14 (détaillées ci-dessous), deux demandes et un dernier audit, limité à ce qui a changé depuis l'audit complet de la 1.3.12, à la mise à jour depuis la 1.3.0 et à la publication sur GitHub.

- **Plateformes masquées** (demandé) : « Afficher les masquées », en haut de la page « Multimédia », au bureau et en mode console. Elles s'affichent sous les autres, plus discrètes, avec « Réafficher » et « Tout réafficher ». « Masquer » dit maintenant où les retrouver. Leurs logos ne sont demandés aux sites que si on les affiche. En mode console, les boutons des « Réglages » d'une plateforme prennent toute la largeur : la manette passait de « Favori » à « Fermer » sans pouvoir les atteindre.
- **Coupure de YouTube** (retour : la vidéo s'arrête avec AdGuard ou uBlock Origin, sous Firefox comme sous Chrome, quand la manette est activée ; vue depuis la 1.3.5) : YouTube vérifie qu'aucun programme ne commande la page et n'envoie sinon que la première minute environ. Mesuré ici : reliés à Omni pour la manette, Chrome et Firefox le disent au site (`navigator.webdriver` à vrai) ; dans une fenêtre ordinaire, non. Omni ne le cache pas au site. Choix de l'auteur : « fenêtre ordinaire ». YouTube et ses variantes s'ouvrent donc sans pilotage, avec Firefox s'il est installé (l'antipub y reste). « Utiliser la manette », dans les « Réglages » du site, permet de réessayer.
- **« Se connecter »** (audit) : pour un site ajouté ouvert sans la manette, la page passait par Firefox et la connexion par le navigateur général, donc elle ne servait à rien. C'est maintenant le même navigateur.
- **Page sans la manette encore ouverte** (audit) : elle bloquait les autres plateformes. La suivante prend sa place ; sa propre vignette la remet devant, sous Linux aussi. Une fenêtre de connexion n'est jamais fermée par Omni.
- **AdGuard dans Firefox sans la manette** (audit) : ses réglages n'étaient jamais allumés et sa page d'accueil pouvait s'ouvrir sur le site. La première fois, Firefox s'ouvre un court instant relié à Omni, le temps de les poser, puis la page s'ouvre sans aucun lien.
- **Messages et vignettes** (audit) : un seul message après l'ouverture (le second effaçait le premier) ; la vignette et les Options montrent le navigateur qui ouvrira vraiment ; les conditions d'utilisation de Firefox sont annoncées dès qu'un site passe par lui.
- **Réglage oublié** (audit) : un favori ou un masquage fait pendant l'ouverture d'une page (quelques secondes) était perdu.
- **Cas rares** (audit) : page rechargée pendant qu'Omni garde la manette, qui recommençait à l'écouter ; deux fenêtres ouvertes si une autre plateforme était demandée pendant la bascule Cloudflare ; ligne du journal comptée à tort comme un avertissement ; bureau KDE qui choisit lui-même l'écran d'une fenêtre ordinaire (Omni le dit).
- **Textes** (audit) : Bazzite était dit « pas encore essayé » sur la page GitHub ; à la première ouverture de Firefox, il faut cliquer sur « Continuer », pas faire Ctrl + W. En anglais, « Il y a 3 mois » restait en français sur la fiche d'un jeu.

### Contrôles faits

- Envoi sur GitHub simulé : aucun fichier oublié ni ignoré, tests lancés dans une copie neuve, avec un compte ordinaire.
- Mise à jour : la vraie 1.3.0 publiée a créé une bibliothèque, des favoris, des notes, des suivis, une catégorie, une roue et des réglages ; ouverts par la nouvelle version, tout est identique, sans écran de bienvenue ; la 1.3.0 relit encore ces données.
- Electron 45.8.2 et les outils de fabrication sont les derniers publiés. Les avis de sécurité connus de npm concernent les outils de fabrication, et une fonction que la mise à jour automatique n'utilise pas.
- Aucun jeton, mot de passe, adresse ni nom personnel dans les fichiers publiés.

### Ce qui n'a pas pu être vérifié

- YouTube lui-même : injoignable depuis l'atelier. La cause est déduite de la mesure ci-dessus et de projets libres qui décrivent la même coupure.
- Windows pour les changements de cette version, et la vraie page d'accueil d'AdGuard (essayé avec le vrai Firefox, la vraie extension et une fausse page d'accueil).
- CachyOS depuis la 1.3.2, Bazzite depuis la 1.3.8, deux vrais écrans sous Linux.
- La nouvelle fabrication sur GitHub (outils figés, 1.3.12) n'y a encore jamais tourné : si elle échoue, rien n'est publié et l'ancienne version reste en place.

## Omni Gaming 1.3.14 (détail complet)

Version de test, non publiée sur GitHub. Elle traite le seul problème de la liste d'essais 1.3.13 : des publicités s'ouvraient dans la fenêtre ordinaire d'un site à vérification Cloudflare (essai 7).

- **Cause** : ces fenêtres ne sont pas pilotées (c'est ce qui évite la boucle de Cloudflare), donc Omni n'y fermait plus les fenêtres surgissantes comme avec la manette.
- **Choix** (demandé) : un site ajouté à la main et ouvert sans la manette (retenu pour Cloudflare, ou « Utiliser la manette » désactivé) s'ouvre avec Firefox, avec les réglages `dom.popup_maximum` à 0 et `dom.popup_allowed_events` vide : « window.open », lien vers un nouvel onglet et clic fabriqué sont refusés. L'antipub choisi y est aussi ajouté.
- **Retour en arrière** : Firefox recopie ces réglages dans son profil ; ils en sont retirés avant une connexion ou une page avec la manette.
- **Limites** : Chrome, Edge et les autres n'ont aucun réglage équivalent (vérifié : pas d'option `block-new-web-contents` dans Chrome 153 ; une extension chargée par le lien de pilotage ne reste pas dans le profil). Sans Firefox, la page s'ouvre comme avant, avec un message. Les plateformes connues gardent le navigateur choisi et leurs fenêtres (connexions « avec Google » et semblables).

### Ce qui n'a pas pu être vérifié

Windows, un vrai site à publicités et une vraie vérification Cloudflare. Blocage et retour des réglages essayés avec Firefox 162 sous Linux sur une page qui imite trois sortes de publicités.

## Omni Gaming 1.3.13 (détail complet)

Version de test, non publiée sur GitHub. Elle corrige les deux problèmes de la liste d'essais 1.3.12 (Windows) et ajoute la demande faite au même moment sur Cloudflare.

- **Petit freez de la roue et du booster** (essai 8) : la recherche de doublons de la roue d'origine comparait toutes les paires de noms et se relançait après chaque mise à jour, donc pendant la rotation et à l'ouverture d'un booster. Avec « Ma bibliothèque », elle dépassait un dixième de seconde. Elle attend maintenant que la roue soit au repos, ne se refait que si les choix ont changé et ne compare plus toutes les paires (résultat identique, vérifié sur 40 jeux de roues tirés au hasard). Les lignes de la liste hors de l'écran ne sont plus mises en page. Mesuré avec 500 jeux : plus de tâche longue au lancement ni au repesage.
- **Manette sans effet après « Select » maintenu, page sur un autre écran** (essai 4) : la page reste visible et le système peut lui laisser le clavier. Omni garde désormais la manette lui-même : sa page se croit au premier plan, la page du site ne l'écoute plus, et le cadre de sélection reste visible en mode console. En mode bureau, qui ne se parcourt pas à la manette, un bandeau propose « A » (revenir à la page) et « B » (la fermer). La manette est rendue au retour à la page, à sa fermeture, quand un jeu démarre, au premier clic dans la page, quand Omni perd la main, ou au bout de 3 minutes si le système ne la lui a jamais donnée. Le journal note désormais si la page est bien revenue devant (Windows).
- **Cloudflare** (demandé) : la vérification fait noter le site dans les réglages ; il s'ouvre ensuite directement dans une fenêtre ordinaire en plein écran, sans pilotage, et donc sans boucle. La première fois, la fenêtre ordinaire est aussi en plein écran : plus besoin de la fermer pour rouvrir. Une vérification qui revient à la page suivante fait changer de fenêtre tout de suite (sans attendre 6 secondes). Omni ne maquille toujours pas le navigateur piloté.

### Ce qui n'a pas pu être vérifié

Windows (premier plan, assistant PowerShell, manette PS5), deux vrais écrans, une vraie manette et une vraie vérification Cloudflare. Essais faits sous Linux avec la page d'essai de la manette et une manette simulée.

## Omni Gaming 1.3.12 (détail complet)

Version de test, non publiée sur GitHub. Elle corrige tous les points de l'audit complet du 25 décembre 2026 (« Oui corrige tout »), et ajoute une demande faite pendant ces corrections : l'écran des pages Multimédia.

- **Écran des pages « Multimédia »** (demandé) : au lancement, une petite fenêtre montre les écrans branchés, avec leur nom, leur résolution, « Principal » et « Omni est ici ». Le dernier choix est déjà sélectionné. Avec un seul écran, ou si la page est déjà ouverte, aucune question. La fenêtre de connexion s'ouvre près d'Omni. Windows et X11 : le navigateur s'ouvre aux coordonnées de l'écran, puis Omni vérifie et corrige. KDE : KWin déplace la fenêtre, reconnue à un titre provisoire. GNOME et les autres sous Wayland : le navigateur est ouvert en mode X11, où la place demandée est respectée. Firefox sous Linux : option `--kiosk-monitor`. Si le bureau refuse, la page s'ouvre quand même et Omni dit comment la déplacer.
- **Select maintenu, page sur un autre écran** : la page n'est plus réduite, elle continue de jouer. Sous Windows, « Revenir à la page » lui rend la main par le même assistant que pour Omni.

Audit, sécurité :
- **S1, fabrication sur GitHub** : les outils viennent d'une liste figée (`build/fabrication`), versions exactes vérifiées par leur empreinte ; leurs scripts d'installation ne sont pas exécutés ; la clé de publication n'existe que dans les étapes qui publient.
- **S2, interrupteurs d'Electron** : fermés dans les fichiers livrés (exécuter un autre fichier avec le programme, ajouter du code au démarrage, prendre la main dessus, charger un dossier à côté).
- **S3, journal** : les dernières lignes de Legendary, gogdl et Nile passent par le filtre des codes et des jetons.

Audit, défauts :
- **B1, sans Internet** : Social et Boutiques réessaient après 1,5 s, 5 s, 15 s, 30 s puis 60 s, et dès le retour de la connexion ; une seule ligne au journal par panne ; « Réessayer » garde le choix de la manette.
- **B2, Discord** : plus de fermeture 8 secondes après une erreur de certificat ou de proxy ; le bon message s'affiche.
- **B3, imports** : un titre fait seulement de symboles est ignoré, le reste est importé.
- **B4, antivirus et réseaux d'entreprise** : les certificats de l'ordinateur sont ajoutés à ceux de Node, et donnés aux outils des magasins seulement s'ils en refusent un. Rien n'est désactivé.
- **B5, bibliothèque abîmée** : le jeu illisible est retiré (copie de l'original gardée), avec un message ; un fichier de la mauvaise forme est remplacé par sa copie de secours.
- **B6, Proton** : un téléchargement interrompu ne laisse plus de dossier caché.
- **B7, erreurs du système** : disque plein, dossier protégé, fichier occupé ou introuvable dits simplement, sans chemin ni nom d'utilisateur ; un dossier de données supprimé pendant qu'Omni tourne est refait.
- **B8, anglais** : favoris, colonnes de la vue Détail, rapport de recherche des jeux, fréquence de l'écran.
- **B9, thème clair** : orange et vert plus foncés (4,5 au moins), compteurs de la barre plus nets, nom du bouton « Console » pour les lecteurs d'écran.
- **B10, cas rares** : antipub téléchargé avec une connexion lente, « Annuler » immédiat pour Proton, magasin silencieux abandonné après 45 secondes, sortie de jeu énorme lue par la fin, choix de roue nommé « constructor ».
- **P1** : le classeur de cartes ne laisse plus de minuteur.

Audit, nettoyage :
- **N1, N2** : fonctions, variables et styles inutilisés retirés ; 245 traductions sans texte français retirées. Deux styles du rapport (`.n2`, `.n3`) servaient en fait : gardés.
- **N3** : `journal.txt` garde les derniers jours au-delà d'1 Mo.
- **N4** : `docs/vos-donnees.md` décrit Multimédia et la collection de cartes.
- **N5** : le robot de l'audit est gardé (`scripts/visite.js`) ; il passe avant chaque version.

### Ce qui n'a pas pu être vérifié
- Le choix de l'écran sous Windows (Chrome, Edge, Firefox) et avec de vrais écrans : essayé avec deux écrans virtuels, vrais gestionnaires de fenêtres de GNOME (46) et de KDE (5.27), vrais Chrome et Firefox. Plasma 6 : d'après sa documentation. Firefox sous KDE : essayé en mode X11 seulement.
- La publication sur GitHub elle-même : la même suite d'étapes a été jouée ici, y compris la fabrication Windows.
- Un vrai antivirus qui inspecte le https : essayé avec un certificat ajouté à l'ordinateur.
- Le vrai matériel et les vraies plateformes.

## Omni Gaming 1.3.11 (détail complet)

Version de test, non publiée sur GitHub.

- **Réglages d'AdGuard** (demandé le 25 décembre, avec une capture de sa page d'accueil : une note, « ou alors si possible les faire activer par défaut ») : AdGuard arrive avec les pisteurs, les réseaux sociaux et les sites malicieux éteints. La première fois qu'une page s'ouvre dans un navigateur, Omni allume ces réglages, avec « publicités de recherche » (déjà allumé d'origine), vérifie, puis ouvre la plateforme. Un mot d'attente s'affiche pendant ce temps, 15 secondes au plus. Une seule fois par navigateur : un réglage éteint ensuite par la personne le reste. Après deux échecs, nouvel essai une semaine plus tard. Les statistiques et « Débloquer les fonctionnalités avancées » ne sont pas touchés.
- **Chrome, Edge et autres** : l'ordre part d'une page de l'extension que le navigateur garde cachée, avec les messages de ses propres cases. La version d'AdGuard pour ces navigateurs n'a pas « sites malicieux » : le navigateur a sa propre protection.
- **Firefox** : il refuse à un pilote l'accès aux pages des extensions, une protection voulue. Omni coche donc les cases sur la page d'accueil d'AdGuard elle-même, dans un onglet en arrière-plan refermé ensuite, et les relit sur une page neuve. AdGuard n'est plus ajouté pendant une fenêtre de connexion, où sa page d'accueil s'ouvrait par-dessus.
- **Petite note** : en bas de la page « Multimédia » et dans Options > Multimédia : réglages allumés, ou cases à cocher si la page d'accueil d'AdGuard s'affiche.
- **Bouton B** (trouvé pendant ces essais) : sous Chrome, Edge et autres, B sur la toute première page d'une plateforme revenait à la page d'attente d'Omni, un écran vide. Il ne fait plus rien à cet endroit. Firefox n'avait pas ce défaut.
- **Journal** : « réglages d'AdGuard activés », ou la raison de l'échec.

### Ce qui n'a pas pu être vérifié
- La vraie page d'accueil d'AdGuard (Firefox) : son site n'est pas joignable depuis l'atelier. Essayé avec la vraie extension et une fausse page portant les mêmes cases ; un pisteur et un bouton social étaient bien bloqués ensuite, et ne l'étaient pas sans ces réglages.
- Edge, Brave, Vivaldi et Opera : même méthode que Chrome, non essayés.
- Le vrai matériel et les vraies plateformes.

## Omni Gaming 1.3.10 (détail complet)

Version de test, non publiée sur GitHub.

- **Rangées qui avancent** (retour du 25 décembre, Windows et Linux : « on bute sur les bords ») : cause, la correction 1.3.9 qui ne propose plus les vignettes cachées ; la sélection s'arrêtait au bord, ou restait sur la flèche du site. Maintenant, au bout d'une rangée de vignettes, un appui de plus actionne la flèche du site (au besoin en passant d'abord la souris au bout de la rangée), attend la fin du glissement, puis choisit la première vignette apparue. Sans aucune flèche, Omni fait glisser la rangée masquée. Au vrai bout, la sélection reste sur la ligne. Les boutons « Précédent / Suivant » d'un formulaire ne sont jamais actionnés tout seuls (il faut au moins trois vignettes sur la ligne).
- **Journal** : « Sélection droite (page) » quand une rangée a tourné.

### Ce qui n'a pas pu être vérifié
- Les vraies plateformes (Netflix, Prime Video, Disney+…) : essayé sur trois fausses rangées (flèches fixes, flèches au survol, sans flèche).
- Le vrai matériel, et Firefox.

## Omni Gaming 1.3.9 (détail complet)

Version de test, non publiée sur GitHub.

- **Flèches et joystick** (fiche 1.3.8 : le saut d'image, aussi avec Steam quitté) : le défaut a été rejoué avec une page à rangées chargées au fil du défilement, bandeau collé en haut et carrousels à débordement caché. Avant : un appui rapide vers le bas sautait au pied de page (environ 540 px) et la droite faisait glisser des rangées cachées. Après : environ 230 px au plus, les rangées cachées ne bougent plus, et la sélection suit la rangée quand elle arrive. Reste : tout en bas, avant que d'autres rangées arrivent, un lien du pied de page peut encore être choisi.
- **Journal** : « Sélection bas (near) : a → b [page y, taille] », 150 lignes au plus par page ouverte : noms d'éléments et positions seulement, pour comprendre un saut qui resterait.
- **Pavé tactile PS5** (curseur qui saute) : l'envoi ne passe plus par une minuterie (ralentie quand Omni est caché), les déplacements s'additionnent au lieu d'être perdus, et Omni n'est plus ralenti en arrière-plan tant qu'une page est ouverte.
- **Fenêtres publicitaires** (demandé) : sur les sites ajoutés à la main seulement, une nouvelle fenêtre vers un autre site est fermée, sauf les pages de connexion et de paiement connues.
- **Fenêtre ordinaire à la manette** (Windows, demandé) : un assistant PowerShell (`omni-souris.ps1`) déplace la vraie souris et tape quelques touches, seulement quand la fenêtre devant est celle du navigateur ouvert par Omni. Il ne lit rien à l'écran et s'arrête avec la fenêtre. La vérification reste validée par la personne. Le journal note « souris prête » puis « souris active ». Linux : pas de souris (Wayland ne le permet pas simplement).

### Ce qui n'a pas pu être vérifié
- La souris sous Windows : PowerShell n'est pas disponible ici, le script n'a jamais été exécuté.
- Le pavé tactile et la manette sur du vrai matériel, les vraies plateformes (Netflix), la vraie vérification Cloudflare.

## Omni Gaming 1.3.8 (détail complet)

Version de test, non publiée sur GitHub.

- **Écran « Ranger »** (retour d'essai Windows ; choix « Écran Ranger ») : ▲ et ▼ pour l'ordre, « Sur l'accueil » pour chaque plateforme ; « Tout voir » reste. Au bureau, les tuiles se glissent et se déposent. Une fois rangé, l'ordre remplace « favoris d'abord » (un nouveau favori passe quand même en tête) et l'accueil ne met plus la dernière ouverte devant.
- **Flèches et joystick** (retour d'essai) : le défaut a été rejoué avec une page à bandeau fixe et des rangées qui se reconstruisent. Des appuis rapides tombaient pendant le défilement : la sélection repartait dans le bandeau (la loupe). Omni termine maintenant le défilement avant de chercher, ignore le bandeau tant qu'il reste du contenu, reste dans la même zone qui défile, et retrouve sa place quand le site reconstruit une rangée.
- **Cloudflare en boucle** (demandé) : une page pilotée dit qu'elle est « commandée par un programme », ce qui est la cause probable (non prouvée, la vraie vérification n'a pas pu être jointe d'ici). Omni ne maquille pas le navigateur. Quand la vérification reste affichée 6 secondes, il lâche le navigateur et rouvre la page dans une fenêtre ordinaire, comme pour la connexion.
- **Windows : Omni derrière** (retour d'essai) : Windows refuse qu'un programme passe devant tout seul. Un assistant PowerShell (`omni-devant.ps1`, dans le dossier de l'application) simule un appui sur Alt puis met la fenêtre d'Omni devant ; il note « oui » ou « non » au journal.
- **Pavé tactile PS5** (retour d'essai Windows) : le doigt passe la page en mode souris et déplace le curseur ; l'appui clique ; la croix revient aux boutons. Sous Linux, le système le fait déjà.
- **YouTube vers 45 secondes** : cause non trouvée. Le journal note maintenant une vidéo qui n'avance plus (position et état, sans titre ni adresse).

### Ce qui n'a pas pu être vérifié

- Rien n'a été essayé sur un vrai PC Windows ou Linux.
- Le script Windows : syntaxe et déclaration vérifiées avec PowerShell 7 sous Linux ; la mise au premier plan elle-même ne peut pas être essayée d'ici.
- Flèches, pavé tactile et vérification : vrais Chrome et Firefox, fausses pages et manette simulée. Pas sur Netflix ni sur la vraie vérification Cloudflare.

## Omni Gaming 1.3.7 (détail complet)

Version de test, non publiée sur GitHub.

- **Antipub dans les pages Multimédia** (demandé, puis « ajouter automatiquement ») : AdGuard par défaut, uBlock Origin ou « Aucun » au choix (bas de la page « Multimédia », ou Options > Multimédia). Omni télécharge l'extension officielle, sans témoin ni identifiant : depuis la page des versions de ses auteurs sur GitHub (Chrome, Edge, Brave… ; l'empreinte donnée par GitHub est vérifiée), ou depuis le site des modules de Mozilla (Firefox vérifie la signature). Nouvelle version cherchée une fois par semaine. Sous Chrome et les autres, elle est chargée par le tube privé d'Omni à chaque ouverture, rien n'est écrit dans le navigateur habituel ; la page « merci » d'AdGuard est refermée aussitôt. Sous Firefox, elle est posée dans le profil qu'Omni crée. AdGuard contacte ensuite ses propres serveurs pour ses listes de filtres. AdGuard et uBlock Origin sont des projets libres indépendants (GPL-3.0), non modifiés et non inclus dans Omni.
- **Manette PS5 dans les pages** (retour d'essai Windows) : deux causes trouvées. Le micro-casque INZONE H9 II se déclarait comme une manette et n'était ignoré que dans Omni : la page l'ignore aussi. En sans-fil sous Windows, une fois qu'Omni a lu le pavé tactile, le navigateur ne peut plus lire la manette : Omni lui transmet les boutons et les sticks.
- **Select maintenu** (demandé) : la fenêtre est réduite, Omni repasse devant, la lecture continue. La tuile de la plateforme ou « Revenir à la page » (mini lecteur) y ramènent, sans recharger. Select + Start ferme toujours la page.
- **Échap maintenu au clavier** (retour d'essai Bazzite) : 1,5 seconde ferme la page. Un appui court reste au site.
- **Les trois Linux pareils** (demandé) : essayé sur les gestionnaires de fenêtres de GNOME et de KDE, « Revenir à la page » ne faisait rien, car sous Wayland une fenêtre réduite ne peut pas se rouvrir toute seule. Sous Linux, la page n'est donc plus réduite : « Select » maintenu cache puis remontre la fenêtre d'Omni, qui passe devant (sous KDE, Omni le demande aussi à KWin), et « Revenir à la page » réduit Omni. Windows ne change pas. En mode bureau, le système peut replacer la fenêtre d'Omni à un autre endroit.
- **Firefox piloté** (trouvé pendant ces essais, présent depuis la 1.3.5) : dès qu'un programme le pilote, Firefox applique ses réglages d'essais automatiques. Il se croyait toujours au premier plan (la page réagissait à la manette même avec Omni devant), et le blocage des fenêtres surgissantes, la protection contre les sites malveillants et la mise à jour des modules étaient coupés dans le profil d'Omni. Omni refuse maintenant ces réglages. Conséquence : Firefox peut afficher une fois ses conditions d'utilisation, à accepter à la souris.
- **Flèches** : la page ne défile que si le bouton choisi sort de la bande du milieu, pour éviter les sauts.
- **Limites** : sous Chrome et Edge, antipub et Échap seulement dans les pages où « Manette » est activée (pas dans la fenêtre de connexion). Certains services interdisent les bloqueurs dans leurs conditions.

### Ce qui n'a pas pu être vérifié

- Rien n'a été essayé sur un vrai PC Windows ou Linux.
- Linux : essayé avec une vraie fenêtre Electron, Chrome et Firefox, sur les gestionnaires de fenêtres de GNOME 46 et de KDE Plasma 5.27 (sans écran) et en X11. Bazzite et CachyOS utilisent Plasma 6 : non essayé.
- Essayé avec un vrai Chrome et un vrai Firefox 162 sur de fausses pages, avec une manette simulée : antipubs, Select maintenu, retour à la page, Échap tenu avec une fausse frappe clavier du système. Pas sur les vraies plateformes.
- AdGuard sous Firefox : le site de Mozilla est injoignable d'ici, son fichier n'a pas pu être téléchargé ni essayé. uBlock Origin sous Firefox a été essayé avec le fichier signé publié par ses auteurs.
- La manette PS5 sans fil : la transmission est essayée avec une manette simulée, pas la lecture de la vraie sous Windows.
- Windows : sous Firefox, la réduction de la page a mis environ 5 secondes sur l'écran virtuel d'ici ; non mesuré sur un vrai PC.

## Omni Gaming 1.3.6 (détail complet)

Version de test, non publiée sur GitHub.

- **Mini lecteur global** (demandé) : un petit bandeau en bas à droite, caché tant que rien ne joue, qui apparaît quand une plateforme ouverte par Omni joue quelque chose, en bureau comme en console. Titre, artiste, lecture ou pause, suivant et précédent (seulement si le site les déclare au système), « Fermer la page ». Il reste en pause, et disparaît quand la page se ferme, revient sur la connexion, ou n'a plus rien à jouer pendant quelques secondes.
- **Choix retenus** (questions posées) : visible dans Omni seulement, pas par-dessus les jeux ; uniquement les plateformes de la page Multimédia, pas les fichiers de l'ordinateur ; le but est de commander la lecture quand on revient sur Omni (Alt+Tab).
- **Comment** : Omni place une petite sonde dans les pages qu'il pilote déjà pour la manette. Elle dit ce qui joue et obéit à lecture, pause, suivant, précédent. Elle ne lit ni le texte de la page, ni les champs, ni les témoins ; la page n'a aucun moyen de parler à Omni, c'est Omni qui l'interroge toutes les 1,5 seconde. Les adresses électroniques sont effacées des titres. Rien n'est enregistré ni écrit dans le journal.
- **Ouverture changée** : la fenêtre s'ouvre sur une page d'attente sombre, puis Omni charge la plateforme, pour que la sonde soit en place avant le site.
- **Mode console** : « bas » mène au mini lecteur quand il n'y a plus rien en dessous, « haut » revient où l'on était ; la barre d'aide se décale.
- **Limites** : pas de mini lecteur pour les plateformes dont « Manette » est désactivée, ni dans la fenêtre de connexion (après la connexion, fermer la fenêtre et rouvrir la plateforme). « Select + Start » ferme toujours la page.

- **Manette dans les pages** (retour d'essai Windows de la 1.3.5) : « bas » pouvait faire remonter la page, quand le bouton choisi était sorti de l'écran après un défilement, ou quand un grand bloc commençant plus haut était visé. Omni repart maintenant de ce qu'on voit. Le joystick droit fait défiler la page lui-même, à chaque image, au lieu d'envoyer des coups de molette 20 fois par seconde (saccadé). Les deux défauts ont été rejoués avec une manette simulée, avant et après.
- **Essai de la manette** : le nom, la disposition reconnue ou non, et le nombre de boutons et d'axes de la manette vue sont affichés, pour comprendre le souci de la manette PS5 sans fil.
- **Encore ouverts** : manette PS5 sans fil non vue dans les pages (non reproductible sans la manette) ; vidéos YouTube qui s'arrêtent vers 45 secondes. Constat fait ici : une page pilotée par Omni voit un navigateur « commandé à distance » ; il n'est pas prouvé que ce soit la cause.

### Ce qui n'a pas pu être vérifié

- Rien n'a été essayé sur un vrai PC Windows ou Linux.
- Le mini lecteur a été essayé avec un vrai Chrome et un vrai Firefox 162 sur de fausses pages de musique, pas sur Spotify, Netflix ou les autres vraies plateformes, qu'on ne peut pas joindre d'ici. Leur façon de déclarer titres et boutons n'a donc pas été vue.
- La manette est simulée.

## Omni Gaming 1.3.5 (détail complet)

Version de test, non publiée sur GitHub. Elle réunit les trois étapes de la feuille de route Multimédia (1.3.5, 1.3.6 et 1.3.7).

- **Page « Multimédia »** (bureau, entre « Bibliothèque » et « Collections ») et rangée sous la liste des jeux en mode console, avec les mêmes vignettes que les jeux (celle qui est choisie grandit, son nom est écrit en tête de rangée). Netflix, Prime Video, HBO Max, Disney+, Spotify et jusqu'à 24 sites ajoutés (https, ou http pour un serveur de la maison). Favoris, reprise de la dernière plateforme, réglage du navigateur général et par plateforme.
- **Logos** : Omni prend l'icône que le site publie (manifeste d'application, icône « apple-touch », sinon l'icône de raccourci), sans témoin ni identifiant, la garde 30 jours dans le dossier de l'application et n'en embarque aucune. Sans icône : le nom sur une couleur.
- **Ouverture** : fenêtre d'application (Chrome, Edge, Brave, Vivaldi, Chromium) ou plein écran (Firefox), avec un profil de navigateur réservé à Omni.
- **Manette** : Omni pilote la page par le protocole de commande du navigateur (tube privé pour la famille Chromium, sinon port local le temps de la fenêtre ; WebDriver BiDi par port local pour Firefox). Le script de pilotage tourne à part de la page ; il ne lit que la manette et la place des boutons. Un champ de compte à saisir ferme ce lien et rouvre une fenêtre ordinaire.
- **Firefox** : le profil créé par Omni autorise la lecture du contenu protégé (module officiel de Firefox), coupe les écrans de bienvenue et l'envoi de statistiques.
- **Confort** : mini lecteur (MPRIS sous Linux, touches multimédia sous Windows), menu de la console pendant un jeu, minuteur de sommeil.
- **Flatpak : dossier de données** (retour d'essai sur Bazzite : reconnexion demandée). Le Flatpak basculait sur le dossier de l'AppImage dès que celui-ci existait, même vide de connexions. Il choisit maintenant une fois (celui de la connexion la plus récente si les deux existent), retient ce choix et ne change plus.
- **Contrôle avant envoi** (demandé) : corrigés avant livraison : relancer « Tester la manette » alors que l'essai était ouvert donnait une page vide ; « Remettre Omni à zéro » et la désinstallation complète laissaient les connexions des plateformes ; en mode console sans aucun jeu, la manette ne remontait pas depuis la rangée « Multimédia » ; avec le Flatpak, la recherche des navigateurs demandait chaque emplacement un par un (plusieurs secondes) ; une case sans effet pour les sites ajoutés ; dossier repris de l'AppImage puis supprimé ; quelques mots restés en français en anglais (dont « Reprendre » dans les téléchargements) ; Windows : Firefox installé pour un seul compte, et fermeture de sa fenêtre ordinaire.
- **Second contrôle, pour CachyOS et GLF-OS** (demandé) : Firefox y est installé d'origine. Le mini lecteur parle au système avec « busctl », et « gdbus » en secours (absent d'un NixOS sans GNOME ; accents illisibles quand la langue du système n'est pas en UTF-8). La page Multimédia prévient que Firefox peut afficher ses conditions d'utilisation à la première connexion : Omni ne les accepte pas à la place de la personne.
- **Tests modifiés** : empreinte du mode console (changements demandés), huit entrées du menu de la console devenues neuf avec « Multimédia ».

### Ce qui n'a pas pu être vérifié

- Rien n'a été essayé sur un vrai PC Windows ou Linux : l'interface l'a été dans Electron sur un écran virtuel.
- Manette : essayée avec une manette simulée dans un vrai Chrome et de vrais Firefox 136 et 162, pas avec une vraie manette.
- CachyOS et GLF-OS : contrôle fait à partir de leurs fichiers publics, sans les systèmes eux-mêmes. L'AppImage sous NixOS n'a pas pu être essayée.
- Les vraies plateformes (connexion, lecture, logos) n'ont pas pu être jointes.
- Windows (Firefox compris, mini lecteur, installation d'un navigateur), navigateurs en Flatpak et Omni en Flatpak lançant un navigateur : écrits mais non essayés.
- La correction du dossier Flatpak est vérifiée en rejouant les deux dossiers du retour d'essai, pas sur une vraie Bazzite.

## Omni Gaming 1.3.4 (détail complet)

Version de test, non publiée sur GitHub.

- **Boosters de la collection** (« Pour toi » > « Collection de cartes ») : un booster de plus par heure, cumulés jusqu'à 8 en réserve ; 8 ouvertures au plus par jour (heure de l'ordinateur, remise à zéro à minuit) ; un booster disponible dès la première visite. La réserve continue de se remplir quand la limite du jour est atteinte. Le tirage (10 jeux différents si la bibliothèque en a assez, au moins une carte Holo, la plus rare en dernier) est fait par le programme au moment de la déchirure ; fermer un paquet encore fermé ne coûte rien. La réserve est gardée dans `collection-cartes.json` ; l'import d'une sauvegarde ne la remplace pas. Horloge reculée : jamais plus d'une heure d'attente.
- **Booster de la Roue des choix** : même animation, mais plus rien ne rejoint la collection ; cartes Commune ou Peu commune, gagnante « Rare ». Les cartes déjà obtenues par la Roue en 1.3.3 restent dans la collection.
- **Bazzite** (journal de l'auteur) : « /sysroot », monté en lecture seule, était proposé comme disque d'installation et la création de « Omni Games » échouait. « /sysroot » est maintenant ignoré, le lien « /home » → « /var/home » est suivi et le disque du système s'appelle « Système ».
- **Taille des jeux Epic** : les demandes passent une par une et une installation passe devant (erreur « installed data lock » vue dans le même journal).
- **Tests modifiés** : la règle « carte gagnante au moins Holo » de la Roue est remplacée par « Rare » ; le rangement des cartes est vérifié avec les boosters de la collection.

### Ce qui n'a pas pu être vérifié

- Rien n'a été essayé sur un vrai PC Windows ou Linux : boosters et collection l'ont été dans Electron sur un écran virtuel.
- Bazzite : la réparation est vérifiée avec une liste de disques imitée d'après le journal, pas sur une vraie Bazzite.
- Manette : essayée avec les mêmes commandes que la manette, pas avec une vraie manette.

## Omni Gaming 1.3.3 (détail complet)

Version de test, non publiée sur GitHub.

- **Raretés du Booster** (dessins propres à Omni, aucune carte existante reprise) : Commune 59,9 %, Peu commune 25 %, Rare 10 %, Holo 3,5 %, Full art 1 %, Chromatique 0,5 %, Omni (full art chromatique, satellite autour du logo) 0,1 %. La carte gagnante est tirée au moins en Holo. Le jeu tiré ne dépend pas de la rareté.
- **Collection** : les cartes des jeux de la bibliothèque sont gardées dans `Documents/Omni/Mes Données/collection-cartes.json` (une entrée par nom de jeu ; un jeu retiré de la bibliothèque garde ses cartes). Classeur de 9 pochettes par page ; une ou deux pages selon la place. La pochette montre la carte la plus rare et le nombre d'exemplaires ; en grand, seules les raretés déjà tirées sont proposées. Une pochette vide ne reçoit ni nom ni image. Export et import : les nombres les plus grands sont gardés, sans addition (importer deux fois ne double rien).
- **Roue « Ma bibliothèque »** : créée dans la Roue des choix à partir de la bibliothèque (sans doublon ni logiciels), actualisée à chaque ouverture. Un jeu retiré à la main reste retiré (« Tout remettre ») ; une roue supprimée n'est pas recréée (entrée du menu des roues pour la remettre). Les retraits du mode Élimination ne sont pas définitifs.
- **Bazzite** : reconnu par `/etc/os-release`. Steam et Lutris, livrés en paquets du système, ne sont pas installés une deuxième fois ; Heroic et Faugus Launcher viennent de Flathub.
- **Guides** : étapes Easy Flatpak pour ouvrir le fichier `.flatpak` sur CachyOS (confirmées par l'auteur). Omni 1.3.2 confirmé sur CachyOS avec KDE Plasma et GNOME.
- **Test modifié** : la liste des parties d'une sauvegarde contient maintenant « Collection de cartes ».
- Reportés : multimédia, mode Game de Bazzite.

### Ce qui n'a pas pu être vérifié

- Rien n'a été essayé sur un vrai PC Windows ou Linux : booster, classeur et roue l'ont été dans Electron sur un écran virtuel.
- Manette : essayée avec les flèches du clavier (même chemin dans le programme), pas avec une vraie manette.
- Bazzite (KDE Plasma et GNOME) : jamais essayé ; les indications viennent des fichiers publics de Bazzite.

## Omni Gaming 1.3.2 (détail complet)

Version de test, non publiée sur GitHub.

- **Plein écran** : Omni refusait la permission « plein écran » aux pages intégrées, avec toutes les autres : la demande restait sans réponse. Elle est maintenant accordée aux pages https (comme dans un navigateur, elle ne donne accès à rien). Electron met alors la fenêtre en plein écran mais laisse le cadre de la page à sa taille : Omni l'agrandit à toute la fenêtre et le remet à sa place à la sortie (Échap, B à la manette, changement de page, menu d'Omni). Vaut pour Discord, Element, le Chat Steam et les boutiques. Le curseur à la manette reste visible par-dessus.
- **Menu « Réglages » en mode console** : le menu du mode bureau (1.2.14) sert aussi à la console. La croix le parcourt ligne par ligne, A valide, B le ferme.
- **CachyOS** : « Installer » (Options > Launchers, écran de bienvenue) utilise `pkexec pacman -S --needed --noconfirm` avec un paquet par launcher (`steam`, `heroic-games-launcher`, `lutris`, `faugus-launcher`, les noms de la liste officielle `cachyos-gaming-applications`). Aucune mise à jour du système n'est lancée. Sans `pacman` ou `pkexec`, et sur les autres systèmes, rien ne change (Flatpak ou page officielle). Même méthode que l'outil « Premier Démarrage » Linux de l'auteur.
- **Test modifié** : « 1.2.14 menu Réglages » disait « bureau seulement » ; il vérifie maintenant bureau et console. Verrou du mode console mis à jour (console.js).

### Ce qui n'a pas pu être vérifié

- Plein écran : essayé dans Electron avec une page d'essai sur un écran virtuel, jamais dans un vrai Discord, Element ou Steam, ni sous Windows, Wayland ou avec une manette réelle.
- Menu à la manette : essayé avec les flèches du clavier (même chemin dans le programme), pas avec une manette.
- CachyOS : aucune installation réelle ; la fenêtre de mot de passe du système n'a pas pu être essayée.

## Omni Gaming 1.3.1 (détail complet)

Version de test, non publiée sur GitHub.

- **Liens des discussions** : un lien cliqué dans Discord se chargeait à la place de la page de Discord, dans la vue intégrée (même chose pour Element et le Chat Steam). Il part maintenant dans le navigateur par défaut. Seules les adresses http et https sans identifiant sont transmises ; une ouverture par seconde au plus ; l'adresse n'est jamais écrite dans le journal. Chat Steam : les pages de steamcommunity.com restent dans la vue, sauf la page d'avertissement de Steam avant un autre site. Boutiques : rien ne change. AppImage : le navigateur est lancé hors de la « bulle » (`systemd-run`), pour ne pas se fermer avec Omni.
- **CachyOS** : reconnu par `/etc/os-release` ; la page Launchers indique le bouton « Install Gaming packages » de CachyOS Hello (listes officielles `cachyos-gaming-meta` et `cachyos-gaming-applications` : Steam, Heroic, Lutris, Faugus Launcher, umu, Proton-CachyOS). Guide Linux complété : Flatpak absent d'origine, extension AppIndicator sous GNOME.
- **GLF-OS avec GNOME** : fonctionnement confirmé par l'auteur.
- Reportés à plus tard : les collections de cartes (« Pour toi > Collection de cartes ») et le multimédia. L'Electron ordinaire n'a pas le module de lecture protégée (Widevine) que Netflix et Spotify demandent : ils ne peuvent pas être lus à l'intérieur d'Omni tel qu'il est.

### Ce qui n'a pas pu être vérifié

- Rien n'a été essayé sur un vrai PC Windows ou Linux : liens cliqués dans un vrai compte Discord, ouverture du navigateur depuis l'AppImage et le Flatpak.
- CachyOS (KDE Plasma et GNOME) : jamais essayé ; les indications viennent des fichiers officiels et du forum de CachyOS.

## Omni Gaming 1.3.0 (détail complet)

**Version publique.** Elle réunit les changements des versions de test 1.2.1 à 1.2.17, détaillés plus bas. Windows et Linux partagent le même numéro.

- Aide (Options > Aide) mise à jour : Linux (installation, Proton, sauvegardes, Flatpak ou AppImage), launchers, Steam sans sa fenêtre, mises à jour du système, place du pop-up des messages. Traduction anglaise ajoutée.
- README, LISEZ-MOI (mode d'emploi réécrit), guide Linux et « Ce qu'Omni Gaming fait avec vos données » mis à jour.
- Fabrication sur GitHub : le Flatpak est construit sur Ubuntu 24.04, avec la levée de la limite des espaces de noms sur la machine de fabrication (jetée après). C'est la première fois que GitHub construit le Flatpak : si ce travail échoue, le .exe et l'AppImage sont publiés quand même, et « Run workflow » ajoute ensuite le Flatpak.

### Ce qui n'a pas pu être vérifié

- La version Windows 1.3.0 sur un vrai PC (les essais Windows de la 1.2.17 n'ont pas été faits).
- Bazzite, CachyOS, GNOME, la manette, les messages reçus pendant un jeu, les alertes de mise à jour du système.
- La mise à jour automatique depuis la 1.2.0.

## Omni Gaming 1.2.17 (détail complet)

Version de test, non publiée sur GitHub. Suite à une vérification de la partie Linux (lecture du code et essais automatiques) et aux essais de la 1.2.16.

- **Sauvegardes sous Linux** : la base Ludusavi était filtrée sur « linux », ce qui jetait les chemins Windows de la plupart des jeux, et rien ne regardait dans les dossiers Proton. La base garde maintenant aussi les chemins Windows (index refait tout seul), et `core/saves/prefixes.js` retrouve le `drive_c` de chaque jeu : dossier d'Omni, `compatdata` de Steam (toutes les bibliothèques), `winePrefix` de Heroic, préfixes de Lutris et Faugus. Le premier dossier (dans l'ordre : celui qui lance le jeu) qui contient des sauvegardes est pris, sans en mélanger deux. Les copies gardent les mêmes repères que sous Windows : elles passent d'un système à l'autre. Restauration : dans ce dossier, sans créer de doublon de majuscules ; jeu jamais lancé sur ce PC : rien n'est écrit, message demandant de le lancer une fois. Essayé par des tests sur de faux dossiers, pas avec un vrai jeu.
- **Page Système (Linux)** : `/etc/os-release`, `/sys/class/dmi`, `/sys/class/drm`, `/sys/block`, `/proc/cpuinfo` ; nom de la carte graphique par le pilote NVIDIA, l'affichage d'Omni, `nvidia-smi`, `lspci` ou `pci.ids`. Flatpak : ce sont ceux de l'ordinateur qui sont lus. Aucun numéro de série, nom de machine ni d'utilisateur.
- **Message sans texte** (essais 3 et 4 de la 1.2.16) : quand seul le compteur du titre de Discord change, la page n'envoie pas de notification : un conseil explique où les activer. Cause probable, pas confirmée.
- **Désinstallation Flatpak** (essai 17, « long ») : un bac à sable encore là 15 secondes après la fermeture est arrêté (`flatpak kill`) ; la confirmation prévient que cela peut prendre une minute.
- **Petites choses** : jeux d'itch.io installé en Flatpak (`~/.var/app/io.itch.itch`), filtre de « Ajouter un jeu » sans `.lnk` ni `.cmd` sous Linux, guide Linux remis à jour (jeux `.exe` et temps de jeu pris en charge, mise à jour du Flatpak).

## Omni Gaming 1.2.16 (détail complet)

Version de test, non publiée sur GitHub. Suite aux essais de la 1.2.15 sur GLF-OS (fiche et journal) ; les autres essais demandés sont « OK ».

- **Pop-up des messages** (Windows et Linux, déjà en cause dans la 1.2.0) : une page Discord chargée en arrière-plan, ou quittée, se disait encore « visible et au premier plan » (mesuré). Discord croyait donc la conversation regardée : message marqué lu, aucune alerte, aucun compteur dans le titre. Omni indique maintenant à la page si elle est à l'écran et au premier plan (`window.__omniEcran`), y compris quand sa fenêtre passe derrière ou est réduite. Même chose pour Element et le Chat Steam. Une demande « les alertes sont-elles autorisées ? » reçoit « oui » (Discord, Chat Steam), comme le faisait déjà `Notification.permission`. `journal.txt` : lignes « Messages : … » (30 au plus par ouverture), sans expéditeur ni texte. Vérifié avec une fausse page Discord (arrière-plan, affichée puis quittée), pas avec un vrai compte.
- **Place du pop-up** (demandé) : même endroit que le panneau des téléchargements, au bureau (en bas à droite, au-dessus de lui) comme en mode console (en haut à droite, sous lui).
- **KDE, retour devant** : Wayland interdit à une fenêtre de passer devant toute seule (icône qui clignote). Après une partie, si la fenêtre n'est pas devant, Omni demande à KWin de la mettre devant (script temporaire `kwin-devant.js`, `busctl` ou `dbus-send`, seulement la fenêtre d'Omni). Pas essayé sur un vrai KDE ; GNOME inchangé (il prévient avec son propre avis).
- **Inchangé** : « Rester ouvert » reste forcé avec « Pop-up des messages » (choix confirmé).

## Omni Gaming 1.2.15 (détail complet)

Version de test, non publiée sur GitHub. Corrections tirées du journal de la 1.2.14 sur GLF-OS (tous les essais demandés de la fiche 1.2.14 sont « OK » ou expliqués).

- **Fin de partie** : la détection marchait, mais lentement (deux relevés à 10 secondes d'écart) ; « Fermer le jeu » était cliqué avant. Linux contrôle maintenant toutes les 6 secondes (lecture de `/proc`, environ 25 ms), et revenir sur la fenêtre d'Omni déclenche un relevé immédiat, confirmé 4 secondes plus tard (Windows et Linux).
- **Succès Steam bloqués** (présent aussi avant, sous Windows) : la progression comptait autrement que la page de quelques jeux, qui étaient « changés » à chaque fois, puis cinq jeux sans succès répondaient par une page web et arrêtaient tout (« Steam ne répond pas »). Les jeux restants n'étaient jamais lus. Maintenant : une réponse de ce genre met le jeu de côté 7 jours (sauf s'il est relancé) sans compter comme un échec ; seuls les erreurs de réseau, « trop de demandes » et pannes de Steam arrêtent la relecture ; un jeu que Steam annonce sans aucun succès est noté sans lire sa page ; un écart déjà vu n'est plus redemandé.
- **Journal** : « unable to use parent for game drive » (message courant de Proton pour un jeu rangé dans `/home`) passe en information ; quand le dossier Steam existe mais sans `appinfo.vdf`, les autres dossiers Steam sont essayés, sinon une simple information ; le nombre de membres de la Steam Famille vient aussi des propriétaires des jeux partagés (avant : « 0 autre membre »).
- **Inchangé** : « Rester ouvert » reste forcé quand le pop-up des messages est actif.

## Omni Gaming 1.2.14 (détail complet)

Version de test, non publiée sur GitHub. Corrections après les essais de la 1.2.13 sur GLF-OS (fiche d'essais et journal reçus).

- **« D3D Error » sur 20XX** : la 1.2.13 n'ajoutait que le `d3dcompiler_47`, or 20XX demande le `d3dcompiler_43` de Microsoft. Omni ajoute maintenant les deux (`winetricks`, fichiers téléchargés chez Microsoft, environ 100 Mo pour le 43, gardés pour les autres jeux). Seul ce qui manque est ajouté ; ces DLL sont préférées à l'imitation (`WINEDLLOVERRIDES`). Le lancement qui fait la préparation note aussi dans le journal les fichiers Direct3D réellement chargés.
- **Social et Discord** : « Réglages » est un menu déroulant comme les filtres de la bibliothèque. La page web est une fenêtre native au-dessus d'Omni : pendant que le menu est ouvert, son image la remplace et la page est garée hors de l'écran (elle reste active). Fermeture au clic à côté, avec Échap ou avec le même bouton. Mode console inchangé.
- **Flatpak ou AppImage** : affiché à côté de la version (« Mises à jour et PC », bloc « Ton PC », journal et diagnostic).
- **Second jeu Steam** pendant qu'un autre tourne : aucun changement (comportement souhaité).

## Omni Gaming 1.2.13 (détail complet)

Version de test, non publiée sur GitHub. Corrections après les essais de la 1.2.12 sur GLF-OS (fiche d'essais et journal reçus).

- **« D3D Error » (20XX, Youtubers Life)** : le `d3dcompiler_47` de Proton est une imitation. Avant le lancement d'un jeu Epic, GOG ou Amazon par umu, Omni vérifie les deux fichiers du préfixe et lance `winetricks d3dcompiler_47` (fichier téléchargé chez Microsoft) s'il le faut. Trois échecs avec le même Proton : on n'insiste plus. Aucune liste de jeux.
- **Deux lancements** : un second clic est ignoré pendant le lancement, puis 15 secondes (Linux).
- **Jeu trouvé sur le disque** : au lieu de « pas installé par Omni », Omni le reprend (Nile `import`, Legendary `import`, fichier `goggame-*.info` pour GOG). Copie incomplète : le jeu repasse « à installer ». Les désinstallations sont maintenant notées dans le journal.
- **GOG (Berserk Boy)** : gogdl gardait la liste de fichiers d'une ancienne installation et répondait « rien à faire » sans rien télécharger. La liste est oubliée quand le jeu n'est plus sur le disque ; les échecs sont notés dans le journal.
- **Jeux offerts Epic** : les cadeaux d'un jour sont publiés avec un prix d'origine de 0 € et étaient écartés. Vérifications à 17 h 02, puis toutes les 10 minutes jusqu'à 18 h.
- **Messages** : le compteur du titre de la page sert de secours quand la page n'envoie pas de notification. Les pages « Rester ouvert » déjà ouvertes une fois sont chargées au démarrage. Interrupteurs sous « Réglages » (mode bureau).
- **Mises à jour du système** : lecture seule, 90 secondes après le démarrage puis toutes les 3 heures, jamais pendant un jeu (NixOS, systèmes rpm-ostree, Arch, Debian, Windows). Fenêtre avec redémarrage en mode console ; « Plus tard » est choisi d'avance.
- **Économie d'énergie** : « Automatique » s'active dès que le PC est sur batterie (avant : à 20 % ou moins). Sous Linux, l'état est lu dans `/sys`.
- **Effacer le journal** : la cause de l'échec signalé n'a pas été trouvée. Le résultat est vérifié, l'erreur éventuelle notée, et le message rappelle de rouvrir le fichier.

## Omni Gaming 1.2.12 (détail complet)

Version de test, non publiée sur GitHub. Corrections après les essais du Flatpak 1.2.11 sur GLF-OS (journal reçu).

- **Jeux Epic, GOG, Amazon sous Linux** : umu-launcher 1.3.0 échouait en installant le Steam Linux Runtime (« Digest mismatched »), car le dépôt de Valve publiait un contrôle qui ne correspondait plus au fichier sous « latest-public-beta ». Passage à umu-launcher 1.4.4, qui télécharge depuis le dossier d'une version précise. Une version plus ancienne est remplacée au démarrage ou juste avant de lancer un jeu. Un « umu-run » installé sur le système reste prioritaire et n'est pas touché.
- **Amazon** : Omni donnait à Nile le numéro d'achat au lieu du numéro du jeu. Nile répondait « introuvable » avec un code de réussite. Le numéro est traduit, et Omni vérifie que des fichiers sont arrivés.
- **Steam sous Linux** : un jeu installé pendant que Steam était ouvert n'était pas vu par Steam (il proposait de le télécharger). Au premier « Jouer », Omni ferme Steam (`steam -shutdown`) puis le relance, sauf si un jeu Steam tourne.
- **Messages** : un moteur de jeu impossible à télécharger est signalé à l'écran.
- Les notifications de mise à jour du système en mode console passent à la 1.2.13.

## Omni Gaming 1.2.11 (détail complet)

Version de test, non publiée sur GitHub.

- **Flatpak** : l'interrupteur « Raccourci dans le menu des applications » est masqué. Le réglage ne faisait rien dans le Flatpak, qui fournit lui-même son raccourci.
- Les notifications de mise à jour du système en mode console sont prévues pour la 1.2.12.

## Omni Gaming 1.2.10 (détail complet)

Version de test, non publiée sur GitHub. Objectif : que Linux (GLF-OS, Bazzite, CachyOS) fonctionne aussi bien que Windows, et première version Flatpak.

- **Flatpak** : fichier `.flatpak` (non publié sur Flathub). Moteur `org.freedesktop.Platform` 26.08, base Electron2. Accès : dossier personnel, disques, données des autres Flatpak, et `org.freedesktop.Flatpak` pour lancer Steam, Proton et les launchers sur l'ordinateur (`flatpak-spawn --host`).
- **Dans le Flatpak** : lecture de ce que le bac à sable cache (programmes, `/proc`, réglages) par l'ordinateur ; fermeture forcée ; mise à jour par la page « Releases » avec empreinte SHA-256 obligatoire ; désinstallation depuis Omni ; démarrage avec le système ; redémarrage.
- **Trouvé à l'essai et corrigé** : un programme lancé retenait le bac à sable ouvert (mise à jour retardée de 2 minutes) ; les outils Epic et Amazon auraient perdu les réglages du bac à sable.
- **AppImage** : nouveau démarreur sans FUSE 2 (`toolsets.appimage` 1.0.3 d'electron-builder).
- **GOG** : dossier de travail lu dans `goggame-<id>.info`.
- **umu-run d'Omni** : `steam-run` seulement sous NixOS et GLF-OS.
- **Essayé** : Flatpak construit, installé, démarré avec un compte ordinaire, lancement Steam, fermeture forcée, mise à jour d'une version à la suivante, réouverture, désinstallation. AppImage ouverte sur écran virtuel.
- **Non vérifié** : aucun vrai GLF-OS, Bazzite ni CachyOS ; aucun vrai compte ni vrai jeu.

## Omni Gaming 1.2.9 (détail complet)

Version de test, non publiée sur GitHub. Retour d'essai de la 1.2.8 sur GLF-OS 26.11 : les jeux Epic, GOG et Amazon ne se lancent toujours pas, et un jeu installé avec Heroic ouvrait un lien `amazon-games://`.

- **La correction de la 1.2.8 n'avait pas servi** : ce GLF-OS n'a pas d'« umu-run » dans le système. Omni prenait donc le sien, et dans ce cas il restait à l'intérieur de l'AppImage, sans rien recopier.
- **Correction** : l'« umu-run » d'Omni est lancé hors de l'AppImage par `steam-run` (ajouté au système par le module Steam de NixOS), avec le Python d'Omni si besoin. Essai à blanc (`--version`) avant ; en cas d'échec, ancienne méthode.
- **Journal** : la sortie du jeu est recopiée dans tous les cas (hors de l'AppImage ou dedans), lue à 20 s, 60 s et 150 s ; lignes filtrées, rien qui porte un jeton ou un nom de compte.
- **Liens Windows** : sous Linux, « Jouer » n'ouvre plus `amazon-games://`, `com.epicgames.launcher://` ni `goggalaxy://` ; la liste Heroic, Lutris et Faugus est relue, et ils reprennent aussi les jeux trouvés par l'analyse du disque.
- **Amazon (Nile)** : une trace d'installation dont le dossier a disparu (ou est vide) est effacée avant un nouveau téléchargement.
- **Non vérifié** : aucun vrai GLF-OS ; `steam-run` et `systemd-run` n'ont été essayés qu'avec de faux programmes. La raison pour laquelle les jeux s'arrêtaient reste inconnue : le journal de la 1.2.9 doit la montrer.

## Omni Gaming 1.2.8 (détail complet)

Version de test, non publiée sur GitHub. Retour d'essai de la 1.2.7 sur GLF-OS : les jeux Epic, GOG et Amazon se téléchargent et s'installent, mais ne se lancent pas.

- **Cause probable (pas prouvée)** : le jeu partait depuis l'intérieur de la « bulle » de l'AppImage, et « umu-run » (livré avec GLF-OS) crée sa propre bulle. Le journal montrait un jeu vu puis disparu en 20 à 40 secondes, sans message d'erreur.
- **Correction** : Legendary et Nile reçoivent « --wrapper » avec « systemd-run --user » (comme les liens Steam depuis la 1.2.4) ; un jeu GOG en « .exe » est lancé de la même façon (`core/linuxgameout.js`). Essai à blanc avant : si la session refuse, ou avec l'« umu-run » téléchargé par Omni, ancienne méthode.
- **Jetons** : « --description » évite que la commande soit recopiée dans le journal du système ; les réglages d'Amazon passent par leur nom seulement.
- **Journal** : la sortie de Proton va dans un fichier provisoire lisible par l'utilisateur seul, lu après 20 s et 2 min, lignes filtrées (rien qui porte un jeton ou un nom de compte), puis effacé.
- **Steam ouvert** : Aurelia refuse (code 89) quand elle prendrait la version Windows d'un jeu qui a aussi une version Linux ; Omni relance alors avec la version Linux. Sinon, message « quitte Steam ».
- **Non vérifié** : aucun vrai GLF-OS ; « systemd-run » n'a pas pu être essayé avec une vraie session, seulement avec de faux programmes.

## Omni Gaming 1.2.7 (détail complet)

Version de test, non publiée sur GitHub. Demande : préciser et insister sur le fait que les launchers doivent être installés pour lancer les jeux.

- **Choix validés** : message exact selon le magasin ; page des launchers, LISEZ-MOI et page GitHub (pas de message au clic sur « Jouer ») ; 1.2.7 tout de suite.
- **Exactitude** : les jeux Epic, GOG et Amazon téléchargés par Omni sont lancés par lui (Legendary, fichier du jeu, Nile), donc sans leur launcher ; un message « tous les launchers sont obligatoires » aurait été faux.
- **Page des launchers** : encadré « Important » en haut (écran de bienvenue et Options), texte différent sous Linux (EA, Ubisoft, Battle.net, Rockstar dans Faugus ou Lutris).

## Omni Gaming 1.2.6 (détail complet)

Version de test, non publiée sur GitHub. Demande : reprendre dans Omni des parties des outils « Premier Démarrage » (Windows 2.0.1 et Linux 1.0) : détection du système et des logiciels installés, installation des launchers manquants.

- **Choix validés** : les launchers seulement ; écran de bienvenue et Options ; Windows et Linux dans la même version ; Windows avec `winget`, comme dans l'outil Windows ; case « Steam caché ».
- **Détection** : Windows par les fichiers habituels et la liste des programmes installés (registre), application Xbox par son paquet ; Linux par le programme (PATH, profils Nix) ou le dossier de l'application Flatpak. « ~/.var/app » seul ne compte pas (il reste après une désinstallation).
- **Windows** : `winget install -e --id <identifiant fixe> --source winget`. Aucun `--accept-package-agreements` (aucun de ces paquets n'en demande) ; une phrase prévient que le clic vaut acceptation. Battle.net exige un dossier (`--location`, celui par défaut). Échec ou winget absent : page officielle. Xbox : fiche du Microsoft Store.
- **Linux** : `flatpak remote-add --if-not-exists --user flathub`, `install --user`, puis vérification ; depuis l'AppImage, par `systemd-run --user` (hors de la bulle).
- **Steam caché** : réglage `steamQuietStart` (désactivé) : 4 s après l'ouverture, `steam -silent` s'il n'est pas déjà ouvert.
- **Code** : `core/launcherinstall.js`, étape ajoutée à l'écran de bienvenue (6 étapes), rubrique « Launchers » des Options (console : en bas de « Compte »).
- **Non vérifié** : aucun vrai Windows ni GLF-OS ; `winget` et `flatpak` ne sont essayés qu'avec de faux programmes.

## Omni Gaming 1.2.5 (détail complet)

Version de test, non publiée sur GitHub. Retour d'essai de la 1.2.4 sur GLF-OS : le jeu part bien depuis Omni, avec Steam ; demande : Steam caché derrière.

- **Steam sans sa fenêtre** : « Jouer » démarre Steam avec l'option officielle `-silent` (Linux : `core/linuxopen.js` ; Windows : `core/steamquiet.js`). Installer et désinstaller gardent la fenêtre. Un Steam déjà ouvert garde sa fenêtre ; les petites fenêtres de Steam (mise à jour, préparation du jeu, connexion) restent possibles. Aucune protection contournée : Steam tourne.
- **Fermer le jeu (Linux)** : le journal montrait « 0 programme fermé ». Un jeu Proton montre des chemins Windows et son environnement est illisible depuis la bulle : Omni ferme maintenant les programmes descendus du « reaper » de Steam pour ce jeu.

## Omni Gaming 1.2.4 (détail complet)

Version de test, non publiée sur GitHub. Retour d'essai de la 1.2.3 sur GLF-OS : un jeu Steam installé par Omni (« Time Wasters ») partait depuis Steam mais pas depuis Omni.

- **Cause probable (déduite, non reproduite sur machine réelle).** Sous NixOS, `appimage-run` enferme l'AppImage (bubblewrap). Le lien `steam://` demandé par Omni démarrait donc Steam dans cette même bulle, liée à la durée de vie d'Omni. Les liens `steam://`, `heroic://` et `lutris:` ainsi que Heroic, Faugus et Lutris sont maintenant démarrés par `systemd-run --user` (`core/linuxopen.js`). Sans AppImage, sans `systemd-run` ou en cas d'échec : ancienne méthode, notée dans le journal.
- **Jeu en cours non reconnu** : depuis la bulle, l'environnement des programmes extérieurs est illisible. Un jeu Steam est aussi reconnu par sa ligne de commande (`SteamLaunch AppId=…`), et un dossier atteint par un raccourci (`~/.steam/steam`) est comparé sous son vrai chemin.
- **Steam déjà ouvert** au moment d'une installation : message demandant de le fermer pour qu'il voie le jeu.
- **Journal** : à chaque lancement d'un jeu Steam, version du jeu, état de Steam et forme de son dossier (avec « ~ », sans nom d'utilisateur).

## Omni Gaming 1.2.3 (détail complet)

Version de test, non publiée sur GitHub. Retours des essais de la 1.2.2 sur GLF-OS (KDE).

- **« Installer » ne faisait rien (Steam).** Sous NixOS / GLF-OS, l'AppImage tourne dans un environnement où `/` est virtuel et où `/nix`, `/home`, `/var`… sont montés séparément depuis le même disque. Omni ne gardait que le premier (`/nix`) : la bibliothèque Steam de `/home` n'était rattachée à aucun disque. `core/disks.js` garde maintenant tous les points de montage d'un disque et le présente sous celui du dossier personnel. Même correction pour le dossier d'installation GOG, Epic et Amazon (il visait `/nix`), et le disque du système n'est pas fouillé en entier par la recherche de jeux.
- Le bouton « Installer » explique maintenant pourquoi il ne peut pas lancer le téléchargement.
- **UMU-Proton** : la dernière version (`UMU-Proton-11.0-2e`) a une lettre et « -x86_64 » dans ses noms de fichiers, qu'Omni refusait. Si la version marquée « dernière » d'un projet n'a pas les fichiers attendus, la plus récente qui les a est prise.
- **Page Connexion** : la ligne Steam (trois boutons) passe à la ligne au lieu d'écraser le nom.

Non vérifié : sur un vrai GLF-OS (la cause est déduite de la capture et du fonctionnement d'`appimage-run`, et reproduite avec une liste de montages simulée).

## Omni Gaming 1.2.2 (détail complet)

Version de test, non publiée sur GitHub. Demande : télécharger et installer depuis Omni sous Linux comme sous Windows, avec le choix, et détecter les jeux et launchers de Faugus et Lutris ainsi que les Proton.

### Steam sous Linux
- Aurelia est maintenant téléchargé aussi pour Linux (binaire officiel). Connexion par QR code ou formulaire dans Omni (le mot de passe est donné à Aurelia puis oublié, comme sous Windows). La fenêtre noire reste propre à Windows.
- Installation dans une bibliothèque Steam du disque choisi ; « Via Omni » ou « Via Steam » (ce dernier seulement si Steam est là).
- Version Linux quand le jeu en a une (`--platform linux`, sinon Aurelia prendrait la version Windows) ; les mises à jour gardent la version installée.
- GOG : version Linux quand elle existe (`gogdl --platform linux`), lancée par `start.sh`.

### Proton
- `core/proton.js` : détection (dossiers `compatibilitytools.d` de Steam natif et Flatpak, `/usr/share`, `STEAM_EXTRA_COMPAT_TOOLS_PATHS`, Heroic, Lutris, bibliothèques Steam, paquets Nix du système actuel pour GLF-OS), téléchargement depuis la dernière version officielle de chaque projet avec empreinte SHA-512, suppression des seuls Proton installés par Omni.
- Choix : à l'installation, sur la fiche (bouton « Proton »), défaut dans Options > Proton (Options > Outils en console). Automatique : GE-Proton le plus récent, puis Proton-CachyOS, puis UMU-Proton ; sans rien, umu-launcher prend le sien.
- Jeux Steam : le choix est écrit dans `config/config.vdf` de Steam, seulement quand Steam est fermé, après copie (`config.vdf.omni-backup`) et relecture ; sinon il attend et se fait au lancement suivant.
- `umu-launcher` 1.3.0 (zipapp officiel) téléchargé par Omni quand le système n'en a pas.

### EA, Ubisoft, Battle.net, Rockstar
- `core/linuxstores.js` : lecture seule des préfixes de Faugus et de Lutris (fichiers du launcher, registre `system.reg`). Les jeux trouvés entrent dans la bibliothèque ; ceux qui disparaissent repassent à « à installer ».
- « Installer » ou « Lancer » ouvre le raccourci Faugus ou Lutris du launcher ; sans raccourci, Faugus ou Lutris.

### Ce qui n'a pas pu être vérifié
- Aucun essai sur GLF-OS, CachyOS ou Bazzite, ni avec de vrais comptes Steam, GOG, EA, Ubisoft ou Battle.net.
- Téléchargements réels d'Aurelia, de gogdl (version Linux et mise à jour) et des Proton depuis le programme ; Proton des paquets Nix ; écriture dans un vrai `config.vdf`.
- La forme exacte des fichiers de Lutris et du registre Wine sur un vrai préfixe (lus d'après leur format habituel).

## Omni Gaming 1.2.1 (détail complet)

Version de test, non publiée sur GitHub. Retouches demandées du mode console et premiers ajouts Linux (GLF-OS d'abord ; ensuite CachyOS et Bazzite, avec KDE et GNOME).

### Mode console (demandé)
- Onglets du haut, « Jouer », favori, informations et boutons d'action ramenés à la hauteur de la pastille « Clavier / souris » (46 à 50 px). Le haut et le bas de l'écran sont alignés. Au focus, un contour au lieu d'un grossissement.
- Options : grand titre et sous-titre retirés, réglages en lignes sans double cadre, plus d'espace, carte d'aide réduite à une ligne et cachée quand elle n'a rien à dire. `console.js` : deux retouches pour cela (verrou mis à jour, `console.css` inchangé).

### Progression (demandé)
- La récupération des infos Steam (et la synchronisation) n'est plus un bandeau dans la page : petite fenêtre en bas à droite, au bureau et en console, au-dessus du panneau des téléchargements s'il est là.

### Linux
- La croix réduit près de l'horloge quand le bureau sait afficher l'icône (service `org.kde.StatusNotifierWatcher`, demandé avec `dbus-send` puis `gdbus` ; à défaut d'outil, KDE seulement). Sinon la croix ferme le programme comme avant et le réglage n'est pas montré. Icône en 22 px. Extinction du PC : Omni se ferme au lieu de se réduire.
- `journal.txt` : une ligne « Linux » (distribution, bureau, Wayland ou X11, AppImage ou non, icône possible, Steam, Heroic, Faugus, Lutris, umu, Wine trouvés), sans chemin ni nom d'utilisateur.
- Guide Linux : GLF-OS à part (AppImage déjà activée d'après sa configuration publique), mise à jour du point sur `appimage-run`.

### Pas dans cette version
- Téléchargement des jeux Steam par Omni sous Linux (l'outil Aurelia existe pour Linux, mais il n'est pas encore branché).
- Version Flatpak (prévue pour la série 1.2.x, sans Flathub).

### Ce qui n'a pas pu être vérifié
- Aucun essai sur un vrai GLF-OS, CachyOS ou Bazzite : ouverture de l'AppImage, icône près de l'horloge sous KDE et GNOME, manette, comptes, mise à jour automatique avec `appimage-run`.
- Le mode console a été vérifié sur des captures en 2560×1440, pas sur la télévision ou l'écran de l'auteur.

## Omni Gaming 1.2.0 (détail complet)

**Version publique.** Elle réunit les changements des versions de test 1.1.1 à 1.1.10, détaillés plus bas. Windows et Linux partagent le même numéro.

### Ajouté par rapport à la 1.1.10
- **Écran de bienvenue** : demandé par l'auteur, il revient une fois pour tout le monde (`VERSION` passe de 1 à 2 dans `core/onboarding.js`). Il ne reviendra pas avec la 1.3.
- **Mots de passe** : l'écran de bienvenue, l'aide, l'aide « Plateformes » du mode console, `README.md` et `docs/SECURITY.md` disent maintenant l'exception des téléchargements Steam (mot de passe tapé dans Omni, donné à Aurelia puis oublié). La règle elle-même date de la 1.1.5.
- **Documents** : `README.md` et `docs/notes-de-version.md` réécrits pour les changements depuis la 1.1.0. Les captures d'écran du README sont gardées (choix de l'auteur).
- **Linux** : l'AppImage est publiée comme d'habitude ; les retouches propres à Linux sont prévues pour la 1.3.0.

### Ce qui n'a pas pu être vérifié
- Les vrais téléchargements avec les quatre boutiques, les comptes et paiements réels, Linux avec Proton ou Wine et les manettes restent à essayer en conditions réelles, en dehors des essais de l'auteur sous Windows.
- La mise à jour automatique d'une 1.1.0 installée vers la 1.2.0 ne peut être vue qu'après la publication.

## Omni Gaming 1.1.10 (détail complet)

Version de test, non publiée sur GitHub. Corrige les points de sécurité et les bugs de l'audit de la 1.1.9 (validés). Le code inutilisé et la consommation (processeur, mémoire) ne sont pas traités ici.

### Sécurité
- Import d'une sauvegarde, partie « Paramètres des jeux » : le programme, les options et les variables de lancement ne sont plus recopiés en silence. La liste des changements est montrée et rien n'est changé sans la case cochée (décochée par défaut). La synchronisation par dossier n'applique jamais ces valeurs.
- L'adresse du flux de mise à jour de la version zip (updateFeedUrl) n'est plus exportée ni importée.
- Fenêtres de connexion et de paiement : le titre montre le nom du site affiché, et la page ne peut pas le remplacer.
- F12 et Ctrl+Maj+I retirés (demandé).
- Seule la fenêtre principale d'Omni peut appeler le programme principal ; la page cachée de lecture refuse tout ce qui n'est pas en https ; les messages vers la roue ne visent qu'elle ; apostrophes typographiques doublées dans la commande PowerShell de lecture de version (Heroic).

### Vie privée
- Aucun nom de compte n'est envoyé à l'interface. Battle.net : ni pseudo ni e-mail lus. itch.io : pseudo non enregistré (l'ancien est effacé au démarrage).
- journal.txt : nom d'utilisateur masqué dans les chemins.

### Bugs
- Barre du haut : sous 1500 px de large elle se resserre ; en dernier recours les onglets défilent à la molette et les boutons de droite restent visibles.
- Boutiques et Social sans réseau : la vue web vide est masquée, un message et « Réessayer » sont affichés.
- Deux chemins de menu périmés corrigés (fenêtre d'erreur, messages du journal sur Steam).
- Tutoriel de la roue (point probable de l'audit) : vérifié, ce n'est pas un bug (« Suivant » est bien choisi, Entrée fonctionne).

### Non vérifié
- Ni vrai Windows, ni vraie machine Linux, ni manette, ni vrais comptes ou paiements, ni installateur .exe.

## Omni Gaming 1.1.9 (détail complet)

Version de test, non publiée sur GitHub. Faite à partir de la liste d'essais de la 1.1.8 (tout validé sauf la barre des tâches) et du journal.txt.

### Paramètres du mode bureau
- Demande : on s'y perd (trop de texte, réglages mal placés, trop de cartes côte à côte). Choix : un menu à gauche.
- Retour après essai : le bloc de gauche (titre, recherche, menu) reste fixe au défilement et les cartes commencent à la hauteur du titre (elles étaient décalées de 14 px sur toutes les rubriques sauf la première).
- Dix rubriques : Général (langue, démarrage, économie d'énergie) ; Apparence ; Mes jeux (recherche, synchronisation, détection, descriptions, rapport, import) ; Comptes et boutiques (outils Legendary, gogdl, Nile, Aurelia, fenêtres de connexion, boutiques, Steam) ; Manette et clavier ; Mode console ; Accessibilité ; Sauvegardes et données ; Mises à jour et PC (mises à jour, Electron, écrans, fluidité, machine, stockage) ; Aide.
- Une seule colonne ; les explications longues se replient derrière « En savoir plus ».
- Le mode console garde ses onglets ; l'Aide y cite les anciens chemins.

### Barre des tâches Windows
- Cause prouvée sur le PC (lecture seule des raccourcis, avec accord) : un raccourci « Electron » du menu Démarrer, laissé par la version zip 1.1.3, portait le même identifiant d'application que le .exe installé (`fr.omnigaming.app`) et visait un `electron.exe` d'un dossier qui n'existe plus.
- La 1.1.8 ne regardait que les raccourcis nommés « Omni Gaming ». La 1.1.9 examine tous les raccourcis du menu Démarrer, du bureau et de la barre des tâches : ceux qui portent cet identifiant et visent un `electron.exe` sont retirés (réparés s'ils sont épinglés) ; un raccourci zip cassé est retiré. Les autres raccourcis ne sont jamais touchés.

### Ce qui n'a pas pu être vérifié
- Rien n'a été essayé sous Windows : Windows est simulé par les tests. Les paramètres ont été regardés dans Electron sous Linux (français et anglais), pas sous Windows.

## Omni Gaming 1.1.8 (détail complet)

Version de test, non publiée sur GitHub. Faite à partir de la liste d'essais remplie et du journal.txt de la 1.1.7.

### Roue des choix en mode console
- Demande : reprendre la roue du mode bureau et la rendre compatible à la manette. L'écran propre au mode console (rail et panneau masqués, barre de touches, liste à part) est retiré : un seul écran pour les deux modes, avec en console une ligne d'aide en bas et des cadres de sélection plus visibles.
- « Nouvelle roue » passe par le bouton « + » de la roue (le bouton demandé n'était pas visible). La suppression passe par la corbeille, avec confirmation.
- Manette : raccourcis du mode bureau (X tournoi, Y son, LB/RB/LT/RT changer de roue, menu : projecteur), couleurs modifiables au bouton A, import de fichiers par la fenêtre interne. Choisir une image de fond reste à la souris.
- Curseur : R3, ou pavé tactile de la DualSense.

### DualSense
- Cause de « pas détectée sans fil » lue dans le code d'Omni : pour lire le pavé, Omni demandait le rapport 0x05, qui fait passer la manette en rapports complets (0x31) en Bluetooth ; l'API Gamepad de Chromium ne les lit pas. Omni décode maintenant ces rapports et présente une manette standard. Le rapport n'est plus demandé au démarrage, seulement en mode console.
- La manette reste en rapports complets jusqu'à ce qu'elle soit éteinte.

### Barre des tâches Windows (.exe installé)
- Les correctifs précédents visaient la version zip, alors que la version utilisée est le .exe installé. Au démarrage, la version installée remet ses raccourcis (menu Démarrer, bureau, épinglé) avec un vrai fichier `omni-icon.ico` livré à côté du programme.
- `Creer-exe.bat` : le premier repli ne coupe plus que la signature (`signExecutable=false`) et garde donc l'icône ; l'ancien repli reste en dernier recours.
- Fabriqué ici sous Linux avec electron-builder 26 : le .exe porte bien les 7 tailles de l'icône d'Omni.

### Page Social et journal
- Console, page Social : boutons de 46 à 38 px, interrupteurs réduits. La Boutique n'est pas changée.
- « vérification impossible (… sans adresse de mise à jour) » : pour un .exe fait à la main, une seule ligne d'information.
- Succès Steam : sans connexion Steam ni identifiant, la relecture n'est plus tentée (avant : 5 échecs puis « Steam ne répond pas », à tort).

### Ce qui n'a pas pu être vérifié
- Rien n'a été essayé sous Windows ni avec de vraies manettes : manette simulée dans Electron sous Linux, rapports Bluetooth simulés par les tests.

## Omni Gaming 1.1.7 (détail complet)

Version de test, non publiée sur GitHub. Faite à partir de la liste d'essais remplie de la 1.1.6 et des réponses données (manettes DualSense et Xbox Elite ; « rien ne bouge » sur le clavier à l'écran).

### Roue des choix à la manette
- Cause reproduite dans le vrai Electron : après un clic de souris dans la roue, Chromium ne dessine plus le cadre `:focus-visible` sur les boutons. La sélection bougeait sans se voir (clavier à l'écran, bouton ↶, barre du bas). En mode console, et en mode bureau dès qu'un bouton de manette est pressé, le cadre est maintenant dessiné sur `:focus`.
- « Changer de roue » : la liste s'ouvrait puis se refermait aussitôt (le clic du bouton était compté « à côté »). Les noms n'étaient pas sélectionnables, et « Nouvelle roue » n'existait pas en console. La liste de test de la 1.1.6 demandait ce bouton à tort.
- Clavier à l'écran : déplacement par rangées (avant : au plus proche à l'écran, avec des sauts vers « Majuscule » ou « Valider »).
- Sélection restée chez Omni (clic hors de la roue) : un bouton de manette la remet dans la roue ; le vrai clavier est transmis au clavier à l'écran.
- Curseur à la manette affiché : la croix le range et reprend la navigation (avant : elle ne faisait rien).

### Barre des tâches Windows (version zip)
- Cause lue dans le code d'Electron 45 (`windows_toast_activator.cc`) : à la première notification, Electron crée « Omni Gaming.lnk » dans le menu Démarrer, cible `electron.exe`, sans icône. Le correctif de la 1.1.6 ne pouvait pas l'emporter.
- La version zip a maintenant son nom et son identifiant propres (« Omni Gaming (zip) », `fr.omnigaming.app.zip`) et prépare ce raccourci avec `icon.ico` avant toute notification. L'ancien raccourci est retiré (ou rendu à la version installée si elle est présente).

### Pop-ups et page Social
- Avec « Pop-up des messages », les pages de discussion déjà ouvertes ne sont plus fermées après 10 minutes (choix demandé). « Rester ouvert » s'affiche alors activé.
- Les deux barres de réglages occupaient la même case de la grille : réunies dans un seul bloc.

### Ce qui n'a pas pu être vérifié
- Rien n'a été essayé sous Windows (icône de la barre des tâches, raccourci) ni avec une vraie manette : la manette était simulée dans Electron sous Linux.
- Pop-ups : vérifiés avec de fausses pages de discussion, pas avec de vrais comptes Discord, Element ou Steam.

## Omni Gaming 1.1.6 (détail complet)

Version de test, non publiée sur GitHub. Faite à partir de la liste d'essais remplie de la 1.1.5 (presque tout validé).

### Une seule connexion Steam
- Demandé : la connexion des téléchargements (Aurelia) donne aussi les jeux possédés (`aurelia list --json`). Utilisée quand il n'y a ni connexion par la page de Steam ni clé API.
- Gardés : les jeux possédés, avec temps de jeu et dernière partie. Écartés : les jeux prêtés par la famille (Aurelia ne sait pas les télécharger), les bandes-son, DLC et outils.
- La synchronisation est lancée juste après la connexion. La « Connexion à Steam » par page web reste proposée (Steam Famille, succès).

### Roue des choix en mode console
- Essai : clavier en mode console et ergonomie de la liste.
- Cause trouvée en simulation : le clavier à l'écran s'ouvrait derrière les fenêtres de la roue (nom d'une roue, enregistrement), donc inutilisable. Il est maintenant une fenêtre modale, devant tout.
- Autre cause : arrivé sur la case « % », gauche / droite changeaient le poids et la manette ne ressortait plus. La croix ne va plus que de nom en nom ; A modifie, X supprime (annulable avec la flèche ↶), Y règle le poids par pas de 5 (X : part égale), gauche ou B revient à la roue.
- Le clavier à l'écran accepte aussi le vrai clavier ; en « Mode texte », une touche « Ligne » ajoute un choix.

### Barre des tâches Windows
- Version zip : la fenêtre reçoit maintenant `src/assets/icon.ico` au lieu du logo d'Electron (`setAppDetails`), et l'icône épinglée relance Omni par `Demarrer.bat`.

### Tests
- Un test de restauration des sauvegardes échouait parfois (deux écritures à quelques millisecondes avec la même date) : stabilisé, sans changement du programme.

### Ce qui n'a pas pu être vérifié
- Aucun essai dans le vrai Electron, sous Windows, avec un vrai compte Steam, le vrai Aurelia ou une vraie manette. Le clavier de la liste fonctionnait déjà en simulation à la manette : si le problème continue chez toi, il faudra le décrire (rien ne s'affiche, ou le clavier n'écrit pas).

## Omni Gaming 1.1.5 (détail complet)

Version de test, non publiée sur GitHub. Faite à partir des retours d'essai de la 1.1.4 (Windows ; Linux à essayer ensuite).

### Connexion Steam dans Omni Gaming (Aurelia)
- Choix validé : identifiant et mot de passe dans la page « Connexion », puis la case du code Steam Guard, affichée pendant la connexion. C'est la seule exception à la règle « Omni ne voit jamais un mot de passe ».
- Le mot de passe passe par la variable d'environnement `AURELIA_PASSWORD` du seul programme de connexion (jamais sur la ligne de commande), avec `AURELIA_NO_DAEMON=1`. La case est vidée dès l'envoi ; rien n'est écrit sur le disque ni dans le journal (mot de passe, identifiant et longues suites de caractères sont masqués dans la ligne d'erreur).
- Code Steam Guard : tapé pendant la connexion. Si Aurelia le demande, il est écrit sur son entrée standard ; si Aurelia attend une confirmation sur le téléphone (elle ne lit alors aucun code), la connexion est relancée avec `-g <code>` ; s'il est tapé trop tôt, il est gardé jusqu'à la demande. Le mot de passe reste en mémoire le temps de la connexion seulement.
- Essai sous Windows : la connexion réussie était annoncée comme échouée. Après l'arrêt du programme de fond d'Aurelia, les commandes suivantes sont refusées quelques secondes (« the aurelia daemon is shutting down ») ; elles sont réessayées, puis lancées sans lui.
- Essai sous Windows : plus aucun identifiant à l'écran (nom de compte Steam après la connexion des téléchargements, compte itch.io, case du nom de compte vidée après l'envoi, numéro Steam masqué dans Options).
- Essai sous Windows : « service.steamLogin is not a function » sur « Connexion à Steam » après une connexion par les cases (erreur introduite par la connexion en deux temps : une variable portait le nom de la méthode). Variable renommée ; un test interdit désormais ce genre de doublon.
- Essai sous Windows : l'installation d'Aurelia échouait (`EPERM` au renommage du fichier téléchargé, souvent l'antivirus). Le renommage est réessayé environ 15 secondes, puis le contenu est copié et l'empreinte revérifiée ; un fichier identique déjà présent est gardé.
- Après la connexion, le programme de fond d'Aurelia est arrêté (sauf téléchargement en cours) pour qu'il reprenne la nouvelle session.
- Bug trouvé dans le code d'Aurelia 0.6.2 : ses événements (dont l'adresse du QR code) sortent sur la sortie d'erreur ; seule la sortie normale était lue, le QR code ne pouvait donc pas s'afficher.

### DLC GOG et « Lancement non configuré »
- Un DLC se reconnaît à `rootGameId` différent de `gameId` (fichier `goggame-<id>.info`), à la valeur `dependsOn` du registre, ou au type donné par `api.gog.com/products?ids=` (par paquets de 50, gardé dans la bibliothèque sous `gogTypes`).
- Ils ne sont plus ajoutés, et ceux déjà présents sont retirés sauf fiche favorite, annotée, suivie, modifiée ou avec du temps de jeu (elle est alors notée « non installée »).
- Recherche sur les disques : le fichier d'un DLC pouvait prendre la place de celui du jeu dans le même dossier ; corrigé.
- Un jeu GOG installé sans programme à lancer le retrouve dans son dossier (après la synchronisation et au retour sur la fenêtre).

### Roue des choix et mode console
- Image à partager : fond propre à chaque style de roue ; pour les cartes, dessin selon l'animation choisie (éventail, pile, booster avec la jaquette).
- Cartes : flèches du clavier et croix de la manette, carte choisie soulevée. Hors de la roue, la manette part d'une carte ou d'un bouton visible (elle restait bloquée sur le centre caché).
- Mode console : liste des choix sur le côté (écran d'au moins 900 points de large) ; droite / gauche passent de la roue à la liste.
- L1 / R1 : page suivante / précédente dans Boutiques et Social, aussi avec le curseur affiché.

### Ce qui n'a pas pu être vérifié
- Aucun essai dans le vrai Electron, sous Windows, avec un vrai compte Steam, le vrai Aurelia, de vrais jeux GOG ou une vraie manette. La réponse de `api.gog.com` n'a pas pu être lue depuis l'atelier (site fermé aux robots) : le format attendu vient de la documentation publique.

## Omni Gaming 1.1.4 (détail complet)

**Version de test, pour son auteur (non publiée sur GitHub).** Construite sur la 1.1.3, à partir de la liste d'essais remplie et de nouvelles demandes.

### Demandé
- **Booster** (Roue des choix) : paquet de 10 cartes au logo Omni, déchiré en haut, cartes retournées une par une, la dernière « légendaire collector » gagne. Le gagnant est tiré avant, avec les chances de la roue ; s'il y a peu de choix, les autres cartes sont des doublons. Jeux : jaquette et genres. Sons fabriqués par le programme (déchirure, frottement, pose, carte gagnante).
- **« Pour toi »** : entrée dans le menu principal (bureau et console) avec une icône cadeau. Liste de souhaits : image (fournie par la boutique Steam) et tri Réduction / Prix / Nom. Jeux offerts : Epic (promotions publiques) et GOG (catalogue : jeux payants passés à 0 %), images, vérification à 17 h 02, 17 h 10 et 17 h 30 (heure de Paris) en plus de toutes les 6 heures, fenêtre dans Omni (reportée pendant un jeu ou une autre fenêtre) et notification du système cliquable. Boutique : bouton « Jeux offerts » (Epic, GOG, Amazon). Amazon ne publie pas sa liste : lien direct seulement.
- **Tout supprimer** : cases à cocher (bibliothèque et réglages, sauvegardes de jeux, roues ; cochées par défaut), copie vérifiée dans « Omni Gaming données » sur le Bureau, sinon dans Documents ; sans copie réussie, rien n'est supprimé. Puis : raccourcis de jeux créés par Omni, liens `omni://`, entrée ajoutée à Steam (Steam fermé), données, cache de mise à jour, désinstallateur silencieux. `Documents\Omni` n'est retiré que s'il est vide. Les connexions ne sont jamais copiées.
- **Installations** : « Installer via Omni » (Steam), désinstallation par Omni des jeux installés par Omni, jeux retirés détectés au retour sur la fenêtre, DLC à choisir (Epic, GOG), proposition de reconnexion, fenêtre d'Aurelia avant le QR code, nom copié pour Heroic et Amazon.
- **Bureau** : bouton « Filtres » retiré, icône des raccourcis, suivi en Panorama, DLC à faire défiler.
- **Console** : sons « Orbite » (fournis par l'auteur) pour les thèmes Xbox ; choisir un thème Xbox ou PS5 change le style des sons.

### Corrections
- « Tout supprimer » ne faisait rien : la fenêtre de la première confirmation effaçait la seconde en se fermant. La correction vaut pour toutes les fenêtres enchaînées.
- Windows : PowerShell lancé « détaché » par Node.js pouvait ne pas s'exécuter (problème connu) ; il est maintenant lancé par un premier PowerShell avec `Start-Process`.
- Roue à la manette (curseur, croix, joystick), navigation des Options en console, fond de l'accueil, « null » en bas des statistiques.

### Ce qui n'a pas pu être vérifié
- Aucun essai dans le vrai Electron, ni sous Windows : désinstallation, copie sur le Bureau, raccourcis, notifications.
- GOG : aucun jeu offert au moment du développement ; la lecture est essayée sur des données imitées.
- Le problème de navigation des Options en console n'a pas pu être reproduit entièrement.
- Amazon : pas de lien documenté vers « Tous les jeux » dans son application.

## Omni Gaming 1.1.3 (détail complet)

**Version de test, pour son auteur (non publiée sur GitHub) : thèmes, Roue des choix, curseur à la manette, installation.** Construite sur la 1.1.2.

### Demandé
- **Thèmes (bureau et console)** : la cause était une fonction manquante (`reducedMotion`) dans l'interface depuis la 1.1.2 : au clic sur un thème, une erreur arrêtait tout ; le thème n'arrivait que plus tard et le choix n'était pas enregistré. Corrigé et vérifié en cliquant sur les thèmes dans un navigateur sans interface, en bureau et en console. L'ancien fondu (`startViewTransition`) est aussi remplacé : le thème est posé immédiatement, avec un voile de 120 ms (coupé si les animations sont réduites). L'aperçu au survol passe de 80 à 30 ms.
- **Roue** : le bandeau du gagnant est placé sous la roue. L'image à partager (1920 × 1080) est redessinée avec les couleurs du thème, la roue telle qu'elle est et la carte du résultat. Bouton « Importer » en mode console : la liste ne contient que les fichiers des dossiers `Importation` et `Sauvegarde`, puis la fenêtre d'importation de la roue prend le relais. Le message de bienvenue passe au-dessus de la barre des touches.
- **Curseur dans Boutique et Social** : la page web est une vue native par-dessus Omni ; le curseur est dessiné dans la page et les clics passent par `sendInputEvent`. R3 l'active, A clique, B le retire, stick droit fait défiler.
- **Icône de téléchargement** : en mode console, un alias faisait dessiner un chevron. Nouveau dessin (flèche dans un bac).
- **Bouton « Filtres »** : à gauche de « Toutes les plateformes », à la place du libellé « Filtrer ».
- **Désinstaller un jeu sans son launcher (Windows)** : dans l'ordre, les moyens déjà là (Steam, Heroic, Legendary, gogdl, Nile), Aurelia pour un jeu Steam quand Steam est absent, le désinstalleur que le jeu a enregistré dans Windows (trouvé par son dossier, jamais par son seul nom, lancé sans interpréteur de commandes), sinon le dossier du jeu à la Corbeille. La Corbeille est refusée pour les dossiers partagés ou du système et pour un dossier qui contient un autre jeu.
- **Omni** : « Remettre à zéro » (copie de la bibliothèque dans `Documents\Omni\Avant remise à zéro`, puis effacement au redémarrage), désinstallation en gardant les données (désinstalleur de l'installateur, ou AppImage à la Corbeille), désinstallation en supprimant tout, réinstallation à partir d'un installateur choisi (à zéro seulement si Omni a bien été réinstallé). `Sauvegarde jeux`, `Roue Des choix` et les jeux restent.
- **Journal** : bouton « Effacer le journal » (pages Aide et Système), avec confirmation. La séparation par jour affiche la date en toutes lettres, avec l'année (« Mardi 22 décembre 2026 ») ; les jours déjà écrits gardent leur ancienne forme.
- **Epic** : « Via Epic Games Launcher » est toujours proposé quand une fenêtre de choix s'ouvre.
- **Heroic** : son lien `heroic://launch` demande « Oui » puis n'ouvre aucune fenêtre d'installation (vu dans le code de Heroic 2.22.0 et de sa branche de développement : la demande n'est lue par aucun écran). Omni ouvre donc Heroic sans lien et copie le nom du jeu. L'installation faite directement dans Heroic fonctionne (confirmé par l'auteur).

- **Gestionnaire de téléchargements** : file d'attente avec pause, reprise et « Passer en premier » ; liste gardée dans le dossier de l'application et reprise au démarrage (réglage) ; après une coupure d'Internet, nouveaux essais espacés puis mise en pause. Les programmes (Legendary, gogdl, Nile, Aurelia) reprennent les fichiers déjà reçus.
- **Vitesse** : aucun de ces programmes ne sait limiter en Mo/s ; « Télécharger doucement » n'ouvre qu'une connexion à la fois.
- **Mises à jour** (jeux installés par Omni) : recherche une fois par jour ou à la demande ; installation automatique en option. **Vérifier les fichiers** retélécharge ce qui est abîmé. DLC possédés à l'installation ou ensuite (Epic, GOG) ; langue au choix pour GOG.
- **Fiche d'un jeu** (bureau et console) : liste des DLC avec « Possédé » / « Non possédé » (Steam : fiche de la boutique et connexion Steam ; Epic : données de Legendary ; GOG : fiche publique et compte). Les autres launchers ne donnent pas de liste.
- **Linux** (demandé) : installation directe par Omni des jeux Epic, GOG et Amazon (versions Windows) dans `Omni Games` (dossier personnel pour son disque, sinon la racine du disque choisi) ; lancement avec `umu-run` (Proton) ou `wine`, un préfixe par jeu dans `Omni Games/Prefixes` (jamais supprimé avec le jeu). Legendary et Nile reçoivent `--wrapper` / `--wine` ; GOG : le programme est retrouvé sans tenir compte des majuscules. Désinstallation limitée au dossier `Omni Games/<boutique>/<jeu>`. Steam reste installé par Steam (Aurelia : Windows seulement).
- **Messages reçus** : pop-up dans Omni (Discord, Element, chat Steam) avec aperçu au choix ; notification du système quand Omni n'est pas devant. Un petit script de page transmet le titre et le début du texte ; rien n'est écrit dans le journal. Le chat Steam gagne « Rester ouvert ».
- **Outils** : « Bloquer les mises à jour » par outil (Legendary, gogdl, Nile, Aurelia) ; le retour à la version précédente existait déjà. Electron : interrupteur de mise à jour automatique, et retour automatique par `Demarrer.bat` si la nouvelle version ne démarre pas.

- Fiche d'un jeu : suivi (statut gardé sur le jeu, filtre « Suivi »), jaquette choisie (réduite à 420 px et gardée dans la bibliothèque), actualités Steam et compatibilité ProtonDB / Steam Deck (seul le numéro Steam est envoyé ; les deux adresses de compatibilité ne sont pas officielles et peuvent cesser de répondre), options de lancement par jeu sous Linux. Ces choix sont dans la sauvegarde.
- « Pour toi » : notifications, jeux offerts (promotions publiques d'Epic ; pas d'adresse publique pour Amazon ni GOG, d'où de simples liens), liste de souhaits (Steam seulement : Epic n'a pas d'accès public ; 100 jeux au plus), statistiques (l'historique des parties commence avec la 1.1.3). Alertes désactivables. Données dans `complements.json`, copié avec la bibliothèque avant une remise à zéro.
- Données : page « Ce qu'Omni fait avec tes données » (aide), `docs/vos-donnees.md`, `docs/SECURITY.md`.
- Captures d'écran : onglet « Captures » de « Pour toi » (Steam `userdata`, `Vidéos\Captures` sous Windows, un dossier au choix), miniatures créées à la demande ; la page ne transmet qu'un numéro, jamais un chemin.
- Raccourcis : « Autres raccourcis » sur la fiche (menu Démarrer / menu Linux, lien `omni://launch/<identifiant>`, qui ne fait que lancer un jeu déjà installé) ; « Ajouter à Steam » écrit `shortcuts.vdf` (refusé si Steam tourne ou si le fichier est inattendu, copie `.omni-bak`).
- Import / export : Heroic (fichiers de sa bibliothèque), GOG Galaxy (copie de sa base SQLite), export CSV ou JSON.
- Synchronisation par dossier : `omni-synchro.zip`, au démarrage, tous les quarts d'heure et à la fermeture ; le dernier fichier envoyé l'emporte pour un même jeu.
- **Recherche des jeux** (demandé) : une case par launcher, à l'accueil et dans Options → Outils. Décocher : les jeux trouvés tout seuls sont mis de côté dans la bibliothèque (favoris, notes, temps de jeu gardés), le compte est déconnecté après « Es-tu sûr de vouloir appliquer ? » ; les jeux ajoutés à la main restent. Recocher les ramène et relit le launcher ; se connecter à un compte recoche sa case.
- **Anciens dossiers** (demandé) : bouton dans Options → Données ; si Omni se sert encore du dossier « Ma Ludotheque », tout est copié vers « Omni Gaming » au redémarrage (le dossier des données est posé en dernier) ; l'ancien est gardé.
- **Amis Steam** (accepté) : onglet « Amis » dans « Pour toi », lecture seule par l'API officielle avec la clé personnelle. La liste retirée en 0.31.1 revient sous cette forme, et l'ancien test qui l'interdisait a été remplacé.
- **Boutons de la manette** (mode console) : deux boutons s'échangent ; les flèches, les sticks et le bouton Guide restent fixes ; les consignes à l'écran montrent le bouton réellement choisi.
- **Raccourcis clavier** : dix actions réglables (Ctrl ou Alt, ou F1 à F11) ; les combinaisons du système sont refusées ; une combinaison ne sert qu'à une action.
- **Choix rapide** dans « À quoi jouer ? » : temps, envie et nombre de joueurs, sans passer par tout le questionnaire.
- **Retour à la version précédente** (guidé, pas automatique) : après deux démarrages ratés qui suivent une mise à jour, Omni propose d'ouvrir la page des versions ; le bouton « Versions précédentes » fait la même chose à tout moment.
- **Vitesse de démarrage** : mesurée ici avec 3000 jeux dans un navigateur sans interface, l'interface est prête en 0,2 à 0,4 s et la lecture de la bibliothèque prend quelques dizaines de millisecondes. Aucune partie lente n'a été trouvée dans ce qui est mesurable ici, donc rien n'a été changé ; la durée réelle est maintenant notée dans le journal.
- Déjà présents avant la 1.1.3, donc non refaits : le menu rapide du mode console (son, batterie, manette, arrêt) et le démarrage direct en mode console.
- Succès Steam : quand Omni gardait l'ancien relevé (plus complet), la fiche relisait Steam et se redessinait sans fin ; une lecture faite est maintenant notée.
- Nettoyage : une recherche automatique n'a trouvé ni fonction inutilisée ni fichier jamais chargé ; les fichiers `.bak` sont des copies de sécurité volontaires ; le déplacement des anciennes données reste en place pour ne rien perdre.

### Ce qui n'a pas pu être vérifié
- Les vrais téléchargements, mises à jour, réparations et listes de DLC n'ont pas été essayés avec les vraies boutiques : seulement avec de faux programmes et de fausses réponses dans les tests.
- Linux (Proton, Wine, umu) et les notifications de Discord, Element et du chat Steam : essayés seulement avec de faux programmes et de fausses pages.
- Les liens `omni://`, l'ajout à un vrai Steam, l'import d'une vraie base GOG Galaxy et de vrais fichiers Heroic (leur forme est supposée) n'ont pas été essayés.
- Rien n'a été essayé dans le vrai Electron (indisponible ici), ni avec une vraie manette, un vrai pavé tactile, de vraies boutiques ou un vrai Heroic.
- Le curseur dans les pages web est couvert par deux tests avec une fausse vue ; certaines pages (cadres intégrés d'un autre site) peuvent ne pas réagir comme prévu.
- L'image à partager et l'écran d'importation ont été vus dans un navigateur sans interface, pas dans l'application.
- La liste d'amis avec une vraie clé Steam, la déconnexion réelle des comptes et la copie d'un vrai ancien dossier sous Windows n'ont pas été essayées.
- L'échange de boutons avec une vraie manette, les raccourcis dans le vrai Electron, la fenêtre proposée après deux démarrages ratés et la durée réelle du démarrage n'ont pas été essayés.
- La désinstallation d'un jeu (désinstalleur, Corbeille, Aurelia), la remise à zéro, la désinstallation et la réinstallation d'Omni n'ont été essayées qu'avec de faux programmes dans les tests, jamais sur un vrai Windows ou Linux. Essayer d'abord sur un petit jeu.

## Omni Gaming 1.1.2 (détail complet)

**Version de test, pour son auteur (non publiée sur GitHub) : la Roue des choix, le choix de la méthode d'installation, un mode console plus pratique et des corrections.** Construite sur la 1.1.1.

### Roue des choix (demandé)
- La page d'origine (« Mes Roues des Choix », écrite par l'auteur) est gardée et complétée par des fichiers à part : `src/renderer/roue/` (`roue.html`, `omni-pre.js`, `omni.js`, `omni.css`, `lang-en-roue.js`).
- Elle tourne dans un cadre isolé, servi par un protocole réservé (`omni-roue://`) qui ne donne que les fichiers prévus ; la page ne peut ouvrir aucune connexion. L'ancien système de mise à jour est retiré.
- Centre : logo Omni fixe et satellite en rotation. Soirée appliquée tout de suite. Sons adoucis. Image à partager en 1920 × 1080. Texte « Résultat : » retiré. Thème « Comme Omni Gaming » par défaut.
- Manette : en mode console, A tourne, X soirée, Y style, LB / RB mode, LT / RT change de roue, B revient ; les choix se modifient au bureau.
- Fichiers dans `Documents\Omni\Roue Des choix` : `BackUp` (une copie par jour nommée AAAA-MM-JJ, 50 au plus), `Sauvegarde`, `Importation`. Un enregistrement n'écrase jamais un fichier existant.
- Traduction anglaise de la roue vérifiée par `scripts/roue-textes.js`.

### Installation
- La fiche passe à « installé » toute seule : les installations demandées sont surveillées (`core/service-watch.js`), y compris après un redémarrage d'Omni (sept jours au plus pour un téléchargement pas encore retrouvé).
- Windows : quand plusieurs méthodes sont possibles, une fenêtre demande laquelle (Omni, Heroic, Steam, Aurelia). La version d'Heroic installée est détectée. Sous Linux, rien ne change (Steam ou Heroic).
- Raccourci sur le Bureau pour un jeu installé (Windows et Linux) ; la case à l'installation crée le raccourci quand le jeu est là.

### Mode console
- Cinq sections en haut ; les réglages sortent du tour LB / RB.
- Curseur à la manette (R3, et pavé tactile Sony sous Windows). Sons enregistrés de style PS5 (fichiers OGG fournis par l'auteur).
- Écrans montrés dans le menu du bas ; **Écran principal** (désactivé au départ) suit l'écran d'Omni, l'ancien est retenu et remis à la demande ou si l'écran choisi disparaît. Windows : fonctions système ; Linux : `kscreen-doctor` (KDE) ou `xrandr` (X11).
- Écran de veille : le logo reprend le dessin de la transition, avec le satellite en orbite.
- **Forcer la fermeture** sur l'accueil ; défilement gardé après un réglage ; plus de fond d'accueil derrière les autres pages ; surbrillance aux couleurs du thème.

### Autres
- Thèmes du bureau (`theme`) et de la console (`consoleTheme`) séparés, changement en fondu.
- Économie d'énergie : activée, désactivée, ou automatique à 20 % ou moins sur batterie.
- Synchronisation silencieuse après la fermeture d'un jeu lancé depuis Omni (réglage dans Options › Général).
- Chat Steam : seules les formes exactes des liens de jeu sont ouvertes, et seulement depuis la page du chat.
- Discord et Element : une page hors de l'écran n'est plus fermée tant qu'un micro est ouvert (appel silencieux). Omni ne lit qu'un oui ou un non.
- Page Aide, README et liste des licences (polices de la roue) mis à jour.

### Pas encore fait (demandé, pour plus tard)
- Gestionnaire de téléchargements complet, retour à une version précédente des outils, notifications de messages, Proton, installation directe par Omni sous Linux.

### Ce qui n'a pas pu être vérifié
- Rien n'a été essayé dans le vrai Electron : en particulier le protocole de la roue, la mémoire des roues d'un démarrage à l'autre et la manette dans le cadre de la roue.
- Pas de vraie manette, de pavé tactile, de batterie ni de second écran : curseur, écran principal et économie d'énergie sont testés par simulation.
- Heroic sous Windows (lecture de sa version, forme des liens avant la 2.9, installation), les invitations du chat Steam et les raccourcis du Bureau n'ont pas été essayés sur un vrai système.

## Omni Gaming 1.1.1 (détail complet)

**Version de test, pour son auteur (non publiée sur GitHub) : installer les jeux Epic, GOG, Amazon et Steam depuis Omni Gaming, écran de veille du mode console, correctifs.** Construite sur la 1.1.0 (Linux). Windows et Linux partagent le même numéro. Aucun jeu et aucun réglage n'est modifié ; les réglages ajoutés ont une valeur par défaut.

### Installer les jeux Epic, GOG et Amazon depuis Omni Gaming (Windows)
- **Fenêtre « Installer »** : pour un jeu Epic, GOG ou Amazon non installé, si Windows est utilisé, que l'outil du magasin est présent et que le compte est connecté, la fenêtre propose les disques (le plus libre est présélectionné, un disque trop petit est refusé quand la taille est connue). Sinon, l'ancien comportement (ouvrir le launcher) reste, avec une phrase qui explique ce qui manque.
- **Dossier** : `<disque>\Omni Games\Epic`, `\GOG` ou `\Amazon`. Le dossier est composé par Omni Gaming à partir de l'identifiant du disque cliqué ; l'interface n'envoie jamais de chemin.
- **Epic** : `legendary install` (déjà présent dans le code depuis la 0.5 mais débranché depuis la 0.18). **GOG** : `gogdl info` (taille, langues, nom du dossier) puis `gogdl download --platform windows --skip-dlcs`, la langue d'Omni si le jeu la propose (sinon l'anglais) ; le fichier à lancer est lu dans `goggame-<numéro>.info` (toujours dans le dossier du jeu). **Amazon** : `nile install --path <dossier>`, lancement par `nile launch`.
- **File d'attente** : un téléchargement à la fois, annulation (sous Windows, tout l'arbre de processus est arrêté), reprise automatique en relançant « Installer », arrêt propre à la fermeture d'Omni Gaming.
- **Panneau Téléchargements** (bureau ; en console il est affiché sans boutons) : avancement des installations d'Omni Gaming et, en lecture seule, des téléchargements Steam. Sans pourcentage fourni par l'outil, la taille du dossier sert de secours.
- **Désinstallation** : Epic par Legendary (déjà présent), Amazon par Nile, GOG en supprimant le dossier, seulement s'il est dans `<disque>\Omni Games\GOG\<jeu>` ; ailleurs, Omni Gaming explique et ne supprime rien.
- **Synchronisation** : un jeu GOG ou Amazon installé par Omni Gaming reste « installé » tant que son dossier existe (avant, le scan des autres launchers l'aurait remis à « à installer »).
- Menu de l'icône près de l'horloge : le message « Omni Gaming reste actif » n'avait pas de traduction anglaise.

### Télécharger les jeux Steam depuis Omni Gaming grâce à Aurelia (Windows)
Aurelia (`Drackrath/Aurelia`) est le client Steam « sans fenêtre » utilisé par Heroic 3.0. Le client Steam doit rester installé : lancement, overlay, amis et invitations restent ceux de Steam.
- **Aurelia** (`Drackrath/Aurelia`, GPL-3.0-or-later, version validée 0.6.2) est un nouvel outil géré comme Legendary, gogdl et Nile : téléchargé depuis les publications GitHub, empreinte vérifiée, fichier Windows seulement. Sa connexion et ses fichiers sont isolés dans le dossier de l'application (`AURELIA_CONFIG_DIR`), séparés de ceux de Steam et de la liste des jeux.
- **Connexion** (page Connexion, ligne Steam, bloc « Télécharger les jeux Steam dans Omni Gaming ») : QR code dessiné par Omni Gaming à partir de l'adresse `s.team` donnée par Aurelia (seules les adresses https de `s.team` sont acceptées), à scanner avec l'application Steam Mobile ; de secours, la fenêtre noire d'Aurelia où la personne tape elle-même ses identifiants. Omni Gaming ne voit jamais de mot de passe, de code ni de jeton (la variable `AURELIA_PASSWORD` n'est jamais transmise).
- **Fenêtre « Installer »** pour un jeu Steam : seuls les disques qui ont déjà une bibliothèque Steam sont proposés (les autres disent comment en ajouter une dans Steam › Paramètres › Stockage) ; la taille exacte vient de `aurelia install --dry-run`. Le téléchargement est `aurelia install <numéro> --library <bibliothèque>` ; Omni Gaming ne modifie jamais lui-même les fichiers de Steam.
- **Fin du téléchargement** : Omni Gaming vérifie que `appmanifest_<numéro>.acf` (état « installé ») est écrit, puis relit les jeux installés de Steam. Si Steam ne montre pas encore le jeu, un avertissement le dit ; l'option **Redémarrer Steam après un téléchargement** (désactivée par défaut) ajoute `--restart-steam`.
- **Annulation** : `aurelia install stop <numéro>` puis arrêt du programme lancé. À la fermeture d'Omni Gaming, l'arrière-plan d'Aurelia est arrêté (`daemon stop`) s'il a servi.
- **Inchangé** : lancement (`steam://rungameid`), désinstallation (`steam://uninstall`) et jeux de la Steam Famille (client Steam). Sans connexion Aurelia, « Installer » ouvre Steam comme avant (la phrase d'aide n'est donnée qu'une fois par session).
- **Page « Téléchargements »** (bureau) : en cours (Omni Gaming, avec « Annuler le téléchargement », puis le client Steam en lecture seule, sans doublon), terminés depuis le lancement (avec « Voir le jeu » et « Effacer la liste »), pastille du nombre en cours dans le menu. Le petit panneau du coin est caché sur cette page.
- **Mode console** (demandé) : entrée « Téléchargements » dans le menu du bas, juste après « Boutique » ; la page est la même que celle du bureau, manœuvrable à la manette et au clavier (le focus reste sur le même bouton quand l'avancement bouge). `console.css` est inchangé.
- **QR code** : encodeur écrit pour l'occasion (`src/shared/qr.js`, versions 1 à 15, correction d'erreur L et M), relu avec succès par un lecteur de QR externe (OpenCV) sur 181 cas.

### Écran de veille du mode console (demandé)
- **Réglage** : **Options → Mode console → Écran de veille** : jamais, 1, 5, 15 ou 30 minutes (15 par défaut, clé `consoleSaver`, valeurs inconnues ramenées à 15). Un bouton **Voir l'écran de veille** le montre tout de suite, même au bureau.
- **Aspect** : fond sombre, vrai logo d'Omni (le symbole de l'application, pas une copie) qui respire doucement, heure et date dans la langue d'Omni, étoiles discrètes, consigne affichée seulement quelques secondes de temps en temps. L'ensemble dérive lentement (deux durées différentes) pour ne jamais rester au même endroit : protection des écrans OLED. Fichiers : `src/shared/veille.js`, `src/renderer/veille.css`. Seuls `transform` et `opacity` sont animés (aucun flou ni aucune ombre animés).
- **Réveil** : bouton de manette, touche, clic, doigt, molette ou vrai mouvement de souris (8 pixels). Le premier geste est avalé : il ne valide rien dessous. Pendant la veille (et 0,45 s après), la manette de la console est mise de côté avec la garde déjà utilisée par la transition entre les modes (classe `mt-busy`) ; le clavier et la souris sont interceptés avant la console.
- **Jamais** pendant un jeu, fenêtre pas devant, transition entre les modes, écran de bienvenue, ni sur une page web intégrée (Boutiques, Social, Discord : leur fenêtre native se poserait par-dessus). Le temps passé dans ces cas ne compte pas. Un jeu qui se lance coupe l'écran de veille.
- **Mode économie** automatique (sur batterie, « Réduire les animations » d'Omni, ou demande du système) : plus d'étoiles ni de respiration, dérive plus lente.
- `console.js` et `console.css` sont inchangés (verrou `test/console-lock.js` intact) : la veille vit dans ses propres fichiers.

### Maquettes de la Roue des choix (hors programme)
Trois maquettes interactives (fichier HTML séparé, non inclus dans l'application) pour valider avant l'intégration : A (roue au centre), B (roue + liste des choix), C (console, télé). Logo Omni fixe au centre avec satellite en rotation, boutons réduits, mode Soirée appliqué tout de suite, thèmes et palettes homogènes, image de partage, clavier et manette.

### Correctifs
- **Connexion Steam par QR code** : le programme était lancé avec une entrée standard fermée (code 84 « connexion échouée ») ; elle reste ouverte et l'annulation envoie `cancel`. L'état du compte est lu même si la réponse tient sur plusieurs lignes (cause probable de la « fenêtre noire » qui restait sans effet) ; le code 77 (« pas connecté ») n'est plus un avertissement. Après « Ouvrir la fenêtre d'Aurelia », Omni vérifie toutes les 5 secondes pendant 5 minutes.
- **Écran de bienvenue** : sur une version de test, il revient une fois après la mise à jour (clé `testSeen`) ; les versions publiques gardent leur comportement. Le bloc « Télécharger les jeux Steam » y figure.
- **Vérification des outils** : quand GitHub répond 403 ou 429, les requêtes sont suspendues (au plus 1 heure) avec une seule ligne au journal.
- **Electron (mise à jour du moteur)** : message précis quand npm échoue ; si le paquet est posé mais que `path.txt` manque, `install.js` du moteur est lancé puis revérifié.
- **Boutiques intégrées** : les fenêtres de paiement (nouvelle fenêtre demandée par la page) s'ouvrent dans une vraie fenêtre (https seulement, trois au plus, sans accès au programme). Discord et Element : interrupteur **Rester ouvert** (désactivé : la page se ferme après 10 minutes hors de l'écran, sauf si du son est détecté).
- **itch.io** : bouton **Me connecter sur itch.io** ; **Ouvrir mes clés API** et le lien de licence étaient refusés (« Lien non autorisé »). Un test vérifie que chaque lien ouvert par l'interface est autorisé.
- **Succès Steam** : lecture suspendue 24 h quand la clé API manque (erreur 400 répétée) ; message `appinfo.vdf` d'un dossier absent journalisé une fois par dossier.
- **Journal** : une ligne par événement `HH:MM:SS | [INFO] | Source | message`, en-tête à la création du fichier, titre de chaque jour et résumé à son changement ; l'ordre est chronologique (le plus récent en bas). Les anciens journaux sont gardés.
- **Linux, Heroic** : le message dit d'abord de cliquer sur « Oui » puis « Installer » dans Heroic, et précise que Heroic lance lui-même le téléchargement (Omni Gaming ne peut pas le faire à sa place).

### Vérifié
- 25 tests automatiques nouveaux (`test/v102-steam.test.js`) : lecture de ce qu'écrit Aurelia (connexion, `account`, `--dry-run`, `install list`), refus des adresses et chemins invalides, commandes exactes (jamais de mot de passe, de shell ni de commande en texte), QR successifs, annulation, programme détaché, fin vérifiée par l'appmanifest, installation de bout en bout avec un faux Aurelia, disque sans bibliothèque Steam, Steam Famille, désinstallation et lancement inchangés, QR code (matrice de référence).
- Interface essayée dans un navigateur de test (français et anglais) : fenêtre « Installer » Steam, QR code, états de la connexion, case « Redémarrer Steam », page « Téléchargements » (avancement sans redessin, annulation, terminés, « Voir le jeu », effacement), entrée du menu console et page à la manette / au clavier.
- Un défaut trouvé et corrigé par les tests : le contrôle du chemin de bibliothèque normalisait le texte avant de chercher « .. » (donc ne voyait rien).
- 26 tests automatiques nouveaux (`test/v101-install.test.js`) : lecture de l'avancement, arguments exacts des commandes (jamais de mot de passe, de code ni de shell), refus des identifiants et chemins invalides, file d'attente, annulation, messages d'échec, installation de bout en bout avec de faux outils (GOG, Amazon, Epic), sécurité de la désinstallation, câblage.
- Interface essayée dans un navigateur de test : fenêtre disque (présélection, disque trop petit refusé, annulation), panneau (pourcentage, sans pourcentage, attente, terminé, erreur, fermeture, annulation), français et anglais.
- Les commandes de `gogdl` et `Nile` ont été relues dans leur code source officiel.
- Écran de veille essayé dans un navigateur de test avec une horloge simulée (40 vérifications) : délai, réveil par touche, manette et souris, geste de réveil avalé (aucun jeu lancé, aucune fenêtre ouverte), manette rendue après, réglage « jamais », jeu en cours, page web intégrée, fenêtre pas devant, mode économie, animations limitées à `transform` et `opacity`, aperçu depuis les Options au bureau. Tests automatiques : `test/v111-veille.test.js`.
- Nouveaux tests : `test/v111-bienvenue.test.js`, `test/v111-liens.test.js`, `test/v111-journal.test.js`, et ajouts à `test/tools.test.js`, `test/v102-steam.test.js`, `test/electronupdate.test.js`, `test/shop-view.test.js`.

### Ce qui n'a pas pu être vérifié
- Aucun vrai téléchargement, aucun vrai compte Steam (l'environnement n'a pas Internet).
- Aurelia 0.6.2 : le format exact de ses lignes de progression et de `account --json` n'a pas pu être relu (les formats de `login --qr --json`, `install list --json` et `--dry-run --json` viennent de sa documentation, parfois plus ancienne) ; la lecture est tolérante et `install list` sert de secours.
- Connexion par QR code : le texte « Scanner un code QR (dans Steam Guard) » de l'application Steam Mobile n'a pas pu être vérifié.
- Steam prend-il en compte le jeu pendant qu'il est ouvert, ou faut-il l'option `--restart-steam` ? Une bibliothèque donnée à `--library` doit déjà être connue de Steam (comportement avec une bibliothèque inconnue non vérifié).
- Reprise automatique d'un téléchargement interrompu (liste d'attente d'Aurelia) et effet exact de `daemon stop`.
- Fenêtre de secours : l'ouverture de la fenêtre noire (guillemets de `cmd /k`) n'a pas été essayée sous Windows.
- Pas de vrai Windows, ni de manette. Pas d'invitation entre amis essayée : c'est Steam qui la gère, si le jeu est bien vu comme installé.
- Aucun vrai téléchargement, aucun vrai compte (l'environnement n'a pas Internet).
- Nile : le format exact de sa progression n'a pas pu être lu ; la lecture est tolérante et le suivi du dossier sert de secours. Une confirmation éventuelle posée par `nile uninstall` n'est pas gérée.
- gogdl : comportement si la langue demandée n'existe pas ; installation des dépendances (Visual C++, DirectX) non faite ; `goggame-<numéro>.info` supposé présent dans le dossier du jeu.
- Pas de vrai Windows (le taskkill de l'annulation, les chemins), ni de manette.
- Steam : inchangé (installation par le client Steam) ; la fenêtre de confirmation de Steam peut encore s'afficher.
- Rien n'a été lancé dans le vrai Electron 45 : l'écran de veille, les fenêtres de paiement des boutiques et la préparation d'Electron sont vérifiés par des simulations. La lecture de la manette pendant la veille (réveil, boutons avalés) a été essayée avec une fausse manette.
- Le niveau de batterie (mode économie) dépend de ce que Chromium annonce sur chaque ordinateur.
- Le bon fonctionnement des fenêtres de paiement n'a pas été essayé avec une vraie boutique ; l'anglais des nouveaux textes n'a pas été relu par un anglophone.

## Omni Gaming 1.1.0 (détail complet)

**Au programme : Heroic pour installer sous Linux · Faugus Launcher et Lutris pour EA et Battle.net · Panorama qui garde sa place.** Petit correctif de la 1.0.0. Windows et Linux ont le même numéro de version. Aucun jeu et aucun réglage n'est touché.

### Télécharger
| Système | Fichier | Remarque |
|---|---|---|
| Windows 10 / 11 | `OmniGaming-1.1.0-installateur.exe` | Installateur (mise à jour automatique ensuite) |
| Linux (AppImage) | `OmniGaming-1.1.0-x86_64.AppImage` | Fabriquée par GitHub avec la version Windows |

### Linux : « Installer » ouvre Heroic
- Avant : « Installer » sur un jeu GOG, Epic ou Amazon envoyait le lien du launcher officiel (`goggalaxy://`, `com.epicgames.launcher://`, `amazon-games://`). Ces programmes n'existent pas sous Linux : rien ne s'ouvrait.
- Maintenant : Omni Gaming ouvre Heroic avec `heroic://launch?appName=<identifiant>&runner=<legendary|gog|nile>`. D'après le code de Heroic, ce lien lance le jeu s'il est installé et, sinon, propose de l'installer. Il n'existe pas de lien « installer » à part chez Heroic.
- Heroic est cherché dans le `PATH` et les dossiers habituels (`/usr/bin`, `/run/current-system/sw/bin` pour NixOS, `~/.nix-profile/bin`, `~/.local/bin`…), puis en Flatpak (`flatpak run com.heroicgameslauncher.hgl`). S'il est introuvable, le lien est confié au système ; si rien ne répond, un message explique d'installer Heroic.
- **Mettre à jour** (jeu installé) ouvre Heroic seul, sans lien : Heroic n'a pas de lien de mise à jour.
- Le programme est lancé par une liste d'arguments (jamais par un shell) et avec un environnement nettoyé : les dossiers de l'AppImage (`APPDIR` dans `PATH`, `LD_LIBRARY_PATH`, `XDG_DATA_DIRS`…) ne sont pas transmis. Rien ne change sous Windows ni pour Steam et EA.

### Linux : Faugus Launcher (EA, Battle.net…)
- Lecture de `games.json` : `~/.local/share/faugus-launcher/` (versions récentes), `~/.config/faugus-launcher/` (anciennes versions), et les mêmes dossiers sous `~/.var/app/io.github.Faugus.faugus-launcher/{data,config}/` (Flatpak). `XDG_DATA_HOME` et `XDG_CONFIG_HOME` sont respectés. Lecture seule.
- Un jeu de Faugus est relié à la bibliothèque par son **titre** (aucune boutique n'est notée dans `games.json`), jamais à une source Steam. Il passe à « installé » ; son dossier est le dossier du `.exe` ajouté dans Faugus.
- Lancement avec **Jouer** : `faugus-launcher --game <identifiant>` (identifiant = champ `gameid` de `games.json`, caractères sûrs seulement, jamais de `-` au début). En Flatpak : `flatpak run io.github.Faugus.faugus-launcher --game <identifiant>`.
- Un jeu sans `gameid` (ancienne version de Faugus) est signalé dans le rapport de détection mais ne peut pas être lancé par Omni Gaming.
- Les raccourcis de launchers ajoutés dans Faugus (« Battle.net », « EA app »…) ne correspondent à aucun jeu : ils apparaissent seulement dans « Installé dans Faugus mais pas dans ta bibliothèque ».

### Linux : Lutris et bouton « Jouer »
- Lutris : les services `battlenet`, `egs` (Epic) et `itchio` sont reconnus en plus de `gog`, `ea_app`, `ubisoft` et `amazon`.
- Le bouton **Jouer** (bureau et console) dépendait d'un lien de lancement du launcher d'origine ; EA et Battle.net n'en ont pas, donc un jeu EA vu par Lutris était « installé » sans bouton. Un jeu vu par Heroic, Lutris ou Faugus se lance maintenant par son propre lien.
- Un jeu vu par plusieurs programmes pendant la même synchronisation garde le premier (Heroic, Lutris, Faugus) ; avant, le dernier écrasait les autres. Un jeu qui n'a plus de lien utilisable perd l'ancien.
- Étape de synchronisation renommée « Heroic, Lutris et Faugus (Linux) ».

### Panorama : la liste garde sa place
- La liste de gauche du Panorama (style Studio) défile seule : revenir d'une fiche la recréait en haut. Sa position est maintenant retenue en quittant la bibliothèque et rétablie au retour par le bouton **Bibliothèque** de la fiche. Arriver depuis une autre page repart du haut, comme avant.
- Vérifié en navigateur de test : liste défilée à 1800 px, fiche ouverte, retour → 1800 px ; deux allers-retours de suite → 900 px. Le même essai avant la correction revenait à 0 px.

### Tests
- 28 tests automatiques nouveaux (`test/v110-linux.test.js`) : liens Heroic, environnement nettoyé, recherche de Heroic et Faugus (natif, Flatpak), installation et mise à jour, Windows inchangé, lecture de `games.json`, relation par titre, lancement, Lutris, bouton Jouer.
- Le mode console n'a pas changé (même fichiers) : l'installation et le lancement passent par la même fonction du service que le bureau.

### Ce qui n'a pas pu être vérifié
- Aucun Heroic, Faugus Launcher ou Lutris réel n'était disponible : les liens et commandes viennent du code source de ces programmes. `faugus-launcher --game <identifiant>` en particulier n'a jamais été lancé.
- Heroic demande bien l'installation d'un jeu non installé d'après son code (`protocol.ts`) ; non constaté à l'écran.
- Aucune vraie distribution Linux (CachyOS, Bazzite, Nobara, GLF-OS), pas de Wayland, pas de manette, pas de Windows réel. Le Panorama a été essayé dans un navigateur de test seulement.
- Si Faugus Launcher est installé en AppImage ou dans un dossier hors du `PATH`, il n'est pas retrouvé : le message l'indique.

## Omni Gaming 1.0.0 (détail complet)

**Au programme : deux langues · accueil pas à pas · itch.io · affichages Liste et Détail · mode console enrichi.** Windows et Linux ont le même numéro de version. Aucun jeu et aucun réglage n'est touché.

### Télécharger
| Système | Fichier | Remarque |
|---|---|---|
| Windows 10 / 11 | `OmniGaming-1.0.0-installateur.exe` | Installateur (mise à jour automatique ensuite) |
| Linux (CachyOS, Bazzite, Nobara, GLF-OS / NixOS…) | `OmniGaming-1.0.0-x86_64.AppImage` | Voir `linux/GUIDE-LINUX-NIXOS.txt` |

### Langues
- **English (United States)** en plus du français, pour tout le bureau et tout le mode console. Boutiques et Social s'ouvrent dans la langue choisie.
- Le texte français sert de clé de traduction (`src/shared/lang-en.js`, 2 317 entrées dont certaines à trous `{}` et à pluriel `{0:|s}`). 428 textes restent volontairement en français : journal technique, rapports de diagnostic, noms de dossiers (« Mes Données », « Sauvegarde jeux »), mots-clés de détection.
- Un test (`test/v100-langues.test.js`) cherche tous les textes français du code : s'il en manque un en anglais, la publication est bloquée.
- La langue d'une installation neuve suit celle du système ; sinon le français.

### Accueil pas à pas
- Écran de bienvenue : langue (sans « passer »), mode bureau ou console (avec « Ouvrir en mode console au démarrage »), connexion des comptes, mises à jour, conseils. Chaque étape suivante peut être passée.
- Affiché une fois à la première installation, et une fois pour les mises à jour depuis la 0.40.3 ou une version plus ancienne.

### itch.io
- Connexion par **clé API** : la clé n'est jamais renvoyée à l'interface, aucun mot de passe n'est lu, rien n'est écrit dans le journal.
- Jeux possédés (API itch.io) ; jeux installés avec l'application itch (Windows : `%APPDATA%\itch\apps` ; Linux : `~/.config/itch/apps`) ; « Jouer » ouvre `itch://games/<id>`.
- Boutique itch.io dans **Boutiques**.

### Bibliothèque
- Affichages **Liste** et **Détail** (colonnes triables ; réglage vérifié au chargement), favoris toujours en premier, filtre **Logiciel** (automatique d'après les genres, ou manuel sur la fiche), place nécessaire et utilisée.
- Onglets de la bibliothèque en mode console : Tous · Installés · Doublons · Logiciel · Steam · Steam Famille · Epic · GOG · Amazon · EA · Battle.net · Ubisoft · Xbox · XIVLauncher · Rockstar · itch.io · Autres.

### Mode console
- Sons : style et **barre de volume** dans le Centre de contrôle (carte « Son » : curseur par pas de 5, molette, flèches, LB / RB, bouton rond pour couper et rétablir le son, touche X de la manette ou D du clavier ; le volume d'avant est retenu, 50 % à défaut). Icônes : trois styles, avec un aperçu des trois dans Options › Mode console. Fond : petites lumières flottantes (interrupteur). Batterie des PC portables. Clavier QWERTY affiché avec l'anglais.

### Autres
- **Ctrl + R** : « Redémarrer Omni ? », relance dans le même mode (sous Linux, depuis le fichier AppImage).
- **Mémoire** : quelques centaines de Mo au repos, jusqu'à environ 2 Go avec les boutiques et le Social ouverts ; un redémarrage la libère.
- **Succès Steam** : plus de va-et-vient entre deux valeurs ; la méthode qui voit le plus de succès est gardée.
- Aide : nouvelles réponses (mémoire, langue, itch.io). Fenêtre « Nouveautés » : seule la version en cours est gardée ; le détail des versions précédentes est dans ce fichier.

### Audit avant la 1.0 : corrections et preuves
Audit complet du code avant la 1.0 (rapport : « Omni Gaming 1.0 – Rapport d'audit »). Chaque point corrigé a un test dans `test/v100-audit.test.js`, `test/v100-volume.test.js` ou `test/shop-view.test.js` ; les mesures de mémoire ont été faites dans un navigateur de test (Chromium sans carte graphique).
- **Sécurité** : clés API Steam et itch.io dans un fichier privé (`prive/cles-api.json` du profil de l'application, droits 0600), migration automatique depuis `reglages.json` ; import d'une sauvegarde : liste des programmes à lancer et double confirmation ; domaine de la boutique affiché dans la barre ; Linux : cause de l'absence de bac à sable écrite dans `~/.local/state/omni-gaming/lanceur.log` ; workflow GitHub : permissions en lecture seule, écriture seulement pour la publication.
- **Bugs** : jaquettes itch.io (politique de sécurité) ; `.bat` / `.cmd` lancés par `cmd.exe` avec refus des caractères dangereux ; échec d'enregistrement après un lancement sans conséquence ; message de continuation ou de redémarrage après une erreur imprévue (trois par session au plus) ; message d'erreur de démarrage traduit ; trois copies `.corrompu` au plus par fichier.
- **Retour après livraison** : bande d'image visible sous la barre du haut du mode console (Bibliothèque, Social, Boutiques) supprimée ; style `.vol-box` des Options conservé (il servait encore). Journal d'un testeur : « isCtrlR is not defined » à chaque touche pressée dans la fenêtre (Ctrl + R et F12 ne marchaient pas, et le message « Une erreur inattendue est survenue » apparaissait en tapant une recherche ou en appuyant sur Impr écran) : les deux fonctions sont maintenant au niveau du fichier `main.js`, avec un test. Une vérification de tout le code (variables non définies) n'a trouvé aucun autre cas.
- **Nettoyage** : règles CSS mortes du mode console, constantes inutilisées, canal interne `detectionReport`.
- **Mémoire** : bibliothèque recyclée (bureau et console) : avec 5 000 jeux défilés, 4 782 éléments de page et 98 images au lieu de 56 136 et 2 460 ; en mode console avec 3 000 jeux : 3 852 éléments et 81 images au lieu de 27 204 et 3 000. La mémoire totale du processus, dans ce navigateur de test, baisse peu (environ 1 033 Mo contre 1 110 Mo) car elle est surtout faite de caches d'images que le système reprend quand il en a besoin : le gain réel sous Windows reste à mesurer. Boutiques et Social fermés après 10 minutes sans affichage. Page Options : 2 056 éléments perdus à chaque visite avant, 0 maintenant (6 103 éléments stables de la 3e à la 24e visite).

### Ce qui n'a pas pu être vérifié
Pas de vrai Windows (dont les fichiers `.bat` et la mémoire réelle), de vrai Linux (dont le lanceur), de vrai Wayland, de vraie manette, de vrai son, de vraie carte graphique (lumières), de vraie batterie, ni de vrai compte ou de vraie application itch : navigateur de test, faux dossiers et tests automatiques seulement. Les dossiers d'installation d'itch autres que ceux par défaut ne sont pas lus. Les textes anglais ont été traduits par Claude : une relecture par un anglophone est conseillée.

## Omni Gaming 0.40.3 (détail complet)

**Au programme : mieux voir les jeux installés · choisir le mode au prochain démarrage · changer d'écran en mode console.** Windows et Linux ont le même numéro de version. Aucun jeu et aucun réglage n'est touché.

### Télécharger
| Système | Fichier | Remarque |
|---|---|---|
| Windows 10 / 11 | `OmniGaming-0.40.3-installateur.exe` | Installateur (mise à jour automatique ensuite) |
| Linux (CachyOS, Bazzite, Nobara, GLF-OS / NixOS…) | `OmniGaming-0.40.3-x86_64.AppImage` | Voir `linux/GUIDE-LINUX-NIXOS.txt` |

Une copie d'Omni Gaming déjà installée trouve cette version toute seule (Options › Outils › « Vérifier les mises à jour »).

### En bref
- **Jeux installés** : recherche sur tous les disques, nouveau launcher Epic, `.exe` choisi à la main = « installé », Heroic et Lutris sous Linux, et un **rapport de détection** à copier-coller pour comprendre pourquoi un jeu manque.
- **Mode console** : « Éteindre » et « Redémarrer » ouvrent **une seule fenêtre à deux grandes cartes** (mode console ou mode bureau au prochain démarrage). Barre d'aide du bas **cliquable** et nouvelle entrée **« Écran »** pour choisir l'écran du mode console.
- **Succès Steam** : la clé API Steam (méthode officielle) est utilisée en premier.
- **Windows** : icône de la barre des tâches mise à jour (nouveau logo). **Linux** : lien stable vers l'AppImage, pour que raccourci, démarrage automatique et épingle ne cassent plus à chaque mise à jour.

### Jeux installés : mieux détectés
Retours de testeurs : un jeu Epic (Tiny Tina's Wonderlands) restait « à installer », et un jeu dont on avait choisi l'`.exe` à la main ne s'ouvrait pas.
- **Nouveau launcher Epic** : Omni Gaming lit aussi `%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl` (en plus des anciennes fiches et de `LauncherInstalled.dat`). Les jeux déjà connus sous un autre identifiant du catalogue Epic gardent le leur : pas de doublon.
- **`.exe` indiqué à la main = jeu installé** (jeux non-Steam). Le dossier du fichier devient le dossier d'installation, et le jeu **se lance avec ce fichier**. Si le fichier disparaît, le jeu repasse à « à installer » (et le journal le dit). La fiche écrit « Installé (chemin indiqué à la main) ».
- **Recherche sur tous les disques** (Windows : chaque lettre de disque, y compris clés USB ; Linux : disques montés dans `/mnt`, `/media`, `/run/media`, vos propres points de montage, `~/Games`, `~/Jeux`). Elle passe **en dernier** à chaque synchronisation et ne fait que **rattraper** ce que les launchers n'ont pas montré. Elle reconnaît les petits fichiers que les launchers laissent dans le dossier d'un jeu : `.egstore` (Epic), `goggame-*.info` (GOG), `__Installer\installerdata.xml` (EA), `fuel.json` (Amazon), `steamapps\appmanifest_*.acf` (Steam), `XboxGames\<jeu>\Content\MicrosoftGame.config` (Xbox).
  - **Lecture seule** : rien n'est écrit, déplacé, supprimé ni lancé ; aucune protection (DRM) n'est touchée.
  - **Aucun jeu n'est ajouté sans toi** : un jeu trouvé mais absent de ta bibliothèque est seulement signalé dans le rapport.
  - Garde-fous : profondeur limitée, uniquement dans les dossiers dont le nom évoque des jeux (`Games`, `Jeux`, `Epic Games`, `SteamLibrary`, `Program Files`…) ; jamais la corbeille, `System Volume Information`, `Windows`, `ProgramData`… ; liens et jonctions non suivis ; **20 secondes au plus par disque** (le rapport dit si un disque a été arrêté).
  - **Options › Outils › « Détection des jeux installés »** : interrupteur « Chercher aussi sur les autres disques » (activé), « Inclure les disques réseau » (désactivé : lents, parfois éteints), liste de **dossiers à examiner en plus**, bouton **« Examiner les disques maintenant »**.
- **Rapport de détection** (bouton « Tester la détection des jeux installés ») : launcher par launcher, ce qui a été lu, retenu, écarté (extension, installation incomplète, sans identifiant…) et pourquoi, puis **d'où vient chaque « installé »** (fiche Steam, nouveau launcher Epic, Legendary, lecture du launcher, disque, Heroic, Lutris, fichier indiqué à la main). Le bouton « Copier le rapport » remplace ton nom d'utilisateur du PC par `<utilisateur>` : tu peux le coller dans un message sans rien dévoiler.
- **Sous Linux** : lecture de **Heroic** (natif `~/.config/heroic` et Flatpak) pour Epic (Legendary), GOG, Amazon (Nile) et les jeux ajoutés à la main, et de **Lutris** (`lutris -o -j`, natif puis Flatpak). Un jeu n'est retenu que si son dossier existe (un disque débranché ne donne pas un jeu « installé »). Un jeu vu par Heroic / Lutris se lance par **leur lien** (`heroic://launch…`, `lutris:rungameid/…`). Steam : les **deux** fichiers `libraryfolders.vdf` sont lus (`steamapps/` et `config/`), `XDG_CONFIG_HOME` et `XDG_DATA_HOME` sont respectés.

### Mode console
- **Éteindre / Redémarrer** : la même fenêtre, **deux grandes cartes** — « Mode console » et « Mode bureau » — pour choisir comment Omni Gaming s'ouvre **au prochain démarrage seulement** ; ton dernier choix est rappelé et la carte du dernier choix est présélectionnée (flèches, manette, souris ; « Annuler » ferme sans rien faire). La ligne « Redémarrer en mode console » disparaît du menu : c'est maintenant une carte de cette fenêtre.
  - Windows : une valeur `RunOnce` (effacée par Windows après la prochaine ouverture de session) lance Omni Gaming avec `--omni-console` ou `--omni-bureau`, puis `shutdown.exe`.
  - Linux : `systemctl poweroff` / `systemctl reboot` et un petit fichier de démarrage unique dans `~/.config/autostart/` (retiré dès qu'Omni démarre, ou tout de suite si l'extinction échoue).
  - Dans les deux cas, un fichier daté (valable 3 jours) sert de filet si le drapeau se perd ; si Omni Gaming est déjà ouvert quand le drapeau arrive, la fenêtre prend le mode demandé. Le journal note « demandé par le redémarrage : oui / non ».
- **Barre d'aide du bas cliquable** : A, B, X, Y, LB / RB, LT… réagissent à la souris, même quand on joue à la manette (LT / RT et LB / RB : la moitié gauche ou droite de l'indication). Les indications de stick (déplacement, défilement) ne sont pas cliquables.
- **« Écran »** (menu du bas, seulement s'il y a au moins deux écrans) : liste (numéro, nom, résolution, fréquence, « Principal », « Intégré », « Ici »), clavier / manette / souris comme la fenêtre d'extinction. Après le déplacement : **« Garder cet écran ? »** avec retour automatique à l'écran d'avant au bout de **10 secondes**. L'écran choisi est retenu : Omni Gaming s'y ouvre en mode console. S'il n'est plus branché, Omni Gaming s'ouvre comme avant.
  - Windows : sortie du plein écran, déplacement, retour en plein écran.
  - **Linux / Wayland** : un programme ne peut pas déplacer sa fenêtre. Omni Gaming propose de **repasser en mode bureau**, de déplacer la fenêtre à la main, puis de revenir en mode console (ou de lancer Omni avec `OMNI_X11=1` pour que le déplacement marche tout seul).
  - Pendant une partie, Omni Gaming reste affiché s'il est sur un écran secondaire (règle de la 0.38.2 : le jeu s'ouvre sur l'écran principal).

### Succès Steam
- Si une **clé API Steam** est renseignée (Options › Connexion › « Réglages avancés de Steam »), Omni Gaming l'utilise **d'abord** : c'est la méthode officielle de Steam (`ISteamUserStats/GetPlayerAchievements`). Si le profil est privé, ou si Steam refuse la clé, le message le dit clairement (et la clé n'apparaît jamais dans le journal). Sans clé, ou si elle ne donne rien, l'ancienne méthode (jeton de session, page de la communauté) sert de secours ; sans connexion ni clé, la fiche suggère d'ajouter une clé API.
- Le « Test de lecture des succès » indique quelle méthode a été essayée.

### Windows : icône et raccourcis
- Omni Gaming dit à Windows, pour sa fenêtre, quelle **icône** et quelle **commande de relance** utiliser (identité `fr.omnigaming.app`, icône intégrée au programme) : la barre des tâches montre le nouveau logo même quand Windows garde en mémoire l'ancien. Omni Gaming ne vide **jamais** le cache d'icônes de Windows.
- L'installateur **recrée toujours le raccourci du Bureau** (`createDesktopShortcut: always`).
- Si une icône épinglée **avant** la mise à jour garde l'ancien logo : détache-la puis épingle-la à nouveau, une seule fois.

### Linux : AppImage plus stable
- **Lien stable** `~/.local/share/omni-gaming/OmniGaming.AppImage` (créé sans droits administrateur, remplacé « d'un coup » : il n'existe jamais un instant sans lien ; un vrai fichier du même nom n'est jamais écrasé). Le **raccourci du menu**, le **démarrage automatique** et l'**épingle** de la barre des tâches visent ce lien : une mise à jour ne fait que le rediriger vers la nouvelle version. Si ton épingle date d'avant la 0.40.3, épingle-la à nouveau **une seule fois**.
- Le raccourci du menu n'est **pas réécrit** s'il porte des lignes `X-AppImage-…` (AppImageLauncher ou un outil du même genre y a touché) ; les écritures de fichiers de raccourci et de démarrage automatique sont **atomiques** (fichier provisoire puis renommage).
- Le lien est retiré quand on décoche « Raccourci dans le menu des applications ».

### Aide
- Nouvelles questions fréquentes : clé API et succès, « Un jeu installé n'apparaît pas comme « installé » », « Le logo n'est pas à jour dans la barre des tâches de Windows ». La question sur le menu d'arrêt décrit la nouvelle fenêtre.
- Pop-up « Nouveautés » mis à jour.

### Mise à jour : ce qu'il faut savoir
- Rien à faire pour tes jeux, tes réglages et tes sauvegardes.
- **La première synchronisation après la mise à jour lance la nouvelle recherche sur les disques** (jusqu'à 20 s par disque). Elle se coupe dans Options › Outils.
- Les jeux détectés avant la 0.40.3 n'ont pas d'« origine » notée : lance « Tester la détection » une fois, le rapport les range.
- Linux : épingle à nouveau l'icône de la barre des tâches une fois (voir plus haut).

### Ce qui n'a pas pu être vérifié (honnêtement)
Pas de vrai Windows, de vrai Linux, de vrai Wayland, de vraie manette, de vrai redémarrage ni de vrais écrans multiples ici. Vérifié : plus de 1 100 tests automatiques (avec de faux disques, de faux dossiers personnels Heroic / Lutris / Steam et de faux écrans) et des essais dans un navigateur de test (fenêtres, clavier, souris, décompte de 10 secondes). **À essayer sur de vraies machines** :
- Windows : icône de la barre des tâches après mise à jour ; raccourci du Bureau ; `RunOnce` après un vrai redémarrage ; déplacement vers un second écran (plein écran → déplacement → plein écran) ; recherche sur les disques avec un vrai disque secondaire.
- Linux : fichier de démarrage unique après un vrai redémarrage (KDE Plasma / GLF-OS) ; lien stable et épingle ; Heroic natif et Flatpak ; Lutris ; disques montés ; « Écran » sous X11 et sous Wayland.
- **Heroic** : le format de `legendaryConfig/legendary/installed.json` est confirmé par le code source de Heroic ; ceux de GOG, Amazon (Nile) et des jeux ajoutés à la main ne le sont pas : leur lecture est **tolérante** mais n'a jamais vu un vrai fichier. S'il manque un jeu, le rapport dit ce qui a été lu.
- Succès Steam : la méthode « clé API » n'a pas été essayée sur un vrai profil Steam.

### Choix faits, et ce qui n'est pas dans cette version
- **Pas de Flatpak d'Omni Gaming** pour l'instant (« on fera le Flatpak plus tard ») : l'AppImage reste le format Linux, mises à jour par GitHub.
- La méthode des succès Steam **par jeton, jeu par jeu**, est **gardée en secours** (la retirer aurait changé le comportement de tests existants) ; la clé API passe devant.
- Pas de script NSIS personnalisé : seule l'option `createDesktopShortcut` change.
- Pas de ligne « Prochain démarrage en mode … prévu · Annuler » dans les Options de la console (idée gardée pour plus tard).
- Pas de lecture d'itch.io, ni de clignotement « identifier les écrans ».
- « Changer d'écran » n'apparaît **qu'en mode console** et **qu'avec au moins deux écrans**.
- Aucune modification des protections (DRM) : Omni Gaming lit des fichiers, il n'en modifie aucun.

---

## Omni Gaming 0.40.2

Mot d'ordre : **les Options du mode console**. Windows et Linux ont le même numéro de version (0.40.2). Aucun jeu ni réglage n'est touché.

### Mode console : Connexion · Système · Options
- **Nouvelle présentation commune** aux trois pages : une barre (`‹ Réglages`, les trois sections avec les touches LB / RB, les pastilles de thème), une **liste de catégories à gauche**, les **réglages à droite** (seule la partie de droite défile ; c'est elle que le stick, PgPréc / PgSuiv et la molette font défiler) et, en bas, une **carte « À propos de ce réglage »** qui montre le titre et le texte complet du réglage choisi. En Options, la liste est celle des onglets (Général, Apparence, Accessibilité, Compte, Mode console, Outils, Données, Aide) avec la recherche d'un réglage tout en bas ; en Connexion et en Système, une entrée par carte (Plateformes, Jeux installés ; Écrans, Fluidité, Machine, Stockage).
- **Navigation** : haut / bas dans la liste change de page tout de suite ; droite entre dans les réglages (à l'endroit où on les avait quittés) ; gauche depuis le premier élément d'une ligne revient à la liste ; haut depuis la première ligne monte à la barre. **Retour** (B / Échap) revient d'abord à la liste, puis aux Réglages. **LB / RB** : Connexion → Système → Options, puis le tour des sections continue (Accueil, Bibliothèque…). Une ligne de réglage s'inverse (fond clair, texte sombre) quand elle est choisie, comme les boutons du reste de la console. Les textes « En savoir plus » sont masqués en console : ils s'affichent dans la carte d'aide.
- **Aucune logique de réglage n'a été réécrite** : ce sont les mêmes lignes, interrupteurs et boutons que le bureau, posés dans une autre mise en page (`console.js` construit la « coque », `options.css` la met en forme).

### Quatre thèmes réservés au mode console
- **Sombre PS5**, **Clair PS5**, **Sombre Xbox Series**, **Clair Xbox Series** (Options › Apparence, rangée « Réservés au mode console »). Ils ont leur **propre réglage** (`consoleTheme`) : le thème du bureau (`theme`) n'est jamais modifié, et inversement un thème « normal » choisi en console remplace le thème console. Chaque couleur passe le calcul de contraste de `palette.js` sans correction (texte ≥ 15 : 1, texte d'accent ≥ 5 : 1). La fenêtre démarre déjà à la bonne couleur de fond quand on démarre en console. Mesure de contraste sur l'écran (pixels réels) : 12 thèmes × 3 onglets, au moins 4,8 : 1 partout.

### Pastilles de thème (en haut à droite des réglages de la console)
- Seulement **Noir OLED · Sombre · Clair · Personnalisé**. Si le thème choisi n'est pas l'un des trois premiers (préréglage, thème console, thème personnalisé), **une pastille s'ajoute avant « Personnalisé »**. Avec des thèmes personnalisés, la dernière pastille devient **« Personnalisés ▾ »** et ouvre la **même liste déroulante qu'au bureau**, pilotable à la manette (haut / bas, A pour choisir, B pour fermer) et au clavier.

### Clavier du mode console
- **Les touches suivent la position, pas la lettre** : « LB » est la touche à gauche de Z / W, « RB » la touche E. Sur un clavier **AZERTY** c'est donc **A** et **E**, sur **QWERTY** **Q** et **E**. Avant, c'était toujours Q / E, même sur un clavier AZERTY. **ZQSD ne sert pas à naviguer** (décision prise avec toi : les flèches seulement). D = Détails et F = Favori ne changent pas. L'aide du bas et la barre des réglages écrivent **les lettres réellement gravées** (disposition lue au système si possible, sinon apprise au fil des touches pressées, sinon devinée par la langue).

### Boutons de manette dessinés
- Les symboles ✕ ○ □ △ ≡ dépendaient de la police du PC (d'où les boutons déformés sous Windows). Ils sont maintenant **dessinés en traits** (SVG) : croix, rond, carré, triangle, menu (trois traits, ou « + » pour Nintendo), stick droit, et **LB / RB, L1 / R1, LT / RT, ZL / ZR** en deux petites pastilles. Même rendu dans l'aide du bas, les boutons de la fiche d'un jeu et la barre des réglages. Couleurs Xbox / PlayStation inchangées.

### Mode bureau
- **Page Connexion** plus homogène : cartes « Plateformes » et « Jeux installés sur ce PC » avec leur titre, lignes arrondies, **pastille ronde** aux couleurs de la plateforme, nom, état (**« Connecté » avec un point vert**), boutons à droite. La même page, en verre et en capsules, dans le mode console.
- **Corrigé** : dans Options › Compte, la ligne **« Éléments refusés »** affichait `[object HTMLSpanElement]` au lieu du nombre.

### Retours après la première 0.40.2 (corrigés dans la même version)
- **Espace vide au-dessus de la Bibliothèque et des Collections** (mode console) : la classe `c-opts` posée par les Options n'était jamais retirée, donc après un passage par Options toutes les pages gardaient leurs grandes marges. Chaque changement de page repart maintenant d'une page propre.
- **Le nouveau menu Options remplace entièrement l'ancienne page « Réglages »** (trois tuiles + Apparence). L'entrée Options du menu du bas ouvre directement la nouvelle interface ; **Retour** revient à la page d'où l'on vient (Accueil, Bibliothèque ou Collections). Les actions de l'ancienne page (Manette, Synchroniser, Quitter) restent dans le menu du bas et l'en-tête de la bibliothèque.
- **« À quoi jouer ? », Social et Boutiques** : de vraies pages occupant tout l'écran comme au bureau (`pages.css`, qui ne touche que la console). « À quoi jouer ? » n'est plus une fenêtre ; Social et Boutiques n'ont plus que la barre « Retour » (60 px) au-dessus de la page web, et la barre Boutiques tient sur deux lignes pour que rien ne soit coupé.
- **Accueil** : le nom du jeu n'est plus écrit à côté de la miniature choisie (il est déjà en bas), et le flou du fond passe de 7 à 5 px.
- **Vignettes d'apparence** : même taille partout (aperçu 16/9 + nom + une phrase), plus d'étirement ; le groupe « Réservés au mode console » n'a plus d'étiquette de version.
- **Thèmes du prototype** : Noir OLED (#030407, accent bleu ciel), Océan, Forêt, Braise et Rose reprennent les couleurs et les descriptions du prototype, **au bureau comme en console** ; Sombre PS5 et Clair PS5 aussi (l'accent du Clair PS5 est assombri d'un cheveu, #2360E6 au lieu de #2563EB, pour tenir 4,5 : 1 contre le fond). Les sept passent le calcul de lisibilité sans aucune correction. Les lueurs colorées du fond du prototype ne sont pas reprises. Le thème « Sombre » d'origine (violet) ne change pas.

### Succès Steam (retour d'une testeuse : seuls ceux de Portal étaient synchronisés)
- Cause probable (non confirmée sur son PC) : sans connexion Steam dans Omni il n'y a pas de lecture groupée, et la lecture jeu par jeu ne concernait que les jeux **joués**. Maintenant **tous les jeux Steam jamais lus** sont relus : possédés, installés, Steam Famille. Ordre : changés depuis la dernière lecture, jamais lus mais joués ou installés, puis les autres (par passes de 150 jeux, le journal dit combien en attendent). Un jeu jamais lancé n'est pas relu chaque semaine.
- Après la fermeture d'un jeu Steam, ses succès sont relus **deux fois** : au bout du délai habituel, puis 4 minutes plus tard (Steam met parfois du temps à les enregistrer).
- Si ça ne va toujours pas pour elle : Options › Connexion › « Tester la lecture des succès », puis envoyer le journal.

### Jeux installés sans passer par Omni (Epic)
- Cause **non trouvée avec certitude** (je n'ai ni Windows ni ses fiches Epic). Détection rendue plus tolérante : fiches du launcher avec BOM, fiches « autre catégorie » ou « extension » retenues quand le jeu est déjà dans ta bibliothèque Epic, jeu retrouvé par son numéro de catalogue Epic même si son identifiant diffère, liste `LauncherInstalled.dat` lue comme deuxième avis, une installation incomplète n'est pas comptée. Aucune extension ni aucun outil n'est ajouté à la bibliothèque. Le journal contient maintenant une ligne « Epic : N fiche(s) lue(s)… Fiches non retenues : … » : si le problème revient, c'est elle qu'il faut m'envoyer.
- Les autres launchers (GOG, Ubisoft, EA, Battle.net, Rockstar, Xbox) ont été vérifiés par simulation : un jeu possédé puis trouvé installé (autre identifiant, titre un peu différent) passe bien à « installé », sans doublon.

### Ce qui n'a pas pu être vérifié
- Pas de vrai Windows, de vraie manette ni de vraie télé ici (navigateur de test et tests automatiques seulement) : les boutons dessinés, la navigation à la manette et les couleurs sont vérifiés par simulation. La disposition du clavier a été testée avec un faux plan AZERTY ; sur un vrai clavier, dis-moi ce que l'aide du bas affiche.
- Le prototype HTML était un modèle de mise en page : les lueurs colorées de son fond ne sont pas reprises (seulement ses couleurs de thème, voir plus haut).

## Omni Gaming 0.40.1

Mot d'ordre : **petites retouches**. Windows et Linux ont le même numéro de version (0.40.1). Aucun jeu ni réglage n'est touché.

### Bibliothèque (mode Panorama)
- **Barre de défilement de la liste des jeux** : elle avait une barre « native » (fond clair, très différente du reste) à cause d'une règle CSS `scrollbar-width: thin`, qui désactive le style de barre d'Omni. La règle est retirée : la liste reprend **la même barre que partout** (14 px de zone, fine poignée arrondie, fond transparent, plus claire au survol, couleur d'accent quand on la tient). Vérifié en thème sombre et en thème clair. Un test interdit maintenant toute règle `scrollbar-width` autre que « none » dans les feuilles de style.

### Transition bureau <-> console
- **Le satellite reste sur son axe de rotation** : l'orbite ne se redresse plus (elle ne tournait de 70° que pendant les premiers instants) ; elle garde son inclinaison normale pendant tout le film et seul le satellite, avec sa petite traînée, tourne dessus. La ligne blanche qui apparaît peu à peu, la durée et le son ne changent pas. C'est mon interprétation de « le laisser sur son axe de rotation » : si tu pensais à autre chose, dis-le-moi.

### Documents
- Le **guide Linux** (`linux/GUIDE-LINUX-NIXOS.txt`) parlait encore des trois « essais » de la première version de la 0.40.0 : il est remis à jour (le nouveau style est le seul style) et porte le bon numéro de version.

### Ce qui n'a pas pu être vérifié
- Comme pour la 0.40.0 : pas de vrai Windows ni de vrai Linux ici (captures et tests automatiques seulement). La barre de défilement a été vérifiée dans le navigateur de test (Chromium), pas dans Electron sous Windows : l'apparence doit être la même, dis-moi si ce n'est pas le cas.

## Omni Gaming 0.40.0

Mot d'ordre : **nouvelle interface**. Windows et Linux ont le même numéro de version (0.40.0). Les essais de la première version de cette 0.40.0 sont devenus **le style normal** : l'ancienne interface n'est plus proposée, l'onglet « Essais » a disparu. Aucun jeu ni réglage n'est touché.

### Nouveau logo
- Le carré arrondi est remplacé par l'**anneau** de la transition : un cercle en dégradé (cyan, bleu, violet), une **orbite blanche** inclinée et son **satellite**. Il change partout : barre du haut, transition, écran de lancement du mode console, icône de l'application (Windows `.ico` à 7 tailles, Linux `.png`), fichiers `assets/logo/` (version sombre, claire, symbole seul, icônes 16 à 512 px). Aux petites tailles le dessin est simplifié pour rester lisible (traits plus épais ; de 16 à 32 px : un anneau épais et un point, sans orbite).

### Zip rangé par usage
- La racine ne garde que `Demarrer.bat`, `LISEZ-MOI.txt`, `README.md`, `LICENSE` et `package.json` ; le reste est rangé : `windows/` (Creer-exe.bat, verifier-node.bat, installer-node.ps1, Nettoyer-ancienne-version.bat), `linux/` (demarrer.sh, lancer-appimage.sh, lancer-nixos.sh, construire-appimage.sh, guide Linux), `docs/` (notes de version, captures), `assets/` (logo, scale-method.txt), puis `src/`, `build/`, `scripts/`, `test/`, `.github/`.
- **`windows\Nettoyer-ancienne-version.bat`** : après avoir copié le zip sur ton dépôt, il déplace les anciens fichiers restés à la racine dans `_a-supprimer\` (seulement si le nouveau fichier existe déjà). Il ne supprime rien : tu effaces le dossier quand tu veux. `_a-supprimer/` est ignoré par Git.
- Les scripts `.sh` s'écrivent maintenant `bash linux/demarrer.sh`, etc. (GitHub peut perdre le droit d'exécution des fichiers déplacés : `bash` règle le problème). Les mises à jour automatiques et la fabrication du .exe / de l'AppImage ne changent pas.

### Nouvelle interface (bureau « Studio » et console « PS5 »)
- **L'ancien style n'est plus proposé.** Les réglages `uiStudio`, `uiPs5` et `newTransition` sont supprimés (un ancien fichier de réglages qui les contient est nettoyé sans erreur). Honnêtement : les anciennes **règles CSS** de base (`styles.css`, `mosaique.css`) restent dans les fichiers, car le nouveau style se pose **par-dessus** ; les supprimer demanderait de tout réécrire et risquerait de casser des écrans. Mais l'ancien aspect ne peut plus être choisi ni activé.
- **Bureau « Studio »** (pour ressembler au prototype) : menu en texte seul, une seule barre sous le menu (recherche avec « Ctrl+F », onglets rapides avec leur nombre, nombre de jeux, « Filtres », affichage, « Synchroniser ») ; **mise à l'échelle fluide** : marges, liste, hauteur de la grande image et tailles de texte suivent la largeur et la hauteur de la fenêtre (vérifié de 1024×640 à 3440×1440, thèmes sombre et clair) ; **« À quoi jouer ? » devient une page** (grande carte « Tu hésites sur ta prochaine partie ? » avec une suggestion à droite ; le questionnaire est le même et se fait dans la carte) ; **Collections** en cartes ; **Social passe avant Boutiques** (dans les deux styles) et, dans Studio, les pages **Discord, Element, Chat Steam et les boutiques occupent tout l'espace restant** (la zone web fait environ 735 px de haut en 1600×900, contre 488 avant) ; les filtres (plateformes, tri, genres, catégories, studio, temps de jeu) sont dans un **tiroir** qui se superpose sans faire sauter la page (Échap le referme, un badge compte les filtres choisis, les filtres actifs restent en pastilles) ; en Panorama, une grande fiche au format 16/9 avec dégradé sombre en bas, bouton « Jouer » en pastille ; liste plus aérée ; jaquettes qui se soulèvent au survol ; animations d'entrée courtes qui ne jouent qu'à l'ouverture de la bibliothèque et au changement de jeu. Toutes les données sont celles d'Omni (rien d'inventé).
- **Nouvelle console « PS5 »** (accueil du mode console seulement) : rangée de **tuiles carrées en haut**, la tuile choisie grandit et son titre s'écrit à côté ; **l'image du jeu reste le fond d'écran** (avec un voile en plus en haut pour la lisibilité) ; titre en grand en bas à gauche, bouton « Jouer » **blanc en pastille** ; une **carte de verre** à droite avec dernière partie, temps de jeu et launchers. Clavier et manette inchangés (seule la mise en page change, en CSS ; `console.css` n'a pas bougé, le style vit dans `ps5.css`).
- **Effets du fond** (réglage séparé dans Options › Mode console, **coupé par défaut**) : zoom très lent de l'image (CSS) et 36 petites particules sur un canevas de la moitié de la taille de l'écran, 30 images par seconde ; tout s'arrête dès que la fenêtre est cachée, que les animations sont réduites, pendant la transition, et le canevas est retiré quand le réglage est coupé.
- **Nouvelle transition** entre bureau et console : le **logo garde son animation** (l'anneau se trace, halo, titre « OMNI GAMING » et étiquette « MODE CONSOLE »). Le **satellite tourne autour du logo comme une lune autour de la terre**, avec une **petite traînée** (9 courts arcs qui s'estompent, juste un effet visuel) ; il est un peu plus gros devant l'anneau et plus petit derrière. L'**orbite blanche apparaît peu à peu** pendant ses deux tours et est **complète exactement quand il arrive à sa place finale**. Signature sonore de 3 secondes (Web Audio, volume réglé par « Sons du mode console » : désactivés / faibles / moyens / forts). Le changement de mode se fait quand la scène est cachée ; le logo reste affiché tant que le changement n'est pas fini. **Une touche, un clic ou un bouton de manette la passe** (délai de grâce de 200 ms ; pendant l'animation, la manette et le clavier sont ignorés par l'interface). **Aucune transition** si « Animations réduites » est demandé (système ou Options › Accessibilité) ; durée « Standard » (3 s) ou « Rapide » (1,2 s) ; boutons « Voir la transition » (sans changer de mode) et « Tester le son » : ils sont maintenant dans **Options › Mode console**. L'interrupteur « Animation entre le mode bureau et le mode console » la coupe tout à fait, avec l'ancien voile.
- Dans l'export / import des réglages : `consoleFx`, `transitionSpeed` et la nouvelle `uiScaleConsole` (les trois réglages d'essai supprimés n'y sont plus).

### Retirés, séparés, corrigés (3e passe)
- **« Voir en direct (5 s) » est supprimé**, avec ses boutons et le réglage de l'aperçu côté programme (`previewUiScale`). La **miniature** qui montre chaque taille reste. L'onglet **« Essais »** est supprimé aussi ; ses commandes utiles (durée de la transition, « Voir la transition », « Tester le son », « Effets du fond ») sont dans **Options › Mode console**.
- **Taille de l'interface séparée** : `uiScale` pour le bureau, nouveau `uiScaleConsole` pour la console. Changer l'une ne touche **jamais** l'autre. Au premier démarrage après la mise à jour, la console reprend la taille que tu avais (rien ne change visuellement). Sur le bureau, Options › Apparence montre les deux lignes (« mode bureau » et « mode console ») ; en mode console, tu règles celle de la console.
- **Accessibilité** : la police **OpenDyslexic est maintenant fournie** avec Omni Gaming (`src/assets/fonts/`, polices Regular et Bold **non modifiées**, licence SIL OFL 1.1 jointe, mention dans le README) : elle est enfin **différente de « Lisible »** (Verdana / Tahoma). La règle de sécurité du contenu de la page autorise désormais les polices du programme. **« Ne pas compter sur la couleur » est activé au départ** : les pastilles des lanceurs portent leur lettre (un peu plus grandes en Studio). Si tu l'avais explicitement désactivé, ton choix est gardé.
- **Liste de la bibliothèque (Studio)** : un défaut trouvé pendant les vérifications est corrigé : la liste chargeait **tous** les jeux d'un coup au lieu de 60 par 60 (lent avec une grosse bibliothèque). Elle se charge de nouveau par paquets en défilant ou avec les flèches du clavier.

### Mode console (ce qui était demandé)
- **Barre du haut** : seulement « Accueil » et « Bibliothèque » (avec l'heure et la manette à droite). **Le bouton « Option » en haut à droite est supprimé** : les Options s'ouvrent par le menu du bas (Start / Menu, M, C ou Échap sur l'accueil).
- **Menu du bas, façon « centre de contrôle »** du prototype console V2 : il s'ouvre avec **Start / Menu** de la manette, **M** ou **C** au clavier, et **Échap / B sur l'accueil** (ailleurs, Échap / B revient en arrière comme avant). Une carte d'information (qui suit l'icône choisie) au-dessus d'une barre arrondie d'icônes rondes : **Accueil, Bibliothèque, Collections, Favoris, À quoi jouer ?, Social, Boutique, Options** · **Activité** (synchronisation, téléchargement, bouton « Synchroniser maintenant »), **Manette** (état, choix des icônes), **Son** (volume des sons) · **Arrêt**. Favoris est dans le menu parce qu'il n'est plus dans la barre du haut.
- **Arrêt** ouvre une liste : **Éteindre le système, Redémarrer le système, Redémarrer en mode console, Quitter le mode console, Quitter Omni**. Éteindre et redémarrer demandent toujours une confirmation ; si Omni croit qu'un jeu tourne, la fenêtre habituelle à trois réponses s'affiche pour quitter. Échap / B referme d'abord la liste, puis le menu. Les commandes système sont celles de la 0.30 (rien de changé côté programme).
- **Social et Boutique** s'ouvrent sur **tout l'écran**, avec une barre **« Retour »** à la place de la barre du haut (clic, Échap ou B : retour là où tu étais). Social a maintenant **Discord, Element et Chat Steam** comme au bureau (il n'y a plus de raccourci Discord à part). La manette ne peut pas écrire dans ces pages web : souris et clavier.
- **Boutons homogènes** : Accueil / Bibliothèque (pastilles de verre, la section en cours cerclée de la couleur d'accent), Jouer (pastille d'accent), Favori / Info (ronds de verre) et boutons des fiches reprennent la **matière du menu du bas** : verre translucide, formes arrondies, survol ou sélection = couleurs inversées avec un léger soulèvement. Le style est dans `ps5.css` ; `console.css` n'a pas bougé.
- **Raccourcis du bas** : une capsule de verre centrée. Les touches de la **manette détectée** sont affichées **à ses couleurs** : Xbox (A vert, B rouge, X bleu, Y jaune) et PlayStation (✕ bleu, ○ rouge, □ rose, △ vert) ; Nintendo et le clavier restent neutres (leurs touches n'ont pas de couleur). Même chose dans l'aperçu des icônes de Options › Manette.
- **Accueil** : le flou d'arrière-plan des images est un peu plus doux (de 10 à 7 pixels sur 1920 px de large ; il ne joue que si « Flou d'arrière-plan » est activé).
- **Sons de navigation** : déplacement, onglet, valider et retour sont réaccordés sur les notes de la signature de la transition (sol majeur), en forme d'onde douce (triangle) avec un léger filtre ; « Tester le son » les joue. Même volume qu'avant (réglage « Sons du mode console »).
- `console.js` perd l'ancien « Menu » en feuille ; `console.css` perd ses règles ; les nouveaux styles sont dans `dock.css`. Le verrou de test des empreintes a été mis à jour exprès (voir `test/console-lock.js`) ; la 3e passe ne touche à `console.js` que pour retirer le bouton « Option », colorer les touches et adoucir le flou. Le reste du mode console (accueil, fiches, fond d'écran, navigation L1 / R1) n'a pas bougé.

### Pas fait, et pourquoi
- **Console PS5 : les « cartes d'activité » qui apparaissent en glissant vers le bas et le tiroir de réglages du prototype** ne sont pas repris : l'accueil de la console d'Omni ne défile pas (la manette y navigue d'une tuile à l'autre) et les Réglages d'Omni font déjà ce travail. Le centre de contrôle, lui, est repris (menu du bas). Pas de « musique » ni d'« amis » dans le menu du bas : Omni n'a pas ces fonctions (les amis sont dans Social).
- **Bureau « Studio » : couleurs et thèmes d'Omni gardés** (pas ceux du prototype) ; les pages Options et Connexion gardent leur mise en page (Options a déjà été réorganisée en 0.39).
- **Optimisation de la mémoire / Rust / Tauri** : réponse écrite dans la conversation, aucun code changé. Piste concrète pour une 0.40.x : un outil « Mémoire » dans Options › Système, des pages web (Discord, Element, boutiques) qui s'endorment quand on ne les utilise pas, et des jaquettes qui se déchargent hors de l'écran.

### Ce qui n'a pas pu être vérifié (honnêtement)
- Aucun vrai Windows ni vrai Linux ici : la nouvelle interface a été vérifiée par des captures d'écran (navigateur de test), des tests automatiques (près de mille) et des clics automatisés. **Les sons** (nouveaux sons de navigation, signature de la transition) n'ont pas pu être **écoutés** : seulement vérifiés par calcul (notes, volumes, enchaînement). **La police OpenDyslexic** est vérifiée chargée et différente de « Lisible » dans le navigateur de test, pas sur ton écran. **Le rendu sur tes images de jeux** n'a pas été vu : mes jeux de test n'ont pas de grandes images. **Éteindre / redémarrer le PC** n'a pas été essayé pour de vrai (seulement la confirmation et l'appel de la commande), ni les vraies pages Discord / Element / Chat Steam / boutiques dans le mode console. **Manette** : vérifiée avec une manette simulée seulement ; les **couleurs des touches** suivent la famille détectée (Xbox / PlayStation) et n'ont pas été vues sur une vraie manette. Quand on clique dans une page web du mode console, le clavier va à la page : pour revenir, clique sur « Retour ».
- La mémoire et la fluidité réelles (surtout avec les effets du fond allumés et la transition) restent à mesurer chez toi ; les particules sont limitées exprès (36 points, 30 images par seconde, petit canevas).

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
