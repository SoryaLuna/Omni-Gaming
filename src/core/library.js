'use strict';
const crypto = require('crypto');
const { normalizeTitle, colorFor } = require('./normalize');
const { canonicalLauncher } = require('./launchers');
const { canonicalGenres } = require('./genres');

// Protocoles de lancement autorisés (liens que les launchers savent ouvrir).
const LAUNCH_PROTOCOLS = ['steam:', 'com.epicgames.launcher:', 'uplay:', 'origin2:', 'link2ea:', 'battlenet:', 'goggalaxy:', 'amazon-games:', 'ms-windows-store:', 'heroic:', 'lutris:', 'itch:'];

function emptyLibrary() {
  return { version: 2, games: [] };
}

function mergeList(a, b) {
  const base = Array.isArray(a) ? a : [];
  const out = base.slice();
  const seen = new Set(base.map(x => String(x).toLowerCase()));
  for (const x of Array.isArray(b) ? b : []) {
    const t = String(x == null ? '' : x).trim();
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out;
}

function toList(value) {
  if (Array.isArray(value)) return mergeList([], value);
  return mergeList([], String(value == null ? '' : value).split(/[;,|]/));
}

// ---------- Deux couches d'informations ----------
// game.raw  : infos brutes venues des boutiques et bases externes (Steam…). Elles sont réécrites à chaque
//             synchronisation et ne contiennent jamais tes modifications.
// game.user : seulement ce que TU as modifié à la main. Jamais écrasé par une synchronisation.
// Les champs « à plat » (game.genres, game.description…) sont ce qui s'affiche : ta version si elle existe, sinon la brute.
const META_LISTS = ['genres', 'tags', 'categories', 'developers', 'publishers'];
const META_TEXT = ['releaseDate', 'description', 'cover', 'coverFallback'];
const META_FIELDS = META_LISTS.concat(META_TEXT);
const emptyFor = f => (META_LISTS.includes(f) ? [] : '');
const cloneValue = v => (Array.isArray(v) ? v.slice() : (v == null ? '' : v));

// Anciennes bibliothèques (sans couches) : ce qui avait été modifié à la main passe dans « user », le reste dans « raw ».
function ensureLayers(game) {
  if (game.raw && typeof game.raw === 'object' && game.user && typeof game.user === 'object') return game;
  const old = game.userEdited && typeof game.userEdited === 'object' ? game.userEdited : {};
  game.raw = {};
  game.user = {};
  for (const f of META_FIELDS) {
    const v = game[f];
    if (old[f]) { game.user[f] = cloneValue(v); game.raw[f] = emptyFor(f); }
    else game.raw[f] = v === undefined ? emptyFor(f) : cloneValue(v);
  }
  return game;
}

// Recalcule les champs affichés à partir des deux couches.
function recompute(game) {
  ensureLayers(game);
  for (const f of META_FIELDS) {
    game[f] = Object.prototype.hasOwnProperty.call(game.user, f) ? cloneValue(game.user[f]) : cloneValue(game.raw[f] === undefined ? emptyFor(f) : game.raw[f]);
  }
  game.userEdited = {};
  for (const f of Object.keys(game.user)) game.userEdited[f] = true; // compatibilité : même information, ancienne forme
  return game;
}

// 1.3.12 (audit B5) : un seul jeu abîmé dans le fichier (écrit à la main, disque défaillant) empêchait Omni de démarrer. Ce qui peut être réparé l'est,
// le reste est retiré (l'appelant garde une copie du fichier). Renvoie le nombre de jeux retirés.
const isPlain = x => !!x && typeof x === 'object' && !Array.isArray(x);
function repair(lib) {
  const before = lib.games.length;
  lib.games = lib.games.filter(g => {
    if (!isPlain(g) || !Array.isArray(g.sources)) return false;
    const title = typeof g.title === 'string' ? g.title : Number.isFinite(g.title) ? String(g.title) : '';
    if (!title.trim()) return false;
    const sources = g.sources.filter(isPlain);
    if (g.sources.length && !sources.length) return false;
    g.title = title;
    g.sources = sources;
    for (const s of sources) {
      if (typeof s.launcher !== 'string') s.launcher = '';
      if (typeof s.externalId !== 'string') s.externalId = s.externalId == null ? '' : String(s.externalId);
    }
    if (typeof g.id !== 'string' || !g.id) g.id = crypto.randomUUID();
    if (typeof g.key !== 'string') g.key = normalizeTitle(title);
    return true;
  });
  return before - lib.games.length;
}

function migrate(lib) {
  for (const g of lib.games || []) recompute(g);
  lib.version = 2;
  return lib;
}

function sameList(a, b) {
  const n = x => (Array.isArray(x) ? x : []).map(v => String(v).trim().toLowerCase()).filter(Boolean).sort().join('|');
  return n(a) === n(b);
}

function findGame(lib, query) {
  if (query.externalId) {
    const byId = lib.games.find(g => g.sources.some(s => s.launcher === query.launcher && s.externalId === query.externalId));
    if (byId) return byId;
  }
  return lib.games.find(g => g.key === query.key) || null;
}

const SOURCE_FIELDS = ['installed', 'hours', 'lastPlayed', 'installPath', 'exe', 'args', 'launchUri', 'watchExe', 'installUri', 'storeUrl', 'legendaryApp', 'achievements', 'acquiredAt', 'updateAvailable', 'detectedBy', 'altLaunchUri', 'sizeOnDisk'];
// Provenance du jeu (Steam Famille…) : origin = 'owned' | 'family', ownerId = compte propriétaire. Un choix fait à la main dans la fiche (originManual) n'est jamais écrasé.
const ORIGIN_FIELDS = ['origin', 'ownerId'];
const STORE_HOSTS = ['store.steampowered.com', 'store.epicgames.com', 'www.gog.com'];
// 1.0 : itch.io : la page d'un jeu est sur le domaine de son auteur (« auteur.itch.io »).
const isStoreHost = (h) => STORE_HOSTS.includes(h) || h === 'itch.io' || /^[a-z0-9-]{1,63}\.itch\.io$/.test(String(h || ''));
const LIST_FIELDS = ['genres', 'tags', 'categories'];

// Les informations reçues (boutiques, bases externes) vont toujours dans la couche « brute » : elles restent à jour,
// mais n'écrasent jamais tes modifications. Aucune source (launcher) n'est créée ni modifiée ici.
function applyRaw(game, inc) {
  ensureLayers(game);
  for (const f of LIST_FIELDS) {
    if (inc[f]) {
      const incoming = f === 'genres' ? canonicalGenres(toList(inc[f])) : toList(inc[f]);
      game.raw[f] = mergeList(game.raw[f], incoming);
    }
  }
  game.raw.developers = mergeList(game.raw.developers, inc.developers);
  game.raw.publishers = mergeList(game.raw.publishers, inc.publishers);
  for (const f of ['releaseDate', 'description', 'cover', 'coverFallback']) {
    if (inc[f] && !game.raw[f]) game.raw[f] = inc[f];
  }
  recompute(game);
  return game;
}

// Ajoute un jeu, ou le rattache à un jeu déjà présent (même identifiant ou même titre).
function upsert(lib, inc, nowIso) {
  const now = nowIso || new Date().toISOString();
  const title = String(inc.title == null ? '' : inc.title).trim();
  const key = normalizeTitle(title);
  if (!key) return null;
  const launcher = canonicalLauncher(inc.launcher);
  const externalId = inc.externalId != null && String(inc.externalId) !== '' ? String(inc.externalId) : '';

  let game = findGame(lib, { launcher, externalId, key });
  let created = false;
  if (!game) {
    game = {
      id: crypto.randomUUID(), title, key, sources: [],
      genres: [], tags: [], categories: [], developers: [], publishers: [],
      releaseDate: '', description: '', cover: '', coverFallback: '',
      raw: { genres: [], tags: [], categories: [], developers: [], publishers: [], releaseDate: '', description: '', cover: '', coverFallback: '' },
      user: {},
      color: colorFor(key), favorite: false, notes: '', userEdited: {}, meta: {},
      addedAt: inc.addedAt || now, updatedAt: now, lastLaunchedAt: null
    };
    lib.games.push(game);
    created = true;
  }

  let src = game.sources.find(s => s.launcher === launcher &&
    (externalId ? s.externalId === externalId : (!s.externalId && !!inc.exe && s.exe === inc.exe)));
  // Une source du même launcher importée sans identifiant (fichier Playnite, ajout à la main) est complétée.
  if (!src && externalId) {
    src = game.sources.find(s => s.launcher === launcher && !s.externalId && !s.exe);
    if (src) src.externalId = externalId;
  }
  let sourceCreated = false;
  if (!src) {
    src = { launcher, externalId, installed: false, hours: 0, lastPlayed: null, installPath: '', exe: '', args: '', launchUri: '' };
    game.sources.push(src);
    sourceCreated = true;
  }
  for (const f of SOURCE_FIELDS) {
    if (inc[f] !== undefined && inc[f] !== null) src[f] = inc[f];
  }
  if (!src.originManual) for (const f of ORIGIN_FIELDS) { if (inc[f] !== undefined && inc[f] !== null) src[f] = inc[f]; }

  applyRaw(game, inc);
  if (inc.favorite === true) game.favorite = true;
  game.updatedAt = now;
  return { game, created, sourceCreated };
}

const STATUSES = ['todo', 'playing', 'done', 'dropped'];

function updateGame(lib, id, patch, nowIso) {
  const game = lib.games.find(g => g.id === id);
  if (!game) return null;
  const p = patch || {};
  if (typeof p.title === 'string' && p.title.trim()) {
    game.title = p.title.trim();
    game.key = normalizeTitle(game.title);
  }
  ensureLayers(game);
  for (const f of LIST_FIELDS.concat(['developers', 'publishers'])) {   // studio / éditeur : modifiables dans la fiche, comme les genres
    if (p[f] !== undefined) {
      const v = f === 'genres' ? canonicalGenres(toList(p[f])) : toList(p[f]);
      if (sameList(v, game.raw[f])) delete game.user[f]; // identique à l'original : rien à retenir
      else game.user[f] = v;
    }
  }
  for (const f of ['description', 'releaseDate']) {
    if (typeof p[f] === 'string') {
      if (p[f] === (game.raw[f] || '')) delete game.user[f];
      else game.user[f] = p[f];
    }
  }
  // « Rétablir les infos d'origine » : on supprime ta modification, l'information brute réapparaît.
  if (Array.isArray(p.reset)) for (const f of p.reset) { if (META_FIELDS.includes(f)) delete game.user[f]; }
  recompute(game);
  if (typeof p.favorite === 'boolean') game.favorite = p.favorite;
  if (typeof p.notes === 'string') game.notes = p.notes;
  // 1.1.3 : suivi (« À jouer », « Terminé »…) et jaquette choisie par toi (petite image intégrée, jamais une adresse).
  if (typeof p.status === 'string') { if (STATUSES.includes(p.status)) game.status = p.status; else delete game.status; }
  if (typeof p.customCover === 'string') { if (/^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/=]+$/.test(p.customCover) && p.customCover.length < 600000) game.customCover = p.customCover; else delete game.customCover; }
  // Date d'achat (AAAA-MM-JJ, vraie date) et saga : renseignées à la main dans la fiche.
  if (typeof p.purchasedAt === 'string') {
    const d = p.purchasedAt.trim();
    if (d === '') game.purchasedAt = '';
    else if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      let ok = false;
      try { ok = new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d; } catch (e) { ok = false; }   // « 2024-13-45 » n'existe pas
      if (ok) game.purchasedAt = d;
    }
  }
  if (typeof p.sagaName === 'string') game.sagaName = p.sagaName.trim().slice(0, 80);
  // 1.0 : « C'est un logiciel » (outil, logiciel de création…) : true / false = choix fait à la main, null = on revient à la détection automatique par genre.
  if (typeof p.software === 'boolean') game.software = p.software;
  else if (p.software === null) delete game.software;
  game.updatedAt = nowIso || new Date().toISOString();
  return game;
}

