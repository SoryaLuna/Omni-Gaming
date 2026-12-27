// Roue des choix dans Omni (1.1.2), après la roue : ce qui change par rapport à la roue d'origine, sans toucher à son code.
// Centre (logo Omni fixe, satellite en rotation), Soirée appliquée tout de suite, sons plus doux, image à partager, enregistrements par Omni,
// thème « Comme Omni », manette (bureau et console) et mise en page console.
(function () {
  'use strict';
  const R = window.OmniRoue;
  const T = window.OmniTr;
  const consoleMode = R.mode === 'console';
  const root = document.documentElement;
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; e.setAttribute('data-omni', ''); return e; };

  // ---------- thème « Comme Omni » (par défaut) ----------
  let omniVars = null;
  S.theme = 'omni';
  DEF_S.theme = 'omni';
  const VARS = ['--bg', '--panel', '--panel2', '--line', '--line2', '--text', '--muted', '--soft', '--field', '--btn', '--btnh', '--accent', '--acc-ink'];
  function paintTheme() {
    if (S.theme !== 'omni') { VARS.forEach(v => root.style.removeProperty(v)); return; }
    const v = omniVars || {};
    const light = !!v.light;
    root.dataset.theme = light ? 'light' : 'oled';
    if (!omniVars) return;
    const set = {
      '--bg': v.bg, '--panel': v.surface, '--panel2': v.surface2, '--line': v.border, '--line2': v.border, '--text': v.text, '--muted': v.muted, '--soft': v.text,
      '--field': v.bg, '--btn': v.surface2, '--btnh': v.border, '--accent': v.accent, '--acc-ink': v.onAccent
    };
    for (const k of VARS) if (set[k]) root.style.setProperty(k, set[k]);
  }
  const baseTheme = applyTheme;
  applyTheme = function () { baseTheme(); paintTheme(); };
  // Les styles de la roue redéfinissent l'accent : la couleur d'Omni passe devant.
  function keepAccent() { if (S.theme === 'omni' && omniVars && omniVars.accent) { root.style.setProperty('--accent', omniVars.accent); root.style.setProperty('--acc-ink', omniVars.onAccent); } }

  // ---------- centre : logo Omni fixe, satellite en rotation ----------
  const wrap = document.querySelector('.wheel-wrapper');
  const hub = mk('button', 'omni-hub');
  hub.type = 'button';
  hub.setAttribute('aria-label', 'Tourner la roue');
  hub.title = 'Tourner la roue';
  wrap.appendChild(hub);
  hub.addEventListener('click', () => spin());
  const badge = mk('div', 'omni-night', 'Soirée active');
  wrap.appendChild(badge);
  let hubKey = null;
  function paintHub() {
    dropName();
    tintMark();
    const key = (centerImg ? 'i' + centerImg.src.length : '') + '|' + (S.centerText || '');
    if (key !== hubKey) {
      hubKey = key;
      const inner = centerImg ? '<img class="user-img" alt="">' : S.centerText ? '<span class="user-txt" data-notr></span>'
        : '<svg class="logo" viewBox="0 0 200 200" aria-hidden="true"><use href="#omni-mark"/></svg>';
      hub.innerHTML = '<span class="omni-orbit" aria-hidden="true"></span>' + inner;
      if (centerImg) hub.querySelector('img').src = centerImg.src;
      else if (S.centerText) hub.querySelector('.user-txt').textContent = S.centerText;
    }
    hub.classList.toggle('fast', !!isSpinning);
    root.classList.toggle('omni-night-on', !!S.anti && S.mode !== 'die' && S.mode !== 'coin');
    keepAccent();
  }
  const baseDraw = draw;
  draw = function (t) { baseDraw(t); paintHub(); };
  const baseSpinning = setSpinning;
  setSpinning = function (v) { if (v) hideName(); baseSpinning(v); hub.disabled = false; paintHub(); };

  // ---------- 1.4.8 (demandé) : le nom du gagnant, quand il ne se lit pas sur la roue ----------
  // Avec beaucoup de choix, les parts sont trop fines pour porter un nom (ou le nom y est coupé) : il fallait ouvrir « Partager » pour le lire.
  // Ce bandeau est à part de celui de la roue (« Soirée » et « Élimination » recalculent la roue juste après le résultat) : il reste jusqu'au
  // prochain lancer, ou jusqu'à ce qu'on change de roue ou de mode.
  let nameBox = null, nameWheel = '';
  function unreadable(i) {
    if (!G || i < 0 || i >= options.length) return false;
    if (G.comp) return true;                                              // beaucoup de choix : des numéros, ou rien
    const label = labels[i], name = String(options[i]);
    if (label === undefined || (label.endsWith('\u2026') && !name.endsWith('\u2026'))) return true;   // nom coupé
    return canvas.clientWidth > 0 && G.fs * canvas.clientWidth / SIZE < 11;   // trop petit à l'écran
  }
  function hideName() { if (nameBox) nameBox.classList.remove('show'); }
  function dropName() { if (nameBox && nameBox.classList.contains('show') && (currentWheel !== nameWheel || S.mode !== 'wheel')) hideName(); }
  function showName(pop) {
    if (!nameBox) {
      nameBox = mk('div', 'winner omni-name');
      nameBox.setAttribute('aria-hidden', 'true');   // le résultat est déjà lu par les lecteurs d'écran
      nameBox.setAttribute('data-notr', '');
      pop.parentNode.appendChild(nameBox);
    }
    nameBox.innerHTML = pop.innerHTML;
    nameWheel = currentWheel;
    nameBox.classList.add('show');
    pop.classList.remove('show');
  }

  // ---------- Soirée : appliquée dès l'activation, puis après chaque résultat (avant de relancer) ----------
  function drawnTonight() {
    const c = (night.counts && night.counts[currentWheel]) || Object.create(null);   // « night » : les tirages de la soirée (script de la roue)
    return options.filter(o => c[o] > 0);
  }
  const baseSoiree = toggleSoiree;
  toggleSoiree = function () {
    const before = !!S.anti;
    baseSoiree();
    if (!before && S.anti) {
      const low = drawnTonight();
      toast(low.length ? 'Soirée active : les choix déjà tirés ce soir ont moins de place dès maintenant (' + low.slice(0, 3).join(', ') + ').'
        : 'Soirée active : aucun tirage ce soir pour l\'instant. La roue s\'ajuste dès le premier résultat.');
    }
    paintHub();
  };
  let reweighT = 0;
  // Après un résultat, les parts sont recalculées avant le lancer suivant ; le gagnant reste sous la flèche.
  function reweigh(name) {
    clearTimeout(reweighT);
    reweighT = setTimeout(() => {
      if (!S.anti || isSpinning || chain || S.elim || S.mode !== 'wheel') return;
      updateWheel();
      const i = options.indexOf(name);
      if (i >= 0) { startAngle = 1.5 * Math.PI - (starts[i] + spans[i] / 2); draw(); }
    }, 3600);
  }
  const baseAnnounce = announce;
  announce = function (text, spoken, icon, color) {
    hideName();
    baseAnnounce(text, spoken, icon, color);
    // 1.1.4 (demandé) : le gagnant se voit déjà sur la roue ou sur sa carte : pas de bandeau (1.4.8 : sauf s'il ne se lit pas sur la roue).
    // Dés et pièce : bandeau placé plus bas.
    const pop = $('winner');
    const several = String(text).includes(' \u2022 ');   // plusieurs gagnants : la liste complète reste affichée
    pop.classList.toggle('omni-low', several || S.mode === 'die' || S.mode === 'coin');
    if (S.mode === 'wheel' && !several && text === options[winnerIndex] && unreadable(winnerIndex)) showName(pop);
    else if ((S.mode === 'wheel' || S.mode === 'cards') && !several) pop.classList.remove('show');
    if (consoleMode && color) document.querySelector('.center').style.setProperty('--wc', color);
    reweigh(text);
  };

  // ---------- recherche des doublons : au repos seulement (1.3.13, retour d'essai : saccade) ----------
  // Avec « Ma bibliothèque » (des centaines de jeux), elle prenait plus d'un dixième de seconde et se relançait après chaque mise à jour de la roue,
  // donc pendant qu'elle tournait et à l'ouverture d'un booster. Elle attend maintenant que la roue soit au repos, ne se refait que si les choix
  // ont changé, et ne compare plus toutes les paires de noms (résultat identique : vérifié par un test).
  const digitsOf = k => (k.match(/\d+/g) || []).join(',');
  const bare = d => d.words.filter((p, f) => f === 0 || !/^\d+$/.test(p)).join('');
  const push = (map, key, value) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); };
  findDups = function () {
    commitCurrentWheel();
    const names = new Set(wheelNames().map(d => norm(lastSeg(d)))), items = [];
    let wheels = 0;
    wheelNames().forEach(d => {
      if (dupSkipImp && d.startsWith('Importation / ')) return;
      const list = parseOptions(wheelsDatabase[d]);
      if (list.length && list.every(f => names.has(norm(f.name)))) return;
      wheels++;
      list.forEach(f => {
        const words = dupWords(f.name), key = words.join('');
        if (key) items.push({ name: f.name, w: d, key, words });
      });
    });
    const byKey = Object.create(null);
    items.forEach(d => (byKey[d.key] = byKey[d.key] || []).push(d));
    const groups = Object.values(byKey);
    const exact = groups.filter(d => d.length > 1);
    const s = groups.map(d => d[0]);
    // Proches (une ou deux lettres d'écart) : seuls des noms de même initiale et de longueur voisine peuvent l'être.
    const digits = s.map(d => digitsOf(d.key)), bySize = new Map();
    s.forEach((d, i) => push(bySize, d.key[0] + d.key.length, i));
    const near = [], isNear = new Set();
    for (let d = 0; d < s.length; d++) {
      const f = s[d].key, around = [];
      for (let size = f.length - 2; size <= f.length + 2; size++) for (const p of bySize.get(f[0] + size) || []) if (p > d) around.push(p);
      around.sort((a, b) => a - b);
      for (const p of around) {
        const m = s[p].key, g = Math.min(f.length, m.length), h = g >= 10 ? 2 : 1;
        if (g >= 5 && digits[d] === digits[p] && lev(f, m, h) <= h) { near.push([s[d], s[p]]); isNear.add(d + ':' + p); }
      }
    }
    // Séries (mêmes mots, numéros mis à part).
    const stem = s.map(bare), sameStem = new Map();
    stem.forEach((k, i) => push(sameStem, k, i));
    const series = [];
    for (let d = 0; d < s.length; d++) for (const p of sameStem.get(stem[d])) if (p > d) series.push([s[d], s[p]]);
    // Même début de nom : le plus court est retrouvé par les premiers mots du plus long.
    const byWords = new Map(s.map((d, i) => [d.words.join(' '), i])), starts = [];
    s.forEach((long, x) => {
      for (let size = 1; size < long.words.length; size++) {
        const y = byWords.get(long.words.slice(0, size).join(' '));
        if (y === undefined) continue;
        const d = Math.min(x, y), p = Math.max(x, y);
        if (stem[d] !== stem[p] && !isNear.has(d + ':' + p)) starts.push([d, p, [s[y], long]]);
      }
    });
    starts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return { exact, near, prefix: starts.map(x => x[2]), series, stats: items.length + ' choix analysé(s) dans ' + wheels + ' roue(s)' };
  };
  let dupWait = 0, dupSeen = '';
  const atRest = () => !isSpinning && !chain && !(window.OmniBooster && window.OmniBooster.isOpen());
  const dupSign = () => (dupSkipImp ? '1' : '0') + JSON.stringify(wheelNames().map(d => [d, wheelsDatabase[d]]));
  const baseCheck = checkDups;
  checkDups = function () { commitCurrentWheel(); dupSeen = dupSign(); baseCheck(); };
  scheduleDupCheck = function () {
    clearTimeout(dupWait);
    dupWait = setTimeout(function look() {
      if (root.classList.contains('omni-booster-only')) return;   // la roue est cachée : rien à signaler
      if (!atRest()) { dupWait = setTimeout(look, 1500); return; }
      commitCurrentWheel();
      if (dupSign() !== dupSeen) checkDups();
    }, 1200);
  };
  clearTimeout(dupT);   // la recherche que la roue avait prévue à son ouverture passe par la nouvelle règle
  scheduleDupCheck();

  // ---------- sons plus doux et plus « bois » ----------
  let out = null, outCtx = null;
  function bus() {
    if (outCtx !== audio) {
      outCtx = audio;
      const comp = audio.createDynamicsCompressor();
      out = audio.createGain();
      out.gain.value = 0.9;
      out.connect(comp);
      comp.connect(audio.destination);
    }
    return out;
  }
  function tone(f, at, dur, vol, type, to) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, at);
    if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(bus());
    o.start(at); o.stop(at + dur + 0.03);
  }
  let noise = null;
  function whiteNoise() {
    if (!noise || noise.sampleRate !== audio.sampleRate) {
      noise = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.5), audio.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noise;
  }
  function snap(at, vol, freq, dur, q) {
    whiteNoise();
    const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
    s.buffer = noise;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 6;
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f); f.connect(g); g.connect(bus());
    s.start(at); s.stop(at + dur + 0.02);
  }
  const soundOn = () => audio && $('optSound').checked;
  const retro = () => S.palette === 'retro';

  // 1.4.3 (demandé) : sons du tirage par cartes. La page de la roue appelle tick() aux moments clés, avec un nombre différent selon le geste :
  // 6 ou 7 = les cartes se mélangent, 8 = une carte sort du paquet, 10 = elle se retourne.
  function swish(at, vol, from, to, dur) {
    const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
    s.buffer = whiteNoise();
    f.type = 'bandpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f); f.connect(g); g.connect(bus());
    s.start(at); s.stop(at + dur + 0.02);
  }
  function cardSound(speed, t) {
    if (speed >= 10) {                          // retournement : un souffle vif, puis la carte qui claque à plat
      swish(t, 0.4, 1400, 5200, 0.1);
      snap(t + 0.095, 0.55, 1900, 0.05, 1.6);
      tone(190, t + 0.095, 0.08, 0.08, 'sine', 90);
    } else if (speed === 8) {                   // glissement d'une carte hors du paquet
      snap(t, 0.2, 3400, 0.03, 2);
      swish(t + 0.01, 0.45, 900, 3200, 0.19);
    } else {                                    // mélange : les cartes retombent une à une, très vite
      for (let i = 0; i < 15; i++) {
        const hump = Math.sin(Math.PI * (i + 0.5) / 15);
        snap(t + i * 0.017 + Math.random() * 0.005, 0.1 + 0.3 * hump, 2600 + 110 * i + Math.random() * 500, 0.02, 1.3);
      }
    }
  }
  tick = function (speed) {
    flap = -dir * 0.5;
    const now = performance.now();
    if (!soundOn() || now - lastSnd < 28) return;
    lastSnd = now;
    if (S.mode === 'cards') return cardSound(speed, audio.currentTime);   // 1.4.3 : les cartes ont leurs sons
    const t = audio.currentTime, v = Math.min(Math.abs(speed) || 0, 30) / 30;
    snap(t, 0.5, 2100 + 900 * v, 0.035, 5);                        // le « clac » de la languette
    tone(760 + 260 * v, t, 0.045, retro() ? 0.035 : 0.07, retro() ? 'square' : 'triangle', 420);   // le corps, qui retombe
  };
  fanfare = function () {
    if (!soundOn()) return;
    const t = audio.currentTime, type = retro() ? 'square' : 'sine', k = retro() ? 0.45 : 1;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      tone(f, t + i * 0.09, 0.7, 0.16 * k, type);
      tone(f * 2.01, t + i * 0.09, 0.35, 0.045 * k, 'sine');        // éclat de clochette
    });
    [261.63, 329.63, 392].forEach(f => tone(f, t + 0.36, 1.3, 0.07 * k, 'triangle'));   // accord qui tient
    snap(t + 0.36, 0.25, 6500, 0.5, 0.8);
  };
  const baseLaunch = launch;
  launch = function () {
    if (soundOn() && S.mode === 'wheel') {
      const t = audio.currentTime;
      snap(t, 0.35, 900, 0.45, 0.9);
      tone(180, t, 0.35, 0.12, 'sine', 520);
    }
    baseLaunch();
  };
  bgmTick = function () {
    for (; bgmNext < audio.currentTime + 0.3;) {
      const f = BGM_NOTES[bgmStep % 16];
      if (S.sound) {
        tone(f, bgmNext, 0.17, 0.028, 'triangle');
        if (bgmStep % 4 === 0) tone(f / 2, bgmNext, 0.55, 0.045, 'sine');
      }
      bgmNext += 0.18;
      bgmStep++;
    }
  };

  // ---------- enregistrements : par Omni, dans Documents › Omni › Roue Des choix ----------
  const fileDone = (ok, name) => toast(ok ? 'Enregistré dans « Sauvegarde » : ' + name : 'Enregistrement impossible.', ok ? 'check' : 'warn');
  saveBlob = function (name, data, type) {
    const body = data instanceof Blob ? data : new Blob([data], { type });
    body.arrayBuffer().then(buf => window.__desktop.write('Sauvegarde', name, buf)).then(n => fileDone(!!n, n || name));
  };
  const dest = $('saveDest');
  if (dest) { const ask = dest.querySelector('option[value="ask"]'); if (ask) ask.remove(); }
  copyText = async function (text) {
    const r = await R.ask('clipboard', { kind: 'text', data: String(text) });
    return !!(r && r.ok);
  };
  const shareName = () => 'roue_' + lastSeg(lastWin.wheel || 'resultat').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\-]+/g, '_') + '_' + stamp() + '.png';
  const baseShare = shareAct;
  shareAct = async function (what, btn) {
    if (!lastWin || (what !== 'copy' && what !== 'save')) return baseShare(what, btn);
    if (!shareBlob) return undefined;
    const buf = await shareBlob.arrayBuffer();
    if (what === 'copy') {
      const r = await R.ask('clipboard', { kind: 'image', data: buf });
      flash(btn, !!(r && r.ok), r && r.ok ? ic('check') + ' Copiée' : ic('x') + ' Impossible ici');
    } else {
      const n = await window.__desktop.write('Sauvegarde', shareName(), buf);
      flash(btn, !!n, n ? ic('check') + ' Enregistrée' : ic('x') + ' Échec');
      if (n) fileDone(true, n);
    }
    return undefined;
  };

  // ---------- image à partager : la même mise en page pour tous les modes, styles et thèmes ----------
  shareSize = () => [1920, 1080];
  // ---------- modèles (« Que manger ? »…) : les choix ajoutés sont dans la langue d'Omni ----------
  const baseStarter = useStarter;
  useStarter = function (i) {
    const s = STARTERS[i];
    if (!s || R.lang !== 'en-US') return baseStarter(i);
    const french = s.i;
    s.i = french.map(x => T(x));
    try { return baseStarter(i); } finally { s.i = french; }
  };

  // ---------- annonce vocale dans la langue d'Omni ----------
  say = function (text) {
    if (!S.voice || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(T(text).replace(/[^\p{L}\p{N}\s'’-]/gu, ' '));
    u.lang = R.lang === 'en-US' ? 'en-US' : 'fr-FR';
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };

  // ---------- manette : Omni lit la manette et envoie les boutons (les mêmes réglages que le reste du programme) ----------
  clearInterval(padT);
  padT = -1;                       // la roue ne lit plus la manette elle-même : sinon chaque appui compterait deux fois
  padPoll = function () {};

  const FOCUSABLE = 'button, input:not([type=hidden]):not([type=file]), select, textarea, summary, a[href], [role="button"][tabindex="0"]';
  const shown = (el) => { if (el.disabled || el.hidden) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  function layer() {
    const top = document.getElementById('omni-kb') || document.getElementById('booster');   // 1.1.4 : clavier à l'écran, paquet de cartes
    if (top) return top;
    const d = [...document.querySelectorAll('dialog[open]')].pop();
    if (d) return d;
    if (ctlOpen && !ctlOpen.hidden) return ctlOpen;
    if (!$('popMenu').hidden) return $('popMenu');
    if (!$('wheelMenu').hidden) return $('wheelMenu');
    return document.body;
  }
  function items(box) { return [...box.querySelectorAll(FOCUSABLE)].filter(shown); }
  function focusOn(el) { if (el) { el.focus({ preventScroll: false }); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }
  // Dans une petite fenêtre (Style, Règles), la première sélection va sur le premier réglage plutôt que sur la croix de fermeture.
  function home() {
    const box = layer();
    if (box === document.body) {
      if (tvOn() && !tvPanel() && shown(tvGo)) { focusOn(tvGo); return; }
      if (shown(hub)) { focusOn(hub); return; }
      // 1.1.5 : hors de la roue (cartes, dé, pièce), son centre est caché : on part d'une carte, sinon d'un bouton visible.
      const cards = pickables();
      if (cards.length) { focusOn(cards[Math.floor((cards.length - 1) / 2)]); return; }
      focusOn(items(document.body).find(el => el.matches('.mb.active, .mb[aria-pressed="true"]')) || items(document.body)[0]);
      return;
    }
    const all = items(box);
    const current_ = box === $('wheelMenu') ? all.find(el => el.classList.contains('cur')) : null;   // la liste des roues s'ouvre sur la roue affichée
    focusOn(current_ || all.find(el => /^(SELECT|INPUT)$/.test(el.tagName)) || all[0]);
  }
  function current(box) { const a = document.activeElement; return a && a !== document.body && box.contains(a) && shown(a) ? a : null; }
  // ---------- cartes : choisir avec les flèches ou la croix (1.1.5, demandé) ----------
  const pickables = () => (S.mode === 'cards' ? [...document.querySelectorAll('#alt .ch.pick')].filter(shown) : []);
  function moveCards(dx, dy) {
    const cards = pickables();
    if (!cards.length) return false;
    const a = document.activeElement, i = cards.indexOf(a);
    if (i < 0) { focusOn(cards[Math.floor((cards.length - 1) / 2)]); return true; }
    if (dx) { focusOn(cards[(i + dx + cards.length) % cards.length]); return true; }
    const mid = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; };
    const from = mid(a);
    let best = null, score = Infinity;
    for (const el of cards) {   // haut / bas : la rangée d'à côté (grand paquet) ; sinon on sort du paquet
      const to = mid(el), along = (to.y - from.y) * dy;
      if (along <= from.h * 0.5) continue;
      const s = along + Math.abs(to.x - from.x) * 2;
      if (s < score) { score = s; best = el; }
    }
    if (best) { focusOn(best); return true; }
    return false;
  }
  // La manette ou le clavier est sur les cartes (ou nulle part) : les flèches passent d'une carte à l'autre.
  const onCards = () => { const a = document.activeElement; return !!pickables().length && (!a || a === document.body || a === hub || a.classList.contains('ch')); };
  // 1.1.7 : sur le clavier à l'écran, la croix suit les rangées : gauche / droite reviennent de l'autre côté,
  // haut / bas vont à la touche la plus proche de la rangée voisine.
  function moveKb(box, dx, dy) {
    const rows = [...box.querySelectorAll('.omni-kb-row')].map(r => [...r.querySelectorAll('.omni-kb-key')]);
    const a = document.activeElement, y = rows.findIndex(r => r.includes(a));
    if (y < 0) { focusOn(box.querySelector('[data-ch="a"]') || rows[0][0]); return; }
    if (dx) { const r = rows[y]; focusOn(r[(r.indexOf(a) + dx + r.length) % r.length]); return; }
    const mid = el => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
    const from = mid(a), next = rows[(y + dy + rows.length) % rows.length];
    focusOn(next.reduce((best, el) => (Math.abs(mid(el) - from) < Math.abs(mid(best) - from) ? el : best), next[0]));
  }
  function move(dx, dy) {
    const box = layer(), from = current(box);
    if (box.id === 'omni-kb') { moveKb(box, dx, dy); return; }
    if (!from) { home(); return; }
    const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, score = Infinity;
    for (const el of items(box)) {
      if (el === from) continue;
      const b = el.getBoundingClientRect(), vx = b.left + b.width / 2 - ax, vy = b.top + b.height / 2 - ay;
      const along = vx * dx + vy * dy;
      if (along <= 4) continue;
      const s = along + Math.abs(vx * dy - vy * dx) * 2.2;
      if (s < score) { score = s; best = el; }
    }
    if (dx && sideOn() && box === document.body) {   // 1.1.5 : droite depuis la roue = la liste ; gauche depuis le bord de la liste = la roue
      const panel = $('panel');
      if (dx === 1 && from === hub) { openList(); return; }
      if (dx === -1 && panel.contains(from) && (!best || !panel.contains(best))) best = hub;
    }
    if (best) focusOn(best);
  }
  const SWATCHES = ['#ff4081', '#ff5252', '#ff9100', '#ffd740', '#69f0ae', '#40c4ff', '#448aff', '#7c4dff', '#e040fb', '#ffffff', '#9e9e9e', '#212121'];
  // Une liste ou un nombre sélectionné se règle avec gauche / droite (et A pour la liste) : la liste du système ne s'ouvre pas à la manette.
  function step(el, dir2) {
    if (!el) return false;
    if (el.tagName === 'SELECT') {
      const opts = [...el.options].filter(o => !o.disabled);
      if (!opts.length) return true;
      el.value = opts[(opts.indexOf(el.options[el.selectedIndex]) + dir2 + opts.length) % opts.length].value;
    } else if (el.tagName === 'INPUT' && el.type === 'color') {   // 1.1.8 : la fenêtre des couleurs ne s'ouvre pas à la manette
      el.value = SWATCHES[(SWATCHES.indexOf(el.value.toLowerCase()) + dir2 + SWATCHES.length) % SWATCHES.length];
    } else if (el.tagName === 'INPUT' && el.type === 'number') {
      const min = Number(el.min || 0), max = Number(el.max || 9999);
      el.value = String(Math.min(max, Math.max(min, Number(el.value || 0) + dir2)));
    } else return false;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  // La colonne de droite (choix, soirée, réglages…), comme en bureau : « droite » depuis le centre de la roue y va directement.
  const sideOn = () => consoleMode && window.innerWidth >= 900;
  const inPanel = () => { const a = document.activeElement; return !!a && a !== document.body && $('panel').contains(a); };
  function openList() {
    const tab = document.querySelector('.tab.active');
    const all = items($('tab-' + (tab ? tab.dataset.tab : 'list')));
    focusOn(all.find(el => el.classList.contains('nm')) || all.find(el => el.tagName === 'INPUT') || all[0] || tab);
  }
  let entry = '';   // 1.1.4 (demandé) : la roue affichée à l'ouverture de la page
  function back() {
    if (document.getElementById('omni-kb')) { closeKb(); return; }
    if (window.OmniBooster && window.OmniBooster.back()) return;
    if (backClose()) { setTimeout(() => { if (!current(layer())) home(); }, 60); return; }
    if (chain) { omega = 0; endChain(); return; }
    if (tvPanel()) { tvClose(); return; }   // 1.4.5 : Retour depuis la liste ou un réglage : les grands boutons reviennent
    if (sideOn() && inPanel()) { focusOn(hub); return; }   // Retour depuis la liste : on revient à la roue
    if (entry && currentWheel !== entry && wheelsDatabase[entry] && !isSpinning) { selector.value = entry; changeWheel(); setTimeout(home, 60); return; }
    R.tell('exit');
  }
  // 1.1.7 : après ↶ ou ↷ à la manette, la sélection revient sur le choix qui a changé (donc dans la liste, avec ses boutons).
  function undoThenShow(btn) {
    const names = () => [...$('rows').querySelectorAll('.lrow input.nm')];
    const before = names().map(i => i.value);
    btn.click();
    setTimeout(() => {
      const after = names(), at = after.findIndex((i, n) => i.value !== before[n]);
      if (at >= 0) focusOn(after[at]);
    }, 150);
  }
  function ok() {
    const box = layer(), a = current(box);
    if (!a) { if (box === document.body) spin(); else home(); return; }
    if (step(a, 1)) return;
    if (consoleMode && a.matches('button[onclick="undo()"], button[onclick="redo()"]')) { undoThenShow(a); return; }
    if (consoleMode && a.matches('input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=number]), textarea')) { openKb(a); return; }
    a.click();
    setTimeout(() => { if (!current(layer())) home(); }, 80);
  }
  // ---------- curseur à la manette dans la roue (1.1.4, demandé) : R3 l'affiche, stick gauche le déplace, A clique, B le retire ----------
  let cur = null, cx = 0, cy = 0;
  const cursorOn = () => !!cur;
  function setCursor(on) {
    if (on === cursorOn()) return;
    if (on) {
      cur = mk('div', 'omni-cursor');
      cx = window.innerWidth / 2; cy = window.innerHeight / 2;
      document.body.appendChild(cur);
      moveCursor(0, 0);
    } else { cur.remove(); cur = null; }
    R.tell('cursor', { on });
  }
  const under = () => { const el = document.elementFromPoint(cx, cy); return el ? el.closest(FOCUSABLE + ', .ch, #booster, canvas') : null; };
  function moveCursor(dx, dy) {
    if (!cur) return;
    cx = Math.max(2, Math.min(window.innerWidth - 2, cx + dx));
    cy = Math.max(2, Math.min(window.innerHeight - 2, cy + dy));
    const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;   // une fenêtre modale cache le reste : le curseur va dedans
    if (cur.parentNode !== host) host.appendChild(cur);
    cur.style.transform = 'translate(' + cx + 'px,' + cy + 'px)';
    const el = under();
    if (el && el.matches(FOCUSABLE) && el !== document.activeElement) el.focus({ preventScroll: true });
  }
  function cursorClick() {
    const el = under();
    if (!el) return;
    if (el.tagName === 'CANVAS') { spin(); return; }
    if (step(el, 1)) return;
    if (el.matches('input:not([type=checkbox]):not([type=radio]):not([type=color]), textarea') && consoleMode) { openKb(el); return; }
    el.click();
  }
  // ---------- liste des choix en mode console (1.1.6, demandé) ----------
  // Haut / bas passent d'un choix à l'autre ; A le modifie, X le supprime, Y règle son poids ; gauche ou B revient à la roue.
  // Les cases « % » et « × » ne sont plus sur le chemin de la croix : on ne s'y coince plus.
  const rowAt = () => { const a = document.activeElement; return consoleMode && a && a !== document.body && $('rows').contains(a) ? a.closest('.lrow') : null; };
  const rowField = (row) => row.querySelector('input.nm') || row.querySelector('input');
  const rowFields = () => [...$('rows').querySelectorAll('.lrow input.nm, .lrow.add input')].filter(shown);
  function weigh(input, dir2) {   // ± 5 à partir de la part affichée (vide = part égale)
    const now = Number(input.value || input.placeholder || 0);
    input.value = String(Math.max(1, Math.min(1000, Math.round(now / 5) * 5 + dir2 * 5)));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function rowKeys(k) {
    const row = rowAt();
    if (!row) return false;
    const a = document.activeElement, main = rowField(row), adding = row.classList.contains('add');
    if (a.classList.contains('wt')) {   // réglage du poids
      if (k === 'left' || k === 'right') { weigh(a, k === 'right' ? 1 : -1); return true; }
      if (k === 'x') { a.value = ''; a.dispatchEvent(new Event('input', { bubbles: true })); focusOn(main); return true; }
      if (k === 'ok' || k === 'back' || k === 'y') { focusOn(main); return true; }
    }
    if (k === 'up' || k === 'down') {
      const list = rowFields(), next = list[list.indexOf(main) + (k === 'down' ? 1 : -1)];
      if (next) focusOn(next); else { if (a !== main) main.focus({ preventScroll: true }); move(0, k === 'down' ? 1 : -1); }
      return true;
    }
    if (k === 'left') { if (layer() === document.body) home(); return true; }
    if (k === 'right') return true;
    if (k === 'ok') { if (a.tagName !== 'INPUT') return false; openKb(main); return true; }
    if (k === 'y') { if (!adding) focusOn(row.querySelector('input.wt')); return true; }
    if (k === 'x') {
      const del = !adding && row.querySelector('button.x');
      if (!del || isSpinning) return true;
      const at = rowFields().indexOf(main);
      del.click();
      toast('Choix supprimé. La flèche ↶ en haut de la liste l\'annule.');
      setTimeout(() => { const list = rowFields(); focusOn(list[Math.max(0, Math.min(at, list.length - 1))]); }, 40);
      return true;
    }
    return false;
  }
  // Après un déplacement venu du haut ou du bas de la liste : on se pose sur le nom du choix, pas sur sa case « % » ou sa croix.
  function snapRow() { const row = rowAt(); if (row && !document.activeElement.matches('input.nm, .lrow.add input')) focusOn(rowField(row)); }

  function press(k) {
    if (k === 'cursor' || k === 'touch') { if (k === 'touch' && cursorOn()) cursorClick(); else setCursor(!cursorOn()); return; }
    if (cursorOn()) {
      if (k === 'ok') { cursorClick(); return; }
      if (k === 'back') { setCursor(false); return; }
      if (!/^(up|down|left|right)$/.test(k)) return;       // curseur affiché : les autres boutons attendent
      setCursor(false);                                    // 1.1.7 : la croix range le curseur et reprend la navigation, comme ailleurs dans Omni
    }
    const box = layer(), a = current(box);
    if ((box === document.body || box === $('panel')) && rowKeys(k)) return;
    if (box === document.body && /^(left|right|up|down)$/.test(k) && onCards()) {
      if (moveCards(k === 'right' ? 1 : k === 'left' ? -1 : 0, k === 'down' ? 1 : k === 'up' ? -1 : 0)) return;
    }
    if (k === 'left' || k === 'right') { if (!step(a, k === 'right' ? 1 : -1)) { move(k === 'right' ? 1 : -1, 0); snapRow(); } return; }
    if (k === 'up' || k === 'down') { move(0, k === 'down' ? 1 : -1); snapRow(); return; }
    if (k === 'ok') { ok(); return; }
    if (k === 'back') { back(); return; }
    if (box !== document.body) return;                     // une fenêtre est ouverte : les raccourcis attendent
    // 1.4.5 (maquette) : sur la roue du mode console, X ouvre les choix et Y passe à une autre roue (le tournoi et le son sont dans « Plus »).
    // Ailleurs (petite fenêtre), comme avant : X tournoi, Y son. LB / RB (LT / RT aussi) : roue ; Start : mode projecteur.
    if (k === 'x') { if (tvOn()) { if (tvPanel()) tvClose(); else tvShow('list'); } else { forceT = true; spin(); } }
    else if (k === 'y') { if (tvOn()) cycleWheel(1); else toggleTvSound(); }
    else if (k === 'lb' || k === 'rb' || k === 'lt' || k === 'rt') cycleWheel(k === 'rb' || k === 'rt' ? 1 : -1);
    else if (k === 'menu') toggleFocus('proj');
  }
  // La liste des roues (le petit « v » à côté du nom) se parcourt aussi à la manette et au clavier.
  const baseWheelMenu = toggleWheelMenu;
  toggleWheelMenu = function () {
    baseWheelMenu();
    const menu = $('wheelMenu');
    if (menu.hidden) return;
    for (const el of menu.querySelectorAll('.wm-w, .wm-f.go')) { el.tabIndex = 0; el.setAttribute('role', 'button'); }
  };
  // Bureau : les flèches du clavier choisissent aussi les cartes (Entrée pour retourner la carte).
  if (!consoleMode) {
    document.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d || e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || layer() !== document.body) return;
      if (onCards() && moveCards(d[0], d[1])) e.preventDefault();
    });
  }

  // ---------- mode console : la ligne d'aide des boutons, en bas (rien à sélectionner) ----------
  let keys = null;
  // [classe, bouton, texte]
  const HINTS = [['main', 'ok', 'Valider'], ['main', 'back', 'Retour'], ['main', 'x', 'Choix'], ['main', 'y', 'Autre roue'], ['main', 'lbrb', 'Changer de roue'], ['main', 'r3', 'Curseur'],
    ['row', 'ok', 'Modifier'], ['row', 'x', 'Supprimer'], ['row', 'y', 'Poids'], ['row', 'back', 'Retour'],
    ['weigh', '', '◀ ▶ Changer le poids'], ['weigh', 'ok', 'Terminer'], ['weigh', 'x', 'Part égale']];
  // 1.1.4 (demandé) : modifier les choix à la manette. Clavier à l'écran : le texte va dans le champ choisi.
  const KB_ROWS = ['1234567890', 'azertyuiop', 'qsdfghjklm', 'wxcvbnéèàç'];
  let kbTarget = null, kbApi = null;
  // Vrai clavier pendant que le clavier à l'écran est ouvert : on tape directement, Retour arrière efface, Entrée valide.
  function kbType(e) {
    if (!kbApi) return false;
    const altGr = !!(e.getModifierState && e.getModifierState('AltGraph'));
    if (!altGr && (e.ctrlKey || e.metaKey || e.altKey)) return false;
    if (/^Arrow/.test(e.key)) { kbApi.arrows = true; return false; }
    if (e.key.length === 1) kbApi.add(e.key);
    else if (e.key === 'Backspace') kbApi.erase();
    else if (e.key === 'Enter') {
      const f = document.activeElement;
      if (e.shiftKey && kbApi.newLine) kbApi.newLine();
      else if (kbApi.arrows && f && f.classList.contains('omni-kb-key')) f.click();   // une touche choisie avec les flèches : Entrée l'appuie
      else kbApi.done();
    } else return false;
    return true;
  }
  function openKb(input) {
    closeKb();
    kbTarget = input;
    let text = input.value, upper = !text;
    // 1.1.6 : une fenêtre « modale » passe devant tout, même devant une autre petite fenêtre (nom d'une roue, enregistrement…).
    // Avant, le clavier s'affichait derrière elle : on ne pouvait rien taper.
    const box = mk('dialog'); box.id = 'omni-kb'; box.setAttribute('aria-label', 'Clavier');
    box.addEventListener('cancel', (e) => { e.preventDefault(); closeKb(); });
    const long = input.tagName === 'TEXTAREA';
    const field = mk('div', 'omni-kb-field'); field.setAttribute('data-notr', '');
    const paint = () => { field.textContent = text + (long ? '\u200b' : text ? '' : ' '); field.scrollTop = field.scrollHeight; for (const b of box.querySelectorAll('[data-ch]')) b.textContent = upper ? b.dataset.ch.toUpperCase() : b.dataset.ch; };
    const key = (label, fn, cls, ch) => { const b = mk('button', 'omni-kb-key' + (cls ? ' ' + cls : '')); b.type = 'button'; b.textContent = label; if (ch) { b.dataset.ch = ch; b.setAttribute('data-notr', ''); } b.addEventListener('click', fn); return b; };
    const type = c => { text += upper ? c.toUpperCase() : c; upper = false; paint(); };
    box.appendChild(field);
    for (const line of KB_ROWS) {
      const row = mk('div', 'omni-kb-row');
      for (const c of line) row.appendChild(key(c, () => type(c), '', c));
      box.appendChild(row);
    }
    const erase = () => { text = text.slice(0, -1); paint(); };
    const newLine = () => { text += '\n'; upper = true; paint(); };
    const done = () => {
      const el = kbTarget;
      closeKb();
      if (!el || !el.isConnected) return;
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (el.id === 'addRow') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      else el.dispatchEvent(new Event('change', { bubbles: true }));
      setTimeout(() => { if (!current(layer())) home(); }, 120);
    };
    kbApi = { add: (c) => { text += c; upper = false; paint(); }, erase, newLine: long ? newLine : null, done, arrows: false };
    const act = mk('div', 'omni-kb-row');
    act.append(
      key('Majuscule', () => { upper = !upper; paint(); }, 'wide'),
      key('Espace', () => { text += ' '; upper = true; paint(); }, 'wide'),
      key('-', () => type('-')), key('\'', () => type('\'')), key('[', () => type('[')), key(']', () => type(']')),
      key('Effacer', erase, 'wide'),
      ...(long ? [key('Ligne', newLine, 'wide')] : []),
      key('Valider', done, 'wide ok'));
    box.appendChild(act);
    document.body.appendChild(box);
    box.showModal();
    R.tell('kb', { on: true });
    paint();
    setTimeout(() => focusOn(box.querySelector('[data-ch="a"]')), 30);
  }
  function closeKb() {
    const box = document.getElementById('omni-kb');
    if (!box) return;
    // Le curseur à la manette (R3) était posé sur le clavier : on le remet sur ce qui reste à l'écran.
    if (cur && box.contains(cur)) ([...document.querySelectorAll('dialog[open]')].filter(d => d !== box).pop() || document.body).appendChild(cur);
    kbApi = null;
    R.tell('kb', { on: false });
    box.close();
    box.remove();
    const el = kbTarget; kbTarget = null;
    if (el && el.isConnected) setTimeout(() => focusOn(el), 30);
  }

  // 1.1.3 (demandé) : « Importer » à la manette. La fenêtre « choisir un fichier » ne s'ouvre pas avec une manette : on liste les
  // fichiers du dossier « Importation » (Documents › Omni › Roue Des choix), puis la roue fait son import habituel.
  async function openImport() {
    let dlg = document.getElementById('omniImport');
    if (!dlg) {
      dlg = mk('dialog');
      dlg.id = 'omniImport';
      dlg.style.width = 'min(36rem, 92vw)';
      document.body.appendChild(dlg);
    }
    dlg.textContent = '';
    const title = mk('h3'); title.textContent = 'Importer des roues';
    const hint = mk('p'); hint.textContent = 'Dépose tes fichiers (.json, .html, .csv, .txt) dans Documents › Omni › Roue Des choix › Importation.';
    const list = mk('div', 'omni-files');
    const row = mk('div', 'dialog-actions');
    const open = mk('button', 'btn-action', 'Ouvrir le dossier'); open.type = 'button';
    open.addEventListener('click', () => window.__desktop.open('Importation'));
    const shut = mk('button', 'btn-action', 'Fermer'); shut.type = 'button';
    shut.addEventListener('click', () => dlg.close());
    row.append(open, shut);
    dlg.append(title, hint, list, row);
    if (!dlg.open) dlg.showModal();
    const r = await window.__desktop.list();
    const files = r && r.ok ? r.files : [];
    if (!files.length) { const none = mk('p'); none.textContent = 'Aucun fichier à importer pour l\'instant.'; list.appendChild(none); }
    const picked = new Set();
    const go = mk('button', 'btn-action primary', 'Importer la sélection'); go.type = 'button'; go.disabled = true;
    const all = mk('button', 'btn-action', 'Tout cocher'); all.type = 'button';
    const refresh = () => { go.disabled = !picked.size; };
    for (const f of files) {
      const b = mk('button', 'omni-file'); b.type = 'button'; b.setAttribute('role', 'checkbox'); b.setAttribute('aria-checked', 'false');
      const box = mk('span', 'omni-check'); box.setAttribute('aria-hidden', 'true');
      const name = mk('b'); name.textContent = f.name; name.setAttribute('data-notr', '');
      const from = mk('small'); from.textContent = f.folder; from.setAttribute('data-notr', '');
      b.append(box, name, from);
      b._file = f;
      b._set = on => { if (on) picked.add(f); else picked.delete(f); b.setAttribute('aria-checked', on ? 'true' : 'false'); refresh(); };
      b.addEventListener('click', () => b._set(!picked.has(f)));
      list.appendChild(b);
    }
    if (files.length === 1) list.firstChild._set(true);
    all.addEventListener('click', () => { const on = picked.size !== files.length; for (const b of list.querySelectorAll('.omni-file')) b._set(on); });
    go.addEventListener('click', () => importFiles(files.filter(f => picked.has(f)), dlg));
    if (files.length) row.prepend(go, all);
    setTimeout(home, 60);
  }
  async function importFiles(chosen, dlg) {
    const data = new DataTransfer(), bad = [];
    for (const f of chosen) {
      const r = await window.__desktop.read(f.folder, f.name);
      if (r && r.ok) data.items.add(new File([r.content], f.name)); else bad.push(f.name);
    }
    dlg.close();
    if (bad.length) toast('Fichier illisible ou format non reconnu : ' + bad.join(', '));
    if (!data.files.length) return;
    $('fileIn').files = data.files;
    $('fileIn').dispatchEvent(new Event('change'));   // la suite est celle de la roue : fusionner, ranger ou remplacer
    setTimeout(home, 250);
  }
  function paintGlyphs(g) {
    if (!keys) return;
    for (const gl of keys.querySelectorAll('.omni-gl')) {
      const k = gl.dataset.key, info = (g && g[k]) || { l: { ok: 'A', back: 'B', x: 'X', y: 'Y', lbrb: 'LB·RB', r3: 'R3' }[k] || '' };
      gl.textContent = info.l;
      gl.style.background = info.c || '';
      gl.style.color = info.c ? '#10131a' : '';
    }
  }
  // 1.1.8 : « choisir un fichier » ne s'ouvre pas à la manette : « Importer » montre alors la liste des fichiers du dossier.
  if (consoleMode && $('fileIn')) $('fileIn').addEventListener('click', (e) => { if (root.classList.contains('omni-pad')) { e.preventDefault(); openImport(); } });
  if (consoleMode && $('ctrImg')) $('ctrImg').addEventListener('click', (e) => { if (root.classList.contains('omni-pad')) { e.preventDefault(); toast('Cette image se choisit à la souris.'); } });
  if (consoleMode) {
    keys = mk('div', 'omni-help');
    keys.setAttribute('aria-hidden', 'true');
    for (const [kind, key, label] of HINTS) {
      const hint = mk('span', 'omni-help-' + kind);
      if (key) { const gl = mk('b', 'omni-gl'); gl.dataset.key = key; gl.setAttribute('data-notr', ''); hint.appendChild(gl); }
      const text = mk('span'); text.textContent = label; hint.appendChild(text);
      keys.appendChild(hint);
    }
    document.body.appendChild(keys);
    paintGlyphs(null);
    const paintHints = () => {
      const row = rowAt(), weighing = !!row && document.activeElement.classList.contains('wt');
      root.classList.toggle('omni-in-list', !!row && !weighing);
      root.classList.toggle('omni-weigh', weighing);
    };
    document.addEventListener('focusin', paintHints);
    document.addEventListener('focusout', () => setTimeout(paintHints, 0));
    // Clavier en mode console : les flèches et Échap comme dans le reste d'Omni.
    document.addEventListener('keydown', (e) => {
      if (document.getElementById('omni-kb') && kbType(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (e.key === 'Enter' && e.target.matches && e.target.matches('.wm-w, .wm-f.go')) { e.preventDefault(); e.target.click(); return; }
      const k = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Escape: 'back', Backspace: 'back' }[e.key];
      if (!k || e.ctrlKey || e.altKey || e.metaKey) return;
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'checkbox' && k !== 'back' && k !== 'up' && k !== 'down') return;
      if (e.key === 'Backspace' && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      press(k);
    }, true);
  }

  // ---------- le logo du centre prend les couleurs de la roue (palette et style) ----------
  var tinted = '';
  function tintMark() {
    const stops = document.querySelectorAll('#omni-g stop');
    if (stops.length < 3) return;
    const list = colors && colors.length ? colors : ['#00f0ff', '#3b82f6', '#8b5cf6'];
    const pick = [list[0], list[Math.floor(list.length / 3) % list.length], list[Math.floor(list.length * 2 / 3) % list.length]];
    const key = pick.join();
    if (key === tinted) return;
    tinted = key;
    stops.forEach((st, i) => st.setAttribute('stop-color', pick[i]));
    markKey = '';
    loadMark();
  }

  // ---------- image à partager (1.1.3, demandé) : la roue telle qu'elle est à l'écran (style, palette), aux couleurs du thème ----------
  function cssVar(name, or) { return getComputedStyle(root).getPropertyValue(name).trim() || or; }
  var mark = null, markKey = '';
  function loadMark() {   // le logo Omni du centre, préparé d'avance : l'image est dessinée d'un seul coup
    const sym = document.getElementById('omni-mark'), g = document.getElementById('omni-g'), clip = document.getElementById('omni-front');
    if (!sym || !g || !clip) return;
    const color = cssVar('--text', '#eef2ff');
    const stops = g.outerHTML;
    if (color + stops === markKey) return;
    markKey = color + stops;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="400" height="400"><defs>' + g.outerHTML + clip.outerHTML + '</defs>' +
      sym.innerHTML.replace(/currentColor/g, color.replace(/[<>&"]/g, '')) + '</svg>';
    const img = new Image();
    img.onload = () => { mark = img; };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  const baseTheme2 = applyTheme;
  applyTheme = function () { baseTheme2(); setTimeout(loadMark, 0); };

  function drawHub(x, cx, cy, r, win) {
    const g = x.createRadialGradient(cx, cy - r * 0.25, 0, cx, cy, r);
    g.addColorStop(0, cssVar('--panel2', '#1c2233'));
    g.addColorStop(1, cssVar('--panel', '#121726'));
    x.fillStyle = g;
    x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
    x.lineWidth = Math.max(2, r * 0.03); x.strokeStyle = cssVar('--line2', '#333a4d'); x.stroke();
    x.lineWidth = Math.max(2, r * 0.035); x.strokeStyle = cssVar('--accent', '#7dd3fc');
    x.beginPath(); x.arc(cx, cy, r * 1.09, -Math.PI * 0.62, -Math.PI * 0.12); x.stroke();
    x.fillStyle = win; x.beginPath(); x.arc(cx + r * 1.09 * Math.cos(-Math.PI * 0.12), cy + r * 1.09 * Math.sin(-Math.PI * 0.12), r * 0.085, 0, 7); x.fill();
    if (centerImg) {
      x.save(); x.beginPath(); x.arc(cx, cy, r * 0.92, 0, 7); x.clip();
      x.drawImage(centerImg, cx - r * 0.92, cy - r * 0.92, r * 1.84, r * 1.84); x.restore();
    } else if (S.centerText) {
      x.fillStyle = cssVar('--text', '#fff'); x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '800 ' + Math.round(r * 0.42) + 'px Outfit, Inter, sans-serif'; x.fillText(S.centerText, cx, cy);
    } else if (mark) x.drawImage(mark, cx - r * 0.74, cy - r * 0.74, r * 1.48, r * 1.48);
  }

  // 1.1.5 (demandé) : le fond propre à chaque style de roue (papier, néon, verre…) est posé par la feuille de style sous la roue : l'image le reprend.
  function skinDisc(x, cx, cy, r) {
    const sk = (typeof SK !== 'undefined' && SK[skinNow]) || null;
    if (!sk || !sk.bg) return;
    let fill = sk.bg;
    const m = /^linear-gradient\((\d+)deg,(.+)\)$/.exec(fill);
    if (m) {
      const a = (Number(m[1]) - 90) * Math.PI / 180;
      const g = x.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      const stops = m[2].split(',');
      stops.forEach((s, i) => { const p = s.trim().split(/\s+/); g.addColorStop(Math.max(0, Math.min(1, p[1] ? parseFloat(p[1]) / 100 : i / (stops.length - 1))), p[0]); });
      fill = g;
    }
    x.save();
    x.shadowColor = sk.glow || 'rgba(0,0,0,.4)';
    x.shadowBlur = r * 0.28;
    x.fillStyle = fill;
    x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
    x.restore();
  }

  // Cartes : la carte dessinée suit l'animation choisie (éventail, pile ou booster « collector » avec la jaquette).
  function drawCards(x, cx, cy, r, n, font, pal, win) {
    const style = S.animCards || 'a';
    const booster = style === 'c';
    const last = window.OmniBooster && window.OmniBooster.last;
    const name = String(n.text).split(' \u2022 ')[0];
    const card = booster && last && last.name === name ? last : null;
    const cw = r * (booster ? 1.32 : 1.12), ch = cw / 0.69, tint = (card && card.color) || win;
    const box = (dx, dy, deg, paint) => {
      x.save(); x.translate(cx + dx, cy + dy); x.rotate(deg * Math.PI / 180);
      x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = r * 0.12; x.shadowOffsetY = r * 0.04;
      x.fillStyle = cssVar('--panel2', '#1c2233'); rrect(x, -cw / 2, -ch / 2, cw, ch, cw * 0.07); x.fill();
      x.shadowColor = 'transparent';
      paint();
      x.restore();
    };
    const back = i => () => {
      x.lineWidth = cw * 0.04; x.strokeStyle = pal[i % pal.length]; rrect(x, -cw / 2, -ch / 2, cw, ch, cw * 0.07); x.stroke();
      drawHub(x, 0, 0, cw * 0.2, pal[i % pal.length]);
    };
    if (style === 'a') { box(-r * 0.42, r * 0.1, -16, back(1)); box(r * 0.42, r * 0.1, 16, back(2)); }
    else if (style === 'b') { box(r * 0.14, -r * 0.12, 0, back(2)); box(r * 0.07, -r * 0.06, 0, back(1)); }
    box(0, 0, 0, () => {
      const bw = cw * 0.045;
      const g = x.createLinearGradient(-cw / 2, -ch / 2, cw / 2, ch / 2);
      g.addColorStop(0, tint); g.addColorStop(1, cssVar('--panel', '#121726'));
      x.fillStyle = g; rrect(x, -cw / 2, -ch / 2, cw, ch, cw * 0.07); x.fill();
      x.save(); rrect(x, -cw / 2 + bw, -ch / 2 + bw, cw - 2 * bw, ch - 2 * bw, cw * 0.05); x.clip();
      const pic = card && card.picture;
      if (pic && pic.complete && pic.naturalWidth) {
        const k = Math.max((cw - 2 * bw) / pic.naturalWidth, (ch - 2 * bw) / pic.naturalHeight);
        x.drawImage(pic, -pic.naturalWidth * k / 2, -pic.naturalHeight * k / 2, pic.naturalWidth * k, pic.naturalHeight * k);
      } else drawHub(x, 0, -ch * 0.08, cw * 0.24, win);
      if (booster) {   // le reflet « holographique » de la carte collector
        const h = x.createLinearGradient(-cw / 2, ch / 2, cw / 2, -ch / 2);
        ['rgba(255,77,141,0)', '#ff4d8d', '#ffd93d', '#4dff9a', '#4dc3ff', '#b14dff', 'rgba(177,77,255,0)'].forEach((c, i) => h.addColorStop(0.2 + i * 0.1, c));
        x.globalAlpha = 0.22; x.fillStyle = h; x.fillRect(-cw / 2, -ch / 2, cw, ch); x.globalAlpha = 1;
      }
      x.fillStyle = 'rgba(8,10,22,.88)'; x.fillRect(-cw / 2, ch / 2 - ch * 0.22, cw, ch * 0.22);
      x.restore();
      x.lineWidth = bw; x.strokeStyle = booster ? '#ffd86b' : tint; rrect(x, -cw / 2, -ch / 2, cw, ch, cw * 0.07); x.stroke();
      x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      const fit = shareFit(x, name, cw * 0.84, 2, ch * 0.065, ch * 0.035, 800, font);
      x.font = '800 ' + fit.size + 'px ' + font; x.fillStyle = '#ffffff';
      fit.lines.forEach((l, i) => x.fillText(l, 0, ch / 2 - ch * 0.12 + (i - (fit.lines.length - 1) / 2) * fit.size * 1.1, cw * 0.86));
      if (booster) {
        x.font = '900 ' + ch * 0.033 + 'px ' + font;
        const label = T((card && card.rarity) || 'Holo').toUpperCase();   // 1.3.3 : la rareté de la carte gagnante
        const lw = x.measureText(label).width + cw * 0.1;
        x.fillStyle = '#ffd86b'; rrect(x, -lw / 2, -ch / 2 + ch * 0.05, lw, ch * 0.062, ch * 0.031); x.fill();
        x.fillStyle = '#2a1c00'; x.fillText(label, 0, -ch / 2 + ch * 0.093);
      }
    });
  }

  drawShare = function (W, H) {
    const n = lastWin, cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    const wide = W >= H, u = Math.min(W, H) / 1080;
    // 1.1.4 (demandé) : image accordée à la roue : police du style, couleurs de la palette, fond du thème.
    const font = cssVar('--head', '') ? cssVar('--head', '') + ', Outfit, Inter, sans-serif' : 'Outfit, Inter, sans-serif';
    const pal = (colors && colors.length ? colors : ['#00f0ff', '#3b82f6', '#8b5cf6']).slice(0, 12);
    const rainbow = (x0, y0, x1, y1, ctx) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      pal.forEach((c, i) => g.addColorStop(pal.length > 1 ? i / (pal.length - 1) : 0, c));
      return g;
    };
    const bg = cssVar('--bg', '#0a0d14'), panel = cssVar('--panel', '#121726'), panel2 = cssVar('--panel2', '#1c2233');
    const text = cssVar('--text', '#eef2ff'), muted = cssVar('--muted', '#9aa4bf'), accent = cssVar('--accent', '#7dd3fc'), line = cssVar('--line2', '#333a4d');
    const win = n.color || accent;
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    const glow = (gx, gy, radius, color, alpha) => {
      const g = x.createRadialGradient(gx, gy, 0, gx, gy, radius);
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.globalAlpha = alpha; x.fillStyle = g; x.fillRect(0, 0, W, H); x.globalAlpha = 1;
    };
    const wx = wide ? W * 0.29 : W * 0.5, wy = wide ? H * 0.5 : H * 0.32;
    const R0 = wide ? Math.min(H * 0.41, W * 0.24) : Math.min(W * 0.41, H * 0.25);
    glow(wx, wy, R0 * 1.9, win, 0.34);
    pal.slice(0, 4).forEach((c, i) => glow(i % 2 ? W * 0.96 : W * 0.04, i < 2 ? H * 0.04 : H * 0.96, Math.max(W, H) * 0.34, c, 0.2));
    x.lineWidth = 16 * u; x.strokeStyle = rainbow(0, 0, W, H, x); x.strokeRect(8 * u, 8 * u, W - 16 * u, H - 16 * u);

    // à gauche (en haut) : la roue de l'écran, avec son style et sa flèche ; sinon l'objet du tirage (dé, pièce, carte)
    const live = n.mode === 'wheel' && S.mode === 'wheel' && currentWheel === n.wheel ? document.getElementById('wheel') : null;
    if (live && live.width) {
      skinDisc(x, wx, wy, R0);
      x.drawImage(live, wx - R0, wy - R0, R0 * 2, R0 * 2);
      x.lineWidth = 6 * u; x.strokeStyle = cssVar('--line', line); x.beginPath(); x.arc(wx, wy, R0, 0, 7); x.stroke();
      drawHub(x, wx, wy, R0 * 0.25, win);
    } else if (n.mode === 'die' || n.mode === 'coin') emblem(x, wx, wy, R0 * 0.8, n);
    else if (n.mode === 'cards') drawCards(x, wx, wy, R0 * (wide ? 1 : 0.92), n, font, pal, win);
    else {
      const cw = R0 * 1.15, ch = R0 * 1.6;
      x.fillStyle = panel2; rrect(x, wx - cw / 2, wy - ch / 2, cw, ch, 36 * u); x.fill();
      x.lineWidth = 8 * u; x.strokeStyle = win; x.stroke();
      drawHub(x, wx, wy, R0 * 0.34, win);
    }

    // à droite (en bas) : la carte du résultat
    const cardX = wide ? W * 0.555 : W * 0.07, cardW = wide ? W * 0.4 : W * 0.86;
    const cardY = wide ? H * 0.14 : H * 0.6, cardH = wide ? H * 0.72 : H * 0.34;
    x.globalAlpha = 0.86; x.fillStyle = panel; rrect(x, cardX, cardY, cardW, cardH, 40 * u); x.fill(); x.globalAlpha = 1;
    x.lineWidth = 6 * u; x.strokeStyle = rainbow(cardX, cardY, cardX + cardW, cardY + cardH, x); x.stroke();
    x.fillStyle = win; rrect(x, cardX + 56 * u, cardY - 7 * u, 180 * u, 14 * u, 7 * u); x.fill();
    const mid = cardX + cardW / 2, inner = cardW - 110 * u;
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.fillStyle = muted; x.font = '700 ' + 32 * u + 'px ' + font;
    if (x.letterSpacing !== undefined) x.letterSpacing = 7 * u + 'px';
    x.fillText(String(n.caption || T('Résultat')).toUpperCase(), mid, cardY + 90 * u, inner);
    if (x.letterSpacing !== undefined) x.letterSpacing = '0px';

    const picks = String(n.text).split(' \u2022 ');
    const space = cardH - (wide ? 340 : 270) * u, top = cardY + 130 * u;
    x.fillStyle = text;
    if (picks.length > 1) {
      const shown = picks.slice(0, 6), step = Math.min(92 * u, space / shown.length);
      shown.forEach((p, i) => {
        const fit = shareFit(x, p, inner, 1, step * 0.72, 24 * u, 800, font);
        x.font = '800 ' + fit.size + 'px ' + font; x.fillStyle = text;
        x.fillText(fit.lines[0], mid, top + step * (i + 0.8), inner);
      });
    } else {
      let max = (wide ? 150 : 110) * u, fit, lh, block;
      do {   // un nom long rapetisse jusqu'à tenir au-dessus du nom de la roue
        fit = shareFit(x, n.text, inner, wide ? 4 : 3, max, 30 * u, 800, font);
        lh = fit.size * 1.1; block = lh * fit.lines.length; max -= 8 * u;
      } while (block > space && max > 34 * u);
      x.font = '800 ' + fit.size + 'px ' + font; x.fillStyle = text;
      fit.lines.forEach((l, i) => x.fillText(l, mid, top + Math.max(0, (space - block) / 2) + lh * (i + 0.82), inner));
    }

    const foot = cardY + cardH;
    x.fillStyle = text; x.font = '600 ' + 40 * u + 'px ' + font;
    x.fillText(lastSeg(n.wheel || '') || T('Roue des choix'), mid, foot - (wide ? 118 : 96) * u, inner);
    x.fillStyle = muted; x.font = '500 ' + 30 * u + 'px ' + font;
    x.fillText(new Date(n.t).toLocaleString(R.lang === 'en-US' ? 'en-US' : 'fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }), mid, foot - (wide ? 68 : 50) * u, inner);

    // en bas : la palette de la roue et la signature
    const dots = pal.slice(0, 8), by = H - 48 * u;
    dots.forEach((c, i) => { x.fillStyle = c; x.beginPath(); x.arc(56 * u + i * 30 * u, by, 10 * u, 0, 7); x.fill(); });
    x.textAlign = 'right'; x.fillStyle = muted; x.font = '700 ' + 28 * u + 'px ' + font;
    x.fillText('Omni · ' + T('Roue des choix'), W - 48 * u, by + 10 * u);
    return cv;
  };

  // ---------- messages d'Omni ----------
  R.on((m) => {
    if (m.t === 'pad') { root.classList.add('omni-pad'); press(m.k); }
    else if (m.t === 'type') { if (document.getElementById('omni-kb')) kbType({ key: String(m.key), shiftKey: m.shift === true }); }
    else if (m.t === 'move') moveCursor(Number(m.x) || 0, Number(m.y) || 0);
    else if (m.t === 'touch') { root.classList.add('omni-pad'); setCursor(true); moveCursor(Number(m.x) || 0, Number(m.y) || 0); }   // 1.1.8 : pavé tactile
    else if (m.t === 'theme') { omniVars = m.vars || null; applyTheme(); resizeCanvas(true); buildCache(); draw(); }
    else if (m.t === 'glyphs') paintGlyphs(m.glyphs);
    else if (m.t === 'focus') { window.focus(); if (window.OmniBooster && window.OmniBooster.isOpen()) window.OmniBooster.focus(); else if (consoleMode) home(); }
    else if (m.t === 'leaving') { try { persist(); } catch (e) { /* rien à garder */ } try { setBgm(false); if (audio) audio.suspend(); } catch (e) { /* sans son */ } }
  });
  window.addEventListener('pagehide', () => { try { persist(); } catch (e) { /* fermeture */ } });
  document.addEventListener('pointerdown', () => root.classList.remove('omni-pad'), true);   // souris reprise : plus de cadre forcé en mode bureau
  applyTheme();
  loadMark();
  // ---------- 1.4.5 : la roue allégée du bureau (maquette validée) ----------
  // La barre de gauche disparaît : ses outils sont dans « ⋯ » en haut à droite, et « Stats » est sous la liste. Le mode de tirage et les
  // réglages rapides passent au bas du panneau. Rien n'est retiré. La console, le téléphone et les petites fenêtres gardent l'ancienne page.
  if (R.mode === 'desktop') {
    const panel = $('panel'), modeBar = $('modeBar'), chips = $('chipRow');
    const stage = modeBar.parentNode, after = chips.nextSibling;
    const svg = name => '<svg class="ic" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
    const more = mk('button', 'icon-btn flat omni-more', svg('more'));
    more.type = 'button';
    more.title = T('Dossiers, historique, réglages, aide');
    more.setAttribute('aria-label', more.title);
    more.addEventListener('click', () => popMenu(more, [
      { ic: 'folder', t: T('Dossiers et roues'), fn: () => openTree() },
      { ic: 'search', t: T('Chercher dans les roues'), fn: () => { showTab('list'); panel.classList.add('omni-find'); $('searchBox').focus(); } },
      { ic: 'moon', t: T('Soirée'), fn: () => showTab('night') },
      { ic: 'clock', t: T('Historique'), fn: () => showTab('history') },
      { ic: 'sliders', t: T('Réglages'), fn: () => showTab('settings') },
      { sep: 1 },
      { ic: 'file', t: T('Fichier : importer, exporter'), fn: () => setTimeout(() => openFileMenu(more), 0) },
      { ic: 'help', t: T('Aide'), fn: () => openHelp() }
    ], true));
    document.querySelector('.top-right').appendChild(more);
    const stats = mk('button', 'sc omni-stats', svg('chart') + '<span></span>');
    stats.type = 'button';
    stats.querySelector('span').textContent = T('Stats');
    stats.addEventListener('click', () => showTab('stats'));
    chips.appendChild(stats);
    const back = mk('button', 'btn-action ghost omni-back', svg('chev-right') + '<span></span>');
    back.type = 'button';
    back.querySelector('span').textContent = T('Retour aux choix');
    back.addEventListener('click', () => showTab('list'));
    panel.insertBefore(back, $('tab-list'));
    $('searchBox').addEventListener('blur', () => { if (!$('searchBox').value) panel.classList.remove('omni-find'); });
    const undoRedo = Array.from(document.querySelectorAll('.searchrow > button'));
    const head = document.querySelector('#tab-list .pane-head'), row = document.querySelector('.searchrow');
    let wide = null;
    const place = () => {
      const lite = !MOBQ.matches;
      root.classList.toggle('omni-lite', lite);
      // 1.4.6 (demandé) : en « Dé » et en « Pièce » le panneau est caché ; le choix du mode reprend alors sa place sous le
      // bouton, sinon on reste bloqué dans ce mode.
      const inPanel = lite && !document.body.classList.contains('solo');
      if (inPanel && modeBar.parentNode !== panel) panel.append(modeBar, chips);
      else if (!inPanel && modeBar.parentNode !== stage) {
        stage.insertBefore(chips, after);
        stage.insertBefore(modeBar, chips);
      }
      if (wide === lite) return;
      wide = lite;
      if (lite) undoRedo.forEach(b => head.insertBefore(b, $('modeBtn')));
      else undoRedo.forEach(b => row.appendChild(b));
    };
    MOBQ.addEventListener('change', place);
    new MutationObserver(place).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    place();
  }

  // ---------- 1.4.5 : la roue du mode console (maquette validée) ----------
  // La roue à gauche ; à droite son nom, le nombre de choix et de grands boutons. Rien n'est retiré : « Mes choix » et « Mode soirée »
  // montrent le panneau à la place des boutons (Retour le referme), et « Plus » garde les tirages, le tournoi, le son et le reste.
  let tvBox = null, tvGo = null;
  const tvOn = () => !!tvBox && root.classList.contains('omni-tv');
  const tvPanel = () => tvOn() && root.classList.contains('omni-tv-panel');
  function toggleTvSound() { $('optSound').checked = !$('optSound').checked; onSettingsChange(); }
  function tvShow(tab) {
    showTab(tab);
    root.classList.add('omni-tv-panel');
    setTimeout(() => { if (!tvPanel()) return; if (tab === 'list') openList(); else focusOn(items($('tab-' + tab))[0] || document.querySelector('.tab.active')); }, 60);
  }
  function tvClose() { root.classList.remove('omni-tv-panel'); focusOn(tvGo); }
  function tvTree() {   // la liste des roues s'ouvre sur la roue affichée
    openTree();
    setTimeout(() => { const b = [...$('treeBox').querySelectorAll('button[data-a="op"]')].find(x => x.dataset.p === currentWheel); if (b) focusOn(b); }, 40);
  }
  function tvMore(from) {
    popMenu(from, [
      { ic: 'trophy', t: T('Tournoi'), fn: () => setTimeout(() => { forceT = true; spin(); }, 0) },
      { ic: 'volume', t: T(S.sound ? 'Couper le son' : 'Mettre le son'), fn: toggleTvSound },
      { sep: 1 },
      { ic: 'folder', t: T('Dossiers et roues'), fn: () => openTree() },
      { ic: 'chart', t: T('Stats'), fn: () => tvShow('stats') },
      { ic: 'clock', t: T('Historique'), fn: () => tvShow('history') },
      { ic: 'sliders', t: T('Réglages'), fn: () => tvShow('settings') },
      { ic: 'file', t: T('Fichier : importer, exporter'), fn: () => { tvShow('list'); setTimeout(() => openFileMenu($('fileBtn')), 90); } },
      { ic: 'help', t: T('Aide'), fn: () => tvShow('help') }
    ], true);
    setTimeout(home, 30);
  }
  if (consoleMode) {
    const svg = name => '<svg class="ic" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
    tvBox = mk('section', 'omni-tv-side');
    const name = mk('h2'); name.setAttribute('data-notr', '');
    const count = mk('p', 'omni-tv-count');
    const button = (cls, ic_, label, run) => {
      const b = mk('button', 'omni-tv-btn ' + cls, svg(ic_) + '<span></span>');
      b.type = 'button';
      b.querySelector('span').textContent = T(label);
      b.addEventListener('click', run);
      return b;
    };
    tvGo = button('omni-tv-go', 'wheel', 'Tourner la roue', () => spin());
    // 1.4.6 (vu à l'essai : « bloqué en dé ») : les quatre tirages sont toujours à l'écran, au-dessus du gros bouton.
    const modes = mk('div', 'omni-tv-modes');
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', T('Mode de tirage'));
    for (const [id, label, ic_] of [['wheel', 'Roue', 'wheel'], ['cards', 'Cartes', 'card'], ['die', 'Dé', 'dice'], ['coin', 'Pièce', 'coin']]) {
      const b = button('omni-tv-mode', ic_, label, () => { setDrawMode(id); paint(); });
      b.dataset.mode = id;
      modes.append(b);
    }
    const more = button('omni-tv-more', 'more', 'Plus', () => tvMore(more));
    tvBox.append(name, count, modes, tvGo,
      button('omni-tv-list', 'list', 'Mes choix', () => tvShow('list')),
      button('omni-tv-tree', 'folder', 'Changer de roue', () => tvTree()),
      button('omni-tv-night', 'moon', 'Mode soirée', () => tvShow('night')),
      more);
    document.querySelector('main.layout').appendChild(tvBox);
    const paint = () => {
      name.textContent = $('wheelTitle').textContent;
      const n = String(wheelsDatabase[currentWheel] ? wheelsDatabase[currentWheel].filter(x => String(x).trim()).length : 0);
      count.textContent = n === '1' ? T('1 choix') : T('{n} choix').replace('{n}', n);
      const label = document.querySelector('.btn-spin .sl');
      if (label) tvGo.querySelector('span').textContent = label.textContent;
      const icon = document.querySelector('.btn-spin use');
      if (icon) tvGo.querySelector('use').setAttribute('href', icon.getAttribute('href'));
      for (const b of modes.children) b.setAttribute('aria-pressed', b.dataset.mode === S.mode ? 'true' : 'false');
    };
    new MutationObserver(paint).observe($('wheelTitle'), { childList: true, characterData: true, subtree: true });
    new MutationObserver(paint).observe(document.querySelector('.btn-spin'), { childList: true, characterData: true, subtree: true, attributes: true });
    new MutationObserver(paint).observe($('rows'), { childList: true, subtree: true });
    $('rows').addEventListener('input', paint);
    const place = () => {
      root.classList.toggle('omni-tv', !MOBQ.matches);
      if (MOBQ.matches) root.classList.remove('omni-tv-panel');
      window.dispatchEvent(new Event('resize'));
    };
    MOBQ.addEventListener('change', place);
    place();
    paint();
    setTimeout(paint, 200);
  }

  setTimeout(() => { entry = currentWheel; paintHub(); if (consoleMode) focusOn(tvOn() ? tvGo : hub); R.tell('ready'); }, 0);
})();
