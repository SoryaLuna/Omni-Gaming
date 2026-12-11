'use strict';
// Page Discord : micro, sortie audio, partage d'écran et zoom, réglables sans recharger la page (voir shop-view.js).
//  - Partage d'écran (0.30) : la page demande « getDisplayMedia » ; Omni Gaming affiche son propre choix (écran ou fenêtre, avec ou sans le son de
//    l'ordinateur) et ne répond qu'à la page de Discord. Le son de l'ordinateur ne se capte qu'en entier (Windows) : voir shop-view.js.
//  - Micro : la page demande son micro à Chromium ; Omni Gaming répond selon l'interrupteur « Accès micro ». Pour couper un micro déjà ouvert sans
//    recharger, un petit script posé dans la page garde les pistes audio du micro et les met en sourdine (track.enabled) : la sourdine propre de
//    Discord continue de fonctionner (on se souvient de ce que Discord voulait et on le rétablit à la réactivation).
//  - Sortie audio : le son de la page entière est coupé ou rétabli (setAudioMuted), et la permission « choix de la sortie » suit l'interrupteur.
//  - Zoom : de 50 % à 200 % par pas de 10 %, enregistré dans les réglages de l'utilisateur de Windows.
// Aucun mot de passe, jeton ni contenu de la page n'est lu : le script ne touche qu'aux pistes du micro.

const DEFAULTS = { mic: true, audio: true, screen: true, zoom: 1 };
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2;
const ZOOM_STEP = 0.1;

function cleanZoom(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULTS.zoom;
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, n)) * 100) / 100;
}

// Cran de zoom suivant (dir = +1) ou précédent (dir = -1) ; 0 = retour à 100 %.
function stepZoom(cur, dir) {
  if (!dir) return 1;
  const next = Math.round((cleanZoom(cur) + (dir > 0 ? ZOOM_STEP : -ZOOM_STEP)) * 10) / 10;
  return cleanZoom(next);
}

function cleanPrefs(p) {
  const o = p && typeof p === 'object' ? p : {};
  return { mic: o.mic !== false, audio: o.audio !== false, screen: o.screen !== false, zoom: cleanZoom(o.zoom == null ? DEFAULTS.zoom : o.zoom) };
}

// Script à exécuter dans la page Discord (monde principal) : pose la surveillance du micro la première fois, puis règle l'état voulu.
function micScript(on) {
  return '(function(){try{' +
    'var w=window;' +
    'if(!w.__omni){' +
      'var st=w.__omni={mic:true,tracks:[]};' +
      'var P=w.MediaStreamTrack&&w.MediaStreamTrack.prototype;' +
      'var d=P&&Object.getOwnPropertyDescriptor(P,"enabled");' +
      'var hook=function(t){' +
        'if(!d||!d.get||!d.set||t.__omniHooked)return;t.__omniHooked=true;t.__omniWant=d.get.call(t);' +
        'Object.defineProperty(t,"enabled",{configurable:true,get:function(){return d.get.call(t);},' +
        'set:function(v){t.__omniWant=!!v;d.set.call(t,st.mic?!!v:false);}});' +
        'st.tracks.push(t);if(!st.mic)d.set.call(t,false);};' +
      'var md=w.navigator&&w.navigator.mediaDevices;' +
      'if(md&&md.getUserMedia){var orig=md.getUserMedia.bind(md);' +
        'md.getUserMedia=function(c){return orig(c).then(function(s){try{s.getAudioTracks().forEach(hook);}catch(e){}return s;});};}' +
      'st.apply=function(){st.tracks=st.tracks.filter(function(t){return t.readyState!=="ended";});' +
        'st.tracks.forEach(function(t){d.set.call(t,st.mic?t.__omniWant!==false:false);});};' +
    '}' +
    'w.__omni.mic=' + (on ? 'true' : 'false') + ';if(w.__omni.apply)w.__omni.apply();' +
  '}catch(e){}})();';
}

module.exports = { DEFAULTS, ZOOM_MIN, ZOOM_MAX, ZOOM_STEP, cleanZoom, stepZoom, cleanPrefs, micScript };
