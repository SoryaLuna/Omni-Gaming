// 1.4.4 (demandé, préparation de la 2.0) : le mode bureau a un nouveau menu et une page « Accueil ».
// Les anciens onglets de « Pour toi » sont rangés là où on les cherche : Statistiques et Captures dans « Jeux »,
// la collection de cartes dans « Cartes », les notifications sous la cloche. Le mode console n'est pas touché.
(function () {
  'use strict';
  const A = () => window.LudoApp;

  // ---------- Rubriques d'une même page (Jeux, Roue) ----------
  const SECTIONS = {
    jeux: ['Jeux', [['library', 'Bibliothèque'], ['stats', 'Statistiques'], ['shots', 'Captures']]],
    roue: ['Roue', [['roue', 'La roue'], ['what', 'Aide-moi à choisir']]]
  };
  // 1.4.6 (demandé) : sur « Jeux », plus de titre : les onglets sont à la même place sur les trois vues, en haut à gauche.
  // Dans la bibliothèque, ils sont sur la ligne de la recherche, pour que tout remonte d'une ligne.
  function sectionTabs(group, current) {
    const [title, tabs] = SECTIONS[group];
    const { segmented, showView } = A();
    return segmented('dz-tabs', tabs, current, v => { if (v !== current) showView(v); }, title);
  }
  function sectionHead(group, current) {
    const { h } = A();
    const [title] = SECTIONS[group];
    return h('div', { class: 'dz-head dz-' + group, id: 'dz-head' },
      h('h1', { class: group === 'jeux' ? 'sr-only' : 'display dz-title' }, title),
      group === 'jeux' ? sectionTabs(group, current) : h('div', { class: 'dz-right' }, sectionTabs(group, current)));
  }
  function libActions() {
    const { h, icon, openAddModal, doSync } = A();
    return [
      h('button', { type: 'button', class: 'btn dz-add', id: 'btn-lib-add', onclick: openAddModal }, icon('plus', 18), 'Ajouter'),
      h('button', {
        type: 'button', id: 'btn-lib-sync', class: 'btn dz-add',
        title: 'Relit tous tes launchers (jeux installés et jeux possédés) puis met la bibliothèque à jour',
        onclick: doSync
      }, icon('sync', 18), h('span', null, 'Synchroniser'))
    ];
  }

  // Une rubrique dessinée par extras.js (statistiques, captures, cartes…), avec son titre.
  function fill(box, id) {
    box.replaceChildren(A().h('p', { class: 'note' }, 'Chargement…'));
    if (window.OmniExtras) window.OmniExtras.renderSection(id, box);
  }
  function statsPage(main, view) {
    const box = A().h('div', { class: 'fy-body' });
    main.appendChild(sectionHead('jeux', view));
    main.appendChild(box);
    fill(box, view);
  }
  function cardsPage(main) {
    const { h } = A();
    const box = h('div', { class: 'fy-body' });
    main.appendChild(h('header', { class: 'page-head omc-title' }, h('div', null, h('h1', { class: 'display' }, 'Cartes'), h('span', { class: 'dz-count', id: 'dz-count' }))));
    main.appendChild(box);
    fill(box, 'cards');
  }

  // ---------- Notifications : un panneau sous la cloche ----------
  function openNotifs() {
    const { h, openModal } = A();
    if (document.querySelector('#modal-root .modal')) return;
    const box = h('div', { class: 'fy-body', id: 'notif-body' });
    const m = openModal({ title: 'Notifications', body: box });
    box._close = m.close;   // 1.4.5 : « Voir » ferme le panneau avant d'ouvrir la page
    m.modal.classList.add('notif-pop');
    m.modal.parentNode.classList.add('notif-overlay');
    fill(box, 'notifs');
  }

  // ---------- Recherche, depuis n'importe quelle page ----------
  function openSearch() {
    const { S, $, showView } = A();
    if (S.view !== 'library') showView('library', { silent: true });
    const q = $('#q');
    if (q && !q.closest('[hidden]')) { q.focus(); q.select(); }
  }

  // ---------- Accueil ----------
  const isUrl = u => typeof u === 'string' && /^https:\/\/[^\s"'()\\]+$/.test(u);
  const ownGames = () => A().S.games.filter(g => !A().F.isSoftware(g));
  const byLastPlayed = list => list.filter(g => A().F.lastPlayedAt(g)).sort((a, b) => String(A().F.lastPlayedAt(b)).localeCompare(String(A().F.lastPlayedAt(a))));

  function playButton(g) {
    const { h, icon, playChoice, doLaunch } = A();
    const c = playChoice(g);
    if (!c) return null;
    return h('button', { type: 'button', class: 'btn primary acc-play', id: 'acc-play', title: c.label, onclick: () => doLaunch(g, c.index, c.mode) },
      icon('play', 18), c.mode === 'install' ? 'Installer' : 'Jouer');
  }

  // Le grand cadre de gauche : la dernière partie, sinon un jeu à commencer.
  // 2.1.1 (demandé) : « Synchroniser » sur l'accueil, avec la date de la dernière synchronisation.
  function syncWhen() {
    const { S, I18N } = A();
    const t = Date.parse(S.lastSyncAt || (S.settings && S.settings.syncReport && S.settings.syncReport.at) || '');
    if (!Number.isFinite(t)) return I18N.t('Jamais synchronisé');
    const min = Math.floor((Date.now() - t) / 60000);
    if (min < 1) return I18N.t('Synchronisé à l\'instant');
    if (min < 60) return I18N.t('Synchronisé il y a {n} min', { n: min });
    if (min < 48 * 60) return I18N.t('Synchronisé il y a {n} h', { n: Math.floor(min / 60) });
    return I18N.t('Synchronisé le {d}', { d: new Date(t).toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long' }) });
  }
  function paintSync() {
    const box = document.getElementById('acc-sync-box');
    if (!box) return;
    const { S, I18N } = A();
    const busy = S.busy === 'sync';
    box.querySelector('.acc-sync-when').textContent = busy ? I18N.t('Synchronisation…') : syncWhen();
    const b = box.querySelector('button');
    b.disabled = busy;
    b.classList.toggle('turning', busy);
  }
  function syncBox() {
    const { h, icon, doSync } = A();
    return h('div', { class: 'acc-sync', id: 'acc-sync-box' },
      h('span', { class: 'acc-sync-when', 'data-notr': '', 'aria-live': 'polite' }, syncWhen()),
      h('button', { type: 'button', class: 'btn small', id: 'acc-sync-now', onclick: () => { const done = doSync(); paintSync(); Promise.resolve(done).then(paintSync, paintSync); } }, icon('sync', 16), 'Synchroniser'));
  }
  window.addEventListener('omni-synced', () => paintSync());
  setInterval(paintSync, 30000);

  function hero(last) {
    const { h, icon, F, I18N, ago, fmtHours, openGame, showView, coverNode } = A();
    const games = ownGames();
    const g = last || games.find(x => x.favorite && F.isInstalled(x)) || games.find(F.isInstalled) || games[0];
    if (!g) return null;
    const hours = F.gameHours(g);
    const art = [g.meta && g.meta.header, g.cover].find(isUrl);
    const facts = [];
    if (last) facts.push(I18N.t('Dernière partie {w}', { w: I18N.tr(ago(F.lastPlayedAt(g)) || '') }));
    if (hours > 0) facts.push(I18N.t('{h} de jeu', { h: fmtHours(hours) }));
    const surprise = () => {
      const pool = games.filter(x => x.id !== g.id && F.isInstalled(x));
      const from = pool.length ? pool : games.filter(x => x.id !== g.id);
      if (from.length) openGame(from[Math.floor(Math.random() * from.length)].id);
    };
    return h('section', { class: 'acc-hero', id: 'acc-hero', 'aria-label': last ? 'Reprendre' : 'Commencer' },
      art ? h('div', { class: 'acc-art', 'aria-hidden': 'true', style: 'background-image:url("' + art + '")' }) : null,
      syncBox(),
      coverNode(g, 'acc-cover', true),
      h('div', { class: 'acc-info' },
        h('span', { class: 'acc-kicker' }, last ? 'Reprendre' : 'Commencer'),
        h('h2', { class: 'display acc-name', 'data-notr': '' }, g.title),
        facts.length ? h('p', { class: 'acc-facts', 'data-notr': '' }, facts.join(' · ')) : null,
        h('div', { class: 'acc-actions' },
          playButton(g),
          h('button', { type: 'button', class: 'btn', id: 'acc-open', onclick: () => openGame(g.id) }, 'Fiche du jeu'),
          games.length > 1 ? h('button', { type: 'button', class: 'btn', id: 'acc-surprise', title: 'Ouvre la fiche d\'un jeu installé, au hasard', onclick: surprise }, icon('dice', 18), 'Surprends-moi') : null,
          h('button', { type: 'button', class: 'btn', id: 'acc-choose', onclick: () => showView('what') }, 'À quoi jouer ?'))));
  }

  // « Regarder, écouter » : les plateformes choisies pour l'accueil, dans « Multimédia ».
  function paintMedia(card) {
    const { h, clear, icon, showView } = A();
    const M = window.OmniMedia;
    if (!M) return;
    const st = M.state();
    clear(card);
    card.appendChild(h('div', { class: 'acc-card-head' }, h('h2', null, 'Regarder, écouter'),
      h('button', { type: 'button', class: 'link-btn', id: 'acc-media-all', onclick: () => showView('media') }, 'Tout voir')));
    if (!st) { card.appendChild(h('p', { class: 'status-line' }, 'Chargement…')); return; }
    const list = st.setup ? st.sites.filter(s => !s.hidden && s.home !== false).slice(0, 8) : [];
    if (!list.length) {
      card.appendChild(h('button', { type: 'button', class: 'btn', id: 'acc-media-setup', onclick: () => showView('media') }, icon('tv', 18), 'Choisir mes plateformes'));
      return;
    }
    card.appendChild(h('div', { class: 'acc-tiles' }, list.map(s => h('button', {
      type: 'button', class: 'acc-tile', 'data-media': s.id, title: s.name, 'aria-label': s.name, onclick: () => M.open(s.id)
    }, M.logo(s, 'acc-logo') || h('span', { class: 'acc-logo text', 'data-notr': s.custom ? '' : null }, s.name)))));
  }

  function paintDownload() {
    const { $, h, clear, showView, dlActiveRows } = A();
    const card = $('#acc-dl');
    if (!card) return;
    const rows = dlActiveRows();
    card.hidden = !rows.length;
    clear(card);
    if (!rows.length) return;
    const it = rows[0];
    const pct = typeof it.percent === 'number' ? Math.max(0, Math.min(100, Math.round(it.percent))) : null;
    card.appendChild(h('div', { class: 'acc-card-head' }, h('h2', null, 'Téléchargement'),
      h('button', { type: 'button', class: 'link-btn', id: 'acc-dl-go', onclick: () => showView('downloads') }, 'Voir')));
    card.appendChild(h('p', { class: 'acc-dl-name', 'data-notr': '' }, it.title + (rows.length > 1 ? ' (+' + (rows.length - 1) + ')' : '')));
    if (pct !== null) card.appendChild(h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', { style: 'width:' + pct + '%' })));
  }

  // 1.4.6 (demandé) : l'accueil prend toute la largeur. Plus l'écran est large, plus il y a de jeux par rangée
  // (21/9, 32/9…) ; en 4K, « Joués récemment » et « Installés sur ce PC » ont chacun deux rangées.
  // « below » : la place qui reste sous le grand bandeau. En 4K, les jaquettes rapetissent un peu pour que
  // les quatre rangées tiennent à l'écran (sans descendre sous 150 px de large).
  function gridPlan(width, below) {
    const d = window.devicePixelRatio || 1;
    const rows = window.innerWidth * d >= 3200 && window.innerHeight * d >= 1800 ? 2 : 1;
    if (window.innerWidth <= 1180) return { cols: 5, rows };
    let card = Math.min(260, Math.max(170, window.innerHeight * 0.15));
    if (rows > 1 && below) {
      const oneRow = (below - 2 * 48 - 5 * 14) / (rows * 2);
      card = Math.max(150, Math.min(card, (oneRow - 30) / 1.5));
    }
    return { cols: Math.max(7, Math.floor(((width || window.innerWidth) + 14) / (card + 14))), rows };
  }
  function spaceBelow(page) {
    const top = page.querySelector(':scope > .acc-top');
    return top ? window.innerHeight - top.getBoundingClientRect().bottom - (window.scrollY || 0) - 30 : 0;
  }

  function gameGrid(list, plan) {
    const { h, coverNode, openGame } = A();
    return h('div', { class: 'acc-games', style: '--acc-cols:' + plan.cols }, list.map(g => h('button', { type: 'button', class: 'acc-game', 'data-game': g.id, title: g.title, onclick: () => openGame(g.id) },
      coverNode(g, 'acc-thumb', true), h('span', { 'data-notr': '' }, g.title))));
  }

  function row(played, list, plan) {
    const { h, icon, showView } = A();
    if (!list.length) return null;
    return h('section', { class: 'acc-row', id: 'acc-row' },
      h('div', { class: 'acc-card-head' }, h('h2', null, played.length ? 'Joués récemment' : 'Installés sur ce PC'),
        h('button', { type: 'button', class: 'link-btn', id: 'acc-all', onclick: () => showView('library') }, icon('grid', 16), 'Tous mes jeux')),
      gameGrid(list, plan));
  }

  // Sous la première rangée (demandé) : les autres jeux installés, s'il en reste.
  function installedRow(shown, titled, plan) {
    const { h, F } = A();
    const seen = new Set(shown.map(g => g.id));
    const last = g => String(F.lastPlayedAt(g) || '');
    const list = ownGames().filter(g => F.isInstalled(g) && !seen.has(g.id))
      .sort((a, b) => last(b).localeCompare(last(a)) || String(a.title).localeCompare(String(b.title))).slice(0, plan.cols * plan.rows);
    if (!list.length) return null;
    return h('section', { class: 'acc-row', id: 'acc-row2', 'aria-label': 'Installés sur ce PC' },
      titled ? h('div', { class: 'acc-card-head' }, h('h2', null, 'Installés sur ce PC')) : null,
      gameGrid(list, plan));
  }

  function paintRows(page, played) {
    const plan = gridPlan(page.clientWidth, spaceBelow(page));
    page.dataset.grid = plan.cols + 'x' + plan.rows;
    for (const old of page.querySelectorAll(':scope > .acc-row')) old.remove();
    const shown = (played.length ? played : ownGames().filter(A().F.isInstalled)).slice(0, plan.cols * plan.rows);
    const recent = row(played, shown, plan);
    if (recent) page.appendChild(recent);
    const more = installedRow(shown, played.length > 0, plan);
    if (more) page.appendChild(more);
  }

  // La fenêtre change de taille (ou change d'écran) : les rangées sont refaites si le nombre de cases change.
  let resizeLater = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeLater);
    resizeLater = setTimeout(() => {
      const page = document.getElementById('accueil');
      if (!page || !page.dataset.grid) return;
      const plan = gridPlan(page.clientWidth, spaceBelow(page));
      if (page.dataset.grid !== plan.cols + 'x' + plan.rows) paintRows(page, byLastPlayed(ownGames()));
    }, 150);
  });

  // « Lecture » : la dernière lecture en cours.
  function paintReading(card, data) {
    const { h, clear, showView, call, icon } = A();
    clear(card);
    card.appendChild(h('div', { class: 'acc-card-head' }, h('h2', null, 'Lecture'),
      h('button', { type: 'button', class: 'link-btn', id: 'acc-read-all', onclick: () => showView('lecture') }, 'Tout voir')));
    if (!data) { card.appendChild(h('p', { class: 'status-line' }, 'Chargement…')); return; }
    const last = data.last;
    if (!last) {
      card.appendChild(h('button', { type: 'button', class: 'btn', id: 'acc-read-start', onclick: () => showView('lecture') },
        icon('book', 18), data.total ? 'Ouvrir ma bibliothèque' : 'Commencer à lire'));
      return;
    }
    card.appendChild(h('div', { class: 'acc-read' },
      h('span', { class: 'acc-read-cover', 'aria-hidden': 'true' }, last.cover ? h('img', { src: last.cover, alt: '' }) : icon('book', 22)),
      h('div', { class: 'acc-read-words' }, h('strong', { 'data-notr': '' }, last.title), h('span', null, last.detail)),
      h('button', { type: 'button', class: 'btn primary', id: 'acc-read-go', onclick: () => { showView('lecture'); call('lectureOpen', last.id); } }, 'Lire')));
  }

  function emptyHome() {
    const { h, showView, doSync, openAddModal, goAccounts } = A();
    return h('div', { class: 'empty' },
      h('h2', { class: 'display' }, 'Bienvenue dans Omni'),
      h('p', null, 'Ta bibliothèque est vide pour le moment. Relie tes comptes ou détecte les jeux installés.'),
      h('div', { class: 'row', style: 'justify-content:center' },
        h('button', { type: 'button', class: 'btn primary', id: 'acc-conn', onclick: goAccounts }, 'Me connecter (Steam, Epic…)'),
        h('button', { type: 'button', class: 'btn', id: 'acc-sync', onclick: async () => { await doSync(); if (A().S.view === 'accueil') showView('accueil', { silent: true }); } }, 'Détecter les jeux installés'),
        h('button', { type: 'button', class: 'btn', id: 'acc-add', onclick: openAddModal }, 'Ajouter un jeu')));
  }

  function home(main) {
    const { h } = A();
    main.appendChild(h('h1', { class: 'sr-only' }, 'Accueil'));
    main.appendChild(h('div', { id: 'notice-slot' }));
    const page = h('div', { class: 'accueil', id: 'accueil' });
    main.appendChild(page);
    if (!ownGames().length) { page.appendChild(emptyHome()); return; }
    const played = byLastPlayed(ownGames());
    const media = h('section', { class: 'acc-card', id: 'acc-media' });
    const dl = h('section', { class: 'acc-card', id: 'acc-dl', hidden: true });
    const reading = h('section', { class: 'acc-card', id: 'acc-reading' });
    page.appendChild(h('div', { class: 'acc-top' }, hero(played[0] || null), h('div', { class: 'acc-side' }, media, reading, dl)));
    paintRows(page, played);
    paintReading(reading, null);
    A().call('lectureLatest').then(data => { if (reading.isConnected) paintReading(reading, data && data.ok ? data : { total: 0, last: null }); });
    paintMedia(media);
    paintDownload();
    if (window.OmniMedia) window.OmniMedia.load().then(() => { if (media.isConnected) paintMedia(media); }).catch(() => {});
  }

  // Les logos des plateformes arrivent après la page.
  document.addEventListener('omni-media-icons', () => {
    const card = document.getElementById('acc-media');
    if (card) paintMedia(card);
  });

  // ---------- « Lecture » (1.4.5) : la page est posée par le programme sur ce cadre ----------
  let covered = false;
  const overlayOpen = () => !!document.querySelector('#modal-root .modal') || !!document.getElementById('theme-pop');
  // Les couleurs, la police et la langue d'Omni, pour que la page Lecture lui ressemble.
  function lectureLook() {
    const css = getComputedStyle(document.documentElement);
    const vars = {};
    for (const k of ['--bg', '--surface', '--surface2', '--border', '--text', '--text2', '--accent', '--on-accent', '--accent-text', '--accent-soft', '--sel', '--danger']) vars[k] = css.getPropertyValue(k).trim();
    const tv = !!A().S.console;
    return { vars, lang: window.OmniI18n ? window.OmniI18n.lang() : 'fr', font: getComputedStyle(document.body).fontFamily,
      console: tv, keys: tv && window.OmniConsole && window.OmniConsole.keyLabels ? window.OmniConsole.keyLabels() : null };
  }
  function frameRect() {
    const frame = document.getElementById('lecture-frame');
    if (!frame) return null;
    const r = frame.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
  }
  function lectureRefresh() {
    const r = frameRect();
    if (!r) return;
    covered = overlayOpen();
    A().call('lectureShow', r, lectureLook()).then(() => A().call('lectureCover', covered));
  }
  function lectureCover(on) {
    if (A().S.view !== 'lecture' || !!on === covered) return;
    covered = !!on;
    A().call('lectureCover', covered);
  }
  function lecturePage(main) {
    const { h, call, onLeavePage } = A();
    const frame = h('div', { id: 'lecture-frame' }, h('p', { class: 'status-line' }, 'Ouverture de la Lecture…'));
    main.appendChild(frame);
    window.scrollTo(0, 0);
    let asked = 0;
    const later = f => { cancelAnimationFrame(asked); asked = requestAnimationFrame(f); };
    const move = () => { const r = frameRect(); if (r && frame.isConnected) call('lectureBounds', r); };
    const sizes = new ResizeObserver(() => later(move));
    sizes.observe(frame);
    // thème, police ou accessibilité changés : la page Lecture suit
    const colors = new MutationObserver(() => later(lectureRefresh));
    colors.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme', 'lang'] });
    requestAnimationFrame(() => { if (frame.isConnected) lectureRefresh(); });
    onLeavePage(() => {
      cancelAnimationFrame(asked);
      sizes.disconnect();
      colors.disconnect();
      covered = false;
      // La page Lecture redessinée (langue, actualisation) reste ouverte : on ne la retire que si l'on va vraiment ailleurs.
      setTimeout(() => { if (A().S.view !== 'lecture' || A().S.console) call('lectureHide'); }, 0);
    });
  }
  if (window.api && window.api.onLecture) window.api.onLecture(ev => {
    if (!ev || !window.LudoApp) return;
    if (ev.type === 'nav' && ev.view === 'media') A().showView('media');
    else if (ev.type === 'phone') A().openPhoneModal();
  });

  window.OmniBureau = { home, paintDownload, statsPage, cardsPage, sectionHead, sectionTabs, libActions, openNotifs, openSearch, lecturePage, lectureCover };
})();
