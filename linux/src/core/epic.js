'use strict';
// Epic Games : deux sources complémentaires.
//  1. Le launcher Epic officiel (Windows) : il écrit un petit fichier .item par jeu installé. On les lit,
//     sans connexion, et on lance / installe via le launcher Epic lui-même (lien com.epicgames.launcher://).
//  2. Legendary (outil libre, celui de Heroic), après connexion : la liste de tous les jeux du compte.
// Aucun fichier de jeu n'est modifié, aucune protection n'est contournée.

const path = require('path');
const os = require('os');
const fsp = require('fs/promises');
const { execFile, spawn } = require('child_process');
const { killTree } = require('./dlrun');
const tools = require('./exec');

const lastLines = text => tools.lastLines(text, 500);

const LOGIN_URL = 'https://www.epicgames.com/id/login?responseType=code';
// Agent utilisateur du launcher : c'est ce qu'utilise Heroic pour que la page de connexion renvoie un code.
const LOGIN_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) EpicGamesLauncher';
const NOT_LOGGED = '<not logged in>';

// ---------- Jeux installés avec le launcher Epic ----------

function manifestsDir(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const env = o.env || process.env;
  if (platform !== 'win32') return null;
  return path.join(env.ProgramData || env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
}

const str = v => (typeof v === 'string' ? v.trim() : '');

function launchUri(appName, namespace, catalogItemId, forInstall) {
  const app = str(appName);
  if (!app) return '';
  const id = str(namespace) && str(catalogItemId)
    ? encodeURIComponent(namespace) + '%3A' + encodeURIComponent(catalogItemId) + '%3A' + encodeURIComponent(app)
    : encodeURIComponent(app);
  // Pas d'action « installer » documentée : sans « silent », le launcher s'ouvre sur le jeu.
  return 'com.epicgames.launcher://apps/' + id + (forInstall ? '?action=launch' : '?action=launch&silent=true');
}

// Les fiches du launcher sont parfois écrites avec un BOM (U+FEFF) : JSON.parse le refuse, la fiche serait « illisible ».
const stripBom = t => String(t == null ? '' : t).replace(/^\uFEFF/, '');

async function readInstalledFromLauncher(dir) {
  const out = { found: false, games: [], warnings: [] };
  if (!dir) return out;
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch (e) {
    if (e.code !== 'ENOENT') out.warnings.push('Epic : dossier du launcher illisible (' + e.code + ').');
    return out;
  }
  out.found = true;
  out.ignored = [];
  out.read = 0;
  let unreadable = 0;
  for (const name of names) {
    if (!/\.item$/i.test(name)) continue;
    let m;
    try {
      m = JSON.parse(stripBom(await fsp.readFile(path.join(dir, name), 'utf8')));
    } catch (e) {
      unreadable++;
      continue;
    }
    out.read++;
    const app = str(m.AppName);
    const title = str(m.DisplayName);
    if (!app || !title) continue;
    const dirPath = str(m.InstallLocation);
    // Ce qui est écarté est gardé à part (avec la raison) : si le jeu est déjà dans ta bibliothèque Epic, il sera quand même marqué installé.
    if (m.bIsIncompleteInstall === true) { out.ignored.push({ appName: app, title, installPath: dirPath, reason: 'incomplete' }); continue; }
    if (str(m.MainGameAppName) && str(m.MainGameAppName) !== app) { out.ignored.push({ appName: app, title, installPath: dirPath, reason: 'dlc' }); continue; } // contenu additionnel (DLC)
    const cats = Array.isArray(m.AppCategories) ? m.AppCategories.map(c => String(c).toLowerCase()) : [];
    if (cats.length && !cats.includes('games')) { out.ignored.push({ appName: app, title, installPath: dirPath, reason: 'category' }); continue; } // Unreal Engine, outils...
    out.games.push({
      appName: app, title,
      namespace: str(m.CatalogNamespace), catalogItemId: str(m.CatalogItemId),
      installPath: dirPath,
      installSize: Number(m.InstallSize) > 0 ? Number(m.InstallSize) : 0,
      launchUri: launchUri(app, m.CatalogNamespace, m.CatalogItemId)
    });
  }
  if (unreadable) out.warnings.push('Epic : ' + unreadable + ' fiche' + (unreadable > 1 ? 's' : '') + ' du launcher illisible' + (unreadable > 1 ? 's' : '') + '.');
  return out;
}

// Deuxième avis : le launcher tient aussi une liste de tout ce qui est installé (LauncherInstalled.dat). Elle ne sert qu'à retrouver des jeux déjà connus
// d'Omni (même identifiant) : elle contient aussi les extensions et les outils, que l'on n'ajoute jamais à la bibliothèque.
function installedDatPath(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const env = o.env || process.env;
  if (platform !== 'win32') return null;
  return path.join(env.ProgramData || env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat');
}

async function readInstalledDat(file) {
  const out = { found: false, entries: [], warnings: [] };
  if (!file) return out;
  let text;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch (e) {
    return out;
  }
  let data;
  try {
    data = JSON.parse(stripBom(text));
  } catch (e) {
    out.warnings.push('Epic : la liste LauncherInstalled.dat est illisible.');
    return out;
  }
  out.found = true;
  const list = data && Array.isArray(data.InstallationList) ? data.InstallationList : [];
  for (const x of list) {
    const app = str(x && x.AppName);
    if (!app) continue;
    out.entries.push({ appName: app, installPath: str(x.InstallLocation) });
  }
  return out;
}

// 0.40.3 : le NOUVEAU launcher d'Epic (fin 2026) ne range plus ses jeux installés dans ProgramData : il les inscrit dans
// %LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl (une ligne d'en-tête, puis une ligne JSON par installation, sans titre de jeu :
// on rapproche par identifiant, comme pour LauncherInstalled.dat). Lecture seule ; les deux anciens fichiers restent lus (des PC ont encore l'ancien launcher).
function installationsPath(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const env = o.env || process.env;
  if (platform !== 'win32') return null;
  const base = env.LOCALAPPDATA || env.LocalAppData || (env.USERPROFILE ? path.join(env.USERPROFILE, 'AppData', 'Local') : '');
  return base ? path.join(base, 'com.epicgames.eglv2', 'installations.jsonl') : null;
}

const pick = (o, ...keys) => { for (const k of keys) { if (o && o[k] != null && o[k] !== '') return o[k]; } return ''; };

async function readInstallations(file) {
  const out = { found: false, entries: [], warnings: [], lines: 0, skipped: [] };
  if (!file) return out;
  let text;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') out.warnings.push('Epic : la liste installations.jsonl du nouveau launcher est illisible (' + e.code + ').');
    return out;
  }
  out.found = true;
  let bad = 0;
  for (const raw of stripBom(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    out.lines++;
    let x;
    try { x = JSON.parse(line); } catch (e) { bad++; continue; }
    if (!x || typeof x !== 'object') continue;
    const app = str(pick(x, 'artifactId', 'appName', 'AppName'));
    const dir = str(pick(x, 'dir', 'installLocation', 'InstallLocation'));
    if (!app && !dir) continue;                                   // ligne d'en-tête (version du format, etc.)
    const complete = x.complete;
    const parent = str(pick(x, 'parentInstallationId'));
    const e = {
      appName: app, installPath: dir,
      namespace: str(pick(x, 'namespace', 'catalogNamespace')), catalogItemId: str(pick(x, 'itemId', 'catalogItemId')),
      complete: complete === undefined ? true : complete !== false && complete !== 'false' && complete !== 0,
      launchExecutable: str(pick(x, 'launchExecutable')), parent
    };
    if (!app) { out.skipped.push({ dir, reason: 'noid' }); continue; }
    if (!e.complete) { out.skipped.push({ appName: app, installPath: dir, reason: 'incomplete' }); continue; }
    if (parent) { out.skipped.push({ appName: app, installPath: dir, reason: 'dlc' }); continue; }   // extension : pointe vers le jeu de base
    out.entries.push(e);
  }
  if (bad) out.warnings.push('Epic : ' + bad + ' ligne' + (bad > 1 ? 's' : '') + ' de installations.jsonl illisible' + (bad > 1 ? 's' : '') + '.');
  return out;
}

// ---------- Ce que renvoie Legendary ----------

const COVER_TYPES = ['DieselGameBoxTall', 'OfferImageTall', 'Thumbnail', 'DieselStoreFrontTall'];
const WIDE_TYPES = ['DieselGameBox', 'OfferImageWide', 'DieselStoreFrontWide'];

function safeImage(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return '';
    return /(^|\.)(epicgames\.com|unrealengine\.com)$/i.test(u.hostname) ? u.toString() : '';
  } catch (e) {
    return '';
  }
}

// Les serveurs d'images d'Epic savent réduire une image : une pochette de 1200×1600 est inutile ici.
function smaller(url) {
  if (!url || /\?/.test(url)) return url;
  return url + '?h=480&quality=medium&resize=1&w=360';
}

function pickImages(keyImages) {
  const imgs = Array.isArray(keyImages) ? keyImages : [];
  const find = types => {
    for (const t of types) {
      const hit = imgs.find(i => i && i.type === t && safeImage(i.url));
      if (hit) return safeImage(hit.url);
    }
    return '';
  };
  const tall = find(COVER_TYPES);
  const wide = find(WIDE_TYPES);
  // hero : la grande image large, gardée à part (fond d'écran du mode console) même quand l'affiche en hauteur sert de pochette
  if (tall) return { cover: smaller(tall), coverFallback: tall, hero: wide };
  if (wide) return { cover: smaller(wide), coverFallback: wide, hero: wide };
  return { cover: '', coverFallback: '', hero: '' };
}

function attr(meta, name) {
  const a = meta && meta.customAttributes;
  if (!a) return '';
  if (Array.isArray(a)) {
    const hit = a.find(x => x && x.key === name);
    return hit ? str(hit.value) : '';
  }
  return a[name] ? str(a[name].value) : '';
}

function storeUrl(meta) {
  const slug = attr(meta, 'com.epicgames.app.productSlug').replace(/\/home$/i, '');
  return /^[a-z0-9][a-z0-9-]*$/i.test(slug) ? 'https://store.epicgames.com/p/' + slug.toLowerCase() : '';
}

function jsonFrom(stdout) {
  const text = String(stdout || '').trim();
  if (!text) throw new Error('Legendary n\'a rien renvoyé.');
  try {
    return JSON.parse(text);
  } catch (e) {
    // Par sécurité : si des lignes de texte précèdent le JSON, on les saute.
    const re = /^[ \t]*[[{]/gm;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m.index === 0) continue;
      try { return JSON.parse(text.slice(m.index)); } catch (e2) { /* ligne suivante */ }
    }
    throw new Error('Réponse de Legendary illisible.');
  }
}

function parseOwned(stdout) {
  const data = jsonFrom(stdout);
  if (!Array.isArray(data)) throw new Error('Réponse de Legendary inattendue.');
  const games = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const meta = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const appName = str(item.app_name);
    const title = str(item.app_title) || str(meta.title);
    if (!appName || !title) continue;
    if (meta.mainGameItem) continue; // contenu additionnel rangé par erreur au premier niveau
    const namespace = str(meta.namespace);
    const catalogItemId = str(meta.id);
    const g = Object.assign({
      appName, title, namespace, catalogItemId,
      launchUri: launchUri(appName, namespace, catalogItemId),
      storeUrl: storeUrl(meta),
      developers: str(meta.developer) ? [str(meta.developer)] : [],
      description: str(meta.description).slice(0, 2000)
    }, pickImages(meta.keyImages));
    games.push(g);
  }
  return games;
}

