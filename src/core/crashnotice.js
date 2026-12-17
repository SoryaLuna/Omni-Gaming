'use strict';
// 1.0 (audit B4) : avant, une erreur inattendue (uncaughtException) n'allait que dans le journal : l'application continuait sans que l'utilisateur sache
// que quelque chose s'était cassé. Maintenant on l'avertit, mais sans jamais le harceler :
//  - au plus une fois toutes les 10 minutes (une erreur qui se répète en boucle ne fait pas une pluie de boîtes de dialogue) ;
//  - au plus 3 fois par lancement d'Omni.
// Fonction pure (testée) : le processus principal affiche la boîte, ici on décide seulement s'il faut le faire.

const GAP_MS = 10 * 60 * 1000;
const MAX_PER_RUN = 3;

function createCrashNotice(opts) {
  const o = opts || {};
  const now = o.now || (() => Date.now());
  const gap = o.gapMs == null ? GAP_MS : o.gapMs;
  const max = o.maxPerRun == null ? MAX_PER_RUN : o.maxPerRun;
  let last = -Infinity, shown = 0, seen = 0;
  return {
    // À appeler à chaque erreur ; renvoie true si une boîte de dialogue doit être affichée cette fois.
    shouldNotify() {
      seen++;
      const t = now();
      if (shown >= max) return false;
      if (t - last < gap) return false;
      last = t; shown++;
      return true;
    },
    stats() { return { seen, shown }; }
  };
}

module.exports = { createCrashNotice, GAP_MS, MAX_PER_RUN };
