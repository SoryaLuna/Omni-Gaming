'use strict';
// Omni pour Android : la page « Lecture » (mangas, webtoons). La bibliothèque, le lecteur et la synchronisation Koofr sont
// faits par Android (java/…/lecture) ; ici, seulement l'écran. L'adresse e-mail, le mot de passe d'application et la
// phrase secrète ne reviennent jamais vers cette page.
window.OmniReading = function (app) {
  const U = window.OmniUI, N = U.N, h = U.h;
  const STATUS = { todo: 'À lire', reading: 'En cours', done: 'Terminé', dropped: 'Abandonné', stopped: 'Arrêté' };
  const HELP = { todo: 'Pas encore commencé', reading: 'Je le lis en ce moment', done: 'Lu jusqu’au bout', dropped: 'J’ai laissé tomber', stopped: 'La série ne sort plus' };
  const view = { filter: 'all', query: '' };
  let data = { reads: [], sites: [], sync: { on: false } };
  let parts = null;          // les morceaux de l'écran affiché (pour les refaire sans perdre ce qu'on tape)
  let fiche = null;          // { id, sheet } : la fiche ouverte

  function load() {
    try { data = JSON.parse(N.readingData()) || data; } catch (e) { /* on garde ce qu'on avait */ }
  }

  const byId = id => data.reads.find(r => r.id === id);
  const chapterShort = r => (r.chapter || r.where || '').replace(/^Chapitre /, 'chap. ');
  const under = r => (r.status === 'todo' ? 'à lire' : r.status === 'done' ? 'terminé' : r.status === 'dropped' ? 'abandonné'
    : r.status === 'stopped' ? 'arrêté' : chapterShort(r) || 'en cours');

  function cover(r) {
    const el = h('span', { class: 'cover', style: 'background:' + U.colorOf(r.title) }, h('b', { text: r.title }));
    if (r.cover) {
      const img = h('img', { alt: '', loading: 'lazy', decoding: 'async' });
      img.addEventListener('load', () => el.classList.add('has-img'));
      img.addEventListener('error', () => img.remove());
      img.src = '/cover/' + encodeURIComponent(r.id) + '?v=' + encodeURIComponent(r.cover);
      el.append(img);
    }
    return el;
  }

  // ---------- la bibliothèque ----------
  // 2.0.1 : deux onglets, « Sites » (comme avant) et « Mes livres » (PDF, EPUB, CBZ, CBR).
  function tabs(current, pick) {
    return h('div', { class: 'seg-tabs', role: 'tablist' }, [['sites', 'Sites'], ['books', 'Mes livres']].map(([k, label]) =>
      h('button', { type: 'button', class: 'seg', role: 'tab', 'aria-selected': String(current === k), onclick: () => pick(k) }, label)));
  }
  const pickTab = k => { app.S.prefs.readTab = k; app.savePrefs(); app.render(); };
  function booksPage(el, header) {
    const results = h('div', { class: 'read-results' });
    const search = h('input', { type: 'search', placeholder: 'Chercher un livre', 'aria-label': 'Chercher un livre', value: view.bookQuery || '',
      oninput: e => { view.bookQuery = e.target.value; app.books.paint(results, view.bookQuery); } });
    const add = h('button', { type: 'button', class: 'fab', 'aria-label': 'Ajouter des livres', onclick: () => app.books.add() }, U.icon('plus', 24));
    el.append(header('Lecture', null, {}), tabs('books', pickTab), results, h('div', { class: 'findbar' }, h('label', { class: 'find' }, U.icon('search', 20), search), add));
    parts = null;
    app.books.paint(results, view.bookQuery || '');
  }
  function page(el, header) {
    if (app.S.prefs.readTab === 'books') return booksPage(el, header);
    load();
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Afficher' });
    const results = h('div', { class: 'read-results' });
    const search = h('input', { type: 'search', placeholder: 'Chercher un titre', 'aria-label': 'Chercher un titre', value: view.query,
      oninput: e => { view.query = e.target.value; paintResults(); } });
    const add = h('button', { type: 'button', class: 'fab', 'aria-label': 'Ajouter', onclick: addSheet }, U.icon('plus', 24));
    el.append(header('Lecture', null, { extra: h('button', { type: 'button', class: 'round', 'aria-label': 'Synchroniser', id: 'read-sync', onclick: () => app.go('lsync') }, U.icon('sync', 20)) }),
      tabs('sites', pickTab), chips, results,
      h('div', { class: 'findbar' }, h('label', { class: 'find' }, U.icon('search', 20), search), add));
    parts = { chips, results };
    paintChips();
    paintResults();
  }

  function paintChips() {
    const { chips } = parts;
    chips.textContent = '';
    const keys = ['all', 'reading', 'todo', 'done'].concat(['dropped', 'stopped'].filter(s => data.reads.some(r => r.status === s)));
    if (!keys.includes(view.filter)) view.filter = 'all';
    for (const k of keys) {
      chips.append(h('button', { type: 'button', class: 'chip', 'aria-pressed': String(view.filter === k), onclick: () => { view.filter = k; paintChips(); paintResults(); } },
        k === 'all' ? 'Tout' : STATUS[k]));
    }
  }

  const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function paintResults() {
    const { results } = parts;
    results.textContent = '';
    if (!data.reads.length && !data.sites.length) {
      results.append(h('div', { class: 'empty' }, 'Ajoute un site de lecture, ouvre un chapitre : Omni retient ta page.',
        h('button', { type: 'button', class: 'btn primary', onclick: () => siteForm(null) }, 'Ajouter un site de lecture'),
        h('button', { type: 'button', class: 'btn', onclick: () => seriesForm() }, 'Noter une série à lire'),
        h('button', { type: 'button', class: 'btn', onclick: () => app.go('lsync') }, 'Récupérer mes lectures du PC')));
      return;
    }
    const q = plain(view.query.trim());
    const last = !q && view.filter === 'all' && data.reads.find(r => r.status === 'reading' && r.updated > 0 && r.hasUrl);
    if (last) {
      results.append(h('div', { class: 'resume' },
        h('button', { type: 'button', class: 'rcov', 'aria-label': last.title, onclick: () => openFiche(last.id) }, cover(last)),
        h('div', { class: 't' }, h('b', { text: last.title }),
          h('span', { class: 'sub', text: [chapterShort(last), last.chapter && last.where ? last.where.toLowerCase() : ''].filter(Boolean).join(' · ') }),
          h('button', { type: 'button', class: 'btn primary', onclick: () => N.readingOpen(last.id) }, 'Reprendre'))));
    }
    const list = data.reads.filter(r => (view.filter === 'all' || r.status === view.filter) && (!q || plain(r.title).includes(q)));
    if (list.length) {
      results.append(h('div', { class: 'grid shelf' }, list.map(r =>
        h('button', { type: 'button', class: 'tile', 'data-id': r.id, onclick: () => openFiche(r.id) }, cover(r), h('small', { text: under(r) })))));
    } else if (data.reads.length) {
      results.append(h('div', { class: 'empty', text: q ? 'Aucun titre ne correspond.' : 'Rien ici pour le moment.' }));
    }
    if (!q) {
      results.append(h('h2', { text: 'Mes sites de lecture' }));
      const sites = h('div', { class: 'list sites' });
      for (const s of data.sites) {
        sites.append(h('div', { class: 'site-row' },
          h('button', { type: 'button', class: 'row-item', onclick: () => N.readingOpenSite(s.id) }, h('b', { text: s.name }), U.icon('next', 18)),
          h('button', { type: 'button', class: 'round', 'aria-label': 'Modifier ' + s.name, onclick: () => siteForm(s) }, U.icon('edit', 18))));
      }
      sites.append(h('button', { type: 'button', class: 'row-item add', onclick: () => siteForm(null) }, h('b', { text: 'Ajouter un site' }), U.icon('plus', 18)));
      results.append(sites);
    }
  }

  // ---------- les fenêtres du bas ----------
  const grab = () => h('i', { class: 'grab', 'aria-hidden': 'true' });
  const row = (label, side, onclick, extra) => h('button', { type: 'button', class: 'row-item frow' + (extra ? ' ' + extra : ''), onclick }, h('b', { text: label }), side);

  function ficheContent(r) {
    const color = 'state-' + r.status;
    const percent = Math.round(Math.max(0, Math.min(1, r.progress || 0)) * 100);
    const where = [r.chapter, r.where && r.chapter ? r.where.toLowerCase() : r.where].filter(Boolean).join(', ');
    return [grab(),
      h('div', { class: 'fiche-head' }, h('span', { class: 'rcov' }, cover(r)),
        h('div', { class: 't' }, h('h3', { text: r.title }), r.site ? h('span', { class: 'sub', text: r.site }) : null,
          h('span', { class: 'rstate ' + color, text: STATUS[r.status] }), where ? h('span', { class: 'where', text: where }) : null,
          r.other ? h('span', { class: 'other', text: '↻ Lu aussi sur ' + r.other }) : null)),
      r.status === 'reading' && percent > 0 ? h('div', { class: 'meter', role: 'img', 'aria-label': 'Page lue à ' + percent + ' %' }, h('i', { style: 'width:' + percent + '%' })) : null,
      h('button', { type: 'button', class: 'btn primary', onclick: () => { if (r.hasUrl) { U.closeSheet(); N.readingOpen(r.id); } else chooseSite(); } },
        !r.hasUrl ? 'Chercher sur un site' : r.status === 'todo' ? 'Commencer la lecture' : 'Reprendre la lecture'),
      row('Statut', h('span', { class: 'side' }, STATUS[r.status], U.icon('down', 16)), () => {
        U.picker('Statut', Object.keys(STATUS).map(k => [k, STATUS[k] + ' — ' + HELP[k]]), r.status, v => {
          N.readingStatus(r.id, v);
          r.status = v;
          openFiche(r.id, r);
        });
      }),
      r.hasUrl ? row('Accueil du site', h('span', { class: 'side' }, U.icon('next', 18)), () => { U.closeSheet(); N.readingOpenHome(r.id); }) : null,
      row('Continuer sur le PC', h('span', { class: 'side' }, 'QR code'), toPc),
      row('Renommer', h('span', { class: 'side' }, U.icon('edit', 18)), () => renameForm(r)),
      row('Ne plus suivre', h('span', { class: 'side' }, U.icon('close', 18)), () => confirmSheet('Retirer « ' + r.title + ' » de ta bibliothèque ?', 'Une sauvegarde la garde, au cas où.', 'Retirer', () => { N.readingRemove(r.id); }), 'danger')
    ];
  }

  function openFiche(id, known) {
    const r = known || byId(id);
    if (!r) return;
    const sheet = U.openSheet(ficheContent(r), { className: 'fiche', label: r.title, onClose: () => { if (fiche && fiche.sheet === sheet) fiche = null; } });
    fiche = { id, sheet };
  }

  function toPc() {
    U.openSheet([grab(), h('h3', { text: 'Continuer sur le PC' }),
      h('p', { class: 'hint', text: 'Sur le PC, dans Omni : page Lecture, bouton « QR code ». Puis scanne le code : ta page arrive sur le PC, et ses lectures arrivent ici.' }),
      h('button', { type: 'button', class: 'btn primary', onclick: () => { U.closeSheet(true); app.scan(); } }, 'Scanner le QR code')], { label: 'Continuer sur le PC' });
  }

  function chooseSite() {
    U.openSheet([grab(), h('h3', { text: 'Chercher sur un site' }),
      data.sites.length ? h('div', { class: 'list' }, data.sites.map(s => h('button', { type: 'button', class: 'row-item', onclick: () => { U.closeSheet(); N.readingOpenSite(s.id); } }, h('b', { text: s.name }), U.icon('next', 18))))
        : h('p', { class: 'hint', text: 'Ajoute d’abord un site de lecture.' }),
      h('button', { type: 'button', class: 'btn', onclick: () => siteForm(null) }, 'Ajouter un site')], { label: 'Chercher sur un site' });
  }

  function confirmSheet(title, text, yes, run) {
    U.openSheet([grab(), h('h3', { text: title }), text ? h('p', { class: 'hint', text }) : null,
      h('button', { type: 'button', class: 'btn primary', onclick: () => { U.closeSheet(); run(); } }, yes),
      h('button', { type: 'button', class: 'btn', onclick: () => U.closeSheet() }, 'Annuler')], { label: title });
  }

  function field(label, attrs) {
    const input = h('input', Object.assign({ autocomplete: 'off', spellcheck: 'false' }, attrs));
    return { input, el: h('label', { class: 'field' }, h('span', { text: label }), input) };
  }

  // une fenêtre avec des champs : « send » renvoie une promesse { ok, data }
  function form(title, fields, yes, send, extra) {
    const error = h('p', { class: 'error', hidden: true });
    const submit = h('button', { type: 'submit', class: 'btn primary' }, yes);
    const box = h('form', { class: 'sheet-form', onsubmit: async e => {
      e.preventDefault();
      submit.disabled = true;
      const r = await send();
      submit.disabled = false;
      if (r.ok) return U.closeSheet();
      error.textContent = r.data;
      error.hidden = false;
    } }, fields.map(f => f.el), error, submit, extra || null,
    h('button', { type: 'button', class: 'btn', onclick: () => U.closeSheet() }, 'Annuler'));
    U.openSheet([grab(), h('h3', { text: title }), box], { label: title });
    setTimeout(() => fields[0].input.focus(), 250);
  }

  function seriesForm() {
    const title = field('Titre', { type: 'text', maxlength: '150' });
    const url = field('Adresse (facultative) : fiche de la série ou chapitre', { type: 'url', inputmode: 'url', autocapitalize: 'none' });
    form('Noter une série à lire', [title, url], 'Ajouter', () => app.ask(id => N.readingAdd(id, title.input.value, url.input.value)));
  }

  function siteForm(site) {
    const url = field('Adresse du site', { type: 'url', inputmode: 'url', autocapitalize: 'none', value: site ? site.url : '' });
    const name = field('Nom (facultatif)', { type: 'text', maxlength: '60', value: site ? site.name : '' });
    form(site ? 'Modifier le site' : 'Ajouter un site', [url, name], 'Enregistrer',
      () => app.ask(id => N.readingSite(id, site ? site.id : '', url.input.value, name.input.value)),
      site ? h('button', { type: 'button', class: 'btn danger', onclick: () => confirmSheet('Supprimer « ' + site.name + ' » ?', 'Les séries suivies sur ce site sont gardées.', 'Supprimer', () => N.readingSiteRemove(site.id)) }, 'Supprimer ce site') : null);
  }

  function renameForm(r) {
    const title = field('Titre', { type: 'text', maxlength: '150', value: r.title });
    form('Renommer', [title], 'Enregistrer', async () => {
      const t = title.input.value.trim();
      if (!t) return { ok: false, data: 'Indique un titre.' };
      N.readingRename(r.id, t);
      return { ok: true, data: '' };
    });
  }

  function addSheet() {
    U.openSheet([grab(), h('h3', { text: 'Ajouter' }),
      h('button', { type: 'button', class: 'btn primary', onclick: () => seriesForm() }, 'Une série à lire'),
      h('button', { type: 'button', class: 'btn', onclick: () => siteForm(null) }, 'Un site de lecture'),
      h('p', { class: 'note', text: 'Une série commencée se note toute seule quand tu lis un chapitre.' })], { label: 'Ajouter' });
  }

  // ---------- synchroniser ----------
  const lastText = sync => {
    if (sync.state === 'offline' || sync.state === 'error') return sync.message;
    if (sync.state === 'syncing') return 'Synchronisation…';
    return sync.last ? '✓ Synchronisé ' + U.when(new Date(sync.last).toISOString()).toLowerCase() : 'Activée';
  };

  function syncPage(el, header) {
    load();
    const koofr = h('div', { class: 'box koofr' });
    el.append(header('Synchroniser', null, { back: true }),
      h('div', { class: 'box first' }, h('b', { text: 'Avec ton PC, chez toi' }),
        h('p', { text: 'Un seul QR code pour tout : jeux, roues, cartes et lectures.' }),
        h('button', { type: 'button', class: 'btn primary', onclick: app.scan }, 'Scanner le QR code'),
        h('button', { type: 'button', class: 'btn', onclick: () => document.getElementById('pick-image').click() }, 'Lire une photo du QR code')),
      koofr,
      h('div', { class: 'stack' }, h('button', { type: 'button', class: 'btn', onclick: backups }, 'Sauvegardes et restauration')),
      h('p', { class: 'note', text: 'Les sauvegardes sont gardées sur l’appareil, et sur Koofr si tu l’actives.' }));
    parts = { koofr, on: data.sync.on };
    paintKoofr();
  }

  function paintKoofr() {
    const { koofr } = parts;
    parts.on = data.sync.on;
    koofr.textContent = '';
    koofr.append(h('b', { text: 'Partout, avec Koofr (facultatif)' }), h('p', { text: 'Seulement tes lectures. Rien d’autre d’Omni n’y est envoyé.' }));
    if (data.sync.on) {
      parts.status = h('p', { class: 'koofr-state', role: 'status', text: lastText(data.sync) });
      koofr.append(parts.status,
        h('button', { type: 'button', class: 'btn primary', onclick: async () => { const r = await app.ask(id => N.readingSyncNow(id)); U.toast(r.ok ? 'Lectures synchronisées.' : r.data || 'La synchronisation n’a pas marché.'); } }, 'Synchroniser maintenant'),
        h('button', { type: 'button', class: 'btn', onclick: () => confirmSheet('Désactiver Koofr sur cet appareil ?', 'Tes lectures restent ici. Il faudra retaper les informations pour le réactiver.', 'Désactiver', () => N.readingSyncOff()) }, 'Désactiver'));
      return;
    }
    const user = field('Adresse e-mail du compte', { type: 'email', inputmode: 'email', autocapitalize: 'none' });
    const password = field('Mot de passe d’application Koofr', { type: 'password', autocomplete: 'new-password' });
    const phrase = field('Phrase secrète, la même partout (6 caractères au moins)', { type: 'password', autocomplete: 'new-password' });
    const shown = h('input', { type: 'checkbox', onchange: e => { for (const f of [password, phrase]) f.input.type = e.target.checked ? 'text' : 'password'; } });
    const error = h('p', { class: 'error', role: 'alert', hidden: true });
    const submit = h('button', { type: 'submit', class: 'btn' }, 'Activer');
    const forgot = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => confirmSheet('Repartir avec cette phrase ?', 'Les lectures en ligne sont remplacées par celles de cet appareil. Retape ensuite la nouvelle phrase sur tes autres appareils.', 'Repartir', () => send(true)) }, 'Phrase oubliée : repartir de cet appareil');
    async function send(replace) {
      error.hidden = true;
      forgot.hidden = true;
      submit.disabled = true;
      submit.textContent = 'Connexion…';
      const r = await app.ask(id => N.readingSetup(id, user.input.value, password.input.value, phrase.input.value, replace));
      submit.disabled = false;
      submit.textContent = 'Activer';
      if (r.ok) { U.toast('Koofr est activé.'); return; }
      error.textContent = r.data === 'phrase' ? 'La phrase secrète n’est pas la même que sur ton autre appareil.' : r.data;
      error.hidden = false;
      forgot.hidden = r.data !== 'phrase';
    }
    koofr.append(h('form', { class: 'sheet-form', onsubmit: e => { e.preventDefault(); send(false); } },
      user.el, password.el, phrase.el, h('label', { class: 'check' }, shown, 'Afficher ce que je tape'), error, submit, forgot),
    h('details', { class: 'how' }, h('summary', { text: 'Comment faire ?' }),
      h('p', { text: '1. Sur le site koofr.eu, crée un compte gratuit.' }),
      h('p', { text: '2. Dans Koofr : Préférences → Mot de passe → « Mots de passe d’application » : crée-en un pour Omni.' }),
      h('p', { text: '3. Recopie ci-dessus l’adresse du compte et ce mot de passe.' }),
      h('p', { text: '4. Invente une phrase secrète et note-la : elle chiffre tes lectures.' })),
    h('p', { class: 'note', text: 'Gardés chiffrés sur l’appareil, plus jamais affichés.' }));
  }

  async function backups() {
    const list = h('div', { class: 'list' }, h('p', { class: 'hint', text: 'Recherche…' }));
    U.openSheet([grab(), h('h3', { text: 'Sauvegardes' }),
      h('p', { class: 'hint', text: 'Restaurer remet les lectures comme elles étaient. Les séries ajoutées depuis sont gardées.' }), list], { label: 'Sauvegardes' });
    const r = await app.ask(id => N.readingBackups(id));
    if (!list.isConnected) return;
    let found = [];
    try { found = JSON.parse(r.data); } catch (e) { found = []; }
    list.textContent = '';
    for (const b of found) {
      const date = new Date(b.time).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
      list.append(h('button', { type: 'button', class: 'row-item', onclick: () => confirmSheet('Remettre les lectures comme le ' + date + ' ?', '', 'Restaurer', () => N.readingRestore(b.n)) },
        h('b', { text: date }), h('span', { class: 'side', text: (b.device ? b.device + ' · ' : '') + U.plural(b.count, 'série', 'séries') })));
    }
    if (!found.length) list.append(h('p', { class: 'hint', text: 'Aucune sauvegarde pour le moment : la première se fait après une lecture.' }));
    if (!r.ok) list.append(h('p', { class: 'hint', text: 'Hors ligne : seules les sauvegardes de cet appareil sont affichées.' }));
  }

  // ---------- du nouveau (lecture, synchronisation…) : on refait ce qui est affiché ----------
  function changed(name) {
    load();
    if (name === 'lecture' && parts && parts.results) {
      paintChips();
      paintResults();
    } else if (name === 'lsync' && parts && parts.koofr) {
      if (parts.on !== data.sync.on) paintKoofr();
      else if (data.sync.on && parts.status) parts.status.textContent = lastText(data.sync);
    }
    if (fiche && fiche.sheet.isConnected) {
      const r = byId(fiche.id);
      if (!r) { fiche = null; U.closeSheet(); return; }
      fiche.sheet.textContent = '';
      fiche.sheet.append(...ficheContent(r).filter(Boolean));
    }
  }

  return { page, syncPage, changed };
};
