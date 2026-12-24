'use strict';
// 1.1 (Linux) : retrouver et ouvrir Heroic et Faugus Launcher depuis Omni Gaming.
//
//   Heroic  : « heroic://launch?appName=…&runner=… » (le seul lien que Heroic comprend). Pour LANCER un jeu installé (pour installer, Heroic est ouvert sans lien, voir service.js).
//   Faugus  : « faugus-launcher --game <identifiant> » (identifiant lu dans games.json). Flatpak : « flatpak run io.github.Faugus.faugus-launcher --game … ».
//
// Aucune commande n'est jamais construite à partir d'un texte libre : un programme trouvé sur le disque + une liste d'arguments (jamais de shell).
// Tout est injecté (système de fichiers, variables d'environnement) : la recherche se teste avec de faux dossiers.
const path = require('path');

const HEROIC_FLATPAK = 'com.heroicgameslauncher.hgl';
const FAUGUS_FLATPAK = 'io.github.Faugus.faugus-launcher';

const APPS = {
  heroic: { label: 'Heroic', names: ['heroic'], flatpak: HEROIC_FLATPAK },
  faugus: { label: 'Faugus Launcher', names: ['faugus-launcher'], flatpak: FAUGUS_FLATPAK },
  lutris: { label: 'Lutris', names: ['lutris'], flatpak: 'net.lutris.Lutris' }   // 1.2.2
};

// Boutiques dont Heroic sait installer les jeux, avec le nom que Heroic donne à chacune.
const HEROIC_RUNNERS = { Epic: 'legendary', GOG: 'gog', Amazon: 'nile' };
const ID_OK = /^[A-Za-z0-9_.:-]{1,120}$/;
const GAMEID_OK = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/;   // jamais de « - » au début : l'identifiant ne peut pas passer pour une option

const viaHeroic = (launcher) => Object.prototype.hasOwnProperty.call(HEROIC_RUNNERS, launcher);

// Lien qui demande à Heroic d'ouvrir un jeu (il propose de l'installer s'il ne l'est pas encore). '' si le jeu n'a pas d'identifiant utilisable.
function heroicLink(src) {
  if (!src || !viaHeroic(src.launcher)) return '';
  const id = String(src.externalId == null ? '' : src.externalId);
  if (!ID_OK.test(id)) return '';
  return 'heroic://launch?appName=' + encodeURIComponent(id) + '&runner=' + HEROIC_RUNNERS[src.launcher];
}

// Arguments pour lancer un jeu de Faugus ; [] si l'identifiant n'est pas sûr.
function faugusArgs(gameid) {
  return GAMEID_OK.test(String(gameid || '')) ? ['--game', String(gameid)] : [];
}

// Environnement propre pour un programme lancé depuis l'AppImage d'Omni Gaming : les dossiers de l'AppImage (APPDIR) ne doivent pas
// se retrouver dans le PATH ou les bibliothèques d'un autre programme.
const LIST_VARS = ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'XDG_CONFIG_DIRS', 'GIO_EXTRA_MODULES', 'GST_PLUGIN_SYSTEM_PATH', 'PERLLIB', 'PYTHONPATH'];
const SINGLE_VARS = ['GSETTINGS_SCHEMA_DIR', 'QT_PLUGIN_PATH', 'GDK_PIXBUF_MODULE_FILE'];
function cleanEnv(env) {
  const e = Object.assign({}, env || {});
  const app = typeof e.APPDIR === 'string' && e.APPDIR.length > 1 ? e.APPDIR.replace(/\/+$/, '') : '';
  for (const k of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']) delete e[k];
  if (!app) return e;
  const inside = (p) => p === app || p.startsWith(app + '/');
  for (const k of LIST_VARS) {
    if (typeof e[k] !== 'string') continue;
    const kept = e[k].split(':').filter(p => p && !inside(p));
    if (kept.length) e[k] = kept.join(':'); else delete e[k];
  }
  for (const k of SINGLE_VARS) if (typeof e[k] === 'string' && inside(e[k])) delete e[k];
  return e;
}

// Cherche le programme : d'abord installé « en natif » (dans le PATH ou les dossiers habituels), sinon en Flatpak.
// Renvoie { kind: 'natif' | 'flatpak', file, args, env } ou null.
async function find(name, o) {
  const app = APPS[name];
  if (!app) return null;
  const home = o && o.home ? o.home : '';
  const env = cleanEnv((o && o.env) || {});
  const exists = (o && o.exists) || (async () => false);
  const dirs = [];
  const add = (d) => { if (typeof d === 'string' && d.startsWith('/') && !dirs.includes(d)) dirs.push(d); };
  String(env.PATH || '').split(':').forEach(add);
  ['/usr/bin', '/usr/local/bin', '/run/current-system/sw/bin', '/opt/Heroic', '/opt/heroic'].forEach(add);
  if (home) [path.join(home, '.nix-profile', 'bin'), path.join(home, '.local', 'bin'), path.join('/etc/profiles/per-user', path.basename(home), 'bin')].forEach(add);
  const inDirs = async (bin) => { for (const d of dirs) { const f = path.join(d, bin); if (await exists(f)) return f; } return ''; };
  for (const n of app.names) {
    const f = await inDirs(n);
    if (f) return { kind: 'natif', file: f, args: [], env };
  }
  const flatpakHere = home && ((await exists(path.join(home, '.var', 'app', app.flatpak))) || (await exists(path.join('/var/lib/flatpak/app', app.flatpak)))
    || (await exists(path.join(home, '.local', 'share', 'flatpak', 'app', app.flatpak))));
  if (flatpakHere) {
    const fp = await inDirs('flatpak');
    if (fp) return { kind: 'flatpak', file: fp, args: ['run', app.flatpak], env };
  }
  return null;
}

module.exports = { APPS, HEROIC_FLATPAK, FAUGUS_FLATPAK, HEROIC_RUNNERS, viaHeroic, heroicLink, faugusArgs, cleanEnv, find, GAMEID_OK };
