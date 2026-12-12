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

function entryText(execPath, iconPath) {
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
  return { ok: true, dir, file: path.join(dir, DESKTOP_NAME), iconFile, iconDir: path.dirname(iconFile), content: entryText(appImage, iconFile), iconSource: o.iconSource || '' };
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
  if (old !== p.content) {
    x.mkdirSync(p.dir, { recursive: true });
    x.writeFileSync(p.file, p.content, { mode: 0o644 });
    changed = true;
  }
  return { changed };
}

module.exports = { APP_ID, DESKTOP_NAME, ICON_REL, dataHome, entryText, plan, paths, apply };
