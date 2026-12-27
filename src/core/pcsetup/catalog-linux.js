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
  s('vscode', 'dev', 'Visual Studio Code', 'Éditeur de code de Microsoft', 'com.visualstudio.code', 'vscode', ['code'], U),
  s('vscodium', 'dev', 'VSCodium', 'VS Code sans la télémétrie', 'com.vscodium.codium', 'vscodium', ['codium']),
  s('builder', 'dev', 'GNOME Builder', 'Créer des applications GNOME', 'org.gnome.Builder', 'gnome-builder', ['gnome-builder']),
  s('flatpakbuilder', 'dev', 'flatpak-builder', 'Fabriquer des Flatpak', 'org.flatpak.Builder', 'flatpak-builder', ['flatpak-builder']),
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
  flatseal: ['flatseal'], gearlever: ['aur:gearlever']
};
const ARCH_ALT = {
  libre: ['libreoffice-still'], onlyoffice: ['onlyoffice'], heroic: ['heroic-games-launcher-bin'], whatsapp: ['zapzap-bin'], xiv: ['xivlauncher'],
  notepadnext: ['notepadnext'], rustdesk: ['rustdesk-bin'], vscodium: ['vscodium-bin'], davinci: ['davinci-resolve-studio'], openrgb: ['openrgb-git'],
  streamcontroller: ['streamcontroller-git'], proton: ['proton-pass-bin']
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
// kde : une clé d'un fichier de KDE (value null : la clé est retirée) ; colors : le thème de couleurs de KDE ; gs : une clé de GNOME.
const kde = (file, group, key, value) => ({ type: 'kde', file, group, key, value });
const gs = (schema, key, value) => ({ type: 'gs', schema, key, value });
const t = (id, desktop, name, desc, keys, extra) => Object.assign({ id, desktop, group: desktop, name, desc, keys, closes: '' }, extra || {});

const SETTING_GROUPS = [{ id: 'kde', name: 'KDE Plasma' }, { id: 'gnome', name: 'GNOME' }];

const SETTINGS = [
  t('kdedark', 'kde', 'Thème sombre', 'Couleurs Breeze sombre, tout de suite.', [{ type: 'colors', value: 'BreezeDark' }]),
  t('kdenumlock', 'kde', 'Pavé numérique allumé', 'À chaque ouverture de session.', [kde('kcminputrc', 'Keyboard', 'NumLock', '0')]),
  t('kdesession', 'kde', 'Repartir d\'une session vide', 'Au démarrage, KDE ne rouvre pas les applications laissées ouvertes.', [kde('ksmserverrc', 'General', 'loginMode', 'emptySession')]),
  t('kdedolphin', 'kde', 'Dolphin s\'ouvre sur ton dossier', 'Au lieu de ce qui était ouvert la dernière fois. Ferme Dolphin avant.', [kde('dolphinrc', 'General', 'HomeUrl', null), kde('dolphinrc', 'General', 'RememberOpenedTabs', 'false')], { closes: 'dolphin' }),
  t('kdecorner', 'kde', 'Coin en haut à gauche sans action', 'La souris dans ce coin n\'ouvre plus la vue d\'ensemble. À la prochaine session.', [kde('kwinrc', 'Effect-overview', 'BorderActivate', '9')]),
  t('gnomedark', 'gnome', 'Thème sombre', 'Tout de suite.', [gs('org.gnome.desktop.interface', 'color-scheme', "'prefer-dark'")]),
  t('gnomebuttons', 'gnome', 'Boutons réduire et agrandir', 'En haut des fenêtres, à côté de « fermer ».', [gs('org.gnome.desktop.wm.preferences', 'button-layout', "'appmenu:minimize,maximize,close'")]),
  t('gnomenumlock', 'gnome', 'Pavé numérique allumé', 'À chaque ouverture de session.', [gs('org.gnome.desktop.peripherals.keyboard', 'numlock-state', 'true'), gs('org.gnome.desktop.peripherals.keyboard', 'remember-numlock-state', 'true')]),
  t('gnomebattery', 'gnome', 'Pourcentage de la batterie', 'À côté de l\'icône, sur un PC portable.', [gs('org.gnome.desktop.interface', 'show-battery-percentage', 'true')]),
  t('gnometap', 'gnome', 'Toucher le pavé tactile pour cliquer', 'Un simple toucher vaut un clic.', [gs('org.gnome.desktop.peripherals.touchpad', 'tap-to-click', 'true')]),
  t('gnomecorner', 'gnome', 'Coin actif désactivé', 'La souris en haut à gauche n\'ouvre plus la vue d\'ensemble.', [gs('org.gnome.desktop.interface', 'enable-hot-corners', 'false')])
];

const byId = (list, id) => list.find(x => x.id === id) || null;

module.exports = {
  CATEGORIES, SOFTWARE, PROFILES, SETTING_GROUPS, SETTINGS,
  software: (id) => byId(SOFTWARE, id), setting: (id) => byId(SETTINGS, id)
};
