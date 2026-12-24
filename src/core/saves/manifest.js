'use strict';
// Lecture du « manifeste » Ludusavi : une grande liste YAML, tirée de PCGamingWiki, qui dit où chaque jeu range ses sauvegardes.
// (Ludusavi : https://github.com/mtkennerly/ludusavi-manifest — données PCGamingWiki, licence CC BY-NC-SA.)
//
// Aucune dépendance : on lit seulement la petite partie de YAML que ce fichier utilise (tableaux, listes, textes entre guillemets, {} et []).
// Le fichier fait plusieurs dizaines de Mo : il est découpé jeu par jeu (chaque jeu commence à la colonne 0), chaque jeu est lu puis réduit à
// l'essentiel, et on rend la main au programme de temps en temps pour que l'application ne se fige pas.
//
// Le registre Windows n'est jamais lu : seules les sauvegardes « fichiers » sont utilisées.

const INDEX_VERSION = 2;

// ---------- Mini lecteur YAML ----------

function stripComment(s) {
  let q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (q === '"' && c === '\\') { i++; continue; }
      if (c === q) q = '';
    } else if (c === '"' || c === '\'') {
      // une apostrophe au milieu d'un mot n'ouvre pas de guillemet ; au début d'une valeur oui
      const prev = i === 0 ? ' ' : s[i - 1];
      if (/[\s:\-,[{]/.test(prev)) q = c;
    } else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) {
      return s.slice(0, i).replace(/\s+$/, '');
    }
  }
  return s.replace(/\s+$/, '');
}

const ESCAPES = { n: '\n', t: '\t', r: '\r', 0: '\0', '"': '"', '\\': '\\', '/': '/', ' ': ' ' };

function unquote(raw) {
  const s = raw.trim();
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
    return s.slice(1, -1).replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (m, g) => {
      if ((g[0] === 'u' || g[0] === 'x') && g.length > 1) return String.fromCharCode(parseInt(g.slice(1), 16));
      return Object.prototype.hasOwnProperty.call(ESCAPES, g) ? ESCAPES[g] : g;
    });
  }
  if (s.length >= 2 && s[0] === '\'' && s[s.length - 1] === '\'') return s.slice(1, -1).replace(/''/g, '\'');
  return s;
}

function scalar(raw) {
  const s = raw.trim();
  if (s === '') return null;
  if (s[0] === '"' || s[0] === '\'') return unquote(s);
  if (s === '~' || s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+$/.test(s) && s.length < 16) return Number(s);
  return s;
}

// Sépare « a, b, "c, d" » en morceaux, sans couper dans les guillemets ni dans les [] {} imbriqués.
function splitFlow(s) {
  const out = [];
  let depth = 0, q = '', cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (q === '"' && c === '\\') { cur += s[++i] || ''; } else if (c === q) q = ''; continue; }
    if (c === '"' || c === '\'') { q = c; cur += c; continue; }
    if (c === '[' || c === '{') depth++;
    if (c === ']' || c === '}') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim() !== '') out.push(cur);
  return out;
}

function flow(raw) {
  const s = raw.trim();
  if (s[0] === '[' && s[s.length - 1] === ']') return splitFlow(s.slice(1, -1)).map(x => flow(x));
  if (s[0] === '{' && s[s.length - 1] === '}') {
    const o = {};
    for (const part of splitFlow(s.slice(1, -1))) {
      const k = keyOf(part.trim());
      if (k) o[k.key] = flow(k.rest);
    }
    return o;
  }
  return scalar(s);
}

// « clé: reste » → { key, rest } ; la clé peut être entre guillemets. null si la ligne n'est pas une clé.
function keyOf(text) {
  const t = text;
  if (t[0] === '"' || t[0] === '\'') {
    const q = t[0];
    let i = 1;
    for (; i < t.length; i++) {
      if (q === '"' && t[i] === '\\') { i++; continue; }
      if (t[i] === q) { if (q === '\'' && t[i + 1] === '\'') { i++; continue; } break; }
    }
    if (i >= t.length) return null;
    const after = t.slice(i + 1);
    const m = /^\s*:(?:\s+(.*))?$/.exec(after);
    if (!m) return null;
    return { key: unquote(t.slice(0, i + 1)), rest: (m[1] || '').trim() };
  }
  const m = /^(.*?):(?:\s+(.*))?$/.exec(t);
  if (!m) return null;
  return { key: m[1].trim(), rest: (m[2] || '').trim() };
}

