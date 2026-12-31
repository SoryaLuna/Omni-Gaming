// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 (demandé) : la bibliothèque de livres en fichiers (PDF, EPUB, CBZ, CBR) du PC. Chaque livre est copié dans « Livres » sous son empreinte
// (le même livre ajouté deux fois, ou venu du téléphone, n'est rangé qu'une fois), avec sa place, ses marque-pages et sa petite couverture.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const B = require('../lecture/books/formats');

const M = require('../lecture/books/meta');

const { ID, num, int, str, goodCover, cleanPos, cleanMark } = M;
const MAX_SIZE = 2 * 1024 * 1024 * 1024;

// Lit un fichier morceau par morceau, comme le lecteur.
function fileSource(file) {
  const size = fs.statSync(file).size;
  return {
    size,
    read: async (offset, length) => {
      const n = Math.max(0, Math.min(length, size - offset));
      const out = Buffer.alloc(n);
      const fd = await fs.promises.open(file, 'r');
      try { let got = 0; while (got < n) { const r = await fd.read(out, got, n - got, offset + got); if (!r.bytesRead) break; got += r.bytesRead; } } finally { await fd.close(); }
      return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
    }
  };
}
const hashFile = file => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('error', reject).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex')));
});

/** Ce que contient un fichier : { format, title, author } — ou une erreur avec un code ('format', 'protected', 'damaged', 'empty', 'size'). */
async function inspect(file, name) {
  const source = fileSource(file);
  if (!source.size || source.size > MAX_SIZE) throw new B.BookError('size');
  const head = await source.read(0, Math.min(2048, source.size));
  const format = B.formatOf(head, name);
  if (!format) throw new B.BookError('format');
  const out = { format, title: B.titleFromName(name), author: '', size: source.size };
  if (format === 'epub') {
    const epub = await B.epubOpen(source);
    if (epub.title) out.title = epub.title;
    out.author = epub.author;
  } else if (format === 'cbz') {
    const entries = await B.zipList(source);
    if (entries.some(e => e.flags & 1)) throw new B.BookError('protected');
    if (!B.comicPages(entries).length) throw new B.BookError('empty');
  } else if (format === 'pdf') {
    // Un PDF chiffré annonce /Encrypt à la fin : on prévient avant de le copier (le lecteur vérifie aussi).
    const tail = await source.read(Math.max(0, source.size - 4096), 4096);
    if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(Buffer.from(tail).toString('latin1'))) throw new B.BookError('protected');
  }
  return out;
}

function createBookStore({ dir, now = () => Date.now() }) {
  const indexFile = path.join(dir, 'livres.json');
  let data = null;
  const fileOf = book => path.join(dir, book.id + '.' + book.format);

  function load() {
    if (data) return data;
    try { data = JSON.parse(fs.readFileSync(indexFile, 'utf8')); } catch (e) {
      if (fs.existsSync(indexFile)) fs.renameSync(indexFile, indexFile + '.illisible-' + now());
      data = null;
    }
    if (!data || !Array.isArray(data.books)) data = { version: 1, books: [], settings: {} };
    data.books = data.books.filter(b => b && ID.test(b.id) && B.FORMATS.includes(b.format));
    data.settings = data.settings || {};
    return data;
  }
  function save() {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = indexFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, indexFile);
  }
  const find = id => load().books.find(b => b.id === id) || null;
  const copy = o => JSON.parse(JSON.stringify(o));
  const need = id => { const b = find(id); if (!b) throw new B.BookError('missing'); return b; };

  const api = {
    dir,
    inspect,
    /** Les livres présents (le plus récemment ouvert d'abord). */
    list() {
      return load().books.filter(b => fs.existsSync(fileOf(b)))
        .sort((a, b) => (b.opened || b.added) - (a.opened || a.added)).map(copy);
    },
    get(id) { const b = find(id); return b && fs.existsSync(fileOf(b)) ? copy(b) : null; },
    file(id) { return fileOf(need(id)); },

    /** Ajoute un fichier choisi sur le PC. → { book, duplicate } */
    async add(source, name) {
      const fileName = name || path.basename(source);
      const info = await inspect(source, fileName);
      const id = await hashFile(source);
      const known = find(id);
      if (known && fs.existsSync(fileOf(known))) return { book: copy(known), duplicate: true };
      fs.mkdirSync(dir, { recursive: true });
      const book = known || M.fresh(id, now());
      Object.assign(book, { title: str(info.title, 200), author: str(info.author, 200), format: info.format, size: info.size });
      const target = fileOf(book);
      await fs.promises.copyFile(source, target + '.part');
      fs.renameSync(target + '.part', target);
      if (!known) load().books.push(book);
      save();
      return { book: copy(book), duplicate: false };
    },

    remove(id) {
      const b = find(id);
      if (!b) return false;
      fs.rmSync(fileOf(b), { force: true });
      data.books = data.books.filter(x => x !== b);
      data.settings.send = (data.settings.send || []).filter(x => x !== id);
      save();
      return true;
    },

    opened(id) { need(id).opened = now(); save(); },

    async read(id, offset, length) {
      return fileSource(fileOf(need(id))).read(int(offset), Math.min(int(length), 16 * 1024 * 1024));
    },

    savePos(id, pos, ratio) {
      const b = find(id);
      if (!b || !M.savePos(b, pos, ratio, now())) return false;
      save();
      return true;
    },

    addMark(id, mark) {
      const b = find(id);
      const m = b && M.addMark(b, mark, 'm' + crypto.randomBytes(8).toString('hex'), now());
      if (!m) return null;
      save();
      return copy(m);
    },

    removeMark(id, markId) {
      const b = find(id);
      if (!b || !M.removeMark(b, markId, now())) return false;
      save();
      return true;
    },

    setCover(id, url) {
      const b = find(id);
      if (!b || !goodCover(url)) return false;
      b.cover = url;
      save();
      return true;
    },

    settings() { return copy(load().settings); },
    set(key, value) {
      load();
      if (key === 'light') data.settings.light = Math.round(num(Number(value), 20, 100));
      else if (key === 'ambiance' && ['papier', 'sepia', 'nuit'].includes(value)) data.settings.ambiance = value;
      else if (key === 'send') data.settings.send = (Array.isArray(value) ? value : []).filter(x => ID.test(x) && find(x)).slice(0, 2000);
      else return false;
      save();
      return true;
    },

    /** La fiche d'un livre pour le téléphone (sans le fichier). */
    meta: M.metaOf,

    mergeOne(id, remote) {
      const b = find(id);
      if (!b || !M.merge(b, remote)) return false;
      save();
      return true;
    },

    /** Un livre reçu du téléphone, déjà écrit dans « part » : vérifié (empreinte, contenu) puis rangé. */
    async adopt(part, meta) {
      if (!meta || !ID.test(meta.id) || !B.FORMATS.includes(meta.format)) throw new B.BookError('format');
      const id = await hashFile(part);
      if (id !== meta.id) throw new B.BookError('damaged');
      const info = await inspect(part, str(meta.title, 200) + '.' + meta.format);
      let book = find(id);
      if (!book) {
        book = Object.assign(M.fresh(id, now()), { title: str(meta.title, 200) || info.title, author: str(meta.author || info.author, 200), format: info.format, size: info.size });
        load().books.push(book);
      }
      fs.mkdirSync(dir, { recursive: true });
      fs.renameSync(part, fileOf(book));
      save();
      api.mergeOne(id, meta);
      return copy(book);
    }
  };
  return api;
}

module.exports = { createBookStore, inspect, fileSource, hashFile, cleanPos, cleanMark, ID };
