# Omni Gaming

**Tous tes jeux de tous tes launchers au même endroit.**

Omni Gaming réunit dans une seule bibliothèque les jeux de Steam, Epic, GOG, Amazon Games, EA, Ubisoft, Battle.net, Xbox (détection locale), Rockstar et itch.io.
Il offre une recherche, des filtres en temps réel, la détection des doublons, un mode bureau et un mode console (plein écran, à la manette),
des thèmes, la sauvegarde de tes sauvegardes de jeux, une page de boutiques, une page Social (Discord, Element, chat Steam), une page Multimédia (Netflix, Spotify… à la manette), une « Roue des choix » pour tirer au sort et des mises à jour automatiques.
**Windows et Linux** (AppImage ou Flatpak) partagent le même numéro de version.
Il existe en **français** et en **English (United States)**, au bureau comme en mode console.

Pour lancer un jeu, Omni Gaming demande en général à ton launcher de le faire, comme si tu cliquais toi-même dans Steam.
Les jeux Epic, GOG, Amazon et Steam peuvent aussi être **installés par Omni Gaming lui-même**, sous Windows comme sous Linux, avec Legendary, gogdl, Nile et Aurelia, les outils libres qu'utilise Heroic.
Les jeux Steam sont rangés dans une bibliothèque Steam et se lancent toujours par Steam ; les jeux Epic, GOG et Amazon installés par Omni sont lancés par lui.
Si **Heroic** est installé, tu peux aussi installer par lui ; quand plusieurs façons sont possibles, Omni Gaming te demande laquelle.

> [!IMPORTANT]
> **Pour lancer tes jeux, il faut les launchers : Omni Gaming les réunit, il ne les remplace pas tous.**
> Le launcher doit être installé pour lancer un jeu **Steam, EA, Ubisoft, Battle.net, Rockstar ou Xbox**.
> Seuls les jeux **Epic, GOG et Amazon téléchargés avec Omni Gaming** se lancent sans leur launcher (sauf ceux qui demandent celui de leur éditeur).

## Ce qu'il sait faire

- **Bibliothèque** : tous les launchers réunis, doublons regroupés, fiche de chaque jeu (DLC, succès, suivi, jaquette au choix, compatibilité Linux).
- **Installations** : page « Téléchargements » (pause, reprise, ordre), mises à jour, vérification des fichiers, désinstallation.
- **Launchers** : ceux déjà sur le PC sont montrés ; ceux qui manquent s'installent d'un clic (seulement si tu le demandes).
- **Messages** : un pop-up quand un message arrive sur Discord, Element ou le chat Steam (pages ouvertes dans Omni, notifications activées dans leurs réglages).
- **Multimédia** : Netflix, Prime Video, HBO Max, Disney+, Spotify et tes sites, ouverts dans ton navigateur à part, sur l'écran de ton choix, pilotables à la manette, avec un mini lecteur dans Omni pour ce qui joue et un antipub au choix (AdGuard ou uBlock Origin), ajouté tout seul.
  YouTube et les sites à vérification Cloudflare s'ouvrent dans une fenêtre ordinaire : à la souris et au clavier, ou avec la manette comme souris sous Windows.
- **Roue des choix** : pour tirer au sort ton prochain jeu, avec un mode booster à cartes et une roue « Ma bibliothèque » toujours à jour.
- **Pour toi** : jeux offerts, liste de souhaits Steam, statistiques, collection de cartes (un booster par heure), captures d'écran, amis, notifications.
- **Mode console** : à la manette, avec curseur, sons, écran de veille et boutons échangeables.
- **Tes données** : sauvegardes de jeux, export et import, synchronisation par un dossier, import depuis Heroic et GOG Galaxy.
- **Linux** : Proton au choix (et téléchargeable), sauvegardes des jeux Windows, alertes de mise à jour du système.

## Captures d'écran

**La bibliothèque** (mode bureau) : recherche, filtres, fiche détaillée de chaque jeu.

