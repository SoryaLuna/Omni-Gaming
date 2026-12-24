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

        // ---- à l'écran ou non (1.2.16) : quand Omni n'affiche pas la page (chargée en arrière-plan, quittée, ou fenêtre d'Omni réduite), elle le sait,
        // comme un onglet caché d'un navigateur. Sans cela, elle croyait que la conversation était regardée : message marqué « lu » et aucune alerte.
        // Omni appelle window.__omniEcran(visible, auPremierPlan) (voir shop-view.js). Rien d'autre n'est lu ni changé. ----
        (function () {
          try {
            var host = String(location.hostname || '');
            var element = /(^|\.)element\.io$/.test(host);
            if (!(element || /(^|\.)discord\.com$/.test(host) || host === 'steamcommunity.com') || typeof document === 'undefined' || window.__omniEcran) return;
            var proto = window.Document && window.Document.prototype;
            var vis = proto && Object.getOwnPropertyDescriptor(proto, 'visibilityState');
            var realFocus = proto && proto.hasFocus;
            if (!vis || !vis.get || typeof realFocus !== 'function') return;
            var visible = false, front = false;
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return visible ? vis.get.call(document) : 'hidden'; } });
            Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return visible ? vis.get.call(document) === 'hidden' : true; } });
            document.hasFocus = function () { return front && realFocus.call(document); };
            // Tant que la page n'est pas devant, les avis « premier plan » du moteur ne lui parviennent pas.
            window.addEventListener('focus', function (e) { if (!front && e.isTrusted && e.target === window) e.stopImmediatePropagation(); }, true);
            window.__omniEcran = function (v, f) {
              visible = !!v; front = !!v && !!f;
              document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
              window.dispatchEvent(new Event(front ? 'focus' : 'blur'));
            };
            // La page voit aussi « alertes autorisées » quand elle le demande autrement (Element garde la vraie réponse).
            var perms = window.navigator && window.navigator.permissions;
            if (!element && perms && typeof perms.query === 'function') {
              var query = perms.query.bind(perms);
              perms.query = function (d) {
                if (d && d.name === 'notifications') return Promise.resolve({ name: 'notifications', state: 'granted', onchange: null, addEventListener: function () {}, removeEventListener: function () {} });
                return query(d);
              };
            }
          } catch (e) { /* la page reste intacte */ }
        })();
    }
  });
} catch (e) { /* ancien moteur : la page reste intacte */ }
