// SPDX-License-Identifier: GPL-3.0-or-later
// 1.4.5 : la page « Lecture » d'Omni (reprise de Marque-Page 2.0) : bibliothèque, barre de lecture et fenêtres.
// Les titres viennent des sites visités : ils ne sont jamais interprétés comme du HTML.
'use strict';
const I18N = window.OmniI18n;
const I18T = I18N.attach(document);
const T = (text, vars) => I18N.t(text, vars);
const $ = id => document.getElementById(id);
const modal = $('modal');
let reading = false;
let state = null;
let data = null;

function add(node, ...children) {
  node.append(...children.filter(c => c !== null && c !== undefined && c !== ''));
  return node;
}
const el = (tag, props, ...children) => add(Object.assign(document.createElement(tag), props || {}), ...children);
const button = (label, onclick, props) => el('button', Object.assign({ type: 'button', onclick }, props), label);
const own = (tag, props, ...children) => { const n = el(tag, props, ...children); n.setAttribute('data-notr', ''); return n; };   // texte venu d'un site

/* ---------- messages ---------- */
let toastTimer = null;
function toast(message) {
  clearTimeout(toastTimer);
  // mode console : le message s'écrit à la place du titre, dans la barre du bas (le site couvre le reste de l'écran)
  const foot = reading && onTv();
  const title = foot ? $('c-foot-title').firstChild : $('r-title');
  const inBar = foot || (reading && !(state && state.fullscreen));
  if (inBar) {
    title.textContent = T(message);
    title.classList.add('notice');
    $('toast').hidden = true;
  } else {
    $('toast').textContent = T(message);
    $('toast').hidden = false;
  }
  toastTimer = setTimeout(() => {
    $('toast').hidden = true;
    title.classList.remove('notice');
    title.textContent = (state && state.title) || '';
    paintFoot();
    toastTimer = null;
  }, 3500);
}

/* ---------- dialogues ---------- */
let onDialogClose = null;
let opening = false;
let release = null;
function cleanUp() {
  if (release) release();
  release = null;
}

async function openDialog(build, onClose) {
  if (modal.open || opening) return false;
  opening = true;
  if (reading) {
    const picture = await window.mp.cover(true);
    if (picture) {
      const shot = $('shot');
      shot.src = picture.src;
      Object.assign(shot.style, { left: picture.bounds.x + 'px', top: picture.bounds.y + 'px', width: picture.bounds.width + 'px', height: picture.bounds.height + 'px' });
      shot.hidden = false;
    }
  }
  cleanUp();
  modal.replaceChildren();
  modal.className = '';
  onDialogClose = onClose || null;
  build(modal);
  modal.showModal();
  opening = false;
  return true;
}

function closeDialog() { if (modal.open) modal.close(); }

modal.addEventListener('close', async () => {
  if (!modal.open) cleanUp();
  const then = onDialogClose;
  onDialogClose = null;
  if (modal.open || opening) return;
  if (reading) {
    await window.mp.cover(false);
    $('shot').hidden = true;
  }
  if (then) then();
});

/** Ferme la fenêtre en cours puis en ouvre une autre. */
function then(next) {
  onDialogClose = null;
  modal.close();
  next();
}

const actions = (...buttons) => el('div', { className: 'actions' }, ...buttons);

function askName({ title, value, ok, extra, check }, done) {
  openDialog(box => {
    const input = el('input', { value: value || '', maxLength: 200 });
    input.setAttribute('aria-label', T(title));
    const tick = check ? el('input', { type: 'checkbox', id: 'later', checked: check.checked }) : null;
    const form = el('form', { method: 'dialog' });
    form.onsubmit = e => {
      e.preventDefault();
      const name = input.value.trim();
      closeDialog();
      done(name, !!tick && tick.checked);
    };
    add(form, el('h3', null, title), input, tick ? el('label', { className: 'check' }, tick, check.label) : null,
      actions(extra ? button(extra.label, () => { closeDialog(); extra.run(); }, { className: 'left' }) : null,
        button('Annuler', closeDialog), el('button', { type: 'submit', className: 'primary' }, ok)));
    box.append(form);
    setTimeout(() => input.select(), 0);
  });
}

function choose(title, options, notr) {
  openDialog(box => box.append(notr ? own('h3', null, title) : el('h3', null, title),
    el('div', { className: 'list' }, ...options.map(o => (o.notr ? own('button', { type: 'button', onclick: () => { closeDialog(); o.run(); } }, o.label)
      : button(o.label, () => { closeDialog(); o.run(); })))),
    actions(button('Annuler', closeDialog))));
}

function siteForm(site) {
  openDialog(box => {
    const url = el('input', { placeholder: 'Adresse (ex. exemple.com)', value: site ? site.url : '', name: 'url' });
    const name = el('input', { placeholder: 'Nom (facultatif)', value: site ? site.name : '', name: 'name', maxLength: 200 });
    const error = el('p', { className: 'error', hidden: true });
    const form = el('form', { method: 'dialog' });
    form.onsubmit = async e => {
      e.preventDefault();
      const result = await window.mp.saveSite({ id: site ? site.id : null, url: url.value, name: name.value });
      if (result.error) {
        error.textContent = result.error;
        error.hidden = false;
        url.focus();
        return;
      }
      closeDialog();
      if (result.message) toast(result.message);
      refresh();
    };
    form.append(el('h3', null, site ? 'Modifier le site' : 'Ajouter un site'), url, name, error,
      actions(button('Annuler', closeDialog), el('button', { type: 'submit', className: 'primary' }, 'Enregistrer')));
    box.append(form);
    setTimeout(() => url.focus(), 0);
  });
}

