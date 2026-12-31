'use strict';
// Export / import d’Omni (comme dans Heroic) : un fichier .zip dont on choisit les parties.
// Ce module ne touche à aucun fichier : il fabrique le contenu du zip et lit un zip. Le service s'occupe du disque.

const radioCore = require('./radio');
const lib = require('./library');
const { createZip, readZip } = require('./zip');

const FORMAT = 1;
const APP = 'Omni Gaming';   // identifiant interne des sauvegardes : ne change pas (relu aussi par les anciennes versions)
const NAME = 'Omni';          // nom affiché
const OLD_APP_NAMES = ['Ma Ludothèque'];   // sauvegardes faites avant le changement de nom (0.16) : toujours acceptées

// Les parties proposées, dans l'ordre d'affichage. `sensitive` : contient des identifiants de connexion.
const PARTS = [
  { id: 'general', label: 'Paramètres généraux', description: 'Le thème, les cases cochées dans « Options » (mise à jour des outils, rappels…).', defaultOn: true },
  { id: 'gameSettings', label: 'Paramètres des jeux', description: 'Pour chaque jeu : tes favoris, tes notes, tes modifications d\'infos, le fichier à lancer et les options de lancement.', defaultOn: true },
  { id: 'playtime', label: 'Temps de jeu et historique', description: 'Les heures jouées et la date de la dernière partie, jeu par jeu.', defaultOn: true },
  { id: 'login', label: 'Connexion aux boutiques', description: 'Les sessions Epic, GOG et Amazon, et ta clé API Steam. ATTENTION : ces données donnent accès à tes comptes, ne partage jamais ce fichier. Les sessions des sites (Steam, Battle.net, EA…) ne se transportent pas : il faudra s\'y reconnecter.', defaultOn: false, sensitive: true },
  { id: 'library', label: 'Jeux installés et bibliothèque', description: 'La liste de tes jeux avec leurs launchers et leurs infos (genres, descriptions). Les jeux installés seront re-détectés à la prochaine synchronisation.', defaultOn: true },
  { id: 'sideloaded', label: 'Jeux ajoutés à la main', description: 'Les jeux que tu as ajoutés toi-même, avec leur fichier à lancer.', defaultOn: true },
  { id: 'wine', label: 'Versions Wine / Proton', description: 'Sans objet sous Windows : Omni n\'utilise pas Wine ni Proton.', available: false },
  { id: 'categories', label: 'Catégories personnalisées', description: 'Les catégories que tu as données à tes jeux (Solo, Coop, À faire…).', defaultOn: true },
  { id: 'cards', label: 'Collection de cartes', description: 'Les cartes obtenues dans les boosters de la Roue des choix (1.3.3).', defaultOn: true }
];

const SETTINGS_EXPORTED = ['energySaver', 'autoSyncAfterGame', 'shortcutOnInstall', 'theme', 'consoleTheme', 'customTheme', 'themeDots', 'autoEnrich', 'toolsAutoUpdate', 'toolsAutoInstall', 'steamDlRestart', 'electronAutoUpdate', 'appAutoUpdate', 'appUpdateEvery', 'appUpdateAtStart', 'installDialog', 'consoleAutoStart', 'uiScale', 'uiScaleConsole', 'blockPasskeys', 'adblock', 'discordMic', 'discordAudio', 'discordScreen', 'discordZoom', 'consoleSound', 'modeTransition', 'transitionSpeed', 'consoleParticles', 'consoleSoundPack', 'consoleVolume', 'consoleStyle', 'lang', 'consoleStick', 'consoleGlyphs', 'autoSyncStart', 'autoSyncEvery', 'gridDensity', 'viewMode', 'consoleView', 'tableSort', 'userCats', 'minimizeOnLaunch', 'savesAuto', 'closeToTray'];
// Les seuls fichiers de connexion qu'on exporte / importe (liste fermée : rien d'autre n'est jamais écrit sur le disque).
const AUTH_NAMES = ['legendary/user.json', 'gog/auth.json', 'nile/user.json'];
const MAX_AUTH_BYTES = 200 * 1024;

// « Ajouté à la main » : launcher « Manuel », ou jeu ajouté avec un fichier à lancer mais sans identifiant de boutique.
// 1.1.3 : suivi et jaquette choisie.
const userExtras = g => Object.assign({}, g.status ? { status: g.status } : {}, g.customCover ? { customCover: g.customCover } : {});
const isManual = s => s.launcher === 'Manuel' || (!s.externalId && !!s.exe);
const json = v => JSON.stringify(v, null, 2);
const sourceId = s => ({ launcher: s.launcher, externalId: s.externalId || '' });

