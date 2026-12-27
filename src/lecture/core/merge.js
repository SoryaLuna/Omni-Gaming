// SPDX-License-Identifier: GPL-3.0-or-later
// Réunit les lectures de plusieurs appareils sans rien perdre (voir Merge.java, mêmes règles).
'use strict';
const urls = require('./urls');
const { STATUSES } = require('./library');

const FORGET = 180 * 24 * 3600 * 1000; // une suppression est retenue six mois

const seriesKey = url => {
  const page = urls.analyze(url);
  return page.chapter ? page.key : urls.canonical(url);
};
const keyOf = (kind, item) => (kind === 'sites' ? urls.canonical(item.url) : seriesKey(item.url));

/** Deux marque-pages créés chacun de leur côté suivent-ils la même série ? */
function sameSeries(a, b) {
  const x = urls.canonical(a.url), y = urls.canonical(b.url);
  if (!x || !y) return false;
  return x === y || seriesKey(a.url) === seriesKey(b.url)
      || urls.related(a.url, b.url, b.series || '', b.rule || '')
      || urls.related(b.url, a.url, a.series || '', a.rule || '');
}

const sameSitePage = (a, b) => urls.canonical(a.url) !== '' && urls.canonical(a.url) === urls.canonical(b.url);

/** « Où j'en suis » : la partie d'un marque-page qui change en lisant. */
const placeOf = r => ({ url: r.url, page: r.page || '', pos: r.pos || null, updated: r.updated || 0,
  device: r.device || '', deviceName: r.deviceName || '' });

/** Date d'un changement fait maintenant : toujours après ce qu'on a déjà vu, même si une horloge retarde. */
const stamp = (now, ...seen) => Math.max(now, ...seen.map(v => (v || 0) + 1));

const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const isNumber = v => typeof v === 'number';

/** Le même endroit, à une demi-image près : inutile de demander lequel reprendre. */
function samePlace(a, b) {
  if (urls.canonical(a.url) !== urls.canonical(b.url)) return false;
  const p = a.pos, q = b.pos;
  if (!p || !q) return !p && !q;
  if ((isNumber(p.sel) || isNumber(q.sel)) && p.sel !== q.sel) return false;
  if (isNumber(p.n) && isNumber(q.n)) return p.n === q.n && Math.abs((p.frac || 0) - (q.frac || 0)) <= 0.5;
  return Math.abs((p.ratio || 0) - (q.ratio || 0)) <= 0.03;
}

/** Range ensemble les éléments d'ici et d'ailleurs qui désignent la même chose. */
function join(mine, theirs, same) {
  const groups = mine.map(m => ({ mine: m, theirs: [] }));
  const members = g => (g.mine ? [g.mine] : []).concat(g.theirs);
  const later = [];
  for (const t of theirs) {
    const g = groups.find(x => members(x).some(m => m.id === t.id));
    if (g) g.theirs.push(t);
    else later.push(t);
  }
  for (const t of later) {
    const g = groups.find(x => members(x).some(m => m.id === t.id))
        || groups.find(x => members(x).some(m => same(m, t)));
    if (g) g.theirs.push(t);
    else groups.push({ mine: null, theirs: [t] });
  }
  return groups.map(g => ({ mine: g.mine, all: members(g) }));
}

// à égalité, le même choix sur tous les appareils
const byTitle = (a, b) => (b.edited || 0) - (a.edited || 0) || (a.added || 0) - (b.added || 0)
    || order(a.title || '', b.title || '');
const byName = (a, b) => (b.edited || 0) - (a.edited || 0) || order(a.url, b.url) || order(a.name || '', b.name || '');
const byRecent = (a, b) => (b.updated || 0) - (a.updated || 0) || order(a.rule || '', b.rule || '')
    || order(a.series || '', b.series || '') || order(a.cover || '', b.cover || '');
// le statut choisi en dernier
const byStatus = (a, b) => b.statusAt - a.statusAt || order(a.status, b.status);
const lowest = list => list.map(m => m.id).sort()[0];

function build(common, place) {
  const read = { id: common.id, title: common.title, url: place.url, page: place.page,
    updated: place.updated, added: common.added };
  if (place.pos) read.pos = place.pos;
  if (place.device) read.device = place.device;
  if (place.deviceName) read.deviceName = place.deviceName;
  if (common.series) read.series = common.series;
  if (common.rule) read.rule = common.rule;
  if (common.edited) read.edited = common.edited;
  if (common.status) {
    read.status = common.status;
    read.statusAt = common.statusAt;
  }
  if (common.cover) read.cover = common.cover;
  return read;
}

