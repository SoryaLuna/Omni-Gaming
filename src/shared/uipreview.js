'use strict';
// Aperçu en miniature de « Taille de l'interface » (Options > Apparence) : une petite fenêtre dessinée à la bonne échelle, qui montre ce que
// donnerait chaque choix (barre du haut, titre, filtres, jaquettes). Rien n'est changé dans la vraie interface, et il n'y a rien à attendre :
// l'aperçu suit le survol, le clavier et la manette, et revient au choix enregistré dès qu'on quitte les boutons.
// Module pur (aucune dépendance au navigateur) : chargé par la page, par core/uiscale.js (mêmes coefficients) et testé par Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniUiPreview = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Coefficients du réglage « Taille de l'interface » : appliqués en plus du zoom automatique de l'écran (voir core/uiscale.js).
  const PREFS = { tiny: 0.7, small: 0.85, auto: 1, large: 1.15, xlarge: 1.3 };

  // Mesures de la page « Bibliothèque » (en pixels de page, à zoom 1) : voir mosaique.css (--hdr, --pad, grille de jaquettes).
  const M = { hdr: 72, pad: 40, pageMax: 2560, top: 26, libBar: 130, cols: 8, colMin: 120, gapX: 16, gapY: 24, caption: 34, ratio: 1.5 };

  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

  // viewW, viewH : taille de la page (en pixels de page) avec la taille ENREGISTRÉE (saved) ; pref : le choix à montrer ; frameW : largeur de la miniature.
  // Renvoie tout ce qu'il faut pour la dessiner, en pixels de la miniature : { frameW, frameH, f, pct, bar, title, chips, cards: [{x,y,w,h,cap}] }.
  // Les jaquettes gardent la même taille à l'écran (la grille a un nombre de colonnes fixe) : ce qui change avec la taille choisie, ce sont les
  // textes, les boutons, la barre du haut et les filtres, donc la place qui reste pour les jaquettes.
  function layout(o) {
    const opts = o || {};
    const saved = PREFS[opts.saved] || 1;
    const k = PREFS[opts.pref] || 1;
    const viewW = num(opts.viewW, 1920), viewH = num(opts.viewH, 1080);
    const frameW = Math.max(60, num(opts.frameW, 360));
    const frameH = Math.round(frameW * Math.min(1, Math.max(0.3, viewH / viewW)));
    // Choisir une autre taille agrandit ou réduit la page : la même fenêtre contient plus ou moins de « pixels de page ».
    const r = k / saved;
    const pageW = viewW / r, pageH = viewH / r;
    const f = frameW / pageW;
    const padx = Math.max(M.pad, (pageW - M.pageMax) / 2 + M.pad);
    const inner = Math.max(80, pageW - 2 * padx);
    const colMin = Math.max(M.colMin, (inner - (M.cols - 1) * M.gapX) / M.cols);
    const cols = Math.max(1, Math.floor((inner + M.gapX) / (colMin + M.gapX)));
    const cardW = (inner - (cols - 1) * M.gapX) / cols;
    const posterH = cardW * M.ratio;
    const top = M.hdr + M.top + M.libBar;
    const rowH = posterH + M.caption + M.gapY;
    const rows = Math.max(1, Math.floor((pageH - top + M.gapY) / rowH));
    const cards = [];
    for (let rr = 0; rr < rows + 1; rr++) {
      for (let c = 0; c < cols; c++) {
        const y = (top + rr * rowH) * f;
        if (y >= frameH) continue;
        const x = (padx + c * (cardW + M.gapX)) * f;
        cards.push({ x, y, w: cardW * f, h: Math.min(posterH * f, frameH - y), cap: { y: y + (posterH + 8) * f, h: 11 * f, w: cardW * 0.7 * f } });
      }
    }
    const pills = [];
    for (let i = 0; i < 5; i++) pills.push({ x: (padx + i * 96) * f, y: (M.hdr - 34) / 2 * f, w: 80 * f, h: 34 * f });
    return {
      frameW, frameH, f, cols, rows, pct: Math.round(k * 100), cards,
      bar: { h: M.hdr * f, pills },
      title: { x: padx * f, y: (M.hdr + M.top) * f, w: 220 * f, h: 30 * f },
      chips: { x: padx * f, y: (M.hdr + M.top + 54) * f, h: 30 * f, n: 5, w: 78 * f, gap: 10 * f }
    };
  }

  // Phrase sous la miniature : « Petite : textes et boutons à 85 % de la taille automatique · choix actuel. »
  function caption(label, lay, isSaved) {
    return label + ' : textes et boutons à ' + lay.pct + ' % de la taille automatique' + (isSaved ? ' · choix actuel' : '') + '.';
  }

  return { PREFS, MEASURES: M, layout, caption };
});
