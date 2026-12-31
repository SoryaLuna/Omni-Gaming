'use strict';
// 1.1.3 (accessibilité) : changer le rôle des boutons de la manette en mode console. Les flèches, les sticks et le bouton Guide ne changent pas.
// Module pur, chargé par la page (mode console et Options), par le processus principal (nettoyage du réglage) et testé par Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniPadMap = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Numéros de la disposition « standard » des navigateurs.
  const DEFAULTS = { ok: 0, back: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, menu: 9, cursor: 11 };
  const ACTIONS = [['ok', 'Valider'], ['back', 'Retour'], ['x', 'Détails (X)'], ['y', 'Favori (Y)'], ['lb', 'Section précédente'], ['rb', 'Section suivante'],
    ['lt', 'Page précédente'], ['rt', 'Page suivante'], ['menu', 'Menu'], ['cursor', 'Curseur']];
  const NAMES = { 0: 'A (✕)', 1: 'B (○)', 2: 'X (□)', 3: 'Y (△)', 4: 'LB (L1)', 5: 'RB (R1)', 6: 'LT (L2)', 7: 'RT (R2)', 8: 'Vue (Share)', 9: 'Menu (Options)', 10: 'L3', 11: 'R3' };
  const FIXED = [12, 13, 14, 15, 16, 17];   // flèches, Guide et pavé tactile : jamais attribués
  const usable = n => Number.isInteger(n) && n >= 0 && n < 32 && !FIXED.includes(n);

  const buttonName = n => NAMES[n] || ('n° ' + n);

  // Réglage abîmé ou deux actions sur le même bouton : on revient à la disposition d'origine.
  function clean(map) {
    const out = {};
    const src = map && typeof map === 'object' ? map : {};
    for (const [a] of ACTIONS) out[a] = usable(src[a]) ? src[a] : DEFAULTS[a];
    return new Set(Object.values(out)).size === ACTIONS.length ? out : Object.assign({}, DEFAULTS);
  }

  // Donne ce bouton à l'action : l'action qui l'avait reçoit l'ancien bouton (échange), aucune ne reste sans bouton.
  function assign(map, action, index) {
    const out = clean(map);
    if (!(action in DEFAULTS) || !usable(index)) return out;
    const other = Object.keys(out).find(a => out[a] === index);
    if (other && other !== action) out[other] = out[action];
    out[action] = index;
    return out;
  }

  const isDefault = map => { const c = clean(map); return Object.keys(DEFAULTS).every(a => c[a] === DEFAULTS[a]); };

  // Table « bouton → action » à partir de la table d'origine (qui contient aussi flèches, Guide et pavé).
  function table(base, map) {
    const c = clean(map);
    const out = {};
    for (const [i, a] of Object.entries(base)) if (!(a in DEFAULTS) || FIXED.includes(Number(i))) out[i] = a;
    for (const a of Object.keys(DEFAULTS)) out[c[a]] = a;
    return out;
  }

  // Quelle icône montrer pour une action : celle de l'action qui se trouve d'origine sur ce bouton ('' : un bouton sans icône connue).
  function glyphFor(map, action) {
    const i = clean(map)[action];
    return Object.keys(DEFAULTS).find(a => DEFAULTS[a] === i) || '';
  }

  return { DEFAULTS, ACTIONS, buttonName, clean, assign, isDefault, table, glyphFor, usable };
});
