'use strict';
// 1.1.3 : raccourcis clavier réglables (Options › Accessibilité). Module pur, chargé par la page, le processus principal et les tests.
// Une combinaison s'écrit « Ctrl+Shift+K » : elle contient Ctrl ou Alt, ou bien c'est une touche F1 à F11 (jamais une lettre seule, pour ne pas gêner la saisie).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniKeys = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ACTIONS = [['search', 'Chercher un jeu'], ['restart', 'Redémarrer Omni Gaming'], ['sync', 'Synchroniser'], ['library', 'Ouvrir la bibliothèque'],
    ['what', 'Ouvrir « À quoi jouer ? »'], ['downloads', 'Ouvrir les téléchargements'], ['foryou', 'Ouvrir « Pour toi »'], ['options', 'Ouvrir les options'], ['add', 'Ajouter un jeu'], ['console', 'Mode console (aller et retour)']];
  const DEFAULTS = { search: 'Ctrl+F', restart: 'Ctrl+R', sync: '', library: '', what: '', downloads: '', foryou: '', options: '', add: '', console: '' };
  // Déjà prises par le système ou par la saisie.
  const RESERVED = new Set(['Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+A', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+I', 'Alt+F4', 'F12', 'Ctrl+Tab', 'Alt+Tab']);

  function allowed(combo) {
    const s = String(combo || '');
    if (!s || RESERVED.has(s)) return false;
    const m = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Meta\+)?([A-Z0-9]|F([1-9]|1[01])|[,.;:!?/\\=+*<>-])$/.exec(s);
    if (!m) return false;
    return !!(m[1] || m[2] || /^F\d/.test(m[5]));
  }

  // Combinaison d'un événement clavier (« '' » : pas utilisable).
  function fromEvent(e) {
    if (!e) return '';
    let key = String(e.key || '');
    if (/^(Control|Alt|Shift|Meta|AltGraph|Dead)$/.test(key)) return '';
    if (key.length === 1) key = key.toUpperCase();
    const combo = (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.metaKey ? 'Meta+' : '') + key;
    return allowed(combo) ? combo : '';
  }

  // Réglage propre : valeurs d'origine pour ce qui manque, jamais deux actions sur la même combinaison.
  function clean(map) {
    const src = map && typeof map === 'object' ? map : {};
    const out = {};
    const used = new Set();
    for (const [a] of ACTIONS) {
      let v = typeof src[a] === 'string' ? src[a] : DEFAULTS[a];
      if (v && (!allowed(v) || used.has(v))) v = '';
      if (v) used.add(v);
      out[a] = v;
    }
    return out;
  }

  // La combinaison passe à cette action ; l'action qui l'avait n'en a plus.
  function assign(map, action, combo) {
    const out = clean(map);
    if (!(action in DEFAULTS) || (combo && !allowed(combo))) return out;
    if (combo) for (const a of Object.keys(out)) if (out[a] === combo) out[a] = '';
    out[action] = combo;
    return out;
  }

  const actionOf = (map, combo) => (combo ? Object.keys(DEFAULTS).find(a => clean(map)[a] === combo) || '' : '');

  return { ACTIONS, DEFAULTS, RESERVED, allowed, fromEvent, clean, assign, actionOf };
});
