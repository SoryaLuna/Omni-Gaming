'use strict';
// Omni Gaming 1.3.7 : qui est devant, Omni ou la page d'une plateforme.
// Windows : la page est réduite (« Select » maintenu) puis rouverte ; Omni reste derrière elle.
// Linux (GNOME, KDE, sous Wayland) : une fenêtre réduite ne peut pas se rouvrir toute seule, essayé avec le gestionnaire de fenêtres de GNOME.
// La page n'est donc jamais réduite : c'est Omni qui passe devant elle, ou qui se réduit pour la laisser voir.
// Tout est injecté : testable sans Electron.

// o : { platform, getWin(), focus(), isConsole(), kde() => Promise<bool> (KDE : KWin met Omni devant, voir core/kdefront.js),
//       winFront() (Windows, 1.3.8 : voir core/winfront.js), log, later(fn, ms) }
function createMediaFront(o) {
  const linux = o.platform === 'linux';
  const later = o.later || ((fn, ms) => setTimeout(fn, ms));
  const pause = ms => new Promise(r => later(r, ms));
  const log = o.log || (() => {});
  const safe = fn => { try { fn(); } catch (e) { log('Multimédia : ' + (e && e.message)); } };
  const win = () => { const w = o.getWin(); return w && !w.isDestroyed() ? w : null; };
  const inFront = w => w.isFocused() && !w.isMinimized();
  let before = null;   // taille d'Omni au moment où il s'est réduit

  async function askKde() {
    try { return !!(o.kde && await o.kde()); } catch (e) { return false; }
  }

  // Une fenêtre cachée puis montrée est neuve pour le bureau : il la place devant.
  async function remap(w) {
    const small = w.isMinimized();
    const was = small && before ? before : { full: w.isFullScreen(), max: w.isMaximized() };
    const full = was.full || !!(o.isConsole && o.isConsole());
    safe(() => { if (small) w.restore(); });   // sinon le programme la croit toujours réduite et la remontre réduite
    safe(() => w.hide());
    await pause(300);                          // trop vite, l'image reste figée
    if (w.isDestroyed()) return;
    safe(() => w.show());
    safe(() => { if (full) w.setFullScreen(true); else if (was.max) w.maximize(); });
    safe(o.focus);
  }

  async function bring() {
    let w = win();
    if (!w) return;
    if (inFront(w)) { safe(o.focus); return; }
    if (await askKde()) {
      await pause(300);
      w = win();
      if (!w) return;
      if (inFront(w)) { safe(o.focus); return; }
    }
    await remap(w);
    await askKde();
  }

  // type : 'home', 'closed', 'timer' (Omni revient) ou 'show' (on retourne à la page).
  function on(type) {
    const w = win();
    if (!w) return;
    if (type === 'show') {
      if (!linux) safe(() => w.blur());
      else safe(() => { if (!w.isMinimized()) before = { full: w.isFullScreen(), max: w.isMaximized() }; w.minimize(); });
      return;
    }
    if (type !== 'home' && type !== 'closed' && type !== 'timer') return;
    if (!linux) {
      safe(() => { if (w.isMinimized()) w.restore(); w.show(); if (type === 'home') w.moveTop(); o.focus(); });
      // 1.3.8 : Windows laisse souvent Omni derrière (il faudrait cliquer) : l'assistant le met vraiment devant, un court instant après.
      if (o.winFront) later(() => { if (win()) safe(o.winFront); }, type === 'home' ? 150 : 500);
    } else if (type === 'home') return bring();
    else later(() => { bring(); }, 500);   // la fenêtre qui vient de se fermer rend souvent la main à Omni toute seule
  }

  return { on };
}

module.exports = { createMediaFront };
