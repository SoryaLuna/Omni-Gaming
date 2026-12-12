'use strict';
// Mémoire de la position et de la taille de la fenêtre (0.38.2) : au démarrage, Omni Gaming reprend la dernière place utilisée.
// Fonctions pures (testées) : le processus principal fournit la liste des écrans branchés et applique le résultat.
//
// Sécurité d'abord : si l'écran enregistré n'existe plus (écran débranché, résolution changée), la fenêtre ne doit JAMAIS s'ouvrir hors de vue.
// On vérifie qu'une partie utile de la fenêtre (assez large pour attraper la barre de titre) est visible sur un écran ; sinon on renvoie « pas de position »
// et Omni s'ouvre comme avant (taille habituelle, au centre de l'écran principal).

const MIN_W = 300, MIN_H = 200;          // en dessous : valeur suspecte, ignorée
const MAX_SIDE = 30000;                  // au-dessus : valeur suspecte (écran virtuel géant), ignorée
const MAX_COORD = 100000;
const VISIBLE_W = 200, VISIBLE_H = 100;  // partie de la fenêtre qui doit être visible sur un écran pour qu'on la reprenne telle quelle

const int = v => Math.round(Number(v));
const okNum = v => typeof v === 'number' ? Number.isFinite(v) : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));

// Réglage enregistré -> { x, y, width, height, maximized } propre, ou null.
function clean(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (![raw.x, raw.y, raw.width, raw.height].every(okNum)) return null;
  const s = { x: int(raw.x), y: int(raw.y), width: int(raw.width), height: int(raw.height), maximized: raw.maximized === true };
  if (Math.abs(s.x) > MAX_COORD || Math.abs(s.y) > MAX_COORD) return null;
  if (s.width < MIN_W || s.height < MIN_H || s.width > MAX_SIDE || s.height > MAX_SIDE) return null;
  return s;
}

function rectOf(r) {
  if (!r || ![r.x, r.y, r.width, r.height].every(okNum)) return null;
  const q = { x: int(r.x), y: int(r.y), width: int(r.width), height: int(r.height) };
  return q.width > 0 && q.height > 0 ? q : null;
}

function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? { w, h, area: w * h } : { w: 0, h: 0, area: 0 };
}

// displays : [{ id, bounds:{x,y,width,height}, workArea:{x,y,width,height} }] (ce que donne Electron). Renvoie
// { bounds:{x,y,width,height}, maximized, displayId } ou null (pas de position à reprendre).
function pick(saved, displays) {
  const s = clean(saved);
  if (!s) return null;
  const list = (Array.isArray(displays) ? displays : []).map(d => ({ id: d && d.id, work: rectOf(d && (d.workArea || d.bounds)) })).filter(d => d.work);
  if (!list.length) return null;
  const rect = { x: s.x, y: s.y, width: s.width, height: s.height };
  let best = null;
  for (const d of list) {
    const o = overlap(rect, d.work);
    if (o.area > 0 && (!best || o.area > best.o.area)) best = { d, o };
  }
  if (!best) return null;                                   // l'écran d'avant n'est plus là
  // Assez de fenêtre visible pour la voir et l'attraper ? (une fenêtre à moitié sortie mais utilisable est gardée)
  if (best.o.w < Math.min(VISIBLE_W, s.width) || best.o.h < Math.min(VISIBLE_H, s.height)) return null;
  // On la fait tenir dans la zone utile de cet écran (hors barre des tâches) : taille d'abord, puis position.
  const work = best.d.work;
  const width = Math.min(s.width, work.width);
  const height = Math.min(s.height, work.height);
  const x = Math.min(Math.max(s.x, work.x), work.x + work.width - width);
  const y = Math.min(Math.max(s.y, work.y), work.y + work.height - height);
  return { bounds: { x, y, width, height }, maximized: s.maximized, displayId: best.d.id };
}

// Faut-il enregistrer maintenant ? Pas en plein écran (mode console), réduite dans la barre des tâches, ou fermée.
// st : { fullScreen, minimized, destroyed, console }
function shouldSave(st) {
  const s = st || {};
  return !(s.destroyed || s.fullScreen || s.minimized || s.console);
}

// À enregistrer : la taille « normale » (celle d'avant l'agrandissement) + si la fenêtre est agrandie.
// win : { maximized, bounds, normalBounds }
function snapshot(win) {
  const w = win || {};
  const b = w.maximized ? (rectOf(w.normalBounds) || rectOf(w.bounds)) : rectOf(w.bounds);
  if (!b) return null;
  return clean({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: w.maximized === true });
}

module.exports = { clean, pick, shouldSave, snapshot, MIN_W, MIN_H, VISIBLE_W, VISIBLE_H };
