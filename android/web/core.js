'use strict';
// Omni pour Android : la logique, sans l'écran. Les règles viennent des mêmes fichiers que sur PC (raretés, cartes, filtres, sagas),
// pour que le téléphone et le PC se comportent pareil. Testé aussi sur PC (test/v141.test.js).
const R = require('../../src/shared/rarity');
const F = require('../../src/shared/filter');
const roucards = require('../../src/core/roucards');
const cardbox = require('../../src/core/cardbox');
const PW = require('../../src/core/phonewheels');
const APK = require('../../src/core/apkupdate');   // 2.0.1 : les mises à jour depuis GitHub
const CARDS = require('../../src/renderer/cartes');
const RADIO = require('../../src/core/radio');   // 2.1.5 : l'annuaire des radios, comme sur PC

const isHttps = u => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u);
const isDataImage = u => typeof u === 'string' && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(u);
const str = v => (typeof v === 'string' ? v : '');
const strings = a => (Array.isArray(a) ? a.filter(x => typeof x === 'string') : []);

// Le paquet envoyé par le PC (core/phonesync.js) → la bibliothèque du téléphone.
function library(pack) {
  if (!pack || pack.app !== 'omni-gaming' || pack.kind !== 'phone' || !Array.isArray(pack.games)) throw new Error('Ce fichier n\'est pas une liste d\'Omni.');
  if (pack.v !== 1) throw new Error('Ton PC a une version d\'Omni plus récente : mets à jour l\'application du téléphone.');
  const games = pack.games.filter(g => g && str(g.id) && str(g.t)).map(g => {
    const covers = strings(g.c).filter(isHttps);
    const launchers = strings(g.l);
    const own = isDataImage(g.cc) ? g.cc : '';
    return {
      id: g.id, title: g.t, launchers, favorite: !!g.f, status: str(g.s), hours: Number(g.h) || 0, lastPlayed: str(g.p), installed: !!g.i,
      genres: strings(g.g), description: str(g.d), software: !!g.sw, steamId: /^\d{1,10}$/.test(str(g.a)) ? g.a : '', sagaName: str(g.sg),
      customCover: own, cover: covers[0] || '', coverFallback: covers[1] || '', meta: { header: covers[2] || '' },
      // la forme que les modules d'Omni attendent
      sources: (launchers.length ? launchers : ['Autre']).map((l, i) => ({ launcher: l, installed: !!g.i, hours: i ? 0 : Number(g.h) || 0, lastPlayed: i ? null : str(g.p) || null }))
    };
  });
  return {
    games,
    cats: (Array.isArray(pack.cats) ? pack.cats : []).filter(c => c && str(c.id) && str(c.name)).map(c => ({ id: c.id, name: c.name, games: strings(c.games) })),
    wheels: (Array.isArray(pack.wheels) ? pack.wheels : []).filter(w => w && str(w.name)).map(w => ({ name: w.name, items: strings(w.items) })).filter(w => w.items.length),
    media: {
      custom: ((pack.media && pack.media.custom) || []).filter(s => s && str(s.name) && isHttps(s.url)).map(s => ({ name: s.name, url: s.url })),
      hidden: strings(pack.media && pack.media.hidden)
    },
    at: str(pack.at), version: str(pack.version)
  };
}

// 2.0.1 : le PC peut ne pas envoyer certaines parties (décochées sous le QR code) : le téléphone garde alors les siennes.
function keepSkipped(pack, before) {
  const skip = strings(pack && pack.skip);
  if (!skip.length || !before) return pack;
  const out = Object.assign({}, pack);
  for (const key of ['games', 'cats', 'wheels', 'media']) if (skip.includes(key) && before[key] !== undefined) out[key] = before[key];
  // 2.0.1 : « at » est la date de la liste de jeux : gardée avec elle.
  if (skip.includes('games') && before.at !== undefined) out.at = before.at;
  return out;
}

