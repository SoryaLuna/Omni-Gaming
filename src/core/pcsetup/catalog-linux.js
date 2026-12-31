'use strict';
// « Premier démarrage » sous Linux (1.4.7) : la liste fermée de ce qu'Omni sait installer et régler sur GLF OS, Bazzite, CachyOS et les autres Linux.
// Reprise du projet « Premier Démarrage Linux » de l'auteur (identifiants Flathub vérifiés, réglages de KDE et de GNOME). Les noms des paquets Nix
// ont été vérifiés dans NixOS 26.11. Module pur : ce qui part dans une commande sort uniquement de ces tableaux.

const CATEGORIES = [
  { id: 'nav', name: 'Navigateurs', desc: 'Pour aller sur internet.' },
  { id: 'bur', name: 'Bureautique', desc: 'Suites bureautiques et lecteurs PDF.' },
  { id: 'com', name: 'Communication', desc: 'Discussion vocale, messagerie et courriel.' },
  { id: 'jeu', name: 'Jeux', desc: 'Launchers, Minecraft et outils pour jouer.' },
  { id: 'cre', name: 'Création', desc: 'Vidéo, 3D, image et son.' },
  { id: 'str', name: 'Streaming', desc: 'Capture et diffusion en direct.' },
  { id: 'uti', name: 'Utilitaires', desc: 'Archives, multimédia et outils du système.' },
  { id: 'per', name: 'Périphériques', desc: 'Lumières, tablettes, souris et volants.' },
  { id: 'dev', name: 'Développement', desc: 'Outils pour programmer.' }
];

// flatpak : identifiant Flathub ; nix : attribut de nixpkgs ('' : pas proposé sous cette forme) ; bins : programmes qui prouvent que c'est déjà là.
const s = (id, cat, name, desc, flatpak, nix, bins, extra) => Object.assign({ id, cat, name, desc, flatpak: flatpak || '', nix: nix || '', bins: bins || [], unfree: false, warn: '' }, extra || {});
const U = { unfree: true };
const HW = { warn: 'Il faut aussi un réglage du système pour voir ton matériel : Omni ne le fait pas.' };

