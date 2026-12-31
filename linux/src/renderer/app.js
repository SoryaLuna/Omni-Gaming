(function () {
  'use strict';

  const F = window.LudoFilter;
  const I18N = window.OmniI18n;      // 1.0 : langues (français, English United States) : voir shared/i18n.js
  const I18T = I18N.attach(document);   // le traducteur de la page : il traduit tout ce qui s'affiche dès que la langue n'est pas le français

  // ---------- Petits outils ----------

  const SVGNS = 'http://www.w3.org/2000/svg';
  // 2.1.3 (demandé) : une seule famille d'icônes pour le bureau et la console (shared/icons.js). En trait au repos ; la feuille de style montre le
  // dessin plein quand le bouton qui contient l'icône est choisi. Chaque dessin est lu une fois (DOMParser) puis copié à chaque usage.
  const iconNodes = {};
  function icon(name, size) {
    if (!iconNodes[name]) {
      const I = window.OmniIcons;
      const doc = new DOMParser().parseFromString('<svg xmlns="' + SVGNS + '">' + (I ? I.inner(name) : '') + '</svg>', 'image/svg+xml');
      iconNodes[name] = doc.getElementsByTagName('parsererror').length ? [] : Array.from(doc.documentElement.childNodes);
    }
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('width', size || 20);
    s.setAttribute('height', size || 20);
    s.setAttribute('viewBox', '0 0 256 256');
    s.setAttribute('fill', 'currentColor');
    s.setAttribute('aria-hidden', 'true');
    for (const n of iconNodes[name]) s.appendChild(document.importNode(n, true));
    return s;
  }

  // Construit un élément HTML. Le texte passe toujours par textContent : aucun nom de jeu ne peut injecter de code.
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    const late = {};
    for (const k in props || {}) {
      const v = props[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') late[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    const add = (kid) => {
      if (kid === null || kid === undefined || kid === false) return;
      if (Array.isArray(kid)) { kid.forEach(add); return; }
      el.appendChild(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
    };
    kids.forEach(add);
    for (const k in late) el[k] = late[k];
    return el;
  }

  const $ = (sel, root) => (root || document).querySelector(sel);
  const clear = (el) => { el.textContent = ''; };
  // 2.0 : les onglets des Boutiques et du Social sont redessinés après leur ouverture : le bouton choisi à la manette ou au clavier le reste.
  function keepTab(...rows) {
    const a = document.activeElement;
    if (!a || !rows.some(r => r.contains(a))) return () => {};
    const attr = ['data-shop-tab', 'data-shop-section', 'data-social-tab', 'id'].find(n => a.hasAttribute(n));
    if (!attr) return () => {};
    const sel = '[' + attr + '="' + CSS.escape(a.getAttribute(attr)) + '"]';
    return () => { const b = rows.map(r => r.querySelector(sel)).find(Boolean); if (b) b.focus({ preventScroll: true }); };
  }

  function call(name, ...args) {
    try {
      return Promise.resolve(window.api[name](...args)).catch(e => ({ ok: false, message: 'Erreur : ' + (e && e.message ? e.message : e) }));
    } catch (e) {
      return Promise.resolve({ ok: false, message: 'Erreur : ' + (e && e.message ? e.message : e) });
    }
  }

  function fmtHours(x) {
    const n = Number(x) || 0;
    if (n > 0 && n < 1) return Math.max(1, Math.round(n * 60)) + ' min';
    return String(Math.round(n * 10) / 10).replace('.', ',') + ' h';
  }

  function ago(iso) {
    if (!iso) return null;
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return null;
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 90) return 'à l\'instant';
    if (s < 3600) return 'il y a ' + Math.round(s / 60) + ' min';
    if (s < 86400) return 'il y a ' + Math.round(s / 3600) + ' h';
    const d = Math.round(s / 86400);
    if (d < 60) return 'il y a ' + d + ' jour' + (d > 1 ? 's' : '');
    const mo = Math.round(d / 30);
    if (mo < 24) return 'il y a ' + mo + ' mois';
    return 'il y a ' + Math.round(d / 365) + ' ans';
  }

  function initial(title) {
    const c = Array.from(String(title || '?').trim())[0] || '?';
    return c.toUpperCase();
  }

  const DOT = Object.assign({}, window.LudoPalette.LAUNCHER_COLORS, { Epic: 'var(--epic)', Manuel: 'var(--muted)' });   // 0.38 : couleurs inspirées de celles des lanceurs, bien distinctes (src/shared/palette.js)
  const dotColor = (name) => DOT[name] || 'var(--muted)';
  const LAUNCHERS = ['Manuel', 'Steam', 'Epic', 'GOG', 'EA', 'Ubisoft', 'Battle.net', 'Xbox', 'Amazon', 'Rockstar', 'Riot', 'XIVLauncher', 'itch.io'];
  const THEME_CLASS = { noir: 't-oled', sombre: 't-sombre', clair: 't-clair' };
  const THEMES = [['noir', 'Noir OLED', '#030407'], ['sombre', 'Sombre', '#1A1E26'], ['clair', 'Clair', '#F3F4F8'], ['perso', 'Personnalisé', '']];
  const PAL = window.LudoPalette;
  const CUSTOM_VARS = Object.keys(PAL.derive(PAL.DEFAULT_CUSTOM).vars);
  // Thèmes personnalisés : « Personnalisé » (identifiant « perso ») et autant de thèmes ajoutés avec le « + » (identifiants « x1 », « x2 »…).
  const themeExtras = () => (S.settings && Array.isArray(S.settings.themeExtras)) ? S.settings.themeExtras : [];
  const isCustomTheme = (id) => id === 'perso' || themeExtras().some(x => x.id === id);
  // Thèmes prédéfinis (0.38) : Océan, Forêt, Braise, Rose… Des thèmes à part entière, comme Noir OLED, Sombre et Clair : les choisir ne change jamais « Personnalisé ».
  const presetOf = (id) => PAL.THEME_PRESETS.find(p => p.id === id) || null;
  const isPresetTheme = (id) => !!presetOf(id);
  // 0.40.2 : thèmes RÉSERVÉS AU MODE CONSOLE (Sombre / Clair PS5, Sombre / Clair Xbox Series). Réglage « consoleTheme » à part : le thème du bureau (« theme ») n'est jamais touché.
  const consoleThemeOf = (id) => PAL.CONSOLE_THEMES.find(p => p.id === id) || null;
  const isConsoleTheme = (id) => !!consoleThemeOf(id);
  // Thème réellement affiché. 1.1.2 (demandé) : le bureau et la console ont chacun leur choix (« theme » et « consoleTheme »), rien ne passe de l'un à l'autre.
  const curTheme = () => { const c = S.settings && S.settings.consoleTheme; return (S.console && c) ? c : S.settings.theme; };
  // Première fois (ou ancien réglage vide) : la console part du thème du bureau, puis vit sa vie.
  function splitThemes() {
    if (S.settings.consoleTheme || !S.settings.theme) return;
    S.settings.consoleTheme = S.settings.theme;
    call('saveSettings', { consoleTheme: S.settings.theme });
  }
  // Les pastilles du bureau sont redessinées au changement de mode : celle d'un thème de la console ne reste pas affichée.
  function redrawThemeDots() {
    const dots = $('#side-theme');
    if (dots && dots.querySelector('.theme-group')) { clear(dots); dots.appendChild(themeGroup()); }
  }
  const paletteOfTheme = (id) => PAL.normalizeCustom(presetOf(id) || consoleThemeOf(id) || (id === 'perso' ? (S.settings && S.settings.customTheme) : (themeExtras().find(x => x.id === id) || {})));
  const themeName = (id) => id === 'perso' ? 'Personnalisé' : isConsoleTheme(id) ? consoleThemeOf(id).label : ((themeExtras().find(x => x.id === id) || {}).name || 'Personnalisé');
  // Le thème personnalisé que l'éditeur modifie : celui qui est choisi s'il est personnalisé, sinon le dernier modifié, sinon « Personnalisé ».
  const editedTheme = () => isCustomTheme(curTheme()) ? curTheme() : (isCustomTheme(S.ctId) ? S.ctId : 'perso');
  const customColors = () => paletteOfTheme(editedTheme());
  // Écrit les quatre couleurs d'un thème personnalisé dans les réglages en mémoire (l'enregistrement sur disque se fait à part).
  const writePalette = (id, pal) => {
    if (id === 'perso') S.settings.customTheme = pal;
    else S.settings.themeExtras = themeExtras().map(x => x.id === id ? Object.assign({}, x, pal) : x);
  };
  // Pastille d'un thème personnalisé : le fond d'un côté, l'accent de l'autre.
  const swatchOf = (id, sw) => { if (!isCustomTheme(id)) return sw; const c = paletteOfTheme(id); return 'linear-gradient(135deg,' + c.bg + ' 50%,' + c.accent + ' 50%)'; };
  // Système de l'ordinateur (pour écrire les chemins et les textes comme il faut) : Windows ou Linux.
  const isWin = () => /Windows/i.test(navigator.userAgent || '');
  const isLinux = () => !isWin() && /Linux|X11/i.test(navigator.userAgent || '') && !/Android/i.test(navigator.userAgent || '');
  // 1.2.14 (demandé) : sur Linux, la façon dont Omni est installé s'affiche à côté de son numéro de version.
  const packName = () => (isLinux() ? (S.flatpak ? 'Flatpak' : S.appImage ? 'AppImage' : '') : '');
  const osPath = (...parts) => parts.join(isLinux() ? '/' : '\\');   // « Documents\\Omni » sous Windows, « Documents/Omni » sous Linux
  const PAGE_SIZE = 60;

  // ---------- État ----------

  const S = {
    games: [], settings: { theme: 'sombre' }, notice: null,
    view: 'library', detailId: null,
    filter: F.blankFilter(), ach: {},
    visible: PAGE_SIZE, shops: [], social: [], socialApps: [], socialTab: 'discord', shopQuery: '', enrich: null, busy: null, install: null, steamDl: { items: [] }, installs: { items: [] },
    console: false, running: [], winFocused: true
  };
  // Le mode console (console.js) s'accroche ici : il remplace la bibliothèque, la fiche du jeu et le menu quand il est actif.
  const hooks = {};

  function applyState(st) {
    if (!st) return;
    S.games = Array.isArray(st.games) ? st.games : S.games;
    if (st.settings) S.settings = st.settings;
    F.setUserCats(S.settings && S.settings.userCats, S.games);   // « Mes catégories » : chaque jeu reçoit la liste des siennes (g.userCats)
    if (st.notice !== undefined) S.notice = st.notice;
    if (st.displayHz !== undefined) S.displayHz = Number(st.displayHz) || 0;
    if (st.steamDl) S.steamDl = st.steamDl;
    if (Array.isArray(st.shops)) S.shops = st.shops;
    if (Array.isArray(st.social)) S.social = st.social;
    if (Array.isArray(st.socialApps)) S.socialApps = st.socialApps;
    if (st.startConsole !== undefined) S.startConsole = !!st.startConsole;
    if (st.platform) S.platform = st.platform;
    if (st.flatpak !== undefined) S.flatpak = !!st.flatpak;   // 1.2.11 : le Flatpak crée lui-même son raccourci du menu
    if (st.appImage !== undefined) S.appImage = !!st.appImage;
    if (st.trayHost !== undefined) S.trayHost = !!st.trayHost;   // 1.2.1 : Linux, le bureau sait afficher l'icône près de l'horloge
    if (st.startDesktop !== undefined) S.startDesktop = !!st.startDesktop;
    if (st.onboardingPending !== undefined) S.onboardingPending = !!st.onboardingPending;   // 1.0 : écran de bienvenue à faire (core/onboarding.js)
    if (st.welcomePending !== undefined) S.welcomePending = !!st.welcomePending;   // « Bienvenue sur Omni X.Y » à montrer
    if (st.welcomeNews) S.welcomeNews = st.welcomeNews;
    if (typeof st.version === 'string') S.version = st.version;
    if (Array.isArray(st.running)) S.running = st.running;
    if (st.winFocused !== undefined) S.winFocused = !!st.winFocused;
    if (st.scaleMethod === 'A' || st.scaleMethod === 'B') S.scaleMethod = st.scaleMethod;
  }

  // Empreinte légère de la bibliothèque (ce qui s'affiche dans les listes) : sert à ne pas tout reconstruire quand une synchronisation silencieuse n'a rien changé.
  function gamesSig() {
    const out = [S.games.length];
    for (const g of S.games) {
      let src = '';
      for (const x of g.sources || []) src += (x.launcher || '') + (x.installed ? '1' : '0') + (x.lastPlayed || '') + (x.localLastPlayed || '') + (x.hours || 0) + '/' + (x.localHours || 0) + ';';
      out.push(g.id + '|' + (g.title || '') + '|' + (g.favorite ? 1 : 0) + '|' + (g.userCats || []).join('/') + '|' + (g.cover || '') + '|' + (g.genres || []).join('/') + '|' + src);
    }
    return out.join('\n');
  }

  // « ifChanged » : si la bibliothèque est identique après la relecture, on garde l'écran tel quel (pas de gel pendant qu'on navigue).
  async function refresh(opts) {
    const before = opts && opts.ifChanged ? gamesSig() : null;
    applyState(await call('getState'));
    applyTheme();
    if (before !== null && before === gamesSig()) return false;
    renderChrome();
    renderCurrent();
    return true;
  }

  function applyTheme() {
    const root = document.documentElement;
    const cl = root.classList;   // on ne touche qu'aux classes de thème (« console » reste)
    for (const c of Object.values(THEME_CLASS)) cl.remove(c);
    cl.remove('t-custom');
    for (const k of CUSTOM_VARS) root.style.removeProperty(k);
    const tid = curTheme();
    if (isCustomTheme(tid) || isPresetTheme(tid) || isConsoleTheme(tid)) {
      // Thème personnalisé, prédéfini ou réservé à la console : thème sombre ou clair de base (selon le fond), puis les couleurs déduites des quatre choisies par-dessus.
      const d = PAL.derive(paletteOfTheme(tid));
      cl.add(d.base, 't-custom');
      for (const [k, v] of Object.entries(d.vars)) root.style.setProperty(k, v);
    } else cl.add(THEME_CLASS[tid] || 't-sombre');
    const dots = $('#side-theme');
    if (dots) dots.hidden = S.settings.themeDots === false;
    applyA11y();
    applyUiStyles();
  }

  // 1.1.2 (demandé) : « Économie d'énergie » : « on », « off », ou « auto » (1.2.13, demandé : dès que le PC est sur batterie). Elle coupe les animations,
  // les particules et les synchronisations répétées.
  let battery = null;
  function ecoNow() {
    const mode = S.settings && S.settings.energySaver;
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    return !!(battery && battery.charging === false);
  }
  function applyEco(say) {
    const on = ecoNow();
    if (on === !!S.eco) return;
    S.eco = on;
    applyTheme();
    if (say && (S.settings.energySaver || 'auto') === 'auto') toast(on ? 'Sur batterie : économie d\'énergie activée.' : 'Économie d\'énergie désactivée.');
  }
  // 1.2.13 : sous Linux, l'état est aussi relu dans le système toutes les 30 secondes (l'annonce de Chromium n'arrive pas partout).
  let batteryRead = false;
  async function readBattery() {
    let state = null;
    try { const r = await call('batteryState'); state = r && r.state; } catch (e) { state = null; }
    if (!state) return false;
    batteryRead = true;
    battery = state;
    applyEco(true);
    return true;
  }
  function watchBattery() {
    applyEco(false);
    readBattery().then((found) => { if (found) setInterval(readBattery, 30000); });
    if (!navigator.getBattery) return;
    navigator.getBattery().then((b) => {
      const take = () => { if (!batteryRead) battery = b; applyEco(true); };
      for (const ev of ['levelchange', 'chargingchange']) b.addEventListener(ev, take);
      take();
    }).catch(() => {});
  }

  // 1.1.3 (demandé) : le thème s'applique TOUT DE SUITE ; un voile de l'ancienne couleur s'efface en un instant par-dessus, pour adoucir.
  // (Le fondu de la 1.1.2 photographiait tout l'écran avant de changer : avec une grande bibliothèque, c'était lent.)
  // Cette fonction manquait dans ce fichier : le changement de thème s'arrêtait sur une erreur, et le thème n'arrivait que bien plus tard.
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function fadeTheme() {
    const calm = reducedMotion() || document.documentElement.classList.contains('a11y-calm');
    const before = calm || !document.body ? '' : getComputedStyle(document.body).backgroundColor;
    applyTheme();
    if (!before) return;
    let veil = document.getElementById('theme-veil');
    if (!veil) {
      veil = document.createElement('div');
      veil.id = 'theme-veil';
      veil.setAttribute('aria-hidden', 'true');
      document.body.appendChild(veil);
    }
    if (!veil.animate) return;
    veil.style.background = before;
    veil.animate([{ opacity: 0.4 }, { opacity: 0 }], { duration: 120, easing: 'ease-out' });
  }

  // 0.40 : le nouveau style est le seul. Le bureau « Studio » (classe « ui-studio ») et la console « PS5 » (« ui-ps5 ») sont posés d'office
  // dans index.html ; il n'y a plus d'interrupteur ni d'ancien style. Seul le réglage « Particules et lumière du fond » de la console (« ui-fx ») reste.
  function applyUiStyles() {
    const s = S.settings || {};
    document.documentElement.classList.toggle('ui-fx', s.consoleParticles !== false && !ecoNow());   // 1.0 : particules et lumière du fond, activées par défaut
    document.documentElement.classList.toggle('cs-xbox', s.consoleStyle === 'xbox');   // style « Mosaïque » du mode console
  }

  // 0.39.0 : accessibilité (voir shared/a11y.js). Les classes « a11y-… » de <html> portent la police, l'espacement, le filtre de couleur, le contraste, etc. ;
  // le contraste renforcé passe par les variables de couleur (posées après celles du thème, donc toujours par-dessus).
  function ensureCvdFilters() {
    const A = window.OmniA11y;
    if (!A || document.getElementById('a11y-filters')) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('id', 'a11y-filters'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    for (const kind of A.FILTER_KINDS) {
      const f = document.createElementNS(ns, 'filter');
      f.setAttribute('id', 'a11y-f-' + kind);
      f.setAttribute('color-interpolation-filters', 'linearRGB');
      const m = document.createElementNS(ns, 'feColorMatrix');
      m.setAttribute('type', 'matrix'); m.setAttribute('values', A.filterValues(kind));
      f.appendChild(m); svg.appendChild(f);
    }
    document.body.appendChild(svg);
  }
  function applyA11y() {
    const A = window.OmniA11y;
    if (!A) return;
    const root = document.documentElement;
    Array.from(root.classList).filter(c => c.indexOf('a11y-') === 0).forEach(c => root.classList.remove(c));
    const a = A.clean(S.settings && S.settings.a11y);
    A.classesOf(a).forEach(c => root.classList.add(c));
    const eco = ecoNow();
    root.classList.toggle('eco', eco);
    if (eco) root.classList.add('a11y-calm');   // 1.1.2 : économie d'énergie = animations réduites (sans toucher au réglage d'accessibilité)
    if (a.color !== 'none' && a.color !== 'mono') ensureCvdFilters();
    const themed = isCustomTheme(curTheme()) || isPresetTheme(curTheme()) || isConsoleTheme(curTheme());
    if (a.contrast) {
      root.style.setProperty('--text2', 'var(--text)');
      root.style.setProperty('--muted', 'var(--text)');
      root.style.setProperty('--border', 'color-mix(in srgb, var(--text) 62%, transparent)');
    } else if (!themed) {
      for (const k of ['--text2', '--muted', '--border']) root.style.removeProperty(k);
    }
  }

  // ---------- Messages et fenêtres ----------

  let toastTimer = null;
  function toast(message, isError) {
    if (!message) return;
    const root = $('#toast');
    clear(root);
    root.appendChild(h('div', { class: 'toast' + (isError ? ' error' : '') }, message));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => clear(root), isError ? 12000 : 6000);
  }

  function openModal(opts) {
    const root = $('#modal-root');
    const previous = document.activeElement;
    const titleId = 'modal-title';
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      // 1.1.4 : si une autre fenêtre a déjà pris la place (deuxième confirmation), on ne l'efface pas : « Tout supprimer » ne faisait rien.
      if (overlay.parentNode === root) {
        clear(root);
        updateShopVisibility();
        if (previous && previous.focus) previous.focus();
      }
      if (opts.onClose) opts.onClose();
    };
    const focusables = () => Array.from(modal.querySelectorAll('button,input,select,textarea,a[href]')).filter(e => !e.disabled);
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Tab') {
        const f = focusables();
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    const foot = h('div', { class: 'modal-foot' }, (opts.buttons || []).filter(Boolean).map(b => h('button', {
      type: 'button', class: 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''),
      id: b.id,
      onclick: async (ev) => {
        if (b.onClick) {
          const keep = await b.onClick(ev, { close });
          if (keep === true) return; // true = laisser la fenêtre ouverte
        }
        close();
      }
    }, b.label)));
    const modal = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
      h('div', { class: 'modal-head' }, h('h2', { id: titleId, class: 'display', text: opts.title }),
        h('button', { type: 'button', class: 'x-btn', 'aria-label': 'Fermer', onclick: close }, icon('close', 20))),
      h('div', { class: 'modal-body' }, opts.body),
      (opts.buttons && opts.buttons.length) ? foot : null);
    const overlay = h('div', { class: 'overlay', onmousedown: (e) => { if (e.target === overlay) close(); } }, modal);
    clear(root);
    root.appendChild(overlay);
    updateShopVisibility();
    document.addEventListener('keydown', onKey, true);
    const first = modal.querySelector('input,select,textarea') || modal.querySelector('.btn.primary') || modal.querySelector('button');
    if (first) first.focus();
    return { close, modal };
  }

  // 0.39.0 : « Forcer la fermeture » : quand un jeu lancé depuis Omni ne se ferme pas complètement, Omni propose de fermer de force
  // ses programmes. Toujours avec une confirmation : ce qui n'est pas enregistré dans le jeu est perdu.
  async function forceCloseFlow(id, title) {
    const ok = await confirmModal('Forcer la fermeture ?',
      'Omni va fermer tout de suite' + (title ? ' « ' + title + ' »' : ' le jeu en cours') + ' et ses programmes, sans le laisser enregistrer. Ce qui n\'est pas déjà sauvegardé dans le jeu sera perdu. À utiliser seulement si le jeu ne se ferme pas normalement.',
      'Forcer la fermeture', true);
    if (!ok) return false;
    let r;
    try { r = await call('forceCloseGame', id || ''); } catch (e) { r = { ok: false, message: e && e.message ? e.message : 'La fermeture a échoué.' }; }
    toast((r && r.message) || (r && r.ok ? 'Jeu fermé.' : 'La fermeture a échoué.'), !(r && r.ok));
    return !!(r && r.ok);
  }
  // 2.1.5 (demandé : le bandeau cachait des boutons) : une petite pastille dans la barre du haut, à droite (bureau et console), qui ne recouvre rien.
  // Un clic nomme le jeu et propose « Forcer la fermeture ». En console, elle se prend aussi à la manette (elle fait partie de la barre du haut).
  function paintRunBar() {
    let pill = document.getElementById('btn-force-close');
    const list = Array.isArray(S.running) ? S.running : [];
    document.documentElement.classList.toggle('game-running', list.length > 0);   // 1.0 : les particules du fond de la console s'arrêtent pendant une partie
    if (S.console && hooks.running) hooks.running();   // 1.1.2 : bouton « Forcer la fermeture » de l'accueil du mode console
    if (!list.length) { if (pill) pill.remove(); return; }
    const host = document.getElementById(S.console ? 'c-top-right' : 'side');
    if (!host) return;
    if (!pill) {
      pill = h('button', { type: 'button', class: 'run-pill', id: 'btn-force-close' }, h('span', { class: 'run-dot', 'aria-hidden': 'true' }), h('span', { class: 'run-num', 'aria-hidden': 'true' }));
    }
    const first = list[0], many = list.length > 1;
    const state = '« ' + first.title + ' » ' + I18N.t(first.state === 'starting' ? 'démarre…' : 'est en cours');
    const label = many ? I18N.t('{n} jeux en cours : forcer la fermeture', { n: list.length }) : I18N.t('{title} : forcer la fermeture', { title: state });
    pill.setAttribute('aria-label', label);
    pill.title = label;
    pill.querySelector('.run-num').textContent = many ? String(list.length) : '';
    pill.onclick = () => forceCloseFlow(many ? '' : first.id, many ? '' : first.title);
    const before = S.console ? host.firstChild : document.getElementById('side-tools');
    if (pill.parentNode !== host) host.insertBefore(pill, before);
  }

  // 1.0 : Ctrl + R : « Redémarrer Omni ? » (bureau et console). Omni se relance dans le même mode ; la mémoire utilisée repart de zéro.
  let restartAsking = false;
  async function askRestartOmni() {
    if (restartAsking) return;
    restartAsking = true;
    try {
      const running = Array.isArray(S.running) && S.running.length > 0;
      const ok = await confirmModal('Redémarrer Omni ?',
        'Omni se ferme puis se rouvre tout seul, dans le même mode. Ça libère la mémoire (RAM) qu\'il a utilisée. Ta bibliothèque, tes réglages et tes connexions sont gardés.' +
        (running ? ' Un jeu lancé depuis Omni est en cours : il reste ouvert, mais Omni ne pourra plus suivre sa fin.' : ''), 'Redémarrer');
      if (!ok) return;
      const r = await call('restartOmni', S.console ? 'console' : 'bureau');
      if (r && r.ok === false) toast(r.message || 'Le redémarrage a échoué : ferme Omni puis rouvre-le.', true);
    } finally { restartAsking = false; }
  }
  // 1.1.3 : les raccourcis sont réglables (Options › Accessibilité) ; « Ctrl+R » et « Ctrl+F » sont ceux d'origine.
  const keysNow = () => (window.OmniKeys ? window.OmniKeys.clean(S.settings && S.settings.keys) : { restart: 'Ctrl+R', search: 'Ctrl+F' });
  function runShortcut(action) {
    if (action === 'restart') { askRestartOmni(); return true; }
    if (document.querySelector('#modal-root .modal') || document.querySelector('#onb-root .modal')) return false;
    if (action === 'console') { setConsole(!S.console); return true; }
    if (S.console || action === 'search') return false;   // la recherche a sa propre écoute ; la console a sa propre navigation
    if (action === 'sync') doSync();
    else if (action === 'add') openAddModal();
    else if (action === 'foryou' && window.OmniBureau) window.OmniBureau.openNotifs();
    else showView(action === 'options' ? 'sources' : action);
    return true;
  }
  document.addEventListener('keydown', (e) => {
    if (window.OmniKeyCapture || !window.OmniKeys) return;
    const action = window.OmniKeys.actionOf(S.settings && S.settings.keys, window.OmniKeys.fromEvent(e));
    if (action && action !== 'search' && !e.repeat && runShortcut(action)) e.preventDefault();
  }, true);

  // 1.1.3 : les autres façons de lancer un jeu sans ouvrir Omni soi-même.
  function shortcutModal(g, index) {
    const menuName = isLinux() ? 'Ajouter au menu des applications' : 'Ajouter au menu Démarrer';
    const link = 'omni://launch/' + g.id;
    openModal({
      title: 'Autres raccourcis',
      body: h('div', null,
        setRow(menuName, 'Le jeu apparaît dans le menu, et se lance par Omni.',
          h('button', { type: 'button', class: 'btn', id: 'btn-shortcut-menu', onclick: async () => { const r = await call('createShortcut', g.id, index, 'menu'); toast(r.message, !r.ok); } }, 'Ajouter')),
        setRow('Lien du jeu', 'Colle-le dans un autre programme : un clic lance le jeu (version installée d\'Omni).',
          h('button', { type: 'button', class: 'btn', id: 'btn-omni-link', onclick: async () => { const r = await call('copyText', link); toast(r && r.ok === false ? 'Copie impossible.' : 'Lien copié.', !!(r && r.ok === false)); } }, 'Copier le lien'))),
      buttons: [{ label: 'Fermer' }]
    });
  }

  // 1.1.3 (demandé) : recherche des jeux automatique ou manuelle, une case par launcher. « flush » applique ce qui ne l'est pas encore.
  async function applyDetect(off) {
    let r = await call('detectApply', off, false);
    if (r && r.needConfirm) {
      const parts = [];
      if (r.removed === 1) parts.push(I18N.t('1 jeu trouvé tout seul sera retiré de la bibliothèque (mis de côté : il revient si tu recoches).'));
      else if (r.removed) parts.push(I18N.t('{n} jeux trouvés tout seuls seront retirés de la bibliothèque (mis de côté : ils reviennent si tu recoches).', { n: r.removed }));
      if (r.disconnect.length) parts.push(I18N.t('Omni déconnectera les comptes connectés : {list}.', { list: r.disconnect.join(', ') }));
      if (!await confirmModal('Es-tu sûr de vouloir appliquer ?', parts.join(' '), 'Appliquer', true)) return false;
      r = await call('detectApply', off, true);
    }
    if (r && r.message) toast(r.message, !r.ok);
    if (r && r.ok && r.changed) {
      await refresh();
      if (r.enabled && r.enabled.length) doSync({ silent: true });   // les launchers recochés sont relus tout de suite
      if (r.reconnect && r.reconnect.length) askReconnect(r.reconnect.slice());   // 1.1.4 : sans bloquer la page des options
    }
    return !!(r && r.ok);
  }

  // 1.1.4 (demandé) : « Se reconnecter ? » Oui ouvre la fenêtre de connexion du launcher ; Non rappelle où le faire plus tard.
  async function askReconnect(names) {
    const LOGIN = { Steam: 'steamLogin', Epic: 'epicLogin', GOG: 'gogLogin', Amazon: 'amazonLogin' };
    const later = () => toast('Tu pourras avoir à te reconnecter : va dans « Connexion » quand tu veux.');
    for (const name of names) {
      const yes = await new Promise(resolve => {
        let answered = false;
        const done = v => { if (!answered) { answered = true; resolve(v); } };
        openModal({
          title: 'Se reconnecter ?',
          body: h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, I18N.t('Veux-tu te reconnecter à {name} maintenant ? Sa page de connexion s\'ouvre dans une fenêtre à part.', { name })),
          buttons: [
            { label: 'Non', id: 'reco-no', onClick: () => done(false) },
            { label: 'Oui', id: 'reco-yes', primary: true, onClick: () => done(true) }
          ],
          onClose: () => done(false)
        });
      });
      if (!yes) { later(); continue; }
      if (name === 'itch.io') { toast('Pour itch.io, colle ta clé dans « Connexion ».'); continue; }
      const res = LOGIN[name] ? await call(LOGIN[name]) : await call('webLogin', name);
      if (res && res.message) toast(res.message, !res.ok);
      if (!res || !res.ok) later(); else doSync({ silent: true });
    }
  }

  function detectPanel() {
    const off = new Set();
    let saved = '';
    const key = () => [...off].sort().join('|');
    const grid = h('div', { class: 'detect-grid', role: 'group', 'aria-label': 'Launchers à chercher' });
    const apply = h('button', { type: 'button', class: 'btn primary', id: 'btn-detect-apply', disabled: true }, 'Appliquer');
    const box = h('div', { class: 'detect-box', id: 'detect-box' },
      h('p', { class: 'status-line', style: 'margin:0' }, 'Coché : Omni cherche ces jeux tout seul. Décoché : recherche manuelle, tu ajoutes les jeux toi-même.'),
      grid, h('div', { class: 'row' }, apply));
    const draw = (names) => grid.replaceChildren(...names.map(name => h('label', { class: 'detect-item' },
      h('input', { type: 'checkbox', 'data-launcher': name, checked: !off.has(name), onchange: (e) => { if (e.target.checked) off.delete(name); else off.add(name); apply.disabled = key() === saved; } }),
      h('span', { 'data-notr': '' }, name))));
    const load = async () => {
      const r = await call('detectInfo');
      if (!r || !r.ok || !r.launchers) return;
      off.clear();
      for (const n of r.off) off.add(n);
      saved = key();
      apply.disabled = true;
      draw(r.launchers);
    };
    box.flush = async () => {
      if (key() === saved) return true;
      const ok = await applyDetect([...off]);
      if (ok) { saved = key(); apply.disabled = true; } else await load();   // annulé : les cases reviennent à ce qui est réellement appliqué
      return ok;
    };
    apply.addEventListener('click', () => { box.flush(); });
    load();
    return box;
  }

  function confirmModal(title, text, label, danger) {
    return new Promise(resolve => {
      let answered = false;
      openModal({
        title, body: h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, text),
        buttons: [
          { label: 'Annuler', onClick: () => { answered = true; resolve(false); } },
          { label, primary: !danger, danger: !!danger, onClick: () => { answered = true; resolve(true); } }
        ],
        onClose: () => { if (!answered) resolve(false); }
      });
    });
  }

  // ---------- Règles simples sur les sources ----------

  const steamId = (src) => src.launcher === 'Steam' && /^\d+$/.test(src.externalId || '');
  // 1.1 : un jeu vu par Heroic, Lutris ou Faugus (Linux) se lance par leur lien, même quand le launcher d'origine (EA, Battle.net…) n'a pas de lien de lancement.
  const viaLinuxLauncher = (src) => !!src.altLaunchUri && (src.detectedBy === 'heroic' || src.detectedBy === 'lutris' || src.detectedBy === 'faugus');
  const canLaunch = (src) => !!(src.installed && (steamId(src) || src.exe || src.launchUri || src.legendaryApp || viaLinuxLauncher(src)));
  // 1.2.2 (Linux) : EA, Ubisoft, Battle.net et Rockstar s'ouvrent par Faugus ou Lutris.
  const LINUX_STORES = ['EA', 'Ubisoft', 'Battle.net', 'Rockstar'];
  const canInstall = (src) => (steamId(src) || !!src.installUri || src.launcher === 'EA' || (isLinux() && LINUX_STORES.includes(src.launcher))) && !src.installed;
  // 1.0.1 : + les jeux GOG / Amazon installés par Omni ; 1.1.3 : sous Windows, tout jeu installé dont on connaît le dossier.
  const canUninstall = (src) => !!src.installed && (steamId(src) || src.launcher === 'Epic' || !!src.omniInstalled || src.detectedBy === 'heroic' || (isWin() && !!src.installPath));

  function playChoice(g) {
    const i = g.sources.findIndex(canLaunch);
    if (i >= 0) return { index: i, mode: 'play', label: 'Lancer avec ' + g.sources[i].launcher };
    const j = g.sources.findIndex(canInstall);
    if (j >= 0) return { index: j, mode: 'install', label: 'Installer avec ' + g.sources[j].launcher };
    return null;
  }

  async function doLaunch(g, index, mode) {
    const src = g.sources[index];
    if (mode === 'install' && src && canInstall(src)) {
      // 1.0.1 (test) : Epic, GOG et Amazon (Windows, compte connecté) s'installent depuis Omni, sans ouvrir le launcher.
      let nat = null;
      try { nat = await call('installInfo', g.id, index); } catch (e) { nat = null; }
      if (nat && nat.native && nat.active) { toast('Ce jeu est déjà en cours d\'installation.'); return { ok: true }; }
      // 1.1.2 (demandé) : quand plusieurs méthodes sont possibles, on choisit à chaque installation.
      const methods = installMethods(src, nat);
      let via = methods.length ? methods[0].id : '';
      if (methods.length > 1) { via = await methodDialog(g, src, index, methods, nat); if (!via) return; }
      // 1.1.3 : sous Linux, « Via Heroic » ouvre Heroic (avec le lien du jeu quand il le permet) ; sous Windows, voir installViaHeroic.
      if (via === 'heroic' && nat.heroic.linux) {
        const r = await call('launch', g.id, index, 'install');
        if (r.ok && r.copy) await copiedDialog(r); else toast(r.message, !r.ok);
        return r;
      }
      if (via === 'heroic') {
        const r = await call('installViaHeroic', g.id, index);
        if (r.ok && r.copy) await copiedDialog(r); else toast(r.message, !r.ok);
        if (r.ok) trayFocus();
        return r;
      }
      if (nat && nat.native && via !== 'steam' && via !== 'launcher') {
        const pick = await installNativeDialog(g, src, index, nat);
        if (!pick) return;
        const r = await call('installGame', g.id, index, pick.disk, { dlc: pick.dlc, dlcList: pick.dlcList, lang: pick.lang, proton: pick.proton });
        toast(r.message, !r.ok);
        if (r.ok) trayFocus();
        return r;
      }
      if (nat && nat.message && methods.length < 2 && (src.launcher !== 'Steam' || !S.steamHintShown)) { S.steamHintShown = S.steamHintShown || src.launcher === 'Steam'; toast(nat.message); }   // 1.0.2 : l'astuce « connecte-toi pour télécharger dans Omni » n'est donnée qu'une fois par session pour Steam
      // Sinon (Steam, EA, Battle.net…, ou pas encore connecté) : le launcher officiel s'ouvre et installe lui-même.
      const linuxStore = isLinux() && LINUX_STORES.includes(src.launcher);   // 1.2.2 : ouvert par Faugus ou Lutris, pas de fenêtre « disques »
      if (S.settings.installDialog !== false && !linuxStore) {
        const go = await installDialog(g, src, index);
        if (!go) return;
      } else if (S.settings.shortcutOnInstall === true) await call('wantShortcut', g.id, index, true);
    }
    // 2.1.7 : pour un jeu Epic ou GOG téléchargé par Omni, les sauvegardes sont regardées avant de lancer (quelques secondes).
    const saves = mode !== 'install' && mode !== 'update' && !!src && hasCloudSaves(src);
    // 1.2.13 : sous Linux, un jeu peut mettre du temps à s'afficher (préparation, Proton) : on montre tout de suite que le clic a été pris.
    if (!S.console && saves) toast(I18N.t('« {title} » : Omni regarde tes sauvegardes…', { title: g.title }));
    else if (isLinux() && !S.console && mode !== 'install' && mode !== 'update') toast(I18N.t('Lancement de « {title} »…', { title: g.title }));
    let r = await call('launch', g.id, index, mode);
    if (r.saveChoice) r = await answerSaveChoice(g, r.saveChoice, mode);
    if (r.ok && r.copy) await copiedDialog(r); else toast(r.message, !r.ok);   // le nom du jeu est copié pour la recherche du launcher
    if (r.ok && mode !== 'install') refresh();
    return r;
  }

  // 1.1.4 (demandé) : quand le nom du jeu est copié, une fenêtre qui reste affichée explique où le coller (Ctrl + V).
  async function copiedDialog(r) {
    await call('copyText', r.copy);
    openModal({
      title: 'Nom du jeu copié',
      body: [h('p', { style: 'margin:0;line-height:1.6' }, r.message), h('p', { class: 'copied-name', 'data-notr': '' }, r.copy)],
      buttons: [
        { label: 'Copier à nouveau', id: 'copied-again', onClick: () => { call('copyText', r.copy); toast('Nom copié.'); return true; } },
        { label: 'OK', id: 'copied-ok', primary: true, onClick: () => {} }
      ]
    });
  }

  // 1.1.2 (demandé) : les façons d'installer ce jeu sur ce PC (la première est celle proposée d'office).
  function installMethods(src, nat) {
    if (!nat) return [];
    if (src.launcher === 'Steam') {
      return !nat.native ? [] : [
        // 1.1.4 (demandé) : « Via Omni » en premier.
        { id: 'aurelia', label: 'Via Omni', text: 'Omni télécharge le jeu lui-même avec Aurelia (le moteur utilisé par Heroic), sans ouvrir Steam.' },
        { id: 'steam', label: 'Via Steam', text: 'Steam s\'ouvre et installe le jeu.' }
      ].filter(m => m.id !== 'steam' || nat.client !== false);   // 1.2.2 : sans Steam sur le PC, pas de « Via Steam »
    }
    const list = [];
    if (nat.native) list.push({ id: 'omni', label: 'Directement dans Omni', text: 'Omni télécharge et installe le jeu lui-même, sans ouvrir le launcher.' });
    if (nat.heroic) list.push({ id: 'heroic', label: 'Via Heroic', text: nat.heroic.linux ? 'Heroic s\'ouvre et installe le jeu (la même boutique doit y être connectée).' : 'Heroic s\'ouvre et le nom du jeu est copié : tu le colles dans la recherche de Heroic (Ctrl + V) et tu cliques « Installer » (même boutique connectée).', version: nat.heroic.version });
    // 1.1.3 (demandé) : le launcher officiel (Epic Games Launcher, GOG Galaxy, Amazon Games) reste toujours proposé à côté.
    if (list.length && !isLinux()) list.push({ id: 'launcher', label: src.launcher === 'Epic' ? 'Via Epic Games Launcher' : 'Via ' + launcherApp(src.launcher), text: 'Le launcher officiel s\'ouvre et installe le jeu (il doit être installé sur ce PC).' });
    return list;
  }

  // Résout l'identifiant de la méthode choisie, ou null.
  function methodDialog(g, src, index, methods, nat) {
    return new Promise(resolve => {
      let answered = false, modalRef = null;
      const done = (v) => { if (!answered) { answered = true; resolve(v); } };
      const shortcut = shortcutCheck(g, index);
      const buttons = methods.map(m => h('button', { type: 'button', class: 'method', id: 'inst-via-' + m.id, onclick: () => { shortcut.apply(); done(m.id); modalRef.close(); } },
        h('b', null, m.label), h('span', null, m.text), m.version ? h('span', { class: 'ver' }, 'Heroic ' + m.version) : null));
      modalRef = openModal({
        title: 'Comment installer « ' + g.title + ' » ?',
        body: [h('div', { class: 'method-list' }, buttons), !nat.native && nat.message ? h('p', { class: 'dl-line', style: 'margin:0' }, nat.message) : null, shortcut.el],
        buttons: [{ label: 'Annuler', id: 'inst-via-cancel', onClick: () => done(null) }],
        onClose: () => done(null)
      });
      requestAnimationFrame(() => { const b = $('#inst-via-' + methods[0].id); if (b) b.focus(); });
    });
  }

  // 1.1.2 : « Créer un raccourci sur le Bureau », proposé au moment d'installer (le dernier choix est gardé). Le raccourci est créé quand le jeu est installé.
  function shortcutCheck(g, index) {
    const input = h('input', { id: 'inst-shortcut', type: 'checkbox', checked: S.settings.shortcutOnInstall === true });
    return {
      el: h('label', { class: 'check' }, input, h('span', null, 'Créer un raccourci sur le Bureau quand le jeu sera installé')),
      apply: () => {
        const on = !!input.checked;
        if (on !== (S.settings.shortcutOnInstall === true)) { S.settings.shortcutOnInstall = on; call('saveSettings', { shortcutOnInstall: on }); }
        return call('wantShortcut', g.id, index, on);
      }
    };
  }

  // 1.1.4 : « Installer aussi les DLC » : coché d'office ; la liste des DLC possédés permet d'en décocher. Sans liste lisible, tous.
  function dlcChooser(g, launcher) {
    const all = h('input', { id: 'inst-dlc', type: 'checkbox', checked: true });
    const note = h('p', { class: 'dl-line', id: 'inst-dlc-note', style: 'margin:0;color:var(--text2)', 'aria-live': 'polite' }, 'Lecture de la liste de tes DLC…');
    const list = h('div', { class: 'inst-dlc-list', id: 'inst-dlc-list', role: 'group', 'aria-label': 'DLC à installer', hidden: true });
    const el = h('div', { class: 'inst-dlcs' }, h('label', { class: 'check' }, all, h('span', null, 'Installer aussi les DLC que je possède (ils prennent de la place en plus)')), note, list);
    let boxes = [];
    all.addEventListener('change', () => { for (const b of boxes) b.disabled = !all.checked; });
    call('gameDlcs', g.id).then((r) => {
      if (!el.isConnected) return;
      const group = r && r.ok && (r.groups || []).find(x => x.launcher === launcher);
      const items = group && group.items ? group.items.filter(x => x.owned !== false && (launcher !== 'Epic' || x.app)) : null;
      if (!items) { note.textContent = 'La liste des DLC n\'a pas pu être lue : tous ceux que tu possèdes seront installés si la case est cochée.'; return; }
      if (!items.length) { el.hidden = true; all.checked = false; return; }
      note.textContent = 'Décoche ceux que tu ne veux pas.';
      boxes = items.map((x) => {
        const b = h('input', { type: 'checkbox', checked: true, value: x.id, id: 'inst-dlc-' + x.id });
        b.disabled = !all.checked;
        list.appendChild(h('label', { class: 'check' }, b, h('span', { 'data-notr': '' }, x.name),
          x.bonus ? h('span', { class: 'dlc-bonus' }, 'bonus, pas du jeu') : null));
        return b;
      });
      list.hidden = false;
    }).catch(() => { note.textContent = 'La liste des DLC n\'a pas pu être lue : tous ceux que tu possèdes seront installés si la case est cochée.'; });
    return {
      el,
      value: () => {
        if (!all.checked) return { dlc: false, dlcList: null };
        const on = boxes.filter(b => b.checked).map(b => b.value);
        if (boxes.length && on.length === boxes.length) return { dlc: true, dlcList: null };
        return boxes.length ? { dlc: on.length > 0, dlcList: on } : { dlc: true, dlcList: null };
      }
    };
  }

  // ---------- 1.0.1 (test) : installation intégrée (Epic, GOG, Amazon) ----------

  const STORE_NAME = { Epic: 'Epic Games', GOG: 'GOG', Amazon: 'Amazon Games', Steam: 'Steam' };

  // Fenêtre « Installer » : on choisit le disque ; le jeu ira dans « Omni Games » sur ce disque. Résout l'identifiant du disque, ou null.
  // ----- 1.2.2 : Proton (Linux) -----
  const PROTON_SOURCE = { steam: 'Steam', flatpak: 'Steam (Flatpak)', systeme: 'Système', heroic: 'Heroic', lutris: 'Lutris', omni: 'Omni', valve: 'Steam' };

  // La liste déroulante commune : « automatique », les Proton trouvés, puis ceux qu'on peut télécharger.
  function protonSelect(id, info, value) {
    const sel = h('select', { id, class: 'select' });
    sel.appendChild(h('option', { value: '' }, info.steam ? 'Laisser Steam choisir' : (info.auto ? 'Automatique (' + info.auto + ')' : 'Automatique')));
    for (const t of info.list || []) sel.appendChild(h('option', { value: t.id }, t.label + ' — ' + (PROTON_SOURCE[t.source] || t.source)));
    for (const d of info.downloads || []) sel.appendChild(h('option', { value: 'download:' + d.kind }, 'Télécharger ' + d.label + (d.kind === 'ge' ? ' (conseillé)' : '')));
    const values = Array.from(sel.options).map(o => o.value);
    if (value && !values.includes(value)) sel.appendChild(h('option', { value }, value + ' (le plus récent)'));
    sel.value = value || (info.none && values.includes('download:ge') ? 'download:ge' : '');
    return sel;
  }

  async function protonDialog(g, index) {
    const r = await call('protonForGame', g.id, index);
    if (!r || !r.ok) { toast('Le choix de Proton n\'est pas disponible pour ce jeu.', true); return; }
    const sel = protonSelect('pg-proton', r, r.selected);
    openModal({
      title: 'Proton pour « ' + g.title + ' »',
      body: [
        h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, r.steam
          ? 'Steam lance ce jeu : ton choix est écrit dans Steam, quand Steam est fermé. Si le jeu a une version Linux et que tu choisis un Proton, Steam prendra la version Windows.'
          : 'Omni lance ce jeu avec le Proton choisi.'),
        h('label', { class: 'check' }, h('span', null, 'Version de Proton'), sel),
        r.pending ? h('p', { class: 'status-line', style: 'margin:0' }, 'Ce choix attend : ferme Steam, puis lance le jeu depuis Omni.') : null,
        h('p', { class: 'status-line', style: 'margin:0' }, S.console ? 'Pour télécharger un autre Proton : Options › Outils.' : 'Pour télécharger un autre Proton : Options › Proton.')
      ],
      buttons: [
        { label: 'Annuler', id: 'proton-cancel' },
        { label: 'Enregistrer', id: 'proton-save', primary: true, onClick: () => { call('protonSetGame', g.id, index, sel.value).then(res => { toast(res.message, !res.ok); refresh(); }); } }
      ]
    });
  }

  // Le bouton « Proton » n'a de sens que sous Linux, pour un jeu Windows installé.
  const hasProtonChoice = (src) => isLinux() && !!src.installed && src.os !== 'linux'
    && (steamId(src) || (['Epic', 'GOG', 'Amazon'].includes(src.launcher) && (!!src.omniInstalled || !!src.legendaryApp)));

  function protonLine(job) {
    if (job.phase === 'download' && job.total) return job.label + ' : téléchargement ' + Math.floor(job.done / job.total * 100) + ' %';
    if (job.phase === 'extract') return job.label + ' : installation… (quelques minutes)';
    return job.label + ' : préparation…';
  }

  function onProton(p) {
    if (!p) return;
    const was = S.protonJob;
    S.protonJob = p.job || null;
    if (was && !p.job && p.message) toast(p.message);
    renderBusy();
    if (S.paintProton) S.paintProton();
  }

  // Options › Outils : les Proton trouvés, le Proton par défaut et les téléchargements.
  function buildProtonCard() {
    const list = h('div', { class: 'conn-list', id: 'proton-list' }, h('div', { class: 'status-line' }, 'Recherche des Proton…'));
    const selBox = h('div', { id: 'proton-default-box' });
    const actions = h('div', { class: 'conn-actions', id: 'proton-downloads' });
    const msg = h('div', { class: 'status-line', id: 'proton-msg', 'aria-live': 'polite' });
    const card = setCard('Proton (jeux Windows sous Linux)',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Proton fait tourner les jeux Windows sous Linux. Omni montre ceux déjà sur ton PC (Steam, système, Heroic, Lutris) et peut télécharger les plus connus depuis leur page officielle, avec vérification.'),
      setRow('Proton par défaut', 'Pour les jeux Epic, GOG et Amazon lancés par Omni. Les jeux Steam gardent le réglage de Steam.', selBox),
      list, actions, msg);
    const reload = async (force) => {
      let st = null;
      try { st = await call('protonState', !!force); } catch (e) { st = null; }
      if (!st || !card.isConnected) return;
      clear(list); clear(selBox); clear(actions);
      const sel = protonSelect('proton-default', { auto: st.auto, list: st.list.filter(t => t.kind !== 'valve') }, st.selected);
      sel.addEventListener('change', async () => { const r = await call('protonSetDefault', sel.value); toast(r.message, !r.ok); });
      selBox.appendChild(sel);
      if (!st.list.length) list.appendChild(h('div', { class: 'status-line', id: 'proton-none' }, 'Aucun Proton trouvé sur ce PC.'));
      for (const t of st.list) {
        list.appendChild(h('div', { class: 'conn-row proton-row' },
          h('div', { class: 'conn-info' }, h('div', { class: 'conn-name', 'data-notr': '' }, t.label), h('div', { class: 'status-line' }, PROTON_SOURCE[t.source] || t.source)),
          t.removable ? h('div', { class: 'conn-actions' }, h('button', {
            type: 'button', class: 'btn small proton-remove',
            onclick: async () => {
              if (!(await confirmModal('Supprimer ce Proton ?', '« ' + t.label + ' » est retiré de ton PC. Les jeux qui l\'utilisaient prendront un autre Proton.', 'Supprimer', true))) return;
              const r = await call('protonRemove', t.id);
              toast(r.message, !r.ok);
              reload(true);
            }
          }, 'Supprimer')) : null));
      }
      paint(st.job);
      if (!st.job) msg.textContent = st.message || '';
      for (const k of st.kinds) {
        actions.appendChild(h('button', {
          type: 'button', class: 'btn proton-get', 'data-kind': k.kind, disabled: !!st.job,
          onclick: async () => { const r = await call('protonDownload', k.kind); msg.textContent = r.message; if (r.ok) reload(); }
        }, 'Télécharger le dernier ' + k.label));
      }
      if (st.job) actions.appendChild(h('button', { type: 'button', class: 'btn', id: 'proton-stop', onclick: () => call('protonCancel') }, 'Annuler le téléchargement'));
    };
    const paint = (job) => { if (job) msg.textContent = protonLine(job); };
    let was = false;
    S.paintProton = () => {
      if (!card.isConnected) return;
      if (S.protonJob) { paint(S.protonJob); if (!was) reload(); was = true; }
      else { was = false; reload(true); }
    };
    onLeavePage(() => { S.paintProton = null; });
    setTimeout(() => reload(true), 0);
    return card;
  }

  // 1.2.6 : les launchers installés ou manquants (Options et écran de bienvenue). Une installation ne part que sur un clic.
  function buildLaunchersCard(opts) {
    const sys = h('p', { class: 'status-line', style: 'margin:0', id: 'launchers-system' }, '');
    const list = h('div', { class: 'conn-list', id: 'launchers-list' }, h('div', { class: 'status-line' }, 'Recherche des launchers…'));
    const terms = h('p', { class: 'status-line', style: 'margin:0', id: 'launchers-terms', hidden: true }, '');
    const msg = h('div', { class: 'status-line', id: 'launchers-msg', 'aria-live': 'polite' });
    const steamBox = h('div', { id: 'launchers-steam' });
    const refresh = h('button', { type: 'button', class: 'btn', id: 'launchers-refresh', onclick: () => reload() }, 'Actualiser');
    // 1.2.7 (demandé) : dire clairement quels jeux ont besoin de leur launcher pour démarrer (selon le magasin et le système).
    const own = 'Epic, GOG et Amazon : pas besoin de leur launcher pour un jeu téléchargé avec Omni (sauf les jeux qui demandent celui de leur éditeur).';
    const needs = isLinux()
      ? ['Jeux Steam : Steam doit être installé.',
        'EA, Ubisoft, Battle.net et Rockstar : leur launcher doit être installé dans Faugus Launcher ou Lutris.',
        'Un jeu installé avec Heroic, Faugus ou Lutris a besoin de ce programme.', own]
      : ['Steam, EA, Ubisoft, Battle.net, Rockstar et Xbox : le launcher doit être installé, sinon le jeu ne démarre pas.', own];
    const must = h('div', { class: 'notice launcher-must', id: 'launchers-must' },
      h('strong', null, 'Important : pour lancer un jeu, il faut souvent son launcher.'),
      h('ul', null, needs.map(t => h('li', null, t))));
    const card = setCard(opts && opts.welcome ? null : 'Launchers de jeux', must, sys, list, terms, msg, h('div', { class: 'row' }, refresh), steamBox);
    card.id = 'panel-launchers';
    const failed = new Set();   // installations qui n'ont pas abouti : la page officielle est proposée en plus
    const openPage = async (id) => { const r = await call('launchersPage', id); if (r && r.ok === false) toast(r.message, true); };
    const install = async (it, btn) => {
      list.querySelectorAll('button.launcher-get').forEach(b => { b.disabled = true; });
      btn.textContent = 'Installation…';
      msg.textContent = 'Installation de ' + it.name + ' en cours… cela peut prendre plusieurs minutes.';
      let r = null;
      try { r = await call('launchersInstall', it.id); } catch (e) { r = null; }
      if (!r) r = { ok: false, message: 'L\'installation n\'a pas pu démarrer.' };
      if (r.ok) failed.delete(it.id); else failed.add(it.id);
      toast(r.message, !r.ok);
      if (!card.isConnected) return;
      msg.textContent = r.message;
      await reload();
    };
    const row = (it, running) => {
      const actions = [];
      if (!it.installed && it.action === 'install') {
        const btn = h('button', { type: 'button', class: 'btn small primary launcher-get', 'data-id': it.id, disabled: !!running }, running === it.id ? 'Installation…' : 'Installer');
        btn.addEventListener('click', () => install(it, btn));
        actions.push(btn);
      }
      if (!it.installed && (it.action === 'page' || failed.has(it.id))) actions.push(h('button', { type: 'button', class: 'btn small launcher-page', 'data-id': it.id, onclick: () => openPage(it.id) }, 'Ouvrir la page officielle'));
      return h('div', { class: 'conn-row launcher-row', 'data-id': it.id },
        h('div', { class: 'conn-info' },
          h('div', { class: 'conn-name', 'data-notr': '' }, it.name),
          h('div', { class: 'status-line launcher-state' }, it.installed ? (it.how === 'Flatpak' ? '✓ Installé (Flatpak)' : '✓ Installé') : 'Pas installé'),
          !it.installed && it.about ? h('div', { class: 'status-line' }, it.about) : null,
          it.warn ? h('div', { class: 'status-line' }, it.warn) : null),
        actions.length ? h('div', { class: 'conn-actions' }, actions) : null);
    };
    let poll = 0;
    const reload = async () => {
      clearTimeout(poll);
      let st = null;
      try { st = await call('launchersList'); } catch (e) { st = null; }
      if (!card.isConnected) return;
      clear(list); clear(steamBox);
      if (!st || !st.ok) { list.appendChild(h('div', { class: 'status-line' }, 'Impossible de regarder les launchers : appuie sur « Actualiser ».')); return; }
      sys.textContent = 'Système détecté : ' + st.system;
      // 2.0.1 (demandé) : après le premier démarrage du PC, les launchers déjà installés ne sont pas reproposés (ils sont juste nommés).
      const hide = !!(opts && opts.hideInstalled), hidden = hide ? st.items.filter(it => it.installed) : [];
      for (const it of st.items) if (!(hide && it.installed)) list.appendChild(row(it, st.running));
      if (hidden.length) list.appendChild(h('div', { class: 'status-line', id: 'launchers-hidden' }, h('span', null, 'Déjà installés, donc masqués :'), ' ', h('span', { 'data-notr': '' }, hidden.map(it => it.name).join(', '))));
      const missing = st.items.filter(it => !it.installed);
      if (st.cachy && missing.length) list.appendChild(h('div', { class: 'status-line launcher-tip' }, 'Sur CachyOS, « Installer » suffit. Pour tout avoir d\'un coup, Proton-CachyOS compris : « CachyOS Hello » › « Install Gaming packages », puis « Actualiser ».'));
      if (st.bazzite && missing.length) list.appendChild(h('div', { class: 'status-line launcher-tip' }, 'Sur Bazzite, Steam et Lutris sont déjà livrés avec le système : « Installer » ajoute Heroic ou Faugus Launcher.'));
      terms.hidden = !missing.length;
      if (!missing.length) terms.textContent = '';
      else if (st.platform === 'win32') terms.textContent = st.tool
        ? 'Omni installe avec « winget », l\'outil de Windows. En cliquant sur « Installer », tu acceptes les conditions de l\'éditeur du launcher. Windows peut te demander une autorisation.'
        : 'L\'outil « winget » de Windows n\'a pas été trouvé : le bouton ouvre la page officielle.';
      else if (st.method === 'pacman') terms.textContent = 'Installation avec les logiciels du système. Le système te demande ton mot de passe : Omni ne le voit jamais. En cliquant sur « Installer », tu acceptes les conditions de l\'éditeur du launcher.';
      else terms.textContent = st.tool
        ? 'Installation avec Flatpak, pour ton compte seulement, sans mot de passe. En cliquant sur « Installer », tu acceptes les conditions de l\'éditeur du launcher.'
        : 'Flatpak n\'a pas été trouvé sur ce système : le bouton ouvre la page officielle.';
      if (!missing.length) msg.textContent = msg.textContent || 'Tous les launchers de la liste sont installés.';
      const steam = st.items.find(it => it.id === 'steam');
      if (steam && steam.installed) steamBox.appendChild(switchRow('s-steamquiet', 'Ouvrir Steam caché quand Omni démarre', 'Steam s\'ouvre en arrière-plan, sans sa fenêtre : il est déjà prêt quand tu lances un jeu. Rien ne change s\'il est déjà ouvert.', !!S.settings.steamQuietStart,
        (e) => { S.settings.steamQuietStart = e.target.checked; call('saveSettings', { steamQuietStart: e.target.checked }); }));
      if (st.running) poll = setTimeout(() => { if (card.isConnected) reload(); }, 4000);
    };
    setTimeout(() => reload(), 0);
    return card;
  }

  function installNativeDialog(g, src, index, nat) {
    return new Promise(resolve => {
      const name = STORE_NAME[src.launcher] || src.launcher;
      const isSteam = src.launcher === 'Steam';   // 1.0.2 (test) : Steam télécharge dans une bibliothèque Steam existante du disque choisi
      const libOf = (d) => ((d.steam && d.steam.libraries) || []).find(x => (isLinux() ? /^\// : /^[A-Za-z]:[\\/]/).test(x)) || '';
      const protonSel = nat && nat.proton ? protonSelect('inst-proton', nat.proton, src.proton) : null;   // 1.2.2 : Linux
      const box = h('div', { class: 'disk-list', id: 'inst-disks' }, h('div', { class: 'status-line' }, 'Lecture de tes disques…'));
      const sizeLine = h('p', { class: 'dl-line', id: 'inst-size', style: 'margin:0', 'aria-live': 'polite' }, 'Place nécessaire : calcul en cours…');
      const pathLine = h('p', { class: 'dl-line', id: 'inst-path', style: 'margin:0;color:var(--text2)' }, '');
      const intro = h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, isSteam
        ? 'Omni va télécharger le jeu lui-même, avec ton compte Steam, sans ouvrir Steam. Il ira dans une bibliothèque Steam du disque que tu choisis : Steam le verra comme installé, et tu le lanceras (et inviteras tes amis) avec Steam, comme d\'habitude.'
        : 'Omni va télécharger et installer le jeu lui-même, avec ton compte ' + name + ', sans ouvrir le launcher. Choisis le disque : le jeu ira dans le dossier « Omni Games » de ce disque.');
      let answered = false;
      let disks = null;
      let diskError = '';
      let need = null;
      let chosen = null;
      const done = (v) => { if (!answered) { answered = true; resolve(v); } };
      const shortcut = shortcutCheck(g, index);
      // 1.1.3 : DLC possédés (Epic, GOG) et langue du jeu (GOG, quand le jeu en propose plusieurs).
      const hasDlc = src.launcher === 'Epic' || src.launcher === 'GOG';
      // 1.1.4 (demandé) : DLC cochés d'office, avec le choix un par un ; ceux qui n'ajoutent pas de jeu (bande-son, artbook…) sont signalés.
      const dlcUi = hasDlc ? dlcChooser(g, src.launcher) : null;
      const langSel = h('select', { id: 'inst-lang', class: 'select' });
      const langRow = h('label', { class: 'check', id: 'inst-lang-row', hidden: true }, h('span', null, 'Langue du jeu'), langSel);
      if (src.launcher === 'GOG') {
        call('installLangs', g.id, index).then(r => {
          if (!r || !r.ok || !r.languages || r.languages.length < 2) return;
          for (const code of r.languages) {
            let name = code;
            try { name = new Intl.DisplayNames([I18N.locale()], { type: 'language' }).of(code) || code; } catch (e) { name = code; }
            langSel.appendChild(h('option', { value: code }, name));
          }
          langSel.value = r.lang || r.languages[0];
          langRow.hidden = false;
        }).catch(() => {});
      }
      const hasRoom = (d) => !need || !need.ok || d.free >= need.bytes;
      const fits = (d) => hasRoom(d) && (!isSteam || !!libOf(d));
      const best = () => { const c = (disks || []).filter(fits); return c.length ? c.reduce((a, d) => (d.free > a.free ? d : a)) : null; };
      const paintSize = () => {
        if (!sizeLine.isConnected) return;
        if (need === null) { sizeLine.textContent = 'Place nécessaire : calcul en cours…'; return; }
        if (!need.ok) { sizeLine.textContent = 'Place nécessaire : non indiquée (l\'installation s\'arrêtera si le disque est trop petit).'; return; }
        sizeLine.textContent = 'Place nécessaire : ' + fmtGo(need.bytes) + (need.downloadBytes ? ' (téléchargement : ' + fmtGo(need.downloadBytes) + ')' : '') + '.';
      };
      const paintDisks = () => {
        if (!box.isConnected) return;
        clear(box);
        if (diskError) { box.appendChild(h('div', { class: 'status-line' }, diskError)); return; }
        if (!disks) { box.appendChild(h('div', { class: 'status-line' }, 'Lecture de tes disques…')); return; }
        if (!disks.length) { box.appendChild(h('div', { class: 'status-line' }, 'Aucun disque trouvé.')); return; }
        if (chosen && !fits(chosen)) chosen = null;
        if (!chosen) chosen = best();
        const needed = need && need.ok ? need.bytes : 0;
        for (const d of disks) {
          const ok = fits(d);
          const noLib = isSteam && !libOf(d);
          const row = diskRow(d, {
            compact: true,
            tag: noLib ? 'Pas de bibliothèque Steam' : !ok ? 'Place insuffisante' : (d === chosen ? 'Disque choisi' : ''),
            note: noLib ? 'Pour installer ici, ajoute d\'abord une bibliothèque Steam sur ce disque : Steam › Paramètres › Stockage › « + ».'
              : !ok ? 'Il manque environ ' + fmtGo(needed - d.free) + ' sur ce disque.' : '',
            off: !ok,
            onPick: ok ? (x) => { chosen = x; paintDisks(); } : null,
            pickLabel: d === chosen ? 'Choisi ✓' : 'Choisir ›'
          });
          if (d === chosen) row.classList.add('on');
          box.appendChild(row);
        }
        pathLine.textContent = chosen
          ? (isSteam ? 'Bibliothèque Steam : ' + libOf(chosen) : 'Dossier d\'installation : ' + (nat && nat.dirs && nat.dirs[chosen.id] ? nat.dirs[chosen.id] : chosen.mount + 'Omni Games\\' + src.launcher))
          : (isSteam && !disks.some(libOf) ? 'Aucun de tes disques n\'a de bibliothèque Steam : ajoutes-en une dans Steam (Paramètres › Stockage), puis reviens ici.' : '');
      };
      openModal({
        title: 'Installer « ' + g.title + ' »', body: [intro,
          // 1.2.2 (Linux) : version Linux quand elle existe ; sinon la version Windows avec le Proton choisi.
          nat && nat.build === 'linux' ? h('p', { class: 'dl-line', id: 'inst-linux', style: 'margin:0' }, 'Ce jeu a une version Linux : c\'est elle qui est installée.')
            : nat && (nat.dirs || nat.proton) ? h('p', { class: 'dl-line', id: 'inst-linux', style: 'margin:0' }, nat.dirs && !nat.runner ? 'Attention : ni « umu-launcher » ni Wine n\'ont été trouvés. Le jeu se téléchargera, mais il faudra en installer un pour le lancer.' : 'Version Windows : le jeu tournera avec Proton ou Wine. Tous les jeux ne marchent pas sous Linux.') : null,
          protonSel ? h('label', { class: 'check', id: 'inst-proton-row' }, h('span', null, 'Version de Proton'), protonSel) : null,
          sizeLine, box, pathLine,
          dlcUi ? dlcUi.el : null,
          langRow, shortcut.el],
        buttons: [
          { label: 'Annuler', id: 'inst-cancel', onClick: () => done(null) },
          { label: 'Installer', id: 'inst-go', primary: true, onClick: () => {
            // 1.2.3 : sans disque utilisable, on le dit (avant, le bouton ne faisait rien).
            if (!chosen) { toast(!disks ? 'Patiente : je lis encore tes disques.' : isSteam && !disks.some(libOf) ? 'Installation impossible : aucune bibliothèque Steam trouvée sur tes disques.' : 'Installation impossible : aucun disque n\'a assez de place.', true); return true; }
            shortcut.apply(); done(Object.assign(dlcUi ? dlcUi.value() : { dlc: false }, { disk: chosen.id, lang: langRow.hidden ? '' : langSel.value, proton: protonSel ? protonSel.value : undefined })); } }
        ],
        onClose: () => done(null)
      });
      call('storageOverview').then(r => {
        if (!r || !r.ok) diskError = (r && r.message) || 'Je n\'ai pas pu lire la liste de tes disques.';
        else disks = r.disks.filter(d => d.kind !== 'removable' && d.mount);
        paintDisks();
      }).catch(() => { diskError = 'Je n\'ai pas pu lire la liste de tes disques.'; paintDisks(); });
      call('requiredSpace', g.id, index, isSteam || src.launcher === 'GOG').then(r => { need = r && r.ok ? r : { ok: false }; paintSize(); paintDisks(); })
        .catch(() => { need = { ok: false }; paintSize(); paintDisks(); });
    });
  }

  // ----- Panneau « Téléchargements » (en bas à droite) : les installations d'Omni + celles que Steam fait (lecture seule) -----

  const TRAY_KEEP_MS = 15000;     // une installation terminée reste affichée 15 s
  const trayHidden = new Set();   // installations terminées que la personne a fermées
  const trayFirstSeenDone = new Map();
  let trayTimer = null;

  function fmtSpeed(b) {
    const n = Number(b) || 0;
    return (n / 1048576).toFixed(1).replace('.', ',') + '\u00A0Mo/s';
  }
  function fmtEta(sec) {
    const s = Number(sec) || 0;
    if (s < 60) return I18N.t('moins d\'une minute');
    if (s < 3600) return I18N.t('{n} min', { n: Math.max(1, Math.round(s / 60)) });
    return I18N.t('{h} h {m} min', { h: Math.floor(s / 3600), m: Math.round((s % 3600) / 60) });
  }

  function trayRows() {
    const out = [];
    const now = Date.now();
    for (const it of (S.installs && S.installs.items) || []) {
      if (it.state === 'waiting' || it.state === 'running' || it.state === 'paused') { out.push(it); continue; }
      if (trayHidden.has(it.id)) continue;
      if (!trayFirstSeenDone.has(it.id)) trayFirstSeenDone.set(it.id, now);
      // erreur et avertissement restent jusqu'à fermeture ; le reste disparaît tout seul
      if ((it.state === 'error' || it.warning) || now - trayFirstSeenDone.get(it.id) < TRAY_KEEP_MS) out.push(it);
    }
    out.push(...steamClientRows());
    return out.slice(0, 6);
  }

  // Téléchargements faits par le client Steam (lecture seule). 1.0.2 : si Omni télécharge déjà ce jeu lui-même, on ne l'affiche pas deux fois.
  function steamClientRows() {
    const mine = new Set(((S.installs && S.installs.items) || []).filter(i => i.launcher === 'Steam' && (i.state === 'waiting' || i.state === 'running')).map(i => String(i.appId)));
    const out = [];
    for (const it of (S.steamDl && S.steamDl.items) || []) {
      if (mine.has(String(it.appid))) continue;
      out.push({
        id: 'steam-' + it.appid, launcher: 'Steam', title: it.name || ('Steam ' + it.appid), readonly: true,
        state: it.state === 'paused' ? 'paused' : (it.state === 'running' ? 'running' : 'waiting'),
        percent: it.bytesTotal > 0 ? Math.max(0, Math.min(100, it.bytesDone / it.bytesTotal * 100)) : null,
        speed: it.speed || 0, etaSeconds: it.etaSeconds, bytesDone: it.bytesDone || 0
      });
    }
    return out;
  }

  function trayMeta(it) {
    const bits = [];
    const over = it.state === 'done' || it.state === 'error' || it.state === 'canceled';
    if (!over && it.mode === 'update') bits.push('Mise à jour');
    if (!over && it.mode === 'repair') bits.push('Vérification des fichiers');
    if (it.state === 'waiting') bits.push(it.readonly ? 'Steam prépare le téléchargement…' : (it.message || 'En attente'));
    else if (it.state === 'paused') {
      bits.push(it.readonly ? 'En pause dans Steam' : (it.message || 'En pause'));
      if (!it.readonly && typeof it.percent === 'number') bits.push(Math.round(it.percent) + (I18N.isEn() ? '%' : '\u00A0%'));
    } else if (it.state === 'running') {
      if (typeof it.percent === 'number') bits.push(Math.round(it.percent) + (I18N.isEn() ? '%' : '\u00A0%'));
      else bits.push(it.bytesDone > 0 ? I18N.t('{size} reçus', { size: fmtGo(it.bytesDone) }) : 'Démarrage…');
      if (it.speed > 0) bits.push(fmtSpeed(it.speed));
      if (it.etaSeconds > 0) bits.push(I18N.t('reste {eta}', { eta: fmtEta(it.etaSeconds) }));
    } else if (it.state === 'done') bits.push(it.message || 'Installé ✓');
    else bits.push(it.message || (it.state === 'canceled' ? 'Annulé' : 'Échec'));
    return bits.join(' · ');
  }

  function renderTray() {
    let tray = document.getElementById('dl-tray');
    const rows = S.view === 'downloads' ? [] : trayRows();   // 1.0.2 : la page « Téléchargements » montre déjà tout : pas de petit panneau en plus
    if (!rows.length) { if (tray) tray.remove(); placeBusy(); return; }
    if (!tray) { tray = h('div', { id: 'dl-tray', class: 'dl-tray', role: 'region', 'aria-label': 'Téléchargements' }); document.body.appendChild(tray); }
    clear(tray);
    tray.appendChild(h('div', { class: 'dl-head' }, h('span', { class: 'dl-title' }, 'Téléchargements')));
    for (const it of rows) {
      const over = it.state === 'done' || it.state === 'error' || it.state === 'canceled';
      const pct = typeof it.percent === 'number' ? it.percent : null;
      tray.appendChild(h('div', { class: 'dl-item dl-' + it.state + (it.warning ? ' dl-warn' : ''), 'data-dl': it.id },
        h('div', { class: 'dl-top' },
          h('span', { class: 'dl-name', title: it.title }, it.title),
          h('span', { class: 'dl-store' }, it.launcher),
          !it.readonly && !over ? (it.state === 'paused'
            ? h('button', { type: 'button', class: 'dl-x dl-resume', 'aria-label': 'Reprendre', title: 'Reprendre', onclick: () => { call('installResume', it.id).catch(() => {}); } }, icon('play', 14))
            : h('button', { type: 'button', class: 'dl-x dl-pause', 'aria-label': 'Mettre en pause', title: 'Mettre en pause', onclick: () => { call('installPause', it.id).catch(() => {}); } }, icon('pause', 14))) : null,
          !it.readonly && !over ? h('button', { type: 'button', class: 'dl-x dl-cancel', 'aria-label': 'Annuler l\'installation', title: 'Annuler', onclick: () => { call('installCancel', it.id).catch(() => {}); } }, icon('close', 14)) : null,
          over ? h('button', { type: 'button', class: 'dl-x', 'aria-label': 'Fermer', title: 'Fermer', onclick: () => { trayHidden.add(it.id); renderTray(); } }, icon('close', 14)) : null),
        !over ? h('div', { class: 'dl-bar' + (pct === null && it.state === 'running' ? ' indet' : '') }, h('div', { class: 'dl-fill', style: pct === null ? '' : 'width:' + pct.toFixed(1) + '%' })) : null,
        h('div', { class: 'dl-meta' }, trayMeta(it))));
    }
    placeBusy();
    // L'affichage d'un résultat terminé s'efface tout seul : on repasse un peu plus tard.
    if (!trayTimer && rows.some(r => r.state === 'done' || r.state === 'canceled')) {
      trayTimer = setTimeout(() => { trayTimer = null; renderTray(); }, TRAY_KEEP_MS + 500);
    }
  }

  function onInstalls(p) {
    if (!p || !Array.isArray(p.items)) return;
    S.installs = p;
    rememberFinished(p.items);
    renderTray();
    paintDownloads();
    paintDlBadge();
  }

  function trayFocus() { call('installsList').then(onInstalls).catch(() => {}); }

  // ---------- 1.0.2 (test) : page « Téléchargements » (bureau et menu du mode console) ----------
  // Montre ce qui se télécharge (Omni + client Steam, ce dernier en lecture seule) et ce qui s'est terminé depuis le démarrage d'Omni.

  const dlHistory = new Map();   // identifiant → téléchargement terminé, dans l'ordre d'arrivée (le plus ancien en premier)
  const DL_HISTORY_MAX = 30;

  function rememberFinished(items) {
    for (const it of items) {
      if (it.state !== 'done' && it.state !== 'error' && it.state !== 'canceled') continue;
      if (!dlHistory.has(it.id)) dlHistory.set(it.id, Object.assign({ at: Date.now() }, it));
      else Object.assign(dlHistory.get(it.id), it);
    }
    while (dlHistory.size > DL_HISTORY_MAX) dlHistory.delete(dlHistory.keys().next().value);
  }

  // Les téléchargements en cours ou en attente : ceux d'Omni d'abord, puis ceux du client Steam.
  function dlActiveRows() {
    const mine = ((S.installs && S.installs.items) || []).filter(i => i.state === 'waiting' || i.state === 'running' || i.state === 'paused');
    return mine.concat(steamClientRows());
  }

  // Petite pastille « nombre en cours » sur l'entrée du menu (bureau) : mise à jour sans redessiner le menu.
  function paintDlBadge() {
    const b = document.querySelector('#side [data-nav="downloads"] .dl-badge');
    const n = dlActiveRows().length;
    if (b) { b.textContent = n ? String(n) : ''; b.hidden = !n; }
    if (S.view === 'accueil' && window.OmniBureau) window.OmniBureau.paintDownload();
  }

  // 1.4.5 : la ligne du bureau (vignette du jeu, nom et avancement, boutons à droite).
  function dlRow(cls, key, game, name, lines, actions) {
    const thumb = game ? h('button', { type: 'button', class: 'dl-thumb-btn', 'aria-label': I18N.t('Voir la fiche de {g}', { g: game.title }), title: 'Voir le jeu', onclick: () => openGame(game.id) }, coverNode(game, 'dl-thumb', true))
      : h('span', { class: 'dl-thumb' }, h('span', { class: 'initial', 'data-notr': '' }, String(name || '?').slice(0, 1).toUpperCase()));
    return h('li', { class: 'dl-card dl-row' + cls, 'data-dl': key }, thumb, h('div', { class: 'dl-mid' }, lines), h('div', { class: 'dl-card-actions' }, actions));
  }

  function dlCardDesk(it) {
    const over = it.state === 'done' || it.state === 'error' || it.state === 'canceled';
    const pct = typeof it.percent === 'number' ? it.percent : null;
    const game = it.gameId ? S.games.find(g => g.id === it.gameId) : null;
    const choice = game && it.state === 'done' ? playChoice(game) : null;
    const round = (cls, label, text, run) => h('button', { type: 'button', class: 'btn dl-round ' + cls, 'aria-label': label, title: label, onclick: run }, text);
    return dlRow(' dl-' + it.state + (it.warning ? ' dl-warn' : ''), it.id, game, it.title, [
      h('div', { class: 'dl-card-top' },
        h('span', { class: 'dl-card-name', title: it.title, 'data-notr': '' }, it.title),
        h('span', { class: 'dl-store', 'data-notr': '' }, it.launcher),
        it.readonly ? h('span', { class: 'dl-note' }, 'Téléchargé par le client Steam') : null),
      h('div', { class: 'dl-meta' }, trayMeta(it)),
      !over ? h('div', { class: 'dl-bar' + (pct === null && it.state === 'running' ? ' indet' : '') }, h('div', { class: 'dl-fill', style: pct === null ? '' : 'width:' + pct.toFixed(1) + '%' })) : null
    ], [
      !it.readonly && it.state === 'waiting' ? h('button', { type: 'button', class: 'btn dl-first-btn', onclick: () => { call('installFirst', it.id).catch(() => {}); } }, 'Passer en premier') : null,
      !it.readonly && !over && it.state !== 'paused' ? round('dl-pause-btn', 'Mettre en pause', icon('pause', 18), () => { call('installPause', it.id).catch(() => {}); }) : null,
      !it.readonly && it.state === 'paused' ? round('primary dl-resume-btn', 'Reprendre', icon('play', 18), () => { call('installResume', it.id).catch(() => {}); }) : null,
      !it.readonly && !over ? round('dl-cancel-btn', 'Annuler le téléchargement', icon('close', 18), () => { call('installCancel', it.id).catch(() => {}); }) : null,
      it.state === 'error' ? h('button', { type: 'button', class: 'btn dl-retry-btn', onclick: () => { dlHistory.delete(it.id); call('installResume', it.id).catch(() => {}); } }, 'Réessayer') : null,
      over && choice && choice.mode === 'play' ? h('button', { type: 'button', class: 'btn dl-play-btn', onclick: () => doLaunch(game, choice.index, choice.mode) }, icon('play', 16), 'Jouer') : null,
      over && game && !(choice && choice.mode === 'play') ? h('button', { type: 'button', class: 'btn dl-see-btn', onclick: () => openGame(game.id) }, 'Voir le jeu') : null
    ]);
  }

  // Mode console (1.4.5, maquette « ConsoleTelechargements ») : une grande ligne par jeu, jaquette à gauche, pourcentage à droite.
  const dlPctText = it => (it.state === 'done' ? 'Prêt à jouer' : it.state === 'waiting' || it.state === 'queued' ? 'En attente' : it.state === 'paused' ? 'En pause'
    : typeof it.percent === 'number' ? Math.round(it.percent) + ' %' : '');
  function dlCard(it, finished) {
    if (!S.console) return dlCardDesk(it);
    const over = it.state === 'done' || it.state === 'error' || it.state === 'canceled';
    const pct = typeof it.percent === 'number' ? it.percent : null;
    const game = it.gameId ? S.games.find(g => g.id === it.gameId) : null;
    return dlRow(' dl-' + it.state + (it.warning ? ' dl-warn' : ''), it.id, game, it.title, [
      h('div', { class: 'dl-card-top' },
        h('span', { class: 'dl-card-name', title: it.title, 'data-notr': '' }, it.title),
        h('span', { class: 'dl-store', 'data-notr': '' }, it.launcher),
        it.readonly ? h('span', { class: 'dl-note' }, 'Téléchargé par le client Steam') : null),
      h('div', { class: 'dl-meta' }, trayMeta(it)),
      !over ? h('div', { class: 'dl-bar' + (pct === null && it.state === 'running' ? ' indet' : '') }, h('div', { class: 'dl-fill', style: pct === null ? '' : 'width:' + pct.toFixed(1) + '%' })) : null
    ], [
      h('span', { class: 'dl-pct' }, dlPctText(it)),
      !it.readonly && !over && it.state !== 'paused' ? h('button', { type: 'button', class: 'btn small dl-pause-btn', onclick: () => { call('installPause', it.id).catch(() => {}); } }, 'Mettre en pause') : null,
      !it.readonly && it.state === 'paused' ? h('button', { type: 'button', class: 'btn small primary dl-resume-btn', onclick: () => { call('installResume', it.id).catch(() => {}); } }, 'Reprendre') : null,
      !it.readonly && it.state === 'waiting' ? h('button', { type: 'button', class: 'btn small dl-first-btn', onclick: () => { call('installFirst', it.id).catch(() => {}); } }, 'Passer en premier') : null,
      it.state === 'error' ? h('button', { type: 'button', class: 'btn small dl-retry-btn', onclick: () => { dlHistory.delete(it.id); call('installResume', it.id).catch(() => {}); } }, 'Réessayer') : null,
      !it.readonly && !over ? h('button', { type: 'button', class: 'btn small dl-cancel-btn', onclick: () => { call('installCancel', it.id).catch(() => {}); } }, 'Annuler le téléchargement') : null,
      over && game ? h('button', { type: 'button', class: 'btn small dl-see-btn', onclick: () => openGame(game.id) }, 'Voir le jeu') : null
    ]);
  }

  function paintDownloads() {
    const box = document.getElementById('dl-page');
    if (!box || !box.isConnected) return;
    const act = dlActiveRows();
    const done = [...dlHistory.values()].reverse();
    const sig = act.map(i => i.id + ':' + i.state).join('|') + '#' + done.map(i => i.id + ':' + i.state).join('|') + '#' + (S.updates || []).map(u => u.gameId + u.index).join('|');
    if (box.dataset.sig === sig) {
      // Même liste : on met seulement à jour les barres et les textes (rien ne bouge, le focus reste où il est).
      for (const it of act) {
        const el = box.querySelector('[data-dl="' + cssId(it.id) + '"]');
        if (!el) continue;
        const fill = el.querySelector('.dl-fill');
        if (fill && typeof it.percent === 'number') fill.style.width = it.percent.toFixed(1) + '%';
        const meta = el.querySelector('.dl-meta');
        if (meta) meta.textContent = trayMeta(it);
        const share = el.querySelector('.dl-pct');
        if (share) share.textContent = dlPctText(it);
      }
      return;
    }
    box.dataset.sig = sig;
    const a = document.activeElement;
    const keepId = a && box.contains(a) && a.closest('[data-dl]') ? a.closest('[data-dl]').getAttribute('data-dl') : '';
    const keepCls = a && box.contains(a) ? '.' + ([...a.classList].find(c => /^dl-.*-btn$/.test(c)) || 'dl-cancel-btn') : '';
    clear(box);
    const desk = !S.console;
    box.appendChild(h('h2', { class: 'dl-sec' }, desk ? 'En cours' : 'Téléchargements en cours'));
    if (!act.length) {
      box.appendChild(h('p', { class: 'status-line dl-empty', id: 'dl-empty' }, 'Aucun téléchargement en cours. Pour en lancer un, ouvre la fiche d\'un jeu non installé et clique sur « Installer ».'));
    } else {
      box.appendChild(h('ul', { class: 'dl-list', id: 'dl-active' }, act.map(it => dlCard(it, false))));
    }
    const ups = S.updates || [];
    if (ups.length) {
      box.appendChild(h('div', { class: 'dl-sec-row' }, h('h2', { class: 'dl-sec' }, desk ? I18N.t('Mises à jour ({n})', { n: ups.length }) : 'Mises à jour disponibles'),
        ups.length > 1 ? h('button', { type: 'button', class: 'btn small dl-all-btn' + (desk ? ' primary' : ''), id: 'dl-up-all', onclick: async () => { for (const u of ups.slice()) await startMaintain(u.gameId, u.index, 'update'); } }, 'Tout mettre à jour') : null));
      box.appendChild(h('ul', { class: 'dl-list', id: 'dl-updates' }, ups.map(u => desk ? dlRow('', 'up-' + u.gameId + '-' + u.index, S.games.find(g => g.id === u.gameId), u.title,
        [h('div', { class: 'dl-card-top' }, h('span', { class: 'dl-card-name', 'data-notr': '' }, u.title), h('span', { class: 'dl-store', 'data-notr': '' }, u.launcher))],
        [h('button', { type: 'button', class: 'btn dl-up-btn', onclick: () => startMaintain(u.gameId, u.index, 'update') }, 'Mettre à jour')]) : h('li', { class: 'dl-card', 'data-dl': 'up-' + u.gameId + '-' + u.index },
        h('div', { class: 'dl-card-top' }, h('span', { class: 'dl-card-name' }, u.title), h('span', { class: 'dl-store' }, u.launcher)),
        h('div', { class: 'dl-card-actions' },
          h('button', { type: 'button', class: 'btn small primary dl-up-btn', onclick: () => startMaintain(u.gameId, u.index, 'update') }, 'Mettre à jour'),
          h('button', { type: 'button', class: 'btn small dl-see-btn', onclick: () => openGame(u.gameId) }, 'Voir le jeu'))))));
    }
    if (done.length) {
      box.appendChild(h('div', { class: 'dl-sec-row' },
        h('h2', { class: 'dl-sec' }, desk ? 'Terminés' : 'Terminés depuis le lancement d\'Omni'),
        h('button', { type: 'button', class: 'btn small dl-clear-btn', id: 'dl-clear', onclick: () => { dlHistory.clear(); paintDownloads(); } }, 'Effacer la liste')));
      box.appendChild(h('ul', { class: 'dl-list', id: 'dl-done' }, done.map(it => dlCard(it, true))));
    }
    // Le focus reste sur le même téléchargement (même bouton), sinon sur le premier bouton de la page : la manette ne perd pas la main.
    let el = keepId ? box.querySelector('[data-dl="' + cssId(keepId) + '"] ' + (keepCls || 'button')) : null;
    if (!el && keepCls) el = box.querySelector(keepCls) || box.querySelector('button');
    if (el) el.focus({ preventScroll: true });
  }
  const cssId = (v) => String(v).replace(/["\\]/g, '\\$&');

  // ---------- 1.1.3 : mises à jour et vérification des jeux gérés par Omni ----------
  async function loadUpdates() {
    try { const r = await call('pendingUpdates'); S.updates = (r && r.ok && r.updates) || []; } catch (e) { S.updates = []; }
    paintDownloads();
  }

  async function startMaintain(gameId, index, mode, opts) {
    let r;
    try { r = await call('maintain', gameId, index, mode, opts || {}); } catch (e) { r = { ok: false, message: 'Impossible pour le moment.' }; }
    toast((r && r.message) || (r && r.ok ? 'Fait.' : 'Impossible pour le moment.'), !(r && r.ok));
    if (r && r.ok) { S.updates = (S.updates || []).filter(u => !(u.gameId === gameId && u.index === index)); trayFocus(); paintDownloads(); }
    return r;
  }

  // ---------- 1.1.3 : DLC possédés ou non, sur la fiche (bureau et console), jeu installé ou pas ----------
  const DLC_STORES = ['Steam', 'Epic', 'GOG'];   // les seules boutiques qui donnent la liste

  async function loadDlcs(gameId, force) {
    S.dlc = S.dlc || {};
    if (S.dlc[gameId] && S.dlc[gameId].loading) return;
    S.dlc[gameId] = { loading: true };
    let r;
    try { r = await call('gameDlcs', gameId, !!force); } catch (e) { r = null; }
    S.dlc[gameId] = r && r.ok ? { data: r, at: Date.now() } : { failed: true, at: Date.now() };
    redrawDlc(gameId);
  }

  function redrawDlc(gameId) {
    if (S.view !== 'game' || S.detailId !== gameId) return;
    const old = $(S.console ? '#c-panel-dlc' : '#dlc-panel');
    const g = S.games.find(x => x.id === gameId);
    if (!old || !g) return;
    const inside = old.contains(document.activeElement);
    const fresh = dlcPanel(g);
    old.replaceWith(fresh);
    if (inside) { const b = fresh.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
  }

  // 1.1.4 : une page précise dans « Boutiques » (jeux offerts, liste de souhaits). Le programme n'accepte que les pages de la boutique elle-même.
  function openShopPage(shop, url) {
    S.shopId = shop;
    S.shopTab = '';
    S.shopPage = url || '';
    S.shopQuery = '';
    showView('shops');
  }

  async function openDlcPage(gameId, launcher, dlcId) {
    const r = await call('openDlc', gameId, launcher, dlcId);
    if (!r || !r.ok) { toast((r && r.message) || 'Page boutique introuvable.', true); return; }
    if (!r.shop) return;
    S.shopId = r.shop;
    S.shopTab = '';
    S.shopPage = r.url;
    S.shopQuery = '';
    showView('shops');
  }

  function dlcGroup(g, group, many) {
    const items = group.items || [];
    const known = items.filter(x => x.owned !== null);
    const mine = items.filter(x => x.owned === true).length;
    const count = !items.length ? '' : known.length ? I18N.t('{n} possédés sur {total}', { n: mine, total: items.length }) : I18N.t('{total} DLC', { total: items.length });
    const idx = g.sources.findIndex(x => x.launcher === group.launcher && x.installed && x.omniInstalled);
    const out = [];
    if (many || count) out.push(h('div', { class: 'dlc-head' }, h('span', null, many ? group.launcher : ''), h('span', { class: 'dlc-count' }, count)));
    if (group.items && !items.length) out.push(h('div', { class: 'status-line dlc-none' }, 'Aucun DLC pour ce jeu.'));
    if (items.length) {
      // 1.1.4 (demandé) : toute la liste est là, elle défile (plus de bouton « Voir les N DLC »).
      out.push(h('ul', { class: 'dlc-list' }, items.map(x => h('li', null, h('button', {
        type: 'button', class: 'dlc-item' + (x.owned === true ? ' on' : ''), title: 'Voir la page boutique', 'data-dlc': x.id,
        onclick: () => openDlcPage(g.id, group.launcher, x.id)
      }, h('span', { class: 'dlc-name' }, x.name), h('span', { class: 'dlc-tag' }, x.owned === true ? 'Possédé' : x.owned === false ? 'Non possédé' : 'Inconnu'))))));
    }
    if (idx >= 0 && mine > 0 && (group.launcher === 'Epic' || group.launcher === 'GOG')) {
      out.push(h('button', { type: 'button', class: 'btn small dlc-install', onclick: () => startMaintain(g.id, idx, 'repair', { dlc: true }) }, 'Installer mes DLC'));
    }
    if (group.hint) out.push(h('div', { class: 'status-line dlc-hint' }, group.hint));
    if (group.error) out.push(h('div', { class: 'status-line dlc-hint' }, group.error),
      h('button', { type: 'button', class: 'btn small dlc-retry', onclick: () => loadDlcs(g.id, true) }, 'Réessayer'));
    return out;
  }

  // Le cadre « DLC » de la fiche ; null quand le jeu n'est ni sur Steam, ni sur Epic, ni sur GOG.
  function dlcPanel(g) {
    if (!g.sources.some(x => DLC_STORES.includes(x.launcher) && x.externalId)) return null;
    const st = (S.dlc || {})[g.id];
    if (!st || (st.at && Date.now() - st.at > 10 * 60 * 1000)) setTimeout(() => loadDlcs(g.id), 0);
    let body;
    if (st && st.data) body = st.data.groups.flatMap(x => dlcGroup(g, x, st.data.groups.length > 1));
    else if (st && st.failed) body = [h('div', { class: 'status-line' }, 'La liste des DLC n\'a pas pu être lue (Internet ?).'), h('button', { type: 'button', class: 'btn small dlc-retry', onclick: () => loadDlcs(g.id, true) }, 'Réessayer')];
    else body = [h('div', { class: 'status-line', 'aria-live': 'polite' }, 'Lecture des DLC…')];
    return h('section', { class: S.console ? 'c-panel c-panel-wide dlc-panel' : 'panel dlc-panel', id: S.console ? 'c-panel-dlc' : 'dlc-panel' }, h('h2', { class: 'display' }, 'DLC'), body);
  }

  // Les boutons « Mettre à jour » / « Vérifier les fichiers » d'un jeu installé par Omni.
  function maintainIndex(g) { return g.sources.findIndex(x => x.installed && x.omniInstalled); }

  // Options des téléchargements (page « Téléchargements »).
  function downloadOptions() {
    const opt = (key, def, title, desc) => {
      const on = def ? S.settings[key] !== false : S.settings[key] === true;
      return setRow(title, desc, switchCtl('dl-opt-' + key, on, (e) => { S.settings[key] = !!e.target.checked; call('saveSettings', { [key]: !!e.target.checked }); }, title));
    };
    const check = h('button', {
      type: 'button', class: 'btn', id: 'dl-check',
      onclick: async () => {
        check.disabled = true;
        check.textContent = 'Recherche en cours…';
        let r;
        try { r = await call('checkUpdates'); } catch (e) { r = null; }
        check.disabled = false;
        check.textContent = 'Chercher les mises à jour';
        if (!r || !r.ok) { toast('La recherche n\'a pas marché.', true); return; }
        S.updates = r.updates || [];
        await refresh();
        if (S.view !== 'downloads') return;
        toast(r.failed.length ? 'Certaines boutiques n\'ont pas répondu : vérifie ta connexion.' : (S.updates.length ? 'Mises à jour trouvées.' : 'Tous les jeux gérés par Omni sont à jour.'), !!r.failed.length);
      }
    }, 'Chercher les mises à jour');
    return h('section', { class: 'panel', id: 'dl-options' }, h('h2', { class: 'display' }, 'Réglages des téléchargements'),
      setRow('Mises à jour des jeux', 'Pour les jeux qu\'Omni installe lui-même (les autres sont mis à jour par leur launcher).', check),
      opt('dlAutoUpdate', false, 'Mettre à jour les jeux automatiquement', 'Une fois par jour, les mises à jour trouvées sont ajoutées aux téléchargements.'),
      opt('dlResume', true, 'Reprendre les téléchargements au démarrage', 'Après une fermeture d\'Omni ou une extinction du PC. Désactivé : ils restent en pause.'),
      opt('dlSlow', false, 'Télécharger doucement', 'Une seule connexion à la fois, pour laisser Internet aux autres. Ce n\'est pas une limite précise en Mo/s : les boutiques ne le permettent pas.'),
      opt('dlNotify', true, 'Me prévenir à la fin', 'Une notification quand un téléchargement finit ou s\'arrête.'));
  }

  function renderDownloads() {
    const main = $('#main');
    const options = downloadOptions();
    // 1.4.5 : au bureau, les réglages restent rangés derrière un bouton (maquette validée).
    let toggle = null;
    if (!S.console) {
      options.hidden = !S.dlSettingsOpen;
      toggle = h('button', { type: 'button', class: 'btn', id: 'dl-settings-btn', 'aria-expanded': S.dlSettingsOpen ? 'true' : 'false', onclick: () => {
        S.dlSettingsOpen = !S.dlSettingsOpen;
        options.hidden = !S.dlSettingsOpen;
        toggle.setAttribute('aria-expanded', S.dlSettingsOpen ? 'true' : 'false');
        if (S.dlSettingsOpen) options.scrollIntoView({ block: 'nearest' });
      } }, 'Réglages');
    }
    main.appendChild(pageHead('Téléchargements', S.console ? 'Les jeux que Omni télécharge (Steam, Epic, GOG, Amazon) et ceux que le client Steam télécharge.' : null, undefined, toggle ? [toggle] : null));
    if (toggle) main.appendChild(options);
    main.appendChild(h('div', { class: 'dl-page', id: 'dl-page', 'aria-live': 'polite' }));
    if (!toggle) main.appendChild(options);
    loadUpdates();
    call('installsList').then(r => { if (r && Array.isArray(r.items)) { S.installs = r; rememberFinished(r.items); } paintDownloads(); }).catch(() => paintDownloads());
    paintDownloads();
  }

  // ---------- Stockage : disques, espace libre, place prise par Steam et Epic ----------

  function fmtGo(bytes) {
    const n = Number(bytes) || 0;
    if (n > 0 && n < 1073741824) return Math.max(1, Math.round(n / 1048576)) + '\u00A0Mo';
    const parts = (n / 1073741824).toFixed(1).split('.');
    return parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0') + ',' + parts[1] + '\u00A0Go';
  }

  function diskName(d) {
    if (/^[A-Z]:$/.test(d.id)) return (d.label || 'Disque') + ' (' + d.id + ')';
    return d.label || d.mount || d.id;
  }

  function plural(n, one, many) { return I18N.plural(n, one, many); }   // 1.0 : « 3 jeux » / « 3 games » selon la langue

  // compact = juste le nom, la barre et la place libre (fenêtre d'installation)
  function diskRow(d, opts) {
    const o = opts || {};
    const pct = (v) => d.total ? Math.max(0, Math.min(100, v / d.total * 100)) : 0;
    const parts = o.compact
      ? [['Utilisé', d.used, 'var(--dash)']]
      : [['Steam', d.steam.bytes, dotColor('Steam')], ['Epic', d.epic.bytes, dotColor('Epic')], ['Autres fichiers', d.other, 'var(--dash)']];
    const bar = h('div', {
        class: 'bar', role: 'img',
        'aria-label': diskName(d) + ' : ' + fmtGo(d.free) + ' libres sur ' + fmtGo(d.total)
      },
      parts.filter(p => p[1] > 0).map(p => h('div', { style: 'width:' + pct(p[1]).toFixed(2) + '%;background:' + p[2], title: p[0] + ' : ' + fmtGo(p[1]) })));
    const head = h('div', { class: 'disk-head' },
      h('span', { class: 'disk-name' }, diskName(d), o.tag ? h('span', { class: 'disk-tag' }, o.tag) : null),
      h('span', { class: 'disk-free' }, fmtGo(d.free) + ' libres sur ' + fmtGo(d.total)),
      o.onPick ? h('span', { class: 'disk-act' }, o.pickLabel || 'Installer ici ›') : null);
    const kids = [head, bar];
    if (!o.compact) {
      kids.push(h('div', { class: 'disk-legend' },
        h('span', null, h('span', { class: 'sw', style: 'background:' + dotColor('Steam') }), 'Steam : ' + fmtGo(d.steam.bytes) + (d.steam.games ? ' (' + plural(d.steam.games, 'jeu', 'jeux') + ')' : '')),
        h('span', null, h('span', { class: 'sw', style: 'background:' + dotColor('Epic') }), 'Epic : ' + fmtGo(d.epic.bytes) + (d.epic.games ? ' (' + plural(d.epic.games, 'jeu', 'jeux') + ')' : '')),
        h('span', null, h('span', { class: 'sw', style: 'background:var(--dash)' }), 'Autres fichiers : ' + fmtGo(d.other)),
        h('span', null, h('span', { class: 'sw', style: 'background:var(--sel);border:1px solid var(--border)' }), 'Libre : ' + fmtGo(d.free))));
    }
    if (o.note) kids.push(h('div', { class: 'disk-note' }, o.note));
    else if (!o.compact && d.steam.libraries && d.steam.libraries.length) kids.push(h('div', { class: 'disk-note' }, (d.steam.libraries.length > 1 ? 'Bibliothèques Steam : ' : 'Bibliothèque Steam : ') + d.steam.libraries.join(' · ')));
    const row = h('div', { class: 'disk-row' + (o.onPick ? ' pick' : '') + (o.off ? ' off' : ''), 'data-disk': d.id }, kids);
    if (o.off) row.setAttribute('aria-disabled', 'true');
    if (o.onPick) {
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');
      row.setAttribute('aria-label', 'Installer sur ' + diskName(d) + ' (' + fmtGo(d.free) + ' libres)');
      row.addEventListener('click', () => o.onPick(d));
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onPick(d); } });
    }
    return row;
  }

  // Nom du programme qui s'ouvre pour installer ou lancer un jeu de ce launcher.
  const LAUNCHER_APP = { Steam: 'Steam', Epic: 'Epic Games', GOG: 'GOG Galaxy', Amazon: 'Amazon Games', EA: 'EA app', Ubisoft: 'Ubisoft Connect', 'Battle.net': 'Battle.net', Xbox: 'Xbox', Rockstar: 'Rockstar Games Launcher' };
  const launcherApp = name => LAUNCHER_APP[name] || name;
  // « de Steam », « d'Epic Games », « d'EA app »…
  const deApp = name => { const n = launcherApp(name); return /^[AEIOUYÉÈ]/i.test(n) ? 'd\'' + n : 'de ' + n; };

  // Fenêtre affichée avant d'installer un jeu (Steam, Epic, GOG…). Résout true si on continue vers le launcher.
  // La place nécessaire est affichée quand elle est connue ; un disque trop petit est signalé.
  function installDialog(g, src, index) {
    return new Promise(resolve => {
      const isSteam = src.launcher === 'Steam';
      const box = h('div', { class: 'disk-list', id: 'inst-disks' }, h('div', { class: 'status-line' }, 'Lecture de tes disques…'));
      const sizeLine = h('p', { class: 'dl-line', id: 'inst-size', style: 'margin:0', 'aria-live': 'polite' }, 'Place nécessaire : calcul en cours…');
      const skip = h('input', { id: 'inst-skip', type: 'checkbox' });
      let intro;
      if (isSteam) intro = 'Steam va s\'ouvrir et te demandera lui-même sur quel disque installer le jeu : Omni ne peut pas le choisir à sa place. Voici la place disponible sur tes disques. Pour en ajouter un à Steam : Steam › Paramètres › Stockage › Ajouter un disque.';
      else if (src.launcher === 'Epic') intro = 'Le launcher Epic Games va s\'ouvrir et te proposer d\'installer le jeu. C\'est lui qui choisit le disque, et le jeu sera bien reconnu par le launcher Epic. Voici la place disponible sur tes disques.';
      else if (src.launcher === 'EA') intro = 'L\'application EA va s\'ouvrir sur ta bibliothèque : trouve « ' + g.title + ' » et clique sur sa flèche de téléchargement. C\'est elle qui choisit l\'endroit. Voici la place disponible sur tes disques.';
      else intro = launcherApp(src.launcher) + ' va s\'ouvrir et te proposera d\'installer le jeu : c\'est lui qui choisit l\'endroit. Voici la place disponible sur tes disques.';
      let answered = false;
      let disks = null;   // disques proposés (null = lecture en cours)
      let diskError = '';
      let need = null;    // null = calcul en cours, { ok:false } = inconnue
      const done = (v) => { if (!answered) { answered = true; resolve(v); } };
      const body = [h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, intro), sizeLine, box];
      const shortcut = shortcutCheck(g, index);
      body.push(shortcut.el);
      body.push(h('label', { class: 'check' }, skip, h('span', null, 'Ne plus afficher ce rappel (modifiable dans ' + (S.console ? 'Système › Stockage' : 'Options › Mon PC et mises à jour › Stockage') + ')')));
      const buttons = [{ label: 'Annuler', id: 'inst-cancel', onClick: () => done(false) }];
      buttons.push({
        label: 'Ouvrir ' + launcherApp(src.launcher), id: 'inst-go', primary: true,
        onClick: () => {
          if (skip.checked) { S.settings.installDialog = false; call('saveSettings', { installDialog: false }); }
          shortcut.apply();
          done(true);
        }
      });
      openModal({ title: 'Installer « ' + g.title + ' »', body, buttons, onClose: () => done(false) });

      const paintSize = () => {
        if (!sizeLine.isConnected) return;
        if (need === null) { sizeLine.textContent = 'Place nécessaire : calcul en cours…'; return; }
        if (!need.ok) { sizeLine.textContent = 'Place nécessaire : non indiquée. Vérifie dans la fenêtre ' + deApp(src.launcher) + ' qu\'elle tient dans la place libre.'; return; }
        sizeLine.textContent = need.kind === 'editeur'
          ? 'Place nécessaire : environ ' + fmtGo(need.bytes) + ' (indiquée par l\'éditeur sur la page Steam).'
          : 'Place nécessaire : ' + fmtGo(need.bytes) + (need.downloadBytes ? ' (téléchargement : ' + fmtGo(need.downloadBytes) + ')' : '') + '.';
      };
      const paintDisks = () => {
        if (!box.isConnected) return;
        clear(box);
        if (diskError) { box.appendChild(h('div', { class: 'status-line' }, diskError)); return; }
        if (!disks) { box.appendChild(h('div', { class: 'status-line' }, 'Lecture de tes disques…')); return; }
        if (!disks.length) { box.appendChild(h('div', { class: 'status-line' }, 'Aucun disque trouvé.')); return; }
        const needed = need && need.ok ? need.bytes : 0;
        const fits = (d) => !needed || d.free >= needed;
        const candidates = disks.filter(fits);
        const best = candidates.length > 1 ? candidates.reduce((a, c) => (c.free > a.free ? c : a)) : null;
        for (const d of disks) {
          const ok = fits(d);
          box.appendChild(diskRow(d, {
            compact: true,
            tag: !ok ? 'Place insuffisante' : (d === best ? 'Le plus de place libre' : ''),
            note: [!ok ? 'Il manque environ ' + fmtGo(needed - d.free) + ' sur ce disque.' : '', isSteam ? 'Bibliothèque Steam : ' + d.steam.libraries.join(' · ') : ''].filter(Boolean).join(' · '),
            off: !ok
          }));
        }
        if (isSteam) box.appendChild(h('div', { class: 'status-line' }, 'Seuls les disques déjà ajoutés à Steam sont listés.'));
      };

      call('storageOverview').then(r => {
        if (!r || !r.ok) { diskError = (r && r.message) || 'Je n\'ai pas pu lire la liste de tes disques.'; }
        else {
          let list = r.disks.filter(d => d.kind !== 'removable');
          if (isSteam) {
            const hosting = list.filter(d => d.steam.libraries.length);
            if (hosting.length) list = hosting;
          }
          disks = list;
        }
        paintDisks();
      }).catch(() => { diskError = 'Je n\'ai pas pu lire la liste de tes disques.'; paintDisks(); });
      call('requiredSpace', g.id, index).then(r => { need = r && r.ok ? r : { ok: false }; paintSize(); paintDisks(); })
        .catch(() => { need = { ok: false }; paintSize(); paintDisks(); });
    });
  }

  // Suivi des téléchargements Steam : gardé seulement pour la fiche « Guide » du mode console (il n'y a plus d'onglet Téléchargements :
  // les installations et mises à jour se suivent dans les launchers officiels).
  function onSteamDl(p) {
    if (!p) return;
    S.steamDl = p;
    renderTray();   // 1.0.1 : les téléchargements de Steam s'affichent aussi dans le panneau « Téléchargements »
    paintDownloads(); paintDlBadge();   // 1.0.2 : et dans la page « Téléchargements »
  }

  function onLibraryChanged() { refresh(); }

  // Le panneau « Système » est construit avant d'être posé dans la page : on lui passe donc ses éléments plutôt que de les chercher dans la page.
  async function loadStorageInto(box, btn) {
    if (!box) return;
    if (btn) btn.disabled = true;
    clear(box);
    box.appendChild(h('div', { class: 'status-line' }, 'Lecture de tes disques…'));
    let r;
    try { r = await call('storageOverview'); } catch (e) { r = null; }
    if (!box.isConnected) return;
    if (btn) btn.disabled = false;
    clear(box);
    if (!r || !r.ok) {
      box.appendChild(h('div', { class: 'status-line' }, (r && r.message) || 'Je n\'ai pas pu lire la liste de tes disques.'));
      return;
    }
    if (!r.disks.length) box.appendChild(h('div', { class: 'status-line' }, 'Aucun disque trouvé.'));
    for (const d of r.disks) box.appendChild(diskRow(d));
    for (const w of r.warnings || []) box.appendChild(h('div', { class: 'status-line' }, w));
  }

  // 1.1.4 : « Avec Omni » (sans ouvrir Steam) ou « Avec Steam ». Retourne 'omni', 'steam' ou null.
  function uninstallSteamChoice(title, g) {
    return new Promise(resolve => {
      let answered = false;
      const done = v => { if (!answered) { answered = true; resolve(v); } };
      openModal({
        title: title + ' ?',
        body: h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, 'Les fichiers de « ' + g.title + ' » seront supprimés de ton disque. Avec Omni, Steam ne s\'ouvre pas ; s\'il est déjà ouvert, il le verra désinstallé après son prochain redémarrage.'),
        buttons: [
          { label: 'Annuler', id: 'unin-cancel', onClick: () => done(null) },
          { label: 'Avec Steam', id: 'unin-steam', onClick: () => done('steam') },
          { label: 'Désinstaller avec Omni', id: 'unin-omni', danger: true, onClick: () => done('omni') }
        ],
        onClose: () => done(null)
      });
    });
  }

  async function doUninstall(g, index) {
    const src = g.sources[index];
    if (!src) return;
    const title = 'Désinstaller « ' + g.title + ' »';
    const info = message => openModal({ title, body: h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, message), buttons: [{ label: 'OK', primary: true }] });
    // 1.1.3 : on demande d'abord comment ce jeu peut être désinstallé sur ce PC (launcher présent ou non).
    if (isWin() && !src.omniInstalled && !src.legendaryApp) toast('Je regarde comment désinstaller ce jeu…');
    const plan = await call('uninstallPlan', g.id, index);
    if (!plan || !plan.ok) { toast((plan && plan.message) || 'La désinstallation n\'est pas disponible ici.', true); return; }
    if (plan.kind === 'none') { info(plan.message); return; }
    let text = '';
    let button = 'Désinstaller';
    // 1.1.4 (demandé) : Steam présent et Omni connecté pour les téléchargements : deux façons au choix.
    if (plan.kind === 'steam' && plan.omni) {
      const how = await uninstallSteamChoice(title, g);
      if (!how) return;
      const r = await call('uninstall', g.id, index, how === 'omni' ? 'aurelia' : undefined);
      toast(r.message, !r.ok);
      if (r.ok) refresh();
      return;
    }
    if (plan.kind === 'steam') text = 'Steam va s\'ouvrir pour désinstaller « ' + g.title + ' » : les fichiers du jeu seront supprimés de ton disque. Tu pourras le réinstaller quand tu veux.';
    else if (plan.kind === 'heroic') text = 'Heroic va s\'ouvrir : désinstalle « ' + g.title + ' » depuis sa fiche dans Heroic.';
    else if (plan.kind === 'aurelia' && plan.viaOmni) text = 'Omni désinstalle « ' + g.title + ' » lui-même, sans ouvrir Steam. Les fichiers du jeu seront supprimés de ton disque. Si Steam est ouvert, il le verra désinstallé après son prochain redémarrage.';
    else if (plan.kind === 'aurelia') text = 'Steam n\'est pas installé sur ce PC : Omni désinstalle « ' + g.title + ' » avec Aurelia. Les fichiers du jeu seront supprimés de ton disque.';
    else if (plan.kind === 'uninstaller') text = 'Le désinstalleur de « ' + plan.name + ' » va s\'ouvrir (Windows peut te demander une autorisation). Suis ses étapes.';
    else if (plan.kind === 'trash') {
      text = 'Aucun désinstalleur n\'a été trouvé. Omni met le dossier du jeu à la Corbeille : « ' + plan.path + ' ». Les sauvegardes rangées dans ce dossier partent avec. Tu peux tout récupérer depuis la Corbeille.';
      button = 'Mettre à la Corbeille';
    } else text = 'Les fichiers de « ' + g.title + ' » seront supprimés de ton disque' + (plan.path ? ' (dossier : ' + plan.path + ')' : '') + '. Si le jeu garde ses sauvegardes dans son dossier, elles seront supprimées aussi. Tu pourras le réinstaller quand tu veux.';
    const ok = await confirmModal(title + ' ?', text, button, true);
    if (!ok) return;
    const confirmed = plan.kind === 'uninstaller' || plan.kind === 'trash' || plan.kind === 'aurelia' ? plan.kind : undefined;
    const r = await call('uninstall', g.id, index, confirmed);
    toast(r.message, !r.ok);
    if (r.ok) refresh();
  }

  // ---------- Structure commune ----------

  function renderChrome() {
    const nav = $('#nav');
    clear(nav);
    // 1.4.4 (demandé) : nouveau menu du bureau. Téléchargements, notifications et Options sont des boutons à droite.
    const items = S.console && hooks.navItems ? hooks.navItems() : [
      ['accueil', 'Accueil', 'home', 'view'],
      ['library', 'Jeux', 'grid', 'view'],
      ['collections', 'Collections', 'layers', 'view'],
      ['cartes', 'Cartes', 'cards', 'view'],
      ['roue', 'Roue', 'dice', 'view'],
      ['media', 'Multimédia', 'tv', 'view'],
      ['shops', 'Boutiques', 'shop', 'view'],
      ['social', 'Social', 'users', 'view']
    ];
    const tools = [['downloads', 'Téléchargements', 'down', 'view'], ['sources', 'Options', 'cog', 'view']];
    renderTools(S.console ? [] : tools);
    const here = deskPlace();
    for (const [id, label, ic, kind, soon] of items) {
      const roueFrom = window.OmniRoueHost && window.OmniRoueHost.inBooster() ? 'cartes' : 'what';   // 1.3.4 : un booster de la collection
      const current = S.console && hooks.isCurrent ? hooks.isCurrent(id, S.view === 'roue' ? roueFrom : S.view) : here === id;
      nav.appendChild(h('button', {
        type: 'button', class: 'nav-item', 'aria-current': current ? 'page' : 'false',
        'data-nav': id, title: label,
        onclick: () => {
          if (kind === 'action') { if (id === 'what') showView('what'); return; }
          if (S.console && hooks.navigate && hooks.navigate(kind, id)) return;
          navigate(kind, id);
        }
      }, icon(ic), h('span', null, label),
        soon ? h('span', { class: 'soon' }, typeof soon === 'string' ? soon : 'Bientôt') : null));
    }
    // 1.1.10 (audit B1) : fenêtre étroite : les onglets qui ne tiennent pas défilent à la molette, et l'onglet courant reste visible.
    if (!S.console) {
      if (!nav.dataset.wheel) {
        nav.dataset.wheel = '1';
        nav.addEventListener('wheel', e => {
          if (S.console || nav.scrollWidth <= nav.clientWidth || e.deltaX) return;
          nav.scrollLeft += e.deltaY;
          e.preventDefault();
        }, { passive: false });
      }
      const on = nav.querySelector('[aria-current="page"]');
      if (on && nav.scrollWidth > nav.clientWidth) {
        const a = nav.getBoundingClientRect(), b = on.getBoundingClientRect();
        if (b.left < a.left) nav.scrollLeft -= a.left - b.left; else if (b.right > a.right) nav.scrollLeft += b.right - a.right;
      }
    }
    const add = $('#btn-add');
    if (!add.firstChild) {
      add.appendChild(icon('plus', 18));
      add.appendChild(h('span', { class: 'lbl' }, 'Ajouter un jeu'));
      add.title = 'Ajouter un jeu';
      add.addEventListener('click', openAddModal);
    }
    const themeSlot = $('#side-theme');
    if (themeSlot && !themeSlot.firstChild) themeSlot.appendChild(themeGroup());
    const side = $('#side-sources');
    clear(side);
    const counts = {};
    for (const g of S.games) for (const l of F.launchersOf(g)) counts[l] = (counts[l] || 0) + 1;
    const names = LAUNCHERS.filter(n => counts[n]).concat(Object.keys(counts).filter(n => !LAUNCHERS.includes(n)));
    if (!names.length) side.appendChild(h('div', { class: 'status-line' }, 'Aucune source pour l\'instant.'));
    for (const n of names) {
      side.appendChild(h('div', { class: 'src-row' },
        h('span', { class: 'dot', style: 'background:' + dotColor(n) }),
        h('span', { class: 'name' }, n),
        h('span', { class: 'state' }, String(counts[n]))));
    }
    paintRunBar();   // la pastille suit le changement de mode (bureau ↔ console)
    if (window.OmniRadio) window.OmniRadio.paintPill();   // 2.1.5
  }

  // Au bureau : à quelle entrée du menu (ou à quel bouton de droite) appartient la page affichée.
  function deskPlace() {
    const booster = window.OmniRoueHost && window.OmniRoueHost.inBooster();
    if (S.view === 'game') return S.detailFrom || 'library';
    if (S.view === 'stats' || S.view === 'shots') return 'library';
    if (S.view === 'what') return 'roue';
    if (S.view === 'roue') return booster ? 'cartes' : 'roue';
    if (S.view === 'connexion' || S.view === 'system') return 'sources';
    if (S.view === 'lecture' || S.view === 'radio') return 'media';   // 1.4.5 : « Lecture » est rangée dans « Multimédia » ; 2.1.5 : la radio aussi
    return S.view;
  }

  // 1.4.4 : les boutons de droite (bureau) : Chercher, Téléchargements, puis la cloche (#btn-foryou) et Options.
  function renderTools(tools) {
    const left = $('#side-tools'), right = $('#side-tools-end');
    if (!left || !right) return;
    clear(left);
    clear(right);
    if (!tools.length) return;
    left.appendChild(h('button', {
      type: 'button', class: 'side-tool side-search', id: 'btn-search', title: 'Chercher un jeu (Ctrl + F)', 'aria-label': 'Chercher un jeu',
      onclick: () => { if (window.OmniBureau) window.OmniBureau.openSearch(); }
    }, icon('search', 18), h('span', { class: 'lbl' }, 'Chercher')));
    const here = deskPlace();
    const n = dlActiveRows().length;
    for (const [id, label, ic] of tools) {
      (id === 'downloads' ? left : right).appendChild(h('button', {
        type: 'button', class: 'side-tool', 'data-nav': id, title: label, 'aria-label': label, 'aria-current': here === id ? 'page' : 'false',
        onclick: () => showView(id)
      }, icon(ic, 18),
        id === 'downloads' ? h('span', { class: 'dl-badge', 'aria-label': 'téléchargements en cours', hidden: !n }, n ? String(n) : '') : null));
    }
  }

  // La page ouverte en premier au bureau (réglage d'Options › Général) ; sans aucun jeu, la page « Jeux » et son mot de bienvenue.
  const startPage = () => (!S.games.length || (S.settings && S.settings.startPage === 'library') ? 'library' : 'accueil');
  // 1.4.4 : la connexion aux comptes est dans Options › Comptes et boutiques (le mode console garde sa page « Connexion »).
  function goAccounts() {
    if (S.console) { showView('connexion'); return; }
    S.optsTab = 'comptes';
    showView('sources');
  }

  async function openDiscord() {
    const r = await call('openDiscord');
    toast(r.message, !r.ok);
    return r;
  }

  function navigate(kind, id) {
    if (kind === 'action') { if (id === 'discord') openDiscord(); return; }
    if (id === 'library') S.visible = PAGE_SIZE;
    showView(id);
  }

  // « Ouvrir la page boutique » : la page du jeu s'affiche dans l'onglet Boutiques de l'application (boutique du launcher du jeu),
  // et non plus dans le navigateur. Une boutique inconnue de l'application s'ouvre dans le navigateur (décidé côté programme).
  async function openStorePage(g, index) {
    const r = await call('openStore', g.id, index);
    if (!r || !r.ok) { toast((r && r.message) || 'Page boutique introuvable.', true); return; }
    if (!r.shop) return;
    S.shopId = r.shop;
    S.shopTab = '';
    S.shopPage = r.url;   // lu une seule fois par renderShops / updateShopVisibility
    S.shopQuery = '';
    showView('shops');
  }

  // 1.0 (audit P3) : ce qu'une page branche sur la fenêtre ou sur les mises à jour (écouteur de redimensionnement, abonnement aux étapes d'une mise à jour…)
  // est débranché dès qu'on la quitte. Avant, cela restait branché jusqu'au prochain événement et gardait toute la page en mémoire (≈ 2 000 éléments à
  // chaque passage par Options). Une page déclare son nettoyage avec onLeavePage(fn) ; showView les exécute avant de reconstruire la page.
  let pageCleanups = [];
  function onLeavePage(fn) { pageCleanups.push(fn); }
  function leavePage() {
    const list = pageCleanups;
    pageCleanups = [];
    for (const fn of list) { try { fn(); } catch (e) { /* un nettoyage raté ne doit pas empêcher d'ouvrir la page suivante */ } }
  }

  // 1.1.2 : « keep » : la même page est redessinée (changement de style d'icônes ou de langue) sans perdre sa place : défilement et réglage choisi.
  function placeNow() {
    const pane = $('#c-pane');
    const a = document.activeElement;
    let focus = '';
    if (a && a.id) focus = '#' + a.id;
    else if (a && a.classList && a.classList.contains('seg-btn') && a.parentNode && a.parentNode.id) focus = '#' + a.parentNode.id + ' .seg-btn[data-value="' + String(a.dataset.value).replace(/["\\]/g, '') + '"]';
    return { y: window.scrollY, pane: pane ? pane.scrollTop : 0, focus };
  }
  function backToPlace(view, at) {
    const put = () => {
      if (S.view !== view) return;
      const el = at.focus ? $(at.focus) : null;
      if (el && !$('#modal-root .modal')) el.focus({ preventScroll: true });   // une fenêtre ouverte entre-temps garde le focus
      window.scrollTo(0, at.y);
      const pane = $('#c-pane');
      if (pane) pane.scrollTop = at.pane;
    };
    put();
    requestAnimationFrame(() => requestAnimationFrame(put));   // en mode console, la coque des réglages se construit à l'image suivante
  }

  function showView(view, opts) {
    const place = opts && opts.keep && view === S.view ? placeNow() : null;
    leavePage();
    // 1.4.16 (maquette validée) : en mode console, « Connexion » et « Système » sont rangées dans les Options, comme au bureau.
    if (S.console && (view === 'connexion' || view === 'system')) { S.optsTab = view === 'system' ? 'systeme' : 'comptes'; view = 'sources'; }
    if (!S.console && view === 'library' && S.view === 'home') view = startPage();   // on quitte le mode console depuis son accueil
    if (!S.console && view === 'foryou') view = 'cartes';   // cette page n'existe plus au bureau : ses rubriques sont rangées ailleurs
    if (isShopView(S.view) && view !== S.view) leaveShops();
    // Bibliothèque : la page défile (la barre de filtres reste collée en haut) ; on retient où on en était pour y revenir depuis une fiche.
    if (S.view === 'library') {
      S.libScrollTop = window.scrollY;
      // 1.1 : dans le Panorama (style Studio), la liste de gauche défile toute seule : on retient aussi sa position pour y revenir depuis une fiche.
      const pl = document.querySelector('#grid.md-list');
      S.libListScroll = pl ? pl.scrollTop : 0;
    }
    if (S.fmenu) { S.fmenu = null; S.fmenuQ = ''; }
    if (S.moreIO) { S.moreIO.disconnect(); S.moreIO = null; }   // le défilement continu ne concerne que la grille affichée
    RECYCLERS.forEach(r => r.stop());
    const backToLibrary = S.view === 'game' && view === 'library';
    S.view = view;
    renderChrome();
    const main = $('#main');
    clear(main);
    // Pages « de réglages » : contenu centré dans la fenêtre (la bibliothèque, elle, prend toute la largeur).
    main.classList.toggle('page-center', view === 'connexion' || view === 'sources' || view === 'system' || view === 'downloads' || view === 'foryou' || view === 'stats' || view === 'shots' || view === 'cartes' || (view === 'media' && !S.console));
    main.classList.toggle('page-wide', !S.console && (view === 'sources' || view === 'system'));
    main.classList.toggle('page-opts', !S.console && view === 'sources');
    main.classList.toggle('page-what', !S.console && view === 'what');
    main.classList.toggle('page-downloads', !S.console && view === 'downloads');
    main.classList.toggle('page-roue', !S.console && view === 'roue');   // 1.1.2 : « Roue des choix »
    document.documentElement.classList.toggle('view-roue', view === 'roue');
    main.classList.toggle('page-lecture', view === 'lecture');
    if (S.console && hooks.view && hooks.view(view)) { /* page du mode console */ }
    else if (view === 'accueil' && window.OmniBureau) { window.OmniBureau.home(main); renderNotice(); }
    else if ((view === 'stats' || view === 'shots') && window.OmniBureau) window.OmniBureau.statsPage(main, view);
    else if (view === 'cartes' && window.OmniBureau) window.OmniBureau.cardsPage(main);
    else if (view === 'library') buildLibrary();
    else if (view === 'collections') renderCollections();
    else if (view === 'what') { if (!S.console && window.OmniBureau) main.appendChild(window.OmniBureau.sectionHead('roue', 'what')); renderWhat(); }
    else if (view === 'roue' && window.OmniRoueHost) {
      if (!S.console && window.OmniBureau && !window.OmniRoueHost.inBooster()) main.appendChild(window.OmniBureau.sectionHead('roue', 'roue'));
      window.OmniRoueHost.build(main);
      onLeavePage(() => window.OmniRoueHost.close());
    }
    else if (view === 'game') renderDetail();
    else if (view === 'sources') renderSources();
    else if (view === 'connexion') renderConnexion();
    else if (view === 'downloads') renderDownloads();
    else if (view === 'media') renderMedia();   // 1.3.5 : « Multimédia »
    else if (view === 'radio' && window.OmniRadio) window.OmniRadio.build(main, onLeavePage);   // 2.1.5 : la radio
    else if (view === 'lecture' && window.OmniBureau) window.OmniBureau.lecturePage(main);   // 1.4.5 : au bureau et en mode console
    else if (view === 'foryou' && window.OmniExtras) window.OmniExtras.renderForYou(main);   // 1.1.3 : « Pour toi »
    else if (view === 'system') renderSystem();
    else if (view === 'social') renderSocial();
    else if (isShopView(view)) renderShops(view);
    else renderSoon(view);
    renderTray();   // 1.0.2 : le petit panneau « Téléchargements » est caché sur la page du même nom
    window.scrollTo(0, 0);
    if (backToLibrary && S.libScrollTop > 0) window.scrollTo(0, S.libScrollTop);
    if (backToLibrary && S.libListScroll > 0) {
      const pl = document.querySelector('#grid.md-list');
      if (pl) pl.scrollTop = S.libListScroll;
    }
    if (!opts || !opts.silent) main.focus({ preventScroll: true });
    if (place) backToPlace(view, place);
  }

  function renderCurrent() {
    if (S.console && hooks.update && hooks.update(S.view)) return;
    if (S.view === 'library') updateLibrary();
    else if (S.view === 'collections') { const y = window.scrollY; clear($('#main')); renderCollections(); window.scrollTo(0, y); }
    else if (S.view === 'game') { clear($('#main')); renderDetail(); }
    else if (S.view === 'sources') { updateSourcesLive(); }
    else if (S.view === 'accueil') { const y = window.scrollY; showView('accueil', { silent: true }); window.scrollTo(0, y); }
  }

  // Pastilles de thème (barre du haut) : Noir OLED, Sombre, Clair, et la quatrième pour les thèmes personnalisés.
  // Un seul thème personnalisé : la pastille le choisit. Plusieurs (0.27) : la pastille ouvre la liste de tes thèmes personnalisés.
  let themePop = null;
  function closeThemePop(refocus) {
    if (!themePop) return;
    const { el, anchor, off } = themePop;
    themePop = null;
    off();
    el.remove();
    updateShopVisibility();
    if (anchor) { anchor.setAttribute('aria-expanded', 'false'); if (refocus && document.contains(anchor)) anchor.focus(); }
  }
  function openThemePop(anchor) {
    if (themePop) { closeThemePop(true); return; }
    const ids = ['perso'].concat(themeExtras().map(x => x.id));
    const items = ids.map(id => h('button', {
      type: 'button', role: 'menuitemradio', class: 'theme-pop-item', 'data-theme': id, 'aria-checked': curTheme() === id ? 'true' : 'false',
      onclick: async () => { closeThemePop(true); await pickTheme(id); }
    }, h('span', { class: 'swatch', style: 'background:' + swatchOf(id, '') }), h('span', { class: 'tp-name' }, themeName(id)),
      h('span', { class: 'tp-check', 'aria-hidden': 'true' }, icon('check', 14))));
    const el = h('div', { class: 'theme-pop', id: 'theme-pop', role: 'menu', 'aria-label': 'Thèmes personnalisés' }, items);
    document.body.appendChild(el);
    const r = anchor.getBoundingClientRect();
    const w = el.getBoundingClientRect().width;
    el.style.top = Math.round(r.bottom + 8) + 'px';
    el.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))) + 'px';
    anchor.setAttribute('aria-expanded', 'true');
    const away = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closeThemePop(false); };
    const keys = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeThemePop(true); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1) + (i < 0 ? 1 : 0)) % items.length].focus();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', keys, true);
    const onResize = () => closeThemePop(false);
    window.addEventListener('resize', onResize, { once: true });
    themePop = { el, anchor, off: () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', keys, true); window.removeEventListener('resize', onResize); } };
    updateShopVisibility();
    (items.find(b => b.getAttribute('aria-checked') === 'true') || items[0]).focus();
  }

  function themeGroup() {
    const extras = themeExtras();
    const multi = extras.length > 0;   // plusieurs profils personnalisés : la quatrième pastille ouvre leur liste
    const now = curTheme();
    const cur = isCustomTheme(now) && now !== 'perso' ? now : null;   // un thème ajouté avec « + » prend la place de « Personnalisé » dans la barre
    const pre = presetOf(now) || consoleThemeOf(now);   // un thème prédéfini (ou réservé à la console) choisi s'ajoute (il n'y a pas de pastille fixe pour lui) : la pastille est cochée
    const base = THEMES.map(([id0, label0, sw]) => cur && id0 === 'perso' ? [cur, themeName(cur), sw] : [id0, label0, sw]);
    let list;
    if (S.console && pre) {   // 0.40.2, console : la pastille du thème choisi se glisse AVANT « Personnalisé »
      const at = base.findIndex(x => isCustomTheme(x[0]));
      list = base.slice(0, at).concat([[pre.id, pre.label, '']], base.slice(at));
    } else list = base.concat(pre ? [[pre.id, pre.label, '']] : []);
    return h('div', { class: 'theme-group', role: 'group', 'aria-label': 'Thème de couleur' }, list.map(([id, label, sw]) => {
      const menu = multi && (id === 'perso' || isCustomTheme(id));
      if (menu) {
        return h('button', {
          type: 'button', class: 'theme-btn', 'data-theme': id, 'data-menu': 'custom', title: 'Thèmes personnalisés (' + (extras.length + 1) + ') : ouvre la liste',
          'aria-label': 'Thèmes personnalisés : ouvrir la liste', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-pressed': isCustomTheme(now) ? 'true' : 'false',
          onclick: (e) => openThemePop(e.currentTarget)
        }, h('span', { class: 'swatch', style: 'background:' + swatchOf(id, sw) }), h('span', { class: 'theme-label' }, 'Personnalisés ▾'));
      }
      return h('button', {
        type: 'button', class: 'theme-btn', 'data-theme': id, title: label, 'aria-label': 'Thème ' + label, 'aria-pressed': now === id ? 'true' : 'false',
        onclick: () => pickTheme(id)
      }, h('span', { class: 'swatch', style: 'background:' + ((isPresetTheme(id) || isConsoleTheme(id)) ? previewOf(id).bg + ';box-shadow:inset -7px 0 0 ' + previewOf(id).accent : swatchOf(id, sw)) }), h('span', { class: 'theme-label' }, label));
    }));
  }

  function pageHead(title, sub, subId, actions) {
    return h('header', { class: 'page-head' },
      h('div', null, h('h1', { class: 'display', text: title }), sub !== null ? h('p', { class: 'sub', id: subId, 'aria-live': 'polite' }, sub) : null),
      actions && actions.length ? h('div', { class: 'page-actions' }, actions) : null);
  }

  // ---------- Pages de réglages (Système, Options) : cartes, lignes de réglage, interrupteurs ----------

  function setCard(title, ...kids) {
    return h('section', { class: 'panel set-card' }, title ? h('h2', { class: 'display' }, title) : null, kids);
  }

  // Une ligne de réglage : titre et explication à gauche, commande à droite.
  // Texte explicatif long : la première phrase reste visible, la suite se déplie avec « En savoir plus » (un vrai bouton : clavier et manette).
  const EXPLAIN_MIN = 150;
  function splitExplain(text) {
    const t = String(text == null ? '' : text).trim();
    // 1.1.9 (« trop de texte ») : dans les paramètres du bureau, seule la première phrase reste visible.
    if (t.length <= (!S.console && S.view === 'sources' ? 90 : EXPLAIN_MIN)) return { head: t, rest: '' };
    const re = /[.!?…](?=\s)/g;
    let cut = -1, m;
    while ((m = re.exec(t))) { if (m.index >= 24) { cut = m.index + 1; break; } }
    if (cut < 0 || cut > 170) {   // pas de fin de phrase raisonnable : on coupe à un espace
      if (t.length <= EXPLAIN_MIN) return { head: t, rest: '' };
      const sp = t.lastIndexOf(' ', 110);
      cut = sp > 40 ? sp : 110;
      return { head: t.slice(0, cut).trim() + '…', rest: t.slice(cut).trim() };
    }
    return { head: t.slice(0, cut).trim(), rest: t.slice(cut).trim() };
  }
  // 1.1.9 : les longs textes d'introduction des cartes se replient aussi (bureau seulement ; ceux qui ont un identifiant sont remplis après, on n'y touche pas).
  function foldIntros(root) {
    if (S.console) return;
    root.querySelectorAll('.set-card > p.status-line, .set-card > p.note, .detect-box > p.status-line').forEach((p) => {
      if (p.id || p.children.length || p.textContent.length <= 90) return;
      p.replaceWith(explain(p.textContent, 'p', { class: p.className, style: p.getAttribute('style') }));
    });
  }
  function explain(text, tag, props) {
    // 1.0 : le texte est traduit EN ENTIER avant d'être coupé (le traducteur ne reconnaît que les phrases complètes, pas les morceaux).
    const { head, rest } = splitExplain(text == null ? text : I18N.tr(String(text)));
    if (!rest) return h(tag || 'div', props, head);
    return h(tag || 'div', props, head + ' ',
      h('details', { class: 'more' }, h('summary', null, 'En savoir plus'), h('div', { class: 'more-body' }, rest)));
  }

  // 1.1.3 : remettre Omni à zéro, le désinstaller ou le réinstaller (voir core/selfmanage.js).
  function buildOmniCard() {
    const kept = 'Tes jeux, leurs sauvegardes et tes roues restent sur le PC.';
    const run = async (name, mode, title, text, label) => {
      if (!(await confirmModal(title, text, label, true))) return;
      const r = await call(name, mode);
      if (r && !r.ok && !r.canceled) toast(r.message, true);
    };
    // 1.1.4 (demandé) : « tout supprimer » : cases à cocher pour ce qu'on garde, puis confirmation.
    const KEEP_LABELS = { library: 'Ma bibliothèque, mes réglages et ma liste de souhaits', saves: 'Les sauvegardes de jeux faites par Omni', wheels: 'Mes roues (Roue des choix)' };
    const purge = async () => {
      const info = await call('omniRemovalInfo');
      if (!info || !info.ok) { toast((info && info.message) || 'La désinstallation n\'est pas possible pour le moment.', true); return; }
      const keep = await askKeep(info);
      if (!keep) return;
      if (!(await confirmModal('Tout supprimer pour de bon ?', 'Omni se ferme et se désinstalle. Ce que tu n\'as pas coché est effacé pour de bon. Tes jeux installés ne sont pas touchés.', 'Supprimer tout', true))) return;
      const r = await call('omniUninstall', 'all', keep);
      if (r && !r.ok) toast(r.message, true);
    };
    const askKeep = info => new Promise(resolve => {
      const boxes = (info.keep || []).map(k => h('label', { class: 'fy-check' }, h('input', { type: 'checkbox', id: 'keep-' + k, value: k, checked: true }), h('span', null, KEEP_LABELS[k])));
      let done = false;
      const body = h('div', { class: 'keep-list' },
        h('p', { class: 'note' }, 'Ce qui reste coché est d\'abord copié dans le dossier « Omni données » sur le Bureau (dans Documents si le Bureau refuse), et la copie est vérifiée.'),
        boxes.length ? boxes : h('p', { class: 'note' }, 'Rien à garder n\'a été trouvé.'),
        h('p', { class: 'note' }, 'Les connexions ne sont jamais copiées : il faudra te reconnecter.'),
        info.steam ? h('p', { class: 'note' }, 'Omni est ajouté à Steam : ferme Steam avant, il en sera retiré aussi.') : null);
      openModal({
        title: 'Que veux-tu garder ?', body,
        buttons: [
          { label: 'Annuler' },
          { label: 'Continuer', id: 'keep-next', danger: true, onClick: () => { done = true; resolve(Array.from(body.querySelectorAll('input:checked')).map(x => x.value)); } }
        ],
        onClose: () => { if (!done) resolve(null); }
      });
    });
    const btn = (id, label, fn) => h('button', { type: 'button', class: 'btn danger', id, onclick: fn }, label);
    const more = h('div', { id: 'omni-more' });
    const card = setCard('Remise à zéro et désinstallation',
      setRow('Remettre Omni à zéro', 'Efface la bibliothèque, les réglages, les connexions et les outils d\'Omni, puis redémarre comme à la première ouverture. Une copie de ta bibliothèque est gardée dans ' + osPath('Documents', 'Omni', 'Avant remise à zéro') + '. ' + kept,
        btn('btn-omni-reset', 'Remettre à zéro', () => run('omniReset', '', 'Remettre Omni à zéro ?', 'Omni redémarre comme à la première ouverture : il faudra te reconnecter à tes launchers. ' + kept, 'Remettre à zéro'))),
      more);
    card.id = 'panel-omni';
    call('omniInfo').then(info => {
      if (!info || !info.ok) return;
      if (info.kind === 'dossier') { more.appendChild(h('p', { class: 'status-line', style: 'margin:0' }, 'Cette version d\'Omni se lance depuis son dossier : pour la désinstaller, supprime le dossier.')); return; }
      more.appendChild(setRow('Désinstaller en gardant mes données', 'Retire le programme. Ta bibliothèque, tes réglages et tes connexions restent : tu les retrouves en réinstallant Omni.',
        btn('btn-omni-remove', 'Désinstaller', () => run('omniUninstall', 'keep', 'Désinstaller Omni ?', info.kind === 'flatpak'
          ? 'Omni se ferme puis le programme est retiré, sans autre question. Cela peut prendre une minute : Omni reste visible dans le menu jusqu\'à la fin. Tes données sont gardées ; les raccourcis de jeux créés par Omni sont retirés.'
          : 'Omni se ferme puis le programme est retiré, sans autre question. Tes données sont gardées ; les raccourcis de jeux créés par Omni sont retirés.', 'Désinstaller'))));
      more.appendChild(setRow('Désinstaller en supprimant tout', 'Retire le programme et tout ce qu\'Omni a créé. Tu choisis ce que tu gardes : c\'est d\'abord copié dans « Omni données ». Tes jeux installés ne sont pas touchés.',
        btn('btn-omni-purge', 'Tout supprimer', purge)));
      if (info.kind === 'exe') {
        more.appendChild(setRow('Réinstaller Omni', 'Choisis ensuite l\'installateur d\'Omni que tu as téléchargé (Omni-…-installateur.exe).',
          h('div', { class: 'row' },
            h('button', { type: 'button', class: 'btn', id: 'btn-omni-again', onclick: () => run('omniReinstall', 'keep', 'Réinstaller en gardant tout ?', 'Omni se ferme quand l\'installateur s\'ouvre. Tes données sont gardées.', 'Choisir l\'installateur') }, 'En gardant tout'),
            h('button', { type: 'button', class: 'btn danger', id: 'btn-omni-again-zero', onclick: () => run('omniReinstall', 'zero', 'Réinstaller en repartant de zéro ?', 'Après la réinstallation, la bibliothèque, les réglages et les connexions sont effacés au démarrage d\'Omni. Une copie de la bibliothèque est gardée. Si tu annules l\'installateur, rien n\'est effacé. ' + kept, 'Choisir l\'installateur') }, 'En repartant de zéro'))));
      }
    }).catch(() => { /* la carte garde la remise à zéro */ });
    return card;
  }

  function setRow(title, desc, control, cls) {
    return h('div', { class: 'set-row' + (cls ? ' ' + cls : '') },
      h('div', { class: 'set-text' }, h('div', { class: 'set-title' }, title), desc ? explain(desc, 'div', { class: 'set-desc' }) : null),
      control ? h('div', { class: 'set-ctl' }, control) : null);
  }

  // Interrupteur : une vraie case à cocher (role « switch »), habillée en interrupteur « Activé / Désactivé ».
  function switchCtl(id, checked, onchange, name) {
    const state = h('span', { class: 'sw-state' }, checked ? 'Activé' : 'Désactivé');
    const input = h('input', { id, type: 'checkbox', role: 'switch', 'aria-label': name, checked: !!checked });
    input.addEventListener('change', (e) => { state.textContent = e.target.checked ? 'Activé' : 'Désactivé'; if (onchange) onchange(e); });
    return h('label', { class: 'switch' }, input, h('span', { class: 'sw-track' }, h('span', { class: 'sw-knob' })), state);
  }

  function switchRow(id, title, desc, checked, onchange) {
    return setRow(title, desc, switchCtl(id, checked, onchange, title));
  }

  // Choix parmi quelques valeurs, en boutons côte à côte (même forme que les filtres de la bibliothèque).
  function segmented(id, choices, value, onpick, name) {
    const wrap = h('div', { class: 'seg', id, role: 'group', 'aria-label': name });
    for (const [v, l] of choices) {
      wrap.appendChild(h('button', {
        type: 'button', class: 'seg-btn', 'data-value': v, 'aria-pressed': v === value ? 'true' : 'false',
        onclick: () => {
          wrap.querySelectorAll('.seg-btn').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === v ? 'true' : 'false'));
          onpick(v);
        }
      }, l));
    }
    return wrap;
  }

  // Vignettes des trois thèmes (Options > Apparence).
  const THEME_PREVIEW = {
    noir: { bg: '#030407', bar: '#0A0C14', tile: '#0F121F', accent: '#38BDF8' },
    sombre: { bg: '#0B0B14', bar: '#14141F', tile: '#1B1B2A', accent: '#A78BFA' },
    clair: { bg: '#F4F2FA', bar: '#FFFFFF', tile: '#E3DFF1', accent: '#6D4FD4' }
  };

  function previewOf(id) {
    if (isPresetTheme(id)) return previewOfPalette(presetOf(id));
    if (isConsoleTheme(id)) return previewOfPalette(consoleThemeOf(id));
    if (!isCustomTheme(id)) return THEME_PREVIEW[id];
    const v = PAL.derive(paletteOfTheme(id)).vars;
    return { bg: v['--bg'], bar: v['--surface'], tile: v['--surface2'], accent: v['--accent'] };
  }

  function previewOfPalette(pal) {
    const v = PAL.derive(pal).vars;
    return { bg: v['--bg'], bar: v['--surface'], tile: v['--surface2'], accent: v['--accent'] };
  }

  // Les préréglages (Océan, Forêt, Braise, Rose) sont des thèmes à part entière depuis la 0.38 : voir presetOf / isPresetTheme.
  // Pour partir de l'un d'eux et le modifier, « Créer un thème personnalisé à partir de celui-ci » en fait une copie (addCustomTheme).

  function themeCard(id, label, p, extra) {
    return h('button', Object.assign({
      type: 'button', class: 'theme-card', 'aria-pressed': curTheme() === id ? 'true' : 'false', 'aria-label': 'Thème ' + label
    }, extra || {}),
      h('span', { class: 'tc-prev', style: 'background:' + p.bg },
        h('span', { class: 'tc-bar', style: 'background:' + p.bar }, h('span', { class: 'tc-dot', style: 'background:' + p.accent })),
        h('span', { class: 'tc-tiles' }, h('span', { style: 'background:' + p.tile }), h('span', { style: 'background:' + p.tile }), h('span', { style: 'background:' + p.tile }))),
      h('span', { class: 'tc-label' }, h('span', { class: 'tc-check', 'aria-hidden': 'true' }, icon('check', 14)), h('span', { class: 'tc-name' }, label)));
  }

  // Vignettes des thèmes (Options > Apparence) : Noir OLED, Sombre, Clair, puis les préréglages (même vignette), puis tes thèmes personnalisés et « Nouveau ».
  // Aperçu en direct d'un thème : il s'applique pendant le survol (ou le focus clavier / manette) et le thème enregistré revient dès qu'on s'en va.
  const themePrev = { saved: null, timer: 0 };
  function previewTheme(id) {
    clearTimeout(themePrev.timer);
    themePrev.timer = setTimeout(() => {
      if (themePrev.saved === null) themePrev.saved = { theme: S.settings.theme, consoleTheme: S.settings.consoleTheme || '' };
      if (id === curTheme()) return;
      if (S.console) S.settings.consoleTheme = id;
      else S.settings.theme = id;
      fadeTheme();
    }, 30);
  }
  function endThemePreview() {
    clearTimeout(themePrev.timer);
    if (themePrev.saved === null) return;
    S.settings.theme = themePrev.saved.theme;
    S.settings.consoleTheme = themePrev.saved.consoleTheme;
    themePrev.saved = null;
    applyTheme();
  }
  const THEME_SUBS = {
    oled: 'Contraste infini pour téléviseurs OLED', noir: 'Contraste infini pour téléviseurs OLED', sombre: 'Le thème sombre d\'origine', clair: 'Fond lumineux, texte foncé',
    ocean: 'Reflets abyssaux cyan et turquoise', foret: 'Teintes émeraude apaisantes', braise: 'Ambiance chaleureuse ambre et cuivre', rose: 'Néon magenta subtil et velours sombre'
  };
  function themeCards() {
    const wrap = h('div', { class: 'theme-cards', role: 'group', 'aria-label': 'Thème de couleur', id: 'theme-cards' });
    wrap.addEventListener('mouseover', (e) => { const c = e.target.closest && e.target.closest('.theme-card[data-theme]'); if (c) previewTheme(c.dataset.theme); });
    wrap.addEventListener('focusin', (e) => { const c = e.target.closest && e.target.closest('.theme-card[data-theme]'); if (c) previewTheme(c.dataset.theme); });
    wrap.addEventListener('mouseleave', endThemePreview);
    wrap.addEventListener('focusout', (e) => { if (!e.relatedTarget || !wrap.contains(e.relatedTarget)) endThemePreview(); });
    const builtin = THEMES.filter(t => t[0] !== 'perso').map(([id, label]) => [id, label]);
    const mine = [['perso', 'Personnalisé']].concat(themeExtras().map(x => [x.id, x.name]));
    // 0.40.2 : en mode console, chaque vignette a sa petite phrase (même hauteur partout, présentation régulière) ; au bureau rien ne change.
    const put = (card, sub) => { if (S.console) card.appendChild(h('span', { class: 'tc-sub' }, sub || 'Ton propre thème')); wrap.appendChild(card); return card; };
    const add = ([id, label]) => put(themeCard(id, label, previewOf(id), { 'data-theme': id, onclick: () => pickTheme(id) }), THEME_SUBS[id] || (id === 'perso' ? 'Tes propres couleurs' : 'Un de tes thèmes'));
    builtin.forEach(add);
    for (const p of PAL.THEME_PRESETS) {
      put(themeCard(p.id, p.label, previewOfPalette(p), { id: 'ct-preset-' + p.id, 'data-theme': p.id, class: 'theme-card tc-preset', onclick: () => pickTheme(p.id) }), THEME_SUBS[p.id]);
    }
    mine.forEach(add);
    put(h('button', {
      type: 'button', class: 'theme-card tc-add', id: 'theme-add', 'aria-label': 'Ajouter un thème personnalisé', title: 'Ajouter un thème personnalisé',
      onclick: () => addCustomTheme()
    }, h('span', { class: 'tc-prev tc-plus' }, h('span', { class: 'tc-plus-sign', 'aria-hidden': 'true' }, '+')), h('span', { class: 'tc-label' }, 'Nouveau')), 'Crée tes propres couleurs');
    // 0.40.2 : en mode console seulement, des thèmes réservés (Cinéma et Mosaïque, sombres et clairs), rangés à part sous les autres.
    if (S.console) {
      wrap.appendChild(h('div', { class: 'tc-group', role: 'presentation' }, h('span', null, 'Réservés au mode console')));
      for (const p of PAL.CONSOLE_THEMES) {
        put(themeCard(p.id, p.label, previewOfPalette(p), { id: 'ct-console-' + p.id, 'data-theme': p.id, class: 'theme-card tc-console', onclick: () => pickTheme(p.id) }), p.sub);
      }
    }
    return wrap;
  }

  // Ajoute un thème personnalisé (le « + ») : il part des couleurs du thème personnalisé en cours (ou du préréglage donné), puis on le règle à sa guise.
  async function addCustomTheme(preset) {
    const base = preset ? { bg: preset.bg, surface: preset.surface, accent: preset.accent, text: preset.text } : paletteOfTheme(editedTheme());
    const n = themeExtras().reduce((m, x) => Math.max(m, Number(String(x.id).slice(1)) || 0), 0) + 1;
    const name = preset ? preset.label : 'Personnalisé ' + (themeExtras().length + 2);
    S.settings.themeExtras = themeExtras().concat([Object.assign({ id: 'x' + n, name }, base)]);
    S.ctId = 'x' + n;
    await call('saveSettings', { themeExtras: S.settings.themeExtras });
    await pickTheme('x' + n);
    rebuildAppearance();
    const nm = $('#ct-name'); if (nm) { nm.focus(); nm.select(); }
  }

  async function deleteCustomTheme(id) {
    S.settings.themeExtras = themeExtras().filter(x => x.id !== id);
    const wasActive = S.settings.theme === id;
    if (S.ctId === id) S.ctId = null;
    const patch = { themeExtras: S.settings.themeExtras };
    if (wasActive) { S.settings.theme = 'sombre'; patch.theme = 'sombre'; }
    if (S.settings.consoleTheme === id) { S.settings.consoleTheme = 'sombre'; patch.consoleTheme = 'sombre'; }
    await call('saveSettings', patch);
    applyTheme();
    rebuildAppearance();
    renderChrome();
  }

  // Redessine la carte « Apparence » après l'ajout, le renommage ou la suppression d'un thème (la page reste là où elle est).
  function rebuildAppearance() {
    const old = $('#panel-appearance');
    if (!old) return;
    const split = !!$('#panel-interface');   // mode bureau : « Thème » et « Interface » sont deux cartes
    if (split) {
      const [a, b] = buildAppearanceCards();
      a.hidden = old.hidden;
      old.replaceWith(a);
      const oldB = $('#panel-interface');
      if (oldB) { b.hidden = oldB.hidden; oldB.replaceWith(b); }
    } else {
      const fresh = buildAppearanceCard();
      fresh.hidden = old.hidden;
      old.replaceWith(fresh);
    }
    const dots = $('#side-theme');
    if (dots) { clear(dots); dots.appendChild(themeGroup()); }
    if (hooks.themes) hooks.themes();
  }

  async function pickTheme(id) {
    themePrev.saved = null; clearTimeout(themePrev.timer);   // le choix est définitif : plus d'aperçu à défaire
    const patch = {};
    if (S.console) { S.settings.consoleTheme = id; patch.consoleTheme = id; }   // choix de la console : le thème du bureau ne bouge pas
    else { S.settings.theme = id; patch.theme = id; }
    if (isCustomTheme(id)) S.ctId = id;
    fadeTheme();
    const dots = $('#side-theme');
    if (dots && dots.querySelector('.theme-group')) { clear(dots); dots.appendChild(themeGroup()); }   // la pastille « personnalisé » montre le thème choisi
    if (hooks.themes) hooks.themes();
    document.querySelectorAll('.theme-btn:not([data-menu]), .theme-card[data-theme]').forEach(b => b.setAttribute('aria-pressed', b.dataset.theme === id ? 'true' : 'false'));
    const ed = $('#custom-theme');
    if (ed) { ed.hidden = !isCustomTheme(id); if (ed._paint) ed._paint(); }
    const note = $('#preset-note');
    if (note) { note.hidden = !isPresetTheme(id); const n = $('#preset-note-name'); if (n) n.textContent = (presetOf(id) || {}).label || ''; }
    await call('saveSettings', patch);
  }

  // ---------- Thème « Personnalisé » : palette libre (quatre couleurs, le reste en est déduit, lisibilité garantie) ----------

  const CT_ROWS = [['bg', 'Fond', 'La couleur de l\'arrière-plan.'], ['surface', 'Surfaces', 'Cartes, barres, fenêtres et menus.'], ['accent', 'Accent', 'Boutons, sélection et surbrillance.'], ['text', 'Texte', 'Le texte principal.']];
  const CT_FIX_LABEL = { bg: 'le fond', surface: 'les surfaces', accent: 'l\'accent', text: 'le texte' };

  function customThemeEditor() {
    const wrap = h('div', { class: 'ct', id: 'custom-theme', hidden: !isCustomTheme(curTheme()) });
    const info = h('p', { class: 'status-line ct-info', id: 'ct-info', 'aria-live': 'polite' }, '');
    const rows = {};
    const nameIn = h('input', {
      id: 'ct-name', class: 'input ct-name', maxlength: 40, autocomplete: 'off', 'aria-label': 'Nom du thème',
      onchange: async (e) => {
        const id = editedTheme();
        if (id === 'perso') return;
        const v = String(e.target.value).replace(/\s+/g, ' ').trim().slice(0, 40) || 'Personnalisé';
        S.settings.themeExtras = themeExtras().map(x => x.id === id ? Object.assign({}, x, { name: v }) : x);
        e.target.value = v;
        document.querySelectorAll('.theme-card[data-theme="' + id + '"] .tc-name').forEach(el => { el.textContent = v; });
        document.querySelectorAll('.theme-btn[data-theme="' + id + '"]').forEach(el => { el.title = v; el.setAttribute('aria-label', 'Thème ' + v); });
        await call('saveSettings', { themeExtras: S.settings.themeExtras });
      }
    });
    const delBtn = h('button', {
      type: 'button', class: 'btn small danger', id: 'ct-delete',
      onclick: async () => {
        const id = editedTheme();
        if (id === 'perso') return;
        const ok = await confirmModal('Supprimer le thème « ' + themeName(id) + ' » ?', 'Ses couleurs seront perdues. Les autres thèmes ne changent pas.', 'Supprimer');
        if (ok) deleteCustomTheme(id);
      }
    }, 'Supprimer ce thème');
    wrap.appendChild(h('div', { class: 'ct-namebar' }, h('label', { for: 'ct-name', class: 'ct-name-lab' }, 'Nom du thème'), nameIn, delBtn));
    let saveT = 0;
    const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

    // Historique des réglages (0.38) : « Annuler » / « Rétablir » parcourent les changements de couleurs de CE thème ; « Réinitialiser » remet les couleurs d'origine.
    // Une étape = un réglage : faire glisser la roue de couleurs n'en fait qu'une. L'historique vit dans S.ctHist (il survit au redessin de la page, pas au redémarrage).
    const HIST_MAX = 100, HIST_MERGE_MS = 700;
    const same = (a, b) => CT_ROWS.every(([k]) => String(a[k]).toLowerCase() === String(b[k]).toLowerCase());
    const hist = () => { S.ctHist = S.ctHist || {}; const id = editedTheme(); return S.ctHist[id] || (S.ctHist[id] = { past: [], future: [], key: '', at: 0 }); };
    function remember(before, after, key) {
      if (same(before, after)) return;
      const hs = hist(), now = Date.now();
      const merge = key && hs.key === key && now - hs.at < HIST_MERGE_MS && hs.past.length > 0;
      hs.at = now; hs.key = key || '';
      if (merge) return;
      hs.past.push(before);
      if (hs.past.length > HIST_MAX) hs.past.shift();
      hs.future = [];
    }
    const undoBtn = h('button', { type: 'button', class: 'btn small', id: 'ct-undo', title: 'Annuler le dernier réglage de couleur (Ctrl+Z)', onclick: () => undo() }, '↶ Annuler');
    const redoBtn = h('button', { type: 'button', class: 'btn small', id: 'ct-redo', title: 'Rétablir le réglage annulé (Ctrl+Y)', onclick: () => redo() }, '↷ Rétablir');
    const resetBtn = h('button', { type: 'button', class: 'btn small', id: 'ct-reset', title: 'Remettre les quatre couleurs d\'origine (tu peux ensuite annuler)', onclick: () => reset() }, 'Réinitialiser les couleurs');
    wrap.appendChild(h('div', { class: 'ct-tools', role: 'group', 'aria-label': 'Historique des réglages de couleur' }, undoBtn, redoBtn, resetBtn));

    function paint() {
      const c = customColors();
      for (const [k] of CT_ROWS) {
        const r = rows[k];
        const hex = c[k];
        if (r.pick.value.toUpperCase() !== hex) r.pick.value = hex.toLowerCase();
        if (document.activeElement !== r.hex) r.hex.value = hex;
        const [rr, gg, bb] = PAL.hexToRgb(hex), [hh, ss, ll] = PAL.hexToHsl(hex);
        r.read.textContent = 'RVB ' + rr + ', ' + gg + ', ' + bb + ' · TSL ' + hh + '°, ' + ss + ' %, ' + ll + ' %';
        r.swatch.style.background = hex;
      }
      const d = PAL.derive(c);
      info.textContent = 'Lisibilité du texte : ' + String(d.ratios.text).replace('.', ',') + ':1 (7:1 minimum garanti).'
        + (d.fixes.length ? ' Ajusté automatiquement pour rester lisible : ' + d.fixes.map(f => CT_FIX_LABEL[f]).join(', ') + '.' : '');
      // aperçus : carte du thème et pastille du haut
      const tid = editedTheme();
      nameIn.value = themeName(tid); nameIn.disabled = tid === 'perso'; delBtn.hidden = tid === 'perso';
      const card = document.querySelector('.theme-card[data-theme="' + tid + '"] .tc-prev');
      if (card) {
        const p = previewOf(tid);
        card.style.background = p.bg;
        const bar = card.querySelector('.tc-bar'); if (bar) bar.style.background = p.bar;
        const dot = card.querySelector('.tc-dot'); if (dot) dot.style.background = p.accent;
        card.querySelectorAll('.tc-tiles span').forEach(t => { t.style.background = p.tile; });
      }
      const sw = document.querySelector('.theme-btn[data-theme="' + tid + '"] .swatch');
      if (sw) sw.style.background = swatchOf(tid, '');
      const hs = hist();
      undoBtn.disabled = hs.past.length === 0;
      redoBtn.disabled = hs.future.length === 0;
      resetBtn.disabled = same(c, PAL.normalizeCustom(PAL.DEFAULT_CUSTOM));
    }

    // Applique une palette au thème modifié : écran, vignettes et enregistrement (légèrement différé : on ne réécrit pas le disque à chaque cran).
    function setPalette(next) {
      const id = editedTheme();
      writePalette(id, next);
      if (curTheme() === id) applyTheme();
      paint();
      clearTimeout(saveT);
      saveT = setTimeout(() => call('saveSettings', id === 'perso' ? { customTheme: next } : { themeExtras: S.settings.themeExtras }), 250);
    }
    function commit(patch, key) {
      const before = paletteOfTheme(editedTheme());
      const next = Object.assign({}, before, patch);
      remember(before, PAL.normalizeCustom(next), key);
      setPalette(next);
    }
    function undo() {
      const hs = hist();
      if (!hs.past.length) return;
      hs.future.push(paletteOfTheme(editedTheme()));
      hs.key = '';
      setPalette(hs.past.pop());
    }
    function redo() {
      const hs = hist();
      if (!hs.future.length) return;
      hs.past.push(paletteOfTheme(editedTheme()));
      hs.key = '';
      setPalette(hs.future.pop());
    }
    function reset() {
      const before = paletteOfTheme(editedTheme());
      const init = PAL.normalizeCustom(PAL.DEFAULT_CUSTOM);
      if (same(before, init)) return;
      remember(before, init, '');
      setPalette(init);
      toast('Couleurs remises par défaut. Tu peux revenir en arrière avec « Annuler ».');
    }
    wrap.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target;
      if (t && t.tagName === 'INPUT' && t.type === 'text') return;   // dans un champ de texte, Ctrl+Z reste celui du champ
      const k = String(e.key).toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    });
    wrap._undo = undo; wrap._redo = redo; wrap._reset = reset;
    const stepColor = (k, ch, dir) => {
      const hsl = PAL.hexToHsl(customColors()[k]);
      if (ch === 'h') hsl[0] = (hsl[0] + dir * 10 + 360) % 360; else if (ch === 's') hsl[1] = clamp(hsl[1] + dir * 5, 0, 100); else hsl[2] = clamp(hsl[2] + dir * 5, 0, 100);
      commit({ [k]: PAL.hslToHex(hsl[0], hsl[1], hsl[2]) }, null);
    };

    for (const [k, label, hint] of CT_ROWS) {
      const swatch = h('span', { class: 'ct-swatch', 'aria-hidden': 'true' });
      const pick = h('input', { type: 'color', id: 'ct-' + k + '-pick', class: 'ct-pick', 'aria-label': label + ' : roue de couleurs', value: customColors()[k].toLowerCase(), oninput: (e) => commit({ [k]: PAL.normHex(e.target.value, customColors()[k]) }, 'pick:' + k) });
      const hex = h('input', {
        type: 'text', id: 'ct-' + k + '-hex', class: 'ct-hex', maxlength: 7, spellcheck: 'false', autocomplete: 'off', 'aria-label': label + ' : code HEX',
        oninput: (e) => { const v = PAL.normHex(e.target.value); if (v && /^#?[0-9a-f]{6}$/i.test(e.target.value.trim())) commit({ [k]: v }, 'hex:' + k); },
        onchange: () => paint()
      });
      const read = h('span', { class: 'ct-read', id: 'ct-' + k + '-read' }, '');
      const fine = h('div', { class: 'ct-fine', role: 'group', 'aria-label': label + ' : réglage fin' },
        ...[['h', 'Teinte'], ['s', 'Saturation'], ['l', 'Clarté']].map(([ch, name]) => h('span', { class: 'ct-step' },
          h('button', { type: 'button', class: 'btn small', id: 'ct-' + k + '-' + ch + '-', 'aria-label': name + ' moins', onclick: () => stepColor(k, ch, -1) }, '−'),
          h('span', { class: 'ct-name' }, name),
          h('button', { type: 'button', class: 'btn small', id: 'ct-' + k + '-' + ch + '+', 'aria-label': name + ' plus', onclick: () => stepColor(k, ch, 1) }, '+'))));
      rows[k] = { pick, hex, read, swatch };
      wrap.appendChild(h('div', { class: 'ct-row', 'data-color': k },
        h('div', { class: 'ct-head' }, swatch, h('div', { class: 'ct-title' }, h('strong', null, label), h('span', { class: 'ct-hint' }, hint)), pick, hex),
        read, fine));
    }
    wrap.appendChild(info);
    wrap._paint = paint;
    paint();
    return wrap;
  }


  // ---------- Mes catégories (0.27) ----------
  // Des listes de jeux créées par l'utilisateur (« Coop entre amis », « À finir cet été »…). Elles vivent dans les réglages
  // ({ id, name, games: [identifiants] }) ; chaque jeu en porte la liste dans g.userCats (voir applyState). Elles servent dans Collections,
  // dans Favoris et la bibliothèque (filtre « Mes catégories ») et sur la fiche du jeu.

  const userCats = () => F.getUserCats();
  const newCatId = () => 'c' + Date.now().toString(36) + Math.floor(Math.random() * 36).toString(36);
  const oneName = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, F.USERCAT_NAME_MAX);

  async function saveUserCats(next) {
    const clean = F.cleanUserCats(next);
    S.settings.userCats = clean;
    F.setUserCats(clean, S.games);
    S.filter.userCats = (S.filter.userCats || []).filter(id => clean.some(c => c.id === id));
    const r = await call('saveSettings', { userCats: clean });
    if (r && r.ok === false) toast(r.message || 'Impossible d\'enregistrer les catégories.', true);
  }

  // Après un changement : on redessine ce qui est à l'écran (sans perdre sa place quand c'est possible).
  function repaintCats() {
    if (S.console && hooks.cats) { hooks.cats(); return; }
    if (S.view === 'library') updateLibrary();
    else if (S.view === 'collections' || S.view === 'game') showView(S.view, { silent: true });
  }

  function catNameProblem(raw, exceptId) {
    const n = oneName(raw);
    if (!n) return 'Donne un nom à la catégorie.';
    if (userCats().some(c => c.id !== exceptId && F.fold(c.name) === F.fold(n))) return 'Une catégorie porte déjà ce nom.';
    if (!exceptId && userCats().length >= F.USERCAT_MAX) return 'Tu as atteint le maximum de ' + F.USERCAT_MAX + ' catégories.';
    return '';
  }

  // Fenêtre « nom de la catégorie » (création ou renommage). onDone(nom) est appelé une fois le nom accepté.
  function askCatName(opts) {
    const input = h('input', {
      type: 'text', id: 'cat-name', class: 'input', maxlength: F.USERCAT_NAME_MAX, value: opts.initial || '', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'Par exemple : Coop entre amis', 'aria-label': 'Nom de la catégorie'
    });
    const err = h('p', { id: 'cat-name-err', class: 'cat-err', role: 'alert', hidden: true });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const ok = document.getElementById('cat-name-ok'); if (ok) ok.click(); } });
    openModal({
      title: opts.title,
      body: h('div', { class: 'cat-ask' }, h('label', { for: 'cat-name', class: 'cat-ask-label' }, 'Nom de la catégorie'), input, err),
      buttons: [
        { label: 'Annuler', id: 'cat-name-cancel' },
        {
          label: opts.ok || 'Créer', id: 'cat-name-ok', primary: true,
          onClick: async () => {
            const problem = catNameProblem(input.value, opts.exceptId);
            if (problem) { err.textContent = problem; err.hidden = false; input.focus(); return true; }
            await opts.onDone(oneName(input.value));
          }
        }
      ]
    });
  }

  function createCatFlow(gameIds, then) {
    askCatName({
      title: 'Nouvelle catégorie',
      onDone: async (name) => {
        const id = newCatId();
        await saveUserCats(userCats().concat([{ id, name, games: gameIds || [] }]));
        toast('Catégorie « ' + name + ' » créée.');
        if (then) then(id); else repaintCats();
      }
    });
  }

  function renameCatFlow(id) {
    const c = userCats().find(x => x.id === id);
    if (!c) return;
    askCatName({
      title: 'Renommer la catégorie', initial: c.name, ok: 'Renommer', exceptId: id,
      onDone: async (name) => {
        await saveUserCats(userCats().map(x => x.id === id ? { id: x.id, name, games: x.games } : x));
        toast('Catégorie renommée : « ' + name + ' ».');
        repaintCats();
      }
    });
  }

  async function deleteCatFlow(id) {
    const c = userCats().find(x => x.id === id);
    if (!c) return false;
    const ok = await confirmModal('Supprimer cette catégorie ?', '« ' + c.name + ' » est supprimée. Les jeux qu\'elle contient ne sont pas touchés : ils restent dans ta bibliothèque.', 'Supprimer', true);
    if (!ok) return false;
    await saveUserCats(userCats().filter(x => x.id !== id));
    toast('Catégorie « ' + c.name + ' » supprimée.');
    return true;
  }

  async function toggleGameCat(g, catId) {
    const c = userCats().find(x => x.id === catId);
    if (!c) return;
    const has = c.games.includes(g.id);
    await saveUserCats(userCats().map(x => x.id === catId ? { id: x.id, name: x.name, games: has ? x.games.filter(i => i !== g.id) : x.games.concat([g.id]) } : x));
    toast('« ' + g.title + ' » ' + (has ? 'retiré de' : 'ajouté à') + ' « ' + c.name + ' ».');
    repaintCats();
  }

  // Choisir d'un coup les jeux d'une catégorie : liste avec recherche et cases à cocher.
  function openCatPicker(catId) {
    const cat = userCats().find(c => c.id === catId);
    if (!cat) return;
    const chosen = new Set(cat.games);
    const known = new Set(S.games.map(g => g.id));
    const sorted = S.games.slice().sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    let q = '';
    const list = h('div', { id: 'catpick-list', class: 'catpick-list', role: 'group', 'aria-label': 'Jeux de la bibliothèque' });
    const count = h('span', { id: 'catpick-n', class: 'catpick-n', 'aria-live': 'polite' });
    const say = () => { count.textContent = chosen.size + (chosen.size > 1 ? ' jeux choisis' : ' jeu choisi'); };
    const SHOW_MAX = 300;
    const paint = () => {
      const fq = F.fold(q.trim());
      const rows = sorted.filter(g => !fq || F.fold(g.title).includes(fq));
      clear(list);
      rows.slice(0, SHOW_MAX).forEach(g => list.appendChild(h('label', { class: 'catpick-row', 'data-id': g.id },
        h('input', { type: 'checkbox', checked: chosen.has(g.id), 'aria-label': g.title, onchange: (e) => { if (e.target.checked) chosen.add(g.id); else chosen.delete(g.id); say(); } }),
        coverNode(g, 'catpick-cover'),
        h('span', { class: 'catpick-title' }, g.title),
        h('span', { class: 'catpick-sub' }, F.launchersOf(g).join(' · ')))));
      if (rows.length > SHOW_MAX) list.appendChild(h('p', { class: 'status-line' }, 'Précise ta recherche pour voir les ' + (rows.length - SHOW_MAX) + ' autres jeux.'));
      if (!rows.length) list.appendChild(h('p', { class: 'status-line', id: 'catpick-none' }, 'Aucun jeu ne correspond à « ' + q.trim() + ' ».'));
    };
    say();
    paint();
    openModal({
      title: 'Jeux de « ' + cat.name + ' »',
      body: h('div', { class: 'catpick' },
        h('input', { type: 'search', id: 'catpick-q', class: 'input', placeholder: 'Chercher un jeu…', autocomplete: 'off', 'aria-label': 'Chercher un jeu', oninput: (e) => { q = e.target.value; paint(); } }),
        list, count),
      buttons: [
        { label: 'Annuler', id: 'catpick-cancel' },
        {
          label: 'Enregistrer', id: 'catpick-save', primary: true,
          onClick: async () => {
            const keepOthers = cat.games.filter(id => !known.has(id));   // jeux retirés de la bibliothèque : on ne les touche pas
            await saveUserCats(userCats().map(x => x.id === catId ? { id: x.id, name: x.name, games: Array.from(chosen).concat(keepOthers) } : x));
            toast('« ' + cat.name + ' » : ' + chosen.size + (chosen.size > 1 ? ' jeux.' : ' jeu.'));
            repaintCats();
          }
        }
      ]
    });
  }

  // Petit menu « Mes catégories » sur un jeu (bouton de la jaquette) : cocher / décocher, ou créer une catégorie avec ce jeu dedans.
  function closeCatPop(focusBack) {
    const pop = $('#cat-pop');
    if (!pop) return;
    const back = pop._opener;
    pop.remove();
    if (focusBack && back && document.contains(back)) back.focus({ preventScroll: true });
  }
  function openCatPop(g, anchor) {
    closeCatPop(false);
    const pop = h('div', { id: 'cat-pop', class: 'cat-pop', role: 'group', 'aria-label': 'Mes catégories : ' + g.title });
    pop._opener = anchor;
    const paint = () => {
      clear(pop);
      const mine = g.userCats || [];
      pop.appendChild(h('div', { class: 'cat-pop-head' }, 'Mes catégories'));
      if (!userCats().length) pop.appendChild(h('p', { class: 'cat-pop-none' }, 'Aucune catégorie pour l\'instant.'));
      for (const c of userCats()) {
        pop.appendChild(h('label', { class: 'cat-pop-row', 'data-cat': c.id },
          h('input', {
            type: 'checkbox', checked: mine.includes(c.id),
            onchange: async () => {
              const has = mine.includes(c.id);
              await saveUserCats(userCats().map(x => x.id === c.id ? { id: x.id, name: x.name, games: has ? x.games.filter(i => i !== g.id) : x.games.concat([g.id]) } : x));
              toast('« ' + g.title + ' » ' + (has ? 'retiré de' : 'ajouté à') + ' « ' + c.name + ' ».');
              if (S.view === 'library' && S.filter.userCats && S.filter.userCats.length) { closeCatPop(false); repaintCats(); return; }
              paint();
              const again = pop.querySelector('[data-cat="' + c.id + '"] input');
              if (again) again.focus({ preventScroll: true });
              if (S.view === 'collections') repaintCats();
            }
          }),
          h('span', { class: 'cat-pop-name' }, c.name)));
      }
      pop.appendChild(h('button', {
        type: 'button', class: 'cat-pop-new', id: 'cat-pop-new',
        onclick: () => { closeCatPop(false); createCatFlow([g.id]); }
      }, '+ Nouvelle catégorie…'));
    };
    paint();
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth || 240;
    const hgt = pop.offsetHeight || 200;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
    pop.style.top = Math.max(8, Math.min(window.innerHeight - hgt - 8, r.bottom + 6)) + 'px';
    const first = pop.querySelector('input,button');
    if (first) first.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', (e) => { if ($('#cat-pop') && !(e.target.closest && (e.target.closest('#cat-pop') || e.target.closest('.quick-cat')))) closeCatPop(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#cat-pop')) { e.stopPropagation(); closeCatPop(true); } }, true);
  window.addEventListener('scroll', () => { if ($('#cat-pop')) closeCatPop(false); }, { passive: true, capture: true });

  // Ligne « Mes catégories » de la fiche d'un jeu : une pastille par catégorie (cliquer pour ajouter / retirer) + « Nouvelle catégorie ».
  function userCatsRow(g) {
    const mine = g.userCats || [];
    return h('div', { class: 'pills ucat-row', id: 'ucat-row' }, h('span', { class: 'lbl' }, 'Mes catégories'),
      userCats().map(c => {
        const on = mine.includes(c.id);
        return h('button', {
          type: 'button', class: 'pill ucat-pill' + (on ? ' on' : ''), 'data-cat': c.id, 'aria-pressed': on ? 'true' : 'false',
          title: on ? 'Retirer de « ' + c.name + ' »' : 'Ajouter à « ' + c.name + ' »', onclick: () => toggleGameCat(g, c.id)
        }, (on ? '✓ ' : '+ ') + c.name);
      }),
      h('button', { type: 'button', class: 'pill ucat-new', id: 'btn-ucat-new', onclick: () => createCatFlow([g.id]) }, '+ Nouvelle catégorie'));
  }

  // ---------- Bibliothèque ----------

  function baseGames() {
    return S.games;
  }

  // Largeur de la recherche en loupe (0.32) : 46 px (la loupe seule) au repos ; déployée, elle suit la longueur du texte tapé (240 à 560 px).
  let searchMeasure = null;
  const SEARCH_SIZE = 42;   // côté de la loupe fermée (px) ; le texte tapé commence juste après
  function fitSearch(box, input, leaving) {
    if (!box || !input) return;
    const open = !!input.value || (!leaving && document.activeElement === input);
    box.classList.toggle('open', open);
    let w = SEARCH_SIZE;
    if (open) {
      let tw = 0;
      if (input.value) {
        try {
          if (!searchMeasure) searchMeasure = document.createElement('canvas').getContext('2d');
          const cs = getComputedStyle(input);
          searchMeasure.font = (cs.fontStyle || 'normal') + ' ' + (cs.fontWeight || '400') + ' ' + (cs.fontSize || '15px') + ' ' + (cs.fontFamily || 'sans-serif');
          tw = Math.ceil(searchMeasure.measureText(input.value).width);
        } catch (e) { tw = input.value.length * 9; }
      }
      w = Math.max(240, Math.min(560, tw + SEARCH_SIZE + 48));
    }
    box.style.width = w + 'px';
  }

  function buildLibrary() {
    const main = $('#main');
    // 1.4.6 (demandé) : en mode bureau, plus de ligne de titre ; les onglets « Bibliothèque / Statistiques / Captures »,
    // « Ajouter » et « Synchroniser » sont dans la barre, sur la ligne de la recherche.
    const desk = !S.console && !!window.OmniBureau;
    main.appendChild(h('h1', { class: 'sr-only' }, desk ? 'Jeux' : 'Bibliothèque'));
    main.appendChild(h('div', { id: 'notice-slot' }));
    main.appendChild(h('div', { id: 'welcome', hidden: true }));
    const quick = (id, label) => h('button', { type: 'button', id, class: 'seg-btn', 'aria-pressed': 'false' }, h('span', null, label), h('span', { class: 'n', id: id + '-n' }));
    const toggle = (key, after) => () => { S.filter[key] = !S.filter[key]; if (after) after(); S.visible = PAGE_SIZE; updateLibrary(); };
    const bind = (el, fn) => { el.addEventListener('click', fn); return el; };
    // Recherche (0.32) : au repos, seule la loupe est visible ; le champ se déploie quand on clique dessus (ou avec Ctrl + F, « / »), s'élargit
    // au fil de ce qu'on tape, et se replie quand on le quitte vide. Avec du texte dedans, il reste déployé pour montrer ce qui est cherché.
    const searchInput = h('input', {
      id: 'q', type: 'search', placeholder: 'Un jeu, un launcher…', value: S.filter.query, autocomplete: 'off',
      title: 'Rechercher un jeu ou un launcher (Ctrl + F)',
      oninput: (e) => { S.filter.query = e.target.value; S.visible = PAGE_SIZE; fitSearch(searchBox, searchInput); updateLibrary(); },
      onfocus: () => fitSearch(searchBox, searchInput),
      onblur: () => fitSearch(searchBox, searchInput, true),
      onkeydown: (e) => {
        if (e.key !== 'Escape') return;
        // Échap : efface d'abord ce qui est tapé, puis replie le champ.
        if (searchInput.value) { e.preventDefault(); e.stopPropagation(); searchInput.value = ''; S.filter.query = ''; S.visible = PAGE_SIZE; fitSearch(searchBox, searchInput); updateLibrary(); }
        else { e.stopPropagation(); searchInput.blur(); }
      }
    });
    const searchBox = h('div', { class: 'search sx', id: 'q-box' },
      h('label', { for: 'q', class: 'sr-only' }, 'Rechercher un jeu ou un launcher'),
      searchInput,
      icon('search', 20));
    fitSearch(searchBox, searchInput);
    const full = h('div', { id: 'lib-full', style: 'display:flex;flex-direction:column;gap:12px' },
      h('div', { class: 'lib-bar' },
        // Ligne du haut : ce qu'on affiche (recherche, onglets rapides), puis à droite le nombre de jeux, la taille des jaquettes et « Synchroniser ».
        h('div', { class: 'lib-row lib-top' },
          desk ? window.OmniBureau.sectionTabs('jeux', 'library') : null,
          searchBox,
          h('div', { class: 'seg', role: 'group', 'aria-label': 'Affichage rapide' },
            bind(quick('btn-all', 'Tous'), () => { Object.assign(S.filter, { dupOnly: false, familyOnly: false, installedOnly: false, favOnly: false, recentOnly: false, softwareOnly: false }); S.visible = PAGE_SIZE; updateLibrary(); }),
            bind(quick('btn-inst', 'Installés'), toggle('installedOnly')),
            bind(quick('btn-fav', 'Favoris'), toggle('favOnly'))),
          h('div', { class: 'lib-tools' },
            h('div', { class: 'lib-info' }, h('span', { id: 'summary', class: 'sr-only', 'aria-live': 'polite' }), h('span', { id: 'stats', class: 'sr-only' })),
            desk ? window.OmniBureau.libActions() : [h('div', { id: 'fsort', class: 'lib-sortbox' }), viewModeSeg()])),
        // Ligne du bas : plateformes, puis « Trié par » et les filtres (genres, catégories, studio, temps de jeu) ; les menus se mettent à jour à chaque clic.
        // 0.40 : le tiroir enveloppe les deux lignes de filtres ; dans l'ancien style il est « transparent » (display:contents), rien ne change.
        h('div', { id: 'lib-drawer', class: 'lib-drawer' },
          h('div', { class: 'lib-row lib-filters' },
            // 1.1.4 (demandé) : plus de bouton « Filtres » : les filtres sont toujours affichés sur la même ligne.
            h('div', { id: 'chips', class: 'chips', role: 'group', 'aria-label': 'Filtrer par launcher' }),
            h('div', { id: 'fchips', class: 'chips' }),
            h('div', { id: 'achips', class: 'achips', role: 'group', 'aria-label': 'Filtres actifs', hidden: true }),
            desk ? h('div', { class: 'lib-view' }, h('div', { id: 'fsort', class: 'lib-sortbox' }), viewModeSeg()) : null),
          h('div', { id: 'ucats', class: 'chips ucats', role: 'group', 'aria-label': 'Mes catégories', hidden: true }))),
      h('div', { class: 'lib-body' },
        h('div', { class: 'lib-grid-wrap', id: 'grid-wrap' })));
    main.appendChild(full);
    // 0.40 : animation d'entrée du style « Studio » (la classe « enter » ne vit qu'un instant : les rafraîchissements ne la rejouent pas)
    full.classList.add('enter');
    setTimeout(() => full.classList.remove('enter'), 1200);
    watchBar();
    requestAnimationFrame(() => fitSearch(searchBox, searchInput));   // une fois dans la page, la police est connue : largeur exacte si une recherche est déjà tapée
    updateLibrary();
  }

  function updateLibrary() {
    if (S.view !== 'library' || !$('#lib-full')) return;
    const none = S.games.length === 0;
    $('#lib-full').hidden = none;
    const welcome = $('#welcome');
    welcome.hidden = !none;
    clear(welcome);
    if (none) {
      welcome.appendChild(h('div', { class: 'empty' },
        h('h2', { class: 'display' }, 'Bienvenue dans Omni'),
        h('p', null, 'Ta bibliothèque est vide. Le plus simple pour commencer : te connecter à Steam et à Epic Games (page « Connexion ») pour retrouver tous tes jeux, puis ajouter les autres (GOG, EA…) à la main ou avec ton export Playnite (JSON ou CSV).'),
        h('div', { class: 'row', style: 'justify-content:center' },
          h('button', { type: 'button', class: 'btn primary', id: 'btn-welcome-conn', onclick: goAccounts }, 'Me connecter (Steam, Epic…)'),
          h('button', { type: 'button', class: 'btn', id: 'btn-welcome-sync', onclick: doSync }, 'Détecter les jeux installés'),
          h('button', { type: 'button', class: 'btn', onclick: importCsvFlow }, 'Importer un fichier (JSON ou CSV)'),
          h('button', { type: 'button', class: 'btn', onclick: openAddModal }, 'Ajouter un jeu'))));
    }
    renderNotice();
    renderBusy();
    if (none) { const s = $('#summary'); if (s) s.textContent = 'Aucun jeu pour l\'instant'; return; }

    const base = baseGames();
    const list = (viewModeId() === 'tableau' && tableSort()) ? sortForTable(F.apply(base, S.filter)) : F.apply(base, S.filter);
    if (viewModeId() === 'tableau' && (tableSort() || {}).key === 'size') dtWantAll(list);
    const f = S.filter;
    renderSummary(list.length);
    const seg = (id, on, n) => { const b = $('#' + id); b.setAttribute('aria-pressed', on ? 'true' : 'false'); $('#' + id + '-n').textContent = n === null ? '' : String(n); };
    seg('btn-all', !(f.dupOnly || f.familyOnly || f.installedOnly || f.favOnly || f.recentOnly || f.softwareOnly), base.length);
    seg('btn-inst', f.installedOnly, base.filter(F.isInstalled).length);
    seg('btn-fav', f.favOnly, base.filter(g => g.favorite).length);
    const count = $('#dz-count');
    if (count) count.textContent = String(S.games.length);
    paintViewMode();
    renderChips(base);
    renderFilterChips();
    renderUCatStrip(base);
    renderActiveChips(list.length);
    renderStats();
    S.lastList = list;
    renderGrid(list);
    renderRuler(list);
    paintDensity();
    barMetrics();
  }

  // ---------- Collections (mode bureau) : les mêmes que celles du mode console, rangées par ordre alphabétique dans chaque famille ----------

  const COLL_KIND_LABEL = { perso: 'Ma catégorie', saga: 'Saga', genre: 'Genre', mode: 'Mode de jeu', library: 'Ma bibliothèque', launcher: 'Launcher', era: 'Époque', studio: 'Studio' };

  // « Propriétaire » (fiche) : pour un jeu Steam, à qui appartient la licence. Jeu de la Steam Famille : le pseudo du compte quand ce PC le connaît
  // (comptes déjà connectés dans le client Steam), sinon la fin de son identifiant ; jeu à toi : « Toi » + ton pseudo si on le connaît.
  function ownerRow(g, people, ownerId, ownerName) {
    const steam = (g.sources || []).find(x => x.launcher === 'Steam');
    if (!steam) return null;
    let text = '';
    if (ownerId) text = ownerName || 'Un autre compte de ta famille Steam';   // 1.4.5 : plus aucun morceau d'identifiant à l'écran
    else if (steam.origin === 'owned') {
      const mine = /^\d{17}$/.test(String(steam.ownerId || '')) ? people[steam.ownerId] : '';
      text = mine ? 'Toi (' + mine + ')' : 'Toi';
    }
    if (!text) return null;
    return h('div', null, h('div', { class: 'k' }, 'Propriétaire'), h('div', { class: 'v', id: 'meta-owner' }, text));
  }

  function collCard(c) {
    const pick = c.games.slice().sort((x, y) => (F.isInstalled(y) - F.isInstalled(x)) || (y.favorite - x.favorite) || x.title.localeCompare(y.title, 'fr')).slice(0, 3);
    return h('button', {
      type: 'button', class: 'coll-card', 'data-coll': c.id, 'aria-label': c.name + ' — ' + c.count + (c.count > 1 ? ' jeux' : ' jeu') + (c.note ? ' — ' + c.note : ''),
      onclick: () => { S.collOpen = c.id; S.visible = PAGE_SIZE; showView('collections'); }
    },
    h('span', { class: 'coll-covers' }, pick.map(g => coverNode(g, 'coll-cover'))),
    h('span', { class: 'coll-name' }, c.name),
    h('span', { class: 'coll-meta' }, h('span', null, c.count + (c.count > 1 ? ' jeux' : ' jeu')), h('span', { class: 'coll-kind' }, COLL_KIND_LABEL[c.kind] || '')));
  }

  function renderCollections() {
    const main = $('#main');
    const all = F.collections(S.games);
    if (S.collOpen && !all.some(c => c.id === S.collOpen)) S.collOpen = null;
    const cur = S.collOpen ? all.find(c => c.id === S.collOpen) : null;
    const kinds = F.COLLECTION_KINDS.filter(([k]) => k === 'perso' || all.some(c => c.kind === k));   // « Mes catégories » est toujours là, même vide
    if (S.collKind && S.collKind !== 'all' && !kinds.some(([k]) => k === S.collKind)) S.collKind = 'all';
    const kind = S.collKind || 'all';
    main.appendChild(h('div', { id: 'notice-slot' }));
    if (!S.games.length) {
      main.appendChild(pageHead('Collections', 'Ta bibliothèque est vide pour l\'instant.', 'coll-sub'));
      main.appendChild(h('div', { class: 'empty' }, h('div', null, 'Synchronise tes launchers pour voir tes jeux rangés automatiquement.'),
        h('button', { type: 'button', class: 'btn primary', id: 'btn-coll-sync', onclick: doSync }, 'Détecter les jeux installés')));
      return;
    }
    if (cur) {
      main.appendChild(h('div', { class: 'coll-head' },
        h('button', { type: 'button', class: 'back', id: 'btn-coll-back', onclick: () => { S.collOpen = null; showView('collections'); } }, icon('back', 18), 'Collections'),
        h('h1', { class: 'display', id: 'coll-title' }, cur.name),
        h('p', { class: 'sub', id: 'coll-sub' }, cur.count + (cur.count > 1 ? ' jeux' : ' jeu') + (cur.note ? ' · ' + cur.note : (cur.kind === 'saga' ? ' · rangés par date de sortie' : ' · rangés par ordre alphabétique'))),
        cur.kind === 'perso' ? h('div', { class: 'row coll-owner', id: 'coll-owner' },
          h('button', { type: 'button', class: 'btn primary', id: 'btn-cat-pick', onclick: () => openCatPicker(cur.userCat) }, 'Choisir les jeux'),
          h('button', { type: 'button', class: 'btn', id: 'btn-cat-rename', onclick: () => renameCatFlow(cur.userCat) }, 'Renommer'),
          h('button', { type: 'button', class: 'btn danger', id: 'btn-cat-delete', onclick: async () => { if (await deleteCatFlow(cur.userCat)) { S.collOpen = null; showView('collections'); } } }, 'Supprimer la catégorie')) : null));
      // Les sagas sont rangées par date de sortie (puis par numéro) ; les autres collections par titre.
      const list = cur.kind === 'saga' ? cur.games.slice() : cur.games.slice().sort((x, y) => x.title.localeCompare(y.title, 'fr'));
      if (!list.length) {
        main.appendChild(h('div', { class: 'empty', id: 'coll-empty' }, h('div', null, cur.kind === 'perso'
          ? 'Cette catégorie est vide. « Choisir les jeux » en ajoute plusieurs d\'un coup ; le bouton sur chaque jaquette (ou la fiche du jeu) en ajoute un seul.'
          : 'Aucun jeu dans cette collection.')));
        return;
      }
      const shown = list.slice(0, S.visible);
      gameGrid(shown).forEach(n => main.appendChild(n));
      wireMore(main, list, shown.length);
      return;
    }
    const total = kind === 'all' ? all : all.filter(c => c.kind === kind);
    // 1.4.5 : comme la maquette validée : titre et nombre, recherche et ordre à droite, familles en dessous, puis de grandes tuiles.
    main.appendChild(h('div', { class: 'coll-top' },
      h('h1', { class: 'display' }, 'Collections'),
      h('span', { class: 'dz-count', id: 'coll-sub' }, String(total.length)),
      h('div', { class: 'coll-find' },
        h('input', {
          type: 'search', id: 'coll-q', class: 'input', placeholder: 'Chercher une collection…', autocomplete: 'off', 'aria-label': 'Chercher une collection', value: S.collQ || '',
          oninput: (e) => { S.collQ = e.target.value; paintColl(); }
        }),
        h('select', { class: 'input coll-sort', id: 'coll-sort', 'aria-label': 'Ordre des collections', onchange: (e) => { S.collSort = e.target.value; paintColl(); } },
          h('option', { value: 'az', selected: S.collSort === 'az' }, 'De A à Z'),
          h('option', { value: 'size', selected: S.collSort !== 'az' }, 'Plus de jeux d\'abord')))));
    main.appendChild(h('div', { class: 'coll-tools' },
      h('div', { id: 'coll-bar', class: 'chips', role: 'group', 'aria-label': 'Familles de collections' },
        [['all', 'Toutes']].concat(kinds).map(([id, label]) => h('button', {
          type: 'button', class: 'chip', 'data-kind': id, 'aria-pressed': kind === id ? 'true' : 'false',
          onclick: () => { S.collKind = id; showView('collections'); }
        }, label)))));
    const holder = h('div', { id: 'coll-list' });
    main.appendChild(holder);
    const ordered = (list) => {
      const q = F.fold(String(S.collQ || '').trim());
      const kept = q ? list.filter(c => F.fold(c.name).includes(q)) : list.slice();
      if (kind === 'perso') return kept;   // mes catégories : dans l'ordre où je les ai créées
      if (S.collSort !== 'az') return kept.sort((x, y) => y.count - x.count || F.fold(x.name).localeCompare(F.fold(y.name), 'fr'));
      return kept.sort((x, y) => F.fold(x.name).localeCompare(F.fold(y.name), 'fr'));
    };
    function paintColl() {
      clear(holder);
      const searching = !!String(S.collQ || '').trim();
      const fam = ordered(total);
      const tiles = fam.map(collCard);
      // La tuile « Nouvelle catégorie » vient en premier, là où elle a un sens (et pas au milieu d'une recherche).
      if (!searching && (kind === 'all' || kind === 'perso')) tiles.unshift(h('button', {
        type: 'button', class: 'coll-new', id: 'btn-cat-new',
        onclick: () => createCatFlow([], (id) => { S.collOpen = 'perso:' + id; S.visible = PAGE_SIZE; showView('collections'); })
      }, icon('plus', 26), h('span', null, 'Nouvelle catégorie')));
      holder.appendChild(h('div', { class: 'coll-grid' }, tiles));
      if (!fam.length && kind === 'perso' && !searching) holder.appendChild(h('p', { class: 'status-line', id: 'coll-perso-empty' }, 'Crée tes propres catégories (« Coop entre amis », « À finir cet été »…) avec « Nouvelle catégorie » : tu y ranges les jeux que tu veux.'));
      else if (!fam.length) holder.appendChild(h('p', { class: 'status-line', id: 'coll-none' }, searching ? 'Aucune collection ne correspond à « ' + String(S.collQ).trim() + ' ».' : 'Aucune collection.'));
    }
    paintColl();
    if (!all.some(c => c.kind === 'genre' && c.name !== F.NO_GENRE)) {
      main.appendChild(h('p', { class: 'status-line' }, 'Les genres arrivent avec la récupération des infos des jeux (Steam…) : elle se fait toute seule après une synchronisation.'));
    }
  }

  // ----- Puces des filtres actifs (supprimables une à une) et « Tout effacer » -----

  function activeChipList() {
    const f = S.filter;
    const out = [];
    const arr = (key, kind, label) => (f[key] || []).forEach(v => out.push({ key: kind + ':' + v, label: (label ? label + ' : ' : '') + v, remove: () => { f[key] = f[key].filter(x => x !== v); } }));
    arr('launchers', 'launcher');
    arr('genres', 'genre');
    arr('categories', 'cat');
    (f.userCats || []).forEach(id => out.push({ key: 'ucat:' + id, label: 'Ma catégorie : ' + (F.userCatName(id) || id), remove: () => { f.userCats = f.userCats.filter(x => x !== id); } }));
    arr('studios', 'studio');
    (f.statuses || []).forEach(v => out.push({ key: 'status:' + v, label: 'Suivi : ' + (((window.OmniExtras && window.OmniExtras.STATUS.find(x => x[0] === v)) || [])[1] || v), remove: () => { f.statuses = f.statuses.filter(x => x !== v); } }));
    arr('hours', 'hours');
    arr('tags', 'tag');
    const flag = (key, label) => { if (f[key]) out.push({ key: 'flag:' + key, label, remove: () => { f[key] = false; } }); };
    flag('installedOnly', 'Installés');
    flag('favOnly', 'Favoris');
    flag('recentOnly', 'Récemment joués');
    flag('softwareOnly', 'Logiciel');
    flag('dupOnly', 'Doublons');
    flag('familyOnly', 'Steam Famille');
    return out;
  }

  // Rangée « Mes catégories » : visible dans Favoris (pour classer ses favoris) et dès qu'une catégorie est choisie.
  function renderUCatStrip(base) {
    const box = $('#ucats');
    if (!box) return;
    const f = S.filter;
    const chosen = f.userCats || [];
    const show = !!f.favOnly || chosen.length > 0;
    box.hidden = !show;
    clear(box);
    if (!show) return;
    const pool = f.favOnly ? base.filter(g => g.favorite) : base;
    box.appendChild(h('span', { class: 'ucats-lbl' }, f.favOnly ? 'Classer mes favoris :' : 'Mes catégories :'));
    for (const c of userCats()) {
      const n = pool.reduce((k, g) => k + ((g.userCats || []).includes(c.id) ? 1 : 0), 0);
      const on = chosen.includes(c.id);
      box.appendChild(h('button', {
        type: 'button', class: 'chip', 'data-ucat': c.id, 'aria-pressed': on ? 'true' : 'false',
        onclick: () => { toggleKey('userCats', c.id); updateLibrary(); }
      }, c.name, h('span', { class: 'n' }, String(n))));
    }
    box.appendChild(h('button', { type: 'button', class: 'chip ucat-add', id: 'btn-ucat-add', onclick: () => createCatFlow([]) }, '+ Nouvelle catégorie'));
  }

  function renderActiveChips(found) {
    const box = $('#achips');
    if (!box) return;
    clear(box);
    const any = activeChipList().length > 0 || !!S.filter.query;
    box.hidden = !any;
    if (!any) return;
    box.appendChild(h('button', { type: 'button', class: 'link-btn', id: 'btn-clear-all', onclick: clearAllFilters }, 'Tout effacer'));
    box.appendChild(h('span', { class: 'lib-found' }, found > 1 ? found + ' jeux trouvés' : found + ' jeu trouvé'));
  }

  // « Tout effacer » : plus aucun filtre ni recherche ; le tri et la taille des jaquettes restent comme ils sont.
  function clearAllFilters() {
    const keep = { sort: S.filter.sort };
    S.filter = Object.assign(F.blankFilter(), keep);
    S.visible = PAGE_SIZE;
    const q = $('#q');
    if (q) q.value = '';
    updateLibrary();
  }

  // ----- Taille des jaquettes : Compact (10 par ligne), Normal (8), Grand (6) -----

  const DENSITIES = [['compact', 'Compact', 10], ['normal', 'Normal', 8], ['large', 'Grand', 6]];
  const densityId = () => (DENSITIES.some(d => d[0] === S.settings.gridDensity) ? S.settings.gridDensity : 'normal');
  function paintDensity() {
    const grid = $('#grid');
    if (grid) grid.setAttribute('data-dens', densityId());
    paintViewMode();
  }
  function setDensity(id) {
    if (!DENSITIES.some(d => d[0] === id)) return;
    S.settings.gridDensity = id;
    const patch = { gridDensity: id };
    if (viewModeId() !== 'jaquettes') {   // choisir une taille de jaquettes ramène aux jaquettes
      S.settings.viewMode = 'jaquettes';
      patch.viewMode = 'jaquettes';
      call('saveSettings', patch);
      if (S.view === 'library') updateLibrary();
      else if (S.view === 'collections') showView('collections', { silent: true });
      return;
    }
    paintDensity();
    call('saveSettings', patch);
  }

  // ----- Façons d'afficher les jeux (comme l'explorateur de fichiers) : jaquettes (3 tailles), icônes, liste, panorama (identifiant « details », 0.33 : liste + grande fiche à droite ; renommé « Panorama » en 0.34) -----
  // Ordre des boutons (1.0) : les trois tailles de jaquettes, puis Panorama, Liste, Détail.
  // 0.39 avait retiré « Icônes » et « Liste » ; 1.0 ramène « Liste » (compacte : petite image, titre, launcher, installé ou non) et ajoute « Détail » (identifiant « tableau » :
  // un tableau qu'on trie en cliquant sur le titre d'une colonne). Un ancien réglage « icones » → jaquettes.
  const VIEW_MODES = [['jaquettes', 'Jaquettes', 'grid', 'Jaquettes : grandes images (3 tailles)'],
    ['details', 'Panorama', 'split', 'Panorama : la liste des jeux à gauche, la grande fiche du jeu à droite (image, Jouer, à propos, activité, succès)'],
    ['liste', 'Liste', 'rows', 'Liste : une ligne par jeu (petite image, titre, launcher, installé ou non)'],
    ['tableau', 'Détail', 'table', 'Détail : un tableau (temps de jeu, taille sur disque, succès, genre, date de sortie) qu\'on trie en cliquant sur le titre d\'une colonne']];
  const LEGACY_VIEW = { icones: 'jaquettes' };
  const viewModeId = () => { const m = LEGACY_VIEW[S.settings.viewMode] || S.settings.viewMode; return VIEW_MODES.some(v => v[0] === m) ? m : 'details'; };   // 0.34 : « Panorama » est la vue par défaut

  // Un seul groupe de boutons, comme l'affichage de l'explorateur : trois tailles de jaquettes, puis Panorama, icônes, liste.
  const SIZE_CHOICES = { large: ['grid', 'Grandes jaquettes'], normal: ['tiles', 'Jaquettes moyennes'], compact: ['tiles4', 'Petites jaquettes'] };
  function viewModeSeg() {
    const btns = DENSITIES.slice().reverse().map(([id, , cols]) => h('button', {
      type: 'button', class: 'seg-btn', id: 'dens-' + id, 'data-dens': id, title: SIZE_CHOICES[id][1] + ' (' + cols + ' par ligne au plus)', 'aria-label': SIZE_CHOICES[id][1],
      'aria-pressed': 'false', onclick: () => setDensity(id)
    }, icon(SIZE_CHOICES[id][0], 18)));
    VIEW_MODES.filter(v => v[0] !== 'jaquettes').forEach(([id, label, ic, hint]) => btns.push(h('button', {
      type: 'button', class: 'seg-btn', id: 'vm-' + id, 'data-vm': id, title: hint, 'aria-label': label, 'aria-pressed': 'false', onclick: () => setViewMode(id)
    }, icon(ic, 18))));
    return h('div', { class: 'seg vmodes', id: 'lib-viewmode', role: 'group', 'aria-label': 'Façon d\'afficher les jeux' }, btns);
  }
  function paintViewMode() {
    const cur = viewModeId();
    const dens = densityId();
    document.querySelectorAll('#lib-viewmode .seg-btn').forEach(b => {
      const on = b.dataset.dens ? (cur === 'jaquettes' && b.dataset.dens === dens) : b.dataset.vm === cur;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function setViewMode(id) {
    if (!VIEW_MODES.some(v => v[0] === id) || viewModeId() === id) return;
    S.settings.viewMode = id;
    call('saveSettings', { viewMode: id });
    if (S.view === 'library') updateLibrary();
    else if (S.view === 'collections') showView('collections', { silent: true });
  }
  // ----- Barre collante (0.34) : toujours la même taille, elle ne bouge plus quand on défile ; hauteur mesurée pour les sauts (règle A–Z, ancres, fiche de droite) -----

  function barMetrics() {
    const bar = document.querySelector('.lib-bar');
    const full = $('#lib-full');
    if (bar && full) full.style.setProperty('--lib-barh', bar.offsetHeight + 'px');
  }
  let barObs = null;
  // La barre peut passer sur plus de lignes quand on réduit la fenêtre : on remesure dès que sa taille change.
  function watchBar() {
    if (barObs) { barObs.disconnect(); barObs = null; }
    const bar = document.querySelector('.lib-bar');
    if (!bar || typeof ResizeObserver === 'undefined') return;
    barObs = new ResizeObserver(() => barMetrics());
    barObs.observe(bar);
  }

  // ----- Règle alphabétique (tri « Nom (A–Z) ») : un clic saute à la première lettre voulue, même au-delà de ce qui est déjà affiché -----

  const RULER = ['#'].concat('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''));
  function renderRuler(list) {
    const full = $('#lib-full');
    let ruler = $('#az-ruler');
    const on = !!full && S.filter.sort === 'az' && list.length > 24 && !(viewModeId() === 'tableau' && tableSort());   // 1.0 : pas de règle A–Z quand le tableau est trié par une colonne
    if (full) full.classList.toggle('has-ruler', on);
    if (!on) { if (ruler) ruler.remove(); return; }
    if (!ruler) { ruler = h('nav', { id: 'az-ruler', class: 'az-ruler', 'aria-label': 'Aller à une lettre' }); full.appendChild(ruler); }
    clear(ruler);
    const present = new Set(F.lettersOf(list));
    for (const l of RULER) {
      ruler.appendChild(h('button', {
        type: 'button', class: 'az-l', 'data-letter': l, disabled: !present.has(l), title: l === '#' ? 'Chiffres et symboles' : 'Aller à ' + l,
        'aria-label': l === '#' ? 'Aller aux titres qui commencent par un chiffre ou un symbole' : 'Aller à la lettre ' + l,
        onclick: () => jumpToLetter(l)
      }, l));
    }
  }
  function jumpToLetter(letter) {
    const list = S.lastList || [];
    const i = F.letterIndex(list, letter);
    if (i < 0) return;
    if (i >= S.visible) { S.visible = i + PAGE_SIZE; updateLibrary(); }   // la lettre est plus loin que ce qui est affiché : on affiche jusque-là
    const id = list[i].id;
    const el = Array.from(document.querySelectorAll('#grid .card')).find(c => c.dataset.id === id);
    if (el) el.scrollIntoView({ block: 'start', behavior: 'auto' });   // scroll-margin-top (CSS) laisse la place à la barre collante
  }

  // ----- Raccourcis : Ctrl + F (ou « / » quand aucun champ n'est actif) place le curseur dans « Rechercher un jeu ou un launcher… » -----

  function focusLibrarySearch() {
    if (S.console || !S.games.length) return false;
    if (isShopView(S.view)) return false;
    if (S.view !== 'library') showView('library', { silent: true });
    const q = $('#q');
    if (!q || q.closest('[hidden]')) return false;
    q.focus({ preventScroll: false });
    q.select();
    return true;
  }
  window.addEventListener('keydown', (e) => {
    if (S.console || e.defaultPrevented || e.altKey) return;
    const want = keysNow().search;
    const ctrlF = !!want && window.OmniKeys && window.OmniKeys.fromEvent(e) === want;
    const slash = e.key === '/' && !e.ctrlKey && !e.metaKey;
    if (!ctrlF && !slash) return;
    if (document.querySelector('#modal-root .modal')) return;
    const ae = document.activeElement;
    const typing = !!ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
    if (slash && typing) return;
    if (focusLibrarySearch()) e.preventDefault();
  });

  // ----- Menus déroulants des filtres : « Trié par », Genres, Catégories, Studio, Temps de jeu -----
  // Même principe que « Toutes les plateformes » : un bouton, une liste juste dessous, mise à jour à chaque clic (pas besoin d'aller à droite de l'écran).
  const FM_SEARCH_MIN = 12;   // au-delà de ce nombre de choix, un champ de recherche apparaît en haut du menu

  function fmDescribe(base, key) {
    const f = S.filter;
    if (key === 'sort') {
      const byColumn = viewModeId() === 'tableau' && !!tableSort();   // 1.0 : le tableau « Détail » trié par une colonne : le menu reprend la main quand on y choisit un tri
      return { title: 'Trier par', radio: true, rows: SORTS.map(([id, label]) => ({ v: id, label, n: null, on: !byColumn && f.sort === id })),
        pick: (v) => { f.sort = v; if (S.settings.tableSort) { delete S.settings.tableSort; call('saveSettings', { tableSort: '' }); } S.visible = PAGE_SIZE; }, closeOnPick: true };
    }
    if (key === 'genre') {
      return { title: 'Genres', rows: F.facet(base, g => g.genres || []).map(x => ({ v: x.value, label: x.value, n: x.count, on: f.genres.includes(x.value) })),
        pick: (v) => toggleKey('genres', v), clear: () => { f.genres = []; }, count: f.genres.length, none: 'Aucun genre pour l\'instant. Ils sont récupérés depuis Steam après la synchronisation.' };
    }
    if (key === 'cat') {
      return { title: 'Catégories', rows: F.facet(base, g => F.categoriesOf(g)).map(x => ({ v: x.value, label: x.value, n: x.count, on: f.categories.includes(x.value) })),
        pick: (v) => toggleKey('categories', v), clear: () => { f.categories = []; }, count: f.categories.length, none: 'Aucune catégorie pour l\'instant.' };
    }
    if (key === 'ucat') {
      const n = (id) => base.reduce((k, g) => k + ((g.userCats || []).includes(id) ? 1 : 0), 0);
      return { title: 'Mes catégories', rows: userCats().map(c => ({ v: c.id, label: c.name, n: n(c.id), on: (f.userCats || []).includes(c.id) })),
        pick: (v) => toggleKey('userCats', v), clear: () => { f.userCats = []; }, count: (f.userCats || []).length, none: 'Aucune catégorie pour l\'instant : crée-en une depuis la page Collections ou avec le bouton de n\'importe quelle jaquette.' };
    }
    if (key === 'status') {
      const list = window.OmniExtras ? window.OmniExtras.STATUS : [];
      return { title: 'Suivi', rows: list.map(([v, label]) => ({ v, label, n: base.filter(g => g.status === v).length, on: (f.statuses || []).includes(v) })),
        pick: (v) => toggleKey('statuses', v), clear: () => { f.statuses = []; }, count: (f.statuses || []).length, none: '' };
    }
    if (key === 'studio') {
      const keys = new Set((f.studios || []).map(F.studioKey));
      return { title: 'Studios', rows: F.studioFacet(base).map(x => ({ v: x.value, label: x.value, n: x.count, on: keys.has(F.studioKey(x.value)) })),
        pick: (v) => toggleKey('studios', v), clear: () => { f.studios = []; }, count: (f.studios || []).length, none: 'Aucun studio pour l\'instant. Ils sont récupérés depuis Steam après la synchronisation, ou saisis dans la fiche du jeu.' };
    }
    if (key === 'more') {
      const flags = [['recentOnly', 'Récemment joués'], ['softwareOnly', 'Logiciel'], ['dupOnly', 'Doublons'], ['familyOnly', 'Steam Famille']];
      const n = (k) => F.apply(base, Object.assign(F.blankFilter(), { [k]: true })).length;
      const rows = flags.map(([k, label]) => ({ v: 'f:' + k, label, n: n(k), on: !!f[k] }))
        .concat(F.facet(base, g => F.categoriesOf(g)).map(x => ({ v: 'c:' + x.value, label: x.value, n: x.count, on: f.categories.includes(x.value) })));
      return { title: 'Plus de filtres', rows, count: flags.filter(([k]) => f[k]).length + f.categories.length, none: '',
        clear: () => { for (const [k] of flags) f[k] = false; f.categories = []; },
        pick: (v) => {
          if (v.startsWith('c:')) { toggleKey('categories', v.slice(2)); return; }
          const k = v.slice(2);
          f[k] = !f[k];
          if (k === 'recentOnly' && f[k]) f.sort = 'played';
          S.visible = PAGE_SIZE;
        } };
    }
    return { title: 'Temps de jeu', rows: F.HOURS.map(x => ({ v: x, label: x, n: base.filter(g => F.bucket(F.gameHours(g)) === x).length, on: f.hours.includes(x) })),
      pick: (v) => toggleKey('hours', v), clear: () => { f.hours = []; }, count: f.hours.length, none: '' };
  }

  // Coche ou décoche une valeur dans une liste du filtre, sans redessiner (le menu le fait lui-même).
  function toggleKey(key, value) {
    const cur = S.filter[key] || [];
    S.filter[key] = cur.includes(value) ? cur.filter(x => x !== value) : cur.concat([value]);
    S.visible = PAGE_SIZE;
  }

  function closeFMenu(focusBtn) {
    if (!S.fmenu) return;
    const key = S.fmenu;
    S.fmenu = null;
    S.fmenuQ = '';
    document.querySelectorAll('.fm-menu').forEach(m => m.remove());
    document.querySelectorAll('[data-fchip]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    if (focusBtn) { const b = document.querySelector('[data-fchip="' + key + '"]'); if (b) b.focus({ preventScroll: true }); }
  }
  document.addEventListener('pointerdown', (e) => { if (S.fmenu && !(e.target.closest && e.target.closest('.fm-wrap'))) closeFMenu(false); });
  document.addEventListener('keydown', (e) => { if (S.fmenu && e.key === 'Escape') { e.stopPropagation(); closeFMenu(true); } }, true);

  function renderFilterChips() {
    const box = $('#fchips'), sortBox = $('#fsort');
    if (!box || !sortBox) return;
    const bar = box.closest('.lib-bar');
    const af = document.activeElement;
    const menuOld = bar.querySelector('.fm-list');
    const keepScroll = menuOld ? menuOld.scrollTop : 0;
    const keepFocus = af && (box.contains(af) || sortBox.contains(af)) ? (af.dataset.fmv !== undefined ? 'v:' + af.dataset.fmv : af.id === 'fm-search' ? 'search' : af.id === 'fm-clear' ? 'clear' : '') : '';
    clear(box);
    clear(sortBox);
    const f = S.filter;
    const base = baseGames();
    const one = (key, label, n, shown) => {
      const open = S.fmenu === key;
      const desc = open || key === 'sort' ? fmDescribe(base, key) : null;
      const wrap = h('div', { class: 'plat-wrap fm-wrap', 'data-fm': key });
      wrap.appendChild(h('button', {
        type: 'button', class: 'fchip' + (n ? ' on' : ''), 'data-fchip': key, 'aria-haspopup': 'true', 'aria-expanded': open ? 'true' : 'false',
        onclick: () => {
          if (S.platOpen) closePlatforms(false);
          if (S.fmenu === key) { closeFMenu(true); return; }
          S.fmenu = key; S.fmenuQ = '';
          renderFilterChips();
          const first = bar.querySelector('#fm-search') || bar.querySelector('.fm-list input');
          if (first) first.focus({ preventScroll: true });
        }
      }, h('span', null, shown || label), n ? h('span', { class: 'c' }, String(n)) : null, icon('chev', 16)));
      if (open) {
        const d = desc;
        const q = (S.fmenuQ || '').trim().toLowerCase();
        const menu = h('div', { class: 'plat-menu fm-menu', role: 'group', 'aria-label': d.title });
        menu.appendChild(h('div', { class: 'plat-head' }, h('span', null, d.title),
          d.clear ? h('button', { type: 'button', class: 'link-btn', id: 'fm-clear', disabled: !d.count, onclick: () => { d.clear(); S.visible = PAGE_SIZE; updateLibrary(); } }, 'Effacer') : null));
        if (d.rows.length > FM_SEARCH_MIN) {
          menu.appendChild(h('input', {
            type: 'search', id: 'fm-search', class: 'input fm-search', placeholder: 'Chercher…', autocomplete: 'off', value: S.fmenuQ || '', 'aria-label': 'Chercher dans ' + d.title.toLowerCase(),
            oninput: (e) => {
              S.fmenuQ = e.target.value;
              const qq = S.fmenuQ.trim().toLowerCase();
              menu.querySelectorAll('.plat-row').forEach(r => { r.hidden = !!qq && !String(r.dataset.label || '').includes(qq); });
            }
          }));
        }
        const list = h('div', { class: 'fm-list' });
        if (!d.rows.length) list.appendChild(h('div', { class: 'f-none' }, d.none || 'Rien à choisir pour l\'instant.'));
        for (const r of d.rows) {
          list.appendChild(h('label', { class: 'plat-row', 'data-label': r.label.toLowerCase(), hidden: !!q && !r.label.toLowerCase().includes(q) },
            h('input', {
              type: d.radio ? 'radio' : 'checkbox', name: 'fm-' + key, 'data-fmv': r.v, checked: r.on,
              onchange: () => { d.pick(r.v); if (d.closeOnPick) { S.fmenu = null; S.fmenuQ = ''; } updateLibrary(); if (d.closeOnPick) { const b = document.querySelector('[data-fchip="' + key + '"]'); if (b) b.focus({ preventScroll: true }); } }
            }),
            h('span', { class: 'plat-name' }, r.label), r.n === null ? null : h('span', { class: 'n' }, String(r.n))));
        }
        menu.appendChild(list);
        wrap.appendChild(menu);
      }
      return wrap;
    };
    const sortLabel = (SORTS.find(x => x[0] === f.sort) || SORTS[0])[1];
    const colSort = viewModeId() === 'tableau' ? tableSort() : null;
    sortBox.appendChild(one('sort', 'Trier par', 0, 'Trier : ' + (colSort ? I18N.tr(TSORT_LABEL[colSort.key]) + (colSort.dir === 'asc' ? ' ▲' : ' ▼') : sortLabel.replace(/ \(.*\)$/, '').toLowerCase())));
    box.appendChild(one('genre', 'Genre', f.genres.length));
    box.appendChild(one('status', 'Suivi', (f.statuses || []).length));
    box.appendChild(one('hours', 'Temps de jeu', f.hours.length));
    box.appendChild(one('ucat', 'Mes catégories', (f.userCats || []).length));
    box.appendChild(one('studio', 'Studio', (f.studios || []).length));
    box.appendChild(one('more', 'Plus', ['recentOnly', 'softwareOnly', 'dupOnly', 'familyOnly'].filter(k => f[k]).length + f.categories.length));
    // le menu ouvert garde son défilement et le focus (on vient de cocher une case) ; il ne dépasse pas de la fenêtre à droite
    const menu = bar.querySelector('.fm-menu');
    if (menu) {
      const list = menu.querySelector('.fm-list');
      if (list) list.scrollTop = keepScroll;
      const r = menu.getBoundingClientRect();
      if (r.right > window.innerWidth - 12) { menu.style.left = 'auto'; menu.style.right = '0'; }
      const el = keepFocus === 'search' ? menu.querySelector('#fm-search') : keepFocus === 'clear' ? menu.querySelector('#fm-clear') : keepFocus.startsWith('v:') ? Array.from(menu.querySelectorAll('input[data-fmv]')).find(i => i.dataset.fmv === keepFocus.slice(2)) : null;
      if (el && !el.disabled) { el.focus({ preventScroll: true }); if (keepFocus === 'search') { const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) { /* champ de recherche */ } } }
    }
  }

  function renderSummary(n) {
    const f = F.activeCount(S.filter);
    $('#summary').textContent = n + ' jeu' + (n > 1 ? 'x' : '') + ' affiché' + (n > 1 ? 's' : '') +
      (f ? ' · ' + f + ' filtre' + (f > 1 ? 's' : '') + ' actif' + (f > 1 ? 's' : '') : '');
  }

  function renderNotice() {
    const slot = $('#notice-slot');
    if (!slot) return;
    clear(slot);
    if (S.notice) {
      slot.appendChild(h('div', { class: 'notice', role: 'status' }, S.notice + ' ',
        h('button', { type: 'button', class: 'link-btn', onclick: async () => { S.notice = null; renderNotice(); } }, 'Compris')));
    }
  }

  // Plateformes : un seul bouton qui ouvre une liste à cocher (plusieurs launchers à la fois) au lieu d'une rangée de pastilles.
  function closePlatforms(focusBtn) {
    if (!S.platOpen) return;
    S.platOpen = false;
    const m = $('#plat-menu');
    if (m) m.remove();
    const b = $('#btn-platforms');
    if (b) { b.setAttribute('aria-expanded', 'false'); if (focusBtn) b.focus({ preventScroll: true }); }
  }
  document.addEventListener('pointerdown', (e) => { if (S.platOpen && !(e.target.closest && e.target.closest('#plat-wrap'))) closePlatforms(false); });
  document.addEventListener('keydown', (e) => { if (S.platOpen && e.key === 'Escape') { e.stopPropagation(); closePlatforms(true); } }, true);

  function renderChips(base) {
    const chips = $('#chips');
    const af = document.activeElement;
    const prevFocus = af && chips.contains(af) ? (af.dataset.launcher || (af.id === 'plat-clear' ? '\u0000clear' : '')) : '';   // la case qu'on vient de cocher garde le focus
    clear(chips);
    const counts = {};
    for (const g of base) for (const l of F.launchersOf(g)) counts[l] = (counts[l] || 0) + 1;
    const names = LAUNCHERS.filter(n => counts[n]).concat(Object.keys(counts).filter(n => !LAUNCHERS.includes(n)));
    if (S.filter.launcher !== 'Tous') { if (!S.filter.launchers.includes(S.filter.launcher)) S.filter.launchers = S.filter.launchers.concat([S.filter.launcher]); S.filter.launcher = 'Tous'; }   // ancien filtre à une seule plateforme
    S.filter.launchers = S.filter.launchers.filter(n => counts[n]);   // une plateforme qui n'a plus aucun jeu ne bloque pas la liste
    const sel = S.filter.launchers;
    const label = sel.length === 0 ? 'Plateforme' : sel.length <= 2 ? 'Plateforme : ' + sel.join(' + ') : sel.length + ' plateformes';
    const open = !!S.platOpen;
    const toggle = () => { if (!S.platOpen) closeFMenu(false); S.platOpen = !S.platOpen; renderChips(base); if (S.platOpen) { const first = document.querySelector('#plat-menu input'); if (first) first.focus({ preventScroll: true }); } else { const b = $('#btn-platforms'); if (b) b.focus({ preventScroll: true }); } };
    const setSel = (list) => { S.filter.launchers = list; S.visible = PAGE_SIZE; updateLibrary(); };
    const btn = h('button', {
      type: 'button', id: 'btn-platforms', class: 'chip plat' + (sel.length ? ' on' : ''), 'aria-haspopup': 'true', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'plat-menu',
      onclick: toggle
    }, sel.length === 1 ? h('span', { class: 'dot', style: 'background:' + dotColor(sel[0]) }) : null,
    h('span', { class: 'plat-label' }, label), sel.length > 1 ? h('span', { class: 'n' }, String(sel.length)) : null,
    (() => { const c = icon('chev', 16); c.setAttribute('class', 'f-chev'); return c; })());
    const wrap = h('div', { id: 'plat-wrap', class: 'plat-wrap' }, btn);
    if (open) {
      wrap.appendChild(h('div', { id: 'plat-menu', class: 'plat-menu', role: 'group', 'aria-label': 'Plateformes' },
        h('div', { class: 'plat-head' }, h('span', null, 'Plateformes'),
          h('button', { type: 'button', class: 'link-btn', id: 'plat-clear', disabled: sel.length === 0, onclick: () => { setSel([]); } }, 'Toutes')),
        names.map(n => h('label', { class: 'plat-row' },
          h('input', { type: 'checkbox', 'data-launcher': n, checked: sel.includes(n), onchange: (e) => { setSel(e.target.checked ? sel.concat([n]) : sel.filter(x => x !== n)); } }),
          h('span', { class: 'dot', style: 'background:' + dotColor(n) }), h('span', { class: 'plat-name' }, n), h('span', { class: 'n' }, String(counts[n]))))));
    }
    chips.appendChild(wrap);
    if (prevFocus && open) {
      const el = prevFocus === '\u0000clear' ? $('#plat-clear') : Array.from(chips.querySelectorAll('input[data-launcher]')).find(i => i.dataset.launcher === prevFocus);
      if (el && !el.disabled) el.focus({ preventScroll: true });
    }
  }

  function renderStats() {
    const box = $('#stats');
    clear(box);
    const total = S.games.length;
    const dups = S.games.filter(g => F.launchersOf(g).length > 1).length;
    const hours = S.games.reduce((sum, g) => sum + F.gameHours(g), 0);
    const txt = plural(total, 'jeu', 'jeux') + ' au total · ' + plural(dups, 'doublon', 'doublons') + ' · ' + fmtHours(hours) + ' de jeu';
    box.appendChild(document.createTextNode(txt));
    // 0.32 : la ligne du haut est plus légère ; le détail (total, doublons, heures de jeu) est dans l'infobulle du nombre de jeux affichés.
    const sum = $('#summary');
    if (sum) sum.title = txt;
  }

  function coverNode(g, cls, withInitial) {
    const tint = typeof g.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(g.color) ? g.color : '#3B4A6B';   // une couleur venue d'une sauvegarde importée n'entre jamais telle quelle dans le style
    const el = h('div', { class: cls, style: 'background:' + tint, 'aria-hidden': 'true' },
      h('span', { class: 'initial' }, initial(g.title)));
    // On essaie les pochettes l'une après l'autre ; si aucune ne charge, la lettre colorée reste.
    const candidates = [g.cover, g.coverFallback, g.meta && g.meta.header].filter(u => typeof u === 'string' && /^https:\/\//.test(u));
    if (/^data:image\/(jpeg|png);base64,/.test(g.customCover || '')) candidates.unshift(g.customCover);   // 1.1.3 : jaquette choisie par toi
    if (candidates.length) {
      let n = 0;
      const img = h('img', { src: candidates[0], alt: '', loading: 'lazy', decoding: 'async' });
      img.addEventListener('error', () => {
        n++;
        if (n < candidates.length) img.setAttribute('src', candidates[n]);
        else img.remove();
      });
      el.appendChild(img);
    }
    return el;
  }

  // « Mettre à jour » : le launcher du jeu s'ouvre (là où ses mises à jour se lancent) ; Omni ne télécharge rien lui-même.
  async function doUpdate(g, index) {
    const r = await call('launch', g.id, index, 'update');
    if (r.ok && r.copy) await call('copyText', r.copy);
    toast(r.message, !r.ok);
    return r;
  }

  // Favori depuis la jaquette : mise à jour tout de suite, puis relecture de la bibliothèque.
  async function setFavorite(g, btn) {
    const now = !g.favorite;
    if (btn) { btn.classList.toggle('on', now); btn.setAttribute('aria-pressed', now ? 'true' : 'false'); }
    const r = await call('updateGame', g.id, { favorite: now });
    if (r && r.ok === false) { toast(r.message || 'Impossible de modifier le favori.', true); }
    else toast(now ? '« ' + g.title + ' » ajouté aux favoris.' : '« ' + g.title + ' » retiré des favoris.');
    refresh();
  }


  // Icônes, liste et détails : une ligne par jeu, avec les mêmes actions que la jaquette (favori, catégories, lancer / installer, mettre à jour).
  function listRow(g, mode) {
    const launchers = F.launchersOf(g);
    const choice = playChoice(g);
    const installed = F.isInstalled(g);
    const updIdx = installed ? F.updateIndex(g) : -1;
    const open = () => openGame(g.id);
    const stop = (fn) => (e) => { e.stopPropagation(); fn(e); };
    const hours = F.gameHours(g) > 0 ? fmtHours(F.gameHours(g)) : 'Jamais joué';
    const platforms = h('span', { class: 'lv-plat' }, launchers.map(l => h('span', { class: 'badge' }, h('span', { class: 'dot', style: 'background:' + dotColor(l) }), h('span', null, l))));
    const actions = h('span', { class: 'lv-actions' },
      h('button', {
        type: 'button', class: 'lv-btn lv-fav' + (g.favorite ? ' on' : ''), 'aria-pressed': g.favorite ? 'true' : 'false',
        title: g.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris', 'aria-label': (g.favorite ? 'Retirer des favoris : ' : 'Ajouter aux favoris : ') + g.title,
        onclick: stop((e) => setFavorite(g, e.currentTarget))
      }, icon('star', 17)),
      h('button', {
        type: 'button', class: 'lv-btn lv-cat' + ((g.userCats || []).length ? ' on' : ''), 'aria-haspopup': 'true', title: 'Mes catégories', 'aria-label': 'Mes catégories : ' + g.title,
        onclick: stop((e) => openCatPop(g, e.currentTarget))
      }, icon('layers', 17)),
      updIdx >= 0 ? h('button', {
        type: 'button', class: 'lv-btn lv-upd', title: 'Mettre à jour : ouvre ' + g.sources[updIdx].launcher, 'aria-label': 'Mettre à jour ' + g.title + ' (ouvre ' + g.sources[updIdx].launcher + ')',
        onclick: stop(() => doUpdate(g, updIdx))
      }, icon('sync', 17)) : h('span', { class: 'lv-slot', 'aria-hidden': 'true' }),
      choice ? h('button', {
        type: 'button', class: 'lv-btn lv-go ' + (choice.mode === 'play' ? 'q-play' : 'q-install'), title: choice.label, 'aria-label': (choice.mode === 'play' ? 'Lancer ' : 'Installer ') + g.title,
        onclick: stop(() => doLaunch(g, choice.index, choice.mode))
      }, icon(choice.mode === 'play' ? 'play' : 'down', 16)) : h('span', { class: 'lv-slot', 'aria-hidden': 'true' }));
    const main = h('button', { type: 'button', class: 'lv-main', 'aria-label': g.title, onclick: stop(open) },
      coverNode(g, 'lv-cover'),
      h('span', { class: 'lv-text' },
        h('span', { class: 'lv-title' }, g.title),
        F.isFamily(g) ? h('span', { class: 'lv-fam', title: 'Jeu partagé par la bibliothèque familiale Steam' }, familyLabel(g)) : null,
        mode === 'liste' ? h('span', { class: 'lv-sub' }, (g.genres || []).slice(0, 3).join(' · ')) : null,
        mode === 'icones' ? h('span', { class: 'lv-sub' }, launchers.join(' · ') + (installed ? ' · Installé' : '')) : null));
    const cls = 'card lv-row lv-' + mode + (installed ? ' installed' : '');
    if (mode === 'liste') {
      return h('div', { class: cls, role: 'listitem', 'data-id': g.id, onclick: open },
        main, platforms,
        h('span', { class: 'lv-cell lv-hours' }, hours),
        h('span', { class: 'lv-cell lv-state' }, installed ? 'Installé' : ''),
        actions);
    }
    return h('div', { class: cls, role: 'listitem', 'data-id': g.id, onclick: open }, main, actions);
  }

  // ----- Vue « Panorama » (identifiant « details », 0.33) : la liste des jeux à gauche, la grande fiche du jeu choisi à droite (façon launcher Epic) -----
  //
  // À droite : une grande image, « Jouer » (« Installer » si le jeu n'est pas installé), favori, catégories, « … », puis l'activité (temps de jeu,
  // succès avec le dernier obtenu, fiche Steam) et les détails. L'image est choisie comme le fond d'écran du mode console (shared/backdrop.js) :
  // la grande image du jeu, sinon une capture 16:9 de sa fiche Steam, sinon le fond du jeu de base d'une extension / d'un DLC, sinon un dégradé
  // aux couleurs du thème — jamais une affiche ou une petite vignette agrandie.
  const MD = { sel: null, token: 0, hero: new Map(), dead: new Set(), shotsAsked: new Set(), heroTimer: 0, preTimer: 0, preToken: 0, achTimer: 0, size: new Map(), sizeTimer: 0, need: new Map(), needTimer: 0 };
  const BDROP = window.OmniBackdrop;
  const longDay = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
  const upFirst = (t) => { const s = String(t || ''); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; };

  const mdGame = () => S.games.find(x => x.id === MD.sel) || null;
  // Le jeu choisi : celui d'avant s'il est encore dans la liste affichée, sinon le premier.
  function mdEnsureSel() {
    const list = S.lastList || [];
    if (!list.length) { MD.sel = null; return null; }
    if (!list.some(g => g.id === MD.sel)) MD.sel = list[0].id;
    return list.find(g => g.id === MD.sel) || null;
  }

  // Une ligne de la liste de gauche : petite pochette, titre, pastilles des launchers.
  function mdRow(g) {
    const on = MD.sel === g.id;
    const installed = F.isInstalled(g);
    const launchers = F.launchersOf(g);
    return h('button', {
      type: 'button', class: 'card md-row' + (on ? ' sel' : '') + (installed ? ' installed' : ''), role: 'option', 'data-id': g.id,
      'aria-selected': on ? 'true' : 'false', tabindex: on ? '0' : '-1', title: g.title + (installed ? ' (installé)' : ''),
      onclick: () => mdSelect(g.id), ondblclick: () => openGame(g.id)
    }, coverNode(g, 'md-thumb'),
    // 0.40 : le nom et les launchers sont toujours dans « md-txt » ; la ligne des launchers (« md-sub ») n'apparaît que dans le style Studio
    h('span', { class: 'md-txt' }, h('span', { class: 'md-name' }, g.title),
      F.isFamily(g) ? h('span', { class: 'md-fam', title: 'Jeu partagé par la bibliothèque familiale Steam' }, familyLabel(g)) : null,
      h('span', { class: 'md-sub' }, launchers.join(' · '))),
    isGold(g) ? goldTrophy(14, 'gold-inline') : null,
    g.favorite ? h('span', { class: 'md-star', title: 'Favori', 'aria-hidden': 'true' }, icon('star', 14)) : null,
    h('span', { class: 'md-dots', 'aria-hidden': 'true' }, launchers.map(l => h('span', { class: 'md-dot', 'data-l': String(l).charAt(0).toUpperCase(), style: 'background:' + dotColor(l), title: l }))));
  }

  function mdSelect(id) {
    if (MD.sel === id && $('#md-pane')) return;
    MD.sel = id;
    document.querySelectorAll('#grid .md-row').forEach(r => {
      const on = r.dataset.id === id;
      r.classList.toggle('sel', on);
      r.setAttribute('aria-selected', on ? 'true' : 'false');
      r.tabIndex = on ? 0 : -1;
    });
    mdFill($('#md-side'));
    // 0.40 : petite entrée en fondu de la fiche (style « Studio ») ; la classe est retirée aussitôt, un simple rafraîchissement ne la rejoue pas
    const pane = $('#md-pane');
    if (pane) { pane.classList.add('pane-in'); setTimeout(() => { if (pane.classList) pane.classList.remove('pane-in'); }, 500); }
  }

  // Flèches, Début / Fin, Page précédente / suivante : changent de jeu (la fiche de droite suit) ; Entrée ouvre la fiche complète.
  function mdListKey(e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const rows = Array.from(document.querySelectorAll('#grid .md-row'));
    if (!rows.length) return;
    const cur = Math.max(0, rows.findIndex(r => r.dataset.id === MD.sel));
    let to;
    if (e.key === 'ArrowDown') to = Math.min(rows.length - 1, cur + 1);
    else if (e.key === 'ArrowUp') to = Math.max(0, cur - 1);
    else if (e.key === 'PageDown') to = Math.min(rows.length - 1, cur + 10);
    else if (e.key === 'PageUp') to = Math.max(0, cur - 10);
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = rows.length - 1;
    else if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('md-row')) { e.preventDefault(); openGame(e.target.dataset.id); return; }
    else return;
    e.preventDefault();
    mdSelect(rows[to].dataset.id);
    rows[to].focus({ preventScroll: true });
    rows[to].scrollIntoView({ block: 'nearest' });
  }

  // 0.33.1 : les flèches Haut / Bas changent aussi de jeu quand le curseur n'est PAS dans la liste (clic dans la fiche, sur un bouton, sur la page…).
  // Seulement dans la vue « Panorama » de la Bibliothèque ; ailleurs les flèches font défiler la page comme avant.
  function mdUiBusy() {
    return !!(document.querySelector('#modal-root .modal') || S.fmenu || S.platOpen || $('#cat-pop') || $('#md-menu') || $('#theme-pop') || document.querySelector('[role="menu"], [role="dialog"]'));
  }
  function mdPageKey(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (S.console || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (S.view !== 'library' || viewModeId() !== 'details' || !$('#md-layout')) return;
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)) return;   // on écrit : les flèches restent au champ
    if (ae && ae.closest && ae.closest('#md-layout #grid')) return;   // le curseur est dans la liste : mdListKey s'en occupe
    if (mdUiBusy()) return;
    const rows = Array.from(document.querySelectorAll('#grid .md-row'));
    if (!rows.length) return;
    const cur = Math.max(0, rows.findIndex(r => r.dataset.id === MD.sel));
    const down = e.key === 'ArrowDown';
    e.preventDefault();
    const go = (list, i) => {
      const r = list[i];
      if (!r) return;
      mdSelect(r.dataset.id);
      r.scrollIntoView({ block: 'nearest' });
    };
    if (!down) { go(rows, Math.max(0, cur - 1)); return; }
    if (cur < rows.length - 1) { go(rows, cur + 1); return; }
    // Dernière ligne affichée : on amène le bas de la liste à l'écran, ce qui charge la suite ; puis on passe au jeu suivant s'il est arrivé.
    const sentinel = document.getElementById('grid-sentinel');
    if (!sentinel) return;
    sentinel.scrollIntoView({ block: 'end' });
    setTimeout(() => {
      const now = Array.from(document.querySelectorAll('#grid .md-row'));
      if (now.length > rows.length && MD.sel === rows[cur].dataset.id) go(now, cur + 1);
    }, 160);
  }
  window.addEventListener('keydown', mdPageKey);

  function mdLayout(items) {
    mdEnsureSel();
    const side = h('aside', { class: 'md-side', id: 'md-side', 'aria-label': 'Fiche rapide du jeu' });
    const list = h('div', { class: 'grid md-list', id: 'grid', 'data-vm': 'details', role: 'listbox', 'aria-label': 'Liste des jeux', onkeydown: mdListKey }, items.map(mdRow));
    mdFill(side);
    return h('div', { class: 'md-layout', id: 'md-layout' }, list, side);
  }

  // (Re)dessine la fiche de droite pour le jeu choisi.
  function mdFill(side) {
    if (!side) return;
    const g = mdGame();
    const same = side.dataset.id === (g && g.id);
    const keep = same ? side.scrollTop : 0;
    clear(side);
    if (!g) { side.dataset.id = ''; return; }
    side.dataset.id = g.id;
    side.appendChild(mdPane(g));
    side.scrollTop = keep;
    mdLoadHero(g, side.querySelector('#md-hero'));
    mdWatchAch(g);
    mdWatchSize(g);
    mdWatchNeed(g);
  }
  function mdRepaintIf(gameId) {
    if (S.view === 'library' && MD.sel === gameId && $('#md-side') && $('#md-pane')) mdFill($('#md-side'));
  }

  // ----- La grande image : même méthode que le fond d'écran du mode console -----
  function mdProbe(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      let over = false;
      const end = (v) => { if (over) return; over = true; clearTimeout(tm); resolve(v); };
      const tm = setTimeout(() => { img.onload = img.onerror = null; end(null); }, 8000);   // trop lente : abandonnée (on pourra réessayer plus tard)
      img.onerror = () => { MD.dead.add(url); end(null); };                                // adresse morte : on ne l'essaie plus
      img.onload = () => end(img);
      img.src = url;
    });
  }
  const mdNeedsShots = (x) => !!x && !MD.shotsAsked.has(x.id) && !(x.meta && (x.meta.shotsTried || (x.meta.shots && x.meta.shots.length))) && BDROP.steamIdsOf(x).length > 0;
  // Un jeu lu avant la 0.26 n'a pas gardé les captures de sa fiche Steam : on les demande UNE fois (pour lui et son jeu de base).
  async function mdFetchShots(g) {
    const par = BDROP.parentInfo(g, S.games);
    let changed = false;
    for (const x of [g, par && par.game]) {
      if (!mdNeedsShots(x)) continue;
      MD.shotsAsked.add(x.id);
      const r = await call('ensureStoreImages', x.id);
      if (!r || !r.ok || !r.meta) continue;
      x.meta = x.meta || {};
      for (const k of ['shots', 'header', 'parentSteamId', 'shotsTried']) {
        if (r.meta[k] !== undefined && JSON.stringify(r.meta[k]) !== JSON.stringify(x.meta[k])) { x.meta[k] = r.meta[k]; changed = true; }
      }
    }
    return changed;
  }
  // 0.34 : « mise à l'échelle adaptative » — l'image remplit le cadre si elle s'y prête (bandeau), sinon elle est montrée en entier sur un fond flou (BDROP.fit).
  const HERO_GOOD = 1080;   // une image qui remplit le cadre en perdant au plus 20 % d'elle-même : on s'arrête là
  async function mdTryHero(g, W, H, limit) {
    let urls = BDROP.candidates(g, BDROP.steamIdsOf(g), BDROP.parentInfo(g, S.games)).filter(u => !MD.dead.has(u));
    if (limit) urls = urls.slice(0, limit);   // préchargement : on ne tente que les meilleures adresses
    let best = null;
    // 0.39 : les premières adresses sont demandées toutes ensemble (avant : l'une après l'autre, d'où 1 à 3 s quand la première n'existait pas) ; on garde l'ordre de préférence.
    const early = urls.slice(0, 4).map(u => mdProbe(u));
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      const img = await (i < early.length ? early[i] : mdProbe(url));
      if (!img) continue;
      const p = BDROP.fit(img.naturalWidth, img.naturalHeight, W, H);
      if (p.mode === 'none') continue;
      if (!best || p.score > best.p.score) best = { url, p };
      if (p.score >= HERO_GOOD) break;
    }
    return best ? { url: best.url, mode: best.p.mode, kind: best.p.mode === 'cover' && best.p.hero ? 'hero' : 'cover', score: best.p.score } : null;
  }
  async function mdResolveHero(g, W, H) {
    let found = await mdTryHero(g, W, H);
    if (found && found.score >= HERO_GOOD) return found;
    const par = BDROP.parentInfo(g, S.games);
    if (mdNeedsShots(g) || (par && mdNeedsShots(par.game))) {
      try { if (await mdFetchShots(g)) found = (await mdTryHero(g, W, H)) || found; } catch (e) { /* on garde ce qu'on a */ }
    }
    return found;
  }
  // 0.39 : préchargement des jeux voisins (2 au-dessus, 4 en dessous) une fois l'image du jeu choisi affichée : en changeant de jeu, l'image est déjà là.
  // On ne garde que les images « bonnes » (pas de recherche de captures Steam en tâche de fond), et on s'arrête dès que la sélection change.
  function mdPrefetchNeighbours(g, box) {
    clearTimeout(MD.preTimer);
    const token = ++MD.preToken;
    MD.preTimer = setTimeout(async () => {
      if (!box || !box.isConnected || !BDROP || token !== MD.preToken || MD.sel !== g.id) return;
      const rows = Array.from(document.querySelectorAll('#grid .md-row'));
      const cur = rows.findIndex(r => r.dataset.id === g.id);
      if (cur < 0) return;
      const dpr = window.devicePixelRatio || 1;
      const W = Math.round((box.clientWidth || 1000) * dpr), H = Math.round((box.clientHeight || 420) * dpr);
      const order = [cur + 1, cur - 1, cur + 2, cur + 3, cur - 2, cur + 4];
      for (const i of order) {
        if (token !== MD.preToken || !box.isConnected) return;
        const r = rows[i];
        const n = r && S.games.find(x => x.id === r.dataset.id);
        if (!n || MD.hero.has(n.id)) continue;
        let found = null;
        try { found = await mdTryHero(n, W, H, 3); } catch (e) { found = null; }
        if (found && found.score >= HERO_GOOD && !MD.hero.has(n.id)) MD.hero.set(n.id, { url: found.url, kind: found.kind, mode: found.mode, score: found.score, at: Date.now() });
      }
    }, 350);
  }
  function mdLoadHero(g, box) {
    clearTimeout(MD.heroTimer);
    if (!box || !BDROP) { if (box) box.dataset.bg = 'none'; return; }
    const token = ++MD.token;
    const show = (found) => {
      if (token !== MD.token || !box.isConnected) return;
      if (!found || !found.url) { box.dataset.bg = 'none'; return; }
      const fitted = found.mode === 'fit';   // image montrée en entier, sur une copie floue d'elle-même qui remplit les bords
      box.dataset.fit = fitted ? '1' : '';
      const img = h('img', { class: 'md-hero-img', src: found.url, alt: '', decoding: 'async' });
      const on = () => { if (box.isConnected) box.dataset.bg = found.kind === 'hero' ? 'hero' : 'cover'; };   // hero : bandeau qui remplit le cadre ; cover : l'image large, un peu petite ou montrée en entier
      if (img.complete && img.naturalWidth) on(); else img.addEventListener('load', on);
      img.addEventListener('error', () => { MD.dead.add(found.url); MD.hero.delete(g.id); if (box.isConnected) { box.dataset.bg = 'none'; box.dataset.fit = ''; } img.remove(); const bl = box.querySelector('.md-hero-blur'); if (bl) bl.remove(); });
      box.insertBefore(img, box.firstChild);
      if (fitted) box.insertBefore(h('img', { class: 'md-hero-blur', src: found.url, alt: '', decoding: 'async', 'aria-hidden': 'true' }), box.firstChild);
    };
    const hit = MD.hero.get(g.id);
    if (hit && (hit.url || Date.now() - hit.at < 60000)) {   // « rien trouvé » n'est gardé qu'une minute
      box.classList.add('md-nofade');   // déjà vue : pas de nouveau fondu
      queueMicrotask(() => show(hit));  // la fiche n'est pas encore posée dans la page à cet instant
      mdPrefetchNeighbours(g, box);
      return;
    }
    box.dataset.bg = 'none';
    MD.heroTimer = setTimeout(() => {   // en parcourant vite la liste, on ne cherche que l'image du jeu où l'on s'arrête
      if (token !== MD.token) return;
      const dpr = window.devicePixelRatio || 1;
      const W = Math.round((box.clientWidth || 1000) * dpr), H = Math.round((box.clientHeight || 420) * dpr);
      mdResolveHero(g, W, H).then(found => {
        MD.hero.set(g.id, found ? { url: found.url, kind: found.kind, mode: found.mode, score: found.score, at: Date.now() } : { url: '', kind: 'none', at: Date.now() });
        show(found);
        mdPrefetchNeighbours(g, box);
      }, () => show(null));
    }, 80);
  }

  // « Taille sur le disque » (0.34) : calculée par le programme à la demande (lecture des tailles seulement), pour le jeu où l'on s'arrête, puis gardée 10 minutes.
  function fmtDisk(b) {
    const n = Number(b) || 0;
    if (n < 1048576) return (n ? Math.max(1, Math.round(n / 1024)) : 0) + '\u00A0' + (n ? 'Ko' : 'Mo');
    if (n < 1073741824) return Math.round(n / 1048576) + '\u00A0Mo';
    const g = n / 1073741824;
    return (g >= 100 ? Math.round(g) : Math.round(g * 10) / 10).toString().replace('.', ',') + '\u00A0Go';
  }
  function mdWatchSize(g) {
    clearTimeout(MD.sizeTimer);
    if (S.console || !F.isInstalled(g)) return;
    const hit = MD.size.get(g.id);
    if (hit && Date.now() - hit.at < 600000) return;
    MD.sizeTimer = setTimeout(async () => {
      if (MD.sel !== g.id || S.view !== 'library' || !$('#md-pane')) return;
      let r = null;
      try { r = await call('installSize', g.id); } catch (e) { r = null; }
      const ok = !!(r && r.ok && !r.none && Number.isFinite(r.bytes));
      const v = ok
        ? { at: Date.now(), text: (r.partial ? '≥\u00A0' : '') + fmtDisk(r.bytes), title: r.partial ? 'Dossier très gros : le calcul s\'est arrêté avant la fin, la taille réelle est plus grande.' : '' }
        : { at: Date.now() - 570000, text: '—', title: '' };   // échec : on réessaiera dans 30 secondes seulement
      MD.size.set(g.id, v);
      const el = MD.sel === g.id ? $('#md-s-size') : null;
      if (el) { el.textContent = v.text; el.title = v.title; }
    }, 450);
  }
  // 0.37 : jeu pas installé : « Espace requis » = la place que l'éditeur demande (fiche Steam, ou Epic par Legendary), au lieu de « — ».
  // On interroge la source qui sait répondre (Steam d'abord) ; le service reprend la fiche Steam d'un jeu d'un autre launcher quand elle est connue.
  function needSourceIndex(g) {
    let i = g.sources.findIndex(s => s.launcher === 'Steam' && /^\d+$/.test(String(s.externalId || '')) && !s.installed);
    if (i < 0) i = g.sources.findIndex(s => s.launcher === 'Epic' && s.externalId && !s.installed);
    if (i < 0) i = g.sources.findIndex(s => !s.installed);
    return i < 0 ? 0 : i;
  }
  function mdWatchNeed(g) {
    clearTimeout(MD.needTimer);
    if (S.console || F.isInstalled(g)) return;
    const hit = MD.need.get(g.id);
    if (hit && Date.now() - hit.at < 600000) return;
    MD.needTimer = setTimeout(async () => {
      if (MD.sel !== g.id || S.view !== 'library' || !$('#md-pane')) return;
      let r = null;
      try { r = await call('requiredSpace', g.id, needSourceIndex(g)); } catch (e) { r = null; }
      const ok = !!(r && r.ok && Number(r.bytes) > 0);
      const v = ok
        ? { at: Date.now(), text: fmtDisk(r.bytes), title: r.kind === 'legendary' ? 'Taille après installation, donnée par Epic.' : 'Espace libre demandé par l\'éditeur (fiche du jeu sur Steam).' }
        : { at: Date.now() - 540000, text: 'Inconnu', title: 'L\'éditeur n\'indique pas la place nécessaire, ou elle est introuvable pour le moment.' };
      MD.need.set(g.id, v);
      const el = MD.sel === g.id ? $('#md-s-size') : null;
      if (el && !F.isInstalled(g)) { el.textContent = v.text; el.title = v.title; }
    }, 450);
  }
  // ----- Succès : chargés tout seuls (Steam), pour le jeu où l'on s'arrête -----
  function mdWatchAch(g) {
    clearTimeout(MD.achTimer);
    if (S.console) return;
    const a = achState(g);
    if (!a.stale || a.st) return;
    MD.achTimer = setTimeout(() => { if (MD.sel === g.id && S.view === 'library' && $('#md-pane')) loadSteamAchievements(g.id, a.steamIdx, false, true); }, 700);
  }
  // 0.39.0 : « Steam famille - Nom » : partout où un jeu est affiché (jaquettes, Panorama, lignes, fiches). Le nom vient des comptes que ce PC connaît ; sinon seulement « Steam famille ».
  function familyLabel(g) {
    if (!F.isFamily(g)) return '';
    const id = F.familyOwnerOf(g);
    const name = id ? String((((S.settings && S.settings.steamPeople) || {})[id]) || '') : '';
    return 'Steam famille' + (name ? ' - ' + name : '');
  }
  // 0.39.0 : « 100 % » = tous les succès d'au moins une source sont obtenus (trophée d'or).
  function isGold(g) {
    return !!(g && g.sources && g.sources.some(s => s.achievements && s.achievements.total > 0 && s.achievements.unlocked >= s.achievements.total));
  }
  const goldTrophy = (size, cls) => h('span', { class: 'gold-trophy' + (cls ? ' ' + cls : ''), role: 'img', 'aria-label': 'Tous les succès obtenus (100 %)', title: 'Tous les succès obtenus (100 %)' }, icon('trophy', size || 16));
  // Le succès obtenu le plus récemment (la liste détaillée donne la date de chacun).
  function lastAchievement(g) {
    let best = null;
    for (const s of g.sources) {
      const a = s.achievements;
      if (!a || !Array.isArray(a.list)) continue;
      for (const x of a.list) if (x && x.done && x.at && (!best || x.at > best.at)) best = { name: x.name, at: x.at, launcher: s.launcher };
    }
    return best;
  }

  // ----- Menu « … » -----
  function closeMdMenu(focusBack) {
    const m = $('#md-menu');
    if (!m) return;
    const o = m._opener;
    m.remove();
    if (focusBack && o && document.contains(o)) o.focus({ preventScroll: true });
  }
  function openMdMenu(g, anchor) {
    if ($('#md-menu')) { closeMdMenu(true); return; }
    const items = [['Ouvrir la fiche complète', () => openGame(g.id), 'md-m-full'], ['Modifier les infos', () => openEditModal(g), 'md-m-edit']];
    const storeIdx = g.sources.findIndex(s => steamId(s) || !!s.storeUrl);
    if (storeIdx >= 0) items.push(['Ouvrir la page boutique', () => openStorePage(g, storeIdx), 'md-m-store']);
    const updIdx = F.isInstalled(g) ? F.updateIndex(g) : -1;
    g.sources.forEach((src, i) => {
      if (canLaunch(src)) items.push(['Lancer avec ' + src.launcher, () => doLaunch(g, i, 'play')]);
      if (canInstall(src)) items.push(['Installer avec ' + src.launcher, () => doLaunch(g, i, 'install')]);
      if (i === updIdx) items.push(['Mettre à jour (ouvre ' + src.launcher + ')', () => doUpdate(g, i)]);
      if (canUninstall(src)) items.push(['Désinstaller (' + src.launcher + ')', () => doUninstall(g, i)]);
      if (hasProtonChoice(src)) items.push(['Choisir le Proton (' + src.launcher + ')', () => protonDialog(g, i), 'md-m-proton']);
      if (hasCloudSaves(src)) items.push(['Sauvegarde en ligne (' + src.launcher + ')', () => cloudSaveDialog(g, i), 'md-m-cloud']);
    });
    const as = achState(g);
    if (as.steamSrc && !as.noneMark) items.push(['Actualiser les succès', () => loadSteamAchievements(g.id, as.steamIdx, true, true), 'md-m-ach']);
    const menu = h('div', { id: 'md-menu', class: 'md-menu', role: 'menu', 'aria-label': 'Actions : ' + g.title },
      items.map(([label, fn, cls]) => h('button', { type: 'button', role: 'menuitem', class: 'md-menu-item' + (cls ? ' ' + cls : ''), onclick: () => { closeMdMenu(false); fn(); } }, label)));
    menu._opener = anchor;
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    const w = menu.offsetWidth || 260, hgt = menu.offsetHeight || 200;
    menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
    menu.style.top = Math.max(8, Math.min(window.innerHeight - hgt - 8, r.bottom + 6)) + 'px';
    menu.addEventListener('keydown', (e) => {
      const btns = Array.from(menu.querySelectorAll('button'));
      const i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    });
    const first = menu.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', (e) => { if ($('#md-menu') && !(e.target.closest && (e.target.closest('#md-menu') || e.target.closest('#md-more')))) closeMdMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#md-menu')) { e.stopPropagation(); closeMdMenu(true); } }, true);
  window.addEventListener('scroll', (e) => { if ($('#md-menu') && !(e.target && e.target.closest && e.target.closest('#md-menu'))) closeMdMenu(false); }, { passive: true, capture: true });

  // ----- La fiche rapide -----
  function mdActRow(ic, title, id, body, side) {
    return h('div', { class: 'md-act', id },
      h('span', { class: 'md-act-ico', 'aria-hidden': 'true' }, icon(ic, 22)),
      h('div', { class: 'md-act-txt' }, h('div', { class: 'md-act-t' }, title), body),
      side && side.childNodes.length ? side : null);
  }

  function mdAchRow(g) {
    const { steamIdx, noneMark, steamSrc, st, withAch, loading } = achState(g);
    const body = h('div', { class: 'md-act-body' });
    const side = h('div', { class: 'md-act-side' });
    if (withAch.length) {
      for (const s of withAch) {
        const a = s.achievements;
        const pct = Math.round(a.unlocked / a.total * 100);
        body.appendChild(h('div', { class: 'md-act-s', 'data-ach': s.launcher }, (withAch.length > 1 ? s.launcher + ' · ' : '') + a.unlocked + ' / ' + a.total + ' (' + pct + ' %)'));
        body.appendChild(h('div', { class: 'md-bar', role: 'img', 'aria-label': 'Succès ' + s.launcher + ' : ' + pct + ' %' }, h('div', { style: 'width:' + pct + '%;background:' + dotColor(s.launcher) })));
      }
      const last = lastAchievement(g);
      body.appendChild(h('div', { class: 'md-act-s md-last', id: 'md-ach-last' }, last
        ? ['Dernier obtenu : ', h('b', null, last.name), ' · ' + longDay(new Date(last.at * 1000).toISOString())]
        : 'Dernier obtenu : pas encore connu (la liste détaillée n\'est pas chargée).'));
      side.appendChild(h('button', { type: 'button', class: 'btn small', id: 'md-ach-all', onclick: () => openGame(g.id) }, 'Tous les succès'));
    } else if (loading) {
      body.appendChild(h('div', { class: 'md-act-s', id: 'md-ach-state', 'aria-live': 'polite' }, 'Chargement des succès depuis Steam…'));
    } else if (st && st.state === 'failed') {
      body.appendChild(h('div', { class: 'md-act-s', id: 'md-ach-state' }, st.message));
      side.appendChild(h('button', { type: 'button', class: 'btn small', id: 'md-ach-retry', onclick: () => loadSteamAchievements(g.id, steamIdx, true, true) }, 'Réessayer'));
    } else {
      body.appendChild(h('div', { class: 'md-act-s', id: 'md-ach-state' }, noneMark ? 'Ce jeu n\'a pas de succès.' : (steamSrc ? 'Succès pas encore lus.' : 'Aucun succès connu pour ce jeu.')));
    }
    const row = mdActRow('trophy', isGold(g) ? 'Succès · 100 %' : 'Succès', 'md-ach', body, side);
    if (isGold(g)) { row.classList.add('ach-gold'); const ico = row.querySelector('.md-act-ico'); if (ico) ico.classList.add('gold-trophy'); }
    return row;
  }

  function mdSteamRow(g) {
    const fromSteam = g.sources.some(steamId);
    const linked = fromSteam ? String((g.sources.find(steamId) || {}).externalId || '') : String((g.meta && g.meta.matchedSteamId) || '');
    const storeIdx = g.sources.findIndex(s => steamId(s) || !!s.storeUrl);
    const status = linked
      ? 'Numéro Steam : ' + linked + (fromSteam ? ' (ce jeu vient de Steam)' : ' (trouvée automatiquement)')
      : 'Pas encore reliée à une fiche Steam.';
    const side = h('div', { class: 'md-act-side' });
    if (storeIdx >= 0) side.appendChild(h('button', { type: 'button', class: 'btn small', id: 'md-steam-store', onclick: () => openStorePage(g, storeIdx) }, 'Page boutique'));
    if (linked) side.appendChild(h('button', {
      type: 'button', class: 'btn small', id: 'md-steam-db',
      onclick: async () => { const r = await call('openSteamDb', g.id); if (r && r.ok === false) toast(r.message || 'Impossible d\'ouvrir SteamDB.', true); }
    }, 'SteamDB'));
    if (!fromSteam) side.appendChild(h('button', { type: 'button', class: 'btn small', id: 'md-steam-link', title: 'Relier ou changer la fiche Steam dans la fiche complète', onclick: () => openGame(g.id) }, linked ? 'Changer' : 'Relier'));
    return mdActRow('link', 'Fiche Steam', 'md-steam', h('div', { class: 'md-act-s', id: 'md-steam-status' }, status), side);
  }

  function mdPane(g) {
    const launchers = F.launchersOf(g);
    const choice = playChoice(g);
    const installed = F.isInstalled(g);
    const updIdx = installed ? F.updateIndex(g) : -1;
    const total = F.gameHours(g);
    const last = F.lastPlayedAt(g);
    const sg = F.sagaInfo(S.games, g);
    const saga = sg && (sg.collection || g.sagaName) ? sg : null;
    const upd = installed && F.updateAvailable(g);

    // 1. la grande image, avec le titre et les pastilles dessus
    const badges = launchers.map(l => h('span', { class: 'badge' }, h('span', { class: 'dot', style: 'background:' + dotColor(l) }), h('span', null, l)));
    if (installed) badges.push(h('span', { class: 'pill ok', id: 'md-b-inst' }, 'Installé'));
    if (upd) badges.push(h('span', { class: 'pill update', id: 'md-b-upd' }, 'Mise à jour disponible'));
    if (F.isFamily(g)) badges.push(h('span', { class: 'pill family', id: 'md-b-family' }, familyLabel(g)));
    const metaTxt = [(g.developers || [])[0], String(g.releaseDate || '').slice(0, 4), (g.genres || [])[0]].filter(Boolean).join(' • ');
    if (metaTxt) badges.push(h('span', { class: 'md-meta', id: 'md-meta' }, metaTxt));
    const hero = h('div', { class: 'md-hero', id: 'md-hero', 'data-bg': 'none', role: 'img', 'aria-label': 'Image de ' + g.title },
      h('div', { class: 'md-hero-shade' }),
      h('div', { class: 'md-hero-text' }, h('h2', { class: 'md-hero-title display', id: 'md-title' }, g.title), h('div', { class: 'md-hero-badges' }, badges)));

    // 2. Jouer / Installer, favori, catégories, « … », et trois repères à droite
    const play = choice
      ? h('button', { type: 'button', class: 'md-play' + (choice.mode === 'play' ? '' : ' install'), id: 'md-play', title: choice.label, onclick: () => doLaunch(g, choice.index, choice.mode) },
        icon(choice.mode === 'play' ? 'play' : 'down', 18), choice.mode === 'play' ? 'Jouer' : 'Installer')
      : h('button', { type: 'button', class: 'md-play none', id: 'md-play', title: 'Choisir le fichier à lancer (« Modifier les infos »)', onclick: () => openEditModal(g) }, 'Lancement non configuré');
    const stat = (k, v, id, title) => h('div', { class: 'md-stat' }, h('div', { class: 'md-stat-k' }, k), h('div', { class: 'md-stat-v', id, title: title || null }, v));
    const sizeHit = installed ? MD.size.get(g.id) : MD.need.get(g.id);
    const actions = h('div', { class: 'md-actions' },
      play,
      // 0.39 : « Fiche du jeu » visible tout de suite (avant, il fallait ouvrir « … » puis « Ouvrir la fiche complète »)
      h('button', { type: 'button', class: 'md-fiche', id: 'md-full', title: 'Ouvrir la fiche complète du jeu', 'aria-label': 'Fiche du jeu : ' + g.title, onclick: () => openGame(g.id) }, icon('info', 18), 'Fiche du jeu'),
      updIdx >= 0 ? h('button', { type: 'button', class: 'md-ico md-upd', id: 'md-upd', title: 'Mettre à jour : ouvre ' + g.sources[updIdx].launcher, 'aria-label': 'Mettre à jour ' + g.title + ' (ouvre ' + g.sources[updIdx].launcher + ')', onclick: () => doUpdate(g, updIdx) }, icon('sync', 20)) : null,
      h('button', {
        type: 'button', class: 'md-ico md-fav' + (g.favorite ? ' on' : ''), id: 'md-fav', 'aria-pressed': g.favorite ? 'true' : 'false',
        title: g.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris', 'aria-label': (g.favorite ? 'Retirer des favoris : ' : 'Ajouter aux favoris : ') + g.title,
        onclick: (e) => setFavorite(g, e.currentTarget)
      }, icon('star', 20)),
      h('button', {
        type: 'button', class: 'md-ico md-cat' + ((g.userCats || []).length ? ' on' : ''), id: 'md-cat', 'aria-haspopup': 'true', title: 'Mes catégories', 'aria-label': 'Mes catégories : ' + g.title,
        onclick: (e) => openCatPop(g, e.currentTarget)
      }, icon('layers', 20)),
      h('button', { type: 'button', class: 'md-ico', id: 'md-more', 'aria-haspopup': 'menu', title: 'Plus d\'actions', 'aria-label': 'Plus d\'actions : ' + g.title, onclick: (e) => openMdMenu(g, e.currentTarget) }, icon('dots', 20)),
      h('div', { class: 'md-stats' },
        stat('État', installed ? (upd ? 'Mise à jour disponible' : 'Installé') : 'Non installé', 'md-s-state'),
        stat('Dernière partie', last ? upFirst(ago(last)) : 'Jamais', 'md-s-last'),
        stat(installed ? 'Taille sur le disque' : 'Espace requis', sizeHit ? sizeHit.text : 'calcul…', 'md-s-size', sizeHit ? sizeHit.title : '')));

    // 3. Activité : temps de jeu, succès (progression + dernier obtenu), fiche Steam
    const played = g.sources.filter(s => F.sourceHours(s) > 0);
    const timeBody = h('div', { class: 'md-act-body' },
      h('div', { class: 'md-act-s', id: 'md-time' }, icon('clock', 14), total > 0 ? fmtHours(total) : 'Jamais joué',
        played.length > 1 ? ' (' + played.map(s => s.launcher + ' ' + fmtHours(F.sourceHours(s))).join(' · ') + ')' : null),
      last ? h('div', { class: 'md-act-s' }, 'Dernière partie : ' + ago(last)) : null);
    const activity = h('section', { class: 'md-sec md-activity', 'aria-labelledby': 'md-h-act' },
      h('h3', { class: 'md-h', id: 'md-h-act' }, 'Activité'),
      h('div', { class: 'md-card' }, mdActRow('pad', 'Temps de jeu total', 'md-act-time', timeBody), mdAchRow(g), mdSteamRow(g)));

    // 4. Détails
    const kv = (k, v, id) => (v ? h('div', { class: 'md-kv' }, h('span', { class: 'md-k' }, k), h('span', { class: 'md-v', id }, v)) : null);
    const details = h('section', { class: 'md-sec md-details', 'aria-labelledby': 'md-h-det' },
      h('h3', { class: 'md-h', id: 'md-h-det' }, 'Détails'),
      h('div', { class: 'md-card' },
        kv('Plateformes', launchers.join(', '), 'md-d-plat'),
        kv('Développeur', (g.developers || []).join(', ') || '—', 'md-d-dev'),
        kv('Éditeur', (g.publishers || []).join(', '), 'md-d-pub'),
        kv('Date de sortie', g.releaseDate || '—', 'md-d-rel'),
        kv('Genres', (g.genres || []).join(', '), 'md-d-genres'),
        kv('Saga', saga ? saga.name + (saga.collection ? ' (' + saga.position + ' sur ' + saga.of + ')' : '') : '', 'md-d-saga'),
        kv('Catégories', F.categoriesOf(g).join(', '), 'md-d-cats')));

    const about = g.description ? h('section', { class: 'md-sec md-about', 'aria-labelledby': 'md-h-about' },
      h('h3', { class: 'md-h', id: 'md-h-about' }, 'À propos'),
      h('p', { class: 'md-about-txt', id: 'md-about' }, g.description),
      h('button', { type: 'button', class: 'link-btn', id: 'md-full', onclick: () => openGame(g.id) }, 'Ouvrir la fiche complète')) : null;

    if (window.OmniExtras && window.OmniExtras.statusRow) actions.appendChild(window.OmniExtras.statusRow(g));   // 1.1.4 : suivi en un clic, sur sa ligne sous « Jouer »
    return h('div', { class: 'md-pane', id: 'md-pane', 'data-id': g.id }, hero, actions, about, h('div', { class: 'md-cols' }, activity, details));
  }

  // L'élément d'un jeu selon la façon d'afficher choisie, et la grille complète.
  // « Panorama » : la liste + grande fiche dans la Bibliothèque ; dans les Collections (pas de place pour une fiche à côté), les lignes de la « Liste ».
  // 1.0 : « Liste » (lignes compactes) et « Détail » (tableau) existent dans la Bibliothèque ; dans les Collections, ils reprennent les lignes habituelles.
  const itemFor = (g) => {
    const vm = viewModeId();
    if (vm === 'jaquettes') return card(g);
    if (S.view !== 'library') return listRow(g, 'liste');   // dans les Collections (pas de place pour la fiche), une ligne par jeu
    if (vm === 'liste') return compactRow(g);
    if (vm === 'tableau') return tableRow(g);
    return mdRow(g);
  };
  function gameGrid(items) {
    const vm = viewModeId();
    const lib = S.view === 'library';
    if (vm === 'details' && lib) return [mdLayout(items)];
    if (vm === 'tableau' && lib) {
      return [tableHead(), h('div', { class: 'grid dt-grid', id: 'grid', 'data-vm': 'tableau', role: 'rowgroup', 'aria-label': 'Liste des jeux' }, items.map(itemFor))];
    }
    const dvm = vm === 'jaquettes' ? 'jaquettes' : 'liste';
    return [h('div', { class: 'grid' + (vm === 'liste' && lib ? ' lc-grid' : ''), id: 'grid', 'data-dens': densityId(), 'data-vm': dvm, role: vm === 'jaquettes' ? null : 'list', 'aria-label': vm === 'jaquettes' ? null : 'Liste des jeux' }, items.map(itemFor))];
  }

  // ----- 1.0 : mode « Liste » : une ligne compacte par jeu -----
  function compactRow(g) {
    const launchers = F.launchersOf(g);
    const installed = F.isInstalled(g);
    const choice = playChoice(g);
    const open = () => openGame(g.id);
    const stop = (fn) => (e) => { e.stopPropagation(); fn(e); };
    const main = h('button', { type: 'button', class: 'lv-main', 'aria-label': g.title + (g.favorite ? ' (favori)' : ''), onclick: stop(open) },
      coverNode(g, 'lv-cover'),
      h('span', { class: 'lv-text' }, h('span', { class: 'lv-title' }, g.favorite ? h('span', { class: 'lv-star fav-mark', 'aria-hidden': 'true' }, icon('star', 13)) : null, g.title)));
    return h('div', { class: 'card lv-row lv-compact' + (installed ? ' installed' : ''), role: 'listitem', 'data-id': g.id, onclick: open },
      main,
      h('span', { class: 'lv-plat' }, launchers.map(l => h('span', { class: 'badge' }, h('span', { class: 'dot', style: 'background:' + dotColor(l) }), h('span', null, l)))),
      h('span', { class: 'lv-cell lv-state' + (installed ? ' on' : '') }, installed ? 'Installé' : 'À installer'),
      choice ? h('button', {
        type: 'button', class: 'lv-btn lv-go ' + (choice.mode === 'play' ? 'q-play' : 'q-install'), title: choice.label, 'aria-label': (choice.mode === 'play' ? 'Lancer ' : 'Installer ') + g.title,
        onclick: stop(() => doLaunch(g, choice.index, choice.mode))
      }, icon(choice.mode === 'play' ? 'play' : 'down', 16)) : h('span', { class: 'lv-slot', 'aria-hidden': 'true' }));
  }

  // ----- 1.0 : mode « Détail » : un tableau (jeu · temps de jeu et dernière partie · taille sur disque · succès · genre et date de sortie) -----
  // Un clic sur le titre d'une colonne trie (un second clic inverse) ; le choix est gardé (réglage « tableSort », « colonne:sens »). Les favoris restent toujours en premier.
  // Les jeux sans valeur pour la colonne triée passent à la fin, quel que soit le sens.
  const TSORT_FIRST = { title: 'asc', hours: 'desc', last: 'desc', size: 'desc', ach: 'desc', genre: 'asc', release: 'desc' };
  const TSORT_LABEL = { title: 'Jeu', hours: 'Temps de jeu', last: 'Dernière partie', size: 'Taille sur disque', ach: 'Succès', genre: 'Genre', release: 'Date de sortie' };
  const DT = { size: new Map(), todo: [], run: false, done: 0, total: 0 };   // tailles calculées à la demande (id du jeu → octets, -1 = inconnue)

  function tableSort() {
    const m = /^(title|hours|last|size|ach|genre|release):(asc|desc)$/.exec(String(S.settings.tableSort || ''));
    return m ? { key: m[1], dir: m[2] } : null;
  }
  function setTableSort(key) {
    const cur = tableSort();
    const dir = cur && cur.key === key ? (cur.dir === 'asc' ? 'desc' : 'asc') : TSORT_FIRST[key];
    S.settings.tableSort = key + ':' + dir;
    call('saveSettings', { tableSort: key + ':' + dir });
    S.visible = PAGE_SIZE;
    updateLibrary();
    const b = document.querySelector('.dt-sort[data-sort="' + key + '"]');
    if (b) b.focus({ preventScroll: true });
  }
  // Taille du jeu : lue dans les fichiers du launcher à la synchronisation (Steam, Epic) ou calculée à la demande ; null = pas connue.
  function gameSizeBytes(g) {
    let sum = 0, any = false;
    for (const x of g.sources || []) if (x.installed && Number(x.sizeOnDisk) > 0) { sum += Number(x.sizeOnDisk); any = true; }
    if (any) return sum;
    const v = DT.size.get(g.id);
    return v > 0 ? v : null;
  }
  function achOf(g) {
    const a = (g.sources || []).map(x => x.achievements).filter(x => x && x.total > 0);
    if (!a.length) return null;
    const done = a.reduce((n, x) => n + (x.unlocked || 0), 0), all = a.reduce((n, x) => n + x.total, 0);
    return { done, all, pct: all ? done / all : 0 };
  }
  function tableValue(g, key) {
    switch (key) {
      case 'title': return g.title;
      case 'hours': return F.gameHours(g);
      case 'last': { const t = Date.parse(F.lastPlayedAt(g) || ''); return Number.isFinite(t) ? t : null; }
      case 'size': return gameSizeBytes(g);
      case 'ach': { const a = achOf(g); return a ? a.pct + a.all / 1e6 : null; }   // % d'abord ; à égalité, celui qui a le plus de succès
      case 'genre': return (g.genres || [])[0] || null;
      case 'release': return F.releaseKey(g) || null;
      default: return null;
    }
  }
  function sortForTable(list) {
    const t = tableSort();
    if (!t) return list;
    const sign = t.dir === 'asc' ? 1 : -1;
    const rows = list.map(g => ({ g, v: tableValue(g, t.key) }));
    rows.sort((x, y) => {
      if (x.g.favorite !== y.g.favorite) return x.g.favorite ? -1 : 1;
      if (x.v === null || y.v === null) { if (x.v === y.v) return x.g.title.localeCompare(y.g.title, 'fr'); return x.v === null ? 1 : -1; }
      const c = typeof x.v === 'string' ? x.v.localeCompare(y.v, 'fr') : x.v - y.v;
      return c * sign || x.g.title.localeCompare(y.g.title, 'fr');
    });
    return rows.map(r => r.g);
  }
  function tableHead() {
    const cur = tableSort();
    const btn = (key, label) => h('button', {
      type: 'button', class: 'dt-sort' + (cur && cur.key === key ? ' on' : ''), 'data-sort': key,
      title: 'Trier par : ' + (TSORT_LABEL[key] || label), 'aria-label': 'Trier par ' + (TSORT_LABEL[key] || label).toLowerCase() + (cur && cur.key === key ? (cur.dir === 'asc' ? ' (ordre croissant)' : ' (ordre décroissant)') : ''),
      onclick: () => setTableSort(key)
    }, label, cur && cur.key === key ? h('span', { class: 'dt-arrow', 'aria-hidden': 'true' }, cur.dir === 'asc' ? '▲' : '▼') : null);
    const head = (cls, keys, ...kids) => h('div', { class: 'dt-c ' + cls, role: 'columnheader',
      'aria-sort': cur && keys.includes(cur.key) ? (cur.dir === 'asc' ? 'ascending' : 'descending') : 'none' }, ...kids);
    return h('div', { class: 'dt-head', id: 'dt-head', role: 'row' },
      head('dt-game', ['title'], btn('title', 'Jeu')),
      head('dt-time', ['hours', 'last'], btn('hours', 'Temps de jeu'), btn('last', 'Dernière partie')),
      head('dt-size', ['size'], btn('size', 'Taille sur disque')),
      head('dt-ach', ['ach'], btn('ach', 'Succès')),
      head('dt-genre', ['genre', 'release'], btn('genre', 'Genre'), btn('release', 'Sortie')),
      h('span', { class: 'dt-note', id: 'dt-note', role: 'status', 'aria-live': 'polite' }));
  }
  function sizeText(g) {
    const b = gameSizeBytes(g);
    if (b !== null) return fmtDisk(b);
    if (!F.isInstalled(g)) return '—';
    return DT.size.get(g.id) === -1 ? '—' : '…';
  }
  function tableRow(g) {
    const launchers = F.launchersOf(g);
    const installed = F.isInstalled(g);
    const open = () => openGame(g.id);
    const hours = F.gameHours(g);
    const last = F.lastPlayedAt(g);
    const ach = achOf(g);
    const rel = String(g.releaseDate || '');
    const year = (/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(rel) || [])[1] || rel;
    dtWant(g);
    return h('div', { class: 'card lv-row dt-row' + (installed ? ' installed' : ''), role: 'row', 'data-id': g.id, onclick: open },
      h('div', { class: 'dt-c dt-game', role: 'cell' },
        h('button', { type: 'button', class: 'lv-main', 'aria-label': g.title + (g.favorite ? ' (favori)' : ''), onclick: (e) => { e.stopPropagation(); open(); } },
          coverNode(g, 'lv-cover'),
          h('span', { class: 'lv-text' },
            h('span', { class: 'lv-title' }, g.favorite ? h('span', { class: 'lv-star fav-mark', 'aria-hidden': 'true' }, icon('star', 13)) : null, g.title),
            h('span', { class: 'lv-sub' }, launchers.join(' · ') + ' · ' + (installed ? 'Installé' : 'À installer'))))),
      h('div', { class: 'dt-c dt-time', role: 'cell' }, h('span', { class: 'dt-main' }, hours > 0 ? fmtHours(hours) : 'Jamais joué'), h('span', { class: 'dt-sub' }, last ? (ago(last) || '—') : '—')),
      h('div', { class: 'dt-c dt-size', role: 'cell', 'data-size-for': g.id }, sizeText(g)),
      h('div', { class: 'dt-c dt-ach', role: 'cell' }, ach
        ? [h('span', { class: 'dt-main' }, ach.done + ' / ' + ach.all), h('span', { class: 'dt-bar', 'aria-hidden': 'true' }, h('span', { style: 'width:' + Math.round(ach.pct * 100) + '%' }))]
        : h('span', { class: 'dt-main dt-none' }, '—')),
      h('div', { class: 'dt-c dt-genre', role: 'cell' }, h('span', { class: 'dt-main' }, (g.genres || []).slice(0, 2).join(', ') || '—'), h('span', { class: 'dt-sub' }, year || '—')));
  }
  // Taille sur disque des jeux installés dont le launcher ne la donne pas : calculée une à la fois, en arrière-plan (lecture seule) ; seulement pour les lignes affichées,
  // ou pour tous les jeux quand le tableau est trié par taille (sinon le tri serait faux).
  const hasFolder = (g) => (g.sources || []).some(x => x && x.installed && typeof x.installPath === 'string' && x.installPath.trim());
  function dtWant(g) {
    if (!F.isInstalled(g) || gameSizeBytes(g) !== null || DT.size.has(g.id)) return;
    if (!hasFolder(g)) { DT.size.set(g.id, -1); return; }   // dossier inconnu : la taille ne peut pas être calculée
    if (!DT.todo.includes(g.id)) { DT.todo.push(g.id); DT.total++; }
    clearTimeout(DT.kick);
    DT.kick = setTimeout(dtRun, 250);
  }
  function dtPaint() {
    const el = $('#dt-note');
    if (!el) return;
    const sorting = (tableSort() || {}).key === 'size';
    el.textContent = DT.run && DT.total > 0 && sorting ? 'Calcul des tailles… ' + DT.done + ' / ' + DT.total : '';
  }
  async function dtRun() {
    if (DT.run) return;
    DT.run = true;
    try {
      while (DT.todo.length) {
        // 2.1.1 : le « Détail » du mode console demande aussi les tailles (bibliothèque et collections).
        if (!(S.console ? S.settings.consoleView === 'detail' : S.view === 'library' && viewModeId() === 'tableau')) { DT.todo = []; break; }
        const id = DT.todo.shift();
        let r = null;
        try { r = await call('installSize', id); } catch (e) { r = null; }
        DT.size.set(id, r && r.ok && !r.none && Number(r.bytes) > 0 ? Number(r.bytes) : -1);
        DT.done++;
        const g = S.games.find(x => x.id === id);
        document.querySelectorAll('[data-size-for="' + id + '"]').forEach(el => { el.textContent = g ? sizeText(g) : '—'; });
        dtPaint();
        await new Promise(res => setTimeout(res, 40));   // une lecture de dossier à la fois, sans monopoliser le disque
      }
    } finally {
      DT.run = false;
      const resort = !S.console && DT.total > 0 && (tableSort() || {}).key === 'size' && S.view === 'library' && viewModeId() === 'tableau';
      DT.done = 0; DT.total = 0;
      if (resort) updateLibrary(); else dtPaint();
    }
  }
  function dtWantAll(list) { for (const g of list) dtWant(g); }

  function card(g) {
    const launchers = F.launchersOf(g);
    const choice = playChoice(g);
    const installed = F.isInstalled(g);
    const updIdx = installed ? F.updateIndex(g) : -1;   // bouton « Mettre à jour » : seulement un jeu installé dont le launcher sait s'ouvrir
    const cover = coverNode(g, 'cover');
    if (launchers.length > 1) cover.appendChild(h('span', { class: 'badge-dup' }, 'Sur ' + launchers.length + ' launchers'));
    if (installed) cover.appendChild(h('span', { class: 'inst-dot', title: 'Installé', role: 'img', 'aria-label': 'Installé' }, icon('check', 14)));
    if (isGold(g)) cover.appendChild(goldTrophy(15, 'gold-dot'));
    if (installed && F.updateAvailable(g)) cover.appendChild(h('span', { class: 'upd-dot', title: 'Mise à jour disponible : à télécharger et à installer', role: 'img', 'aria-label': 'Mise à jour disponible' }, icon('down', 14)));
    const open = () => openGame(g.id);
    const favBtn = h('button', {
      type: 'button', class: 'fav-star' + (g.favorite ? ' on' : ''), 'aria-pressed': g.favorite ? 'true' : 'false',
      title: g.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris',
      'aria-label': (g.favorite ? 'Retirer des favoris : ' : 'Ajouter aux favoris : ') + g.title,
      onclick: (e) => { e.stopPropagation(); setFavorite(g, e.currentTarget); }
    }, icon('star', 18));
    return h('div', { class: 'card' + (installed ? ' installed' : ''), 'data-id': g.id },
      h('div', { style: 'position:relative' },
        h('button', { type: 'button', class: 'card-open', 'aria-label': g.title, onclick: open }, cover),
        favBtn,
        h('button', {
          type: 'button', class: 'quick-cat' + ((g.userCats || []).length ? ' on' : ''), 'aria-haspopup': 'true',
          title: 'Mes catégories', 'aria-label': 'Mes catégories : ' + g.title,
          onclick: (e) => { e.stopPropagation(); openCatPop(g, e.currentTarget); }
        }, icon('layers', 17)),
        choice ? h('button', {
          type: 'button', class: 'quick-act ' + (choice.mode === 'play' ? 'q-play' : 'q-install') + (updIdx >= 0 ? ' has-upd' : ''), 'aria-label': (choice.mode === 'play' ? 'Lancer ' : 'Installer ') + g.title,
          onclick: (e) => { e.stopPropagation(); doLaunch(g, choice.index, choice.mode); }
        }, icon(choice.mode === 'play' ? 'play' : 'down', 16), h('span', null, choice.mode === 'play' ? 'Lancer' : 'Installer')) : null,
        updIdx >= 0 ? h('button', {
          type: 'button', class: 'quick-upd', 'aria-label': 'Mettre à jour ' + g.title + ' (ouvre ' + g.sources[updIdx].launcher + ')',
          title: 'Mettre à jour : ouvre ' + g.sources[updIdx].launcher,
          onclick: (e) => { e.stopPropagation(); doUpdate(g, updIdx); }
        }, icon('sync', 16)) : null),
      h('div', { style: 'display:flex;flex-direction:column;gap:6px;cursor:pointer', onclick: open },
        h('div', { class: 'card-title' }, g.title),
        h('div', { class: 'card-genres' }, (g.genres || []).slice(0, 3).join(' · ')),
        h('div', { class: 'badges' }, launchers.map(l => h('span', { class: 'badge' }, h('span', { class: 'dot', style: 'background:' + dotColor(l) }), h('span', null, l)))),
        F.isFamily(g) ? h('div', { class: 'fam-line' }, h('span', { class: 'pill family', title: 'Jeu partagé par la bibliothèque familiale Steam : tu y joues sans le posséder.' }, familyLabel(g))) : null,
        h('div', { class: 'card-meta' },
          g.favorite ? h('span', { 'aria-label': 'Favori', class: 'fav-mark' }, icon('star', 14)) : null,
          h('span', null, F.gameHours(g) > 0 ? fmtHours(F.gameHours(g)) : 'Jamais joué'),
          installed ? h('span', null, '· Installé') : null)));
  }

  function renderGrid(list) {
    const wrap = $('#grid-wrap');
    clear(wrap);
    if (!list.length) {
      let msg = 'Aucun jeu ne correspond à ces filtres.';
      if (S.filter.favOnly && !S.games.some(g => g.favorite)) {
        msg = 'Aucun favori pour l\'instant. Ouvre la fiche d\'un jeu et appuie sur « Ajouter aux favoris ».';
      } else if (S.filter.recentOnly && !S.games.some(g => F.isRecent(g))) {
        msg = 'Aucun jeu installé déjà lancé pour l\'instant. La date de dernière partie vient de Steam, de ton import Playnite, ou de tes lancements depuis l\'application ; un jeu désinstallé n\'apparaît plus ici.';
      }
      wrap.appendChild(h('div', { class: 'empty' }, h('div', null, msg),
        F.activeCount(S.filter) || S.filter.query ? h('button', { type: 'button', class: 'btn', onclick: resetFilters }, 'Réinitialiser les filtres') : null));
      return;
    }
    const shown = list.slice(0, S.visible);
    gameGrid(shown).forEach(n => wrap.appendChild(n));
    wireMore(wrap, list, shown.length);
  }

  // ----- 1.0 (audit P1) : la grille ne garde « en vrai » que les jeux proches de l'écran -----
  // Avant, chaque jeu défilé restait dans la page pour toujours (5 000 jeux défilés = 82 000 éléments et 3 660 images, plus de 900 Mo). Maintenant, un jeu qui
  // s'éloigne de plus de ~2,5 écrans est « vidé » : sa case reste (même taille, rien ne bouge, la barre de défilement non plus), mais son contenu (jaquette,
  // boutons, textes) est retiré de la mémoire ; il est refait au même endroit quand on se rapproche. Les jeux sont refaits à partir des données, donc à jour.
  const RECYCLE_SCREENS = 2.5;
  const RECYCLERS = new Set();
  // opts.build(g) refait l'élément d'un jeu ; opts.aria = true cache les cases vidées aux lecteurs d'écran (faux pour les cases du mode console, qui sont des
  // boutons qu'on peut atteindre à la manette : elles gardent leur nom et restent utilisables, même vidées).
  function makeRecycler(opts) {
    const o = opts || {};
    const R = {
      io: null, ro: null, grid: null, items: [], sample: null, sampleH: 0, key: '',
      // Ce qui change la taille des cases : largeur de la grille (fenêtre, zoom, volet) et taille des jaquettes.
      keyOf() { return this.grid ? this.grid.clientWidth + '|' + (this.grid.getAttribute('data-dens') || '') : ''; },
      stop() {
        if (this.io) { this.io.disconnect(); this.io = null; }
        if (this.ro) { this.ro.disconnect(); this.ro = null; }
        this.grid = null; this.sample = null; this.sampleH = 0; this.key = '';
        this.items = [];
      },
      // Hauteur retenue = hauteur actuelle de la case (dans une grille, toute la rangée a la même) ; le contenu est retiré.
      hollow(el, height) {
        if (!el.isConnected || el.dataset.hollow || el.contains(document.activeElement)) return;
        el.dataset.hollow = '1';
        el.style.height = height + 'px';
        if (o.aria) el.setAttribute('aria-hidden', 'true');
        el.replaceChildren();
      },
      revive(el) {
        if (!el.dataset.hollow) return;
        const g = S.games.find(x => x.id === el.dataset.id);
        if (!g) return;
        const fresh = o.build(g);
        el.className = fresh.className;
        if (fresh.hasAttribute('aria-label')) el.setAttribute('aria-label', fresh.getAttribute('aria-label'));
        el.replaceChildren(...Array.from(fresh.childNodes));
        el.style.height = '';
        el.removeAttribute('aria-hidden');
        delete el.dataset.hollow;
      },
      onEntries(entries) {
        const last = new Map();
        for (const e of entries) last.set(e.target, e);   // une seule décision par case : la plus récente
        const toHollow = [], toRevive = [];
        for (const [el, e] of last) {
          if (e.isIntersecting) { if (el.dataset.hollow) toRevive.push(el); }
          else if (!el.dataset.hollow) toHollow.push(el);
        }
        const heights = toHollow.map(el => el.getBoundingClientRect().height);   // toutes les mesures d'abord, puis les écritures : une seule mise en page
        toHollow.forEach((el, i) => { if (heights[i] > 0) this.hollow(el, heights[i]); });
        toRevive.forEach(el => this.revive(el));
        this.pickSample();
      },
      // Une case « témoin » : construite et DANS l'écran (donc ses voisines de rangée sont construites aussi : une voisine vidée, avec son ancienne hauteur, fausserait
      // la mesure). Si sa taille change parce que la grille change, on met à l'échelle les hauteurs des cases vidées.
      pickSample() {
        if (!this.ro) return;
        const vh = window.innerHeight || 1000;
        const inScreen = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= vh; };
        if (this.sample && this.sample.isConnected && !this.sample.dataset.hollow && inScreen(this.sample)) return;
        const el = this.items.find(x => x.isConnected && !x.dataset.hollow && inScreen(x));
        if (!el || el === this.sample) return;
        if (this.sample) this.ro.unobserve(this.sample);
        this.sample = el;
        this.sampleH = el.getBoundingClientRect().height;
        this.ro.observe(el);
      },
      onResize() {
        const el = this.sample;
        if (!el || !el.isConnected || el.dataset.hollow) return;
        const h1 = el.getBoundingClientRect().height;
        const k = this.keyOf();
        if (k === this.key) { this.sampleH = h1; return; }   // la case a changé pour une autre raison (survol, jaquette arrivée) : rien à mettre à l'échelle
        this.key = k;
        const h0 = this.sampleH;
        this.sampleH = h1;
        if (!(h0 > 0 && h1 > 0) || Math.abs(h1 / h0 - 1) < 0.001) return;
        const ratio = h1 / h0;
        for (const it of this.items) if (it.dataset.hollow) it.style.height = (parseFloat(it.style.height) * ratio) + 'px';
      },
      start(grid, root) {
        this.stop();
        if (typeof IntersectionObserver !== 'function' || !grid) return;
        const m = Math.round(Math.max(1800, (window.innerHeight || 1000) * RECYCLE_SCREENS)) + 'px';
        this.grid = grid;
        this.key = this.keyOf();
        this.io = new IntersectionObserver((entries) => this.onEntries(entries), { root: root || null, rootMargin: m + ' 0px ' + m + ' 0px' });
        if (typeof ResizeObserver === 'function') this.ro = new ResizeObserver(() => this.onResize());
        this.watch(grid);
      },
      // À appeler pour chaque jeu ajouté à la grille (au départ, puis à chaque lot du défilement continu).
      watch(grid) {
        if (!this.io || !grid) return;
        for (const el of grid.children) {
          if (el.dataset && el.dataset.id && !el._recycled) { el._recycled = true; this.items.push(el); this.io.observe(el); }
        }
      }
    };
    RECYCLERS.add(R);
    return R;
  }
  const recycle = makeRecycler({ build: (g) => itemFor(g), aria: true });

  // Défilement continu : la grille n'affiche d'abord que PAGE_SIZE jeux ; quand on approche de la fin (environ deux écrans avant),
  // les suivants sont ajoutés à la suite, sans redessiner ceux qui sont déjà là. Les jaquettes d'après sont chargées en avance, au calme.
  const PRELOAD_NEXT = 24;
  function scrollRootOf(el) {
    for (let p = el && el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
    }
    return null;
  }
  function wireMore(host, list, shownCount) {
    if (S.moreIO) { S.moreIO.disconnect(); S.moreIO = null; }
    recycle.stop();
    const old = host.querySelector('.more-sentinel');
    if (old) old.remove();
    // Le mode Panorama (liste + grande fiche) garde ses lignes : sa navigation au clavier et sa sélection lisent toute la liste.
    const recyclable = !(S.view === 'library' && viewModeId() === 'details');
    if (list.length <= shownCount) {
      // Tout est affiché (par exemple en revenant d'une fiche après un long défilement) : on vide quand même les jeux éloignés de l'écran.
      const grid = host.querySelector('#grid');
      if (recyclable && grid && shownCount > PAGE_SIZE) recycle.start(grid, scrollRootOf(grid.firstElementChild));
      return;
    }
    const sentinel = h('div', { class: 'more-sentinel', id: 'grid-sentinel', 'aria-hidden': 'true' },
      h('span', { class: 'more-count' }, (list.length - shownCount) + ' jeux de plus en défilant…'));
    // 0.40 (style Studio) : la liste est son propre défilement (« #grid » en « overflow:auto ») : le repère de fin doit être DEDANS, sinon il reste
    // toujours « visible » et toute la liste se charge d'un coup (très lent avec des milliers de jeux).
    const own = host.querySelector('#grid');
    const inside = !!own && /^(auto|scroll)$/.test(getComputedStyle(own).overflowY);
    (inside ? own : host).appendChild(sentinel);
    const loaded = () => (inside ? own.children.length - (sentinel.parentNode === own ? 1 : 0) : (host.querySelector('#grid') || { children: [] }).children.length);
    const warm = (from) => {   // jaquettes des jeux suivants : on les charge pendant que le processeur est libre
      const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
      idle(() => {
        for (const g of list.slice(from, from + PRELOAD_NEXT)) {
          const u = [g.cover, g.coverFallback, g.meta && g.meta.header].find(x => typeof x === 'string' && /^https:\/\//.test(x));
          if (u) { const im = new Image(); im.decoding = 'async'; im.src = u; }
        }
      });
    };
    const more = () => {
      const grid = host.querySelector('#grid');
      if (!grid) return false;
      const have = loaded();
      if (have >= list.length) return false;
      const frag = document.createDocumentFragment();
      list.slice(have, have + PAGE_SIZE).forEach(g => frag.appendChild(itemFor(g)));
      if (inside && sentinel.parentNode === grid) grid.insertBefore(frag, sentinel); else grid.appendChild(frag);
      recycle.watch(grid);
      S.visible = loaded();
      if (S.visible >= list.length) { sentinel.remove(); if (S.moreIO) { S.moreIO.disconnect(); S.moreIO = null; } return false; }
      sentinel.firstChild.textContent = (list.length - S.visible) + ' jeux de plus en défilant…';
      warm(S.visible);
      return true;
    };
    if (typeof IntersectionObserver !== 'function') {   // filet de sécurité (ne devrait pas arriver sous Electron)
      sentinel.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-more', onclick: () => { if (!more()) sentinel.remove(); } }, 'Afficher plus'));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some(e => e.isIntersecting)) return;
      if (more() && S.moreIO === io) { io.unobserve(sentinel); io.observe(sentinel); }   // l'écran est grand : on revérifie tout de suite s'il en faut encore
    }, { root: scrollRootOf(sentinel), rootMargin: '0px 0px 1400px 0px' });
    S.moreIO = io;
    io.observe(sentinel);
    warm(shownCount);
    if (recyclable) recycle.start(host.querySelector('#grid'), scrollRootOf(sentinel));
  }

  function resetFilters() {
    S.filter = F.blankFilter();
    S.visible = PAGE_SIZE;
    const q = $('#q');
    if (q) q.value = '';
    updateLibrary();
  }

  // ----- Les tris -----

  const SORTS = [['played', 'Lancés récemment'], ['az', 'Nom (A–Z)'], ['long', 'Temps de jeu (décroissant)'],
    ['release', 'Date de sortie (récents d\'abord)'], ['releaseasc', 'Date de sortie (anciens d\'abord)'], ['added', 'Ajoutés récemment']];

  // ---------- Fiche d'un jeu ----------

  function openGame(id) {
    S.detailId = id;
    S.detailFrom = ['collections', 'accueil', 'cartes'].includes(S.view) ? S.view : 'library';   // le bouton « Retour » de la fiche revient d'où on vient
    showView('game');
  }

  function renderDetail() {
    const main = $('#main');
    const g = S.games.find(x => x.id === S.detailId);
    if (!g) { showView('library', { silent: true }); return; }
    const launchers = F.launchersOf(g);
    const choice = playChoice(g);
    const storeIdx = g.sources.findIndex(s => steamId(s) || !!s.storeUrl);
    const total = F.gameHours(g);
    if (!S.console) { renderDetailDesk(g); return; }

    main.appendChild(h('div', { class: 'row', style: 'justify-content:space-between' },
      h('button', { type: 'button', class: 'back', id: 'btn-back', onclick: () => showView(S.detailFrom || 'library') }, icon('back', 18), S.detailFrom === 'collections' ? 'Collections' : S.detailFrom === 'accueil' ? 'Accueil' : S.detailFrom === 'cartes' ? 'Cartes' : S.console ? 'Bibliothèque' : 'Jeux')));

    const sub = [(g.developers || []).join(', '), g.releaseDate, (g.genres || []).join(', ')].filter(Boolean).join(' · ');
    main.appendChild(h('section', { class: 'detail-top' },
      coverNode(g, 'detail-cover'),
      h('div', { class: 'detail-info' },
        h('div', null, h('h1', { class: 'display', id: 'game-title' }, g.title),
          sub ? h('p', { class: 'sub', style: 'font-size:15px;margin-top:6px' }, sub) : null),
        h('div', { class: 'row' },
          choice
            ? h('button', { type: 'button', class: 'btn primary', id: 'btn-play', onclick: () => doLaunch(g, choice.index, choice.mode) }, choice.label)
            : h('button', { type: 'button', class: 'btn', id: 'btn-unset', title: 'Choisir le fichier à lancer (« Modifier les infos »)', onclick: () => openEditModal(g) }, 'Lancement non configuré'),
          storeIdx >= 0 ? h('button', { type: 'button', class: 'btn', id: 'btn-store', onclick: () => openStorePage(g, storeIdx) }, 'Ouvrir la page boutique') : null,
          h('button', { type: 'button', class: 'btn', id: 'btn-edit', onclick: () => openEditModal(g) }, 'Modifier les infos'),
          h('button', {
            type: 'button', class: 'btn' + (g.favorite ? ' soft-on' : ''), id: 'btn-fav', 'aria-pressed': g.favorite ? 'true' : 'false',
            onclick: async () => { await call('updateGame', g.id, { favorite: !g.favorite }); await refresh(); }
          }, icon('star', 16), g.favorite ? 'Dans mes favoris' : 'Ajouter aux favoris')),
        launchers.length > 1 ? h('div', { class: 'dup-banner' }, 'Doublon détecté · présent sur ' + launchers.length + ' launchers') : null,
        h('div', { class: 'pills' }, h('span', { class: 'lbl' }, 'Catégories'),
          F.categoriesOf(g).length ? F.categoriesOf(g).map(c => h('span', { class: 'pill' }, c)) : h('span', { class: 'status-line' }, 'Aucune')),
        userCatsRow(g),
        h('div', { class: 'sources' }, g.sources.map((src, i) => sourceRow(g, src, i))))));

    const meta = (k, v, id) => h('div', null, h('div', { class: 'k' }, k), h('div', Object.assign({ class: 'v' }, id ? { id } : {}), v || '—'));
    const dayFr = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
    // Pastilles sous « À propos » : provenance Steam Famille, saga.
    const badges = [];
    const people = (S.settings && S.settings.steamPeople) || {};
    const ownerId = F.familyOwnerOf(g);
    const ownerName = ownerId ? (people[ownerId] || '') : '';
    if (F.updateAvailable(g)) badges.push(h('span', { class: 'pill update', id: 'badge-update', title: g.sources.some(x => x.omniInstalled && x.updateAvailable) ? 'Une nouvelle version de ce jeu est disponible.' : 'Steam a une nouvelle version de ce jeu : elle se télécharge depuis Steam (détecté d\'après les fichiers de Steam sur ce PC).' }, 'Mise à jour disponible'));
    if (F.isFamily(g)) badges.push(h('span', { class: 'pill family', id: 'badge-family', title: 'Jeu partagé par la bibliothèque familiale Steam : tu y joues sans le posséder.' }, familyLabel(g)));
    // Saga : saisie à la main, ou reconnue toute seule (liste intégrée / titre) quand elle réunit au moins deux jeux de la bibliothèque.
    const sg = F.sagaInfo(S.games, g);
    const sagaShown = sg && (sg.collection || g.sagaName) ? sg : null;
    const sagaText = !sagaShown ? '' : sagaShown.name + (sagaShown.collection ? ' · ' + sagaShown.position + ' / ' + sagaShown.of : '');
    if (sagaShown) badges.push(h('span', { class: 'pill saga', id: 'badge-saga', title: sagaShown.source === 'manuel' ? 'Saga choisie par toi.' : 'Saga reconnue automatiquement (modifiable dans « Modifier »).' }, 'Saga : ' + sagaText));
    main.appendChild(h('section', { class: 'detail-cols' },
      h('div', { class: 'detail-main' },
        h('div', { class: 'about' }, h('h2', { class: 'display' }, 'À propos'),
          badges.length ? h('div', { class: 'pills about-badges' }, badges) : null,
          h('p', null, g.description || 'Pas de description pour l\'instant. Elle sera récupérée depuis Steam après une synchronisation, ou tu peux l\'écrire toi-même (« Modifier les infos »).')),
        achievementsPanel(g),
        dlcPanel(g),
        window.OmniExtras ? window.OmniExtras.detailMain(g) : null,
        g.notes ? h('div', { class: 'panel' }, h('h2', { class: 'display' }, 'Mes notes'), h('p', { class: 'note', style: 'font-size:14px;color:var(--text2);white-space:pre-wrap' }, g.notes)) : null,
        h('p', { class: 'note' }, 'Tout est modifiable à la main. Les informations viennent de ta bibliothèque et de la boutique Steam.')),
      h('div', { class: 'detail-side' },
        window.OmniExtras ? window.OmniExtras.detailSide(g) : null,
        h('div', { class: 'panel' },
          h('h2', { class: 'display' }, 'Temps de jeu'),
          h('div', { class: 'bigtime display' }, fmtHours(total)),
          total > 0 ? h('div', { class: 'bar', role: 'img', 'aria-label': 'Répartition du temps de jeu par launcher' },
            g.sources.filter(s => F.sourceHours(s) > 0).map(s => h('div', { style: 'width:' + (F.sourceHours(s) / total * 100).toFixed(1) + '%;background:' + dotColor(s.launcher) }))) : null,
          h('div', { class: 'legend' }, g.sources.map(s => h('span', null, s.launcher + ' · ' + fmtHours(F.sourceHours(s))))),
          h('div', { class: 'status-line' }, F.lastPlayedAt(g) ? 'Dernière partie : ' + ago(F.lastPlayedAt(g)) : 'Pas encore joué.')),
        h('div', { class: 'panel', id: 'info-panel' }, h('h2', { class: 'display' }, 'Informations'), h('div', { class: 'meta-grid meta-side' },
          meta('Développeur', (g.developers || []).join(', ')), meta('Éditeur', (g.publishers || []).join(', ')),
          meta('Sortie', g.releaseDate),
          meta('Acheté le', dayFr(g.purchasedAt), 'meta-purchased'),
          meta('Ajouté le', dayFr(F.acquiredOf(g)), 'meta-added'),   // date d'ajout chez le launcher ; « — » quand il ne la donne pas
          ownerRow(g, people, ownerId, ownerName),
          meta('Genres', (g.genres || []).join(', ')),
          sagaShown ? meta('Saga', sagaShown.name + (sagaShown.collection ? ' (' + sagaShown.position + ' sur ' + sagaShown.of + ')' : '')) : null)),
        steamLinkPanel(g),
        h('button', {
          type: 'button', class: 'btn danger', id: 'btn-delete',
          onclick: async () => {
            const ok = await confirmModal('Retirer ce jeu de la bibliothèque ?', '« ' + g.title + ' » disparaît d’Omni. Le jeu n\'est pas désinstallé de ton ordinateur et reste dans ton launcher.', 'Retirer', true);
            if (!ok) return;
            await call('removeGame', g.id);
            await refresh();
            showView('library', { silent: true });
            toast('« ' + g.title + ' » retiré de la bibliothèque.');
          }
        }, 'Retirer de la bibliothèque'))));
  }

  // ---------- La fiche du bureau (1.4.5, maquette validée) ----------
  // La jaquette, un grand « Jouer », le reste des actions dans « ⋯ », quatre chiffres, le suivi, puis des onglets.
  function renderDetailDesk(g) {
    const main = $('#main');
    const launchers = F.launchersOf(g);
    const choice = playChoice(g);
    const storeIdx = g.sources.findIndex(s => steamId(s) || !!s.storeUrl);
    const total = F.gameHours(g);
    const installed = !S.console && g.sources.some(x => x.installed);
    const backLabel = S.detailFrom === 'collections' ? 'Collections' : S.detailFrom === 'accueil' ? 'Accueil' : S.detailFrom === 'cartes' ? 'Cartes' : 'Jeux';
    const people = (S.settings && S.settings.steamPeople) || {};
    const ownerId = F.familyOwnerOf(g);
    const ownerName = ownerId ? (people[ownerId] || '') : '';
    const sg = F.sagaInfo(S.games, g);
    const sagaShown = sg && (sg.collection || g.sagaName) ? sg : null;
    const pills = [h('span', { class: 'pill gd-state' + (F.isInstalled(g) ? ' on' : '') }, F.isInstalled(g) ? 'Installé' : 'À installer')]
      .concat(launchers.map(l => h('span', { class: 'pill', 'data-notr': '' }, h('span', { class: 'dot', style: 'background:' + dotColor(l) }), l)));
    if (F.updateAvailable(g)) pills.push(h('span', { class: 'pill update', id: 'badge-update', title: g.sources.some(x => x.omniInstalled && x.updateAvailable) ? 'Une nouvelle version de ce jeu est disponible.' : 'Steam a une nouvelle version de ce jeu : elle se télécharge depuis Steam (détecté d\'après les fichiers de Steam sur ce PC).' }, 'Mise à jour disponible'));
    if (F.isFamily(g)) pills.push(h('span', { class: 'pill family', id: 'badge-family', title: 'Jeu partagé par la bibliothèque familiale Steam : tu y joues sans le posséder.' }, familyLabel(g)));
    if (sagaShown) pills.push(h('span', { class: 'pill saga', id: 'badge-saga', title: sagaShown.source === 'manuel' ? 'Saga choisie par toi.' : 'Saga reconnue automatiquement (modifiable dans « Modifier »).' }, 'Saga : ' + sagaShown.name + (sagaShown.collection ? ' · ' + sagaShown.position + ' / ' + sagaShown.of : '')));

    // Le menu « ⋯ »
    const item = (id, label, run, danger) => h('button', { type: 'button', role: 'menuitem', class: 'gd-item' + (danger ? ' danger' : ''), id, onclick: () => { show(false); run(); } }, label);
    const remove = async () => {
      const ok = await confirmModal('Retirer ce jeu de la bibliothèque ?', '« ' + g.title + ' » disparaît d’Omni. Le jeu n\'est pas désinstallé de ton ordinateur et reste dans ton launcher.', 'Retirer', true);
      if (!ok) return;
      await call('removeGame', g.id);
      await refresh();
      showView('library', { silent: true });
      toast('« ' + g.title + ' » retiré de la bibliothèque.');
    };
    const moreBtn = h('button', { type: 'button', class: 'btn gd-square', id: 'btn-more', 'aria-label': 'Autres actions', title: 'Autres actions', 'aria-haspopup': 'true', 'aria-expanded': 'false', onclick: () => show(menu.hidden) }, icon('dots', 22));
    const menu = h('div', { class: 'gd-menu', id: 'gd-menu', role: 'menu', hidden: true },
      storeIdx >= 0 ? item('btn-store', 'Ouvrir la page boutique', () => openStorePage(g, storeIdx)) : null,
      item('btn-edit', 'Modifier les infos', () => openEditModal(g)),
      window.OmniExtras ? item('btn-cover', 'Changer la jaquette…', () => window.OmniExtras.changeCover(g, false)) : null,
      window.OmniExtras && g.customCover ? item('btn-cover-reset', 'Jaquette d\'origine', () => window.OmniExtras.changeCover(g, true)) : null,
      installed ? item('btn-shortcut', 'Raccourci sur le Bureau', async () => { const r = await call('createShortcut', g.id, choice && choice.mode === 'play' ? choice.index : 0); toast(r.message, !r.ok); }) : null,
      installed ? item('btn-shortcut-more', 'Autres raccourcis', () => shortcutModal(g, choice && choice.mode === 'play' ? choice.index : 0)) : null,
      item('btn-cats', 'Mes catégories', () => openCatPop(g, moreBtn)),
      item('btn-delete', 'Retirer de la bibliothèque', remove, true));
    const wrap = h('div', { class: 'gd-more' }, moreBtn, menu);
    function show(on) {
      menu.hidden = !on;
      moreBtn.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on) { const first = menu.querySelector('button'); if (first) first.focus({ preventScroll: true }); }
    }
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); show(false); moreBtn.focus(); } });
    wrap.addEventListener('focusout', e => { if (!wrap.contains(e.relatedTarget)) show(false); });

    // Les quatre chiffres
    const tile = (k, v, id) => h('div', { class: 'gd-stat' }, h('div', { class: 'k', id: id ? id + '-k' : null }, k), h('div', Object.assign({ class: 'v' }, id ? { id } : {}), v));
    const ach = achState(g).withAch.reduce((t, s) => ({ u: t.u + (Number(s.achievements.unlocked) || 0), t: t.t + s.achievements.total }), { u: 0, t: 0 });
    const stats = h('div', { class: 'gd-stats' },
      tile('Temps de jeu', total > 0 ? fmtHours(total) : 'Jamais joué'),
      tile('Dernière partie', F.lastPlayedAt(g) ? ago(F.lastPlayedAt(g)) : '—'),
      ach.t ? tile('Succès', I18N.t('{n} sur {t}', { n: ach.u, t: ach.t })) : null,
      tile(F.isInstalled(g) ? 'Taille sur le disque' : 'Espace requis', '…', 'gd-size'));
    // La taille déjà connue (lue à la synchronisation ou calculée il y a moins de 10 minutes) ; sinon le programme la calcule.
    const known = gameSizeBytes(g), cached = MD.size.get(g.id);
    const sizeNow = known !== null ? fmtDisk(known) : (cached && Date.now() - cached.at < 600000 ? cached.text : '');
    if (sizeNow) stats.querySelector('#gd-size').textContent = sizeNow;
    else call('installSize', g.id).then(r => {
      const ok = !!(r && r.ok && !r.none && Number.isFinite(r.bytes));
      const text = ok ? (r.partial ? '≥\u00A0' : '') + fmtDisk(r.bytes) : '—';
      MD.size.set(g.id, ok ? { at: Date.now(), text, title: '' } : { at: Date.now() - 570000, text, title: '' });
      const el = $('#gd-size');
      if (el && S.detailId === g.id) el.textContent = text;
    }).catch(() => { const el = $('#gd-size'); if (el) el.textContent = '—'; });

    main.appendChild(h('div', { class: 'gd', id: 'gd' },
      h('button', { type: 'button', class: 'back', id: 'btn-back', onclick: () => showView(S.detailFrom || 'library') }, icon('back', 18), backLabel),
      h('section', { class: 'gd-top' },
        coverNode(g, 'gd-cover', true),
        h('div', { class: 'gd-info' },
          h('div', { class: 'pills' }, pills),
          h('h1', { class: 'display', id: 'game-title', 'data-notr': '' }, g.title),
          [(g.developers || []).join(', '), g.releaseDate, (g.genres || []).join(', ')].some(Boolean)
            ? h('p', { class: 'sub', 'data-notr': '' }, [(g.developers || []).join(', '), g.releaseDate, (g.genres || []).join(', ')].filter(Boolean).join(' · ')) : null,
          h('div', { class: 'gd-acts' },
            choice
              ? h('button', { type: 'button', class: 'btn primary gd-play', id: 'btn-play', onclick: () => doLaunch(g, choice.index, choice.mode) }, icon(choice.mode === 'install' ? 'down' : 'play', 18), choice.label)
              : h('button', { type: 'button', class: 'btn gd-play', id: 'btn-unset', title: 'Choisir le fichier à lancer (« Modifier les infos »)', onclick: () => openEditModal(g) }, 'Lancement non configuré'),
            h('button', {
              type: 'button', class: 'btn gd-square' + (g.favorite ? ' soft-on' : ''), id: 'btn-fav', 'aria-pressed': g.favorite ? 'true' : 'false',
              'aria-label': g.favorite ? 'Dans mes favoris' : 'Ajouter aux favoris', title: g.favorite ? 'Dans mes favoris' : 'Ajouter aux favoris',
              onclick: async () => { await call('updateGame', g.id, { favorite: !g.favorite }); await refresh(); }
            }, icon('star', 22)),
            wrap),
          stats,
          window.OmniExtras ? window.OmniExtras.statusRow(g) : null))));

    // Les onglets
    const about = h('div', { class: 'panel about' }, h('h2', { class: 'display' }, 'À propos'),
      h('p', null, g.description || 'Pas de description pour l\'instant. Elle sera récupérée depuis Steam après une synchronisation, ou tu peux l\'écrire toi-même (« Modifier les infos »).'));
    const row = (k, v, id) => h('div', { class: 'gd-row' }, h('div', { class: 'k' }, k), h('div', Object.assign({ class: 'v', 'data-notr': '' }, id ? { id } : {}), v || '—'));
    const dayFr = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
    const owner = ownerRow(g, people, ownerId, ownerName);
    const info = h('div', { class: 'panel', id: 'info-panel' }, h('h2', { class: 'display' }, 'Informations'),
      row('Plateformes', launchers.join(', ')),
      row('Développeur', (g.developers || []).join(', ')), row('Éditeur', (g.publishers || []).join(', ')),
      row('Sortie', g.releaseDate),
      row('Genres', (g.genres || []).join(', ')),
      row('Catégories', F.categoriesOf(g).join(', ')),
      row('Acheté le', dayFr(g.purchasedAt), 'meta-purchased'),
      row('Ajouté le', dayFr(F.acquiredOf(g)), 'meta-added'),
      owner,
      sagaShown ? row('Saga', sagaShown.name + (sagaShown.collection ? ' (' + sagaShown.position + ' sur ' + sagaShown.of + ')' : '')) : null);
    const times = h('div', { class: 'panel' },
      h('h2', { class: 'display' }, 'Temps de jeu'),
      h('div', { class: 'bigtime display' }, fmtHours(total)),
      total > 0 ? h('div', { class: 'bar', role: 'img', 'aria-label': 'Répartition du temps de jeu par launcher' },
        g.sources.filter(s => F.sourceHours(s) > 0).map(s => h('div', { style: 'width:' + (F.sourceHours(s) / total * 100).toFixed(1) + '%;background:' + dotColor(s.launcher) }))) : null,
      h('div', { class: 'legend' }, g.sources.map(s => h('span', null, s.launcher + ' · ' + fmtHours(F.sourceHours(s))))),
      h('div', { class: 'status-line' }, F.lastPlayedAt(g) ? 'Dernière partie : ' + ago(F.lastPlayedAt(g)) : 'Pas encore joué.'));
    const dlc = dlcPanel(g);
    const shots = h('div', { class: 'panel', id: 'gd-shots' }, h('p', { class: 'note' }, 'Chargement…'));
    let shotsAsked = false;
    const loadShots = async () => {
      if (shotsAsked) return;
      shotsAsked = true;
      let r = null;
      try { r = await call('capturesList', 0, g.title); } catch (e) { r = null; }
      const items = (r && r.items) || [];
      shots.replaceChildren(h('h2', { class: 'display' }, 'Captures d\'écran'),
        items.length ? h('div', { class: 'fy-shots' }, items.map(c => h('figure', { class: 'fy-shot' },
          h('button', { type: 'button', class: 'fy-thumb', 'aria-label': I18N.t('Ouvrir la capture de {g}', { g: c.game }), onclick: () => call('captureOpen', c.id) },
            c.thumb ? h('img', { src: c.thumb, alt: '', loading: 'lazy' }) : h('span', null, '?')))))
          : h('p', { class: 'note' }, 'Aucune capture de ce jeu pour le moment (touche F12 dans Steam, ou la barre de jeu Windows).'));
    };
    const launch = window.OmniExtras ? window.OmniExtras.launchPanel(g) : null;
    const panels = {
      apercu: h('div', { class: 'gd-cols' },
        h('div', { class: 'gd-main' }, about,
          launchers.length > 1 ? h('div', { class: 'dup-banner' }, 'Doublon détecté · présent sur ' + launchers.length + ' launchers') : null,
          h('div', { class: 'sources' }, g.sources.map((src, i) => sourceRow(g, src, i))),
          userCatsRow(g),
          window.OmniExtras ? window.OmniExtras.detailMain(g) : null,
          g.notes ? h('div', { class: 'panel' }, h('h2', { class: 'display' }, 'Mes notes'), h('p', { class: 'note gd-notes' }, g.notes)) : null),
        h('div', { class: 'gd-side' }, info, launch, steamLinkPanel(g))),
      activite: h('div', { class: 'gd-cols' },
        h('div', { class: 'gd-main' }, achievementsPanel(g) || h('div', { class: 'panel' }, h('p', { class: 'note' }, 'Aucun succès connu pour ce jeu.'))),
        h('div', { class: 'gd-side' }, times)),
      dlc: dlc ? h('div', { class: 'gd-main' }, dlc) : null,
      captures: h('div', { class: 'gd-main' }, shots)
    };
    const TABS = [['apercu', 'Aperçu'], ['activite', 'Activité'], ['dlc', 'DLC'], ['captures', 'Captures']].filter(([id]) => panels[id]);
    if (!S.gameTab || S.gameTab.id !== g.id || !panels[S.gameTab.tab]) S.gameTab = { id: g.id, tab: 'apercu' };
    const bar = h('div', { class: 'seg gd-tabs', role: 'tablist', 'aria-label': 'Rubriques de la fiche' }, TABS.map(([id, label]) =>
      h('button', { type: 'button', class: 'seg-btn', role: 'tab', id: 'gd-tab-' + id, 'data-tab': id, onclick: () => { S.gameTab.tab = id; paintTab(); } }, label)));
    function paintTab() {
      for (const [id] of TABS) panels[id].hidden = id !== S.gameTab.tab;
      bar.querySelectorAll('button').forEach(b => {
        const on = b.dataset.tab === S.gameTab.tab;
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (S.gameTab.tab === 'captures') loadShots();
    }
    $('#gd').append(bar, ...TABS.map(([id]) => panels[id]));
    paintTab();
  }

  // Fiche Steam du jeu : les infos (image, genres, modes) d'un jeu qui ne vient pas de Steam sont cherchées dans la boutique Steam
  // (la même source que SteamDB, sans l'aspirer). Quand le nom diffère trop, on colle ici le numéro ou le lien SteamDB / Steam du jeu.
  function steamLinkPanel(g) {
    const fromSteam = g.sources.some(steamId);
    const linked = fromSteam ? String((g.sources.find(steamId) || {}).externalId || '') : String((g.meta && g.meta.matchedSteamId) || '');
    const input = h('input', { id: 'steam-link', class: 'input', value: fromSteam ? '' : linked, placeholder: 'Numéro (39210) ou lien SteamDB / Steam', autocomplete: 'off', 'aria-label': 'Fiche Steam du jeu' });
    const apply = async () => {
      btn.disabled = true;
      const r = await call('linkSteamApp', g.id, input.value);
      btn.disabled = false;
      toast(r.message || (r.ok ? 'Fait.' : 'Impossible.'), !r.ok);
      if (r.ok) await refresh();
    };
    const btn = h('button', { type: 'button', class: 'btn', id: 'steam-link-apply', onclick: apply }, linked ? 'Mettre à jour' : 'Lier');
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    return h('div', { class: 'panel', id: 'steam-panel' },
      h('h2', { class: 'display' }, 'Fiche Steam'),
      h('div', { class: 'status-line', id: 'steam-status' }, linked ? 'Numéro Steam : ' + linked + (fromSteam ? ' (ce jeu vient de Steam)' : '') : 'Pas encore reliée : la recherche automatique n\'a rien trouvé de sûr (ou n\'a pas encore tourné).'),
      fromSteam ? null : h('div', { class: 'input-row' }, input, btn),
      fromSteam ? null : h('div', { class: 'hint note' }, 'Image, genres, modes de jeu et description viennent de cette fiche. Tes sources et tes modifications ne bougent pas. Champ vide + « Mettre à jour » : retire le lien.'),
      linked ? h('button', {
        type: 'button', class: 'btn', id: 'btn-steamdb',
        onclick: async () => { const r = await call('openSteamDb', g.id); if (!r.ok) toast(r.message, true); }
      }, 'Voir sur SteamDB') : null);
  }

  // Succès, affichés d'office dans la fiche. Steam : chargés tout seuls à l'ouverture (puis relus si plus vieux que 30 minutes), avec la liste détaillée
  // (obtenus / non obtenus, comme dans Steam). les autres launchers : nombres repris tels quels s'ils existent déjà dans la bibliothèque.
  const ACH_DAY = 24 * 3600 * 1000;
  const ACH_FRESH = 30 * 60 * 1000;   // 0.37 : relus si plus vieux que 30 minutes (avant : 24 h) à l'ouverture de la fiche

  // quiet : pour la fiche rapide de la Bibliothèque — on relit l'état sans redessiner toute la liste, puis on redessine seulement la fiche de droite.
  async function loadSteamAchievements(gameId, idx, manual, quiet) {
    const key = gameId + ':' + idx;
    if (S.ach[key] && S.ach[key].state === 'loading') return;
    S.ach[key] = { state: 'loading' };
    if (manual) { rerenderAch(gameId); mdRepaintIf(gameId); }
    let r;
    try { r = await call('loadAchievements', gameId, idx); } catch (e) { r = { ok: false, message: 'Succès indisponibles.' }; }
    // 1.1.3 : on note la lecture. Sans cela, quand Omni garde l'ancien relevé (plus complet), la fiche relisait Steam et se redessinait sans fin.
    if (r && (r.ok || r.none)) S.ach[key] = { state: 'done', at: Date.now(), lang: S.settings.lang };
    else S.ach[key] = { state: 'failed', message: (r && r.message) || 'Succès indisponibles.' };
    if (quiet && S.view === 'library') { applyState(await call('getState')); mdRepaintIf(gameId); return; }
    await refresh();
  }

  function rerenderAch(gameId) {
    if (S.view !== 'game' || S.detailId !== gameId) return;
    const old = $('#ach-panel');
    const g = S.games.find(x => x.id === gameId);
    const fresh = g ? achievementsPanel(g, true) : null;
    if (old && fresh) old.replaceWith(fresh);
  }

  // « Comment le débloquer » : pour un succès pas encore obtenu, la description (qui dit comment l'obtenir) est floue tant qu'on n'a pas
  // cliqué dessus (spoiler). Un vrai bouton, donc aussi utilisable à la manette (A / Entrée / Espace).
  function spoilerTip(text) {
    const hint = h('span', { class: 'ach-hint', 'aria-hidden': 'true' }, 'Comment le débloquer ? (spoiler)');
    const desc = h('span', { class: 'ach-desc' }, text);
    const b = h('button', { type: 'button', class: 'ach-tip', 'aria-expanded': 'false', 'aria-label': 'Astuce masquée : appuyer pour voir comment débloquer ce succès' }, desc, hint);
    const set = (on) => {
      b.classList.toggle('revealed', on);
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on) b.removeAttribute('aria-label'); else b.setAttribute('aria-label', 'Astuce masquée : appuyer pour voir comment débloquer ce succès');
    };
    b.addEventListener('click', () => set(!b.classList.contains('revealed')));
    b._set = set;
    return b;
  }

  function achievementItem(x) {
    const when = x.done && x.at ? new Date(x.at * 1000).toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    let desc;
    if (x.done) desc = h('div', { class: 'ach-desc' }, x.desc || '');
    else if (x.desc) desc = spoilerTip(x.desc);
    else desc = h('div', { class: 'ach-desc' }, 'Succès caché : Steam n\'en donne pas la description tant qu\'il n\'est pas obtenu.');
    return h('li', { class: 'ach-item' + (x.done ? ' on' : ''), 'data-done': x.done ? '1' : '0' },
      x.icon ? h('img', { src: x.icon, alt: '', width: 48, height: 48, loading: 'lazy', onerror: (e) => e.target.replaceWith(h('span', { class: 'ach-ph', 'aria-hidden': 'true' })) }) : h('span', { class: 'ach-ph', 'aria-hidden': 'true' }),
      h('div', { class: 'ach-txt' },
        h('div', { class: 'ach-name' }, x.name),
        desc,
        when ? h('div', { class: 'ach-when' }, 'Obtenu le ' + when) : null));
  }

  function achievementList(a) {
    const done = a.list.filter(x => x.done);
    const todo = a.list.filter(x => !x.done);
    const todoUl = todo.length ? h('ul', { class: 'ach-list', id: 'ach-todo' }, todo.map(achievementItem)) : null;
    let all = false;
    const toggle = h('button', { type: 'button', class: 'btn small', id: 'ach-reveal-all' }, 'Tout révéler');
    toggle.addEventListener('click', () => {
      all = !all;
      todoUl.querySelectorAll('.ach-tip').forEach(b => b._set(all));
      toggle.textContent = all ? 'Tout masquer' : 'Tout révéler';
    });
    const hasTips = todo.some(x => x.desc);
    return h('div', { class: 'ach-lists' },
      done.length ? h('h3', { class: 'ach-h' }, 'Obtenus (' + done.length + ')') : null,
      done.length ? h('ul', { class: 'ach-list', id: 'ach-done' }, done.map(achievementItem)) : null,
      todo.length ? h('div', { class: 'ach-head' }, h('h3', { class: 'ach-h' }, 'Non obtenus (' + todo.length + ')'), hasTips ? toggle : null) : null,
      todoUl,
      a.list.length < a.total ? h('div', { class: 'status-line' }, 'Liste limitée aux ' + a.list.length + ' premiers succès sur ' + a.total + '.') : null);
  }

  // État des succès d'un jeu (partagé avec la fiche du mode console) : sources qui en ont, chargement Steam en cours / échoué, données à rafraîchir.
  function achState(g) {
    const steamIdx = g.sources.findIndex(s => s.launcher === 'Steam' && /^\d+$/.test(String(s.externalId || '')));
    const steamSrc = steamIdx >= 0 ? g.sources[steamIdx] : null;
    const sa = steamSrc && steamSrc.achievements;
    const age = sa && sa.fetchedAt ? Date.now() - sa.fetchedAt : Infinity;
    const noneMark = !!(sa && sa.total === 0 && age < 7 * ACH_DAY);          // vérifié : ce jeu n'a pas de succès
    const stale = !!steamSrc && !noneMark && !(sa && sa.total > 0 && age < ACH_FRESH && sa.lang === (S.settings.lang && S.settings.lang !== 'fr' ? 'en' : 'fr') && !sa.countOnly);   // sans la marque « fr » : lus avant la 0.24, peut-être en anglais ; « countOnly » (0.38.2) : seuls les nombres sont connus, la liste est lue à l'ouverture de la fiche
    const key = g.id + ':' + steamIdx;
    let st = S.ach[key];
    if (st && st.state === 'done' && (Date.now() - st.at > ACH_FRESH || st.lang !== S.settings.lang)) st = undefined;
    const withAch = g.sources.filter(s => s.achievements && s.achievements.total > 0);
    const loading = !!steamSrc && stale && (!st || st.state === 'loading');
    return { steamIdx, steamSrc, noneMark, stale, key, st, withAch, loading };
  }

  function achievementsPanel(g, noAuto) {
    const { steamIdx, steamSrc, noneMark, stale, st, withAch, loading } = achState(g);
    if (stale && !st && !noAuto && !S.console) setTimeout(() => loadSteamAchievements(g.id, steamIdx, false), 0);
    if (!withAch.length && (noneMark || !steamSrc)) return null;
    const blocks = withAch.map(s => {
      const a = s.achievements;
      const pct = Math.round(a.unlocked / a.total * 100);
      return h('div', { class: 'ach-row', 'data-ach': s.launcher },
        h('div', { class: 'ach-line' }, h('span', null, a.unlocked >= a.total ? goldTrophy(18, 'gold-inline') : null, withAch.length > 1 || !a.list ? s.launcher : 'Progression'), h('span', { class: 'ach-count' }, a.unlocked + ' / ' + a.total + ' (' + pct + ' %)')),
        h('div', { class: 'bar', role: 'img', 'aria-label': 'Succès ' + s.launcher + ' : ' + pct + ' %' }, h('div', { style: 'width:' + pct + '%;background:' + dotColor(s.launcher) })),
        a.totalScore ? h('div', { class: 'status-line' }, 'Gamerscore ' + a.score + ' / ' + a.totalScore) : null,
        a.list && a.list.length ? achievementList(a) : null);
    });
    let note = null;
    if (!withAch.length && loading) note = h('div', { class: 'status-line', id: 'ach-state', 'aria-live': 'polite' }, 'Chargement des succès depuis Steam…');
    else if (!withAch.length && st && st.state === 'failed') note = h('div', { class: 'status-line', id: 'ach-state', 'aria-live': 'polite' }, st.message);
    const more = steamSrc && !noneMark && !(loading && !withAch.length) && (st && st.state === 'failed' || withAch.some(s => s.launcher === 'Steam'))
      ? h('div', { class: 'row' }, h('button', {
        type: 'button', class: 'link-btn', id: 'btn-ach-load', disabled: !!(st && st.state === 'loading'),
        onclick: (e) => { e.currentTarget.disabled = true; loadSteamAchievements(g.id, steamIdx, true); }
      }, st && st.state === 'failed' && !withAch.length ? 'Réessayer' : 'Actualiser les succès'))
      : null;
    const steamA = steamSrc && steamSrc.achievements;
    const when = steamA && steamA.total > 0 && steamA.fetchedAt ? ago(new Date(steamA.fetchedAt).toISOString()) : null;
    const stamp = when ? h('div', { class: 'status-line', id: 'ach-when' }, 'Succès Steam relus ' + when + '.') : null;
    return h('div', { class: 'panel', id: 'ach-panel' }, h('h2', { class: 'display' }, 'Succès'), note, blocks, st && st.state === 'failed' && withAch.length ? h('div', { class: 'status-line' }, 'Mise à jour impossible : ' + st.message) : stamp, more);
  }

  // 0.40.3 : d'où vient l'information « installé » (mêmes codes que core/detectreport.js).
  const DETECT_WHY = {
    'steam-manifest': 'fiche de Steam', 'epic-item': 'fiche du launcher Epic', 'epic-item-ignored': 'fiche du launcher Epic', 'epic-dat': 'liste LauncherInstalled.dat',
    'epic-jsonl': 'nouveau launcher Epic', 'legendary': 'Legendary', 'launcher-scan': 'lecture du launcher', 'disk-search': 'recherche sur les disques',
    'heroic': 'Heroic', 'lutris': 'Lutris', 'faugus': 'Faugus Launcher', 'manual': 'fichier indiqué à la main', 'steam-linux': 'fiche de Steam'
  };

  // 2.1.5 : sauvegardes en ligne des jeux Epic et GOG téléchargés par Omni (core/cloudsaves.js). Rien ne bouge sans un choix dans cette fenêtre.
  const hasCloudSaves = (src) => !!src.installed && ((src.launcher === 'Epic' && !!src.legendaryApp) || (src.launcher === 'GOG' && !!src.omniInstalled && src.os !== 'linux'));
  const cloudIndex = (g) => g.sources.findIndex(hasCloudSaves);

  function cloudSide(title, info, newest, id) {
    const when = info.latest ? new Date(info.latest).toLocaleString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    return h('div', { class: 'cloud-side' + (newest ? ' newest' : ''), id },
      h('div', { class: 'k' }, title, newest ? h('span', { class: 'pill' }, 'La plus récente') : null),
      info.files
        ? h('div', null, h('div', { class: 'v' }, when), h('div', { class: 'status-line' }, info.files > 1 ? I18N.t('{n} fichiers', { n: info.files }) : I18N.t('1 fichier'), ' · ', fmtSize(info.bytes)))
        : h('div', { class: 'v' }, 'Aucune sauvegarde'));
  }

  // Une fenêtre d'attente : « alive » passe à faux si elle est fermée (la réponse n'ouvre alors rien par-dessus).
  function cloudWait(title, text) {
    const state = { alive: true };
    const m = openModal({ title, body: h('p', { class: 'status-line', id: 'cloud-wait', 'aria-live': 'polite', style: 'margin:0' }, text), buttons: [], onClose: () => { state.alive = false; } });
    state.close = () => { const was = state.alive; m.close(); return was; };
    return state;
  }

  async function cloudSaveDialog(g, index, given) {
    const title = I18N.t('Sauvegardes de « {t} »', { t: g.title });
    let r = given;
    if (!r) {
      const wait = cloudWait(title, 'Je compare les deux sauvegardes, sans rien changer…');
      try { r = await call('cloudSaveCheck', g.id, index); } catch (e) { r = { ok: false, message: 'La vérification a échoué.' }; }
      if (!wait.close()) return;
    }
    if (!r || (!r.ok && !r.changed)) {
      openModal({ title, body: h('p', { id: 'cloud-error', style: 'margin:0;line-height:1.6;color:var(--text2)' }, (r && r.message) || 'La vérification a échoué.'), buttons: [{ label: 'Fermer' }] });
      return;
    }
    const st = r.state;
    const lead = st === 'none' ? 'Aucune sauvegarde pour ce jeu, ni sur ce PC ni en ligne.'
      : st === 'same' ? 'Les deux sauvegardes sont identiques : rien à faire.'
        : st === 'pc-only' ? 'Il n\'y a de sauvegarde que sur ce PC.'
          : st === 'cloud-only' ? 'Il n\'y a de sauvegarde qu\'en ligne.'
            : 'Les deux sauvegardes sont différentes. Laquelle veux-tu garder ?';
    const pcNewer = st === 'differ' && r.pc.latest > r.cloud.latest;
    const run = async (choice) => {
      const wait = cloudWait(title, choice === 'pc' ? 'Copie de secours, puis envoi en ligne. Ne lance pas le jeu pendant ce temps…' : 'Copie de secours, puis récupération sur ce PC. Ne lance pas le jeu pendant ce temps…');
      let done;
      try { done = await call('cloudSaveApply', g.id, index, choice, r.token); } catch (e) { done = { ok: false, message: 'L\'opération a échoué.' }; }
      const shown = wait.close();
      if (done && done.changed) { if (shown) { toast(done.message, true); cloudSaveDialog(g, index, done); } return; }
      if (!shown) { toast(done && done.message, !(done && done.ok)); return; }
      openModal({
        title,
        body: h('div', { id: 'cloud-result' },
          h('p', { style: 'margin:0;line-height:1.6' }, (done && done.message) || 'L\'opération a échoué.'),
          ((done && done.notes) || []).map(t => h('p', { class: 'status-line', style: 'margin:8px 0 0' }, t))),
        buttons: [
          done && done.backup ? { label: 'Ouvrir les copies de secours', id: 'cloud-open', onClick: () => { call('cloudSaveFolder'); return true; } } : null,
          { label: 'Fermer', primary: true }
        ]
      });
    };
    const both = st === 'differ';
    const canSend = st === 'differ' || st === 'pc-only';
    const canGet = st === 'differ' || st === 'cloud-only';
    openModal({
      title,
      body: h('div', { id: 'cloud-compare' },
        h('p', { style: 'margin:0 0 14px;line-height:1.6' }, lead),
        st === 'none' ? null : h('div', { class: 'cloud-sides' },
          cloudSide('Sur ce PC', r.pc, pcNewer, 'cloud-pc'),
          cloudSide('En ligne', r.cloud, both && !pcNewer && r.cloud.latest > r.pc.latest, 'cloud-online')),
        canSend || canGet ? h('p', { class: 'status-line', style: 'margin:14px 0 0' }, 'Avant de toucher à quoi que ce soit, Omni garde une copie des deux versions.') : null),
      buttons: [
        { label: canSend || canGet ? 'Ne rien changer' : 'Fermer', id: 'cloud-cancel' },
        canSend ? { label: both ? 'Garder celle de ce PC' : 'Envoyer en ligne', id: 'cloud-send', onClick: () => { setTimeout(() => run('pc'), 0); } } : null,
        canGet ? { label: both ? 'Garder celle en ligne' : 'Récupérer sur ce PC', id: 'cloud-get', onClick: () => { setTimeout(() => run('cloud'), 0); } } : null
      ]
    });
    const cancel = document.getElementById('cloud-cancel');
    if (cancel) cancel.focus();
  }

  // 2.1.7 (demandé) : au lancement, les deux parties sont différentes : laquelle utiliser ? Rend { choice, remember }, ou null (annulé).
  function saveChoiceDialog(g, info) {
    return new Promise(resolve => {
      let answer = null, modal = null;
      clear($('#toast'));   // « Omni regarde tes sauvegardes… » n'a plus lieu d'être
      const newest = info.cloud.latest > info.pc.latest ? 'cloud' : 'pc';
      let pick = info.remembered || newest;
      const keep = h('input', { id: 'save-keep', type: 'checkbox', checked: !!info.remembered, onchange: () => { if (S.console && hooks.glyphs) hooks.glyphs(); } });
      const label = () => (pick === 'cloud' ? 'Jouer avec la partie en ligne' : 'Jouer avec celle de ce PC');
      const play = () => { answer = { choice: pick, remember: keep.checked }; modal.close(); };
      const cards = [['cloud', 'En ligne', info.cloud], ['pc', 'Sur ce PC', info.pc]].map(([id, title, side]) => {
        const card = cloudSide(title, side, newest === id && info.cloud.latest !== info.pc.latest, 'save-' + id);
        const button = h('button', { type: 'button', class: card.className + ' save-pick', id: card.id, 'data-save': id, 'aria-pressed': pick === id ? 'true' : 'false' }, Array.from(card.childNodes));
        button.addEventListener('click', () => {
          pick = id;
          if (S.console) { play(); return; }   // à la manette, A joue tout de suite avec la partie choisie
          for (const b of cards) b.setAttribute('aria-pressed', b.dataset.save === id ? 'true' : 'false');
          const main = document.getElementById('save-play');
          if (main) main.textContent = I18N.t(label());
        });
        return button;
      });
      modal = openModal({
        title: 'Quelle sauvegarde utiliser ?',
        body: h('div', { id: 'save-choose' },
          h('p', { style: 'margin:0 0 14px;line-height:1.6' }, I18N.t('« {t} » : les deux parties sont différentes.', { t: g.title })),
          info.unsent ? h('p', { class: 'status-line', id: 'save-unsent', style: 'margin:0 0 14px' }, 'La dernière partie jouée sur ce PC n\'a peut-être pas été envoyée en ligne.') : null,
          h('div', { class: 'cloud-sides' }, cards),
          h('label', { class: 'check', style: 'margin-top:14px' }, keep, h('span', null, 'Retenir mon choix pour ce jeu')),
          h('p', { class: 'status-line', style: 'margin:10px 0 0' }, 'Avant de toucher à quoi que ce soit, Omni garde une copie des deux versions.')),
        buttons: [
          { label: 'Annuler', id: 'save-cancel' },
          { label: label(), id: 'save-play', primary: true, onClick: () => { answer = { choice: pick, remember: keep.checked }; } }
        ],
        onClose: () => resolve(answer)
      });
      requestAnimationFrame(() => { const b = document.getElementById('save-' + pick); if (b) b.focus(); });
    });
  }

  // La fenêtre de choix puis le lancement, tant que les sauvegardes changent entre-temps.
  async function answerSaveChoice(g, info, mode) {
    let r = { ok: false, saveChoice: info };
    while (r.saveChoice) {
      const ask = r.saveChoice;
      if (hooks.launchCover) hooks.launchCover(null);
      const answer = await saveChoiceDialog(g, ask);
      if (!answer) return { ok: false, message: '' };
      if (hooks.launchCover && S.console) hooks.launchCover(g);
      if (answer.choice === 'cloud') toast('Copie de secours, puis récupération sur ce PC. Le jeu démarre juste après…');
      r = await call('launch', g.id, ask.index, mode, Object.assign({ token: ask.token }, answer));
    }
    return r;
  }

  // Sur la fiche : ce qu'Omni fait au lancement quand les deux parties sont différentes.
  function saveSetting(g, src, i) {
    return h('div', { class: 'src-save' },
      h('span', { class: 'status-line' }, 'Au lancement, si les deux parties sont différentes'),
      segmented('save-choice-' + i, [['', 'Me demander'], ['cloud', 'Toujours en ligne'], ['pc', 'Toujours ce PC']], src.saveChoice || '', async (v) => {
        const r = await call('setSaveChoice', g.id, i, v);
        if (!r.ok) toast(r.message, true);
        else src.saveChoice = v;
      }, I18N.t('Au lancement, si les deux parties sont différentes')));
  }

  function sourceRow(g, src, i) {
    const status = [F.sourceHours(src) > 0 ? fmtHours(F.sourceHours(src)) + ' de jeu' : 'Jamais joué', src.installed ? (src.installedManual ? 'Installé (chemin indiqué à la main)' : 'Installé') : 'Non installé'].join(' · ')
      + (src.installed && src.detectedBy && DETECT_WHY[src.detectedBy] ? ' · Détection : ' + DETECT_WHY[src.detectedBy] : '');
    return h('div', { class: 'source' },
      h('span', { class: 'dot', style: 'background:' + dotColor(src.launcher) }),
      h('span', { class: 'nm' }, src.launcher),
      h('span', { class: 'st' }, status),
      canLaunch(src) ? h('button', { type: 'button', class: 'btn small', onclick: () => doLaunch(g, i, 'play') }, 'Lancer') : null,
      canInstall(src) ? h('button', { type: 'button', class: 'btn small', onclick: () => doLaunch(g, i, 'install') }, 'Installer') : null,
      src.installed && src.omniInstalled && src.updateAvailable ? h('button', { type: 'button', class: 'btn small primary src-update', onclick: () => startMaintain(g.id, i, 'update') }, 'Mettre à jour') : null,
      src.installed && src.omniInstalled ? h('button', { type: 'button', class: 'btn small src-verify', onclick: () => startMaintain(g.id, i, 'repair') }, 'Vérifier les fichiers') : null,
      hasCloudSaves(src) ? h('button', { type: 'button', class: 'btn small src-cloud', onclick: () => cloudSaveDialog(g, i) }, 'Sauvegarde en ligne') : null,
      canUninstall(src) ? h('button', { type: 'button', class: 'btn small', onclick: () => doUninstall(g, i) }, 'Désinstaller') : null,
      hasProtonChoice(src) ? h('button', { type: 'button', class: 'btn small src-proton', onclick: () => protonDialog(g, i) }, 'Proton') : null,
      h('button', {
        type: 'button', class: 'link-btn',
        onclick: async () => {
          const ok = await confirmModal('Retirer cette source ?', 'La ligne « ' + src.launcher + ' » est retirée de ce jeu. Rien n\'est désinstallé.', 'Retirer', true);
          if (!ok) return;
          await call('removeSource', g.id, i);
          await refresh();
        }
      }, 'Retirer'),
      hasCloudSaves(src) ? saveSetting(g, src, i) : null);
  }

  function field(label, control, hint, forId) {
    return h('div', { class: 'field' }, h('label', { for: forId }, label), control, hint ? h('div', { class: 'hint' }, hint) : null);
  }

  function openEditModal(g) {
    const inp = (id, value, ph) => h('input', { id, class: 'input', value: value || '', placeholder: ph || '', autocomplete: 'off' });
    const title = inp('e-title', g.title);
    const genres = inp('e-genres', (g.genres || []).join(', '));
    const cats = inp('e-cats', (g.categories || []).join(', '));
    const desc = h('textarea', { id: 'e-desc', class: 'textarea', value: g.description || '' });
    const notes = h('textarea', { id: 'e-notes', class: 'textarea', value: g.notes || '', placeholder: 'Pense-bête personnel…' });
    const devs = inp('e-devs', (g.developers || []).join(', '), 'Studio(s)');
    const pubs = inp('e-pubs', (g.publishers || []).join(', '));
    const release = inp('e-release', g.releaseDate || '', 'Par exemple : 12 mars 2026');
    const purchased = h('input', { id: 'e-purchased', class: 'input', type: 'date', value: g.purchasedAt || '' });
    const detected = F.sagaInfo(S.games, g);
    const saga = inp('e-saga', g.sagaName || '', detected && detected.collection && detected.source !== 'manuel' ? 'Reconnue : ' + detected.name : 'Par exemple : The Legend of Zelda');
    // 1.0 : « C'est un logiciel » : détecté d'après les genres ; ton choix prime. Remettre la valeur détectée efface ton choix.
    const softAuto = F.softwareByGenre(g);
    const softBox = switchCtl('e-software', F.isSoftware(g), null, 'C\'est un logiciel');
    const srcEls = g.sources.map((src, i) => {
      const hours = h('input', { id: 'e-hours-' + i, class: 'input', value: String(src.hours || 0), inputmode: 'decimal' });
      const exe = h('input', { id: 'e-exe-' + i, class: 'input', value: src.exe || '', placeholder: steamId(src) ? 'Géré par Steam (rien à indiquer)' : 'Chemin du fichier à lancer' });
      const args = h('input', { id: 'e-args-' + i, class: 'input', value: src.args || '', placeholder: 'Options de lancement (facultatif)' });
      const browse = h('button', {
        type: 'button', class: 'btn small', id: 'e-browse-' + i,
        onclick: async () => { const r = await call('pickExe'); if (r.ok) exe.value = r.path; }
      }, 'Parcourir…');
      // Provenance (Steam) : « Automatique » suit la détection ; les deux autres choix sont définitifs jusqu'à ce que tu repasses sur Automatique.
      const originVal = src.originManual ? (src.origin === 'family' ? 'family' : 'owned') : '';
      const origin = steamId(src) ? h('select', { id: 'e-origin-' + i, class: 'select' },
        h('option', { value: '' }, 'Automatique (' + (src.origin === 'family' ? 'Steam Famille' : 'jeu que tu possèdes') + ')'),
        h('option', { value: 'owned' }, 'Jeu que je possède'),
        h('option', { value: 'family' }, 'Steam Famille (prêté par un proche)')) : null;
      if (origin) origin.value = originVal;
      return { src, i, hours, exe, args, origin, originVal, node: h('div', { class: 'src-edit' },
        h('div', { style: 'font-weight:600;display:flex;align-items:center;gap:8px' }, h('span', { class: 'dot', style: 'background:' + dotColor(src.launcher) }), src.launcher),
        h('div', { class: 'field' }, h('label', { for: 'e-hours-' + i }, 'Heures de jeu'), hours),
        origin ? h('div', { class: 'field' }, h('label', { for: 'e-origin-' + i }, 'Provenance'), origin) : null,
        steamId(src) ? null : h('div', { class: 'field' }, h('label', { for: 'e-exe-' + i }, 'Fichier à lancer'), h('div', { class: 'input-row' }, exe, browse),
          src.installedManual ? h('div', { class: 'hint', id: 'e-manual-' + i }, 'Installé : chemin indiqué à la main. Pour revenir à « à installer », vide ce champ.')
            : (!src.installed ? h('div', { class: 'hint' }, 'Si tu indiques un fichier qui existe, le jeu passe à « installé » et se lance avec ce fichier.') : null)),
        steamId(src) ? null : h('div', { class: 'field' }, h('label', { for: 'e-args-' + i }, 'Options de lancement'), args)) };
    });
    openModal({
      title: 'Modifier les infos',
      body: [
        field('Nom du jeu', title, null, 'e-title'),
        field('Genres', genres, 'Sépare-les par des virgules.', 'e-genres'),
        field('Catégories', cats, 'Par exemple : Solo, Coop, En cours, À faire, Terminé.', 'e-cats'),
        field('Studio (développeur)', devs, 'Sépare-les par des virgules. Sert au filtre « Studio ».', 'e-devs'),
        field('Éditeur', pubs, null, 'e-pubs'),
        field('Date de sortie', release, 'Sert au tri par date de sortie.', 'e-release'),
        field('Acheté le', purchased, 'Facultatif. Vide = inconnu.', 'e-purchased'),
        field('Saga', saga, 'Facultatif. Omni reconnaît les sagas tout seul (d\'après le titre) et les range ensemble (Collections « Sagas », rangées par date de sortie). Écris un nom ici pour choisir toi-même, ou un tiret (-) pour ne classer ce jeu dans aucune saga.', 'e-saga'),
        field('C\'est un logiciel', softBox, 'Un outil ou un logiciel de création (pas un jeu). Il est alors rangé dans le filtre « Logiciel » et l\'onglet « Logiciel » du mode console. ' + (softAuto ? 'Détecté d\'après les genres du jeu : décoche si c\'est une erreur.' : 'Rien n\'a été détecté d\'après les genres : coche si c\'est un logiciel.'), 'e-software'),
        field('Description', desc, null, 'e-desc'),
        field('Mes notes', notes, null, 'e-notes'),
        srcEls.map(x => x.node)
      ],
      buttons: [
        { label: 'Annuler' },
        // Si tu as modifié des infos venues des boutiques (genres, description…), on peut revenir à l'original.
        Object.keys(g.user || {}).length ? {
          label: 'Rétablir les infos d\'origine', id: 'e-reset-meta',
          onClick: async () => {
            await call('updateGame', g.id, { reset: Object.keys(g.user) });
            await refresh();
            toast('Infos d\'origine rétablies (celles des boutiques).');
          }
        } : null,
        {
          label: 'Enregistrer', primary: true, id: 'e-save',
          onClick: async () => {
            const patch = {};
            const same = (a, text) => a.join(', ') === text.split(/[;,|]/).map(s => s.trim()).filter(Boolean).join(', ');
            if (title.value.trim() && title.value.trim() !== g.title) patch.title = title.value.trim();
            if (!same(g.genres || [], genres.value)) patch.genres = genres.value;
            if (!same(g.categories || [], cats.value)) patch.categories = cats.value;
            if (desc.value !== (g.description || '')) patch.description = desc.value;
            if (notes.value !== (g.notes || '')) patch.notes = notes.value;
            if (!same(g.developers || [], devs.value)) patch.developers = devs.value;
            if (!same(g.publishers || [], pubs.value)) patch.publishers = pubs.value;
            if (release.value.trim() !== (g.releaseDate || '')) patch.releaseDate = release.value.trim();
            if (purchased.value !== (g.purchasedAt || '')) patch.purchasedAt = purchased.value;
            if (saga.value.trim() !== (g.sagaName || '')) patch.sagaName = saga.value;
            { const now = $('#e-software').checked; const cur = F.isSoftware(g); if (now !== cur) patch.software = now === softAuto ? null : now; }
            if (Object.keys(patch).length) await call('updateGame', g.id, patch);
            for (const x of srcEls) {
              const sp = {};
              if (String(x.hours.value).trim() !== String(x.src.hours || 0)) sp.hours = x.hours.value;
              if (x.origin && x.origin.value !== x.originVal) sp.origin = x.origin.value;
              if (!steamId(x.src)) {
                if (x.exe.value.trim() !== (x.src.exe || '')) sp.exe = x.exe.value;
                if (x.args.value !== (x.src.args || '')) sp.args = x.args.value;
              }
              if (Object.keys(sp).length) await call('updateSource', g.id, x.i, sp);
            }
            await refresh();
            toast('Modifications enregistrées.');
          }
        }
      ]
    });
  }

  // ---------- Ajouter un jeu ----------

  function openAddModal(prefill) {
    const pre = prefill && typeof prefill.exe === 'string' ? prefill : {};   // (appelée aussi comme gestionnaire de clic : l'événement n'a pas de « exe »)
    const baseName = (path) => String(path || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    const title = h('input', { id: 'a-title', class: 'input', placeholder: 'Nom du jeu', autocomplete: 'off' });
    const launcher = h('select', { id: 'a-launcher', class: 'select' }, LAUNCHERS.map(l => h('option', { value: l }, l === 'Manuel' ? 'Autre / sans launcher' : l)));
    const exe = h('input', { id: 'a-exe', class: 'input', placeholder: 'Chemin du fichier à lancer' });
    const setExe = (path) => { exe.value = path; if (!title.value.trim()) title.value = baseName(path); };
    const browse = h('button', { type: 'button', class: 'btn small', id: 'a-browse', onclick: async () => {
      const r = await call('pickExe');
      if (r.ok) setExe(r.path);
    } }, 'Parcourir…');
    const hours = h('input', { id: 'a-hours', class: 'input', placeholder: '0', inputmode: 'decimal' });
    const genres = h('input', { id: 'a-genres', class: 'input', placeholder: 'Action, RPG…' });
    if (pre.exe) setExe(pre.exe);
    const m = openModal({
      title: 'Ajouter un jeu',
      body: [
        field('Fichier à lancer', h('div', { class: 'input-row' }, exe, browse), 'Le .exe du jeu (ou un raccourci .lnk) : clique sur « Parcourir… » ou glisse-le sur la fenêtre. Le nom se remplit tout seul.', 'a-exe'),
        field('Nom du jeu', title, null, 'a-title'),
        field('Où le possèdes-tu ?', launcher, 'Pour un jeu sans launcher (jeu indépendant, émulateur…), choisis « Autre ».', 'a-launcher'),
        h('div', { class: 'two' }, field('Heures de jeu', hours, null, 'a-hours'), field('Genres', genres, 'Sépare-les par des virgules.', 'a-genres')),
        h('button', { type: 'button', class: 'link-btn', style: 'align-self:flex-start', id: 'a-csv', onclick: () => { m.close(); importCsvFlow(); } }, 'Ou importer plusieurs jeux depuis un fichier JSON ou CSV…')
      ],
      buttons: [
        { label: 'Annuler' },
        {
          label: 'Ajouter', primary: true, id: 'a-save',
          onClick: async () => {
            const r = await call('addManual', { title: title.value, launcher: launcher.value, exe: exe.value, hours: hours.value, genres: genres.value });
            if (!r.ok) { toast(r.message, true); return true; }
            await refresh();
            toast(r.message);
            return false;
          }
        }
      ]
    });
    if (pre.exe) setTimeout(() => { const t = $('#a-title'); if (t) t.focus(); }, 0);
  }

  // Glisser un .exe (ou un raccourci) sur la fenêtre : la fenêtre « Ajouter un jeu » s'ouvre, déjà remplie. Mode bureau seulement.
  const DROP_EXT = /\.(exe|lnk|bat|cmd|sh|appimage)$/i;
  function setupDrop() {
    const hasFiles = (e) => !!(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0);
    const off = () => document.body.classList.remove('dropping');
    // Un jeu, une jaquette ou un lien ne se « prend » pas à la souris dans Omni (inutile, et cela déclenchait la zone de dépôt) :
    // le glisser-déposer qui part d'Omni est bloqué ; celui qui vient de l'extérieur (un .exe depuis l'Explorateur) ne passe pas par ici.
    // Exception : les vignettes des plateformes (page « Multimédia ») se rangent par glisser-déposer.
    window.addEventListener('dragstart', (e) => { if (!(e.target && e.target.matches && e.target.matches('.media-tile[draggable="true"]'))) e.preventDefault(); }, true);
    window.addEventListener('dragenter', (e) => { if (hasFiles(e) && !S.console) document.body.classList.add('dropping'); });
    window.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();   // sans cela, la page tenterait d'ouvrir le fichier
      e.dataTransfer.dropEffect = S.console ? 'none' : 'copy';
    });
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) off(); });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      off();
      if (S.console) return;
      const files = Array.prototype.slice.call(e.dataTransfer.files || []);
      if (!files.length) return;
      const path = String(window.api.pathForFile ? window.api.pathForFile(files[0]) : '');
      if (!path || !DROP_EXT.test(path)) { toast('Dépose le fichier .exe du jeu (ou son raccourci .lnk).', true); return; }
      if (files.length > 1) toast('Un seul jeu à la fois : j\'ai pris « ' + files[0].name + ' ».');
      const open = $('#a-exe');
      if (open) {   // la fenêtre « Ajouter un jeu » est déjà ouverte : on la remplit
        open.value = path;
        const t = $('#a-title');
        if (t && !t.value.trim()) t.value = path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
        return;
      }
      if ($('#modal-root .modal')) return;   // une autre fenêtre est ouverte : on n'y touche pas
      openAddModal({ exe: path });
    });
  }

  // ---------- Import CSV ----------

  async function importCsvFlow() {
    const p = await call('csvPick');
    if (p.canceled) return;
    if (!p.ok) { toast(p.message || 'Import impossible.', true); return; }
    const NONE = '';
    const sel = (id, headers, current, allowNone) => {
      const s = h('select', { id, class: 'select' },
        allowNone ? h('option', { value: NONE }, '— ne pas importer —') : null,
        headers.map(x => h('option', { value: x }, x)));
      if (!current && !allowNone) s.insertBefore(h('option', { value: '' }, '— choisis la colonne du nom —'), s.firstChild);
      s.value = current || '';
      return s;
    };
    const map = p.mapping || {};
    const fields = [['title', 'Nom du jeu', false], ['launcher', 'Launcher', true], ['hours', 'Temps de jeu', true], ['genres', 'Genres', true], ['categories', 'Catégories', true]];
    const selects = {};
    const rows = fields.map(([key, label, opt]) => {
      selects[key] = sel('m-' + key, p.headers, map[key], opt);
      return h('div', { class: 'map-row' }, h('label', { for: 'm-' + key, style: 'font-weight:600' }, label), selects[key]);
    });
    const unit = h('select', { id: 'm-unit', class: 'select' },
      h('option', { value: 'seconds' }, 'secondes (export Playnite)'), h('option', { value: 'minutes' }, 'minutes'), h('option', { value: 'hours' }, 'heures'));
    unit.value = p.playtimeUnit || 'seconds';
    const defLauncher = h('select', { id: 'm-default', class: 'select' }, LAUNCHERS.map(l => h('option', { value: l }, l === 'Manuel' ? 'Autre / sans launcher' : l)));
    const preferred = ['title', 'launcher', 'hours', 'genres'].map(k => map[k]).filter(Boolean);
    const cols = (preferred.length ? preferred : p.headers.slice(0, 5)).filter((c, i, a) => a.indexOf(c) === i);
    const sample = h('div', { class: 'sample-wrap' }, h('table', { class: 'sample' },
      h('thead', null, h('tr', null, cols.map(c => h('th', null, c)))),
      h('tbody', null, p.sample.map(r => h('tr', null, cols.map(c => h('td', null, r[c] || '')))))));
    openModal({
      title: 'Importer un fichier ' + p.format,
      body: [
        h('p', { style: 'margin:0;color:var(--text2);line-height:1.6' }, p.total + ' jeu' + (p.total > 1 ? 'x' : '') + ' trouvé' + (p.total > 1 ? 's' : '') + ' dans « ' + p.fileName + ' ». Vérifie que chaque colonne correspond bien.'),
        sample,
        rows,
        field('Unité du temps de jeu', unit, 'Un export Playnite est en secondes.', 'm-unit'),
        field('Launcher par défaut', defLauncher, 'Utilisé quand le fichier n\'indique pas le launcher.', 'm-default'),
        h('p', { class: 'note' }, 'Les jeux déjà présents (même nom) ne sont pas dupliqués : ils sont rattachés au jeu existant, ce qui révèle les doublons entre launchers.')
      ],
      buttons: [
        { label: 'Annuler' },
        {
          label: 'Importer', primary: true, id: 'm-go',
          onClick: async () => {
            const mapping = Object.assign({}, p.mapping); // garde aussi les colonnes détectées seules (identifiant Steam, description, date…)
            for (const [key] of fields) { if (selects[key].value) mapping[key] = selects[key].value; else delete mapping[key]; }
            delete mapping.tags;   // les tags ne sont plus affichés nulle part : inutile de les importer
            if (!mapping.title) { toast('Choisis d\'abord la colonne qui contient le nom des jeux.', true); return true; }
            const r = await call('csvCommit', p.token, mapping, { playtimeUnit: unit.value, defaultLauncher: defLauncher.value });
            if (!r.ok) { toast(r.message, true); return true; }
            await refresh();
            toast('Import terminé : ' + r.message);
            return false;
          }
        }
      ]
    });
  }

  // ---------- Synchronisation et enrichissement Steam ----------

  // opts.silent : synchronisation automatique (démarrage, ou toutes les X minutes) : aucun message sauf s'il y a du nouveau,
  // et rien du tout si l'utilisateur est en train de faire autre chose (une récupération d'infos en cours, une fenêtre ouverte).
  async function doSync(opts) {
    const silent = !!(opts && opts.silent);
    if (silent && (S.busy || document.querySelector('#modal-root .modal') || isShopView(S.view))) return;
    // Synchronisation silencieuse : on attend que la personne ait fini de naviguer (quelques secondes sans touche ni clic).
    if (silent && Date.now() - (S.lastInput || 0) < 5000) {
      clearTimeout(autoSync.retry);
      autoSync.retry = setTimeout(() => doSync(opts), 5000);
      return;
    }
    // Une récupération d'infos est en cours (elle peut durer) : on l'arrête, elle reprendra juste après la synchronisation.
    if (S.busy === 'enrich') {
      await call('cancelEnrich');
      for (let i = 0; i < 100 && S.busy === 'enrich'; i++) await new Promise(r => setTimeout(r, 100));
    }
    if (S.busy) return;
    S.busy = 'sync';
    renderBusy();
    updateSourcesLive();
    const r = await call('syncAll');
    S.busy = null;
    if (r && r.ok) S.lastSyncAt = new Date().toISOString();
    window.dispatchEvent(new Event('omni-synced'));   // 2.1.1 : l'accueil dit quand a eu lieu la dernière synchronisation
    const changed = await refresh({ ifChanged: silent });
    if (!changed) renderBusy();
    const extra = r.warnings && r.warnings.length ? ' ' + r.warnings.join(' ') : '';
    if (!silent) toast((r.message || '') + (r.ok ? extra : ''), !r.ok);
    else if (r.ok && r.added > 0) toast(r.added > 1 ? r.added + ' nouveaux jeux trouvés.' : '1 nouveau jeu trouvé.');
    else if (!r.ok) call('log', 'Synchronisation automatique : ' + (r.message || 'échec'));
    if (r.ok && S.settings.autoEnrich) startEnrich();
  }

  // Synchronisation automatique : une fois au démarrage (quelques secondes après l'ouverture), puis toutes les X minutes si demandé.
  const autoSync = { start: 0, every: 0, retry: 0, game: 0 };
  // 1.1.2 (demandé) : après la fermeture d'un jeu lancé depuis Omni, une synchronisation silencieuse (heures de jeu, succès, installations).
  // Elle part quinze secondes après (le launcher finit d'enregistrer la partie) et attend, comme les autres, qu'on ait fini de naviguer.
  function syncAfterGame(before, now) {
    if (S.settings.autoSyncAfterGame === false) return;
    const still = new Set(now.map(r => r.id));
    if (!before.some(r => !still.has(r.id))) return;
    clearTimeout(autoSync.game);
    autoSync.game = setTimeout(() => doSync({ silent: true }), 15000);
  }

  function scheduleAutoSync(atBoot) {
    clearTimeout(autoSync.start);
    clearTimeout(autoSync.retry);
    clearInterval(autoSync.every);
    autoSync.start = 0;
    autoSync.every = 0;
    if (atBoot && S.settings.autoSyncStart !== false) autoSync.start = setTimeout(() => doSync({ silent: true }), 6000);
    const min = Number(S.settings.autoSyncEvery) || 0;
    if (min > 0) autoSync.every = setInterval(() => { if (!S.eco) doSync({ silent: true }); }, min * 60 * 1000);   // 1.1.2 : pas de relecture répétée en économie d'énergie
  }

  async function startEnrich() {
    if (S.busy) return;
    S.busy = 'enrich';
    renderBusy();
    updateSourcesLive();
    const r = await call('enrichSteam');
    S.busy = null;
    await refresh();
    renderBusy();
    if (r && r.message) toast(r.message, !r.ok);
  }

  // « Réparer les métadonnées » : relance la récupération pour les jeux qui n'ont toujours ni description ni genre.
  async function repairMeta() {
    if (S.busy) return;
    S.busy = 'enrich';
    renderBusy();
    updateSourcesLive();
    const r = await call('repairMetadata');
    S.busy = null;
    await refresh();
    renderBusy();
    if (r && r.message) toast(r.message, !r.ok);
  }

  function onEnrich(p) {
    S.enrich = p;
    renderBusy();
    updateSourcesLive();
    if (p.state !== 'running') { refresh(); return; }
    if (!(p.done % 10 === 0 && p.done > 0)) return;
    if (S.console) {
      // Mode console : pendant la récupération des infos, on met les données à jour sans reconstruire l'écran, au plus toutes les 30 s ; l'écran se refait à la fin.
      const now = Date.now();
      if (now - (S.enrichSync || 0) < 30000) return;
      S.enrichSync = now;
      call('getState').then(applyState);
      return;
    }
    refresh();
  }

  function busyBar() {
    if (!S.busy && S.protonJob) {   // 1.2.2 : téléchargement d'un Proton, dans la même petite fenêtre
      const j = S.protonJob;
      const pct = j.phase === 'download' && j.total ? Math.floor(j.done / j.total * 100) : (j.phase === 'extract' ? 100 : 0);
      return h('div', { class: 'busy-bar', role: 'status', 'data-kind': 'proton' }, h('span', null, protonLine(j)),
        h('div', { class: 'progress' }, h('div', { style: 'width:' + pct + '%' })),
        h('button', { type: 'button', class: 'btn small', id: 'btn-cancel-proton', onclick: () => call('protonCancel') }, 'Arrêter'));
    }
    if (!S.busy) return null;
    if (S.busy === 'sync') {
      return h('div', { class: 'busy-bar', role: 'status', 'data-kind': 'sync' }, h('span', null, 'Synchronisation en cours…'), h('div', { class: 'progress' }, h('div', { style: 'width:40%' })));
    }
    const e = S.enrich || { done: 0, total: 0 };
    const pct = e.total ? Math.round(e.done / e.total * 100) : 0;
    const left = Math.max(0, (e.total || 0) - (e.done || 0));
    const eta = left > 5 ? ' · environ ' + (left * 1.7 >= 3600 ? Math.round(left * 1.7 / 360) / 10 + ' h' : Math.max(1, Math.round(left * 1.7 / 60)) + ' min') + ' restantes' : '';
    const waiting = e.state === 'waiting' && e.resumeAt;
    const label = waiting
      ? 'Steam demande de ralentir : reprise automatique vers ' + new Date(e.resumeAt).toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' }) + ' (' + e.done + ' / ' + e.total + ')'
      : 'Récupération des infos Steam (genres, descriptions)… ' + e.done + ' / ' + e.total + eta;
    return h('div', { class: 'busy-bar', role: 'status', 'data-kind': 'enrich' },
      h('span', null, label),
      h('div', { class: 'progress' }, h('div', { style: 'width:' + pct + '%' })),
      h('button', { type: 'button', class: 'btn small', id: 'btn-cancel-enrich', onclick: () => call('cancelEnrich') }, 'Arrêter'));
  }

  function renderBusy() {
    const sb = $('#btn-lib-sync');
    if (sb) { sb.disabled = S.busy === 'sync'; sb.textContent = S.busy === 'sync' ? 'Synchronisation…' : 'Synchroniser'; }
    const later = document.getElementById('onb-sync');   // 2.0.1 : la ligne du premier démarrage (la synchro continue en arrière-plan)
    if (later) later.hidden = S.busy !== 'sync';
    // 1.2.1 (demandé) : la progression s'affiche dans une petite fenêtre en bas à droite, sur toutes les pages (bureau et console).
    let box = document.getElementById('busy-pop');
    const b = busyBar();
    if (!b) { if (box) box.remove(); return; }
    if (!box) { box = h('div', { id: 'busy-pop', class: 'busy-pop' }); document.body.appendChild(box); }
    const old = box.firstChild;
    if (old && old.dataset.kind === b.dataset.kind && !!old.querySelector('button') === !!b.querySelector('button')) {
      // Même fenêtre : seuls le texte et la barre changent, le bouton « Arrêter » reste en place (et garde le focus).
      old.querySelector('span').textContent = b.querySelector('span').textContent;
      old.querySelector('.progress > div').setAttribute('style', b.querySelector('.progress > div').getAttribute('style'));
    } else {
      clear(box);
      box.appendChild(b);
    }
    placeBusy();
  }

  // Au bureau, le panneau « Téléchargements » occupe aussi le coin en bas à droite : la progression se range au-dessus.
  function placeBusy() {
    const box = document.getElementById('busy-pop');
    if (box) {
      const tray = S.console ? null : document.getElementById('dl-tray');
      box.style.bottom = tray ? (tray.offsetHeight + 26) + 'px' : '';
    }
    placeMsgs();
  }

  // 1.2.16 (demandé) : les messages reçus s'affichent au même endroit que le panneau des téléchargements (bureau : en bas à droite ; mode console :
  // en haut à droite), sans le cacher : au bureau ils se placent au-dessus de lui, en mode console en dessous.
  function placeMsgs() {
    const box = document.getElementById('omni-msgs');
    if (!box) return;
    const seen = ['dl-tray', 'busy-pop'].map(id => document.getElementById(id)).filter(el => el && el.offsetHeight).map(el => el.getBoundingClientRect());
    box.style.top = S.console && seen.length ? (Math.max(...seen.map(r => r.bottom)) + 10) + 'px' : '';
    box.style.bottom = !S.console && seen.length ? (window.innerHeight - Math.min(...seen.map(r => r.top)) + 10) + 'px' : '';
  }

  // ---------- Options ----------

  // 1.3.5 : « Multimédia » (la page est dessinée par media.js).
  function renderMedia() {
    const main = $('#main');
    main.appendChild(pageHead('Multimédia', 'Tes plateformes, ouvertes comme des applications. Omni n\'enregistre jamais tes mots de passe.'));
    const box = h('div', { class: 'media-page', id: 'media-page' });
    main.appendChild(box);
    if (window.OmniMedia) window.OmniMedia.build(box, onLeavePage);
  }

  function renderSources() {
    const main = $('#main');
    main.appendChild(pageHead('Options', S.console ? 'Apparence, démarrage, comptes, mode console, données et outils.' : 'Apparence, démarrage, comptes, mode console, outils, système (écrans, fluidité, configuration du PC) et données.'));
    const s = S.settings;
    const save = async (patch) => { Object.assign(S.settings, patch); await call('saveSettings', patch); };

    const key = h('input', { id: 's-key', class: 'input', type: 'password', value: s.steamApiKey || '', placeholder: 'Facultatif', autocomplete: 'off', onchange: (e) => save({ steamApiKey: e.target.value }) });
    const sid = h('input', { id: 's-id', class: 'input', type: 'password', value: s.steamId || '', placeholder: 'Inutile si tu es connecté à Steam', autocomplete: 'off', onchange: (e) => save({ steamId: e.target.value }) });
    const dir = h('input', { id: 's-dir', class: 'input', value: s.steamDir || '', placeholder: 'Automatique (rien à faire dans la plupart des cas)', autocomplete: 'off', onchange: (e) => save({ steamDir: e.target.value }) });
    const browse = h('button', { type: 'button', class: 'btn small', id: 's-browse', onclick: async () => { const r = await call('pickSteamDir'); if (r.ok) { dir.value = r.path; save({ steamDir: r.path }); } } }, 'Parcourir…');

    // « Descriptions et images » : l'ancienne carte « Steam » n'existe plus ; il reste ce réglage-là (qui sert aussi aux autres launchers).
    const descCard = setCard('Descriptions et images',
      switchRow('s-auto', 'Compléter les descriptions et images', 'Récupère automatiquement genres, descriptions et images depuis Steam après chaque synchronisation (pour les jeux des autres launchers : retrouvés par leur titre dans la boutique Steam, jamais en devinant entre deux jeux voisins ; sinon tu peux coller le numéro Steam dans la fiche du jeu).', !!s.autoEnrich, (e) => save({ autoEnrich: e.target.checked })),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', id: 'btn-enrich', onclick: startEnrich }, 'Récupérer les infos des jeux'),
        h('button', { type: 'button', class: 'btn', id: 'btn-repair', onclick: repairMeta, title: 'Retente les jeux qui n\'ont toujours ni description ni genre (fiche absente, erreur, recherche sans résultat).' }, 'Réparer les métadonnées')),
      h('div', { id: 'sync-status', class: 'status-line' }),
      h('div', { id: 'enrich-report', class: 'status-line' }));
    descCard.id = 'panel-desc';

    // Réglages de Steam pour les cas particuliers (rien à faire dans la plupart des cas) : repliés, rangés dans l'onglet « Comptes ».
    const steamAdv = h('details', { class: 'more steam-adv', id: 'steam-adv' },
      h('summary', null, 'Réglages avancés de Steam (clé API, identifiant, dossier)'),
      h('div', { class: 'more-body' },
        h('p', { class: 'status-line', style: 'margin:0 0 10px' }, 'Les jeux installés sur cet ordinateur sont détectés tout seuls. Steam ne garde aucune liste des autres sur ton PC : pour les voir aussi, connecte-toi à Steam (page « Connexion »). Une clé API personnelle est une autre possibilité, et c\'est elle qui donne le plus sûrement les heures de jeu.'),
        field('Clé API Steam', key, 'Gratuite et personnelle. Elle reste sur ton ordinateur. Elle sert aussi à lire la liste détaillée des succès (« Détails des jeux » doit être public dans ton profil Steam).', 's-key'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'link-btn', id: 'link-key', onclick: () => call('openLink', 'https://steamcommunity.com/dev/apikey') }, 'Obtenir une clé API'),
          h('button', { type: 'button', class: 'link-btn', id: 'link-priv', onclick: () => call('openLink', 'https://steamcommunity.com/my/edit/settings?snapshot_privacy') }, 'Rendre mes jeux visibles (Détails des jeux : public)')),
        field('Identifiant Steam (seulement avec une clé API)', sid, 'Inutile si tu es connecté. Avec une clé API : l\'identifiant à 17 chiffres, ou l\'adresse de ton profil.', 's-id'),
        field('Dossier de Steam', h('div', { class: 'input-row' }, dir, browse), null, 's-dir')));
    if (s.steamApiKey || s.steamId || s.steamDir) steamAdv.open = true;   // déjà réglé : on le montre
    const steamCard = setCard('Steam', steamAdv);
    steamCard.id = 'panel-steam';

    // Démarrage avec Windows : une entrée dans les programmes de démarrage de l'utilisateur (Windows seulement).
    const startCard = (isWin() || isLinux())
      ? setCard('Démarrage et fermeture',
        switchRow('s-autostart', 'Démarrer Omni au démarrage du PC', isLinux()
          ? 'Omni s\'ouvre tout seul quand tu ouvres ta session (sans droits administrateur). Il écrit un petit fichier « omni-gaming.desktop » dans ~/.config/autostart ; tu peux le retirer ici à tout moment (ou depuis les réglages « Applications au démarrage » de ton bureau).'
          : 'Omni s\'ouvre tout seul quand tu ouvres ta session Windows (sans droits administrateur). Tu peux le retirer ici à tout moment ; l\'entrée est aussi visible dans Windows : Paramètres > Applications > Démarrage.', !!s.autoStartOs, (e) => save({ autoStartOs: e.target.checked })),
        isLinux() && !S.flatpak ? switchRow('s-menuentry', 'Raccourci dans le menu des applications (pour épingler à la barre des tâches)', 'Ajoute « Omni » avec son logo à ton menu d\'applications (un petit fichier dans ~/.local/share, sans droits administrateur). Ouvre ensuite Omni, fais un clic droit sur son icône dans la barre des tâches (KDE Plasma, GNOME, Xfce…) puis « Épingler » ou « Ajouter aux favoris ». Si tu déplaces ou renommes le fichier AppImage, le raccourci se met à jour au lancement suivant. Décoché : le raccourci est retiré. (Seulement quand Omni est lancé depuis le fichier .AppImage.)', s.menuEntry !== false, (e) => save({ menuEntry: e.target.checked })) : null,
        isWin() || S.trayHost ? switchRow('s-closetray', 'Réduire dans la zone de notification quand je ferme la fenêtre', isWin() ? 'La croix ne ferme plus Omni : il reste actif près de l\'horloge (icône en bas à droite), pour que Discord et les synchronisations continuent. Clic sur l\'icône pour le rouvrir ; clic droit sur l\'icône puis « Quitter Omni » pour le fermer pour de bon. Décoché : la croix ferme tout, comme avant. Ne change rien au mode console.' : 'La croix ne ferme plus Omni : il reste actif près de l\'horloge, pour que Discord et les synchronisations continuent. Clic sur l\'icône (ou clic droit puis « Ouvrir Omni ») pour le rouvrir ; « Quitter Omni » pour le fermer pour de bon. Décoché : la croix ferme tout. Ne change rien au mode console.', s.closeToTray !== false, (e) => save({ closeToTray: e.target.checked })) : null)
      : null;
    if (startCard) {
      startCard.id = 'panel-startup';
      startCard.appendChild(setRow('Ajouter Omni à Steam', 'Comme « jeu non Steam » : tu le lances depuis Steam ou le mode jeu du Steam Deck, directement en mode console. Ferme Steam avant.',
        h('button', { type: 'button', class: 'btn', id: 'btn-add-steam', onclick: async () => { const r = await call('addToSteam'); toast(r.message, !r.ok); } }, 'Ajouter à Steam')));
    }

    const importCard = setCard('Import et jeux ajoutés à la main',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Pour tout ce que la détection et les connexions ne couvrent pas (Riot, un jeu indépendant, un jeu Ubisoft ou Rockstar non installé, un launcher non pris en charge), tu peux regrouper tes jeux ici.'),
      setRow('Importer un fichier', 'Un fichier JSON ou CSV, par exemple un export de Playnite ou d\'un tableur.',
        h('button', { type: 'button', class: 'btn', id: 'btn-csv', onclick: importCsvFlow }, 'Importer (JSON ou CSV)')),
      setRow('Ajouter un jeu', 'À la main, avec son fichier de lancement.',
        h('button', { type: 'button', class: 'btn', id: 'btn-add-manual', onclick: openAddModal }, 'Ajouter un jeu')),
      // 1.1.3 : importer d'un autre logiciel, et exporter la bibliothèque.
      setRow('Importer depuis un autre logiciel', 'Les jeux trouvés sont ajoutés ; rien n\'est modifié dans l\'autre logiciel. Pour Playnite, utilise « Importer un fichier ».',
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn', id: 'btn-import-heroic', onclick: () => runImport('importHeroic') }, 'Heroic'),
          isWin() ? h('button', { type: 'button', class: 'btn', id: 'btn-import-galaxy', onclick: () => runImport('importGalaxy') }, 'GOG Galaxy') : null)),
      setRow('Exporter ma bibliothèque', 'Un fichier à ouvrir dans un tableur (CSV) ou à réutiliser ailleurs (JSON).',
        h('div', { class: 'row' }, ['csv', 'json'].map(f => h('button', { type: 'button', class: 'btn', id: 'btn-export-' + f, onclick: async () => {
          const r = await call('exportLibrary', f);
          if (!r.canceled) toast(r.message, !r.ok);
        } }, f.toUpperCase())))));
    importCard.id = 'panel-import';

    const syncCard = buildSyncCard();

    const dataCard = setCard('Mes données',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Ta bibliothèque et tes réglages sont rangés sur ton ordinateur, dans ' + osPath('Documents', 'Omni', 'Mes Données') + '. Une copie de sécurité de ta bibliothèque est faite automatiquement. Omni ne touche à aucune protection (DRM) et ne modifie aucun fichier de jeu. Il ne supprime les fichiers d\'un jeu que si tu lui demandes de le désinstaller.'),
      h('p', { class: 'status-line', id: 'data-where', style: 'margin:0' }),
      setRow('Dossier des données', 'Ouvre le dossier où tout est rangé.',
        h('button', { type: 'button', class: 'btn', id: 'btn-data', onclick: async () => { const r = await call('openDataFolder'); if (!r.ok) toast(r.message, true); } }, 'Ouvrir le dossier')),
      setRow('Vider la bibliothèque', 'Retire tous les jeux d\'Omni. Tes réglages sont gardés et rien n\'est désinstallé.',
        h('button', {
          type: 'button', class: 'btn danger', id: 'btn-reset',
          onclick: async () => {
            const ok = await confirmModal('Vider toute la bibliothèque ?', 'Tous les jeux d’Omni seront retirés (tes réglages sont gardés). Rien n\'est désinstallé de ton ordinateur, et tu pourras réimporter ou resynchroniser ensuite.', 'Tout vider', true);
            if (!ok) return;
            const r = await call('resetLibrary');
            await refresh();
            toast(r.ok ? 'Bibliothèque vidée (' + r.count + ' jeux retirés).' : 'Impossible de vider la bibliothèque.', !r.ok);
          }
        }, 'Vider la bibliothèque')),
      setRow('Anciens dossiers', 'Cherche les dossiers d\'une ancienne version et les range au nouvel endroit. L\'ancien est gardé en secours.', oldDirsControl()));
    dataCard.id = 'panel-data';
    call('dataInfo').then(r => {
      const el = dataCard.querySelector('#data-where');
      if (!el || !r || !r.dir) return;
      let t = 'Dossier actuel : ' + r.dir + '.';
      if (r.state === 'migre') t += ' Tes données viennent d\'être copiées ici ; l\'ancien dossier est conservé (tu pourras le supprimer une fois que tu auras vérifié que tout est en place).';
      else if (r.state === 'ancien' || r.state === 'repli') t += ' Le déplacement vers ' + osPath('Documents', 'Omni', 'Mes Données') + ' n\'a pas pu se faire : rien n\'est perdu, tout continue de fonctionner ici (détails dans le journal).';
      t += ' Si ton dossier Documents est synchronisé avec OneDrive, ta bibliothèque et tes réglages (clé API Steam comprise) le sont aussi.';
      el.textContent = t;
    }).catch(() => { /* information facultative */ });

    // 1.1.3 (demandé) : remise à zéro, désinstallation et réinstallation d'Omni. Les jeux et leurs sauvegardes ne sont jamais touchés.
    const omniCard = buildOmniCard();

    // 1.0 : trois colonnes côte à côte (Options › Général) ; une seule colonne sous 1100 px
    const langCard = setCard('Langue',
      setRow('Langue d\'Omni', 'Change tout de suite la langue du mode bureau et du mode console. Les boutiques et le Social s\'ouvrent dans la même langue. En anglais, l\'aide du clavier affiche les lettres d\'un clavier QWERTY.',
        segmented('s-lang', I18N.LANGS.map(l => [l[0], l[1]]), S.settings.lang || 'fr', (v) => setLanguage(v), 'Langue')));
    langCard.id = 'panel-lang';
    // « Rapport de synchronisation » : ce que chaque launcher a donné la dernière fois (et ce qu'a donné la récupération des descriptions).
    const reportCard = setCard('Rapport de synchronisation',
      h('p', { class: 'status-line', style: 'margin:0 0 8px' }, 'Pour comprendre ce qui a marché, ce qui manque et pourquoi. Aucune donnée personnelle (ni mot de passe, ni jeton) n\'y figure.'),
      h('div', { id: 'report-body', class: 'sync-report', 'aria-live': 'polite' }),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', id: 'report-copy', onclick: async () => {
          const c = await call('copyText', window.OmniSyncReport.toText(S.settings.syncReport, (iso) => new Date(iso).toLocaleString(I18N.locale())));
          toast(c && c.ok === false ? 'Copie impossible.' : 'Rapport copié : tu peux le coller dans un message.');
        } }, 'Copier le rapport')));
    reportCard.id = 'panel-report';
    paintReport(reportCard);
    // Ordre des onglets (0.27) : Général, Apparence, Compte, Mode console, Outils, Données.
    // 1.1.9 (demandé) : un menu à gauche, une seule colonne, chaque réglage rangé par sujet (depuis la 1.4.16, aussi en mode console).
    // Les informations du PC (écrans, fluidité, disques) ne sont lues qu'au premier affichage de leur rubrique (5e valeur) ; la 6e est l'icône.
    const stack = (...list) => h('div', { class: 'page-cols opts one' }, h('div', { class: 'page-col' }, list.flat().filter(Boolean)));
    const deskTabs = () => {
      let tools = null;
      const t = () => tools || (tools = buildToolsPanel());
      let access = null;
      const a = () => access || (access = buildAccessCards());
      // 1.4.5 (maquette validée) : les rubriques sont groupées (voir OPT_GROUPS).
      return [
        ['general', 'Général', 'Langue, démarrage, économie d\'énergie', () => stack(langCard,
          setCard('Page ouverte en premier', segmented('s-startpage', [['accueil', 'Accueil'], ['library', 'Jeux']], s.startPage === 'library' ? 'library' : 'accueil', v => save({ startPage: v }), 'Page ouverte en premier'),
            h('p', { class: 'status-line' }, 'La page que tu vois quand Omni s\'ouvre en mode bureau.')),
          startCard, buildEnergyCard()), null, 'cog'],
        ['apparence', 'Apparence', 'Thèmes, couleurs, taille de l\'interface', () => stack(buildAppearanceCards()), null, 'drop'],
        ['acces', 'Accessibilité', 'Dyslexie, daltonisme, contraste, animations', () => stack(a().filter(c => !isControlCard(c))), null, 'eye'],
        ['aide', 'Aide', 'Comment ça marche, légende, raccourcis, questions fréquentes', () => stack(buildHelpCards()), null, 'help'],
        ['comptes', 'Comptes et boutiques', 'Connexions, boutiques et Steam', () => {
          const accounts = h('div', { id: 'opts-conn' });
          renderConnexion(accounts, true);
          return stack(accounts, buildSignInPanel(), buildShopsCard(), steamCard);
        }, null, 'user'],
        ['jeux', 'Bibliothèque', 'Recherche, synchronisation, descriptions, ajout de jeux', () => stack(setCard('Recherche des jeux : automatique ou manuelle', detectPanel()), buildAutoSyncCard(), t().detCard, descCard, reportCard, importCard), null, 'grid'],
        ['launchers', 'Launchers', 'Les launchers installés ou manquants', () => h('div'), () => stack(buildLaunchersCard()), 'layers'],
        ...(isLinux() ? [['proton', 'Proton', 'Jeux Windows sous Linux : versions de Proton', () => stack(buildProtonCard()), null, 'cpu']] : []),
        ['ecrans', 'Écrans et fluidité', 'Tes écrans et la fluidité de l\'affichage', () => h('div'), () => buildSystemPanel(false, ['screens', 'fluid']), 'monitor'],
        ['console', 'Mode console', 'Plein écran, manette, sons', () => { const c = buildConsoleCard(true); return stack(c, c.pad); }, null, 'pad'],
        ['commandes', 'Manette et clavier', 'Raccourcis du clavier et boutons de la manette', () => stack(a().filter(isControlCard)), null, 'keyboard'],
        ['multimedia', 'Multimédia et lecture', 'Navigateurs des plateformes', () => stack(window.OmniMedia ? window.OmniMedia.optionsCard() : null), null, 'tv'],
        ['systeme', 'Mon PC et mises à jour', 'Mises à jour, outils, premier démarrage, stockage', () => stack(t().updCard, t().elCard, t(), window.OmniPremier ? window.OmniPremier.card() : null), () => buildSystemPanel(true, ['machine', 'storage']), 'wrench'],
        ['donnees', 'Sauvegardes et données', 'Sauvegardes de jeux, export, remise à zéro', () => { const sv = buildSavesCard(); return stack(sv, sv.pc, buildBackupPanel(), syncCard, dataCard, omniCard); }, null, 'db']
      ];
    };
    const TABS = deskTabs();
    if (!TABS.some(t => t[0] === S.optsTab)) S.optsTab = TABS[0][0];
    const bar = h('div', { class: 'opts-tabs', role: 'tablist', 'aria-label': 'Catégories d\'options', id: 'opts-tabs' });
    // 1.4.5 : au bureau, un titre de groupe avant la première rubrique de chaque groupe ; le titre de la page est celui de la rubrique.
    const OPT_GROUPS = { general: 'Omni', comptes: 'Mes jeux', ecrans: 'Écrans et commandes', systeme: 'Mon PC' };
    const headTitle = main.querySelector(':scope > .page-head h1');
    const holder = h('div', { class: 'opts-panels', id: 'opts-panels' });
    const panels = {};
    const showTab = (id, focus) => {
      S.optsTab = id;
      const lazyTab = TABS.find(t => t[0] === id);
      if (headTitle && lazyTab) headTitle.textContent = lazyTab[1];
      if (lazyTab && lazyTab[4] && !panels[id].dataset.full) { panels[id].dataset.full = '1'; panels[id].appendChild(lazyTab[4]()); foldIntros(panels[id]); }
      for (const [tid] of TABS) {
        const btn = $('#opts-tab-' + tid, bar);
        const on = tid === id;
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
        btn.tabIndex = on ? 0 : -1;
        panels[tid].hidden = !on;
      }
      if (focus) $('#opts-tab-' + id, bar).focus();
    };
    for (const [id, label, hint, build, , ic] of TABS) {
      if (OPT_GROUPS[id]) bar.appendChild(h('span', { class: 'opts-group', 'aria-hidden': 'true' }, OPT_GROUPS[id]));
      bar.appendChild(h('button', {
        type: 'button', class: 'opts-tab', id: 'opts-tab-' + id, role: 'tab', title: hint, 'aria-controls': 'opts-panel-' + id, 'aria-selected': 'false',
        onclick: () => showTab(id, false),
        onkeydown: (e) => {
          const i = TABS.findIndex(t => t[0] === id);
          const next = e.key === 'ArrowRight' || (!S.console && e.key === 'ArrowDown'), prev = e.key === 'ArrowLeft' || (!S.console && e.key === 'ArrowUp');
          const to = next ? TABS[(i + 1) % TABS.length] : prev ? TABS[(i + TABS.length - 1) % TABS.length] : e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[TABS.length - 1] : null;
          if (to) { e.preventDefault(); showTab(to[0], true); if (!S.console) window.scrollTo(0, 0); }
        }
      }, icon(ic, 18), h('span', null, label)));
      panels[id] = h('div', { class: 'opts-panel', id: 'opts-panel-' + id, role: 'tabpanel', 'aria-labelledby': 'opts-tab-' + id, hidden: true }, build());
      holder.appendChild(panels[id]);
      foldIntros(panels[id]);
    }
    // 0.39.0 : « Rechercher un réglage » : cherche dans tous les onglets déjà ouverts (le texte des cartes, des réglages et de l'aide) et ne montre que ce qui correspond.
    const H = window.OmniHelp;
    const normQ = (t) => (H && H.norm ? H.norm(t) : String(t || '').toLowerCase());
    const searchMsg = h('p', { class: 'status-line opts-nohit', id: 'opts-nohit', hidden: true, 'aria-live': 'polite' }, '');
    const opened = new Set();   // « questions fréquentes » dépliées par la recherche (à replier ensuite)
    const cardsOf = (panel) => Array.from(panel.querySelectorAll('.page-cols > .page-col > *, .page-cols > *:not(.page-col), :scope > .page-col > *'));
    function clearSearch() {
      main.classList.remove('opts-searching');
      searchMsg.hidden = true;
      holder.querySelectorAll('.s-hide').forEach(el => el.classList.remove('s-hide'));
      opened.forEach(d => { d.open = false; }); opened.clear();
      showTab(S.optsTab, false);
    }
    function runSearch(q) {
      const n = normQ(q).trim();
      if (n.length < 2) { if (main.classList.contains('opts-searching')) clearSearch(); return; }
      main.classList.add('opts-searching');
      if (headTitle) headTitle.textContent = 'Options';
      opened.forEach(d => { d.open = false; }); opened.clear();
      let hits = 0;
      for (const [tid] of TABS) {
        const panel = panels[tid];
        let any = false;
        for (const card of cardsOf(panel)) {
          card.classList.remove('s-hide');
          card.querySelectorAll('.s-hide').forEach(el => el.classList.remove('s-hide'));
          if (!normQ(card.textContent).includes(n)) { card.classList.add('s-hide'); continue; }
          const heading = card.querySelector('h2');
          const titleHit = !!heading && normQ(heading.textContent).includes(n);
          const rows = card.querySelectorAll('.set-row, details.help-q, .help-term, .help-leg, .help-key, .help-steps li, .help-p');
          if (!titleHit && rows.length) {
            let rowHit = 0;
            rows.forEach(r => { const on = normQ(r.textContent).includes(n); r.classList.toggle('s-hide', !on); if (on) { rowHit++; if (r.tagName === 'DETAILS') { r.open = true; opened.add(r); } } });
            if (!rowHit) { card.classList.add('s-hide'); continue; }
          }
          any = true; hits++;
        }
        panel.hidden = !any;
        const btn = $('#opts-tab-' + tid, bar);
        if (btn) btn.setAttribute('aria-selected', any ? 'true' : 'false');
      }
      searchMsg.hidden = hits > 0;
      searchMsg.textContent = hits > 0 ? '' : S.console
        ? 'Aucun réglage ne correspond à « ' + q.trim() + ' ».'
        : 'Aucun réglage ne correspond à « ' + q.trim() + ' ». Les écrans et les disques ne sont cherchés qu\'après avoir ouvert leur rubrique.';
    }
    const searchIn = h('input', {
      id: 'opts-search', class: 'input', type: 'search', autocomplete: 'off', placeholder: 'Rechercher un réglage…', 'aria-label': 'Rechercher un réglage (thème, manette, sauvegarde…)',
      oninput: (e) => runSearch(e.target.value),
      onkeydown: (e) => { if (e.key === 'Escape' && e.target.value) { e.target.value = ''; clearSearch(); e.stopPropagation(); } }
    });
    // un clic sur un onglet sort de la recherche
    bar.addEventListener('click', () => { if (searchIn.value) { searchIn.value = ''; if (main.classList.contains('opts-searching')) clearSearch(); } window.scrollTo(0, 0); }, true);
    const searchBox = h('div', { class: 'opts-search' }, icon('search', 18), searchIn);
    if (S.console) {
      const sub = main.querySelector(':scope > .page-head .sub');
      if (sub) sub.remove();
      main.appendChild(h('div', { class: 'opts-top' }, bar, searchBox));
      main.appendChild(searchMsg);
      main.appendChild(holder);
    } else {
      bar.setAttribute('aria-orientation', 'vertical');
      // 1.4.5 (maquette validée) : la recherche et le menu à gauche (bloc fixe) ; à droite, le titre de la rubrique puis ses cartes
      const head = main.querySelector(':scope > .page-head');
      const sub = head.querySelector('.sub');
      if (sub) sub.remove();
      main.appendChild(h('div', { class: 'opts-layout' },
        h('div', { class: 'opts-side' }, searchBox, bar),
        h('div', { class: 'opts-main' }, head, searchMsg, holder)));
    }
    showTab(S.optsTab, false);
    updateSourcesLive();
  }


  // ---------- Options > Aide (0.39.0) ----------
  // Le contenu vient de shared/helpdata.js (testé : chaque nom de bouton cité existe vraiment).
  function legendIcon(kind) {
    const wrap = (cls, kids) => h('span', { class: 'leg-ico ' + cls, 'aria-hidden': 'true' }, kids);
    switch (kind) {
      case 'inst': return wrap('leg-inst', icon('check', 14));
      case 'upd': return wrap('leg-upd', icon('down', 14));
      case 'gold': return wrap('leg-gold gold-trophy', icon('trophy', 20));
      case 'fav': return wrap('leg-fav', icon('star', 18));
      case 'dup': return wrap('leg-pill', 'Sur 2 launchers');
      case 'family': return h('span', { class: 'pill family leg-ico', 'aria-hidden': 'true' }, 'Steam Famille');
      case 'dots': return wrap('leg-dots', ['Steam', 'Epic', 'GOG'].map(l => h('span', { class: 'md-dot', 'data-l': l.charAt(0), style: 'background:' + dotColor(l) })));
      case 'run': return wrap('leg-run', 'Forcer la fermeture');
      default: return wrap('', '');
    }
  }
  function buildHelpCards() {
    const H = window.OmniHelp;
    if (!H) return [setCard('Aide', h('p', { class: 'status-line' }, 'L\'aide n\'a pas pu être chargée.'))];
    const cards = [];
    const contact = setCard('Besoin d\'aide ?',
      h('p', { class: 'help-p' }, 'Cherche d\'abord dans cette page (la barre « Rechercher un réglage » fouille aussi l\'aide). Si tu bloques, copie le diagnostic : il contient la version, l\'affichage et les dernières lignes du journal, sans mot de passe ni code.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', id: 'help-diag', onclick: async () => { const c = await call('copyDiagnostic'); toast(c && c.ok ? 'Diagnostic copié : tu peux le coller dans un message.' : 'Copie impossible.', !(c && c.ok)); } }, 'Copier le diagnostic'),
        h('button', { type: 'button', class: 'btn small', id: 'help-log', onclick: async () => { const r = await call('openLog'); if (r && !r.ok) toast(r.message || 'Impossible d\'ouvrir le journal.', true); } }, 'Voir le journal'),
        clearLogButton('help-log-clear', 'btn small'),
        h('button', { type: 'button', class: 'btn small', id: 'help-github', onclick: () => call('openLink', 'https://github.com/SoryaLuna/Omni/issues') }, 'Signaler un problème (GitHub)')));
    contact.id = 'help-contact';
    cards.push(contact);
    const P = (t) => (S.console && H.CONSOLE && H.CONSOLE[t]) || t;   // 1.1.9 : les rubriques du bureau et les onglets de la console n'ont pas les mêmes noms
    for (const sec of H.SECTIONS) {
      const kids = [];
      if (sec.intro) kids.push(h('p', { class: 'help-p' }, P(sec.intro)));
      for (const t of sec.paras || []) kids.push(h('p', { class: 'help-p' }, P(t)));
      if (sec.steps) kids.push(h('ol', { class: 'help-steps' }, sec.steps.map(t => h('li', null, P(t)))));
      if (sec.kind === 'terms') for (const [t, d] of sec.items) kids.push(h('div', { class: 'help-term' }, h('div', { class: 'help-t' }, t), h('div', { class: 'help-d' }, P(d))));
      if (sec.kind === 'legend') for (const [k, t, d] of sec.items) kids.push(h('div', { class: 'help-leg' }, legendIcon(k), h('div', { class: 'help-leg-txt' }, h('div', { class: 'help-t' }, t), h('div', { class: 'help-d' }, P(d)))));
      if (sec.kind === 'keys') for (const [k, d] of sec.items) kids.push(h('div', { class: 'help-key' }, h('kbd', null, k), h('span', { class: 'help-d' }, P(d))));
      if (sec.kind === 'faq') for (const [q, a] of sec.items) kids.push(h('details', { class: 'help-q' }, h('summary', null, q), h('p', { class: 'help-a' }, P(a))));
      const card = setCard(sec.title, ...kids);
      card.id = 'help-' + sec.id;
      card.classList.add('help-card');
      cards.push(card);
    }
    return cards;
  }

  // ---------- Options > Accessibilité (0.39.0) ----------
  const isControlCard = (c) => c.id === 'panel-keys' || c.id === 'panel-pad';   // 1.1.9 : au bureau, dans « Manette et clavier »
  function buildAccessCards() {
    const A = window.OmniA11y;
    if (!A) return [setCard('Accessibilité', h('p', { class: 'status-line' }, 'Les réglages d\'accessibilité n\'ont pas pu être chargés.'))];
    const cur = () => A.clean(S.settings.a11y);
    const set = async (patch) => {
      S.settings.a11y = Object.assign({}, cur(), patch);
      applyTheme();   // pose les classes « a11y-… » (et refait les couleurs du thème avant le contraste)
      await call('saveSettings', { a11y: patch });
    };
    const seg = (id, choices, key, name) => segmented(id, choices, cur()[key], (v) => set({ [key]: v }), name);
    const text = setCard('Lecture et dyslexie',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Tout s\'applique tout de suite, partout dans l\'application (bureau et console) : tu vois le résultat en direct.'),
      setRow('Police', '« Lisible » : des polices larges et très nettes (Verdana, Tahoma, DejaVu Sans). « OpenDyslexic » : la police pensée pour la dyslexie (lettres alourdies en bas pour ne pas se confondre) ; elle est fournie avec Omni, rien à installer.', seg('a-font', A.FONTS, 'font', 'Police'), 'stack'),
      setRow('Espacement du texte', 'Plus de place entre les lettres, les mots et les lignes : le texte « respire » et se lit plus facilement.', seg('a-spacing', A.SPACINGS, 'spacing', 'Espacement du texte'), 'stack'),
      switchRow('a-targets', 'Grandes zones à cliquer', 'Boutons, onglets et menus plus hauts : plus faciles à viser à la souris ou au doigt.', cur().targets, (e) => set({ targets: e.target.checked })));
    text.id = 'panel-a11y-text';
    const colors = setCard('Vision des couleurs',
      setRow('Daltonisme', 'Un filtre recolore toute l\'application pour que les couleurs que l\'on confond (rouge/vert, ou bleu/jaune) se distinguent mieux. C\'est une aide : l\'effet varie d\'une personne à l\'autre, essaie chaque choix. « Achromatopsie » enlève la couleur (gris) et renforce le contraste.', seg('a-color', A.COLORS, 'color', 'Vision des couleurs'), 'stack'),
      switchRow('a-nocolor', 'Ne pas compter sur la couleur', 'Ajoute la première lettre du launcher dans les petits ronds de couleur (par exemple « S » pour Steam) : plus besoin de reconnaître la couleur. Activé par défaut.', cur().nocolor, (e) => set({ nocolor: e.target.checked })));
    colors.id = 'panel-a11y-color';
    const view = setCard('Confort visuel et clavier',
      switchRow('a-contrast', 'Contraste renforcé', 'Les textes secondaires prennent la même couleur que le texte principal et les contours deviennent bien visibles.', cur().contrast, (e) => set({ contrast: e.target.checked })),
      switchRow('a-focus', 'Contour de sélection épais', 'Un grand contour entoure ce qui est sélectionné au clavier ou à la manette.', cur().focus, (e) => set({ focus: e.target.checked })),
      switchRow('a-calm', 'Réduire les animations', 'Plus de transitions ni de mouvements (déjà automatique si ton système demande de réduire les animations).', cur().calm, (e) => set({ calm: e.target.checked })),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small', id: 'a-reset', onclick: async () => { await set(A.DEFAULTS); rebuildAccess(); toast('Accessibilité remise à zéro.'); } }, 'Tout remettre par défaut')));
    view.id = 'panel-a11y-view';
    return [text, colors, view, buildKeysCard(), buildPadCard()].filter(Boolean);
  }

  // 1.1.3 : raccourcis clavier réglables. « Changer » puis la combinaison voulue ; Échap annule.
  function buildKeysCard() {
    const K = window.OmniKeys;
    if (!K) return null;
    const list = h('div', { class: 'pad-map', id: 'key-map' });
    const status = h('p', { class: 'status-line', id: 'key-map-status', 'aria-live': 'polite', style: 'margin:0' });
    const save = async (map) => { S.settings.keys = map; await call('saveSettings', { keys: map }); paint(); };
    function paint() {
      const map = K.clean(S.settings.keys);
      list.replaceChildren(...K.ACTIONS.map(([id, label]) => h('div', { class: 'set-row' },
        h('div', { class: 'set-text' }, h('div', { class: 'set-title' }, label)),
        h('div', { class: 'set-ctl row' }, map[id] ? h('span', { class: 'pad-btn', 'data-notr': '' }, map[id]) : h('span', { class: 'pad-btn none' }, 'Aucun'),
          h('button', { type: 'button', class: 'btn small', id: 'key-set-' + id, onclick: () => capture(id, label) }, 'Changer'),
          // 1.1.4 : la place du bouton « Effacer » est toujours gardée, pour que les « Changer » restent alignés (haut / bas à la manette).
          h('button', { type: 'button', class: 'btn small' + (map[id] ? '' : ' is-empty'), id: 'key-del-' + id, disabled: !map[id], 'aria-hidden': map[id] ? null : 'true', onclick: () => save(K.assign(S.settings.keys, id, '')) }, 'Effacer')))));
    }
    function capture(id, label) {
      if (window.OmniKeyCapture) return;
      status.textContent = I18N.t('Tape la combinaison pour « {a} » : avec Ctrl ou Alt, ou une touche F1 à F11. Échap annule.', { a: I18N.tr(label) });
      const stop = (text) => { window.removeEventListener('keydown', onKey, true); window.OmniKeyCapture = false; status.textContent = text; const b = document.getElementById('key-set-' + id); if (b) b.focus({ preventScroll: true }); };
      // 1.1.4 : à la manette on ne peut pas taper une combinaison : un bouton annule (console.js), et on n'attend pas plus de 12 secondes.
      const cancel = () => { clearTimeout(timer); stop(I18N.t('Rien n\'a changé.')); };
      const timer = setTimeout(() => { if (window.OmniKeyCapture === cancel) cancel(); }, 12000);
      window.OmniKeyCapture = cancel;
      const onKey = async (e) => {
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.key === 'Escape') { cancel(); return; }
        const combo = K.fromEvent(e);
        if (!combo) return;   // touche seule, ou combinaison déjà prise par le système : on attend
        clearTimeout(timer);
        await save(K.assign(S.settings.keys, id, combo));
        stop(I18N.t('Raccourci enregistré.'));
      };
      window.addEventListener('keydown', onKey, true);
    }
    paint();
    const card = setCard('Raccourcis clavier',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Une combinaison ne sert qu\'à une action. La touche « / » cherche aussi un jeu, comme avant.'),
      list, status,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small', id: 'key-reset', onclick: async () => { await save(Object.assign({}, K.DEFAULTS)); status.textContent = I18N.t('Raccourcis d\'origine rétablis.'); } }, 'Raccourcis d\'origine')));
    card.id = 'panel-keys';
    return card;
  }

  // 1.1.3 (accessibilité) : échanger les rôles des boutons de la manette (mode console). « Changer » puis appui sur le bouton voulu.
  function buildPadCard() {
    const PM = window.OmniPadMap;
    if (!PM) return null;
    const list = h('div', { class: 'pad-map', id: 'pad-map' });
    const status = h('p', { class: 'status-line', id: 'pad-map-status', 'aria-live': 'polite', style: 'margin:0' });
    const save = async (map) => { S.settings.padMap = map; await call('saveSettings', { padMap: map }); paint(); };
    function paint() {
      const map = PM.clean(S.settings.padMap);
      list.replaceChildren(...PM.ACTIONS.map(([id, label]) => h('div', { class: 'set-row' },
        h('div', { class: 'set-text' }, h('div', { class: 'set-title' }, label)),
        h('div', { class: 'set-ctl row' }, h('span', { class: 'pad-btn', 'data-notr': '' }, PM.buttonName(map[id])),
          h('button', { type: 'button', class: 'btn small', id: 'pad-set-' + id, onclick: () => capture(id, label) }, 'Changer')))));
    }
    async function capture(id, label) {
      if (window.OmniPadCapture) return;
      window.OmniPadCapture = true;
      status.textContent = I18N.t('Appuie sur le bouton voulu pour « {a} » (8 secondes)…', { a: I18N.tr(label) });
      const index = await nextPadButton(PM, 8000);
      if (index < 0) status.textContent = I18N.t('Aucun bouton appuyé : rien n\'a changé.');
      else { await save(PM.assign(S.settings.padMap, id, index)); status.textContent = I18N.t('Bouton enregistré.'); }
      const b = document.getElementById('pad-set-' + id); if (b) b.focus({ preventScroll: true });
      await padReleased(4000);   // 1.1.4 : l'appui qui a choisi le bouton ne doit pas aussi agir (il aurait aussitôt le nouveau rôle)
      window.OmniPadCapture = false;
    }
    paint();
    const card = setCard('Boutons de la manette',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Pour le mode console. Si le bouton choisi sert déjà, les deux sont échangés. Les flèches, les sticks et le bouton Guide ne changent pas.'),
      list, status,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small', id: 'pad-reset', onclick: async () => { await save(Object.assign({}, PM.DEFAULTS)); status.textContent = I18N.t('Boutons d\'origine rétablis.'); } }, 'Boutons d\'origine')));
    card.id = 'panel-pad';
    return card;
  }
  // Attend que tous les boutons de la manette soient relâchés (au plus « ms »).
  function padReleased(ms) {
    return new Promise((resolve) => {
      const end = Date.now() + ms;
      const tick = () => {
        let pads = [];
        try { pads = Array.from((navigator.getGamepads && navigator.getGamepads()) || []).filter(Boolean); } catch (e) { pads = []; }
        const held = pads.some(p => (p.buttons || []).some(b => b && (b.pressed || b.value > 0.6)));
        if (!held || Date.now() >= end) setTimeout(resolve, 60);
        else setTimeout(tick, 40);
      };
      tick();
    });
  }

  // Le premier bouton NOUVELLEMENT enfoncé (celui qui a servi à cliquer « Changer » est d'abord relâché) ; -1 si rien.
  function nextPadButton(PM, ms) {
    return new Promise((resolve) => {
      const end = Date.now() + ms;
      let held = null;
      const down = () => {
        const out = new Set();
        let pads = [];
        try { pads = Array.from((navigator.getGamepads && navigator.getGamepads()) || []); } catch (e) { pads = []; }
        for (const p of window.OmniPadFilter ? window.OmniPadFilter.realPads(pads) : pads.filter(Boolean)) {
          (p.buttons || []).forEach((b, i) => { if (b && (b.pressed || b.value > 0.6)) out.add(i); });
        }
        return out;
      };
      const tick = () => {
        const now = down();
        if (held === null) held = now;
        for (const i of held) if (!now.has(i)) held.delete(i);
        const fresh = [...now].find(i => !held.has(i) && PM.usable(i));
        if (fresh !== undefined) return resolve(fresh);
        if (Date.now() >= end) return resolve(-1);
        setTimeout(tick, 40);
      };
      tick();
    });
  }
  function rebuildAccess() {
    const wb = $('#onb-a11y-body');   // 1.0 : la même carte dans la fenêtre « Accessibilité » de l'écran de bienvenue
    if (wb) { clear(wb); buildAccessCards().forEach(c => wb.appendChild(c)); }
    if (!$('#opts-panel-acces')) return;
    const cards = buildAccessCards();
    const parts = [['acces', cards.filter(c => !isControlCard(c))], ['commandes', cards.filter(isControlCard)]];
    const had = document.activeElement && document.activeElement.closest('.opts-panel') ? document.activeElement.id : '';   // 1.1.4 : la sélection reste en place
    for (const [id, list] of parts) {
      const panel = $('#opts-panel-' + id);
      if (!panel) continue;
      clear(panel);
      panel.appendChild(h('div', { class: 'page-cols opts one' }, h('div', { class: 'page-col' }, list)));
      foldIntros(panel);
    }
    const same = had && document.getElementById(had);
    if (same) same.focus({ preventScroll: true });
  }

  // ---------- Sauvegardes de jeux (Options) : retrouver, copier, versionner, restaurer ----------
  // Le travail est fait dans le processus principal (core/saves/) ; ici, seulement l'écran. Même carte en mode bureau et en mode console.

  const fmtSize = (n) => {
    const b = Number(n) || 0;
    if (b < 1024) return b + ' o';
    if (b < 1048576) return Math.round(b / 1024) + ' Ko';
    if (b < 1073741824) return (Math.round(b / 104857.6) / 10).toString().replace('.', ',') + ' Mo';
    return (Math.round(b / 107374182.4) / 10).toString().replace('.', ',') + ' Go';
  };
  const REASONS = { auto: 'automatique', manuel: 'manuelle' };

  // « Restaurer… » : liste les jeux de la bibliothèque qui ont une sauvegarde dans le dossier, on coche, on confirme.
  // Rien n'est écrit avant la confirmation ; l'état actuel de chaque jeu est mis de côté (retour arrière possible jeu par jeu).
  async function openRestoreAll(onDone) {
    const plan = await call('savesRestorePlan');
    if (!plan || !plan.ok) { toast((plan && plan.message) || 'Impossible de lire les sauvegardes.', true); return; }
    const body = h('div', { class: 'sv-modal', id: 'rs-modal' });
    const result = h('div', { class: 'status-line', id: 'rs-result', role: 'status', 'aria-live': 'polite' });
    if (!plan.items.length) {
      body.appendChild(h('p', { class: 'status-line', id: 'rs-empty' }, plan.notInLibrary
        ? 'Aucune sauvegarde ne correspond à un jeu de ta bibliothèque pour l\'instant. Synchronise d\'abord tes launchers : ' + plural(plan.notInLibrary, 'jeu du dossier n\'y est', 'jeux du dossier n\'y sont') + ' pas encore.'
        : 'Le dossier de sauvegardes est vide : sauvegarde tes jeux, ou importe le dossier d\'un autre PC (bouton « Importer… »).'));
      openModal({ title: 'Restaurer les sauvegardes', body, buttons: [{ label: 'Fermer', id: 'rs-close' }] });
      return;
    }
    const boxes = [];
    const list = h('div', { class: 'part-list', id: 'rs-list' }, plan.items.map(it => {
      const box = h('input', { type: 'checkbox', id: 'rs-' + it.id, 'data-id': it.id, checked: !it.running, disabled: it.running });
      boxes.push(box);
      const meta = [fmtDateFr(it.last), plural(it.files, 'fichier', 'fichiers') + ' · ' + fmtSize(it.bytes)].filter(Boolean).join(' · ');
      return h('label', { class: 'part-row' + (it.running ? ' off' : '') }, box,
        h('span', { class: 'part-text' }, h('span', { class: 'part-label' }, it.title), h('span', { class: 'part-desc' }, it.running ? 'Jeu ouvert : ferme-le d\'abord.' : 'Version la plus récente : ' + meta)));
    }));
    const count = () => boxes.filter(b => b.checked && !b.disabled).length;
    const goBtn = h('button', { type: 'button', class: 'btn primary', id: 'rs-go' });
    const paintGo = () => { const n = count(); goBtn.textContent = n ? 'Restaurer ' + plural(n, 'jeu', 'jeux') : 'Rien de coché'; goBtn.disabled = !n; };
    for (const b of boxes) b.addEventListener('change', paintGo);
    paintGo();
    const all = h('button', { type: 'button', class: 'link-btn', id: 'rs-all', onclick: () => { const on = count() < boxes.filter(b => !b.disabled).length; for (const b of boxes) if (!b.disabled) b.checked = on; paintGo(); } }, 'Tout cocher / décocher');
    body.appendChild(h('p', { class: 'status-line', style: 'margin:0' }, 'Remet la version la plus récente et lisible de chaque jeu coché à son emplacement d\'origine. Ce qui s\'y trouve maintenant est d\'abord mis de côté : tu pourras annuler jeu par jeu (« Versions… » > « Annuler la dernière restauration »).'));
    if (plan.notInLibrary) body.appendChild(h('p', { class: 'status-line', id: 'rs-missing', style: 'margin:0' }, plural(plan.notInLibrary, 'jeu du dossier n\'est', 'jeux du dossier ne sont') + ' pas dans ta bibliothèque (synchronise tes launchers pour les voir ici) : ' + plan.notInLibraryTitles.slice(0, 5).join(', ') + (plan.notInLibrary > 5 ? '…' : '') + '.'));
    body.appendChild(h('div', { class: 'row' }, all));
    body.appendChild(list);
    body.appendChild(result);
    const prev = S.savesUi;
    const m = openModal({ title: 'Restaurer les sauvegardes', body, buttons: [{ label: 'Fermer', id: 'rs-close' }], onClose: () => { S.savesUi = prev; } });
    S.savesUi = (p) => {
      if (p && p.kind === 'restore' && !p.finished) result.textContent = 'Restauration… ' + (p.done + 1) + ' / ' + p.total + (p.title ? ' (' + p.title + ')' : '');
      else if (prev) prev(p);
    };
    goBtn.onclick = async () => {
      const ids = boxes.filter(b => b.checked && !b.disabled).map(b => b.getAttribute('data-id'));
      if (!ids.length) return;
      goBtn.disabled = true; all.disabled = true; for (const b of boxes) b.disabled = true;
      result.classList.remove('err');
      result.textContent = 'Restauration en cours…';
      const r = await call('savesRestoreAll', ids);
      result.textContent = (r && r.message) || (r && r.ok ? 'Restauré.' : 'La restauration a échoué.');
      result.classList.toggle('err', !(r && r.ok));
      const bad = ((r && r.results) || []).filter(x => !x.ok && !x.skipped).slice(0, 3);
      if (bad.length) result.textContent += ' ' + bad.map(x => x.title + ' : ' + x.message).join(' · ');
      toast((r && r.message) || 'Terminé.', !(r && r.ok));
      if (onDone) await onDone(r);
    };
    body.appendChild(h('div', { class: 'row' }, goBtn));
    setTimeout(() => { const f = body.querySelector('#rs-go:not([disabled])') || body.querySelector('input:not([disabled])'); if (f) f.focus(); }, 0);
    return m;
  }

  async function openSaveVersions(id, title) {
    const body = h('div', { class: 'sv-modal', id: 'sv-modal' });
    openModal({ title: 'Sauvegardes de « ' + title + ' »', body, buttons: [{ label: 'Fermer', id: 'sv-close' }] });
    const result = h('div', { class: 'status-line', id: 'sv-result', role: 'status', 'aria-live': 'polite' });
    let pending = null;      // version dont la restauration attend une confirmation

    async function paint() {
      const r = await call('savesVersions', id);
      clear(body);
      if (!r || !r.ok) { body.appendChild(h('p', { class: 'status-line' }, (r && r.message) || 'Impossible de lire les sauvegardes.')); return; }
      body.appendChild(h('p', { class: 'status-line', style: 'margin:0' }, 'Restaurer remet les fichiers à leur emplacement d\'origine. Ce qui s\'y trouve maintenant est d\'abord mis de côté : tu peux annuler la restauration juste après. Les 5 dernières versions sont gardées.'));
      if (r.running) body.appendChild(h('p', { class: 'status-line', id: 'sv-running', style: 'margin:0;color:var(--danger)' }, 'Le jeu est ouvert : ferme-le avant de restaurer une sauvegarde.'));
      const list = h('div', { class: 'sv-versions', id: 'sv-versions' });
      for (const v of r.versions) {
        const row = h('div', { class: 'sv-ver' + (v.ok ? '' : ' bad'), 'data-version': v.id });
        const info = h('div', { class: 'sv-ver-info' },
          h('div', { class: 'sv-ver-date' }, fmtDateFr(v.createdAt) || v.id),
          h('div', { class: 'sv-ver-meta' }, v.ok ? plural(v.files, 'fichier', 'fichiers') + ' · ' + fmtSize(v.bytes) + (REASONS[v.reason] ? ' · ' + REASONS[v.reason] : '') : 'Version abîmée (illisible) : elle ne peut pas être restaurée'));
        const acts = h('div', { class: 'sv-ver-acts' });
        if (!v.ok) acts.appendChild(h('span', { class: 'sv-badge' }, 'Abîmée'));
        else if (pending === v.id) {
          acts.appendChild(h('button', { type: 'button', class: 'btn primary small sv-yes', onclick: () => doRestore(v.id) }, 'Oui, restaurer'));
          acts.appendChild(h('button', { type: 'button', class: 'btn small sv-no', onclick: () => { pending = null; paint(); } }, 'Annuler'));
        } else acts.appendChild(h('button', { type: 'button', class: 'btn small sv-restore', disabled: !!r.running, onclick: () => { pending = v.id; paint(); } }, 'Restaurer'));
        row.appendChild(info); row.appendChild(acts);
        list.appendChild(row);
      }
      if (!r.versions.length) list.appendChild(h('p', { class: 'status-line' }, 'Aucune version pour ce jeu.'));
      body.appendChild(list);
      const tools = h('div', { class: 'row' });
      if (r.versions.some(v => v.ok)) tools.appendChild(h('button', { type: 'button', class: 'btn small', id: 'sv-latest', disabled: !!r.running, onclick: () => doRestore(undefined) }, 'Restaurer la plus récente'));
      tools.appendChild(h('button', { type: 'button', class: 'btn small', id: 'sv-undo', disabled: !!r.running, onclick: doUndo }, 'Annuler la dernière restauration'));
      body.appendChild(tools);
      body.appendChild(result);
      const first = body.querySelector('.sv-yes, .sv-restore:not([disabled]), #sv-latest, #sv-undo');
      if (first && pending) first.focus();
    }

    async function doRestore(versionId) {
      pending = null;
      result.textContent = 'Restauration en cours…';
      const r = await call('savesRestore', id, versionId);
      await paint();
      const out = body.querySelector('#sv-result');
      if (out) { out.textContent = r.message || (r.ok ? 'Restauré.' : 'La restauration a échoué.'); out.classList.toggle('err', !r.ok); }
      if (r.ok) toast(r.message);
      else toast(r.message, true);
    }

    async function doUndo() {
      const r = await call('savesUndo', id);
      const out = body.querySelector('#sv-result');
      if (out) { out.textContent = r.message || ''; out.classList.toggle('err', !r.ok); }
      toast(r.message, !r.ok);
    }
    await paint();
  }

  function buildSavesCard() {
    const s = S.settings;
    const save = async (patch) => { Object.assign(S.settings, patch); await call('saveSettings', patch); };
    const st = { status: null, list: null, scan: null, all: false };
    const statusEl = h('p', { class: 'status-line', id: 'saves-status', style: 'margin:0' }, 'Lecture de l\'état…');
    const progress = h('div', { class: 'status-line', id: 'saves-progress', role: 'status', 'aria-live': 'polite' });
    const listEl = h('div', { class: 'sv-list', id: 'saves-list' });
    const busyBtns = [];
    const mkBtn = (id, label, fn, primary) => { const b = h('button', { type: 'button', class: 'btn' + (primary ? ' primary' : ''), id, onclick: fn }, label); busyBtns.push(b); return b; };
    const setBusy = (on, text) => { for (const b of busyBtns) b.disabled = !!on; if (text !== undefined) progress.textContent = text; };

    const btnDl = mkBtn('saves-dl', 'Télécharger la base de règles', async () => {
      setBusy(true, 'Téléchargement de la base de règles (quelques secondes)…');
      const r = await call('savesDownload', {});
      setBusy(false, r.message || '');
      progress.classList.toggle('err', !r.ok);
      await reload();
    }, true);
    const btnScan = mkBtn('saves-scan', 'Détecter les sauvegardes', async () => {
      setBusy(true, 'Recherche des sauvegardes sur ce PC…');
      const r = await call('savesScan');
      progress.classList.toggle('err', !r.ok);
      if (r.ok) { st.scan = r; setBusy(false, plural(r.rows.length, 'jeu a', 'jeux ont') + ' des sauvegardes sur ce PC (sur ' + plural(r.matched, 'jeu reconnu', 'jeux reconnus') + ').'); }
      else setBusy(false, r.message || 'La recherche a échoué.');
      paintList();
    });
    const btnAll = mkBtn('saves-all', 'Tout sauvegarder maintenant', async () => {
      setBusy(true, 'Sauvegarde en cours…');
      const r = await call('savesBackup', null);
      let t = r.message || '';
      if (r.errors && r.errors.length) t += ' ' + r.errors.slice(0, 3).map(e => e.title + ' : ' + e.message).join(' · ');
      setBusy(false, t);
      progress.classList.toggle('err', !r.ok);
      toast(r.message || 'Terminé.', !r.ok);
      await reload();
    }, true);
    const btnExport = mkBtn('saves-export', 'Exporter…', async () => {
      setBusy(true, 'Export en cours…');
      const r = await call('savesExport');
      if (r.canceled) { setBusy(false, ''); return; }
      setBusy(false, r.message || (r.ok ? 'Exporté.' : 'L\'export a échoué.'));
      progress.classList.toggle('err', !r.ok || (r.errors && r.errors.length > 0));
      toast(r.message || 'Terminé.', !r.ok);
    });
    const btnImport = mkBtn('saves-import', 'Importer…', async () => {
      setBusy(true, 'Import en cours…');
      const r = await call('savesImport');
      if (r.canceled) { setBusy(false, ''); return; }
      setBusy(false, r.message || (r.ok ? 'Importé.' : 'L\'import a échoué.'));
      progress.classList.toggle('err', !r.ok);
      toast(r.message || 'Terminé.', !r.ok);
      await reload();
    });

    // Restaurer : remet les sauvegardes du dossier (par exemple tout juste importées) à l'emplacement d'origine de chaque jeu de la bibliothèque.
    const btnRestore = mkBtn('saves-restore-all', 'Restaurer…', () => openRestoreAll(async (r) => {
      setBusy(false, r && r.message ? r.message : '');
      progress.classList.toggle('err', !!(r && !r.ok));
      await reload();
    }));

    function paintStatus() {
      const x0 = st.status;
      if (!x0) return;
      const x = Object.assign({}, x0, { manifest: x0.manifest || {}, vault: x0.vault || {} });   // réponse incomplète : on n'affiche rien de faux et on ne plante pas
      let t = '';
      if (!x.supported) t = 'Les sauvegardes de jeux ne sont pas encore prises en charge sur ce système.';
      else if (!x.manifest.present) t = 'La base de règles n\'est pas encore téléchargée : c\'est elle qui dit où chaque jeu range ses sauvegardes. Elle est récupérée sur GitHub (quelques Mo), une seule fois, quand tu cliques sur le bouton.';
      else t = 'Base de règles : ' + plural(x.manifest.entries, 'jeu connu', 'jeux connus') + ', mise à jour le ' + (fmtDateFr(x.manifest.fetchedAt) || '?') + (x.manifest.stale ? ' (ancienne : une mise à jour est conseillée).' : '.');
      if (x.vault.games) t += ' Dossier de sauvegardes : ' + plural(x.vault.games, 'jeu', 'jeux') + ', ' + plural(x.vault.versions, 'version', 'versions') + (x.vault.last ? ', dernière le ' + fmtDateFr(x.vault.last) : '') + (x.vault.corrupted ? ' · ' + plural(x.vault.corrupted, 'version abîmée', 'versions abîmées') : '') + '.';
      statusEl.textContent = t;
      btnDl.textContent = x.manifest.present ? 'Mettre à jour la base de règles' : 'Télécharger la base de règles';
      btnDl.classList.toggle('primary', !x.manifest.present || x.manifest.stale);
      for (const b of [btnScan, btnAll]) b.disabled = !x.supported || !x.manifest.present;
      btnDl.disabled = !x.supported;
    }

    function rows() {
      const map = new Map();
      for (const g of (st.list && st.list.games) || []) map.set(g.key, { key: g.key, title: g.title, id: g.id, versions: g.versions, corrupted: g.corrupted, last: g.last, bytes: g.bytes, files: g.files });
      for (const r of (st.scan && st.scan.rows) || []) {
        const e = map.get(r.key) || { key: r.key, title: r.title, id: r.id, versions: 0, corrupted: 0, last: '', bytes: 0, files: 0 };
        Object.assign(e, { id: r.id, local: true, localFiles: r.files, localBytes: r.bytes, truncated: r.truncated });
        map.set(r.key, e);
      }
      return Array.from(map.values()).sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    }

    function paintList() {
      clear(listEl);
      const all = rows();
      if (!all.length) {
        listEl.appendChild(h('p', { class: 'status-line', id: 'saves-empty', style: 'margin:0' }, st.status && st.status.manifest && st.status.manifest.present
          ? 'Aucune sauvegarde pour l\'instant. Clique sur « Détecter les sauvegardes » pour voir ce qu\'Omni retrouve sur ce PC, puis sur « Tout sauvegarder maintenant ».'
          : 'La liste des jeux sauvegardés apparaîtra ici.'));
        return;
      }
      const shown = st.all ? all : all.slice(0, 30);
      for (const e of shown) {
        const meta = [];
        if (e.versions) meta.push(plural(e.versions, 'version', 'versions') + ', dernière le ' + (fmtDateFr(e.last) || '?') + (e.bytes ? ' (' + fmtSize(e.bytes) + ')' : ''));
        else meta.push('Pas encore sauvegardé');
        if (e.local) meta.push(e.truncated ? 'trop volumineux : non sauvegardé' : plural(e.localFiles, 'fichier', 'fichiers') + ' sur ce PC (' + fmtSize(e.localBytes) + ')');
        if (e.corrupted) meta.push(plural(e.corrupted, 'version abîmée', 'versions abîmées'));
        const row = h('div', { class: 'sv-row', 'data-key': e.key },
          h('div', { class: 'sv-row-info' }, h('div', { class: 'sv-row-title' }, e.title), h('div', { class: 'sv-row-meta' }, meta.join(' · '))),
          h('div', { class: 'sv-row-acts' },
            e.id && !e.truncated ? h('button', { type: 'button', class: 'btn small sv-save', onclick: async (ev) => {
              const b = ev.currentTarget; b.disabled = true;
              const r = await call('savesBackup', [e.id]);
              b.disabled = false;
              toast(r.message || 'Terminé.', !r.ok || (r.errors && r.errors.length > 0));
              await reload();
            } }, 'Sauvegarder') : null,
            e.versions ? h('button', { type: 'button', class: 'btn small sv-versions-btn', disabled: !e.id, title: e.id ? '' : 'Ce jeu n\'est plus dans ta bibliothèque : ses sauvegardes restent dans le dossier.', onclick: () => openSaveVersions(e.id, e.title) }, 'Versions…') : null));
        listEl.appendChild(row);
      }
      if (all.length > shown.length) listEl.appendChild(h('button', { type: 'button', class: 'btn small', id: 'saves-more', onclick: () => { st.all = true; paintList(); } }, 'Afficher les ' + (all.length - shown.length) + ' autres'));
    }

    async function reload() {
      try {
        st.status = await call('savesStatus');
        st.list = await call('savesList');
      } catch (e) { /* page quittée */ }
      if (!document.getElementById('panel-saves')) return;
      paintStatus(); paintList();
    }

    // Événements du processus principal : progression, et sauvegarde automatique terminée.
    const savesHandler = (p) => {
      if (!p || !document.getElementById('panel-saves')) return;
      if (p.kind === 'scan' && !p.finished) progress.textContent = 'Recherche… ' + p.done + ' / ' + p.total + (p.title ? ' (' + p.title + ')' : '');
      else if (p.kind === 'backup' && !p.finished) progress.textContent = 'Sauvegarde… ' + p.done + ' / ' + p.total + (p.title ? ' (' + p.title + ')' : '');
      else if (p.kind === 'manifest') progress.textContent = p.step === 'index' ? 'Lecture de la base de règles…' : 'Téléchargement de la base de règles…';
      else if (p.kind === 'auto') reload();
    };
    S.savesUi = savesHandler;
    onLeavePage(() => { if (S.savesUi === savesHandler) S.savesUi = null; });   // 1.0 : la page quittée n'est plus retenue par ce gestionnaire

    const card = setCard('Sauvegardes de jeux',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Omni retrouve où tes jeux rangent leurs sauvegardes et en garde une copie dans ' + osPath('Documents', 'Omni', 'Sauvegarde jeux') + ' : les 5 dernières versions de chaque jeu, vérifiées. Si une sauvegarde est abîmée, la version précédente intacte est utilisée. Après une réinstallation ' + (isLinux() ? 'du système' : 'de Windows') + ', tu peux tout remettre exactement à sa place. Aucune protection (DRM) n\'est touchée' + (isLinux() ? '.' : ' et le registre Windows n\'est pas lu.')),
      statusEl,
      setRow('Base de règles', 'Liste communautaire des emplacements de sauvegarde (Ludusavi, issue de PCGamingWiki). Elle est téléchargée sur ton PC, jamais fournie avec l\'application, et mise à jour de temps en temps si tu l\'as déjà téléchargée une fois.', btnDl),
      switchRow('s-saves-auto', 'Sauvegarder automatiquement à la fin d\'une partie', 'Quelques secondes après la fermeture d\'un jeu lancé depuis Omni, ses sauvegardes sont copiées si elles ont changé (nécessite la base de règles).', s.savesAuto !== false, (e) => save({ savesAuto: e.target.checked })),
      setRow('Détecter et sauvegarder', 'La recherche ne copie rien. « Tout sauvegarder » copie les jeux dont les sauvegardes ont changé ; un jeu ouvert est ignoré.', h('div', { class: 'row' }, btnScan, btnAll)),
      progress,
      listEl);
    const pcCard = setCard('Changer de PC et dossier de sauvegardes',
      setRow(isLinux() ? 'Changer de PC, réinstaller le système' : 'Changer de PC, réinstaller Windows', 'Exporter copie tout le dossier de sauvegardes (clé USB, disque, OneDrive…). Après la réinstallation : installe Omni, télécharge la base de règles, importe le dossier, puis « Restaurer… » remet les sauvegardes à leur place (tous les jeux d\'un coup, ou un seul depuis « Versions… »).', h('div', { class: 'row' }, btnExport, btnImport, btnRestore)),
      setRow('Dossier des sauvegardes', 'Ouvre le dossier dans l\'explorateur de fichiers.', h('button', { type: 'button', class: 'btn', id: 'saves-folder', onclick: async () => { const r = await call('savesOpenFolder'); if (!r.ok) toast(r.message || 'Impossible d\'ouvrir le dossier.', true); } }, 'Ouvrir le dossier')),
      h('p', { class: 'status-line sv-credit', style: 'margin:0' }, 'Données : ',
        h('button', { type: 'button', class: 'link-btn', id: 'link-pcgw', onclick: () => call('openLink', 'https://www.pcgamingwiki.com/') }, 'PCGamingWiki'),
        ' (licence ',
        h('button', { type: 'button', class: 'link-btn', id: 'link-ccbyncsa', onclick: () => call('openLink', 'https://creativecommons.org/licenses/by-nc-sa/3.0/deed.fr') }, 'CC BY-NC-SA 3.0'),
        '), via ',
        h('button', { type: 'button', class: 'link-btn', id: 'link-ludusavi', onclick: () => call('openLink', 'https://github.com/mtkennerly/ludusavi-manifest') }, 'Ludusavi')));
    pcCard.id = 'panel-saves-pc';
    card.pc = pcCard;
    card.id = 'panel-saves';
    setTimeout(reload, 0);
    return card;
  }

  // Synchronisation automatique : au démarrage, et toutes les X minutes ou heures.
  const SYNC_EVERY_CHOICES = [[0, 'Jamais'], [15, '15 min'], [30, '30 min'], [60, '1 h'], [120, '2 h'], [240, '4 h'], [480, '8 h']];

  function buildAutoSyncCard() {
    const s = S.settings;
    const save = async (patch) => { Object.assign(S.settings, patch); const r = await call('saveSettings', patch); scheduleAutoSync(false); return r; };
    const every = segmented('s-syncevery', SYNC_EVERY_CHOICES.map(([v, l]) => [String(v), l]), String(s.autoSyncEvery == null ? 240 : s.autoSyncEvery), (v) => save({ autoSyncEvery: Number(v) }), 'Synchroniser toutes les');
    const card = setCard('Synchronisation automatique',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Omni relit tes launchers (jeux installés, nouveaux jeux) tout seul, sans te déranger : un message n\'apparaît que s\'il y a du nouveau.'),
      switchRow('s-syncstart', 'Synchroniser à chaque démarrage', 'Quelques secondes après l\'ouverture de l\'application.', s.autoSyncStart !== false, (e) => save({ autoSyncStart: e.target.checked })),
      switchRow('s-syncgame', 'Synchroniser après chaque partie', 'Quand un jeu lancé depuis Omni se ferme (heures de jeu, succès).', s.autoSyncAfterGame !== false, (e) => save({ autoSyncAfterGame: e.target.checked })),
      setRow('Synchroniser ensuite toutes les…', 'Aucune synchronisation automatique pendant que tu es dans une boutique ou qu\'une fenêtre est ouverte.', every, 'stack'),
      switchRow('s-steamfamily', 'Inclure les jeux de la Steam Famille', 'Ajoute à la bibliothèque les jeux partagés par ta famille Steam (lecture seule, avec ta connexion Steam), marqués « Steam famille » avec le nom du propriétaire. Sans connexion Steam, seuls les jeux installés sur ce PC apparaissent.', s.steamFamilyShared !== false, (e) => save({ steamFamilyShared: e.target.checked })));
    card.id = 'panel-autosync';
    return card;
  }

  // 1.1.2 (demandé) : économie d'énergie, à la main ou automatique.
  function buildEnergyCard() {
    const seg = segmented('s-energy', [['auto', 'Automatique'], ['on', 'Activée'], ['off', 'Désactivée']], S.settings.energySaver || 'auto', async (v) => {
      S.settings.energySaver = v;
      applyEco(false);
      await call('saveSettings', { energySaver: v });
    }, 'Économie d\'énergie');
    const card = setCard('Économie d\'énergie',
      setRow('Quand l\'activer ?', 'Animations, particules et synchronisations répétées coupées. « Automatique » : dès que le PC portable est débranché.', seg, 'stack'));
    card.id = 'panel-energy';
    return card;
  }

  // Fenêtres de connexion : clés d'accès (passkeys). Certains sites (Amazon, Microsoft…) ouvrent d'eux-mêmes la fenêtre
  // de sécurité de Windows ; par défaut Omni leur dit que les clés d'accès ne sont pas disponibles, ils proposent alors le mot de passe.
  function buildSignInPanel() {
    const s = S.settings;
    const save = async (patch) => { Object.assign(S.settings, patch); return call('saveSettings', patch); };
    const card = setCard('Fenêtres de connexion',
      switchRow('s-passkeys', 'Bloquer l\'invite « Choisir une clé d\'accès » de Windows',
        'Quand un site de connexion (Amazon, par exemple) ouvre la fenêtre de sécurité de Windows pour une clé d\'accès ou un téléphone, Omni lui répond que ce n\'est pas disponible : le site propose alors le mot de passe. Désactive seulement si ton compte n\'a pas de mot de passe et se connecte uniquement par clé d\'accès. Le changement s\'applique à la prochaine page ouverte.',
        s.blockPasskeys !== false, (e) => save({ blockPasskeys: e.target.checked })));
    card.id = 'panel-signin';
    return card;
  }

  // Boutiques : bloqueur de publicités et de traqueurs intégré (uBlock Origin Lite ne fonctionne pas dans Electron).
  function buildShopsCard() {
    const s = S.settings;
    const save = async (patch) => { Object.assign(S.settings, patch); return call('saveSettings', patch); };
    const count = h('span', { id: 's-adblock-count' }, 'Aucun pour l\'instant.');
    const card = setCard('Boutiques',
      switchRow('s-adblock', 'Bloquer les publicités et les traqueurs',
        'Dans les pages Boutiques et Instant Gaming (jamais dans Discord), Omni refuse les régies publicitaires et les traqueurs connus, et masque les cases laissées vides. Les pages des boutiques, la connexion et le paiement ne sont pas touchés. Si une page s\'affiche mal, désactive ce réglage puis recharge la page.',
        s.adblock !== false, (e) => save({ adblock: e.target.checked })),
      setRow('Éléments refusés', null, count));
    call('adblockStats').then(r => { if (r && typeof r.blocked === 'number') count.textContent = r.blocked + ' élément(s) refusé(s) depuis le démarrage d\'Omni.'; }).catch(() => {});
    card.id = 'panel-shops';
    return card;
  }

  // Texte du réglage « Taille de l'interface » : il dépend de la méthode de mise à l'échelle de cette version (A ou B, voir la page Système).
  function scaleHelp() {
    const tail = ' Pour une télé vue de loin, choisis « Grande » ou « Très grande » ; « Très petite » et « Petite » mettent plus de jeux à l\'écran. La valeur calculée est visible dans ' + (S.console ? 'la page Système' : 'Options › Mon PC et mises à jour') + '.';
    if (S.scaleMethod === 'A') {
      return 'Version « échelle de Windows » : en mode bureau, Auto garde la taille choisie par Windows (Paramètres > Affichage > Échelle : 100 %, 125 %, 150 %…), comme les autres programmes ; ce réglage s\'ajoute par-dessus (de ×0,7 à ×1,3). En mode console, la taille suit la fenêtre : la même place à l\'écran en 1080p, 1440p ou 4K, sur les écrans larges aussi.' + tail;
    }
    return isLinux()
      ? 'Auto : l\'interface prend la même place à l\'écran en 1080p, 1440p ou 4K (1080p = taille normale, 1440p = ×1,33, 4K = ×2), y compris sur les écrans larges 21:9 et 32:9, où la page gagne de la largeur sans rien étirer. Le réglage d\'échelle du bureau n\'a pas d\'effet ici.' + tail
      : 'Auto : l\'interface prend la même place à l\'écran en 1080p, 1440p ou 4K (1080p = taille normale, 1440p = ×1,33, 4K = ×2), y compris sur les écrans larges 21:9 et 32:9, où la page gagne de la largeur sans rien étirer. Le réglage d\'échelle de Windows n\'a pas d\'effet ici.' + tail;
  }

  // « Taille de l'interface » : une miniature de la fenêtre (voir shared/uipreview.js) montre ce que donne chaque choix, sans toucher à la vraie
  // interface et sans rien attendre. Elle suit le survol, le clavier (Tab, flèches) et la manette ; dès qu'on quitte les boutons, elle revient
  // au choix enregistré. Un clic enregistre le choix.
  // 0.40 : chaque mode a SA taille (bureau : « uiScale », console : « uiScaleConsole ») : changer l'une ne touche jamais l'autre.
  const scaleKey = () => (S.console ? 'uiScaleConsole' : 'uiScale');
  function scaleControl(scaleChoices, s, save) {
    const UP = window.OmniUiPreview;
    const KEY = scaleKey();
    const labelOf = (v) => (scaleChoices.find(c => c[0] === v) || [v, v])[1];
    const base = { w: 0, h: 0, saved: s[KEY] || 'auto' };   // taille de la page (pixels de page) avec la taille enregistrée
    const measure = () => { base.w = document.documentElement.clientWidth || window.innerWidth || 1920; base.h = window.innerHeight || 1080; base.saved = S.settings[KEY] || 'auto'; };
    measure();
    const frame = h('div', { class: 'ui-prev-frame', id: 's-uiscale-frame', 'aria-hidden': 'true' });
    const cap = h('p', { class: 'ui-prev-cap', id: 's-uiscale-cap', role: 'status', 'aria-live': 'polite' }, '');
    const box = h('div', { class: 'ui-prev', id: 's-uiscale-prev' }, frame, cap);
    function paint(pref) {
      if (!UP) return;
      const lay = UP.layout({ pref, saved: base.saved, viewW: base.w, viewH: base.h, frameW: 340 });
      const px = n => n.toFixed(1) + 'px';
      clear(frame);
      frame.style.width = lay.frameW + 'px';
      frame.style.height = lay.frameH + 'px';
      frame.dataset.cols = String(lay.cols);
      frame.dataset.pct = String(lay.pct);
      frame.appendChild(h('div', { class: 'ui-prev-bar', style: 'height:' + px(lay.bar.h) }));
      for (const pl of lay.bar.pills) frame.appendChild(h('div', { class: 'ui-prev-pill', style: 'left:' + px(pl.x) + ';top:' + px(pl.y) + ';width:' + px(pl.w) + ';height:' + px(pl.h) }));
      frame.appendChild(h('div', { class: 'ui-prev-title', style: 'left:' + px(lay.title.x) + ';top:' + px(lay.title.y) + ';width:' + px(lay.title.w) + ';height:' + px(lay.title.h) }));
      for (let i = 0; i < lay.chips.n; i++) {
        frame.appendChild(h('div', { class: 'ui-prev-chip', style: 'left:' + px(lay.chips.x + i * (lay.chips.w + lay.chips.gap)) + ';top:' + px(lay.chips.y) + ';width:' + px(lay.chips.w) + ';height:' + px(lay.chips.h) }));
      }
      for (const c of lay.cards) {
        frame.appendChild(h('div', { class: 'ui-prev-card', style: 'left:' + px(c.x) + ';top:' + px(c.y) + ';width:' + px(c.w) + ';height:' + px(c.h) }));
        if (c.cap.y < lay.frameH) frame.appendChild(h('div', { class: 'ui-prev-line', style: 'left:' + px(c.x) + ';top:' + px(c.cap.y) + ';width:' + px(c.cap.w) + ';height:' + px(c.cap.h) }));
      }
      cap.textContent = UP.caption(labelOf(pref), lay, pref === base.saved);
    }
    const seg = segmented('s-uiscale', scaleChoices, s[KEY] || 'auto', (v) => {
      // le choix est enregistré : la page va changer de taille ; la miniature prend déjà cette taille comme référence
      if (UP && UP.PREFS[v] && UP.PREFS[base.saved]) {
        const r = UP.PREFS[base.saved] / UP.PREFS[v];
        base.w *= r; base.h *= r;
      }
      base.saved = v;
      save({ [KEY]: v });
      paint(v);
    }, S.console ? 'Taille de l\'interface en mode console' : 'Taille de l\'interface en mode bureau');
    const btnOf = (e) => (e.target && e.target.closest ? e.target.closest('.seg-btn') : null);
    const rest = () => paint(base.saved);
    seg.addEventListener('mouseover', (e) => { const b = btnOf(e); if (b) paint(b.dataset.value); });
    seg.addEventListener('focusin', (e) => { const b = btnOf(e); if (b) paint(b.dataset.value); });
    seg.addEventListener('mouseleave', rest);
    seg.addEventListener('focusout', (e) => { if (!e.relatedTarget || !seg.contains(e.relatedTarget)) rest(); });
    // la page change vraiment de taille (choix enregistré, fenêtre agrandie, autre écran) : la référence est mesurée de nouveau
    let timer = 0;
    const onResize = () => {
      if (!box.isConnected) { window.removeEventListener('resize', onResize); clearTimeout(timer); return; }
      clearTimeout(timer);
      timer = setTimeout(() => { measure(); rest(); }, 300);
    };
    window.addEventListener('resize', onResize);
    onLeavePage(() => { window.removeEventListener('resize', onResize); clearTimeout(timer); });
    paint(base.saved);
    return h('div', { class: 'scale-ctl' }, seg, box);
  }

  // Apparence : thème (trois vignettes) et taille de l'interface.
  // Sous les vignettes, quand un thème prédéfini est choisi : ses couleurs sont fixes ; on propose d'en faire une copie à régler soi-même.
  function presetNote() {
    const p = presetOf(curTheme());
    return h('div', { class: 'ct-presetnote', id: 'preset-note', hidden: !p },
      h('p', { class: 'status-line' }, 'Thème prédéfini « ', h('span', { id: 'preset-note-name' }, p ? p.label : ''), ' » : ses couleurs sont fixes et ton thème « Personnalisé » n\'est pas touché.'),
      h('button', { type: 'button', class: 'btn small', id: 'ct-from-preset', onclick: () => { const q = presetOf(curTheme()); if (q) addCustomTheme(q); } }, 'Créer un thème personnalisé à partir de celui-ci'));
  }

  // Pièces de la carte « Apparence » : en mode bureau (Options) elles forment deux cartes (« Thème » et « Interface ») pour tenir sur l'écran sans défiler ;
  // en mode console (Réglages), une seule carte comme avant.
  function appearanceParts() {
    const s = S.settings;
    const save = async (patch) => { Object.assign(S.settings, patch); return call('saveSettings', patch); };
    const scaleChoices = [['tiny', 'Très petite'], ['small', 'Petite'], ['auto', 'Auto'], ['large', 'Grande'], ['xlarge', 'Très grande']];
    return {
      themes: [
        themeCards(),
        h('p', { class: 'status-line', id: 'theme-live-hint', style: 'margin:0' }, 'Aperçu en direct : passe sur un thème (ou choisis-le au clavier) pour voir toute l\'application changer ; il n\'est retenu que quand tu cliques dessus.'),
        presetNote(),
        customThemeEditor()
      ],
      dots: switchRow('s-themedots', 'Pastilles de thème dans la barre du haut', 'Les petits ronds en haut à droite pour changer de thème d\'un clic (ils ne sont qu\'un raccourci : les mêmes thèmes sont ici). Décoche pour les masquer.',
        s.themeDots !== false, (e) => { save({ themeDots: e.target.checked }); const d = $('#side-theme'); if (d) d.hidden = !e.target.checked; }),
      size: setRow(S.console ? 'Taille de l\'interface (mode console)' : 'Taille de l\'interface (mode bureau)',
        scaleHelp() + ' La miniature montre ce que donne chaque taille (survole ou choisis un bouton) : rien ne change tant que tu n\'as pas cliqué. Le mode ' + (S.console ? 'bureau' : 'console') + ' a sa propre taille : changer celle-ci ne touche pas l\'autre.',
        scaleControl(scaleChoices, s, save), 'stack'),
      // Depuis le bureau on peut aussi régler la taille de la console (sans miniature : elle ne se voit qu'en mode console).
      sizeOther: S.console ? null : setRow('Taille de l\'interface (mode console)',
        'Pour la télé : la taille que prend le mode console, réglée ici sans y entrer. Elle s\'applique la prochaine fois que tu passes en mode console.',
        segmented('s-uiscale-console', scaleChoices, s.uiScaleConsole || 'auto', (v) => save({ uiScaleConsole: v }), 'Taille de l\'interface en mode console'), 'stack')
    };
  }
  function buildAppearanceCard() {
    const p = appearanceParts();
    const card = setCard('Apparence', ...p.themes, p.dots, p.size, ...(p.sizeOther ? [p.sizeOther] : []));
    card.id = 'panel-appearance';
    return card;
  }
  function buildAppearanceCards() {
    const p = appearanceParts();
    const a = setCard('Thème', ...p.themes);
    a.id = 'panel-appearance';
    const b = setCard('Interface', p.dots, p.size, ...(p.sizeOther ? [p.sizeOther] : []));
    b.id = 'panel-interface';
    return [a, b];
  }

  const TRANSITION_SPEED_CHOICES = [['standard', 'Standard (3 s)'], ['fast', 'Rapide (1,2 s)']];

  // 1.0 : deux packs de sons de navigation (shared/sound.js) et un curseur de volume de 0 (aucun son) à 100. 1.1.2 : le pack « ps5 » est enregistré.
  const SOUND_PACK_CHOICES = [['auto', 'Ceux du style'], ['omni', 'Nébuleuse'], ['ps5', 'Doux et profond'], ['xbox', 'Orbite'], ['hybride', 'Bulles'], ['portable', 'Clochettes']];
  const volText = (v) => (v <= 0 ? 'Sons coupés' : v + ' %');
  // Le curseur du volume : même élément dans Options et dans la fenêtre « Volume » du Menu de la console. Le volume est pris en compte tout de suite ;
  // l'enregistrement attend un quart de seconde après le dernier mouvement, et un petit son d'aperçu est joué quand on lâche le curseur.
  function volumeSlider(id) {
    const cur = () => { const v = Number(S.settings && S.settings.consoleVolume); return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 55; };
    const out = h('output', { class: 'vol-out', for: id, id: id + '-out' }, volText(cur()));
    const input = h('input', { type: 'range', id, class: 'vol-range', min: '0', max: '100', step: '5', value: String(cur()), 'aria-label': 'Volume des sons', 'aria-valuetext': volText(cur()) });
    let timer = 0;
    input.style.setProperty('--p', cur() + '%');
    input.addEventListener('input', () => {
      const v = Number(input.value);
      input.style.setProperty('--p', v + '%');
      S.settings.consoleVolume = v;
      out.textContent = volText(v);
      input.setAttribute('aria-valuetext', volText(v));
      clearTimeout(timer);
      timer = setTimeout(() => call('saveSettings', { consoleVolume: v }), 250);
    });
    input.addEventListener('change', () => { if (hooks.sound) hooks.sound('ok'); });
    return h('div', { class: 'vol-row' }, input, out);
  }
  const STICK_CHOICES = [['normal', 'Normal'], ['inverted', 'Inversé'], ['off', 'Désactivé']];
  const SAVER_CHOICES = [['off', 'Jamais'], ['1', '1 minute'], ['5', '5 minutes'], ['15', '15 minutes'], ['30', '30 minutes']];   // 1.1.1 : écran de veille du mode console
  const GLYPH_CHOICES = [['auto', 'Auto'], ['xbox', 'Xbox'], ['playstation', 'PlayStation'], ['nintendo', 'Nintendo']];

  async function setConsoleStyle(id) {
    if ((S.settings.consoleStyle === 'xbox' ? 'xbox' : 'ps5') === id && S.settings.consoleStyle) return;
    S.settings.consoleStyle = id;
    applyUiStyles();
    await call('saveSettings', { consoleStyle: id });
    if (S.view === 'home' || S.view === 'sources') showView(S.view, { silent: true, keep: true });
    renderChrome();
    if (hooks.sound) hooks.sound('ok');   // les sons et les icônes suivent le style
  }

  // 1.4.5 (maquette) : « Choisis ton style » : PS5 ou Xbox, pour l'accueil et le menu du mode console. Une petite image montre chaque disposition.
  function openStylePick() {
    if (document.querySelector('#modal-root .modal')) return;
    const now = S.settings.consoleStyle === 'xbox' ? 'xbox' : 'ps5';
    const squares = (n, cls) => Array.from({ length: n }, (_, i) => h('i', { class: cls + ' c' + i }));
    const tileRow = id => h('span', { class: 'sp-row' }, ...squares(id === 'xbox' ? 6 : 7, 'sp-tile'));
    const preview = id => h('span', { class: 'sp-view ' + id, 'aria-hidden': 'true' },
      id === 'ps5' ? tileRow(id) : h('span', { class: 'sp-line' }),
      id === 'ps5' ? h('span', { class: 'sp-line' }) : tileRow(id),
      id === 'ps5' ? h('span', { class: 'sp-play' }) : null,
      h('span', { class: 'sp-cards' }, ...squares(4, 'sp-card')));
    let chosen = false;
    const pick = async (id) => {
      chosen = true;
      m.close();
      // première fois : rien n'est encore choisi, on enregistre même si c'est le style par défaut
      if (!S.settings.consoleStyle && id === 'ps5') { S.settings.consoleStyle = id; applyUiStyles(); await call('saveSettings', { consoleStyle: id }); return; }
      await setConsoleStyle(id);
    };
    const choice = (id, name, sub) => h('button', { type: 'button', class: 'sp-choice', id: 'style-' + id, 'aria-pressed': now === id ? 'true' : 'false', onclick: () => pick(id) },
      preview(id),
      h('span', { class: 'sp-name' }, h('span', null, name), S.settings.consoleStyle === id ? h('span', { class: 'sp-mark' }, icon('check', 18), h('span', null, 'Choisi')) : null),
      h('span', { class: 'sp-sub' }, sub));
    const m = openModal({
      title: 'Choisis ton style',
      body: [h('p', { class: 'sp-intro' }, 'L\'accueil et le menu changent. Tu peux revenir ici dans Options.'),
        h('div', { class: 'sp-choices' },
          choice('ps5', 'Cinéma', 'Une rangée d\'icônes en haut, le jeu en grand.'),
          choice('xbox', 'Mosaïque', 'De grandes tuiles en bas, tes rubriques dessous.'))],
      // fermé sans choisir : le style PS5 est gardé, et la question ne revient pas à chaque fois
      onClose: () => { if (!chosen && !S.settings.consoleStyle) { S.settings.consoleStyle = 'ps5'; call('saveSettings', { consoleStyle: 'ps5' }); } }
    });
    m.modal.classList.add('style-pick');
    const cur = m.modal.querySelector('#style-' + now);
    if (cur) cur.focus();
  }

  // Mode console : démarrage automatique, animation, sons, bouton pour y passer.
  function buildConsoleCard(split) {
    const s = S.settings;
    const save = async (patch) => { Object.assign(S.settings, patch); return call('saveSettings', patch); };
    const soundPack = segmented('s-soundpack', SOUND_PACK_CHOICES, s.consoleSoundPack || 'auto', async (v) => { await save({ consoleSoundPack: v }); if (hooks.sound) hooks.sound('ok'); }, 'Style des sons');   // petit aperçu du style choisi
    const soundVol = volumeSlider('s-volume');
    const glyphSel = segmented('s-consoleglyphs', GLYPH_CHOICES, s.consoleGlyphs || 'auto', async (v) => { await save({ consoleGlyphs: v }); if (hooks.glyphs) hooks.glyphs(); }, 'Icônes des boutons de la manette');
    const saverSel = segmented('s-consolesaver', SAVER_CHOICES, window.OmniVeille ? window.OmniVeille.normalize(s.consoleSaver) : '15', (v) => save({ consoleSaver: v }), 'Écran de veille');
    const saverTry = h('button', { type: 'button', class: 'btn', id: 'btn-trial-saver', onclick: () => { if (!window.OmniVeille || !window.OmniVeille.preview()) toast('L\'écran de veille ne peut pas être montré maintenant.', true); } }, 'Voir l\'écran de veille');
    const stickSel = segmented('s-consolestick', STICK_CHOICES, s.consoleStick || 'normal', (v) => save({ consoleStick: v }), 'Défilement avec le stick droit');
    const buttons = h('div', { class: 'row' }, S.console
        ? h('button', { type: 'button', class: 'btn', id: 'btn-desktop-now', onclick: () => setConsole(false) }, 'Passer en mode bureau')
        : h('button', { type: 'button', class: 'btn primary', id: 'btn-console-now', onclick: () => setConsole(true) }, 'Passer en mode console maintenant'));
    const speed = segmented('s-transition-speed', TRANSITION_SPEED_CHOICES, s.transitionSpeed === 'fast' ? 'fast' : 'standard', (v) => save({ transitionSpeed: v }), 'Durée de la transition');
    const tryRow = h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', id: 'btn-trial-transition', onclick: () => { if (!hooks.previewTransition || !hooks.previewTransition()) toast('La transition ne peut pas être montrée maintenant (animations réduites dans Accessibilité, ou déjà en cours).', true); } }, 'Voir la transition'),
      h('button', { type: 'button', class: 'btn', id: 'btn-trial-sound', onclick: () => { if (!hooks.testTransitionSound || !hooks.testTransitionSound()) toast('Aucun son : le volume est à zéro (Options > Mode console) ou le son n\'est pas disponible.', true); } }, 'Tester le son'),
      saverTry);
    const fx = switchRow('s-console-particles', 'Particules et lumière du fond', 'De petites lumières flottent doucement derrière l\'interface, avec un léger zoom sur l\'image du jeu. Elles s\'arrêtent quand un jeu tourne, quand la fenêtre est cachée et avec « Réduire les animations ». Coupe-les si ton PC est modeste.', s.consoleParticles !== false, (e) => { save({ consoleParticles: e.target.checked }); applyUiStyles(); });
    const rows = [
      setRow('Sons du mode console', 'Petits sons quand tu te déplaces, valides ou reviens en arrière avec la manette ou le clavier, et au changement de mode. « Ceux du style » : chaque style du mode console a ses propres sons. Règle ensuite le volume (tout à gauche : aucun son). Un aperçu est joué quand tu lâches le curseur.', h('div', { class: 'vol-box' }, soundPack, soundVol), 'stack'),
      setRow('Défilement avec le stick droit', 'Pousse le stick droit pour faire défiler une page. « Normal » : stick vers le bas = la page descend. « Inversé » : stick vers le bas = la page remonte.', stickSel, 'stack'),
      setRow('Écran de veille', 'Quand tu ne touches plus à rien en mode console (ni manette, ni clavier, ni souris), l\'écran s\'assombrit et montre le logo d\'Omni qui bouge lentement, avec l\'heure : c\'est aussi une protection pour les écrans OLED. N\'importe quel bouton le réveille sans rien valider dessous. Il ne se lance jamais pendant un jeu, ni sur une page web (Boutiques, Social, Discord). Sur batterie, ou avec « Réduire les animations », il bouge encore moins.', saverSel, 'stack'),
      setRow('Curseur à la manette', 'En mode console, appuie sur le stick droit (R3) pour afficher un curseur : stick gauche pour le déplacer, A pour cliquer, B pour le quitter. Avec une manette Sony, le pavé tactile le déplace aussi.', h('span', { class: 'status-line', id: 's-cursorhint' }, 'Stick droit enfoncé (R3)'), 'stack'),   // 1.1.2
      setRow('Icônes de la manette', '« Auto » reconnaît ta manette (Xbox, PlayStation, Nintendo) et affiche ses boutons dans l\'aide en bas de l\'écran et dans le menu du bas (icône Manette). Choisis une famille pour la forcer.', glyphSel, 'stack'),
    ];
    const styleRow = setRow('Style de la console', 'L\'accueil et le menu du mode console : Cinéma (rangée en haut, jeu en grand) ou Mosaïque (grandes tuiles et rubriques). Chacun a ses propres sons.',
      segmented('s-consolestyle', window.OmniConsoleStyle.STYLES.map(x => [x.id, x.label]), window.OmniConsoleStyle.normalize(s.consoleStyle), setConsoleStyle, 'Style de la console'), 'stack');
    // Mode bureau (0.39) : deux cartes (comportement / manette et sons) pour tenir sur plusieurs colonnes ; dans le mode console, une seule carte comme avant.
    const card = setCard('Mode console',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Le mode console passe l\'application en plein écran, avec une grande interface pensée pour une télé : tout se pilote à la manette (ou au clavier). Dans les deux modes, l\'interface s\'adapte toute seule à la résolution de l\'écran, de 720p à 4K.'),
      styleRow,
      switchRow('s-consoleauto', 'Ouvrir en mode console au démarrage', null, !!s.consoleAutoStart, (e) => save({ consoleAutoStart: e.target.checked })),
      switchRow('s-minlaunch', 'Mettre Omni au second plan quand un jeu se lance', 'La fenêtre d\'Omni se réduit pour laisser la place au jeu, et revient devant à la fin de la partie (si le jeu est reconnu).', s.minimizeOnLaunch !== false, (e) => save({ minimizeOnLaunch: e.target.checked })),
      switchRow('s-modeanim', 'Animation entre le mode bureau et le mode console', 'Une petite transition quand tu passes d\'un mode à l\'autre.', s.modeTransition !== false, (e) => save({ modeTransition: e.target.checked })),
      setRow('Durée de la transition', 'Quand tu passes du bureau à la console (ou l\'inverse), le logo d\'Omni s\'anime avec une courte signature sonore : une touche, un clic ou un bouton de manette la passe tout de suite. Elle respecte « Animations réduites » (Options > Accessibilité).', speed, 'stack'),
      tryRow,
      ...(split ? [buttons] : rows.concat([fx, buttons])));
    if (split) {
      const pad = setCard('Manette, sons et fond', ...rows, fx);
      pad.id = 'panel-console-pad';
      card.pad = pad;
    }
    card.id = 'panel-display';
    return card;
  }

  // Affichage (Réglages du mode console) : mêmes cartes que Options > Apparence et Options > Mode console.
  const UI_SCALES = [['tiny', 'Très petite'], ['small', 'Petite'], ['auto', 'Auto'], ['large', 'Grande'], ['xlarge', 'Très grande']];

  function buildDisplayPanel() {
    return h('div', { class: 'page-col' }, buildAppearanceCard(), buildConsoleCard());
  }

  // Mode console : plein écran + grande interface (console.js). Le mode bureau remet la fenêtre comme avant.
  async function setConsole(on, opts) {
    if (S.console === !!on) return;
    if (!hooks.enter) { toast('Le mode console n\'est pas disponible ici.', true); return; }
    await hooks.enter(!!on, opts);
  }

  // Remplit le rapport de synchronisation (Options > Général) à partir des réglages : une ligne par launcher, puis les descriptions et images.
  function paintReport(root) {
    const body = (root || document).querySelector('#report-body');
    if (!body) return;
    clear(body);
    const rep = window.OmniSyncReport.clean(S.settings && S.settings.syncReport);
    if (!rep.steps.length && !rep.enrich) { body.appendChild(h('p', { class: 'status-line' }, 'Aucune synchronisation n\'a encore eu lieu.')); return; }
    if (rep.at) body.appendChild(h('p', { class: 'status-line', style: 'margin:0 0 6px' }, 'Dernière mise à jour : ' + (ago(rep.at) || '') + '.'));
    const line = (cls, label, text, extra) => h('div', { class: 'rep-line ' + cls }, h('span', { class: 'rep-dot', 'aria-hidden': 'true' }), h('div', { class: 'rep-main' }, h('div', { class: 'rep-title' }, label), text ? h('div', { class: 'rep-text' }, text) : null, extra || null));
    for (const st of rep.steps) {
      const warn = st.warnings.length ? h('ul', { class: 'rep-warn' }, st.warnings.map(w => h('li', null, w))) : null;
      // La phrase est traduite entière, puis « Epic : » est retiré du début (le nom est déjà écrit au-dessus).
      const said = st.message ? I18N.tr(st.message) : '';
      const text = said ? (said.startsWith(st.name) && /^\s*:/.test(said.slice(st.name.length)) ? said.slice(st.name.length).replace(/^\s*:\s*/, '') : said) : (st.status === 'skipped' ? 'Rien à synchroniser (pas connecté, ou rien trouvé).' : '');
      body.appendChild(line(st.status, st.name, text, warn));
    }
    if (rep.enrich) {
      const e = rep.enrich;
      const probs = e.problems.length ? h('ul', { class: 'rep-warn' }, e.problems.map(w => h('li', null, w))) : null;
      body.appendChild(line(e.state === 'done' && !e.failed ? 'ok' : 'skipped', 'Descriptions et images', window.OmniSyncReport.enrichLine(e), probs));
    }
  }

  function updateSourcesLive() {
    if (S.view !== 'sources' && S.view !== 'connexion' && !$('#conn-list')) return;
    renderBusy();
    const sync = $('#btn-sync');
    if (sync) sync.disabled = !!S.busy;
    const en = $('#btn-enrich');
    if (en) en.disabled = !!S.busy;
    paintReport();
    const rp = $('#btn-repair');
    if (rp) rp.disabled = !!S.busy;
    const er = $('#enrich-report');
    if (er) {
      const lack = S.games.filter(g => !String(g.description || '').trim() || !(g.genres && g.genres.length)).length;
      er.textContent = S.games.length ? (lack ? plural(lack, 'jeu n\'a ni description ni genre pour l\'instant.', 'jeux n\'ont ni description ni genre pour l\'instant.') : 'Tous les jeux ont une description et des genres.') : '';
    }
    const st = $('#sync-status');
    if (st) {
      const total = S.games.length;
      const withInfo = S.games.filter(g => g.meta && (g.meta.steamChecked || g.meta.titleChecked)).length;
      st.textContent = total ? total + ' jeu' + (total > 1 ? 'x' : '') + ' dans la bibliothèque · infos récupérées pour ' + withInfo + '.' : 'Aucun jeu dans la bibliothèque pour l\'instant.';
    }
  }

  // ---------- Export / import (sauvegarde complète, au choix) ----------

  function partChecklist(parts, opts) {
    const o = opts || {};
    const boxes = [];
    const list = h('div', { class: 'part-list' }, parts.map(p => {
      const off = p.available === false;
      const box = h('input', {
        type: 'checkbox', id: (o.prefix || 'part') + '-' + p.id, 'data-part': p.id,
        checked: !off && (o.checkedIds ? o.checkedIds.includes(p.id) : !!p.defaultOn), disabled: off
      });
      boxes.push(box);
      return h('label', { class: 'part-row' + (off ? ' off' : '') + (p.sensitive ? ' sensitive' : '') },
        box,
        h('span', { class: 'part-text' },
          h('span', { class: 'part-label' }, p.label + (p.count !== undefined ? ' (' + p.count + ')' : '')),
          h('span', { class: 'part-desc' }, p.description)));
    }));
    return { list, selected: () => boxes.filter(b => b.checked && !b.disabled).map(b => b.getAttribute('data-part')) };
  }

  function fmtDateFr(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const p = n => String(n).padStart(2, '0');
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' à ' + p(d.getHours()) + ' h ' + p(d.getMinutes());
  }

  async function openExportModal() {
    const info = await call('backupInfo');
    if (!info || !info.ok) { toast('L\'export n\'est pas disponible.', true); return; }
    let folder = info.folder;
    let loginAsked = false;
    const checks = partChecklist(info.parts, { prefix: 'exp' });
    const folderInput = h('input', { id: 'exp-folder', class: 'input', value: folder, readonly: 'readonly', 'aria-label': 'Dossier de destination' });
    const nameLine = h('div', { class: 'status-line', id: 'exp-name' }, 'Nom du fichier : ' + info.fileName);
    const msg = h('div', { class: 'status-line', id: 'exp-msg', 'aria-live': 'polite' });
    const body = h('div', { class: 'export-body' },
      h('p', { class: 'status-line', style: 'margin:0 0 8px' }, 'Choisis ce que tu veux mettre dans la sauvegarde. Tu pourras la remettre sur ce PC ou sur un autre avec « Importer ».'),
      checks.list,
      field('Dossier de destination', h('div', { class: 'input-row' }, folderInput,
        h('button', { type: 'button', class: 'btn small', id: 'exp-browse', onclick: async () => { const r = await call('backupPickFolder'); if (r && r.ok) { folder = r.path; folderInput.value = r.path; } } }, 'Parcourir…')),
        'Par défaut : le Bureau.', 'exp-folder'),
      nameLine, msg);
    openModal({
      title: 'Exporter ma ludothèque', body,
      buttons: [
        { label: 'Fermer', id: 'exp-close' },
        {
          label: 'Exporter', primary: true, id: 'exp-go',
          onClick: async () => {
            const parts = checks.selected();
            if (!parts.length) { msg.textContent = 'Coche au moins une partie à exporter.'; return true; }
            // Les connexions donnent accès aux comptes : on demande une seconde fois, dans la même fenêtre.
            if (parts.includes('login') && !loginAsked) {
              loginAsked = true;
              msg.textContent = 'Attention : avec « Connexion aux boutiques », ce fichier donne accès à tes comptes. Ne le partage avec personne. Clique encore sur « Exporter » pour confirmer, ou décoche cette partie.';
              return true;
            }
            msg.textContent = 'Export en cours…';
            const r = await call('backupExport', { parts, folder });
            msg.textContent = r.message || '';
            if (r.ok) { S.settings.backupDir = r.folder; toast(r.message); call('backupShowFile', r.path); return false; }
            return true;
          }
        }
      ]
    });
  }

  async function openImportFlow() {
    const r = await call('backupPickFile');
    if (!r || r.canceled) return;
    if (!r.ok) { toast(r.message || 'Sauvegarde illisible.', true); return; }
    const checks = partChecklist(r.parts.map(p => Object.assign({ defaultOn: !p.sensitive }, p)), { prefix: 'imp' });
    const msg = h('div', { class: 'status-line', id: 'imp-msg', 'aria-live': 'polite' });
    // 1.0 (audit S2) : les jeux ajoutés à la main apportent un programme à lancer. On les montre avant d'importer, et il faut cliquer deux fois sur « Importer ».
    const side = (r.parts || []).find(p => p.id === 'sideloaded' && p.programTotal > 0);
    let sideConfirmed = false;
    const programs = side ? h('div', { class: 'status-line', id: 'imp-programs', role: 'note', style: 'margin:10px 0 0' },
      h('strong', null, 'Programmes que cette sauvegarde ajoute à lancer (' + side.programTotal + ') :'),
      h('ul', { style: 'margin:6px 0 6px 18px;padding:0;max-height:180px;overflow:auto' }, side.programs.map(x => h('li', { style: 'overflow-wrap:anywhere' }, x.title + ' : ' + x.exe + (x.args ? ' ' + x.args : '')))),
      side.programTotal > side.programs.length ? h('div', null, '… et ' + (side.programTotal - side.programs.length) + ' de plus.') : null,
      h('div', null, 'Omni ne les lance que si tu cliques sur Jouer. N\'importe qu\'une sauvegarde qui vient de toi ou de quelqu\'un de confiance.')) : null;
    // 1.1.10 (audit S1) : « Paramètres des jeux » peut changer le programme et les options d'un jeu : montré ici, appliqué seulement si la case est cochée.
    const gs = (r.parts || []).find(p => p.id === 'gameSettings' && p.launchTotal > 0);
    const launchBox = gs ? h('input', { type: 'checkbox', id: 'imp-launch' }) : null;
    const piece = (label, value) => (value ? h('div', null, h('span', null, label), h('span', null, value)) : null);
    const launch = gs ? h('div', { class: 'status-line', id: 'imp-launch-list', role: 'note', style: 'margin:10px 0 0' },
      h('strong', null, 'Cette sauvegarde veut changer la façon de lancer des jeux (' + gs.launchTotal + ') :'),
      h('ul', { style: 'margin:6px 0 6px 18px;padding:0;max-height:180px;overflow:auto' }, gs.launchChanges.map(x => h('li', { style: 'overflow-wrap:anywhere' },
        h('strong', null, x.title), piece('Programme : ', x.exe), piece('Options : ', x.args), piece('Variables : ', x.env)))),
      gs.launchTotal > gs.launchChanges.length ? h('div', null, '… et ' + (gs.launchTotal - gs.launchChanges.length) + ' de plus.') : null,
      h('label', { class: 'part-row' }, launchBox, h('span', { class: 'part-text' },
        h('span', { class: 'part-label' }, 'Appliquer aussi ces changements'),
        h('span', { class: 'part-desc' }, 'Coche seulement si cette sauvegarde vient de toi. Sinon tout le reste est importé et ces jeux se lancent comme avant.')))) : null;
    const body = h('div', { class: 'export-body' },
      h('p', { class: 'status-line', style: 'margin:0 0 8px', id: 'imp-intro' },
        'Sauvegarde du ' + (fmtDateFr(r.exportedAt) || 'jour inconnu') + (r.appVersion ? ' (version ' + r.appVersion + ')' : '') +
        '. Coche ce que tu veux reprendre : rien n\'est supprimé, les informations de la sauvegarde sont ajoutées ou remplacent celles des mêmes jeux.'),
      checks.list, programs, launch, msg);
    const gsBox = checks.list.querySelector('#imp-gameSettings');
    if (launch && gsBox) {
      const paintLaunch = () => { launch.hidden = !gsBox.checked; };
      gsBox.addEventListener('change', paintLaunch);
      paintLaunch();
    }
    const sideBox = checks.list.querySelector('#imp-sideloaded');
    if (programs && sideBox) {
      const paint = () => { programs.hidden = !sideBox.checked; if (!sideBox.checked) sideConfirmed = false; };
      sideBox.addEventListener('change', paint);
      paint();
    }
    openModal({
      title: 'Importer une sauvegarde', body,
      buttons: [
        { label: 'Annuler', id: 'imp-cancel' },
        {
          label: 'Importer', primary: true, id: 'imp-go',
          onClick: async () => {
            const parts = checks.selected();
            if (!parts.length) { msg.textContent = 'Coche au moins une partie à importer.'; return true; }
            if (side && parts.includes('sideloaded') && !sideConfirmed) {
              sideConfirmed = true;
              msg.textContent = 'Vérifie les programmes listés ci-dessus, puis clique de nouveau sur « Importer » pour confirmer.';
              return true;
            }
            msg.textContent = 'Import en cours…';
            const res = await call('backupApply', parts, { launch: !!(launchBox && launchBox.checked) });
            msg.textContent = res.message || '';
            if (res.ok) { await refresh(); toast(res.message); return false; }
            return true;
          }
        }
      ]
    });
  }

  // 2.1.8 (demandé) : Linux, les blocs « pare-feu » et « liaison Wi-Fi » sous un QR code. Ils servent à « Connecter mon téléphone » et à
  // « Mes choix sur le téléphone » (premier démarrage). « start » quand le code est affiché, « stop » en quittant l'écran.
  function phoneNetHelp() {
    let open = true, wifiTimer = null;
    // 1.4.15 (Linux) : la liaison Wi-Fi directe qui empêche le PC de répondre au téléphone : repérée, et coupée à la demande (mot de passe du système).
    const wifi = h('div', { id: 'phone-wifi', style: 'display:flex;flex-direction:column;gap:8px;align-items:center;text-align:center', hidden: true });
    let wifiBusy = false, wifiSeen = null;
    const wifiAct = async (name, waiting) => {
      wifiBusy = true;
      wifi.replaceChildren(h('p', { class: 'status-line', style: 'margin:0', role: 'status' }, waiting));
      let r;
      try { r = await call(name); } catch (e) { r = { ok: false, message: 'La réparation n\'a pas abouti (détails dans journal.txt).' }; }
      wifiBusy = false;
      if (r && r.message) toast(r.message, !r.ok);
      wifiSeen = null;
      wifiRefresh();
    };
    const wifiRefresh = async () => {
      let w;
      try { w = await call('phoneWifi'); } catch (e) { return; }
      if (!open || wifiBusy || !w) return;
      const now = [w.show, w.peer, w.repaired, fire.dataset.need].join();
      if (now === wifiSeen) return;   // rien n'a changé : les boutons gardent la sélection
      wifiSeen = now;
      wifi.dataset.peer = w.peer && !w.repaired ? '1' : '';
      wifi.hidden = !w.show && !w.peer;
      const text = t => h('p', { style: 'margin:0;line-height:1.5;color:var(--text2)' }, t);
      const fix = () => h('button', { type: 'button', class: 'btn' + (w.peer && !fire.dataset.need ? ' primary' : ''), id: 'phone-wifi-fix', onclick: () => wifiAct('phoneWifiFix', 'Réparation en cours : donne ton mot de passe dans la fenêtre du système. Le Wi-Fi se coupe quelques secondes.') }, 'Réparer la liaison Wi-Fi');
      if (w.repaired) wifi.replaceChildren(text('Réparation Wi-Fi active : la liaison directe avec le téléphone est coupée.'), w.show ? h('button', { type: 'button', class: 'btn', id: 'phone-wifi-undo', onclick: () => wifiAct('phoneWifiUndo', 'Annulation en cours : donne ton mot de passe dans la fenêtre du système.') }, 'Annuler la réparation') : null);
      else if (w.peer && w.show) wifi.replaceChildren(text('Ton Wi-Fi a ouvert une liaison directe avec le téléphone : la prochaine synchro risque d\'échouer.'), fix());
      else if (w.peer) wifi.replaceChildren(text('Ton Wi-Fi a ouvert une liaison directe avec le téléphone. Si la prochaine synchro échoue, coupe puis rallume le Wi-Fi du PC.'));
      else wifi.replaceChildren(text('La synchro marche une fois puis échoue ?'), fix());
      if (w.peer && !w.repaired) wifi.scrollIntoView({ block: 'nearest' });   // petit écran : l'avertissement ne reste pas sous le bord (le QR code reste visible)
    };
    // 2.0 (demandé) : Linux, le pare-feu peut bloquer le téléphone (GLF-OS, NixOS, CachyOS) : un bouton l'ouvre, avec le mot de passe du système.
    const fire = h('div', { id: 'phone-firewall', style: 'display:flex;flex-direction:column;gap:8px;align-items:center;text-align:center', hidden: true });
    const fireAct = async (name, waiting) => {
      fire.replaceChildren(h('p', { class: 'status-line', style: 'margin:0', role: 'status' }, waiting));
      let r;
      try { r = await call(name); } catch (e) { r = { ok: false, message: 'Le pare-feu n\'a pas pu être changé (détails dans journal.txt).' }; }
      if (r && r.message) toast(r.message, !r.ok);
      await fireRefresh();
      wifiRefresh();
    };
    // 2.1.3 (demandé) : le pare-feu d'abord (« Ouvrir le pare-feu »), la réparation Wi-Fi ensuite ; NixOS et GLF OS peuvent le garder ouvert.
    const fireRefresh = async () => {
      let f;
      try { f = await call('phoneFirewall'); } catch (e) { return; }
      if (!open || !f) return;
      fire.hidden = !f.show;
      fire.dataset.need = f.show && !f.opened ? '1' : '';
      if (!f.show) return;
      const text = t => h('p', { style: 'margin:0;line-height:1.5;color:var(--text2)' }, t);
      const small = t => h('p', { style: 'margin:0;line-height:1.45;font-size:13px;color:var(--text2);max-width:46ch' }, t);
      const button = (id, label, name, waiting, main) => h('button', { type: 'button', class: 'btn' + (main ? ' primary' : ''), id, onclick: () => fireAct(name, waiting) }, label);
      const ask = 'Donne ton mot de passe dans la fenêtre du système.';
      const long = 'Donne ton mot de passe dans la fenêtre du système. Le système prépare sa configuration : cela peut prendre plusieurs minutes.';
      const keep = () => (f.canKeep ? [button('phone-firewall-keep', 'Garder le pare-feu ouvert', 'phoneFirewallKeep', long), small('Nécessite un redémarrage pour devenir définitif.'), small('Omni n\'écoute sur ce port que tant que le QR code est affiché.')] : []);
      if (!f.opened) fire.replaceChildren(text('Le téléphone n\'arrive pas à joindre ce PC ? Commence par ouvrir le pare-feu.'), button('phone-firewall-open', 'Ouvrir le pare-feu', 'phoneFirewallOpen', ask, true), ...keep());
      else if (f.kept) fire.replaceChildren(text('Le pare-feu laisse passer le téléphone, même après un redémarrage.'), button('phone-firewall-unkeep', 'Ne plus garder ouvert', 'phoneFirewallUnkeep', long));
      else if (f.kind === 'ufw') fire.replaceChildren(text('Le pare-feu laisse passer le téléphone.'), button('phone-firewall-close', 'Refermer le pare-feu', 'phoneFirewallClose', ask));
      else fire.replaceChildren(text('Pare-feu ouvert jusqu\'au prochain redémarrage.'), ...keep());
    };
    return {
      fire, wifi,
      start() { if (!open) return; fireRefresh().then(wifiRefresh, wifiRefresh); if (!wifiTimer) wifiTimer = setInterval(wifiRefresh, 4000); },
      refresh: wifiRefresh,
      warnPeer() { if (wifi.dataset.peer) toast('Si la prochaine synchro échoue, ouvre le QR code et choisis « Réparer la liaison Wi-Fi ».'); },
      stop() { open = false; clearInterval(wifiTimer); wifiTimer = null; }
    };
  }

  // 1.4.1 (demandé) : « Omni sur Android » : un QR code à scanner. La porte sur le réseau n'est ouverte que le temps de cette fenêtre.
  async function openPhoneModal() {
    const status = h('p', { class: 'status-line', id: 'phone-status', style: 'margin:0;text-align:center', role: 'status' }, 'Préparation du QR code…');
    const qr = h('img', { id: 'phone-qr', alt: 'QR code à scanner avec le téléphone', width: '260', height: '260', style: 'align-self:center;border-radius:12px;background:#fff', hidden: true });
    const line = t => h('p', { style: 'margin:0;line-height:1.5;color:var(--text2)' }, t);
    const act = async name => { const r = await call(name); if (r && !r.canceled && r.message) toast(r.message, !r.ok); return true; };
    let open = true;
    let box = null;
    const net = phoneNetHelp(), { fire, wifi } = net;   // pare-feu et liaison Wi-Fi (Linux)
    // 2.0.1 (demandé) : les livres à envoyer sont choisis à la main (le choix est gardé) ; une barre montre l'avancement.
    const bar = h('progress', { id: 'phone-books-bar', max: '1', value: '0', style: 'width:100%', hidden: true });
    const books = h('div', { id: 'phone-books', style: 'display:flex;flex-direction:column;gap:8px', hidden: true });
    const picked = new Set();
    const keepPicked = () => call('phoneBooksSelect', [...picked]);
    const booksLoad = async () => {
      let r;
      try { r = await call('phoneBooks'); } catch (e) { return; }
      if (!open || !r || !r.books || !r.books.length) return;
      for (const id of r.send || []) picked.add(id);
      const count = h('span', null, '');
      const paint = () => { count.textContent = ' (' + picked.size + ' / ' + r.books.length + ')'; };
      const size = n => (n >= 1048576 ? Math.round(n / 1048576) + ' Mo' : Math.max(1, Math.round(n / 1024)) + ' Ko');
      const boxes = r.books.map(b => {
        const box = h('input', { type: 'checkbox', checked: picked.has(b.id), 'data-book': b.id, onchange: e => { if (e.target.checked) picked.add(b.id); else picked.delete(b.id); paint(); keepPicked(); } });
        return h('label', { class: 'phone-book', style: 'display:flex;gap:10px;align-items:center' }, box,
          h('span', { 'data-notr': '', style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, b.title),
          h('span', { style: 'color:var(--text2);white-space:nowrap' }, b.format.toUpperCase() + ' · ' + size(b.size)));
      });
      const all = on => () => { for (const l of boxes) { const c = l.querySelector('input'); c.checked = on; if (on) picked.add(c.dataset.book); else picked.delete(c.dataset.book); } paint(); keepPicked(); };
      paint();
      books.replaceChildren(h('details', null, h('summary', { style: 'cursor:pointer' }, h('strong', null, 'Livres à envoyer au téléphone'), count),
        h('p', { style: 'margin:8px 0;color:var(--text2)' }, 'Coche avant de scanner. Un livre déjà sur le téléphone n\'est pas renvoyé.'),
        h('div', { style: 'display:flex;gap:8px;margin-bottom:8px' }, h('button', { type: 'button', class: 'btn', onclick: all(true) }, 'Tout cocher'), h('button', { type: 'button', class: 'btn', onclick: all(false) }, 'Tout décocher')),
        h('div', { style: 'display:flex;flex-direction:column;gap:6px;max-height:220px;overflow:auto' }, ...boxes)));
      books.hidden = false;
      books.style.display = choice.reading === false ? 'none' : 'flex';
    };
    // 2.0.1 (demandé) : ce qui se synchronise, coché sous le QR code et gardé.
    const choice = {};
    const parts = h('fieldset', { id: 'phone-choice', style: 'border:1px solid var(--line);border-radius:12px;padding:8px 14px 10px;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:6px 14px', hidden: true },
      h('legend', { style: 'padding:0 6px;color:var(--text2)' }, 'À synchroniser'));
    const choiceLoad = async () => {
      let r;
      try { r = await call('phoneChoice'); } catch (e) { return; }
      if (!open || !r) return;
      Object.assign(choice, r);
      const names = [['cards', 'Cartes'], ['games', 'Liste de jeux'], ['wheels', 'Roues'], ['cats', 'Collections'], ['media', 'Multimédia'], ['reading', 'Lecture']];
      parts.append(...names.map(([key, label]) => h('label', { style: 'display:flex;gap:8px;align-items:center;cursor:pointer' },
        h('input', { type: 'checkbox', 'data-part': key, checked: choice[key], onchange: e => {
          choice[key] = e.target.checked;
          if (key === 'reading') books.style.display = choice.reading ? 'flex' : 'none';
          call('phoneChoiceSet', { [key]: e.target.checked });
        } }), h('span', null, label))));
      parts.hidden = false;
      books.style.display = choice.reading === false || books.hidden ? 'none' : 'flex';
    };
    // 1.4.6 (demandé) : dès que le téléphone a tout reçu, la fenêtre se ferme et un message confirme la lecture et la synchronisation.
    const synced = ev => {
      if (box) box.close();
      net.warnPeer();
      const reads = ev.lectures ? 'Téléphone synchronisé : tes lectures sont à jour.' : 'Téléphone synchronisé.';
      const rest = [ev.games < 0 ? h('span', null, 'Échange réussi : ' + ev.boosters + ' booster(s) reçu(s).')
        : h('span', null, 'Échange réussi : ' + ev.games + ' jeu(x) envoyé(s), ' + ev.boosters + ' booster(s) reçu(s).'),
        ev.oldPhone ? ' ' : null, ev.oldPhone ? h('span', null, 'Application du téléphone ancienne : tout a été synchronisé. Mets-la à jour pour choisir.') : null,
        ev.cards ? ' ' : null, ev.cards ? h('span', null, 'Cartes ajoutées depuis le téléphone : ' + ev.cards + '.') : null,
        ev.wheels ? ' ' : null, ev.wheels ? h('span', null, 'Roues du téléphone ajoutées : ' + ev.wheels + '.') : null,
        ev.books && ev.books.got ? ' ' : null, ev.books && ev.books.got ? h('span', null, 'Livres reçus : ' + ev.books.got + '.') : null,
        ev.books && ev.books.sent ? ' ' : null, ev.books && ev.books.sent ? h('span', null, 'Livres envoyés : ' + ev.books.sent + '.') : null];
      // sur la page Lecture, le site couvre la fenêtre : c'est la Lecture qui affiche le message
      if (S.view === 'lecture') call('lectureNotice', ev.lectures ? 'reads' : 'done');
      else toast(h('span', null, h('strong', null, reads), h('br'), ...rest));
    };
    const off = window.api.onPhone ? window.api.onPhone(ev => {
      if (ev.type === 'done') synced(ev);
      else if (ev.type === 'busy') status.textContent = 'Échange en cours…';
      else if (ev.type === 'books') { bar.hidden = false; bar.max = Math.max(1, ev.total); bar.value = ev.done; status.textContent = 'Transfert des livres : ' + Math.round(100 * ev.done / Math.max(1, ev.total)) + ' %. Garde cette fenêtre ouverte.'; }
      else if (ev.type === 'received') { status.textContent = 'Téléphone synchronisé. La fenêtre va se fermer toute seule.'; if (S.view === 'cartes') showView('cartes'); net.refresh(); }
      else if (ev.type === 'closed') { qr.hidden = true; status.textContent = 'Le code a expiré. Ferme cette fenêtre et rouvre-la.'; }
    }) : null;
    box = openModal({
      title: 'Connecter mon téléphone',
      body: h('div', { style: 'display:flex;flex-direction:column;gap:12px' },
        line('1. Sur le téléphone, ouvre Omni, puis « Mon PC ».'),
        line('2. Le téléphone et ce PC doivent être reliés à la même box.'),
        line(S.platform === 'linux' ? '3. Scanne le code.' : '3. Scanne le code. Si Windows demande une autorisation réseau, accepte pour les réseaux privés.'),
        qr, status, parts, bar, books, fire, wifi),
      buttons: [
        { label: 'Enregistrer un fichier à la place', id: 'btn-phone-export', onClick: () => act('phoneExport') },
        { label: 'Importer le fichier du téléphone', id: 'btn-phone-import', onClick: () => act('phoneImport') },
        { label: 'Fermer', primary: true }
      ],
      onClose: () => { open = false; if (off) off(); net.stop(); call('phoneStop'); }
    });
    let r;
    try { r = await call('phoneStart'); } catch (e) { r = { ok: false, message: e && e.message ? e.message : 'Le QR code n\'a pas pu être préparé.' }; }
    if (!open) { call('phoneStop'); return; }
    if (!r || !r.ok) { status.textContent = (r && r.message) || 'Le QR code n\'a pas pu être préparé.'; return; }
    qr.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(r.svg);
    qr.hidden = false;
    status.textContent = 'En attente du téléphone…';
    await choiceLoad();
    booksLoad();
    net.start();
  }

  function buildBackupPanel() {
    const card = setCard('Sauvegarde et transfert',
      h('p', { class: 'status-line', style: 'margin:0' }, 'Exporte ta ludothèque dans un fichier .zip pour la garder en sécurité ou la reprendre sur un autre PC, au choix : paramètres, temps de jeu, catégories, jeux ajoutés à la main… Tu choisis ce qui est dedans, aussi bien à l\'export qu\'à l\'import.'),
      setRow('Exporter mes réglages et ma bibliothèque', 'Crée un fichier .zip, sur le Bureau par défaut.',
        h('button', { type: 'button', class: 'btn primary', id: 'btn-export', onclick: openExportModal }, 'Exporter…')),
      setRow('Importer une sauvegarde', 'Reprends tout ou partie d\'un fichier .zip.',
        h('button', { type: 'button', class: 'btn', id: 'btn-import', onclick: openImportFlow }, 'Importer…')),
      setRow('Omni sur Android', 'Envoie ta liste de jeux, tes collections, tes roues, tes cartes et tes lectures au téléphone, et reçoit ses cartes, ses roues et ses lectures. Aucun compte ni mot de passe ne part.',
        h('button', { type: 'button', class: 'btn', id: 'btn-phone', onclick: openPhoneModal }, 'Connecter mon téléphone…')));
    card.id = 'panel-backup';
    return card;
  }

  // ---------- Mise à jour d'Omni : barre de progression et fenêtre d'annonce (0.37) ----------
  // Seule l'application installée (.exe) envoie son avancement : le programme pousse l'état à chaque étape (version trouvée, octets reçus, fichier vérifié,
  // installation). Windows ne donne aucune mesure PENDANT l'installation elle-même : la barre est alors « en cours » (animée), sans pourcentage.

  const UPD = { st: null, subs: new Set(), pop: null, dismissed: '', timer: 0 };
  const UPD_STEPS = ['Téléchargement', 'Vérification', 'Installation', 'Redémarrage'];

  const updPct = st => Math.max(0, Math.min(100, Math.round(Number(st && st.progress) || 0)));
  function updLabel(st) {
    switch (st && st.phase) {
      case 'downloading': return 'Téléchargement : ' + updPct(st) + ' %' + (st.total ? ' (' + fmtDisk(st.transferred) + ' sur ' + fmtDisk(st.total) + ')' : '') + (st.speed ? ' · ' + fmtDisk(st.speed) + '/s' : '');
      case 'verifying': return 'Vérification du fichier téléchargé…';
      case 'ready': return 'Téléchargé et vérifié.';
      case 'installing': return 'Installation en cours… Omni va se fermer, puis se rouvrir tout seul dans quelques secondes.';
      default: return '';
    }
  }
  // Barre + ligne de texte. Remplie par updBarSet : on peut la remettre à jour sur place, sans tout redessiner.
  function updBar(st) {
    const fill = h('div', { class: 'upd-fill' });
    const bar = h('div', { class: 'upd-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
    const label = h('div', { class: 'status-line upd-label', 'aria-live': 'polite' });
    const wrap = h('div', { class: 'upd-wrap' }, bar, label);
    updBarSet(wrap, st);
    return wrap;
  }
  function updBarSet(wrap, st) {
    const bar = wrap.querySelector('.upd-bar'), fill = wrap.querySelector('.upd-fill'), label = wrap.querySelector('.upd-label');
    if (!bar || !fill || !label) return;
    const ph = st && st.phase;
    const indeterminate = ph === 'verifying' || ph === 'installing';
    bar.classList.toggle('indeterminate', indeterminate);
    const pct = ph === 'ready' || indeterminate ? (ph === 'ready' ? 100 : 0) : updPct(st);
    fill.style.width = indeterminate ? '' : pct + '%';
    if (indeterminate) bar.removeAttribute('aria-valuenow'); else bar.setAttribute('aria-valuenow', String(pct));
    label.textContent = updLabel(st);
  }

  // Une fenêtre d'annonce n'est montrée qu'une fois par version et par étape (nouvelle version trouvée, puis « prête ») : « Plus tard » ou la croix la ferme.
  const updKey = st => { const v = st && (st.pending || st.available); return v ? v + (st.phase === 'ready' ? ':ready' : ':new') : ''; };

  async function updAct(action) {
    const r = await call('appUpdateAct', action);
    if (r && r.app) { UPD.st = r.app; S.appCache = r.app; for (const f of Array.from(UPD.subs)) f(r.app); updPaintPop(); }
    if (r && !r.ok && r.message) toast(r.message, true);
    return r;
  }

  // Décompte (0.39) : le temps restant vient du programme principal (restartIn) ; on l'affiche seconde par seconde.
  function updStopCount() { if (UPD.countTimer) { clearInterval(UPD.countTimer); UPD.countTimer = 0; } }
  function updStartCount(ms) {
    updStopCount();
    const end = Date.now() + Math.max(0, Number(ms) || 0);
    const tick = () => {
      const box = document.getElementById('upd-count');
      if (!box) { updStopCount(); return; }
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      box.textContent = left > 0 ? 'Redémarrage dans ' + left + ' s' : 'Redémarrage…';
    };
    tick();
    UPD.countTimer = setInterval(tick, 200);
  }

  function updPaintPop() {
    const pop = UPD.pop, st = UPD.st;
    if (!pop || !st) return;
    const v = st.pending || st.available || '';
    const ph = st.phase;
    // Même étape, même version : seule la barre avance (rien n'est redessiné, donc pas de clignotement pendant le téléchargement).
    const counting = ph === 'ready' && st.restartIn > 0;   // 0.39 : décompte avant le redémarrage automatique
    const sig = [ph, v, st.installAfter ? '1' : '0', st.lastError || '', counting ? 'c' : ''].join('|');
    if (pop.sig === sig) { const w = pop.body.querySelector('#upd-progress'); if (w) updBarSet(w, st); return; }
    pop.sig = sig;
    const titles = { available: 'Une mise à jour est disponible', downloading: 'Téléchargement de la mise à jour', verifying: 'Téléchargement de la mise à jour', ready: 'La mise à jour est prête', installing: 'Installation de la mise à jour', error: 'La mise à jour n\'a pas abouti' };
    const title = document.getElementById('modal-title');
    if (title) title.textContent = titles[ph] || 'Mise à jour d\'Omni';
    clear(pop.body);
    updStopCount();
    const later = (label) => h('button', { type: 'button', class: 'btn', id: 'upd-later', onclick: () => pop.close() }, label);
    const acts = [];
    if (ph === 'available') {
      pop.body.appendChild(h('p', { class: 'upd-lead' }, 'La version ', h('strong', null, v), ' d\'Omni est disponible (tu as la version ' + st.installed + ').'));
      if (st.notes) pop.body.appendChild(h('p', { class: 'status-line upd-notes', id: 'upd-notes' }, st.notes));
      pop.body.appendChild(h('p', { class: 'status-line' }, 'Omni la télécharge, la vérifie, puis s\'installe : il se ferme et se rouvre tout seul à la fin.'));
      acts.push(later('Plus tard'), h('button', { type: 'button', class: 'btn primary', id: 'upd-go', onclick: () => updAct('download-install') }, 'Télécharger et installer'));
    } else if (ph === 'downloading' || ph === 'verifying') {
      pop.body.appendChild(h('p', { class: 'upd-lead' }, 'Téléchargement de la version ', h('strong', null, v), '…'));
      const wrap = updBar(st);
      wrap.id = 'upd-progress';
      pop.body.appendChild(wrap);
      pop.body.appendChild(h('p', { class: 'status-line', id: 'upd-note' }, st.installAfter ? 'L\'installation démarrera dès que le téléchargement sera terminé et vérifié.' : 'Tu peux masquer cette fenêtre : le téléchargement continue.'));
      acts.push(later('Masquer'));
      if (!st.installAfter) acts.push(h('button', { type: 'button', class: 'btn primary', id: 'upd-go', onclick: () => updAct('download-install') }, 'Installer dès que c\'est prêt'));
    } else if (ph === 'ready' && counting) {
      // 0.39 : plus de bouton « Redémarrer » : un décompte visible, puis Omni redémarre tout seul. « Annuler » garde la mise à jour pour la prochaine fermeture.
      pop.body.appendChild(h('p', { class: 'upd-lead' }, 'La version ', h('strong', null, v), ' est téléchargée et vérifiée.'));
      pop.body.appendChild(h('div', { class: 'upd-count', id: 'upd-count', role: 'timer', 'aria-live': 'polite' }));
      pop.body.appendChild(h('p', { class: 'status-line' }, 'Omni va se fermer puis se rouvrir tout seul. Tu peux annuler : la mise à jour s\'installera alors quand tu fermeras Omni.'));
      acts.push(h('button', { type: 'button', class: 'btn primary', id: 'upd-cancel', onclick: () => updAct('cancel-restart') }, 'Annuler le redémarrage'));
      updStartCount(st.restartIn);
    } else if (ph === 'ready') {
      pop.body.appendChild(h('p', { class: 'upd-lead' }, 'La version ', h('strong', null, v), ' est téléchargée et vérifiée.'));
      pop.body.appendChild(h('p', { class: 'status-line' }, 'Omni va se fermer puis se rouvrir tout seul. Avec « Plus tard », elle s\'installera quand tu fermeras Omni.'));
      acts.push(later('Plus tard'), h('button', { type: 'button', class: 'btn primary', id: 'upd-install', onclick: () => updAct('install') }, 'Redémarrer et installer'));
    } else if (ph === 'installing') {
      pop.body.appendChild(h('p', { class: 'upd-lead' }, 'Installation de la version ', h('strong', null, v), '…'));
      const wrap = updBar(st);
      wrap.id = 'upd-progress';
      pop.body.appendChild(wrap);
      pop.body.appendChild(h('p', { class: 'status-line' }, 'Ne ferme pas ton PC pendant ce temps. Omni se rouvre tout seul quand c\'est fini.'));
    } else if (ph === 'error') {
      pop.body.appendChild(h('p', { class: 'upd-lead' }, 'Un problème est survenu : ' + String(st.lastError || 'erreur inconnue').replace(/^(vérification|téléchargement|installation) impossible \(|\)$/g, '') + '.'));
      acts.push(later('Fermer'), h('button', { type: 'button', class: 'btn primary', id: 'upd-retry', onclick: () => updAct(st.available ? 'download-install' : 'check') }, 'Réessayer'));
    } else {
      pop.body.appendChild(h('p', { class: 'upd-lead' }, 'Omni est à jour.'));
      acts.push(later('Fermer'));
    }
    // Les quatre étapes : Téléchargement · Vérification · Installation · Redémarrage
    if (ph === 'downloading' || ph === 'verifying' || ph === 'ready' || ph === 'installing') {
      const now = ph === 'downloading' ? 0 : ph === 'verifying' ? 1 : ph === 'installing' ? 2 : -1;
      const done = ph === 'downloading' ? -1 : ph === 'verifying' ? 0 : 1;
      pop.body.insertBefore(h('ol', { class: 'upd-steps', id: 'upd-steps' }, UPD_STEPS.map((t, i) => h('li', { 'data-state': i <= done ? 'done' : i === now ? 'now' : 'todo' }, t))), pop.body.children[1] || null);
    }
    if (acts.length) pop.body.appendChild(h('div', { class: 'upd-actions' }, acts));
  }

  function updOpen() {
    const body = h('div', { class: 'upd-pop', id: 'upd-pop' });
    const m = openModal({
      title: 'Mise à jour d\'Omni', body, buttons: [],
      onClose: () => {
        const st = UPD.st;
        updStopCount();
        if (st && st.phase === 'ready' && st.restartIn > 0) call('appUpdateAct', 'cancel-restart');   // fermer la fenêtre pendant le décompte l'annule : jamais de redémarrage par surprise
        if (st && st.phase !== 'installing') UPD.dismissed = updKey(st);
        UPD.pop = null;
      }
    });
    UPD.pop = { body, close: m.close };
    updPaintPop();
  }

  // Ouvre la fenêtre d'annonce quand une version est trouvée (bureau seulement ; le mode console ne reçoit que la notification de Windows).
  function updMaybeOpen() {
    const st = UPD.st;
    if (!st || UPD.pop || S.console || st.mode !== 'exe' || !st.supported) return;
    if (!['available', 'downloading', 'verifying', 'ready', 'installing'].includes(st.phase)) return;
    const key = updKey(st);
    if (!key || UPD.dismissed === key) return;
    if (document.querySelector('#modal-root .modal')) return;   // une autre fenêtre est ouverte : on attend qu'elle soit fermée
    updOpen();
  }

  function updStart() {
    if (window.api && window.api.onAppUpdate) {
      window.api.onAppUpdate(st => {
        if (!st) return;
        UPD.st = st;
        S.appCache = st;
        for (const f of Array.from(UPD.subs)) f(st);
        if (UPD.pop) updPaintPop(); else updMaybeOpen();
        // Un décompte de redémarrage n'a de sens que si la fenêtre d'annonce l'affiche : sinon (mode console, autre fenêtre ouverte), on l'annule (installation à la fermeture).
        if (st.phase === 'ready' && st.restartIn > 0 && !UPD.pop) call('appUpdateAct', 'cancel-restart');
      });
    }
    call('appUpdateStatus').then(r => { if (r && r.app) { UPD.st = r.app; updMaybeOpen(); } });
    UPD.timer = setInterval(updMaybeOpen, 2500);
  }

  // ---------- Outils de connexion (Legendary, gogdl, Nile) : dans Options ----------

  function buildToolsPanel() {
    const toolList = h('div', { class: 'conn-list', id: 'tools-list' });
    const toolMsg = h('div', { class: 'status-line', id: 'tools-msg', 'aria-live': 'polite' });
    let toolBusy = false;
    const toolAction = async (fn, working) => {
      if (toolBusy) return;
      toolBusy = true;
      toolMsg.textContent = working;
      drawTools(S.toolsCache || []);
      const res = await fn();
      toolBusy = false;
      if (res && res.tools) S.toolsCache = res.tools;
      toolMsg.textContent = res && res.message ? res.message : '';
      if (toolList.isConnected) drawTools(S.toolsCache || []);
    };
    function toolText(t) {
      if (t.state === 'unsupported') return 'Pas disponible pour ce système.';
      if (t.state === 'absent') return 'Pas encore installé. Version prévue : ' + (t.target || t.validated) + '.';
      if (t.state === 'update') return 'Version ' + t.installed + ' installée · la version ' + t.target + ' est prête à être installée.';
      if (t.held) return 'Version ' + t.installed + ' installée · la version ' + t.held + ' est mise de côté.';
      return 'Version ' + t.installed + ' installée · à jour.';
    }
    // 2.0.1 : la liste des versions publiées. Une version plus ancienne demande une confirmation (elle bloque les mises à jour).
    function chooseVersion(t) {
      const body = h('div', { class: 'tool-versions-list' }, h('p', { class: 'status-line' }, 'Recherche des versions sur GitHub…'));
      const modal = openModal({ title: t.label + ' — choisir une version', body, buttons: [{ label: 'Fermer' }] });
      call('toolsVersions', t.name).then(res => {
        if (!body.isConnected) return;
        clear(body);
        if (!res || !res.ok || !res.versions || !res.versions.length) {
          body.appendChild(h('p', { class: 'status-line' }, (res && res.message) || 'Aucune version n\'est proposée pour le moment.'));
          return;
        }
        body.appendChild(h('p', { class: 'status-line' }, 'La version précédente reste sur l\'ordinateur : « Revenir à la version… » la remet.'));
        for (const v of res.versions) {
          const marks = [v.installed ? 'installée' : '', v.latest ? 'la plus récente' : 'plus ancienne : les mises à jour seront bloquées'].filter(Boolean);
          let armed = v.latest;
          const button = h('button', { type: 'button', class: 'btn tool-pick', 'data-version': v.version, disabled: v.installed, onclick: () => {
            if (!armed) { armed = true; button.textContent = 'Confirmer'; return; }
            modal.close();
            toolAction(() => call('toolsInstallVersion', t.name, v.version), 'Téléchargement et vérification de ' + t.label + '…');
          } }, 'Installer');
          body.appendChild(h('div', { class: 'tool-version-row' },
            h('div', { class: 'conn-info' }, h('div', { class: 'conn-name', 'data-notr': '', text: v.version + (v.date ? ' · ' + v.date : '') }),
              h('div', { class: 'status-line' }, marks.join(' · '))),
            button));
        }
        const first = body.querySelector('.tool-pick:not([disabled])');
        if (first) first.focus();
      });
    }
    function drawTools(tools) {
      clear(toolList);
      for (const t of tools) {
        const info = h('div', { class: 'conn-info' },
          h('div', { class: 'conn-name' }, t.label + ' — ' + t.usedFor),
          h('div', { class: 'status-line', 'data-tool-state': t.state }, toolText(t)));
        if (t.locked && t.installed) info.appendChild(h('div', { class: 'status-line tool-locked' }, 'Mises à jour bloquées.'));
        if (t.lastError) info.appendChild(h('div', { class: 'status-line' }, 'Dernier message : ' + t.lastError));
        const actions = h('div', { class: 'conn-actions' });
        if (t.installable) {
          actions.appendChild(h('button', {
            type: 'button', class: 'btn primary tool-install', disabled: toolBusy,
            onclick: () => toolAction(() => call('toolsInstall', t.name), 'Téléchargement et vérification de ' + t.label + '…')
          }, t.installed ? 'Mettre à jour' : 'Installer'));
        }
        if (t.installed) {
          // 1.1.3 (demandé) : bloquer les mises à jour de cet outil (bouton « bascule »).
          actions.appendChild(h('button', {
            type: 'button', class: 'btn tool-lock', 'aria-pressed': t.locked ? 'true' : 'false', disabled: toolBusy,
            onclick: () => toolAction(() => call('toolsLock', t.name, !t.locked), '…')
          }, t.locked ? 'Débloquer les mises à jour' : 'Bloquer les mises à jour'));
        }
        if (t.supported) {
          // 2.0.1 (demandé) : la dernière version ou une version précédente, au choix.
          actions.appendChild(h('button', { type: 'button', class: 'btn tool-versions', disabled: toolBusy, onclick: () => chooseVersion(t) }, 'Choisir une version…'));
        }
        if (t.previous) {
          actions.appendChild(h('button', {
            type: 'button', class: 'btn tool-rollback', disabled: toolBusy,
            onclick: () => toolAction(() => call('toolsRollback', t.name), 'Retour à la version précédente…')
          }, 'Revenir à la version ' + t.previous));
        }
        toolList.appendChild(h('div', { class: 'tool-row', 'data-tool': t.name }, info, actions));
      }
    }
    // Moteur de l'application : Electron, qui contient Chromium. La mise à jour est préparée ici et installée au prochain lancement par Demarrer.bat.
    const elBox = h('div', { class: 'tool-row', id: 'electron-row' });
    const elMsg = h('div', { class: 'status-line', id: 'electron-msg', 'aria-live': 'polite' });
    let elBusy = false;
    function electronText(st) {
      if (!st) return 'Lecture de la version…';
      if (!st.supported) return 'Cette installation ne peut pas mettre Electron à jour toute seule (elle n\'est pas lancée avec Demarrer.bat).';
      if (st.pending) return 'Mise à jour vers Electron ' + st.pending + ' préparée : elle s\'installera au prochain lancement avec Demarrer.bat (quelques minutes, une seule fois).';
      if (st.available) return 'Electron ' + st.available + ' est disponible (Chromium se met à jour avec).';
      if (st.newerMajor && st.checked) return 'À jour pour la série ' + String(st.installed).split('.')[0] + '. Une série plus récente existe (Electron ' + st.newerMajor + ') : elle peut changer des comportements, elle n\'est donc pas installée automatiquement.';
      if (st.checked) return 'À jour (dernière version de la série ' + String(st.installed).split('.')[0] + ').';
      return 'Pas encore vérifié. Clique sur « Vérifier les mises à jour ».';
    }
    function drawElectron(st) {
      S.electronCache = st || S.electronCache;
      clear(elBox);
      const cur = S.electronCache;
      const info = h('div', { class: 'conn-info' },
        h('div', { class: 'conn-name' }, 'Electron et Chromium — le moteur d\'affichage de l\'application'),
        h('div', { class: 'status-line', id: 'electron-versions' }, cur ? 'Electron ' + cur.installed + ' · Chromium ' + (cur.chrome || '?') : ''),
        h('div', { class: 'status-line', id: 'electron-state', 'data-electron-state': !cur ? 'loading' : cur.pending ? 'pending' : cur.available ? 'available' : cur.checked ? 'uptodate' : 'unknown' }, electronText(cur)));
      if (cur && cur.lastError) info.appendChild(h('div', { class: 'status-line' }, 'Dernier message : ' + cur.lastError));
      const actions = h('div', { class: 'conn-actions' });
      if (cur && cur.supported && cur.available && !cur.pending) {
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-electron-schedule', disabled: elBusy,
          onclick: () => elAction(() => call('electronSchedule'), 'Préparation…') }, 'Préparer la mise à jour'));
      }
      if (cur && cur.pending) {
        actions.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-electron-cancel', disabled: elBusy,
          onclick: () => elAction(() => call('electronCancel'), 'Annulation…') }, 'Annuler la mise à jour'));
      }
      elBox.appendChild(info);
      elBox.appendChild(actions);
    }
    async function elAction(fn, working) {
      if (elBusy) return;
      elBusy = true;
      elMsg.textContent = working;
      drawElectron();
      let res = null;
      try { res = await fn(); } catch (e) { res = { ok: false, message: 'Erreur : ' + (e && e.message ? e.message : e) }; }
      elBusy = false;
      if (res && res.electron) S.electronCache = res.electron;
      elMsg.textContent = res && res.message ? res.message : '';
      if (elBox.isConnected) drawElectron();
    }
    // Omni lui-même : flux https configuré dans les réglages ; téléchargé et vérifié en arrière-plan, mis en place au prochain lancement.
    const appBox = h('div', { class: 'tool-row', id: 'app-row' });
    function appText(st) {
      if (!st) return 'Lecture de la version…';
      if (st.mode === 'exe') {
        // Application installée avec l'installateur .exe : les versions viennent de la page « Releases » du projet sur GitHub.
        if (st.phase === 'installing') return 'Installation de la version ' + (st.pending || st.available) + ' en cours : Omni va se fermer puis se rouvrir tout seul.';
        if (st.pending) return 'La version ' + st.pending + ' est téléchargée et vérifiée : elle s\'installe quand tu fermes Omni, ou tout de suite avec le bouton ci-dessous.';
        if (st.available && !st.busy && !st.progress && st.phase === 'available') return 'La version ' + st.available + ' est disponible. Clique sur le bouton ci-dessous pour la télécharger et l\'installer.';
        if (st.available) return 'La version ' + st.available + ' est disponible' + (st.busy || st.progress ? ' : téléchargement en cours' + (st.progress ? ' (' + st.progress + ' %)' : '') + '…' : '.');
        if (st.lastError) return 'La dernière vérification n\'a pas abouti : ' + st.lastError.replace(/^vérification impossible \(|\)$/g, '') + '.';
        if (st.checked) return 'À jour. Les nouvelles versions sont téléchargées toutes seules depuis GitHub.';
        return 'Pas encore vérifié. Clique sur « Vérifier les mises à jour ».';
      }
      if (!st.supported) return isLinux() ? 'Cette façon d\'ouvrir Omni ne permet pas la mise à jour automatique (elle marche quand l\'AppImage est ouverte directement) : télécharge la nouvelle AppImage sur la page Releases du projet sur GitHub.' : 'Cette installation ne peut pas se mettre à jour toute seule (elle n\'est pas lancée avec Demarrer.bat).';
      if (st.pending) return 'La version ' + st.pending + ' est téléchargée et vérifiée : elle se met en place toute seule au prochain démarrage, en quelques secondes.';
      if (!st.feed) return 'Aucune adresse de mise à jour indiquée (voir ci-dessous). Sans elle, il n\'y a rien à télécharger.';
      if (st.available) return 'La version ' + st.available + ' est disponible' + (st.busy ? ' : téléchargement en cours…' : '.');
      if (st.checked) return 'À jour.';
      return 'Pas encore vérifié. Clique sur « Vérifier les mises à jour ».';
    }
    let feedRow = null;
    const updDrawKey = st => st ? [st.phase, st.available, st.pending, st.lastError, st.installAfter, st.checkedAt].join('|') : '';
    function drawApp(st) {
      S.appCache = st || S.appCache;
      clear(appBox);
      const cur = S.appCache;
      const info = h('div', { class: 'conn-info' },
        h('div', { class: 'conn-name' }, 'Omni — l\'application elle-même'),
        h('div', { class: 'status-line', id: 'app-version' }, cur ? 'Version ' + cur.installed + (packName() ? ' · ' + packName() : '') : ''),
        h('div', { class: 'status-line', id: 'app-state', 'data-app-state': !cur ? 'loading' : cur.pending ? 'pending' : cur.available ? 'available' : cur.checked ? 'uptodate' : 'unknown' }, appText(cur)));
      if (cur && cur.lastError && cur.mode !== 'exe') info.appendChild(h('div', { class: 'status-line' }, 'Dernier message : ' + cur.lastError));
      if (cur && cur.checkedAt) info.appendChild(h('div', { class: 'status-line', id: 'app-lastcheck' }, 'Dernière recherche : ' + (ago(new Date(cur.checkedAt).toISOString()) || 'à l\'instant') + '.'));
      // 0.37 : barre de progression du téléchargement, puis de l'installation (application installée seulement)
      if (cur && cur.mode === 'exe' && ['downloading', 'verifying', 'installing'].includes(cur.phase)) {
        const wrap = updBar(cur);
        wrap.id = 'app-progress';
        info.appendChild(wrap);
      }
      appBox.appendChild(info);
      appBox._key = updDrawKey(cur);
      // Seule l'application installée (.exe) a ce bouton, et seulement quand la nouvelle version est déjà téléchargée et vérifiée.
      if (cur && cur.mode === 'exe' && cur.pending && cur.phase !== 'installing') {
        appBox.appendChild(h('div', { class: 'conn-actions' },
          h('button', { type: 'button', class: 'btn primary', id: 'btn-app-install',
            onclick: async () => { const r = await call('appInstallNow'); if (r && r.message) feedMsg.textContent = r.message; if (r && r.app && appBox.isConnected) drawApp(r.app); } },
            'Redémarrer et installer')));
      } else if (cur && cur.mode === 'exe' && cur.phase === 'available') {
        // Téléchargement automatique coupé : on le lance d'ici (puis l'installation suit dès que le fichier est vérifié).
        appBox.appendChild(h('div', { class: 'conn-actions' },
          h('button', { type: 'button', class: 'btn primary', id: 'btn-app-download', onclick: () => updAct('download-install') }, 'Télécharger et installer')));
      }
      appBox.appendChild(h('div', { class: 'conn-actions' },
        h('button', { type: 'button', class: 'btn', id: 'btn-whatsnew', onclick: () => openWhatsNew(true) }, 'Voir les nouveautés de cette version'),
        h('button', { type: 'button', class: 'btn', id: 'btn-old-versions', title: 'Si une mise à jour pose problème : réinstalle une version d\'avant par-dessus. Tes données sont gardées.', onclick: () => call('openOldVersions') }, 'Versions précédentes')));
      // L'adresse de flux ne sert qu'à la version « dossier » : avec l'installateur, tout passe par GitHub.
      const exe = !!(cur && cur.mode === 'exe');
      for (const el of [feedRow, feedMsg]) if (el) el.style.display = exe ? 'none' : '';
    }
    const feedInput = h('input', {
      type: 'url', id: 'update-feed', class: 'input', value: S.settings.updateFeedUrl || '', placeholder: 'https://…/omni-gaming.json', spellcheck: 'false', autocomplete: 'off', style: 'min-width:260px;flex:1'
    });
    const feedMsg = h('div', { class: 'status-line', id: 'update-feed-msg', 'aria-live': 'polite' });
    const saveFeed = async () => {
      const wanted = feedInput.value.trim();
      const res = await call('saveSettings', { updateFeedUrl: wanted });
      const saved = res && typeof res.updateFeedUrl === 'string' ? res.updateFeedUrl : (res && res.settings && typeof res.settings.updateFeedUrl === 'string' ? res.settings.updateFeedUrl : '');
      S.settings.updateFeedUrl = saved;
      feedInput.value = saved;
      feedMsg.textContent = saved ? 'Adresse enregistrée.' : (wanted ? 'Adresse refusée : seules les adresses https sont acceptées.' : 'Adresse effacée.');
      call('appUpdateStatus').then(r => { if (r && r.app && appBox.isConnected) drawApp(r.app); });
    };
    const checkMsg = h('div', { class: 'status-line', id: 'check-msg', 'aria-live': 'polite' });
    const toolsCard = setCard('Outils et connexion',
        h('p', { class: 'status-line', style: 'margin:0' }, 'Epic, GOG, Amazon et Steam (téléchargements) passent par de petits programmes libres (les mêmes que dans Heroic). Ils s\'installent tout seuls au premier démarrage (téléchargés depuis leur site officiel, vérifiés, testés). Omni installe toujours la version la plus récente et garde la précédente : si la nouvelle pose problème, tu peux revenir en arrière.'),
        isLinux() ? h('p', { class: 'status-line', id: 'tools-python-note', style: 'margin:0' }, 'Sur Linux, ces programmes ont besoin de Python. Si ton système n\'en a pas (c\'est le cas de GLF-OS et de NixOS), Omni télécharge le sien, une seule fois (environ 20 Mo, vérifié), dans son propre dossier : rien n\'est installé sur ton système.') : null,
        toolList,
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn primary', id: 'btn-tools-update-all',
            onclick: () => toolAction(() => call('toolsUpdateAll'), 'Recherche et installation des mises à jour des outils…') },
            icon('sync', 18), 'Chercher les mises à jour et installer')),
        toolMsg,
        switchRow('tools-ensure', 'Installer les outils manquants au démarrage', null, S.settings.toolsAutoInstall !== false,
          (e) => { S.settings.toolsAutoInstall = e.target.checked; call('saveSettings', { toolsAutoInstall: e.target.checked }); }),
        switchRow('tools-auto', 'Installer les nouvelles versions automatiquement', 'Une vérification par jour.', S.settings.toolsAutoUpdate !== false,
          (e) => { S.settings.toolsAutoUpdate = e.target.checked; call('saveSettings', { toolsAutoUpdate: e.target.checked }); }));
    const updCard = setCard('Mises à jour d\'Omni',
        appBox,
        switchRow('app-auto', 'Mettre à jour Omni automatiquement', 'Télécharge et vérifie la nouvelle version en arrière-plan (empreinte SHA-256), sans rien te demander. Elle se met en place à la fermeture ou au prochain démarrage d\'Omni ; si quelque chose échoue, l\'ancienne version est remise.', S.settings.appAutoUpdate !== false,
          (e) => { S.settings.appAutoUpdate = e.target.checked; call('saveSettings', { appAutoUpdate: e.target.checked }); }),
        setRow('Rechercher les mises à jour toutes les…', 'Omni cherche discrètement une nouvelle version sur GitHub dès que ce délai est passé. S\'il en trouve une, une fenêtre te le dit.',
          segmented('app-every', [['day', '1 jour'], ['week', '1 semaine'], ['month', '1 mois']], ['day', 'week', 'month'].includes(S.settings.appUpdateEvery) ? S.settings.appUpdateEvery : 'day',
            (v) => { S.settings.appUpdateEvery = v; call('saveSettings', { appUpdateEvery: v }); }, 'Rechercher les mises à jour toutes les'), 'stack'),
        switchRow('app-at-start', 'Rechercher aussi à chaque démarrage', 'Une recherche est lancée quelques secondes après l\'ouverture d\'Omni, quel que soit le délai ci-dessus.', S.settings.appUpdateAtStart !== false,
          (e) => { S.settings.appUpdateAtStart = e.target.checked; call('saveSettings', { appUpdateAtStart: e.target.checked }); }),
        switchRow('app-auto-restart', 'Redémarrer tout seul quand la mise à jour est prête', 'Un décompte de 3 secondes s\'affiche (tu peux l\'annuler), puis Omni se ferme et se rouvre. Jamais pendant une partie, ni en mode console : la mise à jour s\'installe alors quand tu fermes Omni.', S.settings.appAutoRestart !== false,
          (e) => { S.settings.appAutoRestart = e.target.checked; call('saveSettings', { appAutoRestart: e.target.checked }); }),
        feedRow = setRow('Adresse du flux de mise à jour d\'Omni', 'Adresse https d\'un petit fichier .json qui annonce la dernière version (version, adresse du .zip, empreinte SHA-256). Laisse vide si tu n\'en as pas.',
          h('div', { class: 'row', style: 'gap:8px;flex:1;align-items:center' }, feedInput,
            h('button', { type: 'button', class: 'btn', id: 'btn-feed-save', onclick: saveFeed }, 'Enregistrer')), 'stack'),
        feedMsg,
        h('div', { class: 'row' },
          h('button', {
            type: 'button', class: 'btn primary', id: 'btn-tools-check',
            onclick: async () => {
              // Tout en un : vérifie, télécharge et prépare ce qui est plus récent (outils, Electron, Omni). L'application reste utilisable.
              if (toolBusy || elBusy) return;
              toolBusy = true; elBusy = true;
              elMsg.textContent = '';
              UPD.dismissed = '';   // une recherche demandée à la main peut montrer à nouveau la fenêtre d'annonce
              toolMsg.textContent = checkMsg.textContent = 'Vérification, téléchargement et préparation des mises à jour en cours… tu peux continuer à utiliser Omni.';
              drawTools(S.toolsCache || []); drawElectron(); drawApp();
              let res = null;
              try { res = await call('updatesRun'); } catch (e) { res = { ok: false, message: 'Erreur : ' + (e && e.message ? e.message : e) }; }
              toolBusy = false; elBusy = false;
              if (res && res.tools) S.toolsCache = res.tools;
              if (res && res.electron) S.electronCache = res.electron;
              if (res && res.app) S.appCache = res.app;
              toolMsg.textContent = checkMsg.textContent = res && res.message ? res.message : '';
              if (toolList.isConnected) { drawTools(S.toolsCache || []); drawElectron(); drawApp(); }
            }
          }, icon('sync', 18), 'Vérifier les mises à jour'),
          checkMsg));
    const elCard = setCard('Moteur d\'affichage (Electron)',
        elBox,
        switchRow('electron-auto', 'Mettre à jour Electron automatiquement', 'Télécharge à l\'avance les petites mises à jour d\'Electron et de Chromium (même série) pendant que l\'application tourne ; elles se mettent en place au lancement suivant, en quelques secondes.', S.settings.electronAutoUpdate !== false,
          (e) => { S.settings.electronAutoUpdate = e.target.checked; call('saveSettings', { electronAutoUpdate: e.target.checked }); }),
        elMsg);
    const panel = toolsCard;
    // 0.40.3 : rapport de détection des jeux installés (ce qui a été lu sur le PC, retenu, écarté, et pourquoi). Le nom d'utilisateur du PC est masqué.
    const detMsg = h('div', { class: 'status-line', id: 'detect-msg', 'aria-live': 'polite' });
    const showDetectReport = (text) => openModal({
      title: 'Rapport de détection',
      body: [
        h('p', { class: 'status-line', style: 'margin-top:0' }, 'Voici ce qu\'Omni a lu sur ce PC. Tu peux copier ce rapport et le coller dans un message : ton nom d\'utilisateur est remplacé par « <utilisateur> ».'),
        h('pre', { id: 'detect-report-text', style: 'white-space:pre-wrap;user-select:text;font-size:12px;line-height:1.5;max-height:50vh;overflow:auto;margin:0' }, text)
      ],
      buttons: [
        { label: 'Fermer' },
        { label: 'Copier le rapport', primary: true, id: 'detect-report-copy', onClick: async () => { const c = await call('copyText', text); toast(c && c.ok ? 'Rapport copié : tu peux le coller dans un message.' : 'Copie impossible (rapport trop long ou presse-papiers occupé).'); } }
      ]
    });
    // Recherche sur les disques : chaque disque est examiné en lecture seule, à la recherche des petits fichiers que les launchers laissent dans le dossier d'un jeu installé.
    const diskFoldersBox = h('div', { id: 'disk-folders', style: 'display:flex;flex-direction:column;gap:6px;flex:1;min-width:0' });
    const saveDiskFolders = (list) => { S.settings.diskSearchFolders = list; call('saveSettings', { diskSearchFolders: list }); drawDiskFolders(); };
    function drawDiskFolders() {
      const list = Array.isArray(S.settings.diskSearchFolders) ? S.settings.diskSearchFolders : [];
      diskFoldersBox.replaceChildren(...(list.length
        ? list.map((f) => h('div', { class: 'row', style: 'gap:8px;align-items:center' },
            h('span', { style: 'flex:1;min-width:0;word-break:break-all;font-size:13px' }, f),
            h('button', { type: 'button', class: 'btn small', 'aria-label': 'Ne plus examiner ' + f, onclick: () => saveDiskFolders(list.filter(x => x !== f)) }, 'Retirer')))
        : [h('span', { class: 'status-line', style: 'margin:0' }, 'Aucun dossier ajouté : seuls les disques sont examinés.')]));
    }
    drawDiskFolders();
    const detCard = setCard('Détection des jeux installés',
        h('p', { class: 'status-line', style: 'margin:0' }, 'Si un jeu installé n\'apparaît pas comme « installé », lance ce test : Omni relit ton PC (en lecture seule) et te dit, launcher par launcher, ce qu\'il a trouvé, ce qu\'il a écarté et pourquoi.'),
        h('div', { class: 'row' },
          h('button', {
            type: 'button', class: 'btn primary', id: 'btn-detect-test',
            onclick: async (e) => {
              const btn = e.currentTarget;
              btn.disabled = true; detMsg.textContent = 'Lecture du PC en cours…';
              let r = null;
              try { r = await call('detectionTest'); } catch (err) { r = null; }
              btn.disabled = false; detMsg.textContent = '';
              if (!r || !r.ok) { detMsg.textContent = 'Le test n\'a pas pu aller au bout (détails dans journal.txt).'; return; }
              showDetectReport(r.text);
            }
          }, icon('sync', 18), 'Tester la détection des jeux installés'),
          detMsg),
        switchRow('disk-search', 'Chercher aussi sur les autres disques', 'À chaque synchronisation, Omni regarde dans tous tes disques (et les dossiers ci-dessous) si un jeu de ta bibliothèque y est installé sans que son launcher le sache. Lecture seule : rien n\'est écrit, déplacé ni lancé, et aucun jeu n\'est ajouté sans toi.', S.settings.diskSearch !== false,
          (e) => { S.settings.diskSearch = e.target.checked; call('saveSettings', { diskSearch: e.target.checked }); }),
        switchRow('disk-search-net', 'Inclure les disques réseau', 'Les disques réseau (lecteur réseau, NAS) sont ignorés par défaut : ils sont lents et peuvent être éteints. Active ceci seulement si tes jeux y sont.', S.settings.diskSearchNetwork === true,
          (e) => { S.settings.diskSearchNetwork = e.target.checked; call('saveSettings', { diskSearchNetwork: e.target.checked }); }),
        setRow('Dossiers à examiner en plus', 'Un dossier qui contient tes jeux (par exemple ' + (isLinux() ? '/mnt/jeux' : 'D:\\Mes jeux') + ') et que la recherche ne trouverait pas toute seule.',
          h('div', { style: 'display:flex;flex-direction:column;gap:8px;flex:1;min-width:0' }, diskFoldersBox,
            h('div', { class: 'row' },
              h('button', {
                type: 'button', class: 'btn small', id: 'btn-disk-add',
                onclick: async () => {
                  const r = await call('pickDiskFolder');
                  if (!r || !r.ok || !r.path) return;
                  const cur = Array.isArray(S.settings.diskSearchFolders) ? S.settings.diskSearchFolders : [];
                  if (!cur.includes(r.path)) saveDiskFolders(cur.concat(r.path));
                }
              }, 'Ajouter un dossier à examiner…'))), 'stack'),
        h('div', { class: 'row' },
          h('button', {
            type: 'button', class: 'btn', id: 'btn-disk-now',
            onclick: async (e) => {
              const btn = e.currentTarget;
              btn.disabled = true; detMsg.textContent = 'Examen des disques en cours (jusqu\'à 20 secondes par disque)…';
              let r = null;
              try { r = await call('diskSearchNow'); } catch (err) { r = null; }
              btn.disabled = false; detMsg.textContent = '';
              if (!r || !r.ok) { detMsg.textContent = r && r.message ? r.message : 'La recherche n\'a pas pu aller au bout (détails dans journal.txt).'; return; }
              showDetectReport(r.text);
            }
          }, icon('search', 18), 'Examiner les disques maintenant')));
    panel.updCard = updCard; panel.elCard = elCard; panel.detCard = detCard;
    panel.id = 'panel-tools';
    updCard.id = 'panel-updates';
    elCard.id = 'panel-engine';
    drawTools(S.toolsCache || []);
    drawElectron(S.electronCache);
    drawApp(S.appCache);
    // Les étapes du téléchargement arrivent toutes seules : on ne redessine tout que si l'étape change, sinon on avance seulement la barre.
    const onUpd = (st) => {
      if (!appBox.isConnected) { UPD.subs.delete(onUpd); return; }
      if (appBox._key !== updDrawKey(st)) { drawApp(st); return; }
      S.appCache = st;
      const w = appBox.querySelector('#app-progress');
      if (w) updBarSet(w, st);
      const t = appBox.querySelector('#app-state');
      if (t) t.textContent = appText(st);
    };
    UPD.subs.add(onUpd);
    onLeavePage(() => UPD.subs.delete(onUpd));
    call('appUpdateStatus').then(res => {
      if (res && res.app && appBox.isConnected) drawApp(res.app);
    });
    call('electronStatus').then(res => {
      if (res && res.electron && elBox.isConnected) drawElectron(res.electron);
    });
    call('toolsStatus').then(res => {
      if (res && res.tools) S.toolsCache = res.tools;
      if (toolList.isConnected) drawTools(S.toolsCache || []);
    });
    return panel;
  }

  // ---------- Système : configuration du PC (lecture seule) ----------

  function fmtBytesGo(b) {
    const n = Number(b) || 0;
    if (!n) return '';
    const g = n / 1073741824;
    return (g >= 10 ? Math.round(g) : Math.round(g * 10) / 10).toString().replace('.', ',') + '\u00A0Go';
  }

  // Combien d'images par seconde l'application peut-elle afficher ? (compte les rafraîchissements de la page pendant ~1 s)
  function measureRefresh(ms) {
    return new Promise(resolve => {
      let n = 0, t0 = 0, last = 0, finished = false, paced = 0;
      const gaps = [];
      // « Cadence d'Omni » : combien de ces rafraîchissements Omni utilise vraiment pour ses animations (la fréquence de l'écran où se trouve la fenêtre).
      const mine = window.OmniFps ? window.OmniFps.createPacer({ getHz: () => S.displayHz }) : null;
      const end = v => { if (!finished) { finished = true; resolve(v); } };
      const timer = setTimeout(() => end(0), ms + 2500);   // fenêtre cachée : le navigateur suspend les rafraîchissements
      function frame(t) {
        if (finished) return;
        if (!t0) t0 = t; else { n++; gaps.push(t - last); if (!mine || mine.due(t)) paced++; }
        last = t;
        if (t - t0 >= ms) {
          clearTimeout(timer);
          // Cadence « de pointe » : les 10 % d'images les plus rapprochées (sans les pauses dues au chargement de la page).
          const sorted = gaps.slice().sort((a, b) => a - b);
          const fast = sorted.slice(0, Math.max(1, Math.floor(sorted.length / 10)));
          const mean = fast.reduce((a, b) => a + b, 0) / fast.length;
          S.measuredPeak = mean > 0 ? Math.round(1000 / mean) : 0;
          S.measuredPaced = Math.round(paced * 1000 / (t - t0));
          end(Math.round(n * 1000 / (t - t0)));
        } else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }

  // « DDR5-6000 (profil XMP / EXPO actif) » : même texte que la copie de la configuration (core/sysinfo.js).
  function ramLabelFr(m) {
    if (!m || !m.speed) return '';
    const note = m.profile === 'actif' ? ' (profil XMP / EXPO actif)'
      : m.profile === 'probable' ? ' (profil XMP / EXPO probablement actif)'
      : m.profile === 'inactif' ? ' (les barrettes sont prévues pour ' + m.ratedSpeed + ' : profil XMP / EXPO peut-être non activé dans le BIOS)'
      : '';
    return ' · ' + (m.type ? m.type + '-' : '') + m.speed + note;
  }

  // Page « Système » : en mode console, c'est une page à part (comme avant) ; en mode bureau (0.32), c'est l'onglet « Système » des Options.
  function renderSystem() {
    const main = $('#main');
    main.appendChild(pageHead('Système', 'La configuration de ce PC, pour savoir ce que tes jeux peuvent demander. Rien n\'est modifié.', undefined, [systemLogButton()]));
    main.appendChild(buildSystemPanel());
  }
  // 1.1.3 : import d'un autre logiciel.
  async function runImport(name) {
    const r = await call(name);
    if (r.canceled) return;
    if (r.ok) await refresh();
    toast(r.message, !r.ok);
  }
  // 1.1.3 : réglages partagés entre appareils par un dossier (OneDrive, Syncthing, clé USB…).
  // 1.1.3 (demandé) : « Chercher les anciens dossiers » : copie au nouvel endroit, l'ancien n'est jamais supprimé.
  function oldDirsControl() {
    const out = h('div', { class: 'status-line', id: 'old-dirs-out', 'aria-live': 'polite', style: 'margin:0' });
    const actions = h('div', { class: 'row', id: 'old-dirs-actions' });
    const look = async () => {
      actions.replaceChildren();
      const r = await call('oldDirsInfo');
      if (!r || !r.ok || !r.old) { out.textContent = I18N.t('La recherche n\'a pas marché.'); return; }
      if (!r.old.length) { out.textContent = I18N.t('Aucun ancien dossier : tout est déjà au bon endroit.'); return; }
      if (r.currentOld) {
        out.textContent = I18N.t('Omni se sert encore d\'un ancien dossier : {dir}', { dir: r.current });
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-old-move', onclick: async () => {
          if (!await confirmModal('Déplacer vers le nouveau dossier ?', 'Omni va redémarrer et copier tes comptes, tes réglages et ses outils dans le nouveau dossier. L\'ancien est gardé en secours. Cela peut prendre quelques minutes.', 'Déplacer et redémarrer')) return;
          const m = await call('oldDirsMove');
          if (m && !m.ok) toast(m.message, true);
        } }, 'Déplacer vers le nouveau dossier'));
        return;
      }
      out.textContent = I18N.t('Tout est déjà au bon endroit. Ancien dossier gardé en secours (tu peux le supprimer toi-même) : {dir}', { dir: r.old.join(', ') });
      actions.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-old-open', onclick: async () => { const o = await call('oldDirsOpen', 0); if (o && !o.ok) toast(o.message, true); } }, 'Ouvrir l\'ancien dossier'));
    };
    const find = h('button', { type: 'button', class: 'btn', id: 'btn-old-find', onclick: look }, 'Chercher les anciens dossiers');
    return h('div', { class: 'old-dirs' }, find, out, actions);
  }

  function buildSyncCard() {
    const where = h('p', { class: 'status-line', id: 'sync-where', style: 'margin:0' });
    const paint = () => {
      const dir = S.settings.syncDir || '';
      where.textContent = dir ? 'Dossier : ' + dir : 'Aucun dossier choisi.';
      now.hidden = !dir;
      stop.hidden = !dir;
    };
    const run = async (name) => {
      const r = await call(name);
      if (r && r.canceled) return;
      await refresh();
      paint();
      if (r && r.message) toast(r.message, !r.ok);
    };
    const pick = h('button', { type: 'button', class: 'btn', id: 'btn-sync-pick', onclick: () => run('syncPickDir') }, 'Choisir un dossier');
    const now = h('button', { type: 'button', class: 'btn', id: 'btn-sync-now', onclick: () => run('syncNow') }, 'Synchroniser maintenant');
    const stop = h('button', { type: 'button', class: 'btn', id: 'btn-sync-stop', onclick: () => run('syncStop') }, 'Arrêter');
    const card = setCard('Réglages sur plusieurs appareils',
      explain('Choisis le même dossier sur tes appareils (OneDrive, Syncthing, clé USB…) : préférences, favoris, notes, suivi et catégories sont partagés, sans serveur. Les connexions, les clés et les chemins des jeux ne sont jamais copiés.', 'p', { class: 'status-line', style: 'margin:0' }),
      where,
      h('div', { class: 'row' }, pick, now, stop));
    card.id = 'panel-sync';
    paint();
    return card;
  }
  // 1.1.3 (demandé) : effacer journal.txt (après confirmation).
  function clearLogButton(id, cls) {
    return h('button', {
      type: 'button', class: cls || 'btn', id,
      onclick: async () => {
        if (!(await confirmModal('Effacer le journal ?', 'Tout ce qui est écrit dans journal.txt sera effacé. Utile avant de refaire un problème : le journal ne contiendra que la suite.', 'Effacer', true))) return;
        const r = await call('clearLog');
        toast(r && r.ok ? 'Journal effacé. S\'il était ouvert dans un éditeur, ferme-le puis rouvre-le.' : (r && r.message) || 'Impossible d\'effacer le journal.', !(r && r.ok));
      }
    }, 'Effacer le journal');
  }
  function systemLogButton() {
    return h('div', { class: 'row' },
      h('button', {
        type: 'button', class: 'btn', id: 'btn-open-log',
        onclick: async () => { const r = await call('openLog'); if (r && !r.ok) toast(r.message || 'Impossible d\'ouvrir le journal.', true); }
      }, 'Voir le journal'),
      clearLogButton('btn-clear-log'));
  }
  // Le contenu de la page Système (écrans, fluidité, machine, stockage) dans un conteneur, prêt à être posé dans une page ou un onglet.
  // 2.1.1 (demandé : options rangées) : « parts » choisit les cartes montrées (écrans, fluidité, machine, stockage).
  function buildSystemPanel(withIntro, parts) {
    const show = k => !parts || parts.includes(k);
    const main = h('div', { class: 'sys-panel', id: show('machine') ? 'sys-panel' : 'sys-screens-panel' });
    if (withIntro) main.appendChild(h('div', { class: 'sys-intro' },
      h('p', { class: 'status-line', style: 'margin:0' }, 'La configuration de ce PC, pour savoir ce que tes jeux peuvent demander. Rien n\'est modifié.'),
      systemLogButton()));
    const save = async (patch) => { Object.assign(S.settings, patch); return call('saveSettings', patch); };
    const loading = () => h('div', { class: 'status-line' }, 'Lecture de la configuration…');

    // Cartes : deux colonnes. Les données du PC arrivent un peu après (lecture du système), les cartes sont déjà là.
    const screensBody = h('div', { class: 'screen-list', id: 'sys-screens' }, loading());
    const fluidBody = h('div', { class: 'fluid-body' }, loading());
    const machineBody = h('div', { class: 'kv', id: 'sys-machine' }, loading());
    const machineFoot = h('div', { class: 'machine-foot' });
    const storageList = h('div', { id: 'storage-list', class: 'disk-list', 'aria-live': 'polite' });
    const storageBtn = h('button', { type: 'button', class: 'btn', id: 'btn-storage', onclick: () => loadStorageInto(storageList, storageBtn) }, 'Actualiser');
    // Stockage (déplacé depuis Options en 0.18) : disques, espace libre, place prise par les jeux Steam et Epic, rappel avant installation.
    const storageCard = setCard('Stockage',
      explain('Tes disques, leur espace libre, et la place prise par les jeux Steam et Epic installés. Pour tous les launchers (Steam, Epic, GOG, Amazon, EA, Battle.net), c\'est le launcher du jeu qui s\'ouvre et te demande le disque : Omni te montre juste avant la place disponible.', 'p', { class: 'status-line', style: 'margin:0' }),
      storageList,
      switchRow('s-instdlg', 'Rappeler l\'espace disponible avant d\'installer un jeu', null, S.settings.installDialog !== false, (e) => save({ installDialog: e.target.checked })),
      h('div', { class: 'row' }, storageBtn));
    storageCard.id = 'panel-storage';
    const screensCard = setCard('Écrans', screensBody);
    screensCard.id = 'panel-screens';
    const fluidCard = setCard('Fluidité', fluidBody);
    fluidCard.id = 'panel-fluid';
    const machineCard = setCard('Machine', machineBody, machineFoot);
    machineCard.id = 'panel-machine';
    const left = [show('screens') ? screensCard : null, show('fluid') ? fluidCard : null].filter(Boolean);
    const right = [show('machine') ? machineCard : null, show('storage') ? storageCard : null].filter(Boolean);
    main.appendChild(h('div', { class: 'page-cols two', id: show('machine') ? 'sys-box' : 'sys-screens-box' },
      (left.length && right.length ? [left, right] : (left.length ? left : right).map(c => [c])).map(col => h('div', { class: 'page-col' }, col))));
    if (show('storage')) loadStorageInto(storageList, storageBtn);

    call('systemInfo').then(r => {
      if (!main.isConnected) return;
      clear(screensBody); clear(fluidBody); clear(machineBody);
      if (!r || !r.ok) {
        const msg = (r && r.message) || 'Configuration illisible.';
        screensBody.appendChild(h('div', { class: 'status-line' }, msg));
        fluidBody.appendChild(h('div', { class: 'status-line' }, msg));
        machineBody.appendChild(h('div', { class: 'status-line' }, msg));
        return;
      }
      const i = r.info;

      // Écrans : un par moniteur, avec une pastille sur celui où se trouve la fenêtre.
      const here = i.app && i.app.windowScreen && i.app.windowScreen.index;
      if (!i.screens.length) screensBody.appendChild(h('div', { class: 'status-line' }, 'Aucun écran détecté.'));
      i.screens.forEach((sc, n) => {
        const pct = sc.scale && sc.scale !== 1 ? Math.round(sc.scale * 100) : 100;
        const scaleTxt = isLinux() ? 'Échelle du bureau : ' + pct + ' %' : 'Échelle de Windows : ' + pct + ' %';   // 1.4.11 : sous Linux, ce n'est pas Windows
        screensBody.appendChild(h('div', { class: 'screen-row', 'data-screen': String(n + 1) },
          h('span', { class: 'screen-num', 'aria-hidden': 'true' }, String(n + 1)),
          h('div', { class: 'set-text' },
            h('div', { class: 'set-title', id: 'sys-screen-' + n }, sc.width + '×' + sc.height + (sc.hz > 0 ? ' · ' + sc.hz + ' Hz' : '')),
            h('div', { class: 'set-desc' }, (i.screens.length > 1 ? 'Écran ' + (n + 1) + ' · ' : '') + scaleTxt)),
          here === n + 1 ? h('span', { class: 'chip-ok', 'data-here': '1' }, 'Fenêtre ici') : null));
      });

      // Fluidité : la mesure compte les rafraîchissements de la page ; elle dépend de l'écran où se trouve la fenêtre.
      const fps = h('div', { class: 'fps-num display', id: 'sys-fps', 'aria-hidden': 'true' }, '…');
      const hzEl = h('div', { class: 'set-desc', id: 'sys-hz', style: 'margin:0' }, 'Mesure en cours…');
      const runMeasure = async () => {
        hzEl.textContent = 'Mesure en cours…';
        fps.textContent = '…';
        const hz = await measureRefresh(1500);
        if (!hzEl.isConnected) return;
        let cur = i.app && i.app.windowScreen;
        try { const f = await call('systemInfo'); if (f && f.ok && f.info.app && f.info.app.windowScreen) cur = f.info.app.windowScreen; } catch (e) { /* on garde l'écran lu au départ */ }
        S.measuredHz = hz;
        S.measuredScreen = cur;
        const scr = cur && cur.index ? ' sur l\'écran ' + cur.index + (cur.hz ? ' (' + cur.hz + ' Hz)' : '') : '';
        const wanted = cur && cur.hz ? cur.hz : Math.max.apply(null, [0].concat(i.screens.map(sc => sc.hz || 0)));
        const mine = S.measuredPaced || 0;
        fps.textContent = hz ? String(mine || hz) : '—';
        if (!hz) { hzEl.textContent = 'Mesure impossible (la fenêtre doit être au premier plan).'; return; }
        // Deux chiffres, dits simplement : ce que fait Omni (il suit l'écran) et ce que fait le moteur d'affichage de Windows (qu'Omni ne règle pas).
        hzEl.textContent = 'Fenêtre' + scr + ' : Omni redessine ses animations à environ ' + (mine || hz) + ' images par seconde, la fréquence de cet écran.'
          + (mine && hz > mine * 1.2 && !isLinux() ? ' Le moteur d\'affichage de Windows, lui, tourne à ' + hz + ' images par seconde (il suit l\'écran le plus rapide du PC) : Omni n\'a pas de réglage pour ça, mais il n\'en utilise que ' + mine + '.' : '')
          + (wanted && hz < wanted * 0.8 ? ' L\'écran est réglé sur ' + wanted + ' Hz : le moteur d\'affichage n\'en profite pas entièrement, ou la fenêtre n\'était pas au premier plan.' : '');
      };
      fluidBody.appendChild(h('div', { class: 'fps-box' }, fps, h('div', { class: 'fps-text' }, h('div', { class: 'set-title' }, 'Images par seconde'), hzEl)));
      // Cadence suivie : les animations d'Omni (boucle de la manette…) se règlent toutes seules sur l'écran où se trouve la fenêtre.
      const follow = h('div', { class: 'set-desc', id: 'sys-follow', style: 'margin:8px 0 0' });
      const paintFollow = () => {
        const w = i.app && i.app.windowScreen;
        const hz = S.displayHz || (w && w.hz) || 0;
        const where = w && w.index ? ' (écran ' + w.index + (w.count > 1 ? ' sur ' + w.count : '') + ')' : '';
        follow.textContent = hz
          ? 'Cadence suivie automatiquement : ' + hz + ' Hz, la fréquence de l\'écran où se trouve la fenêtre' + where + '. Elle change toute seule quand tu déplaces la fenêtre sur un autre écran ou que tu changes d\'écran.'
          : 'Fréquence de l\'écran inconnue : 60 images par seconde par défaut.';
      };
      paintFollow();
      hooks.display = () => { if (follow.isConnected) paintFollow(); };
      fluidBody.appendChild(follow);
      fluidBody.appendChild(switchRow('s-vsyncoff', 'Désactiver la synchronisation verticale (avancé)',
        'À essayer si la fluidité change d\'un lancement à l\'autre avec plusieurs écrans de fréquences différentes. Peut provoquer des déchirures d\'image et chauffer davantage ; prend effet au prochain démarrage.',
        S.settings.vsyncOff === true,
        async (e) => { S.settings.vsyncOff = e.target.checked; await call('saveSettings', { vsyncOff: e.target.checked }); toast('Réglage enregistré : ferme puis relance Omni pour qu\'il s\'applique.'); }));
      fluidBody.appendChild(h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', id: 'btn-remeasure', onclick: runMeasure }, icon('sync', 18), 'Mesurer à nouveau'),
        h('button', {
          type: 'button', class: 'btn', id: 'btn-diag-copy',
          onclick: async () => { const c = await call('copyDiagnostic'); toast(c && c.ok ? 'Diagnostic copié (version, affichage et dernières lignes du journal, sans mot de passe ni code) : tu peux le coller dans un message.' : 'Copie impossible.', !(c && c.ok)); }
        }, 'Copier le diagnostic')));
      setTimeout(runMeasure, 600);

      // Machine : la configuration, ligne par ligne.
      const kv = (label, value, id) => { if (value) machineBody.appendChild(h('div', { class: 'kv-row' }, h('div', { class: 'kv-k' }, label), h('div', { class: 'kv-v', id }, value))); };
      if (i.machine && (i.machine.model || i.machine.kind)) kv('Ordinateur', [i.machine.model, i.machine.kind && (i.machine.kind === 'portable' ? 'PC portable' : 'PC fixe')].filter(Boolean).join(' — '), 'sys-model');
      kv('Système', [i.os.name, i.os.display, i.os.version && (i.platform === 'linux' ? 'noyau ' : 'version ') + i.os.version, i.os.build && 'build ' + i.os.build, i.os.arch].filter(Boolean).join(' · '), 'sys-os');
      if (i.cpu) kv('Processeur', i.cpu.name + (i.cpu.cores ? ' — ' + i.cpu.cores + ' cœurs, ' + i.cpu.threads + ' threads' : ' — ' + i.cpu.threads + ' threads'), 'sys-cpu');
      kv('Mémoire', fmtBytesGo(i.memory.installedBytes || i.memory.totalBytes) + (i.memory.sticks > 1 ? ' (' + i.memory.sticks + ' barrettes' + (i.memory.slots ? ' sur ' + i.memory.slots + ' emplacements' : '') + ')' : (i.memory.sticks === 1 && i.memory.slots > 1 ? ' (1 barrette sur ' + i.memory.slots + ' emplacements)' : '')) + ramLabelFr(i.memory), 'sys-ram');
      i.gpus.forEach((g, n) => kv((i.gpus.length > 1 ? 'Carte graphique ' + (n + 1) : 'Carte graphique') + (g.integrated ? ' (intégrée)' : ''), g.name + (g.vramBytes ? ' — ' + fmtBytesGo(g.vramBytes) : (g.vramSource === 'plafonne' ? ' — 4 Go ou plus' : (g.integrated ? ' — mémoire partagée avec l\'ordinateur' : ''))) + (g.driver ? ' — pilote ' + g.driver : ''), 'sys-gpu-' + n));
      (i.disks || []).forEach((k, n) => kv(i.disks.length > 1 ? 'Disque ' + (n + 1) : 'Disque', k.name + (k.kind ? ' — ' + k.kind : '') + ' — ' + fmtBytesGo(k.bytes), 'sys-disk-' + n));
      if (i.hags === true || i.hags === false) kv('Planification GPU matérielle', i.hags ? 'activée (Windows)' : 'désactivée (Windows)', 'sys-hags');
      kv('Carte mère', i.board, 'sys-board');
      if (i.app && i.app.uiScale && i.app.uiScale.physical) {
        const u = i.app.uiScale;
        const x = (r) => r.width + '×' + r.height;
        const pct = Math.round((u.windowsScale || 1) * 100);
        kv('Écran de la fenêtre', isLinux() ? x(u.physical) + ' pixels réels · ' + x(u.logical) + ' pixels pour le système (échelle du système ' + pct + ' %)'
          : x(u.physical) + ' pixels réels · ' + x(u.logical) + ' pixels pour Windows (échelle Windows ' + pct + ' %)', 'sys-screen');
      }
      if (i.app && i.app.gpu) kv('Affichage de l\'application', i.app.gpu, 'sys-gpu');
      kv('Omni', i.app && i.app.version ? 'version ' + i.app.version + (i.app.pack ? ' (' + i.app.pack + ')' : '') + ' · Electron ' + (i.app.electron || '?') + ' · Chromium ' + (i.app.chrome || '?') : '', 'sys-app');
      for (const n of i.notes || []) machineBody.appendChild(h('div', { class: 'status-line' }, n));
      machineFoot.appendChild(h('div', { class: 'row' },
        h('button', {
          type: 'button', class: 'btn', id: 'btn-sys-copy',
          onclick: async () => { const c = await call('copyText', r.text + (S.measuredHz ? '\nFluidité mesurée par l\'application : ' + S.measuredHz + ' images/s (moteur) ; Omni en utilise ' + (S.measuredPaced || '?') + ' (écran : ' + (S.displayHz || '?') + ' Hz)' + (S.measuredScreen && S.measuredScreen.index ? ' (fenêtre sur l\'écran ' + S.measuredScreen.index + ')' : '') : '')); toast(c && c.ok ? 'Configuration copiée : tu peux la coller dans un message.' : 'Copie impossible.', !(c && c.ok)); }
        }, 'Copier la configuration')));
      machineFoot.appendChild(h('div', { class: 'status-line' }, 'Le nom de l\'ordinateur, ton nom d\'utilisateur et les numéros de série ne sont jamais lus.'));
    });
    return main;
  }

  // ---------- Connexion (liste des plateformes, comme dans Heroic) ----------

  const CONNECT_ROWS = [
    { name: 'Steam', label: 'Steam', ready: true, hint: 'Connexion sur le site officiel de Steam, dans une fenêtre à part. Donne accès à tous tes jeux, installés ou non.' },
    { name: 'Epic', label: 'Epic Games', ready: true, hint: 'Connexion sur le site officiel d\'Epic, dans une fenêtre à part. Les jeux installés avec le launcher Epic sont détectés même sans connexion.' },
    { name: 'GOG', label: 'GOG', ready: true, hint: 'Connexion sur le site officiel de GOG, dans une fenêtre à part. Les jeux installés avec GOG Galaxy sont détectés même sans connexion.' },
    { name: 'Amazon', label: 'Amazon Games', ready: true, hint: 'Connexion sur le site officiel d\'Amazon, dans une fenêtre à part. Donne accès aux jeux de ton compte (dont ceux offerts avec Prime Gaming).' },
    { name: 'Battle.net', label: 'Battle.net', ready: true, hint: 'Connexion sur le site officiel de Blizzard, dans une fenêtre à part. Donne la liste des jeux de ton compte ; les jeux installés sont détectés même sans connexion.' },
    { name: 'EA', label: 'EA app', ready: true, hint: 'Connexion sur le site officiel d\'EA, dans une fenêtre à part (essai : EA ne documente pas cet accès). Les jeux installés sont détectés même sans connexion.' },
    { name: 'itch.io', label: 'itch.io', ready: true, hint: 'Pas de mot de passe : tu crées une clé API dans les réglages de ton compte itch.io et tu la colles ici. Donne accès aux jeux de ton compte ; les jeux installés avec l\'application itch sont détectés même sans connexion.' }
  ];
  // Launchers sans connexion dans l'application : Omni lit seulement ce qui est installé sur le PC.
  const DETECT_ROWS = [
    { name: 'Ubisoft', label: 'Ubisoft Connect', hint: 'Les jeux installés avec Ubisoft Connect sont détectés tout seuls. Pas de connexion à ton compte : le site d\'Ubisoft est protégé par un système anti-robot (DataDome) qui refuse les fenêtres intégrées aux applications, donc la liste des jeux non installés n\'est pas lisible. Pour un jeu Ubisoft non installé, utilise « Ajouter un jeu ».' },
    { name: 'Xbox', label: 'Xbox / Microsoft Store', hint: 'Installe tes jeux avec l\'application Xbox : ils sont détectés tout seuls (dossiers « XboxGames » et applications Windows). Pas de connexion à ton compte.' },
    { name: 'Rockstar', label: 'Rockstar Games Launcher', hint: 'Les jeux installés avec le Rockstar Games Launcher sont détectés tout seuls. Pas de connexion à ton compte : Rockstar retire peu à peu son Social Club (le site renvoie maintenant vers rockstargames.com) et la liste des jeux n\'est plus lisible, même connecté.' }
  ];
  const NO_LOGIN = ['Riot'];

  function connBadge(name) {
    return h('span', { class: 'conn-badge', style: 'background:' + dotColor(name), 'aria-hidden': 'true' }, initial(name));
  }

  // 1.0 : « target » et « embed » servent à l'écran de bienvenue, qui montre les mêmes boutons de connexion dans sa propre fenêtre
  // (sans l'en-tête de page ni la liste des jeux détectés). Sans argument : la page « Connexion » habituelle.
  function renderConnexion(target, embed) {
    const main = target || $('#main');
    if (!embed) main.appendChild(pageHead('Connexion', 'Relie tes plateformes pour retrouver tous tes jeux. Tu peux en relier plusieurs.'));
    const list = h('div', { class: 'conn-list', id: 'conn-list' });
    const others = h('div', { class: 'conn-others', id: 'conn-others' });
    const detected = h('div', { class: 'conn-list', id: 'detect-list' });
    // 1.4.5 : au bureau, dans les Options, une carte par plateforme ; le cadre des téléchargements Steam passe dessous.
    const cards = !S.console && !!embed;
    const dlBox = cards ? h('section', { class: 'panel conn-dl' }, h('h2', { class: 'display' }, 'Télécharger les jeux dans Omni')) : null;
    main.appendChild(h('div', { class: 'conn-wrap' + (embed ? ' conn-embed' : '') + (cards ? ' conn-cards' : '') },
      cards ? h('p', { class: 'status-line conn-note' }, 'Tes jeux installés sont trouvés même sans connexion. Aucun identifiant n\'est affiché.') : null,
      h('section', { class: 'panel' }, h('h2', { class: 'display', style: 'font-size:18px' }, 'Plateformes'), list),
      dlBox,
      embed ? null : h('section', { class: 'panel' },
        h('h2', { class: 'display', style: 'font-size:18px' }, 'Jeux installés sur ce PC'),
        explain('Même sans connexion, Omni regarde à chaque « Synchroniser » ce qui est installé sur ton PC (en lecture seule, rien n\'est modifié). Si un jeu manque, tu peux l\'ajouter à la main.', 'p', { class: 'status-line', style: 'margin:0' }),
        detected,
        h('p', { class: 'status-line', style: 'margin:8px 0 0' }, 'Pas encore pris en charge (import Playnite ou ajout à la main) :'),
        others)));
    if (!embed) for (const n of NO_LOGIN) others.appendChild(h('span', { class: 'conn-chip' }, h('span', { class: 'dot', style: 'background:' + dotColor(n) }), n));

    let steamSt = null;
    let dlSt = null;        // 1.0.2 (test) : connexion « téléchargements Steam » (Aurelia)
    let dlQr = null;        // dernier événement de connexion par QR : { state, url, guard, message }
    let dlBusy = false;     // connexion par QR en cours
    let dlNote = '';        // phrase donnée après « Ouvrir la fenêtre d'Aurelia »
    // 1.1.5 : connexion par identifiant et mot de passe. Le mot de passe n'est gardé que dans la case à l'écran, vidée dès l'envoi.
    let dlForm = { user: '', busy: false, error: '', guard: '', step: '', code: '', sent: false };
    let epicSt = null;
    let epicWorking = '';
    let itchSt = null;
    let itchWorking = false;
    let itchMsg = '';

    // 0.38.2 : essaie chaque méthode de lecture des succès sur un jeu et montre ce que Steam a répondu (à copier pour un message d'aide).
    async function runAchTest(e) {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Test en cours…';
      let r;
      try { r = await call('achievementsDiagnose'); } catch (err) { r = { ok: false, lines: ['Test impossible : ' + (err && err.message ? err.message : err)] }; }
      btn.disabled = false;
      btn.textContent = 'Tester la lecture des succès';
      const text = ((r && r.lines) || ['Pas de réponse.']).join('\n');
      openModal({
        title: 'Lecture des succès Steam',
        body: [
          h('p', { class: 'status-line', style: 'margin-top:0' }, 'Voici ce que Steam a répondu pour un de tes jeux. Aucun mot de passe, jeton ni cookie n\'apparaît ici. Les mêmes lignes sont notées dans le journal.'),
          h('pre', { id: 'ach-diag-text', style: 'white-space:pre-wrap;user-select:text;font-size:12px;line-height:1.5;max-height:50vh;overflow:auto;margin:0' }, text)
        ],
        buttons: [
          { label: 'Fermer' },
          { label: 'Copier le rapport', primary: true, id: 'ach-diag-copy', onClick: async () => { const c = await call('copyText', text); toast(c && c.ok ? 'Rapport copié : tu peux le coller dans un message.' : 'Copie impossible.', !(c && c.ok)); return true; } }
        ]
      });
    }

    function steamRow(r, info, actions) {
      const st = steamSt;
      if (!st) { info.appendChild(h('div', { class: 'status-line', id: 'steam-conn-state' }, 'Vérification…')); return; }
      if (!st.available) {
        info.appendChild(h('div', { class: 'status-line', id: 'steam-conn-state' }, 'La connexion à Steam n\'est pas disponible dans cette version.'));
      } else if (st.loggedIn) {
        info.appendChild(h('div', { class: 'status-line conn-ok', id: 'steam-conn-state' }, 'Connecté'));
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-conn-sync', disabled: !!S.busy, onclick: doSync }, 'Synchroniser mes jeux'));
        actions.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-steam-ach-test', onclick: runAchTest }, 'Tester la lecture des succès'));
        actions.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-steam-logout', onclick: async () => { await call('steamLogout'); toast('Déconnecté de Steam.'); await refreshRows(); } }, 'Se déconnecter'));
      } else {
        info.appendChild(explain('Non connecté. ' + r.hint + ' Omni ne voit jamais ton mot de passe.', 'div', { class: 'status-line', id: 'steam-conn-state' }));
        // 1.1.6 : connecté pour les téléchargements, les jeux sont déjà lus : cette connexion-ci devient facultative.
        const via = !(dlSt && dlSt.loggedIn);
        info.appendChild(h('div', { class: 'status-line conn-ok', id: 'steam-via-aurelia', hidden: via }, 'Tes jeux sont lus avec la connexion des téléchargements (Aurelia) : celle-ci n\'est utile que pour la Steam Famille et les succès.'));
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-conn-sync-aurelia', hidden: via, disabled: !!S.busy, onclick: doSync }, 'Synchroniser mes jeux'));
        actions.appendChild(h('button', {
          type: 'button', class: 'btn primary', id: 'btn-steam-login',
          onclick: async (e) => {
            e.currentTarget.disabled = true;
            const res = await call('steamLogin');
            if (res.ok) toast('Connecté à Steam. Je récupère tes jeux…'); else if (!res.canceled) toast(res.message, true);
            await refreshRows();
            if (res.ok) doSync();
          }
        }, 'Connexion à Steam'));
      }
      info._sub = h('div', { class: 'conn-sub', id: 'steam-dl', hidden: true });   // posé sur toute la largeur de la ligne par drawRows (1.1.1 : aussi dans l'écran de bienvenue : QR code ou fenêtre d'Aurelia)
    }

    // ----- 1.0.2 (test) : télécharger les jeux Steam dans Omni (Aurelia) -----

    const guardText = (g) => g === 'email' ? 'Steam a envoyé un code par e-mail : ce QR code n\'en demande normalement pas. Si la connexion n\'avance pas, utilise les cases identifiant et mot de passe.'
      : g === 'device' ? 'Steam demande le code de Steam Guard : ce QR code n\'en demande normalement pas. Si la connexion n\'avance pas, utilise les cases identifiant et mot de passe.'
        : 'Confirme la connexion sur ton téléphone (notification de l\'application Steam).';

    function qrPanel() {
      const wrap = h('div', { class: 'qr-panel', id: 'steam-qr-panel' });
      const q = dlQr || {};
      if (q.state === 'qr' && q.url && window.OmniQR) {
        let canvas = null;
        try {
          const code = window.OmniQR.encode(q.url, { ecc: 'M' });
          canvas = h('canvas', { class: 'qr-canvas', id: 'steam-qr', role: 'img', 'aria-label': 'QR code de connexion Steam à scanner avec ton téléphone' });
          window.OmniQR.drawToCanvas(canvas, code, 232);
        } catch (e) { canvas = null; }
        if (canvas) wrap.appendChild(canvas);
        wrap.appendChild(h('div', { class: 'qr-text' },
          h('p', { class: 'status-line' }, 'Sur ton téléphone, ouvre l\'application Steam Mobile et scanne ce code avec « Scanner un code QR » (dans Steam Guard). Le code se renouvelle tout seul.'),
          h('p', { class: 'status-line' }, 'Avec le QR code, tu ne tapes aucun mot de passe.')));
        if (!canvas) wrap.appendChild(h('p', { class: 'status-line' }, 'Je n\'ai pas pu dessiner le QR code. Utilise les cases identifiant et mot de passe.'));
      } else if (q.state === 'guard') {
        wrap.appendChild(h('p', { class: 'status-line', id: 'steam-qr-guard' }, guardText(q.guard)));
      } else {
        wrap.appendChild(h('p', { class: 'status-line', id: 'steam-qr-wait' }, 'Je demande un QR code à Steam…'));
      }
      return wrap;
    }

    // 1.1.5 (demandé) : les cases identifiant, mot de passe et code Steam Guard, dans Omni.
    // 1.1.5 (demandé) : d'abord le nom de compte et le mot de passe ; la case du code Steam Guard s'affiche ensuite, et reste là le temps qu'il arrive.
    const idleForm = (user, error) => ({ user: user || '', busy: false, error: error || '', guard: '', step: '', code: '', sent: false });
    function passwordForm() {
      const user = h('input', { id: 'steam-dl-user', class: 'input', type: 'text', autocomplete: 'off', spellcheck: false, maxlength: 128, value: dlForm.user, oninput: e => { dlForm.user = e.currentTarget.value; } });
      const pass = h('input', { id: 'steam-dl-pass', class: 'input', type: 'password', autocomplete: 'off', spellcheck: false, maxlength: 256 });
      const send = async (e) => {
        e.preventDefault();
        const form = { username: user.value, password: pass.value };
        pass.value = '';
        dlForm = idleForm();
        dlForm.busy = true;
        dlNote = '';
        paintSteamDl();
        const res = await call('steamDlPasswordLogin', form);
        form.password = '';
        if (res && res.ok) { dlForm = idleForm(); toast('Connecté à Steam. Je récupère tes jeux…'); }
        else dlForm = idleForm('', res && res.canceled ? '' : ((res && res.message) || 'La connexion à Steam a échoué.'));
        await refreshDl(true);
        if (res && res.ok) doSync();   // 1.1.6 : la même connexion donne aussi la liste des jeux
      };
      return h('form', { class: 'steam-form', id: 'steam-dl-form', autocomplete: 'off', onsubmit: send },
        h('label', { class: 'steam-field' }, h('span', null, 'Nom de compte Steam (pas l\'e-mail)'), user),
        h('label', { class: 'steam-field' }, h('span', null, 'Mot de passe'), pass),
        h('button', { type: 'submit', class: 'btn primary', id: 'btn-steam-dl-send' }, 'Se connecter'));
    }

    // Ce que la personne doit faire, selon ce que Steam a dit jusqu'ici.
    function passwordHint() {
      if (dlForm.step === 'install') return 'Préparation d\'Aurelia (téléchargement, une seule fois)…';
      if (dlForm.sent) return 'Code envoyé à Steam, patiente…';
      if (dlForm.guard === 'email') return 'Steam t\'a envoyé un code par e-mail : tape-le ici dès qu\'il arrive.';
      if (dlForm.guard === 'device') return 'Tape le code affiché par l\'application Steam de ton téléphone (Steam Guard).';
      if (dlForm.guard === 'device_confirmation') return 'Confirme la connexion dans l\'application Steam de ton téléphone, ou tape ici le code Steam Guard.';
      return 'Tape ici le code Steam Guard quand il arrive (e-mail ou application Steam). Si ton téléphone demande seulement de confirmer, confirme : pas besoin de code.';
    }

    function passwordProgress() {
      const input = h('input', { id: 'steam-dl-guard-code', class: 'input', type: 'text', autocomplete: 'off', spellcheck: false, maxlength: 8, value: dlForm.code, oninput: e => { dlForm.code = e.currentTarget.value; } });
      const wrap = h('div', { class: 'steam-wait', id: 'steam-dl-wait' },
        h('p', { class: 'status-line', id: 'steam-dl-hint', 'aria-live': 'polite' }, passwordHint()),
        h('form', { class: 'steam-form', onsubmit: async (e) => {
          e.preventDefault();
          const r = await call('steamDlGuardCode', input.value);
          if (r && r.ok) { dlForm.code = ''; dlForm.sent = true; paintSteamDl(); } else toast((r && r.message) || 'Code refusé.', true);
        } },
        h('label', { class: 'steam-field steam-code' }, h('span', null, 'Code Steam Guard'), input),
        h('button', { type: 'submit', class: 'btn primary', id: 'btn-steam-dl-guard' }, 'Valider le code')));
      requestAnimationFrame(() => { if (input.isConnected) input.focus(); });
      return wrap;
    }

    function paintSteamDl() {
      for (const id of ['steam-via-aurelia', 'btn-conn-sync-aurelia']) { const el = document.getElementById(id); if (el) el.hidden = !(dlSt && dlSt.loggedIn); }
      const box = document.getElementById('steam-dl');
      if (!box) return;
      const st = dlSt;
      if (!st || !st.available) { box.hidden = true; clear(box); return; }
      box.hidden = false;
      clear(box);
      box.appendChild(h('div', { class: 'conn-sub-title' }, 'Télécharger les jeux Steam dans Omni'));
      const line = (text, cls) => box.appendChild(explain(text, 'div', { class: 'status-line' + (cls ? ' ' + cls : ''), id: 'steam-dl-state' }));
      const btns = h('div', { class: 'conn-sub-actions' });
      if (dlForm.busy) {
        line('Connexion en cours…');
        box.appendChild(passwordProgress());
        btns.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-steam-dl-cancel', onclick: () => { call('steamDlLoginCancel').catch(() => {}); } }, 'Annuler'));
        box.appendChild(btns);
        return;
      }
      if (dlBusy) {
        line('Connexion en cours…');
        box.appendChild(qrPanel());
        btns.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-steam-dl-cancel', onclick: () => { call('steamDlLoginCancel').catch(() => {}); } }, 'Annuler'));
        box.appendChild(btns);
        return;
      }
      if (st.loggedIn) {
        line('Connecté pour les téléchargements. Le bouton « Installer » d\'un jeu Steam télécharge maintenant le jeu dans Omni, et tes jeux possédés sont lus avec la même connexion (inutile de te connecter aussi avec la page de Steam).', 'conn-ok');
        btns.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-steam-dl-logout', onclick: async () => { await call('steamDlLogout'); toast('Déconnecté de Steam (téléchargements).'); dlNote = ''; await refreshDl(true); } }, 'Se déconnecter'));
        box.appendChild(btns);
        box.appendChild(h('label', { class: 'conn-check', for: 'steam-dl-restart' },
          h('input', { type: 'checkbox', id: 'steam-dl-restart', checked: !!st.restart, onchange: async (e) => { const on = e.currentTarget.checked; await call('saveSettings', { steamDlRestart: on }); if (S.settings) S.settings.steamDlRestart = on; if (dlSt) dlSt.restart = on; } }),
          h('span', null, 'Redémarrer Steam après un téléchargement. À activer seulement si Steam ne voit pas le jeu comme installé : Steam est alors fermé puis rouvert pendant l\'installation.')));
        return;
      }
      line((dlNote || '') ? dlNote : 'Pas encore connecté pour les téléchargements. Pour voir tes jeux et les installer sans ouvrir Steam, Omni utilise Aurelia, un programme libre' + (st.toolReady ? '' : ' (téléchargé et vérifié au premier clic)') + '. Tape tes identifiants Steam ci-dessous : Omni les donne à Aurelia puis les oublie, le mot de passe n\'est ni enregistré ni noté dans le journal.');
      if (st.message) line(st.message);
      if (dlForm.error) box.appendChild(h('p', { class: 'status-line conn-err', id: 'steam-dl-error', role: 'alert' }, dlForm.error));
      // 1.1.5 (demandé) : les cases dans Omni d'abord ; le QR code et la fenêtre d'Aurelia restent en secours.
      box.appendChild(passwordForm());
      btns.appendChild(h('button', {
        type: 'button', class: 'btn', id: 'btn-steam-dl-login',
        onclick: async () => {
          dlBusy = true; dlQr = { state: 'starting' }; dlNote = '';
          paintSteamDl();
          const res = await call('steamDlLogin');
          dlBusy = false; dlQr = null;
          if (res.ok) toast('Connecté à Steam. Je récupère tes jeux…'); else if (!res.canceled) toast(res.message, true);
          await refreshDl(true);
          if (res.ok) doSync();
        }
      }, 'Ou avec un QR code'));
      if (!isLinux()) btns.appendChild(h('button', {   // 1.2.2 : la fenêtre noire reste propre à Windows
        type: 'button', class: 'btn', id: 'btn-steam-dl-window',
        onclick: async () => {
          const res = await call('steamDlLoginWindow');
          dlNote = res.message || '';
          dlForm.error = '';
          toast(res.message, !res.ok);
          paintSteamDl();
          if (res.ok) startDlPoll();
        }
      }, 'Ou dans la fenêtre d\'Aurelia'));
      if (dlNote) btns.appendChild(h('button', { type: 'button', class: 'btn', id: 'btn-steam-dl-check', onclick: async () => { await refreshDl(true); if (dlSt && dlSt.loggedIn) { toast('Connecté à Steam. Je récupère tes jeux…'); doSync(); } else toast('Pas encore connecté : termine d\'abord la connexion dans la fenêtre noire.', true); } }, 'Vérifier'));
      box.appendChild(btns);
    }

    async function refreshDl(force) {
      try { dlSt = await call('steamDlStatus', !!force); } catch (e) { dlSt = null; }
      paintSteamDl();
    }

    // 1.1.1 : une fois la fenêtre d'Aurelia ouverte, Omni regarde toutes les 5 secondes (5 minutes au plus) si la connexion est faite : plus besoin de cliquer sur « Vérifier ».
    let dlPoll = null;
    function stopDlPoll() { if (dlPoll) { clearInterval(dlPoll); dlPoll = null; } }
    function startDlPoll() {
      stopDlPoll();
      let n = 0;
      let busy = false;
      dlPoll = setInterval(async () => {
        n++;
        if (!document.getElementById('steam-dl') || n > 60) { stopDlPoll(); return; }
        if (busy || dlBusy) return;
        busy = true;
        try {
          const s = await call('steamDlStatus', true);
          if (s && s.loggedIn) { stopDlPoll(); dlSt = s; dlNote = ''; paintSteamDl(); toast('Connecté à Steam. Je récupère tes jeux…'); doSync(); }
        } catch (e) { /* on réessaie au prochain tour */ }
        busy = false;
      }, 5000);
    }

    if (window.api && window.api.onSteamQr) {
      const off = window.api.onSteamQr((ev) => {
        if (!ev) return;
        if (/^password-/.test(ev.state)) {
          if (!dlForm.busy) return;
          if (ev.state === 'password-install') dlForm.step = 'install';
          else if (ev.state === 'password-start') dlForm.step = '';
          else if (ev.state === 'password-methods') { if ((ev.methods || []).includes('device_confirmation')) dlForm.guard = 'device_confirmation'; else return; }
          else if (ev.state === 'password-guard') { if (ev.guard !== dlForm.guard) dlForm.sent = false; dlForm.guard = ev.guard; }
          else return;
          paintSteamDl();
          return;
        }
        dlQr = ev;
        if (ev.state === 'ok' || ev.state === 'error' || ev.state === 'canceled') dlBusy = false;
        paintSteamDl();
      });
      if (typeof off === 'function') onLeavePage(off);
    }

    function epicRow(r, info, actions) {
      const st = epicSt;
      const line = (text, cls) => info.appendChild(explain(text, 'div', { class: 'status-line' + (cls ? ' ' + cls : ''), id: 'epic-conn-state' }));
      if (epicWorking) {
        line(epicWorking);
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-epic-login', disabled: true }, 'Connexion en cours…'));
        return;
      }
      if (!st) { line('Vérification…'); return; }
      if (!st.available) { line('La connexion à Epic n\'est pas disponible dans cette version.'); return; }
      if (st.loggedIn) {
        line('Connecté', 'conn-ok');
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-epic-sync', disabled: !!S.busy, onclick: doSync }, 'Synchroniser mes jeux'));
        actions.appendChild(h('button', {
          type: 'button', class: 'btn', id: 'btn-epic-logout',
          onclick: async () => { await call('epicLogout'); toast('Déconnecté d\'Epic Games.'); await refreshRows(true); }
        }, 'Se déconnecter'));
        return;
      }
      line('Non connecté. ' + r.hint + (st.toolReady ? '' : ' Au premier clic, l\'outil Legendary est installé (vérifié, voir plus bas).') + ' Omni ne voit jamais ton mot de passe.');
      actions.appendChild(h('button', {
        type: 'button', class: 'btn primary', id: 'btn-epic-login',
        onclick: async () => {
          epicWorking = st.toolReady ? 'La fenêtre de connexion d\'Epic est ouverte…' : 'Installation de Legendary, puis ouverture de la page d\'Epic…';
          drawRows();
          const res = await call('epicLogin');
          epicWorking = '';
          if (res.ok) toast('Connecté à Epic Games. Je récupère tes jeux…'); else if (!res.canceled) toast(res.message, true);
          await refreshRows(true);
          call('toolsStatus').then(t => { if (t && t.tools) S.toolsCache = t.tools; });
          if (res.ok) doSync();
        }
      }, 'Connexion à Epic Games'));
    }

    // 1.0 : itch.io : la connexion est une clé API personnelle (jamais de mot de passe). Le champ n'est jamais rempli avec la clé enregistrée.
    function itchRow(r, info, actions) {
      const st = itchSt;
      const line = (text, cls) => info.appendChild(explain(text, 'div', { class: 'status-line' + (cls ? ' ' + cls : ''), id: 'itch-conn-state' }));
      if (!st) { line('Vérification…'); return; }
      if (!st.available) { line('La connexion à itch.io n\'est pas disponible dans cette version.'); return; }
      if (st.loggedIn) {
        line('Connecté', 'conn-ok');   // 1.1.5 (demandé) : aucun identifiant à l'écran
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-itch-sync', disabled: !!S.busy, onclick: doSync }, 'Synchroniser mes jeux'));
        actions.appendChild(h('button', {
          type: 'button', class: 'btn', id: 'btn-itch-logout',
          onclick: async () => { await call('itchLogout'); toast('Déconnecté d\'itch.io.'); itchMsg = ''; await refreshRows(true); }
        }, 'Se déconnecter'));
        return;
      }
      line('Non connecté. ' + r.hint + ' Omni ne voit jamais ton mot de passe.');
      const input = h('input', {
        type: 'password', class: 'input', id: 'itch-key-input', autocomplete: 'off', spellcheck: false, placeholder: 'Colle ici ta clé API itch.io',
        onkeydown: e => { if (e.key === 'Enter') submit(); }
      });
      const msg = h('div', { class: 'status-line' + (itchMsg ? ' conn-warn' : ''), id: 'itch-conn-msg', 'aria-live': 'polite' }, itchMsg);
      async function submit() {
        const text = input.value.trim();
        if (!text) { msg.textContent = 'Colle d\'abord ta clé API.'; msg.className = 'status-line conn-warn'; input.focus(); return; }
        itchWorking = true; itchMsg = '';
        msg.className = 'status-line'; msg.textContent = 'Vérification de la clé…';
        const res = await call('itchLogin', text);
        input.value = '';   // la clé ne reste jamais affichée
        itchWorking = false;
        if (res && res.ok) { toast('Connecté à itch.io. Je récupère tes jeux…'); await refreshRows(true); doSync(); }
        else { itchMsg = (res && res.message) || 'Connexion impossible.'; await refreshRows(true); }
      }
      info.appendChild(h('div', { class: 'conn-manual', id: 'itch-key-box' },
        h('ol', { class: 'list-simple' },
          h('li', null, 'Clique sur « Me connecter sur itch.io » (ou directement sur « Ouvrir mes clés API ») et connecte-toi à itch.io dans ton navigateur.'),
          h('li', null, 'Crée une clé (« Generate new API key »), copie-la.'),
          h('li', null, 'Colle-la ci-dessous. Elle reste sur cet ordinateur et peut être supprimée à tout moment dans les réglages de ton compte itch.io.')),
        input,
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn', id: 'btn-itch-signin', onclick: async () => { const r = await call('openLink', 'https://itch.io/login'); if (r && r.ok === false) toast(r.message, true); } }, 'Me connecter sur itch.io'),
          h('button', { type: 'button', class: 'btn', id: 'btn-itch-open', onclick: async () => { const r = await call('openLink', 'https://itch.io/user/settings/api-keys'); if (r && r.ok === false) toast(r.message, true); } }, 'Ouvrir mes clés API'),
          h('button', { type: 'button', class: 'btn primary', id: 'btn-itch-login', disabled: itchWorking, onclick: submit }, 'Connexion à itch.io')),
        msg));
    }

    // Lignes GOG et Amazon : même fonctionnement qu'Epic (l'outil libre est installé au premier clic).
    const ACCOUNTS = {
      GOG: { id: 'gog', label: 'GOG', tool: 'gogdl', status: 'gogStatus', login: 'gogLogin', logout: 'gogLogout', where: 'GOG', manual: 'gogLoginManual', manualHelp: 'GOG vérifie que tu es humain et cette vérification échoue parfois dans une fenêtre intégrée. Ton navigateur habituel, lui, passe.', manualUrl: 'https://embed.gog.com/on_login_success…' },
      Amazon: { id: 'amazon', label: 'Amazon Games', tool: 'Nile', status: 'amazonStatus', login: 'amazonLogin', logout: 'amazonLogout', where: 'Amazon', manual: 'amazonLoginManual', manualHelp: 'Dans ton navigateur habituel, tu peux utiliser ta clé d\'accès ou ton téléphone si tu préfères.', manualUrl: 'https://www.amazon…/ap/maplanding?openid.oa2.authorization_code=…' },
      // Battle.net et EA : pas d'outil à installer, la liste est relue avec la session de connexion (lecture seule).
      'Battle.net': { id: 'battlenet', label: 'Battle.net', web: true, where: 'Battle.net' },
      EA: { id: 'ea', label: 'EA', web: true, where: 'EA' }
    };
    const accSt = {};
    const accWorking = {};
    const manualOpen = {};

    // Connexion de secours : la page de connexion s'ouvre dans le navigateur habituel ; on colle ensuite l'adresse de la dernière page.
    function manualPanel(r, c, info) {
      const ta = h('input', {
        type: 'text', class: 'input', id: c.id + '-manual-input', autocomplete: 'off', spellcheck: false,
        placeholder: 'Colle ici l\'adresse de la dernière page (' + c.manualUrl + ')',
        onkeydown: e => { if (e.key === 'Enter') validate(); }
      });
      const msg = h('div', { class: 'status-line', id: c.id + '-manual-msg', 'aria-live': 'polite' }, '');
      async function validate() {
        const text = ta.value.trim();
        if (!text) { msg.textContent = 'Colle d\'abord l\'adresse de la page.'; return; }
        msg.textContent = 'Connexion en cours…';
        const res = await call(c.manual, 'finish', text);
        if (res && res.ok) {
          manualOpen[r.name] = false;
          toast('Connecté à ' + c.label + '. Je récupère tes jeux…');
          await refreshRows(true);
          doSync();
        } else {
          msg.textContent = (res && res.message) || 'Connexion impossible.';
        }
      }
      info.appendChild(h('div', { class: 'conn-manual', id: c.id + '-manual' },
        h('p', { class: 'status-line', style: 'margin:0' }, c.manualHelp),
        h('ol', { class: 'list-simple' },
          h('li', null, 'Clique sur « Ouvrir la page dans mon navigateur » et connecte-toi normalement.'),
          h('li', null, 'Quand la connexion est faite, la page peut sembler vide ou afficher une erreur : c\'est normal.'),
          h('li', null, 'Copie l\'adresse de cette dernière page (barre d\'adresse du navigateur) et colle-la ci-dessous.')),
        h('div', { class: 'row' }, h('button', {
          type: 'button', class: 'btn', id: 'btn-' + c.id + '-manual-open',
          onclick: async () => {
            msg.textContent = 'Ouverture du navigateur…';
            const res = await call(c.manual, 'start');
            msg.textContent = res && res.ok ? res.message + ' Une fois connecté, colle l\'adresse de la dernière page ci-dessous.' : ((res && res.message) || 'Impossible d\'ouvrir le navigateur.');
            ta.focus();
          }
        }, 'Ouvrir la page dans mon navigateur')),
        ta,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', id: 'btn-' + c.id + '-manual-ok', onclick: validate }, 'Valider')),
        msg));
    }

    function accountRow(r, info, actions) {
      const c = ACCOUNTS[r.name];
      const st = accSt[r.name];
      const line = (text, cls) => info.appendChild(explain(text, 'div', { class: 'status-line' + (cls ? ' ' + cls : ''), id: c.id + '-conn-state' }));
      if (accWorking[r.name]) {
        line(accWorking[r.name]);
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-' + c.id + '-login', disabled: true }, 'Connexion en cours…'));
        return;
      }
      if (!st) { line('Vérification…'); return; }
      if (!st.available) { line('La connexion à ' + c.label + ' n\'est pas disponible dans cette version.'); return; }
      const callFor = what => (c.web ? call(what === 'logout' ? 'webLogout' : 'webLogin', r.name) : call(what === 'logout' ? c.logout : c.login));
      if (st.loggedIn) {
        line('Connecté', 'conn-ok');
        actions.appendChild(h('button', { type: 'button', class: 'btn primary', id: 'btn-' + c.id + '-sync', disabled: !!S.busy, onclick: doSync }, 'Synchroniser mes jeux'));
        actions.appendChild(h('button', {
          type: 'button', class: 'btn', id: 'btn-' + c.id + '-logout',
          onclick: async () => { await callFor('logout'); toast('Déconnecté de ' + c.label + '.'); await refreshRows(true); }
        }, 'Se déconnecter'));
        return;
      }
      line('Non connecté. ' + r.hint + (st.toolReady ? '' : ' Au premier clic, l\'outil ' + c.tool + ' est installé (vérifié, voir plus bas).') + ' Omni ne voit jamais ton mot de passe.');
      if (c.web && st.message) info.appendChild(h('div', { class: 'status-line conn-warn', id: c.id + '-conn-note' }, 'Dernier essai : ' + st.message));
      actions.appendChild(h('button', {
        type: 'button', class: 'btn primary', id: 'btn-' + c.id + '-login',
        onclick: async () => {
          accWorking[r.name] = st.toolReady ? 'La fenêtre de connexion de ' + c.where + ' est ouverte…' : 'Installation de ' + c.tool + ', puis ouverture de la page de ' + c.where + '…';
          drawRows();
          const res = await callFor('login');
          accWorking[r.name] = '';
          if (res.ok) toast('Connecté à ' + c.label + '. Je récupère tes jeux…'); else if (!res.canceled) toast(res.message, true);
          await refreshRows(true);
          call('toolsStatus').then(t => { if (t && t.tools) S.toolsCache = t.tools; });
          if (res.ok) doSync();
        }
      }, 'Connexion à ' + c.label));
      if (c.manual) {
        actions.appendChild(h('button', {
          type: 'button', class: 'link-btn', id: 'btn-' + c.id + '-manual-toggle', 'aria-expanded': manualOpen[r.name] ? 'true' : 'false',
          onclick: () => { manualOpen[r.name] = !manualOpen[r.name]; drawRows(); }
        }, manualOpen[r.name] ? 'Masquer' : 'Ça ne marche pas ? Me connecter avec mon navigateur'));
        if (manualOpen[r.name]) manualPanel(r, c, info);
      }
    }

    function drawDetected() {
      if (!detected.isConnected) return;
      clear(detected);
      for (const r of DETECT_ROWS) {
        let n = 0;
        for (const g of S.games) for (const src of g.sources) if (src.launcher === r.name && src.installed) { n++; break; }
        const info = h('div', { class: 'conn-info' },
          h('div', { class: 'conn-name' }, r.label),
          h('div', { class: 'status-line' + (n ? ' conn-ok' : ''), 'data-detect-state': r.name },
            n ? plural(n, 'jeu installé détecté', 'jeux installés détectés') + '.' : 'Aucun jeu détecté pour l\'instant.'),
          explain(r.hint, 'div', { class: 'status-line', 'data-detect-hint': r.name }));
        detected.appendChild(h('div', { class: 'conn-row', 'data-detect': r.name }, connBadge(r.name), info));
      }
    }

    function drawRows() {
      if (!list.isConnected) return;
      drawDetected();
      clear(list);
      for (const r of CONNECT_ROWS) {
        const row = h('div', { class: 'conn-row', 'data-launcher': r.name });
        const info = h('div', { class: 'conn-info' }, h('div', { class: 'conn-name' }, r.label));
        const actions = h('div', { class: 'conn-actions' });
        if (r.name === 'Steam') steamRow(r, info, actions);
        else if (r.name === 'Epic') epicRow(r, info, actions);
        else if (r.name === 'itch.io') itchRow(r, info, actions);
        else if (ACCOUNTS[r.name]) accountRow(r, info, actions);
        else {
          info.appendChild(explain(r.hint, 'div', { class: 'status-line' }));
          actions.appendChild(h('button', { type: 'button', class: 'btn', disabled: true, 'data-soon': r.name }, 'Connexion à ' + r.label));
          actions.appendChild(h('span', { class: 'tag-soon' }, 'Bientôt'));
        }
        row.appendChild(connBadge(r.name));
        row.appendChild(info);
        row.appendChild(actions);
        if (info._sub && !dlBox) row.appendChild(info._sub);
        list.appendChild(row);
        if (info._sub && dlBox) {
          const old = dlBox.querySelector('.conn-sub');
          if (old) old.remove();
          dlBox.appendChild(info._sub);
        }
        if (info._sub) paintSteamDl();
      }
    }

    // Battle.net et EA : à l'ouverture de la page l'état est toujours relu (une connexion faite depuis la boutique ne doit pas rester « Non connecté »).
    async function refreshRows(forceEpic, forceWeb) {
      const fw = !!(forceEpic || forceWeb);
      const [a, b, g, am, bn, ea, it] = await Promise.all([call('steamStatus'), call('epicStatus', !!forceEpic), call('gogStatus', !!forceEpic), call('amazonStatus', !!forceEpic), call('webStatus', 'Battle.net', fw), call('webStatus', 'EA', fw), call('itchStatus')]);
      steamSt = a;
      epicSt = b;
      accSt.GOG = g;
      accSt.Amazon = am;
      accSt['Battle.net'] = bn;
      accSt.EA = ea;
      itchSt = it;
      drawRows();
    }
    drawRows();
    refreshRows(false, true);
    refreshDl(false);
    updateSourcesLive();
  }

  function renderSoon(view) {
    const main = $('#main');
    main.appendChild(pageHead('Bientôt', null));
    main.appendChild(h('div', { class: 'cards' }, h('section', { class: 'panel' },
      h('span', { class: 'tag-soon', style: 'align-self:flex-start' }, 'Bientôt'),
      h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, 'Cette page n\'existe pas encore.'))));
  }

  // ---------- Boutiques : les sites officiels, dans la fenêtre (comme Heroic) ----------
  // Chaque boutique est une page web séparée (session de connexion à part) posée par le programme sur la zone
  // « #shop-frame » : l'interface ne fait qu'indiquer où, et piloter précédent / suivant / actualiser.

  let shopObserver = null;
  let shopOff = null;
  let shopSlow = null;

  // 1.1.10 (audit B2) : page impossible à ouvrir (réseau coupé…) : le message est au milieu de la zone, avec « Réessayer ».
  // 1.3.12 (audit B1) : il n'est plus refait à chaque nouvel essai : la manette et le clavier gardent « Réessayer ».
  function paintShopFailed(info) {
    const f = $('#shop-frame');
    if (!f) return;
    let box = $('#shop-failed');
    if (!info.failed || info.stuck) { if (box) box.remove(); return; }
    const l = $('#shop-loading');
    if (l) l.remove();
    if (!box) {
      box = h('div', { class: 'shop-failed', id: 'shop-failed', role: 'alert' },
        h('strong', null, 'Cette page n\'a pas pu s\'ouvrir.'),
        h('p', null, 'Vérifie ta connexion Internet, puis réessaie.'),
        h('p', { class: 'shop-failed-why' }),
        h('button', { type: 'button', class: 'btn primary', id: 'shop-retry', onclick: () => call('shopNav', 'reload') }, 'Réessayer'));
      f.appendChild(box);
    }
    const why = info.loading ? 'Nouvel essai…' : info.failed;
    if (box.dataset.why === why) return;
    box.dataset.why = why;
    box.querySelector('.shop-failed-why').textContent = why;
  }

  function shopFrameRect() {
    const f = $('#shop-frame');
    if (!f) return null;
    const r = f.getBoundingClientRect();
    // 1.4.12 : clavier à l'écran ouvert : la page s'arrête au-dessus de lui (elle est posée par-dessus Omni, elle le cacherait).
    // 2.1.1 (le lecteur passait derrière Social et Boutique) : elle s'arrête aussi au-dessus du mini lecteur.
    let bottom = r.bottom;
    for (const el of document.querySelectorAll('#osk .osk-sheet, #omni-player.mini, #media-now:not([hidden])')) {
      const o = el.getBoundingClientRect();
      if (o.width > 0 && o.height > 0 && o.top > r.top && o.left < r.right && o.right > r.left) bottom = Math.min(bottom, o.top - 10);
    }
    const height = bottom < r.bottom ? Math.max(120, bottom - r.top) : r.height;
    return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(height) };
  }

  const isShopView = v => v === 'shops' || v === 'instant' || v === 'discord' || v === 'social';

  // La vue d'une boutique est une fenêtre native posée PAR-DESSUS la page : le Menu, les fenêtres de confirmation, etc. passeraient derrière.
  // On la retire donc tant qu'un Menu ou une fenêtre est ouvert, et on la remet après (la page garde où elle en était, rien n'est rechargé).
  let shopOn = false;
  let chatMenuSeq = 0;   // menu « Réglages » : une ouverture annulée entre-temps ne doit rien afficher
  function updateShopVisibility() {
    // 2.1.1 : le lecteur en grand couvre aussi la page (elle passerait devant lui).
    const covered = !!document.querySelector('#modal-root .modal') || !!document.querySelector('#c-guide') || !!document.querySelector('#omni-player:not(.mini)');
    if (window.OmniBureau && window.OmniBureau.lectureCover) window.OmniBureau.lectureCover(covered || !!$('#theme-pop'));
    if (covered) closeChatMenu(false);
    const want = isShopView(S.view) && !!S.shopId && !covered;
    if (want === shopOn) return;
    if (!want) { if (shopOn) { shopOn = false; call('shopHide'); } return; }
    const r = shopFrameRect();
    if (!r) return;
    shopOn = true;
    const page = S.shopPage || ''; S.shopPage = '';
    call('shopShow', S.shopId, '', r, page).then(res => { if (res && !res.ok) { shopOn = false; toast(res.message, true); } });
  }

  // 1.0 (audit S3) : la barre d'une boutique montre toujours le SITE où l'on est (« store.steampowered.com · Steam »), pas seulement le titre de la page : une page
  // qui renvoie vers un autre site ne peut pas se faire passer pour la boutique.
  function shopWhere(info) {
    let host = '';
    try { host = new URL(String(info.url || '')).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
    const title = String(info.title || '');
    if (host && title && title !== info.url) return host + ' · ' + title;
    return host || title || String(info.url || '');
  }

  function leaveShops() {
    if (shopObserver) { shopObserver.disconnect(); shopObserver = null; }
    if (shopOff) { shopOff(); shopOff = null; }
    if (shopSlow) { clearTimeout(shopSlow); shopSlow = null; }
    window.removeEventListener('resize', sendShopBounds);
    $('#main').classList.remove('shop-mode');
    S.chatMenuOpen = false;
    chatMenuSeq++;
    S.shopFull = false;
    shopOn = false;
    call('shopHide');
  }

  // 2.1.1 : un lecteur apparaît, disparaît ou change de taille : la page web lui laisse la place.
  window.addEventListener('omni-overlay', () => { updateShopVisibility(); if (isShopView(S.view)) sendShopBounds(); });

  let shopRaf = 0;
  function sendShopBounds() {
    if (shopRaf) return;
    shopRaf = requestAnimationFrame(() => {
      shopRaf = 0;
      const r = isShopView(S.view) ? shopFrameRect() : null;
      if (r && r.width > 0 && r.height > 0) call('shopBounds', r);
    });
  }

  // Partage d'écran de Discord : la page de Discord demande à partager, Omni montre ici son propre choix (écrans et fenêtres, avec une vignette),
  // puis répond à la page. Rien n'est capturé avant « Partager ». Le son de l'ordinateur est en option (Windows) : il contient tout ce qui sort des
  // haut-parleurs, donc aussi la voix des autres dans Discord.
  let screenPick = null;   // { token, close }
  function openScreenPicker(p) {
    if (!p || !Array.isArray(p.sources)) return;
    if (screenPick && screenPick.close) { const old = screenPick; screenPick = null; old.answered = true; old.close(); }
    const state = { token: p.token, answered: false, chosen: '', close: null };
    screenPick = state;
    const answer = (id, audio) => { if (state.answered) return; state.answered = true; if (screenPick === state) screenPick = null; call('screenPick', p.token, id || '', !!audio); };
    const audioBox = p.audio ? h('input', { type: 'checkbox', id: 'sp-audio', checked: p.audioDefault !== false }) : null;
    const cards = [];
    const section = (kind, title) => {
      const list = p.sources.filter(s => s.kind === kind);
      if (!list.length) return null;
      return h('div', null, h('h3', { class: 'sp-title' }, title),
        h('div', { class: 'sp-grid', role: 'group', 'aria-label': title }, list.map(s => {
          const b = h('button', { type: 'button', class: 'sp-card', 'data-source': s.id, 'aria-pressed': 'false', title: s.name,
            onclick: () => { state.chosen = s.id; cards.forEach(c => c.setAttribute('aria-pressed', c === b ? 'true' : 'false')); } },
            s.thumb ? h('img', { class: 'sp-thumb', src: s.thumb, alt: '' }) : h('div', { class: 'sp-thumb none' }, 'Pas d\'aperçu'),
            h('span', { class: 'sp-name' }, s.name));
          cards.push(b);
          return b;
        })));
    };
    const body = h('div', { id: 'sp-body' },
      h('p', { class: 'sp-intro' }, 'Discord veut partager ton écran. Choisis ce qui sera montré : rien n\'est envoyé avant que tu cliques sur « Partager ».'),
      section('screen', 'Écrans'), section('window', 'Fenêtres'),
      audioBox ? h('label', { class: 'sp-audio', for: 'sp-audio' }, audioBox,
        h('span', null, 'Partager aussi le son de l\'ordinateur',
          h('small', null, 'Tout ce qui sort des haut-parleurs est envoyé, y compris la voix des autres dans Discord : ils risquent de s\'entendre en écho. Décoche si tu ne veux montrer que l\'image.'),
          p.audioNote === 'failed' ? h('small', { id: 'sp-audio-failed' }, 'Le dernier partage avec le son a échoué : la case est décochée par précaution (tu peux la recocher). Si le son ne démarre pas, Omni lance le partage sans le son.') : null)) : null);
    const m = openModal({
      title: 'Partager sur Discord', body,
      buttons: [
        { label: 'Annuler', id: 'sp-cancel', onClick: () => { answer('', false); } },
        { label: 'Partager', id: 'sp-go', primary: true, onClick: () => { if (!state.chosen) { toast('Choisis d\'abord un écran ou une fenêtre.', true); return true; } answer(state.chosen, audioBox ? audioBox.checked : false); } }
      ],
      onClose: () => answer('', false)
    });
    state.close = m && m.close;
  }
  function closeScreenPicker(token) {
    if (screenPick && screenPick.token === token) { const s = screenPick; screenPick = null; s.answered = true; if (s.close) s.close(); }
  }

  // 1.1.1 : « Rester ouvert » pour Discord et Element. Désactivé (par défaut) : la page se ferme après 10 minutes hors de l'écran, sauf si du son est détecté (un appel, de la musique) ;
  // la connexion est gardée. Activé : la page reste ouverte en arrière-plan (appels et notifications).
  function buildKeepBar(id) {
    const key = (id === 'soc-steam' ? 'steamChat' : id) + 'KeepOpen';
    const on = !!(S.settings && S.settings[key]);
    const sw = switchCtl('keep-open-' + id, on, async (e) => {
      const v = e.target.checked;
      await call('saveSettings', { [key]: v });
      if (S.settings) S.settings[key] = v;
    }, 'Rester ouvert');
    // 1.1.3 (demandé) : pop-up des messages reçus ; réglages communs aux trois pages.
    const flags = [['msgPopup', 'Pop-up des messages'], ['msgPreview', 'Aperçu du texte']].map(([k, label]) => {
      const ctl = switchCtl(k + '-' + id, !S.settings || S.settings[k] !== false, async (e) => {
        const v = e.target.checked;
        await call('saveSettings', { [k]: v });
        if (S.settings) S.settings[k] = v;
        if (k === 'msgPopup') paintKeep();
      }, label);
      return { k, ctl, label };
    });
    // 1.1.7 : avec le pop-up, la page reste forcément ouverte : l'interrupteur le montre (et ne se change pas).
    const paintKeep = () => {
      const forced = !S.settings || S.settings.msgPopup !== false;
      const input = sw.querySelector('input'), v = forced || !!(S.settings && S.settings[key]);
      input.checked = v; input.disabled = forced;
      sw.querySelector('.sw-state').textContent = v ? 'Activé' : 'Désactivé';
      sw.title = forced ? 'Toujours activé avec le pop-up des messages' : '';
    };
    paintKeep();
    const bar = h('div', { class: 'discord-bar keep-bar', id: 'keep-bar-' + id, role: 'group', 'aria-label': 'Rester ouvert' },
      h('div', { class: 'dbar-grp' }, h('span', { class: 'dbar-lab' }, 'Rester ouvert'), sw),
      flags.map(f => h('div', { class: 'dbar-grp' }, h('span', { class: 'dbar-lab' }, f.label), f.ctl)),
      h('p', { class: 'status-line' }, 'Avec le pop-up, une page déjà ouverte reste ouverte : les messages arrivent. Elle utilise un peu de mémoire.'),
      h('p', { class: 'status-line' }, 'Sans pop-up ni « Rester ouvert », elle se ferme après 10 minutes hors de l\'écran (sauf pendant un appel). Ta connexion est gardée.'));
    bar.sync = () => {
      paintKeep();
      for (const f of flags) {
        const on = !S.settings || S.settings[f.k] !== false;
        const input = f.ctl.querySelector('input'), state = f.ctl.querySelector('.sw-state');
        if (input.checked !== on) { input.checked = on; state.textContent = on ? 'Activé' : 'Désactivé'; }
      }
    };
    return bar;
  }

  // 1.2.13 (demandé) : mise à jour du système. En mode console, un redémarrage attendu ouvre une fenêtre (« Plus tard » choisi d'avance) ;
  // sinon un petit message. L'avis reste aussi dans « Pour toi › Notifications ».
  function showSystemUpdate(u) {
    if (!u || (!u.restart && !u.available)) return;
    if (!u.restart) { toast(I18N.t('Mises à jour du système disponibles : {n}.', { n: u.available })); return; }
    const busy = (S.running && S.running.length) || $('#modal-root .modal');
    if (!S.console || busy) { toast('Une mise à jour du système attend un redémarrage.'); return; }
    openModal({
      title: 'Mise à jour du système',
      body: h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, 'Une mise à jour du système attend un redémarrage.'),
      buttons: [
        { label: 'Plus tard', id: 'sysup-later', primary: true, onClick: () => {} },
        { label: 'Redémarrer et revenir en mode console', id: 'sysup-restart', onClick: async () => { const r = await call('powerAction', 'restart', 'console'); if (!r || !r.ok) toast((r && r.message) || 'La commande n\'a pas pu être lancée.', true); } }
      ]
    });
  }

  // 1.1.3 (demandé) : petit pop-up d'un message reçu (Discord, Element, chat Steam). Le texte vient de la page : jamais traduit (data-notr).
  function showSocialMsg(m) {
    if (!m || !m.title) return;
    const open = () => { S.socialTab = m.id; showView('social'); };
    if (m.open) { open(); return; }
    let box = $('#omni-msgs');
    if (!box) { box = h('div', { id: 'omni-msgs', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(box); }
    const card = h('div', { class: 'omni-msg' },
      h('button', { type: 'button', class: 'omni-msg-open', onclick: () => { card.remove(); open(); } },
        h('span', { class: 'omni-msg-from' }, h('span', null, m.label), ' · ', h('b', { 'data-notr': '' }, m.title)),
        m.body ? h('span', { class: 'omni-msg-body', 'data-notr': '' }, m.body) : null,
        m.hint ? h('span', { class: 'omni-msg-hint' }, 'Pour voir le texte : dans la page Discord d\'Omni, réglages de Discord › Notifications, active les notifications de bureau.') : null),
      h('button', { type: 'button', class: 'omni-msg-close', title: 'Fermer', 'aria-label': 'Fermer', onclick: () => card.remove() }, icon('close', 16)));
    box.appendChild(card);
    while (box.children.length > 3) box.firstElementChild.remove();
    placeMsgs();
    setTimeout(() => card.remove(), m.hint ? 12000 : 8000);   // le conseil demande un peu plus de temps de lecture
  }

  // 1.1.7 : accès rapides Discord et « Rester ouvert » dans un seul bloc : posés séparément, ils se dessinaient l'un sur l'autre.
  function chatBars(...bars) {
    const list = bars.filter(Boolean);
    return list.length ? h('div', { class: 'chat-bars', id: 'chat-bars' }, list) : null;
  }
  // 1.2.14 (demandé) : en mode bureau, « Réglages » est un menu déroulant, comme les filtres de la bibliothèque : il s'ouvre par-dessus la page
  // et se ferme au clic à côté, avec Échap ou avec le même bouton. La page web est une fenêtre native posée au-dessus d'Omni : pendant que le
  // menu est ouvert, son image la remplace (elle reste active : un appel continue). 1.3.2 (demandé) : le même menu en mode console, à la manette.
  function chatMenuButton(block) {
    S.chatMenuOpen = false;   // page redessinée : le menu repart fermé
    if (!block) return null;
    const btn = h('button', {
      type: 'button', class: 'btn', id: 'chat-menu', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'chat-drop',
      onclick: () => { if (S.chatMenuOpen) closeChatMenu(false); else openChatMenu(); }
    }, 'Réglages', h('span', { class: 'chev-end' }, icon('chev', 14)));
    const drop = h('div', { class: 'plat-menu chat-drop', id: 'chat-drop', role: 'group', 'aria-label': 'Réglages', hidden: true },
      h('div', { class: 'plat-head' }, h('span', null, 'Réglages')), block);
    return h('div', { class: 'plat-wrap', id: 'chat-menu-wrap' }, btn, drop);
  }
  async function openChatMenu() {
    const btn = $('#chat-menu'), drop = $('#chat-drop');
    if (!btn || !drop) return;
    S.chatMenuOpen = true;
    const seq = ++chatMenuSeq;
    { const c = btn.querySelector('.chev-end'); if (c) c.classList.add('up'); }
    btn.setAttribute('aria-expanded', 'true');
    const shot = await call('shopPicture');
    if (seq !== chatMenuSeq) return;
    const frame = $('#shop-frame');
    if (shot && shot.ok && frame) {
      if (shot.image) {
        const img = h('img', { id: 'shop-picture', alt: '' });
        img.src = shot.image;
        try { await img.decode(); } catch (e) { /* image illisible : fond uni */ }
        if (seq !== chatMenuSeq) return;
        frame.appendChild(img);
      }
      await call('shopCover', true);
      if (seq !== chatMenuSeq) return;
    }
    drop.hidden = false;
    const first = drop.querySelector('.discord-bar:not([hidden]) input:not([disabled]), .discord-bar:not([hidden]) button:not([disabled])');
    if (first) first.focus({ preventScroll: true });
  }
  function closeChatMenu(focusBtn) {
    if (!S.chatMenuOpen) return;
    S.chatMenuOpen = false;
    chatMenuSeq++;
    const btn = $('#chat-menu'), drop = $('#chat-drop'), img = $('#shop-picture');
    if (drop) drop.hidden = true;
    if (btn) { const c = btn.querySelector('.chev-end'); if (c) c.classList.remove('up'); btn.setAttribute('aria-expanded', 'false'); if (focusBtn) btn.focus({ preventScroll: true }); }
    call('shopCover', false).then(() => { if (img) img.remove(); });   // la page revient avant que son image ne disparaisse : pas de clignotement
  }
  document.addEventListener('pointerdown', (e) => { if (S.chatMenuOpen && !(e.target.closest && e.target.closest('#chat-menu-wrap'))) closeChatMenu(false); });
  document.addEventListener('keydown', (e) => { if (S.chatMenuOpen && e.key === 'Escape') { e.stopPropagation(); closeChatMenu(true); } }, true);
  document.addEventListener('keydown', (e) => { if (S.shopFull && e.key === 'Escape') { e.stopPropagation(); call('webFullExit'); } }, true);   // 1.3.2 : clavier resté dans Omni

  function buildDiscordBar() {
    const prefs = { mic: S.settings.discordMic !== false, audio: S.settings.discordAudio !== false, screen: S.settings.discordScreen !== false, zoom: Number(S.settings.discordZoom) || 1 };
    const pct = () => Math.round(prefs.zoom * 100) + ' %';
    const zoomMid = h('button', { type: 'button', class: 'btn', id: 'shop-discord-zoom', title: 'Revenir à 100 %', 'aria-label': 'Zoom, revenir à 100 %', onclick: () => apply({ zoomStep: 0 }) }, pct());
    const zoomOut = h('button', { type: 'button', class: 'btn', id: 'shop-discord-zoom-out', title: 'Réduire le zoom', 'aria-label': 'Réduire le zoom', onclick: () => apply({ zoomStep: -1 }) }, '−');
    const zoomIn = h('button', { type: 'button', class: 'btn', id: 'shop-discord-zoom-in', title: 'Agrandir le zoom', 'aria-label': 'Agrandir le zoom', onclick: () => apply({ zoomStep: 1 }) }, '+');
    const hint = h('p', { class: 'status-line', id: 'shop-discord-hint', hidden: true }, 'Micro coupé : Discord n\'entend plus rien. Si le micro ne revient pas après réactivation, recharge la page (↻).');
    const paint = () => {
      zoomMid.textContent = pct();
      zoomOut.disabled = prefs.zoom <= 0.5;
      zoomIn.disabled = prefs.zoom >= 2;
      hint.hidden = prefs.mic;
    };
    async function apply(patch) {
      const r = await call('discordSet', patch);
      if (r && r.prefs) {
        Object.assign(prefs, r.prefs);
        Object.assign(S.settings, { discordMic: prefs.mic, discordAudio: prefs.audio, discordScreen: prefs.screen, discordZoom: prefs.zoom });
        const m = document.getElementById('shop-discord-mic'); if (m) m.checked = prefs.mic;
        const a = document.getElementById('shop-discord-audio'); if (a) a.checked = prefs.audio;
        const sc = document.getElementById('shop-discord-screen'); if (sc) sc.checked = prefs.screen;
        for (const [id, on] of [['shop-discord-mic', prefs.mic], ['shop-discord-audio', prefs.audio], ['shop-discord-screen', prefs.screen]]) {
          const st = document.querySelector('#' + id + ' + .sw-track + .sw-state'); if (st) st.textContent = on ? 'Activé' : 'Désactivé';
        }
      }
      paint();
    }
    const grp = (label, ...kids) => h('div', { class: 'dbar-grp' }, h('span', { class: 'dbar-lab' }, label), ...kids);
    const bar = h('div', { class: 'discord-bar', id: 'discord-bar', role: 'group', 'aria-label': 'Accès rapides Discord' },
      grp('Accès micro', switchCtl('shop-discord-mic', prefs.mic, e => apply({ mic: e.target.checked }), 'Accès micro')),
      grp('Accès sortie audio', switchCtl('shop-discord-audio', prefs.audio, e => apply({ audio: e.target.checked }), 'Accès sortie audio')),
      grp('Partage d\'écran', switchCtl('shop-discord-screen', prefs.screen, e => apply({ screen: e.target.checked }), 'Partage d\'écran')),
      grp('Zoom', zoomOut, zoomMid, zoomIn),
      hint);
    paint();
    return bar;
  }

  function renderShops(page) {
    const main = $('#main');
    main.classList.add('shop-mode');
    const solo = page !== 'shops';   // Instant Gaming et Discord ont chacun leur page ; « Boutiques » regroupe les launchers
    const HEADS = {
      instant: ['Instant Gaming', 'Des clés de jeux à prix réduit, à activer ensuite dans le launcher du jeu. Lien partenaire : un achat soutient le développeur d\'Omni.'],
      discord: ['Discord', null],
      shops: ['Boutiques', 'Les boutiques officielles et Instant Gaming (clés à prix réduit), directement ici. Chacune garde sa propre connexion, séparée de celle des autres.']
    };
    main.appendChild(pageHead(HEADS[page][0], HEADS[page][1]));
    // Instant Gaming est un onglet de la page Boutiques (0.32 : en mode bureau aussi), placé juste après Steam.
    const shops = (S.shops || []).filter(x => solo ? x.id === page : (!x.standalone || x.id === 'instant'));
    if (!solo) {
      const ig = shops.findIndex(x => x.id === 'instant');
      const st = shops.findIndex(x => x.id === 'steam');
      if (ig >= 0 && st >= 0 && ig !== st + 1) { const [it] = shops.splice(ig, 1); shops.splice(shops.findIndex(x => x.id === 'steam') + 1, 0, it); }
    }
    if (!shops.some(x => x.id === S.shopId)) S.shopId = shops.length ? shops[0].id : '';
    // 1.4.4 (demandé) : au bureau, les jeux offerts et la liste de souhaits sont des onglets des Boutiques.
    const sections = !S.console && !solo ? [['free', 'Jeux offerts'], ['wish', 'Souhaits']] : [];
    if (S.shopPage || !sections.some(x => x[0] === S.shopTab)) S.shopTab = '';   // une page demandée précisément passe avant
    if (S.shopTab) S.shopId = '';
    const native = sections.length ? h('div', { class: 'social-native fy-body', id: 'shop-native', hidden: true }) : null;
    const tabs = h('div', { class: 'shop-tabs', id: 'shop-tabs', role: 'tablist', 'aria-label': 'Boutiques' });
    if (solo) tabs.hidden = true;
    const back = h('button', { type: 'button', class: 'btn', id: 'shop-back', title: 'Page précédente', 'aria-label': 'Page précédente', onclick: () => call('shopNav', 'back') }, icon('left', 18));
    const fwd = h('button', { type: 'button', class: 'btn', id: 'shop-fwd', title: 'Page suivante', 'aria-label': 'Page suivante', onclick: () => call('shopNav', 'forward') }, icon('right', 18));
    const reload = h('button', { type: 'button', class: 'btn', id: 'shop-reload', title: 'Actualiser', 'aria-label': 'Actualiser', onclick: () => call('shopNav', 'reload') }, icon('sync', 18));
    const home = h('button', { type: 'button', class: 'btn', id: 'shop-home', title: 'Accueil de la boutique (reconstruit la page si elle est bloquée ; ta connexion est gardée)', 'aria-label': 'Accueil de la boutique', onclick: () => call('shopNav', 'home') }, icon('home', 18));
    const where = h('div', { class: 'shop-where', id: 'shop-where', 'aria-live': 'polite' }, '');
    const browser = h('button', {
      type: 'button', class: 'btn', id: 'shop-browser',
      onclick: async () => { const r = await call('shopNav', 'browser'); if (r && !r.ok) toast(r.message, true); }
    }, 'Ouvrir dans le navigateur');
    // 1.1.4 (demandé) : la page des jeux offerts, depuis la Boutique elle-même (Epic, GOG, Amazon).
    const freeUrl = () => { const c = current(); const lang = S.settings && S.settings.lang; return c && c.free ? (lang && lang !== 'fr' ? c.free.en : c.free.fr) : ''; };
    const freeBtn = h('button', { type: 'button', class: 'btn', id: 'shop-free', hidden: true, onclick: () => open(S.shopId, '', freeUrl()) }, S.console ? 'Jeux offerts' : 'Offerts ici');
    const discordApp = page === 'discord' ? h('button', { type: 'button', class: 'btn', id: 'shop-discord-app', onclick: () => openDiscord() }, 'Ouvrir l\'application Discord') : null;
    // Discord : accès rapides dans l'en-tête de la page : micro, sortie audio, zoom (appliqués tout de suite, sans recharger, et enregistrés).
    const dbar = page === 'discord' ? buildDiscordBar() : null;
    const kbar = page === 'discord' ? buildKeepBar('discord') : null;
    const input = h('input', {
      type: 'search', id: 'shop-query', placeholder: 'Chercher un jeu dans cette boutique…', autocomplete: 'off', maxlength: 100, value: S.shopQuery,
      oninput: e => { S.shopQuery = e.target.value; },
      onkeydown: e => { if (e.key === 'Enter') doSearch(); }
    });
    const searchBtn = h('button', { type: 'button', class: 'btn', id: 'shop-search-btn', onclick: () => doSearch() }, 'Chercher');
    const searchBox = h('div', { class: 'search shop-search', id: 'shop-search' },
      h('label', { for: 'shop-query', class: 'sr-only' }, 'Chercher un jeu dans cette boutique'), input, icon('search', 20));
    const frame = h('div', { class: 'shop-frame', id: 'shop-frame' }, h('p', { class: 'status-line', id: 'shop-loading' }, 'Chargement de la boutique…'));
    const chatBlock = chatBars(dbar, kbar);
    const chatMenu = chatMenuButton(chatBlock);
    const moreRow = h('div', { class: 'shop-tabs shop-more', id: 'shop-more-row', role: 'tablist', 'aria-label': 'Autres boutiques' });
    moreRow.hidden = true;
    // Instant Gaming (lien partenaire) : la mention reste visible tant que son onglet est affiché.
    const affiliate = h('p', { class: 'status-line shop-note', id: 'shop-affiliate', hidden: true }, 'Instant Gaming : des clés de jeux à prix réduit, à activer ensuite dans le launcher du jeu. Lien partenaire : un achat soutient le développeur d\'Omni.');
    // Une seule barre de navigation web : ‹ › ↻, le titre de la page, la recherche dans la boutique et « Ouvrir dans le navigateur ».
    const bar = h('div', { class: 'shop-bar' }, back, fwd, reload, home, where,
      searchBox, searchBtn, freeBtn, discordApp, chatMenu, browser);
    main.appendChild(h('div', { class: 'shop-page' },
      tabs,
      moreRow,
      affiliate,
      bar,
      chatMenu ? null : chatBlock,   // en mode bureau, le bloc est dans le menu « Réglages »
      frame,
      native));

    function current() { return shops.find(x => x.id === S.shopId); }
    // Onglets : les boutiques de tes launchers (ceux où tu as au moins un jeu) et les trois grandes restent visibles ;
    // les autres, rarement utiles, sont rangées sous « Autres boutiques ».
    const tabBtn = (sh) => h('button', {
      type: 'button', role: 'tab', class: 'btn' + (sh.id === S.shopId ? ' primary' : ''), 'data-shop-tab': sh.id,
      'aria-selected': sh.id === S.shopId ? 'true' : 'false',
      onclick: () => open(sh.id, '')
    }, sh.label);
    function paintTabs() {
      const back = keepTab(tabs, moreRow);
      clear(tabs);
      clear(moreRow);
      affiliate.hidden = solo || S.shopId !== 'instant';
      const owned = new Set();
      for (const g of S.games) for (const l of F.launchersOf(g)) owned.add(l);
      const main3 = new Set(['steam', 'epic', 'gog', 'rockstar']);
      const usual = shops.filter(sh => sh.standalone || main3.has(sh.id) || (sh.launcher && owned.has(sh.launcher)) || sh.id === S.shopId);
      const rare = shops.filter(sh => !usual.includes(sh));
      for (const sh of usual) tabs.appendChild(tabBtn(sh));
      if (rare.length) {
        const open2 = !!S.shopMoreOpen || rare.some(sh => sh.id === S.shopId);
        S.shopMoreOpen = open2;
        tabs.appendChild(h('button', {
          type: 'button', class: 'btn', id: 'shop-more', 'aria-expanded': open2 ? 'true' : 'false', 'aria-controls': 'shop-more-row',
          title: 'Boutiques où tu n\'as encore aucun jeu',
          onclick: () => { S.shopMoreOpen = !S.shopMoreOpen; paintTabs(); }
        }, 'Autres boutiques', h('span', { class: 'chev-end' + (open2 ? ' up' : '') }, icon('chev', 14))));
        for (const sh of rare) moreRow.appendChild(tabBtn(sh));
        moreRow.hidden = !open2 || solo;
      } else moreRow.hidden = true;
      for (const [id, label] of sections) tabs.appendChild(h('button', {
        type: 'button', role: 'tab', class: 'btn' + (id === S.shopTab ? ' primary' : ''), 'data-shop-section': id,
        'aria-selected': id === S.shopTab ? 'true' : 'false', onclick: () => showSection(id)
      }, label));
      paintSearch();
      freeBtn.hidden = !freeUrl();
      back();
    }
    // La barre de recherche n'existe que pour la page affichée qui a une recherche à brancher (Steam, Epic, GOG, Ubisoft, Instant Gaming…).
    // Pour les autres (Discord, Rockstar, Amazon, EA, Battle.net, Xbox), la page a sa propre recherche : on ne montre ni champ grisé ni bouton inutile.
    function paintSearch() {
      const c = current();
      const can = !!(c && c.canSearch);
      searchBox.hidden = !can;
      searchBtn.hidden = !can;
      input.disabled = !can;
      searchBtn.disabled = !can;
      input.placeholder = can ? 'Chercher un jeu dans ' + (c.label || 'cette boutique') + '…' : '';
    }
    function showSection(id) {
      closeChatMenu(false);
      S.shopTab = id;
      S.shopId = '';
      paintTabs();
      paintSearch();
      bar.hidden = true;
      frame.hidden = true;
      native.hidden = false;
      updateShopVisibility();   // retire la page web posée par-dessus
      if (window.OmniExtras) window.OmniExtras.renderSection(id, native);
    }
    async function open(id, query, page) {
      closeChatMenu(false);
      S.shopId = id;
      const fromSection = !!S.shopTab;
      S.shopTab = '';
      if (native) native.hidden = true;
      bar.hidden = false;
      frame.hidden = false;
      paintTabs();
      if (fromSection) {
        await new Promise(res => requestAnimationFrame(res));   // la mise en page doit être finie avant de mesurer la zone
        if (S.shopId !== id || !isShopView(S.view)) return;
      }
      const r = shopFrameRect();
      const res = await call('shopShow', id, query || '', r, page || '');
      shopOn = !!(res && res.ok);
      if (res && !res.ok) toast(res.message, true);
      updateShopVisibility();   // un Menu ou une fenêtre s'est peut-être ouvert entre-temps
    }
    function doSearch() {
      const q = S.shopQuery.trim();
      if (!q) return;
      const c = current();
      if (!c || !c.canSearch) { toast('Cette boutique n\'a pas de recherche : utilise la sienne.', true); return; }
      open(c.id, q);
    }
    function paintInfo(info) {
      if (!info || info.id !== S.shopId) return;
      S.shopFull = !!info.full;   // 1.3.2 : vidéo ou partage en plein écran (B à la manette en sort)
      back.disabled = !info.canGoBack;
      fwd.disabled = !info.canGoForward;
      where.textContent = (info.loading ? 'Chargement… ' : '') + shopWhere(info)
        + (info.stuck ? ' — la page ne répond plus : clique sur la maison (Accueil) pour la relancer.' : '');
      paintShopFailed(info);
      where.title = info.url || '';
      const l = $('#shop-loading');
      if (l && info.url) l.remove();
    }
    // Une page qui ne démarre jamais : un message clair au lieu d'un « Chargement… » sans fin.
    if (shopSlow) clearTimeout(shopSlow);
    shopSlow = setTimeout(() => {
      shopSlow = null;
      const l = $('#shop-loading');
      if (l && isShopView(S.view)) l.textContent = 'Cette boutique met du temps à répondre. Essaie les flèches (Actualiser) ou la maison (Accueil), ou « Ouvrir dans le navigateur ».';
    }, 12000);

    paintTabs();
    back.disabled = true;
    fwd.disabled = true;
    shopOff = window.api && window.api.onShop ? window.api.onShop(paintInfo) : null;
    window.addEventListener('resize', sendShopBounds);
    if (typeof ResizeObserver === 'function') {
      shopObserver = new ResizeObserver(sendShopBounds);
      shopObserver.observe(frame);
    }
    // La mise en page doit être terminée avant de mesurer la zone.
    requestAnimationFrame(() => {
      if (!isShopView(S.view)) return;
      if (S.shopTab) showSection(S.shopTab);
      else if (S.shopId) { const page = S.shopPage || ''; S.shopPage = ''; open(S.shopId, '', page); }
    });
  }

  // ---------- Social : discussions Steam et autres launchers ----------
  // Onglet « Chat Steam » : la page officielle du chat Steam, posée dans la fenêtre comme les boutiques (avec la connexion de la boutique Steam).
  // Onglet « Autres launchers » : Epic, Ubisoft, EA et Battle.net gardent leurs amis dans leur application (Omni peut l'ouvrir) ;
  // GOG, Xbox et Rockstar : indiqués comme non disponibles.

  function renderSocial() {
    const main = $('#main');
    main.classList.add('shop-mode');
    // 0.37 : Discord et Element sont des onglets de la page Social, avant « Chat Steam » (mode bureau).
    // 0.40 : le mode console les a aussi (son nouveau menu n'a plus de raccourci Discord à part : tout passe par Social, ouvert en pleine page).
    const withChat = true;
    main.appendChild(pageHead('Social', withChat
      ? 'Discord, Element et le chat Steam, dans la fenêtre (ta connexion reste dans la page, Omni ne la voit pas). Les autres launchers gardent leurs amis dans leur propre application : voir « Autres launchers ».'
      : 'Le chat Steam, dans la fenêtre (ta connexion reste dans la page, Omni ne la voit pas). Les autres launchers gardent leurs amis dans leur propre application : voir « Autres launchers ».'));
    const hasDiscord = withChat && (S.shops || []).some(x => x.id === 'discord');
    const TABS = (hasDiscord ? [{ id: 'discord', label: 'Discord', web: true }] : [])
      .concat((S.social || []).filter(x => withChat || x.id !== 'element').map(x => ({ id: x.id, label: x.id === 'soc-steam' ? 'Chat Steam' : x.label, web: true })))
      .concat(S.console ? [] : [{ id: 'amis', label: 'Amis Steam' }])   // 1.4.4 : au bureau
      .concat([{ id: 'apps', label: 'Autres launchers' }]);
    // 1.4.5 : au bureau, les amis Steam sont dans une colonne à droite ; l'onglet ne sert plus qu'aux fenêtres étroites.
    if (!TABS.some(t => t.id === S.socialTab) || (!S.console && S.socialTab === 'amis' && window.innerWidth >= 1100)) S.socialTab = TABS[0].id;
    const isWeb = id => !!TABS.find(t => t.id === id && t.web);

    const tabs = h('div', { class: 'shop-tabs', id: 'social-tabs', role: 'tablist', 'aria-label': 'Social' });
    const native = h('div', { class: 'social-native', id: 'social-native' });
    // Mode console : la manette ne peut pas écrire dans la page du chat.
    const keyboardNote = S.console ? h('p', { class: 'status-line', id: 'social-keyboard-note' }, 'Pour écrire un message, il faut un clavier : la manette ne peut pas écrire dans la page du chat. Branche un clavier, ou repasse en mode bureau.') : null;
    const back = h('button', { type: 'button', class: 'btn', id: 'shop-back', title: 'Page précédente', 'aria-label': 'Page précédente', onclick: () => call('shopNav', 'back') }, icon('left', 18));
    const fwd = h('button', { type: 'button', class: 'btn', id: 'shop-fwd', title: 'Page suivante', 'aria-label': 'Page suivante', onclick: () => call('shopNav', 'forward') }, icon('right', 18));
    const reload = h('button', { type: 'button', class: 'btn', id: 'shop-reload', title: 'Actualiser', 'aria-label': 'Actualiser', onclick: () => call('shopNav', 'reload') }, icon('sync', 18));
    const home = h('button', { type: 'button', class: 'btn', id: 'shop-home', title: 'Accueil de cette page (reconstruit la page si elle est bloquée ; ta connexion est gardée)', 'aria-label': 'Accueil de la page', onclick: () => call('shopNav', 'home') }, icon('home', 18));
    const where = h('div', { class: 'shop-where', id: 'shop-where', 'aria-live': 'polite' }, '');
    const browser = h('button', { type: 'button', class: 'btn', id: 'shop-browser', onclick: async () => { const r = await call('shopNav', 'browser'); if (r && !r.ok) toast(r.message, true); } }, 'Ouvrir dans le navigateur');
    // Discord : bouton « Ouvrir l'application » et accès rapides (micro, sortie audio, partage d'écran, zoom), visibles seulement sur son onglet.
    const discordApp = hasDiscord ? h('button', { type: 'button', class: 'btn', id: 'shop-discord-app', onclick: () => openDiscord() }, 'Ouvrir l\'application Discord') : null;
    const dbar = hasDiscord ? buildDiscordBar() : null;
    const keepBars = {};
    for (const k of ['discord', 'element', 'soc-steam']) if (TABS.some(x => x.id === k)) keepBars[k] = buildKeepBar(k);
    const chatBlock = chatBars(dbar, ...Object.values(keepBars));
    const chatMenu = chatMenuButton(chatBlock);
    const bar = h('div', { class: 'shop-bar', id: 'social-bar' }, back, fwd, reload, home, where, discordApp, chatMenu, browser);
    const frame = h('div', { class: 'shop-frame', id: 'shop-frame' }, h('p', { class: 'status-line', id: 'shop-loading' }, 'Chargement de la page…'));
    // 1.4.16 (demandé) : la colonne « Amis Steam » se cache et s'affiche, au bureau comme en mode console (choix gardé pour chaque mode).
    const friends = h('aside', { class: 'soc-friends', id: 'social-friends', 'aria-label': 'Amis Steam' });
    const FRIENDS_KEY = S.console ? 'omni.socialFriends.console' : 'omni.socialFriends';
    let withFriends = true, friendsLoaded = false;
    try { withFriends = localStorage.getItem(FRIENDS_KEY) !== 'non'; } catch (e) { /* stockage indisponible */ }
    const friendsBtn = h('button', { type: 'button', class: 'btn soc-fr-toggle', id: 'social-friends-toggle', onclick: () => setFriends(!withFriends) });
    function setFriends(v) {
      withFriends = v;
      try { localStorage.setItem(FRIENDS_KEY, v ? 'oui' : 'non'); } catch (e) { /* le choix vaut pour cette fois */ }
      friends.hidden = !v;
      friendsBtn.setAttribute('aria-pressed', String(v));
      clear(friendsBtn);
      friendsBtn.append(icon('users', 18), h('span', null, v ? 'Cacher les amis Steam' : 'Afficher les amis Steam'));
      if (S.console && hooks.keyChip) friendsBtn.append(hooks.keyChip('x'));
      if (v && !friendsLoaded && window.OmniExtras) { friendsLoaded = true; window.OmniExtras.friendsColumn(friends); }
      sendShopBounds();   // la page du chat prend la place
    }
    const inPage = chatMenu ? null : chatBlock;   // au bureau, le bloc est dans le menu « Réglages »
    main.appendChild(S.console
      ? h('div', { class: 'shop-page soc-cons' }, tabs, keyboardNote, bar, inPage,
        h('div', { class: 'soc-cbody' }, h('div', { class: 'soc-cview' }, native, frame), friends))
      : h('div', { class: 'shop-page soc-desk' }, h('div', { class: 'soc-top' }, tabs, bar, friendsBtn),
        h('div', { class: 'soc-body' }, h('div', { class: 'soc-view' }, native, inPage, frame), friends)));
    // En mode console : le bouton est en haut à droite, dans la barre « Retour » (sur la manette : X).
    const backbar = S.console && $('#c-backbar');
    if (backbar) { const old = $('#social-friends-toggle'); if (old) old.remove(); backbar.appendChild(friendsBtn); }
    setFriends(withFriends);
    const paintKeep = (id) => { for (const k of Object.keys(keepBars)) { keepBars[k].hidden = k !== id; if (k === id) keepBars[k].sync(); } };
    paintKeep(S.socialTab);

    function paintTabs() {
      const back = keepTab(tabs);
      clear(tabs);
      for (const t of TABS) {
        tabs.appendChild(h('button', {
          type: 'button', role: 'tab', class: 'btn' + (t.id === S.socialTab ? ' primary' : ''), 'data-social-tab': t.id,
          'aria-selected': t.id === S.socialTab ? 'true' : 'false', onclick: () => pick(t.id)
        }, t.label));
      }
      back();
    }

    async function pick(id) {
      S.socialTab = id;
      const web = isWeb(id);
      S.shopId = web ? id : '';
      paintTabs();
      native.hidden = web;
      bar.hidden = !web;
      frame.hidden = !web;
      closeChatMenu(false);
      if (discordApp) discordApp.hidden = id !== 'discord';
      if (dbar) dbar.hidden = id !== 'discord';
      paintKeep(id);
      if (keyboardNote) keyboardNote.hidden = !web;
      if (!web) {
        updateShopVisibility();   // retire la page web posée par-dessus
        if (id === 'amis' && window.OmniExtras) window.OmniExtras.renderSection('friends', native);
        else paintApps();
        return;
      }
      back.disabled = true;
      fwd.disabled = true;
      where.textContent = '';
      await new Promise(r => requestAnimationFrame(r));   // la mise en page doit être finie avant de mesurer la zone
      if (S.socialTab !== id || !isShopView(S.view)) return;
      const res = await call('shopShow', id, '', shopFrameRect(), '');
      shopOn = !!(res && res.ok);
      if (res && !res.ok) toast(res.message, true);
      updateShopVisibility();   // un Menu ou une fenêtre s'est peut-être ouvert entre-temps
    }

    // ----- Autres launchers -----
    function paintApps() {
      native.drawn = (native.drawn || 0) + 1;   // une liste d'amis en retard ne recouvre pas cette page
      clear(native);
      native.appendChild(h('p', { class: 'status-line' }, 'Ces launchers gardent leurs amis et leurs discussions dans leur propre application (pas de page web). Omni peut ouvrir l\'application pour toi quand elle existe.'));
      const cards = (S.socialApps || []).map(a => h('section', { class: 'panel soc-app' + (a.unavailable ? ' soc-off' : ''), 'data-app': a.launcher },
        h('h2', { class: 'display' }, a.label),
        h('p', { class: 'status-line' }, a.note),
        a.unavailable ? null : h('button', {
          type: 'button', class: 'btn primary', 'data-app-open': a.launcher,
          onclick: async () => { const r = await call('socialApp', a.launcher); if (r && r.message) toast(r.message, !r.ok); }
        }, 'Ouvrir l\'application')));
      native.appendChild(h('div', { class: 'cards soc-apps', id: 'soc-apps' }, cards));
    }

    function paintInfo(info) {
      if (!info || info.id !== S.shopId) return;
      S.shopFull = !!info.full;   // 1.3.2 : vidéo ou partage en plein écran (B à la manette en sort)
      back.disabled = !info.canGoBack;
      fwd.disabled = !info.canGoForward;
      where.textContent = (info.loading ? 'Chargement… ' : '') + shopWhere(info)
        + (info.stuck ? ' — la page ne répond plus : clique sur la maison (Accueil) pour la relancer.' : '');
      paintShopFailed(info);
      where.title = info.url || '';
      const l = $('#shop-loading');
      if (l && info.url) l.remove();
    }
    if (shopSlow) clearTimeout(shopSlow);
    shopSlow = setTimeout(() => {
      shopSlow = null;
      const l = $('#shop-loading');
      if (l && isShopView(S.view) && isWeb(S.socialTab)) l.textContent = 'Cette page met du temps à répondre. Essaie les flèches (Actualiser) ou la maison (Accueil), ou « Ouvrir dans le navigateur ».';
    }, 12000);
    shopOff = window.api && window.api.onShop ? window.api.onShop(paintInfo) : null;
    window.addEventListener('resize', sendShopBounds);
    if (typeof ResizeObserver === 'function') {
      shopObserver = new ResizeObserver(sendShopBounds);
      shopObserver.observe(frame);
    }
    pick(S.socialTab);
  }

  // Cadence des animations d'Omni : la fréquence de l'écran où se trouve la fenêtre (60 Hz → 60 par seconde, 144 Hz → 144…).
  const Fps = window.OmniFps;
  const pacer = Fps.createPacer({ getHz: () => S.displayHz });

  // ---------- Langue (1.0) ----------
  // Change la langue de toute la page tout de suite (textes, infobulles, dates, clavier QWERTY en anglais), sans la recharger.
  function applyLanguage(lang, quiet) {
    const l = I18T.setLang(I18N.clean(lang));
    if (S.settings) S.settings.lang = l;
    if (hooks.lang) hooks.lang(l);
    if (!quiet && S.view) paintLanguageSensitive();
    return l;
  }
  // Ce qui dépend de la langue et qui n'est pas du texte écrit une fois pour toutes (dates, noms de colonnes, titre de la page…) est redessiné.
  function paintLanguageSensitive() {
    try { showView(S.view, { silent: true, keep: true }); } catch (e) { /* la page courante se redessinera au prochain affichage */ }
  }
  async function setLanguage(lang) {
    const l = I18N.clean(lang);
    if (S.settings && S.settings.lang === l) return l;
    await call('saveSettings', { lang: l });
    const r = applyLanguage(l);
    call('languageChanged', l);   // le processus principal : menu de la zone de notification, boutiques, descriptions des jeux dans la nouvelle langue
    return r;
  }

  // ---------- Démarrage ----------

  // ---------- Pop-up « Nouveautés » (0.38.2) ----------
  // Montré une seule fois après une installation ou une mise à jour (mode bureau), puis à la demande (Options › Outils). Le texte vient de core/nouveautes.js.
  async function openWhatsNew(force) {
    if (!window.api || typeof window.api.whatsNew !== 'function') return false;
    const r = await call('whatsNew', force === true);
    const notes = r && r.ok && Array.isArray(r.notes) ? r.notes : [];
    if (!notes.length) { if (force) toast('Il n\'y a pas de nouveautés à afficher.'); return false; }
    const body = h('div', { class: 'wn', id: 'wn' },
      h('p', { class: 'wn-intro' }, notes.length > 1 ? 'Voici ce qui a changé depuis la dernière fois :' : 'Voici ce qui a changé dans cette version :'),
      notes.map(n => h('section', { class: 'wn-note', 'data-version': n.version },
        h('h3', { class: 'wn-title' }, 'Version ' + n.version + ' — ' + n.title),
        h('ul', { class: 'wn-list' }, (n.items || []).map(t => h('li', null, String(t)))))));
    openModal({
      title: 'Nouveautés d\'Omni ' + (r.version || ''),
      body,
      buttons: [{ label: 'Compris', primary: true, id: 'wn-ok' }],
      onClose: () => { if (force !== true) call('whatsNewSeen'); }   // vu : on ne le remontre pas avant la prochaine version
    });
    return true;
  }

  // Au démarrage, en mode bureau seulement : on attend qu'aucune autre fenêtre ne soit ouverte (quelques essais), sans jamais gêner la manette.
  function scheduleWhatsNew() {
    let tries = 0;
    const attempt = () => {
      if (S.console) return;                       // mode console : on ne dérange pas (rendez-vous au prochain démarrage en mode bureau)
      if (document.querySelector('#modal-root .modal')) { if (++tries <= 8) setTimeout(attempt, 4000); return; }
      openWhatsNew(false);
    };
    setTimeout(attempt, 1800);
  }

  async function boot() {
    window.addEventListener('error', (e) => { call('log', 'Erreur interface : ' + e.message + ' (' + (e.filename || '') + ':' + (e.lineno || '') + ')'); });
    window.addEventListener('unhandledrejection', (e) => { call('log', 'Promesse rejetée : ' + (e.reason && e.reason.message ? e.reason.message : e.reason)); });
    // console.js se charge juste après ce fichier : on attend la fin du chargement de la page avant de démarrer.
    if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    applyState(await call('getState'));
    applyLanguage(S.settings && S.settings.lang, true);   // 1.0 : avant toute construction d'écran
    applyTheme();
    updStart();
    setupDrop();
    for (const ev of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(ev, () => { S.lastInput = Date.now(); }, { capture: true, passive: true });
    if (window.api && window.api.onScreenPick) window.api.onScreenPick((p) => { if (p && p.notice) toast(String(p.notice)); else if (p && p.close) closeScreenPicker(p.token); else openScreenPicker(p); });
    if (window.api && window.api.onDisplay) window.api.onDisplay((p) => { S.displayHz = Number(p && p.hz) || 0; pacer.reset(); if (hooks.display) hooks.display(S.displayHz); });
    if (window.api && window.api.onEnrich) window.api.onEnrich(onEnrich);
    if (window.api && window.api.onSaves) window.api.onSaves((p) => { if (S.savesUi) S.savesUi(p); if (p && p.kind === 'auto' && p.title) toast('Sauvegarde de « ' + p.title + ' » faite.'); });
    if (window.api && window.api.onSteamDl) window.api.onSteamDl(onSteamDl);
    if (window.api && window.api.onInstalls) window.api.onInstalls(onInstalls);   // 1.0.1 (test)
    if (window.api && window.api.onProton) window.api.onProton(onProton);   // 1.2.2
    trayFocus();
    if (window.api && window.api.onLibrary) window.api.onLibrary(onLibraryChanged);
    if (window.api && window.api.onNotice) window.api.onNotice((p) => {   // 1.1.2
      if (p && p.saveChoice) {   // 2.1.7 : raccourci du Bureau, les deux parties sont différentes
        const g = S.games.find(x => x.id === p.saveChoice.gameId);
        if (g) answerSaveChoice(g, p.saveChoice, 'play').then(r => toast(r.message, !r.ok));
        return;
      }
      if (p && p.message) toast(String(p.message), !!p.error);
    });
    if (window.api && window.api.onSocialMsg) window.api.onSocialMsg(showSocialMsg);   // 1.1.3
    if (window.api && window.api.onSystemUpdate) window.api.onSystemUpdate(showSystemUpdate);   // 1.2.13
    if (window.api && window.api.onFreeGames) window.api.onFreeGames((p) => { if (window.OmniExtras) window.OmniExtras.freeNews(p); });   // 1.1.4
    if (window.api && window.api.onWishPrices) window.api.onWishPrices(() => { if (window.OmniExtras) window.OmniExtras.pricesNews(); });   // 2.1.1
    // Jeu lancé depuis Omni qui démarre / se ferme, et fenêtre devant ou non : la console ignore la manette en conséquence (inputguard.js).
    if (window.api && window.api.onGame) window.api.onGame((p) => { const before = Array.isArray(S.running) ? S.running : []; S.running = Array.isArray(p && p.running) ? p.running : []; if (!before.length && S.running.length) { if (window.OmniPlayer) window.OmniPlayer.pause(); if (window.OmniRadio) window.OmniRadio.gameStarted(); } syncAfterGame(before, S.running); paintRunBar(); if (hooks.game) hooks.game(); });
    // 0.40.3 : un redémarrage demande le mode console (ou bureau) alors qu'Omni est déjà ouvert.
    if (window.api && window.api.onAskRestart) window.api.onAskRestart(() => { askRestartOmni(); });
    if (window.api && window.api.onUiMode) window.api.onUiMode((p) => { if (p && typeof p.console === 'boolean') setConsole(p.console).catch(() => {}); });
    paintRunBar();
    splitThemes();
    watchBattery();
    const helpBtn = $('#btn-console-help');   // 0.39.0 : « ? » à côté de « Passer en mode console » : ouvre Options > Aide
    if (helpBtn) helpBtn.addEventListener('click', () => { S.optsTab = 'aide'; showView('sources'); });
    if (window.api && window.api.onFocus) window.api.onFocus((p) => { S.winFocused = !(p && p.focused === false); document.documentElement.classList.toggle('win-blur', !S.winFocused); if (hooks.focus) hooks.focus(); });
    if (!S.startDesktop && (S.settings.consoleAutoStart || S.startConsole) && hooks.enter) await setConsole(true, { instant: true });   // démarrage automatique en mode console (réglage, ou redémarrage demandé depuis le Menu)
    else showView(startPage(), { silent: true });
    // 1.0 : l'écran de bienvenue (première installation, ou passage de la 0.40.3 ou plus ancienne à la 1.0) passe avant tout : pas de synchronisation
    // automatique ni de fenêtre « Nouveautés » tant qu'il n'est pas terminé (core/onboarding.js décide s'il est à faire).
    if (S.onboardingPending && window.OmniOnboarding) window.OmniOnboarding.run().catch((e) => { call('log', 'Écran de bienvenue : ' + (e && e.message ? e.message : e)); finishBoot(); });
    else if (S.welcomePending && window.OmniOnboarding) window.OmniOnboarding.welcome().catch((e) => { call('log', 'Écran « Bienvenue » : ' + (e && e.message ? e.message : e)); }).then(finishBoot);
    else finishBoot();
  }

  // Ce qui démarre une fois l'interface prête (et, la première fois, une fois l'écran de bienvenue terminé).
  function finishBoot() {
    scheduleAutoSync(true);
    scheduleWhatsNew();
    // 2.0.1 : un « Premier démarrage » coupé (plantage, redémarrage) est proposé à la reprise.
    if (window.OmniPremier) setTimeout(() => { window.OmniPremier.maybeResume().catch(() => {}); }, 800);
  }

  // Interface interne pour console.js (même page, rien n'est exposé à l'extérieur).

  // ---------- « À quoi jouer ? » : quelques questions, puis 1 à 3 jeux de la bibliothèque ----------
  // Même fenêtre en mode bureau (souris, clavier) et en mode console (manette : toutes les réponses sont de gros boutons en colonne).
  // La logique (banque de questions, notes, choix des jeux) est dans shared/whattoplay.js.

  function playOrOpen(g) {
    if (S.console && hooks.activate) { hooks.activate(g); return; }
    const c = playChoice(g);
    if (c && (c.mode === 'play' || c.mode === 'install')) doLaunch(g, c.index, c.mode);
    else openGame(g.id);
  }

  // Le questionnaire « À quoi jouer ? » : une fenêtre (mode console, ancien style du bureau)…
  function openWhat() {
    const W = window.OmniWhat;
    if (!W) return;
    if (S.console && !document.querySelector('#modal-root .modal')) { showView('what'); return; }   // 0.40.2 : en mode console aussi, une vraie page (comme au bureau), plus une petite fenêtre
    if (document.querySelector('#modal-root .modal')) return;
    if (!S.games.length) { toast('Ta bibliothèque est vide : synchronise d\'abord tes jeux, puis reviens ici.'); return; }
    const body = h('div', { class: 'wz', id: 'wz' });
    const m = openModal({ title: 'À quoi jouer ?', body });
    runWhat(body, m.close);
  }

  // …ou une page (style Studio du bureau) : c'est le MÊME questionnaire, dessiné dans « body » ; « close » le referme (retour à l'accueil de la page).
  function runWhat(body, close) {
    const W = window.OmniWhat;
    const st = { answers: [], q: null, picks: [], shown: [] };

    const focusFirst = () => {
      const el = body.querySelector('.wz-opt, .wz-play, .btn.primary, .btn');
      if (el) el.focus({ preventScroll: true });
    };
    const askNext = () => {
      st.q = W.nextQuestion(S.games, st.answers);
      st.picks = [];
      if (st.q) paintQuestion(); else paintResult(false);
    };
    const answer = (picks) => {
      st.answers.push({ q: st.q.id, picks });
      askNext();
    };
    // Récapitulatif : tes réponses sous forme de puces ; un clic sur une puce la retire (on peut décocher une réponse à tout moment).
    const recap = () => {
      const chips = [];
      st.answers.forEach((a, i) => {
        const labs = W.optionsFor(a.q, a.picks).filter(o => !o.any).map(o => o.label);
        if (!labs.length) return;
        chips.push(h('button', {
          type: 'button', class: 'wz-ans', 'data-ans': a.q, title: 'Retirer cette réponse', 'aria-label': 'Retirer la réponse : ' + labs.join(', '),
          onclick: () => { st.answers.splice(i, 1); st.shown = []; askNext(); }
        }, h('span', { class: 'wz-ans-t' }, labs.join(' + ')), h('span', { class: 'wz-ans-x', 'aria-hidden': 'true' }, icon('close', 11))));
      });
      return chips.length ? h('div', { class: 'wz-recap', id: 'wz-recap', role: 'group', 'aria-label': 'Tes réponses' }, h('span', { class: 'wz-recap-lab' }, 'Tes réponses :'), chips) : null;
    };
    const goBack = () => {
      if (!st.answers.length) return;
      const last = st.answers.pop();
      const q = W.QUESTIONS.find(x => x.id === last.q);
      st.q = q;
      st.picks = last.picks.slice();
      paintQuestion();
    };

    function paintQuestion() {
      const q = st.q;
      const n = st.answers.length + 1;
      clear(body);
      body.appendChild(h('div', { class: 'wz-step' }, 'Question ' + n + ' sur ' + (n < W.MIN_Q ? W.MIN_Q + ' à ' + W.MAX_Q : W.MAX_Q + ' au plus')));
      body.appendChild(h('h3', { class: 'wz-q', id: 'wz-q' }, q.text));
      if (!st.answers.length) body.appendChild(h('p', { class: 'wz-intro wz-first' }, 'Réponds à quelques questions : je te propose ensuite 1 à 3 jeux de ta bibliothèque.'));
      else { const rc = recap(); if (rc) body.appendChild(rc); }
      const list = h('div', { class: 'wz-opts' + (q.options.length > 4 ? ' wz-many' : ''), role: q.multi ? 'group' : 'list' });
      for (const o of q.options) {
        const on = st.picks.includes(o.id);
        const b = h('button', {
          type: 'button', class: 'wz-opt' + (on ? ' on' : '') + (o.any ? ' any' : ''), 'data-opt': o.id,
          'aria-pressed': q.multi ? String(on) : null,
          onclick: () => {
            const isOn = st.picks.includes(o.id);   // état d'à présent (pas celui du moment où le bouton a été dessiné : c'était la cause du « impossible de décocher »)
            if (!q.multi) {   // choix unique : un clic répond et passe à la suite (même sur la réponse gardée en revenant en arrière) ; pour retirer une réponse : sa puce « ✕ » ou « Passer »
              answer([o.id]);
              return;
            }
            if (o.any) st.picks = isOn ? [] : [o.id];
            else {
              st.picks = st.picks.filter(x => x !== 'any');
              st.picks = isOn ? st.picks.filter(x => x !== o.id) : st.picks.concat(o.id);
            }
            for (const e of list.querySelectorAll('.wz-opt')) {
              const sel = st.picks.includes(e.getAttribute('data-opt'));
              e.classList.toggle('on', sel);
              e.setAttribute('aria-pressed', String(sel));
            }
            const go = body.querySelector('#wz-next');
            if (go) go.textContent = st.picks.length ? 'Continuer' : 'Peu importe, continuer';
          }
        }, h('span', { class: 'wz-tick', 'aria-hidden': 'true' }, q.multi && on ? icon('check', 14) : null), h('span', { class: 'wz-lab' }, o.label));
        list.appendChild(b);
      }
      body.appendChild(list);
      // « Continuer » juste sous les réponses : à la manette, un appui vers le bas l'atteint tout de suite.
      if (q.multi) body.appendChild(h('button', { type: 'button', class: 'btn primary wz-next', id: 'wz-next', onclick: () => answer(st.picks.length ? st.picks.slice() : ['any']) }, st.picks.length ? 'Continuer' : 'Peu importe, continuer'));
      // Mode console (1.4.5, maquette « ConsoleQuestions ») : sous les réponses, deux autres façons de choisir.
      if (S.console) body.appendChild(h('div', { class: 'wz-extra' },
        h('button', { type: 'button', class: 'btn', id: 'wz-random', onclick: () => {
          close();
          const b = document.getElementById('what-random');
          if (!b) return;
          b.click();
          const play = document.getElementById('what-sug-play') || document.getElementById('what-sug-fiche');
          if (play) play.focus({ preventScroll: true });
        } }, icon('dice', 24), 'Au hasard'),
        h('button', { type: 'button', class: 'btn', id: 'wz-roue', onclick: () => { close(); showView('roue'); } }, icon('sync', 24), 'Roue des choix')));
      const foot = h('div', { class: 'wz-foot' });
      if (st.answers.length) foot.appendChild(h('button', { type: 'button', class: 'btn', id: 'wz-prev', onclick: goBack }, 'Question précédente'));
      if (!q.multi) foot.appendChild(h('button', { type: 'button', class: 'btn', id: 'wz-skip', onclick: () => answer(['any']) }, 'Passer cette question'));
      foot.appendChild(h('button', { type: 'button', class: 'btn', id: 'wz-close', onclick: close }, 'Fermer'));
      body.appendChild(foot);
      focusFirst();
    }

    function paintResult(more) {
      clear(body);
      const r = W.suggest(S.games, st.answers, { exclude: more ? st.shown : [] });
      let res = r;
      if (more && !r.picks.length) { st.shown = []; res = W.suggest(S.games, st.answers); }   // tout a été proposé : on repart de zéro
      for (const p of res.picks) st.shown.push(p.game.id);
      if (!res.picks.length) {
        body.appendChild(h('h3', { class: 'wz-q' }, 'Je n\'ai rien à te proposer'));
        body.appendChild(h('p', { class: 'wz-intro' }, 'Aucun jeu de la bibliothèque ne ressort. Synchronise tes jeux puis réessaie.'));
      } else {
        body.appendChild(h('div', { class: 'wz-step' }, res.picks.length > 1 ? 'Voici ' + res.picks.length + ' idées' : 'Voici ma proposition'));
        const rc = recap(); if (rc) body.appendChild(rc);
        body.appendChild(h('h3', { class: 'wz-q', id: 'wz-q' }, res.picks.length > 1 ? 'Ce soir, tu pourrais jouer à…' : 'Ce soir, joue à…'));
        if (res.relaxed) body.appendChild(h('p', { class: 'wz-intro' }, 'Aucun jeu ne correspondait exactement à ton choix d\'installation : j\'ai élargi la recherche à toute la bibliothèque.'));
        const cards = h('div', { class: 'wz-cards' });
        for (const p of res.picks) {
          const g = p.game;
          const c = playChoice(g);
          const verb = !c ? 'Voir la fiche' : c.mode === 'install' ? 'Installer' : 'Jouer';
          cards.appendChild(h('div', { class: 'wz-card', 'data-game': g.id },
            coverNode(g, 'wz-cover', true),
            h('div', { class: 'wz-info' },
              h('div', { class: 'wz-title' }, g.title),
              h('div', { class: 'wz-sub' }, [F.launchersOf(g).join(' · '), (g.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(' — ')),
              h('div', { class: 'wz-why' }, p.reasons.slice(0, 4).map(t => h('span', { class: 'wz-chip' }, t)))),
            h('div', { class: 'wz-acts' },
              h('button', { type: 'button', class: 'btn primary wz-play', onclick: () => { close(); playOrOpen(g); } }, verb),
              c ? h('button', { type: 'button', class: 'btn wz-fiche', onclick: () => { close(); openGame(g.id); } }, 'Voir la fiche') : null)));
        }
        body.appendChild(cards);
      }
      const foot = h('div', { class: 'wz-foot' });
      if (res.picks.length) foot.appendChild(h('button', { type: 'button', class: 'btn', id: 'wz-more', onclick: () => paintResult(true) }, 'Une autre proposition'));
      foot.appendChild(h('button', { type: 'button', class: 'btn', id: 'wz-again', onclick: () => { st.answers = []; st.shown = []; askNext(); } }, 'Recommencer'));
      if (st.answers.length) foot.appendChild(h('button', { type: 'button', class: 'btn', id: 'wz-prev', onclick: goBack }, 'Modifier ma réponse'));
      foot.appendChild(h('button', { type: 'button', class: 'btn', id: 'wz-close', onclick: close }, 'Fermer'));
      body.appendChild(foot);
      focusFirst();
    }

    askNext();
  }

  // ---------- Page « À quoi jouer ? » (style Studio du bureau) ----------
  // Une grande carte : à gauche l'accueil (questionnaire, tirage au hasard, jeu peu joué) ; à droite une suggestion à lancer tout de suite.
  // Le questionnaire est exactement celui de la fenêtre (runWhat), simplement dessiné dans la carte ; « Fermer » revient à l'accueil.
  // 1.1.2 (demandé) : la « Roue des choix », au bureau comme en mode console.
  const roueButton = () => h('button', { type: 'button', class: 'btn', id: 'what-roue', onclick: () => showView('roue') }, icon('dice', 16), 'Roue des choix');
  const quickState = { time: null, mood: null, company: null, seen: [] };
  // 1.4.5 : au bureau, « Aide-moi à choisir » suit la maquette validée : trois questions en gros boutons, la suggestion à droite.
  // La console garde sa page (ci-dessous).
  function renderWhatDesk() {
    const main = $('#main');
    main.appendChild(h('div', { id: 'notice-slot' }));
    const card = h('div', { class: 'wd', id: 'what-card' });
    const left = h('div', { class: 'wd-left', id: 'what-main' });
    const right = h('aside', { class: 'wd-side', id: 'what-side', 'aria-live': 'polite', 'aria-label': 'Suggestion' });
    card.appendChild(left); card.appendChild(right);
    main.appendChild(h('section', { class: 'what-page', id: 'what-page' }, card));
    if (!S.games.length) {
      right.hidden = true;
      left.appendChild(h('h2', { class: 'display' }, 'Ta bibliothèque est vide'));
      left.appendChild(h('p', { class: 'note' }, 'Synchronise d\'abord tes jeux, puis reviens ici : je te proposerai à quoi jouer ce soir.'));
      left.appendChild(h('div', { class: 'wd-acts' }, h('button', { type: 'button', class: 'btn primary', id: 'what-sync', onclick: doSync }, 'Détecter les jeux installés')));
      return;
    }
    let pick = null;
    let again = null;   // « Une autre idée » refait la dernière demande
    const installed = () => S.games.filter(g => F.isInstalled(g));
    const rare = () => S.games.filter(g => F.gameHours(g) < 30);
    function paintSide(g) {
      clear(right);
      const c = playChoice(g);
      const verb = !c ? 'Voir la fiche' : c.mode === 'install' ? 'Installer' : 'Jouer';
      const hrs = F.gameHours(g);
      const sub = [I18N.tr(F.isInstalled(g) ? 'Installé' : 'À installer'), hrs > 0 ? I18N.t('{h} de jeu', { h: fmtHours(hrs) }) : I18N.t('Jamais joué')].join(' · ');
      right.appendChild(h('div', { class: 'wd-sug', 'data-game': g.id },
        h('div', { class: 'wd-lab' }, 'Ma suggestion'),
        h('div', { class: 'wd-pic' }, coverNode(g, 'what-cover', true), h('div', { class: 'wd-title', id: 'what-sug-title', 'data-notr': '' }, g.title)),
        h('div', { class: 'wd-sub', 'data-notr': '' }, sub),
        h('button', { type: 'button', class: 'btn primary wd-big', id: 'what-sug-play', onclick: () => playOrOpen(g) }, c ? icon(c.mode === 'install' ? 'down' : 'play', 16) : null, verb),
        c ? h('button', { type: 'button', class: 'btn wd-big', id: 'what-sug-fiche', onclick: () => openGame(g.id) }, 'Voir la fiche') : null,
        h('button', { type: 'button', class: 'btn wd-big', id: 'what-again', onclick: () => { if (again) again(); } }, 'Une autre idée')));
    }
    function draw(pool, quiet) {
      again = () => draw(pool);
      let list = pool();
      if (!list.length) { if (!quiet) toast('Aucun jeu ne correspond pour l\'instant.'); list = S.games; }
      const others = list.length > 1 && pick ? list.filter(g => g.id !== pick) : list;
      const g = others[Math.floor(Math.random() * others.length)];
      pick = g.id;
      paintSide(g);
    }
    function propose() {
      const W = window.OmniWhat;
      if (!W) return;
      again = propose;
      const picked = quickState;
      const answers = [{ q: 'install', picks: ['installed'] }].concat(['time', 'mood', 'company'].filter(k => picked[k]).map(k => ({ q: picked[k].q, picks: [picked[k].id] })));
      let found = W.suggest(S.games, answers, { exclude: picked.seen }).picks;
      if (!found.length) { picked.seen = []; found = W.suggest(S.games, answers).picks; }
      if (!found.length) { toast('Aucun jeu ne correspond pour l\'instant.'); return; }
      const g = found[0].game;
      picked.seen.push(g.id);
      pick = g.id;
      paintSide(g);
    }
    const GROUPS = [
      ['time', 'Combien de temps as-tu ?', [['t30', 'time', '30 min'], ['t1', 'time', '1 h'], ['t3', 'time', '2 ou 3 h'], ['tlong', 'time', 'Toute la soirée']]],
      ['mood', 'Tu as envie de quoi ?', [['calm', 'energy', 'Détente'], ['hard', 'energy', 'Défi'], ['story', 'story', 'Histoire'], ['action', 'mood', 'Action']]],
      ['company', 'Avec qui ?', [['solo', 'company', 'Seul'], ['coop', 'company', 'En coop'], ['versus', 'company', 'Contre d\'autres'], ['none', '', 'Peu importe']]]
    ];
    function paintQuestions() {
      clear(left);
      right.hidden = false;
      for (const [group, title, options] of GROUPS) {
        const row = h('div', { class: 'wd-row', role: 'group', 'aria-label': title });
        const paint = () => row.querySelectorAll('button').forEach(b => {
          const on = quickState[group] ? b.id === 'wq-' + quickState[group].id : b.id === 'wq-none';
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        for (const [id, q, label] of options) {
          row.appendChild(h('button', { type: 'button', class: 'wd-opt', id: 'wq-' + id, onclick: () => {
            quickState[group] = id === 'none' || (quickState[group] && quickState[group].id === id) ? null : { id, q };
            quickState.seen = [];
            paint();
          } }, label));
        }
        paint();
        left.appendChild(h('h2', { class: 'wd-q' }, title));
        left.appendChild(row);
      }
      left.appendChild(h('div', { class: 'wd-acts' },
        h('button', { type: 'button', class: 'btn primary', id: 'wq-go', onclick: propose }, 'Proposer un jeu'),
        h('button', { type: 'button', class: 'btn', id: 'what-random', onclick: () => draw(installed) }, 'Au hasard'),
        h('button', { type: 'button', class: 'btn', id: 'what-rare', onclick: () => draw(rare) }, 'Un jeu peu joué'),
        h('button', { type: 'button', class: 'link-btn', id: 'what-start', onclick: start }, 'Répondre à un questionnaire')));
    }
    function start() {
      if (!window.OmniWhat) return;
      right.hidden = true;
      clear(left);
      const body = h('div', { class: 'wz', id: 'wz' });
      left.appendChild(body);
      runWhat(body, paintQuestions);
    }
    paintQuestions();
    draw(() => (installed().length ? installed() : S.games), true);
    again = propose;
  }

  function renderWhat() {
    if (!S.console) { renderWhatDesk(); return; }
    const main = $('#main');
    main.appendChild(h('div', { id: 'notice-slot' }));
    main.appendChild(h('h1', { class: 'sr-only' }, 'À quoi jouer ?'));
    const card = h('div', { class: 'what-card', id: 'what-card' });
    const left = h('div', { class: 'what-main', id: 'what-main' });
    const right = h('aside', { class: 'what-side', id: 'what-side', 'aria-live': 'polite', 'aria-label': 'Suggestion' });
    card.appendChild(left); card.appendChild(right);
    main.appendChild(h('section', { class: 'what-page', id: 'what-page' }, card));
    if (!S.games.length) {
      card.classList.add('running');
      left.appendChild(h('h2', { class: 'what-title display' }, 'Ta bibliothèque est vide'));
      left.appendChild(h('p', { class: 'what-text' }, 'Synchronise d\'abord tes jeux, puis reviens ici : je te proposerai à quoi jouer ce soir.'));
      left.appendChild(h('div', { class: 'what-btns' }, h('button', { type: 'button', class: 'btn primary', id: 'what-sync', onclick: doSync }, 'Détecter les jeux installés'), roueButton()));
      return;
    }
    let pick = null;
    const installedPool = () => S.games.filter(g => F.isInstalled(g));
    const rarePool = () => S.games.filter(g => F.gameHours(g) < 30);   // jamais joués compris
    function draw(pool, quiet) {
      let list = pool();
      if (!list.length) { if (!quiet) toast('Aucun jeu ne correspond pour l\'instant.'); list = S.games; }
      const others = list.length > 1 && pick ? list.filter(g => g.id !== pick) : list;
      const g = others[Math.floor(Math.random() * others.length)];
      pick = g.id;
      paintSide(g);
    }
    function paintSide(g) {
      clear(right);
      const c = playChoice(g);
      const verb = !c ? 'Voir la fiche' : c.mode === 'install' ? 'Installer' : 'Jouer';
      const hrs = F.gameHours(g);
      const sub = [(g.genres || []).slice(0, 2).join(', '), hrs > 0 ? fmtHours(hrs) : 'Jamais joué'].filter(Boolean).join(' • ');
      right.appendChild(h('div', { class: 'what-sug', 'data-game': g.id },
        h('div', { class: 'what-sug-img' }, coverNode(g, 'what-cover', true),
          h('span', { class: 'what-sug-tag' }, F.launchersOf(g).join(' · '))),
        h('div', { class: 'what-sug-info' },
          h('div', { class: 'what-sug-lab' }, 'Ma suggestion'),
          h('div', { class: 'what-sug-title', id: 'what-sug-title' }, g.title),
          h('div', { class: 'what-sug-sub' }, sub),
          h('div', { class: 'what-sug-acts' },
            h('button', { type: 'button', class: 'btn primary', id: 'what-sug-play', onclick: () => playOrOpen(g) }, c ? icon(c.mode === 'install' ? 'down' : 'play', 16) : null, verb),
            c ? h('button', { type: 'button', class: 'btn', id: 'what-sug-fiche', onclick: () => openGame(g.id) }, 'Voir la fiche') : null))));
    }
    function paintIntro() {
      card.classList.remove('running');
      clear(left);
      left.appendChild(h('span', { class: 'what-badge' }, icon('dice', 14), 'Suggestion intelligente'));
      left.appendChild(h('h2', { class: 'what-title display', id: 'what-title' }, 'Tu hésites sur ta prochaine partie ?'));
      left.appendChild(h('p', { class: 'what-text' }, 'Réponds à quelques questions : je te propose ensuite 1 à 3 jeux de ta bibliothèque. Tu peux aussi laisser le hasard choisir.'));
      left.appendChild(h('div', { class: 'what-btns' },
        h('button', { type: 'button', class: 'btn primary', id: 'what-start', onclick: start }, 'Répondre aux questions'),
        h('button', { type: 'button', class: 'btn', id: 'what-random', onclick: () => draw(installedPool) }, 'Tirer au hasard parmi mes jeux installés'),
        h('button', { type: 'button', class: 'btn', id: 'what-rare', onclick: () => draw(rarePool) }, 'Découvrir un jeu peu joué (< 30 h)'),
        roueButton()));
      left.appendChild(quickChoice());
      const first = left.querySelector('#what-start');
      if (first && S.view === 'what') first.focus({ preventScroll: true });
    }
    // 1.1.3 : choix rapide (temps, envie, avec qui) sans passer par le questionnaire ; la proposition s'affiche à droite.
    function quickChoice() {
      const W = window.OmniWhat;
      const picked = quickState;
      const groups = [
        ['time', 'Temps', [['t30', 'time', '30 min'], ['t1', 'time', '1 h'], ['t3', 'time', '2-3 h'], ['tlong', 'time', 'Soirée']]],
        ['mood', 'Envie', [['calm', 'energy', 'Détente'], ['hard', 'energy', 'Défi'], ['story', 'story', 'Histoire'], ['action', 'mood', 'Action']]],
        ['company', 'Avec', [['solo', 'company', 'Seul'], ['coop', 'company', 'En coop'], ['versus', 'company', 'Contre d\'autres']]]
      ];
      const box = h('div', { class: 'what-quick', id: 'what-quick' }, h('h3', { class: 'what-quick-t' }, 'Choix rapide'));
      for (const [group, title, options] of groups) {
        const chips = h('div', { class: 'chips', role: 'group', 'aria-label': title });
        for (const [id, q, label] of options) {
          const on = () => picked[group] && picked[group].id === id;
          chips.appendChild(h('button', { type: 'button', class: 'chip' + (on() ? ' on' : ''), id: 'wq-' + id, 'aria-pressed': on() ? 'true' : 'false', onclick: (e) => {
            picked[group] = on() ? null : { id, q };
            picked.seen = [];
            chips.querySelectorAll('.chip').forEach((b) => { const sel = !!picked[group] && b.id === 'wq-' + picked[group].id; b.classList.toggle('on', sel); b.setAttribute('aria-pressed', sel ? 'true' : 'false'); });
          } }, label));
        }
        box.appendChild(h('div', { class: 'what-quick-row' }, h('span', { class: 'what-quick-l' }, title), chips));
      }
      box.appendChild(h('button', { type: 'button', class: 'btn', id: 'wq-go', onclick: () => {
        if (!W) return;
        const answers = [{ q: 'install', picks: ['installed'] }].concat(['time', 'mood', 'company'].filter(k => picked[k]).map(k => ({ q: picked[k].q, picks: [picked[k].id] })));
        let found = W.suggest(S.games, answers, { exclude: picked.seen }).picks;
        if (!found.length) { picked.seen = []; found = W.suggest(S.games, answers).picks; }
        if (!found.length) { toast('Aucun jeu ne correspond pour l\'instant.'); return; }
        const g = found[0].game;
        picked.seen.push(g.id);
        pick = g.id;
        paintSide(g);
      } }, 'Proposer un jeu'));
      return box;
    }
    function start() {
      if (!window.OmniWhat) return;
      card.classList.add('running');
      clear(left);
      const body = h('div', { class: 'wz', id: 'wz' });
      left.appendChild(body);
      runWhat(body, paintIntro);
    }
    paintIntro();
    draw(() => (installedPool().length ? installedPool() : S.games), true);
  }

  window.LudoApp = {
    S, F, h, icon, $, clear, call, toast, hooks, coverNode, dotColor, fmtHours, ago, playChoice, canLaunch, canInstall, steamId, launcherApp,
    I18N, applyLanguage, setLanguage, segmented, buildAccessCards, renderConnexion, finishBoot, applyState, detectPanel, buildLaunchersCard, closeChatMenu,
    pageHead, setRow, setCard, switchRow, SORTS, doLaunch, openGame, openStorePage, openShopPage, clearAllFilters, focusLibrarySearch, jumpToLetter, setFavorite, showView, refresh, renderChrome, openModal, confirmModal, forceCloseFlow, doSync, openDiscord, updateShopVisibility, setConsole, openStylePick, volumeSlider, volText, setConsoleStyle, SOUND_PACK_CHOICES, STICK_CHOICES, buildDisplayPanel, applyTheme, redrawThemeDots,
    THEMES, PAGE_SIZE, makeRecycler, themeGroup, closeThemePop, curTheme, UI_SCALES, explain, splitExplain, openWhat, pacer,
    achState, achievementList, loadSteamAchievements, dlcPanel, startMaintain, maintainIndex, cloudSaveDialog, cloudIndex, userCats, toggleGameCat, fmtDisk, needSourceIndex, askRestartOmni,
    dlActiveRows, openAddModal, startPage, goAccounts, onLeavePage, openPhoneModal, phoneNetHelp, fmtEta, fmDescribe, sendShopBounds,
    // 2.1.1 : les colonnes de « Détail » en mode console
    wantSizes: dtWantAll,
    tableInfo: g => { const rel = String(g.releaseDate || ''); dtWant(g); return { size: sizeText(g), ach: achOf(g), year: (/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(rel) || [])[1] || rel }; }
  };

  boot();
})();
