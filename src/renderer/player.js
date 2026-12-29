// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 (demandé) : le lecteur de musique et de vidéos d'Omni (« Mes fichiers »). Il se pilote à la souris, au clavier et à la manette,
// et retient la place de chaque fichier. En mode console, console.js lui donne les boutons de la manette (OmniPlayer.pad).
// 2.0.2 (demandé) : il se réduit en un mini lecteur, en bas à droite, qui continue de jouer pendant qu'on se promène dans Omni.
// 2.0.3 (demandé, maquette validée) : comme un lecteur MP3. Omni demande « mini ou plein écran » ; en grand, la liste des titres est à gauche ;
// le mini lecteur a sa propre liste ; le bouton « Lecteur » (en haut, en mode bureau) le rouvre sans repasser par Multimédia.
(function () {
  'use strict';
  const A = () => window.LudoApp;
  const STEP = 10;
  const MAX_ROWS = 600;
  let st = null;        // le lecteur ouvert, ou null
  let library = [];     // tous les fichiers de « Mes fichiers »
  const prefs = { volume: 1, shuffle: false, repeat: 'off' };   // gardés tant qu'Omni reste ouvert

  const fmt = s => {
    const n = Math.max(0, Math.floor(Number(s) || 0));
    const h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, sec = n % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
  };
  const current = () => st && st.now;
  const html = () => document.documentElement.classList;
  const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const playable = list => (Array.isArray(list) ? list : []).filter(x => x && !x.missing);

  // Les dessins des boutons (traits d'Omni).
  const svg = (inner, size) => '<svg width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">' + inner + '</svg>';
  const line = (d, size) => svg('<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', size);
  const ICONS = {
    play: svg('<path d="M7 4l13 8-13 8z"/>', 24),
    pause: svg('<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>', 24),
    prev: svg('<path d="M4 4h3v16H4zM21 4v16L9 12z"/>'),
    next: svg('<path d="M17 4h3v16h-3zM3 4l12 8-12 8z"/>'),
    shuffle: line('M3 6h3c6 0 6 12 12 12h3M3 18h3c2 0 3.5-2 4.5-4M13.5 10c1-2 2.5-4 4.5-4h3M18 3l3 3-3 3M18 15l3 3-3 3', 20),
    repeat: line('M5 11v-1a4 4 0 0 1 4-4h11M17 3l3 3-3 3M19 13v1a4 4 0 0 1-4 4H4M7 21l-3-3 3-3', 20),
    volume: svg('<path d="M3 8h4l5-5v18l-5-5H3z"/><path d="M15 8q4 4 0 8" fill="none" stroke="currentColor" stroke-width="2"/>'),
    list: line('M4 6h16M4 12h16M4 18h10', 16),
    mini: line('M3 5h18v14H3zM12 12h6v4h-6z', 18)
  };
  const DISC = '<svg viewBox="0 0 330 330" aria-hidden="true" focusable="false"><rect width="330" height="330" rx="24" fill="#2A2146"/><circle cx="165" cy="165" r="122" fill="#0B0B14"/>' +
    '<circle cx="165" cy="165" r="100" fill="none" stroke="#26263A" stroke-width="3"/><circle cx="165" cy="165" r="78" fill="none" stroke="#26263A" stroke-width="3"/><circle cx="165" cy="165" r="44" fill="#A78BFA"/><circle cx="165" cy="165" r="8" fill="#0B0B14"/></svg>';
  const drawn = (tag, cls, markup) => { const el = A().h(tag, { class: cls }); el.innerHTML = markup; return el; };

  function keep() {
    const it = current();
    if (!it || !st.video.duration || !Number.isFinite(st.video.duration)) return;
    it.pos = st.video.currentTime;
    it.duration = st.video.duration;
    it.played = Date.now();
    A().call('filesPos', it.id, it.pos, it.duration);
  }

  // ---------- la suite des fichiers (les musiques entre elles, les vidéos entre elles) ----------
  const queue = () => st.items.filter(x => x.kind === st.now.kind);
  const place = () => queue().findIndex(x => x.id === st.now.id);
  function neighbour(dir) {
    const q = queue(), i = place();
    if (st.shuffle) {
      if (dir < 0 && st.history.length) return st.history[st.history.length - 1];
      const others = q.filter(x => x.id !== st.now.id);
      return others.length ? others[Math.floor(Math.random() * others.length)] : (st.repeat === 'all' ? st.now : null);
    }
    const to = i + dir;
    if (to >= 0 && to < q.length) return q[to];
    return st.repeat === 'all' && q.length ? q[(to + q.length) % q.length] : null;
  }
  function go(dir) {
    const it = neighbour(dir);
    if (!it) return;
    keep();
    if (st.shuffle) { if (dir < 0 && st.history.length) st.history.pop(); else st.history.push(st.now); }
    load(it);
  }

  function paint() {
    if (!st) return;
    const v = st.video, p = st.part;
    const total = Number.isFinite(v.duration) ? v.duration : 0;
    p.cur.textContent = fmt(v.currentTime);
    p.tot.textContent = fmt(total);
    p.short.textContent = fmt(v.currentTime) + ' / ' + fmt(total);
    if (document.activeElement !== p.seek) p.seek.value = total ? String(Math.round(1000 * v.currentTime / total)) : '0';
    p.seek.style.setProperty('--done', (total ? 100 * v.currentTime / total : 0) + '%');
    const icon = v.paused ? 'play' : 'pause';
    if (p.play.dataset.icon !== icon) { p.play.dataset.icon = icon; p.play.innerHTML = ICONS[icon]; }
    html().toggle('video-on', !v.paused && current().kind === 'video');   // l'écran de veille attend la fin d'une vidéo
  }
  function message(text) { st.part.msg.textContent = text || ''; st.part.msg.hidden = !text; }

  // Les boutons suivant/précédent et les repères de la liste (sans la reconstruire).
  function mark() {
    const p = st.part, i = place(), q = queue();
    p.prev.disabled = !st.shuffle && st.repeat !== 'all' && i <= 0;
    p.next.disabled = !st.shuffle && st.repeat !== 'all' && i >= q.length - 1;
    for (const row of p.list.querySelectorAll('.pl-track')) {
      const on = row.dataset.id === st.now.id;
      row.classList.toggle('on', on);
      if (on) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
      row.firstChild.textContent = on ? '♪' : row.dataset.n;
    }
  }

  // La liste : en grand, tous les titres de l'onglet (avec la recherche) ; réduit, les cinq autour de celui qui joue.
  function drawList() {
    const { h, clear } = A();
    const p = st.part;
    const all = st.items.filter(x => x.kind === (st.mini ? st.now.kind : st.tab));
    let rows = all.map((it, i) => ({ it, n: i + 1 }));
    if (st.mini) {
      const i = Math.max(0, all.findIndex(x => x.id === st.now.id));
      const from = Math.max(0, Math.min(i - 2, all.length - 5));
      rows = rows.slice(from, from + 5);
    } else if (st.query) rows = rows.filter(r => plain(r.it.name + ' ' + r.it.folder).includes(plain(st.query)));
    const cut = rows.length > MAX_ROWS;
    if (cut) rows = rows.slice(0, MAX_ROWS);
    for (const [kind, b] of [['audio', p.tabAudio], ['video', p.tabVideo]]) b.setAttribute('aria-pressed', st.tab === kind ? 'true' : 'false');
    const held = p.list.contains(document.activeElement) ? document.activeElement.dataset.id : '';
    clear(p.list);
    let folder = null;
    for (const r of rows) {
      if (!st.mini && r.it.folder !== folder) { folder = r.it.folder; p.list.appendChild(h('div', { class: 'pl-folder', 'data-notr': '' }, folder)); }
      p.list.appendChild(h('button', { type: 'button', class: 'pl-track', 'data-id': r.it.id, 'data-n': String(r.n), onclick: () => pick(r.it) },
        h('span', { class: 'pl-n', 'data-notr': '' }, String(r.n)), h('span', { class: 'pl-name', 'data-notr': '' }, r.it.name),
        h('span', { class: 'pl-len', 'data-notr': '' }, r.it.duration ? fmt(r.it.duration) : '')));
    }
    if (!rows.length) p.list.appendChild(h('p', { class: 'pl-none' }, st.query ? 'Aucun titre ne correspond.' : st.tab === 'video' ? 'Aucune vidéo dans « Mes fichiers ».' : 'Aucune musique dans « Mes fichiers ».'));
    if (cut) p.list.appendChild(h('p', { class: 'pl-none' }, 'La liste est longue : la recherche retrouve les autres titres.'));
    if (held) { const again = row(held) || row(st.now.id); if (again) again.focus({ preventScroll: true }); }
    mark();
  }
  function pick(it) {
    if (it.id === st.now.id) { toggle(); return; }
    keep();
    if (st.shuffle) st.history.push(st.now);
    load(it);
  }
  function setTab(kind) { st.tab = kind; drawList(); }

  function load(it) {
    st.now = it;
    const v = st.video, p = st.part;
    message('');
    p.title.textContent = it.name;
    p.sub.textContent = it.folder || '';
    st.el.classList.toggle('audio', it.kind === 'audio');
    st.el.classList.toggle('video', it.kind === 'video');
    v.src = 'omni-media://file/' + it.id;
    v.onloadedmetadata = () => {
      if (it.pos > 5 && it.pos < (v.duration || 0) - 10) v.currentTime = it.pos;
      if (Number.isFinite(v.duration)) it.duration = v.duration;
      const len = p.list.querySelector('.pl-track[data-id="' + it.id + '"] .pl-len');
      if (len && it.duration) len.textContent = fmt(it.duration);
      paint();
    };
    const played = v.play();
    if (played && played.catch) played.catch(() => paint());
    if (st.tab !== it.kind || st.mini) { st.tab = it.kind; drawList(); } else mark();
    paint();
  }
  const toggle = () => { const v = st.video; if (v.paused) { const r = v.play(); if (r && r.catch) r.catch(() => {}); } else v.pause(); };
  const seek = d => { const v = st.video; if (Number.isFinite(v.duration)) v.currentTime = Math.max(0, Math.min(v.duration - 0.5, v.currentTime + d)); };
  const setVolume = x => { prefs.volume = Math.max(0, Math.min(1, x)); st.video.volume = prefs.volume; st.part.vol.value = String(Math.round(prefs.volume * 100)); };
  const volume = d => setVolume(Math.round((st.video.volume + d) * 20) / 20);
  function shuffle() {
    st.shuffle = prefs.shuffle = !st.shuffle;
    st.history = [];
    st.part.shuffle.setAttribute('aria-pressed', st.shuffle ? 'true' : 'false');
    mark();
  }
  const REPEAT = { off: ['all', 'Répéter : non'], all: ['one', 'Répéter : toute la liste'], one: ['off', 'Répéter : ce titre'] };
  function paintRepeat() {
    const b = st.part.repeat, label = REPEAT[st.repeat][1];
    b.setAttribute('aria-pressed', st.repeat === 'off' ? 'false' : 'true');
    b.setAttribute('aria-label', label);
    b.title = label;
    b.classList.toggle('one', st.repeat === 'one');
  }
  function repeat() { st.repeat = prefs.repeat = REPEAT[st.repeat][0]; paintRepeat(); mark(); }

  // Ce que le grand lecteur prend pour lui (clavier, focus, défilement) : rendu quand il se réduit ou se ferme.
  function hold(on) {
    const act = on ? 'addEventListener' : 'removeEventListener';
    window[act]('keydown', onKey, true);
    document[act]('focusin', holdFocus);
    html().toggle('player-on', on);
    if (on) { st.el.setAttribute('role', 'dialog'); st.el.setAttribute('aria-modal', 'true'); st.el.setAttribute('aria-label', 'Lecteur'); }
    else if (st) { st.el.setAttribute('role', 'region'); st.el.removeAttribute('aria-modal'); st.el.setAttribute('aria-label', 'Mini lecteur'); }
  }
  const row = id => st.part.list.querySelector('.pl-track[data-id="' + id + '"]');
  function focusList() {
    const to = row(st.now.id) || st.part.list.querySelector('.pl-track') || st.part.play;
    to.focus({ preventScroll: true });
    if (to.scrollIntoView) to.scrollIntoView({ block: 'nearest' });
  }
  function setMini(on) {
    st.mini = on;
    st.el.classList.toggle('mini', on);
    st.el.classList.remove('listing');
    st.part.listBtn.setAttribute('aria-expanded', 'false');
    st.query = '';
    st.part.search.value = '';
    st.tab = st.now.kind;
    drawList();
  }
  function minimize() {
    if (!st || st.mini) return;
    keep();
    setMini(true);
    hold(false);
    if (st.onClose) st.onClose();   // la liste revient, à jour, avec la sélection sur le fichier
  }
  function expand() {
    if (!st || !st.mini) return;
    setMini(false);
    hold(true);
    focusList();
  }
  const pause = () => { if (st && !st.video.paused) st.video.pause(); };

  function close() {
    if (!st) return;
    keep();
    const s = st;
    st = null;
    clearInterval(s.timer);
    s.video.pause();
    s.video.removeAttribute('src');
    s.video.load();
    s.el.remove();
    html().remove('player-on', 'video-on');
    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', holdFocus);
    if (s.onClose) s.onClose();
  }

  // Les boutons de la manette (mode console). Dans la liste : ↑ ↓ choisir, A lire. Partout : X pause, ← → 10 secondes, LB/RB titre précédent ou suivant,
  // LT/RT le son, Y réduire, B fermer. Sous la liste, ↓ mène aux boutons (aléatoire, répéter…) ; ← → passent de l'un à l'autre, ↑ revient.
  function pad(k) {
    if (!st || st.mini) return;
    if (k === 'back' || k === 'menu') close();
    else if (k === 'y') minimize();
    else if (k === 'x') toggle();
    else if (k === 'ok') press();
    else if (k === 'up' || k === 'down') move(k === 'down' ? 1 : -1);
    else if (k === 'left' || k === 'right') side(k === 'right' ? 1 : -1);
    else if (k === 'lb') go(-1);
    else if (k === 'rb') go(1);
    else if (k === 'lt') volume(-0.05);
    else if (k === 'rt') volume(0.05);
  }
  const zone = () => {
    const a = document.activeElement;
    if (!a || !st.el.contains(a)) return '';
    return a.closest('.pl-list') ? 'list' : a.closest('.pl-tabs') ? 'tabs' : a.closest('.pl-row') ? 'row' : 'other';
  };
  function press() {
    const a = document.activeElement;
    if (a && st.el.contains(a) && a.tagName === 'BUTTON') a.click(); else toggle();
  }
  const show = el => { if (!el) return; el.focus({ preventScroll: true }); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); };
  const activeTab = () => (st.tab === 'video' ? st.part.tabVideo : st.part.tabAudio);
  function move(dir) {
    const rows = Array.from(st.part.list.querySelectorAll('.pl-track'));
    const z = zone();
    if (z === 'list') {
      const i = rows.indexOf(document.activeElement) + dir;
      show(i < 0 ? activeTab() : i >= rows.length ? st.part.play : rows[i]);
    } else if (z === 'tabs') { if (dir > 0) show(rows[0] || st.part.play); }
    else if (z === 'row') { if (dir < 0) show(row(st.now.id) || rows[rows.length - 1] || activeTab()); }
    else focusList();
  }
  function side(dir) {
    const z = zone();
    if (z === 'tabs') { setTab(dir > 0 ? 'video' : 'audio'); show(activeTab()); return; }
    if (z === 'row') {
      const all = Array.from(st.el.querySelectorAll('.pl-row button')).filter(b => !b.disabled && b.offsetParent);
      const i = all.indexOf(document.activeElement) + dir;
      if (i >= 0 && i < all.length) show(all[i]);
      return;
    }
    seek(dir * STEP);
  }

  function onKey(e) {
    if (!st || e.ctrlKey || e.altKey || e.metaKey) return;
    const typing = e.target === st.part.search;
    if (typing) {
      if (e.key !== 'Escape' && e.key !== 'ArrowDown' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      const first = st.part.list.querySelector('.pl-track');
      if (e.key === 'Escape') { st.query = ''; st.part.search.value = ''; drawList(); focusList(); }
      else { show(first); if (e.key === 'Enter' && first) first.click(); }   // Entrée lit le premier résultat
      return;
    }
    const k = { ' ': 'x', Escape: 'back', Backspace: 'back', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', PageUp: 'rt', PageDown: 'lt', r: 'y', R: 'y' }[e.key];
    // Pris ici avant tout le reste (bureau comme console) : rien derrière le lecteur ne réagit au clavier. Entrée reste au bouton choisi.
    if (e.key === 'Enter') { e.stopPropagation(); return; }
    if (!k) return;
    e.preventDefault();
    e.stopPropagation();
    pad(k);
  }

  // Rien derrière le lecteur ne doit prendre le focus (Entrée agirait sur un bouton invisible).
  function holdFocus(e) { if (st && !st.el.contains(e.target)) st.part.play.focus({ preventScroll: true }); }

  function open(items, index, onClose, opts) {
    const list = playable(items);
    const first = items && items[index || 0];
    if (!list.length) return;
    close();
    const { h } = A();
    const part = {};
    const keys = window.OmniConsole ? window.OmniConsole.keyLabels() : { ok: 'A', back: 'B', lb: 'LB', rb: 'RB', y: 'Y' };   // les noms des boutons de SA manette
    const btn = (id, label, markup, run, cls) => { const b = h('button', { type: 'button', class: 'pl-btn' + (cls ? ' ' + cls : ''), id, title: label, 'aria-label': label, onclick: run }); b.innerHTML = markup; return b; };
    const video = h('video', { class: 'pl-video', preload: 'metadata', playsinline: '' });
    part.title = h('h2', { class: 'pl-title', 'data-notr': '' });
    part.sub = h('span', { class: 'pl-sub', 'data-notr': '' });
    part.msg = h('p', { class: 'pl-msg', role: 'alert', hidden: true });
    part.seek = h('input', { type: 'range', class: 'pl-seek', min: '0', max: '1000', value: '0', 'aria-label': 'Place dans le fichier',
      oninput: e => { if (Number.isFinite(video.duration)) video.currentTime = video.duration * Number(e.target.value) / 1000; } });
    part.cur = h('span', { class: 'pl-cur', 'data-notr': '' }, '0:00');
    part.tot = h('span', { class: 'pl-tot', 'data-notr': '' }, '0:00');
    part.short = h('span', { class: 'pl-short', 'data-notr': '' }, '0:00 / 0:00');
    part.shuffle = btn('pl-shuffle', 'Lecture aléatoire', ICONS.shuffle, () => shuffle(), 'pl-ghost');
    part.shuffle.setAttribute('aria-pressed', 'false');
    part.prev = btn('pl-prev', 'Fichier précédent', ICONS.prev, () => go(-1));
    part.back = btn('pl-back', 'Reculer de 10 secondes', '−10', () => seek(-STEP));
    part.play = btn('pl-play', 'Lecture ou pause', ICONS.play, () => toggle());
    part.fwd = btn('pl-fwd', 'Avancer de 10 secondes', '+10', () => seek(STEP));
    part.next = btn('pl-next', 'Fichier suivant', ICONS.next, () => go(1));
    part.repeat = btn('pl-repeat', 'Répéter', ICONS.repeat, () => repeat(), 'pl-ghost');
    part.listBtn = btn('pl-list-btn', 'Liste', ICONS.list + '<span></span>', () => { const on = st.el.classList.toggle('listing'); part.listBtn.setAttribute('aria-expanded', on ? 'true' : 'false'); }, 'pl-mini-only');
    part.listBtn.querySelector('span').textContent = 'Liste';
    part.listBtn.setAttribute('aria-expanded', 'false');
    part.vol = h('input', { type: 'range', class: 'pl-vol', min: '0', max: '100', value: '100', 'aria-label': 'Volume', oninput: e => setVolume(Number(e.target.value) / 100) });
    part.list = h('div', { class: 'pl-list' });
    part.tabAudio = h('button', { type: 'button', class: 'pl-tab', id: 'pl-tab-audio', onclick: () => setTab('audio') }, 'Musique');
    part.tabVideo = h('button', { type: 'button', class: 'pl-tab', id: 'pl-tab-video', onclick: () => setTab('video') }, 'Vidéos');
    part.search = h('input', { type: 'search', class: 'pl-search', id: 'pl-search', placeholder: 'Chercher un titre', 'aria-label': 'Chercher un titre', autocomplete: 'off', oninput: e => { st.query = e.target.value.trim(); drawList(); } });
    const toMini = btn('pl-min', 'Réduire le lecteur', ICONS.mini + '<span></span>', () => minimize(), 'pl-full-only');
    toMini.querySelector('span').textContent = 'Mini lecteur';
    const el = h('div', { id: 'omni-player', class: 'pl', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Lecteur' },
      h('aside', { class: 'pl-side', 'aria-label': 'Liste des titres' }, h('div', { class: 'pl-tabs' }, part.tabAudio, part.tabVideo), part.search, part.list),
      h('div', { class: 'pl-main' },
        h('div', { class: 'pl-top' }, toMini, btn('pl-max', 'Plein écran', '⤢', () => expand(), 'pl-mini-only'), btn('pl-close', 'Fermer le lecteur', '✕', () => close())),
        h('div', { class: 'pl-stage', onclick: () => { if (st.mini) expand(); else toggle(); } }, video, drawn('div', 'pl-art', DISC), part.msg),
        h('div', { class: 'pl-names' }, part.title, part.sub)),
      h('div', { class: 'pl-bottom' },
        h('div', { class: 'pl-line' }, part.cur, part.seek, part.tot),
        h('div', { class: 'pl-row' }, part.listBtn, part.shuffle, part.prev, part.back, part.play, part.fwd, part.next, part.repeat, part.short,
          h('label', { class: 'pl-volume' }, drawn('span', null, ICONS.volume), part.vol)),
        h('p', { class: 'pl-hint' }, keys.ok + ' : choisir · X : pause · ← → : 10 secondes · ' + keys.lb + ' / ' + keys.rb + ' : titre précédent ou suivant · LT / RT : volume · ' + keys.y + ' : réduire · ' + keys.back + ' : fermer')));
    st = { items: list, now: list[0], el, video, part, onClose, mini: false, tab: 'audio', query: '', shuffle: prefs.shuffle, repeat: prefs.repeat, history: [] };
    video.addEventListener('timeupdate', paint);
    video.addEventListener('play', paint);
    video.addEventListener('pause', () => { paint(); keep(); });
    video.addEventListener('ended', () => {
      keep();
      if (!st) return;
      if (st.repeat === 'one') { st.video.currentTime = 0; toggle(); return; }
      go(1);
    });
    video.addEventListener('error', () => { if (st && video.getAttribute('src')) message('Ce fichier ne peut pas être lu (format non pris en charge).'); });
    st.timer = setInterval(() => { if (st && !st.video.paused) keep(); }, 5000);
    document.body.appendChild(el);
    setVolume(prefs.volume);
    part.shuffle.setAttribute('aria-pressed', st.shuffle ? 'true' : 'false');
    paintRepeat();
    const start = first && !first.missing ? first : list[0];
    st.tab = start.kind;
    load(start);
    drawList();
    if (opts && opts.mini) { setMini(true); el.setAttribute('role', 'region'); el.removeAttribute('aria-modal'); el.setAttribute('aria-label', 'Mini lecteur'); }
    else { hold(true); focusList(); }
  }

  // ---------- choisir un fichier : « mini lecteur ou plein écran ? » (demandé : à chaque fois) ----------
  function choose(items, item, onClose) {
    const { h, openModal } = A();
    let win = null;
    const same = () => !!st && st.now.id === item.id;
    const picked = mini => {
      win.close();
      if (same()) { if (mini) minimize(); else expand(); return; }
      open(items, items.indexOf(item), onClose, { mini });
    };
    const card = (id, art, title, sub, mini) => {
      return h('button', { type: 'button', class: 'pl-choice', id, onclick: () => picked(mini) }, drawn('span', 'pl-choice-art', art), h('span', { class: 'pl-choice-name' }, title), h('span', { class: 'pl-choice-sub' }, sub));
    };
    const frame = '<rect x="1" y="1" width="94" height="60" rx="6" fill="none" stroke="currentColor" stroke-width="2"/>';
    const art = inner => '<svg width="96" height="62" viewBox="0 0 96 62" aria-hidden="true" focusable="false">' + frame + inner + '</svg>';
    const body = h('div', { class: 'pl-ask' }, h('p', { class: 'status-line' }, 'Tu pourras changer à tout moment.'),
      h('div', { class: 'pl-choices' },
        card('pl-choose-mini', art('<rect x="52" y="36" width="36" height="18" rx="4" fill="currentColor"/>'), 'Mini lecteur', 'Tu continues à naviguer', true),
        card('pl-choose-full', art('<rect x="8" y="8" width="26" height="46" rx="3" fill="currentColor" opacity=".45"/><circle cx="63" cy="28" r="17" fill="currentColor"/><rect x="42" y="50" width="46" height="4" rx="2" fill="currentColor"/>'), 'Plein écran', 'La liste et la pochette en grand', false)));
    win = openModal({ title: 'Comment lire « ' + item.name + ' » ?', body, buttons: [{ label: 'Annuler' }] });
    const to = win.modal.querySelector('#pl-choose-mini');
    if (to) to.focus();
  }

  // ---------- la liste de « Mes fichiers » et le bouton « Lecteur » ----------
  function setLibrary(items) {
    library = Array.isArray(items) ? items : [];
    const button = document.getElementById('btn-player');
    if (button) button.hidden = !playable(library).length && !st;
    if (st) {
      const list = playable(library);
      const now = list.find(x => x.id === st.now.id);
      if (now) st.now = Object.assign(now, { pos: st.now.pos, duration: st.now.duration || now.duration });
      st.items = now ? list : list.concat(st.now);
      drawList();
    }
  }
  async function refresh() {
    try { const r = await A().call('filesList'); if (r && r.ok) setLibrary(r.items); } catch (e) { /* le bouton reste comme il est */ }
  }
  // Le dernier fichier écouté (sinon la première musique).
  function last() {
    const list = playable(library);
    return list.filter(x => x.played).sort((a, b) => b.played - a.played)[0] || list.find(x => x.kind === 'audio') || list[0] || null;
  }
  // Bouton « Lecteur » et menu de la console : réduit, on l'agrandit ; fermé, il se rouvre sur le dernier titre (en mode console : en grand, la manette le pilote).
  async function reopen() {
    if (st) { expand(); return; }
    await refresh();
    const it = last();
    if (!it) return;
    const list = playable(library);
    open(list, list.indexOf(it), () => { refresh(); }, { mini: !html().contains('console') });
  }

  function boot() {
    const button = document.getElementById('btn-player');
    if (button) button.addEventListener('click', () => { reopen(); });
    const wait = () => { if (window.LudoApp) refresh(); else setTimeout(wait, 500); };
    wait();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.OmniPlayer = { open, choose, close, pad, minimize, expand, pause, fmt, reopen, library: setLibrary,
    isOpen: () => !!st, isMini: () => !!st && st.mini, isFull: () => !!st && !st.mini,
    title: () => (current() ? current().name : ''), currentId: () => (current() ? current().id : ''),
    lastName: () => { const it = last(); return it ? it.name : ''; } };
})();
