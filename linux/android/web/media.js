'use strict';
// Omni pour Android : Multimédia. De grandes cartes avec la vraie icône des applications du téléphone, qu'on range et masque ;
// les sites s'ouvrent sans publicité dans le navigateur choisi : Firefox avec uBlock Origin (comme sur PC, par défaut) ou Brave
// (bloqueur intégré), avec tes blocages en plus. Une application ne peut pas écrire ces réglages dans un autre navigateur :
// Omni prépare les lignes à coller.
window.OmniMedia = function (app) {
  const U = window.OmniUI, P = U.P, N = U.N, h = U.h, S = app.S;
  const play = id => 'https://play.google.com/store/apps/details?id=' + id;
  const BROWSERS = {
    firefox: { name: 'Firefox', pkg: 'org.mozilla.firefox' },
    brave: { name: 'Brave', pkg: 'com.brave.browser' },
    phone: { name: 'Navigateur du téléphone', pkg: '' }
  };
  const DNS = 'dns.adguard-dns.com';
  const PLATFORMS = [
    { id: 'netflix', name: 'Netflix', pkg: 'com.netflix.mediaclient', url: 'https://www.netflix.com/browse', color: '#7E1F27' },
    { id: 'prime', name: 'Prime Video', pkg: 'com.amazon.avod.thirdpartyclient', url: 'https://www.primevideo.com/', color: '#144664' },
    { id: 'disney', name: 'Disney+', pkg: 'com.disney.disneyplus', url: 'https://www.disneyplus.com/', color: '#1C325C' },
    { id: 'hbo', name: 'HBO Max', pkg: 'com.wbd.stream', url: 'https://www.hbomax.com/', color: '#3A2463' },
    { id: 'spotify', name: 'Spotify', pkg: 'com.spotify.music', url: 'https://open.spotify.com/', color: '#1D5B38' },
    { id: 'youtube', name: 'YouTube', pkg: 'com.google.android.youtube', url: 'https://www.youtube.com/', color: '#8A1C1C' }
  ];
  const ADDON = 'https://addons.mozilla.org/android/addon/ublock-origin/';
  let editing = false, showHidden = false, intro = true;

  const has = pkg => { try { return !!N.installed(pkg); } catch (e) { return false; } };
  const icons = new Map();
  function appIcon(pkg) {
    if (!icons.has(pkg)) { let data = ''; try { data = N.appIcon(pkg) || ''; } catch (e) { data = ''; } icons.set(pkg, data); }
    return icons.get(pkg);
  }
  const prefs = () => {
    S.prefs.media = Object.assign({ order: [], show: {}, open: {} }, S.prefs.media);
    return S.prefs.media;
  };
  const items = () => P.mediaList(PLATFORMS, S.lib && S.lib.media, S.prefs.sites, prefs());
  const chosen = () => (BROWSERS[prefs().browser] ? prefs().browser : 'firefox');
  const browser = () => BROWSERS[chosen()];

  // L'icône : celle de l'application installée ; sinon celle du site ; sinon la première lettre.
  function badge(item) {
    const el = h('span', { class: 'micon' }, h('b', { text: item.name.slice(0, 1).toUpperCase() }));
    const sources = [];
    const own = item.pkg ? appIcon(item.pkg) : '';
    if (own) sources.push(own);
    try {
      const origin = new URL(item.url).origin;
      if (origin.startsWith('https:')) sources.push(origin + '/apple-touch-icon.png', origin + '/favicon.ico');
    } catch (e) { /* adresse illisible */ }
    let i = 0;
    const img = h('img', { alt: '', decoding: 'async' });
    img.addEventListener('load', () => el.classList.add('has-img'));
    img.addEventListener('error', () => { if (++i < sources.length) img.src = sources[i]; else img.remove(); });
    if (sources.length) { img.src = sources[0]; el.append(img); }
    return el;
  }

  function openItem(item) {
    if (item.open === 'app') return N.openApp(item.pkg, item.url);
    const b = browser();
    if (!b.pkg) return N.openUrl(item.url);
    if (has(b.pkg)) return N.openIn(b.pkg, item.url);
    setup(item);   // le navigateur choisi manque : on explique, sans rien ouvrir avec des pubs par surprise
  }

  function move(key, step) {
    const list = items(), visible = list.filter(x => x.shown || showHidden);
    const i = visible.findIndex(x => x.key === key), other = visible[i + step];
    if (!other) return;
    const order = list.map(x => x.key);
    const a = order.indexOf(key), b = order.indexOf(other.key);
    [order[a], order[b]] = [order[b], order[a]];
    prefs().order = order;
    app.savePrefs();
    repaint(true);
  }

  let box = null;
  // Redessine les cartes ; « slide » : chacune glisse de son ancienne place vers la nouvelle.
  function repaint(slide) {
    if (!box || !box.isConnected) return;
    const old = new Map([...box.children].map(el => [el.dataset.key, el.getBoundingClientRect()]));
    fill();
    if (!slide || U.calm()) return;
    for (const el of box.children) {
      const was = old.get(el.dataset.key);
      if (!was) continue;
      const now = el.getBoundingClientRect();
      if (was.left !== now.left || was.top !== now.top) el.animate([{ transform: 'translate(' + (was.left - now.left) + 'px,' + (was.top - now.top) + 'px)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }
  function card(item, i) {
    const app2 = item.pkg && has(item.pkg);
    // « firefox » dans la liste veut dire « le site, dans le navigateur choisi »
    const shield = item.open === 'firefox' && browser().pkg;
    const sub = item.open !== 'firefox' ? (app2 ? 'Application' : 'Application ou site') : shield ? 'Sans pub · ' + browser().name : 'Site';
    const main = h('button', { type: 'button', class: 'mcard', style: '--mc:' + (item.color || U.colorOf(item.name)), onclick: () => { if (!editing) openItem(item); } },
      h('span', { class: 'glow', 'aria-hidden': 'true' }), badge(item),
      h('span', { class: 'mtext' }, h('b', { text: item.name }), h('small', null, shield ? U.icon('shield', 14) : null, sub)));
    const wrap = h('div', { class: 'mwrap' + (item.shown ? '' : ' off') + (editing ? ' editing' : ''), 'data-key': item.key }, main);
    if (intro && !U.calm()) wrap.style.animationDelay = Math.min(i, 10) * 55 + 'ms';
    else wrap.style.animation = 'none';
    if (editing) {
      wrap.append(h('div', { class: 'medit' },
        h('button', { type: 'button', class: 'mini', 'aria-label': 'Monter ' + item.name, onclick: () => move(item.key, -1) }, U.icon('left', 18)),
        h('button', { type: 'button', class: 'mini', 'aria-label': 'Descendre ' + item.name, onclick: () => move(item.key, 1) }, U.icon('next', 18)),
        h('button', { type: 'button', class: 'mini', 'aria-label': (item.shown ? 'Masquer ' : 'Montrer ') + item.name, onclick: () => { prefs().show[item.key] = !item.shown; app.savePrefs(); repaint(true); } }, U.icon(item.shown ? 'eye' : 'eyeoff', 18)),
        item.pkg ? h('button', { type: 'button', class: 'mini wide', onclick: () => { prefs().open[item.key] = item.open === 'app' ? 'firefox' : 'app'; app.savePrefs(); repaint(false); } }, item.open === 'app' ? 'Ouvre : appli' : 'Ouvre : site') : null,
        item.kind === 'phone' ? h('button', { type: 'button', class: 'mini', 'aria-label': 'Retirer ' + item.name, onclick: () => { S.prefs.sites = S.prefs.sites.filter(x => 'tel:' + x.url !== item.key); app.savePrefs(); repaint(true); } }, U.icon('close', 18)) : null));
    }
    return wrap;
  }
  function fill() {
    box.textContent = '';
    items().filter(x => x.shown || showHidden).forEach((item, i) => box.append(card(item, i)));
  }

  function view(page) {
    const hidden = items().filter(x => !x.shown).length;
    if (!hidden) showHidden = false;
    page.append(app.header('Multimédia', editing ? 'Range avec les flèches, masque avec l\'œil' : 'Touche une carte pour l\'ouvrir', { pc: true }));
    page.append(h('div', { class: 'chips' },
      h('button', { type: 'button', class: 'chip', id: 'arrange', 'aria-pressed': String(editing), onclick: () => { editing = !editing; if (!editing) showHidden = false; app.render(); } }, editing ? 'Terminé' : 'Ranger'),
      hidden ? h('button', { type: 'button', class: 'chip', id: 'show-hidden', 'aria-pressed': String(showHidden), onclick: () => { showHidden = !showHidden; app.render(); } }, 'Afficher les masquées (' + hidden + ')') : null,
      h('button', { type: 'button', class: 'chip', id: 'add-site', onclick: addSite }, 'Ajouter un site')));
    box = h('div', { class: 'media' });
    fill();
    const choice = U.select('Navigateur pour les sites', [['firefox', 'Firefox (conseillé)'], ['brave', 'Brave'], ['phone', 'Navigateur du téléphone']], chosen(), v => { prefs().browser = v; app.savePrefs(); app.render(); });
    const b = browser();
    const state = !b.pkg ? 'Sans antipub assuré : voir les conseils' : !has(b.pkg) ? b.name + ' est à installer' : chosen() === 'brave' ? 'Brave bloque déjà les pubs : ajoute tes blocages' : 'Firefox est là : vérifie qu\'uBlock Origin est ajouté';
    // 2.1.5 : la radio, avant les applications
    const radio = h('button', { type: 'button', class: 'antipub radio-card', id: 'open-radio', onclick: () => app.go('radio') },
      U.icon('cast', 26), h('span', null, h('b', { text: 'Radio' }), h('small', { text: 'En direct, même écran éteint' })), U.icon('next', 18));
    page.append(radio, h('div', { class: 'drops' }, choice), box, h('button', { type: 'button', class: 'antipub', id: 'antipub', onclick: () => setup(null) },
      U.icon('shield', 24), h('span', null, h('b', { text: 'Antipub' }), h('small', { text: state })), U.icon('next', 18)),
      h('p', { class: 'note', text: 'Les publicités à l\'intérieur des applications (YouTube, Spotify…) ne peuvent pas être bloquées : « Sans pub » ouvre le site dans le navigateur.' }));
    intro = false;
  }

  function addSite() {
    const name = h('input', { type: 'text', placeholder: 'Nom', maxlength: '40', 'aria-label': 'Nom du site' });
    const url = h('input', { type: 'url', placeholder: 'https://…', maxlength: '500', 'aria-label': 'Adresse du site' });
    U.openSheet([h('h3', { text: 'Ajouter un site' }), name, url,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => U.closeSheet() }, 'Annuler'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => {
          let u = url.value.trim();
          if (u && !/^[a-z]+:/i.test(u)) u = 'https://' + u;
          if (!name.value.trim() || !P.isHttps(u) || !/^https:\/\/[^/]+\.[^/]+/.test(u)) return U.toast('Donne un nom et une adresse de site (https).');
          S.prefs.sites = S.prefs.sites.filter(x => x.url !== u).concat({ name: name.value.trim(), url: u });
          app.savePrefs();
          U.closeSheet();
          app.render();
        } }, 'Ajouter'))
    ], { label: 'Ajouter un site' });
  }

  // ---------- l'antipub ----------
  // Tes blocages : ceux préparés pour toi (hors du code public) et ceux que tu ajoutes. Chaque lien donne des lignes pour uBlock.
  function blocks() {
    const removed = new Set(S.prefs.unblocked || []);
    const seen = new Set();
    return (window.OMNI_BLOCAGES || []).concat(S.prefs.blocks || []).map(P.blockFilters).filter(b => {
      if (!b || removed.has(b.host) || seen.has(b.host)) return false;
      seen.add(b.host);
      return true;
    });
  }
  const filterText = () => '! Omni : mes blocages\n' + blocks().flatMap(b => b.filters).join('\n') + '\n';

  function setup(item) {
    const which = chosen(), b = browser(), ready = !!b.pkg && has(b.pkg);
    const step = (n, title, text, button) => h('div', { class: 'step' }, h('i', { text: String(n) }), h('div', null, h('b', { text: title }), h('p', { text }), button));
    const install = () => (ready ? null : h('button', { type: 'button', class: 'btn primary', onclick: () => N.openUrl(play(b.pkg)) }, 'Installer ' + b.name));
    const copyBlocks = () => h('button', { type: 'button', class: 'btn', id: 'copy-blocks', onclick: () => { N.copy(filterText()); U.toast('Blocages copiés. Colle-les dans ' + b.name + '.'); } }, 'Copier mes blocages');
    // pour tout le téléphone, quel que soit le navigateur
    const dns = n => step(n, 'En plus, pour tout le téléphone (au choix)', 'Réglages Android > Réseau > « DNS privé » > nom d\'hôte : ' + DNS + '. Beaucoup de pubs disparaissent partout, pas celles de l\'appli YouTube. Les noms des sites visités passent alors par AdGuard.',
      h('button', { type: 'button', class: 'btn', id: 'copy-dns', onclick: () => { N.copy(DNS); U.toast('Adresse copiée.'); } }, 'Copier l\'adresse'));
    const steps = which === 'firefox' ? [
      step(1, ready ? 'Firefox est installé ✓' : 'Installe Firefox', 'Le même navigateur que sur ton PC.', install()),
      step(2, 'Ajoute uBlock Origin', 'Sur la page qui s\'ouvre dans Firefox, touche « Ajouter à Firefox ».',
        h('button', { type: 'button', class: 'btn', id: 'add-ublock', disabled: !ready, onclick: () => N.openIn(b.pkg, ADDON) }, 'Ouvrir la page d\'uBlock Origin')),
      step(3, 'Ajoute tes blocages', 'Copie-les, puis dans Firefox : menu ⋮ > Extensions > uBlock Origin > les roues dentées (tableau de bord) > onglet « Mes filtres » > colle > « Appliquer ».', copyBlocks()),
      step(4, 'Garde les sites dans Firefox', 'Dans Firefox : Paramètres > « Ouvrir les liens dans les applications » > Jamais. Sinon YouTube peut rouvrir son application, avec ses pubs.'),
      dns(5)
    ] : which === 'brave' ? [
      step(1, ready ? 'Brave est installé ✓' : 'Installe Brave', 'Son bloqueur de pubs est déjà actif, sans rien ajouter.', install()),
      step(2, 'Ajoute tes blocages', 'Copie-les, puis dans Brave : menu ⋮ > Paramètres > réglages « Shields » (protection) > « Filtrage de contenu » > filtres personnalisés > colle > enregistre. Les noms peuvent changer un peu ; Brave peut ignorer certaines lignes.', copyBlocks()),
      dns(3)
    ] : [
      step(1, 'Pour bloquer les pubs', 'Choisis Firefox ou Brave dans « Navigateur pour les sites » : le navigateur du téléphone n\'est pas forcément protégé.'),
      dns(2)
    ];
    const link = h('input', { type: 'url', placeholder: 'Colle ici le lien d\'une pub', 'aria-label': 'Lien à bloquer' });
    const list = h('div', { class: 'list' });
    const paintBlocks = () => {
      list.textContent = '';
      for (const b of blocks()) {
        list.append(h('div', { class: 'row-item' }, h('b', { text: b.host }),
          h('button', { type: 'button', class: 'mini', 'aria-label': 'Retirer le blocage de ' + b.host, onclick: () => {
            S.prefs.unblocked = (S.prefs.unblocked || []).concat(b.host);
            S.prefs.blocks = (S.prefs.blocks || []).filter(x => { const f = P.blockFilters(x); return f && f.host !== b.host; });
            app.savePrefs();
            paintBlocks();
          } }, U.icon('close', 16))));
      }
      if (!list.firstChild) list.append(h('p', { class: 'hint', text: 'Aucun blocage ajouté.' }));
    };
    paintBlocks();
    U.openSheet([
      h('h3', { text: 'Antipub : à faire une seule fois' }),
      item ? h('p', { class: 'hint', text: item.name + ' s\'ouvre sans pub dans ' + b.name + ' : installe-le d\'abord.' }) : null,
      ...steps,
      h('h4', { text: 'Sites bloqués' }), list,
      h('div', { class: 'row' }, link, h('button', { type: 'button', class: 'btn', id: 'add-block', onclick: () => {
        const b = P.blockFilters(link.value);
        if (!b) return U.toast('Ce n\'est pas un lien de site.');
        S.prefs.blocks = (S.prefs.blocks || []).filter(x => { const f = P.blockFilters(x); return f && f.host !== b.host; }).concat(link.value.trim());
        S.prefs.unblocked = (S.prefs.unblocked || []).filter(x => x !== b.host);
        app.savePrefs();
        link.value = '';
        paintBlocks();
        U.toast('Ajouté. Recopie tes blocages dans ton navigateur.');
      } }, 'Ajouter')),
      h('button', { type: 'button', class: 'btn primary', onclick: () => { U.closeSheet(); app.render(); } }, 'Fermer')
    ], { className: 'tall', label: 'Antipub' });
  }

  return { view, leave: () => { editing = false; showHidden = false; intro = true; }, filterText };
};
