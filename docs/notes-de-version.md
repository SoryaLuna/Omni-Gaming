## Omni Gaming 1.3.0

Linux fait désormais ce que fait Windows : version Flatpak, installation des jeux, Proton, sauvegardes. Messages, launchers et nombreux correctifs pour les deux. Windows et Linux partagent le même numéro de version.

### Nouveautés

**Flatpak (Linux)**
- Nouveau fichier `.flatpak`, en plus de l'AppImage.
- Accès aux disques, à Steam, à Proton et aux launchers installés sur le PC.
- Mise à jour automatique et désinstallation depuis Omni Gaming.
- Reprise de la bibliothèque et, en principe, des connexions de l'AppImage.

**Launchers**
- Étape **Tes launchers de jeux** dans l'écran de bienvenue, et rubrique **Options → Launchers**.
- Affichage du système détecté et des launchers déjà présents.
- Installation à la demande des launchers manquants : `winget` sous Windows, Flatpak sous Linux.
- Accès à la page officielle quand l'installation automatique n'est pas possible.
- Encadré **Important** indiquant les jeux qui ont besoin de leur launcher.

**Lancement**
- Réglage **Ouvrir Steam caché quand Omni Gaming démarre** (désactivé par défaut).
- **Jouer** sur un jeu Steam : démarrage de Steam sans sa fenêtre, près de l'horloge (Windows et Linux).
- Linux : recopie dans `journal.txt` des messages utiles de Proton au lancement d'un jeu Epic, GOG ou Amazon, sans jeton ni nom de compte.

**Jeux Steam sous Linux**
- Installation depuis Omni, avec connexion par QR code ou identifiants saisis dans Omni.
- Choix du disque, et de l'installation **Via Omni** ou **Via Steam**.
- Installation de la version Linux du jeu quand elle existe (Steam et GOG).

**Proton**
- Détection des Proton déjà présents (Steam, système, Heroic, Lutris).
- Téléchargement de GE-Proton, Proton-CachyOS et UMU-Proton, avec vérification.
- Choix à l'installation, sur la fiche du jeu et dans **Options → Proton**.
- Téléchargement d'`umu-launcher` quand le système ne l'a pas.

**EA, Ubisoft, Battle.net, Rockstar**
- Détection des launchers et de leurs jeux dans Faugus et Lutris.
- **Installer** ouvre le launcher officiel, ou à défaut Faugus ou Lutris.

**Sauvegardes et page Système (Linux)**
- Sauvegardes des jeux Windows lancés avec Proton ou Wine : Omni Gaming, Steam, Heroic, Lutris et Faugus.
- Restauration sous Linux d'une copie faite sous Windows, dans le dossier Proton du jeu (après un premier lancement).
- Page **Système** : distribution, modèle du PC, carte graphique, disques et cœurs du processeur.

**Messages et système**
- Prise en compte du compteur affiché dans le titre des pages Discord, Element et Chat Steam.
- Chargement au démarrage des pages de discussion déjà ouvertes et réglées sur **Rester ouvert**.
- Interrupteurs des pages de discussion dans un menu déroulant **Réglages**, affiché par-dessus la page.
- Pop-up des messages placé au même endroit que le panneau des téléchargements : en bas à droite au bureau, en haut à droite en mode console.
- `journal.txt` : indication qu'un message a été signalé et de ce qu'Omni Gaming en a fait, sans expéditeur ni texte.
- Alertes quand des mises à jour du système attendent ; en mode console, **Redémarrer et revenir en mode console**.
- Linux : message de lancement affiché dès le clic sur **Jouer**.
- Linux : **Flatpak** ou **AppImage** indiqué à côté du numéro de version (**Options → Mises à jour et PC**).

**Aide**
- Onglet **Aide** mis à jour : Linux, Flatpak, Proton, launchers, sauvegardes, messages et mises à jour du système.

### Corrections

