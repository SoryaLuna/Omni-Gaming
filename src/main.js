'use strict';
const { app, net, BrowserWindow, WebContentsView, ipcMain, dialog, shell, Menu, session, screen, clipboard, desktopCapturer, Tray, nativeImage, Notification, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const { spawn } = require('child_process');
const winbat = require('./core/winbat');
const gameinfo = require('./core/gameinfo');
const { Extras, msUntilParis } = require('./core/extras');
const { createCrashNotice } = require('./core/crashnotice');

const { Service } = require('./core/service');
const privacy = require('./core/privacy');
const { plainError } = require('./core/plainerror');
const { JsonFile, SplitJsonFile, writeWhole, replaceFile } = require('./core/store');
const { emptyLibrary, LAUNCH_PROTOCOLS, isStoreHost } = require('./core/library');
const { createSteamSession } = require('./steam-session');
const { ToolManager } = require('./core/tools');
const { PythonRuntime } = require('./core/pyruntime');
const { ElectronUpdater } = require('./core/electronupdate');
const epicCore = require('./core/epic');
const disksCore = require('./core/disks');
const diskscan = require('./core/diskscan');
const linuxgames = require('./core/linuxgames');
const linuxapps = require('./core/linuxapps');
const steamquiet = require('./core/steamquiet');   // 1.2.5 : jouer sans voir la fenêtre de Steam
const linuxopen = require('./core/linuxopen');   // 1.2.4 : launchers démarrés hors de la bulle de l'AppImage
const linuxdesktop = require('./core/linuxdesktop');
const kdefront = require('./core/kdefront');
const { createMediaFront } = require('./core/mediafront');
const { createWinFront } = require('./core/winfront');
const { createPadHold } = require('./core/padhold');   // 1.3.13 : la manette reste à Omni après « Select » maintenu
const { createWinMouse } = require('./core/winmouse');
const { createLinuxMouse, detectLayout } = require('./core/linuxmouse');
const { createNixUmu } = require('./core/nixumu');   // 2.0 : NixOS et GLF-OS sans Steam du système
const { createWifiTdls } = require('./core/wifitdls');
const { createMouseAccess } = require('./core/mouseaccess');   // 2.0 : Linux, autoriser la manette à servir de souris
const { createFirewall } = require('./core/firewall');   // 2.0 : ouvrir le pare-feu pour la synchro du téléphone (Linux)   // 1.4.15 : la liaison Wi-Fi directe qui bloque la synchro du téléphone   // 1.4.10 : la manette en souris sous Linux
const { createLauncherInstall } = require('./core/launcherinstall');   // 1.2.6 : launchers manquants
const { createPcSetup } = require('./core/pcsetup/service');   // 1.4.5 : « Premier démarrage du PC » (Windows)
const { createLinuxSetup } = require('./core/pcsetup/linux');   // 1.4.7 : le même, sous Linux (GLF OS, KDE, GNOME)
const { createGameOut } = require('./core/linuxgameout');
const protonCore = require('./core/proton');
const linuxrun = require('./core/linuxrun');
const { CloudSaves, BACKUP_DIR: CLOUD_BACKUP_DIR } = require('./core/cloudsaves');
const { Radio, localHost } = require('./core/radio');
const { createEpicLogin } = require('./epic-login');
const { createWebLogin } = require('./web-login');
const gogCore = require('./core/gog');
const amazonCore = require('./core/amazon');
const steamdlCore = require('./core/steamdl');
const weblibs = require('./core/weblibs');
const scanCore = require('./core/scan');
const shopsCore = require('./core/shops');
const { defaultExec } = require('./core/exec');
const { createCerts } = require('./core/certs');   // 1.3.12 : certificats de l'ordinateur
const { createWebFetch } = require('./core/webfetch');
const flathost = require('./core/flathost');   // 1.2.10 : Flatpak
const { createMediaService } = require('./core/mediaservice');   // 1.3.5 : « Multimédia »
const { createMediaKeys } = require('./core/mediakeys');
const sysupdate = require('./core/sysupdate');   // 1.2.13 : mises à jour du système
const { FlatpakUpdater } = require('./core/flatpakupdate');
// 1.2.10 : dans le Flatpak, une partie de l'ordinateur est cachée : les programmes, les fichiers et les réglages du PC passent par core/flathost.js.
const FLAT = flathost.createHost();   // null partout ailleurs
// 1.2.14 : sur Linux, la façon dont Omni est installé, écrite à côté du numéro de version (page « Mon PC et mises à jour », journal, diagnostic).
const PACK = process.platform !== 'linux' ? '' : FLAT ? 'Flatpak' : process.env.APPIMAGE ? 'AppImage' : '';
const packNote = PACK ? ' (' + PACK + ')' : '';
// 1.3.12 : les demandes Internet d'Omni : mêmes certificats que l'ordinateur (core/certs.js), et un serveur muet ne bloque plus 5 minutes (core/webfetch.js).
let certs = null;
const webFetch = createWebFetch((url, init) => { if (certs) certs.trust(); return fetch(url, init); });
const sysEnv = FLAT ? FLAT.env : process.env;
const sysExec = FLAT ? FLAT.exec : defaultExec;
const sysExists = FLAT ? FLAT.exists : async p => { try { await fsp.access(p); return true; } catch (e) { return false; } };
const sysFs = FLAT ? FLAT.fs : fsp;
const sysListDisks = () => disksCore.listDisks(FLAT ? { readFile: FLAT.mounts, statfs: FLAT.statfs, exec: FLAT.exec, home: FLAT.home,
  realpath: async p => (await FLAT.exec('realpath', ['-e', '--', p])).stdout.replace(/\n$/, '') } : undefined);
const sysSteamRunning = () => (FLAT ? FLAT.running('steam') : protonCore.steamRunning({ fs: fsp }));
// Ouvrir un dossier ou un fichier. Flatpak : c'est l'ordinateur qui l'ouvre (le bac à sable ne sait pas toujours le faire). Rend '' ou le texte de l'erreur.
const openPath = file => (FLAT ? FLAT.spawnDetached('xdg-open', [file]).then(() => '', e => String((e && e.message) || e)) : shell.openPath(file));
const procOpts = () => (FLAT ? { fs: FLAT.procFs(), kill: FLAT.kill } : undefined);
// Electron ne sait pas se relancer seul dans le bac à sable : c'est l'ordinateur qui rouvre Omni, un instant plus tard.
function relaunchSelf(opts) {
  if (FLAT) FLAT.relaunch((opts && opts.args) || []);
  else app.relaunch(opts);
}
const batteryCore = require('./core/battery');
const { AppUpdater } = require('./core/appupdate');
const { ExeUpdater } = require('./core/exeupdate');
const autostart = require('./core/autostart');
const stablelink = require('./core/stablelink');
const desktopentry = require('./core/desktopentry');
const capturesCore = require('./core/captures');   // 1.1.3
const importsCore = require('./core/imports');
const steamshortcut = require('./core/steamshortcut');
const updateSchedule = require('./core/updateschedule');
const procwatch = require('./core/procwatch');
const { createShopView, browserAgent, chatKeptOpen, webLink } = require('./shop-view');
const { createTrayMode } = require('./tray');
const { createNotices } = require('./core/notices');
const { createSessionKeeper, targetsFor } = require('./core/sessionkeeper');
const uiscale = require('./core/uiscale');
const cookiesCore = require('./core/cookies');
const palette = require('./shared/palette');
const journalCore = require('./core/journal');   // 1.1.1 : journal lisible
const oldfolders = require('./core/oldfolders');
const steamfriends = require('./core/steamfriends');
const safestart = require('./core/safestart');
const datadir = require('./core/datadir');
const datamove = require('./core/datamove');
const gamewindow = require('./core/gamewindow');
const windowstate = require('./core/windowstate');
const nouveautes = require('./core/nouveautes');
const i18n = require('./shared/i18n');   // 1.0 : langues (menu de la zone de notification, boîtes de dialogue)
i18n.register('en-US', require('./shared/lang-en'));
const savesCore = require('./core/saves/manager');
const logtail = require('./core/logtail');
const power = require('./core/power');
const shortcut = require('./core/shortcut');       // 1.1.2 : raccourci d'un jeu sur le Bureau
const selfmanage = require('./core/selfmanage');   // 1.1.3 : remise à zéro, désinstallation, réinstallation d'Omni
const zipshortcut = require('./core/zipshortcut');   // 1.1.7 : raccourci et icône de la version zip sous Windows
const roue = require('./core/roue');               // 1.1.2 : la « Roue des choix »
const cardbox = require('./core/cardbox');         // 1.3.3 : la collection de cartes
const phonesync = require('./core/phonesync');     // 1.4.1 : « Omni sur Android »
const phonewheels = require('./core/phonewheels');   // 1.4.2 : les roues créées sur le téléphone
const { createLectureHost } = require('./lecture/host');   // 1.4.5 : la page « Lecture »
const { createBookShare } = require('./core/bookshare');   // 2.0.1 : les livres vers le téléphone et depuis le téléphone
const mediafiles = require('./core/mediafiles');
const phonechoice = require('./core/phonechoice');
const setupFile = require('./core/pcsetup/setupfile');   // 2.0.1 : les choix gardés sur le téléphone
const roucards = require('./core/roucards');
const shortcuticon = require('./core/shortcuticon');
const nextstart = require('./core/nextstart');
const screensCore = require('./core/screens');
const primaryCore = require('./core/primary');   // 1.1.2 : écran principal qui suit la console
let checkPrimary = () => {};

// Redémarrage « puis mode console (ou bureau) » : Windows (RunOnce) ou le démarrage automatique de Linux rouvre Omni avec un drapeau (voir core/power.js).
// 0.40.3 : le mode du prochain démarrage peut aussi venir d'un petit fichier daté (core/nextstart.js), lu puis effacé à chaque lancement.
let START_MODE = power.modeFromArgv(process.argv);   // '' | 'console' | 'bureau'
let nextStartDir = '';
// Mode demandé par le dernier arrêt (drapeau ou fichier daté) ; le fichier est effacé dans tous les cas.
function takeNextStart(argv) {
  const fromFlag = power.modeFromArgv(argv);
  let fromFile = null;
  try { fromFile = nextStartDir ? nextstart.take(nextStartDir, Date.now(), fs) : null; } catch (e) { fromFile = null; }
  return fromFlag || (fromFile ? fromFile.mode : '');
}
// Linux : le fichier de démarrage « une seule fois » est retiré dès qu'Omni démarre (il a rempli son rôle).
function removeOnceEntry() {
  if (process.platform !== 'linux') return;
  try {
    const f = power.onceFilePath({ env: sysEnv, home: os.homedir() });
    if (f && fs.existsSync(f)) { fs.unlinkSync(f); log('Prochain démarrage : fichier de démarrage unique retiré.'); }
  } catch (e) { /* sans gravité */ }
}
// Mode console demandé par un redémarrage : Omni doit se montrer devant, quelques secondes (Windows peut le laisser derrière la session qui s'ouvre).
function bringToFront() {
  if (!win || win.isDestroyed()) return;
  try {
    win.show();
    if (process.platform === 'win32') {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.focus();
      setTimeout(() => { try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); } catch (e) { /* fenêtre fermée */ } }, 5000);
    } else win.focus();   // Linux : au mieux (Wayland peut refuser de donner le focus)
  } catch (e) { /* sans gravité */ }
}

const HELP_LINKS = [
  'https://steamcommunity.com/dev/apikey',
  'https://steamcommunity.com/my/edit/settings?snapshot_privacy',
  'https://www.pcgamingwiki.com/',
  'https://github.com/mtkennerly/ludusavi-manifest',
  'https://github.com/SoryaLuna/Omni',
  'https://github.com/SoryaLuna/Omni/issues',
  'https://itch.io/login',                          // 1.1.1 : connexion à itch.io, puis la page des clés API (le bouton « Ouvrir mes clés API » était refusé : il n'était pas dans cette liste)
  'https://itch.io/user/settings/api-keys',
  'https://creativecommons.org/licenses/by-nc-sa/3.0/deed.fr'   // 1.1.1 : lien de la licence affiché dans Options (il était refusé lui aussi)
];
const MAX_CSV_BYTES = 30 * 1024 * 1024;

