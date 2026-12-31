'use strict';
// 1.1.3 (demandé) : remettre Omni à zéro, le désinstaller (en gardant ou en supprimant ses données) et le réinstaller.
// Règle : on ne supprime QUE ce qu'Omni a créé pour lui. Les jeux installés ne sont jamais touchés, ni les autres dossiers de la personne.
// La remise à zéro garde les sauvegardes et les roues. 1.1.4 : « tout supprimer » demande quoi garder ; ce qui est coché est d'abord copié
// (et vérifié) dans « Omni données » sur le Bureau, sinon dans Documents ; sans copie réussie, rien n'est supprimé.
const nodefs = require('fs');
const path = require('path');
const datamove = require('./datamove');
const datadir = require('./datadir');
const media = require('./media');
const desktopentry = require('./desktopentry');
const autostart = require('./autostart');
const stablelink = require('./stablelink');

const FLAG = 'remise-a-zero.json';
const COPY_DIR = 'Avant remise à zéro';
const KEEP_DIR = 'Omni données';
const KEEP = ['library', 'saves', 'wheels'];
const LIBRARY_FILES = ['bibliotheque.json', 'reglages.json', 'complements.json'];
const ROUE_DIR = 'Roue Des choix';
const CLOUD_DIR = require('./cloudsaves').BACKUP_DIR;   // 2.1.5 : copies faites avant un envoi ou une récupération en ligne

// Dans le dossier de l'application : connexions, sessions des pages et outils d'Omni. On ne supprime pas ce dossier en entier à la remise à zéro,
// car le verrou « une seule fenêtre » s'y trouve.
const APP_ITEMS = ['donnees', 'prive', 'telechargements.json', 'telechargements.json.bak', 'icones', 'legendary', 'gog', 'nile', 'aurelia', 'xbox', 'Partitions', 'Local Storage', 'Session Storage', 'IndexedDB',
  'WebStorage', 'Service Worker', 'Network', 'Cookies', 'Cookies-journal', 'Cache', 'Code Cache', 'blob_storage', 'databases', 'shared_proto_db', 'Preferences',
  'kwin-devant.js', 'kwin-ecran.js', 'omni-devant.ps1', 'omni-souris.ps1',
  'certificats.pem', 'multimedia', 'multimedia.json'];   // 1.3.5 : profils de navigateur (connexions Netflix, Spotify…) et réglages de « Multimédia »

