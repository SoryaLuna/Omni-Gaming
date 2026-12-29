// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 : sur Android, le lecteur de livres garde la place et les marque-pages lui-même (dans la liste des livres du téléphone, avec la même
// logique que le PC, meta.js) ; l'application ne fait que lire le fichier et la liste (« OmniBookNative », voir BookActivity). Sur PC, preload.js.
(function () {
  'use strict';
  if (window.bookHost || !window.OmniBookNative) return;
  const N = window.OmniBookNative, M = window.OmniBookMeta;
  const id = N.id();
  function readIndex() {
    try { const d = JSON.parse(N.index() || ''); if (d && Array.isArray(d.books)) { d.settings = d.settings || {}; return d; } } catch (e) { /* liste vide */ }
    return { books: [], settings: {} };
  }
  // Relire avant d'écrire : la liste peut avoir changé (échange avec le PC).
  function update(change) {
    const d = readIndex();
    const b = d.books.find(x => x.id === id);
    if (!b) return null;
    const result = change(b, d);
    N.saveIndex(JSON.stringify(d));
    return result;
  }
  const newId = () => 'a' + Array.from(crypto.getRandomValues(new Uint8Array(8)), v => v.toString(16).padStart(2, '0')).join('');

  window.bookHost = {
    open: async () => {
      const d = readIndex();
      const b = d.books.find(x => x.id === id);
      if (!b) return null;
      update(x => { x.opened = Date.now(); });
      return { title: b.title, format: b.format, size: b.size, pos: b.pos, marks: b.marks || [], light: d.settings.light || 100, ambiance: d.settings.ambiance || '', hasCover: !!b.cover, lang: N.lang() };
    },
    read: async (offset, length) => {
      const r = await fetch('/livre/data?id=' + id + '&o=' + Math.floor(offset) + '&n=' + Math.floor(length), { cache: 'no-store' });
      if (!r.ok) throw new Error('lecture');
      return new Uint8Array(await r.arrayBuffer());
    },
    save: (pos, ratio) => update(b => M.savePos(b, pos, ratio, Date.now())),
    mark: async mark => update(b => M.addMark(b, mark, newId(), Date.now())),
    unmark: async markId => update(b => M.removeMark(b, markId, Date.now())),
    cover: url => update(b => { if (M.goodCover(url)) b.cover = url; }),
    light: level => { const d = readIndex(); d.settings.light = level; N.saveIndex(JSON.stringify(d)); },
    ambiance: name => { const d = readIndex(); d.settings.ambiance = name; N.saveIndex(JSON.stringify(d)); },
    close: () => N.close(),
    onKey: fn => { window.omniBookKey = fn; }
  };
})();
