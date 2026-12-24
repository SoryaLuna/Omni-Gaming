'use strict';
const path = require('path');
const os = require('os');
const fsp = require('fs/promises');
const { execFile } = require('child_process');
const { parseVdf } = require('./vdf');
const { normalizeTitle, sameGameLoose, titleWords } = require('./normalize');

// Éléments installés par Steam qui ne sont pas des jeux.
const IGNORED_APPIDS = new Set(['228980']);
const IGNORED_NAMES = /^(Steamworks Common Redistributables|Proton(\s|$)|Steam Linux Runtime|Steam Controller Configs)/i;

async function pathExists(p) {
  try { await fsp.access(p); return true; } catch (e) { return false; }
}

function parseRegSteamPath(output) {
  const m = /SteamPath\s+REG_SZ\s+(.+)$/mi.exec(String(output || ''));
  return m ? m[1].trim().replace(/\//g, '\\') : null;
}

function readSteamPathFromRegistry() {
  return new Promise(resolve => {
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }, (err, stdout) => {
      resolve(err ? null : parseRegSteamPath(stdout));
    });
  });
}

// Cherche le dossier d'installation de Steam.
async function findSteamDir(opts) {
  return (await listSteamDirs(opts))[0] || null;
}

// 1.2.15 : tous les dossiers Steam présents (un fichier peut manquer dans l'un et se trouver dans un autre), le premier étant celui qu'Omni emploie.
async function listSteamDirs(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const env = o.env || process.env;
  const home = o.home || os.homedir();
  const exists = o.exists || pathExists;
  const readRegistry = o.readRegistry || readSteamPathFromRegistry;
  const candidates = [];
  if (platform === 'win32') {
    const reg = await readRegistry();
    if (reg) candidates.push(reg);
    if (env['ProgramFiles(x86)']) candidates.push(path.join(env['ProgramFiles(x86)'], 'Steam'));
    candidates.push('C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam');
  } else if (platform === 'darwin') {
    candidates.push(path.join(home, 'Library', 'Application Support', 'Steam'));
  } else {
    // 0.38.1 : plus d'emplacements (dossier de données personnalisé, Steam de Debian/Ubuntu, Steam en paquet Snap).
    const dataHome = env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : '';
    candidates.push(
      path.join(home, '.steam', 'steam'),
      path.join(home, '.local', 'share', 'Steam')
    );
    if (dataHome) candidates.push(path.join(dataHome, 'Steam'));
    candidates.push(
      path.join(home, '.steam', 'root'),
      path.join(home, '.steam', 'debian-installation'),
      path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
      path.join(home, 'snap', 'steam', 'common', '.local', 'share', 'Steam')
    );
  }
  const found = [];
  for (const dir of candidates) {
    if (!found.includes(dir) && await exists(path.join(dir, 'steamapps'))) found.push(dir);
  }
  return found;
}

