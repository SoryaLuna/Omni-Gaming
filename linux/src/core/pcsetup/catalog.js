'use strict';
// « Premier démarrage du PC » (1.4.5) : la liste fermée de ce qu'Omni sait installer, régler ou retirer sous Windows.
// Reprise du projet « Premier Démarrage » de l'auteur (mêmes identifiants winget, mêmes réglages, mêmes profils).
// Module pur (aucune dépendance) : chargé par le processus principal et testé par Node. Aucun texte libre ne vient d'ailleurs :
// ce qui part dans une commande Windows sort uniquement de ces tableaux.

const CATEGORIES = [
  { id: 'nav', name: 'Navigateurs', desc: 'Pour aller sur internet.' },
  { id: 'bur', name: 'Bureautique', desc: 'Suites bureautiques et lecteurs PDF.' },
  { id: 'com', name: 'Communication', desc: 'Discussion vocale, messagerie et courriel.' },
  { id: 'jeu', name: 'Jeux', desc: 'Launchers, carte graphique et jeux en ligne.' },
  { id: 'cre', name: 'Création', desc: 'Vidéo, 3D, image et son.' },
  { id: 'str', name: 'Streaming', desc: 'Capture et diffusion en direct.' },
  { id: 'uti', name: 'Utilitaires', desc: 'Archives, multimédia et outils du système.' },
  { id: 'dev', name: 'Développement', desc: 'Outils pour programmer.' },
  { id: 'mal', name: 'Dépannage', desc: 'À utiliser en cas de problème : ce ne sont pas des antivirus en temps réel.' },
  { id: 'run', name: 'Composants', desc: 'Demandés par de nombreux jeux et logiciels.' }
];

// method : 'winget' et 'store' s'installent avec winget ; 'page' ouvre la page officielle ; 'feature' active une fonction de Windows.
// exe : fichiers qui prouvent que le logiciel est déjà là (en plus de la liste de winget).
const s = (id, cat, name, desc, method, ids, url, extra) => Object.assign({ id, cat, name, desc, method, ids, url: url || '' }, extra || {});
const w = (id, cat, name, desc, pkg, url, extra) => s(id, cat, name, desc, 'winget', [].concat(pkg), url, extra);
const page = (id, cat, name, desc, url, extra) => s(id, cat, name, desc, 'page', [], url, extra);
const PF = '%ProgramFiles%';
const PF86 = '%ProgramFiles(x86)%';
const LA = '%LOCALAPPDATA%';

