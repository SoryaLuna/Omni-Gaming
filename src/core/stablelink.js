'use strict';
// 0.40.3 : adresse STABLE de l'AppImage sous Linux.
// Le nom du fichier .AppImage change à chaque mise à jour (OmniGaming-0.40.2-x86_64.AppImage → OmniGaming-0.40.3-x86_64.AppImage). Le raccourci du menu,
// le démarrage automatique et une icône épinglée à la barre des tâches visaient ce nom : après une mise à jour, ils pouvaient viser un fichier disparu.
// On range donc, dans le dossier personnel (aucun droit administrateur), un petit lien :
//   ~/.local/share/omni-gaming/OmniGaming.AppImage   →   le vrai fichier .AppImage actuel
// Raccourcis et démarrage automatique visent ce lien ; une mise à jour ne fait que le rediriger vers la nouvelle version.
// Le lien est créé sous un nom provisoire puis renommé (jamais un instant sans lien). Un VRAI fichier du même nom n'est jamais écrasé.
// Tout est injecté (système de fichiers, variables d'environnement) : le calcul se teste sans Linux.
const path = require('path');
const { dataHome } = require('./desktopentry');

const DIR_NAME = 'omni-gaming';
const LINK_NAME = 'OmniGaming.AppImage';

function linkPath(o) {
  const base = dataHome(o || {});
  return base ? path.join(base, DIR_NAME, LINK_NAME) : '';
}

// Crée ou redirige le lien vers appImage. Renvoie { ok, link, changed, reason } ; ne lève jamais d'exception.
function ensure(appImage, o, fsx) {
  const x = fsx || require('fs');
  const link = linkPath(o);
  if (!link) return { ok: false, link: '', changed: false, reason: 'dossier personnel introuvable' };
  const target = String(appImage || '');
  if (!target || !path.isAbsolute(target) || /[\r\n\0]/.test(target)) return { ok: false, link, changed: false, reason: 'chemin de l\'AppImage invalide' };
  if (target === link) return { ok: true, link, changed: false };   // lancé par le lien lui-même : il existe déjà
  let tmp = '';
  try {
    if (!x.existsSync(target)) return { ok: false, link, changed: false, reason: 'AppImage introuvable' };
    let st = null;
    try { st = x.lstatSync(link); } catch (e) { st = null; }
    if (st && !st.isSymbolicLink()) return { ok: false, link, changed: false, reason: 'un vrai fichier porte déjà ce nom : laissé tel quel' };
    if (st) {
      let cur = '';
      try { cur = x.readlinkSync(link); } catch (e) { cur = ''; }
      if (cur === target) return { ok: true, link, changed: false };
    }
    x.mkdirSync(path.dirname(link), { recursive: true });
    tmp = link + '.tmp-' + process.pid;
    try { x.unlinkSync(tmp); } catch (e) { /* rien à retirer */ }
    x.symlinkSync(target, tmp);
    x.renameSync(tmp, link);
    return { ok: true, link, changed: true };
  } catch (e) {
    if (tmp) { try { x.unlinkSync(tmp); } catch (e2) { /* déjà parti */ } }
    return { ok: false, link, changed: false, reason: e && e.message ? e.message : String(e) };
  }
}

// Ce que les raccourcis doivent viser : le lien s'il est en place, sinon le vrai fichier.
function execTarget(appImage, o, fsx) {
  const r = ensure(appImage, o, fsx);
  return { exec: r.ok ? r.link : appImage, link: r, stable: r.ok };
}

// Retire le lien (désactivation du raccourci) : seulement si c'est bien un lien, jamais un vrai fichier.
function remove(o, fsx) {
  const x = fsx || require('fs');
  const link = linkPath(o);
  if (!link) return { changed: false };
  try {
    const st = x.lstatSync(link);
    if (st.isSymbolicLink()) { x.unlinkSync(link); return { changed: true }; }
  } catch (e) { /* absent */ }
  return { changed: false };
}

module.exports = { DIR_NAME, LINK_NAME, linkPath, ensure, execTarget, remove };
