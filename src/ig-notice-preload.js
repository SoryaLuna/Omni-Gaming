'use strict';
// Instant Gaming : quand tu es toi-même le partenaire dont le lien (« igr=… ») est ajouté aux pages, le site affiche à chaque page
// l'avis « Votre lien d'affiliation est correct, vous pouvez le partager ! ». Ce script, lancé avant la page (uniquement dans la session
// d'Instant Gaming), cache cet avis dès qu'il apparaît — fenêtre, bandeau ou boîte de dialogue du navigateur — sans toucher au lien :
// le paramètre « igr » reste ajouté aux adresses comme avant (voir core/shops.js), seul l'avis disparaît.
// Il ne fait rien d'autre : aucune autre fenêtre, aucun autre texte. Ce fichier doit rester autonome (aucun require relatif) :
// un script de préchargement « sandbox » n'en a pas le droit, et la fonction est envoyée telle quelle dans la page.
const { contextBridge, ipcRenderer } = require('electron');

function hideAffiliateNotice() {
  try {
    if (window.top !== window) return;
    if (!/(^|\.)instant-gaming\.com$/i.test(String(location.hostname))) return;
    var NOTICE = /lien d.?affiliation (?:est|semble) (?:correct|valide)|vous pouvez le partager/i;
    var plain = function (s) {
      try { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { return String(s == null ? '' : s); }
    };
    var matches = function (s) { return NOTICE.test(plain(s)); };

    // 1. Boîte de dialogue du navigateur (alert / confirm) : seul cet avis est avalé, les autres passent comme d'habitude.
    //    Les fonctions sont enveloppées dans un « Proxy » (nom et aspect « code natif » conservés), comme pour les clés d'accès.
    ['alert', 'confirm'].forEach(function (name) {
      var original = window[name];
      if (typeof original !== 'function') return;
      var desc = Object.getOwnPropertyDescriptor(window, name) || { writable: true, configurable: true, enumerable: true };
      var proxy = new Proxy(original, {
        apply: function (target, thisArg, args) {
          if (args && matches(args[0])) return name === 'confirm' ? true : undefined;
          return Reflect.apply(target, thisArg, args);
        }
      });
      try { Object.defineProperty(window, name, { value: proxy, writable: desc.writable !== false, configurable: desc.configurable !== false, enumerable: !!desc.enumerable }); } catch (e) { try { window[name] = proxy; } catch (e2) { /* tant pis */ } }
    });

    // 2. Avis dans la page : on remonte jusqu'à la plus petite enveloppe qui ne contient quasiment que cet avis (fenêtre, bandeau…), jamais
    //    une enveloppe qui contient aussi du contenu de la page, et on la cache pour de bon.
    var MARK = 'data-omni-hidden';
    var CODE = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|TITLE|HEAD|META)$/;
    var MAXNOTICE = 600;   // un avis est une courte phrase (et ses boutons)
    // Petit compte rendu pour le journal d'Omni (balise et noms de classes de ce qui a été caché, ce qui a été rétabli : jamais le contenu de la page).
    // Il passe par un événement du document ; le script de préchargement le transmet au programme.
    var notes = 0;
    var note = function (text) {
      try { if (notes >= 6) return; notes++; document.dispatchEvent(new CustomEvent('omni-ig-notice', { detail: String(text).slice(0, 220) })); } catch (e) { /* sans gravité */ }
    };
    var describe = function (el) {
      try {
        var cls = String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').replace(/\s+/g, '.').slice(0, 60);
        return el.tagName.toLowerCase() + (el.id ? '#' + String(el.id).slice(0, 30) : '') + (cls ? '.' + cls : '');
      } catch (e) { return '?'; }
    };
    var actions = [];
    var did = function (what) { if (actions.indexOf(what) < 0) actions.push(what); };
    var BACKDROP = /backdrop|overlay|mask|shade|dimmer|curtain/i;
    var graceUntil = 0;
    var css = null;
    // Texte réellement affiché sous un élément : sans le texte des balises de code (script, style, traductions embarquées dans la page), qui contiennent
    // souvent la phrase sans qu'aucun avis ne soit affiché. Borné pour rester rapide sur une très grosse page.
    var shown = function (el) {
      var out = '';
      try {
        if (el.nodeType === 3) return CODE.test((el.parentElement || {}).tagName || '') ? '' : String(el.nodeValue || '');
        var w = document.createTreeWalker(el, 4, { acceptNode: function (n) { var p = n.parentElement; return p && CODE.test(p.tagName) ? 2 : 1; } });
        var n;
        while ((n = w.nextNode()) && out.length < 30000) out += n.nodeValue + ' ';
      } catch (e) { /* page changée entre-temps */ }
      return out;
    };
    var textLen = function (el) { return shown(el).replace(/\s+/g, ' ').trim().length; };
    var styleOf = function (el) { try { return getComputedStyle(el); } catch (e) { return null; } };
    var addCss = function () {
      if (css || !document.head) return;
      try { css = document.createElement('style'); css.textContent = '[' + MARK + ']{display:none!important}'; document.head.appendChild(css); } catch (e) { css = null; }
    };
    var hide = function (el) {
      try { el.setAttribute(MARK, '1'); el.style.setProperty('display', 'none', 'important'); } catch (e) { /* élément disparu */ }
      addCss();
    };
    var envelope = function (start) {
      var own = textLen(start);
      var best = start;
      var cur = start.parentElement;
      for (var depth = 0; cur && depth < 8; depth++, cur = cur.parentElement) {
        if (cur === document.body || cur === document.documentElement || /^(MAIN|HEADER|FOOTER|NAV|FORM|ARTICLE)$/.test(cur.tagName)) break;
        if (textLen(cur) > own + 160) break;                       // il y a autre chose que l'avis et ses boutons
        var st = styleOf(cur);
        var fixed = !!st && (st.position === 'fixed' || st.position === 'sticky');
        if (!fixed) {
          var r = cur.getBoundingClientRect();
          if (r.width * r.height > 0.5 * window.innerWidth * window.innerHeight) break;   // trop grand pour être un avis : c'est la page
        }
        best = cur;
      }
      return best;
    };
    // Défilement : le site verrouille la page (classe sur « html » ET sur « body », bloc « overflow: hidden », corps fixé) pendant que sa fenêtre est ouverte,
    // et ne le rend qu'en la fermant lui-même. Comme on la cache sans passer par là, on rend nous-mêmes le défilement — seulement dans les secondes qui suivent
    // un avis caché : un verrou voulu par le site (fenêtre de connexion…) n'est jamais touché.
    var LOCKS = ['modal-open', 'modal-opened', 'swal2-shown', 'swal2-height-auto', 'swal2-no-backdrop', 'swal2-toast-shown', 'no-scroll', 'noscroll', 'no_scroll',
      'overflow-hidden', 'is-modal-open', 'modal-active', 'lock-scroll', 'scroll-lock', 'scroll-locked', 'is-locked', 'has-modal', 'popup-open', 'body-fixed'];
    var unlock = function () {
      try {
        var de = document.documentElement, b = document.body;
        if (!de || !b) return;
        [de, b].forEach(function (el) {
          var who = el === de ? 'html' : 'body';
          LOCKS.forEach(function (c) { if (el.classList.contains(c)) { el.classList.remove(c); did(who + ' -' + c); } });
          if (el.style.overflow === 'hidden') { el.style.removeProperty('overflow'); did(who + ' overflow'); }
          if (el.style.overflowY === 'hidden') { el.style.removeProperty('overflow-y'); did(who + ' overflow-y'); }
          if (el.style.paddingRight) { el.style.removeProperty('padding-right'); did(who + ' padding'); }
        });
        // corps « fixé » pour figer la page : on le libère et on revient à l'endroit où l'on était
        if (b.style.position === 'fixed') {
          did('body fixé');
          var top = parseInt(b.style.top || '0', 10) || 0;
          ['position', 'top', 'left', 'right', 'width'].forEach(function (k) { b.style.removeProperty(k); });
          if (top < 0) window.scrollTo(0, -top);
        }
        // verrou posé par une feuille de style qu'on ne connaît pas : corps fixé par la feuille de style, ou page plus haute que la fenêtre qui ne défile plus
        var sb = styleOf(b);
        if (sb && sb.position === 'fixed') { b.style.setProperty('position', 'static', 'important'); did('body fixé (style)'); }
        if (de.scrollHeight > de.clientHeight + 40) {
          [de, b].forEach(function (el) {
            var st = styleOf(el);
            if (st && (st.overflowY === 'hidden' || st.overflowY === 'clip')) { el.style.setProperty('overflow-y', 'auto', 'important'); did((el === de ? 'html' : 'body') + ' verrou de style'); }
          });
        }
      } catch (e) { /* sans gravité */ }
    };
    // Le site peut poser son verrou un peu après (animation de la fenêtre) : on revérifie à plusieurs reprises pendant quelques secondes.
    var unlockLater = function () {
      [60, 300, 800, 1600, 3000, 5000].forEach(function (ms) { setTimeout(unlock, ms); });
      setTimeout(function () { note('défilement : ' + (actions.length ? 'rétabli (' + actions.join(', ') + ')' : 'rien à rétablir')); actions = []; }, 5200);
    };
    // Fond assombri resté seul derrière l'avis : un grand calque fixe, sans texte, au nom de « fond » ou « voile ».
    var dropBackdrops = function () {
      try {
        var all = document.querySelectorAll('[class*="backdrop"],[class*="overlay"],[class*="mask"],[class*="shade"],[class*="dimmer"],[class*="curtain"],[id*="backdrop"],[id*="overlay"]');
        for (var i = 0; i < all.length; i++) {
          var el = all[i];
          if (el.hasAttribute(MARK) || textLen(el) > 0) continue;
          if (!BACKDROP.test(String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className) + ' ' + String(el.id || ''))) continue;
          var st = styleOf(el);
          if (!st || (st.position !== 'fixed' && st.position !== 'absolute')) continue;
          var r = el.getBoundingClientRect();
          if (r.width >= 0.9 * window.innerWidth && r.height >= 0.9 * window.innerHeight) hide(el);
        }
      } catch (e) { /* sans gravité */ }
    };
    var inspect = function (node) {
      try {
        if (!node) return;
        var el = node.nodeType === 3 ? node.parentElement : node;
        if (!el || el.nodeType !== 1 || el.hasAttribute(MARK) || (el.closest && el.closest('[' + MARK + ']'))) return;
        if (CODE.test(el.tagName)) return;   // du texte de code ou de traduction, pas un avis affiché
        if (node.nodeType === 1 && (node.textContent || '').length > 6000) {
          // gros bloc ajouté d'un coup : on cherche l'avis à l'intérieur, texte par texte
          var walker = document.createTreeWalker(node, 4);
          var t;
          while ((t = walker.nextNode())) { if (matches(t.nodeValue)) inspect(t); }
          return;
        }
        if (!matches(shown(node))) return;
        // le plus petit élément qui porte le texte (et pas un grand parent qui le contient avec d'autres choses)
        var core = el;
        for (var i = 0; i < 6; i++) {
          var child = null;
          for (var c = core.firstElementChild; c; c = c.nextElementSibling) { if (!CODE.test(c.tagName) && matches(shown(c))) { child = c; break; } }
          if (!child) break;
          core = child;
        }
        // Garde-fous : jamais la page entière ni un gros bloc de contenu (un avis est une courte phrase) ; sans texte affiché, rien à cacher.
        if (/^(HTML|BODY|MAIN|HEADER|FOOTER|NAV|FORM|ARTICLE)$/.test(core.tagName) || CODE.test(core.tagName)) return;
        var len = textLen(core);
        if (len === 0 || len > MAXNOTICE) return;
        var target = envelope(core);
        if (/^(HTML|BODY)$/.test(target.tagName)) return;
        hide(target);
        note('avis caché : ' + describe(target) + (target !== core ? ' (texte dans ' + describe(core) + ')' : ''));
        graceUntil = Date.now() + 6000;
        unlock();
        dropBackdrops();
        unlockLater();
      } catch (e) { /* page changée entre-temps */ }
    };
    var sweepAll = function () {
      try {
        if (!document.body || !matches(document.body.textContent || '')) return;   // pré-tri rapide ; le texte affiché est vérifié ensuite
        var walker = document.createTreeWalker(document.body, 4);
        var t;
        while ((t = walker.nextNode())) { if (matches(t.nodeValue)) inspect(t); }
      } catch (e) { /* sans gravité */ }
    };
    var queued = [];
    var timer = 0;
    var flush = function () {
      timer = 0;
      var list = queued; queued = [];
      for (var i = 0; i < list.length; i++) inspect(list[i]);
      if (Date.now() < graceUntil) { unlock(); dropBackdrops(); }
    };
    var schedule = function () { if (!timer) timer = setTimeout(flush, 30); };
    var observer = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        if (rec.type === 'characterData') { queued.push(rec.target); continue; }
        for (var j = 0; j < rec.addedNodes.length; j++) { var n = rec.addedNodes[j]; if (n.nodeType === 1 || n.nodeType === 3) queued.push(n); }
      }
      if (queued.length > 400) queued = queued.slice(-400);
      if (queued.length) schedule();
    });
    observer.observe(document, { childList: true, subtree: true, characterData: true });
    // Avis déjà présent dans la page reçue du site : un balayage une fois la page lue, puis deux autres, au cas où il arrive par script.
    var sweeps = function () { sweepAll(); setTimeout(sweepAll, 1200); setTimeout(sweepAll, 4000); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sweeps, { once: true }); else sweeps();
  } catch (e) { /* le site se débrouille alors comme d'habitude */ }
}

// Compte rendu de la page → journal d'Omni (une courte phrase, au plus 6 par page).
try {
  if (window.top === window && /(^|\.)instant-gaming\.com$/i.test(String(location.hostname))) {
    document.addEventListener('omni-ig-notice', (e) => { try { if (typeof e.detail === 'string') ipcRenderer.send('omni:ig-notice', e.detail); } catch (err) { /* sans gravité */ } });
  }
} catch (e) { /* sans gravité */ }

try {
  contextBridge.executeInMainWorld({ func: hideAffiliateNotice });
} catch (e) { /* version d'Electron sans cette fonction : l'avis s'affiche comme avant */ }

// Pour les tests (le script de préchargement réel n'exporte rien d'utile à la page).
module.exports = { hideAffiliateNotice };