function mergeRead(group, me) {
  const { mine, all } = group;
  const places = [];
  if (mine) {
    places.push(placeOf(mine));
    if (mine.other) places.push(placeOf(mine.other));
  }
  for (const m of all) if (m !== mine) places.push(placeOf(m));
  // à la même milliseconde, le même vainqueur sur les deux appareils
  const latest = places.reduce((a, b) => (b.updated > a.updated
      || (b.updated === a.updated && order(b.device, a.device) > 0) ? b : a));
  const titled = all.slice().sort(byTitle)[0];
  const recent = all.slice().sort(byRecent);
  const added = all.map(m => m.added || 0).filter(v => v > 0);
  // le statut a sa propre date : il ne dépend pas de l'appareil le plus avancé dans la lecture
  const marked = all.filter(m => m.statusAt > 0 && STATUSES.includes(m.status)).sort(byStatus)[0];
  const common = {
    id: lowest(all), title: titled.title || '', edited: titled.edited || 0,
    added: added.length ? Math.min(...added) : 0,
    series: (recent.find(m => m.series) || {}).series || '',
    rule: (recent.find(m => m.rule) || {}).rule || '',
    cover: (recent.find(m => m.cover) || {}).cover || '',
    status: marked ? marked.status : '', statusAt: marked ? marked.statusAt : 0,
  };
  const shared = build(common, latest);
  let local;
  if (!mine) local = build(common, latest);
  else {
    const own = places[0];
    if (latest === own) local = build(common, own);
    else if (latest.device === me || samePlace(latest, own)) local = build(common, latest);
    else { // l'autre appareil est plus avancé : on le propose, sans rien changer ici
      local = build(common, own);
      local.other = latest;
    }
  }
  return { local, shared, time: Math.max(latest.updated, common.edited, common.added, common.statusAt) };
}

function mergeSite(group) {
  const titled = group.all.slice().sort(byName)[0];
  const site = { id: lowest(group.all), name: titled.name || '', url: titled.url };
  if (titled.edited) site.edited = titled.edited;
  return { local: site, shared: site, time: titled.edited || 0 };
}

function mergeGone(a, b, now) {
  const found = new Map();
  for (const g of (a || []).concat(b || [])) {
    if (g.time <= now - FORGET) continue;
    const id = JSON.stringify([g.kind, g.id, g.key]);
    if (!found.has(id) || found.get(id).time < g.time) found.set(id, g);
  }
  return [...found.values()];
}

function mergeKind(kind, mine, theirs, same, one, gone, renamed) {
  const local = [], shared = [];
  for (const group of join(mine || [], theirs || [], same)) {
    const result = one(group);
    // supprimé quelque part, et pas repris depuis : on ne le fait pas revenir
    const dead = gone.some(g => g.kind === kind && g.time > result.time
        && group.all.some(m => m.id === g.id || (g.key && keyOf(kind, m) === g.key)));
    if (dead) continue;
    if (group.mine && group.mine.id !== result.local.id) renamed[group.mine.id] = result.local.id;
    local.push(result.local);
    shared.push(result.shared);
  }
  return { local, shared };
}

/**
 * local : {sites, reads, gone} de cet appareil ; cloud : la copie en ligne (ou null) ;
 * me : le nom de cet appareil. Renvoie ce qu'il faut garder ici et ce qu'il faut mettre en ligne.
 */
function merge(local, cloud, me, now) {
  const other = cloud || {};
  const gone = mergeGone(local.gone, other.gone, now);
  const renamed = {};
  const reads = mergeKind('reads', local.reads, other.reads, sameSeries, g => mergeRead(g, me), gone, renamed);
  const sites = mergeKind('sites', local.sites, other.sites, sameSitePage, mergeSite, gone, renamed);
  return {
    renamed,
    local: { sites: sites.local, reads: reads.local, gone },
    cloud: { v: 1, sites: sites.shared, reads: reads.shared, gone },
  };
}

/** Remet en place une sauvegarde. Rien n'est supprimé : les séries ajoutées depuis restent. */
function restore(local, saved, me, name, now) {
  const result = JSON.parse(JSON.stringify({ sites: local.sites, reads: local.reads, gone: local.gone || [] }));
  now = stamp(now, ...result.gone.map(g => g.time)); // après toutes les suppressions
  for (const kind of ['sites', 'reads']) {
    const same = kind === 'sites' ? sameSitePage : sameSeries;
    for (const old of saved[kind] || []) {
      let i = result[kind].findIndex(m => m.id === old.id);
      if (i < 0) i = result[kind].findIndex(m => same(m, old));
      const item = JSON.parse(JSON.stringify(old));
      delete item.other;
      item.edited = now; // plus récent que tout : les autres appareils suivront
      if (kind === 'reads') {
        const present = i < 0 ? {} : result[kind][i];
        // une série jamais commencée le reste ; une vieille sauvegarde sans statut ne l'efface pas
        item.updated = item.updated || present.updated ? now : 0;
        item.device = me;
        item.deviceName = name;
        const status = item.status || present.status;
        if (status) {
          item.status = status;
          item.statusAt = now;
        }
        if (!item.cover && present.cover) item.cover = present.cover;
      }
      if (i < 0) result[kind].push(item);
      else {
        item.id = result[kind][i].id;
        result[kind][i] = item;
      }
    }
  }
  return result;
}

module.exports = { merge, restore, stamp, samePlace, sameSeries, seriesKey, keyOf, placeOf };
