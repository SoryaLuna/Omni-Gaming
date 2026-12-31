// 0.40.3 : texte d'un écran pour le mode console (« 2560×1440 · 144 Hz »). Même calcul que core/screens.js (modeText) ; ici pour la page.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniScreens = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function modeText(s) {
    const w = Number(s && s.width), h = Number(s && s.height), hz = Number(s && s.hz);
    return (w > 0 && h > 0 ? w + '×' + h : 'résolution inconnue') + (hz > 0 ? ' · ' + hz + ' Hz' : '');
  }
  return { modeText };
});
