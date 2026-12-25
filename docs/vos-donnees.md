# Ce qu'Omni Gaming fait avec vos données

## Ce qui reste sur le PC

| Donnée | Emplacement |
|---|---|
| Bibliothèque, réglages, journal | `Documents/Omni/Mes Données` |
| Connexions aux comptes (jetons, cookies) et clés d'API Steam / itch.io | dossier de l'application (`%APPDATA%` sous Windows, `~/.config` sous Linux) |
| Historique des parties, liste de souhaits, notifications | `Documents/Omni/Mes Données/complements.json` |
| Collection de cartes | `Documents/Omni/Mes Données/collection-cartes.json` |
| Sauvegardes de jeux | `Documents/Omni/Sauvegarde jeux` |
| Multimédia : plateformes affichées, réglages, logos, antipub | dossier de l'application (`multimedia.json` et `multimedia`) |
| Multimédia : connexions (Netflix, Spotify…) | un profil de navigateur à part, dans le dossier de l'application (`multimedia`) ; avec un navigateur Flatpak, `~/.var/app/<navigateur>/config/omni-multimedia`. Seul le navigateur lit ces connexions |
| Certificats de sécurité de l'ordinateur (copie faite seulement si un outil de téléchargement en a besoin : antivirus ou réseau d'entreprise) | `certificats.pem` dans le dossier de l'application ; ils sont publics |
| Réglages partagés (seulement si un dossier est choisi) | `omni-synchro.zip` dans ce dossier : préférences, favoris, notes, suivi, catégories ; ni connexions, ni clés, ni chemins des jeux |
| Lien avec Steam (seulement sur demande) | une entrée dans `userdata/<compte>/config/shortcuts.vdf` de Steam, avec une copie `.omni-bak` |
| Jeux téléchargés par Omni | dossier `Omni Games` sur le disque choisi |
| Raccourci de la version zip (Windows) | « Omni Gaming (zip) » dans le menu Démarrer : il donne son icône à la barre des tâches |
| Raccourcis de la version installée (Windows) | « Omni Gaming » dans le menu Démarrer (créé s'il manque) ; ceux du bureau et de la barre des tâches, s'ils existent, reçoivent le logo d'Omni ; les vieux raccourcis laissés par les versions zip (même identifiant, cible `electron.exe`) sont retirés ou réparés |

Les jetons et les clés ne sont pas chiffrés par Omni Gaming : ils sont protégés par la session Windows ou Linux.
Une sauvegarde exportée peut contenir les connexions si cette case est cochée : à garder pour soi.

Sous Linux, Omni lit aussi les informations du PC (distribution, modèle, carte graphique, disques) pour la page Système : elles restent sur le PC.

Omni lit aussi, sans les modifier, les captures d'écran (Steam, barre de jeu Windows, dossier choisi) et, à la demande, la liste des jeux de Heroic ou de GOG Galaxy. Ces informations restent sur le PC.

**Chercher les anciens dossiers** (**Options → Sauvegardes et données**) copie le dossier d'une ancienne version vers « Omni Gaming » ; l'ancien n'est pas supprimé.
Un launcher décoché dans la recherche des jeux : ses jeux sont mis de côté dans la bibliothèque (rien n'est effacé) et son compte est déconnecté après confirmation.

## Mots de passe

La connexion aux services se fait sur leur page officielle : Omni Gaming ne voit pas le mot de passe.
Une exception, à la demande : les cases Steam « téléchargements » de la page Connexion. L'identifiant, le mot de passe et le code Steam Guard sont donnés à Aurelia (gardés en mémoire le temps de la connexion seulement), puis oubliés : rien n'est enregistré ni journalisé. La connexion par QR code reste possible. Une fois connecté, Aurelia lit aussi la liste de tes jeux Steam (noms, temps de jeu, dernière partie) ; elle reste sur ce PC.
Le journal ne contient ni mot de passe, ni jeton, ni code de connexion, et il peut être effacé. Au-delà d'1 Mo, il ne garde que les derniers jours.
Pour les plateformes de **Multimédia**, la connexion se fait dans le navigateur : Omni Gaming ne voit ni l'identifiant, ni le mot de passe.

## Ce qui part vers Internet

| Destination | Pourquoi |
|---|---|
| Launchers connectés (Steam, Epic, GOG, Amazon, itch.io, Ubisoft, EA, Battle.net, Rockstar) | lire la liste des jeux, télécharger |
| Boutique Steam | images, descriptions, succès, actualités (numéro Steam du jeu) |
| Boutique Steam (liste de souhaits) | prix et soldes ; l'identifiant Steam est envoyé pour importer la liste publique |
| API Steam (onglet **Amis**, si une clé est renseignée) | la clé et l'identifiant Steam, pour lire la liste d'amis publique (lecture seule) |
| Boutique Epic | liste des jeux offerts |
| GOG (adresse publique, sans compte) | savoir si un numéro de jeu GOG est un jeu ou un DLC (les numéros seulement, une fois chacun) |
| ProtonDB | compatibilité Linux (numéro Steam du jeu) |
| GitHub | mises à jour d'Omni Gaming et de ses outils, règles des sauvegardes (Ludusavi) ; sous Linux, sur demande, un Proton ou `umu-launcher` |
| winget (Windows) ou Flathub (Linux) | seulement sur demande : installer un launcher |
| Microsoft (Linux, par `winetricks`) | fichiers Direct3D ajoutés avant le premier lancement d'un jeu Windows qui en a besoin |
| registry.npmjs.org | mises à jour d'Electron |
| Pages Boutiques et Social (Discord, Element, Steam…) | les sites eux-mêmes, avec leurs propres règles |
| Plateformes de la page **Multimédia** (Netflix, Spotify… et sites ajoutés) | la page s'ouvre dans le navigateur choisi (Firefox, s'il est installé, pour un site ajouté ouvert sans la manette), avec les règles du site ; le logo est lu sur ce même site |
| GitHub ou Mozilla (**Multimédia**, si un antipub est choisi) | télécharger AdGuard ou uBlock Origin, puis chercher une nouvelle version une fois par semaine |
| AdGuard ou uBlock Origin | l'antipub choisi met à jour ses listes de filtres lui-même, sur ses propres serveurs |

Omni Gaming n'a pas de serveur : aucune statistique ni aucun suivi n'est envoyé à son auteur.
Les liens Instant Gaming portent l'identifiant partenaire de l'auteur (un achat soutient le projet).

## Tout supprimer

**Options → Sauvegardes et données** permet de remettre Omni Gaming à zéro ou de le désinstaller avec ses données.
