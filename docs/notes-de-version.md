## Omni Gaming 1.0.0

Première version stable : deux langues, accueil guidé, prise en charge d'itch.io, nouveaux affichages de la bibliothèque et mode console enrichi, après un audit complet du code (sécurité, fiabilité, mémoire). Windows et Linux partagent le même numéro de version.

### Nouveautés

**Langues**
- Ajout de l'anglais (**English (United States)**), au bureau comme en mode console.
- Boutiques et Social ouverts dans la langue choisie.
- Choix de la langue dans **Options → Général → Langue**, avec application immédiate.
- Journal technique et rapports de diagnostic conservés en français.

**Accueil**
- Ajout d'un écran de bienvenue pas à pas : langue, mode bureau ou console, connexion des comptes, mises à jour, conseils.
- Affichage à la première installation et une fois pour les mises à jour depuis la 0.40.3 ou une version antérieure.

**itch.io**
- Prise en charge de la connexion par clé API (aucun mot de passe n'est lu).
- Ajout des jeux possédés et des jeux installés avec l'application itch.
- Ajout de la boutique itch.io dans **Boutiques**.

**Bibliothèque**
- Ajout des affichages **Liste** (une ligne par jeu) et **Détail** (tableau triable par colonne).
- Favoris toujours affichés en premier, quel que soit le tri.
- Ajout du filtre **Logiciel** (détection automatique ou choix manuel sur la fiche).
- Ajout de la place nécessaire et de la place utilisée sur la fiche d'un jeu.

**Mode console**
- Ajout du choix du style des sons.
- Ajout d'une barre de volume dans le Centre de contrôle (carte **Son**) : curseur, molette, bouton pour couper et rétablir le son (**X** à la manette, **D** au clavier).
- Ajout de trois styles d'icônes, avec un aperçu des trois dans **Options → Mode console**.
- Ajout de petites lumières flottantes en fond, avec interrupteur.
- Ajout d'un indicateur de batterie sur PC portable.
- Réordonnancement des onglets de la bibliothèque (**Logiciel**, **itch.io**…).
- Affichage du clavier en QWERTY avec l'anglais.

**Sécurité**
- Clés API Steam et itch.io déplacées hors de **Mes Données**, dans un fichier privé du profil de l'application.
- Import d'une sauvegarde : liste des programmes à lancer qu'elle contient et seconde confirmation avant de les importer.
- Publication : permissions du workflow GitHub limitées au strict nécessaire.

**Fiabilité**
- Windows : lancement correct des fichiers `.bat` et `.cmd` (via `cmd.exe`).
- Jaquettes itch.io de nouveau affichées.
- Mode console : suppression de la bande d'image visible sous la barre du haut (Bibliothèque, Social, Boutiques).
- Erreur inattendue : message avec choix de continuer ou de redémarrer Omni Gaming (trois fois au plus par session).
- Un échec d'enregistrement après le lancement d'un jeu n'interrompt plus le lancement.
- Trois copies `.corrompu` au plus conservées par fichier de données.
- Linux : cause de l'absence de bac à sable notée dans `~/.local/state/omni-gaming/lanceur.log`.

**Mémoire**
- Bibliothèque (bureau et console) : seules les cartes proches de l'écran gardent leur contenu, quelle que soit la taille de la collection.
- Pages Boutiques et Social inutilisées fermées après 10 minutes (Discord, Element et les pages qui jouent du son restent ouverts).
- Quitter la page Options libère désormais ses écouteurs.

**Autres**
- Ajout de **Ctrl + R** : redémarrage d'Omni Gaming après confirmation, dans le même mode.
- Ajout de réponses d'aide sur la mémoire, la langue et itch.io.
- Succès Steam : correction du nombre qui changeait d'une valeur à l'autre.
- Nettoyage du code inutilisé (styles, constantes, canal interne).

### À savoir

> [!NOTE]
> Mémoire : quelques centaines de Mo au repos, jusqu'à environ 2 Go avec les boutiques et le Social ouverts. **Ctrl + R** la libère.

**Mise à jour depuis la 0.40.3 :**
- L'écran de bienvenue s'affiche une fois ; chaque étape peut être passée.
- Les clés API Steam et itch.io sont déplacées automatiquement dans le fichier privé au premier démarrage.
- Langue : français par défaut, modifiable dans **Options → Général → Langue**.
- Aucun jeu et aucun réglage n'est modifié.

> [!WARNING]
> Version validée par tests automatiques et simulations, pas encore sur matériel réel : Windows (dont les fichiers `.bat` et la mémoire réelle), Linux (dont Wayland et le lanceur), manette, son, carte graphique (lumières), batterie, compte et application itch réels. Les dossiers d'installation d'itch autres que ceux par défaut ne sont pas lus. Les textes anglais ont été traduits par Claude : une relecture par un anglophone est conseillée.

### Télécharger
- **Windows** : `OmniGaming-1.0.0-installateur.exe`
- **Linux** : `OmniGaming-1.0.0-x86_64.AppImage`
