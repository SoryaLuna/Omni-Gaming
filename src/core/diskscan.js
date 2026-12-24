'use strict';
// 0.40.3 : recherche des jeux installés sur TOUS les disques (et dans les dossiers que tu ajoutes), à partir de petits fichiers « repères » que les launchers
// laissent dans le dossier de chaque jeu. LECTURE SEULE : aucun fichier n'est écrit, déplacé ni supprimé, aucun jeu n'est lancé, aucune protection (DRM) n'est touchée.
//
//   Epic            dossier « .egstore » (fichier « .mancpn » : nom d'application et catalogue)
//   GOG             fichier « goggame-<numéro>.info » (numéro et nom du jeu)
//   EA / Origin     fichier « __Installer\installerdata.xml »
//   Amazon Games    fichier « fuel.json »
//   Steam           dossier « steamapps » avec ses « appmanifest_<numéro>.acf » (une bibliothèque Steam que Steam ne connaît plus, ou sur un disque rebranché)
//   Xbox            « XboxGames\<jeu>\Content\MicrosoftGame.config »
//
// Garde-fous : profondeur 4 au plus depuis la racine du disque (seulement en suivant des dossiers dont le nom évoque des jeux : Games, Jeux, Epic Games, SteamLibrary…),
// jamais dans la corbeille, « System Volume Information », « Windows », « ProgramData »… ; les liens et jonctions ne sont pas suivis ; une limite de temps par disque
// (20 s) et de dossiers lus ; un accès refusé est simplement compté. Tout est injecté (système de fichiers, horloge) : le calcul se teste sans disque réel.
const path = require('path');
const { sameGameLoose, normalizeTitle } = require('./normalize');

const MAX_DEPTH = 4;
const DISK_BUDGET_MS = 20000;
const MAX_DIRS = 6000;
const MAX_FILE = 256 * 1024;

// Dossiers jamais explorés (comparés en minuscules).
const SKIP = new Set(['$recycle.bin', 'system volume information', 'windows', 'programdata', 'recovery', '$winreagent', 'perflogs', 'documents and settings', 'appdata', 'node_modules',
  '.git', '.trash', 'lost+found', 'proc', 'sys', 'dev', 'boot', 'efi', 'config.msi', 'msocache', 'intel', 'amd', 'nvidia', 'drivers', 'users', 'usr', 'bin', 'etc', 'var', 'lib', 'lib64', 'sbin', 'opt']);

// Noms de dossiers qui évoquent des jeux : on y descend d'un niveau de plus.
const LIKELY = /(^|[\s_.-])(games?|jeux?|spiele|juegos|giochi|epic|gog|ubisoft|uplay|origin|ea|amazon|xbox|xboxgames|steam|steamlibrary|library|bibliotheque|launcher|launchers|program files|program files \(x86\)|programmes|battle\.net|blizzard|rockstar|heroic|lutris|wine|proton|prefixes)([\s_.-]|$)/i;

const lower = s => String(s == null ? '' : s).toLowerCase();
const isSkipped = name => SKIP.has(lower(name)) || /^\.trash-/i.test(name);
const likely = name => LIKELY.test(String(name));

function limited(text) { return String(text).length > MAX_FILE ? String(text).slice(0, MAX_FILE) : String(text); }
function json(text) { try { return JSON.parse(limited(text).replace(/^﻿/, '')); } catch (e) { return null; } }

