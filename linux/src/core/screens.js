'use strict';
// 0.40.3 : « Changer d'écran » dans le menu du mode console.
// Ce module ne touche à aucun écran : il décrit la liste (numéro, nom, résolution, fréquence, « Principal », « Intégré », « Ici »), retrouve l'écran mémorisé
// et calcule où poser la fenêtre. main.js fait le déplacement avec Electron. Tout est testé sans écran réel.

const CONFIRM_SECONDS = 10;   // « Garder cet écran ? » : sans réponse, retour automatique à l'écran d'avant

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

// Nom donné par le système (Electron : display.label), nettoyé ; vide quand il n'apprend rien (« Generic PnP Monitor », « \\.\DISPLAY1 »…).
function cleanLabel(label) {
  const t = String(label == null ? '' : label).replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!t) return '';
  if (/^(generic( pnp)? monitor|default monitor|unknown|inconnu|\\\\\.\\display\d+|display\s*\d*|monitor\s*\d*|moniteur( pnp)?( \(standard\))?|écran( pnp)?( \(standard\))?)$/i.test(t)) return '';
  return t;
}

// displays : [{ id, label, bounds: {x,y,width,height}, size: {width,height}, scaleFactor, displayFrequency, internal }] (forme d'Electron).
// ctx : { hereId, primaryId }. Rend la liste triée de gauche à droite (puis de haut en bas), numérotée à partir de 1.
function describe(displays, ctx) {
  const c = ctx || {};
  const list = (Array.isArray(displays) ? displays : []).filter(d => d && d.bounds && Number.isFinite(Number(d.id)));
  list.sort((a, b) => num(a.bounds.x, 0) - num(b.bounds.x, 0) || num(a.bounds.y, 0) - num(b.bounds.y, 0) || num(a.id, 0) - num(b.id, 0));
  const names = list.map(d => cleanLabel(d.label));
  return list.map((d, i) => {
    const sf = num(d.scaleFactor, 1) || 1;
    const size = d.size || d.bounds;
    const dup = names[i] && names.filter(n => n === names[i]).length > 1;   // deux écrans du même modèle : le numéro les distingue
    return {
      id: Number(d.id), number: i + 1,
      label: names[i] ? names[i] + (dup ? ' (' + (i + 1) + ')' : '') : '',
      name: names[i] ? names[i] + (dup ? ' (' + (i + 1) + ')' : '') : 'Écran ' + (i + 1),
      width: Math.round(num(size.width, 0) * sf), height: Math.round(num(size.height, 0) * sf),
      hz: Math.round(num(d.displayFrequency, 0)),
      primary: Number(d.id) === Number(c.primaryId), internal: !!d.internal, here: Number(d.id) === Number(c.hereId),
      x: num(d.bounds.x, 0), y: num(d.bounds.y, 0)
    };
  });
}

// Texte court de la carte : « 2560×1440 · 144 Hz ».
function modeText(s) {
  return (s.width && s.height ? s.width + '×' + s.height : 'résolution inconnue') + (s.hz > 0 ? ' · ' + s.hz + ' Hz' : '');
}

// L'écran, retenu pour le prochain démarrage de la console (les numéros d'écran de Windows changent d'un démarrage à l'autre : on retient plutôt le nom, la taille et la place).
function signature(d) {
  if (!d || !d.bounds) return null;
  const sf = num(d.scaleFactor, 1) || 1;
  const size = d.size || d.bounds;
  return { label: cleanLabel(d.label), width: Math.round(num(size.width, 0) * sf), height: Math.round(num(size.height, 0) * sf), x: num(d.bounds.x, 0), y: num(d.bounds.y, 0) };
}

// Réglage lu dans le fichier : seulement la forme attendue, sinon null.
function cleanSaved(v) {
  if (!v || typeof v !== 'object') return null;
  const o = { label: typeof v.label === 'string' ? cleanLabel(v.label) : '', width: Math.round(num(v.width, -1)), height: Math.round(num(v.height, -1)), x: Math.round(num(v.x, NaN)), y: Math.round(num(v.y, NaN)) };
  if (!(o.width > 0 && o.height > 0 && Number.isFinite(o.x) && Number.isFinite(o.y)) || o.width > 20000 || o.height > 20000 || Math.abs(o.x) > 100000 || Math.abs(o.y) > 100000) return null;
  return o;
}

// Retrouve, parmi les écrans branchés, celui qu'on avait retenu : même nom ET même taille, sinon même place ET même taille. Rien trouvé → null (écran principal).
function match(saved, displays) {
  const s = cleanSaved(saved);
  if (!s) return null;
  const list = (Array.isArray(displays) ? displays : []).filter(d => d && d.bounds);
  const sig = list.map(d => ({ d, g: signature(d) }));
  const sameSize = g => g.width === s.width && g.height === s.height;
  if (s.label) { const hit = sig.find(x => x.g.label === s.label && sameSize(x.g)); if (hit) return hit.d; }
  const spot = sig.find(x => x.g.x === s.x && x.g.y === s.y && sameSize(x.g));
  return spot ? spot.d : null;
}

// Où poser la fenêtre avant de la passer en plein écran : un rectangle bien à l'intérieur de l'écran visé (jamais à cheval sur deux écrans).
function targetRect(bounds) {
  const b = bounds || { x: 0, y: 0, width: 1280, height: 720 };
  const w = Math.max(640, Math.round(num(b.width, 1280) * 0.8));
  const hh = Math.max(480, Math.round(num(b.height, 720) * 0.8));
  return { x: Math.round(num(b.x, 0) + (num(b.width, 1280) - w) / 2), y: Math.round(num(b.y, 0) + (num(b.height, 720) - hh) / 2), width: w, height: hh };
}

// Wayland ne laisse pas une application poser sa fenêtre où elle veut : on le sait d'avance pour proposer tout de suite l'autre voie.
function waylandLikely(platform, env) {
  const e = env || {};
  return platform === 'linux' && (String(e.XDG_SESSION_TYPE || '').toLowerCase() === 'wayland' || (!!e.WAYLAND_DISPLAY && !e.OMNI_X11));
}

// Pose la fenêtre (déjà sortie du plein écran) sur le rectangle voulu. Sous Windows, une fenêtre agrandie reste où elle est, et entre deux écrans aux
// zooms différents la première demande peut tomber à côté : on la désagrandit le temps du déplacement, et on insiste un peu.
async function placeWindow(win, rect, isThere, pause) {
  await pause(100);   // le temps que la fenêtre reprenne sa forme d'avant le plein écran
  const max = win.isMaximized();
  if (max) { win.unmaximize(); await pause(120); }
  let there = false;
  for (let i = 0; i < 3 && !there; i++) {
    win.setBounds(rect);
    await pause(120 + i * 200);
    there = isThere();
  }
  if (max) win.maximize();
  return there;
}

module.exports = { CONFIRM_SECONDS, cleanLabel, describe, modeText, signature, cleanSaved, match, targetRect, waylandLikely, placeWindow };