// Dossier des données : on garde l'ancien (« Ma Ludotheque ») s'il existe, pour ne rien perdre au changement de nom (voir core/datadir.js).
// À faire avant tout accès à ce dossier, y compris le verrou d'instance unique.
try {
  if (typeof app.setPath === 'function') {
    const there = p => { try { return fs.existsSync(p); } catch (e) { return false; } };
    let dir = datadir.pickUserDataDir(app.getPath('appData'), there);
    if (FLAT) {
      // Flatpak : les données d'Omni en AppImage sont reprises (mêmes jeux, mêmes connexions) ; sinon elles restent dans le dossier du Flatpak.
      // Le choix est fait une fois puis gardé (core/datadir.js).
      dir = datadir.pickFlatpakDir(dir, datadir.pickUserDataDir(sysEnv.XDG_CONFIG_HOME || path.join(FLAT.home, '.config'), there), fs);
    }
    app.setPath('userData', dir);
  }
} catch (e) { /* on garde le dossier par défaut d'Electron */ }
// Flatpak : « Bureau », « Documents » et « Téléchargements » sont ceux de la personne (le bac à sable ne les connaît pas toujours).
if (FLAT) for (const [name, dir] of Object.entries(FLAT.userDirs())) { try { app.setPath(name, dir); } catch (e) { /* dossier absent */ } }
// 1.1.2 : la « Roue des choix » a son propre protocole (page isolée du reste d'Omni). À déclarer AVANT le démarrage d'Electron.
try {
  if (protocol && typeof protocol.registerSchemesAsPrivileged === 'function') protocol.registerSchemesAsPrivileged([{ scheme: roue.SCHEME, privileges: { standard: true, secure: true } }, { scheme: 'omni-livre', privileges: { standard: true, secure: true, supportFetchAPI: true } }, { scheme: 'omni-media', privileges: { standard: true, secure: true, stream: true } }, { scheme: 'omni-radio', privileges: { standard: true, secure: true, stream: true } }]);
} catch (e) { /* la roue affichera un message */ }
// Sert les seuls fichiers de la roue (liste fermée, voir core/roue.js).
function serveRoue() {
  if (!protocol || typeof protocol.handle !== 'function') return;
  try {
    protocol.handle(roue.SCHEME, async (request) => {
      const found = roue.resolve(request.url, __dirname);
      if (!found) return new Response('', { status: 404 });
      try { return new Response(await fsp.readFile(found.file), { headers: { 'content-type': found.type, 'x-content-type-options': 'nosniff' } }); }
      catch (e) { return new Response('', { status: 404 }); }
    });
  } catch (e) { log('Roue des choix : protocole impossible : ' + (e && e.message ? e.message : e)); }
}
// 2.0.1 : la musique et les vidéos de « Mes fichiers » (seuls les fichiers ajoutés à la liste sont servis, voir core/mediafiles.js).
function serveMediaFiles(media) {
  if (!protocol || typeof protocol.handle !== 'function') return;
  try {
    protocol.handle('omni-media', request => {
      const r = mediafiles.serve(media, request.url, request.headers.get('range'));
      return new Response(r.stream ? require('stream').Readable.toWeb(r.stream) : null, { status: r.status, headers: r.headers });
    });
  } catch (e) { log('Mes fichiers : protocole impossible : ' + (e && e.message ? e.message : e)); }
}
// 2.1.5 : le son des radios. La page demande « omni-radio://station/<identifiant> » : seul le programme principal connaît l'adresse du flux (core/radio.js).
function serveRadio(radio) {
  if (!protocol || typeof protocol.handle !== 'function') return;
  try {
    protocol.handle('omni-radio', request => {
      let id = '';
      try { id = new URL(request.url).pathname.replace(/^\//, ''); } catch (e) { /* adresse refusée */ }
      return radio.stream(id, request);
    });
  } catch (e) { log('Radio : protocole impossible : ' + (e && e.message ? e.message : e)); }
}
// Dossier « Documents » de l'utilisateur (null s'il est introuvable) : voir core/datamove.js.
function safeDocumentsDir() {
  try { return app.getPath('documents') || null; } catch (e) { return null; }
}
// Synchronisation verticale désactivée (réglage avancé, désactivé par défaut) : doit être lue AVANT le démarrage d'Electron, d'où la lecture directe
// du fichier. À essayer si la fluidité change d'un lancement à l'autre avec plusieurs écrans de fréquences différentes.
// (0.30 : l'ancien réglage « Fluidité maximale » est supprimé : il ne servait à rien, le moteur tourne déjà à la cadence que Windows lui donne.)
let vsyncOff = false;
try {
  const rs = JSON.parse(fs.readFileSync(path.join(datamove.peekDataDir({ documentsDir: safeDocumentsDir(), oldDir: path.join(app.getPath('userData'), 'donnees') }), 'reglages.json'), 'utf8'));
  vsyncOff = !!(rs && rs.vsyncOff === true);
  if (vsyncOff && app.commandLine && typeof app.commandLine.appendSwitch === 'function') app.commandLine.appendSwitch('disable-gpu-vsync');
} catch (e) { /* pas encore de réglages : réglage par défaut */ }
// Identité de l'application pour Windows (regroupement dans la barre des tâches, raccourci de l'installateur).
// Agent de navigateur global, réglé AVANT que la moindre page existe. Les cadres d'une autre origine (c'est là que tourne la vérification « Cloudflare »
// de GOG…) prennent leur agent ICI, et non dans celui de la session : sans cela la page se disait « Chrome » pendant que son cadre de vérification
// montrait encore « Electron » et le nom d'Omni, et la vérification tournait en boucle (cause mesurée et décrite par d'autres projets Electron).
try { if (typeof app.userAgentFallback === 'string' && app.userAgentFallback) app.userAgentFallback = browserAgent(app.userAgentFallback); } catch (e) { /* agent par défaut */ }
try { if (process.platform === 'win32' && typeof app.setAppUserModelId === 'function') app.setAppUserModelId('fr.omnigaming.app'); } catch (e) { /* sans importance */ }
// 1.1.7 : version zip (Demarrer.bat) : nom et identifiant propres, pour que son raccourci et son icône ne se mélangent pas avec la version installée.
const ZIP_WIN = process.platform === 'win32' && app.isPackaged === false;
const EXE_WIN = process.platform === 'win32' && app.isPackaged === true;   // 1.1.8 : la version installée
// Le logo d'Omni en vrai fichier .ico : à côté du programme installé (voir « extraResources » dans package.json), dans src sinon.
function winIconFile() {
  if (!app.isPackaged) return path.join(__dirname, 'assets', 'icon.ico');
  const f = path.join(process.resourcesPath || '', 'omni-icon.ico');
  try { return fs.existsSync(f) ? f : ''; } catch (e) { return ''; }
}
try {
  if (ZIP_WIN) {
    if (typeof app.setName === 'function') {
      app.setPath('userData', app.getPath('userData'));   // le dossier des données est figé avant de changer de nom
      app.setName(zipshortcut.ZIP.name);
    }
    if (typeof app.setAppUserModelId === 'function') app.setAppUserModelId(zipshortcut.ZIP.appId);
    if (typeof app.setToastActivatorCLSID === 'function') app.setToastActivatorCLSID(zipshortcut.ZIP.clsid);
  }
  if (EXE_WIN && typeof app.setToastActivatorCLSID === 'function') app.setToastActivatorCLSID(zipshortcut.INSTALLED.clsid);
} catch (e) { /* au pire : l'ancienne icône */ }
// Linux (0.38) : nom du fichier .desktop d'Omni ; la barre des tâches (KDE, GNOME…) s'en sert pour relier la fenêtre à son icône et à son épinglage.
try {
  if (process.platform === 'linux' && typeof app.setDesktopName === 'function') {
    if (FLAT) app.setDesktopName(FLAT.id + '.desktop');   // Flatpak : le raccourci porte l'identifiant de l'application
    else app.setDesktopName(desktopentry.DESKTOP_NAME);
  }
} catch (e) { /* sans importance */ }

let win = null;
let service = null;
let shopView = null;
let sessionKeeper = null;
let adBlocked = 0;   // nombre de publicités et traqueurs refusés depuis le démarrage
let tools = null;
let electronUpdater = null;
let appUpdater = null;
let exeUpdater = null;   // version installée avec l'installateur .exe : mise à jour par GitHub (voir core/exeupdate.js)
let gameWindow = null;
let saves = null;     // sauvegardes de jeux (voir core/saves/)
let extras = null;    // 1.1.3 : « Pour toi » (voir core/extras.js)
let cardStore = null; // 1.3.3 : la collection de cartes (voir core/cardbox.js)
let phoneServer = null; // 1.4.1 : ouvert seulement pendant que la fenêtre « Téléphone » est affichée
let phonePort = 0;      // 2.0 : le port du dernier QR code (pour le pare-feu)
let logFile = null;
let lectureHost = null;   // 1.4.5 : la page « Lecture »
let uiMode = 'bureau';   // 'bureau' ou 'console' (plein écran, grande interface)
// Méthode de mise à l'échelle de cette version (A ou B) : une lettre dans assets/scale-method.txt (voir core/uiscale.js).
// 0.40 : le fichier est dans le dossier « assets » ; l'ancien emplacement (racine) reste lu si le nouveau manque (installation mise à jour par-dessus).
const SCALE_METHOD = (() => {
  for (const rel of [['assets', 'scale-method.txt'], ['scale-method.txt']]) {
    try { return uiscale.parseMethod(fs.readFileSync(path.join(__dirname, '..', ...rel), 'utf8')); } catch (e) { /* on essaie l'autre emplacement */ }
  }
  return 'B';
})();
let uiZoom = 1;          // zoom appliqué à l'interface (voir core/uiscale.js)

let journalWriter = null;
function log(message) {
  try {
    if (!logFile) return;
    // 1.1.1 : journal lisible (heure locale, un titre par jour, résumé du jour) : voir core/journal.js.
    if (!journalWriter || journalWriter.file !== logFile) { journalWriter = journalCore.createWriter({ fs, file: logFile }); journalWriter.file = logFile; }
    journalWriter.write(privacy.maskUser(message));   // 1.1.10 (audit S5) : pas de nom d'utilisateur dans les chemins
  } catch (e) { /* le journal ne doit jamais faire planter l'application */ }
}

// Clés d'accès (passkeys) : dans les fenêtres de connexion et les boutiques, un script lancé avant la page dit aux sites que
// les clés d'accès ne sont pas disponibles (voir passkey-preload.js). Réglable dans Options (blockPasskeys, activé par défaut).
const PASSKEY_PRELOAD = path.join(__dirname, 'passkey-preload.js');
const PASSKEY_EXEMPT = new RegExp('[\\\\/]Partitions[\\\\/]shop-(' + shopsCore.UNTOUCHED.join('|') + ')$', 'i');
const passkeySessions = new Map();   // session -> identifiant du script enregistré ('' = non bloqué)
function applyPasskeyPolicy(ses) {
  try {
    if (!ses || ses === session.defaultSession) return;   // la fenêtre de l'application elle-même n'est pas concernée
    // Ubisoft, Rockstar, GOG, Instant Gaming (shops.UNTOUCHED) : leurs protections anti-robots n'aiment pas les pages retouchées.
    if (PASSKEY_EXEMPT.test(String(ses.storagePath || ''))) return;
    const block = !service || service.settings.blockPasskeys !== false;
    const cur = passkeySessions.get(ses) || '';
    if (block && !cur) {
      const id = typeof ses.registerPreloadScript === 'function' ? ses.registerPreloadScript({ type: 'frame', filePath: PASSKEY_PRELOAD }) : '';
      passkeySessions.set(ses, id || '');
      if (!id) log('Clés d\'accès : cette version d\'Electron ne permet pas de les bloquer.');
    } else if (!block && cur) {
      if (typeof ses.unregisterPreloadScript === 'function') ses.unregisterPreloadScript(cur);
      passkeySessions.set(ses, '');
    } else if (!passkeySessions.has(ses)) {
      passkeySessions.set(ses, '');
    }
  } catch (e) { log('Clés d\'accès : réglage impossible (' + (e && e.message ? e.message : e) + ')'); }
}
const reapplyPasskeyPolicy = () => { for (const ses of Array.from(passkeySessions.keys())) applyPasskeyPolicy(ses); };

// Sessions de connexion et de boutiques : les cookies « de session » sont rendus durables (voir core/cookies.js), sinon Steam, Battle.net…
// demandent de se reconnecter à chaque démarrage. Chaque session n'est surveillée qu'une fois.
const cookieSessions = new WeakSet();
function keepLogins(ses) {
  try {
    if (!ses || ses === session.defaultSession || cookieSessions.has(ses)) return;
    if (typeof ses.isPersistent === 'function' && !ses.isPersistent()) return;
    cookieSessions.add(ses);
    cookiesCore.keepSessionCookies(ses, { log });
  } catch (e) { log('Sessions : surveillance impossible (' + (e && e.message ? e.message : e) + ')'); }
}
// Instant Gaming : le script qui cache l'avis « Votre lien d'affiliation est correct… » est lancé avant chaque page de cette session seulement
// (voir ig-notice-preload.js). Le lien partenaire n'est pas touché.
const IG_NOTICE_PRELOAD = path.join(__dirname, 'ig-notice-preload.js');
const IG_SESSION = /[\\/]Partitions[\\/]shop-instant$/i;
const noticeSessions = new WeakSet();
function applyNoticeGuard(ses) {
  try {
    if (!ses || ses === session.defaultSession || noticeSessions.has(ses)) return;
    if (!IG_SESSION.test(String(ses.storagePath || ''))) return;
    noticeSessions.add(ses);
    if (typeof ses.registerPreloadScript === 'function') ses.registerPreloadScript({ type: 'frame', filePath: IG_NOTICE_PRELOAD });
  } catch (e) { log('Instant Gaming : l\'avis du lien partenaire ne peut pas être masqué (' + (e && e.message ? e.message : e) + ')'); }
}

// Compte rendu de la page d'Instant Gaming (balise et classes de ce qui a été caché, défilement rétabli) → journal. Seulement depuis ce site, texte
// court, 12 lignes au plus par lancement ; jamais le contenu de la page.
let igNotes = 0;
ipcMain.on('omni:ig-notice', (event, text) => {
  try {
    if (igNotes >= 12 || typeof text !== 'string') return;
    const url = String((event.senderFrame && event.senderFrame.url) || '');
    if (!/^https:\/\/([a-z0-9-]+\.)*instant-gaming\.com(\/|$)/i.test(url)) return;
    igNotes++;
    log('Instant Gaming : ' + text.replace(/[^\p{L}\p{N} #._:,()'+-]/gu, '?').slice(0, 200));
  } catch (e) { /* sans gravité */ }
});

// 1.4.11 (audit) : aucune page web n'a de permission par défaut (micro, position, ouvrir un autre programme comme Steam…). Sans cette règle, Electron dit oui à tout
// dans les fenêtres cachées qui gardent les connexions. Les pages qui ont droit à quelque chose (Discord, plein écran…) posent ensuite leur propre règle.
function denyByDefault(ses) {
  try { ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); } catch (e) { log('Permissions des pages : ' + (e && e.message ? e.message : e)); }
}
const onSessionCreated = ses => { denyByDefault(ses); applyPasskeyPolicy(ses); applyNoticeGuard(ses); keepLogins(ses); };

// 1.0 (audit B4) : une erreur inattendue reste dans le journal, et l'utilisateur en est maintenant averti (une seule fois par tranche de 10 minutes, 3 fois
// au plus par lancement) avec le choix de redémarrer. « crashRestart » est branché plus bas, quand le redémarrage est prêt.
const crashNotice = createCrashNotice();
let crashRestart = null;
process.on('uncaughtException', e => {
  log('Erreur : ' + (e && e.stack ? e.stack : e));
  try {
    if (!app.isReady() || !crashNotice.shouldNotify()) return;
    const restart = typeof crashRestart === 'function' ? crashRestart : null;
    const buttons = restart ? [i18n.tr('Continuer'), i18n.tr('Redémarrer Omni')] : [i18n.tr('Continuer')];
    dialog.showMessageBox({
      type: 'warning', title: 'Omni', buttons, defaultId: 0, cancelId: 0, noLink: true,
      message: i18n.tr('Une erreur inattendue est survenue.'),
      detail: i18n.tr('Omni peut continuer. Si quelque chose ne répond plus, redémarre-le. Les détails sont dans le journal (Options › Mon PC et mises à jour › Voir le journal ; en mode console : page Système).')
    }).then(r => { if (restart && r && r.response === 1) restart(); }).catch(() => {});
  } catch (e2) { /* l'avertissement ne doit jamais provoquer une autre erreur */ }
});
process.on('unhandledRejection', e => log('Promesse rejetée : ' + (e && e.stack ? e.stack : e)));

// ----- Zone de notification (0.34) : la croix réduit Omni près de l'horloge (voir tray.js) -----
// 1.2.1 : sous Linux, seulement si le bureau sait afficher l'icône (réponse connue peu après le démarrage).
let linuxTrayOk = false;
const linuxTrayCheck = process.platform === 'linux'
  ? linuxdesktop.trayHost({ env: sysEnv, exec: sysExec }).then(ok => { linuxTrayOk = ok === true; }).catch(() => {})
  : Promise.resolve();
// 2.1.1 : les avis du système envoyés par Omni (sous Linux, retirés quand on revient sur Omni, voir core/notices.js).
const notices = createNotices({ platform: process.platform, isFocused: () => !!win && !win.isDestroyed() && win.isFocused() });
const trayMode = createTrayMode({
  showNotice: n => notices.show(n),
  trayHost: () => linuxTrayOk,
  tr: (x) => i18n.tr(x),   // 1.0 : menu et bulle dans la langue choisie
  app, Tray, Menu, nativeImage, Notification, log, platform: process.platform,
  iconPath: path.join(__dirname, 'assets', 'icon.png'),
  getWin: () => win, getSettings: () => (service ? service.settings : null), getUiMode: () => uiMode,
  saveSettings: p => service.saveSettings(p)
});

// 0.39 : après une mise à jour (Linux : l'AppImage est remplacée puis relancée AVANT que l'ancienne Omni ait fini de se fermer ; Windows : installateur silencieux),
// la nouvelle Omni démarre pendant que l'ancienne tient encore le verrou « une seule fenêtre ». Avant, elle se fermait aussitôt et Omni ne revenait pas.
// Ce lancement-là attend donc que l'ancienne Omni ait fini (15 s au plus) ; un lancement normal en double se ferme tout de suite, comme avant.
const isUpdateRelaunch = () => process.env.APPIMAGE_SILENT_INSTALL === 'true' || process.argv.includes('--force-run') || process.argv.includes('--updated') || process.env.OMNI_RELAUNCH === '1';
function waitForInstanceLock(maxMs) {
  return new Promise(resolve => {
    const until = Date.now() + maxMs;
    const tick = () => {
      if (app.requestSingleInstanceLock()) return resolve(true);
      if (Date.now() >= until) return resolve(false);
      setTimeout(tick, 250);
    };
    setTimeout(tick, 250);
  });
}
// La première image lisible parmi des adresses (jaquette choisie, puis celles des launchers).
const fetchImage = async (u) => {
  if (u.startsWith('data:')) return Buffer.from(u.slice(u.indexOf(',') + 1), 'base64');
  const r = await net.fetch(u, { signal: AbortSignal.timeout(8000) });
  if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) return null;
  const b = Buffer.from(await r.arrayBuffer());
  return b.length && b.length <= roucards.MAX_IMAGE ? b : null;
};
const coverCache = new Map();
const coverData = async (sources) => {
  for (const u of sources) {
    if (coverCache.has(u)) return coverCache.get(u);
    try {
      const buf = await fetchImage(u);
      if (!buf) continue;
      const img = nativeImage.createFromBuffer(buf);
      let data = '';
      if (!img.isEmpty()) data = 'data:image/jpeg;base64,' + img.resize({ height: 420, quality: 'good' }).toJPEG(84).toString('base64');
      else if (buf.length < 700000) data = 'data:image/webp;base64,' + buf.toString('base64');   // WebP : la page sait l'afficher
      if (!data) continue;
      if (coverCache.size > 120) coverCache.clear();
      coverCache.set(u, data);
      return data;
    } catch (e) { /* adresse suivante */ }
  }
  return '';
};
// 1.1.4 (demandé) : icône d'un raccourci de jeu : sa jaquette, sinon le logo d'Omni (voir core/shortcuticon.js).
async function shortcutIcon(g) {
  const win32 = process.platform === 'win32';
  let img = null;
  try {
    const data = await coverData(roucards.imageSources(g));
    if (data) img = nativeImage.createFromDataURL(data);
  } catch (e) { img = null; }
  const own = !img || img.isEmpty();
  if (own) img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
  if (img.isEmpty()) return '';
  const size = img.getSize();
  const to = shortcuticon.fit(size.width, size.height);
  const small = img.resize({ width: to.width, height: to.height, quality: 'best' });
  const real = small.getSize();
  const square = shortcuticon.squareBitmap(small.toBitmap(), real.width, real.height);
  if (!square) return '';
  const png = nativeImage.createFromBitmap(square, { width: shortcuticon.SIZE, height: shortcuticon.SIZE }).toPNG();
  const dir = path.join(app.getPath('userData'), 'icones');
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, shortcuticon.fileName(own ? 'omni' : g.id, process.platform));
  await fsp.writeFile(file, win32 ? shortcuticon.icoFromPng(png) : png);
  return file;
}
// 1.1.2 : raccourci d'un jeu sur le Bureau (voir core/shortcut.js).
async function writeShortcut(g, src, where) {
  const menu = where === 'menu';
  const desktopDir = !menu ? app.getPath('desktop')
    : process.platform === 'win32' ? path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Omni')
      : path.join(sysEnv.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'applications');
  if (menu && process.platform === 'win32') {
    const before = path.join(path.dirname(desktopDir), 'Omni Gaming');   // 1.4.3 : ancien nom du dossier, repris tel quel
    if (!fs.existsSync(desktopDir) && fs.existsSync(before)) await fsp.rename(before, desktopDir).catch(() => {});
  }
  if (menu) await fsp.mkdir(desktopDir, { recursive: true });
  const file = path.join(desktopDir, (menu && process.platform !== 'win32' ? 'omni-jeu-' + String(g.id).replace(/[^\w-]/g, '') : shortcut.safeName(g.title)) + (process.platform === 'win32' ? '.lnk' : '.desktop'));
  const args = (app.isPackaged ? [] : [app.getAppPath()]).concat(shortcut.launchArgs(g.id, src.launcher));
  if (process.platform === 'win32') {
    const options = { target: process.execPath, args: args.map(shortcut.winQuote).join(' '), cwd: path.dirname(process.execPath), description: 'Omni' };
    // Le logo du jeu quand son programme est connu, sinon sa jaquette, sinon le logo d'Omni.
    if (src.exe && /\.exe$/i.test(src.exe) && fs.existsSync(src.exe)) { options.icon = src.exe; options.iconIndex = 0; }
    else {
      let icon = '';
      try { icon = await shortcutIcon(g); } catch (e) { log('Raccourci : icône impossible (' + (e && e.message ? e.message : e) + ').'); }
      if (icon) { options.icon = icon; options.iconIndex = 0; }
    }
    if (!shell.writeShortcutLink(file, fs.existsSync(file) ? 'replace' : 'create', options)) throw new Error('raccourci refusé par Windows');
    return file;
  }
  const exec = process.env.APPIMAGE ? (stableAppImage(process.env.APPIMAGE) || process.env.APPIMAGE) : process.execPath;
  await fsp.mkdir(desktopDir, { recursive: true });
  let icon = '';
  try { icon = await shortcutIcon(g); } catch (e) { log('Raccourci : icône impossible (' + (e && e.message ? e.message : e) + ').'); }
  await fsp.writeFile(file, shortcut.linuxEntry(g.title, (FLAT ? FLAT.command : [exec]).concat(args), icon), 'utf8');
  await fsp.chmod(file, 0o755);   // sans ce droit, le bureau refuse d'ouvrir le raccourci
  return file;
}
// 1.1.3 : « omni://launch/<jeu> » : seulement pour la version installée (jamais depuis les sources).
async function registerOmniLinks() {
  if (!app.isPackaged) return;
  if (process.platform === 'win32') { app.setAsDefaultProtocolClient('omni'); return; }
  if (process.platform !== 'linux' || FLAT) return;   // Flatpak : son fichier « .desktop » déclare déjà les liens « omni:// »
  const exec = process.env.APPIMAGE ? (stableAppImage(process.env.APPIMAGE) || process.env.APPIMAGE) : process.execPath;
  const dir = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'applications');
  await fsp.mkdir(dir, { recursive: true });
  const name = 'omni-gaming-liens.desktop';
  await fsp.writeFile(path.join(dir, name), ['[Desktop Entry]', 'Type=Application', 'Name=Omni (liens)', 'Exec=' + autostart.quoteArg(exec) + ' %u', 'NoDisplay=true', 'Terminal=false', 'MimeType=x-scheme-handler/omni;', ''].join('\n'), 'utf8');
  await defaultExec('xdg-mime', ['default', name, 'x-scheme-handler/omni'], { timeout: 10000 });
}
async function launchFromShortcut(wanted) {
  let r;
  try { r = await service.launchShortcut(wanted); } catch (e) { r = { ok: false, message: 'Le lancement a échoué : ' + (e && e.message ? e.message : e) }; }
  log('Raccourci du Bureau : ' + (r.ok ? 'jeu lancé.' : r.saveChoice ? 'choix de la sauvegarde demandé.' : r.message));
  if (!r.ok) trayMode.showMainWindow();
  if (win && !win.isDestroyed()) win.webContents.send('notice', r.saveChoice ? { saveChoice: r.saveChoice } : { message: r.message, error: !r.ok });
}
// 1.1.3 : « Remettre Omni à zéro » demandé avant le redémarrage : les fichiers sont supprimés ici, avant toute page et toute connexion.
let resetDone = null;
function applyPendingReset() {
  try {
    const userData = app.getPath('userData');
    if (!selfmanage.takeReset(userData, fs, selfmanage.installMark(process.platform === 'win32' ? selfmanage.findUninstaller(process.execPath) : ''))) return;
    resetDone = selfmanage.applyReset({ userData, appData: app.getPath('appData'), documentsDir: safeDocumentsDir(), home: process.platform === 'linux' ? os.homedir() : '' });
  } catch (e) { resetDone = { done: false, copy: '', errors: [e && e.message ? e.message : String(e)] }; }
}
// 1.1.3 : « Chercher les anciens dossiers » a été confirmé avant le redémarrage : la copie se fait ici, avant toute page et toute connexion.
// Réussie, Omni repart une fois de plus pour s'installer proprement dans le nouveau dossier (verrou « une seule fenêtre » compris).
function applyPendingMove() {
  try {
    const userData = app.getPath('userData');
    if (!oldfolders.takeMove(userData, fs)) return false;
    const to = path.join(app.getPath('appData'), datadir.NEW_NAME);
    const r = oldfolders.applyMove({ from: userData, to, fsx: fs });
    oldfolders.writeResult(r.done ? to : userData, { done: r.done, from: userData, error: r.error, at: new Date().toISOString() }, fs);
    if (!r.done) return false;
    const opts = { args: process.argv.slice(1) };
    if (process.platform === 'linux' && process.env.APPIMAGE) opts.execPath = stableAppImage(process.env.APPIMAGE) || process.env.APPIMAGE;
    relaunchSelf(opts);
    app.exit(0);
    return true;
  } catch (e) { return false; }
}
function bootInstance() {
  if (applyPendingMove()) return;
  applyPendingReset();
  app.on('session-created', onSessionCreated);
  // 1.4.11 : un morceau de Chromium qui s'arrête (carte graphique, réseau, son) est relancé tout seul ; le journal le dit, pour comprendre un écran figé.
  app.on('child-process-gone', (_e, d) => { if (d && d.reason !== 'clean-exit' && d.reason !== 'killed') log('Chromium : ' + (d.type || '?') + ' arrêté (' + d.reason + ') et relancé.'); });
  app.on('second-instance', (_event, argv) => {
    // 1.1.2 : un raccourci de jeu lance le jeu sans remettre Omni devant.
    const wanted = shortcut.parseArgs(argv);
    if (wanted && service) { launchFromShortcut(wanted); return; }
    trayMode.showMainWindow();   // un second lancement rouvre la fenêtre, même réduite dans la zone de notification
    // 0.40.3 : un lancement demandé par un redémarrage (--omni-console / --omni-bureau) met la fenêtre dans le mode choisi, même si Omni était déjà ouvert.
    const mode = takeNextStart(argv);
    log('Second lancement : mode ' + (mode || 'non demandé') + ' (demandé par le redémarrage : ' + (mode ? 'oui' : 'non') + ').');
    if (mode && win && !win.isDestroyed()) {
      try { win.webContents.send('uimode', { console: mode === 'console' }); } catch (e) { /* fenêtre en cours de chargement : le démarrage lira le fichier */ }
      if (mode === 'console') bringToFront();
    }
  });
  app.whenReady().then(start).catch(e => {
    log('Démarrage impossible : ' + (e && e.stack ? e.stack : e));
    dialog.showErrorBox(i18n.tr('Omni ne peut pas démarrer'), String(e && e.message ? e.message : e));
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  // Une installation en cours est arrêtée proprement à la fermeture (elle pourra être reprise).
  // Avant de quitter : les connexions (cookies et stockage des pages, dont celui de Discord) sont écrites sur le disque ET on attend la fin de
  // l'écriture (2,5 s au plus) avant de fermer les pages ; sinon une fermeture rapide perdait la connexion (« Essaie de te reconnecter »).
  let quitting = false;
  app.on('before-quit', (event) => {
    trayMode.markQuitting();   // la croix ne réduit plus rien : les fenêtres peuvent se fermer
    if (quitting) return;
    quitting = true;
    leaving = true;
    event.preventDefault();
    if (sessionKeeper) sessionKeeper.stop();
    if (phoneServer) phoneServer.stop();
    const writes = [];
    if (sessionKeeper) writes.push(sessionKeeper.flushAll());
    if (shopView) writes.push(shopView.flushAll());
    if (lectureHost) writes.push(lectureHost.flush());   // 1.4.5 : la place dans le chapitre en cours est enregistrée
    if (service && service.settings.syncDir) writes.push(service.syncFolder());   // 1.1.3 : les derniers réglages partent dans le dossier
    const wait = new Promise(resolve => { const t = setTimeout(resolve, 2500); if (t && t.unref) t.unref(); });
    Promise.race([Promise.all(writes.map(p => Promise.resolve(p).catch(() => {}))).then(() => new Promise(r => setTimeout(r, 300))), wait]).then(() => {
      try { if (shopView) shopView.destroy(); } catch (e) { /* déjà fermées */ }
      try { if (service) service.stopDownloadWatch(); } catch (e) { /* tant pis */ }
      try { if (service) service.stopInstallWatch(); } catch (e) { /* tant pis */ }
      try { if (service) service.stopInstalls(); } catch (e) { /* tant pis */ }   // 1.0.1 : les téléchargements d'Omni s'arrêtent avec lui (ils reprendront)
      try { if (saves) saves.stop(); } catch (e) { /* tant pis */ }
      try { if (mediaCtl) mediaCtl.close().catch(() => {}); } catch (e) { /* tant pis */ }   // 1.3.5 : la fenêtre Multimédia se ferme avec Omni
      trayMode.destroyTray();   // sinon l'icône reste affichée jusqu'au passage de la souris
      app.quit();
    });
  });
}
if (app.requestSingleInstanceLock()) {
  bootInstance();
} else if (isUpdateRelaunch()) {
  waitForInstanceLock(15000).then(ok => { if (ok) bootInstance(); else app.quit(); });
} else {
  app.quit();
}

// Quelle mise à jour d'Omni est la bonne ? L'application installée (.exe) passe par GitHub ; sinon, le dossier lancé avec Demarrer.bat garde son flux.
function appUpd() { return exeUpdater && exeUpdater.supported() ? exeUpdater : appUpdater; }

// État de la mise à jour envoyé à la fenêtre (au plus 5 fois par seconde pendant le téléchargement ; le dernier état part toujours).
let updPushAt = 0;
let updPushTimer = null;
function pushAppUpdate() {
  if (!exeUpdater || !exeUpdater.supported()) return;
  const send = () => {
    updPushTimer = null;
    updPushAt = Date.now();
    try { if (win && !win.isDestroyed()) win.webContents.send('appupdate', exeUpdater.snapshot()); } catch (e) { /* fenêtre en fermeture */ }
  };
  const wait = updPushAt + 200 - Date.now();
  if (wait <= 0) { if (updPushTimer) { clearTimeout(updPushTimer); updPushTimer = null; } send(); }
  else if (!updPushTimer) updPushTimer = setTimeout(send, wait);
}

// Recherche prévue d'une mise à jour d'Omni (réglages « toutes les 1 jour / 1 semaine / 1 mois » et « à chaque démarrage »).
// L'heure de la dernière recherche réussie est gardée dans les réglages ; une recherche qui échoue (pas d'Internet) sera donc retentée à la prochaine occasion.
async function appUpdateTick(startup) {
  try {
    if (!service) return null;
    const s = service.settings;
    if (!updateSchedule.shouldCheck({ startup: !!startup, atStart: s.appUpdateAtStart !== false, every: s.appUpdateEvery, last: s.appUpdateLastCheck, now: Date.now() })) return null;
    const u = appUpd();
    const res = typeof u.scheduledCheck === 'function' ? await u.scheduledCheck() : await u.autoCheck();
    if (!res) return null;
    const ok = res.ok !== undefined ? !!res.ok : !res.lastError;
    if (ok) await service.saveSettings({ appUpdateLastCheck: Date.now() });
    return res;
  } catch (e) { log('Mise à jour : ' + (e && e.message ? e.message : e)); return null; }
}

const MAX_BACKUP_BYTES = 300 * 1024 * 1024;

function authPaths() {
  const u = app.getPath('userData');
  return {
    'legendary/user.json': path.join(u, 'legendary', 'user.json'),
    'gog/auth.json': path.join(u, 'gog', 'auth.json'),
    'nile/user.json': path.join(u, 'nile', 'nile', 'user.json')
  };
}

function isAllowedExternal(uri) {
  try {
    const u = new URL(uri);
    if (u.protocol === 'https:') {
      if (u.hostname === 'steamdb.info') return /^\/app\/\d{1,10}\/$/.test(u.pathname) && !u.search && !u.hash && !u.username && !u.password;   // seulement la page d'un jeu, ouverte dans le navigateur
      return isStoreHost(u.hostname) || shopsCore.HOSTS.includes(u.hostname) || HELP_LINKS.includes(uri);
    }
    return LAUNCH_PROTOCOLS.includes(u.protocol.toLowerCase());
  } catch (e) {
    return false;
  }
}

function spawnDetached(exe, args, cwd, env) {
  if (/\.(lnk|url)$/i.test(exe)) {
    return shell.openPath(exe).then(err => { if (err) throw new Error(err); });
  }
  // 1.0 : un .bat ou .cmd (Windows) passe par cmd.exe, sans quoi Node le refuse (EINVAL) ; voir core/winbat.js.
  if (FLAT) return FLAT.spawnDetached(exe, args, cwd, env);   // 1.2.10 : tout ce qu'Omni lance part sur l'ordinateur
  let file = exe, fileArgs = args, extra = {};
  if (process.platform === 'win32' && winbat.isBatch(exe)) {
    const b = winbat.batchLaunch(exe, args, { comspec: process.env.ComSpec });
    if (b.error) return Promise.reject(new Error(b.error));
    file = b.file; fileArgs = b.args; extra = b.options;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(file, fileArgs, Object.assign({ cwd, detached: true, stdio: 'ignore', windowsHide: false }, env ? { env } : {}, extra));   // 1.1 : « env » = environnement propre (Heroic, Faugus ; voir core/linuxapps.js)
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

// Pages de connexion à ouvrir dans le navigateur par défaut (connexion « par mon navigateur ») : liste fermée.
function isAllowedLoginPage(uri) {
  try {
    const u = new URL(uri);
    if (u.protocol !== 'https:') return false;
    if (u.hostname === 'auth.gog.com' && u.pathname === '/auth') return true;
    if (amazonCore.isLoginUrl(uri)) return true;
    return false;
  } catch (e) {
    return false;
  }
}

async function openLoginBrowser(uri) {
  if (!isAllowedLoginPage(uri)) throw new Error('Lien non autorisé.');
  await shell.openExternal(uri);
}

async function openExternal(uri) {
  if (!isAllowedExternal(uri)) throw new Error('Lien non autorisé.');
  // 1.2.4 (Linux) : un lien de launcher (Steam, Heroic, Lutris) part hors de la « bulle » de l'AppImage ; sinon le système s'en charge, comme avant.
  // 1.4.11 : chaque demande faite à Steam est écrite dans le journal (jamais laquelle) : si Steam s'ouvre sans cette ligne, ce n'est pas Omni.
  if (/^steam:/i.test(uri)) log('Steam : ' + (steamquiet.PLAY_RE.test(uri) ? 'jeu demandé' : /^steam:\/\/(install|uninstall)\//.test(uri) ? 'installation ou désinstallation demandée' : 'page demandée') + ' depuis Omni.');
  if (process.platform === 'linux' && linuxopen.LINK_RE.test(uri) && said(await linuxopen.openLink(uri, { env: sysEnv, exec: sysExec, exists: sysExists, running: sysSteamRunning }))) return;
  if (process.platform === 'win32' && await steamquiet.launchWindows(uri, {
    steamDir: async () => (service ? service._steamDir() : ''), spawn: spawnDetached, log,
    exists: async p => { try { await fsp.access(p); return true; } catch (e) { return false; } }
  })) return;
  await shell.openExternal(uri);
}

// 1.3.1 : lien cliqué dans Discord, Element ou le chat Steam. N'importe quelle page web, rien d'autre (voir « webLink » dans shop-view.js).
async function openWebLink(uri) {
  const url = webLink(uri);
  if (!url) throw new Error('Lien non autorisé.');
  // AppImage : le navigateur part hors de la « bulle », sinon il se fermerait avec Omni. Flatpak et Windows : le système s'en charge.
  if (process.platform === 'linux' && !FLAT && said(await linuxopen.openWeb(url, { env: sysEnv, exec: sysExec, exists: sysExists }))) return;
  await shell.openExternal(url);
}

// 1.2.6 : voir et installer les launchers manquants (core/launcherinstall.js).
let launcherCtl = null;
function launchers() {
  if (!launcherCtl) {
    launcherCtl = createLauncherInstall({
      platform: process.platform, env: sysEnv, home: os.homedir(), release: os.release(), exec: sysExec, log,
      exists: sysExists,
      readFile: f => sysFs.readFile(f, 'utf8')
    });
  }
  return launcherCtl;
}

// 1.4.5 (demandé) : « Premier démarrage du PC » (core/pcsetup). Créé à la première demande. Omni ne tourne jamais en administrateur.
let pcCtl = null;
function pcSetup() {
  if (!pcCtl) {
    const send = (p) => { try { if (win && !win.isDestroyed()) win.webContents.send('pcsetup', p); } catch (e) { /* fenêtre en fermeture */ } };
    const openExternal = (url) => { if (!/^(https:\/\/|ms-settings:)/.test(String(url))) throw new Error('Lien non autorisé.'); return shell.openExternal(url); };
    if (process.platform === 'linux') {   // 1.4.7 : Flatpak, paquets Nix, réglages de KDE ou de GNOME
      pcCtl = createLinuxSetup({
        userData: app.getPath('userData'), env: sysEnv, home: os.homedir(), exec: sysExec, exists: sysExists, readFile: f => sysFs.readFile(f, 'utf8'), readdir: d => sysFs.readdir(d),
        launch: async (file, args) => {
          if (said(await linuxopen.runOutside(file, args, { env: sysEnv, exec: sysExec, exists: sysExists }))) return;
          await spawnDetached(file, args, os.homedir(), linuxapps.cleanEnv(sysEnv));
        },
        openExternal: (url) => openWebLink(url), send, log,   // hors de la « bulle » de l'AppImage
        tr: (x) => i18n.tr(x)
      });
      return pcCtl;
    }
    pcCtl = createPcSetup({
      platform: process.platform, userData: app.getPath('userData'), tmpDir: app.getPath('temp'), log,
      send, openExternal, stream: pcStream,
      // Les disques d'Omni et de ses données ne sont jamais formatés.
      keepPaths: () => [app.getPath('exe'), app.getPath('userData'), safeDocumentsDir(), logFile].filter(Boolean)
    });
  }
  return pcCtl;
}

// 2.0.1 : winget du « Premier démarrage », avec ce qu'il écrit au fur et à mesure (barres de progression). Jamais de shell.
function pcStream(file, args, onText, timeout) {
  return new Promise(resolve => {
    let tail = '', done = false, child = null;
    const end = (code) => { if (done) return; done = true; clearTimeout(timer); resolve({ code, stdout: tail }); };
    const timer = setTimeout(() => { try { child.kill(); } catch (e) { /* déjà fini */ } end(-1); }, timeout);
    const take = (d) => { tail = (tail + d.toString('utf8')).slice(-4000); try { onText(tail); } catch (e) { /* l'affichage ne doit rien bloquer */ } };
    try { child = require('child_process').spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { end(-1); return; }
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', () => end(-1));
    child.on('close', (code) => end(code === null ? -1 : code));
  });
}
// 2.0.1 : redémarrage demandé depuis l'assistant : Windows rouvre Omni une seule fois, à l'étape où on en était.
async function reopenOnce() {
  if (process.platform !== 'win32') return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe');
  const line = '"' + exe + '"' + (app.isPackaged ? '' : ' "' + app.getAppPath() + '"');
  if (line.length > 259) return;   // Windows ignore une ligne plus longue : Omni reprendra quand on l'ouvrira
  try { await defaultExec('reg.exe', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce', '/v', 'OmniReprise', '/t', 'REG_SZ', '/d', line, '/f'], { timeout: 20000 }); }
  catch (e) { log('Premier démarrage : la réouverture après le redémarrage n\'a pas pu être notée.'); }
}

// 1.3.5 (demandé) : « Multimédia » (core/mediaservice.js). Créé à la première demande.
let mediaCtl = null;
function multimedia() {
  if (!mediaCtl) {
    const home = os.homedir();
    const unix = process.platform === 'linux';
    const env = unix ? linuxapps.cleanEnv(sysEnv) : process.env;
    const dirs = unix ? linuxopen.binDirs(env).concat(path.posix.join(home, '.nix-profile', 'bin'), path.posix.join(home, '.local', 'bin'), path.posix.join('/etc/profiles/per-user', path.posix.basename(home), 'bin')) : [];
    const powershell = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : '';
    const keys = createMediaKeys({ platform: process.platform, env, exec: sysExec, powershell });
    const kde = unix ? kdefront.createKdeFront({ env: sysEnv, exec: sysExec, writeFile: (f, t) => fsp.writeFile(f, t), dir: app.getPath('userData'), log }) : null;
    // 1.3.8 : Windows laisse Omni derrière quand une page se réduit ou se ferme ; un assistant le met devant (core/winfront.js).
    const winFront = powershell ? createWinFront({ spawn, fs: fsp, dir: app.getPath('userData'), exe: powershell, handle: () => (win && !win.isDestroyed() ? win.getNativeWindowHandle() : null), after: ok => { if (ok) focusMain(); }, log }) : null;
    if (winFront) app.on('will-quit', () => winFront.stop());
    // 1.3.9 : la manette dans une fenêtre ordinaire (core/winmouse.js ; 1.4.10 : sous Linux aussi, core/linuxmouse.js).
    const padMouse = powershell ? createWinMouse({ spawn, fs: fsp, dir: app.getPath('userData'), exe: powershell, log })
      : unix && tools && tools.python ? createLinuxMouse({ spawn, fs: fsp, dir: app.getPath('userData'), python: tools.python, env: linuxapps.cleanEnv(process.env), log,
        layout: () => detectLayout({ exec: sysExec, home: app.getPath('home'), env: process.env, lang: i18n.lang ? i18n.lang() : 'fr' }) }) : null;
    if (padMouse) app.on('will-quit', () => padMouse.stop());
    const mouseAccess = unix && padMouse ? createMouseAccess({ exec: sysExec, exists: sysExists, env: sysEnv, log, available: () => padMouse.available(),
      dirs: linuxopen.binDirs(sysEnv).concat('/run/wrappers/bin', '/usr/bin', '/usr/sbin', '/bin', '/sbin', '/run/current-system/sw/bin') }) : null;
    const mediaOpen = { pilot: false, plain: false };
    const front = createMediaFront({ platform: process.platform, getWin: () => win, focus: () => focusMain(), isConsole: () => uiMode === 'console', kde: kde ? () => kde.activate() : null, winFront: winFront ? () => winFront.front() : null, log });
    mediaCtl = createMediaService({
      platform: process.platform, flat: FLAT, userData: app.getPath('userData'), home, env, exists: sysExists, exec: sysExec, spawn, binDirs: dirs, keys, log, powershell,
      installer: launchers(),
      store: new JsonFile(path.join(app.getPath('userData'), 'multimedia.json'), () => ({})),
      // Logos des plateformes : une session à part, vide, qui n'envoie aucun témoin.
      iconFetch: (url, init) => session.fromPartition('media-icons').fetch(url, init),
      // Antipub (1.3.7) : la même session vide, pour les pages de versions (GitHub) et de Mozilla.
      adFetch: (url, init) => session.fromPartition('media-icons').fetch(url, init),
      lang: () => (service && service.settings && service.settings.lang && service.settings.lang !== 'fr' ? 'en' : 'fr'),
      mouse: padMouse, mouseAccess,
      kde, raise: winFront ? pid => { winFront.raise(pid); } : null,
      // 1.3.12 (demandé) : les écrans branchés, pour demander sur lequel afficher la page. « here » : celui d'Omni (Wayland ne le dit pas).
      screens: () => {
        const all = screen.getAllDisplays();
        const blind = screensCore.waylandLikely(process.platform, sysEnv) || !win || win.isDestroyed();
        const here = blind ? null : screen.getDisplayMatching(win.getBounds());
        return screensCore.describe(all, { hereId: here ? here.id : NaN, primaryId: screen.getPrimaryDisplay().id }).map(s => {
          const display = all.find(d => d.id === s.id);
          return Object.assign(s, { display, index: all.indexOf(display), bounds: display.bounds, origin: screen.dipToScreenRect ? screen.dipToScreenRect(null, display.bounds) : display.bounds });
        });
      },
      steamRunning: async () => (process.platform === 'win32'
        ? /steam\.exe/i.test((await defaultExec('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH'], { timeout: 10000 })).stdout)
        : sysSteamRunning()),
      emit: ev => {
        if (!win || win.isDestroyed()) return;
        // La fenêtre de la plateforme vient de se fermer, on demande Omni (« Select » maintenu) ou on retourne à la page.
        front.on(ev.type);
        padHold.media(ev);
        if (winFront && (ev.type === 'pilot' || ev.type === 'plain') && ev.on) winFront.warm();   // prêt avant qu'on en ait besoin
        // 1.3.9 : tant qu'une page est ouverte, Omni caché derrière elle n'est pas ralenti (il lui transmet la manette et le pavé).
        if (ev.type === 'pilot' || ev.type === 'plain') {
          mediaOpen[ev.type] = !!ev.on;
          if (win.webContents.setBackgroundThrottling) win.webContents.setBackgroundThrottling(!(mediaOpen.pilot || mediaOpen.plain));
        }
        win.webContents.send('media', ev);
      }
    });
  }
  return mediaCtl;
}

// 1.2.6 : option « Ouvrir Steam caché quand Omni démarre » (seulement s'il n'est pas déjà ouvert).
async function quietSteam() {
  const r = await launchers().startSteamHidden({
    running: async () => (process.platform === 'win32'
      ? /steam\.exe/i.test((await defaultExec('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH'], { timeout: 10000 })).stdout)
      : sysSteamRunning()),
    steamDir: async () => (service ? service._steamDir() : ''),
    run: async (file, args) => {
      if (process.platform === 'linux' && said(await linuxopen.runOutside(file, args, { env: sysEnv, exec: sysExec, exists: sysExists }))) return;
      await spawnDetached(file, args, path.dirname(file), process.platform === 'linux' ? linuxapps.cleanEnv(sysEnv) : undefined);
    }
  });
  if (r === 'ok') log('Steam caché : démarré sans sa fenêtre.');
  else if (r === 'deja') log('Steam caché : Steam est déjà ouvert.');
  else log('Steam caché : Steam introuvable.');
}

function said(r) {
  if (r.ok) {
    if (FLAT) log('Lancement : demande envoyée hors du Flatpak.');
    else log('Lancement : demande envoyée hors de l\'AppImage.');
  } else if (r.reason) {
    if (FLAT) log('Lancement : envoi hors du Flatpak impossible (' + r.reason + ') ; ancienne méthode.');
    else log('Lancement : envoi hors de l\'AppImage impossible (' + r.reason + ') ; ancienne méthode.');
  }
  return r.ok;
}

// Commande de fond pour la préparation d'Electron (npm) : jamais de saisie de l'utilisateur dans la ligne (version validée, chemin contrôlé),
// durée limitée, fin de la sortie gardée pour le message d'erreur.
function runCommand(cmd, args, opts) {
  return new Promise(resolve => {
    let out = '';
    let child;
    try { child = spawn(cmd, args, { cwd: opts && opts.cwd, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { resolve({ code: -1, out: String(e && e.message || e) }); return; }
    const timer = setTimeout(() => { try { child.kill(); } catch (e) { /* déjà arrêté */ } }, (opts && opts.timeout) || 600000);
    const add = d => { out = (out + d).slice(-4000); };
    if (child.stdout) child.stdout.on('data', add);
    if (child.stderr) child.stderr.on('data', add);
    child.on('error', e => { clearTimeout(timer); resolve({ code: -1, out: String(e && e.message || e) }); });
    child.on('close', code => { clearTimeout(timer); resolve({ code: code === null ? -1 : code, out }); });
  });
}

async function start() {
  // Données de l'utilisateur : Documents/Omni/Mes Données (déplacement vérifié depuis l'ancien dossier, voir core/datamove.js).
  // Les outils, les connexions et les sessions restent dans le dossier de l'application.
  const appDataDir = path.join(app.getPath('userData'), 'donnees');
  const documentsDir = safeDocumentsDir();
  const where = datamove.resolveDataDir({ documentsDir, oldDir: appDataDir });
  const dataDir = where.dir;
  await fsp.mkdir(dataDir, { recursive: true });
  await fsp.mkdir(appDataDir, { recursive: true });
  logFile = path.join(dataDir, 'journal.txt');
  nextStartDir = appDataDir;
  log('Démarrage — Omni ' + app.getVersion() + ', Electron ' + process.versions.electron + ', Node ' + process.versions.node);
  // 1.1.7 : AVANT la première notification, sinon Electron crée son propre raccourci avec son logo.
  if (ZIP_WIN) {
    try {
      const done = zipshortcut.prepare({ appData: app.getPath('appData'), localAppData: process.env.LOCALAPPDATA, execPath: process.execPath,
        appPath: app.getAppPath(), iconFile: path.join(__dirname, 'assets', 'icon.ico') }, { fs, shell });
      let desktop = '';
      try { desktop = app.getPath('desktop'); } catch (e) { /* pas de bureau : on passe */ }
      done.push(...zipshortcut.sweep({ appData: app.getPath('appData'), desktop, replacement: null }, { fs, shell }));
      log('Barre des tâches : ' + done.join(', ') + '.');
    } catch (e) { log('Barre des tâches : ' + (e && e.message ? e.message : e)); }
  }
  if (EXE_WIN) {
    try {
      const iconFile = winIconFile();
      let desktop = '';
      try { desktop = app.getPath('desktop'); } catch (e) { /* pas de bureau : on passe */ }
      const installed = !!selfmanage.findUninstaller(process.execPath);
      const done = iconFile ? zipshortcut.prepareInstalled({ appData: app.getPath('appData'), desktop, execPath: process.execPath, iconFile, installed }, { fs, shell }) : [];
      // 1.1.9 : les vieux raccourcis des versions de test sont retirés, quel que soit leur nom.
      done.push(...zipshortcut.sweep({ appData: app.getPath('appData'), desktop, replacement: zipshortcut.installedOptions(process.execPath, iconFile) }, { fs, shell }));
      log('Barre des tâches : ' + (done.length ? done.join(', ') : 'raccourcis déjà bons') + '.');
    } catch (e) { log('Barre des tâches : ' + (e && e.message ? e.message : e)); }
  }
  // Linux (1.0, audit S4) : le lanceur a retiré le bac à sable de Chromium (raison dans la variable) : on le note aussi dans le journal.
  if (process.platform === 'linux' && process.env.OMNI_SANDBOX_NOTE) log('Linux : ' + String(process.env.OMNI_SANDBOX_NOTE).slice(0, 200) + ' (détails : ~/.local/state/omni-gaming/lanceur.log).');
  if (process.platform === 'linux') {   // 1.2.1 : le bureau Linux, dans journal.txt (pour les retours d'essais)
    linuxTrayCheck.then(() => linuxdesktop.describe({
      env: sysEnv, home: os.homedir(), appImage: !!process.env.APPIMAGE, flatpak: !!FLAT, tray: linuxTrayOk,
      readFile: (f) => sysFs.readFile(f, 'utf8'), exists: sysExists
    })).then(line => log(line)).catch(e => log('Linux : description du bureau impossible (' + (e && e.message ? e.message : e) + ').'));
    // Extinction ou redémarrage du PC : la fenêtre ne doit pas être seulement réduite.
    try { require('electron').powerMonitor.on('shutdown', () => { trayMode.markQuitting(); app.quit(); }); } catch (e) { /* pas disponible */ }
  }
  log('Données : ' + dataDir + ' (' + where.state + ')' + (where.message ? ' — ' + where.message : ''));
  if (resetDone) log('Remise à zéro : ' + (resetDone.done ? 'faite' + (resetDone.copy ? ', copie de la bibliothèque gardée' : '') : 'non faite') + (resetDone.errors.length ? ' (problèmes : ' + resetDone.errors.join(', ').slice(0, 200) + ')' : '') + '.');
  const moved = oldfolders.readResult(app.getPath('userData'), fs);   // 1.1.3 : récupération des anciens dossiers
  if (moved) log('Anciens dossiers : ' + (moved.done ? 'copiés depuis ' + moved.from + ' (gardé en secours).' : 'non copiés (' + String(moved.error || '').slice(0, 200) + ').'));

  certs = createCerts({ tls: require('tls'), file: path.join(app.getPath('userData'), 'certificats.pem'), log });
  // Outils de connexion (Legendary, gogdl, Nile) : mises à jour contrôlées, voir core/tools.js.
  // Sur Linux, Legendary et gogdl sont des scripts Python : Python du système, sinon Python autonome téléchargé (voir core/pyruntime.js).
  const python = new PythonRuntime({ dir: path.join(appDataDir, 'outils', 'python'), fetchImpl: webFetch, log });
  await python.init();
  tools = new ToolManager({
    dir: path.join(appDataDir, 'outils'),
    fetchImpl: webFetch,
    python,
    log,
    getAuto: () => !service || service.settings.toolsAutoUpdate !== false,
    getEnsure: () => !service || service.settings.toolsAutoInstall !== false
  });
  await tools.init();

  // Electron (et Chromium avec lui) : mise à jour préparée ici, installée au prochain lancement par Demarrer.bat (voir core/electronupdate.js).
  electronUpdater = new ElectronUpdater({
    appDir: path.join(__dirname, '..'),
    installed: process.versions.electron,
    chrome: process.versions.chrome,
    isPackaged: app.isPackaged,
    fetchImpl: webFetch,
    log,
    getAuto: () => !service || service.settings.electronAutoUpdate !== false,
    run: runCommand
  });

  // Omni lui-même : flux https + empreinte SHA-256, préparé en arrière-plan, mis en place au prochain lancement (voir core/appupdate.js).
  appUpdater = new AppUpdater({
    appDir: path.join(__dirname, '..'),
    installed: app.getVersion(),
    packageName: 'omni-gaming',
    isPackaged: app.isPackaged,
    fetchImpl: webFetch,
    log,
    getFeed: () => (service ? service.settings.updateFeedUrl : ''),
    getAuto: () => !service || service.settings.appAutoUpdate !== false
  });

  // Installation faite avec l'installateur .exe (0.35) : la mise à jour passe par les « Releases » GitHub, avec le module standard electron-updater.
  // Le module n'est chargé que dans l'application installée (jamais avec Demarrer.bat) ; s'il manquait, tout continuerait sans lui.
  // 0.38 : l'AppImage Linux se met à jour de la même façon (fichier latest-linux.yml de la même page « Releases »).
  const appImagePath = process.platform === 'linux' ? String(process.env.APPIMAGE || '') : '';
  let autoUpdaterModule = null;
  let flatUpdater = null;
  if (FLAT && app.isPackaged) {
    // 1.2.10 : le Flatpak se met à jour avec le fichier « .flatpak » de la même page « Releases » (core/flatpakupdate.js).
    flatUpdater = new FlatpakUpdater({ host: FLAT, installed: app.getVersion(), fetchImpl: webFetch, quit: () => app.quit(), log });
    autoUpdaterModule = flatUpdater;
    flatUpdater.reportLast().catch(() => {});
    app.on('will-quit', () => flatUpdater.installOnQuit());
  } else if (app.isPackaged && (process.platform === 'win32' || (process.platform === 'linux' && appImagePath))) {
    try { autoUpdaterModule = require('electron-updater').autoUpdater; } catch (e) { log('Mise à jour par GitHub indisponible (module absent) : ' + (e && e.message ? e.message : e)); }
  }
  exeUpdater = new ExeUpdater({
    autoUpdater: autoUpdaterModule,
    isPackaged: app.isPackaged,
    platform: process.platform,
    appImage: appImagePath,
    flatpak: !!flatUpdater,
    installed: app.getVersion(),
    log,
    getAuto: () => !service || service.settings.appAutoUpdate !== false,
    // 0.37 : chaque étape (version trouvée, octets reçus, vérifiée, installation) est envoyée à la fenêtre : barre de progression et fenêtre d'annonce.
    onChange: () => pushAppUpdate(),
    // 0.39 : redémarrage automatique (décompte de 3 s dans la fenêtre d'annonce, annulable) : seulement si le réglage est actif, si la fenêtre est visible
    // (pas réduite, pas cachée dans la zone de notification) et si aucun jeu n'est en cours (on ne coupe jamais le suivi d'une partie).
    getAutoRestart: () => !service || service.settings.appAutoRestart !== false,
    canAutoRestart: () => !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && uiMode !== 'console' && !(service && service.runningList().length)),
    restartMs: 3000,
    // Linux : l'AppImage vient d'être remplacée par la nouvelle version (autre nom) : le raccourci du menu (et ses anciens noms) la visent tout de suite.
    onAppImageMoved: dest => {
      if (!dest || process.platform !== 'linux') return;
      try {
        const t = stablelink.execTarget(dest, { env: process.env, home: os.homedir() }, fs);
        const r = desktopentry.apply(desktopentry.plan({ env: process.env, home: os.homedir(), appImage: dest, execPath: t.exec, iconSource: path.join(__dirname, 'assets', 'icon.png') }), true, fs);
        log('Mise à jour : ' + (t.stable ? 'l\'adresse stable ' + t.link.link + ' vise maintenant ' : 'raccourci du menu dirigé vers ') + path.basename(dest) + (r.linked && r.linked.length ? ' (' + r.linked.length + ' ancien(s) nom(s) redirigé(s))' : '') + '.');
        if (service && service.settings && service.settings.autoStartOs) {   // le démarrage automatique visait l'ancien nom de fichier (retour d'un testeur)
          const a = autostart.apply(autostart.plan({ env: process.env, home: os.homedir(), appImage: t.exec }), true, fs);
          if (a.changed) log('Mise à jour : démarrage automatique dirigé vers ' + path.basename(t.exec) + '.');
        }
      } catch (e) { log('Mise à jour : raccourci du menu non mis à jour (' + (e && e.message ? e.message : e) + ').'); }
    },
    // Une petite notification du système, une seule fois par version : sans elle, personne ne saurait que la mise à jour attend la vraie fermeture.
    onReady: v => {
      const quit = process.platform === 'win32' || trayMode.hasIcon() ? 'clic droit sur l\'icône près de l\'horloge › Quitter' : 'ferme la fenêtre d\'Omni';
      if (Notification.isSupported()) notices.show(new Notification({ title: i18n.tr('Omni {} est prêt').replace('{}', v), body: i18n.tr('La mise à jour s\'installe quand tu quittes Omni (' + quit + '), ou tout de suite avec « Redémarrer et installer » dans Options.'), silent: true }));
    }
  });

  // Epic : la session de Legendary est rangée hors du dossier « donnees » (qu'on peut partager pour un diagnostic).
  const epicLogin = createEpicLogin({ getParent: () => (win && !win.isDestroyed() ? win : null), log });
  const legendary = epicCore.createLegendary({
    resolveTool: () => tools.resolve('legendary'),
    configDir: path.join(app.getPath('userData'), 'legendary'),
    certs, log
  });
  const epic = {
    configDir: path.join(app.getPath('userData'), 'legendary'),   // 1.1.3 : liste des DLC (core/dlc.js)
    readInstalled: async () => {
      const r = await epicCore.readInstalledFromLauncher(epicCore.manifestsDir());
      try { r.dat = await epicCore.readInstalledDat(epicCore.installedDatPath()); } catch (e) { r.dat = { found: false, entries: [], warnings: [] }; }
      // 0.40.3 : nouveau launcher d'Epic (installations.jsonl) + les chemins cherchés, pour la ligne « Détection Epic » du journal.
      try { r.jsonl = await epicCore.readInstallations(epicCore.installationsPath()); } catch (e) { r.jsonl = { found: false, entries: [], warnings: [], lines: 0, skipped: [] }; }
      if (r.jsonl && r.jsonl.warnings) r.warnings = (r.warnings || []).concat(r.jsonl.warnings);
      r.paths = { manifests: epicCore.manifestsDir(), dat: epicCore.installedDatPath(), jsonl: epicCore.installationsPath() };
      return r;
    },
    toolReady: async () => (await tools.resolve('legendary')).ok,
    installTool: () => tools.install('legendary'),
    openLogin: () => epicLogin.login(),
    clearLogin: () => epicLogin.clear(),
    manifestsPath: epicCore.manifestsDir(),
    legendary
  };

  // GOG : gogdl garde la session dans un fichier à part (hors du dossier « donnees »).
  const parentWin = () => (win && !win.isDestroyed() ? win : null);
  const gogLogin = createWebLogin({ title: i18n.tr('Connexion à GOG'), partition: 'persist:gog', getParent: parentWin, log, codeFromUrl: gogCore.codeFromUrl });
  const gogdl = gogCore.createGogdl({
    resolveTool: () => tools.resolve('gogdl'),
    authFile: path.join(app.getPath('userData'), 'gog', 'auth.json'),
    certs, log
  });
  const gog = {
    toolReady: async () => (await tools.resolve('gogdl')).ok,
    installTool: () => tools.install('gogdl'),
    openLogin: () => gogLogin.login(gogCore.LOGIN_URL),
    clearLogin: () => gogLogin.clear(),
    gogdl
  };

  // Amazon : Nile garde la session dans son propre dossier (hors du dossier « donnees »).
  const amazonLogin = createWebLogin({ title: i18n.tr('Connexion à Amazon Games'), partition: 'persist:amazon', getParent: parentWin, log, codeFromUrl: amazonCore.codeFromUrl });
  const nile = amazonCore.createNile({
    resolveTool: () => tools.resolve('nile'),
    configDir: path.join(app.getPath('userData'), 'nile'),
    certs, log
  });
  const amazon = {
    toolReady: async () => (await tools.resolve('nile')).ok,
    installTool: () => tools.install('nile'),
    openLogin: url => amazonLogin.login(url),
    clearLogin: () => amazonLogin.clear(),
    nile
  };

  // Steam (1.0.2, test) : Aurelia garde sa session dans son propre dossier (hors du dossier « donnees »).
  const aurelia = steamdlCore.createAurelia({
    resolveTool: () => tools.resolve('aurelia'),
    configDir: path.join(app.getPath('userData'), 'aurelia'),
    log
  });
  const steamdl = {
    toolReady: async () => (await tools.resolve('aurelia')).ok,
    installTool: () => tools.install('aurelia'),
    aurelia
  };


  // Battle.net et EA : on se connecte sur le site officiel (même session que la boutique de l'application),
  // puis la liste des jeux du compte est relue en lecture seule avec cette session.
  const webLogins = {};
  const webAccounts = {};
  for (const [name, platform] of Object.entries(weblibs.PLATFORMS)) {
    if (platform.setAside) continue;   // Ubisoft et Rockstar : voir weblibs.js
    webLogins[name] = createWebLogin({ title: i18n.tr('Connexion à ') + platform.label, partition: platform.partition, getParent: parentWin, log, pollMs: platform.pollMs, diag: true });
    webAccounts[name] = weblibs.createWebAccount({
      platform, log,
      fetchSession: async (partition, url, opts) => {
        const o = opts || {};
        const init = {
          redirect: 'follow', credentials: 'include',
          cache: 'no-store',   // 0.37 : jamais d'ancienne liste de jeux gardée en mémoire par le navigateur intégré
          headers: Object.assign({ 'Accept-Language': service && service.settings && service.settings.lang && service.settings.lang !== 'fr' ? 'en-US,en;q=0.9' : 'fr-FR,fr;q=0.9,en;q=0.8', 'Cache-Control': 'no-cache' }, o.headers || {})
        };
        if (o.method === 'POST' && typeof o.body === 'string' && o.body.length < 20000) { init.method = 'POST'; init.body = o.body; }
        const res = await session.fromPartition(partition).fetch(url, init);
        const text = (await res.text()).slice(0, 8 * 1024 * 1024);
        return { ok: res.ok, status: res.status, url: res.url, text };
      },
      // Lit une valeur dans une page du site (par exemple le stockage du navigateur) : fenêtre cachée, même session, détruite aussitôt.
      readPage: async (partition, url, script) => {
        const w = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false } });
        try {
          w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
          const guard = (e, u) => { if (!/^https:/i.test(u)) e.preventDefault(); };   // 1.1.10 (audit S4)
          w.webContents.on('will-navigate', guard);
          w.webContents.on('will-redirect', guard);
          const loaded = Promise.resolve(w.loadURL(url)).catch(e => { if (!(e && (e.code === 'ERR_ABORTED' || e.errno === -3))) throw e; });
          await Promise.race([loaded, new Promise((_, rej) => setTimeout(() => rej(new Error('page trop lente')), 20000))]);
          await new Promise(r => setTimeout(r, 1500));   // le site range sa donnée de connexion juste après le chargement
          return String(await w.webContents.executeJavaScript(String(script), true) || '');
        } finally {
          try { if (!w.isDestroyed()) w.destroy(); } catch (e) { /* déjà détruite */ }
        }
      },
      openLogin: (pl, poll) => webLogins[name].login(pl.loginUrl, poll),
      cookieNames: async (partition, hosts) => (await session.fromPartition(partition).cookies.get({})).filter(c => hosts.test(String(c.domain || '').replace(/^\./, ''))).map(c => c.name),
      // 0.39.0 : combien de cookies du site survivent à un redémarrage (durables) ou non (de session) : noms et nombres seulement, jamais les valeurs.
      cookieStats: async (partition, hosts) => {
        const list = (await session.fromPartition(partition).cookies.get({})).filter(c => hosts.test(String(c.domain || '').replace(/^\./, '')));
        return { total: list.length, durable: list.filter(c => c.session !== true).length, session: list.filter(c => c.session === true).length, names: Array.from(new Set(list.map(c => c.name))).sort().slice(0, 40) };
      },
      clear: async partition => { await session.fromPartition(partition).clearStorageData(); }
    });
    // Connexion faite (ou perdue) dans la page de la boutique : l'état mémorisé du compte est oublié, la page « Connexion » le relit.
    try {
      let cookieTimer = null;
      session.fromPartition(platform.partition).cookies.on('changed', () => {
        if (cookieTimer) clearTimeout(cookieTimer);
        cookieTimer = setTimeout(() => { if (service) service.invalidateWeb(name); }, 1500);
      });
    } catch (e) { log('Connexion ' + name + ' : suivi des cookies impossible (' + (e && e.message ? e.message : e) + ')'); }
  }

  // Autres launchers installés sur le PC (GOG Galaxy, Ubisoft Connect, EA, Battle.net, Xbox) : lecture seule.
  const launchers = {
    scan: async () => {
      let drives = [];
      try {
        drives = (await disksCore.listDisks()).filter(d => d.kind !== 'network' && /^[A-Za-z]:\\$/.test(d.mount)).map(d => d.mount);
      } catch (e) { log('Détection des launchers : disques illisibles (' + e.message + ')'); }
      if (!drives.length) drives = [(process.env.SystemDrive || 'C:') + '\\'];
      return scanCore.scanLaunchers({ platform: process.platform, fs: fsp, env: sysEnv, drives, log });
    }
  };

  // 1.1.3 (demandé) : un message reçu sur Discord, Element ou le chat Steam -> pop-up dans Omni ; si Omni n'est pas devant (ou qu'une autre page web
  // le recouvre), notification du système (sauf Element, qui a déjà la sienne). Le contenu n'est jamais écrit dans le journal.
  // 1.2.16 : le journal dit qu'un message a été signalé et ce qu'Omni en fait (ni expéditeur ni texte), 30 lignes au plus par ouverture.
  let msgNotes = 0;
  const showMessage = (m) => {
    const s = service && service.settings;
    if (!s || s.msgPopup === false || !win || win.isDestroyed()) return;
    const note = how => { if (msgNotes < 30) { msgNotes++; log('Messages : ' + m.label + ' signale un message (' + (m.fromTitle ? 'titre de la page' : 'notification de la page') + ') : ' + how + '.'); } };
    const focused = win.isFocused() && !win.isMinimized() && win.isVisible();
    if (m.visible && focused) { note('rien à ajouter, la page est affichée'); return; }
    // 1.2.13 : « fromTitle » = seul le compteur du titre de la page a changé (la page n'a rien envoyé elle-même).
    // 1.2.17 : seul le compteur a changé, la page Discord n'envoie donc pas ses notifications : on dit comment avoir le texte.
    const msg = { id: m.id, label: m.label, title: m.fromTitle ? i18n.tr('Nouveau message') : m.title, body: s.msgPreview === false ? '' : m.body, hint: !!m.fromTitle && m.id === 'discord' && s.msgPreview !== false };
    if (focused && !m.covered) { note('petite fenêtre dans Omni'); win.webContents.send('social-msg', msg); return; }
    if (m.id === 'element' && !m.fromTitle) { note('notification d\'Element'); return; }
    if (!Notification.isSupported()) { note('notification du système impossible'); return; }
    note('notification du système');
    const n = new Notification({ title: msg.label + ' — ' + msg.title, body: msg.body || (msg.hint ? i18n.tr('Pour voir le texte : dans la page Discord d\'Omni, réglages de Discord › Notifications, active les notifications de bureau.') : ''), silent: true });
    n.on('click', () => { trayMode.showMainWindow(); if (win && !win.isDestroyed()) win.webContents.send('social-msg', Object.assign({ open: true }, msg)); });
    notices.show(n);
  };
  // Boutiques dans la fenêtre : une vue web séparée par boutique (voir shop-view.js).
  shopView = createShopView({
    WebContentsView, session, desktopCapturer,
    winBuild: process.platform === 'win32' ? (parseInt(String(os.release()).split('.')[2], 10) || 0) : 0,   // 10.0.22631 -> 22631 (le son par application demande 20348 ou plus)
    discordPreload: path.join(__dirname, 'discord-preload.js'),
    socialPreload: path.join(__dirname, 'social-preload.js'),
    onMessage: showMessage,
    getWindow: () => (win && !win.isDestroyed() ? win : null),
    openExternal,
    openWebLink,
    onCtrlR: askRestart, isCtrlR,
    isOnline: () => net.isOnline(),   // 1.3.12
    getLang: () => (service && service.settings ? service.settings.lang : 'fr'),
    emit: (channel, payload) => {
      if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
    },
    adblockEnabled: () => !service || service.settings.adblock !== false,
    getKeepOpen: (id) => chatKeptOpen(service && service.settings, id),   // 1.1.1 : « Rester ouvert » ; 1.1.3 : chat Steam ; 1.1.7 : et avec le pop-up
    getDiscordPrefs: () => (service ? { mic: service.settings.discordMic, audio: service.settings.discordAudio, screen: service.settings.discordScreen, zoom: service.settings.discordZoom } : null),
    onAdBlocked: () => { adBlocked++; },
    log
  });

  // Connexions durables : écriture régulière des cookies et du stockage, « coucou » toutes les 20 minutes, visite en arrière-plan
  // au démarrage puis toutes les 6 heures (voir core/sessionkeeper.js). Rien pour un site où tu ne t'es jamais connecté.
  try {
    sessionKeeper = createSessionKeeper({
      targets: () => targetsFor(shopsCore.SHOPS, [
        { partition: 'persist:steam', url: 'https://store.steampowered.com/', label: 'Connexion Steam', mode: 'visit' },
        { partition: 'persist:epic', url: 'https://www.epicgames.com/', label: 'Connexion Epic', mode: 'ping' },
        { partition: 'persist:gog', url: 'https://www.gog.com/', label: 'Connexion GOG', mode: 'ping' },
        { partition: 'persist:amazon', url: 'https://gaming.amazon.com/', label: 'Connexion Amazon', mode: 'ping' },
        { partition: 'persist:shop-element', url: 'https://app.element.io/', label: 'Element', mode: 'flush' }
      ]),
      hasCookies: async (partition, url) => (await session.fromPartition(partition).cookies.get({ url })).length > 0,
      ping: async (partition, url) => {
        const res = await session.fromPartition(partition).fetch(url, { method: 'GET', redirect: 'follow', credentials: 'include', headers: { Accept: 'text/html' } });
        try { if (res.body && typeof res.body.cancel === 'function') await res.body.cancel(); } catch (e) { /* sans gravité */ }
        return { ok: res.ok, status: res.status };
      },
      visit: (partition, url, ms) => new Promise(resolve => {
        const w = new BrowserWindow({ show: false, width: 1000, height: 700, webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, backgroundThrottling: false } });
        const done = () => { try { if (!w.isDestroyed()) w.destroy(); } catch (e) { /* déjà fermée */ } resolve(); };
        const timer = setTimeout(done, ms + 15000);   // jamais plus de ms + 15 s, même si la page ne finit pas de charger
        w.webContents.once('did-finish-load', () => setTimeout(() => { clearTimeout(timer); done(); }, ms));
        w.webContents.on('will-navigate', (e, u) => { if (!/^https:/i.test(u)) e.preventDefault(); });
        w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        w.loadURL(url).catch(() => { clearTimeout(timer); done(); });
      }),
      flush: async (partition) => {
        const ses = session.fromPartition(partition);
        if (typeof ses.flushStorageData === 'function') ses.flushStorageData();
        if (ses.cookies && typeof ses.cookies.flushStore === 'function') await ses.cookies.flushStore();
      },
      log
    });
    sessionKeeper.start();
  } catch (e) { log('Sessions : gardien non démarré (' + (e && e.message ? e.message : e) + ').'); }

  // 0.38.2 : aussi sous Linux (le suivi des parties y lit /proc). Si Omni est sur un écran secondaire, il reste affiché pendant le jeu (le jeu s'ouvre sur l'écran principal).
  const onSecondaryScreen = () => {
    try {
      if (!win || win.isDestroyed() || !screen.getAllDisplays || screen.getAllDisplays().length < 2) return '';
      const here = screen.getDisplayMatching(win.getBounds());
      const main = screen.getPrimaryDisplay();
      return here && main && here.id !== main.id ? 'il est sur un écran secondaire' : '';
    } catch (e) { return ''; }
  };
  // 1.2.16 (Linux, KDE) : après une partie, KWin met Omni devant quand la fenêtre ne pouvait que clignoter (voir core/kdefront.js).
  const kdeFront = process.platform === 'linux' ? kdefront.createKdeFront({ env: sysEnv, exec: sysExec, writeFile: (f, t) => fsp.writeFile(f, t), dir: app.getPath('userData'), log }) : null;
  gameWindow = gamewindow.createGameWindow({ getWin: () => win, enabled: () => (process.platform === 'win32' || process.platform === 'linux') && (!service || service.settings.minimizeOnLaunch !== false), keepVisible: onSecondaryScreen, afterFront: () => focusMain(), activate: kdeFront ? () => kdeFront.activate() : null, log });
  extras = new Extras({
    file: new JsonFile(path.join(dataDir, 'complements.json'), () => ({})),
    fetchImpl: webFetch, log,
    notify: (template, name, kind) => {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title: 'Omni', body: i18n.tr(template).replace('{}', () => name), silent: true });
      // 1.1.4 : cliquer l'avis d'un jeu offert ouvre Omni sur « Jeux offerts ».
      if (kind === 'free') n.on('click', () => {
        if (!win || win.isDestroyed()) return;
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        win.webContents.send('free-games', { open: true });
      });
      notices.show(n);
    }
  });
  await extras.load();
  cardStore = cardbox.createStore(new JsonFile(path.join(dataDir, 'collection-cartes.json'), cardbox.empty));   // 1.3.3 : chargée à la première demande
  cardStore.testBoosters(app.getVersion(), Date.now()).then(done => { if (done) log('Version de test : 8 boosters en réserve.'); }).catch(() => {});
  // 2.1.5 : sauvegardes en ligne des jeux Epic et GOG téléchargés par Omni (core/cloudsaves.js).
  const cloudBackupDir = () => path.join(datamove.omniRoot(safeDocumentsDir() || app.getPath('userData')), CLOUD_BACKUP_DIR);
  const cloudSaves = new CloudSaves({
    platform: process.platform, env: sysEnv, home: () => os.homedir(), documents: safeDocumentsDir,
    backupRoot: cloudBackupDir,
    tmpRoot: path.join(app.getPath('userData'), 'sauvegardes-tmp'), fetch: webFetch, log,
    prefix: (src, game) => linuxrun.prefixFor(os.homedir(), src.launcher, src.externalId || game.id),
    epic: { configDir: path.join(app.getPath('userData'), 'legendary'), run: (args, timeout) => legendary.saveSync(args, timeout) },
    gog: { run: (args, timeout) => gogdl.saveSync(args, timeout), manifest: id => gogdl.manifestFile(id) }
  });
  // 2.1.5 : la radio. L'écoute passe par une session à part, sans cookies gardés.
  let radioSession = null;
  const radio = new Radio({
    fetch: webFetch,
    streamFetch: (url, init) => {
      if (!radioSession) {
        radioSession = session.fromPartition('omni-radio');
        // Une radio ne doit jamais renvoyer vers le réseau de la maison, même par une redirection.
        radioSession.webRequest.onBeforeRequest((d, cb) => {
          let cancel = false;
          try { cancel = localHost(new URL(d.url).hostname); } catch (e) { cancel = true; }
          cb({ cancel });
        });
      }
      return radioSession.fetch(url, init);
    },
    userAgent: 'Omni/' + app.getVersion(),
    log
  });
  serveRadio(radio);
  service = new Service({
    radio,
    cloudSaves,
    version: app.getVersion(),
    onSession: s => extras.addSession(s),
    systemLocale: app.getLocale ? app.getLocale() : '',   // 1.0 : langue proposée à une première installation
    enrichRateRetries: 12,   // Steam limite à environ 200 fiches par 5 minutes : on attend puis on reprend tout seul (jusqu'à 1 h)
    env: sysEnv,   // 1.2.10 : dans le Flatpak, les réglages du PC (pas ceux du bac à sable)
    track: process.platform === 'linux' ? { pollMs: 6000 } : {},   // 1.2.15 : un jeu fermé est vu plus vite (lecture de /proc, légère)
    libraryFile: new JsonFile(path.join(dataDir, 'bibliotheque.json'), emptyLibrary),
    queueFile: new JsonFile(path.join(app.getPath('userData'), 'telechargements.json'), () => ({ items: [] })),   // 1.1.3 : file des téléchargements
    notify: (template, title) => {   // 1.1.3 : fin d'un téléchargement, mises à jour disponibles
      if (!Notification.isSupported()) return;
      notices.show(new Notification({ title: 'Omni', body: i18n.tr(template).replace('{}', title), silent: true }));
    },
    // 1.0 (audit S1) : les clés d'API (Steam, itch.io) ne sont plus dans Documents ; elles sont dans le dossier privé de l'application.
    settingsFile: new SplitJsonFile(path.join(dataDir, 'reglages.json'), () => ({}), { keys: ['steamApiKey', 'itchApiKey'], secretFile: path.join(app.getPath('userData'), 'prive', 'cles-api.json') }),
    fetchImpl: webFetch,
    openExternal,
    openLoginBrowser,
    spawnDetached,
    fileExists: sysExists,
    emit: (channel, payload) => {
      if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
      if (channel === 'game' && payload && payload.running && payload.running.length) padHold.release();   // un jeu démarre : la manette est à lui
      if (channel === 'game' && saves) { try { saves.onRunning(payload && payload.running); } catch (e) { /* sans gravité */ } }
      // Omni passe au second plan quand un jeu se lance et revient devant à la fin de la partie (voir core/gamewindow.js).
      // (0.25 à 0.29 : ce branchement était posé sur les boutiques par erreur, donc il ne servait à rien.)
      if (channel === 'game' && gameWindow) { try { gameWindow.onRunning(payload && payload.running); } catch (e) { /* sans gravité */ } }
    },
    onLaunched: (_g, _src, info) => { if (gameWindow) { try { gameWindow.launched(info); } catch (e) { /* sans gravité */ } } },
    steamSession: createSteamSession({ getParent: () => (win && !win.isDestroyed() ? win : null), log }),
    epic,
    gog,
    amazon,
    steamdl,
    webAccounts,
    launchers,
    disks: { list: sysListDisks },
    shortcuts: { write: (g, src, where) => writeShortcut(g, src, where) },   // 1.1.2
    // 0.40.3 (Linux) : jeux installés avec Heroic (natif, Flatpak) ou Lutris, en lecture seule (core/linuxgames.js)
    // 1.1.2 : Heroic sous Windows (choix « Via Heroic » à l'installation, jeux installés avec lui).
    heroicWin: process.platform === 'win32' ? { env: process.env, exec: defaultExec, readFile: f => fsp.readFile(f, 'utf8'), exists: async p => { try { await fsp.access(p); return true; } catch (e) { return false; } } } : null,
    // 1.1.3 : désinstaller un jeu sans son launcher (désinstalleur de Windows, sinon Corbeille : voir core/desinstall.js).
    winUninstall: process.platform === 'win32' ? { exec: defaultExec, exists: async p => { try { await fsp.access(p); return true; } catch (e) { return false; } }, trash: p => shell.trashItem(p) } : null,
    // 1.1.3 (Linux) : installer et lancer les jeux Epic, GOG et Amazon avec Proton ou Wine (core/linuxrun.js)
    linuxRun: process.platform === 'linux' ? {
      home: os.homedir(), env: sysEnv, spawn: spawnDetached, boxEnv: FLAT ? process.env : null,
      exists: sysExists,
      mkdir: d => fsp.mkdir(d, { recursive: true }),
      readdir: d => sysFs.readdir(d),
      // 1.2.13 : préparation du « faux Windows » d'un jeu (core/linuxprep.js).
      exec: sysExec,
      readFile: f => sysFs.readFile(f, 'utf8'),
      writeFile: (f, text) => fsp.writeFile(f, text, 'utf8'),
      readHead: async f => {
        let h = null;
        try { h = await fsp.open(f, 'r'); const b = Buffer.alloc(128); const { bytesRead } = await h.read(b, 0, 128, 0); return b.toString('latin1', 0, bytesRead); }
        catch (e) { return null; } finally { if (h) await h.close().catch(() => {}); }
      },
      // 1.2.2 : « umu-run » téléchargé par Omni (si le système n'en a pas). 1.2.12 : un trop ancien est remplacé avant de lancer le jeu.
      umuTool: async () => {
        try { const r = await tools.requireMinimum('umu'); if (r) log('Outils : ' + r.message); } catch (e) { log('Outils : ' + (e && e.message ? e.message : e)); }
        return tools.resolve('umu');
      },
      // 2.0 : NixOS et GLF-OS sans Steam du système : « umu-launcher » installé par Nix au premier lancement (core/nixumu.js).
      nixUmu: (() => {
        const nix = createNixUmu({ exec: sysExec, exists: sysExists, env: sysEnv, home: os.homedir(), sandboxed: !!FLAT, log,
          notify: message => { if (win && !win.isDestroyed()) win.webContents.send('notice', { message }); } });
        return title => nix.ensure(title);
      })()
    } : null,
    // 1.2.2 (Linux) : Proton détectés, téléchargés et choisis (core/proton.js)
    proton: process.platform === 'linux' ? {
      home: os.homedir(), env: linuxapps.cleanEnv(sysEnv), fs: sysFs, exec: sysExec,
      fetchImpl: webFetch,
      findTar: async () => {
        for (const d of linuxrun.searchDirs(linuxapps.cleanEnv(sysEnv), os.homedir())) {
          if (await sysExists(path.join(d, 'tar'))) return path.join(d, 'tar');
        }
        return 'tar';
      },
      steamRunning: sysSteamRunning
    } : null,
    linuxDetect: process.platform === 'linux' ? () => linuxgames.detect({
      home: os.homedir(), env: sysEnv, exec: sysExec,
      exists: sysExists,
      readFile: f => sysFs.readFile(f, 'utf8'),
      readdir: d => sysFs.readdir(d)
    }) : null,
    // 1.1 (Linux) : retrouver Heroic et Faugus Launcher pour les ouvrir depuis Omni (core/linuxapps.js)
    linuxOutside: process.platform === 'linux' ? {   // 1.2.4 : Heroic, Faugus et Lutris démarrés hors de la bulle ; état du dossier de Steam
      run: async (file, args) => said(await linuxopen.runOutside(file, args, { env: sysEnv, exec: sysExec, exists: sysExists })),
      facts: async () => (await linuxopen.steamFacts({ home: os.homedir() })) + ' ; Steam ' + (await sysSteamRunning() ? 'ouvert' : 'fermé'),
      closeSteam: async () => {   // 1.2.12 : pour qu'il voie un jeu qu'Omni vient de télécharger
        if (win && !win.isDestroyed() && await sysSteamRunning()) win.webContents.send('notice', { message: 'Steam redémarre pour voir ton jeu : ça prend quelques secondes.' });
        const state = await linuxopen.closeSteam({ env: sysEnv, exec: sysExec, exists: sysExists, running: sysSteamRunning, direct: (f, a) => spawnDetached(f, a) });
        log('Steam : redémarrage demandé pour voir un nouveau jeu (' + state + ').');
        return state;
      }
    } : null,
    linuxGameOut: process.platform === 'linux' ? createGameOut({   // 1.2.8 : jeux Epic, GOG et Amazon démarrés hors de la bulle
      env: sysEnv, home: os.homedir(), fs: fsp, exec: sysExec, spawn: spawnDetached, sandboxed: !!FLAT,
      python: () => tools.python.ensureOwn(),   // 1.2.9 : pour l'« umu-run » d'Omni hors de la bulle
      notify: (message, error) => { if (error && gameWindow) gameWindow.failed(); if (win && !win.isDestroyed()) win.webContents.send('notice', { message, error }); },
      exists: sysExists
    }) : null,
    linuxApps: process.platform === 'linux' ? { find: name => linuxapps.find(name, { home: os.homedir(), env: sysEnv, exists: sysExists }) } : null,
    // 0.40.3 : recherche des jeux installés sur les disques (lecture seule ; voir core/diskscan.js)
    diskFinder: {
      fs: { readdir: (d, o) => fsp.readdir(d, o), readFile: (f) => fsp.readFile(f, 'utf8') },
      roots: async ({ network, extra }) => {
        let list = [];
        try { list = await sysListDisks(); } catch (e) { log('Recherche sur les disques : liste des disques illisible (' + e.message + ')'); }
        return diskscan.pickRoots({ platform: process.platform, disks: list, network, extra, home: os.homedir(), exists: p => { try { return fs.existsSync(p); } catch (e) { return false; } } });
      }
    },
    // Lecture seule : le programme est-il en cours d'exécution ? (« tasklist » de Windows)
    isProcessRunning: name => procwatch.exeRunning(name, defaultExec),
    isPathRunning: dir => procwatch.pathRunning(dir, sysExec, undefined, procOpts()),
    isSteamAppRunning: appid => procwatch.steamAppRunning(appid, sysExec, undefined, procOpts()),
    killGame: target => procwatch.killGame(target, sysExec, undefined, procOpts()),
    // 2.0.1 (demandé) : retour plus rapide après un jeu (Windows ; sous Linux, le relevé de /proc toutes les 6 s reste)
    findGamePids: process.platform === 'win32' ? target => procwatch.gamePids(target, sysExec) : null,
    isPidAlive: process.platform === 'win32' ? procwatch.isPidAlive : null,
    backup: {
      desktopDir: app.getPath('desktop'),
      cards: { read: () => cardStore.data(), merge: d => cardStore.merge(d) },
      mkdir: dir => fsp.mkdir(dir, { recursive: true }),
      exists: async f => { try { await fsp.access(f); return true; } catch (e) { return false; } },
      writeFile: async (file, buf) => { await writeWhole(file + '.tmp', buf); await replaceFile(file + '.tmp', file); },   // 1.4.11 : jamais un fichier à moitié écrit
      readFile: async file => {
        const st = await fsp.stat(file);
        if (!st.isFile() || st.size > MAX_BACKUP_BYTES) throw new Error('Ce fichier n\'est pas une sauvegarde valide.');
        return fsp.readFile(file);
      },
      // Fichiers de connexion des outils (Epic, GOG, Amazon) : liste fermée, jamais d'autre chemin.
      authStore: {
        list: async () => {
          const out = [];
          for (const [name, file] of Object.entries(authPaths())) {
            try { out.push({ name, data: await fsp.readFile(file) }); } catch (e) { /* pas connecté à cette boutique */ }
          }
          return out;
        },
        write: async files => {
          const known = authPaths();
          for (const f of files) {
            if (!known[f.name]) continue;
            await fsp.mkdir(path.dirname(known[f.name]), { recursive: true });
            await fsp.writeFile(known[f.name], f.data);
          }
        }
      }
    },
    systemInfo: () => require('./core/sysinfo').collect({
      exec: sysExec,
      screens: screen.getAllDisplays().map(d => ({ width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor), scale: d.scaleFactor, hz: Number(d.displayFrequency) || 0 })),
      // 1.2.17, Linux : lecture de ce que le système dit de lui-même (avec le Flatpak : ceux de l'ordinateur).
      linux: process.platform === 'linux' ? {
        readFile: f => sysFs.readFile(f, 'utf8'), readdir: d => sysFs.readdir(d), realpath: p => sysFs.realpath(p),
        exec: sysExec, gpuInfo: () => app.getGPUInfo('complete')
      } : undefined,
      app: { version: app.getVersion(), pack: PACK, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, vsyncOff, gpu: gpuSummary(), windowScreen: windowScreenInfo(), uiScale: scaleInfo() }
    }),
    log
  });
  await service.init();
  service.onNotif = (kind, template, name) => extras.addNotif(kind, template, name);
  // 1.2.13 (demandé) : mises à jour du système (lecture seule) : un peu après l'ouverture puis toutes les 3 heures, jamais pendant un jeu.
  let systemNoted = '';
  const checkSystem = async () => {
    if (!service || service.running.size) return;
    const u = await sysupdate.check({ platform: process.platform, exec: sysExec });
    const key = u.restart ? 'restart ' + u.id : u.available ? 'available' : '';
    if (!key || key === systemNoted || service.running.size) return;
    systemNoted = key;
    const template = u.restart ? 'Une mise à jour du système attend un redémarrage.' : 'Mises à jour du système disponibles : {}.';
    const name = u.restart ? '' : String(u.available);
    const day = Date.now() - 24 * 3600 * 1000;
    if (!extras.notifs().list.some(n => n.kind === 'system' && n.title === template && Date.parse(n.at) > day)) await extras.addNotif('system', template, name);
    log('Système : ' + (u.restart ? 'un redémarrage est attendu après une mise à jour' : u.available + ' mise(s) à jour disponible(s)') + ' (' + u.system + ').');
    if (win && !win.isDestroyed()) win.webContents.send('system-update', { restart: u.restart, available: u.available });
  };
  const runCheckSystem = () => checkSystem().catch(e => log('Système : vérification impossible (' + (e && e.message ? e.message : e) + ').'));
  setTimeout(runCheckSystem, 90 * 1000).unref();
  setInterval(runCheckSystem, 3 * 3600 * 1000).unref();
  i18n.setLang(service.settings.lang);   // 1.0 : le processus principal parle la langue choisie
  applyMenuEntry();   // Linux : raccourci du menu (avant la fenêtre, pour que la barre des tâches la relie tout de suite à son icône)
  if (service.settings && service.settings.autoStartOs) applyAutostart();   // le dossier d'Omni a pu changer de place : on remet l'entrée de démarrage à jour
  // 1.4.8 : « Omni Gaming.exe » est devenu « Omni.exe » : l'entrée ajoutée à Steam suit.
  if (process.platform === 'win32' && app.isPackaged) setTimeout(() => { moveSteamEntry().catch(e => log('Steam : entrée non mise à jour (' + (e && e.message ? e.message : e) + ').')); }, 12000).unref();
  service.startDownloadWatch();
  // 1.1.3 : la file des téléchargements reprend, puis les mises à jour des jeux sont cherchées (au plus une fois par jour).
  service.resumeInstalls().catch(e => log('Reprise des téléchargements : ' + (e && e.message ? e.message : e)));
  const lookForUpdates = () => service.autoUpdates().catch(e => log('Recherche de mises à jour : ' + (e && e.message ? e.message : e)));
  for (const t of [setTimeout(lookForUpdates, 90 * 1000), setInterval(lookForUpdates, 3600 * 1000)]) if (t.unref) t.unref();
  service.startInstallWatch();   // 1.1.2 : la bibliothèque se met à jour toute seule après un téléchargement
  setTimeout(() => { service.checkRemovedInstalls(true).catch(e => log('Vérification des jeux retirés : ' + (e && e.message ? e.message : e))); }, 8000);   // 1.1.4 : jeux désinstallés pendant qu'Omni était fermé
  setTimeout(() => { service.sweepSaves().catch(e => log('Sauvegardes en ligne : ' + (e && e.message ? e.message : e))); }, 25000).unref();   // 2.1.7 : jeux déjà installés sans partie ici
  if (process.platform === 'linux') setTimeout(() => { service.protonSweep(); }, 20000).unref();   // 1.3.12 : restes d'un téléchargement de Proton interrompu
  // 1.1.3 : jeux offerts (toutes les 6 h) et soldes de la liste de souhaits (une fois par jour), seulement si les alertes sont activées.
  const offers = force => {
    if (service.settings.freeAlerts === false) return;
    extras.free(!!force, true).then(r => { if (r.fresh && r.fresh.length && win && !win.isDestroyed()) win.webContents.send('free-games', { games: r.fresh }); })   // 1.1.4 : petite fenêtre
      .catch(e => log('Jeux offerts : ' + (e && e.message ? e.message : e)));
  };
  // 1.1.4 (demandé) : Epic change ses jeux offerts à 17 h (heure de Paris). 1.2.13 (demandé) : vérification tout au long de l'heure qui suit
  // (17 h 02, 10, 20, 30, 40, 50 et 18 h), au cas où la boutique tarde.
  const atParis = (hour, minute) => { const t = setTimeout(() => { offers(true); atParis(hour, minute); }, msUntilParis(Date.now(), hour, minute)); if (t.unref) t.unref(); };
  [2, 10, 20, 30, 40, 50].forEach(minute => atParis(17, minute));
  atParis(18, 0);
  // 1.1.3 : synchronisation par dossier, au démarrage puis tous les quarts d'heure (seulement si un dossier est choisi).
  const sync = () => { if (service.settings.syncDir) service.syncFolder().then(r => { if (r.pulled && win && !win.isDestroyed()) win.webContents.send('library', { reason: 'sync' }); }).catch(e => log('Synchronisation par dossier : ' + (e && e.message ? e.message : e))); };
  for (const t of [setTimeout(sync, 20 * 1000), setInterval(sync, 15 * 60 * 1000)]) if (t.unref) t.unref();
  const sales = () => { if (service.settings.freeAlerts !== false && extras.wishlist().length) extras.wishPrices(true).catch(e => log('Liste de souhaits : ' + (e && e.message ? e.message : e))); };
  for (const t of [setTimeout(offers, 2 * 60 * 1000), setInterval(() => offers(), 6 * 3600 * 1000), setTimeout(sales, 3 * 60 * 1000), setInterval(sales, 24 * 3600 * 1000)]) if (t.unref) t.unref();
  saves = new savesCore.SaveManager({
    dataDir: path.join(appDataDir, 'outils', 'ludusavi'),
    vaultDir: () => datamove.savesDir(safeDocumentsDir()),
    documentsDir: () => safeDocumentsDir(),
    getGames: () => (service ? service.library.games : []),
    getSettings: () => (service ? service.settings : {}),
    findSteamDir: () => (service ? service.steamDirectory() : ''),
    fetchImpl: webFetch,
    emit: (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); },
    isRunning: id => !!(service && service.running.has(id)),
    platform: process.platform, env: sysEnv, homedir: os.homedir(), osUserName: (() => { try { return os.userInfo().username; } catch (e) { return ''; } })(),
    log
  });
  setTimeout(() => { if (saves) saves.maybeRefresh().catch(() => {}); }, 90 * 1000);   // base de règles de plus d'un mois (déjà téléchargée une fois) : mise à jour discrète
  reapplyPasskeyPolicy();   // réglage lu : les sessions déjà créées suivent le choix de l'utilisateur


  // Aucune permission (caméra, micro, notifications...) n'est jamais accordée.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  // 1.1.2 : seule exception, le pavé tactile des manettes Sony (curseur du mode console) : la page d'Omni (fichier local) peut lire ces manettes, rien d'autre.
  session.defaultSession.setDevicePermissionHandler((d) => d.deviceType === 'hid' && !!d.device && d.device.vendorId === 0x054c && String(d.origin || '').startsWith('file://'));
  Menu.setApplicationMenu(null);
  serveRoue();
  registerIpc(dataDir, where.state);
  // 1.1.3 : la version précédente est proposée si les derniers démarrages n'ont pas abouti (voir core/safestart.js).
  const boot = safestart.begin(appDataDir, app.getVersion(), fs);
  if (boot.offer) {
    log('Démarrage : ' + boot.failures + ' essais sans succès depuis la mise à jour (version précédente ' + boot.previous + ').');
    const choice = await dialog.showMessageBox({
      type: 'warning', title: 'Omni', noLink: true, defaultId: 0, cancelId: 1,
      message: i18n.tr('Omni n\'a pas démarré correctement les dernières fois.'),
      detail: i18n.tr('Tu peux télécharger la version précédente et l\'installer par-dessus : ta bibliothèque et tes réglages sont gardés.') + ' (' + boot.previous + ')',
      buttons: [i18n.tr('Ouvrir la page des versions'), i18n.tr('Continuer')]
    });
    if (choice && choice.response === 0) shell.openExternal(safestart.RELEASES).catch(() => {});
  }
  createWindow();
  if (win) win.webContents.once('did-finish-load', () => { const t = setTimeout(() => safestart.ok(appDataDir, fs), 15000); if (t.unref) t.unref(); });
  if (service.settings.steamQuietStart) {   // 1.2.6 : un peu après l'ouverture, pour ne pas la ralentir
    const t = setTimeout(() => quietSteam().catch(e => log('Steam caché : ' + (e && e.message ? e.message : e))), 4000);
    if (t.unref) t.unref();
  }
  // 1.2.13 (demandé) : les pages de discussion réglées sur « Rester ouvert » sont chargées en arrière-plan, une par une, après l'ouverture.
  // Avec le pop-up des messages (« Rester ouvert » imposé), seules les pages déjà ouvertes au moins une fois sont chargées.
  const warmed = id => !!service.settings[(id === 'soc-steam' ? 'steamChat' : id) + 'KeepOpen'] || (chatKeptOpen(service.settings, id) && (service.settings.chatSeen || []).includes(id));
  ['discord', 'element', 'soc-steam'].filter(warmed).forEach((id, i) => {
    const t = setTimeout(() => {
      try { shopView.warm(id); } catch (e) { log('Boutique ' + id + ' : ouverture en arrière-plan impossible (' + (e && e.message ? e.message : e) + ').'); }
    }, 6000 + i * 4000);
    if (t.unref) t.unref();
  });
  app.once('before-quit', () => safestart.ok(appDataDir, fs));   // fermé normalement : ce n'était pas un plantage
  registerOmniLinks().catch(e => log('Liens omni:// : ' + (e && e.message ? e.message : e)));
  // 1.1.2 : ouvert par un raccourci du Bureau : le jeu est lancé dès que la fenêtre est prête.
  const wanted = shortcut.parseArgs(process.argv);
  if (wanted && win) win.webContents.once('did-finish-load', () => { launchFromShortcut(wanted); });
  if (moved && win) win.webContents.once('did-finish-load', () => {
    win.webContents.send('notice', { message: moved.done ? 'Anciens dossiers récupérés. L\'ancien dossier est gardé en secours.' : 'Les anciens dossiers n\'ont pas pu être copiés : Omni continue avec l\'ancien (détails dans journal.txt).', error: !moved.done });
  });
  // Écran changé, résolution ou échelle Windows modifiées : l'interface se réajuste toute seule.
  if (typeof screen.on === 'function') { screen.on('display-metrics-changed', () => { applyUiScale(); sendDisplay(false); }); screen.on('display-added', () => { applyUiScale(); sendDisplay(false); }); screen.on('display-removed', () => { applyUiScale(); sendDisplay(false); checkPrimary(); }); }
  // Vérification discrète : 20 secondes après le démarrage, puis toutes les 6 heures (une fois par jour au maximum).
  // Les outils manquants (Legendary, gogdl, Nile) sont installés d'office, puis les nouvelles versions suivent.
  const autoTools = async () => {
    try {
      for (const d of await tools.ensureInstalled()) log('Outils (installation automatique) : ' + d.message);
      for (const d of await tools.autoUpdate()) log('Outils : ' + d.message);
      await electronUpdater.autoCheck();
    } catch (e) { log('Outils : ' + (e && e.message ? e.message : e)); }
  };
  setTimeout(autoTools, 20 * 1000).unref();
  setInterval(autoTools, 6 * 3600 * 1000).unref();
  // Omni lui-même (0.37) : recherche au démarrage (si coché), puis dès que le délai choisi est passé (vérifié toutes les 30 minutes).
  setTimeout(() => { appUpdateTick(true); }, 25 * 1000).unref();
  setInterval(() => { appUpdateTick(false); }, 30 * 60 * 1000).unref();
}

// Écran sur lequel se trouve la fenêtre (ou l'écran principal) : taille « logique » (comme Windows la voit) et échelle de Windows.
// Accélération graphique du moteur d'affichage (sans rien d'identifiant) : « matérielle » ou « logicielle ».
function gpuSummary() {
  try {
    const st = typeof app.getGPUFeatureStatus === 'function' ? app.getGPUFeatureStatus() : null;
    if (!st) return '';
    const hw = v => /^enabled/i.test(String(v || ''));
    return 'composition ' + (hw(st.gpu_compositing) ? 'matérielle' : 'logicielle') + ', rastérisation ' + (hw(st.rasterization) ? 'matérielle' : 'logicielle') + ', WebGL ' + (hw(st.webgl) ? 'activé' : 'désactivé');
  } catch (e) { return ''; }
}

// Sur quel écran se trouve la fenêtre (numéro, résolution, fréquence) : sert à comparer les mesures de fluidité entre écrans.
function windowScreenInfo() {
  try {
    if (!(win && !win.isDestroyed() && screen.getDisplayMatching && screen.getAllDisplays)) return null;
    const d = screen.getDisplayMatching(win.getBounds());
    const all = screen.getAllDisplays();
    const index = all.findIndex(x => x.id === d.id);
    return { index: index >= 0 ? index + 1 : 0, count: all.length, width: Math.round(d.size.width * (d.scaleFactor || 1)), height: Math.round(d.size.height * (d.scaleFactor || 1)), hz: Number(d.displayFrequency) || 0 };
  } catch (e) { return null; }
}

// Fréquence (Hz) de l'écran où se trouve la fenêtre, 0 si inconnue ; envoyée à la page à chaque changement (fenêtre déplacée sur un autre écran,
// écran changé) : les animations d'Omni suivent cette fréquence (voir shared/framerate.js).
let lastDisplayHz = -1;
function windowDisplayHz() {
  const w = windowScreenInfo();
  return w && w.hz > 0 ? w.hz : 0;
}
function sendDisplay(force) {
  try {
    if (!(win && !win.isDestroyed())) return;
    const hz = windowDisplayHz();
    if (!force && hz === lastDisplayHz) return;
    lastDisplayHz = hz;
    win.webContents.send('display', { hz });
  } catch (e) { /* fenêtre en fermeture */ }
}

// Échelle de l'interface en clair pour la page « Système » : écran réel, repère (1080p, 1440p, 4K…), proportions (16/9, 21/9, 32/9…),
// zoom appliqué et taille de la page virtuelle que voit l'interface.
function scaleInfo() {
  try {
    const d = currentDisplay();
    const pw = Math.round(d.width * d.dsf), ph = Math.round(d.height * d.dsf);
    const info = uiscale.describe({ width: pw, height: ph, zoom: uiZoom, method: SCALE_METHOD });
    info.physical = { width: pw, height: ph };
    info.logical = { width: d.width, height: d.height };
    if (win && !win.isDestroyed()) { const c = win.getContentSize(); info.virtual = { width: Math.round(c[0] / uiZoom), height: Math.round(c[1] / uiZoom) }; }
    else info.virtual = uiscale.virtualSize(d.width, d.height, uiZoom);
    info.windowsScale = d.dsf;
    info.pref = scalePref() || 'auto';
    return info;
  } catch (e) { return null; }
}

function displayInfo(d) {
  return { width: d.size.width, height: d.size.height, dsf: d.scaleFactor || 1, work: d.workAreaSize || d.size };
}

function currentDisplay() {
  try {
    const d = win && !win.isDestroyed() && screen.getDisplayMatching ? screen.getDisplayMatching(win.getBounds()) : (screen.getPrimaryDisplay ? screen.getPrimaryDisplay() : null);
    if (d && d.size) return displayInfo(d);
  } catch (e) { /* écran inconnu : valeurs par défaut */ }
  return { width: 1920, height: 1080, dsf: 1, work: { width: 1920, height: 1080 } };
}

// 0.38.2 : dernière position de la fenêtre, si elle est encore visible sur un écran branché (sinon rien : ouverture habituelle, au centre).
// Pas en mode console (plein écran, comme avant).
function restoredWindowPlace(mode) {
  try {
    if (mode === 'console' || !service || !service.settings.windowState) return null;
    const all = screen.getAllDisplays().map(d => ({ id: d.id, bounds: d.bounds, workArea: d.workArea }));
    const p = windowstate.pick(service.settings.windowState, all);
    if (!p) { log('Fenêtre : la dernière position n\'est plus visible sur les écrans branchés, ouverture au centre.'); return null; }
    const d = screen.getAllDisplays().find(x => x.id === p.displayId);
    return d && d.size ? { bounds: p.bounds, maximized: p.maximized, display: displayInfo(d) } : null;
  } catch (e) { return null; }
}

// Enregistre la position et la taille (jamais en plein écran, réduite ou fermée) ; seulement si ça a changé.
let placeTimer = null;
function rememberWindowPlace() {
  try {
    if (!win || win.isDestroyed() || !service) return;
    if (!windowstate.shouldSave({ destroyed: false, fullScreen: win.isFullScreen(), minimized: win.isMinimized(), console: uiMode === 'console' })) return;
    const snap = windowstate.snapshot({ maximized: win.isMaximized(), bounds: win.getBounds(), normalBounds: win.getNormalBounds() });
    if (!snap) return;
    const old = service.settings.windowState;
    if (old && old.x === snap.x && old.y === snap.y && old.width === snap.width && old.height === snap.height && old.maximized === snap.maximized) return;
    service.saveSettings({ windowState: snap }).catch(() => { /* pas grave : on réessaiera au prochain déplacement */ });
  } catch (e) { /* fenêtre en fermeture */ }
}
function rememberWindowPlaceSoon() {
  clearTimeout(placeTimer);
  placeTimer = setTimeout(rememberWindowPlace, 700);
}

// 0.40 : la taille choisie dépend du mode : « uiScale » pour le bureau, « uiScaleConsole » pour la console (l'un ne touche pas l'autre).
function scalePref() {
  const s = service && service.settings;
  return s ? (uiMode === 'console' ? s.uiScaleConsole : s.uiScale) : undefined;
}

function scaleFor(display, prefOverride) {
  // Mode console : l'échelle suit la taille réelle de la fenêtre (pas seulement celle de l'écran), en direct.
  let ww, wh;
  if (uiMode === 'console') {
    try { if (win && !win.isDestroyed()) { const c = win.getContentSize(); ww = c[0]; wh = c[1]; } } catch (e) { /* taille inconnue : celle de l'écran */ }
  }
  return uiscale.computeScale({ width: display.width, height: display.height, winWidth: ww, winHeight: wh, dsf: display.dsf, mode: uiMode, pref: prefOverride || scalePref(), method: SCALE_METHOD });
}

// 1.4.8 : seule une entrée d'Omni qui visait l'ancien programme est touchée, et jamais pendant que Steam est ouvert (il réécrit sa liste
// en se fermant) : ce sera fait à un prochain démarrage. L'ancienne liste est gardée à côté (.omni-bak).
async function moveSteamEntry() {
  const steamDir = await service.steamDirectory();
  if (!steamDir) return;
  const todo = [];
  for (const u of (await fsp.readdir(path.join(steamDir, 'userdata'))).filter(x => /^\d+$/.test(x))) {
    const file = path.join(steamDir, 'userdata', u, 'config', 'shortcuts.vdf');
    try {
      const before = await fsp.readFile(file);
      const after = steamshortcut.renameExe(before, process.execPath);
      if (after) todo.push({ file, before, after });
    } catch (e) { /* pas de liste, ou liste illisible : on n'y touche pas */ }
  }
  if (!todo.length) return;
  if (/steam\.exe/i.test((await defaultExec('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH'], { timeout: 10000 })).stdout)) return;
  for (const t of todo) { await fsp.writeFile(t.file + '.omni-bak', t.before); await fsp.writeFile(t.file, t.after); }
  log('Steam : l\'entrée « Omni » vise maintenant le nouveau programme.');
}

// « Démarrer Omni avec Windows » : une entrée dans la liste des programmes de démarrage de CET utilisateur (aucun droit administrateur).
// Version installée : on lance l'exécutable ; version « Demarrer.bat » : on lance Electron avec le dossier de l'application.
function applyAutostart() {
  if (process.platform === 'linux') {   // 0.38 : Linux, un fichier .desktop dans ~/.config/autostart (voir core/autostart.js)
    try {
      const want = !!(service && service.settings && service.settings.autoStartOs);
      const info = { env: sysEnv, home: os.homedir(), execPath: process.execPath, appPath: app.getAppPath(), isPackaged: app.isPackaged, appImage: want ? stableAppImage(process.env.APPIMAGE || '') : (process.env.APPIMAGE || ''), command: FLAT ? FLAT.command : null };
      const plan = autostart.plan(info);
      const r = autostart.apply(want ? plan : Object.assign({}, plan, plan.file ? {} : autostart.fileOnly(info)), want, fs);
      log('Démarrage avec le système : ' + (want ? 'activé' : 'désactivé') + (r.changed ? ' (fichier ' + (want ? 'écrit' : 'retiré') + ').' : '.'));
    } catch (e) {
      log('Démarrage avec le système : impossible de modifier (' + (e && e.message ? e.message : e) + ').');
    }
    return;
  }
  if (process.platform !== 'win32' || typeof app.setLoginItemSettings !== 'function') return;
  try {
    const want = !!(service && service.settings && service.settings.autoStartOs);
    app.setLoginItemSettings({ openAtLogin: want, name: 'fr.omnigaming.app', path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
    log('Démarrage avec Windows : ' + (want ? 'activé' : 'désactivé') + '.');
  } catch (e) {
    log('Démarrage avec Windows : impossible de modifier (' + (e && e.message ? e.message : e) + ').');
  }
}

// 0.40.3 (Linux) : adresse STABLE de l'AppImage (lien ~/.local/share/omni-gaming/OmniGaming.AppImage). Le raccourci du menu et le démarrage automatique
// visent ce lien : une mise à jour ne change que sa cible. Si le lien est impossible (dossier en lecture seule…), on vise le vrai fichier comme avant.
function stableAppImage(appImage) {
  if (process.platform !== 'linux' || !appImage) return appImage || '';
  const t = stablelink.execTarget(appImage, { env: process.env, home: os.homedir() }, fs);
  if (t.link.ok && t.link.changed) log('AppImage : adresse stable ' + t.link.link + ' → ' + path.basename(appImage) + '.');
  else if (!t.link.ok) log('AppImage : adresse stable impossible (' + t.link.reason + ') : le raccourci vise directement ' + path.basename(appImage) + '.');
  return t.exec;
}

// Linux, lancé depuis une AppImage (0.38) : raccourci « Omni » dans le menu des applications, avec le logo. C'est ce qui permet de l'épingler à la barre des tâches.
// Réglage « menuEntry » (activé par défaut) ; décoché, on retire nos deux fichiers.
function applyMenuEntry() {
  if (process.platform !== 'linux' || FLAT) return;   // Flatpak : le raccourci du menu est fourni par le Flatpak lui-même
  try {
    const want = !service || !service.settings || service.settings.menuEntry !== false;
    const info = { env: process.env, home: os.homedir(), appImage: process.env.APPIMAGE || '', iconSource: path.join(__dirname, 'assets', 'icon.png') };
    if (want) {
      if (!info.appImage) return;   // lancé autrement (dossier + demarrer.sh) : pas d'AppImage à viser
      const r = desktopentry.apply(desktopentry.plan(Object.assign({}, info, { execPath: stableAppImage(info.appImage) })), true, fs);
      if (r.skipped) log('Menu des applications : raccourci géré par un outil AppImage, laissé tel quel.');
      if (r.changed) log('Menu des applications : raccourci Omni mis à jour (épinglable à la barre des tâches).');
    } else {
      const r = desktopentry.apply(desktopentry.paths(info) || {}, false, fs);
      stablelink.remove(info, fs);
      if (r.changed) log('Menu des applications : raccourci Omni retiré.');
    }
  } catch (e) {
    log('Menu des applications : impossible de modifier (' + (e && e.message ? e.message : e) + ').');
  }
}

// Applique la taille de l'interface (grand écran, petit écran, mode console) : tout est agrandi ou réduit d'un coup.
function applyUiScale() {
  if (!win || win.isDestroyed()) return uiZoom;
  const d = currentDisplay();
  uiZoom = scaleFor(d);
  try { win.webContents.setZoomFactor(uiZoom); } catch (e) { log('Zoom : ' + e.message); }
  // La fenêtre ne doit pas devenir trop petite pour la mise en page une fois l'interface agrandie.
  try {
    const mw = Math.min(Math.round(940 * uiZoom), d.work.width), mh = Math.min(Math.round(640 * uiZoom), d.work.height);
    win.setMinimumSize(mw, mh);
  } catch (e) { /* fenêtre en cours de fermeture */ }
  return uiZoom;
}

// 1.3.13 (retour d'essai, page sur un autre écran) : après « Select » maintenu, la manette est à Omni, que le système lui donne la main ou non.
let holdLimit = null;
const padHold = createPadHold({
  change: on => {
    // Si le système n'a jamais donné la main à Omni, il ne saura pas qu'on est parti ailleurs : la manette est rendue au bout de 3 minutes.
    clearTimeout(holdLimit);
    if (on) { holdLimit = setTimeout(() => { if (!windowFront()) padHold.release(); }, 3 * 60000); if (holdLimit.unref) holdLimit.unref(); }
    emulateFocus(on);
    if (mediaCtl) mediaCtl.hold(on);   // la page, elle, n'écoute plus la manette
    log(on ? 'Multimédia : la manette est pour Omni (la page reste ouverte).' : 'Multimédia : la manette n\'est plus retenue par Omni.');
    sendFocus();
    if (!on && win && !win.isDestroyed()) win.webContents.send('media', { type: 'hold', on: false });   // le bandeau du mode bureau se retire
  }
});
// Pendant ce temps, la page d'Omni se croit au premier plan : le cadre de sélection reste visible et la manette n'est pas renvoyée à la page.
function emulateFocus(on) {
  try {
    const d = win && !win.isDestroyed() && win.webContents.debugger;
    if (!d) return;
    const send = () => d.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: on });
    if (on) { if (!d.isAttached()) d.attach('1.3'); send().catch(e => log('Focus : ' + (e && e.message))); }
    else if (d.isAttached()) send().catch(() => {}).then(() => { try { if (!padHold.held()) d.detach(); } catch (e) { /* fenêtre fermée */ } });
  } catch (e) { log('Focus : ' + (e && e.message)); }
}
function sendFocus() {
  try { if (win && !win.isDestroyed()) win.webContents.send('winfocus', { focused: windowFront() || padHold.held() }); } catch (e) { /* fenêtre en fermeture */ }
}

// La fenêtre d'Omni est-elle devant (visible, non réduite, avec le focus du système) ?
function windowFront() {
  try { return !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()); } catch (e) { return true; }
}

