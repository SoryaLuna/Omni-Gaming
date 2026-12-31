(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniPointer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Curseur du mode console piloté à la manette (1.1.2) : un anneau aux couleurs du thème que l'on déplace au stick gauche ou au pavé tactile
  // Sony. Ce module ne fait que le dessiner et le déplacer ; ce qu'un appui fait sous le curseur est décidé par console.js.

  const DEAD = 0.16;          // jeu du stick ignoré
  const SPEED = 1500;         // pixels par seconde, stick à fond (écran de 1920 de large)
  // Vitesse selon l'inclinaison : lente pour viser, rapide à fond.
  function velocity(ax, ay, width) {
    const m = Math.min(1, Math.hypot(ax, ay));
    if (m <= DEAD) return { x: 0, y: 0 };
    const k = (m - DEAD) / (1 - DEAD);
    const v = (0.25 * k + 0.75 * k * k) * SPEED * Math.max(0.6, (width || 1920) / 1920);
    return { x: ax / m * v, y: ay / m * v };
  }

  function create(o) {
    const doc = o.doc, win = o.win;
    let el = null, on = false, x = 0, y = 0;
    const clamp = (v, max) => Math.max(2, Math.min(max - 2, v));
    const paint = () => { if (el) el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)'; };
    function show() {
      if (on) return;
      if (!el) { el = doc.createElement('div'); el.id = 'c-ptr'; el.setAttribute('aria-hidden', 'true'); doc.body.appendChild(el); x = win.innerWidth / 2; y = win.innerHeight / 2; }
      el.hidden = false; on = true; paint();
      doc.documentElement.classList.add('c-pointer');
    }
    function hide() {
      if (!on) return;
      on = false; el.hidden = true;
      doc.documentElement.classList.remove('c-pointer');
    }
    function move(dx, dy) {
      if (!on || (!dx && !dy)) return false;
      x = clamp(x + dx, win.innerWidth); y = clamp(y + dy, win.innerHeight); paint();
      return true;
    }
    // l'élément de la page qui est sous le centre du curseur (le curseur lui-même ne compte pas : pointer-events none)
    const under = () => (on ? doc.elementFromPoint(x, y) : null);
    return { show, hide, move, under, isOn: () => on, position: () => ({ x, y }) };
  }

  return { create, velocity, DEAD, SPEED };
});
