'use strict';
// Taille de l'interface selon l'écran — méthode « plan de référence » (0.19).
//
// Principe : l'interface est dessinée sur un plan de 1920×1080 (ou 1080×1920 en portrait). Le zoom est le plus grand
// agrandissement qui fait entrer ce plan en entier dans la zone disponible (fenêtre, ou écran) : c'est la HAUTEUR qui décide
// sur un écran 16/9 ou plus large, la LARGEUR sur un écran plus carré. Résultat : la mise en page est proportionnellement la
// même à toutes les résolutions, et un écran large (21/9, 32/9) reçoit simplement plus de place sur les côtés, sans que rien
// soit étiré ni rapetissé.
//
// Repères (zoom appliqué, avant le réglage « Taille de l'interface ») :
//   1080p  (1920×1080)  → ×1,00        1440p (2560×1440) → ×1,33        4K UHD (3840×2160) → ×2,00        8K → ×4,00
//   Entre deux repères, le zoom est continu (1600×900 → ×0,83 ; 2048×1152 → ×1,06 ; 3200×1800 → ×1,66…).
//   Écrans larges : 21/9 (2560×1080, 3440×1440, 5120×2160) et 32/9 (3840×1080, 5120×1440, 7680×2160) ont le MÊME zoom que
//   leur équivalent 16/9 de même hauteur (×1 / ×1,33 / ×2) : seule la place disponible sur les côtés change.
// Le réglage d'échelle de Windows (125 %, 150 %…) n'entre pas dans le calcul : on part de la taille de l'écran, pas d'un
// pourcentage. Le réglage « Taille de l'interface » permet d'ajuster à son goût (de ×0,7 à ×1,3).
//
// Deux méthodes (fichier assets/scale-method.txt, une lettre) :
//   B « plan de référence » (celle décrite ci-dessus) : le zoom est calculé pour tous les modes (bureau et console).
//   A « échelle de Windows » : en mode bureau, l'interface garde la taille choisie par Windows (comme n'importe quel programme :
//       zoom ×1 à 100 % de Windows, 125 %, 150 %… déjà appliqués par le système), ajustable avec « Taille de l'interface »
//       (×0,7 à ×1,3) ; en mode console, la taille suit la fenêtre comme en B (on regarde l'écran de plus loin).
//
// 1.4.6 (demandé) : la console est 20 % plus petite qu'avant (CONSOLE_FIT), dans les deux
// méthodes. Le choix « Très grande » redonne à peu près l'ancienne taille.
//
// Fonctions pures (testées) : le processus principal applique le résultat avec webContents.setZoomFactor.

const PLAN_W = 1920;
const PLAN_H = 1080;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 4;
const CONSOLE_FIT = 0.8;

// Réglage « Taille de l'interface » : un coefficient appliqué en plus du calcul automatique.
const PREFS = require('../shared/uipreview').PREFS;   // les mêmes coefficients servent à la miniature des Options (shared/uipreview.js)
const PREF_IDS = Object.keys(PREFS);

// Résolutions de référence, repérées par leur plus petit côté (la hauteur d'un écran en paysage).
const TIERS = [
  { id: '720p', side: 720, label: '720p (HD)' },
  { id: '1080p', side: 1080, label: '1080p (Full HD)' },
  { id: '1440p', side: 1440, label: '1440p (QHD)' },
  { id: '2160p', side: 2160, label: '4K UHD' },
  { id: '4320p', side: 4320, label: '8K UHD' }
];

const clamp = (z, a, b) => Math.min(b, Math.max(a, z));
const floor01 = z => Math.floor(z * 100 + 1e-6) / 100;   // vers le bas, au centième : la page est alors un peu plus grande que le plan, jamais plus petite
const finite = (n, d) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : d);

// Zoom « automatique » : le plan 1920×1080 doit entrer dans la zone (fenêtre si on la connaît, sinon écran).
function autoScale(o) {
  const w = finite(o.winWidth, finite(o.width, PLAN_W));
  const h = finite(o.winHeight, finite(o.height, PLAN_H));
  return h > w ? Math.min(w / PLAN_H, h / PLAN_W) : Math.min(w / PLAN_W, h / PLAN_H);
}

