/* « Premier démarrage du PC » (1.4.5) : préparer un PC sous Windows (ou Linux depuis la 1.4.7), pas à pas ou rubrique par rubrique.
   Ouvert depuis l'écran de bienvenue (question « Premier démarrage du PC ? ») ou depuis Options → Mon PC et mises à jour.
   La page ne décide de rien toute seule : ce qui agit est dans le processus principal (core/pcsetup). Le seul mot de passe qui se tape ici est celui
   d'un nouveau compte local sous Windows (2.0.1, demandé) : il part vers Windows et n'est enregistré nulle part. L'autorisation d'administrateur
   est demandée par Windows au moment d'agir. */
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
    prefer: 'flatpak', formats: {}, manual: [], manualAt: 0, items: null, sys: null,
    // 2.0.1 : compte local, mises à jour de Windows, barre des tâches, reprise après un plantage.
    acct: { mode: 'keep', name: '', pwd: '', pwd2: '', none: false, admin: true, busy: false, done: false, msg: '' },
    wuFast: true, wuOther: true, wuRun: '', wuList: [], wuTotal: 0, wuMsg: '', wuRestart: false, wuDone: false,
    values: {}, pc: null, pbOpen: '', pbValues: {}, updates: null, upSel: new Set(), others: [], tb: { pos: '', al: '' }, explorerMsg: '', upg: null, skipSettings: false, ready: false, saved: '', resumed: false, bloatWanted: null, removed: [], ch: null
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

  // ---------- Les étapes de l'assistant Windows (2.0.1 : comme le projet « Premier Démarrage ») ----------
  const winWizard = () => P.wizard && !isLin();
  const WSTEPS = [['accounts', 'Compte'], ['updates', 'Mises à jour'], ['disks', 'Disques'], ['software', 'Logiciels'], ['settings', 'Réglages'], ['verify', 'Vérification'], ['install', 'Installation'], ['bloat', 'Nettoyage']];
  const STEP_OF = { mode: 'verify', manual: 'install', format: 'disks', diskform: 'disks' };
  const busy = () => !!(P.running || P.wuRun || P.acct.busy);
  // Aller à une page, en lisant ce qu'il faut pour elle.
  function go(page) {
    P.page = page;
    P.summary = '';
    P.confirm = null;
    if (page === 'software' || page === 'verify' || (P.wizard && (page === 'settings' || page === 'mode'))) detect(false);
    if (page === 'bloat') { loadBloat(); return; }
    if (page === 'disks') { loadDisks(false); return; }
    if (page === 'updates' && isLin()) { loadSystem(); return; }
    paint(true);
  }

  // ---------- Reprise après un plantage (du logiciel ou du PC) ----------
  const snapshot = () => Object.assign({
    v: 1, host: P.host, page: P.page, sel: Array.from(P.sel || []), opts: Array.from(P.opts), bloat: Array.from(P.bloat), tb: P.tb, profile: P.profile || '', cat: P.cat,
    restore: P.restore, mode: P.mode, base: P.base, paths: P.paths, wuFast: P.wuFast, wuOther: P.wuOther
  }, isLin() ? { system: 'linux', values: P.values, prefer: P.prefer, formats: P.formats } : {});
  function saveResume() {
    if (!P.wizard || !P.ready || !P.page || !window.api.pcResumeSave) return;
    const snap = snapshot();
    const text = JSON.stringify(snap);
    if (text === P.saved) return;
    P.saved = text;
    call('pcResumeSave', snap);
  }
  function clearResume() {
    P.ready = false; P.saved = ''; P.resumed = false;
    if (P.wizard && window.api.pcResumeClear) call('pcResumeClear');
  }
  // 2.0.1 : ce qui a été choisi, pour le « fichier de choix » (les applications retirées comptent comme choisies).
  const choicesNow = () => Object.assign(snapshot(), { bloat: Array.from(new Set(Array.from(P.bloat).concat(P.removed))) });
  function keepChoices() { if (P.wizard && window.api.pcChoicesKeep && P.sel) call('pcChoicesKeep', choicesNow()); }
  // Une installation coupée reprend à la vérification : rien ne repart tout seul, et ce qui est déjà installé sera ignoré.
  function restoreState(st) {
    P.sel = new Set(st.sel); P.opts = new Set(st.opts); P.tb = st.tb; P.profile = st.profile; if (st.cat) P.cat = st.cat;
    P.restore = st.restore; P.mode = st.mode; P.base = st.base; P.paths = st.paths; P.wuFast = st.wuFast; P.wuOther = st.wuOther;
    P.bloatWanted = st.bloat;
    if (st.system === 'linux') { P.values = Object.assign({}, st.values); P.prefer = st.prefer || P.prefer; P.formats = Object.assign({}, st.formats); }
    return st.page === 'install' || st.page === 'mode' ? 'verify' : st.page;
  }

  function open(page, opts) {
    const o = opts || {};
    P.host = o.host || 'modal';
    P.wizard = !!o.wizard;
    P.onDone = o.onDone || null;
    P.onBack = o.onBack || null;
    P.page = P.wizard ? 'accounts' : page;
    P.confirm = null;
    P.summary = '';
    P.ready = false; P.saved = ''; P.resumed = false; P.skipSettings = false; P.removed = []; leaveChoices();
    P.acct = { mode: 'keep', name: '', pwd: '', pwd2: '', none: false, admin: true, busy: false, done: false, msg: '' };
    if (P.wizard) { P.wuMsg = ''; P.wuList = []; P.wuTotal = 0; P.wuDone = false; P.wuRestart = false; }
    P.values = {}; P.pbOpen = ''; P.updates = null; P.sys = false; P.sysMsg = ''; P.upSel = new Set(); P.queue = []; P.status = new Map();
    P.prev = P.host === 'modal' ? document.activeElement : null;
    paint(true);
    return ensureData().then(async (ok) => {
      if (!ok) { A.toast('Le premier démarrage du PC n\'est pas disponible sur ce système.', true); return close(); }
      let at = P.page;
      if (P.wizard && window.api.pcResumeGet) {
        const r = await call('pcResumeGet');
        if (r && r.state) { at = restoreState(r.state); P.resumed = at !== 'accounts'; }
      }
      if (!P.page) return;   // fermé entre-temps
      P.ready = true;
      if (page === 'choices' && !P.wizard) { openChoices(o.choices, ''); return; }
      go(at);
    });
  }
  // Au démarrage d'Omni : un assistant resté ouvert (plantage, redémarrage) est proposé à la reprise.
  async function maybeResume() {
    if ((!isWin() && !isLin()) || isOpen() || !window.api.pcResumeGet) return;
    const r = await call('pcResumeGet');
    if (!r || !r.state || isOpen() || document.querySelector('#modal-root .modal')) return;
    A.openModal({
      title: 'Reprendre le premier démarrage ?',
      body: h('p', null, 'Le premier démarrage du PC n\'était pas fini. Tu peux reprendre là où tu t\'es arrêté.'),
      buttons: [{ label: 'Abandonner', id: 'pd-resume-no', onClick: () => { call('pcResumeClear'); } },
        { label: 'Reprendre', id: 'pd-resume-yes', primary: true, onClick: (e, m) => { m.close(); open('accounts', { wizard: true, onDone: close }); return true; } }]
    });
  }
  function close() {
    const host = hostEl();
    if (P.page) clearResume();
    leaveChoices();
    P.acct.pwd = ''; P.acct.pwd2 = '';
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
    if (P.page === 'choices') { const from = P.ch && P.ch.from; leaveChoices(); if (from) go(from); else close(); return; }
    if (P.wizard) {
      if (busy()) return;
      if (P.page === 'format' || P.page === 'diskform') { if (!P.running) { P.summary = ''; go('disks'); } return; }
      if (P.page === 'manual') { stopManual(); return; }
      if (P.page === 'install') { go('bloat'); return; }
      if (P.page === 'bloat') { finish(); return; }
      const prev = { updates: 'accounts', disks: 'updates', software: 'disks', settings: 'software', mode: 'settings', verify: toInstall().length ? 'mode' : 'settings' }[P.page];
      if (prev) { P.resumed = false; go(prev); return; }
      const f = P.onBack;
      clearResume(); P.page = '';
      if (f) f(); else close();
      return;
    }
    if (P.page === 'problems' && P.pbOpen) { P.pbOpen = ''; paint(true); return; }
    if (P.page === 'format' || P.page === 'diskform') { if (!P.running) { P.summary = ''; P.page = 'disks'; paint(true); } return; }
    if (P.page === 'mode') { P.page = 'software'; paint(true); return; }
    if (P.page === 'manual') { if (!P.running) stopManual(); return; }
    close();
  }
  function finish() {
    keepChoices();
    const f = P.onDone;
    clearResume();
    P.acct.pwd = ''; P.acct.pwd2 = '';
    P.page = '';
    if (f) f(); else close();
  }
  // Une question dans la même fenêtre (une seconde fenêtre effacerait celle-ci).
  function ask(title, text, label, danger) {
    return new Promise((resolve) => { P.confirm = { title, text, label, danger, resolve }; paint(true); });
  }

  const TITLES = { diskform: 'Disques', software: 'Choisir mes logiciels', settings: 'Réglages Windows', mode: 'Comment installer ?', verify: 'Vérification', install: 'Installation', manual: 'Installation', updates: 'Mises à jour', bloat: 'Logiciels préinstallés', disks: 'Disques', format: 'Formater un disque', accounts: 'Compte local', choices: 'Mes choix sur le téléphone' };
  const TITLES_LINUX = { settings: 'Réglages du bureau', bloat: 'Retirer des logiciels', accounts: 'Comptes', problems: 'Pannes connues' };
  const title = (page) => (isLin() && TITLES_LINUX[page]) || TITLES[page] || '';

  function steps() {
    if (!P.wizard || P.page === 'choices') return null;
    const list = WSTEPS;
    const now = STEP_OF[P.page] || P.page;
    const at = list.findIndex(x => x[0] === now);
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

  const wizFoot = (next, sum) => [backBtn(), sum ? h('span', { class: 'pd-sum', 'aria-live': 'polite' }, sum) : null, h('span', { class: 'pd-grow' }),
    btn('pd-next', 'Continuer', () => { P.resumed = false; next(); }, { class: 'btn primary', disabled: busy() })];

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
      ? btn('pd-next', 'Continuer', () => { P.resumed = false; P.page = 'settings'; paint(true); }, { class: 'btn primary', disabled: P.detecting })
      : btn('pd-go', 'Installer (' + n + ')', () => askMode([]), { class: 'btn primary', disabled: P.detecting || !n || P.running });
    return {
      body: [isLin() ? systemName() : null, scan, profiles, h('div', { class: 'pd-split' }, catList, list)],
      foot: [backBtn(P.wizard ? '‹ Retour' : 'Fermer'), summary, h('span', { class: 'pd-grow' }), P.running && !P.wizard ? btn('pd-see', 'Voir l\'avancement', () => { P.page = 'install'; paint(true); }) : null, next]
    };
  }

  // ---------- Réglages ----------

  // 2.0.1 (demandé) : la barre des tâches se règle avec un aperçu (position et alignement des icônes).
  const TB_POS = [['', 'Ne pas changer'], ['bottom', 'En bas'], ['top', 'En haut'], ['left', 'À gauche'], ['right', 'À droite']];
  const tbIds = () => (isLin() ? [] : [P.tb.pos ? 'tbpos' + P.tb.pos : '', P.tb.al === 'left' ? 'tbleft' : P.tb.al === 'center' ? 'tbalcenter' : ''].filter(Boolean));
  const chosenSettings = () => (P.skipSettings ? [] : Array.from(P.opts).concat(tbIds()));
  function taskbarBlock() {
    const vertical = P.tb.pos === 'left' || P.tb.pos === 'right';
    const chips = (label, id, list, value, pick) => h('div', { class: 'pd-tb-row', role: 'group', 'aria-label': label }, h('span', { class: 'pd-label' }, label),
      list.map(([v, name]) => h('button', { type: 'button', class: 'pd-chip' + (value === v ? ' on' : ''), id: id + '-' + (v || 'keep'), 'aria-pressed': value === v ? 'true' : 'false', onclick: () => { pick(v); paint(); } }, name)));
    const align = [['', 'Ne pas changer'], ['center', 'Au centre'], ['left', vertical ? 'En haut' : 'À gauche']];
    const preview = h('div', { class: 'pd-screen', 'data-pos': P.tb.pos || 'bottom', 'data-al': P.tb.al || 'center', 'aria-hidden': 'true' },
      h('div', { class: 'pd-taskbar' }, [0, 1, 2, 3, 4].map(i => h('span', { class: 'pd-tb-icon' + (i === 0 ? ' start' : '') }))));
    const explorer = async (action) => {
      if (action === 'restart' && !await ask('Redémarrer l\'Explorateur ?', 'La barre des tâches et les fenêtres de dossiers se ferment quelques secondes puis reviennent.', 'Redémarrer l\'Explorateur')) return;
      P.explorerMsg = 'Un instant…'; paint();
      const r = await call('pcExplorer', action);
      P.explorerMsg = (r && r.message) || 'Windows n\'a pas répondu.'; paint();
    };
    return h('section', { class: 'pd-block pd-tb' }, h('h3', null, 'Barre des tâches'),
      h('div', { class: 'pd-tb-grid' }, preview, h('div', { class: 'pd-tb-choices' },
        chips('Position', 'pd-tbpos', TB_POS, P.tb.pos, (v) => { P.tb = { pos: v, al: P.tb.al }; }),
        chips('Icônes', 'pd-tbal', align, P.tb.al, (v) => { P.tb = { pos: P.tb.pos, al: v }; }),
        h('p', null, 'En haut, à gauche et à droite demandent une version récente de Windows 11.'))),
      h('p', null, 'Si la barre ne bouge pas tout de suite, redémarre l\'Explorateur. Si la barre ou les dossiers disparaissent, lance explorer.exe.'),
      h('div', { class: 'row' }, btn('pd-exp-restart', 'Redémarrer l\'Explorateur', () => explorer('restart')), btn('pd-exp-start', 'Lancer explorer.exe', () => explorer('start'))),
      P.explorerMsg ? h('p', { class: 'pd-soft', 'aria-live': 'polite' }, P.explorerMsg) : null);
  }
  // 2.1.1 (demandé) : sous chaque réglage du bureau, sa valeur actuelle, les choix, et « Remettre comme avant ».
  const choiceOf = (x) => (P.values[x.id] && x.choices.some(q => q.code === P.values[x.id]) ? P.values[x.id] : x.choice);
  const pickValue = (x, code) => { P.values[x.id] = code; P.opts.add(x.id); paint(); };
  async function refreshSettings() {
    if (!isLin()) return;
    const r = await call('pcState');
    if (r && r.ok && P.data) { P.data.settings = r.settings; P.data.groups = r.groups; P.undoCount = r.undoCount; }
  }
  async function undoSetting(x) {
    if (P.running) return;
    P.running = true; paint();
    const r = await call('pcUndo', x.id);
    P.running = false;
    const ok = !!(r && r.ok && !r.failed);
    A.toast(ok ? 'Le réglage est remis comme avant.' : 'Le réglage n\'a pas pu être remis comme avant.', !ok);
    delete P.values[x.id]; P.opts.delete(x.id);
    await refreshSettings();
    paint();
  }
  function choiceButtons(x) {
    if (x.choices.length < 2) return null;
    const value = choiceOf(x);
    const chip = (id, label, on, onclick, extra) => h('button', Object.assign({ type: 'button', class: 'pd-chip' + (on ? ' on' : ''), id, onclick }, extra || {}), label);
    if (x.choices.length <= 5) {
      return h('div', { class: 'pd-opts', role: 'group', 'aria-label': x.name },
        x.choices.map((q, i) => chip('pd-v-' + x.id + '-' + i, q.label, value === q.code, () => pickValue(x, q.code), { 'aria-pressed': value === q.code ? 'true' : 'false' })));
    }
    // Beaucoup de choix (nombre d'espaces de travail) : un moins et un plus, faciles à la manette.
    const at = Math.max(0, x.choices.findIndex(q => q.code === value));
    const step = (d) => pickValue(x, x.choices[(at + d + x.choices.length) % x.choices.length].code);
    return h('div', { class: 'pd-opts', role: 'group', 'aria-label': x.name },
      chip('pd-v-' + x.id + '-less', '−', false, () => step(-1), { 'aria-label': 'Valeur précédente' }),
      h('span', { class: 'pd-stepvalue', 'aria-live': 'polite' }, x.choices[at].label),
      chip('pd-v-' + x.id + '-more', '+', false, () => step(1), { 'aria-label': 'Valeur suivante' }));
  }
  function linuxSetting(x) {
    if (x.kind === 'guide') {
      return h('div', { class: 'pd-set pd-guide' }, h('h4', null, x.name), h('p', { class: 'pd-soft' }, x.desc), h('ol', null, x.steps.map(t => h('li', null, t))),
        h('div', { class: 'row' }, btn('pd-guide-' + x.id, 'Ouvrir les réglages du clavier', async () => {
          const r = await call('pcOpen', x.open);
          if (r && !r.ok) A.toast(r.message, true);
        })));
    }
    // 2.1.1 : connexion automatique et menu de démarrage. Pas pris en charge ici : la raison est dite, rien à cocher.
    if (x.kind === 'admin' && x.unavailable) {
      return h('div', { class: 'pd-set pd-guide' }, h('h4', null, x.name), h('p', { class: 'pd-soft' }, x.desc), h('p', { class: 'pd-soft' }, x.unavailable),
        x.changed ? h('div', { class: 'row' }, btn('pd-undo-' + x.id, 'Remettre comme avant', () => undoSetting(x), { class: 'btn pd-mini', disabled: P.running })) : null);
    }
    return h('div', { class: 'pd-set' },
      checkRow('pd-set-' + x.id, x.name, x.desc, P.opts.has(x.id), (on) => { if (on) P.opts.add(x.id); else P.opts.delete(x.id); paint(); },
        x.kind === 'admin' ? { badges: badge('Mot de passe administrateur') } : undefined),
      h('div', { class: 'pd-set-more' },
        x.current ? h('span', { class: 'pd-soft', 'data-notr': '' }, I18N.t('Actuellement : {v}', { v: I18N.t(x.current) })) : null,
        choiceButtons(x),
        x.changed ? btn('pd-undo-' + x.id, 'Remettre comme avant', () => undoSetting(x), { class: 'btn pd-mini', disabled: P.running }) : null,
        x.warn && x.risky.includes(choiceOf(x)) ? h('p', { class: 'pd-warn', role: 'note' }, x.warn) : null,
        x.note ? h('p', { class: 'pd-soft' }, x.note) : null));
  }
  function pageSettings() {
    if (!P.data) return { body: [spin('Un instant…')], foot: [backBtn()] };
    const cards = P.data.groups.map(g => {
      const items = P.data.settings.filter(x => x.group === g.id && !x.hidden);
      if (!items.length) return null;
      if (isLin()) return { n: items.length + 1, el: h('section', { class: 'pd-group' }, h('h3', null, g.name), h('div', { class: 'pd-setgrid' }, items.map(linuxSetting))) };
      return { n: items.length + 1, el: h('section', { class: 'pd-group' }, h('h3', null, g.name), items.map(x => checkRow('pd-set-' + x.id, x.name, x.desc, P.opts.has(x.id), async (on) => {
        if (on && x.danger && !await ask('Ne plus demander les autorisations ?', 'Windows ne te préviendra plus quand un programme veut modifier le PC. C\'est déconseillé. Tu pourras annuler ce réglage ici.', 'Oui, je le veux', true)) return;
        if (on) P.opts.add(x.id); else P.opts.delete(x.id);
        paint();
      }, { badges: [x.danger ? badge('Déconseillé', 'bad') : null, x.admin ? badge('Autorisation de Windows') : null, x.noUndo ? badge('Sans annulation') : null] }))) };
    }).filter(Boolean);
    // Chaque rubrique va dans la colonne la moins remplie : plus de grands blocs vides.
    const columns = [[], []], filled = [0, 0];
    for (const c of cards) { const i = filled[1] < filled[0] ? 1 : 0; columns[i].push(c.el); filled[i] += c.n; }
    const restore = isLin() ? (cards.length ? null : h('p', { class: 'pd-catdesc' }, 'Les réglages du bureau sont prévus pour KDE Plasma et GNOME.'))
      : checkRow('pd-restore', 'Créer d\'abord un point de restauration Windows', 'Un filet de sécurité de Windows, en plus du bouton « Remettre comme avant ».', P.restore, (on) => { P.restore = on; paint(); }, { badges: badge('Autorisation de Windows') });
    const n = P.opts.size + tbIds().length;
    const summary = h('span', { class: 'pd-sum', 'aria-live': 'polite' }, n === 0 ? 'Aucun réglage choisi' : n === 1 ? '1 réglage choisi' : n + ' réglages choisis');
    const next = (skip) => {
      P.skipSettings = skip; P.resumed = false;
      if (!P.wizard) { askMode(chosenSettings()); return; }
      P.pending = chosenSettings();
      if (!toInstall().length) { go('verify'); return; }
      if (!modesHere().some(m => m[0] === P.mode)) P.mode = 'auto';
      P.page = 'mode'; paint('#pd-mode-' + P.mode);
    };
    const foot = P.wizard
      ? [backBtn(), summary, h('span', { class: 'pd-grow' }),
        btn('pd-skip', 'Passer', () => next(true)),
        btn('pd-apply', 'Continuer', () => next(false), { class: 'btn primary', disabled: P.running || P.detecting })]
      : [backBtn('Fermer'), summary, h('span', { class: 'pd-grow' }),
        P.undoCount ? btn('pd-undo', 'Remettre comme avant', undo, { disabled: P.running }) : null,
        btn('pd-apply', 'Appliquer', () => { P.skipSettings = false; start(chosenSettings(), []); }, { class: 'btn primary', disabled: P.running || !n })];
    // Linux : une rubrique par bloc, sur toute la largeur (deux réglages côte à côte : gauche et droite à la manette).
    const list = isLin() ? h('div', { class: 'pd-col' }, cards.map(c => c.el)) : h('div', { class: 'pd-groups' }, columns.map(c => h('div', { class: 'pd-col' }, c)));
    return { body: [restore, isLin() ? null : taskbarBlock(), list], foot };
  }

  async function undo() {
    if (!await ask('Remettre comme avant ?', 'Les réglages faits par Omni retrouvent leur ancienne valeur. Les logiciels installés restent.', 'Remettre comme avant')) return;
    P.running = true; P.summary = 'Annulation en cours…'; paint();
    const r = await call('pcUndo');
    await refreshSettings();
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
  // Les dossiers ou formes choisis (false : un dossier n'est pas utilisable).
  function prepareInstall() {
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
          return false;
        }
        P.installOpts.paths[x.id] = p;
      }
    }
    return true;
  }
  function runChosen() {
    if (!prepareInstall()) return;
    keepChoices();
    if (P.wizard) { go('verify'); return; }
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
        btn('pd-run', P.wizard ? 'Continuer' : P.pending.length ? 'Appliquer et installer' : 'Installer', runChosen, { class: 'btn primary', disabled: P.running })]
    };
  }

  // ---------- Vérification (assistant Windows) ----------
  const METHOD = { store: 'Microsoft Store', page: 'Page officielle', feature: 'Fonction de Windows' };
  function pageVerify() {
    if (!P.data || P.detecting || !P.det) return { body: [spin('Omni regarde ton PC…')], foot: [backBtn()] };
    const settings = chosenSettings();
    const list = toInstall().map(id => byId(P.data.software, id));
    const here = visibleSoftware().filter(x => P.sel.has(x.id) && installed(x.id));
    const names = (ids) => ids.map(id => (byId(P.data.settings, id) || {}).name || id);
    const block = (title, ...content) => h('section', { class: 'pd-block' }, h('h3', null, title), content);
    const mode = modesHere().find(m => m[0] === P.mode);
    // Sous Linux : d'où vient chaque logiciel, et la valeur choisie pour chaque réglage.
    const source = (x) => { const f = P.mode === 'semi' ? fmtOf(x) : pickFmt(x, P.prefer); return canFmt(x, f) ? fmtName(x, f) : 'Page officielle'; };
    const valueOf = (id) => { const x = byId(P.data.settings, id); const q = x && x.choices && x.choices.find(c => c.code === choiceOf(x)); return q ? q.label : ''; };
    const rows = list.map(x => h('li', { class: 'pd-item wait' }, h('span', { class: 'pd-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'pd-text' }, h('span', { class: 'pd-name' }, x.name), !isLin() && P.mode === 'semi' && movable(x) ? h('span', { class: 'pd-desc', 'data-notr': '' }, pathOf(x)) : null),
      h('span', { class: 'pd-status' }, isLin() ? source(x) : METHOD[x.method] || 'winget')));
    const body = [
      h('div', { class: 'pd-two' },
        block('Compte', h('p', null, P.acct.done ? 'Nouveau compte créé.' : 'Compte actuel gardé.')),
        isLin() ? block('Mises à jour', h('p', null, P.upg && !P.running ? P.summary || 'Mises à jour faites depuis Omni.' : 'Pas installées depuis Omni : tu pourras le faire plus tard.'))
          : block('Mises à jour de Windows', h('p', null, P.wuDone && P.wuMsg ? P.wuMsg : 'Pas installées depuis Omni : tu pourras le faire plus tard.'))),
      block(I18N.t('Réglages ({n})', { n: settings.length }),
        settings.length && isLin() ? h('ul', { class: 'pd-items' }, settings.map(id => h('li', { class: 'pd-item wait' }, h('span', { class: 'pd-dot', 'aria-hidden': 'true' }),
          h('span', { class: 'pd-text' }, h('span', { class: 'pd-name' }, names([id])[0])), h('span', { class: 'pd-status' }, valueOf(id)))))
          : h('p', null, settings.length ? names(settings).join(' · ') : 'Aucun réglage.'),
        settings.length && !isLin() ? h('p', null, P.restore ? 'Un point de restauration est créé avant.' : 'Pas de point de restauration.') : null,
        settings.length && isLin() ? h('p', null, 'Chaque réglage pourra être remis comme avant.') : null),
      block(I18N.t('Logiciels à installer ({n})', { n: list.length }),
        list.length ? h('p', null, mode ? I18N.t('Mode : {name}.', { name: I18N.t(mode[1]) }) : '') : h('p', null, 'Rien à installer.'),
        list.length ? h('ul', { class: 'pd-items' }, rows) : null),
      here.length ? block('Déjà là, ignorés', h('p', { 'data-notr': '' }, here.map(x => x.name).join(' · '))) : null];
    const nothing = !settings.length && !list.length;
    return {
      body,
      foot: [backBtn(), h('span', { class: 'pd-grow' }),
        btn('pd-go', nothing ? 'Continuer' : 'Tout est bon, lancer', () => {
          P.resumed = false;
          if (nothing) { go('bloat'); return; }
          if (list.length && !prepareInstall()) return;
          start(settings, toInstall());
        }, { class: 'btn primary', disabled: P.running })]
    };
  }

  // ---------- Installation ----------

  const STATUS = { wait: 'En attente', run: 'En cours…', ok: 'Fait', skip: 'À faire à la main', passed: 'Passé', fail: 'Échec', paused: 'En pause', get: 'Téléchargement…', install: 'Installation…' };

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
      const values = {};
      if (isLin()) for (const id of settingIds) { const x = byId(P.data.settings, id); if (x && x.choices) values[id] = choiceOf(x); }
      const r = await call('pcApply', settingIds, { restore, values });
      if (r && r.ok) { P.undoCount = r.undoCount; if (r.refused) P.summary = 'Tu as refusé l\'autorisation de Windows : ces réglages n\'ont pas été faits.'; }
      else {
        P.summary = (r && r.message) || 'Les réglages ont échoué.';
        for (const id of settingIds) P.status.set('setting:' + id, { status: 'fail', detail: '' });
      }
      if (restore && !P.status.has('setting:restore')) P.status.set('setting:restore', { status: r && r.restored ? 'ok' : 'fail', detail: '' });
      await refreshSettings();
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
    if (!P.paused && !P.wizard) await loadWu();   // l'assistant a déjà eu son étape « Mises à jour »
  }
  async function loadWu() {
    const w = await call('pcWindowsUpdates');
    P.wu = w && w.ok ? (w.linux ? w.distro : w.count) : -1;
    P.tool = !!(w && w.ok && w.tool);
    P.sys = !!(w && w.ok && w.system);
    paint();
  }
  // 2.1.1 : GLF OS : la mise à jour du système d'un bouton (le système demande le mot de passe).
  async function updateSystem() {
    if (P.running) return;
    P.running = true; P.sysMsg = 'wait'; paint();
    const r = await call('pcSystemUpdate');
    P.running = false;
    P.sysMsg = (r && r.message) || 'La mise à jour de GLF OS n\'a pas abouti.';
    A.toast(P.sysMsg, !(r && r.ok));
    paint();
  }
  const systemButton = () => (P.sys ? [P.sysMsg ? null : h('p', { class: 'pd-soft' }, 'Tu peux aussi lancer la mise à jour maintenant : une fenêtre te demandera ton mot de passe.'),
    h('div', { class: 'row' }, btn('pd-sysup', 'Mettre à jour GLF OS', updateSystem, { disabled: P.running })),
    P.sysMsg === 'wait' ? spin('Mise à jour de GLF OS… Cela peut prendre longtemps : ne ferme pas Omni.') : P.sysMsg ? h('p', { class: 'pd-soft', 'aria-live': 'polite' }, P.sysMsg) : null] : null);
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
    else if (p.kind === 'wu') {
      const status = p.status === 'run' ? 'get' : p.status;
      const it = P.wuList.find(x => x.id === p.id);
      if (it) it.status = status; else P.wuList.push({ id: p.id, title: p.detail || p.id, status });
      P.wuTotal = p.total || P.wuTotal;
    } else if (p.kind === 'upgrade') P.upg = { done: p.done, total: p.total, detail: p.detail };
    if (isOpen() && (P.page === 'install' || P.page === 'bloat' || P.page === 'manual' || ((p.kind === 'wu' || p.kind === 'upgrade') && P.page === 'updates'))) paint();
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

  const progressBar = (done, total) => h('div', { class: 'pd-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(done) },
    h('div', { class: 'pd-fill', style: 'width:' + (total ? Math.round(done * 100 / total) : 100) + '%' }));
  // 2.1.1 (demandé) : recommencer ce qui a échoué, et copier un rapport sans rien de personnel.
  const failed = () => P.queue.filter(x => (P.status.get(x.kind + ':' + x.id) || {}).status === 'fail' && x.id !== 'restore');
  async function retryFailed() {
    if (P.running) return;
    const list = failed();
    if (!list.length) return;
    const settingIds = list.filter(x => x.kind === 'setting').map(x => x.id), softwareIds = list.filter(x => x.kind === 'install').map(x => x.id);
    for (const x of list) P.status.delete(x.kind + ':' + x.id);
    P.summary = ''; P.running = true; paint();
    if (settingIds.length) {
      const values = {};
      if (isLin()) for (const id of settingIds) { const x = byId(P.data.settings, id); if (x && x.choices) values[id] = choiceOf(x); }
      const r = await call('pcApply', settingIds, { restore: false, values });
      if (!r || !r.ok) for (const id of settingIds) P.status.set('setting:' + id, { status: 'fail', detail: (r && r.message) || '' });
      await refreshSettings();
    }
    await runInstalls(softwareIds);
  }
  async function copyReport() {
    const lines = ['Omni : rapport du premier démarrage'];
    const pc = await call('systemInfo');
    if (pc && pc.ok && pc.text) lines.push('', pc.text);
    if (P.data && P.data.distro) lines.push('', 'Système : ' + P.data.distro.name + (P.data.desktop ? ' (' + P.data.desktop.toUpperCase() + ')' : ''));
    lines.push('', 'Étapes :');
    for (const x of P.queue) {
      const st = P.status.get(x.kind + ':' + x.id) || { status: 'wait', detail: '' };
      lines.push('- ' + x.name + ' : ' + (STATUS[st.status] || st.status) + (st.detail ? ' (' + st.detail + ')' : ''));
    }
    const r = await call('copyText', lines.join('\n').slice(0, 19000));
    A.toast(r && r.ok === false ? 'Copie impossible.' : 'Rapport copié : colle-le dans un message.', !!(r && r.ok === false));
  }
  function pageInstall() {
    const total = P.queue.length;
    const doneN = P.queue.filter(x => ['ok', 'skip', 'passed', 'fail'].includes((P.status.get(x.kind + ':' + x.id) || {}).status)).length;
    const bar = progressBar(doneN, total);
    const head = h('div', { class: 'pd-scan' }, P.running ? spin(doneN + ' sur ' + total + ' faits') : h('span', null, P.summary || doneN + ' sur ' + total + ' faits'), h('span', { class: 'pd-soft' }, isLin() ? (srcs().nix ? 'Les logiciels viennent de Flathub (Flatpak) ou de nixpkgs (Nix).' : srcs().arch ? 'Les logiciels viennent de Flathub (Flatpak), de CachyOS ou de l\'AUR.' : 'Les logiciels viennent de Flathub (Flatpak).') : 'Les logiciels viennent de winget ou du site de leur éditeur.'));
    const items = h('ul', { class: 'pd-items' }, P.queue.map(x => statusLine(x.kind + ':' + x.id, x.name)));
    const wu = P.running || P.paused || P.wizard ? null : isLin() ? (P.wu === null ? null : h('div', { class: 'pd-wu' }, h('span', null, systemText()), toolButton())) : h('div', { class: 'pd-wu' },
      h('span', null, P.wu === null ? 'Recherche des mises à jour de Windows…' : P.wu < 0 ? 'Les mises à jour de Windows n\'ont pas pu être cherchées.' : P.wu ? P.wu + ' mises à jour de Windows disponibles.' : 'Windows est à jour.'),
      P.wu ? btn('pd-wu', 'Ouvrir Windows Update', () => call('pcOpen', 'updates')) : null);
    const foot = [
      P.undoCount && !P.running ? btn('pd-undo', 'Remettre comme avant', undo) : null,
      !P.running && failed().length ? btn('pd-retry', 'Réessayer les échecs', retryFailed) : null,
      !P.running && P.queue.length ? btn('pd-report', 'Copier le rapport', copyReport) : null,
      h('span', { class: 'pd-grow' }),
      P.running ? btn('pd-pause', 'Mettre en pause', () => { call('pcStop'); P.summary = 'Pause demandée : le logiciel en cours se termine d\'abord.'; A.toast(P.summary); }) : null,
      !P.running && P.paused ? btn('pd-resume', 'Reprendre', () => { const ids = remaining(); P.summary = ''; runInstalls(ids); }) : null,
      P.wizard
        ? btn('pd-done', 'Continuer', () => go('bloat'), { class: 'btn primary', disabled: P.running })
        : btn('pd-done', P.running ? 'Fermer (l\'installation continue)' : 'Terminé', close, { class: 'btn primary x-btn' })
    ];
    return { body: [head, bar, items, wu], foot };
  }

  // ---------- Mises à jour ----------

  async function loadSystem() {
    P.wu = null; P.summary = ''; paint();
    await loadWu();
  }
  // Windows : télécharger et installer depuis Omni (2.0.1, demandé), avec les deux options cochées d'avance.
  async function wuAction(kind) {
    P.wuRun = kind; P.wuRestart = false;
    P.wuMsg = kind === 'search' ? 'Recherche en cours, parfois quelques minutes…' : kind === 'options' ? 'Application des choix…' : 'Recherche des mises à jour, puis installation. Cela peut être long : ne ferme pas Omni.';
    if (kind === 'install') { P.wuList = []; P.wuTotal = 0; P.wuDone = false; }
    paint();
    const req = { fast: P.wuFast, other: P.wuOther };
    const r = await call(kind === 'search' ? 'pcWindowsUpdates' : kind === 'options' ? 'pcWuOptions' : 'pcWuInstall', req);
    P.wuRun = '';
    if (kind === 'search') P.wuMsg = r && r.ok ? (r.count ? r.count + ' mises à jour de Windows disponibles.' : 'Windows est à jour.') : 'La recherche n\'a pas abouti : ouvre Windows Update.';
    else if (kind === 'options') P.wuMsg = r && r.ok ? 'Choix appliqués.' : (r && r.message) || 'Les choix n\'ont pas pu être appliqués.';
    else if (!r || !r.ok) P.wuMsg = (r && r.message) || 'Les mises à jour n\'ont pas abouti : ouvre Windows Update.';
    else {
      P.wuDone = true;
      P.wuRestart = !!r.restart;
      const parts = [r.total ? r.done + ' mises à jour installées.' : 'Windows est à jour.'];
      if (r.failed) parts.push(r.failed + ' n\'ont pas pu être installées.');
      if (r.later) parts.push(r.later + ' demandent une réponse : ouvre Windows Update.');
      P.wuMsg = parts.join(' ');
    }
    if (!P.wuRestart) { paint(); return; }
    // Le redémarrage demandé est au bas de la page : on l'amène sous les yeux.
    paint('#pd-wu-restart');
    const again = hostEl() && hostEl().querySelector('#pd-wu-restart');
    if (again) again.scrollIntoView({ block: 'nearest' });
  }
  async function restartNow() {
    if (!await ask('Redémarrer le PC maintenant ?', winWizard() ? 'Enregistre ton travail : tout ce qui est ouvert sera fermé. Omni se rouvrira et reprendra à l\'étape suivante.' : 'Enregistre ton travail : tout ce qui est ouvert sera fermé.', 'Redémarrer')) return;
    if (winWizard()) {
      const snap = Object.assign(snapshot(), { page: 'disks' });
      P.ready = false;
      await call('pcResumeSave', snap);
    }
    const r = await call('pcRestart', { reopen: winWizard() });
    if (!r || !r.ok) { if (winWizard()) P.ready = true; A.toast((r && r.message) || 'Windows n\'a pas accepté le redémarrage.', true); }
  }
  function windowsBlock() {
    const off = !!P.wuRun;
    const done = P.wuList.filter(x => x.status === 'ok' || x.status === 'fail').length;
    return h('div', { class: 'pd-block' }, h('h3', null, 'Windows'),
      checkRow('pd-wu-fast', 'Recevoir les dernières mises à jour dès que possible', 'Windows 11 22H2 ou plus récent.', P.wuFast, (on) => { P.wuFast = on; paint(); }, { disabled: off }),
      checkRow('pd-wu-other', 'Recevoir les mises à jour des autres produits Microsoft', 'Office et les autres logiciels de Microsoft.', P.wuOther, (on) => { P.wuOther = on; paint(); }, { disabled: off }),
      h('p', null, 'Ces choix sont appliqués avant l\'installation, et avant le redémarrage. En installant, tu acceptes les conditions de Microsoft de chaque mise à jour.'),
      h('div', { class: 'row' },
        btn('pd-wu-install', 'Télécharger et installer', () => wuAction('install'), { class: 'btn primary', disabled: off }),
        btn('pd-wu-apply', 'Appliquer seulement les choix', () => wuAction('options'), { disabled: off || (!P.wuFast && !P.wuOther) }),
        btn('pd-wu-search', 'Chercher seulement', () => wuAction('search'), { disabled: off }),
        btn('pd-wu-open', 'Ouvrir Windows Update', () => call('pcOpen', 'updates'))),
      P.wuTotal ? progressBar(done, P.wuTotal) : null,
      P.wuRun ? spin(P.wuMsg) : P.wuMsg ? h('p', { class: 'pd-strong', 'aria-live': 'polite' }, P.wuMsg) : null,
      P.wuList.length ? h('ul', { class: 'pd-items' }, P.wuList.map(x => h('li', { class: 'pd-item ' + x.status }, h('span', { class: 'pd-dot', 'aria-hidden': 'true' }),
        h('span', { class: 'pd-text' }, h('span', { class: 'pd-name', 'data-notr': '' }, x.title)), h('span', { class: 'pd-status' }, STATUS[x.status] || '')))) : null,
      P.wuRestart ? h('div', { class: 'pd-restart' }, h('span', null, 'Un redémarrage est nécessaire pour terminer.'), btn('pd-wu-restart', 'Redémarrer maintenant', restartNow, { class: 'btn primary' })) : null);
  }
  // 2.1.1 (demandé) : sous Linux, on voit les mises à jour avant, et on coche celles qu'on veut.
  async function searchUpdates() {
    P.updates = 'wait'; paint();
    const r = await call('pcUpgradeList');
    P.updates = r && r.ok ? r.items : null;
    if (r && r.ok) P.upSel = new Set(r.items.map(x => x.id)); else P.summary = (r && r.message) || 'La recherche des mises à jour a échoué.';
    paint(Array.isArray(P.updates) && P.updates.length ? '#pd-upgrade-some' : '#pd-up-search');
  }
  async function upgrade(only) {
    P.running = true; P.upg = null; P.summary = 'Mise à jour en cours, parfois longue…'; paint();
    const r = await call('pcUpgradeAll', only ? { only } : undefined);
    P.running = false; P.summary = (r && r.message) || 'La mise à jour a échoué.';
    if (P.upg && r && r.ok) P.upg = { done: P.upg.total, total: P.upg.total, detail: '' };
    if (r && r.ok) P.updates = null;
    paint();
  }
  function updateList() {
    if (!isLin()) return null;
    if (P.updates === 'wait') return spin('Recherche des mises à jour…');
    if (!Array.isArray(P.updates)) return null;
    if (!P.updates.length) return h('p', { class: 'pd-strong' }, 'Tous les Flatpak sont à jour.');
    return h('div', { class: 'pd-uplist' }, P.updates.map(x => checkRow('pd-up-' + x.id, x.name, '', P.upSel.has(x.id), (on) => { if (on) P.upSel.add(x.id); else P.upSel.delete(x.id); paint(); }, { disabled: P.running })));
  }
  function pageUpdates() {
    const win = isLin() ? h('div', { class: 'pd-block' }, h('h3', null, 'Système'), h('p', null, P.wu === null ? 'Un instant…' : systemText()), P.tool ? h('div', { class: 'row' }, toolButton()) : null, systemButton())
      : windowsBlock();
    const up = P.upg;
    const soft = h('div', { class: 'pd-block' }, h('h3', null, 'Logiciels'),
      h('p', null, P.summary || (isLin() ? (srcs().nix ? 'Met à jour les Flatpak et les paquets Nix installés pour ton compte.' : 'Met à jour les Flatpak installés pour ton compte.') : 'Met à jour, avec winget, tous les logiciels qui ont une version plus récente. Windows peut demander des autorisations.')),
      updateList(),
      h('div', { class: 'row' }, btn('pd-upgrade', 'Tout mettre à jour', () => upgrade(null), { disabled: P.running }),
        isLin() && Array.isArray(P.updates) && P.updates.length ? btn('pd-upgrade-some', 'Mettre à jour la sélection', () => upgrade(Array.from(P.upSel)), { class: 'btn primary', disabled: P.running || !P.upSel.size }) : null,
        isLin() ? btn('pd-up-search', 'Voir les mises à jour', searchUpdates, { disabled: P.running || P.updates === 'wait' }) : null),
      up ? progressBar(up.done, up.total) : null,
      up && P.running && up.detail ? h('p', { class: 'pd-soft' }, I18N.t('{n} sur {total} : {name}', { n: up.done, total: up.total, name: up.detail })) : null,
      P.running ? spin('Ne ferme pas Omni.') : null);
    return { body: [win, soft], foot: P.wizard ? wizFoot(() => go('disks')) : [backBtn('Fermer')] };
  }

  // ---------- Applications préinstallées ----------

  const bloatItems = () => (isLin() ? (P.items || []).concat(P.others) : P.data.bloat);
  async function loadBloat() {
    P.present = null; P.items = null; P.others = []; P.status = new Map(); P.summary = '';
    const wanted = P.bloatWanted || [];
    P.bloat = new Set(); P.bloatWanted = null; paint(true);
    const r = await call('pcBloatList');
    P.present = r && r.ok ? r.present : [];
    for (const id of wanted) if (P.present.includes(id)) P.bloat.add(id);
    P.items = (r && r.ok && r.items) || [];
    // 2.1.1 (Linux) : les applications Flatpak qu'Omni n'a pas installées, dans une rubrique à part.
    P.others = (r && r.ok && r.others) || [];
    if (P.others.length) P.present = P.present.concat(P.others.map(x => x.id));
    for (const id of wanted) if (P.others.some(x => x.id === id)) P.bloat.add(id);
    if (r && !r.ok) P.summary = r.message;
    paint();
  }
  // Linux : deux rubriques, ce qu'Omni a installé puis les applications Flatpak déjà là.
  function linuxBloat(list, rows) {
    const other = new Set(P.others.map(x => x.id));
    const mine = rows.filter((r, i) => !other.has(list[i].id)), theirs = rows.filter((r, i) => other.has(list[i].id));
    return h('div', { class: 'pd-list' },
      h('h3', { class: 'pd-subhead' }, 'Installés par Omni'),
      mine.length ? mine : h('p', { class: 'pd-catdesc' }, 'Omni n\'a installé aucun logiciel pour le moment.'),
      theirs.length ? [h('h3', { class: 'pd-subhead' }, 'Applications Flatpak déjà là'), theirs] : null);
  }
  function pageBloat() {
    const last = () => btn('pd-done', P.host === 'onb' ? 'Configurer Omni' : 'Terminer', finish, { class: 'btn primary', disabled: P.running });
    if (!P.data || P.present === null) return { body: [spin(isLin() ? 'Omni regarde les logiciels du PC…' : 'Omni regarde les applications de Windows…')], foot: P.wizard ? [backBtn('Terminer')] : [backBtn('Fermer')] };
    const list = bloatItems().filter(x => P.present.includes(x.id) || P.status.has('bloat:' + x.id));
    const rows = list.map(x => {
      const st = P.status.get('bloat:' + x.id);
      if (st) return h('ul', { class: 'pd-items one' }, statusLine('bloat:' + x.id, x.name));
      return checkRow('pd-bl-' + x.id, x.name, x.desc, P.bloat.has(x.id), (on) => { if (on) P.bloat.add(x.id); else P.bloat.delete(x.id); paint(); },
        { badges: x.flag === 'keep' ? badge('Utile, à garder', 'ok') : x.flag === 'warn' ? badge('Attention', 'bad') : x.flag === 'game' ? badge('Sert aux joueurs', 'ok') : null });
    });
    const body = [h('div', { class: 'pd-scan' }, h('span', null, P.summary || (isLin() ? 'Coche ce que tu veux retirer : rien n\'est coché d\'avance. Les réglages et les fichiers de chaque logiciel sont gardés.' : 'Coche ce que tu veux retirer : rien n\'est coché d\'avance. Une application retirée se réinstalle depuis le Microsoft Store.'))),
      isLin() ? linuxBloat(list, rows)
        : list.length ? h('div', { class: 'pd-list' }, rows) : h('p', { class: 'pd-catdesc' }, 'Aucune de ces applications n\'est installée.')];
    const n = P.bloat.size;
    const asked = Array.from(P.status.keys()).filter(k => k.startsWith('bloat:'));
    if (asked.length) body.splice(1, 0, progressBar(asked.filter(k => ['ok', 'fail'].includes(P.status.get(k).status)).length, asked.length));
    if (P.wizard && window.api.pcChoicesStart) body.unshift(h('div', { class: 'pd-keep' }, h('span', null, 'Pour refaire ce PC plus tard sans tout recocher :'),
      btn('pd-choix-save', 'Garder mes choix sur le téléphone', () => openChoices('save', 'bloat'), { disabled: P.running })));
    const useless = isLin() ? [] : list.filter(x => !x.flag && !P.status.has('bloat:' + x.id));
    const some = useless.length ? btn('pd-bl-some', 'Cocher les inutiles', () => { for (const x of useless) P.bloat.add(x.id); paint(); }, { disabled: P.running }) : null;
    const go_ = btn('pd-bl-go', 'Retirer', removeBloat, { class: 'btn primary danger', disabled: !n || P.running });
    return {
      body,
      foot: P.wizard
        ? [h('span', { class: 'pd-sum' }, n + ' cochées'), some, h('span', { class: 'pd-grow' }), go_, last()]
        : [backBtn('Fermer'), h('span', { class: 'pd-sum' }, n + ' cochées'), some, h('span', { class: 'pd-grow' }), go_]
    };
  }
  async function removeBloat() {
    const ids = Array.from(P.bloat);
    if (!await ask('Retirer ' + ids.length + ' applications ?', ids.map(id => (byId(bloatItems(), id) || {}).name).join(', '), 'Retirer', true)) return;
    P.running = true; P.bloat = new Set(); for (const id of ids) P.status.set('bloat:' + id, { status: 'wait', detail: '' }); paint();
    const r = await call('pcBloatRemove', ids);
    P.running = false;
    if (r && r.ok) P.removed = P.removed.concat(ids);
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
    if (P.disks === null) return { body: [spin('Lecture des disques…')], foot: [backBtn(P.wizard ? undefined : 'Fermer')] };
    if (isLin()) return pageDisksLinux();
    const cards = P.disks.map(d => h('div', { class: 'pd-disk' + (d.locked ? ' locked' : ''), 'data-disk': String(d.number) },
      h('div', { class: 'pd-disk-head' }, d.name ? h('b', { 'data-notr': '' }, d.name) : h('b', null, 'Disque'), h('span', { class: 'pd-soft' }, size(d.size) + ' · ' + d.bus)),
      h('div', { class: 'pd-parts' }, d.parts.length ? d.parts.map(p => h('span', { class: 'pd-part' }, (p.letter ? p.letter + ': ' : '') + (p.label ? p.label + ' · ' : '') + size(p.size) + (p.fs ? ' · ' + p.fs : ''))) : h('span', { class: 'pd-soft' }, 'Aucune partition')),
      d.locked ? h('p', { class: 'pd-lock' }, d.locked + '.') : btn('pd-fmt-' + d.number, 'Formater…', () => { P.disk = d; P.form = { label: '', letter: (d.parts.find(p => p.letter) || {}).letter || '', fs: 'NTFS', word: '' }; P.page = 'format'; P.summary = ''; paint(true); }, { class: 'btn danger' })));
    const body = [h('div', { class: 'pd-scan' }, h('span', null, P.summary || 'Le disque de Windows et celui d\'Omni ne sont jamais touchés.')), h('div', { class: 'pd-disks' }, cards)];
    if (P.needAdmin) body.push(btn('pd-disk-admin', 'Autoriser la lecture des disques', () => loadDisks(true), { class: 'btn primary' }));
    const again = btn('pd-disk-again', 'Actualiser', () => loadDisks(false));
    return { body, foot: winWizard() ? [backBtn(), again, h('span', { class: 'pd-grow' }), btn('pd-next', 'Continuer', () => { P.resumed = false; go('software'); }, { class: 'btn primary' })]
      : [backBtn('Fermer'), h('span', { class: 'pd-grow' }), again] };
  }
  // Linux (2.1.1) : ajouter un disque, le formater avant, donner les droits. Le disque du système reste fermé.
  const DISK_ACTS = { add: 'Ajouter', format: 'Formater et ajouter…', rights: 'Autoriser à écrire' };
  function openDisk(d, p, action) {
    P.form = { key: p.key, action, name: p.suggested || 'disque', word: '', take: false, disk: d.name, part: p };
    P.summary = ''; P.page = 'diskform'; paint(true);
  }
  function pageDisksLinux() {
    const partText = (p) => (p.label ? p.label + ' · ' : '') + size(p.size) + (p.fs ? ' · ' + p.fs : '') + (p.mount ? ' · ' + p.mount : '');
    const cards = P.disks.map(d => h('div', { class: 'pd-disk' + (d.locked ? ' locked' : ''), 'data-disk': String(d.number) },
      h('div', { class: 'pd-disk-head' }, d.name ? h('b', { 'data-notr': '' }, d.name) : h('b', null, 'Disque'), h('span', { class: 'pd-soft' }, size(d.size) + (d.bus ? ' · ' + d.bus : ''))),
      h('div', { class: 'pd-dparts' }, d.parts.length ? d.parts.map((p, i) => h('div', { class: 'pd-dpart' },
        h('div', { class: 'pd-dinfo' }, h('b', { 'data-notr': '' }, partText(p)), p.note ? h('span', { class: 'pd-soft' }, p.note) : null),
        (p.actions || []).map(a => btn('pd-disk-' + d.number + '-' + i + '-' + a, DISK_ACTS[a], () => openDisk(d, p, a), { class: 'btn pd-mini' + (a === 'format' ? ' danger' : '') }))))
        : h('span', { class: 'pd-soft' }, 'Aucune partition : ouvre le gestionnaire de partitions pour en créer une, puis actualise.')),
      d.locked ? h('p', { class: 'pd-lock' }, d.locked + '.') : null));
    return {
      body: [h('div', { class: 'pd-scan' }, h('span', { 'aria-live': 'polite' }, P.summary || 'Ajoute un disque pour qu\'il soit là à chaque démarrage. Le disque du système n\'est jamais formaté.')), h('div', { class: 'pd-disks' }, cards)],
      foot: P.wizard
        ? [backBtn(), btn('pd-disk-again', 'Actualiser', () => loadDisks(false)), btn('pd-disk-tool', 'Ouvrir le gestionnaire de partitions', () => openSys('disks')), h('span', { class: 'pd-grow' }),
          btn('pd-next', 'Continuer', () => { P.resumed = false; go('software'); }, { class: 'btn primary' })]
        : [backBtn('Fermer'), h('span', { class: 'pd-grow' }), btn('pd-disk-again', 'Actualiser', () => loadDisks(false)),
          btn('pd-disk-tool', 'Ouvrir le gestionnaire de partitions', () => openSys('disks'))]
    };
  }
  function pageDiskForm() {
    const f = P.form, p = f.part;
    const format = f.action === 'format', rights = f.action === 'rights';
    const ready = () => !P.running && (rights || /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/.test(f.name)) && (!format || f.word === 'FORMATER');
    const go_ = btn('pd-dk-go', format ? 'Formater et ajouter' : rights ? 'Autoriser à écrire' : 'Ajouter le disque', doDisk, { class: 'btn primary' + (format ? ' danger' : ''), disabled: !ready() });
    const input = (id, value, onInput, extra) => h('input', Object.assign({ type: 'text', id, value, oninput: (e) => { onInput(e.target.value); go_.disabled = !ready(); }, autocomplete: 'off', spellcheck: 'false' }, extra || {}));
    const what = (p.label ? p.label + ' · ' : '') + size(p.size) + (p.fs ? ' · ' + p.fs : '');
    const linuxFs = format || ['ext2', 'ext3', 'ext4', 'btrfs', 'xfs', 'f2fs', 'jfs', 'reiserfs'].includes(p.fs);
    const path = h('b', { 'data-notr': '', id: 'pd-dk-path' }, '/mnt/' + f.name);
    return {
      body: [
        h('div', { class: format ? 'pd-danger' : 'pd-dhead' }, h('b', { 'data-notr': '' }, f.disk + ' — ' + what),
          h('p', null, format ? 'Tout ce qui est sur cette partition sera effacé pour toujours. Elle est ensuite formatée (ext4) et ajoutée.'
            : rights ? 'Ton compte pourra enregistrer des jeux et des fichiers sur ce disque.' : 'Rien n\'est effacé. Le disque sera là à chaque démarrage, même après une mise à jour.')),
        h('div', { class: 'pd-form pd-dform' },
          rights ? null : h('label', null, h('span', null, 'Nom du dossier'), input('pd-dk-name', f.name, (v) => { f.name = v; path.textContent = '/mnt/' + v; }, { maxlength: '24' })),
          rights ? null : h('p', { class: 'pd-soft' }, h('span', null, 'Le disque sera dans : '), path),
          linuxFs ? (format ? null : checkRow('pd-dk-take', 'Me donner aussi les fichiers déjà présents', 'Pour un disque venu d\'un autre système. Peut durer longtemps.', f.take, (v) => { f.take = v; paint(); })) : null,
          format ? h('label', null, h('span', null, 'Écris FORMATER pour confirmer'), input('pd-dk-word', f.word, (v) => { f.word = v; }, { maxlength: '10' })) : null),
        P.summary ? h('p', { class: 'pd-warn', 'aria-live': 'polite' }, P.summary) : null,
        P.running ? spin('En cours : ne débranche rien. Le système demande ton mot de passe. Sur GLF OS, cela peut prendre plusieurs minutes.') : null
      ],
      foot: [backBtn(), h('span', { class: 'pd-grow' }), go_]
    };
  }
  async function doDisk() {
    const f = P.form;
    P.running = true; P.summary = ''; paint();
    const r = await call('pcDisk', { key: f.key, action: f.action, name: f.name, word: f.word, take: f.take });
    P.running = false;
    if (!r || !r.ok) { P.summary = (r && r.message) || 'L\'opération n\'a pas abouti.'; paint(); return; }
    const done = f.action === 'rights' ? I18N.t('Tu peux maintenant écrire dans {d}.', { d: r.dir }) : I18N.t('Disque ajouté dans {d}.', { d: r.dir });
    A.toast(done);
    P.page = 'disks';
    await loadDisks(false);
    P.summary = done + (r.readOnly ? ' ' + I18N.t('Il est en lecture seule : pour un disque Windows, éteins Windows complètement puis redémarre.')
      : r.writable ? '' : ' ' + I18N.t('Ton compte ne peut pas encore y écrire : utilise « Autoriser à écrire ».'));
    paint();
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

  // 2.1.1 (demandé) : ce que le PC contient, lu une fois. Ni nom d'ordinateur, ni compte, ni numéro de série.
  async function loadPc() {
    if (P.pc) return;
    P.pc = 'wait';
    const r = await call('systemInfo');
    P.pc = r && r.ok ? r.info : {};
    if (isOpen() && P.page === 'accounts') paint();
  }
  function pcBlock() {
    loadPc();
    const i = P.pc;
    if (!i || i === 'wait') return h('div', { class: 'pd-block pd-pc' }, h('h3', null, 'Ton PC'), spin('Un instant…'));
    const go_ = (b) => (b ? Math.round(b / 1073741824) + ' Go' : '');
    const lines = [];
    const add = (label, value) => { if (value) lines.push(h('li', null, h('b', null, label), h('span', { 'data-notr': '' }, value))); };
    add(I18N.t('Système'), P.data && P.data.distro ? P.data.distro.name + (DESK[P.data.desktop] ? ' · ' + DESK[P.data.desktop] : '') : i.os && String(i.os.name || '').replace(/^Microsoft /, ''));
    add(isLin() ? I18N.t('Noyau') : I18N.t('Version'), i.os && (isLin() ? i.os.version : i.os.display || i.os.version));
    add(I18N.t('Processeur'), i.cpu && i.cpu.name);
    add(I18N.t('Carte graphique'), (i.gpus || []).map(g => g.name).join(', '));
    add(I18N.t('Mémoire'), i.memory && go_(i.memory.installedBytes || i.memory.totalBytes));
    // 2.1.3 (demandé) : chaque disque avec son nom (le modèle), son type et sa taille.
    const disks = (i.disks || []).filter(d => d && d.name);
    if (disks.length) lines.push(h('li', { class: 'pd-pcdisks' }, h('b', null, 'Disques'),
      ...disks.map(d => h('span', { 'data-notr': '' }, [d.name, d.kind && I18N.t(d.kind), size(d.bytes)].filter(Boolean).join(' · ')))));
    return h('div', { class: 'pd-block pd-pc' }, h('h3', null, 'Ton PC'), lines.length ? h('ul', { class: 'pd-pclist' }, lines) : h('p', null, 'Les informations du PC n\'ont pas pu être lues.'));
  }
  // Le même calcul que core/pcsetup/account-linux.js : le nom de connexion montré pendant la saisie.
  const loginOf = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '').replace(/^[^a-z_]+/, '').slice(0, 32);
  const acctReady = () => !!(P.acct.name.trim() && (!isLin() || loginOf(P.acct.name)) && (P.acct.none || (P.acct.pwd && P.acct.pwd === P.acct.pwd2)));
  async function createAccount() {
    const a = P.acct;
    if (a.busy || !acctReady()) return;
    a.busy = true; a.msg = ''; paint();
    const r = await call('pcCreateAccount', { name: a.name, password: a.none ? '' : a.pwd, noPassword: a.none, admin: a.admin });
    a.busy = false; a.pwd = ''; a.pwd2 = '';
    if (r && r.ok) a.done = true; else a.msg = (r && r.message) || 'Le compte n\'a pas été créé.';
    paint(a.done ? '#pd-next' : '#pd-acc-pwd');
  }
  // 2.0.1 (demandé) : garder le compte actuel, ou en créer un nouveau, ici. 2.1.2 (demandé) : pareil sous Linux.
  function pageAccounts() {
    const a = P.acct, lin = isLin();
    const radio = (id, value, name, desc) => h('button', { type: 'button', class: 'pd-row' + (a.mode === value ? ' on' : ''), id, role: 'radio', 'aria-checked': a.mode === value ? 'true' : 'false', disabled: a.busy, onclick: () => { a.mode = value; a.msg = ''; paint(); if (value === 'create') { const f = document.querySelector('.pd-acc-form'); if (f) f.scrollIntoView({ block: 'nearest' }); } } },
      h('span', { class: 'pd-radio', 'aria-hidden': 'true' }), h('span', { class: 'pd-text' }, h('span', { class: 'pd-name' }, name), h('span', { class: 'pd-desc' }, desc)));
    const choices = h('div', { class: 'pd-two', role: 'radiogroup', 'aria-label': 'Compte sur ce PC' },
      radio('pd-acc-keep', 'keep', 'Garder mon compte actuel', 'Rien ne change.'),
      radio('pd-acc-new', 'create', lin ? 'Créer un nouveau compte' : 'Créer un nouveau compte local', lin ? 'Un compte avec son mot de passe, sur ce PC.' : 'Un compte sans adresse e-mail, sur ce PC seulement.'));
    const users = () => (lin ? openSys('accounts') : call('pcOpen', 'accounts'));
    let form = null;
    if (a.done) {
      form = h('div', { class: 'pd-block' }, h('h3', null, 'Compte créé'),
        a.msg ? h('p', { class: 'pd-warn' }, a.msg) : null,
        h('p', null, 'Pour l\'utiliser, ferme ta session puis choisis le nouveau compte. L\'ancien compte reste là : supprime-le seulement après avoir copié tes fichiers.'),
        h('div', { class: 'row' }, btn('pd-acc', lin ? 'Ouvrir les utilisateurs' : 'Ouvrir les comptes Windows', users)));
    } else if (a.mode === 'create') {
      const create = btn('pd-acc-go', 'Créer le compte', createAccount, { class: 'btn primary', disabled: !acctReady() });
      const differ = h('span', { class: 'pd-warn', 'aria-live': 'polite' }, a.pwd2 && a.pwd !== a.pwd2 ? 'Les deux mots de passe sont différents.' : '');
      // Sous Linux, le compte a aussi un « nom de connexion » sans majuscules ni accents : il est montré pendant la saisie.
      const login = lin ? h('p', { class: 'pd-soft pd-acc-login', id: 'pd-acc-login', 'aria-live': 'polite' }, '') : null;
      const showLogin = () => { if (login) { const l = loginOf(a.name); login.textContent = l ? I18N.t('Nom de connexion : {n}', { n: l }) : ''; } };
      const update = () => { create.disabled = !acctReady(); differ.textContent = a.pwd2 && a.pwd !== a.pwd2 ? 'Les deux mots de passe sont différents.' : ''; showLogin(); };
      const field = (id, type, key, label, extra) => h('label', null, h('span', null, label), h('input', Object.assign({ type, id, class: 'pd-field', value: a[key], autocomplete: 'off', spellcheck: 'false', disabled: a.busy, oninput: (e) => { a[key] = e.target.value; update(); } }, extra || {})));
      showLogin();
      form = h('div', { class: 'pd-block pd-acc-form' },
        h('div', { class: 'pd-form' },
          field('pd-acc-name', 'text', 'name', 'Nom du compte', { maxlength: lin ? '32' : '20' }), login || h('span'),
          a.none ? null : field('pd-acc-pwd', 'password', 'pwd', 'Mot de passe', { maxlength: '127', autocomplete: 'new-password' }),
          a.none ? null : field('pd-acc-pwd2', 'password', 'pwd2', 'Le même mot de passe', { maxlength: '127', autocomplete: 'new-password' })),
        a.none ? null : differ,
        h('div', { class: 'pd-two' },
          // Sous Linux, un compte sans mot de passe ne pourrait pas toujours s'ouvrir : le choix n'est pas proposé.
          lin ? null : checkRow('pd-acc-none', 'Sans mot de passe', 'Le compte s\'ouvre sans rien taper.', a.none, (on) => { a.none = on; a.pwd = ''; a.pwd2 = ''; paint(); }, { disabled: a.busy }),
          checkRow('pd-acc-admin', 'Compte administrateur', 'Il peut installer des logiciels et changer les réglages du PC.', a.admin, (on) => { a.admin = on; paint(); }, { disabled: a.busy })),
        h('p', null, lin ? 'Le mot de passe va directement au système : Omni ne l\'enregistre nulle part. Une fenêtre du système te demandera ensuite de confirmer avec ton mot de passe actuel.'
          : 'Le mot de passe va directement à Windows : Omni ne l\'enregistre nulle part. Windows demandera ton autorisation.'),
        a.msg ? h('p', { class: 'pd-warn', 'aria-live': 'polite' }, a.msg) : null,
        a.busy ? spin('Création du compte…') : h('div', { class: 'row' }, create));
    }
    const again = P.wizard && window.api.pcChoicesStart && !a.busy ? h('div', { class: 'pd-keep' }, h('span', null, 'Tu as gardé les choix d\'un autre PC sur ton téléphone ?'),
      btn('pd-choix-load', 'Reprendre des choix', () => openChoices('load', 'accounts'))) : null;
    return { body: [P.wizard ? pcBlock() : null, choices, form, again], foot: P.wizard ? wizFoot(() => { a.pwd = ''; a.pwd2 = ''; go('updates'); }) : [backBtn('Fermer')] };
  }

  // ---------- Mes choix sur le téléphone (2.0.1, demandé) ----------
  // « garder » : le PC envoie ses choix au téléphone, sous un nom. « reprendre » : le téléphone renvoie un fichier ; rien n'est appliqué sans accord.
  function openChoices(mode, from) {
    leaveChoices();
    P.ch = { mode: mode === 'load' ? 'load' : 'save', from, name: 'PC Windows', qr: '', msg: '', file: null, done: false, busy: false, off: null, premier: true };
    P.ch.off = window.api.onPhone ? window.api.onPhone(onChoices) : null;
    P.page = 'choices'; P.resumed = false; P.summary = ''; P.confirm = null;
    paint(true);
    if (P.ch.mode === 'load') showChoicesQr();
  }
  function leaveChoices() {
    const c = P.ch;
    if (!c) return;
    P.ch = null;
    if (c.off) c.off();
    if (c.net) c.net.stop();
    call('phoneStop');
  }
  function onChoices(ev) {
    const c = P.ch;
    if (!c || P.page !== 'choices') return;
    if (ev.type === 'busy') c.msg = 'Téléphone relié : choisis le fichier sur le téléphone.';
    else if (ev.type === 'choix-recu') { c.file = ev.file; c.qr = ''; c.msg = ''; call('phoneStop'); }
    else if (ev.type === 'choix-envoye') { c.done = true; c.qr = ''; c.msg = ''; call('phoneStop'); }
    else if (ev.type === 'choix-old') { c.qr = ''; c.msg = 'L\'application du téléphone est ancienne : mets-la à jour, puis recommence.'; call('phoneStop'); }
    else if (ev.type === 'closed') { if (c.done || c.file) return; c.qr = ''; c.msg = 'Le code a expiré. Affiche un nouveau code.'; }
    else return;
    if (c.net && (ev.type === 'choix-recu' || ev.type === 'choix-envoye')) c.net.warnPeer();
    paint();
  }
  async function showChoicesQr() {
    const c = P.ch;
    if (!c || c.busy) return;
    c.busy = true; c.msg = ''; c.done = false; paint();
    const r = await call('pcChoicesStart', { mode: c.mode, name: c.name, premier: c.mode === 'save' && P.wizard ? choicesNow() : null });
    if (P.ch !== c) return;
    c.busy = false;
    if (r && r.ok) {
      c.qr = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(r.svg); c.premier = r.premier; if (r.name) c.name = r.name;
      // 2.1.8 (demandé) : sous le code, « Ouvrir le pare-feu » et « Réparer la liaison Wi-Fi », comme pour « Connecter mon téléphone ».
      if (!c.net) c.net = A.phoneNetHelp();
      c.net.start();
    }
    else c.msg = (r && r.message) || 'Le QR code n\'a pas pu être préparé.';
    paint();
  }
  const namesOf = (ids, list) => (ids || []).map(id => (byId(list, id) || {}).name).filter(Boolean);
  // Ce que le fichier reprend, en clair, avant d'appliquer.
  function choicesPreview(f) {
    const lines = [];
    const add = (label, items) => { if (items.length) lines.push(h('li', null, h('b', null, label), h('span', null, items.join(', ')))); };
    const p = f.premier;
    if (f.other) lines.push(h('li', null, h('b', null, 'Premier démarrage'), h('span', null, f.other === 'linux' ? 'Ses choix viennent d\'un PC sous Linux : ils ne servent pas ici.' : 'Ses choix viennent d\'un PC sous Windows : ils ne servent pas ici.')));
    if (p && p.system === 'linux') {
      add('Logiciels', namesOf(p.sel, P.data.software));
      add('Réglages du bureau', namesOf(p.opts, P.data.settings));
      add('Applications à retirer', namesOf(p.bloat, P.data.software));
    } else if (p) {
      add('Logiciels', namesOf(p.sel, P.data.software));
      add('Réglages Windows', namesOf(p.opts, P.data.settings).concat(namesOf([p.tb.pos ? 'tbpos' + p.tb.pos : '', p.tb.al === 'left' ? 'tbleft' : p.tb.al === 'center' ? 'tbalcenter' : ''], P.data.settings)));
      add('Applications à retirer', namesOf(p.bloat, P.data.bloat || []));
      lines.push(h('li', null, h('b', null, 'Mises à jour de Windows'), h('span', null, p.wuFast || p.wuOther ? [p.wuFast ? 'Les dernières dès que possible' : null, p.wuOther ? 'Autres produits Microsoft' : null].filter(Boolean).join(', ') : 'Sans options')));
    }
    const n = Object.keys(f.omni).length;
    if (n) lines.push(h('li', null, h('b', null, 'Réglages d\'Omni'), h('span', null, 'Langue, apparence, mode console, commandes et synchronisation.')));
    return h('ul', { class: 'pd-choices' }, lines);
  }
  async function applyChoices() {
    const c = P.ch, f = c && c.file;
    if (!f || c.busy) return;
    c.busy = true; paint();
    if (f.premier) {
      restoreState(Object.assign({ page: 'verify' }, f.premier));
      P.bloat = new Set(); P.removed = [];
    }
    if (Object.keys(f.omni).length) {
      await call('saveSettings', f.omni);
      if (f.omni.lang) { A.applyLanguage(f.omni.lang, true); call('languageChanged', f.omni.lang); }
      await A.refresh();
    }
    if (P.ch !== c) return;
    const from = c.from;
    leaveChoices();
    A.toast('Choix repris.');
    if (from) { go(from); return; }
    // Depuis les Options : la suite, c'est le premier démarrage avec ces choix.
    if (!f.premier) { close(); return; }
    if (window.api.pcResumeClear) await call('pcResumeClear');
    close();
    open('software', { wizard: true, onDone: close });
  }
  function pageChoices() {
    const c = P.ch;
    if (!c || !P.data) return { body: [spin('Un instant…')], foot: [backBtn()] };
    const save = c.mode === 'save';
    const body = [];
    if (c.file) {
      body.push(h('div', { class: 'pd-block' }, h('h3', { 'data-notr': '' }, c.file.name),
        h('p', null, 'Enregistré le ' + new Date(c.file.at || Date.now()).toLocaleDateString(I18N.isEn() ? 'en-GB' : 'fr-FR') + '.'),
        choicesPreview(c.file),
        h('p', null, 'Aucun compte ni mot de passe. Un disque n\'est jamais formaté depuis un fichier. Rien ne s\'installe sans que tu le confirmes.')));
      return { body, foot: [backBtn('Annuler'), h('span', { class: 'pd-grow' }), btn('pd-choix-apply', 'Reprendre ces choix', applyChoices, { class: 'btn primary', disabled: c.busy })] };
    }
    body.push(h('p', null, save ? 'Tes choix sont gardés sur ton téléphone, sous le nom que tu veux. Tu les reprendras après une réinstallation, ou sur un autre PC. Aucun compte ni mot de passe ne part.'
      : 'Sur ton téléphone, dans Omni, ouvre « Mon PC » et scanne ce code, puis choisis le fichier.'));
    if (save) body.push(h('div', { class: 'pd-form' }, h('label', null, h('span', null, 'Nom du fichier'),
      h('input', { type: 'text', id: 'pd-choix-name', class: 'pd-field', value: c.name, maxlength: '40', autocomplete: 'off', spellcheck: 'false', placeholder: isLin() ? 'PC linux salon' : 'PC windows maman',
        oninput: (e) => { c.name = e.target.value; if (c.qr) { c.qr = ''; c.done = false; call('phoneStop'); paint(); } } }))));
    if (c.done) body.push(h('p', { class: 'pd-resumed', role: 'status' }, 'C\'est enregistré sur ton téléphone.'));
    if (c.qr) body.push(h('div', { class: 'pd-qr' },
      h('img', { id: 'pd-choix-qr', src: c.qr, alt: 'QR code à scanner avec le téléphone', width: '220', height: '220' }),
      h('p', { role: 'status' }, save ? 'Sur ton téléphone, dans Omni, ouvre « Mon PC » et scanne ce code.' : c.msg || 'En attente du téléphone…')));
    if (c.qr && c.net) body.push(c.net.fire, c.net.wifi);
    if (save && c.qr && !c.premier) body.push(h('p', { class: 'pd-warn' }, 'Aucun premier démarrage terminé sur ce PC : seuls les réglages d\'Omni sont gardés.'));
    if (c.msg && !c.qr) body.push(h('p', { class: 'pd-warn', 'aria-live': 'polite' }, c.msg));
    if (c.busy) body.push(spin('Un instant…'));
    const show = !c.qr && !c.busy ? btn('pd-choix-qr-go', 'Afficher le QR code', showChoicesQr, { class: 'btn primary' }) : null;
    return { body, foot: [backBtn(c.done ? '‹ Retour' : 'Annuler'), h('span', { class: 'pd-grow' }), show] };
  }

  // ---------- Pannes connues (2.1.1, demandé : comme « Premier Démarrage Linux ») ----------
  // Des explications et des commandes à copier dans un terminal. Omni n'en lance aucune.
  const shellQuote = (v) => (/^[A-Za-z0-9@._+\/:-]+$/.test(v) ? v : "'" + v.replace(/'/g, "'\\''") + "'");
  function fillCommand(cmd, fields) {
    return cmd.replace(/\{([a-z]+)\}/g, (m, k) => {
      const v = String(P.pbValues[k] || '').trim();
      return v && fields[k] && new RegExp(fields[k].pattern).test(v) ? shellQuote(v) : m;
    });
  }
  async function copyCommand(text) {
    if (/\{[a-z]+\}/.test(text)) { A.toast('Remplis d\'abord le champ au-dessus.', true); return; }
    const r = await call('copyText', text);
    A.toast(r && r.ok === false ? 'Copie impossible.' : 'Commande copiée : colle-la dans un terminal.', !!(r && r.ok === false));
  }
  function problemBlock(p, pb) {
    const code = h('div', { class: 'pd-pb-body' });
    const draw = () => {
      clear(code);
      p.steps.forEach((st, i) => code.appendChild(h('div', { class: 'pd-pb-step' + (st.danger ? ' danger' : '') },
        h('p', null, st.danger ? badge('Prudence', 'bad') : null, h('span', null, st.t)),
        st.cmds.map((c, j) => {
          const full = fillCommand(c, pb.fields);
          return h('div', { class: 'pd-cmd' }, h('code', { 'data-notr': '' }, full),
            btn('pd-copy-' + p.id + '-' + i + '-' + j, 'Copier', () => copyCommand(fillCommand(c, pb.fields)), { class: 'btn pd-mini-copy' }));
        }),
        st.note ? h('p', { class: 'pd-soft' }, st.note) : null)));
    };
    draw();
    const fields = (p.fields || []).map(k => h('label', { class: 'pd-pb-field' }, h('span', null, pb.fields[k].label),
      h('input', { type: 'text', class: 'pd-field', id: 'pd-pbf-' + k, value: P.pbValues[k] || '', placeholder: pb.fields[k].example, autocomplete: 'off', spellcheck: 'false', maxlength: '300',
        oninput: (e) => { P.pbValues[k] = e.target.value; draw(); } })));
    return h('div', { class: 'pd-pb-open' }, h('p', null, p.summary), fields, code,
      h('p', { class: 'pd-soft' }, p.tip),
      h('p', { class: 'pd-soft' }, h('span', null, 'Sources : '), h('span', { 'data-notr': '' }, p.sources.join(' · '))));
  }
  function pageProblems() {
    const pb = P.data && P.data.problems;
    if (!pb) return { body: [spin('Un instant…')], foot: [backBtn('Fermer')] };
    const note = h('p', { class: 'pd-catdesc' }, pb.tested ? 'Ouvre un terminal, copie une commande et colle-la (Ctrl+Maj+V). Quand il demande ton mot de passe, rien ne s\'affiche pendant que tu le tapes : c\'est normal.'
      : 'Seules les pannes de Flatpak sont écrites pour ce système, et elles n\'y ont pas encore été essayées. Celles de CachyOS ne s\'appliquent pas ici.');
    const list = pb.list.map(p => h('div', { class: 'pd-pb' },
      h('button', { type: 'button', class: 'pd-row' + (P.pbOpen === p.id ? ' on' : ''), id: 'pd-pb-' + p.id, 'aria-expanded': P.pbOpen === p.id ? 'true' : 'false', onclick: () => { P.pbOpen = P.pbOpen === p.id ? '' : p.id; paint(); } },
        h('span', { class: 'pd-text' }, h('span', { class: 'pd-name' }, p.title)), h('span', { class: 'pd-status', 'aria-hidden': 'true' }, P.pbOpen === p.id ? '−' : '+')),
      P.pbOpen === p.id ? problemBlock(p, pb) : null));
    return { body: [note, list], foot: [btn('pd-back', 'Fermer', close, { class: 'x-btn pd-back' })] };
  }

  // ---------- Dessin ----------

  const PAGES = { problems: pageProblems, choices: pageChoices, software: pageSoftware, settings: pageSettings, mode: pageMode, verify: pageVerify, install: pageInstall, manual: pageManual, updates: pageUpdates, bloat: pageBloat, disks: pageDisks, diskform: pageDiskForm, format: pageFormat, accounts: pageAccounts };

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
    // Après un plantage ou un redémarrage : on dit où on en est.
    if (P.resumed && !P.confirm) view = { body: [h('p', { class: 'pd-resumed', role: 'status' }, 'Reprise : tu en étais à cette étape.')].concat(view.body), foot: view.foot };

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
    saveResume();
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
        tile('pd-t-bloat', 'Retirer des logiciels', 'Ceux qu\'Omni a installés et les applications Flatpak déjà là. Tu coches, tu confirmes.', 'Voir la liste', 'bloat'),
        tile('pd-t-disk', 'Disques', 'Voir les disques et ouvrir le gestionnaire de partitions.', 'Voir les disques', 'disks'),
        tile('pd-t-acc', 'Comptes', 'Garder ton compte ou en créer un nouveau sur ce PC.', 'Voir les comptes', 'accounts'),
        tile('pd-t-pb', 'Pannes connues', 'Les problèmes fréquents et les commandes à copier pour les régler.', 'Voir les pannes', 'problems'),
        h('div', { class: 'pd-tile' }, h('div', { class: 'pd-tile-head' }, h('b', null, 'Mes choix sur le téléphone')),
          h('p', null, 'Garde les choix du premier démarrage et d\'Omni sur ton téléphone, ou reprends-les ici.'),
          h('div', { class: 'row' }, btn('pd-t-keep', 'Garder mes choix', () => open('choices', { choices: 'save' })), btn('pd-t-take', 'Reprendre des choix', () => open('choices', { choices: 'load' }))))));
    return A.setCard('Mon PC : premier démarrage',
      h('p', { class: 'status-line' }, 'Prépare un PC neuf : logiciels, réglages de Windows, mises à jour. Windows demandera ton autorisation seulement au moment d\'agir.'),
      all,
      h('div', { class: 'pd-tiles' },
        tile('pd-t-soft', 'Logiciels', 'Une liste à cocher, avec des profils. Ce qui est déjà là est ignoré.', 'Choisir mes logiciels', 'software'),
        tile('pd-t-up', 'Mises à jour', 'Télécharge et installe les mises à jour de Windows et de tes logiciels.', 'Voir les mises à jour', 'updates'),
        tile('pd-t-set', 'Réglages Windows', 'Explorateur, confidentialité, souris, barre des tâches.', 'Voir les réglages', 'settings', 'Annulables'),
        tile('pd-t-bloat', 'Logiciels préinstallés', 'Retire ce que tu n\'utilises pas. Tu coches, tu confirmes.', 'Voir la liste', 'bloat'),
        tile('pd-t-disk', 'Disques', 'Formater demande d\'écrire FORMATER. Jamais le disque de Windows.', 'Gérer les disques', 'disks', 'Prudence'),
        tile('pd-t-acc', 'Compte local', 'Créer un compte sur ce PC. Le mot de passe va directement à Windows.', 'Voir les comptes', 'accounts'),
        h('div', { class: 'pd-tile' }, h('div', { class: 'pd-tile-head' }, h('b', null, 'Mes choix sur le téléphone')),
          h('p', null, 'Garde les choix du premier démarrage et d\'Omni sur ton téléphone, ou reprends-les ici.'),
          h('div', { class: 'row' }, btn('pd-t-keep', 'Garder mes choix', () => open('choices', { choices: 'save' })), btn('pd-t-take', 'Reprendre des choix', () => open('choices', { choices: 'load' }))))));
  }

  window.OmniPremier = { open, close, back, card, isOpen, maybeResume, state: P };
})();
