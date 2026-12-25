'use strict';
// Omni Gaming 1.3.6 (demandé) : le mini lecteur global. « probe » est placée dans les pages qu'Omni ouvre et pilote, et dans elles seules.
// Elle ne fait que deux choses : dire ce qui joue (titre, artiste, lecture ou pause) et obéir à « lecture / pause, suivant, précédent ».
// Elle ne lit ni le texte de la page, ni les champs, ni les témoins, et ne reçoit aucun moyen de parler à Omni : c'est Omni qui l'interroge.
// Pour les boutons, elle garde les commandes que le site déclare lui-même au système (MediaSession), celles des touches multimédia.

/* eslint-disable */
function probe() {
  if (window.top !== window || window.__omniMedia) return;
  var handlers = {}, seen = new Set();
  var session = navigator.mediaSession || null;
  try {
    if (session && session.setActionHandler) {
      var declare = session.setActionHandler;
      session.setActionHandler = function (action, handler) {
        if (handler) handlers[action] = handler; else delete handlers[action];
        return declare.apply(this, arguments);
      };
    }
    // Certains lecteurs (musique) jouent le son sans le poser dans la page : on les retient au moment où ils démarrent.
    var media = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
    if (media) {
      var start = media.play;
      media.play = function () {
        seen.delete(this); seen.add(this);
        if (seen.size > 24) seen.delete(seen.values().next().value);
        return start.apply(this, arguments);
      };
    }
  } catch (e) { /* page qui interdit ces réglages : on lit ce qui est visible */ }

  // Un élément qu'on entend : ni muet (les bandes-annonces automatiques le sont), ni bruitage de quelques secondes.
  var audible = function (m) { return !m.muted && m.volume > 0 && !m.ended && m.readyState > 0 && !(m.duration < 30); };
  var current = function () {
    var all = new Set(seen);
    document.querySelectorAll('video,audio').forEach(function (m) { all.add(m); });
    var list = Array.from(all).filter(audible);
    return list.find(function (m) { return !m.paused; }) || list.find(function (m) { return m.currentTime > 0.5; }) || null;
  };
  var playing = function (m) {
    var state = session ? session.playbackState : 'none';
    return state === 'playing' ? true : state === 'paused' ? false : !!m && !m.paused;
  };
  var text = function (v) { return String(v || '').replace(/\S+@\S+/g, '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 120); };

  var read = function () {
    var m = current(), meta = session && session.metadata, on = playing(m);
    if (!m && !on && !(meta && session.playbackState === 'paused')) return '';
    return JSON.stringify({
      playing: on,
      title: text(meta && meta.title), artist: text(meta && (meta.artist || meta.album)),
      next: !!handlers.nexttrack, prev: !!handlers.previoustrack,
      // 1.3.8 : où en est la vidéo (des nombres seulement), pour écrire au journal quand elle cesse d'avancer
      at: m ? Math.round(m.currentTime) : 0, held: m ? !!m.paused : false, rs: m ? m.readyState : 0, ns: m ? m.networkState : 0, err: m && m.error ? m.error.code : 0
    });
  };
  var act = function (action) {
    var m = current(), on = playing(m);
    var name = action === 'next' ? 'nexttrack' : action === 'prev' ? 'previoustrack' : on ? 'pause' : 'play';
    try {
      if (handlers[name]) { handlers[name]({ action: name }); return 'ok'; }
      if (action === 'playpause' && m) {
        if (on) m.pause(); else { var p = m.play(); if (p && p.catch) p.catch(function () {}); }
        return 'ok';
      }
    } catch (e) { /* le site a refusé */ }
    return '';
  };
  Object.defineProperty(window, '__omniMedia', { value: Object.freeze({ read: read, act: act }) });
}

const ACTIONS = ['playpause', 'next', 'prev'];
const source = () => '(' + probe.toString() + ')();';
const READ = 'window.__omniMedia ? window.__omniMedia.read() : ""';
const actScript = action => (ACTIONS.includes(action) ? 'window.__omniMedia ? window.__omniMedia.act("' + action + '") : ""' : '');

// Ce que la page répond : on ne garde que ce qui est prévu, avec des tailles raisonnables.
function parse(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 2000) return null;
  let m;
  try { m = JSON.parse(raw); } catch (e) { return null; }
  if (!m || typeof m !== 'object') return null;
  const text = v => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 120) : '');
  const num = v => (Number.isFinite(v) && v > 0 ? Math.min(1e6, Math.round(v)) : 0);
  return { playing: m.playing === true, title: text(m.title), artist: text(m.artist), next: m.next === true, prev: m.prev === true, at: num(m.at), held: m.held === true, rs: num(m.rs), ns: num(m.ns), err: num(m.err) };
}

module.exports = { source, READ, actScript, parse, ACTIONS };
