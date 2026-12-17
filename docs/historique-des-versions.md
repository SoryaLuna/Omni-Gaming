# Historique détaillé des versions

Ce fichier garde le détail de chaque version (le texte court affiché sur la page GitHub d'une version est dans `notes-de-version.md`).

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
