// SPDX-License-Identifier: GPL-3.0-or-later
// Les lectures qui arrivent d'un autre appareil (QR code d'Omni ou fichier) : on les réunit avec celles du PC,
// avec les mêmes règles que la synchronisation en ligne. Le transport est celui d'Omni (core/phonesync.js).
'use strict';
const { merge } = require('./merge');

const WEB = /^https?:\/\//i;

const isText = v => typeof v === 'string';

/** Ce qui arrive de l'autre appareil : on ne garde que les éléments bien formés. */
function clean(data) {
  const list = v => (Array.isArray(v) ? v.filter(o => o && typeof o === 'object') : []);
  return {
    sites: list(data.sites).filter(s => isText(s.id) && isText(s.name) && isText(s.url) && WEB.test(s.url)),
    reads: list(data.reads).filter(r => isText(r.id) && isText(r.title) && isText(r.url)
        && (r.url === '' || WEB.test(r.url))).map(r => Object.assign({}, r, { other: undefined })),
    gone: list(data.gone).filter(g => (g.kind === 'sites' || g.kind === 'reads') && isText(g.id)
        && Number.isFinite(g.time)),
  };
}

/**
 * Réunit la bibliothèque reçue et celle du PC (mêmes règles que la synchronisation en ligne).
 * Renvoie ce qu'il faut répondre, et ce qui a changé ici.
 */
function receive(store, data, now = Date.now()) {
  const before = store.snapshot();
  const result = merge(before, clean(data), store.device(), now);
  const known = new Set(before.reads.map(r => result.renamed[r.id] || r.id));
  const kept = new Set(result.local.reads.map(r => r.id));
  const added = result.local.reads.filter(r => !known.has(r.id)).length;
  const removed = [...known].filter(id => !kept.has(id)).length;
  const changed = JSON.stringify(before) !== JSON.stringify(result.local);
  if (changed) store.replaceAll(result.local, result.renamed);
  return { data: result.cloud, added, removed, changed, total: result.local.reads.length };
}

module.exports = { receive, clean };
