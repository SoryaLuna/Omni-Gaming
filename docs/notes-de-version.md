## Omni Gaming 1.2.0

Installation des jeux depuis Omni Gaming, **Roue des choix**, page **Pour toi**, mode console enrichi et protections renforcées. Windows et Linux partagent le même numéro de version.

### Nouveautés

**Installer et gérer les jeux (Windows)**
- Installation des jeux Epic, GOG, Amazon et Steam depuis Omni Gaming, avec choix du disque.
- Page **Téléchargements** : file d'attente, pause, reprise, changement d'ordre et reprise au démarrage.
- Mise à jour, vérification des fichiers, choix des DLC et désinstallation des jeux installés par Omni.
- Choix de la méthode quand plusieurs sont possibles (Omni, Heroic, Steam, Aurelia).
- Passage automatique à « installé » et désinstallation d'un jeu même sans son launcher.

**Steam**
- Connexion aux téléchargements par QR code, ou par nom de compte, mot de passe et code Steam Guard tapés dans Omni.
- Lecture des jeux possédés avec cette même connexion.

**Roue des choix**
- Roue intégrée au mode bureau et au mode console, utilisable à la manette, avec image à partager.
- Mode **Booster** : paquet de 10 cartes à déchirer.

**Pour toi et fiches de jeu**
- Page **Pour toi** : notifications, jeux offerts, liste de souhaits Steam, statistiques, captures d'écran et amis Steam.
- Fiche : suivi, jaquette personnalisée, liste des DLC, actualités Steam, compatibilité ProtonDB et Steam Deck.

**Mode console**
- Cinq sections, curseur à la manette (R3 et pavé tactile Sony) et boutons échangeables.
- Sons façon PS5 et Xbox, écran de veille, choix de l'écran et fermeture forcée d'un jeu.

**Réglages et données**
- Options du mode bureau rangées par rubriques, avec un menu à gauche.
- Thèmes séparés pour le bureau et la console, raccourcis clavier réglables, économie d'énergie.
- Raccourcis de jeux (Bureau, menu) et ajout à Steam.
- Import depuis Heroic et GOG Galaxy, export CSV ou JSON, synchronisation par un dossier.
- Remise à zéro, désinstallation et réinstallation depuis Omni ; **Tout supprimer** avec copie de sécurité.
- Pop-ups des messages Discord, Element et chat Steam.

**Sécurité et vie privée**
- Accord demandé, à l'import d'une sauvegarde, avant tout changement d'un programme de lancement.
- Nom du site affiché dans le titre des fenêtres de connexion et de paiement.
- Retrait des outils de diagnostic ouverts par `F12` et `Ctrl+Maj+I`.
- Identifiants de compte retirés de l'écran et nom d'utilisateur masqué dans `journal.txt`.

**Linux**
- Installation directe des jeux Epic, GOG et Amazon avec Proton (`umu-run`) ou Wine, ou par Heroic au choix.

### Corrections
- Correction des DLC GOG affichés comme des jeux.
- Correction d'un jeu GOG installé affiché « Lancement non configuré ».
- Correction d'une fiche de jeu qui se rechargeait sans fin avec les succès Steam.
- Correction du message « Steam ne répond pas » affiché à tort.
- Correction de la zone blanche affichée par une boutique sans connexion Internet.

### À savoir

> [!NOTE]
> L'écran de bienvenue s'affiche une fois pour tout le monde après cette mise à jour.

> [!NOTE]
> Les téléchargements Steam demandent une connexion à part. Un mot de passe tapé dans Omni est donné à l'outil Aurelia puis oublié : ni enregistré, ni noté dans le journal. Le QR code évite de le taper.

**Mise à jour depuis la 1.1.0 :**
- Bibliothèque avec des jeux GOG : lancer une synchronisation pour retirer les DLC.
- Windows, version ZIP épinglée à la barre des tâches : détacher l'ancienne icône, puis épingler la nouvelle.

> [!WARNING]
> Une partie des nouveautés n'est vérifiée que par des tests automatiques, pas encore sur matériel réel (Linux, certaines boutiques et manettes).

### Télécharger
- **Windows** : `OmniGaming-1.2.0-installateur.exe`
- **Linux** : `OmniGaming-1.2.0-x86_64.AppImage`
