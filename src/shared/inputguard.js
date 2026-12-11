'use strict';
// Isolation de la manette : tant qu'un jeu lancé depuis Omni tourne, ou que la fenêtre d'Omni n'est plus au premier plan, la manette
// ne doit RIEN faire dans Omni (sinon un appui dans le jeu déplace la sélection ou lance un autre jeu en arrière-plan).
// Au retour (jeu fermé, focus revenu), on attend encore un court instant : le bouton qui vient de fermer le jeu, ou un appui encore
// enfoncé, ne doit pas valider quelque chose dans Omni (anti-rebond).
// 0.30 : si la fenêtre d'Omni reste devant plus de quelques secondes alors que le jeu est reconnu « en cours » (le joueur est revenu dans Omni
// exprès, ou Omni garde par erreur une partie déjà fermée), la manette redevient utilisable : sinon elle restait morte et on ne pouvait plus
// rien faire à la manette. Pendant le démarrage d'un jeu (« starting »), le blocage reste complet.
// Module pur (aucune dépendance au navigateur) : chargé par la page et testé par Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniInputGuard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SETTLE_MS = 500;
  const TAKEOVER_MS = 6000;

  function createGuard(opts) {
    const o = opts || {};
    const settleMs = Number.isFinite(o.settleMs) ? o.settleMs : SETTLE_MS;
    const takeoverMs = Number.isFinite(o.takeoverMs) ? o.takeoverMs : TAKEOVER_MS;
    const st = { games: [], focused: true, focusedAt: null, runningAt: null, allRunning: false, resumeAt: 0, blocked: false };

    // Un jeu retient-il la manette ? Oui, tant qu'il démarre ou que la fenêtre d'Omni n'est pas restée devant assez longtemps.
    function holdsGame(now) {
      if (!st.games.length) return false;
      if (!st.focused || st.focusedAt === null) return true;
      if (st.games.some(g => g.state !== 'running')) return true;
      // Le délai compte depuis le plus récent de deux moments : la fenêtre est revenue devant, ou le jeu est passé à « en cours »
      // (sinon, une fenêtre restée devant depuis longtemps rendrait la manette dès l'apparition du jeu).
      return now - Math.max(st.focusedAt, st.runningAt === null ? 0 : st.runningAt) < takeoverMs;
    }

    // Recalcule l'état « bloqué » ; à chaque passage de bloqué à libre, le délai de sécurité repart.
    function refresh(now) {
      if (st.focused && st.focusedAt === null) st.focusedAt = now;
      if (!st.focused) st.focusedAt = null;
      const blocked = holdsGame(now) || !st.focused;
      if (st.blocked && !blocked) st.resumeAt = now + settleMs;
      if (!st.blocked && blocked) st.resumeAt = 0;
      st.blocked = blocked;
    }

    return {
      // Liste des jeux en cours (celle de service.runningList()).
      setRunning(list, now) {
        st.games = Array.isArray(list) ? list.filter(x => x && x.id) : [];
        const all = st.games.length > 0 && st.games.every(g => g.state === 'running');
        if (all && !st.allRunning) st.runningAt = now;
        if (!all) st.runningAt = null;
        st.allRunning = all;
        refresh(now);
      },
      // Fenêtre d'Omni au premier plan ou non.
      setFocus(on, now) { st.focused = !!on; refresh(now); },
      // La manette doit-elle être ignorée à cet instant ?
      suspended(now) { refresh(now); return st.blocked || now < st.resumeAt; },
      reason(now) { refresh(now); return holdsGame(now) ? 'game' : !st.focused ? 'focus' : now < st.resumeAt ? 'settle' : ''; },
      // Quitter Omni, quitter le mode console… : seulement quand aucun jeu ne tourne.
      canExit() { return st.games.length === 0; },
      gameTitle() { return st.games.length ? String(st.games[0].title || '') : ''; },
      count() { return st.games.length; }
    };
  }

  return { createGuard, SETTLE_MS, TAKEOVER_MS };
});
