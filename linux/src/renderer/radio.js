// 2.1.5 (demandé, maquette validée) : la radio, dans « Multimédia ». Bureau et mode console ; le son continue quand on change de page.
// La page ne connaît aucune adresse de radio : elle écoute « omni-radio://station/<identifiant> », servi par le programme principal (core/radio.js).
(() => {
  'use strict';
  const A = () => window.LudoApp;
  const I18N = window.OmniI18n;
  const COLORS = ['#5B3A8E', '#1F5C7A', '#7A4A1F', '#8A2B36', '#1F6B46', '#3A3F8E', '#8A2B6E', '#1F4A8E'];

  const audio = new Audio();
  audio.preload = 'none';
  let prefs = null;             // radioState du programme principal
  let station = null;           // la radio chargée (null : rien)
  let status = 'idle';          // 'idle' | 'loading' | 'playing' | 'paused'
  let waitTimer = null;
  let tab = '';                 // 'fav' | 'top' | 'all' (bureau) ; '' : choisi à l'ouverture
  let q = '';
  let list = null;              // { key, stations, next, busy, error }
  let page = null;              // { box, paintList, paintNow } de la page ouverte

  const isConsole = () => document.documentElement.classList.contains('console');
  const isFavorite = id => !!(prefs && prefs.favorites.some(s => s.id === id));

  // ---------- noms affichés ----------
  let regions = null, regionsLang = '';
  function countryName(code) {
    if (!code) return '';
    const l = I18N.lang();
    try {
      if (!regions || regionsLang !== l) { regions = new Intl.DisplayNames([l], { type: 'region' }); regionsLang = l; }
      return regions.of(code) || code;
    } catch (e) { return code; }
  }
  function genreOf(s) {
    const found = prefs && prefs.genres.find(g => s.tags.some(t => t === g[0] || t.indexOf(g[0]) === 0));
    return found ? { text: found[1], own: false } : { text: s.tags[0] ? s.tags[0].charAt(0).toUpperCase() + s.tags[0].slice(1) : '', own: true };
  }
  // « Jazz · France » : le genre (traduit s'il est de la liste d'Omni) et le pays.
  function kind(s, cls) {
    const { h } = A();
    if (s.own) return h('span', { class: cls || 'radio-kind' }, h('span', null, 'Ajoutée à la main'));
    const g = genreOf(s), c = countryName(s.country);
    return h('span', { class: cls || 'radio-kind' },
      g.text ? h('span', { 'data-notr': g.own ? '' : null }, g.text) : null,
      g.text && c ? h('span', null, ' · ') : null,
      c ? h('span', { 'data-notr': '' }, c) : null,
      !g.text && !c ? h('span', null, 'Radio') : null);
  }
  function art(s, cls) {
    const { h, icon } = A();
    if (!s) return h('span', { class: cls + ' none', 'aria-hidden': 'true' }, icon('music', 26));
    let n = 0;
    for (const ch of s.name) n = (n * 31 + ch.codePointAt(0)) >>> 0;
    const letter = (/[\p{L}\p{N}]/u.exec(s.name) || [s.name.charAt(0)])[0].toUpperCase();
    return h('span', { class: cls, 'aria-hidden': 'true', 'data-notr': '', style: 'background:' + COLORS[n % COLORS.length] }, letter);
  }

  // ---------- écoute ----------
  function session(on) {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const set = (name, fn) => { try { ms.setActionHandler(name, fn); } catch (e) { /* touche non prise en charge */ } };
    set('play', on ? resume : null);
    set('pause', on ? pause : null);
    set('stop', on ? stop : null);
    try {
      ms.metadata = on && station ? new window.MediaMetadata({ title: station.name, artist: 'Omni · radio' }) : null;
      ms.playbackState = !on ? 'none' : status === 'paused' ? 'paused' : 'playing';
    } catch (e) { /* sans les touches du clavier */ }
  }
  function setStatus(s) {
    status = s;
    if (navigator.mediaSession && station) { try { navigator.mediaSession.playbackState = s === 'paused' ? 'paused' : 'playing'; } catch (e) { /* sans importance */ } }
    paintNow();
  }
  function release() {
    clearTimeout(waitTimer);
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  function fail() {
    if (!station) return;
    const name = station.name;
    session(false);
    release();
    station = null;
    setStatus('idle');
    A().toast(I18N.t('« {name} » ne répond pas. Essaie une autre radio.', { name }), true);
  }
  function play(s) {
    if (!s || !prefs) return;
    release();
    station = s;
    status = 'loading';
    if (window.OmniPlayer) window.OmniPlayer.pause();
    audio.volume = prefs.volume;
    audio.src = 'omni-radio://station/' + s.id;
    const p = audio.play();
    if (p && p.catch) p.catch(() => { /* l'erreur arrive aussi par « error » */ });
    waitTimer = setTimeout(() => { if (station === s && status === 'loading') fail(); }, 20000);
    session(true);
    paintNow();
    Promise.resolve(A().call('radioPlayed', s.id)).then(() => { prefs.last = s; });
  }
  function pause() {
    if (!station || status === 'paused') return;
    clearTimeout(waitTimer);
    audio.pause();
    setStatus('paused');
  }
  // Une radio est en direct : « reprendre » se rebranche sur ce qui passe maintenant.
  function resume() { if (station) play(station); else if (prefs && prefs.last) play(prefs.last); }
  function toggle() { if (station && (status === 'playing' || status === 'loading')) pause(); else resume(); }
  function stop() {
    session(false);
    release();
    station = null;
    setStatus('idle');
  }
  // Une autre source de son démarre (fichier de « Mes fichiers », plateforme Multimédia) : la radio se met en pause et rend les touches du clavier.
  function yieldSound() {
    if (!station) return;
    pause();
    session(false);
  }
  function gameStarted() {
    if (station && status !== 'paused' && (!prefs || prefs.stopOnGame)) pause();
  }

  audio.addEventListener('playing', () => { if (station) { clearTimeout(waitTimer); setStatus('playing'); } });
  audio.addEventListener('waiting', () => { if (station && status === 'playing') setStatus('loading'); });
  audio.addEventListener('pause', () => { if (station && status === 'playing' && audio.paused && !audio.ended) setStatus('paused'); });
  audio.addEventListener('error', () => { if (station && audio.getAttribute('src')) fail(); });
  audio.addEventListener('ended', () => { if (station && audio.getAttribute('src')) fail(); });

  // ---------- réglages et liste ----------
  async function load() {
    if (prefs) return prefs;
    const r = await A().call('radioState');
    if (r && r.ok) prefs = r;
    return prefs;
  }
  function savePrefs(patch) {
    Object.assign(prefs, patch);
    A().call('radioPrefs', patch);
  }
  async function favorite(s) {
    const on = !isFavorite(s.id);
    if (!on && s.own && !(await A().confirmModal('Retirer cette radio ?', I18N.t('« {name} » a été ajoutée à la main : il faudra retaper son adresse pour la retrouver.', { name: s.name }), 'Retirer'))) return;
    const r = await A().call('radioFavorite', s.id, on);
    if (!r || !r.ok) { A().toast((r && r.message) || 'Le favori n\'a pas pu être enregistré.', true); return; }
    prefs.favorites = r.favorites;
    A().toast(I18N.t(on ? '« {name} » ajoutée aux favoris.' : '« {name} » retirée des favoris.', { name: s.name }));
    if (page) page.paintList();
  }
  const view = () => (tab === 'all' ? 'all' : 'top');
  const listKey = () => [view(), q, prefs.country, prefs.genre].join('|');
  async function search(more) {
    const key = listKey();
    if (!list || list.key !== key) list = { key, stations: [], next: 0, busy: false, error: '', done: false };
    const mine = list;
    if (mine.busy || (!more && mine.done)) { if (page) page.paintList(); return; }
    mine.busy = true; mine.error = '';
    if (page) page.paintList();
    const r = await A().call('radioSearch', { view: view(), q, country: prefs.country, genre: prefs.genre, offset: more ? mine.next : 0 });
    mine.busy = false;
    if (list !== mine) return;
    if (!r || !r.ok) mine.error = (r && r.message) || 'L\'annuaire des radios ne répond pas. Vérifie ta connexion, puis réessaie.';
    else {
      const have = new Set(mine.stations.map(s => s.id));
      mine.stations = mine.stations.concat(r.stations.filter(s => !have.has(s.id)));
      mine.next = r.next;
      mine.done = true;
    }
    if (page) page.paintList();
  }

  // ---------- ajouter une radio à la main (demandé) ----------
  function addForm(name) {
    const { h, openModal, toast } = A();
    const nameField = h('input', { type: 'text', id: 'radio-add-name', class: 'input', maxlength: '80', autocomplete: 'off', value: name || '' });
    const urlField = h('input', { type: 'url', id: 'radio-add-url', class: 'input', maxlength: '500', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://…' });
    const note = h('p', { class: 'radio-add-note', id: 'radio-add-status', role: 'status' });
    const say = (text, bad) => { note.textContent = text; note.classList.toggle('warn', !!bad); };
    let busy = false;
    const submit = () => { const ok = document.getElementById('radio-add-ok'); if (ok) ok.click(); };
    nameField.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); urlField.focus(); } });
    urlField.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    openModal({
      title: 'Ajouter une radio',
      body: h('div', { class: 'radio-add' },
        h('label', { for: 'radio-add-name' }, 'Nom de la radio'), nameField,
        h('label', { for: 'radio-add-url' }, 'Adresse du son (flux audio)'), urlField,
        h('p', { class: 'radio-add-help' }, 'C\'est l\'adresse du son, pas celle du site de la radio. Elle finit souvent par .mp3, .aac, .pls ou .m3u.'),
        note),
      buttons: [
        { label: 'Annuler' },
        {
          label: 'Ajouter', id: 'radio-add-ok', primary: true,
          onClick: async (ev, m) => {
            if (busy) return true;
            if (!nameField.value.trim()) { say('Donne un nom à cette radio.', true); nameField.focus(); return true; }
            if (!urlField.value.trim()) { say('Écris ou colle l\'adresse du son.', true); urlField.focus(); return true; }
            busy = true;
            say('Vérification de l\'adresse…');
            const r = await A().call('radioAdd', { name: nameField.value, url: urlField.value });
            busy = false;
            if (!nameField.isConnected) return true;   // fenêtre fermée pendant la vérification
            if (!r || !r.ok) { say((r && r.message) || 'La radio n\'a pas pu être ajoutée.', true); urlField.focus(); return true; }
            prefs.favorites = r.favorites;
            m.close();
            toast(I18N.t('« {name} » ajoutée aux favoris.', { name: r.station.name }));
            if (page) page.added(r.station);
            play(r.station);
            return true;   // déjà fermée
          }
        }
      ]
    });
    requestAnimationFrame(() => (name ? urlField : nameField).focus());
  }
  function addButton(cls) {
    const { h, icon } = A();
    return h('button', { type: 'button', class: cls || 'btn', id: 'radio-add', onclick: () => addForm('') }, icon('plus', 18), h('span', null, 'Ajouter une radio'));
  }

  // ---------- morceaux communs de la page ----------
  function starButton(s) {
    const { h, icon } = A();
    const on = isFavorite(s.id);
    return h('button', { type: 'button', class: 'radio-star' + (on ? ' on' : ''), id: 'radio-fav-' + s.id, 'aria-pressed': on ? 'true' : 'false',
      'aria-label': I18N.t(on ? 'Retirer {name} des favoris' : 'Ajouter {name} aux favoris', { name: s.name }),
      title: on ? 'Retirer des favoris' : 'Ajouter aux favoris', onclick: () => favorite(s) }, icon('star', 20));
  }
  const actionLabel = s => (!station || station.id !== s.id ? 'Écouter' : status === 'paused' ? 'Reprendre' : status === 'loading' ? 'Connexion…' : 'En écoute');
  function listen(s) {
    if (station && station.id === s.id && status !== 'paused') return;
    play(s);
  }
  const stateLine = () => (status === 'paused' ? 'Mise en pause' : status === 'loading' ? 'Connexion…' : 'En direct');

  function message(text, extra) {
    const { h } = A();
    return h('div', { class: 'radio-msg' }, h('p', { class: 'status-line', 'aria-live': 'polite' }, text), extra || null);
  }
  function listNotes(box) {
    const { h } = A();
    if (!list) return;
    if (list.busy) box.appendChild(message('Recherche des radios…'));
    else if (list.error) box.appendChild(message(list.error, h('button', { type: 'button', class: 'btn', id: 'radio-retry', onclick: () => search(list.stations.length > 0) }, 'Réessayer')));
    else if (list.done && !list.stations.length) box.appendChild(message('Aucune radio trouvée. Essaie un autre nom, pays ou genre.', h('button', { type: 'button', class: 'btn', id: 'radio-add-missing', onclick: () => addForm(q) }, 'L\'ajouter à la main')));
    else if (list.next) box.appendChild(message('', h('button', { type: 'button', class: 'btn', id: 'radio-more', onclick: () => search(true) }, 'Plus de radios')));
  }
  function searchInput(onType) {
    const { h } = A();
    let timer = null;
    return h('input', { type: 'search', class: 'input radio-q', id: 'radio-q', placeholder: 'Chercher une radio par son nom', 'aria-label': 'Chercher une radio par son nom', value: q, maxlength: '60', autocomplete: 'off',
      oninput: e => { const v = e.target.value.trim(); clearTimeout(timer); timer = setTimeout(() => { if (v === q || !page) return; q = v; onType(); }, 450); },
      onkeydown: e => { if (e.key !== 'Enter') return; clearTimeout(timer); const v = e.target.value.trim(); if (v !== q) { q = v; onType(); } } });
  }
  const sortedCountries = () => prefs.countries.slice().sort((a, b) => countryName(a).localeCompare(countryName(b), I18N.lang()));
  const countryLabel = () => (prefs.country === 'all' ? '' : countryName(prefs.country));
  const genreLabel = () => { const g = prefs.genres.find(x => x[0] === prefs.genre); return g ? g[1] : ''; };
  function stopToggle() {
    const { h } = A();
    return h('label', { class: 'radio-stop', for: 'radio-stopgame' },
      h('input', { type: 'checkbox', id: 'radio-stopgame', checked: prefs.stopOnGame, onchange: e => savePrefs({ stopOnGame: e.target.checked }) }),
      h('span', null, 'Couper la radio quand un jeu démarre'));
  }
  // Redessine une zone sans perdre la sélection (souris, clavier ou manette).
  function keeping(box, draw) {
    const { clear } = A();
    const a = document.activeElement;
    const id = a && box.contains(a) ? a.id : '';
    clear(box);
    draw();
    if (!id) return;
    const el = document.getElementById(id) || (isConsole() ? box.querySelector('button') : null);
    if (el) { el.focus({ preventScroll: true }); if (isConsole()) el.scrollIntoView({ block: 'nearest' }); }
  }

  // ---------- bureau ----------
  function buildDesk(root) {
    const { h, icon, showView } = A();
    const body = h('div', { class: 'radio-body', id: 'radio-list' });
    const bar = h('div', { class: 'radio-bar', id: 'radio-bar', hidden: true });
    const tabs = h('div', { class: 'radio-tabs', role: 'group', 'aria-label': 'Liste affichée' });
    const changed = () => { list = null; if (tab === 'fav') tab = 'top'; paintTabs(); search(false); };
    const paintTabs = () => keeping(tabs, () => {
      for (const [id, label] of [['fav', 'Mes favoris'], ['top', 'Les plus écoutées'], ['all', 'Toutes']]) {
        tabs.appendChild(h('button', { type: 'button', class: 'radio-tab', id: 'radio-tab-' + id, 'aria-pressed': tab === id ? 'true' : 'false',
          onclick: () => { if (tab === id) return; tab = id; paintTabs(); if (id === 'fav') paintList(); else search(false); } }, label));
      }
    });
    const country = h('select', { id: 'radio-country', class: 'input', onchange: e => { savePrefs({ country: e.target.value }); changed(); } },
      h('option', { value: 'all' }, 'Tous les pays'), sortedCountries().map(c => h('option', { value: c, 'data-notr': '' }, countryName(c))));
    country.value = prefs.country;
    const genre = h('select', { id: 'radio-genre', class: 'input', onchange: e => { savePrefs({ genre: e.target.value }); changed(); } },
      h('option', { value: '' }, 'Tous les genres'), prefs.genres.map(g => h('option', { value: g[0] }, g[1])));
    genre.value = prefs.genre;
    const card = s => h('article', { class: 'radio-card' + (station && station.id === s.id ? ' on' : '') },
      h('div', { class: 'radio-card-top' }, art(s, 'radio-art'),
        h('div', { class: 'radio-names' }, h('strong', { 'data-notr': '', title: s.name }, s.name), kind(s))),
      h('div', { class: 'radio-card-acts' },
        h('button', { type: 'button', class: 'btn radio-play', id: 'radio-play-' + s.id, onclick: () => listen(s) }, actionLabel(s)),
        starButton(s)));
    function paintList() {
      keeping(body, () => {
        const items = tab === 'fav' ? prefs.favorites : (list ? list.stations : []);
        if (items.length) body.appendChild(h('div', { class: 'radio-grid' }, items.map(card)));
        if (tab === 'fav') { if (!items.length) body.appendChild(message('Aucun favori pour l\'instant. Ouvre « Les plus écoutées » et clique sur l\'étoile d\'une radio.')); }
        else listNotes(body);
      });
    }
    function paintBar() {
      const s = station || prefs.last;
      bar.hidden = !s;
      if (!s) return;
      keeping(bar, () => {
        const playing = station && status !== 'paused';
        const line = !station ? 'Dernière radio écoutée' : status === 'playing' ? 'En direct · tu peux changer de page' : stateLine();
        bar.appendChild(art(s, 'radio-art'));
        bar.appendChild(h('div', { class: 'radio-names' }, h('strong', { 'data-notr': '' }, s.name),
          h('span', { class: 'radio-kind', 'aria-live': 'polite' }, station && status === 'playing' ? h('span', { class: 'radio-live', 'aria-hidden': 'true' }) : null, h('span', null, line))));
        bar.appendChild(h('button', { type: 'button', class: 'radio-round', id: 'radio-toggle', 'aria-label': playing ? 'Mettre en pause' : 'Écouter', title: playing ? 'Mettre en pause' : 'Écouter',
          onclick: () => { if (station) toggle(); else play(prefs.last); } }, icon(playing ? 'pause' : 'play', 22)));
        if (station) bar.appendChild(h('button', { type: 'button', class: 'btn', id: 'radio-halt', onclick: stop }, 'Arrêter'));
        bar.appendChild(h('label', { class: 'radio-volume' }, h('span', null, 'Volume'),
          h('input', { type: 'range', id: 'radio-volume', min: '0', max: '100', value: String(Math.round(prefs.volume * 100)),
            oninput: e => { audio.volume = Number(e.target.value) / 100; prefs.volume = audio.volume; },
            onchange: () => savePrefs({ volume: prefs.volume }) })));
      });
    }
    root.appendChild(h('div', { class: 'radio-head' },
      h('div', { class: 'radio-title' },
        h('button', { type: 'button', class: 'link-btn radio-back', id: 'radio-back', onclick: () => showView('media') }, icon('left', 16), h('span', null, 'Multimédia')),
        h('h1', { class: 'display' }, 'Radio'),
        h('p', { class: 'sub' }, 'Des radios par internet, sans compte. Annuaire libre Radio Browser.')),
      stopToggle()));
    root.appendChild(h('div', { class: 'radio-filters' },
      searchInput(changed),
      h('label', { class: 'radio-select' }, h('span', null, 'Pays'), country),
      h('label', { class: 'radio-select' }, h('span', null, 'Genre'), genre),
      addButton('btn radio-add-btn')));
    root.appendChild(tabs);
    root.appendChild(body);
    root.appendChild(bar);
    paintTabs();
    page = { paintList, paintNow: () => { paintList(); paintBar(); }, added: () => { tab = 'fav'; paintTabs(); paintList(); } };
    paintBar();
    if (tab === 'fav') paintList(); else search(false);
  }

  // ---------- mode console ----------
  function choose(title, options, current, onPick) {
    const { h, openModal } = A();
    let m = null;
    const grid = h('div', { class: 'radio-choose' }, options.map(([value, label, own]) => h('button', {
      type: 'button', class: 'btn' + (value === current ? ' primary' : ''), 'aria-pressed': value === current ? 'true' : 'false', 'data-notr': own ? '' : null,
      onclick: () => { if (m) m.close(); onPick(value); } }, label)));
    m = openModal({ title, body: grid, buttons: [{ label: 'Fermer' }] });
    requestAnimationFrame(() => { const on = grid.querySelector('.primary') || grid.querySelector('button'); if (on) on.focus(); });
  }
  function buildConsole(root) {
    const { h, icon, pageHead } = A();
    const hero = h('section', { class: 'radio-hero', id: 'radio-hero', 'aria-label': 'Radio en cours' });
    const favs = h('div', { class: 'radio-body', id: 'radio-favs' });
    const title = h('h2', { class: 'display radio-h' });
    const body = h('div', { class: 'radio-body', id: 'radio-list' });
    const tools = h('div', { class: 'radio-chips' });
    tab = 'top';
    const changed = () => { list = null; paintTools(); search(false); };
    // Le champ reste le même pendant toute la visite : le clavier à l'écran continue d'y écrire entre deux recherches.
    const field = searchInput(() => { list = null; search(false); });
    const tile = (s, fav) => h('button', { type: 'button', class: 'radio-tile' + (station && station.id === s.id ? ' on' : ''), id: 'radio-' + (fav ? 'f' : 't') + '-' + s.id, 'data-radio': s.id, onclick: () => listen(s) },
      art(s, 'radio-art'),
      h('span', { class: 'radio-tname', 'data-notr': '' }, s.name),
      kind(s),
      isFavorite(s.id) ? h('span', { class: 'radio-mark fav-mark', role: 'img', 'aria-label': 'favori' }, icon('star', 18)) : null);
    function paintTools() {
      if (!field.parentNode) tools.appendChild(field);
      const a = document.activeElement;
      const id = a && tools.contains(a) && a !== field ? a.id : '';
      while (field.nextSibling) field.nextSibling.remove();
      tools.appendChild(h('button', { type: 'button', class: 'btn', id: 'radio-country', onclick: () => choose('Pays', [['all', 'Tous les pays', false]].concat(sortedCountries().map(c => [c, countryName(c), true])), prefs.country, v => { savePrefs({ country: v }); changed(); }) },
        h('span', null, 'Pays'), h('span', null, ' : '), countryLabel() ? h('span', { 'data-notr': '' }, countryLabel()) : h('span', null, 'tous')));
      tools.appendChild(h('button', { type: 'button', class: 'btn', id: 'radio-genre', onclick: () => choose('Genre', [['', 'Tous les genres', false]].concat(prefs.genres.map(g => [g[0], g[1], false])), prefs.genre, v => { savePrefs({ genre: v }); changed(); }) },
        h('span', null, 'Genre'), h('span', null, ' : '), h('span', null, genreLabel() || 'tous')));
      tools.appendChild(addButton());
      if (id) { const el = document.getElementById(id); if (el) el.focus({ preventScroll: true }); }
    }
    function paintHero() {
      const s = station || prefs.last;
      const playing = station && status !== 'paused';
      keeping(hero, () => {
        hero.appendChild(art(s, 'radio-art big'));
        hero.appendChild(h('div', { class: 'radio-names' },
          h('span', { class: 'radio-state', 'aria-live': 'polite' }, station && status === 'playing' ? h('span', { class: 'radio-live', 'aria-hidden': 'true' }) : null,
            h('span', null, station ? (status === 'playing' ? 'Radio en direct' : stateLine()) : s ? 'Dernière radio écoutée' : 'Radio')),
          s ? h('h2', { class: 'display', 'data-notr': '' }, s.name) : h('h2', { class: 'display' }, 'Choisis une radio'),
          s ? kind(s) : h('span', { class: 'radio-kind' }, 'Annuaire libre Radio Browser, sans compte.')));
        if (s) hero.appendChild(h('button', { type: 'button', class: 'mtv-btn primary', id: 'radio-toggle', onclick: () => { if (station) toggle(); else play(prefs.last); } }, playing ? 'Pause' : 'Écouter'));
        if (station) hero.appendChild(h('button', { type: 'button', class: 'mtv-btn', id: 'radio-halt', onclick: stop }, 'Arrêter'));
      });
    }
    function paintList() {
      keeping(favs, () => {
        if (!prefs.favorites.length) return;
        favs.appendChild(h('h2', { class: 'display radio-h' }, 'Mes favoris'));
        favs.appendChild(h('div', { class: 'radio-tiles' }, prefs.favorites.map(s => tile(s, true))));
      });
      const where = countryLabel();
      title.textContent = q ? I18N.t('Résultats pour « {q} »', { q })
        : where ? I18N.t('Les plus écoutées : {pays}', { pays: where }) : I18N.t('Les plus écoutées dans le monde');
      keeping(body, () => {
        if (list && list.stations.length) body.appendChild(h('div', { class: 'radio-tiles' }, list.stations.map(s => tile(s, false))));
        listNotes(body);
      });
    }
    root.appendChild(pageHead('Radio', null, null, [stopToggle()]));
    root.appendChild(hero);
    root.appendChild(favs);
    root.appendChild(title);
    root.appendChild(tools);
    root.appendChild(body);
    paintTools();
    page = { paintList, paintNow: () => { paintHero(); paintList(); }, added: s => { paintList(); requestAnimationFrame(() => { const el = document.getElementById('radio-f-' + s.id); if (el) el.focus(); }); } };
    paintHero();
    paintList();
    search(false);
  }

  // La page « Radio » (vue 'radio').
  function build(main, onLeave) {
    const { h } = A();
    const root = h('div', { class: 'radio-page', id: 'radio-page' });
    main.appendChild(root);
    root.appendChild(h('p', { class: 'status-line' }, 'Un instant…'));
    let gone = false;
    onLeave(() => { gone = true; page = null; });
    load().then(p => {
      if (gone || !root.isConnected) return;
      A().clear(root);
      if (!p) { root.appendChild(h('p', { class: 'status-line warn' }, 'La radio n\'est pas disponible ici.')); return; }
      if (!tab) tab = p.favorites.length ? 'fav' : 'top';
      if (isConsole()) buildConsole(root); else buildDesk(root);
      paintPill();
      if (isConsole()) requestAnimationFrame(() => {
        const a = document.activeElement;
        if (a && a !== document.body && !a.closest('#nav')) return;
        const el = document.getElementById('radio-toggle') || root.querySelector('.radio-tile') || document.getElementById('radio-country');
        if (el) el.focus({ preventScroll: true });
      });
    });
  }

  // ---------- en dehors de la page : une petite pastille pour revenir à la radio ----------
  function paintPill() {
    let pill = document.getElementById('btn-radio');
    const app = A();
    if (!app) return;
    if (!station || app.S.view === 'radio') { if (pill) pill.remove(); return; }
    const host = document.getElementById(app.S.console ? 'c-top-right' : 'side');
    if (!host) return;
    if (!pill) pill = app.h('button', { type: 'button', class: 'run-pill radio-pill', id: 'btn-radio', onclick: () => app.showView('radio') }, app.icon('music', 18), app.h('span', { class: 'radio-dot', 'aria-hidden': 'true' }));
    const label = I18N.t(status === 'paused' ? 'Radio en pause : {name}' : 'Radio en cours : {name}', { name: station.name });
    pill.setAttribute('aria-label', label);
    pill.title = label;
    pill.classList.toggle('paused', status === 'paused');
    const before = app.S.console ? host.firstChild : document.getElementById('side-tools');
    if (pill.parentNode !== host) host.insertBefore(pill, before);
  }
  function paintNow() {
    paintPill();
    if (page) page.paintNow();
    for (const el of document.querySelectorAll('[data-radio-card]')) if (el._radioUpdate) el._radioUpdate();
  }

  // ---------- la carte de la page « Multimédia » ----------
  function paintCardLine(el) {
    const s = station || (prefs && prefs.last);
    A().clear(el);
    if (!s) { el.appendChild(A().h('span', null, 'Choisis une radio, elle continue pendant que tu navigues.')); return; }
    el.appendChild(A().h('span', null, station ? (status === 'paused' ? 'En pause : ' : 'En écoute : ') : 'Dernière radio écoutée : '));
    el.appendChild(A().h('strong', { 'data-notr': '' }, s.name));
  }
  function card(tv) {
    const { h, icon, showView } = A();
    const line = h('p', { class: 'radio-now' });
    const open = () => showView('radio');
    const again = () => { if (station) { toggle(); return; } if (prefs && prefs.last) play(prefs.last); else open(); };
    const acts = () => [
      h('button', { type: 'button', class: tv ? 'mtv-btn primary' : 'btn primary', id: 'media-radio-open', onclick: open }, 'Ouvrir la radio'),
      h('button', { type: 'button', class: tv ? 'mtv-btn' : 'btn', id: 'media-radio-play', hidden: true, onclick: again }, 'Écouter')];
    const el = tv
      ? h('article', { class: 'media-tvread media-tvradio', id: 'media-radio', 'data-radio-card': '' },
        h('span', { class: 'mtv-cover', 'aria-hidden': 'true' }, icon('music', 46)),
        h('div', { class: 'mtv-text' }, h('h2', { class: 'display' }, 'Radio'), line),
        h('div', { class: 'mtv-acts' }, acts()))
      : h('section', { class: 'media-radio', id: 'media-radio', 'aria-label': 'Radio', 'data-radio-card': '' },
        h('span', { class: 'mr-icon', 'aria-hidden': 'true' }, icon('music', 28)),
        h('div', { class: 'mr-text' }, h('h2', { class: 'display' }, 'Radio'), line),
        h('div', { class: 'mr-acts' }, acts()));
    const update = () => {
      paintCardLine(line);
      const b = el.querySelector('#media-radio-play');
      const s = station || (prefs && prefs.last);
      b.hidden = !s;
      b.textContent = station && status !== 'paused' ? 'Pause' : 'Écouter';
    };
    el._radioUpdate = update;
    update();
    load().then(update);
    return el;
  }

  // Manette, bouton Y : la radio de la tuile choisie, sinon celle qu'on écoute.
  function favoriteFocused(id) {
    const s = (id && ((prefs && prefs.favorites.find(x => x.id === id)) || (list && list.stations.find(x => x.id === id)))) || station || (prefs && prefs.last);
    if (s) favorite(s);
  }

  window.OmniRadio = { build, card, paintPill, gameStarted, yieldSound, toggle, stop, favoriteFocused, state: () => ({ station, status, tab }) };
})();
