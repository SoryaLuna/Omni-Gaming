'use strict';
// Entrée de menu « Omni Gaming » pour l'AppImage (0.38) : c'est elle qui permet d'ÉPINGLER Omni Gaming à la barre des tâches de KDE Plasma, GNOME,
// Xfce, Cinnamon, COSMIC… avec le logo d'Omni Gaming. Ces bureaux relient la fenêtre ouverte à un fichier « .desktop » (nom, icône, programme à lancer) :
// une AppImage n'en a pas tant qu'on n'en écrit pas un. On range donc, dans le dossier personnel de l'utilisateur (aucun droit administrateur) :
//   ~/.local/share/applications/omni-gaming.desktop            le raccourci (menu des applications + épinglage)
//   ~/.local/share/icons/hicolor/512x512/apps/omni-gaming.png  le logo
// Le fichier vise le .AppImage lui-même ; il est remis à jour à chaque démarrage (si tu déplaces ou renommes l'AppImage, le raccourci suit au lancement suivant).
// Tout est injecté (système de fichiers, variables d'environnement) : le calcul se teste sans Linux.
const path = require('path');
const { quoteArg } = require('./autostart');

const APP_ID = 'omni-gaming';              // identifiant de fenêtre (WM_CLASS sous X11, app_id sous Wayland) : doit être celui du fichier .desktop
const DESKTOP_NAME = APP_ID + '.desktop';
const ICON_REL = path.join('icons', 'hicolor', '512x512', 'apps', APP_ID + '.png');

function dataHome(o) {
  const env = o.env || {};
  const home = o.home || env.HOME || '';
  if (env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME)) return env.XDG_DATA_HOME;
  return home ? path.join(home, '.local', 'share') : '';
}

// 0.39 : anciens emplacements de l'AppImage (la mise à jour la renomme : OmniGaming-0.38.2-… → OmniGaming-0.39.0-…). On les garde en commentaire dans le raccourci,
// pour que n'importe quel raccourci ou épingle qui visait un ancien nom retrouve Omni Gaming (lien vers le fichier actuel).
const HISTORY_KEY = '# OmniAnciensChemins=';
const MAX_HISTORY = 6;

// Chemin du programme (ligne « Exec= ») d'un raccourci déjà écrit ; vide s'il est illisible.
function execPathOf(content) {
  const m = /^Exec=(.*)$/m.exec(String(content || ''));
  if (!m) return '';
  const v = m[1].trim();
  if (v.charAt(0) === '"') {
    let out = '';
    for (let i = 1; i < v.length; i++) {
      const c = v.charAt(i);
      if (c === '\\' && v.charAt(i + 1) === '\\' && i + 2 < v.length) { out += v.charAt(i + 2); i += 2; continue; }   // « \\" » : barre doublée par l'écriture du fichier, puis caractère protégé
      if (c === '"') break;
      out += c;
    }
    return out.replace(/%%/g, '%');
  }
  return v.split(/\s+/)[0] || '';
}

function historyOf(content) {
  const line = String(content || '').split('\n').find(l => l.indexOf(HISTORY_KEY) === 0);
  if (!line) return [];
  try {
    const a = JSON.parse(line.slice(HISTORY_KEY.length));
    return Array.isArray(a) ? a.filter(x => typeof x === 'string') : [];
  } catch (e) { return []; }
}

// Un chemin ne devient « ancien emplacement » que s'il est absolu, qu'il finit par « .AppImage » et qu'il n'est pas le fichier actuel.
function cleanHistory(list, current, also) {
  const out = [];
  for (const p of list) {
    if (typeof p !== 'string' || !path.isAbsolute(p) || /[\r\n\0]/.test(p) || !/\.appimage$/i.test(p) || p === current || (also && p === also) || out.includes(p)) continue;
    out.push(p);
  }
  return out.slice(-MAX_HISTORY);
}

function entryText(execPath, iconPath, history) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=Omni Gaming',
    'GenericName=Bibliothèque de jeux',
    'Comment=Tous mes jeux de tous mes launchers au même endroit',
    'Exec=' + quoteArg(execPath),
    'Icon=' + iconPath,
    'Terminal=false',
    'Categories=Game;',
    'Keywords=jeux;games;steam;epic;gog;launcher;',
    'StartupWMClass=' + APP_ID,
    'StartupNotify=true',
    ...(history && history.length ? [HISTORY_KEY + JSON.stringify(history)] : []),
    ''
  ].join('\n');
}

// o : { env, home, appImage, iconSource }  →  { ok, dir, file, iconFile, iconDir, content, iconSource }
function plan(o) {
  const base = dataHome(o);
  if (!base) return { ok: false, message: 'Dossier personnel introuvable.' };
  const appImage = String(o.appImage || '');
  if (!appImage || !path.isAbsolute(appImage)) return { ok: false, message: 'Pas lancé depuis un fichier AppImage : rien à ajouter au menu.' };
  const dir = path.join(base, 'applications');
  const iconFile = path.join(base, ICON_REL);
  // 0.40.3 : « execPath » = adresse stable (lien ~/.local/share/omni-gaming/OmniGaming.AppImage) que le raccourci doit viser ; sinon le vrai fichier.
  const exec = o.execPath && path.isAbsolute(String(o.execPath)) ? String(o.execPath) : appImage;
  return { ok: true, dir, file: path.join(dir, DESKTOP_NAME), iconFile, iconDir: path.dirname(iconFile), appImage, exec, content: entryText(exec, iconFile), iconSource: o.iconSource || '' };
}

