// « Roue des choix » (1.1.2), côté Omni : le cadre qui contient la roue, ses demandes (enregistrer, copier, retour), le thème,
// les icônes de la manette, et la manette en mode bureau (en mode console, console.js lui transmet les boutons).
// La roue est une page à part (omni-roue://) : elle ne peut rien faire d'autre que les demandes listées ici.
(function () {
  'use strict';
  const PAGE = 'omni-roue://app/renderer/roue/roue.html';
  const BUTTONS = { 0: 'ok', 1: 'back', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 9: 'menu', 11: 'cursor', 12: 'up', 13: 'down', 14: 'left', 15: 'right', 17: 'touch' };
  const A = () => window.LudoApp;
  let cursor = false;   // 1.1.4 : curseur à la manette affiché dans la roue
  let typing = false;   // 1.1.7 : clavier à l'écran de la roue ouvert
  let frame = null, box = null, ready = false, raf = 0, failT = 0, themeT = 0, watcher = null, held = {}, guard = null;
  let came = false;   // 1.3.4 : on revient d'un booster : la sélection reprend le bouton de la collection
  let wanted = false, pack = false;   // 1.3.4 : booster de la collection (demandé / affiché) : la page de la roue ne montre que lui

  function send(msg) {
    if (!frame || !ready || !frame.contentWindow) return false;
    frame.contentWindow.postMessage(Object.assign({ omniRoue: 1 }, msg), 'omni-roue://app');   // 1.1.10 (audit S4) : à la roue seulement
    return true;
  }

  // ---------- couleurs et icônes d'Omni ----------
  function colorOf(name) {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;color:var(' + name + ')';
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  }
  function isLight(color) {
    const m = String(color).match(/\d+(\.\d+)?/g);
    if (!m || m.length < 3) return false;
    const k = /^color\(/.test(color) ? 255 : 1;
    return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) * k > 140;
  }
  function theme() {
    const v = {
      bg: colorOf('--bg'), surface: colorOf('--surface'), surface2: colorOf('--surface2'), border: colorOf('--border'),
      text: colorOf('--text'), muted: colorOf('--muted'), accent: colorOf('--accent'), onAccent: colorOf('--on-accent')
    };
    v.light = isLight(v.bg);
    return v;
  }
  function glyphs() {
    const G = window.OmniGlyphs, hooks = A().hooks;
    if (!G) return null;
    const family = hooks.padFamily ? hooks.padFamily() : 'xbox';
    const out = {};
    for (const k of ['ok', 'back', 'x', 'y', 'lt', 'lbrb']) out[k] = { l: G.label(family, k), c: G.color(family, k) };
    return out;
  }

  // ---------- demandes de la roue ----------
  function activity() {
    A().S.lastInput = Date.now();
    const v = window.OmniVeille;
    if (v && v.ctl && v.ctl.poke) v.ctl.poke();   // la frappe et la souris restent dans le cadre : l'écran de veille doit le savoir
  }
  function exit() {
    const hooks = A().hooks;
    if (A().S.console && hooks.sound) hooks.sound('back');
    came = pack;
    A().showView(pack ? (A().S.console ? 'foryou' : 'cartes') : 'what');   // 1.3.4 : un booster de la collection ramène à la collection
  }
  window.addEventListener('message', (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    const m = e.data;
    if (!m || m.omniRoue !== 1) return;
    if (m.t === 'ready') {
      ready = true;
      clearTimeout(failT);
      box.classList.remove('failed');
      send({ t: 'theme', vars: theme() });
      send({ t: 'glyphs', glyphs: glyphs() });
      focus();
      return;
    }
    if (m.t === 'exit') { exit(); return; }
    if (m.t === 'cursor') { cursor = m.on === true; return; }
    if (m.t === 'kb') { typing = m.on === true; return; }
    if (m.t === 'activity') { activity(); return; }
    const reply = (result) => send({ t: 'reply', id: m.id, result });
    let job = null;
    if (m.t === 'write') job = () => A().call('roueWrite', m.folder, m.name, m.content);
    else if (m.t === 'open') job = () => A().call('roueOpen', m.folder);
    else if (m.t === 'list') job = () => A().call('roueList');
    else if (m.t === 'read') job = () => A().call('roueRead', m.folder, m.name);
    else if (m.t === 'cards') job = () => A().call('roueCards', m.names);
    else if (m.t === 'boosterOpen') job = () => A().call('boosterOpen');
    else if (m.t === 'library') job = () => A().call('roueLibrary');
    else if (m.t === 'clipboard') job = () => (m.kind === 'text' ? A().call('copyText', String(m.data)) : A().call('roueImage', m.data));
    if (job) Promise.resolve().then(job).then(reply, () => reply({ ok: false }));
  });

  function focus() {
    if (!frame) return;
    frame.focus({ preventScroll: true });
    send({ t: 'focus' });
  }
  // 1.1.7 : avant un bouton de manette, la sélection du clavier retourne dans la roue (un clic à côté la laissait chez Omni,
  // et plus rien ne se voyait bouger).
  function grab() {
    if (frame && document.activeElement !== frame && document.hasFocus()) frame.focus({ preventScroll: true });
  }
  // Le vrai clavier pendant que le clavier à l'écran est ouvert, alors que la sélection est restée chez Omni : on transmet.
  window.addEventListener('keydown', (e) => {
    if (!frame || !ready || !typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = document.activeElement;
    if (a && a !== document.body && a !== frame) return;   // un menu ou une case d'Omni est utilisé : on ne prend rien
    if (!(e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    frame.focus({ preventScroll: true });
    send({ t: 'type', key: e.key, shift: e.shiftKey });
  }, true);

  // ---------- manette en mode bureau ----------
  function readPads() {
    const down = {};
    const PF = window.OmniPadFilter;
    let pads = [];
    try { pads = Array.from(navigator.getGamepads ? navigator.getGamepads() : []); } catch (e) { pads = []; }
    for (const p of pads) {
      if (!p || !p.connected || (PF && !PF.isGamepad(p))) continue;
      for (const i of Object.keys(BUTTONS)) if (p.buttons[i] && p.buttons[i].pressed) down[BUTTONS[i]] = true;
      let x = p.axes[0] || 0, y = p.axes[1] || 0;
      if (cursor) {   // 1.1.8 : curseur affiché, le stick le déplace (la croix reprend la navigation)
        const P = window.OmniPointer, v = P && P.velocity(x, y, window.innerWidth);
        if (v && (v.x || v.y)) send({ t: 'move', x: v.x / 60, y: v.y / 60 });
        x = 0; y = 0;
      }
      if (x < -0.55) down.left = true; else if (x > 0.55) down.right = true;
      if (y < -0.55) down.up = true; else if (y > 0.55) down.down = true;
    }
    return down;
  }
  function loop() {
    raf = 0;
    if (!frame) return;
    const S = A().S;
    if (!S.console) {
      const now = performance.now();
      let off = S.winFocused === false || !!document.querySelector('#modal-root .modal');
      if (guard) { guard.setRunning(S.running, now); guard.setFocus(S.winFocused !== false, now); off = off || guard.suspended(now); }
      const down = readPads();
      for (const k of Object.keys(down)) {
        const st = held[k];
        if (!st) { held[k] = { t: off ? Infinity : now, last: now }; if (!off) { grab(); if (send({ t: 'pad', k })) S.lastInput = Date.now(); } }
        else if (/^(up|down|left|right)$/.test(k) && !off && now - st.t > 420 && now - st.last > 120) { st.last = now; send({ t: 'pad', k }); }
      }
      for (const k of Object.keys(held)) if (!down[k]) delete held[k];
    }
    raf = requestAnimationFrame(loop);
  }

  // ---------- ouverture et fermeture ----------
  function close() {
    cursor = false;
    typing = false;
    if (!frame) return;
    send({ t: 'leaving' });
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(failT); clearTimeout(themeT);
    if (watcher) watcher.disconnect();
    watcher = null; frame = null; box = null; ready = false; pack = false;
  }

  function build(main) {
    close();
    pack = wanted; wanted = false;
    const S = A().S, h = A().h;
    box = h('section', { class: 'roue-host', id: 'roue-host', 'aria-label': 'Roue des choix' },
      h('div', { class: 'roue-fail' },
        h('p', null, 'La roue n\'a pas pu s\'ouvrir. Ferme puis relance Omni.'),
        h('button', { type: 'button', class: 'btn', onclick: exit }, 'Retour')));
    frame = document.createElement('iframe');
    frame.className = 'roue-frame';
    frame.id = 'roue-frame';
    frame.title = 'Roue des choix';
    frame.setAttribute('allow', 'autoplay');
    const lang = S.settings && S.settings.lang === 'en-US' ? 'en-US' : 'fr';
    frame.src = (window.__roueBase || PAGE) + '?mode=' + (S.console ? 'console' : 'desktop') + '&lang=' + lang + (pack ? '&booster=1' : '');
    box.appendChild(frame);
    main.appendChild(box);
    watcher = new MutationObserver(() => {
      clearTimeout(themeT);
      themeT = setTimeout(() => send({ t: 'theme', vars: theme() }), 80);
    });
    for (const el of [document.documentElement, document.body]) watcher.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    failT = setTimeout(() => { if (!ready && box) box.classList.add('failed'); }, 10000);
    guard = window.OmniInputGuard ? window.OmniInputGuard.createGuard() : null;
    held = {};
    for (const k of Object.keys(readPads())) held[k] = { t: Infinity, last: Infinity };   // le bouton qui vient d'ouvrir la page ne compte pas
    raf = requestAnimationFrame(loop);
  }

  window.OmniRoueHost = {
    // 1.3.4 : « Ouvrir un booster » depuis la collection de cartes.
    openBooster: () => { wanted = true; A().showView('roue'); },
    inBooster: () => wanted || pack,
    cameBack: () => { const c = came; came = false; return c; },
    build,
    close,
    focus,
    pad: (k) => { grab(); return send({ t: 'pad', k }); },
    move: (x, y) => send({ t: 'move', x, y }),
    touch: (x, y) => send({ t: 'touch', x, y }),
    cursorOn: () => cursor,
    isReady: () => ready
  };
})();