/* ---------- QR « continuer ailleurs » ---------- */
async function showPlace(id) {
  const made = await window.mp.qrPlace(id || null);
  if (made.error) return toast(made.error);
  return openDialog(box => {
    const canvas = el('canvas', { id: 'qr-code' });
    box.append(own('h3', null, made.title), el('p', null, 'Sur ton téléphone, dans Omni, touche « Synchroniser » puis vise ce code.'),
      canvas, actions(button('Fermer', closeDialog, { className: 'primary' })));
    const side = Math.max(190, Math.min(380, window.innerHeight - 250));
    window.Qr.draw(canvas, made.code, side * window.devicePixelRatio);
    canvas.style.width = canvas.width / window.devicePixelRatio + 'px';
  });
}

function confirmDelete(kind, id, label) {
  const site = kind === 'sites';
  openDialog(box => add(box,
    el('h3', null, site ? T('Supprimer « {name} » ?', { name: label }) : T('Retirer « {name} » de la bibliothèque ?', { name: label })),
    site ? el('p', null, 'Les séries suivies sur ce site sont conservées.') : null,
    actions(button('Annuler', closeDialog),
      button(site ? 'Supprimer' : 'Retirer', async () => { closeDialog(); await window.mp.remove(kind, id); refresh(); }, { className: 'primary' }))));
}

/* ---------- la bibliothèque ---------- */
const SHELVES = 0, BY_SITE = 2, BOOKS = 3;   // 1 : la liste simple ; 3 : les livres en fichiers (2.0.1)
const VIEW_BUTTONS = ['view-shelves', 'view-list', 'view-site', 'view-books'];
let filter = '';

function ago(time) {
  const relative = new Intl.RelativeTimeFormat(I18N.locale(), { numeric: 'auto' });
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return T('à l\'instant');
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 24 * 60) return relative.format(-Math.round(minutes / 60), 'hour');
  if (minutes < 30 * 24 * 60) return relative.format(-Math.round(minutes / 1440), 'day');
  return new Date(time).toLocaleDateString(I18N.locale());
}

const statusInfo = id => data.statuses.find(s => s.id === id) || data.statuses[1];
const count = n => T(n > 1 ? '{n} séries' : '{n} série', { n });
const detailOf = scan => [scan.subtitle, scan.where].filter((v, i, a) => v && a.indexOf(v) === i).map(v => T(v)).join(' · ')
  || (scan.updated ? ago(scan.updated) : '');
function dot(color) {
  const node = el('span', { className: 'dot' });
  node.style.background = color;
  return node;
}

const CLOTH = ['#5b1f2a', '#17344f', '#2c4a4a', '#223a75', '#6e3415', '#33244f', '#1d2140', '#3d3d46', '#1f2f3a', '#0f4a52', '#24482f', '#4a1f4e', '#1d5b6b', '#5a3a14'];
function cloth(title) {
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = (Math.imul(hash, 31) + title.charCodeAt(i)) | 0;
  return CLOTH[(hash & 0x7fffffff) % CLOTH.length];
}

const pictures = new Map();
function showPicture(scan, cover) {
  const place = src => {
    if (src) cover.append(el('img', { src, alt: '' }));
    else pictures.delete(scan.cover);
  };
  let known = pictures.get(scan.cover);
  if (typeof known === 'string') return place(known);
  if (!known) {
    known = window.mp.coverImage(scan.id).then(src => { if (src) pictures.set(scan.cover, src); return src; });
    pictures.set(scan.cover, known);
  }
  return known.then(place);
}

function coverOf(scan, className) {
  const cover = own('span', { className });
  cover.style.background = cloth(scan.title);
  if (scan.cover) showPicture(scan, cover);
  return cover;
}

function book(scan) {
  const status = statusInfo(scan.status);
  const cover = coverOf(scan, 'cover');
  cover.prepend(own('span', { className: 'cover-title' }, scan.title));
  if (scan.status !== 'reading') {
    const badge = el('span', { className: 'badge' }, status.label);
    badge.style.background = status.color;
    cover.append(badge);
  }
  const detail = (scan.elsewhere ? '↻ ' : '') + detailOf(scan);
  const node = button('', () => openSheet(scan.id), { className: 'book' });
  node.dataset.read = scan.id;
  node.setAttribute('aria-label', [scan.title, T(status.label), detail].filter(Boolean).join(', '));
  node.append(cover, own('span', { className: 'name' }, scan.title), own('span', { className: 'detail' }, detail));
  node.oncontextmenu = e => { e.preventDefault(); openSheet(scan.id); };
  return node;
}

function shelves(scans) {
  const byLetter = [1, 4].includes(data.sort);
  let letter = '';
  const items = scans.map(scan => {
    const node = book(scan);
    if (!byLetter || scan.letter === letter) return node;
    letter = scan.letter;
    node.dataset.letter = letter;
    return node;
  });
  return el('div', { className: 'shelves' }, ...items);
}

