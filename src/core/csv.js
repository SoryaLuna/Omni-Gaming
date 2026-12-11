'use strict';
const { foldText } = require('./normalize');
const { canonicalLauncher } = require('./launchers');
const { featuresToCategories, statusToCategory } = require('./genres');

// ---------- Lecture d'un fichier CSV (virgule, point-virgule ou tabulation) ----------

function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && Object.prototype.hasOwnProperty.call(counts, ch)) counts[ch]++;
  }
  let best = ',';
  let max = 0;
  for (const [d, c] of Object.entries(counts)) {
    if (c > max) { max = c; best = d; }
  }
  return best;
}

function parseRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some(v => v.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  row.push(field);
  if (row.some(v => v.trim() !== '')) rows.push(row);
  return rows;
}

function readCsv(rawText) {
  const text = String(rawText || '').replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const table = parseRows(text, delimiter);
  if (table.length === 0) return { delimiter, headers: [], rows: [] };
  const seen = {};
  const headers = table[0].map((h, idx) => {
    let name = h.trim() || 'Colonne ' + (idx + 1);
    if (seen[name]) { seen[name]++; name = name + ' (' + seen[name] + ')'; } else { seen[name] = 1; }
    return name;
  });
  const rows = table.slice(1).map(cells => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (cells[idx] || '').trim(); });
    return obj;
  });
  return { delimiter, headers, rows };
}

// ---------- Lecture d'un fichier JSON (export Playnite et autres) ----------

function flattenJson(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(flattenJson).filter(Boolean).join(';');
  if (typeof v === 'object') {
    for (const k of ['Name', 'name', 'Title', 'title', 'Value', 'value']) {
      if (v[k] !== undefined && v[k] !== null) return flattenJson(v[k]);
    }
    const keys = Object.keys(v);
    if (keys.length === 1) return flattenJson(v[keys[0]]);
    return '';
  }
  return String(v);
}

const isPlainObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

// Cherche la liste de jeux : la racine elle-même, ou le plus grand tableau d'objets qu'elle contient.
function findGameList(node, depth) {
  if (Array.isArray(node)) {
    const objs = node.filter(isPlainObject);
    if (objs.length) return objs;
    const names = node.filter(x => typeof x === 'string' && x.trim());
    if (names.length) return names.map(n => ({ Name: n }));
    return null;
  }
  if (!isPlainObject(node) || depth > 3) return null;
  let best = null;
  for (const v of Object.values(node)) {
    const found = (Array.isArray(v) || isPlainObject(v)) ? findGameList(v, depth + 1) : null;
    if (found && (!best || found.length > best.length)) best = found;
  }
  return best;
}

function readJson(rawText) {
  let root;
  try { root = JSON.parse(String(rawText || '').replace(/^﻿/, '')); } catch (e) { return { error: 'json' }; }
  const list = findGameList(root, 0);
  if (!list || !list.length) return { error: 'empty' };
  const headers = [];
  const seen = new Set();
  for (const o of list) {
    for (const k of Object.keys(o)) {
      if (!seen.has(k) && headers.length < 500) { seen.add(k); headers.push(k); }
    }
  }
  const rows = list.map(o => {
    const r = {};
    for (const hd of headers) r[hd] = flattenJson(o[hd]).trim();
    return r;
  });
  return { delimiter: 'json', headers, rows };
}

// Reconnaît seul le type de fichier : JSON, CSV, ou HTML (non pris en charge).
function readAny(rawText) {
  const text = String(rawText || '').replace(/^﻿/, '');
  const first = text.trimStart()[0];
  if (first === '[' || first === '{') return readJson(text);
  if (first === '<') return { error: 'html' };
  return readCsv(text);
}

// ---------- Reconnaissance des colonnes ----------

const FIELD_ALIASES = {
  title: ['name', 'nom', 'title', 'titre', 'game', 'jeu', 'gamename'],
  launcher: ['source', 'sources', 'sourcename', 'library', 'bibliotheque', 'launcher', 'lanceur', 'store', 'boutique'],
  hours: ['playtime', 'playtimehours', 'hours', 'heures', 'tempsdejeu', 'hoursplayed', 'dureedejeu', 'playtimeseconds', 'playtimeminutes'],
  genres: ['genres', 'genre'],
  tags: ['tags', 'tag', 'etiquettes'],
  categories: ['categories', 'category', 'categorie'],
  developers: ['developers', 'developer', 'developpeurs', 'developpeur'],
  publishers: ['publishers', 'publisher', 'editeurs', 'editeur'],
  releaseDate: ['releasedate', 'datedesortie', 'release', 'sortie'],
  description: ['description', 'resume'],
  externalId: ['gameid', 'appid', 'externalid', 'steamid'],
  installed: ['isinstalled', 'installed', 'installe'],
  lastPlayed: ['lastactivity', 'lastplayed', 'derniereactivite', 'dernierelancement'],
  added: ['added', 'dateadded', 'ajoutele'],
  favorite: ['favorite', 'favori', 'favoris'],
  features: ['features', 'caracteristiques', 'fonctionnalites'],
  completionStatus: ['completionstatus', 'statutdecompletion', 'statut'],
  hidden: ['hidden', 'masque', 'cache']
};

