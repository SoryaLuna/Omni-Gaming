'use strict';
// « Ajouté le » d'un jeu = la date à laquelle il est entré dans la bibliothèque de son launcher (achat, offert, réclamé).
// Les launchers ne donnent pas tous cette date : quand ils la donnent, elle est lue ici dans un champ qui porte clairement ce sens ;
// sinon la fiche affiche « — » (comme « Acheté le »). On ne devine jamais : une date de création du jeu ou de mise à jour n'est PAS une date d'ajout.

const KEYS = ['acquisitionDate', 'acquiredAt', 'acquired', 'grantDate', 'entitlementDate', 'dateAdded', 'addedToLibraryAt', 'addedAt', 'purchaseDate', 'purchasedAt', 'purchase_date', 'date_purchased'];
const MIN_MS = Date.UTC(1995, 0, 1);

// Nombre (secondes ou millisecondes) ou texte → date ISO « AAAA-MM-JJ » (jour seulement), ou '' si ce n'est pas une date crédible.
function toDay(v, now) {
  let ms = NaN;
  if (typeof v === 'number' && Number.isFinite(v)) ms = v > 1e11 ? v : v * 1000;
  else if (typeof v === 'string' && v.trim()) {
    const t = v.trim();
    ms = /^\d{9,13}$/.test(t) ? (t.length > 10 ? Number(t) : Number(t) * 1000) : Date.parse(t);
  }
  const max = (Number.isFinite(now) ? now : Date.now()) + 86400000;
  if (!Number.isFinite(ms) || ms < MIN_MS || ms > max) return '';
  return new Date(ms).toISOString().slice(0, 10);
}

// Premier champ « date d'ajout » valide d'un objet (ou de plusieurs : le premier objet qui en a un).
function acquiredFrom(...objs) {
  for (const o of objs) {
    if (!o || typeof o !== 'object') continue;
    for (const k of KEYS) {
      const d = toDay(o[k]);
      if (d) return d;
    }
  }
  return '';
}

module.exports = { KEYS, toDay, acquiredFrom };
