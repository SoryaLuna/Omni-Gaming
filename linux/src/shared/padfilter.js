'use strict';
// Filtre des « manettes » vues par le navigateur, et détection du périphérique utilisé (manette ou clavier / souris).
// Certains casques (par exemple le Sony INZONE H9 II, interface « Chat ») et d'autres appareils (claviers, souris, récepteurs audio)
// se déclarent comme des manettes à Windows : sans filtre, Omni basculait en « mode manette » dès qu'on touchait le volume du casque,
// et affichait le nom du casque comme manette détectée. Module pur (aucune dépendance au navigateur) : chargé par la page et testé par Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniPadFilter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Noms d'appareils audio ou de saisie qui ne sont jamais une manette de jeu.
  const NOT_A_PAD = new RegExp([
    'head\\s?set', 'head\\s?phone', 'casque', 'ear\\s?bud', 'earphone', 'micro(?:phone)?\\b', '\\bmic\\b', 'audio', 'speaker', 'haut-?parleur',
    'sound\\s?(?:card|bar|blaster)', '\\bdac\\b', 'dongle', '\\bchat\\b', 'inzone', 'arctis', 'kraken', 'hyperx', 'turtle\\s?beach', 'pulse\\s?3d',
    'corsair\\s+void', 'astro\\s+a\\d', 'sennheiser', 'jabra', 'airpods', 'wh-1000', 'wf-1000', 'keyboard', 'clavier', '\\bmouse\\b', 'souris', 'touchpad', 'trackpad'
  ].join('|'), 'i');

  function nameOf(pad) { return String(pad && typeof pad === 'object' ? pad.id : pad || ''); }

  // Cet appareil est-il une vraie manette ? Branché, au nom qui n'est pas celui d'un casque ou d'un clavier, et avec de quoi jouer
  // (au moins 4 boutons ; et deux axes, sauf disposition « standard » qui en garantit quatre).
  function isGamepad(pad) {
    if (!pad || typeof pad !== 'object' || pad.connected === false) return false;
    if (NOT_A_PAD.test(nameOf(pad))) return false;
    const buttons = pad.buttons ? pad.buttons.length : 0;
    const axes = pad.axes ? pad.axes.length : 0;
    if (buttons < 4) return false;
    if (pad.mapping !== 'standard' && axes < 2) return false;
    return true;
  }

  function realPads(list) {
    return Array.from(list || []).filter(isGamepad);
  }

  // Nom lisible : sans le détail technique entre parenthèses (« Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e …) »).
  function shortName(id) {
    return String(id == null ? '' : id).replace(/\s*\(.*$/, '').trim();
  }

  // Un appui sur n'importe quel bouton, ou un stick poussé nettement (axes 0 à 3 : les deux sticks), compte comme « on utilise la manette ».
  function touched(pad) {
    if (!isGamepad(pad)) return false;
    for (const b of pad.buttons || []) if (b && (b.pressed || b.value > 0.5)) return true;
    const n = Math.min(4, pad.axes ? pad.axes.length : 0);
    for (let i = 0; i < n; i++) if (Math.abs(pad.axes[i]) > 0.55) return true;
    return false;
  }
  function anyTouched(list) {
    return Array.from(list || []).some(touched);
  }
  // La manette réellement utilisée à cet instant (la première dont un bouton ou un stick est actionné), sinon null.
  // Avec plusieurs manettes branchées (Xbox, puis Sony, puis Switch…), c'est celle-là qui décide des icônes affichées.
  function activePad(list) {
    return Array.from(list || []).find(touched) || null;
  }

  // Souris : un déplacement compte seulement s'il est réel. Le navigateur renvoie aussi des « mouvements » immobiles quand la page change sous
  // un curseur qui ne bouge pas (une liste qui défile, une fenêtre qui s'ouvre) : ils ne doivent pas faire repasser en mode souris.
  function createPointerWatch(minPx) {
    const min = Number.isFinite(minPx) ? minPx : 4;
    let lx = null, ly = null;
    return {
      moved(x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        if (lx === null) { lx = x; ly = y; return false; }   // première position : simple repère
        const far = Math.hypot(x - lx, y - ly) >= min;
        if (far) { lx = x; ly = y; }
        return far;
      }
    };
  }

  // Les touches qui ne comptent pas à elles seules (Maj, Ctrl, Alt, Windows, Verr. Maj).
  function isRealKey(key) {
    return !/^(Shift|Control|Alt|AltGraph|Meta|OS|CapsLock|NumLock|ScrollLock|Dead|Unidentified)$/.test(String(key || ''));
  }

  return { NOT_A_PAD, isGamepad, realPads, shortName, touched, anyTouched, activePad, createPointerWatch, isRealKey };
});