const SOFTWARE = [
  s('firefox', 'nav', 'Mozilla Firefox', 'Navigateur libre de Mozilla', 'org.mozilla.firefox', 'firefox', ['firefox']),
  s('chrome', 'nav', 'Google Chrome', 'Navigateur de Google', 'com.google.Chrome', 'google-chrome', ['google-chrome-stable', 'google-chrome'], U),
  s('vivaldi', 'nav', 'Vivaldi', 'Navigateur très personnalisable', 'com.vivaldi.Vivaldi', 'vivaldi', ['vivaldi', 'vivaldi-stable'], U),
  s('tor', 'nav', 'Tor Browser', 'Navigation anonyme avec le réseau Tor', 'org.torproject.torbrowser-launcher', 'tor-browser', ['tor-browser', 'torbrowser-launcher']),
  s('libre', 'bur', 'LibreOffice', 'Suite bureautique libre et complète', 'org.libreoffice.LibreOffice', 'libreoffice', ['libreoffice', 'soffice']),
  s('onlyoffice', 'bur', 'ONLYOFFICE', 'Suite compatible avec Microsoft Office', 'org.onlyoffice.desktopeditors', 'onlyoffice-desktopeditors', ['onlyoffice-desktopeditors', 'desktopeditors']),
  s('okular', 'bur', 'Okular', 'Lecteur de PDF et de documents', 'org.kde.okular', 'kdePackages.okular', ['okular']),
  s('pdfarranger', 'bur', 'PDF Arranger', 'Réunir, découper et ranger des pages de PDF', 'com.github.jeromerobert.pdfarranger', 'pdfarranger', ['pdfarranger']),
  s('discord', 'com', 'Discord', 'Discussion vocale et écrite', 'com.discordapp.Discord', 'discord', ['Discord', 'discord'], U),
  s('element', 'com', 'Element', 'Messagerie chiffrée Matrix', 'im.riot.Riot', 'element-desktop', ['element-desktop']),
  s('thunderbird', 'com', 'Thunderbird', 'Courriel de Mozilla', 'org.mozilla.thunderbird', 'thunderbird', ['thunderbird']),
  s('telegram', 'com', 'Telegram', 'Messagerie instantanée', 'org.telegram.desktop', 'telegram-desktop', ['Telegram', 'telegram-desktop']),
  s('whatsapp', 'com', 'WhatsApp (ZapZap)', 'WhatsApp dans une application, à relier à ton téléphone', 'com.rtosta.zapzap', 'zapzap', ['zapzap']),
  s('signal', 'com', 'Signal', 'Messagerie chiffrée pour la vie privée', 'org.signal.Signal', 'signal-desktop', ['signal-desktop']),
  s('steam', 'jeu', 'Steam', 'Jeux de Valve', 'com.valvesoftware.Steam', 'steam', ['steam'], U),
  s('heroic', 'jeu', 'Heroic Games Launcher', 'Epic, GOG et Amazon dans une seule interface', 'com.heroicgameslauncher.hgl', 'heroic', ['heroic']),
  s('lutris', 'jeu', 'Lutris', 'Jeux Windows et émulateurs', 'net.lutris.Lutris', 'lutris', ['lutris'], U),   // le paquet Nix embarque Steam (non libre)
  s('faugus', 'jeu', 'Faugus Launcher', 'Lancer des jeux Windows avec Proton', 'io.github.Faugus.faugus-launcher', 'faugus-launcher', ['faugus-launcher']),
  s('prism', 'jeu', 'Prism Launcher', 'Launcher pour Minecraft', 'org.prismlauncher.PrismLauncher', 'prismlauncher', ['prismlauncher']),
  s('xiv', 'jeu', 'XIVLauncher', 'Launcher pour Final Fantasy XIV', 'dev.goats.xivlauncher', 'xivlauncher', ['XIVLauncher.Core', 'xivlauncher'], U),
  s('protonup', 'jeu', 'ProtonUp-Qt', 'Installer les versions de Proton', 'net.davidotek.pupgui2', 'protonup-qt', ['protonup-qt']),
  s('goverlay', 'jeu', 'Goverlay', 'Réglages de l\'affichage en jeu (MangoHud)', 'io.github.benjamimgois.goverlay', 'goverlay', ['goverlay']),
  s('audacity', 'cre', 'Audacity', 'Montage du son', 'org.audacityteam.Audacity', 'audacity', ['audacity']),
  s('blender', 'cre', 'Blender', 'Modélisation et animation 3D', 'org.blender.Blender', 'blender', ['blender']),
  s('gimp', 'cre', 'GIMP', 'Retouche d\'images', 'org.gimp.GIMP', 'gimp', ['gimp']),
  s('krita', 'cre', 'Krita', 'Peinture numérique', 'org.kde.krita', 'krita', ['krita']),
  s('inkscape', 'cre', 'Inkscape', 'Dessin vectoriel', 'org.inkscape.Inkscape', 'inkscape', ['inkscape']),
  s('kdenlive', 'cre', 'Kdenlive', 'Montage vidéo', 'org.kde.kdenlive', 'kdePackages.kdenlive', ['kdenlive']),
  s('davinci', 'cre', 'DaVinci Resolve', 'Montage vidéo, version gratuite', '', 'davinci-resolve', ['davinci-resolve'], { unfree: true, warn: 'Très gros téléchargement.', page: 'https://www.blackmagicdesign.com/products/davinciresolve' }),
  s('obs', 'str', 'OBS Studio', 'Capture et diffusion en direct', 'com.obsproject.Studio', 'obs-studio', ['obs']),
  s('streamcontroller', 'str', 'StreamController', 'Réglage des touches Stream Deck', 'com.core447.StreamController', 'streamcontroller', ['streamcontroller'], HW),
  s('ark', 'uti', 'Ark', 'Archives ZIP, 7z, RAR (KDE)', 'org.kde.ark', 'kdePackages.ark', ['ark']),
  s('7zip', 'uti', '7-Zip', 'Archives, en ligne de commande', '', '_7zz', ['7zz', '7z'], { page: 'https://www.7-zip.org/download.html' }),
  s('unrar', 'uti', 'UnRAR', 'Ouvrir les archives RAR', '', 'unrar', ['unrar'], Object.assign({ page: 'https://www.rarlab.com/rar_add.htm' }, U)),
  s('peazip', 'uti', 'PeaZip', 'Archives avec une fenêtre', 'io.github.peazip.PeaZip', 'peazip', ['peazip']),
  s('vlc', 'uti', 'VLC', 'Lecteur vidéo et musique universel', 'org.videolan.VLC', 'vlc', ['vlc']),
  s('spotify', 'uti', 'Spotify', 'Musique en ligne', 'com.spotify.Client', 'spotify', ['spotify'], U),
  s('kate', 'uti', 'Kate', 'Éditeur de texte', 'org.kde.kate', 'kdePackages.kate', ['kate']),
  s('notepadnext', 'uti', 'Notepad Next', 'Éditeur proche de Notepad++', 'com.github.dail8859.NotepadNext', '', []),
  s('btop', 'uti', 'btop', 'Surveiller le PC dans un terminal', '', 'btop', ['btop'], { page: 'https://github.com/aristocratos/btop' }),
  s('missioncenter', 'uti', 'Mission Center', 'Gestionnaire des tâches graphique', 'io.missioncenter.MissionCenter', 'mission-center', ['missioncenter']),
  s('pika', 'uti', 'Pika Backup', 'Sauvegardes de tes fichiers', 'org.gnome.World.PikaBackup', 'pika-backup', ['pika-backup']),
  s('easyflatpak', 'uti', 'Easy Flatpak', 'Boutique d\'applications Flatpak', 'org.dupot.easyflatpak', '', []),
  s('proton', 'uti', 'Proton Pass', 'Gestionnaire de mots de passe chiffré', 'me.proton.Pass', 'proton-pass', ['proton-pass']),
  s('bitwarden', 'uti', 'Bitwarden', 'Gestionnaire de mots de passe libre et chiffré', 'com.bitwarden.desktop', 'bitwarden-desktop', ['bitwarden']),
  s('keepassxc', 'uti', 'KeePassXC', 'Mots de passe gardés sur le PC, sans compte', 'org.keepassxc.KeePassXC', 'keepassxc', ['keepassxc']),
  s('anydesk', 'uti', 'AnyDesk', 'Prise de contrôle à distance', 'com.anydesk.Anydesk', 'anydesk', ['anydesk'], U),
  s('rustdesk', 'uti', 'RustDesk', 'Accès à distance libre', 'com.rustdesk.RustDesk', 'rustdesk-flutter', ['rustdesk']),
  s('openrgb', 'per', 'OpenRGB', 'Lumières de ton matériel', 'org.openrgb.OpenRGB', 'openrgb', ['openrgb'], HW),
  s('opentablet', 'per', 'OpenTabletDriver', 'Tablettes graphiques', 'net.opentabletdriver.OpenTabletDriver', 'opentabletdriver', ['otd'], HW),
  s('solaar', 'per', 'Solaar', 'Souris et claviers Logitech', 'io.github.pwr_solaar.solaar', 'solaar', ['solaar'], HW),
  s('oversteer', 'per', 'Oversteer', 'Réglage des volants', 'io.github.berarma.Oversteer', 'oversteer', ['oversteer'], HW),
  // 2.1.1 (demandé) : le reste de la liste de « Premier Démarrage Linux ». Sans Flatpak ni paquet Nix : proposés sur CachyOS (AUR), ou par leur page.
  s('inputremapper', 'per', 'Input Remapper', 'Changer les touches des claviers, souris et manettes', '', '', ['input-remapper-gtk'], Object.assign({ page: 'https://github.com/sezanzeb/input-remapper' }, HW)),
  s('tmff2', 'per', 'Pilote Thrustmaster', 'Module du noyau pour les volants Thrustmaster', '', '', [], { page: 'https://github.com/Kimplul/hid-tmff2', warn: 'Il faut les en-têtes du noyau : la compilation peut échouer sur un noyau très récent.' }),
  s('fanatecff', 'per', 'Pilote Fanatec', 'Module du noyau pour les volants Fanatec', '', '', [], { page: 'https://github.com/gotzl/hid-fanatecff', warn: 'Il faut les en-têtes du noyau : la compilation peut échouer sur un noyau très récent.' }),
  s('openoffice', 'bur', 'Apache OpenOffice', 'Suite bureautique libre, version historique', '', '', ['openoffice4'], { page: 'https://www.openoffice.org/download/', warn: 'Le paquet de l\'AUR est signalé périmé : LibreOffice est mieux entretenu.' }),
  s('nexus', 'jeu', 'Nexus Launcher', 'Jeux Xbox et Game Pass sous Linux (projet non officiel)', '', '', [], { page: 'https://github.com/domsvoboda/nexus-launcher/releases' }),
  s('artcraft', 'cre', 'ArtCraft Launcher', 'Alternatives gratuites à des logiciels payants', '', '', [], { page: 'https://github.com/storytold/craft-launcher/releases' }),
  s('appimagetool', 'dev', 'appimagetool', 'Créer des fichiers AppImage', '', '', ['appimagetool'], { page: 'https://github.com/AppImage/appimagetool' }),
  s('vscode', 'dev', 'Visual Studio Code', 'Éditeur de code de Microsoft', 'com.visualstudio.code', 'vscode', ['code'], U),
  s('vscodium', 'dev', 'VSCodium', 'VS Code sans la télémétrie', 'com.vscodium.codium', 'vscodium', ['codium']),
  s('builder', 'dev', 'GNOME Builder', 'Créer des applications GNOME', 'org.gnome.Builder', 'gnome-builder', ['gnome-builder']),
  s('flatpakbuilder', 'dev', 'flatpak-builder', 'Fabriquer des Flatpak', 'org.flatpak.Builder', 'flatpak-builder', ['flatpak-builder']),
  s('extmanager', 'dev', 'Gestionnaire d\'extensions', 'Installer et régler les extensions de GNOME', 'com.mattjakeman.ExtensionManager', '', ['extension-manager']),
  s('flatseal', 'dev', 'Flatseal', 'Régler les droits des Flatpak', 'com.github.tchx84.Flatseal', '', []),
  s('gearlever', 'dev', 'Gear Lever', 'Ranger les AppImage dans le menu', 'it.mijorus.gearlever', 'gearlever', ['gearlever'])
];

