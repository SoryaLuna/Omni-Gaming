'use strict';
// Omni pour Android : les petits outils communs aux écrans (éléments, icônes, fenêtres du bas, messages, menus, vibrations).
window.OmniUI = (function () {
  const P = OmniModules('android/web/core');
  const N = window.OmniNative;
  const $ = id => document.getElementById(id);
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Rien de ce qui vient du PC n'est injecté comme du HTML : textContent seulement.
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  function svg(markup) {
    const s = document.createElement('span');
    s.className = 'ic';
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = markup;   // uniquement des dessins écrits dans ce fichier
    return s;
  }

  // ---------- les icônes du menu, style « Anneau » (le logo d'Omni) ----------
  // 2.1.3 : la même famille d'icônes que sur PC (shared/icons.js). La page ouverte garde son anneau, avec le dessin plein dans le dégradé du logo.
  const NAV = { jeux: 'pad', collections: 'layers', roue: 'wheel', cartes: 'cards', lecture: 'book', media: 'tv', pc: 'pc' };
  function navIcon(name, active) {
    const I = window.OmniIcons;
    const color = active ? 'url(#og4)' : '#8A8CA6';
    const body = (active ? I.FULL : I.LINE)[I.NAMES[NAV[name]]].replace(/currentColor/g, color);
    const ring = active
      ? '<circle class="halo" cx="16" cy="16" r="15" fill="none" stroke="url(#og2)" stroke-width="4" opacity=".18"/>'
      + '<circle class="arc" cx="16" cy="16" r="15" fill="none" stroke="url(#og2)" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="80 15" transform="rotate(-20 16 16)"/>'
      + '<g class="sat"><circle cx="28.9" cy="8.3" r="3.6" fill="url(#oh)"/><circle cx="28.9" cy="8.3" r="1.3" fill="#fff"/></g>'
      : '';
    // page ouverte : le dessin tient dans l'anneau ; sinon il est un peu plus grand
    const place = active ? 'translate(6.4 6.4) scale(.8)' : 'translate(3.4 3.4) scale(1.05)';
    return svg('<svg width="34" height="34" viewBox="-1 -1 34 34">' + ring + '<g transform="' + place + '"><g transform="scale(0.09375)" fill="' + color + '">' + body + '</g></g></svg>');
  }

  // les autres petits dessins : nom utilisé ici -> nom dans la famille
  const SMALL = { sync: 'sync', back: 'back', next: 'right', left: 'left', close: 'close', plus: 'plus', edit: 'edit', sound: 'volume', mute: 'mute', eye: 'eye', eyeoff: 'eyeoff', shield: 'shieldon', search: 'search', dots: 'dots', down: 'chev' };
  function icon(name, size) {
    return svg(window.OmniIcons.svg(SMALL[name] || name, size || 22));
  }

  // Le symbole d'Omni : le même dessin que sur PC (symbole « omni-mark ») et que l'icône. La moitié basse de l'orbite repasse devant l'anneau.
  function logo(size) {
    const orbit = 'fill="none" stroke="#eef2ff" stroke-opacity=".8" stroke-width="7"';
    return svg('<svg width="' + size + '" height="' + size + '" viewBox="0 0 200 200">'
      + '<g transform="rotate(-24 100 100)"><ellipse cx="100" cy="100" rx="88" ry="30" ' + orbit + '/></g>'
      + '<circle cx="100" cy="100" r="62" fill="none" stroke="url(#og3)" stroke-width="18"/>'
      + '<g transform="rotate(-24 100 100)"><path d="M12 100A88 30 0 0 0 188 100" ' + orbit + '/><circle cx="188" cy="100" r="11" fill="#eef2ff"/></g></svg>');
  }

  const rand = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
  const pick = n => Math.floor(rand() * n);
  const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);
  const COLORS = ['#2E4A7D', '#3B2463', '#7A3E1D', '#0F5B57', '#1F3A5F', '#3F5B1E', '#5A1E52', '#6B2D2D', '#4A3A12', '#2B2F3A'];
  const colorOf = t => COLORS[[...String(t)].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];
  function when(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '—';
    const day = v => { const d = new Date(v); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const n = Math.round((day(Date.now()) - day(t)) / 86400000);
    if (n <= 0) return 'Aujourd\'hui';
    if (n === 1) return 'Hier';
    return n < 31 ? 'Il y a ' + n + ' jours' : new Date(t).toLocaleDateString('fr-FR');
  }

  // Un choix dans une liste : le panneau d'Omni, à la place de la fenêtre grise d'Android.
  // options : [valeur, libellé, nombre facultatif] ou { group, options }.
  const flat = options => options.flatMap(o => (Array.isArray(o) ? [o] : o.options));
  const ring = on => svg(on
    ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="url(#og)" stroke-width="2.6"/><circle cx="12" cy="12" r="3.2" fill="url(#og)"/><circle cx="18" cy="6" r="2.4" fill="#fff"/></svg>'
    : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="#77759a" stroke-width="2"/></svg>');
  function picker(title, options, value, onPick) {
    const row = ([v, text, count]) => h('button', { type: 'button', class: v === value ? 'opt on' : 'opt', role: 'radio', 'aria-checked': String(v === value), onclick: () => { closeSheet(); if (v !== value) onPick(v); } },
      ring(v === value), h('span', { text }), count == null ? null : h('em', { text: String(count) }));
    const rows = options.map(o => (Array.isArray(o) ? row(o) : [h('div', { class: 'group', text: o.group }), o.options.map(row)])).flat(2);
    const sheet = openSheet([h('i', { class: 'grab', 'aria-hidden': 'true' }),
      h('div', { class: 'p-head' }, h('h3', { text: title }), h('button', { type: 'button', class: 'round', 'aria-label': 'Fermer', onclick: () => closeSheet() }, icon('close', 18))),
      h('i', { class: 'p-line', 'aria-hidden': 'true' }),
      h('div', { class: 'opts', role: 'radiogroup', 'aria-label': title }, rows)], { className: 'picker', label: title });
    const on = sheet.querySelector('.opt.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  }

  // Le bouton d'une liste : son nom, le choix en cours, et le panneau au toucher.
  function select(label, options, value, onChange) {
    let current = value;
    const find = () => flat(options).find(o => o[0] === current) || flat(options)[0];
    const text = h('b', { text: find()[1] });
    const button = h('button', { type: 'button', class: 'drop', 'aria-haspopup': 'dialog',
      onclick: () => picker(label, options, find()[0], v => { current = v; text.textContent = find()[1]; onChange(v); }) },
      h('span', { text: label }), text, icon('down', 18));
    return button;
  }

  let toastTimer = 0;
  function toast(message) {
    const t = $('toast');
    t.textContent = message;
    t.hidden = false;
    t.classList.remove('in');
    void t.offsetWidth;
    t.classList.add('in');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4500);
  }

  // ---------- fenêtre du bas (ou au milieu sur tablette) ----------
  let onClose = null, closing = 0;
  function openSheet(content, options) {
    closeSheet(true);
    const layer = $('layer');
    const sheet = h('div', { class: 'sheet' + (options && options.className ? ' ' + options.className : ''), role: 'dialog', 'aria-label': (options && options.label) || null }, content);
    layer.append(sheet);
    layer.hidden = false;
    layer.className = 'open';
    onClose = (options && options.onClose) || null;
    return sheet;
  }
  function closeSheet(now) {
    const layer = $('layer');
    clearTimeout(closing);
    const f = onClose;
    onClose = null;
    if (f) f();
    const done = () => { layer.hidden = true; layer.textContent = ''; layer.className = ''; };
    if (now || layer.hidden || calm()) return done();
    layer.className = 'closing';
    closing = setTimeout(done, 180);
  }
  $('layer').addEventListener('click', e => { if (e.target === $('layer')) closeSheet(); });
  const sheetOpen = () => !$('layer').hidden && $('layer').className !== 'closing';

  // ---------- vibrations ----------
  const buzz = ms => { try { if (N.vibrate) N.vibrate(ms); } catch (e) { /* pas de vibreur */ } };

  // ---------- jaquettes ----------
  function cover(g, label) {
    const el = h('span', { class: 'cover', style: 'background:' + colorOf(g.title) });
    if (label !== false) el.append(h('b', { text: g.title }));
    const list = P.images(g);
    if (list.length) {
      let i = 0;
      const img = h('img', { alt: '', loading: 'lazy', decoding: 'async' });
      img.addEventListener('load', () => el.classList.add('has-img'));
      img.addEventListener('error', () => { if (++i < list.length) img.src = list[i]; else { img.remove(); el.classList.remove('has-img'); } });
      img.src = list[0];
      el.append(img);
    }
    return el;
  }

  return { P, N, $, h, svg, icon, navIcon, logo, rand, pick, plural, colorOf, when, toast, openSheet, closeSheet, sheetOpen, select, picker, buzz, cover, calm };
})();
