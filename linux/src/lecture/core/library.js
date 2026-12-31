// SPDX-License-Identifier: GPL-3.0-or-later
// Tri et rangement de la bibliothèque, et antipub (voir Library.java et AdBlock.java).
'use strict';
const urls = require('./urls');

const RECENT = 0, TITLE = 1, ADDED = 2, STALE = 3, REVERSE = 4;
const SORT_LABELS = ['Dernière lue', 'A → Z', 'Ajout récent', 'Pas lu depuis longtemps', 'Z → A'];
const SORT_ORDER = [TITLE, REVERSE, RECENT, ADDED, STALE]; // ordre du menu

/* ---------- statuts ---------- */
const STATUSES = ['todo', 'reading', 'done', 'dropped', 'stopped'];
const statusOf = read => (read && STATUSES.includes(read.status) ? read.status : 'reading');
const STATUS_LABELS = ['À lire', 'En cours', 'Terminé', 'Abandonné', 'Arrêté'];
const STATUS_HELP = ['Pas encore commencé', 'Je le lis en ce moment', 'Lu jusqu’au bout', 'J’ai laissé tomber',
  'La série ne sort plus'];
const STATUS_COLORS = ['#8cc4ff', '#ffb454', '#7fdcae', '#ff9d8a', '#c3c6d0'];

/* ---------- titres ---------- */
/** Sans majuscules ni accents, pour comparer et chercher. */
const plain = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/’/g, '\'').trim();
/** « La Tour » se range à T, « L'Orfèvre » à O. */
const sortKey = title => plain(title).replace(/^(le |la |les |l' ?)(?=.)/, '');
const letterOf = title => {
  const c = sortKey(title).charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
};
const found = (title, query) => plain(title).includes(plain(query));

const IN_TITLE = /(?<!\p{L})(chapitre|chapter|chap\.?|ch\.|[ée]pisode|ep\.|tome|volume|vol\.?|scan)\s*[.#:n°]*\s*(\d+(?:[.,]\d+)?)/iu;
const IN_URL = /(?:^|[/_=&?-])(chapitre|chapter|chap|ch|episode|episode_no|ep|tome|volume|vol|scan)[-_/=]?(\d+)(?!\d)/i;
const unit = word => (/^[ée]p/i.test(word) ? 'Épisode' : /^(tome|vol)/i.test(word) ? 'Tome' : 'Chapitre');

/** « Chapitre 42 » d'après le titre de la page ou son adresse ; "" si on ne sait pas. */
function chapterLabel(page, url) {
  const address = urls.canonical(url);
  const path = address.slice(address.indexOf('/') + 1);
  const m = IN_TITLE.exec(page || '') || IN_URL.exec(path);
  if (m) return unit(m[1]) + ' ' + m[2];
  const info = urls.analyze(url);
  if (!info.chapter || !address.startsWith(info.key)) return '';
  const n = /\d+/.exec(address.slice(info.key.length));
  return n ? 'Chapitre ' + n[0] : '';
}

/** La ligne sous le titre d'une série, selon son statut ; « where » : « Page 7 » ou "". */
function subtitle(read, where) {
  const status = statusOf(read);
  if (status === 'todo') return 'Pas commencé';
  const chapter = chapterLabel(read.page, read.url);
  if (!chapter) return where || '';
  if (status !== 'dropped' && status !== 'stopped') return chapter;
  return chapter.startsWith('Chapitre ') ? 'Arrêt au chap. ' + chapter.slice(9) : 'Arrêt : ' + chapter.toLowerCase();
}
// sans tenir compte des majuscules ni des accents
const text = new Intl.Collator('fr', { sensitivity: 'base' });

/** Trie des éléments {title, updated, added}. */
function sort(list, mode) {
  return list.sort((a, b) => {
    let r = 0;
    if (mode === RECENT) r = b.updated - a.updated;
    else if (mode === ADDED) r = b.added - a.added;
    else if (mode === STALE) r = a.updated - b.updated;
    return r !== 0 ? r : text.compare(a.title, b.title);
  });
}

/** Ordre de la bibliothèque : alphabétique sans les articles, les titres en chiffres d'abord. */
function arrange(list, mode) {
  if (mode !== TITLE && mode !== REVERSE) return sort(list, mode);
  const rank = s => (letterOf(s.title) === '#' ? 0 : 1);
  list.sort((a, b) => rank(a) - rank(b) || text.compare(sortKey(a.title), sortKey(b.title))
      || text.compare(a.title, b.title));
  return mode === REVERSE ? list.reverse() : list;
}

/** Range les scans (déjà triés) sous leur site ; les sites sont classés par nom. */
function bySite(scans, sites) {
  const groups = sites.slice().sort((a, b) => text.compare(a.name, b.name))
      .map(site => ({ name: site.name, site, scans: [] }));
  for (const scan of scans) {
    let target = groups.find(g => g.site ? urls.sameSite(g.site.url, scan.url) : g.name === urls.host(scan.url));
    if (!target) {
      target = { name: urls.host(scan.url), site: null, scans: [] };
      groups.push(target);
    }
    target.scans.push(scan);
  }
  return groups;
}

/**
 * Faut-il créer le marque-page sans rien demander ? Seulement sur une vraie page de lecture ;
 * sans geste de la lectrice, on attend quelques secondes.
 */
function shouldFollow(chapter, explicit, reader, hasPage, engaged, seen) {
  return chapter && (reader || (explicit && hasPage)) && seen >= (engaged ? 2 : 4);
}

/** Antipub : reconnaît les serveurs de publicité et de pistage listés dans adblock.txt. */
function adBlock(list) {
  const domains = new Set(list.split('\n').map(l => l.trim().toLowerCase())
      .filter(l => l && !l.startsWith('#')));
  return function blocks(request, page) {
    let host = urls.host(request);
    // le site en cours de lecture n'est jamais bloqué
    if (!host || urls.sameSite(request, page)) return false;
    for (;;) {
      if (domains.has(host)) return true;
      const dot = host.indexOf('.');
      if (dot < 0) return false;
      host = host.slice(dot + 1);
    }
  };
}

module.exports = { RECENT, TITLE, ADDED, STALE, REVERSE, SORT_LABELS, SORT_ORDER, STATUSES, STATUS_LABELS,
  STATUS_HELP, STATUS_COLORS, statusOf, plain, sortKey,
  letterOf, found, chapterLabel, subtitle, arrange, sort, bySite, shouldFollow, adBlock };
