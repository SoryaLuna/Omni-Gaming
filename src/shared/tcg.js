'use strict';
// 1.4.16 (demandé) : le dessin des cartes de collection, le même partout : la page « Cartes » du PC, l'ouverture d'un booster
// (PC et téléphone) et Omni pour Android. Les tailles suivent la largeur de la carte (voir tcg.css).
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else root.OmniTcg = lib;
})(typeof window !== 'undefined' ? window : this, function () {
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const plain = s => s;

  // « 42 h », « < 1 h » ou « — ».
  function hoursText(h) {
    const v = Number(h) || 0;
    if (v <= 0) return '—';
    return v < 1 ? '< 1 h' : Math.round(v) + ' h';
  }

  // La dernière partie, en très court : la case de la carte est petite.
  function sinceText(iso, now) {
    const t = Date.parse(iso || '');
    if (!Number.isFinite(t)) return '—';
    const day = v => { const d = new Date(v); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const n = Math.round((day(now === undefined ? Date.now() : now) - day(t)) / 86400000);
    if (n <= 0) return 'Aujourd\'hui';
    if (n === 1) return 'Hier';
    if (n < 60) return 'il y a ' + n + ' j';
    const months = Math.round(n / 30);
    if (months < 24) return 'il y a ' + months + ' mois';
    return 'il y a ' + Math.round(n / 365) + ' ans';
  }

  // Le numéro dans la collection : « 012 / 022 ».
  function numberText(num, of) {
    const pad = v => String(v).padStart(3, '0');
    return num > 0 && of > 0 ? pad(num) + ' / ' + pad(of) : '';
  }

  function stat(label, value, t) {
    const box = el('span', 'tcg-stat');
    const text = t(value);
    const b = el('b', text.length > 7 ? 'long' : '', text);
    box.append(el('small', '', t(label)), b);
    return box;
  }

  // o : { rarity: { id, name, mark }, full, title, art (nœud), genre, launchers, hours, ach: { done, total }, lastPlayed,
  //       num, of, copies, live, t (traduction, pour la page de la roue), logo (nœud, carte « Omni ») }
  function card(o) {
    const t = o.t || plain;
    const rar = o.rarity;
    const root = el('span', 'tcg rar-' + rar.id + (o.full ? ' full' : '') + (o.live ? ' live' : ''));
    const frame = el('span', 'tcg-frame');
    const inner = el('span', 'tcg-inner');

    const head = el('span', 'tcg-head' + (String(o.title || '').length > 18 ? ' long' : ''));
    const name = el('span', 'tcg-name', o.title);
    name.setAttribute('data-notr', '');
    const gem = el('span', 'tcg-gem', rar.mark);
    gem.setAttribute('aria-hidden', 'true');
    head.append(name, gem);

    const art = el('span', 'tcg-art');
    if (o.art) art.appendChild(o.art);
    art.appendChild(el('span', 'tcg-foil'));

    const type = el('span', 'tcg-type');
    const kind = el('span', 'tcg-kind', [o.genre].concat(o.launchers || []).filter(Boolean).join(' · '));
    kind.setAttribute('data-notr', '');
    type.append(kind, el('span', 'tcg-rn', t(rar.name)));

    const box = el('span', 'tcg-box');
    const ach = o.ach && o.ach.total > 0 ? o.ach : null;
    box.append(
      stat('Temps de jeu', hoursText(o.hours), t),
      ach ? stat('Succès', ach.done + '/' + ach.total, t) : stat('Dernière partie', sinceText(o.lastPlayed), t),
      stat('Exemplaires', '×' + Math.max(1, Number(o.copies) || 1), t));

    const foot = el('span', 'tcg-foot');
    const num = el('span', 'tcg-num', numberText(o.num, o.of));
    num.setAttribute('data-notr', '');
    const small = el('span', 'tcg-frar');
    const mark = el('i', '', rar.mark + ' ');
    mark.setAttribute('aria-hidden', 'true');
    small.append(mark, el('span', '', t(rar.name)));
    foot.append(el('span', 'tcg-serie', t('OMNI · SÉRIE 1')), small, num);

    inner.append(head, art, type, box, foot);
    if (rar.id === 'omni') {
      const orbit = el('span', 'tcg-orbit');
      orbit.setAttribute('aria-hidden', 'true');
      if (o.logo) orbit.appendChild(o.logo);
      orbit.appendChild(el('i'));
      inner.appendChild(orbit);
    }
    frame.appendChild(inner);
    root.appendChild(frame);
    if (o.copies > 1) {
      const count = el('span', 'tcg-count', '×' + o.copies);
      count.setAttribute('data-notr', '');
      root.appendChild(count);
    }
    return root;
  }

  // Le dos, visible pendant l'ouverture d'un booster.
  function back(logo) {
    const root = el('span', 'tcg tcg-back');
    const frame = el('span', 'tcg-frame');
    const inner = el('span', 'tcg-inner');
    if (logo) inner.appendChild(logo);
    const word = el('b', '', 'OMNI');
    word.setAttribute('data-notr', '');
    inner.appendChild(word);
    frame.appendChild(inner);
    root.appendChild(frame);
    return root;
  }

  return { card, back, hoursText, sinceText, numberText };
});
