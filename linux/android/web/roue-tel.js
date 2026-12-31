'use strict';
// Omni Android 0.0.5 (proposition choisie) : la roue sur téléphone.
// Au repos : la roue, deux puces (mes roues, façon de tirer), Soirée / Tourner / Choix. Tout le reste tient dans un seul
// tiroir (Choix, Soirée, Résultats, Réglages) dont la barre remplace le menu du bas de l'application.
// La page du PC n'est pas modifiée : ce fichier appelle ses fonctions et lit ses données.
(function () {
  const R = window.OmniRoue;
  if (!R || R.mode !== 'mobile' || document.documentElement.classList.contains('omni-booster-only')) return;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  function start() {
    const body = document.body;
    const phone = () => MOBQ.matches;
    const TABS = [['list', 'list', 'Choix'], ['night', 'moon', 'Soirée'], ['res', 'trophy', 'Résultats'], ['set', 'sliders', 'Réglages']];
    const MODE = {
      wheel: ['wheel', 'Roue', 'La roue a choisi'], cards: ['card', 'Cartes', 'Les cartes ont choisi'],
      die: ['dice', 'Dés', 'Résultat des dés'], coin: ['coin', 'Pile ou face', 'La pièce a donné']
    };
    const PALETTES = [['def', 'Défaut', ['#e53935', '#8e24aa', '#1e88e5']], ['neon', 'Néon', ['#ff00e5', '#00bfd8', '#52c200']],
      ['pastel', 'Pastel', ['#e57373', '#d4c34a', '#64b5f6']], ['retro', 'Rétro', ['#d62828', '#f77f00', '#2a9d8f']], ['mono', 'Mono', ['#9e9e9e', '#6c6c6c', '#3f3f3f']]];
    // tab : onglet du tiroir ouvert ('' = fermé) ; row : ligne dépliée ; card : le résultat à montrer
    const st = { tab: '', big: false, row: -1, text: false, card: null, wheel: currentWheel };

    const make = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
    const ringMark = '<i class="ot-ring" aria-hidden="true"></i>';
    const solo = () => S.mode === 'die' || S.mode === 'coin';
    const last = name => String(name || '').split(' / ').pop();
    const isField = el => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'checkbox'));
    const excluded = () => night.ex[currentWheel] || [];
    const btn = (act, content, cls, more) => '<button type="button" class="' + (cls || 'ot-btn') + '" data-act="' + act + '"' + (more || '') + '>' + content + '</button>';
    const mini = (act, icon, label) => btn(act, ic(icon), 'ot-mini', ' aria-label="' + label + '" title="' + label + '"');
    const topLine = (title, extra, count) => '<div class="ot-top"><h2>' + title + '</h2>' + (count == null ? '' : '<span class="ot-count">' + count + '</span>') + '<span class="ot-push"></span>' + (extra || '') + '</div>';
    const toggle = on => '<i class="ot-sw' + (on ? ' on' : '') + '" aria-hidden="true"></i>';
    const stepper = (value, less, more, name, frozen) => '<span class="ot-step">' + btn(less, '−', '', ' aria-label="' + name + ' : moins"' + (frozen ? ' disabled' : '')) + '<b>' + value + '</b>' + btn(more, '+', '', ' aria-label="' + name + ' : plus"' + (frozen ? ' disabled' : '')) + '</span>';

    addStyle();
    const head = make('header', 'ot-head', '<h1>Roue des choix</h1><span class="ot-badge">' + ic('moon') + 'Soirée</span>');
    const low = make('div', 'ot-low');
    const card = make('div', 'ot-card');
    card.setAttribute('role', 'status');
    card.hidden = true;
    const drawer = make('div', 'ot-drawer', '<div class="ot-grab" aria-hidden="true"><i></i></div><div class="ot-body"></div><div class="ot-foot"></div><nav class="ot-tabs" aria-label="Sections de la roue"></nav>');
    drawer.hidden = true;
    body.append(head, low, card, drawer);
    const part = sel => drawer.querySelector(sel);

    // ---------- les choix de la roue affichée ----------
    function rows() {
      const lines = rowLines();
      const at = new Map(rawIndex.map((raw, f) => [raw, f]));
      return lines.map((line, i) => {
        const s = splitLine(line), f = at.get(i), on = f !== undefined;
        return { i, text: s.text, w: s.w, name: parseOptions([line])[0].name, on, color: on ? colorFor(f, options.length) : colors[i % colors.length], pct: on ? shareText(f) : '' };
      });
    }
    function colorOfName(name) {
      const r = rows().find(x => x.name === name);
      return r ? r.color : '';
    }
    const dot = (color, cls) => '<i class="ot-pt' + (cls ? ' ' + cls : '') + '" style="background:' + esc(color || 'var(--accent)') + '"></i>';

    // ---------- l'écran au repos ----------
    function renderRest() {
      body.classList.toggle('om-night', !!S.anti && !solo());
      const mode = MODE[S.mode] || MODE.wheel;
      const night = !!S.anti && !solo();
      low.innerHTML = '<div class="ot-chips">'
        + btn('wheels', ringMark + '<b>' + esc(last(currentWheel)) + '</b>' + ic('chev-down'), 'ot-chip', ' aria-haspopup="dialog" aria-label="Mes roues : ' + esc(last(currentWheel)) + '"')
        + btn('modes', ic(mode[0]) + '<b>' + mode[1] + '</b>' + ic('chev-down'), 'ot-chip', ' aria-haspopup="dialog" aria-label="Comment tirer : ' + mode[1] + '"')
        + '</div><div class="ot-dock">'
        + btn('evening', '<span>' + ic('moon') + '</span><small>Soirée : ' + (night ? 'oui' : 'non') + '</small>', 'ot-side' + (night ? ' on' : ''), ' aria-pressed="' + night + '"' + (solo() ? ' aria-disabled="true"' : ''))
        + btn('spin', '<i class="halo"></i><span class="core">' + ic(mode[0]) + '<b>' + esc(spinLabel().split(' ')[0]) + '</b></span><i class="sat"></i>', 'ot-go', ' aria-label="' + esc(spinLabel()) + '"')
        + btn('choices', '<span>' + ic('more') + (solo() ? '' : '<em>' + options.length + '</em>') + '</span><small>Options</small>', 'ot-side', solo() ? ' aria-disabled="true"' : '')   // 1.4.15 (demandé) : « Options », trois points
        + '</div>'
        + btn('choices-any', '<i></i><small>Glisse vers le haut : choix, soirée, réglages</small>', 'ot-pull', ' aria-label="Ouvrir les choix, la soirée et les réglages"');
    }

    // ---------- le tiroir ----------
    function lineRow(r) {
      const note = r.on ? r.pct + ' %' : excluded().includes(r.name) ? 'pas ce soir' : 'masqué';
      return '<div class="ot-row" data-i="' + r.i + '"><span class="ot-under" aria-hidden="true">' + ic('trash') + '</span>'
        + btn('row', dot(r.color) + '<span>' + esc(r.name) + '</span><em>' + note + '</em>', 'ot-line' + (r.on ? '' : ' off'), ' aria-expanded="false"') + '</div>';
    }
    function openRow(r) {
      const out = excluded().includes(r.name);
      return '<div class="ot-open" data-i="' + r.i + '"><div class="ot-flex">' + dot(r.color)
        + '<input type="text" class="ot-name" value="' + esc(r.text) + '" aria-label="Nom du choix" autocomplete="off" enterkeyhint="done">' + mini('row', 'check', 'Replier') + '</div>'
        + '<div class="ot-flex ot-spread"><span class="ot-label">Chance<small>' + (!r.on ? (out ? 'pas ce soir' : 'masqué pour l\'instant') : r.w ? 'réglée à la main' : 'automatique') + '</small></span>' + stepper(r.on ? r.pct + ' %' : '—', 'less', 'plus', 'Chance', !r.on) + '</div>'
        + (r.w ? btn('auto', 'Remettre la chance automatique', 'ot-link') : '')
        + '<div class="ot-duo">' + btn('skip', ic('moon') + (out ? 'Remettre ce soir' : 'Pas ce soir')) + btn('drop', ic('trash') + 'Supprimer', 'ot-btn red') + '</div></div>';
    }

    const VIEW = {
      list() {
        const list = rows();
        const top = topLine('Choix', mini('undo', 'undo', 'Annuler') + mini('more', 'more', 'Autres actions'), options.length);
        if (st.text) return [top + '<textarea class="ot-text" spellcheck="false" aria-label="Un choix par ligne">' + esc(textarea.value) + '</textarea>' + btn('lines', ic('list') + 'Revenir à la liste'), ''];
        const html = list.length
          ? '<div class="ot-box">' + list.map(r => (r.i === st.row ? openRow(r) : lineRow(r))).join('') + '</div><p class="ot-tip">Glisse une ligne vers la gauche pour la supprimer</p>'
          : '<p class="ot-tip">Aucun choix pour l\'instant. Écris le premier en bas, ou prends un modèle.</p><div class="ot-starters">' + STARTERS.map((m, i) => btn('starter', esc(m.n), 'ot-btn', ' data-n="' + i + '"')).join('') + '</div>';
        return [top + html, '<form class="ot-add"><input type="text" placeholder="Ajouter un choix…" aria-label="Ajouter un choix" autocomplete="off" enterkeyhint="done"><button type="submit" aria-label="Ajouter">' + ic('plus') + '</button></form>'];
      },
      night() {
        if (solo()) return [topLine('Soirée') + '<p class="ot-tip">Les dés et la pièce ne dépendent pas de tes choix.</p>', ''];
        const on = !!S.anti, out = excluded(), count = night.counts[currentWheel] || NO_COUNT, seen = new Set();
        const chips = rows().filter(r => !seen.has(r.name) && seen.add(r.name)).map(r => {
          const off = out.includes(r.name);
          return btn('ex', dot(r.color, 'sm') + '<span>' + esc(r.name) + '</span>' + (count[r.name] ? '<em>×' + count[r.name] + '</em>' : '') + ic(off ? 'x' : 'check'),
            'ot-pick' + (off ? ' out' : ''), ' data-name="' + esc(r.name) + '" aria-pressed="' + !off + '"');
        }).join('');
        const html = topLine('Soirée', mini('restore', 'undo', 'Remettre le dernier retiré'))
          + btn('evening', '<span class="ot-moon">' + ic('moon') + '</span><span class="ot-label"><b>Mode Soirée ' + (on ? 'activé' : 'désactivé') + '</b><small>Ce qui est déjà sorti revient moins souvent</small></span>' + toggle(on),
            'ot-mode' + (on ? ' on' : ''), ' role="switch" aria-checked="' + on + '"')
          + (chips ? '<p class="ot-sub">Ce soir : touche un choix pour le retirer ou le remettre</p><div class="ot-grid">' + chips + '</div>' : '')
          + '<div class="ot-box ot-flex ot-spread ot-pad"><span class="ot-label">Minuteur<small>minutes, après un tirage</small></span>' + stepper(S.timer || 0, 'tless', 'tplus', 'Minuteur') + '</div>';
        return [html, btn('newnight', ic('moon') + 'Nouvelle soirée', 'ot-btn full')];
      },
      res() {
        const top = topLine('Résultats', mini('copy', 'copy', 'Copier les derniers tirages') + mini('wipe', 'trash', 'Effacer l\'historique'));
        if (!hist.length) return [top + '<p class="ot-tip">Aucun tirage pour l\'instant.</p>', ''];
        const recent = hist.slice(0, 15).map(e => '<div class="ot-line flat">' + dot(colorOfName(e.r[0])) + '<span>' + esc(e.r.join(' • '))
          + (e.w !== currentWheel || e.k !== 'win' ? '<small>' + esc([e.k === 'out' ? 'éliminé' : e.k === 'champ' ? 'grand gagnant' : '', e.w !== currentWheel ? last(e.w) : ''].filter(Boolean).join(' · ')) + '</small>' : '')
          + '</span><em class="ago">' + ago(e.t) + '</em></div>').join('');
        const wheel = S.mode === 'die' ? 'Dés' : S.mode === 'coin' ? 'Pièce' : currentWheel;
        const n = Object.create(null);
        for (const e of hist) if (e.w === wheel && e.k !== 'out') for (const r of e.r) n[r] = (n[r] || 0) + 1;
        const names = solo() ? Object.keys(n) : [...new Set(rows().map(r => r.name))];
        const won = names.filter(x => n[x]).sort((a, b) => n[b] - n[a]);
        const never = names.filter(x => !n[x]);
        const max = won.length ? n[won[0]] : 1;
        const bars = won.slice(0, 8).map(x => '<div class="ot-bar"><span>' + esc(x) + '</span><i><i style="width:' + Math.round(100 * n[x] / max) + '%;background:' + esc(colorOfName(x) || 'var(--accent)') + '"></i></i><b>' + n[x] + '×</b></div>').join('');
        const missing = never.length ? '<small class="ot-never">Jamais sortis : ' + esc(never.slice(0, 12).join(', ')) + (never.length > 12 ? ' et ' + (never.length - 12) + ' autres' : '') + '</small>' : '';
        return [top + '<p class="ot-sub">Derniers tirages</p><div class="ot-box">' + recent + '</div>'
          + (bars || missing ? '<p class="ot-sub">Les plus sortis</p><div class="ot-box ot-pad ot-bars">' + (bars || '') + missing + '</div>' : ''), ''];
      },
      set() {
        const value = id => { const s = $(id); return s && s.selectedOptions[0] ? s.selectedOptions[0].textContent : ''; };
        const go = (act, label, v) => btn(act, '<span>' + label + '</span>' + (v ? '<em>' + esc(v) + '</em>' : '') + ic('chev-right'), 'ot-line');
        const sw = (act, label, on) => btn(act, '<span>' + label + '</span>' + toggle(on), 'ot-line', ' role="switch" aria-checked="' + !!on + '"');
        const palettes = solo() ? '' : '<div class="ot-pals">' + PALETTES.map(([id, name, c]) => btn('palette', '<span>' + c.map(x => '<i style="background:' + x + '"></i>').join('') + '</span><small>' + name + '</small>',
          'ot-pal' + (S.palette === id ? ' on' : ''), ' data-id="' + id + '" aria-pressed="' + (S.palette === id) + '"')).join('') + '</div>';
        const list = (S.mode === 'wheel' ? go('skin', 'Style de la roue', value('skin').replace(/ :.*$/, '')) : '')
          + (solo() ? '' : sw('elim', 'Retirer le gagnant', S.elim))
          + sw('sound', 'Sons', S.sound)
          + (solo() ? '' : '<div class="ot-line"><span>Gagnants à tirer</span>' + stepper(S.nb, 'nless', 'nplus', 'Gagnants') + '</div>')
          + go('style', 'Couleurs, thème, animations') + go('rules', 'Règles : tournoi, aiguilles') + go('view', 'Plein écran') + go('help', 'Aide') + go('all', 'Tous les réglages');
        return [topLine('Réglages', mini('findset', 'search', 'Chercher un réglage')) + palettes + '<div class="ot-box">' + list + '</div>', ''];
      }
    };
    function ago(t) {
      const m = Math.floor((Date.now() - t) / 60000);
      if (m < 1) return 'à l\'instant';
      if (m < 60) return 'il y a ' + m + ' min';
      if (m < 1440) return 'il y a ' + Math.floor(m / 60) + ' h';
      return new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
    }

    function renderDrawer(reset) {
      if (!st.tab) return;
      const box = part('.ot-body'), foot = part('.ot-foot');
      const keep = reset ? 0 : box.scrollTop;
      const [html, bottom] = VIEW[st.tab]();
      const writing = document.activeElement;
      // on n'arrache pas le champ où l'on est en train d'écrire
      if (!reset && isField(writing) && box.contains(writing)) refreshTyping();
      else { box.innerHTML = html; box.scrollTop = keep; }
      if (reset || !(isField(writing) && foot.contains(writing))) foot.innerHTML = bottom;
      part('.ot-tabs').innerHTML = TABS.map(([id, icon, label]) => btn('tab', '<span>' + ic(icon) + '</span><small>' + label + '</small>', 'ot-tab' + (id === st.tab ? ' on' : ''),
        ' data-tab="' + id + '" aria-current="' + (id === st.tab ? 'page' : 'false') + '"' + (solo() && (id === 'list' || id === 'night') ? ' aria-disabled="true"' : ''))).join('')
        + btn('close', '<span>' + ic('chev-down') + '</span><small>Fermer</small>', 'ot-tab shut');
    }
    function refreshTyping() {
      const count = part('.ot-count');
      if (count) count.textContent = options.length;
      const list = rows();
      for (const el of drawer.querySelectorAll('.ot-row, .ot-open')) {
        const r = list[+el.dataset.i];
        const em = el.querySelector('.ot-line em'), b = el.querySelector('.ot-step b');
        if (r && em && r.on) em.textContent = r.pct + ' %';
        if (r && b) b.textContent = r.on ? r.pct + ' %' : '—';
      }
    }

    // la barre du tiroir remplace le menu du bas de l'application
    function tellApp(open) {
      if (window.parent !== window) window.parent.postMessage({ omniRoue: 1, t: 'drawer', open }, '*');
    }
    function openDrawer(tab) {
      if (!phone()) return;
      if (isSpinning) return toast('Attends la fin du tirage.');
      if (solo() && (tab === 'list' || tab === 'night')) tab = 'set';
      const changed = st.tab !== tab;
      hideCard();
      st.tab = tab;
      if (changed) { st.row = -1; st.big = false; st.text = false; }
      body.classList.add('om-open');
      drawer.hidden = false;
      tellApp(true);
      renderDrawer(changed);
      size();
    }
    function closeDrawer() {
      if (!st.tab) return;
      if (drawer.contains(document.activeElement)) document.activeElement.blur();
      st.tab = '';
      st.row = -1;
      st.big = false;
      st.text = false;
      body.classList.remove('om-open', 'om-tall');
      drawer.hidden = true;
      drawer.style.height = '';
      tellApp(false);
      renderRest();
      size();
    }

    // ---------- tout est à sa place : hauteur du tiroir, taille de la roue ----------
    let lastWheel = 0;
    function size() {
      if (!phone()) return;
      const h = window.innerHeight, w = window.innerWidth;
      const land = w > h && h < 520;
      body.classList.toggle('om-land', land);
      const top = st.tab ? (body.classList.contains('om-night') && !land ? 40 : 6) : head.offsetHeight;
      let bottom = 0;
      if (st.tab) {
        const share = st.big ? .95 : st.tab === 'list' ? (st.row >= 0 || st.text ? .76 : .64) : st.tab === 'night' ? .77 : st.tab === 'res' ? .7 : .6;
        const writing = isField(document.activeElement) && drawer.contains(document.activeElement) && h < 560;   // le clavier est ouvert
        const height = land || writing ? h : Math.round(h * Math.min(.95, share + (h < 620 ? .08 : h < 700 ? .04 : 0)));
        drawer.style.height = height + 'px';
        body.classList.toggle('om-tall', !land && height > h * .86);
        if (!land) bottom = height;
      } else if (!land) bottom = Math.max(low.offsetHeight, card.hidden ? 0 : card.offsetHeight + 8);
      body.style.setProperty('--ot-top', top + 'px');
      body.style.setProperty('--ot-bottom', bottom + 'px');
      let used = 0;
      for (const el of [$('lastRolls'), $('timer')]) if (el && !el.hidden) used += el.offsetHeight + 8;
      const width = land ? Math.round(w * .45) : w;
      const wheel = Math.floor(Math.max(90, Math.min(width - 20, h - top - bottom - used - 14, 560)));
      if (wheel === lastWheel) return;
      lastWheel = wheel;
      body.style.setProperty('--wheel', wheel + 'px');
      if (S.mode !== 'wheel' && !isSpinning && idleOn) showIdle();   // l'animation en attente suit la nouvelle taille
    }

    // ---------- le résultat ----------
    function showCard() {
      setTimeout(() => {   // le temps que le bouton « roue enchaînée » soit prêt
        const c = st.card;
        if (!c || st.tab || isSpinning || !phone()) return;
        const names = c.text.split(' • ');
        const list = c.mode === 'wheel' || c.mode === 'cards' ? rows().map(r => r.name) : [];
        const canSkip = !S.elim && names.every(n => list.includes(n));
        const color = c.color || colorOfName(names[0]);
        const link = $('linkBtn');
        card.innerHTML = '<div class="ot-card-top"><small>' + (c.champ ? 'Le grand gagnant' : MODE[c.mode][2]) + '</small>' + mini('share', 'share', 'Partager le résultat') + '</div>'
          + '<div class="ot-win">' + dot(color, 'big') + '<b>' + esc(c.text) + '</b></div>'
          + (link && !link.hidden ? btn('link', link.innerHTML) : '')
          + btn('spin', ic('refresh') + 'Relancer', 'ot-btn full big')
          + '<div class="ot-duo">' + (canSkip ? btn('skipwin', ic('moon') + 'Pas ce soir') : '') + btn('ok', ic('check') + 'C\'est parti') + '</div>';
        card.hidden = false;
        body.classList.add('om-card');
        size();
      }, 0);
    }
    function hideCard() {
      st.card = null;
      if (card.hidden) return;
      card.hidden = true;
      body.classList.remove('om-card');
      size();
    }
    function setExcluded(names, out) {
      const list = excluded().filter(x => !names.includes(x));
      night.ex[currentWheel] = out ? list.concat(names) : list;
      saveNight();
      updateWheel();
      renderNight();
    }

    // ---------- modifier la liste ----------
    function setLine(i, text, weight) {
      const lines = rowLines();
      if (i < 0 || i >= lines.length) return;
      lines[i] = joinLine(text, weight);
      setLines(lines);
    }
    function removeChoice(i) {
      if (isSpinning) return;
      const r = rows()[i];
      if (!r) return;
      const lines = rowLines();
      lines.splice(i, 1);
      setLines(lines);
      st.row = -1;
      rowsChanged();
      toast('« ' + r.name + ' » supprimé. La flèche en haut l\'annule.');
    }
    function chance(i, step) {
      const r = rows()[i];
      if (!r || isSpinning) return;
      const now = r.on ? Math.round(+r.pct) : Math.round(r.w) || 10;
      setLine(i, r.text, Math.max(1, Math.min(99, now + step)));
      rowsChanged();
    }
    const change = (id, value) => {
      const el = $(id);
      if (el.type === 'checkbox') el.checked = value;
      else el.value = value;
      onSettingsChange();
      later();
    };

    // ---------- les petits panneaux ----------
    function panel(title, html) {
      const box = make('div', 'ot-panel', html);
      const sheet = window.omniSheet(title, [box]);
      box.addEventListener('click', e => {
        const b = e.target.closest('[data-do]');
        if (!b) return;
        sheet.close();
        DO[b.dataset.do](b);
      });
    }
    const action = (name, content, cls, more) => '<button type="button" class="' + (cls || 'ot-btn') + '" data-do="' + name + '"' + (more || '') + '>' + content + '</button>';
    const tile = (name, icon, label) => action(name, ic(icon) + '<span>' + label + '</span>', 'ot-tile');
    const DO = {
      mode: b => { setDrawMode(b.dataset.id); later(); },
      wheel: b => { gotoWheel(b.dataset.name); later(); },
      newwheel: () => addNewWheel(),
      tree: () => openTree(),
      share: () => openShare(),
      delwheel: () => deleteWheel(),
      // 2.1.1 (demandé) : une corbeille à côté de chaque roue ; la liste revient après.
      delkey: async b => { if (isSpinning) return; await deleteWheelKey(b.dataset.name); later(); wheelsPanel(); },
      textmode: () => { st.text = !st.text; st.row = -1; renderDrawer(true); size(); },
      shuffle: () => sortList('rnd'),
      az: () => sortList('az'),
      za: () => sortList('za'),
      dups: () => dupReport(),
      weights: () => resetWeights(),
      reset: () => resetWheel(),
      link: () => relier(folderOf(currentWheel || '')),
      find: () => { showTab('list'); setTimeout(() => $('searchBox').focus(), 60); },
      files: () => panel('Enregistrer, importer', '<div class="ot-col">' + action('save', ic('save') + 'Sauvegarde dans l\'appli') + action('saveas', ic('file') + 'Enregistrer sous…')
        + action('import', ic('upload') + 'Importer des fichiers…') + action('export', ic('download') + 'Exporter la liste…') + '</div>'),
      save: () => saveNow(),
      saveas: () => openSaveDlg(),
      import: () => $('fileIn').click(),
      export: () => openExport(),
      night: () => newNightScope('wheel'),
      nights: () => newNightScope('all'),
      nothing: () => {}
    };
    function wheelsPanel() {
      const names = wheelNames();
      const list = names.map(n => {
        const on = n === currentWheel;
        const count = n === currentWheel ? rowLines().length : (wheelsDatabase[n] || []).filter(x => x.trim()).length;
        return '<div class="ot-wheelline">' + action('wheel', (on ? ringMark : '<i class="ot-ring off"></i>') + '<span>' + esc(n.split(' / ').join(' › ')) + '</span><em>' + count + ' choix</em>', 'ot-wheelrow' + (on ? ' on' : ''), ' data-name="' + esc(n) + '"')
          + action('delkey', ic('trash'), 'ot-mini ot-trash', ' data-name="' + esc(n) + '" aria-label="Supprimer « ' + esc(n) + ' »" title="Supprimer"') + '</div>';
      }).join('');
      panel('Mes roues', '<div class="ot-col tight">' + list + '</div><div class="ot-trio">' + action('newwheel', ic('plus') + 'Nouvelle', 'ot-btn main') + action('tree', ic('folder') + 'Dossiers') + action('share', ic('share') + 'Partager') + '</div>');
    }
    function modesPanel() {
      panel('Comment tirer ?', '<div class="ot-modes">' + Object.keys(MODE).map(id => action('mode', ic(MODE[id][0]) + '<span>' + MODE[id][1] + '</span>', 'ot-modetile' + (S.mode === id ? ' on' : ''), ' data-id="' + id + '" aria-pressed="' + (S.mode === id) + '"')).join('') + '</div>');
    }
    function actionsPanel() {
      const folder = folderOf(currentWheel || ''), info = folder ? linkInfo(folder) : null;
      const links = info && info.m === currentWheel && (info.missing.length || info.orphans.length);
      panel('Liste', '<div class="ot-tiles">' + tile('textmode', st.text ? 'list' : 'text', st.text ? 'Mode liste' : 'Mode texte') + tile('shuffle', 'shuffle', 'Mélanger') + tile('az', 'sort', 'Trier A → Z') + tile('za', 'sort', 'Trier Z → A')
        + tile('dups', 'copy', 'Chercher les doublons') + tile('weights', 'scale', 'Poids par défaut') + tile('reset', 'reset', 'Réinitialiser la roue') + tile('files', 'file', 'Enregistrer, importer…')
        + tile('find', 'search', 'Chercher, étiquettes') + (links ? tile('link', 'link', 'Relier les thèmes') : '') + '</div>');
    }

    // ---------- les boutons ----------
    const lineOf = b => +b.closest('[data-i]').dataset.i;
    const ACT = {
      wheels: () => wheelsPanel(),
      modes: () => modesPanel(),
      evening: () => { toggleSoiree(); later(); },
      spin: () => { hideCard(); spin(); },
      choices: () => openDrawer('list'),
      'choices-any': () => openDrawer('list'),
      tab: b => openDrawer(b.dataset.tab),
      close: () => closeDrawer(),
      // Choix
      undo: () => { st.row = -1; undo(); later(); },
      more: () => actionsPanel(),
      lines: () => { st.text = false; renderDrawer(true); size(); },
      row: b => { const i = lineOf(b); st.row = st.row === i ? -1 : i; renderDrawer(false); size(); },
      less: b => chance(lineOf(b), -5),
      plus: b => chance(lineOf(b), 5),
      auto: b => { const r = rows()[lineOf(b)]; setLine(r.i, r.text, 0); rowsChanged(); },
      skip: b => { const r = rows()[lineOf(b)]; setExcluded([r.name], !excluded().includes(r.name)); },
      drop: b => removeChoice(lineOf(b)),
      starter: b => useStarter(+b.dataset.n),
      // Soirée
      ex: b => { if (!isSpinning) setExcluded([b.dataset.name], !excluded().includes(b.dataset.name)); },
      restore: () => { undoRemove(); later(); },
      tless: () => change('optTimer', Math.max(0, (+S.timer || 0) - 1)),
      tplus: () => change('optTimer', Math.min(600, (+S.timer || 0) + 1)),
      newnight: () => panel('Nouvelle soirée ?', '<p class="ot-note">Les compteurs et les exclusions repartent de zéro.</p><div class="ot-col">' + action('night', 'Cette roue', 'ot-btn main') + action('nights', 'Toutes les roues') + '</div>'),
      // Résultats
      copy: () => { copyHistory(document.createElement('button')); toast('Derniers tirages copiés.'); },
      wipe: async () => { await clearHistory(); later(); },
      // Réglages
      palette: b => change('palette', b.dataset.id),
      skin: () => window.omniPick($('skin'), 'Style de la roue'),
      elim: () => change('optElim', !S.elim),
      sound: () => change('optSound', !S.sound),
      nless: () => change('optNb', Math.max(1, (+S.nb || 1) - 1)),
      nplus: () => change('optNb', Math.min(20, (+S.nb || 1) + 1)),
      style: b => openCtl('popStyle', b),
      rules: b => openCtl('popRules', b),
      view: () => { closeDrawer(); toggleFocus('proj'); },
      help: () => openHelp(),
      all: () => showTab('settings'),
      findset: () => { showTab('settings'); setTimeout(() => $('setSearch').focus(), 60); },
      // Résultat
      share: () => openShare(),
      link: () => { hideCard(); $('linkBtn').click(); },
      ok: () => hideCard(),
      skipwin: () => {
        const names = st.card ? st.card.text.split(' • ') : [];
        hideCard();
        if (!names.length) return;
        setExcluded(names, true);
        toast(names.join(', ') + ' : pas ce soir.');
      }
    };
    let swiped = 0;   // un glissement n'est pas un toucher
    for (const zone of [low, card, drawer]) zone.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b || !zone.contains(b) || Date.now() - swiped < 350) return;
      if (b.getAttribute('aria-disabled') === 'true') return;
      ACT[b.dataset.act](b);
    });

    // écrire
    drawer.addEventListener('submit', e => {
      e.preventDefault();
      const input = e.target.querySelector('input');
      const value = input.value.trim();
      if (!value || isSpinning) return;
      const lines = rowLines();
      lines.push(value);
      setLines(lines);
      st.row = -1;
      rowsChanged();
      autoLinkNew(value);
      input.value = '';
      input.focus();
      renderDrawer(false);
      const box = part('.ot-body');
      box.scrollTop = box.scrollHeight;
    });
    drawer.addEventListener('input', e => {
      if (isSpinning) return;
      if (e.target.classList.contains('ot-text')) { textarea.value = e.target.value; onListInput(); }
      if (e.target.classList.contains('ot-name')) {
        const i = lineOf(e.target), r = rows()[i];
        if (!r || !e.target.value.trim()) return;
        setLine(i, e.target.value, r.w);
        onListInput();
      }
    });
    drawer.addEventListener('change', e => {
      if (e.target.classList.contains('ot-name') && !e.target.value.trim()) removeChoice(lineOf(e.target));
    });
    drawer.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.classList.contains('ot-name')) e.target.blur();
    });
    drawer.addEventListener('focusin', e => { if (isField(e.target)) size(); });
    drawer.addEventListener('focusout', e => { if (isField(e.target)) setTimeout(() => { renderDrawer(false); size(); }, 120); });

    // ---------- glisser ----------
    let from = null;
    const point = e => ({ x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY });
    function begin(e) {
      if (e.touches.length !== 1) { from = null; return; }
      const t = e.target;
      const box = part('.ot-body');
      from = Object.assign(point(e), {
        line: t.closest('.ot-line') && t.closest('.ot-row'),
        grab: !!t.closest('.ot-grab, .ot-top'),
        atTop: !box.contains(t) || box.scrollTop <= 0,
        field: isField(t),
        low: low.contains(t)
      });
    }
    function move(e) {
      if (!from || !from.line) return;
      const p = point(e), dx = p.x - from.x, dy = p.y - from.y;
      if (!from.axis && Math.abs(dx) + Math.abs(dy) > 10) from.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (from.axis !== 'x') return;
      from.line.querySelector('.ot-line').style.transform = 'translateX(' + Math.min(0, dx) + 'px)';
    }
    function end(e) {
      const f = from;
      from = null;
      if (!f) return;
      const p = point(e), dx = p.x - f.x, dy = p.y - f.y;
      const up = dy < -45 && Math.abs(dy) > Math.abs(dx) * 1.2;
      const down = dy > 60 && Math.abs(dy) > Math.abs(dx) * 1.2;
      const side = Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5;
      if (f.line) {
        const line = f.line.querySelector('.ot-line');
        line.style.transform = '';
        if (Math.abs(dx) > 12) swiped = Date.now();
        if (f.axis === 'x') {
          if (dx < -90) removeChoice(+f.line.dataset.i);
          return;
        }
      }
      if (f.low) {
        if (up) { swiped = Date.now(); openDrawer('list'); }
        return;
      }
      if (!st.tab || f.field) return;
      if (down && (f.grab || f.atTop)) {
        swiped = Date.now();
        if (st.big) { st.big = false; size(); } else closeDrawer();
      } else if (up && f.grab) {
        swiped = Date.now();
        st.big = true;
        size();
      } else if (side) {
        swiped = Date.now();
        const order = TABS.map(t => t[0]).filter(id => !(solo() && (id === 'list' || id === 'night')));
        const next = order[order.indexOf(st.tab) + (dx < 0 ? 1 : -1)];
        if (next) openDrawer(next);
      }
    }
    for (const zone of [low, drawer]) {
      zone.addEventListener('touchstart', begin, { passive: true });
      zone.addEventListener('touchmove', move, { passive: true });
      zone.addEventListener('touchend', end, { passive: true });
      zone.addEventListener('touchcancel', () => { if (from && from.line) from.line.querySelector('.ot-line').style.transform = ''; from = null; }, { passive: true });
    }

    // ---------- « Tous les réglages », l'aide et la recherche : les pages de la roue du PC, en plein écran ----------
    const fullOpen = () => body.classList.contains('om-full');
    function openFull(tab) {
      hideCard();
      body.classList.add('om-full', 'sheet-open');
      setTabOnly(tab);
      tellApp(true);
    }
    function closeFull() {
      body.classList.remove('om-full', 'sheet-open');
      tellApp(!!st.tab);
      later();
    }

    // ---------- suivre ce que fait la roue ----------
    let timer = 0;
    function later() {
      clearTimeout(timer);
      timer = setTimeout(refresh, 0);
    }
    function refresh() {
      if (!phone()) return;
      if (currentWheel !== st.wheel) { st.wheel = currentWheel; st.row = -1; hideCard(); }
      if (solo() && (st.tab === 'list' || st.tab === 'night')) st.tab = 'set';
      renderRest();
      renderDrawer(false);
      size();
    }
    const then = fn => function () { const r = fn.apply(this, arguments); later(); return r; };
    updateWheel = then(updateWheel);
    renderModeBar = then(renderModeBar);
    renderHistory = then(renderHistory);
    const show = showTab;
    showTab = function (tab) {
      if (!phone()) return show.apply(this, arguments);
      openFull(tab);
    };
    const shut = closeSheet;
    closeSheet = function () {
      shut.apply(this, arguments);
      if (fullOpen()) closeFull();
    };
    $('sheetClose').addEventListener('click', () => { if (fullOpen()) closeFull(); });
    const spinning = setSpinning;
    setSpinning = function (on) {
      const was = isSpinning;
      spinning.apply(this, arguments);
      body.classList.toggle('om-spin', !!on);
      if (on && !was) hideCard();
      if (!on) { if (st.card) showCard(); later(); }
    };
    const announced = announce;
    announce = function (text, spoken, kind, color) {
      announced.apply(this, arguments);
      if (!phone() || kind === 'cross-out' || kind === 'timer') return;
      st.card = { text: String(text), color: color || '', mode: S.mode, champ: kind === 'trophy' };
      if (!isSpinning) showCard();
    };

    // Le bouton « retour » d'Android : fenêtres d'abord, puis la page ouverte, la ligne dépliée, le tiroir, le résultat.
    const back = backClose;
    backClose = function () {
      const busy = document.querySelector('dialog[open]') || ctlOpen || !$('popMenu').hidden || !$('wheelMenu').hidden;
      if (phone() && !busy) {
        if (fullOpen()) {
          const settings = $('tab-settings');
          if (settings.dataset.view && settings.classList.contains('active')) return back.apply(this, arguments);
          closeFull();
          return true;
        }
        if (st.tab) {
          if (st.row >= 0 || st.text) { st.row = -1; st.text = false; renderDrawer(true); size(); }
          else closeDrawer();
          return true;
        }
        if (!card.hidden) { hideCard(); return true; }
      }
      return back.apply(this, arguments);
    };

    function arrange() {
      body.classList.toggle('om-tel', phone());
      lastWheel = 0;
      if (phone()) {
        refresh();
      } else {
        closeDrawer();
        hideCard();
        if (fullOpen()) closeFull();
        body.style.removeProperty('--wheel');
        tellApp(false);
      }
    }
    window.addEventListener('resize', () => { if (phone()) size(); });
    MOBQ.addEventListener('change', arrange);
    arrange();
    for (const el of [$('lastRolls'), $('timer')]) new MutationObserver(() => size()).observe(el, { attributes: true, attributeFilter: ['hidden'] });
    reword();

    // L'aide et la visite guidée parlaient d'onglets : elles parlent maintenant des boutons du téléphone.
    function reword() {
      if (!phone()) return;
      // les réglages parlaient des puces « Style » et « Règles » : sur le téléphone, ce sont des lignes du tiroir
      const walk = document.createTreeWalker($('tab-settings'), NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const text = n.data.replace('puce « Style » sous la roue', 'dans le tiroir Réglages, « Couleurs, thème, animations »').replace('puce « Règles » sous la roue', 'dans le tiroir Réglages, « Règles »');
        if (text !== n.data) n.data = text;
      }
      const help = $('tab-help').querySelector('.helpbody');
      if (help && !help.querySelector('.ot-help')) {
        help.prepend(make('div', 'ot-help', '<b>Sur ton téléphone</b><ul><li><b>Tourner</b> au milieu, ou lance la roue avec le doigt.</li><li>Le rond <b>Soirée</b> l\'allume ou l\'éteint en un toucher.</li>'
          + '<li>Glisse vers le haut (ou touche <b>Choix</b>) : choix, soirée, résultats, réglages. Glisse vers le bas pour fermer.</li><li>Dans la liste, glisse une ligne vers la gauche pour la supprimer.</li>'
          + '<li>Les deux puces sous la roue : <b>mes roues</b> et la <b>façon de tirer</b>.</li></ul><p>La suite décrit la roue du PC : certains boutons sont rangés autrement ici.</p>'));
      }
      if (typeof TOUR !== 'undefined') {
        TOUR[0].x = 'Touche « Choix » (ou glisse vers le haut), puis « Ajouter un choix… ». Pour essayer tout de suite, prends un modèle quand la liste est vide.';
        TOUR[1].x = 'Touche « Tourner ». Le résultat s\'affiche en bas, et les derniers tirages restent dans « Résultats ».';
      }
    }

    function addStyle() {
      const style = make('style');
      style.textContent = `
.ot-head, .ot-low, .ot-card, .ot-drawer, .ot-help { display: none; }
body.om-tel { padding: 0; margin: 0; min-height: 0; height: 100%; overflow: hidden; }
body.om-tel.sheet-open { padding: 0; }
body.om-tel .topbar, body.om-tel .chiprow, body.om-tel .modebar, body.om-tel .btn-spin, body.om-tel .actions, body.om-tel .result, body.om-tel .hint, body.om-tel .rail { display: none !important; }
body.om-tel main.layout { position: fixed; left: 0; right: 0; top: var(--ot-top, 64px); bottom: var(--ot-bottom, 260px); display: flex; flex-direction: column; align-items: center; justify-content: center; width: auto; max-width: none; min-height: 0; margin: 0; padding: 0; gap: 0; }
body.om-tel .center { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; min-height: 0; }
body.om-tel .stage { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: none; width: 100%; margin: 0; padding: 0; }
body.om-tel .toast { top: 8px; bottom: auto; }
body.om-tel.om-card .winner, body.om-tel .omni-night { display: none !important; }
body.om-tel.om-tall .center { visibility: hidden; }
body.om-tel #panel { display: none; }
body.om-tel.om-full #panel { display: flex; position: fixed; top: 0; right: 0; bottom: 0; left: 0; width: 100%; height: 100% !important; max-height: none !important; margin: 0; border: 0; border-radius: 0; z-index: 70; }
body.om-tel.om-full main.layout { top: 0; bottom: 0; right: 0; z-index: 75; }
body.om-tel.om-full .center { visibility: hidden; }
body.om-tel.om-full .ot-head, body.om-tel.om-full .ot-low, body.om-tel.om-full .ot-card { display: none !important; }
body.om-tel.om-full #panel > #tabs, body.om-tel.om-full #sheetBig { display: none; }
body.focus .ot-head, body.focus .ot-low, body.focus .ot-card { display: none !important; }
body.om-tel.focus main.layout { top: 0; bottom: 0; }

body.om-tel .ot-head, body.om-tel .ot-low, body.om-tel .ot-card, body.om-tel .ot-drawer { font-family: Inter, system-ui, sans-serif; color: var(--text); -webkit-user-select: none; user-select: none; box-sizing: border-box; }
.ot-head *, .ot-low *, .ot-card *, .ot-drawer *, .ot-panel * { box-sizing: border-box; }
.ot-head button, .ot-low button, .ot-card button, .ot-drawer button, .ot-panel button { font-family: Inter, system-ui, sans-serif; color: inherit; cursor: pointer; margin: 0; letter-spacing: 0; text-transform: none; -webkit-tap-highlight-color: transparent; }

body.om-tel .ot-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; position: fixed; left: 0; right: 0; top: 0; height: 64px; padding: 0 16px; z-index: 40; pointer-events: none; }
.ot-head h1 { margin: 0; padding: 0; font: 700 26px/32px Outfit, Inter, sans-serif; text-align: left; white-space: nowrap; }
.ot-badge { display: none; align-items: center; gap: 5px; height: 28px; padding: 0 11px; border-radius: 14px; background: #2b2352; border: 1px solid var(--accent); color: #e4dbff; font-size: 12px; font-weight: 700; }
.ot-badge .ic { width: 14px; height: 14px; }
body.om-night .ot-badge { display: inline-flex; }
body.om-tel.om-open .ot-head { height: 38px; padding: 0 12px; justify-content: flex-start; }
body.om-open .ot-head h1 { display: none; }
body.om-tall .ot-head { display: none !important; }

body.om-tel .ot-low { display: flex; flex-direction: column; align-items: center; gap: 14px; position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; padding: 6px 12px calc(var(--sab) + 6px); touch-action: none; }
body.om-tel.om-open .ot-low { display: none; }
body.om-tel.om-card .ot-low { visibility: hidden; }
.ot-chips { display: flex; justify-content: center; gap: 8px; max-width: 100%; }
.ot-chip { display: flex; align-items: center; gap: 7px; height: 44px; min-width: 0; padding: 0 12px; border-radius: 22px; background: var(--panel2); border: 1px solid var(--line2); font-size: 14px; font-weight: 700; }
.ot-chip b { max-width: 40vw; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ot-chip .ic { width: 17px; height: 17px; flex: none; }
.ot-ring { display: block; flex: none; width: 17px; height: 17px; border-radius: 50%; border: 3px solid #00f0ff; border-right-color: #3b82f6; border-bottom-color: #8b5cf6; position: relative; }
.ot-ring::after { content: ""; position: absolute; right: -2px; top: -2px; width: 5px; height: 5px; border-radius: 50%; background: #fff; }
.ot-ring.off { border: 2px solid #77759a; }
.ot-ring.off::after { display: none; }
.ot-dock { display: flex; align-items: center; justify-content: space-between; width: 100%; max-width: 420px; padding: 0 6px; }
.ot-side { display: flex; flex-direction: column; align-items: center; gap: 6px; width: 80px; padding: 0; border: 0; background: transparent; font-size: 12px; font-weight: 700; }
.ot-side > span { position: relative; display: flex; align-items: center; justify-content: center; width: 64px; height: 64px; border-radius: 50%; background: var(--panel2); border: 1px solid var(--line2); }
.ot-side > span .ic { width: 26px; height: 26px; }
.ot-side small { font-size: 12px; white-space: nowrap; }
.ot-side.on > span { background: var(--accent); border-color: var(--accent); color: #14101f; box-shadow: 0 0 24px #a78bfa77; }
.ot-side[aria-disabled="true"] { opacity: .35; }
.ot-side em { position: absolute; right: -3px; top: -3px; min-width: 22px; height: 22px; padding: 0 5px; border-radius: 11px; background: var(--accent); color: #14101f; font-style: normal; font-size: 12px; font-weight: 700; line-height: 22px; text-align: center; }
.ot-go { position: relative; flex: none; width: 132px; height: 132px; padding: 0; border: 0; border-radius: 50%; background: transparent; }
.ot-go .halo { position: absolute; top: 0; right: 0; bottom: 0; left: 0; border-radius: 50%; background: conic-gradient(from 210deg, #00f0ff, #a78bfa, #ff3d9a, #a78bfa, #00f0ff); box-shadow: 0 0 34px #a78bfa66; }
.ot-go .core { position: absolute; top: 6px; right: 6px; bottom: 6px; left: 6px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; border-radius: 50%; background: var(--accent); border: 5px solid var(--bg); color: #14101f; }
.ot-go .core .ic { width: 34px; height: 34px; }
.ot-go .core b { font: 700 17px/20px Outfit, Inter, sans-serif; }
.ot-go .sat { position: absolute; right: 9%; top: 13%; width: 13px; height: 13px; border-radius: 50%; background: #fff; box-shadow: 0 0 12px 3px #00f0ffaa; }
.ot-go:active .core { transform: scale(.95); }
.ot-go:disabled { opacity: .65; }
body.om-spin .ot-go .halo { animation: ot-turn 1.1s linear infinite; }
.ot-pull { display: flex; flex-direction: column; align-items: center; gap: 8px; min-height: 40px; padding: 4px 16px 2px; border: 0; background: transparent; }
.ot-pull i { width: 44px; height: 5px; border-radius: 3px; background: linear-gradient(90deg, #00f0ff, #a78bfa, #ff3d9a); }
.ot-pull small { font-size: 12px; color: var(--muted); text-align: center; }

body.om-tel .ot-card:not([hidden]) { display: flex; flex-direction: column; gap: 10px; position: fixed; left: 12px; right: 12px; bottom: calc(var(--sab) + 8px); max-width: 520px; margin: 0 auto; z-index: 45; padding: 10px 14px 14px; border-radius: 24px; background: var(--panel); border: 1px solid var(--accent); box-shadow: 0 0 34px #a78bfa44, 0 -12px 40px #000a; animation: ot-up .26s cubic-bezier(.2,.8,.2,1); }
body.om-tel.om-open .ot-card { display: none !important; }
.ot-card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ot-card-top small { flex: 1; padding-left: 44px; text-align: center; font-size: 13px; color: var(--muted); }
.ot-win { display: flex; align-items: center; justify-content: center; gap: 12px; }
.ot-win b { min-width: 0; font: 700 26px/32px Outfit, Inter, sans-serif; text-align: center; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.ot-btn { display: flex; align-items: center; justify-content: center; gap: 8px; flex: none; min-height: 50px; padding: 0 12px; border-radius: 16px; background: var(--panel2); border: 1px solid var(--line2); color: var(--text); font-size: 14px; font-weight: 700; }
.ot-btn .ic { width: 19px; height: 19px; flex: none; }
.ot-btn.full { width: 100%; }
.ot-btn.big { min-height: 56px; font-size: 17px; border-radius: 20px; }
.ot-card .ot-btn.big, .ot-btn.main { background: var(--accent); border-color: var(--accent); color: #14101f; }
.ot-btn.red { color: #ff8a80; border-color: #7a3b44; }
.ot-duo, .ot-trio { display: flex; gap: 8px; }
.ot-duo .ot-btn, .ot-trio .ot-btn { flex: 1; min-width: 0; padding: 0 6px; }

body.om-tel .ot-drawer:not([hidden]) { display: flex; flex-direction: column; position: fixed; left: 0; right: 0; bottom: 0; z-index: 60; padding-bottom: var(--sab); background: var(--panel); border-top: 1px solid var(--line2); border-radius: 24px 24px 0 0; box-shadow: 0 -14px 44px #000b; animation: ot-up .24s cubic-bezier(.2,.8,.2,1); }
.ot-grab { flex: none; display: flex; align-items: center; justify-content: center; height: 24px; touch-action: none; }
.ot-grab i { width: 42px; height: 4px; border-radius: 2px; background: #4b4b66; }
.ot-body { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 0 12px 10px; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; }
.ot-body > * { flex: none; }
.ot-top { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 4px; touch-action: none; }
.ot-top h2 { margin: 0; padding: 0; font: 700 22px/28px Outfit, Inter, sans-serif; }
.ot-count { padding: 3px 9px; border-radius: 10px; background: var(--panel2); color: var(--muted); font-size: 12px; font-weight: 700; }
.ot-push { flex: 1; }
.ot-mini { display: flex; flex: none; align-items: center; justify-content: center; width: 44px; height: 40px; padding: 0; border-radius: 14px; background: var(--panel2); border: 1px solid var(--line2); }
.ot-mini .ic { width: 20px; height: 20px; }
.ot-box { border-radius: 18px; background: var(--bg); border: 1px solid var(--line); overflow: hidden; }
.ot-pad { padding: 10px 14px; }
.ot-flex { display: flex; align-items: center; gap: 10px; }
.ot-spread { justify-content: space-between; }
.ot-row { position: relative; border-bottom: 1px solid var(--line); background: #5b1f28; }
.ot-row:last-child, .ot-box > .ot-line:last-child, .ot-box > .ot-open:last-child { border-bottom: 0; }
.ot-under { position: absolute; right: 18px; top: 50%; margin-top: -10px; color: #ffd7d2; }
.ot-under .ic { width: 20px; height: 20px; }
.ot-line { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 50px; padding: 0 14px; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: var(--bg); color: var(--text); font-size: 16px; text-align: left; }
.ot-row > .ot-line { position: relative; min-height: 48px; border-bottom: 0; touch-action: pan-y; }
.ot-line > span:not(.ot-step) { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ot-line > span small { display: block; font-size: 12px; color: var(--muted); }
.ot-line em { flex: none; font-style: normal; font-size: 13px; font-weight: 700; padding: 4px 10px; border-radius: 12px; background: var(--panel2); }
.ot-line em.ago { padding: 0; background: transparent; font-weight: 400; color: var(--muted); }
.ot-line.off > span { opacity: .55; }
.ot-line > .ic { width: 18px; height: 18px; flex: none; color: var(--muted); }
.ot-line.flat { min-height: 48px; }
.ot-pt { display: block; flex: none; width: 20px; height: 20px; border-radius: 50%; }
.ot-pt.sm { width: 13px; height: 13px; }
.ot-pt.big { width: 22px; height: 22px; }
.ot-tip { margin: 0; font-size: 12px; color: var(--muted); text-align: center; }
.ot-sub { margin: 4px 0 0; padding: 0 4px; font-size: 13px; font-weight: 700; color: var(--muted); }
.ot-open { display: flex; flex-direction: column; gap: 10px; padding: 8px 12px 12px; background: var(--panel2); border-bottom: 1px solid var(--line); box-shadow: inset 0 0 0 1px #a78bfa77; }
.ot-open .ot-name { flex: 1; min-width: 0; width: auto; height: 42px; margin: 0; padding: 0 12px; border-radius: 12px; background: var(--bg); border: 1px solid var(--line2); color: var(--text); font: 16px Inter, system-ui, sans-serif; outline: none; -webkit-user-select: text; user-select: text; }
.ot-open .ot-name:focus, .ot-add:focus-within, .ot-text:focus { border-color: var(--accent); }
.ot-label { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 15px; }
.ot-label small { font-size: 12px; color: var(--muted); }
.ot-step { display: inline-flex; flex: none; align-items: center; gap: 4px; padding: 3px; border-radius: 16px; background: var(--panel); border: 1px solid var(--line); }
.ot-step button { width: 42px; height: 36px; padding: 0; border: 0; border-radius: 13px; background: var(--panel2); font-size: 22px; line-height: 1; }
.ot-step button:disabled { opacity: .35; }
.ot-step b { min-width: 46px; text-align: center; font-size: 15px; }
@media (max-width: 340px) { .ot-step button { width: 34px; } .ot-step b { min-width: 34px; } }
.ot-link { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 0; border: 0; background: transparent; font-size: 13px; font-weight: 700; }
.ot-drawer .ot-link, .ot-panel .ot-link { color: var(--accent); }
.ot-panel .ot-link.red { color: #ff8a80; }
.ot-link .ic { width: 16px; height: 16px; }
.ot-foot:empty { display: none; }
.ot-foot { flex: none; padding: 6px 12px 8px; }
.ot-add { display: flex; align-items: center; gap: 8px; height: 54px; margin: 0; padding: 0 6px 0 16px; border-radius: 18px; background: var(--bg); border: 1px solid var(--line2); }
.ot-add input { flex: 1; min-width: 0; height: 100%; margin: 0; padding: 0; border: 0; background: transparent; color: var(--text); font: 15px Inter, system-ui, sans-serif; outline: none; -webkit-user-select: text; user-select: text; }
.ot-add button { display: flex; flex: none; align-items: center; justify-content: center; width: 44px; height: 42px; padding: 0; border: 0; border-radius: 14px; background: var(--accent); color: #14101f; }
.ot-add button .ic { width: 22px; height: 22px; }
.ot-text { width: 100%; min-height: 180px; flex: 1 0 180px !important; margin: 0; padding: 12px 14px; resize: none; border-radius: 18px; background: var(--bg); border: 1px solid var(--line2); color: var(--text); font: 16px/1.6 Inter, system-ui, sans-serif; outline: none; -webkit-user-select: text; user-select: text; }
.ot-starters { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ot-mode { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px; border-radius: 20px; background: var(--bg); border: 1px solid var(--line2); text-align: left; }
.ot-mode .ot-label { flex: 1; }
.ot-mode .ot-label small { line-height: 17px; }
.ot-mode.on { background: linear-gradient(110deg, #2b2352, #3a2a66); border-color: var(--accent); color: #f1f0fa; box-shadow: 0 0 22px #a78bfa44; }
.ot-mode.on small { color: #cfc8ee; }
.ot-moon { display: flex; flex: none; align-items: center; justify-content: center; width: 50px; height: 50px; border-radius: 50%; background: var(--panel2); color: var(--muted); }
.ot-mode.on .ot-moon { background: var(--accent); color: #14101f; }
.ot-moon .ic { width: 27px; height: 27px; }
.ot-sw { display: block; flex: none; position: relative; width: 48px; height: 28px; border-radius: 14px; background: #3a3a52; }
.ot-sw::after { content: ""; position: absolute; left: 3px; top: 3px; width: 22px; height: 22px; border-radius: 50%; background: #d8d7e8; transition: left .15s; }
.ot-sw.on { background: var(--accent); }
.ot-sw.on::after { left: 23px; background: #fff; }
.ot-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.ot-pick { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 6px 10px; border-radius: 16px; background: var(--bg); border: 1px solid var(--line2); text-align: left; }
.ot-pick > span { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; line-height: 16px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ot-pick em { flex: none; font-style: normal; font-size: 11px; color: var(--muted); }
.ot-pick .ic { flex: none; width: 17px; height: 17px; color: var(--accent); }
.ot-pick.out { opacity: .55; border-style: dashed; }
.ot-pick.out > span { text-decoration: line-through; }
.ot-pick.out .ic { color: var(--muted); }
.ot-bars { display: flex; flex-direction: column; gap: 10px; }
.ot-bar { display: flex; align-items: center; gap: 10px; font-size: 14px; }
.ot-bar span { width: 34%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ot-bar > i { flex: 1; height: 8px; border-radius: 4px; background: var(--panel2); overflow: hidden; }
.ot-bar > i > i { display: block; height: 8px; border-radius: 4px; }
.ot-bar b { min-width: 28px; text-align: right; font-size: 13px; }
.ot-never { font-size: 12px; color: var(--muted); line-height: 17px; }
.ot-pals { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.ot-pal { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 9px 2px 7px; border-radius: 16px; background: var(--bg); border: 2px solid var(--line); }
.ot-pal.on { border-color: var(--accent); }
.ot-pal span { display: flex; }
.ot-pal i { display: block; width: 14px; height: 14px; margin-left: -4px; border-radius: 50%; }
.ot-pal i:first-child { margin-left: 0; }
.ot-pal small { font-size: 11px; font-weight: 600; }
.ot-drawer button.ot-line em { background: transparent; padding: 0; color: var(--accent); }
.ot-drawer .ot-row button.ot-line em { background: var(--panel2); padding: 4px 10px; color: var(--text); }
.ot-tabs { display: flex; flex: none; height: 64px; border-top: 1px solid var(--line); }
.ot-tab { display: flex; flex: 1; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-width: 0; padding: 0; border: 0; background: transparent; }
.ot-drawer .ot-tab { color: var(--muted); }
.ot-tab span { display: flex; align-items: center; justify-content: center; width: 44px; height: 30px; border-radius: 15px; }
.ot-tab .ic { width: 22px; height: 22px; }
.ot-tab small { font-size: 11px; font-weight: 700; }
.ot-drawer .ot-tab.on { color: var(--text); }
.ot-tab.on span { background: linear-gradient(100deg, #00f0ff33, #a78bfa55, #ff3d9a33); box-shadow: inset 0 0 0 1px #a78bfa88; }
.ot-tab[aria-disabled="true"] { opacity: .35; }
.ot-tab.shut { border-left: 1px solid var(--line); }

.ot-panel { display: flex; flex-direction: column; gap: 10px; }
.ot-col { display: flex; flex-direction: column; gap: 8px; }
.ot-col.tight { gap: 4px; }
.ot-wheelline { display: flex; align-items: center; gap: 8px; }
.ot-wheelline > .ot-wheelrow { flex: 1; min-width: 0; }
.ot-mini.ot-trash { height: 44px; color: #ff8a80; }
.ot-note { margin: 0; font-size: 14px; color: var(--muted); }
.ot-tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ot-tile { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 6px; min-height: 68px; padding: 8px 14px; border-radius: 16px; background: var(--panel2); border: 1px solid var(--line2); font-size: 13px; font-weight: 600; text-align: left; }
.ot-tile .ic { width: 20px; height: 20px; color: var(--accent); }
.ot-wheelrow { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 0 14px; border-radius: 14px; border: 1px solid transparent; background: transparent; font-size: 16px; text-align: left; }
.ot-wheelrow span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.ot-wheelrow em { flex: none; font-style: normal; font-size: 13px; color: var(--muted); }
.ot-wheelrow.on { background: rgba(167,139,250,.16); border-color: rgba(167,139,250,.55); font-weight: 700; }
.ot-modes { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.ot-modetile { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; height: 100px; border-radius: 20px; background: var(--panel2); border: 2px solid var(--line); font-size: 14px; font-weight: 700; }
.ot-modetile .ic { width: 34px; height: 34px; color: var(--accent); }
.ot-modetile.on { border-color: var(--accent); background: #2b2352; color: #f1f0fa; }

body.om-tel .tabpane .ot-help, body.om-tel .ot-help { display: block; margin: 0 0 12px; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--accent); line-height: 1.5; }

@media (max-height: 660px) {
  body.om-tel .ot-low { gap: 8px; }
  .ot-go { width: 110px; height: 110px; }
  .ot-go .core .ic { width: 28px; height: 28px; }
  .ot-side > span { width: 54px; height: 54px; }
  .ot-head h1 { font-size: 22px; }
  body.om-tel .ot-head { height: 52px; }
  .ot-pull small { font-size: 11px; }
}
@media (max-height: 560px) {
  .ot-pull small { display: none; }
  .ot-pull { min-height: 18px; }
  .ot-go { width: 96px; height: 96px; }
  .ot-go .core .ic { width: 24px; height: 24px; }
  .ot-go .core b { font-size: 14px; }
  .ot-side > span { width: 48px; height: 48px; }
  .ot-chip { height: 40px; }
}
@media (max-width: 340px) {
  .ot-head h1 { font-size: 21px; }
  .ot-side { width: 70px; }
  .ot-dock { padding: 0; }
  .ot-pals .ot-pal small { font-size: 10px; }
}
body.om-land .ot-head { right: 55% !important; }
body.om-land .ot-head h1 { font-size: 18px; }
body.om-tel.om-land main.layout { right: 55%; }
body.om-tel.om-land .ot-low { left: 45%; top: 0; justify-content: center; }
body.om-tel.om-land .ot-card:not([hidden]) { left: 46%; }
body.om-tel.om-land .ot-drawer:not([hidden]) { left: 45%; border-radius: 0; border-left: 1px solid var(--line2); }
@keyframes ot-up { from { transform: translateY(60px); opacity: .25; } }
@keyframes ot-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ot-drawer, .ot-card, body.om-spin .ot-go .halo { animation: none !important; } }
`;
      document.head.append(style);
    }
  }
})();
