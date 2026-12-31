'use strict';
// Accessibilité (Options > Accessibilité) : réglages propres, classes à poser sur la page et filtres de couleur pour les différentes formes de daltonisme.
// Module pur (aucune dépendance au navigateur) : chargé par la page, par le processus principal (nettoyage des réglages) et testé par Node.
//
// Ce que fait chaque réglage :
//  - font      « Police » : normale, « lisible » (polices larges de Windows/Linux : Verdana, Tahoma, DejaVu Sans) ou OpenDyslexic (fournie avec Omni, 0.40) ;
//  - spacing   « Espacement du texte » : plus de place entre lettres, mots et lignes (aide à la dyslexie) ;
//  - color     « Vision des couleurs » : un filtre qui rapproche les couleurs que l'on confond (protanopie, deutéranopie, tritanopie : méthode « daltonisation »
//              à partir des matrices de Machado et al. 2009), ou le gris + contraste pour l'achromatopsie (aucune couleur perçue) ;
//  - nocolor   « Ne pas compter sur la couleur » : ajoute une lettre dans les pastilles de couleur des launchers (ACTIVÉ par défaut depuis la 0.40) ;
//  - contrast  « Contraste renforcé » : textes secondaires aussi foncés / clairs que le texte principal, contours nets ;
//  - focus     « Contour de sélection épais » : le contour autour de l'élément choisi au clavier ou à la manette est bien plus épais ;
//  - calm      « Réduire les animations » : plus de transitions ni de mouvements ;
//  - targets   « Grandes zones à cliquer » : boutons et onglets plus hauts.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniA11y = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FONTS = [['default', 'Normale'], ['readable', 'Lisible'], ['dyslexic', 'OpenDyslexic']];
  const SPACINGS = [['normal', 'Normal'], ['wide', 'Aéré'], ['wider', 'Très aéré']];
  const COLORS = [
    ['none', 'Aucun'],
    ['protan', 'Protanopie (rouge)'],
    ['deutan', 'Deutéranopie (vert)'],
    ['tritan', 'Tritanopie (bleu)'],
    ['mono', 'Achromatopsie (gris)']
  ];
  const DEFAULTS = { font: 'default', spacing: 'normal', color: 'none', nocolor: true, contrast: false, focus: false, calm: false, targets: false };

  const pick = (v, list, d) => (list.some(x => x[0] === v) ? v : d);
  const bool = v => v === true;

  function clean(a) {
    const o = a && typeof a === 'object' ? a : {};
    return {
      font: pick(o.font, FONTS, DEFAULTS.font),
      spacing: pick(o.spacing, SPACINGS, DEFAULTS.spacing),
      color: pick(o.color, COLORS, DEFAULTS.color),
      nocolor: o.nocolor === undefined ? DEFAULTS.nocolor : bool(o.nocolor), contrast: bool(o.contrast), focus: bool(o.focus), calm: bool(o.calm), targets: bool(o.targets)
    };
  }

  // Classes à poser sur <html> (toutes commencent par « a11y- » : on retire les anciennes avant d'appliquer).
  function classesOf(a) {
    const c = clean(a);
    const out = [];
    if (c.font !== 'default') out.push('a11y-font-' + c.font);
    if (c.spacing !== 'normal') out.push('a11y-sp-' + c.spacing);
    if (c.color !== 'none') out.push('a11y-cvd-' + c.color);
    if (c.nocolor || c.color === 'mono') out.push('a11y-nocolor');   // en niveaux de gris, les ronds de couleur des launchers ne se distinguent plus : la lettre les remplace
    if (c.contrast) out.push('a11y-contrast');
    if (c.focus) out.push('a11y-focus');
    if (c.calm) out.push('a11y-calm');
    if (c.targets) out.push('a11y-targets');
    return out;
  }
  const isActive = a => classesOf(a).length > 0;

  // ----- Filtres de couleur -----
  // Simulation de la vision (Machado, Oliveira, Fernandes, 2009 ; gravité 1,0) dans l'espace RGB linéaire : S × couleur = ce que voit la personne.
  const SIM = {
    protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.011820, 0.042940, 0.968881],
    tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.303900]
  };
  // Daltonisation : la part de couleur que la personne ne perçoit pas (E = C − S·C) est reportée sur les canaux qu'elle perçoit (M).
  const SHIFT = {
    protan: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
    deutan: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
    tritan: [1, 0, 0.7, 0, 1, 0.7, 0, 0, 0]
  };
  const mul = (A, B) => { const R = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]); return R; };
  const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // Matrice 3×3 finale (C' = C + M·(C − S·C) = (I + M·(I − S))·C), en ligne.
  function matrixFor(kind) {
    if (!SIM[kind]) return null;
    const S = SIM[kind];
    const D = I3.map((v, i) => v - S[i]);
    const MD = mul(SHIFT[kind], D);
    return I3.map((v, i) => Math.round((v + MD[i]) * 100000) / 100000);
  }
  // « values » d'un <feColorMatrix type="matrix"> (5 colonnes × 4 lignes).
  function filterValues(kind) {
    const m = matrixFor(kind);
    if (!m) return '';
    return [m[0], m[1], m[2], 0, 0, m[3], m[4], m[5], 0, 0, m[6], m[7], m[8], 0, 0, 0, 0, 0, 1, 0].join(' ');
  }
  const FILTER_KINDS = ['protan', 'deutan', 'tritan'];

  return { FONTS, SPACINGS, COLORS, DEFAULTS, clean, classesOf, isActive, SIM, SHIFT, matrixFor, filterValues, FILTER_KINDS };
});