// o : { width, height (écran, en pixels « logiques »), winWidth, winHeight (fenêtre, si on veut qu'elle décide : mode console), pref }
// Les autres champs (mode, dsf) sont acceptés et ignorés : le calcul ne dépend plus de l'échelle de Windows.
function computeScale(o) {
  const opts = o || {};
  const pref = PREFS[opts.pref] || 1;
  if (parseMethod(opts.method) === 'A' && opts.mode !== 'console') return clamp(floor01(pref), MIN_ZOOM, MAX_ZOOM);   // A, bureau : la taille de Windows, ajustée par le réglage
  const fit = opts.mode === 'console' ? CONSOLE_FIT : 1;
  return clamp(floor01(autoScale(opts) * pref * fit), MIN_ZOOM, MAX_ZOOM);
}

// Contenu du fichier scale-method.txt (« A » ou « B », lignes commençant par # ignorées) → 'A' ou 'B' ; tout le reste : 'A' (méthode retenue depuis la 0.23).
const METHODS = { A: 'Échelle de Windows', B: 'Plan de référence 1080p' };
function parseMethod(text) {
  const first = String(text == null ? '' : text).replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('#'));
  const m = first ? first.charAt(0).toUpperCase() : '';
  return METHODS[m] && (first.length === 1 || /^[AB]\b/i.test(first)) ? m : 'A';
}

// Taille « virtuelle » que verra la page une fois le zoom appliqué (utile pour les tests et pour décrire l'écran).
function virtualSize(width, height, zoom) {
  const z = finite(zoom, 1);
  return { width: Math.round(finite(width, PLAN_W) / z), height: Math.round(finite(height, PLAN_H) / z) };
}

// Famille de proportions d'un écran : « 16/9 », « 21/9 », « 32/9 »… (en paysage comme en portrait).
function aspectOf(width, height) {
  const w = finite(width, PLAN_W), h = finite(height, PLAN_H);
  const r = Math.max(w, h) / Math.min(w, h);
  let id, label;
  if (r < 1.28) { id = '5/4'; label = '5/4'; }
  else if (r < 1.45) { id = '4/3'; label = '4/3'; }
  else if (r < 1.7) { id = '16/10'; label = '16/10'; }
  else if (r < 1.9) { id = '16/9'; label = '16/9'; }
  else if (r < 2.15) { id = '2/1'; label = '2/1'; }
  else if (r < 2.6) { id = '21/9'; label = '21/9'; }
  else if (r < 3.0) { id = '24/9'; label = 'ultra-large (24/9)'; }
  else if (r < 3.8) { id = '32/9'; label = '32/9'; }
  else { id = 'xl'; label = 'plus large que 32/9'; }
  return { id, label, ratio: Math.round(r * 100) / 100 };
}

// Repère de résolution le plus proche (au plus petit côté, en échelle logarithmique).
function tierOf(width, height) {
  const s = Math.min(finite(width, PLAN_W), finite(height, PLAN_H));
  let best = TIERS[0];
  for (const t of TIERS) if (Math.abs(Math.log(s / t.side)) < Math.abs(Math.log(s / best.side))) best = t;
  return best;
}

// Description pour la page « Système » et pour le diagnostic copié : écran, repère, proportions, zoom et page virtuelle.
function describe(o) {
  const opts = o || {};
  const w = finite(opts.width, PLAN_W), h = finite(opts.height, PLAN_H);
  const zoom = finite(opts.zoom, computeScale(opts));
  const t = tierOf(w, h), a = aspectOf(w, h);
  const v = virtualSize(finite(opts.winWidth, w), finite(opts.winHeight, h), zoom);
  const method = parseMethod(opts.method);
  return { width: Math.round(w), height: Math.round(h), tier: t.id, tierLabel: t.label, aspect: a.id, aspectLabel: a.label, ratio: a.ratio, zoom, virtual: v, wide: a.ratio >= 2.15, ultra: a.ratio >= 3, method, methodLabel: METHODS[method] };
}

module.exports = { parseMethod, METHODS, computeScale, autoScale, virtualSize, aspectOf, tierOf, describe, PREFS, PREF_IDS, TIERS, PLAN_W, PLAN_H, MIN_ZOOM, MAX_ZOOM, CONSOLE_FIT };
