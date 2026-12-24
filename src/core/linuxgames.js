'use strict';
// 0.40.3 : jeux installés avec Heroic et Lutris sous Linux (lecture seule). Rien n'est écrit ni modifié dans ces programmes.
// 1.1     : + Faugus Launcher (games.json), et Lutris reconnaît aussi Battle.net, Epic (egs) et itch.io.
//
//   Faugus  : ~/.local/share/faugus-launcher/games.json (anciennes versions : ~/.config/faugus-launcher/games.json), ou la même chose dans
//             ~/.var/app/io.github.Faugus.faugus-launcher/{data,config}/faugus-launcher/ (Flatpak). Un jeu = { gameid, title, path (le .exe), prefix… }.
//
//   Heroic  : natif (~/.config/heroic) et Flatpak (~/.var/app/com.heroicgameslauncher.hgl/config/heroic).
//             Epic (Legendary)  legendaryConfig/legendary/installed.json   (format confirmé dans le code de Heroic)
//             GOG               gog_store/installed.json                   (lecture tolérante : le format exact n'est pas documenté)
//             Amazon (Nile)     nile_config/nile/installed.json            (idem)
//             Ajoutés à la main sideload_apps/library.json                 (idem)
//   Lutris  : la commande « lutris -o -j » (jeux installés, au format JSON), en natif puis en Flatpak (net.lutris.Lutris).
//
// Un jeu n'est retenu que si son dossier d'installation existe vraiment (un disque débranché ne donne pas un jeu « installé »).
// Tout est injecté (système de fichiers, commande, variables d'environnement) : le calcul se teste avec de faux dossiers personnels.
const path = require('path');
const { sameGameLoose, normalizeTitle } = require('./normalize');
const linuxstores = require('./linuxstores');

const HEROIC_FLATPAK = 'com.heroicgameslauncher.hgl';
const LUTRIS_FLATPAK = 'net.lutris.Lutris';
const FAUGUS_FLATPAK = 'io.github.Faugus.faugus-launcher';

const RUNNER_LAUNCHER = { legendary: 'Epic', gog: 'GOG', nile: 'Amazon' };
const SERVICE_LAUNCHER = { epic: 'Epic', egs: 'Epic', gog: 'GOG', amazon: 'Amazon', ubisoft: 'Ubisoft', uplay: 'Ubisoft', ea_app: 'EA', origin: 'EA', battlenet: 'Battle.net', itchio: 'itch.io' };

const clip = (t, n) => String(t == null ? '' : t).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n || 200);
const abs = p => typeof p === 'string' && p.startsWith('/') && p.length < 1024 && !/[\u0000-\u001f]/.test(p);

function xdgConfig(home, env) {
  return env && env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
}
function xdgData(home, env) {
  return env && env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
}

// Dossiers de configuration de Heroic à regarder (natif, puis Flatpak).
function heroicDirs(home, env) {
  return [
    { kind: 'natif', dir: path.join(xdgConfig(home, env), 'heroic') },
    { kind: 'flatpak', dir: path.join(home, '.var', 'app', HEROIC_FLATPAK, 'config', 'heroic') }
  ];
}

function jsonOf(text) { try { return JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { return undefined; } }

// Liste d'entrées dans un fichier : tableau, ou objet { installed: [...] } / { games: [...] }, ou objet dont les clés sont les identifiants.
function entriesOf(data, listKeys) {
  if (Array.isArray(data)) return data.map(x => [null, x]);
  if (!data || typeof data !== 'object') return [];
  for (const k of listKeys) if (Array.isArray(data[k])) return data[k].map(x => [null, x]);
  return Object.entries(data).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v));
}

function parseLegendary(data, isAbs) {
  const ok = isAbs || abs;   // 1.1.2 : Heroic sous Windows donne des chemins « C:\\… »
  const out = [];
  for (const [key, e] of entriesOf(data, ['installed'])) {
    if (!e || e.is_dlc === true) continue;
    const app = clip(e.app_name || e.appName || key, 120);
    const dir = e.install_path || e.installPath || '';
    if (app && ok(dir)) out.push({ runner: 'legendary', appName: app, title: clip(e.title || '', 200), installPath: dir });
  }
  return out;
}

