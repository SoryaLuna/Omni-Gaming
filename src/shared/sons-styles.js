// Sons de navigation propres à chaque style du mode console (2.0.1, validés sur maquette) : sons originaux, fabriqués à la volée (Web Audio).
// « omni » : un instrument de verre dans l'espace, une petite mélodie différente par geste. « hybride » : gouttes rondes. « portable » : petits déclics nets.
// Cinéma et Mosaïque gardent leurs sons enregistrés (sons-ps5.js, sons-orbite.js).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LudoSonsStyles = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HZ = (n) => 440 * Math.pow(2, n / 12);       // demi-tons à partir du la
  const SCALE = [0, 2, 5, 7, 9, 12, 14, 17];          // gamme à cinq notes : deux notes prises au hasard sonnent toujours juste
  const now = (c) => c.currentTime || 0;

  // ---------- briques simples (hybride, portable) ----------
  function tone(c, out, f, d, type, g, at, to) {
    const t = now(c) + (at || 0), o = c.createOscillator(), v = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + 0.006); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(v); v.connect(out); o.start(t); o.stop(t + d + 0.02);
  }
  function noise(c, len, shape) {
    const n = Math.max(1, Math.floor(c.sampleRate * len)), b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0);
    for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * (shape ? shape(i / n) : 1);
    const s = c.createBufferSource(); s.buffer = b; return s;
  }
  function click(c, out, at, f, g) {
    if (typeof c.createBiquadFilter !== 'function' || typeof c.createBufferSource !== 'function') return;
    const t = now(c) + at, s = noise(c, 0.014, (k) => Math.pow(1 - k, 3)), bp = c.createBiquadFilter(), v = c.createGain();
    bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 1.4; v.gain.value = g;
    s.connect(bp); bp.connect(v); v.connect(out); s.start(t);
  }
  function air(c, out, at, d, f1, f2, g, q) {
    if (typeof c.createBiquadFilter !== 'function' || typeof c.createBufferSource !== 'function') return;
    const t = now(c) + at, s = noise(c, d), bp = c.createBiquadFilter(), v = c.createGain();
    bp.type = 'bandpass'; bp.Q.value = q || 1.2;
    bp.frequency.setValueAtTime(f1, t); bp.frequency.exponentialRampToValueAtTime(f2, t + d);
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + d * 0.4); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(bp); bp.connect(v); v.connect(out); s.start(t);
  }
  function soft(c, out, at, f1, f2, d, g) {
    const t = now(c) + at, o = c.createOscillator(), v = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d);
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + 0.012); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
    if (typeof c.createBiquadFilter === 'function') { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; o.connect(lp); lp.connect(v); } else o.connect(v);
    v.connect(out); o.start(t); o.stop(t + d + 0.02);
  }

  // ---------- Omni : « Nébuleuse » ----------
  // Un bus par contexte audio : réverbération vaste et écho doux, puis la sortie du volume d'Omni.
  function nebBus(c, out) {
    if (c.__neb && c.__neb.out === out) return c.__neb;
    const master = c.createGain(); master.gain.value = 1;
    master.connect(out);
    const bus = { out, dry: master, rev: null, echo: null };
    if (typeof c.createConvolver === 'function' && typeof c.createBiquadFilter === 'function' && typeof c.createBuffer === 'function') {
      const len = Math.floor(c.sampleRate * 3.4), ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * Math.min(1, i / 900);
      }
      const rev = c.createConvolver(); rev.buffer = ir;
      const revIn = c.createGain(), lp = c.createBiquadFilter(), hp = c.createBiquadFilter(), revOut = c.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 4600; hp.type = 'highpass'; hp.frequency.value = 180; revOut.gain.value = 0.62;
      revIn.connect(lp); lp.connect(hp); hp.connect(rev); rev.connect(revOut); revOut.connect(master);
      bus.rev = revIn;
      if (typeof c.createDelay === 'function') {
        const dl = c.createDelay(1), fb = c.createGain(), dlp = c.createBiquadFilter(), eIn = c.createGain();
        dl.delayTime.value = 0.27; fb.gain.value = 0.3; dlp.type = 'lowpass'; dlp.frequency.value = 2600;
        eIn.connect(dl); dl.connect(dlp); dlp.connect(fb); fb.connect(dl); dlp.connect(master); dlp.connect(revIn);
        bus.echo = eIn;
      }
    }
    c.__neb = bus;
    return bus;
  }
  // Une note de verre : n = demi-tons, at = départ, d = durée, a = attaque, g = force.
  function glass(c, out, p) {
    const bus = nebBus(c, out), t = now(c) + (p.at || 0), a = p.a || 0.012, d = p.d || 0.6, g = p.g || 0.1;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(g, t + a);
    env.gain.exponentialRampToValueAtTime(0.0001, t + d);
    [[1, 'sine', 0, 1], [1, 'sine', 8, 0.5], [1, 'triangle', -8, 0.18], [2, 'sine', 3, 0.16], [3.01, 'sine', 0, 0.05]].forEach(([mul, type, cents, amp]) => {
      const o = c.createOscillator(), m = c.createGain();
      o.type = type; o.frequency.setValueAtTime(HZ(p.n) * mul, t);
      if (o.detune) o.detune.value = cents;
      m.gain.value = amp;
      if (mul > 1) { m.gain.setValueAtTime(amp, t); m.gain.exponentialRampToValueAtTime(amp * 0.1, t + d * 0.6); }
      o.connect(m); m.connect(env); o.start(t); o.stop(t + d + 0.05);
    });
    let tail = env;
    if (p.cut && typeof c.createBiquadFilter === 'function') { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = p.cut; env.connect(f); tail = f; }
    if (p.pan !== undefined && typeof c.createStereoPanner === 'function') { const s = c.createStereoPanner(); s.pan.value = p.pan; tail.connect(s); tail = s; }
    tail.connect(bus.dry);
    const send = (dest, v) => { if (!v || !dest) return; const k = c.createGain(); k.gain.value = v; tail.connect(k); k.connect(dest); };
    send(bus.rev, p.wet === undefined ? 0.5 : p.wet);
    send(bus.echo, p.echo || 0);
  }

  // Chaque geste : (contexte, sortie, { dir, key, pos }) → durée en secondes.
  const OMNI = {
    // se déplacer : UNE note, qui change avec la place à l'écran : on joue un air en se promenant
    move: (c, out, e) => { glass(c, out, { n: SCALE[e.pos === undefined ? 4 : Math.max(0, Math.min(SCALE.length - 1, e.pos))], d: 0.55, a: 0.008, g: 0.16, wet: 0.45 }); return 0.6; },
    // valider : deux notes qui montent
    confirm: (c, out) => { glass(c, out, { n: 5, d: 0.5, g: 0.15 }); glass(c, out, { n: 12, at: 0.1, d: 1.1, g: 0.16, wet: 0.8, echo: 0.25 }); return 1.4; },
    // retour : deux notes qui descendent, plus voilées
    back: (c, out) => { glass(c, out, { n: 9, d: 0.4, g: 0.14, cut: 2200 }); glass(c, out, { n: 2, at: 0.13, d: 0.8, g: 0.16, cut: 1500, wet: 0.6 }); return 1; },
    // LB / RB (changer d'espace) : un arpège de harpe qui traverse ; LT / RT (changer d'onglet) : deux notes jouées en même temps
    switch: (c, out, e) => {
      if (e.key === 'lb' || e.key === 'rb') {
        const dir = e.key === 'lb' ? -1 : 1, seq = [-7, -3, 0, 2, 5, 9];
        if (dir < 0) seq.reverse();
        seq.forEach((n, i) => glass(c, out, { n, at: i * 0.055, d: 0.9, g: 0.095, pan: dir * (i / 5 * 1.6 - 0.8), wet: 0.75 }));
        return 1.3;
      }
      glass(c, out, { n: 9, d: 0.6, g: 0.17, wet: 0.4 }); glass(c, out, { n: 16, d: 0.6, g: 0.125, wet: 0.4 });
      return 0.7;
    },
    open: (c, out) => { [-7, 0, 7, 9].forEach((n, i) => glass(c, out, { n, at: i * 0.04, d: 1.9, a: 0.14, g: 0.07, wet: 0.9 })); glass(c, out, { n: 21, at: 0.4, d: 1.2, a: 0.1, g: 0.03, wet: 1 }); return 2.2; },
    close: (c, out) => { [9, 7, 0].forEach((n, i) => glass(c, out, { n, at: i * 0.08, d: 0.5, g: 0.1, cut: 3000 })); return 0.8; },
    edge: (c, out) => { [0, 0.15].forEach((at) => glass(c, out, { n: -19, at, d: 0.22, a: 0.02, g: 0.3, cut: 700, wet: 0.15 })); return 0.45; },
    launch: (c, out) => {
      [-19, -12, -3].forEach((n) => glass(c, out, { n, d: 3.2, a: 0.7, g: 0.09, wet: 0.7 }));
      [5, 9, 12, 16, 19].forEach((n, i) => glass(c, out, { n, at: 0.15 + i * 0.14, d: 1.2, g: 0.11, pan: i / 4 - 0.5, wet: 0.8, echo: 0.2 }));
      [17, 21, 24].forEach((n) => glass(c, out, { n, at: 1.0, d: 2.4, a: 0.08, g: 0.06, wet: 1 }));
      return 3.6;
    }
  };

  const HYBRIDE = {
    move: (c, out) => { tone(c, out, 500, 0.08, 'sine', 0.35, 0, 820); return 0.1; },
    confirm: (c, out) => { tone(c, out, 600, 0.09, 'sine', 0.35, 0, 900); tone(c, out, 900, 0.12, 'sine', 0.3, 0.08, 1350); return 0.22; },
    back: (c, out) => { tone(c, out, 760, 0.13, 'sine', 0.35, 0, 380); return 0.15; },
    switch: (c, out) => { air(c, out, 0, 0.16, 700, 1500, 0.5, 1.1); soft(c, out, 0.02, 330, 320, 0.14, 0.22); return 0.2; },
    open: (c, out) => { air(c, out, 0, 0.2, 500, 1800, 0.4, 1); tone(c, out, 520, 0.14, 'sine', 0.25, 0.04, 780); return 0.25; },
    close: (c, out) => { air(c, out, 0, 0.16, 1600, 500, 0.35, 1); tone(c, out, 720, 0.12, 'sine', 0.22, 0.02, 440); return 0.2; },
    edge: (c, out) => { soft(c, out, 0, 150, 110, 0.12, 0.4); return 0.15; },
    launch: (c, out) => { [523, 659, 784, 1047].forEach((f, i) => tone(c, out, f, 0.18, 'sine', 0.25, i * 0.09, f * 1.05)); return 0.6; }
  };

  const PORTABLE = {
    move: (c, out) => { click(c, out, 0, 3200, 0.7); tone(c, out, 1800, 0.02, 'square', 0.05, 0); return 0.05; },
    confirm: (c, out) => { click(c, out, 0, 2400, 0.7); tone(c, out, 1250, 0.07, 'triangle', 0.25, 0.004); return 0.1; },
    back: (c, out) => { click(c, out, 0, 1400, 0.7); tone(c, out, 620, 0.08, 'triangle', 0.25, 0.004); return 0.1; },
    switch: (c, out) => { click(c, out, 0, 3000, 0.6); click(c, out, 0.055, 3800, 0.6); return 0.1; },
    open: (c, out) => { click(c, out, 0, 2000, 0.6); air(c, out, 0.01, 0.14, 800, 2600, 0.35, 1.4); return 0.2; },
    close: (c, out) => { click(c, out, 0, 1200, 0.6); air(c, out, 0.01, 0.12, 2400, 700, 0.3, 1.4); return 0.18; },
    edge: (c, out) => { click(c, out, 0, 900, 0.8); return 0.05; },
    launch: (c, out) => {
      click(c, out, 0, 1800, 0.7); air(c, out, 0.02, 0.5, 300, 2600, 0.55, 1.4); soft(c, out, 0.02, 70, 140, 0.5, 0.4);
      click(c, out, 0.5, 1200, 0.9); click(c, out, 0.56, 2600, 0.6); soft(c, out, 0.5, 130, 60, 0.3, 0.55);
      return 0.85;
    }
  };

  const PACKS = { omni: OMNI, hybride: HYBRIDE, portable: PORTABLE };
  const EVENTS = ['move', 'confirm', 'back', 'switch', 'open', 'close', 'edge', 'launch'];

  // Joue « event » du pack « name » vers « out ». Retourne la durée en secondes, ou 0 si ce pack ne le connaît pas.
  function play(name, c, out, event, e) {
    const pack = PACKS[name];
    if (!pack || !pack[event]) return 0;
    return pack[event](c, out, e || {});
  }

  return { PACKS: Object.keys(PACKS), EVENTS, SCALE, play };
});