// 1.0 : Ctrl + R demande « Redémarrer Omni ? » (jamais de rechargement de la page : le menu est supprimé, et sur une boutique ce serait la page web qui se rechargerait).
// Ces deux fonctions sont au niveau du fichier : createWindow() (écoute des touches de la fenêtre) ET le démarrage (vues des boutiques) s'en servent.
// (1.0, corrigé après un retour : elles étaient déclarées dans start() seulement, donc « isCtrlR is not defined » à CHAQUE touche pressée dans la fenêtre.)
function askRestart() {
  if (!win || win.isDestroyed()) return;
  try { focusMain(); } catch (e) { /* la fenêtre répondra quand même */ }
  win.webContents.send('askRestart');
}
// 1.1.3 : la combinaison de « Redémarrer » est réglable (Options) ; « Ctrl+R » tant que rien n'a été choisi.
function isCtrlR(input) {
  if (!input || input.type !== 'keyDown') return false;
  const set = typeof service !== 'undefined' && service && service.settings && service.settings.keys;
  const want = set && typeof set.restart === 'string' ? set.restart : 'Ctrl+R';
  const key = String(input.key);
  const combo = (input.control ? 'Ctrl+' : '') + (input.alt ? 'Alt+' : '') + (input.shift ? 'Shift+' : '') + (input.meta ? 'Meta+' : '') + (key.length === 1 ? key.toUpperCase() : key);
  return !!want && combo === want;
}