// Premier texte d'une balise XML « <tag ...>texte</tag> ».
function xmlTag(xml, tag) {
  const m = new RegExp('<' + tag + '(?:\\s[^>]*)?>([^<]{1,200})</' + tag + '>', 'i').exec(String(xml));
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

// Valeurs simples d'un fichier .acf de Steam (« "name"  "Titre" »).
function acfValue(text, key) {
  const m = new RegExp('"' + key + '"\\s+"([^"]*)"', 'i').exec(String(text));
  return m ? m[1] : '';
}

// Lit un dossier de jeu éventuel : renvoie la liste des « touches » trouvées dans ce dossier (Epic, GOG…).
async function probeDir(dir, entries, io) {
  const names = new Map(entries.map(e => [lower(e.name), e]));
  const hits = [];
  const join = (...p) => path.join(dir, ...p);
  const read = async f => { try { return limited(await io.readFile(f)); } catch (e) { io.errors++; return null; } };
  const folder = path.basename(dir);
  const real = entries.filter(e => !/^\.(egstore|itch)$/i.test(e.name) && lower(e.name) !== '__installer').length;

  const egs = names.get('.egstore');
  if (egs && egs.isDirectory() && real >= 1) {
    let list = [];
    try { list = await io.readdir(join('.egstore')); } catch (e) { io.errors++; }
    const man = list.find(f => /\.mancpn$/i.test(f.name || f));
    const j = man ? json(await read(join('.egstore', man.name || man))) : null;
    hits.push({ launcher: 'Epic', title: folder, installPath: dir, appName: j && j.AppName ? String(j.AppName) : '', catalogNamespace: j && j.CatalogNamespace ? String(j.CatalogNamespace) : '', catalogItemId: j && j.CatalogItemId ? String(j.CatalogItemId) : '' });
  }
  for (const e of entries) {
    if (e.isFile() && /^goggame-\d+\.info$/i.test(e.name)) {
      const j = json(await read(join(e.name)));
      const id = (/(\d+)/.exec(e.name) || [])[1];
      // 1.1.5 : le fichier d'un DLC (« rootGameId » = le jeu de base) ne compte pas comme un jeu, et ne prend plus la place du jeu.
      if (j && j.rootGameId && j.gameId && String(j.rootGameId) !== String(j.gameId)) { if (io.dlc) io.dlc.add(String(j.gameId)); continue; }
      if (j && (j.gameId || id)) hits.push({ launcher: 'GOG', title: String(j.name || folder), installPath: dir, externalId: String(j.gameId || id) });
      else if (id) hits.push({ launcher: 'GOG', title: folder, installPath: dir, externalId: id });
    }
  }
  const inst = names.get('__installer');
  if (inst && inst.isDirectory()) {
    const xml = await read(join('__Installer', 'installerdata.xml')) || await read(join('__installer', 'installerdata.xml'));
    if (xml) hits.push({ launcher: 'EA', title: xmlTag(xml, 'gameTitle') || xmlTag(xml, 'title') || folder, installPath: dir });
  }
  const fuel = names.get('fuel.json');
  if (fuel && fuel.isFile()) {
    const j = json(await read(join('fuel.json')));
    if (j && typeof j === 'object') hits.push({ launcher: 'Amazon', title: folder, installPath: dir });
  }
  return hits;
}

// Bibliothèque Steam : « <dossier>\steamapps » avec ses fiches appmanifest.
async function probeSteamapps(dir, io) {
  const out = [];
  let files = [];
  try { files = await io.readdir(dir); } catch (e) { io.errors++; return out; }
  for (const f of files) {
    const name = f.name || String(f);
    const m = /^appmanifest_(\d+)\.acf$/i.exec(name);
    if (!m) continue;
    let text = '';
    try { text = limited(await io.readFile(path.join(dir, name))); } catch (e) { io.errors++; continue; }
    const title = acfValue(text, 'name');
    const installdir = acfValue(text, 'installdir');
    const flags = parseInt(acfValue(text, 'StateFlags'), 10) || 0;
    if (!title || (flags & 4) !== 4) continue;
    out.push({ launcher: 'Steam', title, externalId: m[1], installPath: installdir ? path.join(dir, 'common', installdir) : dir });
  }
  return out;
}

async function listDir(dir, io) {
  io.dirs++;
  try { return await io.readdir(dir, { withFileTypes: true }); } catch (e) { io.errors++; return null; }
}

// Explore UN disque (ou un dossier) : { root, hits, folders, errors, timeout, ms }.
async function scanRoot(root, o) {
  const opt = o || {};
  const now = opt.now || Date.now;
  const start = now();
  const io = { readdir: opt.fs.readdir, readFile: opt.fs.readFile, errors: 0, dirs: 0, dlc: new Set() };
  const hits = [];
  const seen = new Set();
  let timeout = false;
  const over = () => { if (now() - start > (opt.budgetMs || DISK_BUDGET_MS) || io.dirs > (opt.maxDirs || MAX_DIRS)) { timeout = true; return true; } return false; };
  const add = h => { const k = h.launcher + '|' + lower(h.installPath); if (!seen.has(k)) { seen.add(k); hits.push(h); } };

  // depth : 0 = racine ; un jeu se reconnaît dans son propre dossier (profondeur ≤ 3)
  async function walk(dir, depth, forceDescend) {
    if (timeout || over()) return;
    const entries = await listDir(dir, io);
    if (!entries) return;
    const dirs = entries.filter(e => e.isDirectory() && !e.isSymbolicLink());
    for (const h of await probeDir(dir, entries, io)) add(h);
    const sa = dirs.find(e => lower(e.name) === 'steamapps');
    if (sa) for (const h of await probeSteamapps(path.join(dir, sa.name), io)) add(h);
    const base = lower(path.basename(dir));
    if (base === 'xboxgames' || dirs.some(e => lower(e.name) === 'content')) {
      // XboxGames\<jeu>\Content\MicrosoftGame.config
      if (base === 'xboxgames') {
        for (const g of dirs) {
          const sub = await listDir(path.join(dir, g.name, 'Content'), io);
          if (sub && sub.some(e => e.isFile() && lower(e.name) === 'microsoftgame.config')) add({ launcher: 'Xbox', title: g.name, installPath: path.join(dir, g.name) });
        }
      }
    }
    if (depth >= MAX_DEPTH) return;
    for (const d of dirs) {
      if (timeout || isSkipped(d.name)) continue;
      // Racine : on regarde dans chaque dossier (un jeu peut être posé directement à la racine). Plus bas : dans les dossiers « jeux »
      // et dans TOUS les dossiers qu'ils contiennent (chacun est peut-être un jeu) ; mais pas plus loin si ce dossier n'a pas un nom de jeux.
      if (depth === 0 || forceDescend || likely(d.name)) await walk(path.join(dir, d.name), depth + 1, likely(d.name));
    }
  }
  await walk(root, 0, false);
  return { root, hits, dlcIds: Array.from(io.dlc), folders: io.dirs, errors: io.errors, timeout, ms: now() - start };
}

// Plusieurs racines (disques, dossiers ajoutés) : { hits, disks: [{ root, folders, found, errors, timeout }], ms }.
async function findOnDisks(roots, o) {
  const opt = o || {};
  const now = opt.now || Date.now;
  const t0 = now();
  const disks = [];
  const hits = [];
  const dlcIds = new Set();
  const seenHit = new Set();
  for (const r of roots || []) {
    let res;
    try { res = await scanRoot(r.path, opt); } catch (e) { disks.push({ root: r.path, label: r.label || '', folders: 0, found: 0, errors: 1, timeout: false, failed: String(e && e.message || e).slice(0, 80) }); continue; }
    for (const id of res.dlcIds || []) dlcIds.add(id);
    for (const h of res.hits) {
      const k = h.launcher + '|' + lower(h.installPath);
      if (seenHit.has(k)) continue;   // un dossier ajouté à la main qui se trouve déjà dans un disque examiné
      seenHit.add(k);
      hits.push(Object.assign({ root: r.path }, h));
    }
    disks.push({ root: r.path, label: r.label || '', folders: res.folders, found: res.hits.length, errors: res.errors, timeout: res.timeout });
  }
  return { hits, disks, dlcIds: Array.from(dlcIds), ms: now() - t0 };
}

// Mise en relation d'un jeu trouvé avec une source de la bibliothèque (même launcher d'abord) : { game, src, index, how } ou null.
function matchHit(hit, library) {
  const games = (library && library.games) || [];
  const tryFind = test => {
    for (const g of games) for (let i = 0; i < g.sources.length; i++) {
      const s = g.sources[i];
      if (s.launcher !== hit.launcher) continue;
      const how = test(g, s);
      if (how) return { game: g, src: s, index: i, how };
    }
    return null;
  };
  const folder = path.basename(hit.installPath || '');
  const catKey = (ns, id) => (ns && id ? encodeURIComponent(ns) + '%3A' + encodeURIComponent(id) : '');
  return tryFind((g, s) => (hit.externalId && String(s.externalId) === String(hit.externalId) ? 'identifiant' : ''))
    || tryFind((g, s) => (hit.appName && s.externalId === hit.appName ? 'identifiant' : ''))
    || tryFind((g, s) => { const k = catKey(hit.catalogNamespace, hit.catalogItemId); return k && s.installUri && String(s.installUri).includes(k) ? 'catalogue' : ''; })
    || tryFind((g, s) => (hit.title && normalizeTitle(g.title) === normalizeTitle(hit.title) ? 'titre' : ''))
    || tryFind((g, s) => (hit.title && sameGameLoose(g.title, hit.title) ? 'titre proche' : ''))
    || tryFind((g, s) => (folder && sameGameLoose(g.title, folder) ? 'nom du dossier' : ''));
}

// Quels dossiers examiner : les disques (sauf les disques réseau, sauf si tu le demandes), plus les dossiers ajoutés à la main.
// Windows : un disque = une lettre (« D:\\ »). Linux : les disques montés « à part » (/mnt, /media, /run/media, ou un point de montage à toi) et ~/Games, ~/Jeux.
// Jamais « / » en entier, ni les dossiers du système.
const LINUX_NOT_DATA = /^\/(boot|nix|var|usr|etc|sys|proc|dev|tmp|run\/(user|booted-system|current-system|wrappers)|snap|opt|srv\/(chroot))(\/|$)/;
function pickRoots(o) {
  const x = o || {};
  const out = [];
  const have = new Set();
  const add = (p, label, kind) => { const k = lower(p).replace(/[\\/]+$/, ''); if (!p || have.has(k)) return; have.add(k); out.push({ path: p, label: label || p, kind: kind || 'disk' }); };
  for (const d of x.disks || []) {
    if (!d || !d.mount) continue;
    if (d.kind === 'network' && !x.network) continue;
    if (x.platform === 'win32') { if (/^[A-Za-z]:\\?$/.test(d.mount)) add(/\\$/.test(d.mount) ? d.mount : d.mount + '\\', d.mount.slice(0, 2).toUpperCase(), d.kind); }
    // 1.2.3 : le disque du système n'est pas fouillé en entier, même quand il est présenté sous /home (NixOS / GLF-OS).
    else if (d.mount !== '/' && !(d.mounts || []).some(m => m === '/' || m === '/nix') && !LINUX_NOT_DATA.test(d.mount)) add(d.mount, d.label || d.mount, d.kind);
  }
  if (x.platform !== 'win32' && x.home) for (const n of ['Games', 'games', 'Jeux', 'jeux']) { const p = path.posix.join(x.home, n); if (!x.exists || x.exists(p)) add(p, '~/' + n, 'home'); }
  for (const f of x.extra || []) if (typeof f === 'string' && f.trim()) add(f.trim(), f.trim(), 'extra');
  return out;
}

// Lettre du disque pour l'affichage (« D: »), sinon le dossier.
function rootLabel(root) {
  const m = /^([A-Za-z]:)/.exec(String(root || ''));
  return m ? m[1].toUpperCase() : String(root || '');
}

module.exports = { MAX_DEPTH, DISK_BUDGET_MS, SKIP, LIKELY, likely, isSkipped, probeDir, probeSteamapps, scanRoot, findOnDisks, matchHit, pickRoots, rootLabel, xmlTag, acfValue };
