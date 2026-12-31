'use strict';
// Omni 1.3.5 (demandé) : « Multimédia ». La page du bureau (entre Bibliothèque et Collections), la rangée de l'accueil du mode
// console (sous la liste des jeux), le mini lecteur, le minuteur et les réglages des navigateurs (Options).
// Chargé après app.js ; utilise ses outils par window.LudoApp. Les noms et titres venus d'ailleurs sont marqués data-notr (jamais traduits).
(function () {
  const A = () => window.LudoApp;
  let st = null;            // dernier état reçu
  let paintPage = null;     // redessine la page ouverte (ou null)
  let players = [];         // mini lecteurs à l'écran
  let nowTimer = null;
  let testSeen = null;
  let icons = {}, iconsKey = '';   // les logos publiés par les sites eux-mêmes
  let showOff = false;      // 1.4.0 (demandé) : les plateformes masquées sont-elles affichées sur la page ?

  async function load(refresh) {
    const r = await A().call('mediaState', !!refresh);
    if (r && r.ok) { st = r; relayOn = !!r.piloted; paintNowBar(r.playing || null); }
    wantIcons();
    return st;
  }
  // Les logos arrivent après la page (les sites sont interrogés en arrière-plan) ; en attendant, le nom seul est affiché.
  function wantIcons() {
    if (!st || !st.setup) return;
    const key = st.sites.filter(s => showOff || !s.hidden).map(s => s.id + ' ' + s.url).sort().join('\n');
    if (key === iconsKey) return;
    iconsKey = key;
    A().call('mediaIcons', showOff).then(r => { if (r && r.ok && r.icons) { icons = r.icons; if (Object.keys(icons).length) { redraw(); if (barNow) paintNowBar(barNow); document.dispatchEvent(new Event('omni-media-icons')); } } }).catch(() => { iconsKey = ''; });
  }
  function logo(site, cls) {
    const i = icons[site.id];
    if (!i || !/^data:image\//.test(i.src)) return null;
    return A().h('span', { class: cls + (i.fill ? ' full' : ''), 'aria-hidden': 'true' }, A().h('img', { src: i.src, alt: '', draggable: 'false' }));
  }
  function take(r) { if (r && r.ok && r.sites) { st = r; wantIcons(); } if (r && r.message) A().toast(r.message, !r.ok); return r; }
  const siteById = id => (st ? st.sites.find(s => s.id === id) : null);
  // Le navigateur qui ouvrira cette plateforme (même règle que core/media.js).
  function browserOf(site) {
    if (!st) return null;
    const has = id => st.browsers.find(b => b.id === id);
    return (site.browser && has(site.browser)) || (st.browser && has(st.browser)) || st.browsers.find(b => b.pilot && b.drm) || st.browsers.find(b => b.pilot) || st.browsers[0] || null;
  }
  const padSite = site => { const b = browserOf(site); return !!(b && b.pilot && site.pilot); };
  // Celui qui l'ouvrira vraiment : un site ajouté, sans la manette, passe par Firefox s'il est là (même règle que core/mediaservice.js).
  const opensWith = site => (st && site.custom && !site.pilot && st.browsers.find(b => b.id === 'firefox')) || browserOf(site);
  // Sans pilotage, la manette déplace quand même la souris (1.4.10 : sous Linux aussi, quand le système le permet : « padMouse »).
  const padWords = site => (padSite(site) ? 'manette' : st && st.padMouse ? 'souris à la manette' : 'souris et clavier');
  // La même chose dans les Options, où le navigateur choisi est affiché à côté.
  const padOption = site => (padSite(site) ? 'Manette active' : (opensWith(site) || {}).id !== (browserOf(site) || {}).id ? 'S\'ouvre avec Firefox, parce que « Utiliser la manette » y est désactivé.' : st.padMouse ? 'Souris à la manette' : 'Souris et clavier');
  const visible = () => st.sites.filter(s => !s.hidden);
  const masked = () => (st ? st.sites.filter(s => s.hidden) : []);

  function redraw() {
    if (paintPage) paintPage();
    const row = document.getElementById('media-row');
    if (row) paintRow(row);
    document.querySelectorAll('.media-options').forEach(paintOptions);
  }

  // ---------- ouvrir ----------
  // 1.3.12 (demandé) : plusieurs écrans sont branchés : sur lequel afficher la page ? Demandé à chaque lancement ; le dernier choisi est déjà
  // sélectionné (Entrée ou A suffit). Renvoie le numéro de l'écran, ou null si la fenêtre est fermée.
  function askScreen(r) {
    const { h, icon, openModal } = A();
    return new Promise(resolve => {
      let answer = null;
      const list = r.screens || [];
      const first = list.find(s => s.id === r.last) || list.find(s => s.here) || list.find(s => s.primary) || list[0];
      const card = s => h('button', { type: 'button', class: 'sc-card' + (s === first ? ' here' : ''), id: 'ms-' + s.number, onclick: () => { answer = s.id; m.close(); } },
        icon('monitor', 28), h('span', { class: 'nm' }, 'Écran ' + s.number), s.label ? h('span', { class: 'sb' }, s.label) : null, h('span', { class: 'md' }, window.OmniScreens.modeText(s)),
        h('span', { class: 'sc-tags' }, s.primary ? h('span', { class: 'sc-tag' }, 'Principal') : null, s.internal ? h('span', { class: 'sc-tag' }, 'Intégré') : null, s.here ? h('span', { class: 'sc-tag' }, 'Omni est ici') : null));
      const cards = h('div', { class: 'sc-cards', role: 'group', 'aria-label': 'Écrans' }, list.map(card));
      // Au clavier, les flèches passent d'une carte à l'autre (en mode console, la manette et le clavier le font déjà).
      cards.addEventListener('keydown', e => {
        const step = A().S.console ? 0 : { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        const all = Array.from(cards.children), next = all[all.indexOf(document.activeElement) + step];
        e.preventDefault();
        if (next) next.focus();
      });
      const m = openModal({
        title: 'Sur quel écran ?',
        body: h('div', { class: 'media-screens' }, h('p', { class: 'pw-text' }, '« ' + r.name + ' » s\'affichera en plein écran sur celui que tu choisis.'), cards),
        onClose: () => resolve(answer)
      });
      m.modal.classList.add('pw-wide');
      const b = first && document.getElementById('ms-' + first.number);
      if (b) b.focus();
    });
  }

  // Le message après l'ouverture : un seul, le plus utile (1.4.0, audit : le second effaçait le premier).
  function openedText(r, name) {
    const mouse = !!st && st.padMouse;
    if (r.login) return 'Connecte-toi à ' + name + ' avec le clavier et la souris (ou à la manette : Y ouvre le clavier à l\'écran, en mode console), puis ferme la fenêtre. Omni n\'enregistre rien de ce que tu tapes.';
    if (r.byDesk) return 'Ton bureau a choisi l\'écran lui-même. Pour changer la page d\'écran : touche Windows + Maj + flèche gauche ou droite.';
    if (r.adWaiting) return 'Antipub en cours de téléchargement : il sera actif à la prochaine ouverture de la page.';
    if (r.steam) return 'Steam est ouvert : si un bouton agit deux fois dans la page, ferme Steam le temps de regarder.';
    if (r.cuts && r.popups === 'nofox') return name + ' s\'ouvre en fenêtre ordinaire, pour que ses vidéos ne soient pas coupées. Installe Firefox pour y garder l\'antipub.';
    if (r.cuts) return mouse
      ? name + ' s\'ouvre en fenêtre ordinaire, pour que ses vidéos ne soient pas coupées. Manette : stick gauche pour le curseur, A pour cliquer, X pour la pause, Y pour le plein écran.'
      : name + ' s\'ouvre en fenêtre ordinaire, pour que ses vidéos ne soient pas coupées : utilise la souris et le clavier.';
    if (r.check) {
      if (r.popups === 'nofox') return name + ' demande la vérification Cloudflare : Omni l\'ouvre en fenêtre ordinaire. Installe Firefox pour bloquer ses publicités surgissantes.';
      if (r.popups === 'blocked') return mouse
        ? name + ' demande la vérification Cloudflare : Omni l\'ouvre avec Firefox, qui bloque les publicités surgissantes (manette : stick gauche pour le curseur, A pour cliquer).'
        : name + ' demande la vérification Cloudflare : Omni l\'ouvre avec Firefox, qui bloque les publicités surgissantes (à la souris).';
      return mouse
        ? name + ' demande la vérification Cloudflare : Omni l\'ouvre en fenêtre ordinaire (manette : stick gauche pour le curseur, A pour cliquer).'
        : name + ' demande la vérification Cloudflare : Omni l\'ouvre en fenêtre ordinaire (à la souris).';
    }
    if (r.popups === 'blocked') return mouse
      ? name + ' s\'ouvre avec Firefox, où la manette sert de souris : ses publicités surgissantes sont bloquées.'
      : name + ' s\'ouvre avec Firefox, sans la manette : ses publicités surgissantes sont bloquées.';
    if (r.popups === 'nofox') return mouse
      ? name + ' s\'ouvre avec la manette en souris. Installe Firefox pour bloquer ses publicités surgissantes.'
      : name + ' s\'ouvre sans la manette. Installe Firefox pour bloquer ses publicités surgissantes.';
    if (r.noPad) return mouse
      ? name + ' : la manette sert de souris. Stick gauche pour le curseur, A pour cliquer, Select maintenu pour revenir à Omni, Select + Start pour fermer.'
      : name + ' s\'ouvre dans ' + r.browser + ' sans la manette : utilise la souris et le clavier.';
    if (r.pad === false) return 'La manette ne sera peut-être pas vue : ouvre la page « Multimédia » et appuie sur « Autoriser la manette ».';
    return '';
  }

  async function open(id, login) {
    if (!st) await load();
    const site = siteById(id);
    if (window.OmniRadio) window.OmniRadio.yieldSound();   // 2.1.5 : deux sons en même temps, non
    let r = await A().call('mediaOpen', id, { login: !!login });
    if (r && r.pick) {
      const on = await askScreen(r);
      if (on === null) return;
      r = await A().call('mediaOpen', id, { screen: on });
    }
    if (!r || !r.ok) {
      if (r && r.noBrowser) { A().showView('media'); A().toast(r.message, true); return; }
      A().toast((r && r.message) || 'Cette page n\'a pas pu s\'ouvrir.', true);
      return;
    }
    const name = site ? site.name : '';
    if (r.resumed) return;
    A().toast(openedText(r, name), r.pad === false && !r.noPad);
    await load();
    redraw();
  }

  async function test() {
    testSeen = null;
    const r = await A().call('mediaTest');
    if (!r || !r.ok) A().toast((r && r.message) || 'L\'essai n\'a pas pu démarrer.', true);
    else await load();
    redraw();
  }

  // ---------- fenêtres ----------
  function addSite() {
    const { h, openModal } = A();
    const name = h('input', { id: 'media-add-name', class: 'input', autocomplete: 'off', maxlength: '30', placeholder: 'YouTube' });
    const url = h('input', { id: 'media-add-url', class: 'input', autocomplete: 'off', maxlength: '500', placeholder: 'https://www.youtube.com' });
    openModal({
      title: 'Ajouter un site',
      body: h('div', { class: 'media-form' },
        h('label', { class: 'field' }, h('span', null, 'Nom'), name),
        h('label', { class: 'field' }, h('span', null, 'Adresse'), url),
        h('p', { class: 'status-line' }, 'L\'adresse doit commencer par https:// (un serveur de la maison, comme Jellyfin ou Plex, peut être en http://).')),
      buttons: [{ label: 'Annuler' }, { label: 'Ajouter', primary: true, id: 'media-add-ok', onClick: async () => {
        const r = take(await A().call('mediaAddSite', name.value, url.value));
        if (!r || !r.ok) return true;
        redraw();
        return false;
      } }]
    });
    name.focus();
  }

  function browserSelect(id, value, emptyLabel, onchange) {
    const { h } = A();
    return h('select', { id, class: 'input media-select', 'aria-label': 'Navigateur', onchange: e => onchange(e.target.value), value },
      h('option', { value: '' }, emptyLabel),
      st.browsers.map(b => h('option', { value: b.id }, b.name + (b.flatpak ? ' (Flatpak)' : '') + (b.pilot ? '' : ' (sans manette)'))));
  }

  // Ce que fait « Utiliser la manette » pour ce site, et pourquoi il est parfois éteint.
  function padWhy(site) {
    if (site.refused) return site.pilot
      ? 'Essai : sous Linux, Prime Video peut répondre « indisponible » quand Omni commande la page. Éteins si c\'est le cas.'
      : 'Sous Linux, Prime Video répond « indisponible » quand Omni commande la page : Omni l\'ouvre donc en fenêtre ordinaire. Tu peux rallumer pour essayer.';
    if (site.strict) return site.pilot
      ? 'Essai : YouTube peut couper la vidéo au bout d\'une minute environ, parce qu\'Omni commande la page. Éteins pour ne plus avoir de coupure.'
      : 'YouTube coupe ses vidéos au bout d\'une minute environ quand un programme commande la page : Omni l\'ouvre donc en fenêtre ordinaire, avec Firefox s\'il est installé (l\'antipub y reste). Tu peux rallumer pour essayer.';
    if (site.check) return site.custom
      ? 'Ce site a demandé la vérification Cloudflare : Omni l\'ouvre en fenêtre ordinaire, avec Firefox s\'il est installé, pour bloquer les fenêtres de publicité. Rallume pour réessayer avec la manette.'
      : 'Ce site a demandé la vérification Cloudflare : Omni l\'ouvre en fenêtre ordinaire. Rallume pour réessayer avec la manette.';
    return site.custom
      ? 'Omni commande la page à la manette et ferme les fenêtres de publicité. Désactivé, le site s\'ouvre avec Firefox, s\'il est installé, pour les bloquer.'
      : 'Omni commande la page à la manette (Chrome, Edge, Brave, Vivaldi, Chromium, Firefox). Si un site refuse de s\'ouvrir ainsi, désactive-le.';
  }

  function siteSettings(id) {
    const { h, openModal, switchRow, confirmModal } = A();
    const site = siteById(id);
    if (!site) return;
    const set = async patch => { take(await A().call('mediaSite', id, patch)); redraw(); };
    const b = browserOf(site);
    let modal = null;
    const win = openModal({
      title: site.name,
      body: h('div', { class: 'media-form' },
        h('label', { class: 'field' }, h('span', null, 'Ouvrir avec'), browserSelect('media-site-browser', site.browser, 'Comme le réglage général' + (b ? ' (' + b.name + ')' : ''), v => set({ browser: v }))),
        switchRow('media-site-pilot', 'Utiliser la manette', padWhy(site), site.pilot, e => set({ pilot: e.target.checked })),
        switchRow('media-site-fav', 'Favori', 'Les favoris sont placés en premier.', site.fav, e => set({ fav: e.target.checked })),
        h('div', { class: 'row media-row-btns' },
          h('button', { type: 'button', class: 'btn', id: 'media-site-login', onclick: () => { if (modal) modal(); open(id, true); } }, 'Se connecter'),
          site.custom
            ? h('button', { type: 'button', class: 'btn danger', id: 'media-site-remove', onclick: () => { if (modal) modal(); confirmModal('Retirer ce site ?', site.name, 'Retirer', true).then(async yes => { if (!yes) return; take(await A().call('mediaRemoveSite', id)); redraw(); }); } }, 'Retirer ce site')
            : h('button', { type: 'button', class: 'btn', id: 'media-site-hide', onclick: async () => {
              if (modal) modal();
              if (site.hidden) { await unmask(site); return; }
              await set({ hidden: true });
              A().toast(site.name + ' est masqué. « Afficher les masquées », en haut de la page Multimédia, permet de le retrouver.');
              const again = document.getElementById('media-off-toggle');
              if (again) again.focus();
            } }, site.hidden ? 'Réafficher' : 'Masquer')),
        h('p', { class: 'status-line' }, '« Se connecter » ouvre une fenêtre ordinaire, sans lien avec Omni : tape ton compte et ton mot de passe au clavier (ou au clavier à l\'écran, bouton Y en mode console), puis ferme la fenêtre.')),
      buttons: [{ label: 'Fermer', primary: true }]
    });
    modal = win.close;
  }

  // ---------- plateformes masquées (1.4.0, demandé) : visibles sur demande, au bureau comme en mode console ----------
  function toggleMasked() {
    showOff = !showOff;
    wantIcons();
    redraw();
    const first = showOff && document.querySelector('#media-off .media-act');
    if (first) first.focus();
  }
  // Sans « site » : toutes. Le choix passe à la suivante, ou à la vignette revenue (sinon la manette le perdrait).
  async function unmask(site) {
    const r = take(site ? await A().call('mediaSite', site.id, { hidden: false }) : await A().call('mediaSave', { hidden: [] }));
    if (!r || !r.ok) return;
    redraw();
    const next = document.querySelector('#media-off .media-act') || document.getElementById(site ? 'media-open-' + site.id : 'media-rank');
    if (next) next.focus();
    if (site) A().toast(site.name + ' est de retour sur la page Multimédia.');
    else A().toast('Toutes les plateformes sont de retour sur la page Multimédia.');
  }

  // La « procédure » du premier passage : quelles plateformes, avec quel navigateur.
  function setup() {
    const { h, openModal } = A();
    if (!st) return;
    const boxes = st.sites.filter(s => !s.custom).map(s => ({ s, box: h('input', { type: 'checkbox', id: 'media-pick-' + s.id, checked: !s.hidden }) }));
    let chosen = st.browser || (browserOf({}) || {}).id || '';
    openModal({
      title: 'Préparer « Multimédia »',
      body: h('div', { class: 'media-form' },
        h('p', null, 'Choisis tes plateformes et le navigateur qui les ouvrira. Chaque page s\'ouvre à part, comme une application, avec un profil réservé à Omni.'),
        h('div', { class: 'media-picks' }, boxes.map(({ s, box }) => h('label', { class: 'media-pick' }, box, h('span', null, s.name)))),
        st.browsers.length
          ? h('label', { class: 'field' }, h('span', null, 'Navigateur'), browserSelect('media-setup-browser', chosen, 'Choix automatique', v => { chosen = v; }))
          : h('p', { class: 'status-line warn' }, 'Aucun navigateur trouvé : installe-en un depuis la page « Multimédia ».'),
        h('p', { class: 'status-line' }, qualityNote()),
        h('p', { class: 'status-line' }, 'Un antipub (AdGuard) est ajouté tout seul aux pages. Tu peux le changer en bas de la page « Multimédia ».'),
        st.browsers.some(b => b.id === 'firefox') ? h('p', { class: 'status-line' }, 'Avec Firefox, Omni autorise, dans le profil à part qu\'il crée, la lecture des vidéos protégées (module officiel de Firefox).') : null,
        h('p', { class: 'status-line' }, 'La première fois, chaque site te demande de te connecter : fais-le au clavier (ou au clavier à l\'écran, bouton Y en mode console). Omni n\'enregistre jamais tes mots de passe ni aucun identifiant.')),
      buttons: [{ label: 'Plus tard' }, { label: 'Enregistrer', primary: true, id: 'media-setup-ok', onClick: async () => {
        take(await A().call('mediaSave', { setup: true, browser: chosen, hidden: boxes.filter(x => !x.box.checked).map(x => x.s.id) }));
        redraw();
        return false;
      } }]
    });
  }

  const qualityNote = () => (st && st.platform === 'linux'
    ? 'Sous Linux, la plupart des plateformes se limitent à 1080p (ou moins), sans garantie de leur part.'
    : 'Sous Windows, la meilleure image de Netflix est avec Edge ou Chrome ; Firefox se limite à 1080p.');

  // ---------- mini lecteur et minuteur ----------
  async function paintNow() {
    players = players.filter(p => p.el.isConnected);
    if (!players.length) { clearInterval(nowTimer); nowTimer = null; return; }
    if (document.hidden || !document.hasFocus()) return;
    const r = await A().call('mediaNow');
    const n = r && r.ok ? r.now : null;
    for (const p of players) {
      // Un titre venu d'ailleurs n'est jamais traduit : la marque est posée avant d'écrire le texte.
      if (n && n.title) p.title.setAttribute('data-notr', ''); else p.title.removeAttribute('data-notr');
      p.title.textContent = n && n.title ? n.title + (n.artist ? ' · ' + n.artist : '') : 'Rien ne joue pour le moment';
    }
  }
  function miniPlayer(cls) {
    const { h, icon } = A();
    const title = h('span', { class: 'mp-title' }, 'Rien ne joue pour le moment');
    const key = (action, glyph, label) => h('button', { type: 'button', class: 'btn mp-btn', 'data-mp': action, title: label, 'aria-label': label, onclick: async () => {
      const r = await A().call('mediaKeys', action);
      if (r && !r.ok && r.message) A().toast(r.message, true);
      setTimeout(paintNow, 600);
    } }, glyph);
    const el = h('div', { class: 'media-player ' + (cls || ''), role: 'group', 'aria-label': 'Mini lecteur' }, title,
      h('div', { class: 'mp-keys' }, key('prev', icon('prev', 18), 'Morceau précédent'), key('playpause', icon('play', 18), 'Lecture ou pause'), key('next', icon('skip', 18), 'Morceau suivant'), key('voldown', icon('volume-down', 18), 'Baisser le son'), key('volup', icon('volume', 18), 'Monter le son')));
    players.push({ el, title });
    if (!nowTimer) nowTimer = setInterval(paintNow, st && st.platform === 'win32' ? 15000 : 5000);
    setTimeout(paintNow, 100);
    return el;
  }

  // ---------- mini lecteur global (1.3.6, demandé) ----------
  // Caché tant que rien ne joue dans une page ouverte par Omni ; ensuite il reste sur toutes les pages, en bureau comme en console.
  let bar = null, barNow = null;
  function buildNowBar() {
    const { h } = A();
    const part = {};
    const key = (id, glyph, label, run) => h('button', { type: 'button', class: 'btn mn-btn', id, title: label, 'aria-label': label, onclick: run }, glyph);
    const send = action => async () => {
      const r = await A().call('mediaControl', action);
      if (r && !r.ok && r.message) A().toast(r.message, true);
    };
    part.logo = h('span', { class: 'mn-logo', 'aria-hidden': 'true' });
    part.title = h('span', { class: 'mn-title', 'data-notr': '' });
    part.sub = h('span', { class: 'mn-sub', 'data-notr': '' });
    part.prev = key('mn-prev', A().icon('prev', 18), 'Morceau précédent', send('prev'));
    part.play = key('mn-play', A().icon('pause', 18), 'Lecture ou pause', send('playpause'));
    part.next = key('mn-next', A().icon('skip', 18), 'Morceau suivant', send('next'));
    part.show = key('mn-show', A().icon('expand', 18), 'Revenir à la page', async () => { await A().call('mediaShow'); });
    part.close = key('mn-close', A().icon('close', 18), 'Fermer la page', async () => { await A().call('mediaClose'); });
    const el = h('aside', { id: 'media-now', 'aria-label': 'Lecture en cours' },
      part.logo, h('span', { class: 'mn-text' }, part.title, part.sub),
      h('span', { class: 'mn-keys' }, part.prev, part.play, part.next, part.show, part.close));
    document.body.appendChild(el);
    return { el, part, site: '' };
  }
  function paintNowBar(now) {
    barNow = now;
    const root = document.documentElement;
    if (!now) {
      if (bar) bar.el.hidden = true;
      root.classList.remove('media-playing');
      overlayMoved();
      return;
    }
    if (!bar) bar = buildNowBar();
    const { part } = bar;
    const i = icons[now.site];
    const mark = now.site + (i ? ' logo' : '');
    if (bar.site !== mark) {
      bar.site = mark;
      part.logo.textContent = '';
      if (i && /^data:image\//.test(i.src)) part.logo.appendChild(A().h('img', { src: i.src, alt: '', draggable: 'false' }));
      else part.logo.textContent = now.name.slice(0, 1).toUpperCase();
    }
    part.title.textContent = now.title || now.name;
    part.sub.textContent = [now.artist, now.title ? now.name : ''].filter(Boolean).join(' · ');
    part.play.replaceChildren(A().icon(now.playing ? 'pause' : 'play', 18));
    part.prev.hidden = !now.prev;
    part.next.hidden = !now.next;
    const appeared = bar.el.hidden || !root.classList.contains('media-playing');
    bar.el.hidden = false;
    root.classList.add('media-playing');
    if (appeared) overlayMoved();
  }

  // 2.1.1 : la barre apparaît ou disparaît : Boutique et Social se redimensionnent (hors d'une vraie fenêtre, il n'y a rien à prévenir).
  function overlayMoved() { if (typeof Event === 'function' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('omni-overlay')); }

  function timerControl(prefix, after) {
    const { h } = A();
    const cur = st ? st.timer.minutes : 0;
    const left = st && st.timer.left ? Math.ceil(st.timer.left / 60000) : 0;
    return h('div', { class: 'media-timer' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Minuteur de sommeil' }, [0, 15, 30, 60, 90, 120].map(m => h('button', {
        type: 'button', class: 'seg-btn', id: (prefix || 'mt-') + m, 'aria-pressed': m === cur ? 'true' : 'false',
        onclick: async () => { take(await A().call('mediaTimer', m)); redraw(); if (after) after(); if (m) A().toast('Minuteur : la lecture s\'arrêtera dans ' + m + ' min.'); }
      }, m ? m + ' min' : 'Aucun'))),
      h('span', { class: 'status-line' }, left ? 'Arrêt dans ' + left + ' min.' : 'Met la lecture en pause et ferme la page Multimédia.'));
  }

  // ---------- antipub (1.3.7, demandé) ----------
  let recheck = null;
  function blockerControl(prefix, after) {
    const { h } = A();
    const ab = (st && st.adblock) || { choice: 'adguard', status: 'off' };
    if (ab.status === 'loading' && !recheck) recheck = setTimeout(async () => { recheck = null; await load(); redraw(); }, 4000);
    const said = ab.choice === 'none' ? 'Aucune publicité n\'est bloquée.'
      : ab.status === 'loading' ? 'Téléchargement en cours…'
        : ab.status === 'error' ? 'Le téléchargement n\'a pas abouti : nouvel essai dans quelques minutes.'
          : 'Ajouté tout seul aux pages, sans rien cliquer.';
    // 1.3.11 (demandé) : la petite note sur les cases d'AdGuard. Sous Chrome et Edge, il n'a pas « sites malicieux » : le navigateur s'en charge.
    const note = ab.choice !== 'adguard' || ab.status === 'off' ? ''
      : !ab.tuned ? 'Omni allume tout seul les bons réglages d\'AdGuard, à la prochaine page ouverte. Si AdGuard affiche sa page d\'accueil, ne coche que : pisteurs, réseaux sociaux, sites malicieux et publicités de recherche.'
        : ab.safe ? 'Réglages d\'AdGuard allumés par Omni : pisteurs, réseaux sociaux, sites malicieux et publicités de recherche.'
          : 'Réglages d\'AdGuard allumés par Omni : pisteurs, réseaux sociaux et publicités de recherche.';
    return h('div', { class: 'media-timer' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Antipub' }, [['adguard', 'AdGuard'], ['ublock', 'uBlock Origin'], ['none', 'Aucun']].map(([v, label]) => h('button', {
        type: 'button', class: 'seg-btn', id: (prefix || 'mad-') + v, 'aria-pressed': v === ab.choice ? 'true' : 'false', 'data-notr': v === 'none' ? null : '',
        onclick: async () => { take(await A().call('mediaSave', { adblock: v })); redraw(); if (after) after(); }
      }, label))),
      h('span', { class: 'status-line' }, said),
      note ? h('span', { class: 'status-line media-adnote' }, note) : null);
  }

  // ---------- manette transmise (1.3.7) ----------
  // PS5 en sans-fil sous Windows : une fois qu'Omni lit son pavé, le navigateur ne la voit plus. Omni la transmet à la page ouverte.
  let relayOn = false, relayKey = '', relayAt = 0, plainOn = false;
  const relayPads = new Map();
  function relayPad(state, dev) {
    if (state) relayPads.set(dev, state); else relayPads.delete(dev);
    if (!relayOn || document.hasFocus()) return;   // Omni devant : la manette est pour lui, pas pour la page
    const all = [...relayPads.values()];
    const p = { b: Array.from({ length: 18 }, (_, i) => all.some(x => x.b[i])), a: [0, 1, 2, 3].map(i => all.reduce((v, x) => (Math.abs(x.a[i] || 0) > Math.abs(v) ? x.a[i] : v), 0)) };
    const key = p.b.map(Number).join('') + p.a.join();
    const now = Date.now();
    const held = p.b.some(Boolean) || p.a.some(v => Math.abs(v) > 0.2);
    // Les rapports de la manette arrivent en continu : au plus 60 envois par seconde, et un rappel tant qu'on appuie.
    if (now - relayAt < 16 || (key === relayKey && !(held && now - relayAt > 150))) return;
    relayKey = key; relayAt = now;
    A().call('mediaPad', p);
  }
  if (window.OmniTouchpad && window.OmniTouchpad.watch) window.OmniTouchpad.watch(relayPad);
  // 1.3.8 : le doigt sur le pavé déplace le curseur dans la page (au plus un envoi toutes les 16 ms).
  // 1.3.9 : sans minuterie (Omni est caché derrière la page : une minuterie y est ralentie, et le curseur avançait par à-coups).
  let touchX = 0, touchY = 0, touchAt = 0;
  function relayTouch(d) {
    if (!(relayOn || plainOn) || document.hasFocus()) return;
    touchX += d.dx; touchY += d.dy;
    const now = Date.now();
    if (now - touchAt < 16) return;
    touchAt = now;
    const touch = [touchX, touchY];
    touchX = 0; touchY = 0;
    if (plainOn) A().call('mediaMouse', { m: [Math.round(touch[0] * 0.7), Math.round(touch[1] * 0.7)] });
    else A().call('mediaPad', { touch });
  }
  if (window.OmniTouchpad && window.OmniTouchpad.watchTouch) window.OmniTouchpad.watchTouch(relayTouch);

  // ---------- la manette dans une fenêtre ordinaire (1.3.9 ; 1.4.10 : Linux aussi) ----------
  // Tant qu'une fenêtre ordinaire d'Omni est ouverte et qu'Omni n'est pas devant : la manette déplace la souris (core/winmouse.js, core/linuxmouse.js).
  const padMouse = window.OmniPadMouse ? window.OmniPadMouse.create() : null;
  let mouseTimer = null;
  function mouseTick() {
    const busy = document.documentElement.classList.contains('game-running');
    const cmd = padMouse.step(window.OmniPadMouse.read(navigator, window.OmniPadFilter), performance.now(), !busy && !document.hasFocus());
    if (cmd && cmd.kb && !A().S.console) { delete cmd.kb; cmd.k = 'f'; }   // au bureau : Y reste le plein écran de la vidéo
    if (cmd) A().call('mediaMouse', cmd);
  }
  function plainWindow(on) {
    plainOn = on;
    clearInterval(mouseTimer);
    mouseTimer = null;
    if (on && padMouse) { padMouse.reset(); mouseTimer = setInterval(mouseTick, 16); }
  }

  // ---------- ranger ses plateformes (1.3.8) ----------
  // L'ordre gardé contient aussi les plateformes masquées (à la fin) : elles retrouvent leur place si on les remet.
  async function saveOrder(ids) {
    take(await A().call('mediaSave', { order: ids.concat(st.sites.filter(s => s.hidden).map(s => s.id)) }));
  }
  async function place(id, to) {   // « to » : la nouvelle place dans la liste affichée
    const ids = visible().map(s => s.id);
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || to === from) return false;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    await saveOrder(ids);
    redraw();
    return true;
  }
  function rank() {
    const { h, clear, openModal } = A();
    const box = h('div', { class: 'media-rank' });
    const paint = focus => {
      clear(box);
      const list = visible();
      list.forEach((s, i) => {
        const step = async (dir, key) => { if (await place(s.id, i + dir)) paint('rank-' + key + '-' + s.id); };
        box.appendChild(h('div', { class: 'media-rank-row', style: '--mc:' + s.color },
          logo(s, 'media-rank-logo'),
          h('span', { class: 'media-rank-name', 'data-notr': s.custom ? '' : null }, s.name),
          h('button', { type: 'button', class: 'btn small', id: 'rank-up-' + s.id, 'aria-label': 'Monter', title: 'Monter', 'aria-disabled': i ? null : 'true', onclick: () => step(-1, 'up') }, '▲'),
          h('button', { type: 'button', class: 'btn small', id: 'rank-down-' + s.id, 'aria-label': 'Descendre', title: 'Descendre', 'aria-disabled': i < list.length - 1 ? null : 'true', onclick: () => step(1, 'down') }, '▼'),
          h('button', { type: 'button', class: 'btn small media-rank-home' + (s.home ? ' primary' : ''), id: 'rank-home-' + s.id, 'aria-pressed': s.home ? 'true' : 'false',
            onclick: async () => { take(await A().call('mediaSite', s.id, { home: !s.home })); redraw(); paint('rank-home-' + s.id); } }, s.home ? '✓ Sur l\'accueil' : 'Pas sur l\'accueil')));
      });
      const el = focus && box.querySelector('#' + focus);
      if (el) el.focus();
    };
    paint();
    const win = openModal({
      title: 'Ranger mes plateformes',
      body: h('div', { class: 'media-form' },
        h('p', { class: 'status-line' }, '▲ et ▼ changent l\'ordre. « Sur l\'accueil » choisit les vignettes du mode console ; « Tout voir » y reste toujours.'),
        box),
      buttons: [{ label: 'Terminé', primary: true }]
    });
    const first = win.modal.querySelector('.media-rank button:not([aria-disabled])');
    if (first) first.focus();
  }
  // Bureau : on attrape une vignette et on la lâche à sa nouvelle place.
  let dragged = '';
  const dragging = site => ({
    draggable: 'true',
    ondragstart: e => { dragged = site.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', site.id); },
    ondragend: () => { dragged = ''; document.querySelectorAll('.media-tile.drop').forEach(t => t.classList.remove('drop')); },
    ondragover: e => { if (!dragged || dragged === site.id) return; e.preventDefault(); e.currentTarget.classList.add('drop'); },
    ondragleave: e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('drop'); },
    ondrop: e => {
      if (!dragged || dragged === site.id) return;
      e.preventDefault();
      const id = dragged;
      dragged = '';
      place(id, visible().findIndex(s => s.id === site.id));
    }
  });

  // ---------- la page « Multimédia » ----------
  function tile(site) {
    const { h } = A();
    const b = opensWith(site), off = site.hidden;
    return h('article', Object.assign({ class: 'media-tile' + (off ? ' off' : site.fav ? ' fav' : ''), style: '--mc:' + site.color, 'data-site': site.id }, off ? {} : dragging(site)),
      h('button', { type: 'button', class: 'media-open', id: 'media-open-' + site.id, 'data-media': site.id, onclick: () => open(site.id) },
        logo(site, 'media-logo'),
        h('span', { class: 'media-name display', 'data-notr': site.custom ? '' : null }, site.name),
        h('span', { class: 'media-sub' }, b ? [h('span', { 'data-notr': '' }, b.name + ' · '), padWords(site)] : 'Aucun navigateur')),
      h('div', { class: 'media-acts' },
        off ? h('button', { type: 'button', class: 'media-act', id: 'media-show-' + site.id, onclick: () => unmask(site) }, 'Réafficher') : [
          h('button', { type: 'button', class: 'media-act', id: 'media-fav-' + site.id, 'aria-pressed': site.fav ? 'true' : 'false', title: 'Favori', 'aria-label': 'Favori', onclick: async () => { take(await A().call('mediaSite', site.id, { fav: !site.fav })); redraw(); const n = document.getElementById('media-fav-' + site.id); if (n) n.focus(); } }, A().icon('star', 18)),
          h('button', { type: 'button', class: 'media-act', id: 'media-login-' + site.id, onclick: () => open(site.id, true) }, 'Se connecter')],
        h('button', { type: 'button', class: 'media-act', id: 'media-set-' + site.id, onclick: () => siteSettings(site.id) }, 'Réglages')));
  }

  function notices() {
    const { h } = A();
    const out = [];
    if (!st.browsers.length) {
      out.push(h('div', { class: 'media-note warn', id: 'media-nobrowser' }, h('b', null, 'Aucun navigateur trouvé.'), h('span', null, 'Installe-en un pour ouvrir les plateformes.')));
    }
    if (st.installable.length && (!st.browsers.some(b => b.pilot && b.drm))) {
      out.push(h('div', { class: 'media-note' }, h('span', null, 'Navigateurs conseillés :'), st.installable.map(b => h('button', {
        type: 'button', class: 'btn small', id: 'media-install-' + b.id,
        onclick: async e => { e.target.disabled = true; A().toast('Installation de ' + b.name + '… cela peut prendre quelques minutes.'); take(await A().call('mediaInstall', b.id)); await load(true); redraw(); }
      }, 'Installer ' + b.name))));
    }
    for (const b of st.browsers.filter(x => x.flatpak && x.pilot && x.pad === false)) {
      out.push(h('div', { class: 'media-note warn' }, h('span', null, b.name + ' (Flatpak) n\'a pas encore le droit de voir les manettes.'),
        h('button', { type: 'button', class: 'btn small', id: 'media-pad-' + b.id, onclick: async () => { take(await A().call('mediaAllowPad', b.id)); await load(true); redraw(); } }, 'Autoriser la manette')));
    }
    const chosen = browserOf({});
    if (chosen && !chosen.drm) out.push(h('div', { class: 'media-note' }, h('span', null, 'Avec ' + chosen.name + ', certaines vidéos protégées peuvent refuser de se lancer.')));
    if (visible().some(s => (opensWith(s) || {}).id === 'firefox') || (chosen && chosen.id === 'firefox')) out.push(h('div', { class: 'media-note', id: 'media-firefox-terms' }, h('span', null, 'À la première ouverture, Firefox peut afficher ses conditions d\'utilisation : lis-les, puis clique sur « Continuer ».')));
    return out;
  }

  function padHelp() {
    const { h } = A();
    const rows = [['Croix / stick gauche', 'Choisir un bouton de la page ; au bout d\'une rangée, elle avance'], ['A', 'Valider'], ['B', 'Retour (ou quitter le plein écran)'], ['X', 'Lecture / pause'],
      ['Y', 'Clavier à l\'écran'], ['LB / RB', 'Reculer / avancer'], ['LT / RT', 'Volume de la vidéo (ou faire défiler)'], ['Stick droit', 'Faire défiler'], ['Pavé tactile (PS5, Windows)', 'Déplacer le curseur ; appuyer pour cliquer'],
      ['Start', 'Plein écran de la vidéo'], ['Select', 'Mode souris (et retour au mode boutons)'], ['Select (maintenu)', 'Revenir à Omni sans fermer la page'], ['Select + Start (maintenus)', 'Fermer la page et revenir à Omni'], ['Échap (maintenu, au clavier)', 'Fermer la page et revenir à Omni'], ['Fenêtre ordinaire', 'Stick gauche : souris ; A : clic ; B : retour ; X : lecture / pause ; Start : plein écran ; croix : flèches ; Y : clavier à l\'écran (mode console)']];
    return h('details', { class: 'more media-help', id: 'media-help' }, h('summary', null, 'Les boutons de la manette dans la page'),
      h('div', { class: 'more-body' }, h('dl', { class: 'media-keys' }, rows.map(([k, v]) => [h('dt', null, k), h('dd', null, v)]))));
  }

  function testResult() {
    const { h } = A();
    const seen = testSeen || (st && st.test);
    if (!seen) return null;
    return h('p', { class: 'status-line', id: 'media-test-result' }, seen.length
      ? 'Dernier essai : Omni a reçu ' + seen.length + ' bouton' + (seen.length > 1 ? 's' : '') + ' (' + seen.join(', ') + ').'
      : 'Dernier essai : Omni n\'a reçu aucun bouton. Vérifie la manette, et ferme Steam s\'il est ouvert.');
  }

  // 1.4.5 : la grande carte « Lecture » (mangas, webtoons), en tête de la page au bureau.
  let readings = null;
  const CLOTH = ['#2c4a7c', '#7a3d1d', '#0f5a57'];
  function readingCard() {
    const { h, showView, call, icon } = A();
    const d = readings;
    const books = (d && d.books) || [];
    const counts = (d && d.counts) || {};
    const lines = [counts.reading ? counts.reading + ' en cours' : '', counts.todo ? counts.todo + ' à lire' : '', counts.done ? counts.done + (counts.done > 1 ? ' terminées' : ' terminée') : ''].filter(Boolean);
    const last = d && d.last;
    const go = () => { showView('lecture'); if (last) call('lectureOpen', last.id); };
    return h('article', { class: 'media-reading', id: 'media-reading' },
      h('div', { class: 'mrd-top' },
        h('h2', { class: 'display' }, 'Lecture'),
        h('p', { class: 'mrd-sub' }, 'Tes scans, reprise à la page exacte.'),
        h('div', { class: 'mrd-books' },
          books.map((b, i) => h('span', { class: 'mrd-book', style: 'background:' + CLOTH[i % CLOTH.length], title: b.title },
            b.cover ? h('img', { src: b.cover, alt: '' }) : h('span', { 'data-notr': '' }, b.title))),
          lines.length ? h('ul', { class: 'mrd-counts' }, lines.map(t => h('li', null, t))) : null,
          d && !d.total ? h('p', { class: 'mrd-empty' }, 'Ajoute un site, ouvre un chapitre : il s\'enregistre tout seul.') : null)),
      h('div', { class: 'mrd-acts' },
        last ? h('button', { type: 'button', class: 'btn primary mrd-go', id: 'media-read-go', onclick: go },
          h('span', null, 'Reprendre : '), h('span', { class: 'mrd-title', 'data-notr': '' }, last.title), last.chapter ? h('span', { class: 'mrd-chap' }, last.chapter) : null) : null,
        h('button', { type: 'button', class: 'btn' + (last ? '' : ' primary'), id: 'media-read-open', onclick: () => showView('lecture') }, icon('book', 18), 'Ouvrir')));
  }

  // ---------- mode console (1.4.5, maquette « ConsoleMultimedia ») : bandeau « Lecture », plateformes en grand, petits boutons en bas ----------
  function readingBanner() {
    const { h, showView, call, icon } = A();
    const last = readings && readings.last;
    const go = () => { showView('lecture'); if (last) call('lectureOpen', last.id); };
    return h('article', { class: 'media-tvread', id: 'media-reading' },
      h('span', { class: 'mtv-cover', 'aria-hidden': 'true' }, last && last.cover ? h('img', { src: last.cover, alt: '' }) : icon('book', 46)),
      h('div', { class: 'mtv-text' },
        h('span', { class: 'mtv-kicker' }, 'Lecture'),
        last ? h('h2', { class: 'display', 'data-notr': '' }, last.title) : h('h2', { class: 'display' }, 'Tes mangas et webtoons'),
        h('p', null, last ? (last.detail || last.chapter) : 'Ajoute un site, ouvre un chapitre : il s\'enregistre tout seul.')),
      h('div', { class: 'mtv-acts' },
        last ? h('button', { type: 'button', class: 'mtv-btn primary', id: 'media-read-go', onclick: go }, 'Reprendre') : null,
        h('button', { type: 'button', class: 'mtv-btn' + (last ? '' : ' primary'), id: 'media-read-open', onclick: () => showView('lecture') }, 'Mes lectures')));
  }

  // Un réglage de confort dans sa fenêtre : on la redessine après chaque choix, et la sélection reste sur le bouton choisi.
  function comfortWindow(title, make) {
    const { h, clear, openModal } = A();
    const body = h('div', { class: 'media-form media-comfort-win' });
    const fill = () => {
      const keep = document.activeElement && body.contains(document.activeElement) ? document.activeElement.id : '';
      clear(body);
      for (const n of [].concat(make(fill))) if (n) body.appendChild(n);
      if (keep) { const el = document.getElementById(keep); if (el) el.focus({ preventScroll: true }); }
    };
    fill();
    openModal({ title, body, buttons: [{ label: 'Fermer', primary: true }] });
  }
  const blockerNote = () => A().h('p', { class: 'status-line' }, 'Avec Chrome ou Edge, il agit dans les pages où la manette est activée. Certains services (YouTube, Spotify gratuit, offres avec publicité) interdisent les bloqueurs : si une vidéo refuse de se lancer, choisis « Aucun » puis rouvre la page.');

  function comfortButtons() {
    const { h, icon } = A();
    const chip = (id, ico, label, run) => h('button', { type: 'button', class: 'mtv-chip', id, onclick: run }, ico ? icon(ico, 26) : null, h('span', null, label));
    const minutes = st.timer.minutes;
    return [
      chip('media-player-open', 'play', 'Mini lecteur', () => comfortWindow('Mini lecteur', () => [h('p', { class: 'status-line' }, 'Commande la musique ou la vidéo en cours, même pendant un jeu.'), miniPlayer()])),
      chip('media-timer-open', 'timer', minutes ? 'Minuteur : ' + minutes + ' min' : 'Minuteur : aucun', () => comfortWindow('Minuteur de sommeil', again => timerControl('', again))),
      chip('media-blocker-open', 'shield', 'Antipub', () => comfortWindow('Antipub', again => [blockerControl('', again), blockerNote()]))
    ];
  }

  // ---------- 2.0.1 (demandé) : « Mes fichiers », la musique et les vidéos de la personne, lues dans Omni (renderer/player.js) ----------
  // 2.0.3 (demandé, maquette validée) : deux onglets (Musique, Vidéos), une ligne par fichier, et le choix « mini lecteur ou plein écran ».
  let files = null, fileTab = 'audio';
  const gotFiles = items => { files = items; window.OmniPlayer.library(items); };
  async function loadFiles() {
    try { const r = await A().call('filesList'); if (r && r.ok) gotFiles(r.items); } catch (e) { files = files || []; }
  }
  async function addFiles(kind) {
    const r = await A().call('filesAdd', kind);
    if (!r || !r.ok) return;
    gotFiles(r.items);
    A().toast(r.added > 1 ? r.added + ' fichiers ajoutés.' : r.added ? '1 fichier ajouté.' : 'Aucune musique ni vidéo nouvelle à ajouter.');
    redraw();
  }
  function play(item) {
    window.OmniPlayer.choose((files || []).filter(x => !x.missing), item, async () => {
      await loadFiles();
      redraw();
      const back = document.getElementById('mf-' + item.id);
      if (back) back.focus({ preventScroll: true });
    });
  }
  // Les durées pas encore connues sont lues une par une (l'en-tête du fichier seulement), puis retenues.
  let probing = false;
  async function probeLengths() {
    if (probing) return;
    probing = true;
    const probe = document.createElement('audio');
    probe.preload = 'metadata';
    const length = id => new Promise(resolve => {
      const done = v => { probe.onloadedmetadata = probe.onerror = null; clearTimeout(timer); resolve(v); };
      const timer = setTimeout(() => done(0), 4000);
      probe.onloadedmetadata = () => done(Number.isFinite(probe.duration) ? probe.duration : 0);
      probe.onerror = () => done(0);
      probe.src = 'omni-media://file/' + id;
    });
    for (const el of Array.from(document.querySelectorAll('.mf .mf-len[data-probe]')).slice(0, 300)) {
      if (!el.isConnected) break;
      const id = el.dataset.probe;
      el.removeAttribute('data-probe');
      const seconds = await length(id);
      if (!seconds) continue;
      const item = (files || []).find(x => x.id === id);
      if (item) item.duration = Math.round(seconds);
      el.textContent = window.OmniPlayer.fmt(seconds);
      A().call('filesDuration', id, seconds);
    }
    probe.removeAttribute('src');
    probe.load();
    probing = false;
  }
  function fileRow(item) {
    const { h, call, toast } = A();
    const note = item.missing ? 'Introuvable' : item.pos > 5 ? 'Reprise à ' + window.OmniPlayer.fmt(item.pos) : '';
    return h('div', { class: 'mf-item' + (item.missing ? ' missing' : '') },
      h('button', { type: 'button', class: 'mf-play', id: 'mf-' + item.id, disabled: item.missing, onclick: () => play(item) },
        h('span', { class: 'mf-ico', 'aria-hidden': 'true' }, A().icon('play', 18)),
        h('span', { class: 'mf-text' }, h('span', { class: 'mf-name', 'data-notr': '' }, item.name), note ? h('span', { class: 'mf-info' }, note) : null),
        h('span', { class: 'mf-dir', 'data-notr': '' }, item.folder),
        h('span', { class: 'mf-len', 'data-notr': '', 'data-probe': item.duration || item.missing ? null : item.id }, item.duration ? window.OmniPlayer.fmt(item.duration) : '')),
      h('button', { type: 'button', class: 'mf-del', 'aria-label': 'Retirer de la liste', title: 'Retirer de la liste (le fichier reste sur le disque)', onclick: async () => {
        const r = await call('filesRemove', item.id);
        if (r && r.items) gotFiles(r.items);
        toast('Retiré de la liste. Le fichier reste sur le disque.');
        redraw();
      } }, A().icon('close', 16)));
  }
  function filesSection() {
    const { h, call, toast } = A();
    const list = files || [];
    const count = kind => list.filter(x => x.kind === kind).length;
    if (!count(fileTab) && count(fileTab === 'audio' ? 'video' : 'audio')) fileTab = fileTab === 'audio' ? 'video' : 'audio';
    const tab = (kind, label) => h('button', { type: 'button', class: 'mf-tab', id: 'mf-tab-' + kind, 'aria-pressed': fileTab === kind ? 'true' : 'false',
      onclick: () => { fileTab = kind; redraw(); } }, label);
    const head = h('div', { class: 'mf-head' }, h('h2', { class: 'display' }, 'Mes fichiers'),
      h('button', { type: 'button', class: 'btn', id: 'mf-add', onclick: () => addFiles('files') }, 'Ajouter des fichiers'),
      h('button', { type: 'button', class: 'btn', id: 'mf-folder', onclick: () => addFiles('folder') }, 'Ajouter un dossier'),
      list.some(x => x.missing) ? h('button', { type: 'button', class: 'btn', id: 'mf-clean', onclick: async () => {
        const r = await call('filesClean');
        if (r && r.items) { gotFiles(r.items); toast(r.removed > 1 ? r.removed + ' fichiers introuvables retirés.' : '1 fichier introuvable retiré.'); }
        redraw();
      } }, 'Retirer les introuvables') : null);
    const shown = list.filter(x => x.kind === fileTab);
    const body = !list.length ? h('p', { class: 'status-line' }, 'Ta musique et tes vidéos (MP3, MP4 et autres), lues directement dans Omni. La fenêtre pour les choisir demande la souris ou le clavier.')
      : h('div', { class: 'mf-list' }, shown.slice(0, 300).map(fileRow));
    const tabs = list.length ? h('div', { class: 'mf-tabs' }, tab('audio', 'Musique · ' + count('audio')), tab('video', 'Vidéos · ' + count('video'))) : null;
    if (list.length) setTimeout(() => { probeLengths().catch(() => { probing = false; }); }, 0);
    return h('section', { class: 'mf', id: 'media-files', 'aria-label': 'Mes fichiers' }, head, tabs, body);
  }

  function build(box, onLeave) {
    const { h, clear } = A();
    const paint = () => {
      if (!box.isConnected) return;
      const keep = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : '';
      const helpOpen = !!box.querySelector('#media-help[open]');
      clear(box);
      players = players.filter(p => p.el.isConnected);
      if (!st) { box.appendChild(h('p', { class: 'status-line' }, 'Recherche des navigateurs…')); return; }
      for (const n of notices()) box.appendChild(n);
      const last = st.last && siteById(st.last), off = masked();
      if (!off.length) showOff = false;
      const tv = !desk();
      const resume = last && !last.hidden ? h('button', { type: 'button', class: 'btn primary', id: 'media-resume', onclick: () => open(last.id) }, (st.piloted && st.open === last.id ? 'Revenir à ' : 'Reprendre ') + last.name) : null;
      const tools = () => [
        h('button', { type: 'button', class: 'btn', id: 'media-test', onclick: test }, 'Tester la manette'),
        h('button', { type: 'button', class: 'btn', id: 'media-add', onclick: addSite }, 'Ajouter un site'),
        h('button', { type: 'button', class: 'btn', id: 'media-setup', onclick: setup }, 'Choisir les plateformes'),
        h('button', { type: 'button', class: 'btn', id: 'media-rank', onclick: rank }, 'Ranger'),
        off.length ? h('button', { type: 'button', class: 'btn', id: 'media-off-toggle', 'aria-expanded': showOff ? 'true' : 'false', onclick: toggleMasked }, showOff ? 'Ne plus afficher les masquées' : 'Afficher les masquées (' + off.length + ')') : null];
      if (tv) box.appendChild(readingBanner());
      else box.appendChild(h('div', { class: 'media-bar' }, resume, ...tools()));
      if (window.OmniRadio) box.appendChild(window.OmniRadio.card(tv));   // 2.1.5 : la radio
      const result = testResult();
      if (result) box.appendChild(result);
      const list = visible();
      const reading = tv ? null : readingCard();
      box.appendChild(list.length || reading ? h('div', { class: 'media-grid' + (reading ? ' with-reading' : '') }, reading, list.map(tile)) : h('p', { class: 'status-line' }, 'Toutes les plateformes sont masquées : « Afficher les masquées » les retrouve.'));
      if (!list.length && reading) box.appendChild(h('p', { class: 'status-line' }, 'Toutes les plateformes sont masquées : « Afficher les masquées » les retrouve.'));
      if (showOff) {
        box.appendChild(h('section', { class: 'media-off', id: 'media-off', 'aria-label': 'Plateformes masquées' },
          h('div', { class: 'media-off-head' }, h('h2', { class: 'display' }, 'Plateformes masquées'),
            off.length > 1 ? h('button', { type: 'button', class: 'btn small', id: 'media-show-all', onclick: () => unmask() }, 'Tout réafficher') : null),
          h('div', { class: 'media-grid' }, off.map(tile))));
      }
      box.appendChild(filesSection());
      if (tv) box.appendChild(h('div', { class: 'mtv-row' }, ...comfortButtons()));
      if (tv) box.appendChild(h('div', { class: 'media-bar mtv-tools' }, resume, ...tools()));
      else box.appendChild(h('div', { class: 'media-comfort' },
        h('section', { class: 'panel set-card' }, h('h2', { class: 'display' }, 'Mini lecteur'), h('p', { class: 'status-line' }, 'Commande la musique ou la vidéo en cours, même pendant un jeu.'), miniPlayer()),
        h('section', { class: 'panel set-card' }, h('h2', { class: 'display' }, 'Minuteur de sommeil'), timerControl()),
        h('section', { class: 'panel set-card', id: 'media-adblock' }, h('h2', { class: 'display' }, 'Antipub'), blockerControl(), blockerNote())));
      const help = padHelp();
      if (helpOpen) help.open = true;
      box.appendChild(help);
      if (keep) { const el = document.getElementById(keep); if (el) el.focus({ preventScroll: true }); }
    };
    paintPage = paint;
    onLeave(() => { paintPage = null; showOff = false; });
    paint();
    A().call('lectureLatest').then(r => { if (r && r.ok) { readings = r; if (box.isConnected) paint(); } });
    loadFiles().then(() => { if (box.isConnected) paint(); });
    load().then(() => { paint(); if (st && !st.setup && box.isConnected && !document.querySelector('#modal-root .modal')) setup(); });
  }

  // ---------- la rangée de l'accueil (mode console) ----------
  // Les mêmes vignettes que les jeux (demandé) : carrées, celle qui est choisie grandit et les suivantes se décalent ; son nom est écrit en tête de rangée.
  function paintRow(row) {
    const { h, clear, showView, icon } = A();
    const keep = document.activeElement && row.contains(document.activeElement) ? document.activeElement.id : '';
    const old = row.querySelector('.m-ribbon');
    const scroll = old ? old.scrollLeft : 0;
    clear(row);
    const list = st && st.setup ? visible().filter(s => s.home !== false) : [];   // 1.3.8 : celles choisies pour l'accueil
    const count = st && st.setup ? (list.length > 1 ? list.length + ' plateformes' : list.length + ' plateforme') : '';
    const cur = h('span', { class: 'cnt', id: 'mr-cur' }, count);
    row.appendChild(h('div', { class: 'r-head' }, h('span', { class: 'lab' }, 'Multimédia'), cur));
    const ribbon = h('div', { class: 'm-ribbon' });
    row.appendChild(ribbon);
    // Une vignette : la choisir écrit son nom en tête et la garde bien visible (la rangée défile seule s'il y a beaucoup de plateformes).
    const add = (id, name, custom, cover, onclick, extra) => {
      const b = h('button', Object.assign({ type: 'button', class: 'm-tile mr-item', id, 'aria-label': name, title: name, onclick }, extra || {}), cover);
      b.addEventListener('focus', () => {
        cur.textContent = name;
        if (custom) cur.setAttribute('data-notr', ''); else cur.removeAttribute('data-notr');
        const w = b.offsetWidth * 1.7, pad = 72;
        if (b.offsetLeft - pad < ribbon.scrollLeft) ribbon.scrollLeft = Math.max(0, b.offsetLeft - pad);
        else if (b.offsetLeft + w + pad > ribbon.scrollLeft + ribbon.clientWidth) ribbon.scrollLeft = b.offsetLeft + w + pad - ribbon.clientWidth;
      });
      b.addEventListener('blur', () => { cur.textContent = count; cur.removeAttribute('data-notr'); });
      ribbon.appendChild(b);
      return b;
    };
    if (st && !st.setup) {
      add('mr-setup', 'Choisir mes plateformes', false, h('span', { class: 'm-cover plain' }, h('span', { class: 'm-txt' }, 'Choisir')), () => showView('media'));
    } else if (st) {
      const last = !st.ranked && st.last && list.find(s => s.id === st.last);   // un ordre choisi ne bouge plus
      for (const s of (last ? [last].concat(list.filter(x => x !== last)) : list)) {
        const cover = logo(s, 'm-cover') || h('span', { class: 'm-cover' }, h('span', { class: 'm-txt', 'data-notr': s.custom ? '' : null }, s.name));
        add('mr-' + s.id, s.name, s.custom, cover, () => open(s.id), { 'data-media': s.id, style: '--mc:' + s.color });
      }
      add('mr-all', 'Tout voir', false, h('span', { class: 'm-cover plain' }, icon('grid', 26), h('span', { class: 'm-txt small' }, 'Tout voir')), () => showView('media'), { class: 'm-tile mr-item mr-all' });
    }
    ribbon.scrollLeft = scroll;
    if (keep) { const el = document.getElementById(keep); if (el) el.focus({ preventScroll: true }); }
  }
  function row() {
    const el = A().h('section', { class: 'media-strip', id: 'media-row', 'aria-label': 'Multimédia' });
    paintRow(el);
    load().then(() => { if (el.isConnected) paintRow(el); });
    return el;
  }

  // ---------- Options ----------
  function paintOptions(card) {
    const { h, clear, setRow } = A();
    const keep = document.activeElement && card.contains(document.activeElement) ? document.activeElement.id : '';
    clear(card);
    card.appendChild(h('h2', { class: 'display' }, 'Multimédia'));
    if (!st) { card.appendChild(h('p', { class: 'status-line' }, 'Recherche des navigateurs…')); return; }
    if (!st.browsers.length) {
      card.appendChild(h('p', { class: 'status-line warn' }, 'Aucun navigateur trouvé sur cet ordinateur.'));
    } else {
      card.appendChild(setRow('Navigateur général', 'Utilisé par toutes les plateformes qui n\'ont pas leur propre choix.',
        browserSelect('media-opt-browser', st.browser, 'Choix automatique', async v => { take(await A().call('mediaSave', { browser: v })); redraw(); })));
      for (const s of st.sites.filter(x => !x.hidden)) {
        card.appendChild(setRow(s.name, padOption(s),
          browserSelect('media-opt-' + s.id, s.browser, 'Comme le réglage général', async v => { take(await A().call('mediaSite', s.id, { browser: v })); redraw(); })));
      }
    }
    card.appendChild(setRow('Antipub', 'Ajouté tout seul aux pages Multimédia.', blockerControl('mao-')));
    card.appendChild(h('div', { class: 'row media-row-btns' },
      h('button', { type: 'button', class: 'btn', id: 'media-opt-setup', onclick: setup }, 'Choisir les plateformes'),
      h('button', { type: 'button', class: 'btn', id: 'media-opt-rank', onclick: rank }, 'Ranger'),
      h('button', { type: 'button', class: 'btn', id: 'media-opt-page', onclick: () => A().showView('media') }, 'Ouvrir la page Multimédia')));
    card.appendChild(h('p', { class: 'status-line' }, qualityNote()));
    if (keep) { const el = document.getElementById(keep); if (el) el.focus({ preventScroll: true }); }
  }
  function optionsCard() {
    const card = A().h('section', { class: 'panel set-card media-options', id: 'panel-media' });
    paintOptions(card);
    load().then(() => paintOptions(card));
    return card;
  }

  // ---------- 1.3.13 (retour d'essai) : la manette après « Select » maintenu, en mode bureau ----------
  // Omni garde la manette (core/padhold.js), mais son bureau ne se parcourt pas à la manette : un bandeau propose A (revenir à la page)
  // et B (la fermer), avec les mêmes boutons à la souris. En mode console, rien à ajouter : tout se pilote déjà.
  let hold = null;   // { bar, timer, prev }
  const desk = () => !document.documentElement.classList.contains('console');
  function holdButtons() {   // A et B, lus par le navigateur ou par Omni (PS5)
    const read = window.OmniPadMouse ? window.OmniPadMouse.read(navigator, window.OmniPadFilter).b : [];
    const fed = [...relayPads.values()];
    return [0, 1].map(i => !!read[i] || fed.some(x => x.b && x.b[i]));
  }
  function dropHold() {
    if (!hold) return;
    clearInterval(hold.timer);
    hold.bar.remove();
    hold = null;
  }
  function holdBar(name) {
    dropHold();
    const { h, icon } = A();
    const back = () => { dropHold(); A().call('mediaShow'); };
    const stop = () => { dropHold(); A().call('mediaClose'); };
    const bar = h('div', { id: 'media-hold', role: 'status' }, icon('monitor', 20),
      h('span', { class: 'nm', 'data-notr': '' }, name),
      h('span', { class: 'tx' }, 'reste ouvert. Manette : A pour y revenir, B pour le fermer.'),
      h('button', { type: 'button', class: 'btn small primary', id: 'media-hold-back', onclick: back }, 'Revenir à la page'),
      h('button', { type: 'button', class: 'btn small', id: 'media-hold-stop', onclick: stop }, 'Fermer la page'));
    document.body.appendChild(bar);
    const tick = () => {
      if (!hold) return;
      if (!desk()) { dropHold(); return; }
      const now = holdButtons(), before = hold.prev;
      hold.prev = now;
      if (now[0] && !before[0]) back();
      else if (now[1] && !before[1]) stop();
    };
    hold = { bar, prev: holdButtons(), timer: setInterval(tick, 40) };   // un bouton déjà enfoncé ne compte pas
  }

  // 2.0 (demandé) : Linux, le système refuse la souris à la manette. Omni propose de l'autoriser : le mot de passe est demandé par le système.
  async function noMouse() {
    let can = false;
    try { can = !!(await window.api.mediaMouseCan()).can; } catch (e) { can = false; }
    const { h, openModal, toast } = A();
    if (!can || document.querySelector('#modal-root .modal')) {
      toast('La manette ne peut pas servir de souris ici : le système ne l\'autorise pas. Installer Steam ajoute ce droit ; redémarre ensuite le PC.', true);
      return;
    }
    openModal({
      title: 'La manette en souris',
      body: h('p', { style: 'margin:0;line-height:1.6;color:var(--text2)' }, 'Le système n\'autorise pas encore la manette à déplacer la souris. Omni peut l\'autoriser jusqu\'au redémarrage du PC. Le système demande ton mot de passe : Omni ne le voit pas.'),
      buttons: [
        { id: 'btn-mouse-later', label: 'Plus tard' },
        { id: 'btn-mouse-allow', label: 'Autoriser la manette', primary: true, onClick: async () => {
          let r;
          try { r = await window.api.mediaMouseAllow(); } catch (e) { r = { ok: false, message: 'La manette n\'a pas pu être autorisée (détails dans journal.txt).' }; }
          toast(r.message, !r.ok);
        } }
      ]
    });
    const b = document.getElementById('btn-mouse-allow');
    if (b) b.focus();
  }

  // ---------- ce qui vient du programme ----------
  if (window.api && window.api.onMedia) window.api.onMedia(async ev => {
    if (!ev || !window.LudoApp) return;
    if (ev.type === 'playing') { paintNowBar(ev.now || null); return; }
    if (ev.type === 'pilot') { relayOn = !!ev.on; relayKey = ''; return; }
    if (ev.type === 'plain') { plainWindow(!!ev.on); return; }
    if (ev.type === 'hold') { dropHold(); return; }   // 1.3.13 : la manette n'est plus retenue
    if (ev.type === 'nomouse') { noMouse(); return; }
    if (ev.type === 'mine') return;
    if (ev.type === 'skipped') { A().toast('Certains caractères n\'ont pas pu être tapés : le clavier de ce PC ne les a pas. Vérifie le champ.', true); return; }
    const { toast } = A();
    if (ev.type === 'home' && ev.keyboard) { if (window.OmniKeyboard) window.OmniKeyboard.forWindow(ev.name || ''); }   // 1.4.12 : Y
    else if (ev.type === 'home' && desk()) holdBar(ev.name || '');   // 1.3.13 : en bureau, le bandeau dit quoi faire à la manette
    else if (ev.type === 'home') toast(ev.plain ? ev.name + ' reste ouvert : sa vignette t\'y ramène.' : ev.name + ' reste ouvert : sa vignette ou le mini lecteur t\'y ramènent.');
    else if (ev.type === 'adblock') toast('Antipub ' + ev.name + ' prêt : il sera ajouté aux pages.');
    else if (ev.type === 'check') {
      if (ev.popups === 'nofox') toast('Vérification Cloudflare : fais-la dans la fenêtre qui s\'ouvre. Omni retient ce site ; installe Firefox pour bloquer ses publicités surgissantes.');
      else if (st && st.padMouse) toast('Vérification Cloudflare : fais-la dans la fenêtre qui s\'ouvre (manette : stick gauche pour le curseur, A pour cliquer). Omni retient ce site et l\'ouvrira désormais ainsi.');
      else toast('Vérification Cloudflare : fais-la à la souris dans la fenêtre qui s\'ouvre (sans la manette). Omni retient ce site et l\'ouvrira désormais ainsi.');
    }
    else if (ev.type === 'login') toast('Connexion demandée par ' + ev.name + ' : connecte-toi au clavier et à la souris, ou à la manette (Y : clavier à l\'écran, en mode console), puis ferme la fenêtre et rouvre ' + ev.name + '.');
    else if (ev.type === 'screen') toast('Ton bureau a choisi l\'écran lui-même. Pour changer la page d\'écran : touche Windows + Maj + flèche gauche ou droite.', true);   // 1.3.12
    else if (ev.type === 'test') testSeen = Array.isArray(ev.buttons) ? ev.buttons : [];
    else if (ev.type === 'timer') toast('Minuteur terminé : la lecture est arrêtée.');
    await load();
    redraw();
  });

  window.OmniMedia = { build, row, optionsCard, miniPlayer, open, load, logo, state: () => st };
})();
