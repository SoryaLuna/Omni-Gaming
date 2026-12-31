'use strict';
// Seul pont entre l'interface et le reste du programme : une liste fermée de fonctions.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const NAMES = [
  'getState', 'saveSettings', 'languageChanged', 'restartOmni', 'hasBattery', 'batteryState', 'syncAll', 'steamStatus', 'steamLogin', 'steamLogout',
  'ensureStoreImages', 'installSize', 'epicStatus', 'epicLogin', 'epicLogout', 'itchStatus', 'itchLogin', 'itchLogout', 'gogStatus', 'gogLogin', 'gogLoginManual', 'gogLogout', 'amazonStatus', 'amazonLogin', 'amazonLoginManual', 'amazonLogout', 'systemInfo', 'listScreens', 'moveToScreen', 'setPrimaryFollow', 'restorePrimary', 'makePrimary', 'detectionTest', 'copyDiagnostic', 'copyText', 'consoleMode', 'quitApp', 'forgetRunning', 'forceCloseGame', 'cloudSaveCheck', 'cloudSaveApply', 'setSaveChoice', 'cloudSaveFolder', 'radioState', 'radioSearch', 'radioFavorite', 'radioPrefs', 'radioPlayed', 'radioAdd', 'socialApp', 'screenPick', 'focusMain', 'powerAction', 'openDiscord', 'backupInfo', 'backupPickFolder', 'backupExport', 'backupShowFile', 'backupPickFile', 'backupApply', 'loadAchievements', 'achievementsDiagnose', 'whatsNew', 'whatsNewSeen', 'webStatus', 'webLogin', 'webLogout', 'shopShow', 'shopBounds', 'shopHide', 'shopPicture', 'shopCover', 'shopNav', 'webPointer', 'webFullExit', 'uninstallPlan', 'gameDlcs', 'openDlc', 'installPause', 'installResume', 'installFirst', 'maintain', 'installLangs', 'checkUpdates', 'pendingUpdates', 'omniInfo', 'omniReset', 'omniUninstall', 'omniRemovalInfo', 'omniReinstall', 'adblockStats', 'discordSet', 'storageOverview', 'requiredSpace', 'uninstall', 'installInfo', 'installGame', 'protonState', 'protonSetDefault', 'protonDownload', 'protonCancel', 'protonRemove', 'protonForGame', 'protonSetGame', 'installViaHeroic', 'installCancel', 'installsList', 'steamDlStatus', 'steamDlLogin', 'steamDlLoginCancel', 'steamDlPasswordLogin', 'steamDlGuardCode', 'steamDlLoginWindow', 'steamDlLogout', 'enrichSteam', 'repairMetadata', 'cancelEnrich',
  'addManual', 'updateGame', 'updateSource', 'gameExtras', 'openGameLink', 'pickCover', 'extrasStats', 'extrasNotifs', 'extrasReadNotifs', 'extrasFree', 'wishList', 'wishAdd', 'wishRemove', 'wishImport', 'wishPrices', 'openForYou', 'removeGame', 'removeSource', 'resetLibrary',
  'toolsStatus', 'toolsUpdateAll', 'toolsInstall', 'toolsRollback', 'toolsVersions', 'toolsInstallVersion', 'toolsLock', 'electronStatus', 'electronSchedule', 'electronCancel', 'appUpdateStatus', 'appInstallNow', 'appUpdateAct', 'updatesRun',
  'launch', 'createShortcut', 'wantShortcut', 'openStore', 'linkSteamApp', 'openSteamDb', 'pickExe', 'pickSteamDir', 'pickDiskFolder', 'diskSearchNow', 'csvPick', 'csvCommit',
  'openDataFolder', 'dataInfo', 'openLog', 'clearLog', 'openLink', 'log',
  'roueWrite', 'roueOpen', 'roueImage', 'roueList', 'roueRead', 'roueCards', 'roueLibrary', 'cardsView', 'boosterOpen',
  'capturesList', 'captureOpen', 'captureFolder', 'capturesPickDir', 'importHeroic', 'importGalaxy', 'exportLibrary', 'syncPickDir', 'syncStop', 'syncNow', 'addToSteam', 'detectInfo', 'detectApply', 'oldDirsInfo', 'oldDirsOpen', 'oldDirsMove', 'steamFriends', 'openOldVersions',
  'launchersList', 'launchersInstall', 'launchersPage',
  'savesStatus', 'savesDownload', 'savesScan', 'savesBackup', 'savesList', 'savesVersions', 'savesRestore', 'savesUndo', 'savesRestorePlan', 'savesRestoreAll', 'savesOpenFolder', 'savesExport', 'savesImport',
  'mediaState', 'mediaSave', 'mediaSite', 'mediaAddSite', 'mediaRemoveSite', 'mediaOpen', 'mediaTest', 'mediaClose', 'mediaKeys', 'mediaNow', 'mediaControl', 'mediaPad', 'mediaShow', 'mediaMouse', 'mediaMouseCan', 'mediaMouseAllow', 'mediaType', 'mediaTimer', 'mediaAllowPad', 'mediaInstall', 'mediaIcons', 'filesList', 'filesAdd', 'filesRemove', 'filesClean', 'filesPos', 'filesDuration',
  'phoneStart', 'phoneStop', 'phoneExport', 'phoneImport', 'phoneWifi', 'phoneWifiFix', 'phoneWifiUndo', 'phoneFirewall', 'phoneFirewallOpen', 'phoneFirewallClose', 'phoneFirewallKeep', 'phoneFirewallUnkeep',
  'lectureShow', 'lectureBounds', 'lectureHide', 'lectureCover', 'lectureLatest', 'phoneBooks', 'phoneBooksSelect', 'phoneChoice', 'phoneChoiceSet', 'lectureNotice', 'lectureOpen', 'lecturePad', 'webType',
  'pcState', 'pcDetect', 'pcInstall', 'pcStop', 'pcApply', 'pcUndo', 'pcBloatList', 'pcBloatRemove', 'pcDisks', 'pcFormat', 'pcDisk', 'pcSystemUpdate', 'pcWindowsUpdates', 'pcUpgradeAll', 'pcUpgradeList', 'pcOpen', 'pcWuOptions', 'pcWuInstall', 'pcRestart', 'pcCreateAccount', 'pcExplorer', 'pcResumeGet', 'pcResumeSave', 'pcResumeClear', 'pcChoicesKeep', 'pcChoicesStart'
];

