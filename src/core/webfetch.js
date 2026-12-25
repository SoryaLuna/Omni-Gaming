'use strict';
// Omni Gaming 1.3.12 (audit B10) : les demandes Internet d'Omni, avec une limite d'attente.
// Node attend 5 minutes un serveur qui ne répond plus : pendant ce temps, la synchronisation d'un magasin restait bloquée. Ici, le serveur a
// 45 secondes pour commencer à répondre. La durée d'un téléchargement n'est pas limitée : une connexion lente peut finir un gros fichier.

const START_MS = 45000;

function createWebFetch(fetchImpl, startMs) {
  const ms = startMs > 0 ? startMs : START_MS;
  return async (url, init) => {
    const outer = init && init.signal;
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(new Error('Le serveur ne répond pas (' + Math.round(ms / 1000) + ' s).')), ms);
    try {
      return await fetchImpl(url, Object.assign({}, init, { signal: outer ? AbortSignal.any([outer, late.signal]) : late.signal }));
    } finally { clearTimeout(timer); }
  };
}

module.exports = { createWebFetch, START_MS };
