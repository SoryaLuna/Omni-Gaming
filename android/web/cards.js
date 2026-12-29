'use strict';
// Omni pour Android : le classeur (on feuillette avec le doigt) et la carte en grand. « Ouvrir un booster » montre le booster
// du PC, avec ses animations et ses sons (roue.js). Les tirages sont les mêmes que sur PC (core.js → cardbox).
window.OmniCards = function (app) {
  const U = window.OmniUI, P = U.P, h = U.h, S = app.S;
  const RC = { commune: '#8B90A0', peucommune: '#6FD08C', rare: '#4AA3FF', holo: '#5EEAD4', fullart: '#F5B84B', chroma: '#F472B6', omni: '#C4B5FD' };
  const rarity = id => P.rarity.get(id);
  let ticker = 0;

  function cardGame(title, fallbackCover) {
    const g = app.games().find(x => P.key(x.title) === P.key(title));
    return g || { title, cover: fallbackCover || '' };
  }
  // 1.4.16 (demandé) : les mêmes cartes que sur le PC (shared/tcg.js). live : la carte bouge (reflets, couleurs).
  function tcard(slot, id, copies, live, onclick) {
    const r = rarity(id);
    return h('button', { type: 'button', class: 'tcard r-' + r.id, style: '--rc:' + RC[r.id], onclick, 'aria-label': slot.title + ', ' + r.name },
      h('span', { class: 'face' }, window.OmniTcg.card({
        rarity: r, full: P.rarity.fullArt(r.id), title: slot.title, art: U.cover(cardGame(slot.title, slot.cover)), genre: slot.genre, launchers: slot.launchers,
        hours: slot.hours, ach: slot.ach, lastPlayed: slot.lastPlayed, num: slot.num, of: slot.of, copies, live,
        logo: r.id === 'omni' ? U.logo(64) : null
      })));
  }
  function boosterText(st) {
    const parts = [U.plural(st.stock, 'booster en réserve', 'boosters en réserve')];
    if (st.bonus) parts.push(U.plural(st.bonus, 'booster d\'essai', 'boosters d\'essai'));
    if (st.opened >= st.max) { if (!st.bonus) parts.push('les ' + st.max + ' du jour sont ouverts, reviens demain'); }
    else if (st.nextAt) parts.push('le prochain dans ' + Math.max(1, Math.ceil((st.nextAt - Date.now()) / 60000)) + ' min');
    parts.push(st.opened + '/' + st.max + ' ouverts aujourd\'hui');
    return parts.join(' · ');
  }

  // ---------- le classeur ----------
  function view(page) {
    clearInterval(ticker);
    if (!S.lib && !S.cards.pending.length) { page.append(app.header('Mes cartes', null, { pc: true }), app.emptyLibrary()); return; }
    const all = P.binder(S.cards, app.games());
    const owned = all.filter(x => x.owned).length;
    // les filtres, en menus déroulants ; le choix est gardé
    const shows = [['all', 'Toutes'], ['got', 'Obtenues'], { group: 'Rareté', options: P.rarity.LIST.map(r => ['r:' + r.id, r.name]) }];
    const slots = P.showCards(all, S.prefs.cardsShow, S.prefs.cardsSort);
    const choose = key => v => { S.prefs[key] = v; S.page = 0; app.savePrefs(); app.render(); };
    const drops = h('div', { class: 'drops' }, U.select('Montrer', shows, S.prefs.cardsShow, choose('cardsShow')), U.select('Trier par', P.SORTS, S.prefs.cardsSort, choose('cardsSort')));
    const pages = Math.max(1, Math.ceil(slots.length / 9));
    S.page = Math.min(pages - 1, Math.max(0, S.page));
    page.append(app.header('Mes cartes', U.plural(owned, 'carte', 'cartes') + ' sur ' + all.length + ' jeux', { pc: true }));
    const meter = h('div', { class: 'meter' }, h('i', { style: 'width:' + (all.length ? Math.round(1000 * owned / all.length) / 10 : 0) + '%' }));

    const sheet = n => h('div', { class: 'binder' }, slots.slice(n * 9, n * 9 + 9).map(slot => slot.owned ? tcard(slot, slot.best, slot.total, true, () => showCard(slot))
      : h('div', { class: 'empty-slot' }, h('div', { class: 'pocket' }, U.logo(34)), h('div', { class: 'pocket-label', text: 'Vide' }))));
    const view = h('div', { class: 'binder-view' }, sheet(S.page));
    const label = h('span', { text: 'Page ' + (S.page + 1) + ' / ' + pages });
    const prev = h('button', { type: 'button', class: 'round', 'aria-label': 'Page précédente', onclick: () => turnTo(S.page - 1) }, U.icon('back', 20));
    const next = h('button', { type: 'button', class: 'round', 'aria-label': 'Page suivante', onclick: () => turnTo(S.page + 1) }, U.icon('next', 20));
    const marks = () => { label.textContent = 'Page ' + (S.page + 1) + ' / ' + pages; prev.disabled = S.page === 0; next.disabled = S.page >= pages - 1; };
    marks();
    let turning = false;
    function turnTo(p, from) {
      if (turning || p < 0 || p >= pages || p === S.page) return slideBack();
      const dir = p > S.page ? 1 : -1;
      const old = view.firstElementChild;
      const fresh = sheet(p);
      S.page = p;
      marks();
      if (U.calm()) { old.replaceWith(fresh); return; }
      turning = true;
      fresh.classList.add('over');
      view.append(fresh);
      const width = view.clientWidth, start = from || 0;
      const timing = { duration: 300, easing: 'cubic-bezier(.2,.75,.2,1)' };
      old.animate([{ transform: 'translateX(' + start + 'px)' }, { transform: 'translateX(' + (-dir * width) + 'px)' }], Object.assign({ fill: 'forwards' }, timing));
      fresh.animate([{ transform: 'translateX(' + (dir * width + start) + 'px)' }, { transform: 'translateX(0)' }], timing).onfinish = () => {
        old.remove();
        fresh.classList.remove('over');
        turning = false;
      };
    }
    // la page suit le doigt
    let swipe = null;
    function slideBack() {
      const el = view.firstElementChild;
      if (el && el.style.transform) { el.animate([{ transform: el.style.transform }, { transform: 'translateX(0)' }], { duration: 200, easing: 'ease-out' }); el.style.transform = ''; }
    }
    view.addEventListener('touchstart', e => { swipe = turning ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: false }; }, { passive: true });
    view.addEventListener('touchmove', e => {
      if (!swipe) return;
      const dx = e.touches[0].clientX - swipe.x, dy = e.touches[0].clientY - swipe.y;
      if (!swipe.on && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) swipe.on = true;
      if (!swipe.on) return;
      swipe.dx = (S.page === 0 && dx > 0) || (S.page === pages - 1 && dx < 0) ? dx * 0.25 : dx;
      view.firstElementChild.style.transform = 'translateX(' + swipe.dx + 'px)';
    }, { passive: true });
    view.addEventListener('touchend', () => {
      if (!swipe || !swipe.on) return;
      const dx = swipe.dx;
      swipe = null;
      const p = S.page + (dx < 0 ? 1 : -1);
      if (Math.abs(dx) > 60 && p >= 0 && p < pages) { view.firstElementChild.style.transform = ''; turnTo(p, dx); } else slideBack();
    });

    const st = P.boosterStatus(S.cards, Date.now());
    app.saveCards();
    const note = h('p', { class: 'note', text: boosterText(st) });
    const open = h('button', { type: 'button', class: 'btn primary booster-btn', id: 'open-booster', disabled: !st.canOpen || !app.games().length, onclick: () => app.booster() }, 'Ouvrir un booster');
    if (!slots.length) page.append(meter, drops, h('div', { class: 'empty', text: 'Aucune carte pour ce choix.' }), h('div', { class: 'stack' }, open), note);
    else page.append(meter, drops, view, h('div', { class: 'pager' }, prev, label, next), h('div', { class: 'stack' }, open), note);
    ticker = setInterval(() => {
      if (!note.isConnected) return clearInterval(ticker);
      const now = P.boosterStatus(S.cards, Date.now());
      note.textContent = boosterText(now);
      open.disabled = !now.canOpen || !app.games().length;
    }, 20000);
  }

  // ---------- une carte en grand : elle penche avec le doigt ----------
  function showCard(slot) {
    const g = slot.inLibrary && app.games().find(x => P.key(x.title) === P.key(slot.title));
    const have = P.rarity.LIST.filter(r => slot.counts[r.id] > 0);
    const stage = h('div', { class: 'big-card' });
    const show = id => {
      const card = tcard(slot, id, slot.counts[id], true);
      stage.textContent = '';
      stage.append(card);
      const face = card.querySelector('.face');
      const tilt = e => {
        const b = face.getBoundingClientRect();
        const x = Math.max(-0.5, Math.min(0.5, (e.clientX - b.left) / b.width - 0.5)), y = Math.max(-0.5, Math.min(0.5, (e.clientY - b.top) / b.height - 0.5));
        face.style.transform = 'rotateY(' + x * 26 + 'deg) rotateX(' + -y * 22 + 'deg)';
        face.style.setProperty('--gx', (x + 0.5) * 100 + '%');
        face.style.setProperty('--gy', (y + 0.5) * 100 + '%');
      };
      const rest = () => { face.style.transform = ''; };
      card.addEventListener('pointerdown', e => { card.setPointerCapture(e.pointerId); face.classList.add('held'); tilt(e); });
      card.addEventListener('pointermove', e => { if (e.pressure > 0 || e.buttons) tilt(e); });
      card.addEventListener('pointerup', () => { face.classList.remove('held'); rest(); });
      card.addEventListener('pointercancel', () => { face.classList.remove('held'); rest(); });
    };
    show(slot.best);
    U.openSheet([h('h3', { text: slot.title }), stage,
      have.length > 1 ? h('div', { class: 'chips wrap' }, have.map(r => h('button', { type: 'button', class: 'chip', style: '--rc:' + RC[r.id], 'aria-pressed': String(r.id === slot.best), onclick: e => {
        for (const c of e.currentTarget.parentElement.children) c.setAttribute('aria-pressed', String(c === e.currentTarget));
        show(r.id);
      } }, r.mark + ' ' + r.name + (slot.counts[r.id] > 1 ? ' ×' + slot.counts[r.id] : '')))) : null,
      h('div', { class: 'row' }, g ? h('button', { type: 'button', class: 'btn', onclick: () => { U.closeSheet(true); app.go('fiche', { id: g.id }); } }, 'Voir le jeu') : null,
        h('button', { type: 'button', class: 'btn primary', onclick: () => U.closeSheet() }, 'Fermer'))
    ], { className: 'card-view', label: slot.title });
  }

  return { view, leave: () => clearInterval(ticker) };
};