function parseGog(data, isAbs) {
  const ok = isAbs || abs;   // 1.1.2 : Heroic sous Windows donne des chemins « C:\\… »
  const out = [];
  for (const [key, e] of entriesOf(data, ['installed'])) {
    if (!e || e.is_dlc === true) continue;
    const app = clip(e.appName || e.app_name || e.id || key, 60);
    const dir = e.install_path || e.installPath || e.path || '';
    if (app && ok(dir)) out.push({ runner: 'gog', appName: app, title: clip(e.title || '', 200), installPath: dir });
  }
  return out;
}

function parseNile(data, isAbs) {
  const ok = isAbs || abs;   // 1.1.2 : Heroic sous Windows donne des chemins « C:\\… »
  const out = [];
  for (const [key, e] of entriesOf(data, ['installed'])) {
    if (!e) continue;
    const app = clip(e.id || e.appName || e.app_name || key, 120);
    const dir = e.path || e.install_path || e.installPath || '';
    if (app && ok(dir)) out.push({ runner: 'nile', appName: app, title: clip(e.title || '', 200), installPath: dir });
  }
  return out;
}

function parseSideload(data) {
  const out = [];
  for (const [key, e] of entriesOf(data, ['games'])) {
    if (!e || e.is_installed === false) continue;
    const app = clip(e.app_name || e.appName || key, 120);
    const inst = e.install && typeof e.install === 'object' ? e.install : {};
    const exe = inst.executable || e.executable || '';
    const dir = e.folder_name || e.install_path || (abs(exe) ? path.posix.dirname(exe) : '');
    if (app && clip(e.title)) out.push({ runner: 'sideload', appName: app, title: clip(e.title, 200), installPath: abs(dir) ? dir : '', executable: abs(exe) ? exe : '' });
  }
  return out;
}

const HEROIC_FILES = [
  ['legendary', path.join('legendaryConfig', 'legendary', 'installed.json'), parseLegendary],
  ['gog', path.join('gog_store', 'installed.json'), parseGog],
  ['nile', path.join('nile_config', 'nile', 'installed.json'), parseNile],
  ['sideload', path.join('sideload_apps', 'library.json'), parseSideload]
];

// Jeux installés vus par Heroic : { found, dirs, games, lines, warnings }.
async function readHeroic(o) {
  const res = { found: false, dirs: [], games: [], lines: [], warnings: [] };
  const seen = new Set();
  for (const { kind, dir } of heroicDirs(o.home, o.env)) {
    if (!(await o.exists(dir))) continue;
    res.found = true;
    res.dirs.push(dir);
    res.lines.push('Heroic (' + kind + ') : ' + dir);
    for (const [runner, rel, parse] of HEROIC_FILES) {
      const file = path.join(dir, rel);
      let text = null;
      try { text = await o.readFile(file); } catch (e) { continue; }   // pas de fichier : ce magasin n'est pas utilisé
      const data = jsonOf(text);
      if (data === undefined) { res.warnings.push('Heroic : ' + rel + ' illisible (fichier abîmé ?).'); continue; }
      const list = parse(data);
      let kept = 0;
      for (const g of list) {
        const k = g.runner + '|' + g.appName;
        if (seen.has(k)) continue;
        seen.add(k);
        let there = false;
        if (g.installPath) there = await o.exists(g.installPath);
        else if (g.executable) there = await o.exists(g.executable);
        if (!there) { res.lines.push('  ' + runner + ' : ' + (g.title || g.appName) + ' — dossier introuvable (' + (g.installPath || g.executable || 'aucun chemin') + '), écarté'); continue; }
        res.games.push(Object.assign({ via: 'heroic' }, g));
        kept++;
      }
      res.lines.push('  ' + runner + ' : ' + list.length + ' entrée(s), ' + kept + ' retenue(s)');
    }
  }
  if (!res.found) res.lines.push('Heroic : non installé (ni natif, ni Flatpak).');
  return res;
}

// Jeux installés vus par Lutris (« lutris -o -j »). Les jeux Steam sont ignorés (Steam est lu directement) ainsi que les entrées sans dossier.
function parseLutris(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const runner = clip(e.runner, 40);
    if (!runner || runner === 'steam') continue;
    const dir = e.directory || e.dir || '';
    if (!abs(dir)) continue;
    const id = Number(e.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    out.push({ via: 'lutris', id, slug: clip(e.slug, 120), title: clip(e.name, 200), runner, service: clip(e.service, 40), serviceId: clip(e.service_id, 120), installPath: dir });
  }
  return out;
}

