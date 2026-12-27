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

  // Distance entre deux segments (0 s'ils se chevauchent).
  const gap = (a0, a1, b0, b1) => Math.max(0, Math.max(a0, b0) - Math.min(a1, b1));

  // 1.4.16 (demandé) : haut et bas vont à la rangée la plus proche, sans jamais en sauter une (même si elle est décalée),
  // puis, dans cette rangée, à l'élément le plus proche en largeur.
  function pickRow(rects, from, dir) {
    const cur = rects[from];
    const c = centre(cur);
    const down = dir === 'down';
    // vu « vers le bas » : pour « haut », on retourne l'axe
    const near = r => (down ? r.top : -r.bottom);
    const far = r => (down ? r.bottom : -r.top);
    const h = cur.bottom - cur.top;
    const list = [];
    for (let i = 0; i < rects.length; i++) {
      if (i === from) continue;
      const r = rects[i];
      const p = centre(r);
      if (down ? p.y <= c.y : p.y >= c.y) continue;
      if (near(r) < near(cur) + Math.min(h, r.bottom - r.top) * 0.5) continue;   // à la même hauteur : ce n'est pas la rangée suivante
      list.push(i);
    }
    if (!list.length) return -1;
    const first = Math.min(...list.map(i => far(rects[i])));
    let best = -1, bestScore = Infinity;
    for (const i of list) {
      const r = rects[i];
      if (near(r) >= first) continue;   // une rangée plus loin
      const score = gap(cur.left, cur.right, r.left, r.right) * 1000 + Math.abs(centre(r).x - c.x) + (near(r) - near(cur)) * 0.01;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  function pickNext(rects, from, dir) {
    const cur = rects[from];
    if (!cur) return rects.length ? 0 : -1;
    const c = centre(cur);
    const horizontal = dir === 'left' || dir === 'right';
    if (!horizontal) return pickRow(rects, from, dir);
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < rects.length; i++) {
      if (i === from) continue;
      const r = rects[i];
      const p = centre(r);
      // Le candidat doit se trouver du bon côté (par rapport au centre de l'élément actuel).
      if (dir === 'right' && p.x <= c.x) continue;
      if (dir === 'left' && p.x >= c.x) continue;
      const main = Math.abs(p.x - c.x);
      const side = Math.abs(p.y - c.y);
      const ov = overlap(cur.top, cur.bottom, r.top, r.bottom);
      // Les éléments alignés (qui se chevauchent sur l'autre axe) passent avant ; le décalage sur le côté coûte double.
      const score = main + side * 2 + (ov > 0 ? 0 : 1000);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  return { pickNext };
});