const SOFTWARE = [
  w('firefox', 'nav', 'Mozilla Firefox', 'Navigateur libre de Mozilla', 'Mozilla.Firefox', 'https://www.mozilla.org/fr/firefox/new/', { exe: [PF + '\\Mozilla Firefox\\firefox.exe'] }),
  w('chrome', 'nav', 'Google Chrome', 'Navigateur de Google', 'Google.Chrome', 'https://www.google.com/chrome/', { exe: [PF + '\\Google\\Chrome\\Application\\chrome.exe', PF86 + '\\Google\\Chrome\\Application\\chrome.exe'] }),
  w('vivaldi', 'nav', 'Vivaldi', 'Navigateur très personnalisable', 'Vivaldi.Vivaldi', 'https://vivaldi.com/fr/download/'),
  w('tor', 'nav', 'Tor Browser', 'Navigation anonyme avec le réseau Tor', 'TorProject.TorBrowser', 'https://www.torproject.org/fr/download/'),
  w('libre', 'bur', 'LibreOffice', 'Suite bureautique libre et complète', 'TheDocumentFoundation.LibreOffice', 'https://fr.libreoffice.org/download/telecharger-libreoffice/'),
  w('openoffice', 'bur', 'Apache OpenOffice', 'Suite bureautique libre, version historique', 'Apache.OpenOffice', 'https://www.openoffice.org/fr/Telecharger/'),
  w('onlyoffice', 'bur', 'ONLYOFFICE', 'Suite compatible avec Microsoft Office', 'ONLYOFFICE.DesktopEditors', 'https://www.onlyoffice.com/fr/download-desktop.aspx'),
  w('sumatra', 'bur', 'SumatraPDF', 'Lecteur PDF léger et rapide', 'SumatraPDF.SumatraPDF', 'https://www.sumatrapdfreader.org/download-free-pdf-viewer'),
  w('discord', 'com', 'Discord', 'Discussion vocale et écrite', 'Discord.Discord', 'https://discord.com/download', { exe: [LA + '\\Discord\\Update.exe'] }),
  w('element', 'com', 'Element', 'Messagerie chiffrée Matrix', 'Element.Element', 'https://element.io/download', { exe: [LA + '\\element-desktop\\Element.exe'] }),
  w('thunderbird', 'com', 'Thunderbird', 'Courriel de Mozilla', 'Mozilla.Thunderbird', 'https://www.thunderbird.net/fr/', { exe: [PF + '\\Mozilla Thunderbird\\thunderbird.exe'] }),
  w('telegram', 'com', 'Telegram', 'Messagerie instantanée', 'Telegram.TelegramDesktop', 'https://desktop.telegram.org/', { exe: ['%APPDATA%\\Telegram Desktop\\Telegram.exe'] }),
  s('whatsapp', 'com', 'WhatsApp', 'Messagerie de Meta (Microsoft Store), à relier à ton téléphone', 'store', ['9NKSQGP7F2NH'], 'https://www.whatsapp.com/download'),
  w('signal', 'com', 'Signal', 'Messagerie chiffrée pour la vie privée', 'OpenWhisperSystems.Signal', 'https://signal.org/download/windows/', { exe: [LA + '\\Programs\\signal-desktop\\Signal.exe'] }),
  page('gpu', 'jeu', 'NVIDIA App', 'Pilotes de ta carte NVIDIA : la page officielle s\'ouvre', 'https://www.nvidia.com/fr-fr/software/nvidia-app/', { only: 'nvidia', exe: [PF + '\\NVIDIA Corporation\\NVIDIA app\\CEF\\NVIDIA app.exe'] }),
  page('gpu2', 'jeu', 'AMD Software', 'Pilotes de ta carte AMD : la page officielle s\'ouvre', 'https://www.amd.com/fr/support/download/drivers.html', { only: 'amd', exe: [PF + '\\AMD\\CNext\\CNext\\RadeonSoftware.exe'] }),
  w('steam', 'jeu', 'Steam', 'Jeux de Valve', 'Valve.Steam', 'https://store.steampowered.com/about/', { exe: [PF86 + '\\Steam\\steam.exe'] }),
  w('epic', 'jeu', 'Epic Games Launcher', 'Boutique Epic et jeux offerts', 'EpicGames.EpicGamesLauncher', 'https://store.epicgames.com/fr/download', { exe: [PF86 + '\\Epic Games\\Launcher\\Portal\\Binaries\\Win32\\EpicGamesLauncher.exe', PF86 + '\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe'] }),
  w('gog', 'jeu', 'GOG Galaxy', 'Jeux sans DRM de GOG', 'GOG.Galaxy', 'https://www.gog.com/galaxy', { exe: [PF86 + '\\GOG Galaxy\\GalaxyClient.exe'] }),
  w('ea', 'jeu', 'EA app', 'Jeux Electronic Arts', 'ElectronicArts.EADesktop', 'https://www.ea.com/fr-fr/ea-app', { exe: [PF + '\\Electronic Arts\\EA Desktop\\EA Desktop\\EADesktop.exe'] }),
  w('battlenet', 'jeu', 'Battle.net', 'Jeux Blizzard', 'Blizzard.BattleNet', 'https://download.battle.net/fr-fr/desktop', { exe: [PF86 + '\\Battle.net\\Battle.net Launcher.exe'], location: ['Battle.net'] }),   // 2.0.1 : comme l'installateur de launchers d'Omni
  w('ubisoft', 'jeu', 'Ubisoft Connect', 'Jeux Ubisoft', 'Ubisoft.Connect', 'https://www.ubisoft.com/fr-fr/ubisoft-connect', { exe: [PF86 + '\\Ubisoft\\Ubisoft Game Launcher\\UbisoftConnect.exe'] }),
  w('amazon', 'jeu', 'Amazon Games', 'Jeux offerts avec Prime Gaming', 'Amazon.Games', 'https://gaming.amazon.com/amazon-games-app', { exe: [LA + '\\Amazon Games\\App\\Amazon Games.exe'] }),
  w('heroic', 'jeu', 'Heroic Games Launcher', 'Epic, GOG et Amazon dans une seule interface', 'HeroicGamesLauncher.HeroicGamesLauncher', 'https://heroicgameslauncher.com/', { exe: [LA + '\\Programs\\heroic\\Heroic.exe', PF + '\\Heroic\\Heroic.exe'] }),
  w('minecraft', 'jeu', 'Minecraft Launcher', 'Launcher officiel de Minecraft', 'Mojang.MinecraftLauncher', 'https://www.minecraft.net/fr-fr/download', { exe: [PF86 + '\\Minecraft Launcher\\MinecraftLauncher.exe'] }),
  w('rockstar', 'jeu', 'Rockstar Games Launcher', 'GTA, Red Dead et autres jeux Rockstar', 'RockstarGames.Launcher', 'https://www.rockstargames.com/fr/downloads', { exe: [PF + '\\Rockstar Games\\Launcher\\Launcher.exe'] }),
  s('xbox', 'jeu', 'Application Xbox', 'Jeux Xbox et Game Pass (Microsoft Store)', 'store', ['9MV0B5HZVK9Z'], '', { appx: 'Microsoft.GamingApp' }),
  page('rsi', 'jeu', 'RSI Launcher', 'Star Citizen : la page officielle s\'ouvre', 'https://robertsspaceindustries.com/download', { exe: [PF + '\\Roberts Space Industries\\RSI Launcher\\RSI Launcher.exe'] }),
  w('lol', 'jeu', 'League of Legends', 'Client Riot, serveur à choisir', 'RiotGames.LeagueOfLegends.EUW', 'https://www.leagueoflegends.com/fr-fr/download/'),
  w('valorant', 'jeu', 'Valorant', 'Jeu de tir de Riot Games', 'RiotGames.Valorant.EU', 'https://playvalorant.com/fr-fr/download/'),
  page('tft', 'jeu', 'Teamfight Tactics', 'Jeu de stratégie de Riot, par le client Riot', 'https://teamfighttactics.leagueoflegends.com/fr-fr/'),
  page('ff14', 'jeu', 'Final Fantasy XIV', 'Launcher officiel (inutile si le jeu est sur Steam)', 'https://fr.finalfantasyxiv.com/windows/download/'),
  w('xiv', 'jeu', 'XIVLauncher', 'Autre launcher pour Final Fantasy XIV', 'goatcorp.XIVLauncher', 'https://goatcorp.github.io/', { exe: [LA + '\\XIVLauncher\\XIVLauncher.exe'] }),
  w('audacity', 'cre', 'Audacity', 'Montage du son', 'Audacity.Audacity', 'https://www.audacityteam.org/download/'),
  w('blender', 'cre', 'Blender', 'Modélisation et animation 3D', 'BlenderFoundation.Blender', 'https://www.blender.org/download/'),
  w('gimp', 'cre', 'GIMP', 'Retouche d\'images', 'GIMP.GIMP.3', 'https://www.gimp.org/downloads/'),
  w('krita', 'cre', 'Krita', 'Peinture numérique', 'KDE.Krita', 'https://krita.org/fr/telechargement/'),
  w('kdenlive', 'cre', 'Kdenlive', 'Montage vidéo', 'KDE.Kdenlive', 'https://kdenlive.org/fr/telechargement/'),
  page('davinci', 'cre', 'DaVinci Resolve', 'Montage vidéo, version gratuite : la page officielle s\'ouvre', 'https://www.blackmagicdesign.com/fr/products/davinciresolve'),
  page('artcraft', 'cre', 'ArtCraft Launcher', 'Alternatives gratuites à des logiciels payants (page GitHub officielle)', 'https://github.com/storytold/craft-launcher/releases/latest'),
  w('obs', 'str', 'OBS Studio', 'Capture et diffusion en direct', 'OBSProject.OBSStudio', 'https://obsproject.com/fr/download', { exe: [PF + '\\obs-studio\\bin\\64bit\\obs64.exe'] }),
  w('streamdeck', 'str', 'Elgato Stream Deck', 'Réglage des touches Stream Deck', 'Elgato.StreamDeck', 'https://www.elgato.com/fr/fr/s/downloads', { exe: [PF + '\\Elgato\\StreamDeck\\StreamDeck.exe'] }),
  page('broadcast', 'str', 'NVIDIA Broadcast', 'Suppression du bruit (cartes NVIDIA RTX) : la page officielle s\'ouvre', 'https://www.nvidia.com/fr-fr/geforce/broadcasting/broadcast-app/', { only: 'nvidia' }),
  w('7zip', 'uti', '7-Zip', 'Archives ZIP, 7z, RAR', '7zip.7zip', 'https://www.7-zip.org/download.html', { exe: [PF + '\\7-Zip\\7zFM.exe'] }),
  w('nanazip', 'uti', 'NanaZip', 'Archives, intégré au menu de Windows 11', 'M2Team.NanaZip', 'https://github.com/M2Team/NanaZip/releases'),
  w('vlc', 'uti', 'VLC', 'Lecteur vidéo et musique universel', 'VideoLAN.VLC', 'https://www.videolan.org/vlc/download-windows.html', { exe: [PF + '\\VideoLAN\\VLC\\vlc.exe'] }),
  s('spotify', 'uti', 'Spotify', 'Musique en ligne (Microsoft Store)', 'store', ['9NCBCSZSJRSB'], 'https://www.spotify.com/fr/download/windows/'),
  w('npp', 'uti', 'Notepad++', 'Éditeur de texte et de code', 'Notepad++.Notepad++', 'https://notepad-plus-plus.org/downloads/', { exe: [PF + '\\Notepad++\\notepad++.exe'] }),
  w('everything', 'uti', 'Everything', 'Recherche instantanée de fichiers', 'voidtools.Everything', 'https://www.voidtools.com/downloads/', { exe: [PF + '\\Everything\\Everything.exe'] }),
  w('proton', 'uti', 'Proton Pass', 'Gestionnaire de mots de passe chiffré', 'Proton.ProtonPass', 'https://proton.me/fr/pass/download'),
  w('bitwarden', 'uti', 'Bitwarden', 'Gestionnaire de mots de passe libre et chiffré', 'Bitwarden.Bitwarden', 'https://bitwarden.com/download/', { exe: [LA + '\\Programs\\Bitwarden\\Bitwarden.exe'] }),
  w('keepassxc', 'uti', 'KeePassXC', 'Mots de passe gardés sur le PC, sans compte', 'KeePassXCTeam.KeePassXC', 'https://keepassxc.org/download/', { exe: [PF + '\\KeePassXC\\KeePassXC.exe'] }),
  w('revo', 'uti', 'Revo Uninstaller', 'Désinstalle proprement les logiciels', 'RevoUninstaller.RevoUninstaller', 'https://www.revouninstaller.com/revo-uninstaller-free-download/'),
  w('anydesk', 'uti', 'AnyDesk', 'Prise de contrôle à distance', 'AnyDesk.AnyDesk', 'https://anydesk.com/fr/downloads/windows'),
  page('rustdesk', 'uti', 'RustDesk', 'Accès à distance libre : la page officielle s\'ouvre', 'https://rustdesk.com/'),
  w('teamviewer', 'uti', 'TeamViewer', 'Assistance à distance', 'TeamViewer.TeamViewer', 'https://www.teamviewer.com/fr/download/windows/'),
  w('nodejs', 'dev', 'Node.js', 'JavaScript (version longue durée)', 'OpenJS.NodeJS.LTS', 'https://nodejs.org/fr/download'),
  w('python', 'dev', 'Python', 'Langage Python 3', 'Python.Python.3.13', 'https://www.python.org/downloads/windows/'),
  w('adw', 'mal', 'AdwCleaner', 'Retire les pubs et barres d\'outils indésirables', 'Malwarebytes.AdwCleaner', 'https://www.malwarebytes.com/adwcleaner'),
  w('mbam', 'mal', 'Malwarebytes', 'Analyse anti-malware', 'Malwarebytes.Malwarebytes', 'https://www.malwarebytes.com/mwb-download'),
  page('rogue', 'mal', 'RogueKiller', 'Malwares tenaces (adlice.com) : la page officielle s\'ouvre', 'https://adlice.com/fr/roguekiller/'),
  page('zhp', 'mal', 'ZHPCleaner', 'Nettoie navigateurs et démarrage : la page s\'ouvre', 'https://zoneantimalware.com/telecharger-zhpcleaner-gratuit/'),
  w('vcpp', 'run', 'Visual C++ (x64 et x86)', 'Demandé par beaucoup de jeux et de logiciels', ['Microsoft.VCRedist.2015+.x64', 'Microsoft.VCRedist.2015+.x86'], 'https://learn.microsoft.com/fr-fr/cpp/windows/latest-supported-vc-redist'),
  w('dotnet', 'run', '.NET Desktop Runtime', 'Demandé par de nombreuses applications', ['Microsoft.DotNet.DesktopRuntime.8', 'Microsoft.DotNet.DesktopRuntime.9', 'Microsoft.DotNet.DesktopRuntime.10'], 'https://dotnet.microsoft.com/fr-fr/download/dotnet'),
  w('directx', 'run', 'DirectX (anciens composants)', 'Anciens jeux et moteurs graphiques', 'Microsoft.DirectX', 'https://www.microsoft.com/fr-fr/download/details.aspx?id=35'),
  s('netfx', 'run', '.NET Framework 3.5', 'Anciens logiciels et jeux (la 4.8 est déjà dans Windows)', 'feature', ['NetFx3'], 'https://dotnet.microsoft.com/fr-fr/download/dotnet-framework'),
  w('webview2', 'run', 'WebView2 Runtime', 'Interfaces des applications et launchers récents', 'Microsoft.EdgeWebView2Runtime', 'https://developer.microsoft.com/fr-fr/microsoft-edge/webview2/'),
  w('java', 'run', 'Java (Temurin 21)', 'Minecraft et certains outils', 'EclipseAdoptium.Temurin.21.JRE', 'https://adoptium.net/')
];

