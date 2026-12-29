// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 (demandé) : ce qui se synchronise avec le téléphone, choisi sous le QR code et gardé. Une partie décochée n'est ni envoyée ni reçue :
// le téléphone garde alors ce qu'il avait (le paquet dit quoi dans « skip »).
'use strict';

const KEYS = ['cards', 'games', 'wheels', 'cats', 'media', 'reading'];

// Tout est coché tant qu'on n'a rien décoché.
function clean(choice) {
  const c = choice && typeof choice === 'object' ? choice : {};
  return Object.fromEntries(KEYS.map(k => [k, c[k] !== false]));
}

// Une application du téléphone d'avant la 2.0.1 ne sait pas « garder ce qu'elle avait » : on lui envoie tout, sinon elle viderait ses listes.
function canSkip(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version || ''));
  if (!m) return false;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return a > 2 || (a === 2 && (b > 0 || c >= 1));
}

// Le paquet pour le téléphone sans les parties décochées.
function trim(payload, choice) {
  const c = clean(choice);
  const out = Object.assign({}, payload);
  const skip = KEYS.filter(k => !c[k]);
  if (!c.games) out.games = [];
  if (!c.cats) out.cats = [];
  if (!c.wheels) { out.wheels = []; out.wheelLinks = {}; out.wheelUpdates = {}; }
  if (!c.media) out.media = { custom: [], hidden: [] };
  if (!c.cards) out.cards = { v: 1, packs: 0, cards: {} };
  if (!c.reading) delete out.lectures;
  if (skip.length) out.skip = skip;
  return out;
}

module.exports = { KEYS, clean, canSkip, trim };