// 1.4.9 (demandé : Flatpak et AUR sur CachyOS) : le nom du paquet sur CachyOS, repris du projet « Premier Démarrage Linux » de l'auteur (noms relevés
// sur une vraie machine CachyOS). « aur: » : pris dans l'AUR, sinon dans les dépôts de CachyOS. Le second nom est le paquet du français, et ARCH_ALT
// les autres paquets qui prouvent que le logiciel est déjà là. Aucun logiciel de prise en main à distance n'est pris dans l'AUR (AnyDesk : Flatpak seul).
const ARCH = {
  firefox: ['firefox', 'firefox-i18n-fr'], chrome: ['aur:google-chrome'], vivaldi: ['vivaldi'], tor: ['torbrowser-launcher'],
  libre: ['libreoffice-fresh', 'libreoffice-fresh-fr'], onlyoffice: ['onlyoffice-bin'], okular: ['okular'], pdfarranger: ['pdfarranger'],
  discord: ['discord'], element: ['element-desktop'], thunderbird: ['thunderbird', 'thunderbird-i18n-fr'], telegram: ['telegram-desktop'],
  whatsapp: ['aur:zapzap'], signal: ['signal-desktop'], steam: ['steam'], heroic: ['heroic-games-launcher'], lutris: ['lutris'],
  faugus: ['faugus-launcher'], prism: ['prismlauncher'], xiv: ['aur:xivlauncher-bin'], protonup: ['protonup-qt'], goverlay: ['goverlay'],
  audacity: ['audacity'], blender: ['blender'], gimp: ['gimp'], krita: ['krita'], inkscape: ['inkscape'], kdenlive: ['kdenlive'],
  davinci: ['davinci-resolve'], obs: ['obs-studio'], streamcontroller: ['aur:streamcontroller'], ark: ['ark'], '7zip': ['7zip'], unrar: ['unrar'],
  vlc: ['vlc'], spotify: ['aur:spotify'], kate: ['kate'], notepadnext: ['aur:notepadnext-bin'], btop: ['btop'], missioncenter: ['mission-center'],
  pika: ['pika-backup'], easyflatpak: ['aur:easyflatpak'], proton: ['proton-pass'], bitwarden: ['bitwarden'], keepassxc: ['keepassxc'],
  rustdesk: ['rustdesk'], openrgb: ['openrgb'], opentablet: ['opentabletdriver'], solaar: ['solaar'], oversteer: ['aur:oversteer'],
  vscode: ['aur:visual-studio-code-bin'], vscodium: ['vscodium'], builder: ['gnome-builder'], flatpakbuilder: ['flatpak-builder'],
  flatseal: ['flatseal'], gearlever: ['aur:gearlever'],
  inputremapper: ['aur:input-remapper'], tmff2: ['aur:hid-tmff2-dkms-git'], fanatecff: ['aur:hid-fanatecff-dkms'], openoffice: ['aur:openoffice-bin'], appimagetool: ['aur:appimagetool-bin']
};
const ARCH_ALT = {
  libre: ['libreoffice-still'], onlyoffice: ['onlyoffice'], heroic: ['heroic-games-launcher-bin'], whatsapp: ['zapzap-bin'], xiv: ['xivlauncher'],
  notepadnext: ['notepadnext'], rustdesk: ['rustdesk-bin'], vscodium: ['vscodium-bin'], davinci: ['davinci-resolve-studio'], openrgb: ['openrgb-git'],
  streamcontroller: ['streamcontroller-git'], proton: ['proton-pass-bin'], inputremapper: ['input-remapper-git']
};
for (const x of SOFTWARE) {
  const a = ARCH[x.id];
  if (a) x.arch = { name: a[0].replace(/^aur:/, ''), aur: a[0].startsWith('aur:'), fr: a[1] || '', alt: ARCH_ALT[x.id] || [] };
}

