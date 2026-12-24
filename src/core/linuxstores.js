'use strict';
// 1.2.2 (Linux) : EA app, Ubisoft Connect, Battle.net et Rockstar installés dans un préfixe de Faugus Launcher ou de Lutris, et leurs jeux.
// Lecture seule : on regarde les fichiers des programmes et le registre Windows du préfixe (« system.reg »). Rien n'est écrit ni modifié.
const path = require('path');
const { parseUbisoft, parseBlizzard, parseEaRegistry, parseRockstar, parseInstallerData, val } = require('./scan');

const P = path.posix;
const PF = 'Program Files';
const PF86 = 'Program Files (x86)';

const STORES = {
  EA: { label: 'EA app', names: /(^|[^a-z])(ea ?app|ea[-_]app|origin)([^a-z]|$)/i, files: [[PF, 'Electronic Arts', 'EA Desktop', 'EA Desktop', 'EADesktop.exe'], [PF, 'Electronic Arts', 'EA Desktop', 'EA Desktop', 'EALauncher.exe']] },
  Ubisoft: { label: 'Ubisoft Connect', names: /ubisoft|uplay/i, files: [[PF86, 'Ubisoft', 'Ubisoft Game Launcher', 'UbisoftConnect.exe'], [PF86, 'Ubisoft', 'Ubisoft Game Launcher', 'upc.exe']] },
  'Battle.net': { label: 'Battle.net', names: /battle[-_. ]?net/i, files: [[PF86, 'Battle.net', 'Battle.net Launcher.exe'], [PF86, 'Battle.net', 'Battle.net.exe']] },
  Rockstar: { label: 'Rockstar Games Launcher', names: /rockstar/i, files: [[PF, 'Rockstar Games', 'Launcher', 'Launcher.exe']] }
};
const EXE_NAMES = { EA: /^(eadesktop|ealauncher)\.exe$/i, Ubisoft: /^(ubisoftconnect|upc|uplay)\.exe$/i, 'Battle.net': /^battle\.net( launcher)?\.exe$/i, Rockstar: /^(launcher|launcherpatcher|rockstar-?games-?launcher)\.exe$/i };
const MAX_PREFIXES = 60;
const MAX_REG = 40 * 1024 * 1024;
const GAMEID_OK = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/;

const abs = p => typeof p === 'string' && p.startsWith('/') && p.length < 1024 && !/[\u0000-\u001f]/.test(p);
const trimEnd = p => String(p).replace(/\/+$/, '') || '/';

// ---------- Registre de Wine (« system.reg ») ----------

// Les textes du registre de Wine sont échappés : \\ \" \n \xNNNN.
function unescapeReg(s) {
  return String(s).replace(/\\(x[0-9a-fA-F]{1,4}|[0-7]{1,3}|.)/g, (m, c) => {
    if (c[0] === 'x' && c.length > 1) return String.fromCharCode(parseInt(c.slice(1), 16));
    if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8));
    return c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c === '0' ? '' : c;
  });
}

// { 'software\\wow6432node\\…' (en minuscules) : { name: dernière partie, values: {…} } } pour les seules clés utiles.
function parseSystemReg(text) {
  const keys = new Map();
  let current = null;
  const wanted = /\\(ubisoft\\launcher\\installs\\|ea games\\|rockstar games\\|currentversion\\uninstall\\)/i;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (line[0] === '[') {
      current = null;
      const end = line.lastIndexOf(']');
      if (end < 1) continue;
      const key = unescapeReg(line.slice(1, end));
      if (!wanted.test(key)) continue;
      const parts = key.split('\\');
      current = { name: parts[parts.length - 1], parent: parts.slice(0, -1).join('\\').toLowerCase(), values: {} };
      keys.set(key.toLowerCase(), current);
      continue;
    }
    if (!current || line[0] !== '"') continue;
    const m = /^"((?:[^"\\]|\\.)*)"=(?:str\(\d\):)?"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
    if (m) current.values[unescapeReg(m[1])] = unescapeReg(m[2]);
  }
  return keys;
}

const under = (keys, suffix) => Array.from(keys.values()).filter(k => k.parent.endsWith(suffix));

