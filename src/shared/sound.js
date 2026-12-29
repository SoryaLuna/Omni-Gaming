(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LudoSound = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Sons du mode console (Web Audio). Rien à télécharger.
  //
  // 1.1.2 : le pack « ps5 » joue les sons enregistrés de shared/sons-ps5.js (option « samples »), avec des sons propres au bord de liste,
  // à l'ouverture et à la fermeture d'un panneau et au lancement d'un jeu. La synthèse ci-dessous reste le secours.
  // 1.1.4 (demandé) : le pack « xbox » joue de la même façon les sons « Orbite » de shared/sons-orbite.js (option « samplesXbox »).
  //
  // 1.0 : deux « packs » de sons de navigation (réglage « Sons du mode console ») :
  //  - « ps5 »  : léger et aérien. Une goutte de verre très brève pour se déplacer, deux cloches de verre à la validation, un espace vaste et clair (réverbération) ;
  //  - « xbox » : tactile et organique. Un « tock » rond de bois et de caoutchouc, une validation en deux notes de marimba, une petite pièce mate.
  // Les sons viennent d'un prototype de l'auteur, adapté : même chaîne (voix → gain → panoramique → direct + envoi de réverbération → limiteur doux → sortie),
  // trois déplacements simultanés au plus (le plus ancien s'éteint vite quand on défile très vite), micro-variation de hauteur pour éviter l'effet « mitraillette ».
  // Le volume va de 0 (aucun son : aucun contexte audio n'est même créé) à 100. Les sons du changement de mode (« enter » / « leave ») sont plus simples et gardent leur signature.
  //
  // Noms des sons côté interface : move (déplacement), tab (changement de section), ok (valider), back (retour), enter / leave (changement de mode).

  const PACKS = ['ps5', 'xbox'];               // packs à sons enregistrés (Cinéma, Mosaïque)
  const STYLE_PACKS = ['omni', 'hybride', 'portable'];   // 2.0.1 : sons fabriqués, propres à ces styles (voir sons-styles.js)
  const DEFAULT_PACK = 'ps5';
  const LEVEL_VOLUME = { off: 0, low: 25, medium: 55, high: 100 };   // anciens réglages en quatre niveaux
  const LEVEL_IDS = Object.keys(LEVEL_VOLUME);
  const DEFAULT_VOLUME = 55;
  const NAV = { move: 'move', tab: 'switch', ok: 'confirm', back: 'back' };   // son de l'interface → événement du pack
  // 1.1.2 : sons qui n'existent qu'en version enregistrée (pack « ps5 ») : bord de liste, ouverture et fermeture d'un panneau, lancement d'un jeu.
  const EXTRA = { edge: 'edge', open: 'open', close: 'close', launch: 'launch' };
  // Événement → fichier(s) enregistré(s). Plusieurs variantes : l'une d'elles est prise au hasard.
  const SAMPLE_FILES = {
    up: ['navigation_haut_1', 'navigation_haut_2'], down: ['navigation_bas_1', 'navigation_bas_2'], left: ['navigation_gauche'], right: ['navigation_droite'],
    confirm: ['valider'], back: ['retour'], switch: ['onglet'], edge: ['bord_de_liste'], open: ['ouvrir_panneau'], close: ['fermer_panneau'], launch: ['lancer_jeu']
  };
  const SAMPLE_GAIN = 0.9;
  const SAMPLE_LATE_MS = 300;   // un son décodé trop tard n'est plus joué

  // Signature du changement de mode : deux courtes montées ou descentes de hauteur. f = fréquence de départ (Hz), to = arrivée, at = décalage (s), d = durée (s), g = force (0 à 1).
  const TRANSITION = {
    enter: [{ f: 240, to: 720, at: 0, d: 0.32, g: 0.7 }, { f: 480, to: 1080, at: 0.04, d: 0.28, g: 0.3, type: 'triangle' }],
    leave: [{ f: 720, to: 240, at: 0, d: 0.28, g: 0.7 }]
  };

  // Anti-rafale : une manette qui répète une direction ne doit pas faire crépiter.
  const MIN_GAP_MS = { move: 35, tab: 60, ok: 60, back: 60, enter: 200, leave: 200, edge: 300, open: 80, close: 80, launch: 800 };
  const MAX_MOVES = 3;

  function normalizePack(v) { return PACKS.includes(v) || STYLE_PACKS.includes(v) ? v : DEFAULT_PACK; }
  function normalizeLevel(v) { return LEVEL_IDS.includes(v) ? v : 'medium'; }
  // Volume voulu (0 à 100) : le nombre du réglage « consoleVolume », sinon l'ancien niveau (désactivé / faible / moyen / fort), sinon 55.
  function cleanVolume(v, level) {
    if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) return Math.min(100, Math.max(0, Math.round(Number(v))));
    return level !== undefined ? LEVEL_VOLUME[normalizeLevel(level)] : DEFAULT_VOLUME;
  }
  // Le niveau (désactivé / faible / moyen / fort) qui correspond à un volume : le son de la transition entre les deux modes (shared/modetransition.js) en garde l'usage.
  function volumeToLevel(v) { return v <= 0 ? 'off' : v <= 40 ? 'low' : v <= 78 ? 'medium' : 'high'; }
  // Courbe perceptive : le curseur ne « saute » pas. 55 % ≈ 0,58 ; 100 % = 1,5 (le limiteur doux veille).
  function volumeGain(vol) { return Math.pow(Math.max(0, Math.min(100, vol)) / 100, 1.6) * 1.5; }
  // Volume maître des sons simples du changement de mode (plafonné à 0,2, comme avant).
  function transitionGain(vol) { return Math.pow(Math.max(0, Math.min(100, vol)) / 100, 1.6) * 0.2; }

  // Réponse impulsionnelle synthétique (stéréo) : une queue qui s'assombrit au fil du temps, comme un vrai espace (aucun réseau de délais : pas d'effet de peigne).
  function makeImpulse(ctx, o) {
    const n = Math.floor(ctx.sampleRate * o.len);
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    const pre = 0.004;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / ctx.sampleRate;
        if (t < pre) { d[i] = 0; continue; }
        const a = Math.max(0.1, 0.9 - o.dark * Math.min(1, t / o.decay) * 0.8);   // le filtre passe-bas se ferme peu à peu
        lp += ((Math.random() * 2 - 1) - lp) * a;
        d[i] = lp * Math.min(1, (t - pre) / 0.006) * Math.exp((-t * 6.9) / o.decay);
      }
    }
    return buf;
  }

  // opts : { AudioContext (le constructeur du navigateur), getVolume: () => 0..100, getPack: () => 'ps5' | 'xbox',
  //          getLevel?: () => 'off' | 'low' | 'medium' | 'high' (ancien réglage, utilisé seulement si getVolume manque), now?: () => ms,
  //          samples?: { nom_de_fichier: 'OGG en base64' } (sons enregistrés du pack « ps5 »), samplesXbox?: idem pour le style « xbox » (1.1.4 : « Orbite »),
  //          styles?: shared/sons-styles.js (2.0.1 : sons d'Omni, Hybride et Portable) }
  function create(opts) {
    const o = opts || {};
    const now = o.now || (() => Date.now());
    let ctx = null;
    let broken = false;
    const lastAt = {};
    let net = null;            // master, bus direct, limiteur, réverbérations (une par pack, fabriquées à la demande)
    let noise = null;
    let lastMoveAt = 0;
    const active = [];         // déplacements en cours (polyphonie limitée)
    const sets = { ps5: o.samples || null, xbox: o.samplesXbox || null };   // 1.1.4 : un jeu de sons enregistrés par style
    const buffers = {};        // « style/fichier » → AudioBuffer, promesse de décodage, ou null (illisible)
    const decodedAll = {};

    function context() {
      if (ctx) return ctx;
      if (typeof o.AudioContext !== 'function') { broken = true; return null; }
      try { ctx = new o.AudioContext({ latencyHint: 'interactive' }); } catch (e) { broken = true; ctx = null; }
      return ctx;
    }
    const volume = () => cleanVolume(typeof o.getVolume === 'function' ? o.getVolume() : undefined, typeof o.getLevel === 'function' ? o.getLevel() : undefined);
    const pack = () => normalizePack(typeof o.getPack === 'function' ? o.getPack() : undefined);

    function setParam(p, v, t, k) {
      if (typeof p.setTargetAtTime === 'function') p.setTargetAtTime(v, t, k); else p.value = v;
    }

    // ---------- Briques de synthèse ----------
    function noiseBuffer(c) {
      if (noise && noise.sampleRate === c.sampleRate) return noise;
      const len = Math.floor(c.sampleRate * 1.5);
      noise = c.createBuffer(1, len, c.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return noise;
    }
    // Voix tonale : oscillateur + enveloppe (attaque courte, extinction exponentielle) + filtre passe-bas facultatif.
    function tone(c, dest, p) {
      const t = p.t;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = p.type || 'sine';
      osc.frequency.setValueAtTime(p.f, t);
      if (p.f2) osc.frequency.exponentialRampToValueAtTime(p.f2, t + (p.gl || p.dur * 0.6));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(p.amp, 0.0002), t + (p.att || 0.003));
      g.gain.exponentialRampToValueAtTime(0.0001, t + p.dur);
      let node = osc;
      if (p.lp && typeof c.createBiquadFilter === 'function') {
        const f = c.createBiquadFilter();
        f.type = 'lowpass'; f.Q.value = p.q || 0.7;
        f.frequency.setValueAtTime(p.lp, t);
        if (p.lp2) f.frequency.exponentialRampToValueAtTime(p.lp2, t + p.dur);
        node.connect(f); node = f;
      }
      node.connect(g); g.connect(dest);
      osc.start(t); osc.stop(t + p.dur + 0.02);
      osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (e) { /* déjà détaché */ } };
    }
    // Timbre « verre » : fondamentale + partiels inharmoniques (2,76× et 5,4×) qui s'éteignent plus vite.
    function bell(c, dest, p) {
      [[1, 1, 1], [2.76, 0.22, 0.45], [5.4, 0.07, 0.25]].forEach(([r, a, d]) => tone(c, dest, { type: 'sine', f: p.f * r, t: p.t, att: 0.002, dur: p.dur * d, amp: p.amp * a, lp: p.lp }));
    }
    // Timbre « marimba » : fondamentale + 4× + 10×.
    function marimba(c, dest, p) {
      tone(c, dest, { type: 'sine', f: p.f * 1.04, f2: p.f, t: p.t, att: 0.0015, dur: p.dur, amp: p.amp, lp: p.lp, gl: 0.012 });
      tone(c, dest, { type: 'sine', f: p.f * 4, t: p.t, att: 0.001, dur: p.dur * 0.3, amp: p.amp * 0.2, lp: p.lp });
      tone(c, dest, { type: 'sine', f: p.f * 10, t: p.t, att: 0.001, dur: p.dur * 0.12, amp: p.amp * 0.05, lp: p.lp });
    }
    // Petit souffle de bruit filtré (« tik », contact, voile d'air).
    function noiseTick(c, dest, p) {
      if (typeof c.createBufferSource !== 'function' || typeof c.createBiquadFilter !== 'function') return;
      const src = c.createBufferSource();
      src.buffer = noiseBuffer(c);
      const f = c.createBiquadFilter();
      f.type = p.type || 'bandpass'; f.frequency.value = p.f; f.Q.value = p.q || 1;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, p.t);
      g.gain.linearRampToValueAtTime(Math.max(p.amp, 0.0002), p.t + Math.min(0.002, p.dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, p.t + p.dur);
      src.connect(f); f.connect(g); g.connect(dest);
      src.start(p.t, Math.random() * 0.8, p.dur + 0.02);
      src.onended = () => { try { src.disconnect(); f.disconnect(); g.disconnect(); } catch (e) { /* déjà détaché */ } };
    }

    // ---------- Sons enregistrés ----------
    const sampleFiles = (p, event) => (SAMPLE_FILES[event] || []).filter(f => sets[p] && sets[p][f]);
    function decode(c, p, file) {
      const key = p + '/' + file;
      if (buffers[key] !== undefined) return buffers[key];
      buffers[key] = null;
      try {
        const bin = atob(sets[p][file]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const job = c.decodeAudioData(bytes.buffer);
        if (job && typeof job.then === 'function') buffers[key] = job.then(buf => (buffers[key] = buf || null), () => (buffers[key] = null));
      } catch (e) { buffers[key] = null; }
      return buffers[key];
    }
    function canSample(c, p) { return !!sets[p] && typeof c.decodeAudioData === 'function' && typeof c.createBufferSource === 'function'; }
    function startSample(c, dest, buf) {
      const src = c.createBufferSource();
      const g = c.createGain();
      g.gain.value = SAMPLE_GAIN;
      src.buffer = buf;
      src.connect(g); g.connect(dest);
      src.start(0);
      src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (e) { /* déjà détaché */ } };
    }
    // Joue l'événement avec un son enregistré. Retourne la durée (s), ou 0 quand il n'y en a pas (la synthèse prend alors le relais).
    function playSample(c, dest, p, event) {
      if (!canSample(c, p)) return 0;
      const files = sampleFiles(p, event);
      if (!files.length) return 0;
      if (!decodedAll[p]) { decodedAll[p] = true; for (const f of Object.keys(sets[p])) decode(c, p, f); }   // tout est décodé au premier son
      const file = files[files.length > 1 ? Math.floor(Math.random() * files.length) : 0];
      const b = decode(c, p, file);
      if (!b) return 0;
      if (typeof b.then !== 'function') { startSample(c, dest, b); return b.duration || 1.2; }
      const asked = now();
      b.then(buf => { if (buf && now() - asked < SAMPLE_LATE_MS) { try { startSample(c, dest, buf); } catch (e) { /* tant pis */ } } });
      return 1.6;
    }

    // ---------- Les deux packs ----------
    // PS5 : « verre » aérien. Départ net (3 ms au plus), extinction rapide : jamais envahissant.
    function synthPs5(c, dest, t, type, pf, dir, rapid) {
      const dr = 1 - rapid * 0.35;
      const rnd = 1 + (Math.random() - 0.5) * 0.02;   // micro-variation : pas d'effet « mitraillette » en rafale
      if (type === 'move') {
        const f = 880 * pf * rnd * (dir > 0 ? 1.03 : dir < 0 ? 0.97 : 1);
        const dur = 0.095 * dr;
        const amp = 1 - rapid * 0.3;
        tone(c, dest, { f: f * 1.03, f2: f * 0.985, t, att: 0.002, dur, amp: 0.15 * amp, lp: 5200, gl: 0.04 });        // goutte de verre
        tone(c, dest, { f: f * 2.76, f2: f * 2.6, t, att: 0.001, dur: dur * 0.5, amp: 0.05 * amp, lp: 7500 });         // éclat cristallin
        tone(c, dest, { f: 2400, f2: 1500, t, att: 0.0008, dur: 0.012, amp: 0.1 * amp });                              // « tik » d'attaque
        noiseTick(c, dest, { t, dur: 0.028, amp: 0.032 * amp, type: 'bandpass', f: 6200, q: 0.9 });                    // voile d'air
        return dur + 0.05;
      }
      if (type === 'confirm') {
        tone(c, dest, { f: 200, f2: 112, t, att: 0.002, dur: 0.09, amp: 0.24, lp: 520 });                              // pop grave doux
        bell(c, dest, { f: 880, t: t + 0.012, dur: 0.3, amp: 0.1, lp: 6500 });                                         // La5
        bell(c, dest, { f: 1318.5, t: t + 0.07, dur: 0.42, amp: 0.075, lp: 6500 });                                    // Mi6
        tone(c, dest, { f: 293.66, t, att: 0.012, dur: 0.22, amp: 0.055, lp: 900 });                                   // chaleur Ré4
        noiseTick(c, dest, { t: t + 0.012, dur: 0.09, amp: 0.012, type: 'highpass', f: 5200, q: 0.7 });
        return 0.5;
      }
      if (type === 'back') {
        tone(c, dest, { f: 170, f2: 98, t, att: 0.002, dur: 0.08, amp: 0.18, lp: 480 });
        tone(c, dest, { f: 659.25, f2: 622, t: t + 0.004, att: 0.003, dur: 0.2, amp: 0.085, lp: 2600 });                // soupir descendant
        return 0.3;
      }
      // « switch » : arpège de verre ascendant (Ré5 – La5 – Mi6)
      [587.33, 880, 1318.5].forEach((f, i) => bell(c, dest, { f, t: t + i * 0.06, dur: 0.34, amp: 0.085, lp: 6500 }));
      noiseTick(c, dest, { t, dur: 0.2, amp: 0.012, type: 'highpass', f: 5200, q: 0.7 });
      return 0.6;
    }
    // Xbox : « bois et caoutchouc » tactile. Un « tock » rond à chute de hauteur, un creux de bois, un clic bref, un poids grave.
    function synthXbox(c, dest, t, type, pf, dir, rapid) {
      const dr = 1 - rapid * 0.3;
      const rnd = 1 + (Math.random() - 0.5) * 0.02;
      if (type === 'move') {
        const f = 560 * pf * rnd * (dir > 0 ? 1.03 : dir < 0 ? 0.97 : 1);
        const dur = 0.075 * dr;
        const amp = 1 - rapid * 0.25;
        tone(c, dest, { f, f2: f * 0.62, t, att: 0.0015, dur, amp: 0.22 * amp, lp: 2600, lp2: 900, gl: 0.035 });         // corps rond « tock »
        tone(c, dest, { type: 'triangle', f: f * 3, f2: f * 2, t, att: 0.001, dur: 0.03, amp: 0.06 * amp, lp: 4200 });     // creux du bois
        noiseTick(c, dest, { t, dur: 0.008, amp: 0.07 * amp, type: 'bandpass', f: 2400, q: 1.8 });                         // contact
        tone(c, dest, { f: 120, t, att: 0.002, dur: 0.05, amp: 0.035 * amp });                                             // poids tactile
        return dur + 0.05;
      }
      if (type === 'confirm') {
        marimba(c, dest, { f: 349.23, t, dur: 0.12, amp: 0.2, lp: 2400 });                                                 // Fa4
        marimba(c, dest, { f: 523.25, t: t + 0.048, dur: 0.2, amp: 0.18, lp: 2800 });                                      // Do5
        tone(c, dest, { f: 98, t, att: 0.003, dur: 0.07, amp: 0.1, lp: 300 });
        return 0.3;
      }
      if (type === 'back') {
        tone(c, dest, { f: 560, f2: 340, t, att: 0.0015, dur: 0.1, amp: 0.2, lp: 2200, lp2: 700 });
        tone(c, dest, { f: 130, f2: 88, t, att: 0.002, dur: 0.08, amp: 0.06, lp: 400 });
        noiseTick(c, dest, { t, dur: 0.007, amp: 0.05, type: 'bandpass', f: 2000, q: 1.8 });
        return 0.2;
      }
      // « switch » : trois marimbas ascendants (Do4 – Mi4 – Sol4)
      [261.63, 329.63, 392].forEach((f, i) => marimba(c, dest, { f, t: t + i * 0.05, dur: 0.17, amp: 0.17, lp: 2400 }));
      return 0.4;
    }

    // ---------- Chaîne audio (fabriquée au premier son) ----------
    function network(c, p) {
      if (!net) {
        const master = c.createGain();
        const limiter = typeof c.createDynamicsCompressor === 'function' ? c.createDynamicsCompressor() : null;   // limiteur doux : pas de saturation quand plusieurs sons se superposent
        if (limiter) {
          limiter.threshold.value = -9; limiter.knee.value = 6; limiter.ratio.value = 14; limiter.attack.value = 0.002; limiter.release.value = 0.14;
          master.connect(limiter); limiter.connect(c.destination);
        } else master.connect(c.destination);
        const dry = c.createGain();
        dry.connect(master);
        net = { master, dry, reverbs: {} };
      }
      if (!STYLE_PACKS.includes(p) && !net.reverbs[p] && typeof c.createConvolver === 'function' && typeof c.createBuffer === 'function' && typeof c.createBiquadFilter === 'function') {
        // PS5 : espace vaste, clair et éthéré. Xbox : petite pièce courte et mate.
        const cfg = p === 'ps5' ? { decay: 1.15, dark: 0.62, len: 1.6, hp: 320, wet: 0.5 } : { decay: 0.3, dark: 0.86, len: 0.5, hp: 180, wet: 0.22 };
        const input = c.createGain();
        const hp = c.createBiquadFilter();
        hp.type = 'highpass'; hp.frequency.value = cfg.hp; hp.Q.value = 0.5;   // pas de boue dans le grave
        const conv = c.createConvolver();
        conv.buffer = makeImpulse(c, cfg);
        const wet = c.createGain();
        wet.gain.value = cfg.wet;
        input.connect(hp); hp.connect(conv); conv.connect(wet); wet.connect(net.master);
        net.reverbs[p] = { input };
      }
      return net;
    }

    // Sons de navigation : retourne false quand il n'y a rien à jouer.
    function playNav(c, name, extra) {
      const p = pack();
      const styled = STYLE_PACKS.includes(p);
      const n = network(c, p);
      setParam(n.master.gain, volumeGain(volume()), c.currentTime || 0, 0.015);
      const type = NAV[name] || EXTRA[name];
      const dir = extra && Number(extra.dir) > 0 ? 1 : extra && Number(extra.dir) < 0 ? -1 : 0;
      const t0 = (c.currentTime || 0) + 0.005;
      const tms = now();
      const rapid = type === 'move' ? Math.max(0, Math.min(1, (145 - (tms - lastMoveAt)) / 145)) : 0;
      if (type === 'move') {
        lastMoveAt = tms;
        const moves = active.filter(a => a.kind === 'move' && !a.dead);
        while (moves.length >= MAX_MOVES) {   // au-delà de trois déplacements simultanés, le plus ancien s'éteint en fondu rapide
          const old = moves.shift();
          old.dead = true;
          setParam(old.ev.gain, 0, c.currentTime || 0, 0.008);
        }
      }
      const ev = c.createGain();
      const post = typeof c.createStereoPanner === 'function' ? c.createStereoPanner() : c.createGain();
      if (post.pan) post.pan.value = type === 'move' ? dir * 0.12 : 0;
      ev.connect(post); post.connect(n.dry);
      let send = null;
      let tail = 0;
      if (styled) {   // 2.0.1 : les sons du style (leur propre espace), vers le volume d'Omni
        if (o.styles) tail = o.styles.play(p, c, n.master, type, { dir, key: extra && extra.key, pos: extra && extra.pos });
        if (!tail) { try { ev.disconnect(); post.disconnect(); } catch (e) { /* déjà détaché */ } return false; }
      } else if (sets[p]) {
        const key = extra && SAMPLE_FILES[extra.key] && /^(up|down|left|right)$/.test(extra.key) ? extra.key : dir < 0 ? 'left' : 'right';
        tail = playSample(c, ev, p, type === 'move' ? key : type);   // la réverbération est déjà dans le fichier
      }
      if (!tail) {
        if (EXTRA[name]) { try { ev.disconnect(); post.disconnect(); } catch (e) { /* déjà détaché */ } return false; }
        const rv = n.reverbs[p];
        if (rv) {
          send = c.createGain();
          send.gain.value = type === 'confirm' || type === 'switch' ? 1 : type === 'move' ? 0.55 : 0.8;
          post.connect(send); send.connect(rv.input);
        }
        tail = (p === 'ps5' ? synthPs5 : synthXbox)(c, ev, t0, type, 1, dir, rapid);
      }
      const rec = { kind: type, ev, dead: false };
      active.push(rec);
      const timer = setTimeout(() => {
        try { ev.disconnect(); post.disconnect(); if (send) send.disconnect(); } catch (e) { /* déjà détaché */ }
        const i = active.indexOf(rec);
        if (i >= 0) active.splice(i, 1);
      }, (tail + 0.3) * 1000);
      if (timer && typeof timer.unref === 'function') timer.unref();
      return true;
    }

    // Sons simples du changement de mode.
    function playTransition(c, name, vol) {
      const master = transitionGain(vol);
      const t0 = c.currentTime || 0;
      for (const n of TRANSITION[name]) {
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = n.type || 'sine';
        osc.frequency.setValueAtTime(n.f, t0 + n.at);
        if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, t0 + n.at + n.d);
        gain.gain.setValueAtTime(0.0001, t0 + n.at);
        gain.gain.exponentialRampToValueAtTime(master * n.g, t0 + n.at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.d);
        osc.connect(gain);
        gain.connect(c.destination);
        osc.start(t0 + n.at);
        osc.stop(t0 + n.at + n.d + 0.02);
      }
    }

    // Retourne true si un son a été lancé. « extra » : { dir } = -1 (gauche, haut), +1 (droite, bas), pour la nuance de hauteur et le léger panoramique ;
    // { key } = 'up' | 'down' | 'left' | 'right' pour le son enregistré du déplacement. Les sons « edge », « open », « close » et « launch »
    // n'existent qu'avec le pack « ps5 » enregistré : ailleurs, play() retourne false et l'appelant garde son son habituel.
    function play(name, extra) {
      if (broken) return false;
      if (!NAV[name] && !TRANSITION[name] && !EXTRA[name]) return false;
      if (EXTRA[name] && !STYLE_PACKS.includes(pack()) && !sampleFiles(pack(), name).length) return false;
      const vol = volume();
      if (!vol) return false;
      const t = now();
      if (lastAt[name] !== undefined && t - lastAt[name] < (MIN_GAP_MS[name] || 0)) return false;
      const c = context();
      if (!c) return false;
      try {
        if (c.state === 'suspended' && typeof c.resume === 'function') {
          const r = c.resume();
          if (r && typeof r.catch === 'function') r.catch(() => { /* pas de périphérique audio */ });
        }
        if (TRANSITION[name]) playTransition(c, name, vol); else if (!playNav(c, name, extra)) return false;
        lastAt[name] = t;
        if (name === 'launch') lastAt.ok = t;   // le bouton « Jouer » ne fait pas entendre en plus le son de validation
        return true;
      } catch (e) {
        return false;   // un son raté ne doit jamais gêner la navigation
      }
    }

    return { play };
  }

  return { PACKS, STYLE_PACKS, DEFAULT_PACK, DEFAULT_VOLUME, LEVEL_VOLUME, LEVEL_IDS, TRANSITION, NAV, EXTRA, SAMPLE_FILES, normalizePack, normalizeLevel, cleanVolume, volumeToLevel, volumeGain, transitionGain, create };
});
