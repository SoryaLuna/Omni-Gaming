'use strict';
// 1.3.3 (demandé) : la collection de cartes du Booster, gardée dans « Mes Données » (collection-cartes.json).
// Une case par jeu de la bibliothèque (un même jeu chez deux launchers = une case). Un jeu retiré garde ses cartes. Les logiciels ne comptent pas.
const R = require('../shared/rarity');
const F = require('../shared/filter');
const roucards = require('./roucards');

const empty = () => ({ v: 1, packs: 0, cards: {} });
const isHttps = u => typeof u === 'string' && /^https:\/\//.test(u);

const games = list => (Array.isArray(list) ? list : []).filter(g => g && typeof g.title === 'string' && g.title.trim() && !F.isSoftware(g));

// Les jeux de la bibliothèque, un seul par nom : { clé → { title, launchers, installed, cover, gameId } }.
function byKey(list) {
  const out = new Map();
  for (const g of games(list)) {
    const key = roucards.key(g.title);
    if (!key) continue;
    let e = out.get(key);
    if (!e) { e = { key, title: g.title, launchers: [], installed: false, cover: '', gameId: g.id, own: false }; out.set(key, e); }
    for (const s of g.sources || []) if (s.launcher && !e.launchers.includes(s.launcher)) e.launchers.push(s.launcher);
    if (F.isInstalled(g)) e.installed = true;
    const url = roucards.imageSources(g).find(isHttps) || '';
    if (!e.cover && url) e.cover = url;
    if (!e.own && (g.customCover || g.cover)) { e.gameId = g.id; e.own = true; }
  }
  return out;
}

const count = counts => Object.values(counts || {}).reduce((s, n) => s + (Number(n) || 0), 0);
const best = counts => R.LIST.reduce((b, r) => (counts && counts[r.id] > 0 ? r.id : b), '');