![La bibliothèque d'Omni Gaming](docs/captures/bibliotheque.jpg)

**Les collections** : rangées automatiquement (sagas, genres, modes de jeu, launchers…), plus tes propres catégories.

![Les collections](docs/captures/collections.jpg)

**La connexion** aux launchers : tu te connectes sur le vrai site de chaque service.

![La page de connexion aux launchers](docs/captures/connexion.jpg)

**Le mode console** : plein écran, pensé pour la manette.

![Le mode console](docs/captures/mode-console.jpg)

*Les jaquettes et images de jeux visibles sur ces captures appartiennent à leurs propriétaires.*

## À propos de ce projet

**Omni Gaming est entièrement codé par [Claude](https://www.anthropic.com/claude), l'intelligence artificielle d'Anthropic.**
Son créateur **n'a aucune connaissance en programmation ni en développement** : il décrit ce qu'il souhaite, essaie chaque version sur ses PC Windows et Linux,
rapporte ce qui ne va pas (captures d'écran, journaux), et Claude écrit, corrige et teste le code.

Ce que cela veut dire concrètement :

- aucun développeur n'a relu le code à la main ; il peut contenir des erreurs ou des maladresses ;
- les tests automatiques du dossier `test` en vérifient une grande partie, mais pas tout : certaines fonctions (par exemple la synchronisation avec certains
  services, ou le partage d'écran avec le son dans Discord) ne peuvent être essayées que sur de vrais comptes et de vrais PC, et peuvent ne pas marcher chez toi ;
- les remarques, les signalements de problèmes (« Issues ») et les propositions de correction de la part de personnes qui s'y connaissent sont les bienvenus.

## Projets intégrés

| Projet | Ce qu'Omni Gaming en fait |
| --- | --- |
| [Legendary](https://github.com/legendary-gl/legendary), [gogdl](https://github.com/Heroic-Games-Launcher/heroic-gogdl), [Nile](https://github.com/imLinguin/nile) | installer les jeux Epic, GOG et Amazon (Windows et Linux) |
| [Aurelia](https://github.com/Drackrath/Aurelia) | télécharger les jeux Steam sans ouvrir Steam (Windows et Linux) |
| [umu-launcher](https://github.com/Open-Wine-Components/umu-launcher), [GE-Proton](https://github.com/GloriousEggroll/proton-ge-custom), [Proton-CachyOS](https://github.com/CachyOS/proton-cachyos), [UMU-Proton](https://github.com/Open-Wine-Components/umu-proton) | lancer les jeux Windows sous Linux (téléchargés à la demande) |
| [Heroic Games Launcher](https://heroicgameslauncher.com/) | autre façon d'installer, s'il est déjà sur le PC |
| Faugus Launcher, Lutris (Linux) | reconnaître et lancer les jeux installés avec eux (lecture seule), et ouvrir EA, Ubisoft, Battle.net et Rockstar |
| Roue des choix | la roue du créateur du projet, intégrée au mode bureau et au mode console |

## Mémoire utilisée

Au repos, Omni Gaming utilise quelques centaines de Mo de mémoire (RAM). Quand les boutiques, le Social et une grande bibliothèque d'images restent ouverts,
il peut monter jusqu'à environ 2 Go : c'est le prix des pages web intégrées. **Redémarrer Omni Gaming (Ctrl + R, après confirmation) libère la mémoire** ;
il se rouvre dans le même mode et tu ne perds rien.

## Ce qu'Omni Gaming ne fait jamais

- Il ne modifie pas le contenu de tes jeux et ne touche à aucune protection (DRM) : il ne fait que les installer, les mettre à jour ou les retirer quand tu le demandes.
- Il n'enregistre jamais tes mots de passe : tu te connectes sur le vrai site de chaque service, dans une fenêtre à part.
  **Une exception, seulement si tu télécharges tes jeux Steam dans Omni** : le mot de passe peut être tapé dans Omni, qui le donne à Aurelia puis l'oublie. Le QR code évite de le taper.
- Il n'écrit jamais de jeton, de code de connexion ou de cookie dans son journal.

## Installer (Windows)

1. Ouvre la page **[Releases](../../releases/latest)** de ce projet.
2. Télécharge le fichier `OmniGaming-…-installateur.exe` et lance-le.
3. Windows peut afficher « Windows a protégé votre PC » : le programme n'est pas signé numériquement (une signature coûte cher).
   Clique sur **Informations complémentaires**, puis sur **Exécuter quand même**.

Au premier démarrage, un écran d'accueil montre les launchers présents et propose d'installer ceux qui manquent (avec `winget`, l'outil de Windows).

Ensuite, **Omni Gaming se met à jour tout seul** : il regarde de temps en temps s'il existe une nouvelle version sur cette page, la télécharge
en arrière-plan, vérifie son empreinte, et l'installe quand tu fermes le programme (ou tout de suite avec le bouton « Redémarrer et installer »
dans *Options*). Tu peux couper cela dans *Options › Mises à jour et PC*.

Tes jeux et tes réglages restent dans ton dossier *Documents › Omni › Mes Données* : installer, mettre à jour ou désinstaller Omni Gaming n'y touche pas.

## Installer (Linux)

Omni Gaming existe aussi sous Linux, en fichier **AppImage** ou en **Flatpak**, publiés sur la même page avec le même numéro de version :
CachyOS et basées sur Arch, Bazzite, Nobara et basées sur Fedora, GLF-OS et basées sur Nix.

1. Sur la page **[Releases](../../releases/latest)**, télécharge `OmniGaming-…-x86_64.AppImage`.
2. Rends-le exécutable (clic droit › Propriétés › Permissions › « Autoriser l'exécution », ou `chmod +x OmniGaming-*.AppImage`) puis ouvre-le.
3. Sur certaines distributions (NixOS), il faut d'abord activer les AppImage : tout est expliqué, distribution par distribution, dans le fichier
   `linux/GUIDE-LINUX-NIXOS.txt` du projet.

**Ou en Flatpak** : télécharge `OmniGaming-…-x86_64.flatpak`, puis double-clique dessus (Discover ou Logiciels) ou tape
`flatpak install --user OmniGaming-…-x86_64.flatpak`. La première installation télécharge aussi le moteur Flatpak depuis Flathub.
Il a accès à tes disques et peut lancer des programmes sur ton ordinateur (Steam, Proton, launchers), comme un programme ordinaire.
N'ouvre pas l'AppImage et le Flatpak en même temps.

Les deux se mettent à jour tout seuls, comme la version Windows.

Ce qu'Omni Gaming fait sous Linux :

- installer les jeux **Steam, Epic, GOG et Amazon** (version Linux quand elle existe pour Steam et GOG, sinon version Windows avec **Proton**, ou Wine) ;
- ouvrir **EA, Ubisoft, Battle.net et Rockstar** avec **Faugus Launcher** ou **Lutris**, et reconnaître les jeux installés avec eux ou avec Heroic ;
- installer les launchers manquants avec Flatpak, et télécharger un Proton si besoin ;
- copier et restaurer les **sauvegardes** des jeux Windows.

Les jeux Xbox / Microsoft Store ne fonctionnent pas sous Linux, ni certains jeux protégés par un anti-triche.
La version Linux est surtout essayée sur **GLF-OS** (KDE Plasma et **GNOME**). Des versions d'essai de la 1.4 ont aussi fonctionné sur **Bazzite** et sur **CachyOS** (KDE Plasma et **GNOME**), mais pas les toutes dernières : n'hésite pas à signaler un problème.

## Signaler un problème

Ouvre une « Issue » sur GitHub et joins le journal : dans Omni Gaming, *Options › Mises à jour et PC › Voir le journal* (en mode console : *Options › Aide › Voir le journal*).
Le journal est nettoyé (pas de mot de passe, de jeton ni de nom d'utilisateur Windows), mais relis-le avant de le publier.

## Où sont les fichiers

```
Omni Gaming/
├─ Demarrer.bat        Windows : double-clic pour ouvrir Omni Gaming depuis ce dossier
├─ LISEZ-MOI.txt       mode d'emploi et historique des versions
├─ README.md  LICENSE  package.json
├─ windows/            Creer-exe.bat (fabriquer le .exe), verifier-node.bat, installer-node.ps1,
│                      Nettoyer-ancienne-version.bat (range les fichiers d'avant la 0.40)
├─ linux/              demarrer.sh, lancer-appimage.sh, lancer-nixos.sh, construire-appimage.sh, flatpak/, GUIDE-LINUX-NIXOS.txt
├─ docs/               notes-de-version.md (texte court de la version sur GitHub), historique-des-versions.md (détail de toutes les versions), captures/
├─ assets/             logo/, scale-method.txt
├─ src/                le programme    build/ icônes et emballage    scripts/ outils GitHub    test/ tests automatiques
└─ .github/            fabrication automatique du .exe, de l'AppImage et du Flatpak
```

## Sécurité et données

- [Ce qu'Omni Gaming fait avec vos données](docs/vos-donnees.md)
- [Signaler une faille](docs/SECURITY.md)

## Licence et remerciements

Omni Gaming est un logiciel libre, publié sous licence **GNU GPL version 3 ou ultérieure** (voir le fichier `LICENSE`).

Il repose sur de beaux travaux libres :

- [Electron](https://www.electronjs.org/) et [electron-builder / electron-updater](https://www.electron.build/) (licence MIT) ;
- [Legendary](https://github.com/legendary-gl/legendary) (Epic), [gogdl](https://github.com/Heroic-Games-Launcher/heroic-gogdl) (GOG) et
  [Nile](https://github.com/imLinguin/nile) (Amazon), les mêmes petits programmes que ceux de Heroic Games Launcher, téléchargés à la demande ;
- [Aurelia](https://github.com/Drackrath/Aurelia) (Steam, licence GPL-3.0-or-later), téléchargé à la demande lui aussi ;
- les polices Inter, Outfit, JetBrains Mono, Silkscreen et Tektur de la « Roue des choix » (licence [SIL Open Font License 1.1](https://openfontlicense.org/),
  texte dans `src/renderer/roue/OFL-polices.txt`) ;
- la base de [Ludusavi](https://github.com/mtkennerly/ludusavi-manifest), issue de [PCGamingWiki](https://www.pcgamingwiki.com/)
  (licence [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/)), qui indique où chaque jeu range ses sauvegardes.
  Cette base est téléchargée sur ton PC, elle n'est pas distribuée avec Omni Gaming ;
- la police [OpenDyslexic](https://opendyslexic.org/) (Abbie Gonzalez, licence [SIL Open Font License 1.1](https://openfontlicense.org/)), fournie telle quelle dans
  `src/assets/fonts/` pour l'option « OpenDyslexic » d'Options > Accessibilité (le texte de la licence est à côté : `OFL-OpenDyslexic.txt`).

Omni Gaming n'est affilié à aucun des services cités (Steam, Epic Games, GOG, Amazon, EA, Ubisoft, Battle.net, Xbox, Rockstar, Discord) ;
ces noms appartiennent à leurs propriétaires.
Il n'est pas affilié non plus aux plateformes de la page Multimédia (Netflix, Prime Video, HBO Max, Disney+, Spotify) : leurs sites s'ouvrent dans le navigateur de ton PC.
Les antipubs [AdGuard](https://github.com/AdguardTeam/AdguardBrowserExtension) et [uBlock Origin](https://github.com/gorhill/uBlock) (GPL-3.0) sont des projets indépendants :
Omni Gaming les télécharge sur ton PC sans les modifier, ne les inclut pas et n'est affilié à aucun des deux.