const rm = (x, p, errors) => { try { x.rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (e) { errors.push(path.basename(p)); } };
const two = n => String(n).padStart(2, '0');
const stamp = d => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + 'h' + two(d.getMinutes()) + 'm' + two(d.getSeconds());

// « ifChanged » : repère de l'installation en cours (voir installMark). La remise à zéro n'a alors lieu que si Omni a bien été réinstallé entre-temps :
// annuler l'installateur ne doit rien effacer.
function requestReset(userData, fsx, ifChanged) {
  const x = fsx || nodefs;
  x.writeFileSync(path.join(userData, FLAG), JSON.stringify(ifChanged ? { reset: true, ifChanged } : { reset: true }), 'utf8');
}

// Le désinstalleur est réécrit à chaque installation : sa date change donc quand Omni est réinstallé.
function installMark(uninstaller, fsx) {
  const x = fsx || nodefs;
  try { return uninstaller ? String(x.statSync(uninstaller).mtimeMs) : ''; } catch (e) { return ''; }
}

// La demande est retirée AVANT d'agir : un arrêt au milieu ne la relance pas à chaque démarrage.
function takeReset(userData, fsx, mark) {
  const x = fsx || nodefs;
  const file = path.join(userData, FLAG);
  try {
    if (!x.existsSync(file)) return false;
    const wanted = JSON.parse(x.readFileSync(file, 'utf8'));
    x.unlinkSync(file);
    if (wanted && wanted.ifChanged && wanted.ifChanged === mark) return false;   // pas réinstallé : on n'efface rien
    return !!(wanted && wanted.reset === true);
  } catch (e) {
    try { x.unlinkSync(file); } catch (err) { /* rien */ }
    return false;
  }
}

// Petite copie de la bibliothèque et des réglages avant la remise à zéro. Renvoie le dossier ('' s'il n'y avait rien à copier).
function copyLibrary({ documentsDir, userData, now, fsx }) {
  const x = fsx || nodefs;
  const oldDir = path.join(userData, 'donnees');
  const from = datamove.peekDataDir({ documentsDir, oldDir, fsx: x });
  const files = LIBRARY_FILES.filter(f => x.existsSync(path.join(from, f)));
  if (!files.length) return '';
  const base = documentsDir ? datamove.omniRoot(documentsDir) : userData;
  const dest = path.join(base, COPY_DIR, stamp((now || (() => new Date()))()));
  x.mkdirSync(dest, { recursive: true });
  for (const f of files) x.copyFileSync(path.join(from, f), path.join(dest, f));
  return dest;
}

// Remise à zéro (au démarrage, avant que quoi que ce soit ne soit ouvert). Sans copie réussie, rien n'est supprimé.
function applyReset({ userData, appData, documentsDir, now, fsx, home }) {
  const x = fsx || nodefs;
  let copy = '';
  try { copy = copyLibrary({ documentsDir, userData, now, fsx: x }); }
  catch (e) { return { done: false, copy: '', errors: ['copie impossible : ' + (e && e.message ? e.message : e)] }; }
  const errors = [];
  if (documentsDir) rm(x, datamove.newDataDir(documentsDir), errors);
  for (const item of APP_ITEMS) rm(x, path.join(userData, item), errors);
  for (const dir of media.flatpakProfiles(home)) rm(x, dir, errors);   // 1.3.5
  // Les anciens noms du dossier gardent peut-être une ancienne bibliothèque : sans cela, elle reviendrait.
  if (appData) for (const n of [datadir.NEW_NAME].concat(datadir.OLD_NAMES)) rm(x, path.join(appData, n, 'donnees'), errors);
  // Un dossier « donnees » vide : Omni garde ainsi le même dossier d'application aux démarrages suivants (voir core/datadir.js), sinon les
  // connexions refaites après la remise à zéro seraient perdues pour un ancien nom de dossier.
  try { x.mkdirSync(path.join(userData, 'donnees'), { recursive: true }); } catch (e) { errors.push('donnees'); }
  return { done: true, copy, errors };
}

// Ce qui peut être gardé avant « tout supprimer » : seulement ce qui existe vraiment.
function keepSources({ documentsDir, userData, fsx }) {
  const x = fsx || nodefs;
  const out = {};
  const dir = datamove.peekDataDir({ documentsDir, oldDir: path.join(userData, 'donnees'), fsx: x });
  const files = LIBRARY_FILES.filter(f => x.existsSync(path.join(dir, f)));
  if (files.length) out.library = files.map(f => ({ from: path.join(dir, f), to: path.join('Bibliothèque et réglages', f) }));
  if (documentsDir) {
    const saves = datamove.savesDir(documentsDir);
    if (hasFiles(x, saves)) out.saves = [{ from: saves, to: path.basename(saves) }];
    const cloud = path.join(datamove.omniRoot(documentsDir), CLOUD_DIR);
    if (hasFiles(x, cloud)) out.saves = (out.saves || []).concat({ from: cloud, to: CLOUD_DIR });
    const wheels = path.join(datamove.omniRoot(documentsDir), ROUE_DIR);
    if (hasFiles(x, wheels)) out.wheels = [{ from: wheels, to: ROUE_DIR }];
  }
  return out;
}

function hasFiles(x, dir) {
  try {
    return x.readdirSync(dir, { withFileTypes: true }).some(e => !e.isDirectory() || hasFiles(x, path.join(dir, e.name)));
  } catch (e) { return false; }
}

// Copie vérifiée : chaque fichier copié doit avoir la même taille que l'original.
function copyChecked(x, from, to) {
  const st = x.lstatSync(from);
  if (st.isSymbolicLink()) return;   // un raccourci interne n'est pas suivi
  if (st.isDirectory()) {
    x.mkdirSync(to, { recursive: true });
    for (const name of x.readdirSync(from)) copyChecked(x, path.join(from, name), path.join(to, name));
    return;
  }
  x.mkdirSync(path.dirname(to), { recursive: true });
  x.copyFileSync(from, to);
  if (x.statSync(to).size !== st.size) throw new Error('copie incomplète : ' + path.basename(from));
}

// Crée « Omni données » (ou « … (2) » s'il existe déjà : rien n'est jamais écrasé).
function newKeepFolder(x, base) {
  x.statSync(base);   // le Bureau ou Documents doit exister
  for (let n = 1; n < 100; n++) {
    const dir = path.join(base, n === 1 ? KEEP_DIR : KEEP_DIR + ' (' + n + ')');
    if (x.existsSync(dir)) continue;
    x.mkdirSync(dir);
    return dir;
  }
  throw new Error('trop de dossiers « ' + KEEP_DIR + ' »');
}

// Copie ce qui est coché. « ok » faux : rien ne doit être supprimé ensuite.
function keepData({ keep, documentsDir, desktopDir, userData, fsx }) {
  const x = fsx || nodefs;
  const sources = keepSources({ documentsDir, userData, fsx: x });
  const jobs = [];
  for (const k of KEEP) if ((keep || []).includes(k) && sources[k]) jobs.push(...sources[k]);
  if (!jobs.length) return { ok: true, folder: '', where: '' };
  let error = '';
  for (const [where, base] of [['desktop', desktopDir], ['documents', documentsDir]]) {
    if (!base) continue;
    let folder = '';
    try {
      folder = newKeepFolder(x, base);
      for (const j of jobs) copyChecked(x, j.from, path.join(folder, j.to));
      return { ok: true, folder, where };
    } catch (e) {
      error = e && e.message ? e.message : String(e);
      if (folder) try { x.rmSync(folder, { recursive: true, force: true }); } catch (err) { /* la copie commencée reste */ }   // seulement le dossier créé à l'instant
    }
  }
  return { ok: false, folder: '', where: '', error: error || 'ni Bureau ni Documents' };
}

// Tout ce qu'Omni a créé, pour « désinstaller en supprimant tout » (après keepData).
function fullRemovalPaths({ userData, appData, documentsDir, localAppData, platform, env, home }) {
  const out = [userData];
  if (appData) {
    for (const n of [datadir.NEW_NAME].concat(datadir.OLD_NAMES)) out.push(path.join(appData, n));
  }
  if (documentsDir) {
    const omni = datamove.omniRoot(documentsDir);
    out.push(datamove.newDataDir(documentsDir), path.join(omni, COPY_DIR), datamove.savesDir(documentsDir), path.join(omni, ROUE_DIR), path.join(omni, CLOUD_DIR));
  }
  if (platform === 'win32' && localAppData) out.push(path.join(localAppData, 'omni-gaming-updater'));
  if (platform === 'linux') {
    const cache = (env && env.XDG_CACHE_HOME) || (home ? path.join(home, '.cache') : '');
    if (cache) out.push(path.join(cache, 'omni-gaming-updater'));
    const o = { env: env || {}, home };
    const d = desktopentry.paths(o);
    if (d) out.push(d.file, d.iconFile, path.join(path.dirname(d.file), 'omni-gaming-liens.desktop'));
    const a = autostart.fileOnly(o);
    if (a) out.push(a.file);
    const link = stablelink.linkPath(o);
    if (link) out.push(path.dirname(link));
    out.push(...media.flatpakProfiles(home));   // 1.3.5 : profils créés chez des navigateurs Flatpak
  }
  return Array.from(new Set(out.filter(p => p && path.isAbsolute(p) && p.split(path.sep).filter(Boolean).length >= 2)));
}

// Dossiers retirés seulement s'ils sont vides (ce que tu y aurais mis toi-même reste).
const emptyAfter = documentsDir => (documentsDir ? [datamove.omniRoot(documentsDir)] : []);

// Les raccourcis de jeux qu'Omni a créés (Bureau, menu Démarrer, menu des applications) : on ne garde que ceux qui lancent VRAIMENT Omni avec un jeu.
function isOwnShortcut(link, execPath) {
  const same = (a, b) => path.win32.normalize(String(a || '')).toLowerCase() === path.win32.normalize(String(b || '')).toLowerCase();
  return !!link && same(link.target, execPath) && /--omni-(jeu|boutique)=/.test(String(link.args || ''));
}
const isOwnDesktopEntry = text => /^Comment=Omni( Gaming)?$/m.test(String(text)) && /^Exec=.*--omni-(jeu|boutique)=/m.test(String(text));

const psText = s => "'" + String(s).replace(/['‘’‚‛]/g, '$&$&') + "'";
const encoded = lines => Buffer.from(lines.join('\n'), 'utf16le').toString('base64');
// Restes du registre Windows propres à Omni (réglage des notifications).
const WIN_KEYS = ['fr.omnigaming.app', 'fr.omnigaming.app.zip'].map(id => 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\' + id);

// Commande lancée juste avant de quitter : elle attend la fermeture d'Omni, supprime les chemins donnés, puis lance le désinstalleur (Windows).
// Les chemins sont passés comme de simples textes (PowerShell) ou comme arguments (sh) : ils ne sont jamais interprétés comme des commandes.
// 1.1.4 : sous Windows, un premier PowerShell lance le second avec Start-Process puis se ferme : lancé « détaché » depuis Omni, PowerShell
// pouvait ne jamais s'exécuter (problème connu de Node.js), et le nettoyage n'avait alors pas lieu.
function cleanupCommand({ platform, pid, paths, uninstaller, silent, emptyDirs }) {
  const id = Math.floor(Number(pid)) || 0;
  if (platform === 'win32') {
    const lines = ["$ErrorActionPreference = 'SilentlyContinue'", 'Wait-Process -Id ' + id + ' -Timeout 60', 'Start-Sleep -Seconds 2'];
    for (const p of paths || []) lines.push('Remove-Item -LiteralPath ' + psText(p) + ' -Recurse -Force');
    if ((paths || []).length) {   // un fichier encore ouvert au premier passage
      lines.push('Start-Sleep -Seconds 3');
      for (const p of paths) lines.push('if (Test-Path -LiteralPath ' + psText(p) + ') { Remove-Item -LiteralPath ' + psText(p) + ' -Recurse -Force }');
      if (silent) for (const k of WIN_KEYS) lines.push('Remove-Item -LiteralPath ' + psText(k) + ' -Recurse -Force');
    }
    for (const d of emptyDirs || []) lines.push('if ((Test-Path -LiteralPath ' + psText(d) + ') -and -not (Get-ChildItem -LiteralPath ' + psText(d) + ' -Force)) { Remove-Item -LiteralPath ' + psText(d) + ' -Force }');
    if (uninstaller) lines.push('Start-Process -FilePath ' + psText(uninstaller) + (silent ? " -ArgumentList '/S'" : ''));
    const starter = "Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand','" + encoded(lines) + "'";
    return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', starter], wait: true };
  }
  const dirs = (emptyDirs || []).length;
  const script = 'pid="$1"; dirs="$2"; shift 2; n=0; while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 120 ]; do sleep 0.5; n=$((n+1)); done; '
    + 'i=0; for p in "$@"; do i=$((i+1)); if [ "$i" -le "$dirs" ]; then continue; fi; rm -rf -- "$p"; done; '
    + 'i=0; for p in "$@"; do i=$((i+1)); if [ "$i" -le "$dirs" ]; then rmdir -- "$p" 2>/dev/null; fi; done; exit 0';
  return { file: '/bin/sh', args: ['-c', script, 'omni-clean', String(id), String(dirs)].concat(emptyDirs || [], paths || []), wait: false };
}

// 1.2.10, Flatpak : c'est l'ordinateur qui attend la fermeture d'Omni, retire le Flatpak, puis efface les chemins donnés (arguments, jamais interprétés).
// 1.2.17 : Omni est fermé au bout de 10 secondes au plus ; si son bac à sable traîne encore après « patience » demi-secondes, il est arrêté.
function flatpakCleanup({ appId, paths, emptyDirs, patience }) {
  const dirs = (emptyDirs || []).length;
  const wait = Math.floor(Number(patience)) > 0 ? Math.floor(Number(patience)) : 30;
  const script = 'id="$1"; dirs="$2"; shift 2; n=0; while flatpak ps --columns=application 2>/dev/null | grep -qxF "$id" && [ "$n" -lt ' + (wait + 10) + ' ]; do sleep 0.5; n=$((n+1)); [ "$n" -eq ' + wait + ' ] && flatpak kill "$id" >/dev/null 2>&1; done; '
    + 'flatpak uninstall -y --noninteractive "$id" >/dev/null 2>&1; '
    + 'i=0; for p in "$@"; do i=$((i+1)); if [ "$i" -le "$dirs" ]; then continue; fi; rm -rf -- "$p"; done; '
    + 'i=0; for p in "$@"; do i=$((i+1)); if [ "$i" -le "$dirs" ]; then rmdir -- "$p" 2>/dev/null; fi; done; exit 0';
  return { file: 'flatpak-spawn', args: ['--host', '--directory=/', 'setsid', '-f', 'sh', '-c', script, 'omni-clean', String(appId), String(dirs)].concat(emptyDirs || [], paths || []), wait: false };
}

// Le désinstalleur que l'installateur .exe a posé à côté du programme.
function findUninstaller(execPath, fsx) {
  const x = fsx || nodefs;
  if (!execPath) return '';
  const P = path.win32;
  // 1.4.8 : le programme s'appelle « Omni.exe ». Une installation plus ancienne peut encore avoir l'ancien désinstallateur.
  for (const name of ['Uninstall Omni.exe', 'Uninstall Omni Gaming.exe']) {
    const file = P.join(P.dirname(execPath), name);
    try { if (x.existsSync(file)) return file; } catch (e) { /* illisible : on essaie le suivant */ }
  }
  return '';
}

// Fichier proposé pour réinstaller : seulement un installateur d'Omni.
const isOmniInstaller = file => /^Omni(?:Gaming)?-\d{1,3}\.\d{1,3}\.\d{1,4}-installateur( \(\d+\))?\.exe$/i.test(path.win32.basename(String(file || '')));

module.exports = { FLAG, COPY_DIR, KEEP_DIR, KEEP, APP_ITEMS, installMark, requestReset, takeReset, copyLibrary, applyReset, keepSources, keepData, fullRemovalPaths, emptyAfter,
  isOwnShortcut, isOwnDesktopEntry, cleanupCommand, flatpakCleanup, findUninstaller, isOmniInstaller };
