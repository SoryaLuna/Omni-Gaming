// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.2 (demandé) : retour aux deux styles du mode console de la 2.0, avec leurs nouveaux noms : « Cinéma » et « Mosaïque ».
// Les réglages gardent les identifiants de la 2.0 (« ps5 » et « xbox »), pour que rien ne se perde en passant d'une version à l'autre.
// Les sons et les icônes suivent le style (« auto »), sauf choix contraire dans les Options. Testable avec Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniConsoleStyle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const STYLES = [
    { id: 'ps5', label: 'Cinéma', sub: 'Une rangée d\'icônes en haut, le jeu en grand.' },
    { id: 'xbox', label: 'Mosaïque', sub: 'De grandes tuiles en bas, tes rubriques dessous.' }
  ];
  const normalize = v => (v === 'xbox' ? 'xbox' : 'ps5');
  const label = v => STYLES.find(s => s.id === normalize(v)).label;
  const pick = (st, key) => { const p = st && st[key]; return p && p !== 'auto' ? p : normalize(st && st.consoleStyle); };
  const soundPack = st => pick(st, 'consoleSoundPack');
  const iconStyle = st => pick(st, 'consoleIconStyle');
  return { STYLES, normalize, label, soundPack, iconStyle };
});