// Les jeux notés dans le registre d'un préfixe (chemins encore « Windows »).
function registryGames(text) {
  const keys = parseSystemReg(text);
  const uninstall = under(keys, 'currentversion\\uninstall');
  const out = [];
  const names = uninstall.filter(k => /^Uplay Install \d+$/i.test(k.name));
  for (const g of parseUbisoft([{ subkeys: under(keys, 'ubisoft\\launcher\\installs') }], names)) out.push({ launcher: 'Ubisoft', id: g.id, title: g.title, winPath: g.installPath });
  const blizzard = uninstall.filter(k => /blizzard|activision/i.test(val(k.values, 'Publisher')));
  for (const g of parseBlizzard(blizzard)) out.push({ launcher: 'Battle.net', id: g.id, title: g.title, winPath: g.installPath });
  for (const g of parseEaRegistry([{ subkeys: under(keys, '\\ea games') }])) out.push({ launcher: 'EA', id: g.id, title: g.title, winPath: g.installPath });
  for (const g of parseRockstar([{ subkeys: under(keys, '\\rockstar games') }])) out.push({ launcher: 'Rockstar', id: g.id, title: g.title, winPath: g.installPath });
  return out;
}

// ---------- Chemins ----------

// Retrouve un chemin sans tenir compte des majuscules (Windows n'en tient pas compte, Linux si). '' si introuvable.
async function findPath(o, base, parts) {
  let current = base;
  for (const part of parts) {
    const direct = P.join(current, part);
    if (await o.exists(direct)) { current = direct; continue; }
    let names = [];
    try { names = await o.readdir(current); } catch (e) { return ''; }
    const found = names.find(n => String(n).toLowerCase() === part.toLowerCase());
    if (!found) return '';
    current = P.join(current, String(found));
  }
  return current;
}

// « C:\Jeux\X » ou « C:/Jeux/X » dans le préfixe : le dossier Linux correspondant ('' si absent).
async function linuxPath(o, prefix, winPath) {
  const m = /^([A-Za-z]):[\\/]*(.*)$/.exec(String(winPath || '').trim());
  if (!m) return '';
  const letter = m[1].toLowerCase();
  const parts = m[2].split(/[\\/]+/).filter(Boolean);
  if (parts.some(p => p === '..' || p === '.')) return '';
  const base = letter === 'c' ? P.join(prefix, 'drive_c') : P.join(prefix, 'dosdevices', letter + ':');
  return findPath(o, base, parts);
}

// ---------- Les préfixes ----------

// Le préfixe d'un programme posé dans « …/drive_c/… ».
function prefixOfExe(exe) {
  const i = String(exe || '').indexOf('/drive_c/');
  return i > 0 ? exe.slice(0, i) : '';
}