// Lit les lignes d'un bloc : [{ indent, text }] (déjà sans lignes vides ni commentaires). Retourne un objet, une liste ou un texte.
function parseLines(lines) {
  let pos = 0;

  function block(indent) {
    if (pos >= lines.length) return null;
    const first = lines[pos];
    if (first.text === '-' || first.text.startsWith('- ')) return sequence(first.indent);
    return mapping(first.indent);
  }

  function value(rest, parentIndent) {
    if (rest === '' ) {
      if (pos < lines.length && lines[pos].indent > parentIndent) return block(lines[pos].indent);
      // une liste peut aussi être au même niveau que sa clé (« key:\n- a »)
      if (pos < lines.length && lines[pos].indent === parentIndent && (lines[pos].text === '-' || lines[pos].text.startsWith('- '))) return sequence(parentIndent);
      return null;
    }
    if (rest === '|' || rest === '>' || /^[|>][+-]?\d*$/.test(rest)) {
      const parts = [];
      while (pos < lines.length && lines[pos].indent > parentIndent) parts.push(lines[pos++].text);
      return parts.join(rest[0] === '|' ? '\n' : ' ');
    }
    if (rest[0] === '[' || rest[0] === '{') return flow(rest);
    return scalar(rest);
  }

  function mapping(indent) {
    const obj = {};
    while (pos < lines.length && lines[pos].indent === indent) {
      const l = lines[pos];
      if (l.text === '-' || l.text.startsWith('- ')) break;
      const k = keyOf(l.text);
      pos++;
      if (!k) continue;
      obj[k.key] = value(k.rest, indent);
    }
    return obj;
  }

  function sequence(indent) {
    const arr = [];
    while (pos < lines.length && lines[pos].indent === indent && (lines[pos].text === '-' || lines[pos].text.startsWith('- '))) {
      const l = lines[pos];
      const rest = l.text === '-' ? '' : l.text.slice(2).replace(/^\s+/, '');
      if (rest === '') { pos++; arr.push(value('', indent)); continue; }
      if (rest[0] !== '[' && rest[0] !== '{' && rest[0] !== '"' && rest[0] !== '\'' && keyOf(rest)) {
        // « - os: windows » : début d'un objet dont les autres clés sont alignées sur la première
        const inner = indent + (l.text.length - rest.length);
        lines[pos] = { indent: inner, text: rest };
        arr.push(mapping(inner));
      } else {
        pos++;
        arr.push(flow(rest));
      }
    }
    return arr;
  }

  return block(lines.length ? lines[0].indent : 0);
}

// Texte YAML (un bloc) → valeur JS. Sert aussi aux tests.
function parseYaml(text) {
  const lines = [];
  for (const raw of String(text).split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(raw)) continue;
    if (/^---\s*$/.test(raw)) continue;
    const s = stripComment(raw);
    if (!s.trim()) continue;
    const indent = s.length - s.replace(/^ +/, '').length;
    lines.push({ indent, text: s.slice(indent) });
  }
  return parseLines(lines);
}

// ---------- Réduction d'un jeu à l'essentiel ----------

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0));
const list = v => (Array.isArray(v) ? v : []);

// « when » : liste de conditions { os, store, bit }. Un fichier s'applique si la liste est vide ou si l'une des conditions convient.
function whenList(w) {
  const out = [];
  for (const c of list(w)) {
    if (!c || typeof c !== 'object') continue;
    const o = {};
    if (typeof c.os === 'string') o.os = c.os;
    if (typeof c.store === 'string') o.store = c.store;
    out.push(o);
  }
  return out;
}

function osAllowed(when, os) {
  if (!when.length) return true;
  return when.some(c => !c.os || c.os === os);
}

// Retourne { name, alias, steam:[ids], gog:[ids], dirs:[noms], files:[{ p, t, w }] } ou null.
//   t = 's' (sauvegarde), 'c' (réglages seulement) ou '' (sans étiquette) ; w = conditions « when » (absent si aucune)
function reduceEntry(name, obj, os) {
  if (!obj || typeof obj !== 'object') return null;
  const files = [];
  if (obj.files && typeof obj.files === 'object') {
    for (const p of Object.keys(obj.files)) {
      const f = obj.files[p] || {};
      const tags = list(f.tags);
      const w = whenList(f.when);
      // 1.2.17 : sous Linux, les jeux Windows (Proton, Wine) ont aussi besoin des chemins Windows ; le tri se fait à la recherche.
      if (!osAllowed(w, os) && !(os === 'linux' && osAllowed(w, 'windows'))) continue;
      const t = tags.includes('save') ? 's' : tags.includes('config') ? 'c' : '';
      const e = { p, t };
      if (w.length) e.w = w;
      files.push(e);
    }
  }
  const steam = [], gog = [];
  const sid = num(obj.steam && obj.steam.id); if (sid) steam.push(sid);
  const gid = num(obj.gog && obj.gog.id); if (gid) gog.push(gid);
  const id = obj.id && typeof obj.id === 'object' ? obj.id : {};
  for (const x of list(id.steamExtra)) { const n = num(x); if (n && !steam.includes(n)) steam.push(n); }
  for (const x of list(id.gogExtra)) { const n = num(x); if (n && !gog.includes(n)) gog.push(n); }
  const alias = typeof obj.alias === 'string' ? obj.alias : '';
  if (!files.length && !alias) return null;
  const dirs = obj.installDir && typeof obj.installDir === 'object' ? Object.keys(obj.installDir) : [];
  return { name, alias, steam, gog, dirs, files };
}

