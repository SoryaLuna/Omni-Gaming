'use strict';
// 1.1.3 : compléments de la fiche d'un jeu (bureau et console) : mon suivi, jaquette, actualités, compatibilité Linux, options de lancement.
// Chargé après app.js ; utilise ses outils par window.LudoApp. Les textes venus d'Internet sont marqués data-notr (jamais traduits).
(function () {
  const STATUS = [['todo', 'À jouer'], ['playing', 'En cours'], ['done', 'Terminé'], ['dropped', 'Abandonné']];
  const TIER = { platinum: 'Platine', gold: 'Or', silver: 'Argent', bronze: 'Bronze', borked: 'Ne marche pas' };
  const DECK = { 1: 'Steam Deck : non pris en charge', 2: 'Steam Deck : jouable', 3: 'Steam Deck : vérifié' };
  const cache = new Map();   // id du jeu -> { value, pending }
  const A = () => window.LudoApp;

  async function setStatus(g, id) {
    const next = g.status === id ? '' : id;
    await A().call('updateGame', g.id, { status: next });
    await A().refresh();
  }

  function statusButtons(g, cls, prefix) {
    const { h } = A();
    return h('div', { class: 'chips status-chips', role: 'group', 'aria-label': 'Mon suivi' }, STATUS.map(([id, label]) => h('button', {
      type: 'button', class: cls + (g.status === id ? ' on' : ''), id: (prefix || 'st-') + id, 'aria-pressed': g.status === id ? 'true' : 'false', onclick: () => setStatus(g, id)
    }, (g.status === id ? '✓ ' : '') + label)));
  }

  async function changeCover(g, reset) {
    const { call, refresh, toast } = A();
    const r = await call(reset ? 'updateGame' : 'pickCover', g.id, reset ? { customCover: '' } : undefined);
    if (r && r.message) toast(r.message, !r.ok);
    if (r && r.ok) await refresh();
  }

  function trackPanel(g) {
    const { h } = A();
    const cover = reset => changeCover(g, reset);
    return h('div', { class: 'panel', id: 'track-panel' }, h('h2', { class: 'display' }, 'Mon suivi'),
      statusButtons(g, 'chip'),
      h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px;margin-top:10px' },
        h('button', { type: 'button', class: 'btn small', id: 'btn-cover', onclick: () => cover(false) }, 'Changer la jaquette…'),
        g.customCover ? h('button', { type: 'button', class: 'btn small', id: 'btn-cover-reset', onclick: () => cover(true) }, 'Jaquette d\'origine') : null));
  }

  // Actualités et compatibilité : demandées une fois par heure et par jeu, affichées quand la réponse arrive.
  function live(g, draw) {
    const { h } = A();
    const box = h('div', { class: 'live-box' });
    const show = () => {
      let slot = cache.get(g.id);
      if (!slot || Date.now() - slot.at > 3600000) {
        slot = { at: Date.now(), pending: A().call('gameExtras', g.id).catch(() => null) };
        cache.set(g.id, slot);
      }
      return slot.pending.then(v => { if (v && v.appid) draw(box, v, again); });
    };
    // 2.0.1 : la langue des actualités a changé : tout est relu, et la manette reste sur le bouton choisi.
    const again = lang => { cache.clear(); return show().then(() => { const b = box.querySelector('[data-news-lang="' + lang + '"]'); if (b) b.focus({ preventScroll: true }); }); };
    show();
    return box;
  }

  // 2.0.1 (demandé) : « Français » ou « English » pour les actualités de tous les jeux ; sans traduction du studio, elles restent en anglais.
  function newsLangPick(v, again) {
    const { h, call, S } = A();
    const current = v.lang === 'en' ? 'en' : 'fr';
    return h('div', { class: 'news-lang', role: 'group', 'aria-label': 'Langue des actualités' },
      [['fr', 'Français'], ['en', 'English']].map(([id, label]) => h('button', { type: 'button', class: 'btn small' + (id === current ? ' on' : ''), 'data-news-lang': id, 'data-notr': '', 'aria-pressed': id === current ? 'true' : 'false',
        onclick: () => { if (id === current) return; if (S.settings) S.settings.newsLang = id; call('saveSettings', { newsLang: id }).then(() => again(id)).catch(() => {}); } }, label)));
  }

  function compatLine(v) {
    const parts = [];
    if (v.proton) parts.push('ProtonDB : ' + (TIER[v.proton.tier] || v.proton.tier));
    if (DECK[v.deck]) parts.push(DECK[v.deck]);
    return parts;
  }

  function newsBlock(g, v, cls, again) {
    const { h, call } = A();
    const out = [];
    const compat = compatLine(v);
    if (compat.length) {
      out.push(h('div', { class: cls, id: 'compat-panel' }, h('h2', { class: 'display' }, 'Compatibilité Linux'),
        compat.map(t => h('div', { class: 'status-line' }, t)),
        h('button', { type: 'button', class: 'btn small', id: 'btn-protondb', onclick: () => call('openGameLink', g.id, 'proton') }, 'Voir les avis sur ProtonDB')));
    }
    if (v.news && v.news.length) {
      out.push(h('div', { class: cls, id: 'news-panel' }, h('div', { class: 'news-head' }, h('h2', { class: 'display' }, 'Actualités du jeu'), again ? newsLangPick(v, again) : null),
        h('ul', { class: 'news-list' }, v.news.map(n => h('li', null, h('span', { 'data-notr': '' }, n.title), h('small', { 'data-notr': '' }, n.date + (n.from ? ' · ' + n.from : ''))))),
        h('button', { type: 'button', class: 'btn small', id: 'btn-news', onclick: () => call('openGameLink', g.id, 'news') }, 'Lire sur Steam')));
    }
    return out;
  }

  // Linux : options de lancement des jeux Epic, GOG et Amazon installés (ils passent par Proton ou Wine).
  function launchPanel(g) {
    const { h, call, refresh, toast, S } = A();
    if (S.platform !== 'linux') return null;
    const index = g.sources.findIndex(s => s.installed && ['Epic', 'GOG', 'Amazon'].includes(s.launcher));
    if (index < 0) return null;
    const src = g.sources[index];
    const env = h('input', { class: 'input', id: 'lopt-env', value: src.env || '', placeholder: 'PROTON_USE_WINED3D=1', autocomplete: 'off', 'aria-label': 'Variables d\'environnement' });
    const args = h('input', { class: 'input', id: 'lopt-args', value: src.args || '', placeholder: '-windowed', autocomplete: 'off', 'aria-label': 'Arguments du jeu' });
    return h('div', { class: 'panel', id: 'launch-panel' }, h('h2', { class: 'display' }, 'Options de lancement (Linux)'),
      h('label', { class: 'note' }, 'Variables d\'environnement'), env,
      h('label', { class: 'note' }, 'Arguments du jeu'), args,
      h('button', {
        type: 'button', class: 'btn small', id: 'lopt-save', onclick: async () => {
          const r = await call('updateSource', g.id, index, { env: env.value, args: args.value });
          toast(r && r.ok ? 'Options enregistrées.' : 'Impossible.', !(r && r.ok));
          if (r && r.ok) await refresh();
        }
      }, 'Enregistrer'));
  }

  // ---------- Page « Pour toi » : notifications, jeux offerts, liste de souhaits, statistiques ----------
  const TABS = [['notifs', 'Notifications'], ['free', 'Jeux offerts'], ['wish', 'Souhaits'], ['stats', 'Statistiques'], ['cards', 'Collection de cartes'], ['shots', 'Captures'], ['friends', 'Amis']];
  let tab = 'notifs';
  const day = iso => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(A().I18N.locale(), { day: 'numeric', month: 'long' }) : ''; };
  const panel = (title, ...kids) => A().h('section', { class: 'panel' }, title ? A().h('h2', { class: 'display' }, title) : null, kids);
  const btn = (label, onclick, id, cls) => A().h('button', { type: 'button', class: 'btn small' + (cls ? ' ' + cls : ''), id, onclick }, label);
  const note = text => A().h('p', { class: 'note' }, text);
  const open = (kind, id) => A().call('openForYou', kind, id);

  async function paintBell() {
    const b = document.getElementById('btn-foryou');
    if (!b) return;
    const r = await A().call('extrasNotifs').catch(() => null);
    const n = r && r.unread ? r.unread : 0;
    const badge = b.querySelector('.fy-badge');
    badge.textContent = n ? String(Math.min(n, 99)) : '';
    badge.hidden = !n;
  }

  async function notifsTab(box) {
    const { h, call, I18N } = A();
    const r = await call('extrasNotifs');
    const list = (r && r.list) || [];
    if (r && r.unread) call('extrasReadNotifs', false).then(paintBell);
    if (!A().S.console) return deskNotifs(box, list);
    return () => box.replaceChildren(panel('Notifications',
      list.length ? h('ul', { class: 'fy-list' }, list.map(n => h('li', { class: n.read ? '' : 'fy-new' },
        h('span', { 'data-notr': '' }, I18N.tr(n.title).replace('{}', () => n.name)), h('small', { 'data-notr': '' }, day(n.at)))))
        : note('Rien pour l\'instant : les téléchargements finis, les jeux offerts et les soldes s\'affichent ici.'),
      list.length ? btn('Tout effacer', async () => { await call('extrasReadNotifs', true); renderTab(box); paintBell(); }, 'fy-clear') : null));
  }

  // 1.4.5 : au bureau, chaque notification a son dessin et son bouton « Voir ».
  const NOTIF_KIND = {
    download: ['down', S => { S.view !== 'downloads' && A().showView('downloads'); }],
    free: ['star', S => { S.shopTab = 'free'; S.shopPage = ''; A().showView('shops'); }],
    sale: ['shop', S => { S.shopTab = 'wish'; S.shopPage = ''; A().showView('shops'); }],
    system: ['cog', null]
  };
  function deskNotifs(box, list) {
    const { h, icon, I18N, S } = A();
    const row = n => {
      const [ic, go] = NOTIF_KIND[n.kind] || NOTIF_KIND.system;
      return h('li', { class: 'nt-row' + (n.read ? '' : ' fy-new'), 'data-kind': n.kind },
        h('span', { class: 'nt-ico', 'aria-hidden': 'true' }, icon(ic, 18)),
        h('span', { class: 'nt-txt' }, h('b', { 'data-notr': '' }, I18N.tr(n.title).replace('{}', () => n.name)), h('small', { 'data-notr': '' }, day(n.at)),
          go ? h('button', { type: 'button', class: 'btn small nt-go', onclick: () => { if (box._close) box._close(); go(S); } }, 'Voir') : null));
    };
    return () => box.replaceChildren(...[
      list.length ? h('ul', { class: 'nt-list' }, list.map(row)) : note('Rien pour l\'instant : les téléchargements finis, les jeux offerts et les soldes s\'affichent ici.'),
      list.length ? btn('Tout effacer', async () => { await A().call('extrasReadNotifs', true); renderTab(box); paintBell(); }, 'fy-clear') : null
    ].filter(Boolean));
  }

  // 1.1.4 (demandé) : l'image du jeu dans les listes (souhaits et jeux offerts).
  const art = src => {
    const { h } = A();
    const none = () => h('span', { class: 'fy-art fy-noart', 'aria-hidden': 'true' });
    return src ? h('img', { class: 'fy-art', src, alt: '', loading: 'lazy', onerror: e => e.target.replaceWith(none()) }) : none();
  };

  // 1.1.4 (demandé) : les jeux offerts s'ouvrent directement dans la page « Boutiques » d'Omni.
  const STORE = { epic: 'Epic', gog: 'GOG' };
  const freeHome = shop => {
    const x = (A().S.shops || []).find(s => s.id === shop);
    const lang = A().S.settings && A().S.settings.lang;
    return x && x.free ? (lang && lang !== 'fr' ? x.free.en : x.free.fr) : '';
  };
  const freePage = g => !g.slug ? freeHome(g.store || 'epic')
    : g.store === 'gog' ? 'https://www.gog.com/fr/game/' + g.slug : 'https://store.epicgames.com/fr/p/' + g.slug;
  const goShop = (shop, url) => A().openShopPage(shop, url || freeHome(shop));
  const freeRow = (g, before) => {
    const { h, I18N } = A();
    const when = !g.now ? I18N.t('Offert à partir du {d}', { d: day(g.from) }) : g.until ? I18N.t('Offert jusqu\'au {d}', { d: day(g.until) }) : I18N.t('Offert en ce moment');
    return h('li', { class: 'fy-card' }, art(g.img),
      h('b', { 'data-notr': '' }, g.title),
      h('small', { 'data-notr': '' }, (STORE[g.store] || STORE.epic) + ' · ' + when),
      h('span', { class: 'fy-actions' }, btn('Voir', () => { if (before) before(); goShop(g.store || 'epic', freePage(g)); }, undefined, 'fy-go')));
  };

  async function freeTab(box, force) {
    const { h, call, toast, S } = A();
    const r = await call('extrasFree', !!force);
    if (r && !r.ok && r.message) toast(r.message, true);
    const games = (r && r.games) || [];
    const alerts = !S.settings || S.settings.freeAlerts !== false;
    return () => box.replaceChildren(panel('Jeux offerts',
      games.length ? h('ul', { class: 'fy-list' }, games.map(g => freeRow(g)))
        : note('Aucun jeu offert trouvé pour le moment sur Epic et GOG.'),
      h('div', { class: 'row fy-row' }, btn('Actualiser', () => renderTab(box, true), 'fy-refresh'),
        btn('Boutique Epic', () => goShop('epic'), 'fy-epic'), btn('Boutique GOG', () => goShop('gog'), 'fy-gog'),
        btn('Jeux offerts Prime Gaming (Amazon)', () => goShop('amazon'), 'fy-amazon')),
      note('Amazon ne publie pas la liste de ses jeux offerts : le bouton ouvre sa page.'),
      h('label', { class: 'fy-check' }, h('input', {
        type: 'checkbox', id: 'fy-alerts', checked: alerts ? true : null,
        onchange: async e => { const on = e.target.checked; await call('saveSettings', { freeAlerts: on }); S.settings.freeAlerts = on; }
      }), h('span', null, 'Me prévenir des jeux offerts et des soldes de ma liste'))));
  }

  // 1.1.4 (demandé) : la petite fenêtre qui annonce les nouveaux jeux offerts (Epic les change à 17 h).
  // Elle attend si une autre fenêtre est ouverte, si un jeu tourne ou si l'écran de bienvenue est là.
  let waiting = null;
  let later = 0;
  const openFree = () => { tab = 'free'; A().showView('foryou'); };
  function freeNews(p) {
    if (p && p.open) { openFree(); return; }
    if (!p || !Array.isArray(p.games) || !p.games.length) return;
    waiting = p.games.slice(0, 8);
    paintBell();
    showFree();
  }
  function showFree() {
    clearTimeout(later);
    if (!waiting) return;
    const { h, S, openModal } = A();
    const busy = document.querySelector('#modal-root .modal') || document.querySelector('#c-guide') || S.onboardingPending || (Array.isArray(S.running) && S.running.length);
    if (busy) { later = setTimeout(showFree, 30000); return; }
    const games = waiting;
    waiting = null;
    let m = null;
    const body = h('div', { id: 'fy-free-pop' }, h('ul', { class: 'fy-list' }, games.map(g => freeRow(g, () => { if (m) m.close(); }))));
    m = openModal({
      title: 'Jeux offerts', body,
      buttons: [
        { label: 'Plus tard', id: 'fy-pop-later' },
        { label: 'Voir dans la Boutique', id: 'fy-pop-go', primary: true, onClick: (ev, o) => { o.close(); goShop(games[0].store || 'epic'); } }
      ]
    });
  }

  // 1.1.4 (demandé) : la liste de souhaits se trie par réduction, prix ou nom.
  const WISH_SORTS = [['off', 'Réduction'], ['price', 'Prix'], ['name', 'Nom']];
  let wishSort = 'off';
  try { const v = window.localStorage.getItem('omni.wishSort'); if (WISH_SORTS.some(x => x[0] === v)) wishSort = v; } catch (e) { /* facultatif */ }

  async function wishTab(box) {
    const { h, call, toast, I18N, segmented } = A();
    const list = (await call('wishList')) || [];
    const input = h('input', { class: 'input', id: 'fy-wish-input', placeholder: 'Numéro (620) ou lien de la page Steam', autocomplete: 'off', 'aria-label': 'Jeu à ajouter' });
    const act = async (b, name, ...args) => {
      if (b) b.disabled = true;
      const r = await call(name, ...args);
      if (r && r.message) toast(r.message, !r.ok);
      renderTab(box);
    };
    const row = w => h('li', { class: 'fy-card' + (w.off ? ' fy-sale' : '') },
      art(w.img || (/^\d{1,10}$/.test(w.appid) ? 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + w.appid + '/header.jpg' : '')),
      h('b', { 'data-notr': '' }, w.name),
      h('small', { 'data-notr': '' }, w.price ? w.price + (w.off ? '  −' + w.off + ' %  (' + w.was + ')' : '') : I18N.t('Prix inconnu (gratuit ou pas encore en vente)')),
      h('span', { class: 'fy-actions' }, btn('Voir', () => goShop('steam', 'https://store.steampowered.com/app/' + w.appid), undefined, 'fy-go'), btn('Retirer', () => act(null, 'wishRemove', w.appid))));
    const ul = h('ul', { class: 'fy-list', id: 'fy-wish-list' });
    const paintList = () => ul.replaceChildren(...window.OmniWishSort.sortWish(list, wishSort).map(row));
    paintList();
    const sorter = () => h('div', { class: 'row fy-row fy-sort' }, h('span', { class: 'fy-sort-k' }, 'Trier par'),
      segmented('fy-wish-sort', WISH_SORTS, wishSort, v => { wishSort = v; try { window.localStorage.setItem('omni.wishSort', v); } catch (e) { /* facultatif */ } paintList(); }, 'Trier par'));
    return () => box.replaceChildren(panel('Liste de souhaits',
      h('div', { class: 'row fy-row' }, input, btn('Ajouter', e => act(e.currentTarget, 'wishAdd', input.value), 'fy-wish-add')),
      h('div', { class: 'row fy-row' }, btn('Importer ma liste Steam', e => { toast('Lecture de ta liste Steam…'); act(e.currentTarget, 'wishImport'); }, 'fy-wish-import'),
        list.length ? btn('Actualiser les prix', e => act(e.currentTarget, 'wishPrices'), 'fy-wish-prices') : null),
      list.length > 1 ? sorter() : null,
      list.length ? ul : note('La liste est vide. Les prix et les soldes viennent de la boutique Steam.')));
  }

  async function statsTab(box) {
    const { h, call, fmtHours, dotColor, I18N } = A();
    const s = await call('extrasStats');
    if (!s || !s.launchers) return () => box.replaceChildren(panel('Statistiques', note('Statistiques indisponibles.')));
    const bars = (list, label, color) => {
      const max = Math.max(0.1, ...list.map(x => x.hours));
      return h('div', { class: 'fy-bars' }, list.map(x => h('div', { class: 'fy-bar' },
        h('span', { class: 'fy-name', 'data-notr': '' }, label(x)),
        h('span', { class: 'fy-track' }, h('i', { style: 'width:' + (x.hours / max * 100).toFixed(1) + '%' + (color ? ';background:' + color(x) : '') })),
        h('span', { class: 'fy-val', 'data-notr': '' }, fmtHours(x.hours)))));
    };
    const month = i => new Date(s.year, i, 1).toLocaleDateString(I18N.locale(), { month: 'short' });
    const maxMonth = Math.max(0.1, ...s.months);
    if (!A().S.console) return deskStats(box, s, bars, month, maxMonth);
    return () => box.replaceChildren(...[
      panel('Depuis toujours',
        h('div', { class: 'bigtime display', 'data-notr': '' }, fmtHours(s.total)),
        h('p', { class: 'status-line', 'data-notr': '' }, I18N.t('Jeux joués : {n}', { n: s.played })),
        bars(s.launchers, x => x.launcher, x => dotColor(x.launcher))),
      s.top.length ? panel('Tes jeux les plus joués', bars(s.top, x => x.title)) : null,
      panel('Ton année',
        h('p', { class: 'status-line', 'data-notr': '' }, I18N.t('{y} : {h} sur {n} jeux', { y: s.year, h: fmtHours(s.yearHours), n: s.yearGames })),
        h('div', { class: 'fy-months', role: 'img', 'aria-label': 'Temps de jeu par mois' }, s.months.map((v, i) => h('div', { class: 'fy-month', title: fmtHours(v) },
          h('i', { style: 'height:' + (v / maxMonth * 100).toFixed(1) + '%' }), h('small', { 'data-notr': '' }, month(i))))),
        s.yearTop.length ? bars(s.yearTop, x => x.title) : null,
        note('L\'historique des parties est mesuré par Omni à partir de la 1.1.3, pour les jeux lancés depuis Omni.')),
      s.recent.length ? panel('Dernières parties', h('ul', { class: 'fy-list' }, s.recent.map(x => h('li', null,
        h('b', { 'data-notr': '' }, x.title), h('small', { 'data-notr': '' }, day(x.at) + ' · ' + fmtHours(x.minutes / 60)))))) : null
    ].filter(Boolean));
  }

  // 1.4.5 : au bureau, quatre chiffres, les heures des six derniers mois, les plus joués avec leur jaquette, puis le détail.
  function deskStats(box, s, bars, month, maxMonth) {
    const { h, fmtHours, I18N, S, F, coverNode, openGame } = A();
    const games = S.games || [];
    const done = games.filter(g => g.status === 'done').length;
    const never = games.filter(g => !(F.gameHours(g) > 0) && !F.lastPlayedAt(g)).length;
    const months = s.lastMonths || [];
    const max = Math.max(0.1, ...months.map(m => m.hours));
    const tile = (label, value, id) => h('div', { class: 'st-tile', id }, h('small', null, label), h('b', { 'data-notr': '' }, value));
    const best = s.top.slice(0, 5).map(x => ({ x, g: games.find(g => g.title === x.title) }));
    return () => box.replaceChildren(...[
      h('div', { class: 'st-tiles' },
        tile('Temps de jeu total', fmtHours(s.total), 'st-total'),
        tile('Ce mois-ci', months.length ? fmtHours(months[months.length - 1].hours) : '—', 'st-month'),
        tile('Jeux terminés', String(done), 'st-finished'),
        tile('Jamais lancés', String(never), 'st-never')),
      h('div', { class: 'st-cols' },
        h('section', { class: 'panel st-chart' }, h('h2', { class: 'display' }, 'Heures par mois'),
          h('div', { class: 'st-months', role: 'img', 'aria-label': 'Temps de jeu par mois' }, months.map(m => h('div', { class: 'st-month', 'data-notr': '' },
            h('small', { class: 'st-h' }, m.hours > 0 ? fmtHours(m.hours) : ''),
            h('i', { style: '--r:' + (m.hours / max).toFixed(3) }),
            h('small', null, new Date(m.year, m.month, 1).toLocaleDateString(I18N.locale(), { month: 'short' }))))),
          note('L\'historique des parties est mesuré par Omni à partir de la 1.1.3, pour les jeux lancés depuis Omni.')),
        h('section', { class: 'panel st-top' }, h('h2', { class: 'display' }, 'Les plus joués'),
          best.length ? h('ul', null, best.map(({ x, g }) => h('li', null,
            h('button', { type: 'button', class: 'st-row', disabled: !g, onclick: () => g && openGame(g.id) },
              g ? coverNode(g, 'st-cover', true) : h('span', { class: 'st-cover' }),
              h('span', { class: 'st-name', 'data-notr': '' }, x.title),
              h('b', { 'data-notr': '' }, fmtHours(x.hours))))))
            : note('Pas encore de temps de jeu.'))),
      h('div', { class: 'st-more' },
        panel('Par plateforme', h('p', { class: 'status-line', 'data-notr': '' }, I18N.t('Jeux joués : {n}', { n: s.played })),
          bars(s.launchers, x => x.launcher, x => A().dotColor(x.launcher))),
        panel('Ton année',
          h('p', { class: 'status-line', 'data-notr': '' }, I18N.t('{y} : {h} sur {n} jeux', { y: s.year, h: fmtHours(s.yearHours), n: s.yearGames })),
          s.yearTop.length ? bars(s.yearTop, x => x.title) : null),
        s.recent.length ? panel('Dernières parties', h('ul', { class: 'fy-list' }, s.recent.map(x => h('li', null,
          h('b', { 'data-notr': '' }, x.title), h('small', { 'data-notr': '' }, day(x.at) + ' · ' + fmtHours(x.minutes / 60)))))) : null)
    ].filter(Boolean));
  }

  // 1.1.3 : les captures d'écran (Steam, barre de jeu Windows, dossier de ton choix), lues sans rien modifier.
  let shotPage = 0;
  async function shotsTab(box) {
    const { h, call, toast, I18N } = A();
    const r = await call('capturesList', shotPage);
    const items = (r && r.items) || [];
    const pages = Math.max(1, Math.ceil(((r && r.total) || 0) / 24));
    const act = async (name, id) => { const res = await call(name, id); if (res && !res.ok && res.message) toast(res.message, true); };
    const turn = d => { shotPage = Math.min(pages - 1, Math.max(0, shotPage + d)); renderTab(box); };
    return () => box.replaceChildren(panel('Captures d\'écran',
      h('div', { class: 'row fy-row' }, btn('Ajouter un dossier de captures', async () => { const res = await call('capturesPickDir'); if (!res.canceled) { shotPage = 0; await A().refresh(); renderTab(box); } }, 'fy-shot-dir'),
        btn('Actualiser', () => { shotPage = 0; renderTab(box); }, 'fy-shot-refresh')),
      items.length ? h('div', { class: 'fy-shots' }, items.map(c => h('figure', { class: 'fy-shot' },
        h('button', { type: 'button', class: 'fy-thumb', 'aria-label': I18N.t('Ouvrir la capture de {g}', { g: c.game }), onclick: () => act('captureOpen', c.id) },
          c.thumb ? h('img', { src: c.thumb, alt: '', loading: 'lazy' }) : h('span', null, '?')),
        h('figcaption', null, h('b', { 'data-notr': '' }, c.game), h('small', { 'data-notr': '' }, day(c.at)),
          btn('Dossier', () => act('captureFolder', c.id), undefined, 'fy-go')))))
        : note('Aucune capture trouvée : captures Steam (touche F12 en jeu), barre de jeu Windows, ou un dossier que tu ajoutes.'),
      pages > 1 ? h('div', { class: 'row fy-row' }, btn('Précédentes', () => turn(-1), 'fy-shot-prev'),
        h('span', { class: 'status-line', 'data-notr': '' }, (shotPage + 1) + ' / ' + pages), btn('Suivantes', () => turn(1), 'fy-shot-next')) : null));
  }

  // 1.1.3 : les amis Steam (qui est en ligne, à quoi ils jouent).
  const FRIEND_STATE = { ingame: 'En jeu', online: 'En ligne', busy: 'Occupé', away: 'Absent', offline: 'Hors ligne' };
  let showOffline = false;
  async function friendsTab(box, force) {
    const { h, call, I18N } = A();
    const r = await call('steamFriends', !!force);
    const refresh = () => btn('Actualiser', () => renderTab(box, true), 'fy-friends-refresh');
    if (!r || !r.ok) return () => box.replaceChildren(panel('Amis Steam', note((r && r.message) || 'La liste d\'amis n\'a pas pu être lue.'), h('div', { class: 'row fy-row' }, refresh())));
    const all = r.friends || [];
    const offline = all.filter(f => f.state === 'offline');
    const shown = showOffline ? all : all.filter(f => f.state !== 'offline');
    const row = f => h('li', { class: 'fy-friend ' + f.state },
      f.avatar ? h('img', { src: f.avatar, alt: '', loading: 'lazy' }) : h('span', { class: 'fy-noavatar', 'aria-hidden': 'true' }),
      h('b', { 'data-notr': '' }, f.name),
      h('small', null, f.state === 'ingame' ? h('span', { 'data-notr': '' }, I18N.t('Joue à {g}', { g: f.game })) : FRIEND_STATE[f.state]),
      h('span', { class: 'fy-actions' }, btn('Profil', () => open('friend', f.id), undefined, 'fy-go')));
    return () => box.replaceChildren(panel('Amis Steam',
      h('p', { class: 'status-line', 'data-notr': '' }, I18N.t('{n} connectés sur {t}', { n: all.length - offline.length, t: all.length })),
      h('div', { class: 'row fy-row' }, refresh(),
        offline.length ? btn(showOffline ? 'Masquer les amis hors ligne' : 'Montrer les amis hors ligne', () => { showOffline = !showOffline; renderTab(box); }, 'fy-friends-offline') : null),
      shown.length ? h('ul', { class: 'fy-list' }, shown.map(row)) : note(all.length ? 'Personne n\'est connecté pour le moment.' : 'Aucun ami trouvé sur ce compte.')));
  }

  // 1.4.5 : la colonne « Amis Steam » de la page Social (bureau) : en jeu d'abord, hors ligne en dernier.
  const FRIEND_ORDER = ['ingame', 'online', 'busy', 'away', 'offline'];
  async function friendsColumn(box, force) {
    const { h, call, I18N } = A();
    const draw = kids => {
      if (!box.isConnected) return;
      box.replaceChildren(h('div', { class: 'soc-fr-head' }, h('h2', null, 'Amis Steam'),
        h('button', { type: 'button', class: 'btn soc-fr-refresh', id: 'soc-friends-refresh', title: 'Actualiser', 'aria-label': 'Actualiser', onclick: () => friendsColumn(box, true) }, A().icon('sync', 18))), ...kids);
    };
    draw([h('p', { class: 'note' }, 'Chargement…')]);
    let r = null;
    try { r = await call('steamFriends', !!force); } catch (e) { r = null; }
    if (!r || !r.ok) { draw([h('p', { class: 'note' }, (r && r.message) || 'La liste d\'amis n\'a pas pu être lue.')]); return; }
    const all = (r.friends || []).slice().sort((a, b) => FRIEND_ORDER.indexOf(a.state) - FRIEND_ORDER.indexOf(b.state));
    if (!all.length) { draw([h('p', { class: 'note' }, 'Aucun ami trouvé sur ce compte.')]); return; }
    draw([h('ul', { class: 'soc-fr-list' }, all.map(f => h('li', null, h('button', { type: 'button', class: 'soc-fr ' + f.state, title: 'Profil', onclick: () => open('friend', f.id) },
      f.avatar ? h('img', { src: f.avatar, alt: '', loading: 'lazy' }) : h('span', { class: 'fy-noavatar', 'aria-hidden': 'true' }),
      h('span', { class: 'soc-fr-txt' }, h('b', { 'data-notr': '' }, f.name),
        h('small', null, f.state === 'ingame' ? h('span', { 'data-notr': '' }, I18N.t('Joue à {g}', { g: f.game })) : FRIEND_STATE[f.state]))))))]);
  }

  async function renderTab(box, force) {
    // 1.4.4 : au bureau, chaque cadre garde sa propre rubrique (les notifications s'ouvrent par-dessus une autre page).
    const mine = box.drawn = (box.drawn || 0) + 1;
    const make = { notifs: notifsTab, free: freeTab, wish: wishTab, stats: statsTab, shots: shotsTab, friends: friendsTab, cards: window.OmniCards && window.OmniCards.tab }[box.dataset.fy || tab];
    try {
      const paint = await make(box, force);
      if (mine === box.drawn && box.isConnected) paint();
    } catch (e) {
      if (mine === box.drawn && box.isConnected) box.replaceChildren(panel(null, note('Cette page n\'a pas pu être chargée.')));
    }
  }
  function renderSection(id, box) {
    box.dataset.fy = id;
    return renderTab(box);
  }

  function renderForYou(main) {
    const { h, segmented } = A();
    const box = h('div', { class: 'fy-body' }, note('Chargement…'));
    main.appendChild(h('header', { class: 'page-head' }, h('div', null, h('h1', { class: 'display' }, 'Pour toi'))));
    main.appendChild(segmented('fy-tabs', TABS, tab, v => { tab = v; box.replaceChildren(note('Chargement…')); renderTab(box); }, 'Pour toi'));
    main.appendChild(box);
    renderTab(box);
  }

  // Bureau : la cloche à côté du « + » (le mode console passe par son menu).
  function setupBell() {
    const b = document.getElementById('btn-foryou');
    if (!b || b.firstChild) return;
    const { h, icon, showView } = A();
    b.appendChild(icon('bell', 18));
    b.appendChild(h('span', { class: 'lbl' }, 'Notifications'));
    b.appendChild(h('span', { class: 'fy-badge', hidden: true }));
    b.title = 'Notifications';
    b.setAttribute('aria-label', 'Notifications');
    b.addEventListener('click', () => { if (A().S.console) showView('foryou'); else window.OmniBureau.openNotifs(); });
    setTimeout(paintBell, 1500);
    setInterval(paintBell, 60000);
  }

  window.OmniExtras = {
    STATUS,
    // 1.1.4 (demandé) : le suivi en un clic, sous « Jouer » dans la vue Panorama.
    statusRow: g => { const { h } = A(); return h('div', { class: 'md-track', id: 'md-track' }, h('span', { class: 'md-track-k', 'aria-hidden': 'true' }, 'Suivi'), statusButtons(g, 'chip', 'md-st-')); },
    renderForYou,
    renderSection,
    // 2.1.1 : les prix de la liste de souhaits viennent d'être actualisés : la rubrique ouverte se redessine.
    pricesNews: () => { document.querySelectorAll('.fy-body').forEach(box => { if ((box.dataset.fy || tab) === 'wish' && !box.contains(document.activeElement)) renderTab(box); }); },
    freeNews,   // 1.1.4 : nouveaux jeux offerts (fenêtre), ou ouverture de l'onglet depuis la notification
    detailMain: g => live(g, (box, v, again) => { box.replaceChildren(...newsBlock(g, v, 'panel', again)); }),
    detailSide: g => [trackPanel(g), launchPanel(g)].filter(Boolean),
    launchPanel: g => launchPanel(g),   // 1.4.5 : la fiche du bureau range le suivi et la jaquette ailleurs
    changeCover,
    friendsColumn,
    consolePanels: g => {
      const { h } = A();
      return [h('section', { class: 'c-panel', id: 'c-panel-status' }, h('h2', { class: 'display' }, 'Mon suivi'), statusButtons(g, 'c-chip')),
        live(g, (box, v, again) => { box.replaceChildren(...newsBlock(g, v, 'c-panel', again).slice(-2)); })];
    }
  };
  if (window.LudoApp) setupBell();
})();