function fillLetters(scans) {
  const bar = $('letters');
  bar.hidden = !(data.view === SHELVES && [1, 4].includes(data.sort) && scans.length > 24);
  if (bar.hidden) return;
  const present = new Set(scans.map(s => s.letter));
  const letters = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  if (data.sort === 4) letters.reverse();
  bar.replaceChildren(...letters.map(letter => button(letter, () => {
    const first = document.querySelector('.book[data-letter="' + letter + '"]');
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, { disabled: !present.has(letter) })));
}

/** « Reprendre » : les trois dernières lectures, en haut de la page. */
function resumeCards(list) {
  return list.map((scan, i) => {
    const node = el('div', { className: 'resume-card' }, coverOf(scan, 'mini'),
      el('div', { className: 'words' }, own('strong', null, scan.title), own('span', null, detailOf(scan))),
      button('Reprendre', () => resume(scan), { className: i ? 'btn' : 'btn primary' }));
    node.dataset.read = scan.id;
    return node;
  });
}

function scanCard(scan, withSite) {
  const status = statusInfo(scan.status);
  const detail = detailOf(scan);
  const when = scan.updated ? ago(scan.updated) : '';
  const line = [detail, when === detail ? '' : when, withSite ? scan.siteName : ''].filter(Boolean).join(' · ');
  const main = button('', () => resume(scan), { className: 'main' });
  const tag = el('span', { className: 'status' }, dot(status.color), el('span', null, status.label));
  tag.style.color = status.color;
  add(main, own('span', { className: 'name' }, scan.title),
    line ? own('span', { className: 'detail' }, line) : null, tag,
    scan.elsewhere ? el('span', { className: 'elsewhere' }, '↻ ' + T('Lu aussi sur {device}', { device: scan.elsewhere })) : null);
  const more = button('⋯', () => openSheet(scan.id), { className: 'more', title: 'Fiche et statut' });
  const node = el('div', { className: 'card' }, main, more);
  node.dataset.read = scan.id;
  node.oncontextmenu = e => { e.preventDefault(); openSheet(scan.id); };
  return node;
}

function siteCard(site, prefix) {
  const last = site.last;
  const action = last ? T('Reprendre : {title}', { title: last.title }) + (last.where ? ' · ' + T(last.where) : '')
    : T('Ouvrir {host}', { host: site.host });
  const menu = () => choose(site.name, [
    { label: 'Modifier', run: () => siteForm(site) },
    { label: 'Supprimer', run: () => confirmDelete('sites', site.id, site.name) },
  ], true);
  const main = button('', () => open(last ? { readId: last.id } : { url: site.url }), { className: 'main' });
  main.append(own('span', { className: 'name' }, site.name), own('span', { className: 'detail' }, prefix + action));
  const more = button('⋯', menu, { className: 'more', title: 'Modifier ou supprimer' });
  const home = last ? button('Accueil du site ›', () => open({ url: site.url }), { className: 'home' }) : null;
  const node = el('div', { className: 'card' }, main, more, home);
  node.dataset.site = site.id;
  node.oncontextmenu = e => { e.preventDefault(); menu(); };
  return node;
}

const grid = cards => el('div', { className: 'grid' }, ...cards);
const heading = text => el('h2', null, text);

/* ---------- la fiche d'une série ---------- */
function resume(scan) {
  if (scan.url) return open({ readId: scan.id });
  if (!data.sites.length) return toast('Ajoute d\'abord un site avec « + Ajouter »');
  return choose(T('Chercher « {title} » sur quel site ?', { title: scan.title }),
    data.sites.map(s => ({ label: s.name, notr: true, run: () => open({ url: s.url }) })), true);
}

function openSheet(id) {
  const scan = data.scans.find(s => s.id === id) || (data.resume || []).find(s => s.id === id);
  if (!scan) return;
  const group = data.groups.find(g => g.scans.includes(id));
  const detail = [detailOf(scan), group ? group.name : scan.siteName].filter(Boolean).join(' · ');
  const run = next => () => { closeDialog(); next(); };
  openDialog(box => {
    box.className = 'sheet';
    const go = button(!scan.url ? 'Chercher sur un site' : scan.status === 'todo' ? 'Commencer la lecture' : 'Reprendre la lecture',
      () => then(() => resume(scan)), { className: 'primary go' });
    const rows = data.statuses.map(status => {
      const on = status.id === scan.status;
      const row = button('', async () => {
        closeDialog();
        await window.mp.setStatus(scan.id, status.id);
        refresh();
      }, { className: on ? 'status-row on' : 'status-row' });
      row.setAttribute('aria-pressed', String(on));
      row.dataset.status = status.id;
      row.append(dot(status.color), el('span', { className: 'words' }, el('strong', null, status.label),
        el('span', { className: 'muted' }, status.help)), el('span', { className: 'tick' }, on ? '✓' : ''));
      return row;
    });
    add(box, own('h3', null, scan.title),
      detail ? own('p', null, detail) : null,
      scan.elsewhere ? el('p', { className: 'elsewhere' }, '↻ ' + T('Lu aussi sur {device}', { device: scan.elsewhere })) : null,
      go, el('div', { className: 'side-title' }, 'Statut'), ...rows,
      el('div', { className: 'sheet-actions' },
        button('Renommer', () => then(() => askName({ title: 'Renommer', value: scan.title, ok: 'Enregistrer' },
          async name => { if (name) { await window.mp.rename(scan.id, name); refresh(); } })), { className: 'btn' }),
        scan.url ? button('▦ QR code', run(() => showPlace(scan.id)), { className: 'btn' }) : null,
        button('Retirer', () => then(() => confirmDelete('reads', scan.id, scan.title)), { className: 'btn danger' })),
      actions(button('Fermer', closeDialog)));
    setTimeout(() => go.focus(), 0);
  });
}

/* ---------- 2.0.1 : « Mes livres » (PDF, EPUB, CBZ, CBR) ---------- */
const openBook = async id => { if (!(await window.mp.bookOpen(id))) toast('Impossible d\'ouvrir ce livre'); };

function bookMenu(item) {
  choose(item.title, [
    { label: 'Lire', run: () => openBook(item.id) },
    { label: 'Retirer de la bibliothèque', run: () => then(() => openDialog(box => add(box,
      el('h3', null, T('Retirer « {name} » de la bibliothèque ?', { name: item.title })),
      el('p', null, 'La copie gardée par Omni et ses marque-pages sont supprimés. Le fichier d\'origine reste à sa place.'),
      actions(button('Annuler', closeDialog),
        button('Retirer', async () => { closeDialog(); await window.mp.bookRemove(item.id); refresh(); }, { className: 'primary' }))))) },
  ], true);
}

function fileBook(item) {
  const percent = Math.round((item.ratio || 0) * 100);
  const cover = own('span', { className: 'cover' });
  cover.style.background = cloth(item.title);
  if (item.cover) cover.append(el('img', { src: item.cover, alt: '' }));
  cover.append(own('span', { className: 'cover-title' }, item.title), own('span', { className: 'fmt' }, item.format.toUpperCase()));
  const bar = el('span', { className: 'bprogress' }, el('span'));
  bar.firstChild.style.width = percent + '%';
  const detail = percent ? percent + ' %' : T('Pas encore commencé');
  const node = button('', () => openBook(item.id), { className: 'book bbook' });
  node.dataset.book = item.id;
  node.setAttribute('aria-label', [item.title, item.author, item.format.toUpperCase(), detail].filter(Boolean).join(', '));
  node.append(cover, bar, own('span', { className: 'name' }, item.title), own('span', { className: 'detail' }, [item.author, detail].filter(Boolean).join(' · ')));
  node.oncontextmenu = e => { e.preventDefault(); bookMenu(item); };
  const more = button('⋯', () => bookMenu(item), { className: 'bmore', title: 'Lire ou retirer' });
  return el('div', { className: 'bslot' }, node, more);
}

async function addBooks() {
  toast('Choisis un ou plusieurs livres sur cet ordinateur.');
  const r = await window.mp.bookAdd();
  if (!r) return;
  await refresh();
  const why = { protected: 'protégé (DRM ou mot de passe)', format: 'format non pris en charge', empty: 'aucune page trouvée', size: 'vide ou trop gros', damaged: 'illisible' };
  if (r.failed.length) {
    openDialog(box => add(box, el('h3', null, 'Certains fichiers n\'ont pas pu être ajoutés'),
      el('div', { className: 'list' }, ...r.failed.map(f => el('p', null, own('strong', null, f.name), ' : ' + T(why[f.code] || why.damaged)))),
      el('p', null, T('{n} livre(s) ajouté(s).', { n: r.added })),
      actions(button('Fermer', closeDialog, { className: 'primary' }))));
  } else toast(r.added ? T('{n} livre(s) ajouté(s).', { n: r.added }) : T('Ces livres sont déjà dans la bibliothèque.'));
}

function renderBooks() {
  const list = data.books || [];
  const out = [];
  if (!list.length) {
    out.push(el('div', { className: 'empty' }, el('h2', null, data.bookCount ? 'Aucun livre ici.' : 'Pas encore de livre'),
      el('p', null, 'Ajoute des livres PDF, EPUB, CBZ ou CBR : Omni garde la page où tu en es et tes marque-pages.'),
      el('p', null, 'Les fichiers protégés (DRM ou mot de passe) ne s\'ouvrent pas.'),
      button('+ Ajouter des livres', addBooks, { className: 'primary' })));
  } else out.push(el('div', { className: 'shelves bshelf' }, ...list.map(fileBook)));
  $('library').replaceChildren(...out);
}

/* ---------- ajouter ---------- */
const addMenu = () => choose('Ajouter', [
  { label: 'Un site de lecture', run: () => then(() => siteForm(null)) },
  { label: 'Une série à lire', run: () => then(seriesForm) },
]);

function seriesForm() {
  openDialog(box => {
    const title = el('input', { placeholder: 'Titre de la série', name: 'title', maxLength: 200 });
    const url = el('input', { placeholder: 'Adresse de sa page (facultatif)', name: 'url' });
    const error = el('p', { className: 'error', hidden: true });
    const form = el('form', { method: 'dialog' });
    form.onsubmit = async e => {
      e.preventDefault();
      const result = await window.mp.addSeries({ title: title.value, url: url.value });
      if (result.error) {
        error.textContent = result.error;
        error.hidden = false;
        return;
      }
      closeDialog();
      filter = '';
      $('search').value = '';
      await refresh();
      if (result.known) {
        toast('Cette série est déjà dans la bibliothèque');
        openSheet(result.known);
      }
    };
    form.append(el('h3', null, 'Ajouter à « À lire »'), title, url, error,
      actions(button('Annuler', closeDialog), el('button', { type: 'submit', className: 'primary' }, 'Enregistrer')));
    box.append(form);
    setTimeout(() => title.focus(), 0);
  });
}

function statusFilter(value, label, color, n) {
  const node = button('', () => { filter = value; refresh(); }, { className: filter === value ? 'chip on' : 'chip' });
  node.dataset.filter = value;
  node.setAttribute('aria-pressed', String(filter === value));
  node.append(dot(color), el('span', null, label), el('span', { className: 'count' }, String(n)));
  return node;
}

function render() {
  VIEW_BUTTONS.forEach((id, i) => {
    $(id).classList.toggle('on', data.view === i);
    $(id).setAttribute('aria-pressed', String(data.view === i));
  });
  const sort = $('sort');
  if (!sort.options.length) data.sorts.forEach(([value, label]) => sort.add(new Option(label, value)));
  sort.value = String(data.sort);
  const order = [1, 0, 2, 3, 4].map(i => data.statuses[i]);
  const focused = document.activeElement && document.activeElement.dataset.filter;
  $('statuses').replaceChildren(statusFilter('', 'Tout', 'var(--text)', data.total),
    ...order.map(s => statusFilter(s.id, s.label, s.color, s.count)));
  if (focused !== undefined) {
    const again = $('statuses').querySelector('[data-filter="' + focused + '"]');
    if (again) again.focus();
  }

  const onBooks = data.view === BOOKS;
  document.body.classList.toggle('books-view', onBooks);
  $('add').textContent = onBooks ? '+ Ajouter des livres' : '+ Ajouter';
  $('search').placeholder = onBooks ? 'Chercher un livre' : 'Chercher un titre';
  if (onBooks) { $('resume').replaceChildren(); $('letters').hidden = true; renderBooks(); return; }
  const searching = $('search').value.trim() !== '';
  const filtered = filter !== '' || searching;
  $('resume').replaceChildren(...(filtered ? [] : resumeCards(data.resume || [])));
  const out = [];
  if (!data.total) {
    out.push(el('div', { className: 'empty' }, el('h2', null, 'Pas encore de lecture'),
      el('p', null, '1. Ajoute un site avec « + Ajouter ».'),
      el('p', null, '2. Ouvre un chapitre et lis : il s\'enregistre tout seul.'),
      el('p', null, '3. Retrouve-le ici, à l\'endroit où tu l\'as laissé.')));
  } else if (!data.scans.length) {
    out.push(el('div', { className: 'empty' }, 'Aucune série ici.'));
  }
  const byId = new Map(data.scans.map(s => [s.id, s]));
  if (data.view === BY_SITE) {
    for (const group of data.groups) {
      const n = group.scans.length;
      if (!n && filtered) continue;
      const site = data.sites.find(s => s.id === group.siteId);
      if (site) out.push(el('div', { className: 'site-head' }, siteCard(site, count(n) + ' · ')));
      else out.push(own('h2', null, (group.name || T('Sans site')) + ' · ' + count(n)));
      if (n) out.push(grid(group.scans.map(id => scanCard(byId.get(id), false))));
    }
  } else {
    if (data.scans.length) out.push(data.view === SHELVES ? shelves(data.scans) : grid(data.scans.map(s => scanCard(s, true))));
    if (data.sites.length) out.push(heading('Mes sites'), grid(data.sites.map(s => siteCard(s, ''))));
  }
  $('library').replaceChildren(...out);
  fillLetters(data.scans);
}

let asked = 0;
async function refresh() {
  const turn = ++asked;
  const next = await window.mp.library({ filter, query: $('search').value });
  if (turn !== asked || !next) return;
  data = next;
  render();
  showSync(data.sync);
  // à la télé, la sélection suit quand la bibliothèque est redessinée
  if (onTv() && !reading && !modal.open && (!padSel || !padSel.isConnected)) padSelect(firstChoice(padItems($('home'))));
}

/* ---------- ouvrir une série ---------- */
async function open(target) {
  const result = await window.mp.open(target);
  if (result && result.choose) choosePlace(result.choose);
}

function choosePlace(choice) {
  const option = (label, spot, other) => {
    const node = button('', async () => { closeDialog(); await window.mp.choosePlace(choice.id, other); }, { className: 'place' });
    node.append(el('strong', null, label), own('span', null, spot.page),
      el('span', { className: 'muted' }, [spot.where ? T(spot.where) : '', spot.updated ? ago(spot.updated) : ''].filter(Boolean).join(' · ')));
    return node;
  };
  openDialog(box => box.append(el('h3', null, T('Où reprendre « {title} » ?', { title: choice.title })),
    el('div', { className: 'places' }, option('Ici, sur ce PC', choice.here, false),
      option(T('Là où tu étais sur : {device}', { device: choice.other.device }), choice.other, true)),
    actions(button('Annuler', closeDialog))));
}

/* ---------- synchronisation Koofr ---------- */
const clock = time => new Date(time).toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' });
const day = time => new Date(time).toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long' }) + ' · ' + clock(time);
let syncInfo = null;

function syncText(info) {
  if (!info || !info.configured) return '';
  if (info.state === 'offline' || info.state === 'error') return T(info.message);
  if (info.state === 'syncing' && !info.lastSync) return T('Synchronisation…');
  if (!info.lastSync) return T('Synchronisation activée');
  return '✓ ' + (Date.now() - info.lastSync < 86400000 ? T('Synchronisé à {t}', { t: clock(info.lastSync) }) : T('Synchronisé le {t}', { t: day(info.lastSync) }));
}

function showSync(info) {
  if (!info) return;
  syncInfo = info;
  const line = $('sync-status');
  line.textContent = syncText(info);
  line.hidden = !line.textContent;
  line.classList.toggle('problem', info.state === 'error');
  const live = $('sync-live');
  if (live) live.textContent = syncText(info);
}

const field = (label, props) => el('label', { className: 'field' }, el('span', null, label), el('input', props));

function syncDialog() {
  openDialog(box => (syncInfo && syncInfo.configured ? syncSettings(box) : syncForm(box)), () => refresh());
}

function syncForm(box) {
  const user = field('Adresse e-mail du compte Koofr', { name: 'user', type: 'email', autocomplete: 'off' });
  const password = field('Mot de passe d\'application (créé dans Koofr)', { name: 'password', type: 'password', autocomplete: 'off' });
  const phrase = field('Phrase secrète, la même sur tous tes appareils', { name: 'phrase', type: 'password', autocomplete: 'off' });
  const server = field('Adresse WebDAV du serveur', { name: 'server', value: syncInfo && !syncInfo.koofr ? syncInfo.server : '', placeholder: 'https://app.koofr.net/dav/Koofr' });
  const shown = el('input', { type: 'checkbox', onchange: e => {
    for (const f of [password, phrase]) f.querySelector('input').type = e.target.checked ? 'text' : 'password';
  } });
  const error = el('p', { className: 'error', hidden: true });
  const submit = el('button', { type: 'submit', className: 'primary' }, 'Activer');
  const forgot = button('Phrase oubliée : repartir de ce PC', () => send(true), { className: 'left', hidden: true });
  const form = el('form', { method: 'dialog' });
  async function send(replace) {
    const value = f => f.querySelector('input').value;
    submit.disabled = forgot.disabled = true;
    submit.textContent = 'Connexion…';
    error.hidden = true;
    const result = await window.mp.syncSetup({ user: value(user), password: value(password), phrase: value(phrase), server: value(server), replace });
    submit.disabled = forgot.disabled = false;
    submit.textContent = 'Activer';
    if (result.error) {
      error.textContent = result.error;
      error.hidden = false;
      forgot.hidden = result.code !== 'phrase';
      return;
    }
    closeDialog();
    toast('Synchronisation activée');
  }
  form.onsubmit = e => { e.preventDefault(); send(false); };
  const steps = ['Sur le site koofr.eu, crée un compte gratuit.',
    'Dans Koofr : Préférences → Mot de passe → « Mots de passe d\'application » : crées-en un pour Omni.',
    'Recopie ci-dessous l\'adresse du compte et ce mot de passe.',
    'Invente une phrase secrète et note-la : elle chiffre tes lectures.'];
  form.append(el('h3', null, 'Synchroniser tes lectures'),
    el('p', null, 'Seulement tes lectures et tes sites de lecture. Rien d\'autre d\'Omni n\'est envoyé. Chez toi, le QR code suffit.'),
    el('details', null, el('summary', null, 'Comment faire ?'), el('ol', null, ...steps.map(s => el('li', null, s)))),
    user, password, phrase, el('label', { className: 'check' }, shown, 'Afficher ce que je tape'),
    el('details', { open: !!syncInfo && !syncInfo.koofr }, el('summary', null, 'Autre serveur que Koofr'), server),
    el('p', { className: 'note' }, syncInfo && syncInfo.vault === false ? 'Jamais réaffichés. Le trousseau du système manque : ils sont seulement brouillés sur cet ordinateur.' : 'Gardés chiffrés sur ce PC, jamais réaffichés.'),
    error,
    actions(forgot, button('Sauvegardes…', () => then(backupsDialog)), button('Annuler', closeDialog), submit));
  box.append(form);
  setTimeout(() => user.querySelector('input').focus(), 0);
}

function syncSettings(box) {
  const info = syncInfo;
  const folder = info.copyTo;
  box.append(el('h3', null, 'Synchronisation'),
    el('p', null, info.koofr ? 'Compte Koofr relié.' : 'Serveur relié.'),
    el('p', { id: 'sync-live' }, syncText(info)),
    el('div', { className: 'list' },
      button('Synchroniser maintenant', async () => showSync(await window.mp.syncNow())),
      button('Sauvegardes et restauration…', () => then(backupsDialog)),
      button(folder ? 'Changer le dossier de copie…' : 'Copier aussi les sauvegardes dans un dossier…',
        async () => { showSync(await window.mp.copyFolder(true)); then(syncDialog); }),
      folder ? button('Ne plus copier dans le dossier', async () => { showSync(await window.mp.copyFolder(false)); then(syncDialog); }) : null,
      button('Désactiver la synchronisation', async () => {
        showSync(await window.mp.syncDisable());
        closeDialog();
        toast('Synchronisation désactivée : tes lectures restent sur ce PC');
      })),
    actions(button('Fermer', closeDialog, { className: 'primary' })));
}

async function backupsDialog() {
  await openDialog(box => {
    const list = el('div', { className: 'list' }, el('p', null, 'Recherche…'));
    box.append(el('h3', null, 'Sauvegardes'),
      el('p', null, 'Restaurer remet les lectures comme elles étaient. Les séries ajoutées depuis sont gardées.'),
      list, actions(button('Fermer', closeDialog)));
    window.mp.backups().then(found => {
      const rows = found.list.map(b => el('div', { className: 'backup' },
        el('div', null, el('strong', null, day(b.time)),
          el('span', { className: 'muted' }, [b.deviceName, count(b.series)].filter(Boolean).join(' · ')),
          own('span', { className: 'muted' }, b.titles.join(', '))),
        button('Restaurer', async () => {
          await window.mp.restore(b.index);
          closeDialog();
          toast('Sauvegarde restaurée');
        }, { className: 'primary' })));
      if (!rows.length) rows.push(el('p', null, 'Aucune sauvegarde pour le moment : la première se fait après une lecture.'));
      if (!found.online) rows.push(el('p', null, 'Hors ligne : seules les sauvegardes de ce PC sont affichées.'));
      list.replaceChildren(...rows);
    });
  }, () => refresh());
}

$('back-media').onclick = () => window.mp.goMedia();
$('add').onclick = () => (data && data.view === BOOKS ? addBooks() : addMenu());
$('sync').onclick = syncDialog;
$('qr').onclick = () => window.mp.phoneQr();
VIEW_BUTTONS.forEach((id, i) => { $(id).onclick = async () => { await window.mp.setView(i); refresh(); }; });
$('search').oninput = () => refresh();
$('sort').onchange = async e => { await window.mp.setSort(Number(e.target.value)); refresh(); };

/* ---------- la lecture ---------- */
$('r-home').onclick = () => window.mp.home();
$('r-back').onclick = () => window.mp.back();
$('r-forward').onclick = () => window.mp.forward();
$('r-reload').onclick = () => window.mp.reload();
$('retry').onclick = () => window.mp.reload();
$('r-column').onclick = () => window.mp.toggleColumn();
$('light').oninput = e => {
  $('light-value').textContent = e.target.value + ' %';
  window.mp.setLight(Number(e.target.value));
};
$('light').onpointerup = () => window.mp.focusPage();
$('r-ads').onclick = () => window.mp.toggleAds();
$('r-send').onclick = () => showPlace(null);
$('r-follow').onclick = async () => {
  const info = await window.mp.followInfo();
  if (!info) return toast('La page n\'est pas encore prête');
  const elsewhere = duplicate => () => choose('Déplacer quel marque-page ici ?',
    info.choices.map(c => ({ label: c.title, notr: true, run: () => window.mp.moveHere(c.id, duplicate) })));
  if (!info.known) {
    askName({
      title: 'Nom de la série', value: info.suggestion, ok: 'Suivre',
      extra: info.choices.length ? { label: 'Série déjà suivie…', run: () => elsewhere(null)() } : null,
      check: { label: 'À lire : pas encore commencée', checked: info.later },
    }, (name, later) => window.mp.follow(name, later));
    return;
  }
  const known = info.known;
  const statuses = (await window.mp.library()).statuses;
  const current = statuses.find(s => s.id === known.status) || statuses[1];
  const list = [
    { label: T('Statut : {s}…', { s: T(current.label) }), run: () => then(() => choose(known.title,
      statuses.map(s => ({ label: (s.id === current.id ? '✓ ' : '') + T(s.label) + ' — ' + T(s.help), run: () => window.mp.setStatus(known.id, s.id) })), true)) },
    { label: 'Renommer', run: () => askName({ title: 'Renommer', value: known.title, ok: 'Enregistrer' },
      name => { if (name) window.mp.renameOpen(known.id, name); }) },
    { label: 'Ne plus suivre', run: () => window.mp.unfollow(known.id) },
  ];
  if (info.movable) list.push({ label: 'C\'est la suite d\'une autre série…', run: elsewhere(known.id) });
  choose(known.title, list, true);
};

$('stage').addEventListener('wheel', e => {
  if (!modal.open && $('error').hidden) window.mp.wheel(e.deltaY, e.clientY);
}, { passive: true });

/* ---------- mode console (1.4.5) : manette ---------- */
let padKeys = { scroll: 'Stick', lb: 'LB', rb: 'RB', y: 'Y', back: 'B', ok: 'A' };
let padSel = null;
const onTv = () => document.body.classList.contains('console');

function setConsole(on, keys) {
  document.body.classList.toggle('console', !!on);
  if (keys) padKeys = Object.assign(padKeys, keys);
  if (!on && padSel) { padSel.classList.remove('padsel'); padSel = null; }
  paintFoot();
}

/** La barre du bas pendant la lecture : la série, où l'on en est, et les boutons. */
function paintFoot() {
  const foot = $('c-foot');
  foot.hidden = !(onTv() && reading);
  if (foot.hidden) return;
  const [title, place] = $('c-foot-title').children;
  if (!title.classList.contains('notice')) title.textContent = (state && state.title) || '';
  place.textContent = state && state.place ? T(state.place) + (state.followed ? ' · ' + T('place enregistrée') : '') : '';
  const hint = (key, label, run) => el('span', { className: 'c-key-hint', onclick: run }, own('b', null, key), el('span', null, label));
  $('c-foot-keys').replaceChildren(
    hint(padKeys.scroll, padKeys.scroll === 'Stick' ? 'Stick : défiler' : 'Défiler'),
    hint(padKeys.lb, 'Chapitre précédent'),
    hint(padKeys.rb, 'Chapitre suivant'),
    hint(padKeys.y, state && state.column ? 'Colonne large' : 'Colonne centrée', () => window.mp.toggleColumn()),
    hint(padKeys.back, 'Fermer', () => window.mp.home()));
}

// Là où la manette se promène : la fenêtre ouverte, la page en échec, ou la bibliothèque.
const padScope = () => (modal.open ? modal : reading ? ($('error').hidden ? null : $('error')) : $('home'));
const padItems = scope => Array.from(scope.querySelectorAll('button:not([disabled]), input, select, [tabindex="0"]'))
  .filter(n => !n.closest('[hidden]') && n.getClientRects().length);
const firstChoice = items => items.find(n => n.closest('#resume')) || items.find(n => n.classList.contains('bbook')) || items.find(n => n.closest('#library')) || items.find(n => n.classList.contains('primary')) || items[0];

function padSelect(node) {
  if (padSel) padSel.classList.remove('padsel');
  padSel = node || null;
  if (!node) return;
  node.classList.add('padsel');
  node.focus({ preventScroll: true });
  node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// 1.4.12 : le clavier à l'écran, pour les champs de la Lecture (adresse d'un site, titre, synchronisation). Les mots de passe sont masqués.
const osk = window.OmniOSK ? window.OmniOSK.create({ doc: document, tr: s => I18N.tr(s) }) : null;
const isTextField = n => !!n && (n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && /^(text|search|url|email|password|number|tel)$/.test(n.type)));
function openKeys(input) {
  const label = input.closest('label');
  window.mp.keyboard(true);
  osk.open({
    title: ((label && label.querySelector('span') && label.querySelector('span').textContent) || input.placeholder || '').slice(0, 60),
    value: input.value, secret: input.type === 'password', layout: /^fr/i.test(I18N.locale()) ? 'azerty' : 'qwerty', parent: modal.open ? modal : null,
    onChange: v => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); },
    onEnter: () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); if (input.form) input.form.requestSubmit(); },
    onClose: () => { window.mp.keyboard(false); if (!input.isConnected) return; input.dispatchEvent(new Event('change', { bubbles: true })); padSelect(input); }
  });
}

