/* Omni 2.1.1 (demandé) : les affichages du bureau dans le mode console : trois tailles de jaquettes, Panorama, Liste, Détail.
   Tout se choisit et se parcourt à la manette : chaque ligne est un bouton, comme chaque en-tête qui trie.
   Le choix du mode console est à part (réglage « consoleView ») : le bureau garde le sien. */
'use strict';
(function () {
  const A = () => window.LudoApp;
  const MODES = [
    ['petites', 'Petites jaquettes'], ['moyennes', 'Jaquettes moyennes'], ['grandes', 'Grandes jaquettes'],
    ['panorama', 'Panorama'], ['liste', 'Liste'], ['detail', 'Détail']
  ];
  const current = () => { const v = A().S.settings && A().S.settings.consoleView; return MODES.some(m => m[0] === v) ? v : 'moyennes'; };
  const label = id => (MODES.find(m => m[0] === (id || current())) || MODES[1])[1];
  const isRows = () => ['panorama', 'liste', 'detail'].includes(current());

  function choose(id) {
    if (!MODES.some(m => m[0] === id) || id === current()) return false;
    A().S.settings.consoleView = id;
    A().call('saveSettings', { consoleView: id });
    return true;
  }

  const facts = g => {
    const { F, fmtHours, ago } = A();
    const hours = F.gameHours(g);
    const last = F.lastPlayedAt(g);
    return { hours: hours > 0 ? fmtHours(hours) : 'Jamais joué', last: last ? ago(last) || '—' : '—' };
  };

  // Une ligne : « Liste », « Détail » et la liste de gauche de « Panorama ». Elle garde la classe « c-tile » : la manette, le retour
  // d'une fiche, le saut par lettre et les pages LT / RT la traitent comme une jaquette.
  function row(g, ctx, mode) {
    const { h, F, coverNode, tableInfo, icon } = A();
    const launchers = F.launchersOf(g);
    const installed = F.isInstalled(g);
    const upd = installed && F.updateAvailable(g);
    const f = facts(g);
    const words = h('span', { class: 'aff-words' },
      h('span', { class: 'aff-title' }, g.favorite ? h('span', { class: 'aff-star fav-mark', 'aria-hidden': 'true' }, icon('star', 18)) : null, h('span', { 'data-notr': '' }, g.title)),
      h('span', { class: 'aff-sub' }, h('span', { 'data-notr': '' }, launchers.join(' · ') + ' · '), h('span', null, upd ? 'Mise à jour disponible' : installed ? 'Installé' : 'À installer')));
    const cells = [h('span', { class: 'aff-c aff-game' }, coverNode(g, 'aff-thumb'), words)];
    if (mode === 'liste') {
      cells.push(h('span', { class: 'aff-c aff-genre' }, (g.genres || []).slice(0, 2).join(', ')), h('span', { class: 'aff-c aff-hours' }, f.hours));
    } else if (mode === 'detail') {
      const t = tableInfo(g);
      cells.push(
        h('span', { class: 'aff-c aff-hours' }, f.hours),
        h('span', { class: 'aff-c aff-last' }, f.last),
        h('span', { class: 'aff-c aff-size', 'data-size-for': g.id }, t.size),
        h('span', { class: 'aff-c aff-ach' }, t.ach ? t.ach.done + ' / ' + t.ach.all : '—'),
        h('span', { class: 'aff-c aff-genre' }, (g.genres || []).slice(0, 2).join(', ') || '—'),
        h('span', { class: 'aff-c aff-year' }, t.year || '—'));
    }
    return h('button', {
      type: 'button', class: 'c-tile aff-row aff-' + mode, 'data-id': g.id,
      onfocus: () => { ctx.onFocus(g); if (mode === 'panorama') show(g, ctx); },
      onclick: () => ctx.open(g.id)
    }, cells);
  }

  const item = (g, ctx) => (isRows() ? row(g, ctx, current()) : ctx.tile(g));

  // Les titres des colonnes de « Détail » : ceux qui savent trier sont des boutons.
  const COLUMNS = [['Jeu', 'aff-game', ['az']], ['Temps de jeu', 'aff-hours', ['long']], ['Dernière partie', 'aff-last', ['played']],
    ['Taille sur disque', 'aff-size', []], ['Succès', 'aff-ach', []], ['Genre', 'aff-genre', []], ['Sortie', 'aff-year', ['release', 'releaseasc']]];
  function head(ctx) {
    const { h } = A();
    return h('div', { class: 'aff-head', id: 'aff-head' }, COLUMNS.map(([name, cls, sorts]) => {
      if (!sorts.length || !ctx.sort) return h('span', { class: 'aff-c ' + cls }, name);
      const on = sorts.includes(ctx.sort());
      return h('button', {
        type: 'button', class: 'aff-c aff-sort ' + cls, 'data-sort': sorts[0], 'aria-pressed': on ? 'true' : 'false',
        onclick: () => { ctx.chooseSort(sorts.length > 1 && ctx.sort() === sorts[0] ? sorts[1] : sorts[0]); const b = document.querySelector('.aff-sort[data-sort="' + sorts[0] + '"]'); if (b) b.focus(); }
      }, name);
    }));
  }

  // Le panneau de droite de « Panorama » : le jeu sur lequel on est.
  function show(g, ctx) {
    const side = document.getElementById('aff-side');
    if (!side || side.dataset.id === g.id) return;
    side.dataset.id = g.id;
    const { h, F, coverNode, clear, playChoice, icon } = A();
    clear(side);
    const art = g.meta && typeof g.meta.header === 'string' && /^https:\/\//.test(g.meta.header) ? g.meta.header : '';
    const choice = playChoice(g);
    const f = facts(g);
    const picture = art ? h('img', { class: 'aff-art', src: art, alt: '', onerror: e => e.target.replaceWith(coverNode(g, 'aff-cover', true)) }) : coverNode(g, 'aff-cover', true);
    const can = choice && (choice.mode === 'play' || choice.mode === 'install');
    side.append(picture,
      h('h2', { class: 'display', 'data-notr': '' }, g.title),
      h('p', { class: 'aff-facts' },
        h('span', { 'data-notr': '' }, F.launchersOf(g).join(' · ')),
        h('span', null, F.isInstalled(g) ? 'Installé' : 'À installer'),
        h('span', null, f.hours),
        F.lastPlayedAt(g) ? h('span', { 'data-notr': '' }, f.last) : null),
      h('p', { class: 'aff-about', 'data-notr': g.description ? '' : null }, g.description || 'Pas de description pour l\'instant.'),
      h('div', { class: 'aff-actions' },
        can ? h('button', { type: 'button', class: 'btn primary', id: 'aff-play', onclick: () => ctx.launch(g, choice) }, icon(choice.mode === 'play' ? 'play' : 'down', 22), h('span', null, choice.mode === 'play' ? 'Jouer' : 'Installer')) : null,
        h('button', { type: 'button', class: 'btn', id: 'aff-open', onclick: () => ctx.open(g.id) }, 'Fiche du jeu')));
  }

  // La grille et, pour Panorama, son panneau : rend { grid, node } (« grid » reçoit la suite au défilement, « node » se pose dans la page).
  function layout(shown, ctx) {
    const { h } = A();
    const mode = current();
    const grid = h('div', { class: 'c-grid aff-grid-' + mode, id: 'c-grid', 'data-dens': mode }, mode === 'detail' ? head(ctx) : null, shown.map(g => item(g, ctx)));
    if (mode !== 'panorama') return { grid, node: grid };
    const side = h('aside', { class: 'aff-side', id: 'aff-side', 'aria-label': 'Fiche rapide du jeu' });
    const node = h('div', { class: 'aff-pano' }, grid, side);
    // le panneau montre le premier jeu avant qu'on bouge
    setTimeout(() => { const first = shown.find(g => g.id === ctx.last()) || shown[0]; if (first && side.isConnected) show(first, ctx); }, 0);
    return { grid, node };
  }

  // Après le dessin : « Détail » demande la taille des jeux installés qui ne la donnent pas.
  function after(list) { if (current() === 'detail' && A().wantSizes) A().wantSizes(list.slice(0, 60)); }

  window.OmniAffichage = { MODES, current, label, choose, isRows, item, layout, after };
})();
