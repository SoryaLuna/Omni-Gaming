// SPDX-License-Identifier: GPL-3.0-or-later
// Devine, à partir de l'adresse d'une page, de quelle série il s'agit et si c'est un chapitre.
// Transcription de app/src/main/java/app/marquepage/Urls.java : toute règle changée là-bas doit
// l'être ici (tests/core.test.js compare les deux sur les mêmes adresses).
// En cas de doute, on préfère ne PAS regrouper deux pages, pour ne jamais écraser un suivi.
'use strict';

const WORDS = '(?:chapter|chapitre|chap|ch|episode|ep|scan|volume|vol|tome)';
const BARE = /^(chapter|chapters|chapitre|chapitres|chap|episode|episodes|read-chapter|volume|volumes|tome|tomes)$/i;
const NUMBERED = new RegExp('^' + WORDS + '[-_.]?\\d+([-_.].*)?$', 'i');
const EMBEDDED = /^(.+?)[-_](?:chapter|chapitre|chap|ch|episode|ep|volume|vol|tome)[-_]?\d+([-_.].*)?$/i;
const NUMERIC = /^\d+([._-]\d+)?(\.(html?|php))?$/i;
const SLUG_NUMBER = /^(.*[a-z].*?)[-_]\d+([.-]\d+)?([-_](vf|fr|raw|vostfr))?(\.(html?|php))?$/i;

const GENERIC = new Set([
  'manga', 'mangas', 'serie', 'series', 'oeuvre', 'oeuvres', 'title', 'titles',
  'comic', 'comics', 'webtoon', 'webtoons', 'manhwa', 'manhua', 'scan', 'scans',
  'lecture', 'lecture-en-ligne', 'read', 'reader', 'book', 'books', 'story',
  'novel', 'id', 'fr', 'en', 'vf', 'catalogue', 'projet', 'projets', 'project',
  'chapter', 'chapters', 'chapitre', 'chapitres', 'episode', 'volume', 'volumes', 'tome', 'tomes',
  'vol', 'page', 'view', 'viewer', 'index', 'php', 'html', 'htm', 'aspx']);

const CHAPTER_PARAMS = new Set([
  'chapter', 'chapitre', 'chap', 'ch', 'episode', 'episode_no', 'ep', 'volume', 'tome']);

const info = (key, chapter) => ({ key, chapter });

// Découpe l'adresse comme java.net.URL : chemin et paramètres gardés tels qu'ils sont écrits.
function parse(url) {
  if (typeof url !== 'string') return null;
  const m = /^\s*(https?):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?/i.exec(url);
  if (!m) return null;
  let host = m[2].slice(m[2].lastIndexOf('@') + 1);
  host = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  if (!host) return null;
  return { host, path: m[3], query: m[4] === undefined ? null : m[4] };
}

/** Complète une adresse tapée à la main ; renvoie null si elle n'est pas utilisable. */
function normalizeInput(text) {
  if (typeof text !== 'string') return null;
  let s = text.trim();
  if (!s || s.includes(' ')) return null;
  if (!/^https?:\/\/.*/i.test(s)) {
    if (s.includes('://')) return null;
    s = 'https://' + s;
  }
  const u = parse(s);
  if (!u || !u.host.includes('.')) return null;
  return s;
}

function host(url) {
  const u = parse(url);
  if (!u) return '';
  const h = u.host.toLowerCase();
  return h.startsWith('www.') ? h.slice(4) : h;
}

const segments = u => u.path.split('/').filter(s => s.length > 0);

function name(param) {
  const eq = param.indexOf('=');
  return (eq < 0 ? param : param.slice(0, eq)).toLowerCase();
}

/** Paramètres de l'adresse, sans ceux qui ne servent qu'au pistage ou à l'anti-robot. */
function params(u) {
  if (u.query === null) return [];
  return u.query.split('&').filter(p => {
    if (!p) return false;
    const n = name(p);
    return !n.startsWith('utm_') && !n.startsWith('__cf');
  }).sort();
}

/** Forme comparable d'une adresse (sans www, sans « / » final, sans ancre). */
function canonical(url) {
  const u = parse(url);
  if (!u) return '';
  const q = params(u).join('&');
  return host(url) + '/' + segments(u).join('/') + (q ? '?' + q : '');
}

const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Même chemin et mêmes paramètres, quel que soit le domaine (les sites en changent). */
function samePath(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  return equal(segments(x), segments(y)) && equal(params(x), params(y));
}

