'use strict';
// 1.1.4 (demandé) : cartes du « Booster » de la Roue des choix. Un choix de la roue qui porte le nom d'un jeu de la bibliothèque reçoit sa jaquette et ses genres.
const MAX_NAMES = 40;
const MAX_IMAGE = 4 * 1024 * 1024;
const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16' };

// Même nom malgré la casse, les accents, la ponctuation, « ™ » et les chiffres romains (« Final Fantasy XIV » = « final fantasy 14 »).
function key(name) {
  return String(name == null ? '' : name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[™®©]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
    .split(' ').map(w => (Object.prototype.hasOwnProperty.call(ROMAN, w) ? ROMAN[w] : w)).join(' ');
}

// Le jeu de la bibliothèque qui correspond à un choix : nom identique, sinon le seul jeu dont le nom commence par ce choix (« Final Fantasy 14 » → « … Online »).
function matchGame(name, games) {
  const k = key(name);
  if (!k || !Array.isArray(games)) return null;
  const all = games.filter(g => g && typeof g.title === 'string');
  const same = all.filter(g => key(g.title) === k);
  if (same.length) return same.find(g => g.cover || g.customCover) || same[0];
  if (k.length < 6) return null;
  const starts = all.filter(g => { const t = key(g.title); return t.startsWith(k + ' ') && !/^\d/.test(t.slice(k.length + 1)); });
  return starts.length && new Set(starts.map(g => key(g.title))).size === 1 ? starts[0] : null;
}

// Adresses d'images à essayer, dans l'ordre : la jaquette choisie par toi, puis celles des launchers.
function imageSources(g) {
  const out = [];
  if (g && /^data:image\/(jpeg|png);base64,/.test(g.customCover || '')) out.push(g.customCover);
  for (const u of [g && g.cover, g && g.coverFallback, g && g.meta && g.meta.header]) {
    if (typeof u === 'string' && /^https:\/\//.test(u) && !out.includes(u)) out.push(u);
  }
  return out;
}

// { nom du choix → { title, genres, sources } } pour les noms reconnus.
function lookup(names, games) {
  const out = Object.create(null);
  if (!Array.isArray(names)) return out;
  for (const n of names.slice(0, MAX_NAMES)) {
    if (typeof n !== 'string' || !n.trim() || n.length > 200) continue;
    const g = matchGame(n, games);
    if (g) out[n] = { title: g.title, genres: (Array.isArray(g.genres) ? g.genres : []).filter(x => typeof x === 'string').slice(0, 4), sources: imageSources(g) };
  }
  return out;
}

module.exports = { key, matchGame, imageSources, lookup, MAX_NAMES, MAX_IMAGE };
