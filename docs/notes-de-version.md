## Omni 2.0.0

Application **Android**, échange avec le téléphone par QR code, cartes redessinées, page **Lecture**, **Premier démarrage du PC** et mode console revu. Windows, Linux et Android partagent le même numéro de version.

### Nouveautés

**Android et téléphone**
- Application **Omni** pour Android : jeux, collections, roue, boosters, classeur, Multimédia et Lecture.
- Échange entre le PC et le téléphone par QR code : listes, roues, cartes et lectures ; les cartes des deux côtés s'additionnent.

**Cartes**
- Nouvelle apparence des cartes des boosters, pour les sept raretés et le dos.
- **Classeur** : pages qui se tournent autour des anneaux, avec un bruit de papier désactivable, au bureau comme en mode console.

**Bureau**
- Nouveau menu et page **Accueil**.
- Écran **Bienvenue sur Omni 2.0** au premier lancement.

**Mode console**
- Styles **PS5** et **Xbox**.
- Clavier à l'écran pour les champs, la Boutique, le Social, la Lecture et les sites de Multimédia.
- **Options** rangées comme au bureau, avec **Rechercher un réglage**.
- Page **Cartes** : QR code du téléphone avec la touche **X** de la manette.

**Lecture et Premier démarrage**
- Page **Lecture** dans **Multimédia** : sites ajoutés par la personne, reprise de la lecture, synchronisation par QR code ou Koofr.
- **Premier démarrage du PC** : logiciels, réglages annulables et mises à jour, sous Windows et Linux.

**Linux**
- Prise en charge de GNOME, en plus de KDE Plasma.
- CachyOS : installation en Flatpak ou depuis les dépôts et l'AUR.
- La manette sert de souris dans les sites de Multimédia ; bouton **Autoriser la manette** quand le système le refuse.
- Bouton **Ouvrir le pare-feu** quand le téléphone ne joint pas le PC.

### Corrections

- GLF OS et NixOS : jeux Epic, GOG et Amazon qui ne se lançaient pas sans le Steam du système.
- Linux : Steam en Flatpak qui ne pouvait pas être redémarré par Omni ; Omni qui restait réduit quand un jeu ne démarrait pas.
- Manette : déplacements qui sautaient une rangée ou bloquaient, dont le curseur du volume en style PS5.
- Manette : sélection perdue à l'ouverture des **Boutiques** en mode console.

### À savoir

> [!NOTE]
> Les fichiers s'appellent désormais `Omni-…` : le nom « Omni Gaming » devient « Omni ».

**Mise à jour depuis la 1.4.0 :**
- Windows : icône de la barre des tâches à épingler de nouveau si elle ne répond plus.
- Flatpak : nouvelle version à installer une fois à la main (nouveau nom de fichier).
- NixOS et GLF OS : au premier jeu Epic, GOG ou Amazon, Omni installe `umu-launcher` avec Nix.

> [!WARNING]
> Une partie des nouveautés n'a été essayée que sur une machine d'essai, pas encore sur matériel réel : boutons du pare-feu et de la manette sous Linux, installation automatique d'`umu-launcher` sur GLF OS, écran de bienvenue et dernières retouches du mode console.

### Télécharger
- **Windows** : `Omni-2.0.0-installateur.exe`
- **Linux** : `Omni-2.0.0-x86_64.AppImage`
- **Linux (Flatpak)** : `Omni-2.0.0-x86_64.flatpak`
- **Android** : `OmniAndroid-2.0.0.apk`
