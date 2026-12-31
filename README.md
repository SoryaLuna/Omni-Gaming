<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo/omni-logo-pour-fond-sombre.png">
  <img alt="Omni" src="assets/logo/omni-logo-pour-fond-clair.png" width="340">
</picture>

# Omni

**Tous tes jeux de tous tes launchers au même endroit.**
Windows · Linux · Android — en français et en English (United States).

**[Télécharger la dernière version](../../releases/latest)** (page *Releases*)

| Je veux… | C'est ici |
| --- | --- |
| Soutenir le projet | [Soutenir le projet](#soutenir-le-projet) |
| Voir ce qu'Omni fait | [Fonctions](#ce-quomni-sait-faire) · [Captures d'écran](#captures-décran) |
| L'installer | [Windows](#windows) · [Linux](#linux) · [Android](#android) |
| Savoir ce qu'il fait de mes données | [Tes données](#tes-données) |
| Signaler un problème | [Un problème ?](#un-problème-) |

> [!IMPORTANT]
> **Omni réunit tes launchers, il ne les remplace pas tous.**
> Il faut le launcher installé pour lancer un jeu **Steam, EA, Ubisoft, Battle.net, Rockstar ou Xbox**.
> Les jeux **Epic, GOG et Amazon téléchargés avec Omni** se lancent sans leur launcher (sauf ceux qui demandent celui de leur éditeur).

---

## Ce qu'Omni sait faire

### Tes jeux

- **Une seule bibliothèque** : Steam, Epic, GOG, Amazon Games, EA, Ubisoft, Battle.net, Xbox (détection locale), Rockstar et itch.io.
- **Recherche et filtres**, collections automatiques (sagas, genres…), tes catégories, doublons regroupés.
- **Fiche de chaque jeu** : DLC, succès, temps de jeu, jaquette au choix, compatibilité Linux.
- **Installer depuis Omni** les jeux Steam, Epic, GOG et Amazon (pause, reprise, mises à jour, désinstallation).
  Si Heroic est installé, tu peux aussi passer par lui.

### Jouer

- **Mode bureau** : à la souris et au clavier.
- **Mode console** : plein écran à la manette, style **Cinéma** ou **Mosaïque**, sons au choix, et un clavier à l'écran.
- **Launchers manquants** : installés d'un clic, seulement si tu le demandes.

### Regarder, écouter, lire

- **Multimédia** : Netflix, Prime Video, HBO Max, Disney+, Spotify et tes sites, sur l'écran de ton choix, à la manette, avec un antipub au choix.
- **Mes fichiers** : ta musique et tes vidéos (MP3, MP4…) lues directement dans Omni, avec liste et recherche, en plein écran ou dans un mini lecteur pendant que tu navigues.
- **Radio** : un annuaire libre de radios, sans compte, avec tes favoris.
- **Lecture** : tes sites de lecture et tes livres **PDF, EPUB, CBZ et CBR**, avec des marque-pages ; Omni retient où tu en es (synchronisation facultative).
  Les livres protégés (DRM ou mot de passe) ne s'ouvrent pas.

### Pour le plaisir

- **Cartes** : des boosters à ouvrir et un classeur à remplir, d'après ta bibliothèque.
- **Roue des choix** : tire au sort ton prochain jeu.
- **Social** : Discord, Element, chat Steam et amis Steam, avec un message à l'écran quand on t'écrit.

### Ton PC

- **Premier démarrage** (Windows et Linux) : installer tes logiciels et régler ton PC, rien sans ton clic. Sous Windows : mises à jour,
  compte local, retrait des logiciels préinstallés, et reprise là où tu en étais après une coupure.
- **Outils des boutiques** : toujours la dernière version, avec un bouton pour chercher les mises à jour et un retour possible à une version précédente.
- **Autour des jeux** : sauvegardes de parties, captures d'écran, statistiques, jeux offerts, liste de souhaits Steam.
- **Sauvegardes en ligne** des jeux Epic et GOG téléchargés par Omni : récupérées, et envoyées quand tu fermes le jeu.

### Sur ton téléphone

L'application **Omni pour Android** montre ta bibliothèque, tes collections, tes cartes, tes roues et tes livres.
Elle s'échange avec le PC, ou avec un autre appareil Android, par **QR code**, sur la même box. Tu choisis ce qui passe.

### Sous Linux

- Jeux Windows avec **Proton** (au choix et téléchargeable) ou Wine.
- **EA, Ubisoft, Battle.net et Rockstar** avec Faugus Launcher ou Lutris.
- Essayé sur **GLF-OS**, **Bazzite** et **CachyOS** (KDE Plasma et GNOME).
- Les jeux Xbox / Microsoft Store, et certains jeux avec anti-triche, ne fonctionnent pas.

## Captures d'écran

| La bibliothèque | Les collections |
| --- | --- |
| ![La bibliothèque d'Omni](docs/captures/bibliotheque.jpg) | ![Les collections](docs/captures/collections.jpg) |
| **Comptes et boutiques** | **Le mode console** |
| ![La page Comptes et boutiques](docs/captures/connexion.jpg) | ![Le mode console](docs/captures/mode-console.jpg) |

*Les jaquettes et images de jeux visibles sur ces captures appartiennent à leurs propriétaires.*

---

## Installer

Windows, Linux et Android : page **[Releases](../../releases/latest)**.

### Windows

1. Télécharge `Omni-…-installateur.exe` et lance-le.
2. Si Windows affiche « Windows a protégé votre PC » (le programme n'est pas signé, une signature coûte cher) :
   **Informations complémentaires**, puis **Exécuter quand même**.
3. Au premier démarrage, un écran d'accueil t'aide à retrouver tes launchers.

### Linux

Les deux fichiers sont sur la page **[Releases](../../releases/latest)**.

**AppImage** :

1. Télécharge `Omni-…-x86_64.AppImage`.
2. Rends-le exécutable (clic droit › Propriétés › Permissions, ou `chmod +x Omni-*.AppImage`), puis ouvre-le.

**Ou Flatpak** : télécharge `Omni-…-x86_64.flatpak` et double-clique dessus (Discover ou Logiciels), ou tape :

```sh
flatpak install --user Omni-…-x86_64.flatpak
```

Le Flatpak a accès à tes disques et peut lancer des programmes, comme un programme ordinaire.
N'ouvre pas l'AppImage et le Flatpak en même temps.

Distribution par distribution (NixOS, GLF-OS, Bazzite, CachyOS…) : [`linux/GUIDE-LINUX-NIXOS.txt`](linux/GUIDE-LINUX-NIXOS.txt).

### Android

Android 7 ou plus récent.

1. Sur le téléphone, télécharge `OmniAndroid-….apk` depuis la page **[Releases](../../releases/latest)**.
2. Ouvre-le. Android demande d'autoriser cette installation : **Paramètres**, puis **Autoriser cette source** pour ton navigateur.
3. Sur le PC : **Options → Sauvegardes et données → Connecter mon téléphone**, puis scanne le QR code avec Omni.

Sous Linux, si le téléphone ne trouve pas le PC, le bouton **Ouvrir le pare-feu** de la fenêtre du QR code peut aider.

**Pourquoi Android demande une autorisation** : Omni n'est pas sur le Play Store, il s'installe à partir d'un fichier APK.
Android demande alors ton accord pour l'application qui ouvre le fichier. C'est expliqué par Google :
[Télécharger des applis depuis d'autres sources](https://support.google.com/pixelphone/answer/7391672?hl=fr).

**À partir de 2027** : sur les appareils Android certifiés, une application d'un développeur que Google n'a pas vérifié
(c'est le cas d'Omni) ne s'installera, et ne se mettra à jour, qu'après une étape de plus, faite une seule fois, avec 24 heures d'attente :
activer les options pour les développeurs, puis **Paramètres → Système → Options pour les développeurs → Autoriser les applis de développeurs non validés**.
Les menus peuvent changer un peu d'une marque à l'autre. Sources officielles :
[La validation des développeurs Android](https://support.google.com/android/answer/17065026?hl=fr) ·
[Autoriser les applis de développeurs non validés](https://support.google.com/android/answer/17588095?hl=fr).

### Mettre à jour

Sous Windows et Linux, Omni cherche lui-même les nouvelles versions, les télécharge et vérifie leur empreinte.
Tu peux couper cela dans **Options → Mon PC et mises à jour**.
Sur Android, Omni regarde une fois par jour sur GitHub (réglable) et propose la mise à jour ; tu peux aussi installer le nouvel APK par-dessus l'ancien.

Tes jeux et tes réglages restent dans **Documents › Omni › Mes Données** : installer ou mettre à jour n'y touche pas.

---

## Tes données

- Omni **n'a pas de serveur** : aucune statistique ni aucun suivi n'est envoyé à son auteur.
- Il **n'enregistre jamais tes mots de passe** : tu te connectes sur le vrai site de chaque service.
  Une exception, seulement si tu télécharges tes jeux Steam dans Omni : le mot de passe peut être tapé dans Omni, qui le donne à Aurelia puis l'oublie (le QR code évite de le taper).
- Il n'écrit **jamais** de jeton, de code de connexion ou de cookie dans son journal.
- Il ne modifie pas le contenu de tes jeux et ne touche à aucune protection (DRM).

Le détail : [Ce qu'Omni fait avec vos données](docs/vos-donnees.md) · [Signaler une faille](docs/SECURITY.md)

## Soutenir le projet

Omni est gratuit. Le soutien à son auteur passe par l'application : **Boutiques → Instant Gaming**, sur PC.

Les pages d'Instant Gaming ouvertes dans Omni portent le **lien partenaire** de l'auteur. Si tu achètes un jeu depuis ces pages, une petite part lui revient, sans rien changer pour toi.

## Un problème ?

Ouvre une « Issue » sur GitHub et joins le journal : dans Omni, **Options → Aide → Voir le journal**.
Le journal ne contient ni mot de passe, ni jeton, ni nom d'utilisateur, mais relis-le avant de le publier.

---

## À propos du projet

**Omni est entièrement codé par [Claude](https://www.anthropic.com/claude), l'intelligence artificielle d'Anthropic.**
Son créateur **n'a aucune connaissance en programmation** : il décrit ce qu'il souhaite, essaie chaque version sur ses PC et son téléphone,
rapporte ce qui ne va pas, et Claude écrit, corrige et teste le code.

- Aucun développeur n'a relu le code à la main : il peut contenir des erreurs.
- Les tests automatiques (dossier `test`) ne couvrent pas tout : certaines fonctions ne s'essaient que sur de vrais comptes et de vrais PC.
- Les signalements et les propositions de correction sont les bienvenus.

## Pour les curieux

<details>
<summary><b>Projets intégrés</b></summary>

| Projet | Ce qu'Omni en fait |
| --- | --- |
| [Legendary](https://github.com/legendary-gl/legendary), [gogdl](https://github.com/Heroic-Games-Launcher/heroic-gogdl), [Nile](https://github.com/imLinguin/nile) | installer les jeux Epic, GOG et Amazon (Windows et Linux) |
| [Aurelia](https://github.com/Drackrath/Aurelia) | télécharger les jeux Steam sans ouvrir Steam (Windows et Linux) |
| [umu-launcher](https://github.com/Open-Wine-Components/umu-launcher), [GE-Proton](https://github.com/GloriousEggroll/proton-ge-custom), [Proton-CachyOS](https://github.com/CachyOS/proton-cachyos), [UMU-Proton](https://github.com/Open-Wine-Components/umu-proton) | lancer les jeux Windows sous Linux (téléchargés à la demande) |
| [Heroic Games Launcher](https://heroicgameslauncher.com/) | autre façon d'installer, s'il est déjà sur le PC |
| Faugus Launcher, Lutris (Linux) | reconnaître et lancer leurs jeux (lecture seule), et ouvrir EA, Ubisoft, Battle.net et Rockstar |
| Roue des choix | la roue du créateur du projet, intégrée au mode bureau et au mode console |
| Premier démarrage Windows et Premier démarrage Linux | deux autres projets du créateur, réunis dans la page **Premier démarrage du PC** |

</details>

<details>
<summary><b>Mémoire utilisée</b></summary>

Au repos, Omni utilise quelques centaines de Mo de mémoire. Quand les boutiques, le Social et une grande bibliothèque d'images restent ouverts,
il peut monter jusqu'à environ 2 Go : c'est le prix des pages web intégrées. **Redémarrer Omni (Ctrl + R) libère la mémoire** sans rien perdre.

</details>

## Où sont les fichiers

<details>
<summary><b>Voir l'arborescence du projet</b></summary>

```
Omni/
├─ Demarrer.bat        Windows : double-clic pour ouvrir Omni depuis ce dossier
├─ LISEZ-MOI.txt       mode d'emploi et historique des versions
├─ README.md  LICENSE  package.json
├─ windows/            Creer-exe.bat (fabriquer le .exe), verifier-node.bat, installer-node.ps1,
│                      Nettoyer-ancienne-version.bat (range les fichiers d'avant la 0.40)
├─ linux/              demarrer.sh, lancer-appimage.sh, lancer-nixos.sh, construire-appimage.sh, flatpak/, GUIDE-LINUX-NIXOS.txt
├─ android/            l'application Android et son script de fabrication
├─ docs/               notes-de-version.md (texte court de la version sur GitHub), historique-des-versions.md (détail de toutes les versions), captures/
├─ assets/             logo/, sons/, scale-method.txt
├─ src/                le programme    build/ icônes et emballage    scripts/ outils GitHub    test/ tests automatiques
└─ .github/            fabrication automatique du .exe, de l'AppImage et du Flatpak
```

</details>

## Licence et remerciements

Omni est un logiciel libre, publié sous licence **GNU GPL version 3 ou ultérieure** (voir le fichier [`LICENSE`](LICENSE)).

<details>
<summary><b>Les travaux libres sur lesquels il repose</b></summary>

- [Electron](https://www.electronjs.org/) et [electron-builder / electron-updater](https://www.electron.build/) (licence MIT) ;
- les icônes [Phosphor](https://phosphoricons.com/) (licence MIT ; le texte est à côté : `src/shared/LICENCE-Phosphor.txt`) ;
- [Legendary](https://github.com/legendary-gl/legendary) (Epic), [gogdl](https://github.com/Heroic-Games-Launcher/heroic-gogdl) (GOG) et
  [Nile](https://github.com/imLinguin/nile) (Amazon), les mêmes petits programmes que ceux de Heroic Games Launcher, téléchargés à la demande ;
- [Aurelia](https://github.com/Drackrath/Aurelia) (Steam, licence GPL-3.0-or-later), téléchargé à la demande lui aussi ;
- les polices Inter, Outfit, JetBrains Mono, Silkscreen et Tektur de la « Roue des choix » (licence [SIL Open Font License 1.1](https://openfontlicense.org/),
  texte dans `src/renderer/roue/OFL-polices.txt`) ;
- la base de [Ludusavi](https://github.com/mtkennerly/ludusavi-manifest), issue de [PCGamingWiki](https://www.pcgamingwiki.com/)
  (licence [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/)), qui indique où chaque jeu range ses sauvegardes.
  Cette base est téléchargée sur ton PC, elle n'est pas distribuée avec Omni ;
- la police [OpenDyslexic](https://opendyslexic.org/) (Abbie Gonzalez, licence [SIL Open Font License 1.1](https://openfontlicense.org/)), fournie telle quelle dans
  `src/assets/fonts/` pour l'option « OpenDyslexic » d'Options > Accessibilité (le texte de la licence est à côté : `OFL-OpenDyslexic.txt`) ;
- pour les livres : [PDF.js](https://mozilla.github.io/pdf.js/) (licence Apache 2.0), [libarchive](https://www.libarchive.org/) (licence BSD),
  [fflate](https://github.com/101arrowz/fflate) (licence MIT) et la police [Literata](https://github.com/googlefonts/literata)
  (licence [SIL Open Font License 1.1](https://openfontlicense.org/)) ; les textes des licences sont joints dans `src/lecture/books/`.

</details>

Omni n'est affilié à aucun des services cités (Steam, Epic Games, GOG, Amazon, EA, Ubisoft, Battle.net, Xbox, Rockstar, Discord) ;
ces noms appartiennent à leurs propriétaires. Il n'est pas affilié non plus aux plateformes de la page Multimédia
(Netflix, Prime Video, HBO Max, Disney+, Spotify) : leurs sites s'ouvrent dans le navigateur de ton PC.
Les antipubs [AdGuard](https://github.com/AdguardTeam/AdguardBrowserExtension) et [uBlock Origin](https://github.com/gorhill/uBlock) (GPL-3.0)
sont des projets indépendants : Omni les télécharge sur ton PC sans les modifier, ne les inclut pas et n'est affilié à aucun des deux.
