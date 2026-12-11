'use strict';
// Clavier à l'écran du mode console (AZERTY) : disposition et saisie du texte. Module pur, chargé par la page et testé par Node.
// La recherche ignore les accents et les majuscules : le clavier n'a donc ni accents ni minuscules.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniVKeys = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_LEN = 60;

  // Rangées de touches (disposition AZERTY française).
  const ROWS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['A', 'Z', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    ['Q', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'M'],
    ['W', 'X', 'C', 'V', 'B', 'N', '\'', '-', ':', '.']
  ];

  // Touches d'action, sous les lettres : [id, libellé].
  const ACTIONS = [['space', 'Espace'], ['back', 'Effacer'], ['clear', 'Tout effacer'], ['done', 'Terminé']];

  // Un caractère saisi au clavier physique est-il accepté ? (lettres, chiffres, espace, quelques signes) ; les accents sont gardés tels quels.
  const ACCEPT = /^[0-9A-Za-zÀ-ÖØ-öø-ÿ '\-:.&!]$/;

  function clean(text) {
    return String(text == null ? '' : text).replace(/\s+/g, ' ').replace(/^\s+/, '').slice(0, MAX_LEN);
  }

  // Applique une touche au texte et renvoie le nouveau texte. Un espace n'est jamais mis en tête ni doublé.
  //   key : un caractère ('A', '1', '\'') ou une action ('space' | 'back' | 'clear').
  function apply(text, key) {
    const t = clean(text);
    if (key === 'back') return t.slice(0, -1);
    if (key === 'clear') return '';
    if (key === 'space' || key === ' ') return t && !/ $/.test(t) && t.length < MAX_LEN ? t + ' ' : t;
    if (typeof key === 'string' && key.length === 1 && ACCEPT.test(key) && t.length < MAX_LEN) return t + key;
    return t;
  }

  // Touche du clavier physique (KeyboardEvent.key) -> touche à appliquer, ou null.
  function fromEvent(e) {
    if (!e || e.ctrlKey || e.altKey || e.metaKey) return null;
    if (e.key === 'Backspace') return 'back';
    if (e.key === ' ' || e.key === 'Spacebar') return 'space';
    if (typeof e.key === 'string' && e.key.length === 1 && ACCEPT.test(e.key)) return e.key;
    return null;
  }

  return { MAX_LEN, ROWS, ACTIONS, apply, fromEvent, clean };
});
