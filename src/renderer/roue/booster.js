// « Booster » de la Roue des choix (1.1.4, demandé) : un paquet de 10 cartes qu'on déchire. La carte gagnante est tirée AVANT, avec les mêmes
// chances que sur la roue (poids et Soirée) ; les autres sont prises au hasard parmi les autres choix (en double s'il y en a peu).
// Sons fabriqués par le programme (aucun fichier) : déchirure, frottement, pose, carte gagnante.
// 1.3.3 (demandé) : chaque carte a une rareté (shared/rarity.js).
// 1.3.4 (demandé) : depuis la Roue, rien ne rejoint la collection (cartes communes ou peu communes, gagnante « Rare »). Le même paquet sert
// aux boosters de « Pour toi › Collection de cartes » : là, Omni tire les 10 jeux au moment de la déchirure et les garde.
(function (factory) {
  'use strict';
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else { window.OmniBoosterLib = lib; if (window.OmniRoue) lib.start(); }
})(function () {
  'use strict';
  const SIZE = 10;

  // Entier au hasard dans [0, n[, sans biais.
  function randomInt(n, source) {
    const c = source || crypto;
    const limit = 0x100000000 - (0x100000000 % n), box = new Uint32Array(1);
    do c.getRandomValues(box); while (box[0] >= limit);
    return box[0] % n;
  }

  // Le paquet : d'abord les autres cartes (au hasard), puis les gagnantes. « total » : nombre de choix ; « winners » : leurs numéros.
  // Assez de choix : les 9 autres sont différentes et sans le gagnant. Peu de choix : des doublons de TOUS les choix (gagnant compris),
  // sinon on devinerait la fin. Le tirage, lui, est fait avant : ces cartes ne changent rien aux chances.
  function buildDeck(total, winners, pick) {
    const rnd = pick || randomInt;
    const win = winners.slice(0, SIZE);
    const need = SIZE - win.length;
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    const all = [];
    for (let i = 0; i < total; i++) all.push(i);
    const others = all.filter(i => !winners.includes(i));
    let fill = [];
    if (others.length >= need) fill = shuffle(others).slice(0, need);
    else {
      while (fill.length < need) fill = fill.concat(shuffle(all.slice()));
      fill.length = need;
      shuffle(fill);
    }
    return fill.concat(win);
  }

  // Une rareté par carte du paquet de la Roue ; les gagnantes (les dernières) sont « Rare », les autres en dessous.
  function dealRarities(nWin, R, pick) {
    const rnd = pick || randomInt;
    return Array.from({ length: SIZE }, (_, i) => (i >= SIZE - nWin ? R.WHEEL_WIN : R.draw(rnd, null, R.WHEEL_MAX)));
  }
  const TINTS = ['#6c7ae0', '#e0709a', '#46b3a8', '#d99a4e', '#8b6fd6', '#4f9ddb', '#c96b6b', '#6fae5c', '#b98ad0', '#5aa3b8'];

  // ---------- les sons ----------
  function sounds(ctx, out) {
    const noiseBuffer = (seconds, shape) => {
      const buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (shape ? shape(i / d.length, i) : 1);
      return buf;
    };
    const play = (buffer, at, nodes) => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      let last = s;
      for (const n of nodes) { last.connect(n); last = n; }
      last.connect(out);
      s.start(at);
    };
    const filter = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; };
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const tone = (f, at, dur, vol, type, to, attack) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f, at);
      if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(vol, at + (attack || 0.008));
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g); g.connect(out);
      o.start(at); o.stop(at + dur + 0.05);
    };
    // papier d'aluminium qui se déchire : des centaines de petits craquements irréguliers
    const tear = (at, dur, vol) => {
      let level = 0.3, left = 0;
      const buf = noiseBuffer(dur, (t) => {
        if (left-- <= 0) { left = 20 + Math.floor(Math.random() * 180); const r = Math.random(); level = r * r * r * 1.6 + 0.08; }
        return level * Math.min(1, t * 25) * Math.min(1, (1 - t) * 6);
      });
      const hp = filter('highpass', 900), peak = filter('peaking', 3400, 0.9);
      peak.gain.value = 9;
      play(buf, at, [hp, peak, gain(vol || 0.42)]);
    };
    const crinkle = (at) => tear(at, 0.09, 0.3);
    // une carte qui frotte contre les autres
    const swish = (at, dur, vol) => {
      const d = dur || 0.2;
      const bp = filter('bandpass', 1600, 0.8);
      bp.frequency.setValueAtTime(1400, at);
      bp.frequency.exponentialRampToValueAtTime(4600, at + d);
      play(noiseBuffer(d, (t) => Math.pow(Math.sin(Math.PI * t), 1.5) * (0.7 + 0.3 * Math.random())), at, [bp, gain(vol || 0.45)]);
    };
    // une carte posée sur la table
    const place = (at) => {
      play(noiseBuffer(0.06, (t) => Math.pow(1 - t, 4)), at, [filter('lowpass', 2400), gain(0.6)]);
      tone(170, at, 0.09, 0.22, 'sine', 80, 0.003);
    };
    // la montée avant la dernière carte
    const rise = (at, dur) => {
      const bp = filter('bandpass', 400, 2);
      bp.frequency.setValueAtTime(300, at);
      bp.frequency.exponentialRampToValueAtTime(5200, at + dur);
      play(noiseBuffer(dur, (t) => t * t), at, [bp, gain(0.35)]);
      tone(220, at, dur, 0.09, 'triangle', 880, dur * 0.9);
    };
    // la carte gagnante : un coup sourd, un arpège de clochettes et des éclats
    const win = (at) => {
      tone(130, at, 0.5, 0.35, 'sine', 45, 0.004);
      [659.25, 987.77, 1318.5, 1661.2, 1975.5].forEach((f, i) => {
        tone(f, at + 0.03 + i * 0.075, 1.1, 0.12, 'sine');
        tone(f * 2.005, at + 0.03 + i * 0.075, 0.5, 0.035, 'sine');
      });
      [329.63, 415.3, 493.88].forEach(f => tone(f, at + 0.4, 1.4, 0.06, 'triangle', 0, 0.1));
      for (let i = 0; i < 14; i++) tone(2600 + Math.random() * 3200, at + 0.3 + i * 0.07 + Math.random() * 0.04, 0.12, 0.028, 'sine');
    };
    return { tear, crinkle, swish, place, rise, win };
  }

  // ---------- l'écran du booster (dans la page de la roue) ----------
  function start() {
    const T = window.OmniTr || ((s) => s);
    const R = window.OmniRarity;
    const consoleMode = window.OmniRoue.mode === 'console';
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; e.setAttribute('data-omni', ''); return e; };
    const isBooster = () => S.mode === 'cards' && S.animCards === 'c';
    let ui = null;       // le booster affiché
    let kit = null, kitCtx = null;
    const snd = () => {
      if (typeof audio === 'undefined' || !audio || !$('optSound').checked) return null;
      if (kitCtx !== audio) {
        kitCtx = audio;
        const comp = audio.createDynamicsCompressor();
        const master = audio.createGain();
        master.gain.value = 0.75;
        master.connect(comp); comp.connect(audio.destination);
        kit = sounds(audio, master);
      }
      return kit;
    };
    const play = (name, ...args) => { const k = snd(); if (k) k[name](audio.currentTime + 0.01, ...args); };
    const still = () => (typeof REDUCE !== 'undefined' && REDUCE ? 0.3 : 1);

    // ----- la roue : les changements -----
    EFFECTS.cards.opts.push(['c', 'Booster', 'paquet de 10 cartes']);
    const baseLabel = spinLabel;
    spinLabel = function () { return isBooster() ? 'Ouvrir un booster' : baseLabel(); };
    const baseIdle = idleHTML;
    idleHTML = function () {
      if (!isBooster()) return baseIdle();
      idleOn = true;
      return '<div class="altmsg">' + ic('card', 'bigic') + '</div><div class="altmsg">' + T('Appuyez sur « Ouvrir un booster »') + '</div>';
    };
    const baseCardsIdle = cardsIdle;
    cardsIdle = function () { if (!isBooster()) baseCardsIdle(); };
    const baseRun = runAlt;
    // Tournoi (un choix éliminé à chaque tour) : l'animation habituelle des cartes.
    runAlt = function () { if (isBooster() && !chain && options.length) open(); else baseRun(); };
    const baseFanfare = fanfare;
    fanfare = function () { if (!ui) baseFanfare(); };
    const baseSync = syncMode;
    syncMode = function () { if (ui && !ui.external && ui.phase === 'done' && !isBooster()) close(); baseSync(); };

    // ----- ouverture -----
    function open() {
      const several = S.nb > 1 && options.length > 1;
      const winners = several ? drawHand(Math.min(S.nb, options.length, SIZE)) : [pickIdx()];
      const deck = buildDeck(options.length, winners, randomInt);
      const run = {
        winners, deck, rarities: dealRarities(winners.length, R), phase: 'sealed', fast: false, pending: [], cards: {}, info: {}, fresh: [],
        names: deck.map(i => options[i]), colors: deck.map(i => colorFor(i, options.length)), wheel: lastSeg(currentWheel), nWin: winners.length, dead: false
      };
      mount(run);
    }
    // 1.3.4 : un booster de la collection. Le paquet est fermé : rien n'est tiré (ni compté) avant qu'on le déchire.
    function show() {
      mount({
        external: true, winners: [], deck: Array.from({ length: SIZE }, (_, i) => i), rarities: [], phase: 'sealed', fast: false, pending: [], cards: {}, info: {}, fresh: [],
        names: [], colors: TINTS, wheel: T('Ta collection'), nWin: 1, dead: false
      });
    }
    // 2.0.1 : le logo du booster a sa propre copie, DANS le booster. Toujours aux couleurs d'Omni (celui du centre de la roue suit la palette de la roue),
    // et visible : quand le reste de la page est caché (booster seul), le découpage défini dehors ne marchait plus et toute l'orbite passait derrière l'anneau.
    function ownMark() {
      const sym = $('omni-mark');
      const holder = mk('div', 'bo-defs');
      holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
      holder.innerHTML = '<svg width="0" height="0" aria-hidden="true" focusable="false"><defs>' +
        '<linearGradient id="bo-omni-g" x1="15%" y1="15%" x2="85%" y2="85%"><stop offset="0" stop-color="#00f0ff"/><stop offset=".5" stop-color="#3b82f6"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient>' +
        '<clipPath id="bo-omni-front"><rect x="-20" y="100" width="240" height="120"/></clipPath>' +
        '<symbol id="bo-omni-mark" viewBox="0 0 200 200">' + (sym ? sym.innerHTML.replace(/#omni-g\b/g, '#bo-omni-g').replace(/#omni-front\b/g, '#bo-omni-front') : '') + '</symbol></defs></svg>';
      return holder;
    }
    function mount(run) {
      if (ui) { ui.dead = true; ui.root.remove(); }
      const root = mk('div'); root.id = 'booster'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Booster');
      const head = mk('div', 'bo-head');
      const name = mk('span', 'bo-wheel', run.wheel); name.setAttribute('data-notr', '');
      head.append(mk('b', null, 'Booster'), name);
      const scene = mk('div', 'bo-scene');
      const canvas = mk('canvas', 'bo-pack');
      scene.appendChild(canvas);
      const status = mk('div', 'bo-status', ''); status.setAttribute('role', 'status');
      const actions = mk('div', 'bo-actions');
      const button = (id, label, fn, cls) => { const b = mk('button', 'btn-action' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.id = id; b.addEventListener('click', fn); actions.appendChild(b); return b; };
      Object.assign(run, { root, scene, canvas, status });
      run.tear = button('bo-tear', 'Déchirer le paquet', () => tear(0), 'primary');
      run.skip = button('bo-skip', 'Passer à la dernière carte', () => skip());
      run.again = button('bo-again', run.external ? 'Ouvrir un autre booster' : 'Nouveau paquet', () => { if (run.external) show(); else { close(); spin(); } }, 'primary');
      run.shut = button('bo-close', 'Fermer', () => back());
      run.skip.hidden = run.again.hidden = true;
      root.append(ownMark(), head, scene, status, actions);
      document.body.appendChild(root);
      ui = run;
      initAudio();
      sizePack(run);
      run.logo = logoImage(() => paintPack(run, 0, 0));
      paintPack(run, 0, 0);
      dragToTear(run);
      if (!run.external) pictures(run);
      setTimeout(() => { if (ui === run) run.tear.focus({ preventScroll: true }); }, 40);
    }
    // jaquettes et genres des jeux de la bibliothèque (demandés à Omni : la page n'a pas le réseau)
    function pictures(run) {
      window.OmniRoue.ask('cards', { names: [...new Set(run.names)] }).then((r) => {
        if (!r || !r.ok || run.dead) return;
        run.info = r.cards || {};
        for (const k of Object.keys(run.cards)) fillArt(run, Number(k));
      });
    }
    // Booster de la collection : Omni tire et garde les cartes ; vrai si le paquet est plein.
    function draw(run) {
      return window.OmniRoue.ask('boosterOpen').then((r) => {
        run.left = (r && r.status) || {};
        if (!r || !r.ok || !Array.isArray(r.cards) || r.cards.length !== SIZE) return false;
        run.names = r.cards.map(c => String(c.name));
        run.rarities = r.cards.map(c => c.rarity);
        run.fresh = r.cards.map((c, i) => (c.isNew ? i : -1)).filter(i => i >= 0);
        run.meta = r.cards.map(c => c.info || {});   // 1.4.16 : ce que la carte affiche (temps de jeu, succès…)
        if (!run.dead) pictures(run);
        return true;
      });
    }

    function close() {
      if (!ui) return;
      const run = ui;
      run.dead = true;
      run.pending.forEach(f => f());
      ui = null;
      if (run.external) { window.OmniRoue.tell('exit'); return; }   // le paquet reste à l'écran pendant le retour à la collection
      run.root.remove();
      showIdle();
    }
    // B / Échap : paquet fermé = on renonce ; en cours = dernière carte ; fini = on ferme.
    function back() {
      if (!ui) return false;
      if (ui.phase === 'sealed') { const wheel = !ui.external; close(); if (wheel) setSpinning(false); return true; }
      if (ui.phase !== 'done') { skip(); return true; }
      close();
      return true;
    }
    function skip() {
      if (!ui || ui.phase === 'done') return;
      ui.fast = true;
      const list = ui.pending; ui.pending = [];
      list.forEach(f => f());
    }
    const wait = (run, ms) => new Promise((resolve) => {
      if (run.fast || run.dead) { resolve(); return; }
      const t = setTimeout(resolve, ms * still());
      run.pending.push(() => { clearTimeout(t); resolve(); });
    });

    // ----- le paquet (dessiné) -----
    function sizePack(run) {
      const box = run.scene.getBoundingClientRect();
      const h = Math.max(220, Math.min(box.height * 0.82, 470)), w = Math.round(h * 0.68);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      run.pw = w; run.ph = Math.round(h); run.cwidth = Math.round(w * 2); run.cheight = Math.round(h * 1.24);
      run.ox = (run.cwidth - w) / 2; run.oy = run.cheight - run.ph - 4;
      run.canvas.width = run.cwidth * dpr; run.canvas.height = run.cheight * dpr;
      run.canvas.style.width = run.cwidth + 'px'; run.canvas.style.height = run.cheight + 'px';
      run.dpr = dpr;
      const top = run.ph * 0.15;
      run.jag = [];
      for (let i = 0; i <= 24; i++) run.jag.push([run.pw * i / 24, top + (Math.random() - 0.5) * 9]);
      run.top = top;
      run.bits = [];
    }
    function logoImage(ready) {
      const sym = $('bo-omni-mark'), g = $('bo-omni-g'), clip = $('bo-omni-front');
      if (!sym || !g || !clip) return null;
      const img = new Image();
      img.onload = ready;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="400" height="400"><defs>' +
        g.outerHTML + clip.outerHTML + '</defs>' + sym.innerHTML.replace(/currentColor/g, '#eef2ff') + '</svg>');
      return img;
    }
    function drawFoil(x, run) {
      const w = run.pw, h = run.ph;
      const zig = Math.max(6, w / 26);
      x.beginPath();
      x.moveTo(0, zig / 2);
      for (let i = 0; i * zig < w; i++) { x.lineTo(i * zig + zig / 2, 0); x.lineTo(Math.min(w, (i + 1) * zig), zig / 2); }
      x.lineTo(w, h - zig / 2);
      for (let i = Math.ceil(w / zig); i > 0; i--) { x.lineTo(i * zig - zig / 2, h); x.lineTo((i - 1) * zig, h - zig / 2); }
      x.closePath();
      const g = x.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#151a35'); g.addColorStop(0.3, '#2b2f7a'); g.addColorStop(0.5, '#5b3aa8'); g.addColorStop(0.72, '#1d5f9c'); g.addColorStop(1, '#10142a');
      x.fillStyle = g; x.fill();
      x.save(); x.clip();
      for (const [at, a] of [[0.12, 0.18], [0.3, 0.08], [0.66, 0.14]]) {   // reflets du métal
        const s = x.createLinearGradient(w * at, 0, w * (at + 0.2), h * 0.25);
        s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(0.5, 'rgba(255,255,255,' + a + ')'); s.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = s; x.fillRect(0, 0, w, h);
      }
      x.fillStyle = 'rgba(0,0,0,.28)'; x.fillRect(0, 0, w, zig * 1.4); x.fillRect(0, h - zig * 1.4, w, zig * 1.4);
      x.restore();
      const font = 'Outfit, Inter, sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.setLineDash([5, 5]); x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 1.5;
      x.beginPath(); x.moveTo(w * 0.05, run.top); x.lineTo(w * 0.95, run.top); x.stroke(); x.setLineDash([]);
      x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '700 ' + Math.round(w * 0.05) + 'px ' + font;
      x.fillText(T('DÉCHIRE ICI') + '  ▸', w / 2, run.top - w * 0.055);
      if (run.logo && run.logo.complete && run.logo.naturalWidth) x.drawImage(run.logo, w * 0.2, h * 0.24, w * 0.6, w * 0.6);
      x.fillStyle = '#fff'; x.font = '900 ' + Math.round(w * 0.17) + 'px ' + font;
      x.fillText('OMNI', w / 2, h * 0.7);
      x.font = '700 ' + Math.round(w * 0.085) + 'px ' + font; x.fillStyle = '#9fe8ff';
      x.fillText('BOOSTER', w / 2, h * 0.785);
      x.font = '600 ' + Math.round(w * 0.055) + 'px ' + font; x.fillStyle = 'rgba(255,255,255,.75)';
      x.fillText(SIZE + ' ' + T('CARTES'), w / 2, h * 0.86);
    }
    const clipJag = (x, run, from, to, above) => {
      x.beginPath();
      const pts = [[from, yAt(run, from)]].concat(run.jag.filter(p => p[0] > from && p[0] < to), [[to, yAt(run, to)]]);
      x.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts) x.lineTo(p[0], p[1]);
      x.lineTo(to, above ? -20 : run.ph + 20);
      x.lineTo(from, above ? -20 : run.ph + 20);
      x.closePath(); x.clip();
    };
    const yAt = (run, px) => {
      const j = run.jag, i = Math.max(1, j.findIndex(p => p[0] >= px));
      const a = j[i - 1], b = j[i] || j[j.length - 1];
      return a[1] + (b[1] - a[1]) * ((px - a[0]) / ((b[0] - a[0]) || 1));
    };
    const edge = (x, run, from, to) => {
      x.beginPath();
      x.moveTo(from, yAt(run, from));
      for (const p of run.jag) if (p[0] > from && p[0] < to) x.lineTo(p[0], p[1]);
      x.lineTo(to, yAt(run, to));
      x.strokeStyle = '#e9ecff'; x.lineWidth = 2.5; x.stroke();
    };
    // p : avancée de la déchirure (0 à 1) ; fly : la bande arrachée s'envole (0 à 1).
    function paintPack(run, p, fly) {
      const x = run.canvas.getContext('2d');
      x.setTransform(run.dpr, 0, 0, run.dpr, 0, 0);
      x.clearRect(0, 0, run.cwidth, run.cheight);
      x.translate(run.ox, run.oy);
      if (p <= 0) { drawFoil(x, run); return; }
      const front = run.pw * p;
      x.save(); clipJag(x, run, 0, run.pw, false); drawFoil(x, run); x.restore();
      // la lumière qui sort de l'ouverture
      const glow = x.createLinearGradient(0, run.top - 46, 0, run.top + 8);
      glow.addColorStop(0, 'rgba(255,236,170,0)'); glow.addColorStop(1, 'rgba(255,236,170,.9)');
      x.fillStyle = glow; x.fillRect(2, run.top - 46, Math.max(0, front - 4), 52);
      edge(x, run, 0, front);
      if (p < 1) { x.save(); clipJag(x, run, front, run.pw, true); drawFoil(x, run); x.restore(); }
      // la bande arrachée : elle se soulève derrière le point de déchirure, puis s'envole
      x.save();
      x.globalAlpha = 1 - fly;
      x.translate(front + fly * run.pw * 0.55, run.top - fly * run.ph * 0.22 - Math.sin(Math.PI * Math.min(1, p)) * 6);
      x.rotate(0.16 + 0.34 * p + fly * 1.3);
      x.translate(-front, -run.top);
      clipJag(x, run, 0, front, true);
      drawFoil(x, run);
      edge(x, run, 0, front);
      x.restore();
      for (const b of run.bits) {
        x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.globalAlpha = Math.max(0, b.life);
        x.fillStyle = b.c; x.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); x.restore();
      }
    }
    function stepBits(run, front, spawn) {
      if (spawn) for (let i = 0; i < 3; i++) run.bits.push({ x: front, y: run.top, vx: (Math.random() - 0.3) * 3.4, vy: -Math.random() * 3 - 0.6, r: Math.random() * 6, s: 4 + Math.random() * 6, life: 1, c: ['#fff', '#9fe8ff', '#c9b6ff', '#ffe9a8'][i + (front | 0) % 2] });
      for (const b of run.bits) { b.x += b.vx; b.y += b.vy; b.vy += 0.19; b.r += 0.2; b.life -= 0.022; }
      run.bits = run.bits.filter(b => b.life > 0);
    }
    // La déchirure peut aussi se faire en glissant le doigt ou la souris le long du haut du paquet.
    function dragToTear(run) {
      let start = null, p = 0, lastSound = 0;
      const at = (e) => (e.clientX - run.canvas.getBoundingClientRect().left - run.ox) / run.pw;
      run.canvas.addEventListener('pointerdown', (e) => {
        if (run.phase !== 'sealed') return;
        start = e.clientX; p = 0;
        try { run.canvas.setPointerCapture(e.pointerId); } catch (err) { /* sans capture */ }
      });
      run.canvas.addEventListener('pointermove', (e) => {
        if (start === null || run.phase !== 'sealed' || e.clientX - start < 6) return;
        const next = Math.max(p, Math.min(1, at(e)));
        if (next - lastSound > 0.07) { lastSound = next; play('crinkle'); }
        p = next;
        stepBits(run, run.pw * p, true);
        paintPack(run, p, 0);
        if (p >= 0.98) { start = null; tear(1); }
      });
      run.canvas.addEventListener('pointerup', () => {
        if (start === null || run.phase !== 'sealed') return;
        start = null;
        if (p === 0) tear(0); else if (p > 0.5) tear(p); else { p = 0; lastSound = 0; run.bits = []; paintPack(run, 0, 0); }
      });
    }

    function tear(from) {
      const run = ui;
      if (!run || run.phase !== 'sealed') return;
      run.phase = 'open';
      if (run.external) run.drawing = draw(run);
      run.tear.hidden = true; run.skip.hidden = false; run.shut.hidden = true;
      run.skip.focus({ preventScroll: true });
      const dur = 1100 * (1 - from) * still();
      if (from < 0.9) play('tear', Math.max(0.25, dur / 1000), 0.42);
      const t0 = performance.now();
      const frame = () => {
        if (run.dead) return;
        const k = run.fast || !dur ? 1 : Math.min(1, (performance.now() - t0) / dur);
        const p = from + (1 - from) * (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
        stepBits(run, run.pw * p, k < 1);
        paintPack(run, p, 0);
        if (k < 1) requestAnimationFrame(frame); else flyAway(run);
      };
      requestAnimationFrame(frame);
    }
    function flyAway(run) {
      const t0 = performance.now();
      const dur = 450 * still();
      play('swish', 0.3, 0.35);
      const frame = () => {
        if (run.dead) return;
        const k = run.fast ? 1 : Math.min(1, (performance.now() - t0) / dur);
        stepBits(run, run.pw, false);
        paintPack(run, 1, k);
        if (k < 1) requestAnimationFrame(frame); else reveal(run);
      };
      requestAnimationFrame(frame);
    }

    // ----- les cartes -----
    function fit(el) {
      let px = parseFloat(getComputedStyle(el).fontSize);
      while ((el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && px > 10) { px -= 1; el.style.fontSize = px + 'px'; }
    }
    function fillArt(run, i) {
      const card = run.cards[i];
      if (!card) return;
      const info = run.info[run.names[i]];
      if (run.external) { fillTcg(card, info); return; }
      const art = card.querySelector('.bo-art'), moves = card.querySelector('.bo-moves');
      if (info && info.image && /^data:image\//.test(info.image) && !art.querySelector('img')) {
        const img = mk('img'); img.alt = ''; img.src = info.image;
        art.textContent = '';
        art.appendChild(img);
        art.classList.add('cover');
      }
      moves.textContent = '';
      const list = info && info.genres && info.genres.length ? info.genres : [info ? 'Jeu de ta bibliothèque' : 'Choix de la roue'];
      for (const g of list.slice(0, run.winners.includes(run.deck[i]) ? 3 : 4)) {
        const row = mk('div', 'bo-move');
        row.append(mk('i'), mk('span', null, g));
        moves.appendChild(row);
      }
    }
    // 1.4.16 (demandé) : le booster de la collection montre les mêmes cartes que la page « Cartes » (shared/tcg.js).
    function omniSvg() {
      const holder = mk('div');
      holder.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true"><use href="#bo-omni-mark"/></svg>';
      return holder.firstElementChild;
    }
    function fillTcg(card, info) {
      const art = card.querySelector('.tcg-art');
      if (!art || art.querySelector('img') || !info || !info.image || !/^data:image\//.test(info.image)) return;
      const img = mk('img'); img.alt = ''; img.src = info.image;
      const sign = art.querySelector('svg');
      if (sign) sign.remove();
      art.insertBefore(img, art.firstChild);
    }
    function makeTcg(run, i, rar) {
      const card = mk('div', 'bo-card bo-tcg rar-' + rar.id);
      card.style.setProperty('--card', run.colors[i]);
      const inner = mk('div', 'bo-inner');
      const backFace = mk('div', 'bo-back');
      backFace.appendChild(window.OmniTcg.back(omniSvg()));
      const face = mk('div', 'bo-face');
      const m = (run.meta && run.meta[i]) || {};
      face.appendChild(window.OmniTcg.card({
        rarity: rar, full: R.fullArt(rar.id), title: run.names[i], art: omniSvg(), genre: m.genre, launchers: m.launchers, hours: m.hours,
        ach: m.ach, lastPlayed: m.lastPlayed, num: m.num, of: m.of, copies: m.copies, t: T, logo: rar.id === 'omni' ? omniSvg() : null
      }));
      if (run.fresh.includes(i)) face.appendChild(mk('div', 'bo-new', 'NOUVELLE'));
      inner.append(backFace, face);
      card.appendChild(inner);
      run.cards[i] = card;
      return card;
    }
    // La carte qu'on regarde bouge (reflets, couleurs) ; celles rangées en dessous restent immobiles.
    const live = (card, on) => { const c = card.querySelector('.bo-face > .tcg'); if (c) c.classList.toggle('live', on); };
    function makeCard(run, i, winner) {
      const rar = R.get(run.rarities[i]);
      if (run.external) return makeTcg(run, i, rar);
      const card = mk('div', 'bo-card rar-' + rar.id + (R.fullArt(rar.id) ? ' full' : '') + (winner ? ' win' : ''));
      card.style.setProperty('--card', run.colors[i]);
      const inner = mk('div', 'bo-inner');
      const backFace = mk('div', 'bo-back');
      backFace.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true"><use href="#bo-omni-mark"/></svg>';
      backFace.appendChild(mk('span', null, 'OMNI'));
      const face = mk('div', 'bo-face');
      const art = mk('div', 'bo-art');
      art.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true"><use href="#bo-omni-mark"/></svg>';
      const title = mk('div', 'bo-name');
      const span = mk('span', null, run.names[i]); span.setAttribute('data-notr', '');
      title.appendChild(span);
      const moves = mk('div', 'bo-moves');
      const foot = mk('div', 'bo-foot');
      const num = mk('span', null, String(i + 1).padStart(2, '0') + ' / ' + SIZE); num.setAttribute('data-notr', '');
      const badge = mk('span', 'bo-rar');
      badge.append(mk('i', null, rar.mark), mk('span', null, rar.name));
      foot.append(badge, num);
      face.append(art, title, moves, foot);
      if (R.index(rar.id) >= R.index('holo')) face.appendChild(mk('div', 'bo-holo'));
      if (rar.id === 'omni') face.appendChild(orbit());
      if (winner && !run.external) face.appendChild(mk('div', 'bo-ribbon', 'GAGNANTE'));
      if (run.fresh.includes(i)) face.appendChild(mk('div', 'bo-new', 'NOUVELLE'));
      inner.append(backFace, face);
      card.appendChild(inner);
      run.cards[i] = card;
      return card;
    }
    // La carte « Omni » : un satellite tourne autour du logo.
    function orbit() {
      const o = mk('div', 'bo-orbit');
      o.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true"><use href="#bo-omni-mark"/></svg>';
      o.append(mk('i'));
      return o;
    }
    const place = (card, x, y, s, turned) => {
      card.style.transform = 'translate(-50%, -50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + s.toFixed(3) + ')';
      card.classList.toggle('turned', !!turned);
    };
    async function reveal(run) {
      if (run.dead) return;
      if (run.external) {
        const ok = await run.drawing;
        if (run.dead) return;
        if (!ok) {
          run.phase = 'done';
          run.canvas.hidden = true; run.skip.hidden = true; run.shut.hidden = false;
          run.status.textContent = 'Pas de booster disponible pour le moment.';
          run.shut.focus({ preventScroll: true });
          return;
        }
      }
      const box = run.scene.getBoundingClientRect();
      const W = box.width, H = box.height;
      const ch = Math.max(230, Math.min(H * 0.72, 440)), cw = ch * (run.external ? 5 / 7 : 0.69);
      run.root.style.setProperty('--cw', cw + 'px');
      run.root.style.setProperty('--ch', ch + 'px');
      const first = SIZE - run.nWin;                              // les gagnantes sont à la fin
      const small = Math.min((H * 0.2) / ch, (W - 30) / (cw * Math.max(1, first) * 1.06));
      const trayY = H / 2 - (ch * small) / 2 - 2;
      const midY = -(ch * small) / 2 - 4;
      const bigScale = Math.min(1, (H - ch * small - 14) / ch);
      const trayX = (k) => (k - (first - 1) / 2) * cw * small * 1.06;
      const fade = run.canvas.animate([{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: 'translate(-50%,10%)', opacity: 0 }], { duration: run.fast ? 1 : 520 * still(), fill: 'forwards', delay: run.fast ? 0 : 220 * still() });
      fade.onfinish = () => { run.canvas.hidden = true; };
      for (let i = SIZE - 1; i >= 0; i--) {                       // la pile, face cachée, la première carte au-dessus
        const card = makeCard(run, i, i >= first);
        fillArt(run, i);
        card.style.zIndex = String(SIZE - i + 2);
        place(card, 0, H * 0.18, bigScale * 0.7, false);
        run.scene.appendChild(card);
      }
      play('swish', 0.45, 0.4);
      await wait(run, 40);
      for (let i = 0; i < SIZE; i++) place(run.cards[i], -i * 1.2, midY - i * 1.2, bigScale, false);
      await wait(run, 650);
      for (let i = 0; i < first; i++) {
        if (run.dead) return;
        const card = run.cards[i];
        // 1.4.16 (demandé) : dans le booster de la collection, on retourne une par une et on s'arrête sur les rares.
        const rank = run.external ? R.index(run.rarities[i]) : 0;
        run.status.textContent = T('Carte') + ' ' + (i + 1) + ' / ' + SIZE;
        card.style.zIndex = '40';
        if (rank >= R.index('holo') && !run.fast) {
          card.classList.add('charging');
          play('rise', 0.6);
          await wait(run, 620);
          card.classList.remove('charging');
          if (run.dead) return;
        }
        if (!run.fast) play('swish', 0.2);
        place(card, 0, midY - 14, bigScale, true);
        live(card, true);
        await wait(run, 90);
        for (const el of card.querySelectorAll('.bo-name span')) fit(el);
        if (rank >= R.index('holo') && !run.fast) { play('win'); burst(run, midY - 14); }
        await wait(run, 620 + (rank >= R.index('fullart') ? 1500 : rank >= R.index('holo') ? 1000 : rank >= R.index('rare') ? 500 : 0));
        live(card, false);
        card.style.zIndex = String(10 + i);
        place(card, trayX(i), trayY, small, true);
        if (!run.fast) play('place');
        await wait(run, 260);
      }
      run.phase = 'last';
      for (let i = first; i < SIZE; i++) {
        if (run.dead) return;
        const card = run.cards[i];
        run.status.textContent = 'La dernière carte…';
        card.style.zIndex = '60';
        card.classList.add('charging');
        const fast = run.fast; run.fast = false;                   // la gagnante se montre toujours avec son suspense
        play('rise', 1.1);
        await wait(run, 1150);
        if (run.dead) return;
        card.classList.remove('charging');
        place(card, 0, midY, bigScale, true);
        live(card, true);
        play('swish', 0.35, 0.55);
        await wait(run, 300);
        for (const el of card.querySelectorAll('.bo-name span')) fit(el);
        play('win');
        burst(run, midY);
        await wait(run, i < SIZE - 1 ? 1300 : 500);
        run.fast = fast;
        if (run.nWin > 1) {                                        // plusieurs gagnantes : elles se rangent côte à côte
          const done = i - first + 1;
          const s = Math.min(bigScale, (W - 20) / (cw * done * 1.06));
          for (let j = 0; j < done; j++) place(run.cards[first + j], (j - (done - 1) / 2) * cw * s * 1.06, midY, s, true);
        }
      }
      if (run.dead) return;
      run.phase = 'done';
      if (run.external) {
        const left = run.left || {};
        run.status.setAttribute('data-notr', '');
        run.status.textContent = T('Ajoutées à ta collection') + ' · ' + T('Boosters en réserve') + ' : ' + (left.stock || 0) + ' · ' + T('Ouverts aujourd\'hui') + ' : ' + (left.opened || 0) + ' / ' + (left.max || 8) + (left.bonus ? ' · ' + T('Boosters d\'essai') + ' : ' + left.bonus : '');
        run.skip.hidden = true; run.again.hidden = !left.canOpen; run.shut.hidden = false;
        (left.canOpen ? run.again : run.shut).focus({ preventScroll: true });
        return;
      }
      // 1.1.5 : la carte gagnante est gardée pour l'image à partager, même une fois le booster fermé.
      const info = run.info[run.names[first]] || {};
      let picture = null;
      if (info.image && /^data:image\//.test(info.image)) { picture = new Image(); picture.src = info.image; }
      window.OmniBooster.last = { name: run.names[first], color: run.colors[first], picture, genres: (info.genres || []).slice(0, 3), wheel: run.wheel, rarity: R.get(run.rarities[first]).name };
      run.status.setAttribute('data-notr', '');
      run.status.textContent = run.winners.map(i => options[i]).join(' • ');
      run.skip.hidden = true; run.again.hidden = false; run.shut.hidden = false;
      run.again.focus({ preventScroll: true });
      if (run.winners.length > 1) settleHand(run.winners.slice()); else settle(run.winners[0]);
    }
    function burst(run, y) {
      const rays = mk('div', 'bo-rays');
      rays.style.top = 'calc(50% + ' + y + 'px)';
      run.scene.appendChild(rays);
      for (let i = 0; i < 34; i++) {
        const s = mk('i', 'bo-spark');
        const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * Math.min(280, run.scene.clientWidth / 2);
        s.style.top = 'calc(50% + ' + y + 'px)';
        s.style.setProperty('--x', (Math.cos(a) * d).toFixed(0) + 'px');
        s.style.setProperty('--y', (Math.sin(a) * d).toFixed(0) + 'px');
        s.style.background = ['#fff', '#ffe27a', '#9fe8ff', '#ff9ee5', '#b6ff9e'][i % 5];
        s.style.animationDelay = (Math.random() * 0.25).toFixed(2) + 's';
        run.scene.appendChild(s);
        setTimeout(() => s.remove(), 1900);
      }
    }

    if (!consoleMode) {
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !ui) return;
        e.preventDefault(); e.stopImmediatePropagation();
        back();
      }, true);
    }
    // La sélection revient sur le bouton utile du paquet (manette).
    const focus = () => {
      if (!ui) return;
      const b = ui.phase === 'sealed' ? ui.tear : !ui.again.hidden ? ui.again : !ui.shut.hidden ? ui.shut : ui.skip;
      b.focus({ preventScroll: true });
    };
    window.OmniBooster = { back, close, focus, isOpen: () => !!ui };
    $('animCards').value = S.animCards || 'a';
    syncMode();
    // 1.3.4 : page ouverte depuis la collection (« &booster=1 ») : le paquet s'affiche tout de suite.
    if (document.documentElement.classList.contains('omni-booster-only')) show();
  }

  return { SIZE, randomInt, buildDeck, dealRarities, sounds, start };
});