// 1.4.6 : « Déjà installé » aussi quand Windows connaît le logiciel sous son nom (menu Démarrer ou liste des applications), quel que soit
// le disque où il est. ALSO : les autres noms sous lesquels il se présente. RIOT : le dossier que le client Riot crée pour le jeu.
const ALSO = {
  firefox: ['Firefox'], openoffice: ['OpenOffice'], onlyoffice: ['ONLYOFFICE Desktop Editors'], thunderbird: ['Thunderbird', 'Mozilla Thunderbird'],
  telegram: ['Telegram Desktop'], gpu2: ['AMD Software: Adrenalin Edition'], ea: ['EA'], heroic: ['Heroic'], minecraft: ['Minecraft', 'Minecraft for Windows'],
  xbox: ['Xbox'], rsi: ['Star Citizen'], tft: ['TFT'], ff14: ['FINAL FANTASY XIV ONLINE', 'FINAL FANTASY XIV'], artcraft: ['Craft Launcher'],
  streamdeck: ['Stream Deck', 'Elgato Stream Deck'], '7zip': ['7-Zip File Manager'], vlc: ['VLC media player'], webview2: ['Microsoft Edge WebView2 Runtime']
};
const RIOT = { lol: ['league_of_legends'], valorant: ['valorant'], tft: ['tft', 'teamfight', 'league_of_legends'] };   // TFT est dans le client de League of Legends
const plain = (name) => String(name || '').toLowerCase().replace(/[®™©]/g, '').replace(/\s*\((?:x64|x86|amd64|arm64|64-?bits?|32-?bits?|64 bits|32 bits)[^)]*\)/g, '')
  .replace(/\s+(?:version\s+)?v?\d+(?:\.\d+)*\s*$/, '').replace(/\s+/g, ' ').trim();
