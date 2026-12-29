// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 : la fiche d'un livre (place, marque-pages, couverture) et la façon de réunir celles de deux appareils. Le même code sur PC et sur Android.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniBookMeta = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ID = /^[a-f0-9]{64}$/;
  const MARK_ID = /^[\w-]{6,40}$/;
  const MAX_COVER = 80 * 1024;
  const MAX_MARKS = 500;
  const COVER = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

  const num = (v, min, max) => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min);
  const int = v => Math.floor(num(v, 0, 1e9));
  const str = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
  const goodCover = url => typeof url === 'string' && url.length <= MAX_COVER && COVER.test(url);

  // Une place reçue d'ailleurs (lecteur, autre appareil) : seuls les champs connus, en nombres.
  function cleanPos(p) {
    if (!p || typeof p !== 'object') return null;
    if (Number.isFinite(p.ch)) return { ch: int(p.ch), off: int(p.off) };
    if (Number.isFinite(p.page)) return { page: int(p.page) };
    return null;
  }
  function cleanMark(m) {
    if (!m || typeof m !== 'object') return null;
    const pos = cleanPos(m);
    const id = str(m.id, 40);
    if (!pos || !MARK_ID.test(id)) return null;
    return Object.assign({ id, at: num(m.at, 0, 1e14), text: str(m.text, 300), ratio: num(m.ratio, 0, 1) }, pos);
  }
  const fresh = (id, now) => ({ id, pos: null, posAt: 0, ratio: 0, marks: [], removedMarks: {}, cover: '', added: now, opened: 0 });

  function savePos(b, pos, ratio, now) {
    const p = cleanPos(pos);
    if (!p || JSON.stringify(b.pos) === JSON.stringify(p)) return false;
    b.pos = p; b.posAt = now; b.ratio = num(ratio, 0, 1);
    return true;
  }
  function addMark(b, mark, id, now) {
    const m = cleanMark(Object.assign({}, mark, { id, at: now }));
    b.marks = b.marks || [];
    if (!m || b.marks.length >= MAX_MARKS) return null;
    b.marks.push(m);
    return m;
  }
  function removeMark(b, markId, now) {
    if (!(b.marks || []).some(m => m.id === markId)) return false;
    b.marks = b.marks.filter(m => m.id !== markId);
    b.removedMarks = b.removedMarks || {};
    b.removedMarks[markId] = now;
    return true;
  }
  /** La fiche à donner à l'autre appareil (sans le fichier). */
  function metaOf(b) {
    return { id: b.id, title: b.title, author: b.author || '', format: b.format, size: b.size, pos: b.pos, posAt: b.posAt || 0, ratio: b.ratio || 0,
      marks: b.marks || [], removedMarks: b.removedMarks || {}, cover: b.cover || '' };
  }
  /** La place la plus récente gagne ; les marque-pages s'additionnent, sauf ceux qui ont été retirés d'un côté. → a changé ? */
  function merge(b, remote) {
    if (!b || !remote || typeof remote !== 'object') return false;
    let changed = false;
    const pos = cleanPos(remote.pos);
    const posAt = num(remote.posAt, 0, 1e14);
    if (pos && posAt > (b.posAt || 0)) { b.pos = pos; b.posAt = posAt; b.ratio = num(remote.ratio, 0, 1); changed = true; }
    const gone = Object.assign({}, b.removedMarks);
    for (const [k, v] of Object.entries(remote.removedMarks || {}).slice(0, 2000)) if (MARK_ID.test(k) && !gone[k]) { gone[k] = num(v, 0, 1e14); changed = true; }
    const marks = new Map((b.marks || []).map(m => [m.id, m]));
    for (const raw of Array.isArray(remote.marks) ? remote.marks.slice(0, MAX_MARKS) : []) {
      const m = cleanMark(raw);
      if (m && !marks.has(m.id) && !gone[m.id] && marks.size < MAX_MARKS) { marks.set(m.id, m); changed = true; }
    }
    for (const k of Object.keys(gone)) if (marks.delete(k)) changed = true;
    b.marks = [...marks.values()];
    b.removedMarks = gone;
    if (!b.cover && goodCover(remote.cover)) { b.cover = remote.cover; changed = true; }
    return changed;
  }

  return { ID, MARK_ID, MAX_COVER, MAX_MARKS, num, int, str, goodCover, cleanPos, cleanMark, fresh, savePos, addMark, removeMark, metaOf, merge };
});