const yieldNow = () => new Promise(r => setImmediate(r));

// Texte du manifeste → { entries, skipped }. os : 'windows' | 'linux' | 'mac'.
async function parseManifest(text, opts) {
  const o = opts || {};
  const os = o.os || 'windows';
  const entries = [];
  let skipped = 0;
  const all = String(text).split(/\r?\n/);
  let cur = null;       // { name, lines }
  let count = 0;

  const flush = () => {
    if (!cur) return;
    try {
      const obj = parseLines(cur.lines);
      const e = reduceEntry(cur.name, obj, os);
      if (e) entries.push(e);
    } catch (err) { skipped++; }
    cur = null;
  };

  for (let i = 0; i < all.length; i++) {
    const raw = all[i];
    if (!raw || /^\s*#/.test(raw) || /^---\s*$/.test(raw)) continue;
    if (raw[0] !== ' ' && raw[0] !== '\t') {
      flush();
      const s = stripComment(raw);
      const k = keyOf(s);
      if (!k) { skipped++; continue; }
      cur = { name: k.key, lines: [] };
      if (k.rest) {
        // « Jeu: {} » ou un alias en une ligne : rien d'utile sans fichiers
        cur.lines = [];
      }
      count++;
      if (o.onProgress && count % 2000 === 0) o.onProgress(count);
      if (count % 400 === 0) await yieldNow();
    } else if (cur) {
      const s = stripComment(raw);
      if (!s.trim()) continue;
      const indent = s.length - s.replace(/^ +/, '').length;
      cur.lines.push({ indent, text: s.slice(indent) });
    }
  }
  flush();
  return { entries, skipped, total: count, os, version: INDEX_VERSION };
}

// ---------- Recherche d'un jeu de la bibliothèque dans le manifeste ----------

// Nom comparable : sans ™ ® ©, sans accents, sans ponctuation, « & » = « and », en minuscules, espaces simples.
function nameKey(s) {
  return String(s == null ? '' : s)
    .replace(/[™®©]/g, ' ')                  // avant la normalisation : « ™ » deviendrait « TM »
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/['’`]/g, '')                  // « Baldur's » = « Baldurs »
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Index de recherche : par identifiant Steam, GOG et nom (les alias renvoient à l'entrée qu'ils désignent).
function buildLookup(entries) {
  const byName = new Map(), bySteam = new Map(), byGog = new Map();
  for (const e of entries) {
    if (!e.alias) byName.set(nameKey(e.name), e);
    for (const id of e.steam) if (!bySteam.has(id)) bySteam.set(id, e);
    for (const id of e.gog) if (!byGog.has(id)) byGog.set(id, e);
  }
  // Un alias désigne le jeu « principal » : on le retrouve sous les deux noms.
  for (const e of entries) {
    if (!e.alias) continue;
    const target = byName.get(nameKey(e.alias));
    if (target && !byName.has(nameKey(e.name))) byName.set(nameKey(e.name), target);
  }
  return {
    size: entries.length,
    // game : { title, sources:[{ launcher, externalId }] }
    find(game) {
      for (const s of game.sources || []) {
        if (s.launcher === 'Steam' && /^\d+$/.test(String(s.externalId || ''))) { const e = bySteam.get(Number(s.externalId)); if (e && e.files.length) return e; }
        if (s.launcher === 'GOG' && /^\d+$/.test(String(s.externalId || ''))) { const e = byGog.get(Number(s.externalId)); if (e && e.files.length) return e; }
      }
      const e = byName.get(nameKey(game.title));
      return e && e.files.length ? e : null;
    }
  };
}

module.exports = { INDEX_VERSION, parseYaml, parseManifest, reduceEntry, osAllowed, nameKey, buildLookup, keyOf, stripComment };
