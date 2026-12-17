'use strict';
// Seul pont entre l'interface et le reste du programme : une liste fermée de fonctions.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const NAMES = [
  'getState', 'saveSettings', 'languageChanged', 'restartOmni', 'hasBattery', 'syncAll', 'steamStatus', 'steamLogin', 'steamLogout',
  'ensureStoreImages', 'installSize', 'epicStatus', 'epicLogin', 'epicLogout', 'itchStatus', 'itchLogin', 'itchLogout', 'gogStatus', 'gogLogin', 'gogLoginManual', 'gogLogout', 'amazonStatus', 'amazonLogin', 'amazonLoginManual', 'amazonLogout', 'systemInfo', 'listScreens', 'moveToScreen', 'detectionTest', 'copyDiagnostic', 'copyText', 'consoleMode', 'quitApp', 'forgetRunning', 'forceCloseGame', 'socialApp', 'screenPick', 'focusMain', 'powerAction', 'openDiscord', 'backupInfo', 'backupPickFolder', 'backupExport', 'backupShowFile', 'backupPickFile', 'backupApply', 'loadAchievements', 'achievementsDiagnose', 'whatsNew', 'whatsNewSeen', 'webStatus', 'webLogin', 'webLogout', 'shopShow', 'shopBounds', 'shopHide', 'shopNav', 'adblockStats', 'discordSet', 'storageOverview', 'requiredSpace', 'uninstall', 'enrichSteam', 'repairMetadata', 'cancelEnrich',
  'addManual', 'updateGame', 'updateSource', 'removeGame', 'removeSource', 'resetLibrary',
  'toolsStatus', 'toolsInstall', 'toolsRollback', 'electronStatus', 'electronSchedule', 'electronCancel', 'appUpdateStatus', 'appInstallNow', 'appUpdateAct', 'updatesRun',
  'launch', 'openStore', 'linkSteamApp', 'openSteamDb', 'pickExe', 'pickSteamDir', 'pickDiskFolder', 'diskSearchNow', 'csvPick', 'csvCommit',
  'openDataFolder', 'dataInfo', 'openLog', 'openLink', 'log',
  'savesStatus', 'savesDownload', 'savesScan', 'savesBackup', 'savesList', 'savesVersions', 'savesRestore', 'savesUndo', 'savesRestorePlan', 'savesRestoreAll', 'savesOpenFolder', 'savesExport', 'savesImport'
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

contextBridge.exposeInMainWorld('api', api);
