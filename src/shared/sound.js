(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LudoSound = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Petits sons du mode console, fabriqués par le navigateur (aucun fichier audio : rien à télécharger, rien à copier).
  // Chaque son est une courte suite de notes : f = fréquence de départ (Hz), to = fréquence d'arrivée (glissando),
  // at = décalage (s), d = durée (s), g = force relative (0 à 1).

  // Volume maître de chaque réglage. « Moyen » reste discret : ce sont des repères, pas de la musique.
  const LEVELS = { off: 0, low: 0.05, medium: 0.1, high: 0.2 };
  const LEVEL_IDS = Object.keys(LEVELS);
  const DEFAULT_LEVEL = 'medium';

  // 0.40 : les sons de navigation parlent la même langue que la signature de la transition (shared/modetransition.js) : mêmes notes (gamme de sol majeur :
  // sol, la, si, ré, mi, fa#), timbre doux et rond (triangle adouci par un filtre passe-bas, avec un petit partiel « cloche » plus aigu), attaque courte,
  // fin qui s'éteint en douceur. « cut » = fréquence du filtre passe-bas (facultatif).
  const SOUNDS = {
    move: [{ f: 739.99, to: 783.99, at: 0, d: 0.055, g: 0.5, type: 'triangle', cut: 2400 }, { f: 1174.66, at: 0, d: 0.04, g: 0.1 }],                                   // déplacement : petit « tic » de verre (fa#5 → sol5)
    tab: [{ f: 493.88, to: 587.33, at: 0, d: 0.09, g: 0.6, type: 'triangle', cut: 2400 }, { f: 987.77, to: 1174.66, at: 0, d: 0.07, g: 0.12 }],                       // changement de section : si4 → ré5
    ok: [{ f: 587.33, at: 0, d: 0.07, g: 0.65, type: 'triangle', cut: 2600 }, { f: 783.99, at: 0.055, d: 0.17, g: 0.7, type: 'triangle', cut: 2600 }, { f: 1174.66, at: 0.055, d: 0.12, g: 0.14 }],   // valider : ré5 → sol5, comme la fin de la signature
    back: [{ f: 587.33, to: 392, at: 0, d: 0.12, g: 0.55, type: 'triangle', cut: 2000 }, { f: 1174.66, to: 783.99, at: 0, d: 0.08, g: 0.1 }],                         // retour : ré5 → sol4, douce descente
    enter: [{ f: 240, to: 720, at: 0, d: 0.32, g: 0.7 }, { f: 480, to: 1080, at: 0.04, d: 0.28, g: 0.3, type: 'triangle' }],
    leave: [{ f: 720, to: 240, at: 0, d: 0.28, g: 0.7 }]
  };

  // Anti-rafale : une manette qui répète une direction ne doit pas faire crépiter.
  const MIN_GAP_MS = { move: 35, tab: 60, ok: 60, back: 60, enter: 200, leave: 200 };

  function normalizeLevel(v) { return LEVEL_IDS.includes(v) ? v : DEFAULT_LEVEL; }

  // opts : { AudioContext (le constructeur du navigateur), getLevel: () => 'off' | 'low' | 'medium' | 'high', now?: () => ms }
  function create(opts) {
    const o = opts || {};
    const now = o.now || (() => Date.now());
    let ctx = null;
    let broken = false;
    const lastAt = {};

    function context() {
      if (ctx) return ctx;
      if (typeof o.AudioContext !== 'function') { broken = true; return null; }
      try { ctx = new o.AudioContext(); } catch (e) { broken = true; ctx = null; }
      return ctx;
    }

    // Retourne true si un son a été lancé.
    function play(name) {
      if (broken) return false;
      const notes = SOUNDS[name];
      if (!notes) return false;
      const level = normalizeLevel(typeof o.getLevel === 'function' ? o.getLevel() : DEFAULT_LEVEL);
      const master = LEVELS[level];
      if (!master) return false;
      const t = now();
      if (lastAt[name] !== undefined && t - lastAt[name] < (MIN_GAP_MS[name] || 0)) return false;
      const c = context();
      if (!c) return false;
      try {
        if (c.state === 'suspended' && typeof c.resume === 'function') {
          const r = c.resume();
          if (r && typeof r.catch === 'function') r.catch(() => { /* pas de périphérique audio */ });
        }
        const t0 = c.currentTime || 0;
        for (const n of notes) {
          const osc = c.createOscillator();
          const gain = c.createGain();
          osc.type = n.type || 'sine';
          osc.frequency.setValueAtTime(n.f, t0 + n.at);
          if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, t0 + n.at + n.d);
          gain.gain.setValueAtTime(0.0001, t0 + n.at);
          gain.gain.exponentialRampToValueAtTime(master * n.g, t0 + n.at + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.d);
          let tail = osc;
          if (n.cut && typeof c.createBiquadFilter === 'function') {   // timbre adouci (le faux contexte des tests n'a pas de filtre : on s'en passe)
            const lp = c.createBiquadFilter();
            lp.type = 'lowpass'; lp.Q.value = 0.7; lp.frequency.setValueAtTime(n.cut, t0 + n.at);
            osc.connect(lp); tail = lp;
          }
          tail.connect(gain);
          gain.connect(c.destination);
          osc.start(t0 + n.at);
          osc.stop(t0 + n.at + n.d + 0.02);
        }
        lastAt[name] = t;
        return true;
      } catch (e) {
        return false;   // un son raté ne doit jamais gêner la navigation
      }
    }

    return { play };
  }

  return { LEVELS, LEVEL_IDS, DEFAULT_LEVEL, SOUNDS, normalizeLevel, create };
});
