// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 (demandé) : « Mes fichiers », la musique et les vidéos de la personne, lues dans Omni. La page ne connaît que le nom des fichiers et un numéro :
// les chemins restent dans le programme. Rien n'est copié : un fichier déplacé ou effacé est simplement signalé « introuvable ».
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TYPES = {
  mp3: ['audio', 'audio/mpeg'], m4a: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'], ogg: ['audio', 'audio/ogg'], oga: ['audio', 'audio/ogg'],
  opus: ['audio', 'audio/ogg'], flac: ['audio', 'audio/flac'], wav: ['audio', 'audio/wav'],
  mp4: ['video', 'video/mp4'], m4v: ['video', 'video/mp4'], webm: ['video', 'video/webm'], mkv: ['video', 'video/x-matroska'], mov: ['video', 'video/quicktime']
};
const MAX_FILES = 3000;
const MAX_DEPTH = 4;
const ID = /^[a-f0-9]{16}$/;
const natural = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

const extOf = file => path.extname(String(file || '')).slice(1).toLowerCase();
const typeOf = file => TYPES[extOf(file)] || null;

// Les fichiers d'un dossier (et de ses sous-dossiers), sans suivre les raccourcis.
function scan(folder, out, depth) {
  if (out.length >= MAX_FILES || depth > MAX_DEPTH) return out;
  let entries;
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch (e) { return out; }
  entries.sort((a, b) => natural.compare(a.name, b.name));
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(folder, e.name);
    if (e.isDirectory()) scan(full, out, depth + 1);
    else if (e.isFile() && typeOf(e.name) && out.length < MAX_FILES) out.push(full);
  }
  return out;
}

function createMediaFiles({ dir, now = Date.now }) {
  const file = path.join(dir, 'fichiers.json');
  let data = null;
  function load() {
    if (data) return data;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      data = { items: (Array.isArray(raw.items) ? raw.items : []).filter(i => i && ID.test(i.id) && typeof i.path === 'string' && typeOf(i.path)) };
    } catch (e) { data = { items: [] }; }
    return data;
  }
  function save() {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(data));
    fs.renameSync(file + '.tmp', file);
  }
  const find = id => load().items.find(i => i.id === id) || null;
  const exists = p => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } };

  return {
    /** Ce que la page reçoit : jamais le chemin. Le dossier du fichier (son nom seulement) aide à reconnaître une série. */
    list() {
      return load().items.map(i => ({
        id: i.id, name: path.basename(i.path, path.extname(i.path)), folder: path.basename(path.dirname(i.path)), kind: typeOf(i.path)[0],
        pos: i.pos || 0, duration: i.duration || 0, played: i.played || 0, missing: !exists(i.path)
      })).sort((a, b) => natural.compare(a.folder, b.folder) || natural.compare(a.name, b.name));
    },
    /** Des fichiers ou des dossiers choisis. → combien ont été ajoutés (les doublons et le reste sont ignorés). */
    add(paths) {
      const d = load();
      const known = new Set(d.items.map(i => i.path));
      let added = 0;
      for (const chosen of Array.isArray(paths) ? paths : []) {
        let stat;
        try { stat = fs.statSync(chosen); } catch (e) { continue; }
        const found = stat.isDirectory() ? scan(chosen, [], 0) : (typeOf(chosen) ? [chosen] : []);
        for (const p of found) {
          if (known.has(p) || d.items.length >= MAX_FILES) continue;
          known.add(p);
          d.items.push({ id: crypto.randomBytes(8).toString('hex'), path: p, added: now() });
          added++;
        }
      }
      if (added) save();
      return added;
    },
    /** Retire de la liste (le fichier reste sur le disque). */
    remove(id) {
      const d = load();
      const n = d.items.length;
      d.items = d.items.filter(i => i.id !== id);
      if (d.items.length !== n) save();
      return d.items.length !== n;
    },
    /** Retire tous les fichiers introuvables. */
    clean() {
      const d = load();
      const n = d.items.length;
      d.items = d.items.filter(i => exists(i.path));
      if (d.items.length !== n) save();
      return n - d.items.length;
    },
    /** La place lue, pour reprendre. */
    position(id, pos, duration) {
      const i = find(id);
      if (!i || !Number.isFinite(pos) || pos < 0) return false;
      i.duration = Number.isFinite(duration) && duration > 0 ? Math.round(duration) : i.duration || 0;
      i.pos = i.duration && pos > i.duration - 10 ? 0 : Math.round(pos);   // presque fini : on repartira du début
      i.played = now();
      save();
      return true;
    },
    /** La durée, lue par la page pour l'afficher dans la liste (la place lue ne change pas). */
    duration(id, seconds) {
      const i = find(id);
      if (!i || !Number.isFinite(seconds) || seconds <= 0 || i.duration === Math.round(seconds)) return false;
      i.duration = Math.round(seconds);
      save();
      return true;
    },
    /** Le fichier à servir : { path, type } ou null. */
    open(id) {
      const i = ID.test(String(id)) ? find(id) : null;
      if (!i || !exists(i.path)) return null;
      return { path: i.path, type: typeOf(i.path)[1] };
    }
  };
}

/** La réponse à une demande du lecteur, avec « Range » (indispensable pour avancer ou reculer). */
function serve(media, url, range) {
  const m = /^omni-media:\/\/file\/([a-f0-9]{16})(?:[?#].*)?$/.exec(String(url || ''));
  const found = m && media.open(m[1]);
  if (!found) return { status: 404, headers: {}, stream: null };
  const size = fs.statSync(found.path).size;
  const headers = { 'Content-Type': found.type, 'Accept-Ranges': 'bytes' };
  const r = /^bytes=(\d*)-(\d*)$/.exec(String(range || ''));
  if (!r || (!r[1] && !r[2])) {
    headers['Content-Length'] = String(size);
    return { status: 200, headers, stream: fs.createReadStream(found.path) };
  }
  let start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
  let end = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
  if (start >= size || start > end) return { status: 416, headers: { 'Content-Range': 'bytes */' + size }, stream: null };
  headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  headers['Content-Length'] = String(end - start + 1);
  return { status: 206, headers, stream: fs.createReadStream(found.path, { start, end }) };
}

module.exports = { createMediaFiles, serve, typeOf, TYPES, MAX_FILES };