**Windows et Linux**
- Correction du pop-up des messages qui n'apparaissait pas quand la page de discussion était cachée.
- Messages Discord sans texte : conseil affiché pour activer les notifications dans la page Discord d'Omni Gaming.
- Correction de l'installation des jeux Amazon depuis Omni Gaming, et retéléchargement d'un jeu dont le dossier a disparu.
- Correction d'un jeu GOG désinstallé qui ne se retéléchargeait pas.
- Correction de la lecture des succès Steam, bloquée sur les mêmes jeux à chaque synchronisation.
- Correction du nombre de membres de la **Steam Famille** noté dans `journal.txt`.
- Correction de l'annonce des jeux offerts d'une seule journée sur Epic.
- Détection plus rapide de la fermeture d'un jeu.
- **Économie d'énergie** automatique : activation dès que le PC portable est débranché.
- **Effacer le journal** : vérification du résultat et message plus précis.
- Message plus clair quand Steam doit être fermé, ou quand **Installer** ne peut pas lancer le téléchargement.
- Correction des boutons qui recouvraient le nom de la plateforme sur la page **Connexion**.

**Linux**
- Sauvegardes des jeux Windows introuvables.
- Jeux Epic, GOG et Amazon qui ne démarraient pas (`umu-launcher`, `steam-run`, démarrage hors de l'AppImage).
- Message **D3D Error** de certains jeux, dont 20XX (ajout des `d3dcompiler_47` et `d3dcompiler_43` de Microsoft).
- Double lancement d'un jeu après un clic sur **Jouer**.
- Reprise d'une copie d'un jeu Epic, GOG ou Amazon trouvée sur le disque, au lieu d'un refus de la lancer.
- Jeux GOG démarrés dans le dossier demandé par GOG.
- Lancement d'un jeu Steam, Heroic, Faugus ou Lutris depuis Omni Gaming, et fenêtre **Sélectionnez une application** avec Heroic.
- Détection d'un jeu en cours, temps de jeu et **Forcer la fermeture** avec Proton.
- Dossier d'installation des jeux sur GLF-OS et NixOS.
- AppImage ouverte sans FUSE 2 (CachyOS et Fedora récentes).
- KDE : retour d'Omni Gaming devant à la fin d'une partie.
- Jeux de l'application itch installée en Flatpak pris en compte.
- **Ajouter un jeu** ne propose plus les fichiers `.lnk` et `.cmd`, et la page Système ne mentionne plus Windows.

### À savoir

> [!IMPORTANT]
> Le launcher doit être installé pour lancer un jeu Steam, EA, Ubisoft, Battle.net, Rockstar ou Xbox. Les jeux Epic, GOG et Amazon téléchargés avec Omni Gaming s'en passent, sauf ceux qui demandent le launcher de leur éditeur.

> [!NOTE]
> Sous Linux, le premier lancement d'un jeu Windows peut prendre plusieurs minutes, le temps que Proton se prépare. Les jeux Xbox / Microsoft Store ne fonctionnent pas sous Linux, ni certains jeux protégés par un anti-triche.

> [!NOTE]
> Cliquer sur **Installer** un launcher vaut acceptation des conditions de son éditeur. La version Flatpak de Steam est préparée par la communauté, pas par Valve.

**Mise à jour depuis la 1.2.0 :**
- Windows et AppImage : mise à jour automatique depuis Omni Gaming.
- Linux, pour passer au Flatpak : installer le fichier `.flatpak`, puis ne pas ouvrir les deux versions en même temps.

> [!WARNING]
> La version Linux a surtout été essayée sur GLF-OS (KDE Plasma), pas encore sur matériel réel avec Bazzite, CachyOS ni GNOME. Les messages reçus sous Windows ou pendant un jeu et les alertes de mise à jour du système restent aussi à vérifier.

### Télécharger
- **Windows** : `OmniGaming-1.3.0-installateur.exe`
- **Linux** : `OmniGaming-1.3.0-x86_64.AppImage`
- **Linux (Flatpak)** : `OmniGaming-1.3.0-x86_64.flatpak`