// Les fiches des jeux de Lutris (« games/<nom>-<nombre>.yml ») : { slug, exe, prefix }. Lecture de deux lignes seulement.
function parseLutrisConfig(text) {
  const out = { exe: '', prefix: '' };
  let inGame = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (/^\S/.test(line)) { inGame = /^game:\s*$/.test(line); continue; }
    if (!inGame) continue;
    const m = /^\s+(exe|prefix):\s*(.+?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

async function lutrisConfigs(o, dirs) {
  const out = [];
  for (const dir of dirs) {
    let names = [];
    try { names = await o.readdir(dir); } catch (e) { continue; }
    for (const n of names.map(String).filter(n => n.endsWith('.yml')).slice(0, 300)) {
      let text = '';
      try { text = await o.readFile(P.join(dir, n)); } catch (e) { continue; }
      out.push(Object.assign({ slug: n.replace(/\.yml$/, '').replace(/-\d+$/, '') }, parseLutrisConfig(text)));
    }
  }
  return out;
}

function lutrisConfigDirs(home, env) {
  const data = env && env.XDG_DATA_HOME && P.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : P.join(home, '.local', 'share');
  const config = env && env.XDG_CONFIG_HOME && P.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : P.join(home, '.config');
  const flat = P.join(home, '.var', 'app', 'net.lutris.Lutris');
  return [P.join(data, 'lutris', 'games'), P.join(config, 'lutris', 'games'), P.join(flat, 'data', 'lutris', 'games'), P.join(flat, 'config', 'lutris', 'games')];
}

// Liste des préfixes à regarder : { prefix, app: 'faugus' | 'lutris', entries: [{ open, title, exe }] }.
function prefixesOf(faugus, lutris, configs) {
  const map = new Map();
  const add = (prefix, app, entry) => {
    if (!abs(prefix)) return;
    const key = trimEnd(prefix);
    if (!map.has(key)) {
      if (map.size >= MAX_PREFIXES) return;
      map.set(key, { prefix: key, app, entries: [] });
    }
    if (entry) map.get(key).entries.push(Object.assign({ app }, entry));
  };
  for (const g of faugus || []) {
    const open = GAMEID_OK.test(g.gameid || '') ? 'faugus:run/' + g.gameid : '';
    add(g.prefix || prefixOfExe(g.executable), 'faugus', { open, title: g.title || '', exe: g.executable || '' });
  }
  const seen = new Set();
  for (const g of lutris || []) {
    const open = Number.isInteger(g.id) && g.id > 0 ? 'lutris:rungameid/' + g.id : '';
    const cfg = (configs || []).find(c => c.slug === g.slug && (c.prefix || c.exe)) || {};
    if (cfg.slug) seen.add(cfg);
    const exe = cfg.exe || '';
    add(cfg.prefix || prefixOfExe(exe) || (g.runner === 'wine' ? g.installPath : ''), 'lutris', { open, title: g.title || g.slug || '', exe });
  }
  for (const c of configs || []) if (!seen.has(c)) add(c.prefix || prefixOfExe(c.exe), 'lutris', null);
  return Array.from(map.values());
}

// L'entrée de Faugus ou de Lutris qui ouvre ce launcher (jamais l'entrée d'un jeu posé dans le même préfixe).
function launcherEntry(launcher, entries) {
  const byExe = entries.find(e => e.open && EXE_NAMES[launcher].test(P.basename(String(e.exe).replace(/\\/g, '/'))));
  if (byExe) return byExe;
  return entries.find(e => e.open && STORES[launcher].names.test(e.title)) || null;
}

// ---------- Recherche complète ----------

// o : { home, env, exists(fichier), readFile(fichier), readdir(dossier), faugus: [...], lutris: [...] }
// → { launchers: { EA: { app, open, prefix } … }, games: [{ launcher, id, title, installPath, app, open }], lines }
async function detect(o) {
  const res = { launchers: {}, games: [], lines: [] };
  if (!o || !o.readdir) return res;
  const configs = await lutrisConfigs(o, lutrisConfigDirs(o.home, o.env || {}));
  const seen = new Set();
  for (const p of prefixesOf(o.faugus, o.lutris, configs)) {
    const drive = P.join(p.prefix, 'drive_c');
    if (!(await o.exists(drive))) continue;
    const here = [];
    for (const [launcher, def] of Object.entries(STORES)) {
      let found = false;
      for (const parts of def.files) if (await findPath(o, drive, parts)) { found = true; break; }
      if (!found) continue;
      here.push(launcher);
      const entry = launcherEntry(launcher, p.entries);
      const info = { app: entry ? entry.app : p.app, open: entry ? entry.open : '', prefix: p.prefix };
      if (!res.launchers[launcher] || (!res.launchers[launcher].open && info.open)) res.launchers[launcher] = info;
      res.lines.push(def.label + ' : trouvé dans un dossier de ' + (info.app === 'faugus' ? 'Faugus' : 'Lutris') + (info.open ? '' : ' (sans raccourci pour l\'ouvrir directement)'));
    }
    if (!here.length) continue;
    let text = '';
    try { text = await o.readFile(P.join(p.prefix, 'system.reg')); } catch (e) { continue; }
    if (text.length > MAX_REG) continue;
    for (const g of registryGames(text)) {
      if (!here.includes(g.launcher)) continue;
      const installPath = await linuxPath(o, p.prefix, g.winPath);
      if (!installPath) continue;
      let id = g.id;
      let title = g.title;
      if (g.launcher === 'EA') {
        const xmlFile = await findPath(o, installPath, ['__Installer', 'installerdata.xml']);
        if (xmlFile) {
          try {
            const info = parseInstallerData(await o.readFile(xmlFile));
            id = info.id || id;
            title = info.title || title;
          } catch (e) { /* le nom du registre suffit */ }
        }
      }
      const key = g.launcher + '|' + id;
      if (!title || seen.has(key)) continue;
      seen.add(key);
      const entry = launcherEntry(g.launcher, p.entries);
      res.games.push({ launcher: g.launcher, id: String(id), title, installPath, app: entry ? entry.app : p.app, open: entry ? entry.open : '' });
    }
  }
  if (res.games.length) res.lines.push('Jeux trouvés dans ces programmes : ' + res.games.length);
  return res;
}

module.exports = { STORES, parseSystemReg, registryGames, parseLutrisConfig, lutrisConfigs, lutrisConfigDirs, prefixesOf, launcherEntry, linuxPath, findPath, detect };