// Les images à essayer pour un jeu, la tienne d'abord.
const images = g => [g.customCover, g.cover, g.coverFallback, g.meta && g.meta.header].filter(Boolean);

const fold = s => F.fold(String(s || ''));
const byTitle = (a, b) => a.title.localeCompare(b.title, 'fr');

function search(games, { query, filter }) {
  const q = fold(query).trim();
  return games.filter(g => {
    if (q && !fold(g.title).includes(q)) return false;
    if (filter === 'fav') return g.favorite;
    if (filter === 'inst') return g.installed;
    if (filter && filter !== 'all') return g.launchers.includes(filter);
    return true;
  }).sort((a, b) => (b.favorite - a.favorite) || byTitle(a, b));
}

// Les collections : le même calcul que sur PC, pour les familles que le téléphone peut remplir.
const KINDS = [['perso', 'Mes catégories'], ['saga', 'Sagas'], ['genre', 'Genres'], ['library', 'Ma bibliothèque'], ['launcher', 'Launchers']];
function collections(lib, now) {
  F.setUserCats(lib.cats, lib.games);
  return F.collections(lib.games, now);
}

// ---------- la roue ----------
// La Roue des choix du téléphone est la page du PC (renderer/roue). Ici : lire et écrire sa mémoire, pour l'échange avec le PC.
// memory : { known: { nom: { id, sig } }, seen: { nom: 1 } } — « sig » : les choix au dernier échange, « seen » : les noms déjà échangés.
const KEY_WHEELS = PW.KEY_WHEELS;
const oneLine = (v, n) => String(v == null ? '' : v).replace(/[\r\n\u2028\u2029]+/g, ' ').trim().slice(0, n);
const isHeader = t => t.length >= 6 && t.startsWith('===') && t.endsWith('===');
const sigOf = items => JSON.stringify(strings(items).map(i => i.replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean).sort());
const isLibraryWheel = n => /^(ma bibliothèque|my library)/i.test(n);   // chacun la fabrique avec sa liste de jeux
const choices = text => String(text || '').split('\n').map(l => oneLine(l, 200)).filter(l => l && !isHeader(l)).slice(0, 500);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Les roues créées avec la version 0.0.2 de l'application (gardées à part).
function ownWheels(list) {
  return (Array.isArray(list) ? list : []).filter(w => w && /^[a-z0-9-]{1,40}$/i.test(str(w.id))).map(w => ({
    id: w.id, name: oneLine(w.name, 80).replace(/^=+|=+$/g, '').trim(), items: choices(strings(w.items).join('\n')), pcName: str(w.pcName)
  })).filter(w => w.name && w.items.length).slice(0, 60);
}

function readStore(saved) {
  const text = str(saved);
  if (!text) return { box: { base: '', data: '', settings: null }, wheels: new Map() };
  let box = null;
  try { box = JSON.parse(text); } catch (e) { return null; }
  if (!box || typeof box !== 'object' || typeof box.data !== 'string') return null;   // forme inconnue : on n'y touche pas
  return { box, wheels: PW.parseData(box.data) };
}
const writeStore = (box, wheels) => JSON.stringify(Object.assign({}, box, { data: PW.serialize(wheels) }));
// Les roues qui s'échangent : avec des choix, hors « Ma bibliothèque ».
const shared = wheels => [...wheels].filter(([name, items]) => items.length && !isLibraryWheel(name));

function cleanMemory(m) {
  const known = Object.create(null), seen = Object.create(null);
  for (const [name, v] of Object.entries((m && m.known) || {})) if (v && /^[a-z0-9-]{1,40}$/i.test(str(v.id))) known[name] = { id: v.id, sig: str(v.sig) };
  for (const name of Object.keys((m && m.seen) || {})) seen[name] = 1;
  return { known, seen };
}