const api = {};
for (const name of NAMES) {
  api[name] = (...args) => ipcRenderer.invoke('api:' + name, ...args);
}
// Glisser-déposer d'un fichier sur la fenêtre : Electron ne donne plus le chemin dans l'objet File, il faut le demander ici.
api.pathForFile = (file) => {
  try { return String(webUtils.getPathForFile(file) || ''); } catch (e) { return ''; }
};
api.onEnrich = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('enrich', handler);
  return () => ipcRenderer.removeListener('enrich', handler);
};

api.onLibrary = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('library', handler);
  return () => ipcRenderer.removeListener('library', handler);
};
api.onSteamDl = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('steamdl', handler);
  return () => ipcRenderer.removeListener('steamdl', handler);
};
api.onInstalls = (cb) => {   // 1.0.1 (test) : avancement des installations faites par Omni
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('installs', handler);
  return () => ipcRenderer.removeListener('installs', handler);
};
api.onProton = (cb) => {   // 1.2.2 : avancement d'un téléchargement de Proton
  const handler = (e, data) => cb(data);
  ipcRenderer.on('proton', handler);
  return () => ipcRenderer.removeListener('proton', handler);
};
api.onSteamQr = (cb) => {   // 1.0.2 (test) : QR de connexion Steam (téléchargements) donné par Aurelia
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('steamqr', handler);
  return () => ipcRenderer.removeListener('steamqr', handler);
};
api.onGame = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('game', handler);
  return () => ipcRenderer.removeListener('game', handler);
};
api.onUiMode = (cb) => {   // 0.40.3 : un redémarrage demande le mode console ou bureau alors qu'Omni est déjà ouvert
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('uimode', handler);
  return () => ipcRenderer.removeListener('uimode', handler);
};
api.onSaves = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('saves', handler);
  return () => ipcRenderer.removeListener('saves', handler);
};
api.onFocus = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('winfocus', handler);
  return () => ipcRenderer.removeListener('winfocus', handler);
};
api.onAppUpdate = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('appupdate', handler);
  return () => ipcRenderer.removeListener('appupdate', handler);
};
api.onUpdates = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('updates', handler);
  return () => ipcRenderer.removeListener('updates', handler);
};
api.onAskRestart = (cb) => {   // 1.0 : Ctrl + R (pressé dans Omni ou dans une page de boutique / de Social) : l'interface demande « Redémarrer Omni ? »
  const handler = () => cb();
  ipcRenderer.on('askRestart', handler);
  return () => ipcRenderer.removeListener('askRestart', handler);
};
api.onDisplay = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('display', handler);
  return () => ipcRenderer.removeListener('display', handler);
};
api.onScreenPick = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('screenpick', handler);
  return () => ipcRenderer.removeListener('screenpick', handler);
};
api.onShop = (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('shop', handler);
  return () => ipcRenderer.removeListener('shop', handler);
};
api.onFreeGames = (cb) => {   // 1.1.4 : nouveaux jeux offerts
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('free-games', handler);
  return () => ipcRenderer.removeListener('free-games', handler);
};
api.onWishPrices = (cb) => {   // 2.1.1 : prix de la liste de souhaits actualisés
  const handler = () => cb();
  ipcRenderer.on('wish-prices', handler);
  return () => ipcRenderer.removeListener('wish-prices', handler);
};
api.onSocialMsg = (cb) => {   // 1.1.3 : message reçu (Discord, Element, chat Steam)
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('social-msg', handler);
  return () => ipcRenderer.removeListener('social-msg', handler);
};
api.onSystemUpdate = (cb) => {   // 1.2.13 : une mise à jour du système attend (redémarrage ou installation)
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('system-update', handler);
  return () => ipcRenderer.removeListener('system-update', handler);
};
api.onNotice = (cb) => {   // 1.1.2 : petit message venu du programme (raccourci du Bureau)
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('notice', handler);
  return () => ipcRenderer.removeListener('notice', handler);
};

api.onLecture = (cb) => {   // 1.4.5 : « Lecture » (lecture ouverte ou fermée, retour à Multimédia, QR code demandé)
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('lecture', handler);
  return () => ipcRenderer.removeListener('lecture', handler);
};
api.onPcSetup = (cb) => {   // 1.4.5 : « Premier démarrage du PC » (avancement des installations et des réglages)
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('pcsetup', handler);
  return () => ipcRenderer.removeListener('pcsetup', handler);
};
api.onPhone = (cb) => {   // 1.4.1 : « Téléphone » (échange réussi, porte refermée)
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('phone', handler);
  return () => ipcRenderer.removeListener('phone', handler);
};
api.onMedia = (cb) => {   // 1.3.5 : « Multimédia » (fenêtre fermée, connexion demandée, essai manette, minuteur)
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on('media', handler);
  return () => ipcRenderer.removeListener('media', handler);
};

contextBridge.exposeInMainWorld('api', api);
