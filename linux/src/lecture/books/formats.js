// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 (demandé) : les livres en fichiers (PDF, EPUB, CBZ, CBR). Reconnaître un fichier, lire une archive ZIP morceau par morceau (sans tout charger),
// comprendre la structure d'un EPUB, repérer une phrase. Le même code sert au programme du PC, au lecteur du PC et à celui d'Android.
// Les fichiers protégés (DRM) ne sont jamais ouverts : Omni le dit, et ne cherche pas à contourner la protection.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./vendor/fflate.js'));
  else root.OmniBooks = factory(root.fflate);
})(typeof self !== 'undefined' ? self : this, function (fflate) {
  'use strict';

  const FORMATS = ['pdf', 'epub', 'cbz', 'cbr'];
  const MAX_ENTRY = 200 * 1024 * 1024;   // une page ou un chapitre plus gros que ça n'est pas un livre
  const MAX_ENTRIES = 100000;

  class BookError extends Error {
    constructor(code, message) { super(message || code); this.code = code; }
  }

  const extOf = name => { const m = /\.([a-z0-9]+)$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
  const latin = (b, from, to) => String.fromCharCode.apply(null, b.subarray(from, to));

  // ---------- reconnaître ----------
  // head : les premiers octets (au moins 1 Ko). → 'pdf' | 'epub' | 'cbz' | 'cbr' | '' (pas un livre qu'Omni sait ouvrir).
  function formatOf(head, name) {
    const ext = extOf(name);
    if (latin(head, 0, Math.min(1024, head.length)).indexOf('%PDF-') >= 0 && ext !== 'epub') return 'pdf';
    if (head[0] === 0x50 && head[1] === 0x4b && (head[2] === 3 || head[2] === 5)) {
      if (ext === 'epub' || latin(head, 30, 58) === 'mimetypeapplication/epub+zip') return 'epub';
      return ext === 'cbz' || ext === 'cbr' || ext === 'zip' ? 'cbz' : '';   // certains « .cbr » sont en réalité des ZIP
    }
    if (latin(head, 0, 6) === 'Rar!\x1a\x07') return ext === 'cbr' || ext === 'cbz' || ext === 'rar' ? 'cbr' : '';
    return '';
  }
  const titleFromName = name => String(name || '').replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Livre';

  // ---------- ZIP ----------
  // src : { size, read(offset, length) → Promise<Uint8Array> }
  const u16 = (b, i) => b[i] | (b[i + 1] << 8);
  const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  const u64 = (b, i) => u32(b, i) + u32(b, i + 4) * 4294967296;
  const utf8 = b => new TextDecoder('utf-8').decode(b);

  async function zipList(src) {
    const tailLen = Math.min(src.size, 65557 + 20);
    const tail = await src.read(src.size - tailLen, tailLen);
    let at = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { at = i; break; }
    if (at < 0) throw new BookError('damaged');
    let count = u16(tail, at + 10), size = u32(tail, at + 12), offset = u32(tail, at + 16);
    if ((count === 0xffff || size === 0xffffffff || offset === 0xffffffff) && at >= 20 && u32(tail, at - 20) === 0x07064b50) {
      const big = await src.read(u64(tail, at - 20 + 8), 56);
      if (u32(big, 0) !== 0x06064b50) throw new BookError('damaged');
      count = u64(big, 32); size = u64(big, 40); offset = u64(big, 48);
    }
    if (count > MAX_ENTRIES || size > 64 * 1024 * 1024 || offset + size > src.size) throw new BookError('damaged');
    const cd = await src.read(offset, size);
    const out = [];
    for (let p = 0, n = 0; n < count && p + 46 <= cd.length; n++) {
      if (u32(cd, p) !== 0x02014b50) throw new BookError('damaged');
      const flags = u16(cd, p + 8), method = u16(cd, p + 10);
      let csize = u32(cd, p + 20), usize = u32(cd, p + 24), local = u32(cd, p + 42);
      const nameLen = u16(cd, p + 28), extraLen = u16(cd, p + 30), commentLen = u16(cd, p + 32);
      const name = utf8(cd.subarray(p + 46, p + 46 + nameLen));
      for (let x = p + 46 + nameLen, end = x + extraLen; x + 4 <= end;) {   // ZIP64 : les vraies tailles
        const id = u16(cd, x), len = u16(cd, x + 2);
        if (id === 1) {
          let q = x + 4;
          if (usize === 0xffffffff) { usize = u64(cd, q); q += 8; }
          if (csize === 0xffffffff) { csize = u64(cd, q); q += 8; }
          if (local === 0xffffffff) local = u64(cd, q);
        }
        x += 4 + len;
      }
      out.push({ name, method, flags, csize, usize, local });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  async function zipRead(src, entry, max) {
    const limit = max || MAX_ENTRY;
    if (entry.flags & 1) throw new BookError('protected');
    if (entry.usize > limit || entry.csize > limit) throw new BookError('damaged');
    const head = await src.read(entry.local, 30);
    if (u32(head, 0) !== 0x04034b50) throw new BookError('damaged');
    const data = await src.read(entry.local + 30 + u16(head, 26) + u16(head, 28), entry.csize);
    if (entry.method === 0) return data;
    if (entry.method !== 8) throw new BookError('damaged');
    try { return fflate.inflateSync(data, { out: new Uint8Array(entry.usize) }); } catch (e) { throw new BookError('damaged'); }
  }

  // ---------- pages d'une bande dessinée ----------
  const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
  const naturalCompare = (a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
  const isImage = name => /\.(jpe?g|png|gif|webp|bmp|avif)$/i.test(name);
  const isHidden = name => /(^|\/)(__MACOSX\/|\.)/.test(name) || /(^|\/)thumbs\.db$/i.test(name);
  const comicPages = entries => entries.filter(e => isImage(e.name) && !isHidden(e.name)).sort((a, b) => naturalCompare(a.name, b.name));
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml', css: 'text/css' };
  const mimeOf = name => MIME[extOf(name)] || 'application/octet-stream';

  // ---------- EPUB ----------
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
  const decodeEntities = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; }
    return Object.prototype.hasOwnProperty.call(ENT, e) ? ENT[e] : m;
  });
  // Les balises « nom » (avec ou sans préfixe) d'un XML : leurs attributs.
  function tags(xml, name) {
    const out = [];
    const re = new RegExp('<(?:[\\w.-]+:)?' + name + '(?=[\\s/>])([^>]*)>', 'g');
    let m;
    while ((m = re.exec(xml))) {
      const attrs = {};
      const at = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let a;
      while ((a = at.exec(m[1]))) attrs[a[1]] = decodeEntities(a[2] !== undefined ? a[2] : a[3]);
      out.push(attrs);
    }
    return out;
  }
  function textOf(xml, name) {
    const m = new RegExp('<(?:[\\w.-]+:)?' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?' + name + '>').exec(xml);
    return m ? decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  }
  // Chemin d'un fichier de l'archive, à partir du dossier « base » (jamais en dehors de l'archive).
  function resolvePath(base, href) {
    let h = String(href || '').split('#')[0].split('?')[0];
    try { h = decodeURIComponent(h); } catch (e) { /* tel quel */ }
    const parts = h.startsWith('/') ? [] : base.split('/').slice(0, -1);
    for (const p of h.split('/')) {
      if (p === '' || p === '.') continue;
      if (p === '..') parts.pop(); else parts.push(p);
    }
    return parts.join('/');
  }
  // Seules les polices « embrouillées » (IDPF, Adobe) sont admises dans encryption.xml : tout autre chiffrement, c'est une protection.
  const FONT_ONLY = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'];
  const encryptionBlocks = xml => tags(xml, 'EncryptionMethod').some(m => !FONT_ONLY.includes(m.Algorithm || ''));

  // 2.0.2 : les titres des chapitres, lus dans la table des matières du livre (EPUB 3 « nav », sinon EPUB 2 « NCX »).
  const plain = html => decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 200);
  async function epubToc(text, items) {
    const out = {};
    const keep = (base, href, label) => {
      const path = href ? resolvePath(base, decodeEntities(href).split('#')[0] || '') : '';
      const title = plain(label);
      if (path && title && !Object.prototype.hasOwnProperty.call(out, path)) out[path] = title;
    };
    const all = [...items.values()];
    const nav = all.find(i => /(^|\s)nav(\s|$)/.test(i.props));
    const ncx = all.find(i => i.type === 'application/x-dtbncx+xml');
    try {
      if (nav) {
        const doc = await text(nav.path);
        const block = (/<nav\b[^>]*\btype\s*=\s*["']toc["'][^>]*>([\s\S]*?)<\/nav>/i.exec(doc) || [])[1] || doc;
        for (const m of block.matchAll(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) keep(nav.path, m[2], m[3]);
      }
      if (ncx && !Object.keys(out).length) {
        const doc = await text(ncx.path);
        for (const m of doc.matchAll(/<navLabel\b[^>]*>\s*<text\b[^>]*>([\s\S]*?)<\/text>\s*<\/navLabel>\s*<content\b[^>]*?\bsrc\s*=\s*(["'])(.*?)\2/gi)) keep(ncx.path, m[3], m[1]);
      }
    } catch (e) { /* pas de table des matières lisible : le numéro du chapitre suffit */ }
    return out;
  }

  async function epubOpen(src) {
    const entries = await zipList(src);
    const byName = new Map(entries.map(e => [e.name, e]));
    const read = async path => { const e = byName.get(path); if (!e) throw new BookError('damaged'); return zipRead(src, e, 40 * 1024 * 1024); };
    const text = async path => utf8(await read(path));
    const container = await text('META-INF/container.xml');
    const rootfile = tags(container, 'rootfile').find(r => r['full-path']);
    if (!rootfile) throw new BookError('damaged');
    if (byName.has('META-INF/encryption.xml') && encryptionBlocks(await text('META-INF/encryption.xml'))) throw new BookError('protected');
    const opfPath = rootfile['full-path'];
    const opf = await text(opfPath);
    const items = new Map(tags(opf, 'item').filter(i => i.id && i.href).map(i => [i.id, { id: i.id, path: resolvePath(opfPath, i.href), type: i['media-type'] || '', props: i.properties || '' }]));
    const spine = tags(opf, 'itemref').map(r => items.get(r.idref)).filter(i => i && byName.has(i.path));
    if (!spine.length) throw new BookError('damaged');
    const metaCover = tags(opf, 'meta').find(m => m.name === 'cover' && m.content);
    const all = [...items.values()];
    const cover = all.find(i => /(^|\s)cover-image(\s|$)/.test(i.props)) || (metaCover && items.get(metaCover.content))
      || all.find(i => /^image\//.test(i.type) && /cover|couv/i.test(i.id + ' ' + i.path)) || null;
    const toc = await epubToc(text, items);
    return {
      toc, lang: textOf(opf, 'language'),
      title: textOf(opf, 'title'), author: textOf(opf, 'creator'),
      spine: spine.map(i => ({ path: i.path, type: i.type })),
      cover: cover && /^image\//.test(cover.type) && byName.has(cover.path) ? cover.path : null,
      has: path => byName.has(path), read, text
    };
  }

  // ---------- phrases ----------
  const END = /[.!?…。！？]/;
  // La phrase qui contient la position « offset » : de la fin de la phrase précédente (ou du paragraphe) à la fin de celle-ci.
  function sentenceAt(text, offset) {
    const s = String(text || '');
    if (!s.trim()) return { start: 0, end: 0, text: '' };
    let at = Math.max(0, Math.min(s.length - 1, Math.floor(offset) || 0));
    while (at < s.length - 1 && /\s/.test(s[at])) at++;
    const boundary = i => s[i] === '\n' || (END.test(s[i]) && (i + 1 >= s.length || /[\s"'»”’)\]]/.test(s[i + 1])));
    let start = at;
    while (start > 0 && !boundary(start - 1)) start--;
    let end = at;
    while (end < s.length && !boundary(end)) end++;
    if (end < s.length && s[end] !== '\n') { end++; while (end < s.length && /["'»”’)\]]/.test(s[end])) end++; }
    while (start < end && /[\s"'»”’)\]]/.test(s[start])) start++;
    const out = s.slice(start, end).replace(/\s+/g, ' ').trim();
    return { start, end, text: out.length > 300 ? out.slice(0, 299).trimEnd() + '…' : out };
  }

  // Part du livre déjà lue (0 à 1), pour la barre de progression et la liste.
  function ratioOf(format, pos, total, lengths) {
    if (!pos) return 0;
    let r = 0;
    if (format === 'epub') {
      const all = (lengths || []).reduce((a, b) => a + b, 0);
      if (all) r = ((lengths.slice(0, pos.ch).reduce((a, b) => a + b, 0)) + (pos.off || 0)) / all;
      else if (total) r = (pos.ch || 0) / total;
    } else if (total > 0) r = ((pos.page || 0) + 1) / total;
    return Math.max(0, Math.min(1, r));
  }

  return { FORMATS, BookError, extOf, formatOf, titleFromName, zipList, zipRead, naturalCompare, isImage, isHidden, comicPages, mimeOf,
    decodeEntities, tags, textOf, resolvePath, encryptionBlocks, epubOpen, sentenceAt, ratioOf };
});
