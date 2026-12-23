'use strict';
// 1.1.4 (demandé) : tri de la liste de souhaits : Réduction, Prix ou Nom. Module pur, chargé par la page et testé par Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniWishSort = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MODES = ['off', 'price', 'name'];

  // « 4,99€ » → 4.99 ; un prix inconnu passe après tous les autres.
  function priceValue(s) {
    const t = String(s || '').replace(/[^\d.,]/g, '').replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
    const v = parseFloat(t);
    return Number.isFinite(v) ? v : Infinity;
  }

  const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'fr', { sensitivity: 'base', numeric: true });

  function sortWish(list, mode) {
    const compare = mode === 'name' ? byName
      : mode === 'price' ? (a, b) => (priceValue(a.price) - priceValue(b.price)) || byName(a, b)
        : (a, b) => ((b.off || 0) - (a.off || 0)) || byName(a, b);
    return (list || []).slice().sort(compare);
  }

  return { MODES, priceValue, sortWish };
});
