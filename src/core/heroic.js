'use strict';
// 1.1.2 (demandé) : Heroic Games Launcher sous Windows, pour le choix « Via Heroic » à l'installation (Epic, GOG, Amazon).
// Omni Gaming trouve Heroic, lit sa version, lui envoie un lien, et lit (sans rien écrire) la liste des jeux qu'il a installés.
// Sous Linux, voir linuxapps.js et linuxgames.js. Tout est injecté (fichiers, commande) : rien ici ne demande un vrai Windows.

const path = require('path');
const linuxgames = require('./linuxgames');
const { heroicLink, viaHeroic } = require('./linuxapps');

const win = path.win32;
const winAbs = p => typeof p === 'string' && /^[A-Za-z]:[\\/]/.test(p) && p.length < 1024 && !/[\u0000-\u001f"<>|?*]/.test(p);

// Emplacements habituels de l'installeur de Heroic (pour la personne seule, puis pour tout le PC).
function exeCandidates(env) {
  const e = env || {};
  return [
    e.LOCALAPPDATA && win.join(e.LOCALAPPDATA, 'Programs', 'heroic', 'Heroic.exe'),
    e.ProgramFiles && win.join(e.ProgramFiles, 'Heroic', 'Heroic.exe'),
    e['ProgramFiles(x86)'] && win.join(e['ProgramFiles(x86)'], 'Heroic', 'Heroic.exe')
  ].filter(winAbs);
}

async function findExe(env, exists) {
  for (const f of exeCandidates(env)) { try { if (await exists(f)) return f; } catch (e) { /* suivant */ } }
  return '';
}

// Version écrite dans le fichier Heroic.exe ; '' si elle n'a pas pu être lue.
async function readVersion(file, exec) {
  if (!winAbs(file)) return '';
  // PowerShell traite aussi les apostrophes typographiques comme des guillemets : elles sont toutes doublées (comme dans selfmanage).
  const script = "(Get-Item -LiteralPath '" + file.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&') + "').VersionInfo.ProductVersion";
  try {
    const r = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 15000 });
    const m = /^\s*(\d{1,3}\.\d{1,3}(\.\d{1,5})?)/.exec(String((r && r.stdout) || ''));
    return r && r.code === 0 && m ? m[1] : '';
  } catch (e) { return ''; }
}

// Avant la 2.9, Heroic ne comprenait que « heroic://launch/<identifiant> » (forme que les versions récentes acceptent toujours).
function isOld(version) {
  const m = /^(\d+)\.(\d+)/.exec(String(version || ''));
  return !!m && (Number(m[1]) < 2 || (Number(m[1]) === 2 && Number(m[2]) < 9));
}

// Le lien à envoyer à Heroic, adapté à sa version ; '' si le jeu n'a pas d'identifiant utilisable.
function link(src, version) {
  const full = heroicLink(src);
  return full && isOld(version) ? 'heroic://launch/' + encodeURIComponent(String(src.externalId)) : full;
}

const FILES = [
  ['legendary', ['legendaryConfig', 'legendary', 'installed.json'], linuxgames.parseLegendary],
  ['gog', ['gog_store', 'installed.json'], linuxgames.parseGog],
  ['nile', ['nile_config', 'nile', 'installed.json'], linuxgames.parseNile]
];
const LAUNCHER_OF = { legendary: 'Epic', gog: 'GOG', nile: 'Amazon' };

// Jeux installés vus par Heroic (%APPDATA%\heroic) dont le dossier existe vraiment : [{ launcher, appName, title, installPath, link }].
async function readInstalled({ env, exists, readFile }) {
  const base = env && env.APPDATA ? win.join(env.APPDATA, 'heroic') : '';
  const out = [];
  if (!winAbs(base) || !(await exists(base))) return out;
  for (const [runner, rel, parse] of FILES) {
    let data;
    try { data = JSON.parse(String(await readFile(win.join(base, ...rel))).replace(/^\uFEFF/, '')); } catch (e) { continue; }   // magasin non utilisé
    for (const g of parse(data, winAbs)) {
      if (!(await exists(g.installPath))) continue;
      const src = { launcher: LAUNCHER_OF[runner], externalId: g.appName };
      const url = heroicLink(src);
      if (url) out.push({ launcher: src.launcher, appName: g.appName, title: g.title, installPath: g.installPath, link: url });
    }
  }
  return out;
}

module.exports = { exeCandidates, findExe, readVersion, isOld, link, readInstalled, viaHeroic };
