'use strict';
// Icônes de boutons de manette : Xbox (A B X Y), PlayStation (✕ ○ □ △), Nintendo (B A Y X : les lettres sont à la place physique).
// La famille est reconnue au numéro de fabricant / produit, puis au nom que donne la manette ; un réglage permet de la forcer.
// Module pur, chargé par la page et testé par Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniGlyphs = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FAMILIES = ['xbox', 'playstation', 'nintendo'];
  const CHOICES = ['auto', 'xbox', 'playstation', 'nintendo'];
  const NAMES = { xbox: 'Xbox', playstation: 'PlayStation', nintendo: 'Nintendo' };

  // Fabricants : Microsoft 045e, Sony 054c, Nintendo 057e. (8BitDo 2dc8, Logitech 046d, etc. : nom de la manette, sinon disposition Xbox.)
  const VENDORS = { '045e': 'xbox', '054c': 'playstation', '057e': 'nintendo' };

  // « id » est la chaîne donnée par le navigateur, par exemple « Xbox 360 Controller (XInput STANDARD GAMEPAD) »,
  // « Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc) » (c'est le nom d'une DualShock 4 / DualSense) ou « Pro Controller (… Vendor: 057e …) ».
  function detect(pad) {
    const id = String(pad && typeof pad === 'object' ? pad.id : pad || '');
    const vendor = String(pad && typeof pad === 'object' && pad.vendorId ? pad.vendorId : ((/vendor:\s*([0-9a-f]{4})/i.exec(id) || [])[1] || '')).toLowerCase().padStart(4, '0');
    if (VENDORS[vendor]) return VENDORS[vendor];
    const n = id.toLowerCase();
    if (/xbox|xinput|microsoft/.test(n)) return 'xbox';
    if (/dualshock|dualsense|playstation|\bps[2345]\b|sony|wireless controller/.test(n)) return 'playstation';
    if (/nintendo|switch|joy-?con|pro controller|\bsnes\b|\bnes\b/.test(n)) return 'nintendo';
    return '';
  }

  // Famille à afficher : le choix manuel s'il y en a un, sinon la manette reconnue, sinon Xbox (la disposition la plus répandue).
  function resolve(choice, pad) {
    if (FAMILIES.includes(choice)) return choice;
    return detect(pad) || 'xbox';
  }

  const SETS = {
    xbox:        { ok: 'A', back: 'B', x: 'X', y: 'Y', lt: 'LT·RT', lbrb: 'LB·RB', menu: '≡', rs: 'Stick D', r3: 'R3' },
    playstation: { ok: '✕', back: '○', x: '□', y: '△', lt: 'L2·R2', lbrb: 'L1·R1', menu: 'Options', rs: 'Stick D', r3: 'R3' },
    // Disposition Nintendo : le bouton du bas s'appelle B, celui de droite A, celui de gauche Y, celui du haut X.
    nintendo:    { ok: 'B', back: 'A', x: 'Y', y: 'X', lt: 'ZL·ZR', lbrb: 'L·R', menu: '+', rs: 'Stick D', r3: 'R3' }
  };

  // 0.40 : couleurs des boutons de face, comme sur les vraies manettes (A vert, B rouge, X bleu, Y jaune chez Xbox ; ✕ bleu, ○ rouge, □ rose, △ vert chez PlayStation).
  // Les boutons Nintendo n'ont pas de couleur : ils restent neutres. Les autres touches (gâchettes, menu, stick) sont neutres aussi.
  const COLORS = {
    xbox: { ok: '#6ec65b', back: '#f0524a', x: '#4aa3f0', y: '#f5c230' },
    playstation: { ok: '#6aa6ff', back: '#ff6b75', x: '#f08fd0', y: '#4fd1a5' },
    nintendo: {}
  };
  function color(family, key) {
    const set = COLORS[family];
    return (set && set[key]) || '';
  }

  function label(family, key) {
    const set = SETS[family] || SETS.xbox;
    return set[key] !== undefined ? set[key] : String(key);
  }

  // 0.40.2 : les boutons sont DESSINÉS (traits en SVG), plus écrits avec des caractères (✕ ○ □ △ ≡) : sous Windows, ces caractères viennent de polices différentes
  // dont la forme, la taille et la position changeaient d'un bouton à l'autre. Le texte (label) reste pour les lecteurs d'écran et en secours.
  const SYMBOLS = {
    cross: 'M7.2 7.2l9.6 9.6M16.8 7.2l-9.6 9.6',
    circle: 'M12 5.7a6.3 6.3 0 100 12.6 6.3 6.3 0 000-12.6z',
    square: 'M6.4 6.4h11.2v11.2H6.4z',
    triangle: 'M12 5.4l6.9 11.9H5.1z'
  };
  const PS_SYMBOL = { ok: 'cross', back: 'circle', x: 'square', y: 'triangle' };
  // Description du dessin d'une touche : { kind: 'face' | 'pair' | 'menu' | 'stick' | 'text', … }.
  function shape(family, key) {
    const fam = SETS[family] ? family : 'xbox';
    const text = label(fam, key);
    if (key === 'ok' || key === 'back' || key === 'x' || key === 'y') {
      if (fam === 'playstation') return { kind: 'face', sym: PS_SYMBOL[key], path: SYMBOLS[PS_SYMBOL[key]], color: color(fam, key), text };
      return { kind: 'face', letter: text, color: color(fam, key), text };
    }
    if (key === 'lbrb' || key === 'lt') return { kind: 'pair', parts: text.split('·'), text };
    if (key === 'menu') return { kind: 'menu', style: fam === 'nintendo' ? 'plus' : 'lines', text: fam === 'playstation' ? 'Options' : 'Menu' };
    if (key === 'rs' || key === 'r3') return { kind: 'stick', text };
    return { kind: 'text', text };
  }

  // Texte du réglage : « Auto (PlayStation) », « Xbox »…
  function describe(choice, pad) {
    if (FAMILIES.includes(choice)) return NAMES[choice];
    const f = detect(pad);
    return 'Auto' + (f ? ' (' + NAMES[f] + ')' : '');
  }

  // Choix suivant dans la liste (auto → xbox → playstation → nintendo → auto).
  function next(choice) {
    const i = CHOICES.indexOf(choice);
    return CHOICES[(i + 1) % CHOICES.length];
  }

  return { FAMILIES, CHOICES, NAMES, detect, resolve, label, color, describe, next, shape, SYMBOLS, SETS, COLORS };
});