function padKey(key) {
  if (osk && osk.isOpen()) { osk.pad(key); return; }
  if (key === 'back') {
    if (modal.open) closeDialog();
    else if (reading) window.mp.home();
    else window.mp.goMedia();
    return;
  }
  const scope = padScope();
  if (!scope) return;
  const items = padItems(scope);
  if (!items.length) return;
  if (!items.includes(padSel)) {
    const at = document.activeElement;   // une fenêtre qui s'ouvre place déjà le curseur dans son champ : A ouvre le clavier tout de suite
    if (key === 'ok' && osk && isTextField(at) && items.includes(at)) { padSelect(at); openKeys(at); return; }
    padSelect(firstChoice(items));
    return;
  }
  if (key === 'y' && padSel.classList.contains('book')) { padSel.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); return; }   // 2.0.1 : options du livre
  if (key === 'ok') {
    if (osk && isTextField(padSel)) { openKeys(padSel); return; }
    if (padSel.tagName === 'SELECT') {
      padSel.selectedIndex = (padSel.selectedIndex + 1) % padSel.options.length;
      padSel.dispatchEvent(new Event('change', { bubbles: true }));
    } else padSel.click();
    return;
  }
  if (!['up', 'down', 'left', 'right'].includes(key)) return;
  const at = window.LudoSpatial.pickNext(items.map(n => n.getBoundingClientRect()), items.indexOf(padSel), key);
  if (at >= 0) padSelect(items[at]);
}

