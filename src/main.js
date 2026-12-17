'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, dialog, shell, Menu, session, screen, clipboard, desktopCapturer, Tray, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const { spawn } = require('child_process');
const winbat = require('./core/winbat');
const { createCrashNotice } = require('./core/crashnotice');

const { Service } = require('./core/service');
const { JsonFile, SplitJsonFile } = require('./core/store');
const { emptyLibrary, LAUNCH_PROTOCOLS, STORE_HOSTS, isStoreHost } = require('./core/library');
const { createSteamSession } = require('./steam-session');
const { ToolManager } = require('./core/tools');
const { PythonRuntime } = require('./core/pyruntime');
const { ElectronUpdater } = require('./core/electronupdate');
const epicCore = require('./core/epic');
const disksCore = require('./core/disks');
const diskscan = require('./core/diskscan');
const linuxgames = require('./core/linuxgames');
const linuxapps = require('./core/linuxapps');
const { createEpicLogin } = require('./epic-login');
const { createWebLogin } = require('./web-login');
const gogCore = require('./core/gog');
const amazonCore = require('./core/amazon');
const weblibs = require('./core/weblibs');
const scanCore = require('./core/scan');
const shopsCore = require('./core/shops');
const { defaultExec } = require('./core/exec');
const batteryCore = require('./core/battery');
const { AppUpdater } = require('./core/appupdate');
const { ExeUpdater } = require('./core/exeupdate');
const autostart = require('./core/autostart');
const stablelink = require('./core/stablelink');
const desktopentry = require('./core/desktopentry');
const updateSchedule = require('./core/updateschedule');
const procwatch = require('./core/procwatch');
const { createShopView, browserAgent } = require('./shop-view');
const { createTrayMode } = require('./tray');
const { createSessionKeeper, targetsFor } = require('./core/sessionkeeper');
const uiscale = require('./core/uiscale');
const cookiesCore = require('./core/cookies');
const palette = require('./shared/palette');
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
const nextstart = require('./core/nextstart');
const screensCore = require('./core/screens');

// Redémarrage « puis mode console (ou bureau) » : Windows (RunOnce) ou le démarrage automatique de Linux rouvre Omni Gaming avec un drapeau (voir core/power.js).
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
// Linux : le fichier de démarrage « une seule fois » est retiré dès qu'Omni Gaming démarre (il a rempli son rôle).
function removeOnceEntry() {
  if (process.platform !== 'linux') return;
  try {
    const f = power.onceFilePath({ env: process.env, home: os.homedir() });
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
  'https://github.com/SoryaLuna/Omni-Gaming',
  'https://github.com/SoryaLuna/Omni-Gaming/issues'
];
const MAX_CSV_BYTES = 30 * 1024 * 1024;

// Dossier des données : on garde l'ancien (« Ma Ludotheque ») s'il existe, pour ne rien perdre au changement de nom (voir core/datadir.js).
// À faire avant tout accès à ce dossier, y compris le verrou d'instance unique.
try {
  if (typeof app.setPath === 'function') {
    app.setPath('userData', datadir.pickUserDataDir(app.getPath('appData'), p => { try { return fs.existsSync(p); } catch (e) { return false; } }));
  }
} catch (e) { /* on garde le dossier par défaut d'Electron */ }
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
// Linux (0.38) : nom du fichier .desktop d'Omni Gaming ; la barre des tâches (KDE, GNOME…) s'en sert pour relier la fenêtre à son icône et à son épinglage.
try { if (process.platform === 'linux' && typeof app.setDesktopName === 'function') app.setDesktopName(desktopentry.DESKTOP_NAME); } catch (e) { /* sans importance */ }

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
let logFile = null;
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

function log(message) {
  try {
    if (!logFile) return;
    fs.appendFileSync(logFile, '[' + new Date().toISOString() + '] ' + message + '\n');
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

const onSessionCreated = ses => { applyPasskeyPolicy(ses); applyNoticeGuard(ses); keepLogins(ses); };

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
      type: 'warning', title: 'Omni Gaming', buttons, defaultId: 0, cancelId: 0, noLink: true,
      message: i18n.tr('Une erreur inattendue est survenue.'),
      detail: i18n.tr('Omni Gaming peut continuer. Si quelque chose ne répond plus, redémarre-le. Les détails sont dans le journal (page Système › Voir le journal).')
    }).then(r => { if (restart && r && r.response === 1) restart(); }).catch(() => {});
  } catch (e2) { /* l'avertissement ne doit jamais provoquer une autre erreur */ }
});
process.on('unhandledRejection', e => log('Promesse rejetée : ' + (e && e.stack ? e.stack : e)));