// Nom du fichier : « Omni JJ-MM-AAAA-HH-MM.zip » (heure locale).
function exportFileName(date) {
  const p = n => String(n).padStart(2, '0');
  return NAME + ' ' + p(date.getDate()) + '-' + p(date.getMonth() + 1) + '-' + date.getFullYear() + '-' + p(date.getHours()) + '-' + p(date.getMinutes()) + '.zip';
}

function partsInfo() {
  return PARTS.map(p => ({ id: p.id, label: p.label, description: p.description, defaultOn: !!p.defaultOn, sensitive: !!p.sensitive, available: p.available !== false }));
}

// ---------- Fabrication ----------

function gameBasics(g) {
  return { title: g.title, key: g.key };
}

function buildEntries(input) {
  const { library, settings, authFiles, now, appVersion } = input;
  const wanted = new Set((input.parts || []).filter(id => PARTS.some(p => p.id === id && p.available !== false)));
  const games = (library && library.games) || [];
  const entries = [];
  const counts = {};
  const add = (name, value, count) => { entries.push({ name, data: Buffer.from(json(value), 'utf8') }); if (count !== undefined) counts[name] = count; };

  if (wanted.has('general')) {
    const out = {};
    for (const k of SETTINGS_EXPORTED) if (settings && settings[k] !== undefined) out[k] = settings[k];
    if (settings && settings.radio) out.radio = radioCore.cleanSaved(settings.radio);   // 2.1.5 : radios favorites et réglages de la radio
    add('parts/general.json', out);
  }
  if (wanted.has('library')) {
    const list = games.map(g => {
      const sources = (g.sources || []).filter(s => !isManual(s)).map(s => Object.assign(sourceId(s), {
        installed: !!s.installed, installPath: s.installPath || '', launchUri: s.launchUri || '', installUri: s.installUri || '', storeUrl: s.storeUrl || '', legendaryApp: s.legendaryApp || ''
      }));
      return sources.length ? Object.assign(gameBasics(g), { sources, raw: g.raw || {}, header: (g.meta && g.meta.header) || '', addedAt: g.addedAt || '' }) : null;
    }).filter(Boolean);
    add('parts/library.json', list, list.length);
  }
  if (wanted.has('sideloaded')) {
    const list = games.map(g => {
      const sources = (g.sources || []).filter(isManual).map(s => ({ launcher: s.launcher, externalId: s.externalId || '', exe: s.exe || '', args: s.args || '', hours: s.hours || 0 }));
      return sources.length ? Object.assign(gameBasics(g), { sources, raw: g.raw || {}, user: g.user || {}, favorite: !!g.favorite, notes: g.notes || '' }, typeof g.software === 'boolean' ? { software: g.software } : {}, userExtras(g)) : null;
    }).filter(Boolean);
    add('parts/sideloaded.json', list, list.length);
  }
  if (wanted.has('gameSettings')) {
    const list = games.map(g => {
      const sources = (g.sources || []).filter(s => !isManual(s) && (s.exe || s.args || s.env)).map(s => Object.assign(sourceId(s), { exe: s.exe || '', args: s.args || '' }, s.env ? { env: s.env } : {}));
      const user = g.user && Object.keys(g.user).filter(k => k !== 'categories').reduce((o, k) => { o[k] = g.user[k]; return o; }, {});
      if (!g.favorite && !g.notes && !(user && Object.keys(user).length) && !sources.length && typeof g.software !== 'boolean' && !g.status && !g.customCover) return null;
      return Object.assign(gameBasics(g), { favorite: !!g.favorite, notes: g.notes || '', user: user || {}, sources }, typeof g.software === 'boolean' ? { software: g.software } : {}, userExtras(g));
    }).filter(Boolean);
    add('parts/game-settings.json', list, list.length);
  }
  if (wanted.has('playtime')) {
    const list = games.map(g => {
      const sources = (g.sources || []).filter(s => (Number(s.hours) || 0) > 0 || s.lastPlayed).map(s => Object.assign(sourceId(s), { hours: Number(s.hours) || 0, lastPlayed: s.lastPlayed || null }));
      if (!sources.length && !g.lastLaunchedAt) return null;
      return Object.assign(gameBasics(g), { lastLaunchedAt: g.lastLaunchedAt || null, sources });
    }).filter(Boolean);
    add('parts/playtime.json', list, list.length);
  }
  if (wanted.has('categories')) {
    const list = games.filter(g => g.user && Array.isArray(g.user.categories) && g.user.categories.length).map(g => Object.assign(gameBasics(g), { categories: g.user.categories }));
    add('parts/categories.json', list, list.length);
  }
  if (wanted.has('cards') && input.cards && input.cards.cards) add('parts/cards.json', input.cards, Object.keys(input.cards.cards).length);
  if (wanted.has('login')) {
    const files = (authFiles || []).filter(f => AUTH_NAMES.includes(f.name));
    for (const f of files) entries.push({ name: 'login/' + f.name, data: Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8') });
    add('login/settings.json', { steamApiKey: (settings && settings.steamApiKey) || '', steamId: (settings && settings.steamId) || '', itchApiKey: (settings && settings.itchApiKey) || '' }, files.length);
  }

  const manifest = {
    format: FORMAT, app: APP, appVersion: appVersion || '', exportedAt: (now instanceof Date ? now : new Date(now || Date.now())).toISOString(),
    parts: Array.from(wanted), counts
  };
  entries.unshift({ name: 'manifest.json', data: Buffer.from(json(manifest), 'utf8') });
  return entries;
}

function buildZip(input) {
  return createZip(buildEntries(input), input.now instanceof Date ? input.now : undefined);
}

// ---------- Lecture ----------

function parseJsonEntry(map, name, fallback) {
  const e = map.get(name);
  if (!e) return fallback;
  try { return JSON.parse(e.data.toString('utf8').replace(/^﻿/, '')); } catch (err) { return fallback; }
}

const MAX_SHOWN = 200;   // programmes montrés à l'écran avant un import

// 1.1.10 (audit S1) : ce qu'une sauvegarde veut changer dans le lancement d'un jeu (programme, options, variables).
function launchPatch(s) {
  const out = {};
  if (s && s.exe) out.exe = String(s.exe);
  if (s && s.args) out.args = String(s.args);
  if (s && s.env) out.env = String(s.env).slice(0, 1000);
  return out;
}

// La liste des changements que « Paramètres des jeux » ferait sur ce PC. Rien n'est appliqué sans un choix explicite (state.launch dans apply).
function launchChanges(opened, library) {
  const list = [];
  const data = parseJsonEntry(opened.map, 'parts/game-settings.json', []);
  const cut = v => (v.length > 400 ? v.slice(0, 400) + '…' : v);
  for (const g of Array.isArray(data) ? data : []) {
    if (!g) continue;
    const game = findByKey(library, g.key);
    for (const s of Array.isArray(g.sources) ? g.sources : []) {
      const next = launchPatch(s);
      const src = game && s ? findSource(game, s) : null;
      const changed = Object.keys(next).filter(k => next[k] !== String((src && src[k]) || ''));
      if (!changed.length) continue;
      const item = { title: String((game && game.title) || g.title || '').slice(0, 120) };
      for (const k of changed) item[k] = cut(next[k]);
      list.push(item);
    }
  }
  return list;
}

// Ouvre un zip et dit ce qu'il contient. Aucun effet sur la bibliothèque.
function inspect(buf) {
  const entries = readZip(buf);
  const map = new Map(entries.map(e => [e.name, e]));
  const manifest = parseJsonEntry(map, 'manifest.json', null);
  if (!manifest || (manifest.app !== APP && !OLD_APP_NAMES.includes(manifest.app))) throw new Error('Ce fichier n\'est pas une sauvegarde d’Omni.');
  if (!(manifest.format >= 1) || manifest.format > FORMAT) throw new Error('Cette sauvegarde vient d\'une version plus récente d’Omni : mets l\'application à jour.');
  const has = name => map.has(name);
  const count = name => { const v = parseJsonEntry(map, name, []); return Array.isArray(v) ? v.length : 0; };
  const available = [];
  const info = partsInfo();
  const push = (id, n) => { const p = info.find(x => x.id === id); available.push({ id, label: p.label, description: p.description, sensitive: p.sensitive, count: n }); };
  if (has('parts/general.json')) push('general', Object.keys(parseJsonEntry(map, 'parts/general.json', {})).length);
  if (has('parts/library.json')) push('library', count('parts/library.json'));
  if (has('parts/sideloaded.json')) {
    push('sideloaded', count('parts/sideloaded.json'));
    // 1.0 (audit S2) : ces jeux apportent un programme (et ses arguments) que le bouton Jouer lancera. On liste ce que la sauvegarde ajouterait pour que
    // l'utilisateur le voie avant d'importer (max. 200 affichés + le nombre total).
    const p = available[available.length - 1];
    const seen = new Set(), programs = [];
    const list = parseJsonEntry(map, 'parts/sideloaded.json', []);
    for (const g of Array.isArray(list) ? list : []) {
      for (const s of (g && Array.isArray(g.sources) ? g.sources : [])) {
        const exe = String((s && s.exe) || '').trim();
        if (!exe) continue;
        const key = exe + '\n' + String(s.args || '');
        if (seen.has(key)) continue;
        seen.add(key);
        programs.push({ title: String(g.title || '').slice(0, 120), exe: exe.slice(0, 260), args: String(s.args || '').slice(0, 200) });
      }
    }
    p.programTotal = programs.length;
    p.programs = programs.slice(0, MAX_SHOWN);
  }
  if (has('parts/game-settings.json')) push('gameSettings', count('parts/game-settings.json'));
  if (has('parts/playtime.json')) push('playtime', count('parts/playtime.json'));
  if (has('parts/categories.json')) push('categories', count('parts/categories.json'));
  if (has('parts/cards.json')) push('cards', Object.keys(parseJsonEntry(map, 'parts/cards.json', {}).cards || {}).length);
  if (has('login/settings.json')) push('login', AUTH_NAMES.filter(n => has('login/' + n)).length);
  return { manifest, available, map };
}

// ---------- Application ----------
// Règle : ce qui est dans la sauvegarde remplace ce qui est sur ce PC, pour les jeux concernés seulement.
// Rien n'est supprimé. Les jeux « installés » ne sont jamais marqués installés sur la foi de la sauvegarde.

function findByKey(L, key) { return L.games.find(g => g.key === key) || null; }
function findSource(g, s) {
  return g.sources.find(x => x.launcher === s.launcher && (s.externalId ? x.externalId === s.externalId : true)) || null;
}

// deps : { fileExists(path) -> bool }
async function apply(opened, selected, state, deps) {
  const map = opened.map;
  const L = state.library;
  const want = new Set(selected || []);
  const result = { settingsPatch: null, authFiles: [], summary: {}, skipped: 0 };
  const now = state.now || new Date().toISOString();

  if (want.has('library')) {
    let added = 0;
    for (const g of parseJsonEntry(map, 'parts/library.json', [])) {
      if (!g || !g.title || !Array.isArray(g.sources)) continue;
      for (const s of g.sources) {
        if (!s || !s.launcher) continue;
        const existing = L.games.find(x => x.key === g.key && findSource(x, s));
        let game = existing;
        if (!existing) {
          // Jeu absent de ce PC : ajouté comme « pas installé » (il sera marqué installé à la prochaine synchronisation si c'est le cas).
          const r = lib.upsert(L, {
            title: g.title, launcher: s.launcher, externalId: s.externalId || undefined, installed: false,
            launchUri: s.launchUri || undefined, installUri: s.installUri || undefined, storeUrl: s.storeUrl || undefined, legendaryApp: s.legendaryApp || undefined
          }, now);
          if (!r) continue;
          if (r.created) added++;
          game = r.game;
        }
        if (g.raw && typeof g.raw === 'object') lib.applyRaw(game, g.raw);
        if (g.header && !(game.meta && game.meta.header)) { game.meta = game.meta || {}; game.meta.header = g.header; }
      }
    }
    result.summary.library = added;
  }

  if (want.has('sideloaded')) {
    let added = 0;
    for (const g of parseJsonEntry(map, 'parts/sideloaded.json', [])) {
      if (!g || !g.title || !Array.isArray(g.sources)) continue;
      for (const s of g.sources) {
        const exe = String(s.exe || '');
        const r = lib.upsert(L, { title: g.title, launcher: s.launcher || 'Manuel', exe, args: String(s.args || ''), installed: exe ? !!(await deps.fileExists(exe)) : false, hours: Number(s.hours) || 0 }, now);
        if (!r) continue;
        if (r.created) added++;
        if (g.raw && typeof g.raw === 'object') lib.applyRaw(r.game, g.raw);
        if (g.favorite) r.game.favorite = true;
        if (g.notes && !r.game.notes) r.game.notes = g.notes;
        if (typeof g.software === 'boolean') r.game.software = g.software;
        if (g.user && typeof g.user === 'object') lib.updateGame(L, r.game.id, g.user, now);
        lib.updateGame(L, r.game.id, userExtras(g), now);
      }
    }
    result.summary.sideloaded = added;
  }

  if (want.has('gameSettings')) {
    let n = 0;
    for (const g of parseJsonEntry(map, 'parts/game-settings.json', [])) {
      const game = g && findByKey(L, g.key);
      if (!game) { result.skipped++; continue; }
      const patch = {};
      if (g.favorite) patch.favorite = true;
      if (typeof g.notes === 'string' && g.notes) patch.notes = g.notes;
      if (typeof g.software === 'boolean') patch.software = g.software;   // 1.0 : « C'est un logiciel »
      for (const f of ['genres', 'tags', 'description', 'releaseDate']) if (g.user && g.user[f] !== undefined) patch[f] = g.user[f];
      lib.updateGame(L, game.id, Object.assign(patch, userExtras(g)), now);
      // 1.1.10 (audit S1) : programme, options et variables de lancement seulement si on l'a demandé (jamais par la synchronisation).
      for (const s of (state.launch === true && g.sources) || []) {
        const src = findSource(game, s);
        if (src) Object.assign(src, launchPatch(s));
      }
      n++;
    }
    result.summary.gameSettings = n;
  }

  if (want.has('playtime')) {
    let n = 0;
    for (const g of parseJsonEntry(map, 'parts/playtime.json', [])) {
      const game = g && findByKey(L, g.key);
      if (!game) { result.skipped++; continue; }
      for (const s of g.sources || []) {
        const src = findSource(game, s);
        if (!src) continue;
        src.hours = Math.max(Number(src.hours) || 0, Number(s.hours) || 0);
        if (s.lastPlayed && (!src.lastPlayed || String(s.lastPlayed) > String(src.lastPlayed))) src.lastPlayed = s.lastPlayed;
      }
      if (g.lastLaunchedAt && (!game.lastLaunchedAt || String(g.lastLaunchedAt) > String(game.lastLaunchedAt))) game.lastLaunchedAt = g.lastLaunchedAt;
      n++;
    }
    result.summary.playtime = n;
  }

  if (want.has('categories')) {
    let n = 0;
    for (const g of parseJsonEntry(map, 'parts/categories.json', [])) {
      const game = g && findByKey(L, g.key);
      if (!game) { result.skipped++; continue; }
      lib.updateGame(L, game.id, { categories: g.categories }, now);
      n++;
    }
    result.summary.categories = n;
  }

  if (want.has('cards')) result.cards = parseJsonEntry(map, 'parts/cards.json', null);   // 1.3.3 : réunies avec celles de ce PC par le service

  if (want.has('general')) {
    const g = parseJsonEntry(map, 'parts/general.json', {});
    const patch = {};
    for (const k of SETTINGS_EXPORTED) if (g[k] !== undefined) patch[k] = g[k];
    result.settingsPatch = Object.assign({}, patch);
    if (g.radio) result.radio = radioCore.cleanSaved(g.radio);   // vérifiées une à une (adresses publiques seulement)
    result.summary.general = Object.keys(patch).length;
  }

  if (want.has('login')) {
    for (const name of AUTH_NAMES) {
      const e = map.get('login/' + name);
      if (!e || e.data.length > MAX_AUTH_BYTES) continue;
      try { JSON.parse(e.data.toString('utf8').replace(/^\ufeff/, '')); } catch (err) { continue; } // un fichier de connexion doit être du JSON valide
      result.authFiles.push({ name, data: e.data });
    }
    const ls = parseJsonEntry(map, 'login/settings.json', {});
    result.settingsPatch = Object.assign(result.settingsPatch || {}, {
      steamApiKey: typeof ls.steamApiKey === 'string' ? ls.steamApiKey : undefined,
      steamId: typeof ls.steamId === 'string' ? ls.steamId : undefined,
      itchApiKey: typeof ls.itchApiKey === 'string' ? ls.itchApiKey : undefined
    });
    for (const k of Object.keys(result.settingsPatch)) if (result.settingsPatch[k] === undefined || result.settingsPatch[k] === '') delete result.settingsPatch[k];
    result.summary.login = result.authFiles.length;
  }
  return result;
}

module.exports = { PARTS, partsInfo, exportFileName, buildEntries, buildZip, inspect, apply, launchChanges, MAX_SHOWN, AUTH_NAMES, SETTINGS_EXPORTED };
