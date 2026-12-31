'use strict';
const path = require('path');
const os = require('os');
const fsp = require('fs/promises');
const { maskUser } = require('./privacy');
const detectreport = require('./detectreport');
const screensCore = require('./screens');
const primaryCore = require('./primary');
const { skippedOff } = require('./service-detect');   // 1.1.3
const lib = require('./library');
const steam = require('./steam');
const csv = require('./csv');
const { canonicalLauncher } = require('./launchers');
const epicCore = require('./epic');
const disksCore = require('./disks');
const diskscan = require('./diskscan');
const i18n = require('../shared/i18n');          // 1.0 : langues (français, English United States)
const onboardingCore = require('./onboarding');   // 1.0 : écran de bienvenue (quand il s'affiche, jusqu'où l'utilisateur en est)
const linuxgames = require('./linuxgames');
const linuxstores = require('./linuxstores');
const linuxapps = require('./linuxapps');
const linuxrun = require('./linuxrun');
const gogCore = require('./gog');
const amazonCore = require('./amazon');
const itchCore = require('./itch');               // 1.0 : itch.io (clé API personnelle + jeux installés par l'application itch)
const shops = require('./shops');
const { normalizeTitle } = require('./normalize');
const backupCore = require('./backup');
const folderSize = require('./foldersize');
const uiscale = require('./uiscale');
const windowstate = require('./windowstate');
const nouveautes = require('./nouveautes');
const discordCore = require('./discordpage');
const appUpdateCore = require('./appupdate');
const updateSchedule = require('./updateschedule');
const palette = require('../shared/palette');
const syncReport = require('../shared/syncreport');
const filterCore = require('../shared/filter');
const playsession = require('./playsession');
const a11y = require('../shared/a11y');
const phonechoice = require('./phonechoice');
const padmap = require('../shared/padmap');   // 1.1.3
const keymap = require('../shared/keys');      // 1.1.3 : raccourcis clavier
const veille = require('../shared/veille');   // 1.1.1 : écran de veille du mode console (liste des délais permis)
const steamlocal = require('./steamlocal');
const discord = require('./discord');

const THEMES = ['noir', 'sombre', 'clair', 'perso'].concat(palette.THEME_PRESETS.map(p => p.id));   // 0.38 : + les thèmes prédéfinis (Océan, Forêt, Braise, Rose), thèmes à part entière

// Thèmes personnalisés supplémentaires (« + » dans Options > Apparence) : autant qu'on veut. Chacun a un identifiant « x » + numéro, un nom et quatre couleurs.
function cleanThemeExtras(list) {
  const out = [];
  const seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || typeof x !== 'object' || !/^x\d{1,6}$/.test(String(x.id || '')) || seen.has(x.id)) continue;
    seen.add(x.id);
    const name = String(x.name == null ? '' : x.name).replace(/\s+/g, ' ').trim().slice(0, 40) || 'Personnalisé ' + (out.length + 2);
    out.push(Object.assign({ id: x.id, name }, palette.normalizeCustom(x)));
    if (out.length >= 500) break;
  }
  return out;
}
// Pseudos des comptes Steam connus de ce PC (loginusers.vdf) : identifiant à 17 chiffres → nom, pour dire à qui appartient un jeu de la Steam Famille.
function cleanSteamPeople(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [id, name] of Object.entries(obj)) {
    const n = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 64) : '';
    if (/^\d{17}$/.test(id) && n) out[id] = n;
    if (Object.keys(out).length >= 200) break;
  }
  return out;
}
// Mémoire de la méthode « jeton » de Steam quand elle a été refusée : on ne la retente pas à chaque synchronisation (elle fait perdre près d'une minute).
const TOKEN_RETRY_MS = 24 * 60 * 60 * 1000;
// 0.40.3 : dossiers ajoutés à la main pour la recherche des jeux (chemins complets, 20 au plus, sans doublon).
function cleanFolders(v) {
  const out = [];
  const seen = new Set();
  for (const f of Array.isArray(v) ? v : []) {
    if (typeof f !== 'string') continue;
    const t = f.trim();
    if (!t || t.length > 300 || /[\u0000-\u001f]/.test(t)) continue;
    if (!(/^[A-Za-z]:[\\/]/.test(t) || t.startsWith('/') || t.startsWith('\\\\'))) continue;   // un chemin complet, pas un nom
    const k = t.toLowerCase().replace(/[\\/]+$/, '');
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= 20) break;
  }
  return out;
}

function cleanTokenDead(v) {
  if (!v || typeof v !== 'object') return null;
  const at = Number(v.at);
  return Number.isFinite(at) && at > 0 && /^\d{17}$/.test(String(v.steamId || '')) ? { at, steamId: String(v.steamId) } : null;
}
const clipText = (t) => String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, 160);
const CONSOLE_THEME_IDS = palette.CONSOLE_THEMES.map(p => p.id);   // 0.40.2 : thèmes réservés au mode console (réglage « consoleTheme », vide = aucun)
// 1.1.2 : la console peut aussi avoir un thème « normal » ou personnalisé, choisi à part du bureau.
const validConsoleTheme = (id, extras) => id === '' || CONSOLE_THEME_IDS.includes(id) || THEMES.includes(id) || (Array.isArray(extras) && extras.some(x => x.id === id));
const validTheme = (id, extras) => THEMES.includes(id) || (Array.isArray(extras) && extras.some(x => x.id === id));
const { LEVEL_IDS: SOUND_LEVELS, cleanVolume, volumeToLevel } = require('../shared/sound');
const TRANSITION_SPEEDS = ['standard', 'fast'];   // 0.40 : durée de la nouvelle transition (3 s ou 1,2 s)
const TITLE_MATCH_V = 2;   // version de la recherche de fiche Steam par titre (2 : jeux connus + noms proches)
// Images officielles lues sur la fiche Steam : l'en-tête (image de secours) et quelques captures d'écran (grandes images larges pour le fond d'écran),
// et, pour une extension / un DLC, le numéro Steam du jeu de base (dont le fond sert à l'extension). « shotsTried » : la fiche a été lue pour ça, on ne la relit pas.
function noteStoreImages(g, data) {
  if (!g || !data) return;
  g.meta = g.meta || {};
  if (data.headerImage) g.meta.header = data.headerImage;
  if (Array.isArray(data.screenshots) && data.screenshots.length) g.meta.shots = data.screenshots.slice(0, 3);
  if (data.parentAppid) g.meta.parentSteamId = String(data.parentAppid);
  g.meta.shotsTried = true;
}
const STORE_IMAGES_COOLDOWN_MS = 10 * 60 * 1000;   // une fiche qui n'a pas répondu (erreur, limite de Steam) n'est pas redemandée avant 10 minutes

const VIEW_MODES = ['jaquettes', 'details', 'liste', 'tableau'];   // façons d'afficher la bibliothèque : jaquettes, Panorama (« details »), Liste, Détail (« tableau ») ; 1.0 : « Liste » revient, compacte, et « Détail » est nouveau
const LEGACY_VIEW_MODES = { icones: 'jaquettes' };   // ancien réglage : il retombe sur la vue la plus proche
const TABLE_SORT_RE = /^(title|hours|last|size|ach|genre|release):(asc|desc)$/;   // 1.0 : tri du tableau « Détail » : colonne:sens
const CONSOLE_VIEWS = ['petites', 'moyennes', 'grandes', 'panorama', 'liste', 'detail'];
const DEFAULT_SETTINGS = { theme: 'sombre', freeAlerts: true, dlResume: true, dlAutoUpdate: false, dlSlow: false, dlNotify: true, customTheme: { bg: '#0B0B14', surface: '#14141F', accent: '#A78BFA', text: '#F1F0FA' }, themeDots: true, startPage: 'accueil', steamApiKey: '', steamId: '', steamDir: '', shortcutOnInstall: false, autoSyncAfterGame: true, energySaver: 'auto', screenPrimaryFollow: false, screenPrimaryMemo: null, autoEnrich: true, toolsAutoUpdate: true, toolsAutoInstall: true, installDialog: true, steamDlRestart: false, backupDir: '', consoleAutoStart: false, uiScale: 'auto', blockPasskeys: true, adblock: true, discordKeepOpen: false, elementKeepOpen: false, steamChatKeepOpen: false, msgPopup: true, msgPreview: true, discordMic: true, discordAudio: true, discordScreen: true, discordZoom: 1,  vsyncOff: false, electronAutoUpdate: true, updateFeedUrl: '', appAutoUpdate: true, appAutoRestart: true, steamFamilyShared: true, appUpdateEvery: 'day', appUpdateAtStart: true, appUpdateLastCheck: 0, consoleSound: 'medium', gridDensity: 'normal', modeTransition: true, transitionSpeed: 'standard', consoleStick: 'normal', consoleSaver: '15', consoleGlyphs: 'auto', autoSyncStart: true, autoSyncEvery: 240, minimizeOnLaunch: true, savesAuto: true, autoStartOs: false, menuEntry: true, themeExtras: [], consoleTheme: '', consoleNextMode: 'console', consoleScreen: null, diskSearch: true, diskSearchNetwork: false, diskSearchFolders: [], steamPeople: {}, syncReport: null, steamTokenDead: null, userCats: [], viewMode: 'details', consoleView: 'moyennes', closeToTray: true, windowState: null, whatsNewSeen: '', lang: '', onboarding: null, consoleParticles: true, consoleSoundPack: 'auto', consoleVolume: 55, consoleStyle: '', phoneSync: null, itchApiKey: '', protonDefault: '', linuxStores: {}, steamQuietStart: false, chatSeen: [], newsLang: '' };
const STICK_MODES = ['normal', 'inverted', 'off'];
// Sons du mode console : « auto » (ceux du style choisi) ou un jeu de sons en particulier ('ps5' : sons du style Cinéma, 'xbox' : sons de Mosaïque).
const SOUND_PACKS = ['auto', 'omni', 'ps5', 'xbox', 'hybride', 'portable'];
// 2.0.2 : deux styles du mode console : « Cinéma » ('ps5') et « Mosaïque » ('xbox') ; '' : pas encore choisi (Cinéma est affiché).
const CONSOLE_STYLES = ['', 'ps5', 'xbox'];
const STYLES_201 = { cinema: 'ps5', mosaique: 'xbox', omni: '', hybride: '', portable: '' };   // les styles essayés en 2.0.1
// Volume du mode console : un curseur de 0 à 100. Avant la 1.0 il y avait quatre crans (off, low, medium, high) : ils deviennent 0, 25, 55 et 100.
const GLYPH_CHOICES = ['auto', 'xbox', 'playstation', 'nintendo'];
const SYNC_EVERY = [0, 15, 30, 60, 120, 240, 480];   // minutes ; 0 = jamais (en dehors du démarrage)

function plural(n, one, many) {
  return n + ' ' + (n > 1 ? many : one);
}

// Toute la logique de l'application, sans dépendre d'Electron (ce qui permet de la tester).
// Launchers dont le programme met du temps à démarrer à froid : nom du programme surveillé (voir Service._followUpUri).
const COLD_START = { Amazon: 'Amazon Games.exe' };
// Où se trouve le programme de ces launchers (Windows) : démarré SANS lien, comme un double-clic. Amazon Games démarré à froid avec un lien
// d'installation restait bloqué sur « Recherche de mises à jour » (0.28) ; seul, il démarre bien.
const COLD_START_EXE = { Amazon: ['Amazon Games', 'App', 'Amazon Games.exe'] };

// 1.2.9 : liens réservés aux logiciels Windows des boutiques (jamais ouverts sous Linux).
const WINDOWS_STORE_LINK = /^(?:amazon-games|com\.epicgames\.launcher|goggalaxy):/i;
const LAUNCH_HOLD_MS = 15000;   // 1.2.13

class Service {
  constructor(deps) {
    this.libraryFile = deps.libraryFile;
    this.settingsFile = deps.settingsFile;
    this.fetchImpl = deps.fetchImpl;
    this.openExternal = deps.openExternal;
    this.openLoginBrowser = deps.openLoginBrowser || deps.openExternal;   // pages de connexion (liste fermée, voir main.js), dans le navigateur par défaut
    this.spawnDetached = deps.spawnDetached;
    this.fileExists = deps.fileExists;
    this.emit = deps.emit || (() => {});
    this.onLaunched = deps.onLaunched || null;   // appelé après le lancement réussi d'un jeu (hors installation) : voir core/gamewindow.js
    this.systemLocale = deps.systemLocale || '';   // 1.0 : langue du système (première installation : français si le système est en français, sinon anglais)
    this.sleep = deps.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    this.now = deps.now || (() => new Date().toISOString());
    this.steamOpts = deps.steamOpts || {};
    this.steamSession = deps.steamSession || null; // connexion à Steam par fenêtre web (voir steam-session.js)
    // Epic : { readInstalled, toolReady, installTool, openLogin, clearLogin, legendary: { status, auth, logout, listOwned } }
    this.epic = deps.epic || null;
    this.epicCache = null;
    this.disks = deps.disks || null; // { list: async () => [disques] } : voir core/disks.js
    this.linuxDetect = deps.linuxDetect || null; // 0.40.3 : async () => résultat de linuxgames.detect() (Heroic, Lutris, Faugus ; Linux seulement)
    this.heroicWin = deps.heroicWin || null;   // 1.1.2 : Windows seulement : { env, exists, readFile, exec } pour trouver et lire Heroic
    this.queueFile = deps.queueFile || null;   // 1.1.3 : file des téléchargements gardée d'une fois sur l'autre
    this.notify = deps.notify || null;         // 1.1.3 : (modèle, nom du jeu) => notification du système
    this.onSession = deps.onSession || null;   // 1.1.3 : fin d'une partie (statistiques)
    this.winUninstall = deps.winUninstall || null;   // 1.1.3 : Windows seulement : { exec, exists, trash } (désinstaller sans le launcher)
    this.cloudSaves = deps.cloudSaves || null;   // 2.1.5 : core/cloudsaves.js
    this.radio = deps.radio || null;   // 2.1.5 : core/radio.js (annuaire et flux des radios)
    this.linuxRun = deps.linuxRun || null;   // 1.1.3 : Linux seulement : { home, env, exists, mkdir, readdir, spawn } (core/linuxrun.js)
    this.protonDeps = deps.proton || null;   // 1.2.2 : Linux seulement : { home, env, fs, exec, fetchImpl, findTar, steamRunning } (core/proton.js)
    this.protonCache = null;
    this.protonJob = null;
    this.protonMessage = '';
    this.linuxOutside = deps.linuxOutside || null;   // 1.2.4 : Linux seulement : { run(file, args), facts() } (core/linuxopen.js)
    this.linuxGameOut = deps.linuxGameOut || null;   // 1.2.8 : Linux seulement : { prepare(runner, log) } (core/linuxgameout.js)
    this.linuxApps = deps.linuxApps || null; // 1.1 : { find: async (nom) => { kind, file, args, env } | null } : retrouve Heroic et Faugus (core/linuxapps.js ; Linux seulement)
    this.diskFinder = deps.diskFinder || null; // 0.40.3 : { roots: async ({ network, extra }) => [{ path, label }], fs: { readdir, readFile }, now? } : recherche des jeux sur les disques (core/diskscan.js)
    this.isProcessRunning = deps.isProcessRunning || null; // async (nom.exe) => booléen ; lecture seule
    this.isPathRunning = deps.isPathRunning || null;       // async (dossier) => booléen : un programme de ce dossier tourne-t-il ? lecture seule
    this.killGame = deps.killGame || null;                  // 0.39.0 : async (cible) => { ok, killed, message } : ferme les programmes du jeu (seulement à la demande)
    this.isSteamAppRunning = deps.isSteamAppRunning || null;   // 0.38.2 : async (numéro Steam) => booléen : ce jeu Steam tourne-t-il ? lecture seule
    this.findGamePids = deps.findGamePids || null;   // 2.0.1 : async (cible) => numéros des programmes du jeu (Windows), pour voir sa fermeture aussitôt
    this.isPidAlive = deps.isPidAlive || null;       // 2.0.1 : (numéro) => booléen
    this.running = new Map();                              // jeux lancés d'ici et en cours : id -> { id, title, launcher, state: 'starting' | 'running' }
    this.launching = new Map();                            // 1.2.13 : id -> 0 (demande en cours) ou heure jusqu'à laquelle un second clic est ignoré
    this.trackEntries = new Map();                         // suivi du temps de jeu en cours : clé -> { id, stop } (stop : « le jeu est fermé », demandé à la main)
    // Détection des autres launchers installés : { scan: async () => résultat de core/scan.js }
    this.scanner = deps.launchers || null;
    // GOG : { toolReady, installTool, openLogin, clearLogin, gogdl: { auth, credentials, logout } }
    this.gog = deps.gog || null;
    this.gogCache = null;
    this.gogBusy = false;
    // Amazon : { toolReady, installTool, openLogin(url), clearLogin, nile: { status, prepareLogin, register, logout, listOwned } }
    this.amazon = deps.amazon || null;
    this.amazonCache = null;
    this.amazonBusy = false;
    this.amazonPending = null;   // données de connexion préparées par Nile pour la connexion « par mon navigateur »
    // 1.0.2 : Steam téléchargé par Aurelia : { toolReady, installTool, aurelia: { status, startQrLogin, openLoginWindow, logout, sizeOf, startInstall, shutdown } }
    this.steamdl = deps.steamdl || null;
    this.steamDlCache = null;
    this.steamDlBusy = false;
    this.steamQr = null;
    // itch.io : { readdir, readFile } (lecture seule des dossiers de l'application itch) ; par défaut, le vrai disque.
    this.itchFs = deps.itchFs || { readdir: (d) => require('fs/promises').readdir(d), readFile: (f) => require('fs/promises').readFile(f) };
    this.itchBusy = false;
    // Temps de jeu suivi par Omni (jeux hors Steam lancés d'ici) : délais réglables pour les tests.
    // pollMs : toutes les 10 s (0.30 ; avant 30 s) : une partie terminée est reconnue en 10 à 20 s au lieu de 30 à 60 s, donc Omni revient plus vite.
    // 1.2.15 : recheckMs : quand la personne revient sur Omni et que le jeu n'est plus là, le second relevé vient aussitôt (Linux : relevés toutes les 6 s, voir main.js).
    // 2.0.2 (demandé : revenir encore plus vite) : goneMs : second relevé quand les programmes du jeu viennent de disparaître ; hotMs : pendant ce
    // temps, les relevés restent rapprochés (Steam met parfois plusieurs secondes à noter qu'un jeu est fermé).
    this.track = Object.assign({ startWaitMs: 120000, startPollMs: 3000, pollMs: 10000, recheckMs: 3000, goneMs: 1500, hotMs: 45000, pidMs: 1000, flushEvery: 60, minSeconds: 60, untrackedGraceMs: 60000, saveSettleMs: 4000 }, deps.track || {});
    this.systemInfoImpl = deps.systemInfo || null; // async () => configuration du PC (voir core/sysinfo.js)
    // Export / import : { desktopDir, readFile, writeFile, mkdir, authStore: { list(), write(files) } }
    this.backupDeps = deps.backup || null;
    this.pendingImport = null;
    this.tracking = new Set();
    this.trackJobs = new Set();
    this.followJobs = new Set();
    // Launcher qui démarre à froid : la demande envoyée trop tôt est perdue (« Recherche de mises à jour » sans fin) ; on la renvoie une fois prêt.
    this.followUp = Object.assign({ startWaitMs: 30000, pollMs: 1000, settleMs: 12000 }, deps.followUp || {});
    this.webAccounts = deps.webAccounts || {}; // comptes lus par session web : { 'Battle.net': …, EA: … }
    this.webCache = {};
    this.webBusy = {};
    this.platform = deps.platform || process.platform;
    this.version = deps.version || '';
    this.env = deps.env || process.env;
    this.home = deps.home || null;
    this.log = deps.log || (() => {});
    this.enrichDelayMs = deps.enrichDelayMs === undefined ? 1600 : deps.enrichDelayMs;
    // Quand Steam demande de ralentir (environ 200 requêtes par 5 minutes), on attend puis on reprend tout seul, au lieu de s'arrêter.
    this.enrichRateRetries = deps.enrichRateRetries === undefined ? 0 : deps.enrichRateRetries;
    this.enrichRateWaitMs = deps.enrichRateWaitMs === undefined ? 5 * 60 * 1000 : deps.enrichRateWaitMs;
    this.busy = null;
    this.achJob = null;          // relecture des succès Steam en cours (0.37)
    this.achCancel = false;
    this.achDelayMs = deps.achDelayMs === undefined ? 600 : deps.achDelayMs;
    this.achAfterGameMs = deps.achAfterGameMs === undefined ? 45000 : deps.achAfterGameMs;
    this.sizeCache = new Map();  // place nécessaire par jeu (session en cours)
    this.clock = deps.clock || (() => Date.now());
    this.steamDl = { items: [], at: null };   // téléchargements en cours dans Steam (lecture seule)
    this.acfCache = new Map();
    this.dlPrev = new Map();                  // appid -> { done, at, speed, moved } pour le débit
    this.dlTimer = null;
    this.steamDirCache = null;
    this.pendingUninstalls = new Map();       // appid -> heure de la demande : on surveille la disparition du jeu
    this.installer = null;                    // 1.0.1 (test) : file d'installation intégrée (voir core/service-install.js)
    this.shortcuts = deps.shortcuts || null;  // 1.1.2 : écriture des raccourcis du Bureau (voir main.js et core/shortcut.js)
    this.watchedInstalls = new Map();         // 1.1.2 : installations demandées à un launcher, surveillées (voir core/service-watch.js)
    this.installWatchTimer = null;
    this.installWatchMs = 0;                  // 0 : pas de minuterie (les tests appellent checkPendingInstalls eux-mêmes)
    this.checkingInstalls = false;
    this.installFs = deps.installFs || null;  // pour les tests : faux disque
    this.installProbeMs = deps.installProbeMs;
    this.cancelFlag = false;
    this.pendingCsv = new Map();
    this.csvCounter = 0;
  }

  get library() { return this.libraryFile.data; }
  get settings() { return this.settingsFile.data; }