function simplify(header) {
  return foldText(header).replace(/[^a-z0-9]+/g, '');
}

// Propose quelle colonne correspond à quelle information.
function guessMapping(headers) {
  const mapping = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    const found = headers.find(h => aliases.includes(simplify(h)));
    if (found) mapping[field] = found;
  }
  return mapping;
}

// Devine l'unité du temps de jeu d'après le nom de la colonne.
function guessPlaytimeUnit(header) {
  const s = simplify(header || '');
  if (s.includes('second')) return 'seconds';
  if (s.includes('minute')) return 'minutes';
  if (s.includes('hour') || s.includes('heure')) return 'hours';
  return 'seconds'; // format natif de Playnite
}

function parseDuration(value, unit) {
  const v = String(value == null ? '' : value).trim();
  if (!v) return 0;
  let m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(v);
  if (m) return round1(Number(m[1]) + Number(m[2]) / 60 + Number(m[3] || 0) / 3600);
  m = /^(?:(\d+(?:[.,]\d+)?)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/i.exec(v);
  if (m && (m[1] || m[2])) return round1(Number((m[1] || '0').replace(',', '.')) + Number(m[2] || 0) / 60);
  const num = Number(v.replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return 0;
  if (unit === 'minutes') return round1(num / 60);
  if (unit === 'hours') return round1(num);
  return round1(num / 3600);
}

function round1(x) {
  return Math.round(x * 10) / 10;
}

function splitList(value) {
  return String(value == null ? '' : value)
    .split(/[;,|]/)
    .map(s => s.trim())
    .filter(Boolean);
}

function stripTags(s) {
  return String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}

function prettyDate(s) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || ''));
  return m ? m[3].padStart(2, '0') + '/' + m[2].padStart(2, '0') + '/' + m[1] : String(s || '');
}

function isoDate(s) {
  const t = Date.parse(String(s || ''));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function parseBool(value) {
  return /^(true|yes|oui|vrai|1|x)$/i.test(String(value == null ? '' : value).trim());
}

// Transforme les lignes du CSV en jeux prêts à être ajoutés à la bibliothèque.
function rowsToGames(rows, mapping, options) {
  const opts = options || {};
  const unit = opts.playtimeUnit || 'seconds';
  const defaultLauncher = opts.defaultLauncher || 'Manuel';
  const games = [];
  let skipped = 0;
  let hidden = 0;
  for (const row of rows) {
    if (mapping.hidden && parseBool(row[mapping.hidden])) { hidden++; continue; } // jeux masqués dans Playnite
    const title = mapping.title ? (row[mapping.title] || '').trim() : '';
    if (!title) { skipped++; continue; }
    const g = {
      title,
      launcher: mapping.launcher && row[mapping.launcher] ? row[mapping.launcher] : defaultLauncher
    };
    if (mapping.hours) g.hours = parseDuration(row[mapping.hours], unit);
    if (mapping.genres) g.genres = splitList(row[mapping.genres]);
    if (mapping.tags) g.tags = splitList(row[mapping.tags]);
    const cats = mapping.categories ? splitList(row[mapping.categories]) : [];
    if (mapping.features) cats.push(...featuresToCategories(splitList(row[mapping.features])));
    if (mapping.completionStatus) { const st = statusToCategory(row[mapping.completionStatus]); if (st) cats.push(st); }
    if (cats.length) g.categories = cats;
    if (mapping.favorite && parseBool(row[mapping.favorite])) g.favorite = true;
    if (mapping.lastPlayed) { const d = isoDate(row[mapping.lastPlayed]); if (d) g.lastPlayed = d; }
    if (mapping.added) { const d = isoDate(row[mapping.added]); if (d) g.addedAt = d; }
    if (mapping.developers) g.developers = splitList(row[mapping.developers]);
    if (mapping.publishers) g.publishers = splitList(row[mapping.publishers]);
    if (mapping.releaseDate) g.releaseDate = prettyDate(row[mapping.releaseDate]);
    if (mapping.description) g.description = stripTags(row[mapping.description]);
    if (mapping.externalId && row[mapping.externalId]) {
      // une colonne « SteamId » n'a de sens que pour les jeux Steam
      const steamOnly = simplify(mapping.externalId) === 'steamid';
      if (!steamOnly || canonicalLauncher(g.launcher) === 'Steam') g.externalId = row[mapping.externalId];
    }
    if (mapping.installed) g.installed = parseBool(row[mapping.installed]);
    games.push(g);
  }
  return { games, skipped, hidden };
}

module.exports = {
  readCsv, readJson, readAny, guessMapping, guessPlaytimeUnit, parseDuration, splitList, parseBool, rowsToGames, detectDelimiter
};
