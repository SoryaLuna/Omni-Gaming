'use strict';
// Petit script exécuté dans la vue de Discord AVANT les scripts de la page (voir shop-view.js). Il ne lit ni ne change aucune donnée de Discord.
//
// 1. Taille de la fenêtre. La page de Discord compare « outerWidth − innerWidth » (et la hauteur) : au-delà de 160 pixels, elle croit que les outils
//    de développement sont ouverts à côté et EFFACE sa connexion du stockage de la page (elle ne la remet qu'en se fermant « pour de vrai »).
//    Dans Omni Gaming, la page est plus petite que la fenêtre (menu à gauche, barre du haut) : Discord se trompait et perdait la connexion à
//    chaque fermeture. Ici, la page voit sa propre taille comme taille de fenêtre : plus de faux « outils ouverts ».
// 2. Partage d'écran : la réponse de la page à sa demande (flux reçu, erreur, piste arrêtée) est écrite dans la console de la page
//    avec le préfixe « [omni-diag] », lu par Omni et noté dans le journal (nombres et noms d'erreur seulement, jamais de contenu).
//    Son de l'ordinateur (0.32) : les options « sans écho » de la page sont retirées avant l'appel (voir plus bas), et si le son échoue quand même,
//    Omni relance le partage sans le son plutôt que de laisser la page sans image.
const { contextBridge } = require('electron');

