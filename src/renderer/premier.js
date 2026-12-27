/* « Premier démarrage du PC » (1.4.5) : préparer un PC sous Windows (ou Linux depuis la 1.4.7), pas à pas ou rubrique par rubrique.
   Ouvert depuis l'écran de bienvenue (question « Premier démarrage du PC ? ») ou depuis Options → Mon PC et mises à jour.
   La page ne décide de rien toute seule : ce qui agit est dans le processus principal (core/pcsetup). Omni ne demande jamais de mot de passe :
   les comptes se créent dans la fenêtre de Windows, et l'autorisation d'administrateur est demandée par Windows au moment d'agir. */
(function () {
  'use strict';
  const A = window.LudoApp;
  if (!A || !A.S || !window.api || !window.api.pcState) return;
  const { S, h, $, clear, call } = A;
  const I18N = window.OmniI18n;

  const P = {
    data: null, det: null, detecting: false, host: null, page: '', wizard: false, onDone: null, onBack: null, confirm: null,
    sel: null, opts: new Set(), restore: true, cat: 'jeu', bloat: new Set(), present: null, disks: null, disk: null,
    status: new Map(), queue: [], running: false, paused: false, summary: '', wu: null, undoCount: 0, prev: null,
    mode: 'auto', base: '', paths: {}, pending: [], installOpts: null,
    prefer: 'flatpak', formats: {}, manual: [], manualAt: 0, items: null, sys: null
  };
  const isWin = () => S.platform === 'win32';
  const isLin = () => S.platform === 'linux';   // 1.4.7 : GLF OS et les autres Linux (KDE ou GNOME)
  const srcs = () => (P.data && P.data.sources) || { flatpak: false, nix: false };
  const FMT = { flatpak: 'Flatpak', nix: 'Paquet Nix', arch: 'CachyOS / AUR' };
  // 1.4.9 : pour un logiciel de CachyOS, le bouton dit d'où vient le paquet (« AUR » ou « CachyOS »).
  const fmtName = (x, f) => (f === 'arch' ? (x.aur ? 'AUR' : 'CachyOS') : FMT[f]);
  const canFmt = (x, f) => !!(x && x[f] && srcs()[f]);
  const formsHere = () => ['flatpak', 'nix', 'arch'].filter(f => srcs()[f]);
  const pickFmt = (x, wanted) => (canFmt(x, wanted) ? wanted : ['flatpak', 'nix', 'arch'].find(f => canFmt(x, f)) || wanted);
  // Le format choisi pour un logiciel (sinon la préférence), ou l'autre s'il n'existe pas sous cette forme.
  const fmtOf = (x) => pickFmt(x, P.formats[x.id] || P.prefer);
  async function openSys(what) {
    const r = await call('pcOpen', what);
    if (r && !r.ok) A.toast(r.message, true);
  }
  const byId = (list, id) => (list || []).find(x => x.id === id) || null;
  const installed = (id) => !!(P.det && P.det.installed.includes(id));
  const vendorOk = (x) => !x.only || !!(P.det && P.det.gpu && P.det.gpu[x.only]);
  const visibleSoftware = () => (P.data ? P.data.software.filter(vendorOk) : []);
  const toInstall = () => visibleSoftware().filter(x => P.sel.has(x.id) && !installed(x.id)).map(x => x.id);
  const size = (bytes) => {
    const g = Number(bytes || 0) / 1e9;
    return g >= 1000 ? (g / 1000).toFixed(1).replace('.', ',') + ' To' : Math.round(g) + ' Go';
  };

  async function ensureData() {
    if (!P.data) {
      const r = await call('pcState');
      if (!r || !r.ok) return false;
      P.data = r;
      P.undoCount = r.undoCount;
      if (r.sources && !r.sources.flatpak && r.sources.nix) P.prefer = 'nix';
      if (r.sources && !r.sources.flatpak && r.sources.arch) P.prefer = 'arch';
      if (!P.sel) { P.sel = new Set(); useProfile('minimal', true); }
    }
    return true;
  }
  async function detect(again) {
    if (P.detecting || (P.det && !again)) return;
    P.detecting = true;
    paint();
    const r = await call('pcDetect');
    P.detecting = false;
    P.det = r && r.ok ? r : { installed: [], gpu: {}, winget: false, bloat: null, failed: true };
    paint();
  }
  function useProfile(id, quiet) {
    const p = byId(P.data.profiles, id);
    if (!p) return;
    P.profile = id;
    P.sel = new Set(p.software);
    P.opts = new Set(p.settings);
    if (!quiet) paint();
  }

  // ---------- La fenêtre ----------

  function hostEl() { return P.host === 'onb' ? $('#onb-root') : $('#modal-root'); }
  const isOpen = () => !!P.page && !!(hostEl() && hostEl().querySelector('.pd-modal'));

  function onKey(e) {
    if (!isOpen()) return;
    // Dans un champ « dossier », haut et bas passent au champ d'à côté (sinon on reste coincé dedans en mode console).
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.target && e.target.classList && e.target.classList.contains('pd-field')) {
      e.preventDefault(); e.stopPropagation();
      const all = Array.from(hostEl().querySelectorAll('button,input')).filter(x => !x.disabled && x.offsetParent !== null);
      const to = all[all.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (to) { to.focus(); to.scrollIntoView({ block: 'nearest' }); }
      return;
    }
    if (P.host === 'onb') return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); return; }
    if (e.key !== 'Tab') return;
    const f = Array.from(hostEl().querySelectorAll('button,input,select')).filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  document.addEventListener('keydown', onKey, true);

  function open(page, opts) {
    const o = opts || {};
    P.host = o.host || 'modal';
    P.wizard = !!o.wizard;
    P.onDone = o.onDone || null;
    P.onBack = o.onBack || null;
    P.page = page;
    P.confirm = null;
    P.summary = '';
    P.prev = P.host === 'modal' ? document.activeElement : null;
    paint(true);
    return ensureData().then((ok) => {
      if (!ok) { A.toast('Le premier démarrage du PC n\'est pas disponible sur ce système.', true); return close(); }
      paint(true);
      if (page === 'software') detect(false);
      if (page === 'bloat') loadBloat();
      if (page === 'disks') loadDisks(false);
      if (page === 'updates' && isLin()) loadSystem();
    });
  }
  function close() {
    const host = hostEl();
    P.page = '';
    P.confirm = null;
    if (host && host.querySelector('.pd-modal')) clear(host);
    if (P.host === 'modal') {
      if (A.updateShopVisibility) A.updateShopVisibility();
      if (P.prev && P.prev.isConnected) P.prev.focus();
      if (S.view === 'system' || S.view === 'connexion' || S.view === 'sources') A.showView(S.view, { keepScroll: true });
    }
  }
  function back() {
    if (P.confirm) { const c = P.confirm; P.confirm = null; c.resolve(false); paint(); return; }
    if (P.wizard) {
      if (P.page === 'mode') { P.page = 'settings'; paint(true); return; }
      if (P.page === 'settings') { P.page = 'software'; paint(true); return; }
      if (P.page === 'software') { const f = P.onBack; P.page = ''; if (f) f(); else close(); return; }
      if (P.page === 'install') { if (!P.running) finish(); return; }
      if (P.page === 'manual') { if (!P.running) stopManual(); return; }
      return;
    }
    if (P.page === 'format') { P.page = 'disks'; paint(true); return; }
    if (P.page === 'mode') { P.page = 'software'; paint(true); return; }
    if (P.page === 'manual') { if (!P.running) stopManual(); return; }
    close();
  }
  function finish() {
    const f = P.onDone;
    P.page = '';
    if (f) f(); else close();
  }
  // Une question dans la même fenêtre (une seconde fenêtre effacerait celle-ci).
  function ask(title, text, label, danger) {
    return new Promise((resolve) => { P.confirm = { title, text, label, danger, resolve }; paint(true); });
  }

  const TITLES = { software: 'Choisir mes logiciels', settings: 'Réglages Windows', mode: 'Comment installer ?', install: 'Installation', manual: 'Installation', updates: 'Mises à jour', bloat: 'Logiciels préinstallés', disks: 'Disques', format: 'Formater un disque', accounts: 'Compte local' };
  const TITLES_LINUX = { settings: 'Réglages du bureau', bloat: 'Logiciels installés par Omni', accounts: 'Comptes' };
  const title = (page) => (isLin() && TITLES_LINUX[page]) || TITLES[page] || '';

  function steps() {
    if (!P.wizard) return null;
    const list = [['software', 'Logiciels'], ['settings', title('settings')], ['mode', 'Comment installer ?'], ['install', 'Installation']];
    const at = list.findIndex(x => x[0] === (P.page === 'manual' ? 'install' : P.page));
    return h('ol', { class: 'pd-steps', 'aria-label': 'Étapes' }, list.map(([id, label], i) =>
      h('li', { class: i === at ? 'on' : i < at ? 'past' : '', 'aria-current': i === at ? 'step' : null }, h('span', { class: 'pd-num' }, String(i + 1)), label)));
  }
  const backBtn = (label) => h('button', { type: 'button', class: 'x-btn pd-back', id: 'pd-back', onclick: back }, label || '‹ Retour');
  const btn = (id, label, onclick, extra) => h('button', Object.assign({ type: 'button', class: 'btn', id, onclick }, extra || {}), label);
  const spin = (text) => h('div', { class: 'pd-wait' }, h('span', { class: 'pd-spin', 'aria-hidden': 'true' }), h('span', null, text));
  const badge = (text, kind) => h('span', { class: 'pd-badge' + (kind ? ' ' + kind : '') }, text);

  function checkRow(id, name, desc, on, onpick, opts) {
    const o = opts || {};
    return h('button', {
      type: 'button', class: 'pd-row' + (on ? ' on' : ''), id, role: 'checkbox', 'aria-checked': on ? 'true' : 'false', disabled: !!o.disabled,
      onclick: () => onpick(!on)
    },
    h('span', { class: 'pd-box', 'aria-hidden': 'true' }),
    h('span', { class: 'pd-text' }, h('span', { class: 'pd-name' }, name), desc ? h('span', { class: 'pd-desc' }, desc) : null),
    h('span', { class: 'pd-badges' }, o.badges || null));
  }

  // ---------- Logiciels ----------

  function pageSoftware() {
    if (!P.data) return { body: [spin('Un instant…')], foot: [backBtn()] };
    const det = P.det;
    const found = det ? det.installed.filter(id => byId(P.data.software, id)).length : 0;
    const scan = h('div', { class: 'pd-scan' },
      P.detecting ? spin('Omni regarde ton PC…')
        : h('span', null, det && det.failed ? 'Omni n\'a pas pu regarder ce PC.' : found + ' logiciels déjà là : ils ne seront pas réinstallés.'),
      det && !det.winget && !det.failed ? h('span', { class: 'pd-warn' }, 'winget n\'est pas là : mets à jour « Programme d\'installation d\'application » dans le Microsoft Store.') : null,
      isLin() && !formsHere().length ? h('span', { class: 'pd-warn' }, 'Ni Flatpak ni Nix ne sont là : rien ne peut être installé.') : null,
      btn('pd-rescan', 'Regarder à nouveau', () => detect(true), { disabled: P.detecting }));
    const profiles = h('div', { class: 'pd-profiles', role: 'group', 'aria-label': 'Profils' },
      h('span', { class: 'pd-label' }, 'Profils'),
      P.data.profiles.map(p => h('button', { type: 'button', class: 'pd-chip' + (P.profile === p.id ? ' on' : ''), 'aria-pressed': P.profile === p.id ? 'true' : 'false', 'data-profile': p.id, onclick: () => useProfile(p.id) }, p.name)),
      h('button', { type: 'button', class: 'pd-chip', id: 'pd-none', onclick: () => { P.profile = ''; P.sel = new Set(); P.opts = new Set(); paint(); } }, 'Rien'));
    const soft = visibleSoftware();
    const cats = P.data.categories.filter(c => soft.some(x => x.cat === c.id));
    if (!cats.some(c => c.id === P.cat)) P.cat = cats.length ? cats[0].id : '';
    const catList = h('div', { class: 'pd-cats', role: 'tablist', 'aria-label': 'Catégories' }, cats.map(c => {
      const n = soft.filter(x => x.cat === c.id && P.sel.has(x.id) && !installed(x.id)).length;
      return h('button', { type: 'button', role: 'tab', class: 'pd-cat' + (c.id === P.cat ? ' on' : ''), 'aria-selected': c.id === P.cat ? 'true' : 'false', 'data-cat': c.id, onclick: () => { P.cat = c.id; paint(); } },
        h('span', null, c.name), n ? h('span', { class: 'pd-count' }, String(n)) : null);
    }));
    const cat = byId(cats, P.cat);
    const rows = soft.filter(x => x.cat === P.cat).map(x => {
      const here = installed(x.id);
      const desc = x.warn ? [x.desc, h('span', { class: 'pd-warn' }, x.warn)] : x.desc;
      // 1.4.8 : sans Nix (Bazzite), tout est en Flatpak ; seul ce qui n'en a pas est signalé.
      const where = !isLin() ? null : srcs().arch ? (!x.arch ? badge('Flatpak') : !x.flatpak ? badge(fmtName(x, 'arch')) : null)
        : !srcs().nix ? (x.flatpak ? null : badge('Page officielle')) : !x.nix ? badge('Flatpak') : !x.flatpak ? badge('Paquet Nix') : null;
      return checkRow('pd-sw-' + x.id, x.name, desc, here || P.sel.has(x.id), (on) => { if (on) P.sel.add(x.id); else P.sel.delete(x.id); P.profile = ''; paint(); }, {
        disabled: here,
        badges: here ? badge('Déjà installé', 'ok') : x.method === 'page' ? badge('Page officielle') : x.method === 'store' ? badge('Microsoft Store') : x.method === 'feature' ? badge('Autorisation de Windows') : where
      });
    });
    const list = h('div', { class: 'pd-list' }, cat ? h('p', { class: 'pd-catdesc' }, cat.desc) : null, rows);
    const n = toInstall().length;
    const skipped = soft.filter(x => P.sel.has(x.id) && installed(x.id)).length;
    const summary = h('span', { class: 'pd-sum', 'aria-live': 'polite' }, n + ' à installer', skipped ? h('span', { class: 'pd-soft' }, skipped > 1 ? ' · ' + skipped + ' déjà installés, ignorés' : ' · 1 déjà installé, ignoré') : null);
    const next = P.wizard
      ? btn('pd-next', 'Continuer', () => { P.page = 'settings'; paint(true); }, { class: 'btn primary', disabled: P.detecting })
      : btn('pd-go', 'Installer (' + n + ')', () => askMode([]), { class: 'btn primary', disabled: P.detecting || !n || P.running });
    return {
      body: [isLin() ? systemName() : null, scan, profiles, h('div', { class: 'pd-split' }, catList, list)],
      foot: [backBtn(P.wizard ? '‹ Retour' : 'Fermer'), summary, h('span', { class: 'pd-grow' }), P.running && !P.wizard ? btn('pd-see', 'Voir l\'avancement', () => { P.page = 'install'; paint(true); }) : null, next]
    };
  }

  // ---------- Réglages ----------

  function pageSettings() {
    if (!P.data) return { body: [spin('Un instant…')], foot: [backBtn()] };
    const groups = P.data.groups.map(g => {
      const items = P.data.settings.filter(x => x.group === g.id);
      return h('section', { class: 'pd-group' }, h('h3', null, g.name), items.map(x => checkRow('pd-set-' + x.id, x.name, x.desc, P.opts.has(x.id), async (on) => {
        if (on && x.danger && !await ask('Ne plus demander les autorisations ?', 'Windows ne te préviendra plus quand un programme veut modifier le PC. C\'est déconseillé. Tu pourras annuler ce réglage ici.', 'Oui, je le veux', true)) return;
        if (on) P.opts.add(x.id); else P.opts.delete(x.id);
        paint();
      }, { badges: [x.danger ? badge('Déconseillé', 'bad') : null, x.admin ? badge('Autorisation de Windows') : null, x.noUndo ? badge('Sans annulation') : null] })));
    });
    const restore = isLin() ? (groups.length ? null : h('p', { class: 'pd-catdesc' }, 'Les réglages du bureau sont prévus pour KDE Plasma et GNOME.'))
      : checkRow('pd-restore', 'Créer d\'abord un point de restauration Windows', 'Un filet de sécurité de Windows, en plus du bouton « Remettre comme avant ».', P.restore, (on) => { P.restore = on; paint(); }, { badges: badge('Autorisation de Windows') });
    const n = P.opts.size;
    const summary = h('span', { class: 'pd-sum', 'aria-live': 'polite' }, n + ' réglages choisis');
    const foot = P.wizard
      ? [backBtn(), summary, h('span', { class: 'pd-grow' }),
        btn('pd-skip', 'Passer', () => askMode([])),
        btn('pd-apply', toInstall().length ? 'Continuer' : 'Appliquer', () => askMode(Array.from(P.opts)), { class: 'btn primary', disabled: P.running })]
      : [backBtn('Fermer'), summary, h('span', { class: 'pd-grow' }),
        P.undoCount ? btn('pd-undo', 'Remettre comme avant', undo, { disabled: P.running }) : null,
        btn('pd-apply', 'Appliquer', () => start(Array.from(P.opts), []), { class: 'btn primary', disabled: P.running || !n })];
    return { body: [restore, h('div', { class: 'pd-groups' }, groups)], foot };
  }

  async function undo() {
    if (!await ask('Remettre comme avant ?', 'Les réglages faits par Omni retrouvent leur ancienne valeur. Les logiciels installés restent.', 'Remettre comme avant')) return;
    P.running = true; P.summary = 'Annulation en cours…'; paint();
    const r = await call('pcUndo');
    P.running = false;
    if (r && r.ok) {
      P.undoCount = r.undoCount;
      P.summary = r.failed ? r.done + ' changements annulés, ' + r.failed + ' n\'ont pas pu l\'être.' : r.done + ' changements annulés. Certains effets demandent de rouvrir ta session.';
    } else P.summary = (r && r.message) || 'L\'annulation a échoué.';
    A.toast(P.summary, !(r && r.ok && !r.failed));
    paint();
  }

  // ---------- Comment installer ? (1.4.6, demandé) ----------

  const MODES = [
    ['auto', 'Auto', 'Tout s\'installe tout seul, aux emplacements habituels.'],
    ['semi', 'Semi auto', 'Tu choisis les dossiers maintenant, puis tout s\'installe tout seul.'],
    ['manual', 'Manuel', 'Les fenêtres d\'installation s\'ouvrent l\'une après l\'autre : tu cliques sur « Suivant » et tu choisis le dossier quand c\'est proposé.']
  ];
  // 1.4.7 (Linux, demandé) : on ne choisit pas le dossier, mais la forme de chaque logiciel.
  const MODES_LINUX = [
    ['auto', 'Auto', 'Tout s\'installe tout seul, sous la forme choisie ci-dessous.'],
    ['semi', 'Semi auto', 'Tu choisis Flatpak ou paquet Nix pour chaque logiciel maintenant, puis tout s\'installe tout seul.'],
    ['manual', 'Manuel', 'Les logiciels sont proposés un par un : tu installes ou tu passes.']
  ];
  // Les logiciels dont Windows laisse choisir le dossier (les messageries et les composants imposent le leur).
  const movable = (x) => x.method === 'winget' && x.cat !== 'com' && x.cat !== 'run';
  const folderName = (name) => String(name).replace(/[<>:"/\\|?*]/g, '').replace(/[. ]+$/, '');
  const pathOf = (x) => (P.paths[x.id] !== undefined ? P.paths[x.id] : P.base.replace(/[\\/]+$/, '') + '\\' + folderName(x.name));
  const goodPath = (p) => /^[A-Za-z]:[\\/][^<>:"|?*]+$/.test(String(p).trim()) && !/^[A-Za-z]:[\\/]windows([\\/]|$)/i.test(String(p).trim());

  // 1.4.8 : « Semi auto » sert à choisir la forme de chaque logiciel : avec une seule forme (Bazzite : Flatpak), il n'y a rien à choisir.
  const oneForm = () => isLin() && formsHere().length < 2;
  const modesHere = () => (!isLin() ? MODES : MODES_LINUX.filter(m => !(m[0] === 'semi' && oneForm()))
    .map(m => (m[0] === 'semi' && srcs().arch ? ['semi', 'Semi auto', 'Tu choisis Flatpak ou CachyOS pour chaque logiciel maintenant. Seul l\'AUR demande ton attention, dans un terminal.'] : m))
    .map(m => (m[0] === 'auto' && oneForm() ? ['auto', 'Auto', srcs().nix ? 'Tout s\'installe tout seul, en paquet Nix.' : srcs().arch ? 'Tout s\'installe tout seul, en paquet CachyOS.' : 'Tout s\'installe tout seul, en Flatpak.'] : m)));

  function askMode(settingIds) {
    P.pending = settingIds;
    if (!toInstall().length) { start(settingIds, []); return; }
    if (!modesHere().some(m => m[0] === P.mode)) P.mode = 'auto';
    P.page = 'mode';
    paint('#pd-mode-' + P.mode);
  }
  function runChosen() {
    const list = toInstall().map(id => byId(P.data.software, id));
    P.installOpts = { mode: P.mode, paths: {} };
    if (isLin()) {
      P.installOpts = { mode: P.mode, prefer: P.prefer, formats: {} };
      if (P.mode === 'semi') for (const x of list) P.installOpts.formats[x.id] = fmtOf(x);
    } else if (P.mode === 'semi') {
      for (const x of list.filter(movable)) {
        const p = pathOf(x).trim();
        if (!goodPath(p)) {
          A.toast('Le dossier choisi n\'est pas utilisable : écris par exemple D:\\Programmes.', true);
          const field = hostEl().querySelector('#pd-path-' + x.id);
          if (field) field.focus();
          return;
        }
        P.installOpts.paths[x.id] = p;
      }
    }
    start(P.pending, toInstall());
  }
  function places(list) {
    const drives = (P.det && P.det.drives) || [];
    if (!P.base) P.base = (drives.includes('D') ? 'D' : 'C') + ':\\Programmes';
    const field = (id, value, label, oninput) => h('input', { type: 'text', class: 'pd-field', id, value, 'aria-label': label, spellcheck: 'false', autocomplete: 'off', oninput });
    const rows = list.map(x => h('div', { class: 'pd-place' }, h('b', null, x.name), movable(x)
      ? field('pd-path-' + x.id, pathOf(x), I18N.t('Dossier de {name}', { name: x.name }), (e) => { P.paths[x.id] = e.target.value; })
      : h('span', { class: 'pd-soft' }, x.method === 'page' ? 'Sa page officielle s\'ouvre' : x.method === 'winget' ? 'Dossier imposé par le logiciel' : 'Dossier choisi par Windows')));
    const common = field('pd-base', P.base, 'Dossier commun', (e) => {
      P.base = e.target.value;
      for (const x of list.filter(movable)) if (P.paths[x.id] === undefined) { const f = hostEl().querySelector('#pd-path-' + x.id); if (f) f.value = pathOf(x); }
    });
    return h('section', { class: 'pd-block pd-places' }, h('h3', null, 'Emplacements'),
      drives.length > 1 ? h('div', { class: 'pd-drives', role: 'group', 'aria-label': 'Disque' }, h('span', { class: 'pd-label' }, 'Disque'),
        drives.map(d => h('button', { type: 'button', class: 'pd-chip' + (P.base.toUpperCase().startsWith(d + ':') ? ' on' : ''), id: 'pd-drive-' + d, 'aria-pressed': P.base.toUpperCase().startsWith(d + ':') ? 'true' : 'false', onclick: () => { P.base = d + ':\\Programmes'; P.paths = {}; paint(); } }, d + ':'))) : null,
      h('div', { class: 'pd-place' }, h('b', null, 'Dossier commun'), common),
      h('div', { class: 'pd-placelist' }, rows),
      h('p', null, 'Certains logiciels ignorent ce choix : Omni le dit à la fin.'));
  }
  // Deux boutons « Flatpak / Paquet Nix » (ou « Flatpak / CachyOS ou AUR ») ; celui qui n'existe pas pour ce logiciel est grisé.
  function fmtPick(idBase, current, can, onpick, label, x) {
    return h('div', { class: 'pd-drives pd-fmt', role: 'group', 'aria-label': label }, ['flatpak', srcs().arch ? 'arch' : 'nix'].map(f =>
      h('button', { type: 'button', class: 'pd-chip' + (current === f ? ' on' : ''), id: idBase + '-' + f, 'aria-pressed': current === f ? 'true' : 'false', disabled: !can(f), onclick: () => onpick(f) }, x ? fmtName(x, f) : FMT[f])));
  }
  // Les logiciels choisis qui viendront de l'AUR : un terminal s'ouvrira pour eux.
  const fromAur = (list) => (srcs().arch && P.mode !== 'manual' ? list.filter(x => x.aur && (P.mode === 'semi' ? fmtOf(x) : pickFmt(x, P.prefer)) === 'arch') : []);
  function formatBlock(list) {
    const both = !oneForm();
    const rows = P.mode !== 'semi' ? null : h('div', { class: 'pd-placelist' }, list.map(x => h('div', { class: 'pd-place pd-place-fmt' }, h('b', null, x.name),
      fmtPick('pd-fmt-' + x.id, fmtOf(x), (f) => canFmt(x, f), (f) => { P.formats[x.id] = f; paint(); }, x.name, x))));
    if (P.mode === 'manual' || !both) return null;
    return h('section', { class: 'pd-block pd-places' }, h('h3', null, P.mode === 'semi' ? 'Forme de chaque logiciel' : 'Forme préférée'),
      P.mode === 'auto' ? fmtPick('pd-pref', P.prefer, (f) => srcs()[f], (f) => { P.prefer = f; paint(); }, 'Forme préférée') : null,
      rows,
      h('p', null, srcs().arch ? 'Flatpak : application de Flathub, à part du système, pour ton compte. CachyOS : paquet des dépôts du système. AUR : recette partagée par des particuliers, à relire dans un terminal.'
        : 'Flatpak : application de Flathub, à part du système. Paquet Nix : paquet de NixOS. Les deux s\'installent pour ton compte seulement.'),
      P.mode === 'auto' ? h('p', null, 'Un logiciel qui n\'existe que sous une forme est installé sous celle-là.') : null);
  }
  function pageMode() {
    const list = toInstall().map(id => byId(P.data.software, id));
    const cards = h('div', { class: 'pd-modes', role: 'radiogroup', 'aria-label': 'Comment installer ?' }, modesHere().map(([id, name, desc]) =>
      h('button', { type: 'button', class: 'pd-row' + (P.mode === id ? ' on' : ''), id: 'pd-mode-' + id, role: 'radio', 'aria-checked': P.mode === id ? 'true' : 'false', onclick: () => { P.mode = id; paint(); } },
        h('span', { class: 'pd-radio', 'aria-hidden': 'true' }),
        h('span', { class: 'pd-text' }, h('span', { class: 'pd-name' }, name), h('span', { class: 'pd-desc' }, desc)))));
    const aur = fromAur(list);
    const aurNote = aur.length ? h('p', { class: 'pd-catdesc pd-warn' }, I18N.t('Depuis l\'AUR : {names}. Un terminal s\'ouvrira : relis, réponds et tape ton mot de passe dedans.', { names: aur.map(x => x.name).join(', ') })) : null;
    const note = h('p', { class: 'pd-catdesc' }, srcs().arch ? 'Les paquets de CachyOS et de l\'AUR s\'installent pour tout le PC : ton mot de passe se tape dans la fenêtre du système ou dans le terminal, jamais dans Omni.'
      : isLin() ? 'Omni ne demande aucun mot de passe : rien n\'est installé pour les autres comptes du PC.' : 'Windows peut demander ton autorisation pendant l\'installation : réponds « Oui ».');
    return {
      body: [cards, isLin() ? formatBlock(list) : P.mode === 'semi' ? places(list) : null, aurNote, note],
      foot: [backBtn(), h('span', { class: 'pd-sum' }, list.length + ' à installer'), h('span', { class: 'pd-grow' }),
        btn('pd-run', P.pending.length ? 'Appliquer et installer' : 'Installer', runChosen, { class: 'btn primary', disabled: P.running })]
    };
  }

  // ---------- Installation ----------

  const STATUS = { wait: 'En attente', run: 'En cours…', ok: 'Fait', skip: 'À faire à la main', passed: 'Passé', fail: 'Échec', paused: 'En pause' };

  async function start(settingIds, softwareIds) {
    if (P.running) return;
    const restore = !isLin() && P.restore && settingIds.length > 0;
    P.queue = (restore ? [{ kind: 'setting', id: 'restore', name: 'Point de restauration' }] : [])
      .concat(settingIds.map(id => ({ kind: 'setting', id, name: (byId(P.data.settings, id) || {}).name || id })))
      .concat(softwareIds.map(id => ({ kind: 'install', id, name: (byId(P.data.software, id) || {}).name || id })));
    P.status = new Map();
    P.summary = '';
    P.paused = false;
    P.wu = null;
    P.page = 'install';
    if (!P.queue.length) { P.summary = 'Rien à faire : tout est déjà là.'; paint(true); return; }
    P.running = true;
    paint(true);
    if (settingIds.length) {
      const r = await call('pcApply', settingIds, { restore });
      if (r && r.ok) { P.undoCount = r.undoCount; if (r.refused) P.summary = 'Tu as refusé l\'autorisation de Windows : ces réglages n\'ont pas été faits.'; }
      else {
        P.summary = (r && r.message) || 'Les réglages ont échoué.';
        for (const id of settingIds) P.status.set('setting:' + id, { status: 'fail', detail: '' });
      }
      if (restore && !P.status.has('setting:restore')) P.status.set('setting:restore', { status: r && r.restored ? 'ok' : 'fail', detail: '' });
      paint();
    }
    if (isLin() && P.installOpts && P.installOpts.mode === 'manual' && softwareIds.length) {
      P.running = false;
      P.manual = softwareIds.slice();
      P.manualAt = 0;
      P.page = 'manual';
      paint(true);
      return;
    }
    await runInstalls(softwareIds);
  }
  // « Manuel » sous Linux : un logiciel à la fois.
  async function manualInstall(x, fmt) {
    P.running = true;
    paint();
    const r = await call('pcInstall', [x.id], { mode: 'manual', prefer: fmt, formats: { [x.id]: fmt } });
    P.running = false;
    if (!r || !r.ok) P.status.set('install:' + x.id, { status: 'fail', detail: (r && r.message) || 'L\'installation a échoué.' });
    paint('#pd-next-soft');
  }
  function nextManual() {
    P.manualAt++;
    if (P.manualAt >= P.manual.length) { stopManual(); return; }
    paint(true);
  }
  // Ce qui n'a pas été proposé est marqué « Passé » ; le résumé s'affiche.
  function stopManual() {
    for (const id of P.manual) if (!P.status.has('install:' + id)) P.status.set('install:' + id, { status: 'passed', detail: '' });
    P.page = 'install';
    P.summary = 'C\'est fini.';
    paint('#pd-done');
    P.det = null;
    detect(false);
    loadWu();
  }
  function pageManual() {
    const x = byId(P.data.software, P.manual[P.manualAt]);
    const st = P.status.get('install:' + x.id);
    const done = st && st.status !== 'run';
    const acts = done ? [btn('pd-next-soft', P.manualAt + 1 < P.manual.length ? 'Logiciel suivant' : 'Voir le résumé', nextManual, { class: 'btn primary' })]
      : [canFmt(x, 'flatpak') ? btn('pd-man-flatpak', 'Installer en Flatpak', () => manualInstall(x, 'flatpak'), { class: 'btn primary', disabled: P.running }) : null,
        canFmt(x, 'nix') ? btn('pd-man-nix', 'Installer en paquet Nix', () => manualInstall(x, 'nix'), { class: canFmt(x, 'flatpak') ? 'btn' : 'btn primary', disabled: P.running }) : null,
        canFmt(x, 'arch') ? btn('pd-man-arch', x.aur ? 'Installer depuis l\'AUR' : 'Installer en paquet CachyOS', () => manualInstall(x, 'arch'), { class: canFmt(x, 'flatpak') ? 'btn' : 'btn primary', disabled: P.running }) : null,
        btn('pd-man-page', 'Voir sa page', () => openSys('page:' + x.id)),
        btn('pd-man-skip', 'Passer', () => { P.status.set('install:' + x.id, { status: 'passed', detail: '' }); nextManual(); }, { disabled: P.running })];
    return {
      body: [h('div', { class: 'pd-scan' }, h('span', { class: 'pd-soft' }, 'Logiciel ' + (P.manualAt + 1) + ' sur ' + P.manual.length)),
        h('div', { class: 'pd-block pd-man' }, h('h3', null, x.name), h('p', null, x.desc), x.warn ? h('p', { class: 'pd-warn' }, x.warn) : null,
          !done && !formsHere().some(f => canFmt(x, f)) ? h('p', { class: 'pd-warn' }, 'Pas en Flatpak : sa page officielle explique comment l\'installer.') : null,
          !done && canFmt(x, 'arch') && x.aur ? h('p', { class: 'pd-catdesc' }, 'L\'AUR ouvre un terminal : relis, réponds et tape ton mot de passe dedans.') : null,
          P.running ? spin('Installation en cours, parfois longue…') : null,
          P.running && st && st.detail ? h('p', { class: 'pd-catdesc' }, st.detail) : null,
          done ? h('ul', { class: 'pd-items one' }, statusLine('install:' + x.id, x.name)) : null,
          h('div', { class: 'row' }, acts))],
      foot: [btn('pd-man-stop', 'Arrêter ici', stopManual, { disabled: P.running }), h('span', { class: 'pd-grow' })]
    };
  }
  async function runInstalls(ids) {
    P.running = true;
    P.paused = false;
    if (ids.length) {
      const r = await call('pcInstall', ids, P.installOpts);
      if (!r || !r.ok) { P.summary = (r && r.message) || 'L\'installation a échoué.'; for (const id of ids) P.status.set('install:' + id, { status: 'fail', detail: '' }); }
      else if (r.left) { P.paused = true; P.summary = 'En pause : ' + r.left + ' logiciels restent à installer.'; }
    }
    P.running = false;
    if (!P.paused && !P.summary) P.summary = 'C\'est fini.';
    paint('#pd-done');
    P.det = null;
    detect(false);
    if (!P.paused) await loadWu();
  }
  async function loadWu() {
    const w = await call('pcWindowsUpdates');
    P.wu = w && w.ok ? (w.linux ? w.distro : w.count) : -1;
    P.tool = !!(w && w.ok && w.tool);
    paint();
  }
  const UPDATE_TEXT = {
    glf: 'GLF OS se met à jour tout seul.',
    bazzite: 'Bazzite se met à jour tout seul ; les Flatpak aussi.',
    cachyos: 'Sur CachyOS, mets à jour le système avec Cachy-Update (icône près de l\'horloge).',
    nixos: 'Sur NixOS, le système se met à jour selon tes réglages (nixos-rebuild).'
  };
  const systemText = () => UPDATE_TEXT[P.wu] || 'Les mises à jour du système se font avec l\'outil de ta distribution.';
  // 1.4.9 : sur CachyOS, l'outil officiel de mise à jour s'ouvre d'un bouton.
  const toolButton = () => (P.tool ? btn('pd-cachy', 'Ouvrir Cachy-Update', () => openSys('system-update')) : null);
  // « Système reconnu : GLF OS · KDE Plasma »
  const DESK = { kde: 'KDE Plasma', gnome: 'GNOME' };
  const systemName = () => {
    const d = P.data && P.data.distro;
    if (!d) return null;
    return h('p', { class: 'pd-catdesc pd-distro' }, 'Système reconnu : ' + d.name + (DESK[P.data.desktop] ? ' · ' + DESK[P.data.desktop] : ''));
  };
  const remaining = () => P.queue.filter(x => x.kind === 'install' && ((P.status.get('install:' + x.id) || {}).status || 'wait') === 'wait').map(x => x.id);

  function onEvent(p) {
    if (!p) return;
    if (p.kind === 'install' || p.kind === 'setting') P.status.set(p.kind + ':' + p.id, { status: p.status, detail: p.detail });
    else if (p.kind === 'bloat') P.status.set('bloat:' + p.id, { status: p.status, detail: p.detail });
    if (isOpen() && (P.page === 'install' || P.page === 'bloat' || P.page === 'manual')) paint();
  }
  window.api.onPcSetup(onEvent);

  function statusLine(key, name) {
    const st = P.status.get(key) || { status: 'wait', detail: '' };
    const code = st.status === 'wait' && P.paused ? 'paused' : st.status;
    return h('li', { class: 'pd-item ' + code, 'data-key': key },
      h('span', { class: 'pd-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'pd-text' }, h('span', { class: 'pd-name' }, name), st.detail ? h('span', { class: 'pd-desc' }, st.detail) : null),
      h('span', { class: 'pd-status' }, STATUS[code] || ''));
  }

  function pageInstall() {
    const total = P.queue.length;
    const doneN = P.queue.filter(x => ['ok', 'skip', 'passed', 'fail'].includes((P.status.get(x.kind + ':' + x.id) || {}).status)).length;
    const bar = h('div', { class: 'pd-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(doneN) },
      h('div', { class: 'pd-fill', style: 'width:' + (total ? Math.round(doneN * 100 / total) : 100) + '%' }));
    const head = h('div', { class: 'pd-scan' }, P.running ? spin(doneN + ' sur ' + total + ' faits') : h('span', null, P.summary || doneN + ' sur ' + total + ' faits'), h('span', { class: 'pd-soft' }, isLin() ? (srcs().nix ? 'Les logiciels viennent de Flathub (Flatpak) ou de nixpkgs (Nix).' : srcs().arch ? 'Les logiciels viennent de Flathub (Flatpak), de CachyOS ou de l\'AUR.' : 'Les logiciels viennent de Flathub (Flatpak).') : 'Les logiciels viennent de winget ou du site de leur éditeur.'));
    const items = h('ul', { class: 'pd-items' }, P.queue.map(x => statusLine(x.kind + ':' + x.id, x.name)));
    const wu = P.running || P.paused ? null : isLin() ? (P.wu === null ? null : h('div', { class: 'pd-wu' }, h('span', null, systemText()), toolButton())) : h('div', { class: 'pd-wu' },
      h('span', null, P.wu === null ? 'Recherche des mises à jour de Windows…' : P.wu < 0 ? 'Les mises à jour de Windows n\'ont pas pu être cherchées.' : P.wu ? P.wu + ' mises à jour de Windows disponibles.' : 'Windows est à jour.'),
      P.wu ? btn('pd-wu', 'Ouvrir Windows Update', () => call('pcOpen', 'updates')) : null);
    const foot = [
      P.undoCount && !P.running ? btn('pd-undo', 'Remettre comme avant', undo) : null,
      h('span', { class: 'pd-grow' }),
      P.running ? btn('pd-pause', 'Mettre en pause', () => { call('pcStop'); P.summary = 'Pause demandée : le logiciel en cours se termine d\'abord.'; A.toast(P.summary); }) : null,
      !P.running && P.paused ? btn('pd-resume', 'Reprendre', () => { const ids = remaining(); P.summary = ''; runInstalls(ids); }) : null,
      P.wizard
        ? btn('pd-done', 'Configurer Omni', finish, { class: 'btn primary', disabled: P.running })
        : btn('pd-done', P.running ? 'Fermer (l\'installation continue)' : 'Terminé', close, { class: 'btn primary x-btn' })
    ];
    return { body: [head, bar, items, wu], foot };
  }

  // ---------- Mises à jour ----------

  async function loadSystem() {
    P.wu = null; P.summary = ''; paint();
    await loadWu();
  }
  function pageUpdates() {
    const win = isLin() ? h('div', { class: 'pd-block' }, h('h3', null, 'Système'), h('p', null, P.wu === null ? 'Un instant…' : systemText()), P.tool ? h('div', { class: 'row' }, toolButton()) : null)
      : h('div', { class: 'pd-block' }, h('h3', null, 'Windows'),
      h('p', null, P.wu === null ? 'Cherche les mises à jour de Windows. L\'installation se fait dans Windows Update.' : P.wu === 'busy' ? 'Recherche en cours, parfois quelques minutes…' : P.wu < 0 ? 'La recherche n\'a pas abouti : ouvre Windows Update.' : P.wu ? P.wu + ' mises à jour de Windows disponibles.' : 'Windows est à jour.'),
      h('div', { class: 'row' },
        btn('pd-wu-search', 'Chercher les mises à jour', async () => { P.wu = 'busy'; paint(); const r = await call('pcWindowsUpdates'); P.wu = r && r.ok ? r.count : -1; paint(); }, { class: 'btn primary', disabled: P.wu === 'busy' }),
        btn('pd-wu-open', 'Ouvrir Windows Update', () => call('pcOpen', 'updates'))));
    const soft = h('div', { class: 'pd-block' }, h('h3', null, 'Logiciels'),
      h('p', null, P.summary || (isLin() ? (srcs().nix ? 'Met à jour les Flatpak et les paquets Nix installés pour ton compte.' : 'Met à jour les Flatpak installés pour ton compte.') : 'Met à jour, avec winget, tous les logiciels qui ont une version plus récente. Windows peut demander des autorisations.')),
      h('div', { class: 'row' }, btn('pd-upgrade', 'Tout mettre à jour', async () => {
        P.running = true; P.summary = 'Mise à jour en cours, parfois longue…'; paint();
        const r = await call('pcUpgradeAll');
        P.running = false; P.summary = (r && r.message) || 'La mise à jour a échoué.'; paint();
      }, { disabled: P.running })),
      P.running ? spin('Ne ferme pas Omni.') : null);
    return { body: [win, soft], foot: [backBtn('Fermer')] };
  }

  // ---------- Applications préinstallées ----------

  const bloatItems = () => (isLin() ? P.items || [] : P.data.bloat);
  async function loadBloat() {
    P.present = null; P.items = null; P.bloat = new Set(); P.status = new Map(); P.summary = ''; paint();
    const r = await call('pcBloatList');
    P.present = r && r.ok ? r.present : [];
    P.items = (r && r.ok && r.items) || [];
    if (r && !r.ok) P.summary = r.message;
    paint();
  }
  function pageBloat() {
    if (!P.data || P.present === null) return { body: [spin(isLin() ? 'Omni regarde ce qu\'il a installé…' : 'Omni regarde les applications de Windows…')], foot: [backBtn('Fermer')] };
    const list = bloatItems().filter(x => P.present.includes(x.id) || P.status.has('bloat:' + x.id));
    const rows = list.map(x => {
      const st = P.status.get('bloat:' + x.id);
      if (st) return h('ul', { class: 'pd-items one' }, statusLine('bloat:' + x.id, x.name));
      return checkRow('pd-bl-' + x.id, x.name, x.desc, P.bloat.has(x.id), (on) => { if (on) P.bloat.add(x.id); else P.bloat.delete(x.id); paint(); },
        { badges: x.flag === 'keep' ? badge('Utile, à garder', 'ok') : x.flag === 'warn' ? badge('Attention', 'bad') : x.flag === 'game' ? badge('Sert aux joueurs', 'ok') : null });
    });
    const body = [h('div', { class: 'pd-scan' }, h('span', null, P.summary || (isLin() ? 'Coche ce que tu veux retirer : rien n\'est coché d\'avance. Les réglages et les fichiers de chaque logiciel sont gardés.' : 'Coche ce que tu veux retirer : rien n\'est coché d\'avance. Une application retirée se réinstalle depuis le Microsoft Store.'))),
      list.length ? h('div', { class: 'pd-list' }, rows) : h('p', { class: 'pd-catdesc' }, isLin() ? 'Omni n\'a installé aucun logiciel pour le moment.' : 'Aucune de ces applications n\'est installée.')];
    const n = P.bloat.size;
    return {
      body,
      foot: [backBtn('Fermer'), h('span', { class: 'pd-sum' }, n + ' cochées'), h('span', { class: 'pd-grow' }),
        btn('pd-bl-go', 'Retirer', removeBloat, { class: 'btn primary danger', disabled: !n || P.running })]
    };
  }
  async function removeBloat() {
    const ids = Array.from(P.bloat);
    if (!await ask('Retirer ' + ids.length + ' applications ?', ids.map(id => (byId(bloatItems(), id) || {}).name).join(', '), 'Retirer', true)) return;
    P.running = true; P.bloat = new Set(); for (const id of ids) P.status.set('bloat:' + id, { status: 'wait', detail: '' }); paint();
    const r = await call('pcBloatRemove', ids);
    P.running = false;
    if (!r || !r.ok) { P.summary = (r && r.message) || 'Rien n\'a été retiré.'; P.status = new Map(); }
    else P.summary = r.failed ? r.done + ' retirées, ' + r.failed + ' ont échoué.' : r.done + ' applications retirées.';
    paint();
  }

  // ---------- Disques ----------

  async function loadDisks(asAdmin) {
    P.disks = null; P.summary = ''; paint();
    const r = await call('pcDisks', !!asAdmin);
    P.disks = r && r.ok ? r.disks : [];
    P.needAdmin = !!(r && !r.ok && r.needAdmin);
    if (r && !r.ok) P.summary = r.message;
    paint();
  }
  function pageDisks() {
    if (P.disks === null) return { body: [spin('Lecture des disques…')], foot: [backBtn('Fermer')] };
    if (isLin()) return pageDisksLinux();
    const cards = P.disks.map(d => h('div', { class: 'pd-disk' + (d.locked ? ' locked' : ''), 'data-disk': String(d.number) },
      h('div', { class: 'pd-disk-head' }, h('b', null, d.name || 'Disque'), h('span', { class: 'pd-soft' }, size(d.size) + ' · ' + d.bus)),
      h('div', { class: 'pd-parts' }, d.parts.length ? d.parts.map(p => h('span', { class: 'pd-part' }, (p.letter ? p.letter + ': ' : '') + (p.label ? p.label + ' · ' : '') + size(p.size) + (p.fs ? ' · ' + p.fs : ''))) : h('span', { class: 'pd-soft' }, 'Aucune partition')),
      d.locked ? h('p', { class: 'pd-lock' }, d.locked + '.') : btn('pd-fmt-' + d.number, 'Formater…', () => { P.disk = d; P.form = { label: '', letter: (d.parts.find(p => p.letter) || {}).letter || '', fs: 'NTFS', word: '' }; P.page = 'format'; P.summary = ''; paint(true); }, { class: 'btn danger' })));
    const body = [h('div', { class: 'pd-scan' }, h('span', null, P.summary || 'Le disque de Windows et celui d\'Omni ne sont jamais touchés.')), h('div', { class: 'pd-disks' }, cards)];
    if (P.needAdmin) body.push(btn('pd-disk-admin', 'Autoriser la lecture des disques', () => loadDisks(true), { class: 'btn primary' }));
    return { body, foot: [backBtn('Fermer'), h('span', { class: 'pd-grow' }), btn('pd-disk-again', 'Actualiser', () => loadDisks(false))] };
  }
  // Linux : les disques sont seulement montrés ; le gestionnaire de partitions du bureau fait le reste.
  function pageDisksLinux() {
    const cards = P.disks.map(d => h('div', { class: 'pd-disk' + (d.locked ? ' locked' : ''), 'data-disk': String(d.number) },
      h('div', { class: 'pd-disk-head' }, h('b', null, d.name || 'Disque'), h('span', { class: 'pd-soft' }, size(d.size) + (d.bus ? ' · ' + d.bus : ''))),
      h('div', { class: 'pd-parts' }, d.parts.length ? d.parts.map(p => h('span', { class: 'pd-part' }, (p.mount ? p.mount + ' · ' : '') + (p.label ? p.label + ' · ' : '') + size(p.size) + (p.fs ? ' · ' + p.fs : ''))) : h('span', { class: 'pd-soft' }, 'Aucune partition')),
      d.locked ? h('p', { class: 'pd-lock' }, d.locked + '.') : null));
    return {
      body: [h('div', { class: 'pd-scan' }, h('span', null, P.summary || 'Omni montre les disques. Pour formater ou découper un disque, ouvre le gestionnaire de partitions.')), h('div', { class: 'pd-disks' }, cards)],
      foot: [backBtn('Fermer'), h('span', { class: 'pd-grow' }), btn('pd-disk-again', 'Actualiser', () => loadDisks(false)),
        btn('pd-disk-tool', 'Ouvrir le gestionnaire de partitions', () => openSys('disks'), { class: 'btn primary' })]
    };
  }
  function pageFormat() {
    const d = P.disk, f = P.form;
    const input = (id, value, onInput, extra) => h('input', Object.assign({ type: 'text', id, value, oninput: (e) => onInput(e.target.value), autocomplete: 'off', spellcheck: 'false' }, extra || {}));
    const go = btn('pd-fmt-go', 'Formater le disque', doFormat, { class: 'btn primary danger', disabled: f.word !== 'FORMATER' || P.running });
    const fsSeg = A.segmented('pd-fs', [['NTFS', 'NTFS (Windows)'], ['exFAT', 'exFAT (partagé avec d\'autres appareils)']], f.fs, (v) => { f.fs = v; }, 'Format');
    const letters = [''].concat('DEFGHIJKLMNOPQRSTUVWXYZ'.split(''));
    const letter = h('select', { id: 'pd-letter', onchange: (e) => { f.letter = e.target.value; } }, letters.map(l => h('option', { value: l }, l ? l + ':' : 'Automatique')));
    letter.value = letters.includes(f.letter) ? f.letter : '';
    return {
      body: [
        h('div', { class: 'pd-danger' }, h('b', null, 'Tout ce qui est sur « ' + d.name + ' » (' + size(d.size) + ') sera effacé pour toujours.'),
          h('p', null, d.parts.length ? 'Partitions effacées : ' + d.parts.map(p => (p.letter ? p.letter + ': ' : '') + (p.label || size(p.size))).join(', ') : 'Ce disque n\'a pas de partition.')),
        h('div', { class: 'pd-form' },
          h('label', null, h('span', null, 'Nom du disque'), input('pd-label', f.label, (v) => { f.label = v; }, { maxlength: '32' })),
          h('label', null, h('span', null, 'Lettre'), letter),
          h('div', { class: 'pd-field' }, h('span', null, 'Format'), fsSeg),
          h('label', null, h('span', null, 'Écris FORMATER pour confirmer'), input('pd-word', f.word, (v) => { f.word = v; go.disabled = v !== 'FORMATER' || P.running; }, { maxlength: '10' }))),
        P.summary ? h('p', { class: 'pd-warn', 'aria-live': 'polite' }, P.summary) : null,
        P.running ? spin('Formatage en cours : ne débranche rien.') : null
      ],
      foot: [backBtn(), h('span', { class: 'pd-grow' }), go]
    };
  }
  async function doFormat() {
    const d = P.disk, f = P.form;
    P.running = true; P.summary = ''; paint();
    const r = await call('pcFormat', { number: d.number, size: d.size, letter: f.letter, fs: f.fs, label: f.label, confirm: f.word });
    P.running = false;
    if (!r || !r.ok) { P.summary = (r && r.message) || 'Le formatage a échoué.'; paint(); return; }
    A.toast(r.letter ? 'Disque formaté : lettre ' + r.letter + ':' : 'Disque formaté.');
    P.page = 'disks';
    loadDisks(false);
  }

  // ---------- Compte local ----------

  function pageAccounts() {
    if (isLin()) return {
      body: [h('div', { class: 'pd-block' }, h('h3', null, 'Ajouter un compte sur ce PC'),
        h('p', null, 'Le compte se crée dans les réglages du système, et le mot de passe se tape dans leur fenêtre, jamais dans Omni.'),
        h('ol', { class: 'pd-how' }, h('li', null, 'Ouvre les utilisateurs du système.'), h('li', null, 'Choisis « Ajouter un utilisateur ».')),
        h('div', { class: 'row' }, btn('pd-acc', 'Ouvrir les utilisateurs', () => openSys('accounts'), { class: 'btn primary' })))],
      foot: [backBtn('Fermer')]
    };
    return {
      body: [h('div', { class: 'pd-block' }, h('h3', null, 'Ajouter un compte sur ce PC'),
        h('p', null, 'Le compte se crée dans les réglages de Windows, et le mot de passe se tape dans la fenêtre de Windows, jamais dans Omni.'),
        h('ol', { class: 'pd-how' }, h('li', null, 'Ouvre les comptes Windows.'), h('li', null, 'Choisis « Ajouter un compte ».'), h('li', null, 'Pour un compte sans adresse e-mail : « Je ne dispose pas des informations de connexion », puis « Ajouter un utilisateur sans compte Microsoft ».')),
        h('div', { class: 'row' }, btn('pd-acc', 'Ouvrir les comptes Windows', () => call('pcOpen', 'accounts'), { class: 'btn primary' })))],
      foot: [backBtn('Fermer')]
    };
  }

  // ---------- Dessin ----------

  const PAGES = { software: pageSoftware, settings: pageSettings, mode: pageMode, install: pageInstall, manual: pageManual, updates: pageUpdates, bloat: pageBloat, disks: pageDisks, format: pageFormat, accounts: pageAccounts };

  function paint(focusSel) {
    const host = hostEl();
    if (!host || !P.page) return;
    const focused = document.activeElement && host.contains(document.activeElement) ? document.activeElement : null;
    const keepId = focused && focused.id;
    const keepKey = focused && (focused.dataset.cat ? '[data-cat="' + focused.dataset.cat + '"]' : focused.dataset.profile ? '[data-profile="' + focused.dataset.profile + '"]' : '');
    const list = host.querySelector('.pd-body');
    const scroll = list ? list.scrollTop : 0;
    const inner = host.querySelector('.pd-list');
    const innerScroll = inner ? inner.scrollTop : 0;

    let view;
    if (P.confirm) {
      const c = P.confirm;
      view = {
        body: [h('div', { class: 'pd-confirm' }, h('h3', null, c.title), h('p', null, c.text))],
        foot: [h('span', { class: 'pd-grow' }), btn('pd-no', 'Annuler', back, { class: 'btn x-btn' }),
          btn('pd-yes', c.label, () => { P.confirm = null; c.resolve(true); paint(); }, { class: 'btn primary' + (c.danger ? ' danger' : '') })]
      };
    } else view = PAGES[P.page]();

    const modal = h('div', { class: 'modal pd-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pd-title', 'data-page': P.page },
      h('div', { class: 'pd-head' }, h('h2', { class: 'display', id: 'pd-title' }, title(P.page)), steps()),
      h('div', { class: 'modal-body pd-body' }, view.body),
      h('div', { class: 'modal-foot pd-foot' }, view.foot));
    const overlay = h('div', { class: 'overlay pd-overlay' + (P.host === 'onb' ? ' onb-overlay' : '') + (S.console ? ' onb-console' : '') }, modal);
    clear(host);
    host.appendChild(overlay);
    if (P.host === 'modal' && A.updateShopVisibility) A.updateShopVisibility();

    const body = modal.querySelector('.pd-body');
    body.scrollTop = scroll;
    const inner2 = modal.querySelector('.pd-list');
    if (inner2 && !focusSel) inner2.scrollTop = innerScroll;
    const target = (typeof focusSel === 'string' && modal.querySelector(focusSel))
      || (keepId && modal.querySelector('#' + CSS.escape(keepId)))
      || (keepKey && modal.querySelector(keepKey))
      || (P.confirm ? modal.querySelector('#pd-no') : null)
      || (focusSel ? modal.querySelector('.pd-row:not(:disabled)') || modal.querySelector('.pd-foot .btn.primary:not(:disabled)') : null)
      || (focused ? modal.querySelector('.pd-foot .btn.primary:not(:disabled), .pd-foot button:not(:disabled)') : null);
    if (target) target.focus({ preventScroll: true });
  }

  // ---------- Carte des Options ----------

  function card() {
    if (!isWin() && !isLin()) return null;
    const tile = (id, title, text, label, page, tag) => h('div', { class: 'pd-tile' },
      h('div', { class: 'pd-tile-head' }, h('b', null, title), tag ? badge(tag) : null),
      h('p', null, text),
      btn(id, label, () => open(page)));
    const all = h('div', { class: 'row' }, btn('pd-all', 'Tout préparer, pas à pas', () => open('software', { wizard: true, onDone: close }), { class: 'btn primary' }));
    if (isLin()) return A.setCard('Mon PC : premier démarrage',
      h('p', { class: 'status-line' }, 'Prépare un PC neuf : logiciels, réglages de KDE ou de GNOME, mises à jour. Omni ne demande aucun mot de passe.'),
      all,
      h('div', { class: 'pd-tiles' },
        tile('pd-t-soft', 'Logiciels', 'Une liste à cocher, avec des profils. Ce qui est déjà là est ignoré.', 'Choisir mes logiciels', 'software'),
        tile('pd-t-up', 'Mises à jour', 'Le système et tes logiciels.', 'Voir les mises à jour', 'updates'),
        tile('pd-t-set', 'Réglages du bureau', 'Thème, pavé numérique, session, souris.', 'Voir les réglages', 'settings', 'Annulables'),
        tile('pd-t-bloat', 'Logiciels installés par Omni', 'Retire ceux dont tu ne te sers pas. Tu coches, tu confirmes.', 'Voir la liste', 'bloat'),
        tile('pd-t-disk', 'Disques', 'Voir les disques et ouvrir le gestionnaire de partitions.', 'Voir les disques', 'disks'),
        tile('pd-t-acc', 'Comptes', 'Le mot de passe se tape dans la fenêtre du système, pas dans Omni.', 'Ouvrir les utilisateurs', 'accounts')));
    return A.setCard('Mon PC : premier démarrage',
      h('p', { class: 'status-line' }, 'Prépare un PC neuf : logiciels, réglages de Windows, mises à jour. Windows demandera ton autorisation seulement au moment d\'agir.'),
      all,
      h('div', { class: 'pd-tiles' },
        tile('pd-t-soft', 'Logiciels', 'Une liste à cocher, avec des profils. Ce qui est déjà là est ignoré.', 'Choisir mes logiciels', 'software'),
        tile('pd-t-up', 'Mises à jour', 'Windows et tes logiciels.', 'Chercher les mises à jour', 'updates'),
        tile('pd-t-set', 'Réglages Windows', 'Explorateur, confidentialité, souris, barre des tâches.', 'Voir les réglages', 'settings', 'Annulables'),
        tile('pd-t-bloat', 'Logiciels préinstallés', 'Retire ce que tu n\'utilises pas. Tu coches, tu confirmes.', 'Voir la liste', 'bloat'),
        tile('pd-t-disk', 'Disques', 'Formater demande d\'écrire FORMATER. Jamais le disque de Windows.', 'Gérer les disques', 'disks', 'Prudence'),
        tile('pd-t-acc', 'Compte local', 'Le mot de passe se tape dans la fenêtre de Windows, pas dans Omni.', 'Ouvrir les comptes Windows', 'accounts')));
  }

  window.OmniPremier = { open, close, back, card, isOpen, state: P };
})();