function updateSource(lib, id, index, patch) {
  const game = lib.games.find(g => g.id === id);
  const src = game && game.sources[index];
  if (!src) return null;
  const p = patch || {};
  if (p.hours !== undefined) {
    const h = Number(String(p.hours).replace(',', '.'));
    if (Number.isFinite(h) && h >= 0) {
      src.hours = Math.round(h * 10) / 10;
      if ((Number(src.localHours) || 0) > src.hours) src.localHours = 0;   // ta valeur fait foi : le temps mesuré plus grand ne la masque pas
    }
  }
  // Provenance (Steam Famille…) : un choix à la main n'est jamais écrasé par la synchronisation ; « '' » revient à la détection automatique.
  if (p.origin === 'family' || p.origin === 'owned') { src.origin = p.origin; src.originManual = true; }
  else if (p.origin === '') { delete src.originManual; }
  if (typeof p.exe === 'string') src.exe = p.exe.trim();
  if (typeof p.args === 'string') src.args = p.args;
  if (typeof p.env === 'string') { if (p.env.trim()) src.env = p.env.trim().slice(0, 1000); else delete src.env; }   // 1.1.3 : options de lancement Linux
  if (typeof p.installed === 'boolean') src.installed = p.installed;
  if (typeof p.installedManual === 'boolean') { if (p.installedManual) src.installedManual = true; else delete src.installedManual; }   // 0.40.3 : « installé » indiqué à la main
  return src;
}

