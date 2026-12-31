/* Écran de bienvenue (1.0).
   Six étapes : 0 bienvenue (langue, accessibilité, mode bureau ou console) · 1 launchers (1.2.6) · 2 comptes · 3 mises à jour · 4 à savoir · 5 terminé.
   Il apparaît à la première installation et pour ceux qui passent de la 0.40.3 (ou plus ancienne) à la 1.0 ; quand il revient ou non, c'est core/onboarding.js qui le décide
   (le processus principal renvoie « onboardingPending » dans l'état). L'étape, le mode et le choix des comptes sont enregistrés à chaque changement : après un redémarrage
   (mise à jour d'Omni), l'écran reprend exactement là où il en était.
   Même écran en mode bureau et en mode console : il vit dans « #onb-root » et console.js le traite comme une fenêtre (manette, clavier, souris).
   Rien n'est lu ni envoyé en dehors des réglages d'Omni : les mots de passe ne passent jamais par ici (les boutons de connexion sont ceux de la page « Connexion »). */
(function () {
  'use strict';
  const A = window.LudoApp;
  if (!A || !A.S) return;
  const { S, h, $, clear, call } = A;
  const NS = 'http://www.w3.org/2000/svg';
  const LAST = 5;
  const st = {
    step: 0, mode: 'desktop', accounts: null, premier: null, inPremier: false, autoConsole: true, busy: false, resolve: null, off: [],
    upd: { state: 'idle', done: 0, total: 0, text: '', message: '', restart: '', pct: -1 }
  };
  const root = () => $('#onb-root');
  const realModal = () => !!document.querySelector('#modal-root .modal');

  // ---------- Petits morceaux d'écran ----------

  function logo() {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'onb-logo'); s.setAttribute('width', '44'); s.setAttribute('height', '44'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#omni-mark'); s.appendChild(u);
    return s;
  }
  function dots() {
    const items = [];
    for (let i = 0; i <= LAST; i++) items.push(h('li', { class: 'onb-dot' + (i === st.step ? ' on' : i < st.step ? ' past' : ''), 'aria-current': i === st.step ? 'step' : null }));
    return h('ol', { class: 'onb-dots', 'aria-hidden': 'true' }, items);
  }
  function choice(id, mode, title, text, on, onpick) {
    return h('button', {
      type: 'button', class: 'onb-choice' + (on ? ' on' : ''), id, role: 'radio', 'aria-checked': on ? 'true' : 'false', 'data-choice': mode, onclick: onpick
    }, h('span', { class: 'onb-choice-t' }, title), h('span', { class: 'onb-choice-d' }, text));
  }
  // Une rangée de choix exclusifs : un clic ou la manette change le choix sans tout redessiner.
  function pickIn(group, mode) {
    group.querySelectorAll('.onb-choice').forEach((b) => {
      const on = b.dataset.choice === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  const langName = () => { const l = (A.I18N.LANGS.find(x => x[0] === (S.settings && S.settings.lang)) || A.I18N.LANGS[0]); return l[1]; };

  // ---------- Contenu de chaque étape ----------

  // 2.0.1 : « Bienvenue sur Omni 2.1 » : la version annoncée vient du processus principal (core/onboarding.js, welcomeLabel).
  const news = () => S.welcomeNews || { label: '', items: [] };
  const welcomeTitle = () => (news().items.length ? 'Bienvenue sur Omni ' + news().label : 'Bienvenue sur Omni');

  function stepWelcome() {
    const langs = A.segmented('onb-lang', A.I18N.LANGS.map(l => [l[0], l[1]]), (S.settings && S.settings.lang) || 'fr', (v) => { A.setLanguage(v).catch(() => {}); }, 'Langue');
    const modes = h('div', { class: 'onb-choices', role: 'radiogroup', 'aria-label': 'Mode d\'affichage', id: 'onb-modes' },
      choice('onb-mode-desktop', 'desktop', 'Mode bureau', 'Une bibliothèque classique dans une fenêtre, à la souris et au clavier.', st.mode === 'desktop', () => { st.mode = 'desktop'; pickIn($('#onb-modes'), 'desktop'); showAuto(); }),
      choice('onb-mode-console', 'console', 'Mode console', 'Plein écran, pensé pour la manette, avec le clavier et la souris en plus.', st.mode === 'console', () => { st.mode = 'console'; pickIn($('#onb-modes'), 'console'); showAuto(); }));
    const auto = h('label', { class: 'onb-auto', id: 'onb-auto', hidden: st.mode !== 'console' },
      h('input', { type: 'checkbox', id: 'onb-auto-cb', checked: st.autoConsole, onchange: (e) => { st.autoConsole = e.target.checked; } }),
      h('span', null, 'Ouvrir en mode console au démarrage'));
    function showAuto() { const el = $('#onb-auto'); if (el) el.hidden = st.mode !== 'console'; }
    return {
      body: [
        h('h1', { class: 'display onb-title', id: 'onb-title' }, welcomeTitle()),
        h('p', { class: 'onb-lead' }, 'Toute ta bibliothèque de jeux au même endroit : Steam, Epic, GOG, Amazon, EA, Ubisoft, Battle.net, Xbox et d\'autres.'),
        h('div', { class: 'onb-block' },
          h('h2', { class: 'onb-h' }, 'Langue'),
          langs,
          h('p', { class: 'onb-note' }, 'Tu pourras changer la langue plus tard dans Options › Général.')),
        h('div', { class: 'onb-block' },
          h('p', { class: 'onb-note', style: 'margin-top:0' }, 'Police lisible, contraste, couleurs, animations : règle-les dès maintenant si tu en as besoin.'),
          h('button', { type: 'button', class: 'btn', id: 'onb-a11y', onclick: openAccess }, 'Accessibilité')),
        h('div', { class: 'onb-block' },
          h('h2', { class: 'onb-h' }, 'Comment veux-tu utiliser Omni ?'),
          modes,
          auto),
        premierBlock()
      ],
      next: { label: 'Suivant', id: 'onb-next', onclick: () => (st.premier === 'yes' && canPrepare() ? openPremier() : goto(1)) }
    };
  }

  // 1.4.5 (demandé) : « Premier démarrage du PC ? » (Windows, et Linux depuis la 1.4.7). Oui : les logiciels et les réglages sont proposés avant la suite, sans rien imposer.
  const canPrepare = () => (S.platform === 'win32' || S.platform === 'linux') && !!window.OmniPremier;
  function premierBlock() {
    if (!canPrepare()) return null;
    const pick = (v) => { st.premier = v; pickIn($('#onb-pc'), v); save(); };
    return h('div', { class: 'onb-block' },
      h('h2', { class: 'onb-h' }, 'Premier démarrage du PC ?'),
      h('div', { class: 'onb-choices', role: 'radiogroup', 'aria-label': 'Premier démarrage du PC ?', id: 'onb-pc' },
        choice('onb-pc-yes', 'yes', 'Oui, préparer ce PC', S.platform === 'linux' ? 'Installer tes logiciels, régler ton bureau, puis configurer Omni. Rien n\'est fait sans ton clic.' : 'Installer tes logiciels, régler Windows, puis configurer Omni. Rien n\'est fait sans ton clic.', st.premier === 'yes', () => pick('yes')),
        choice('onb-pc-no', 'no', 'Non, seulement Omni', 'Ton PC est déjà prêt : on passe à la configuration d\'Omni.', st.premier === 'no', () => pick('no'))),
      h('p', { class: 'onb-note' }, 'Tu pourras préparer le PC plus tard dans Options › Mon PC et mises à jour.'));
  }
  async function openPremier() {
    if (st.busy) return;
    st.busy = true;
    try {
      await applyMode();
      await call('saveSettings', { consoleAutoStart: st.mode === 'console' && st.autoConsole });
      await save();
    } finally { st.busy = false; }
    clear(root());
    st.inPremier = true;
    window.OmniPremier.open('software', {
      host: 'onb', wizard: true,
      onBack: () => { st.inPremier = false; paint('#onb-next'); },
      onDone: () => { st.inPremier = false; st.premierRan = true; st.step = 0; goto(1); }
    });
  }

  function openAccess() {
    const body = h('div', { id: 'onb-a11y-body', class: 'onb-a11y-body' }, A.buildAccessCards());
    A.openModal({ title: 'Accessibilité', body, buttons: [{ label: 'Fermer', primary: true, id: 'onb-a11y-close' }], onClose: () => focusMain() });
  }

  // 1.2.6 : les launchers déjà là, et ceux qu'on peut installer d'un clic.
  function stepLaunchers() {
    return {
      body: [
        h('h1', { class: 'display onb-title', id: 'onb-title' }, 'Tes launchers de jeux'),
        h('p', { class: 'onb-lead' }, st.premierRan ? 'S\'il te manque un launcher, tu peux l\'installer ici. Rien ne s\'installe sans ton clic.'
          : 'Voici les launchers déjà sur ton PC. S\'il t\'en manque un, tu peux l\'installer ici. Rien ne s\'installe sans ton clic.'),
        A.buildLaunchersCard({ welcome: true, hideInstalled: !!st.premierRan })
      ],
      back: true, skip: false,
      next: { label: 'Suivant', id: 'onb-next', onclick: () => goto(2) }
    };
  }

  function stepAccounts() {
    const group = h('div', { class: 'onb-choices', role: 'radiogroup', 'aria-label': 'Connecter tes comptes', id: 'onb-acc' },
      choice('onb-acc-yes', 'yes', 'Oui, connecter mes comptes', 'Tu relies Steam, Epic, GOG… tout de suite, sans quitter cet écran.', st.accounts === true, () => setAccounts(true)),
      choice('onb-acc-no', 'no', 'Non, plus tard', 'Omni retrouve déjà les jeux installés sur cet ordinateur. Tu pourras te connecter quand tu veux.', st.accounts === false, () => setAccounts(false)));
    const panel = h('div', { class: 'onb-conn', id: 'onb-conn', hidden: st.accounts !== true });
    function setAccounts(yes) {
      st.accounts = yes;
      pickIn(group, yes ? 'yes' : 'no');
      panel.hidden = !yes;
      if (yes && !panel.firstChild) A.renderConnexion(panel, true);
      const nx = $('#onb-next'); if (nx) nx.disabled = false;
      save();
    }
    if (st.accounts === true) A.renderConnexion(panel, true);
    const detect = A.detectPanel();
    return {
      body: [
        h('h1', { class: 'display onb-title', id: 'onb-title' }, 'Connecter tes comptes ?'),
        h('p', { class: 'onb-lead' }, 'Relie tes plateformes pour retrouver tous tes jeux. La connexion se fait sur la page officielle de chaque plateforme. Une exception : les téléchargements Steam, expliqués à l\'étape « À savoir ».'),
        group, panel,
        // 2.0.1 (demandé) : la synchronisation peut durer (Steam) : rien n'oblige à attendre ici.
        h('p', { class: 'onb-note', id: 'onb-sync', role: 'status', hidden: S.busy !== 'sync' }, 'La synchronisation continue en arrière-plan : tu peux passer à la suite.'),
        h('div', { class: 'onb-block' }, h('h2', { class: 'onb-h' }, 'Quels jeux chercher ?'), detect)   // 1.1.3
      ],
      back: true, skip: true,
      next: { label: 'Suivant', id: 'onb-next', disabled: st.accounts === null, onclick: async () => { if (await detect.flush()) goto(3); } }
    };
  }

  function stepUpdates() {
    const u = st.upd;
    const bar = h('div', { class: 'onb-bar', id: 'onb-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': u.pct >= 0 ? String(u.pct) : null, hidden: u.state === 'idle' },
      h('div', { class: 'onb-bar-fill' + (u.pct < 0 && u.state === 'running' ? ' wait' : ''), id: 'onb-bar-fill', style: 'width:' + (u.pct >= 0 ? u.pct : 100) + '%' }));
    const line = h('p', { class: 'onb-note', id: 'onb-upd-text', 'aria-live': 'polite' }, u.state === 'running' ? u.text : u.message);
    const btn = h('button', {
      type: 'button', class: 'btn primary', id: 'onb-check', disabled: u.state === 'running',
      onclick: checkUpdates
    }, u.state === 'done' ? 'Vérifier à nouveau' : 'Vérifier les mises à jour d\'Omni et des outils');
    const restart = u.restart ? h('div', { class: 'onb-restart', id: 'onb-restart' },
      h('p', { class: 'onb-note' }, 'Un redémarrage est nécessaire pour installer la mise à jour. Tu reprendras exactement à cette étape.'),
      h('button', { type: 'button', class: 'btn primary', id: 'onb-restart-btn', onclick: restartNow }, 'Redémarrer Omni et continuer')) : null;
    return {
      body: [
        h('h1', { class: 'display onb-title', id: 'onb-title' }, 'Mises à jour'),
        h('p', { class: 'onb-lead' }, 'Omni peut vérifier maintenant s\'il existe une version plus récente de lui-même et de ses outils. Tout est téléchargé de façon vérifiée, rien d\'autre n\'est envoyé.'),
        h('div', { class: 'onb-upd' }, btn, bar, line, restart)
      ],
      back: true, skip: u.state !== 'done',
      next: { label: 'Suivant', id: 'onb-next', disabled: u.state === 'running' || u.state === 'idle', onclick: () => goto(4) }
    };
  }

  function stepKnow() {
    const li = (t) => h('li', null, t);
    return {
      body: [
        h('h1', { class: 'display onb-title', id: 'onb-title' }, 'À savoir avant de commencer'),
        h('ul', { class: 'onb-list' },
          li('Les launchers officiels restent utiles : Omni les réunit au même endroit. Sous Windows, il peut aussi installer lui-même les jeux Steam, Epic, GOG et Amazon.'),
          li('La connexion à tes comptes se fait sur la page officielle de chaque plateforme. Une exception, si tu veux télécharger tes jeux Steam dans Omni : ton mot de passe est tapé dans Omni, donné à l\'outil Aurelia puis oublié. Le QR code évite de le taper.'),
          li('En mode console, un clavier et une souris restent recommandés pour certaines fonctions (écrire un message, se connecter à un compte, parcourir les boutiques).'),
          li('Omni utilise quelques centaines de Mo de mémoire au repos, et jusqu\'à environ 2 Go quand les boutiques et le social sont ouverts. Pour la libérer, redémarre-le avec Ctrl + R.'))
      ],
      back: true, skip: false,
      next: { label: 'Suivant', id: 'onb-next', onclick: () => goto(5) }
    };
  }

  function stepDone() {
    const line = (k, v) => h('li', null, h('span', { class: 'onb-k' }, k), h('span', { class: 'onb-v' }, v));
    return {
      body: [
        h('h1', { class: 'display onb-title', id: 'onb-title' }, 'Tout est prêt !'),
        h('p', { class: 'onb-lead' }, st.mode === 'console' ? 'Clique sur « Terminé » pour ouvrir l\'accueil du mode console.' : 'Clique sur « Terminé » pour ouvrir ta bibliothèque.'),
        h('ul', { class: 'onb-sum' },
          line('Langue', langName()),
          line('Mode', st.mode === 'console' ? 'Mode console' : 'Mode bureau'),
          line('Comptes', st.accounts === true ? 'Connexion proposée à l\'étape précédente' : 'À connecter plus tard (Options › Comptes et boutiques)')),
        h('p', { class: 'onb-note' }, 'Tout se règle ensuite dans les Options, et l\'aide est dans Options › Aide.')
      ],
      back: true, skip: false,
      next: { label: 'Terminé', id: 'onb-finish', onclick: finish }
    };
  }

  // ---------- Mises à jour ----------

  function onUpdates(p) {
    if (!p || st.upd.state !== 'running') return;
    st.upd.done = Number(p.done) || 0;
    st.upd.total = Number(p.total) || 0;
    st.upd.text = String(p.text || '');
    st.upd.pct = st.upd.total > 0 ? Math.min(100, Math.round(st.upd.done * 100 / st.upd.total)) : -1;
    paintProgress();
  }
  // Téléchargement d'Omni lui-même (version installée) : le pourcentage vient de la mise à jour intégrée.
  function onAppUpdate(p) {
    if (!p || st.upd.state !== 'running' || p.phase !== 'downloading') return;
    st.upd.text = 'Téléchargement d\'Omni ' + (p.available || '') + ' : ' + (Number(p.progress) || 0) + ' %';
    paintProgress();
  }
  function paintProgress() {
    const bar = $('#onb-bar'), fill = $('#onb-bar-fill'), txt = $('#onb-upd-text');
    if (bar) { bar.hidden = false; if (st.upd.pct >= 0) bar.setAttribute('aria-valuenow', String(st.upd.pct)); }
    if (fill) { fill.style.width = (st.upd.pct >= 0 ? st.upd.pct : 100) + '%'; fill.classList.toggle('wait', st.upd.pct < 0); }
    if (txt) txt.textContent = st.upd.text;
  }
  async function checkUpdates() {
    if (st.upd.state === 'running') return;
    Object.assign(st.upd, { state: 'running', done: 0, total: 0, text: 'Vérification en cours…', message: '', restart: '', pct: -1 });
    paint('#onb-check');
    let r = null;
    try { r = await call('updatesRun'); } catch (e) { r = { ok: false, message: 'La vérification a échoué : ' + (e && e.message ? e.message : e) }; }
    const app = r && r.app, el = r && r.electron;
    let restart = '';
    if (app && app.mode === 'exe' && (app.phase === 'ready' || (app.pending && app.pending === app.available))) restart = 'install';
    else if ((el && el.pending) || (app && app.pending && app.mode !== 'exe')) restart = 'restart';
    Object.assign(st.upd, { state: 'done', pct: 100, text: '', message: (r && r.message) || 'Tout est à jour.', restart });
    paint(restart ? '#onb-restart-btn' : '#onb-next');
  }
  async function restartNow() {
    st.busy = true;
    await save();   // l'étape est déjà enregistrée : après le redémarrage, l'écran reprend ici
    const r = await call(st.upd.restart === 'install' ? 'appInstallNow' : 'restartOmni', st.mode === 'console' ? 'console' : 'bureau').catch(() => null);
    if (r && r.ok === false) { st.busy = false; A.toast(r.message || 'Le redémarrage a échoué : ferme Omni puis rouvre-le.', true); }
    else setTimeout(() => { st.busy = false; }, 8000);   // si Omni est toujours là après 8 s, les boutons redeviennent utilisables
  }

  // ---------- Déplacements ----------

  function save() {
    return call('saveSettings', { onboarding: { step: st.step, mode: st.mode, accounts: st.accounts, premier: st.premier } }).catch(() => null);
  }
  async function goto(n) {
    if (st.busy) return;
    st.busy = true;
    try {
      // On quitte l'étape 0 : le mode choisi est appliqué tout de suite, pour que la suite se fasse déjà dans le bon décor (et à la manette en mode console).
      if (st.step === 0 || n === 0) await applyMode();
      if (st.step === 0 && n === 1) await call('saveSettings', { consoleAutoStart: st.mode === 'console' && st.autoConsole });
      st.step = Math.max(0, Math.min(LAST, n));
      await save();
    } finally { st.busy = false; }
    paint();
  }
  async function applyMode() {
    const wantConsole = st.mode === 'console';
    if (!!S.console !== wantConsole) { try { await A.setConsole(wantConsole); } catch (e) { /* le mode reste celui d'avant */ } }
  }
  const back = () => { if (st.step > 0 && !st.busy && !realModal()) goto(st.step - 1); };
  const skip = () => { if (!st.busy) goto(Math.min(LAST, st.step + 1)); };
  async function finish() {
    if (st.busy) return;
    st.busy = true;
    await applyMode();
    await call('saveSettings', { onboarding: { done: true, mode: st.mode, accounts: st.accounts } }).catch(() => null);
    await call('whatsNewSeen').catch(() => null);   // pas de fenêtre « Nouveautés » juste après l'écran de bienvenue
    const after = await call('getState').catch(() => null);
    S.onboardingPending = false;
    off();
    clear(root());
    document.documentElement.classList.remove('onb-open');
    st.busy = false;
    A.showView(S.console ? 'home' : A.startPage());
    if (st.resolve) st.resolve();
    st.resolve = null;
    if (after && after.welcomePending) { if (after.welcomeNews) S.welcomeNews = after.welcomeNews; await welcome(); }   // versions d'essai : l'écran des nouveautés suit, pour le vérifier
    A.finishBoot();
  }
  function off() { st.off.forEach((f) => { try { f(); } catch (e) { /* déjà détaché */ } }); st.off = []; stopFx(); }

  // ---------- Dessin ----------

  function focusMain(sel) {
    const r = root();
    if (!r) return;
    const el = (sel && r.querySelector(sel)) || r.querySelector('#onb-next:not(:disabled)') || r.querySelector('.btn.primary:not(:disabled)') || r.querySelector('button:not(:disabled)');
    if (el) el.focus({ preventScroll: true });
  }
  function paint(focusSel) {
    const r = root();
    if (!r) return;
    const s = [stepWelcome, stepLaunchers, stepAccounts, stepUpdates, stepKnow, stepDone][st.step]();
    const foot = h('div', { class: 'modal-foot onb-foot' },
      s.back ? h('button', { type: 'button', class: 'x-btn onb-back', id: 'onb-back', onclick: back }, '‹ Retour') : h('span', { class: 'onb-spacer' }),
      h('span', { class: 'onb-grow' }),
      s.skip ? h('button', { type: 'button', class: 'btn', id: 'onb-skip', onclick: skip }, 'Passer cette étape') : null,
      h('button', { type: 'button', class: 'btn primary', id: s.next.id, disabled: s.next.disabled, onclick: s.next.onclick }, s.next.label));
    const modal = h('div', { class: 'modal onb-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'onb-title', 'data-step': String(st.step) },
      h('div', { class: 'onb-top' }, logo(), h('span', { class: 'onb-brand' }, 'Omni'), h('span', { class: 'onb-grow' }), dots(),
        h('span', { class: 'onb-count' }, 'Étape ' + (st.step + 1) + ' sur ' + (LAST + 1))),
      h('div', { class: 'modal-body onb-body' }, s.body),
      foot);
    const overlay = h('div', { class: 'overlay onb-overlay' + (S.console ? ' onb-console' : '') }, h('canvas', { class: 'onb-fx', id: 'onb-fx', 'aria-hidden': 'true' }), modal);
    clear(r);
    r.appendChild(overlay);
    document.documentElement.classList.add('onb-open');   // le fond de la console se met en pause (l'écran de bienvenue a ses propres lumières)
    startFx();
    focusMain(focusSel);
  }

  // ---------- « Bienvenue sur Omni X.Y » après une mise à jour, une seule fois par version (2.0, puis 2.0.1 pour les suivantes) ----------
  // Même place que l'écran de bienvenue (#onb-root) : la manette s'y promène comme dans une fenêtre, B le ferme.
  function paintNews() {
    const r = root();
    if (!r) return;
    const items = news().items.map(({ icon: ic, title, text }) => h('li', { class: 'onb-news-item' },
      h('span', { class: 'onb-news-ico', 'aria-hidden': 'true' }, A.icon(ic, 26)),
      h('div', null, h('h2', { class: 'onb-h' }, title), h('p', { class: 'onb-note' }, text))));
    const modal = h('div', { class: 'modal onb-modal onb-news', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'onb-title', id: 'onb-news' },
      h('div', { class: 'onb-top' }, logo(), h('span', { class: 'onb-brand' }, 'Omni'), h('span', { class: 'onb-grow' }),
        h('button', { type: 'button', class: 'x-btn', id: 'onb-news-x', 'aria-label': 'Fermer', title: 'Fermer', onclick: closeNews }, A.icon('close', 24))),
      h('div', { class: 'modal-body onb-body' },
        h('h1', { class: 'display onb-title', id: 'onb-title' }, welcomeTitle()),
        h('p', { class: 'onb-lead' }, 'Voici les grandes nouveautés.'),
        h('ul', { class: 'onb-news-list' }, items),
        h('p', { class: 'onb-note' }, 'La liste complète est dans Options › Mon PC et mises à jour.')),
      h('div', { class: 'modal-foot onb-foot' }, h('span', { class: 'onb-grow' }),
        h('button', { type: 'button', class: 'btn primary', id: 'onb-next', onclick: closeNews }, 'C\'est parti')));
    const overlay = h('div', { class: 'overlay onb-overlay' + (S.console ? ' onb-console' : '') }, h('canvas', { class: 'onb-fx', id: 'onb-fx', 'aria-hidden': 'true' }), modal);
    clear(r);
    r.appendChild(overlay);
    document.documentElement.classList.add('onb-open');
    startFx();
    focusMain('#onb-next');
  }
  async function closeNews() {
    if (!st.news || st.busy) return;
    st.busy = true;
    await call('saveSettings', { onboarding: { welcome: true } }).catch(() => null);
    await call('whatsNewSeen').catch(() => null);   // cet écran remplace la fenêtre « Nouveautés »
    st.news = false;
    st.busy = false;
    S.welcomePending = false;
    off();
    clear(root());
    document.documentElement.classList.remove('onb-open');
    A.showView(S.console ? 'home' : A.startPage());
    if (st.resolve) st.resolve();
  }
  async function welcome() {
    st.news = true;
    return new Promise((resolve) => { st.resolve = resolve; paintNews(); });
  }

  // Petite lumière : quelques particules qui montent doucement derrière l'écran de bienvenue en mode console (même moteur que le fond de la console).
  // Rien ne tourne en mode bureau, ni quand les animations sont réduites, ni quand la fenêtre est cachée.
  let fx = null;
  function fxWanted() {
    const root_ = document.documentElement;
    return S.console && !root_.classList.contains('a11y-calm') && !document.hidden && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) && (S.settings || {}).consoleParticles !== false;
  }
  function startFx() {
    stopFx();
    const B = window.OmniBgFx, c = document.getElementById('onb-fx');
    if (!B || !c || !fxWanted()) return;
    const ctx = c.getContext && c.getContext('2d');
    if (!ctx) return;
    const w = c.width = Math.max(80, Math.round(window.innerWidth * 0.5));
    const hgt = c.height = Math.max(45, Math.round(window.innerHeight * 0.5));
    const parts = B.makeParticles(B.COUNT, w, hgt, Math.random);
    let id = 0, last = 0;
    const frame = (now) => {
      id = 0;
      if (!fxWanted() || !c.isConnected) return;
      id = requestAnimationFrame(frame);
      if (now - last < B.FRAME_MS) return;
      const dt = Math.min(0.1, last ? (now - last) / 1000 : B.FRAME_MS / 1000);
      last = now;
      B.step(parts, dt, w, hgt);
      ctx.clearRect(0, 0, w, hgt);
      for (const p of parts) { ctx.globalAlpha = B.alphaOf(p); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
      ctx.globalAlpha = 1;
    };
    id = requestAnimationFrame(frame);
    fx = { stop: () => { if (id) cancelAnimationFrame(id); id = 0; } };
  }
  function stopFx() { if (fx) { fx.stop(); fx = null; } }

  // Tab reste dans l'écran de bienvenue (sauf quand une vraie fenêtre est ouverte par-dessus : elle gère déjà sa propre touche Tab).
  document.addEventListener('keydown', (e) => {
    const r = root();
    if (!r || !r.firstChild || realModal()) return;
    if (e.key === 'Escape' && st.news) { e.preventDefault(); e.stopPropagation(); closeNews(); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (st.inPremier) window.OmniPremier.back(); else back(); return; }
    if (e.key !== 'Tab') return;
    const f = Array.from(r.querySelectorAll('button,input,select,a[href]')).filter((x) => !x.disabled && !x.closest('[hidden]') && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !r.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !r.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }, true);

  // ---------- Départ ----------

  async function run() {
    const o = (S.settings && S.settings.onboarding) || {};
    st.step = Math.max(0, Math.min(LAST, Number(o.step) || 0));
    st.accounts = o.accounts === true ? true : o.accounts === false ? false : null;
    st.premier = o.premier === 'yes' || o.premier === 'no' ? o.premier : null;
    st.inPremier = false;
    st.mode = st.step > 0 ? (o.mode === 'console' ? 'console' : 'desktop') : (S.console ? 'console' : 'desktop');
    st.autoConsole = true;
    if (window.api && window.api.onUpdates) st.off.push(window.api.onUpdates(onUpdates));
    if (window.api && window.api.onAppUpdate) st.off.push(window.api.onAppUpdate(onAppUpdate));
    if (st.step > 0) await applyMode();   // reprise après un redémarrage : même décor qu'avant
    // 2.0.1 : le premier démarrage du PC était ouvert quand tout s'est coupé : on y retourne directement.
    let resume = false;
    if (st.step === 0 && st.premier === 'yes' && canPrepare() && window.api.pcResumeGet) {
      const r = await call('pcResumeGet');
      resume = !!(r && r.state && r.state.host === 'onb');
      if (resume) st.mode = o.mode === 'console' ? 'console' : 'desktop';
    }
    return new Promise((resolve) => { st.resolve = resolve; paint(); if (resume) openPremier(); });
  }

  window.OmniOnboarding = { run, welcome, state: st };
})();
