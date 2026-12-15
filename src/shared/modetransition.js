'use strict';
// 0.40 : la transition entre le mode bureau et le mode console (réglable dans Options > Mode console).
// Adaptée de la maquette « preview-transition » : le logo d'Omni se trace (anneau, orbite, satellite), un halo et une onde de choc
// marquent le « verrouillage », et une courte signature sonore accompagne le tout (fabriquée par le navigateur, aucun fichier audio).
//
// Principe : tout est une FONCTION PURE DU TEMPS (values(T)) : aucune discontinuité, même si des images sont perdues.
//   T va de 0 à 3 « secondes virtuelles » : 0 → 0,5 le voile se ferme (la scène est cachée) ; 0,5 → 2,35 la signature Omni ;
//   2,35 → 3 le voile s'ouvre sur le nouveau mode. En mode « Rapide » (1,2 s) le même film est simplement joué plus vite.
// Le vrai changement de mode (plein écran, disposition) se fait pendant que le voile est fermé : run.covered, puis run.hold(promesse)
// garde le logo à l'écran tant que ce changement n'est pas terminé.
// Module sans dépendance (testé par Node) : chargé par la page.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniModeTransition = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const LOCK_T = 2.0;       // instant où le logo est verrouillé (la note de verrouillage)
  const COVER_T = 0.5;      // le voile est complètement fermé
  const OPEN_T = 2.35;      // le voile commence à s'ouvrir
  const HOLD_T = 2.3;       // la scène attend ici tant que le changement de mode n'est pas fini
  const END_T = 3;
  const SPEEDS = { standard: 3000, fast: 1200 };
  const SKIP_RATE = 14;     // « passer » : le film restant est joué 14 fois plus vite (pas de coupure sèche)
  const SKIP_GRACE_MS = 200;
  const HOLD_FAILSAFE_MS = 6000;

  const c01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  const seg = (t, a, b) => c01((t - a) / (b - a));
  const E = {
    oc: t => 1 - Math.pow(1 - t, 3),
    ioc: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    ios: t => 0.5 - 0.5 * Math.cos(Math.PI * t)
  };

  // Géométrie du logo « Anneau » (viewBox 200 : la même que le logo principal des fichiers assets/logo).
  const CX = 100, RING_R = 54, RX = 84, RY = 27, TILT = -26;
  const SAT_REST = 0;        // au repos, le satellite est au bout (à droite) de l'orbite
  const TURNS = 2;           // tours complets du satellite autour du logo avant de se poser
  const TAIL_N = 9;          // la petite traînée du satellite : 9 petits morceaux d'arc de plus en plus fins et pâles
  const LAG = 0.12;          // la barre blanche commence à apparaître un peu APRÈS le départ du satellite (elle ne colle plus à lui : on ne dirait plus un crayon)
  const TWO_PI = Math.PI * 2;

  // Points de l'ellipse de l'angle a à l'angle b (repère de l'orbite). n = nombre de segments.
  function arcPath(a, b, n) {
    const N = n || 10;
    let d = '';
    for (let i = 0; i <= N; i++) {
      const x = a + (b - a) * i / N;
      d += (i ? 'L' : 'M') + (CX + RX * Math.cos(x)).toFixed(1) + ' ' + (CX + RY * Math.sin(x)).toFixed(1);
    }
    return d;
  }

  // Toutes les valeurs visuelles à l'instant T (0..3). M = 0 : aucun mouvement d'échelle ni de rotation (fondus seulement).
  // L'orbite garde son inclinaison normale pendant tout le film (0.40.1 : elle ne se redresse plus) : le satellite reste sur son axe de rotation.