  async init() {
    await this.libraryFile.load();
    await this.settingsFile.load();
    this.fresh = !this.settingsFile.data || Object.keys(this.settingsFile.data).length === 0;   // 1.0 : première installation (aucun réglage enregistré avant)
    const L = this.libraryFile.data;
    if (!L || !Array.isArray(L.games)) this.libraryFile.data = lib.emptyLibrary();
    // 1.3.12 (audit B5) : un jeu abîmé est retiré (copie du fichier gardée, message à l'écran) au lieu de bloquer le démarrage.
    const broken = lib.repair(this.libraryFile.data);
    if (broken) {
      if (typeof this.libraryFile.setAside === 'function') await this.libraryFile.setAside();
      const said = broken > 1 ? broken + ' jeux abîmés ont été retirés de la bibliothèque ; une copie du fichier a été mise de côté.'
        : 'Un jeu abîmé a été retiré de la bibliothèque ; une copie du fichier a été mise de côté.';
      this.libraryFile.recovered = [this.libraryFile.recovered, said].filter(Boolean).join(' ');
    }
    lib.migrate(this.libraryFile.data); // couches « brut » / « modifié par toi » (anciennes bibliothèques comprises)
    if (broken) { try { await this.libraryFile.save(); } catch (e) { this.log('Bibliothèque : enregistrement impossible après la réparation (' + (e && e.message ? e.message : e) + ').'); } }
    for (const f of [this.libraryFile, this.settingsFile]) if (f.recovered) this.log('Démarrage : ' + f.recovered);
    this.settingsFile.data = Object.assign({}, DEFAULT_SETTINGS, this.settingsFile.data);
    // 1.1.10 (audit S5) : un pseudo itch.io écrit par une ancienne version est effacé du fichier de réglages.
    if (this.settings.itchAccount) { this.settings.itchAccount = ''; await this.settingsFile.save(); }
    this.settings.themeExtras = cleanThemeExtras(this.settings.themeExtras);
    this.settings.steamPeople = cleanSteamPeople(this.settings.steamPeople);
    this.settings.syncReport = syncReport.clean(this.settings.syncReport);
    this.settings.steamTokenDead = cleanTokenDead(this.settings.steamTokenDead);
    if (!validTheme(this.settings.theme, this.settings.themeExtras)) this.settings.theme = DEFAULT_SETTINGS.theme;
    if (typeof this.settings.consoleTheme !== 'string' || !validConsoleTheme(this.settings.consoleTheme, this.settings.themeExtras)) this.settings.consoleTheme = '';
    if (!uiscale.PREF_IDS.includes(this.settings.uiScale)) this.settings.uiScale = DEFAULT_SETTINGS.uiScale;
    // 0.40 : la taille de l'interface a un réglage pour le bureau (uiScale) et un autre pour la console (uiScaleConsole).
    // Première fois (ancien fichier de réglages) : la console reprend la taille déjà choisie, rien ne saute à l'écran.
    if (!uiscale.PREF_IDS.includes(this.settings.uiScaleConsole)) this.settings.uiScaleConsole = this.settings.uiScale;
    if (!['compact', 'normal', 'large'].includes(this.settings.gridDensity)) this.settings.gridDensity = DEFAULT_SETTINGS.gridDensity;
    if (!CONSOLE_VIEWS.includes(this.settings.consoleView)) this.settings.consoleView = DEFAULT_SETTINGS.consoleView;   // 2.1.1
    this.settings.userCats = filterCore.cleanUserCats(this.settings.userCats);
    this.settings.a11y = a11y.clean(this.settings.a11y);   // 0.39 : accessibilité (police, espacement, daltonisme, contraste…)
    this.settings.phoneSync = phonechoice.clean(this.settings.phoneSync);   // 2.0.1 : ce qui se synchronise avec le téléphone
    if (LEGACY_VIEW_MODES[this.settings.viewMode]) this.settings.viewMode = LEGACY_VIEW_MODES[this.settings.viewMode];
    if (!VIEW_MODES.includes(this.settings.viewMode)) this.settings.viewMode = DEFAULT_SETTINGS.viewMode;
    if (this.settings.tableSort !== undefined && !(typeof this.settings.tableSort === 'string' && TABLE_SORT_RE.test(this.settings.tableSort))) delete this.settings.tableSort;
    this.settings.consoleAutoStart = this.settings.consoleAutoStart === true;
    this.settings.minimizeOnLaunch = this.settings.minimizeOnLaunch !== false;
    this.settings.closeToTray = this.settings.closeToTray !== false;   // 0.34 : oui par défaut
    this.settings.trayHintShown = this.settings.trayHintShown === true;
    this.settings.windowState = windowstate.clean(this.settings.windowState);   // 0.38.2 : dernière position de la fenêtre (null = jamais enregistrée)
    this.settings.whatsNewSeen = nouveautes.cleanSeen(this.settings.whatsNewSeen);   // 0.38.2 : dernière version dont le pop-up « Nouveautés » a été vu
    // 0.34 : la vue « Panorama » (identifiant « details ») devient la vue par défaut, une seule fois pour tout le monde (ensuite le choix de chacun est gardé).
    if (this.settings.viewModeV034 !== true) { this.settings.viewMode = 'details'; this.settings.viewModeV034 = true; }
    delete this.settings.highRefresh; delete this.settings.highRefreshBlocked;   // 0.30 : réglage « Fluidité maximale » supprimé
    this.settings.savesAuto = this.settings.savesAuto !== false;
    this.settings.blockPasskeys = this.settings.blockPasskeys !== false;
    this.settings.customTheme = palette.normalizeCustom(this.settings.customTheme);
    this.settings.themeDots = this.settings.themeDots !== false;
    this.settings.startPage = this.settings.startPage === 'library' ? 'library' : 'accueil';
    this.settings.adblock = this.settings.adblock !== false;
    this.settings.discordMic = this.settings.discordMic !== false;
    this.settings.discordAudio = this.settings.discordAudio !== false;
    this.settings.discordScreen = this.settings.discordScreen !== false;
    this.settings.discordZoom = discordCore.cleanZoom(this.settings.discordZoom);
    if (!SOUND_LEVELS.includes(this.settings.consoleSound)) this.settings.consoleSound = DEFAULT_SETTINGS.consoleSound;
    if (!['console', 'bureau'].includes(this.settings.consoleNextMode)) this.settings.consoleNextMode = DEFAULT_SETTINGS.consoleNextMode;
    this.settings.consoleScreen = screensCore.cleanSaved(this.settings.consoleScreen);
    if (!['auto', 'on', 'off'].includes(this.settings.energySaver)) this.settings.energySaver = 'auto';   // 1.1.2 : économie d'énergie
    this.settings.screenPrimaryFollow = this.settings.screenPrimaryFollow === true;   // 1.1.2 : écran principal
    this.settings.screenPrimaryMemo = primaryCore.cleanMemo(this.settings.screenPrimaryMemo);
    this.settings.diskSearch = this.settings.diskSearch !== false;   // 0.40.3 : chercher aussi les jeux installés sur les autres disques (oui par défaut)
    this.settings.diskSearchNetwork = this.settings.diskSearchNetwork === true;
    this.settings.diskSearchFolders = cleanFolders(this.settings.diskSearchFolders);
    // 1.0 : langue (une première installation suit la langue du système ; une mise à jour garde le français), écran de bienvenue, particules, son, icônes, clé itch.io.
    this.settings.lang = i18n.LANGS.some(l => l[0] === this.settings.lang) ? this.settings.lang : (this.fresh && this.systemLocale ? i18n.fromSystem(this.systemLocale) : 'fr');
    this.settings.onboarding = onboardingCore.prepare(this.settings.onboarding, this.version);
    this.settings.consoleParticles = this.settings.consoleParticles !== false;
    if (!SOUND_PACKS.includes(this.settings.consoleSoundPack)) this.settings.consoleSoundPack = DEFAULT_SETTINGS.consoleSoundPack;
    // 2.0.2 (demandé) : retour aux deux styles. Un style essayé en 2.0.1 reprend son nom d'avant ; les trois qui disparaissent reposent la question.
    if (Object.prototype.hasOwnProperty.call(STYLES_201, this.settings.consoleStyle)) this.settings.consoleStyle = STYLES_201[this.settings.consoleStyle];
    // Une seule fois : en venant de la 2.0, un son ou des icônes qui vont déjà avec le style le suivront (« auto ») ; un autre choix est gardé.
    // La synchronisation passe alors de toutes les heures à toutes les 4 h.
    if (!this.settings.styles202) {
      const look = this.settings.consoleStyle === 'xbox' ? 'xbox' : 'ps5';
      if (!this.settings.styles201) {
        if (this.settings.consoleSoundPack === look) this.settings.consoleSoundPack = 'auto';
        if (this.settings.autoSyncEvery === 60) this.settings.autoSyncEvery = 240;
      }
      delete this.settings.styles201;
      delete this.settings.soundByTheme;
      this.settings.styles202 = true;
    }
    this.settings.consoleVolume = cleanVolume(this.settings.consoleVolume, this.settings.consoleSound);
    delete this.settings.consoleIconStyle;   // 2.1.3 : une seule famille d'icônes, plus de choix
    if (!CONSOLE_STYLES.includes(this.settings.consoleStyle)) this.settings.consoleStyle = '';
    this.settings.itchApiKey = typeof this.settings.itchApiKey === 'string' ? this.settings.itchApiKey.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) : '';
    delete this.settings.consoleBgBlur;   // 1.0 : l'option « Flou d'arrière-plan » est supprimée : le fond du mode console est toujours net
    this.settings.modeTransition = this.settings.modeTransition !== false;
    // 0.40 : le nouveau style (bureau « Studio », console « PS5 », nouvelle transition) est le seul : les anciens interrupteurs d'essai disparaissent du fichier.
    delete this.settings.newTransition; delete this.settings.uiStudio; delete this.settings.uiPs5;
    if (!TRANSITION_SPEEDS.includes(this.settings.transitionSpeed)) this.settings.transitionSpeed = DEFAULT_SETTINGS.transitionSpeed;
    delete this.settings.consoleFx;   // 1.0 : remplacé par « consoleParticles » (particules et lumière du fond, activées par défaut)
    if (!STICK_MODES.includes(this.settings.consoleStick)) this.settings.consoleStick = DEFAULT_SETTINGS.consoleStick;
    this.settings.consoleSaver = veille.normalize(this.settings.consoleSaver);
    if (!GLYPH_CHOICES.includes(this.settings.consoleGlyphs)) this.settings.consoleGlyphs = DEFAULT_SETTINGS.consoleGlyphs;
    this.settings.updateFeedUrl = appUpdateCore.cleanFeedUrl(this.settings.updateFeedUrl);
    this.settings.appAutoUpdate = this.settings.appAutoUpdate !== false;
    this.settings.appUpdateEvery = updateSchedule.cleanEvery(this.settings.appUpdateEvery);
    this.settings.appUpdateAtStart = this.settings.appUpdateAtStart !== false;
    this.settings.appUpdateLastCheck = Number.isFinite(Number(this.settings.appUpdateLastCheck)) && Number(this.settings.appUpdateLastCheck) > 0 ? Math.round(Number(this.settings.appUpdateLastCheck)) : 0;
    this.settings.autoSyncStart = this.settings.autoSyncStart !== false;
    this.settings.autoSyncAfterGame = this.settings.autoSyncAfterGame !== false;
    if (!SYNC_EVERY.includes(this.settings.autoSyncEvery)) this.settings.autoSyncEvery = DEFAULT_SETTINGS.autoSyncEvery;
    delete this.settings.xboxClientId;   // ancien réglage : la connexion Xbox n'existe plus
    return this.getState();
  }

  // 1.0 : la clé API d'itch.io ne part jamais vers l'interface (seulement « clé enregistrée : oui/non »).
  settingsForUi() {
    const s = Object.assign({}, this.settings);
    s.itchKeySet = !!s.itchApiKey;
    delete s.itchApiKey;
    delete s.radio;   // 2.1.5 : favoris et adresses des radios : la page les reçoit par radioState, sans les adresses
    return s;
  }

  // 2.0.1 : le titre et les lignes de l'écran « Bienvenue » pour la version installée (core/nouveautes.js).
  welcome() {
    const label = onboardingCore.welcomeLabel(this.version);
    return { label, items: nouveautes.welcomeNews(label, process.platform) };
  }

  getState() {
    return {
      games: this.library.games,
      settings: this.settingsForUi(),
      busy: this.busy,
      running: this.runningList(),
      steamDl: this.steamDl,
      shops: shops.SHOPS.map(x => ({ id: x.id, launcher: x.launcher, label: x.label, about: x.about, canSearch: !!x.search, standalone: !!x.standalone, free: shops.FREE_PAGES[x.id] || null })),
      social: shops.SOCIAL.map(x => ({ id: x.id, launcher: x.launcher, label: x.label, about: x.about })),
      socialApps: shops.SOCIAL_APPS.map(x => ({ launcher: x.launcher, label: x.label, note: x.note, unavailable: !!x.unavailable })),
      notice: [this.libraryFile.recovered, this.settingsFile.recovered].filter(Boolean).join(' ') || null,
      onboardingPending: onboardingCore.isPending(this.settings.onboarding, this.version),   // 1.0 : l'écran de bienvenue doit-il s'afficher ?
      welcomePending: onboardingCore.isWelcomePending(this.settings.onboarding, this.version) && this.welcome().items.length > 0,   // « Bienvenue sur Omni X.Y » après une mise à jour
      welcomeNews: this.welcome(),
      version: this.version || '',
      fresh: this.fresh === true
    };
  }

  async saveSettings(patch) {
    const p = patch || {};
    const s = this.settings;
    if (Array.isArray(p.themeExtras)) s.themeExtras = cleanThemeExtras(p.themeExtras);
    if (typeof p.theme === 'string' && validTheme(p.theme, s.themeExtras)) s.theme = p.theme;
    else if (!validTheme(s.theme, s.themeExtras)) s.theme = DEFAULT_SETTINGS.theme;   // le thème choisi vient d'être supprimé
    if (typeof p.consoleTheme === 'string' && validConsoleTheme(p.consoleTheme, s.themeExtras)) s.consoleTheme = p.consoleTheme;   // thème du mode console
    else if (!validConsoleTheme(s.consoleTheme, s.themeExtras)) s.consoleTheme = DEFAULT_SETTINGS.theme;   // le thème de la console vient d'être supprimé
    if (p.customTheme && typeof p.customTheme === 'object') s.customTheme = palette.normalizeCustom(Object.assign({}, s.customTheme, p.customTheme));
    if (typeof p.themeDots === 'boolean') s.themeDots = p.themeDots;
    if (p.startPage === 'accueil' || p.startPage === 'library') s.startPage = p.startPage;   // 1.4.4 : page ouverte en premier (bureau)
    if (p.a11y && typeof p.a11y === 'object') s.a11y = a11y.clean(Object.assign({}, s.a11y, p.a11y));   // 0.39 : accessibilité
    if (p.phoneSync && typeof p.phoneSync === 'object') s.phoneSync = phonechoice.clean(Object.assign({}, s.phoneSync, p.phoneSync));   // 2.0.1
    if (p.padMap && typeof p.padMap === 'object') s.padMap = padmap.clean(p.padMap);   // 1.1.3 : boutons de la manette
    if (p.keys && typeof p.keys === 'object') s.keys = keymap.clean(p.keys);             // 1.1.3 : raccourcis clavier
    for (const k of ['steamApiKey', 'steamId', 'steamDir']) {
      if (typeof p[k] === 'string') s[k] = p[k].trim();
    }
    if (typeof p.autoEnrich === 'boolean') s.autoEnrich = p.autoEnrich;
    if (typeof p.toolsAutoUpdate === 'boolean') s.toolsAutoUpdate = p.toolsAutoUpdate;
    if (typeof p.toolsAutoInstall === 'boolean') s.toolsAutoInstall = p.toolsAutoInstall;
    if (typeof p.installDialog === 'boolean') s.installDialog = p.installDialog;
    if (typeof p.shortcutOnInstall === 'boolean') s.shortcutOnInstall = p.shortcutOnInstall;   // 1.1.2
    for (const k of ['dlResume', 'dlAutoUpdate', 'dlSlow', 'dlNotify', 'freeAlerts']) if (typeof p[k] === 'boolean') s[k] = p[k];   // 1.1.3 : téléchargements
    if (typeof p.steamDlRestart === 'boolean') s.steamDlRestart = p.steamDlRestart;   // 1.0.2 : Aurelia ferme puis rouvre Steam autour d'une installation
    if (typeof p.backupDir === 'string') s.backupDir = p.backupDir.trim();
    for (const k of ['syncDir', 'capturesDir']) if (typeof p[k] === 'string') s[k] = p[k].trim().slice(0, 1000);   // 1.1.3
    if (typeof p.consoleAutoStart === 'boolean') s.consoleAutoStart = p.consoleAutoStart;
    if (typeof p.minimizeOnLaunch === 'boolean') s.minimizeOnLaunch = p.minimizeOnLaunch;
    if (typeof p.savesAuto === 'boolean') s.savesAuto = p.savesAuto;
    if (typeof p.autoStartOs === 'boolean') s.autoStartOs = p.autoStartOs;
    if (typeof p.menuEntry === 'boolean') s.menuEntry = p.menuEntry;   // 0.38 : raccourci dans le menu des applications (Linux, AppImage) : permet d'épingler Omni à la barre des tâches
    if (typeof p.closeToTray === 'boolean') s.closeToTray = p.closeToTray;   // 0.34 : la croix réduit dans la zone de notification
    if (typeof p.steamQuietStart === 'boolean') s.steamQuietStart = p.steamQuietStart;   // 1.2.6 : ouvrir Steam caché avec Omni
    if (typeof p.trayHintShown === 'boolean') s.trayHintShown = p.trayHintShown;
    if (p.windowState !== undefined) s.windowState = windowstate.clean(p.windowState);
    if (typeof p.whatsNewSeen === 'string') s.whatsNewSeen = nouveautes.cleanSeen(p.whatsNewSeen);
    if (typeof p.uiScale === 'string' && uiscale.PREF_IDS.includes(p.uiScale)) s.uiScale = p.uiScale;
    if (typeof p.uiScaleConsole === 'string' && uiscale.PREF_IDS.includes(p.uiScaleConsole)) s.uiScaleConsole = p.uiScaleConsole;
    if (typeof p.blockPasskeys === 'boolean') s.blockPasskeys = p.blockPasskeys;
    if (typeof p.adblock === 'boolean') s.adblock = p.adblock;
    for (const k of ['steamChatKeepOpen', 'msgPopup', 'msgPreview']) if (typeof p[k] === 'boolean') s[k] = p[k];   // 1.1.3 : messages reçus
    if (typeof p.discordKeepOpen === 'boolean') s.discordKeepOpen = p.discordKeepOpen;   // 1.1.1 : « Rester ouvert » (sinon la page se ferme après 10 min hors de l'écran, sauf si du son est détecté)
    if (typeof p.elementKeepOpen === 'boolean') s.elementKeepOpen = p.elementKeepOpen;
    if (Array.isArray(p.chatSeen)) s.chatSeen = ['discord', 'element', 'soc-steam'].filter(id => p.chatSeen.includes(id));   // 1.2.13 : pages de discussion déjà ouvertes
    if (typeof p.discordMic === 'boolean') s.discordMic = p.discordMic;
    if (typeof p.discordAudio === 'boolean') s.discordAudio = p.discordAudio;
    if (typeof p.discordScreen === 'boolean') s.discordScreen = p.discordScreen;
    if (p.discordZoom != null && Number.isFinite(Number(p.discordZoom))) s.discordZoom = discordCore.cleanZoom(p.discordZoom);
    if (typeof p.vsyncOff === 'boolean') s.vsyncOff = p.vsyncOff;
    if (typeof p.electronAutoUpdate === 'boolean') s.electronAutoUpdate = p.electronAutoUpdate;
    if (typeof p.appAutoUpdate === 'boolean') s.appAutoUpdate = p.appAutoUpdate;
    if (typeof p.appAutoRestart === 'boolean') s.appAutoRestart = p.appAutoRestart;
    if (typeof p.steamFamilyShared === 'boolean') s.steamFamilyShared = p.steamFamilyShared;   // 0.39 : lire aussi les jeux partagés par la Steam Famille   // 0.39 : redémarrage automatique (décompte de 3 s) après le téléchargement
    if (typeof p.appUpdateEvery === 'string' && Object.prototype.hasOwnProperty.call(updateSchedule.EVERY, p.appUpdateEvery)) s.appUpdateEvery = p.appUpdateEvery;
    if (typeof p.appUpdateAtStart === 'boolean') s.appUpdateAtStart = p.appUpdateAtStart;
    if (Number.isFinite(Number(p.appUpdateLastCheck)) && Number(p.appUpdateLastCheck) >= 0) s.appUpdateLastCheck = Math.round(Number(p.appUpdateLastCheck));
    if (typeof p.updateFeedUrl === 'string') s.updateFeedUrl = appUpdateCore.cleanFeedUrl(p.updateFeedUrl);   // https seulement ; une adresse refusée efface le champ
    if (typeof p.consoleSound === 'string' && SOUND_LEVELS.includes(p.consoleSound)) s.consoleSound = p.consoleSound;
    if (typeof p.diskSearch === 'boolean') s.diskSearch = p.diskSearch;   // 0.40.3 : recherche des jeux sur les disques
    if (typeof p.diskSearchNetwork === 'boolean') s.diskSearchNetwork = p.diskSearchNetwork;
    if (p.diskSearchFolders !== undefined) s.diskSearchFolders = cleanFolders(p.diskSearchFolders);
    if (['auto', 'on', 'off'].includes(p.energySaver)) s.energySaver = p.energySaver;
    if (typeof p.screenPrimaryFollow === 'boolean') s.screenPrimaryFollow = p.screenPrimaryFollow;
    if (p.screenPrimaryMemo !== undefined) s.screenPrimaryMemo = primaryCore.cleanMemo(p.screenPrimaryMemo);
    if (p.consoleScreen !== undefined) s.consoleScreen = screensCore.cleanSaved(p.consoleScreen);   // 0.40.3 : écran choisi pour le mode console (nom, taille, place ; jamais un numéro d'écran)
    if (typeof p.consoleNextMode === 'string' && ['console', 'bureau'].includes(p.consoleNextMode)) s.consoleNextMode = p.consoleNextMode;   // 0.40.3 : dernier choix de la fenêtre « Éteindre / Redémarrer »
    if (typeof p.gridDensity === 'string' && ['compact', 'normal', 'large'].includes(p.gridDensity)) s.gridDensity = p.gridDensity;
    if (CONSOLE_VIEWS.includes(p.consoleView)) s.consoleView = p.consoleView;   // 2.1.1 : affichage du mode console
    if (typeof p.viewMode === 'string' && VIEW_MODES.includes(LEGACY_VIEW_MODES[p.viewMode] || p.viewMode)) s.viewMode = LEGACY_VIEW_MODES[p.viewMode] || p.viewMode;
    if (typeof p.tableSort === 'string') { if (TABLE_SORT_RE.test(p.tableSort)) s.tableSort = p.tableSort; else delete s.tableSort; }
    if (Array.isArray(p.userCats)) s.userCats = filterCore.cleanUserCats(p.userCats);
    if (typeof p.modeTransition === 'boolean') s.modeTransition = p.modeTransition;
    if (typeof p.transitionSpeed === 'string' && TRANSITION_SPEEDS.includes(p.transitionSpeed)) s.transitionSpeed = p.transitionSpeed;
    if (typeof p.lang === 'string' && i18n.LANGS.some(l => l[0] === p.lang)) s.lang = p.lang;
    if (p.newsLang === 'fr' || p.newsLang === 'en') s.newsLang = p.newsLang;   // 2.0.1 : langue des actualités de tous les jeux ('' : celle d'Omni)
    if (p.onboarding && typeof p.onboarding === 'object') s.onboarding = onboardingCore.apply(s.onboarding, p.onboarding, this.version);
    if (typeof p.consoleParticles === 'boolean') s.consoleParticles = p.consoleParticles;
    if (typeof p.consoleSoundPack === 'string' && SOUND_PACKS.includes(p.consoleSoundPack)) s.consoleSoundPack = p.consoleSoundPack;
    if (p.consoleVolume !== undefined) { s.consoleVolume = cleanVolume(p.consoleVolume, s.consoleSound); s.consoleSound = volumeToLevel(s.consoleVolume); }
    if (typeof p.consoleStyle === 'string' && CONSOLE_STYLES.includes(p.consoleStyle)) s.consoleStyle = p.consoleStyle;
    if (typeof p.itchApiKey === 'string') s.itchApiKey = p.itchApiKey.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
    if (typeof p.consoleStick === 'string' && STICK_MODES.includes(p.consoleStick)) s.consoleStick = p.consoleStick;
    if (typeof p.consoleSaver === 'string' && veille.CHOICES.includes(p.consoleSaver)) s.consoleSaver = p.consoleSaver;
    if (typeof p.consoleGlyphs === 'string' && GLYPH_CHOICES.includes(p.consoleGlyphs)) s.consoleGlyphs = p.consoleGlyphs;
    if (typeof p.autoSyncStart === 'boolean') s.autoSyncStart = p.autoSyncStart;
    if (typeof p.autoSyncAfterGame === 'boolean') s.autoSyncAfterGame = p.autoSyncAfterGame;   // 1.1.2
    if (SYNC_EVERY.includes(p.autoSyncEvery)) s.autoSyncEvery = p.autoSyncEvery;
    await this.settingsFile.save();
    return s;
  }

  async persist() {
    await this.libraryFile.save();
  }

  // ---------- Export / import (comme dans Heroic) ----------

  backupInfo() {
    const d = this.backupDeps;
    return {
      ok: !!d,
      parts: backupCore.partsInfo(),
      folder: this.settings.backupDir || (d && d.desktopDir) || '',
      fileName: backupCore.exportFileName(new Date(this.now()))
    };
  }

  async exportBackup(opts) {
    const d = this.backupDeps;
    if (!d) return { ok: false, message: 'L\'export n\'est pas disponible ici.' };
    const o = opts || {};
    const parts = (Array.isArray(o.parts) ? o.parts : []).filter(id => typeof id === 'string');
    if (!parts.length) return { ok: false, message: 'Coche au moins une partie à exporter.' };
    const folder = String(o.folder || '').trim() || d.desktopDir;
    if (!folder || !path.isAbsolute(folder)) return { ok: false, message: 'Choisis un dossier de destination.' };
    const when = new Date(this.now());
    let authFiles = [];
    if (parts.includes('login') && d.authStore) authFiles = await d.authStore.list();
    const cards = parts.includes('cards') && d.cards ? await d.cards.read() : undefined;   // 1.3.3
    const buf = backupCore.buildZip({ library: this.library, settings: this.settings, authFiles, cards, parts, now: when, appVersion: o.appVersion || '' });
    try {
      await d.mkdir(folder);
      let name = backupCore.exportFileName(when);
      let full = path.join(folder, name);
      const exists = d.exists || (f => this.fileExists(f));
      for (let n = 2; n < 100 && await exists(full); n++) {
        name = backupCore.exportFileName(when).replace(/\.zip$/, ' (' + n + ').zip');
        full = path.join(folder, name);
      }
      await d.writeFile(full, buf);
      if (folder !== d.desktopDir || this.settings.backupDir) { this.settings.backupDir = folder; await this.settingsFile.save(); }
      return { ok: true, path: full, name, folder, size: buf.length, message: 'Export terminé : « ' + name + ' » est dans le dossier choisi.' };
    } catch (e) {
      this.log('Export : ' + (e && e.message ? e.message : e));
      return { ok: false, message: 'Je n\'ai pas pu écrire le fichier dans ce dossier (détails dans journal.txt).' };
    }
  }

  // Lit une sauvegarde et dit ce qu'elle contient. Rien n'est modifié tant que importApply n'est pas appelé.
  async importInspect(filePath) {
    const d = this.backupDeps;
    if (!d) return { ok: false, message: 'L\'import n\'est pas disponible ici.' };
    this.pendingImport = null;
    try {
      const buf = await d.readFile(String(filePath || ''));
      const opened = backupCore.inspect(buf);
      this.pendingImport = opened;
      // 1.1.10 (audit S1) : ce que « Paramètres des jeux » changerait dans le lancement, pour le montrer avant.
      const gs = opened.available.find(a => a.id === 'gameSettings');
      if (gs) {
        const changes = backupCore.launchChanges(opened, this.library);
        gs.launchTotal = changes.length;
        gs.launchChanges = changes.slice(0, backupCore.MAX_SHOWN);
      }
      return {
        ok: true,
        exportedAt: opened.manifest.exportedAt || '',
        appVersion: opened.manifest.appVersion || '',
        parts: opened.available
      };
    } catch (e) {
      const known = e && e.message && /sauvegarde|zip|chiffr|compression|fichier/i.test(e.message);
      if (!known) this.log('Import (lecture) : ' + (e && e.message ? e.message : e));
      return { ok: false, message: known ? e.message : 'Je n\'ai pas pu lire ce fichier.' };
    }
  }

  async importApply(selected, opts) {
    const d = this.backupDeps;
    const opened = this.pendingImport;
    if (!d || !opened) return { ok: false, message: 'Choisis d\'abord une sauvegarde à importer.' };
    const ids = (Array.isArray(selected) ? selected : []).filter(id => opened.available.some(a => a.id === id));
    if (!ids.length) return { ok: false, message: 'Coche au moins une partie à importer.' };
    try {
      const before = JSON.stringify(this.library);
      const r = await backupCore.apply(opened, ids, { library: this.library, now: this.now(), launch: !!(opts && opts.launch === true) }, { fileExists: p => this.fileExists(p) });
      if (r.settingsPatch && Object.keys(r.settingsPatch).length) await this.saveSettings(r.settingsPatch);
      if (r.radio) await this.radioImport(r.radio);
      if (r.cards && d.cards) r.summary.cards = (await d.cards.merge(r.cards)).games;
      if (r.authFiles.length && d.authStore) {
        await d.authStore.write(r.authFiles);
        this.epicCache = null; this.gogCache = null; this.amazonCache = null;
      }
      if (JSON.stringify(this.library) !== before) await this.persist();
      this.pendingImport = null;
      const sm = r.summary;
      const bits = [];
      if (sm.library !== undefined) bits.push(plural(sm.library, 'jeu ajouté', 'jeux ajoutés'));
      if (sm.sideloaded !== undefined) bits.push(plural(sm.sideloaded, 'jeu ajouté à la main', 'jeux ajoutés à la main'));
      if (sm.gameSettings !== undefined) bits.push(plural(sm.gameSettings, 'jeu avec ses réglages', 'jeux avec leurs réglages'));
      if (sm.playtime !== undefined) bits.push(plural(sm.playtime, 'temps de jeu repris', 'temps de jeu repris'));
      if (sm.categories !== undefined) bits.push(plural(sm.categories, 'jeu catégorisé', 'jeux catégorisés'));
      if (sm.cards !== undefined) bits.push(plural(sm.cards, 'jeu avec ses cartes', 'jeux avec leurs cartes'));
      if (sm.general !== undefined) bits.push('paramètres repris');
      if (sm.login !== undefined) bits.push('connexions reprises (ouvre « Connexion » pour vérifier)');
      return {
        ok: true, summary: sm, skipped: r.skipped,
        message: 'Import terminé : ' + (bits.join(', ') || 'rien à changer') + '.' + (r.skipped ? ' ' + plural(r.skipped, 'jeu de la sauvegarde n\'est pas dans ta bibliothèque', 'jeux de la sauvegarde ne sont pas dans ta bibliothèque') + ' : coche aussi « Jeux installés et bibliothèque » pour les ajouter.' : ''),
        theme: this.settings.theme
      };
    } catch (e) {
      this.log('Import : ' + (e && e.message ? e.message : e));
      return { ok: false, message: 'L\'import a échoué (détails dans journal.txt). Rien n\'a été supprimé.' };
    }
  }

  // ---------- Steam ----------

  async syncSteam() {
    if (this.busy === 'sync') return { ok: false, message: 'Une synchronisation est déjà en cours.' };
    this.busy = 'sync';
    try {
      const r = await this._step('Steam', () => this._syncSteam());
      await this._saveReport();
      if (r && r.ok) this._queueAchievementRefresh();
      return r;
    } finally {
      this.busy = null;
    }
  }

  async _syncSteam() {
    if (this.isOff('Steam')) return skippedOff();
    {
      const s = this.settings;
      const L = this.library;
      const now = this.now();
      const warnings = [];
      let added = 0;
      let installedCount = 0;
      let ownedCount = 0;

      const steamDir = s.steamDir || await steam.findSteamDir(this.steamOpts);
      let installed = null;
      if (steamDir) {
        try {
          installed = await steam.readInstalledGames(steamDir);
          warnings.push(...installed.warnings);
          this.detect = this.detect || {};
          this.detect.steam = { at: new Date().toISOString(), dir: steamDir, libraries: (installed.libraries || []).slice(0, 20), manifests: installed.games.length,
            installed: installed.games.filter(x => x.installed).length, notInstalled: installed.games.filter(x => !x.installed).length, warnings: installed.warnings.slice(0, 10) };
        } catch (e) {
          warnings.push('Lecture des jeux installés impossible : ' + e.message);
        }
      } else {
        warnings.push('Steam n\'a pas été trouvé sur cet ordinateur. Tu peux indiquer son dossier dans « Options ».');
      }

      // Jeux possédés : Steam n'en garde aucune liste sur le PC. Deux voies : la connexion à Steam
      // (fenêtre web, sans clé) ou, en secours, une clé API personnelle.
      let owned = null;
      let ownedBy = '';
      let session = { loggedIn: false, steamId: '' };
      if (this.steamSession) {
        try { session = await this.steamSession.status(); } catch (e) { this.log('État de la connexion Steam illisible : ' + e.message); }
      }
      const apiId = s.steamId || session.steamId;
      if (s.steamApiKey && apiId) {
        try {
          const id = await steam.resolveSteamId(apiId, { apiKey: s.steamApiKey, fetchImpl: this.fetchImpl });
          owned = await steam.fetchOwnedGames({ apiKey: s.steamApiKey, steamId: id, fetchImpl: this.fetchImpl });
          ownedBy = 'api';
        } catch (e) {
          warnings.push(e.message);
        }
      }
      let unknownNote = '';
      if (!owned && session.loggedIn) {
        try {
          // La méthode « jeton » refusée une fois l'est presque toujours ensuite : on la saute pendant 24 h (elle coûte près d'une minute à chaque fois).
          const dead = cleanTokenDead(this.settings.steamTokenDead);
          const skipTokens = !!(dead && dead.steamId === session.steamId && this.clock() - dead.at < TOKEN_RETRY_MS);
          owned = await steam.fetchOwnedFromSession(this.steamSession, session.steamId, m => this.log(m), this.fetchImpl, { skipTokens });
          ownedBy = 'connexion';
          // Sautée : la date du premier refus est gardée (la pause de 24 h ne se prolonge pas d'elle-même). Un jeton de la session qui marche enfin
          // (0.34.1) remet la méthode en jeu tout de suite.
          const nextDead = owned.tokenFailed ? (skipTokens && dead ? dead : { at: this.clock(), steamId: session.steamId }) : null;
          if (JSON.stringify(nextDead) !== JSON.stringify(dead)) { this.settings.steamTokenDead = nextDead; await this.settingsFile.save(); }
          if (nextDead && !skipTokens) this.log('Steam : la méthode par jeton est refusée ; elle sera sautée pendant 24 h pour accélérer les synchronisations.');
          if (Array.isArray(owned.unknown) && owned.unknown.length) {
            const extra = await this._steamUnknownApps(owned.unknown);
            unknownNote = extra.note;
            if (extra.games.length) { const keep = owned.slice(); keep.push(...extra.games); if (owned.webToken) Object.defineProperty(keep, 'webToken', { value: owned.webToken, enumerable: false }); owned = keep; }
          }
        } catch (e) {
          warnings.push(e.code === 'login'
            ? 'Ta connexion à Steam a expiré : reconnecte-toi dans la page « Connexion ».'
            : 'Jeux possédés : ' + e.message + ' (détails dans journal.txt). L\'import de ton fichier Playnite reste possible.');
        }
      }
      // 1.1.6 (demandé) : une seule connexion suffit. Sans connexion par page web ni clé, Aurelia (connecté pour les téléchargements) donne aussi la liste.
      let viaAurelia = false;
      if (!owned && (this.platform === 'win32' || this.platform === 'linux') && this.steamdl && this.steamdl.aurelia && this.steamdl.aurelia.ownedGames) {
        try {
          if ((await this.steamDlStatus()).loggedIn) {
            viaAurelia = true;
            owned = await this.steamdl.aurelia.ownedGames();
            ownedBy = 'aurelia';
            this.log('Steam : ' + owned.length + ' jeux possédés lus par Aurelia.');
          }
        } catch (e) {
          this.log('Steam : liste des jeux par Aurelia illisible : ' + (e && e.message ? e.message : e) + (e && e.tail ? ' — ' + e.tail : ''));
          warnings.push('Jeux possédés : Aurelia n\'a pas donné la liste cette fois (détails dans journal.txt).');
        }
      }
      if (!owned && !viaAurelia && !session.loggedIn && !(s.steamApiKey && apiId)) {
        warnings.push('Pour voir aussi tes jeux Steam non installés, connecte-toi à Steam dans la page « Connexion ».');
      }

      if (!installed && !owned) {
        return { ok: false, message: warnings.join(' ') || 'Rien à synchroniser.', warnings };
      }

      // Si on a pu lire le disque, tout ce qui n'est plus trouvé est considéré comme désinstallé.
      if (installed) {
        for (const g of L.games) for (const src of g.sources) if (src.launcher === 'Steam' && !src.manifestOnly) src.installed = false;   // manifestOnly : vérifié à part (1.1.2)
      }

      if (owned) {
        for (const o of owned) {
          const r = lib.upsert(L, Object.assign({
            title: o.name, launcher: 'Steam', externalId: o.appid, hours: o.hours, lastPlayed: o.lastPlayed
          }, steam.coverUrls(o.appid)), now);
          if (r && r.created) added++;
          ownedCount++;
        }
      }
      // Compte Steam de ce PC (pour reconnaître les jeux prêtés par la Steam Famille) : celui de la connexion si on l'a, sinon le dernier compte
      // connecté dans le client Steam (loginusers.vdf).
      let local = { stats: {}, steamId: '' };
      if (steamDir) {
        try { local = await steamlocal.readLocalStats(steamDir, { steamId: apiId && /^\d{17}$/.test(apiId) ? apiId : '' }); } catch (e) { warnings.push('Lecture locale de Steam impossible : ' + e.message); }
      }
      const me = (apiId && /^\d{17}$/.test(apiId) ? apiId : '') || local.steamId || '';
      {
        const people = Object.assign({}, this.settings.steamPeople);
        let changed = false;
        for (const u of local.users || []) {
          const nm = String(u.persona || '').trim();   // le pseudo seulement, jamais le nom de compte
          if (/^\d{17}$/.test(String(u.steamId)) && nm && people[u.steamId] !== nm) { people[u.steamId] = nm; changed = true; }
        }
        if (changed) { this.settings.steamPeople = cleanSteamPeople(people); await this.settingsFile.save(); }
      }
      const ownedIds = owned ? new Set(owned.map(o => String(o.appid))) : null;
      const familyOwners = new Set();
      if (installed) {
        for (const g of installed.games) {
          const inc = Object.assign({
            title: g.name, launcher: 'Steam', externalId: g.appid, installed: g.installed, installPath: g.installPath, updateAvailable: !!g.updateAvailable,
            sizeOnDisk: g.installed && g.sizeOnDisk > 0 ? g.sizeOnDisk : 0,   // 1.0 : taille lue dans le fichier du jeu (vue « Détail » de la bibliothèque) ; rien à calculer
            detectedBy: g.installed ? (this.platform === 'linux' ? 'steam-linux' : 'steam-manifest') : undefined
          }, steam.coverUrls(g.appid));
          // Dernière partie notée par Steam sur ce PC : jamais plus ancienne que ce qu'on sait déjà.
          const known = L.games.flatMap(x => x.sources).find(x => x.launcher === 'Steam' && x.externalId === String(g.appid));
          if (g.lastPlayed && (!known || !known.lastPlayed || String(g.lastPlayed) > String(known.lastPlayed))) inc.lastPlayed = g.lastPlayed;
          // Provenance : dans la liste de ton compte → à toi ; sinon, installé avec un autre propriétaire de licence → Steam Famille.
          if (ownedIds && ownedIds.has(String(g.appid))) { inc.origin = 'owned'; inc.ownerId = me; }
          else if (g.lastOwner && me && g.lastOwner !== me) { inc.origin = 'family'; inc.ownerId = g.lastOwner; }
          else if (g.lastOwner && me && g.lastOwner === me) { inc.origin = 'owned'; inc.ownerId = me; }
          if (inc.origin === 'family' && /^\d{17}$/.test(String(inc.ownerId || ''))) familyOwners.add(String(inc.ownerId));
          const r = lib.upsert(L, inc, now);
          if (r && r.created) added++;
          if (g.installed) installedCount++;
        }
      }
      // 0.30 : le nom de ceux qui partagent leurs jeux en famille, même quand leur compte ne s'est jamais connecté sur ce PC.
      if (familyOwners.size) { try { await this._learnPeople(Array.from(familyOwners), s.steamApiKey); } catch (e) { this.log('Steam Famille : noms illisibles (' + clipText(e && e.message || 'inconnue') + ').'); } }
      if (owned && me) {
        for (const o of owned) {
          const src = L.games.flatMap(x => x.sources).find(x => x.launcher === 'Steam' && x.externalId === String(o.appid));
          if (src && !src.originManual) { src.origin = 'owned'; src.ownerId = me; }
        }
      }

      // 0.39 : Steam Famille : les jeux partagés par les autres membres du groupe, installés ou non (réglage « steamFamilyShared », activé par défaut).
      // Lecture prudente : un refus de Steam ne gêne jamais la synchronisation ; on garde seulement les jeux installés reconnus plus haut.
      let familyNote = '';
      let familyCount = 0;
      if (this.settings.steamFamilyShared !== false && me) {
        try {
          const fam = await this._steamFamilyShared({ owned, ownedBy, me, L, now });
          familyNote = fam.note;
          familyCount = fam.count;
          if (fam.added) added += fam.added;
        } catch (e) {
          this.log('Steam Famille : lecture impossible (' + clipText(e && e.message || 'inconnue') + ').');
          familyNote = 'Steam Famille : liste partagée non lue (' + clipText(e && e.message || 'erreur') + ') : seuls les jeux installés sont reconnus';
        }
      }

      // Secours local : les statistiques que Steam garde sur ce PC (dernière partie, temps de jeu), même sans connexion à Steam.
      let localUpdated = 0, localAdded = 0;
      const sids = Object.keys(local.stats || {});
      if (sids.length) {
        const bySteamId = new Map();
        for (const g of L.games) for (const x of g.sources) if (x.launcher === 'Steam' && x.externalId) bySteamId.set(String(x.externalId), x);
        const unknown = new Set();
        for (const id of sids) {
          const st = local.stats[id];
          const src = bySteamId.get(id);
          if (src) {
            let ch = false;
            if (st.lastPlayed && (!src.lastPlayed || String(st.lastPlayed) > String(src.lastPlayed))) { src.lastPlayed = st.lastPlayed; ch = true; }
            if (st.hours > (Number(src.hours) || 0)) { src.hours = st.hours; ch = true; }
            if (ch) localUpdated++;
          } else unknown.add(id);
        }
        // Jeux déjà lancés sur ce PC, absents de la bibliothèque (désinstallés, liste en ligne indisponible) : ajoutés si leur nom est connu de Steam (appinfo.vdf).
        if (unknown.size && steamDir) {
          try {
            let names = null;
            try { names = await steamlocal.readAppInfo(steamDir, unknown); }
            catch (e) {
              // 1.2.15 : Steam range parfois ce fichier dans un autre de ses dossiers (sauf si le dossier a été indiqué à la main).
              if (e && e.code === 'ENOENT' && !s.steamDir) {
                for (const dir of await steam.listSteamDirs(this.steamOpts)) {
                  if (dir === steamDir) continue;
                  try { names = await steamlocal.readAppInfo(dir, unknown); break; } catch (x) { /* dossier suivant */ }
                }
              }
              if (!names) throw e;
            }
            for (const id of unknown) {
              const info = names[id];
              if (!info || !info.name || (info.type && info.type !== 'game')) continue;
              const st = local.stats[id];
              const r = lib.upsert(L, Object.assign({ title: info.name, launcher: 'Steam', externalId: id, installed: false, hours: st.hours, lastPlayed: st.lastPlayed || undefined }, steam.coverUrls(id)), now);
              if (r && r.created) { added++; localAdded++; }
            }
          } catch (e) {
            // 1.1.1 : fichier absent (dossier Steam déplacé ou disque débranché) : une seule ligne par dossier et par lancement d'Omni, pas une par synchronisation (16 fois en 3 jours).
            this._appinfoLogged = this._appinfoLogged || new Set();
            const key = String(steamDir) + '|' + String(e && e.code || e && e.message);
            if (!this._appinfoLogged.has(key)) {
              this._appinfoLogged.add(key);
              const there = e && e.code === 'ENOENT' && await fsp.access(path.join(String(steamDir), 'steamapps')).then(() => true, () => false);
              if (there) this.log('Steam (local) : ce dossier Steam n\'a pas de fichier appinfo.vdf : les noms des jeux jamais installés viennent alors de ton compte Steam.');   // 1.2.15 : le dossier existe bien
              else this.log('Steam (local) : appinfo.vdf non lu (' + e.message + ')' + (e && e.code === 'ENOENT' ? ' : le dossier Steam indiqué n\'existe plus ou son disque est absent (Options › Comptes et boutiques › Réglages avancés de Steam)' : '') + '.');
            }
          }
        }
      }
      await this.persist();

      const parts = [];
      if (owned) parts.push(plural(ownedCount, 'jeu possédé', 'jeux possédés') + (ownedBy === 'connexion' && owned ? (!owned.some(o => o.hours > 0) ? ' (heures de jeu : celles de ce PC)' : ' (heures de jeu : celles de ton compte Steam)') : ''));
      if (unknownNote) parts.push(unknownNote);
      if (familyCount) parts.push(plural(familyCount, 'jeu de la Steam Famille', 'jeux de la Steam Famille'));
      if (familyNote) parts.push(familyNote);
      if (installed) parts.push(plural(installedCount, 'jeu installé', 'jeux installés'));
      if (localUpdated || localAdded) parts.push('infos locales de Steam : ' + plural(localUpdated, 'jeu mis à jour', 'jeux mis à jour') + (localAdded ? ', ' + plural(localAdded, 'ajouté', 'ajoutés') : ''));
      return {
        ok: true, added, installedCount, ownedCount, ownedBy, warnings, localUpdated, localAdded,
        message: 'Steam : ' + parts.join(', ') + ' · ' + plural(added, 'nouveau jeu ajouté', 'nouveaux jeux ajoutés') + '.'
      };
    }
  }

  // Steam Famille : lit la bibliothèque partagée (voir steam.fetchFamilyShared) et marque chaque jeu « Steam Famille » avec le nom du propriétaire.
  // Un jeu que tu possèdes aussi n'est jamais marqué famille ; un choix fait à la main dans la fiche (originManual) n'est jamais écrasé.
  async _steamFamilyShared({ owned, ownedBy, me, L, now }) {
    const token = owned && owned.webToken ? owned.webToken : '';
    if (!token) {
      const why = ownedBy === 'api' ? 'avec une clé API, Steam ne donne pas la liste de la famille : connecte-toi à Steam dans la page « Connexion »'
        : ownedBy === 'aurelia' ? 'Aurelia ne donne pas la famille : connecte-toi aussi à Steam dans la page « Connexion »' : 'jeton web indisponible cette fois';
      this.log('Steam Famille : liste partagée non lue (' + why + ').');
      return { note: owned ? 'Steam Famille : liste complète indisponible (' + why + '), seuls les jeux installés sont reconnus' : '', count: 0, added: 0 };
    }
    const fam = await steam.fetchFamilyShared({ accessToken: token, steamId: me, fetchImpl: this.fetchImpl });
    if (!fam.member) { this.log('Steam Famille : ce compte ne fait partie d\'aucun groupe familial.'); return { note: '', count: 0, added: 0 }; }
    const ownedIds = new Set((owned || []).map(o => String(o.appid)));
    let added = 0, count = 0;
    const owners = new Set(fam.members);
    for (const a of fam.apps) {
      if (ownedIds.has(a.appid)) continue;   // tu le possèdes aussi : c'est « à toi »
      const ownerId = a.owners[0] || '';
      const known = L.games.flatMap(x => x.sources).find(x => x.launcher === 'Steam' && x.externalId === a.appid);
      if (known && known.originManual) continue;
      const inc = Object.assign({ title: a.name, launcher: 'Steam', externalId: a.appid, origin: 'family' }, ownerId ? { ownerId } : {}, steam.coverUrls(a.appid));
      const r = lib.upsert(L, inc, now);
      if (r && r.created) added++;
      count++;
      for (const id of a.owners) owners.add(id);
    }
    if (owners.size) { try { await this._learnPeople(Array.from(owners), this.settings.steamApiKey); } catch (e) { this.log('Steam Famille : noms illisibles (' + clipText(e && e.message || 'inconnue') + ').'); } }
    // 1.2.15 : Steam ne donne pas toujours la liste du groupe : les propriétaires des jeux partagés comptent aussi (avant : « 0 autre membre »).
    const others = Array.from(owners).filter(x => x && String(x) !== String(me)).length;
    this.log('Steam Famille : ' + count + ' jeu(x) partagé(s) par ' + others + ' autre(s) membre(s) (' + added + ' nouveau(x) dans la bibliothèque).');
    return { note: '', count, added };
  }

  // Applications possédées que la boutique ne décrit pas (retirées de la vente, masquées…) : on interroge leur fiche une à une (au plus 30, doucement).
  // Un vrai jeu est ajouté ; le reste (DLC, outils, fiches supprimées) est mis de côté. Le numéro est écrit dans le journal pour qu'on puisse le vérifier.
  async _steamUnknownApps(ids) {
    const list = Array.from(new Set((ids || []).map(String).filter(x => /^\d+$/.test(x)))).slice(0, 30);
    const games = [];
    let ignored = 0, tried = 0, limited = false;
    for (const id of list) {
      if (this.cancelFlag) break;
      let r;
      try { r = await steam.fetchStoreDetails(id, { fetchImpl: this.fetchImpl, regionFallback: true, lang: this.steamLang() }); } catch (e) { r = { status: 'error' }; }
      if (r.status === 'ratelimited') { limited = true; break; }
      tried++;
      if (r.status === 'ok' && r.type === 'game' && r.name) games.push({ appid: id, name: r.name, hours: 0, lastPlayed: null });
      else ignored++;
      if (this.enrichDelayMs) await this.sleep(Math.min(this.enrichDelayMs, 800));
    }
    const left = (ids || []).length - tried;
    this.log('Steam : ' + (ids || []).length + ' application(s) inconnue(s) de la boutique -> ' + games.length + ' jeu(x) retrouvé(s) par leur fiche, ' + ignored + ' ignorée(s) (DLC, outils, fiches retirées)' + (left > 0 ? ', ' + left + ' non vérifiée(s)' + (limited ? ' (Steam a demandé de ralentir)' : '') : '') + '.');
    const bits = [];
    if (games.length) bits.push(plural(games.length, 'jeu retrouvé par sa fiche', 'jeux retrouvés par leur fiche'));
    if (ignored) bits.push(plural(ignored, 'application ignorée', 'applications ignorées') + ' (DLC, outils ou fiches retirées)');
    return { games, note: bits.length ? 'applications inconnues de la boutique : ' + bits.join(', ') : '' };
  }

  // ---------- Rapport de synchronisation ----------
  // Chaque étape (Steam, Epic, GOG…) laisse une ligne dans le rapport (Options > Général) et dans le journal ; une étape qui plante n'arrête plus les autres.
  _noteStep(name, r) {
    try {
      const step = syncReport.stepFrom(name, r, this.now());
      this.settings.syncReport = syncReport.withStep(this.settings.syncReport, step);
      this.log('Rapport : ' + name + ' -> ' + (step.status === 'ok' ? 'OK' : step.status === 'skipped' ? 'rien à synchroniser' : 'PROBLÈME') + (step.message ? ' — ' + step.message : '') + (step.warnings.length ? ' [' + step.warnings.length + ' avertissement(s) : ' + step.warnings.join(' | ') + ']' : ''));
      return step;
    } catch (e) { return null; }
  }

  async _noteEnrich(stats) {
    try {
      const entry = syncReport.enrichFrom(stats, this.now());
      this.settings.syncReport = syncReport.withEnrich(this.settings.syncReport, entry);
      this.log('Métadonnées : ' + syncReport.enrichLine(entry) + (entry.problems.length ? ' Exemples : ' + entry.problems.join(' | ') : ''));
      await this.settingsFile.save();
    } catch (e) { /* le rapport est facultatif */ }
  }

  async _step(name, fn, opts) {
    let r;
    try {
      r = await fn();
    } catch (e) {
      this.log('Synchronisation ' + name + ' : erreur inattendue : ' + (e && e.message ? e.message : e));
      r = { ok: false, message: name + ' : erreur inattendue (' + clipText(e && e.message ? e.message : 'inconnue') + '). Détails dans journal.txt.', warnings: [] };
    }
    if (!(opts && opts.selfReport)) this._noteStep(name, r);
    return r;
  }

  async _saveReport() {
    try { await this.settingsFile.save(); } catch (e) { /* facultatif */ }
  }

  // Tous les launchers d'un coup : c'est ce que font « Synchroniser » et « Détecter les jeux installés ».
  async syncAll() {
    if (this.busy === 'sync') return { ok: false, message: 'Une synchronisation est déjà en cours.' };
    this.busy = 'sync';
    try {
      const results = [
        await this._step('Steam', () => this._syncSteam()),
        await this._step('Epic Games', () => this._syncEpic()),
        await this._step('Autres launchers (jeux installés)', () => this._syncLaunchers()),
        await this._step('GOG', () => this._syncGog()),
        await this._step('Amazon Games', () => this._syncAmazon()),
        await this._step('itch.io', () => this._syncItch()),
        await this._step('EA, Ubisoft, Rockstar…', () => this._syncWeb(), { selfReport: true }),
        await this._step('Heroic, Lutris et Faugus (Linux)', () => this._syncLinuxLaunchers()),
        ...(this.platform === 'win32' && this.heroicWin ? [await this._step('Heroic (Windows)', () => this._syncHeroicWindows())] : []),
        await this._step('Recherche sur les disques', () => this._syncDiskSearch())
      ];
      try { await this._tidyGog(); } catch (e) { this.log('GOG (DLC) : ' + (e && e.message ? e.message : e)); }   // 1.1.5
      await this._verifyManualInstalls();
      await this._saveReport();
      if (results[0] && results[0].ok) this._queueAchievementRefresh();
      const done = results.filter(r => r.ok);
      const warnings = [];
      for (const r of results) warnings.push(...(r.warnings || []));
      if (!done.length) {
        const msg = results.filter(r => !r.skipped).map(r => r.message).filter(Boolean).join(' ');
        return { ok: false, message: (msg || 'Aucun launcher trouvé.') + (warnings.length ? ' ' + warnings.join(' ') : ''), warnings };
      }
      return {
        ok: true, added: done.reduce((n, r) => n + (r.added || 0), 0), warnings,
        message: done.map(r => r.message).join(' ')
      };
    } finally {
      this.busy = null;
    }
  }

  // ---------- Epic Games ----------

  async syncEpic() {
    if (this.busy === 'sync') return { ok: false, message: 'Une synchronisation est déjà en cours.' };
    this.busy = 'sync';
    try {
      const r = await this._step('Epic Games', () => this._syncEpic());
      await this._verifyManualInstalls();
      await this._saveReport();
      if (r.skipped && this.isOff('Epic')) return r;
      if (r.skipped) return { ok: false, message: 'Aucun jeu Epic trouvé : ni launcher Epic sur ce PC, ni connexion à Epic.', warnings: r.warnings };
      return r;
    } finally {
      this.busy = null;
    }
  }

  async _syncEpic() {
    if (this.isOff('Epic')) return skippedOff();
    const warnings = [];
    if (!this.epic) return { ok: false, skipped: true, warnings };
    const L = this.library;
    const now = this.now();
    let installed = { found: false, games: [] };
    try {
      installed = await this.epic.readInstalled();
      warnings.push(...(installed.warnings || []));
    } catch (e) {
      warnings.push('Epic : lecture des jeux installés impossible (' + e.message + ').');
    }

    let owned = null;
    const st = await this.epicStatus();
    if (st.loggedIn) {
      try {
        owned = await this.epic.legendary.listOwned();
      } catch (e) {
        if (e.code === 'login') {
          this.epicCache = null;
          warnings.push('Ta connexion à Epic a expiré : reconnecte-toi dans la page « Connexion ».');
        } else {
          warnings.push('Epic : ' + e.message + ' (détails dans journal.txt).');
        }
      }
    }
    let viaLegendary = null; // jeux installés par Omni (Legendary) ; null = illisible
    if (this.epic.legendary && this.epic.legendary.installed) {
      try { viaLegendary = await this.epic.legendary.installed(); } catch (e) { warnings.push('Epic : lecture des jeux installés par Legendary impossible (' + e.message + ').'); }
    }
    // 0.40.3 : la ligne de détection s'écrit TOUJOURS (même quand aucun fichier d'Epic n'est trouvé), avec les chemins cherchés.
    this._noteEpicDetection(installed);
    if (!installed.found && !(installed.dat && installed.dat.found) && !(installed.jsonl && installed.jsonl.found) && !owned && !(viaLegendary && viaLegendary.length)) return { ok: false, skipped: true, warnings };

    const dat = installed.dat && installed.dat.found ? installed.dat : null;   // LauncherInstalled.dat : deuxième avis du launcher
    const jl = installed.jsonl && installed.jsonl.found ? installed.jsonl : null;   // 0.40.3 : installations.jsonl du nouveau launcher d'Epic
    const localKnown = !!installed.found || !!dat || !!jl;
    if (localKnown) {
      for (const g of L.games) for (const src of g.sources) if (src.launcher === 'Epic' && !src.installedManual) src.installed = false;
    }
    let added = 0;
    const installedIds = new Set();
    // Un jeu déjà connu sous un autre identifiant (même catalogue Epic) garde le sien : pas de doublon, et il est bien marqué installé.
    const catalogKey = uri => {
      const p = String(uri || '').replace(/^.*\/apps\//, '').replace(/\?.*$/, '').split('%3A');
      return p.length === 3 && p[0] && p[1] ? p[0] + '%3A' + p[1] : '';
    };
    const knownApps = new Set();
    const idByCatalog = new Map();
    for (const g of L.games) for (const src of g.sources) {
      if (src.launcher !== 'Epic' || !src.externalId) continue;
      knownApps.add(src.externalId);
      const k = catalogKey(src.installUri);
      if (k && !idByCatalog.has(k)) idByCatalog.set(k, src.externalId);
    }
    // 2.1.5 : tous les dossiers notés pour un jeu Epic, toutes listes confondues (la dernière ligne du nouveau launcher d'abord).
    const epicDirs = new Map();
    const noteDir = (e) => {
      const keys = [e.appName];
      if (e.namespace && e.catalogItemId) keys.push(encodeURIComponent(e.namespace) + '%3A' + encodeURIComponent(e.catalogItemId));
      for (const k of keys) if (k && e.installPath) { if (!epicDirs.has(k)) epicDirs.set(k, []); epicDirs.get(k).push(e.installPath); }
    };
    for (const e of installed.games || []) noteDir(e);
    for (const e of installed.ignored || []) if (e.reason !== 'incomplete') noteDir(e);
    if (jl) for (const e of jl.entries.slice().reverse()) noteDir(e);
    if (dat) for (const e of dat.entries) noteDir(e);
    const epicDir = (ids, preferred) => this._epicPath([preferred].concat(...ids.map(k => epicDirs.get(k) || [])));
    for (const g of installed.games || []) {
      let ext = g.appName;
      if (!knownApps.has(ext) && g.namespace && g.catalogItemId) {
        const k = encodeURIComponent(g.namespace) + '%3A' + encodeURIComponent(g.catalogItemId);
        if (idByCatalog.has(k)) ext = idByCatalog.get(k);
      }
      const dir = await epicDir([g.appName, g.namespace && g.catalogItemId ? encodeURIComponent(g.namespace) + '%3A' + encodeURIComponent(g.catalogItemId) : ''], g.installPath);
      const r = lib.upsert(L, {
        title: g.title, launcher: 'Epic', externalId: ext, installed: true, installPath: dir, detectedBy: 'epic-item', sizeOnDisk: g.installSize > 0 ? g.installSize : undefined,
        launchUri: g.launchUri, installUri: epicCore.launchUri(g.appName, g.namespace, g.catalogItemId, true)
      }, now);
      if (r && r.created) added++;
      installedIds.add(ext);
    }
    if (viaLegendary) {
      const ids = new Set(viaLegendary.map(x => x.appName));
      for (const g of L.games) {
        for (const src of g.sources) {
          if (src.launcher === 'Epic' && src.legendaryApp && !ids.has(src.legendaryApp)) {
            src.legendaryApp = ''; // désinstallé en dehors d’Omni
            if (!installedIds.has(src.externalId) && !src.installedManual) src.installed = false;
          }
        }
      }
      // Un jeu installé autrefois par Omni (versions 0.5 à 0.17) reste géré par Legendary (lancement, désinstallation).
      // Depuis la 0.18, Omni n'installe plus de jeu Epic : c'est le launcher Epic qui s'en charge.
      for (const g of viaLegendary) {
        const r = lib.upsert(L, {
          title: g.title, launcher: 'Epic', externalId: g.appName, installed: true, installPath: g.installPath, legendaryApp: g.appName, detectedBy: 'legendary'
        }, now);
        if (r && r.created) added++;
        installedIds.add(g.appName);
      }
    }
    for (const g of owned || []) {
      const r = lib.upsert(L, {
        title: g.title, launcher: 'Epic', externalId: g.appName, launchUri: g.launchUri,
        installUri: epicCore.launchUri(g.appName, g.namespace, g.catalogItemId, true),
        storeUrl: g.storeUrl || undefined, cover: g.cover, coverFallback: g.coverFallback,
        developers: g.developers, description: g.description
      }, now);
      if (r && r.created) added++;
      if (r && r.game && g.hero) { r.game.meta = r.game.meta || {}; r.game.meta.hero = g.hero; }   // grande image large : sert de fond d'écran au mode console
    }
    // Fiches écartées (extension, catégorie inhabituelle) et liste LauncherInstalled.dat : on ne s'en sert que pour un jeu déjà dans ta bibliothèque Epic.
    let recovered = 0;
    if (localKnown) {
      const bySource = new Map();
      for (const g of L.games) for (const src of g.sources) if (src.launcher === 'Epic' && src.externalId && !bySource.has(src.externalId)) bySource.set(src.externalId, src);
      const recover = async (appName, installPath, how) => {
        const src = bySource.get(appName);
        if (!src || installedIds.has(appName)) return;
        src.installed = true;
        src.detectedBy = how;
        const dir = await epicDir([appName, catalogKey(src.installUri)], installPath);
        if (dir) src.installPath = dir;
        installedIds.add(appName);
        recovered++;
      };
      for (const ig of installed.ignored || []) if (ig.reason !== 'incomplete') await recover(ig.appName, ig.installPath, 'epic-item-ignored');
      if (dat) for (const e of dat.entries) await recover(e.appName, e.installPath, 'epic-dat');
      // Nouveau launcher : pas de titre dans le fichier, on rapproche par identifiant puis par catalogue (espace de noms + objet).
      const unmatched = [];
      const byCatalogNow = new Map();   // recalculé ici : les jeux possédés viennent d'être ajoutés à la bibliothèque
      for (const [id, src] of bySource) { const k = catalogKey(src.installUri); if (k && !byCatalogNow.has(k)) byCatalogNow.set(k, id); }
      if (jl) for (const e of jl.entries) {
        let ext = e.appName;
        if (!bySource.has(ext) && e.namespace && e.catalogItemId) {
          const k = encodeURIComponent(e.namespace) + '%3A' + encodeURIComponent(e.catalogItemId);
          if (byCatalogNow.has(k)) ext = byCatalogNow.get(k);
        }
        if (!bySource.has(ext) && !installedIds.has(ext)) { unmatched.push({ appName: e.appName, installPath: e.installPath }); continue; }
        await recover(ext, e.installPath, 'epic-jsonl');
      }
      if (this.detect && this.detect.epic && this.detect.epic.jsonl) this.detect.epic.jsonl.unmatched = unmatched;
      if (this.detect && this.detect.epic) this.detect.epic.recovered = recovered;
    }
    if (localKnown) {
      const skipped = (installed.ignored || []).map(x => x.title + ' (' + ({ dlc: 'extension', category: 'catégorie', incomplete: 'installation incomplète' }[x.reason] || x.reason) + ')');
      this.log('Epic : ' + (installed.read || 0) + ' fiche(s) lue(s) dans le launcher, ' + (installed.games || []).length + ' jeu(x) installé(s) reconnu(s)'
        + (recovered ? ', ' + recovered + ' retrouvé(s) grâce à un autre avis du launcher' : '')
        + (dat ? ', LauncherInstalled.dat : ' + dat.entries.length + ' entrée(s)' : '')
        + (skipped.length ? '. Fiches non retenues : ' + skipped.slice(0, 12).join(', ') + (skipped.length > 12 ? '…' : '') : '') + '.');
    }
    await this.persist();
    const parts = [];
    if (owned) parts.push(plural(owned.length, 'jeu possédé', 'jeux possédés'));
    if (localKnown) parts.push(plural(installedIds.size, 'jeu installé', 'jeux installés'));
    return {
      ok: true, added, warnings,
      message: 'Epic : ' + parts.join(', ') + ' · ' + plural(added, 'nouveau jeu ajouté', 'nouveaux jeux ajoutés') + '.'
    };
  }

  // 0.40.3 : ce qu'Omni a trouvé (ou non) du côté local d'Epic, pour le journal et pour le rapport de détection.
  _noteEpicDetection(installed) {
    const mask = t => maskUser(t, os.homedir());
    const paths = installed.paths || {};
    const old = { path: paths.manifests || '', found: !!installed.found, read: installed.read || 0, games: (installed.games || []).length,
      ignored: (installed.ignored || []).map(x => ({ title: x.title, reason: x.reason, installPath: x.installPath })) };
    const dat = { path: paths.dat || '', found: !!(installed.dat && installed.dat.found), entries: installed.dat && installed.dat.entries ? installed.dat.entries.length : 0 };
    const jl = { path: paths.jsonl || '', found: !!(installed.jsonl && installed.jsonl.found), lines: installed.jsonl ? installed.jsonl.lines || 0 : 0,
      entries: installed.jsonl && installed.jsonl.entries ? installed.jsonl.entries.length : 0, skipped: installed.jsonl && installed.jsonl.skipped ? installed.jsonl.skipped.slice(0, 50) : [], unmatched: [] };
    this.detect = this.detect || {};
    this.detect.epic = { at: new Date().toISOString(), old, dat, jsonl: jl, recovered: 0, warnings: (installed.warnings || []).slice(0, 10) };
    if (!paths.manifests && !paths.jsonl) { this.log('Détection Epic : lecture locale prévue seulement sous Windows.'); return; }
    const part = (label, f, text, p) => label + ' : ' + (f ? text : 'introuvable' + (p ? ' (' + mask(p) + ')' : ''));
    this.log('Détection Epic : ' + [
      part('ancien launcher (fiches .item)', old.found, old.read + ' fiche(s) lue(s)', old.path),
      part('LauncherInstalled.dat', dat.found, dat.entries + ' entrée(s)', dat.path),
      part('nouveau launcher (installations.jsonl)', jl.found, jl.entries + ' installation(s) retenue(s) sur ' + jl.lines + ' ligne(s)', jl.path)
    ].join(' ; ') + '.');
  }

  // ---------- Autres launchers installés sur le PC (GOG, Ubisoft, EA, Battle.net, Xbox) : lecture seule ----------

  async _syncLaunchers() {
    const warnings = [];
    if (!this.scanner) return { ok: false, skipped: true, warnings };
    let r;
    try {
      r = await this.scanner.scan();
    } catch (e) {
      this.log('Détection des autres launchers : ' + e.message);
      return { ok: false, skipped: true, warnings: ['La détection des autres launchers a échoué (détails dans journal.txt).'] };
    }
    if (!r || r.skipped) return { ok: false, skipped: true, warnings };
    warnings.push(...(r.warnings || []));
    this.detect = this.detect || {};
    this.detect.launchers = { at: new Date().toISOString(), lines: (r.report || []).slice(0, 30),
      found: Object.entries(r.launchers || {}).map(([name, res]) => ({ name, ok: !!(res && res.ok), games: res && res.games ? res.games.length : 0, launcherFound: res ? res.launcherFound : undefined })) };
    const L = this.library;
    const now = this.now();
    let added = 0;
    let total = 0;
    const parts = [];
    for (const [name, res] of Object.entries(r.launchers || {})) {
      if (!res || !res.ok) continue;
      const launcher = canonicalLauncher(name);
      if (this.isOff(launcher)) continue;   // 1.1.3
      // Le dossier d'installation fait foi : ce qui n'y est plus n'est plus « installé ». Les sources ajoutées à la main
      // (sans identifiant) ne sont pas touchées.
      for (const g of L.games) for (const src of g.sources) if (src.launcher === launcher && src.externalId && !src.installedManual && !src.omniInstalled) src.installed = false;   // 1.0.1 : un jeu installé par Omni reste installé (son dossier est vérifié à part)
      if (res.dlcIds && res.dlcIds.length) this._dropGogDlc(res.dlcIds);   // 1.1.5 : les DLC de GOG ne sont pas des jeux
      for (const g of res.games || []) {
        const inc = { title: g.title, launcher, externalId: g.externalId, installed: true, installPath: g.installPath, detectedBy: 'launcher-scan' };
        for (const f of ['launchUri', 'exe', 'args', 'watchExe']) if (g[f]) inc[f] = g[f];
        const u = lib.upsert(L, inc, now);
        if (u && u.created) added++;
      }
      total += (res.games || []).length;
      if ((res.games || []).length) parts.push(launcher + ' : ' + plural(res.games.length, 'jeu installé', 'jeux installés'));
    }
    await this.persist();
    if (!total) return { ok: false, skipped: true, warnings };
    return { ok: true, added, warnings, message: parts.join(' · ') + ' · ' + plural(added, 'nouveau jeu ajouté', 'nouveaux jeux ajoutés') + '.' };
  }

  // ---------- GOG ----------

  async gogStatus(force) {
    if (!this.gog) return { ok: true, available: false, toolReady: false, loggedIn: false, account: '' };
    const toolReady = await this.gog.toolReady();
    if (!toolReady) return { ok: true, available: true, toolReady: false, loggedIn: false, account: '' };
    if (!force && this.gogCache && Date.now() - this.gogCache.at < 5 * 60 * 1000) {
      return { ok: true, available: true, toolReady: true, loggedIn: this.gogCache.loggedIn, account: this.gogCache.account };
    }
    try {
      const st = await this.gog.gogdl.status();
      const account = st.loggedIn ? ((this.gogCache && this.gogCache.account) || '') : '';
      this.gogCache = { loggedIn: st.loggedIn, account, at: Date.now() };
      return { ok: true, available: true, toolReady: true, loggedIn: st.loggedIn, account };
    } catch (e) {
      this.log('État de la connexion GOG illisible : ' + e.message);
      return { ok: true, available: true, toolReady: true, loggedIn: false, account: '', message: e.message };
    }
  }

  async gogLogin() {
    if (!this.gog) return { ok: false, message: 'La connexion à GOG n\'est pas disponible ici.' };
    if (this.gogBusy) return { ok: false, message: 'Une connexion à GOG est déjà en cours.' };
    this.gogBusy = true;
    try {
      if (!(await this.gog.toolReady())) {
        const t = await this.gog.installTool();
        if (!t.ok) return { ok: false, message: 'gogdl n\'a pas pu être installé : ' + t.message };
      }
      const w = await this.gog.openLogin();
      if (!w.ok) {
        this.log('Connexion GOG : ' + (w.canceled ? 'fenêtre fermée sans connexion' : 'échec : ' + (w.message || '?')));
        return { ok: false, canceled: !!w.canceled, message: w.canceled ? 'Connexion annulée.' : (w.message || 'Connexion impossible.') };
      }
      return await this._gogFinish(w.code);
    } finally {
      this.gogBusy = false;
    }
  }

  // Fin de connexion GOG : le code (de la fenêtre ou collé par l'utilisateur) est confié à gogdl.
  async _gogFinish(code) {
    let creds;
    try {
      creds = await this.gog.gogdl.auth(code);
    } catch (e) {
      this.log('Connexion GOG : gogdl a refusé le code (' + (e.code || 'erreur') + ').');
      return { ok: false, message: e.message };
    }
    let account = '';
    try {
      const name = await gogCore.fetchUserName(creds.accessToken, this.fetchImpl);
      if (name) account = name;
    } catch (e) { /* le nom est facultatif */ }
    this.gogCache = { loggedIn: true, account, at: Date.now() };
    this.log('Connexion GOG : réussie');
    return { ok: true, loggedIn: true, account, message: 'Connecté à GOG.' };
  }

  // Connexion de secours « par mon navigateur » : la page de connexion s'ouvre dans le navigateur habituel (où la
  // vérification « êtes-vous humain » de GOG passe), puis l'utilisateur colle ici l'adresse de la dernière page.
  async gogLoginManual(step, text) {
    if (!this.gog) return { ok: false, message: 'La connexion à GOG n\'est pas disponible ici.' };
    if (this.gogBusy) return { ok: false, message: 'Une connexion à GOG est déjà en cours.' };
    this.gogBusy = true;
    try {
      if (step === 'start') {
        if (!(await this.gog.toolReady())) {
          const t = await this.gog.installTool();
          if (!t.ok) return { ok: false, message: 'gogdl n\'a pas pu être installé : ' + t.message };
        }
        try { await this.openLoginBrowser(gogCore.LOGIN_URL); } catch (e) { return { ok: false, message: 'Je n\'ai pas pu ouvrir ton navigateur : ' + e.message }; }
        this.log('Connexion GOG par le navigateur : page ouverte');
        return { ok: true, message: 'La page de connexion GOG s\'est ouverte dans ton navigateur.' };
      }
      if (step === 'finish') {
        const code = gogCore.codeFromText(text);
        if (!code) return { ok: false, message: 'Je ne trouve pas de code de connexion dans ce que tu as collé. Copie l\'adresse complète de la dernière page (elle commence par https://embed.gog.com/on_login_success…).' };
        return await this._gogFinish(code);
      }
      return { ok: false, message: 'Étape inconnue.' };
    } finally {
      this.gogBusy = false;
    }
  }

  async gogLogout() {
    if (!this.gog) return { ok: true };
    try { await this.gog.gogdl.logout(); } catch (e) { this.log('Déconnexion GOG (gogdl) : ' + e.message); }
    try { await this.gog.clearLogin(); } catch (e) { this.log('Déconnexion GOG (fenêtre) : ' + e.message); }
    this.gogCache = { loggedIn: false, account: '', at: Date.now() };
    this.log('Déconnexion de GOG');
    return { ok: true, message: 'Déconnecté de GOG.' };
  }

  async _syncGog() {
    if (this.isOff('GOG')) return skippedOff();
    const warnings = [];
    if (!this.gog) return { ok: false, skipped: true, warnings };
    let st;
    try { st = await this.gogStatus(); } catch (e) { return { ok: false, skipped: true, warnings }; }
    if (!st.loggedIn) return { ok: false, skipped: true, warnings };
    let owned;
    try {
      const creds = await this.gog.gogdl.credentials();
      if (!creds) {
        this.gogCache = null;
        return { ok: false, skipped: true, warnings: ['Ta connexion à GOG a expiré : reconnecte-toi dans la page « Connexion ».'] };
      }
      owned = (await gogCore.fetchOwned({ accessToken: creds.accessToken, fetchImpl: this.fetchImpl, sleep: this.sleep, log: this.log })).games;
    } catch (e) {
      if (e.code === 'login') this.gogCache = null;
      else this.log('GOG : liste des jeux illisible : ' + e.message);
      return { ok: false, skipped: true, warnings: [e.code === 'login' ? e.message : 'GOG : ' + e.message + ' (détails dans journal.txt).'] };
    }
    const L = this.library;
    const now = this.now();
    let added = 0;
    const types = await this._gogTypes(owned.map(g => g.id));   // 1.1.5 : les DLC ne sont pas ajoutés comme des jeux
    const dlc = owned.filter(g => types[g.id] === 'dlc').map(g => g.id);
    if (dlc.length) { this._dropGogDlc(dlc); owned = owned.filter(g => types[g.id] !== 'dlc'); }
    for (const g of owned) {
      const r = lib.upsert(L, {
        title: g.title, launcher: 'GOG', externalId: g.id, installUri: 'goggalaxy://openGameView/' + g.id,
        storeUrl: g.storeUrl || undefined, cover: g.cover, coverFallback: g.coverFallback, acquiredAt: g.acquiredAt || undefined
      }, now);
      if (r && r.created) added++;
    }
    this.log('GOG : ' + owned.filter(g => g.acquiredAt).length + ' jeu(x) sur ' + owned.length + ' avec une date d\'ajout fournie par GOG.');
    await this.persist();
    return { ok: true, added, warnings, message: 'GOG : ' + plural(owned.length, 'jeu possédé', 'jeux possédés') + ' · ' + plural(added, 'nouveau jeu ajouté', 'nouveaux jeux ajoutés') + '.' };
  }

  // ---------- 1.1.5 : DLC de GOG et jeux sans fichier à lancer ----------

  // Type de chaque produit GOG (« game », « dlc »…), gardé dans la bibliothèque : GOG n'est interrogé qu'une fois par numéro.
  async _gogTypes(ids) {
    const L = this.library;
    if (!L.gogTypes || typeof L.gogTypes !== 'object') L.gogTypes = {};
    const unknown = Array.from(new Set((ids || []).map(String))).filter(id => /^\d+$/.test(id) && !L.gogTypes[id]);
    if (unknown.length && this.fetchImpl) Object.assign(L.gogTypes, await gogCore.fetchTypes(unknown, this.fetchImpl, this.log));
    return L.gogTypes;
  }

  // Retire les DLC pris pour des jeux. Une fiche à laquelle tu as touché (favori, note, suivi, temps de jeu…) est gardée, seulement notée « non installée ».
  _dropGogDlc(ids) {
    const L = this.library;
    const set = new Set((ids || []).map(String));
    if (!set.size) return 0;
    if (!L.gogTypes || typeof L.gogTypes !== 'object') L.gogTypes = {};
    for (const id of set) L.gogTypes[id] = 'dlc';
    let removed = 0;
    for (const g of L.games.slice()) {
      for (let i = g.sources.length - 1; i >= 0; i--) {
        const s = g.sources[i];
        if (s.launcher !== 'GOG' || !set.has(String(s.externalId)) || s.installedManual) continue;
        const kept = g.favorite || g.notes || g.status || g.customCover || g.purchasedAt || g.lastLaunchedAt || Object.keys(g.user || {}).length || (Number(s.hours) || 0) > 0;
        if (kept) { s.installed = false; continue; }
        this.log('GOG : « ' + g.title + ' » est un DLC, pas un jeu : retiré de la bibliothèque.');
        lib.removeSource(L, g.id, i);
        removed++;
      }
    }
    return removed;
  }

  // Après une synchronisation : les DLC qui restent sont retirés, et un jeu GOG installé sans fichier à lancer le retrouve dans son dossier.
  async _tidyGog() {
    if (this.isOff('GOG')) return false;
    const ids = [];
    for (const g of this.library.games) for (const s of g.sources) if (s.launcher === 'GOG' && s.externalId) ids.push(String(s.externalId));
    let changed = 0;
    if (ids.length) {
      const types = await this._gogTypes(ids);
      changed += this._dropGogDlc(ids.filter(id => types[id] === 'dlc'));
    }
    changed += await this._repairGogLaunch();
    if (changed) await this.persist();
    return changed > 0;
  }

  // 1.2.10 : GOG indique parfois un dossier de travail différent de celui du programme (« goggame-<id>.info ») ; sans lui, le jeu se ferme aussitôt.
  async _gogWorkDir(src, exe) {
    if (!src || src.launcher !== 'GOG' || !src.installPath || !/^\d+$/.test(String(src.externalId || ''))) return '';
    const P = String(src.installPath).startsWith('/') ? path.posix : path.win32;
    let play = null;
    try { play = gogCore.parseGameInfo(await (this.installFs || fsp).readFile(P.join(src.installPath, 'goggame-' + src.externalId + '.info'), 'utf8'), src.installPath); } catch (e) { return ''; }
    if (!play || !play.workDir || play.exe.toLowerCase() !== String(exe || '').toLowerCase()) return '';
    if (this.platform === 'linux' && this.linuxRun && this.linuxRun.readdir) return linuxrun.fixCase(src.installPath, play.workDir, this.linuxRun.readdir);
    return play.workDir;
  }

  async _repairGogLaunch() {
    const fsx = this.installFs || fsp;
    let fixed = 0;
    for (const g of this.library.games) for (const s of g.sources) {
      if (s.launcher !== 'GOG' || !s.installed || s.exe || s.launchUri || s.installedManual || !s.installPath || !/^\d+$/.test(String(s.externalId || ''))) continue;
      const P = String(s.installPath).startsWith('/') ? path.posix : path.win32;
      let play = null;
      try { play = gogCore.parseGameInfo(await fsx.readFile(P.join(s.installPath, 'goggame-' + s.externalId + '.info'), 'utf8'), s.installPath); } catch (e) { play = null; }
      if (!play) continue;
      if (this.platform === 'linux' && this.linuxRun && this.linuxRun.readdir) play.exe = await linuxrun.fixCase(s.installPath, play.exe, this.linuxRun.readdir);
      s.exe = play.exe;
      s.args = play.args || '';
      fixed++;
      this.log('GOG : fichier à lancer retrouvé pour « ' + g.title + ' ».');
    }
    return fixed;
  }

  // ---------- Amazon Games ----------

  async amazonStatus(force) {
    if (!this.amazon) return { ok: true, available: false, toolReady: false, loggedIn: false, account: '' };
    const toolReady = await this.amazon.toolReady();
    if (!toolReady) return { ok: true, available: true, toolReady: false, loggedIn: false, account: '' };
    if (!force && this.amazonCache && Date.now() - this.amazonCache.at < 5 * 60 * 1000) {
      return { ok: true, available: true, toolReady: true, loggedIn: this.amazonCache.loggedIn, account: this.amazonCache.account };
    }
    try {
      const st = await this.amazon.nile.status();
      this.amazonCache = { loggedIn: st.loggedIn, account: st.account, at: Date.now() };
      return { ok: true, available: true, toolReady: true, loggedIn: st.loggedIn, account: st.account };
    } catch (e) {
      this.log('État de la connexion Amazon illisible : ' + e.message);
      return { ok: true, available: true, toolReady: true, loggedIn: false, account: '', message: e.message };
    }
  }

  async amazonLogin() {
    if (!this.amazon) return { ok: false, message: 'La connexion à Amazon n\'est pas disponible ici.' };
    if (this.amazonBusy) return { ok: false, message: 'Une connexion à Amazon est déjà en cours.' };
    this.amazonBusy = true;
    try {
      if (!(await this.amazon.toolReady())) {
        const t = await this.amazon.installTool();
        if (!t.ok) return { ok: false, message: 'Nile n\'a pas pu être installé : ' + t.message };
      }
      let data;
      try {
        data = await this.amazon.nile.prepareLogin();
      } catch (e) {
        this.log('Connexion Amazon : préparation impossible (' + (e.code || 'erreur') + ').');
        return { ok: false, message: e.message };
      }
      const w = await this.amazon.openLogin(data.url);
      if (!w.ok) {
        this.log('Connexion Amazon : ' + (w.canceled ? 'fenêtre fermée sans connexion' : 'échec : ' + (w.message || '?')));
        return { ok: false, canceled: !!w.canceled, message: w.canceled ? 'Connexion annulée.' : (w.message || 'Connexion impossible.') };
      }
      return await this._amazonFinish(data, w.code);
    } finally {
      this.amazonBusy = false;
    }
  }

  // Fin de connexion Amazon : le code (de la fenêtre ou collé par l'utilisateur) est confié à Nile.
  async _amazonFinish(data, code) {
    let st;
    try {
      st = await this.amazon.nile.register(data, code);
    } catch (e) {
      this.log('Connexion Amazon : Nile a refusé le code (' + (e.code || 'erreur') + ').');
      return { ok: false, message: e.message };
    }
    this.amazonCache = { loggedIn: true, account: st.account, at: Date.now() };
    this.log('Connexion Amazon : réussie');
    return { ok: true, loggedIn: true, account: st.account, message: 'Connecté à Amazon Games.' };
  }

  // Connexion de secours « par mon navigateur » (voir gogLoginManual) : la page d'Amazon s'ouvre dans le navigateur habituel
  // (où la clé d'accès ou le téléphone sont possibles), puis l'utilisateur colle ici l'adresse de la dernière page.
  async amazonLoginManual(step, text) {
    if (!this.amazon) return { ok: false, message: 'La connexion à Amazon n\'est pas disponible ici.' };
    if (this.amazonBusy) return { ok: false, message: 'Une connexion à Amazon est déjà en cours.' };
    this.amazonBusy = true;
    try {
      if (step === 'start') {
        if (!(await this.amazon.toolReady())) {
          const t = await this.amazon.installTool();
          if (!t.ok) return { ok: false, message: 'Nile n\'a pas pu être installé : ' + t.message };
        }
        let data;
        try { data = await this.amazon.nile.prepareLogin(); } catch (e) {
          this.log('Connexion Amazon par le navigateur : préparation impossible (' + (e.code || 'erreur') + ').');
          return { ok: false, message: e.message };
        }
        try { await this.openLoginBrowser(data.url); } catch (e) { return { ok: false, message: 'Je n\'ai pas pu ouvrir ton navigateur : ' + e.message }; }
        this.amazonPending = data;
        this.log('Connexion Amazon par le navigateur : page ouverte');
        return { ok: true, message: 'La page de connexion Amazon s\'est ouverte dans ton navigateur.' };
      }
      if (step === 'finish') {
        if (!this.amazonPending) return { ok: false, message: 'Clique d\'abord sur « Ouvrir dans mon navigateur », puis colle l\'adresse de la dernière page.' };
        const code = amazonCore.codeFromText(text);
        if (!code) return { ok: false, message: 'Je ne trouve pas de code de connexion dans ce que tu as collé. Copie l\'adresse complète de la dernière page (elle contient « openid.oa2.authorization_code »).' };
        const r = await this._amazonFinish(this.amazonPending, code);
        if (r.ok) this.amazonPending = null;
        return r;
      }
      return { ok: false, message: 'Étape inconnue.' };
    } finally {
      this.amazonBusy = false;
    }
  }

  async amazonLogout() {
    if (!this.amazon) return { ok: true };
    try { await this.amazon.nile.logout(); } catch (e) { this.log('Déconnexion Amazon (Nile) : ' + e.message); }
    try { await this.amazon.clearLogin(); } catch (e) { this.log('Déconnexion Amazon (fenêtre) : ' + e.message); }
    this.amazonCache = { loggedIn: false, account: '', at: Date.now() };
    this.log('Déconnexion d\'Amazon');
    return { ok: true, message: 'Déconnecté d\'Amazon Games.' };
  }

  // ---------- Comptes lus par session web (Battle.net, EA) ----------

  async webStatus(name, force) {
    const acct = this.webAccounts[name];
    if (!acct) return { ok: true, available: false, toolReady: true, loggedIn: false, account: '' };
    const c = this.webCache[name];
    if (!force && c && Date.now() - c.at < 5 * 60 * 1000) return { ok: true, available: true, toolReady: true, loggedIn: c.loggedIn, account: c.account, message: c.message };
    const st = await acct.status();
    this.webCache[name] = { loggedIn: st.loggedIn, account: st.account || '', message: st.loggedIn ? '' : (st.code === 'login' ? '' : st.message), at: Date.now() };
    return { ok: true, available: true, toolReady: true, loggedIn: st.loggedIn, account: st.account || '', message: this.webCache[name].message };
  }

  // L'état mis en mémoire d'un compte web (Battle.net, EA) est oublié : le prochain affichage le relit (cookies du site modifiés dans la boutique).
  invalidateWeb(name) {
    if (this.webCache[name]) delete this.webCache[name];
  }

  async webLogin(name) {
    const acct = this.webAccounts[name];
    if (!acct) return { ok: false, message: 'La connexion à ' + name + ' n\'est pas disponible ici.' };
    if (this.webBusy[name]) return { ok: false, message: 'Une connexion à ' + name + ' est déjà en cours.' };
    this.webBusy[name] = true;
    try {
      const r = await acct.login();
      this.webCache[name] = { loggedIn: !!r.ok, account: r.account || '', message: r.ok ? '' : r.message, at: Date.now() };
      return r.ok ? { ok: true, loggedIn: true, account: r.account || '', message: 'Connecté à ' + name + '.' } : { ok: false, canceled: !!r.canceled, message: r.message };
    } finally {
      this.webBusy[name] = false;
    }
  }

  async webLogout(name) {
    const acct = this.webAccounts[name];
    if (!acct) return { ok: true };
    try { await acct.logout(); } catch (e) { this.log('Déconnexion ' + name + ' : ' + e.message); }
    this.webCache[name] = { loggedIn: false, account: '', message: '', at: Date.now() };
    this.log('Déconnexion de ' + name);
    return { ok: true, message: 'Déconnecté de ' + name + '.' };
  }

  async _syncWeb() {
    const warnings = [];
    const parts = [];
    let added = 0;
    let any = false;
    for (const [name, acct] of Object.entries(this.webAccounts)) {
      if (this.isOff(name)) continue;   // 1.1.3
      const st = await this.webStatus(name);
      if (!st.loggedIn) continue;
      let owned;
      try {
        owned = (await acct.fetchOwned()).games;
      } catch (e) {
        if (e.code === 'login') {
          this.webCache[name] = { loggedIn: false, account: '', message: '', at: Date.now() };
          warnings.push('Ta connexion à ' + name + ' a expiré : reconnecte-toi dans la page « Connexion ».');
        } else {
          this.log(name + ' : liste des jeux illisible : ' + e.message);
          warnings.push(name + ' : ' + e.message);
        }
        this._noteStep(name, { ok: false, message: name + ' : liste des jeux non récupérée.', warnings: [e.code === 'login' ? 'La connexion a expiré : reconnecte-toi dans la page « Connexion ».' : String(e.message || '')] });
        continue;
      }
      const L = this.library;
      const now = this.now();
      for (const g of owned) {
        // Si la détection locale a déjà inscrit ce jeu pour ce launcher, on garde son identifiant (pas de doublon).
        const known = L.games.find(x => x.key === normalizeTitle(g.title));
        const src = known && known.sources.find(x => x.launcher === name && x.externalId);
        const inc = { title: g.title, launcher: name, externalId: src ? src.externalId : g.id };
        if (g.installUri) inc.installUri = g.installUri;
        // Informations en plus quand la plateforme les donne (temps de jeu, dernière partie, succès, pochette…).
        for (const f of ['hours', 'lastPlayed', 'achievements', 'cover', 'coverFallback', 'description', 'releaseDate', 'genres', 'developers', 'publishers', 'acquiredAt']) {
          if (g[f] !== undefined && g[f] !== null && g[f] !== '') inc[f] = g[f];
        }
        const r = lib.upsert(L, inc, now);
        if (r && r.created) added++;
      }
      this.log(name + ' : ' + owned.filter(g => g.acquiredAt).length + ' jeu(x) sur ' + owned.length + ' avec une date d\'ajout fournie par la plateforme.');
      any = true;
      parts.push(name + ' : ' + plural(owned.length, 'jeu possédé', 'jeux possédés'));
      this._noteStep(name, { ok: true, message: name + ' : ' + plural(owned.length, 'jeu possédé', 'jeux possédés') + '.' });
    }
    if (!any) return { ok: false, skipped: true, warnings };
    await this.persist();
    return { ok: true, added, warnings, message: parts.join(' · ') + ' · ' + plural(added, 'nouveau jeu ajouté', 'nouveaux jeux ajoutés') + '.' };
  }

  async _syncAmazon() {
    if (this.isOff('Amazon')) return skippedOff();
    const warnings = [];
    if (!this.amazon) return { ok: false, skipped: true, warnings };
    let st;
    try { st = await this.amazonStatus(); } catch (e) { return { ok: false, skipped: true, warnings }; }
    if (!st.loggedIn) return { ok: false, skipped: true, warnings };
    let owned;
    try {
      owned = await this.amazon.nile.listOwned();
    } catch (e) {
      if (e.code === 'login') this.amazonCache = null;
      else this.log('Amazon : bibliothèque illisible : ' + e.message);
      return { ok: false, skipped: true, warnings: [e.code === 'login' ? e.message : 'Amazon : ' + e.message + ' (détails dans journal.txt).'] };
    }
    const L = this.library;
    const now = this.now();
    let added = 0;
    for (const g of owned) {
      const uri = 'amazon-games://play/' + g.id;
      const r = lib.upsert(L, {
        title: g.title, launcher: 'Amazon', externalId: g.id, launchUri: uri, installUri: uri,
        cover: g.cover || undefined, developers: g.developers, publishers: g.publishers,
        releaseDate: g.releaseDate || undefined, genres: g.genres && g.genres.length ? g.genres : undefined, acquiredAt: g.acquiredAt || undefined
      }, now);
      if (r && r.created) added++;
    }
    this.log('Amazon : ' + owned.filter(g => g.acquiredAt).length + ' jeu(x) sur ' + owned.length + ' avec une date d\'ajout fournie par Amazon.');
    await this.persist();
    return { ok: true, added, warnings, message: 'Amazon : ' + plural(owned.length, 'jeu possédé', 'jeux possédés') + ' · ' + plural(added, 'nouveau jeu ajouté', 'nouveaux jeux ajoutés') + '.' };
  }

  // ---------- itch.io (1.0) ----------
  // Connexion = la clé API personnelle (créée par la personne dans les réglages de son compte itch.io). Le mot de passe n'est jamais vu ; la clé reste dans les
  // réglages d'Omni, ne va jamais dans une adresse ni dans le journal, et n'est pas envoyée à l'interface.
  itchStatus() {
    const key = itchCore.cleanKey(this.settings.itchApiKey);
    return { ok: true, available: true, loggedIn: !!key, account: '' };
  }

  async itchLogin(text) {
    if (this.itchBusy) return { ok: false, message: 'Une connexion à itch.io est déjà en cours.' };
    this.itchBusy = true;
    try {
      let r;
      try { r = await itchCore.checkKey({ apiKey: text, fetchImpl: this.fetchImpl }); }
      catch (e) {
        this.log('Connexion itch.io : refusée (' + (e && e.code ? e.code : 'erreur') + ').');
        return { ok: false, message: e && e.message ? e.message : 'itch.io n\'a pas répondu.' };
      }
      this.settings.itchApiKey = r.key;
      this.settings.itchAccount = '';   // 1.1.10 (audit S5) : le pseudo n'est pas écrit sur le disque
      await this.settingsFile.save();
      this.log('Connexion à itch.io : clé enregistrée' + (r.account ? ' (compte lu)' : '') + '.');
      return { ok: true, account: r.account || '', message: 'Connecté à itch.io.' };
    } finally {
      this.itchBusy = false;
    }
  }

  async itchLogout() {
    this.settings.itchApiKey = '';
    this.settings.itchAccount = '';
    await this.settingsFile.save();
    this.log('Déconnexion d\'itch.io');
    return { ok: true, message: 'Déconnecté d\'itch.io (ta clé a été effacée d\'ici ; tu peux aussi la supprimer dans les réglages de ton compte itch.io).' };
  }

  // Bibliothèque (jeux possédés, avec la clé) + jeux installés par l'application itch (reçus dans ses dossiers). L'un peut exister sans l'autre.
  async _syncItch() {
    if (this.isOff('itch.io')) return skippedOff();
    const warnings = [];
    const key = itchCore.cleanKey(this.settings.itchApiKey);
    let owned = null;
    if (key) {
      try {
        owned = (await itchCore.fetchOwned({ apiKey: key, fetchImpl: this.fetchImpl, sleep: this.sleep, log: this.log })).games;
      } catch (e) {
        this.log('itch.io : bibliothèque illisible (' + (e && e.code ? e.code : 'erreur') + ') : ' + (e && e.message ? e.message : e));
        warnings.push(e && e.code === 'login' ? e.message : 'itch.io : ' + (e && e.message ? e.message : 'bibliothèque illisible') + ' (détails dans journal.txt).');
      }
    }
    let inst = { dirs: 0, games: [] };
    try {
      inst = await itchCore.scanInstalled({ platform: this.platform, env: this.env, home: this.home || os.homedir(), readdir: this.itchFs.readdir, readFile: this.itchFs.readFile });
    } catch (e) { this.log('itch.io : jeux installés illisibles : ' + (e && e.message ? e.message : e)); }
    if (!owned && !inst.games.length) return { ok: false, skipped: true, warnings };
    const L = this.library;
    const now = this.now();
    // Le dossier de l'application itch fait foi : ce qui n'y est plus n'est plus « installé » (seulement si le dossier a pu être lu).
    if (inst.dirs > 0) for (const g of L.games) for (const src of g.sources) if (src.launcher === 'itch.io' && src.externalId && !src.installedManual) src.installed = false;
    const byId = new Map();
    for (const g of owned || []) byId.set(g.id, { title: g.title, url: g.url, cover: g.cover, acquiredAt: g.acquiredAt });
    for (const g of inst.games) byId.set(g.id, Object.assign({}, byId.get(g.id) || {}, { title: (byId.get(g.id) && byId.get(g.id).title) || g.title, installPath: g.installPath }));
    let added = 0;
    for (const [id, g] of byId) {
      const uri = itchCore.gameUri(id);
      const inc = { title: g.title, launcher: 'itch.io', externalId: id, launchUri: uri, installUri: uri };
      if (g.url) inc.storeUrl = g.url;
      if (g.cover) inc.cover = g.cover;
      if (g.acquiredAt) inc.acquiredAt = g.acquiredAt;
      if (g.installPath) { inc.installed = true; inc.installPath = g.installPath; inc.detectedBy = 'itch-receipt'; }
      const r = lib.upsert(L, inc, now);
      if (r && r.created) added++;
    }
    this.log('itch.io : ' + (owned ? owned.length + ' jeu(x) possédé(s)' : 'bibliothèque non lue') + ', ' + inst.games.length + ' installé(s) (dossiers de l\'application itch lus : ' + inst.dirs + ').');
    await this.persist();
    const bits = [];
    if (owned) bits.push(plural(owned.length, 'jeu possédé', 'jeux possédés'));
    if (inst.games.length) bits.push(plural(inst.games.length, 'jeu installé', 'jeux installés'));
    return { ok: true, added, warnings, message: 'itch.io : ' + bits.join(' · ') + ' · ' + plural(added, 'nouveau jeu ajouté', 'nouveaux jeux ajoutés') + '.' };
  }

  // ---------- Discord : ouvre l'application déjà installée (sinon la version web dans le navigateur) ----------

  async openDiscord() {
    try {
      const cmd = await discord.discordCommand({ platform: this.platform, env: this.env, exists: this.fileExists });
      if (cmd.type === 'exe') await this.spawnDetached(cmd.exe, cmd.args, path.dirname(cmd.exe));
      else await this.openExternal(cmd.url);
      return { ok: true, message: cmd.type === 'exe' ? 'Discord s\'ouvre.' : 'Discord n\'est pas installé : la version web s\'ouvre dans ton navigateur.' };
    } catch (e) {
      return { ok: false, message: 'Je n\'ai pas pu ouvrir Discord : ' + (e && e.message ? e.message : e) };
    }
  }

  // ---------- Social ----------

  // Ouvre l'application d'un launcher (pour ses amis et son chat) quand il n'a pas de page web. Seuls les liens de la liste d'Omni sont ouverts.
  async socialApp(launcher) {
    const app = shops.SOCIAL_APPS.find(x => x.launcher === String(launcher || ''));
    if (!app) return { ok: false, message: 'Launcher inconnu.' };
    if (!app.uri) return { ok: false, message: app.label + ' : pas disponible dans Omni.' };
    try { await this.openExternal(app.uri); return { ok: true, message: app.label + ' : l\'application s\'ouvre (si rien ne se passe, lance-la depuis le menu Démarrer).' }; }
    catch (e) { return { ok: false, message: 'Je n\'ai pas pu ouvrir ' + app.label + ' : ' + (e && e.message ? e.message : e) }; }
  }

  // ---------- Stockage : disques, et ce que prennent Steam et Epic ----------

  // Configuration du PC (lecture seule), pour la page « Système ».
  async systemInfo() {
    if (!this.systemInfoImpl) return { ok: false, message: 'La lecture de la configuration n\'est pas disponible ici.' };
    try {
      const info = await this.systemInfoImpl();
      return { ok: true, info, text: require('./sysinfo').toText(info) };
    } catch (e) {
      this.log('Configuration du PC : ' + (e && e.message ? e.message : e));
      return { ok: false, message: 'Je n\'ai pas pu lire la configuration de ce PC.' };
    }
  }

  async storageOverview() {
    if (!this.disks) return { ok: false, message: 'La détection des disques n\'est pas disponible ici.' };
    let disks;
    try {
      disks = await this.disks.list();
    } catch (e) {
      this.log('Lecture des disques impossible : ' + e.message);
      return { ok: false, message: 'Je n\'ai pas pu lire la liste de tes disques.' };
    }
    const steamLibraries = [];
    const warnings = [];
    try {
      const steamDir = this.settings.steamDir || await steam.findSteamDir(this.steamOpts);
      if (steamDir) {
        const r = await steam.readInstalledGames(steamDir);
        for (const libPath of r.libraries) {
          steamLibraries.push({ path: libPath, games: r.games.filter(g => g.library === libPath) });
        }
      }
    } catch (e) {
      warnings.push('Steam : ' + e.message);
    }
    let epicGames = [];
    if (this.epic) {
      try { epicGames = (await this.epic.readInstalled()).games || []; } catch (e) { warnings.push('Epic : ' + e.message); }
    }
    const overview = disksCore.buildOverview({ disks, steamLibraries, epicGames, platform: this.platform });
    return { ok: true, warnings, at: this.now(), disks: overview.disks, steamLibraries: overview.steamLibraries };
  }

  async epicStatus(force) {
    if (!this.epic) return { ok: true, available: false, toolReady: false, loggedIn: false, account: '' };
    const toolReady = await this.epic.toolReady();
    if (!toolReady) return { ok: true, available: true, toolReady: false, loggedIn: false, account: '' };
    if (!force && this.epicCache && Date.now() - this.epicCache.at < 5 * 60 * 1000) {
      return { ok: true, available: true, toolReady: true, loggedIn: this.epicCache.loggedIn, account: this.epicCache.account };
    }
    try {
      const st = await this.epic.legendary.status();
      this.epicCache = { loggedIn: st.loggedIn, account: st.account, at: Date.now() };
      return { ok: true, available: true, toolReady: true, loggedIn: st.loggedIn, account: st.account };
    } catch (e) {
      this.log('État de la connexion Epic illisible : ' + e.message);
      return { ok: true, available: true, toolReady: true, loggedIn: false, account: '', message: e.message };
    }
  }

  // Connexion : Legendary est installé si besoin (après ce clic), puis la page officielle d'Epic s'ouvre dans une
  // fenêtre à part ; le code qu'elle renvoie est confié à Legendary. Le mot de passe n'est jamais vu ici.
  async epicLogin() {
    if (!this.epic) return { ok: false, message: 'La connexion à Epic n\'est pas disponible ici.' };
    if (this.epicBusy) return { ok: false, message: 'Une connexion à Epic est déjà en cours.' };
    this.epicBusy = true;
    try {
      if (!(await this.epic.toolReady())) {
        const t = await this.epic.installTool();
        if (!t.ok) return { ok: false, message: 'Legendary n\'a pas pu être installé : ' + t.message };
      }
      const w = await this.epic.openLogin();
      if (!w.ok) {
        this.log('Connexion Epic : ' + (w.canceled ? 'fenêtre fermée sans connexion' : 'échec : ' + (w.message || '?')));
        return { ok: false, canceled: !!w.canceled, message: w.canceled ? 'Connexion annulée.' : (w.message || 'Connexion impossible.') };
      }
      let st;
      try {
        st = await this.epic.legendary.auth(w.code);
      } catch (e) {
        this.log('Connexion Epic : Legendary a refusé le code (' + (e.code || 'erreur') + ').');
        return { ok: false, message: e.message };
      }
      this.epicCache = { loggedIn: true, account: st.account, at: Date.now() };
      this.log('Connexion Epic : réussie');
      return { ok: true, loggedIn: true, account: st.account, message: 'Connecté à Epic Games.' };
    } finally {
      this.epicBusy = false;
    }
  }

  async epicLogout() {
    if (!this.epic) return { ok: true };
    try { await this.epic.legendary.logout(); } catch (e) { this.log('Déconnexion Epic (Legendary) : ' + e.message); }
    try { await this.epic.clearLogin(); } catch (e) { this.log('Déconnexion Epic (fenêtre) : ' + e.message); }
    this.epicCache = { loggedIn: false, account: '', at: Date.now() };
    this.log('Déconnexion d\'Epic');
    return { ok: true, message: 'Déconnecté d\'Epic Games.' };
  }

  // Ordre de traitement : favoris d'abord, puis les jeux joués récemment, puis ceux qui ont le plus d'heures ; le reste ensuite.
  // Dossier d'installation de Steam (réglage, sinon détection) : sert aussi aux sauvegardes de jeux.
  async steamDirectory() {
    try { return this.settings.steamDir || await steam.findSteamDir(this.steamOpts) || ''; } catch (e) { return ''; }
  }

  _enrichPriority(g) {
    const last = (g.sources || []).reduce((m, x) => { const t = x.lastPlayed ? Date.parse(x.lastPlayed) || 0 : 0; return t > m ? t : m; }, 0);
    const hours = (g.sources || []).reduce((n, x) => n + (Number(x.hours) || 0), 0);
    return [g.favorite ? 1 : 0, last, hours];
  }

  // Attente quand Steam demande de ralentir : décomptée seconde par seconde (on peut arrêter à tout moment).
  async _enrichWait(done, total) {
    const until = this.now() + this.enrichRateWaitMs;
    this.emit('enrich', { done, total, state: 'waiting', resumeAt: until });
    const step = Math.min(1000, Math.max(1, this.enrichRateWaitMs));
    for (let waited = 0; waited < this.enrichRateWaitMs && !this.cancelFlag; waited += step) await this.sleep(step);
  }

  // Récupère genres, catégories et description depuis la boutique Steam, doucement (limite de Steam).
  async enrichSteam() {
    if (this.busy) return { ok: false, message: 'Une autre opération est en cours.' };
    this.busy = 'enrich';
    this.cancelFlag = false;
    try {
      const isSteamGame = g => g.sources.some(s => s.launcher === 'Steam' && /^\d+$/.test(s.externalId || ''));
      const todoSteam = this.library.games.filter(g => !g.meta.steamChecked && isSteamGame(g));
      // Jeux des autres launchers : on cherche la fiche Steam du même titre (correspondance exacte seulement)
      // pour leur donner genres, description et image. Les sources (launchers) du jeu ne sont jamais touchées.
      // Les jeux déjà vérifiés avec l'ancienne recherche (titre exact seulement) sans rien trouver sont revérifiés une fois avec la nouvelle (jeux connus, noms proches).
      const todoOthers = this.library.games.filter(g => !isSteamGame(g) && (!g.meta.titleChecked || (!g.meta.matchedSteamId && (g.meta.titleMatchV || 1) < TITLE_MATCH_V)));
      const cmp = (a, b) => {
        const pa = this._enrichPriority(a), pb = this._enrichPriority(b);
        return (pb[0] - pa[0]) || (pb[1] - pa[1]) || (pb[2] - pa[2]);
      };
      const todo = todoSteam.slice().sort(cmp).concat(todoOthers.slice().sort(cmp));
      let done = 0;
      let failed = 0;
      let stopped = null;
      let waits = 0;
      const stats = { total: todo.length, ok: 0, missing: 0, byTitle: 0, noMatch: 0, waits: 0, problems: [] };
      const problem = (t) => { if (stats.problems.length < 15) stats.problems.push(t); };
      this.emit('enrich', { done, total: todo.length, state: 'running' });
      for (let idx = 0; idx < todo.length; idx++) {
        const g = todo[idx];
        if (this.cancelFlag) { stopped = 'cancel'; break; }
        const src = g.sources.find(s => s.launcher === 'Steam' && /^\d+$/.test(s.externalId || ''));
        const byTitle = !src;
        let r;
        try {
          let appid = src ? src.externalId : '';
          if (byTitle) {
            if (g.meta.matchedSteamId && /^\d+$/.test(String(g.meta.matchedSteamId))) appid = String(g.meta.matchedSteamId);   // numéro Steam donné à la main (ou déjà trouvé)
            else {
              const f = await steam.findStoreAppByTitle(g.title, { fetchImpl: this.fetchImpl });
              if (f.status === 'ok') appid = f.id;
              else r = { status: f.status };
              if (this.enrichDelayMs && appid) await this.sleep(this.enrichDelayMs);
            }
          }
          if (!r) r = await steam.fetchStoreDetails(appid, { fetchImpl: this.fetchImpl, regionFallback: true, lang: this.steamLang() });
          if (byTitle && r.status === 'ok') g.meta.matchedSteamId = appid;
        } catch (e) {
          r = { status: 'error', detail: clipText(e && e.message ? e.message : 'inconnue') };   // ex. « getaddrinfo ENOTFOUND » : le journal dit pourquoi (réseau, pare-feu…)
        }
        const flag = byTitle ? 'titleChecked' : 'steamChecked';
        if (byTitle && (r.status === 'ok' || r.status === 'missing')) g.meta.titleMatchV = TITLE_MATCH_V;
        if (r.status === 'ratelimited') {
          if (waits < this.enrichRateRetries) {   // on attend, puis on reprend ce même jeu
            waits++;
            stats.waits++;
            await this.persist();
            await this._enrichWait(done, todo.length);
            if (this.cancelFlag) { stopped = 'cancel'; break; }
            this.emit('enrich', { done, total: todo.length, state: 'running' });
            idx--;
            continue;
          }
          stopped = 'ratelimited';
          problem('Steam a demandé de ralentir' + (r.detail ? ' (' + r.detail + ')' : '') + ' : on s\'est arrêté après ' + done + ' fiche(s)');
          break;
        }
        waits = 0;
        if (r.status === 'ok') {
          stats.ok++;
          if (byTitle) stats.byTitle++;
          if (byTitle) lib.applyRaw(g, Object.assign({}, r.data, steam.coverUrls(g.meta.matchedSteamId)));   // couche « brute » seulement (aucune source touchée) ; l'image Steam ne sert que si le jeu n'en a pas
          else lib.upsert(this.library, Object.assign({ title: g.title, launcher: 'Steam', externalId: src.externalId }, r.data), this.now());
          noteStoreImages(g, r.data);   // image de secours officielle + captures d'écran (fond d'écran du mode console)
          g.meta[flag] = true;
        } else if (r.status === 'missing') {
          g.meta[flag] = true; // fiche inexistante : inutile de réessayer
          if (byTitle && !g.meta.matchedSteamId) { stats.noMatch++; problem('« ' + g.title + ' » : aucune fiche Steam correspondante'); }
          else { stats.missing++; problem((byTitle ? 'Fiche Steam ' + g.meta.matchedSteamId : 'Steam ' + src.externalId) + ' : fiche absente de la boutique'); }
        } else {
          failed++;
          problem((byTitle ? '« ' + g.title + ' »' : 'Steam ' + src.externalId) + ' : erreur de lecture (' + r.status + (r.detail ? ', ' + r.detail : '') + ')');
        }
        done++;
        if (done % 10 === 0) await this.persist();
        this.emit('enrich', { done, total: todo.length, state: 'running' });
        if (this.enrichDelayMs) await this.sleep(this.enrichDelayMs);
      }
      await this.persist();
      const state = stopped === 'ratelimited' ? 'ratelimited' : stopped === 'cancel' ? 'cancelled' : 'done';
      if (todo.length) await this._noteEnrich(Object.assign(stats, { state, done, failed }));
      this.emit('enrich', { done, total: todo.length, state });
      let message = plural(done, 'fiche récupérée', 'fiches récupérées') + ' sur ' + todo.length + '.';
      if (state === 'ratelimited') message += ' Steam demande de ralentir : réessaie dans quelques minutes, on reprendra là où on s\'est arrêté.';
      if (failed) message += ' ' + plural(failed, 'fiche en erreur', 'fiches en erreur') + ' (réessayées la prochaine fois).';
      return { ok: true, state, done, total: todo.length, message };
    } finally {
      this.busy = null;
    }
  }

  // « Réparer les métadonnées » : remet en file les jeux qui n'ont toujours ni description ni genre (fiche déclarée absente, erreur, recherche par titre sans résultat),
  // puis relance la récupération. Ne touche à aucune donnée que tu as modifiée toi-même.
  missingMetadata() {
    const lacks = g => !String(g.description || '').trim() || !(Array.isArray(g.genres) && g.genres.length);
    return this.library.games.filter(lacks);
  }

  async repairMetadata() {
    if (this.busy) return { ok: false, message: 'Une autre opération est en cours : réessaie dans un instant.' };
    const lacking = this.missingMetadata();
    let requeued = 0;
    for (const g of lacking) {
      const m = g.meta || (g.meta = {});
      const had = m.steamChecked || m.titleChecked;
      m.steamChecked = false;
      m.titleChecked = false;
      delete m.titleMatchV;
      if (had) requeued++;
    }
    this.log('Réparation des métadonnées : ' + lacking.length + ' jeu(x) sans description ou sans genre, ' + requeued + ' remis en file pour un nouvel essai.');
    if (!lacking.length) return { ok: true, state: 'done', done: 0, total: 0, message: 'Rien à réparer : tous tes jeux ont déjà une description et des genres.' };
    await this.persist();
    const r = await this.enrichSteam();
    const still = this.missingMetadata().length;
    return Object.assign({}, r, { missing: still, message: (r && r.message ? r.message + ' ' : '') + (still ? plural(still, 'jeu n\'a toujours ni description ni genre', 'jeux n\'ont toujours ni description ni genre') + ' (souvent des jeux absents de la boutique Steam : tu peux coller leur lien Steam ou SteamDB dans leur fiche).' : 'Tous tes jeux ont maintenant une description et des genres.') });
  }

  cancelEnrich() {
    this.cancelFlag = true;
    return { ok: true };
  }

  // Numéro de la fiche Steam d'un jeu : celui de sa source Steam, sinon celui qu'on a trouvé (ou donné à la main).
  steamAppIdOf(g) {
    if (!g) return '';
    const src = (g.sources || []).find(x => x.launcher === 'Steam' && /^\d+$/.test(String(x.externalId || '')));
    if (src) return String(src.externalId);
    const m = g.meta && g.meta.matchedSteamId;
    return /^\d+$/.test(String(m || '')) ? String(m) : '';
  }

  // Relie un jeu à une fiche Steam (numéro, ou lien SteamDB / Steam collé tel quel) et récupère tout de suite image, genres et infos.
  // Les sources (launchers) du jeu ne sont jamais touchées. Texte vide : le lien donné à la main est retiré.
  async linkSteamApp(id, text) {
    const g = this.library.games.find(x => x.id === id);
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    if (this.busy) return { ok: false, message: 'Une autre opération est en cours : réessaie dans un instant.' };
    const raw = String(text == null ? '' : text).trim();
    if (!raw) {
      delete g.meta.matchedSteamId;
      g.meta.titleChecked = false;
      await this.persist();
      return { ok: true, message: 'Lien retiré. Les infos déjà récupérées restent ; la recherche automatique pourra reprendre.' };
    }
    const appid = steam.parseSteamAppId(raw);
    if (!appid) return { ok: false, message: 'Je n\'ai pas reconnu de numéro Steam. Colle le numéro (par exemple 39210) ou l\'adresse de la page SteamDB / Steam du jeu.' };
    const isSteamGame = (g.sources || []).some(x => x.launcher === 'Steam' && /^\d+$/.test(String(x.externalId || '')));
    if (isSteamGame && this.steamAppIdOf(g) !== appid) return { ok: false, message: 'Ce jeu vient de Steam : sa fiche est déjà la bonne.' };
    let r;
    try { r = await steam.fetchStoreDetails(appid, { fetchImpl: this.fetchImpl, lang: this.steamLang() }); } catch (e) { r = { status: 'error' }; }
    if (r.status === 'ratelimited') return { ok: false, message: 'Steam demande de ralentir : réessaie dans quelques minutes.' };
    if (r.status === 'missing') return { ok: false, message: 'Steam n\'a pas de fiche publique avec le numéro ' + appid + '.' };
    if (r.status !== 'ok') return { ok: false, message: 'Je n\'ai pas pu lire la fiche Steam (réseau ?). Réessaie plus tard.' };
    lib.applyRaw(g, Object.assign({}, r.data, steam.coverUrls(appid)));   // couche « brute » seulement ; l'image Steam ne sert que si le jeu n'en a pas déjà une
    noteStoreImages(g, r.data);
    g.meta.matchedSteamId = appid;
    g.meta.titleChecked = true;
    g.meta.titleMatchV = TITLE_MATCH_V;
    await this.persist();
    return { ok: true, appid, message: '« ' + g.title + ' » est relié à la fiche Steam ' + appid + (r.data.name ? ' (' + r.data.name + ')' : '') + ' : image et infos mises à jour.' };
  }

  // Page SteamDB du jeu, ouverte dans le navigateur (lecture par la personne : rien n'est aspiré par l'application).
  async openSteamDb(id) {
    const g = this.library.games.find(x => x.id === id);
    const appid = this.steamAppIdOf(g);
    if (!appid) return { ok: false, message: 'Je ne connais pas encore le numéro Steam de ce jeu : colle-le dans le champ « Fiche Steam », ou lance la récupération des infos.' };
    await this.openExternal('https://steamdb.info/app/' + appid + '/');
    return { ok: true };
  }

  // ---------- Ajout et modification ----------

  async addManual(form) {
    const f = form || {};
    const title = String(f.title || '').trim();
    if (!title) return { ok: false, message: 'Donne un nom au jeu.' };
    const launcher = canonicalLauncher(f.launcher || 'Manuel');
    const exe = String(f.exe || '').trim();
    if (launcher === 'Manuel' && !exe && !f.launchUri) {
      return { ok: false, message: 'Choisis le fichier à lancer (le .exe du jeu) pour pouvoir le démarrer depuis l\'application.' };
    }
    const hours = Number(String(f.hours == null ? '' : f.hours).replace(',', '.'));
    const r = lib.upsert(this.library, {
      title, launcher, exe, args: String(f.args || ''),
      installed: !!exe,
      hours: Number.isFinite(hours) && hours > 0 ? Math.round(hours * 10) / 10 : 0,
      genres: f.genres || '', tags: f.tags || '', categories: f.categories || ''
    }, this.now());
    if (!r) return { ok: false, message: 'Nom de jeu invalide.' };
    await this.persist();
    return { ok: true, id: r.game.id, message: r.created ? '« ' + title + ' » ajouté.' : '« ' + title + ' » existait déjà : une source a été ajoutée.' };
  }

  async updateGame(id, patch) {
    const g = lib.updateGame(this.library, id, patch, this.now());
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    await this.persist();
    return { ok: true, game: g };
  }

  async updateSource(id, index, patch) {
    const before = this.library.games.find(g => g.id === id);
    const wasInstalled = !!(before && before.sources[index] && before.sources[index].installed);
    const s = lib.updateSource(this.library, id, index, patch);
    if (!s) return { ok: false, message: 'Source introuvable.' };
    // 0.40.3 : un fichier à lancer qui existe vraiment = jeu installé (indiqué à la main). La synchronisation ne l'efface pas ;
    // vider le champ, ou un fichier disparu, ramène le jeu à « à installer ».
    if (patch && typeof patch.exe === 'string' && !(s.launcher === 'Steam' && /^\d+$/.test(s.externalId || ''))) {
      if (s.exe) {
        let ok = false;
        try { ok = !!(await this.fileExists(s.exe)); } catch (e) { ok = false; }
        if (ok && !wasInstalled) {
          s.installed = true; s.installedManual = true; s.detectedBy = 'manual';
          if (!s.installPath) s.installPath = /^[A-Za-z]:|\\/.test(s.exe) ? path.win32.dirname(s.exe) : path.posix.dirname(s.exe);
        }
      } else if (s.installedManual) {
        delete s.installedManual; s.installed = false;
      }
    }
    await this.persist();
    return { ok: true };
  }

  // 0.40.3 : rapport de détection. « detectionTest » relit tout (comme « Synchroniser ») puis renvoie le rapport ; « detectionReport » donne le dernier état connu.
  detectionReport() {
    const rep = detectreport.buildReport(this.detect, this.library, { version: this.version || '', platform: this.platform || process.platform });
    return { ok: true, report: rep, text: detectreport.reportText(rep, os.homedir()) };
  }

  async detectionTest() {
    const r = await this.syncAll();
    const out = this.detectionReport();
    out.sync = { ok: !!(r && r.ok), message: r && r.message ? r.message : '' };
    this.log('Rapport de détection demandé : ' + out.report.installedCount + ' jeu(x) installé(s).');
    return out;
  }

  // 0.40.3 : recherche des jeux installés sur tous les disques (lecture seule ; voir core/diskscan.js). Elle passe EN DERNIER : elle ne fait que rattraper
  // ce que les launchers n'ont pas montré. Un jeu trouvé qui n'est pas dans la bibliothèque n'est PAS ajouté : il est seulement signalé dans le rapport.
  async _syncDiskSearch(force) {
    const warnings = [];
    this.detect = this.detect || {};
    if (!this.diskFinder || (this.settings.diskSearch === false && !force)) { this.detect.disks = null; return { ok: false, skipped: true, warnings }; }
    let roots = [];
    try { roots = await this.diskFinder.roots({ network: this.settings.diskSearchNetwork === true, extra: this.settings.diskSearchFolders || [] }); }
    catch (e) { warnings.push('Recherche sur les disques : liste des disques illisible (' + clipText(e && e.message ? e.message : 'inconnue') + ').'); roots = []; }
    if (!roots.length) {
      this.detect.disks = { at: new Date().toISOString(), ms: 0, disks: [], notInLibrary: [], warnings: warnings.length ? warnings : ['Aucun disque à examiner.'] };
      return { ok: false, skipped: true, warnings };
    }
    let res;
    try { res = await diskscan.findOnDisks(roots, { fs: this.diskFinder.fs, now: this.diskFinder.now }); }
    catch (e) {
      this.log('Recherche sur les disques : erreur inattendue : ' + (e && e.message ? e.message : e));
      this.detect.disks = { at: new Date().toISOString(), ms: 0, disks: [], notInLibrary: [], warnings: ['La recherche a échoué (détails dans journal.txt).'] };
      return { ok: false, skipped: true, warnings: ['La recherche sur les disques a échoué (détails dans journal.txt).'] };
    }
    const L = this.library;
    const notInLibrary = [];
    const rescued = [];
    if (res.dlcIds && res.dlcIds.length && !this.isOff('GOG') && this._dropGogDlc(res.dlcIds)) await this.persist();   // 1.1.5
    for (const h of res.hits) {
      const m = diskscan.matchHit(h, L);
      if (!m) { notInLibrary.push({ title: h.title, launcher: h.launcher, path: h.installPath }); continue; }
      const src = m.src;
      if (this.isOff(src.launcher)) continue;   // 1.1.3
      if (src.installed) continue;   // déjà connu comme installé (par le launcher, ou à la main) : on ne change rien
      if (src.diskIgnore && src.diskIgnore === h.installPath) continue;   // 1.2.13 : copie incomplète déjà signalée
      src.installed = true;
      if (!src.installPath) src.installPath = h.installPath;
      src.detectedBy = 'disk-search';
      rescued.push({ title: m.game.title, launcher: src.launcher, root: diskscan.rootLabel(h.root) });
      this.log('Recherche sur les disques : « ' + m.game.title + ' » (' + src.launcher + ') trouvé sur ' + diskscan.rootLabel(h.root) + ' (' + m.how + ').');
    }
    for (const d of res.disks) {
      if (d.timeout) warnings.push('Disque ' + diskscan.rootLabel(d.root) + ' : recherche arrêtée à la limite de temps (' + Math.round(diskscan.DISK_BUDGET_MS / 1000) + ' s) ; une partie du disque n\'a pas été examinée.');
    }
    this.detect.disks = { at: new Date().toISOString(), ms: res.ms, disks: res.disks.map(d => ({ root: d.root, folders: d.folders, found: d.found, errors: d.errors, timeout: d.timeout })), notInLibrary: notInLibrary.slice(0, 100), rescued, warnings: warnings.slice() };
    if (rescued.length) await this.persist();
    if (!rescued.length) return { ok: false, skipped: true, warnings };
    const names = rescued.slice(0, 3).map(r => '« ' + r.title + ' »').join(', ') + (rescued.length > 3 ? ' et ' + (rescued.length - 3) + ' autre(s)' : '');
    return { ok: true, added: 0, warnings, message: 'Disques : ' + rescued.length + ' jeu(x) installé(s) retrouvé(s) (' + names + ').' };
  }

  // 0.40.3 (Linux) : jeux installés avec Heroic (natif ou Flatpak) ou Lutris ; 1.1 : et Faugus Launcher. Lecture seule ; passe après les autres launchers pour ne rattraper que ce qu'ils n'ont pas vu.
  // Un jeu retrouvé est lancé par le lien de Heroic (heroic://launch…) ou de Lutris (lutris:rungameid/…), ou par « faugus-launcher --game … ». Un jeu qui n'est pas dans la bibliothèque est seulement signalé.
  async _syncLinuxLaunchers() {
    const warnings = [];
    this.detect = this.detect || {};
    if (this.platform !== 'linux' || !this.linuxDetect) return { ok: false, skipped: true, warnings };
    let r;
    try { r = await this.linuxDetect(); }
    catch (e) {
      this.log('Détection Heroic / Lutris / Faugus : ' + (e && e.message ? e.message : e));
      this.detect.linux = { at: new Date().toISOString(), lines: ['La détection de Heroic, de Lutris et de Faugus a échoué (détails dans journal.txt).'], notInLibrary: [], marked: [] };
      return { ok: false, skipped: true, warnings };
    }
    const L = this.library;
    const marked = [];
    const notInLibrary = [];
    const touched = new Set();   // 1.1 : un jeu vu par plusieurs programmes garde le premier (Heroic, puis Lutris, puis Faugus)
    for (const g of r.games || []) {
      const m = linuxgames.match(g, L);
      const where = g.via === 'heroic' ? 'Heroic' : g.via === 'faugus' ? 'Faugus' : 'Lutris';
      if (m && this.isOff(m.src.launcher)) continue;   // 1.1.3
      if (!m) { notInLibrary.push({ title: g.title || g.appName || '?', launcher: where, path: g.installPath || '' }); continue; }
      const src = m.src;
      const link = linuxgames.launchLink(g);
      if (touched.has(src)) continue;
      // 1.2.9 : un jeu seulement retrouvé sur le disque est repris par Heroic, Lutris ou Faugus, qui savent le lancer.
      if (src.installed && (src.omniInstalled || src.installedManual || !['heroic', 'lutris', 'faugus', 'disk-search'].includes(src.detectedBy))) continue;   // déjà connu par le launcher lui-même : on ne change rien
      touched.add(src);
      const was = src.installed;
      src.installed = true;
      if (!src.installPath && g.installPath) src.installPath = g.installPath;
      src.detectedBy = g.via;
      if (link) src.altLaunchUri = link; else delete src.altLaunchUri;
      if (!was) { marked.push({ title: m.game.title, launcher: src.launcher, via: where }); this.log('Détection Linux : « ' + m.game.title + ' » (' + src.launcher + ') trouvé dans ' + where + ' (' + m.how + ').'); }
    }
    const storeChanged = r.stores ? await this._applyLinuxStores(r.stores, marked) : false;   // 1.2.2 : EA, Ubisoft, Battle.net, Rockstar
    this.detect.linux = { at: new Date().toISOString(), lines: (r.lines || []).slice(0, 80), warnings: (r.warnings || []).slice(0, 10), notInLibrary: notInLibrary.slice(0, 100), marked };
    warnings.push(...(r.warnings || []));
    if (marked.length || r.games.length || storeChanged) await this.persist();
    if (!marked.length) return { ok: false, skipped: true, warnings };
    const names = marked.slice(0, 3).map(x => '« ' + x.title + ' »').join(', ') + (marked.length > 3 ? ' et ' + (marked.length - 3) + ' autre(s)' : '');
    return { ok: true, added: 0, warnings, message: 'Heroic / Lutris / Faugus : ' + marked.length + ' jeu(x) installé(s) retrouvé(s) (' + names + ').' };
  }

  // 1.2.2 (Linux) : les launchers officiels trouvés dans Faugus ou Lutris sont retenus, et leurs jeux entrent dans la bibliothèque.
  async _applyLinuxStores(stores, marked) {
    const found = {};
    for (const [launcher, info] of Object.entries(stores.launchers || {})) found[launcher] = { app: info.app === 'lutris' ? 'lutris' : 'faugus', open: info.open || '' };
    if (JSON.stringify(this.settings.linuxStores || {}) !== JSON.stringify(found)) {
      this.settings.linuxStores = found;
      await this.settingsFile.save();
    }
    const L = this.library;
    const seen = new Set();
    let changed = false;
    for (const g of stores.games || []) {
      if (this.isOff(g.launcher)) continue;
      const inc = { title: g.title, launcher: g.launcher, externalId: g.id, installed: true, installPath: g.installPath, detectedBy: g.app === 'lutris' ? 'lutris' : 'faugus' };
      // Le même jeu déjà connu sous ce launcher (par son titre) garde son identifiant.
      const same = L.games.find(x => normalizeTitle(x.title) === normalizeTitle(g.title) && x.sources.some(s => s.launcher === g.launcher));
      if (same) {
        const s = same.sources.find(s => s.launcher === g.launcher);
        inc.title = same.title;
        inc.externalId = s.externalId || g.id;
      }
      const before = same ? same.sources.find(s => s.launcher === g.launcher) : null;
      const was = !!(before && before.installed);
      const u = lib.upsert(L, inc, this.now());
      if (!u) continue;
      const src = u.game.sources.find(s => s.launcher === g.launcher && (!inc.externalId || s.externalId === String(inc.externalId)));
      if (!src) continue;
      src.linuxStore = true;
      if (g.open) src.altLaunchUri = g.open; else delete src.altLaunchUri;
      seen.add(src);
      changed = true;
      if (!was) marked.push({ title: u.game.title, launcher: g.launcher, via: g.app === 'lutris' ? 'Lutris' : 'Faugus' });
    }
    // Un jeu qui n'est plus dans ces dossiers repasse à « à installer ».
    for (const game of L.games) for (const src of game.sources) {
      if (!src.linuxStore || seen.has(src)) continue;
      delete src.linuxStore;
      delete src.altLaunchUri;
      if (!src.installedManual) { src.installed = false; src.installPath = ''; }
      changed = true;
    }
    return changed;
  }

  // 1.2.2 (Linux) : « Installer » ou « Lancer » un jeu EA, Ubisoft, Battle.net ou Rockstar = ouvrir le launcher officiel là où il est installé
  // (dans Faugus ou Lutris) ; à défaut, ouvrir Faugus ou Lutris. null : ce cas n'est pas concerné (lancement habituel).
  async _launchLinuxStore(g, src, mode) {
    const def = linuxstores.STORES[src.launcher];
    if (!def) return null;
    const play = mode !== 'install' && mode !== 'update';
    if (play && ((src.installedManual && src.exe) || (src.installed && src.altLaunchUri))) return null;
    const store = (this.settings.linuxStores || {})[src.launcher];
    const then = play ? 'lance « ' + g.title + ' » depuis ' + def.label + '.' : mode === 'update' ? 'lance la mise à jour de « ' + g.title + ' » depuis ' + def.label + '.' : 'clique sur « ' + g.title + ' » puis installe-le.';
    if (store && store.open) {
      const faugus = /^faugus:run\/([A-Za-z0-9_][A-Za-z0-9_.-]{0,79})$/.exec(store.open);
      let done = false;
      try {
        if (faugus) done = await this._runLinuxApp('faugus', linuxapps.faugusArgs(faugus[1]));
        else if (/^lutris:rungameid\/\d{1,9}$/.test(store.open)) {
          done = await this._runLinuxApp('lutris', [store.open]);
          if (!done) { await this.openExternal(store.open); done = true; }
        }
      } catch (e) { this.log(def.label + ' : ouverture impossible (' + (e && e.message ? e.message : e) + ').'); }
      if (done) {
        if (mode === 'install') this._watchInstall(g, src);
        return { ok: true, message: def.label + ' s\'ouvre (avec ' + (faugus ? 'Faugus' : 'Lutris') + ') : ' + then };
      }
    }
    // Pas de raccourci direct : on ouvre le programme qui contient le launcher, sinon celui qui est installé.
    const order = store && store.app === 'lutris' ? ['lutris', 'faugus'] : ['faugus', 'lutris'];
    for (const name of order) {
      let done = false;
      try { done = await this._runLinuxApp(name, []); } catch (e) { this.log(linuxapps.APPS[name].label + ' : ouverture impossible (' + (e && e.message ? e.message : e) + ').'); }
      if (!done) continue;
      const label = linuxapps.APPS[name].label;
      return { ok: true, message: store
        ? label + ' s\'ouvre : lance ' + def.label + ' depuis sa liste, puis ' + then
        : label + ' s\'ouvre. ' + def.label + ' n\'y a pas été trouvé : installe-le dedans, puis synchronise Omni.' };
    }
    return { ok: false, message: 'Sous Linux, ' + def.label + ' s\'installe avec Faugus Launcher ou Lutris : installe l\'un des deux, ajoute ' + def.label + ' dedans, puis synchronise Omni.' };
  }

  // « Examiner maintenant » (Options › Outils) : lance seulement la recherche sur les disques, même si le réglage est coupé, et renvoie le rapport.
  async diskSearchNow() {
    if (this.busy) return { ok: false, message: 'Une opération est déjà en cours, réessaie dans un instant.' };
    this.busy = 'sync';
    try {
      const r = await this._syncDiskSearch(true);
      await this._verifyManualInstalls();
      const out = this.detectionReport();
      out.search = { ok: !!(r && r.ok), message: r && r.message ? r.message : '', warnings: (r && r.warnings) || [] };
      this.log('Recherche sur les disques demandée : ' + (this.detect.disks ? this.detect.disks.disks.length + ' disque(s)' : 'rien'));
      return out;
    } finally { this.busy = null; }
  }

  // 0.40.3 : les jeux « installés à la main » dont le fichier a disparu repassent à « à installer » (et le journal le dit).
  async _verifyManualInstalls() {
    let changed = await this._verifyOmniInstalls();   // 1.0.1 : jeux installés par Omni (GOG, Amazon)
    for (const g of this.library.games) for (const src of g.sources) {
      if (!src.installedManual) continue;
      let ok = false;
      try { ok = !!(src.exe && await this.fileExists(src.exe)); } catch (e) { ok = false; }
      if (ok) continue;
      delete src.installedManual; src.installed = false; changed++;
      this.log('Jeu « ' + g.title + ' » (' + src.launcher + ') : le fichier indiqué à la main est introuvable, retour à « à installer ».');
    }
    if (changed) await this.persist();
    return changed;
  }

  async removeGame(id) {
    const ok = lib.removeGame(this.library, id);
    if (ok) await this.persist();
    return { ok };
  }

  // ---------- Connexion à Steam (fenêtre web ; le mot de passe n'est jamais vu par l'application) ----------

  async steamStatus() {
    if (!this.steamSession) return { ok: true, available: false, loggedIn: false, steamId: '' };
    const st = await this.steamSession.status();
    return { ok: true, available: true, loggedIn: !!st.loggedIn, steamId: st.steamId || '' };
  }

  async steamLogin() {
    if (!this.steamSession) return { ok: false, message: 'La connexion à Steam n\'est pas disponible ici.' };
    const r = await this.steamSession.login();
    this.log('Connexion Steam : ' + (r.ok ? 'réussie' : (r.canceled ? 'fenêtre fermée sans connexion' : 'échec : ' + (r.message || '?'))));
    if (!r.ok) return { ok: false, canceled: !!r.canceled, message: r.canceled ? 'Connexion annulée.' : (r.message || 'Connexion impossible.') };
    if (this.settings.steamTokenDead) { this.settings.steamTokenDead = null; await this.settingsFile.save(); }   // nouvelle connexion : on retente la méthode complète
    return { ok: true, loggedIn: true, steamId: r.steamId || '', message: 'Connecté à Steam.' };
  }

  async steamLogout() {
    if (this.steamSession) await this.steamSession.logout();
    this.log('Déconnexion de Steam');
    return { ok: true, message: 'Déconnecté de Steam.' };
  }

  // Vide toute la bibliothèque (les réglages sont gardés). Une copie de secours (.bak) est faite à l'enregistrement.
  async resetLibrary() {
    const count = this.library.games.length;
    this.libraryFile.data = lib.emptyLibrary();
    this.pendingCsv.clear();
    await this.persist();
    return { ok: true, count };
  }

  // Succès Steam d'un jeu (à la demande, un jeu à la fois : Steam limite le nombre de requêtes).
  // Images de la fiche Steam d'un jeu (captures d'écran 16:9, jeu de base d'une extension) pour le fond d'écran du mode console, quand le jeu n'en a pas
  // gardé (jeux lus avant la 0.26). Une fois par jeu ; les demandes passent l'une après l'autre, espacées (la boutique Steam limite le rythme).
  // Ne touche à rien d'autre que ces images. Renvoie { ok, meta: { shots, header, parentSteamId, shotsTried } }.
  // « Taille sur le disque » de la fiche du jeu (0.34) : la somme des fichiers du ou des dossiers d'installation. Calculée à la demande, gardée 10 minutes
  // (un jeu qu'on vient de mettre à jour ou de désinstaller n'attend pas longtemps) ; une demande identique en cours est partagée.
  async installSize(id) {
    const g = this.library.games.find(x => x.id === id);
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    const dirs = (g.sources || []).filter(s => s && s.installed && typeof s.installPath === 'string' && s.installPath.trim()).map(s => s.installPath);
    if (!dirs.length) return { ok: true, none: true };
    const key = folderSize.uniqueDirs(dirs).join('|');
    this._sizeCache = this._sizeCache || new Map();
    const hit = this._sizeCache.get(key);
    if (hit && hit.done && Date.now() - hit.at < 10 * 60 * 1000) return hit.value;
    if (hit && hit.pending) return hit.pending;
    const pending = folderSize.sizeOfDirs(dirs).then(r => {
      const value = r.ok ? { ok: true, bytes: r.bytes, partial: !!r.partial, folders: r.folders } : { ok: false, message: 'Dossier introuvable.' };
      this._sizeCache.set(key, { done: true, at: Date.now(), value });
      if (this._sizeCache.size > 300) this._sizeCache.delete(this._sizeCache.keys().next().value);
      return value;
    }, () => { this._sizeCache.delete(key); return { ok: false, message: 'Calcul impossible.' }; });
    this._sizeCache.set(key, { pending });
    return pending;
  }

  async ensureStoreImages(id) {
    const g = this.library.games.find(x => x.id === id);
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    g.meta = g.meta || {};
    const view = () => ({ ok: true, meta: { shots: Array.isArray(g.meta.shots) ? g.meta.shots : [], header: g.meta.header || '', parentSteamId: g.meta.parentSteamId || '', shotsTried: !!g.meta.shotsTried } });
    if (g.meta.shotsTried || (Array.isArray(g.meta.shots) && g.meta.shots.length)) return view();
    const src = g.sources.find(s => s.launcher === 'Steam' && /^\d+$/.test(s.externalId || ''));
    const appid = src ? src.externalId : (/^\d+$/.test(String(g.meta.matchedSteamId || '')) ? String(g.meta.matchedSteamId) : '');
    if (!appid) return view();
    this._storeCool = this._storeCool || new Map();
    const now = Date.now();
    if ((this._storeCool.get(id) || 0) > now) return view();
    const run = (this._storeChain || Promise.resolve()).then(async () => {
      let r;
      try { r = await steam.fetchStoreDetails(appid, { fetchImpl: this.fetchImpl, regionFallback: true, lang: this.steamLang() }); } catch (e) { r = { status: 'error' }; }
      if (this.enrichDelayMs) await this.sleep(Math.min(this.enrichDelayMs, 1200));
      return r;
    });
    this._storeChain = run.catch(() => {});
    const r = await run;
    if (r.status === 'ok') { noteStoreImages(g, r.data); await this.persist(); }
    else if (r.status === 'missing') { g.meta.shotsTried = true; await this.persist(); }
    else this._storeCool.set(id, now + STORE_IMAGES_COOLDOWN_MS);
    return view();
  }

  // silent : appelé par le rafraîchissement en série (0.37) : pas d'enregistrement ni de signal à chaque jeu, l'appelant s'en charge à la fin.
  async loadAchievements(id, index, opts) {
    const silent = !!(opts && opts.silent);
    const g = this.library.games.find(x => x.id === id);
    const src = g && g.sources[index];
    if (!src) return { ok: false, message: 'Jeu introuvable.' };
    if (src.launcher !== 'Steam' || !/^\d+$/.test(String(src.externalId || ''))) return { ok: false, message: 'Les succès ne sont lus que pour les jeux Steam.' };
    let steamId = /^\d{17}$/.test(String(this.settings.steamId || '')) ? this.settings.steamId : '';
    let viaSession = false;
    if (this.steamSession) {
      try { const st = await this.steamSession.status(); if (st.loggedIn && /^\d{17}$/.test(st.steamId)) { steamId = st.steamId; viaSession = true; } } catch (e) { /* on essaie sans */ }
    }
    if (!steamId) return { ok: false, message: 'Connecte-toi à Steam (page « Connexion ») ou indique ton identifiant Steam dans les Options.' };
    // 0.40.3 : si tu as indiqué ta clé API Steam (Options), c'est la méthode officielle de Steam pour lire les succès d'un jeu : elle passe avant les autres.
    // Elle ne marche que si « Détails des jeux » est public dans ton profil Steam ; sinon on le dit clairement au lieu de répondre « pas de succès ».
    let keyProblem = '';
    const apiKey = String(this.settings.steamApiKey || '').trim();
    if (/^[0-9A-Fa-f]{32}$/.test(apiKey)) {
      try {
        const r = await steam.fetchAchievementsViaKey({ apiKey, steamId, appid: src.externalId, fetchImpl: this.fetchImpl, language: this.steamLang() });
        return await this._applyAchievements(src, r, silent, 'clé API');
      } catch (e) {
        keyProblem = e && e.privateProfile ? 'private' : (e && e.keyRefused ? 'refused' : 'other');
        const note = String(e && e.message || e).split(apiKey).join('…').replace(/([?&]key=)[^&\s]+/gi, '$1…').slice(0, 140);
        this._logRepeated('Succès Steam : la clé API personnelle n\'a pas donné les succès -> ' + note + (keyProblem === 'private' ? ' (profil privé : « Détails des jeux » doit être public)' : '') + '.');
      }
    }
    // 0.34.1 : d'abord l'API officielle avec le jeton de la session (la page XML de la communauté ne répond plus chez certains comptes : Steam renvoie une
    // page web à la place). Refusée ou en panne, on retombe sur la page XML comme avant.
    if (viaSession && typeof this.steamSession.cookieTokens === 'function' && !this._achApiPaused()) {
      let tokens = [];
      try { tokens = await this.steamSession.cookieTokens(); } catch (e) { /* pas de jeton lisible : page XML */ }
      let apiNote = '';
      // 0.38.2 : le jeton de la communauté d'abord (la boutique ou l'aide peuvent le refuser avec une erreur 400), jusqu'à 3 jetons.
      for (const token of steam.preferCommunityTokens(tokens).slice(0, 3)) {
        try {
          const r = await steam.fetchAchievementsViaToken({ accessToken: token, steamId, appid: src.externalId, fetchImpl: this.fetchImpl, language: this.steamLang() });
          this._achApiOk();
          if (r.none) {
            if (this._achKeep(src, { unlocked: 0, total: 0 }, 'API')) return this._achKept(src);
            src.achievements = this._stampAchievements(src, { unlocked: 0, total: 0 }, 'API');
            if (!silent) await this.persist();
            return { ok: false, none: true, message: 'Ce jeu n\'a pas de succès sur Steam.' };
          }
          if (this._achKeep(src, r, 'API')) return this._achKept(src);
          // les icônes déjà connues (lues autrefois par la page XML) sont gardées
          const icons = new Map(((src.achievements && src.achievements.list) || []).filter(x => x && x.icon).map(x => [x.name, x.icon]));
          if (r.list) for (const e of r.list) if (icons.has(e.name)) e.icon = icons.get(e.name);
          const before = src.achievements && src.achievements.total > 0 ? src.achievements.unlocked : null;
          src.achievements = this._stampAchievements(src, r, 'API');
          this._noteAchievements(src, before, r, 'API', silent);
          if (!silent) { await this.persist(); this.emit('library', { reason: 'achievements' }); }
          return { ok: true, achievements: r, message: r.unlocked + ' succès sur ' + r.total + '.' };
        } catch (e) {
          apiNote = String(e && e.message || e).replace(/access_token=[^&\s]+/gi, 'access_token=…').slice(0, 120) + (e && e.status ? ' (HTTP ' + e.status + ')' : '');
        }
      }
      if (apiNote) this._achApiFailed(apiNote);
    }
    // « t » : une adresse différente à chaque demande, pour qu'aucun cache (Steam, navigateur intégré) ne ressorte d'anciens succès.
    const url = 'https://steamcommunity.com/profiles/' + steamId + '/stats/' + src.externalId + '/?xml=1&l=' + this.steamLang() + '&t=' + this.clock();
    let text = '';
    let status = 0;
    try {
      const res = viaSession ? await this.steamSession.fetchText(url, { language: this.steamLang() })
        : await this.fetchImpl(url, { headers: { 'Accept-Language': this.steamLang() === 'english' ? 'en-US,en;q=0.9' : 'fr-FR,fr;q=0.9', Cookie: 'Steam_Language=' + this.steamLang() } });
      status = Number(res.status) || 0;
      text = viaSession ? res.text : await res.text();
    } catch (e) {
      this.log('Succès Steam : ' + e.message);
      return { ok: false, message: 'Steam n\'a pas répondu : ' + e.message };
    }
    // 1.2.15 : « trop de demandes » ou panne de Steam : ce n'est pas la faute du jeu, il sera redemandé.
    if (status === 429 || status >= 500) return { ok: false, message: 'Steam n\'a pas répondu : ' + 'erreur ' + status };
    const a = steam.parseSteamAchievements(text);
    const kind = steam.classifyStatsResponse(text);
    // 1.2.15 : Steam a bien répondu, mais sans les succès de CE jeu (souvent un jeu sans succès) : la relecture en arrière-plan le met de côté.
    const answered = kind === 'html' || kind === 'nostats' || kind === 'unknown';
    if (!a && keyProblem === 'private') return { ok: false, message: 'Ton profil Steam est privé : même avec ta clé API, Steam ne donne pas les succès d\'un profil privé. Dans Steam › ton profil › Modifier le profil › Confidentialité, mets « Détails des jeux » sur Public.' };
    if (!a && keyProblem === 'refused') return { ok: false, message: 'Steam refuse ta clé API : vérifie-la dans les Options (clé personnelle de 32 caractères, sans espace).' };
    if (!a) {
      // Le journal dit CE que Steam a répondu et si Omni était connecté (oui/non seulement), pour comprendre un PC où rien ne vient.
      this._logRepeated('Succès Steam : pas de succès lisibles (réponse : ' + kind + ' ; connecté à Steam dans Omni : ' + (viaSession ? 'oui' : 'non') + ' ; identifiant renseigné : ' + (steamId ? 'oui' : 'non') + ').');
      // Connecté avec ta session, tu vois toujours tes propres statistiques : une réponse « pas de statistiques » veut dire que le jeu n'a pas
      // de succès. On le note (pour ne pas redemander à chaque ouverture de la fiche) ; sans session, impossible de distinguer d'un profil privé.
      if (viaSession && /<playerstats/i.test(text)) {
        if (this._achKeep(src, { unlocked: 0, total: 0 }, 'page')) return this._achKept(src);
        src.achievements = this._stampAchievements(src, { unlocked: 0, total: 0 }, 'page');
        if (!silent) await this.persist();
        return { ok: false, none: true, message: 'Ce jeu n\'a pas de succès sur Steam.' };
      }
      if (viaSession && kind === 'html') return { ok: false, answered, message: 'Steam n\'a pas donné les succès de ce jeu (il a répondu par une page web au lieu des données). Réessaie plus tard ; le journal garde le détail.' };
      if (kind === 'login') return { ok: false, message: 'Steam demande de te reconnecter : ta connexion a expiré. Va dans la page « Connexion » et reconnecte-toi à Steam.' };
      if (!viaSession && kind === 'private') return { ok: false, message: 'Ton profil Steam est privé : Steam ne donne pas tes succès. Connecte-toi à Steam dans la page « Connexion » (ou mets « Détails des jeux » en public dans ton profil Steam).' };
      return { ok: false, answered, message: 'Steam ne donne pas les succès de ce jeu : il n\'en a peut-être pas, ou ton profil (« Détails des jeux ») n\'est pas public. Connecte-toi à Steam dans la page « Connexion » pour les voir malgré tout.' + (apiKey ? '' : ' Pour lire la liste détaillée des succès de façon fiable, tu peux aussi indiquer ta clé API Steam (gratuite) dans les Options.') };
    }
    if (this._achKeep(src, a, 'page')) return this._achKept(src);
    const before = src.achievements && src.achievements.total > 0 ? src.achievements.unlocked : null;
    src.achievements = this._stampAchievements(src, a, 'page');   // lus en français (marque « lang ») : les succès d'avant la 0.24 sont relus à l'ouverture de la fiche
    this._noteAchievements(src, before, a, 'page', silent);
    if (!silent) { await this.persist(); this.emit('library', { reason: 'achievements' }); }
    return { ok: true, achievements: a, message: a.unlocked + ' succès sur ' + a.total + '.' };
  }

  // 0.40.3 : range des succès lus par l'API (clé personnelle) comme le fait la méthode par jeton : icônes déjà connues gardées, marque de lecture, journal.
  async _applyAchievements(src, r, silent, route) {
    if (this._achKeep(src, r.none ? { unlocked: 0, total: 0 } : r, route)) return this._achKept(src);
    if (r.none) {
      src.achievements = this._stampAchievements(src, { unlocked: 0, total: 0 }, route);
      if (!silent) await this.persist();
      return { ok: false, none: true, message: 'Ce jeu n\'a pas de succès sur Steam.' };
    }
    const icons = new Map(((src.achievements && src.achievements.list) || []).filter(x => x && x.icon).map(x => [x.name, x.icon]));
    if (r.list) for (const e of r.list) if (icons.has(e.name)) e.icon = icons.get(e.name);
    const before = src.achievements && src.achievements.total > 0 ? src.achievements.unlocked : null;
    src.achievements = this._stampAchievements(src, r, route);
    this._noteAchievements(src, before, r, route, silent);
    if (!silent) { await this.persist(); this.emit('library', { reason: 'achievements' }); }
    return { ok: true, achievements: r, message: r.unlocked + ' succès sur ' + r.total + '.' };
  }

  // Une ligne de journal identique à la précédente n'est pas répétée pendant 10 minutes (relecture de 150 jeux : une seule ligne, pas 150).
  _logRepeated(text) {
    const last = this._lastRepeated;
    const now = this.clock();
    if (last && last.text === text && now - last.at < 10 * 60 * 1000) { last.skipped++; return; }
    this._lastRepeated = { text, at: now, skipped: 0 };
    this.log(text);
  }

  // 0.38.1 : quand l'API des succès refuse plusieurs jeux de suite (même motif), on la laisse tranquille 30 minutes et on lit par la page de la
  // communauté : moins de requêtes inutiles, et le journal ne répète plus la même ligne pour chaque jeu.
  _achApiPaused() {
    const a = this._achApi;
    return !!(a && a.pausedUntil && this.clock() < a.pausedUntil);
  }
  _achApiOk() { if (this._achApi) { this._achApi.fails = 0; this._achApi.lastLogged = ''; this._achApi.pausedUntil = 0; } }
  _achApiFailed(note) {
    const a = this._achApi = this._achApi || { fails: 0, pausedUntil: 0, lastLogged: '' };
    a.fails++;
    if (note !== a.lastLogged) {
      this.log('Succès Steam : l\'API avec le jeton de la session n\'a pas répondu -> ' + note + ' ; essai par la page de la communauté.');
      a.lastLogged = note;
    }
    // 1.1.1 : « Required parameter 'key' is missing » = l'API des succès veut la clé API personnelle (que la personne n'a pas donnée) : le jeton de la session ne suffira jamais.
    // Inutile de réessayer toutes les 30 minutes : une seule ligne dans le journal, puis une pause de 24 h (la page de la communauté donne les succès).
    if (/'?key'? is missing|missing.{0,20}key/i.test(String(note))) {
      a.pausedUntil = this.clock() + 24 * 3600 * 1000;
      a.fails = 0;
      this.log('Succès Steam : l\'API demande une clé API personnelle (Options › Comptes et boutiques › Réglages avancés de Steam) : sans elle, les succès sont lus par la page de la communauté ; l\'API ne sera pas réessayée avant 24 h.');
      return;
    }
    if (a.fails >= 3) {
      a.pausedUntil = this.clock() + 30 * 60 * 1000;
      a.fails = 0;
      a.lastLogged = '';
      this.log('Succès Steam : l\'API refuse plusieurs jeux de suite : les succès sont lus par la page de la communauté pendant 30 minutes, puis l\'API sera réessayée.');
    }
  }

  // Marque des succès lus : heure de lecture, langue, et l'état du jeu à ce moment-là (heures, dernière partie). Au prochain « Synchroniser »,
  // un jeu dont les heures ou la dernière partie ont bougé depuis est relu : c'est là que de nouveaux succès ont pu tomber (0.37).
  // 1.0 : les succès lus par deux méthodes différentes (progression groupée, API, page de la communauté) ne doivent plus se contredire : avant, une méthode qui voyait
  // « 0 sur 18 » (profil privé, jeton refusé…) effaçait les « 18 sur 18 » lus par l'autre, puis la lecture suivante remettait 18 : le chiffre sautait à chaque synchronisation.
  // Règle : une AUTRE méthode ne peut jamais faire baisser un nombre déjà lu (surtout pas jusqu'à 0) ; la même méthode, elle, peut le corriger (des succès remis à zéro
  // dans Steam, par exemple). On garde donc la lecture qui voit le plus, et le journal le dit (une fois par jeu).
  // 1.0 : langue des pages et de l'API Steam (descriptions, genres, noms des succès) : celle d'Omni.
  steamLang() { return this.settings && this.settings.lang && this.settings.lang !== 'fr' ? 'english' : 'french'; }

  _achKeep(src, next, via) {
    const cur = src.achievements;
    if (!cur || !(cur.total > 0) || !(cur.unlocked > 0)) return false;
    if (!cur.via || cur.via === via) return false;   // lecture d'avant la 1.0 (méthode inconnue) : on l'accepte une fois, la méthode est notée ensuite
    const seen = next && next.total > 0 ? Number(next.unlocked) || 0 : 0;
    if (seen >= cur.unlocked) return false;
    this._achKeptLog = this._achKeptLog || new Set();
    const key = src.externalId + '|' + via;
    if (!this._achKeptLog.has(key)) {
      if (this._achKeptLog.size > 500) this._achKeptLog.clear();
      this._achKeptLog.add(key);
      this.log('Succès Steam (jeu ' + src.externalId + ') : ' + via + ' voit ' + seen + ' sur ' + (next && next.total || 0) + ', mais ' + (cur.via || 'une autre lecture') + ' en avait vu ' + cur.unlocked + ' sur ' + cur.total + ' : on garde ' + cur.unlocked + '.');
    }
    return true;
  }
  _achKept(src) {
    const a = src.achievements;
    return { ok: true, achievements: a, message: a.unlocked + ' succès sur ' + a.total + '.' };
  }

  _stampAchievements(src, a, via) {
    if (via) a.via = via;
    a.fetchedAt = this.clock();
    a.lang = this.settings && this.settings.lang && this.settings.lang !== 'fr' ? 'en' : 'fr';   // langue des noms et descriptions de succès : changer de langue fait relire la liste à l'ouverture de la fiche
    a.hoursAt = Number(src.hours) || 0;
    a.lastAt = String(src.lastPlayed || '');
    a.localAt = Number(src.localHours) || 0;
    return a;
  }

  // 0.38.2 : progression des succès de TOUS les jeux Steam de la bibliothèque, en quelques demandes (100 jeux par demande) avec l'API officielle et
  // le jeton de la session. C'est ce que Steam emploie pour sa propre page de succès : elle marche même quand le profil est privé et quand la lecture
  // d'un jeu à la fois est refusée. Ne donne que des nombres (obtenus / total) : la liste détaillée d'un jeu est lue à l'ouverture de sa fiche.
  // Renvoie { ok, asked, got, filled, changed, reread: [{ id, index }] } ; ne lève jamais d'exception.
  async _achievementProgressPass() {
    const out = { ok: false, asked: 0, got: 0, filled: 0, changed: 0, zero: 0, reread: [] };
    try {
      if (!this.steamSession || typeof this.steamSession.cookieTokens !== 'function' || this._progPaused()) return out;
      let steamId = '';
      try { const st = await this.steamSession.status(); if (st && st.loggedIn && /^\d{17}$/.test(String(st.steamId))) steamId = st.steamId; } catch (e) { /* pas connecté */ }
      if (!steamId) return out;
      let tokens = [];
      try { tokens = steam.preferCommunityTokens(await this.steamSession.cookieTokens()).slice(0, 3); } catch (e) { /* pas de jeton lisible */ }
      if (!tokens.length) return out;
      const byApp = new Map();
      this.library.games.forEach(g => g.sources.forEach((src, index) => {
        if (src.launcher !== 'Steam' || !/^\d+$/.test(String(src.externalId || ''))) return;
        const id = String(src.externalId);
        if (!byApp.has(id)) byApp.set(id, []);
        byApp.get(id).push({ g, src, index });
      }));
      const ids = Array.from(byApp.keys());
      if (!ids.length) return out;
      for (let i = 0; i < ids.length; i += steam.PROGRESS_BATCH) {
        if (this.achCancel) break;
        const batch = ids.slice(i, i + steam.PROGRESS_BATCH);
        let r = null;
        let lastErr = null;
        for (const token of tokens) {
          try { r = await steam.fetchAchievementsProgress({ accessToken: token, steamId, appids: batch, fetchImpl: this.fetchImpl, language: this.steamLang() }); break; }
          catch (e) { lastErr = e; if (!(e && (e.status === 400 || e.status === 401 || e.status === 403))) break; }   // un jeton refusé : on essaie le suivant ; autre panne : inutile d'insister
        }
        if (!r) {
          this._progFailed(String(lastErr && lastErr.message || lastErr || 'pas de réponse').replace(/access_token=[^&\s]+/gi, 'access_token=…').slice(0, 160));
          break;
        }
        this._progOk();
        out.ok = true;
        out.asked += r.asked;
        out.got += r.got;
        for (const appid of r.none || []) {
          for (const { src } of byApp.get(appid) || []) {
            const a = src.achievements;
            delete src.achMiss;
            if (!a) { src.achievements = this._stampAchievements(src, { unlocked: 0, total: 0 }, 'progression'); out.zero++; }
            else if (!(a.total > 0)) this._stampAchievements(src, a);
          }
        }
        for (const appid of Object.keys(r.byApp)) {
          const p = r.byApp[appid];
          for (const { g, src, index } of byApp.get(appid) || []) {
            const a = src.achievements;
            // 1.2.15 : la progression compte parfois autrement que la page du jeu (succès cachés) : « changé » seulement si ELLE a changé depuis la dernière fois.
            const seen = src.achProg === p.unlocked + '/' + p.total;
            src.achProg = p.unlocked + '/' + p.total;
            if (!a || !(a.total > 0)) {
              src.achievements = this._stampAchievements(src, { unlocked: p.unlocked, total: p.total, countOnly: true }, 'progression');
              out.filled++;
            } else if (this._achKeep(src, p, 'progression')) {
              // une autre lecture avait vu plus de succès : on la garde (voir _achKeep) ; repères de lecture remis à jour seulement
              this._stampAchievements(src, a);
            } else if (!seen && (a.unlocked !== p.unlocked || a.total !== p.total)) {
              const hadList = !!(a.list && a.list.length);
              if (hadList) out.reread.push({ id: g.id, index, title: g.title });
              src.achievements = this._stampAchievements(src, { unlocked: p.unlocked, total: p.total, countOnly: true }, 'progression');   // l'ancienne liste ne correspond plus : écartée
              out.changed++;
              this._noteAchievements(src, a.unlocked, src.achievements, 'progression', true);
            } else {
              this._stampAchievements(src, a);   // inchangé : relu à l'instant, repères remis à jour
            }
          }
        }
        if (i + steam.PROGRESS_BATCH < ids.length) await this.sleep(Math.min(this.achDelayMs, 400));
      }
      if (out.ok) this.log('Succès Steam : progression lue pour ' + plural(out.asked, 'jeu', 'jeux') + ' (' + out.got + ' avec succès, ' + out.filled + ' nouveau(x), ' + out.changed + ' changé(s)).');
    } catch (e) {
      this.log('Succès Steam : progression impossible (' + clipText(e && e.message || 'erreur') + ').');
    }
    return out;
  }

  // 0.38.2 : « Tester la lecture des succès » (Options > Connexion) : essaie, sur UN jeu, chaque méthode avec chaque jeton de la session et dit en
  // français ce que Steam a répondu. Lecture seule ; ni jeton, ni cookie, ni identifiant de compte dans le rapport (copié dans le journal).
  async achievementsDiagnose(gameId) {
    const lines = [];
    const say = t => { lines.push(t); this.log('Diagnostic succès Steam : ' + t); };
    const out = { ok: true, lines, progress: false, perGame: false, page: false, owned: false };
    const s = this.settings;
    let session = { loggedIn: false, steamId: '' };
    if (this.steamSession) { try { session = await this.steamSession.status(); } catch (e) { /* pas de session */ } }
    const steamId = session.loggedIn && /^\d{17}$/.test(String(session.steamId)) ? session.steamId : (/^\d{17}$/.test(String(s.steamId || '')) ? s.steamId : '');
    say('Connexion à Steam dans Omni : ' + (session.loggedIn ? 'oui' : 'non') + ' ; identifiant renseigné : ' + (steamId ? 'oui' : 'non') + ' ; clé API personnelle : ' + (s.steamApiKey ? 'oui' : 'non') + '.');
    if (!steamId) { say('Résultat : connecte-toi à Steam (page « Connexion ») puis recommence ce test.'); out.ok = false; return out; }
    // Le jeu testé : celui qu'on demande, sinon celui qui a des succès connus et le plus d'heures, sinon le plus joué.
    const cands = [];
    for (const g of this.library.games) g.sources.forEach((src, index) => {
      if (src.launcher === 'Steam' && /^\d+$/.test(String(src.externalId || ''))) cands.push({ g, src, index, hours: Number(src.hours) || 0, ach: !!(src.achievements && src.achievements.total > 0) });
    });
    let pick = gameId ? cands.find(c => c.g.id === gameId) : null;
    if (!pick) pick = cands.filter(c => c.ach).sort((a, b) => b.hours - a.hours)[0] || cands.sort((a, b) => b.hours - a.hours)[0];
    if (!pick) { say('Résultat : aucun jeu Steam dans la bibliothèque : synchronise d\'abord.'); out.ok = false; return out; }
    const appid = String(pick.src.externalId);
    say('Jeu testé : ' + clipText(pick.g.title) + ' (numéro Steam ' + appid + ').');
    let tokens = [];
    if (this.steamSession && typeof this.steamSession.cookieTokens === 'function') { try { tokens = steam.preferCommunityTokens(await this.steamSession.cookieTokens()); } catch (e) { /* aucun */ } }
    const audOf = t => { const a = steam.tokenInfo(t).aud; return a.length ? a.join('+') : 'audience illisible'; };
    say(tokens.length ? tokens.length + ' jeton(s) de connexion : ' + tokens.map(audOf).join(' ; ') + '.' : 'Aucun jeton de connexion valide dans la session (reconnecte-toi à Steam).');
    const dead = cleanTokenDead(s.steamTokenDead);
    if (dead && dead.steamId === steamId) say('Synchronisation : la méthode par jeton a été refusée lors d\'une synchronisation récente ; elle est sautée pendant 24 h (la liste des jeux vient alors de la boutique, sans les heures de jeu), puis retentée.');
    const clean = e => String(e && e.message || e).replace(/access_token=[^&\s]+/gi, 'access_token=…').slice(0, 170);
    for (const token of tokens.slice(0, 4)) {
      const label = 'jeton ' + audOf(token);
      try {
        const games = await steam.fetchOwnedGames({ accessToken: token, steamId, fetchImpl: this.fetchImpl });
        out.owned = true;
        say('Liste des jeux et heures de jeu (API) avec le ' + label + ' : OK, ' + plural(games.length, 'jeu', 'jeux') + ', ' + games.filter(g => g.hours > 0).length + ' avec des heures.');
      } catch (e) { say('Liste des jeux et heures de jeu (API) avec le ' + label + ' : refusée -> ' + clean(e) + (e && e.status ? ' (HTTP ' + e.status + ')' : '')); }
      try {
        const r = await steam.fetchAchievementsProgress({ accessToken: token, steamId, appids: [appid], fetchImpl: this.fetchImpl, language: this.steamLang() });
        const p = r.byApp[appid];
        out.progress = true;
        say('Progression (API) avec le ' + label + ' : OK, ' + (p ? p.unlocked + ' sur ' + p.total + ' succès obtenus.' : 'ce jeu n\'est pas dans la réponse (sans succès, ou non listé).'));
      } catch (e) { say('Progression (API) avec le ' + label + ' : refusée -> ' + clean(e)); }
      try {
        const r = await steam.fetchAchievementsViaToken({ accessToken: token, steamId, appid, fetchImpl: this.fetchImpl, language: this.steamLang() });
        out.perGame = true;
        say('Succès du jeu (API) avec le ' + label + ' : OK, ' + (r.none ? 'ce jeu n\'a pas de succès.' : r.unlocked + ' sur ' + r.total + ' succès obtenus.'));
      } catch (e) { say('Succès du jeu (API) avec le ' + label + ' : refusée -> ' + clean(e)); }
    }
    const keyNow = String(s.steamApiKey || '').trim();
    if (!keyNow) say('Succès du jeu (API) avec ta clé API personnelle : pas de clé indiquée (Options › Comptes et boutiques › Réglages avancés de Steam). C\'est la méthode officielle de Steam pour la liste détaillée des succès.');
    else if (!/^[0-9A-Fa-f]{32}$/.test(keyNow)) say('Succès du jeu (API) avec ta clé API personnelle : la clé indiquée n\'a pas la bonne forme (32 caractères, lettres A-F et chiffres).');
    else {
      try {
        const r = await steam.fetchAchievementsViaKey({ apiKey: keyNow, steamId, appid, fetchImpl: this.fetchImpl, language: this.steamLang() });
        out.perGame = true;
        say('Succès du jeu (API) avec ta clé API personnelle : OK, ' + (r.none ? 'ce jeu n\'a pas de succès.' : r.unlocked + ' sur ' + r.total + ' succès obtenus.'));
      } catch (e) {
        say('Succès du jeu (API) avec ta clé API personnelle : refusée -> ' + clean(e).split(keyNow).join('…') + (e && e.status ? ' (HTTP ' + e.status + ')' : '') + (e && e.privateProfile ? ' : ton profil est privé, mets « Détails des jeux » sur Public' : (e && e.keyRefused ? ' : clé refusée par Steam' : '')));
      }
    }
    try {
      const url = 'https://steamcommunity.com/profiles/' + steamId + '/stats/' + appid + '/?xml=1&l=' + this.steamLang() + '&t=' + this.clock();
      const text = session.loggedIn && this.steamSession && typeof this.steamSession.fetchText === 'function'
        ? (await this.steamSession.fetchText(url, { language: this.steamLang() })).text
        : await (await this.fetchImpl(url, { headers: { 'Accept-Language': this.steamLang() === 'english' ? 'en-US,en;q=0.9' : 'fr-FR,fr;q=0.9', Cookie: 'Steam_Language=' + this.steamLang() } })).text();
      const a = steam.parseSteamAchievements(text);
      const kind = steam.classifyStatsResponse(text);
      if (a) { out.page = true; say('Page de la communauté : OK, ' + a.unlocked + ' sur ' + a.total + ' succès obtenus.'); }
      else say('Page de la communauté : pas de succès lisibles (Steam a répondu : ' + ({ html: 'une page web au lieu des données', private: 'profil privé', nostats: 'jeu sans statistiques', login: 'demande de connexion', empty: 'réponse vide' }[kind] || 'autre chose') + ').');
    } catch (e) { say('Page de la communauté : pas de réponse -> ' + clean(e)); }
    say((out.progress || out.perGame || out.page
      ? 'Résultat : au moins une méthode de lecture des succès fonctionne (' + [out.progress ? 'progression' : '', out.perGame ? 'jeu par jeu' : '', out.page ? 'page de la communauté' : ''].filter(Boolean).join(', ') + ').'
      : 'Résultat : aucune méthode de lecture des succès ne fonctionne pour ce compte. Envoie ce rapport (bouton « Copier le rapport ») pour que le problème soit corrigé.')
      + (out.owned ? ' La liste des jeux avec les heures de jeu se lit.' : ' La liste des jeux avec les heures de jeu ne se lit pas par les jetons : les heures peuvent manquer ou ne pas bouger.'));
    return out;
  }

  _progPaused() { const a = this._progApi; return !!(a && a.pausedUntil && this.clock() < a.pausedUntil); }
  _progOk() { if (this._progApi) { this._progApi.fails = 0; this._progApi.lastLogged = ''; this._progApi.pausedUntil = 0; } }
  _progFailed(note) {
    const a = this._progApi = this._progApi || { fails: 0, pausedUntil: 0, lastLogged: '' };
    a.fails++;
    if (note !== a.lastLogged) { this.log('Succès Steam : la progression (API avec le jeton) n\'a pas répondu -> ' + note + '.'); a.lastLogged = note; }
    if (a.fails >= 2) {
      a.pausedUntil = this.clock() + 30 * 60 * 1000;
      a.fails = 0;
      this.log('Succès Steam : la progression est refusée deux fois de suite : elle sera réessayée dans 30 minutes (les succès sont lus jeu par jeu en attendant).');
    }
  }

  // Une ligne de journal quand le nombre de succès obtenus change (ou à la demande de l'utilisateur) : sans jeton ni identifiant de compte.
  _noteAchievements(src, before, a, route, silent) {
    if (before !== null && before !== a.unlocked) this.log('Succès Steam (jeu ' + src.externalId + ', via ' + route + ') : ' + before + ' -> ' + a.unlocked + ' obtenus sur ' + a.total + '.');
    else if (!silent) this.log('Succès Steam (jeu ' + src.externalId + ', via ' + route + ') : ' + a.unlocked + ' obtenus sur ' + a.total + ' (inchangé).');
  }

  // 0.37 : jeux Steam dont les succès sont à relire, les plus probables d'abord : (1) heures ou dernière partie changées depuis la dernière lecture,
  // (2) jamais lus alors qu'on y a joué, (3) lus avant la 0.37 (pas de repère), (4) lus il y a plus de 7 jours.
  // 0.40.2 : (2) comprend aussi les jeux installés, et (5) TOUS les autres jeux Steam jamais lus (possédés, Steam Famille) : avant, un jeu jamais lancé
  // n'était jamais lu en arrière-plan, et sans connexion Steam dans Omni (pas de lecture groupée) seuls les jeux joués avaient leurs succès (retour d'une testeuse).
  _achievementCandidates() {
    const out = [];
    const nowMs = this.clock();
    const DAY = 24 * 3600 * 1000;
    for (const g of this.library.games) {
      g.sources.forEach((src, index) => {
        if (src.launcher !== 'Steam' || !/^\d+$/.test(String(src.externalId || ''))) return;
        const a = src.achievements;
        const hours = Number(src.hours) || 0;
        const local = Number(src.localHours) || 0;
        const played = hours > 0 || local > 0 || !!src.lastPlayed;
        const age = a && a.fetchedAt ? nowMs - a.fetchedAt : Infinity;
        // 1.2.15 : Steam n'a pas donné ses succès il y a moins d'une semaine et le jeu n'a pas été relancé depuis : pas la peine de redemander.
        const miss = src.achMiss;
        if (miss && nowMs - miss.at < 7 * DAY && miss.hoursAt === hours && miss.lastAt === String(src.lastPlayed || '') && miss.localAt === local) return;
        let prio = 0;
        if (a && a.total === 0) { if (age >= 7 * DAY && played) prio = 4; }   // vérifié « sans succès » : on ne le redemande qu'au bout de 7 jours
        else if (!a) prio = (played || src.installed) ? 2 : 5;
        else if (a.hoursAt === undefined) { if (age > 3600 * 1000) prio = 3; }
        else if (a.hoursAt !== hours || a.lastAt !== String(src.lastPlayed || '') || a.localAt !== local) prio = 1;
        else if (age >= 7 * DAY && (played || src.installed)) prio = 4;   // 0.40.2 : un jeu jamais lancé ne peut pas avoir de nouveau succès : pas de relecture hebdomadaire
        if (prio) out.push({ id: g.id, index, prio, last: String(src.lastPlayed || ''), title: g.title, installed: !!src.installed });
      });
    }
    out.sort((x, y) => x.prio - y.prio || (Number(!!y.installed) - Number(!!x.installed)) || (x.last < y.last ? 1 : x.last > y.last ? -1 : 0));
    return out;
  }
  // Combien de jeux Steam n'ont encore jamais eu leurs succès lus (pour le dire dans le journal : « il en reste »).
  _achievementBacklog() { return this._achievementCandidates().filter(c => c.prio === 5).length; }

  // Sait-on de qui lire les succès ? (identifiant dans les Options, ou connexion Steam faite dans Omni)
  async _achKnowsWho() {
    if (/^\d{17}$/.test(String(this.settings.steamId || ''))) return true;
    if (!this.steamSession) return false;
    try { const st = await this.steamSession.status(); return !!(st && st.loggedIn && /^\d{17}$/.test(String(st.steamId))); } catch (e) { return false; }
  }

  // Relit les succès Steam des jeux qui en ont besoin, un par un et doucement. Un seul passage à la fois ; au plus « limit » jeux par passage
  // (le reste vient aux synchronisations suivantes).
  refreshAchievements(opts) {
    if (this.achJob) return this.achJob;
    const limit = (opts && opts.limit) || 150;
    const job = (async () => {
      const res = { checked: 0, changed: 0, failed: 0, newly: 0, stopped: '' };
      // 0.38.2 : d'abord la progression de tous les jeux d'un coup ; les jeux dont les nombres ont bougé (et qui avaient une liste) sont relus en détail.
      const prog = await this._achievementProgressPass();
      if (prog.ok) { res.progress = { asked: prog.asked, got: prog.got, filled: prog.filled, changed: prog.changed }; res.changed += prog.changed; }
      if (prog.ok && (prog.filled || prog.changed || prog.zero)) { await this.persist(); this.emit('library', { reason: 'achievements' }); }
      const list = this._achievementCandidates();
      for (const x of prog.reread.slice(0, 25)) if (!list.some(c => c.id === x.id && c.index === x.index)) list.unshift({ id: x.id, index: x.index, prio: 1, last: '', title: x.title });
      const waiting = list.length;
      list.splice(limit);
      if (!list.length) return res;
      // 1.1.8 : sans connexion Steam ni identifiant, rien ne peut être lu : on n'essaie pas (avant : 5 échecs puis « Steam ne répond pas », à tort).
      if (!(await this._achKnowsWho())) {
        if (!this._achNoWhoSaid) { this._achNoWhoSaid = true; this.log('Succès Steam : relecture mise de côté : connecte-toi à Steam (page « Connexion ») ou indique ton identifiant Steam dans les Options.'); }
        res.stopped = 'pas connecté à Steam';
        return res;
      }
      this.log('Succès Steam : ' + plural(list.length, 'jeu à relire', 'jeux à relire') + ' (heures ou dernière partie changées, ou jamais lus)' + (waiting > list.length ? ' ; ' + (waiting - list.length) + ' autre(s) aux prochaines synchronisations' : '') + '.');
      let fails = 0;
      let quiet = 0;   // 1.2.15 : jeux de suite pour lesquels Steam répond sans donner les succès
      let someRead = false;
      for (const c of list) {
        if (this.achCancel) { res.stopped = 'annulé'; break; }
        const g = this.library.games.find(x => x.id === c.id);
        const src = g && g.sources[c.index];
        const before = src && src.achievements && src.achievements.total > 0 ? src.achievements.unlocked : 0;
        let r;
        try { r = await this.loadAchievements(c.id, c.index, { silent: true }); } catch (e) { r = { ok: false, message: String(e && e.message || e) }; }
        res.checked++;
        if (r && r.ok) {
          fails = 0; quiet = 0; someRead = true;
          if (src) delete src.achMiss;
          const after = r.achievements.unlocked;
          if (after !== before) { res.changed++; res.newly += Math.max(0, after - before); }
        } else if (r && r.none) { fails = 0; quiet = 0; someRead = true; if (src) delete src.achMiss; }
        else if (r && r.answered && src) {   // 1.2.15 : ce jeu attend une semaine ; les suivants sont lus (avant : les mêmes jeux bloquaient toute la file)
          fails = 0; quiet++;
          res.unread = (res.unread || 0) + 1;
          src.achMiss = { at: this.clock(), hoursAt: Number(src.hours) || 0, lastAt: String(src.lastPlayed || ''), localAt: Number(src.localHours) || 0 };
        } else { fails++; res.failed++; }
        if (fails >= 5) { res.stopped = 'Steam ne répond pas'; break; }
        if (quiet >= 20 && !someRead && !prog.ok) { res.stopped = 'Steam ne donne pas les succès pour l\'instant'; break; }
        if (res.checked % 10 === 0) { await this.persist(); this.emit('library', { reason: 'achievements' }); }
        await this.sleep(this.achDelayMs);
      }
      await this.persist();
      if (res.changed) this.emit('library', { reason: 'achievements' });
      this.log('Succès Steam : ' + res.checked + ' jeu(x) relu(s), ' + res.changed + ' avec des changements (+' + res.newly + ' succès)' + (res.failed ? ', ' + res.failed + ' échec(s)' : '') + (res.unread ? ', ' + res.unread + ' sans succès à lire (nouvel essai dans 7 jours)' : '') + (res.stopped ? ' ; arrêt : ' + res.stopped : '') + '.');
      return res;
    })().catch(e => { this.log('Succès Steam : relecture interrompue : ' + (e && e.message ? e.message : e)); return { checked: 0, changed: 0, failed: 0, newly: 0, stopped: 'erreur' }; })
      .finally(() => { this.achJob = null; });
    this.achJob = job;
    return job;
  }

  // Après une synchronisation : relecture des succès en arrière-plan (sans faire attendre la fin de la synchronisation).
  _queueAchievementRefresh() {
    try { const j = this.refreshAchievements(); if (j && typeof j.catch === 'function') j.catch(() => {}); } catch (e) { /* facultatif */ }
  }

  async removeSource(id, index) {
    const ok = lib.removeSource(this.library, id, index);
    if (ok) await this.persist();
    return { ok };
  }

  // ---------- Lancer / installer / boutique ----------

  // 1.1 (Linux) : un programme de Linux (Heroic, Faugus) lancé avec une liste d'arguments, jamais par un shell.
  // Renvoie true si le programme a été trouvé et lancé ; false s'il est introuvable.
  async _runLinuxApp(name, extraArgs) {
    let found = null;
    try { found = this.linuxApps ? await this.linuxApps.find(name) : null; } catch (e) { this.log(linuxapps.APPS[name].label + ' : recherche du programme impossible (' + (e && e.message ? e.message : e) + ').'); }
    if (!found) return false;
    const args = found.args.concat(extraArgs || []);
    if (this.linuxOutside && await this.linuxOutside.run(found.file, args)) return true;   // 1.2.4 : hors de la bulle de l'AppImage
    await this.spawnDetached(found.file, args, undefined, found.env);
    return true;
  }

  // 1.1 (Linux) : « Installer » / « Mettre à jour » un jeu GOG, Epic ou Amazon = ouvrir Heroic (les launchers officiels n'existent pas sous Linux).
  // 1.1.3 : Heroic est ouvert NORMALEMENT, sans lien « heroic://launch » (dans Heroic 2.22, la fenêtre d'installation ne s'affiche jamais après « Oui »).
  // Le nom du jeu est rendu à l'interface, qui le copie pour la recherche de Heroic (il faut être connecté à la boutique dans Heroic).
  async _launchViaHeroic(g, src, mode) {
    const verb = mode === 'update' ? 'lance sa mise à jour depuis sa fiche' : 'ouvre le jeu et clique sur « Installer »';
    let message = 'Heroic s\'ouvre. Le nom « ' + g.title + ' » est copié : colle-le dans sa recherche (Ctrl + V) puis ' + verb + '.';
    try {
      if (!(await this._runLinuxApp('heroic', []))) {
        await this.openExternal('heroic://ping');   // dernier recours : le système ouvre le programme qui gère les liens « heroic:// »
        this.log('Heroic : programme introuvable, ouverture demandée au système (' + src.launcher + ').');
        message = 'Demande envoyée à Heroic. Le nom « ' + g.title + ' » est copié. S\'il ne s\'ouvre pas, il n\'est pas installé : installe-le (Flatpak ou paquet de ta distribution), puis reclique.';
      }
    } catch (e) {
      return { ok: false, message: 'Heroic n\'a pas pu s\'ouvrir : ' + (e && e.message ? e.message : e) };
    }
    if (mode === 'install') this._watchInstall(g, src);
    return { ok: true, copy: g.title, message };
  }

  // 1.2.13 : un second clic pendant qu'un jeu démarre ne le lance pas une deuxième fois (sous Linux, deux Proton dans le même dossier se
  // gênaient : deux fenêtres d'erreur). Sous Linux, la demande reste « en cours » quelques secondes après le départ, le temps que le jeu apparaisse.
  async launch(id, index, mode, answer) {
    if (mode === 'install' || mode === 'update') return this._launchNow(id, index, mode);
    if ((this.cloudSaves && this.cloudSaves.busy === id) || (this.cloudRestoring && this.cloudRestoring.has(id))) return { ok: false, message: 'Les sauvegardes de ce jeu sont en cours de copie : attends la fin.' };
    const until = this.launching.get(id);
    if (until !== undefined && (until === 0 || this.clock() < until)) {
      const game = this.library.games.find(x => x.id === id);
      return { ok: true, message: '« ' + (game ? game.title : '') + ' » est déjà en train de démarrer.' };
    }
    this.launching.set(id, 0);
    let r = null;
    try {
      const game = this.library.games.find(x => x.id === id);
      const src = game && game.sources && game.sources[index];
      r = src ? await this._launchWithSaves(game, src, index, mode, answer) : await this._launchNow(id, index, mode);   // 2.1.7 : sauvegardes en ligne
      if (r && r.saveChoice) Object.assign(r.saveChoice, { gameId: id, index });
    } finally {
      if (r && r.ok && this.platform === 'linux' && this.linuxGameOut) this.launching.set(id, this.clock() + LAUNCH_HOLD_MS);
      else this.launching.delete(id);
    }
    return r;
  }

  async _launchNow(id, index, mode) {
    const g = this.library.games.find(x => x.id === id);
    const src = g && g.sources[index];
    if (!src) return { ok: false, message: 'Jeu introuvable.' };
    if (this.platform === 'linux' && this.linuxApps && (mode === 'install' || mode === 'update') && linuxapps.viaHeroic(src.launcher)
        && !(mode === 'install' && src.installed) && !(mode === 'update' && !src.installed)) {
      return this._launchViaHeroic(g, src, mode);
    }
    if (this.platform === 'linux' && this.linuxApps && linuxstores.STORES[src.launcher]) {   // 1.2.2
      const r = await this._launchLinuxStore(g, src, mode);
      if (r) return r;
    }
    // 1.1.2 : un jeu installé avec Heroic (Windows) se met à jour dans Heroic.
    if (this.platform === 'win32' && mode === 'update' && src.detectedBy === 'heroic') {
      return (await this.openHeroic([])) ? { ok: true, message: 'Heroic s\'ouvre : lance la mise à jour de « ' + g.title + ' » depuis sa fiche.' } : { ok: false, message: 'Heroic n\'est pas installé sur ce PC.' };
    }
    let cmd = lib.launchCommand(src, mode);
    // 1.2.9 (Linux) : ces liens ouvrent les logiciels Windows des boutiques, qui n'existent pas ici (le bureau demandait « avec quoi ouvrir »).
    // Omni regarde d'abord si Heroic, Lutris ou Faugus connaît le jeu ; sinon il le dit, sans rien ouvrir.
    const storeLink = c => !!c && c.type === 'uri' && WINDOWS_STORE_LINK.test(c.uri);
    if (this.platform === 'linux' && this.linuxDetect && mode !== 'install' && mode !== 'update' && (storeLink(cmd) || (!cmd && src.installed && src.installPath))) {
      if (cmd) {
        await this._syncLinuxLaunchers().catch(e => this.log('Détection Heroic / Lutris / Faugus : ' + (e && e.message ? e.message : e)));
        cmd = lib.launchCommand(src, mode);
      }
      if (!cmd || storeLink(cmd)) {
        const adopted = await this._adoptFromDisk(g, src);   // 1.2.13 : la copie présente sur le disque est reprise par l'outil de la boutique
        if (adopted.ok) cmd = lib.launchCommand(src, mode);
        else if (adopted.message) return { ok: false, message: adopted.message };
        if (storeLink(cmd)) {
          for (const line of ((this.detect && this.detect.linux && this.detect.linux.lines) || []).filter(l => /heroic|legendary|gog|nile/i.test(l)).slice(0, 12)) this.log('Lancement : ' + line.trim());
          return { ok: false, message: '« ' + g.title + ' » n\'a pas été installé par Omni, et ni Heroic, ni Lutris, ni Faugus ne le connaissent pour l\'instant. S\'il est en cours de téléchargement, attends la fin ; sinon lance-le depuis le programme qui l\'a installé.' };
        }
      }
    }
    if (!cmd) {
      return { ok: false, message: mode === 'update'
        ? 'Je ne sais pas ouvrir ' + src.launcher + ' pour la mise à jour : ouvre le launcher toi-même.'
        : mode === 'install'
        ? 'L\'installation depuis l\'application n\'est pas encore disponible pour ' + src.launcher + '. Ouvre le launcher pour l\'installer.'
        : 'Je ne sais pas encore lancer ce jeu depuis ' + src.launcher + '. Indique son fichier .exe dans la fiche du jeu (« Modifier »).' };
    }
    let firstProton = false;
    // 1.2.12 (Linux) : un jeu téléchargé par Omni pendant que Steam était ouvert n'est vu par Steam qu'après un redémarrage : Omni s'en charge.
    if (this.platform === 'linux' && src.steamStale && src.launcher === 'Steam' && mode !== 'install' && mode !== 'update' && this.linuxOutside && this.linuxOutside.closeSteam) {
      const state = await this.linuxOutside.closeSteam().catch(() => 'failed');
      if (state === 'busy') return { ok: false, message: 'Un jeu Steam est encore ouvert : ferme-le, puis reclique sur « Jouer » pour que Steam redémarre.' };
      if (state !== 'closed') return { ok: false, message: 'Steam n\'a pas pu être fermé par Omni : ferme-le complètement, puis reclique sur « Jouer ».' };
      delete src.steamStale;
      try { await this.persist(); } catch (e) { this.log('Enregistrement impossible : ' + (e && e.message ? e.message : e)); }
    }
    if (this.platform === 'linux' && src.protonPending && mode !== 'install' && mode !== 'update') {   // 1.2.2 : choix de Proton en attente (Steam était ouvert)
      try { if (await this._applySteamProton(src) === 'done') await this.persist(); } catch (e) { this.log('Proton : choix non écrit dans Steam (' + (e && e.message ? e.message : e) + ').'); }
    }
    try {
      if (this.platform === 'linux' && this.linuxRun && mode !== 'install' && mode !== 'update' && linuxrun.needsRunner(cmd)) {
        const r = await this._launchOnLinux(g, src, cmd);
        if (!r.ok) return r;
        firstProton = !!r.first;
      } else if (cmd.type === 'uri') {
        const coldExe = mode === 'install' ? COLD_START[src.launcher] : '';
        const cold = !!coldExe && !!this.isProcessRunning && !(await this.isProcessRunning(coldExe).catch(() => true));
        if (cold) {
          await this._startColdLauncher(src.launcher);
          this._followUpUri(cmd.uri, coldExe, src.launcher);
          this._watchInstall(g, src);
          return { ok: true, message: src.launcher + ' démarre : l\'installation lui sera demandée toute seule dès qu\'il est prêt (après sa « Recherche de mises à jour »). Si rien ne se passe, reclique sur « Installer ».' };
        }
        // 1.1.2 : un lien Heroic est donné directement à Heroic (sous Windows, le lien n'est pas toujours enregistré auprès du système).
        if (!(/^heroic:/.test(cmd.uri) && this.platform === 'win32' && await this.openHeroic([cmd.uri]))) await this.openExternal(cmd.uri);
        if (this.linuxOutside && src.launcher === 'Steam' && mode !== 'install' && mode !== 'update') {   // 1.2.4 : de quoi comprendre un jeu qui ne part pas
          this.log('Lancement : « ' + g.title + ' » (Steam, version ' + (src.os === 'linux' ? 'Linux' : src.os === 'windows' ? 'Windows' : 'non notée') + ') · ' + await this.linuxOutside.facts().catch(() => 'dossier de Steam non lu'));
        }
      } else if (cmd.type === 'faugus') {
        const args = linuxapps.faugusArgs(cmd.gameid);
        if (!args.length) return { ok: false, message: 'L\'identifiant Faugus de ce jeu n\'est pas valide : ouvre Faugus Launcher pour le lancer.' };
        if (!(await this._runLinuxApp('faugus', args))) return { ok: false, message: 'Faugus Launcher est introuvable sur cet ordinateur : ouvre-le toi-même pour lancer « ' + g.title + ' ».' };
      } else if (cmd.type === 'legendary') {
        if (!this.epic || !this.epic.legendary || !this.epic.legendary.launch) return { ok: false, message: 'Le lancement par Legendary n\'est pas disponible ici.' };
        const r = await this.epic.legendary.launch(cmd.app);
        if (!r.ok) return { ok: false, message: r.message };
      } else if (cmd.type === 'nile') {
        if (!this.amazon || !this.amazon.nile || !this.amazon.nile.launch) return { ok: false, message: 'Le lancement par Nile n\'est pas disponible ici.' };
        const r = await this.amazon.nile.launch(cmd.app);
        if (!r.ok) return { ok: false, message: r.message };
      } else {
        if (!(await this.fileExists(cmd.exe))) return { ok: false, message: 'Fichier introuvable : ' + cmd.exe };
        if (this.platform === 'linux' && this.linuxRun && /\.sh$/i.test(cmd.exe)) {   // 1.2.2 : jeu GOG en version Linux (« start.sh »)
          await this.linuxRun.spawn(cmd.exe, cmd.args || [], path.dirname(cmd.exe), Object.assign(linuxapps.cleanEnv(this.linuxRun.env), linuxrun.userEnv(src.env)));
        } else await this.spawnDetached(cmd.exe, cmd.args, (await this._gogWorkDir(src, cmd.exe)) || path.dirname(cmd.exe));
      }
    } catch (e) {
      return { ok: false, message: 'Le lancement a échoué : ' + (e && e.message ? e.message : e) };
    }
    if (mode !== 'install' && mode !== 'update') {
      g.lastLaunchedAt = this.now();
      // 1.0 (audit B3) : le jeu est déjà parti. Un disque plein ou un fichier verrouillé ne doit ni annoncer une erreur ni couper le suivi du temps de jeu.
      try { await this.persist(); } catch (e) { this.log('Enregistrement après lancement impossible : ' + (e && e.message ? e.message : e)); }
      this._trackPlaytime(g, src);
      // « tracked » : la fin de la partie sera reconnue (programme ou dossier connus) ; sinon Omni ne se met pas au second plan (il ne saurait pas revenir).
      try { if (this.onLaunched) this.onLaunched(g, src, { tracked: this.trackEntries.has(g.id + '|' + src.launcher) }); } catch (e) { /* un souci d'affichage ne doit pas gêner le lancement */ }
    }
    if (mode === 'install') this._watchInstall(g, src);   // 1.1.2 : la fiche passera à « installé » toute seule
    // 1.1.4 (demandé) : Amazon Games n'a pas de lien vers la fiche : le nom du jeu est copié pour sa recherche.
    if (mode === 'install' && src.launcher === 'Amazon') return { ok: true, copy: g.title, message: 'Amazon Games s\'ouvre et le nom « ' + g.title + ' » est copié : dans « Tous les jeux », colle-le dans la recherche (Ctrl + V), puis clique sur « Installer ».' };
    return { ok: true, message: mode === 'update' ? src.launcher + ' s\'ouvre : lance la mise à jour de « ' + g.title + ' » depuis ses téléchargements.'
      : mode === 'install' ? (src.launcher === 'EA' ? 'L\'application EA s\'ouvre : clique sur « ' + g.title + ' » dans ta bibliothèque, puis sur sa flèche de téléchargement.' : 'Installation demandée à ' + src.launcher + '.')
      : firstProton ? '« ' + g.title + ' » est en cours de lancement. Au premier lancement, Proton est préparé : ça peut prendre quelques minutes.'
      : '« ' + g.title + ' » est en cours de lancement.' };
  }

  // Démarre un launcher fermé comme un double-clic (programme seul, sans lien) ; à défaut, par son lien nu (« amazon-games:// »).
  async _startColdLauncher(launcher) {
    const parts = COLD_START_EXE[launcher];
    const base = this.platform === 'win32' && this.env ? this.env.LOCALAPPDATA : '';
    if (parts && base) {
      const exe = path.win32.join(base, ...parts);
      try {
        if (await this.fileExists(exe)) { await this.spawnDetached(exe, [], path.win32.dirname(exe)); return true; }
      } catch (e) { this.log(launcher + ' : démarrage du programme impossible (' + (e && e.message ? e.message : e) + ').'); }
    }
    const bare = launcher === 'Amazon' ? 'amazon-games://' : '';
    if (bare) await this.openExternal(bare);
    return !!bare;
  }

  // Renvoie une demande (lien du launcher) quand le programme du launcher, démarré à froid, est enfin lancé.
  _followUpUri(uri, exe, launcher) {
    const t = this.followUp;
    const job = (async () => {
      let up = false;
      for (let waited = 0; waited <= t.startWaitMs; waited += t.pollMs) {
        if (await this.isProcessRunning(exe)) { up = true; break; }
        await this.sleep(t.pollMs);
      }
      if (!up) { this.log(launcher + ' : le launcher n\'a pas démarré dans le délai, la demande n\'est pas renvoyée.'); return; }
      await this.sleep(t.settleMs);
      await this.openExternal(uri);
      this.log(launcher + ' : demande d\'installation renvoyée (le launcher venait de démarrer).');
    })().catch(e => this.log(launcher + ' : renvoi de la demande impossible (' + (e && e.message ? e.message : e) + ')'))
      .finally(() => this.followJobs.delete(job));
    this.followJobs.add(job);
    return job;
  }

  // ---------- Parties suivies par Omni ----------
  // Pour tous les jeux lancés depuis l'application (Steam, Epic, GOG, launchers tiers, jeux ajoutés à la main) : Omni regarde (lecture
  // seule : « tasklist » et le chemin du programme) si le programme du jeu tourne. Du démarrage à la fermeture, il compte le temps passé et
  // note la dernière partie ; pendant ce temps le jeu est « en cours » (la manette d'Omni est mise en pause, voir console.js).
  // Le programme est reconnu par le nom de son .exe et/ou par son dossier d'installation (voir core/playsession.js) ; un jeu sans aucun des deux
  // n'est pas suivi (seule la date de lancement est notée).
  // Pour un jeu Steam, le temps mesuré est gardé à part (« localHours ») : Steam a ses propres heures, on affiche la plus grande des deux,
  // sans jamais les additionner (le temps d'une même partie serait compté deux fois).

  runningList() { return Array.from(this.running.values()).map(r => ({ id: r.id, title: r.title, launcher: r.launcher, state: r.state, startedAt: r.startedAt })); }

  _setRunning(g, src, state) {
    const cur = this.running.get(g.id);
    if (cur && cur.state === state) return;
    this.running.set(g.id, { id: g.id, title: g.title, launcher: src.launcher, state, startedAt: cur ? cur.startedAt : this.now(), target: playsession.watchTarget(src) });
    this.emit('game', { running: this.runningList() });
  }

  // 0.39.0 : « Forcer la fermeture » : ferme les programmes du jeu (quand il ne se ferme pas complètement) puis remet le suivi à zéro. Seulement à la
  // demande de la personne (l'interface demande une confirmation) ; sans id : toutes les parties en cours d'Omni.
  async forceCloseGame(gameId) {
    const list = Array.from(this.running.values()).filter(r => !gameId || r.id === gameId);
    if (!list.length) return { ok: false, message: 'Aucun jeu lancé depuis Omni n\'est en cours.' };
    if (!this.killGame) return { ok: false, message: 'La fermeture forcée n\'est pas disponible ici.' };
    let killed = 0;
    let failed = '';
    for (const r of list) {
      try {
        const res = await this.killGame(r.target || null);
        killed += res && res.killed ? res.killed : 0;
        if (res && res.ok === false && res.message) failed = res.message;
      } catch (e) { failed = 'La fermeture a échoué (' + clipText(e && e.message || 'erreur') + ').'; }
      this.log('Jeu : fermeture forcée demandée pour « ' + clipText(r.title) + ' » (' + plural(killed, 'programme fermé', 'programmes fermés') + ').');
    }
    // 2.1.7 : après une fermeture forcée, la partie n'est pas envoyée toute seule (elle a pu être coupée en pleine écriture).
    for (const e of this.trackEntries.values()) if (list.some(r => r.id === e.id)) e.forced = true;
    this.forgetRunning(gameId || '');
    if (failed && !killed) return { ok: false, message: failed, killed };
    return { ok: true, killed, message: killed ? plural(killed, 'programme du jeu fermé', 'programmes du jeu fermés') + '.' : 'Plus rien à fermer : le jeu était déjà arrêté.' };
  }

  // « Le jeu est fermé » : à la main, quand Omni croit encore qu'un jeu tourne (un petit programme du jeu resté ouvert, par exemple).
  // Sans id : toutes les parties en cours. Le temps déjà joué est compté, puis le suivi s'arrête.
  forgetRunning(gameId) {
    // 1.2.13 : « le jeu est fermé » permet de relancer tout de suite (une demande encore en cours, elle, reste protégée).
    for (const [id, until] of Array.from(this.launching)) if (until > 0 && (!gameId || id === gameId)) this.launching.delete(id);
    let n = 0;
    for (const [key, e] of Array.from(this.trackEntries)) {
      if (gameId && e.id !== gameId) continue;
      e.stop = true;
      this.tracking.delete(key);
      this.trackEntries.delete(key);
    }
    for (const r of Array.from(this.running.values())) {
      if (gameId && r.id !== gameId) continue;
      this.running.delete(r.id);
      n++;
    }
    if (n) {
      this.log('Jeu : « le jeu est fermé » demandé à la main (' + n + ' partie' + (n > 1 ? 's' : '') + ' remise' + (n > 1 ? 's' : '') + ' à zéro).');
      this.emit('game', { running: this.runningList() });
    }
    return { ok: true, cleared: n };
  }

  // Apprend le pseudo de comptes Steam qu'on ne connaît pas encore (propriétaires de jeux de la Steam Famille). Une même demande n'est pas
  // refaite avant 6 heures si elle n'a rien donné. Le journal ne contient que des nombres, jamais de pseudo ni de clé.
  async _learnPeople(ids, apiKey) {
    const people = Object.assign({}, this.settings.steamPeople);
    const miss = this._peopleMiss || (this._peopleMiss = new Map());
    const now = this.clock();
    const todo = (ids || []).map(String).filter(id => /^\d{17}$/.test(id) && !people[id] && !(miss.get(id) > now - 6 * 3600 * 1000)).slice(0, 12);
    if (!todo.length) return 0;
    const readText = this.steamSession && typeof this.steamSession.fetchText === 'function' ? (u => this.steamSession.fetchText(u, { language: this.steamLang() })) : undefined;
    const r = await steam.fetchPersonaNames(todo, { fetchImpl: this.fetchImpl, apiKey: apiKey || '', readText });
    let learned = 0;
    for (const id of todo) {
      if (r.names[id]) { people[id] = r.names[id]; learned++; } else miss.set(id, now);
    }
    if (learned) { this.settings.steamPeople = cleanSteamPeople(people); await this.settingsFile.save(); }
    this.log('Steam Famille : ' + learned + ' nom(s) trouvé(s) sur ' + todo.length + ' demandé(s)' + (r.detail ? ' (' + r.detail + ')' : '') + '.');
    return learned;
  }

  _clearRunning(g) {
    if (this.running.delete(g.id)) this.emit('game', { running: this.runningList() });
  }

  async _isRunning(target) {
    // 0.38.2 : pour un jeu Steam, Steam dit lui-même quel jeu tourne (registre sous Windows, environnement des programmes sous Linux) : le repère le plus sûr.
    if (target.appid && this.isSteamAppRunning && await this.isSteamAppRunning(target.appid).catch(() => false)) return true;
    if (target.exe && this.isProcessRunning && await this.isProcessRunning(target.exe)) return true;
    if (target.dir && this.isPathRunning && await this.isPathRunning(target.dir)) return true;
    if (target.posixDir && this.isPathRunning && await this.isPathRunning(target.posixDir)) return true;
    return false;
  }

  _trackPlaytime(g, src) {
    const target = playsession.watchTarget(src);
    const canWatch = !!target && ((target.exe && this.isProcessRunning) || (target.dir && this.isPathRunning) || (target.posixDir && this.isPathRunning) || (target.appid && this.isSteamAppRunning));
    if (!canWatch) {
      // Rien à surveiller : le jeu est tout de même « en cours » un moment (pause de la manette le temps que la fenêtre du jeu apparaisse).
      this._setRunning(g, src, 'starting');
      const t0 = setTimeout(() => this._clearRunning(g), this.track.untrackedGraceMs);
      if (t0 && typeof t0.unref === 'function') t0.unref();
      return null;
    }
    const key = g.id + '|' + src.launcher;
    if (this.tracking.has(key)) return null;
    this.tracking.add(key);
    const entry = { id: g.id, stop: false, hotUntil: 0, saves: this._saveSession(g.id, src) };
    this.trackEntries.set(key, entry);
    this._setRunning(g, src, 'starting');
    const t = this.track;
    const isSteam = src.launcher === 'Steam';
    let seconds = 0;
    let ran = false;   // le jeu a bien démarré (0.37 : pour un jeu Steam, ses succès sont relus peu après sa fermeture)
    let played = 0;    // 1.1.3 : durée de la partie, pour les statistiques
    const flush = async () => {
      if (seconds < t.minSeconds) return false;
      const h = Math.round(((Number(isSteam ? src.localHours : src.hours) || 0) + seconds / 3600) * 100) / 100;
      if (isSteam) { src.localHours = h; src.localLastPlayed = this.now(); } else { src.hours = h; src.lastPlayed = this.now(); }
      seconds = 0;
      await this.persist();
      this.emit('library', { reason: 'playtime' });
      return true;
    };
    const job = (async () => {
      let started = false;
      for (let waited = 0; waited <= t.startWaitMs && !entry.stop; waited += t.startPollMs) {
        if (await this._isRunning(target)) { started = true; break; }
        await this.sleep(t.startPollMs);
      }
      if (entry.stop) return;
      if (!started) {
        this.log('Temps de jeu : « ' + (target.exe || target.dir || target.posixDir || ('jeu Steam ' + target.appid)) + ' » n\'a pas démarré (ou porte un autre nom) : rien n\'est compté.');
        if (this.cloudSaves && src.savePending) this.emit('notice', { message: '« ' + g.title + ' » : Omni n\'a pas vu le jeu se lancer, la partie n\'a pas été envoyée en ligne.', error: true });
        return;
      }
      this._setRunning(g, src, 'running');
      ran = true;
      let misses = 0;
      let polls = 0;
      this._watchGamePids(entry, target);
      while (misses < 2 && !entry.stop) {
        // Les programmes du jeu viennent de disparaître (entry.gone), ou un relevé ne les a pas trouvés : on revérifie vite (2.0.2 : dans tous les cas,
        // et plus seulement quand la personne revenait sur Omni).
        const quick = entry.gone ? Math.min(t.goneMs, t.recheckMs) : (misses || this.clock() < entry.hotUntil) ? t.recheckMs : t.pollMs;
        const waited = await this._trackWait(entry, Math.min(quick, t.pollMs));
        const from = this.clock();
        if (await this._isRunning(target)) { misses = 0; if (!(entry.goneAt >= from)) entry.gone = false; seconds += waited / 1000; played += waited / 1000; } else misses++;
        if (++polls % t.flushEvery === 0) await flush();
      }
      if (!entry.stop) this.log('Temps de jeu : fin de la partie reconnue.');
      entry.done = true;
      await flush();
    })().catch(e => this.log('Temps de jeu : ' + (e && e.message ? e.message : e)))
      .finally(() => {
        entry.done = true;
        // Si « le jeu est fermé » a été demandé puis le jeu relancé, la clé appartient déjà à la nouvelle partie : on n'y touche pas.
        if (this.trackEntries.get(key) === entry) { this.tracking.delete(key); this.trackEntries.delete(key); this._clearRunning(g); }
        this.trackJobs.delete(job);
        if (ran && this.onSession) { try { this.onSession({ title: g.title, launcher: src.launcher, minutes: played / 60 }); } catch (e) { /* facultatif */ } }
        if (ran && isSteam) this._scheduleAchievementsAfterGame(g.id);
        // 2.1.7 : la partie part en ligne, sauf fermeture forcée ou jeu déjà relancé (la nouvelle partie s'en chargera).
        if (ran && !entry.forced && !this.trackEntries.has(key) && entry.saves === this._saveSession(g.id, src)) this._sendSavesAfterGame(g, src);
      });
    this.trackJobs.add(job);
    return job;
  }

  // 2.0.1 (demandé) : Windows : les programmes du jeu sont regardés chaque seconde (sans rien lancer) ; dès qu'ils ont tous disparu, le jeu est
  // revérifié tout de suite. S'ils ne se trouvent pas, le relevé ordinaire continue seul.
  _watchGamePids(entry, target) {
    if (!this.findGamePids || !this.isPidAlive) return;
    const t = this.track;
    (async () => {
      let pids = [];
      let empty = 0;
      while (!entry.stop && !entry.done) {
        if (!pids.length) {
          pids = (await this.findGamePids(target).catch(() => [])) || [];
          // 2.0.2 : on n'abandonne plus (un jeu long à démarrer n'était plus surveillé) : après six essais, on redemande seulement une fois par minute.
          if (!pids.length) { empty++; await this.sleep(empty < 6 ? t.pollMs : t.pollMs * 6); continue; }
          empty = 0;
        }
        await this.sleep(t.pidMs);
        if (entry.stop || entry.done) break;
        pids = pids.filter(p => this.isPidAlive(p));
        if (!pids.length) { entry.gone = true; entry.goneAt = this.clock(); entry.hotUntil = entry.goneAt + t.hotMs; this.log('Temps de jeu : les programmes du jeu se sont fermés, vérification.'); if (entry.wake) entry.wake(true); }
      }
    })().catch(e => this.log('Fin de partie : ' + (e && e.message ? e.message : e)));
  }

  // Attente entre deux relevés d'une partie. checkRunningNow() peut l'écourter : la durée réellement attendue est alors rendue.
  _trackWait(entry, ms) {
    const from = this.clock();
    return new Promise((resolve, reject) => {
      const done = v => { if (entry.wake === wake) entry.wake = null; resolve(v); };
      const wake = now => { const gone = this.clock() - from; if (now === true || gone >= 1500) done(Math.min(ms, Math.max(0, gone))); };   // jamais deux relevés coup sur coup
      entry.wake = wake;
      Promise.resolve(this.sleep(ms)).then(() => done(ms), reject);
    });
  }

  // 1.2.15 : la personne revient sur Omni : les parties en cours sont vérifiées tout de suite (un jeu fermé est reconnu sans attendre).
  checkRunningNow() {
    for (const e of Array.from(this.trackEntries.values())) if (e.wake) e.wake();   // (appelé sans « now » : le délai minimal reste)
  }

  // Steam envoie les succès de la partie quand le jeu se ferme : on les relit un peu après (45 s), sans bloquer quoi que ce soit.
  _scheduleAchievementsAfterGame(gameId) {
    if (!(this.achAfterGameMs >= 0)) return;
    // 0.40.2 : une seconde lecture quelques minutes plus tard (Steam met parfois plus de 45 s à enregistrer les succès de la partie) : les succès s'actualisent mieux.
    const readOnce = async () => {
      try {
        const g = this.library.games.find(x => x.id === gameId);
        const idx = g ? g.sources.findIndex(x => x.launcher === 'Steam' && /^\d+$/.test(String(x.externalId || ''))) : -1;
        if (idx >= 0) await this.loadAchievements(gameId, idx);
      } catch (e) { /* facultatif */ }
    };
    const t = setTimeout(readOnce, this.achAfterGameMs);
    if (t && typeof t.unref === 'function') t.unref();
    if (this.achAfterGameMs > 0) {
      const t2 = setTimeout(readOnce, this.achAfterGameMs + 4 * 60 * 1000);
      if (t2 && typeof t2.unref === 'function') t2.unref();
    }
  }

  // Pour les tests : attend la fin des suivis en cours.
  async idle() { while (this.trackJobs.size || this.followJobs.size || this.achJob) await Promise.all(Array.from(this.trackJobs).concat(Array.from(this.followJobs), this.achJob ? [this.achJob] : [])); }

  // ---------- Place nécessaire avant d'installer ----------

  // 1.0.2 : « precise » (fenêtre Installer) : pour Steam, la taille exacte est demandée à Aurelia (une requête réseau) quand il est connecté.
  async requiredSpace(gameId, index, precise) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src) return { ok: false, bytes: 0 };
    if (src.launcher === 'Steam' && /^\d+$/.test(src.externalId || '')) return this._steamRequiredSpace(src.externalId, !!precise && src.origin !== 'family');
    if (src.launcher === 'Epic' && src.externalId && this.epic && this.epic.legendary && this.epic.legendary.installSize) {
      const key = 'epic:' + src.externalId;
      if (this.sizeCache.has(key)) return this.sizeCache.get(key);
      try {
        if (!(await this.epic.toolReady())) return { ok: false, bytes: 0 };
        if (!(await this.epicStatus()).loggedIn) return { ok: false, bytes: 0 };
        const r = await this.epic.legendary.installSize(src.externalId);
        const out = r && r.installBytes
          ? { ok: true, bytes: r.installBytes, downloadBytes: r.downloadBytes || 0, kind: 'legendary' }
          : { ok: false, bytes: 0 };
        if (out.ok) this.sizeCache.set(key, out);
        return out;
      } catch (e) {
        this.log('Place nécessaire (Epic ' + src.externalId + ') illisible : ' + e.message);
        return { ok: false, bytes: 0 };
      }
    }
    if (src.launcher === 'GOG' && (this.platform === 'win32' || (this.platform === 'linux' && precise)) && /^\d+$/.test(src.externalId || '')) {   // 1.0.1 : taille lue par gogdl (rien n'est téléchargé)
      const r = await this._gogRequiredSpace(src);
      if (r.ok) return r;
    }
    // 0.37 : un jeu d'un autre launcher (GOG, Amazon…) dont la fiche Steam est connue (trouvée par le titre, ou donnée à la main) : l'espace demandé par l'éditeur
    // sur Steam vaut aussi pour sa copie.
    const sid = this.steamAppIdOf(g);
    if (sid) return this._steamRequiredSpace(sid);
    return { ok: false, bytes: 0 };
  }

  async _steamRequiredSpace(appid, precise) {
    if (precise && (this.platform === 'win32' || this.platform === 'linux') && this.steamdl && this.steamdl.aurelia && this.steamdl.aurelia.sizeOf) {
      const build = await this._linuxBuild({ launcher: 'Steam', externalId: appid });
      const k2 = 'aurelia:' + appid + (build ? ':' + build : '');
      if (this.sizeCache.has(k2)) return this.sizeCache.get(k2);
      try {
        if (await this.steamdl.toolReady() && (await this.steamDlStatus()).loggedIn) {
          const r = await this.steamdl.aurelia.sizeOf(appid, build === 'linux' ? 'linux' : '');
          if (r && r.installBytes) {
            const out = { ok: true, bytes: r.installBytes, downloadBytes: r.downloadBytes || 0, kind: 'aurelia' };
            this.sizeCache.set(k2, out);
            return out;
          }
        }
      } catch (e) { this.log('Place nécessaire (Steam ' + appid + ', Aurelia) illisible : ' + (e && e.message ? e.message : e)); }
    }
    const key = 'steam:' + appid;
    if (this.sizeCache.has(key)) return this.sizeCache.get(key);
    let r;
    try {
      r = await steam.fetchStoreRequirements(appid, { fetchImpl: this.fetchImpl });
    } catch (e) {
      this.log('Place nécessaire (Steam ' + appid + ') illisible : ' + e.message);
      return { ok: false, bytes: 0 };
    }
    const out = r.bytes ? { ok: true, bytes: r.bytes, kind: 'editeur' } : { ok: false, bytes: 0 };
    if (r.status === 'ok' || r.status === 'unknown' || r.status === 'missing') this.sizeCache.set(key, out);
    return out;
  }

  // ---------- Téléchargements Steam : lecture seule des manifestes ----------

  async _steamDir() {
    if (this.settings.steamDir) return this.settings.steamDir;
    const now = this.clock();
    if (this.steamDirCache && now - this.steamDirCache.at < 60000) return this.steamDirCache.dir;
    const dir = await steam.findSteamDir(this.steamOpts);
    this.steamDirCache = { dir, at: now };
    return dir;
  }

  async pollSteamDownloads() {
    let items = [];
    try {
      const dir = await this._steamDir();
      if (dir) items = (await steam.readDownloads(dir, this.acfCache)).items;
    } catch (e) {
      this.log('Téléchargements Steam illisibles : ' + e.message);
    }
    const now = this.clock();
    const seen = new Set();
    for (const it of items) {
      seen.add(it.appid);
      const prev = this.dlPrev.get(it.appid);
      let speed = prev ? prev.speed : 0;
      let movedAt = prev ? prev.movedAt : null;
      if (prev && now > prev.at) {
        const delta = it.bytesDone - prev.done;
        if (delta > 0) {
          const inst = delta / ((now - prev.at) / 1000);
          speed = prev.speed > 0 ? Math.round(prev.speed * 0.5 + inst * 0.5) : Math.round(inst);
          movedAt = now;
        } else if (now - (prev.movedAt || 0) >= 10000) {
          speed = 0; // l'avancement n'est pas relevé à chaque instant : on garde le dernier débit quelques secondes seulement
        }
      }
      this.dlPrev.set(it.appid, { done: it.bytesDone, at: now, speed, movedAt });
      const g = this.library.games.find(x => x.sources.some(s => s.launcher === 'Steam' && s.externalId === it.appid));
      it.speed = speed;
      it.state = it.paused ? 'paused' : (speed > 0 || it.running || (movedAt && now - movedAt < 20000) ? 'running' : 'waiting');
      it.etaSeconds = speed > 0 && it.bytesTotal > it.bytesDone ? Math.round((it.bytesTotal - it.bytesDone) / speed) : null;
      it.gameId = g ? g.id : '';
    }
    const gone = Array.from(this.dlPrev.keys()).filter(k => !seen.has(k));
    for (const k of gone) this.dlPrev.delete(k);
    items.sort((a, b) => (a.state === 'running' ? 0 : 1) - (b.state === 'running' ? 0 : 1) || a.name.localeCompare(b.name));
    const next = { items, at: new Date(now).toISOString() };
    const changed = JSON.stringify(next.items) !== JSON.stringify(this.steamDl.items);
    this.steamDl = next;
    if (changed) this.emit('steamdl', next);
    if (this.pendingUninstalls.size) await this._checkSteamUninstalls();
    if (gone.length) await this._steamDownloadsDone(gone);   // 1.1.2 : téléchargement fini : la fiche passe à « installé »
    return next;
  }

  // Après une désinstallation demandée à Steam : quand le jeu n'est plus installé, la bibliothèque est mise à jour.
  async _checkSteamUninstalls() {
    const now = this.clock();
    let installedNow = null;
    try {
      const dir = await this._steamDir();
      if (dir) installedNow = new Set((await steam.readInstalledGames(dir)).games.filter(x => x.installed).map(x => x.appid));
    } catch (e) {
      return;
    }
    if (!installedNow) return;
    let changed = false;
    for (const [appid, since] of Array.from(this.pendingUninstalls.entries())) {
      if (!installedNow.has(appid)) {
        for (const g of this.library.games) {
          for (const src of g.sources) if (src.launcher === 'Steam' && src.externalId === appid && src.installed) { src.installed = false; src.installPath = ''; changed = true; }
        }
        this.pendingUninstalls.delete(appid);
      } else if (now - since > 10 * 60 * 1000) {
        this.pendingUninstalls.delete(appid); // Steam n'a rien désinstallé (annulé ?) : on arrête de surveiller
      }
    }
    if (changed) {
      await this.persist();
      this.emit('library', { reason: 'uninstall' });
    }
  }

  // ---------- Désinstaller ----------

  async uninstall(gameId, index, kind) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src) return { ok: false, message: 'Jeu introuvable.' };
    if (!src.installed) return { ok: false, message: 'Ce jeu n\'est pas installé.' };
    if (kind === 'uninstaller' || kind === 'trash' || kind === 'aurelia') return this._uninstallConfirmed(g, src, kind);   // 1.1.3 : sans le launcher
    if (src.launcher === 'Steam' && /^\d+$/.test(src.externalId || '')) {
      try {
        await this.openExternal('steam://uninstall/' + src.externalId);
      } catch (e) {
        return { ok: false, message: 'Je n\'ai pas pu ouvrir Steam : ' + (e && e.message ? e.message : e) };
      }
      this.pendingUninstalls.set(src.externalId, this.clock());
      return { ok: true, message: 'Steam s\'ouvre pour désinstaller « ' + g.title + ' ». La bibliothèque se met à jour toute seule ensuite.' };
    }
    // 1.1.2 : installé avec Heroic : c'est Heroic qui désinstalle (le launcher officiel ne le connaît pas).
    if (src.detectedBy === 'heroic') {
      let open = false;
      try { open = this.platform === 'linux' ? await this._runLinuxApp('heroic', []) : await this.openHeroic([]); } catch (e) { open = false; }
      return open ? { ok: true, message: 'Heroic s\'ouvre : désinstalle « ' + g.title + ' » depuis sa fiche dans Heroic.' } : { ok: false, message: 'Ce jeu a été installé avec Heroic : ouvre Heroic pour le désinstaller.' };
    }
    if (src.omniInstalled && src.launcher !== 'Epic') return this._uninstallOmni(g, src);   // 1.0.1 : GOG, Amazon installés par Omni
    if (src.launcher === 'Epic' && src.legendaryApp) {
      if (!this.epic || !this.epic.legendary || !this.epic.legendary.uninstall) return { ok: false, message: 'La désinstallation n\'est pas disponible ici.' };
      try {
        await this.epic.legendary.uninstall(src.legendaryApp);
        const still = this.epic.legendary.installed ? await this.epic.legendary.installed() : [];
        if (still.some(x => x.appName === src.legendaryApp)) throw new Error('le jeu est toujours listé par Legendary');
      } catch (e) {
        this.log('Désinstallation Epic échouée (' + src.legendaryApp + ') : ' + e.message + (e.tail ? ' — ' + e.tail : ''));
        return { ok: false, message: 'La désinstallation de « ' + g.title + ' » a échoué (détails dans journal.txt).' };
      }
      src.installed = false;
      src.installPath = '';
      src.legendaryApp = '';
      await this.persist();
      return { ok: true, message: '« ' + g.title + ' » est désinstallé.' };
    }
    if (src.launcher === 'Epic') {
      return { ok: false, message: 'Ce jeu a été installé par le launcher Epic : désinstalle-le depuis la bibliothèque du launcher Epic. La liste se met à jour à la prochaine synchronisation.' };
    }
    return { ok: false, message: 'La désinstallation depuis l\'application n\'est pas disponible pour ' + src.launcher + '.' };
  }

  // Surveillance : toutes les 3 s quand un téléchargement est en cours, sinon toutes les 15 s.
  startDownloadWatch(fastMs, slowMs) {
    const fast = fastMs || 3000;
    const slow = slowMs || 15000;
    this.stopDownloadWatch();
    const tick = async () => {
      await this.pollSteamDownloads();
      if (this.dlTimer === null) return;
      this.dlTimer = setTimeout(tick, this.steamDl.items.length ? fast : slow);
      if (this.dlTimer.unref) this.dlTimer.unref();
    };
    this.dlTimer = setTimeout(tick, 0);
    if (this.dlTimer.unref) this.dlTimer.unref();
  }

  stopDownloadWatch() {
    if (this.dlTimer) clearTimeout(this.dlTimer);
    this.dlTimer = null;
  }

  async openStore(id, index) {
    const g = this.library.games.find(x => x.id === id);
    const src = g && g.sources[index];
    const url = lib.storePage(src);
    if (!url) return { ok: false, message: 'Pas de page boutique connue pour ce jeu.' };
    // La page s'ouvre dans l'onglet « Boutiques » de l'application, sur la boutique du launcher du jeu (Steam, Epic, GOG).
    const shop = shops.SHOPS.find(x => x.launcher === src.launcher && shops.pageAllowed(x.id, url));
    if (shop) return { ok: true, shop: shop.id, url };
    await this.openExternal(url);   // boutique inconnue de l'application : navigateur par défaut, comme avant
    return { ok: true, external: true };
  }

  // ---------- Import CSV (Playnite, GOG Galaxy via exports, tableur...) ----------

  // 1.1.3 : jeux lus dans un autre logiciel (Heroic, GOG Galaxy) : ils sont ajoutés ou rattachés, rien n'est retiré.
  async importGames(list, from) {
    let added = 0, merged = 0;
    const now = this.now();
    for (const g of list || []) {
      const inc = { title: g.title, launcher: g.launcher, externalId: g.externalId || '' };
      if (g.exe) { inc.exe = g.exe; inc.installed = this.fileExists ? !!(await this.fileExists(g.exe)) : false; }
      if (canonicalLauncher(g.launcher) === 'Steam' && inc.externalId) Object.assign(inc, steam.coverUrls(inc.externalId));
      const r = lib.upsert(this.library, inc, now);
      if (!r) continue;
      if (r.created) added++; else merged++;
    }
    await this.persist();
    return { ok: true, added, merged, message: from + ' : ' + plural(added, 'jeu ajouté', 'jeux ajoutés') + ', ' + plural(merged, 'rattaché à un jeu existant', 'rattachés à des jeux existants') + '.' };
  }

  csvPreview(text, fileName) {
    const r = csv.readAny(text);
    if (r.error === 'html') return { ok: false, message: 'Les fichiers HTML ne peuvent pas être lus (c\'est une page, pas une liste). Utilise plutôt l\'export JSON ou CSV.' };
    if (r.error === 'json') return { ok: false, message: 'Ce fichier JSON est illisible. Il est peut-être incomplet : refais l\'export.' };
    if (r.error === 'empty') return { ok: false, message: 'Je n\'ai pas trouvé de liste de jeux dans ce fichier JSON.' };
    if (!r.headers || r.headers.length === 0 || r.rows.length === 0) return { ok: false, message: 'Ce fichier est vide ou illisible.' };
    const mapping = csv.guessMapping(r.headers);
    const token = 'csv' + (++this.csvCounter);
    this.pendingCsv.clear(); // un seul import en attente à la fois
    this.pendingCsv.set(token, r);
    return {
      ok: true, token, fileName: fileName || '', format: r.delimiter === 'json' ? 'JSON' : 'CSV', headers: r.headers, mapping,
      playtimeUnit: mapping.hours ? csv.guessPlaytimeUnit(mapping.hours) : 'seconds',
      total: r.rows.length, sample: r.rows.slice(0, 5)
    };
  }

  async csvCommit(token, mapping, options) {
    const r = this.pendingCsv.get(token);
    if (!r) return { ok: false, message: 'Import expiré : choisis de nouveau le fichier.' };
    if (!mapping || !mapping.title) return { ok: false, message: 'Indique quelle colonne contient le nom des jeux.' };
    const looksLikePath = (t) => /^[A-Za-z]:[\\/]/.test(t) || /^https?:\/\//i.test(t) || /^[^\s]*[\\/][^\s]*\.(png|jpe?g|ico|gif|webp|exe)$/i.test(t);
    const probe = r.rows.slice(0, 60).map(x => String(x[mapping.title] || '').trim()).filter(Boolean);
    if (probe.length && probe.filter(looksLikePath).length > probe.length / 2) {
      return { ok: false, message: 'La colonne « ' + mapping.title + ' » contient des chemins de fichiers, pas des noms de jeux. Choisis une autre colonne pour le nom.' };
    }
    const { games, skipped: unread, hidden } = csv.rowsToGames(r.rows, mapping, options);
    let skipped = unread;   // 1.3.12 (audit B3) : un titre fait seulement de symboles (« ??? ») est compté ici ; avant, il arrêtait tout l'import
    // Un jeu Steam importé avec son numéro : il peut être lancé, installé, et avoir sa pochette.
    for (const g of games) {
      if (canonicalLauncher(g.launcher) === 'Steam' && /^\d+$/.test(g.externalId || '')) Object.assign(g, steam.coverUrls(g.externalId));
    }
    let added = 0;
    let merged = 0;
    const now = this.now();
    for (const g of games) {
      const res = lib.upsert(this.library, g, now);
      if (!res) { skipped++; continue; }
      if (res.created) added++; else merged++;
    }
    this.pendingCsv.delete(token);
    await this.persist();
    return {
      ok: true, added, merged, skipped,
      message: plural(added, 'jeu ajouté', 'jeux ajoutés') + ', ' + plural(merged, 'rattaché à un jeu existant', 'rattachés à des jeux existants') +
        (skipped ? ', ' + plural(skipped, 'ligne ignorée', 'lignes ignorées') : '') +
        (hidden ? ', ' + plural(hidden, 'jeu masqué ignoré', 'jeux masqués ignorés') : '') + '.'
    };
  }
}

