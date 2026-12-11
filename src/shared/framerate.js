'use strict';
// Cadence des animations propres à Omni Gaming (boucle de la manette du mode console…) : elle suit la fréquence de l'écran où se trouve
// la fenêtre (60 Hz → 60 passages par seconde, 180 Hz → 180…), au lieu de tourner à la cadence du moteur d'affichage, qui sur plusieurs écrans
// de fréquences différentes peut être celle de l'écran le plus rapide (360 Hz).
// Module partagé (navigateur et Node, pour les tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniFps = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MIN_HZ = 24;
  const MAX_HZ = 1000;
  const DEFAULT_HZ = 60;
  // Un passage est accepté s'il arrive au plus 10 % d'intervalle avant l'échéance : les petites irrégularités de l'horloge ne font pas sauter une image.
  const SLACK_FRAC = 0.1;

  // Fréquence valable (entier entre 24 et 1000), 0 si inconnue.
  function cleanHz(v) {
    const n = Math.round(Number(v));
    return n >= MIN_HZ && n <= MAX_HZ ? n : 0;
  }

  // opts : { getHz() -> fréquence de l'écran (0 = inconnue → 60) }
  // Échéance cumulée (pas « au moins X ms depuis le dernier passage ») : quand la cadence du moteur n'est pas un multiple de celle voulue
  // (144 Hz voulus sur 360 Hz), l'erreur ne s'accumule pas et la moyenne reste la bonne.
  function createPacer(opts) {
    const o = opts || {};
    let next = -Infinity;
    let lastT = -Infinity;
    return {
      // ts : horodatage (ms) de requestAnimationFrame. Vrai = ce passage doit être traité.
      due(ts) {
        const t = Number(ts);
        if (!isFinite(t)) return true;
        const step = 1000 / (cleanHz(typeof o.getHz === 'function' ? o.getHz() : 0) || DEFAULT_HZ);
        if (t < lastT || next === -Infinity) { lastT = t; next = t + step; return true; }   // premier passage, ou horloge repartie de zéro
        lastT = t;
        if (t < next - step * SLACK_FRAC) return false;
        next += step;
        if (next <= t) next = t + step;   // en retard de plus d'un intervalle : on repart d'ici
        return true;
      },
      reset() { next = -Infinity; lastT = -Infinity; }
    };
  }

  return { MIN_HZ, MAX_HZ, DEFAULT_HZ, cleanHz, createPacer };
});
