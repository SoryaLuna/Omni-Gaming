# Omni Gaming

**Tous tes jeux de tous tes launchers au même endroit.**

Omni Gaming réunit dans une seule bibliothèque les jeux de Steam, Epic, GOG, Amazon Games, EA, Ubisoft, Battle.net, Xbox (détection locale), Rockstar et itch.io.
Il offre une recherche, des filtres en temps réel, la détection des doublons, un mode bureau et un mode console (plein écran, à la manette),
des thèmes, la sauvegarde de tes sauvegardes de jeux, une page de boutiques, une page Social (Discord, Element, chat Steam) et des mises à jour automatiques.
Il existe en **français** et en **English (United States)**, au bureau comme en mode console.

Pour lancer un jeu, Omni Gaming demande simplement à ton launcher officiel de le faire, comme si tu cliquais toi-même dans Steam.

## Captures d'écran

**La bibliothèque** (mode bureau) : recherche, filtres, fiche détaillée de chaque jeu.

![La bibliothèque d'Omni Gaming](docs/captures/bibliotheque.jpg)

**Les collections** : rangées automatiquement (sagas, genres, modes de jeu, launchers…), plus tes propres catégories.

![Les collections](docs/captures/collections.jpg)

**La connexion** aux launchers : tu te connectes sur le vrai site de chaque service, Omni Gaming ne voit jamais tes mots de passe.

![La page de connexion aux launchers](docs/captures/connexion.jpg)

**Le mode console** : plein écran, pensé pour la manette.

![Le mode console](docs/captures/mode-console.jpg)

*Les jaquettes et images de jeux visibles sur ces captures appartiennent à leurs propriétaires.*

## À propos de ce projet

**Omni Gaming est entièrement codé par [Claude](https://www.anthropic.com/claude), l'intelligence artificielle d'Anthropic.**
Son créateur **n'a aucune connaissance en programmation ni en développement** : il décrit ce qu'il souhaite, essaie chaque version sur son PC Windows,
rapporte ce qui ne va pas (captures d'écran, journaux), et Claude écrit, corrige et teste le code.

Ce que cela veut dire concrètement :

- aucun développeur n'a relu le code à la main ; il peut contenir des erreurs ou des maladresses ;
- les tests automatiques du dossier `test` en vérifient une grande partie, mais pas tout : certaines fonctions (par exemple la synchronisation avec certains
  services, ou le partage d'écran avec le son dans Discord) ne peuvent être essayées que sur de vrais comptes et de vrais PC, et peuvent ne pas marcher chez toi ;
- les remarques, les signalements de problèmes (« Issues ») et les propositions de correction de la part de personnes qui s'y connaissent sont les bienvenus.

## Mémoire utilisée

Au repos, Omni Gaming utilise quelques centaines de Mo de mémoire (RAM). Quand les boutiques, le Social et une grande bibliothèque d'images restent ouverts,
il peut monter jusqu'à environ 2 Go : c'est le prix des pages web intégrées. **Redémarrer Omni Gaming (Ctrl + R, après confirmation) libère la mémoire** ;
il se rouvre dans le même mode et tu ne perds rien.

## Ce qu'Omni Gaming ne fait jamais

- Il ne modifie aucun fichier de jeu et ne touche à aucune protection (DRM).
- Il ne voit jamais tes mots de passe : tu te connectes sur le vrai site de chaque service, dans une fenêtre à part.
- Il n'écrit jamais de jeton, de code de connexion ou de cookie dans son journal.

## Installer (Windows)

1. Ouvre la page **[Releases](../../releases/latest)** de ce projet.
2. Télécharge le fichier `OmniGaming-…-installateur.exe` et lance-le.
3. Windows peut afficher « Windows a protégé votre PC » : le programme n'est pas signé numériquement (une signature coûte cher).
   Clique sur **Informations complémentaires**, puis sur **Exécuter quand même**.

Ensuite, **Omni Gaming se met à jour tout seul** : il regarde de temps en temps s'il existe une nouvelle version sur cette page, la télécharge
en arrière-plan, vérifie son empreinte, et l'installe quand tu fermes le programme (ou tout de suite avec le bouton « Redémarrer et installer »
dans *Options*). Tu peux couper cela dans *Options › Outils et connexion*.

Tes jeux et tes réglages restent dans ton dossier *Documents › Omni › Mes Données* : installer, mettre à jour ou désinstaller Omni Gaming n'y touche pas.

## Installer (Linux)

Omni Gaming existe aussi sous Linux, en fichier **AppImage**, publié sur la même page avec le même numéro de version :
CachyOS et basées sur Arch, Bazzite, Nobara et basées sur Fedora, GLF-OS et basées sur Nix.

1. Sur la page **[Releases](../../releases/latest)**, télécharge `OmniGaming-…-x86_64.AppImage`.
2. Rends-le exécutable (clic droit › Propriétés › Permissions › « Autoriser l'exécution », ou `chmod +x OmniGaming-*.AppImage`) puis ouvre-le.
3. Selon ta distribution, il peut falloir installer un petit composant (FUSE) ou activer les AppImage : tout est expliqué, distribution par
   distribution, dans le fichier `linux/GUIDE-LINUX-NIXOS.txt` du projet.

Il se met à jour tout seul comme la version Windows, et se laisse épingler à la barre des tâches avec son logo. Quelques fonctions Windows n'existent pas
sous Linux (détection locale d'EA app, Ubisoft Connect, Battle.net et Xbox) : la liste complète est dans le guide.

Sous Linux, « Installer » sur un jeu GOG, Epic ou Amazon ouvre **Heroic**, et les jeux EA, Battle.net… installés avec **Faugus Launcher**, **Lutris** ou Heroic sont reconnus et se lancent avec « Jouer » (lecture seule : Omni Gaming ne modifie rien chez eux).

## Signaler un problème

Ouvre une « Issue » sur GitHub et joins le journal : dans Omni Gaming, page *Système*, le bouton « Voir le journal » (ou « Copier le diagnostic »).
Le journal est nettoyé (pas de mot de passe, de jeton ni de nom d'utilisateur Windows), mais relis-le avant de le publier.

## Où sont les fichiers

```
Omni Gaming/
├─ Demarrer.bat        Windows : double-clic pour ouvrir Omni Gaming depuis ce dossier
├─ LISEZ-MOI.txt       mode d'emploi et historique des versions
├─ README.md  LICENSE  package.json
├─ windows/            Creer-exe.bat (fabriquer le .exe), verifier-node.bat, installer-node.ps1,
│                      Nettoyer-ancienne-version.bat (range les fichiers d'avant la 0.40)
├─ linux/              demarrer.sh, lancer-appimage.sh, lancer-nixos.sh, construire-appimage.sh, GUIDE-LINUX-NIXOS.txt
├─ docs/               notes-de-version.md (texte court de la version sur GitHub), historique-des-versions.md (détail de toutes les versions), captures/
├─ assets/             logo/, scale-method.txt
├─ src/                le programme    build/ icônes et emballage    scripts/ outils GitHub    test/ tests automatiques
└─ .github/            fabrication automatique du .exe et de l'AppImage
```

## Licence et remerciements

Omni Gaming est un logiciel libre, publié sous licence **GNU GPL version 3 ou ultérieure** (voir le fichier `LICENSE`).

Il repose sur de beaux travaux libres :

- [Electron](https://www.electronjs.org/) et [electron-builder / electron-updater](https://www.electron.build/) (licence MIT) ;
- [Legendary](https://github.com/legendary-gl/legendary) (Epic), [gogdl](https://github.com/Heroic-Games-Launcher/heroic-gogdl) (GOG) et
  [Nile](https://github.com/imLinguin/nile) (Amazon), les mêmes petits programmes que ceux de Heroic Games Launcher, téléchargés à la demande ;
- la base de [Ludusavi](https://github.com/mtkennerly/ludusavi-manifest), issue de [PCGamingWiki](https://www.pcgamingwiki.com/)
  (licence [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/)), qui indique où chaque jeu range ses sauvegardes.
  Cette base est téléchargée sur ton PC, elle n'est pas distribuée avec Omni Gaming ;
- la police [OpenDyslexic](https://opendyslexic.org/) (Abbie Gonzalez, licence [SIL Open Font License 1.1](https://openfontlicense.org/)), fournie telle quelle dans
  `src/assets/fonts/` pour l'option « OpenDyslexic » d'Options > Accessibilité (le texte de la licence est à côté : `OFL-OpenDyslexic.txt`).

Omni Gaming n'est affilié à aucun des services cités (Steam, Epic Games, GOG, Amazon, EA, Ubisoft, Battle.net, Xbox, Rockstar, Discord) ;
ces noms appartiennent à leurs propriétaires.
