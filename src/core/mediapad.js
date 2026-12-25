'use strict';
// Omni Gaming 1.3.5 : la manette dans la fenêtre d'une plateforme. La fonction « pilot » est envoyée au navigateur et s'exécute dans un
// « monde à part » : la page du site ne la voit pas et ne peut pas parler à Omni. Elle lit la manette et la place des boutons à l'écran,
// jamais le contenu de la page. Elle n'envoie à Omni que des ordres (cliquer ici, pause, retour…), que core/mediapilot.js vérifie.

const { NOT_A_PAD } = require('../shared/padfilter');

/* eslint-disable */
function pilot(o) {
  if (window.top !== window || window.__omniPilot) return;
  window.__omniPilot = true;
  const L = o.lang === 'en'
    ? { help: 'A select · B back · X pause · Y keyboard · Select mouse · Hold Select: Omni · Select+Start close', mouse: 'Mouse mode', nav: 'Button mode', space: 'Space', erase: 'Erase', ok: 'Enter', close: 'Close' }
    : { help: 'A choisir · B retour · X pause · Y clavier · Select souris · Select maintenu : Omni · Select+Start fermer', mouse: 'Mode souris', nav: 'Mode boutons', space: 'Espace', erase: 'Effacer', ok: 'Entrée', close: 'Fermer' };
  const send = m => { try { globalThis.omniPad(JSON.stringify(m)); } catch (e) { /* lien fermé */ } };
  const css = (el, s) => { for (const k in s) el.style[k] = s[k]; return el; };
  const make = (s, text) => { const d = css(document.createElement('div'), s); if (text) d.textContent = text; return d; };

  // ---------- ce qu'Omni dessine par-dessus la page ----------
  const host = make({ position: 'fixed', left: '0', top: '0', width: '0', height: '0', overflow: 'visible', zIndex: '2147483647', pointerEvents: 'none' });
  const root = host.attachShadow({ mode: 'closed' });
  const ring = make({ position: 'fixed', display: 'none', border: '4px solid #6ee7ff', borderRadius: '10px', boxShadow: '0 0 0 3px rgba(0,0,0,.65), 0 0 22px #6ee7ff', boxSizing: 'border-box', pointerEvents: 'none' });
  const dot = make({ position: 'fixed', display: 'none', width: '22px', height: '22px', margin: '-11px 0 0 -11px', borderRadius: '50%', background: '#6ee7ff', border: '3px solid #07080f', boxSizing: 'border-box', pointerEvents: 'none' });
  const help = make({ position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', background: 'rgba(7,8,15,.92)', color: '#fff', font: '600 16px sans-serif', padding: '10px 18px', borderRadius: '999px', whiteSpace: 'nowrap', pointerEvents: 'none', transition: 'opacity .4s' });
  const board = make({ position: 'fixed', display: 'none', left: '50%', bottom: '70px', transform: 'translateX(-50%)', background: 'rgba(7,8,15,.96)', border: '2px solid #6ee7ff', borderRadius: '16px', padding: '14px', pointerEvents: 'none' });
  for (const el of [ring, dot, help, board]) root.appendChild(el);
  const attach = () => {
    const full = document.fullscreenElement;
    const parent = full && full.tagName !== 'VIDEO' && full.tagName !== 'IFRAME' ? full : document.documentElement;
    if (parent && host.parentNode !== parent) parent.appendChild(host);
  };
  let helpTimer = null;
  const say = text => {
    help.textContent = text; help.style.opacity = '1';
    clearTimeout(helpTimer);
    helpTimer = setTimeout(() => { help.style.opacity = '0'; }, 6000);
  };

  // ---------- choisir un bouton avec la croix ----------
  const SEL = 'a[href],button,input,select,textarea,summary,[role="button"],[role="link"],[role="menuitem"],[role="menuitemradio"],[role="tab"],[role="option"],[role="checkbox"],[role="switch"],[role="slider"],[tabindex]:not([tabindex="-1"]),[onclick]';
  let cur = null;
  const box = el => el.getBoundingClientRect();
  // 1.3.8 : le bandeau collé en haut d'un site (menu, loupe, profil). On n'y va que s'il n'y a plus rien d'autre de ce côté :
  // sinon des appuis rapides y envoyaient la sélection, et la page sautait.
  const parentOf = el => el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
  let bars = new Map();
  const inBar = el => {
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = parentOf(e)) {
      let is = bars.get(e);
      if (is === undefined) {
        const pos = getComputedStyle(e).position;
        is = false;
        if (pos === 'fixed' || pos === 'sticky') { const r = box(e); is = r.top <= 8 && r.height > 0 && r.height < innerHeight * 0.3 && r.width > innerWidth * 0.5; }
        bars.set(e, is);
      }
      if (is) return true;
    }
    return false;
  };
  // 1.3.9 : ce qu'on ne peut pas faire venir à l'écran sans déformer la page (rogné par un carrousel, ou à côté d'une page qui ne
  // défile pas de côté) n'est pas proposé.
  const rolls = v => /^(auto|scroll|overlay)$/.test(v);
  const clips = v => /^(hidden|clip)$/.test(v);
  const rollsX = (e, s) => rolls(s.overflowX) && e.scrollWidth > e.clientWidth + 1;
  const rollsY = (e, s) => rolls(s.overflowY) && e.scrollHeight > e.clientHeight + 1;
  const pageRollsX = () => {
    const p = document.scrollingElement;
    return !!p && p.scrollWidth > p.clientWidth + 1 && !clips(getComputedStyle(p).overflowX) && !(document.body && clips(getComputedStyle(document.body).overflowX));
  };
  function clipped(el, r) {
    const c = centre(r);
    let x = true, y = true;   // encore à vérifier, tant qu'on n'a pas trouvé une liste qui défile de ce côté
    for (let e = parentOf(el); e && e !== document.body && e !== document.documentElement && (x || y); e = parentOf(e)) {
      const s = getComputedStyle(e);
      const o = clips(s.overflowX) || clips(s.overflowY) ? box(e) : null;
      if (x) { if (rollsX(e, s)) x = false; else if (o && clips(s.overflowX) && (c.x < o.left || c.x > o.right)) return true; }
      if (y) { if (rollsY(e, s)) y = false; else if (o && clips(s.overflowY) && (c.y < o.top || c.y > o.bottom)) return true; }
    }
    return x && (c.x < 0 || c.x > innerWidth) && !pageRollsX();
  }
  const usable = el => {
    const r = box(el);
    if (r.width < 8 || r.height < 8 || el.disabled) return false;
    if (r.bottom < -innerHeight || r.top > innerHeight * 2 || r.right < -innerWidth || r.left > innerWidth * 2) return false;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.05 || s.pointerEvents === 'none') return false;
    if (clipped(el, r)) return false;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight) {   // caché derrière une fenêtre du site : on ne le propose pas
      const hit = document.elementFromPoint(x, y);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !host.contains(hit) && !hit.shadowRoot && !(inBar(hit) && !inBar(el))) return false;   // passé sous le bandeau du haut : il reste choisissable
    }
    return true;
  };
  const candidates = () => Array.from(document.querySelectorAll(SEL)).filter(usable);
  const centre = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const inView = el => { const c = centre(box(el)); return c.x > 0 && c.y > 0 && c.x < innerWidth && c.y < innerHeight; };
  const readingOrder = (a, b) => (box(a).top - box(b).top) || (box(a).left - box(b).left);
  // Premier appui, ou le bouton choisi n'est plus à l'écran (la page a défilé) : on repart de ce qu'on voit, sans jamais revenir en arrière.
  function restart(list) {
    const free = list.filter(el => !inBar(el));
    const seen = (free.length ? free : list).filter(inView).sort(readingOrder);
    if (!cur || !cur.isConnected || !box(cur).height) return seen[0] || list.slice().sort(readingOrder)[0];
    const above = centre(box(cur)).y < 0;   // parti par le haut : la première rangée sous le bandeau ; parti par le bas : la dernière visible
    const clear = seen.filter(el => (above ? box(el).top >= innerHeight * 0.12 : box(el).bottom <= innerHeight * 0.88));
    const pool = clear.length ? clear : seen;
    const edge = above ? pool[0] : pool[pool.length - 1];
    if (!edge) return null;
    const x = column !== null ? column : centre(box(cur)).x, y = centre(box(edge)).y;   // 1.3.9 : dans cette rangée, la même colonne
    return pool.filter(el => Math.abs(centre(box(el)).y - y) < 24).reduce((a, el) => (Math.abs(centre(box(el)).x - x) < Math.abs(centre(box(a)).x - x) ? el : a), edge);
  }
  // La zone qui défile et qui contient ce bouton (la page, ou une liste à part), et ce qu'il reste à faire défiler de ce côté.
  const areaOf = el => {
    for (let e = parentOf(el); e && e !== document.body && e !== document.documentElement; e = parentOf(e)) {
      if (e.scrollHeight > e.clientHeight + 1 && /^(auto|scroll|overlay)$/.test(getComputedStyle(e).overflowY)) return e;
    }
    return document.scrollingElement;
  };
  const locked = e => !!e && /^(hidden|clip)$/.test(getComputedStyle(e).overflowY);
  const more = (a, dir) => !!a && !(a === document.scrollingElement && (locked(a) || locked(document.body))) && (dir === 'up' ? a.scrollTop > 1 : a.scrollTop + a.clientHeight < a.scrollHeight - 1);
  const within = (a, el) => { if (a === document.scrollingElement) return true; for (let e = el; e; e = parentOf(e)) if (e === a) return true; return false; };
  // Où est le bouton choisi, dans sa zone (cela ne change pas quand elle défile) : un site qui reconstruit ses rangées le remplace par un autre au même endroit.
  let lastAt = null, recoveredAt = 0;
  const spot = (el, a) => {
    const c = centre(box(el));
    if (a === document.scrollingElement) return { x: c.x + scrollX, y: c.y + scrollY };
    const o = box(a);
    return { x: c.x - o.left + a.scrollLeft, y: c.y - o.top + a.scrollTop };
  };
  const remember = el => { const a = areaOf(el); lastAt = Object.assign({ a }, spot(el, a)); };
  function replaced(list) {
    if (!lastAt || !lastAt.a.isConnected) return null;
    let best = null, score = 200;
    for (const el of list) {
      if (inBar(el) || !within(lastAt.a, el)) continue;
      const at = spot(el, lastAt.a), d = Math.abs(at.x - lastAt.x) + Math.abs(at.y - lastAt.y) * 3;
      if (d < score) { score = d; best = el; }
    }
    return best;
  }
  const recover = list => {
    if (!cur || cur.isConnected) return;
    const again = replaced(list);
    if (again) { cur = again; reveal(cur, 'instant'); }
  };
  // Rend un bouton visible, avec un peu de marge : on ne fait défiler que de ce qu'il faut (pas de saut au milieu de l'écran).
  // 1.3.9 : on ne déplace que les listes qui défilent et la page, jamais une rangée qui cache son débordement (le site s'en trouvait décalé).
  const need = (lo, hi, min, max) => (lo < min ? lo - min : hi > max ? Math.min(hi - max, lo - min) : 0);
  const within01 = (v, min, max) => Math.max(min, Math.min(max, v));
  function reveal(el, behavior) {
    const r = box(el);
    if (!(r.top < innerHeight * 0.12 || r.bottom > innerHeight * 0.88 || r.left < 0 || r.right > innerWidth)) return false;
    let top = r.top, bottom = r.bottom, left = r.left, right = r.right, stuck = false, moved = false;
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = parentOf(e)) {
      const s = getComputedStyle(e);
      if (e !== el && (rollsX(e, s) || rollsY(e, s))) {
        const o = box(e), mx = Math.min(40, o.width * 0.1), my = Math.min(innerHeight * 0.14, o.height * 0.14);
        const dx = rollsX(e, s) ? within01(need(left, right, o.left + mx, o.right - mx), -e.scrollLeft, e.scrollWidth - e.clientWidth - e.scrollLeft) : 0;
        const dy = rollsY(e, s) ? within01(need(top, bottom, o.top + my, o.bottom - my), -e.scrollTop, e.scrollHeight - e.clientHeight - e.scrollTop) : 0;
        if (dx || dy) { e.scrollBy({ left: dx, top: dy, behavior }); left -= dx; right -= dx; top -= dy; bottom -= dy; moved = true; }
      }
      if (s.position === 'fixed') stuck = true;   // collé à l'écran : faire défiler la page ne le déplacerait pas
    }
    const page = document.scrollingElement;
    if (page && !stuck && !inBar(el) && !locked(page) && !locked(document.body)) {
      const dx = pageRollsX() ? need(left, right, 40, innerWidth - 40) : 0;
      const dy = need(top, bottom, innerHeight * 0.14, innerHeight * 0.86);
      if (dx || dy) { window.scrollBy({ left: dx, top: dy, behavior }); moved = true; }
    }
    return moved;
  }
  // Appuis rapides : le défilement doux en cours est terminé d'un coup avant de chercher le bouton suivant.
  let pending = null;
  const finish = () => { if (pending && performance.now() - pending.at < 800) pending.end(); pending = null; };
  function glide(el, dy) {
    const top = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + dy));
    el.scrollTo({ top, behavior: 'smooth' });
    pending = { at: performance.now(), end: () => el.scrollTo({ top, behavior: 'instant' }) };
  }
  // La colonne gardée quand on monte ou descend (un titre de rangée ne doit pas ramener au début de la ligne suivante).
  let column = null, rapid = false, movedAt = -1e9;   // « rapid » : appuis enchaînés ou bouton maintenu
  function vertical(dir, list) {
    const from = box(cur), f = centre(from), at = column !== null ? column : f.x;
    const bar = inBar(cur);
    const mine = bar ? list : list.filter(el => !inBar(el));
    const aheadOf = els => els.filter(el => el !== cur).map(el => ({ el, r: box(el) }))
      // « bas » ne vise jamais un grand bloc qui commence plus haut que le bouton choisi (et « haut » l'inverse) : le centrer ferait défiler à l'envers.
      .filter(x => (dir === 'down' ? centre(x.r).y > from.bottom - 4 && x.r.top >= from.top - 4 : centre(x.r).y < from.top + 4 && x.r.bottom <= from.bottom + 4));
    const gap = x => Math.max(0, dir === 'down' ? x.r.top - from.bottom : from.top - x.r.bottom);
    const nearest = ahead => ahead.reduce((a, x) => (gap(x) < gap(a) ? x : a));
    const best = ahead => {
      if (!ahead.length) return null;
      const near = nearest(ahead);
      const limit = dir === 'down' ? near.r.top + Math.max(12, near.r.height / 2) : near.r.bottom - Math.max(12, near.r.height / 2);
      const side = x => Math.max(0, x.r.left - at, at - x.r.right) * 4 + Math.abs(centre(x.r).x - at);
      return ahead.filter(x => (dir === 'down' ? x.r.top <= limit : x.r.bottom >= limit)).reduce((a, x) => (side(x) < side(a) ? x : a), near).el;
    };
    if (bar) return best(aheadOf(list));
    // D'abord ce qui est dans la même zone. 1.3.9 : s'il n'y a rien de proche (le site n'a pas encore chargé la rangée suivante) et que la
    // zone défile encore, on la fait défiler un peu et on attend : plus de saut jusqu'au bas de la page.
    const area = areaOf(cur);
    const flow = aheadOf(mine.filter(el => within(area, el)));
    const close = flow.length && gap(nearest(flow)) <= Math.max(innerHeight * 0.45, from.height * 2);
    if (close) return best(flow);
    if (more(area, dir)) return { area };
    // Des appuis enchaînés s'arrêtent en haut du contenu : le bandeau (loupe, profil) demande un appui à part.
    return flow.length ? best(flow) : best(aheadOf(rapid ? mine : list));
  }
  function pick(dir) {
    bars = new Map();
    const list = candidates();
    if (!list.length) return null;
    recover(list);
    if (!cur || !cur.isConnected || !box(cur).height || !inView(cur)) return restart(list);
    if (dir === 'up' || dir === 'down') return vertical(dir, list);
    const from = box(cur), f = centre(from);
    const mine = inBar(cur) ? list : list.filter(el => !inBar(el));
    let best = null, score = Infinity;   // gauche / droite : on reste d'abord sur la même ligne
    for (const el of mine) {
      if (el === cur) continue;
      const r = box(el), c = centre(r);
      const ahead = dir === 'left' ? f.x - c.x : c.x - f.x;
      if (ahead <= 4) continue;
      const main = Math.max(0, dir === 'left' ? from.left - r.right : r.left - from.right);
      const overlap = Math.min(r.bottom, from.bottom) - Math.max(r.top, from.top);
      if (overlap <= 0 && !inView(el)) continue;   // 1.3.8 : on ne saute pas vers une autre rangée hors de l'écran
      const s = main + Math.abs(c.y - f.y) * 2 + (overlap > 0 ? 0 : 1000) + ahead * 0.01;
      if (s < score) { score = s; best = el; }
    }
    return best;
  }
  // La zone qui défile sous ce point (la page, ou la liste d'un lecteur). Défiler nous-mêmes est régulier ; la molette envoyée par Omni, non.
  function scroller(x, y, dy) {
    let el = document.elementFromPoint(x, y);
    while (el && el.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; }
    const room = e => (dy > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 1 : e.scrollTop > 0);
    const page = document.scrollingElement;
    for (; el && el !== page && el !== document.body; el = el.parentElement || (el.getRootNode && el.getRootNode().host) || null) {
      if (el.scrollHeight > el.clientHeight + 1 && /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY) && room(el)) return el;
    }
    return page && page.scrollHeight > page.clientHeight + 1 && room(page) && !locked(page) && !locked(document.body) ? page : null;
  }
  function scroll(x, y, dy, smooth) {
    const el = scroller(x, y, dy);
    if (!el) return false;
    if (smooth) glide(el, dy); else el.scrollBy({ top: dy, behavior: 'instant' });
    return true;
  }
  const stride = (dir, part) => {   // un grand pas vers le haut ou le bas
    const dy = dir * innerHeight * part;
    if (!scroll(innerWidth / 2, innerHeight / 2, dy, true)) send({ t: 'wheel', x: innerWidth / 2, y: innerHeight / 2, dy });
  };
  // 1.3.9 : où va la sélection, pour comprendre un saut sur un site qu'on ne peut pas voir. Que des types d'éléments, des positions et des
  // tailles : ni texte, ni adresse. Omni l'écrit dans son journal (60 lignes au plus par page).
  let traced = 0;
  const kind = el => {
    if (!el) return '-';
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] || '' : '';
    const r = box(el);
    return (el.tagName.toLowerCase() + (/^[A-Za-z_-]{1,24}$/.test(c) ? '.' + c : '')).slice(0, 34) + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height);
  };
  const trace = (d, how, a, b) => {
    if (traced >= 60) return;
    traced++;
    send({ t: 'nav', d, how, a, b, y: Math.round(scrollY), v: innerWidth + 'x' + innerHeight });
  };
  let waiting = null;   // on a fait défiler et on attend que le site affiche la suite
  function go(next) {
    cur = next;
    remember(cur);
    const el = cur;
    if (reveal(el, 'smooth')) pending = { at: performance.now(), end: () => { if (el.isConnected) reveal(el, 'instant'); } };
  }
  // ---------- rangées coulissantes (1.3.10 : « on bute sur les bords ») ----------
  // Netflix, Prime… : la suite d'une rangée est cachée, et le site a une flèche de chaque côté. Au bord, un appui de plus actionne cette
  // flèche (comme à la souris), puis la sélection passe sur la première vignette apparue.
  const ARROWS = 'button,[role="button"],[aria-label],[title],[data-testid],[data-uia],[class*="handle" i],[class*="arrow" i],[class*="chevron" i],[class*="next" i],[class*="prev" i],[class*="paddle" i]';
  const WORDS = {
    right: /handle-?next|arrow-?(right|next)|(right|next)-?arrow|chevron-?right|scroll-?right|paddle-?right|(^|[\s_-])(next|suivante?s?|siguiente|weiter)($|[\s_-]|button|btn)|see more titles|plus de titres/i,
    left: /handle-?prev|arrow-?(left|prev)|(left|prev)-?arrow|chevron-?left|scroll-?left|paddle-?left|(^|[\s_-])(prev|previous|pr[ée]c[ée]dente?s?|anterior|zur[üu]ck)($|[\s_-]|button|btn)|see previous titles|titres pr[ée]c[ée]dents/i
  };
  const SIDE = { right: /^\s*(right|droite)\s*$/i, left: /^\s*(left|gauche)\s*$/i };
  const onLine = (el, from) => { const r = box(el); return Math.abs(centre(r).y - centre(from).y) < from.height * 0.35 && Math.abs(r.height - from.height) < from.height * 0.25; };
  const overlaps = (el, from) => { const r = box(el); return Math.min(r.bottom, from.bottom) - Math.max(r.top, from.top) > 0; };
  function isArrow(a, dir, from) {
    if (!a || a === cur || a.contains(cur) || (cur && cur.contains(a))) return false;
    const label = a.getAttribute('aria-label') || a.getAttribute('title') || '';
    const cls = typeof a.className === 'string' ? a.className : '';
    const names = [label, a.getAttribute('data-testid'), a.getAttribute('data-uia'), a.getAttribute('data-automation-id'), cls].filter(Boolean).join(' ');
    if (!SIDE[dir].test(label) && !WORDS[dir].test(names)) return false;
    if (a.disabled || a.getAttribute('aria-disabled') === 'true' || /(^|[\s_-])disabled($|[\s_-])/i.test(cls)) return false;
    const r = box(a), c = centre(r), f = centre(from);
    // Une flèche est étroite, à côté de la rangée ou juste au-dessus : pas une vignette dont le titre contient « Suivant ».
    if (r.width < 8 || r.height < 8 || r.width > Math.max(innerWidth * 0.08, 90) || r.width > from.width * 0.7 || r.height > Math.max(from.height * 1.6, 200)) return false;
    if (c.y < from.top - Math.max(80, from.height * 0.5) || c.y > from.bottom + from.height * 0.2) return false;
    // Au-dessus de la rangée, les deux flèches sont souvent petites et côte à côte ; une grande flèche là-haut est celle de la rangée d'avant.
    if (c.y < from.top) return r.height <= Math.max(from.height * 0.5, 56);
    return dir === 'right' ? c.x > f.x && c.x > innerWidth * 0.7 : c.x < f.x && c.x < innerWidth * 0.3;
  }
  function rowArrow(dir, from) {
    const tall = Math.max(from.height * 3, innerHeight * 0.7);
    for (let e = parentOf(cur), n = 0; e && n < 9 && e !== document.body && e !== document.documentElement; e = parentOf(e), n++) {
      if (box(e).height > tall) break;   // plus une rangée : la page
      const found = Array.from(e.querySelectorAll(ARROWS)).filter(a => isArrow(a, dir, from));
      if (found.length) return found.reduce((a, b) => (Math.abs(centre(box(b)).y - centre(from).y) < Math.abs(centre(box(a)).y - centre(from).y) ? b : a));
    }
    return null;
  }
  const lineOf = (list, from) => list.filter(el => onLine(el, from) && !isArrow(el, 'left', from) && !isArrow(el, 'right', from));
  // De quoi reconnaître une vignette après le glissement (le site réutilise parfois les mêmes cases). Reste dans la page.
  const keyOf = el => {
    const href = String(el.getAttribute('href') || '').split('?')[0];
    const img = el.querySelector('img');
    const key = [href.length > 1 ? href : '', el.getAttribute('aria-label') || '', img ? img.getAttribute('src') || '' : '', String(el.textContent || '').trim().slice(0, 80)].join('|');
    return key === '|||' ? el : key;
  };
  let paging = null;   // la rangée est en train de tourner
  function pushArrow(a) {
    const c = centre(box(a));
    const hit = document.elementFromPoint(c.x, c.y);
    if (hit && (hit === a || a.contains(hit))) send({ t: 'click', x: c.x, y: c.y });
    else a.click();
  }
  // Rangée masquée sans aucune flèche : on la fait glisser nous-mêmes.
  function slide(dir) {
    for (let e = parentOf(cur); e && e !== document.body && e !== document.documentElement; e = parentOf(e)) {
      if (e.scrollWidth <= e.clientWidth + 1 || !clips(getComputedStyle(e).overflowX)) continue;
      if (dir === 'right' ? e.scrollLeft + e.clientWidth >= e.scrollWidth - 1 : e.scrollLeft <= 1) return false;
      e.scrollBy({ left: (dir === 'right' ? 1 : -1) * e.clientWidth * 0.85, behavior: 'smooth' });
      return true;
    }
    return false;
  }
  // « next » : ce que la croix choisirait sans cela. Rend vrai quand la rangée s'occupe de l'appui.
  function turnRow(dir, next, list) {
    if (!cur || !box(cur).height || !inView(cur) || inBar(cur)) return false;
    const r = box(cur), from = { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    if (from.height < 60) return false;
    const line = lineOf(list, from);
    if (line.length < 3) return false;   // pas une rangée de vignettes
    if (next && overlaps(next, from) && !isArrow(next, dir, from)) return false;   // il en reste de ce côté
    paging = { dir, from, at: performance.now(), check: 0, before: kind(cur), keys: new Set(line.map(keyOf)), places: line.map(el => ({ el, x: box(el).left })), last: null, hover: false };
    const arrow = rowArrow(dir, from);
    if (arrow) { pushArrow(arrow); return true; }
    // Certains sites ne montrent leurs flèches qu'au passage de la souris : on la pose au bout de la rangée.
    const ends = line.map(box).sort((a, b) => a.left - b.left);
    const end = dir === 'right' ? ends[ends.length - 1] : ends[0];
    paging.hover = true;
    send({ t: 'hover', x: Math.max(6, Math.min(innerWidth - 6, dir === 'right' ? end.right - 6 : end.left + 6)), y: centre(from).y });
    return true;
  }
  function turned(el) {
    const p = paging;
    paging = null;
    if (el) { column = centre(box(el)).x; go(el); }
    trace(p.dir, el ? 'page' : 'none', p.before, el ? kind(el) : '-');
  }
  function turning(now) {
    const p = paging;
    if (!p) return;
    if (!cur) { paging = null; return; }
    if (p.hover) {
      if (now - p.at < 220) return;
      p.hover = false;
      p.at = now;
      const arrow = rowArrow(p.dir, p.from);
      if (arrow) pushArrow(arrow);
      else if (rowArrow(p.dir === 'right' ? 'left' : 'right', p.from) || !slide(p.dir)) turned(null);   // bout de la rangée : on reste
      return;
    }
    if (now - p.at < 300 || now < p.check) return;
    p.check = now + 120;
    bars = new Map();
    const line = lineOf(candidates(), p.from).sort((a, b) => box(a).left - box(b).left);
    const fresh = line.filter(el => !p.keys.has(keyOf(el)));
    const want = p.dir === 'right' ? fresh[0] : fresh[fresh.length - 1];
    if (want) {
      const x = box(want).left;
      if (p.last && p.last.el === want && Math.abs(p.last.x - x) <= 1) return turned(want);   // le glissement est fini
      p.last = { el: want, x };
    }
    const still = now - p.at > 900 && p.places.every(q => q.el.isConnected && Math.abs(box(q.el).left - q.x) <= 1);
    if (still || now - p.at > 1800) turned(want || null);
  }
  function move(dir) {
    finish();
    const upright = dir === 'up' || dir === 'down';
    const now = performance.now();
    rapid = now - movedAt < 450;
    movedAt = now;
    const still = upright && waiting && waiting.dir === dir ? waiting : null;
    if (still && now - still.at < 350) return;   // le site charge : on ne prend pas d'avance
    const before = kind(cur);
    const lost = !cur || !cur.isConnected || !box(cur).height || !inView(cur);
    const next = pick(dir);
    waiting = null;
    if (!upright && !lost && turnRow(dir, next, candidates())) return;
    if (next && next.area) {
      const r = box(cur), first = still ? still.first : now;
      let step = Math.round(Math.max(innerHeight * 0.3, Math.min(innerHeight * 0.5, r.height + 60)));
      // Appuis enchaînés pendant que le site charge : la sélection ne quitte pas l'écran (au plus 2,5 secondes, ensuite la page avance).
      if (rapid && now - first < 2500) step = Math.min(step, Math.max(0, Math.round(dir === 'down' ? r.bottom - innerHeight * 0.12 : innerHeight * 0.88 - r.top)));
      if (step > 4) glide(next.area, dir === 'up' ? -step : step);
      waiting = { dir, first, at: now, check: now + 200 };
      trace(dir, 'scroll', before, '-');
      return;
    }
    if (!next) {   // rien de ce côté : la page défile
      if (upright) stride(dir === 'up' ? -1 : 1, 0.4);
      trace(dir, 'none', before, '-');
      return;
    }
    if (upright) { if (column === null && cur && !lost) column = centre(box(cur)).x; }
    else column = centre(box(next)).x;
    go(next);
    trace(dir, lost ? 'restart' : 'near', before, kind(next));
  }
  // La suite est arrivée après le défilement : la sélection la rejoint toute seule (pendant deux secondes au plus).
  function follow(now) {
    if (!waiting || now < waiting.check) return;
    if (now - waiting.at > 2500 || !cur || !cur.isConnected || !box(cur).height) { waiting = null; return; }
    waiting.check = now + 150;
    bars = new Map();
    const next = vertical(waiting.dir, candidates());
    if (!next || next.area || !inView(next)) return;
    const dir = waiting.dir, before = kind(cur);
    waiting = null;
    if (column === null) column = centre(box(cur)).x;
    go(next);
    trace(dir, 'late', before, kind(next));
  }

  // ---------- clavier à l'écran (pour la recherche) ----------
  const ROWS = o.lang === 'en'
    ? ['1234567890', 'qwertyuiop', 'asdfghjkl-', 'zxcvbnm.@\'']
    : ['1234567890', 'azertyuiop', 'qsdfghjklm', 'wxcvbn.-\'é'];
  const WIDE = [['space', L.space], ['erase', L.erase], ['ok', L.ok], ['close', L.close]];
  let kb = null;   // { row, col, field, keys }
  const writable = el => !!el && el.isConnected && ((el.tagName === 'INPUT' && /^(text|search|email|url|tel|number|)$/i.test(el.getAttribute('type') || '')) || el.tagName === 'TEXTAREA' || el.isContentEditable);
  function paintBoard() {
    for (let y = 0; y < kb.keys.length; y++) kb.keys[y].forEach((k, x) => {
      const on = y === kb.row && x === kb.col;
      k.el.style.background = on ? '#6ee7ff' : '#1c2033';
      k.el.style.color = on ? '#07080f' : '#fff';
    });
  }
  function openBoard(field) {
    const target = writable(field) ? field : Array.from(document.querySelectorAll('input,textarea,[contenteditable="true"]')).find(el => writable(el) && usable(el));
    if (!target) return false;
    target.focus({ preventScroll: true });
    while (board.firstChild) board.removeChild(board.firstChild);
    const keys = [];
    const line = items => {
      const row = make({ display: 'flex', justifyContent: 'center', gap: '6px', margin: '6px 0' });
      board.appendChild(row);
      keys.push(items.map(([id, label, wide]) => {
        const el = make({ minWidth: wide ? '110px' : '48px', padding: '12px 8px', textAlign: 'center', borderRadius: '10px', font: '700 20px sans-serif' }, label);
        row.appendChild(el);
        return { id, el };
      }));
    };
    for (const r of ROWS) line(Array.from(r).map(c => [c, c, false]));
    line(WIDE.map(([id, label]) => [id, label, true]));
    board.style.display = 'block';
    kb = { row: 1, col: 0, field: target, keys };
    paintBoard();
    return true;
  }
  const closeBoard = () => { board.style.display = 'none'; kb = null; };
  function boardMove(dir) {
    const rows = kb.keys.length;
    if (dir === 'up' || dir === 'down') {
      const old = kb.keys[kb.row].length;
      kb.row = (kb.row + (dir === 'up' ? rows - 1 : 1)) % rows;
      kb.col = Math.min(kb.keys[kb.row].length - 1, Math.floor(kb.col * kb.keys[kb.row].length / old));
    } else kb.col = (kb.col + (dir === 'left' ? kb.keys[kb.row].length - 1 : 1)) % kb.keys[kb.row].length;
    paintBoard();
  }
  function boardPress() {
    const id = kb.keys[kb.row][kb.col].id;
    if (id === 'close') return closeBoard();
    if (!writable(kb.field)) return closeBoard();
    kb.field.focus({ preventScroll: true });
    if (id === 'erase') send({ t: 'key', k: 'Backspace' });
    else if (id === 'ok') { send({ t: 'key', k: 'Enter' }); closeBoard(); }
    else send({ t: 'text', s: id === 'space' ? ' ' : id });
  }

  // ---------- la manette ----------
  const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', 'up', 'down', 'left', 'right', 'Guide', 'Pad'];   // « Pad » : appui sur le pavé tactile
  const DIRS = ['up', 'down', 'left', 'right'];
  let mouse = false, byTouch = false, mx = innerWidth / 2, my = innerHeight / 2;
  const held = {};
  let comboAt = 0, comboUsed = false, first = true, last = 0, wheelAt = 0, scrollAcc = 0, selAt = 0, selUsed = false, away = 0;
  const playing = () => Array.from(document.querySelectorAll('video')).find(v => box(v).width > 200 && box(v).height > 120) || null;
  const blur = () => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); };
  const media = k => { blur(); send({ t: 'key', k }); };

  // Comme dans Omni : un casque ou un clavier qui se déclare « manette » ne compte pas (ses boutons brouillaient la vraie).
  const NOT_PAD = new RegExp(o.skip || '(?!)', 'i');
  const isPad = p => !!p && p.connected !== false && !NOT_PAD.test(String(p.id || '')) && p.buttons.length >= 4 && (p.mapping === 'standard' || (p.axes || []).length >= 2);
  // PS5 en sans-fil sous Windows : le navigateur ne la lit pas ; Omni la lit et la transmet ici.
  let fed = null, fedAt = 0;
  let lent = false;   // 1.3.13 : vrai tant qu'Omni garde la manette
  // Un vrai clic à la souris dans la page la lui rend (la page le dit à Omni).
  addEventListener('pointerdown', e => { if (lent && e.isTrusted && e.pointerType === 'mouse') { lent = false; away = 0; send({ t: 'mine' }); } }, true);
  globalThis.__omniPadFeed = text => {
    try {
      const m = JSON.parse(text);
      if (m && typeof m.away === 'boolean') { lent = m.away; return; }   // 1.3.13 : Omni garde la manette (page restée visible)
      if (m && Array.isArray(m.touch)) { finger(Number(m.touch[0]) || 0, Number(m.touch[1]) || 0); return; }
      if (!m || !Array.isArray(m.b) || !Array.isArray(m.a)) return;
      if (!fed) m.b.forEach((on, i) => { if (on && NAMES[i]) held[NAMES[i]] = { at: Infinity }; });   // bouton déjà enfoncé : il ne compte pas
      fed = m; fedAt = performance.now();
    } catch (e) { /* message illisible */ }
  };
  function readPads() {
    const down = {};
    let ax = 0, ay = 0, bx = 0, by = 0;
    const pads = (navigator.getGamepads ? Array.from(navigator.getGamepads()) : []).filter(isPad)
      .map(p => ({ buttons: Array.from(p.buttons, b => b.pressed || b.value > 0.5), axes: p.axes }));
    const relay = fed && performance.now() - fedAt < 600 ? fed : null;
    if (relay) pads.push({ buttons: relay.b, axes: relay.a });
    for (const p of pads) {
      p.buttons.forEach((on, i) => { if (on && NAMES[i]) down[NAMES[i]] = true; });
      const g = (i) => p.axes[i] || 0;
      if (Math.hypot(g(0), g(1)) > Math.hypot(ax, ay)) { ax = g(0); ay = g(1); }
      if (Math.hypot(g(2), g(3)) > Math.hypot(bx, by)) { bx = g(2); by = g(3); }
    }
    if (document.documentElement.hasAttribute('data-omni-essai')) {   // page d'essai d'Omni : lui montrer la manette transmise
      const shown = relay ? relay.b.map((on, i) => (on ? i : -1)).filter(i => i >= 0).join(',') : null;
      if (shown === null) document.documentElement.removeAttribute('data-omni-pad');
      else if (document.documentElement.getAttribute('data-omni-pad') !== shown) document.documentElement.setAttribute('data-omni-pad', shown);
    }
    return { down, ax, ay, bx, by };
  }

  // 1.3.8 : le doigt sur le pavé tactile (PS5 sous Windows) déplace le curseur ; la croix revient aux boutons.
  function finger(dx, dy) {
    if (lent || !document.hasFocus() || kb) return;
    if (!mouse) { mouse = true; byTouch = true; cur = null; say(L.mouse + ' · ' + L.help); }
    mx = Math.max(2, Math.min(innerWidth - 2, mx + dx * 0.6));
    my = Math.max(2, Math.min(innerHeight - 2, my + dy * 0.6));
  }

  function press(name) {
    if (name === 'Pad') { if (!mouse && !kb) return; name = 'A'; }
    if (paging && !mouse && !kb && (DIRS.includes(name) || name === 'A')) return;   // la rangée tourne encore (moins de deux secondes)
    if (byTouch && mouse && !kb && DIRS.includes(name)) { mouse = false; byTouch = false; }
    if (kb) {
      if (DIRS.includes(name)) boardMove(name);
      else if (name === 'A') boardPress();
      else if (name === 'B' || name === 'Y') closeBoard();
      else if (name === 'X') { if (writable(kb.field)) { kb.field.focus({ preventScroll: true }); send({ t: 'key', k: 'Backspace' }); } }
      return;
    }
    if (DIRS.includes(name)) {
      if (mouse) { mx += name === 'left' ? -24 : name === 'right' ? 24 : 0; my += name === 'up' ? -24 : name === 'down' ? 24 : 0; }
      else move(name);
    } else if (name === 'A') {
      if (mouse) {
        const hit = document.elementFromPoint(mx, my);
        send({ t: 'click', x: mx, y: my });
        if (writable(hit)) openBoard(hit);
        return;
      }
      if (cur && !cur.isConnected) { bars = new Map(); recover(candidates()); }
      if (!cur || !cur.isConnected) { move('down'); return; }
      finish();
      const r = box(cur), c = centre(r);
      const inView = c.x >= 0 && c.y >= 0 && c.x < innerWidth && c.y < innerHeight;
      const hit = inView ? document.elementFromPoint(c.x, c.y) : null;
      if (hit && (hit === cur || cur.contains(hit) || hit.contains(cur))) send({ t: 'click', x: c.x, y: c.y });
      else cur.click();
      if (writable(cur)) openBoard(cur);
    } else if (name === 'B') {
      if (document.fullscreenElement) send({ t: 'key', k: 'Escape' });
      else send({ t: 'back' });
    } else if (name === 'X') media('Space');
    else if (name === 'Y') openBoard(document.activeElement && writable(document.activeElement) ? document.activeElement : cur);
    else if (name === 'LB') media('ArrowLeft');
    else if (name === 'RB') media('ArrowRight');
    else if (name === 'LT' || name === 'RT') {
      if (playing()) media(name === 'LT' ? 'ArrowDown' : 'ArrowUp');
      else stride(name === 'LT' ? -1 : 1, 0.8);
    }
  }

  function step(now) {
    requestAnimationFrame(step);
    const gap = now - (last || now);
    const dt = Math.min(0.05, gap / 1000);
    last = now;
    attach();
    if (cur && !cur.isConnected && now - recoveredAt > 300) { recoveredAt = now; bars = new Map(); recover(candidates()); }   // le site vient de reconstruire sa rangée
    follow(performance.now());
    turning(performance.now());
    const { down, ax, ay, bx, by } = readPads();
    // Le bouton qui vient d'ouvrir la fenêtre, ou de la faire revenir après un passage par Omni, ne compte pas.
    if (first || gap > 500) { first = false; selAt = 0; away = 0; for (const k in down) held[k] = { at: Infinity }; }
    if (!document.hasFocus()) { selAt = 0; away = 0; for (const k in down) held[k] = { at: Infinity }; return; }
    if (lent || now < away) { for (const k in down) held[k] = { at: Infinity }; return; }   // on repart vers Omni : la page n'écoute plus
    if (!mouse && !kb) {   // le stick gauche fait comme la croix
      if (ax < -0.6) down.left = true; else if (ax > 0.6) down.right = true;
      if (ay < -0.6) down.up = true; else if (ay > 0.6) down.down = true;
    } else if (kb) {
      if (ax < -0.6) down.left = true; else if (ax > 0.6) down.right = true;
      if (ay < -0.6) down.up = true; else if (ay > 0.6) down.down = true;
    } else {
      const m = Math.hypot(ax, ay);
      if (m > 0.18) { const v = Math.min(1, m) * Math.min(1, m) * 1300 * dt; mx += ax / m * v; my += ay / m * v; }
    }
    mx = Math.max(2, Math.min(innerWidth - 2, mx));
    my = Math.max(2, Math.min(innerHeight - 2, my));

    // Select + Start (ou le bouton central) maintenus : retour à Omni.
    const combo = (down.Select && down.Start) || down.Guide;
    if (combo) { selAt = 0; if (!comboAt) comboAt = now; comboUsed = true; if (now - comboAt > 600) { comboAt = Infinity; send({ t: 'exit' }); } }
    else comboAt = 0;

    for (const name of NAMES) {
      const h = held[name];
      if (down[name]) {
        if (!h) {
          held[name] = { at: now + 380 };
          if (name === 'Select' && !combo) selAt = now;
          send({ t: 'pad', b: name });
          if (name !== 'Select' && name !== 'Start' && name !== 'Guide') press(name);
        } else if (now >= h.at && (DIRS.includes(name) || name === 'LB' || name === 'RB')) { h.at = now + 140; press(name); }
      } else if (h) {
        delete held[name];
        if (name === 'Select') { selAt = 0; if (selUsed) { selUsed = false; continue; } }
        if (comboUsed) continue;
        if (name === 'Select') { mouse = !mouse; byTouch = false; closeBoard(); say((mouse ? L.mouse : L.nav) + ' · ' + L.help); if (mouse) { cur = null; } }
        if (name === 'Start') { if (kb) { send({ t: 'key', k: 'Enter' }); closeBoard(); } else if (playing()) media('f'); else send({ t: 'key', k: 'Enter' }); }
      }
    }
    if (!down.Select && !down.Start && !down.Guide) comboUsed = false;
    // Select seul, maintenu : Omni repasse devant et la page reste ouverte (la lecture continue).
    if (selAt && down.Select && !down.Start && now - selAt > 800) { selAt = 0; selUsed = true; closeBoard(); away = now + 6000; send({ t: 'home' }); }

    if (Math.abs(by) > 0.25 && !kb) {   // stick droit : défilement, à chaque image
      scrollAcc += by * Math.abs(by) * 1400 * dt;
      const x = mouse ? mx : innerWidth / 2, y = mouse ? my : innerHeight / 2;
      if (Math.abs(scrollAcc) >= 1) {
        const whole = Math.trunc(scrollAcc);
        if (scroll(x, y, whole, false)) scrollAcc -= whole;
        else if (now - wheelAt > 50) { send({ t: 'wheel', x, y, dy: scrollAcc }); scrollAcc = 0; wheelAt = now; }   // page sans zone qui défile : la molette
      }
    } else scrollAcc = 0;

    dot.style.display = mouse && !kb ? 'block' : 'none';
    dot.style.left = mx + 'px';
    dot.style.top = my + 'px';
    if (!mouse && cur && cur.isConnected) {
      const r = box(cur);
      css(ring, { display: 'block', left: (r.left - 5) + 'px', top: (r.top - 5) + 'px', width: (r.width + 10) + 'px', height: (r.height + 10) + 'px' });
    } else ring.style.display = 'none';
  }

  // Un champ « mot de passe » à l'écran : Omni coupe son lien avec la page (la connexion se fait dans une fenêtre ordinaire).
  let asked = false;
  setInterval(() => {
    if (asked) return;
    const field = Array.from(document.querySelectorAll('input[type="password"]')).find(el => { const r = box(el); return r.width > 20 && r.height > 8 && getComputedStyle(el).visibility !== 'hidden'; });
    if (field) { asked = true; send({ t: 'login' }); }
  }, 700);

  // Au clavier, Échap maintenu ferme la page (demandé après l'essai Bazzite), comme Select + Start à la manette. Un appui court reste au site.
  let escTimer = 0;
  const escStop = () => { clearTimeout(escTimer); escTimer = 0; };
  addEventListener('keydown', e => { if (e.key === 'Escape' && e.isTrusted && !escTimer) escTimer = setTimeout(() => send({ t: 'exit' }), 1500); }, true);
  addEventListener('keyup', e => { if (e.key === 'Escape') escStop(); }, true);
  addEventListener('blur', escStop);

  // ---------- la vérification « es-tu un humain ? » de Cloudflare (1.3.8) ----------
  // Dans un navigateur commandé par un programme, elle peut tourner en boucle même validée à la main. Omni ne cherche pas à la tromper :
  // il lâche le navigateur et rouvre la page dans une fenêtre ordinaire, où la personne la valide elle-même.
  let checkSince = 0, checkTold = false;
  const checking = () => {
    if (document.querySelector('script[src*="/cdn-cgi/challenge-platform/"][src*="/orchestrate/"],#challenge-form,#challenge-stage,#challenge-running,#cf-challenge-running')) return true;
    return Array.from(document.querySelectorAll('input[name="cf-turnstile-response"]')).some(i => {   // une case à cocher qui attend (on ne regarde que si elle est remplie)
      if (i.value || !i.parentElement) return false;
      const r = box(i.parentElement);
      return r.width >= 200 && r.height >= 40 && r.bottom > 0 && r.top < innerHeight;
    });
  };
  // 1.3.13 : Omni est prévenu dès qu'elle apparaît (pour la voir revenir d'une page à l'autre) et quand elle passe.
  setInterval(() => {
    if (checkTold) return;
    if (!checking()) { if (checkSince) send({ t: 'passed' }); checkSince = 0; return; }
    if (!checkSince) { checkSince = Date.now(); send({ t: 'checking' }); }
    else if (Date.now() - checkSince >= 6000) { checkTold = true; send({ t: 'check' }); }   // le temps de passer toute seule si elle le peut
  }, 1000);

  const start = () => { attach(); say(L.help); send({ t: 'ready' }); requestAnimationFrame(step); };
  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
}

// Le texte envoyé au navigateur. « prefix » ne sert qu'aux tests (fausse manette).
const source = (opts, prefix) => (prefix || '') + '(' + pilot.toString() + ')(' + JSON.stringify({ lang: opts && opts.lang === 'en' ? 'en' : 'fr', skip: NOT_A_PAD.source }) + ');';

module.exports = { source };
