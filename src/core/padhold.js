'use strict';
// Omni Gaming 1.3.13 (retour d'essai Windows, page sur un autre écran que celui d'Omni) : après « Select » maintenu, Omni voyait les appuis
// sans rien faire : la page restait visible et le système pouvait lui laisser le clavier. Omni garde donc la manette lui-même, même quand
// le système ne lui donne pas la main, jusqu'au retour à la page, à sa fermeture, ou à un passage ailleurs. Module pur : testé par Node.

// o : { now(), grace (ms), change(oui) }
function createPadHold(o) {
  const now = o.now || Date.now;
  const grace = Number.isFinite(o.grace) ? o.grace : 2500;
  let since = null;
  const set = on => {
    const was = since !== null;
    since = on ? now() : null;
    if (was !== on) o.change(on);
  };
  return {
    // Ce que la partie « Multimédia » annonce (core/mediaservice.js).
    media(ev) {
      if (!ev) return;
      if (ev.type === 'home') set(true);
      else if (ev.type === 'show' || ev.type === 'closed' || ev.type === 'timer' || ev.type === 'mine' || ((ev.type === 'pilot' || ev.type === 'plain') && !ev.on)) set(false);
    },
    // La fenêtre d'Omni perd la main pour de bon (et non pendant qu'elle est encore en train de revenir devant).
    blur() { if (since !== null && now() - since > grace) set(false); },
    release() { set(false); },
    held: () => since !== null
  };
}

module.exports = { createPadHold };