// seen : { apps: [noms], riot: [dossiers] } (voir scripts.programsScript). Renvoie les identifiants présents.
function present(seen) {
  const names = new Set(((seen && seen.apps) || []).map(plain).filter(Boolean));
  const riot = ((seen && seen.riot) || []).map(x => String(x).toLowerCase());
  return SOFTWARE.filter(x => [x.name].concat(ALSO[x.id] || []).some(n => names.has(plain(n)))
    || (RIOT[x.id] || []).some(game => riot.some(folder => folder === game || folder.startsWith(game + '.')))).map(x => x.id);
}

// Profils : un clic coche une liste toute prête (logiciels et réglages), que l'on peut modifier ensuite.
const RUNTIMES = ['vcpp', 'dotnet', 'directx', 'webview2'];
const PROFILES = [
  { id: 'minimal', name: 'Minimal', software: ['firefox', 'chrome', 'gpu', 'gpu2', '7zip', 'vlc'].concat(RUNTIMES), settings: [] },
  { id: 'bureau', name: 'Bureautique', software: ['firefox', 'chrome', 'libre', 'onlyoffice', 'thunderbird', '7zip', 'vlc'].concat(RUNTIMES), settings: ['ext', 'clip'] },
  { id: 'gamer', name: 'Gamer', software: ['firefox', 'chrome', 'steam', 'epic', 'discord', 'gog', 'ea', 'battlenet', 'ubisoft', 'gpu', 'gpu2', '7zip'].concat(RUNTIMES), settings: ['mouse', 'perf'] },
  { id: 'studio', name: 'Studio', software: ['firefox', 'chrome', 'audacity', 'blender', 'gimp', 'krita', 'kdenlive', 'vlc', '7zip'].concat(RUNTIMES), settings: ['perf', 'ext', 'clip'] },
  { id: 'streamer', name: 'Streamer', software: ['firefox', 'chrome', 'obs', 'streamdeck', 'broadcast', 'discord', '7zip'].concat(RUNTIMES), settings: [] }
];

