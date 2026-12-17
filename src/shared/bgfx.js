/* Particules du fond du mode console (0.40 ; 1.0 : réglage « Particules et lumière du fond », activé par défaut, sur tous les écrans de la console).
   De petites particules lumineuses qui montent doucement derrière l'interface, dessinées sur un petit canevas (la moitié de la taille de l'écran,
   étiré par le navigateur : les points sont flous, donc cela ne se voit pas et ça coûte quatre fois moins de mémoire).
   Le zoom très lent de l'image, lui, est fait en CSS (ps5.css, classe « ui-fx »).
   Règles : rien ne tourne tant que le réglage est coupé ; tout s'arrête dès que la fenêtre est cachée, que les animations sont réduites,
   que la transition de mode joue, qu'un jeu tourne, que la fenêtre n'a plus le focus ou que l'écran de bienvenue est ouvert. Aucun accès réseau, aucune donnée lue.
   Module « UMD » : testé sous Node, utilisé tel quel dans la page. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OmniBgFx = api;
  if (typeof document !== 'undefined' && typeof window !== 'undefined' && !root.__OMNI_NO_AUTOSTART) {
    const start = () => { try { api.create({ document, window }).sync(); } catch (e) { /* les effets sont facultatifs : jamais d'erreur visible */ } };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const COUNT = 36;          // nombre de particules
  const FRAME_MS = 1000 / 30;   // 30 images par seconde suffisent pour un mouvement aussi lent
  const SCALE = 0.5;         // le canevas fait la moitié de la fenêtre

  // Générateur pseudo-aléatoire simple et reproductible (pour les tests) ; en usage normal on lui donne Math.random.
  function makeParticles(n, w, h, rnd) {
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push({
        x: rnd() * w, y: rnd() * h,
        r: 0.8 + rnd() * 2.2,                       // rayon (px du petit canevas)
        vy: -(4 + rnd() * 9),                       // monte lentement (px par seconde)
        vx: (rnd() - 0.5) * 4,                      // dérive légère
        a: 0.12 + rnd() * 0.28,                     // opacité maximale
        ph: rnd() * Math.PI * 2, sp: 0.4 + rnd() * 0.8   // phase et vitesse du scintillement
      });
    }
    return out;
  }

  // Avance d'un pas de dt secondes ; une particule qui sort par le haut revient par le bas.
  function step(parts, dt, w, h) {
    for (const p of parts) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.ph += p.sp * dt;
      if (p.y < -6) { p.y = h + 6; p.x = (p.x * 7.13 + 13) % Math.max(1, w); }
      if (p.x < -6) p.x = w + 6; else if (p.x > w + 6) p.x = -6;
    }
    return parts;
  }

  // Opacité d'une particule à cet instant (elle respire doucement).
  function alphaOf(p) { return p.a * (0.55 + 0.45 * Math.sin(p.ph)); }

  function create(env) {
    const doc = env.document, win = env.window;
    const root = doc.documentElement;
    const raf = env.requestAnimationFrame || ((f) => win.requestAnimationFrame(f));
    const caf = env.cancelAnimationFrame || ((i) => win.cancelAnimationFrame(i));
    const rnd = env.random || Math.random;
    let canvas = null, ctx = null, id = 0, last = 0, parts = [], w = 0, h = 0, wired = false;

    const has = (c) => root.classList.contains(c);
    const calm = () => has('a11y-calm') || !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    function wanted() {
      return has('console') && has('ui-fx') && !has('mt-busy') && !has('game-running') && !has('win-blur') && !has('onb-open') && !calm() && !doc.hidden;
    }

    function ensureCanvas() {
      if (canvas) return true;
      canvas = doc.createElement('canvas');
      canvas.id = 'c-fx';
      canvas.setAttribute('aria-hidden', 'true');
      const bg = doc.getElementById('c-bg');
      if (bg && bg.parentNode) bg.parentNode.insertBefore(canvas, bg.nextSibling); else doc.body.appendChild(canvas);
      ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx) { canvas.remove(); canvas = null; return false; }
      resize();
      return true;
    }
    function resize() {
      if (!canvas) return;
      w = Math.max(80, Math.round((win.innerWidth || 1280) * SCALE));
      h = Math.max(45, Math.round((win.innerHeight || 720) * SCALE));
      canvas.width = w; canvas.height = h;
      parts = makeParticles(COUNT, w, h, rnd);
    }
    function frame(now) {
      id = 0;
      if (!wanted() || !canvas) return;
      id = raf(frame);
      if (now - last < FRAME_MS) return;
      const dt = Math.min(0.1, last ? (now - last) / 1000 : FRAME_MS / 1000);
      last = now;
      step(parts, dt, w, h);
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        ctx.globalAlpha = alphaOf(p);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    function stop() {
      if (id) { caf(id); id = 0; }
      last = 0;
    }
    // Remet tout d'équerre selon l'état de la page : démarre, arrête, ou retire le canevas (plus aucune mémoire gardée quand c'est coupé).
    function sync() {
      if (!wired) {
        wired = true;
        if (typeof MutationObserver !== 'undefined') new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['class'] });
        doc.addEventListener('visibilitychange', sync);
        win.addEventListener('resize', () => { if (canvas) resize(); });
      }
      if (!has('ui-fx') || !has('console')) { stop(); if (canvas) { canvas.remove(); canvas = null; ctx = null; parts = []; } return; }
      if (!wanted()) { stop(); if (ctx) ctx.clearRect(0, 0, w, h); return; }
      if (!ensureCanvas()) return;
      if (!id) id = raf(frame);
    }
    return { sync, stop, wanted, step: (dt) => step(parts, dt, w, h), particles: () => parts, canvas: () => canvas };
  }

  return { create, makeParticles, step, alphaOf, COUNT, FRAME_MS, SCALE };
});
