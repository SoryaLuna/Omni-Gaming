'use strict';
// Disposition du clavier (0.40.2) : les raccourcis du mode console suivent la POSITION des touches (comme ZQSD ou WASD dans un jeu), pas leur lettre :
// le bouton « LB » est la touche en haut à gauche du bloc de lettres, qui s'appelle « Q » sur un clavier QWERTY et « A » sur un clavier AZERTY.
// Ce module donne le nom écrit sur la touche (pour l'aide du bas) et dit si un évènement clavier est cette touche. Module pur, chargé par la page et testé par Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniKbd = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Touche (position) → bouton de la manette. « Q » et « E » sont les positions du clavier QWERTY (code « KeyQ » / « KeyE »).
  const POS = { lb: 'KeyQ', rb: 'KeyE' };

  // Écart connu entre deux dispositions pour les touches de lettres (position QWERTY → lettre écrite dessus). Ce qui n'y est pas = la même lettre.
  const AZERTY = { KeyQ: 'A', KeyA: 'Q', KeyW: 'Z', KeyZ: 'W', Semicolon: 'M', KeyM: ',' };

  function guess(lang) {
    const l = String(lang || '').toLowerCase();
    return /^fr(-|$)|-be$|^br(-|$)|^oc(-|$)|^wa(-|$)/.test(l) && !/^fr-(ch|ca)$/.test(l) ? 'azerty' : 'qwerty';
  }

  function nice(k) {
    const s = String(k == null ? '' : k);
    return s.length === 1 ? s.toUpperCase() : s;
  }

  // « deps.language » : langue du système (navigator.language) ; « deps.keyboard » : navigator.keyboard (getLayoutMap, peut manquer).
  function create(deps) {
    const d = deps || {};
    const learned = {};       // appris au fil des touches pressées : position → lettre
    let map = null;           // vrai plan du clavier (navigator.keyboard.getLayoutMap)
    let kind = guess(d.language);
    const listeners = [];
    const changed = () => { for (const f of listeners) { try { f(); } catch (e) { /* un abonné ne doit pas gêner les autres */ } } };

    // 1.0 : en « English (United States) », l'aide affiche toujours les lettres d'un clavier QWERTY (Q·E), quel que soit le clavier réel.
    let forced = null;

    function label(code) {
      if (forced === 'qwerty') { const q = /^Key([A-Z])$/.exec(code); if (q) return q[1]; }
      if (learned[code]) return learned[code];
      if (map && typeof map.get === 'function') { const v = map.get(code); if (v) return nice(v); }
      if (kind === 'azerty' && AZERTY[code]) return AZERTY[code];
      const m = /^Key([A-Z])$/.exec(code);
      return m ? m[1] : String(code);
    }

    // Lit le plan du clavier du système si le navigateur le permet.
    function load() {
      const kb = d.keyboard;
      if (!kb || typeof kb.getLayoutMap !== 'function') return Promise.resolve(false);
      return Promise.resolve().then(() => kb.getLayoutMap()).then(m => { map = m; changed(); return true; }, () => false);
    }

    // Chaque touche pressée dit ce qui est écrit dessus : on retient la lettre (la plus fiable, même sans getLayoutMap).
    function learn(e) {
      if (!e || !e.code || typeof e.key !== 'string' || e.key.length !== 1 || !/^Key[A-Z]$/.test(e.code) || !/\p{L}/u.test(e.key)) return;
      const v = e.key.toUpperCase();
      if (learned[e.code] === v) return;
      learned[e.code] = v;
      changed();
    }

    // Cet évènement est-il le bouton « lb » / « rb » ? (par la position ; sans « code », par la lettre QWERTY ou AZERTY usuelle)
    function is(btn, e) {
      const pos = POS[btn];
      if (!pos || !e) return false;
      if (e.code) return e.code === pos;
      const k = String(e.key || '').toLowerCase();
      return btn === 'lb' ? (k === 'q' || k === 'a') : k === 'e';
    }

    return {
      label, load, learn, is,
      force: (k) => { const v = k === 'qwerty' ? 'qwerty' : null; if (v !== forced) { forced = v; changed(); } },
      pairLabel: () => label(POS.lb) + '·' + label(POS.rb),
      onChange: (f) => { listeners.push(f); },
      kind: () => forced || (map && map.get && map.get('KeyQ') ? (String(map.get('KeyQ')).toLowerCase() === 'a' ? 'azerty' : 'qwerty') : kind)
    };
  }

  return { create, guess, POS, AZERTY };
});
