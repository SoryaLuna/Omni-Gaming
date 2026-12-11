(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LudoSpatial = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Navigation « à la manette » : à partir de l'élément actuel, trouve le voisin le plus naturel dans une direction.
  // rects : [{ left, top, right, bottom }] ; from : index de l'élément actuel ; dir : 'left' | 'right' | 'up' | 'down'.
  // Retourne l'index du voisin, ou -1 s'il n'y en a pas dans cette direction.

  const centre = r => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });

  // Part de la longueur de `a` qui chevauche `b` sur l'axe perpendiculaire (0 à 1).
  function overlap(a0, a1, b0, b1) {
    const len = Math.min(a1, b1) - Math.max(a0, b0);
    const span = Math.min(a1 - a0, b1 - b0);
    return span > 0 && len > 0 ? len / span : 0;
  }

  function pickNext(rects, from, dir) {
    const cur = rects[from];
    if (!cur) return rects.length ? 0 : -1;
    const c = centre(cur);
    const horizontal = dir === 'left' || dir === 'right';
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < rects.length; i++) {
      if (i === from) continue;
      const r = rects[i];
      const p = centre(r);
      // Le candidat doit se trouver du bon côté (par rapport au centre de l'élément actuel).
      if (dir === 'right' && p.x <= c.x) continue;
      if (dir === 'left' && p.x >= c.x) continue;
      if (dir === 'down' && p.y <= c.y) continue;
      if (dir === 'up' && p.y >= c.y) continue;
      const main = horizontal ? Math.abs(p.x - c.x) : Math.abs(p.y - c.y);
      const side = horizontal ? Math.abs(p.y - c.y) : Math.abs(p.x - c.x);
      const ov = horizontal ? overlap(cur.top, cur.bottom, r.top, r.bottom) : overlap(cur.left, cur.right, r.left, r.right);
      // Les éléments alignés (qui se chevauchent sur l'autre axe) passent avant ; le décalage sur le côté coûte double.
      const score = main + side * 2 + (ov > 0 ? 0 : 1000);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  return { pickNext };
});