const PROFILES = [
  { id: 'minimal', name: 'Minimal', software: ['firefox', 'chrome', 'vlc'], settings: [] },
  { id: 'bureau', name: 'Bureautique', software: ['firefox', 'chrome', 'libre', 'onlyoffice', 'thunderbird', 'okular', 'vlc'], settings: [] },
  { id: 'gamer', name: 'Gamer', software: ['firefox', 'chrome', 'steam', 'discord', 'heroic', 'lutris', 'faugus', 'protonup', 'goverlay'], settings: [] },
  { id: 'studio', name: 'Studio', software: ['firefox', 'chrome', 'audacity', 'blender', 'gimp', 'krita', 'kdenlive', 'vlc'], settings: [] },
  { id: 'streamer', name: 'Streamer', software: ['firefox', 'chrome', 'obs', 'discord', 'streamcontroller'], settings: [] },
  { id: 'dev', name: 'Développement', software: ['vscode', 'builder', 'flatpakbuilder', 'flatseal', 'gearlever'], settings: [] }
];

// ---------- Réglages du bureau (tous annulables depuis Omni) ----------
// kde : une clé d'un fichier de KDE ; colors : le thème de couleurs de KDE ; gs : une clé de GNOME.
// Chaque choix donne une valeur par clé, dans l'ordre : null retire la clé (KDE), undefined la laisse telle quelle.
// « def » : ce que vaut la clé quand elle n'est pas écrite (pour dire la valeur actuelle). Le premier choix est celui proposé.
// 2.1.1 (demandé) : les mêmes réglages et les mêmes choix que cet outil.
const kde = (file, group, key, def, notify) => ({ type: 'kde', file, group, key, def: def === undefined ? null : def, notify: !!notify });
const gs = (schema, key) => ({ type: 'gs', schema, key, def: null });
const c = (code, label, ...values) => ({ code, label, values });
const t = (id, desktop, name, desc, keys, choices, extra) => Object.assign({ id, desktop, group: desktop, kind: 'keys', name, desc, note: '', keys, choices, closes: '' }, extra || {});

