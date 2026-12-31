'use strict';
// 1.1.7 : version zip sous Windows (lancée par Demarrer.bat).
// Electron crée de lui-même un raccourci « <nom de l'application>.lnk » dans le menu Démarrer, à la première notification, avec pour
// cible electron.exe et SANS icône : Windows montrait alors le logo d'Electron dans la barre des tâches. Omni prépare ce raccourci
// à l'avance, avec son propre logo : Electron le trouve conforme (même cible, même dossier, même identifiant, même activateur) et n'y touche pas.
// Le nom et l'identifiant sont propres à la version zip, pour ne jamais écraser le raccourci de la version installée.
// Partie pure : se teste sans Electron.
const path = require('path').win32;

const INSTALLED_ID = 'fr.omnigaming.app';
const OLD_ZIP_NAME = 'Omni Gaming (zip)';   // 1.4.3 : « Omni Gaming » est devenu « Omni »
const OLD_NAME = 'Omni Gaming';
const ZIP = {
  name: 'Omni (zip)',
  appId: 'fr.omnigaming.app.zip',
  clsid: '{6C1D8E52-7A34-4B0F-9C2E-4F5A1D7B9E31}'
};

const programsDir = appData => path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');

// Les réglages du raccourci (shell.writeShortcutLink).
function options({ execPath, appPath, iconFile }) {
  return {
    target: execPath,
    cwd: path.dirname(execPath),
    args: '"' + String(appPath).replace(/"/g, '') + '"',
    description: 'Omni',
    icon: iconFile,
    iconIndex: 0,
    appUserModelId: ZIP.appId,
    toastActivatorClsid: ZIP.clsid
  };
}

// L'ancien « Omni Gaming.lnk » fabriqué par Electron pour la version zip (il visait electron.exe).
function isLeftover(link) {
  return !!link && link.appUserModelId === INSTALLED_ID && /\\node_modules\\electron\\dist\\electron\.exe$/i.test(String(link.target || ''));
}

// Où la version installée se trouve d'habitude : si elle est là, son raccourci est rétabli au lieu d'être supprimé.
// 1.4.8 : « Omni.exe » ; une installation d'avant garde « Omni Gaming.exe » jusqu'à sa mise à jour.
const installedExes = localAppData => (localAppData ? ['Omni', 'Omni Gaming', 'omni-gaming'].flatMap(d => ['Omni.exe', 'Omni Gaming.exe'].map(f => path.join(localAppData, 'Programs', d, f))) : []);

// Met le menu Démarrer en ordre. Renvoie ce qui a été fait (pour le journal). « deps » : fs, shell (d'Electron).
function prepare({ appData, localAppData, execPath, appPath, iconFile }, { fs, shell }) {
  const done = [];
  const dir = programsDir(appData);
  const mine = path.join(dir, ZIP.name + '.lnk');
  fs.mkdirSync(dir, { recursive: true });
  if (!shell.writeShortcutLink(mine, fs.existsSync(mine) ? 'replace' : 'create', options({ execPath, appPath, iconFile }))) throw new Error('raccourci refusé par Windows');
  done.push('raccourci « ' + ZIP.name + ' » prêt');
  // 1.4.3 : le raccourci de la version zip portait l'ancien nom ; il vise le même identifiant, il est retiré
  const before = path.join(dir, OLD_ZIP_NAME + '.lnk');
  if (fs.existsSync(before)) { try { fs.unlinkSync(before); done.push('raccourci « ' + OLD_ZIP_NAME + ' » retiré'); } catch (e) { /* il reste */ } }
  const old = path.join(dir, 'Omni Gaming.lnk');
  if (fs.existsSync(old)) {
    let link = null;
    try { link = shell.readShortcutLink(old); } catch (e) { /* illisible : on n'y touche pas */ }
    if (isLeftover(link)) {
      const exe = installedExes(localAppData).find(f => fs.existsSync(f));
      if (exe) {
        shell.writeShortcutLink(old, 'replace', { target: exe, cwd: path.dirname(exe), args: '', description: 'Omni', icon: exe, iconIndex: 0, appUserModelId: INSTALLED_ID });
        done.push('raccourci « Omni Gaming » rendu à la version installée');
      } else {
        fs.unlinkSync(old);
        done.push('ancien raccourci « Omni Gaming » (logo Electron) retiré');
      }
    }
  }
  return done;
}

// 1.1.8 : version installée (.exe). Ses raccourcis (menu Démarrer, bureau, épinglé à la barre) reçoivent le logo d'Omni depuis un vrai
// fichier .ico. Windows affiche dans la barre des tâches l'icône du raccourci qui porte l'identifiant de l'application : si le .exe a été
// fabriqué sans son icône, ou si un ancien raccourci de la version zip porte le même identifiant, c'est le logo d'Electron qui paraissait.
const INSTALLED = { name: 'Omni', appId: INSTALLED_ID, clsid: '{6C1D8E52-7A34-4B0F-9C2E-4F5A1D7B9E32}' };
// « Omni.exe » seul est un nom courant : il ne compte que dans le dossier où l'installateur d'Omni le pose.
const isOmniExe = t => /\\(omni gaming|omni-gaming)\.exe$|\\programs\\(omni|omni gaming|omni-gaming)\\omni\.exe$/i.test(String(t || ''));
const low = t => String(t || '').toLowerCase();

const installedShortcuts = (appData, desktop) => [
  { label: 'menu Démarrer', file: path.join(programsDir(appData), INSTALLED.name + '.lnk'), create: true },
  { label: 'bureau', file: desktop ? path.join(desktop, INSTALLED.name + '.lnk') : '' },
  { label: 'barre des tâches', file: path.join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar', INSTALLED.name + '.lnk') },
  // épinglé avant la 1.4.3 : le fichier garde l'ancien nom, son icône reste tenue à jour
  { label: 'barre des tâches, ancien nom', file: path.join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar', OLD_NAME + '.lnk') }
];

// Le raccourci tel qu'il doit être pour le programme installé.
const installedOptions = (execPath, iconFile) => ({ target: execPath, cwd: path.dirname(execPath), args: '', description: 'Omni',
  icon: iconFile || execPath, iconIndex: 0, appUserModelId: INSTALLED.appId, toastActivatorClsid: INSTALLED.clsid });

// « installed » : ce programme est la copie installée (son désinstallateur est à côté). Renvoie ce qui a été fait (pour le journal).
function prepareInstalled({ appData, desktop, execPath, iconFile, installed }, { fs, shell }) {
  const done = [];
  const want = installedOptions(execPath, iconFile);
  for (const s of installedShortcuts(appData, desktop)) {
    if (!s.file) continue;
    const exists = fs.existsSync(s.file);
    if (!exists && !s.create) continue;           // aucun raccourci n'est ajouté au bureau ni à la barre
    let link = null;
    if (exists) {
      try { link = shell.readShortcutLink(s.file); } catch (e) { continue; }   // illisible : on n'y touche pas
      const mine = low(link.target) === low(execPath);
      if (!mine && !isLeftover(link) && !isOmniExe(link.target)) continue;     // ce n'est pas un raccourci d'Omni
      if (!mine && isOmniExe(link.target) && !installed && fs.existsSync(link.target)) continue;   // une autre copie est installée
      if (mine && low(link.icon) === low(iconFile) && link.appUserModelId === want.appUserModelId && low(link.toastActivatorClsid) === low(want.toastActivatorClsid)) continue;
    }
    if (!exists) fs.mkdirSync(path.dirname(s.file), { recursive: true });
    if (shell.writeShortcutLink(s.file, exists ? 'replace' : 'create', want)) done.push('raccourci (' + s.label + ') avec le logo d\'Omni');
    else done.push('raccourci (' + s.label + ') refusé par Windows');
  }
  return done;
}

// 1.1.9 : les anciennes versions zip (avant la 1.1.7) laissaient un raccourci, souvent nommé « Electron », qui porte l'identifiant d'Omni et vise
// l'electron.exe de leur dossier. Tant qu'il existe, Windows peut y prendre l'icône de la barre des tâches (page blanche quand le dossier a
// disparu). Retiré du menu Démarrer et du bureau ; épinglé à la barre, il est réécrit pour ouvrir le programme installé (« replacement »).
// Un raccourci de la version zip actuelle n'est retiré que s'il est cassé (son electron.exe n'existe plus).
const pinnedDir = appData => path.join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
const isBrokenZip = (link, fs) => !!link && link.appUserModelId === ZIP.appId
  && /\\node_modules\\electron\\dist\\electron\.exe$/i.test(String(link.target || '')) && !fs.existsSync(link.target);

function sweep({ appData, desktop, replacement }, { fs, shell }) {
  const done = [];
  const places = [[programsDir(appData), 'menu Démarrer', false], [desktop, 'bureau', false], [pinnedDir(appData), 'barre des tâches', true]];
  for (const [dir, label, pinned] of places) {
    if (!dir) continue;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { continue; }   // dossier absent : rien à ranger
    for (const name of names) {
      if (!/\.lnk$/i.test(name)) continue;
      const file = path.join(dir, name);
      let link = null;
      try { link = shell.readShortcutLink(file); } catch (e) { continue; }   // illisible : on n'y touche pas
      if (!isLeftover(link) && !isBrokenZip(link, fs)) continue;
      const what = 'ancien raccourci « ' + name.replace(/\.lnk$/i, '') + ' » (' + label + ')';
      try {
        if (!pinned) { fs.unlinkSync(file); done.push(what + ' retiré'); }
        else if (replacement && shell.writeShortcutLink(file, 'replace', replacement)) done.push(what + ' réparé');
      } catch (e) { done.push(what + ' laissé en place (refusé par Windows)'); }
    }
  }
  return done;
}

module.exports = { ZIP, INSTALLED, INSTALLED_ID, programsDir, options, isLeftover, installedExes, prepare, installedShortcuts, installedOptions,
  prepareInstalled, sweep };
