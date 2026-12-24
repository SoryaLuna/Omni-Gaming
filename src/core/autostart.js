'use strict';
// « Démarrer Omni Gaming au démarrage du PC » sous Linux (0.38) : un petit fichier « omni-gaming.desktop » dans ~/.config/autostart,
// le dossier que lisent GNOME, KDE Plasma, Xfce, Cinnamon, COSMIC… (norme « XDG Autostart »). Rien n'est installé ailleurs, aucun droit administrateur.
// Sous Windows, c'est Electron qui s'en charge (voir applyAutostart dans main.js).
//
// Tout est injecté (système de fichiers, variables d'environnement) : le calcul se teste sans Linux.
const path = require('path');

const FILE_NAME = 'omni-gaming.desktop';

// Un argument de la ligne « Exec= » : entre guillemets, avec les caractères spéciaux protégés (norme Desktop Entry) ; « % » est doublé.
function quoteArg(a) {
  const s = String(a == null ? '' : a);
  if (/[\r\n\0]/.test(s)) throw new Error('Chemin invalide pour le démarrage automatique.');
  const quoted = s.replace(/(["`$\\])/g, '\\$1');   // protection de la ligne de commande
  return '"' + quoted.replace(/\\/g, '\\\\').replace(/%/g, '%%') + '"';   // puis protection de la valeur du fichier (la barre oblique inverse est doublée)
}

function execLine(parts) { return parts.map(quoteArg).join(' '); }

function entryText(parts) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=Omni Gaming',
    'Comment=Tous mes jeux de tous mes launchers au même endroit',
    'Exec=' + execLine(parts),
    'Icon=omni-gaming',
    'Terminal=false',
    'Categories=Game;',
    'StartupNotify=false',
    'X-GNOME-Autostart-enabled=true',
    'X-GNOME-Autostart-Delay=5',
    ''
  ].join('\n');
}

// Où écrire, et quoi : { ok, dir, file, content } ; { ok:false, message } si on ne sait pas quoi lancer.
// appImage : chemin du fichier .AppImage (variable APPIMAGE) — le programme « dans » l'AppImage change d'adresse à chaque ouverture, on vise donc le fichier lui-même.
function plan(o) {
  const env = o.env || {};
  const home = o.home || env.HOME || '';
  const xdg = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : (home ? path.join(home, '.config') : '');
  if (!xdg) return { ok: false, message: 'Dossier personnel introuvable.' };
  let parts;
  if (o.command) return { ok: true, dir: path.join(xdg, 'autostart'), file: path.join(xdg, 'autostart', FILE_NAME), content: entryText(o.command), exec: execLine(o.command) };   // Flatpak : « flatpak run <identifiant> »
  if (o.appImage) parts = [o.appImage];
  else if (o.isPackaged && o.execPath) parts = [o.execPath];
  else if (o.execPath && o.appPath) parts = [o.execPath, o.appPath];
  else return { ok: false, message: 'Programme à lancer introuvable.' };
  if (!parts.every(p => path.isAbsolute(String(p)))) return { ok: false, message: 'Chemin du programme invalide (il doit être complet).' };
  const dir = path.join(xdg, 'autostart');
  return { ok: true, dir, file: path.join(dir, FILE_NAME), content: entryText(parts), exec: execLine(parts) };
}

// Écrit (want = true) ou retire (want = false) le fichier. Renvoie { changed, file }. Une erreur est renvoyée à l'appelant (qui la journalise).
function apply(p, want, fsx) {
  const x = fsx || require('fs');
  if (!want) {
    // On retire seulement NOTRE fichier ; pas besoin de plan valide pour cela.
    const file = p && p.file ? p.file : null;
    if (!file) return { changed: false, file: null };
    if (x.existsSync(file)) { x.unlinkSync(file); return { changed: true, file }; }
    return { changed: false, file };
  }
  if (!p || !p.ok) throw new Error((p && p.message) || 'démarrage automatique impossible');
  let old = null;
  try { old = x.readFileSync(p.file, 'utf8'); } catch (e) { /* pas encore de fichier */ }
  if (old === p.content) return { changed: false, file: p.file };
  x.mkdirSync(p.dir, { recursive: true });
  // 0.40.3 : écriture sous un nom provisoire puis renommage (jamais de fichier à moitié écrit).
  if (typeof x.renameSync === 'function') {
    const tmp = p.file + '.tmp-' + process.pid;
    try { x.writeFileSync(tmp, p.content, { mode: 0o644 }); x.renameSync(tmp, p.file); return { changed: true, file: p.file }; }
    catch (e) { try { x.unlinkSync(tmp); } catch (e2) { /* déjà parti */ } }
  }
  x.writeFileSync(p.file, p.content, { mode: 0o644 });
  return { changed: true, file: p.file };
}

// Le fichier à retirer même quand le programme à lancer est inconnu (plan invalide).
function fileOnly(o) {
  const env = o.env || {};
  const home = o.home || env.HOME || '';
  const xdg = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : (home ? path.join(home, '.config') : '');
  return xdg ? { file: path.join(xdg, 'autostart', FILE_NAME) } : null;
}

module.exports = { FILE_NAME, quoteArg, execLine, entryText, plan, apply, fileOnly };