function base(h) {
  if (/^[0-9.]+$/.test(h)) return h;
  const p = h.split('.');
  const n = p.length;
  if (n <= 2) return h;
  const twoPartSuffix = p[n - 1].length === 2 && p[n - 2].length <= 3;
  return p.slice(n - (twoPartSuffix ? 3 : 2)).join('.');
}

/** Vrai si les deux adresses appartiennent au même site (sous-domaines compris). */
function sameSite(a, b) {
  const x = base(host(a));
  return x.length > 0 && x === base(host(b));
}

const generic = segment => segment.length <= 2 || GENERIC.has(segment.toLowerCase());
const hasName = segs => segs.some(s => !generic(s) && !NUMERIC.test(s));

/** Nom réduit à ses lettres et chiffres, pour comparer deux adresses ; "" s'il n'identifie rien. */
function slug(segment) {
  let s = segment.toLowerCase().replace(/\.(html?|php)$/, '');
  if (generic(s)) return '';
  s = s.replace(/[^\p{L}\p{Nd}]/gu, '');
  return s.length < 3 || /^\d+$/.test(s) ? '' : s;
}

/**
 * Vrai si la première adresse ressemble à la fiche de la série dont la seconde est un chapitre :
 * même site et même nom, par exemple « /catalogue/alpha/ » et « /alpha-chapitre-3/ ».
 */
function isSeriesPage(page, chapter) {
  const p = parse(page);
  if (!p || p.query !== null || host(page) !== host(chapter)) return false;
  const i = analyze(chapter);
  if (!i.chapter || i.key.includes('?')) return false;
  const segs = segments(p);
  const key = i.key.split('/').filter((s, k, all) => s || k < all.length - 1);
  if (!segs.length || key.length < 2) return false;
  const last = segs[segs.length - 1];
  if (NUMBERED.test(last) || EMBEDDED.test(last) || NUMERIC.test(last)) return false;
  const n = slug(last);
  return n.length > 0 && n === slug(key[key.length - 1]);
}

/** L'adresse avec chaque nombre remplacé par « # ». */
const shape = url => canonical(url).replace(/\d+/g, '#');

/** Vrai si cette forme d'adresse contient un mot propre à une série. */
function named(sh) {
  const parts = sh.split(/[/?&=]/);
  for (let i = 1; i < parts.length; i++) { // 0 : le domaine
    if (generic(parts[i])) continue;
    for (const word of parts[i].split(/[^\p{L}]+/u)) {
      if (word.length >= 3 && !generic(word)) return true;
    }
  }
  return false;
}

/**
 * La lectrice a rattaché elle-même la seconde page au suivi de la première : on en tire une
 * règle pour les chapitres suivants. Renvoie "" si aucune règle n'est assez sûre.
 */
function learn(before, after) {
  const a = parse(before), b = parse(after);
  if (!a || !b || host(before) !== host(after)) return '';
  // mêmes adresses aux numéros près
  const sh = shape(before);
  if (sh === shape(after) && canonical(before) !== canonical(after) && named(sh)) return 'T ' + sh;
  // même début d'adresse, contenant le nom de la série
  const x = segments(a), y = segments(b);
  let k = 0;
  while (k < x.length - 1 && k < y.length - 1 && x[k] === y[k]) k++;
  const common = x.slice(0, k);
  return hasName(common) ? 'P ' + host(before) + '/' + common.join('/') + '/' : '';
}

function matches(rule, url) {
  if (!rule || rule.length < 3) return false;
  const value = rule.slice(2);
  if (rule.startsWith('T ')) return shape(url) === value;
  return rule.startsWith('P ') && canonical(url).startsWith(value) && canonical(url).length > value.length;
}

/** Rattachement d'une page à un suivi, quand ni l'adresse exacte ni la clé ne suffisent. */
function related(url, readUrl, series, rule) {
  if (matches(rule, url)) return true;
  if (series && canonical(url) === canonical(series)) return true;
  return isSeriesPage(readUrl, url) || isSeriesPage(series, url) // chapitre d'une fiche suivie
      || isSeriesPage(url, readUrl);                             // fiche d'un chapitre suivi
}

