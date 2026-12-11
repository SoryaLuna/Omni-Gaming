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

  const SOUNDS = {
    move: [{ f: 520, to: 610, at: 0, d: 0.045, g: 0.6 }],                                   // déplacement : petit « tic »
    tab: [{ f: 420, to: 560, at: 0, d: 0.075, g: 0.7 }],                                    // changement d'onglet / retour au menu
    ok: [{ f: 620, at: 0, d: 0.05, g: 0.8 }, { f: 930, at: 0.045, d: 0.09, g: 0.8 }],      // valider : deux notes montantes
    back: [{ f: 520, to: 360, at: 0, d: 0.09, g: 0.7 }],                                    // retour : note descendante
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
          osc.connect(gain);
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