// ---------- Réglages de Windows (tous annulables depuis Omni) ----------
const CU = 'HKEY_CURRENT_USER';
const LM = 'HKEY_LOCAL_MACHINE';
const ADV = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced';
const PERSO = 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
const CDM = 'Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager';
const POL = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';
const d = (hive, key, name, value) => ({ hive, key: hive + '\\' + key, name, value });
const adv = (name, value) => d(CU, ADV, name, value);

const SETTING_GROUPS = [
  { id: 'exp', name: 'Explorateur' }, { id: 'perso', name: 'Personnalisation' }, { id: 'mouse', name: 'Souris et énergie' },
  { id: 'priv', name: 'Confidentialité' }, { id: 'conf', name: 'Confort et réseau' }, { id: 'sec', name: 'Sécurité' }
];

// ops : valeurs du registre à écrire ; special : bloc particulier (voir scripts.js). Un réglage « admin » demande l'autorisation de Windows.
const SETTINGS = [
  { id: 'ext', group: 'exp', name: 'Afficher les extensions de fichiers', desc: 'Évite les confusions et repère les programmes déguisés', ops: [adv('HideFileExt', 0)] },
  { id: 'hidden', group: 'exp', name: 'Afficher les fichiers cachés', desc: 'Accès rapide à AppData et ProgramData', ops: [adv('Hidden', 1)] },
  { id: 'thispc', group: 'exp', name: 'Ouvrir l\'Explorateur sur « Ce PC »', desc: 'Au lieu de la page Accueil', ops: [adv('LaunchTo', 1)] },
  { id: 'ctx', group: 'exp', name: 'Ancien menu du clic droit', desc: 'Sans « Afficher plus d\'options ». Visible après avoir rouvert ta session ; les versions récentes de Windows peuvent l\'ignorer.', ops: [], special: 'ctx' },
  { id: 'dark', group: 'perso', name: 'Mode sombre', desc: 'Windows et applications', ops: [d(CU, PERSO, 'AppsUseLightTheme', 0), d(CU, PERSO, 'SystemUsesLightTheme', 0)] },
  { id: 'search', group: 'perso', name: 'Masquer l\'icône Rechercher', desc: 'Dans la barre des tâches', ops: [d(CU, 'Software\\Microsoft\\Windows\\CurrentVersion\\Search', 'SearchboxTaskbarMode', 0)] },
  { id: 'taskview', group: 'perso', name: 'Masquer Vue des tâches et Widgets', desc: 'Retire les deux boutons de la barre des tâches', ops: [adv('ShowTaskViewButton', 0), d(LM, 'SOFTWARE\\Policies\\Microsoft\\Dsh', 'AllowNewsAndInterests', 0)] },
  { id: 'tbleft', group: 'perso', name: 'Barre des tâches à gauche', desc: 'Les icônes à gauche, comme avant Windows 11', ops: [adv('TaskbarAl', 0)], hidden: true },
  // 2.0.1 (demandé) : choisis avec l'aperçu de la barre des tâches (jamais affichés dans la liste à cocher).
  { id: 'tbalcenter', group: 'perso', name: 'Icônes de la barre des tâches au centre', desc: 'Choisi avec l\'aperçu de la barre des tâches.', ops: [adv('TaskbarAl', 1)], hidden: true },
  { id: 'tbposbottom', group: 'perso', name: 'Barre des tâches en bas', desc: 'Choisi avec l\'aperçu de la barre des tâches.', ops: [adv('TaskbarLocation', 3)], hidden: true },
  { id: 'tbpostop', group: 'perso', name: 'Barre des tâches en haut', desc: 'Choisi avec l\'aperçu de la barre des tâches.', ops: [adv('TaskbarLocation', 1)], hidden: true },
  { id: 'tbposleft', group: 'perso', name: 'Barre des tâches à gauche de l\'écran', desc: 'Choisi avec l\'aperçu de la barre des tâches.', ops: [adv('TaskbarLocation', 0)], hidden: true },
  { id: 'tbposright', group: 'perso', name: 'Barre des tâches à droite de l\'écran', desc: 'Choisi avec l\'aperçu de la barre des tâches.', ops: [adv('TaskbarLocation', 2)], hidden: true },
  { id: 'recent', group: 'perso', name: 'Masquer les applications récemment ajoutées', desc: 'Dans le menu Démarrer', ops: [d(LM, 'SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer', 'HideRecentlyAddedApps', 1)] },
  { id: 'recfiles', group: 'perso', name: 'Masquer les fichiers récents et recommandés', desc: 'Dans le menu Démarrer', ops: [adv('Start_TrackDocs', 0)] },
  { id: 'tips', group: 'perso', name: 'Désactiver les recommandations', desc: 'Conseils et nouvelles applications dans Démarrer', ops: [adv('Start_IrisRecommendations', 0)] },
  { id: 'acctnotif', group: 'perso', name: 'Désactiver les messages sur le compte', desc: 'Notifications du compte Microsoft dans Démarrer', ops: [adv('Start_AccountNotifications', 0)] },
  { id: 'startfolder', group: 'perso', name: 'Raccourci Paramètres dans Démarrer', desc: 'À côté du bouton d\'alimentation', ops: [d(LM, 'SOFTWARE\\Microsoft\\PolicyManager\\current\\device\\Start', 'AllowPinnedFolderSettings', 1)] },
  { id: 'mouse', group: 'mouse', name: 'Souris sans accélération', desc: 'Décoche « Améliorer la précision du pointeur », tout de suite', ops: [], special: 'mouse' },
  { id: 'perf', group: 'mouse', name: 'Mode Performances élevées', desc: 'Évite les ralentissements d\'économie d\'énergie', ops: [], special: 'perf' },
  { id: 'bgtel', group: 'priv', name: 'Moins d\'applications en arrière-plan et de télémétrie', desc: 'Allège le système', ops: [d(CU, 'Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', 'GlobalUserDisabled', 1), d(LM, 'SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection', 'AllowTelemetry', 0)] },
  { id: 'adid', group: 'priv', name: 'Couper l\'identifiant publicitaire et les suggestions', desc: 'Publicités personnalisées et suggestions de Windows', ops: [d(CU, 'Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo', 'Enabled', 0), d(CU, CDM, 'SystemPaneSuggestionsEnabled', 0), d(CU, CDM, 'SubscribedContent-338388Enabled', 0), d(CU, CDM, 'SubscribedContent-338389Enabled', 0), d(CU, CDM, 'SoftLandingEnabled', 0)] },
  { id: 'clip', group: 'conf', name: 'Historique du presse-papiers', desc: 'Windows + V pour retrouver ce que tu as copié', ops: [d(CU, 'Software\\Microsoft\\Clipboard', 'EnableClipboardHistory', 1)] },
  { id: 'netsave', group: 'conf', name: 'Pas d\'économie d\'énergie sur le réseau et les ports USB', desc: 'Évite les petites coupures et les périphériques qui se déconnectent', ops: [], special: 'netsave', admin: true, noUndo: true },
  { id: 'photo', group: 'conf', name: 'Visionneuse de photos classique', desc: 'Réactive l\'ancienne visionneuse de Windows', ops: [], special: 'photo', admin: true, noUndo: true },
  { id: 'uac', group: 'sec', name: 'Ne plus demander les autorisations (UAC)', desc: 'Déconseillé : un programme pourrait modifier le PC sans te prévenir', ops: [d(LM, POL, 'ConsentPromptBehaviorAdmin', 0), d(LM, POL, 'PromptOnSecureDesktop', 0)], danger: true }
];
for (const x of SETTINGS) if (x.ops.some(o => o.hive === LM)) x.admin = true;

