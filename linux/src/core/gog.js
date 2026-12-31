'use strict';
const { acquiredFrom } = require('./acquired');
// GOG : connexion par la page officielle (le code renvoyé est confié à gogdl, l'outil libre de Heroic), puis lecture de
// la liste des jeux possédés avec le jeton que gogdl a rangé. Le mot de passe n'est jamais vu ; ni le code ni le jeton
// ne sont écrits dans le journal.
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { defaultExec, lastLines, lastJson } = require('./exec');
const dlrun = require('./dlrun');

// Adresse de connexion et de fin : celles du client GOG Galaxy (identifiant public du client).
const LOGIN_URL = 'https://auth.gog.com/auth?client_id=46899977096215655&redirect_uri=https%3A%2F%2Fembed.gog.com%2Fon_login_success%3Forigin%3Dclient&response_type=code&layout=client2';
const CODE_RE = /^[A-Za-z0-9_-]{16,800}$/;

function codeFromUrl(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:' || u.hostname !== 'embed.gog.com' || u.pathname !== '/on_login_success') return '';
    const code = u.searchParams.get('code') || '';
    return CODE_RE.test(code) ? code : '';
  } catch (e) {
    return '';
  }
}

// Texte collé par l'utilisateur (connexion « par mon navigateur ») : l'adresse complète de la dernière page, ou le code seul.
function codeFromText(text) {
  const t = String(text == null ? '' : text).trim().replace(/^["'<]+|["'>]+$/g, '');
  if (!t || t.length > 4000) return '';
  const fromUrl = codeFromUrl(t);
  if (fromUrl) return fromUrl;
  const m = /[?&]code=([A-Za-z0-9_-]{16,800})(?:[&#\s]|$)/.exec(t);
  if (m && /on_login_success|gog\.com/i.test(t)) return m[1];
  return /^[A-Za-z0-9_-]{16,800}$/.test(t) ? t : '';
}

// ---------- gogdl ----------

function createGogdl(opts) {
  const o = opts || {};
  const resolveTool = o.resolveTool;
  const exec = o.exec || defaultExec;
  const authFile = o.authFile;
  const log = o.log || (() => {});
  const baseEnv = o.env || process.env;
  const certEnv = () => (o.certs ? o.certs.toolEnv() : {});   // 1.3.12 : voir core/certs.js
  const fs = o.fs || fsp;

  async function run(args, timeout) {
    const tool = await resolveTool();
    if (!tool || !tool.ok) { const e = new Error('gogdl n\'est pas installé.'); e.code = 'notool'; throw e; }
    await fs.mkdir(path.dirname(authFile), { recursive: true });
    const go = () => exec(tool.path, ['--auth-config-path', authFile].concat(args), { env: Object.assign({}, baseEnv, certEnv(), { PYTHONIOENCODING: 'utf-8' }), timeout: timeout || 60000 });
    let r = await go();
    if (r.code !== 0 && o.certs && await o.certs.retry(r.stderr)) r = await go();
    // Ni les arguments (le code de connexion y passe) ni la sortie (le jeton y passe) ne sont journalisés.
    if (r.code !== 0) log('gogdl ' + args[0] + ' : code ' + r.code + (r.timedOut ? ' (trop long)' : '') + ' — ' + lastLines(r.stderr));
    return r;
  }

  // 2.1.5 : « save-sync ». Sa sortie peut contenir des identifiants de compte : elle est rendue à l'appelant, jamais journalisée.
  async function saveSync(args, timeout) {
    const tool = await resolveTool();
    if (!tool || !tool.ok) return { code: 127, stdout: '', stderr: '' };
    await fs.mkdir(path.dirname(authFile), { recursive: true });
    const go = () => exec(tool.path, ['--auth-config-path', authFile, 'save-sync'].concat(args), { env: Object.assign({}, baseEnv, certEnv(), { PYTHONIOENCODING: 'utf-8' }), timeout: timeout || 60000 });
    let r = await go();
    if (r.code !== 0 && o.certs && await o.certs.retry(r.stderr)) r = await go();
    return r;
  }

  function toCredentials(j) {
    if (!j || typeof j !== 'object' || typeof j.access_token !== 'string' || !j.access_token) return null;
    return { accessToken: j.access_token, userId: j.user_id != null ? String(j.user_id) : '' };
  }

  // Connexion avec le code de la page officielle.
  async function auth(code) {
    if (!CODE_RE.test(String(code || ''))) { const e = new Error('Code de connexion GOG invalide.'); e.code = 'auth'; throw e; }
    // Forme « --code=… » : un code qui commence par « - » serait sinon pris pour une option par l'outil.
    const r = await run(['auth', '--code=' + code], 90000);
    const j = lastJson(r.stdout);
    const c = r.code === 0 ? toCredentials(j) : null;
    if (!c) {
      const e = new Error('GOG a refusé la connexion. Réessaie ; si cela recommence, les détails sont dans journal.txt.');
      e.code = 'auth';
      throw e;
    }
    return c;
  }

  // Identifiants enregistrés (gogdl renouvelle le jeton s'il a expiré) ; null si pas connecté.
  async function credentials() {
    const r = await run(['auth'], 60000);
    if (r.code !== 0) throw new Error('gogdl ne répond pas (code ' + r.code + ').');
    const j = lastJson(r.stdout);
    return j === undefined ? null : toCredentials(j);
  }

  async function status() {
    const c = await credentials();
    return { loggedIn: !!c, userId: c ? c.userId : '' };
  }

  async function logout() {
    try { await fs.rm(authFile, { force: true }); } catch (e) { log('Déconnexion GOG : ' + e.message); }
    return { ok: true };
  }

  // Taille et langues avant l'installation (rien n'est téléchargé). null si gogdl ne répond pas comme prévu.
  // os = « linux » : la version Linux (1.2.2) ; null quand le jeu n'en a pas.
  async function info(id, appLang, os) {
    if (!GAME_ID_RE.test(String(id || ''))) { const e = new Error('Numéro de jeu GOG invalide.'); e.code = 'invalid'; throw e; }
    const linux = os === 'linux';
    const r = await run(['info', String(id), '--platform', linux ? 'linux' : 'windows', '--skip-dlcs'], 120000);
    const j = r.code === 0 ? lastJson(r.stdout) : undefined;
    if (!j || typeof j !== 'object') return null;
    const first = parseInfo(j, '');
    if (linux && !first.installBytes) return null;
    const lang = pickLang(first.languages, appLang);
    return Object.assign(parseInfo(j, lang), { lang });
  }

  // Installation dans <base>/<dossier du jeu>. Retourne tout de suite { done, cancel } (voir core/dlrun.js).
  async function startInstall(id, basePath, appLang, onProgress, extra) {
    if (!GAME_ID_RE.test(String(id || ''))) { const e = new Error('Numéro de jeu GOG invalide.'); e.code = 'invalid'; throw e; }
    const base = String(basePath || '');
    if (!base || base.startsWith('-') || !(path.isAbsolute(base) || path.win32.isAbsolute(base))) { const e = new Error('Dossier d\'installation invalide.'); e.code = 'invalid'; throw e; }
    const tool = await resolveTool();
    if (!tool || !tool.ok) { const e = new Error('gogdl n\'est pas installé.'); e.code = 'notool'; throw e; }
    await fs.mkdir(path.dirname(authFile), { recursive: true });
    const x = extra || {};
    const lang = x.lang && LANG_RE.test(x.lang) ? x.lang : '';
    // 1.1.3 : « update » et « repair » prennent le dossier du jeu lui-même (basePath) ; « download » ajoute son propre sous-dossier.
    const command = x.mode === 'update' || x.mode === 'repair' ? x.mode : 'download';
    // 1.1.4 : « dlcApps » = les seuls DLC choisis (numéros de produit) ; sans liste, tous les DLC possédés ou aucun.
    const picked = Array.isArray(x.dlcApps) ? x.dlcApps.filter(v => /^\d{1,20}$/.test(String(v))) : null;
    const args = ['--auth-config-path', authFile, command, String(id), '--platform', x.os === 'linux' ? 'linux' : 'windows', '--path', base,
      x.dlc && !(picked && !picked.length) ? '--with-dlcs' : '--skip-dlcs'];
    if (x.dlc && picked && picked.length) args.push('--dlcs', picked.join(','));
    if (lang) args.push('--lang', lang);
    if (x.workers > 0) args.push('--max-workers', String(Math.min(16, Math.round(x.workers))));
    const env = Object.assign({}, baseEnv, certEnv(), { PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' });
    if (command === 'download' && !(await findInstallDir(base, String(id), '', o.fs))) await forget(id);   // 1.2.13
    return dlrun.runDownload({ file: tool.path, args, env, spawn: o.spawn, parseLine: dlrun.parseGogProgress, onProgress, log, label: 'gogdl download', platform: o.platform });
  }

  // 1.2.13 : gogdl garde la liste des fichiers d'un jeu, même après sa désinstallation. À la réinstallation, il répondait « rien à faire »
  // sans erreur : rien n'était téléchargé. Quand le jeu n'est plus là, cette note est effacée (un téléchargement interrompu reprend quand même :
  // gogdl tient cette reprise dans le dossier du jeu).
  function manifestFile(id) {
    const win = (o.platform || process.platform) === 'win32';
    const home = baseEnv.HOME || (win ? '' : os.homedir());
    const root = baseEnv.GOGDL_CONFIG_PATH || (win ? baseEnv.APPDATA : baseEnv.XDG_CONFIG_HOME || (home ? path.join(home, '.config') : ''));
    return root ? path.join(root, 'heroic_gogdl', 'manifests', String(id)) : '';
  }

  async function forget(id) {
    if (!GAME_ID_RE.test(String(id || ''))) return false;
    const file = manifestFile(id);
    if (!file || !fs.unlink) return false;
    try { await fs.unlink(file); } catch (e) { return false; }
    log('gogdl : ancienne liste de fichiers du jeu ' + id + ' oubliée avant de le télécharger à nouveau.');
    return true;
  }

  return { auth, credentials, status, logout, info, startInstall, forget, manifestFile, saveSync };
}

// ---------- Installation (1.0.1, test) ----------

const GAME_ID_RE = /^\d{1,20}$/;
const LANG_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,4})?$/;

// Réponse de « gogdl info » : { size: { '*': { download_size, disk_size }, 'fr-FR': {…} }, folder_name, languages: [...], buildId, … }.
// Lecture tolérante : ce qui manque donne 0 / '' / [].
function parseInfo(json, lang) {
  const j = json && typeof json === 'object' ? json : {};
  const sizes = j.size && typeof j.size === 'object' ? j.size : {};
  const pick = (sizes[lang] && typeof sizes[lang] === 'object' ? sizes[lang] : null)
    || (sizes['*'] && typeof sizes['*'] === 'object' ? sizes['*'] : null)
    || Object.values(sizes).find(v => v && typeof v === 'object') || {};
  const num = v => (Number(v) > 0 ? Math.round(Number(v)) : 0);
  // 1.2.2 : la réponse pour la version Linux n'a pas de tableau « size » : les tailles sont à la racine, et la version s'appelle « versionName ».
  const total = !pick.disk_size && !pick.download_size && (j.disk_size || j.download_size) ? j : pick;
  const version = String(j.buildId || (j.versionName ? String(j.versionName).replace(/[^0-9]/g, '') : '') || '');
  const folder = typeof j.folder_name === 'string' ? j.folder_name.trim() : '';
  const langs = (Array.isArray(j.languages) ? j.languages : []).map(x => String(x == null ? '' : x).trim()).filter(x => LANG_RE.test(x));
  return {
    installBytes: num(total.disk_size), downloadBytes: num(total.download_size), languages: langs,
    folderName: folder && !/[\\/]|^\.\.?$/.test(folder) ? folder : '',
    ...(/^\d{1,24}$/.test(version) ? { buildId: version } : {})
  };
}

// Langue du jeu : celle de l'application si le jeu la propose, sinon l'anglais, sinon la première. '' = ne rien demander (gogdl prend alors en-US).
function pickLang(languages, appLang) {
  const list = (languages || []).filter(x => LANG_RE.test(x));
  const want = String(appLang || '').toLowerCase().slice(0, 2);
  const exact = list.find(x => x.toLowerCase() === want);
  const same = list.find(x => x.toLowerCase().slice(0, 2) === want);
  return exact || same || list.find(x => x.toLowerCase() === 'en-us') || list.find(x => x.toLowerCase().startsWith('en')) || list[0] || '';
}

// goggame-<id>.info : le fichier que GOG range dans chaque jeu (tâches de lancement). Retourne { exe, args, workDir } ou null.
// L'exécutable reste obligatoirement dans le dossier du jeu.
function parseGameInfo(text, installDir) {
  let j;
  try { j = JSON.parse(String(text || '').replace(/^\uFEFF/, '')); } catch (e) { return null; }
  const tasks = Array.isArray(j && j.playTasks) ? j.playTasks : [];
  const files = tasks.filter(t => t && typeof t.path === 'string' && t.path && (!t.type || /^FileTask$/i.test(t.type)));
  const t = files.find(x => x.isPrimary) || files.find(x => /^game$/i.test(x.category || '')) || files[0];
  if (!t) return null;
  // 1.1.3 : sous Linux, le dossier est un chemin « / » : le fichier de GOG (écrit pour Windows) est converti.
  const posix = String(installDir).startsWith('/');
  const P = posix ? path.posix : path.win32;
  const conv = s => posix ? String(s).replace(/\\/g, '/') : String(s).replace(/\//g, '\\');
  const root = P.resolve(installDir);
  const low = s => posix ? s : s.toLowerCase();
  const inside = p => low(p + P.sep).startsWith(low(root).replace(/[\\/]+$/, '') + P.sep);
  const exe = P.resolve(root, conv(t.path));
  if (/^[A-Za-z]:/.test(t.path) && posix) return null;
  if (!inside(exe)) return null;
  const wd = t.workingDir ? P.resolve(root, conv(t.workingDir)) : '';
  return { exe, args: typeof t.arguments === 'string' ? t.arguments.trim() : '', workDir: wd && inside(wd) ? wd : '' };
}

// 1.1.5 : « game », « dlc » ou « pack » pour des numéros de produits GOG (adresse publique, sans compte). Ce qui n'est pas lisible manque dans la réponse.
async function fetchTypes(ids, fetchImpl, log) {
  const out = {};
  const list = (ids || []).map(String).filter(x => /^\d+$/.test(x));
  if (!fetchImpl) return out;
  for (let i = 0; i < list.length && i < 5000; i += 50) {
    const part = list.slice(i, i + 50);
    try {
      const res = await fetchImpl('https://api.gog.com/products?ids=' + part.join(','), { headers: { 'User-Agent': 'OmniGaming' } });
      if (!res || !(res.status === undefined ? res.ok : res.status < 300)) continue;
      const j = await res.json();
      const found = Array.isArray(j) ? j : (j && Array.isArray(j.products) ? j.products : null);
      if (!found) continue;
      for (const p of found) if (p && p.id != null && typeof p.game_type === 'string') out[String(p.id)] = p.game_type.toLowerCase();
      for (const id of part) if (!out[id]) out[id] = 'unknown';   // réponse lue, produit absent : inutile de redemander
    } catch (e) {
      if (log) log('GOG : type des produits illisible : ' + (e && e.message ? e.message : e));
      break;
    }
  }
  return out;
}

// Dossier du jeu après le téléchargement : <base>/<folder_name> ; à défaut, le sous-dossier qui contient goggame-<id>.info.
async function findInstallDir(base, id, folderName, fs) {
  const fsx = fs || fsp;
  const has = async (dir) => { try { await fsx.access(path.join(dir, 'goggame-' + id + '.info')); return true; } catch (e) { return false; } };
  if (folderName) {
    const d = path.join(base, folderName);
    try { const st = await fsx.stat(d); if (st.isDirectory()) return d; } catch (e) { /* on cherche autrement */ }
  }
  if (await has(base)) return base;
  let names = [];
  try { names = await fsx.readdir(base); } catch (e) { return ''; }
  for (const n of names) { const d = path.join(base, n); if (await has(d)) return d; }
  return '';
}

// ---------- Liste des jeux possédés ----------

function httpsImage(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  const full = s.startsWith('//') ? 'https:' + s : s;
  try { return new URL(full).protocol === 'https:' ? full : ''; } catch (e) { return ''; }
}

// Réponse de /account/getFilteredProducts : { page, totalPages, products: [{ id, title, image, slug, url }] }.
function parseFilteredProducts(json) {
  const j = json && typeof json === 'object' ? json : {};
  const products = [];
  for (const p of Array.isArray(j.products) ? j.products : []) {
    const id = p && p.id != null ? String(p.id) : '';
    const title = p && typeof p.title === 'string' ? p.title.trim() : '';
    if (!/^\d+$/.test(id) || !title) continue;
    const img = httpsImage(p.image);
    const slug = typeof p.slug === 'string' && /^[a-z0-9_]+$/i.test(p.slug) ? p.slug : '';
    products.push({
      id, title, slug,
      cover: img ? img + '.jpg' : '',
      coverFallback: img ? img + '_product_card_v2_mobile_slider_639.jpg' : '',
      storeUrl: slug ? 'https://www.gog.com/game/' + slug : '',
      ...(acquiredFrom(p) ? { acquiredAt: acquiredFrom(p) } : {})   // seulement si GOG donne une vraie date d'ajout
    });
  }
  return { products, totalPages: Math.max(1, Math.min(100, Number(j.totalPages) || 1)) };
}

// Récupère les jeux possédés. Les erreurs de connexion ont le code « login ».
async function fetchOwned(opts) {
  const o = opts || {};
  const fetchImpl = o.fetchImpl;
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const log = o.log || (() => {});
  const headers = { Authorization: 'Bearer ' + o.accessToken, 'User-Agent': 'OmniGaming' };
  const getJson = async (url) => {
    const res = await fetchImpl(url, { headers });
    if (res.status === 401 || res.status === 403) { const e = new Error('Ta connexion à GOG a expiré : reconnecte-toi dans la page « Connexion ».'); e.code = 'login'; throw e; }
    if (!res.ok) { const e = new Error('GOG a répondu « ' + res.status + ' ».'); e.status = res.status; throw e; }
    return res.json();
  };

  // 1) la liste complète, page par page
  try {
    const first = parseFilteredProducts(await getJson('https://embed.gog.com/account/getFilteredProducts?mediaType=1&page=1'));
    const all = first.products.slice();
    for (let page = 2; page <= first.totalPages; page++) {
      await sleep(150);
      all.push(...parseFilteredProducts(await getJson('https://embed.gog.com/account/getFilteredProducts?mediaType=1&page=' + page)).products);
    }
    return { games: dedupe(all), via: 'liste' };
  } catch (e) {
    if (e.code === 'login') throw e;
    log('GOG : liste complète indisponible (' + e.message + '), essai par identifiants.');
  }

  // 2) à défaut : les identifiants possédés, puis le titre de chacun (doucement)
  const owned = await getJson('https://embed.gog.com/user/data/games');
  const ids = (Array.isArray(owned && owned.owned) ? owned.owned : []).map(String).filter(x => /^\d+$/.test(x)).slice(0, 600);
  const games = [];
  for (const id of ids) {
    try {
      const j = await getJson('https://api.gog.com/products/' + id);
      const title = j && typeof j.title === 'string' ? j.title.trim() : '';
      if (title) games.push({ id, title, slug: '', cover: '', coverFallback: '', storeUrl: '' });
    } catch (e) {
      if (e.code === 'login') throw e;
    }
    await sleep(250);
  }
  return { games: dedupe(games), via: 'identifiants' };
}

function dedupe(list) {
  const seen = new Set();
  return list.filter(g => (seen.has(g.id) ? false : seen.add(g.id)));
}

module.exports = { fetchTypes, LOGIN_URL, codeFromUrl, codeFromText, createGogdl, parseFilteredProducts, fetchOwned, httpsImage, CODE_RE, parseInfo, pickLang, parseGameInfo, findInstallDir };

// Nom du compte (facultatif) : GET /userData.json.
async function fetchUserName(accessToken, fetchImpl) {
  const res = await fetchImpl('https://embed.gog.com/userData.json', { headers: { Authorization: 'Bearer ' + accessToken, 'User-Agent': 'OmniGaming' } });
  if (!res.ok) return '';
  const j = await res.json();
  return j && typeof j.username === 'string' ? j.username.trim().slice(0, 60) : '';
}

module.exports.fetchUserName = fetchUserName;