// Chaque roue garde son identifiant, même renommée sur le téléphone (mêmes choix, ancien nom disparu).
function identify(wheels, memory, makeId) {
  const ids = new Map(), used = new Set();
  const list = shared(wheels);
  for (const [name] of list) {
    const k = memory.known[name];
    if (k && !used.has(k.id)) { ids.set(name, k.id); used.add(k.id); }
  }
  for (const [name, items] of list) {
    if (ids.has(name)) continue;
    const sig = sigOf(items);
    const old = Object.keys(memory.known).find(n => !wheels.has(n) && memory.known[n].sig === sig && !used.has(memory.known[n].id));
    const id = old ? memory.known[old].id : makeId();
    ids.set(name, id);
    used.add(id);
  }
  return ids;
}

// Ce que le téléphone envoie au PC.
function wheelList(saved, memory, makeId) {
  const store = readStore(saved), mem = cleanMemory(memory);
  if (!store) return { list: [], memory: mem };
  const ids = identify(store.wheels, mem, makeId);
  const list = shared(store.wheels).slice(0, 60).map(([name, items]) => ({ id: ids.get(name), name, items: items.slice(0, 500) }));
  for (const w of list) if (!has(mem.known, w.name)) mem.known[w.name] = { id: w.id, sig: '' };
  return { list, memory: mem };
}

// Ce que le PC a répondu : mêmes noms et mêmes roues des deux côtés, sans doublon ; rien n'est effacé sur le téléphone.
function applyWheels(saved, memory, pack, makeId) {
  const store = readStore(saved), mem = cleanMemory(memory);
  if (!store) return { saved, memory: mem, changed: false, added: 0 };
  let wheels = store.wheels;
  const pcList = (Array.isArray(pack && pack.wheels) ? pack.wheels : [])
    .filter(w => w && str(w.name)).map(w => ({ name: oneLine(w.name, 80), items: choices(strings(w.items).join('\n')) }))
    .filter(w => w.name && w.items.length && !isLibraryWheel(w.name));
  const pc = new Map(pcList.map(w => [w.name, w.items]));
  const fresh = !shared(wheels).length;   // rien ici (première fois, ou roue réinitialisée) : tout vient du PC
  const ids = identify(wheels, mem, makeId);
  let changed = false, added = 0;
  const rename = (from, to) => {
    if (from === to || wheels.has(to) || !wheels.has(from)) return false;
    wheels = new Map([...wheels].map(([n, items]) => (n === from ? [to, items] : [n, items])));
    ids.set(to, ids.get(from));
    ids.delete(from);
    if (has(mem.known, from)) { mem.known[to] = mem.known[from]; delete mem.known[from]; }
    delete mem.seen[from];   // ce nom n'a pas été supprimé : la roue du PC qui le porte peut arriver
    changed = true;
    return true;
  };
  const updates = (pack && pack.wheelUpdates) || {}, links = (pack && pack.wheelLinks) || {};
  // 1. choix modifiés sur le PC
  for (const [name, id] of ids) {
    if (!has(updates, id)) continue;
    const next = choices(strings(updates[id]).join('\n'));
    if (next.length && sigOf(next) !== sigOf(wheels.get(name))) { wheels.set(name, next); changed = true; }
  }
  // 2. le nom que la roue porte sur le PC (« Films (mobile) » quand le PC avait déjà une autre « Films »)
  for (const [name, id] of [...ids]) if (has(links, id) && typeof links[id] === 'string') rename(name, oneLine(links[id], 80));
  // 3. les mêmes choix sous un autre nom sur le PC : renommée là-bas
  for (const [name, items] of shared(wheels)) {
    const sig = sigOf(items);
    if (pc.has(name) && sigOf(pc.get(name)) === sig) continue;
    const k = mem.known[name];
    const twin = pcList.find(p => !wheels.has(p.name) && sigOf(p.items) === sig && (p.name.startsWith(name + ' (') || (!pc.has(name) && !!k && k.sig === sig)));
    if (twin) rename(name, twin.name);
  }
  // 4. les roues du PC
  for (const p of pcList) {
    if (wheels.has(p.name)) {
      const items = wheels.get(p.name);
      if (sigOf(items) === sigOf(p.items)) continue;
      const k = mem.known[p.name];
      // pas touchée ici depuis le dernier échange (ou vide et jamais échangée) : les choix du PC
      if (items.length ? !!k && !!k.sig && sigOf(items) === k.sig : !mem.seen[p.name]) { wheels.set(p.name, p.items); changed = true; }
      continue;
    }
    if (mem.seen[p.name] && !fresh) continue;   // supprimée sur le téléphone : elle ne revient pas
    wheels.set(p.name, p.items);
    added++;
    changed = true;
  }
  const known = Object.create(null);
  for (const [name, items] of shared(wheels)) {
    const before = mem.known[name];
    const same = pc.has(name) && sigOf(pc.get(name)) === sigOf(items);
    known[name] = { id: ids.get(name) || (before && before.id) || makeId(), sig: same ? sigOf(items) : (before ? before.sig : '') };
    mem.seen[name] = 1;
  }
  for (const p of pcList) if (wheels.has(p.name)) mem.seen[p.name] = 1;
  return { saved: changed ? writeStore(store.box, wheels) : saved, memory: { known, seen: mem.seen }, changed, added };
}

