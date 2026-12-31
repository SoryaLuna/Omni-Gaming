(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniPadMouse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // 1.3.9 : la manette traduite en souris et en quelques touches, pour une fenêtre ordinaire (Windows, voir core/winmouse.js).
  // Module pur (aucune dépendance au navigateur) : chargé par la page et testé par Node.

  const ARROWS = { 4: 'left', 5: 'right', 6: 'down', 7: 'up', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };   // gâchettes hautes : avancer ; basses : volume
  // B : retour ; X : lecture / pause ; Start : plein écran de la vidéo (1.4.12 : comme dans les pages commandées). Y : le clavier à l'écran d'Omni.
  const TAPS = { 1: 'back', 2: 'space', 9: 'f' };
  const CLICKS = [0, 17];                            // A, ou appui sur le pavé tactile

  // Les manettes vues, réunies en une seule : boutons enfoncés et axes les plus poussés.
  function read(nav, filter) {
    let pads = [];
    try { pads = Array.from((nav.getGamepads && nav.getGamepads()) || []); } catch (e) { pads = []; }
    pads = filter ? filter.realPads(pads) : pads.filter(Boolean);
    const b = [], a = [0, 0, 0, 0];
    for (const p of pads) {
      (p.buttons || []).forEach((x, i) => { if (x && (x.pressed || x.value > 0.5)) b[i] = true; });
      for (let i = 0; i < 4; i++) { const v = (p.axes && p.axes[i]) || 0; if (Math.abs(v) > Math.abs(a[i])) a[i] = v; }
    }
    return { b, a };
  }

  function create() {
    let prev = null, eaten = {}, last = 0, selectAt = 0, comboAt = 0, grabbed = false, fx = 0, fy = 0, wheel = 0;
    const next = {};   // prochaine répétition d'une flèche

    // pad : { b: [booléens], a: [4 axes] } ; active : faux quand Omni est devant (la manette est alors pour lui).
    function step(pad, now, active) {
      const b = pad.b;
      const gap = now - last;
      last = now;
      if (!active || prev === null || gap > 500) {   // ce qui est déjà enfoncé ne compte pas
        prev = b.slice(); eaten = {};
        b.forEach((on, i) => { if (on) eaten[i] = true; });
        selectAt = 0; comboAt = 0; wheel = 0; fx = 0; fy = 0;
        if (grabbed) { grabbed = false; return { down: false }; }
        return null;
      }
      const out = {};
      const down = i => !!b[i] && !eaten[i];
      const pressed = i => down(i) && !prev[i];
      for (const i of Object.keys(eaten)) if (!b[i]) delete eaten[i];

      // Select + Start (ou le bouton central) maintenus : fermer la fenêtre. Select seul, maintenu : revenir à Omni.
      if ((down(8) && down(9)) || down(16)) {
        selectAt = 0;
        if (!comboAt) comboAt = now;
        else if (now - comboAt > 600) { comboAt = Infinity; out.close = true; }
      } else {
        comboAt = 0;
        if (pressed(8)) selectAt = now;
        if (!down(8)) selectAt = 0;
        else if (selectAt && now - selectAt > 800) { selectAt = 0; out.home = true; }
      }

      const click = CLICKS.some(down);
      if (click !== grabbed && (grabbed || CLICKS.some(pressed))) { grabbed = click; out.down = click; }

      for (const i of Object.keys(TAPS)) if (!out.k && pressed(+i) && !(+i === 9 && b[8])) out.k = TAPS[i];   // Start avec Select : c'est « fermer »
      if (pressed(3)) out.kb = true;
      for (const i of Object.keys(ARROWS)) {
        if (!down(+i)) { delete next[i]; continue; }
        if (out.k) continue;
        if (pressed(+i)) { out.k = ARROWS[i]; next[i] = now + 380; } else if (next[i] && now >= next[i]) { out.k = ARROWS[i]; next[i] = now + 120; }
      }

      const dt = Math.min(50, gap) / 1000;
      const [lx, ly, , ry] = pad.a;
      const m = Math.hypot(lx, ly);
      if (m > 0.18) {
        const v = Math.min(1, m) * Math.min(1, m) * 1400 * dt;
        fx += lx / m * v; fy += ly / m * v;
        const x = Math.trunc(fx), y = Math.trunc(fy);
        if (x || y) { out.m = [x, y]; fx -= x; fy -= y; }
      } else { fx = 0; fy = 0; }
      if (Math.abs(ry) > 0.25) {
        wheel -= ry * Math.abs(ry) * 1400 * dt;   // stick vers le bas : la page descend
        if (Math.abs(wheel) >= 30) { out.w = Math.trunc(wheel); wheel -= out.w; }
      } else wheel = 0;

      prev = b.slice();
      return Object.keys(out).length ? out : null;
    }
    const reset = () => { prev = null; };
    return { step, reset };
  }

  return { read, create };
});