async function readLutris(o) {
  const res = { found: false, games: [], lines: [], warnings: [] };
  const dirs = [path.join(xdgData(o.home, o.env), 'lutris'), path.join(o.home, '.var', 'app', LUTRIS_FLATPAK)];
  let present = false;
  for (const d of dirs) if (await o.exists(d)) { present = true; res.lines.push('Lutris : dossier de données trouvé : ' + d); }
  if (!present) { res.lines.push('Lutris : non installé (ni natif, ni Flatpak).'); return res; }
  res.found = true;
  if (!o.exec) { res.lines.push('  commande indisponible ici'); return res; }
  const tries = [['lutris', ['-o', '-j'], 'natif'], ['flatpak', ['run', LUTRIS_FLATPAK, '-o', '-j'], 'flatpak']];
  for (const [cmd, args, kind] of tries) {
    let r;
    try { r = await o.exec(cmd, args, { timeout: 15000, env: o.env }); } catch (e) { r = null; }
    if (!r || r.code !== 0) { res.lines.push('  commande « ' + cmd + ' » (' + kind + ') : pas de réponse' + (r && r.error ? ' (' + r.error + ')' : '')); continue; }
    let data = jsonOf(String(r.stdout || '').trim());
    if (data === undefined) {
      const lines = String(r.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      for (let i = lines.length - 1; i >= 0 && data === undefined; i--) if (lines[i][0] === '[') data = jsonOf(lines[i]);
    }
    if (!Array.isArray(data)) { res.warnings.push('Lutris : réponse illisible (' + kind + ').'); continue; }
    const games = parseLutris(data);
    let kept = 0;
    for (const g of games) {
      if (!(await o.exists(g.installPath))) { res.lines.push('  ' + g.title + ' — dossier introuvable (' + g.installPath + '), écarté'); continue; }
      res.games.push(g);
      kept++;
    }
    res.lines.push('  Lutris (' + kind + ') : ' + data.length + ' jeu(x) installé(s) dans Lutris, ' + kept + ' retenu(s)');
    break;
  }
  return res;
}

// ---------- Faugus Launcher (1.1) ----------
const GAMEID_OK = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/;

function faugusDirs(home, env) {
  const flat = path.join(home, '.var', 'app', FAUGUS_FLATPAK);
  return [
    { kind: 'natif', dir: path.join(xdgData(home, env), 'faugus-launcher') },
    { kind: 'natif (ancien emplacement)', dir: path.join(xdgConfig(home, env), 'faugus-launcher') },
    { kind: 'flatpak', dir: path.join(flat, 'data', 'faugus-launcher') },
    { kind: 'flatpak (ancien emplacement)', dir: path.join(flat, 'config', 'faugus-launcher') }
  ];
}

// games.json : un tableau de jeux (ou un objet dont les clés sont les identifiants).
function parseFaugus(data) {
  const out = [];
  for (const [key, e] of entriesOf(data, ['games'])) {
    if (!e || typeof e !== 'object') continue;
    const title = clip(e.title || e.name || '', 200);
    const exe = e.path || e.exe || '';
    if (!title || !abs(exe)) continue;
    const gameid = clip(e.gameid || e.id || (key && typeof key === 'string' ? key : ''), 80);
    out.push(Object.assign({ via: 'faugus', gameid: GAMEID_OK.test(gameid) ? gameid : '', title, installPath: path.posix.dirname(exe), executable: exe },
      abs(e.prefix) ? { prefix: e.prefix } : {}));   // 1.2.2 : le préfixe, pour y chercher EA app, Ubisoft Connect…
  }
  return out;
}

async function readFaugus(o) {
  const res = { found: false, games: [], lines: [], warnings: [] };
  const seen = new Set();
  for (const { kind, dir } of faugusDirs(o.home, o.env)) {
    const file = path.join(dir, 'games.json');
    let text = null;
    try { text = await o.readFile(file); } catch (e) { continue; }
    res.found = true;
    res.lines.push('Faugus Launcher (' + kind + ') : ' + file);
    const data = jsonOf(text);
    if (data === undefined) { res.warnings.push('Faugus : ' + file + ' illisible (fichier abîmé ?).'); continue; }
    const list = parseFaugus(data);
    let kept = 0;
    for (const g of list) {
      const k = (g.gameid || '') + '|' + g.title;
      if (seen.has(k)) continue;
      seen.add(k);
      if (!(await o.exists(g.executable))) { res.lines.push('  ' + g.title + ' — fichier introuvable (' + g.executable + '), écarté'); continue; }
      if (!g.gameid) res.lines.push('  ' + g.title + ' — pas d\'identifiant dans games.json (ancienne version de Faugus ?) : reconnu, mais je ne sais pas le lancer');
      res.games.push(g);
      kept++;
    }
    res.lines.push('  Faugus : ' + list.length + ' jeu(x), ' + kept + ' retenu(s)');
  }
  if (!res.found) res.lines.push('Faugus Launcher : aucun fichier games.json trouvé (non installé, ou aucun jeu ajouté).');
  return res;
}

// Relie un jeu vu par Heroic / Lutris à une source de la bibliothèque. Jamais une source Steam (Steam ne peut pas lancer une copie de Heroic ou de Lutris).
function match(g, library) {
  const games = (library && library.games) || [];
  const launcher = g.via === 'heroic' ? RUNNER_LAUNCHER[g.runner] : g.via === 'faugus' ? '' : (SERVICE_LAUNCHER[String(g.service || '').toLowerCase()] || '');
  const id = g.via === 'heroic' ? g.appName : g.via === 'faugus' ? '' : g.serviceId;
  const byId = () => {
    if (!launcher || !id) return null;
    for (const gm of games) for (const s of gm.sources) if (s.launcher === launcher && String(s.externalId) === String(id)) return { game: gm, src: s, how: 'identifiant' };
    return null;
  };
  const byTitle = () => {
    const t = g.title || '';
    if (!t) return null;
    const ok = s => s.launcher !== 'Steam' && s.launcher !== 'Manuel' && (!launcher || s.launcher === launcher);
    for (const gm of games) for (const s of gm.sources) if (ok(s) && normalizeTitle(gm.title) === normalizeTitle(t)) return { game: gm, src: s, how: 'titre' };
    for (const gm of games) for (const s of gm.sources) if (ok(s) && sameGameLoose(gm.title, t)) return { game: gm, src: s, how: 'titre proche' };
    return null;
  };
  return byId() || byTitle();
}

// Lien pour lancer le jeu depuis Omni Gaming (ouvert par le système : Heroic ou Lutris le reçoit).
function launchLink(g) {
  if (g.via === 'heroic') {
    if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(g.appName || '')) return '';
    return 'heroic://launch?appName=' + encodeURIComponent(g.appName) + '&runner=' + g.runner;
  }
  if (g.via === 'lutris' && Number.isInteger(g.id) && g.id > 0) return 'lutris:rungameid/' + g.id;
  // Faugus n'a pas de lien : « faugus:run/<identifiant> » est un repère interne à Omni Gaming (jamais confié au système), lu par library.launchCommand.
  if (g.via === 'faugus' && GAMEID_OK.test(g.gameid || '')) return 'faugus:run/' + g.gameid;
  return '';
}