try {
  contextBridge.executeInMainWorld({
    func: function () {
      try {
        var host = String(location.hostname || '');
        if (!(host === 'discord.com' || /\.discord\.com$/.test(host))) return;
        var say = typeof console !== 'undefined' && console.info ? console.info.bind(console) : function () {};

        // ---- 0. messages reçus (1.1.3) : pour le petit pop-up d'Omni Gaming ; même code que social-preload.js ----
        (function () {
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
        })();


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
        // ---- 1. taille de la fenêtre ----
        var real = {};
        ['Width', 'Height'].forEach(function (k) {
          var outer = 'outer' + k, inner = 'inner' + k;
          var desc = null;
          try { desc = Object.getOwnPropertyDescriptor(window, outer); } catch (e) { desc = null; }
          real[k] = function () { try { return desc && desc.get ? desc.get.call(window) : 0; } catch (e) { return 0; } };
          try {
            Object.defineProperty(window, outer, {
              configurable: true, enumerable: true,
              get: function () { return window[inner]; },
              set: function () {}
            });
          } catch (e) { /* sans gravité */ }
        });
        setTimeout(function () {
          try { say('[omni-diag] win ' + JSON.stringify({ w: (real.Width() | 0) - (window.innerWidth | 0), h: (real.Height() | 0) - (window.innerHeight | 0) })); } catch (e) { /* sans gravité */ }
        }, 2500);

        // ---- 2. partage d'écran : mesures, et son de l'ordinateur ----
        // Le son se capte côté Omni (Windows) de deux façons : par application (« loopbackWithoutChrome », Windows 11, sans le son d'Omni donc sans écho)
        // ou en entier (« loopback »). Electron 43.4 et plus change de méthode quand la page demande une option « sans écho » (restrictOwnAudio,
        // suppressLocalAudioPlayback) : Omni retire donc ces deux options AVANT d'appeler le vrai getDisplayMedia et choisit lui-même la méthode.
        // Si une méthode échoue (« Could not start audio source », souvent un casque en surround 7.1), Omni (qui peut redonner à la page un « geste de
        // l'utilisateur ») relance le même partage avec l'autre méthode (__omniRetry(true)), puis, en dernier, SANS le son : l'image part au moins.
        var md = navigator.mediaDevices;
        if (md && typeof md.getDisplayMedia === 'function' && !md.__omniHook) {
          var orig = md.getDisplayMedia;
          var kind = function (v) { return v ? (typeof v === 'object' ? 'o' : '1') : '0'; };
          var copy = function (o) { var r = {}; for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; } return r; };
          var NOECHO = { restrictOwnAudio: 1, suppressLocalAudioPlayback: 1 };
          // Même demande sans les options « sans écho » (rend la demande elle-même si elle n'en avait pas).
          var strip = function (cc) {
            if (!cc || !cc.audio || typeof cc.audio !== 'object') return cc;
            var has = false, a = {}, k;
            for (k in cc.audio) { if (!Object.prototype.hasOwnProperty.call(cc.audio, k)) continue; if (NOECHO[k]) has = true; else a[k] = cc.audio[k]; }
            if (!has) return cc;
            var o = copy(cc); o.audio = Object.keys(a).length ? a : true; return o;
          };
          var noAudio = function (cc) { var o = copy(cc || {}); o.audio = false; if (!o.video) o.video = true; return o; };
          // Noms des options du son demandées par la page (jamais de valeurs autres que oui / non) : pour comprendre d'après le journal.
          var audioKeys = function (cc) {
            try {
              if (!cc || !cc.audio || typeof cc.audio !== 'object') return '';
              return Object.keys(cc.audio).filter(function (k) { return /^[A-Za-z]{3,30}$/.test(k); }).slice(0, 8).map(function (k) {
                var v = cc.audio[k]; return k + ':' + (v === true ? 'oui' : v === false ? 'non' : 'x');
              }).join(',');
            } catch (e) { return ''; }
          };
          // 0.33 — où le son se perd-il ? Trois mesures, notées dans le journal (des nombres seulement, jamais de contenu) :
          //  1. le niveau du son reçu de l'ordinateur (une écoute locale, non branchée sur les haut-parleurs : aucun écho) ;
          //  2. la page de Discord a-t-elle branché cette piste sur une connexion ? ; 3. combien d'octets de son part-il vers Discord ?
          var shared = {};
          var probeLevel = function (track, delay, span, tag) {
            setTimeout(function () {
              try {
                var AC = window.AudioContext || window.webkitAudioContext;
                if (!AC || !track || track.readyState !== 'live') { say('[omni-diag] gdm level ' + JSON.stringify({ t: tag, live: track ? track.readyState : '-' })); return; }
                var ctx = new AC();
                try { if (ctx.state === 'suspended' && ctx.resume) ctx.resume(); } catch (e) { /* sans gravité */ }
                var an = ctx.createAnalyser();
                an.fftSize = 1024;
                ctx.createMediaStreamSource(new MediaStream([track])).connect(an);
                var buf = new Float32Array(an.fftSize), peak = 0, sum = 0, n = 0;
                var iv = setInterval(function () {
                  try { an.getFloatTimeDomainData(buf); var m = 0; for (var i = 0; i < buf.length; i++) { var a = Math.abs(buf[i]); if (a > m) m = a; } if (m > peak) peak = m; sum += m; n++; } catch (e) { /* sans gravité */ }
                }, 100);
                setTimeout(function () {
                  clearInterval(iv);
                  try { say('[omni-diag] gdm level ' + JSON.stringify({ t: tag, peak: Math.round(peak * 1000), avg: n ? Math.round(sum / n * 1000) : 0, n: n, ctx: String(ctx.state || '').slice(0, 12), live: track.readyState })); } catch (e) { /* sans gravité */ }
                  try { ctx.close(); } catch (e) { /* sans gravité */ }
                }, span);
              } catch (e) { try { say('[omni-diag] gdm level ' + JSON.stringify({ t: tag, err: String(e && e.name || '').slice(0, 30) })); } catch (e2) { /* sans gravité */ } }
            }, delay);
          };
          var hooked = false;
          var hookConnections = function () {
            if (hooked) return;
            hooked = true;
            try {
              var wrap = function (obj, name, pick) {
                var f = obj && obj[name];
                if (typeof f !== 'function' || f.__omni) return;
                var w = function () {
                  var r = f.apply(this, arguments);
                  try {
                    var tr = pick.track(arguments);
                    if (tr && tr.kind === 'audio' && shared[tr.id]) {
                      var sender = pick.sender(this, r);
                      say('[omni-diag] gdm send ' + JSON.stringify({ ev: name, sender: sender ? 1 : 0 }));
                      if (sender && typeof sender.getStats === 'function') setTimeout(function () {
                        try {
                          sender.getStats().then(function (rep) {
                            var b = -1, k = -1;
                            rep.forEach(function (x) { if (x.type === 'outbound-rtp') { b = x.bytesSent | 0; k = x.packetsSent | 0; } });
                            say('[omni-diag] gdm send ' + JSON.stringify({ after: 6, bytes: b, packets: k }));
                          }, function () { /* sans gravité */ });
                        } catch (e) { /* sans gravité */ }
                      }, 6000);
                    }
                  } catch (e) { /* la page de Discord ne doit jamais en souffrir */ }
                  return r;
                };
                w.__omni = 1;
                try { Object.defineProperty(obj, name, { value: w, configurable: true, writable: true }); } catch (e) { /* sans gravité */ }
              };
              var PCp = window.RTCPeerConnection && window.RTCPeerConnection.prototype;
              var SNp = window.RTCRtpSender && window.RTCRtpSender.prototype;
              wrap(PCp, 'addTrack', { track: function (a) { return a[0]; }, sender: function (t, r) { return r; } });
              wrap(PCp, 'addTransceiver', { track: function (a) { return a[0] && typeof a[0] === 'object' && a[0].kind ? a[0] : null; }, sender: function (t, r) { return r && r.sender; } });
              wrap(SNp, 'replaceTrack', { track: function (a) { return a[0]; }, sender: function (t) { return t; } });
            } catch (e) { /* sans gravité */ }
          };
          // 0.33.1 : seulement quand le son de l'ordinateur n'a pas pu démarrer — quelles sorties son la page voit (la sortie par défaut de Windows est le premier suspect).
          // Noms d'appareils uniquement (lettres, chiffres, espaces), 6 appareils au plus ; rien d'autre n'est lu.
          var devicesDiag = function () {
            try {
              if (!md.enumerateDevices) return;
              md.enumerateDevices().then(function (list) {
                try {
                  var outs = [], ins = 0;
                  (list || []).forEach(function (d) {
                    if (d.kind === 'audioinput') { ins++; return; }
                    if (d.kind !== 'audiooutput') return;
                    var id = String(d.deviceId || '');
                    outs.push({ d: id === 'default' ? 'd' : (id === 'communications' ? 'c' : ''), l: String(d.label || '').replace(/[^A-Za-z0-9 ._()-]/g, '').slice(0, 40) });
                  });
                  outs.sort(function (x, y) { return (y.d ? 1 : 0) - (x.d ? 1 : 0); });
                  say('[omni-diag] gdm devices ' + JSON.stringify({ n: outs.length, i: ins, out: outs.slice(0, 6) }));
                } catch (e) { /* sans gravité */ }
              }, function () { /* sans gravité */ });
            } catch (e) { /* sans gravité */ }
          };
          var wrapped = function getDisplayMedia(c) {
            var t0 = Date.now();
            var want = 'v' + kind(c && c.video) + 'a' + kind(c && c.audio);
            var wantsAudio = !!(c && c.audio);
            var cFirst = wantsAudio ? strip(c) : c;
            var stripped = cFirst !== c;
            var seen = function () { try { return { vis: String(document.visibilityState || '').slice(0, 10), foc: !!document.hasFocus() }; } catch (e) { return {}; } };
            try { var s0 = seen(); say('[omni-diag] gdm call ' + JSON.stringify({ want: want, vis: s0.vis, foc: s0.foc, ak: audioKeys(c), strip: stripped ? 1 : 0 })); } catch (e) { /* sans gravité */ }
            return new Promise(function (resolve, reject) {
              var go = function (constraints, stage) {
                var p;
                try { p = orig.call(md, constraints); } catch (e0) { p = Promise.reject(e0); }
                p.then(function (s) {
                  try {
                    var vt = s.getVideoTracks(), at = s.getAudioTracks();
                    var st = vt[0] && vt[0].getSettings ? vt[0].getSettings() : {};
                    var sn = seen();
                    say('[omni-diag] gdm ok ' + JSON.stringify({ want: want, st: stage, v: vt.length, a: at.length, w: st.width | 0, h: st.height | 0, fps: Math.round(st.frameRate || 0), surface: String(st.displaySurface || '').slice(0, 12), vis: sn.vis, foc: sn.foc,
                      al: at[0] ? String(at[0].label || '').replace(/[^A-Za-z0-9 ._()-]/g, '').slice(0, 40) : '', am: at[0] ? (at[0].muted ? 1 : 0) : -1, ae: at[0] ? (at[0].enabled ? 1 : 0) : -1 }));
                    if (at[0]) { shared[at[0].id] = 1; hookConnections(); probeLevel(at[0], 800, 2500, 2); probeLevel(at[0], 10000, 2500, 10); }
                    s.getTracks().forEach(function (t) {
                      t.addEventListener('ended', function () { say('[omni-diag] gdm ended ' + JSON.stringify({ kind: t.kind, after: Math.round((Date.now() - t0) / 1000) })); });
                    });
                    setTimeout(function () {
                      try { say('[omni-diag] gdm state ' + JSON.stringify({ after: 4, v: vt[0] ? vt[0].readyState : '-', muted: vt[0] ? !!vt[0].muted : null, a: at[0] ? at[0].readyState : '-', am: at[0] ? (at[0].muted ? 1 : 0) : -1 })); } catch (e) { /* sans gravité */ }
                    }, 4000);
                  } catch (e) { /* sans gravité */ }
                  resolve(s);
                }, function (err) {
                  var name = String(err && err.name || '');
                  // Le son n'a pas pu démarrer : on garde la promesse de la page en attente et on laisse Omni relancer sans le son (2,5 s au plus).
                  var retry = wantsAudio && stage !== 'C' && (name === 'NotReadableError' || name === 'OverconstrainedError');
                  try { say('[omni-diag] gdm error ' + JSON.stringify({ want: want, st: stage, name: name.slice(0, 40), msg: String(err && err.message || '').slice(0, 100), retry: retry ? 1 : 0 })); } catch (e) { /* sans gravité */ }
                  if (wantsAudio && name === 'NotReadableError') devicesDiag();
                  if (!retry) { reject(err); return; }
                  var done = false;
                  var timer = setTimeout(function () { if (!done) { done = true; try { delete window.__omniRetry; } catch (e) { /* sans gravité */ } reject(err); } }, 2500);
                  try {
                    // __omniRetry(true) : même demande AVEC le son (Omni répond alors avec une autre méthode de capture, 0.34) ; __omniRetry() : sans le son.
                    Object.defineProperty(window, '__omniRetry', { configurable: true, enumerable: false, writable: true, value: function (withSound) {
                      if (done) return;
                      done = true; clearTimeout(timer);
                      try { delete window.__omniRetry; } catch (e) { /* sans gravité */ }
                      if (withSound === true) go(cFirst, 'R'); else go(noAudio(c), 'C');
                    } });
                  } catch (e) { done = true; clearTimeout(timer); reject(err); }
                });
              };
              go(cFirst, stripped ? 'B' : 'A');
            });
          };
          try { Object.defineProperty(wrapped, 'toString', { value: function () { return 'function getDisplayMedia() { [native code] }'; } }); } catch (e) { /* sans gravité */ }
          try { Object.defineProperty(md, 'getDisplayMedia', { value: wrapped, configurable: true, writable: true }); Object.defineProperty(md, '__omniHook', { value: true }); } catch (e) { /* sans gravité */ }
        }
      } catch (e) { /* la page reste intacte */ }
    }
  });
} catch (e) { /* ancien moteur : la page reste intacte */ }