// Chemins seuls (pour retirer l'entrée, même quand on n'est pas lancé depuis une AppImage).
function paths(o) {
  const base = dataHome(o);
  if (!base) return null;
  return { file: path.join(base, 'applications', DESKTOP_NAME), iconFile: path.join(base, ICON_REL) };
}

// want = true : écrit le raccourci et le logo (seulement ce qui a changé). want = false : retire NOS deux fichiers.
function apply(p, want, fsx) {
  const x = fsx || require('fs');
  if (!want) {
    let changed = false;
    for (const f of [p && p.file, p && p.iconFile]) {
      if (f && x.existsSync(f)) { x.unlinkSync(f); changed = true; }
    }
    return { changed };
  }
  if (!p || !p.ok) throw new Error((p && p.message) || 'entrée de menu impossible');
  let changed = false;
  let old = null;
  try { old = x.readFileSync(p.file, 'utf8'); } catch (e) { /* pas encore de fichier */ }
  if (p.iconSource) {
    let icon = null;
    try { icon = x.readFileSync(p.iconSource); } catch (e) { /* logo introuvable : on garde le raccourci sans */ }
    if (icon) {
      let have = null;
      try { have = x.readFileSync(p.iconFile); } catch (e) { /* pas encore */ }
      if (!have || !Buffer.from(have).equals(Buffer.from(icon))) {
        x.mkdirSync(p.iconDir, { recursive: true });
        x.writeFileSync(p.iconFile, icon, { mode: 0o644 });
        changed = true;
      }
    }
  }
  // Anciens emplacements : ceux déjà notés + celui que visait l'ancien raccourci (s'il a changé).
  // 0.40.3 : un raccourci écrit par un outil d'AppImage (AppImageLauncher, appimaged : lignes « X-AppImage-… ») n'est jamais réécrit.
  if (old && /^X-AppImage-/m.test(old)) return { changed, linked: [], skipped: 'géré par un outil AppImage' };
  const exec = p.exec || p.appImage;
  const history = p.appImage ? cleanHistory(historyOf(old).concat(execPathOf(old)), p.appImage, exec) : [];
  const content = p.appImage ? entryText(exec, p.iconFile, history) : p.content;
  if (old !== content) {
    x.mkdirSync(p.dir, { recursive: true });
    writeAtomic(x, p.file, content);
    changed = true;
  }
  const linked = p.appImage ? linkOldPaths(history, p.appImage, x) : [];
  return { changed, linked };
}

// 0.40.3 : écriture sous un nom provisoire puis renommage : un arrêt du PC en pleine écriture ne laisse jamais un raccourci à moitié écrit.
function writeAtomic(x, file, data) {
  if (typeof x.renameSync !== 'function') { x.writeFileSync(file, data, { mode: 0o644 }); return; }
  const tmp = file + '.tmp-' + process.pid;
  try {
    x.writeFileSync(tmp, data, { mode: 0o644 });
    x.renameSync(tmp, file);
  } catch (e) {
    try { x.unlinkSync(tmp); } catch (e2) { /* déjà parti */ }
    x.writeFileSync(file, data, { mode: 0o644 });   // dernier recours : écriture directe
  }
}

// Pour chaque ancien emplacement qui n'existe plus : un lien vers l'AppImage actuelle (un raccourci épinglé sur l'ancien nom continue de marcher).
// On ne touche jamais à un vrai fichier ; un lien cassé ou qui vise ailleurs est refait ; aucune erreur ne sort d'ici (un raccourci en moins ne gêne pas le démarrage).
function linkOldPaths(history, appImage, x) {
  const done = [];
  if (typeof x.lstatSync !== 'function' || typeof x.symlinkSync !== 'function' || !x.existsSync(appImage)) return done;
  for (const old of history) {
    try {
      let st = null;
      try { st = x.lstatSync(old); } catch (e) { st = null; }
      if (st) {
        if (!st.isSymbolicLink()) continue;
        let target = '';
        try { target = x.readlinkSync(old); } catch (e) { target = ''; }
        if (target === appImage) continue;
        x.unlinkSync(old);
      } else if (!x.existsSync(path.dirname(old))) continue;
      x.symlinkSync(appImage, old);
      done.push(old);
    } catch (e) { /* dossier en lecture seule, etc. : tant pis */ }
  }
  return done;
}

module.exports = { writeAtomic, APP_ID, DESKTOP_NAME, ICON_REL, HISTORY_KEY, dataHome, entryText, execPathOf, historyOf, cleanHistory, linkOldPaths, plan, paths, apply };
