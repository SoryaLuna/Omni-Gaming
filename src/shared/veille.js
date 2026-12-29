(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.OmniVeille = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  // Écran de veille du mode console (1.1.1).
  //
  // Quand on ne touche plus à rien en mode console (ni manette, ni clavier, ni souris), l'écran s'assombrit et montre le logo d'Omni qui respire
  // doucement, avec l'heure et la date. Le tout dérive lentement sur l'écran (il ne reste jamais au même endroit : bon pour les écrans OLED).
  //
  // Règles :
  //  - Réglage « Écran de veille » (Options > Mode console) : jamais, 1, 5, 15 ou 30 minutes. Par défaut : 15 minutes.
  //  - Il ne se lance JAMAIS pendant qu'un jeu tourne, quand la fenêtre n'est pas devant, pendant une transition ou l'écran de bienvenue,
  //    ni sur une page web intégrée (Boutiques, Social, Discord : ces fenêtres natives se posent par-dessus la page et cacheraient l'écran de veille).
  //  - N'importe quel bouton, touche, clic ou vrai mouvement de souris le réveille, et ce premier geste est avalé : il ne valide rien dessous.
  //    Pendant que l'écran de veille est affiché (et un instant après), la manette de la console est « mise de côté » avec la même garde que
  //    la transition entre les modes (classe « mt-busy » : la boucle de la manette consomme alors les boutons sans rien exécuter).
  //  - Mode économie automatique (sur batterie, ou avec « Réduire les animations » / la demande du système) : plus d'étoiles, plus de respiration,
  //    dérive et rotation encore plus lentes.
  //  - Seules les propriétés transform et opacity sont animées (voir veille.css) : aucun flou ni aucune ombre animés.
  //  - Aucun son, aucune écriture, aucun réseau.

  const CHOICES = ['off', '1', '5', '15', '30'];
  const DEFAULT = '15';
  const FULL_VIEWS = ['shops', 'social', 'instant', 'discord'];   // pages web natives posées par-dessus l'interface
  const BLOCKERS = ['game-running', 'win-blur', 'onb-open', 'video-on'];     // classes de <html> qui interdisent le lancement automatique
  const GUARD_MS = 800;       // juste après le lancement : les gestes parasites ne réveillent pas
  const SWALLOW_MS = 600;     // juste après le réveil : le geste qui a réveillé ne doit rien déclencher dessous
  const RELEASE_MS = 450;     // la manette de la console reste « mise de côté » un peu plus longtemps que l'écran de veille
  const FADE_OUT_MS = 500;
  const MOVE_PX = 8;
  const TRAIL = 9;            // petits points de la traînée du satellite (comme les 9 morceaux de la transition)
  const TRAIL_STEP = 3;       // écart entre deux points, en degrés

  const normalize = (v) => (CHOICES.includes(String(v)) ? String(v) : DEFAULT);
  const delayMs = (v) => { const n = Number(normalize(v)); return n > 0 ? n * 60000 : 0; };
  const due = (now, last, ms) => ms > 0 && now - last >= ms;
  const ecoWanted = (o) => !!(o && (o.reduced || o.calm || (o.battery && o.battery.charging === false)));
  const isWebView = (view) => FULL_VIEWS.includes(String(view || ''));
  // Pourquoi le lancement automatique est interdit (vide = permis). `has(classe)` dit si <html> porte la classe.
  function blockedBy(has, o) {
    const x = o || {};
    if (!has('console')) return 'desktop';
    for (const c of BLOCKERS) if (has(c)) return c;
    if (has('mt-busy') && !x.ownBusy) return 'mt-busy';
    if (isWebView(x.view) || x.shopMode) return 'webview';
    if (x.hidden) return 'hidden';
    return '';
  }

  function create(o) {
    const win = o.win, doc = o.doc;
    const html = doc.documentElement;
    const has = (c) => html.classList.contains(c);
    const now = o.now || (() => (win.performance ? win.performance.now() : Date.now()));
    const getPads = o.getPads || (() => { try { return Array.from((win.navigator && win.navigator.getGamepads && win.navigator.getGamepads()) || []); } catch (e) { return []; } });
    const PF = o.padFilter || win.OmniPadFilter || { anyTouched: () => false, createPointerWatch: () => ({ moved: () => true }) };
    const watch = PF.createPointerWatch ? PF.createPointerWatch(4) : { moved: () => true };

    let el = null, timeEl = null, dateEl = null;
    let active = false, manual = false, ownBusy = false, eco = false;
    let last = now(), guardUntil = 0, swallowUntil = 0, timer = 0, hideT = 0, releaseT = 0, minute = -1, lastPt = null, battery = null;

    const choice = () => normalize(o.getChoice ? o.getChoice() : DEFAULT);
    const view = () => (o.getView ? o.getView() : '');
    const reason = () => blockedBy(has, { ownBusy, view: view(), shopMode: !!doc.querySelector('#main.shop-mode'), hidden: !!doc.hidden });
    const padTouched = () => { try { return !!PF.anyTouched(getPads()); } catch (e) { return false; } };
    const locale = () => (o.locale ? o.locale() : 'fr-FR');

    function ecoNow() {
      let reduced = false;
      try { reduced = !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { reduced = false; }
      return ecoWanted({ reduced, calm: has('a11y-calm'), battery });
    }

    // 1.1.2 : le logo de la veille reprend le dessin de la transition entre les modes (anneau dégradé, orbite blanche inclinée) et le
    // satellite tourne autour sans s'arrêter : derrière l'anneau sur la moitié haute, devant sur la moitié basse, un peu plus gros devant.
    // Le mouvement est fait de rotations et d'échelles CSS emboîtées (transform), pour ne pas faire travailler le processeur.
    function buildLogo(mk) {
      const NS = 'http://www.w3.org/2000/svg';
      const sv = (tag, attrs, kids) => {
        const n = doc.createElementNS(NS, tag);
        for (const k of Object.keys(attrs || {})) n.setAttribute(k, attrs[k]);
        for (const c of kids || []) n.appendChild(c);
        return n;
      };
      const art = (kids) => sv('svg', { class: 'vl-art', viewBox: '0 0 200 200', 'aria-hidden': 'true', focusable: 'false' }, kids);
      // demi-orbite : de la pointe droite à la pointe gauche, par le haut (sweep 0) ou par le bas (sweep 1)
      const half = (sweep) => sv('path', { d: sweep ? 'M184 100A84 27 0 0 1 16 100' : 'M184 100A84 27 0 0 0 16 100', transform: 'rotate(-26 100 100)', fill: 'none', stroke: '#fff', 'stroke-opacity': '.55', 'stroke-width': '3.4' });
      const ring = (extra) => sv('circle', Object.assign({ cx: 100, cy: 100, r: 54, fill: 'none', stroke: 'url(#vl-g)' }, extra));
      const stop = (offset, color) => sv('stop', { offset, 'stop-color': color });
      const defs = sv('defs', {}, [sv('linearGradient', { id: 'vl-g', x1: '15%', y1: '15%', x2: '85%', y2: '85%' }, [stop('0', '#00f0ff'), stop('.5', '#3b82f6'), stop('1', '#8b5cf6')])]);

      const wrap = (parent, cls, transform) => { const n = mk('div', cls); if (transform) n.style.transform = transform; parent.appendChild(n); return n; };
      const dot = (parent, cls, size, alpha) => {
        const d = wrap(parent, cls);
        d.style.width = d.style.height = size.toFixed(2) + '%';
        d.style.left = d.style.top = (50 - size / 2).toFixed(2) + '%';
        if (alpha != null) d.style.opacity = alpha.toFixed(2);
      };
      const satellite = (side) => {
        const layer = mk('div', 'vl-side vl-' + side);
        const spin = wrap(wrap(wrap(layer, 'vl-tilt'), 'vl-squash'), 'vl-spin');
        // la traînée d'abord (sous le satellite), puis le satellite
        for (let i = TRAIL; i >= 0; i--) {
          const lag = i * TRAIL_STEP;
          const back = wrap(wrap(spin, 'vl-part' + (i ? ' vl-tail' : ''), 'rotate(' + (-lag) + 'deg)'), 'vl-arm');
          const round = wrap(wrap(wrap(back, 'vl-fix', 'rotate(' + lag + 'deg)'), 'vl-unspin'), 'vl-unsquash');
          if (i) dot(round, 'vl-trail', 4.4 * (1 - 0.6 * i / (TRAIL + 1)), 0.95 * Math.pow(1 - i / (TRAIL + 1), 1.1));
          else dot(wrap(round, 'vl-depth'), 'vl-sat', 17);
        }
        return layer;
      };

      const logo = mk('div', 'vl-logo');
      logo.appendChild(art([half(0)]));                       // moitié haute de l'orbite (derrière)
      logo.appendChild(satellite('back'));
      logo.appendChild(art([defs, ring({ 'stroke-width': 26, opacity: '.16' }), ring({ 'stroke-width': 13 }), half(1)]));
      logo.appendChild(satellite('front'));
      return logo;
    }

    function mount() {
      if (el) return;
      const mk = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
      el = mk('div', 'vl');
      el.id = 'veille';
      el.hidden = true;
      el.setAttribute('aria-hidden', 'true');
      const stars = mk('div', 'vl-stars');
      for (let i = 0; i < 28; i++) {
        const s = mk('span', 'vl-star');
        s.style.left = (Math.random() * 100).toFixed(1) + '%';
        s.style.top = (Math.random() * 100).toFixed(1) + '%';
        s.style.animationDelay = (-Math.random() * 7).toFixed(2) + 's';
        s.style.animationDuration = (5 + Math.random() * 5).toFixed(1) + 's';
        stars.appendChild(s);
      }
      const dx = mk('div', 'vl-dx'), dy = mk('div', 'vl-dy'), stage = mk('div', 'vl-stage');
      const logo = buildLogo(mk);
      const clock = mk('div', 'vl-clock');
      timeEl = mk('div', 'vl-time', '--:--');
      dateEl = mk('div', 'vl-date');
      clock.appendChild(timeEl); clock.appendChild(dateEl);
      stage.appendChild(mk('div', 'vl-aura')); stage.appendChild(logo); stage.appendChild(clock);
      dy.appendChild(stage); dx.appendChild(dy);
      el.appendChild(stars); el.appendChild(dx);
      el.appendChild(mk('p', 'vl-hint', 'Appuie sur un bouton ou une touche pour reprendre'));
      doc.body.appendChild(el);
    }

    function clock(force) {
      if (!timeEl) return;
      const d = new Date();
      const key = d.getHours() * 60 + d.getMinutes();
      if (!force && key === minute) return;
      minute = key;
      try {
        timeEl.textContent = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
        dateEl.textContent = d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
      } catch (e) { timeEl.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
    }

    function start(isManual) {
      if (active) return false;
      mount();
      clearTimeout(hideT); clearTimeout(releaseT);
      active = true; manual = !!isManual;
      guardUntil = now() + GUARD_MS; lastPt = null;
      eco = ecoNow();
      el.classList.toggle('vl-eco', eco);
      if (!has('mt-busy')) { html.classList.add('mt-busy'); ownBusy = true; }
      clock(true);
      el.hidden = false;
      const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : (f) => setTimeout(f, 16);
      raf(() => raf(() => { if (active) el.classList.add('on'); }));
      if (o.onChange) o.onChange(true);
      schedule();
      return true;
    }

    function stop() {
      if (!active) return false;
      active = false; manual = false;
      last = now(); swallowUntil = last + SWALLOW_MS;
      el.classList.remove('on');
      hideT = setTimeout(() => { if (!active && el) el.hidden = true; }, FADE_OUT_MS);
      releaseT = setTimeout(() => { if (!active && ownBusy) { html.classList.remove('mt-busy'); ownBusy = false; } }, RELEASE_MS);
      if (o.onChange) o.onChange(false);
      schedule();
      return true;
    }

    function loop() {
      timer = 0;
      const t = now();
      if (active) {
        // Une page web native, un jeu, une fenêtre pas devant… : l'écran de veille n'a plus rien à faire là (sauf l'aperçu demandé dans les Options).
        const why = reason();
        if (!manual && why && why !== 'mt-busy') stop();
        else if (t >= guardUntil && padTouched()) stop();
        else clock(false);
      } else if (delayMs(choice()) > 0 && !reason()) {
        if (padTouched()) last = t;
        if (due(t, last, delayMs(choice()))) start(false);
      } else last = t;   // jeu en cours, bureau, réglage « Jamais » : le temps ne compte pas
      schedule();
    }
    function schedule() {
      clearTimeout(timer);
      let ms = 1500;
      if (active) ms = eco ? 400 : 200;
      else if (delayMs(choice()) > 0 && has('console') && !reason()) ms = 150;
      timer = setTimeout(loop, ms);
    }

    // Gestes : avalés pendant l'écran de veille et un instant après ; sinon ils remettent le compteur à zéro.
    function block(e, cancel) { try { e.stopImmediatePropagation(); if (cancel && e.cancelable) e.preventDefault(); } catch (err) { /* rien */ } }
    function onKey(e) {
      const t = now();
      if (!active) { if (t < swallowUntil) block(e, true); else last = t; return; }
      block(e, true);
      if (t >= guardUntil && e.type !== 'keyup') stop();
    }
    function onPress(e) {   // clic, doigt (non annulable : touchstart passif)
      const t = now();
      const cancel = e.type !== 'touchstart' && e.type !== 'touchend';
      if (!active) { if (t < swallowUntil) block(e, cancel); else last = t; return; }
      block(e, cancel);
      if (t >= guardUntil && /^(pointerdown|mousedown|touchstart)$/.test(e.type)) stop();
    }
    function onMove(e) {
      const t = now();
      if (!active) { if (t < swallowUntil) { block(e, false); return; } if (watch.moved(e.screenX, e.screenY)) last = t; return; }
      block(e, false);
      if (t < guardUntil) return;
      if (lastPt === null) { lastPt = [e.clientX, e.clientY]; return; }
      if (Math.hypot(e.clientX - lastPt[0], e.clientY - lastPt[1]) >= MOVE_PX) stop();
    }
    function onWheel(e) {
      const t = now();
      if (!active) { if (t < swallowUntil) block(e, false); else last = t; return; }
      block(e, false);
      if (t >= guardUntil) stop();
    }
    ['keydown', 'keyup'].forEach((n) => win.addEventListener(n, onKey, true));
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'].forEach((n) => win.addEventListener(n, onPress, true));
    ['touchstart', 'touchend'].forEach((n) => win.addEventListener(n, onPress, { capture: true, passive: true }));
    win.addEventListener('pointermove', onMove, { capture: true, passive: true });
    win.addEventListener('wheel', onWheel, { capture: true, passive: true });

    try {
      if (win.navigator && win.navigator.getBattery) win.navigator.getBattery().then((b) => {
        battery = b;
        b.addEventListener('chargingchange', () => { if (active) { eco = ecoNow(); el.classList.toggle('vl-eco', eco); } });
      }).catch(() => { battery = null; });
    } catch (e) { battery = null; }

    schedule();
    return {
      preview: () => start(true),
      stop,
      // 1.1.2 : une activité que la page ne voit pas (dans le cadre de la « Roue des choix ») : remet le compteur à zéro, ferme la veille.
      poke: () => { if (!active) last = now(); else if (now() >= guardUntil) stop(); },
      isActive: () => active,
      isEco: () => eco,
      why: reason,
      element: () => el,
      destroy() {
        clearTimeout(timer); clearTimeout(hideT); clearTimeout(releaseT);
        stop();
        if (ownBusy) { html.classList.remove('mt-busy'); ownBusy = false; }
        ['keydown', 'keyup'].forEach((n) => win.removeEventListener(n, onKey, true));
        ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'].forEach((n) => win.removeEventListener(n, onPress, true));
        ['touchstart', 'touchend'].forEach((n) => win.removeEventListener(n, onPress, true));
        win.removeEventListener('pointermove', onMove, true);
        win.removeEventListener('wheel', onWheel, true);
        if (el && el.parentNode) el.parentNode.removeChild(el);
        el = null;
      }
    };
  }

  const api = { CHOICES, DEFAULT, FULL_VIEWS, BLOCKERS, normalize, delayMs, due, ecoWanted, isWebView, blockedBy, create, preview: () => false, stop: () => false, isActive: () => false, ctl: null };

  // Dans la page : l'écran de veille démarre tout seul. Le réglage est relu à chaque passage (pas besoin de le prévenir quand on le change).
  if (root && root.document && root.document.documentElement && !root.__omniNoVeille) {
    const app = () => root.LudoApp;
    const ctl = create({
      win: root, doc: root.document,
      getChoice: () => { const a = app(); return a && a.S && a.S.settings ? a.S.settings.consoleSaver : DEFAULT; },
      getView: () => { const a = app(); return a && a.S ? a.S.view : ''; },
      locale: () => (root.OmniI18n && root.OmniI18n.locale ? root.OmniI18n.locale() : 'fr-FR')
    });
    api.ctl = ctl;
    api.preview = ctl.preview; api.stop = ctl.stop; api.isActive = ctl.isActive;
  }
  return api;
});