function parseStatus(stdout) {
  const data = jsonFrom(stdout);
  const account = str(data && data.account);
  const loggedIn = !!account && account !== NOT_LOGGED;
  return { loggedIn, account: loggedIn ? account : '' };
}

// Le code de connexion arrive soit dans l'adresse (https://localhost/...?code=...), soit dans une page JSON.
function codeFromUrl(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.hostname !== 'localhost') return '';
    const code = u.searchParams.get('code') || '';
    return /^[A-Za-z0-9_-]{8,200}$/.test(code) ? code : '';
  } catch (e) {
    return '';
  }
}

function codeFromRedirectPage(text) {
  try {
    const j = JSON.parse(String(text || '').trim());
    const code = j && typeof j.authorizationCode === 'string' ? j.authorizationCode : '';
    return /^[A-Za-z0-9_-]{8,200}$/.test(code) ? code : '';
  } catch (e) {
    return '';
  }
}

// ---------- Jeux installés par Legendary ----------
// Legendary garde la liste de ses installations dans installed.json (dossier de configuration) :
// on la lit directement, sans lancer le programme ni toucher au réseau.

const APP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

function parseInstalledJson(text) {
  let data;
  try { data = JSON.parse(String(text || '').replace(/^\uFEFF/, '')); } catch (e) { return []; }
  if (!data || typeof data !== 'object') return [];
  const out = [];
  for (const [key, g] of Object.entries(data)) {
    if (!g || typeof g !== 'object' || g.is_dlc) continue;
    const appName = String(g.app_name || key || '');
    if (!APP_NAME_RE.test(appName) || !g.install_path) continue;
    out.push({
      appName, title: String(g.title || appName), installPath: String(g.install_path),
      installSize: Number(g.install_size) > 0 ? Number(g.install_size) : 0, executable: String(g.executable || '')
    });
  }
  return out;
}

