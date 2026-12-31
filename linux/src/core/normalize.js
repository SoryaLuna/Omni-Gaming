'use strict';

function stripDiacritics(s) {
  return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

// Clé de comparaison pour repérer un même jeu sur plusieurs launchers.
// Exemple : « Étoile Morne™ » et « etoile morne » donnent la même clé.
function normalizeTitle(title) {
  let s = String(title == null ? '' : title);
  s = s.replace(/[™®©℠]/g, ' ');
  s = stripDiacritics(s).toLowerCase();
  s = s.replace(/&/g, ' and ');
  s = s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  s = s.replace(/^the /, '');
  return s.replace(/\s+/g, ' ');
}

// Texte « simple » pour la recherche (sans accents, en minuscules).
function foldText(s) {
  return stripDiacritics(String(s == null ? '' : s)).toLowerCase();
}

const PALETTE = ['#3B4A6B', '#6B3B4A', '#3F5F52', '#6B5A3B', '#4A3B6B', '#5F3F3F', '#3B5F6B', '#3F4A5F', '#5C4B6E', '#55603B', '#6B4B3B', '#3B6B5E'];

function colorFor(key) {
  let h = 0;
  const s = String(key || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// Mots de fin qu'on peut ignorer sans changer de jeu (« FINAL FANTASY XIV Online », « … Édition Deluxe »). Jamais un chiffre ni un numéro d'épisode.
const EDITION_WORDS = new Set(['online', 'edition', 'game', 'of', 'the', 'year', 'goty', 'definitive', 'complete', 'deluxe', 'ultimate', 'standard', 'gold', 'premium', 'enhanced', 'digital', 'launcher']);

// Mots d'un titre pour comparer deux écritures du même jeu : sans ce qui est entre parenthèses (« (XIVLauncher) »), sans ™ ®,
// sans le nom du créateur devant (« Tom Clancy's The Division » ~ « The Division »), sans accents ni ponctuation.
function titleWords(title) {
  let s = String(title == null ? '' : title);
  s = s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
  s = s.replace(/^\s*(?:[\p{L}\p{N}.]+\s+){0,2}[\p{L}\p{N}.]+['’]s\s+/u, '');   // « Tom Clancy's », « Sid Meier's », « Marvel's »
  return normalizeTitle(s).split(' ').filter(Boolean);
}

// Même jeu, écrit un peu différemment ? Oui si les mots sont identiques, ou si l'un a seulement en plus des mots d'édition (« Online », « Deluxe »…).
function sameGameLoose(a, b) {
  const x = titleWords(a), y = titleWords(b);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.some((w, i) => long[i] !== w)) return false;   // le plus court doit être le début du plus long
  return long.slice(short.length).every(w => EDITION_WORDS.has(w));
}

module.exports = { normalizeTitle, foldText, colorFor, stripDiacritics, titleWords, sameGameLoose };