const SETTING_GROUPS = [{ id: 'kde', name: 'KDE Plasma' }, { id: 'gnome', name: 'GNOME' }];

const NUMBERS = Array.from({ length: 36 }, (_, i) => i + 1);

// Les navigateurs proposés par défaut (les mêmes que dans la liste des logiciels) : [fichier .desktop, nom affiché].
const BROWSERS = [['firefox.desktop', 'Firefox'], ['org.mozilla.firefox.desktop', 'Firefox (Flatpak)'], ['google-chrome.desktop', 'Google Chrome'],
  ['com.google.Chrome.desktop', 'Google Chrome (Flatpak)'], ['vivaldi-stable.desktop', 'Vivaldi'], ['com.vivaldi.Vivaldi.desktop', 'Vivaldi (Flatpak)']];

const browser = (desktop) => t(desktop + 'browser', desktop, 'Navigateur par défaut', 'Le navigateur qui s\'ouvre quand tu cliques sur un lien. Seuls les navigateurs installés apparaissent.', [], [], { kind: 'browser' });

const ext = (id, uuid, name, desc, note, extra) => Object.assign({ id: 'gnomeext-' + id, desktop: 'gnome', group: 'gnomeext', kind: 'extension', name, desc, note: note || '', uuid, arch: [], keys: [], closes: '',
  choices: [c('on', 'Activée'), c('off', 'Désactivée')], steps: [] }, extra || {});