// « legendary list-installed --tsv » : colonnes « App name, …, Update available, … » (1.1.3).
function parseUpdatesTsv(text) {
  const rows = String(text || '').split(/\r?\n/).filter(Boolean).map(l => l.split('\t'));
  const head = rows.shift() || [];
  const iName = head.indexOf('App name');
  const iUp = head.indexOf('Update available');
  if (iName < 0 || iUp < 0) return [];
  return rows.filter(r => r[iName]).map(r => ({ appName: r[iName], update: /^true$/i.test(String(r[iUp] || '').trim()) }));
}

async function readInstalledFromLegendary(configDir) {
  try {
    return parseInstalledJson(await fsp.readFile(path.join(configDir, 'installed.json'), 'utf8'));
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
}

// Lignes de progression écrites par Legendary pendant « install » (journal du gestionnaire de téléchargement) :
//   = Progress: 3.45% (47/1359), Running for 00:00:10, ETA: 00:04:12
//   + Download\t- 2.55 MiB/s (raw) / 14.18 MiB/s (decompressed)
function parseProgress(line) {
  const s = String(line || '');
  let m = /Progress:\s*([\d.]+)%\s*\((\d+)\/(\d+)\),\s*Running for\s*(\d+):(\d+):(\d+),\s*ETA:\s*(\d+):(\d+):(\d+)/.exec(s);
  if (m) {
    return {
      percent: Math.max(0, Math.min(100, Number(m[1]))),
      etaSeconds: Number(m[7]) * 3600 + Number(m[8]) * 60 + Number(m[9])
    };
  }
  m = /Download\s*-\s*([\d.]+)\s*MiB\/s\s*\(raw\)/.exec(s);
  if (m) return { speed: Number(m[1]) * 1048576 };
  return null;
}

// Tailles annoncées par Legendary avant de demander confirmation :
//   Install size: 1234.56 MiB
//   Download size: 456.78 MiB (Compression savings: 12.3%)
function parseSizeLines(text) {
  const s = String(text || '');
  const mib = (re) => { const m = re.exec(s); return m ? Math.round(Number(m[1]) * 1048576) : 0; };
  const installBytes = mib(/Install size:\s*([\d.]+)\s*MiB/i);
  const downloadBytes = mib(/Download size:\s*([\d.]+)\s*MiB/i);
  return installBytes || downloadBytes ? { installBytes, downloadBytes } : null;
}

// ---------- Lancer Legendary ----------

function defaultExec(file, args, opts) {
  return new Promise(resolve => {
    execFile(file, args, {
      env: opts.env, timeout: opts.timeout, windowsHide: true, maxBuffer: 200 * 1024 * 1024
    }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : -1) : 0,
        stdout: String(stdout || ''), stderr: String(stderr || ''),
        timedOut: !!(err && err.killed), error: err && typeof err.code === 'string' ? err.code : ''
      });
    }).stdin?.end();
  });
}

