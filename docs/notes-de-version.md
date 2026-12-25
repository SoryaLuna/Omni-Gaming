## Omni Gaming 1.4.0

Nouvelle page **Multimédia** (vidéo et musique à la manette), collection de cartes, meilleure prise en charge de CachyOS et de Bazzite, et nombreux correctifs. Windows et Linux partagent le même numéro de version.

### Nouveautés

**Multimédia**
- Nouvelle page **Multimédia** au bureau, et rangée sous la liste des jeux en mode console.
- Netflix, Prime Video, HBO Max, Disney+, Spotify et sites ajoutés à la main, chacun dans une fenêtre à part.
- Navigateurs pris en charge : Chrome, Edge, Brave, Vivaldi, Chromium et Firefox, avec un profil réservé à Omni Gaming.
- Pages commandées à la manette : choix des vignettes, lecture, recherche, volume, plein écran.
- **Select** maintenu : retour à Omni Gaming sans fermer la page.
- **Select + Start** maintenus, ou **Échap** maintenu au clavier : fermeture de la page.
- Choix de l'écran à chaque lancement quand plusieurs écrans sont branchés.
- Mini lecteur affiché quand une page ouverte par Omni Gaming joue quelque chose.
- Minuteur de sommeil.
- Antipub ajouté et réglé automatiquement : AdGuard, uBlock Origin ou **Aucun** au choix.
- Ordre des plateformes et choix de celles de l'accueil avec **Ranger**.
- Plateformes masquées retrouvées avec **Afficher les masquées**, au bureau et en mode console.
- YouTube : ouverture dans une fenêtre ordinaire, pour éviter la coupure des vidéos au bout d'une minute environ.
- Sites à vérification Cloudflare : retenus, puis ouverts directement dans une fenêtre ordinaire.
- Sites ajoutés : publicités surgissantes bloquées, avec la manette ou avec Firefox.
- Windows : manette utilisable comme une souris dans une fenêtre ordinaire.

**Cartes et Roue des choix**
- Sept raretés de cartes, de **Commune** à **Omni** (0,1 %).
- **Pour toi → Collection de cartes** : un booster de plus par heure, huit en réserve au plus, et un classeur des cartes obtenues.
- Roue **Ma bibliothèque**, remplie et actualisée avec les jeux de la bibliothèque.

**Discussions**
- Liens de Discord, Element et Chat Steam ouverts dans le navigateur par défaut.
- Plein écran réel pour les vidéos et les partages d'écran.
- Menu **Réglages** des pages de discussion disponible en mode console.

**Linux**
- CachyOS : installation de Steam, Heroic, Lutris et Faugus Launcher depuis **Options → Launchers**.
- Bazzite : reconnaissance de Steam et de Lutris livrés avec le système.
- Flatpak : dossier de données gardé d'une ouverture à l'autre, sans nouvelle connexion.

### Corrections

**Windows et Linux**
- **Social** et **Boutiques** : nouvel essai automatique après une coupure d'Internet.
- Discord : fermeture de la page après une erreur de certificat ou de proxy.
- Démarrage bloqué par un jeu abîmé dans la bibliothèque (jeu écarté, copie de l'original gardée).
- Antivirus et réseaux d'entreprise : prise en compte des certificats de l'ordinateur.
- Import CSV ou Playnite arrêté par un titre fait seulement de symboles.
- Messages plus clairs : disque plein, dossier protégé, fichier occupé ou introuvable.
- Roue des choix et booster : à-coups avec une grande bibliothèque.
- Thème clair et version anglaise : contrastes et textes corrigés.

**Linux**
- Bazzite : installation des jeux Epic, GOG et Amazon.
- Téléchargement de Proton interrompu qui laissait un dossier caché.
- Installation d'un jeu Epic bloquée par le calcul de la taille des autres jeux.

**Sécurité**
- Fabrication des fichiers publiés avec des outils figés et vérifiés un par un.
- Interrupteurs de développement d'Electron fermés dans le programme installé.
- `journal.txt` : codes et jetons retirés des dernières lignes des outils de téléchargement.

### À savoir

> [!NOTE]
> Les connexions aux plateformes se font dans le navigateur : Omni Gaming ne voit ni identifiant ni mot de passe. Aucune protection (DRM) n'est modifiée.

> [!NOTE]
> Sous Linux, la plupart des plateformes de vidéo se limitent à 1080p, ou moins. Certains services interdisent les bloqueurs de publicité : **Aucun** désactive l'antipub.

- YouTube et sites sans la manette : ouverture avec Firefox s'il est installé ; connexion à refaire si elle avait été faite dans un autre navigateur.
- YouTube sous Linux : souris et clavier.
- Première ouverture de Firefox : conditions d'utilisation à lire, puis **Continuer**.

**Mise à jour depuis la 1.3.0 :**
- Windows, AppImage et Flatpak : mise à jour automatique depuis Omni Gaming ; jeux et réglages conservés.

> [!WARNING]
> Versions d'essai utilisées sous Windows et sur GLF-OS, plus anciennement sur Bazzite et CachyOS. Les derniers changements (YouTube, plateformes masquées) ont été essayés sur une machine de test, pas encore sur matériel réel. Choix de l'écran sous Linux : pas essayé avec deux vrais écrans.

### Télécharger
- **Windows** : `OmniGaming-1.4.0-installateur.exe`
- **Linux** : `OmniGaming-1.4.0-x86_64.AppImage`
- **Linux (Flatpak)** : `OmniGaming-1.4.0-x86_64.flatpak`