// Le clavier d'un PC branché à la télé suit les mêmes règles (sauf dans une zone de texte).
document.addEventListener('keydown', e => {
  if (!onTv() || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target && e.target.matches('input:not([type="checkbox"]):not([type="radio"]), textarea')) return;
  const key = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Escape: 'back' }[e.key];
  if (!key) return;
  e.preventDefault();
  padKey(key);
});

function showReader(show) {
  reading = show;
  $('home').hidden = show;
  $('reader').hidden = !show;
  $('error').hidden = true;
  $('shot').hidden = true;
  $('toast').hidden = true;
  if (!show) {
    state = null;
    document.body.classList.remove('fullscreen');
    $('r-title').textContent = '';
    $('r-title').classList.remove('notice');
    $('c-foot-title').firstChild.textContent = '';
    $('c-foot-title').firstChild.classList.remove('notice');
  }
  padSel = null;
  paintFoot();
}

/** Les couleurs et la langue choisies dans Omni. */
function applyTheme({ vars, lang, font, console: tv, keys }) {
  setConsole(tv, keys);
  for (const [k, v] of Object.entries(vars || {})) if (/^--[a-z0-9-]+$/.test(k) && v) document.documentElement.style.setProperty(k, v);
  if (font) document.body.style.fontFamily = font;
  if (lang && lang !== I18N.lang()) { I18T.setLang(lang); $('sort').replaceChildren(); refresh(); }
}

