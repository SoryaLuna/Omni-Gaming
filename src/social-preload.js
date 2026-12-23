'use strict';
// 1.1.3 (demandé) : pages Element et chat Steam. Quand la page prépare une notification, son titre et le début du texte sont aussi donnés à
// Omni Gaming (ligne « [omni-msg] » lue par shop-view.js) pour le petit pop-up. Rien d'autre n'est lu, rien n'est écrit dans le journal.
// La même fonction est dans discord-preload.js (un script de page ne peut pas en charger un autre).
const { contextBridge } = require('electron');

try {
  contextBridge.executeInMainWorld({
    func: function () {
      try {
        var host = String(location.hostname || '');
        var element = /(^|\.)element\.io$/.test(host);
        if (!(element || /(^|\.)discord\.com$/.test(host) || host === 'steamcommunity.com') || window.__omniNotif) return;
        window.__omniNotif = true;
        var say = console.info.bind(console);
        var tell = function (title, opts) {
          try { say('[omni-msg] ' + JSON.stringify({ t: String(title == null ? '' : title).slice(0, 120), b: String((opts && opts.body) || '').slice(0, 300) })); } catch (e) { /* sans gravité */ }
        };
        var Real = window.Notification;
        var keep = element && !!Real;   // Element : ses notifications du système sont gardées en plus
        var Note = function (title, opts) {
          tell(title, opts);
          if (keep) return new Real(title, opts);
          return { title: String(title), body: (opts && opts.body) || '', tag: (opts && opts.tag) || '', data: opts && opts.data, onclick: null, onclose: null, close: function () {}, addEventListener: function () {}, removeEventListener: function () {} };
        };
        Object.defineProperty(Note, 'permission', { get: function () { return keep ? Real.permission : 'granted'; } });
        Note.requestPermission = function (cb) {
          if (keep) return Real.requestPermission(cb);
          if (typeof cb === 'function') cb('granted');
          return Promise.resolve('granted');
        };
        window.Notification = Note;
        var reg = window.ServiceWorkerRegistration && window.ServiceWorkerRegistration.prototype;
        if (reg && reg.showNotification) {
          var show = reg.showNotification;
          reg.showNotification = function (title, opts) { tell(title, opts); return keep ? show.call(this, title, opts) : Promise.resolve(); };
        }
      } catch (e) { /* la page reste intacte */ }
    }
  });
} catch (e) { /* ancien moteur : la page reste intacte */ }
