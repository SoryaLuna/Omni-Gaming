'use strict';
// 1.2.17, Linux : un jeu Windows lancé avec Proton ou Wine range ses sauvegardes dans un « faux Windows » (le dossier drive_c de son
// préfixe), pas dans les dossiers de Linux. Ce module dit, pour un jeu, où sont ces faux Windows : Omni, Steam, Heroic, Lutris, Faugus.
// Lecture seulement.

const fs = require('fs');
const P = require('path').posix;
const linuxrun = require('../linuxrun');
const linuxgames = require('../linuxgames');
const linuxstores = require('../linuxstores');
const { nameKey } = require('./manifest');

const trim = p => P.normalize(String(p)).replace(/(.)\/+$/, '$1');
const inside = (file, dir) => !!file && !!dir && String(file).startsWith(trim(dir) + '/');
const prefixOfPath = p => { const i = String(p || '').indexOf('/drive_c/'); return i > 0 ? String(p).slice(0, i) : ''; };

// Les fiches de Heroic, Lutris et Faugus, lues une fois par passage. o : { home, env, fs }
async function readApps(o) {
  const fsx = o.fs || fs.promises;
  const read = f => fsx.readFile(f, 'utf8');
  const apps = { heroic: new Map(), lutris: [], faugus: [] };

  // Heroic : un fichier par jeu, « GamesConfig/<identifiant>.json », avec son préfixe.
  for (const { dir } of linuxgames.heroicDirs(o.home, o.env || {})) {
    const cfg = P.join(dir, 'GamesConfig');
    let names = [];
    try { names = await fsx.readdir(cfg); } catch (e) { continue; }
    for (const n of names.map(String).filter(n => n.endsWith('.json')).slice(0, 600)) {
      const app = n.slice(0, -5);
      if (apps.heroic.has(app)) continue;
      let data = null;
      try { data = JSON.parse(await read(P.join(cfg, n))); } catch (e) { continue; }
      const prefix = data && data[app] && data[app].winePrefix;
      if (typeof prefix === 'string' && P.isAbsolute(prefix)) apps.heroic.set(app, prefix);
    }
  }

  apps.lutris = await linuxstores.lutrisConfigs({ readdir: d => fsx.readdir(d), readFile: read }, linuxstores.lutrisConfigDirs(o.home, o.env || {}));

  for (const { dir } of linuxgames.faugusDirs(o.home, o.env || {})) {
    let data = null;
    try { data = JSON.parse((await read(P.join(dir, 'games.json'))).replace(/^\uFEFF/, '')); } catch (e) { continue; }
    apps.faugus.push(...linuxgames.parseFaugus(data));
  }
  return apps;
}

// Dossiers possibles pour ce jeu, du plus probable au moins probable (ils n'existent pas forcément).
function candidates(game, o) {
  const out = [];
  const add = p => { if (typeof p === 'string' && p && P.isAbsolute(p)) { const t = trim(p); if (!out.includes(t)) out.push(t); } };
  const apps = o.apps || { heroic: new Map(), lutris: [], faugus: [] };
  const title = nameKey(game.title || '');
  const own = s => !!(s.omniInstalled || s.installedManual);
  const rank = s => (own(s) ? 0 : s.installed ? 1 : 2);
  const sources = (game.sources || []).slice().sort((a, b) => rank(a) - rank(b));
  for (const s of sources) {
    const omni = linuxrun.prefixFor(o.home, s.launcher, s.externalId || game.id);
    if (own(s)) add(omni);                              // lancé par Omni : son dossier Proton d'abord
    add(prefixOfPath(s.exe));                           // jeu installé à l'intérieur d'un préfixe (EA app, Ubisoft Connect…)
    add(prefixOfPath(s.installPath ? s.installPath + '/' : ''));

    // Heroic : par l'identifiant du jeu chez Epic, GOG ou Amazon, ou par le raccourci « heroic:// ».
    const link = /^heroic:\/\/launch\?appName=([^&]+)/.exec(String(s.altLaunchUri || ''));
    const ids = [];
    if (link) { try { ids.push(decodeURIComponent(link[1])); } catch (e) { /* adresse abîmée : ignorée */ } }
    if (['Epic', 'GOG', 'Amazon'].includes(s.launcher)) ids.push(s.externalId, s.legendaryApp, s.nileApp);
    for (const id of ids) if (id && apps.heroic.has(String(id))) add(apps.heroic.get(String(id)));

    // Faugus et Lutris : par le raccourci, le dossier du jeu ou son nom.
    const faugus = /^faugus:run\/(.+)$/.exec(String(s.altLaunchUri || ''));
    for (const g of apps.faugus) {
      if ((faugus && g.gameid === faugus[1]) || inside(g.executable, s.installPath) || (title && nameKey(g.title) === title)) {
        add(g.prefix || prefixOfPath(g.executable));
      }
    }
    let lutris = false;
    for (const g of apps.lutris) {
      if (inside(g.exe, s.installPath) || (title && nameKey(String(g.slug).replace(/-/g, ' ')) === title)) {
        add(g.prefix || prefixOfPath(g.exe));
        lutris = true;
      }
    }
    if (s.detectedBy === 'lutris' && !lutris) add(P.join(o.home, '.wine'));

    // Steam : « compatdata/<numéro> », dans la bibliothèque du jeu, puis dans les autres.
    if (s.launcher === 'Steam' && /^\d+$/.test(String(s.externalId || ''))) {
      const lib = /^(.*)\/steamapps\/common\/[^/]+\/?$/.exec(String(s.installPath || ''));
      for (const dir of [lib && lib[1]].concat(o.steamLibraries || [], o.steamDir)) {
        if (dir) add(P.join(dir, 'steamapps', 'compatdata', String(s.externalId), 'pfx'));
      }
    }
    if (!own(s)) add(omni);
  }
  return out;
}

// Les faux Windows qui existent vraiment pour ce jeu : [{ prefix, users: ['steamuser', …] }], du plus probable au moins probable.
async function forGame(game, o) {
  const fsx = o.fs || fs.promises;
  const out = [];
  const seen = new Set();
  const isDir = async p => { try { return (await fsx.stat(p)).isDirectory(); } catch (e) { return false; } };
  for (const c of candidates(game, o)) {
    let prefix = '';
    for (const p of [c, P.join(c, 'pfx')]) if (await isDir(P.join(p, 'drive_c'))) { prefix = p; break; }
    if (!prefix) continue;
    let real = prefix;
    try { real = await fsx.realpath(prefix); } catch (e) { real = prefix; }
    if (seen.has(real)) continue;
    seen.add(real);
    let names = [];
    try { names = (await fsx.readdir(P.join(prefix, 'drive_c', 'users'), { withFileTypes: true })).filter(d => d.isDirectory() && d.name !== 'Public').map(d => d.name); } catch (e) { continue; }
    // Proton appelle toujours la personne « steamuser » ; Wine tout seul garde son nom.
    const order = n => (n === 'steamuser' ? 0 : n === o.userName ? 1 : 2);
    names.sort((a, b) => order(a) - order(b) || a.localeCompare(b));
    if (names.length) out.push({ prefix, users: names.slice(0, 3) });
  }
  return out;
}

module.exports = { readApps, candidates, forGame };