// 1.4.11 (audit) : l'affichage d'Omni s'est arrêté (mémoire, carte graphique) : la fenêtre restait vide. La page est rouverte, dans le même mode (bureau ou
// console) ; rien n'est perdu, tout est gardé par le programme principal. Trois arrêts en une minute : Omni propose de redémarrer au lieu d'insister.
let uiStops = [], leaving = false;   // leaving : Omni est en train de se fermer
function uiGone(reason) {
  log('Interface arrêtée : ' + reason);
  if (reason === 'clean-exit' || leaving || !win || win.isDestroyed()) return;
  const now = Date.now();
  uiStops = uiStops.filter(t => now - t < 60000).concat(now);
  if (uiStops.length < 3) {
    START_MODE = uiMode === 'console' ? 'console' : 'bureau';
    setTimeout(() => {
      if (leaving || !win || win.isDestroyed()) return;
      log('Interface rouverte.');
      win.webContents.reload();
    }, 400);
    return;
  }
  dialog.showMessageBox({
    type: 'warning', title: 'Omni', noLink: true, defaultId: 0, cancelId: 1, buttons: [i18n.tr('Redémarrer Omni'), i18n.tr('Quitter Omni')],
    message: i18n.tr('L\'affichage d\'Omni s\'arrête sans cesse.'),
    detail: i18n.tr('Tes jeux et tes réglages sont gardés. Si cela recommence, mets à jour le pilote de ta carte graphique.')
  }).then(r => { if (r && r.response === 0 && typeof crashRestart === 'function') crashRestart(); else app.quit(); }).catch(() => {});
}