// Les deux clés du menu classique (nouvelles clés : l'annulation les retire).
const CTX_KEYS = ['{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}', '{51668040-5e31-4023-bbe3-149163bd80f1}'].map(g => CU + '\\Software\\Classes\\CLSID\\' + g);
const MOUSE_KEY = CU + '\\Control Panel\\Mouse';
const MOUSE_NAMES = ['MouseSpeed', 'MouseThreshold1', 'MouseThreshold2'];

// ---------- Applications préinstallées que l'on peut retirer (jamais cochées d'avance) ----------
const b = (id, name, desc, pkgs, flag) => ({ id, name, desc, pkgs, flag: flag || '' });
const BLOAT = [
  b('mobile', 'Appareil mobile', 'Liaison avec les appareils mobiles', ['MicrosoftWindows.CrossDevice']),
  b('assist', 'Assistance rapide', 'Aide à distance de Microsoft', ['MicrosoftCorporationII.QuickAssist']),
  b('camera', 'Caméra Windows', 'Application caméra', ['Microsoft.WindowsCamera'], 'keep'),
  b('copilot', 'Copilot', 'Assistant de Microsoft', ['*Copilot*']),
  b('m365', 'Microsoft 365 (Copilot)', 'Application Microsoft 365', ['Microsoft.MicrosoftOfficeHub']),
  b('devhome', 'Dev Home', 'Tableau de bord pour développeurs', ['Microsoft.Windows.DevHome']),
  b('recorder', 'Enregistreur vocal', 'Enregistrement du son', ['Microsoft.WindowsSoundRecorder']),
  b('feedback', 'Hub de commentaires', 'Envoi d\'avis à Microsoft', ['Microsoft.WindowsFeedbackHub']),
  b('weather', 'Météo', 'Application météo', ['Microsoft.BingWeather']),
  b('bing', 'Microsoft Bing', 'Recherche et actualités Bing', ['Microsoft.BingSearch']),
  b('clipchamp', 'Microsoft Clipchamp', 'Montage vidéo', ['Clipchamp.Clipchamp']),
  b('family', 'Microsoft Family', 'Contrôle parental', ['MicrosoftCorporationII.MicrosoftFamily']),
  b('news', 'Microsoft News', 'Actualités', ['Microsoft.BingNews']),
  b('teams', 'Microsoft Teams', 'Version grand public', ['MSTeams', 'MicrosoftTeams']),
  b('todo', 'Microsoft To Do', 'Liste de tâches', ['Microsoft.Todos']),
  b('phone', 'Mobile connecté', 'Liaison avec le téléphone', ['Microsoft.YourPhone']),
  b('help', 'Obtenir de l\'aide', 'Assistance Microsoft', ['Microsoft.GetHelp']),
  b('onedrive', 'OneDrive', 'Désinstalle le programme : tes fichiers restent', ['@onedrive'], 'warn'),
  b('outlook', 'Outlook pour Windows', 'Courriel de Microsoft', ['Microsoft.OutlookForWindows']),
  b('sticky', 'Pense-bête', 'Notes adhésives', ['Microsoft.MicrosoftStickyNotes']),
  b('solitaire', 'Solitaire', 'Jeux de cartes préinstallés', ['Microsoft.MicrosoftSolitaireCollection']),
  b('spotify', 'Spotify (préinstallé)', 'Musique préinstallée', ['SpotifyAB.SpotifyMusic']),
  b('disney', 'Disney+', 'Vidéo préinstallée', ['Disney.37853FC22B2CE']),
  b('cortana', 'Cortana', 'Ancien assistant vocal', ['Microsoft.549981C3F5F10']),
  b('xboxbar', 'Xbox Game Bar', 'Barre de jeu (captures, performances)', ['Microsoft.XboxGamingOverlay'], 'game'),
  b('calc', 'Calculatrice', 'Calculatrice de Windows', ['Microsoft.WindowsCalculator'], 'keep'),
  b('notepad', 'Bloc-notes', 'Éditeur de texte de Windows', ['Microsoft.WindowsNotepad'], 'keep')
];

const byId = (list, id) => list.find(x => x.id === id) || null;

module.exports = {
  CATEGORIES, SOFTWARE, present, PROFILES, SETTING_GROUPS, SETTINGS, BLOAT, CTX_KEYS, MOUSE_KEY, MOUSE_NAMES,
  software: (id) => byId(SOFTWARE, id), setting: (id) => byId(SETTINGS, id), bloat: (id) => byId(BLOAT, id)
};
