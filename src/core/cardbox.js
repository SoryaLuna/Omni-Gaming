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
// 1.4.16 : avec ce que la carte affiche : genre, heures, dernière partie et succès (quand ils sont connus).
function byKey(list) {
  const out = new Map();
  for (const g of games(list)) {
    const key = roucards.key(g.title);
    if (!key) continue;
    let e = out.get(key);
    if (!e) { e = { key, title: g.title, launchers: [], installed: false, cover: '', gameId: g.id, own: false, genre: '', hours: 0, lastPlayed: '', ach: null }; out.set(key, e); }
    for (const s of g.sources || []) if (s.launcher && !e.launchers.includes(s.launcher)) e.launchers.push(s.launcher);
    facts(e, g);
    if (F.isInstalled(g)) e.installed = true;
    const url = roucards.imageSources(g).find(isHttps) || '';
    if (!e.cover && url) e.cover = url;
    if (!e.own && (g.customCover || g.cover)) { e.gameId = g.id; e.own = true; }
  }
  return out;
}

// Deux fiches du même jeu : on garde le plus grand temps de jeu (la même partie ne compte pas deux fois), la partie la plus récente
// et la liste de succès la plus longue.
function facts(e, g) {
  if (!e.genre) e.genre = (Array.isArray(g.genres) ? g.genres : []).find(x => typeof x === 'string' && x) || '';
  e.hours = Math.max(e.hours, F.gameHours(g) || 0);
  const last = String(F.lastPlayedAt(g) || '');
  if (last > e.lastPlayed) e.lastPlayed = last;
  for (const s of g.sources || []) {
    const a = s.achievements, total = Number(a && a.total) || 0, done = Number(a && a.unlocked) || 0;
    if (total > 0 && (!e.ach || total > e.ach.total || (total === e.ach.total && done > e.ach.done))) e.ach = { done, total };
  }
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
// 2.0.2 (demandé) : une version de test donne aussi 2 boosters d'essai, ouvrables même une fois la limite du jour atteinte.
const TEST_EXTRA = 2;
const extra = v => Math.min(TEST_EXTRA, Math.max(0, Math.floor(Number(v)) || 0));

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
  const out = { stock, nextAt, day, opened: kept.day === day ? whole(kept.opened) : 0 };
  const bonus = extra(kept.bonus);
  if (bonus) out.bonus = bonus;
  return out;
}

// 1.4.3 (demandé) : à chaque nouvelle version de test (x.y.z avec z ≥ 1), 8 boosters en réserve et le compte du jour remis à zéro.
const isTestVersion = version => /^\d+\.\d+\.[1-9]\d*$/.test(String(version));

// Ce que l'écran montre.
function boosterStatus(state, now) {
  const out = {
    stock: state.stock, opened: state.opened, max: BOOSTER_MAX,
    canOpen: (state.stock > 0 && state.opened < BOOSTER_MAX) || state.bonus > 0,
    nextAt: state.stock < BOOSTER_MAX ? state.nextAt : 0
  };
  if (state.bonus > 0) out.bonus = state.bonus;
  return out;
}

// Ouvre un booster : 10 jeux au hasard (différents s'il y en a assez), au moins une carte « Holo », la plus rare en dernier.
// pick(n) : un entier au hasard dans [0, n[.
function openBooster(data, library, now, pick) {
  const store = data && typeof data === 'object' && data.cards && typeof data.cards === 'object' ? data : empty();
  const known = [...byKey(library).values()];
  const state = boosterState(store.booster, now);
  const no = reason => ({ data: store, ok: false, reason, status: boosterStatus(state, now) });
  if (!known.length) return no('empty');
  const usual = state.stock > 0 && state.opened < BOOSTER_MAX;   // les boosters d'essai ne servent qu'ensuite
  if (!usual && !(state.bonus > 0)) return no(state.opened >= BOOSTER_MAX ? 'day' : 'stock');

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
  if (usual) {
    if (state.stock === BOOSTER_MAX) state.nextAt = now + HOUR;   // la réserve était pleine : l'heure repart maintenant
    state.stock--;
    state.opened++;
  } else if (!--state.bonus) delete state.bonus;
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
      genre: lib ? lib.genre : '', hours: lib ? lib.hours : 0, lastPlayed: lib ? lib.lastPlayed : '', ach: lib ? lib.ach : null,
      owned: count(counts) > 0, best: best(counts), counts, total: count(counts), first: (c && c.first) || '', last: (c && c.last) || ''
    };
  };
  const slots = [...known.values()].map(e => slot(e.key, e));
  for (const key of Object.keys(cards)) if (!known.has(key) && count(cards[key].counts) > 0) slots.push(slot(key, null));
  slots.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  slots.forEach((x, i) => { x.num = i + 1; x.of = slots.length; });   // le numéro de la carte dans la collection
  return { slots, packs: (data && Number(data.packs)) || 0 };
}

