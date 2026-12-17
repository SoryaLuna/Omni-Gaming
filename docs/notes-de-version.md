## Omni Gaming 1.1.0

Correctif Linux : installation des jeux GOG, Epic et Amazon par Heroic, détection et lancement des jeux EA et Battle.net installés avec Faugus Launcher ou Lutris, et position de la liste conservée dans le Panorama. Windows et Linux partagent le même numéro de version.

### Nouveautés

**Linux : Heroic**
- **Installer** sur un jeu GOG, Epic ou Amazon ouvre Heroic sur ce jeu (Flatpak ou paquet de la distribution) au lieu des launchers officiels, absents sous Linux.
- Heroic demande lui-même de confirmer l'installation ; la connexion à la boutique se fait dans Heroic.
- **Mettre à jour** ouvre Heroic pour ces trois boutiques.
- Message clair quand Heroic est introuvable.

**Linux : Faugus Launcher**
- Ajout de la lecture de la liste des jeux de Faugus Launcher (`games.json`, installation native ou Flatpak, ancien et nouvel emplacement).
- Les jeux EA, Battle.net et des autres boutiques installés avec Faugus passent à « installé » après une synchronisation.
- Lancement avec **Jouer** par `faugus-launcher --game <identifiant>`, au bureau comme en mode console.
- Ajout de la ligne « lu dans Faugus Launcher » dans le rapport de détection (**Options → Outils**).

**Linux : Lutris**
- Reconnaissance des jeux Battle.net, Epic (`egs`) et itch.io installés avec Lutris.

**Bibliothèque**
- Mode **Panorama** (Windows et Linux) : retour d'une fiche de jeu au même endroit de la liste, au lieu du haut de la liste.

**Autres**
- Linux : le bouton **Jouer** s'affiche pour un jeu vu par Heroic, Lutris ou Faugus même quand le launcher d'origine (EA, Battle.net) n'a pas de lien de lancement.
- Linux : un jeu vu par plusieurs programmes garde le premier (Heroic, puis Lutris, puis Faugus).
- Linux : les programmes ouverts depuis l'AppImage ne reçoivent plus les dossiers internes de l'AppImage.

### À savoir

> [!NOTE]
> Heroic doit être installé et connecté à la boutique concernée. Faugus Launcher et Lutris sont lus sans rien modifier dans leurs fichiers.

**Mise à jour depuis la 1.0.0 :**
- Linux : une synchronisation (**Synchroniser**) suffit pour que les jeux de Faugus soient reconnus.
- Aucun jeu et aucun réglage n'est modifié.

> [!WARNING]
> Version validée par tests automatiques et simulations, pas encore sur matériel réel : Heroic, Faugus Launcher et Lutris réels (la commande `faugus-launcher --game` vient du code source de Faugus, non essayée), Windows, Linux (dont Wayland), manette.

### Télécharger
- **Windows** : `OmniGaming-1.1.0-installateur.exe`
- **Linux** : `OmniGaming-1.1.0-x86_64.AppImage`