function focusMain() {
  try {
    if (!win || win.isDestroyed()) return;
    if (!win.isFocused()) win.focus();
    win.webContents.focus();
  } catch (e) { log('Focus : ' + (e && e.message ? e.message : e)); }
}

// La vue d'une boutique est une fenêtre à part : ses bornes sont en pixels de la fenêtre, pas de la page zoomée.
// Un rectangle reçu de la page : seulement des nombres (le zoom est appliqué par celui qui place la vue).
function toSize(r) {
  if (!r || typeof r !== 'object') return null;
  const n = v => Math.max(0, Math.round(Number(v) || 0));
  return { x: n(r.x), y: n(r.y), width: n(r.width), height: n(r.height) };
}
function toWindowRect(r) {
  if (!r || typeof r !== 'object') return r;
  const k = v => Math.round((Number(v) || 0) * uiZoom);
  return { x: k(r.x), y: k(r.y), width: k(r.width), height: k(r.height) };
}

function createWindow() {
  // 0.40.3 : le mode demandé par le dernier arrêt passe avant le réglage « démarrer en mode console » (--omni-bureau ouvre le bureau même si ce réglage est actif).
  const asked = takeNextStart(process.argv);
  if (asked) START_MODE = asked;
  removeOnceEntry();
  log('Démarrage : mode demandé par le redémarrage : ' + (START_MODE ? START_MODE : 'non') + '.');
  uiMode = START_MODE === 'bureau' ? 'bureau' : (service.settings.consoleAutoStart || START_MODE === 'console' ? 'console' : 'bureau');
  // 0.40.2 : les quatre thèmes réservés au mode console (Sombre / Clair PS5, Sombre / Clair Xbox Series) comptent quand on démarre directement en console.
  const ownTheme = uiMode === 'console' ? service.settings.consoleTheme : '';   // 1.1.2 : thème propre au mode console
  const consoleTheme = ownTheme ? palette.CONSOLE_THEMES.find(c => c.id === ownTheme) : null;
  const theme = consoleTheme ? consoleTheme.id : (ownTheme || service.settings.theme);
  const place = restoredWindowPlace(uiMode);   // 0.38.2 : { bounds, maximized, display } ou null
  // 0.40.3 : le mode console s'ouvre sur le dernier écran choisi (« Changer d'écran ») s'il est encore branché, sinon sur l'écran habituel.
  let consoleAt = null;
  if (uiMode === 'console') {
    try {
      const saved = service.settings.consoleScreen;
      if (saved) {
        const d = screensCore.match(saved, screen.getAllDisplays());
        if (d) { consoleAt = { rect: screensCore.targetRect(d.bounds), display: displayInfo(d) }; log('Écran de la console : écran mémorisé retrouvé.'); }
        else log('Écran de la console : l\'écran mémorisé n\'est plus branché, ouverture sur l\'écran habituel.');
      }
    } catch (e) { consoleAt = null; }
  }
  const first = place ? place.display : (consoleAt ? consoleAt.display : currentDisplay());
  uiZoom = scaleFor(first);
  const width = place ? place.bounds.width : Math.min(Math.round(1440 * uiZoom), first.work.width);
  const height = place ? place.bounds.height : Math.min(Math.round(900 * uiZoom), first.work.height);
  win = new BrowserWindow(Object.assign({
    width, height, minWidth: Math.min(Math.round(940 * uiZoom), first.work.width), minHeight: Math.min(Math.round(640 * uiZoom), first.work.height),
    fullscreen: uiMode === 'console',
    show: false,
    backgroundColor: consoleTheme ? palette.derive(consoleTheme).vars['--bg'] : (theme === 'perso' || /^x\d+$/.test(String(theme)) || palette.THEME_PRESETS.some(p => p.id === theme)) ? palette.derive(theme === 'perso' ? service.settings.customTheme : (palette.THEME_PRESETS.find(p => p.id === theme) || (service.settings.themeExtras || []).find(x => x.id === theme) || {})).vars['--bg'] : (theme === 'clair' ? '#F3F4F8' : (theme === 'noir' ? '#000000' : '#0E1014')),
    title: i18n.tr('Omni'),
    // Windows : le fichier .ico (plusieurs tailles) donne une icône nette dans la barre des tâches.
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      autoplayPolicy: 'no-user-gesture-required'   // les petits sons du mode console doivent marcher à la manette, sans clic préalable
    }
  }, place ? { x: place.bounds.x, y: place.bounds.y } : (consoleAt ? { x: consoleAt.rect.x, y: consoleAt.rect.y } : {})));
  if (place) log('Fenêtre : dernière position reprise (' + place.bounds.width + '×' + place.bounds.height + ' en ' + place.bounds.x + ', ' + place.bounds.y + (place.maximized ? ', agrandie' : '') + ').');
  if (place && place.maximized) { try { win.maximize(); } catch (e) { /* tant pis : taille normale */ } }
  win.once('ready-to-show', () => { win.show(); if (START_MODE === 'console') bringToFront(); });
  // 1.1.3 : la durée du démarrage est notée (mesurée sur le vrai PC), pour voir ce qui mérite d'être accéléré.
  win.once('show', () => log('Démarrage : fenêtre affichée ' + process.uptime().toFixed(1) + ' s après le lancement.'));
  // 0.40.3 : l'icône de la barre des tâches (et de la relance depuis la barre) est celle du programme, pas celle d'un ancien raccourci épinglé.
  try {
    const bat = app.isPackaged ? '' : path.join(app.getAppPath(), 'Demarrer.bat');   // version zip : la relance passe par lui
    const details = require('./core/wintaskbar').appDetails({ platform: process.platform, packaged: app.isPackaged, execPath: process.execPath,
      iconFile: winIconFile(), launcher: bat && fs.existsSync(bat) ? bat : '',
      appId: ZIP_WIN ? zipshortcut.ZIP.appId : undefined });
    if (details && typeof win.setAppDetails === 'function') win.setAppDetails(details);
  } catch (e) { log('Icône de la barre des tâches : ' + (e && e.message ? e.message : e)); }
  for (const ev of ['move', 'resize', 'maximize', 'unmaximize']) win.on(ev, rememberWindowPlaceSoon);   // 0.38.2 : mémoire de la position
  win.webContents.on('did-finish-load', applyUiScale);
  win.webContents.on('did-finish-load', () => sendDisplay(true));
  let resizeTimer = null;
  const soon = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(applyUiScale, 80); };
  win.on('resize', soon);
  let moveTimer = null;
  const moved = () => { clearTimeout(moveTimer); moveTimer = setTimeout(() => sendDisplay(false), 250); };
  win.on('move', moved);
  win.on('moved', moved);
  win.on('enter-full-screen', soon);
  win.on('leave-full-screen', soon);
  // Au premier plan ou non (un jeu qui s'ouvre, Alt+Tab…) : la page en a besoin pour ignorer la manette quand Omni n'est pas devant.
  // Le focus passé à une vue de boutique ne compte pas : la fenêtre, elle, reste au premier plan.
  win.on('blur', () => padHold.blur());
  for (const ev of ['focus', 'blur', 'minimize', 'restore', 'show', 'hide']) win.on(ev, sendFocus);
  win.webContents.on('did-finish-load', sendFocus);
  // 1.2.16 : les pages de discussion savent si elles sont vraiment à l'écran (sinon Discord croyait la conversation regardée et ne prévenait pas).
  for (const ev of ['focus', 'blur', 'minimize', 'restore', 'show', 'hide']) win.on(ev, () => { if (shopView && shopView.screenChanged) shopView.screenChanged(); });
  win.on('focus', () => notices.clear());   // 2.1.1 : plus de pastille qui s'additionne sur l'icône (GNOME)
  // 1.1.2 : en revenant d'un launcher, on regarde tout de suite si le jeu demandé est installé.
  win.on('focus', () => {
    if (!service) return;
    service.checkPendingInstalls().catch(e => log('Vérification des installations : ' + (e && e.message ? e.message : e)));
    service.checkRemovedInstalls().catch(e => log('Vérification des jeux retirés : ' + (e && e.message ? e.message : e)));   // 1.1.4
    service.checkRunningNow();   // 1.2.15 : un jeu qu'on vient de fermer est reconnu tout de suite
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('render-process-gone', (_e, d) => uiGone(d && d.reason));
  // 1.1.10 (demandé) : plus de raccourci vers les outils de diagnostic (F12, Ctrl+Maj+I) ; seul Ctrl+R reste intercepté.
  win.webContents.on('before-input-event', (e, input) => {
    if (isCtrlR(input)) { e.preventDefault(); askRestart(); return; }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('close', () => { rememberWindowPlace(); });   // 0.38.2 : dernière position, avant que la fenêtre se ferme ou se cache
  win.on('close', e => { trayMode.onWindowClose(e); });
  win.on('session-end', () => trayMode.markQuitting());   // arrêt ou fermeture de session Windows : ne rien retenir
  win.on('closed', () => { win = null; clearTimeout(resizeTimer); clearTimeout(moveTimer); clearTimeout(placeTimer); });
}

function registerIpc(dataDir, dataState) {
  // 1.1.10 (audit S4) : seule la page d'Omni (sa fenêtre principale, son cadre principal) peut appeler.
  const trusted = event => {
    const frame = event.senderFrame;
    return !!(win && !win.isDestroyed() && event.sender === win.webContents && frame && !frame.parent && String(frame.url).startsWith('file://'));
  };
  const on = (name, fn) => ipcMain.handle('api:' + name, async (event, ...args) => {
    if (!trusted(event)) throw new Error('Appel refusé.');
    try {
      return privacy.noAccount(await fn(...args));
    } catch (e) {
      log('Erreur dans ' + name + ' : ' + (e && e.stack ? e.stack : e));
      return { ok: false, message: plainError(e) };   // 1.3.12 : mots simples, sans chemin ni nom d'utilisateur
    }
  });

  on('getState', async () => {
    await Promise.race([linuxTrayCheck, new Promise(r => { const t = setTimeout(r, 2500); if (t.unref) t.unref(); })]);   // jamais d'attente sans fin
    return Object.assign(service.getState(), { platform: process.platform, flatpak: !!FLAT, trayHost: linuxTrayOk, appImage: PACK === 'AppImage', startConsole: START_MODE === 'console', startDesktop: START_MODE === 'bureau', scaleMethod: SCALE_METHOD, winFocused: windowFront() || padHold.held(), displayHz: windowDisplayHz() });
  });
  // 1.0 : la langue a changé dans la page : le processus principal la suit (boîtes de dialogue, menu de la zone de notification).
  on('languageChanged', (l) => { const v = i18n.setLang(String(l || '')); try { if (shopView && shopView.setLang) shopView.setLang(); } catch (e) { /* sans gravité */ } try { trayMode.relabel(); } catch (e) { /* sans gravité */ } return { ok: true, lang: v }; });
  on('saveSettings', async p => {
    if (p && typeof p === 'object') delete p.screenPrimaryMemo;   // écrit seulement par le programme principal (écran principal)
    const r = await service.saveSettings(p);
    if (p && typeof p === 'object' && p.autoStartOs !== undefined) applyAutostart();   // « Démarrer avec Windows »
    if (p && typeof p === 'object' && p.menuEntry !== undefined) applyMenuEntry();
    trayMode.onSettingsSaved(p);   // réglage coupé : plus d'icône inutile
    if (p && typeof p === 'object' && (p.uiScale !== undefined || p.uiScaleConsole !== undefined)) applyUiScale();   // « Taille de l'interface » : effet immédiat
    if (p && typeof p === 'object' && p.blockPasskeys !== undefined) reapplyPasskeyPolicy();   // s'applique au prochain chargement de page
    return r;
  });
  on('loadAchievements', (id, index) => service.loadAchievements(String(id), Number(index)));
  on('achievementsDiagnose', (id) => service.achievementsDiagnose(id ? String(id) : ''));
  // Pop-up « Nouveautés » (0.38.2) : force = true pour le rouvrir à la demande (Options › Outils) ; sinon seulement ce qui n'a pas encore été vu.
  on('whatsNew', (force) => {
    const version = app.getVersion();
    const seen = service.settings.whatsNewSeen || '';
    if (force !== true && service.getState().onboardingPending) return { ok: true, version, seen, notes: [] };   // 1.0 : pendant l'écran de bienvenue, pas de pop-up par-dessus
    return { ok: true, version, seen, notes: force === true ? nouveautes.latest(version, nouveautes.MAX_SHOWN) : nouveautes.pending(seen, version) };
  });
  on('whatsNewSeen', async () => { await service.saveSettings({ whatsNewSeen: app.getVersion() }); return { ok: true }; });
  on('ensureStoreImages', id => service.ensureStoreImages(String(id)));
  on('installSize', id => service.installSize(String(id)));
  // 2.1.1 (demandé) : la synchronisation actualise aussi les prix de la liste de souhaits (en arrière-plan, sans la retarder).
  on('syncAll', async () => {
    const r = await service.syncAll();
    if (extras && extras.wishlist().length) {
      extras.wishPrices(service.settings.freeAlerts !== false)
        .then(() => { if (win && !win.isDestroyed()) win.webContents.send('wish-prices'); })
        .catch(e => log('Liste de souhaits : ' + (e && e.message ? e.message : e)));
    }
    return r;
  });
  on('detectionTest', () => service.detectionTest());
  on('diskSearchNow', () => service.diskSearchNow());
  on('storageOverview', () => service.storageOverview());
  // 1.2.6 : launchers installés ou manquants ; l'installation ne part que sur un clic.
  on('launchersList', () => launchers().list());
  on('launchersInstall', (id) => launchers().install(String(id)));
  on('pcState', () => pcSetup().state());
  on('pcDetect', () => pcSetup().detect());
  on('pcInstall', (ids, opts) => pcSetup().install(ids, opts && typeof opts === 'object' ? opts : null));
  on('pcStop', () => pcSetup().stop());
  on('pcApply', (ids, opts) => pcSetup().applySettings(ids, opts && typeof opts === 'object' ? opts : {}));
  on('pcSystemUpdate', () => (process.platform === 'linux' && pcSetup().systemUpdate ? pcSetup().systemUpdate() : { ok: false }));   // GLF OS
  on('pcUndo', (id) => pcSetup().undo(typeof id === 'string' ? id : ''));   // 2.1.1 (Linux) : un seul réglage, ou tous
  on('pcBloatList', () => pcSetup().bloatList());
  on('pcBloatRemove', (ids) => pcSetup().bloatRemove(ids));
  on('pcDisks', (asAdmin) => pcSetup().disks(!!asAdmin));
  on('pcFormat', (req) => pcSetup().format(req && typeof req === 'object' ? req : {}));
  on('pcDisk', (req) => (process.platform === 'linux' && pcSetup().diskAction ? pcSetup().diskAction(req && typeof req === 'object' ? req : {}) : { ok: false }));
  on('pcWindowsUpdates', () => pcSetup().windowsUpdates());
  // 2.0.1 (demandé) : mises à jour de Windows installées depuis Omni, compte local, Explorateur, reprise après un plantage.
  on('pcWuOptions', (req) => pcSetup().wuOptions(req && typeof req === 'object' ? req : {}));
  on('pcWuInstall', (req) => pcSetup().wuInstall(req && typeof req === 'object' ? req : {}));
  on('pcRestart', async (req) => {
    if (req && req.reopen) await reopenOnce();
    return pcSetup().restart();
  });
  on('pcCreateAccount', (req) => pcSetup().createAccount(req && typeof req === 'object' ? req : {}));
  on('pcExplorer', (action) => pcSetup().explorer(String(action || '')));
  // Sous Linux, l'assistant ne garde pas de reprise.
  const pcHere = process.platform === 'win32' || process.platform === 'linux';   // 2.1.1 : la reprise marche aussi sous Linux
  on('pcResumeGet', () => (pcHere ? pcSetup().resumeLoad() : { ok: true, state: null }));
  on('pcResumeSave', (state) => (pcHere ? pcSetup().resumeSave(state) : { ok: false }));
  on('pcResumeClear', () => (pcHere ? pcSetup().resumeClear() : { ok: true }));
  on('pcUpgradeAll', (opts) => pcSetup().upgradeAll(opts));
  on('pcUpgradeList', () => (process.platform === 'linux' ? pcSetup().upgradeList() : { ok: false }));   // 2.1.1
  on('pcOpen', (what) => pcSetup().openWindows(String(what || '')));
  on('launchersPage', async (id) => {
    const url = launchers().page(String(id));
    if (!url) return { ok: false, message: 'Launcher inconnu.' };
    await shell.openExternal(url);
    return { ok: true };
  });
  on('systemInfo', () => service.systemInfo());
  // Mode console : plein écran + grande interface. Le retour au mode bureau quitte le plein écran.
  on('consoleMode', enter => {
    if (!win || win.isDestroyed()) return { ok: false, message: 'Fenêtre indisponible.' };
    const on = enter === true;
    uiMode = on ? 'console' : 'bureau';
    try { win.setFullScreen(on); } catch (e) { log('Plein écran : ' + e.message); }
    return { ok: true, console: on, zoom: applyUiScale() };
  });
  // 1.0 : le PC a-t-il une batterie ? (indicateur de la console : seulement sur un PC portable). Réponse gardée : on ne la demande qu'une fois.
  let batteryAnswer = null;
  on('hasBattery', async () => {
    if (batteryAnswer === null) batteryAnswer = batteryCore.hasBattery({ platform: process.platform, exec: sysExec, readdir: fsp.readdir, readFile: (f) => fsp.readFile(f, 'utf8') });
    try { return { ok: true, present: !!(await batteryAnswer) }; } catch (e) { batteryAnswer = null; return { ok: true, present: false }; }
  });
  // 1.2.13 (Linux) : sur batterie ou branché, pour « Économie d'énergie » (null ailleurs : Chromium le sait).
  on('batteryState', async () => ({ ok: true, state: process.platform === 'linux' ? await batteryCore.linuxState({ readdir: fsp.readdir, readFile: f => fsp.readFile(f, 'utf8') }) : null }));
  // 0.40.3 : « Changer d'écran » (mode console). La liste suit les écrans branchés ; le déplacement quitte le plein écran, pose la fenêtre sur l'écran visé,
  // puis repasse en plein écran (c'est la seule façon fiable sous Windows). Sous Wayland, Electron ne sait pas poser une fenêtre : on le dit (« unsupported »)
  // et l'interface propose de passer par le mode bureau.
  on('listScreens', () => {
    try {
      const all = screen.getAllDisplays();
      const here = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
      const primaryId = screen.getPrimaryDisplay().id;
      const set = (service && service.settings) || {};
      const memo = set.screenPrimaryMemo || null;
      const before = memo ? primaryCore.findDisplay(memo.before, all) : null;
      return {
        ok: true, screens: screensCore.describe(all, { hereId: here && here.id, primaryId }), wayland: screensCore.waylandLikely(process.platform, process.env), confirmSeconds: screensCore.CONFIRM_SECONDS,
        primary: { supported: primaryCore.supported(process.platform, sysEnv), follow: set.screenPrimaryFollow === true, canRestore: !!before }
      };
    } catch (e) { return { ok: false, screens: [], message: e && e.message ? e.message : String(e) }; }
  });
  // primaryId (facultatif) : au retour « écran d'avant », l'écran principal redevient celui d'avant le déplacement.
  on('moveToScreen', async (id, primaryId) => {
    if (!win || win.isDestroyed()) return { ok: false, message: 'Fenêtre indisponible.' };
    const wait = (ev, ms) => new Promise(res => {
      let done = false;
      const f = () => { if (done) return; done = true; clearTimeout(t); res(true); };
      const t = setTimeout(() => { if (done) return; done = true; try { win.removeListener(ev, f); } catch (e) { /* fermée */ } res(false); }, ms);
      win.once(ev, f);
    });
    const pause = ms => new Promise(r => setTimeout(r, ms));
    try {
      const all = screen.getAllDisplays();
      const target = all.find(d => d.id === Number(id));
      if (!target) return { ok: false, message: 'Cet écran n\'est plus branché.' };
      const hereId = () => screen.getDisplayMatching(win.getBounds()).id;
      const before = hereId();
      const previousPrimaryId = screen.getPrimaryDisplay().id;
      const follow = service && service.settings.screenPrimaryFollow === true;
      const back = Number.isFinite(Number(primaryId)) ? all.find(d => d.id === Number(primaryId)) : null;
      if (before === target.id) {
        const p = follow ? await makePrimary(target) : null;   // déjà sur cet écran : il devient quand même le principal si l'option est activée
        return { ok: true, same: true, previousId: before, previousPrimaryId, primary: p };
      }
      log('Changer d\'écran : de l\'écran ' + before + ' vers ' + target.id + ' (' + (screensCore.signature(target) || {}).width + '×' + (screensCore.signature(target) || {}).height + ').');
      const wasFull = win.isFullScreen();
      // 2.1.1 (changement d'écran trop lent) : l'écoute est posée AVANT la demande. Sous Windows l'événement part
      // tout de suite, et on attendait pour rien deux fois 2 secondes. Si l'événement ne vient pas, l'état de la fenêtre fait foi.
      // 2.1.4 (signalé : le déplacement échouait sous Windows) : si l'essai rapide rate, un second essai reprend les temps d'attente
      // d'avant la 2.1.1 (lents, mais qui passaient).
      const until = (ev, on, ask, slow) => {
        if (slow) { ask(); return wait(ev, 2000).then(() => pause(120)); }
        const seen = wait(ev, 1500);
        ask();
        return Promise.race([seen, (async () => { for (let i = 0; i < 30 && win.isFullScreen() !== on; i++) await pause(50); await pause(90); })()]);
      };
      const attempt = async (slow) => {
        if (wasFull) await until('leave-full-screen', false, () => win.setFullScreen(false), slow);
        const max = win.isMaximized();
        const moved = await screensCore.placeWindow(win, screensCore.targetRect(target.bounds), () => hereId() === target.id, pause);
        if (slow) await pause(250);
        if (wasFull) await until('enter-full-screen', true, () => win.setFullScreen(true), slow);
        const done = moved && hereId() === target.id;
        // 2.1.4 : ce qu'il faut pour comprendre un échec avec « Copier le diagnostic » (tailles et zooms des écrans, rien de personnel).
        if (!done) {
          const rect = b => b.width + '×' + b.height + ' en ' + b.x + ',' + b.y;
          log('Changer d\'écran : essai ' + (slow ? 'lent' : 'rapide') + ' raté (' + (moved ? 'au retour en plein écran' : 'fenêtre restée en place') + (max ? ', elle était agrandie' : '')
            + '). Fenêtre ' + rect(win.getBounds()) + ' ; écran visé ' + rect(target.bounds) + ' ; écrans ' + all.map(d => rect(d.bounds) + ' à ' + Math.round((d.scaleFactor || 1) * 100) + ' %').join(' | ') + '.');
        }
        return done;
      };
      const ok = (await attempt(false)) || (await attempt(true));
      if (!ok) { log('Changer d\'écran : la fenêtre n\'a pas pu être déplacée (' + process.platform + (screensCore.waylandLikely(process.platform, process.env) ? ', Wayland' : '') + ').'); return { ok: false, unsupported: true, previousId: before, message: 'La fenêtre n\'a pas pu être déplacée sur cet écran.' }; }
      if (service) service.saveSettings({ consoleScreen: screensCore.signature(target) }).catch(() => { /* on réessaiera au prochain déplacement */ });
      let primaryResult = null;
      if (back) primaryResult = await makePrimary(back);
      else if (follow) primaryResult = await makePrimary(target);
      applyUiScale(); sendDisplay(true);
      return { ok: true, previousId: before, previousPrimaryId, primary: primaryResult };
    } catch (e) {
      log('Changer d\'écran : ' + (e && e.message ? e.message : e));
      try { if (uiMode === 'console' && !win.isFullScreen()) win.setFullScreen(true); } catch (e2) { /* fenêtre fermée */ }
      return { ok: false, message: 'Le déplacement a échoué : ' + (e && e.message ? e.message : e) };
    }
  });
  // 1.1.2 (demandé) : « Écran principal » activé / désactivé, et « Remettre l'écran principal d'avant ».
  on('setPrimaryFollow', async (on_) => {
    if (!service) return { ok: false, message: 'Fenêtre indisponible.' };
    await service.saveSettings({ screenPrimaryFollow: on_ === true });
    if (on_ !== true) return restorePrimary();
    if (!win || win.isDestroyed()) return { ok: true };
    return makePrimary(screen.getDisplayMatching(win.getBounds()));
  });
  on('restorePrimary', () => restorePrimary());
  // Sous Wayland, la fenêtre ne peut pas être déplacée, mais l'écran principal peut changer (les jeux s'y lanceront).
  on('makePrimary', async (id) => {
    const d = screen.getAllDisplays().find(x => x.id === Number(id));
    if (!d) return { ok: false, message: 'Cet écran n\'est plus branché.' };
    return service && service.settings.screenPrimaryFollow === true ? makePrimary(d) : { ok: false, message: 'L\'option « Écran principal » est désactivée.' };
  });
  // Écran principal : les demandes passent une par une (brancher / débrancher peut en déclencher plusieurs d'un coup).
  let primaryQueue = Promise.resolve();
  const inTurn = (fn) => { const next = primaryQueue.then(fn, fn); primaryQueue = next.catch(() => {}); return next; };
  const primaryMessage = (r) => r.reason === 'notfound' ? 'Cet écran n\'a pas été retrouvé par le système : l\'écran principal n\'a pas changé.'
    : r.reason === 'unsupported' ? 'Sur ce système, Omni ne peut pas changer l\'écran principal.' : 'Le système a refusé de changer l\'écran principal.';
  async function applyPrimary(display) {
    const center = { x: display.bounds.x + Math.round(display.bounds.width / 2), y: display.bounds.y + Math.round(display.bounds.height / 2) };
    const point = process.platform === 'win32' && typeof screen.dipToScreenPoint === 'function' ? screen.dipToScreenPoint(center) : center;
    const r = await primaryCore.setPrimary({ platform: process.platform, env: linuxapps.cleanEnv(sysEnv), exec: sysExec, display, point });
    log('Écran principal : ' + (r.ok ? (r.already ? 'déjà sur cet écran.' : 'changé.') : 'échec (' + r.reason + (r.detail ? ', ' + r.detail : '') + ').'));
    return r;
  }
  // Après un changement d'écran principal, les coordonnées bougent : la fenêtre de la console est remise sur son écran.
  async function keepWindowOn(memo) {
    await new Promise(r => setTimeout(r, 700));
    if (!win || win.isDestroyed() || !memo) return;
    const d = primaryCore.findDisplay(memo, screen.getAllDisplays());
    if (!d || screen.getDisplayMatching(win.getBounds()).id === d.id) return;
    const full = win.isFullScreen();
    if (full) { win.setFullScreen(false); await new Promise(r => setTimeout(r, 400)); }
    win.setBounds(screensCore.targetRect(d.bounds));
    if (full) { await new Promise(r => setTimeout(r, 250)); win.setFullScreen(true); }
  }
  const rememberConsoleScreen = () => {
    if (!win || win.isDestroyed() || uiMode !== 'console') return Promise.resolve();
    return service.saveSettings({ consoleScreen: screensCore.signature(screen.getDisplayMatching(win.getBounds())) }).catch(() => {});
  };
  function makePrimary(display) {
    return inTurn(async () => {
      try {
        const current = screen.getPrimaryDisplay();
        const windows = process.platform === 'win32';   // sous Linux, c'est le système (pas Electron) qui dit quel écran est principal
        if (windows && display.id === current.id) return { ok: true, already: true };
        const here = win && !win.isDestroyed() ? primaryCore.memoOf(screen.getDisplayMatching(win.getBounds())) : null;
        const memo = service.settings.screenPrimaryMemo;
        const all = screen.getAllDisplays();
        const chosen = primaryCore.memoOf(display);
        const r = await applyPrimary(display);
        if (!r.ok) return { ok: false, message: primaryMessage(r) };
        if (r.already) return { ok: true, already: true };
        const original = memo ? memo.before : primaryCore.memoOf(primaryCore.displayOfOutput(r.previous, all) || current);
        const originalShown = primaryCore.findDisplay(original, all);
        // Revenu sur l'écran d'origine : il n'y a plus rien à retenir.
        await service.saveSettings({ screenPrimaryMemo: originalShown && originalShown.id === display.id ? null : { before: original, chosen } });
        await keepWindowOn(here);
        await rememberConsoleScreen();
        return { ok: true };
      } catch (e) {
        log('Écran principal : ' + (e && e.message ? e.message : e));
        return { ok: false, message: 'Le système a refusé de changer l\'écran principal.' };
      }
    });
  }
  function restorePrimary() {
    return inTurn(async () => {
      try {
        const memo = service.settings.screenPrimaryMemo;
        if (!memo) return { ok: true, nothing: true };
        const before = primaryCore.findDisplay(memo.before, screen.getAllDisplays());
        if (!before) return { ok: false, message: 'L\'écran principal d\'avant n\'est plus branché.' };
        const here = win && !win.isDestroyed() ? primaryCore.memoOf(screen.getDisplayMatching(win.getBounds())) : null;
        const r = await applyPrimary(before);
        if (!r.ok) return { ok: false, message: primaryMessage(r) };
        await service.saveSettings({ screenPrimaryMemo: null });
        await keepWindowOn(here);
        await rememberConsoleScreen();
        return { ok: true, restored: true };
      } catch (e) {
        log('Écran principal : ' + (e && e.message ? e.message : e));
        return { ok: false, message: 'Le système a refusé de changer l\'écran principal.' };
      }
    });
  }
  // L'écran choisi n'est plus détecté (éteint, débranché) : l'écran principal d'avant revient tout seul. Aussi vérifié au démarrage.
  let primaryCheck = null;
  checkPrimary = () => {
    clearTimeout(primaryCheck);
    primaryCheck = setTimeout(() => {
      const memo = service && service.settings.screenPrimaryMemo;
      if (!memo || primaryCore.findDisplay(memo.chosen, screen.getAllDisplays())) return;
      log('Écran principal : l\'écran choisi n\'est plus détecté, retour à celui d\'avant.');
      restorePrimary().then((r) => { if (r && r.restored && win && !win.isDestroyed()) win.webContents.send('notice', { message: 'L\'écran choisi n\'est plus détecté : l\'écran principal d\'avant est remis.' }); });
    }, 1500);
  };
  checkPrimary();
  on('quitApp', () => { setTimeout(() => app.quit(), 50); return { ok: true }; });
  // 1.0 : « Redémarrer Omni » (Ctrl+R, écran de bienvenue après une mise à jour) : relance le même programme dans le même mode, puis quitte proprement
  // (la sortie normale écrit d'abord les connexions sur le disque). Sous Linux (AppImage) on relance le fichier AppImage, pas son dossier temporaire.
  const restartOmni = (mode) => {
    const wanted = mode === 'console' || mode === 'bureau' ? mode : uiMode;
    try {
      const rest = process.argv.slice(1).filter(a => a !== power.CONSOLE_FLAG && a !== power.DESKTOP_FLAG && !shortcut.isLaunchArg(a));
      const opts = { args: rest.concat(wanted === 'console' ? power.CONSOLE_FLAG : power.DESKTOP_FLAG) };
      if (process.platform === 'linux' && process.env.APPIMAGE) opts.execPath = stableAppImage(process.env.APPIMAGE) || process.env.APPIMAGE;
      relaunchSelf(opts);
    } catch (e) {
      log('Redémarrage d\'Omni impossible : ' + (e && e.message ? e.message : e));
      return { ok: false, message: 'Le redémarrage a échoué : ferme Omni puis rouvre-le.' };
    }
    log('Redémarrage d\'Omni demandé (mode ' + wanted + ').');
    setTimeout(() => app.quit(), 50);
    return { ok: true };
  };
  on('restartOmni', restartOmni);
  on('openOldVersions', async () => { await shell.openExternal(safestart.RELEASES); return { ok: true }; });
  // 1.1.3 : « Chercher les anciens dossiers » (Options, Données).
  const oldFound = () => oldfolders.find({ appData: app.getPath('appData'), userData: app.getPath('userData'), fsx: fs });
  on('oldDirsInfo', () => Object.assign({ ok: true }, oldFound()));
  on('oldDirsOpen', async (index) => {
    const dir = oldFound().old[index | 0];
    if (!dir) return { ok: false, message: 'Ce dossier n\'existe plus.' };
    const error = await openPath(dir);
    return error ? { ok: false, message: 'Je n\'ai pas pu ouvrir ce dossier.' } : { ok: true };
  });
  on('oldDirsMove', () => {
    if (!oldFound().currentOld) return { ok: false, message: 'Omni se sert déjà du nouveau dossier.' };
    const busy = omniBusy();
    if (busy) return { ok: false, message: busy };
    oldfolders.requestMove(app.getPath('userData'), fs);
    log('Anciens dossiers : déplacement demandé, redémarrage.');
    return restartOmni();
  });
  crashRestart = () => restartOmni();
  // 1.1.3 : remise à zéro, désinstallation et réinstallation d'Omni (voir core/selfmanage.js). Rien n'est fait pendant un jeu ou un téléchargement.
  const omniKind = () => (process.platform === 'win32' ? (app.isPackaged && selfmanage.findUninstaller(process.execPath) ? 'exe' : 'dossier') : (FLAT ? 'flatpak' : process.env.APPIMAGE ? 'appimage' : 'dossier'));
  const omniBusy = () => {
    if (service.runningList().length) return 'Ferme d\'abord le jeu en cours.';
    const snap = service.installsList();
    const items = Array.isArray(snap) ? snap : (snap && (snap.items || snap.jobs)) || [];
    return items.some(j => j && (j.state === 'waiting' || j.state === 'running')) ? 'Un téléchargement est en cours : attends sa fin ou annule-le.' : '';
  };
  // Le démarrage avec le PC est retiré du système (le réglage, lui, est gardé pour une réinstallation).
  const stopAutostart = async () => {
    try {
      if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: false, name: 'fr.omnigaming.app', path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
      else { const f = autostart.fileOnly({ env: sysEnv, home: os.homedir() }); if (f) await fsp.rm(f.file, { force: true }); }
    } catch (e) { log('Démarrage automatique : non retiré (' + (e && e.message ? e.message : e) + ').'); }
  };
  // 1.1.4 : sous Windows on attend que le premier PowerShell ait lancé le nettoyage (voir selfmanage.cleanupCommand).
  const runCleanup = cmd => new Promise(resolve => {
    const c = require('child_process').spawn(cmd.file, cmd.args, { detached: !cmd.wait, stdio: 'ignore', windowsHide: true });
    c.on('error', e => { log('Nettoyage : ' + e.message); resolve(false); });
    if (!cmd.wait) { c.unref(); resolve(true); return; }
    const t = setTimeout(() => resolve(true), 20000);
    c.on('exit', code => { clearTimeout(t); resolve(code === 0); });
  });
  const omniExe = () => (process.platform === 'linux' && process.env.APPIMAGE ? (stableAppImage(process.env.APPIMAGE) || process.env.APPIMAGE) : process.execPath);
  // La même chose que ce que « Ajouter à Steam » a écrit (Flatpak : la commande « flatpak »).
  const omniSteamExe = async () => (FLAT ? (await linuxopen.findBin('flatpak', sysEnv, sysExists)) || '/usr/bin/flatpak' : omniExe());
  // Les listes « jeux non Steam » où Omni a été ajouté (bouton « Ajouter à Steam »).
  const omniSteamFiles = async () => {
    const out = [];
    try {
      const steamDir = await service.steamDirectory();
      if (!steamDir) return out;
      for (const u of (await fsp.readdir(path.join(steamDir, 'userdata'))).filter(x => /^\d+$/.test(x))) {
        const file = path.join(steamDir, 'userdata', u, 'config', 'shortcuts.vdf');
        try {
          const before = await fsp.readFile(file);
          const after = steamshortcut.removeOmni(before, await omniSteamExe());
          if (after) out.push({ file, before, after });
        } catch (e) { /* pas de liste, ou liste illisible : on n'y touche pas */ }
      }
    } catch (e) { /* Steam absent */ }
    return out;
  };
  const steamRunning = async () => (process.platform === 'win32'
    ? /steam\.exe/i.test((await defaultExec('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH'], { timeout: 10000 })).stdout)
    : (await sysExec('pgrep', ['-x', 'steam'], { timeout: 10000 })).code === 0);
  // Raccourcis de jeux créés par Omni : seulement ceux qui lancent vraiment Omni avec un jeu.
  const removeOwnShortcuts = async () => {
    const win32 = process.platform === 'win32';
    const menu = win32 ? path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Omni')
      : path.join(sysEnv.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'applications');
    const oldMenu = win32 ? path.join(path.dirname(menu), 'Omni Gaming') : '';
    for (const dir of [app.getPath('desktop'), menu].concat(oldMenu || [])) {
      let names = [];
      try { names = await fsp.readdir(dir); } catch (e) { continue; }
      for (const name of names) {
        const file = path.join(dir, name);
        try {
          const own = win32 ? /\.lnk$/i.test(name) && selfmanage.isOwnShortcut(shell.readShortcutLink(file), process.execPath)
            : /\.desktop$/i.test(name) && selfmanage.isOwnDesktopEntry(await fsp.readFile(file, 'utf8'));
          if (own) await fsp.rm(file, { force: true });
        } catch (e) { log('Raccourci non retiré : ' + name); }
      }
    }
    if (win32) { await fsp.rmdir(menu).catch(() => {}); await fsp.rmdir(oldMenu).catch(() => {}); }   // seulement s'ils sont vides
    // 1.1.7 : le raccourci que la version zip a préparé pour son icône.
    if (win32 && !app.isPackaged) await fsp.rm(path.join(zipshortcut.programsDir(app.getPath('appData')), zipshortcut.ZIP.name + '.lnk'), { force: true }).catch(() => {});
  };
  const removeLinks = async () => {
    try { if (app.isPackaged) app.removeAsDefaultProtocolClient('omni'); } catch (e) { /* jamais inscrit */ }
    if (process.platform !== 'linux') return;
    const config = sysEnv.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    const list = path.join(config, 'mimeapps.list');
    try {
      const text = await fsp.readFile(list, 'utf8');
      const clean = text.replace(/^x-scheme-handler\/omni=omni-gaming-liens\.desktop;?\n?/gm, '');
      if (clean !== text) await fsp.writeFile(list, clean, 'utf8');
    } catch (e) { /* pas de liste */ }
    await fsp.rm(path.join(sysEnv.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'applications', 'omni-gaming-liens.desktop'), { force: true }).catch(() => {});
  };
  on('omniInfo', () => ({ ok: true, kind: omniKind(), platform: process.platform }));
  // 1.1.4 : ce que « tout supprimer » propose de garder.
  on('omniRemovalInfo', async () => {
    const found = selfmanage.keepSources({ documentsDir: safeDocumentsDir(), userData: app.getPath('userData') });
    return { ok: true, keep: selfmanage.KEEP.filter(k => found[k]), steam: (await omniSteamFiles()).length > 0 };
  });
  on('omniReset', () => {
    const busy = omniBusy();
    if (busy) return { ok: false, message: busy };
    selfmanage.requestReset(app.getPath('userData'));
    log('Remise à zéro demandée.');
    return restartOmni('bureau');
  });
  on('omniUninstall', async (mode, keep) => {
    const all = mode === 'all';
    const busy = omniBusy();
    if (busy) return { ok: false, message: busy };
    const kind = omniKind();
    if (kind === 'dossier') return { ok: false, message: 'Cette version d\'Omni se lance depuis son dossier : il suffit de supprimer ce dossier. « Remettre Omni à zéro » efface ses données avant.' };
    const steamFiles = all ? await omniSteamFiles() : [];
    if (steamFiles.length && await steamRunning()) return { ok: false, message: 'Omni est ajouté à Steam : ferme complètement Steam, puis recommence.' };
    let kept = null;
    if (all) {   // 1.1.4 : d'abord la copie de ce qui est gardé ; sans elle, rien n'est supprimé
      const wanted = Array.isArray(keep) ? keep.map(String) : selfmanage.KEEP;
      let desktopDir = '';
      try { desktopDir = app.getPath('desktop'); } catch (e) { desktopDir = ''; }
      kept = selfmanage.keepData({ keep: wanted, documentsDir: safeDocumentsDir(), desktopDir, userData: app.getPath('userData') });
      if (!kept.ok) {
        log('Désinstallation annulée : copie impossible (' + kept.error + ').');
        return { ok: false, message: 'La copie dans « Omni données » a échoué : rien n\'a été supprimé.' };
      }
    }
    if (kind === 'appimage') {
      try {
        const o = { env: process.env, home: os.homedir() };
        const real = fs.realpathSync(process.env.APPIMAGE);
        await shell.trashItem(real);
        const entry = desktopentry.paths(o);
        const link = stablelink.linkPath(o);
        for (const f of [entry && entry.file, entry && entry.iconFile, link].filter(Boolean)) await fsp.rm(f, { force: true });
      } catch (e) {
        log('Désinstallation : AppImage non retirée (' + (e && e.message ? e.message : e) + ').');
        return { ok: false, message: 'Je n\'ai pas pu mettre le fichier AppImage à la Corbeille : supprime-le toi-même.' };
      }
    }
    await stopAutostart();
    await removeOwnShortcuts();
    await removeLinks();
    for (const f of steamFiles) {
      try { await fsp.writeFile(f.file + '.omni-bak', f.before); await fsp.writeFile(f.file, f.after); } catch (e) { log('Steam : Omni non retiré de la liste (' + e.message + ').'); }
    }
    const documentsDir = safeDocumentsDir();
    const paths = all ? selfmanage.fullRemovalPaths({ userData: app.getPath('userData'), appData: app.getPath('appData'), documentsDir, localAppData: process.env.LOCALAPPDATA, platform: process.platform, env: sysEnv, home: os.homedir() }) : [];
    if (all && FLAT) paths.push(path.join(os.homedir(), '.var', 'app', FLAT.id));
    const uninstaller = kind === 'exe' ? selfmanage.findUninstaller(process.execPath) : '';
    log('Désinstallation d\'Omni demandée (' + (all ? 'en supprimant tout' : 'en gardant les données') + ').');
    // La fenêtre d'information passe AVANT le nettoyage : il attend la fermeture d'Omni une minute au plus.
    if (kept && kept.folder) await dialog.showMessageBox(win, { type: 'info', title: 'Omni', buttons: ['OK'], message: i18n.tr('Ce que tu gardes est copié ici :'), detail: kept.folder });
    const emptyDirs = all ? selfmanage.emptyAfter(documentsDir) : [];
    const cmd = kind === 'flatpak' ? selfmanage.flatpakCleanup({ appId: FLAT.id, paths, emptyDirs })
      : selfmanage.cleanupCommand({ platform: process.platform, pid: process.pid, paths, uninstaller, silent: true, emptyDirs });
    if (!(await runCleanup(cmd))) return { ok: false, message: kind === 'flatpak' ? 'La désinstallation n\'a pas pu être lancée. Désinstalle Omni depuis le magasin d\'applications de ton système.' : 'La désinstallation n\'a pas pu être lancée. Désinstalle Omni depuis les paramètres de Windows.' };
    setTimeout(() => app.quit(), 300);
    const force = setTimeout(() => app.exit(0), 10000);   // filet : Omni doit se fermer
    if (force.unref) force.unref();
    return { ok: true };
  });
  on('omniReinstall', async (mode) => {
    const busy = omniBusy();
    if (busy) return { ok: false, message: busy };
    if (omniKind() !== 'exe') return { ok: false, message: 'Ici, pour réinstaller, télécharge de nouveau Omni et remplace le fichier ou le dossier.' };
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir l\'installateur d\'Omni'), defaultPath: app.getPath('downloads'), properties: ['openFile'], filters: [{ name: i18n.tr('Installateur Omni'), extensions: ['exe'] }] });
    const file = !r.canceled && r.filePaths && r.filePaths[0];
    if (!file) return { ok: false, canceled: true, message: 'Réinstallation annulée.' };
    if (!selfmanage.isOmniInstaller(file)) return { ok: false, message: 'Ce fichier n\'est pas un installateur d\'Omni (Omni-…-installateur.exe).' };
    if (mode === 'zero') selfmanage.requestReset(app.getPath('userData'), fs, selfmanage.installMark(selfmanage.findUninstaller(process.execPath)) || 'sans-repère');
    const err = await openPath(file);
    if (err) { log('Réinstallation : installateur non ouvert (' + err + ').'); return { ok: false, message: 'Je n\'ai pas pu ouvrir l\'installateur.' }; }
    setTimeout(() => app.quit(), 1500);
    return { ok: true };
  });
  // « Le jeu est fermé » : quand Omni croit encore qu'un jeu tourne et que ce n'est plus vrai.
  on('forgetRunning', id => service.forgetRunning(typeof id === 'string' ? id : ''));
  on('forceCloseGame', id => service.forceCloseGame(typeof id === 'string' ? id : ''));
  // 2.1.5 : sauvegardes en ligne Epic et GOG.
  on('cloudSaveCheck', (id, index) => service.cloudSaveCheck(String(id || ''), Number(index)));
  on('cloudSaveApply', (id, index, choice, token) => service.cloudSaveApply(String(id || ''), Number(index), String(choice || ''), String(token || '')));
  // 2.1.5 : la radio (favoris, recherche dans l'annuaire ; le son passe par omni-radio://).
  on('radioState', () => service.radioState());
  on('radioSearch', (o) => service.radioSearch(o));
  on('radioFavorite', (id, fav) => service.radioFavorite(String(id || ''), fav === true));
  on('radioPrefs', (patch) => service.radioPrefs(patch));
  on('radioAdd', (o) => service.radioAdd(o));
  on('radioPlayed', (id) => service.radioPlayed(String(id || '')));
  on('cloudSaveFolder', async () => {
    const dir = path.join(datamove.omniRoot(safeDocumentsDir() || app.getPath('userData')), CLOUD_BACKUP_DIR);
    await fsp.mkdir(dir, { recursive: true });
    const err = await openPath(dir);
    return { ok: !err };
  });
  // La fenêtre principale reprend le focus (après une boutique, ou si le système l'a donné à une autre fenêtre) : sans lui, la manette « joue »
  // les sons mais l'interface ne bouge plus à l'écran.
  on('focusMain', () => { focusMain(); return { ok: true }; });
  // 1.3.5 : « Multimédia ». Tout est vérifié dans core/mediaservice.js (plateformes et navigateurs d'une liste fermée).
  const text = (v, n) => String(v == null ? '' : v).slice(0, n || 40);
  on('mediaState', (refresh) => multimedia().state(refresh === true));
  on('mediaIcons', all => multimedia().icons(all === true));   // 1.4.0 : « all » : aussi les plateformes masquées, quand on les affiche
  on('mediaSave', (patch) => multimedia().save(patch));
  on('mediaSite', (id, patch) => multimedia().setSite(text(id), patch));
  on('mediaAddSite', (name, url) => multimedia().addSite(text(name, 80), text(url, 600)));
  on('mediaRemoveSite', (id) => multimedia().removeSite(text(id)));
  on('mediaOpen', (id, opts) => multimedia().open(text(id), Object.assign({ login: !!(opts && opts.login) }, opts && Number.isFinite(opts.screen) ? { screen: opts.screen } : {})));   // 1.3.12 : l'écran choisi
  on('mediaTest', () => multimedia().test());
  on('mediaClose', () => multimedia().close());
  // 2.0.1 (demandé) : « Mes fichiers », la musique et les vidéos de la personne, lues dans Omni.
  const mine = mediafiles.createMediaFiles({ dir: path.join(dataDir, 'Multimedia') });
  serveMediaFiles(mine);
  on('filesList', () => ({ ok: true, items: mine.list() }));
  on('filesAdd', async kind => {
    const folder = kind === 'folder';
    const r = await dialog.showOpenDialog(win, {
      title: i18n.tr(folder ? 'Choisir un dossier de musique ou de vidéos' : 'Choisir de la musique ou des vidéos'),
      properties: folder ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'],
      filters: folder ? [] : [{ name: i18n.tr('Musique et vidéos'), extensions: Object.keys(mediafiles.TYPES) }]
    });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const added = mine.add(r.filePaths);
    return { ok: true, added, items: mine.list() };
  });
  on('filesRemove', id => ({ ok: mine.remove(text(id, 16)), items: mine.list() }));
  on('filesClean', () => ({ ok: true, removed: mine.clean(), items: mine.list() }));
  on('filesPos', (id, pos, duration) => ({ ok: mine.position(text(id, 16), Number(pos), Number(duration)) }));
  on('filesDuration', (id, seconds) => ({ ok: mine.duration(text(id, 16), Number(seconds)) }));
  on('mediaKeys', (action) => multimedia().keys(text(action, 12)));
  on('mediaNow', () => multimedia().now());
  on('mediaControl', (action) => multimedia().control(text(action, 12)));
  on('mediaPad', (state) => multimedia().pad(state));   // 1.3.7 : PS5 en sans-fil (Windows), transmise à la page
  on('mediaShow', () => multimedia().show());
  on('mediaType', (text, enter) => multimedia().type(text, enter));   // 1.4.12 : clavier à l'écran → fenêtre ordinaire
  on('mediaMouseCan', () => multimedia().mouseCan());   // 2.0 : Linux, voir core/mouseaccess.js
  on('mediaMouseAllow', () => multimedia().mouseAllow());
  on('mediaMouse', (cmd) => multimedia().mouse(cmd));   // 1.3.9 : manette → souris, fenêtre ordinaire (Windows)
  on('mediaTimer', (minutes) => multimedia().setTimer(Number(minutes) || 0));
  on('mediaAllowPad', (id) => multimedia().allowPad(text(id)));
  on('mediaInstall', (id) => multimedia().install(text(id)));
  // Éteindre / redémarrer l'ordinateur : l'interface a déjà demandé confirmation. Aucune ligne de commande n'est interprétée (fichier + arguments).
  on('powerAction', async (kind, startMode) => {
    if (typeof kind !== 'string') return { ok: false, message: 'Action inconnue.' };
    const mode = power.START_MODES.includes(startMode) ? startMode : '';
    const exe = process.platform === 'linux' && process.env.APPIMAGE ? stableAppImage(process.env.APPIMAGE) : '';
    const plan = power.powerCommand(kind, { platform: process.platform, execPath: process.execPath, appPath: app.getAppPath(), defaultApp: !!process.defaultApp, isPackaged: app.isPackaged,
      env: sysEnv, home: os.homedir(), appImage: exe, startMode: mode, command: FLAT ? FLAT.command : null });
    if (!plan.ok) return plan;
    const undo = () => {
      try { if (plan.once && fs.existsSync(plan.once.file)) fs.unlinkSync(plan.once.file); } catch (e) { /* déjà parti */ }
      try { nextstart.clear(nextStartDir, fs); } catch (e) { /* déjà parti */ }
    };
    if (mode) {
      nextstart.write(nextStartDir, mode, Date.now(), fs);   // filet si le drapeau se perd
      if (plan.once) {
        try { fs.mkdirSync(plan.once.dir, { recursive: true }); fs.writeFileSync(plan.once.file, plan.once.content, { mode: 0o644 }); }
        catch (e) { undo(); log('Alimentation : fichier de prochain démarrage impossible (' + (e && e.message ? e.message : e) + ').'); return { ok: false, message: 'Impossible de préparer le prochain démarrage (' + (e && e.message ? e.message : e) + '). Rien n\'a été modifié.' }; }
      }
    }
    for (const step of plan.steps) {
      const r = await sysExec(step.file, step.args, { timeout: 15000 });
      if (r.code !== 0) {
        log('Alimentation : ' + step.file + ' a échoué (code ' + r.code + ').');
        const un = power.cancelRunOnce(process.platform);
        if (mode && un) await defaultExec(un.file, un.args, { timeout: 8000 });
        undo();
        return { ok: false, message: 'La commande a échoué (code ' + r.code + '). Rien n\'a été modifié.' };
      }
    }
    log('Alimentation : ' + kind + ' demandé' + (mode ? ' (prochain démarrage : mode ' + mode + ')' : '') + '.');
    return { ok: true };
  });
  on('copyText', t => {
    const text = typeof t === 'string' ? t : '';
    if (!text || text.length > 20000) return { ok: false };
    clipboard.writeText(text);
    return { ok: true };
  });
  // 1.1.2 : la « Roue des choix » (sa page ne peut rien écrire elle-même : voir core/roue.js). Dossiers dans Documents › Omni › Roue Des choix.
  on('roueWrite', async (folder, name, content) => {
    const written = await roue.write(safeDocumentsDir(), String(folder || ''), String(name || ''), content);
    return { ok: !!written, name: written };
  });
  on('roueList', async () => ({ ok: true, files: await roue.list(safeDocumentsDir()) }));
  on('roueRead', async (folder, name) => {
    const content = await roue.read(safeDocumentsDir(), String(folder || ''), String(name || ''));
    return content === null ? { ok: false } : { ok: true, content };
  });
  on('roueOpen', async (folder) => {
    const documentsDir = safeDocumentsDir();
    if (!documentsDir || !roue.FOLDERS.includes(folder)) return { ok: false };
    await roue.ensureFolders(documentsDir);
    const err = await openPath(roue.folderPath(documentsDir, folder));
    return err ? { ok: false, message: err } : { ok: true };
  });
  // 1.1.4 : cartes du Booster. La page de la roue n'a pas le réseau : les jaquettes des jeux reconnus lui sont envoyées en données.
  on('roueCards', async (names) => {
    const found = roucards.lookup(names, service.library.games);
    const cards = {};
    await Promise.all(Object.keys(found).map(async (name) => {
      const f = found[name];
      cards[name] = { title: f.title, genres: f.genres, image: await coverData(f.sources) };
    }));
    return { ok: true, cards };
  });
  // 1.3.3 : les cartes d'un booster ouvert rejoignent la collection (seuls les jeux de la bibliothèque comptent).
  // 1.3.4 : le tirage d'un booster de la collection est fait ici ; la page ne fait que le montrer.
  on('boosterOpen', async () => {
    const r = await cardStore.open(service.library.games, Date.now(), n => require('crypto').randomInt(n));
    const cards = r.ok ? cardbox.details(await cardStore.data(), service.library.games, r.cards) : r.cards;   // 1.4.16 : de quoi dessiner la carte
    return { ok: r.ok, reason: r.reason, cards, status: r.status };
  });
  on('roueLibrary', () => ({ ok: true, games: cardbox.libraryList(service.library.games) }));

  // ---------- 1.4.1 (demandé) : « Omni sur Android » (voir core/phonesync.js) ----------
  // 1.4.14 : aucune étape de l'échange ne doit le laisser sans réponse : après 8 secondes, l'attente s'arrête avec une erreur.
  const within = (work, why) => {
    let t = null;
    const late = new Promise((_, no) => { t = setTimeout(() => no(new Error(why)), 8000); });
    return Promise.race([work, late]).finally(() => clearTimeout(t));
  };
  // Les roues sont gardées par la page de la Roue, dans sa propre mémoire : une page vide à la même adresse la lit et l'écrit.
  async function withWheelMemory(run) {
    let w = null;
    try {
      w = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
      // La roue est un cadre dans la page d'Omni : sa mémoire n'est pas celle d'une fenêtre ouverte directement sur elle.
      // On ouvre donc, sans la montrer, une page d'Omni avec le même cadre, et on lit dans ce cadre.
      await within(w.loadFile(path.join(__dirname, 'renderer', 'roue-porte.html')), 'page de la roue muette');
      const inner = w.webContents.mainFrame.frames.find(f => f.url.startsWith(roue.SCHEME + '://'));
      if (!inner) throw new Error('mémoire de la roue injoignable');
      const read = key => inner.executeJavaScript('String(localStorage.getItem(' + JSON.stringify(key) + ') || "")');
      const keep = (key, value) => inner.executeJavaScript('localStorage.setItem(' + JSON.stringify(key) + ', ' + JSON.stringify(value) + ')');
      return await within(run(read, keep), 'mémoire de la roue muette');
    } finally {
      if (w && !w.isDestroyed()) w.destroy();
    }
  }
  async function savedWheels() {
    try {
      return await withWheelMemory(async read => phonesync.parseWheels(await read(phonewheels.KEY_WHEELS)));
    } catch (e) {
      log('Téléphone : les roues n\'ont pas pu être lues : ' + e.message);
      return [];
    }
  }
  // 1.4.2 : les roues créées sur le téléphone rejoignent celles du PC, sans doublons.
  async function mergeWheels(incoming) {
    const none = { links: {}, updates: {}, count: 0 };
    if (!phonewheels.clean(incoming).length) return none;
    try {
      return await withWheelMemory(async (read, keep) => {
        const r = phonewheels.merge(await read(phonewheels.KEY_WHEELS), await read(phonewheels.KEY_LINKS), incoming, i18n.tr('téléphone'));
        if (r.changed) await keep(phonewheels.KEY_WHEELS, r.saved);
        if (r.linksChanged) await keep(phonewheels.KEY_LINKS, r.savedLinks);
        if (r.changed) log('Téléphone : roues ajoutées : ' + r.added + ', mises à jour : ' + r.updated + '.');
        return { links: r.links, updates: r.updates, count: r.added + r.updated };
      });
    } catch (e) {
      log('Téléphone : les roues du téléphone n\'ont pas pu être ajoutées : ' + e.message);
      return none;
    }
  }
  // 1.4.5 : « Lecture ». Créée tout de suite, mais rien n'est lu ni ouvert avant la première demande.
  lectureHost = createLectureHost({
    app, WebContentsView, session, ipcMain, safeStorage: require('electron').safeStorage, net, nativeImage, dialog,
    powerMonitor: require('electron').powerMonitor, dir: path.join(dataDir, 'Lectures'), booksDir: path.join(dataDir, 'Livres'), adblock: require('./core/adblock').shouldBlock,
    getWindow: () => (win && !win.isDestroyed() ? win : null), getZoom: () => uiZoom, keepFullScreen: () => uiMode === 'console',
    toOmni: message => { if (win && !win.isDestroyed()) win.webContents.send('lecture', message); },
    log, tr: s => i18n.tr(s),
  });
  // Les lectures partent avec la synchronisation du téléphone (QR code ou fichier). Jamais l'inverse : la synchro Koofr ne voit rien d'Omni.
  const lectureSync = data => {
    try {
      const r = lectureHost.mergePhone(data || { sites: [], reads: [], gone: [] });
      return r ? r.data : null;
    } catch (e) {
      log('Téléphone : les lectures n\'ont pas pu être réunies : ' + (e && e.message ? e.message : e));
      return null;
    }
  };
  on('lectureShow', (rect, look) => lectureHost.show(toSize(rect), look && typeof look === 'object' ? look : null));
  on('lectureBounds', rect => lectureHost.bounds(toSize(rect)));
  on('lectureHide', () => lectureHost.hide());
  on('lectureCover', covered => lectureHost.cover(!!covered));
  on('lectureLatest', () => lectureHost.latest());
  on('lectureNotice', kind => lectureHost.notice(kind === 'reads' ? 'reads' : 'done'));
  on('lectureOpen', id => lectureHost.openFromHome(String(id || '')));
  on('lecturePad', (key, value, keys) => lectureHost.pad(String(key || ''), Number(value) || 0, keys && typeof keys === 'object' ? keys : null));
  // 2.0.1 : les parties décochées sous le QR code ne sont ni envoyées ni reçues.
  const phoneChoice = () => phonechoice.clean(service.settings.phoneSync);
  async function phonePayload(wheelInfo) {
    const media = await within(multimedia().state(), 'liste des plateformes muette').catch(e => { log('Téléphone : ' + e.message + '.'); return null; });
    const cards = await cardStore.data();
    const sites = (media && media.sites) || [];
    return phonesync.pack({
      games: service.library.games, userCats: service.settings.userCats, wheels: await savedWheels(), cards: cardbox.clean(cards), ack: cards.phone,
      media: { custom: sites.filter(x => x.custom), hidden: sites.filter(x => x.hidden).map(x => x.id) }, version: app.getVersion(),
      links: wheelInfo && wheelInfo.links, updates: wheelInfo && wheelInfo.updates
    });
  }
  const phoneTell = ev => { if (win && !win.isDestroyed()) win.webContents.send('phone', ev); };
  // 1.4.13 : les cartes du téléphone s'ajoutent à celles de ce PC (pour une même carte, le plus grand nombre d'exemplaires). → combien ont changé.
  async function phoneCards(cards) {
    if (!cards || typeof cards !== 'object') return 0;
    const r = await cardStore.merge(cards);
    if (r.games) log('Téléphone : ' + r.games + ' carte(s) ajoutée(s) ou complétée(s) depuis le téléphone.');
    return r.games;
  }
  async function phoneApply(boosters) {
    const r = await cardStore.addBoosters(boosters);
    if (r.packs) log('Téléphone : ' + r.packs + ' booster(s) du téléphone ajouté(s) à la collection.');
    return r;
  }
  const phoneStop = () => { if (phoneServer) phoneServer.stop(); phoneServer = null; };
  // 2.0.1 : les livres en fichiers passent par le même QR code (voir core/bookshare.js).
  const bookShare = () => createBookShare({ store: lectureHost.books(), onProgress: p => phoneTell(Object.assign({ type: 'books' }, p)), log });
  on('phoneBooks', () => {
    const store = lectureHost.books();
    return { books: store.list().map(b => ({ id: b.id, title: b.title, format: b.format, size: b.size })), send: store.settings().send || [] };
  });
  on('phoneBooksSelect', ids => { lectureHost.books().set('send', Array.isArray(ids) ? ids.map(String) : []); return { ok: true }; });
  on('phoneChoice', () => phoneChoice());
  on('phoneChoiceSet', async patch => { await service.saveSettings({ phoneSync: patch && typeof patch === 'object' ? patch : {} }); return phoneChoice(); });
  on('phoneStart', async () => {
    phoneStop();
    let done = null;
    let share = null;
    phoneServer = phonesync.createPhoneServer({
      hosts: phonesync.addresses(os.networkInterfaces()),
      onRequest: async demand => {
        if (!demand || demand.app !== 'omni-android') throw new Error('demande inconnue');
        if (demand.book) {   // un morceau de livre (ou la fin des livres)
          if (!share) return { error: 'fini' };
          const r = await share.handle(demand.book);
          if (demand.book.done && r.ok) done = Object.assign(done || { type: 'done', games: 0, cards: 0, boosters: 0, wheels: 0 }, { books: r });
          return r;
        }
        phoneTell({ type: 'busy' });
        const choice = phoneChoice();
        const gained = choice.cards ? await phoneCards(demand.cards) : 0;   // 1.4.13 : d'abord sa collection, puis ses boosters pas encore envoyés
        const r = choice.cards ? await phoneApply(demand.boosters) : { packs: 0 };
        const wheels = choice.wheels ? await mergeWheels(demand.wheels) : { links: {}, updates: {}, count: 0 };
        let payload = await phonePayload(wheels);
        const lectures = choice.reading ? lectureSync(demand.lectures) : null;
        if (lectures) payload.lectures = lectures;
        const old = !phonechoice.canSkip(demand.version);
        if (!old) payload = phonechoice.trim(payload, choice);
        if (demand.books && choice.reading) {   // 2.0.1 : les livres à échanger sont annoncés ; les morceaux suivent
          try { share = bookShare(); payload.books = share.start(demand.books); }
          catch (e) { log('Téléphone : les livres n\'ont pas pu être comparés (' + (e && e.code ? e.code : 'erreur') + ').'); share = null; }
        }
        log('Téléphone : ' + payload.games.length + ' jeu(x) envoyé(s).');
        if (demand.cards) phoneTell({ type: 'received' });
        // 1.4.12 : les deux envois du téléphone s'additionnent dans le même message de fin.
        done = { type: 'done', books: done ? done.books : null, games: choice.games || old ? payload.games.length : -1, cards: (done ? done.cards : 0) + gained, boosters: (done ? done.boosters : 0) + r.packs, wheels: (done ? done.wheels : 0) + wheels.count, lectures: !!(lectures || (done && done.lectures)), oldPhone: old && phonechoice.KEYS.some(k => !choice[k]) };
        return payload;
      },
      onSent: () => { if (done) phoneTell(done); },
      onNote: text => log('Téléphone : ' + text.split(os.homedir()).join('~')),
      onClose: () => phoneTell({ type: 'closed' })
    });
    const r = await phoneServer.start();
    if (r.ok) phonePort = r.port;
    if (!r.ok) return { ok: false, message: 'Je ne trouve pas de réseau : branche le PC à ta box (câble ou Wi-Fi), puis réessaie.' };
    log('Téléphone : en attente sur le réseau local, port ' + r.port + ' (10 minutes au plus).');
    return { ok: true, svg: r.svg };
  });
  on('phoneStop', () => { phoneStop(); return { ok: true }; });
  // 2.0.1 (demandé) : les choix du premier démarrage et d'Omni, gardés sur le téléphone sous un nom, puis repris sur un PC (Windows ou Linux, 2.1.1).
  // Même QR code et même chiffrement que la synchro ; ce que le téléphone envoie d'autre pendant ce temps (cartes…) est ignoré et reste chez lui.
  on('pcChoicesKeep', state => (process.platform === 'win32' || process.platform === 'linux' ? pcSetup().choicesKeep(state) : { ok: false }));
  on('pcChoicesStart', async req => {
    if (process.platform !== 'win32' && process.platform !== 'linux') return { ok: false, message: 'Le premier démarrage du PC n\'est pas disponible sur ce système.' };
    const system = process.platform === 'linux' ? 'linux' : 'windows';
    phoneStop();
    const save = !(req && req.mode === 'load');
    const premier = save ? (req && req.premier) || pcSetup().choicesLast() : null;
    const file = save ? setupFile.build({ name: req && req.name, premier, settings: service.settings, version: app.getVersion(), system }) : null;
    let received = false;
    // L'écran du PC ne change (et ne ferme la porte) qu'une fois la réponse partie vers le téléphone.
    const later = ev => setTimeout(() => phoneTell(ev), 800);
    phoneServer = phonesync.createPhoneServer({
      hosts: phonesync.addresses(os.networkInterfaces()),
      onRequest: async demand => {
        if (!demand || demand.app !== 'omni-android') throw new Error('demande inconnue');
        const reply = (mode, more) => Object.assign({ app: 'omni-gaming', kind: 'choix', v: 1, mode }, more);
        if (!phonechoice.canSkip(demand.version)) { later({ type: 'choix-old' }); return reply('old'); }
        if (save) { later({ type: 'choix-envoye' }); return reply('save', { file }); }
        if (demand.choix === undefined) { phoneTell({ type: 'busy' }); return reply('load'); }
        const got = setupFile.clean(demand.choix);
        if (!got) return reply('load', { ok: false, message: 'Ce fichier de choix n\'est pas reconnu.' });
        // Les choix du premier démarrage d'un autre système ne servent pas ici : seuls les réglages d'Omni sont repris.
        if (got.system !== system && got.premier) { got.premier = null; got.other = got.system; }
        if (!received) { received = true; later({ type: 'choix-recu', file: got }); }
        return reply('load', { ok: true });
      },
      onNote: text => log('Téléphone : ' + text.split(os.homedir()).join('~')),
      onClose: () => phoneTell({ type: 'closed' })
    });
    const r = await phoneServer.start();
    if (r.ok) phonePort = r.port;
    if (!r.ok) return { ok: false, message: 'Je ne trouve pas de réseau : branche le PC à ta box (câble ou Wi-Fi), puis réessaie.' };
    log('Téléphone : en attente pour les choix, port ' + r.port + ' (10 minutes au plus).');
    return { ok: true, svg: r.svg, name: file ? file.name : '', premier: !!(file && file.premier) };
  });
  // 2.0 : Linux, pare-feu fermé (voir core/firewall.js). Le port est celui du QR code en cours.
  let firewall = null;
  const fireMemo = () => path.join(app.getPath('userData'), 'pare-feu.json');
  const fire = () => (firewall || (firewall = createFirewall({ exec: sysExec, exists: sysExists, readFile: f => sysFs.readFile(f, 'utf8'), env: sysEnv, log,
    dirs: linuxopen.binDirs(sysEnv).concat('/run/wrappers/bin', '/usr/bin', '/usr/sbin', '/bin', '/sbin', '/run/current-system/sw/bin'),
    memo: {
      get: async () => { try { return Number(JSON.parse(await fsp.readFile(fireMemo(), 'utf8')).port) || 0; } catch (e) { return 0; } },
      set: async port => { try { await fsp.writeFile(fireMemo(), JSON.stringify({ port }), 'utf8'); } catch (e) { log('Téléphone : réglage du pare-feu non noté.'); } }
    } })));
  on('phoneFirewall', () => (process.platform === 'linux' ? fire().state(phonePort).catch(() => ({ ok: true, show: false })) : { ok: true, show: false }));
  on('phoneFirewallOpen', () => (process.platform === 'linux' ? fire().open(phonePort) : { ok: false, message: 'Réglage prévu pour Linux seulement.' }));
  on('phoneFirewallClose', () => (process.platform === 'linux' ? fire().close(phonePort) : { ok: false, message: 'Réglage prévu pour Linux seulement.' }));
  on('phoneFirewallKeep', () => (process.platform === 'linux' ? fire().keep(phonePort) : { ok: false, message: 'Réglage prévu pour Linux seulement.' }));
  on('phoneFirewallUnkeep', () => (process.platform === 'linux' ? fire().unkeep(phonePort) : { ok: false, message: 'Réglage prévu pour Linux seulement.' }));
  // 1.4.15 : Linux seulement (voir core/wifitdls.js). Ailleurs : rien à montrer.
  let wifiTdls = null;
  const wifiFix = () => (wifiTdls || (wifiTdls = createWifiTdls({ exec: sysExec, exists: sysExists, readdir: d => sysFs.readdir(d), env: sysEnv, home: os.homedir(), log,
    dirs: linuxopen.binDirs(sysEnv).concat('/run/wrappers/bin', '/usr/bin', '/usr/sbin', '/bin', '/sbin', '/run/current-system/sw/bin') })));
  on('phoneWifi', () => (process.platform === 'linux' ? wifiFix().state().catch(() => ({ ok: true, show: false, peer: false })) : { ok: true, show: false, peer: false }));
  on('phoneWifiFix', () => (process.platform === 'linux' ? wifiFix().apply() : { ok: false, message: 'Réparation prévue pour Linux seulement.' }));
  on('phoneWifiUndo', () => (process.platform === 'linux' ? wifiFix().undo() : { ok: false, message: 'Réparation prévue pour Linux seulement.' }));
  // Sans Wi-Fi commun (ou pare-feu) : la même liste dans un fichier, et les cartes du téléphone par un fichier aussi.
  on('phoneExport', async () => {
    const r = await dialog.showSaveDialog(win, { title: i18n.tr('Enregistrer la liste pour le téléphone'), defaultPath: path.join(app.getPath('desktop'), 'omni-telephone.omni'), filters: [{ name: 'Omni', extensions: ['omni'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const choice = phoneChoice();
    try { const payload = await phonePayload(); const lectures = choice.reading ? lectureSync(null) : null; if (lectures) payload.lectures = lectures; await fsp.writeFile(r.filePath, require('zlib').gzipSync(JSON.stringify(phonechoice.trim(payload, choice)))); }
    catch (e) { return { ok: false, message: 'Le fichier n\'a pas pu être enregistré : ' + e.message }; }
    return { ok: true, message: 'Fichier enregistré. Envoie-le sur ton téléphone, puis ouvre-le dans Omni, à la page « Mon PC ».' };
  });
  on('phoneImport', async () => {
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir le fichier du téléphone'), properties: ['openFile'], filters: [{ name: 'Omni', extensions: ['omni'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    try {
      const zlib = require('zlib');
      if ((await fsp.stat(r.filePaths[0])).size > 5 * 1024 * 1024) throw new Error('trop gros');
      const data = JSON.parse(zlib.gunzipSync(await fsp.readFile(r.filePaths[0]), { maxOutputLength: 20 * 1024 * 1024 }).toString('utf8'));
      if (data.app !== 'omni-android') throw new Error('autre fichier');
      const choice = phoneChoice();
      const gained = choice.cards ? await phoneCards(data.cards) : 0;
      const res = choice.cards ? await phoneApply(data.boosters) : { packs: 0 };
      const wheels = choice.wheels ? await mergeWheels(data.wheels) : { count: 0 };
      if (data.lectures && choice.reading) lectureSync(data.lectures);
      const got = [gained ? 'Cartes ajoutées depuis le téléphone : ' + gained + '.' : '', res.packs ? res.packs + ' booster(s) du téléphone ajouté(s) à ta collection.' : '', wheels.count ? 'Roues du téléphone ajoutées : ' + wheels.count + '.' : ''].filter(Boolean);
      return { ok: true, message: got.length ? got.join(' ') : 'Rien de nouveau : tout est déjà sur ce PC.' };
    } catch (e) {
      return { ok: false, message: 'Ce fichier ne vient pas d\'Omni pour Android.' };
    }
  });
  on('cardsView', async () => {
    const booster = await cardStore.booster(Date.now());
    return Object.assign({ ok: true, booster }, cardbox.view(await cardStore.data(), service.library.games));
  });
  on('roueImage', (data) => {   // « Copier l'image » du partage
    if (!(data instanceof ArrayBuffer || ArrayBuffer.isView(data)) || data.byteLength > roue.MAX_BYTES) return { ok: false };
    const img = nativeImage.createFromBuffer(Buffer.from(data instanceof ArrayBuffer ? data : data.buffer));
    if (img.isEmpty()) return { ok: false };
    clipboard.writeImage(img);
    return { ok: true };
  });
  // Diagnostic à coller dans un message : version, configuration de l'affichage et dernières lignes du journal (nettoyées).
  on('copyDiagnostic', async () => {
    let text = '';
    try { text = await fsp.readFile(logFile, 'utf8'); } catch (e) { /* pas encore de journal */ }
    const head = 'Omni ' + app.getVersion() + packNote + ' — Electron ' + process.versions.electron + ' — ' + process.platform + ' ' + process.arch + '\n';
    const out = head + 'Affichage : ' + (gpuSummary() || 'inconnu') + (vsyncOff ? ' — synchronisation verticale désactivée' : '') + (() => { const w = windowScreenInfo(); return w ? '\nFenêtre sur l\'écran ' + w.index + '/' + w.count + ' : ' + w.width + '×' + w.height + (w.hz ? ', ' + w.hz + ' Hz' : '') : ''; })() + '\n--- journal (dernières lignes) ---\n' + logtail.tail(text);
    clipboard.writeText(out.slice(0, 19000));
    return { ok: true, lines: out.split('\n').length };
  });
  on('requiredSpace', (gameId, index, precise) => service.requiredSpace(String(gameId), Number(index), !!precise));
  on('uninstall', (gameId, index, kind) => service.uninstall(String(gameId), Number(index), typeof kind === 'string' ? kind : undefined));
  on('uninstallPlan', (gameId, index) => service.uninstallPlan(String(gameId), Number(index)));   // 1.1.3
  on('createShortcut', (gameId, index, where) => service.createShortcut(String(gameId), Number(index), where === 'menu' ? 'menu' : 'desktop'));   // 1.1.2 : raccourci sur le Bureau
  on('wantShortcut', (gameId, index, want) => service.wantShortcut(String(gameId), Number(index), want === true));
  // 1.0.1 (test) : installation intégrée (Epic, GOG, Amazon)
  on('installInfo', (gameId, index) => service.installInfo(String(gameId), Number(index)));
  // 1.2.2 (Linux) : Proton
  on('protonState', force => service.protonState(!!force));
  on('protonSetDefault', id => service.protonSetDefault(String(id || '').slice(0, 200)));
  on('protonDownload', kind => service.protonDownload(String(kind || '').slice(0, 20)));
  on('protonCancel', () => service.protonCancel());
  on('protonRemove', id => service.protonRemove(String(id || '').slice(0, 200)));
  on('protonForGame', (gameId, index) => service.protonForGame(String(gameId), Number(index)));
  on('protonSetGame', (gameId, index, id) => service.protonSetGame(String(gameId), Number(index), String(id || '').slice(0, 200)));
  on('installGame', (gameId, index, diskId, opts) => service.installGame(String(gameId), Number(index), String(diskId == null ? '' : diskId).slice(0, 40), opts ? { dlc: !!opts.dlc, dlcList: Array.isArray(opts.dlcList) ? opts.dlcList.slice(0, 300).map(v => String(v).slice(0, 100)) : null, lang: String(opts.lang || '').slice(0, 12), proton: typeof opts.proton === 'string' ? opts.proton.slice(0, 200) : undefined } : undefined));
  on('installViaHeroic', (gameId, index) => service.installViaHeroic(String(gameId || ''), Number(index) || 0));   // 1.1.2
  on('installCancel', (id) => service.installCancel(String(id == null ? '' : id).slice(0, 40)));
  on('installsList', () => service.installsList());
  // 1.0.2 (test) : Steam téléchargé par Aurelia
  on('steamDlStatus', force => service.steamDlStatus(!!force));
  on('steamDlLogin', () => service.steamDlLogin().then(r => service.detectAfterLogin('Steam', r)));
  on('steamDlPasswordLogin', form => service.steamDlPasswordLogin(form).then(r => service.detectAfterLogin('Steam', r)));
  on('steamDlGuardCode', code => service.steamDlGuardCode(code));
  on('steamDlLoginCancel', () => service.steamDlLoginCancel());
  on('steamDlLoginWindow', () => service.steamDlLoginWindow());
  on('steamDlLogout', () => service.steamDlLogout());
  on('epicStatus', force => service.epicStatus(!!force));
  on('epicLogin', () => service.epicLogin().then(r => service.detectAfterLogin('Epic', r)));
  on('epicLogout', () => service.epicLogout());
  on('itchStatus', () => service.itchStatus());
  on('itchLogin', (text) => service.itchLogin(String(text == null ? '' : text).slice(0, 400)).then(r => service.detectAfterLogin('itch.io', r)));
  on('itchLogout', () => service.itchLogout());
  on('gogStatus', force => service.gogStatus(!!force));
  on('gogLogin', () => service.gogLogin().then(r => service.detectAfterLogin('GOG', r)));
  on('gogLoginManual', (step, text) => service.gogLoginManual(String(step), String(text == null ? '' : text).slice(0, 4000)).then(r => service.detectAfterLogin('GOG', r)));
  on('gogLogout', () => service.gogLogout());
  on('amazonStatus', force => service.amazonStatus(!!force));
  on('amazonLogin', () => service.amazonLogin().then(r => service.detectAfterLogin('Amazon', r)));
  on('amazonLoginManual', (step, text) => service.amazonLoginManual(String(step), String(text == null ? '' : text).slice(0, 4000)));
  on('amazonLogout', () => service.amazonLogout());
  on('webStatus', (name, force) => service.webStatus(String(name), !!force));
  on('webLogin', name => service.webLogin(String(name)).then(r => service.detectAfterLogin(String(name), r)));
  on('detectInfo', () => service.detectInfo());
  on('detectApply', (off, confirmed) => service.detectApply(Array.isArray(off) ? off.map(String).slice(0, 40) : [], confirmed === true));
  on('webLogout', name => service.webLogout(String(name)));
  on('shopShow', (id, query, rect, pageUrl) => {
    const r = shopView.show(String(id), query == null ? '' : String(query), toWindowRect(rect), pageUrl == null ? '' : String(pageUrl).slice(0, 2000));
    // 1.2.13 : une page de discussion déjà ouverte une fois pourra être chargée en arrière-plan aux prochains démarrages.
    const seen = (service && service.settings.chatSeen) || [];
    if (r && r.ok && ['discord', 'element', 'soc-steam'].includes(String(id)) && !seen.includes(String(id))) service.saveSettings({ chatSeen: seen.concat(String(id)) }).catch(() => {});
    return r;
  });
  on('shopBounds', rect => shopView.setBounds(toWindowRect(rect)));
  on('shopHide', () => { const r = shopView.hide(); focusMain(); return r; });
  // 1.2.14 : un menu d'Omni (« Réglages » de Social et Discord) passe par-dessus la page : son image d'abord, puis la page est garée.
  on('shopPicture', () => shopView.picture());
  on('shopCover', v => shopView.cover(v === true));
  on('shopNav', action => shopView.nav(String(action)));
  on('webPointer', (action, a, b) => (shopView ? shopView.pointer(String(action), a, b) : { ok: false }));   // 1.1.3 : curseur à la manette dans la page
  on('webFullExit', () => (shopView ? shopView.exitFull() : { ok: false }));   // 1.3.2 : B à la manette sort du plein écran d'une page
  on('webType', (action, value) => (shopView ? shopView.type(String(action), value) : { ok: false }));   // 1.4.12 : clavier à l'écran dans la page
  on('adblockStats', () => ({ blocked: adBlocked }));
  // Page Discord : micro, sortie audio et zoom, appliqués tout de suite (sans recharger) et enregistrés dans les réglages de l'utilisateur.
  on('discordSet', async p => {
    const now = shopView.setDiscord(p);
    await service.saveSettings({ discordMic: now.mic, discordAudio: now.audio, discordScreen: now.screen, discordZoom: now.zoom });
    return { ok: true, prefs: now };
  });
  // Réponse du choix de partage d'écran (fenêtre d'Omni → page Discord) : voir shop-view.js.
  on('screenPick', (token, sourceId, withAudio) => (shopView ? shopView.resolveScreenPick(token, typeof sourceId === 'string' ? sourceId : '', withAudio === true) : { ok: false }));
  on('openDiscord', () => service.openDiscord());
  // Social : ouvre l'application d'un launcher (liste fixe d'Omni).
  on('socialApp', launcher => service.socialApp(typeof launcher === 'string' ? launcher : ''));
  on('steamStatus', () => service.steamStatus());
  on('steamLogin', () => service.steamLogin().then(r => service.detectAfterLogin('Steam', r)));
  on('steamLogout', () => service.steamLogout());
  on('toolsStatus', () => ({ ok: true, tools: tools.status() }));
  on('electronStatus', async () => ({ ok: true, electron: await electronUpdater.status() }));
  on('electronSchedule', async () => {
    const st = await electronUpdater.status();
    if (!st.available) return { ok: false, message: 'Aucune mise à jour à préparer : vérifie d\'abord les mises à jour.', electron: st };
    const r = await electronUpdater.schedule(st.available);   // la version vient de notre vérification, pas de l'interface
    return { ok: r.ok, message: r.message, electron: await electronUpdater.status() };
  });
  on('appUpdateStatus', async () => ({ ok: true, app: await appUpd().status() }));
  // Fenêtre d'annonce de la mise à jour (application installée seulement) : « Télécharger », « Télécharger et installer », « Redémarrer et installer », « Chercher ».
  on('appUpdateAct', async action => {
    if (!exeUpdater || !exeUpdater.supported()) return { ok: false, message: 'Cette installation ne se met pas à jour par cette fenêtre.', app: await appUpd().status() };
    let r;
    if (action === 'download') r = await exeUpdater.stage();
    else if (action === 'download-install') r = await exeUpdater.stage({ install: true });
    else if (action === 'install') r = exeUpdater.installNow();
    else if (action === 'cancel-restart') r = exeUpdater.cancelRestart();
    else if (action === 'check') { const st = await exeUpdater.check(); r = { ok: !st.lastError, message: st.lastError || '' }; }
    else r = { ok: false, message: 'Action inconnue.' };
    return { ok: !!r.ok, message: r.message || '', app: exeUpdater.snapshot() };
  });
  // « Redémarrer et installer » : seulement pour l'application installée, et seulement quand la nouvelle version est déjà téléchargée et vérifiée.
  on('appInstallNow', async () => {
    const r = exeUpdater.installNow();
    return { ok: r.ok, message: r.message, app: await appUpd().status() };
  });
  // « Vérifier les mises à jour » : tout est vérifié, et ce qui est plus récent est téléchargé et préparé tout de suite, sans question ;
  // l'application reste utilisable pendant ce temps (elle ne redémarre jamais toute seule : la mise en place se fait au prochain lancement).
  // 1.0 : chaque étape est annoncée à l'interface (évènement « updates ») pour la barre de progression de l'écran de bienvenue ; rien n'est lu ni envoyé d'autre que des noms d'étapes.
  on('updatesRun', async () => {
    const msgs = [];
    const toolList = tools.status();
    const total = toolList.length * 2 + 2;
    let done = 0;
    const tick = (text) => { try { if (win && !win.isDestroyed()) win.webContents.send('updates', { done: Math.min(done, total), total, text }); } catch (e) { /* fenêtre en fermeture */ } };
    try {
      for (const t of toolList) { tick('Vérification de ' + t.label + '…'); await tools.check(t.name); done++; }
      for (const t of tools.status()) {
        if (t.state === 'update' && t.installable) {
          tick('Mise à jour de ' + t.label + '…');
          const r = await tools.install(t.name);
          msgs.push(t.label + ' : ' + (r.message || (r.ok ? 'mis à jour.' : 'échec.')));
        }
        done++;
      }
    } catch (e) { msgs.push('Outils : ' + (e && e.message ? e.message : e)); }
    done = toolList.length * 2;
    tick('Vérification d\'Electron…');
    try {
      const st = await electronUpdater.check();
      if (st.supported && st.available && st.pending !== st.available) {
        const r = await electronUpdater.prepare(st.available);
        msgs.push(r.message);
      } else if (st.lastError) msgs.push('Electron : ' + st.lastError + '.');
    } catch (e) { msgs.push('Electron : ' + (e && e.message ? e.message : e)); }
    done++;
    tick('Vérification d\'Omni…');
    try {
      const a = await appUpd().run();
      if (a.message) msgs.push(a.message);
    } catch (e) { msgs.push('Omni : ' + (e && e.message ? e.message : e)); }
    done = total;
    tick('Terminé.');
    const elState = await electronUpdater.status();
    const appState = await appUpd().status();
    const note = (!appState.feed && appState.supported) ? ' (Pour qu\'Omni se mette aussi à jour tout seul, indique l\'adresse du flux de mise à jour ci-dessous.)' : '';
    const waiting = (elState.pending || (appState.pending && appState.mode !== 'exe')) ? ' Rien à faire : tout se met en place au prochain démarrage, en quelques secondes.' : '';
    return { ok: true, message: (msgs.filter(Boolean).join(' ') || 'Tout est à jour.') + waiting + note, tools: tools.status(), electron: elState, app: appState };
  });
  on('electronCancel', async () => { const r = await electronUpdater.cancel(); return { ok: true, message: r.message, electron: await electronUpdater.status() }; });
  on('toolsUpdateAll', async () => {
    const lines = await tools.updateAll();
    return { ok: true, message: lines.join(' ') || 'Tous les outils sont à jour.', tools: tools.status() };
  });
  on('toolsInstall', async name => {
    const r = await tools.install(String(name));
    return { ok: r.ok, message: r.message, tools: tools.status() };
  });
  on('toolsLock', async (name, locked) => {
    const r = await tools.setLock(String(name), locked === true);
    return { ok: r.ok, message: r.message, tools: tools.status() };
  });
  on('toolsVersions', async name => tools.versions(String(name)));
  on('toolsInstallVersion', async (name, version) => {
    const r = await tools.installVersion(String(name), String(version));
    return { ok: r.ok, message: r.message, tools: tools.status() };
  });
  on('toolsRollback', async name => {
    const r = await tools.rollback(String(name));
    return { ok: r.ok, message: r.message, tools: tools.status() };
  });
  on('enrichSteam', () => service.enrichSteam());
  on('repairMetadata', () => service.repairMetadata());
  on('cancelEnrich', () => service.cancelEnrich());
  on('addManual', f => service.addManual(f));
  on('updateGame', (id, patch) => service.updateGame(id, patch));
  on('updateSource', (id, i, patch) => service.updateSource(id, i, patch));
  // 1.1.3 : actualités Steam et compatibilité Linux d'un jeu (seul le numéro Steam est envoyé).
  const findGame = id => service.library.games.find(g => g.id === String(id));
  // 2.0.1 (demandé) : langue des actualités, la même pour tous les jeux ; sans choix, celle d'Omni.
  const newsLang = () => service.settings.newsLang || (service.settings.lang === 'en' ? 'en' : 'fr');
  on('gameExtras', id => gameinfo.gameExtras(service.steamAppIdOf(findGame(id)), (u, o) => net.fetch(u, o), undefined, newsLang()));
  on('openGameLink', async (id, which) => {
    const appid = service.steamAppIdOf(findGame(id));
    if (!appid) return { ok: false, message: 'Ce jeu n\'a pas de fiche Steam.' };
    await shell.openExternal(which === 'proton' ? 'https://www.protondb.com/app/' + appid : 'https://store.steampowered.com/news/app/' + appid + '?l=' + (newsLang() === 'en' ? 'english' : 'french'));
    return { ok: true };
  });
  // 1.1.3 : « Pour toi » (statistiques, souhaits, jeux offerts, notifications).
  const steamIdNow = async () => String((service.settings.steamId || '') || (await service.steamStatus()).steamId || '');
  on('extrasStats', () => extras.stats(service.library.games));
  on('extrasNotifs', () => extras.notifs());
  on('extrasReadNotifs', clear => extras.readNotifs(!!clear));
  on('extrasFree', force => extras.free(!!force, service.settings.freeAlerts));
  on('wishList', () => extras.wishlist());
  on('wishAdd', v => extras.wishAdd(String(v || '').slice(0, 200)));
  on('wishRemove', id => extras.wishRemove(String(id)));
  on('wishImport', async () => extras.wishImport(await steamIdNow()));
  on('wishPrices', () => extras.wishPrices(false));
  // 1.1.3 : amis Steam. Gardés une minute pour ne pas fatiguer Steam.
  let friendsSeen = null;
  on('steamFriends', async (force) => {
    const apiKey = String(service.settings.steamApiKey || '').trim();
    const steamId = await steamIdNow();
    const sig = steamId + ':' + apiKey.length;
    if (!force && friendsSeen && friendsSeen.sig === sig && Date.now() - friendsSeen.at < 60000) return friendsSeen.value;
    const r = await steamfriends.fetchFriends({ apiKey, steamId, fetchImpl: webFetch });
    const value = r.ok ? r : { ok: false, reason: r.reason, message: steamfriends.MESSAGES[r.reason] };
    if (r.ok) friendsSeen = { at: Date.now(), sig, value };
    else log('Amis Steam : liste non lue (' + r.reason + ').');
    return value;
  });
  on('openForYou', async (kind, id) => {
    const urls = {
      epic: /^[a-z0-9-]{1,100}$/i.test(String(id || '')) ? 'https://store.epicgames.com/fr/p/' + id : 'https://store.epicgames.com/fr/free-games',
      steam: /^\d{1,10}$/.test(String(id || '')) ? 'https://store.steampowered.com/app/' + id : '',
      amazon: 'https://luna.amazon.com/claims/home',
      gog: 'https://www.gog.com/fr/games?priceRange=0,0&discounted=true',
      friend: /^\d{17}$/.test(String(id || '')) ? 'https://steamcommunity.com/profiles/' + id : ''
    };
    if (!urls[kind]) return { ok: false, message: 'Lien non autorisé.' };
    await shell.openExternal(urls[kind]);
    return { ok: true };
  });
  on('pickCover', async id => {
    if (!findGame(id)) return { ok: false, message: 'Jeu introuvable.' };
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir une image pour la jaquette'), properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png'] }] });
    const file = !r.canceled && r.filePaths && r.filePaths[0];
    if (!file) return { ok: false, canceled: true };
    let img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return { ok: false, message: 'Cette image ne peut pas être lue (utilise un fichier JPG ou PNG).' };
    if (img.getSize().width > 420) img = img.resize({ width: 420, quality: 'good' });
    const res = await service.updateGame(id, { customCover: 'data:image/jpeg;base64,' + img.toJPEG(84).toString('base64') });
    return res.ok ? { ok: true, message: 'Jaquette changée.' } : res;
  });
  on('removeGame', id => service.removeGame(id));

  // ---------- 1.1.3 : captures d'écran ----------
  let captureList = [];
  on('capturesList', async (page, only) => {
    const p = Math.max(0, Math.floor(Number(page) || 0));
    if (p === 0 || !captureList.length) {
      const appids = new Map();
      for (const g of service.library.games) for (const s of g.sources || []) if (s.launcher === 'Steam' && s.externalId) appids.set(String(s.externalId), g.title);
      captureList = await capturesCore.listCaptures({ fs: fsp, platform: process.platform, steamDir: await service.steamDirectory(), videosDir: app.getPath('videos'), extraDir: service.settings.capturesDir || '', names: id => appids.get(id) || '' });
    }
    // 1.4.5 : la fiche d'un jeu ne demande que ses captures (« only » : son titre) ; les numéros restent ceux de la liste entière.
    const want = typeof only === 'string' ? only.trim().toLowerCase() : '';
    const shown = captureList.map((c, id) => [c, id]).filter(([c]) => !want || String(c.game).toLowerCase() === want);
    const items = shown.slice(p * 24, p * 24 + 24).map(([c, id]) => {
      let thumb = '';
      try { const img = nativeImage.createFromPath(c.file); if (!img.isEmpty()) thumb = 'data:image/jpeg;base64,' + img.resize({ width: 320, quality: 'good' }).toJPEG(72).toString('base64'); } catch (e) { /* image illisible */ }
      return { id, at: c.at, game: c.game, thumb };
    });
    return { ok: true, items, total: shown.length, page: p };
  });
  // La page ne donne qu'un numéro de la liste : aucun chemin ne vient d'elle.
  on('captureOpen', async id => {
    const c = captureList[Math.floor(Number(id))];
    if (!c) return { ok: false, message: 'Capture introuvable.' };
    const err = await openPath(c.file);
    return err ? { ok: false, message: 'Cette capture ne peut pas être ouverte.' } : { ok: true };
  });
  on('captureFolder', async id => {
    const c = captureList[Math.floor(Number(id))];
    if (!c) return { ok: false, message: 'Capture introuvable.' };
    shell.showItemInFolder(c.file);
    return { ok: true };
  });
  on('capturesPickDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir un dossier de captures'), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    captureList = [];
    return service.saveSettings({ capturesDir: r.filePaths[0] });
  });

  // ---------- 1.1.3 : importer, exporter, synchroniser ----------
  on('importHeroic', async () => {
    const r = await importsCore.readHeroic({ platform: process.platform, env: sysEnv, home: os.homedir(), readFile: f => fsp.readFile(f, 'utf8') });
    if (!r.found) return { ok: false, message: 'Heroic n\'a pas été trouvé sur cet appareil.' };
    return service.importGames(r.games, 'Heroic');
  });
  on('importGalaxy', async () => {
    let file = path.join(process.env.ProgramData || 'C:\\ProgramData', 'GOG.com', 'Galaxy', 'storage', 'galaxy-2.0.db');
    if (!fs.existsSync(file)) {
      const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir le fichier galaxy-2.0.db de GOG Galaxy'), properties: ['openFile'], filters: [{ name: 'GOG Galaxy', extensions: ['db'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      file = r.filePaths[0];
    }
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-galaxy-'));
    try {
      const copy = path.join(tmp, 'galaxy.db');
      await fsp.copyFile(file, copy);
      for (const ext of ['-wal', '-shm']) await fsp.copyFile(file + ext, copy + ext).catch(() => {});
      return await service.importGames(importsCore.readGalaxy(copy), 'GOG Galaxy');
    } catch (e) {
      log('Import GOG Galaxy : ' + (e && e.message ? e.message : e));
      return { ok: false, message: 'La bibliothèque de GOG Galaxy ne peut pas être lue (détails dans journal.txt).' };
    } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
  });
  on('exportLibrary', async format => {
    const json = format === 'json';
    const r = await dialog.showSaveDialog(win, { title: i18n.tr('Exporter la bibliothèque'), defaultPath: path.join(app.getPath('desktop'), 'omni-bibliotheque.' + (json ? 'json' : 'csv')), filters: [{ name: json ? 'JSON' : 'CSV', extensions: [json ? 'json' : 'csv'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    try { await fsp.writeFile(r.filePath, json ? importsCore.exportJson(service.library.games) : importsCore.exportCsv(service.library.games), 'utf8'); }
    catch (e) { return { ok: false, message: 'Impossible d\'écrire ce fichier.' }; }
    return { ok: true, message: 'Bibliothèque exportée.' };
  });
  on('syncPickDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir le dossier de synchronisation'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    service.settings.syncStamp = '';
    service.settings.syncHash = '';
    await service.saveSettings({ syncDir: r.filePaths[0] });
    return service.syncFolder();
  });
  on('syncStop', () => service.saveSettings({ syncDir: '' }));
  on('syncNow', () => service.syncFolder());

  // ---------- 1.1.3 : ajouter Omni à Steam ----------
  on('addToSteam', async () => {
    const steamDir = await service.steamDirectory();
    if (!steamDir) return { ok: false, message: 'Steam n\'a pas été trouvé sur cet appareil.' };
    const running = process.platform === 'win32'
      ? /steam\.exe/i.test((await defaultExec('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH'], { timeout: 10000 })).stdout)
      : (await sysExec('pgrep', ['-x', 'steam'], { timeout: 10000 })).code === 0;
    if (running) return { ok: false, message: 'Ferme complètement Steam, puis recommence (sinon Steam efface l\'ajout).' };
    // Flatpak : Steam lance la commande « flatpak » de l'ordinateur.
    const flatpakBin = FLAT ? await linuxopen.findBin('flatpak', sysEnv, sysExists) : '';
    const exe = FLAT ? (flatpakBin || '/usr/bin/flatpak') : process.platform === 'linux' && process.env.APPIMAGE ? (stableAppImage(process.env.APPIMAGE) || process.env.APPIMAGE) : process.execPath;
    const options = (FLAT ? 'run ' + FLAT.id + ' ' : app.isPackaged ? '' : '"' + app.getAppPath() + '" ') + power.CONSOLE_FLAG;
    let users = [];
    try { users = (await fsp.readdir(path.join(steamDir, 'userdata'))).filter(u => /^\d+$/.test(u) && u !== '0'); } catch (e) { /* aucun compte */ }
    if (!users.length) return { ok: false, message: 'Connecte-toi une fois à Steam sur cet appareil, puis recommence.' };
    let added = 0, present = 0, failed = 0;
    for (const u of users) {
      const file = path.join(steamDir, 'userdata', u, 'config', 'shortcuts.vdf');
      try {
        const before = await fsp.readFile(file).catch(e => { if (e && e.code === 'ENOENT') return null; throw e; });
        const after = steamshortcut.addOmni(before, { exe, dir: path.dirname(exe), options });
        if (!after) { present++; continue; }
        if (before) await fsp.writeFile(file + '.omni-bak', before);
        else await fsp.mkdir(path.dirname(file), { recursive: true });
        await fsp.writeFile(file, after);
        added++;
      } catch (e) { failed++; log('Ajout à Steam : ' + (e && e.message ? e.message : e)); }
    }
    if (added) return { ok: true, message: 'Omni est ajouté à Steam. Démarre Steam pour le voir dans ta bibliothèque.' };
    if (present && !failed) return { ok: true, message: 'Omni est déjà dans Steam.' };
    return { ok: false, message: 'Impossible de modifier la liste des jeux non Steam (détails dans journal.txt). Rien n\'a été changé.' };
  });
  on('removeSource', (id, i) => service.removeSource(id, i));
  on('resetLibrary', () => service.resetLibrary());
  on('launch', (id, i, mode, answer) => service.launch(id, i, mode, answer && typeof answer === 'object'
    ? { choice: String(answer.choice || ''), token: String(answer.token || ''), remember: answer.remember === true } : undefined));
  on('setSaveChoice', (id, index, value) => service.setSaveChoice(String(id || ''), Number(index), String(value || '')));
  on('openStore', (id, i) => service.openStore(id, i));
  on('gameDlcs', (id, force) => service.gameDlcs(String(id), force === true));
  on('openDlc', (id, launcher, dlcId) => service.openDlc(String(id), String(launcher), String(dlcId).slice(0, 100)));
  on('installPause', id => service.installPause(String(id || '').slice(0, 40)));
  on('installResume', id => service.installResume(String(id || '').slice(0, 40)));
  on('installFirst', id => service.installFirst(String(id || '').slice(0, 40)));
  on('maintain', (id, i, mode, opts) => service.maintain(String(id), Number(i), String(mode), { dlc: !!(opts && opts.dlc) }));
  on('installLangs', (id, i) => service.installLangs(String(id), Number(i)));
  on('checkUpdates', () => service.checkUpdates());
  on('pendingUpdates', () => ({ ok: true, updates: service.pendingUpdates(), lastCheck: Number(service.settings.lastUpdateCheck) || 0 }));
  on('linkSteamApp', (id, text) => service.linkSteamApp(String(id), String(text == null ? '' : text).slice(0, 300)));
  on('openSteamDb', id => service.openSteamDb(String(id)));
  on('log', msg => { log('Interface : ' + String(msg).slice(0, 2000)); return { ok: true }; });
  on('dataInfo', () => ({ ok: true, dir: dataDir, state: dataState || '' }));
  on('openDataFolder', async () => {
    const err = await openPath(dataDir);
    return err ? { ok: false, message: err } : { ok: true };
  });
  on('openLog', async () => {
    const err = await openPath(logFile);
    return err ? { ok: false, message: err } : { ok: true };
  });
  // 1.1.3 (demandé) : vider journal.txt. L'écrivain est recréé : il remet son en-tête et repart avec des compteurs à zéro.
  on('clearLog', async () => {
    // 1.2.13 : le résultat est vérifié (le bouton a semblé sans effet lors d'un essai) ; en cas d'échec, la raison est écrite.
    try {
      await fsp.writeFile(logFile, '', 'utf8');
      if ((await fsp.stat(logFile)).size) throw new Error('le fichier n\'est pas vide');
    } catch (e) {
      log('Journal : effacement impossible (' + (e && e.code ? e.code : e && e.message ? e.message : e) + ').');
      return { ok: false, message: 'Je n\'ai pas pu effacer le journal (fichier ouvert ailleurs ?).' };
    }
    journalWriter = null;
    log('Journal effacé à ta demande. Omni ' + app.getVersion() + packNote + ' — ' + process.platform + ' ' + process.arch + '.');
    return { ok: true };
  });
  on('openLink', async url => {
    if (!HELP_LINKS.includes(url)) return { ok: false, message: 'Lien non autorisé.' };
    await shell.openExternal(url);
    return { ok: true };
  });
  on('pickExe', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: i18n.tr('Choisir le fichier qui lance le jeu'),
      properties: ['openFile'],
      // 1.2.17 : « .lnk » et « .cmd » ne se lancent pas sous Linux, ils n'y sont plus proposés.
      filters: [{ name: i18n.tr('Programmes et raccourcis'), extensions: process.platform === 'linux' ? ['exe', 'bat', 'sh', 'AppImage'] : ['exe', 'lnk', 'bat', 'cmd', 'sh', 'AppImage'] }, { name: i18n.tr('Tous les fichiers'), extensions: ['*'] }]
    });
    return r.canceled || !r.filePaths[0] ? { ok: false, canceled: true } : { ok: true, path: r.filePaths[0] };
  });
  on('pickDiskFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir un dossier qui contient des jeux'), properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? { ok: false, canceled: true } : { ok: true, path: r.filePaths[0] };
  });
  on('pickSteamDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir le dossier d\'installation de Steam'), properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? { ok: false, canceled: true } : { ok: true, path: r.filePaths[0] };
  });
  on('csvPick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: i18n.tr('Choisir un fichier JSON ou CSV'),
      properties: ['openFile'],
      filters: [{ name: i18n.tr('Fichiers JSON ou CSV'), extensions: ['json', 'csv', 'txt'] }, { name: i18n.tr('Tous les fichiers'), extensions: ['*'] }]
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const file = r.filePaths[0];
    const stat = await fsp.stat(file);
    if (stat.size > MAX_CSV_BYTES) return { ok: false, message: 'Ce fichier est trop gros pour être un export de jeux.' };
    const text = await fsp.readFile(file, 'utf8');
    return service.csvPreview(text, path.basename(file));
  });
  // ----- Sauvegardes de jeux (voir core/saves/) -----
  const VERSION_ID = /^(\d{4}-\d{2}-\d{2} \d{2}h\d{2}m\d{2}s|v-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)$/;   // 0.39.0 : nouveau nom lisible, ancien nom encore accepté
  const gameId = v => (typeof v === 'string' && v.length > 0 && v.length < 200 ? v : '');
  on('savesStatus', () => saves.status());
  on('savesDownload', opts => saves.updateManifest({ force: !!(opts && opts.force) }));
  on('savesScan', () => saves.scan());
  on('savesBackup', ids => saves.backup(Array.isArray(ids) ? ids.map(gameId).filter(Boolean).slice(0, 5000) : null, { reason: 'manuel', force: false }));
  on('savesList', () => saves.list());
  on('savesVersions', id => saves.versions(gameId(id)));
  on('savesRestore', (id, versionId) => saves.restore(gameId(id), typeof versionId === 'string' && VERSION_ID.test(versionId) ? versionId : undefined));
  on('savesUndo', id => saves.undoRestore(gameId(id)));
  on('savesRestorePlan', () => saves.restorePlan());
  on('savesRestoreAll', ids => saves.restoreAll(Array.isArray(ids) ? ids.map(gameId).filter(Boolean).slice(0, 5000) : null));
  on('savesOpenFolder', async () => {
    const dir = (await saves.status()).folder;
    await fsp.mkdir(dir, { recursive: true });
    const err = await openPath(dir);
    return err ? { ok: false, message: err } : { ok: true };
  });
  // Les dossiers viennent toujours d'une boîte de dialogue, jamais de la page.
  on('savesExport', async () => {
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir où exporter les sauvegardes de jeux (clé USB, disque, OneDrive…)'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return saves.exportTo(r.filePaths[0]);
  });
  on('savesImport', async () => {
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir le dossier « Sauvegarde jeux Omni » (ou celui qui le contient)'), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return saves.importFrom(r.filePaths[0]);
  });
  on('backupInfo', () => service.backupInfo());
  on('backupPickFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: i18n.tr('Choisir le dossier de l\'export'), properties: ['openDirectory', 'createDirectory'], defaultPath: service.backupInfo().folder || undefined });
    return r.canceled || !r.filePaths[0] ? { ok: false, canceled: true } : { ok: true, path: r.filePaths[0] };
  });
  on('backupExport', opts => service.exportBackup(Object.assign({}, opts, { appVersion: app.getVersion() })));
  on('backupShowFile', filePath => {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return { ok: false };
    shell.showItemInFolder(filePath);
    return { ok: true };
  });
  // Le chemin du fichier à importer vient toujours de la boîte de dialogue, jamais de la page.
  on('backupPickFile', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: i18n.tr('Choisir une sauvegarde d’Omni'),
      properties: ['openFile'],
      filters: [{ name: i18n.tr('Sauvegarde Omni (.zip)'), extensions: ['zip'] }, { name: i18n.tr('Tous les fichiers'), extensions: ['*'] }]
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return service.importInspect(r.filePaths[0]);
  });
  on('backupApply', (parts, opts) => service.importApply(parts, { launch: !!(opts && opts.launch === true) }));
  on('csvCommit', (token, mapping, options) => service.csvCommit(token, mapping, options));
}
