'use strict';
// 1.3.3 (demandé) : « Pour toi › Collection de cartes », au bureau et en mode console, rangée comme un classeur :
// des pages de 9 pochettes, une par jeu de la bibliothèque. Une carte choisie s'ouvre en grand, avec les autres cartes
// déjà tirées pour ce jeu. Ce qui n'a jamais été tiré ne se voit pas : la pochette reste vide, sans nom ni image.
(function (factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else window.OmniCards = lib;
})(function () {
  const PER_PAGE = 9;
  const FILTERS = [['all', 'Toutes'], ['got', 'Obtenues']];
  const SORTS = [['name', 'Nom'], ['rarity', 'Rareté'], ['launcher', 'Launcher'], ['date', 'Date'], ['copies', 'Exemplaires']];
  let filter = 'all', sort = 'name', page = 0, watcher = null;
  // 1.4.5 : au bureau, la collection se montre en grille (les cartes obtenues) ou en classeur. Le choix est retenu sur ce PC.
  const GRID_STEP = 60, NEW_MS = 24 * 3600 * 1000;
  const LOOK_KEY = 'omni-cartes-affichage';
  let show = 'toutes', rarity = '', platform = '', shownMax = GRID_STEP;
  const look = () => { try { return localStorage.getItem(LOOK_KEY) === 'classeur' ? 'classeur' : 'grille'; } catch (e) { return 'grille'; } };
  const setLook = (v) => { try { localStorage.setItem(LOOK_KEY, v); } catch (e) { /* stockage indisponible : le choix vaut pour cette fois */ } };

  // Les cartes obtenues à montrer dans la grille, de la plus rare à la plus courante.
  function pick(slots, what, rar, launcher, rank, now) {
    const list = slots.filter(s => s.owned &&
      (what !== 'nouvelles' || now - Date.parse(s.first || '') < NEW_MS) &&
      (what !== 'doubles' || s.total > 1) &&
      (!rar || s.best === rar) &&
      (!launcher || s.launchers.includes(launcher)));
    return list.sort((a, b) => rank(b.best) - rank(a.best) || a.title.localeCompare(b.title, 'fr'));
  }

  // Les pages à montrer : « at » est la première page voulue ; à deux pages, on commence toujours par une page de gauche.
  function spreadOf(count, at, spread) {
    const total = Math.max(1, Math.ceil(count / PER_PAGE));
    let first = Math.min(Math.max(0, at), total - 1);
    first -= first % spread;
    return { total, first, last: Math.min(total, first + spread) - 1, end: (total - 1) - (total - 1) % spread };
  }

  // Les cases à montrer, dans l'ordre choisi. rank : la place d'une rareté (de la plus courante à la plus rare).
  function select(slots, filter, sort, rank) {
    const list = slots.filter(s => filter === 'got' ? s.owned : filter === 'miss' ? !s.owned : true);
    const name = (a, b) => a.title.localeCompare(b.title, 'fr');
    const by = {
      name,
      rarity: (a, b) => (b.owned ? rank(b.best) : -1) - (a.owned ? rank(a.best) : -1) || name(a, b),
      launcher: (a, b) => (a.launchers[0] || '~').localeCompare(b.launchers[0] || '~', 'fr') || name(a, b),
      date: (a, b) => (b.last || '').localeCompare(a.last || '') || name(a, b),
      copies: (a, b) => b.total - a.total || name(a, b)
    };
    return list.sort(by[sort] || name);
  }

  // Deux pages côte à côte seulement si les cartes y restent assez grandes (en mode console : une page, lisible sur une télé).
  const twoPages = (width, height) => width >= 6 * Math.min(150, Math.max(96, (height - 300) * 0.23)) + 130;

  // 1.3.4 : sous le bouton « Ouvrir un booster » : la réserve, le compteur du jour et l'attente. « t » : la traduction.
  function boosterText(b, now, t) {
    const parts = [t('Boosters en réserve : {n}', { n: b.stock }), t('Ouverts aujourd\'hui : {d} sur {m}', { d: b.opened, m: b.max })];
    if (b.bonus) parts.push(t('Boosters d\'essai : {n}', { n: b.bonus }));
    if (b.opened >= b.max) { if (!b.bonus) parts.push(t('Reviens demain : la limite du jour est atteinte.')); }
    else if (b.nextAt) parts.push(t('Prochain booster dans {n} min.', { n: Math.max(1, Math.ceil((b.nextAt - now) / 60000)) }));
    return parts.join(' · ');
  }

  // Le bouton « Ouvrir un booster » de la collection, avec son décompte.
  function boosterBlock(first, empty, onShow) {
    const { h, call, toast, I18N } = A();
    let b = first || { stock: 0, opened: 0, max: 8, canOpen: false, nextAt: 0 };
    let day = new Date().toDateString();
    const line = h('p', { class: 'status-line', id: 'omc-stock', 'data-notr': '' });
    const button = h('button', { type: 'button', class: 'btn primary', id: 'omc-booster', onclick: () => {
      if (empty) toast(I18N.t('Ta bibliothèque est vide pour le moment.'), true);
      else if (!b.canOpen) toast(boosterText(b, Date.now(), I18N.t.bind(I18N)), true);
      else window.OmniRoueHost.openBooster();
    } }, 'Ouvrir un booster');
    const show = () => {
      line.textContent = boosterText(b, Date.now(), I18N.t.bind(I18N));
      // « aria-disabled » et non « disabled » : à la manette, le curseur peut s'y poser et l'explication s'affiche.
      button.setAttribute('aria-disabled', b.canOpen && !empty ? 'false' : 'true');
      if (onShow) onShow(b);
    };
    show();
    const timer = setInterval(async () => {
      if (!line.isConnected) { clearInterval(timer); return; }   // page quittée (ou jamais affichée) : le minuteur s'arrête
      if ((b.nextAt && Date.now() >= b.nextAt) || new Date().toDateString() !== day) {   // un booster de plus, ou un nouveau jour
        day = new Date().toDateString();
        const again = await call('cardsView');
        if (again && again.booster) b = again.booster;
      }
      show();
    }, 10000);
    return h('div', { class: 'omc-booster' }, button, line);
  }

  const A = () => window.LudoApp;
  const R = () => window.OmniRarity;

  function picture(slot) {
    const { h, coverNode, S } = A();
    const game = slot.gameId ? S.games.find(g => g.id === slot.gameId) : null;
    if (game) return coverNode(game, 'omc-pic');
    const img = slot.cover ? h('img', { src: slot.cover, alt: '', loading: 'lazy', onerror: e => e.target.remove() }) : null;
    return h('div', { class: 'omc-pic', 'aria-hidden': 'true' }, img);
  }

  function mark() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 200 200'); svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(NS, 'use'); use.setAttribute('href', '#omni-mark');
    svg.appendChild(use);
    return svg;
  }

  // Une carte d'une rareté donnée (le même dessin dans la pochette, en grand et à l'ouverture : shared/tcg.js). live : la carte bouge.
  function face(slot, id, count, live) {
    const rar = R().get(id);
    return window.OmniTcg.card({
      rarity: rar, full: R().fullArt(rar.id), title: slot.title, art: picture(slot), genre: slot.genre, launchers: slot.launchers,
      hours: slot.hours, ach: slot.ach, lastPlayed: slot.lastPlayed, num: slot.num, of: slot.of, copies: count, live,
      logo: rar.id === 'omni' ? mark() : null
    });
  }

  // La carte en grand : seules les raretés déjà tirées pour ce jeu sont proposées.
  function view(slot) {
    const { h, openModal, openGame, I18N } = A();
    const versions = R().LIST.filter(r => slot.counts[r.id]);
    const big = h('div', { class: 'omc-big', id: 'omc-big' });
    const note = h('p', { class: 'omc-which', id: 'omc-which', 'aria-live': 'polite' });
    const buttons = versions.map(r => h('button', { type: 'button', class: 'omc-version', 'data-rar': r.id, onclick: () => show(r.id) },
      face(slot, r.id, slot.counts[r.id])));
    const show = id => {
      big.replaceChildren(face(slot, id, slot.counts[id], true));
      note.replaceChildren(h('b', null, R().get(id).name), h('span', { 'data-notr': '' }, ' · ' + I18N.t('Exemplaires : {n}', { n: slot.counts[id] })));
      buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.rar === id ? 'true' : 'false'));
    };
    const day = iso => new Date(iso).toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' });
    openModal({
      title: slot.title,
      body: h('div', { class: 'omc-view' }, big, h('div', { class: 'omc-side' },
        note,
        versions.length > 1 ? h('p', { class: 'note' }, 'Tes cartes de ce jeu') : null,
        versions.length > 1 ? h('div', { class: 'omc-versions', role: 'group', 'aria-label': 'Tes cartes de ce jeu' }, buttons) : null,
        slot.first ? h('p', { class: 'note', 'data-notr': '' }, I18N.t('Obtenue la première fois le {d}.', { d: day(slot.first) })) : null,
        slot.inLibrary ? null : h('p', { class: 'note' }, 'Ce jeu n\'est plus dans ta bibliothèque : sa carte reste.'))),
      buttons: [slot.inLibrary ? { label: 'Voir la fiche du jeu', id: 'omc-open', onClick: () => openGame(slot.gameId) } : null, { label: 'Fermer', primary: true }]
    });
    show(slot.best);
  }

  // Une pochette du classeur. Jamais tirée : vide, et on ne peut pas la choisir.
  function pocket(slot) {
    const { h, S } = A();
    // En mode console, le curseur passe aussi sur les pochettes vides (sinon des cartes seraient inaccessibles à la manette).
    if (!slot.owned) return h('div', { class: 'omc-pocket empty', role: 'img', 'aria-label': 'Pochette vide', tabindex: S.console ? '0' : null });
    return h('button', { type: 'button', class: 'omc-pocket', onclick: () => view(slot) }, face(slot, slot.best, slot.total));
  }

  // 1.4.5 : la page « Cartes » du bureau : les boosters à gauche, la collection à droite.
  function desk(box, r, slots) {
    const { h, call, toast, I18N, segmented, openPhoneModal, icon, showView } = A();
    const got = slots.filter(s => s.owned);
    const count = document.getElementById('dz-count');
    if (count) count.textContent = I18N.t('{n} sur {t}', { n: got.length, t: slots.length });
    const ready = h('h2', { class: 'omc-ready', id: 'omc-ready', 'data-notr': '' });
    const packs = h('aside', { class: 'omc-packs', id: 'omc-head' },
      h('div', { class: 'omc-pack', 'aria-hidden': 'true' }, mark()),
      ready,
      boosterBlock(r && r.booster, !slots.some(s => s.inLibrary), (b) => {
        const n = Math.max(0, Math.min(b.stock, b.max - b.opened)) + (b.bonus || 0);
        ready.textContent = I18N.t(n > 1 ? '{n} boosters à ouvrir' : '{n} booster à ouvrir', { n });
      }),
      h('p', { class: 'note' }, '10 cartes, au moins une Holo. Un booster arrive toutes les heures (8 en réserve au plus) et tu peux en ouvrir 8 par jour.'),
      h('p', { class: 'status-line', id: 'omc-total', 'data-notr': '' }, I18N.t('Boosters ouverts : {b}', { b: (r && r.packs) || 0 })));
    const main = h('div', { class: 'omc-main' });
    const draw = () => {
      const mode = look();
      const toggle = segmented('omc-look', [['grille', 'Grille'], ['classeur', 'Classeur']], mode, v => { setLook(v); draw(); }, 'Présentation');
      if (mode === 'classeur') { main.replaceChildren(...binderParts(slots, toggle)); return; }
      if (watcher) { watcher.disconnect(); watcher = null; }
      const launchers = [...new Set(got.flatMap(s => s.launchers))].sort((a, b) => a.localeCompare(b, 'fr'));
      const grid = h('div', { class: 'omc-grid', id: 'omc-grid' });
      const empty = h('p', { class: 'note', id: 'omc-empty' });
      const more = h('button', { type: 'button', class: 'btn', id: 'omc-more', onclick: () => { shownMax += GRID_STEP; paint(); } }, 'Voir plus de cartes');
      const paint = () => {
        const list = pick(slots, show, rarity, platform, R().index, Date.now());
        grid.replaceChildren(...list.slice(0, shownMax).map(pocket));
        more.hidden = list.length <= shownMax;
        empty.hidden = list.length > 0;
        empty.textContent = I18N.t(!got.length ? 'Aucune carte pour le moment : ouvre un booster.' : 'Aucune carte ne correspond.');
      };
      const again = () => { shownMax = GRID_STEP; paint(); };
      const choice = (id, label, value, rows, set) => h('select', { class: 'input omc-select', id, 'aria-label': label, onchange: e => { set(e.target.value); again(); } },
        rows.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
      if (platform && !launchers.includes(platform)) platform = '';
      main.replaceChildren(
        h('div', { class: 'omc-tools' },
          segmented('omc-show', [['toutes', 'Toutes'], ['nouvelles', 'Nouvelles'], ['doubles', 'Doubles']], show, v => { show = v; again(); }, 'Afficher'),
          h('div', { class: 'omc-right' },
            choice('omc-rarity', 'Rareté', rarity, [['', 'Toutes les raretés']].concat(R().LIST.map(x => [x.id, x.name])), v => { rarity = v; }),
            choice('omc-platform', 'Plateforme', platform, [['', 'Toutes les plateformes']].concat(launchers.map(l => [l, l])), v => { platform = v; }),
            toggle)),
        grid, more, empty,
        h('div', { class: 'omc-stats' }, R().LIST.map(x => h('span', { class: 'omc-stat rar-' + x.id },
          h('i', { 'aria-hidden': 'true' }, x.mark + ' '), h('span', null, x.name), ' ', h('b', { 'data-notr': '' }, String(got.filter(s => s.best === x.id).length))))));
      paint();
    };
    box.replaceChildren(h('div', { class: 'row omc-phone' },
      // 1.4.14 (demandé) : un seul QR code envoie et reçoit ; « Importer » prend un fichier posé sur ce PC.
      h('button', { type: 'button', class: 'btn', id: 'omc-send', title: 'Envoyer et recevoir avec le téléphone, par QR code', onclick: openPhoneModal }, icon('qr', 18), h('span', null, 'Synchroniser (QR code)')),
      h('button', { type: 'button', class: 'btn', id: 'omc-receive', title: 'Importer le fichier envoyé par ton téléphone', onclick: async () => { const res = await call('phoneImport'); if (res && !res.canceled && res.message) { toast(res.message, !res.ok); if (res.ok && A().S.view === 'cartes') showView('cartes'); } } }, 'Importer')),
      h('div', { class: 'omc-desk' }, packs, main));
    draw();
    if (window.OmniRoueHost && window.OmniRoueHost.cameBack()) setTimeout(() => { const b = document.getElementById('omc-booster'); if (b) b.focus(); }, 150);
  }

  // 1.4.16 (demandé) : la page tourne autour des anneaux comme dans un vrai classeur, avec un bruit de papier (désactivable). 2.0 : en mode console aussi.
  const SOUND_KEY = 'omni.binderSound';
  const soundOn = () => { try { return localStorage.getItem(SOUND_KEY) !== 'non'; } catch (e) { return true; } };
  const setSound = (v) => { try { localStorage.setItem(SOUND_KEY, v ? 'oui' : 'non'); } catch (e) { /* stockage indisponible */ } };
  let audio = null;
  function pageSound() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audio) audio = new AC();
      if (audio.state === 'suspended') audio.resume();
      // un froissement qui monte, puis la page qui se pose : du bruit filtré, aucun fichier à charger
      const burst = (at, dur, type, from, to, level) => {
        const n = Math.floor(audio.sampleRate * dur);
        const buffer = audio.createBuffer(1, n, audio.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (0.55 + 0.45 * Math.random() * Math.sin(i / 90));
        const src = audio.createBufferSource();
        src.buffer = buffer;
        const filter = audio.createBiquadFilter();
        filter.type = type;
        filter.Q.value = 0.8;
        const t = audio.currentTime + at;
        filter.frequency.setValueAtTime(from, t);
        filter.frequency.exponentialRampToValueAtTime(to, t + dur);
        const gain = audio.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(level, t + dur * 0.35);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(audio.destination);
        src.start(t);
      };
      burst(0, 0.55, 'bandpass', 900, 3800, 0.3);
      burst(0.64, 0.12, 'lowpass', 700, 180, 0.45);
    } catch (e) { /* pas de son disponible : la page tourne en silence */ }
  }

  // Une image de la page, sans rien qu'on puisse choisir : elle ne sert que pendant que la page tourne.
  function still(sheet) {
    const copy = sheet.cloneNode(true);
    for (const b of copy.querySelectorAll('button')) {
      const s = document.createElement('span');
      s.className = b.className;
      s.append(...b.childNodes);
      b.replaceWith(s);
    }
    for (const el of copy.querySelectorAll('[tabindex]')) el.removeAttribute('tabindex');   // à la manette, le curseur n'entre pas dans la page qui tourne
    return copy;
  }

  // 2.1.1 (demandé) : la feuille est découpée en bandes accrochées les unes aux autres ; elle se courbe en
  // tournant autour des anneaux, s'assombrit quand elle se dresse et porte son ombre sur les pages du dessous.
  const STRIPS = 8, TURN_MS = 760, BEND = 6.5, EASE = 'cubic-bezier(.42,.02,.24,1)';
  // old : les pages d'avant (copies). Les nouvelles sont déjà en place dessous. « ready » : attend que leurs jaquettes soient prêtes.
  function flip(sheets, old, forward, ready) {
    const { h } = A();
    const now = [...sheets.querySelectorAll(':scope > .omc-sheet')];
    if (!now.length || !old.length) return () => {};
    const two = now.length === 2 && old.length === 2;
    const layer = h('div', { class: 'omc-flip', 'aria-hidden': 'true' });
    layer.inert = true;
    const place = (node, ref) => {
      Object.assign(node.style, { position: 'absolute', left: ref.offsetLeft + 'px', top: ref.offsetTop + 'px', width: ref.offsetWidth + 'px', height: ref.offsetHeight + 'px' });
      return node;
    };
    const [left, right] = two ? now : [now[0], now[0]];
    const half = two ? (right.offsetLeft - left.offsetLeft - left.offsetWidth) / 2 : 0;   // l'axe des anneaux, entre les deux pages
    const from = two ? (forward ? right : left) : now[0];
    const width = from.offsetWidth, part = width / STRIPS;
    // Ce qui se voit au recto et au verso de la feuille. Sur une seule page : le verso est nu.
    const front = two ? (forward ? old[1] : old[0]) : (forward ? old[0] : now[0]);
    const back = two ? (forward ? left : right) : null;
    const fromRight = two && !forward;   // la feuille de gauche : les anneaux sont à sa droite
    const casts = [];
    const cast = (ref, side, frames) => {
      const c = place(h('div', { class: 'omc-cast ' + side }), ref);
      layer.appendChild(c);
      casts.push([c, frames]);
    };
    if (two) {
      // l'autre page d'avant reste là jusqu'à ce que la feuille se pose
      layer.appendChild(place(still(forward ? old[0] : old[1]), forward ? left : right));
      cast(forward ? right : left, forward ? 'right' : 'left', [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }]);
      cast(forward ? left : right, forward ? 'left' : 'right', [{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 0.9, offset: 0.78 }, { opacity: 0 }]);
    } else if (!forward) {
      layer.appendChild(place(still(old[0]), now[0]));
    }
    const leaf = place(h('div', { class: 'omc-leaf ' + (forward ? 'next' : 'prev') + (two ? '' : ' solo') }), from);
    const bands = [];
    let parent = leaf;
    for (let n = 0; n < STRIPS; n++) {   // n = 0 : la bande contre les anneaux
      const band = h('div', { class: 'omc-strip' });
      band.style.width = part + 'px';
      if (fromRight) {
        band.style.left = (n === 0 ? width - part : -part) + 'px';
        band.style.transformOrigin = (n === 0 ? part + half : part) + 'px center';
      } else {
        band.style.left = (n === 0 ? 0 : part) + 'px';
        band.style.transformOrigin = (n === 0 ? -half : 0) + 'px center';
      }
      const face = (cls, sheet, at) => {
        const copy = sheet ? still(sheet) : h('div', { class: 'omc-sheet' });
        Object.assign(copy.style, { position: 'absolute', left: -at + 'px', top: '0', width: width + 'px', height: '100%' });
        const shade = h('i');
        band.appendChild(h('div', { class: 'omc-face ' + cls }, copy, shade));
        return shade;
      };
      const a = face('omc-recto', front, (fromRight ? STRIPS - 1 - n : n) * part);
      const b = face('omc-verso', back, (fromRight ? n : STRIPS - 1 - n) * part);
      bands.push({ band, a, b });
      parent.appendChild(band);
      parent = band;
    }
    layer.appendChild(leaf);
    sheets.appendChild(layer);
    let timer = null;
    const done = () => { clearTimeout(timer); layer.remove(); };
    const run = () => {
      if (!layer.isConnected) return;
      const how = { duration: TURN_MS, easing: EASE, fill: 'forwards' };
      const sign = forward ? -1 : 1;   // sens de la rotation
      const full = two ? 180 : 100;
      // Sur une seule page, revenir en arrière : la page précédente arrive depuis le côté.
      const reverse = !two && !forward;
      const turnFrames = list => (reverse ? list.slice().reverse().map(f => Object.assign({}, f, f.offset == null ? {} : { offset: 1 - f.offset })) : list);
      const dir = reverse ? -1 : sign;
      let main = null;
      bands.forEach((o, n) => {
        // le bord libre traîne un peu derrière : la feuille se courbe, puis se remet à plat en se posant
        const bend = -dir * BEND;
        const frames = n === 0
          ? [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(' + dir * full + 'deg)' }]
          : [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(' + bend + 'deg)', offset: 0.28 }, { transform: 'rotateY(' + bend * 0.8 + 'deg)', offset: 0.6 }, { transform: 'rotateY(0deg)' }];
        const anim = o.band.animate(turnFrames(frames), how);
        if (n === 0) main = anim;
        const dark = Math.max(0.12, 0.55 - n * 0.045);
        o.a.animate(turnFrames([{ opacity: 0 }, { opacity: dark, offset: 0.5 }, { opacity: dark }]), how);
        o.b.animate(turnFrames([{ opacity: dark }, { opacity: dark, offset: 0.5 }, { opacity: 0 }]), how);
      });
      for (const [c, frames] of casts) c.animate(frames, how);
      if (!two) leaf.animate(turnFrames([{ opacity: 1 }, { opacity: 1, offset: 0.65 }, { opacity: 0 }]), how);
      if (main) main.onfinish = done;
      timer = setTimeout(done, TURN_MS + 500);
    };
    if (ready) ready.then(run); else run();
    return done;
  }

  // 2.1.1 (cartes en retard d'une à deux secondes) : les jaquettes des pages voisines sont chargées d'avance.
  const warm = new Map();
  function warmUp(urls) {
    for (const url of urls) {
      if (!url || warm.has(url)) continue;
      const img = new Image();
      img.src = url;
      if (img.decode) img.decode().catch(() => {});
      warm.set(url, img);
    }
    while (warm.size > 120) warm.delete(warm.keys().next().value);
  }
  const eager = root => { for (const img of root.querySelectorAll('img')) { img.loading = 'eager'; img.decoding = 'sync'; } };

  // Le classeur : les pochettes, les pages qui tournent, les tris. Rend les éléments à poser ; « extra » va au bout de la barre des tris.
  function binderParts(slots, extra) {
    const { h, segmented, I18N, icon } = A();
    const sheets = h('div', { class: 'omc-sheets', id: 'omc-sheets' });
    const binder = h('div', { class: 'omc-binder', id: 'omc-binder' }, sheets);
    const label = h('span', { class: 'omc-where', id: 'omc-where', 'aria-live': 'polite', 'data-notr': '' });
    const nav = (id, sign, name, to) => h('button', { type: 'button', class: 'btn omc-turn', id, 'aria-label': name, title: name, onclick: () => turn(to) }, icon(sign, 20));
    const first = nav('omc-first', 'first', 'Première page', 'first'), prev = nav('omc-prev', 'left', 'Page précédente', 'prev');
    const next = nav('omc-next', 'right', 'Page suivante', 'next'), last = nav('omc-last', 'last', 'Dernière page', 'last');
    const pager = h('div', { class: 'omc-pager', id: 'omc-pager' }, first, prev, label, next, last);
    const empty = h('p', { class: 'note', id: 'omc-empty' });
    let spread = 1;
    const wanted = () => (twoPages(binder.clientWidth, window.innerHeight) ? 2 : 1);
    const paint = () => {
      const list = select(slots.slice(), filter, sort, R().index);
      spread = wanted();
      const at = spreadOf(list.length, page, spread);
      page = at.first;
      const pages = [];
      for (let p = at.first; p < at.first + spread; p++) {
        const cells = list.slice(p * PER_PAGE, (p + 1) * PER_PAGE).map(pocket);
        while (cells.length < PER_PAGE) cells.push(h('div', { class: 'omc-pocket none', 'aria-hidden': 'true' }));
        pages.push(h('div', { class: 'omc-sheet' }, cells));
      }
      if (spread === 2) pages.splice(1, 0, h('div', { class: 'omc-spine', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
      binder.style.setProperty('--spread', String(spread));
      sheets.replaceChildren(...pages);
      eager(sheets);
      // les pages d'à côté : leurs jaquettes sont prêtes avant qu'on tourne
      setTimeout(() => {
        for (const near of [at.first + spread, at.first - spread]) {
          if (near < 0) continue;
          const cells = list.slice(near * PER_PAGE, (near + spread) * PER_PAGE).filter(x => x.owned);
          warmUp(cells.map(x => { const img = picture(x).querySelector('img'); return img ? img.getAttribute('src') : ''; }));
        }
      }, 60);
      label.textContent = at.last > at.first ? I18N.t('Pages {a}–{b} sur {t}', { a: at.first + 1, b: at.last + 1, t: at.total }) : I18N.t('Page {a} sur {t}', { a: at.first + 1, t: at.total });
      // « aria-disabled » et non « disabled » : à la manette, le curseur doit rester sur le bouton arrivé au bout.
      for (const b of [first, prev]) b.setAttribute('aria-disabled', at.first === 0 ? 'true' : 'false');
      for (const b of [next, last]) b.setAttribute('aria-disabled', at.first >= at.end ? 'true' : 'false');
      binder.hidden = pager.hidden = list.length === 0;
      empty.hidden = list.length > 0;
      empty.textContent = I18N.t(!slots.length ? 'Ta bibliothèque est vide pour le moment.' : 'Aucune carte pour le moment.');
    };
    let landing = null;   // la page en train de tourner
    function turn(to) {
      const before = page;
      const total = select(slots.slice(), filter, sort, R().index).length;
      const at = spreadOf(total, to === 'first' ? 0 : to === 'last' ? Infinity : page + (to === 'next' ? spread : -spread), spread);
      if (at.first === before) return;
      if (landing) { landing(); landing = null; }
      const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const real = !calm && binder.isConnected;
      const old = real ? [...sheets.querySelectorAll(':scope > .omc-sheet')].map(still) : [];
      page = at.first;
      paint();
      if (real) {
        const imgs = [...sheets.querySelectorAll(':scope > .omc-sheet img')].filter(img => !img.complete && img.decode);
        const ready = imgs.length ? Promise.race([Promise.all(imgs.map(img => img.decode().catch(() => {}))), new Promise(r => setTimeout(r, 350))]) : null;
        landing = flip(sheets, old, page > before, ready);
      }
      else {
        sheets.classList.remove('turn-next', 'turn-prev');
        void sheets.offsetWidth;   // relance l'animation de la page qui tourne
        sheets.classList.add(page > before ? 'turn-next' : 'turn-prev');
      }
      if (soundOn()) pageSound();
    }
    binder.addEventListener('keydown', e => {
      if (e.key !== 'PageDown' && e.key !== 'PageUp') return;
      e.preventDefault();
      turn(e.key === 'PageDown' ? 'next' : 'prev');
      const card = sheets.querySelector('button.omc-pocket');
      if (card) card.focus();
    });
    paint();
    if (watcher) watcher.disconnect();
    if (typeof ResizeObserver === 'function') {
      // Le classeur n'a sa largeur qu'une fois posé dans la page : le premier passage choisit aussi « une ou deux pages ».
      watcher = new ResizeObserver(() => { if (binder.clientWidth && wanted() !== spread) paint(); });
      watcher.observe(binder);
    }
    const sound = h('button', { type: 'button', class: 'btn', id: 'omc-sound', 'aria-pressed': String(soundOn()) }, soundOn() ? 'Bruit des pages : oui' : 'Bruit des pages : non');
    sound.addEventListener('click', () => {
      const on = !soundOn();
      setSound(on);
      sound.setAttribute('aria-pressed', String(on));
      sound.textContent = I18N.t(on ? 'Bruit des pages : oui' : 'Bruit des pages : non');
      if (on) pageSound();
    });
    return [h('div', { class: 'row omc-tools' },
      segmented('omc-filter', FILTERS, filter, v => { filter = v; page = 0; paint(); }, 'Afficher'),
      segmented('omc-sort', SORTS, sort, v => { sort = v; page = 0; paint(); }, 'Trier par'),
      h('div', { class: 'omc-right' }, sound, extra || null)),
    binder, pager, empty];
  }

  // L'onglet de « Pour toi » (même principe que les autres : prépare, puis dessine).
  async function tab(box) {
    const { h, call, I18N } = A();
    const r = await call('cardsView');
    const slots = (r && r.slots) || [];
    return () => {
      if (!A().S.console) { desk(box, r, slots); return; }
      const got = slots.filter(s => s.owned);
      // 2.0.2 (demandé) : un bloc resserré : « n sur t » à côté du titre, le booster et le QR code sur une ligne, puis les raretés.
      const count = document.getElementById('dz-count');
      if (count) count.textContent = I18N.t('{n} sur {t}', { n: got.length, t: slots.length });
      const head = h('section', { class: 'panel', id: 'omc-head', 'aria-label': 'Collection de cartes' },
        h('div', { class: 'omc-top' },
          boosterBlock(r && r.booster, !slots.some(s => s.inLibrary)),
          // 2.0 (demandé) : le QR code du téléphone à portée de manette (touche X).
          h('button', { type: 'button', class: 'btn', id: 'omc-qr', title: 'Envoyer et recevoir avec le téléphone, par QR code', onclick: A().openPhoneModal }, A().icon('qr', 18), h('span', null, 'Synchroniser (QR code)'))),
        h('div', { class: 'omc-stats' }, R().LIST.map(x => h('span', { class: 'omc-stat rar-' + x.id },
          h('i', { 'aria-hidden': 'true' }, x.mark + ' '), h('span', null, x.name), ' ', h('b', { 'data-notr': '' }, String(got.filter(s => s.best === x.id).length)))),
          h('span', { class: 'status-line', id: 'omc-total', 'data-notr': '' },   // dans « Pour toi », il n'y a pas de titre « Cartes » : le compte est ici
            (count ? '' : I18N.t('{n} sur {t}', { n: got.length, t: slots.length }) + ' · ') + I18N.t('Boosters ouverts : {b}', { b: (r && r.packs) || 0 }))),
        h('p', { class: 'note' }, '10 cartes, au moins une Holo. Un booster arrive toutes les heures (8 en réserve au plus) et tu peux en ouvrir 8 par jour.'));
      box.replaceChildren(head, ...binderParts(slots));
      if (window.OmniRoueHost && window.OmniRoueHost.cameBack()) setTimeout(() => { const b = document.getElementById('omc-booster'); if (b) b.focus(); }, 150);
    };
  }

  return { select, pick, spreadOf, twoPages, boosterText, tab, FILTERS, SORTS, PER_PAGE };
});
