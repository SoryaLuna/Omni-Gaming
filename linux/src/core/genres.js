'use strict';
// Harmonise les genres venant de sources différentes (IGDB via Playnite, Steam en anglais ou en français)
// pour qu'un même genre n'apparaisse pas deux fois dans les filtres.
const { foldText } = require('./normalize');

const GENRE_MAP = {
  'action': ['Action'],
  'adventure': ['Aventure'], 'aventure': ['Aventure'],
  'indie': ['Indépendant'], 'independant': ['Indépendant'],
  'role playing rpg': ['RPG'], 'rpg': ['RPG'], 'jeu de role': ['RPG'], 'jeux de role': ['RPG'],
  'strategy': ['Stratégie'], 'strategie': ['Stratégie'],
  'turn based strategy tbs': ['Stratégie', 'Tour par tour'],
  'real time strategy rts': ['Stratégie', 'Temps réel'],
  'shooter': ['Tir'], 'tir': ['Tir'],
  'puzzle': ['Puzzle'], 'enigme': ['Puzzle'], 'enigmes': ['Puzzle'], 'reflexion': ['Puzzle'],
  'simulator': ['Simulation'], 'simulation': ['Simulation'],
  'platform': ['Plateforme'], 'platformer': ['Plateforme'], 'plateforme': ['Plateforme'],
  'arcade': ['Arcade'],
  'hack and slash beat em up': ['Hack and slash'],
  'racing': ['Course'], 'course': ['Course'],
  'point and click': ['Point-and-click'],
  'fighting': ['Combat'], 'combat': ['Combat'],
  'tactical': ['Tactique'], 'tactique': ['Tactique'],
  'sport': ['Sport'], 'sports': ['Sport'],
  'card board game': ['Cartes et plateau'],
  'visual novel': ['Visual novel'], 'roman visuel': ['Visual novel'],
  'music': ['Musique'], 'musique': ['Musique'],
  'moba': ['MOBA'], 'pinball': ['Flipper'], 'flipper': ['Flipper'],
  'quiz trivia': ['Quiz'],
  'casual': ['Occasionnel'], 'occasionnel': ['Occasionnel'], 'decontracte': ['Occasionnel'],
  'massively multiplayer': ['Massivement multijoueur'], 'massivement multijoueur': ['Massivement multijoueur'],
  'early access': ['Accès anticipé'], 'acces anticipe': ['Accès anticipé'],
  'free to play': ['Gratuit'], 'gratuit': ['Gratuit'], 'gratuit pour jouer': ['Gratuit'],
  'horror': ['Horreur'], 'horreur': ['Horreur'],
  'survival': ['Survie'], 'survie': ['Survie']
};

const FEATURE_MAP = {
  'single player': 'Solo', 'solo': 'Solo', 'un joueur': 'Solo',
  'multiplayer': 'Multijoueur', 'multi player': 'Multijoueur', 'multijoueur': 'Multijoueur',
  'co operative': 'Coop', 'co op': 'Coop', 'coop': 'Coop', 'cooperation': 'Coop', 'online co op': 'Coop', 'local co op': 'Coop',
  'split screen': 'Écran partagé', 'shared split screen': 'Écran partagé', 'ecran partage': 'Écran partagé',
  'massively multiplayer online mmo': 'MMO', 'mmo': 'MMO',
  'battle royale': 'Battle Royale'
};

const STATUS_MAP = {
  'playing': 'En cours', 'en cours': 'En cours',
  'plan to play': 'À faire', 'a jouer': 'À faire', 'a faire': 'À faire',
  'beaten': 'Terminé', 'completed': 'Terminé', 'termine': 'Terminé', 'fini': 'Terminé',
  'abandoned': 'Abandonné', 'abandonne': 'Abandonné',
  'on hold': 'En pause', 'en pause': 'En pause'
};

const key = (s) => foldText(s).replace(/&/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const x of list) {
    const k = String(x).toLowerCase();
    if (x && !seen.has(k)) { seen.add(k); out.push(x); }
  }
  return out;
}

// Genres : traduits et ramenés à un nom unique ; les genres inconnus sont gardés tels quels.
function canonicalGenres(list) {
  const out = [];
  for (const g of Array.isArray(list) ? list : []) {
    const t = String(g == null ? '' : g).trim();
    if (!t) continue;
    const m = GENRE_MAP[key(t)];
    if (m) out.push(...m); else out.push(t);
  }
  return dedupe(out);
}

// « Fonctionnalités » de Playnite -> catégories (seules celles connues sont gardées, le reste est du bruit).
function featuresToCategories(list) {
  const out = [];
  for (const f of Array.isArray(list) ? list : []) {
    const m = FEATURE_MAP[key(f)];
    if (m) out.push(m);
  }
  return dedupe(out);
}

function statusToCategory(name) {
  return STATUS_MAP[key(name)] || null;
}

module.exports = { canonicalGenres, featuresToCategories, statusToCategory };
