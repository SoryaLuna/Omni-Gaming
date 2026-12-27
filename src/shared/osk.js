'use strict';
// 1.4.12 (demandé) :
// un seul clavier à l'écran, pour les champs d'Omni, les pages de la Boutique et du Social, la Lecture et les fenêtres ordinaires.
// Il tape aussi les mots de passe (demandé) : ils sont affichés en points, transmis au champ, et ne sont ni gardés ni écrits dans le journal.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniOSK = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX = 500;
  const LETTERS = {
    azerty: ['1234567890', 'azertyuiop', 'qsdfghjklm', 'wxcvbn@.-_'],
    qwerty: ['1234567890', 'qwertyuiop', 'asdfghjkl\'', 'zxcvbnm@.-_']
  };
  const SYMBOLS = ['&é"\'(-è_çà', ')=+*/\\|°~#', '{}[]<>^`$€', '!?,;:%ù@.§'];

  // Les rangées de caractères affichées (module pur, essayé par Node).
  function rows(o) {
    const list = o.symbols ? SYMBOLS : LETTERS[o.layout] || LETTERS.azerty;
    return list.map(r => Array.from(r).map(c => (o.upper && !o.symbols ? c.toUpperCase() : c)));
  }

  // La touche d'au-dessus ou d'en dessous : la plus proche de l'endroit où l'on est, en largeur (0 à 1).
  function nearest(count, at) { return Math.max(0, Math.min(count - 1, Math.floor(at * count))); }

  function create(env) {
    const doc = env.doc;
    const tr = env.tr || (s => s);
    let cur = null;   // le clavier ouvert, ou null

    const el = (tag, cls, text) => {
      const n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    };

    function paintField() {
      const hidden = cur.opts.secret && !cur.shown;
      cur.field.textContent = hidden ? '•'.repeat(cur.value.length) : cur.value;
      cur.field.classList.toggle('empty', !cur.value);
    }

    function set(next) {
      cur.value = next.slice(0, MAX);
      paintField();
      if (cur.opts.onChange) cur.opts.onChange(cur.value);
    }

    function type(ch) {
      if (cur.value.length >= MAX) return;
      set(cur.value + ch);
      if (cur.opts.onText) cur.opts.onText(ch);
      // une majuscule seulement, comme sur un téléphone
      if (cur.once) { cur.once = false; cur.upper = false; build(); }
    }

    function erase() {
      set(cur.value.slice(0, -1));
      if (cur.opts.onErase) cur.opts.onErase();
    }

    function shift() {
      // un appui : la prochaine lettre ; deux appuis : tout en majuscules ; trois : minuscules
      if (!cur.upper) { cur.upper = true; cur.once = true; } else if (cur.once) cur.once = false; else cur.upper = false;
      build();
    }

    const ACTIONS = () => {
      const o = cur.opts;
      return [
        ['shift', cur.upper && !cur.once ? '⇪ MAJ' : '⇧ Maj', shift, cur.upper],
        ['symbols', cur.symbols ? 'ABC' : '&?123', () => { cur.symbols = !cur.symbols; build(); }, cur.symbols],
        ['space', 'Espace', () => type(' ')],
        ['erase', 'Effacer', erase],
        o.secret ? ['show', cur.shown ? 'Cacher' : 'Voir', () => { cur.shown = !cur.shown; paintField(); build(); }, cur.shown] : null,
        o.enter === false ? null : ['enter', o.send ? 'Envoyer + Entrée' : 'Entrée', () => finish('enter')],
        ['done', o.send ? 'Envoyer' : 'Terminé', () => finish('done')]
      ].filter(Boolean);
    };

    function select(row, col) {
      cur.row = Math.max(0, Math.min(cur.keys.length - 1, row));
      cur.col = Math.max(0, Math.min(cur.keys[cur.row].length - 1, col));
      const k = cur.keys[cur.row][cur.col];
      for (const r of cur.keys) for (const x of r) x.node.classList.toggle('sel', x === k);
      try { k.node.focus({ preventScroll: true }); } catch (e) { /* sans gravité */ }
    }

    function build() {
      const at = cur.keys ? { row: cur.row, col: cur.col, id: cur.keys[cur.row][cur.col].id } : null;
      cur.board.textContent = '';
      const line = items => {
        const row = el('div', 'osk-row');
        cur.board.appendChild(row);
        return items.map(([id, label, press, on]) => {
          const node = el('button', 'osk-key' + (id.length > 1 ? ' osk-act osk-' + id : '') + (on ? ' on' : ''), id.length > 1 ? tr(label) : label);
          node.type = 'button';
          node.setAttribute('data-notr', '');
          node.addEventListener('click', e => { e.preventDefault(); if (!cur) return; const r = cur.keys.findIndex(x => x.some(k => k.node === node)); if (r >= 0) { cur.row = r; cur.col = cur.keys[r].findIndex(k => k.node === node); } press(); });
          node.addEventListener('mousedown', e => e.preventDefault());
          row.appendChild(node);
          return { id, node, press };
        });
      };
      cur.keys = rows(cur).map(r => line(r.map(c => [c, c, () => type(c)])));
      cur.keys.push(line(ACTIONS()));
      if (at) {
        const last = cur.keys.length - 1;
        const same = at.row >= last ? cur.keys[last].findIndex(k => k.id === at.id) : -1;
        select(Math.min(at.row, last), same >= 0 ? same : at.col);
      }
    }

    function move(dir) {
      const r = cur.keys[cur.row];
      if (dir === 'left' || dir === 'right') { select(cur.row, (cur.col + (dir === 'left' ? r.length - 1 : 1)) % r.length); return; }
      const next = (cur.row + (dir === 'up' ? cur.keys.length - 1 : 1)) % cur.keys.length;
      select(next, nearest(cur.keys[next].length, (cur.col + 0.5) / r.length));
    }

    // how : 'done' (Terminé / Envoyer), 'enter' (Entrée) ou 'back' (fermé sans rien envoyer).
    function finish(how) {
      if (!cur) return;
      const c = cur, value = c.value;
      cur = null;
      doc.removeEventListener('keydown', onKey, true);
      c.root.remove();
      doc.documentElement.classList.remove('osk-open');
      if (how === 'enter' && c.opts.onEnter) c.opts.onEnter(value);
      else if (how === 'done' && c.opts.onDone) c.opts.onDone(value);
      if (c.opts.onClose) c.opts.onClose(how);
    }

    // Le vrai clavier, s'il y en a un, tape aussi.
    function onKey(e) {
      if (!cur || e.ctrlKey || e.metaKey || e.altKey && e.key !== 'AltGraph') return;
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.key === 'Escape') { stop(); finish('back'); return; }
      if (e.key === 'Backspace') { stop(); erase(); return; }
      if (e.key === 'Enter') { stop(); finish(cur.opts.enter === false ? 'done' : 'enter'); return; }
      const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
      if (dir) { stop(); move(dir); return; }
      if (e.key && e.key.length === 1) { stop(); type(e.key); }
    }

    // opts : { title, value, secret, send, enter (false : pas de touche Entrée), layout, upper, onChange(v), onText(c), onErase(), onDone(v), onEnter(v), onClose(how) }
    function open(opts) {
      if (cur) finish('back');
      const root = el('div', 'osk');
      root.id = 'osk';
      const sheet = el('div', 'osk-sheet');
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-label', tr('Clavier'));
      const top = el('div', 'osk-top');
      const title = el('span', 'osk-title', opts.title || tr('Saisie'));
      title.setAttribute('data-notr', '');
      const field = el('span', 'osk-field');
      field.setAttribute('data-notr', '');
      top.appendChild(title);
      top.appendChild(field);
      const board = el('div', 'osk-board');
      sheet.appendChild(top);
      sheet.appendChild(board);
      root.appendChild(sheet);
      cur = { opts, root, board, field, value: String(opts.value || '').slice(0, MAX), shown: false, upper: !!opts.upper, once: false, symbols: false, layout: opts.layout || 'azerty', keys: null, row: 1, col: 0 };
      (opts.parent || doc.body).appendChild(root);   // une fenêtre <dialog> ouverte : le clavier doit être dedans pour passer devant
      doc.documentElement.classList.add('osk-open');
      doc.addEventListener('keydown', onKey, true);
      build();
      paintField();
      select(1, 0);
      return api;
    }

    // Une touche de la manette. Vrai : elle était pour le clavier (tout l'est tant qu'il est ouvert, sauf le Menu).
    function pad(k) {
      if (!cur) return false;
      if (k === 'menu') { finish('back'); return false; }
      if (k === 'up' || k === 'down' || k === 'left' || k === 'right') move(k);
      else if (k === 'ok') cur.keys[cur.row][cur.col].press();
      else if (k === 'back') finish('back');
      else if (k === 'x') erase();
      else if (k === 'y') type(' ');
      else if (k === 'lb') shift();
      else if (k === 'rb') { cur.symbols = !cur.symbols; build(); }
      return true;
    }

    const api = { open, pad, close: () => finish('back'), isOpen: () => !!cur, value: () => (cur ? cur.value : ''), height: () => (cur ? cur.root.firstChild.offsetHeight : 0) };
    return api;
  }

  return { create, rows, nearest, MAX };
});