window.mp.on(message => {
  if (message.type === 'theme') applyTheme(message);
  else if (message.type === 'sync') showSync(message.info);
  else if (message.type === 'notice') toast(message.kind === 'reads' ? T('Téléphone synchronisé : tes lectures sont à jour.') : T('Téléphone synchronisé.'));
  else if (message.type === 'changed') { if (!reading && !modal.open) refresh(); }
  else if (message.type === 'choose') { if (reading) choosePlace(message.choice); }
  else if (message.type === 'open') { closeDialog(); open({ readId: message.id }); }
  else if (message.type === 'open-reader') { onDialogClose = null; closeDialog(); showReader(true); }
  else if (message.type === 'home') { onDialogClose = null; closeDialog(); showReader(false); refresh(); }
  else if (message.type === 'reader') {
    if (!reading) return;
    state = message;
    if (!$('r-title').classList.contains('notice')) $('r-title').textContent = message.title;
    $('r-follow').textContent = message.followed ? '✓ Suivi' : '+ Suivre';
    $('r-ads').classList.toggle('on', message.filtering);
    $('r-ads').setAttribute('aria-pressed', String(message.filtering));
    $('r-column').classList.toggle('on', message.column);
    $('r-column').setAttribute('aria-pressed', String(message.column));
    $('light').value = String(message.light);
    $('light-value').textContent = message.light + ' %';
    $('r-back').disabled = !message.canGoBack;
    $('r-forward').disabled = !message.canGoForward;
    document.body.classList.toggle('fullscreen', message.fullscreen);
    setConsole(message.console);
  } else if (message.type === 'pad') { if (message.keys) padKeys = Object.assign(padKeys, message.keys); padKey(message.key); }
  else if (message.type === 'keys') { padKeys = Object.assign(padKeys, message.keys); paintFoot(); }
  else if (message.type === 'toast') toast(message.message);
  else if (message.type === 'load-error') {
    onDialogClose = null;
    closeDialog();
    $('error-text').textContent = T(message.lost
      ? 'Pas de connexion ? Dès que le site répondra, la page s\'ouvrira toute seule, à l\'endroit enregistré.'
      : 'Vérifie la connexion, puis réessaie.') + ' (' + message.host + ' : ' + message.message + ')';
    $('error').hidden = false;
    $('shot').hidden = true;
  } else if (message.type === 'load-ok') $('error').hidden = true;
  else if (message.type === 'confirm-leave') {
    let yes = false;
    openDialog(box => box.append(
      el('h3', null, 'Quitter ce site ?'),
      el('p', null, T('La page veut ouvrir {host}. Si tu ne l\'as pas demandé, c\'est sûrement une publicité.', { host: message.host })),
      actions(button('Rester', closeDialog, { className: 'primary' }), button('Ouvrir', () => { yes = true; closeDialog(); }))), () => window.mp.leave(yes))
      .then(opened => { if (!opened) window.mp.leave(false); });
  }
});

refresh();