// Les roues de la 0.0.2 passent dans la mémoire de la roue (une seule fois), avec leur identifiant.
function adoptWheels(saved, memory, old) {
  const store = readStore(saved), mem = cleanMemory(memory);
  const list = ownWheels(old);
  if (!store || !list.length) return { saved, memory: mem, changed: false };
  for (const w of list) {
    const wanted = w.pcName || w.name;
    let name = wanted;
    for (let n = 2; store.wheels.has(name) && sigOf(store.wheels.get(name)) !== sigOf(w.items); n++) name = wanted + ' (' + n + ')';
    store.wheels.set(name, w.items);
    mem.known[name] = { id: w.id, sig: w.pcName ? sigOf(w.items) : '' };
    if (w.pcName) mem.seen[name] = 1;
  }
  return { saved: writeStore(store.box, store.wheels), memory: mem, changed: true };
}

// La roue « Ma bibliothèque » et les jaquettes des cartes : les mêmes calculs que sur PC.
const libraryList = games => cardbox.libraryList(games);
const lookup = (names, games) => roucards.lookup(names, games);

// ---------- Multimédia ----------
// Ce qui est montré, dans l'ordre choisi. « prefs » : { order: [clé], show: {clé: oui/non}, open: {clé: 'app'|'firefox'} }.
function mediaList(platforms, pcMedia, sites, prefs) {
  const p = Object.assign({ order: [], show: {}, open: {} }, prefs);
  const pcHidden = new Set(strings(pcMedia && pcMedia.hidden));
  const all = platforms.map(x => ({ key: x.id, name: x.name, pkg: x.pkg, url: x.url, color: x.color, kind: 'platform' }))
    .concat(((pcMedia && pcMedia.custom) || []).map(x => ({ key: 'pc:' + x.url, name: x.name, url: x.url, kind: 'pc' })),
      (sites || []).map(x => ({ key: 'tel:' + x.url, name: x.name, url: x.url, kind: 'phone' })));
  const rank = key => { const i = p.order.indexOf(key); return i < 0 ? p.order.length : i; };
  return all.map((x, i) => Object.assign(x, {
    n: i,
    shown: Object.prototype.hasOwnProperty.call(p.show, x.key) ? !!p.show[x.key] : !pcHidden.has(x.key),
    // YouTube et les sites ajoutés : le site sans pub dans Firefox ; les autres : leur application.
    open: !x.pkg ? 'firefox' : p.open[x.key] === 'app' || p.open[x.key] === 'firefox' ? p.open[x.key] : x.key === 'youtube' ? 'firefox' : 'app'
  })).sort((a, b) => rank(a.key) - rank(b.key) || a.n - b.n);
}