// Les réglages que l'on ne fait pas à ta place : les étapes, et le bouton qui ouvre la bonne page.
const guide = (desktop, steps) => ({ id: desktop + 'keyboard', desktop, group: desktop, kind: 'guide', name: 'Ajouter un clavier QWERTY (anglais US)',
  desc: 'Le bureau sait gérer plusieurs claviers : Omni ouvre la bonne page et te dit quoi faire.', note: '', keys: [], choices: [], closes: '', open: 'keyboard', steps });

const SETTINGS = [
  t('kdedark', 'kde', 'Thème clair ou sombre', 'Les couleurs des fenêtres et des applications de KDE, tout de suite.', [{ type: 'colors', def: 'BreezeLight' }],
    [c('dark', 'Sombre', 'BreezeDark'), c('light', 'Clair', 'BreezeLight')]),
  t('kdenumlock', 'kde', 'Pavé numérique à l\'ouverture de la session', 'À ta prochaine ouverture de session.', [kde('kcminputrc', 'Keyboard', 'NumLock', '2')],
    [c('on', 'Allumé', '0'), c('off', 'Éteint', '1'), c('keep', 'Ne pas y toucher', '2')], { note: 'Si le BIOS allume déjà le pavé numérique avant le système, KDE peut ignorer ce réglage.' }),
  t('kdelogout', 'kde', 'Confirmation avant de quitter la session', 'La question « Es-tu sûr ? » à la déconnexion, à l\'arrêt et au redémarrage.', [kde('ksmserverrc', 'General', 'confirmLogout', 'true')],
    [c('no', 'Ne pas demander', 'false'), c('yes', 'Demander confirmation', 'true')], { note: 'Avec Plasma 6, l\'écran « Quitter » peut s\'afficher quand même.' }),
  t('kdesession', 'kde', 'Au démarrage de la session', 'KDE rouvre les applications laissées ouvertes, ou repart de zéro. À ta prochaine ouverture de session.',
    [kde('ksmserverrc', 'General', 'loginMode', 'restorePreviousLogout')],
    [c('empty', 'Repartir d\'une session vide', 'emptySession'), c('last', 'Rouvrir ce qui était ouvert', 'restorePreviousLogout'), c('saved', 'Rouvrir la session enregistrée', 'restoreSavedSession')]),
  t('kdedolphin', 'kde', 'Dossier affiché à l\'ouverture de Dolphin', 'Ton dossier personnel, ou ce qui était ouvert la dernière fois. Ferme Dolphin avant.',
    [kde('dolphinrc', 'General', 'HomeUrl'), kde('dolphinrc', 'General', 'RememberOpenedTabs', 'true')],
    [c('home', 'Toujours mon dossier personnel', null, 'false'), c('last', 'Ce qui était ouvert la dernière fois', null, 'true')], { closes: 'dolphin' }),
  t('kdecorner', 'kde', 'Coin en haut à gauche de l\'écran', 'La vue d\'ensemble quand la souris touche ce coin. À ta prochaine ouverture de session.',
    [kde('kwinrc', 'Effect-overview', 'BorderActivate')], [c('none', 'Aucune action', '9'), c('default', 'Réglage de KDE', null)]),
  t('kdenotif', 'kde', 'Position des notifications', 'Là où les notifications apparaissent à l\'écran.', [kde('plasmanotifyrc', 'Notifications', 'PopupPosition', null, true)],
    [c('default', 'Près de leur icône', null), c('tl', 'En haut à gauche', 'TopLeft'), c('tr', 'En haut à droite', 'TopRight'), c('bl', 'En bas à gauche', 'BottomLeft'), c('br', 'En bas à droite', 'BottomRight')]),
  t('kdewallet', 'kde', 'Portefeuille KDE (mots de passe enregistrés)', 'Il garde les mots de passe de tes applications (Wi-Fi, courriel…). À ta prochaine ouverture de session.',
    [kde('kwalletrc', 'Wallet', 'Enabled', 'true', true)], [c('on', 'Activé', 'true'), c('off', 'Désactivé', 'false')],
    { note: 'Désactivé, les applications ne peuvent plus lire les mots de passe gardés : certaines les redemanderont.' }),
  browser('kde'),
  guide('kde', ['Ouvre les réglages du clavier avec le bouton.', 'Dans « Dispositions », allume « Activer » puis clique sur « Ajouter… ».', 'Choisis « Anglais (US) » sans variante, puis « Appliquer ».', 'Pour changer de clavier : l\'icône du clavier dans la barre des tâches.']),
  t('gnomelogout', 'gnome', 'Confirmation avant de quitter la session', 'La fenêtre qui attend 60 secondes avant d\'éteindre, de redémarrer ou de fermer la session.', [gs('org.gnome.SessionManager', 'logout-prompt')],
    [c('no', 'Ne pas demander', 'false'), c('yes', 'Demander confirmation', 'true')], { note: 'GNOME peut quand même poser la question si une application bloque l\'arrêt.' }),
  t('gnomedark', 'gnome', 'Thème clair ou sombre', 'Les couleurs de GNOME et des applications qui le suivent, tout de suite.', [gs('org.gnome.desktop.interface', 'color-scheme')],
    [c('dark', 'Sombre', "'prefer-dark'"), c('light', 'Clair', "'default'")]),
  t('gnomebuttons', 'gnome', 'Boutons en haut des fenêtres', '« Réduire » et « Agrandir » à côté de « Fermer ».', [gs('org.gnome.desktop.wm.preferences', 'button-layout')],
    [c('all', 'Réduire, agrandir et fermer', "'appmenu:minimize,maximize,close'"), c('close', 'Fermer seulement', "'appmenu:close'")]),
  t('gnomenumlock', 'gnome', 'Pavé numérique à l\'ouverture de la session', 'À ta prochaine ouverture de session.',
    [gs('org.gnome.desktop.peripherals.keyboard', 'numlock-state'), gs('org.gnome.desktop.peripherals.keyboard', 'remember-numlock-state')],
    [c('on', 'Allumé', 'true', 'true'), c('normal', 'Comme GNOME d\'habitude', 'false', 'true')], { note: 'Certaines versions de GNOME ignorent ce réglage.' }),
  t('gnomebattery', 'gnome', 'Pourcentage de la batterie', 'À côté de l\'icône, sur un PC portable.', [gs('org.gnome.desktop.interface', 'show-battery-percentage')],
    [c('show', 'Afficher', 'true'), c('hide', 'Ne pas afficher', 'false')]),
  t('gnometap', 'gnome', 'Toucher le pavé tactile pour cliquer', 'Un simple toucher vaut un clic.', [gs('org.gnome.desktop.peripherals.touchpad', 'tap-to-click')],
    [c('tap', 'Toucher pour cliquer', 'true'), c('press', 'Appuyer pour cliquer', 'false')]),
  t('gnomecorner', 'gnome', 'Coin actif (en haut à gauche)', 'La souris dans ce coin ouvre la vue d\'ensemble.', [gs('org.gnome.desktop.interface', 'enable-hot-corners')],
    [c('off', 'Désactivé', 'false'), c('on', 'Activé', 'true')]),
  t('gnomeworkspaces', 'gnome', 'Nombre d\'espaces de travail', 'Les bureaux virtuels. Avec 1, tout reste sur un seul bureau, comme sous Windows.',
    [gs('org.gnome.mutter', 'dynamic-workspaces'), gs('org.gnome.desktop.wm.preferences', 'num-workspaces')],
    NUMBERS.map(n => c('n' + n, String(n), 'false', String(n))).concat(c('dyn', 'Dynamique (réglage de GNOME)', 'true', undefined)),
    { note: 'En réduisant le nombre, les fenêtres en trop passent dans le dernier espace : rien n\'est fermé.' }),
  browser('gnome'),
  guide('gnome', ['Ouvre les réglages du clavier avec le bouton.', 'Dans « Sources de saisie », clique sur le bouton « + ».', 'Choisis « Anglais (US) » sans variante.', 'Pour changer de clavier : la touche Windows et la barre Espace.']),
  ext('arcmenu', 'arcmenu@arcmenu.com', 'Arc Menu', 'Un menu des applications façon « Démarrer » de Windows.', 'Il lui faut le composant « gnome-menus » (installé avec elle sur CachyOS).', { arch: ['gnome-menus'] }),
  ext('dashtopanel', 'dash-to-panel@jderose9.github.com', 'Dash to Panel', 'Une barre des tâches classique, comme sous Windows.', 'Elle remplace la barre du haut et le dock de GNOME.'),
  ext('nooverview', 'no-overview@fthx', 'No overview', 'Le bureau s\'affiche directement après la connexion, sans la vue d\'ensemble.'),
  ext('tilingshell', 'tilingshell@ferrarodomenico.com', 'Tiling Shell', 'Ranger les fenêtres en mosaïque, comme les dispositions de Windows.'),
  ext('caffeine', 'caffeine@patapon.info', 'Caffeine', 'Une tasse de café en haut de l\'écran : un clic empêche la mise en veille.', 'Pense à l\'éteindre ensuite, sinon le PC ne se met plus en veille.'),
  ext('vitals', 'Vitals@CoreCoding.com', 'Vitals', 'Température, processeur, mémoire et réseau en haut de l\'écran.', 'Il lui faut « libgtop » et « lm_sensors » (installés avec elle sur CachyOS).', { arch: ['libgtop', 'lm_sensors'] }),
  ext('audio', 'quick-settings-audio-panel@rayzeq.github.io', 'Quick Settings Audio Panel', 'Le son, le micro, le volume par application et la musique dans les réglages rapides.', 'Un réglage reste à faire dans l\'extension : « Where the panel should be » sur « In the main panel ».'),
  ext('appindicator', 'appindicatorsupport@rgcjonas.gmail.com', 'AppIndicator and KStatusNotifierItem Support', 'Les icônes de Discord, Steam ou Telegram en haut de l\'écran.', 'Sans elle, une application réduite peut sembler avoir disparu.')
];
SETTING_GROUPS.push({ id: 'gnomeext', name: 'Extensions de GNOME' });
SETTING_GROUPS.push({ id: 'startup', name: 'Démarrage' });   // connexion automatique et menu de démarrage (startup-linux.js)

const byId = (list, id) => list.find(x => x.id === id) || null;

module.exports = {
  CATEGORIES, SOFTWARE, PROFILES, SETTING_GROUPS, SETTINGS, BROWSERS,
  software: (id) => byId(SOFTWARE, id), setting: (id) => byId(SETTINGS, id)
};
