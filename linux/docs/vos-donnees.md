# Ce qu'Omni fait avec vos données

## Ce qui reste sur le PC

| Donnée | Emplacement |
|---|---|
| Bibliothèque, réglages, journal | `Documents/Omni/Mes Données` |
| Connexions aux comptes (jetons, cookies) et clés d'API Steam / itch.io | dossier de l'application (`%APPDATA%` sous Windows, `~/.config` sous Linux) |
| Historique des parties, liste de souhaits, notifications | `Documents/Omni/Mes Données/complements.json` |
| Collection de cartes | `Documents/Omni/Mes Données/collection-cartes.json` |
| Sauvegardes de jeux | `Documents/Omni/Sauvegarde jeux` |
| Copies de secours des sauvegardes en ligne (Epic et GOG), les 5 plus récentes par jeu | `Documents/Omni/Sauvegardes en ligne` |
| Radios gardées en favoris | avec les réglages (`Documents/Omni/Mes Données`) ; sur Android, sur le téléphone |
| Lecture : sites ajoutés, lectures en cours, couvertures | `Documents/Omni/Mes Données/Lectures` ; les connexions aux sites de lecture restent dans le dossier de l'application |
| Livres ajoutés (copie de chaque fichier), marque-pages | `Documents/Omni/Mes Données/Livres` |
| Choix du dernier premier démarrage (sans compte ni mot de passe) | `pc-choix.json` dans le dossier de l'application |
| Multimédia : plateformes affichées, réglages, logos, antipub | dossier de l'application (`multimedia.json` et `multimedia`) |
| Multimédia : connexions (Netflix, Spotify…) | un profil de navigateur à part, dans le dossier de l'application (`multimedia`) ; avec un navigateur Flatpak, `~/.var/app/<navigateur>/config/omni-multimedia`. Seul le navigateur lit ces connexions |
| Certificats de sécurité de l'ordinateur (copie faite seulement si un outil de téléchargement en a besoin : antivirus ou réseau d'entreprise) | `certificats.pem` dans le dossier de l'application ; ils sont publics |
| Réglages partagés (seulement si un dossier est choisi) | `omni-synchro.zip` dans ce dossier : préférences, favoris, notes, suivi, catégories ; ni connexions, ni clés, ni chemins des jeux |
| Lien avec Steam (seulement sur demande) | une entrée dans `userdata/<compte>/config/shortcuts.vdf` de Steam, avec une copie `.omni-bak` |
| Jeux téléchargés par Omni | dossier `Omni Games` sur le disque choisi |
| Raccourci de la version zip (Windows) | « Omni (zip) » dans le menu Démarrer : il donne son icône à la barre des tâches |
| Raccourcis de la version installée (Windows) | « Omni » dans le menu Démarrer (créé s'il manque) ; ceux du bureau et de la barre des tâches, s'ils existent, reçoivent le logo d'Omni ; les vieux raccourcis laissés par les versions zip (même identifiant, cible `electron.exe`) sont retirés ou réparés |

Les jetons et les clés ne sont pas chiffrés par Omni : ils sont protégés par la session Windows ou Linux.
Une sauvegarde exportée peut contenir les connexions si cette case est cochée : à garder pour soi.

Sous Linux, Omni lit aussi les informations du PC (distribution, modèle, carte graphique, disques) pour la page Système : elles restent sur le PC.

Omni lit aussi, sans les modifier, les captures d'écran (Steam, barre de jeu Windows, dossier choisi) et, à la demande, la liste des jeux de Heroic ou de GOG Galaxy. Ces informations restent sur le PC.

**Chercher les anciens dossiers** (**Options → Sauvegardes et données**) copie le dossier d'une ancienne version vers « Omni » ; l'ancien n'est pas supprimé.
Un launcher décoché dans la recherche des jeux : ses jeux sont mis de côté dans la bibliothèque (rien n'est effacé) et son compte est déconnecté après confirmation.

## Avec le téléphone (application Android)

La fenêtre **Téléphone** ouvre un petit serveur sur le réseau de la maison, seulement tant qu'elle est affichée. La clé, neuve à chaque ouverture, n'est que dans le QR code, et tout est chiffré avec elle.
Le PC envoie la liste des jeux (avec leurs jaquettes), les collections, les roues, les cartes, les plateformes **Multimédia** et les lectures. Le téléphone renvoie les cartes, les roues et les lectures. Les livres cochés passent dans les deux sens, et les choix d'un premier démarrage peuvent être envoyés au téléphone. Tu choisis ce qui passe. Aucun compte, mot de passe, jeton ni chemin du PC ne part.
Deux appareils Android peuvent s'échanger de la même façon : l'un montre un QR code, l'autre le scanne ; le petit serveur ne vit que le temps de la fenêtre, sur le réseau de la maison.
Un fichier de synchronisation peut remplacer le QR code ; il n'est pas chiffré : à garder pour soi.
Sous Linux, si le pare-feu bloque le téléphone, un bouton de la fenêtre propose d'ouvrir le port 47831. Le mot de passe est demandé par le système, Omni ne le voit pas. Sur NixOS et GLF OS, l'ouverture dure jusqu'au redémarrage ; avec `ufw`, la règle reste et le même bouton la referme.

L'application Android regarde sur GitHub, une fois par jour, s'il existe une version plus récente (réglable) ; elle ne la télécharge que si tu le demandes, et vérifie son empreinte avant de l'installer.

Dans l'application Android, la synchronisation **Koofr** est facultative et ne concerne que la page **Lecture** (lectures et sites ajoutés) : rien d'autre d'Omni n'y est envoyé. Le mot de passe d'application et la phrase secrète sont gardés chiffrés sur le téléphone.

## Mots de passe

La connexion aux services se fait sur leur page officielle : Omni ne voit pas le mot de passe.
Le mot de passe d'un nouveau compte Windows (**Premier démarrage du PC**) est tapé dans Omni, donné à Windows, puis oublié.
Une exception, à la demande : les cases Steam « téléchargements » de la page Connexion. L'identifiant, le mot de passe et le code Steam Guard sont donnés à Aurelia (gardés en mémoire le temps de la connexion seulement), puis oubliés : rien n'est enregistré ni journalisé. La connexion par QR code reste possible. Une fois connecté, Aurelia lit aussi la liste de tes jeux Steam (noms, temps de jeu, dernière partie) ; elle reste sur ce PC.
Le journal ne contient ni mot de passe, ni jeton, ni code de connexion, et il peut être effacé. Au-delà d'1 Mo, il ne garde que les derniers jours.
Pour les plateformes de **Multimédia**, la connexion se fait dans le navigateur : Omni ne voit ni l'identifiant, ni le mot de passe.

## Ce qui part vers Internet

| Destination | Pourquoi |
|---|---|
| Launchers connectés (Steam, Epic, GOG, Amazon, itch.io, Ubisoft, EA, Battle.net, Rockstar) | lire la liste des jeux, télécharger |
| Boutique Steam | images, descriptions, succès, actualités (numéro Steam du jeu) |
| Boutique Steam (liste de souhaits) | prix et soldes ; l'identifiant Steam est envoyé pour importer la liste publique |
| API Steam (onglet **Amis**, si une clé est renseignée) | la clé et l'identifiant Steam, pour lire la liste d'amis publique (lecture seule) |
| Boutique Epic | liste des jeux offerts |
| Epic et GOG (jeux téléchargés par Omni) | lire et envoyer les sauvegardes en ligne, avec le compte connecté |
| Radio Browser (annuaire libre, sans compte) | chercher des radios ; les écoutes ne lui sont pas signalées |
| La radio écoutée | le son vient directement de son serveur, qui voit l'adresse internet de la connexion, comme tout site |
| GOG (adresse publique, sans compte) | savoir si un numéro de jeu GOG est un jeu ou un DLC (les numéros seulement, une fois chacun) |
| ProtonDB | compatibilité Linux (numéro Steam du jeu) |
| GitHub | mises à jour d'Omni (PC et Android) et de ses outils, règles des sauvegardes (Ludusavi) ; sous Linux, sur demande, un Proton ou `umu-launcher` |
| winget (Windows) ou Flathub (Linux) | seulement sur demande : installer un launcher |
| Microsoft (Linux, par `winetricks`) | fichiers Direct3D ajoutés avant le premier lancement d'un jeu Windows qui en a besoin |
| registry.npmjs.org | mises à jour d'Electron |
| Pages Boutiques et Social (Discord, Element, Steam…) | les sites eux-mêmes, avec leurs propres règles |
| Plateformes de la page **Multimédia** (Netflix, Spotify… et sites ajoutés) | la page s'ouvre dans le navigateur choisi (Firefox, s'il est installé, pour un site ajouté ouvert sans la manette), avec les règles du site ; le logo est lu sur ce même site |
| GitHub ou Mozilla (**Multimédia**, si un antipub est choisi) | télécharger AdGuard ou uBlock Origin, puis chercher une nouvelle version une fois par semaine |
| AdGuard ou uBlock Origin | l'antipub choisi met à jour ses listes de filtres lui-même, sur ses propres serveurs |

Omni n'a pas de serveur : aucune statistique ni aucun suivi n'est envoyé à son auteur.
Les liens Instant Gaming portent l'identifiant partenaire de l'auteur (un achat soutient le projet).

## Tout supprimer

**Options → Sauvegardes et données** permet de remettre Omni à zéro ou de le désinstaller avec ses données.
