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
    if (b.opened >= b.max) parts.push(t('Reviens demain : la limite du jour est atteinte.'));
    else if (b.nextAt) parts.push(t('Prochain booster dans {n} min.', { n: Math.max(1, Math.ceil((b.nextAt - now) / 60000)) }));
    return parts.join(' · ');
  }

  // Le bouton « Ouvrir un booster » de la collection, avec son décompte.
  function boosterBlock(first, empty) {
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

  // Une carte d'une rareté donnée (le même dessin dans la pochette et en grand).
  function face(slot, id, count) {
    const { h } = A();
    const rar = R().get(id);
    return h('span', { class: 'omc-tc rar-' + rar.id + (R().fullArt(rar.id) ? ' full' : '') },
      h('span', { class: 'omc-art' }, picture(slot)),
      h('span', { class: 'omc-name', 'data-notr': '' }, h('span', null, slot.title)),
      h('span', { class: 'omc-line', 'data-notr': '' }, slot.launchers.join(' · ')),
      h('span', { class: 'omc-rar' }, h('i', { 'aria-hidden': 'true' }, rar.mark + ' '), h('span', null, rar.name)),
      R().index(rar.id) >= R().index('holo') ? h('span', { class: 'omc-holo', 'aria-hidden': 'true' }) : null,
      rar.id === 'omni' ? h('span', { class: 'omc-orbit', 'aria-hidden': 'true' }, mark(), h('i')) : null,
      count > 1 ? h('span', { class: 'omc-count', 'data-notr': '' }, '×' + count) : null);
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
      big.replaceChildren(face(slot, id, 0));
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

  // L'onglet de « Pour toi » (même principe que les autres : prépare, puis dessine).
  async function tab(box) {
    const { h, call, segmented, I18N } = A();
    const r = await call('cardsView');
    const slots = (r && r.slots) || [];
    return () => {
      const got = slots.filter(s => s.owned);
      const head = h('section', { class: 'panel', id: 'omc-head' },
        h('h2', { class: 'display' }, 'Collection de cartes'),
        h('p', { class: 'status-line', id: 'omc-total', 'data-notr': '' }, I18N.t('Jeux avec une carte : {n} sur {t} · Boosters ouverts : {b}', { n: got.length, t: slots.length, b: (r && r.packs) || 0 })),
        h('div', { class: 'omc-stats' }, R().LIST.map(x => h('span', { class: 'omc-stat rar-' + x.id },
          h('i', { 'aria-hidden': 'true' }, x.mark + ' '), h('span', null, x.name), ' ', h('b', { 'data-notr': '' }, String(got.filter(s => s.best === x.id).length))))),
        boosterBlock(r && r.booster, !slots.some(s => s.inLibrary)),
        h('p', { class: 'note' }, 'Un booster arrive toutes les heures (8 en réserve au plus) et tu peux en ouvrir 8 par jour. Ses 10 jeux rejoignent ta collection, avec au moins une carte « Holo ».'));
      const sheets = h('div', { class: 'omc-sheets', id: 'omc-sheets' });
      const binder = h('div', { class: 'omc-binder', id: 'omc-binder' }, sheets);
      const label = h('span', { class: 'omc-where', id: 'omc-where', 'aria-live': 'polite', 'data-notr': '' });
      const nav = (id, sign, name, to) => h('button', { type: 'button', class: 'btn omc-turn', id, 'aria-label': name, title: name, onclick: () => turn(to) }, h('span', { 'aria-hidden': 'true', 'data-notr': '' }, sign));
      const first = nav('omc-first', '«', 'Première page', 'first'), prev = nav('omc-prev', '‹', 'Page précédente', 'prev');
      const next = nav('omc-next', '›', 'Page suivante', 'next'), last = nav('omc-last', '»', 'Dernière page', 'last');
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
        label.textContent = at.last > at.first ? I18N.t('Pages {a}–{b} sur {t}', { a: at.first + 1, b: at.last + 1, t: at.total }) : I18N.t('Page {a} sur {t}', { a: at.first + 1, t: at.total });
        // « aria-disabled » et non « disabled » : à la manette, le curseur doit rester sur le bouton arrivé au bout.
        for (const b of [first, prev]) b.setAttribute('aria-disabled', at.first === 0 ? 'true' : 'false');
        for (const b of [next, last]) b.setAttribute('aria-disabled', at.first >= at.end ? 'true' : 'false');
        binder.hidden = pager.hidden = list.length === 0;
        empty.hidden = list.length > 0;
        empty.textContent = I18N.t(!slots.length ? 'Ta bibliothèque est vide pour le moment.' : 'Aucune carte pour le moment.');
      };
      function turn(to) {
        const before = page;
        const total = select(slots.slice(), filter, sort, R().index).length;
        const at = spreadOf(total, to === 'first' ? 0 : to === 'last' ? Infinity : page + (to === 'next' ? spread : -spread), spread);
        if (at.first === before) return;
        page = at.first;
        paint();
        sheets.classList.remove('turn-next', 'turn-prev');
        void sheets.offsetWidth;   // relance l'animation de la page qui tourne
        sheets.classList.add(page > before ? 'turn-next' : 'turn-prev');
      }
      binder.addEventListener('keydown', e => {
        if (e.key !== 'PageDown' && e.key !== 'PageUp') return;
        e.preventDefault();
        turn(e.key === 'PageDown' ? 'next' : 'prev');
        const card = sheets.querySelector('button.omc-pocket');
        if (card) card.focus();
      });
      box.replaceChildren(head,
        h('div', { class: 'row omc-tools' },
          segmented('omc-filter', FILTERS, filter, v => { filter = v; page = 0; paint(); }, 'Afficher'),
          segmented('omc-sort', SORTS, sort, v => { sort = v; page = 0; paint(); }, 'Trier par')),
        binder, pager, empty);
      paint();
      if (window.OmniRoueHost && window.OmniRoueHost.cameBack()) setTimeout(() => { const b = document.getElementById('omc-booster'); if (b) b.focus(); }, 150);
      if (watcher) watcher.disconnect();
      if (typeof ResizeObserver === 'function') {
        watcher = new ResizeObserver(() => { if (binder.clientWidth && wanted() !== spread) paint(); });
        watcher.observe(binder);
      }
    };
  }

  return { select, spreadOf, twoPages, boosterText, tab, FILTERS, SORTS, PER_PAGE };
});
