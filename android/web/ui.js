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
  // « F » : le dégradé du logo (ou le gris quand la page n'est pas ouverte) ; « BG » : le fond.
  const NAV = {
    jeux: '<path fill="F" d="M8 6.8h8c3 0 4.8 2 5.3 4.8l1 4.9c.5 2.8-3 4.4-4.8 2.3L15.3 16.4H8.7l-2.2 2.4c-1.8 2.1-5.3.5-4.8-2.3l1-4.9C3.2 8.8 5 6.8 8 6.8z"/><path d="M8 9.6v4M6 11.6h4" stroke="BG" stroke-width="1.9"/><circle cx="15.2" cy="10.6" r="1.15" fill="BG"/><circle cx="17.5" cy="13" r="1.15" fill="BG"/>',
    collections: '<path fill="F" d="M12 2.8l9.4 4.6-9.4 4.6-9.4-4.6z"/><path stroke="F" stroke-width="2.4" d="M3.4 12.2l8.6 4.2 8.6-4.2M3.4 16.8l8.6 4.2 8.6-4.2"/>',
    roue: '<circle cx="12" cy="13.4" r="9.2" fill="F"/><path stroke="BG" stroke-width="1.3" d="M12 4.2v18.4M4 8.8l16 9.2M4 18l16-9.2"/><circle cx="12" cy="13.4" r="2.8" fill="BG"/><circle cx="12" cy="13.4" r="1.2" fill="#fff"/><path d="M9.3 1h5.4L12 5.8z" fill="#fff" stroke="BG" stroke-width="1"/>',
    cartes: '<rect x="3" y="5.8" width="10.6" height="14.8" rx="2.4" fill="F" opacity=".55" transform="rotate(-11 8.3 13.2)"/><rect x="9.8" y="3.2" width="11" height="15.6" rx="2.4" fill="F" stroke="BG" stroke-width="1.2" transform="rotate(8 15.3 11)"/><path d="M15.2 7.2l1.2 2.3 2.6.4-1.9 1.8.4 2.6-2.3-1.2-2.3 1.2.4-2.6-1.9-1.8 2.6-.4z" fill="BG"/>',
    lecture: '<path fill="F" d="M2.4 4.9c3.5-1.1 6.4-.6 8.8 1.4v14c-2.5-1.7-5.4-2.1-8.8-1z"/><path fill="F" d="M21.6 4.9c-3.5-1.1-6.4-.6-8.8 1.4v14c2.5-1.7 5.4-2.1 8.8-1z"/><path d="M5 8.9c1.3-.2 2.6 0 3.7.6M5 12.3c1.3-.2 2.6 0 3.7.6M15.3 9.5c1.1-.6 2.4-.8 3.7-.6M15.3 12.9c1.1-.6 2.4-.8 3.7-.6" stroke="BG" stroke-width="1.4"/>',
    media: '<rect x="2" y="3.6" width="20" height="14.6" rx="3.8" fill="F"/><path d="M9.8 7.8l6 3.1-6 3.1z" fill="BG"/><path d="M7.6 21.4h8.8" stroke="F" stroke-width="2.2"/>',
    pc: '<rect x="2" y="3.4" width="20" height="13.8" rx="2.8" fill="F"/><path d="M8.4 21h7.2M12 17.4V21" stroke="F" stroke-width="2.2"/><path d="M7.8 8.6h7.8l-2-2M16.2 12H8.4l2 2" stroke="BG" stroke-width="1.7"/>'
  };
  // chaque dessin n'a pas son milieu au même endroit : décalage pour qu'il tombe au centre (mesuré)
  const CENTER = { jeux: [0, -1.3], collections: [0, 0.1], roue: [0, -0.9], cartes: [0.25, 0], lecture: [0, -0.4], media: [0, -0.5], pc: [0, -0.2] };
  function navIcon(name, active) {
    const color = active ? 'url(#og)' : '#8A8CA6';
    const body = NAV[name].replace(/"F"/g, '"' + color + '"').replace(/"BG"/g, '"var(--nav-bg)"').replace(/fill="var\(--nav-bg\)"/g, 'style="fill:var(--nav-bg)"').replace(/stroke="var\(--nav-bg\)"/g, 'style="stroke:var(--nav-bg)"');
    const ring = active
      ? '<circle class="halo" cx="16" cy="16" r="15" fill="none" stroke="url(#og2)" stroke-width="4" opacity=".18"/>'
      + '<circle class="arc" cx="16" cy="16" r="15" fill="none" stroke="url(#og2)" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="80 15" transform="rotate(-20 16 16)"/>'
      + '<g class="sat"><circle cx="28.9" cy="8.3" r="3.6" fill="url(#oh)"/><circle cx="28.9" cy="8.3" r="1.3" fill="#fff"/></g>'
      : '';
    // page ouverte : le dessin tient dans l'anneau ; sinon il est un peu plus grand
    const place = active ? 'translate(6.4 6.4) scale(.8)' : 'translate(3.4 3.4) scale(1.05)';
    const [dx, dy] = CENTER[name];
    return svg('<svg width="34" height="34" viewBox="-1 -1 34 34">' + ring + '<g transform="' + place + ' translate(' + dx + ' ' + dy + ')" fill="none" stroke-linecap="round" stroke-linejoin="round">' + body + '</g></svg>');
  }

  // les autres petits dessins (traits)
  const LINE = {
    sync: '<path d="M4 8h13l-4-4M20 16H7l4 4"/>', back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', left: '<path d="M14 6l-6 6 6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', edit: '<path d="M4 20l4-1 11-11-3-3L5 16zM14 7l3 3"/>',
    sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>', mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9.5l5 5M22 9.5l-5 5"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M3 3l18 18M10.5 5.7A9 9 0 0 1 12 5.5c6 0 9.500 6.5 9.5 6.5a17 17 0 0 1-3 3.6M6.5 7.5A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 3.6-.7"/>',
    shield: '<path d="M12 3l8 3v5c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10V6z"/><path d="M8.5 12l2.500 2.500 4.500-4.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    dots: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>', down: '<path d="M6 9l6 6 6-6"/>'
  };
  function icon(name, size) {
    const n = size || 22;
    return svg('<svg width="' + n + '" height="' + n + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + LINE[name] + '</svg>');
  }

  // Le symbole d'Omni (anneau, orbite, point lumineux).
  function logo(size) {
    return svg('<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64">'
      + '<g transform="rotate(-26 32 32)"><ellipse cx="32" cy="32" rx="30" ry="10" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.4"/></g>'
      + '<path d="M46 15.3A21.500 21.500 0 1 0 51.500 42" fill="none" stroke="url(#og3)" stroke-width="9" stroke-linecap="round"/>'
      + '<g transform="rotate(-26 32 32)"><path d="M2 32a30 10 0 0 0 60 0" fill="none" stroke="#fff" stroke-width="1.8"/></g>'
      + '<circle cx="57.500" cy="21.500" r="7" fill="url(#oh)"/><circle cx="57.500" cy="21.500" r="2.800" fill="#fff"/></svg>');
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