// Liste les bibliothèques Steam (Steam peut avoir plusieurs dossiers de jeux, sur plusieurs disques).
async function readLibraryFolders(steamDir) {
  const libs = [steamDir];
  // 0.40.3 : Steam tient la liste de ses bibliothèques à deux endroits (steamapps/libraryfolders.vdf, et config/libraryfolders.vdf plus récent, surtout sous Linux) :
  // on lit les deux et on garde l'ensemble ; l'absence de l'un n'empêche pas de lire l'autre.
  for (const rel of [['steamapps', 'libraryfolders.vdf'], ['config', 'libraryfolders.vdf']]) {
    try {
      const text = await fsp.readFile(path.join(steamDir, ...rel), 'utf8');
      const root = parseVdf(text);
      const top = root.libraryfolders || root.LibraryFolders || root[Object.keys(root)[0]] || {};
      for (const [key, val] of Object.entries(top)) {
        if (!/^\d+$/.test(key)) continue;
        const p = typeof val === 'string' ? val : (val && val.path);
        if (p) libs.push(p);
      }
    } catch (e) {
      // fichier absent ou illisible : on garde ce qu'on a (au moins le dossier principal)
    }
  }
  const seen = new Set();
  return libs.filter(p => {
    const k = path.normalize(p).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Lit les jeux détectés sur le disque (fichiers appmanifest_*.acf).
async function readInstalledGames(steamDir) {
  const libraries = await readLibraryFolders(steamDir);
  const games = [];
  const warnings = [];
  const seenApps = new Set();
  for (const lib of libraries) {
    const appsDir = path.join(lib, 'steamapps');
    let files = [];
    try { files = await fsp.readdir(appsDir); } catch (e) { warnings.push('Dossier illisible : ' + appsDir); continue; }
    for (const f of files) {
      const m = /^appmanifest_(\d+)\.acf$/.exec(f);
      if (!m) continue;
      const appid = m[1];
      if (IGNORED_APPIDS.has(appid) || seenApps.has(appid)) continue;
      try {
        const text = await fsp.readFile(path.join(appsDir, f), 'utf8');
        const state = parseVdf(text).AppState || {};
        const name = state.name || (state.UserConfig && state.UserConfig.name) || '';
        if (!name || IGNORED_NAMES.test(name)) continue;
        const flags = parseInt(state.StateFlags, 10) || 0;
        seenApps.add(appid);
        games.push({
          appid,
          name,
          installed: (flags & 4) === 4,
          updateAvailable: updatePending(state, flags),
          installPath: state.installdir ? path.join(appsDir, 'common', state.installdir) : '',
          sizeOnDisk: Number(state.SizeOnDisk) || 0,
          // « LastPlayed » : dernière partie notée par Steam sur ce PC ; « LastOwner » : compte propriétaire de la licence utilisée
          // (un compte différent du tien = jeu prêté par la Steam Famille).
          lastPlayed: (() => { const n = Number(state.LastPlayed); return Number.isFinite(n) && n > 86400 ? new Date(n * 1000).toISOString() : ''; })(),
          lastOwner: /^\d{17}$/.test(String(state.LastOwner || '')) ? String(state.LastOwner) : '',
          library: lib
        });
      } catch (e) {
        warnings.push('Fichier ignoré : ' + f);
      }
    }
  }
  return { games, warnings, libraries };
}

// ---------- API web de Steam (clé personnelle nécessaire) ----------

function httpError(status) {
  if (status === 401 || status === 403) return new Error('Steam a refusé la clé API. Vérifie-la dans « Options ».');
  if (status === 429) return new Error('Steam limite les requêtes pour le moment. Réessaie dans quelques minutes.');
  return new Error('Steam a répondu avec une erreur (' + status + ').');
}

async function resolveSteamId(input, opts) {
  const o = opts || {};
  const text = String(input || '').trim();
  if (!text) throw new Error('Indique ton identifiant Steam dans « Options ».');
  if (/^\d{17}$/.test(text)) return text;
  let m = /steamcommunity\.com\/profiles\/(\d{17})/i.exec(text);
  if (m) return m[1];
  m = /steamcommunity\.com\/id\/([^/?#\s]+)/i.exec(text);
  const vanity = m ? m[1] : (/^[A-Za-z0-9_-]{2,64}$/.test(text) ? text : '');
  if (!vanity) throw new Error('Identifiant Steam non reconnu. Colle l\'adresse de ton profil ou ton identifiant à 17 chiffres.');
  if (!o.apiKey) throw new Error('Une clé API Steam est nécessaire pour retrouver ton profil à partir de son nom.');
  const url = 'https://api.steampowered.com/ISteamUser/ResolveVanityURL/v0001/?' +
    new URLSearchParams({ key: o.apiKey, vanityurl: vanity }).toString();
  const res = await o.fetchImpl(url);
  if (!res.ok) throw httpError(res.status);
  const body = await res.json();
  if (body && body.response && body.response.success === 1 && body.response.steamid) return String(body.response.steamid);
  throw new Error('Profil Steam introuvable pour « ' + vanity + ' ».');
}

async function fetchOwnedGames(opts) {
  const { apiKey, accessToken, steamId, fetchImpl } = opts;
  const params = {
    steamid: steamId, include_appinfo: '1', include_played_free_games: '1', include_free_sub: '1',
    skip_unvetted_apps: 'false', format: 'json'
  };
  if (accessToken) params.access_token = accessToken; else params.key = apiKey;
  const url = 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?' + new URLSearchParams(params).toString();
  const res = await fetchImpl(url);
  if (!res.ok) {
    // « x-eresult » : le code de résultat de Steam (15 = accès refusé, 5 = jeton non valable…), utile pour comprendre un refus ; aucun secret dedans
    let eresult = '';
    try { const h = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('x-eresult') || '') : ''; if (/^\d{1,3}$/.test(h)) eresult = h; } catch (e) { /* en-tête illisible */ }
    if (accessToken && (res.status === 401 || res.status === 403)) {
      const err = new Error('Steam a refusé la session.');
      err.code = 'login';
      err.status = res.status;
      if (eresult) err.eresult = eresult;
      throw err;
    }
    const err = httpError(res.status);
    if (eresult) err.eresult = eresult;
    throw err;
  }
  const body = await res.json();
  const list = body && body.response && Array.isArray(body.response.games) ? body.response.games : [];
  if (list.length === 0) {
    throw new Error(accessToken
      ? 'Steam n\'a renvoyé aucun jeu pour ce compte.'
      : 'Steam n\'a renvoyé aucun jeu. Vérifie que « Détails des jeux » est public dans la confidentialité de ton profil Steam, et que l\'identifiant est le bon.');
  }
  return list.filter(g => g && g.appid && g.name).map(g => ({
    appid: String(g.appid),
    name: g.name,
    hours: Math.round((Number(g.playtime_forever) || 0) / 6) / 10,
    lastPlayed: g.rtime_last_played ? new Date(g.rtime_last_played * 1000).toISOString() : null
  }));
}

// --- Steam Famille (0.39) : la bibliothèque partagée par les autres membres du groupe familial ---
// Deux appels de l'API officielle, avec le jeton web du compte : IFamilyGroupsService/GetFamilyGroupForUser (le groupe), puis GetSharedLibraryApps (les jeux
// que les AUTRES membres partagent). Le format n'est documenté nulle part de façon officielle : on lit prudemment, et un refus ne casse jamais la synchronisation.
// Résultat : { member, groupId, members: [id…], apps: [{ appid, name, owners: [id…] }] }.
async function fetchFamilyShared(opts) {
  const { accessToken, steamId, fetchImpl } = opts;
  if (!accessToken) { const e = new Error('Pas de jeton web : la liste complète de la famille n\'est pas lisible.'); e.code = 'notoken'; throw e; }
  const call = async (method, params) => {
    const url = 'https://api.steampowered.com/IFamilyGroupsService/' + method + '/v1/?' + new URLSearchParams(Object.assign({ access_token: accessToken, format: 'json' }, params)).toString();
    const res = await fetchImpl(url);
    if (!res.ok) {
      let eresult = '';
      try { const h = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('x-eresult') || '') : ''; if (/^\d{1,3}$/.test(h)) eresult = h; } catch (e) { /* en-tête absent */ }
      const err = new Error('Steam a refusé la demande (HTTP ' + res.status + (eresult ? ', code ' + eresult : '') + ')');
      err.status = res.status;
      if (eresult) err.eresult = eresult;
      throw err;
    }
    const body = await res.json();
    return (body && body.response) || {};
  };
  const grp = await call('GetFamilyGroupForUser', { steamid: steamId });
  const groupId = String(grp.family_groupid || (grp.family_group && grp.family_group.familyid) || '');
  if (grp.is_not_member_of_any_group || !/^\d+$/.test(groupId) || groupId === '0') return { member: false, groupId: '', members: [], apps: [] };
  const rawMembers = (grp.family_group && Array.isArray(grp.family_group.members)) ? grp.family_group.members : [];
  const members = rawMembers.map(m => String(m && m.steamid || '')).filter(id => /^\d{17}$/.test(id) && id !== String(steamId));
  const shared = await call('GetSharedLibraryApps', { family_groupid: groupId, include_own: 'false', include_excluded: 'false', include_free: 'false', language: 'french', steamid: steamId });
  const list = Array.isArray(shared.apps) ? shared.apps : [];
  const apps = [];
  const seen = new Set();
  for (const a of list) {
    const appid = a && a.appid != null ? String(a.appid) : '';
    if (!/^\d+$/.test(appid) || seen.has(appid)) continue;
    seen.add(appid);
    const owners = (Array.isArray(a.owner_steamids) ? a.owner_steamids : []).map(String).filter(id => /^\d{17}$/.test(id) && id !== String(steamId));
    const name = typeof a.name === 'string' ? a.name.trim() : '';
    if (!name) continue;
    apps.push({ appid, name, owners });
  }
  return { member: true, groupId, members, apps };
}

// --- Jeux possédés via une session Steam connectée (aucune clé API) ---

function decodeXml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .trim();
}

function xmlTag(block, tag) {
  const m = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>', 'i').exec(block);
  return m ? decodeXml(m[1]) : '';
}

// Lit la réponse XML de la page « jeux » d'un profil public.
function parseProfileGamesXml(xml) {
  const text = String(xml || '');
  const err = /<error>([\s\S]*?)<\/error>/i.exec(text);
  if (err) throw new Error('Steam répond : « ' + decodeXml(err[1]) + ' ».');
  if (!/<gamesList/i.test(text)) {
    throw new Error('Steam n\'a pas donné la liste des jeux (profil ou « Détails des jeux » non public, ou page de connexion renvoyée).');
  }
  const games = [];
  const re = /<game>([\s\S]*?)<\/game>/gi;
  let m;
  while ((m = re.exec(text))) {
    const appid = xmlTag(m[1], 'appID');
    const name = xmlTag(m[1], 'name');
    if (!/^\d+$/.test(appid) || !name) continue;
    const hours = parseFloat(xmlTag(m[1], 'hoursOnRecord').replace(/,/g, '')) || 0;
    games.push({ appid, name, hours: Math.round(hours * 10) / 10, lastPlayed: null });
  }
  if (games.length === 0) {
    throw new Error('La liste Steam est vide : vérifie que « Détails des jeux » est bien public dans la confidentialité de ton profil Steam.');
  }
  return games;
}

// Succès d'un jeu pour un profil : page « statistiques » du profil (?xml=1). Chaque succès est <achievement closed="1"> (obtenu)
// ou closed="0" (pas encore), avec son nom, sa description, son icône et, s'il est obtenu, sa date. Un jeu sans succès, un profil
// privé ou une page de connexion → null. Résultat : { unlocked, total, list: [{ name, desc, done, icon, at }] } (list absent sans noms).
const MAX_ACHIEVEMENTS = 400;

function xmlText(block, tag) {
  const m = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>', 'i').exec(block);
  if (!m) return '';
  let t = m[1].trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(t);
  if (cdata) return cdata[1].trim();
  return t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;/g, "'").replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

// Icône d'un succès : seulement une adresse https des serveurs d'images de Steam (les anciennes « akamaihd.net » sont ramenées sur le serveur actuel).
function achievementIcon(u) {
  try {
    const x = new URL(String(u || '').trim());
    if (x.protocol !== 'https:') return '';
    if (/(^|\.)akamaihd\.net$/i.test(x.hostname)) x.hostname = 'cdn.akamai.steamstatic.com';
    return /(^|\.)steamstatic\.com$/i.test(x.hostname) ? x.toString() : '';
  } catch (e) { return ''; }
}

// Ce que la page de statistiques de Steam a répondu, en un mot (pour le journal et pour dire à la personne quoi faire) :
// « ok » (des succès), « private » (profil ou « Détails des jeux » privé), « nostats » (jeu sans succès), « login » (Steam demande de se connecter),
// « empty » (réponse vide), « unknown » (autre chose). Ne lit que la forme de la réponse, jamais d'identifiants.
function classifyStatsResponse(text) {
  const t = String(text == null ? '' : text);
  if (!t.trim()) return 'empty';
  if (/<achievement\s+closed=/i.test(t)) return 'ok';
  if (/<error>[\s\S]*(private|privé|prive)/i.test(t) || /profile is private|profil est privé/i.test(t)) return 'private';
  if (/<playerstats/i.test(t)) return 'nostats';
  if (/<!doctype html|<html/i.test(t)) {
    // Presque toutes les pages de Steam contiennent le mot « login » (liens, scripts) : on ne parle de connexion demandée que si le TITRE de la page
    // ou son contenu visible dit de se connecter. Une autre page web (le profil, par exemple) = « html » : Steam n'a pas donné le XML attendu.
    const title = (/<title[^>]*>([^<]*)<\/title>/i.exec(t) || [])[1] || '';
    if (/sign in|se connecter|connexion|anmelden|iniciar sesi|accedi|entrar/i.test(title) || /g_steamID\s*=\s*false|login\/home\?/i.test(t) && !/steamid"?\s*:\s*"\d{17}/i.test(t)) return 'login';
    if (/sign in to steam|steamloginsecure/i.test(t) && !title) return 'login';
    return /<title/i.test(t) ? 'html' : 'unknown';
  }
  if (/<error>/i.test(t)) return 'private';   // « <error> » sans autre précision : le profil ne répond pas publiquement
  return 'unknown';
}

// Pseudo public d'un compte Steam, pour dire « ce jeu de la Steam Famille appartient à … ». Aucune clé n'est nécessaire : le profil public en XML
// (« /profiles/<id>/?xml=1 ») donne le pseudo, même quand le reste du profil est privé. Avec une clé API personnelle, une seule demande suffit
// pour tout un lot. Ni identifiant de connexion ni cookie : uniquement des identifiants publics à 17 chiffres.
function parseProfileName(xml) {
  const t = String(xml == null ? '' : xml);
  if (!/<profile[\s>]/i.test(t)) return '';
  const name = xmlText(t, 'steamID').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
  return /^\d{17}$/.test(name) ? '' : name;
}

// ids : identifiants à 17 chiffres. Renvoie { names: { id: pseudo }, asked, failed, detail } ; ne lève jamais d'exception.
async function fetchPersonaNames(ids, opts) {
  const o = opts || {};
  const fetchImpl = o.fetchImpl || ((u, x) => fetch(u, x));
  const list = Array.from(new Set((ids || []).map(String).filter(x => /^\d{17}$/.test(x)))).slice(0, o.max || 12);
  const out = { names: {}, asked: list.length, failed: 0, detail: '' };
  if (!list.length) return out;
  const timeout = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(o.timeoutMs || 9000) } : {});
  if (o.apiKey) {
    try {
      const url = 'https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=' + encodeURIComponent(o.apiKey) + '&steamids=' + list.join(',');
      const res = await fetchImpl(url, Object.assign({ headers: { Accept: 'application/json' } }, timeout()));
      if (res && res.ok) {
        const body = await res.json();
        for (const p of (body && body.response && body.response.players) || []) {
          const nm = String(p && p.personaname || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
          if (/^\d{17}$/.test(String(p && p.steamid)) && nm) out.names[String(p.steamid)] = nm;
        }
      } else out.detail = 'clé : HTTP ' + (res ? res.status : '?');
    } catch (e) { out.detail = 'clé : ' + String(e && e.message || e).replace(/key=[^&\s]+/gi, 'key=…').slice(0, 80); }
  }
  // 0.34.1 : connecté, on lit le profil avec la session (Steam limite beaucoup moins les demandes d'un compte connecté que celles d'une adresse anonyme :
  // l'erreur 429 du journal venait de là) ; sans session, ou si elle ne répond pas, la demande anonyme comme avant.
  const get = async (id) => {
    const url = 'https://steamcommunity.com/profiles/' + id + '/?xml=1&l=french';   // (profil : pseudo et identifiant seulement, la langue n'a pas d'effet)
    if (typeof o.readText === 'function') {
      try {
        const r = await o.readText(url);
        if (r && r.ok) return { ok: true, status: r.status || 200, text: async () => String(r.text || '') };
      } catch (e) { /* session muette : demande anonyme */ }
    }
    return fetchImpl(url, Object.assign({ headers: { Accept: 'text/xml,application/xml' } }, timeout()));
  };
  for (const id of list) {
    if (out.names[id]) continue;
    try {
      const res = await get(id);
      if (!res || !res.ok) { out.failed++; out.detail = out.detail || 'profil : HTTP ' + (res ? res.status : '?'); if (res && (res.status === 429 || res.status === 403)) break; continue; }
      const nm = parseProfileName(await res.text());
      if (nm) out.names[id] = nm; else out.failed++;
    } catch (e) { out.failed++; out.detail = out.detail || 'profil : ' + String(e && e.message || e).slice(0, 80); }
  }
  return out;
}

function parseSteamAchievements(xml) {
  const text = String(xml || '');
  if (/<error>/i.test(text) && !/<achievements/i.test(text)) return null;
  let unlocked = 0;
  let total = 0;
  const list = [];
  const re = /<achievement\s+closed="([01])"[^>]*>([\s\S]*?)<\/achievement>/gi;
  let m;
  while ((m = re.exec(text))) {
    total++;
    const done = m[1] === '1';
    if (done) unlocked++;
    const body = m[2];
    const name = xmlText(body, 'name').slice(0, 120);
    if (!name || list.length >= MAX_ACHIEVEMENTS) continue;
    const ts = Number(xmlText(body, 'unlockTimestamp'));
    const e = { name, desc: xmlText(body, 'description').slice(0, 300), done };
    const icon = achievementIcon(done ? (xmlText(body, 'iconClosed') || xmlText(body, 'iconOpen')) : (xmlText(body, 'iconOpen') || xmlText(body, 'iconClosed')));
    if (icon) e.icon = icon;
    if (done && Number.isFinite(ts) && ts > 0) e.at = Math.round(ts);
    list.push(e);
  }
  if (!total) return null;
  const out = { unlocked, total };
  if (list.length) out.list = list;
  return out;
}

// Succès d'un jeu par l'API officielle, avec un jeton web de la session (0.34.1) : sans clé, et même quand le profil est privé puisque c'est le compte
// connecté qui demande. Noms et descriptions dans la langue demandée. Ne lit que la forme de la réponse ; renvoie { unlocked, total, list } ou
// { none: true } (« le jeu n'a pas de succès »), sinon lève une erreur (avec .status si Steam a refusé).
async function readErrorBody(res) {
  try {
    if (typeof res.text === 'function') return String(await res.text()).slice(0, 2000);
    if (typeof res.json === 'function') return JSON.stringify(await res.json()).slice(0, 2000);
  } catch (e) { /* corps illisible */ }
  return '';
}

// 0.38.2 : décrit un refus de l'API Steam (état HTTP + ce que Steam a répondu, sans jamais écrire le jeton), pour le journal et le diagnostic.
async function describeApiRefusal(res, accessToken, what) {
  const raw = await readErrorBody(res);
  let said = '';
  try { const b = JSON.parse(raw); said = String(b && b.playerstats && b.playerstats.error || b && b.error || ''); } catch (e) { /* pas du JSON */ }
  let eresult = '';
  try { const hd = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('x-eresult') || '') : ''; if (/^\d{1,3}$/.test(hd)) eresult = hd; } catch (e) { /* en-tête illisible */ }
  const detail = (said || raw).replace(/<[^>]*>/g, ' ').replace(/[^\w .,:'()\/-]/g, ' ').replace(/\s+/g, ' ').trim().split(accessToken).join('…').slice(0, 100);
  const err = new Error('Steam a répondu HTTP ' + res.status + ' pour ' + what + (detail ? ' (« ' + detail + ' »)' : '') + (eresult ? ' [code Steam ' + eresult + ']' : '') + '.');
  err.status = res.status;
  err.detail = detail;
  err.said = said;
  if (eresult) err.eresult = eresult;
  err.code = res.status === 401 || res.status === 403 ? 'login' : 'http';
  return err;
}

// 0.38.2 : les jetons de la session, celui de la COMMUNAUTÉ d'abord (« web:community »), puis les autres. Les succès sont des données de la
// communauté Steam : le jeton de la boutique ou de l'aide peut être refusé (erreur 400) alors que celui de la communauté passe. Même ordre
// sinon (le tri est stable). Ne lit que l'audience du jeton, jamais sa valeur.
function preferCommunityTokens(tokens) {
  const rank = t => { const a = tokenInfo(t).aud; return a.includes('web:community') ? 0 : (a.includes('web') ? 1 : 2); };
  return (Array.isArray(tokens) ? tokens : []).map((t, i) => ({ t, i, r: rank(t) })).sort((x, y) => x.r - y.r || x.i - y.i).map(x => x.t);
}

// 0.38.2 : progression des succès (obtenus / total) de PLUSIEURS jeux en une seule demande, par l'API officielle et le jeton de la session
// (c'est la méthode que Steam emploie pour sa propre page de succès). Ne donne que des nombres : pas la liste des succès. Renvoie
// { byApp: { appid: { unlocked, total } }, asked, got } ; les jeux sans succès sont simplement absents. Lève une erreur sinon (avec .status).
const PROGRESS_BATCH = 100;
async function fetchAchievementsProgress(opts) {
  const { accessToken, steamId, appids, fetchImpl, language } = opts;
  const ids = Array.from(new Set((appids || []).map(String).filter(x => /^\d+$/.test(x)))).slice(0, PROGRESS_BATCH);
  if (!accessToken || !/^\d{17}$/.test(String(steamId || '')) || !ids.length) throw new Error('paramètres de progression incomplets');
  // 0.39.0 : cette méthode de l'API n'accepte QUE « POST » (en « GET », Steam répond HTTP 405 : constaté sur les rapports des testeurs).
  // Forme officielle : le jeton dans l'adresse, le reste dans « input_json » (corps de formulaire). Si Steam refuse cette forme (400),
  // on essaie une fois les champs à plat (steamid=…&appids[0]=…).
  const url = 'https://api.steampowered.com/IPlayerService/GetAchievementsProgress/v1/?' + new URLSearchParams({ access_token: accessToken, format: 'json' }).toString();
  const post = body => fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body: body.toString() });
  const lang = language || 'french';
  let res = await post(new URLSearchParams({ input_json: JSON.stringify({ steamid: String(steamId), language: lang, appids: ids.map(Number), include_unvetted_apps: true }) }));
  if (!res.ok && res.status === 400) {
    const flat = new URLSearchParams({ steamid: String(steamId), language: lang, include_unvetted_apps: 'true' });
    ids.forEach((id, i) => flat.append('appids[' + i + ']', id));
    const res2 = await post(flat);
    if (res2.ok) res = res2;
  }
  if (!res.ok) throw await describeApiRefusal(res, accessToken, 'la progression des succès');
  const body = await res.json();
  const resp = body && body.response;
  if (!resp || typeof resp !== 'object') throw new Error('réponse de progression illisible (champs : ' + Object.keys(body || {}).slice(0, 6).join(',') + ')');
  const list = Array.isArray(resp.achievement_progress) ? resp.achievement_progress : [];
  const byApp = {};
  const none = [];   // 1.2.15 : jeux que Steam dit sans aucun succès (total 0) : inutile d'aller lire leur page
  for (const it of list) {
    if (!it || typeof it !== 'object') continue;
    const appid = String(it.appid);
    const unlocked = Math.round(Number(it.unlocked));
    const total = Math.round(Number(it.total));
    if (/^\d+$/.test(appid) && ids.includes(appid) && it.total !== undefined && total === 0) { none.push(appid); continue; }
    if (!/^\d+$/.test(appid) || !ids.includes(appid) || !Number.isFinite(unlocked) || !Number.isFinite(total) || total <= 0 || unlocked < 0 || unlocked > total) continue;
    byApp[appid] = { unlocked, total };
  }
  return { byApp, none, asked: ids.length, got: Object.keys(byApp).length };
}