async function detect(o) {
  const x = Object.assign({ env: {}, exists: async () => false, readFile: async () => { throw new Error('indisponible'); } }, o);
  const heroic = await readHeroic(x);
  const lutris = await readLutris(x);
  const faugus = await readFaugus(x);
  // 1.2.2 : EA app, Ubisoft Connect, Battle.net et Rockstar rangés dans Faugus ou Lutris, et leurs jeux.
  let stores = { launchers: {}, games: [], lines: [] };
  try { stores = await linuxstores.detect(Object.assign({}, x, { faugus: faugus.games, lutris: lutris.games })); }
  catch (e) { stores.lines = ['EA, Ubisoft, Battle.net : recherche impossible.']; }
  return { heroic, lutris, faugus, stores, lines: [].concat(heroic.lines, lutris.lines, faugus.lines, stores.lines), warnings: [].concat(heroic.warnings, lutris.warnings, faugus.warnings), games: [].concat(heroic.games, lutris.games, faugus.games) };
}

module.exports = { HEROIC_FLATPAK, LUTRIS_FLATPAK, FAUGUS_FLATPAK, heroicDirs, faugusDirs, xdgConfig, xdgData, parseLegendary, parseGog, parseNile, parseSideload, parseLutris, parseFaugus, readHeroic, readLutris, readFaugus, match, launchLink, detect };