function removeGame(lib, id) {
  const before = lib.games.length;
  lib.games = lib.games.filter(g => g.id !== id);
  return lib.games.length < before;
}

function removeSource(lib, id, index) {
  const game = lib.games.find(g => g.id === id);
  if (!game || !game.sources[index]) return false;
  game.sources.splice(index, 1);
  if (game.sources.length === 0) removeGame(lib, id);
  return true;
}

function splitArgs(text) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

// Mettre à jour : Omni Gaming n'installe rien lui-même, il ouvre le launcher du jeu à l'endroit où ses mises à jour se lancent (Steam :
// page « Téléchargements » ; GOG : fiche du jeu dans Galaxy ; les autres : le launcher). Seulement pour un jeu installé.
// Un jeu Epic installé par Omni Gaming (Legendary) est inconnu du launcher Epic : pas de lien.
const UPDATE_LAUNCHERS = ['Steam', 'Epic', 'GOG', 'Amazon', 'EA', 'Ubisoft', 'Battle.net', 'Xbox'];
function updateCommand(src) {
  if (!src || !src.installed) return null;
  if (src.omniInstalled) return null;   // 1.0.1 (test) : installé par Omni Gaming : pas de launcher à ouvrir pour la mise à jour
  switch (src.launcher) {
    case 'Steam': return { type: 'uri', uri: 'steam://nav/downloads' };
    case 'Epic': return src.legendaryApp ? null : { type: 'uri', uri: 'com.epicgames.launcher://' };
    case 'GOG': return { type: 'uri', uri: /^\d{1,20}$/.test(String(src.externalId || '')) ? 'goggalaxy://openGameView/' + src.externalId : 'goggalaxy://' };
    case 'Amazon': return { type: 'uri', uri: 'amazon-games://' };
    case 'EA': return { type: 'uri', uri: 'origin2://library/open' };
    case 'Ubisoft': return { type: 'uri', uri: 'uplay://' };
    case 'Battle.net': return { type: 'uri', uri: 'battlenet://' };
    case 'Xbox': return { type: 'uri', uri: 'ms-windows-store://downloadsandupdates' };
    default: return null;
  }
}