// 0.40.3 : « apiKey » = la clé API personnelle de l'utilisateur (méthode officielle de Steam, la seule qui donne la liste des succès d'un jeu).
// Le secret (jeton ou clé) n'est jamais écrit : il est retiré de tout message d'erreur.
async function fetchAchievementsViaToken(opts) {
  const { accessToken, apiKey, steamId, appid, fetchImpl, language } = opts;
  const secret = apiKey || accessToken;
  if (!secret || !/^\d{17}$/.test(String(steamId || '')) || !/^\d+$/.test(String(appid || ''))) throw new Error('paramètres des succès incomplets');
  const params = Object.assign(apiKey ? { key: apiKey } : { access_token: accessToken }, { steamid: steamId, appid: String(appid), l: language || 'french', format: 'json' });
  const res = await fetchImpl('https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?' + new URLSearchParams(params).toString());
  if (!res.ok) {
    // 400 = « Requested app has no stats » pour un jeu sans succès ; 401/403 = jeton refusé.
    // 0.38.1 : on lit aussi ce que Steam répond (sans le jeton) pour que le journal dise POURQUOI, au lieu d'un simple « HTTP 400 ».
    // Le jeton ne contient que des lettres, chiffres, « . », « - » et « _ » : il survit au nettoyage et est ensuite remplacé en entier.
    const err = await describeApiRefusal(res, secret, 'les succès');
    if (res.status === 400 && /no stats|no achievements|not have stats/i.test(err.said || '')) return { none: true };
    if (apiKey) {
      // Avec une clé : 403 « Profile is not public » = profil privé (la clé ne change rien) ; 401/403 sinon = clé refusée.
      err.keyRefused = res.status === 401 || (res.status === 403 && !/not public|private/i.test(err.said || err.detail || ''));
      err.privateProfile = /not public|private/i.test(err.said || err.detail || '');
    }
    throw err;
  }
  const body = await res.json();
  const ps = body && body.playerstats;
  if (!ps || typeof ps !== 'object') throw new Error('réponse des succès illisible (champs : ' + Object.keys(body || {}).slice(0, 6).join(',') + ')');
  const list = Array.isArray(ps.achievements) ? ps.achievements : [];
  if (!list.length) {
    if (/no stats|no achievements|not have stats/i.test(String(ps.error || ''))) return { none: true };
    if (ps.success === true) return { none: true };
    throw new Error('Steam ne donne pas les succès : ' + String(ps.error || 'réponse vide').replace(/[^\w .,:'()-]/g, '').slice(0, 80));
  }
  let unlocked = 0;
  const out = [];
  for (const a of list) {
    if (!a || typeof a !== 'object') continue;
    const done = Number(a.achieved) === 1;
    if (done) unlocked++;
    const name = String(a.name || a.apiname || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name || out.length >= MAX_ACHIEVEMENTS) continue;
    const e = { name, desc: String(a.description || '').replace(/\s+/g, ' ').trim().slice(0, 300), done };
    const ts = Number(a.unlocktime);
    if (done && Number.isFinite(ts) && ts > 0) e.at = Math.round(ts);
    out.push(e);
  }
  const res2 = { unlocked, total: list.length };
  if (out.length) res2.list = out;
  return res2;
}

// Le cookie « steamLoginSecure » commence par l'identifiant Steam à 17 chiffres, suivi de « || » (parfois codé %7C%7C).
function steamIdFromCookie(value) {
  const m = /^(\d{17})(?:%7C%7C|\|\|)/i.exec(String(value || ''));
  return m ? m[1] : '';
}

// Fin de validité (secondes depuis 1970) du jeton qui suit l'identifiant dans le cookie « steamLoginSecure » (un JWT, champ « exp »).
// Ce n'est pas un secret : on s'en sert pour savoir si la session a expiré, jamais pour lire le jeton lui-même. 0 = illisible.
function cookieTokenExpiry(value) {
  try {
    const m = /^\d{17}(?:%7C%7C|\|\|)(.+)$/i.exec(String(value || ''));
    if (!m) return 0;
    const part = decodeURIComponent(m[1]).split('.')[1] || '';
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const exp = Number(JSON.parse(json).exp);
    return Number.isFinite(exp) && exp > 0 ? exp : 0;
  } catch (e) {
    return 0;
  }
}

// Le jeton web de la session : la partie qui suit « || » dans le cookie « steamLoginSecure » (un JWT). C'est le même jeton que celui que le site
// de Steam donne à ses propres pages, et l'API officielle l'accepte comme « access_token » (méthode décrite par la documentation communautaire de
// l'API Steam). Il ne sert qu'à parler à Steam lui-même ; il n'est jamais écrit dans le journal. '' = absent ou illisible.
function tokenFromCookie(value) {
  try {
    const m = /^\d{17}(?:%7C%7C|\|\|)(.+)$/i.exec(String(value || ''));
    if (!m) return '';
    const t = decodeURIComponent(m[1]).trim();
    return JWT_RE.test(t) ? t : '';
  } catch (e) {
    return '';
  }
}

function decodeHtmlAttr(s) {
  return String(s || '')
    .replace(/&quot;/g, '"').replace(/&#0*34;/g, '"').replace(/&#x22;/gi, '"')
    .replace(/&#0*39;/g, "'").replace(/&#x27;/gi, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

// Page « jeux » du profil, quand on est connecté : la liste est dans l'attribut data-profile-gameslist (JSON).
// Renvoie { games, info } ; info = faits sans donnée personnelle, pour le journal de diagnostic.
function parseGamesPage(html) {
  const text = String(html || '');
  const info = { length: text.length, hasConfig: /id=["']gameslist_config["']/.test(text), hasAttr: false, keys: [], count: 0 };
  // Constats sans donnée personnelle, pour comprendre le nouveau format si Steam le change.
  const names = new Set();
  const attrRe = /\sdata-([a-z0-9_-]+)=/gi;
  let am;
  while ((am = attrRe.exec(text)) && names.size < 60) names.add(am[1]);
  info.dataAttrs = [...names].filter(n => /game|library|profile|config|owned|app|token/i.test(n)).slice(0, 12);
  info.markers = ['rgGames', 'gameslist', 'GetOwnedGames', 'webapi_token', 'rgOwnedApps'].filter(k => text.includes(k));
  const m = /data-profile-gameslist=(["'])([\s\S]*?)\1/.exec(text);
  if (!m) {
    if (/login\/home|g_steamID\s*=\s*false|Sign In<\/title>|>Connexion<\/title>/i.test(text)) {
      const err = new Error('Steam demande de te reconnecter.');
      err.info = info; err.code = 'login';
      throw err;
    }
    const err = new Error('La page des jeux de Steam n\'a pas le format attendu (Steam l\'a peut-être modifiée).');
    err.info = info; err.code = 'format';
    throw err;
  }
  info.hasAttr = true;
  let data;
  try {
    data = JSON.parse(decodeHtmlAttr(m[2]));
  } catch (e) {
    const err = new Error('La liste de jeux envoyée par Steam est illisible.');
    err.info = info; err.code = 'format';
    throw err;
  }
  info.keys = data && typeof data === 'object' ? Object.keys(data).slice(0, 12) : [];
  const list = Array.isArray(data) ? data : (Array.isArray(data.rgGames) ? data.rgGames : (Array.isArray(data.games) ? data.games : []));
  const games = [];
  for (const g of list) {
    if (!g || !/^\d+$/.test(String(g.appid))) continue;
    const name = String(g.name || '').trim();
    if (!name) continue;
    games.push({
      appid: String(g.appid),
      name,
      hours: Math.round((Number(g.playtime_forever) || 0) / 6) / 10,
      lastPlayed: g.rtime_last_played ? new Date(Number(g.rtime_last_played) * 1000).toISOString() : null
    });
  }
  info.count = games.length;
  if (games.length === 0) {
    const err = new Error('Steam a renvoyé une liste de jeux vide.');
    err.info = info; err.code = 'empty';
    throw err;
  }
  return { games, info };
}

// Identifiant Steam lu dans le jeton web (champ « sub » du jeton, un JWT).
function steamIdFromToken(token) {
  try {
    const part = String(token || '').split('.')[1] || '';
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const sub = String(JSON.parse(json).sub || '');
    return /^\d{17}$/.test(sub) ? sub : '';
  } catch (e) {
    return '';
  }
}

// Texte JSON, avec ou sans habillage autour (un navigateur peut ajouter une case « Pretty-print » devant le JSON affiché).
function parseJsonLoose(text) {
  const t = String(text || '');
  try { return JSON.parse(t); } catch (e) { /* on cherche le JSON dans le texte */ }
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('pas de JSON');
  return JSON.parse(t.slice(a, b + 1));
}

// Façon de lire une adresse selon la méthode : directe, requête interne depuis une page de Steam ('xhr'), ou lecture d'une page ('page').
function readerFor(session, via) {
  if (via === 'xhr') return typeof session.fetchTextFromPage === 'function' ? (u => session.fetchTextFromPage(u)) : null;
  if (via === 'page') return typeof session.fetchTextInPage === 'function' ? (u => session.fetchTextInPage(u)) : null;
  return typeof session.fetchText === 'function' ? (u => session.fetchText(u)) : null;
}
const VIA_LABEL = { xhr: ' (requête interne)', page: ' (page)' };

// Titre de la page, pour le journal. Les titres de Steam peuvent contenir un nom : « Compte de <identifiant> », « Communauté Steam :: <pseudo> ».
// On coupe donc après « :: » et on ne garde que le premier mot d'un titre « Compte de … » : jamais de nom dans le journal.
function titleOf(text) {
  const m = /<title[^>]*>([^<]*)<\/title>/i.exec(String(text || ''));
  if (!m) return '';
  let t = m[1].replace(/\s+/g, ' ').trim().split(' :: ')[0];
  if (/^(compte|account|konto|cuenta|conta|account)\s+(de|of|von|de la|do|da)\b/i.test(t)) t = t.split(' ')[0] + ' …';
  return t.replace(/\d{17}/g, '<id>').replace(/[A-Za-z0-9_\-.%+/=]{28,}/g, '…').slice(0, 60);
}

// Un jeton web de Steam est un JWT : trois morceaux séparés par des points. Son début n'est pas toujours « eyJ » : Steam écrit
// son en-tête avec des espaces, ce qui donne « eyAi… ». On accepte donc tout début en « ey ».
const JWT_SRC = 'ey[\\w-]{6,}\\.[\\w-]+\\.[\\w-]+';
const JWT_RE = new RegExp('^' + JWT_SRC + '$');

// Valeur d'un attribut « data-<nom>="…" » d'une page (entités HTML décodées), lue comme du JSON ; null si absent ou illisible.
function dataAttrJson(html, name) {
  const m = new RegExp('\\sdata-' + name + '=(["\'])([\\s\\S]*?)\\1').exec(String(html || ''));
  if (!m) return null;
  try { return JSON.parse(decodeHtmlAttr(m[2])); } catch (e) { return null; }
}

// Cherche un jeton web dans une réponse : JSON { data: { webapi_token } } ou { token }, ou dans une page de Steam :
// attribut « data-store_user_config » (champ webapi_token), « data-loyalty_webapi_token », ou « webapi_token » dans le code de la page.
function tokenFromText(text) {
  const t = String(text || '');
  if (!/^\s*</.test(t)) {
    try {
      const j = parseJsonLoose(t);
      const c = j && ((j.data && typeof j.data.webapi_token === 'string' && j.data.webapi_token) || (typeof j.token === 'string' && j.token));
      if (c) return c;
    } catch (e) { /* pas du JSON : on cherche dans le texte */ }
    return (new RegExp('(?:webapi_token|clientjstoken)(?:&quot;|&#0*34;|&#x22;|["\':\\s=,\\\\]){1,40}(' + JWT_SRC + ')', 'i').exec(t) || [])[1] || '';
  }
  const cfg = dataAttrJson(t, 'store_user_config');
  if (cfg && typeof cfg.webapi_token === 'string' && JWT_RE.test(cfg.webapi_token)) return cfg.webapi_token;
  const m = new RegExp('(?:webapi_token|clientjstoken)(?:&quot;|&#0*34;|&#x22;|["\':\\s=,\\\\]){1,40}(' + JWT_SRC + ')', 'i').exec(t);
  return m ? m[1] : '';
}

// Faits sans donnée secrète sur un jeton (jamais sa valeur) : à qui il est destiné (champ « aud ») et pour combien de temps.
function tokenInfo(token) {
  try {
    const part = String(token || '').split('.')[1] || '';
    const p = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const aud = (Array.isArray(p.aud) ? p.aud : []).filter(a => typeof a === 'string' && /^[\w:.-]{1,24}$/.test(a)).slice(0, 6);
    const exp = Number(p.exp);
    const hours = Number.isFinite(exp) && exp > 0 ? Math.round((exp * 1000 - Date.now()) / 360000) / 10 : null;
    return { aud, hours };
  } catch (e) {
    return { aud: [], hours: null };
  }
}

function describeToken(token) {
  const i = tokenInfo(token);
  // Quand l'audience est illisible, on dit pourquoi (jamais la valeur) : « pas un jeton web » = autre chose qu'un JWT (le « clientjstoken » de la
  // communauté est un code à usage unique pour le chat de Steam, pas un jeton de l'API).
  const why = i.aud.length ? '' : (JWT_RE.test(String(token || '')) ? ' (jeton web sans audience lisible)' : ' (ce n\'est pas un jeton web : ' + String(token || '').length + ' caractères)');
  return 'jeton : audience ' + (i.aud.length ? i.aud.join(',') : 'illisible' + why) + (i.hours === null ? '' : ', valide encore ' + i.hours + ' h');
}

// Ce que contient la configuration de la boutique (« data-store_user_config ») : seulement les noms des champs et la taille du jeton.
function storeConfigShape(html) {
  const cfg = dataAttrJson(html, 'store_user_config');
  if (!cfg || typeof cfg !== 'object') return '';
  const w = cfg.webapi_token;
  return ' ; store_user_config : champs ' + Object.keys(cfg).slice(0, 12).join(',') +
    ' ; webapi_token ' + (typeof w === 'string' ? (w ? 'texte de ' + w.length + ' caractères' + (JWT_RE.test(w) ? '' : ' (pas un jeton)') : 'vide') : 'absent');
}

// Faits sans donnée personnelle sur une réponse sans jeton : forme du JSON (noms des champs) ou titre de la page.
function shapeOf(text, pageTitle) {
  const t = String(text || '');
  try {
    const j = parseJsonLoose(t);
    if (j && typeof j === 'object') {
      return ', champs : ' + Object.keys(j).slice(0, 8).join(',') +
        (j.data && typeof j.data === 'object' ? ' > ' + Object.keys(j.data).slice(0, 12).join(',') : '');
    }
  } catch (e) { /* pas du JSON */ }
  // jamais le texte de la page (il peut contenir le nom du compte, le solde du portefeuille…) : seulement son titre
  const title = titleOf(t) || titleOf('<title>' + String(pageTitle || '') + '</title>');
  return ', réponse non JSON (' + t.length + ' caractères)' + (title ? ' titre « ' + title + ' »' : '');
}

// Une adresse qui répond en JSON avec un jeton : l'ancienne « ajaxgetasyncconfig » des deux sites, puis « clientjstoken » de la communauté.
const JSON_TOKEN_URLS = [
  'https://steamcommunity.com/pointssummary/ajaxgetasyncconfig',
  'https://store.steampowered.com/pointssummary/ajaxgetasyncconfig',
  'https://steamcommunity.com/chat/clientjstoken'
];

// Un générateur : chaque jeton trouvé est proposé tout de suite à l'appelant, qui n'ira chercher les suivants que si l'API le refuse.
async function* webApiTokens(session, say, via) {
  const read = readerFor(session, via);
  if (!read) return;
  const how = VIA_LABEL[via] || '';
  for (const url of JSON_TOKEN_URLS) {
    const host = new URL(url).hostname;
    const name = /clientjstoken/.test(url) ? 'clientjstoken ' : 'jeton ';
    try {
      const r = await read(url);
      const token = tokenFromText(r.text);
      say('Steam (session) : ' + name + host + how + ' -> HTTP ' + r.status + ', ' + (token ? 'reçu' : 'absent' + shapeOf(r.text, r.title)));
      if (token) yield token;
    } catch (e) {
      say('Steam (session) : ' + name + host + how + ' -> ' + e.message);
    }
  }
}

// Les jetons de la session elle-même (cookies « steamLoginSecure » de la boutique et de la communauté, les plus durables d'abord) : la voie la plus
// directe, qui ne dépend d'aucune page ni adresse de Steam. Aucune requête n'est faite ici : la session lit seulement ses cookies.
async function* cookieTokens(session, say) {
  if (!session || typeof session.cookieTokens !== 'function') return;
  let list = [];
  try { list = await session.cookieTokens(); } catch (e) {
    say('Steam (session) : jetons de la session illisibles -> ' + (e && e.message ? e.message : e));
    return;
  }
  if (!Array.isArray(list) || !list.length) {
    say('Steam (session) : aucun jeton de connexion encore valide dans la session');
    return;
  }
  say('Steam (session) : ' + list.length + ' jeton(s) de connexion valide(s) dans la session (' + list.map(describeToken).join(' ; ') + ')');
  for (const t of list) yield t;
}

// Pages de Steam dont le code contient le jeton de la session (lues avec la session, comme le fait un navigateur).
// Le jeton est dans « data-store_user_config » (champ webapi_token) des pages de la boutique.
const TOKEN_PAGES = ['https://store.steampowered.com/', 'https://store.steampowered.com/points/shop/', 'https://steamcommunity.com/my/'];

async function* pageTokens(session, say, via) {
  const read = readerFor(session, via === 'page' ? undefined : via);
  if (!read) return;
  const how = via === 'xhr' ? VIA_LABEL.xhr : '';
  for (const url of TOKEN_PAGES) {
    const u = new URL(url);
    try {
      const r = await read(url);
      const text = String(r.text || '');
      const token = tokenFromText(text);
      const attrs = Array.from(new Set((text.match(/\sdata-([a-z0-9_-]+)=/gi) || []).map(x => x.trim().slice(5, -1)))).filter(n => /token|config|userinfo|user|webapi/i.test(n)).slice(0, 8);
      const title = titleOf(text);
      say('Steam (session) : page ' + u.hostname + u.pathname + how + ' -> HTTP ' + r.status + ', ' + text.length + ' caractères' + (title ? ', titre « ' + title + ' »' : '') +
        ', jeton ' + (token ? 'trouvé' : 'absent') + (attrs.length ? ', attributs : ' + attrs.join(',') : '') + (token ? '' : storeConfigShape(text)));
      if (token) yield token;
    } catch (e) {
      say('Steam (session) : page ' + u.hostname + u.pathname + how + ' -> ' + e.message);
    }
  }
}

// --- Liste des jeux par la boutique (sans jeton) : « dynamicstore/userdata » donne les numéros des applications possédées
// (jeux, mais aussi DLC, démos, bandes-son, outils…), et « IStoreBrowseService/GetItems » (anonyme) en donne le nom et le type : seul le type 0 est un jeu.
const STORE_USERDATA = 'https://store.steampowered.com/dynamicstore/userdata/';
const ITEMS_URL = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
const ITEMS_BATCH = 100;

// Mise à jour en attente d'après le fichier appmanifest : Steam met le bit 2 (« UpdateRequired ») de StateFlags quand une nouvelle version est
// disponible, ou garde un TargetBuildID différent du BuildID installé. Une mise à jour déjà en cours (téléchargement, installation, pause) n'est pas « en attente ».
// Cela ne vaut que pour les jeux Steam installés sur ce PC : Steam ne dit rien de plus sans réseau.
const UPDATING_BITS = 256 | 512 | 1024 | 1048576 | 2097152 | 4194304;
function updatePending(state, flags) {
  if ((flags & 4) !== 4 || (flags & UPDATING_BITS)) return false;
  if ((flags & 2) === 2) return true;
  const have = Number(state.buildid), want = Number(state.TargetBuildID);
  return Number.isFinite(have) && Number.isFinite(want) && have > 0 && want > 0 && want !== have;
}

function parseOwnedApps(text) {
  let j;
  try { j = parseJsonLoose(text); } catch (e) { j = null; }
  if (!j || typeof j !== 'object') {
    const err = new Error('La boutique de Steam n\'a pas donné la liste des applications (réponse illisible).');
    err.code = 'format';
    throw err;
  }
  const apps = (Array.isArray(j.rgOwnedApps) ? j.rgOwnedApps : []).map(String).filter(x => /^\d{1,10}$/.test(x));
  if (apps.length === 0) {
    // une réponse sans aucune application possédée = session non reconnue par la boutique (pas une bibliothèque vide)
    const err = new Error('La boutique de Steam ne reconnaît pas la session (aucune application possédée).');
    err.code = 'login';
    throw err;
  }
  return Array.from(new Set(apps));
}

async function fetchOwnedViaStore(session, fetchImpl, say) {
  const r = await session.fetchText(STORE_USERDATA);
  say('Steam (session) : boutique, applications possédées -> HTTP ' + r.status + ', ' + String(r.text || '').length + ' caractères');
  if (!r.ok) throw httpError(r.status);
  const apps = parseOwnedApps(r.text);
  say('Steam (session) : boutique, ' + apps.length + ' applications possédées (jeux, DLC, démos, outils…), recherche de leurs noms et types');
  const games = [];
  const types = {};
  const seen = new Set();
  let shapeSeen = false;
  for (let i = 0; i < apps.length; i += ITEMS_BATCH) {
    const batch = apps.slice(i, i + ITEMS_BATCH);
    const input = { ids: batch.map(a => ({ appid: Number(a) })), context: { language: 'english', country_code: 'US', steam_realm: 1 }, data_request: { include_basic_info: true } };
    const res = await fetchImpl(ITEMS_URL + '?' + new URLSearchParams({ input_json: JSON.stringify(input) }).toString());
    if (!res.ok) throw httpError(res.status);
    const body = await res.json();
    const items = body && body.response && Array.isArray(body.response.store_items) ? body.response.store_items : [];
    if (!shapeSeen && items.length) {
      shapeSeen = true;
      say('Steam (session) : boutique, champs d\'une application : ' + Object.keys(items[0]).slice(0, 14).join(','));
    }
    for (const it of items) {
      if (!it || (it.success !== undefined && it.success !== 1)) continue;
      const appid = String(it.appid !== undefined ? it.appid : it.id);
      if (!/^\d+$/.test(appid) || typeof it.type !== 'number') continue;
      seen.add(appid);
      types[it.type] = (types[it.type] || 0) + 1;
      if (it.type === 0 && typeof it.name === 'string' && it.name.trim()) games.push({ appid, name: it.name.trim(), hours: 0, lastPlayed: null });
    }
  }
  say('Steam (session) : boutique, types reconnus : ' + (Object.keys(types).map(t => 'type ' + t + ' × ' + types[t]).join(', ') || 'aucun') + ' -> ' + games.length + ' jeux');
  // Applications possédées que la boutique ne décrit pas (retirées de la vente, masquées, réservées…) : on les garde de côté pour les retenter autrement.
  const unknown = apps.filter(a => !seen.has(a));
  if (unknown.length) say('Steam (session) : boutique, ' + unknown.length + ' application(s) possédée(s) inconnue(s) de la boutique (numéros : ' + unknown.slice(0, 15).join(', ') + (unknown.length > 15 ? '…' : '') + ')');
  games.unknown = unknown;
  if (games.length === 0) {
    const err = new Error('La boutique de Steam n\'a décrit aucun jeu (format de réponse inattendu).');
    err.code = 'format';
    throw err;
  }
  return games;
}

// session.fetchText(url) -> { ok, status, url, text }.
// 1) jeton web + API officielle GetOwnedGames ; 2) page « jeux » ; 3) XML (anciennes méthodes).
// log(message) reçoit seulement des constats techniques, jamais le contenu des pages, jetons ni cookies.
async function fetchOwnedFromSession(session, steamId, log, fetchImpl, opts) {
  const skipTokens = !!(opts && opts.skipTokens);
  const say = typeof log === 'function' ? log : () => {};
  if (!/^\d{17}$/.test(String(steamId || ''))) throw new Error('Compte Steam non reconnu : reconnecte-toi.');
  const problems = [];
  const tried = new Set();

  // Un jeton obtenu est essayé tout de suite auprès de l'API officielle ; refusé, on passe à la source suivante.
  const useToken = async (token) => {
    if (!token || tried.has(token)) return null;
    tried.add(token);
    // Un code qui n'a pas la forme d'un jeton web (par exemple le « clientjstoken » de la communauté, un code à usage unique pour le chat) ne
    // peut pas être accepté par l'API : inutile de le lui envoyer.
    if (!JWT_RE.test(String(token))) {
      say('Steam (session) : code reçu ignoré : ce n\'est pas un jeton web (' + String(token).length + ' caractères)');
      return null;
    }
    try {
      const games = await fetchOwnedGames({ accessToken: token, steamId: steamIdFromToken(token) || steamId, fetchImpl });
      say('Steam (session) : ' + games.length + ' jeux reçus par l\'API avec le jeton (heures de jeu du compte comprises)');
      // 0.39 : le jeton accepté sert aussi à lire la bibliothèque partagée de la famille ; il reste en mémoire (propriété cachée), jamais écrit ni journalisé.
      Object.defineProperty(games, 'webToken', { value: token, enumerable: false });
      return games;
    } catch (e) {
      say('Steam (session) : API avec le jeton refusée -> ' + String(e.message || e).replace(/access_token=[^&\s]+/gi, 'access_token=…') + (e.status ? ' (HTTP ' + e.status + (e.eresult ? ', code Steam ' + e.eresult : '') + ')' : '') + ' (' + describeToken(token) + ')');
      problems.push(e);
      return null;
    }
  };
  const tryAll = async (gen) => {
    for await (const token of gen) {
      const games = await useToken(token);
      if (games) return games;
    }
    return null;
  };
  // Les sources de jeton, de la plus simple à la plus lourde : requête directe, requête interne depuis une page de Steam
  // (comme le fait le site lui-même), lecture d'une page dans une fenêtre cachée.
  const viaSteps = [
    async () => (await tryAll(cookieTokens(session, say))) || (await tryAll(pageTokens(session, say))) || (await tryAll(webApiTokens(session, say))),
    async () => {
      if (typeof session.fetchTextFromPage !== 'function') return null;
      say('Steam (session) : jeton absent par requête directe, essai par une requête interne depuis une page de Steam…');
      return (await tryAll(pageTokens(session, say, 'xhr'))) || (await tryAll(webApiTokens(session, say, 'xhr')));
    },
    async () => {
      if (typeof session.fetchTextInPage !== 'function') return null;
      say('Steam (session) : essai par lecture d\'une page de Steam…');
      return tryAll(webApiTokens(session, say, 'page'));
    }
  ];
  const runAll = async () => {
    for (const step of viaSteps) {
      const games = await step();
      if (games) return games;
    }
    return null;
  };
  // Aucun jeton de connexion valide (la session n'a pas servi depuis plus de 24 h) : on la fait renouveler par le site de Steam AVANT d'essayer quoi que
  // ce soit, au lieu d'essayer d'abord des pages qui ne pourraient pas répondre.
  let refreshed = false;
  const renewIfNoToken = async () => {
    if (typeof session.cookieTokens !== 'function' || typeof session.refresh !== 'function') return;
    let have = [];
    try { have = await session.cookieTokens(); } catch (e) { return; }
    if (Array.isArray(have) && have.length) return;
    say('Steam (session) : aucun jeton de connexion valide, renouvellement de la session par le site de Steam…');
    refreshed = true;
    try {
      const r = await session.refresh();
      say('Steam (session) : renouvellement -> ' + (r && r.ok ? (r.renewed ? 'session renouvelée' : 'page ouverte, session inchangée') : 'sans effet' + (r && r.reason ? ' (' + r.reason + ')' : '')));
    } catch (e) {
      say('Steam (session) : renouvellement impossible -> ' + e.message);
    }
  };
  const diag = async label => {
    if (typeof session.diagnose !== 'function') return;
    try { say('Steam (session) : état ' + label + ' -> ' + await session.diagnose()); } catch (e) { /* diagnostic facultatif */ }
  };

  if (fetchImpl && skipTokens) {
    // Les méthodes lentes (pages de Steam, fenêtres cachées) sont sautées, mais les jetons de la session se tentent toujours : une seule requête.
    await renewIfNoToken();
    const games = await tryAll(cookieTokens(session, say));
    if (games) return games;
    say('Steam (session) : méthode par jeton ignorée (elle a été refusée récemment ; nouvel essai plus tard) -> boutique directement');
  } else if (fetchImpl) {
    await renewIfNoToken();
    let games = await runAll();
    if (games) return games;
    await diag('de la session');
    // Le jeton dure environ 24 h ; le site de Steam renouvelle la session tout seul quand sa boutique s'ouvre : on le laisse faire.
    if (typeof session.refresh === 'function' && !refreshed) {
      say('Steam (session) : jeton toujours absent, renouvellement de la session par le site de Steam…');
      try {
        const r = await session.refresh();
        say('Steam (session) : renouvellement -> ' + (r && r.ok ? (r.renewed ? 'session renouvelée' : 'page ouverte, session inchangée') : 'sans effet' + (r && r.reason ? ' (' + r.reason + ')' : '')));
      } catch (e) {
        say('Steam (session) : renouvellement impossible -> ' + e.message);
      }
      games = await runAll();
      if (games) return games;
      await diag('après renouvellement');
    }
  }
  const hadToken = tried.size > 0;

  // Sans jeton accepté : la boutique donne quand même les applications possédées (avec la session), et ses noms et types sont publics.
  if (fetchImpl && typeof session.fetchText === 'function') {
    try {
      const games = await fetchOwnedViaStore(session, fetchImpl, say);
      say('Steam (session) : ' + games.length + ' jeux obtenus par la boutique (sans les heures de jeu)');
      games.tokenFailed = hadToken || skipTokens;   // tous les jetons essayés ont été refusés : inutile de recommencer à chaque synchronisation
      return games;
    } catch (e) {
      say('Steam (session) : boutique refusée -> ' + e.message);
      problems.push(e);
    }
  }

  const base = 'https://steamcommunity.com/profiles/' + steamId + '/games/';
  try {
    const r = await session.fetchText(base + '?tab=all');
    say('Steam (session) : page des jeux -> HTTP ' + r.status + ', ' + String(r.text || '').length + ' caractères, adresse finale ' + safeUrl(r.url));
    if (!r.ok) throw httpError(r.status);
    const out = parseGamesPage(r.text);
    say('Steam (session) : ' + out.info.count + ' jeux lus (clés : ' + out.info.keys.join(',') + ')');
    return out.games;
  } catch (e) {
    say('Steam (session) : page des jeux refusée -> ' + e.message + (e.info ? ' ' + JSON.stringify(e.info) : ''));
    problems.push(e);
  }

  try {
    const r = await session.fetchText(base + '?tab=all&xml=1');
    say('Steam (session) : XML -> HTTP ' + r.status + ', ' + String(r.text || '').length + ' caractères, adresse finale ' + safeUrl(r.url));
    if (!r.ok) throw httpError(r.status);
    const games = parseProfileGamesXml(r.text);
    say('Steam (session) : ' + games.length + ' jeux lus dans le XML');
    return games;
  } catch (e) {
    say('Steam (session) : XML refusé -> ' + e.message);
    problems.push(e);
  }

  const login = problems.find(p => p && p.code === 'login');
  if (login) throw login;
  const err = new Error('Steam n\'a donné ta liste de jeux par aucune des méthodes essayées' +
    (hadToken ? '.' : ' (ta connexion à Steam a peut-être expiré : reconnecte-toi dans la page « Connexion »).'));
  err.code = 'format';
  throw err;
}

function safeUrl(u) {
  try { const x = new URL(u); return x.hostname + x.pathname.replace(/\d{17}/g, '<id>'); } catch (e) { return '?'; }
}

function coverUrls(appid) {
  return {
    cover: 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + appid + '/library_600x900.jpg',
    coverFallback: 'https://cdn.akamai.steamstatic.com/steam/apps/' + appid + '/header.jpg'
  };
}

// ---------- Fiche de la boutique Steam (genres, catégories, description) ----------

function stripHtml(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapCategory(label) {
  const l = String(label || '').toLowerCase();
  const out = [];
  if (/solo|un joueur|single/.test(l)) out.push('Solo');
  if (/coop/.test(l)) out.push('Coop');
  if (/multi/.test(l)) out.push('Multijoueur');
  if (/(manette|controller)/.test(l)) {
    if (/(totale|full)/.test(l)) out.push('Manette');                       // « Prise en charge totale de la manette »
    else if (/(partielle|partial)/.test(l)) out.push('Manette partielle');   // « Prise en charge partielle de la manette »
  }
  if (/(partag|split|scind|divis)/.test(l)) out.push('Écran partagé');
  if (/(\bvr\b|r[ée]alit[ée] virtuelle)/.test(l)) out.push('VR');
  if (/(mmo|massivement)/.test(l)) out.push('MMO');
  return out;
}

// Captures d'écran officielles (1920×1080) : de grandes images larges, utilisées comme fond d'écran du mode console quand le jeu n'a pas de
// « library_hero ». Seules les adresses https du serveur d'images de Steam sont gardées ; trois au plus.
function shotUrls(list) {
  const out = [];
  for (const sh of Array.isArray(list) ? list : []) {
    const u = sh && typeof sh.path_full === 'string' ? sh.path_full.split('?')[0] : '';
    if (/^https:\/\/[a-z0-9.-]+\.steamstatic\.com\//i.test(u) && !out.includes(u)) out.push(u);
    if (out.length >= 3) break;
  }
  return out;
}

async function fetchStoreDetails(appid, opts) {
  const o = opts || {};
  const ask = async (params) => {
    const res = await o.fetchImpl('https://store.steampowered.com/api/appdetails?' + new URLSearchParams(Object.assign({ appids: String(appid) }, params)).toString());
    if (res.status === 429 || res.status === 403) return { status: 'ratelimited', detail: 'HTTP ' + res.status };
    if (!res.ok) return { status: 'error', detail: 'HTTP ' + res.status };
    const body = await res.json();
    const entry = body && body[String(appid)];
    if (!entry || !entry.success || !entry.data) return { status: 'missing' };
    return { status: 'ok', d: entry.data };
  };
  let got = await ask({ l: o.lang || 'french' });
  // Fiche absente dans ta région : on la retente une fois comme depuis les États-Unis (certaines fiches ne s'ouvrent pas partout).
  if (got.status === 'missing' && o.regionFallback) {
    const again = await ask({ l: 'english', cc: 'us' });
    if (again.status === 'ok' || again.status === 'ratelimited') got = again;
  }
  if (got.status !== 'ok') return got.detail ? { status: got.status, detail: got.detail } : { status: got.status };
  const d = got.d;
  const categories = [];
  for (const c of d.categories || []) for (const m of mapCategory(c.description)) if (!categories.includes(m)) categories.push(m);
  return {
    status: 'ok',
    type: typeof d.type === 'string' ? d.type : '',
    name: typeof d.name === 'string' ? d.name : '',
    data: {
      genres: (d.genres || []).map(g => g.description).filter(Boolean),
      categories,
      description: stripHtml(d.short_description),
      developers: d.developers || [],
      publishers: d.publishers || [],
      releaseDate: d.release_date && d.release_date.date ? d.release_date.date : '',
      headerImage: /^https:\/\/[a-z0-9.-]+\.steamstatic\.com\//i.test(d.header_image || '') ? d.header_image : '',
      screenshots: shotUrls(d.screenshots),
      parentAppid: d.fullgame && /^\d+$/.test(String(d.fullgame.appid)) ? String(d.fullgame.appid) : ''   // extension / DLC : le jeu de base
    }
  };
}

// Jeux dont le nom change trop d'un launcher à l'autre pour être retrouvé par la recherche (clé : mots du titre, voir normalize.titleWords).
// La liste est volontairement courte et sûre ; pour les autres, on peut coller le numéro Steam (ou le lien SteamDB) dans la fiche du jeu.
const KNOWN_STEAM_APPS = {
  'final fantasy xiv': '39210',
  'final fantasy xiv online': '39210',
  'division': '365590',
  'division 2': '2221490'
};

// Numéro d'application Steam trouvé dans un texte : « 39210 », « https://steamdb.info/app/39210/ », « store.steampowered.com/app/39210/… ».
function parseSteamAppId(text) {
  const t = String(text == null ? '' : text).trim();
  if (/^\d{1,10}$/.test(t)) return t;
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:steamdb\.info|store\.steampowered\.com|steamcommunity\.com)\/app\/(\d{1,10})(?:[/?#]|$)/i.exec(t);
  return m ? m[1] : '';
}

// Cherche une fiche Steam par TITRE (pour donner genres, description et image à un jeu d'un autre launcher).
// 1. un jeu connu de la petite liste ci-dessus ; 2. le même nom (casse, accents et ponctuation ignorés) ;
// 3. à défaut, un nom très proche : mêmes mots, avec seulement « Online », « Deluxe »… en plus, ou le nom du créateur devant
//    (« The Division » ~ « Tom Clancy's The Division »). Un titre qui a un chiffre ou un sous-titre en plus (Portal 2) n'est jamais accepté.
//    Si plusieurs fiches différentes conviennent, on ne suppose rien.
async function findStoreAppByTitle(title, opts) {
  const o = opts || {};
  const key = normalizeTitle(title);
  if (!key) return { status: 'missing' };
  const words = titleWords(title).join(' ');
  if (KNOWN_STEAM_APPS[words]) return { status: 'ok', id: KNOWN_STEAM_APPS[words], name: String(title), known: true };
  // Sans ce qui est entre parenthèses (« Final Fantasy XIV (XIVLauncher) »), la recherche de Steam s'y perd.
  const term = String(title).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[™®©℠]/g, ' ').replace(/\s+/g, ' ').trim() || String(title);
  const url = 'https://store.steampowered.com/api/storesearch/?' + new URLSearchParams({ term, l: o.lang || 'french', cc: o.cc || 'FR' }).toString();
  const res = await o.fetchImpl(url);
  if (res.status === 429 || res.status === 403) return { status: 'ratelimited' };
  if (!res.ok) return { status: 'error' };
  const body = await res.json();
  const items = (body && Array.isArray(body.items) ? body.items : []).filter(it => it && (it.type === undefined || it.type === 'app') && /^\d+$/.test(String(it.id)));
  const exact = items.find(it => normalizeTitle(it.name) === key || titleWords(it.name).join(' ') === words);
  if (exact) return { status: 'ok', id: String(exact.id), name: String(exact.name) };
  const close = items.filter(it => sameGameLoose(title, it.name));
  const ids = Array.from(new Set(close.map(it => String(it.id))));
  if (ids.length === 1) return { status: 'ok', id: ids[0], name: String(close[0].name), loose: true };
  return { status: 'missing' };
}

// ---------- Place nécessaire (page boutique) ----------
// La page boutique d'un jeu donne la configuration requise écrite par l'éditeur, par exemple
// « Storage: 60 GB available space ». C'est une indication de l'éditeur, pas une mesure exacte.

const UNIT_BYTES = { tb: 1024 ** 4, to: 1024 ** 4, gb: 1024 ** 3, go: 1024 ** 3, mb: 1024 ** 2, mo: 1024 ** 2 };

function parseStorageBytes(html) {
  const text = stripHtml(String(html || '').replace(/<\/(li|p|br|div)>|<br\s*\/?>/gi, '\n'));
  const re = /(?:storage|stockage|hard\s*(?:disk|drive)|disque\s*dur|disk\s*space|espace(?:\s*disque)?)\s*[:：-]?\s*(\d[\d\s.,]*)\s*(tb|gb|mb|to|go|mo)\b/i;
  const m = re.exec(text);
  if (!m) return 0;
  const n = Number(m[1].replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * UNIT_BYTES[m[2].toLowerCase()]);
}

async function fetchStoreRequirements(appid, opts) {
  const o = opts || {};
  const url = 'https://store.steampowered.com/api/appdetails?' + new URLSearchParams({ appids: String(appid), l: 'english' }).toString();
  const res = await o.fetchImpl(url);
  if (res.status === 429 || res.status === 403) return { status: 'ratelimited', bytes: 0 };
  if (!res.ok) return { status: 'error', bytes: 0 };
  const body = await res.json();
  const entry = body && body[String(appid)];
  if (!entry || !entry.success || !entry.data) return { status: 'missing', bytes: 0 };
  const req = entry.data.pc_requirements;
  const bytes = (req && !Array.isArray(req) && (parseStorageBytes(req.minimum) || parseStorageBytes(req.recommended))) || 0;
  return { status: bytes ? 'ok' : 'unknown', bytes };
}

// ---------- Téléchargements en cours dans Steam (lecture seule) ----------
// Steam note l'état de chaque jeu dans appmanifest_<id>.acf : StateFlags (bits), BytesToDownload, BytesDownloaded.
// Bits connus de StateFlags : 2 mise à jour requise, 4 installé, 256 mise à jour en cours,
// 512 en pause, 1024 mise à jour démarrée, puis 1048576 téléchargement, 2097152 installation des fichiers.

const FLAG_INSTALLED = 4;
const FLAG_PAUSED = 512;
const FLAGS_ACTIVE = 2 | 256 | 1024 | 131072 | 262144 | 524288 | 1048576 | 2097152 | 4194304;
const FLAG_RUNNING = 256 | 1048576 | 2097152 | 4194304;

// Retourne l'élément de téléchargement d'un manifeste, ou null s'il n'y a rien à suivre.
function downloadFromManifest(appid, state, library) {
  const flags = parseInt(state.StateFlags, 10) || 0;
  const total = Number(state.BytesToDownload) || 0;
  const done = Math.min(Number(state.BytesDownloaded) || 0, total || Infinity);
  const name = state.name || (state.UserConfig && state.UserConfig.name) || '';
  if (!name || IGNORED_APPIDS.has(appid) || IGNORED_NAMES.test(name)) return null;
  const installed = (flags & FLAG_INSTALLED) === FLAG_INSTALLED;
  const active = (flags & FLAGS_ACTIVE) !== 0;
  // Nouvelle installation en cours, ou mise à jour déjà commencée. Une mise à jour pas encore commencée n'est pas listée.
  const follows = installed ? (active && total > 0 && done > 0 && done < total) : active;
  if (!follows) return null;
  return {
    appid, name, library, installed, flags, bytesTotal: total, bytesDone: done,
    percent: total > 0 ? Math.max(0, Math.min(100, done / total * 100)) : null,
    paused: (flags & FLAG_PAUSED) !== 0, running: (flags & FLAG_RUNNING) !== 0
  };
}

async function readDownloads(steamDir, cache) {
  const libraries = await readLibraryFolders(steamDir);
  const items = [];
  const seen = new Set();
  const store = cache || new Map(); // chemin -> { mtimeMs, size, state } : on ne relit que les fichiers modifiés
  const alive = new Set();
  for (const lib of libraries) {
    const appsDir = path.join(lib, 'steamapps');
    let files = [];
    try { files = await fsp.readdir(appsDir); } catch (e) { continue; }
    for (const f of files) {
      const m = /^appmanifest_(\d+)\.acf$/.exec(f);
      if (!m || seen.has(m[1])) continue;
      const file = path.join(appsDir, f);
      alive.add(file);
      try {
        const st = await fsp.stat(file);
        let entry = store.get(file);
        if (!entry || entry.mtimeMs !== st.mtimeMs || entry.size !== st.size) {
          entry = { mtimeMs: st.mtimeMs, size: st.size, state: parseVdf(await fsp.readFile(file, 'utf8')).AppState || {} };
          store.set(file, entry);
        }
        const item = downloadFromManifest(m[1], entry.state, lib);
        if (item) { seen.add(m[1]); items.push(item); }
      } catch (e) {
        // fichier en cours d'écriture par Steam : on réessaie au prochain passage
      }
    }
  }
  for (const k of Array.from(store.keys())) if (!alive.has(k)) store.delete(k);
  return { items, libraries };
}

function fetchAchievementsViaKey(opts) { return fetchAchievementsViaToken(Object.assign({}, opts, { accessToken: undefined })); }

module.exports = { fetchAchievementsViaKey, updatePending, tokenFromCookie, cookieTokens, describeToken, fetchAchievementsViaToken, fetchAchievementsProgress, preferCommunityTokens, describeApiRefusal, PROGRESS_BATCH,
  parseSteamAchievements,
  classifyStatsResponse, parseProfileName, fetchPersonaNames,
  parseStorageBytes, fetchStoreRequirements, readDownloads, downloadFromManifest,
  parseProfileGamesXml, parseGamesPage, fetchOwnedFromSession, steamIdFromCookie, steamIdFromToken, cookieTokenExpiry, tokenFromText, tokenInfo, parseOwnedApps, fetchOwnedViaStore,
  findSteamDir, listSteamDirs, readLibraryFolders, readInstalledGames, parseRegSteamPath,
  resolveSteamId, fetchOwnedGames, fetchFamilyShared, coverUrls, fetchStoreDetails, findStoreAppByTitle, parseSteamAppId, KNOWN_STEAM_APPS, stripHtml, mapCategory
};