// Le satellite part du bout de l'orbite et tourne TURNS fois autour du logo, comme la Lune autour de la Terre (il passe devant puis derrière
  // l'anneau, un peu plus gros devant, plus petit derrière), puis se pose. Une petite traînée pâle le suit (effet visuel seulement).
  // La barre blanche de l'orbite n'existe pas au départ : elle apparaît peu à peu tout au long de ses tours et elle est complète exactement
  // quand le satellite se pose à sa place (orbitReveal 0 → 1) ; elle n'est donc pas dessinée « au crayon » par le satellite.
  function values(T, M) {
    const m = M === 0 ? 0 : 1;
    const s = (a, b) => seg(T, a, b);
    const out = 1 - E.ioc(s(2.35, 3));
    const ex = 1 - Math.pow(1 - s(0.5, 1.4), 5);
    const k = s(0.65, 2);
    const f = E.ios(k);                                          // avancement du satellite : départ doux, vitesse maximale au milieu, arrêt doux
    const sp = Math.sin(Math.PI * k) * m;                        // vitesse relative : sert à allonger la traînée
    const th = SAT_REST - TURNS * TWO_PI * m * (1 - f);           // pose exacte du logo à LOCK_T
    const reveal = m ? c01((TURNS * f - LAG) / (TURNS - LAG)) : 1;   // part de la barre déjà apparue (1 = ellipse complète, au moment où le satellite se pose)
    const dth = 0.02 + 0.05 * sp;                                    // longueur d'un morceau de traînée (rad) : de 0,2 à 0,65 rad en tout selon la vitesse
    const sk = s(2, 2.7);
    const a = E.oc(s(0.8, 1.5)), b = E.oc(s(1.05, 1.75));
    const draw = 100 * (1 - E.ioc(s(0.55, 1.45)));
    return {
      bd: E.ios(s(0, 0.5)) * (1 - E.ioc(s(2.4, 3))),
      logoOpacity: E.oc(s(0.5, 1.1)) * out,
      logoScale: 1 - 0.1 * m * (1 - ex),
      haloOpacity: 0.9 * E.oc(s(0.5, 1.5)) * out,
      haloScale: 0.82 + 0.2 * E.oc(s(0.5, 2.4)) + 0.1 * m * Math.sin(Math.PI * s(2.2, 2.9)),
      stageScale: 1 + m * (-0.03 * (1 - s(0.5, 2.2)) + 0.035 * Math.sin(Math.PI * s(2.2, 2.65)) + 0.05 * Math.pow(s(2.3, 3), 2)),
      ringDash: draw,
      glowOpacity: 0.16 + 0.4 * Math.sin(Math.PI * s(2, 2.4)),
      orbitOpacity: m ? 1 : E.oc(s(0.9, 1.5)),                 // mouvement réduit : la barre apparaît en fondu, sans être tracée
      orbitReveal: reveal,
      orbitPath: reveal > 0 && reveal < 1 ? arcPath(0, reveal * TWO_PI, Math.max(2, Math.ceil(reveal * 72))) : '',
      orbitTilt: TILT,                                       // 0.40.1 : l'orbite reste sur son axe (plus de balancement de 70° au départ) : seul le satellite tourne dessus
      satAngle: th,
      satFront: Math.sin(th) >= 0,
      satX: CX + RX * Math.cos(th),
      satY: CX + RY * Math.sin(th),
      satOpacity: m ? E.oc(s(0.6, 0.85)) : E.oc(s(0.9, 1.5)),
      satScale: m ? (0.45 + 0.55 * E.oc(s(0.6, 0.95))) * (1 + 0.16 * Math.sin(th)) : 1,   // plus gros devant l'anneau, plus petit derrière
      tail: Array.from({ length: TAIL_N }, (_, i) => (m && sp > 0.02 ? arcPath(th - (i + 1) * dth, th - i * dth, 2) : '')),
      shockOpacity: 0.5 * Math.pow(1 - sk, 2) * c01(sk / 0.1),   // apparition en 70 ms (la maquette la faisait surgir d'un coup)
      shockScale: 1 + (0.25 + 1.2 * E.oc(sk)) * m,
      ttlOpacity: a * out, ttlY: (1 - a) * 10,
      bdgOpacity: b * out, bdgY: (1 - b) * 8
    };
  }

  // ---------- Son : la signature de 3 s ----------

  const VOLUME = { off: 0, low: 0.14, medium: 0.32, high: 0.58 };
  const DEFAULT_LEVEL = 'medium';
  const levelGain = lv => (Object.prototype.hasOwnProperty.call(VOLUME, lv) ? VOLUME[lv] : VOLUME[DEFAULT_LEVEL]);

  // opts : { AudioContext, getLevel: () => 'off' | 'low' | 'medium' | 'high', random?: () => number }
  function createAudio(opts) {
    const o = opts || {};
    const rnd = o.random || Math.random;
    let ctx = null, out = null, ir = null, noise = null, master = null, nodes = [], broken = false;

    function prewarm() {
      if (broken) return false;
      if (!ctx) {
        const A = o.AudioContext;
        if (typeof A !== 'function') { broken = true; return false; }
        try {
          const c = ctx = new A({ latencyHint: 'interactive' });
          out = c.createGain();
          const lim = c.createDynamicsCompressor();    // limiteur : pas de saturation au volume « Fort »
          lim.threshold.value = -10; lim.knee.value = 8; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.2;
          out.connect(lim); lim.connect(c.destination);
          const n = Math.floor(c.sampleRate * 2.2);
          ir = c.createBuffer(2, n, c.sampleRate);      // réverbération « salon » stéréo
          for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
          const l = Math.floor(c.sampleRate * 2);
          noise = c.createBuffer(1, l, c.sampleRate);
          const nd = noise.getChannelData(0); for (let i = 0; i < l; i++) nd[i] = rnd() * 2 - 1;
        } catch (e) { broken = true; ctx = null; return false; }
      }
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') { try { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* pas de périphérique audio */ } }
      return true;
    }

    function stop() {
      if (!ctx || !master) return;
      const m = master, ns = nodes, t = ctx.currentTime;
      master = null; nodes = [];
      try { m.gain.cancelScheduledValues(t); m.gain.setValueAtTime(Math.max(m.gain.value, 0.0001), t); m.gain.exponentialRampToValueAtTime(0.0001, t + 0.05); } catch (e) { /* sans gravité */ }
      setTimeout(() => ns.forEach(n => { try { if (n.stop) n.stop(); n.disconnect(); } catch (e) { /* déjà arrêté */ } }), 100);
    }

    // dir : 'console' (montée) ou 'desktop' (descente) ; dur : durée en secondes. Renvoie true si un son a été lancé.
    function play(dir, dur) {
      stop();
      const g = levelGain(typeof o.getLevel === 'function' ? o.getLevel() : DEFAULT_LEVEL);
      if (g <= 0 || !(dur > 0) || !prewarm()) return false;
      const c = ctx, K = dur / 3, t0 = c.currentTime + 0.03, at = x => t0 + x * K, lock = at(LOCK_T), end = t0 + dur, up = dir !== 'desktop';
      const R = (x, y) => (up ? [x, y] : [y, x]);

      const m = master = c.createGain();
      m.gain.setValueAtTime(0.0001, t0); m.gain.linearRampToValueAtTime(g, t0 + 0.15 * K + 0.05);
      m.gain.setValueAtTime(g, end - 0.4 * K); m.gain.exponentialRampToValueAtTime(0.0001, end);
      const v = c.createConvolver(), w = c.createGain(); v.buffer = ir; w.gain.value = up ? 0.4 : 0.3;
      m.connect(out); m.connect(v); v.connect(w); w.connect(out); nodes.push(m, v, w);

      // voix : glissando f0 -> f1, enveloppe montée au pic puis décroissance jusqu'à tEnd, filtre passe-bas facultatif
      const V = (type, f0, f1, a, b, pk, pkT, tEnd, op) => {
        const x = op || {};
        const os = c.createOscillator(), gn = c.createGain();
        os.type = type; os.frequency.setValueAtTime(f0, a); if (f1 !== f0) os.frequency.exponentialRampToValueAtTime(f1, b);
        if (x.det) os.detune.value = x.det;
        gn.gain.setValueAtTime(0.0001, a); gn.gain.linearRampToValueAtTime(pk, pkT); gn.gain.exponentialRampToValueAtTime(0.0001, tEnd);
        let n = os;
        if (x.cut) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.9; f.frequency.setValueAtTime(x.cut[0], a); f.frequency.exponentialRampToValueAtTime(x.cut[1], x.cut[2]); os.connect(f); n = f; nodes.push(f); }
        n.connect(gn); gn.connect(m); os.start(a); os.stop(end + 0.1); nodes.push(os, gn);
      };

      // 1. Nappe : le gain monte jusqu'au verrouillage puis décroît
      const [s0, s1] = R(65.41, 98), [p0, p1] = R(130.81, 196), [q0, q1] = R(196, 293.66), cut = R(220, 1800);
      V('sine', s0, s1, t0, lock, 0.45, lock - 0.1 * K, end);
      V('sine', s0 * 2, s1 * 2, t0, lock, 0.12, lock - 0.1 * K, end);    // harmonique : audible sur de petits haut-parleurs
      V('sawtooth', p0, p1, t0, lock, 0.08, lock - 0.1 * K, end, { det: -7, cut: [cut[0], cut[1], lock] });
      V('sawtooth', q0, q1, t0, lock, 0.06, lock - 0.1 * K, end, { det: 7, cut: [cut[0], cut[1], lock] });

      // 2. Souffle filtré qui balaie les fréquences avec l'orbite
      const nz = c.createBufferSource(), bp = c.createBiquadFilter(), ng = c.createGain(), [b0, b1] = R(500, 3400);
      nz.buffer = noise; nz.loop = true; bp.type = 'bandpass'; bp.Q.value = 5;
      bp.frequency.setValueAtTime(b0, at(0.5)); bp.frequency.exponentialRampToValueAtTime(b1, lock);
      ng.gain.setValueAtTime(0.0001, at(0.5)); ng.gain.linearRampToValueAtTime(up ? 0.16 : 0.09, lock - 0.2 * K); ng.gain.exponentialRampToValueAtTime(0.0001, lock + 0.15 * K);
      nz.connect(bp); bp.connect(ng); ng.connect(m); nz.start(at(0.5)); nz.stop(end + 0.1); nodes.push(nz, bp, ng);

      // 3. Note de verrouillage feutrée (accord ouvert + partiel de cloche)
      const notes = up ? [392, 587.33, 739.99] : [261.63, 392, 659.25], kk = up ? 1 : 0.7;
      notes.forEach((f, i) => {
        V(i ? 'sine' : 'triangle', f, f, lock, lock, (i ? 0.13 : 0.3) * kk, lock + 0.02, end, { cut: [2600, 500, end] });
        if (!i) V('sine', f * 2, f * 2, lock, lock, 0.09 * kk, lock + 0.015, lock + 0.6 * K);
      });

      // 4. Pulsation grave calée sur l'impulsion lumineuse finale
      V('sine', up ? 110 : 80, 45, at(2.2), at(2.2) + 0.3 * K, up ? 0.5 : 0.32, at(2.2) + 0.02, at(2.2) + 0.5 * K);

      setTimeout(() => { if (master === m) stop(); }, dur * 1000 + 300);   // libère les nœuds
      return true;
    }

    return { prewarm, play, stop, isBroken: () => broken };
  }

  // ---------- Affichage ----------

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function build(doc, label) {
    const html = (tag, cls, txt) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    const svg = (tag, attrs, kids) => {
      const e = doc.createElementNS(SVG_NS, tag);
      for (const k of Object.keys(attrs || {})) e.setAttribute(k, String(attrs[k]));
      for (const c of kids || []) e.appendChild(c);
      return e;
    };
    // Anneau tracé depuis le haut : cercle de rayon 54 (viewBox 200)
    const ring = 'M100 ' + (CX - RING_R) + 'A' + RING_R + ' ' + RING_R + ' 0 0 1 100 ' + (CX + RING_R) + 'A' + RING_R + ' ' + RING_R + ' 0 0 1 100 ' + (CX - RING_R);
    const stop = (o, c, op) => svg('stop', Object.assign({ offset: o, 'stop-color': c }, op == null ? {} : { 'stop-opacity': op }));
    const defs = svg('defs', {}, [
      svg('linearGradient', { id: 'mt-g', x1: '15%', y1: '15%', x2: '85%', y2: '85%' }, [stop(0, '#00f0ff'), stop(0.5, '#3b82f6'), stop(1, '#8b5cf6')]),
      svg('radialGradient', { id: 'mt-sg' }, [stop(0, '#ffffff', 0.9), stop(1, '#7dd3fc', 0)]),
      svg('clipPath', { id: 'mt-front' }, [svg('rect', { x: -20, y: CX, width: 240, height: 120 })])
    ]);
    const line = { fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.8, 'stroke-width': 3.4 };
    // La barre blanche : ellipse complète (une fois tracée) + tracé partiel pendant le premier tour du satellite.
    const ell = (extra) => svg('ellipse', Object.assign({ cx: CX, cy: CX, rx: RX, ry: RY, opacity: 0 }, line, extra || {}));
    const part = (extra) => svg('path', Object.assign({ d: '' }, line, extra || {}));
    const sat = () => svg('g', {}, [svg('circle', { r: 17, fill: 'url(#mt-sg)' }), svg('circle', { r: 5.6, fill: '#ffffff' }), svg('circle', { r: 2.8, fill: '#e0f2fe' })]);
    // morceau de traînée : bleu très pâle (pour ne pas se confondre avec la barre blanche), de plus en plus fin et transparent vers l'arrière
    const tailSeg = (i) => svg('path', { fill: 'none', stroke: '#cfeeff', 'stroke-opacity': (0.85 * Math.pow(1 - i / TAIL_N, 1.4)).toFixed(3), 'stroke-width': (6.4 * (1 - 0.72 * i / TAIL_N)).toFixed(2), 'stroke-linecap': 'round' });
    const tails = (n) => Array.from({ length: n }, (_, i) => tailSeg(i));
    const parts = {
      glow: svg('path', { d: ring, pathLength: 100, fill: 'none', stroke: 'url(#mt-g)', 'stroke-width': 26, 'stroke-dasharray': 100, 'stroke-dashoffset': 100, opacity: 0.16 }),
      ring: svg('path', { d: ring, pathLength: 100, fill: 'none', stroke: 'url(#mt-g)', 'stroke-width': 13, 'stroke-linecap': 'round', 'stroke-dasharray': 100, 'stroke-dashoffset': 100 }),
      backOrbit: svg('g', { opacity: 0 }, []), frontOrbit: svg('g', { opacity: 0 }, []),
      ellBack: ell(), ellFront: ell({ 'clip-path': 'url(#mt-front)' }), partBack: part(), partFront: part({ 'clip-path': 'url(#mt-front)' }),
      satBack: sat(), satFront: sat(),
      tailB: tails(TAIL_N), tailF: tails(TAIL_N)
    };
    // derrière l'anneau : toute la barre et la traînée ; devant : seulement la moitié basse (le « devant » de l'orbite)
    const frontTrails = svg('g', { 'clip-path': 'url(#mt-front)' }, parts.tailF);
    const backTilt = svg('g', { transform: 'rotate(' + TILT + ' 100 100)' }, [parts.ellBack, parts.partBack].concat(parts.tailB, [parts.satBack]));
    const frontTilt = svg('g', { transform: 'rotate(' + TILT + ' 100 100)' }, [parts.ellFront, parts.partFront, frontTrails, parts.satFront]);
    parts.backTilt = backTilt; parts.frontTilt = frontTilt;
    parts.backOrbit.appendChild(backTilt); parts.frontOrbit.appendChild(frontTilt);
    const mark = svg('svg', { viewBox: '0 0 200 200', 'aria-hidden': 'true', focusable: 'false' }, [defs, parts.backOrbit, parts.glow, parts.ring, parts.frontOrbit]);

    const el = {
      root: html('div', 'mt-ov'), bd: html('div', 'mt-bd'), halo: html('div', 'mt-halo'), stage: html('div', 'mt-stage'),
      logo: html('div', 'mt-logo'), shock: html('div', 'mt-shock'), ttl: html('div', 'mt-ttl', 'OMNI GAMING'),
      bdg: html('div', 'mt-bdg'), sub: html('span', null, label), hint: html('div', 'mt-hint', 'Appuie sur une touche ou un bouton de manette pour passer')
    };
    el.root.setAttribute('aria-hidden', 'true');
    el.bdg.appendChild(html('i')); el.bdg.appendChild(el.sub);
    el.logo.appendChild(el.shock); el.logo.appendChild(mark);
    const typo = html('div', 'mt-typo'); typo.appendChild(el.ttl); typo.appendChild(el.bdg);
    el.stage.appendChild(el.logo); el.stage.appendChild(typo);
    for (const c of [el.bd, el.halo, el.stage, el.hint]) el.root.appendChild(c);
    return Object.assign(el, parts);
  }

  function apply(el, v) {
    const st = (e, o) => { for (const k of Object.keys(o)) e.style[k] = o[k]; };
    st(el.bd, { opacity: String(v.bd) });
    st(el.logo, { opacity: String(v.logoOpacity), transform: 'scale(' + v.logoScale.toFixed(4) + ')' });
    st(el.halo, { opacity: String(v.haloOpacity), transform: 'scale(' + v.haloScale.toFixed(4) + ')' });
    st(el.stage, { transform: 'scale(' + v.stageScale.toFixed(4) + ')' });
    el.ring.setAttribute('stroke-dashoffset', v.ringDash.toFixed(2));
    el.glow.setAttribute('stroke-dashoffset', v.ringDash.toFixed(2));
    el.glow.setAttribute('opacity', v.glowOpacity.toFixed(3));
    const tilt = 'rotate(' + v.orbitTilt.toFixed(2) + ' 100 100)';
    el.backTilt.setAttribute('transform', tilt); el.frontTilt.setAttribute('transform', tilt);
    el.backOrbit.setAttribute('opacity', v.orbitOpacity.toFixed(3)); el.frontOrbit.setAttribute('opacity', v.orbitOpacity.toFixed(3));
    // la barre blanche : tracée derrière le satellite (tracé partiel), puis ellipse complète
    const full = v.orbitReveal >= 1 ? '1' : '0';
    el.ellBack.setAttribute('opacity', full); el.ellFront.setAttribute('opacity', full);
    el.partBack.setAttribute('d', v.orbitPath); el.partFront.setAttribute('d', v.orbitPath);
    const place = 'translate(' + v.satX.toFixed(2) + ' ' + v.satY.toFixed(2) + ') scale(' + v.satScale.toFixed(3) + ')';
    el.satFront.setAttribute('transform', place); el.satBack.setAttribute('transform', place);
    el.satFront.setAttribute('opacity', v.satFront ? v.satOpacity.toFixed(3) : '0'); el.satBack.setAttribute('opacity', v.satFront ? '0' : v.satOpacity.toFixed(3));
    for (let i = 0; i < v.tail.length; i++) { el.tailF[i].setAttribute('d', v.tail[i]); el.tailB[i].setAttribute('d', v.tail[i]); }
    st(el.shock, { opacity: v.shockOpacity.toFixed(3), transform: 'scale(' + v.shockScale.toFixed(3) + ')' });
    st(el.ttl, { opacity: String(v.ttlOpacity), transform: 'translateY(' + v.ttlY.toFixed(2) + 'px)' });
    st(el.bdg, { opacity: String(v.bdgOpacity), transform: 'translateY(' + v.bdgY.toFixed(2) + 'px)' });
  }

  // opts : { document, window?, AudioContext?, getLevel?, getSpeed?: () => 'standard' | 'fast', now?, raf?, caf?, setTimeout?, clearTimeout?, getPads?, onBusy?: (bool) => void }
  function create(opts) {
    const o = opts || {};
    const doc = o.document;
    const win = o.window || (doc && doc.defaultView) || null;
    const now = o.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    const raf = o.raf || (win && win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : (f => setTimeout(() => f(now()), 16)));
    const caf = o.caf || (win && win.cancelAnimationFrame ? win.cancelAnimationFrame.bind(win) : clearTimeout);
    const getPads = o.getPads || (() => { try { return Array.from((win && win.navigator && win.navigator.getGamepads && win.navigator.getGamepads()) || []); } catch (e) { return []; } });
    const audio = createAudio({ AudioContext: o.AudioContext, getLevel: o.getLevel });
    let current = null;

    function speedMs() { return SPEEDS[typeof o.getSpeed === 'function' ? o.getSpeed() : 'standard'] || SPEEDS.standard; }
    const padSnap = () => getPads().map(g => (g && g.buttons ? Array.from(g.buttons, b => !!(b && b.pressed)) : []));

    // target : 'console' | 'desktop'. Renvoie { covered, opening, finished, hold(promesse), skip(), skipped() }.
    function start(target, sopts) {
      if (current) current.skip();
      const so = sopts || {};
      const ms = so.ms || speedMs();
      const dir = target === 'desktop' ? 'desktop' : 'console';
      const el = build(doc, dir === 'console' ? 'MODE CONSOLE' : 'MODE BUREAU');
      doc.body.appendChild(el.root);
      if (doc.documentElement && doc.documentElement.classList) doc.documentElement.classList.add('mt-busy');
      if (typeof o.onBusy === 'function') o.onBusy(true);

      let vt = 0, rate = 3000 / ms, last = null, skipped = false, done = false, holdPromise = null, holdReleased = true, rafId = 0, holdTimer = 0;
      const t0 = now();
      let snap = padSnap();
      const mk = () => { let r; const p = new Promise(res => { r = res; }); return { p, r }; };
      const cov = mk(), opn = mk(), fin = mk();
      const reducedM = so.reducedMotion ? 0 : 1;

      function paint() { apply(el, values(vt, reducedM)); }
      paint();
      audio.play(dir, ms / 1000);

      function finish() {
        if (done) return;
        done = true;
        caf(rafId); clearTimeout(holdTimer); clearTimeout(failTimer);
        audio.stop();
        if (win && win.removeEventListener) { win.removeEventListener('keydown', onKey, true); }
        if (doc.removeEventListener) doc.removeEventListener('visibilitychange', onVis);
        el.root.removeEventListener('click', onClick);
        if (el.root.parentNode) el.root.parentNode.removeChild(el.root);
        if (doc.documentElement && doc.documentElement.classList) doc.documentElement.classList.remove('mt-busy');
        if (typeof o.onBusy === 'function') o.onBusy(false);
        cov.r(); opn.r(); fin.r();
        if (current === run) current = null;
      }

      function skip() {
        if (done || skipped) return;
        skipped = true; rate = SKIP_RATE;
        audio.stop();
        if (el.hint) el.hint.style.opacity = '0';
      }

      const graceOk = () => now() - t0 > SKIP_GRACE_MS;
      function onKey(e) {
        if (done) return;
        // Pendant la transition, les touches n'agissent pas sur l'application (ni validation ni déplacement). F5, Ctrl/Alt/Méta + touche, Maj, Tab restent libres.
        if (e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Shift|Control|Alt|Meta|Tab)$/.test(e.key)) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat && graceOk()) skip();
      }
      function onClick() { if (!done && now() - t0 > 250) skip(); }
      function onVis() { if (doc.hidden) skip(); }
      if (win && win.addEventListener) win.addEventListener('keydown', onKey, true);
      if (doc.addEventListener) doc.addEventListener('visibilitychange', onVis);
      el.root.addEventListener('click', onClick);

      const failTimer = setTimeout(finish, ms + HOLD_FAILSAFE_MS + 1500);   // filet de sécurité : le voile ne reste jamais bloqué

      function tick(ts) {
        if (done) return;
        try {
          const t = typeof ts === 'number' ? ts : now();
          const dt = last === null ? 0 : Math.min(0.1, Math.max(0, (t - last) / 1000));   // une image perdue ne fait pas « sauter » le film
          last = t;
          vt += dt * rate;
          if (holdPromise && !holdReleased && vt > HOLD_T) vt = HOLD_T;                // le changement de mode n'est pas fini : on attend sur le logo
          if (vt >= COVER_T) cov.r();
          if (vt >= OPEN_T) opn.r();
          paint();
          if (!skipped && now() - t0 > 150) {
            const cur = padSnap();
            let pressed = false;
            cur.forEach((bs, i) => bs.forEach((x, j) => { if (x && !(snap[i] && snap[i][j])) pressed = true; }));
            snap = cur;
            if (pressed) skip();
          }
          if (vt >= END_T) { finish(); return; }
          rafId = raf(tick);
        } catch (e) { finish(); }   // une erreur ne bloque jamais l'écran
      }
      rafId = raf(tick);

      const run = {
        covered: cov.p, opening: opn.p, finished: fin.p,
        hold(p) {
          holdPromise = p; holdReleased = false;
          const release = () => { holdReleased = true; clearTimeout(holdTimer); };
          holdTimer = setTimeout(release, HOLD_FAILSAFE_MS);
          Promise.resolve(p).then(release, release);
        },
        skip, skipped: () => skipped, isDone: () => done, time: () => vt, element: el.root
      };
      current = run;
      return run;
    }

    // Essai sonore seul (bouton « Tester le son »).
    function testSound(dir, ms) { return audio.play(dir === 'desktop' ? 'desktop' : 'console', (ms || speedMs()) / 1000); }

    return { start, testSound, audio, busy: () => !!current, skip: () => { if (current) current.skip(); } };
  }

  return { create, createAudio, values, arcPath, SPEEDS, VOLUME, E, seg, LOCK_T, COVER_T, OPEN_T, HOLD_T, END_T, SKIP_RATE, SAT_REST, RX, RY, TILT, CX, TURNS, TAIL_N, LAG };
});