const IN_TITLE = /(?<!\p{L})(?:chapitre|chapter|chap\.?|ch\.|[ée]pisode|ep\.|volume|vol\.?|tome|scan)\s*[.#n°]*\s*\d+/iu;

/** Vrai si l'adresse nomme en toutes lettres un chapitre, un épisode ou un volume. */
function explicitChapter(url) {
  const u = parse(url);
  if (!u) return false;
  if (segments(u).some(s => NUMBERED.test(s) || EMBEDDED.test(s) || BARE.test(s))) return true;
  return params(u).some(p => CHAPTER_PARAMS.has(name(p)));
}

/** Nom à donner à un suivi créé tout seul : ce qui précède « chapitre 12 » dans le titre. */
function seriesName(title, url) {
  const full = (title || '').trim();
  const m = IN_TITLE.exec(full);
  if (m) {
    const s = full.slice(0, m.index).replace(/^(lire|read)\s+/iu, '')
        .replace(/[\s\-–—:|•,([]+$/, '').trim();
    if (s.length >= 2 && !/^(scans?|manga)$/i.test(s)) return s;
  }
  // à défaut : le nom contenu dans l'adresse
  let key = analyze(url).key;
  if (key.includes('?')) key = key.slice(0, key.indexOf('?'));
  const parts = key.split('/').filter((s, k, all) => s || k < all.length - 1);
  if (parts.length >= 2 && slug(parts[parts.length - 1])) {
    const s = parts[parts.length - 1].replace(/\.(html?|php)$/, '').replace(/[-_+]+/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  return full || host(url);
}

/** L'adresse à garder : sans l'ancre, sauf si elle désigne une page (« #3 », « #page=3 »). */
function clean(url) {
  const hash = url.indexOf('#');
  if (hash < 0 || /\d/.test(url.slice(hash))) return url;
  return url.slice(0, hash);
}

function analyze(url) {
  const u = parse(url);
  if (!u) return info('', false);
  const h = host(url);
  const segs = segments(u);
  const kept = [];
  let chapterParam = false;
  for (const p of params(u)) {
    const n = name(p);
    if (n === 'title_no') { // Webtoon : ce paramètre désigne la série
      const reading = u.path.endsWith('/viewer') || u.query.includes('episode_no=');
      return info(h + '?' + p, reading);
    }
    if (CHAPTER_PARAMS.has(n)) chapterParam = true;
    else if (n !== 'page' && n !== 'p') kept.push(p);
  }
  const query = kept.length ? '?' + kept.join('&') : '';
  const full = h + '/' + segs.join('/') + query;

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const prefix = segs.slice(0, i);
    if (BARE.test(s) && i < segs.length - 1) {
      // « /titre/12/chapitre/5 » : la série est ce qui précède, s'il y a quelque chose
      const ok = hasName(prefix) || (prefix.length > 0 && NUMERIC.test(prefix[prefix.length - 1]));
      return ok ? info(h + '/' + prefix.join('/') + query, true) : info(full, false);
    }
    if (NUMBERED.test(s)) {
      if (!prefix.length) return info(h + '/' + query, true); // site d'une seule série
      const ok = hasName(prefix) || NUMERIC.test(prefix[prefix.length - 1]);
      return ok ? info(h + '/' + prefix.join('/') + query, true) : info(full, false);
    }
    const m = EMBEDDED.exec(s);
    if (m) {
      prefix.push(m[1]);
      return hasName(prefix) ? info(h + '/' + prefix.join('/') + query, true) : info(full, false);
    }
  }

  // « /one-piece/1100/3 » : on retire les numéros de fin, sauf après un mot générique
  let k = segs.length;
  while (k > 1 && NUMERIC.test(segs[k - 1]) && !generic(segs[k - 2])) k--;
  if (k < segs.length) return info(h + '/' + segs.slice(0, k).join('/') + query, true);

  // « /one-piece-1100-vf »
  if (segs.length) {
    const m = SLUG_NUMBER.exec(segs[segs.length - 1]);
    if (m && !generic(m[1])) {
      return info(h + '/' + segs.slice(0, -1).concat(m[1]).join('/') + query, true);
    }
  }

  // « lecture.php?manga=5&chapter=3 »
  if (chapterParam) {
    const identified = kept.length > 0 || (hasName(segs) && segs.length > 1);
    return identified ? info(full, true) : info(canonical(url), false);
  }
  return info(full, false);
}

module.exports = { normalizeInput, host, canonical, samePath, sameSite, analyze, isSeriesPage, learn,
  matches, related, explicitChapter, seriesName, clean };