// ----- Zone de notification (0.34) : la croix réduit Omni Gaming près de l'horloge (voir tray.js) -----
const trayMode = createTrayMode({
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
function bootInstance() {
  app.on('session-created', onSessionCreated);
  app.on('second-instance', (_event, argv) => {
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
    dialog.showErrorBox(i18n.tr('Omni Gaming ne peut pas démarrer'), String(e && e.message ? e.message : e));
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
    event.preventDefault();
    if (sessionKeeper) sessionKeeper.stop();
    const writes = [];
    if (sessionKeeper) writes.push(sessionKeeper.flushAll());
    if (shopView) writes.push(shopView.flushAll());
    const wait = new Promise(resolve => { const t = setTimeout(resolve, 2500); if (t && t.unref) t.unref(); });
    Promise.race([Promise.all(writes.map(p => Promise.resolve(p).catch(() => {}))).then(() => new Promise(r => setTimeout(r, 300))), wait]).then(() => {
      try { if (shopView) shopView.destroy(); } catch (e) { /* déjà fermées */ }
      try { if (service) service.stopDownloadWatch(); } catch (e) { /* tant pis */ }
      try { if (saves) saves.stop(); } catch (e) { /* tant pis */ }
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

// Quelle mise à jour d'Omni Gaming est la bonne ? L'application installée (.exe) passe par GitHub ; sinon, le dossier lancé avec Demarrer.bat garde son flux.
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

// Recherche prévue d'une mise à jour d'Omni Gaming (réglages « toutes les 1 jour / 1 semaine / 1 mois » et « à chaque démarrage »).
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
  await shell.openExternal(uri);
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
  log('Démarrage — Electron ' + process.versions.electron + ', Node ' + process.versions.node);
  // Linux (1.0, audit S4) : le lanceur a retiré le bac à sable de Chromium (raison dans la variable) : on le note aussi dans le journal.
  if (process.platform === 'linux' && process.env.OMNI_SANDBOX_NOTE) log('Linux : ' + String(process.env.OMNI_SANDBOX_NOTE).slice(0, 200) + ' (détails : ~/.local/state/omni-gaming/lanceur.log).');
  log('Données : ' + dataDir + ' (' + where.state + ')' + (where.message ? ' — ' + where.message : ''));

  // Outils de connexion (Legendary, gogdl, Nile) : mises à jour contrôlées, voir core/tools.js.
  // Sur Linux, Legendary et gogdl sont des scripts Python : Python du système, sinon Python autonome téléchargé (voir core/pyruntime.js).
  const python = new PythonRuntime({ dir: path.join(appDataDir, 'outils', 'python'), fetchImpl: (url, opts) => fetch(url, opts), log });
  await python.init();
  tools = new ToolManager({
    dir: path.join(appDataDir, 'outils'),
    fetchImpl: (url, opts) => fetch(url, opts),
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
    fetchImpl: (url, opts) => fetch(url, opts),
    log,
    getAuto: () => !service || service.settings.electronAutoUpdate !== false,
    run: runCommand
  });

  // Omni Gaming lui-même : flux https + empreinte SHA-256, préparé en arrière-plan, mis en place au prochain lancement (voir core/appupdate.js).
  appUpdater = new AppUpdater({
    appDir: path.join(__dirname, '..'),
    installed: app.getVersion(),
    packageName: 'omni-gaming',
    isPackaged: app.isPackaged,
    fetchImpl: (url, opts) => fetch(url, opts),
    log,
    getFeed: () => (service ? service.settings.updateFeedUrl : ''),
    getAuto: () => !service || service.settings.appAutoUpdate !== false
  });

  // Installation faite avec l'installateur .exe (0.35) : la mise à jour passe par les « Releases » GitHub, avec le module standard electron-updater.
  // Le module n'est chargé que dans l'application installée (jamais avec Demarrer.bat) ; s'il manquait, tout continuerait sans lui.
  // 0.38 : l'AppImage Linux se met à jour de la même façon (fichier latest-linux.yml de la même page « Releases »).
  const appImagePath = process.platform === 'linux' ? String(process.env.APPIMAGE || '') : '';
  let autoUpdaterModule = null;
  if (app.isPackaged && (process.platform === 'win32' || (process.platform === 'linux' && appImagePath))) {
    try { autoUpdaterModule = require('electron-updater').autoUpdater; } catch (e) { log('Mise à jour par GitHub indisponible (module absent) : ' + (e && e.message ? e.message : e)); }
  }
  exeUpdater = new ExeUpdater({
    autoUpdater: autoUpdaterModule,
    isPackaged: app.isPackaged,
    platform: process.platform,
    appImage: appImagePath,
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
      const quit = process.platform === 'win32' ? 'clic droit sur l\'icône près de l\'horloge › Quitter' : 'ferme la fenêtre d\'Omni Gaming';
      if (Notification.isSupported()) new Notification({ title: i18n.tr('Omni Gaming {} est prêt').replace('{}', v), body: i18n.tr('La mise à jour s\'installe quand tu quittes Omni Gaming (' + quit + '), ou tout de suite avec « Redémarrer et installer » dans Options.'), silent: true }).show();
    }
  });

  // Epic : la session de Legendary est rangée hors du dossier « donnees » (qu'on peut partager pour un diagnostic).
  const epicLogin = createEpicLogin({ getParent: () => (win && !win.isDestroyed() ? win : null), log });
  const legendary = epicCore.createLegendary({
    resolveTool: () => tools.resolve('legendary'),
    configDir: path.join(app.getPath('userData'), 'legendary'),
    log
  });
  const epic = {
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
    log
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
    log
  });
  const amazon = {
    toolReady: async () => (await tools.resolve('nile')).ok,
    installTool: () => tools.install('nile'),
    openLogin: url => amazonLogin.login(url),
    clearLogin: () => amazonLogin.clear(),
    nile
  };

  // La connexion au compte Xbox / Microsoft n'existe plus (version 0.14.1) : on efface l'ancienne session si elle avait été créée.
  const oldXboxDir = path.join(app.getPath('userData'), 'xbox');
  fsp.rm(oldXboxDir, { recursive: true, force: true }).then(() => log('Xbox : ancienne session de connexion effacée (si elle existait).')).catch(() => { /* rien à effacer */ });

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
      return scanCore.scanLaunchers({ platform: process.platform, fs: fsp, env: process.env, drives, log });
    }
  };

  // Boutiques dans la fenêtre : une vue web séparée par boutique (voir shop-view.js).
  shopView = createShopView({
    WebContentsView, session, desktopCapturer,
    winBuild: process.platform === 'win32' ? (parseInt(String(os.release()).split('.')[2], 10) || 0) : 0,   // 10.0.22631 -> 22631 (le son par application demande 20348 ou plus)
    discordPreload: path.join(__dirname, 'discord-preload.js'),
    getWindow: () => (win && !win.isDestroyed() ? win : null),
    openExternal,
    onCtrlR: askRestart, isCtrlR,
    getLang: () => (service && service.settings ? service.settings.lang : 'fr'),
    emit: (channel, payload) => {
      if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
    },
    adblockEnabled: () => !service || service.settings.adblock !== false,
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
  gameWindow = gamewindow.createGameWindow({ getWin: () => win, enabled: () => (process.platform === 'win32' || process.platform === 'linux') && (!service || service.settings.minimizeOnLaunch !== false), keepVisible: onSecondaryScreen, afterFront: () => focusMain(), log });
  service = new Service({
    version: app.getVersion(),
    systemLocale: app.getLocale ? app.getLocale() : '',   // 1.0 : langue proposée à une première installation
    enrichRateRetries: 12,   // Steam limite à environ 200 fiches par 5 minutes : on attend puis on reprend tout seul (jusqu'à 1 h)
    libraryFile: new JsonFile(path.join(dataDir, 'bibliotheque.json'), emptyLibrary),
    // 1.0 (audit S1) : les clés d'API (Steam, itch.io) ne sont plus dans Documents ; elles sont dans le dossier privé de l'application.
    settingsFile: new SplitJsonFile(path.join(dataDir, 'reglages.json'), () => ({}), { keys: ['steamApiKey', 'itchApiKey'], secretFile: path.join(app.getPath('userData'), 'prive', 'cles-api.json') }),
    fetchImpl: (url, opts) => fetch(url, opts),
    openExternal,
    openLoginBrowser,
    spawnDetached,
    fileExists: async p => { try { await fsp.access(p); return true; } catch (e) { return false; } },
    emit: (channel, payload) => {
      if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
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
    webAccounts,
    launchers,
    disks: { list: () => disksCore.listDisks() },
    // 0.40.3 (Linux) : jeux installés avec Heroic (natif, Flatpak) ou Lutris, en lecture seule (core/linuxgames.js)
    linuxDetect: process.platform === 'linux' ? () => linuxgames.detect({
      home: os.homedir(), env: process.env, exec: defaultExec,
      exists: async p => { try { await fsp.access(p); return true; } catch (e) { return false; } },
      readFile: f => fsp.readFile(f, 'utf8')
    }) : null,
    // 1.1 (Linux) : retrouver Heroic et Faugus Launcher pour les ouvrir depuis Omni Gaming (core/linuxapps.js)
    linuxApps: process.platform === 'linux' ? { find: name => linuxapps.find(name, { home: os.homedir(), env: process.env, exists: async p => { try { await fsp.access(p); return true; } catch (e) { return false; } } }) } : null,
    // 0.40.3 : recherche des jeux installés sur les disques (lecture seule ; voir core/diskscan.js)
    diskFinder: {
      fs: { readdir: (d, o) => fsp.readdir(d, o), readFile: (f) => fsp.readFile(f, 'utf8') },
      roots: async ({ network, extra }) => {
        let list = [];
        try { list = await disksCore.listDisks(); } catch (e) { log('Recherche sur les disques : liste des disques illisible (' + e.message + ')'); }
        return diskscan.pickRoots({ platform: process.platform, disks: list, network, extra, home: os.homedir(), exists: p => { try { return fs.existsSync(p); } catch (e) { return false; } } });
      }
    },
    // Lecture seule : le programme est-il en cours d'exécution ? (« tasklist » de Windows)
    isProcessRunning: name => procwatch.exeRunning(name, defaultExec),
    isPathRunning: dir => procwatch.pathRunning(dir, defaultExec),
    isSteamAppRunning: appid => procwatch.steamAppRunning(appid, defaultExec),
    killGame: target => procwatch.killGame(target, defaultExec),
    backup: {
      desktopDir: app.getPath('desktop'),
      mkdir: dir => fsp.mkdir(dir, { recursive: true }),
      exists: async f => { try { await fsp.access(f); return true; } catch (e) { return false; } },
      writeFile: (file, buf) => fsp.writeFile(file, buf),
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
      exec: defaultExec,
      screens: screen.getAllDisplays().map(d => ({ width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor), scale: d.scaleFactor, hz: Number(d.displayFrequency) || 0 })),
      app: { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, vsyncOff, gpu: gpuSummary(), windowScreen: windowScreenInfo(), uiScale: scaleInfo() }
    }),
    log
  });
  await service.init();
  i18n.setLang(service.settings.lang);   // 1.0 : le processus principal parle la langue choisie
  applyMenuEntry();   // Linux : raccourci du menu (avant la fenêtre, pour que la barre des tâches la relie tout de suite à son icône)
  if (service.settings && service.settings.autoStartOs) applyAutostart();   // le dossier d'Omni a pu changer de place : on remet l'entrée de démarrage à jour
  service.startDownloadWatch();
  saves = new savesCore.SaveManager({
    dataDir: path.join(appDataDir, 'outils', 'ludusavi'),
    vaultDir: () => datamove.savesDir(safeDocumentsDir()),
    documentsDir: () => safeDocumentsDir(),
    getGames: () => (service ? service.library.games : []),
    getSettings: () => (service ? service.settings : {}),
    findSteamDir: () => (service ? service.steamDirectory() : ''),
    fetchImpl: (url, opts) => fetch(url, opts),
    emit: (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); },
    isRunning: id => !!(service && service.running.has(id)),
    platform: process.platform, env: process.env, homedir: os.homedir(), osUserName: (() => { try { return os.userInfo().username; } catch (e) { return ''; } })(),
    log
  });
  setTimeout(() => { if (saves) saves.maybeRefresh().catch(() => {}); }, 90 * 1000);   // base de règles de plus d'un mois (déjà téléchargée une fois) : mise à jour discrète
  reapplyPasskeyPolicy();   // réglage lu : les sessions déjà créées suivent le choix de l'utilisateur


  // Aucune permission (caméra, micro, notifications...) n'est jamais accordée.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  Menu.setApplicationMenu(null);
  registerIpc(dataDir, where.state);
  createWindow();
  // Écran changé, résolution ou échelle Windows modifiées : l'interface se réajuste toute seule.
  if (typeof screen.on === 'function') { screen.on('display-metrics-changed', () => { applyUiScale(); sendDisplay(false); }); screen.on('display-added', () => { applyUiScale(); sendDisplay(false); }); screen.on('display-removed', () => { applyUiScale(); sendDisplay(false); }); }
  // Vérification discrète : 20 secondes après le démarrage, puis toutes les 6 heures (une fois par jour au maximum).
  // Les outils manquants (Legendary, gogdl, Nile) sont installés d'office, puis les petites corrections suivent.
  const autoTools = async () => {
    try {
      for (const d of await tools.ensureInstalled()) log('Outils (installation automatique) : ' + d.message);
      for (const d of await tools.autoUpdate()) log('Outils : ' + d.message);
      await electronUpdater.autoCheck();
    } catch (e) { log('Outils : ' + (e && e.message ? e.message : e)); }
  };
  setTimeout(autoTools, 20 * 1000).unref();
  setInterval(autoTools, 6 * 3600 * 1000).unref();
  // Omni Gaming lui-même (0.37) : recherche au démarrage (si coché), puis dès que le délai choisi est passé (vérifié toutes les 30 minutes).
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
// écran changé) : les animations d'Omni Gaming suivent cette fréquence (voir shared/framerate.js).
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

// « Démarrer Omni Gaming avec Windows » : une entrée dans la liste des programmes de démarrage de CET utilisateur (aucun droit administrateur).
// Version installée : on lance l'exécutable ; version « Demarrer.bat » : on lance Electron avec le dossier de l'application.
function applyAutostart() {
  if (process.platform === 'linux') {   // 0.38 : Linux, un fichier .desktop dans ~/.config/autostart (voir core/autostart.js)
    try {
      const want = !!(service && service.settings && service.settings.autoStartOs);
      const info = { env: process.env, home: os.homedir(), execPath: process.execPath, appPath: app.getAppPath(), isPackaged: app.isPackaged, appImage: want ? stableAppImage(process.env.APPIMAGE || '') : (process.env.APPIMAGE || '') };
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
    app.setLoginItemSettings({ openAtLogin: want, path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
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

// Linux, lancé depuis une AppImage (0.38) : raccourci « Omni Gaming » dans le menu des applications, avec le logo. C'est ce qui permet de l'épingler à la barre des tâches.
// Réglage « menuEntry » (activé par défaut) ; décoché, on retire nos deux fichiers.
function applyMenuEntry() {
  if (process.platform !== 'linux') return;
  try {
    const want = !service || !service.settings || service.settings.menuEntry !== false;
    const info = { env: process.env, home: os.homedir(), appImage: process.env.APPIMAGE || '', iconSource: path.join(__dirname, 'assets', 'icon.png') };
    if (want) {
      if (!info.appImage) return;   // lancé autrement (dossier + demarrer.sh) : pas d'AppImage à viser
      const r = desktopentry.apply(desktopentry.plan(Object.assign({}, info, { execPath: stableAppImage(info.appImage) })), true, fs);
      if (r.skipped) log('Menu des applications : raccourci géré par un outil AppImage, laissé tel quel.');
      if (r.changed) log('Menu des applications : raccourci Omni Gaming mis à jour (épinglable à la barre des tâches).');
    } else {
      const r = desktopentry.apply(desktopentry.paths(info) || {}, false, fs);
      stablelink.remove(info, fs);
      if (r.changed) log('Menu des applications : raccourci Omni Gaming retiré.');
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
function isCtrlR(input) {
  return !!input && input.type === 'keyDown' && !!input.control && !input.shift && !input.alt && !input.meta && String(input.key).toLowerCase() === 'r';
}

function focusMain() {
  try {
    if (!win || win.isDestroyed()) return;
    if (!win.isFocused()) win.focus();
    win.webContents.focus();
  } catch (e) { log('Focus : ' + (e && e.message ? e.message : e)); }
}

// La vue d'une boutique est une fenêtre à part : ses bornes sont en pixels de la fenêtre, pas de la page zoomée.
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
  const consoleTheme = uiMode === 'console' ? palette.CONSOLE_THEMES.find(c => c.id === service.settings.consoleTheme) : null;
  const theme = consoleTheme ? consoleTheme.id : service.settings.theme;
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
    title: i18n.tr('Omni Gaming'),
    icon: path.join(__dirname, 'assets', 'icon.png'),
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
  // 0.40.3 : l'icône de la barre des tâches (et de la relance depuis la barre) est celle du programme, pas celle d'un ancien raccourci épinglé.
  try {
    const details = require('./core/wintaskbar').appDetails({ platform: process.platform, packaged: app.isPackaged, execPath: process.execPath });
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
  const sendFocus = () => { try { if (win && !win.isDestroyed()) win.webContents.send('winfocus', { focused: windowFront() }); } catch (e) { /* fenêtre en fermeture */ } };
  for (const ev of ['focus', 'blur', 'minimize', 'restore', 'show', 'hide']) win.on(ev, sendFocus);
  win.webContents.on('did-finish-load', sendFocus);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('render-process-gone', (_e, d) => log('Interface arrêtée : ' + d.reason));
  // F12 ou Ctrl+Maj+I : ouvre les outils de diagnostic (utile pour copier une erreur).
  win.webContents.on('before-input-event', (e, input) => {
    if (isCtrlR(input)) { e.preventDefault(); askRestart(); return; }
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
      win.webContents.toggleDevTools();
      e.preventDefault();
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('close', () => { rememberWindowPlace(); });   // 0.38.2 : dernière position, avant que la fenêtre se ferme ou se cache
  win.on('close', e => { trayMode.onWindowClose(e); });
  win.on('session-end', () => trayMode.markQuitting());   // arrêt ou fermeture de session Windows : ne rien retenir
  win.on('closed', () => { win = null; clearTimeout(resizeTimer); clearTimeout(moveTimer); clearTimeout(placeTimer); });
}

function registerIpc(dataDir, dataState) {
  const trusted = event => {
    const url = event.senderFrame && event.senderFrame.url;
    return !!url && url.startsWith('file://');
  };
  const on = (name, fn) => ipcMain.handle('api:' + name, async (event, ...args) => {
    if (!trusted(event)) throw new Error('Appel refusé.');
    try {
      return await fn(...args);
    } catch (e) {
      log('Erreur dans ' + name + ' : ' + (e && e.stack ? e.stack : e));
      return { ok: false, message: 'Erreur inattendue : ' + (e && e.message ? e.message : e) };
    }
  });

  on('getState', () => Object.assign(service.getState(), { startConsole: START_MODE === 'console', startDesktop: START_MODE === 'bureau', scaleMethod: SCALE_METHOD, winFocused: windowFront(), displayHz: windowDisplayHz() }));
  // 1.0 : la langue a changé dans la page : le processus principal la suit (boîtes de dialogue, menu de la zone de notification).
  on('languageChanged', (l) => { const v = i18n.setLang(String(l || '')); try { if (shopView && shopView.setLang) shopView.setLang(); } catch (e) { /* sans gravité */ } try { trayMode.relabel(); } catch (e) { /* sans gravité */ } return { ok: true, lang: v }; });
  on('saveSettings', async p => {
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
  on('syncAll', () => service.syncAll());
  on('detectionTest', () => service.detectionTest());
  on('diskSearchNow', () => service.diskSearchNow());
  on('storageOverview', () => service.storageOverview());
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
    if (batteryAnswer === null) batteryAnswer = batteryCore.hasBattery({ platform: process.platform, exec: defaultExec, readdir: fsp.readdir, readFile: (f) => fsp.readFile(f, 'utf8') });
    try { return { ok: true, present: !!(await batteryAnswer) }; } catch (e) { batteryAnswer = null; return { ok: true, present: false }; }
  });
  // 0.40.3 : « Changer d'écran » (mode console). La liste suit les écrans branchés ; le déplacement quitte le plein écran, pose la fenêtre sur l'écran visé,
  // puis repasse en plein écran (c'est la seule façon fiable sous Windows). Sous Wayland, Electron ne sait pas poser une fenêtre : on le dit (« unsupported »)
  // et l'interface propose de passer par le mode bureau.
  on('listScreens', () => {
    try {
      const all = screen.getAllDisplays();
      const here = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
      return { ok: true, screens: screensCore.describe(all, { hereId: here && here.id, primaryId: screen.getPrimaryDisplay().id }), wayland: screensCore.waylandLikely(process.platform, process.env), confirmSeconds: screensCore.CONFIRM_SECONDS };
    } catch (e) { return { ok: false, screens: [], message: e && e.message ? e.message : String(e) }; }
  });
  on('moveToScreen', async (id) => {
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
      if (before === target.id) return { ok: true, same: true, previousId: before };
      log('Changer d\'écran : de l\'écran ' + before + ' vers ' + target.id + ' (' + (screensCore.signature(target) || {}).width + '×' + (screensCore.signature(target) || {}).height + ').');
      const wasFull = win.isFullScreen();
      if (wasFull) { win.setFullScreen(false); await wait('leave-full-screen', 2000); await pause(120); }
      win.setBounds(screensCore.targetRect(target.bounds));
      await pause(250);
      const moved = hereId() === target.id;
      if (wasFull) { win.setFullScreen(true); await wait('enter-full-screen', 2000); await pause(120); }
      const ok = moved && hereId() === target.id;
      if (!ok) { log('Changer d\'écran : la fenêtre n\'a pas pu être déplacée (' + process.platform + (screensCore.waylandLikely(process.platform, process.env) ? ', Wayland' : '') + ').'); return { ok: false, unsupported: true, previousId: before, message: 'La fenêtre n\'a pas pu être déplacée sur cet écran.' }; }
      if (service) service.saveSettings({ consoleScreen: screensCore.signature(target) }).catch(() => { /* on réessaiera au prochain déplacement */ });
      applyUiScale(); sendDisplay(true);
      return { ok: true, previousId: before };
    } catch (e) {
      log('Changer d\'écran : ' + (e && e.message ? e.message : e));
      try { if (uiMode === 'console' && !win.isFullScreen()) win.setFullScreen(true); } catch (e2) { /* fenêtre fermée */ }
      return { ok: false, message: 'Le déplacement a échoué : ' + (e && e.message ? e.message : e) };
    }
  });
  on('quitApp', () => { setTimeout(() => app.quit(), 50); return { ok: true }; });
  // 1.0 : « Redémarrer Omni » (Ctrl+R, écran de bienvenue après une mise à jour) : relance le même programme dans le même mode, puis quitte proprement
  // (la sortie normale écrit d'abord les connexions sur le disque). Sous Linux (AppImage) on relance le fichier AppImage, pas son dossier temporaire.
  const restartOmni = (mode) => {
    const wanted = mode === 'console' || mode === 'bureau' ? mode : uiMode;
    try {
      const rest = process.argv.slice(1).filter(a => a !== power.CONSOLE_FLAG && a !== power.DESKTOP_FLAG);
      const opts = { args: rest.concat(wanted === 'console' ? power.CONSOLE_FLAG : power.DESKTOP_FLAG) };
      if (process.platform === 'linux' && process.env.APPIMAGE) opts.execPath = stableAppImage(process.env.APPIMAGE) || process.env.APPIMAGE;
      app.relaunch(opts);
    } catch (e) {
      log('Redémarrage d\'Omni impossible : ' + (e && e.message ? e.message : e));
      return { ok: false, message: 'Le redémarrage a échoué : ferme Omni Gaming puis rouvre-le.' };
    }
    log('Redémarrage d\'Omni demandé (mode ' + wanted + ').');
    setTimeout(() => app.quit(), 50);
    return { ok: true };
  };
  on('restartOmni', restartOmni);
  crashRestart = () => restartOmni();
  // « Le jeu est fermé » : quand Omni croit encore qu'un jeu tourne et que ce n'est plus vrai.
  on('forgetRunning', id => service.forgetRunning(typeof id === 'string' ? id : ''));
  on('forceCloseGame', id => service.forceCloseGame(typeof id === 'string' ? id : ''));
  // La fenêtre principale reprend le focus (après une boutique, ou si le système l'a donné à une autre fenêtre) : sans lui, la manette « joue »
  // les sons mais l'interface ne bouge plus à l'écran.
  on('focusMain', () => { focusMain(); return { ok: true }; });
  // Éteindre / redémarrer l'ordinateur : l'interface a déjà demandé confirmation. Aucune ligne de commande n'est interprétée (fichier + arguments).
  on('powerAction', async (kind, startMode) => {
    if (typeof kind !== 'string') return { ok: false, message: 'Action inconnue.' };
    const mode = power.START_MODES.includes(startMode) ? startMode : '';
    const exe = process.platform === 'linux' && process.env.APPIMAGE ? stableAppImage(process.env.APPIMAGE) : '';
    const plan = power.powerCommand(kind, { platform: process.platform, execPath: process.execPath, appPath: app.getAppPath(), defaultApp: !!process.defaultApp, isPackaged: app.isPackaged,
      env: process.env, home: os.homedir(), appImage: exe, startMode: mode });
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
      const r = await defaultExec(step.file, step.args, { timeout: 15000 });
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
  // Diagnostic à coller dans un message : version, configuration de l'affichage et dernières lignes du journal (nettoyées).
  on('copyDiagnostic', async () => {
    let text = '';
    try { text = await fsp.readFile(logFile, 'utf8'); } catch (e) { /* pas encore de journal */ }
    const head = 'Omni Gaming ' + app.getVersion() + ' — Electron ' + process.versions.electron + ' — ' + process.platform + ' ' + process.arch + '\n';
    const out = head + 'Affichage : ' + (gpuSummary() || 'inconnu') + (vsyncOff ? ' — synchronisation verticale désactivée' : '') + (() => { const w = windowScreenInfo(); return w ? '\nFenêtre sur l\'écran ' + w.index + '/' + w.count + ' : ' + w.width + '×' + w.height + (w.hz ? ', ' + w.hz + ' Hz' : '') : ''; })() + '\n--- journal (dernières lignes) ---\n' + logtail.tail(text);
    clipboard.writeText(out.slice(0, 19000));
    return { ok: true, lines: out.split('\n').length };
  });
  on('requiredSpace', (gameId, index) => service.requiredSpace(String(gameId), Number(index)));
  on('uninstall', (gameId, index) => service.uninstall(String(gameId), Number(index)));
  on('epicStatus', force => service.epicStatus(!!force));
  on('epicLogin', () => service.epicLogin());
  on('epicLogout', () => service.epicLogout());
  on('itchStatus', () => service.itchStatus());
  on('itchLogin', (text) => service.itchLogin(String(text == null ? '' : text).slice(0, 400)));
  on('itchLogout', () => service.itchLogout());
  on('gogStatus', force => service.gogStatus(!!force));
  on('gogLogin', () => service.gogLogin());
  on('gogLoginManual', (step, text) => service.gogLoginManual(String(step), String(text == null ? '' : text).slice(0, 4000)));
  on('gogLogout', () => service.gogLogout());
  on('amazonStatus', force => service.amazonStatus(!!force));
  on('amazonLogin', () => service.amazonLogin());
  on('amazonLoginManual', (step, text) => service.amazonLoginManual(String(step), String(text == null ? '' : text).slice(0, 4000)));
  on('amazonLogout', () => service.amazonLogout());
  on('webStatus', (name, force) => service.webStatus(String(name), !!force));
  on('webLogin', name => service.webLogin(String(name)));
  on('webLogout', name => service.webLogout(String(name)));
  on('shopShow', (id, query, rect, pageUrl) => shopView.show(String(id), query == null ? '' : String(query), toWindowRect(rect), pageUrl == null ? '' : String(pageUrl).slice(0, 2000)));
  on('shopBounds', rect => shopView.setBounds(toWindowRect(rect)));
  on('shopHide', () => { const r = shopView.hide(); focusMain(); return r; });
  on('shopNav', action => shopView.nav(String(action)));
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
  // Social : ouvre l'application d'un launcher (liste fixe d'Omni Gaming).
  on('socialApp', launcher => service.socialApp(typeof launcher === 'string' ? launcher : ''));
  on('steamStatus', () => service.steamStatus());
  on('steamLogin', () => service.steamLogin());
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
    tick('Vérification d\'Omni Gaming…');
    try {
      const a = await appUpd().run();
      if (a.message) msgs.push(a.message);
    } catch (e) { msgs.push('Omni Gaming : ' + (e && e.message ? e.message : e)); }
    done = total;
    tick('Terminé.');
    const elState = await electronUpdater.status();
    const appState = await appUpd().status();
    const note = (!appState.feed && appState.supported) ? ' (Pour qu\'Omni Gaming se mette aussi à jour tout seul, indique l\'adresse du flux de mise à jour ci-dessous.)' : '';
    const waiting = (elState.pending || (appState.pending && appState.mode !== 'exe')) ? ' Rien à faire : tout se met en place au prochain démarrage, en quelques secondes.' : '';
    return { ok: true, message: (msgs.filter(Boolean).join(' ') || 'Tout est à jour.') + waiting + note, tools: tools.status(), electron: elState, app: appState };
  });
  on('electronCancel', async () => { const r = await electronUpdater.cancel(); return { ok: true, message: r.message, electron: await electronUpdater.status() }; });
  on('toolsInstall', async name => {
    const r = await tools.install(String(name));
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
  on('removeGame', id => service.removeGame(id));
  on('removeSource', (id, i) => service.removeSource(id, i));
  on('resetLibrary', () => service.resetLibrary());
  on('launch', (id, i, mode) => service.launch(id, i, mode));
  on('openStore', (id, i) => service.openStore(id, i));
  on('linkSteamApp', (id, text) => service.linkSteamApp(String(id), String(text == null ? '' : text).slice(0, 300)));
  on('openSteamDb', id => service.openSteamDb(String(id)));
  on('log', msg => { log('Interface : ' + String(msg).slice(0, 2000)); return { ok: true }; });
  on('dataInfo', () => ({ ok: true, dir: dataDir, state: dataState || '' }));
  on('openDataFolder', async () => {
    const err = await shell.openPath(dataDir);
    return err ? { ok: false, message: err } : { ok: true };
  });
  on('openLog', async () => {
    const err = await shell.openPath(logFile);
    return err ? { ok: false, message: err } : { ok: true };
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
      filters: [{ name: i18n.tr('Programmes et raccourcis'), extensions: ['exe', 'lnk', 'bat', 'cmd', 'sh', 'AppImage'] }, { name: i18n.tr('Tous les fichiers'), extensions: ['*'] }]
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
    const err = await shell.openPath(dir);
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
      title: i18n.tr('Choisir une sauvegarde d’Omni Gaming'),
      properties: ['openFile'],
      filters: [{ name: i18n.tr('Sauvegarde Omni Gaming (.zip)'), extensions: ['zip'] }, { name: i18n.tr('Tous les fichiers'), extensions: ['*'] }]
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return service.importInspect(r.filePaths[0]);
  });
  on('backupApply', parts => service.importApply(parts));
  on('csvCommit', (token, mapping, options) => service.csvCommit(token, mapping, options));
}