// Décide comment lancer (ou installer, ou mettre à jour) une source de jeu.
function launchCommand(src, mode) {
  if (!src) return null;
  if (mode === 'update') return updateCommand(src);
  const wantInstall = mode === 'install';
  if (src.launcher === 'Steam' && /^\d+$/.test(src.externalId || '')) {
    return { type: 'uri', uri: 'steam://' + (wantInstall ? 'install/' : 'rungameid/') + src.externalId };
  }
  if (wantInstall) {
    if (src.launcher === 'EA' && !src.installed) return { type: 'uri', uri: 'origin2://library/open' };   // 0.28 : voir weblibs.EA_LIBRARY_URI (l'ancien lien d'un jeu précis est refusé par l'appli EA)
    if (!src.installed && src.installUri) {
      const p = /^([a-z0-9.+-]+:)/i.exec(src.installUri);
      if (p && LAUNCH_PROTOCOLS.includes(p[1].toLowerCase())) return { type: 'uri', uri: src.installUri };
    }
    return null;
  }
  // 0.40.3 : un fichier choisi à la main pour un jeu marqué « installé à la main » est lancé tel quel (le lien du launcher ne le connaît pas forcément).
  if (src.installedManual && src.installed && src.exe) return { type: 'exe', exe: src.exe, args: splitArgs(src.args) };
  // 1.2.13 (Linux) : jeu GOG repris sur le disque : lancé par le fichier que sa fiche désigne (le lien GOG Galaxy n'existe pas ici).
  if (src.adopted && src.installed && src.exe) return { type: 'exe', exe: src.exe, args: splitArgs(src.args) };
  // Jeu Epic installé par Omni Gaming (via Legendary) : le launcher Epic ne le connaît pas, même si le jeu
  // garde son lien de lancement du launcher (la synchronisation l'enregistre pour tous les jeux possédés).
  if (src.launcher === 'Epic' && src.legendaryApp && src.installed) return { type: 'legendary', app: src.legendaryApp };
  // 1.0.1 (test) : un jeu Amazon installé par Omni Gaming (Nile) se lance par Nile (le lien « amazon-games:// » dépend de l'application Amazon Games).
  if (src.launcher === 'Amazon' && src.nileApp && src.installed) return { type: 'nile', app: src.nileApp };
  // 1.1 (Linux) : un jeu vu par Faugus Launcher se lance par « faugus-launcher --game <identifiant> » (voir service.launch) ; « faugus:run/… » est un repère interne, jamais ouvert comme lien.
  if (src.installed && src.detectedBy === 'faugus' && typeof src.altLaunchUri === 'string') {
    const f = /^faugus:run\/([A-Za-z0-9_][A-Za-z0-9_.-]{0,79})$/.exec(src.altLaunchUri);
    if (f) return { type: 'faugus', gameid: f[1] };
  }
  // 0.40.3 (Linux) : un jeu vu par Heroic ou par Lutris se lance par leur lien (« heroic://launch… », « lutris:rungameid/… »), pas par le launcher d'origine.
  if (src.installed && src.altLaunchUri && (src.detectedBy === 'heroic' || src.detectedBy === 'lutris')
      && /^(?:heroic:\/\/launch\?appName=[A-Za-z0-9_.%:-]{1,200}&runner=(?:legendary|gog|nile|sideload)|lutris:rungameid\/\d{1,9})$/.test(src.altLaunchUri)) {
    return { type: 'uri', uri: src.altLaunchUri };
  }
  if (src.launchUri) {
    const proto = /^([a-z0-9.+-]+:)/i.exec(src.launchUri);
    if (proto && LAUNCH_PROTOCOLS.includes(proto[1].toLowerCase())) return { type: 'uri', uri: src.launchUri };
    return null;
  }
  if (src.exe) return { type: 'exe', exe: src.exe, args: splitArgs(src.args) };
  return null;
}

function steamStorePage(src) {
  return src && src.launcher === 'Steam' && /^\d+$/.test(src.externalId || '')
    ? 'https://store.steampowered.com/app/' + src.externalId
    : null;
}

// Page boutique d'une source : Steam (calculée), ou une adresse enregistrée sur une boutique connue.
function storePage(src) {
  const steamUrl = steamStorePage(src);
  if (steamUrl) return steamUrl;
  if (!src || !src.storeUrl) return null;
  try {
    const u = new URL(src.storeUrl);
    return u.protocol === 'https:' && isStoreHost(u.hostname) ? u.toString() : null;
  } catch (e) {
    return null;
  }
}

module.exports = {
  emptyLibrary, repair, migrate, ensureLayers, recompute, applyRaw, META_FIELDS, mergeList, toList, upsert, updateGame, updateSource, removeGame, removeSource,
  launchCommand, updateCommand, UPDATE_LAUNCHERS, steamStorePage, storePage, splitArgs, LAUNCH_PROTOCOLS, STORE_HOSTS, isStoreHost
};