// 1.4.16 : ce que les cartes d'un booster ouvert affichent (la page du booster n'a pas la bibliothèque).
function details(data, library, cards) {
  const slots = new Map(view(data, library).slots.map(s => [s.key, s]));
  return (cards || []).map(c => {
    const s = slots.get(roucards.key(c.name));
    if (!s) return c;
    const info = { launchers: s.launchers, genre: s.genre, hours: s.hours, lastPlayed: s.lastPlayed, ach: s.ach, num: s.num, of: s.of, copies: s.total };
    return Object.assign({}, c, { info });
  });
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

// 1.4.1 (demandé) : les boosters ouverts sur le téléphone. Chacun n'est ajouté qu'une fois (son numéro est retenu dans « phone »).
const BOOSTER_ID = /^[A-Za-z0-9-]{8,64}$/;
function addBoosters(data, boosters) {
  const store = data && typeof data === 'object' && data.cards && typeof data.cards === 'object' ? data : empty();
  const seen = new Set(Array.isArray(store.phone) ? store.phone : []);
  let packs = 0, added = 0;
  for (const b of (Array.isArray(boosters) ? boosters : []).slice(0, 1000)) {
    if (!b || typeof b.id !== 'string' || !BOOSTER_ID.test(b.id) || seen.has(b.id) || !Array.isArray(b.cards)) continue;
    const when = day(b.at) || new Date(0).toISOString();
    let n = 0;
    for (const x of b.cards.slice(0, PACK)) {
      if (!x || typeof x.title !== 'string' || !x.title.trim() || x.title.length > 200 || R.index(x.rarity) < 0) continue;
      const key = roucards.key(x.title);
      if (!key) continue;
      let c = own(store.cards, key) ? store.cards[key] : null;
      if (!c) { c = { title: x.title, launchers: [], cover: '', first: when, last: when, counts: {} }; store.cards[key] = c; }
      c.counts = c.counts || {};
      c.counts[x.rarity] = (Number(c.counts[x.rarity]) || 0) + 1;
      if (!c.first || when < c.first) c.first = when;
      if (!c.last || when > c.last) c.last = when;
      if (!c.cover && isHttps(x.cover)) c.cover = x.cover;
      if (!c.launchers || !c.launchers.length) c.launchers = (Array.isArray(x.launchers) ? x.launchers : []).filter(l => typeof l === 'string' && l.length < 40).slice(0, 12);
      n++;
    }
    seen.add(b.id);
    if (n) { packs++; added += n; }
  }
  store.packs = (Number(store.packs) || 0) + packs;
  store.phone = [...seen].slice(-2000);
  return { data: store, packs, cards: added };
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
    // Une seule fois par version de test : « boosted » retient la dernière version servie.
    async testBoosters(version, now) {
      if (!isTestVersion(version)) return false;
      const d = await data();
      if (d.boosted === version) return false;
      d.boosted = version;
      d.booster = { stock: BOOSTER_MAX, nextAt: now + HOUR, day: '', opened: 0, bonus: TEST_EXTRA };
      await keep(d);
      return true;
    },
    async merge(other) { const r = merge(await data(), other); await keep(r.data); return r; },
    async addBoosters(boosters) { const r = addBoosters(await data(), boosters); if (r.packs) await keep(r.data); return r; }
  };
}

module.exports = { empty, addBoosters, openBooster, boosterState, boosterStatus, view, details, byKey, libraryList, best, clean, merge, createStore, isTestVersion, BOOSTER_MAX, TEST_EXTRA, HOUR };
