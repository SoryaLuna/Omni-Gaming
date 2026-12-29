'use strict';
// Omni pour Android : « Mes livres » (PDF, EPUB, CBZ, CBR), dans l'onglet Lecture. Les fichiers sont gardés par l'application (BookFiles.java),
// la liste, la place et les marque-pages ici (même logique que le PC : lecture/books/meta.js). Seuls les livres cochés partent au PC.
window.OmniPhoneBooks = function (app) {
  const U = window.OmniUI, N = U.N, h = U.h;
  const B = window.OmniBooks, M = window.OmniBookMeta;
  const CHUNK = 1024 * 1024;

  // ---------- la liste ----------
  function index() {
    try { const d = JSON.parse(N.bookIndex() || ''); if (d && Array.isArray(d.books)) { d.settings = d.settings || {}; return d; } } catch (e) { /* liste vide */ }
    return { books: [], settings: {} };
  }
  const saveIndex = d => { if (!N.bookIndexSave(JSON.stringify(d))) U.toast('Impossible d\'enregistrer les livres (mémoire pleine ?).'); };
  const present = () => index().books.filter(b => N.bookSize(b.id) === b.size);
  const sorted = () => present().sort((a, b) => (b.opened || b.added) - (a.opened || a.added));

  // Un fichier déjà copié dans l'application : on le lit morceau par morceau, par le pont (la page principale ne fait aucune requête).
  const source = (id, size) => ({
    size,
    read: async (o, n) => {
      const out = new Uint8Array(Math.max(0, Math.min(n, size - o)));
      for (let at = 0; at < out.length;) {
        const bin = atob(N.bookChunk(id, o + at, Math.min(CHUNK, out.length - at)));
        if (!bin.length) throw new Error('lecture');
        for (let i = 0; i < bin.length; i++) out[at + i] = bin.charCodeAt(i);
        at += bin.length;
      }
      return out;
    }
  });
  async function shrink(bytes, type) {
    const picture = await createImageBitmap(new Blob([bytes], { type }));
    const c = document.createElement('canvas');
    c.width = 240;
    c.height = Math.min(480, Math.max(1, Math.round(picture.height * 240 / picture.width)));
    c.getContext('2d').drawImage(picture, 0, 0, 240, Math.round(picture.height * 240 / picture.width));
    return c.toDataURL('image/jpeg', 0.78);
  }
  // Ce que contient un fichier : format, titre, auteur, couverture. Une erreur avec un code si ce n'est pas un livre lisible.
  async function inspect(id, size, name) {
    const src = source(id, size);
    const format = B.formatOf(await src.read(0, Math.min(2048, size)), name);
    if (!format) throw new B.BookError('format');
    const out = { format, title: B.titleFromName(name), author: '', cover: '' };
    if (format === 'epub') {
      const epub = await B.epubOpen(src);
      if (epub.title) out.title = epub.title;
      out.author = epub.author;
      if (epub.cover) { try { out.cover = await shrink(await epub.read(epub.cover), B.mimeOf(epub.cover)); } catch (e) { /* le titre suffit */ } }
    } else if (format === 'cbz') {
      const entries = await B.zipList(src);
      if (entries.some(e => e.flags & 1)) throw new B.BookError('protected');
      const pages = B.comicPages(entries);
      if (!pages.length) throw new B.BookError('empty');
      try { out.cover = await shrink(await B.zipRead(src, pages[0], 40 * CHUNK), B.mimeOf(pages[0].name)); } catch (e) { /* à la première lecture */ }
    }
    return out;
  }

  async function add() {
    const r = await app.ask(id => N.bookPick(id));
    if (!r.ok || !r.data) return;
    let added = 0, known = 0;
    const failed = [];
    for (const f of JSON.parse(r.data)) {
      if (f.error) { failed.push([f.name, 'damaged']); continue; }
      const d = index();
      if (d.books.some(b => b.id === f.id)) { known++; continue; }
      try {
        const info = await inspect(f.id, f.size, f.name);
        const book = Object.assign(M.fresh(f.id, Date.now()), { title: M.str(info.title, 200), author: M.str(info.author, 200), format: info.format, size: f.size });
        if (M.goodCover(info.cover)) book.cover = info.cover;
        const again = index();
        again.books.push(book);
        saveIndex(again);
        added++;
      } catch (e) {
        N.bookDelete(f.id);
        failed.push([f.name, e && e.code ? e.code : 'damaged']);
      }
    }
    repaint();
    const why = { protected: 'protégé (DRM ou mot de passe)', format: 'format non pris en charge', empty: 'aucune page trouvée', damaged: 'illisible' };
    if (failed.length) {
      U.openSheet([grab(), h('h3', { text: 'Certains fichiers n\'ont pas pu être ajoutés' }),
        h('div', {}, failed.map(([name, code]) => h('p', { class: 'note', text: name + ' : ' + (why[code] || why.damaged) }))),
        h('button', { type: 'button', class: 'btn primary', onclick: () => U.closeSheet() }, 'Fermer')], { label: 'Fichiers refusés' });
    } else if (added) U.toast(added > 1 ? added + ' livres ajoutés.' : 'Livre ajouté.');
    else if (known) U.toast('Ces livres sont déjà sur le téléphone.');
  }

  // ---------- l'écran ----------
  const grab = () => h('i', { class: 'grab', 'aria-hidden': 'true' });
  let parts = null;

  function cover(b) {
    const el = h('span', { class: 'cover bcover', style: 'background:' + U.colorOf(b.title) }, h('b', { text: b.title }),
      h('em', { class: 'fmt', text: b.format.toUpperCase() }));
    if (M.goodCover(b.cover)) { el.classList.add('has-img'); el.append(h('img', { alt: '', src: b.cover })); }
    return el;
  }
  const percent = b => Math.round((b.ratio || 0) * 100);
  const sending = () => new Set(index().settings.send || []);

  function paint(results, query) {
    parts = { results, query };
    results.textContent = '';
    const all = sorted();
    if (!all.length) {
      results.append(h('div', { class: 'empty' }, 'Ajoute des livres PDF, EPUB, CBZ ou CBR : Omni retient ta page et tes marque-pages. Les fichiers protégés ne s\'ouvrent pas.',
        h('button', { type: 'button', class: 'btn primary', id: 'book-add', onclick: add }, 'Ajouter des livres'),
        h('button', { type: 'button', class: 'btn', onclick: () => app.scan() }, 'Recevoir ceux du PC (QR code)')));
      return;
    }
    const q = String(query || '').trim().toLowerCase();
    const list = all.filter(b => !q || (b.title + ' ' + (b.author || '')).toLowerCase().includes(q));
    const marked = sending();
    results.append(h('div', { class: 'grid shelf bgrid' }, list.map(b => h('button', { type: 'button', class: 'tile btile', 'data-book': b.id, onclick: () => sheet(b.id) },
      cover(b), h('span', { class: 'bmeter' }, h('i', { style: 'width:' + percent(b) + '%' })),
      h('small', { text: (marked.has(b.id) ? '↑ ' : '') + (percent(b) ? percent(b) + ' %' : 'à lire') })))));
    results.append(h('div', { class: 'stack' },
      h('button', { type: 'button', class: 'btn', id: 'book-send', onclick: choose }, marked.size ? 'Livres à envoyer (' + marked.size + ')' : 'Choisir les livres à envoyer')));
  }
  function repaint() { if (parts && parts.results.isConnected) paint(parts.results, parts.query); }

  function sheet(id) {
    const b = present().find(x => x.id === id);
    if (!b) return repaint();
    const marked = sending().has(id);
    U.openSheet([grab(),
      h('div', { class: 'fiche-head' }, h('span', { class: 'rcov' }, cover(b)),
        h('div', { class: 't' }, h('h3', { text: b.title }), b.author ? h('span', { class: 'sub', text: b.author }) : null,
          h('span', { class: 'sub', text: b.format.toUpperCase() + ' · ' + (percent(b) ? percent(b) + ' % lu' : 'pas encore commencé') }),
          (b.marks || []).length ? h('span', { class: 'sub', text: b.marks.length + ' marque-page(s)' }) : null)),
      h('button', { type: 'button', class: 'btn primary', onclick: () => { U.closeSheet(true); N.bookOpen(b.id); } }, percent(b) ? 'Reprendre la lecture' : 'Lire'),
      h('button', { type: 'button', class: 'btn', onclick: () => { toggle(id, !marked); U.closeSheet(); repaint(); } }, marked ? 'Ne plus envoyer' : 'Envoyer au prochain échange'),
      h('button', { type: 'button', class: 'btn danger', onclick: () => remove(b) }, 'Retirer du téléphone')], { className: 'fiche', label: b.title });
  }
  function toggle(id, on) {
    const d = index();
    const send = new Set(d.settings.send || []);
    if (on) send.add(id); else send.delete(id);
    d.settings.send = [...send];
    saveIndex(d);
  }
  function choose() {
    const list = sorted();
    const picked = sending();
    const boxes = list.map(b => {
      const input = h('input', { type: 'checkbox', checked: picked.has(b.id), onchange: e => toggle(b.id, e.target.checked) });
      return h('label', { class: 'check' }, input, h('span', { text: b.title + ' (' + b.format.toUpperCase() + ')' }));
    });
    U.openSheet([grab(), h('h3', { text: 'Livres à envoyer' }),
      h('p', { class: 'hint', text: 'Coche les livres, puis fais un échange par QR code (avec le PC ou un autre appareil Android). Un livre déjà en face n\'est pas renvoyé.' }),
      h('div', { class: 'bchecks' }, boxes),
      h('button', { type: 'button', class: 'btn primary', onclick: () => { U.closeSheet(true); app.scan(); } }, 'Scanner le QR code'),
      h('button', { type: 'button', class: 'btn', onclick: () => { U.closeSheet(); repaint(); } }, 'Fermer')], { label: 'Livres à envoyer', onClose: repaint });
  }
  function remove(b) {
    U.openSheet([grab(), h('h3', { text: 'Retirer « ' + b.title + ' » du téléphone ?' }),
      h('p', { class: 'hint', text: 'La copie gardée par Omni et ses marque-pages sont supprimés.' }),
      h('button', { type: 'button', class: 'btn primary', onclick: () => {
        const d = index();
        d.books = d.books.filter(x => x.id !== b.id);
        d.settings.send = (d.settings.send || []).filter(x => x !== b.id);
        saveIndex(d);
        N.bookDelete(b.id);
        U.closeSheet();
        repaint();
      } }, 'Retirer'),
      h('button', { type: 'button', class: 'btn', onclick: () => U.closeSheet() }, 'Annuler')], { label: 'Retirer' });
  }

  // ---------- l'échange avec le PC ----------
  /** Ce qu'on annonce au PC : tous les livres (place, marque-pages) et ceux qu'on veut lui envoyer. */
  function demand() {
    const list = present();
    const marked = sending();
    return {
      list: list.map(b => ({ id: b.id, pos: b.pos, posAt: b.posAt || 0, ratio: b.ratio || 0, marks: b.marks || [], removedMarks: b.removedMarks || {} })),
      offer: list.filter(b => marked.has(b.id)).map(M.metaOf)
    };
  }
  // La place et les marque-pages réunis par le PC.
  function applyMerged(merged) {
    const d = index();
    let changed = false;
    for (const b of d.books) if (merged && merged[b.id] && M.merge(b, merged[b.id])) changed = true;
    if (changed) saveIndex(d);
  }
  /** Les morceaux : les livres du PC arrivent, les livres cochés partent. exchange(demande) → la réponse du PC ; progress(fait, total, titre). */
  async function transfer(plan, exchange, progress) {
    if (!plan) return { got: 0, sent: 0, failed: 0 };
    applyMerged(plan.merged);
    const chunk = Math.min(CHUNK, plan.chunk || CHUNK);
    const incoming = (plan.send || []).filter(m => M.ID.test(m.id) && B.FORMATS.includes(m.format) && m.size > 0);
    const mine = new Map(present().map(b => [b.id, b]));
    const outgoing = (plan.want || []).filter(w => mine.has(w.id));
    const total = incoming.reduce((n, m) => n + m.size, 0) + outgoing.reduce((n, w) => n + mine.get(w.id).size, 0);
    let done = 0, got = 0, sent = 0, failed = 0, lost = false;
    const delivered = new Set(Object.keys(plan.merged || {}));   // déjà sur le PC
    for (const meta of incoming) {
      if (lost) break;
      let at = Math.max(0, N.bookPartSize(meta.id));
      done += at;
      while (at < meta.size) {
        const r = await exchange({ get: meta.id, at });
        if (!r) lost = true;
        if (!r || r.error || r.at !== at || !r.data) break;
        const next = N.bookAppend(meta.id, at, r.data);
        if (next <= at) break;
        done += next - at;
        at = next;
        progress(done, total, meta.title);
      }
      if (at >= meta.size && N.bookFinish(meta.id)) {
        const d = index();
        if (!d.books.some(b => b.id === meta.id)) {
          const book = Object.assign(M.fresh(meta.id, Date.now()), { title: M.str(meta.title, 200), author: M.str(meta.author, 200), format: meta.format, size: meta.size });
          M.merge(book, meta);
          d.books.push(book);
          saveIndex(d);
        }
        got++;
      } else failed++;
    }
    for (const w of outgoing) {
      if (lost) break;
      const b = mine.get(w.id);
      let at = Math.max(0, Math.min(b.size, Number(w.at) || 0));
      done += at;
      let tries = 0;
      while (at < b.size && tries < 3) {
        const data = N.bookChunk(b.id, at, chunk);
        if (!data) break;
        const r = await exchange({ put: b.id, at, data });
        if (!r) lost = true;
        if (!r || r.error) break;
        if (r.next <= at) { tries++; at = r.next; continue; }
        done += r.next - at;
        at = r.next;
        progress(done, total, b.title);
      }
      if (at >= b.size) { sent++; delivered.add(b.id); } else failed++;
    }
    const d = index();
    d.settings.send = (d.settings.send || []).filter(id => !delivered.has(id));
    saveIndex(d);
    if (!lost && (incoming.length || outgoing.length)) await exchange({ done: true });
    return { got, sent, failed: failed + (lost ? incoming.length + outgoing.length - got - sent - failed : 0) };
  }

  // ---------- quand cet appareil affiche le QR code (2.0.1) ----------
  /** Comme core/bookshare.js sur PC : les livres cochés ici partent, ceux cochés en face arrivent ; un livre des deux côtés n'est jamais renvoyé. */
  function host(theirs, progress) {
    const list = (theirs && Array.isArray(theirs.list) ? theirs.list : []).filter(e => e && M.ID.test(e.id)).slice(0, 2000);
    const offer = (theirs && Array.isArray(theirs.offer) ? theirs.offer : []).filter(m => m && M.ID.test(m.id) && B.FORMATS.includes(m.format)
      && Number.isInteger(m.size) && m.size > 0 && m.size <= 2 * 1024 * 1024 * 1024).slice(0, 2000);
    const mine = new Map(present().map(b => [b.id, b]));
    const d = index();
    const merged = {};
    for (const e of list) {
      const b = mine.has(e.id) && d.books.find(x => x.id === e.id);
      if (!b) continue;
      M.merge(b, e);
      const m = M.metaOf(b);
      merged[b.id] = { pos: m.pos, posAt: m.posAt, ratio: m.ratio, marks: m.marks, removedMarks: m.removedMarks };
    }
    saveIndex(d);
    const onThem = new Set(list.map(e => e.id));
    const picked = sending();
    const send = [...picked].filter(id => mine.has(id) && !onThem.has(id)).map(id => M.metaOf(mine.get(id)));
    const wanted = offer.filter((m, i, all) => !mine.has(m.id) && all.findIndex(x => x.id === m.id) === i);
    const sizes = new Map(send.concat(wanted).map(m => [m.id, m.size]));
    const total = [...sizes.values()].reduce((n, v) => n + v, 0);
    const moved = new Map();
    const tell = title => { if (progress) progress([...moved.values()].reduce((n, v) => n + v, 0), total, title); };
    let got = 0;
    const sent = new Set();
    const plan = { send, want: wanted.map(m => ({ id: m.id, at: Math.max(0, N.bookPartSize(m.id)) })), merged, chunk: CHUNK };
    function handle(r) {
      if (!r || typeof r !== 'object') return { error: 'fini' };
      if (r.done) {
        const x = index();
        x.settings.send = (x.settings.send || []).filter(id => !sent.has(id) && !onThem.has(id));
        saveIndex(x);
        return { ok: true, got, sent: sent.size };
      }
      if (typeof r.get === 'string') {
        const meta = send.find(m => m.id === r.get), at = Number(r.at);
        if (!meta || !Number.isInteger(at) || at < 0 || at >= meta.size) return { error: 'refus' };
        const data = N.bookChunk(meta.id, at, Math.min(CHUNK, meta.size - at));
        if (!data) return { error: 'refus' };
        const next = at + Math.floor(data.length * 3 / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
        moved.set(meta.id, next);
        if (next >= meta.size) sent.add(meta.id);
        tell(meta.title);
        return { id: meta.id, at, size: meta.size, data };
      }
      if (typeof r.put === 'string') {
        const meta = wanted.find(m => m.id === r.put);
        if (!meta || typeof r.data !== 'string' || r.data.length > CHUNK * 2) return { error: 'refus' };
        const have = Math.max(0, N.bookPartSize(meta.id));
        if (Number(r.at) !== have) return { id: meta.id, next: have };
        const next = N.bookAppend(meta.id, have, r.data);
        if (next <= have) return { error: 'refus' };
        moved.set(meta.id, next);
        tell(meta.title);
        if (next < meta.size) return { id: meta.id, next };
        if (!N.bookFinish(meta.id)) return { id: meta.id, error: 'abime' };
        const x = index();
        if (!x.books.some(b => b.id === meta.id)) {
          const book = Object.assign(M.fresh(meta.id, Date.now()), { title: M.str(meta.title, 200), author: M.str(meta.author, 200), format: meta.format, size: meta.size });
          M.merge(book, meta);
          x.books.push(book);
          saveIndex(x);
        }
        got++;
        return { id: meta.id, next, done: true };
      }
      return { error: 'refus' };
    }
    return { plan, handle };
  }

  return { paint, repaint, add, demand, transfer, host, count: () => present().length };
};
