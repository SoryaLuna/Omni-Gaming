'use strict';
// 2.1.5 (demandé, maquette validée) : la radio, dans « Multimédia ». Le son est joué par Android (RadioService) : il continue écran éteint,
// avec une notification. La page cherche dans l'annuaire libre Radio Browser ; les favoris restent sur ce téléphone.
window.OmniRadioPage = function (app) {
  const U = window.OmniUI, P = U.P, N = U.N, h = U.h, $ = U.$;
  const R = P.radio;
  const COLORS = ['#5B3A8E', '#1F5C7A', '#7A4A1F', '#8A2B36', '#1F6B46', '#3A3F8E', '#8A2B6E', '#1F4A8E'];

  function kept() {
    try { const t = N.load('radio'); return t ? JSON.parse(t) : null; } catch (e) { return null; }
  }
  const saved = R.cleanSaved(kept());
  if (!saved.country) saved.country = R.defaultCountry((window.navigator && window.navigator.language) || 'fr-FR', 'fr');
  const save = () => { if (!N.save('radio', JSON.stringify(saved))) U.toast('Impossible d\'enregistrer sur le téléphone (mémoire pleine ?).'); };

  let state = { id: '', status: 'idle', problem: '', failures: -1 };
  let current = null;                  // la radio chargée (pour la barre du bas)
  let favOnly = saved.favorites.length > 0;
  let q = '';
  let list = null;                     // { key, stations, next, busy, error }
  let screen = null;                   // { el, paint } de la page ouverte
  let timer = 0;

  // ---------- noms affichés ----------
  let regions;
  function countryName(code) {
    if (!code) return '';
    try {
      if (!regions) regions = new Intl.DisplayNames(['fr'], { type: 'region' });
      return regions.of(code) || code;
    } catch (e) { return code; }
  }
  function genreName(s) {
    const found = R.GENRES.find(g => s.tags.some(t => t === g[0] || t.indexOf(g[0]) === 0));
    if (found) return found[1];
    return s.tags[0] ? s.tags[0].charAt(0).toUpperCase() + s.tags[0].slice(1) : '';
  }
  const kind = s => (s.own ? 'Ajoutée à la main' : [genreName(s), countryName(s.country)].filter(Boolean).join(' · ') || 'Radio');
  // Une lettre sur une couleur : aucune image n'est téléchargée.
  function tile(s) {
    let n = 0;
    for (const ch of s.name) n = (Math.imul(n, 31) + ch.codePointAt(0)) >>> 0;
    const letter = (/[\p{L}\p{N}]/u.exec(s.name) || [s.name.charAt(0)])[0].toUpperCase();
    return h('span', { class: 'rtile', 'aria-hidden': 'true', style: 'background:' + COLORS[n % COLORS.length] }, letter);
  }

  const isFavorite = id => saved.favorites.some(s => s.id === id);
  const playing = () => state.status === 'playing' || state.status === 'loading';

  // ---------- écoute ----------
  function play(s) {
    current = s;
    saved.last = s;
    save();
    state = Object.assign({}, state, { id: s.id, status: 'loading', problem: '' });
    N.radioPlay(s.id, s.name, s.url);
    paint();
  }
  function toggle() {
    if (!current) return;
    if (playing()) { N.radioDo('pause'); state.status = 'paused'; paint(); } else play(current);
  }
  function halt() {
    N.radioDo('stop');
    state = Object.assign({}, state, { id: '', status: 'idle' });
    paint();
  }
  function touch(s) {
    if (state.id === s.id && state.status !== 'idle') toggle(); else play(s);
  }
  function star(s, sure) {
    const at = saved.favorites.findIndex(x => x.id === s.id);
    if (at >= 0 && s.own && !sure) return confirmRemove(s);   // tapée à la main : on prévient
    if (at >= 0) saved.favorites.splice(at, 1);
    else if (saved.favorites.length >= R.MAX_FAVORITES) return U.toast('Tu as déjà ' + R.MAX_FAVORITES + ' favoris : retires-en un d\'abord.');
    else saved.favorites.push(s);
    save();
    U.toast(at >= 0 ? 'Retirée des favoris.' : 'Ajoutée aux favoris.');
    paint();
  }

  // ---------- ajouter une radio à la main (demandé) ----------
  function confirmRemove(s) {
    U.openSheet([h('h3', { text: 'Retirer cette radio ?' }),
      h('p', { class: 'note', text: '« ' + s.name + ' » a été ajoutée à la main : il faudra retaper son adresse pour la retrouver.' }),
      h('div', { class: 'stack' },
        h('button', { type: 'button', class: 'btn danger', id: 'radio-remove', onclick: () => { U.closeSheet(); star(s, true); } }, 'Retirer'),
        h('button', { type: 'button', class: 'btn', onclick: () => U.closeSheet() }, 'Annuler'))], { label: 'Retirer cette radio ?' });
  }

  // Android demande ce que l'adresse répond ; le jugement est celui du PC (core/radio.js). Rend { url } ou { problem }.
  async function probe(address) {
    let url = R.typedUrl(address);
    if (!url) return { problem: 'address' };
    for (let hop = 0; hop < 3; hop++) {
      const reply = await app.ask(id => N.radioProbe(id, url));
      let got = null;
      try { got = reply.ok ? JSON.parse(reply.data) : null; } catch (e) { got = null; }
      if (!got) return { problem: /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'silent' };
      const verdict = R.judge(url, got.type, got.text);
      if (verdict.next) { url = verdict.next; continue; }
      if (!verdict.url) return verdict;
      // l'adresse tapée est gardée ; le lecteur d'Android ne passe pas seul de http à https, alors là on garde l'arrivée
      const end = R.streamUrl(got.url);
      return { url: end && end.split(':')[0] !== url.split(':')[0] ? end : url };
    }
    return { problem: 'silent' };
  }

  function addSheet(prefill) {
    const name = h('input', { type: 'text', id: 'radio-add-name', maxlength: '80', autocomplete: 'off', enterkeyhint: 'next' });
    const address = h('input', { type: 'url', id: 'radio-add-url', maxlength: '500', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://…', enterkeyhint: 'done' });
    name.value = prefill || '';
    const note = h('p', { class: 'note radio-add-note', id: 'radio-add-status', role: 'status' });
    const say = (text, bad) => { note.textContent = text; note.classList.toggle('warn', !!bad); };
    let busy = false;
    const submit = async () => {
      if (busy) return;
      const label = R.oneLine(name.value, 80);
      if (!label) { say('Donne un nom à cette radio.', true); name.focus(); return; }
      if (!address.value.trim()) { say('Écris ou colle l\'adresse du son.', true); address.focus(); return; }
      if (saved.favorites.length >= R.MAX_FAVORITES) { say('Tu as déjà ' + R.MAX_FAVORITES + ' favoris : retires-en un d\'abord.', true); return; }
      busy = true;
      ok.disabled = true;
      say('Vérification de l\'adresse…');
      const got = await probe(address.value);
      busy = false;
      ok.disabled = false;
      if (!note.isConnected) return;        // fenêtre fermée pendant la vérification
      if (!got.url) { say(R.PROBLEMS[got.problem] || R.PROBLEMS.silent, true); return; }
      if (saved.favorites.some(s => s.url === got.url)) { say('Cette radio est déjà dans tes favoris.', true); return; }
      const station = R.cleanStation({ id: Date.now().toString(16) + '-' + Math.floor(Math.random() * 1e12).toString(16), name: label, url: got.url, own: true });
      if (!station) { say(R.PROBLEMS.address, true); return; }
      saved.favorites.push(station);
      favOnly = true;
      q = '';
      if (screen) screen.field.value = '';
      U.closeSheet();
      play(station);
      U.toast('« ' + station.name + ' » ajoutée aux favoris.');
    };
    const ok = h('button', { type: 'button', class: 'btn primary', id: 'radio-add-ok', onclick: submit }, 'Ajouter');
    name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); address.focus(); } });
    address.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); address.blur(); submit(); } });
    U.openSheet([h('h3', { text: 'Ajouter une radio' }),
      h('label', { class: 'field' }, 'Nom de la radio', name),
      h('label', { class: 'field' }, 'Adresse du son (flux audio)', address),
      h('p', { class: 'note' }, 'C\'est l\'adresse du son, pas celle du site de la radio. Elle finit souvent par .mp3, .aac, .pls ou .m3u.'),
      note,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => U.closeSheet() }, 'Annuler'), ok)], { label: 'Ajouter une radio' });
  }

  // Android signale les changements (notification, casque, appel, radio muette).
  function sync() {
    let now;
    try { now = JSON.parse(N.radioState() || ''); } catch (e) { return; }
    if (state.failures >= 0 && now.failures > state.failures && now.problem === 'silent' && current) {
      U.toast('« ' + current.name + ' » ne répond pas. Essaie une autre radio.');
    }
    state = now;
    if (state.id && (!current || current.id !== state.id)) {
      current = [saved.last].concat(saved.favorites, list ? list.stations : []).find(s => s && s.id === state.id) || { id: state.id, name: 'Radio', tags: [], country: '', url: '' };
    }
    paint();
  }
  window.omniRadio = sync;

  // ---------- la barre du bas ----------
  function paintBar() {
    let bar = $('radiobar');
    const on = state.status !== 'idle' && !!current;
    document.body.classList.toggle('radio-on', on);
    if (!on) { if (bar) bar.remove(); return; }
    if (!bar) { bar = h('div', { id: 'radiobar', role: 'group', 'aria-label': 'Radio en cours' }); $('main').append(bar); }
    const words = state.status === 'playing' ? 'En direct' : state.status === 'loading' ? 'Connexion…' : state.problem === 'lost' ? 'Connexion perdue' : 'En pause';
    bar.textContent = '';
    bar.append(
      h('button', { type: 'button', class: 'rnow', 'aria-label': current.name + ', ' + words + '. Ouvrir la radio', onclick: () => { if (!screen || !screen.el.isConnected) app.go('radio'); } },
        tile(current), h('span', { class: 'rtext' }, h('b', { text: current.name }), h('small', null, h('i', { class: 'dot ' + state.status }), words))),
      h('button', { type: 'button', class: 'rmain', id: 'radio-toggle', 'aria-label': playing() ? 'Mettre en pause' : 'Reprendre la radio', onclick: toggle }, U.icon(playing() ? 'pause' : 'play', 22)),
      h('button', { type: 'button', class: 'rclose', id: 'radio-halt', 'aria-label': 'Arrêter la radio', onclick: halt }, U.icon('close', 20)));
  }

  // ---------- l'annuaire ----------
  const keyOf = () => JSON.stringify([q, saved.country, saved.genre]);
  const directory = () => !favOnly || !!q;
  async function search(more) {
    const key = keyOf();
    if (!more && list && list.key === key && !list.error) return;
    if (more && (!list || list.busy || !list.next)) return;
    const offset = more ? list.next : 0;
    if (!more || list.key !== key) list = { key, stations: [], next: 0, busy: true, error: '' };
    else list.busy = true;
    const mine = list;
    paint();
    const reply = await app.ask(id => N.radioSearch(id, R.searchPath({ q, country: saved.country, genre: saved.genre, offset })));
    if (list !== mine) return;          // une autre recherche a pris la place
    mine.busy = false;
    let rows = null;
    try { rows = reply.ok ? JSON.parse(reply.data) : null; } catch (e) { rows = null; }
    if (!Array.isArray(rows)) {
      mine.error = 'L\'annuaire des radios ne répond pas. Vérifie ta connexion, puis réessaie.';
    } else {
      const have = new Set(mine.stations.map(s => s.id));
      mine.stations = mine.stations.concat(R.stationsFrom(rows, 'top').filter(s => !have.has(s.id)));
      mine.next = rows.length >= R.PAGE ? offset + R.PAGE : 0;
      mine.error = '';
    }
    paint();
  }

  // ---------- la page ----------
  function row(s) {
    const on = state.id === s.id && state.status !== 'idle';
    const fav = isFavorite(s.id);
    return h('div', { class: 'rrow' + (on ? ' on' : '') },
      h('button', { type: 'button', class: 'rplay', 'data-radio': s.id, 'aria-current': on ? 'true' : null, onclick: () => touch(s) },
        tile(s), h('span', { class: 'rtext' }, h('b', { text: s.name }), h('small', { text: kind(s) }))),
      h('button', { type: 'button', class: 'rstar', 'aria-pressed': String(fav), 'aria-label': (fav ? 'Retirer des favoris : ' : 'Ajouter aux favoris : ') + s.name, onclick: () => star(s) }, U.icon('star', 22)));
  }
  const say = (text, button) => h('div', { class: 'empty' }, text, button || null);

  function pickCountry() {
    const names = R.COUNTRIES.map(c => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], 'fr'));
    U.picker('Pays', [['all', 'Tous les pays']].concat(names), saved.country, v => { saved.country = v; favOnly = false; save(); search(false); paint(); });
  }
  function pickGenre() {
    U.picker('Genre', [['', 'Tous les genres']].concat(R.GENRES), saved.genre, v => { saved.genre = v; favOnly = false; save(); search(false); paint(); });
  }

  function view(page) {
    const field = h('input', { type: 'search', class: 'radio-search', id: 'radio-q', placeholder: 'Chercher une radio', 'aria-label': 'Chercher une radio', maxlength: '60', enterkeyhint: 'search' });
    field.value = q;
    field.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { q = field.value.trim(); if (directory()) search(false); paint(); }, 500);
    });
    field.addEventListener('keydown', e => { if (e.key === 'Enter') field.blur(); });
    const chips = h('div', { class: 'chips radio-chips' });
    const box = h('div', { class: 'radio-list' });
    page.append(app.header('Radio', 'Touche une radio pour l\'écouter', { back: true }), field, chips, box);
    screen = {
      el: page,
      field,
      paint() {
        const fav = !directory();
        const genre = R.GENRES.find(g => g[0] === saved.genre);
        chips.textContent = '';
        chips.append(
          h('button', { type: 'button', class: 'chip', id: 'radio-favs', 'aria-pressed': String(fav), onclick: () => { favOnly = !fav; q = ''; field.value = ''; if (directory()) search(false); paint(); } }, 'Favoris'),
          h('button', { type: 'button', class: 'chip', id: 'radio-country', 'aria-haspopup': 'dialog', onclick: pickCountry }, saved.country === 'all' ? 'Tous les pays' : countryName(saved.country), U.icon('down', 16)),
          h('button', { type: 'button', class: 'chip', id: 'radio-genre', 'aria-haspopup': 'dialog', onclick: pickGenre }, genre ? genre[1] : 'Genre', U.icon('down', 16)),
          h('button', { type: 'button', class: 'chip', id: 'radio-add', 'aria-haspopup': 'dialog', 'aria-label': 'Ajouter une radio à la main', onclick: () => addSheet('') }, U.icon('plus', 16), 'Ajouter'));
        box.textContent = '';
        if (fav) {
          if (!saved.favorites.length) return void box.append(say('Pas encore de favori. Touche « Favoris » pour voir toutes les radios, puis l\'étoile de celles que tu aimes.'));
          for (const s of saved.favorites) box.append(row(s));
          return;
        }
        if (!list || list.key !== keyOf()) return void box.append(say('Recherche…'));
        for (const s of list.stations) box.append(row(s));
        if (list.busy) box.append(say('Recherche…'));
        else if (list.error) box.append(say(list.error, h('button', { type: 'button', class: 'btn', id: 'radio-retry', onclick: () => search(list.stations.length > 0) }, 'Réessayer')));
        else if (!list.stations.length) box.append(say('Aucune radio trouvée. Essaie un autre nom, un autre pays ou un autre genre.', h('button', { type: 'button', class: 'btn', id: 'radio-add-missing', onclick: () => addSheet(q) }, 'L\'ajouter à la main')));
        else if (list.next) box.append(h('button', { type: 'button', class: 'btn', id: 'radio-more', onclick: () => search(true) }, 'Plus de radios'));
      }
    };
    screen.paint();
    if (directory()) search(false);
  }

  function paint() {
    paintBar();
    if (screen && screen.el.isConnected) screen.paint();
  }

  // Une radio joue peut-être déjà (Omni rouvert pendant l'écoute).
  current = saved.last;
  sync();

  return { view, paint, leave: () => clearTimeout(timer) };
};
