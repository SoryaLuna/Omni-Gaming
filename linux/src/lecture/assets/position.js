// SPDX-License-Identifier: GPL-3.0-or-later
// Mémorise et retrouve l'image en cours de lecture. Injecté dans la page ; sans effet s'il est déjà là.
(function () {
  // Page de vérification anti-robot (Cloudflare) : on n'y touche pas.
  if (window.__mp || window._cf_chl_opt) return;
  var mp = window.__mp = { state: 'idle', decided: false, timer: null, at: null, lastSel: null, turned: false, acted: false,
    // rotation, écran partagé : quand la largeur change, on revient à « anchor », la dernière position vue
    width: window.innerWidth, anchor: null, moving: false, held: false, fix: null };
  var LAZY = ['data-src', 'data-lazy-src', 'data-original', 'data-url'];
  var PATIENCE = 300000; // connexion lente : la reprise attend les images jusqu'à cinq minutes
  var GUARD = 120000;    // délai pendant lequel le marque-page ne recule pas si la reprise est coupée court

  // Identifiant d'une image, identique avant et après son chargement différé.
  function keyOf(img) {
    var list = LAZY.map(function (a) { return img.getAttribute(a); });
    list.push(img.getAttribute('src'));
    for (var i = 0; i < list.length; i++) {
      var v = (list[i] || '').trim();
      if (!v || /^(data|blob):/i.test(v)) continue;
      try {
        var u = new URL(v, location.href);
        return u.pathname + u.search;
      } catch (e) { /* adresse illisible : on essaie la suivante */ }
    }
    return null;
  }

  function isPageImage(el, rect) {
    // hauteur réelle du fichier (ou du dessin), quelle que soit la taille affichée
    var real = el.naturalHeight || (el.tagName === 'CANVAS' ? el.height : 0);
    // Sur tablette, les sites affichent souvent des pages moins larges que la moitié de l'écran.
    if (rect.width >= Math.min(window.innerWidth * 0.5, 360)) {
      // une bande courte, réduite sous 200 par un écran étroit, doit compter dans les deux sens
      return rect.height >= 200 || (rect.height >= 60 && real >= 200);
    }
    // page entière ajustée à la hauteur de l'écran (fréquent en paysage) : étroite mais haute
    return real >= 700 && rect.width >= 140 && rect.height >= Math.max(200, window.innerHeight * 0.7)
        && rect.width >= rect.height * 0.45 && rect.width <= rect.height;
  }

  // Les pages du lecteur : des images, ou des dessins (canvas) sur certains sites.
  function media() {
    return document.querySelectorAll('img, canvas');
  }

  // Menu « 1/20, 2/20… » des lecteurs page par page : l'adresse ne change pas d'une page à l'autre.
  var NUMBERED = /^\s*(?:page|p\.)?\s*(\d+)\s*(?:(?:\/|sur|of)\s*\d+)?\s*$/i;

  function pageSelector() {
    var all = document.querySelectorAll('select');
    for (var i = 0; i < all.length; i++) {
      var o = all[i].options, ok = o.length >= 2 && o.length <= 2000;
      for (var j = 0; ok && j < o.length; j++) {
        var m = NUMBERED.exec(o[j].text);
        // numéros 1, 2, 3… ; des valeurs en forme d'adresse désignent des chapitres, pas des pages
        ok = !!m && Number(m[1]) === j + 1 && !/^(https?:)?\//i.test(o[j].value);
      }
      // « 1/20 » ou « Page 1 », ou un menu dont le nom parle de pages : pas une note ni une quantité
      if (ok && (!/^\s*\d+\s*$/.test(o[0].text)
          || /pag/i.test(all[i].id + ' ' + all[i].name + ' ' + all[i].className))) return all[i];
    }
    return null;
  }

  // Fin du recadrage après rotation : la lectrice (ou une nouvelle reprise) a la main.
  function release() {
    if (mp.fix) clearTimeout(mp.fix);
    mp.fix = null;
    mp.moving = false;
    mp.held = false;
  }

  // Un geste de la lectrice (et non un événement fabriqué par un script).
  function acted(e) { if (e.isTrusted) { mp.acted = true; release(); } }
  document.addEventListener('click', acted, true);
  document.addEventListener('change', acted, true);
  function moved(e) { if (e.isTrusted) release(); }
  document.addEventListener('touchmove', moved, { capture: true, passive: true });
  document.addEventListener('wheel', moved, { capture: true, passive: true });

  // Chaque défilement met à jour la position à retrouver (aussi dans un cadre qui défile seul).
  document.addEventListener('scroll', function () {
    // pendant un recadrage, ou si la page vient d'être redessinée, ce n'est pas elle qui lit
    if (mp.moving || mp.state === 'running' || window.innerWidth !== mp.width) return;
    mp.held = false;
    mp.anchor = mp.capture();
  }, { capture: true, passive: true });

  function scroller(el) {
    for (var p = el && el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      var o = getComputedStyle(p).overflowY;
      if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1
          && (p !== document.body || document.documentElement.scrollHeight <= window.innerHeight + 1)) return p;
    }
    return window;
  }

  function scrollByPixels(el, dy) {
    scroller(el).scrollBy({ top: dy, behavior: 'instant' });
  }

  function maxScroll() {
    var d = document.documentElement;
    var h = Math.max(d.scrollHeight, document.body ? document.body.scrollHeight : 0);
    return Math.max(0, h - window.innerHeight);
  }

  // L'image que la page propose pour la représenter : sur la fiche d'une série, sa couverture.
  function cover() {
    var tag = document.querySelector('meta[property="og:image"], meta[name="og:image"], '
        + 'meta[property="og:image:url"], meta[name="twitter:image"], link[rel="image_src"]');
    var value = tag ? (tag.getAttribute('content') || tag.getAttribute('href') || '').trim() : '';
    if (!value) return '';
    try {
      var u = new URL(value, location.href);
      return /^https?:$/.test(u.protocol) && u.href.length <= 1000 ? u.href : '';
    } catch (e) {
      return '';
    }
  }

  // Adresse complète d'une image de la page (« » si elle n'en a pas : dessin, image en mémoire).
  function addressOf(img) {
    var v = img.currentSrc || img.getAttribute('src') || '';
    try {
      var u = new URL(v, location.href);
      return v && /^https?:$/.test(u.protocol) && u.href.length <= 1000 ? u.href : '';
    } catch (e) {
      return '';
    }
  }

  // La première page du chapitre : pochette des séries dont Omni n'a pas l'affiche. Seulement en haut
  // du chapitre, et jamais au hasard : si une page plus haute n'est pas encore arrivée, on attend.
  function firstPage(pos) {
    if (pos && pos.sel > 0) return '';
    var imgs = media();
    for (var i = 0; i < imgs.length && i < 300; i++) {
      var el = imgs[i];
      if (el.tagName !== 'IMG') continue;
      var r = el.getBoundingClientRect();
      var w = el.naturalWidth, h = el.naturalHeight;
      if (!w && r.width >= 200) return '';
      // ni bannière ni vignette : une page est assez grande et plus haute que large
      if (w < 300 || h < 400 || h < w * 1.1 || !isPageImage(el, r)) continue;
      if (r.top > window.innerHeight * 2) return '';
      return addressOf(el);
    }
    return '';
  }

  mp.capture = function () {
    var imgs = media(), chosen = -1, rect = null, rank = 0, chosenRank = 0;
    for (var i = 0; i < imgs.length; i++) {
      var r = imgs[i].getBoundingClientRect();
      if (!isPageImage(imgs[i], r)) continue;
      rank++;
      // la dernière image qui commence au-dessus du haut de l'écran, sinon la première
      if (chosen < 0 || r.top <= 1) { chosen = i; rect = r; chosenRank = rank; }
    }
    var max = maxScroll();
    var pos = { ratio: max ? window.scrollY / max : 0 };
    if (chosen >= 0) {
      pos.img = keyOf(imgs[chosen]);
      pos.n = chosen;
      pos.page = chosenRank;
      pos.frac = -rect.top / rect.height;
      // hors de l'image (commentaires sous la dernière page, en-tête avant la première) :
      // la distance se compte en points d'écran, pas en proportion de l'image
      if (rect.bottom < 0) pos.past = -rect.bottom;
      else if (rect.top > 1) pos.gap = rect.top;
      // tout en haut : on doit rester tout en haut, quelle que soit la largeur
      var box = scroller(imgs[chosen]);
      if ((box === window ? window.scrollY : box.scrollTop) <= 1) pos.start = true;
    }
    // Une ou deux pages affichées et un menu de pages : lecture page par page.
    // (Aucune image pendant qu'une page charge : le menu déjà connu reste valable.)
    var menu = (rank >= 1 && rank <= 2) || (rank === 0 && mp.lastSel !== null) ? pageSelector() : null;
    // signe d'une page de lecture : plusieurs pages, un menu de pages ou une très longue bande
    mp.reader = (!!menu && rank >= 1) || rank >= 3 || (!!rect && rect.height >= 2.2 * rect.width);
    if (menu && menu.selectedIndex >= 0) {
      pos.sel = menu.selectedIndex;
      pos.page = menu.selectedIndex + 1;
    }
    return pos;
  };

  function findImage(pos, tries) {
    var imgs = media(), i;
    if (pos.img) {
      for (i = 0; i < imgs.length; i++) if (keyOf(imgs[i]) === pos.img) return imgs[i];
      // même fichier mais paramètres différents (adresses temporaires)
      var path = pos.img.split('?')[0], found = [];
      for (i = 0; i < imgs.length; i++) if ((keyOf(imgs[i]) || '').split('?')[0] === path) found.push(imgs[i]);
      if (found.length === 1) return found[0];
    }
    // à défaut, après quelques essais : l'image de même rang
    if (typeof pos.n === 'number' && (!pos.img || tries > 12)) return imgs[pos.n] || null;
    return null;
  }

  // Déplacement à faire pour remettre l'image là où elle était.
  function offset(pos, r) {
    if (typeof pos.past === 'number') return r.bottom + pos.past;
    if (typeof pos.gap === 'number') return r.top - pos.gap;
    return r.top + pos.frac * r.height;
  }

  // Un passage de cadrage. Renvoie vrai quand la position demandée est à l'écran.
  function align(pos, tries) {
    var hasImage = typeof pos.n === 'number';
    var img = hasImage ? findImage(pos, tries) : null;
    if (img) {
      img.loading = 'eager';
      var r = img.getBoundingClientRect();
      if (pos.start) {
        var top = scroller(img);
        var y = top === window ? window.scrollY : top.scrollTop;
        if (y <= 1) return true;
        top.scrollTo({ top: 0, behavior: 'instant' });
        return false;
      }
      // chargée : assez haute, ou image large devenue basse sur un écran étroit
      if (r.height >= 200 || (r.height > 0 && img.complete && img.naturalHeight >= 100)) {
        var delta = offset(pos, r);
        if (Math.abs(delta) <= 2) return true;
        var box = scroller(img);
        var before = box === window ? window.scrollY : box.scrollTop;
        scrollByPixels(img, delta);
        var after = box === window ? window.scrollY : box.scrollTop;
        // bout de page atteint ; pas tant qu'elle s'allonge encore (sauf au bout de 30 secondes)
        return Math.abs(after - before) < 1 && tries > 10
            && (document.readyState === 'complete' || tries > 100);
      }
      scrollByPixels(img, r.top); // s'en approcher déclenche son chargement
    } else if (maxScroll() > 0) {
      var target = pos.ratio * maxScroll();
      var there = !hasImage && Math.abs(window.scrollY - target) <= 2;
      window.scrollTo({ top: target, behavior: 'instant' });
      return there;
    }
    return false;
  }

  // L'image visée n'est pas encore là : ni reçue, ni plus qu'un point d'attente.
  function pending(pos) {
    var img = typeof pos.n === 'number' ? findImage(pos, 100) : null;
    return !!img && img.tagName === 'IMG' && (!img.complete || img.naturalWidth <= 1);
  }

  // Ce qu'il faut pour retrouver la position est-il encore en train d'arriver ?
  function arriving(pos) {
    return document.readyState !== 'complete' || pending(pos);
  }

  mp.cancel = function () {
    if (mp.timer) clearTimeout(mp.timer);
    mp.timer = null;
    if (mp.state === 'running') mp.state = 'cancelled';
    release();
  };

  mp.restore = function (pos) {
    mp.cancel();
    mp.state = 'running';
    // une reprise n'est pas une lecture : rien à enregistrer tant qu'elle n'a pas fini
    mp.acted = false;
    mp.turned = false;
    mp.lastSel = null;
    var tries = 0, spent = 0, stable = 0, turns = 0, waited = 0, start = Date.now();
    mp.goal = { pos: pos, start: start }; // tant qu'elle n'est pas atteinte
    function patient() { return Date.now() - start < PATIENCE && arriving(pos); }

    // Lecture page par page : choisir d'abord la bonne page. Renvoie vrai s'il faut attendre.
    function turnPage() {
      var menu = pageSelector();
      if (!menu || menu.options.length <= pos.sel) return patient() || ++waited <= 40;
      if (menu.selectedIndex === pos.sel) return false;
      // la lectrice a tourné la page elle-même : on lui laisse la main
      if (turns > 0 && mp.acted) { mp.state = 'cancelled'; mp.turned = true; return true; }
      if (turns >= 4) { mp.state = 'failed'; return true; }
      turns++;
      menu.selectedIndex = pos.sel;
      menu.dispatchEvent(new Event('input', { bubbles: true }));
      menu.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    function step() {
      tries++;
      if (!patient()) spent++; // 100 essais, sans compter ceux passés à attendre la connexion
      if (typeof pos.sel === 'number' && turnPage()) {
        stable = 0;
        if (mp.state === 'running' && spent < 100) mp.timer = setTimeout(step, 300);
        else if (mp.state === 'running') mp.state = 'failed';
        return;
      }
      var placed = align(pos, tries);
      // tant que l'image visée n'est pas arrivée, sa taille peut encore changer
      stable = placed && !(pending(pos) && Date.now() - start < PATIENCE) ? stable + 1 : 0;
      // plusieurs contrôles réussis d'affilée : les images du dessus ont fini de bouger
      if (stable >= 6) {
        mp.state = 'done';
        mp.goal = null;
        mp.anchor = pos; // la position voulue, même si le bas de la page empêche de l'atteindre ici
        mp.held = true;
      } else if (spent >= 100) {
        mp.state = 'failed';
        mp.anchor = mp.capture();
      } else mp.timer = setTimeout(step, 300);
    }
    step();
  };

  // La largeur a changé : on remet à l'écran ce qui y était, le temps que la page se stabilise.
  function realign() {
    if (mp.fix) clearTimeout(mp.fix);
    var pos = mp.anchor, tries = 0, stable = 0;
    mp.moving = true;
    mp.held = true;
    function pass() {
      tries++;
      var menu = typeof pos.sel === 'number' ? pageSelector() : null;
      // la page a été tournée entre-temps : surtout ne pas revenir en arrière
      if (menu && menu.selectedIndex !== pos.sel) {
        release();
        mp.anchor = mp.capture();
        return;
      }
      stable = align(pos, tries) ? stable + 1 : 0;
      if (stable >= 4 || tries >= 50) {
        mp.moving = false;
        mp.fix = null;
      } else mp.fix = setTimeout(pass, 120);
    }
    pass();
  }

  mp.resized = function () {
    if (window.innerWidth === mp.width) return; // le clavier ne change que la hauteur
    mp.width = window.innerWidth;
    // pendant une reprise, rien à faire : elle recalcule tout à chaque passage
    var a = mp.anchor;
    // Sans image repère, ou loin sous une image d'une page qui n'est pas un lecteur (liste de
    // chapitres sous une couverture), le navigateur garde mieux la place que nous.
    if (mp.state !== 'running' && a && typeof a.n === 'number' && (mp.reader || typeof a.past !== 'number')) realign();
  };
  window.addEventListener('resize', mp.resized);

  // Appelé régulièrement par l'application.
  mp.step = function (saved, expected) {
    if (!mp.decided && expected) {
      var here = new URL(location.href), there = new URL(expected);
      if (here.pathname === there.pathname) {
        mp.decided = true;
        if (saved) mp.restore(saved);
      }
    }
    var at = location.pathname + location.search;
    if (at !== mp.at) {
      if (mp.at !== null) { // autre page sans rechargement : l'ancienne position ne vaut plus
        mp.cancel();
        mp.anchor = null;
        mp.goal = null;
      }
      mp.at = at;
      mp.lastSel = null;
      mp.turned = false;
    }
    mp.resized(); // au cas où l'application passe avant l'événement de la page
    var pos = mp.capture();
    if (mp.state !== 'running') {
      // page tournée pendant qu'on gardait l'ancienne position : elle ne vaut plus
      if (mp.held && mp.anchor && typeof pos.sel === 'number' && pos.sel !== mp.anchor.sel) release();
      // juste après une rotation, la position qui fait foi est celle d'avant
      if ((mp.moving || mp.held) && mp.anchor) pos = mp.anchor;
      else mp.anchor = pos;
    }
    if (typeof pos.sel === 'number') {
      // tout changement de page hors reprise compte comme une lecture, même sans défilement
      if (mp.state !== 'running' && mp.lastSel !== null && pos.sel !== mp.lastSel) mp.turned = true;
      mp.lastSel = pos.sel;
    }
    // reprise pas aboutie et page encore en route : la position lue n'est peut-être pas la bonne
    var busy = !!mp.goal && Date.now() - mp.goal.start < GUARD && arriving(mp.goal.pos);
    return { url: location.href, title: document.title, pos: pos, state: mp.state, turned: mp.turned,
      reader: mp.reader, busy: busy, cover: cover(), first: mp.reader ? firstPage(pos) : '' };
  };
})();