// 1.0.1 (test) : installation intégrée Epic / GOG / Amazon (voir core/service-install.js).
Object.assign(Service.prototype, require('./service-install').methods);
Object.assign(Service.prototype, require('./service-heroic').methods);    // 1.1.2 : Heroic sous Windows
Object.assign(Service.prototype, require('./service-steam').methods);
Object.assign(Service.prototype, require('./service-proton').methods);     // 1.2.2 : Proton (Linux)
Object.assign(Service.prototype, require('./service-watch').methods);   // 1.1.2 : mise à jour toute seule après une installation
Object.assign(Service.prototype, require('./service-cloudsaves').methods);   // 2.1.5 : sauvegardes en ligne Epic et GOG
Object.assign(Service.prototype, require('./service-radio').methods);   // 2.1.5 : la radio
Object.assign(Service.prototype, require('./shortcut').methods);        // 1.1.2 : raccourci d'un jeu sur le Bureau
Object.assign(Service.prototype, require('./service-uninstall').methods);   // 1.1.3 : désinstaller sans le launcher
Object.assign(Service.prototype, require('./service-dlc').methods);         // 1.1.3 : DLC possédés / non possédés
Object.assign(Service.prototype, require('./service-sync').methods);        // 1.1.3 : réglages partagés par un dossier
Object.assign(Service.prototype, require('./service-detect').methods);      // 1.1.3 : recherche automatique ou manuelle, par launcher

module.exports = { Service, THEMES, CONSOLE_THEME_IDS, DEFAULT_SETTINGS, cleanThemeExtras, validTheme, validConsoleTheme, cleanSteamPeople };
