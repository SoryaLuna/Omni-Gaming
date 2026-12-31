'use strict';
// 1.4.2 (demandé) : les roues créées sur le téléphone arrivent dans la « Roue des choix » du PC, sans créer de doublons.
// Règles : une roue est « la même » quand elle a le même nom et les mêmes choix (l'ordre et les majuscules ne comptent pas).
// Rien n'est jamais supprimé sur le PC, et une roue modifiée sur le PC n'est pas écrasée par le téléphone.
const F = require('../shared/filter');

const KEY_WHEELS = 'roue_vierge_wheels_v1';   // la mémoire de la page de la roue
const KEY_LINKS = 'omni_phone_wheels_v1';     // quelle roue du PC vient de quelle roue du téléphone
const MAX_WHEELS = 60, MAX_ITEMS = 500;

const oneLine = (v, n) => String(v == null ? '' : v).replace(/[\r\n\u2028\u2029]+/g, ' ').trim().slice(0, n);
const isHeader = s => s.length >= 6 && s.startsWith('===') && s.endsWith('===');
const nameKey = n => F.fold(String(n)).replace(/\s+/g, ' ').trim();
const itemsKey = items => items.map(i => String(i).replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean).sort();
const listSig = items => JSON.stringify(itemsKey(items));
const isLibraryWheel = n => /^(ma bibliothèque|my library)/i.test(n);   // Omni la fabrique lui-même

// Ce que le téléphone envoie (ce n'est pas un fichier de confiance) → des roues propres.
function clean(list) {
  const out = [], ids = new Set();
  for (const w of Array.isArray(list) ? list : []) {
    if (out.length >= MAX_WHEELS) break;
    if (!w || typeof w.id !== 'string' || !/^[a-z0-9-]{1,40}$/i.test(w.id) || ids.has(w.id) || !Array.isArray(w.items)) continue;
    const name = oneLine(w.name, 80).replace(/^=+|=+$/g, '').trim();
    const items = w.items.filter(i => typeof i === 'string').map(i => oneLine(i, 200)).filter(i => i && !isHeader(i)).slice(0, MAX_ITEMS);
    if (!name || !items.length || isLibraryWheel(name)) continue;
    ids.add(w.id);
    out.push({ id: w.id, name, items });
  }
  return out;
}

// La mémoire de la page : { base, data: "=== Nom ===\nchoix…", settings }. On lit et on réécrit « data » comme la page le fait.
function parseData(data) {
  const wheels = new Map();
  let cur = null;
  for (const line of String(data).split('\n')) {
    const t = line.trim();
    if (isHeader(t)) {
      const name = t.slice(3, -3).trim();
      cur = name || null;
      if (cur && !wheels.has(cur)) wheels.set(cur, []);
    } else if (t && cur) wheels.get(cur).push(t);
  }
  return wheels;
}
const serialize = wheels => [...wheels].map(([n, items]) => '=== ' + n + ' ===\n' + items.join('\n')).join('\n') + '\n';

function readJson(text, fallback) {
  try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v : fallback; } catch (e) { return fallback; }
}

// Un nom libre : « Films », puis « Films (téléphone) », puis « Films (téléphone 2) »… (le mot est dans la langue d'Omni)
function freeName(wheels, wanted, word, except) {
  const taken = new Set([...wheels.keys()].filter(n => n !== except).map(nameKey));
  if (!taken.has(nameKey(wanted))) return wanted;
  for (let n = 1; ; n++) {
    const name = wanted.slice(0, 65) + ' (' + word + (n === 1 ? '' : ' ' + n) + ')';
    if (!taken.has(nameKey(name))) return name;
  }
}

// saved, savedLinks : les textes gardés par la page ; incoming : les roues du téléphone.
// → { saved, savedLinks, changed, added, updated, links: { idTél: nomPC }, updates: { idTél: choix à reprendre sur le téléphone } }
function merge(saved, savedLinks, incoming, word = 'mobile') {
  // Très ancienne forme : le texte des roues tel quel. Forme inconnue : on ne touche à rien.
  const box = readJson(saved, { base: '', settings: null, data: String(saved || '') });
  const links = readJson(savedLinks, {});
  const links0 = JSON.stringify(links);
  const out = { links: {}, updates: {}, added: 0, updated: 0 };
  if (typeof box.data !== 'string') return Object.assign(out, { saved, savedLinks, changed: false, linksChanged: false });
  const wheels = parseData(box.data);
  // name : la roue du PC ; phone / items : la roue du téléphone telle qu'elle sera après cet échange ; c : la roue du PC après cet échange.
  const put = (id, name, phone, items) => {
    links[id] = { name, n: nameKey(phone), p: listSig(items), c: listSig(wheels.get(name)) };
    out.links[id] = name;
  };
  for (const w of clean(incoming)) {
    const k = nameKey(w.name), mine = listSig(w.items);
    const sameName = n => nameKey(n) === k || nameKey(n).startsWith(k + ' (' + nameKey(word));
    const same = [...wheels].find(([n, items]) => sameName(n) && listSig(items) === mine);
    if (same) { put(w.id, same[0], w.name, w.items); continue; }   // déjà là : pas de doublon
    const link = Object.prototype.hasOwnProperty.call(links, w.id) ? links[w.id] : null;
    const old = link && typeof link.name === 'string' ? wheels.get(link.name) : undefined;
    const pcUntouched = !!old && listSig(old) === link.c;
    if (link && link.p === mine && link.n === k) {   // pas touchée sur le téléphone depuis le dernier échange
      if (old && !pcUntouched) {   // modifiée sur le PC : le téléphone reprend les choix du PC
        out.updates[w.id] = old.slice(0, MAX_ITEMS);
        put(w.id, link.name, w.name, old);
      } else if (old) out.links[w.id] = link.name;
      continue;   // supprimée sur le PC : elle reste supprimée
    }
    if (pcUntouched) {   // modifiée sur le téléphone seulement : elle remplace l'ancienne (même place dans la liste)
      const name = freeName(wheels, w.name, word, link.name);
      const next = [...wheels].map(([n, items]) => (n === link.name ? [name, w.items] : [n, items]));
      wheels.clear();
      for (const [n, items] of next) wheels.set(n, items);
      out.updated++;
      put(w.id, name, w.name, w.items);
      continue;
    }
    const name = freeName(wheels, w.name, word);
    wheels.set(name, w.items);
    out.added++;
    put(w.id, name, w.name, w.items);
  }
  out.changed = !!(out.added || out.updated);
  out.saved = out.changed ? JSON.stringify(Object.assign({}, box, { data: serialize(wheels) })) : saved;
  out.savedLinks = JSON.stringify(links);
  out.linksChanged = out.savedLinks !== links0;
  return out;
}

module.exports = { merge, clean, parseData, serialize, KEY_WHEELS, KEY_LINKS };
