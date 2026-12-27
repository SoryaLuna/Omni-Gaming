'use strict';
// Au lancement d'un jeu, Omni passe au second plan (il arrivait qu'il reste devant, surtout en plein écran / mode console),
// puis revient devant à la fin de la partie. Rien d'autre n'est touché : seulement la fenêtre d'Omni.
//
//  - « running » (le jeu est reconnu par son programme) : on réduit la fenêtre tout de suite ;
//  - jeu non suivi (aucun .exe connu) ou jeu lent à démarrer : on réduit après un court délai (afterMs) ;
//  - au retour : seulement pour une partie lancée depuis Omni ET suivie (« running » vu, puis plus aucun jeu en cours).
//    Une partie non suivie n'a pas de fin connue : on ne ramène jamais Omni devant un jeu dont on ne sait pas s'il tourne encore.
//
// 0.30 : le retour ne dépend plus de qui a réduit la fenêtre (avant, si Windows l'avait déjà réduite quand le jeu s'est ouvert en plein
// écran, Omni ne revenait jamais) ; il se fait « de force » (au-dessus de tout un instant, puis on le retire) et il est vérifié.
function createGameWindow(opts) {
  const o = opts || {};
  const getWin = o.getWin || (() => null);
  const enabled = o.enabled || (() => true);
  const log = o.log || (() => {});
  const afterMs = Number.isFinite(o.afterMs) ? o.afterMs : 2500;
  const checkMs = Number.isFinite(o.checkMs) ? o.checkMs : 900;
  const setT = o.setTimeout || setTimeout;
  const clearT = o.clearTimeout || clearTimeout;
  const afterFront = typeof o.afterFront === 'function' ? o.afterFront : () => {};
  // 1.2.16 (Linux, KDE) : activate() demande au bureau de mettre la fenêtre devant quand elle n'a pas pu y passer seule (voir core/kdefront.js).
  const activate = typeof o.activate === 'function' ? o.activate : null;
  // 0.38.2 : keepVisible() renvoie un motif (texte) quand Omni ne doit PAS se réduire (par exemple : il est sur un écran secondaire, le jeu s'ouvrira sur l'autre) ; '' sinon.
  const keepVisible = typeof o.keepVisible === 'function' ? o.keepVisible : () => '';
  let minimizedByUs = false;
  let keptVisible = false;     // pour cette partie, Omni est resté affiché exprès : à la fin, rien à ramener
  let session = false;        // une partie lancée depuis Omni est en cours (ou vient de se terminer sans retour)
  let timer = null;
  let checkTimer = null;
  let sawRunning = false;
  let notedUnknown = false;
  let seen = new Set();

  const alive = w => { try { return !!w && !w.isDestroyed(); } catch (e) { return false; } };
  const unref = t => { if (t && typeof t.unref === 'function') t.unref(); return t; };

  function sendBack(why) {
    if (!enabled()) return false;
    const w = getWin();
    if (!alive(w)) return false;
    try {
      if (w.isMinimized()) return false;   // déjà réduite (ou rien à faire)
      let keep = '';
      try { keep = keepVisible() || ''; } catch (e) { keep = ''; }
      if (keep) {
        if (!keptVisible) log('Fenêtre : Omni reste affiché (' + keep + ').');
        keptVisible = true;
        return false;
      }
      if (typeof w.setAlwaysOnTop === 'function') w.setAlwaysOnTop(false);
      w.minimize();
      minimizedByUs = true;
      log('Fenêtre : Omni passe au second plan (' + why + ').');
      return true;
    } catch (e) {
      log('Fenêtre : second plan impossible (' + (e && e.message ? e.message : e) + ').');
      return false;
    }
  }

  // Remet la fenêtre devant. Windows refuse parfois qu'un programme « vole » le premier plan : on passe donc un instant
  // « toujours au-dessus », puis on retire ce réglage.
  function front(w, strong) {
    if (w.isMinimized()) w.restore();
    w.show();
    const top = typeof w.setAlwaysOnTop === 'function';
    if (strong && top) w.setAlwaysOnTop(true);
    w.focus();
    if (strong && typeof w.moveTop === 'function') w.moveTop();
    if (strong && top) w.setAlwaysOnTop(false);
    try { afterFront(); } catch (e) { /* sans gravité */ }
  }

  function bringBack(why) {
    const wasByUs = minimizedByUs;
    const kept = keptVisible;
    minimizedByUs = false;
    keptVisible = false;
    if (!enabled()) return false;
    const w = getWin();
    if (!alive(w)) return false;
    // Omni est resté affiché exprès (autre écran) et personne ne l'a réduit depuis : il n'y a rien à ramener, on ne vole pas le focus pour rien.
    try { if (kept && !wasByUs && !w.isMinimized()) { log('Fenêtre : fin de la partie, Omni était resté affiché : rien à faire.'); return false; } } catch (e) { /* on continue */ }
    try {
      front(w, true);
      log('Fenêtre : Omni revient devant (' + (why || 'fin de la partie') + (wasByUs ? '' : ' ; elle n\'avait pas été réduite par Omni') + ').');
    } catch (e) {
      log('Fenêtre : retour au premier plan impossible (' + (e && e.message ? e.message : e) + ').');
      return false;
    }
    // Contrôle : si Windows n'a pas laissé la fenêtre passer devant, on insiste une fois, plus fort.
    clearT(checkTimer);
    checkTimer = unref(setT(() => {
      checkTimer = null;
      const w2 = getWin();
      if (!alive(w2)) return;
      try {
        const ok = typeof w2.isFocused === 'function' ? (w2.isFocused() && !w2.isMinimized()) : true;
        if (ok) return;
        front(w2, true);
        log('Fenêtre : Omni n\'était pas passé devant : nouvel essai.');
        if (activate) askDesktop();
      } catch (e) {
        log('Fenêtre : retour au premier plan impossible (' + (e && e.message ? e.message : e) + ').');
      }
    }, checkMs));
    return true;
  }

  // Demande au bureau (KDE), puis vérifie et le dit dans le journal.
  function askDesktop() {
    Promise.resolve().then(activate).then(done => {
      if (!done) return;
      clearT(checkTimer);
      checkTimer = unref(setT(() => {
        checkTimer = null;
        const w = getWin();
        if (!alive(w)) return;
        try {
          const ok = typeof w.isFocused !== 'function' || (w.isFocused() && !w.isMinimized());
          log(ok ? 'Fenêtre : KDE a mis Omni devant.' : 'Fenêtre : KDE n\'a pas mis Omni devant : clique sur son icône dans la barre des tâches.');
          if (ok) afterFront();
        } catch (e) { /* sans gravité */ }
      }, checkMs));
    }).catch(e => log('Fenêtre : demande à KDE impossible (' + (e && e.message ? e.message : e) + ').'));
  }

  // À appeler quand un jeu vient d'être lancé avec succès (pas pour une installation).
  // info.tracked === false : Omni ne saura pas quand la partie se termine (ni programme ni dossier connus) : il ne se met pas au second plan,
  // car il ne saurait pas revenir.
  function launched(info) {
    if (!enabled()) return;
    if (info && info.tracked === false) { log('Fenêtre : ce jeu n\'est pas suivi (programme et dossier inconnus) : Omni reste où il est.'); return; }
    session = true;
    notedUnknown = false;
    clearT(timer);
    timer = unref(setT(() => { timer = null; sendBack('délai après le lancement'); }, afterMs));
  }

  // À appeler à chaque changement de la liste des parties en cours : [{ id, state: 'starting' | 'running' }].
  function onRunning(list) {
    const cur = Array.isArray(list) ? list : [];
    const running = cur.filter(r => r && r.state === 'running');
    if (running.length) {
      sawRunning = true;
      const fresh = running.some(r => !seen.has(r.id));
      if (fresh) { clearT(timer); timer = null; sendBack('jeu détecté'); }
    }
    seen = new Set(running.map(r => r.id));
    if (!cur.length) {
      if (sawRunning && (session || minimizedByUs)) bringBack('fin de la partie');
      // 0.39.0 : le jeu n'a jamais été reconnu : Omni ne sait pas quand il se termine. On ne le ramène PAS devant (il pourrait recouvrir un jeu en cours),
      // mais le journal le dit clairement pour qu'on puisse comprendre (« Fenêtre : … » + « Temps de jeu : … n'a pas démarré »).
      else if (!sawRunning && minimizedByUs && !notedUnknown) { notedUnknown = true; log('Fenêtre : le jeu n\'a pas été reconnu (voir « Temps de jeu » plus haut) : Omni reste réduit, il ne sait pas quand la partie se termine. Clique sur son icône dans la barre des tâches pour le rouvrir.'); }
      sawRunning = false;
      session = false;
      keptVisible = false;
    }
  }

  // 2.0 : le jeu n'a pas pu démarrer du tout (core/linuxgameout.js) : Omni revient devant, pour que le message se voie.
  function failed() {
    clearT(timer); timer = null;
    session = false;
    notedUnknown = true;
    if (minimizedByUs) bringBack('le jeu n\'a pas démarré');
  }

  function dispose() { clearT(timer); timer = null; clearT(checkTimer); checkTimer = null; }
  function state() { return { minimizedByUs, sawRunning, session, keptVisible }; }
  return { launched, onRunning, sendBack, bringBack, failed, dispose, state };
}

module.exports = { createGameWindow };
