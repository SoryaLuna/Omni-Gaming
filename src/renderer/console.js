'use strict';
// Mode console : accueil (jeu en grand + ligne des jeux installés), bibliothèque, fiche, Guide, réglages,
// et navigation à la manette ou au clavier.
// S'appuie sur app.js (window.LudoApp) ; ne contient aucune logique de jeu, seulement de l'affichage et des touches.
(function () {
  const A = window.LudoApp;
  const Sp = window.LudoSpatial;
  if (!A || !Sp) return;
  const { S, F, h, icon, $, clear, call, toast, hooks } = A;

  // Isolation de la manette (voir shared/inputguard.js) : ignorée tant qu'un jeu lancé depuis Omni tourne ou que la fenêtre n'est pas devant,
  // puis 500 ms de sécurité au retour. Depuis la 0.30, quitter Omni ou le mode console n'est plus interdit pendant une partie :
  // Omni demande (annuler / « le jeu est fermé » / quitter quand même), car un état « jeu en cours » resté par erreur bloquait tout.
  // Manettes réelles seulement (un casque, un clavier ou une souris qui se déclarent « manette » sont ignorés) : voir shared/padfilter.js.
  const PF = window.OmniPadFilter || { isGamepad: p => !!p && p.connected !== false, realPads: l => Array.from(l || []).filter(p => p && p.connected !== false), shortName: id => String(id || '').replace(/\s*\(.*$/, ''), anyTouched: () => false, activePad: () => null, createPointerWatch: () => ({ moved: () => false }), isRealKey: () => true };
  const guard = window.OmniInputGuard ? window.OmniInputGuard.createGuard() : null;
  const syncGuard = (now) => { if (!guard) return; guard.setRunning(S.running, now); guard.setFocus(S.winFocused !== false, now); };
  const canExit = () => { syncGuard(performance.now()); return !guard || guard.canExit(); };
  const gameName = () => (guard && guard.gameTitle()) || '';

  // Quitter Omni ou le mode console. Sans jeu en cours : comme avant (avec ou sans confirmation). Avec un jeu en cours (d'après Omni) :
  // une fenêtre à trois réponses, au lieu d'un blocage. « Le jeu est fermé » remet le suivi à zéro et laisse l'utilisateur dans Omni.
  // opts : { title, text, label, confirm (demander même sans jeu), run }
  function leave(opts) {
    if (canExit()) {
      if (!opts.confirm) { opts.run(); return Promise.resolve(true); }
      return A.confirmModal(opts.title, opts.text, opts.label, true).then(ok => { if (ok) opts.run(); return !!ok; });
    }
    const name = gameName();
    return new Promise(resolve => {
      let done = false;
      const fin = v => { if (!done) { done = true; resolve(v); } };
      A.openModal({
        title: opts.title,
        body: h('div', { class: 'c-leave', style: 'line-height:1.6;color:var(--text2)' },
          h('p', { style: 'margin:0 0 10px' }, 'Omni pense qu\'un jeu est encore en cours' + (name ? ' (« ' + name + ' »)' : '') + '. ' + opts.text),
          h('p', { style: 'margin:0' }, 'Si le jeu est en fait déjà fermé, choisis « Le jeu est fermé » : Omni oublie la partie et la manette redevient utilisable.')),
        buttons: [
          { label: 'Annuler', id: 'c-leave-cancel', onClick: () => fin(false) },
          { label: 'Le jeu est fermé', id: 'c-leave-closed', primary: true, onClick: async () => { await call('forgetRunning'); fin(false); } },
          { label: 'Forcer la fermeture du jeu', id: 'c-leave-force', danger: true, onClick: async () => { fin(false); await A.forceCloseFlow('', name); } },
          { label: opts.label + ' quand même', id: 'c-leave-anyway', danger: true, onClick: () => { fin(true); opts.run(); } }
        ],
        onClose: () => fin(false)
      });
    });
  }

  const C = {
    tab: 'installed',          // accueil : installed (les jeux installés, derniers joués d'abord) | fav
    pill: 'all',               // bibliothèque : filtre actif
    device: 'kbd', selId: null, lastTile: null, list: [], sig: '', cur: '', from: 'home', focusNav: null,
    held: {}, raf: 0, padId: '', activeId: '', padIds: [], guideFrom: null, lastSetting: null, hintRaf: 0, clock: 0,
    coll: null, collKind: 'all', stickAcc: 0, stickTs: 0, syncing: false, launchTimer: 0, lastFocusCall: 0,
    query: '', kbArrow: false, kbFrom: null, searchRaf: 0,   // recherche : texte saisi, clavier à l'écran
    sort: 'az'                 // 0.39 : tri de la bibliothèque (le même choix que sur le bureau ; par défaut A → Z comme avant)
  };

  // Depuis la 0.24 : plus d'onglet « Récents » ni « Installés » dans la barre. L'accueil montre les jeux installés en bas de l'écran,
  // les derniers joués en premier (ce que faisait « Récents ») ; seuls les favoris ont leur propre page d'accueil.
  const TABS = [['installed', 'Installés'], ['fav', 'Favoris']];
  const homeTab = () => 'installed';
  // 1.1.2 : curseur à la manette (voir « Curseur à la manette » plus bas)
  const Ptr = window.OmniPointer ? window.OmniPointer.create({ doc: document, win: window }) : null;
  const LAUNCH_MS = 2600;   // durée de l'animation de lancement
  const RIBBON_MAX = 200;
  const SETTINGS_VIEWS = ['connexion', 'system', 'sources'];   // 0.40.2 : l'ancienne page « Réglages » (trois tuiles + Apparence) n'existe plus, la nouvelle interface la remplace
  const PAGE_VIEWS = ['library', 'collections'];   // pages en grille de jeux
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const I18N = window.OmniI18n;   // 1.0 : langues
  const plural = (n, one, many) => I18N.plural(n, one, many);
  const cssEscape = s => String(s).replace(/["\\]/g, '\\$&');

  // ---------- Barre du haut : Accueil · Jeux · Collections · Cartes · Multimédia (1.4.5, maquette validée) ----------
  // LB / RB font le tour de ces cinq pages. Les favoris et « À quoi jouer ? » restent dans le menu.
  // Le reste (Social, Boutique, Options, Arrêt…) est dans le menu, « centre de contrôle » (PS5 : barre du bas ; Xbox : panneau à gauche)
  // (bouton « Menu » en haut, touche Menu / Start de la manette, M, C ou Échap au clavier) : voir openGuide.

  hooks.navItems = () => [
    ['home', 'Accueil', 'home', 'tab'],
    ['library', 'Jeux', 'grid', 'view'],
    ['collections', 'Collections', 'layers', 'view'],
    ['cartes', 'Cartes', 'cards', 'view'],
    ['media', 'Multimédia', 'tv', 'view']
  ];
  hooks.isCurrent = (id, view) => {
    if (id === 'home') return view === 'home';
    if (id === 'media') return view === 'media' || view === 'lecture' || view === 'radio';
    return id === view;
  };
  hooks.activate = g => activate(g);
  hooks.navigate = (kind, id) => {
    if (id === 'home') { goHome(); return true; }
    if (id === 'collections') C.coll = null;
    return false;
  };
  function goHome(tab) { C.tab = tab || homeTab(); C.selId = null; C.sig = ''; A.showView('home'); }
  // 1.4.5 (maquette validée) : deux styles au choix, « PS5 » (petite rangée en haut, jeu en grand) et « Xbox » (grandes tuiles et rubriques).
  const xboxStyle = () => !!(S.settings && S.settings.consoleStyle === 'xbox');

  const CS = window.OmniConsoleStyle;   // 2.0.2 : noms « Cinéma » et « Mosaïque », sons et icônes qui suivent le style
  // Sons du mode console (réglage « Sons du mode console » : style et volume) : voir shared/sound.js (sons enregistrés : shared/sons-ps5.js, et 1.1.4 shared/sons-orbite.js).
  const Snd = window.LudoSound
    ? window.LudoSound.create({ AudioContext: window.AudioContext || window.webkitAudioContext, getVolume: () => S.settings && S.settings.consoleVolume, getPack: () => CS.soundPack(S.settings), samples: window.LudoSonsPs5, samplesXbox: window.LudoSonsOrbite, styles: window.LudoSonsStyles })
    : { play: () => false };
  hooks.sound = name => Snd.play(name);

  // 1.4.5 : les touches LB / RB autour des pages, et le bouton « Menu » (les lettres suivent la manette ou le clavier utilisé).
  function paintTopKeys() {
    const nav = $('#nav');
    if (!nav) return;
    for (const k of ['lb', 'rb']) {
      let el = $('#c-' + k);
      if (!el) {
        el = h('span', { class: 'c-shoulder', id: 'c-' + k, 'aria-hidden': 'true' });
        nav.parentNode.insertBefore(el, k === 'lb' ? nav : nav.nextSibling);
      }
      clear(el);
      el.appendChild(keyChip(k));
    }
    const key = $('#c-menu-key');
    if (key) { clear(key); key.appendChild(keyChip('menu')); }
  }

  // Partie droite de la barre : manette ou clavier, batterie, bouton Menu, heure.
  function buildTopRight() {
    const box = $('#c-top-right');
    if (!box || $('#c-pad-pill')) return;   // 2.1.5 : la pastille « jeu en cours » peut déjà y être
    box.appendChild(h('span', { class: 'c-padpill', id: 'c-pad-pill' }, icon('pad', 22), h('span', { id: 'c-pad-pill-text' }, 'Clavier')));
    box.appendChild(h('span', { class: 'c-battery', id: 'c-battery', role: 'img', hidden: true },
      h('span', { class: 'bat-body', 'aria-hidden': 'true' }, h('span', { class: 'bat-fill' }), h('span', { class: 'bat-bolt' })),
      h('span', { class: 'bat-pct', id: 'c-battery-pct' })));
    // 1.4.16 (maquette validée) : style Xbox, deux boutons carrés à droite : Notifications et Menu (cachés en style PS5).
    box.appendChild(h('button', { type: 'button', class: 'c-sqbtn', id: 'c-notif-btn', 'aria-label': 'Notifications', title: 'Notifications', onclick: () => A.showView('foryou') },
      icon('bell', 30), h('span', { class: 'c-notif-dot', id: 'c-notif-dot', 'aria-hidden': 'true', hidden: true })));
    box.appendChild(h('button', { type: 'button', class: 'c-menubtn', id: 'c-menu-btn', 'aria-label': 'Menu', onclick: () => openGuide() },
      h('span', { class: 'c-menu-ic', 'aria-hidden': 'true' }, icon('menu', 30)), h('span', { id: 'c-menu-key', 'aria-hidden': 'true' }), h('span', { class: 'c-menu-txt' }, 'Menu')));
    box.appendChild(h('span', { class: 'c-clock', id: 'c-clock' }));
  }

  // Le point sur la cloche : il reste des notifications non lues (lecture locale, seulement en style Xbox).
  function paintNotifDot() {
    if (!xboxStyle()) return;
    call('extrasNotifs').then(r => { const d = $('#c-notif-dot'); if (d && r) d.hidden = !r.unread; }).catch(() => {});
  }

  // 1.0 : indicateur de batterie, à côté de l'heure : seulement sur un PC portable (le programme vérifie qu'une batterie existe : un PC fixe répond aussi « 100 % »
  // à navigator.getBattery), et en direct (le navigateur prévient quand le niveau ou la charge change).
  const BAT = { mgr: null, on: false, token: 0 };
  function paintBattery() {
    const el = $('#c-battery'), m = BAT.mgr;
    if (!el || !m) return;
    const pct = Math.max(0, Math.min(100, Math.round((Number(m.level) || 0) * 100)));
    const txt = pct + ' %';
    el.hidden = false;
    el.classList.toggle('charging', !!m.charging);
    el.classList.toggle('low', !m.charging && pct <= 15);
    el.style.setProperty('--bat', String(pct));
    $('#c-battery-pct').textContent = txt;
    const label = 'Batterie : ' + txt + (m.charging ? ', en charge' : '');
    el.setAttribute('aria-label', label);
    el.title = label;
  }
  async function startBattery() {
    const token = ++BAT.token;
    if (BAT.on || typeof navigator.getBattery !== 'function') return;
    let present = false;
    try { const r = await call('hasBattery'); present = !!(r && r.present); } catch (e) { present = false; }
    if (!present || token !== BAT.token || !S.console) return;
    let m = null;
    try { m = await navigator.getBattery(); } catch (e) { m = null; }
    if (!m || token !== BAT.token || !S.console) return;
    BAT.mgr = m; BAT.on = true;
    for (const ev of ['levelchange', 'chargingchange']) m.addEventListener(ev, paintBattery);
    paintBattery();
  }
  function stopBattery() {
    BAT.token++;
    if (BAT.mgr) for (const ev of ['levelchange', 'chargingchange']) BAT.mgr.removeEventListener(ev, paintBattery);
    BAT.mgr = null; BAT.on = false;
    const el = $('#c-battery');
    if (el) el.hidden = true;
  }

  // 0.40 : plus de bouton Options en haut à droite : les Options sont dans le menu du bas (icône engrenage).

  function updateClock() {
    const el = $('#c-clock');
    if (el) el.textContent = new Date().toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' });
  }

  function updatePadText() {
    const el = $('#c-pad-state');
    if (el) el.textContent = padText();
    const t = $('#c-pad-pill-text');
    if (t) t.textContent = C.device === 'pad' && C.padId ? 'Manette' : 'Clavier / souris';
  }

  // ---------- Aide en bas de l'écran (les touches changent selon qu'on utilise la manette ou le clavier) ----------

  const KEYS = {
    ok: ['A', 'Entrée'], back: ['B', 'Échap'], x: ['X', 'D'], y: ['Y', 'F'],
    lt: ['LT·RT', 'PgPréc·PgSuiv'], lbrb: ['LB·RB', 'A·E'], menu: ['≡', 'M'], rs: ['Stick D', 'PgPréc·PgSuiv'], az: ['LT·RT maintenu', 'Maj + lettre']
  };
  // Icônes de la manette : Xbox, PlayStation ou Nintendo (reconnues toutes seules, ou choisies à la main dans le Menu / les réglages).
  const GL = window.OmniGlyphs;
  const glyphChoice = () => (S.settings && S.settings.consoleGlyphs) || 'auto';
  // Les icônes suivent la manette qu'on utilise vraiment : la dernière touchée parmi celles qui sont branchées (Xbox, puis Sony, puis Switch… dans n'importe quel ordre).
  const glyphPadId = () => (C.activeId && C.padIds.includes(C.activeId) ? C.activeId : C.padId);
  const glyphFamily = () => (GL ? GL.resolve(glyphChoice(), glyphPadId()) : 'xbox');
  // La manette ou sa famille a changé : on redessine tout de suite l'aide en bas, les touches dans les boutons et l'aperçu des Réglages.
  function refreshGlyphs() {
    C.hintSig = '';
    if (S.console) paintHints();
    const row = document.getElementById('g-glyphs');
    if (row && typeof row._paint === 'function') row._paint();
  }
  // 0.40.2 : les raccourcis clavier suivent la POSITION des touches (comme ZQSD dans un jeu) : « LB · RB » = les touches à gauche et à droite de Z / W,
  // écrites « A · E » sur un clavier AZERTY et « Q · E » sur un clavier QWERTY. L'aide du bas affiche ce qui est vraiment écrit sur les touches (shared/kbdlayout.js).
  const KB = window.OmniKbd ? window.OmniKbd.create({ language: navigator.language, keyboard: navigator.keyboard }) : null;
  // LB ou RB seul (barre des réglages) : la moitié de « LB·RB » à la manette, la lettre de la touche au clavier.
  const half = k => (k === 'lb' ? 0 : 1);
  const rawKeyName = k => (k === 'lb' || k === 'rb' ? (C.device === 'pad' ? (GL ? GL.label(glyphFamily(), 'lbrb') : 'LB·RB').split('·')[half(k)] : (KB ? KB.label(k === 'lb' ? 'KeyQ' : 'KeyE') : (k === 'lb' ? 'A' : 'E'))) : keyNameOf(k));
  // 1.1.3 : à la manette, le nom donné est celui du bouton réellement utilisé (boutons échangés dans les Options).
  const keyName = k => {
    if (C.device !== 'pad') return rawKeyName(k);
    const real = padKey(k);
    return real ? rawKeyName(real) : window.OmniPadMap.buttonName(window.OmniPadMap.clean(S.settings.padMap)[k]);
  };
  const keyNameOf = k => (C.device === 'pad' ? (k === 'az' ? (GL ? GL.label(glyphFamily(), 'lt') : 'LT·RT') + ' maintenu' : GL ? GL.label(glyphFamily(), k) : KEYS[k][0]) : (k === 'lbrb' && KB ? KB.pairLabel() : KEYS[k][1]));
  // 0.40 : à la manette, les boutons de face prennent la couleur de la manette détectée (Xbox, PlayStation ; Nintendo reste neutre).
  const padColor = k => (C.device === 'pad' && GL && GL.color ? GL.color(glyphFamily(), k) : '');
  // 0.40.2 : les boutons de la manette sont DESSINÉS (traits SVG : croix, rond, carré, triangle, menu, stick) et non plus écrits avec des caractères,
  // dont la forme variait d'une police à l'autre sous Windows. Gâchettes et épaulières : deux petites pastilles « LB » « RB » ; clavier : le texte de la touche.
  const SVGNS = 'http://www.w3.org/2000/svg';
  function glyphSvg(parts, cls) {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'kg' + (cls ? ' ' + cls : '')); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    for (const part of parts) {
      const el = document.createElementNS(SVGNS, part.t || 'path');
      for (const [a, v] of Object.entries(part)) if (a !== 't') el.setAttribute(a, v);
      svg.appendChild(el);
    }
    return svg;
  }
  // Le bouton qui sert réellement à cette action ('' : un bouton sans icône connue).
  function padKey(k) {
    const map = S.settings && S.settings.padMap;
    return window.OmniPadMap && map && k in window.OmniPadMap.DEFAULTS ? window.OmniPadMap.glyphFor(map, k) : k;
  }
  // Contenu d'une touche : { nodes, cls } pour la manette (dessin), ou du texte au clavier.
  function keyParts(k) {
    if (C.device !== 'pad' || !GL || !GL.shape || k === 'az') {
      const t = keyName(k);
      return { nodes: [t], cls: (C.device === 'pad' ? '' : ' alt') + (t.length > 3 ? ' wide' : ''), label: t };
    }
    // 1.1.3 : un bouton échangé montre l'icône du bouton réellement utilisé.
    const real = padKey(k);
    if (!real) { const P = window.OmniPadMap, t = P.buttonName(P.clean(S.settings.padMap)[k]); return { nodes: [t], cls: t.length > 3 ? ' wide' : '', label: t }; }
    k = real;
    if (k === 'lb' || k === 'rb') return { nodes: [h('span', { class: 'kp' }, rawKeyName(k))], cls: ' pair', label: rawKeyName(k) };
    const sh = GL.shape(glyphFamily(), k);
    const col = padColor(k);
    if (sh.kind === 'face') {
      if (sh.path) return { nodes: [glyphSvg([{ d: sh.path }])], cls: ' sym' + (col ? ' col' : ''), label: sh.text };
      return { nodes: [sh.letter], cls: (col ? ' col' : ''), label: sh.text };
    }
    if (sh.kind === 'pair') return { nodes: sh.parts.map(p => h('span', { class: 'kp' }, p)), cls: ' pair', label: sh.text };
    if (sh.kind === 'menu') {
      const icon = sh.style === 'plus'
        ? glyphSvg([{ d: 'M12 6.5v11M6.5 12h11' }], 'bold')
        : glyphSvg([{ d: 'M6 8h12M6 12h12M6 16h12' }], 'bold');
      return { nodes: [icon], cls: ' sym', label: sh.text };   // le bouton « Options » de la PlayStation porte lui aussi le symbole ≡
    }
    if (sh.kind === 'stick') return { nodes: [glyphSvg([{ t: 'circle', cx: 12, cy: 12, r: 7.2 }, { t: 'circle', cx: 12, cy: 12, r: 2.6, fill: 'currentColor', stroke: 'none' }]), h('span', { class: 'kp' }, 'D')], cls: ' pair', label: sh.text };
    return { nodes: [sh.text], cls: sh.text.length > 3 ? ' wide' : '', label: sh.text };
  }
  function fillKey(el, k, base) {
    const kp = keyParts(k);
    clear(el);
    for (const n of kp.nodes) el.appendChild(typeof n === 'string' ? document.createTextNode(n) : n);
    el.className = base + kp.cls;
    el.setAttribute('aria-label', kp.label);
    const col = padColor(padKey(k) || k);
    if (col) el.style.setProperty('--kc', col); else el.style.removeProperty('--kc');
    return el;
  }
  const keyChip = k => fillKey(h('span'), k, 'c-key');

  const VK = window.OmniVKeys;   // clavier AZERTY à l'écran (shared/vkeys.js)
  const kbEl = () => $('#c-kb');
  const kbOpen = () => !!kbEl();
  // 1.4.12 : le clavier à l'écran de tout le reste du mode console (shared/osk.js). La recherche garde le sien.
  const Osk = window.OmniOSK ? window.OmniOSK.create({ doc: document, tr: s => I18N.tr(s) }) : null;
  const oskOpen = () => !!(Osk && Osk.isOpen());
  const oskLayout = () => (/^fr/i.test(I18N.locale()) ? 'azerty' : 'qwerty');
  function oskDone() { paintHints(); A.sendShopBounds(); }
  function oskStart(opts) {
    if (!Osk) return;
    hidePointer();
    const close = opts.onClose;
    Osk.open(Object.assign({ layout: oskLayout() }, opts, { onClose: how => { if (close) close(how); oskDone(); } }));
    paintHints();
    A.sendShopBounds();   // la page de la Boutique ou du Social se range au-dessus du clavier
  }
  // Un champ d'Omni choisi à la manette (A) : on y écrit avec le clavier à l'écran.
  function fieldName(input) {
    const lab = input.id && document.querySelector('label[for="' + input.id + '"]');
    const wrap = input.closest('label, .set-row');
    const own = wrap && wrap.matches('label') ? wrap.textContent : '';
    const t = input.getAttribute('aria-label') || (lab && lab.textContent) || own || input.placeholder || (wrap && wrap.textContent) || '';
    return t.trim().replace(/\s+/g, ' ').slice(0, 60);
  }
  function oskForInput(input) {
    const max = input.maxLength > 0 ? input.maxLength : 500;
    oskStart({
      title: fieldName(input), value: input.value, secret: input.type === 'password', enter: input.tagName !== 'TEXTAREA',
      onChange: v => { if (!input.isConnected) return; input.value = v.slice(0, max); input.dispatchEvent(new Event('input', { bubbles: true })); },
      onEnter: () => {
        if (!input.isConnected) return;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        if (input.isConnected && input.form) input.form.requestSubmit();
      },
      onClose: how => { if (!input.isConnected) return; input.dispatchEvent(new Event('change', { bubbles: true })); if (how !== 'enter') focusEl(input); }
    });
  }
  // Une page de la Boutique ou du Social : ce qui est tapé part dans le champ choisi de la page. Rien n'est gardé ni écrit dans le journal.
  function oskForWeb(secret) {
    if (S.shopFull) call('webFullExit');
    oskStart({
      title: I18N.tr(secret ? 'Mot de passe de la page' : 'Texte pour la page'), secret: !!secret,
      onText: ch => call('webType', 'text', ch), onErase: () => call('webType', 'erase'), onEnter: () => call('webType', 'enter')
    });
  }
  // 2.0.1 (demandé) : dans le Social (discussions), le clavier ne s'ouvre plus tout seul : c'est la touche Y qui l'ouvre. Dans les Boutiques, rien ne change.
  const webAutoKeyboard = () => S.view === 'shops';
  function webClick() {
    const auto = webAutoKeyboard();
    Promise.resolve(call('webPointer', 'click')).then(() => new Promise(r => setTimeout(r, 250))).then(() => (auto ? call('webType', 'field') : null)).then(f => {
      if (f && f.editable && webPage() && !oskOpen()) oskForWeb(f.secret);
    }).catch(() => {});
  }
  // La touche Y : on demande d'abord si le champ choisi est un mot de passe (il reste alors caché sur le clavier).
  function webKeyboard() {
    Promise.resolve(call('webType', 'field')).catch(() => null).then(f => { if (webPage() && !oskOpen()) oskForWeb(!!(f && f.secret)); });
  }
  // Une fenêtre ordinaire (navigateur) : Omni est passé devant avec son clavier ; « Envoyer » retourne à la fenêtre et y tape le texte.
  function oskForWindow(name) {
    oskStart({
      title: I18N.t('Texte pour {name}', { name: name || 'la fenêtre' }), secret: false, send: true,
      onDone: v => call('mediaType', v, false), onEnter: v => call('mediaType', v, true),
      onClose: how => { if (how === 'back') call('mediaType', '', false); }
    });
  }
  window.OmniKeyboard = { forWindow: oskForWindow, isOpen: oskOpen };
  // 1.0 : l'écran de bienvenue (#onb-root) se navigue comme une fenêtre ; une vraie fenêtre ouverte par-dessus (Accessibilité, par exemple) passe devant.
  const modalEl = () => $('#modal-root .modal') || $('#onb-root .modal');
  const onbOpen = () => !$('#modal-root .modal') && !!$('#onb-root .modal');
  const modalOpen = () => !!modalEl();
  const guideEl = () => $('#c-guide');
  const guideOpen = () => !!guideEl();

  function selectedGame() { return S.games.find(x => x.id === C.selId) || null; }

  function okLabelFor(g) {
    const choice = g && A.playChoice(g);
    if (choice && choice.mode === 'play') return 'Jouer';
    if (choice && choice.mode === 'install') return 'Installer';
    return 'Ouvrir la fiche';
  }

  // Aide du bas, règle stricte : Retour (B / ○ / Échap) revient toujours en arrière ; il n'ouvre le Menu que tout au début (accueil), où il n'y a plus
  // rien derrière. Le bouton Menu (≡ / Options / +, ou M au clavier) ouvre le Menu partout.
  function hintList() {
    if (oskOpen()) return [['ok', 'Taper'], ['x', 'Effacer'], ['y', 'Espace'], ['lbrb', 'Majuscules · symboles'], ['back', 'Fermer']];
    if ((Ptr && Ptr.isOn()) || C.webPtr) return [['ok', 'Cliquer'], ['back', 'Quitter le curseur']].concat(C.webPtr && (S.view === 'shops' || S.view === 'social') ? [['y', 'Clavier'], ['lbrb', 'Autre page']] : []);
    if (kbOpen()) return [['ok', 'Taper'], ['x', 'Effacer'], ['y', 'Espace'], ['back', 'Terminé']];
    if ((S.view === 'shops' || S.view === 'social') && !popEl() && !modalOpen() && !guideOpen() && !onbOpen()) {
      return [['ok', 'Choisir'], ['y', 'Clavier'], ['lbrb', 'Autre page'], ['back', 'Retour'], ['menu', 'Menu']];
    }
    if (popEl()) return [['ok', 'Choisir'], ['back', 'Fermer la liste']];
    if (onbOpen()) return [['ok', 'Choisir'], ['back', 'Retour']];
    if (modalOpen() && $('#save-choose')) return [['ok', 'Jouer avec celle-ci'], ['y', $('#save-keep').checked ? 'Retenir mon choix : oui' : 'Retenir mon choix : non'], ['back', 'Annuler']];
    if (modalOpen()) return whatOpen() ? [['ok', 'Choisir'], ['back', 'Fermer'], ['lbrb', 'Changer de section']] : [['ok', 'Choisir'], ['back', 'Fermer']];
    if (guideOpen()) {
      if ($('#c-guide.sg')) return [];
      if (powerMenuOpen()) return [['ok', 'Choisir'], ['back', 'Fermer la liste']];
      const base = [['ok', 'Valider'], ['back', 'Fermer le menu']];
      return C.ccSel === 'sound' ? base.concat([['lbrb', 'Régler le volume'], ['x', volNow() > 0 ? 'Couper le son' : 'Rétablir le son']]) : base;
    }
    if (S.view === 'home') {
      const a = document.activeElement;
      const onGame = a && a.classList && (a.classList.contains('r-tile') || a.id === 'h-play');
      const root = C.tab === homeTab();
      if (onMediaTile()) return [['ok', 'Ouvrir'], ['lbrb', 'Changer de section'], ['back', root ? 'Menu' : 'Retour']].concat(root ? [] : [['menu', 'Menu']]);   // 1.3.5
      // 1.4.5 (maquette) : trois aides ; les pages (LB / RB) et le Menu sont écrits en haut.
      const list = [['ok', onGame ? okLabelFor(selectedGame()) : 'Choisir'], ['x', 'Fiche'], ['y', 'Favori']];
      return root ? list : list.concat([['back', 'Retour']]);
    }
    if (S.view === 'library') return [['ok', onSearchBtn() ? 'Rechercher' : onSortBtn() ? 'Trier' : 'Ouvrir la fiche'], ['back', 'Retour'], ['y', 'Favori'], ['x', 'Filtres et tri'], ['lt', 'Page précédente · suivante']].concat(sortId() === 'az' ? [['az', 'Saut par lettre']] : [], [['lbrb', 'Changer de section'], ['menu', 'Menu']]);
    if (S.view === 'collections') {
      const list = [['ok', C.coll ? 'Ouvrir la fiche' : 'Ouvrir'], ['back', 'Retour'], ['lt', 'Page précédente · suivante']];
      if (C.coll && !/^saga:/.test(C.coll)) list.push(['az', 'Saut par lettre']);
      return list.concat([['lbrb', 'Changer de section'], ['menu', 'Menu']]);
    }
    if (S.view === 'game') return [['ok', 'Choisir'], ['back', 'Retour'], ['y', 'Favori'], ['lt', 'Onglet']];
    if (S.view === 'foryou') return [['ok', 'Choisir'], ['back', 'Retour'], ['lbrb', 'Rubriques'], ['menu', 'Menu']];   // 2.1.1
    if (S.view === 'cartes') return [['ok', 'Choisir'], ['back', 'Retour'], ['x', 'QR code'], ['menu', 'Menu']];   // 2.0 (demandé)
    if (S.view === 'media') return [['ok', 'Ouvrir'], ['back', 'Retour'], ['y', 'Ranger'], ['menu', 'Menu']];
    if (S.view === 'radio') return [['ok', 'Écouter'], ['back', 'Retour'], ['y', 'Favori'], ['x', 'Chercher'], ['menu', 'Menu']];   // 2.1.5
    if (S.view === 'lecture') return [['ok', 'Ouvrir'], ['back', 'Retour'], ['y', 'Options'], ['lbrb', 'Changer de section'], ['menu', 'Menu']];
    if (S.view === 'what') return [['ok', 'Choisir'], ['back', whatOpen() && document.getElementById('wz') ? 'Revenir au début' : 'Retour']].concat(document.getElementById('wz-skip') ? [['x', 'Passer']] : [], [['lbrb', 'Changer de section'], ['menu', 'Menu']]);
    if (SETTINGS_VIEWS.includes(S.view)) return [['ok', 'Choisir'], ['back', 'Retour'], ['lbrb', xboxStyle() ? 'Groupe précédent · suivant' : 'Rubrique précédente · suivante']].concat(C.device === 'pad' ? [['rs', 'Défiler']] : [['lt', 'Page précédente · suivante']], [['menu', 'Menu']]);
    return [['ok', 'Choisir'], ['back', 'Retour'], ['menu', 'Menu']];
  }

  function paintHints() {
    const box = $('#c-hints');
    if (!S.console) { box.hidden = true; C.hintSig = ''; return; }
    paintTopKeys();
    let list = hintList();
    // 1.4.5 (maquettes) : « Menu » et « LB · RB » sont déjà écrits en haut : pas répétés en bas (sauf menu ou fenêtre ouverts)
    if (!modalOpen() && !guideOpen() && !kbOpen() && !popEl() && !onbOpen() && !document.documentElement.classList.contains('c-fullpage')) {
      list = list.filter(x => x[0] !== 'menu' && !(x[0] === 'lbrb' && x[1] === 'Changer de section'));
    }
    if (C.device === 'pad' && pointerAllowed() && !(Ptr && Ptr.isOn()) && !kbOpen() && !oskOpen()) list = list.concat([['r3', 'Curseur']]);   // 1.1.3
    const sig = C.device + '|' + glyphFamily() + '|' + list.map(x => x[0] + ':' + x[1]).join('|');
    if (sig === C.hintSig && !box.hidden) return;   // rien n'a changé : on ne touche pas à la page
    C.hintSig = sig;
    clear(box);
    box.hidden = false;
    for (const [k, label] of list) {
      const acts = HINT_ACT[k];
      // 0.40.3 : chaque aide du bas se clique à la souris (même quand on joue à la manette) et fait ce que fait la touche. « Maintenu » ou « stick » : pas cliquable.
      if (!acts) { box.appendChild(h('span', { class: 'c-hint', 'data-hint': k }, keyChip(k), h('span', null, label))); continue; }
      box.appendChild(h('button', {
        type: 'button', class: 'c-hint click' + (acts.length > 1 ? ' dbl' : ''), 'data-hint': k, tabindex: '-1', 'aria-label': label,
        title: acts.length > 1 ? label + ' — clique à gauche (précédent) ou à droite (suivant)' : label,
        onmousedown: (e) => e.preventDefault(),   // le clic ne vole pas le focus : la sélection reste où elle est
        onclick: (e) => hintClick(acts, e)
      }, keyChip(k), h('span', null, label)));
    }
    paintBtnKeys();
    fitHints();
  }

  // 1.4.11 : l'aide du bas ne dépasse jamais : quand la place manque (petite fenêtre, progression ou lecture à droite), le texte rétrécit en deux crans.
  function fitHints() {
    const box = $('#c-hints');
    if (!box || box.hidden) return;
    box.classList.remove('serre', 'serre2');
    for (const cls of ['serre', 'serre2']) { if (box.scrollWidth <= box.clientWidth + 1) return; box.classList.add(cls); }
  }
  if (window.ResizeObserver) new ResizeObserver(fitHints).observe($('#c-hints'));

  // Ce que fait un clic sur chaque aide du bas : la même chose que la touche. Deux touches (LT / RT, LB / RB) : moitié gauche = précédent, moitié droite = suivant.
  const HINT_ACT = { r3: ['cursor'], ok: ['ok'], back: ['back'], x: ['x'], y: ['y'], menu: ['menu'], lt: ['lt', 'rt'], lbrb: ['lb', 'rb'] };
  function hintClick(acts, ev) {
    let k = acts[0];
    if (acts.length > 1) { const r = ev.currentTarget.getBoundingClientRect(); k = ev.clientX < r.left + r.width / 2 ? acts[0] : acts[1]; }
    act(k);
  }

  // L'aide dépend de ce qui est sélectionné : on la remet à jour dès que le focus bouge.
  function hintsSoon() {
    if (C.hintRaf) return;
    C.hintRaf = requestAnimationFrame(() => { C.hintRaf = 0; if (S.console) paintHints(); });
  }
  document.addEventListener('focusin', hintsSoon);

  // Le périphérique suit ce que tu touches : clavier ou souris → touches du clavier ; un bouton ou un stick de la manette → boutons de la manette.
  function setDevice(d) {
    if (C.device === d) return;
    C.device = d;
    updatePadText();
    paintHints();
  }

  // ---------- Fond d'écran : grande image NETTE du jeu sélectionné (style PS5), sous des dégradés de lisibilité ----------
  //
  // Le choix de l'image et son cadrage sont dans shared/backdrop.js (testé à part), dans cet ordre (0.29) :
  //  1. la grande image du jeu (library_hero Steam, grande image Epic) ; 2. une capture d'écran officielle 16:9 (fiche Steam) ;
  //  3. pour une extension / un DLC, le fond du jeu de base s'il est dans la bibliothèque ; 4. sinon un fond sombre dégradé aux couleurs d'accent du thème.
  // Le fond est toujours plein écran et net : jamais flou, jamais une affiche ou une petite vignette agrandie. Un jeu sans image large connue
  // (jeux déjà dans la bibliothèque avant 0.26) demande à la fiche Steam ses captures d'écran, une fois, puis le fond se met en place tout seul.
  // L'option « Flou d'arrière-plan » (Réglages) reste un choix de l'utilisateur, désactivée par défaut.
  // Le dessin est fait une seule fois sur un canevas qui a la forme de la fenêtre, puis mis en mémoire : naviguer ne redessine rien.
  const BD = window.OmniBackdrop;
  const BG = { token: 0, idx: 0, timer: 0, stall: 0, cache: new Map(), dead: new Set(), loading: false, lastShown: 0, lastCall: 0, fbToken: -1, dir: 1, lastIdx: -1, cur: null };
  const BG_CACHE_MAX = 11;       // le jeu affiché + ses 6 voisins préchargés, plus quelques derniers vus
  const BG_DEBOUNCE = 70;        // ms : en parcourant vite, on ne charge/affiche que le jeu où l'on s'arrête…
  const BG_MAXWAIT = 240;        // …mais au moins toutes les 240 ms : le fond suit la sélection au lieu de rester sur un jeu précédent
  const BG_FADE = 320;           // ms : fondu enchaîné entre deux fonds (doit être égal à la durée dans console.css)
  const BG_STALL = 1400;         // ms : image trop lente à venir → le dégradé du jeu s'affiche d'abord, l'image le remplace en fondu quand elle arrive
  const BG_LOAD_TIMEOUT = 8000;  // ms : une image qui ne répond pas est abandonnée
  const bgBlur = () => false;   // 1.0 : l'option « Flou d'arrière-plan » n'existe plus : le fond est toujours net

  // Numéros Steam utiles pour ce jeu : sa fiche Steam, ou celle retrouvée par son titre (jeux Epic, GOG…).
  function steamIdsOf(g) {
    const ids = g.sources.filter(A.steamId).map(x => String(x.externalId));
    const m = g.meta && g.meta.matchedSteamId;
    if (m && /^\d+$/.test(String(m))) ids.push(String(m));
    return ids;
  }

  // Jeu de base d'une extension / d'un DLC (voir BD.parentOf) : { game, ids } ou null.
  function parentInfo(g) {
    if (!BD || !g) return null;
    const p = BD.parentOf(g, S.games, x => steamIdsOf(x));
    return p ? { game: p, ids: steamIdsOf(p) } : null;
  }

  function bgCandidates(g) {
    if (!BD) return [];
    return BD.candidates(g, steamIdsOf(g), parentInfo(g)).filter(u => !BG.dead.has(u));
  }

  // Sans image : un fond sombre épuré, dégradé aux couleurs d'accent du thème (jamais une affiche ou une icône étirée).
  function bgFallback() {
    return 'radial-gradient(75% 95% at 74% 36%, color-mix(in srgb, var(--accent) 34%, transparent), transparent 70%), linear-gradient(135deg, color-mix(in srgb, var(--accent) 12%, var(--bg)), var(--bg))';
  }

  const bgRatio = () => Math.max(1, Math.min(3.6, (window.innerWidth || 1920) / (window.innerHeight || 1080)));
  // Largeur du canevas : 1280 pour une fenêtre normale, 1920 pour une grande (sinon le fond est agrandi trop fort à l'écran et paraît flou).
  const bgW = () => ((window.innerWidth || 1920) >= 1700 ? 1920 : 1280);
  // Un fond en mémoire n'est valable que pour la forme de fenêtre et le réglage de flou pour lesquels il a été dessiné.
  const bgFresh = (hit) => !!hit && Math.abs(hit.ar - bgRatio()) <= 0.04 && hit.w === bgW() && hit.blur === bgBlur();

  // Dessine le fond : 1. un fond de couleurs (dégradé tiré de l'image, ou ambiance floue si l'option est active), 2. l'image, en plein écran et nette,
  // 3. les dégradés sombres (gauche sous le titre, bas sous la ligne de jeux, léger en haut).
  function paintBackdrop(canvas, img, a, ar, blur) {
    const W = bgW(), H = Math.max(1, Math.round(W / ar));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const ctx = canvas.getContext('2d');
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const light = document.documentElement.classList.contains('t-clair');
    const hq = c => { try { c.imageSmoothingQuality = 'high'; } catch (e) { /* qualité par défaut */ } };
    ctx.clearRect(0, 0, W, H);
    hq(ctx);

    // 1. fond de couleurs : l'image réduite en deux temps (48 px puis 6 px de large) puis agrandie en douceur = un dégradé de ses couleurs ;
    //    avec l'option de flou, on garde la version à 48 px (l'ancienne ambiance floue).
    const sw = 48, sh = Math.max(1, Math.round(sw / ar));
    const small = document.createElement('canvas');
    small.width = sw; small.height = sh;
    const sctx = small.getContext('2d');
    hq(sctx);
    const kk = Math.max(sw / iw, sh / ih);
    sctx.drawImage(img, (sw - iw * kk) / 2, (sh - ih * kk) * 0.3, iw * kk, ih * kk);
    let ground = small;
    if (!blur || a.kind === 'hero') {   // une grande image ne doit pas avoir sa propre copie floue derrière elle (doublon fantôme) : dégradé de couleurs
      const tw = 6, th = Math.max(1, Math.round(tw / ar));
      const tiny = document.createElement('canvas');
      tiny.width = tw; tiny.height = th;
      const tctx = tiny.getContext('2d');
      hq(tctx);
      tctx.drawImage(small, 0, 0, tw, th);
      ground = tiny;
    }
    const p = BD.plan(iw, ih, W, H, a.kind);
    ctx.drawImage(ground, 0, 0, W, H);
    if (!light) { ctx.fillStyle = 'rgba(0,0,0,' + (ground === small ? 0.3 : 0.38) + ')'; ctx.fillRect(0, 0, W, H); }

    // 2. l'image elle-même, dans le cadre calculé par shared/backdrop.js
    if (p.mode !== 'none') {
      let { dx, dy, dw, dh } = p;
      const fg = document.createElement('canvas');
      fg.width = W; fg.height = H;
      const fctx = fg.getContext('2d');
      hq(fctx);
      // l'image reste NETTE (0.29) ; seule l'option « Flou d'arrière-plan » (Réglages, désactivée par défaut) l'adoucit, à la demande de l'utilisateur ;
      // on agrandit alors un peu le dessin pour que le flou ne laisse pas de bords clairs
      if (blur && (p.mode === 'cover' || p.mode === 'banner')) {
        const soft = 5 * W / 1920, m = W * 0.016;   // 0.40 : un peu moins flou qu'avant (10 px → 7 px), 0.40.2 : encore un peu moins (5 px à 1920 de large)
        dx -= m; dw += 2 * m; dy -= m; dh += 2 * m;
        try { fctx.filter = 'blur(' + soft.toFixed(1) + 'px)'; } catch (e) { /* pas de filtre : image nette */ }
      }
      fctx.drawImage(img, dx, dy, dw, dh);
      try { fctx.filter = 'none'; } catch (e) { /* idem */ }
      const fade = (x0, y0, x1, y1) => {            // opacité 0 en (x0,y0) → 1 en (x1,y1), constante au-delà
        const g = fctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
        fctx.fillStyle = g; fctx.fillRect(0, 0, W, H);
      };
      const f = p.fade;
      fctx.globalCompositeOperation = 'destination-in';
      if (f.l > 0) fade(p.dx, 0, p.dx + f.l, 0);                          // bord gauche fondu
      if (f.r > 0) fade(p.dx + p.dw, 0, p.dx + p.dw - f.r, 0);            // bord droit fondu
      if (f.t > 0) fade(0, p.dy, 0, p.dy + f.t);                          // bord haut fondu
      if (f.b > 0) fade(0, p.dy + p.dh, 0, p.dy + p.dh - f.b);            // bord bas fondu
      ctx.drawImage(fg, 0, 0);
    }

    // 3. dégradés de lisibilité : l'image reste nette au centre et à droite
    const rgb = (getComputedStyle(document.documentElement).getPropertyValue('--shade') || '11,11,20').trim();
    const stops = (grad, list) => { for (const [at, al] of list) grad.addColorStop(at, 'rgba(' + rgb + ',' + al + ')'); return grad; };
    ctx.fillStyle = stops(ctx.createLinearGradient(0, 0, W, 0), BD.SHADE.left);
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = stops(ctx.createLinearGradient(0, H, 0, 0), BD.SHADE.bottom);
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = stops(ctx.createLinearGradient(0, 0, 0, H), BD.SHADE.top);
    ctx.fillRect(0, 0, W, H);
  }

  // Charge l'image puis la décode hors du fil principal (decode()) : la page ne se fige pas pendant la lecture d'une grande image.
  // why : 'error' (adresse morte, à ne plus essayer) ou 'timeout' (trop lent, on pourra réessayer plus tard).
  function loadImage(url, ok, fail) {
    const img = new Image();
    img.decoding = 'async';
    let over = false;
    const end = (fn, arg) => { if (over) return; over = true; clearTimeout(tm); fn(arg); };
    const tm = setTimeout(() => { img.onload = img.onerror = null; end(fail, 'timeout'); }, BG_LOAD_TIMEOUT);
    img.onerror = () => end(fail, 'error');
    img.onload = () => {
      const ready = () => end(ok, img);
      if (typeof img.decode === 'function') img.decode().then(ready, ready);
      else ready();
    };
    img.src = url;
  }

  // Essaie les images du jeu (et celles de son jeu de base s'il s'agit d'une extension) l'une après l'autre (voir BD.chooser : on s'arrête dès qu'une
  // grande image est là, sinon on garde la meilleure), dessine la gagnante une fois, et rend le résultat { cv, kind, ar, w, blur } (ou null s'il n'y
  // a aucune image utilisable, ou undefined si abandonné).
  function tryBackdrop(g, alive, cb) {
    const urls = bgCandidates(g);
    const pick = BD.chooser();
    const W = bgW(), H = Math.max(1, Math.round(W / bgRatio()));
    let i = 0;
    const finish = () => {
      if (!alive()) return;
      const best = pick.best();
      if (!best) { cb(null); return; }
      const cv = document.createElement('canvas');
      const ar = bgRatio(), blur = bgBlur();
      paintBackdrop(cv, best.item.img, best.a, ar, blur);
      cb({ cv, kind: best.a.kind, ar, w: cv.width, blur });
    };
    const next = () => {
      if (!alive()) return;
      if (i >= urls.length) { finish(); return; }
      const url = urls[i++];
      loadImage(url, img => {
        if (!alive()) return;
        const a = BD.assess(img.naturalWidth, img.naturalHeight, W, H);
        if (pick.add({ img, url }, a)) finish(); else next();
      }, why => { if (why === 'error') BG.dead.add(url); next(); });
    };
    next();
  }

  // Captures d'écran manquantes : un jeu de la bibliothèque lu avant la 0.26 n'a pas gardé les captures de sa fiche Steam. Quand il n'a pas de grande
  // image, on les demande UNE fois (à la fiche Steam, doucement : une demande à la fois, côté programme), pour lui et pour son jeu de base.
  const SHOTS = { asked: new Set() };
  const needsShots = (x) => !!x && !SHOTS.asked.has(x.id) && !(x.meta && (x.meta.shotsTried || (x.meta.shots && x.meta.shots.length))) && steamIdsOf(x).length > 0;
  async function fetchShots(g) {
    const par = parentInfo(g);
    let changed = false;
    for (const x of [g, par && par.game]) {
      if (!needsShots(x)) continue;
      SHOTS.asked.add(x.id);
      const r = await call('ensureStoreImages', x.id);
      if (!r || !r.ok || !r.meta) continue;
      x.meta = x.meta || {};
      for (const k of ['shots', 'header', 'parentSteamId', 'shotsTried']) {
        if (r.meta[k] !== undefined && JSON.stringify(r.meta[k]) !== JSON.stringify(x.meta[k])) { x.meta[k] = r.meta[k]; changed = true; }
      }
    }
    return changed;
  }

  function resolveBackdrop(g, alive, cb) {
    tryBackdrop(g, alive, found => {
      if (!alive()) return;
      if (found && found.kind === 'hero') { cb(found); return; }
      const par = parentInfo(g);
      if (!needsShots(g) && !(par && needsShots(par.game))) { cb(found); return; }
      fetchShots(g).then(changed => {
        if (!alive()) return;
        if (changed) tryBackdrop(g, alive, again => { if (alive()) cb(again || found); }); else cb(found);
      }, () => { if (alive()) cb(found); });
    });
  }

  // Mémorise un fond prêt (le plus récent en dernier) ; au-delà de BG_CACHE_MAX, le plus ancien est oublié (jamais celui qui est affiché).
  function storeBackdrop(id, found) {
    BG.cache.delete(id);
    BG.cache.set(id, found);
    for (const k of BG.cache.keys()) {
      if (BG.cache.size <= BG_CACHE_MAX) break;
      if (!(BG.cur && BG.cur.id === k)) BG.cache.delete(k);
    }
  }

  // Trois calques en fondu enchaîné : le nouveau fond apparaît PAR-DESSUS les anciens (qui restent pleinement visibles dessous le temps du fondu),
  // donc jamais de creux sombre au milieu de la transition, même si l'on change de jeu plusieurs fois de suite. Le nouveau fond arrive avec un
  // très léger zoom arrière (styles : transform), comme sur PS5. Les calques du dessous sont libérés une fois le fondu fini.
  function setBackdrop(g) {
    const root = $('#c-bg');
    if (!root) return;
    const token = ++BG.token;
    BG.cur = g || null;
    clearTimeout(BG.timer);
    clearTimeout(BG.stall);
    const layers = Array.from(root.querySelectorAll('.bg-layer'));
    const show = (g2, found) => {
      if (token !== BG.token) return;
      if (!found) { if (BG.fbToken === token) return; BG.fbToken = token; }   // le dégradé d'attente n'est posé qu'une fois par jeu
      BG.loading = false;
      BG.lastShown = performance.now();
      BG.idx = (BG.idx + 1) % layers.length;
      const next = layers[BG.idx];
      // Le calque qu'on réutilise repart de transparent, sans animation, pour que le nouveau fond apparaisse bien en fondu.
      next.style.transition = 'none';
      next.classList.remove('on', 'top');
      void next.offsetWidth;
      next.style.transition = '';
      if (found) {
        if (next.width !== found.cv.width) next.width = found.cv.width;
        if (next.height !== found.cv.height) next.height = found.cv.height;
        next.getContext('2d').drawImage(found.cv, 0, 0);
        next.style.background = '';
        root.classList.add('baked');
      } else {
        root.classList.remove('baked');
        next.getContext('2d').clearRect(0, 0, next.width, next.height);
        next.style.background = bgFallback();
      }
      root.dataset.bg = found ? (found.kind === 'hero' ? 'hero' : 'cover') : 'none';   // ce qui est affiché : grande image | image large un peu petite agrandie ≤ ×2 | dégradé aux couleurs du thème (aucune image) — pour les tests
      root.dataset.bgGame = g2 ? g2.id : '';
      root.dataset.bgBlur = found && found.blur ? '1' : '0';
      for (const l of layers) if (l !== next) l.classList.remove('top');
      next.classList.add('on', 'top');
      clearTimeout(BG.settle);
      BG.settle = setTimeout(() => { if (token === BG.token) for (const l of layers) if (l !== next) l.classList.remove('on'); }, reducedMotion() ? 0 : BG_FADE + 40);
    };
    if (!g) { BG.loading = false; BG.timer = setTimeout(() => show(null, null), 0); return; }
    const t = performance.now();
    const rapid = t - BG.lastCall < 140;      // une rafale de déplacements (touche ou stick maintenu)
    const overdue = t - BG.lastShown > BG_MAXWAIT;
    BG.lastCall = t;
    const wait = reducedMotion() || !rapid || overdue ? 0 : BG_DEBOUNCE;
    let hit = BG.cache.get(g.id);
    if (hit && !bgFresh(hit)) { BG.cache.delete(g.id); hit = null; }   // la fenêtre a changé de forme (ou le réglage de flou) depuis : on repeint
    if (hit) { BG.cache.delete(g.id); BG.cache.set(g.id, hit); BG.loading = false; BG.timer = setTimeout(() => show(g, hit), wait); return; }
    BG.loading = true;
    BG.stall = setTimeout(() => { if (token === BG.token) show(g, null); }, BG_STALL);
    BG.timer = setTimeout(() => {
      if (token !== BG.token) return;
      if (!BD) { show(g, null); return; }
      resolveBackdrop(g, () => token === BG.token, found => {
        if (token !== BG.token) return;
        clearTimeout(BG.stall);
        if (found) { storeBackdrop(g.id, found); show(g, found); } else show(g, null);
      });
    }, wait);
  }

  // 1.1.4 : en revenant sur une page avec fond (accueil, fiche), l'ancien fond d'un AUTRE jeu ne doit pas apparaître un instant : on l'efface
  // d'un coup (sans fondu), le bon fond arrive ensuite en fondu.
  function dropStaleBackdrop(nextId) {
    const root = $('#c-bg');
    if (!root || (BG.cur && nextId && BG.cur.id === nextId)) return;
    BG.token++;
    clearTimeout(BG.timer); clearTimeout(BG.stall); clearTimeout(BG.settle);
    BG.cur = null;
    for (const l of root.querySelectorAll('.bg-layer')) {
      l.style.transition = 'none';
      l.classList.remove('on', 'top');
      void l.offsetWidth;
      l.style.transition = '';
    }
  }

  // Préchargement : les fonds des jeux voisins (3 de chaque côté, le sens de la marche d'abord) sont préparés en arrière-plan, un à la fois,
  // quand le navigateur est au repos et que le fond du jeu affiché est prêt, pour qu'ils soient déjà là quand on arrive dessus.
  // Chaque nouveau déplacement remplace la file d'attente.
  const PRE = { queue: [], busy: false };
  const idle = (fn) => { if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 400 }); else setTimeout(fn, 40); };

  function prefetchBackdrops(games) {
    PRE.queue = [];
    const seen = new Set();
    for (const g of games || []) {
      if (!g || seen.has(g.id)) continue;
      seen.add(g.id);
      if (bgFresh(BG.cache.get(g.id))) continue;
      PRE.queue.push(g);
    }
    if (!PRE.busy) idle(pumpPrefetch);
  }

  function pumpPrefetch() {
    if (PRE.busy) return;
    if (!S.console) { PRE.queue = []; return; }
    if (BG.loading) { setTimeout(() => idle(pumpPrefetch), 80); return; }   // le jeu affiché d'abord
    const g = PRE.queue.shift();
    if (!g || !BD) return;
    PRE.busy = true;
    let over = false;
    // jamais bloqué : la recherche s'arrête sans rien rendre si l'on quitte le mode console en route, et une demande de captures peut être longue
    const watchdog = setTimeout(() => done(), 20000);
    const done = () => { if (over) return; over = true; clearTimeout(watchdog); PRE.busy = false; if (PRE.queue.length) idle(pumpPrefetch); };
    resolveBackdrop(g, () => S.console, found => { if (found && !bgFresh(BG.cache.get(g.id))) storeBackdrop(g.id, found); done(); });
    // une image qui ne vient jamais ne bloque pas la file : loadImage abandonne après BG_LOAD_TIMEOUT
  }

  // Les voisins du jeu sélectionné, les plus proches d'abord, du côté où l'on avance en premier.
  const neighbours = (list, idx, dir) => (BD ? BD.neighbourOrder(list.length, idx, dir, 3) : []).map(i => list[i]);

  // La fenêtre change de forme (mode fenêtré, autre écran) : le fond est repeint à la bonne forme, sans attendre le prochain jeu.
  let bgResizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(bgResizeTimer);
    bgResizeTimer = setTimeout(() => {
      if (!S.console || !BG.cur) return;
      if (!bgFresh(BG.cache.get(BG.cur.id))) setBackdrop(BG.cur);
    }, 250);
  });

  // ---------- Accueil : le jeu sélectionné en grand, et la ligne des jeux en dessous ----------

  function tabList(tab) {
    const f = F.blankFilter();
    if (tab === 'fav') f.favOnly = true;
    else f.installedOnly = true;
    const list = F.apply(S.games, f);
    const lp = g => F.lastPlayedAt(g) || '';
    list.sort((a, b) => lp(b).localeCompare(lp(a)) || a.title.localeCompare(b.title, 'fr'));   // les derniers joués d'abord, puis par titre
    return list;
  }

  function installName(g) {
    const choice = A.playChoice(g);
    return A.launcherApp(g.sources[choice && choice.mode === 'install' ? choice.index : 0].launcher);
  }

  function activate(g) {
    C.lastTile = g.id;
    const choice = A.playChoice(g);
    if (choice && (choice.mode === 'play' || choice.mode === 'install')) launchChoice(g, choice);
    else A.openGame(g.id);
  }

  // Lancer un jeu : une petite animation (jaquette, anneau, barre) confirme que la demande est partie ; elle s'efface si le lancement échoue.
  async function launchChoice(g, choice) {
    if (choice.mode !== 'play') { A.doLaunch(g, choice.index, choice.mode); return; }
    Snd.play('launch');   // 1.1.2 : son de lancement (pack « ps5 »)
    if (launchOpen()) return;   // un lancement est déjà annoncé à l'écran : pas de second lancement (Entrée au clavier agit aussi en « clic »)
    showLaunch(g);
    let r = null;
    try { r = await A.doLaunch(g, choice.index, choice.mode); } catch (e) { r = null; }
    if (!r || !r.ok) hideLaunch(true);
  }

  const launchOpen = () => !!$('#c-launch');
  hooks.launchCover = g => (g ? showLaunch(g) : hideLaunch(true));   // 2.1.7 : l'annonce s'efface pendant le choix de la sauvegarde

  function showLaunch(g) {
    hideLaunch(true);
    const el = h('div', { id: 'c-launch', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'l-box' },
        h('div', { class: 'l-art' }, h('span', { class: 'l-ring' }), h('span', { class: 'l-ring l2' }), A.coverNode(g, 'l-cover')),
        h('div', { class: 'l-title display' }, g.title),
        h('div', { class: 'l-sub' }, 'Lancement en cours…'),
        h('div', { class: 'l-bar' }, h('div'))));
    document.body.appendChild(el);
    Snd.play('enter');
    C.launchTimer = setTimeout(() => hideLaunch(false), LAUNCH_MS);
  }

  function hideLaunch(now) {
    clearTimeout(C.launchTimer);
    const el = $('#c-launch');
    if (!el) return;
    if (now || reducedMotion()) { el.remove(); return; }
    el.classList.add('out');
    setTimeout(() => el.remove(), 360);
  }

  function openDetails(id) {
    if (!id) return;
    C.lastTile = id;
    A.openGame(id);
  }

  function rTile(g) {
    const installed = F.isInstalled(g);
    const cover = A.coverNode(g, 'r-cover');
    if (!installed) cover.appendChild(h('span', { class: 'r-dl' }, icon('down', 22)));
    if (g.favorite) cover.appendChild(h('span', { class: 'r-star' }, icon('star', 22)));
    const upd = installed && F.updateAvailable(g);
    if (upd) cover.appendChild(h('span', { class: 'r-upd', 'aria-hidden': 'true' }, icon('down', 22)));
    return h('button', {
      type: 'button', class: 'r-tile' + (installed ? '' : ' off'), 'data-id': g.id, 'data-title': g.title,
      'aria-label': g.title + ' — ' + (installed ? 'installé' : 'à installer') + (upd ? ' — mise à jour disponible' : '') + (g.favorite ? ' — favori' : ''),
      onfocus: () => selectGame(g.id, false, C.far),
      // 1.0 : un clic de souris (ou un doigt) sur un jeu de l'accueil le SÉLECTIONNE seulement ; on le lance avec « Jouer » ou la touche Entrée / le bouton A de la manette
      // (ceux-ci déclenchent un « clic » sans position : detail = 0).
      onclick: (e) => {
        if (C.dragMoved) { C.dragMoved = false; return; }   // fin d'un glisser de la rangée : pas de clic
        if (e && e.detail > 0) { const t = e.currentTarget; if (document.activeElement !== t) t.focus({ preventScroll: true }); selectGame(g.id, false, false); return; }
        activate(g);
      }
    }, cover, h('span', { class: 'r-name', 'data-notr': '' }, g.title));
  }

  // 1.4.5 (maquette PS5) : la dernière tuile de la rangée ouvre tous les jeux.
  function allTile() {
    return h('button', { type: 'button', class: 'r-all', id: 'r-all', onclick: () => { if (C.dragMoved) { C.dragMoved = false; return; } A.showView('library'); } },
      icon('grid', 30), h('span', null, 'Tous mes jeux'));
  }

  // 1.4.5 (maquette) : la dernière lecture, sur l'accueil (PS5 : carte « Continuer à lire » ; Xbox : tuile « Lecture et vidéos »).
  function openReading() {
    const last = C.reading && C.reading.last;
    A.showView('lecture');
    if (last) call('lectureOpen', last.id);
  }
  function paintReading() {
    const data = C.reading;
    const last = data && data.last;
    const card = $('#h-read');
    if (card) {
      card.querySelector('.k').textContent = last ? 'Continuer à lire' : 'Lecture';
      const title = card.querySelector('.v');
      if (last) { title.setAttribute('data-notr', ''); title.textContent = last.title; }
      else { title.removeAttribute('data-notr'); title.textContent = data && data.total ? 'Ouvrir ma bibliothèque' : 'Commencer à lire'; }
      const sub = card.querySelector('.s');
      sub.textContent = last ? last.detail : '';
      const cover = card.querySelector('.h-read-cover');
      clear(cover);
      cover.appendChild(last && last.cover ? h('img', { src: last.cover, alt: '' }) : icon('book', 28));
    }
    const tile = $('#x-media .x-sub');
    if (tile) {
      if (last) { tile.setAttribute('data-notr', ''); tile.textContent = last.title; }
      else { tile.removeAttribute('data-notr'); tile.textContent = 'Multimédia'; }
    }
  }
  function loadHomeExtras() {
    paintReading();
    Promise.resolve(call('lectureLatest')).then(r => { if (r && r.ok) { C.reading = r; paintReading(); } }).catch(() => {});
    if (!xboxStyle()) return;
    Promise.resolve(call('cardsView')).then(r => {
      const sub = $('#x-cartes .x-sub');
      const stock = r && r.booster && r.booster.stock;
      if (sub) sub.textContent = stock > 0 ? plural(stock, 'booster', 'boosters') : 'Ma collection';
    }).catch(() => {});
  }
  // 1.4.5 (maquette Xbox) : les quatre rubriques sous les jeux.
  function xboxCategories() {
    const tile = (id, label, ic, sub, run) => h('button', { type: 'button', class: 'x-cat ' + id, id: 'x-' + id, onclick: run },
      icon(ic, 34), h('span', { class: 'x-words' }, h('span', { class: 'x-name' }, label), h('span', { class: 'x-sub' }, sub)));
    return h('div', { class: 'x-cats', id: 'x-cats' },
      tile('library', 'Mes jeux', 'grid', plural(S.games.length, 'jeu', 'jeux'), () => A.showView('library')),
      tile('collections', 'Collections', 'layers', plural(F.collections(S.games).length, 'collection', 'collections'), () => { C.coll = null; A.showView('collections'); }),
      tile('cartes', 'Cartes', 'cards', 'Ma collection', () => A.showView('cartes')),
      tile('media', 'Lecture et vidéos', 'play', 'Multimédia', () => A.showView('media')));
  }

  // 1.0 : la rangée de jeux de l'accueil se fait glisser à la souris (clic maintenu) avec un peu d'élan, puis s'aligne sur un jeu, qui devient le jeu sélectionné.
  function ribbonDrag() {
    const view = $('#r-view'), rib = $('#r-ribbon');
    if (!view || !rib) return;
    const THRESHOLD = 6;      // px : en dessous, c'est un simple clic
    const MOMENTUM = 220;     // ms de « course » après le relâchement : l'élan reste léger
    let d = null;             // glisser en cours : { id, x0, x, startX, moved, samples }
    const stepOf = () => { const g = ribbonGeo(); return g.w + g.gap; };
    const realX = () => { try { return -new DOMMatrixReadOnly(getComputedStyle(rib).transform).m41; } catch (e) { return C.rx || 0; } };
    view.addEventListener('mousedown', (e) => { if (e.button === 0) e.preventDefault(); });   // pas de focus au simple appui : le jeu ne bouge pas avant le relâchement
    view.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.pointerType !== 'mouse' && e.pointerType !== 'pen' && e.pointerType !== 'touch')) return;
      d = { id: e.pointerId, startX: e.clientX, x0: realX(), x: 0, moved: false, samples: [[e.timeStamp, e.clientX]] };
      d.x = d.x0;
    });
    view.addEventListener('pointermove', (e) => {
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.startX;
      if (!d.moved) {
        if (Math.abs(dx) < THRESHOLD) return;
        d.moved = true;
        view.classList.add('dragging');
        try { view.setPointerCapture(e.pointerId); } catch (err) { /* pas grave */ }
        rib.style.transitionDuration = '0s';
      }
      d.x = Math.min(ribbonGeo().max, Math.max(0, d.x0 - dx));
      rib.style.transform = 'translate3d(' + (-d.x) + 'px,0,0)';
      d.samples.push([e.timeStamp, e.clientX]);
      while (d.samples.length > 2 && e.timeStamp - d.samples[0][0] > 120) d.samples.shift();
    });
    const end = (e) => {
      if (!d || (e && e.pointerId !== d.id)) return;
      const cur = d; d = null;
      view.classList.remove('dragging');
      try { view.releasePointerCapture(cur.id); } catch (err) { /* déjà relâché */ }
      if (!cur.moved) return;
      C.dragMoved = true;
      setTimeout(() => { C.dragMoved = false; }, 0);   // le « clic » qui suit le relâchement est ignoré ; l'indicateur ne reste pas
      const a = cur.samples[0], b = cur.samples[cur.samples.length - 1];
      const v = b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;   // px/ms (vers la droite = positif)
      const step = stepOf();
      const target = Math.min(ribbonGeo().max, Math.max(0, cur.x - v * MOMENTUM));
      const idx = Math.max(0, Math.min(C.list.length - 1, Math.round(target / step) + 2));
      rib.style.transitionDuration = '';
      C.rx = null;                                // force le recalage même si la position alignée est celle d'avant
      selectGame(C.list[idx].id, false, true);    // le jeu devient la sélection ; la piste glisse jusqu'à lui (transition de 340 ms = l'élan)
    };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);
    view.addEventListener('lostpointercapture', end);
  }

  function buildHome() {
    const main = $('#main');
    const xbox = xboxStyle();
    const card = (id, label) => h('div', { class: 'h-card', id },
      h('div', { class: 'k' }, label), h('div', { class: 'v' }), h('div', { class: 'progress', hidden: true }, h('div')));
    const readCard = () => h('button', { type: 'button', class: 'h-card h-read', id: 'h-read', onclick: openReading },
      h('span', { class: 'h-read-cover', 'aria-hidden': 'true' }, icon('book', 28)),
      h('span', { class: 'h-read-words' }, h('span', { class: 'k' }, 'Continuer à lire'), h('span', { class: 'v' }), h('span', { class: 's', 'data-notr': '' })));
    main.classList.toggle('c-fav', C.tab === 'fav');
    main.appendChild(h('section', { class: 'c-hero', id: 'c-hero' },
      h('div', { class: 'h-chips', id: 'h-chips' }),
      h('h1', { class: 'h-title display', id: 'h-title' }),
      h('div', { class: 'h-meta', id: 'h-meta' }),
      h('div', { class: 'h-actions' },
        h('button', { type: 'button', class: 'h-play', id: 'h-play', onclick: () => { const g = selectedGame(); if (g) activate(g); } }),
        h('button', { type: 'button', class: 'h-round', id: 'h-fav', 'aria-pressed': 'false', onclick: () => { if (C.selId) toggleFav(C.selId); } }, icon('star', 30)),
        h('button', { type: 'button', class: 'h-round', id: 'h-info', 'aria-label': 'Détails du jeu', title: 'Détails', onclick: () => openDetails(C.selId) }, icon('dots', 30)),
        h('button', { type: 'button', class: 'h-force', id: 'h-force', hidden: true, onclick: forceFromHome }, icon('power', 26), h('span', null, 'Forcer la fermeture'))),
      h('div', { class: 'h-note', id: 'h-note', hidden: true }),
      h('div', { class: 'h-cards', id: 'h-cards' }, card('h-last', 'Dernière partie'), card('h-time', 'Temps de jeu'), card('h-ach', 'Succès'), xbox ? null : readCard())));
    main.appendChild(h('div', { class: 'c-home-empty', id: 'c-home-empty', hidden: true }));
    main.appendChild(h('section', { class: 'r-wrap', id: 'r-wrap' },
      h('div', { class: 'r-head' },
        h('span', { class: 'lab', id: 'r-label' }), h('span', { class: 'cnt', id: 'r-count' }), h('span', { class: 'pos', id: 'r-pos' })),
      h('div', { class: 'r-view', id: 'r-view' }, h('div', { class: 'r-ribbon', id: 'r-ribbon' }))));
    if (xbox) main.appendChild(xboxCategories());
    if (window.OmniMedia) main.appendChild(window.OmniMedia.row());   // 1.4.6 (demandé) : Netflix et les autres, de retour sur l'accueil
    C.sig = '';
    ribbonDrag();
    fillHome();
    paintHomeForce();
    loadHomeExtras();
  }

  // 1.1.2 (demandé) : quand un jeu lancé depuis Omni est encore en cours, l'accueil a son bouton « Forcer la fermeture », dans le même style que
  // « Jouer ». Le petit bandeau flottant est alors caché sur l'accueil (il reste sur les autres pages).
  async function forceFromHome() {
    const list = Array.isArray(S.running) ? S.running : [];
    if (!list.length) return;
    await A.forceCloseFlow(list.length > 1 ? '' : list[0].id, list.length > 1 ? '' : list[0].title);
  }
  function paintHomeForce() {
    const btn = $('#h-force');
    const list = Array.isArray(S.running) ? S.running : [];
    const hero = $('#c-hero');
    const on = !!btn && !!list.length && S.view === 'home' && !(hero && hero.hidden);
    document.documentElement.classList.toggle('c-home-force', on);
    if (!btn) return;
    const had = document.activeElement === btn;
    btn.hidden = !on;
    // le jeu en cours est écrit dans les étiquettes au-dessus du titre (pas de ligne en plus : la page ne bouge pas)
    const old = $('#h-running');
    if (old) old.remove();
    if (on) $('#h-chips').appendChild(h('span', { class: 'h-chip run', id: 'h-running' }, list.length > 1 ? plural(list.length, 'jeu en cours', 'jeux en cours') : '« ' + list[0].title + ' » ' + (list[0].state === 'starting' ? 'démarre…' : 'est en cours')));
    if (had && !on) { const p = $('#h-play'); if (p) p.focus({ preventScroll: true }); }
  }
  hooks.running = () => paintHomeForce();

  function homeEmpty() {
    if (!S.games.length) {
      return [h('h2', { class: 'display' }, 'Ta bibliothèque est vide'),
        h('div', null, 'Détecte les jeux installés sur ce PC, ou connecte-toi à Steam, Epic… dans les Réglages.'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn primary', id: 'c-sync', onclick: A.doSync }, 'Détecter les jeux installés'),
          h('button', { type: 'button', class: 'btn', id: 'c-goto-conn', onclick: () => A.showView('connexion') }, 'Me connecter (Steam, Epic…)'))];
    }
    if (C.tab === 'installed') {
      return [h('h2', { class: 'display' }, 'Aucun jeu installé pour l\'instant'),
        h('div', null, 'Ouvre la Bibliothèque pour en choisir un. L\'installation se fait dans le launcher officiel du jeu et demande la souris.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', id: 'c-open-lib', onclick: () => A.showView('library') }, 'Ouvrir la Bibliothèque'))];
    }
    if (C.tab === 'fav') {
      return [h('h2', { class: 'display' }, 'Aucun favori pour l\'instant'),
        h('div', null, 'Appuie sur ' + keyName('y') + ' sur un jeu pour l\'ajouter à tes favoris.'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn primary', id: 'c-browse-lib', onclick: () => A.showView('library') }, 'Parcourir la bibliothèque'),
          h('button', { type: 'button', class: 'btn', id: 'c-back-installed', onclick: () => { C.tab = 'installed'; C.selId = null; C.focusNav = null; A.showView('home'); } }, 'Voir mes jeux installés'))];
    }
    return [h('h2', { class: 'display' }, 'Rien à afficher'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', id: 'c-browse-lib', onclick: () => A.showView('library') }, 'Parcourir la bibliothèque'))];
  }

  // Remplit la ligne de jeux et le jeu en grand ; ne reconstruit la ligne que si la liste a changé.
  function fillHome() {
    const ribbon = $('#r-ribbon');
    if (!ribbon) return;
    const list = tabList(C.tab);
    C.list = list.slice(0, RIBBON_MAX);
    $('#r-label').textContent = TABS.find(t => t[0] === C.tab)[1];
    $('#r-count').textContent = plural(list.length, 'jeu', 'jeux');
    const empty = $('#c-home-empty');
    const cats = $('#x-cats');
    if (cats) cats.hidden = !list.length;
    if (!list.length) {
      $('#c-hero').hidden = true;
      $('#r-wrap').hidden = true;
      clear(empty);
      for (const k of homeEmpty()) empty.appendChild(k);
      empty.hidden = false;
      C.sig = '';
      setBackdrop(null);
      return;
    }
    empty.hidden = true;
    $('#c-hero').hidden = false;
    $('#r-wrap').hidden = false;
    paintHomeForce();
    const sig = C.tab + '|' + C.list.map(g => g.id + (F.isInstalled(g) ? 'i' : 'n') + (g.favorite ? 'f' : '')).join(',');
    const id = C.list.some(g => g.id === C.selId) ? C.selId : C.list[0].id;
    if (sig !== C.sig || !ribbon.firstChild) {
      C.sig = sig;
      clear(ribbon);
      const frag = document.createDocumentFragment();
      for (const g of C.list) frag.appendChild(rTile(g));
      if (!xboxStyle()) frag.appendChild(allTile());
      ribbon.appendChild(frag);
      C.geo = null;
      C.selEl = null;
      C.rx = null;
      selectGame(id, true);
    } else selectGame(id, true);
  }

  function selectGame(id, jump, far) {
    if (S.view !== 'home') return;
    const idx = C.list.findIndex(x => x.id === id);
    const g = idx >= 0 ? S.games.find(x => x.id === id) : null;
    if (!g) return;
    const changed = C.selId !== id || jump === true;
    C.selId = id;
    C.lastTile = id;
    const tiles = $('#r-ribbon').children;
    const el = tiles[idx] || null;
    if (C.selEl !== el) {
      if (C.selEl) C.selEl.classList.remove('sel');
      if (el) el.classList.add('sel');
      C.selEl = el;
    }
    if (changed) {
      paintHero(g);
      if (BG.lastIdx >= 0 && idx !== BG.lastIdx) BG.dir = idx > BG.lastIdx ? 1 : -1;   // le sens de la marche : on prépare d'abord les jeux de ce côté
      BG.lastIdx = idx;
      setBackdrop(g);
      prefetchBackdrops(neighbours(C.list, idx, BG.dir));
      $('#r-pos').textContent = 'Jeu ' + (idx + 1) + ' sur ' + C.list.length;
    }
    if (el) scrollRibbon(idx, jump === true, far === true);
    warmTiles(idx);
    hintsSoon();
  }

  window.addEventListener('resize', () => {
    C.geo = null;
    if (S.console && S.view === 'home' && C.selId && $('#r-ribbon')) selectGame(C.selId, true);
  });

  // Les pochettes proches du jeu sélectionné se chargent tout de suite (même si le navigateur les croit hors de l'écran),
  // pour qu'elles soient déjà là quand on avance ou qu'on saute de dix jeux.
  function warmTiles(idx) {
    const tiles = $('#r-ribbon').children;
    const to = Math.min(tiles.length - 1, idx + 16);
    for (let i = Math.max(0, idx - 3); i <= to; i++) {
      const t = tiles[i];
      if (t.dataset.warm) continue;
      t.dataset.warm = '1';
      const img = t.querySelector('img');
      if (img) {
        img.loading = 'eager';
        if (typeof img.decode === 'function') img.decode().catch(() => { /* image absente : la lettre colorée reste */ });   // décodée à l'avance, hors du fil principal
      }
    }
  }

  // La piste glisse (transform, géré par la carte graphique) pour garder le jeu sélectionné au même endroit :
  // deux jeux restent visibles à sa gauche. La position est calculée, jamais lue dans la page : aucune mise en page forcée.
  function ribbonGeo() {
    const rib = $('#r-ribbon');
    const view = $('#r-view');
    if (!C.geo) {
      const cs = getComputedStyle(rib);
      const w = parseFloat(cs.getPropertyValue('--r-w')) || 150;
      const gap = parseFloat(cs.columnGap) || 14;
      const padL = parseFloat(cs.paddingLeft) || 0;
      const padR = parseFloat(cs.paddingRight) || 0;
      const n = rib.children.length;
      const sel = parseFloat(cs.getPropertyValue('--sel-s')) || 1.387;
      const extra = w * (sel - 1);
      const track = padL + n * w + Math.max(0, n - 1) * gap + padR + extra;
      C.geo = { vw: view.clientWidth, w, gap, max: Math.max(0, track - view.clientWidth) };
    }
    return C.geo;
  }

  function scrollRibbon(idx, jump, far) {
    const rib = $('#r-ribbon');
    if (!rib) return;
    const geo = ribbonGeo();
    const x = Math.min(geo.max, Math.max(0, (idx - 2) * (geo.w + geo.gap)));
    if (C.rx === x && !jump) return;
    C.rx = x;
    if (jump || reducedMotion()) {
      rib.style.transitionDuration = '0s';
      rib.style.transform = 'translate3d(' + (-x) + 'px,0,0)';
      void rib.offsetWidth;
      rib.style.transitionDuration = '';
    } else {
      rib.style.transitionDuration = far ? '340ms' : '';
      rib.style.transform = 'translate3d(' + (-x) + 'px,0,0)';
    }
  }

  function paintHero(g) {
    const launchers = F.launchersOf(g);
    const installed = F.isInstalled(g);
    const choice = A.playChoice(g);
    const chips = $('#h-chips');
    clear(chips);
    chips.appendChild(h('span', { class: 'h-chip' }, h('span', { class: 'dot', style: 'background:' + A.dotColor(launchers[0]) }), launchers[0] + (launchers.length > 1 ? ' +' + (launchers.length - 1) : '')));
    chips.appendChild(h('span', { class: 'h-chip ' + (installed ? 'ok' : 'off') }, installed ? 'Installé' : 'À installer'));
    const title = $('#h-title');
    title.textContent = g.title;
    title.className = 'h-title display' + (g.title.length > 44 ? ' xl' : g.title.length > 26 ? ' l' : '');
    const year = String(g.releaseDate || '').match(/\d{4}/);
    const meta = [(g.developers || [])[0], year && year[0], (g.genres || []).slice(0, 2).join(', ')].filter(Boolean);
    $('#h-meta').textContent = meta.length ? meta.join(' · ') : launchers.join(' · ');
    if (xboxStyle()) paintXboxMeta(g, $('#h-meta'));
    const play = $('#h-play');
    clear(play);
    if (choice && choice.mode === 'play') { play.appendChild(icon('play', 28)); play.appendChild(h('span', null, 'Jouer')); }
    else if (choice) { play.appendChild(icon('down', 28)); play.appendChild(h('span', null, 'Installer via ' + installName(g))); }
    else play.appendChild(h('span', null, 'Voir la fiche'));
    play.setAttribute('data-mode', choice ? choice.mode : 'info');
    const fav = $('#h-fav');
    fav.setAttribute('aria-pressed', g.favorite ? 'true' : 'false');
    fav.setAttribute('aria-label', g.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris');
    fav.title = g.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris';
    fav.classList.toggle('on', !!g.favorite);
    const note = $('#h-note');
    const needsInstall = !installed && choice && choice.mode === 'install';
    note.hidden = !needsInstall;
    note.textContent = needsInstall ? 'L\'installation se fait dans le launcher officiel (' + installName(g) + ') et demande la souris.' : '';

    const last = F.lastPlayedAt(g);
    const hrs = F.gameHours(g);
    setCard('h-last', last ? (A.ago(last) || 'Jamais') : 'Jamais');
    setCard('h-time', hrs > 0 ? A.fmtHours(hrs) : '—');
    const ach = g.sources.map(s => s.achievements).filter(a => a && a.total > 0);
    if (ach.length) {
      const done = ach.reduce((n, a) => n + (a.unlocked || 0), 0);
      const all = ach.reduce((n, a) => n + a.total, 0);
      setCard('h-ach', done + ' / ' + all, Math.round(done / all * 100), 'Succès');
    } else setCard('h-ach', launchers.join(' · '), null, 'Launchers');
    paintHomeForce();
  }

  // Accueil Xbox : « Dernière partie il y a 19 h · 130 h · 24 succès sur 40 » à côté du titre (en morceaux, pour la traduction).
  function paintXboxMeta(g, box) {
    clear(box);
    const last = F.lastPlayedAt(g);
    const hrs = F.gameHours(g);
    const ach = g.sources.map(s => s.achievements).filter(a => a && a.total > 0);
    const parts = [];
    if (last) parts.push([h('span', null, 'Dernière partie'), ' ', h('span', null, A.ago(last) || 'Jamais')]);
    else parts.push([h('span', null, F.isInstalled(g) ? 'Jamais lancé' : 'À installer')]);
    if (hrs > 0) parts.push([h('span', null, A.fmtHours(hrs))]);
    if (ach.length) parts.push([h('span', null, I18N.t('{n} succès sur {t}', { n: ach.reduce((n, a) => n + (a.unlocked || 0), 0), t: ach.reduce((n, a) => n + a.total, 0) }))]);
    parts.forEach((p, i) => { if (i) box.appendChild(document.createTextNode(' · ')); for (const n of p) box.appendChild(typeof n === 'string' ? document.createTextNode(n) : n); });
  }

  function setCard(id, value, pct, label) {
    const el = document.getElementById(id);
    if (!el) return;
    if (label) el.querySelector('.k').textContent = label;
    el.querySelector('.v').textContent = value;
    const bar = el.querySelector('.progress');
    bar.hidden = pct === null || pct === undefined;
    if (!bar.hidden) bar.firstChild.style.width = pct + '%';
  }

  function updateHome() {
    const a = document.activeElement;
    const inRibbon = !!(a && a.classList && a.classList.contains('r-tile'));
    fillHome();
    if (inRibbon && S.view === 'home') {
      const el = document.querySelector('.r-tile[data-id="' + cssEscape(C.selId) + '"]');
      if (el && document.activeElement !== el) el.focus({ preventScroll: true });
    }
  }

  // ---------- Bibliothèque : tous les jeux en grille ----------

  // 1.0 : ordre des onglets de la bibliothèque : Tous · Installés · Doublons · Logiciel · Steam · Steam Famille · Epic · GOG · Amazon · EA · Battle.net · Ubisoft ·
  // Xbox · XIVLauncher · (autres launchers) · Rockstar · itch.io · Autres. Un onglet n'apparaît que s'il contient au moins un jeu ; « Autres » = jeux ajoutés à la main.
  const TAB_ORDER_A = ['Steam', 'Epic', 'GOG', 'Amazon', 'EA', 'Battle.net', 'Ubisoft', 'Xbox', 'XIVLauncher'];
  const TAB_ORDER_B = ['Rockstar', 'itch.io'];
  function pillList() {
    const has = new Set();
    for (const g of S.games) for (const l of F.launchersOf(g)) has.add(l);
    const pills = [['all', 'Tous'], ['installed', 'Installés'], ['fav', 'Favoris']];   // 1.4.5 (maquette) : « Favoris » en pastille
    if (S.games.some(g => F.launchersOf(g).length > 1)) pills.push(['dup', 'Doublons']);
    if (S.games.some(g => F.isSoftware(g))) pills.push(['soft', 'Logiciel']);
    for (const n of TAB_ORDER_A) {
      if (has.has(n)) pills.push(['l:' + n, n]);
      if (n === 'Steam' && S.games.some(g => F.isFamily(g))) pills.push(['family', 'Steam Famille']);
    }
    const known = new Set(TAB_ORDER_A.concat(TAB_ORDER_B, ['Manuel']));
    for (const n of Array.from(has).filter(x => !known.has(x)).sort()) pills.push(['l:' + n, n]);   // un launcher sans place prévue (Riot…) : avant Rockstar
    for (const n of TAB_ORDER_B) if (has.has(n)) pills.push(['l:' + n, n]);
    if (has.has('Manuel')) pills.push(['l:Manuel', 'Autres']);
    return pills;
  }

  function filterFor(pill) {
    const f = F.blankFilter();
    f.sort = sortId();
    f.query = C.query || '';
    if (pill === 'installed') f.installedOnly = true;
    else if (pill === 'fav') f.favOnly = true;
    else if (pill === 'dup') f.dupOnly = true;
    else if (pill === 'family') f.familyOnly = true;
    else if (pill === 'soft') f.softwareOnly = true;
    else if (pill.indexOf('l:') === 0) f.launcher = pill.slice(2);
    for (const k of EXTRA) if (C.extra && C.extra[k]) f[k] = C.extra[k].slice();
    return f;
  }

  // ---------- « Filtres et tri » (1.4.6, maquette) : X à la manette, D au clavier, sur la page « Jeux » ----------

  // Rubriques : [clé de la liste du bureau, titre, champ du filtre]. Les choix restent le temps de la séance.
  const FILTER_SECTIONS = [['status', 'Suivi', 'statuses'], ['hours', 'Temps de jeu', 'hours'], ['genre', 'Genre', 'genres'], ['ucat', 'Mes catégories', 'userCats'], ['studio', 'Studio', 'studios']];
  const EXTRA = FILTER_SECTIONS.map(x => x[2]);
  const MAX_CHIPS = 40;   // des centaines de studios possibles : les plus fournis, et toujours ceux qui sont cochés
  const extraCount = () => EXTRA.reduce((n, k) => n + ((C.extra && C.extra[k]) || []).length, 0);
  function clearFilters() { C.extra = {}; C.pill = 'all'; S.visible = A.PAGE_SIZE; updateLibrary(); }

  function openFilters() {
    if (S.view !== 'library' || modalOpen() || kbOpen()) return;
    const backTo = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.id : '';
    const box = h('div', { class: 'c-filters' });
    const found = h('p', { class: 'c-filters-found', 'aria-live': 'polite' });
    const chip = (key, on, label, n, pick) => h('button', { type: 'button', class: 'c-fchip', 'data-fk': key, 'aria-pressed': on ? 'true' : 'false', onclick: pick },
      h('span', null, label), n === null ? null : h('span', { class: 'n' }, String(n)));
    const section = (title, chips) => h('section', { class: 'c-fsec', role: 'group', 'aria-label': title }, h('h3', null, title), h('div', { class: 'c-fchips' }, chips));
    const focusKey = (key) => { const el = key && box.querySelector('[data-fk="' + cssEscape(key) + '"]'); if (el) el.focus({ preventScroll: false }); };
    const paint = () => {
      const a = document.activeElement;
      const key = a && a.dataset ? a.dataset.fk : '';
      clear(box);
      found.textContent = plural(F.apply(S.games, S.filter).length, 'jeu', 'jeux');
      box.appendChild(section('Affichage', viewChips(() => paint())));   // 2.1.1 (demandé)
      box.appendChild(section('Trier par', sortList().map(([id, label]) => chip('sort:' + id, id === sortId(), label, null, () => { chooseSort(id); paint(); }))));
      for (const [name, title, field] of FILTER_SECTIONS) {
        const d = A.fmDescribe(S.games, name);
        const rows = d.rows.filter(r => r.n > 0 || r.on);
        if (!rows.length) continue;
        const kept = rows.filter((r, i) => r.on || i < MAX_CHIPS);
        box.appendChild(section(title, kept.map(r => chip(name + ':' + r.v, r.on, r.label, r.n, () => {
          d.pick(r.v);
          C.extra = Object.assign({}, C.extra, { [field]: (S.filter[field] || []).slice() });
          S.visible = A.PAGE_SIZE;
          updateLibrary();
          paint();
        }))));
      }
      focusKey(key);
    };
    updateLibrary();
    A.openModal({
      title: 'Filtres et tri',
      body: h('div', null, found, box),
      buttons: [{ label: 'Tout effacer', id: 'c-filters-clear', onClick: () => { clearFilters(); paint(); return true; } }, { label: 'Voir les jeux', id: 'c-filters-ok', primary: true }],
      onClose: () => requestAnimationFrame(() => focusEl((backTo && document.querySelector('.c-tile[data-id="' + cssEscape(backTo) + '"]')) || document.querySelector('.c-tile') || $('#c-all') || $('#c-search'), true))
    });
    paint();
    focusKey('sort:' + sortId());
  }

  function tile(g) {
    const launchers = F.launchersOf(g);
    const installed = F.isInstalled(g);
    const cover = A.coverNode(g, 'c-cover');
    cover.appendChild(h('span', { class: 'c-badge' }, h('span', { class: 'dot', style: 'background:' + A.dotColor(launchers[0]) }),
      h('span', null, launchers[0] + (launchers.length > 1 ? ' +' + (launchers.length - 1) : ''))));
    if (g.favorite) cover.appendChild(h('span', { class: 'c-star', 'aria-hidden': 'true' }, icon('star', 22)));
    const upd = installed && F.updateAvailable(g);
    if (upd) cover.appendChild(h('span', { class: 'c-upd', 'aria-hidden': 'true' }, A.icon('down', 20)));
    return h('button', {
      type: 'button', class: 'c-tile', 'data-id': g.id,
      'aria-label': g.title + ' — ' + (installed ? 'installé' : 'à installer') + (upd ? ' — mise à jour disponible' : '') + (g.favorite ? ' — favori' : ''),
      onfocus: () => { C.lastTile = g.id; },
      onclick: () => openDetails(g.id)
    }, cover,
    h('span', { class: 'c-title' }, g.title),
    h('span', { class: 'c-status' + (installed ? ' on' : '') }, (installed ? 'Installé' : 'À installer') + ' · ' + launchers[0]));
  }

  // Défilement continu, comme sur le bureau : les jeux suivants arrivent tout seuls en descendant (environ deux écrans avant la fin),
  // sans bouton « Afficher plus » et sans redessiner ceux qui sont déjà là. À la manette, « bas » en fin de liste en charge aussi (C.more.load).
  // 1.0 (audit P1) : comme sur le bureau, les jeux éloignés de plus de ~2,5 écrans sont « vidés » (la case reste, avec sa taille et son nom : elle est toujours
  // atteignable à la manette ; son contenu est refait en s'approchant). Sans cela, 3 000 jeux défilés restaient tous en mémoire.
  // 2.1.1 (demandé) : les affichages du bureau (console-affichage.js). Ce qu'ils ont besoin de savoir de la console :
  const AFF = window.OmniAffichage;
  const affCtx = {
    tile: g => tile(g), open: id => openDetails(id), launch: (g, choice) => launchChoice(g, choice),
    onFocus: g => { C.lastTile = g.id; }, last: () => C.lastTile, sort: null, chooseSort: null
  };
  const itemFor = g => AFF.item(g, affCtx);
  const viewText = () => 'Affichage : ' + AFF.label();
  function setView(id) {
    if (!AFF.choose(id)) return;
    paintView();
    if (S.view === 'library') updateLibrary(); else if (S.view === 'collections') updateCollections();
  }
  function paintView() {
    const t = $('#c-view-text');
    if (t) t.textContent = viewText();
    const b = $('#c-view-btn');
    if (b) b.setAttribute('aria-label', viewText() + ' (changer)');
  }
  const viewChips = done => AFF.MODES.map(([id, label]) => h('button', {
    type: 'button', class: 'c-fchip', 'data-fk': 'view:' + id, 'data-view': id, 'aria-pressed': AFF.current() === id ? 'true' : 'false',
    onclick: () => { setView(id); done(id); }
  }, h('span', null, label)));
  function openViewMenu() {
    if ((S.view !== 'library' && S.view !== 'collections') || modalOpen() || kbOpen()) return;
    const box = h('div', { class: 'c-views' });
    let m = null;
    viewChips(() => { m.close(); }).forEach(b => box.appendChild(b));
    m = A.openModal({ title: 'Affichage', body: box, buttons: [{ label: 'Fermer' }], onClose: () => requestAnimationFrame(() => focusEl($('#c-view-btn') || document.querySelector('.c-tile'))) });
    const on = box.querySelector('[aria-pressed="true"]');
    if (on) on.focus();
  }
  const recycle = A.makeRecycler({ build: itemFor, aria: false });
  function wireMore(grid, list) {
    if (S.moreIO) { S.moreIO.disconnect(); S.moreIO = null; }
    recycle.stop();
    C.more = null;
    const old = grid.querySelector('.c-sentinel');
    if (old) old.remove();
    if (list.length <= grid.querySelectorAll('.c-tile').length) {
      if (list.length > A.PAGE_SIZE) recycle.start(grid, null);   // tout est déjà affiché (retour d'une fiche après un long défilement)
      return;
    }
    const sentinel = h('div', { class: 'c-sentinel', 'aria-hidden': 'true' });
    grid.appendChild(sentinel);
    const done = () => { sentinel.remove(); if (S.moreIO) { S.moreIO.disconnect(); S.moreIO = null; } C.more = null; };
    const load = () => {
      const have = grid.querySelectorAll('.c-tile').length;
      if (have >= list.length) { done(); return false; }
      const frag = document.createDocumentFragment();
      const next = list.slice(have, have + A.PAGE_SIZE);
      next.forEach(g => frag.appendChild(itemFor(g)));
      AFF.after(next);
      grid.insertBefore(frag, sentinel);
      recycle.watch(grid);
      S.visible = grid.querySelectorAll('.c-tile').length;
      if (S.visible >= list.length) { done(); return false; }
      return true;
    };
    C.more = { load };
    if (typeof IntersectionObserver !== 'function') { while (load()) { /* filet de sécurité : tout d'un coup */ } return; }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some(e => e.isIntersecting)) return;
      if (load() && S.moreIO === io) { io.unobserve(sentinel); io.observe(sentinel); }   // grand écran : on revérifie tout de suite
    }, { root: null, rootMargin: '0px 0px 1600px 0px' });
    S.moreIO = io;
    io.observe(sentinel);
    recycle.start(grid, null);
  }

  function buildLibrary() {
    const main = $('#main');
    main.appendChild(h('div', { class: 'c-head' },
      h('div', { class: 'c-head-top' }, h('h1', { class: 'display', id: 'c-title' }, 'Bibliothèque'), h('span', { class: 'c-count', id: 'c-count' }),
        h('button', { type: 'button', class: 'btn c-searchbtn', id: 'c-search', 'aria-label': 'Rechercher un jeu', onclick: () => openKeyboard() }, icon('search', 22), h('span', { id: 'c-search-text' }, 'Rechercher un jeu')),
        h('button', { type: 'button', class: 'btn c-searchclear', id: 'c-search-clear', hidden: true, 'aria-label': 'Effacer la recherche', onclick: () => clearSearch(true) }, icon('close', 22)),
        h('button', { type: 'button', class: 'btn c-sortbtn', id: 'c-sort-btn', 'aria-haspopup': 'dialog', onclick: () => openSortMenu() }, icon('sliders', 22), h('span', { id: 'c-sort-text' }, sortText())),
        h('button', { type: 'button', class: 'btn c-sortbtn', id: 'c-view-btn', 'aria-haspopup': 'dialog', onclick: () => openViewMenu() }, icon('grid', 22), h('span', { id: 'c-view-text' }, viewText())),
        h('button', { type: 'button', class: 'btn c-syncbtn', id: 'c-sync-lib', onclick: () => syncNow() }, icon('sync', 22), h('span', null, 'Synchroniser'))),
      h('div', { class: 'c-pills', id: 'c-pills', role: 'group', 'aria-label': 'Filtrer la bibliothèque' })));
    main.appendChild(h('div', { id: 'c-body' }));
    updateLibrary();
  }

  // ---------- Tri de la bibliothèque (0.39) : même liste de tris que sur le bureau, choisie dans une petite fenêtre (souris, clavier ou manette) ----------

  const sortList = () => (Array.isArray(A.SORTS) && A.SORTS.length ? A.SORTS : [['az', 'Nom (A–Z)']]);
  function sortId() { return sortList().some(x => x[0] === C.sort) ? C.sort : 'az'; }
  function sortLabel() { const x = sortList().find(y => y[0] === sortId()); return x ? x[1].replace(/ \(.*\)$/, '') : 'Nom'; }
  function sortText() { return 'Trier : ' + sortLabel(); }
  const onSortBtn = () => { const a = document.activeElement; return !!(a && a.id === 'c-sort-btn'); };

  function paintSort() {
    const t = $('#c-sort-text');
    if (t) t.textContent = sortText();
    const b = $('#c-sort-btn');
    if (b) b.setAttribute('aria-label', sortText() + ' (changer)');
  }

  function openSortMenu() {
    if (S.view !== 'library' || modalOpen() || kbOpen()) return;
    const cur = sortId();
    const m = A.openModal({
      title: 'Trier la bibliothèque par',
      body: h('div', { class: 'c-sortlist', role: 'radiogroup', 'aria-label': 'Trier par' }, sortList().map(([id, label]) =>
        h('button', {
          type: 'button', class: 'btn c-sortopt' + (id === cur ? ' on' : ''), 'data-sort': id, role: 'radio', 'aria-checked': id === cur ? 'true' : 'false',
          onclick: () => { chooseSort(id); m.close(); }
        }, h('span', { class: 'c-sortdot', 'aria-hidden': 'true' }, id === cur ? '●' : '○'), h('span', null, label)))),
      buttons: [{ label: 'Annuler', id: 'c-sort-cancel' }]
    });
    const on = m && m.modal && m.modal.querySelector('.c-sortopt.on');
    if (on) on.focus({ preventScroll: true });
  }

  function chooseSort(id) {
    if (!sortList().some(x => x[0] === id) || id === C.sort) return;
    C.sort = id;
    S.visible = A.PAGE_SIZE;
    updateLibrary();
    window.scrollTo(0, 0);
    Snd.play('ok');
  }

  // Bouton « Synchroniser » : relit les launchers. Pendant ce temps il reste en place (et garde le focus) mais change de texte.
  async function syncNow() {
    if (C.syncing || S.busy) return;
    C.syncing = true;
    paintSyncBtn();
    try { await A.doSync(); } finally { C.syncing = false; paintSyncBtn(); }
  }

  function paintSyncBtn() {
    const b = $('#c-sync-lib');
    if (!b) return;
    const busy = C.syncing || S.busy === 'sync';
    b.classList.toggle('busy', busy);
    b.setAttribute('aria-busy', busy ? 'true' : 'false');
    const t = b.querySelector('span');
    if (t) t.textContent = busy ? 'Synchronisation…' : 'Synchroniser';
  }

  function updateLibrary() {
    const body = $('#c-body');
    if (!body || S.view !== 'library') return;
    const a = document.activeElement;
    const keep = a && a.dataset ? (a.dataset.id ? ['id', a.dataset.id] : (a.dataset.pill ? ['pill', a.dataset.pill] : null)) : null;

    paintSyncBtn();
    paintSearch();
    paintSort();
    const pills = pillList();
    if (!pills.some(p => p[0] === C.pill)) C.pill = 'all';
    S.filter = filterFor(C.pill);
    const bar = $('#c-pills');
    clear(bar);
    for (const [id, label] of pills) {
      bar.appendChild(h('button', {
        type: 'button', class: 'c-pill', 'data-pill': id, 'aria-pressed': C.pill === id ? 'true' : 'false',
        onclick: () => { C.pill = id; S.visible = A.PAGE_SIZE; updateLibrary(); focusPill(id); }
      }, id.indexOf('l:') === 0 ? h('span', { class: 'dot', style: 'background:' + A.dotColor(id.slice(2)) }) : null, label));
    }
    if (extraCount()) bar.appendChild(h('button', { type: 'button', class: 'c-pill', id: 'c-extra-clear', onclick: () => { clearFilters(); focusPill('all'); } }, 'Effacer les filtres (' + extraCount() + ')'));

    const list = F.apply(S.games, S.filter);
    $('#c-count').textContent = S.games.length ? plural(list.length, 'jeu', 'jeux') : '';
    clear(body);
    if (!S.games.length) {
      body.appendChild(h('div', { class: 'c-empty' },
        h('h2', { class: 'display' }, 'Ta bibliothèque est vide'),
        h('div', null, 'Détecte les jeux installés sur ce PC, ou connecte-toi à Steam, Epic… dans les Réglages.'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn primary', id: 'c-sync', onclick: A.doSync }, 'Détecter les jeux installés'),
          h('button', { type: 'button', class: 'btn', id: 'c-goto-conn', onclick: () => A.showView('connexion') }, 'Me connecter (Steam, Epic…)'))));
    } else if (!list.length) {
      body.appendChild(h('div', { class: 'c-empty' }, h('div', null, C.query ? 'Aucun jeu ne correspond à « ' + C.query + ' ».' : 'Aucun jeu dans cette sélection.'),
        C.query ? h('button', { type: 'button', class: 'btn', id: 'c-search-reset', onclick: () => clearSearch(true) }, 'Effacer la recherche') : null,
        C.pill !== 'all' || extraCount() ? h('button', { type: 'button', class: 'btn', id: 'c-all', onclick: () => { clearFilters(); focusPill('all'); } }, 'Voir tous les jeux') : null));
    } else {
      const shown = list.slice(0, S.visible);
      affCtx.sort = sortId;
      affCtx.chooseSort = id => chooseSort(id);
      const view = AFF.layout(shown, affCtx);
      body.appendChild(view.node);
      wireMore(view.grid, list);
      AFF.after(shown);
    }
    paintView();

    if (keep) {
      const el = keep[0] === 'id' ? document.querySelector('.c-tile[data-id="' + cssEscape(keep[1]) + '"]') : document.querySelector('.c-pill[data-pill="' + cssEscape(keep[1]) + '"]');
      if (el) el.focus({ preventScroll: true });
      else if (keep[0] === 'id') focusEl(document.querySelector('.c-tile'), true);
    }
  }


  // ---------- Collections : les jeux rangés automatiquement par genre (Action, Aventure, Indépendant, Puzzle…) ----------

  const KIND_LABEL = { perso: 'Ma catégorie', genre: 'Genre', mode: 'Mode de jeu', library: 'Ma bibliothèque', launcher: 'Launcher', era: 'Époque', studio: 'Studio' };

  function collCard(c) {
    const pick = c.games.slice().sort((a, b) => (F.isInstalled(b) - F.isInstalled(a)) || (b.favorite - a.favorite) || a.title.localeCompare(b.title, 'fr')).slice(0, 3);
    return h('button', {
      type: 'button', class: 'c-coll', 'data-coll': c.id, 'aria-label': c.name + ' — ' + plural(c.count, 'jeu', 'jeux') + (c.note ? ' — ' + c.note : ''),
      onfocus: () => { C.lastColl = c.id; },
      onclick: () => openCollection(c.id)
    },
    h('span', { class: 'c-coll-covers' }, pick.map(g => A.coverNode(g, 'c-coll-cover'))),
    h('span', { class: 'c-coll-name' }, c.name),
    h('span', { class: 'c-coll-count' }, plural(c.count, 'jeu', 'jeux')),
    h('span', { class: 'c-coll-kind' }, KIND_LABEL[c.kind] || ''));
  }

  function openCollection(name) {
    C.coll = name;
    C.lastTile = null;
    S.visible = A.PAGE_SIZE;
    updateCollections();
    window.scrollTo(0, 0);
    requestAnimationFrame(() => focusEl(document.querySelector('.c-tile') || $('#c-coll-back')));
  }

  function leaveCollection() {
    const name = C.coll;
    C.coll = null;
    updateCollections();
    window.scrollTo(0, 0);
    requestAnimationFrame(() => {
      const el = (name && document.querySelector('.c-coll[data-coll="' + cssEscape(name) + '"]')) || document.querySelector('.c-coll');
      focusEl(el, true);
    });
  }

  function buildCollections() {
    const main = $('#main');
    main.appendChild(h('div', { class: 'c-head' },
      h('div', { class: 'c-head-top' },
        h('button', { type: 'button', class: 'btn c-backbtn', id: 'c-coll-back', hidden: true, onclick: () => leaveCollection() }, icon('back', 22), h('span', null, 'Collections')),
        h('h1', { class: 'display', id: 'c-title' }, 'Collections'), h('span', { class: 'c-count', id: 'c-count' }),
        h('span', { class: 'c-sort', id: 'c-coll-note' }, 'Rangées automatiquement : genres, modes de jeu, statut, launchers, époques, studios'),
        h('button', { type: 'button', class: 'btn c-sortbtn', id: 'c-view-btn', hidden: true, 'aria-haspopup': 'dialog', onclick: () => openViewMenu() }, icon('grid', 22), h('span', { id: 'c-view-text' }, viewText()))),
      h('div', { class: 'c-pills', id: 'c-pills', role: 'group', 'aria-label': 'Familles de collections' })));
    main.appendChild(h('div', { id: 'c-body' }));
    updateCollections();
  }

  function updateCollections() {
    const body = $('#c-body');
    if (!body || S.view !== 'collections') return;
    const a = document.activeElement;
    const keep = a && a.dataset ? (a.dataset.id ? ['id', a.dataset.id] : (a.dataset.coll ? ['coll', a.dataset.coll] : (a.dataset.pill && a.closest('#c-pills') ? ['pill', a.dataset.pill] : null))) : null;
    const all = F.collections(S.games);
    if (C.coll && !all.some(c => c.id === C.coll)) C.coll = null;
    const cur = C.coll ? all.find(c => c.id === C.coll) : null;
    // Familles présentes (Genres, Modes de jeu…) : une pilule chacune, plus « Toutes ».
    const kinds = F.COLLECTION_KINDS.filter(([k]) => all.some(c => c.kind === k));
    if (C.collKind !== 'all' && !kinds.some(([k]) => k === C.collKind)) C.collKind = 'all';
    const cols = C.collKind === 'all' ? all : all.filter(c => c.kind === C.collKind);
    $('#c-title').textContent = cur ? cur.name : 'Collections';
    $('#c-count').textContent = !S.games.length ? '' : (cur ? plural(cur.count, 'jeu', 'jeux') : plural(cols.length, 'collection', 'collections'));
    $('#c-coll-back').hidden = !cur;
    $('#c-view-btn').hidden = !cur;   // 2.1.1 : l'affichage se choisit dans une collection ouverte
    paintView();
    const noteEl = $('#c-coll-note');
    if (cur && cur.note) { noteEl.textContent = cur.note; noteEl.hidden = false; }
    else { noteEl.textContent = 'Rangées automatiquement : sagas, genres, modes de jeu, statut, launchers, époques, studios'; noteEl.hidden = !!cur; }
    const bar = $('#c-pills');
    clear(bar);
    bar.hidden = !!cur || !S.games.length;
    if (!bar.hidden) {
      for (const [id, label] of [['all', 'Toutes']].concat(kinds)) {
        bar.appendChild(h('button', {
          type: 'button', class: 'c-pill', 'data-pill': id, 'aria-pressed': C.collKind === id ? 'true' : 'false',
          onclick: () => { C.collKind = id; updateCollections(); focusPill(id); }
        }, label));
      }
    }
    clear(body);
    if (!S.games.length) {
      body.appendChild(h('div', { class: 'c-empty' }, h('h2', { class: 'display' }, 'Ta bibliothèque est vide'),
        h('div', null, 'Synchronise tes launchers pour voir tes jeux rangés automatiquement.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', id: 'c-sync', onclick: A.doSync }, 'Détecter les jeux installés'))));
    } else if (!cur) {
      body.appendChild(h('div', { class: 'c-grid c-grid-coll', id: 'c-grid' }, cols.map(collCard)));
      if (!all.some(c => c.kind === 'genre' && c.name !== F.NO_GENRE)) {
        body.appendChild(h('p', { class: 'status-line c-coll-hint' }, 'Les genres arrivent avec la récupération des infos des jeux (Steam…) : elle se fait toute seule après une synchronisation.'));
      }
    } else {
      // Les sagas sont rangées par date de sortie (ordre calculé dans shared/sagas.js) ; les autres collections sont rangées par titre.
      const list = cur.kind === 'saga' ? cur.games.slice() : cur.games.slice().sort((a, b) => a.title.localeCompare(b.title, 'fr'));
      if (!list.length) {
        body.appendChild(h('div', { class: 'c-empty', id: 'c-coll-empty' }, h('div', null, cur.kind === 'perso'
          ? 'Cette catégorie est vide. Ouvre la fiche d\'un jeu et choisis « Mes catégories » pour l\'y ajouter.'
          : 'Aucun jeu dans cette collection.')));
      } else {
        const shown = list.slice(0, S.visible);
        affCtx.sort = null;   // une collection a son propre ordre : les titres des colonnes ne trient pas
        affCtx.chooseSort = null;
        const view = AFF.layout(shown, affCtx);
        body.appendChild(view.node);
        wireMore(view.grid, list);
        AFF.after(shown);
      }
    }
    if (keep) {
      const el = keep[0] === 'id' ? document.querySelector('.c-tile[data-id="' + cssEscape(keep[1]) + '"]')
        : keep[0] === 'pill' ? document.querySelector('#c-pills .c-pill[data-pill="' + cssEscape(keep[1]) + '"]')
        : document.querySelector('.c-coll[data-coll="' + cssEscape(keep[1]) + '"]');
      if (el) el.focus({ preventScroll: true });
      else focusEl(document.querySelector('.c-tile, .c-coll') || $('#c-coll-back'), true);
    }
  }

  function focusPill(id) {
    const el = document.querySelector('.c-pill[data-pill="' + cssEscape(id) + '"]');
    if (el) focusEl(el);
  }

  // LB / RB : filtre précédent ou suivant (bibliothèque), ou onglet précédent ou suivant (accueil).
  // LB / RB : on passe d'une section à l'autre, comme les onglets de la barre du haut :
  // 1.4.5 (maquette) : Accueil → Jeux → Collections → Cartes → Multimédia → retour au début.
  // 1.1.2 (demandé) : les réglages ne sont plus dans ce tour ; on y entre par le menu.
  const SECTIONS = ['installed', 'library', 'collections', 'cartes', 'media'];
  const whatOpen = () => S.view === 'what' || !!document.getElementById('wz');
  const sectionNow = () => (whatOpen() ? 'what' : S.view === 'radio' ? 'media' : ['library', 'collections', 'cartes', 'media'].includes(S.view) ? S.view : SETTINGS_VIEWS.includes(S.view) ? 'settings' : 'installed');

  // 1.1.5 (demandé) : L1 / R1 passent d'une page à l'autre de la Boutique (Steam, Epic, GOG…) et du Social (Discord, Element, Chat Steam…).
  const webTabs = () => Array.from(document.querySelectorAll('#social-tabs [data-social-tab], #shop-tabs:not([hidden]) [data-shop-tab], #shop-tabs:not([hidden]) ~ #shop-more-row [data-shop-tab]'));
  function stepWebTab(delta) {
    const tabs = webTabs();
    if (tabs.length < 2) return;
    const i = Math.max(0, tabs.findIndex(b => b.getAttribute('aria-selected') === 'true'));
    const next = tabs[(i + delta + tabs.length) % tabs.length];
    const id = next.getAttribute('data-shop-tab') || next.getAttribute('data-social-tab');
    next.click();
    // la barre des onglets est redessinée par le clic : on sélectionne le nouvel onglet
    requestAnimationFrame(() => { const b = webTabs().find(x => (x.getAttribute('data-shop-tab') || x.getAttribute('data-social-tab')) === id); if (b && b.offsetParent) focusEl(b); });
  }

  // LB / RB dans les Options : style PS5, rubrique précédente ou suivante ; style Xbox, groupe précédent ou suivant.
  function stepSettings(delta) {
    if (groupsOn()) {
      const now = document.querySelector('#c-setbar .c-grp[aria-pressed="true"]');
      const i = Math.max(0, GROUPS.findIndex(g => now && g[0] === now.dataset.group));
      pickGroup(GROUPS[(i + delta + GROUPS.length) % GROUPS.length][0]);
      const t = curTab();
      if (t) focusEl(t);
      return;
    }
    const items = Array.from(document.querySelectorAll('#c-rail .opts-tab'));
    if (!items.length) return;
    const i = Math.max(0, items.findIndex(t => t.getAttribute('aria-selected') === 'true'));
    const next = items[(i + delta + items.length) % items.length];
    next.click();
    focusEl(next);
  }

  // 2.1.1 (demandé) : dans « Pour toi », LB / RB passent d'une rubrique à l'autre, comme dans la Boutique et le Social.
  function stepForYou(delta) {
    const tabs = Array.from(document.querySelectorAll('#fy-tabs .seg-btn'));
    if (tabs.length < 2) return;
    const i = Math.max(0, tabs.findIndex(b => b.getAttribute('aria-pressed') === 'true'));
    const next = tabs[(i + delta + tabs.length) % tabs.length];
    next.click();
    focusEl(next);
  }

  function stepTab(delta) {
    if (popEl()) return;
    if (S.view === 'foryou') { stepForYou(delta); return; }
    if (FULL_VIEWS.includes(S.view)) { stepWebTab(delta); return; }
    if (SHELL_VIEWS.includes(S.view)) { stepSettings(delta); return; }   // Dans les réglages, LB / RB y restent (Retour pour en sortir).
    if (S.view !== 'home' && S.view !== 'what' && !PAGE_VIEWS.includes(S.view) && !SETTINGS_VIEWS.includes(S.view) && !['cartes', 'media', 'radio'].includes(S.view)) return;
    const i = Math.max(0, SECTIONS.indexOf(sectionNow()));
    goSection(SECTIONS[(i + delta + SECTIONS.length) % SECTIONS.length]);
  }

  function goSection(id) {
    if (id === 'what') { A.openWhat(); return; }
    const a = document.activeElement;
    const inNav = !!(a && a.closest && a.closest('#side'));
    const wasHome = S.view === 'home';
    const inRibbon = !!(a && a.classList && a.classList.contains('r-tile'));
    const inTop = inNav;
    C.focusNav = inTop ? (id === 'installed' ? 'home' : id) : null;   // si on était sur la barre du haut, on y reste
    if (id === 'library' || id === 'cartes' || id === 'media') {
      if (S.view !== id) A.showView(id);
      return;
    }
    if (id === 'collections') {
      C.coll = null;
      if (S.view !== 'collections') A.showView('collections'); else { updateCollections(); focusInitial('collections'); }
      return;
    }
    C.tab = id;
    C.selId = null;
    C.sig = '';
    if (!wasHome) { A.showView('home'); return; }
    A.renderChrome();
    fillHome();
    const target = C.focusNav && $('#nav [data-nav="' + C.focusNav + '"]');
    C.focusNav = null;
    if (target) target.focus({ preventScroll: true });
    else if (inRibbon || inNav) { const el = document.querySelector('.r-tile.sel'); if (el) el.focus({ preventScroll: true }); }
  }

  // ---------- Saut alphabétique (bibliothèque et collections, rangées de A à Z) ----------
  // Maintenir LT / RT, pousser le stick droit à gauche / à droite, ou Maj + une lettre au clavier : une grande lettre apparaît au centre
  // de l'écran et la sélection saute au premier jeu de cette lettre.

  function azList() {
    if (S.view === 'library') return sortId() === 'az' ? F.apply(S.games, S.filter) : null;   // 0.39 : le saut par lettre n'a de sens que trié de A à Z
    if (S.view === 'collections' && C.coll) {
      const cur = F.collections(S.games).find(c => c.id === C.coll);
      if (cur && cur.kind === 'saga') return null;   // une saga est rangée par date de sortie, pas de A à Z : pas de saut par lettre
      return cur ? cur.games.slice().sort((a, b) => a.title.localeCompare(b.title, 'fr')) : null;
    }
    return null;
  }

  function azCurrentIndex(list) {
    const a = document.activeElement;
    const id = a && a.dataset && a.dataset.id && a.classList.contains('c-tile') ? a.dataset.id : C.lastTile;
    const i = id ? list.findIndex(g => g.id === id) : -1;
    return i < 0 ? 0 : i;
  }

  let letterTimer = 0;
  function showLetter(letter) {
    let el = $('#c-letter');
    if (!el) { el = h('div', { id: 'c-letter', 'aria-hidden': 'true' }); document.body.appendChild(el); }
    el.textContent = letter;
    el.classList.remove('out');
    clearTimeout(letterTimer);
    letterTimer = setTimeout(() => { el.classList.add('out'); letterTimer = setTimeout(() => { if (el.parentNode) el.remove(); }, 260); }, 750);
  }

  function goLetter(letter, index, list) {
    const g = list[index];
    if (!g) return;
    showLetter(letter);
    if (index >= S.visible) { S.visible = index + A.PAGE_SIZE; if (S.view === 'library') updateLibrary(); else updateCollections(); }
    C.lastTile = g.id;
    const el = document.querySelector('.c-tile[data-id="' + cssEscape(g.id) + '"]');
    if (el) focusEl(el, true);
  }

  function letterStep(dir) {
    const list = azList();
    if (!list || !list.length || modalOpen() || guideOpen()) return false;
    const r = F.stepLetter(list, azCurrentIndex(list), dir);
    if (!r || r.index < 0) return false;
    goLetter(r.letter, r.index, list);
    return true;
  }

  function letterTo(letter) {
    const list = azList();
    if (!list || !list.length) return false;
    const l = F.nearestLetter(list, letter);
    const i = l ? F.letterIndex(list, l) : -1;
    if (i < 0) return false;
    goLetter(l, i, list);
    return true;
  }
  const azActive = () => !!azList() && !modalOpen() && !guideOpen() && !kbOpen();

  // LT / RT : dix jeux d'un coup (accueil), ou une page (bibliothèque).
  function jump(delta) {
    if (S.view === 'home') {
      if (!C.list.length) return;
      const i = Math.max(0, C.list.findIndex(g => g.id === C.selId));
      const j = Math.max(0, Math.min(C.list.length - 1, i + 10 * delta));
      const el = $('#r-ribbon').children[j];
      if (el) { C.far = true; focusEl(el); C.far = false; }
    } else if (S.view === 'library') {
      const tiles = Array.from(document.querySelectorAll('.c-tile'));
      if (!tiles.length) return;
      const i = Math.max(0, tiles.indexOf(document.activeElement));
      const top0 = Math.round(tiles[0].getBoundingClientRect().top);
      const cols = Math.max(1, tiles.filter(t => Math.round(t.getBoundingClientRect().top) === top0).length);
      const rowH = tiles[0].getBoundingClientRect().height + 26;
      const rows = Math.max(1, Math.floor((window.innerHeight - 300) / rowH));
      const j = Math.max(0, Math.min(tiles.length - 1, i + delta * rows * cols));
      focusEl(tiles[j], true);
    } else if (S.view === 'collections') {
      const items = Array.from(document.querySelectorAll('#c-grid > .c-tile, #c-grid > .c-coll'));
      if (!items.length) return;
      const i = Math.max(0, items.indexOf(document.activeElement));
      const cols = gridCols(items);
      const rows = Math.max(1, Math.floor((window.innerHeight - 300) / (items[0].getBoundingClientRect().height + 26)));
      focusEl(items[Math.max(0, Math.min(items.length - 1, i + delta * rows * cols))], true);
    } else {
      const sp = shellOn() && $('#c-pane');   // pages de réglages : une page à la fois (0.40.2 : c'est la partie de droite qui défile)
      if (sp) sp.scrollBy({ top: delta * sp.clientHeight * 0.8, behavior: 'auto' });
      else window.scrollBy({ top: delta * window.innerHeight * 0.8, behavior: 'auto' });
    }
  }

  // ---------- Fiche d'un jeu ----------

  // Les touches dessinées dans les pages suivent la famille choisie (Xbox / PlayStation / Nintendo).
  function paintBtnKeys() {
    document.querySelectorAll('.c-key[data-k]').forEach(el => fillKey(el, el.dataset.k, 'c-key'));   // touches « LB » « RB » de la barre des réglages
  }

  // Sous la fiche (mode console) : catégories personnelles, temps de jeu par launcher, informations, succès.
  // Gros textes lisibles à distance ; ce qui se touche (catégories, « Voir les succès ») se choisit à la manette comme le reste.
  const MAX_ACH = 60;   // la liste détaillée des succès est limitée à l'écran (le total reste indiqué)

  function achItemC(x, tips) {
    const when = x.done && x.at ? new Date(x.at * 1000).toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    let desc;
    if (x.done) desc = x.desc || '';
    else if (!x.desc) desc = 'Succès caché : Steam n\'en donne pas la description tant qu\'il n\'est pas obtenu.';
    else desc = tips ? x.desc : 'Description masquée (spoiler) : « Révéler les astuces » l\'affiche.';
    return h('li', { class: 'c-ach-item' + (x.done ? ' on' : '') },
      x.icon ? h('img', { src: x.icon, alt: '', width: 56, height: 56, loading: 'lazy', onerror: (e) => e.target.replaceWith(h('span', { class: 'c-ach-ph', 'aria-hidden': 'true' })) }) : h('span', { class: 'c-ach-ph', 'aria-hidden': 'true' }),
      h('div', { class: 'c-ach-txt' }, h('div', { class: 'c-ach-name' }, x.name), desc ? h('div', { class: 'c-ach-desc' }, desc) : null, when ? h('div', { class: 'c-ach-when' }, 'Obtenu le ' + when) : null));
  }

  function achPanelC(g) {
    const { steamIdx, steamSrc, noneMark, stale, st, withAch, loading } = A.achState(g);
    if (stale && !st && steamSrc) setTimeout(() => A.loadSteamAchievements(g.id, steamIdx, false), 0);   // une fois par jour et par jeu (état « en cours » / « échec » mémorisé)
    if (!withAch.length && (noneMark || !steamSrc)) return null;
    const failed = st && st.state === 'failed';
    const kids = [h('h2', { class: 'display' }, 'Succès')];
    if (!withAch.length && loading) kids.push(h('p', { class: 'c-note', id: 'c-ach-state', 'aria-live': 'polite' }, 'Chargement des succès depuis Steam…'));
    if (!withAch.length && failed) {
      kids.push(h('p', { class: 'c-note', id: 'c-ach-state', 'aria-live': 'polite' }, st.message || 'Succès indisponibles.'));
      kids.push(h('div', { class: 'c-actions' }, h('button', { type: 'button', class: 'btn', id: 'c-btn-ach-retry', onclick: () => A.loadSteamAchievements(g.id, steamIdx, true) }, 'Réessayer')));
    }
    for (const src of withAch) {
      const a = src.achievements;
      const pct = Math.round(a.unlocked / a.total * 100);
      kids.push(h('div', { class: 'c-ach-row', 'data-ach': src.launcher },
        h('div', { class: 'c-ach-line' }, h('span', null, withAch.length > 1 || !a.list ? src.launcher : 'Progression'), h('span', { class: 'c-ach-count' }, a.unlocked + ' / ' + a.total + ' (' + pct + ' %)')),
        h('div', { class: 'bar c-bar', role: 'img', 'aria-label': 'Succès ' + src.launcher + ' : ' + pct + ' %' }, h('div', { style: 'width:' + pct + '%;background:' + A.dotColor(src.launcher) })),
        a.totalScore ? h('div', { class: 'c-note' }, 'Gamerscore ' + a.score + ' / ' + a.totalScore) : null));
    }
    const listed = withAch.filter(src => src.achievements.list && src.achievements.list.length);
    if (listed.length) {
      const open = !!(C.achOpen && C.achOpen[g.id]);
      const btns = [h('button', {
        type: 'button', class: 'btn', id: 'c-btn-ach-list', 'aria-expanded': open ? 'true' : 'false',
        onclick: () => { C.achOpen = C.achOpen || {}; C.achOpen[g.id] = !open; hooks.update('game'); }
      }, open ? 'Masquer la liste des succès' : 'Voir la liste des succès')];
      if (open) btns.push(h('button', {
        type: 'button', class: 'btn', id: 'c-btn-ach-tips', 'aria-pressed': C.achTips ? 'true' : 'false',
        onclick: () => { C.achTips = !C.achTips; hooks.update('game'); }
      }, C.achTips ? 'Masquer les astuces' : 'Révéler les astuces'));
      kids.push(h('div', { class: 'c-actions' }, btns));
      if (open) {
        for (const src of listed) {
          const list = src.achievements.list;
          const done = list.filter(x => x.done);
          const todo = list.filter(x => !x.done);
          const cut = (arr) => arr.slice(0, MAX_ACH);
          const rest = (arr) => arr.length > MAX_ACH ? h('p', { class: 'c-note' }, '… et ' + (arr.length - MAX_ACH) + ' autres (liste complète dans le mode bureau).') : null;
          if (listed.length > 1) kids.push(h('h3', { class: 'c-ach-h' }, src.launcher));
          if (done.length) kids.push(h('h3', { class: 'c-ach-h' }, 'Obtenus (' + done.length + ')'), h('ul', { class: 'c-ach-list', id: 'c-ach-done' }, cut(done).map(x => achItemC(x, true))), rest(done));
          if (todo.length) kids.push(h('h3', { class: 'c-ach-h' }, 'Non obtenus (' + todo.length + ')'), h('ul', { class: 'c-ach-list', id: 'c-ach-todo' }, cut(todo).map(x => achItemC(x, !!C.achTips))), rest(todo));
        }
      }
    }
    if (steamSrc && !noneMark && withAch.some(src => src.launcher === 'Steam') && !loading) {
      kids.push(h('div', { class: 'c-actions' }, h('button', { type: 'button', class: 'btn', id: 'c-btn-ach-refresh', onclick: () => A.loadSteamAchievements(g.id, steamIdx, true) }, 'Actualiser les succès')));
    }
    return h('section', { class: 'c-panel c-panel-wide', id: 'c-panel-ach' }, kids);
  }

  function detailPanels(g) {
    const total = F.gameHours(g);
    const last = F.lastPlayedAt(g);
    const defs = A.userCats();
    const mine = g.userCats || [];
    const panels = [];
    if (window.OmniExtras) panels.push(...window.OmniExtras.consolePanels(g));   // 1.1.3 : mon suivi, compatibilité, actualités
    panels.push(h('section', { class: 'c-panel', id: 'c-panel-cats' }, h('h2', { class: 'display' }, 'Mes catégories'),
      defs.length
        ? h('div', { class: 'c-chips', role: 'group', 'aria-label': 'Mes catégories' }, defs.map(c => {
          const on = mine.includes(c.id);
          return h('button', {
            type: 'button', class: 'c-chip' + (on ? ' on' : ''), id: 'c-ucat-' + c.id, 'data-cat': c.id, 'aria-pressed': on ? 'true' : 'false',
            onclick: () => A.toggleGameCat(g, c.id)
          }, (on ? '✓ ' : '+ ') + c.name);
        }))
        : h('p', { class: 'c-note', id: 'c-cats-none' }, 'Aucune catégorie pour l\'instant. Crée-les depuis le mode bureau (page Collections) : elles apparaîtront ici.')));
    const withHours = g.sources.filter(x => F.sourceHours(x) > 0);
    panels.push(h('section', { class: 'c-panel', id: 'c-panel-time' }, h('h2', { class: 'display' }, 'Temps de jeu'),
      h('div', { class: 'c-bigtime display', id: 'c-bigtime' }, total > 0 ? A.fmtHours(total) : '—'),
      total > 0 && withHours.length ? h('div', { class: 'bar c-bar', role: 'img', 'aria-label': 'Répartition du temps de jeu par launcher' },
        withHours.map(x => h('div', { style: 'width:' + (F.sourceHours(x) / total * 100).toFixed(1) + '%;background:' + A.dotColor(x.launcher) }))) : null,
      h('div', { class: 'c-legend' }, g.sources.map(x => h('span', null, h('span', { class: 'dot', style: 'background:' + A.dotColor(x.launcher) }), x.launcher + ' · ' + (F.sourceHours(x) > 0 ? A.fmtHours(F.sourceHours(x)) : 'jamais joué')))),
      h('p', { class: 'c-note' }, last ? 'Dernière partie : ' + (A.ago(last) || '—') : 'Pas encore joué.')));
    const sg = F.sagaInfo(S.games, g);
    const saga = sg && (sg.collection || g.sagaName) ? sg.name + (sg.collection ? ' (' + sg.position + ' sur ' + sg.of + ')' : '') : '';
    const rows = [['Développeur', (g.developers || []).join(', ')], ['Éditeur', (g.publishers || []).join(', ')], ['Sortie', g.releaseDate || ''],
      ['Genres', (g.genres || []).join(', ')], ['Catégories', F.categoriesOf(g).join(', ')], ['Saga', saga], ['Plateformes', F.launchersOf(g).join(', ')]];
    panels.push(h('section', { class: 'c-panel c-panel-wide', id: 'c-panel-info' }, h('h2', { class: 'display' }, 'Informations'),
      h('dl', { class: 'c-info' }, rows.filter(r => r[1]).map(([k, v]) => h('div', { class: 'c-info-row' }, h('dt', null, k), h('dd', null, v))))));
    return h('div', { class: 'c-panels', id: 'c-panels' }, panels);
  }

  // 1.4.5 (maquette « ConsoleFiche ») : les onglets de la fiche. LT / RT (ou un clic) passe de l'un à l'autre.
  const DETAIL_TABS = [['apercu', 'Aperçu'], ['succes', 'Succès'], ['dlc', 'DLC'], ['captures', 'Captures']];
  function capturesTab(g) {
    const box = h('section', { class: 'c-panel c-panel-wide', id: 'c-panel-shots' }, h('p', { class: 'c-note' }, 'Chargement…'));
    let asked = false;
    box.load = async () => {
      if (asked) return;
      asked = true;
      let r = null;
      try { r = await call('capturesList', 0, g.title); } catch (e) { r = null; }
      const items = (r && r.items) || [];
      clear(box);
      box.appendChild(items.length ? h('div', { class: 'c-shots' }, items.map(c => h('button', {
        type: 'button', class: 'c-shot', 'aria-label': I18N.t('Ouvrir la capture de {g}', { g: c.game }), onclick: () => call('captureOpen', c.id)
      }, c.thumb ? h('img', { src: c.thumb, alt: '', loading: 'lazy' }) : h('span', null, '?'))))
        : h('p', { class: 'c-note' }, 'Aucune capture de ce jeu pour le moment (touche F12 dans Steam, ou la barre de jeu Windows).'));
    };
    return box;
  }

  function detailTab(dir) {
    const bar = $('#c-tabs');
    if (!bar) return false;
    const tabs = Array.from(bar.querySelectorAll('.c-tab'));
    const at = tabs.findIndex(b => b.getAttribute('aria-selected') === 'true');
    const next = tabs[(at + dir + tabs.length) % tabs.length];
    if (!next) return false;
    next.click();
    focusEl(next);
    return true;
  }

  function renderDetail() {
    const main = $('#main');
    const g = S.games.find(x => x.id === S.detailId);
    if (!g) { A.showView('library', { silent: true }); return; }
    setBackdrop(g);
    const choice = A.playChoice(g);
    const storeIdx = g.sources.findIndex(s => A.steamId(s) || !!s.storeUrl);
    const total = F.gameHours(g);
    const sub = [(g.developers || []).join(', '), g.releaseDate, (g.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(' · ');
    const needsInstall = !F.isInstalled(g) && choice && choice.mode === 'install';
    const day = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
    const last = F.lastPlayedAt(g);
    const pad = F.padSupport(g);
    // Pastilles : provenance (Steam Famille), saga, manette
    const badges = [];
    const people = (S.settings && S.settings.steamPeople) || {};
    const ownerId = F.familyOwnerOf(g);
    const ownerName = ownerId ? (people[ownerId] || '') : '';
    if (F.isFamily(g)) badges.push(h('span', { class: 'badge family', id: 'c-badge-family' }, 'Steam Famille' + (ownerName ? ' · ' + ownerName : '')));
    if (F.updateAvailable(g)) badges.push(h('span', { class: 'badge update', id: 'c-badge-update', title: 'Steam attend une mise à jour de ce jeu.' }, 'Mise à jour disponible'));
    // Saga : saisie à la main, ou reconnue toute seule quand elle réunit au moins deux jeux de la bibliothèque (comme sur la fiche du mode bureau).
    const sg = F.sagaInfo(S.games, g);
    const sagaShown = sg && (sg.collection || g.sagaName) ? sg : null;
    if (sagaShown) badges.push(h('span', { class: 'badge saga', id: 'c-badge-saga' }, 'Saga : ' + sagaShown.name + (sagaShown.collection ? ' · ' + sagaShown.position + ' / ' + sagaShown.of : '')));
    badges.push(h('span', { class: 'badge pad ' + (pad || 'unknown'), id: 'c-badge-pad', title: 'Prise en charge de la manette, d\'après la boutique Steam' },
      pad === 'full' ? 'Se joue à la manette' : pad === 'partial' ? 'Manette : prise en charge partielle' : 'Manette : non indiquée'));
    // « Ajouté le » : la date où le jeu est entré dans la bibliothèque du launcher (quand il la donne) ; sinon « — » (pas la date d'import dans Omni).
    const dates = [g.purchasedAt ? 'Acheté le ' + day(g.purchasedAt) : '', 'Ajouté le ' + (day(F.acquiredOf(g)) || '—')].filter(Boolean).join(' · ');
    const fact = (k, v, id, kid, title) => h('div', { class: 'c-fact', id: kid ? 'c-fact-space-box' : null }, h('div', { class: 'k', id: kid || null }, k), h('div', { class: 'v', id, title: title || null }, v));
    const got = g.sources.filter(x => x.achievements && x.achievements.total > 0);
    const achText = got.length ? I18N.t('{n} sur {t}', { n: got.reduce((a, x) => a + (x.achievements.unlocked || 0), 0), t: got.reduce((a, x) => a + x.achievements.total, 0) }) : '';
    const update = A.maintainIndex(g) >= 0 && g.sources[A.maintainIndex(g)].updateAvailable;
    const moreOpen = C.moreOpen === g.id;
    const ach = achPanelC(g);
    const dlcs = A.dlcPanel(g);   // 1.1.3 : DLC possédés ou non
    const shots = capturesTab(g);
    main.appendChild(h('section', { class: 'c-detail' },
      A.coverNode(g, 'c-detail-cover'),
      h('div', { class: 'c-detail-info' },
        h('div', null, h('h1', { class: 'display', id: 'c-game-title', 'data-notr': '' }, g.title), sub ? h('p', { class: 'sub', 'data-notr': '' }, sub) : null),
        h('div', { class: 'c-facts', id: 'c-facts' },
          fact('Temps de jeu', total > 0 ? A.fmtHours(total) : '—', 'c-fact-time'),
          fact('Dernière partie', last ? (A.ago(last) || '—') : 'Jamais', 'c-fact-last'),
          achText ? fact('Succès', achText, 'c-fact-ach') : null,
          // 1.0 : place sur le disque : « Espace requis » (jeu pas installé : ce que demande l'éditeur) ou « Espace utilisé » (jeu installé : la taille réelle du dossier)
          fact(F.isInstalled(g) ? 'Espace utilisé' : 'Espace requis', spaceHit(g) ? spaceHit(g).text : '…', 'c-fact-space', 'c-fact-space-k', spaceHit(g) ? spaceHit(g).title : '')),
        h('div', { class: 'c-actions' },
          choice
            ? h('button', { type: 'button', class: 'btn primary', id: 'c-btn-play', onclick: () => launchChoice(g, choice) }, icon(choice.mode === 'play' ? 'play' : 'down', 30), choice.mode === 'play' ? choice.label : 'Installer via ' + installName(g))
            : h('button', { type: 'button', class: 'btn', id: 'c-btn-play', disabled: true }, 'Lancement non configuré'),
          h('button', {
            type: 'button', class: 'btn' + (g.favorite ? ' soft-on' : ''), id: 'c-btn-fav', 'aria-pressed': g.favorite ? 'true' : 'false',
            title: g.favorite ? 'Dans mes favoris' : 'Ajouter aux favoris', onclick: () => toggleFav(g.id)
          }, icon('star', 24), 'Favori'),
          update ? h('button', { type: 'button', class: 'btn', id: 'c-btn-update', onclick: () => A.startMaintain(g.id, A.maintainIndex(g), 'update') }, 'Mettre à jour') : null,
          h('button', {
            type: 'button', class: 'btn', id: 'c-btn-more', 'aria-expanded': moreOpen ? 'true' : 'false',
            onclick: (e) => {
              const list = $('#c-more');
              C.moreOpen = list.hidden ? g.id : '';
              list.hidden = !list.hidden;
              e.currentTarget.setAttribute('aria-expanded', list.hidden ? 'false' : 'true');
              if (!list.hidden) focusEl(list.querySelector('.btn'));
              else focusEl(e.currentTarget);
            }
          }, icon('dots', 30), 'Plus')),
        h('div', { class: 'c-actions c-more', id: 'c-more', hidden: !moreOpen },
          storeIdx >= 0 ? h('button', { type: 'button', class: 'btn', id: 'c-btn-store', onclick: () => A.openStorePage(g, storeIdx) }, 'Page boutique') : null,
          // 1.1.3 : jeu installé par Omni : vérification des fichiers.
          A.maintainIndex(g) >= 0 ? h('button', { type: 'button', class: 'btn', id: 'c-btn-verify', onclick: () => A.startMaintain(g.id, A.maintainIndex(g), 'repair') }, 'Vérifier les fichiers') : null,
          A.cloudIndex(g) >= 0 ? h('button', { type: 'button', class: 'btn', id: 'c-btn-cloud', onclick: () => A.cloudSaveDialog(g, A.cloudIndex(g)) }, 'Sauvegarde en ligne') : null,   // 2.1.5
          h('button', { type: 'button', class: 'btn', id: 'c-btn-back', onclick: () => A.showView(fromView()) }, 'Retour')),
        needsInstall ? h('div', { class: 'h-note', id: 'c-install-note' }, 'L\'installation se fait dans le launcher officiel (' + installName(g) + ') et demande la souris.') : null,
        h('div', { class: 'c-tabs', id: 'c-tabs', role: 'tablist', 'aria-label': 'Rubriques de la fiche' }),
        h('p', { class: 'c-desc', id: 'c-desc', 'data-notr': g.description ? '' : null }, g.description || 'Pas de description pour l\'instant.'))));
    const panes = {
      apercu: h('div', { class: 'c-pane-tab' },
        h('div', { class: 'c-src' }, g.sources.map(s => h('span', { class: 'badge' }, h('span', { class: 'dot', style: 'background:' + A.dotColor(s.launcher) }),
          h('span', null, s.launcher + (F.sourceHours(s) > 0 ? ' · ' + A.fmtHours(F.sourceHours(s)) : '') + (s.installed ? (s.installedManual ? ' · installé (indiqué à la main)' : ' · installé') : '')))).concat(badges)),
        dates ? h('div', { class: 'c-dates', id: 'c-dates' }, dates) : null,
        detailPanels(g)),
      succes: ach ? h('div', { class: 'c-pane-tab' }, ach) : null,
      dlc: dlcs ? h('div', { class: 'c-pane-tab' }, dlcs) : null,
      captures: h('div', { class: 'c-pane-tab' }, shots)
    };
    const tabs = DETAIL_TABS.filter(([id]) => panes[id]);
    if (!C.gameTab || C.gameTab.id !== g.id || !panes[C.gameTab.tab]) C.gameTab = { id: g.id, tab: 'apercu' };
    const paintTab = () => {
      for (const [id] of tabs) panes[id].hidden = id !== C.gameTab.tab;
      $('#c-desc').hidden = C.gameTab.tab !== 'apercu';
      $('#c-tabs').querySelectorAll('.c-tab').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === C.gameTab.tab ? 'true' : 'false'));
      if (C.gameTab.tab === 'captures') shots.load();
    };
    for (const [id, label] of tabs) $('#c-tabs').appendChild(h('button', { type: 'button', class: 'c-tab', role: 'tab', id: 'c-tab-' + id, 'data-tab': id, onclick: () => { C.gameTab.tab = id; paintTab(); } }, label));
    for (const [id] of tabs) main.appendChild(panes[id]);
    paintTab();
    loadSpaceFact(g);
  }

  // 1.0 : « Espace requis / utilisé » de la fiche. Le programme calcule la taille à la demande (et la garde 10 minutes) : l'écran ne bloque pas, « … » s'affiche d'abord.
  // La réponse est aussi gardée ici (10 minutes ; 30 secondes quand elle est « Non indiqué ») : si la fiche est redessinée, la valeur ne repasse pas par « … ».
  const SPACE = new Map();
  const spaceKey = (g) => g.id + '|' + (F.isInstalled(g) ? 'u' : 'r');
  function spaceHit(g) {
    const hit = SPACE.get(spaceKey(g));
    return hit && Date.now() - hit.at < hit.ttl ? hit : null;
  }
  async function loadSpaceFact(g) {
    const id = g.id, installed = F.isInstalled(g);
    const show = (hit) => {
      if (S.detailId !== id || S.view !== 'game') return;
      const el = $('#c-fact-space');
      if (el) { el.textContent = hit.text; el.title = hit.title || ''; }
    };
    const known = spaceHit(g);
    if (known) { show(known); return; }
    let r = null;
    try { r = installed ? await call('installSize', id) : await call('requiredSpace', id, A.needSourceIndex(g)); } catch (e) { r = null; }
    const bytes = r && r.ok && !r.none ? Number(r.bytes) : 0;
    const hit = bytes > 0
      ? { at: Date.now(), ttl: 600000, text: (installed && r.partial ? '≥\u00A0' : '') + A.fmtDisk(bytes), title: installed ? (r.partial ? 'Dossier très gros : le calcul s\'est arrêté avant la fin, la taille réelle est plus grande.' : 'Taille du dossier du jeu sur le disque.') : 'Place demandée par l\'éditeur pour installer le jeu.' }
      : { at: Date.now(), ttl: 30000, text: 'Non indiqué', title: installed ? 'Le dossier du jeu n\'est pas connu : la taille ne peut pas être calculée.' : 'L\'éditeur n\'indique pas la place nécessaire, ou elle est introuvable pour le moment.' };
    SPACE.set(spaceKey(g), hit);
    if (SPACE.size > 200) SPACE.delete(SPACE.keys().next().value);
    show(hit);
  }

  // ---------- Menu du bas, le « centre de contrôle » (touche Menu / Start de la manette, M ou C au clavier, Échap ou Retour sur l'accueil) ----------
  // 0.40 : remplace l'ancien « Menu » en feuille (même style que le prototype console V2). Une carte d'information qui suit l'icône choisie, au-dessus
  // d'une barre arrondie d'icônes rondes : Accueil, Bibliothèque, Collections, Favoris, À quoi jouer ?, Social, Boutique, Options · Activité, Manette,
  // Son · Arrêt (une liste : éteindre, redémarrer, redémarrer en mode console, quitter le mode console, quitter Omni).
  // Il garde l'identifiant #c-guide et les fonctions guideOpen / closeGuide : le reste du mode console (focus, manette, boutiques cachées dessous) les utilise.

  const FULL_VIEWS = ['shops', 'social', 'instant', 'discord'];   // pages web : en mode console, elles prennent tout l'écran avec une barre « Retour »
  const powerMenuEl = () => $('#cc-power-menu');
  const powerMenuOpen = () => { const m = powerMenuEl(); return !!m && !m.hidden; };

  function closePowerMenu(refocus) {
    const m = powerMenuEl();
    if (!m || m.hidden) return;
    m.hidden = true;
    const fold = m.closest('.sg-fold');
    if (fold) fold.remove();   // menu Xbox : la liste « Arrêter » se referme entièrement
    const b = $('#cc-power');
    if (b) b.setAttribute('aria-expanded', 'false');
    paintHints();
    if (refocus && b) focusEl(b);
  }

  function openPowerMenu() {
    const m = powerMenuEl();
    if (!m) return;
    if (!m.hidden) { closePowerMenu(true); return; }
    m.hidden = false;
    const b = $('#cc-power');
    if (b) b.setAttribute('aria-expanded', 'true');
    paintHints();
    requestAnimationFrame(() => focusEl($('#g-pow-shutdown')));
  }

  // 1.0 : volume des sons (0 à 100, par pas de 5) ; « 0 » = muet. La barre de volume du Centre de contrôle et l'aide du bas s'en servent.
  const VOL_STEP = 5;
  function volNow() { const v = Number(S.settings && S.settings.consoleVolume); return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 55; }

  function openGuide() {
    if (guideOpen() || !S.console) return;
    C.guideFrom = document.activeElement;
    const rows0 = A.dlActiveRows ? A.dlActiveRows() : [];   // téléchargements d'Omni et du client Steam (menu Xbox)
    const dl = rows0.find(i => i.state === 'running') || rows0[0] || null;
    const dlPct = dl && typeof dl.percent === 'number' ? Math.round(dl.percent) : null;
    const volumeNow = () => A.volText(volNow());
    // Icônes de la manette : aperçu des 4 boutons + un bouton qui change de famille (Auto → Xbox → PlayStation → Nintendo).
    const glyphRow = () => {
      if (!GL) return null;
      const row = h('div', { class: 'g-glyphs', id: 'g-glyphs' });
      const paint = () => {
        clear(row);
        const was = C.device; C.device = 'pad';   // l'aperçu montre toujours les boutons de la manette (dessinés comme dans l'aide du bas)
        for (const k of ['ok', 'back', 'x', 'y']) row.appendChild(keyChip(k));
        C.device = was;
        row.appendChild(h('button', {
          type: 'button', class: 'btn small', id: 'g-glyph-cycle',
          onclick: async () => {
            const v = GL.next(glyphChoice());
            S.settings.consoleGlyphs = v;
            await call('saveSettings', { consoleGlyphs: v });
            paint();
            C.hintSig = ''; paintHints();
            const b = $('#g-glyph-cycle'); if (b) b.focus({ preventScroll: true });
          }
        }, 'Icônes : ' + GL.describe(glyphChoice(), glyphPadId())));
      };
      row._paint = paint;
      paint();
      return row;
    };
    // 1.0 : la carte « Son » montre directement une barre de volume (plus de fenêtre) : un bouton rond pour couper / rétablir le son, un curseur en dégradé et la valeur.
    // Souris : glisser ou molette ; clavier : flèches gauche / droite ; manette : croix, stick gauche ou LB / RB (par 5) ; touche « Détails » (X) : couper / rétablir.
    // Le volume est pris en compte tout de suite (petit son de déplacement), l'enregistrement attend un quart de seconde après le dernier mouvement.
    const volumeBar = () => {
      const mute = h('button', { type: 'button', class: 'cc-mute', id: 'cc-mute', onclick: () => ccApi.toggleMute() });
      const input = h('input', { type: 'range', id: 'cc-vol-range', class: 'cc-vol-range', min: '0', max: '100', step: String(VOL_STEP), value: String(volNow()), 'aria-label': 'Volume des sons' });
      const out = h('output', { class: 'cc-vol-out', id: 'cc-vol-out', for: 'cc-vol-range' });
      const bar = h('div', { class: 'cc-vol', id: 'cc-vol' }, mute, h('div', { class: 'cc-vol-track' }, input), out);
      input.addEventListener('input', () => ccApi.setVol(Number(input.value), true));
      bar.addEventListener('wheel', (e) => { e.preventDefault(); ccApi.stepVol(e.deltaY < 0 ? 1 : -1); }, { passive: false });
      input.addEventListener('pointerdown', () => bar.classList.add('is-dragging'));
      const endDrag = () => bar.classList.remove('is-dragging');
      input.addEventListener('pointerup', endDrag);
      input.addEventListener('pointercancel', endDrag);
      input.addEventListener('blur', endDrag);
      const wrap = h('div', { class: 'cc-lines' }, bar, h('div', { class: 'status-line cc-vol-hint' }, 'Gauche / droite règlent le volume ; tout à gauche, il n\'y a plus aucun son.'));
      requestAnimationFrame(() => ccApi.paintVol());
      return wrap;
    };
    // Tout ce que la barre sait faire, accessible aussi depuis les touches du menu (LB / RB, X) : voir C.ccApi.
    const ccApi = {
      paintVol() {
        const v = volNow(), muted = v <= 0;
        const input = $('#cc-vol-range'), out = $('#cc-vol-out'), mute = $('#cc-mute'), bar = $('#cc-vol');
        if (input) { input.value = String(v); input.style.setProperty('--p', v + '%'); input.setAttribute('aria-valuetext', muted ? 'Muet' : v + ' %'); }
        if (out) out.textContent = muted ? 'Muet' : v + ' %';
        if (bar) bar.classList.toggle('is-muted', muted);
        if (mute) {
          mute.classList.toggle('is-muted', muted);
          const label = muted ? 'Rétablir le son' : 'Couper le son';
          mute.title = label; mute.setAttribute('aria-label', label); mute.setAttribute('aria-pressed', muted ? 'true' : 'false');
          clear(mute); mute.appendChild(icon(muted ? 'mute' : 'volume', 30));
        }
        const svg = $('#cc-sound svg');
        if (svg) svg.replaceWith(icon(muted ? 'mute' : 'volume', 34));
      },
      setVol(v, user) {
        const was = volNow();
        const n = Math.min(100, Math.max(0, Math.round(Number(v) / VOL_STEP) * VOL_STEP));
        S.settings.consoleVolume = n;
        if (n > 0) C.volBefore = n;
        ccApi.paintVol();
        clearTimeout(ccApi.timer);
        ccApi.timer = setTimeout(() => call('saveSettings', { consoleVolume: n }), 250);
        if (n > 0 && user !== false && n !== was) Snd.play('move');   // le son d'aperçu est joué au volume choisi
        if ((was <= 0) !== (n <= 0)) { C.hintSig = ''; paintHints(); }   // l'aide du bas dit « Couper » ou « Rétablir »
      },
      stepVol(dir) { ccApi.setVol(volNow() + dir * VOL_STEP, true); },
      // Couper : on retient le volume d'avant ; rétablir : on le remet (50 % si on ne l'a pas).
      toggleMute() {
        const v = volNow();
        if (v > 0) { C.volBefore = v; ccApi.setVol(0, false); }
        else { ccApi.setVol(C.volBefore > 0 ? C.volBefore : 50, false); Snd.play('ok'); }
      },
      timer: 0
    };
    C.ccApi = ccApi;
    const go = fn => () => { closeGuide(true); fn(); };
    // Éteindre et redémarrer : toujours après une confirmation (fenêtre à deux cartes, askPowerMode) ; quitter : confirmation de « leave ».
    const power = [
      ['shutdown', 'Éteindre le système', 'power', () => askPowerMode('shutdown'), true],
      ['restart', 'Redémarrer le système', 'restart', () => askPowerMode('restart'), true],
      ['guide-desktop', 'Quitter le mode console', 'exit', () => leave({ title: 'Quitter le mode console ?', text: 'Le jeu reste ouvert : seul l\'affichage d\'Omni change.', label: 'Quitter le mode console', confirm: false, run: () => { closeGuide(true); A.setConsole(false); } }), false],
      ['quit', 'Quitter Omni', 'power', () => leave({ title: 'Quitter Omni ?', text: 'L\'application se ferme. Le jeu en cours, lui, reste ouvert.', label: 'Quitter', confirm: true, run: () => call('quitApp') }), true]
    ];

    // id, nom, icône, phrase sous le nom, action, (corps de la carte), (pastille bleue), (en rouge)
    const favCount = () => S.games.filter(g => g.favorite).length;
    const nav = [
      ['home', 'Accueil', 'home', () => 'Tes jeux installés, les derniers joués en premier.', go(() => goHome())],
      ['library', 'Bibliothèque', 'grid', () => plural(S.games.length, 'jeu', 'jeux') + ' de tous tes launchers.', go(() => A.showView('library'))],
      ['fav', 'Favoris', 'star', () => favCount() ? plural(favCount(), 'favori', 'favoris') + '.' : 'Aucun favori pour l\'instant.', go(() => goHome('fav'))],
      ['media', 'Multimédia', 'tv', () => 'Tes plateformes, et le mini lecteur pendant un jeu.', go(() => A.showView('media')), () => (window.OmniMedia ? h('div', { class: 'g-player' }, window.OmniMedia.miniPlayer()) : null)],   // 1.3.5
      ['what', 'À quoi jouer ?', 'dice', () => 'Quelques questions, puis une à trois idées de jeux.', go(() => A.openWhat())],
      ['social', 'Social', 'users', () => 'Discord, Element et le chat Steam, sur tout l\'écran (souris et clavier).', go(() => A.showView('social'))],
      ['shops', 'Boutique', 'shop', () => 'Steam, Epic, GOG, Instant Gaming… sur tout l\'écran (souris et clavier).', go(() => A.showView('shops'))],
      ['foryou', 'Pour toi', 'gift', () => 'Jeux offerts, liste de souhaits, statistiques et notifications.', go(() => A.showView('foryou'))],   // 1.1.4 (demandé)
      ['downloads', 'Téléchargements', 'down', () => 'Les jeux en cours de téléchargement et ceux qui viennent de finir.', go(() => A.showView('downloads'))]   // 1.0.2 (demandé)
    ];
    // 0.40.3 : « Changer d'écran » : seulement quand 2 écrans ou plus sont branchés (la liste est relue à chaque ouverture du menu pour la fois suivante).
    // 1.1.2 (demandé) : les écrans sont montrés directement dans la carte, avec l'option « Écran principal ».
    const scr = (C.screens && C.screens.list) || [];
    const scrSub = () => { const here = ((C.screens && C.screens.list) || []).find(x => x.here); return here ? 'Omni est sur : ' + here.name + ' · ' + SC.modeText(here) + '.' : 'Choisis l\'écran où afficher Omni.'; };
    const screenTool = ['screen', 'Changer d\'écran', 'monitor', scrSub, null, () => screenPanel()];
    refreshScreens();
    const tools = [
      ['pad', 'Manette', 'pad', () => padText(), null, () => glyphRow()],
      ['sound', 'Son', 'volume', () => 'Volume des sons : ' + volumeNow() + '.', null, () => volumeBar()]
    ].concat(scr.length >= 2 ? [screenTool] : [], [
      ['settings', 'Options', 'cog', () => 'Connexion, système, sauvegardes et affichage.', go(() => openSettings())]
    ]);
    const powerItem = ['power', 'Arrêt', 'power', () => 'Éteindre, redémarrer ou quitter.', openPowerMenu, () => h('div', { class: 'cc-lines' }, h('div', null, 'Appuie sur ' + keyName('ok') + ' pour ouvrir la liste : tout demande une confirmation avant d\'agir.')), false, true];
    const all = nav.concat(tools, [powerItem]);
    const byId = {};
    for (const it of all) byId[it[0]] = it;

    // 1.4.5 (maquette) : style Xbox : le même menu, rangé dans un panneau à gauche avec quatre onglets (voir openSideGuide).
    if (xboxStyle()) { openSideGuide({ byId, power, volumeBar, glyphRow, scr, volumeNow, padText, dl, dlPct, go }); return; }

    // 1.4.6 (maquette « ConsoleMenu », demandé) : des boutons ronds, le nom sous celui qui est choisi, des pastilles à chiffre, et au-dessus une carte
    // qui montre l'information du bouton (avancement d'un téléchargement, volume…).
    const card = h('div', { class: 'cc-card', id: 'cc-card', 'aria-live': 'polite' });
    let news = null;   // notifications, lues une fois à l'ouverture
    const newsTitle = () => (!news ? 'Tes nouvelles' : news.unread ? plural(news.unread, 'nouvelle notification', 'nouvelles notifications') : 'Rien de nouveau');
    const newsSub = () => { const n = news && (news.list || [])[0]; return n ? I18N.tr(n.title).replace('{}', () => n.name) : 'Jeux offerts, liste de souhaits, statistiques et notifications.'; };
    const actives = () => (A.dlActiveRows ? A.dlActiveRows() : []);
    const dlInfo = () => {
      const list = actives();
      const it = list.find(i => i.state === 'running') || list[0];
      if (!it) return { title: 'Aucun téléchargement', sub: 'Les jeux qui se téléchargent et ceux qui viennent de finir.' };
      const pct = typeof it.percent === 'number' ? Math.round(it.percent) : null;
      const rest = it.state === 'paused' ? 'En pause' : it.state === 'waiting' ? 'En attente' : it.etaSeconds > 0 ? I18N.t('reste {eta}', { eta: A.fmtEta(it.etaSeconds) }) : 'Téléchargement en cours';
      return { title: it.title, data: true, value: pct === null ? null : pct + ' %', pct, sub: rest.charAt(0).toUpperCase() + rest.slice(1) + (list.length > 1 ? ' · ' + plural(list.length - 1, 'autre en attente', 'autres en attente') : '') };
    };
    // 1.4.11 (demandé) : « PS5 » ou « Xbox » à la place des couleurs (elles restent dans Options > Apparence). Le menu change de forme : il se ferme.
    const styleRow = () => h('div', { class: 'cc-themes' }, h('div', { class: 'theme-group', role: 'group', 'aria-label': 'Style de la console' },
      CS.STYLES.map(({ id, label }) => h('button', {
        type: 'button', class: 'theme-btn', id: 'cc-style-' + id, 'aria-pressed': (xboxStyle() ? 'xbox' : 'ps5') === id ? 'true' : 'false',
        onclick: () => { if (id === 'ps5') { focusEl($('#cc-style')); return; } closeGuide(true); A.setConsoleStyle(id); }
      }, h('span', { class: 'theme-label' }, label)))));
    const info = {
      home: () => ({ title: plural(S.games.filter(g => F.isInstalled(g)).length, 'jeu installé', 'jeux installés'), sub: byId.home[3]() }),
      foryou: () => ({ title: newsTitle(), sub: newsSub() }),
      social: () => ({ title: 'Discord, Element et Steam', sub: byId.social[3]() }),
      shops: () => ({ title: 'Steam, Epic, GOG…', sub: byId.shops[3]() }),
      what: () => ({ title: 'Une idée de jeu ?', sub: byId.what[3]() }),
      media: () => ({ title: 'Tes plateformes', sub: byId.media[3](), body: byId.media[5]() }),
      sync: () => ({ title: plural(S.games.length, 'jeu', 'jeux'), sub: S.busy === 'sync' ? 'Synchronisation en cours…' : S.busy === 'enrich' ? 'Récupération des infos des jeux…' : 'Relit tes launchers : jeux installés et nouveaux jeux.' }),
      downloads: dlInfo,
      sound: () => ({ title: 'Volume des sons', body: volumeBar() }),
      pad: () => ({ title: glyphPadId() ? PF.shortName(glyphPadId()) : 'Aucune manette', data: !!glyphPadId(), sub: padText(), body: glyphRow() }),
      screen: () => ({ title: 'Écran d\'Omni', sub: scrSub(), body: screenPanel() }),
      style: () => ({ title: 'Style de la console', sub: null, body: styleRow() }),
      settings: () => ({ title: 'Connexion, système, options', sub: byId.settings[3]() }),
      'guide-desktop': () => ({ title: 'Passer en mode bureau', sub: 'Le jeu reste ouvert : seul l\'affichage d\'Omni change.' }),
      power: () => ({ title: 'Éteindre, redémarrer ou quitter', sub: 'Appuie sur ' + keyName('ok') + ' pour ouvrir la liste : tout demande une confirmation.' })
    };
    // 2.0.2 : le mini lecteur se rouvre en grand depuis le menu. 2.1.1 (demandé) : « Lecteur » n'apparaît que lorsque quelque chose est lu.
    const P = window.OmniPlayer;
    const playing = P && P.isMini() ? P.title() : '';
    if (playing) info.player = () => ({ title: playing, data: true, sub: 'Revenir au grand lecteur.' });
    const playerItem = ['player', 'Lecteur', 'play', () => { closeGuide(true); P.reopen(); }];
    // [id, nom, icône, action]
    const items2 = [
      ['home', 'Accueil', 'home', byId.home[4]],
      ['foryou', 'Notifications', 'bell', byId.foryou[4]],
      ['social', 'Social', 'users', byId.social[4]],   // 1.4.16 (demandé) : « Amis » devient « Social »
      ['shops', 'Boutiques', 'shop', byId.shops[4]],
      ['what', 'À quoi jouer ?', 'dice', byId.what[4]],
      ['media', 'Multimédia', 'tv', byId.media[4]],
      ['sync', 'Synchroniser', 'sync', go(() => A.doSync())],
      ['downloads', 'Téléchargements', 'down', byId.downloads[4]],
      ['sound', 'Son', 'volume', null],
      ['pad', 'Manette', 'pad', null]
    ].concat(byId.screen ? [['screen', 'Changer d\'écran', 'monitor', null]] : [], [
      ['style', 'Style', 'layers', () => focusEl(card.querySelector('.theme-btn[aria-pressed="true"]'))],
      ['settings', 'Options', 'cog', byId.settings[4]],
      ['guide-desktop', 'Mode bureau', 'monitor', power.find(x => x[0] === 'guide-desktop')[3]],
      ['power', 'Arrêt', 'power', openPowerMenu]
    ]);
    if (playing) items2.unshift(playerItem);
    const names = {};
    for (const it of items2) names[it[0]] = it[1];

    function paintCard(id) {
      if (!info[id]) return;
      C.ccSel = id;
      C.ccPaint = paintCard;
      const d = info[id]();
      clear(card);
      card.appendChild(h('div', { class: 'cc-kicker' }, names[id]));
      card.appendChild(h('div', { class: 'cc-line' },
        h('div', { class: 'cc-title display', 'data-notr': d.data ? '' : null }, d.title),
        d.value ? h('div', { class: 'cc-val' }, d.value) : null));
      if (typeof d.pct === 'number') card.appendChild(h('div', { class: 'cc-progress' }, h('div', { style: 'width:' + Math.max(0, Math.min(100, d.pct)) + '%' })));
      if (d.sub) card.appendChild(h('div', { class: 'cc-sub' }, d.sub));
      if (d.body) card.appendChild(h('div', { class: 'cc-body' }, d.body));
      paintHints();   // l'aide du bas dépend de la carte affichée (carte « Son » : volume, couper le son)
    }

    const badge = n => (n ? String(Math.min(99, n)) : '');
    const mk = (it) => {
      const id = it[0];
      const cur = id === 'home' ? S.view === 'home' : id === 'media' ? S.view === 'media' || S.view === 'radio' : id === 'social' ? S.view === 'social' : id === 'shops' ? S.view === 'shops'
        : id === 'downloads' ? S.view === 'downloads' : id === 'foryou' ? S.view === 'foryou' : id === 'settings' ? SETTINGS_VIEWS.includes(S.view) : false;
      const count = id === 'downloads' ? actives().length : 0;
      return h('button', {
        type: 'button', class: 'cc-btn' + (id === 'power' ? ' danger' : ''), id: 'cc-' + id, 'data-cc': id, 'aria-label': it[1], 'data-exit': id === 'guide-desktop' ? '1' : null,
        'aria-current': cur ? 'page' : null, 'aria-haspopup': id === 'power' ? 'menu' : null, 'aria-expanded': id === 'power' ? 'false' : null,
        onfocus: () => paintCard(id),
        onclick: () => { if (it[3]) { if (C.ccSel !== id) paintCard(id); it[3](); } else paintCard(id); }
      }, icon(it[2], 34),
        id === 'foryou' || id === 'downloads' ? h('span', { class: 'cc-badge', hidden: !count }, badge(count)) : null,
        h('span', { class: 'cc-lab', 'aria-hidden': 'true' }, it[1]));
    };
    const menu = h('div', { class: 'cc-menu', id: 'cc-power-menu', role: 'menu', 'aria-label': 'Arrêt', hidden: true },
      power.map(([id, label, ic, fn, danger]) =>
        h('button', { type: 'button', role: 'menuitem', class: 'cc-pow' + (danger ? ' danger' : ''), id: id === 'guide-desktop' ? 'c-guide-desktop' : id === 'quit' ? 'c-quit' : 'g-pow-' + id,
          'data-exit': (id === 'guide-desktop' || id === 'quit') ? '1' : null, onclick: fn }, icon(ic, 26), h('span', null, label))));
    const dock = h('div', { class: 'cc-dock', id: 'cc-dock', role: 'toolbar', 'aria-label': 'Centre de contrôle' }, items2.map(mk));
    const root = h('div', { id: 'c-guide' }, h('div', { class: 'g-scrim', onclick: () => closeGuide() }),
      h('div', { class: 'cc-stack', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Centre de contrôle' }, card, dock, menu));
    document.body.appendChild(root);
    A.updateShopVisibility();   // sur une page de boutique, la vue native passerait devant le menu : on la retire le temps qu'il est ouvert
    paintHints();
    call('extrasNotifs').then(r => {
      if (!r || !document.body.contains(root)) return;
      news = r;
      const b = dock.querySelector('#cc-foryou .cc-badge');
      if (b) { b.textContent = badge(r.unread); b.hidden = !r.unread; }
      if (C.ccSel === 'foryou') paintCard('foryou');
    }).catch(() => {});
    const start = S.view === 'media' || S.view === 'radio' ? 'media' : S.view === 'social' ? 'social' : S.view === 'shops' ? 'shops' : S.view === 'downloads' ? 'downloads' : S.view === 'foryou' ? 'foryou' : S.view === 'what' ? 'what' : SETTINGS_VIEWS.includes(S.view) ? 'settings' : 'home';
    requestAnimationFrame(() => {
      const d = $('#cc-dock'), st = $('.cc-stack');
      if (d && st) st.style.setProperty('--cc-dock-h', d.offsetHeight + 'px');   // la liste « Arrêt » s'ouvre juste au-dessus de la barre, même si elle passe sur deux lignes
      focusEl($('#cc-' + start));
    });
  }

  // ---------- 1.4.5 (maquette) : le menu « Xbox » : un panneau à gauche, onglets Menu · Amis · Alertes · Options (LB / RB) ----------
  const SIDE_TABS = [['menu', 'Menu', 'home'], ['friends', 'Social', 'users'], ['alerts', 'Alertes', 'bell'], ['options', 'Options', 'cog']];
  function openSideGuide(env) {
    const { byId, power, volumeBar, glyphRow, scr, volumeNow, padText, dl, dlPct, go } = env;
    const rows = h('div', { class: 'sg-body', id: 'sg-body' });
    const row = (id, label, ic, run, value, extra) => h('button', { type: 'button', class: 'sg-row', id: 'cc-' + id, 'data-cc': id, onclick: run },
      icon(ic, 30), h('span', { class: 'sg-label' }, label), value !== undefined && value !== null && value !== '' ? h('span', { class: 'sg-value' }, value) : null, extra || null);
    // « Son », « Manette » et « Écran » s'ouvrent sous leur ligne (A), « Arrêter » déroule la même liste que le menu PS5.
    const fold = (btnId, make) => {
      const btn = $('#' + btnId);
      if (!btn) return;
      const open = btn.nextElementSibling && btn.nextElementSibling.classList.contains('sg-fold');
      for (const f of rows.querySelectorAll('.sg-fold')) f.remove();
      for (const b of rows.querySelectorAll('[aria-expanded]')) b.setAttribute('aria-expanded', 'false');
      if (open) return;
      const box = h('div', { class: 'sg-fold' }, make());
      btn.after(box);
      btn.setAttribute('aria-expanded', 'true');
      const first = box.querySelector('input, button');
      if (first) focusEl(first);
      paintHints();
    };
    const powerList = () => h('div', { class: 'sg-power', id: 'cc-power-menu', role: 'menu', 'aria-label': 'Arrêter' },
      power.map(([id, label, ic, fn, danger]) => h('button', { type: 'button', role: 'menuitem', class: 'sg-row sg-pow' + (danger ? ' danger' : ''),
        id: id === 'guide-desktop' ? 'c-guide-desktop' : id === 'quit' ? 'c-quit' : 'g-pow-' + id, 'data-exit': (id === 'guide-desktop' || id === 'quit') ? '1' : null, onclick: fn },
        icon(ic, 26), h('span', { class: 'sg-label' }, label))));
    const bar = () => h('span', { class: 'sg-progress' }, h('span', { style: 'width:' + Math.max(0, Math.min(100, dlPct || 0)) + '%' }));
    const screenItem = scr.length >= 2 ? byId.screen : null;
    const tabs = {
      menu: () => [
        // 2.0.2 : le mini lecteur se rouvre en grand depuis le menu. 2.1.1 (demandé) : seulement lorsque quelque chose est lu.
        window.OmniPlayer && window.OmniPlayer.isMini() ? row('player', 'Lecteur', 'play', () => { closeGuide(true); window.OmniPlayer.reopen(); }, h('span', { 'data-notr': '' }, window.OmniPlayer.title() || window.OmniPlayer.lastName())) : null,
        row('home', 'Accueil', 'home', byId.home[4]),
        row('library', 'Mes jeux', 'grid', byId.library[4], String(S.games.length)),
        row('downloads', 'Téléchargements', 'down', byId.downloads[4], dl ? h('span', { 'data-notr': '' }, dl.title + (dlPct !== null ? ' · ' + dlPct + ' %' : '')) : null, dl && dlPct !== null ? bar() : null),
        row('shops', 'Boutiques', 'shop', byId.shops[4]),
        row('roue', 'Roue des choix', 'dice', go(() => A.showView('roue'))),
        row('what', 'À quoi jouer ?', 'search', byId.what[4]),
        row('sound', 'Son', 'volume', () => fold('cc-sound', volumeBar), volumeNow()),
        row('pad', 'Manette', 'pad', () => fold('cc-pad', () => h('div', { class: 'cc-lines' }, h('div', null, padText()), glyphRow())), C.device === 'pad' && C.padId ? 'Connectée' : null),
        screenItem ? row('screen', 'Changer d\'écran', 'monitor', () => fold('cc-screen', screenItem[5])) : null,
        row('guide-desktop', 'Mode bureau', 'monitor', power.find(p => p[0] === 'guide-desktop')[3]),
        row('power', 'Arrêter', 'power', () => fold('cc-power', powerList))
      ],
      friends: () => {
        const box = h('div', { class: 'sg-friends', id: 'sg-friends' });
        if (window.OmniExtras) window.OmniExtras.friendsColumn(box);
        return [row('social', 'Discord, Element et chat Steam', 'users', byId.social[4]), box];
      },
      alerts: () => {
        const box = h('div', { class: 'fy-body sg-alerts', id: 'sg-alerts' });
        if (window.OmniExtras) window.OmniExtras.renderSection('notifs', box);
        return [row('foryou', 'Jeux offerts, souhaits et statistiques', 'gift', byId.foryou[4]), box];
      },
      options: () => [
        row('settings', 'Toutes les options', 'cog', byId.settings[4]),
        row('style', 'Style de la console', 'layers', () => { closeGuide(true); A.openStylePick(); }, 'Mosaïque'),
        row('fav', 'Favoris', 'star', byId.fav[4])
      ]
    };
    const tabBar = h('div', { class: 'sg-tabs', role: 'tablist' });
    const show = (id, focus) => {
      C.sideTab = id;
      for (const b of tabBar.children) if (b.dataset && b.dataset.tab) b.setAttribute('aria-selected', b.dataset.tab === id ? 'true' : 'false');
      clear(rows);
      for (const el of tabs[id]()) if (el) rows.appendChild(el);
      if (focus) focusEl(rows.querySelector('.sg-row'));
      paintHints();
    };
    const shoulder = (k) => h('span', { class: 'sg-shoulder', 'aria-hidden': 'true' }, keyChip(k));
    tabBar.appendChild(shoulder('lb'));
    for (const [id, label, ic] of SIDE_TABS) tabBar.appendChild(h('button', { type: 'button', role: 'tab', class: 'sg-tab', id: 'sg-tab-' + id, 'data-tab': id, onclick: () => show(id, false) }, icon(ic, 30), h('span', null, label)));
    tabBar.appendChild(shoulder('rb'));
    C.sideStep = (delta) => {
      const i = SIDE_TABS.findIndex(t => t[0] === C.sideTab);
      show(SIDE_TABS[(i + delta + SIDE_TABS.length) % SIDE_TABS.length][0], true);
    };
    const clock = h('span', { class: 'sg-clock' }, new Date().toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' }));
    const root = h('div', { id: 'c-guide', class: 'sg' }, h('div', { class: 'g-scrim', onclick: () => closeGuide() }),
      h('div', { class: 'sg-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Menu' },
        h('div', { class: 'sg-head' }, logoMark(52), h('span', { class: 'sg-name' }, 'Omni'), clock),
        tabBar, rows,
        // des <span> (et non des boutons) : la croix ne doit pas descendre dessus ; la souris peut cliquer
        h('div', { class: 'sg-foot', id: 'sg-foot' }, h('span', { class: 'sg-hint', onmousedown: e => e.preventDefault(), onclick: () => act('ok') }, keyChip('ok'), h('span', null, 'Ouvrir')),
          h('span', { class: 'sg-hint', onmousedown: e => e.preventDefault(), onclick: () => closeGuide() }, keyChip('back'), h('span', null, 'Fermer')))));
    document.body.appendChild(root);
    A.updateShopVisibility();
    show('menu', false);
    const start = S.view === 'library' ? 'library' : S.view === 'downloads' ? 'downloads' : S.view === 'shops' ? 'shops' : S.view === 'roue' ? 'roue' : S.view === 'what' ? 'what' : 'home';
    requestAnimationFrame(() => focusEl($('#cc-' + start)));
  }

  async function runPower(kind, startMode) {
    toast('Un instant…');
    const r = await call('powerAction', kind, startMode || '');
    if (!r || !r.ok) toast((r && r.message) || 'La commande n\'a pas pu être lancée.', true);
  }

  // ---------- 0.40.3 : Changer d'écran ----------
  const SC = window.OmniScreens;   // shared/screens.js : texte « 2560×1440 · 144 Hz » (même calcul que core/screens.js)

  // Liste des écrans branchés (nom, résolution, fréquence, « Principal », « Intégré », « Ici »), relue en arrière-plan.
  async function refreshScreens() {
    try {
      const r = await call('listScreens');
      if (r && r.ok) C.screens = { list: r.screens || [], wayland: !!r.wayland, confirm: Number(r.confirmSeconds) || 10, primary: r.primary || null };
    } catch (e) { /* on garde la dernière liste connue */ }
    return C.screens;
  }

  // La carte du menu du bas : les écrans branchés (un appui y déplace Omni), puis l'écran principal.
  function screenPanel() {
    const info = C.screens || {};
    const list = info.list || [];
    const prim = info.primary || {};
    const card = s => h('button', { type: 'button', class: 'sc-card' + (s.here ? ' here' : ''), id: 'sc-' + s.id, 'data-screen': String(s.id), onclick: () => chooseScreen(s) },
      icon('monitor', 28), h('span', { class: 'nm' }, 'Écran ' + s.number), s.label ? h('span', { class: 'sb' }, s.label) : null, h('span', { class: 'md' }, SC.modeText(s)),
      h('span', { class: 'sc-tags' }, s.primary ? h('span', { class: 'sc-tag' }, 'Principal') : null, s.internal ? h('span', { class: 'sc-tag' }, 'Intégré') : null),
      s.here ? h('span', { class: 'tg' }, 'Ici') : null);
    return h('div', { class: 'sc-panel' },
      h('div', { class: 'sc-cards sc-inline' }, list.map(card)),
      prim.supported ? h('div', { class: 'sc-primary' },
        h('button', { type: 'button', class: 'btn small' + (prim.follow ? ' primary' : ''), id: 'sc-follow', 'aria-pressed': prim.follow ? 'true' : 'false', onclick: () => toggleFollow(!prim.follow) },
          prim.follow ? 'Écran principal : Activé' : 'Écran principal : Désactivé'),
        prim.canRestore ? h('button', { type: 'button', class: 'btn small', id: 'sc-restore', onclick: () => restoreScreen() }, 'Remettre l\'écran principal d\'avant') : null,
        h('p', { class: 'sc-note' }, prim.follow ? 'L\'écran principal suit l\'écran d\'Omni : les jeux s\'y lancent.' : 'Activé, les jeux se lancent sur le même écran qu\'Omni.')) : null);
  }

  // Relit les écrans et redessine la carte si elle est affichée, sans perdre le bouton sélectionné.
  async function repaintScreens(focusId) {
    await refreshScreens();
    const old = document.querySelector('#c-guide .sg-fold .sc-panel');
    if (old) {
      const keep = focusId || (document.activeElement && document.activeElement.id) || '';
      old.replaceWith(screenPanel());
      const el = keep && document.getElementById(keep);
      if (el) focusEl(el);
      return;
    }
    if (C.ccSel !== 'screen' || !C.ccPaint || !$('#cc-card')) return;
    const had = focusId || (document.activeElement && document.activeElement.id) || '';
    C.ccPaint('screen');
    const b = had && document.getElementById(had);
    if (b) focusEl(b);
  }

  async function toggleFollow(on) {
    const r = await call('setPrimaryFollow', on);
    if (!r || !r.ok) toast((r && r.message) || 'L\'écran principal n\'a pas pu être changé.', true);
    else if (on) toast('L\'écran principal suit maintenant Omni.');
    else toast(r.restored ? 'L\'écran principal d\'avant est remis.' : 'Option désactivée : l\'écran principal ne change plus.');
    await repaintScreens('sc-follow');
  }

  async function restoreScreen() {
    const r = await call('restorePrimary');
    toast(r && r.ok ? 'L\'écran principal d\'avant est remis.' : ((r && r.message) || 'L\'écran principal n\'a pas pu être changé.'), !(r && r.ok));
    await repaintScreens('sc-follow');
  }

  // Résultat du changement d'écran principal qui accompagne un déplacement.
  function sayPrimary(p) {
    if (p && !p.ok) toast(p.message || 'L\'écran principal n\'a pas pu être changé.', true);
    else if (p && !p.already) toast('Cet écran est maintenant l\'écran principal.');
  }

  async function chooseScreen(s) {
    const prim = (C.screens && C.screens.primary) || {};
    if (s.here && !(prim.follow && !s.primary)) return;
    if (prim.follow && C.screens && C.screens.wayland) { sayPrimary(await call('makePrimary', s.id)); await repaintScreens(); return; }   // la fenêtre ne bouge pas, les jeux si
    if (C.screens && C.screens.wayland) { screenByHand(); return; }   // on sait d'avance que Wayland refuse : pas de plein écran qui clignote pour rien
    if (!s.here) toast('Déplacement vers l\'écran ' + s.number + '…');
    const r = await call('moveToScreen', s.id);
    if (r && r.ok) {
      sayPrimary(r.primary);
      await repaintScreens('sc-' + s.id);
      // L'écran principal d'avant le déplacement, à remettre si l'on revient en arrière.
      if (!r.same) keepScreen(r.previousId, r.primary && r.primary.ok && !r.primary.already ? r.previousPrimaryId : undefined);
      return;
    }
    if (r && r.unsupported) { screenByHand(); return; }
    toast((r && r.message) || 'Le déplacement n\'a pas pu être fait.', true);
  }

  // « Garder cet écran ? » : sans réponse au bout de 10 secondes, retour à l'écran d'avant (au cas où l'image n'apparaît pas sur le nouvel écran).
  function keepScreen(previousId, previousPrimaryId) {
    let left = (C.screens && C.screens.confirm) || 10;
    let answered = false;
    const line = h('p', { class: 'sc-count', 'aria-live': 'polite' });
    const paint = () => { line.textContent = 'Retour automatique à l\'écran d\'avant dans ' + left + (left > 1 ? ' secondes' : ' seconde') + '.'; };
    const back = async () => {
      if (answered) return;
      answered = true; clearInterval(timer);
      if (previousId !== undefined && previousId !== null) {
        const r = await call('moveToScreen', previousId, previousPrimaryId);
        await repaintScreens();
        toast(r && r.ok ? 'Retour à l\'écran d\'avant.' : ((r && r.message) || 'Le retour à l\'écran d\'avant n\'a pas pu être fait.'), !(r && r.ok));
      }
    };
    const keep = () => { answered = true; clearInterval(timer); toast('Écran gardé : il sera retenu pour le prochain démarrage du mode console.'); };
    const timer = setInterval(() => { left--; if (left <= 0) { m.close(); back(); } else paint(); }, 1000);
    paint();
    const m = A.openModal({
      title: 'Garder cet écran ?',
      body: [h('p', { class: 'pw-text' }, 'Si tu lis ce message, l\'écran convient. Sinon, Omni revient tout seul à l\'écran d\'avant.'), line],
      buttons: [{ label: 'Revenir à l\'écran d\'avant', onClick: () => { back(); } }, { label: 'Garder cet écran', primary: true, onClick: () => { keep(); } }],
      onClose: () => { if (!answered) back(); }
    });
  }

  // Wayland (certains Linux) ne laisse pas une application déplacer sa fenêtre : la voie simple est de passer par le mode bureau.
  // La même voie sert si le déplacement échoue ailleurs (Windows, X11), sans parler de Wayland.
  function screenByHand() {
    const wayland = !!(C.screens && C.screens.wayland);
    A.openModal({
      title: 'Déplacer la fenêtre à la main',
      body: [
        h('p', { class: 'pw-text' }, wayland ? 'Sur ce système (Wayland), Omni ne peut pas déplacer sa propre fenêtre d\'un écran à l\'autre.' : 'Omni n\'a pas réussi à passer sur l\'autre écran.'),
        h('p', { class: 'pw-text', style: 'margin-top:10px' }, 'Passe en mode bureau, déplace la fenêtre sur l\'autre écran avec la souris, puis reviens en mode console : il s\'ouvrira sur cet écran.')
      ],
      buttons: [{ label: 'Annuler' }, { label: 'Passer en mode bureau', primary: true, onClick: () => { closeGuide(true); A.setConsole(false); } }]
    });
  }

  // 0.40.3 : Éteindre ET Redémarrer ouvrent la même fenêtre : deux grandes cartes pour choisir comment Omni s'ouvrira au prochain démarrage.
  // Le choix ne vaut que pour ce démarrage (voir core/nextstart.js). La dernière carte choisie est présélectionnée (« Dernier choix »).
  function askPowerMode(kind) {
    const down = kind === 'shutdown';
    const last = S.settings && S.settings.consoleNextMode === 'bureau' ? 'bureau' : 'console';
    const choose = async (mode) => {
      if (m && m.close) m.close();
      S.settings.consoleNextMode = mode;
      try { await call('saveSettings', { consoleNextMode: mode }); } catch (e) { /* le choix du jour est tout de même appliqué */ }
      runPower(kind, mode);
    };
    const card = (mode, ic, name, sub) => h('button', { type: 'button', class: 'pw-card' + (last === mode ? ' last' : ''), id: 'pw-' + mode, 'data-mode': mode, onclick: () => choose(mode) },
      icon(ic, 40), h('span', { class: 'nm' }, name), h('span', { class: 'sb' }, sub), last === mode ? h('span', { class: 'tg' }, 'Dernier choix') : null);
    const m = A.openModal({
      title: down ? 'Éteindre le PC ?' : 'Redémarrer le PC ?',
      body: [
        h('p', { class: 'pw-text' }, (down ? 'Le PC s\'éteint tout de suite.' : 'Le PC redémarre tout de suite.') + ' Pense à fermer tes jeux et à sauvegarder avant.'),
        h('p', { class: 'pw-ask' }, 'Au prochain démarrage, Omni s\'ouvrira en :'),
        h('div', { class: 'pw-cards' }, card('console', 'pad', 'Mode console', 'Plein écran, à la manette.'), card('bureau', 'monitor', 'Mode bureau', 'Souris et clavier.')),
        h('p', { class: 'pw-once' }, 'Ce choix ne vaut que pour le prochain démarrage. Ensuite, tout redevient normal.')
      ],
      buttons: [{ label: 'Annuler' }]
    });
    if (m && m.modal) m.modal.classList.add('pw-wide');
    requestAnimationFrame(() => focusEl($('#pw-' + last)));
  }

  function closeGuide(keepFocus) {
    const el = guideEl();
    if (!el) return;
    el.remove();
    C.ccApi = null;
    C.ccSel = null;
    A.updateShopVisibility();
    paintHints();
    if (!keepFocus) {
      const from = C.guideFrom;
      if (from && from.matches && from.matches(SEL) && document.contains(from)) from.focus({ preventScroll: true });
      else focusInitial(S.view);
    }
    C.guideFrom = null;
  }

  // ---------- Recherche : barre dans la bibliothèque + clavier AZERTY à l'écran ----------

  function onSearchBtn() { const a = document.activeElement; return !!(a && a.id === 'c-search'); }

  // Texte de la barre de recherche et bouton « effacer » (toujours à jour avec la recherche en cours).
  function paintSearch() {
    const t = $('#c-search-text');
    if (!t) return;
    t.textContent = C.query ? C.query : 'Rechercher un jeu';
    const b = $('#c-search');
    if (b) b.classList.toggle('has-query', !!C.query);
    const x = $('#c-search-clear');
    if (x) x.hidden = !C.query;
  }

  function searchSoon() {
    if (C.searchRaf) return;
    C.searchRaf = requestAnimationFrame(() => { C.searchRaf = 0; S.visible = A.PAGE_SIZE; updateLibrary(); });
  }

  function paintKb() {
    const t = $('#kb-text');
    if (t) t.textContent = C.query;
    const f = $('#c-kb .kb-field');
    if (f) f.classList.toggle('empty', !C.query);
  }

  // Une touche du clavier à l'écran : le résultat s'affiche en direct derrière le clavier.
  function typeKey(k) {
    const before = C.query;
    C.query = VK.apply(C.query, k);
    if (C.query === before) return;
    paintKb();
    paintSearch();
    searchSoon();
  }

  function clearSearch(focusBtn) {
    if (!C.query) return;
    C.query = '';
    S.visible = A.PAGE_SIZE;
    paintKb();
    updateLibrary();
    if (focusBtn) focusEl($('#c-search'));
  }

  function openKeyboard() {
    if (kbOpen() || !S.console || S.view !== 'library') return;
    C.kbFrom = document.activeElement;
    C.kbArrow = false;
    const key = ch => h('button', { type: 'button', class: 'kb-key', 'data-ch': ch, 'aria-label': ch, onclick: () => typeKey(ch) }, ch);
    const rows = VK.ROWS.map(r => h('div', { class: 'kb-row' }, r.map(key)));
    const actions = h('div', { class: 'kb-row kb-actions' }, VK.ACTIONS.map(([id, label]) =>
      h('button', { type: 'button', class: 'kb-key kb-act kb-' + id, 'data-act': id, id: 'kb-' + id, onclick: () => (id === 'done' ? closeKeyboard() : typeKey(id)) }, label)));
    const sheet = h('div', { class: 'kb-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Clavier' },
      h('div', { class: 'kb-field empty' }, h('span', { class: 'kb-label' }, 'Rechercher'), h('span', { class: 'kb-text', id: 'kb-text' }), h('span', { class: 'kb-caret', 'aria-hidden': 'true' })),
      h('div', { class: 'kb-rows' }, rows, actions));
    document.body.appendChild(h('div', { id: 'c-kb' }, sheet));
    document.documentElement.classList.add('kb-open');
    paintKb();
    paintHints();
    requestAnimationFrame(() => focusEl($('#c-kb .kb-key[data-ch="A"]')));
  }

  function closeKeyboard() {
    const el = kbEl();
    if (!el) return;
    el.remove();
    document.documentElement.classList.remove('kb-open');
    C.kbArrow = false;
    paintHints();
    const btn = $('#c-search');
    if (btn && S.view === 'library') focusEl(btn);
    else focusInitial(S.view);
    C.kbFrom = null;
  }

  // ---------- Réglages ----------

  function padText() {
    if (guard && S.running && S.running.length) syncGuard(performance.now());
    if (guard && !guard.canExit() && guard.reason(performance.now()) === 'game') return 'Manette en pause dans Omni : « ' + guard.gameTitle() + ' » est en cours. Elle revient dès que tu fermes le jeu (ou après quelques secondes si Omni reste devant).';
    return glyphPadId() ? 'Manette détectée : ' + PF.shortName(glyphPadId()) + '.' : 'Aucune manette détectée : branche-la ou appuie sur un bouton. Le clavier marche en attendant.';
  }

  // 1.4.16 (maquettes validées) : les Options du mode console sont rangées comme au bureau (Omni · Mes jeux · Écrans et commandes · Mon PC) ;
  // « Connexion » et « Système » y sont entrées. En haut : Retour, « Options », les pastilles de thème (style Xbox : aussi les quatre groupes).
  // PS5 : les rubriques à gauche, les réglages à droite (LB / RB : rubrique précédente, suivante). Xbox : les groupes en haut (LB / RB),
  // les rubriques du groupe à gauche, les réglages en tuiles à droite.
  const SHELL_VIEWS = ['sources'];
  const TAB_ICON = { general: 'cog', apparence: 'drop', acces: 'eye', comptes: 'user', jeux: 'grid', launchers: 'layers', proton: 'cpu', ecrans: 'monitor', commandes: 'keyboard', console: 'pad', multimedia: 'tv', systeme: 'wrench', donnees: 'db', aide: 'help' };
  const GROUP_FIRST = { general: 'omni', comptes: 'jeux', ecrans: 'ecrans', systeme: 'pc' };   // la première rubrique de chaque groupe
  const GROUPS = [['omni', 'Omni'], ['jeux', 'Mes jeux'], ['ecrans', 'Écrans et commandes'], ['pc', 'Mon PC']];
  const popEl = () => document.getElementById('theme-pop');
  const zoneOf = e => (e.closest('#side') ? 'side' : e.closest('#c-setbar') ? 'bar' : e.closest('#c-rail') ? 'rail' : e.closest('#c-pane') ? 'pane' : 'other');
  const shellOn = () => SHELL_VIEWS.includes(S.view) && !!document.getElementById('c-shell');

  // 0.40.2 : « Options » ouvre directement la nouvelle interface (Connexion · Système · Options), à l'onglet où on était ; Retour revient à la page d'où l'on vient.
  const openSettings = () => A.showView(SHELL_VIEWS.includes(C.setView) ? C.setView : 'sources');
  const leaveSettings = () => A.showView(['home', 'library', 'collections'].includes(C.setFrom) ? C.setFrom : 'home');

  const groupsOn = () => xboxStyle() && !!document.querySelector('#c-rail .opts-tab[data-grp]');
  const tabId = t => (t && t.id || '').replace('opts-tab-', '');
  const curTab = () => document.querySelector('#c-rail .opts-tab[aria-selected="true"]:not(.c-off)') || document.querySelector('#c-rail .opts-tab:not(.c-off)');

  function settingsBar() {
    const lbKey = fillKey(h('span', { 'data-k': 'lb', 'aria-hidden': 'true' }), 'lb', 'c-key');
    const rbKey = fillKey(h('span', { 'data-k': 'rb', 'aria-hidden': 'true' }), 'rb', 'c-key');
    return h('nav', { class: 'c-setbar', id: 'c-setbar', 'aria-label': 'Options' },
      h('button', { type: 'button', class: 'c-settab c-settab-back', id: 'c-settab-back', onclick: () => leaveSettings() }, icon('back', 22), h('span', null, 'Retour')),
      h('h1', { class: 'c-settitle display' }, 'Options'),
      xboxStyle() ? h('div', { class: 'c-settabs', role: 'group', 'aria-label': 'Groupes' }, lbKey,
        GROUPS.map(([id, label]) => h('button', { type: 'button', class: 'c-settab c-grp', id: 'c-grp-' + id, 'data-group': id, 'aria-pressed': 'false', onclick: () => pickGroup(id) }, label)),
        rbKey) : null,
      h('div', { class: 'c-dots', id: 'c-dots' }, A.themeGroup()));
  }

  // Style Xbox : seules les rubriques du groupe choisi sont dans la liste.
  function showGroup(id) {
    document.querySelectorAll('#c-rail .opts-tab[data-grp]').forEach(t => t.classList.toggle('c-off', t.dataset.grp !== id));
    document.querySelectorAll('#c-setbar .c-grp').forEach(b => b.setAttribute('aria-pressed', b.dataset.group === id ? 'true' : 'false'));
  }
  function pickGroup(id) {
    showGroup(id);
    const first = curTab();
    if (first && first.getAttribute('aria-selected') !== 'true') first.click();
    const pane = $('#c-pane');
    if (pane) pane.scrollTop = 0;
  }

  // Liste de gauche : les rubriques du bureau (avec leurs titres de groupe en style PS5) et la recherche d'un réglage.
  function buildRail(view, rail, pane) {
    const top = pane.querySelector('.opts-top');
    if (!top) return;
    const tabs = top.querySelector('#opts-tabs');
    const search = top.querySelector('.opts-search');
    if (search) {
      rail.appendChild(search);
      // 1.4.16 : au clavier, les flèches sortent aussi de la case de recherche (haut et bas ; gauche et droite quand elle est vide).
      const box = search.querySelector('input');
      if (box) box.addEventListener('keydown', (e) => {
        if (!S.console || e.ctrlKey || e.altKey || e.metaKey) return;
        const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
        if (!dir || ((dir === 'left' || dir === 'right') && box.value)) return;
        e.preventDefault(); e.stopPropagation(); setDevice('kbd'); act(dir);
      });
    }
    if (tabs) {
      let grp = 'omni';
      tabs.querySelectorAll('.opts-tab').forEach(t => {
        const id = tabId(t);
        grp = GROUP_FIRST[id] || grp;
        t.dataset.grp = grp;
        const ic = t.querySelector('svg');
        if (ic) ic.replaceWith(icon(TAB_ICON[id] || 'cog', 26)); else t.insertBefore(icon(TAB_ICON[id] || 'cog', 26), t.firstChild);
        t.dataset.help = t.title || '';
        t.removeAttribute('title');
      });
      rail.appendChild(tabs);
      // Les onglets du bureau ont leurs propres flèches (elles changeraient d'onglet) : ici la liste est verticale, gauche / droite passent aux réglages
      // (ou ne font rien). On prend donc la main avant eux.
      tabs.addEventListener('keydown', (e) => {
        if (!S.console || !e.target.matches || !e.target.matches('.opts-tab') || !/^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End)$/.test(e.key)) return;
        e.stopPropagation(); e.preventDefault();
        const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
        if (dir) { setDevice('kbd'); act(dir); }
      }, true);
    }
    top.remove();
  }

  function addSettingsShell(view) {
    const main = $('#main');
    if (!main || S.view !== view || !SHELL_VIEWS.includes(view)) return;
    main.querySelectorAll(':scope > #c-setbar, :scope > #c-shell, :scope > #c-sethelp').forEach(x => x.remove());
    main.classList.remove('page-center');
    main.classList.add('c-opts');
    const pane = h('div', { class: 'c-pane', id: 'c-pane' });
    const rail = h('nav', { class: 'c-rail', id: 'c-rail', 'aria-label': 'Rubriques' });
    for (const k of Array.from(main.children)) pane.appendChild(k);
    const help = h('aside', { class: 'c-help vide', id: 'c-sethelp', 'aria-live': 'polite' },
      h('span', { class: 'hk', 'aria-hidden': 'true' }, icon('help', 26)),
      h('div', { class: 'hbody' }, h('div', { class: 'ht' }, 'À propos de ce réglage'), h('div', { class: 'hh' }), h('div', { class: 'hb' })));
    main.appendChild(settingsBar());
    main.appendChild(h('div', { class: 'c-shell', id: 'c-shell' }, rail, pane));
    main.appendChild(help);
    buildRail(view, rail, pane);
    if (xboxStyle()) { const t = rail.querySelector('.opts-tab[aria-selected="true"]'); showGroup((t && t.dataset.grp) || 'omni'); }
    updateHelp(null);
    paintBtnKeys();
  }

  // Carte d'aide du bas : ce que fait le réglage sélectionné (son titre et sa description complète).
  const squash = t => String(t || '').replace(/\s+/g, ' ').trim();
  function helpFor(e) {
    if (!e || e.closest('#side')) return null;   // 1.2.1 : la barre du haut n'est pas un réglage
    const row = e.closest('.set-row');
    if (row) {
      const title = row.querySelector('.set-title');
      const desc = row.querySelector('.set-desc');
      let body = '';
      if (desc) { const c = desc.cloneNode(true); c.querySelectorAll('summary').forEach(x => x.remove()); body = squash(c.textContent); }
      if (title) return [squash(title.textContent), body];
    }
    const conn = e.closest('.conn-row');
    if (conn) { const n = conn.querySelector('.conn-name'); const st = conn.querySelector('.status-line'); if (n) return [squash(n.textContent), st ? squash(st.textContent) : '']; }
    const tab = e.closest('.opts-tab');
    if (tab) return [squash((tab.querySelector('.rl') || tab).textContent), tab.dataset.help || ''];
    const pi = e.closest('.theme-pop-item');
    if (pi) { const n = pi.querySelector('.tp-name'); return [n ? squash(n.textContent) : 'Thème', 'Valide pour choisir ce thème personnalisé. Pour en créer ou en modifier un : Options, Apparence.']; }
    const card = e.closest('.theme-card');
    if (card) { const lab = card.querySelector('.tc-label, .tc-name'); const sub = card.querySelector('.tc-sub'); return [lab ? squash(lab.textContent) : 'Thème', sub ? squash(sub.textContent) : 'Valide pour choisir ce thème. Il s\'affiche tout de suite pour que tu le voies.']; }
    if (e.closest('#c-setbar .theme-btn')) return ['Thème de couleur', e.getAttribute('title') || 'Change les couleurs de toute l\'interface.'];
    if (e.closest('#c-setbar')) return null;
    const label = squash(e.getAttribute('aria-label') || e.textContent || e.value);
    const panel = e.closest('.panel, .set-card');
    const hd = panel && panel.querySelector(':scope > h2');
    return label ? [label, e.getAttribute('title') || (hd ? 'Dans « ' + squash(hd.textContent) + ' ».' : '')] : null;
  }
  function updateHelp(e) {
    const box = document.getElementById('c-sethelp');
    if (!box) return;
    const found = helpFor(e);
    const r = found || ['', ''];
    box.querySelector('.hh').textContent = r[0];
    box.querySelector('.hb').textContent = r[1];
    // 1.4.16 : la carte ne paraît que s'il y a plus à lire que ce que la ligne affiche (« En savoir plus », ou l'explication d'un bouton).
    // Elle est posée par-dessus le bas des réglages : rien ne bouge quand elle apparaît.
    const more = !!(found && found[1] && found[1] !== found[0] && e && (e.closest('.set-row details.more, .set-row:has(details.more)') || e.getAttribute('title')));
    box.classList.toggle('vide', !more);
  }
  document.addEventListener('focusin', (e) => {
    if (!S.console) return;
    if (document.getElementById('c-sethelp')) updateHelp(e.target);
    if (e.target.closest && e.target.closest('#c-pane')) C.paneLast = e.target;
  });

  // Pastilles de thème (en haut à droite des réglages) : on les redessine quand un thème est choisi, en gardant le focus sur la bonne pastille.
  hooks.themes = () => {
    const d = document.getElementById('c-dots');
    if (!d) return;
    const a = document.activeElement;
    const had = a && d.contains(a) ? (a.dataset.menu ? 'menu' : a.dataset.theme) : null;
    clear(d);
    d.appendChild(A.themeGroup());
    if (!had) return;
    const b = had === 'menu' ? d.querySelector('[data-menu]') : (d.querySelector('[data-theme="' + cssEscape(had) + '"]') || d.querySelector('[data-menu]') || d.querySelector('.theme-btn'));
    if (b) b.focus({ preventScroll: true });
  };

  // Navigation dans la coque : quatre zones (barre du haut du programme, barre des réglages, liste de gauche, réglages à droite).
  function railFocus(el) {
    focusEl(el);
    if (el && el.matches('.opts-tab') && el.getAttribute('aria-selected') !== 'true') el.click();   // la page change en même temps que le focus
    if (el && el.matches('.c-grp') && el.getAttribute('aria-pressed') !== 'true') { pickGroup(el.dataset.group); }
  }
  function shellNav(dir, a, els) {
    const of = z => els.filter(e => zoneOf(e) === z);
    const railCur = () => curTab() || of('rail')[0];
    const barCur = () => document.querySelector('#c-setbar .c-grp[aria-pressed="true"]') || $('#c-settab-back') || of('bar')[0];
    const z = zoneOf(a);
    if (z === 'side') { if (dir === 'down') focusEl(barCur()); else rowNav(dir, a, of('side')); return; }
    if (z === 'bar') {
      if (dir === 'down') focusEl(railCur() || of('pane')[0]);
      else if (dir !== 'up') { rowNav(dir, a, of('bar')); if (document.activeElement.matches('.c-grp')) railFocus(document.activeElement); }
      return;
    }
    if (z === 'rail') {
      // Depuis la recherche : vers les résultats si quelque chose est écrit, sinon vers la rubrique choisie (sans changer de page).
      if (a.id === 'opts-search' && (dir === 'down' || dir === 'right')) {
        focusEl(dir === 'down' && !a.value ? railCur() : (of('pane')[0] || railCur()));
        return;
      }
      const items = of('rail');
      const i = items.indexOf(a);
      if (dir === 'up') { if (i > 0) railFocus(items[i - 1]); else focusEl(barCur()); }
      else if (dir === 'down') { if (i < items.length - 1) railFocus(items[i + 1]); }
      else if (dir === 'right') {
        const pe = of('pane');
        focusEl(C.paneLast && pe.includes(C.paneLast) ? C.paneLast : pe[0]);
      }
      return;
    }
    if (z === 'pane') {
      const before = document.activeElement;
      if (xboxStyle()) tileNav(dir, a, of('pane')); else rowNav(dir, a, of('pane'));
      if (document.activeElement !== before) return;
      if (dir === 'left') focusEl(railCur());
      else if (dir === 'up') { const p = $('#c-pane'); if (p) p.scrollTop = 0; focusEl(barCur()); }
      return;
    }
    rowNav(dir, a, els);
  }

  // 1.4.16 : style Xbox, les réglages sont des tuiles côte à côte : on se déplace comme sur l'écran (la tuile d'à côté, celle du dessous).
  // En arrivant sur un choix à plusieurs boutons, on tombe sur celui qui est choisi, s'il est sur la même ligne.
  function tileNav(dir, a, items) {
    let pool = items;
    if (dir === 'left' || dir === 'right') {
      const cr = a.getBoundingClientRect();
      pool = items.filter(e => { if (e === a) return true; const r = e.getBoundingClientRect(); return Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top) > Math.min(r.height, cr.height) * 0.3; });
    }
    const i = Sp.pickNext(pool.map(e => e.getBoundingClientRect()), pool.indexOf(a), dir);
    if (i < 0) return;
    let t = pool[i];
    const seg = t.closest('.seg');
    const on = seg && !seg.contains(a) && seg.querySelector('[aria-pressed="true"]');
    if (on && Math.abs(on.getBoundingClientRect().top - t.getBoundingClientRect().top) < 4) t = on;
    focusEl(t);
  }

  // ---------- Navigation : focus, déplacements, actions ----------

  const SEL = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [tabindex="0"]';

  function usable(e) {
    if (e.disabled || e.closest('[hidden]')) return false;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const cs = getComputedStyle(e);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  function scopeEls() {
    const modal = modalEl();
    const guide = guideEl();
    const kb = kbEl();
    const drop = chatDrop();
    const roots = modal ? [modal] : kb ? [kb] : popEl() ? [popEl()] : guide ? [powerMenuOpen() ? powerMenuEl() : guide] : drop ? [drop] : [$('#side'), $('#main')];
    const out = [];
    for (const r of roots) if (r) for (const e of r.querySelectorAll(SEL)) if (usable(e)) out.push(e);
    return out;
  }

  function focusEl(el, center) {
    if (!el) return;
    el.focus({ preventScroll: true });
    if (el.classList && el.classList.contains('r-tile')) return;   // la ligne de jeux se déplace toute seule
    try { el.scrollIntoView({ block: center ? 'center' : 'nearest', inline: 'nearest' }); } catch (e) { /* ancien moteur */ }
  }

  function defaultTarget(els) {
    const main = $('#main');
    const inMain = els.filter(e => main.contains(e));
    return (S.view === 'home' && !modalOpen() && !guideOpen() && document.querySelector('.r-tile.sel')) || (S.view === 'library' && !modalOpen() && !guideOpen() && document.querySelector('.c-tile')) || inMain[0] || els[0];
  }

  function focusInitial(view) {
    if (!S.console || modalOpen() || guideOpen() || S.view !== view) return;
    // 1.4.5 : la Lecture a sa propre sélection (dans sa page) : pas de second cadre sur la barre du haut.
    if (view === 'lecture') { C.focusNav = null; const f = document.activeElement; if (f && f !== document.body) f.blur(); return; }
    let el = null;
    const nav = C.focusNav && $('#nav [data-nav="' + C.focusNav + '"]');
    C.focusNav = null;
    if (nav) { focusEl(nav); return; }
    if (view === 'home') {
      el = document.querySelector('.r-tile.sel') || document.querySelector('#c-sync, #c-open-lib, #c-back-installed');
    } else if (view === 'library') el = (C.lastTile && document.querySelector('.c-tile[data-id="' + cssEscape(C.lastTile) + '"]')) || document.querySelector('.c-tile') || document.querySelector('#c-sync') || document.querySelector('.c-pill');
    else if (view === 'collections') el = (C.coll && C.lastTile && document.querySelector('.c-tile[data-id="' + cssEscape(C.lastTile) + '"]')) || document.querySelector('.c-tile') || (C.lastColl && document.querySelector('.c-coll[data-coll="' + cssEscape(C.lastColl) + '"]')) || document.querySelector('.c-coll') || $('#c-sync');
    else if (view === 'game') el = $('#c-btn-play:not(:disabled)') || $('#c-btn-fav');
    else if (SHELL_VIEWS.includes(view) && document.getElementById('c-shell')) el = curTab() || document.querySelector('#c-rail .opts-tab, #c-rail .opts-tab');
    else if (FULL_VIEWS.includes(view)) el = $('#social-tabs .btn.primary, #shop-tabs .btn.primary') || $('#social-tabs .btn, #shop-tabs .btn') || $('#c-bar-back');
    else if (view === 'radio') el = $('#radio-toggle') || $('#main .radio-tile') || $('#radio-country');   // 2.1.5 : sur une radio, pas sur la case à cocher
    else el = scopeEls().find(e => $('#main').contains(e) && !e.closest('#c-setbar') && !isTyping(e) && e.tagName !== 'SELECT');   // pas de champ de saisie d'office : sans clavier, on ne pourrait pas le quitter
    focusEl(el || $('#nav .nav-item'), view === 'library');
  }

  // Grilles de jeux (bibliothèque, collections) : on se déplace de case en case, dans l'ordre des jeux, jamais « au plus proche à l'écran »
  // (sinon, avec la barre d'en-tête collée en haut, « haut » sautait directement aux filtres). Après la première rangée, on monte à l'en-tête.
  function gridCols(items) {
    const top = items[0].offsetTop;
    let n = 0;
    while (n < items.length && items[n].offsetTop === top) n++;
    return Math.max(1, n);
  }

  const topNavTarget = () => $('#nav [aria-current="page"]') || $('#nav .nav-item');

  function headTarget() {
    if (S.view === 'library') return document.querySelector('.c-pill[aria-pressed="true"]') || document.querySelector('.c-pill');
    const back = $('#c-coll-back');
    if (back && !back.hidden) return back;
    return document.querySelector('#c-pills:not([hidden]) .c-pill[aria-pressed="true"]') || document.querySelector('#c-pills:not([hidden]) .c-pill');
  }

  function gridTarget() {
    const grid = $('#c-grid');
    if (!grid) return null;
    return (C.lastTile && grid.querySelector('.c-tile[data-id="' + cssEscape(C.lastTile) + '"]')) || (C.lastColl && grid.querySelector('.c-coll[data-coll="' + cssEscape(C.lastColl) + '"]')) || grid.querySelector('.c-tile, .c-coll');
  }

  function gridNav(dir, a) {
    if (!a || !a.classList || !PAGE_VIEWS.includes(S.view)) return false;
    const grid = $('#c-grid');
    // 2.1.1 : « Panorama » : depuis le panneau de droite, « gauche » revient au jeu dans la liste.
    if (a.closest('#aff-side')) {
      const keys = Array.from(document.querySelectorAll('#aff-side .btn')).filter(usable);
      const j = keys.indexOf(a);
      if (dir === 'right' && keys[j + 1]) focusEl(keys[j + 1]);
      else if (dir === 'left') focusEl(j > 0 ? keys[j - 1] : gridTarget());
      else if (dir === 'up') focusEl(headTarget() || topNavTarget());
      return true;
    }
    // 2.1.1 : « Détail » : les titres de colonnes qui trient.
    if (a.classList.contains('aff-sort')) {
      const keys = Array.from(document.querySelectorAll('#aff-head .aff-sort')).filter(usable);
      const j = keys.indexOf(a);
      if (dir === 'left' || dir === 'right') { const n = keys[j + (dir === 'left' ? -1 : 1)]; if (n) focusEl(n); }
      else if (dir === 'up') focusEl(headTarget() || topNavTarget());
      else focusEl((grid && grid.querySelector('.c-tile')) || a);
      return true;
    }
    if (grid && a.parentElement === grid) {
      const tiles = () => Array.from(grid.children).filter(e => e.tagName === 'BUTTON');
      let items = tiles();
      let i = items.indexOf(a);
      if (i < 0) return false;
      const cols = gridCols(items);
      // Défilement continu : quand on approche de la fin à la manette, les jeux suivants sont chargés tout de suite.
      if (dir === 'down' && C.more && items.length - i <= cols * 3) { C.more.load(); items = tiles(); i = items.indexOf(a); }
      const rows = items.filter(e => e.classList.contains('c-tile'));
      if (grid.classList.contains('aff-grid-detail')) { items = rows; i = items.indexOf(a); if (i < 0) return false; if (dir === 'up' && i === 0) { const on = document.querySelector('#aff-head .aff-sort[aria-pressed="true"]') || document.querySelector('#aff-head .aff-sort'); if (on) { focusEl(on); return true; } } }
      if (dir === 'right' && grid.classList.contains('aff-grid-panorama')) { const play = $('#aff-play') || $('#aff-open'); if (play) focusEl(play); return true; }
      if (dir === 'left') { if (i % cols > 0) focusEl(items[i - 1]); return true; }
      if (dir === 'right') { if (i % cols < cols - 1 && items[i + 1]) focusEl(items[i + 1]); return true; }
      if (dir === 'up') {
        if (i >= cols) focusEl(items[i - cols]);
        else focusEl(headTarget() || topNavTarget());
        return true;
      }
      if (i + cols < items.length) focusEl(items[i + cols]);
      else if (Math.floor(i / cols) < Math.floor((items.length - 1) / cols)) focusEl(items[items.length - 1]);   // dernière rangée plus courte
      return true;
    }
    // En-tête de la bibliothèque : barre du haut > Synchroniser > filtres (pilules) > jeux
    // 1.4.12 : « gauche / droite » depuis ces boutons étaient avalés : « Rechercher » (et son clavier à l'écran) et « Trier » ne s'atteignaient pas à la manette.
    if (a.id === 'c-sync-lib' || a.id === 'c-sort-btn' || a.id === 'c-search' || a.id === 'c-search-clear' || a.id === 'c-view-btn') {
      if (dir === 'down') focusEl(headTarget() || gridTarget());
      else if (dir === 'up') focusEl(topNavTarget());
      else {
        // Le bouton voisin de l'en-tête, et lui seul : les jeux qui défilent derrière ne doivent pas capter la sélection.
        const row = ['#c-coll-back', '#c-search', '#c-search-clear', '#c-sort-btn', '#c-view-btn', '#c-sync-lib'].map(q => $(q)).filter(e => e && usable(e));
        const next = row[row.indexOf(a) + (dir === 'left' ? -1 : 1)];
        if (next) focusEl(next);
      }
      return true;
    }
    if (a.classList.contains('c-pill')) {
      if (dir === 'up') { focusEl($('#c-sync-lib') || topNavTarget()); return true; }
      if (dir === 'down') { focusEl(gridTarget()); return true; }
      return false;   // gauche / droite : voisin de la même rangée (calcul habituel)
    }
    if (a.id === 'c-coll-back') {
      if (dir === 'up') focusEl(topNavTarget());
      else if (dir === 'down') focusEl(gridTarget());
      return dir === 'up' || dir === 'down';
    }
    // Barre du haut : « bas » descend à l'en-tête de la page
    if (dir === 'down' && a.closest && a.closest('#side')) {
      const t = (S.view === 'library' ? $('#c-sync-lib') : headTarget()) || gridTarget();
      if (t) { focusEl(t); return true; }
    }
    return false;
  }

  // Déplacement par rangées : on regroupe les éléments qui sont sur la même ligne ; haut / bas passent à la rangée voisine
  // (en visant l'élément le plus proche en largeur), gauche / droite parcourent la rangée. Rien n'est « sauté » parce qu'il est décalé.
  // 1.1.4 : les boutons d'un même réglage forment UNE rangée, même s'ils passent à la ligne : bas = réglage suivant, à chaque appui.
  function rowNav(dir, cur, els) {
    const setting = e => { const s = e.closest('.set-row'); return s && !s.querySelector('.theme-cards') ? s : null; };
    const items = els.map(e => { const r = e.getBoundingClientRect(); return { e, s: setting(e), l: r.left, r: r.right, t: r.top, b: r.bottom }; }).sort((x, y) => (x.t + x.b) - (y.t + y.b));
    const rows = [];
    for (const it of items) {
      // 2.0 : un réglage sur deux lignes (choix des sons, puis curseur du volume) compte pour deux rangées : « bas » ne saute plus la seconde
      let row = it.s && rows.find(r => r.items.some(x => x.s === it.s) && Math.min(r.b, it.b) > Math.max(r.t, it.t));
      const last = rows[rows.length - 1];
      if (!row && last && Math.min(last.b, it.b) - Math.max(last.t, it.t) > 0.4 * Math.min(last.b - last.t, it.b - it.t)) row = last;
      if (row) { row.items.push(it); row.t = Math.min(row.t, it.t); row.b = Math.max(row.b, it.b); }
      else rows.push({ t: it.t, b: it.b, items: [it] });
    }
    const ri = rows.findIndex(r => r.items.some(x => x.e === cur));
    if (ri < 0) return;
    const me = rows[ri].items.find(x => x.e === cur);
    if (dir === 'left' || dir === 'right') {
      // ordre de lecture : ligne du haut puis ligne du dessous
      const sorted = rows[ri].items.slice().sort((x, y) => (Math.abs(x.t - y.t) > (x.b - x.t) / 2 ? x.t - y.t : x.l - y.l));
      const next = sorted[sorted.indexOf(me) + (dir === 'left' ? -1 : 1)];
      if (next) focusEl(next.e);
      return;
    }
    const target = rows[ri + (dir === 'up' ? -1 : 1)];
    if (!target) return;
    // Sur un choix à plusieurs boutons, on arrive sur celui qui est déjà choisi.
    const chosen = target.items.every(x => x.s && x.s === target.items[0].s) && target.items.find(x => x.e.getAttribute('aria-pressed') === 'true');
    if (chosen) { focusEl(chosen.e); return; }
    const cx = (me.l + me.r) / 2;
    let best = null, bestD = Infinity;
    for (const x of target.items) {
      const d = Math.abs((x.l + x.r) / 2 - cx) - (x.l <= cx && cx <= x.r ? 100000 : 0);   // celui qui est juste en dessous / au-dessus d'abord
      if (d < bestD) { bestD = d; best = x; }
    }
    if (best) focusEl(best.e);
  }

  // 1.3.6 : le mini lecteur est à part, en bas à droite. « Bas » y mène quand il n'y a plus rien en dessous ; « haut » revient là où l'on était.
  const nowBar = () => { const b = $('#media-now'); return b && !b.hidden && !modalOpen() && !guideOpen() && !kbOpen() && !popEl() && !chatDrop() ? b : null; };
  function move(dir) {
    const bar = nowBar(), from = document.activeElement;
    if (bar && bar.contains(from)) {
      if (dir === 'up') { focusEl(C.barBack && C.barBack.isConnected && usable(C.barBack) ? C.barBack : defaultTarget(scopeEls())); return; }
      if (dir === 'down') return;
      const keys = Array.from(bar.querySelectorAll('button')).filter(usable);
      focusEl(keys[keys.indexOf(from) + (dir === 'left' ? -1 : 1)]);
      return;
    }
    moveInPage(dir);
    if (bar && dir === 'down' && document.activeElement === from) {
      const key = $('#mn-play');
      if (key && usable(key)) { C.barBack = from; focusEl(key); }
    }
  }

  // La rubrique Xbox juste au-dessus ou juste en dessous (quand les quatre tiennent sur deux lignes) ; rien quand on est au bord.
  function catStep(from, dir) {
    const r = from.getBoundingClientRect(), mid = r.left + r.width / 2;
    const gap = e => Math.abs(e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2 - mid);
    return Array.from(document.querySelectorAll('#x-cats .x-cat'))
      .filter(e => e !== from && (dir === 'up' ? e.getBoundingClientRect().bottom <= r.top + 2 : e.getBoundingClientRect().top >= r.bottom - 2))
      .sort((a, b) => gap(a) - gap(b))[0] || null;
  }

  // 1.4.12 : les rubriques de « Pour toi » restent en haut de l'écran pendant qu'on descend. La manette se règle donc sur l'ordre de la page, pas sur ce qui
  // passe derrière la barre : depuis les rubriques, « bas » va au premier élément de la rubrique ; depuis le premier élément, « haut » revient à la rubrique ouverte.
  function tabsNav(dir, a) {
    const bar = $('#fy-tabs'), body = $('#main .fy-body');
    if (!bar || !body || !a) return false;
    const tabs = Array.from(bar.querySelectorAll('button')).filter(usable);
    const open = () => bar.querySelector('[aria-pressed="true"]') || tabs[0];
    const inside = () => Array.from(body.querySelectorAll(SEL)).filter(usable);
    const i = tabs.indexOf(a);
    if (i >= 0) {
      if (dir === 'left' || dir === 'right') { const n = tabs[i + (dir === 'left' ? -1 : 1)]; if (n) focusEl(n); }
      else if (dir === 'down') focusEl(inside()[0]);
      else { focusEl(topNavTarget()); window.scrollTo(0, 0); }
      return true;
    }
    if (body.contains(a)) {
      rowNav(dir, a, inside());   // rangée par rangée, sans en sauter
      if (dir === 'up' && document.activeElement === a) { window.scrollTo(0, 0); focusEl(open()); }
      return true;
    }
    if (dir === 'down' && a.closest && a.closest('#side')) { focusEl(open()); return true; }
    return false;
  }

  function moveInPage(dir) {
    const a0 = document.activeElement;
    if (!modalOpen() && !guideOpen() && !kbOpen() && gridNav(dir, a0)) return;
    // Accueil, sur la ligne de jeux : gauche / droite passent au jeu voisin, haut monte aux boutons. Rien à mesurer, donc instantané.
    if (S.view === 'home' && a0 && a0.classList && (a0.classList.contains('r-tile') || a0.classList.contains('r-all')) && !modalOpen() && !guideOpen()) {   // 1.4.16 : « Tous mes jeux » aussi
      if (dir === 'left' || dir === 'right') {
        const sib = dir === 'left' ? a0.previousElementSibling : a0.nextElementSibling;
        if (sib) focusEl(sib);
        return;
      }
      // « haut » va aux pages, « bas » à ce qui est dessous : dans les deux styles, la rangée « Multimédia » est juste sous les jeux (1.4.8).
      if (dir === 'up') { focusEl(topNavTarget()); return; }
      if (dir === 'down') focusEl($('#media-row .mr-item') || (xboxStyle() ? $('#x-cats .x-cat') : $('#h-play')));
      return;
    }
    // Depuis les pages (en haut) ou depuis le bloc du bas, on revient toujours au jeu choisi, pas à la tuile la plus proche.
    if (S.view === 'home' && a0 && a0.closest && !modalOpen() && !guideOpen() && !kbOpen()) {
      // 1.4.8 (demandé) : « haut » et « bas » suivent les rangées dans l'ordre où elles sont à l'écran, sans en sauter.
      // Xbox : Jeux, Multimédia, rubriques (sur une ou deux lignes). PS5 : Jeux, Multimédia, « Jouer », « Continuer à lire ».
      if ((dir === 'up' || dir === 'down') && a0.classList.contains('x-cat')) {
        const next = catStep(a0, dir);
        const up = dir === 'up' && !next ? $('#media-row .mr-item') || document.querySelector('.r-tile.sel') : null;
        if (next || up) focusEl(next || up);
        return;
      }
      if (dir === 'up' && a0.id === 'h-read') { focusEl($('#h-play')); return; }
      const fromTop = dir === 'down' && a0.closest('#side');
      const fromBelow = dir === 'up' && a0.closest('.h-actions');
      if (fromBelow && !xboxStyle() && $('#media-row .mr-item')) { focusEl($('#media-row .mr-item')); return; }
      const tile = (fromTop || fromBelow) && document.querySelector('.r-tile.sel');
      if (tile) { focusEl(tile); return; }
    }
    if (!modalOpen() && !guideOpen() && !popEl() && tabsNav(dir, a0)) return;
    const els = scopeEls();
    if (!els.length) return;
    const a = document.activeElement;
    const cur = els.indexOf(a);
    if (cur < 0) {   // 1.1.4 : la page vient d'être redessinée : on revient au réglage où l'on était, pas au début
      const again = C.paneLast && C.paneLast.id && document.getElementById(C.paneLast.id);
      focusEl(again && els.includes(again) ? again : defaultTarget(els));
      return;
    }
    // Accueil : gauche et droite parcourent la ligne ; bas ramène au jeu sélectionné, haut monte vers les boutons du jeu.
    if (S.view === 'home' && !modalOpen() && !guideOpen()) {
      if (a.classList.contains('r-tile')) {
        if (dir === 'left' || dir === 'right') {
          const sib = dir === 'left' ? a.previousElementSibling : a.nextElementSibling;
          if (sib) focusEl(sib);
          return;
        }
        if (dir === 'up') { focusEl($('#h-play')); return; }
        if (dir === 'down') focusEl($('#media-row .mr-item'));   // 1.3.5
        return;
      }
      if (a.classList.contains('mr-item')) {   // 1.3.5 : la rangée « Multimédia » : gauche / droite dans la rangée, haut revient au jeu choisi
        if (dir === 'left' || dir === 'right') { const sib = dir === 'left' ? a.previousElementSibling : a.nextElementSibling; if (sib && sib.classList.contains('mr-item')) focusEl(sib); return; }
        const game = document.querySelector('#r-wrap:not([hidden]) .r-tile.sel');   // sans aucun jeu : la navigation habituelle remonte aux boutons
        if (game) {
          // 1.4.8 : « Multimédia » est entre les jeux et les rubriques (Xbox) ou le bouton « Jouer » (PS5).
          focusEl(dir === 'up' ? game : $(xboxStyle() ? '#x-cats .x-cat' : '#h-play'));
          return;
        }
      }
      if (dir === 'down' && $('#c-hero').contains(a)) {
        if (xboxStyle()) { if (!nowBar()) focusEl(document.querySelector('.r-tile.sel')); return; }   // Xbox : la rangée est sous le titre
        const read = $('#h-read');   // PS5 : boutons, puis « Lecture », puis « Multimédia »
        if (read && a !== read && usable(read)) focusEl(read);   // 1.3.6 : sans rien dessous, le mini lecteur prend « bas » (voir move)
        return;
      }
    }
    // Pages de réglages : on se déplace de rangée en rangée (un interrupteur à droite d'une ligne est atteint comme les autres).
    // 1.4.6 : « Filtres et tri », puis 1.4.10 : les fenêtres de Multimédia : rangée par rangée, sans en sauter.
    if (modalOpen() && modalEl().querySelector('.c-filters, .media-form')) { rowNav(dir, a, els); return; }
    if (popEl() && !modalOpen() && !guideOpen()) { rowNav(dir, a, els); return; }   // la liste des thèmes personnalisés : de haut en bas
    if (chatDrop() && !modalOpen() && !guideOpen()) { rowNav(dir, a, els); return; }   // 1.3.2 : menu « Réglages » des discussions, ligne par ligne
    if (shellOn() && !modalOpen() && !guideOpen()) { shellNav(dir, a, els); return; }
    if (SETTINGS_VIEWS.includes(S.view) && !modalOpen() && !guideOpen()) { rowNav(dir, a, els); return; }
    // 1.4.11 : menu PS5 : de la carte, « bas » revient au bouton rond dont elle parle ; de ce bouton, « haut » va au choix en cours de sa carte.
    if (guideOpen() && $('#cc-card') && !powerMenuOpen()) {
      const inCard = $('#cc-card').contains(a), mine = $('#cc-' + C.ccSel);
      if (dir === 'down' && inCard && mine) {
        // 2.0.2 (demandé) : d'abord ce qui est plus bas dans la carte (« Écran principal »), ensuite seulement le bouton rond.
        const low = a.getBoundingClientRect().bottom - 2;
        const below = els.filter(e => e === a || ($('#cc-card').contains(e) && e.getBoundingClientRect().top >= low));
        const n = Sp.pickNext(below.map(e => e.getBoundingClientRect()), below.indexOf(a), 'down');
        focusEl(n >= 0 ? below[n] : mine);
        return;
      }
      if (dir === 'up' && a === mine) { const to = els.filter(e => $('#cc-card').contains(e)); if (to.length) { focusEl(to.find(e => e.getAttribute('aria-pressed') === 'true') || to[0]); return; } }
    }
    // Gauche et droite : seulement les éléments de la même ligne (sinon « gauche » pouvait sauter sur un bouton situé plus bas).
    let pool = els;
    if (dir === 'left' || dir === 'right') {
      const cr = a.getBoundingClientRect();
      pool = els.filter(e => {
        if (e === a) return true;
        const r = e.getBoundingClientRect();
        return Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top) > Math.min(r.height, cr.height) * 0.3;
      });
    }
    const i = Sp.pickNext(pool.map(e => e.getBoundingClientRect()), pool.indexOf(a), dir);
    if (i >= 0) focusEl(pool[i]);
  }

  const TEXT_TYPES = /^(text|search|password|number|url|email|tel)$/;
  const isTyping = e => !!e && ((e.tagName === 'INPUT' && TEXT_TYPES.test(e.type)) || e.tagName === 'TEXTAREA');

  function clickFocused() {
    const e = document.activeElement;
    if (!e || e === document.body || e === $('#main')) { focusEl(defaultTarget(scopeEls())); return; }
    if (e.tagName === 'SELECT') {   // 1.4.10 : la liste d'un menu déroulant ne se commande pas à la manette : A passe au choix suivant
      if (C.device === 'pad') nextChoice(e); else { try { e.showPicker(); } catch (err) { /* pas pris en charge */ } }
      return;
    }
    if (isTyping(e)) { if (C.device === 'pad') oskForInput(e); return; }   // 1.4.12 : le clavier à l'écran
    e.click();
  }

  async function toggleFav(id) {
    const g = S.games.find(x => x.id === id);
    if (!g) return;
    const now = !g.favorite;
    C.lastTile = id;
    await call('updateGame', id, { favorite: now });
    await A.refresh();
    // 2.1.1 : le jeu change de place dans la liste (les favoris passent devant) : l'écran le suit, sinon la sélection reste hors de vue.
    requestAnimationFrame(() => { const a = document.activeElement; if (a && a.classList && a.classList.contains('c-tile') && a.dataset.id === id) focusEl(a, true); });
    toast(now ? '« ' + g.title + ' » ajouté aux favoris.' : '« ' + g.title + ' » retiré des favoris.');
  }

  // Le jeu visé : la tuile qui a le focus, sinon le jeu en grand (accueil) ou la fiche ouverte.
  function onMediaTile() {   // 1.3.5 : la sélection est dans la rangée « Multimédia »
    const a = document.activeElement;
    return !!(a && a.classList && a.classList.contains('mr-item'));
  }

  function targetGameId() {
    const a = document.activeElement;
    if (a && a.dataset && a.dataset.id) return a.dataset.id;
    if (S.view === 'home') return C.selId;
    if (S.view === 'game') return S.detailId;
    return null;
  }

  const fromView = () => (C.from === 'library' || C.from === 'collections' ? C.from : 'home');

  function goBack() {
    if (modalOpen()) { const x = modalEl().querySelector('.x-btn'); if (x) x.click(); return; }
    if (popEl()) { A.closeThemePop(true); return; }
    if (guideOpen()) { if (powerMenuOpen()) closePowerMenu(true); else closeGuide(); return; }
    if (chatDrop()) { A.closeChatMenu(true); return; }
    const a = document.activeElement;
    if (a && (isTyping(a) || a.tagName === 'SELECT')) { a.blur(); focusInitial(S.view); return; }
    if (S.view === 'game') { A.showView(fromView()); return; }
    if (S.view === 'radio') { A.showView('media'); return; }   // 2.1.5 : la radio est rangée dans « Multimédia »
    if (FULL_VIEWS.includes(S.view)) { A.showView(C.fullFrom === 'game' && S.games.some(g => g.id === S.detailId) ? 'game' : ['home', 'library', 'collections'].includes(C.fullFrom) ? C.fullFrom : 'home'); return; }   // Social / Boutique : retour là où on était
    if (S.view === 'roue') { A.showView('what'); return; }   // 1.1.2 : la roue est une page de « À quoi jouer ? »
    if (S.view === 'what') {   // le questionnaire en cours : Retour revient au début, puis à l'accueil
      const c = document.getElementById('wz-close');
      if (document.getElementById('wz') && c) { c.click(); focusInitial('what'); return; }
      A.showView('home'); return;
    }
    if (SHELL_VIEWS.includes(S.view)) {
      // Dans les réglages à droite, Retour revient d'abord à la liste de gauche ; depuis la liste, il revient aux Réglages.
      if (a && a.closest && a.closest('#c-pane')) { const r = curTab(); if (r) { focusEl(r); return; } }
      leaveSettings(); return;
    }
    if (S.view === 'collections' && C.coll) { leaveCollection(); return; }
    if (S.view === 'home') {
      if (C.tab !== homeTab()) { C.tab = homeTab(); C.selId = null; C.sig = ''; C.focusNav = null; A.showView('home'); return; }
      openGuide();   // sur l'accueil, Retour (B / Échap) ouvre le menu du bas
      return;
    }
    A.showView('home');   // bibliothèque, réglages, boutiques, téléchargements : retour à l'accueil
  }

  const KEY_SOUND = { up: 'move', down: 'move', left: 'move', right: 'move', ok: 'ok', back: 'back', lb: 'tab', rb: 'tab', lt: 'tab', rt: 'tab', x: 'ok', y: 'ok', menu: 'tab' };

  // ---------- Curseur à la manette (1.1.2, demandé) ----------
  // Stick droit enfoncé (R3), ou appui sur le pavé tactile Sony : un curseur apparaît. Stick gauche (ou pavé tactile) pour le déplacer,
  // A (ou le pavé) pour cliquer, B pour le quitter. Le stick droit continue de faire défiler la page ; la croix revient à la navigation habituelle.
  const pointerAllowed = () => !!Ptr && S.console && !FULL_VIEWS.includes(S.view) && S.view !== 'roue' && !launchOpen() && !document.documentElement.classList.contains('mt-busy');   // (la roue a son cadre : le curseur ne peut pas y cliquer)
  function showPointer() {
    if (!pointerAllowed() || Ptr.isOn()) return;
    Ptr.show(); paintHints(); pointerHover();
  }
  function hidePointer() {
    if (!Ptr || !Ptr.isOn()) return;
    Ptr.hide(); paintHints();
  }
  function pointerHover() {   // l'élément sous le curseur prend la sélection, comme à la souris
    const t = Ptr.under();
    if (t) hoverFocus(t);
  }
  function pointerClick() {
    const t = Ptr.under();
    if (!t) return;
    const el = t.closest(SEL);
    S.lastInput = Date.now();
    if (el && usable(el)) { focusEl(el); clickFocused(); } else t.click();
    Snd.play('ok');
  }
  // 1.1.3 (demandé) : pages web (Boutique, Social…) : la page est par-dessus Omni, le curseur est donc dessiné dans la page elle-même
  // (voir shop-view.js) ; ici seulement les ordres : montrer, déplacer, cliquer, défiler, retirer.
  const webPage = () => S.console && FULL_VIEWS.includes(S.view) && !launchOpen() && !panelDepth() && !modalOpen();
  // 1.3.2 (demandé) : menu « Réglages » des discussions, et page en plein écran (vidéo, partage d'écran).
  const chatDrop = () => (S.chatMenuOpen ? document.getElementById('chat-drop') : null);
  const webFull = () => !!S.shopFull && webPage();
  function webCursor(on) {
    if (!!C.webPtr === on) return;
    C.webPtr = on; C.webDx = 0; C.webDy = 0;
    call('webPointer', on ? 'show' : 'hide', 0, 0);
    paintHints();
  }
  function webMove(dx, dy) {   // les petits déplacements sont regroupés : une seule demande à la fois
    C.webDx += dx; C.webDy += dy;
    if (C.webBusy) return;
    const x = C.webDx, y = C.webDy;
    C.webDx = 0; C.webDy = 0; C.webBusy = true;
    Promise.resolve(call('webPointer', 'move', x, y)).catch(() => {}).then(() => { C.webBusy = false; });
  }
  function webKey(k) {
    if (k === 'cursor' || (k === 'touch' && !C.webPtr)) { webCursor(!C.webPtr); return true; }
    if (k === 'y') { webKeyboard(); Snd.play('ok'); return true; }
    if (!C.webPtr) return false;
    if (k === 'ok' || k === 'touch') { webClick(); Snd.play('ok'); return true; }
    if (k === 'back') { webCursor(false); Snd.play('back'); return true; }
    if (k === 'menu') { webCursor(false); return false; }
    if (k === 'lb' || k === 'rb') {   // 1.1.5 : on change de page, le curseur reste et réapparaît dans la nouvelle
      call('webPointer', 'hide', 0, 0);
      stepWebTab(k === 'rb' ? 1 : -1);
      setTimeout(() => { if (C.webPtr && webPage()) call('webPointer', 'show', 0, 0); }, 1500);
      return true;
    }
    return true;   // 1.1.4 (demandé) : curseur affiché, les boutons du haut attendent ; R3 ou B le retire
  }
  // Renvoie vrai si la touche concerne le curseur et a été traitée.
  function pointerKey(k) {
    if (webPage()) return webKey(k);
    if (C.webPtr) webCursor(false);
    if (!Ptr) return false;
    if (k === 'cursor') { if (Ptr.isOn()) hidePointer(); else showPointer(); return true; }
    if (k === 'touch') { if (Ptr.isOn()) pointerClick(); else showPointer(); return true; }
    if (!Ptr.isOn()) return false;
    if (k === 'ok') { pointerClick(); return true; }
    if (k === 'back') { hidePointer(); Snd.play('back'); return true; }
    if (/^(up|down|left|right)$/.test(k)) hidePointer();   // la croix revient à la navigation habituelle
    return false;
  }
  const wheelCursor = () => S.view === 'roue' && !!(window.OmniRoueHost && window.OmniRoueHost.cursorOn && window.OmniRoueHost.cursorOn());
  function pointerStick(now, lx, ly) {
    if (oskOpen()) return;
    const dt = C.ptrTs ? Math.min(50, now - C.ptrTs) : 16;
    C.ptrTs = now;
    if (wheelCursor()) {   // 1.1.4 : le curseur est dessiné dans le cadre de la roue
      const w = window.OmniPointer.velocity(lx, ly, window.innerWidth);
      if (w.x || w.y) { setDevice('pad'); S.lastInput = Date.now(); window.OmniRoueHost.move(w.x * dt / 1000, w.y * dt / 1000); }
      return;
    }
    if (C.webPtr) {
      if (!webPage()) { webCursor(false); return; }
      const w = window.OmniPointer.velocity(lx, ly, window.innerWidth);
      if (w.x || w.y) { setDevice('pad'); S.lastInput = Date.now(); webMove(w.x * dt / 1000, w.y * dt / 1000); }
      return;
    }
    if (!Ptr || !Ptr.isOn()) return;
    if (!pointerAllowed()) { hidePointer(); return; }
    const v = window.OmniPointer.velocity(lx, ly, window.innerWidth);
    if ((v.x || v.y) && Ptr.move(v.x * dt / 1000, v.y * dt / 1000)) { setDevice('pad'); S.lastInput = Date.now(); pointerHover(); }
  }
  // Pavé tactile Sony, sous Windows seulement (sous Linux, il fait déjà bouger la souris).
  const Touch = window.OmniTouchpad && /^Win/i.test(navigator.platform || '') ? window.OmniTouchpad.connect({
    hid: navigator.hid,
    navigator,   // 1.1.8 : manette Sony en Bluetooth, lue par Omni
    onMove: (dx, dy) => {
      // 1.1.8 : sur la « Roue des choix », le doigt déplace le curseur dessiné dans son cadre.
      if (S.view === 'roue') {
        if (S.winFocused === false || launchOpen() || panelDepth() || modalOpen() || !window.OmniRoueHost) return;
        const w = window.innerWidth / 1920 * 1.3;
        if (window.OmniRoueHost.touch(dx * w, dy * w)) { if (S.console) setDevice('pad'); S.lastInput = Date.now(); }
        return;
      }
      if (webPage() && S.winFocused !== false) {
        webCursor(true);
        webMove(dx * window.innerWidth / 1920 * 1.3, dy * window.innerWidth / 1920 * 1.3);
        return;
      }
      if (!pointerAllowed() || !document.hasFocus() || document.documentElement.classList.contains('game-running')) return;
      showPointer();
      const k = window.innerWidth / 1920 * 1.3;
      if (Ptr.move(dx * k, dy * k)) { setDevice('pad'); S.lastInput = Date.now(); pointerHover(); }
    }
  }) : null;
  if (Touch) Touch.listen();   // 1.1.8 : une manette restée en « rapports complets » est lue dès le démarrage, aussi en mode bureau

  // Une touche (clavier ou manette) : on l'exécute, puis on joue le petit son qui va avec.
  function act(k) {
    if (!S.console) return;
    S.lastInput = Date.now();   // la synchronisation silencieuse attend qu'on ait fini de naviguer
    if (oskOpen() && Osk.pad(k)) { const n = KEY_SOUND[k]; if (n) Snd.play(n); return; }   // clavier à l'écran ouvert : tout est pour lui
    if (window.OmniPlayer && window.OmniPlayer.isFull()) { window.OmniPlayer.pad(k); return; }   // 2.0.1 : lecteur de « Mes fichiers » ouvert en grand (réduit, 2.0.2 : la manette reste à Omni)
    // 1.1.2 : « Roue des choix » : les boutons vont à la roue (qui a ses propres sons) ; Start garde le menu d'Omni, et une fenêtre ouverte passe devant.
    if (S.view === 'roue' && k !== 'menu' && !launchOpen() && !panelDepth() && window.OmniRoueHost && window.OmniRoueHost.pad(k)) return;
    if (webFull()) {   // l'interface d'Omni est cachée derrière la page : B sort du plein écran, le reste ne doit rien actionner à l'aveugle
      if (k === 'back') { call('webFullExit'); Snd.play('back'); return; }
      if (!C.webPtr && !['cursor', 'touch', 'menu', 'lb', 'rb'].includes(k)) return;
    }
    if (pointerKey(k)) return;
    // 1.4.5 : sur la Lecture, tout va à sa page, sauf le Menu et, hors lecture, LB / RB (changer de page).
    if (S.view === 'lecture' && k !== 'menu' && !panelDepth() && !launchOpen() && (C.readingOn || C.lectureOsk || (k !== 'lb' && k !== 'rb'))) { call('lecturePad', k, 0, keyLabels()); return; }
    const before = document.activeElement;
    const panels = panelDepth();
    doAct(k);
    const name = KEY_SOUND[k];
    if (!name) return;
    // 1.1.2 : sons d'ouverture et de fermeture d'un panneau (seulement avec des sons enregistrés ; sinon le son habituel).
    const after = panelDepth();
    if (after > panels && Snd.play('open')) return;
    if (after < panels && Snd.play('close')) return;
    if (name === 'move' && document.activeElement === before) {
      if (!(before && before.type === 'range' && (k === 'left' || k === 'right'))) Snd.play('edge');   // contre un bord (un curseur qu'on règle n'en est pas un)
      return;
    }
    Snd.play(name, { dir: k === 'left' || k === 'up' ? -1 : k === 'right' || k === 'down' ? 1 : 0, key: k });
  }

  // Nombre de panneaux ouverts par-dessus la page (menu du bas, liste « Arrêt », fenêtre, clavier à l'écran, liste des thèmes).
  function panelDepth() { return (guideOpen() ? 1 : 0) + (powerMenuOpen() ? 1 : 0) + (modalOpen() ? 1 : 0) + (kbOpen() ? 1 : 0) + (popEl() ? 1 : 0) + (chatDrop() ? 1 : 0); }

  function stepRange(el, dir) {
    const min = Number(el.min) || 0, max = el.max === '' ? 100 : Number(el.max), step = Number(el.step) || 1;
    const v = Math.min(max, Math.max(min, Number(el.value) + dir * step));
    if (v === Number(el.value)) return;
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Le choix suivant d'un menu déroulant, sans ouvrir sa liste (après le dernier, on revient au premier).
  function nextChoice(el) {
    const all = Array.from(el.options), free = all.filter(x => !x.disabled);
    if (free.length < 2) return;
    el.selectedIndex = all.indexOf(free[(free.indexOf(el.options[el.selectedIndex]) + 1) % free.length]);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function doAct(k) {
    if (launchOpen()) { if (k === 'back') hideLaunch(true); return; }   // pendant l'animation de lancement, seule la touche Retour la ferme
    // 1.0 : sur un curseur (volume des sons), gauche et droite le règlent (manette : croix ou stick ; clavier : flèches) au lieu de changer d'élément.
    const ae = document.activeElement;
    if ((k === 'left' || k === 'right') && ae && ae.tagName === 'INPUT' && ae.type === 'range') { stepRange(ae, k === 'right' ? 1 : -1); return; }
    if (kbOpen()) {
      if (k === 'back' || k === 'menu') closeKeyboard();
      else if (k === 'ok') clickFocused();
      else if (k === 'x') typeKey('back');
      else if (k === 'y') typeKey('space');
      else if (/^(up|down|left|right)$/.test(k)) { C.kbArrow = true; move(k); }
      return;
    }
    if (modalOpen()) {
      if (k === 'back') goBack();
      else if (k === 'y' && $('#save-keep')) { $('#save-keep').checked = !$('#save-keep').checked; C.hintSig = ''; paintHints(); }   // 2.1.7
      else if (k === 'ok') clickFocused();
      else if (/^(up|down|left|right)$/.test(k)) move(k);
      else if ((k === 'lb' || k === 'rb') && whatOpen()) {
        // « À quoi jouer ? » fait partie du cycle L1 / R1 : on le quitte et on passe à la section d'à côté.
        const i = Math.max(0, SECTIONS.indexOf('what'));
        const to = SECTIONS[(i + (k === 'rb' ? 1 : -1) + SECTIONS.length) % SECTIONS.length];
        const closeBtn = document.getElementById('wz-close');
        if (closeBtn) closeBtn.click();
        goSection(to);
      }
      return;
    }
    if (guideOpen()) {
      if (k === 'back') { if (powerMenuOpen()) closePowerMenu(true); else closeGuide(); }
      else if (k === 'menu') closeGuide();
      else if (k === 'ok') clickFocused();
      else if (/^(up|down|left|right)$/.test(k)) move(k);
      else if ((k === 'lb' || k === 'rb') && $('#c-guide.sg') && C.sideStep) C.sideStep(k === 'rb' ? 1 : -1);
      else if (C.ccApi && C.ccSel === 'sound' && (k === 'lb' || k === 'rb')) C.ccApi.stepVol(k === 'rb' ? 1 : -1);   // 1.0 : LB / RB règlent le volume quand la carte « Son » est affichée
      else if (C.ccApi && C.ccSel === 'sound' && k === 'x') C.ccApi.toggleMute();
      return;
    }
    if (chatDrop()) {   // 1.3.2 : menu « Réglages » des discussions : la croix s'y promène, A valide, B le ferme
      if (k === 'back') goBack();
      else if (k === 'ok') clickFocused();
      else if (/^(up|down|left|right)$/.test(k)) move(k);
      else if (k === 'menu') openGuide();
      return;
    }
    if (/^(up|down|left|right)$/.test(k)) move(k);
    else if (k === 'ok') clickFocused();
    else if (k === 'back') goBack();
    else if (k === 'menu') openGuide();
    else if (k === 'lb') stepTab(-1);
    else if (k === 'rb') stepTab(1);
    else if (onMediaTile() && /^(x|y|lt|rt)$/.test(k)) return;   // 1.3.5 : sur une vignette Multimédia, ces boutons ne touchent pas au jeu choisi
    else if ((k === 'lt' || k === 'rt') && S.view === 'game') detailTab(k === 'rt' ? 1 : -1);   // 1.4.5 (maquette) : LT / RT = onglet de la fiche
    else if (k === 'lt') jump(-1);
    else if (k === 'rt') jump(1);
    else if (k === 'x' && S.view === 'what') { const b = $('#wz-skip') || $('#wz-next'); if (b) b.click(); }   // 1.4.5 (maquette) : X passe la question
    else if (k === 'x' && S.view === 'social') { const b = $('#social-friends-toggle'); if (b) b.click(); }   // 1.4.16 (demandé) : amis Steam cachés ou affichés
    else if (k === 'x' && S.view === 'cartes') { const b = $('#omc-qr'); if (b) b.click(); }   // 2.0 (demandé) : QR code du téléphone
    else if (k === 'x' && S.view === 'radio') { const q = $('#radio-q'); if (q) { focusEl(q); if (C.device === 'pad') oskForInput(q); } }   // 2.1.5 : chercher une radio
    else if (k === 'x') { if (S.view === 'home') openDetails(targetGameId()); else if (S.view === 'library') openFilters(); }
    else if (k === 'y' && S.view === 'media') { const b = $('#media-rank'); if (b) b.click(); }   // 1.4.5 (maquette) : Y range les plateformes
    else if (k === 'y' && S.view === 'radio') { const a = document.activeElement; if (window.OmniRadio) window.OmniRadio.favoriteFocused(a && a.dataset ? a.dataset.radio : ''); }
    else if (k === 'y') { const id = targetGameId(); if (id && ['home', 'library', 'game'].includes(S.view)) toggleFav(id); }
  }

  // Clavier
  // 0.40.2 : on retient les lettres vraiment écrites sur les touches (disposition AZERTY ou QWERTY) pour afficher « A · E » ou « Q · E » dans l'aide.
  if (KB) {
    KB.load();
    document.addEventListener('keydown', (e) => KB.learn(e), true);
    KB.onChange(() => { C.hintSig = ''; if (S.console) { paintHints(); paintBtnKeys(); } });
  }
  // 0.39 : Ctrl+F ouvre la recherche (depuis l'accueil, Omni passe d'abord à la Bibliothèque) ; si elle est déjà ouverte, elle reste là.
  document.addEventListener('keydown', (e) => {
    if (!S.console || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !/^f$/i.test(e.key)) return;
    e.preventDefault();
    if (kbOpen() || modalOpen() || guideOpen() || launchOpen() || isTyping(e.target)) return;
    if (!['home', 'library', 'collections'].includes(S.view)) return;
    setDevice('kbd');
    if (S.view === 'library') { openKeyboard(); return; }
    A.showView('library');
    requestAnimationFrame(() => openKeyboard());   // après l'ouverture de la page (qui place elle-même le focus)
  });

  document.addEventListener('keydown', (e) => {
    if (!S.console || e.ctrlKey || e.altKey || e.metaKey) return;
    if (popEl() && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;   // la liste des thèmes gère elle-même ses flèches
    const t = e.target;
    const typing = isTyping(t);
    const select = t && t.tagName === 'SELECT';
    let k = null;
    // Clavier à l'écran ouvert : les touches du clavier physique tapent directement (Retour arrière efface, Entrée valide).
    if (kbOpen()) {
      const vk = VK.fromEvent(e);
      if (vk) { e.preventDefault(); setDevice('kbd'); C.kbArrow = false; typeKey(vk); return; }
      if (e.key === 'Enter') {
        e.preventDefault(); setDevice('kbd');
        const f = document.activeElement;
        if (C.kbArrow && f && f.classList && f.classList.contains('kb-key')) f.click(); else closeKeyboard();
        return;
      }
    } else if (!typing && !select && e.key === '/' && S.view === 'library' && !modalOpen() && !guideOpen() && !launchOpen()) {
      e.preventDefault(); setDevice('kbd'); openKeyboard(); return;   // « / » : ouvre la recherche
    }
    if (!typing && !select && e.shiftKey && /^[a-zA-Z]$/.test(e.key) && azActive()) {
      e.preventDefault();
      setDevice('kbd');
      if (letterTo(e.key.toUpperCase())) Snd.play('move');
      return;
    }
    if (e.key === 'Escape') k = 'back';
    else if (!typing && !select) {
      if (e.key === 'ArrowUp') k = 'up';
      else if (e.key === 'ArrowDown') k = 'down';
      else if (e.key === 'ArrowLeft') k = 'left';
      else if (e.key === 'ArrowRight') k = 'right';
      else if (e.key === 'Backspace') k = 'back';
      else if (e.key === 'f' || e.key === 'F') k = 'y';
      else if (e.key === 'd' || e.key === 'D') k = 'x';
      else if (KB && KB.is('lb', e)) k = 'lb';   // 0.40.2 : par la position de la touche (« A » en AZERTY, « Q » en QWERTY)
      else if (KB && KB.is('rb', e)) k = 'rb';
      else if (e.key === 'PageUp') k = 'lt';
      else if (e.key === 'PageDown') k = 'rt';
      else if (e.key === 'm' || e.key === 'M' || e.key === 'c' || e.key === 'C') k = 'menu';
      else if (e.key === 'Enter' && t && t.tagName === 'INPUT' && /^(checkbox|radio)$/.test(t.type)) { e.preventDefault(); t.click(); setDevice('kbd'); return; }
    }
    if (!k) return;
    setDevice('kbd');
    e.preventDefault();
    act(k);
  });

  // Manette (Gamepad API, boutons « standard » : A=0, B=1, X=2, Y=3, LB=4, RB=5, LT=6, RT=7, Menu=9 ou Guide=16, croix=12 à 15)
  // 1.1.2 : 11 = stick droit enfoncé (R3), 17 = appui sur le pavé tactile Sony : le curseur.
  const BTN = { 0: 'ok', 1: 'back', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 9: 'menu', 11: 'cursor', 16: 'menu', 17: 'touch', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
  // 1.1.3 (accessibilité) : les rôles des boutons peuvent être échangés (Options › Accessibilité).
  const PM = window.OmniPadMap;
  let padSig = '', padTable = BTN;
  function btnTable() {
    const map = S.settings && S.settings.padMap;
    const sig = map ? JSON.stringify(map) : '';
    if (sig !== padSig) { padSig = sig; padTable = PM && map && !PM.isDefault(map) ? PM.table(BTN, map) : BTN; C.hintSig = ''; }
    return padTable;
  }
  const PAD_KEYS = ['ok', 'back', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'menu', 'cursor', 'touch', 'up', 'down', 'left', 'right'];

  // 2.0.3 : pendant la lecture, la manette peut arriver par la page de lecture (voir src/lecture/padrelay.js). On la réunit à celle qu'Omni lit.
  function withRelay(pads) {
    const r = C.relay;
    if (!r || performance.now() - r.at > 150) return pads;
    const all = pads.slice();
    for (const q of r.pads) {
      const buttons = q.buttons.map(v => ({ pressed: !!v, value: v ? 1 : 0 }));
      const i = all.findIndex(p => p && p.index === q.index && p.id === q.id);
      if (i < 0) { all.push({ index: q.index, id: q.id, mapping: q.mapping, connected: true, buttons, axes: q.axes }); continue; }
      const p = all[i];
      all[i] = { index: p.index, id: p.id, mapping: p.mapping, connected: true,
        buttons: buttons.map((b, k) => (b.pressed || !p.buttons[k] ? b : p.buttons[k])),
        axes: q.axes.map((v, k) => (Math.abs(v) > Math.abs(p.axes[k] || 0) ? v : p.axes[k] || 0)) };
    }
    return all;
  }
  function relayPad(pads) {
    if (!Array.isArray(pads)) return;
    C.relay = { pads: pads.filter(q => q && Array.isArray(q.buttons) && Array.isArray(q.axes)), at: performance.now() };
    // Si la boucle d'Omni est en pause (écran recouvert), la manette est traitée ici.
    if (S.console && performance.now() - (C.lastStep || 0) > 100) padStep(performance.now());
  }

  function readPad() {
    const out = { down: {}, found: '', ids: [], active: '', ry: 0, rx: 0, lx: 0, ly: 0, touched: false };
    let pads = [];
    try { pads = Array.from((navigator.getGamepads && navigator.getGamepads()) || []); } catch (e) { pads = []; }
    pads = withRelay(pads);
    out.touched = PF.anyTouched(pads);
    const act = PF.activePad(pads);
    if (act) out.active = String(act.id || 'manette');
    for (const p of PF.realPads(pads)) {
      out.found = out.found || String(p.id || 'manette');
      out.ids.push(String(p.id || 'manette'));
      const T = btnTable();
      for (const i of Object.keys(T)) { const b = p.buttons && p.buttons[i]; if (b && (b.pressed || b.value > 0.6)) out.down[T[i]] = true; }
      const ax = (p.axes && p.axes[0]) || 0;
      const ay = (p.axes && p.axes[1]) || 0;
      if (Math.hypot(ax, ay) > Math.hypot(out.lx, out.ly)) { out.lx = ax; out.ly = ay; }
      if (!(Ptr && Ptr.isOn()) && !wheelCursor() && !C.webPtr) {   // curseur affiché : le stick gauche le déplace, il ne change pas de case
        if (ax < -0.6) out.down.left = true;
        if (ax > 0.6) out.down.right = true;
        if (ay < -0.6) out.down.up = true;
        if (ay > 0.6) out.down.down = true;
      }
      const ry = (p.axes && p.axes[3]) || 0;   // stick droit, vertical
      if (Math.abs(ry) > Math.abs(out.ry)) out.ry = ry;
      const rx = (p.axes && p.axes[2]) || 0;   // stick droit, horizontal : saut de lettre
      if (Math.abs(rx) > Math.abs(out.rx)) out.rx = rx;
    }
    return out;
  }

  // Page qui défile avec le stick droit (réglage « Défilement avec le stick droit » : normal, inversé ou désactivé).
  function scrollerIn(root) {
    if (!root) return null;
    const cands = [root].concat(Array.from(root.querySelectorAll('*')));
    return cands.find(e => e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) || null;
  }

  function stickScroll(now, ry) {
    const dt = C.stickTs ? Math.min(50, now - C.stickTs) : 16;
    C.stickTs = now;
    const mode = (S.settings && S.settings.consoleStick) || 'normal';
    if (mode === 'off' || Math.abs(ry) < 0.2) { C.stickAcc = 0; return; }
    setDevice('pad');
    const free = !modalOpen() && !guideOpen();
    if (free && S.view === 'home') return;   // l'accueil ne défile pas
    const mag = (Math.abs(ry) - 0.2) / 0.8;
    const sign = (ry > 0 ? 1 : -1) * (mode === 'inverted' ? -1 : 1);   // normal : stick vers le bas = la page descend
    C.stickAcc += sign * mag * mag * 1500 * dt / 1000;
    const px = Math.trunc(C.stickAcc);
    if (!px) return;
    C.stickAcc -= px;
    if (webPage()) { call('webPointer', 'scroll', px); return; }   // 1.1.3 : le stick droit fait défiler la page web
    if (free && S.view === 'lecture') { call('lecturePad', 'scroll', px); return; }   // 1.4.5 : le stick droit fait défiler la lecture
    const box = modalOpen() ? scrollerIn(modalEl()) : guideOpen() ? scrollerIn(guideEl()) : null;
    if (box) box.scrollTop += px;
    else if (free) { const sp = shellOn() && $('#c-pane'); if (sp) sp.scrollTop += px; else window.scrollBy(0, px); }
  }

  // Si la fenêtre n'a pas le focus clavier (par exemple au retour d'une boutique), l'interface n'affiche plus l'élément sélectionné :
  // au premier appui de la manette on le redemande au programme.
  function askFocus(now) {
    // 2.0.3 : pendant la lecture, la page affichée garde la main (c'est elle qui transmet la manette), sauf si un menu d'Omni est ouvert.
    if (C.readingOn && S.view === 'lecture' && !panelDepth()) return;
    if (document.hasFocus() || now - C.lastFocusCall < 600) return;
    C.lastFocusCall = now;
    call('focusMain');
  }

  window.addEventListener('focus', () => {
    if (!S.console) return;
    const a = document.activeElement;
    if (!a || a === document.body) focusInitial(S.view);
    hintsSoon();
  });

  function tickPad(ts) {
    if (!S.console) { C.raf = 0; return; }
    // La boucle de la manette suit la fréquence de l'écran où se trouve la fenêtre (60 Hz → 60 relevés par seconde…), pas celle du moteur d'affichage.
    if (typeof ts === 'number' && A.pacer && !A.pacer.due(ts)) { C.raf = requestAnimationFrame(tickPad); return; }
    padStep(typeof ts === 'number' ? ts : performance.now());
    C.raf = requestAnimationFrame(tickPad);
  }

  // Un relevé de la manette : boutons, sticks, sécurités.
  function padStep(now) {
    C.lastStep = now;
    const { down, found, ids, active, ry, rx, lx, ly, touched } = readPad();
    const before = glyphFamily();
    C.padIds = ids;
    if (found !== C.padId) { C.padId = found; if (!found && C.device === 'pad') setDevice('kbd'); updatePadText(); }
    if (active && active !== C.activeId) C.activeId = active;      // une autre manette vient d'être utilisée
    if (glyphFamily() !== before) refreshGlyphs();                 // Xbox → Sony → Switch… : les icônes suivent sans attendre un autre événement
    syncGuard(now);
    if ((guard && guard.suspended(now)) || document.documentElement.classList.contains('mt-busy') || window.OmniPadCapture) {   // 1.1.3 : choix d'un bouton dans les Options
      // Jeu en cours (ou transition entre les modes à l'écran : la manette ne fait rien dessous) / fenêtre pas devant / 500 ms de sécurité : rien n'est exécuté. Les boutons encore enfoncés sont « consommés » :
      // ils ne déclencheront rien tant qu'ils n'ont pas été relâchés.
      C.stickAcc = 0; C.stickTs = 0; C.ptrTs = 0;
      hidePointer();
      const eaten = {};
      for (const k of Object.keys(down)) eaten[k] = { t: Infinity, last: Infinity };
      C.held = eaten;
      return;
    }
    if (touched) setDevice('pad');   // n'importe quel bouton ou stick de la manette : on passe en mode manette (et on affiche ses boutons)
    // 1.1.4 : « Changer » un raccourci clavier : à la manette on ne peut pas taper la combinaison, le premier bouton annule.
    if (typeof window.OmniKeyCapture === 'function') {
      const fresh = Object.keys(down).filter(k => !C.held[k]);
      if (fresh.length) { window.OmniKeyCapture(); for (const k of fresh) C.held[k] = { t: Infinity, last: Infinity }; }
    }
    stickScroll(now, ry);
    pointerStick(now, lx, ly);
    // Saut alphabétique : stick droit poussé à gauche / à droite (bibliothèque et collections), une lettre toutes les 260 ms.
    if (Math.abs(rx) > 0.7 && azActive()) {
      if (!C.azTs || now - C.azTs > 260) { C.azTs = now; setDevice('pad'); if (letterStep(rx > 0 ? 1 : -1)) Snd.play('move'); }
    } else if (Math.abs(rx) < 0.3) C.azTs = 0;
    for (const k of PAD_KEYS) {
      if (down[k]) {
        const st = C.held[k];
        if (!st) { C.held[k] = { t: now, last: now }; setDevice('pad'); askFocus(now); act(k); }
        else if (/^(up|down|left|right)$/.test(k) && now - st.t > 420 && now - st.last > 120) { st.last = now; act(k); }
        // LT / RT maintenus : on défile les lettres (la première pression a déjà sauté d'une page)
        else if ((k === 'lt' || k === 'rt') && st.t !== Infinity && now - st.t > 480 && now - st.last > 230 && azActive()) { st.last = now; st.letters = true; if (letterStep(k === 'rt' ? 1 : -1)) Snd.play('move'); }
      } else delete C.held[k];
    }
  }

  function startPad() {
    if (Touch) Touch.refresh();
    // Les boutons déjà enfoncés à l'ouverture (par exemple le A qui vient de valider) ne comptent pas.
    C.held = {};
    for (const k of Object.keys(readPad().down)) C.held[k] = { t: Infinity, last: Infinity };
    if (!C.raf) C.raf = requestAnimationFrame(tickPad);
  }

  window.addEventListener('gamepadconnected', (e) => {
    if (!PF.isGamepad(e.gamepad)) return;   // un casque ou un clavier qui se déclare « manette » n'est pas une manette
    C.padId = String(e.gamepad && e.gamepad.id || 'manette');
    C.activeId = C.padId;              // la manette qu'on vient de brancher est celle qu'on va utiliser
    C.padIds = readPad().ids;
    updatePadText();
    refreshGlyphs();
    if (S.console) toast('Manette détectée.');
  });
  window.addEventListener('gamepaddisconnected', () => { const r = readPad(); C.padId = r.found; C.padIds = r.ids; if (!r.ids.includes(C.activeId)) C.activeId = ''; if (!C.padId && C.device === 'pad') setDevice('kbd'); updatePadText(); refreshGlyphs(); });

  // 0.39 : à la souris, l'élément survolé prend la sélection (le même contour que au clavier ou à la manette), donc un clic et les flèches repartent de là.
  // Seulement quand la souris bouge vraiment ; jamais pendant une saisie ; jamais sur la ligne de jeux de l'accueil (elle se recentre toute seule :
  // la sélectionner au survol la ferait fuir sous le curseur) ; seulement dans la zone active (fenêtre ouverte, clavier à l'écran, guide, ou page).
  function hoverFocus(t) {
    if (!t || !t.closest || launchOpen()) return;
    const el = t.closest(SEL);
    if (!el || el === document.activeElement || el.classList.contains('r-tile') || el.classList.contains('m-tile') || el.tagName === 'SELECT' || isTyping(el) || !usable(el)) return;
    const a = document.activeElement;
    if (a && (isTyping(a) || a.tagName === 'SELECT')) return;
    const modal = modalEl(), kb = kbEl(), guide = guideEl();
    const roots = modal ? [modal] : kb ? [kb] : popEl() ? [popEl()] : guide ? [powerMenuOpen() ? powerMenuEl() : guide] : [$('#side'), $('#main')];
    if (!roots.some(r => r && r.contains(el))) return;
    el.focus({ preventScroll: true });
  }

  // Clavier et souris : la moindre touche (hors Maj / Ctrl / Alt seuls), un vrai déplacement de la souris, un clic ou la molette
  // repassent en mode « clavier / souris ». Les mouvements immobiles que le navigateur invente quand la page change sous le curseur ne comptent pas.
  const pointerWatch = PF.createPointerWatch(4);
  document.addEventListener('keydown', (e) => { if (S.console && PF.isRealKey(e.key)) setDevice('kbd'); }, true);
  document.addEventListener('pointermove', (e) => { if (S.console && e.pointerType !== 'touch' && pointerWatch.moved(e.screenX, e.screenY)) { hidePointer(); setDevice('kbd'); hoverFocus(e.target); } }, true);
  document.addEventListener('pointerdown', (e) => { if (S.console && e.pointerType !== 'touch') { pointerWatch.moved(e.screenX, e.screenY); setDevice('kbd'); } }, true);
  document.addEventListener('wheel', () => { if (S.console) setDevice('kbd'); }, { capture: true, passive: true });

  // ---------- Branchement sur app.js ----------

  // Un jeu démarre ou se ferme / la fenêtre passe devant ou derrière : le texte de la manette et les boutons de sortie suivent.
  function paintLocks() { /* depuis la 0.30 : plus de bouton grisé, Omni demande une confirmation (voir leave) */ }
  hooks.glyphs = () => { C.hintSig = ''; paintHints(); };
  hooks.keyChip = k => { const el = keyChip(k); el.dataset.k = k; return el; };   // 1.4.16 : une touche dessinée dans une page (suit la manette)
  hooks.padFamily = () => glyphFamily();   // 1.1.2 : les icônes de manette de la « Roue des choix »
  hooks.lang = (l) => { if (KB && KB.force) KB.force(l === 'en-US' ? 'qwerty' : null); C.hintSig = ''; if (S.console) paintHints(); };   // 1.0 : en anglais, l'aide du clavier affiche Q·E
  hooks.game = () => { if (!S.console) return; paintLocks(); updatePadText(); };
  hooks.focus = () => { if (!S.console) return; syncGuard(performance.now()); updatePadText(); };

  hooks.view = (view) => {
    const main = $('#main');
    if (view !== 'home') document.documentElement.classList.remove('c-home-force');
    main.classList.remove('c-page', 'c-home', 'c-opts', 'c-what');   // 0.40.2 : « c-opts » (réglages) ne doit pas rester sur les autres pages, sinon la Bibliothèque descend
    main.classList.remove('c-roue', 'c-fav', 'c-cartes', 'c-lecture');
    closeGuide(true);
    C.more = null;
    const prev = C.cur;
    C.cur = view;
    // Social et Boutique : pages web sur tout l'écran, avec une barre « Retour » à la place de la barre du haut (la manette n'écrit pas dans ces pages : souris et clavier).
    const full = FULL_VIEWS.includes(view);
    if (C.webPtr) webCursor(false);   // la page change : le curseur dessiné dans l'ancienne page s'en va
    document.documentElement.classList.toggle('c-fullpage', full);
    document.documentElement.classList.toggle('c-noside', SHELL_VIEWS.includes(view));   // 1.4.16 (maquettes) : pas de barre du haut sur les Options
    if (full) {
      if (!FULL_VIEWS.includes(prev)) C.fullFrom = prev;
      main.appendChild(h('div', { class: 'c-backbar', id: 'c-backbar' },
        h('button', { type: 'button', class: 'btn c-backbtn', id: 'c-bar-back', onclick: () => goBack() }, icon('back', 24), 'Retour'),
        h('span', { class: 'c-bartitle display' }, view === 'social' ? 'Social' : view === 'instant' ? 'Instant Gaming' : view === 'discord' ? 'Discord' : 'Boutique'),
        h('span', { class: 'c-barhint' }, view === 'social' ? 'Manette : R3 pour le curseur, X pour les amis, Y pour le clavier, stick droit pour défiler' : 'Manette : R3 pour le curseur, Y pour le clavier, stick droit pour défiler'),
        h('span', { class: 'c-barhint' }, 'Souris et clavier · ' + keyName('menu') + ' : menu')));
    }
    if (view === 'game' && (prev === 'home' || prev === 'library' || prev === 'collections')) C.from = prev;
    if (SHELL_VIEWS.includes(view)) { C.setView = view; if (!SHELL_VIEWS.includes(prev)) C.setFrom = FULL_VIEWS.includes(prev) ? C.fullFrom : prev; }
    const art = view === 'home' || view === 'game';
    if (art && !document.documentElement.classList.contains('on-art')) dropStaleBackdrop(view === 'game' ? S.detailId : C.selId);
    document.documentElement.classList.toggle('on-art', art);
    let handled = true;
    if (view === 'home') { main.classList.add('c-home'); buildHome(); }
    else if (view === 'library') { main.classList.add('c-page'); buildLibrary(); }
    else if (view === 'collections') { main.classList.add('c-page'); buildCollections(); }
    else if (view === 'game') { main.classList.add('c-page'); renderDetail(); }
    else if (view === 'downloads') { main.classList.add('c-page'); handled = false; }   // 1.0.2 (demandé) : « Téléchargements » est une page (dessinée par app.js, comme « À quoi jouer ? »)
    else if (view === 'foryou') { main.classList.add('c-page'); handled = false; }   // 1.1.3 : « Pour toi » (dessinée par extras.js)
    else if (view === 'media') { main.classList.add('c-page'); handled = false; }   // 1.3.5 : « Multimédia » (dessinée par media.js)
    else if (view === 'radio') { main.classList.add('c-page'); handled = false; }   // 2.1.5 : « Radio » (dessinée par radio.js)
    else if (view === 'cartes') { main.classList.add('c-page', 'c-cartes'); handled = false; }   // 1.4.5 : « Cartes » (dessinée par bureau.js et cartes.js)
    else if (view === 'lecture') { main.classList.add('c-page', 'c-lecture'); handled = false; }   // 1.4.5 : « Lecture » (la page est posée par le programme)
    else if (view === 'what') { main.classList.add('c-page', 'c-what'); handled = false; }   // 0.40.2 : « À quoi jouer ? » est une page (dessinée par app.js, comme au bureau)
    else if (view === 'roue') { main.classList.add('c-page', 'c-roue'); handled = false; }   // 1.1.2 : « Roue des choix » (voir roue-host.js)
    else handled = false;
    paintHints();
    paintNotifDot();
    requestAnimationFrame(() => { addSettingsShell(view); focusInitial(view); });
    return handled;
  };

  hooks.cats = () => { if (hooks.update) hooks.update(S.view); };   // une catégorie vient de changer : on redessine la page affichée

  hooks.update = (view) => {
    if (view === 'home') { updateHome(); return true; }
    if (view === 'library') { updateLibrary(); return true; }
    if (view === 'collections') { updateCollections(); return true; }
    if (view === 'game') {
      const id = document.activeElement && document.activeElement.id;
      clear($('#main'));
      renderDetail();
      const same = id && document.getElementById(id);
      if (same && !same.disabled) same.focus({ preventScroll: true }); else focusInitial('game');
      return true;
    }
    return false;
  };

  const VEIL_IN_MS = 420;     // fondu vers le voile
  const VEIL_HOLD_MS = 550;   // le voile reste complet au moins ce temps (le logo se laisse lire)
  const VEIL_OUT_MS = 700;    // fondu de sortie

  // Logo (défini une fois dans index.html, symbole « omni-mark »).
  function logoMark(px) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'logo-mark'); s.setAttribute('width', String(px)); s.setAttribute('height', String(px));
    s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#omni-mark'); s.appendChild(u);
    return s;
  }

  // Transition bureau <-> console : fondu vers le fond, le nom de l'application et le mode s'affichent un instant,
  // pendant que la fenêtre change de taille en coulisses, puis la nouvelle disposition apparaît en douceur.
  function coverScreen(on) {
    const el = h('div', { id: 'mode-veil', class: 'mode-veil', 'aria-hidden': 'true' },
      h('div', { class: 'mv-box' }, logoMark(104), h('div', { class: 'mv-name display' }, 'Omni'), h('div', { class: 'mv-mode' }, on ? 'Mode console' : 'Mode bureau')));
    document.body.appendChild(el);
    el.getBoundingClientRect();   // sans ce calcul, le navigateur n'anime pas l'apparition
    el.classList.add('on');
    return {
      covered: new Promise(res => setTimeout(res, VEIL_IN_MS)),
      coveredAt: Date.now() + VEIL_IN_MS,
      reveal() {
        document.documentElement.classList.add('mode-reveal');
        el.classList.remove('on');
        setTimeout(() => { el.remove(); document.documentElement.classList.remove('mode-reveal'); }, VEIL_OUT_MS + 80);
      }
    };
  }

  // 0.40 : la transition entre les modes : le logo d'Omni se trace, le satellite tourne, signature sonore de 3 s (shared/modetransition.js).
  // L'interrupteur « Animation entre le mode bureau et le mode console » la coupe ; sans elle (animations réduites, ou si elle ne peut pas démarrer), seul l'ancien petit voile ci-dessous sert de secours.
  const MT = window.OmniModeTransition
    ? window.OmniModeTransition.create({
      document, window, AudioContext: window.AudioContext || window.webkitAudioContext,
      getLevel: () => (window.LudoSound ? window.LudoSound.volumeToLevel(window.LudoSound.cleanVolume(S.settings && S.settings.consoleVolume, S.settings && S.settings.consoleSound)) : 'medium'), getSpeed: () => S.settings && S.settings.transitionSpeed
    })
    : null;
  const calmMotion = () => reducedMotion() || document.documentElement.classList.contains('a11y-calm');
  hooks.previewTransition = () => { if (!MT || MT.busy() || calmMotion()) return false; MT.start(S.console ? 'desktop' : 'console'); return true; };   // bouton « Voir la transition » (aucun changement de mode)
  hooks.testTransitionSound = () => !!MT && MT.testSound(S.console ? 'desktop' : 'console');

  async function enterWithSignature(on) {
    const run = MT.start(on ? 'console' : 'desktop');
    await run.covered;                       // la scène est cachée : on peut changer de mode
    const changing = switchMode(on);
    run.hold(changing);                      // le logo reste à l'écran tant que le changement n'est pas fini
    try { await changing; await run.opening; }
    finally {
      document.documentElement.classList.add('mode-reveal');   // la nouvelle disposition « s'ouvre » (même effet que l'ancien voile)
      setTimeout(() => document.documentElement.classList.remove('mode-reveal'), 900);
    }
  }

  hooks.enter = async (on, opts) => {
    const instant = !!(opts && opts.instant);
    if (!instant && MT && S.settings.modeTransition !== false && !calmMotion()) { await enterWithSignature(on); return; }
    const veil = !instant && S.settings.modeTransition !== false && !reducedMotion() ? coverScreen(on) : null;
    if (!instant) Snd.play(on ? 'enter' : 'leave');
    if (veil) await veil.covered;
    try {
      await switchMode(on);
      if (veil) { const rest = VEIL_HOLD_MS - (Date.now() - veil.coveredAt); if (rest > 0) await new Promise(res => setTimeout(res, rest)); }
    } finally { if (veil) veil.reveal(); }
  };

  // 1.4.5 (maquette) : la première fois en mode console, Omni demande le style (PS5 ou Xbox) ; jamais par-dessus une autre fenêtre ou l'écran de bienvenue.
  function askStyle() {
    clearTimeout(C.styleTimer);
    if (!S.console || (S.settings && S.settings.consoleStyle) || !A.openStylePick) return;
    if (modalOpen() || guideOpen() || launchOpen() || document.documentElement.classList.contains('mt-busy') || document.documentElement.classList.contains('onb-open')) { C.styleTimer = setTimeout(askStyle, 800); return; }
    A.openStylePick();
  }

  async function switchMode(on) {
    S.console = on;
    A.applyTheme();   // 0.40.2 : le mode console a ses propres thèmes (Sombre / Clair PS5 et Xbox) : on réapplique celui qui convient
    A.redrawThemeDots();   // 1.1.2 : et les pastilles du bureau suivent
    document.documentElement.classList.toggle('console', on);
    $('#btn-console').hidden = on;
    $('#btn-desktop').hidden = !on;
    S.filter = F.blankFilter();
    S.visible = A.PAGE_SIZE;
    C.tab = homeTab();
    C.pill = 'all';
    C.lastTile = null;
    C.selId = null;
    C.sig = '';
    C.from = 'home';
    C.cur = '';
    closeGuide(true);
    if (on) refreshScreens();
    try {
      const r = await call('consoleMode', on);
      if (r && r.ok === false) toast(r.message || 'Le plein écran n\'a pas pu être changé.', true);
    } catch (e) { /* le mode s'affiche quand même */ }
    if (on) {
      buildTopRight();
      updateClock();
      updatePadText();
      if (!C.clock) C.clock = setInterval(updateClock, 15000);
      startBattery();
      startPad();
    } else {
      document.documentElement.classList.remove('on-art', 'c-fullpage', 'c-noside');
      $('#main').classList.remove('c-page', 'c-home', 'c-opts', 'c-what');
      $('#main').classList.remove('c-roue');
      if (C.clock) { clearInterval(C.clock); C.clock = 0; }
      stopBattery();
    }
    paintHints();
    let view = on ? 'home' : (S.view === 'home' ? 'library' : S.view);
    if (view === 'game' && !S.games.some(g => g.id === S.detailId)) view = 'library';
    A.showView(view, { silent: on });
    A.renderChrome();
    if (on) C.styleTimer = setTimeout(askStyle, 900);
  }

  // 1.4.5 : « Lecture » est une page à part, qui ne connaît pas la manette : Omni lui donne les noms des boutons et lui passe les appuis.
  const keyLabels = () => ({ scroll: C.device === 'pad' ? 'Stick' : '↑↓', lb: keyName('lb'), rb: keyName('rb'), y: keyName('y'), back: keyName('back'), ok: keyName('ok') });
  window.OmniConsole = { keyLabels };
  if (window.api && window.api.onLecture) window.api.onLecture(ev => { if (ev && ev.type === 'pad') relayPad(ev.pads); if (ev && ev.type === 'reading') C.readingOn = !!ev.on; if (ev && ev.type === 'osk') C.lectureOsk = !!ev.on; });

  $('#btn-console').addEventListener('click', () => A.setConsole(true));
  $('#btn-desktop').addEventListener('click', () => leave({ title: 'Quitter le mode console ?', text: 'Le jeu reste ouvert : seul l\'affichage d\'Omni change.', label: 'Quitter le mode console', confirm: false, run: () => A.setConsole(false) }));
  new MutationObserver(() => { if (S.console) paintHints(); })
    .observe($('#modal-root'), { childList: true });
  new MutationObserver(() => { if (S.console) paintHints(); })
    .observe($('#onb-root'), { childList: true });
})();