// ---------- les boosters de la collection (1.3.4, demandé) ----------
// Un booster de plus par heure, 8 en réserve au plus, et 8 ouverts par jour au plus (le compteur repart à minuit, heure de l'ordinateur).
const HOUR = 3600000;
const BOOSTER_MAX = 8;
const PACK = 10;
const localDay = now => { const d = new Date(now); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const whole = v => Math.min(BOOSTER_MAX, Math.max(0, Math.floor(Number(v)) || 0));

// La réserve à l'instant « now » à partir de ce qui a été gardé. La première fois : un booster tout de suite.
function boosterState(kept, now) {
  const day = localDay(now);
  if (!kept || typeof kept !== 'object') return { stock: 1, nextAt: now + HOUR, day, opened: 0 };
  let stock = whole(kept.stock);
  let nextAt = Math.min(Number(kept.nextAt) || now + HOUR, now + HOUR);   // horloge reculée : jamais plus d'une heure d'attente
  if (stock < BOOSTER_MAX && now >= nextAt) {
    const n = 1 + Math.floor((now - nextAt) / HOUR);
    stock = Math.min(BOOSTER_MAX, stock + n);
    nextAt += n * HOUR;
  }
  return { stock, nextAt, day, opened: kept.day === day ? whole(kept.opened) : 0 };
}

// Ce que l'écran montre.
function boosterStatus(state, now) {
  return {
    stock: state.stock, opened: state.opened, max: BOOSTER_MAX,
    canOpen: state.stock > 0 && state.opened < BOOSTER_MAX,
    nextAt: state.stock < BOOSTER_MAX ? state.nextAt : 0
  };
}

// Ouvre un booster : 10 jeux au hasard (différents s'il y en a assez), au moins une carte « Holo », la plus rare en dernier.
// pick(n) : un entier au hasard dans [0, n[.
function openBooster(data, library, now, pick) {
  const store = data && typeof data === 'object' && data.cards && typeof data.cards === 'object' ? data : empty();
  const known = [...byKey(library).values()];
  const state = boosterState(store.booster, now);
  const no = reason => ({ data: store, ok: false, reason, status: boosterStatus(state, now) });
  if (!known.length) return no('empty');
  if (state.opened >= BOOSTER_MAX) return no('day');
  if (state.stock <= 0) return no('stock');

  const pool = known.slice(), chosen = [];
  while (chosen.length < PACK && pool.length) chosen.push(pool.splice(pick(pool.length), 1)[0]);
  while (chosen.length < PACK) chosen.push(known[pick(known.length)]);
  const drawn = chosen.map(game => ({ game, rarity: R.draw(pick) }));
  if (!drawn.some(d => R.index(d.rarity) >= R.index(R.PACK_MIN))) drawn[PACK - 1].rarity = R.draw(pick, R.PACK_MIN);
  const top = drawn.reduce((t, d, i) => (R.index(d.rarity) > R.index(drawn[t].rarity) ? i : t), 0);
  drawn.push(drawn.splice(top, 1)[0]);

  const when = new Date(now).toISOString();
  const cards = drawn.map(({ game, rarity }) => {
    let c = Object.prototype.hasOwnProperty.call(store.cards, game.key) ? store.cards[game.key] : null;
    const isNew = !c;
    if (!c) { c = { title: game.title, launchers: [], cover: '', first: when, last: when, counts: {} }; store.cards[game.key] = c; }
    c.title = game.title;
    c.launchers = game.launchers.slice();
    if (game.cover) c.cover = game.cover;
    c.last = when;
    c.counts[rarity] = (Number(c.counts[rarity]) || 0) + 1;
    return { name: game.title, rarity, isNew };
  });
  store.packs = (Number(store.packs) || 0) + 1;
  if (state.stock === BOOSTER_MAX) state.nextAt = now + HOUR;   // la réserve était pleine : l'heure repart maintenant
  state.stock--;
  state.opened++;
  store.booster = state;
  return { data: store, ok: true, cards, status: boosterStatus(state, now) };
}

// Les cases de la collection : tous les jeux de la bibliothèque, puis les cartes de jeux qui n'y sont plus.
function view(data, library) {
  const cards = (data && data.cards) || {};
  const known = byKey(library);
  const slot = (key, lib) => {
    const c = Object.prototype.hasOwnProperty.call(cards, key) ? cards[key] : null;
    const counts = (c && c.counts) || {};
    return {
      key, title: lib ? lib.title : c.title, launchers: lib ? lib.launchers : (c.launchers || []), inLibrary: !!lib,
      installed: !!(lib && lib.installed), gameId: lib ? lib.gameId : '', cover: lib ? lib.cover : (isHttps(c.cover) ? c.cover : ''),
      owned: count(counts) > 0, best: best(counts), counts, total: count(counts), first: (c && c.first) || '', last: (c && c.last) || ''
    };
  };
  const slots = [...known.values()].map(e => slot(e.key, e));
  for (const key of Object.keys(cards)) if (!known.has(key) && count(cards[key].counts) > 0) slots.push(slot(key, null));
  slots.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  return { slots, packs: (data && Number(data.packs)) || 0 };
}

// La liste de la roue « Ma bibliothèque » : un nom par jeu, sans doublon, avec « installé ou non ».
function libraryList(library) {
  return [...byKey(library).values()].map(e => ({ name: e.title, installed: e.installed })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const day = v => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : '');

// Des cartes venues d'une sauvegarde : relues une par une, la clé est recalculée à partir du titre.
function clean(raw) {
  const out = empty();
  const cards = raw && typeof raw === 'object' && raw.cards && typeof raw.cards === 'object' ? raw.cards : {};
  for (const c of Object.values(cards)) {
    if (!c || typeof c.title !== 'string' || !c.title.trim() || c.title.length > 200) continue;
    const key = roucards.key(c.title);
    const counts = {};
    for (const r of R.LIST) { const n = Math.floor(Number(c.counts && c.counts[r.id])); if (n > 0) counts[r.id] = Math.min(n, 100000); }
    if (!key || !count(counts)) continue;
    out.cards[key] = {
      title: c.title, counts, cover: isHttps(c.cover) ? c.cover : '', first: day(c.first), last: day(c.last),
      launchers: (Array.isArray(c.launchers) ? c.launchers : []).filter(l => typeof l === 'string' && l.length < 40).slice(0, 12)
    };
  }
  out.packs = Math.min(1000000, Math.max(0, Math.floor(Number(raw && raw.packs)) || 0));
  return out;
}

// Import : on garde le plus grand nombre de chaque côté (importer deux fois la même sauvegarde ne double rien).
function merge(data, other) {
  const store = data && typeof data === 'object' && data.cards && typeof data.cards === 'object' ? data : empty();
  const incoming = clean(other);
  let games = 0;
  for (const key of Object.keys(incoming.cards)) {
    const b = incoming.cards[key];
    if (!own(store.cards, key)) { store.cards[key] = b; games++; continue; }
    const a = store.cards[key];
    a.counts = a.counts || {};
    let changed = false;
    for (const r of Object.keys(b.counts)) if (b.counts[r] > (a.counts[r] || 0)) { a.counts[r] = b.counts[r]; changed = true; }
    if (b.first && (!a.first || b.first < a.first)) a.first = b.first;
    if (b.last && (!a.last || b.last > a.last)) a.last = b.last;
    if (!a.cover) a.cover = b.cover;
    if (changed) games++;
  }
  store.packs = Math.max(Number(store.packs) || 0, incoming.packs);
  return { data: store, games };
}

// 1.3.12 (audit B5) : une carte abîmée dans le fichier est ignorée, au lieu de bloquer toute la collection.
function repair(d) {
  if (!d || typeof d !== 'object' || !d.cards || typeof d.cards !== 'object') return d;
  for (const key of Object.keys(d.cards)) {
    const c = d.cards[key];
    if (!c || typeof c.title !== 'string' || !c.counts || typeof c.counts !== 'object') delete d.cards[key];
  }
  return d;
}

// La collection sur le disque (collection-cartes.json dans « Mes Données »). « file » : un JsonFile.
function createStore(file) {
  let ready = null;
  const data = () => (ready || (ready = file.load().catch(() => {}).then(() => { repair(file.data); }))).then(() => file.data);
  const keep = async d => { file.data = d; await file.save(); };
  return {
    data,
    async open(library, now, pick) { const r = openBooster(await data(), library, now, pick); if (r.ok) await keep(r.data); return r; },
    // La réserve du moment ; la première fois elle est notée, pour que l'heure commence à courir.
    async booster(now) {
      const d = await data();
      const state = boosterState(d.booster, now);
      if (JSON.stringify(state) !== JSON.stringify(d.booster)) { d.booster = state; await keep(d); }
      return boosterStatus(state, now);
    },
    async merge(other) { const r = merge(await data(), other); await keep(r.data); return r; }
  };
}

module.exports = { empty, openBooster, boosterState, boosterStatus, view, byKey, libraryList, best, clean, merge, createStore, BOOSTER_MAX, HOUR };
