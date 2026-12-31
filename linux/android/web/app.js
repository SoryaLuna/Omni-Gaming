'use strict';
// Omni pour Android : les écrans et la navigation. Les pages du menu restent en place (le défilement est gardé), les autres
// glissent par-dessus. La roue, les cartes et Multimédia sont dans roue.js, cards.js et media.js.
(function () {
  const U = window.OmniUI, P = U.P, N = U.N, h = U.h, $ = U.$;
  const VERSION = N.version();
  const STATUS = { todo: 'À jouer', playing: 'En cours', done: 'Terminé', dropped: 'Abandonné' };
  const EASE = 'cubic-bezier(.2,.8,.2,1)';

  // ---------- le pont avec Android ----------
  const waiting = new Map();
  let seq = 0;
  const ask = run => new Promise(resolve => { const id = 'q' + (++seq); waiting.set(id, resolve); run(id); });
  window.omniDone = (id, ok) => { const r = waiting.get(id); if (r) { waiting.delete(id); r({ ok: !!ok, data: N.result(id) || '' }); } };

  // ---------- ce qui est gardé sur le téléphone ----------
  const read = (name, fallback) => { try { const t = N.load(name); return t ? JSON.parse(t) : fallback; } catch (e) { return fallback; } };
  const write = (name, value) => { if (!N.save(name, JSON.stringify(value))) U.toast('Impossible d\'enregistrer sur le téléphone (mémoire pleine ?).'); };
  const S = {
    lib: null, cards: P.repair(read('cards', null)),
    prefs: Object.assign({ sites: [], wheels: [], roue: {}, syncedAt: '', media: {}, blocks: [], unblocked: [], cardsShow: 'all', cardsSort: 'name' }, read('prefs', {})),
    filter: 'all', query: '', kind: '', page: 0, sel: ''
  };
  try { const kept = read('library', null); if (kept) S.lib = P.library(kept); } catch (e) { S.lib = null; }
  const games = () => (S.lib ? S.lib.games : []);
  const gameById = id => games().find(g => g.id === id);

  const app = {
    S, games, ask,
    saveCards: () => write('cards', S.cards),
    savePrefs: () => write('prefs', S.prefs),
    booster: () => roue.booster()
  };
  const roue = window.OmniRoueHost(app), cards = window.OmniCards(app), media = window.OmniMedia(app), reading = window.OmniReading(app);
  const books = window.OmniPhoneBooks(app);   // 2.0.1 : les livres en fichiers
  const radio = window.OmniRadioPage(app);    // 2.1.5 : la radio
  app.books = books;
  if (P.testBoosters(S.cards, S.prefs, VERSION, Date.now())) { app.saveCards(); app.savePrefs(); }   // versions de test : 8 boosters

  // ---------- la mémoire de la roue (la même page que sur PC) ----------
  const wheelData = () => { try { return localStorage.getItem(P.KEY_WHEELS) || ''; } catch (e) { return ''; } };
  const keepWheels = data => { try { localStorage.setItem(P.KEY_WHEELS, data); return true; } catch (e) { U.toast('Impossible d\'enregistrer les roues (mémoire pleine ?).'); return false; } };
  const makeId = () => 'r-' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  function wheelsToSend() {
    const r = P.wheelList(wheelData(), S.prefs.roue, makeId);
    S.prefs.roue = r.memory;
    app.savePrefs();
    return r.list;
  }
  // Les roues créées avec la 0.0.2 passent dans la nouvelle roue, une seule fois.
  if (Array.isArray(S.prefs.wheels) && S.prefs.wheels.length) {
    const r = P.adoptWheels(wheelData(), S.prefs.roue, S.prefs.wheels, makeId);
    if (r.changed && keepWheels(r.saved)) { S.prefs.roue = r.memory; S.prefs.wheels = []; app.savePrefs(); }
  }

  // ---------- navigation ----------
  const TABS = [['jeux', 'Jeux'], ['collections', 'Collections'], ['roue', 'Roue'], ['cartes', 'Cartes'], ['lecture', 'Lecture'], ['media', 'Multimédia']];
  const tabOf = name => ({ fiche: 'jeux', collection: 'collections', lsync: 'lecture', radio: 'media' }[name] || name);
  const roots = {};                  // tab → écran
  let currentTab = 'jeux';
  let stack = [];                    // pages par-dessus : { route, el }
  const top = () => (stack.length ? stack[stack.length - 1] : roots[currentTab]);

  function makeScreen(route) {
    const el = h('section', { class: 'screen', 'data-view': route.name });
    return { route, el, dirty: true };
  }
  function build(screen) {
    const scroll = screen.el.scrollTop;
    if (screen.watcher) { screen.watcher.disconnect(); screen.watcher = null; }
    screen.fill = null;
    screen.el.textContent = '';
    building = screen;
    views[screen.route.name](screen.el, screen.route);
    building = null;
    screen.dirty = false;
    if (scroll) {
      if (screen.fill) screen.fill(scroll);
      screen.el.scrollTop = scroll;
    }
  }
  let building = null;

  function leaving(name) {
    if (name === 'roue') roue.leave();
    if (name === 'cartes') cards.leave();
    if (name === 'media') media.leave();
    if (name === 'radio') radio.leave();
  }

  // Animation d'entrée ou de sortie d'un écran (transform et opacité seulement : c'est ce qui reste fluide).
  function slide(el, from, to, done, ms) {
    if (U.calm() || !el.animate) { if (done) done(); return; }
    const a = el.animate([from, to], { duration: ms || 260, easing: EASE, fill: 'both' });
    a.onfinish = () => { a.cancel(); if (done) done(); };
  }
  function dropPushed() {
    for (const s of stack) s.el.remove();
    stack = [];
  }

  function tab(name) {
    U.closeSheet(true);
    const main = $('main');
    const order = n => (n === 'pc' ? TABS.length : TABS.findIndex(t => t[0] === n));
    const before = top();
    const same = name === currentTab && !stack.length;
    if (!same) leaving(before && before.route.name);
    const dir = order(name) >= order(currentTab) ? 1 : -1;
    dropPushed();
    currentTab = name;
    document.body.dataset.tab = name;
    let screen = roots[name];
    if (!screen) { screen = roots[name] = makeScreen({ name }); }
    for (const s of Object.values(roots)) if (s !== screen) s.el.remove();
    screen.el.style.visibility = '';   // elle a pu être cachée sous une page ouverte par-dessus
    if (!screen.el.isConnected) main.append(screen.el);
    // La roue, les cartes, la lecture et Multimédia se refont à chaque visite ; la bibliothèque et les collections gardent leur place.
    if (screen.dirty || !['jeux', 'collections'].includes(name) && !(same && name === 'roue')) build(screen);
    if (same) screen.el.scrollTo({ top: 0, behavior: 'smooth' });
    else slide(screen.el, { transform: 'translateX(' + dir * 26 + '%)', opacity: 0 }, { transform: 'none', opacity: 1 }, null, 240);
    paintNav();
    paintSide();
  }

  function go(name, params) {
    U.closeSheet(true);
    const under = top();
    leaving(under.route.name);
    const source = params && params.from;
    const route = Object.assign({ name }, params);
    delete route.from;
    const screen = makeScreen(route);
    $('main').append(screen.el);
    stack.push(screen);
    build(screen);
    // on cache la page du dessous une fois recouverte (sauf si on est déjà revenu en arrière entre-temps)
    const cover = () => { if (top() === screen) under.el.style.visibility = 'hidden'; };
    const hero = source && screen.el.querySelector('.hero .cover');
    if (hero && !U.calm()) {
      slide(screen.el, { opacity: 0 }, { opacity: 1 }, cover, 280);
      fly(source, hero);
      screen.shared = true;
    } else slide(screen.el, { transform: 'translateX(100%)' }, { transform: 'none' }, cover);
    paintNav();
    paintSide();
  }

  // La jaquette « vole » de la liste vers la fiche (et revient).
  function fly(source, target) {
    const a = source.getBoundingClientRect(), b = target.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const img = target.querySelector('img') || source.querySelector('img');
    const ghost = h('div', { class: 'ghost' }, source.cloneNode(true));
    if (img && img.src) ghost.firstChild.querySelectorAll('img').forEach(i => { i.src = img.src; });
    document.body.append(ghost);
    const at = r => ({ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    target.style.visibility = 'hidden';
    const anim = ghost.animate([at(a), at(b)], { duration: 300, easing: EASE, fill: 'forwards' });
    anim.onfinish = () => { target.style.visibility = ''; ghost.remove(); };
  }

  function back() {
    const screen = stack.pop();
    if (!screen) return false;
    leaving(screen.route.name);
    const under = top();
    under.el.style.visibility = '';
    if (under.dirty || !['jeux', 'collections', 'collection', 'fiche'].includes(under.route.name)) build(under);
    const tile = screen.shared && under.el.querySelector('[data-id="' + CSS.escape(screen.route.id) + '"] .cover');
    const hero = screen.el.querySelector('.hero .cover');
    if (tile && hero && !U.calm() && screen.el.scrollTop < 80) {
      fly(hero, tile);
      slide(screen.el, { opacity: 1 }, { opacity: 0 }, () => screen.el.remove(), 260);
    } else slide(screen.el, { transform: 'none' }, { transform: 'translateX(100%)' }, () => screen.el.remove(), 230);
    screen.el.style.pointerEvents = 'none';
    paintNav();
    paintSide();
    return true;
  }
  // Le bouton « retour » d'Android : vrai = l'application s'en est occupée.
  window.omniBack = () => {
    if (roue.back()) return true;
    if (U.sheetOpen()) { U.closeSheet(); return true; }
    if (back()) return true;
    if (currentTab !== 'jeux') { tab('jeux'); return true; }
    return false;
  };

  // Refait l'écran visible (après un réglage) sans perdre la place.
  function render() {
    build(top());
    paintNav();
    paintSide();
  }
  function changed() {
    for (const s of Object.values(roots).concat(stack)) s.dirty = true;
    render();
  }

  function paintNav() {
    const nav = $('nav');
    const active = tabOf(top().route.name);
    if (!nav.firstChild) {
      nav.append(h('span', { class: 'rail-title' }, U.logo(30), 'Omni'));
      for (const [name, label] of TABS.concat([['pc', 'Mon PC']])) {
        nav.append(h('button', { type: 'button', class: name === 'pc' ? 'rail-only' : null, 'data-tab': name, onclick: () => tab(name) }, h('span', { class: 'nicon' }), h('span', { text: label })));
      }
    }
    for (const b of nav.querySelectorAll('button')) {
      const name = b.getAttribute('data-tab'), on = name === active;
      if (b.getAttribute('data-on') === String(on)) continue;
      b.setAttribute('data-on', String(on));
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      const holder = b.firstChild;
      holder.textContent = '';
      holder.append(U.navIcon(name, on));
    }
  }

  function header(title, sub, opts) {
    const o = opts || {};
    const waitingCards = S.cards.pending.length;
    return h('div', { class: 'head' },
      o.back ? h('button', { type: 'button', class: 'round', 'aria-label': 'Retour', onclick: () => { if (!back()) tab('jeux'); } }, U.icon('back', 20)) : null,
      h('div', { class: 't' }, h('h1', { text: title }), sub ? h('span', { class: 'sub', text: sub }) : null),
      o.extra || null,
      o.pc ? h('button', { type: 'button', class: 'round only-phone go-pc', 'aria-label': 'Échanger avec mon PC', onclick: () => go('pc') }, U.icon('sync', 20),
        waitingCards ? h('span', { class: 'badge', text: String(waitingCards) }) : null) : null);
  }
  const emptyLibrary = () => h('div', { class: 'empty' }, 'Ta bibliothèque n\'est pas encore sur ce téléphone.', h('br'), 'Elle vient d\'Omni, sur ton PC.',
    h('button', { type: 'button', class: 'btn primary', onclick: () => go('pc') }, 'Connecter mon PC'));
  Object.assign(app, { header, emptyLibrary, go, tab, render });

  // ---------- liste de jeux ----------
  const wide = () => window.matchMedia('(min-width: 1040px)').matches;
  function grid(list, box) {
    const screen = building || top();
    let shown = 0;
    const el = h('div', { class: 'grid' });
    const end = h('div', { style: 'height:1px' });
    const more = () => {
      for (const g of list.slice(shown, shown + 60)) {
        const art = U.cover(g);
        const i = el.childElementCount;
        const tile = h('button', { type: 'button', class: 'tile' + (S.sel === g.id && wide() ? ' sel' : ''), 'data-id': g.id, onclick: () => openGame(g.id, art) },
          art, h('small', { text: g.launchers.join(' · ') || ' ' }));
        if (i < 12 && !U.calm()) { tile.classList.add('enter'); tile.style.animationDelay = i * 25 + 'ms'; }
        el.append(tile);
      }
      shown += 60;
    };
    more();
    if (screen.watcher) screen.watcher.disconnect();
    screen.watcher = new IntersectionObserver(entries => { if (entries[0].isIntersecting && shown < list.length) more(); }, { root: screen.el, rootMargin: '900px' });
    screen.watcher.observe(end);
    box.append(el, end);
    // en refaisant la page : assez de jeux pour retrouver l'endroit où on était
    screen.fill = need => { while (shown < list.length && screen.el.scrollHeight < need + screen.el.clientHeight) more(); };
  }
  function openGame(id, art) {
    if (!wide()) return go('fiche', { id, from: art });
    S.sel = id;
    for (const t of document.querySelectorAll('.tile')) t.classList.toggle('sel', t.getAttribute('data-id') === id);
    paintSide();
  }
  function paintSide() {
    const side = $('side');
    const name = top().route.name;
    const g = name === 'jeux' || name === 'collection' ? gameById(S.sel) : null;
    const was = side.hidden;
    side.textContent = '';
    side.hidden = !(wide() && g);
    if (!side.hidden) {
      side.append(details(g));
      if (was) slide(side, { transform: 'translateX(40%)', opacity: 0 }, { transform: 'none', opacity: 1 });
    }
  }

  const views = {};
  views.jeux = page => {
    page.append(header('Ma bibliothèque', null, { pc: true }));
    if (!S.lib) return void page.append(emptyLibrary());
    const results = h('div');
    const screen = building;
    const paint = () => {
      results.textContent = '';
      const list = P.search(games(), S);
      if (!list.length) return void results.append(h('div', { class: 'empty', text: 'Aucun jeu ne correspond.' }));
      const keep = building;
      building = screen;
      grid(list, results);
      building = keep;
    };
    const launchers = [...new Set(games().flatMap(g => g.launchers))].sort();
    if (!['all', 'fav', 'inst'].includes(S.filter) && !launchers.includes(S.filter)) S.filter = 'all';
    const count = filter => P.search(games(), { query: '', filter }).length;
    const options = [['all', 'Tous les jeux', games().length], ['fav', 'Favoris', count('fav')], ['inst', 'Installés sur le PC', count('inst')]];
    if (launchers.length) options.push({ group: 'Launcher', options: launchers.map(l => [l, l, count(l)]) });
    // la recherche et le filtre restent en bas de l'écran, sous le pouce
    const short = v => ({ all: 'Tous', fav: 'Favoris', inst: 'Installés' }[v] || v);
    const chosen = h('b', { text: short(S.filter) });
    const filter = h('button', { type: 'button', class: 'pick', 'aria-haspopup': 'dialog', 'aria-label': 'Afficher',
      onclick: () => U.picker('Afficher', options, S.filter, v => { S.filter = v; chosen.textContent = short(v); paint(); screen.el.scrollTo({ top: 0 }); }) }, chosen, U.icon('down', 18));
    let typing = 0;
    page.append(results, h('div', { class: 'findbar' }, h('label', { class: 'find' }, U.icon('search', 20), h('input', { type: 'search', placeholder: 'Chercher un jeu', 'aria-label': 'Chercher un jeu', value: S.query,
      oninput: e => { S.query = e.target.value; clearTimeout(typing); typing = setTimeout(paint, 120); } })), filter));
    paint();
  };

  // ---------- fiche ----------
  function storeUrl(g) {
    if (g.steamId) return 'https://store.steampowered.com/app/' + g.steamId + '/';
    const q = encodeURIComponent(g.title);
    if (g.launchers.includes('Epic')) return 'https://store.epicgames.com/fr/browse?q=' + q;
    if (g.launchers.includes('GOG')) return 'https://www.gog.com/fr/games?query=' + q;
    if (g.launchers.includes('itch.io')) return 'https://itch.io/search?q=' + q;
    return 'https://store.steampowered.com/search/?term=' + q;
  }
  function details(g) {
    const stat = (k, v) => h('div', { class: 'stat' }, h('span', { text: k }), h('b', { text: v }));
    const cats = (S.lib.cats || []).filter(c => c.games.includes(g.id)).map(c => c.name);
    return h('div', { class: 'details' },
      h('div', { class: 'hero', style: 'margin-top:12px' }, U.cover(g)),
      h('div', { class: 'pills' }, g.launchers.map(l => h('span', { class: 'pill', text: l })), g.genres.slice(0, 2).map(x => h('span', { class: 'pill', text: x })),
        STATUS[g.status] ? h('span', { class: 'pill state', text: STATUS[g.status] }) : null, g.favorite ? h('span', { class: 'pill fav' }, U.icon('star', 14), 'Favori') : null),
      h('div', { class: 'stats' }, stat('Temps de jeu', g.hours ? g.hours.toLocaleString('fr-FR') + ' h' : '—'), stat('Dernière partie', U.when(g.lastPlayed)),
        stat('Installé sur le PC', g.installed ? 'Oui' : 'Non'), stat('Mes catégories', cats.join(', ') || '—')),
      g.description ? h('p', { class: 'desc', text: g.description }) : null,
      h('div', { class: 'stack' }, h('button', { type: 'button', class: 'btn', onclick: () => N.openUrl(storeUrl(g)) }, 'Voir la page de la boutique')),
      h('p', { class: 'note', text: 'Lecture seule : pour modifier une fiche, passe par le PC.' }));
  }
  views.fiche = (page, route) => {
    const g = gameById(route.id);
    page.append(header('Fiche du jeu', null, { back: true }));
    page.append(g ? details(g) : h('div', { class: 'empty', text: 'Ce jeu n\'est plus dans la liste.' }));
  };

  // ---------- collections ----------
  const allCollections = () => P.collections(S.lib, Date.now());
  views.collections = page => {
    page.append(header('Collections', 'Elles viennent de ton PC', { pc: true }));
    if (!S.lib) return void page.append(emptyLibrary());
    const all = allCollections();
    const kinds = P.KINDS.filter(([k]) => all.some(c => c.kind === k && c.count));
    if (!kinds.length) return void page.append(h('div', { class: 'empty', text: 'Pas encore de collection.' }));
    if (!kinds.some(([k]) => k === S.kind)) S.kind = kinds[0][0];
    const box = h('div', { class: 'colls' });
    const paint = () => {
      box.textContent = '';
      all.filter(x => x.kind === S.kind && x.count).forEach((c, i) => {
        const el = h('button', { type: 'button', class: 'coll', onclick: () => go('collection', { id: c.id }) },
          h('span', { class: 'minis' }, c.games.slice(0, 3).map(g => h('span', null, U.cover(g, false)))),
          h('span', null, h('strong', { text: c.name }), h('span', { class: 'sub', text: U.plural(c.count, 'jeu', 'jeux') })));
        if (i < 10 && !U.calm()) { el.classList.add('enter'); el.style.animationDelay = i * 35 + 'ms'; }
        box.append(el);
      });
    };
    const options = kinds.map(([k, label]) => [k, label, all.filter(c => c.kind === k && c.count).length]);
    page.append(h('div', { class: 'drops' }, U.select('Montrer', options, S.kind, v => { S.kind = v; paint(); })), box);
    paint();
  };
  views.collection = (page, route) => {
    const c = S.lib && allCollections().find(x => x.id === route.id);
    page.append(header(c ? c.name : 'Collection', c ? U.plural(c.count, 'jeu', 'jeux') : null, { back: true }));
    if (c) grid(c.games, page);
  };

  views.roue = page => roue.view(page);
  views.cartes = page => cards.view(page);
  views.media = page => media.view(page);
  views.radio = page => radio.view(page);
  views.lecture = page => reading.page(page, header);
  views.lsync = page => reading.syncPage(page, header);
  // Android prévient : une page lue, une synchronisation… On refait seulement ce qui est affiché.
  window.omniReading = () => reading.changed(top() && top().route.name);
  window.omniBooksChanged = () => books.repaint();   // 2.0.1 : de retour d'un livre

  // ---------- l'échange avec le PC ----------
  // Range ce que le PC envoie. → { pack, lib, added : nouvelles roues arrivées } ; null si ce n'est pas une liste d'Omni.
  function apply(text) {
    let pack, lib;
    try { pack = P.keepSkipped(JSON.parse(text), read('library', null)); lib = P.library(pack); } catch (e) { U.toast(e instanceof SyntaxError ? 'Ce fichier n\'est pas une liste d\'Omni.' : e.message); return null; }
    P.received(S.cards, pack);
    const wheels = (pack.skip || []).includes('wheels') ? { changed: false, added: 0, memory: S.prefs.roue } : P.applyWheels(wheelData(), S.prefs.roue, pack, makeId);
    if (!wheels.changed || keepWheels(wheels.saved)) S.prefs.roue = wheels.memory;
    if (pack.lectures) N.readingReceive(JSON.stringify(pack.lectures));   // les lectures du PC rejoignent celles d'ici
    const kept = Object.assign({}, pack);
    delete kept.lectures;
    delete kept.books;
    delete kept.cards;
    delete kept.ack;
    delete kept.wheels;
    delete kept.wheelLinks;
    delete kept.wheelUpdates;
    delete kept.skip;
    delete kept.host;
    delete kept.pending;
    delete kept.choix;
    S.lib = lib;
    S.prefs.syncedAt = new Date().toISOString();
    write('library', kept);
    app.saveCards();
    app.savePrefs();
    return { pack, lib, added: wheels.added };
  }
  const received = r => {
    const from = r.pack.host === 'android' ? 'de l\'autre appareil' : 'du PC';
    if ((r.pack.skip || []).includes('games')) return r.pack.host === 'android' ? 'Échange fait avec l\'autre appareil.' : 'Échange fait avec le PC.';
    return U.plural(r.lib.games.length, 'jeu reçu', 'jeux reçus') + ' ' + from + '.';
  };
  const libAt = () => { const l = read('library', null); return (l && l.at) || ''; };
  let busy = false;
  // Un tour pour lire les roues du PC (elles arrivent ici), un pour envoyer cartes et roues : les deux côtés ont alors les
  // mêmes roues, sans doublon. Un troisième seulement si le PC en a renommé une au passage.
  async function exchange(code) {
    if (busy) return;
    busy = true;
    const note = h('p', { class: 'note', text: 'Quelques secondes.' });
    const meter = h('progress', { max: '1', value: '0', hidden: true, style: 'width:100%' });
    U.openSheet([h('div', { class: 'spinner', 'aria-hidden': 'true' }, U.logo(64)), h('h3', { text: 'Échange en cours…' }), note, meter], { className: 'busy' });
    let result = null, error = '', sent = 0, plan = null, phone = false;   // phone : en face, un autre appareil Android
    for (let turn = 0; turn < 3; turn++) {
      const wheels = turn ? wheelsToSend() : [];
      const demand = P.demand(S.cards, VERSION, wheels, !turn);
      if (!turn) { demand.lectures = lectures(); demand.books = books.demand(); demand.libAt = libAt(); }
      else if (phone) { demand.acked = S.cards.acked; demand.libAt = libAt(); demand.library = read('library', null) || undefined; demand.choix = myPcs(); }
      const r = await ask(id => N.sync(id, code, JSON.stringify(demand)));
      if (!r.ok) { error = r.data || 'L\'échange n\'a pas marché.'; break; }
      // 2.0.1 : ce code-là sert aux choix d'un PC (rien d'autre ne s'échange alors).
      const setup = !turn && asChoices(r.data);
      if (setup) { busy = false; U.closeSheet(true); return choicesExchange(code, setup); }
      const got = apply(r.data);
      if (!got) break;
      result = got;
      if (got.pack.host === 'android') { phone = true; write('choix', P.mergeChoices(myPcs(), got.pack.choix)); }
      if (!turn) plan = got.pack.books || null;
      sent = Math.max(sent, wheels.length);
      if (turn && !got.added) break;
    }
    // 2.0.1 : les livres ensuite, morceau par morceau (la fenêtre du PC reste ouverte le temps qu'il faut).
    let shared = null;
    if (result && plan) {
      const chunk = async book => {
        const r = await ask(id => N.sync(id, code, JSON.stringify({ app: 'omni-android', book })));
        if (!r.ok) return null;
        try { return JSON.parse(r.data); } catch (e) { return null; }
      };
      shared = await books.transfer(plan, chunk, (done, total, title) => {
        meter.hidden = false;
        meter.max = Math.max(1, total);
        meter.value = done;
        note.textContent = 'Livres : ' + Math.round(100 * done / Math.max(1, total)) + ' % — ' + title + '. Garde Omni ouvert.';
      });
    }
    busy = false;
    U.closeSheet(true);
    if (result) changed();
    const booksSaid = shared && (shared.got || shared.sent || shared.failed)
      ? (shared.got ? ' Livres reçus : ' + shared.got + '.' : '') + (shared.sent ? ' Livres envoyés : ' + shared.sent + '.' : '') + (shared.failed ? ' Livres non terminés : ' + shared.failed + ' (relance l\'échange pour continuer).' : '') : '';
    if (error) U.toast(error);
    else if (result) U.toast(received(result) + booksSaid + (sent && !result.pack.wheelLinks ? ' Pour envoyer tes roues, mets Omni à jour sur le PC (1.4.2).' : ''));
  }
  // ---------- les choix de mes PC (2.0.1) ----------
  // Des fichiers reçus d'un PC sous Windows ou Linux (premier démarrage et réglages d'Omni), gardés ici sous leur nom. Aucun compte ni mot de passe dedans.
  const isChoices = f => !!f && f.app === 'omni' && f.kind === 'choix' && typeof f.name === 'string' && !!f.name;
  const myPcs = () => { const l = read('choix', []); return Array.isArray(l) ? l.filter(isChoices) : []; };
  const asChoices = text => { try { const v = JSON.parse(text); return v && v.app === 'omni-gaming' && v.kind === 'choix' ? v : null; } catch (e) { return null; } };
  function choicesExchange(code, reply) {
    if (reply.mode === 'load') return pickChoices(code);
    if (reply.mode !== 'save' || !isChoices(reply.file)) return U.toast('Ce fichier n\'est pas une liste d\'Omni.');
    const list = myPcs(), at = list.findIndex(f => f.name === reply.file.name);
    if (at >= 0) list.splice(at, 1);
    list.unshift(reply.file);
    write('choix', list.slice(0, 40));
    changed();
    U.toast(at >= 0 ? 'Fichier « ' + reply.file.name + ' » mis à jour sur ce téléphone.' : 'Fichier « ' + reply.file.name + ' » gardé sur ce téléphone.');
  }
  function pickChoices(code) {
    const list = myPcs();
    if (!list.length) return U.toast('Aucun fichier de choix sur ce téléphone. Garde d\'abord les choix d\'un PC.');
    const send = async file => {
      U.openSheet([h('div', { class: 'spinner', 'aria-hidden': 'true' }, U.logo(64)), h('h3', { text: 'Envoi au PC…' })], { className: 'busy' });
      const r = await ask(id => N.sync(id, code, JSON.stringify({ app: 'omni-android', version: VERSION, choix: file })));
      U.closeSheet(true);
      if (!r.ok) return U.toast(r.data || 'L\'échange n\'a pas marché.');
      let said = null;
      try { said = JSON.parse(r.data); } catch (e) { said = null; }
      U.toast(said && said.ok ? 'Envoyé. Vérifie et confirme sur le PC.' : (said && said.message) || 'Le PC n\'a pas accepté ce fichier.');
    };
    U.picker('Quel fichier reprendre ?', list.map((f, i) => [i, f.name, null]), -1, i => send(list[i]));
  }
  function removeChoices(name) {
    U.openSheet([h('h3', { text: 'Supprimer ce fichier ?' }), h('p', { class: 'note', 'data-notr': '', text: name }),
      h('div', { class: 'stack' },
        h('button', { type: 'button', class: 'btn danger', id: 'choix-delete', onclick: () => { write('choix', myPcs().filter(f => f.name !== name)); U.closeSheet(); changed(); } }, 'Supprimer'),
        h('button', { type: 'button', class: 'btn', onclick: () => U.closeSheet() }, 'Annuler'))], { label: 'Supprimer ce fichier ?' });
  }
  function choicesList() {
    const list = myPcs();
    if (!list.length) return h('p', { class: 'note', text: 'Aucun fichier pour le moment. Sur le PC : premier démarrage, « Garder mes choix ».' });
    return h('div', { class: 'list', style: 'padding:0 16px' }, list.map(f => h('div', { class: 'row-item' },
      h('b', { 'data-notr': '', text: f.name }),
      h('span', { class: 'side' }, h('span', { text: U.when(f.at) }),
        h('button', { type: 'button', class: 'round', 'data-choix': f.name, 'aria-label': 'Supprimer', onclick: () => removeChoices(f.name) }, U.icon('close', 18))))));
  }
  const isOmniCode = t => typeof t === 'string' && t.startsWith('omni1:');
  // Les lectures (et les sites ajoutés) à envoyer au PC, avec le même QR code que le reste.
  const lectures = () => { try { return JSON.parse(N.readingSnapshot()); } catch (e) { return undefined; } };
  async function scan() {
    const allowed = await ask(id => N.camera(id));
    if (!allowed.ok) return U.toast('Sans la caméra : photographie le QR code avec l\'appareil photo, puis « Lire une photo du QR code ».');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); }
    catch (e) { return U.toast('La caméra ne s\'ouvre pas : photographie le QR code avec l\'appareil photo, puis « Lire une photo du QR code ».'); }
    const video = h('video', { autoplay: true, playsinline: true, muted: true });
    video.srcObject = stream;
    const hint = h('p', { class: 'note', text: 'Vise le QR code affiché sur le PC.' });
    const canvas = document.createElement('canvas');
    let timer = 0;
    U.openSheet([h('div', { class: 'viewfinder' }, video, h('i', { 'aria-hidden': 'true' })), hint, h('button', { type: 'button', class: 'btn', onclick: () => U.closeSheet() }, 'Annuler')],
      { className: 'scan', label: 'Scanner le QR code', onClose: () => { clearInterval(timer); for (const t of stream.getTracks()) t.stop(); } });
    video.play().catch(() => {});
    timer = setInterval(() => {
      const w = video.videoWidth, hh = video.videoHeight;
      if (!w) return;
      const k = Math.min(1, 800 / Math.max(w, hh));
      canvas.width = Math.round(w * k);
      canvas.height = Math.round(hh * k);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const found = window.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
      if (!found || !found.data) return;
      // un code « continuer la lecture ici » (PC, téléphone ou tablette)
      if (!isOmniCode(found.data) && N.readingCode(found.data)) { U.closeSheet(true); U.buzz(30); return; }
      if (!isOmniCode(found.data)) { hint.textContent = 'Ce code n\'est pas celui d\'Omni.'; return; }
      U.closeSheet(true);
      U.buzz(30);
      exchange(found.data);
    }, 180);
  }
  async function fromPhoto(file) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch (e) { return U.toast('Cette image ne s\'ouvre pas.'); }
    for (const size of [1600, 1000, 640]) {
      const k = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * k);
      canvas.height = Math.round(bitmap.height * k);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const found = window.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (found && isOmniCode(found.data)) return exchange(found.data);
      if (found && found.data && N.readingCode(found.data)) return;
    }
    U.toast('Je ne trouve pas le QR code d\'Omni sur cette photo. Cadre-le bien en face.');
  }
  async function fromFile(file) {
    if (file.size > 40 * 1024 * 1024) return U.toast('Ce fichier est trop gros.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    const text = N.gunzip(btoa(bin));
    if (!text) return U.toast('Ce fichier n\'est pas une liste d\'Omni.');
    const r = apply(text);
    if (r) { changed(); U.toast(received(r)); }
  }
  async function exportCards() {
    const data = N.gzip(JSON.stringify(Object.assign(P.demand(S.cards, VERSION, wheelsToSend()), { lectures: lectures() })));
    const r = await ask(id => N.exportFile(id, 'omni-telephone-' + new Date().toISOString().slice(0, 10) + '.omni', data));
    if (r.ok) U.toast('Fichier enregistré. Sur le PC : « Connecter mon téléphone… » puis « Importer le fichier du téléphone ».');
  }
  $('pick-image').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) fromPhoto(f); });
  $('pick-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) fromFile(f); });
  // ---------- entre deux appareils Android (2.0.1) : celui-ci montre le QR code, l'autre le scanne ----------
  let hosting = null;   // l'échange proposé : { shelf (les livres), note, meter }
  function qrPicture(text) {
    const q = window.qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount(), m = 4, size = (n + 2 * m) * 6;
    const canvas = h('canvas', { width: String(size), height: String(size), class: 'host-qr', role: 'img', 'aria-label': 'QR code à scanner avec l\'autre appareil' });
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, size, size);
    g.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + m) * 6, (y + m) * 6, 6, 6);
    return canvas;
  }
  function showQr() {
    if (busy || !N.hostStart) return;
    const code = N.hostStart();
    if (!code) { U.toast('Relie cet appareil au Wi-Fi de la maison, puis réessaie.'); return; }
    const note = h('p', { class: 'note', id: 'host-note', text: 'Sur l\'autre appareil : Omni > Mon PC > « Scanner le QR code ». Les deux sur la même box.' });
    const meter = h('progress', { max: '1', value: '0', hidden: true, style: 'width:100%' });
    U.openSheet([h('h3', { text: 'QR code pour un autre appareil' }), qrPicture(code), note, meter,
      h('button', { type: 'button', class: 'btn', id: 'host-close', onclick: () => U.closeSheet() }, 'Fermer')],
    { className: 'hosting', label: 'QR code', onClose: () => { hosting = null; N.hostStop(); changed(); } });
    hosting = { note, meter, shelf: null };
  }
  const over = () => { if (hosting) { hosting.note.textContent = 'Échange terminé ✓ Tu peux fermer.'; hosting.meter.hidden = true; } };
  // Une demande de l'autre appareil (le même format que vers le PC) : on range ce qu'il apporte, puis on répond avec ce qu'on a.
  function hostAnswer(d) {
    if (!hosting || !d || d.app !== 'omni-android') return { error: 'refus' };
    if (d.book) {
      if (!hosting.shelf) return { error: 'fini' };
      const r = hosting.shelf.handle(d.book);
      if (d.book.done) over();
      return r;
    }
    if (d.cards) { P.received(S.cards, { cards: d.cards, pending: d.boosters, ack: d.acked }); app.saveCards(); }
    if (Array.isArray(d.wheels) && d.wheels.length) {
      const w = P.applyWheels(wheelData(), S.prefs.roue, { wheels: d.wheels }, makeId);
      if (!w.changed || keepWheels(w.saved)) S.prefs.roue = w.memory;
    }
    if (d.lectures) N.readingReceive(JSON.stringify(d.lectures));
    if (d.library && String(d.library.at || '') > String(libAt())) {
      try { const lib = P.library(d.library); write('library', d.library); S.lib = lib; } catch (e) { /* liste illisible : on garde la nôtre */ }
    }
    if (d.choix) write('choix', P.mergeChoices(myPcs(), d.choix));
    app.savePrefs();
    const pack = P.hostPack({ library: read('library', null), libAt: d.libAt, state: S.cards, wheels: wheelsToSend(), lectures: lectures(), choices: myPcs(), version: VERSION });
    if (d.books) {
      const meter = hosting.meter, note = hosting.note;
      hosting.shelf = books.host(d.books, (done, total, title) => {
        meter.hidden = false;
        meter.max = Math.max(1, total);
        meter.value = done;
        note.textContent = 'Livres : ' + Math.round(100 * done / Math.max(1, total)) + ' % — ' + title + '. Garde Omni ouvert.';
      });
      pack.books = hosting.shelf.plan;
    }
    const books2 = hosting.shelf && (hosting.shelf.plan.send.length || hosting.shelf.plan.want.length);
    if (d.cards && !books2) over(); else hosting.note.textContent = 'Appareil trouvé ✓ Échange en cours…';
    return pack;
  }
  window.omniHostAsk = n => {
    let reply;
    try { reply = hostAnswer(JSON.parse(N.hostDemand(n))); } catch (e) { reply = { error: 'illisible' }; }
    N.hostReply(n, JSON.stringify(reply));
  };

  // ---------- les mises à jour d'Omni (2.0.1) ----------
  // Une version plus récente publiée sur GitHub (avec son fichier OmniAndroid) est proposée ; Android demande toujours confirmation.
  const upPrefs = () => (S.prefs.update = Object.assign({ auto: true, checked: 0, later: '' }, S.prefs.update));
  let newer = null, checking = false;
  async function lookForUpdate() {
    if (!N.updateCheck || checking) return null;
    checking = true;
    const r = await ask(id => N.updateCheck(id));
    checking = false;
    const found = r.ok ? P.pickUpdate(r.data, VERSION) : null;
    if (!found) return null;   // pas de réseau, ou réponse illisible
    upPrefs().checked = Date.now();
    app.savePrefs();
    newer = found.version ? found : null;
    return found;
  }
  async function installUpdate() {
    if (!newer || busy) return;
    busy = true;
    const note = h('p', { class: 'note', text: 'Téléchargement de la version ' + newer.version + '…' });
    const meter = h('progress', { max: '100', value: '0', style: 'width:100%' });
    U.openSheet([h('h3', { text: 'Mise à jour d\'Omni' }), note, meter], { className: 'busy', label: 'Mise à jour d\'Omni' });
    window.omniUpdate = percent => { meter.value = percent; if (percent >= 100) note.textContent = 'Vérification…'; };
    const r = await ask(id => N.updateInstall(id, newer.url, newer.sha256));
    window.omniUpdate = null;
    busy = false;
    U.closeSheet(true);
    U.toast(r.ok ? 'Android te demande de confirmer la mise à jour.' : (r.data || 'La mise à jour n\'a pas marché.'));
  }
  function updateBox() {
    const box = h('div', { class: 'stack', id: 'up-box', style: 'padding-top:0' });
    const search = async () => {
      paint('Recherche…');
      const f = await lookForUpdate();
      paint(!f ? 'Impossible de vérifier : regarde ta connexion.' : f.version ? '' : 'Omni est à jour.');
    };
    const paint = said => {
      const prefs = upPrefs();
      box.replaceChildren(...[
        newer ? h('button', { type: 'button', class: 'btn primary', id: 'up-install', onclick: installUpdate }, 'Installer la version ' + newer.version)
          : h('button', { type: 'button', class: 'btn', id: 'up-check', onclick: search }, 'Chercher une mise à jour'),
        h('button', { type: 'button', class: 'btn', id: 'up-auto', role: 'switch', 'aria-checked': String(prefs.auto),
          onclick: () => { upPrefs().auto = !prefs.auto; app.savePrefs(); paint(); } }, 'Vérifier tout seul : ' + (prefs.auto ? 'oui' : 'non')),
        said ? h('p', { class: 'note', id: 'up-said', text: said }) : null,
        newer ? h('p', { class: 'note', text: 'La première fois, Android demande d\'autoriser Omni à installer des applications : accepte, puis reviens ici.' }) : null
      ].filter(Boolean));
    };
    paint();
    return box;
  }
  // Au lancement : une fois par jour au plus, et « Plus tard » n'est pas redemandé pour la même version.
  async function startupUpdate() {
    const prefs = upPrefs();
    if (!prefs.auto || Date.now() - prefs.checked < 20 * 3600000) return;
    const f = await lookForUpdate();
    if (!f || !f.version || f.version === prefs.later || busy || U.sheetOpen()) return;
    U.openSheet([h('h3', { text: 'Omni ' + f.version + ' est disponible' }),
      h('p', { class: 'note', text: 'Tes cartes, tes roues et tes réglages sont gardés.' }),
      h('div', { class: 'stack' },
        h('button', { type: 'button', class: 'btn primary', id: 'up-now', onclick: () => { U.closeSheet(true); installUpdate(); } }, 'Installer'),
        h('button', { type: 'button', class: 'btn', id: 'up-later', onclick: () => { upPrefs().later = f.version; app.savePrefs(); U.closeSheet(); } }, 'Plus tard'))],
    { label: 'Mise à jour d\'Omni' });
  }
  views.pc = page => {
    page.append(header('Mon PC', S.prefs.syncedAt ? 'Dernier échange : ' + U.when(S.prefs.syncedAt).toLowerCase() : 'Jamais échangé', { back: stack.length > 0 }));
    const step = (n, text) => h('div', { class: 'step' }, h('i', { text: String(n) }), h('span', { text }));
    const n = S.cards.pending.length, wheels = P.wheelList(wheelData(), S.prefs.roue, makeId).list.length;
    page.append(
      h('div', { class: 'stack' },
        step(1, 'Sur le PC, dans Omni : Options > Sauvegardes et données > « Connecter mon téléphone… ».'),
        step(2, 'Le téléphone est relié à la même box que le PC.'),
        step(3, 'Scanne le code affiché.'),
        h('button', { type: 'button', class: 'btn primary', id: 'scan', onclick: scan }, 'Scanner le QR code'),
        h('button', { type: 'button', class: 'btn', onclick: () => $('pick-image').click() }, 'Lire une photo du QR code')),
      h('div', { class: 'box' }, h('b', { text: 'Un seul geste, dans les deux sens' }),
        h('p', { text: 'Le téléphone reçoit ta liste, tes catégories et tes roues. Les cartes du téléphone et du PC s\'additionnent : aucune n\'est effacée. Le PC reçoit aussi tes roues, créées ou modifiées, sans doublons. Aucun compte ni mot de passe ne circule.' }),
        n ? h('p', { class: 'todo', text: U.plural(n, 'booster à envoyer au PC', 'boosters à envoyer au PC') + '.' }) : null),
      h('h2', { text: 'Un autre appareil Android' }),
      h('div', { class: 'stack', style: 'padding-top:0' },
        h('button', { type: 'button', class: 'btn', id: 'host-show', onclick: showQr }, 'Montrer un QR code à l\'autre appareil')),
      h('p', { class: 'note', text: 'Il le scanne avec « Scanner le QR code » : cartes, roues, lectures, livres cochés et liste de jeux passent entre les deux.' }),
      h('h2', { text: 'Choix de mes PC' }),
      choicesList(),
      h('h2', { text: 'Sans Wi-Fi commun' }),
      h('div', { class: 'stack', style: 'padding-top:0' },
        h('button', { type: 'button', class: 'btn', onclick: () => $('pick-file').click() }, 'Ouvrir le fichier du PC'),
        h('button', { type: 'button', class: 'btn', id: 'export-cards', disabled: !n && !wheels && !Object.keys(S.cards.cards.cards).length, onclick: exportCards }, 'Enregistrer mes cartes et roues dans un fichier')),
      h('h2', { text: 'Mise à jour d\'Omni' }),
      updateBox(),
      h('p', { class: 'note', style: 'margin-top:18px', text: 'Omni pour Android ' + VERSION + ' · logiciel libre (GPL-3.0)' }));
  };

  // ---------- démarrage ----------
  app.scan = scan;
  window.matchMedia('(min-width: 1040px)').addEventListener('change', paintSide);
  tab('jeux');
  setTimeout(startupUpdate, 2500);
})();