// Un lien de publicité → les lignes à coller dans « Mes filtres » d'uBlock Origin.
function blockFilters(link) {
  let s = String(link || '').trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch (e) { return null; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!/^https?:$/.test(u.protocol) || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null;
  const from = u.searchParams.get('utm_source');
  const filters = ['||' + host + '^$popup,third-party'];
  if (from && /^[a-z0-9_.-]{1,40}$/i.test(from)) filters.push('||' + host + '^*utm_source=' + from + '$document');
  else if (u.pathname === '/' && !u.search) filters.push('||' + host + '^$document');
  return { host, filters };
}

// ---------- les cartes et les boosters ----------
const emptyCards = () => ({ cards: cardbox.empty(), booster: null, pending: [], acked: [] });
const copy = v => JSON.parse(JSON.stringify(v));

function repair(state) {
  const s = state && typeof state === 'object' ? state : {};
  return {
    cards: s.cards && typeof s.cards === 'object' && s.cards.cards ? s.cards : cardbox.empty(),
    booster: s.booster && typeof s.booster === 'object' ? s.booster : null,
    pending: Array.isArray(s.pending) ? s.pending.filter(b => b && b.id && Array.isArray(b.cards)) : [],
    acked: strings(s.acked).slice(-2000)
  };
}

// La collection montrée : celle du PC, plus les boosters ouverts ici et pas encore arrivés sur le PC.
function shownCards(state) {
  const data = copy(state.cards);
  delete data.phone;
  return cardbox.addBoosters(data, state.pending).data;
}

function boosterStatus(state, now) {
  state.booster = cardbox.boosterState(state.booster, now);
  return cardbox.boosterStatus(state.booster, now);
}

// Versions de test (le dernier chiffre n'est pas 0) : à chaque nouvelle version, 8 boosters en réserve et le compte du jour
// remis à zéro, pour pouvoir tout vérifier (demandé). Une seule fois par version ; une version publique (x.y.0) ne donne rien.
function testBoosters(state, prefs, version, now) {
  if (!/^\d+\.\d+\.(?:[1-9]\d*(?:\.\d+)?|0\.[1-9]\d*)$/.test(String(version)) || prefs.boosted === version) return false;
  prefs.boosted = version;
  state.booster = { stock: 8, nextAt: now + 3600000, day: '', opened: 0, bonus: cardbox.TEST_EXTRA };
  return true;
}

// pick(n) : un entier au hasard dans [0, n[.
function openBooster(state, games, now, pick) {
  const data = shownCards(state);
  data.booster = state.booster;
  const r = cardbox.openBooster(data, games, now, pick);
  if (!r.ok) return { ok: false, reason: r.reason, status: r.status };
  state.booster = r.data.booster;
  let id = 'tel-';
  for (let i = 0; i < 24; i++) id += '0123456789abcdef'[pick(16)];
  state.pending.push({
    id, at: new Date(now).toISOString(),
    cards: r.cards.map(c => {
      const kept = r.data.cards[roucards.key(c.name)] || {};
      return { title: c.name, rarity: c.rarity, cover: kept.cover || '', launchers: kept.launchers || [] };
    })
  });
  return { ok: true, cards: cardbox.details(r.data, games, r.cards), status: r.status };
}

// Après un échange : la collection du PC S'AJOUTE à celle du téléphone (1.4.13). Avant, elle la remplaçait : avec deux PC, chaque synchro effaçait les cartes
// venues de l'autre. Pour une même carte, on garde le plus grand nombre d'exemplaires. Les boosters que le PC a bien reçus ne sont plus à envoyer.
function received(state, pack) {
  const acked = new Set(strings(state.acked).concat(strings(pack && pack.ack)));
  state.acked = [...acked].slice(-2000);
  state.pending = state.pending.filter(b => !acked.has(b.id));
  // 2.0.1 : d'un autre appareil Android : ses boosters pas encore arrivés sur un PC rejoignent les nôtres (le PC ne compte chacun qu'une fois).
  const have = new Set(state.pending.map(b => b.id));
  for (const b of (Array.isArray(pack && pack.pending) ? pack.pending : []).slice(0, 500)) {
    if (!b || typeof b.id !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(b.id) || !Array.isArray(b.cards) || have.has(b.id) || acked.has(b.id)) continue;
    state.pending.push({ id: b.id, at: str(b.at), cards: b.cards.slice(0, 10).filter(c => c && typeof c === 'object') });
    have.add(b.id);
  }
  state.cards = cardbox.merge(state.cards, pack && pack.cards).data;
  return state;
}

// Les pochettes du classeur, dans le même ordre que sur PC.
function binder(state, games) {
  return cardbox.view(shownCards(state), games).slots;
}

// Les cartes à montrer. filter : 'all', 'got', 'miss' ou 'r:<rareté>' ; sort : voir SORTS (les mêmes que sur PC).
function showCards(slots, filter, sort) {
  const rarity = /^r:/.test(filter) ? filter.slice(2) : '';
  const base = rarity ? slots.filter(x => x.counts[rarity] > 0) : slots.slice();
  return CARDS.select(base, rarity ? 'all' : filter, sort, R.index);
}

// fetch : un premier tour qui ne fait que lire le PC (ses roues), sans rien envoyer.
const demand = (state, version, wheels, fetch) => ({ app: 'omni-android', v: 1, version, boosters: fetch ? [] : state.pending, cards: fetch ? undefined : cardbox.clean(state.cards), wheels: fetch ? [] : (wheels || []).map(w => ({ id: w.id, name: w.name, items: w.items })) });

// 2.0.1 : entre deux appareils Android (celui-ci affiche le QR code, l'autre le scanne). La réponse a la même forme que celle du PC
// (core/phonesync.js) ; la liste de jeux ne part que si elle est plus récente que celle d'en face.
function hostPack({ library: lib, libAt, state, wheels, lectures, choices, version }) {
  const newer = !!lib && String(lib.at || '') > String(libAt || '');
  return {
    app: 'omni-gaming', kind: 'phone', v: 1, host: 'android', version, at: lib ? str(lib.at) : '',
    games: newer ? lib.games : [], cats: newer ? lib.cats || [] : [], media: newer ? lib.media : undefined,
    skip: newer ? [] : ['games', 'cats', 'media'],
    wheels: wheels || [], wheelLinks: {}, wheelUpdates: {}, cards: cardbox.clean(state.cards), ack: state.acked || [], pending: state.pending,
    lectures, choix: choices || []
  };
}
// Les fichiers « Choix de mes PC » des deux appareils : un par nom, le plus récent gagne.
function mergeChoices(mine, theirs) {
  const byName = new Map();
  for (const f of (Array.isArray(mine) ? mine : []).concat(Array.isArray(theirs) ? theirs : [])) {
    if (!f || typeof f.name !== 'string' || !f.name || f.name.length > 60) continue;
    const old = byName.get(f.name);
    if (!old || String(f.at || '') > String(old.at || '')) byName.set(f.name, f);
  }
  return [...byName.values()].slice(0, 40);
}

module.exports = {
  hostPack, mergeChoices,
  library, keepSkipped, images, search, collections, KINDS, KEY_WHEELS, ownWheels, wheelList, applyWheels, adoptWheels, libraryList, lookup, showCards, SORTS: CARDS.SORTS, mediaList, blockFilters,
  emptyCards, repair, shownCards, boosterStatus, testBoosters, openBooster, received, binder, demand,
  rarity: R, key: roucards.key, isHttps, fold, pickUpdate: APK.pick, radio: RADIO
};
