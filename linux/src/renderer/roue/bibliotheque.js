// 1.3.3 (demandé) : la roue « Ma bibliothèque ». Elle se remplit avec les jeux de la bibliothèque (sans doublon) et se met à jour à chaque
// ouverture de la roue. Un jeu retiré à la main reste retiré (« Tout remettre » le rend), les poids et les étiquettes sont gardés.
// Chargée après roue.html : elle se sert de ses fonctions (wheelsDatabase, currentWheel, updateWheel, persist…).
(function (factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else lib.start();
})(function () {
  const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16' };

  // La même clé que core/roucards.js (vérifié par un test).
  function key(name) {
    return String(name == null ? '' : name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[™®©]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
      .split(' ').map(w => (Object.prototype.hasOwnProperty.call(ROMAN, w) ? ROMAN[w] : w)).join(' ');
  }

  // Un nom de jeu écrit dans la roue : sans crochets (ce sont des étiquettes) ni « (2019) » à la fin (pris pour un poids).
  function safeName(name) {
    return String(name).replace(/[\[\]\r\n]+/g, ' ').replace(/\(\s*(\d+(?:[.,]\d+)?)\s*%?\s*\)\s*$/, '$1').replace(/^[=\s]+/, '').replace(/\s+/g, ' ').trim();
  }

  // La clé du jeu écrit sur une ligne de la roue : sans étiquettes ni poids.
  function lineKey(line) {
    return key(String(line).replace(/\s*\[[^\]]*\]/g, '').replace(/\s*[(\[]\s*\d+(?:[.,]\d+)?\s*%?\s*[)\]]\s*$/, ''));
  }

  // lines : les lignes de la roue. games : [{ name, installed }]. state : { removed, added, kept, installedOnly }.
  function sync(lines, games, state) {
    const removed = Object.assign({}, state.removed);
    const kept = Object.assign({}, state.kept);
    const added = new Set(state.added || []);
    const all = new Map();
    for (const g of games) { const k = key(g.name); if (k && !all.has(k)) all.set(k, g); }
    const wanted = k => all.has(k) && (!state.installedOnly || !!all.get(k).installed);
    const out = [], present = new Set();
    for (const line of lines) {
      const k = lineKey(line);
      if (!k) continue;
      if (all.has(k)) {
        delete removed[k];   // remis à la main
        added.add(k);
        if (!wanted(k)) { kept[k] = line; continue; }
        if (present.has(k)) continue;
      } else if (added.has(k)) { kept[k] = line; added.delete(k); continue; }   // le jeu n'est plus dans la bibliothèque
      present.add(k);
      out.push(line);
    }
    const missing = [...all.keys()].filter(k => wanted(k) && !present.has(k) && !removed[k]);
    missing.sort((a, b) => all.get(a).name.localeCompare(all.get(b).name, 'fr'));
    for (const k of missing) { out.push(kept[k] || safeName(all.get(k).name)); delete kept[k]; added.add(k); }
    return { lines: out, removed, kept, added: [...added] };
  }

  function start() {
    const STORE = 'omniBiblio';
    const T = window.OmniTr || (s => s);
    const read = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; } };
    const state = Object.assign({ name: '', off: false, installedOnly: false, removed: {}, added: [], kept: {} }, read());
    const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* stockage refusé : rien de grave */ } };
    let games = [];
    let bar = null;

    const known = () => new Map(games.map(g => [key(g.name), g]));
    const exists = () => !!state.name && wheelsDatabase[state.name] !== void 0;
    const active = () => !state.off && currentWheel === state.name && exists();
    const linesOf = () => (currentWheel === state.name ? textarea.value.split('\n') : (wheelsDatabase[state.name] || [])).filter(l => String(l).trim());

    // La roue a pu être rangée dans un dossier : on la reconnaît à son nom.
    function adopt() {
      if (exists() || !state.name) return;
      const last = state.name.split(' / ').pop();
      const found = Object.keys(wheelsDatabase).find(n => n.split(' / ').pop() === last);
      if (found) state.name = found;
    }

    function create() {
      const base = window.OmniRoue.lang === 'en-US' ? 'My library' : 'Ma bibliothèque';
      let name = state.name || base;
      if (!state.name && wheelsDatabase[name] !== void 0) name = base + ' (Omni)';   // une roue à toi porte déjà ce nom : on n'y touche pas
      state.name = name;
      commitCurrentWheel();
      const all = Object.create(null);
      all[name] = [];   // en tête de la liste des roues
      for (const n of Object.keys(wheelsDatabase)) all[n] = wheelsDatabase[n];
      wheelsDatabase = all;
    }

    function apply() {
      if (!games.length || state.off || isSpinning) return;
      adopt();
      const made = !exists();
      if (made) create();
      const before = linesOf();
      const r = sync(before, games, state);
      state.removed = r.removed; state.added = r.added; state.kept = r.kept;
      save();
      const same = r.lines.join('\n') === before.join('\n');
      if (!same) {
        wheelsDatabase[state.name] = r.lines;
        if (currentWheel === state.name) {
          textarea.value = r.lines.join('\n');
          lastVal = textarea.value;
          updateWheel();
          renderRows();
        }
      }
      if (made) { updateSelectorUI(currentWheel); selector.value = currentWheel; }
      if (made || !same) persist();
      renderBar();
    }

    // Retiré à la main (croix, nom changé, mode texte) : le jeu ne revient pas tout seul.
    function forget(line) {
      const k = lineKey(line);
      const g = k && known().get(k);
      if (!g) return;
      state.removed[k] = g.name;
      delete state.kept[k];
      state.added = state.added.filter(x => x !== k);
      save();
      setTimeout(renderBar, 0);
    }

    function button(id, label, pressed, run) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn-action ghost'; b.id = id; b.textContent = label;
      if (pressed !== null) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
      b.addEventListener('click', () => { if (!isSpinning) run(); });
      return b;
    }

    function renderBar() {
      if (!bar) return;
      bar.hidden = !active();
      if (bar.hidden) return;
      const focused = document.activeElement && document.activeElement.id;
      bar.textContent = '';
      const text = document.createElement('span');
      text.textContent = T('Remplie avec ta bibliothèque, mise à jour toute seule.');
      bar.appendChild(text);
      bar.appendChild(button('biblioInstalled', (state.installedOnly ? '✓ ' : '') + T('Installés seulement'), state.installedOnly, () => {
        state.installedOnly = !state.installedOnly; save(); apply(); renderBar();
      }));
      const n = Object.keys(state.removed).length;
      if (n) bar.appendChild(button('biblioAll', T('Tout remettre') + ' (' + n + ')', null, () => { state.removed = {}; save(); apply(); renderBar(); }));
      if (focused && /^biblio/.test(focused)) { const again = document.getElementById(focused); if (again) again.focus(); }
    }

    function menuEntry() {
      const menu = $('wheelMenu');
      if (menu.hidden || !state.off || menu.querySelector('.wm-biblio')) return;
      const row = document.createElement('div');
      row.className = 'wm-w wm-biblio';
      row.tabIndex = 0; row.setAttribute('role', 'button');
      row.textContent = '↺ ' + T('Remettre la roue « Ma bibliothèque »');
      row.addEventListener('click', () => {
        menu.hidden = true;
        state.off = false; save(); apply();
        if (exists()) gotoWheel(state.name);
      });
      menu.appendChild(row);
    }

    // 1.4.5 : « Mes jeux » ajoute les jeux de la bibliothèque à la roue affichée (mode bureau).
    function addGames(installedOnly) {
      if (isSpinning) return;
      const lines = textarea.value.split('\n').filter(l => String(l).trim());
      const here = new Set(lines.map(lineKey));
      const add = [];
      for (const g of games) {
        const k = key(g.name);
        if (!k || here.has(k) || (installedOnly && !g.installed)) continue;
        here.add(k);
        add.push(safeName(g.name));
      }
      if (!add.length) { toast(T(games.length ? 'Ces jeux sont déjà dans la roue.' : 'Ta bibliothèque est vide pour le moment.')); return; }
      setLines(lines.concat(add));
      rowsChanged();
    }

    function mineButton() {
      if (window.OmniRoue.mode !== 'desktop') return;
      const mine = document.createElement('button');
      mine.type = 'button'; mine.className = 'btn-action omni-mine'; mine.id = 'biblioAdd';
      mine.textContent = '+ ' + T('Mes jeux');
      mine.addEventListener('click', () => {
        if (isSpinning) return;
        popMenu(mine, [
          { ic: 'plus', t: T('Tous mes jeux') + ' (' + games.length + ')', fn: () => addGames(false) },
          { ic: 'plus', t: T('Jeux installés') + ' (' + games.filter(g => g.installed).length + ')', fn: () => addGames(true) }
        ], true);
      });
      document.querySelector('#tab-list .pane-head').appendChild(mine);
    }

    function hooks() {
      mineButton();
      bar = document.createElement('div');
      bar.className = 'linkbar'; bar.id = 'biblioBar'; bar.hidden = true;
      $('linkBar').before(bar);
      new MutationObserver(renderBar).observe($('wheelTitle'), { childList: true, characterData: true, subtree: true, attributes: true });

      const rows = $('rows');
      const lineAt = i => textarea.value.split('\n')[i] || '';
      let edited = null;   // { i, line } : la ligne avant qu'on change son nom
      rows.addEventListener('click', e => { const b = e.target.closest('.x'); if (b && active() && !isSpinning) forget(lineAt(+b.dataset.i)); }, true);
      rows.addEventListener('focusin', e => { if (e.target.classList.contains('nm')) edited = { i: e.target.dataset.i, line: lineAt(+e.target.dataset.i) }; });
      rows.addEventListener('change', e => {
        if (!edited || !active() || !e.target.classList.contains('nm') || e.target.dataset.i !== edited.i) return;
        if (lineKey(e.target.value) !== lineKey(edited.line)) forget(edited.line);
        edited = { i: edited.i, line: lineAt(+edited.i) };
      }, true);
      let text = null;   // les lignes avant une saisie en mode texte
      textarea.addEventListener('focus', () => { text = textarea.value.split('\n'); });
      textarea.addEventListener('change', () => {
        if (!text || !active()) return;
        const now = new Set(textarea.value.split('\n').map(lineKey));
        for (const line of text) if (!now.has(lineKey(line))) forget(line);
        text = textarea.value.split('\n');
      });

      // 1.4.5 : « Ma bibliothèque » se remplit toute seule : ses jeux ne comptent pas comme des doublons de tes roues.
      if (typeof findDups === 'function') {
        const find = findDups;
        findDups = function () {
          if (!exists()) return find.apply(this, arguments);
          commitCurrentWheel();
          if (currentWheel === state.name) return { exact: [], near: [], prefix: [], series: [], stats: '' };
          const all = wheelsDatabase;
          const rest = Object.create(null);
          for (const n of Object.keys(all)) if (n !== state.name) rest[n] = all[n];
          wheelsDatabase = rest;
          try { return find.apply(this, arguments); } finally { wheelsDatabase = all; }
        };
      }

      const openMenu = toggleWheelMenu;
      toggleWheelMenu = function () { const r = openMenu.apply(this, arguments); menuEntry(); return r; };
      const remove = deleteWheelKey;
      deleteWheelKey = async function () {
        const had = exists();
        const r = await remove.apply(this, arguments);
        if (had && !exists()) { state.off = true; save(); renderBar(); }   // supprimée exprès : elle ne revient pas toute seule
        return r;
      };
      const rename = treeRename;
      treeRename = async function () {
        const had = exists() ? new Set(Object.keys(wheelsDatabase)) : null;
        const r = await rename.apply(this, arguments);
        if (had && !exists()) {
          const fresh = Object.keys(wheelsDatabase).filter(n => !had.has(n));
          const last = state.name.split(' / ').pop();
          const mine = fresh.find(n => n.split(' / ').pop() === last) || (fresh.length === 1 ? fresh[0] : '');
          if (mine) { state.name = mine; save(); renderBar(); }
        }
        return r;
      };
    }

    function load() {
      return window.OmniRoue.ask('library').then(r => {
        if (!r || !r.ok || !Array.isArray(r.games)) return;
        games = r.games.filter(g => g && typeof g.name === 'string' && g.name.trim());
        apply();
      });
    }

    const init = () => { hooks(); load(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  return { key, safeName, lineKey, sync, start };
});