const LOGIN_ERRORS = /(no saved credentials|not logged in|login failed|log in failed|invalid_grant|refresh token|re-?authenticate|please log in)/i;

function createLegendary(opts) {
  const o = opts || {};
  const resolveTool = o.resolveTool; // () => { ok, path }
  const exec = o.exec || defaultExec;
  const configDir = o.configDir;
  const log = o.log || (() => {});
  const baseEnv = o.env || process.env;
  const certEnv = () => (o.certs ? o.certs.toolEnv() : {});   // 1.3.12 : voir core/certs.js
  const spawnImpl = o.spawn || spawn;
  const launchWindowMs = o.launchWindowMs === undefined ? 8000 : o.launchWindowMs;
  const tmpRoot = o.tmpDir || os.tmpdir();
  const sizeTimeoutMs = o.sizeTimeoutMs === undefined ? 120000 : o.sizeTimeoutMs;

  // 1.3.4 : Legendary ne fait qu'une chose à la fois sur sa liste des jeux installés (un « verrou »). Deux demandes de taille en même temps, ou une
  // demande pendant une installation, échouaient (vu sur Bazzite). Les tailles passent une par une ; une installation passe devant.
  let sizeQueue = Promise.resolve();
  const sizing = new Map();   // jeu -> demande de taille en cours ou en attente
  let installing = 0, sizeChild = null, sizeDone = Promise.resolve();

  async function run(args, timeout) {
    const tool = await resolveTool();
    if (!tool || !tool.ok) {
      const e = new Error('Legendary n\'est pas installé.');
      e.code = 'notool';
      throw e;
    }
    await fsp.mkdir(configDir, { recursive: true });
    const env = () => Object.assign({}, baseEnv, certEnv(), { LEGENDARY_CONFIG_PATH: configDir, PYTHONIOENCODING: 'utf-8' });
    let r = await exec(tool.path, args, { env: env(), timeout });
    if (r.code !== 0 && o.certs && await o.certs.retry(r.stderr)) r = await exec(tool.path, args, { env: env(), timeout });
    // On ne journalise jamais les arguments (le code de connexion y passe) : seulement la commande.
    if (r.code !== 0) log('Legendary ' + args[0] + ' : code ' + r.code + (r.timedOut ? ' (trop long)' : '') + ' — ' + lastLines(r.stderr));
    return r;
  }

  // 2.1.5 : « sync-saves ». Sa sortie peut contenir des identifiants de compte : elle est rendue à l'appelant, jamais journalisée.
  async function saveSync(args, timeout) {
    const tool = await resolveTool();
    if (!tool || !tool.ok) return { code: 127, stdout: '', stderr: '' };
    await fsp.mkdir(configDir, { recursive: true });
    const env = () => Object.assign({}, baseEnv, certEnv(), { LEGENDARY_CONFIG_PATH: configDir, PYTHONIOENCODING: 'utf-8' });
    let r = await exec(tool.path, ['-y', 'sync-saves'].concat(args), { env: env(), timeout });
    if (r.code !== 0 && o.certs && await o.certs.retry(r.stderr)) r = await exec(tool.path, ['-y', 'sync-saves'].concat(args), { env: env(), timeout });
    return r;
  }

  async function status() {
    const r = await run(['status', '--offline', '--json'], 60 * 1000);
    if (r.code !== 0) throw new Error('Legendary ne répond pas (code ' + r.code + ').');
    return parseStatus(r.stdout);
  }

  async function auth(code) {
    const r = await run(['auth', '--code=' + code], 2 * 60 * 1000);
    const st = await status();
    if (!st.loggedIn) {
      const e = new Error('Epic a refusé la connexion. Réessaie ; si cela recommence, les détails sont dans journal.txt.');
      e.code = 'auth';
      if (r.code === 0) log('Legendary auth : terminé sans connexion — ' + lastLines(r.stderr));
      throw e;
    }
    return st;
  }

  async function logout() {
    await run(['auth', '--delete'], 60 * 1000);
    return { ok: true };
  }

  async function listOwned() {
    const r = await run(['list', '--json', '--third-party'], 15 * 60 * 1000);
    if (r.code !== 0 || !String(r.stdout).trim()) {
      const e = new Error(r.timedOut ? 'Legendary a mis trop de temps à répondre.' : 'Legendary n\'a pas pu lire la liste de tes jeux.');
      if (LOGIN_ERRORS.test(r.stderr)) e.code = 'login';
      throw e;
    }
    return parseOwned(r.stdout);
  }

  // Installation dans le dossier choisi. Retourne tout de suite { done, cancel } ; « done » se termine avec
  // { code, canceled, tail } (tail : dernières lignes du journal de Legendary, pour expliquer un échec).
  async function startInstall(appName, basePath, onProgress, extra) {
    if (!APP_NAME_RE.test(String(appName || ''))) throw new Error('Nom de jeu Epic invalide.');
    const x = extra || {};
    const mode = x.mode || 'install';
    const base = String(basePath || '');
    if (mode === 'install' && (!base || base.startsWith('-') || !(path.isAbsolute(base) || path.win32.isAbsolute(base)))) throw new Error('Dossier d\'installation invalide.');
    const tool = await resolveTool();
    if (!tool || !tool.ok) { const e = new Error('Legendary n\'est pas installé.'); e.code = 'notool'; throw e; }
    await fsp.mkdir(configDir, { recursive: true });
    const env = Object.assign({}, baseEnv, certEnv(), { LEGENDARY_CONFIG_PATH: configDir, PYTHONIOENCODING: 'utf-8' });
    // -y : répond « oui » aux questions ; sans DLC ni téléchargements optionnels : le jeu de base seulement.
    // 1.1.3 : « update » (mise à jour seulement) et « repair » (vérifie les fichiers et retélécharge les abîmés) ; DLC possédés à la demande.
    const modeArgs = mode === 'update' ? ['--update-only'] : mode === 'repair' ? ['--repair', '--repair-and-update'] : [];
    const workers = x.workers > 0 ? ['--max-workers', String(Math.min(16, Math.round(x.workers)))] : [];
    // 1.1.4 : « dlcApps » = les seuls DLC choisis. Le jeu de base d'abord sans DLC, puis chaque DLC choisi avec son propre nom Legendary.
    const picked = x.dlc && Array.isArray(x.dlcApps) ? x.dlcApps.filter(v => APP_NAME_RE.test(String(v))) : null;
    const args = ['-y', 'install', appName, ...modeArgs];
    if (mode === 'install') args.push('--base-path', base);
    args.push(x.dlc && !picked ? '--with-dlcs' : '--skip-dlcs', '--skip-sdl', ...workers);
    // L'installation passe devant : une demande de taille encore en cours est arrêtée (elle garderait le verrou).
    installing++;
    if (sizeChild) {
      try { sizeChild.kill(); } catch (e) { /* déjà terminée */ }
      await Promise.race([sizeDone, new Promise(r => setTimeout(r, 3000).unref())]);
    }
    const over = d => { installing--; return d; };
    const fail = e => { installing--; throw e; };
    let base1;
    try { base1 = runInstall(tool, env, args, onProgress); } catch (e) { fail(e); }
    if (!picked || !picked.length) return { done: base1.done.then(over, fail), cancel: base1.cancel };
    let current = base1, stopped = false;
    const done = (async () => {
      const first = await base1.done;
      if (first.code !== 0 || first.canceled || stopped) return first;
      let failed = 0;
      for (const app of picked) {
        if (stopped) return Object.assign({}, first, { canceled: true });
        current = runInstall(tool, env, ['-y', 'install', app, ...modeArgs, '--skip-sdl', ...workers], onProgress);
        const d = await current.done;
        if (d.canceled || stopped) return d;
        if (d.code !== 0) failed++;
      }
      return failed ? Object.assign({}, first, { dlcFailed: failed }) : first;
    })();
    return { done: done.then(over, fail), cancel: () => { stopped = true; current.cancel(); } };
  }

  // Une exécution de « legendary install » : avancement lu dans son journal.
  function runInstall(tool, env, args, onProgress) {
    const child = spawnImpl(tool.path, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const tail = [];
    let canceled = false;
    const feed = (chunk, state) => {
      state.buf += String(chunk);
      const parts = state.buf.split(/\r|\n/);
      state.buf = parts.pop();
      for (const line of parts) {
        const t = line.trim();
        if (!t) continue;
        tail.push(t);
        if (tail.length > 12) tail.shift();
        const p = parseProgress(t);
        if (p && onProgress) { try { onProgress(p); } catch (e) { /* l'affichage ne doit jamais arrêter le téléchargement */ } }
      }
    };
    const out = { buf: '' };
    const err = { buf: '' };
    if (child.stdout) child.stdout.on('data', c => feed(c, out));
    if (child.stderr) child.stderr.on('data', c => feed(c, err));
    const done = new Promise(resolve => {
      let finished = false;
      const end = (r) => { if (!finished) { finished = true; resolve(r); } };
      child.once('error', e => end({ code: -1, canceled, tail: String(e && e.message ? e.message : e) }));
      child.once('close', code => {
        feed('\n', out); feed('\n', err);
        if (code !== 0 && !canceled) log('Legendary install : code ' + code + ' — ' + tail.slice(-3).join(' | ').slice(0, 500));
        end({ code: typeof code === 'number' ? code : -1, canceled, tail: tail.join('\n') });
      });
    });
    // 1.0.1 : sous Windows, l'arrêt vise aussi les programmes lancés par Legendary (voir core/dlrun.js).
    return { done, cancel: () => { canceled = true; killTree(child, process.platform); } };
  }

  // Taille d'un jeu avant de l'installer : Legendary la calcule puis demande « Do you wish to install ? ».
  // On répond « n » : rien n'est téléchargé. Le dossier de travail est un dossier temporaire vide, supprimé ensuite.
  // 1.1.3 : les jeux installés avec Legendary et s'ils ont une version plus récente.
  async function checkUpdates() {
    const r = await run(['list-installed', '--check-updates', '--tsv'], 180000);
    if (r.code !== 0 || /Not checking for updates/i.test(r.stderr || '')) {
      const e = new Error('Legendary n\'a pas pu chercher les mises à jour.');
      if (LOGIN_ERRORS.test(r.stderr || '') || /Login failed/i.test(r.stderr || '')) e.code = 'login';
      throw e;
    }
    return parseUpdatesTsv(r.stdout);
  }

  function installSize(appName) {
    if (!APP_NAME_RE.test(String(appName || ''))) return Promise.reject(new Error('Nom de jeu Epic invalide.'));
    const id = String(appName);
    if (sizing.has(id)) return sizing.get(id);
    const job = sizeQueue.then(() => (installing ? null : measureSize(id)));
    sizeQueue = job.catch(() => {});
    sizing.set(id, job);
    const forget = () => sizing.delete(id);
    job.then(forget, forget);
    return job;
  }

  async function measureSize(appName) {
    const tool = await resolveTool();
    if (!tool || !tool.ok) { const e = new Error('Legendary n\'est pas installé.'); e.code = 'notool'; throw e; }
    await fsp.mkdir(configDir, { recursive: true });
    const env = Object.assign({}, baseEnv, certEnv(), { LEGENDARY_CONFIG_PATH: configDir, PYTHONIOENCODING: 'utf-8' });
    const scratch = await fsp.mkdtemp(path.join(tmpRoot, 'ludo-taille-'));
    try {
      const args = ['install', appName, '--base-path', scratch, '--skip-dlcs', '--skip-sdl', '--ignore-free-space'];
      const text = await new Promise((resolve) => {
        const child = spawnImpl(tool.path, args, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        let finished;
        sizeChild = child;
        sizeDone = new Promise(r => { finished = r; });
        let all = '';
        const add = (c) => { all += String(c); if (all.length > 200000) all = all.slice(-100000); };
        if (child.stdout) child.stdout.on('data', add);
        if (child.stderr) child.stderr.on('data', add);
        const timer = setTimeout(() => { try { child.kill(); } catch (e) { /* déjà terminé */ } }, sizeTimeoutMs);
        const end = () => { clearTimeout(timer); if (sizeChild === child) sizeChild = null; finished(); resolve(all); };
        child.once('error', end);
        child.once('close', end);
        try { child.stdin.write('n\n'); child.stdin.end(); } catch (e) { /* le processus a déjà fini */ }
      });
      const sizes = parseSizeLines(text);
      if (!sizes && !installing) log('Legendary install (taille) : aucune taille lue — ' + lastLines(text));
      return sizes;
    } finally {
      await fsp.rm(scratch, { recursive: true, force: true }).catch(() => {});
    }
  }

  // Désinstalle un jeu installé par Legendary : ses fichiers sont supprimés. On ne lance pas le programme de
  // désinstallation propre au jeu (--skip-uninstaller) : Omni ne fait tourner aucun programme tiers à ta place.
  // 1.2.13 : « legendary import » : reprendre un jeu Epic déjà présent sur le disque (rien n'est retéléchargé ni modifié). { ok, broken }.
  async function importGame(appName, dir) {
    if (!APP_NAME_RE.test(String(appName || '')) || !dir || String(dir).startsWith('-')) return { ok: false };
    const r = await run(['-y', 'import', String(appName), String(dir), '--platform', 'Windows', '--skip-dlcs'], 10 * 60 * 1000);
    if ((await installed()).some(x => x.appName === String(appName))) return { ok: true };
    const text = lastLines(r.stderr);
    log('Legendary import : le jeu n\'est pas repris — ' + (text || 'Legendary n\'a rien dit'));
    return { ok: false, broken: /No files belonging|could not be found/i.test(String(r.stderr || '')) };
  }

  async function uninstall(appName) {
    if (!APP_NAME_RE.test(String(appName || ''))) throw new Error('Nom de jeu Epic invalide.');
    const r = await run(['-y', 'uninstall', appName, '--skip-uninstaller'], 15 * 60 * 1000);
    if (r.code !== 0) {
      const e = new Error(r.timedOut ? 'Legendary a mis trop de temps à répondre.' : 'Legendary n\'a pas pu désinstaller le jeu.');
      e.tail = lastLines(r.stderr);
      throw e;
    }
    return { ok: true };
  }

  // Fait apparaître les jeux installés par Legendary dans le launcher Epic : Legendary écrit, pour chacun, le petit
  // fichier .item que le launcher lit (c'est la fonction « egl-sync » de Legendary, dans le sens Legendary -> launcher
  // seulement). Aucun fichier de jeu n'est touché. Le launcher les voit au prochain démarrage.
  async function registerInLauncher(manifestsPath) {
    const p = String(manifestsPath || '');
    if (!p || p.startsWith('-') || !(path.isAbsolute(p) || path.win32.isAbsolute(p))) throw new Error('Dossier du launcher Epic invalide.');
    const r = await run(['-y', 'egl-sync', '--export-only', '--one-shot', '--egl-manifest-path', p], 5 * 60 * 1000);
    // Ce que dit Legendary est toujours gardé dans le journal (même quand tout semble bien se passer) : c'est la seule
    // façon de comprendre pourquoi le launcher Epic ne voit pas un jeu.
    const tail = String(r.stdout + '\n' + r.stderr).trim().split(/\r?\n/).filter(Boolean).slice(-8).join(' | ').slice(0, 900);
    log('Legendary egl-sync (code ' + r.code + ') : ' + (tail || 'aucun message'));
    if (r.code !== 0) {
      const e = new Error(r.timedOut ? 'Legendary a mis trop de temps à répondre.' : 'Legendary n\'a pas pu enregistrer les jeux dans le launcher Epic.');
      e.tail = lastLines(r.stderr);
      throw e;
    }
    return { ok: true, tail };
  }

  async function installed() {
    return readInstalledFromLegendary(configDir);
  }

  // Lance un jeu installé par Legendary. Si le lancement échoue tout de suite (connexion expirée,
  // fichier manquant...), on le dit ; sinon on laisse le jeu tourner tout seul.
  async function launch(appName, extra) {
    if (!APP_NAME_RE.test(String(appName || ''))) return { ok: false, message: 'Nom de jeu Epic invalide.' };
    const tool = await resolveTool();
    if (!tool || !tool.ok) return { ok: false, message: 'Legendary n\'est pas installé.' };
    await fsp.mkdir(configDir, { recursive: true });
    const x = extra || {};   // 1.1.3 : Linux : Proton ou Wine (core/linuxrun.js)
    const env = Object.assign({}, x.env || baseEnv, certEnv(), { LEGENDARY_CONFIG_PATH: configDir, PYTHONIOENCODING: 'utf-8' });
    return new Promise(resolve => {
      let child;
      try {
        child = spawnImpl(tool.path, ['launch', appName].concat(x.args || []), { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      } catch (e) {
        resolve({ ok: false, message: 'Le lancement a échoué : ' + e.message });
        return;
      }
      const lines = [];
      let settled = false;
      const finish = (r) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (r.ok) { try { if (child.stderr) child.stderr.destroy(); child.unref(); } catch (e) { /* tant pis */ } }
        resolve(r);
      };
      if (child.stderr) child.stderr.on('data', c => { for (const l of String(c).split(/\r|\n/)) if (l.trim()) lines.push(l.trim()); if (lines.length > 12) lines.splice(0, lines.length - 12); });
      child.once('error', e => finish({ ok: false, message: 'Le lancement a échoué : ' + e.message }));
      child.once('close', code => {
        if (code === 0) { finish({ ok: true }); return; }
        const text = lines.join(' | ');
        log('Legendary launch : code ' + code + ' — ' + text.slice(-400));
        finish({ ok: false, message: LOGIN_ERRORS.test(text)
          ? 'Ta connexion à Epic a expiré : reconnecte-toi dans la page « Connexion ».'
          : 'Legendary n\'a pas pu lancer le jeu (détails dans journal.txt).' });
      });
      const timer = setTimeout(() => finish({ ok: true }), launchWindowMs);
    });
  }

  return { status, auth, logout, listOwned, startInstall, checkUpdates, installSize, installed, uninstall, registerInLauncher, launch, importGame, saveSync };
}

module.exports = { parseUpdatesTsv,
  LOGIN_URL, LOGIN_USER_AGENT, manifestsDir, readInstalledFromLauncher, installedDatPath, readInstalledDat, installationsPath, readInstallations, launchUri,
  parseOwned, parseStatus, pickImages, storeUrl, codeFromUrl, codeFromRedirectPage, createLegendary,
  parseInstalledJson, readInstalledFromLegendary, parseProgress, parseSizeLines, APP_NAME_RE
};
