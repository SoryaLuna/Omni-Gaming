'use strict';
// 2.1.5 (demandé) : sauvegardes en ligne des jeux Epic et GOG téléchargés par Omni.
// Les règles, dans cet ordre :
//   1. rien n'est écrasé sans un choix de la personne (2.1.7 : la partie jouée est envoyée à la fermeture du jeu, seulement si la version en
//      ligne n'a pas changé entre-temps) ;
//   2. une copie de secours des deux côtés (PC et en ligne) est faite et vérifiée avant tout envoi ou toute récupération ;
//   3. les outils (Legendary, gogdl) ne touchent jamais au dossier de la partie : ils téléchargent dans un dossier vide ou ils lisent pour
//      envoyer. C'est Omni qui recopie dans le dossier du jeu ;
//   4. si quelque chose a changé depuis ce qui a été montré, on remontre avant de toucher à quoi que ce soit.
// La sortie des outils n'est jamais journalisée (elle peut contenir des identifiants de compte), et aucun chemin n'est écrit dans le journal.

const fsp = require('fs/promises');
const nodePath = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const MAX_FILES = 5000;
const MAX_BYTES = 1024 * 1024 * 1024;
const TOOL_TIMEOUT_MS = 15 * 60 * 1000;
const LAUNCH_TIMEOUT_MS = 3 * 60 * 1000;   // au lancement, « Jouer » n'attend pas un réseau bloqué pendant un quart d'heure
const GOG_CONFIG_URL = 'https://remote-config.gog.com/components/galaxy_client/clients/';
const GOG_CONFIG_VERSION = '2.0.45';
const GOG_BUILDS_URL = 'https://content-system.gog.com/products/';
const CLIENT_ID_RE = /^\d{1,30}$/;
const BACKUP_DIR = 'Sauvegardes en ligne';

const fail = (message) => { const e = new Error(message); e.shown = true; return e; };
const noCloud = (message) => Object.assign(fail(message), { none: true });
const TOO_BIG = 'Le dossier des sauvegardes de ce jeu est trop gros pour être copié sans risque : Omni n\'y touche pas.';
const UNSAFE_DIR = 'Le dossier de sauvegarde indiqué pour ce jeu n\'est pas sûr (trop large) : Omni n\'y touche pas.';
const UNKNOWN_DIR = 'Omni ne sait pas retrouver le dossier de sauvegarde de ce jeu : il n\'y touche pas.';
const LAUNCH_FIRST = 'Lance ce jeu une fois, ferme-le, puis réessaie : son dossier de sauvegarde n\'existe pas encore.';
const CLOUD_FAILED = 'La sauvegarde en ligne n\'a pas pu être lue (réseau coupé ou connexion expirée ?). Rien n\'a été changé.';
// « why » : la raison courte notée dans le journal (jamais la sortie d'un outil).
const cloudFailed = (why) => Object.assign(fail(CLOUD_FAILED), { why });
const toolWhy = (r) => !r ? 'outil sans réponse' : r.code === 127 ? 'outil absent' : typeof r.code !== 'number' ? 'outil interrompu' : r.code !== 0 ? 'outil arrêté, code ' + r.code : 'outil : erreur annoncée';
// Des dossiers vides, pour lire ce qu'il y a en ligne avant même que ceux du jeu existent.
const fakeFolders = (base) => Object.fromEntries(['profile', 'local', 'roaming', 'localLow', 'documents', 'savedGames'].map(k => [k, nodePath.join(base, k)]));

// ---------- Filtres (ceux de Legendary) ----------

function globToRegex(pattern, insensitive) {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') out += '.*';
    else if (c === '?') out += '.';
    else if (c === '[') {
      const end = pattern.indexOf(']', i + 2);
      if (end < 0) { out += '\\['; continue; }
      let set = pattern.slice(i + 1, end).replace(/\\/g, '\\\\');
      if (set[0] === '!') set = '^' + set.slice(1);
      else if (set[0] === '^') set = '\\' + set;
      out += '[' + set + ']';
      i = end;
    } else out += c.replace(/[.+^${}()|\\\]]/g, '\\$&');
  }
  return new RegExp('^' + out + '$', insensitive ? 'is' : 's');
}

function matches(rel, patterns, insensitive) {
  return patterns.some(p => (p.endsWith('/') && rel.startsWith(p)) || rel.endsWith(p) || globToRegex(p, insensitive).test(rel));
}

function inScope(rel, place, insensitive) {
  if (place.include && place.include.length && !matches(rel, place.include, insensitive)) return false;
  if (place.exclude && place.exclude.length && matches(rel, place.exclude, insensitive)) return false;
  return true;
}

// ---------- Lecture, copie, comparaison ----------

const sha1 = async (file) => crypto.createHash('sha1').update(await fsp.readFile(file)).digest('hex');

// Fichiers d'un dossier : [{ rel, size, mtimeMs, sha }]. Les raccourcis (liens) ne sont ni suivis ni touchés. Dossier absent = vide.
async function scan(dir, place, insensitive) {
  const out = [];
  let bytes = 0;
  async function walk(sub, depth) {
    let entries;
    try { entries = await fsp.readdir(nodePath.join(dir, sub), { withFileTypes: true }); } catch (e) {
      if (e.code === 'ENOENT') return;
      throw fail('Un dossier de sauvegarde ne peut pas être lu (droits d\'accès ?). Rien n\'a été changé.');
    }
    for (const e of entries) {
      const rel = sub ? sub + '/' + e.name : e.name;
      if (e.isDirectory()) { if (depth < 16) await walk(rel, depth + 1); continue; }
      if (!e.isFile() || e.name.endsWith('.omni-tmp') || !inScope(rel, place, insensitive)) continue;
      const file = nodePath.join(dir, rel);
      const st = await fsp.stat(file);
      bytes += st.size;
      if (out.length >= MAX_FILES || bytes > MAX_BYTES) throw fail(TOO_BIG);
      out.push({ rel, size: st.size, mtimeMs: st.mtimeMs, sha: await sha1(file) });
    }
  }
  await walk('', 0);
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

const key = (f) => f.rel.toLowerCase();

// Empreinte d'un côté (« pc » ou « cloud ») : sert à savoir si une partie a changé depuis la dernière fois.
function printOf(sides, side) {
  const h = crypto.createHash('sha1');
  for (const s of sides) h.update(s.name + '\0' + s[side].map(f => key(f) + ':' + f.sha).sort().join('|') + '\n');
  return h.digest('hex');
}

function sameFiles(a, b) {
  if (a.length !== b.length) return false;
  const map = new Map(b.map(f => [key(f), f.sha]));
  return a.every(f => map.get(key(f)) === f.sha);
}

function summary(lists) {
  let files = 0, bytes = 0, latest = 0;
  for (const list of lists) for (const f of list) { files++; bytes += f.size; latest = Math.max(latest, f.mtimeMs); }
  return { files, bytes, latest: latest ? new Date(latest).toISOString() : '' };
}

function fingerprint(sides) {
  const h = crypto.createHash('sha1');
  for (const s of sides) h.update(s.name + '\0' + s.pc.map(f => key(f) + ':' + f.sha).join('|') + '\0' + s.cloud.map(f => key(f) + ':' + f.sha).join('|') + '\n');
  return h.digest('hex');
}

function stateOf(sides) {
  const pc = sides.reduce((n, s) => n + s.pc.length, 0);
  const cloud = sides.reduce((n, s) => n + s.cloud.length, 0);
  if (!pc && !cloud) return 'none';
  if (!cloud) return 'pc-only';
  if (!pc) return 'cloud-only';
  return sides.every(s => sameFiles(s.pc, s.cloud)) ? 'same' : 'differ';
}

async function copyOne(from, to, mtimeMs) {
  await fsp.mkdir(nodePath.dirname(to), { recursive: true });
  const tmp = to + '.omni-tmp';
  await fsp.copyFile(from, tmp);
  if (mtimeMs) await fsp.utimes(tmp, new Date(mtimeMs), new Date(mtimeMs));
  await fsp.rename(tmp, to);
}

// Copie de secours, vérifiée fichier par fichier.
async function backup(from, files, to) {
  await fsp.mkdir(to, { recursive: true });
  for (const f of files) {
    const dest = nodePath.join(to, f.rel);
    await copyOne(nodePath.join(from, f.rel), dest, f.mtimeMs);
    if (await sha1(dest) !== f.sha) throw fail('La copie de secours n\'a pas pu être vérifiée (disque plein ?). Rien n\'a été changé.');
  }
}

const KEPT_COPIES = 5;   // copies de secours gardées pour chaque jeu
const COPY_NAME = /^\d{4}-\d{2}-\d{2} \d{2}h\d{2}m\d{2}s$/;

// Après une nouvelle copie vérifiée : les plus anciennes copies du même jeu sont effacées. Seuls les dossiers faits par Omni (leur nom est une
// date, ils ne contiennent que « PC » et « En ligne ») sont concernés : un dossier renommé, ou avec autre chose dedans, n'est jamais touché.
async function prune(gameRoot, newest) {
  let entries;
  try { entries = await fsp.readdir(gameRoot, { withFileTypes: true }); } catch (e) { return; }
  const mine = [];
  for (const e of entries) {
    if (!e.isDirectory() || !COPY_NAME.test(e.name) || e.name === newest) continue;
    const inside = await fsp.readdir(nodePath.join(gameRoot, e.name), { withFileTypes: true }).catch(() => null);
    if (inside && inside.every(c => c.isDirectory() && (c.name === 'PC' || c.name === 'En ligne'))) mine.push(e.name);
  }
  mine.sort();
  for (const name of mine.slice(0, Math.max(0, mine.length - (KEPT_COPIES - 1)))) {
    await fsp.rm(nodePath.join(gameRoot, name), { recursive: true, force: true }).catch(() => { /* copie ouverte ailleurs : elle reste */ });
  }
}

// Met dans « dir » exactement les fichiers « wanted » (pris dans « from »), dans le périmètre des sauvegardes seulement.
async function mirror(from, wanted, dir, place, insensitive) {
  const now = await scan(dir, place, insensitive);
  const have = new Map(now.map(f => [key(f), f]));
  for (const f of wanted) {
    const cur = have.get(key(f));
    if (cur && cur.sha === f.sha) continue;
    let to = nodePath.join(dir, cur ? cur.rel : f.rel);
    if (!insensitive && !cur) to = await realCase(to);
    await copyOne(nodePath.join(from, f.rel), to, f.mtimeMs);
  }
  const keep = new Set(wanted.map(key));
  for (const f of now) if (!keep.has(key(f))) await fsp.unlink(nodePath.join(dir, f.rel));
}

// ---------- Dossiers ----------

const norm = (p) => nodePath.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
const within = (child, parent) => child === parent || child.startsWith(parent.endsWith(nodePath.sep) ? parent : parent + nodePath.sep);

// Refuse un dossier trop large : la racine, le dossier personnel, « Documents », « AppData »… ou un dossier qui les contient.
function assertSafeDir(dir, roots, place) {
  if (!dir || !nodePath.isAbsolute(dir)) throw fail(UNKNOWN_DIR);
  const d = norm(dir);
  if (!d || d === norm(nodePath.parse(nodePath.resolve(dir)).root)) throw fail(UNSAFE_DIR);
  for (const r of roots.filter(Boolean)) if (within(norm(r), d)) throw fail(UNSAFE_DIR);
  // Le dossier du jeu lui-même : seulement quand l'éditeur dit précisément quels fichiers sont des sauvegardes.
  if (place.installDir && within(norm(place.installDir), d) && (d !== norm(place.installDir) || !(place.include && place.include.length))) throw fail(UNSAFE_DIR);
}

// Retrouve les majuscules réelles (les jeux Windows les ignorent, pas Linux).
async function realCase(dir) {
  const parts = nodePath.resolve(dir).split(nodePath.sep);
  let out = parts[0] + nodePath.sep;
  for (let i = 1; i < parts.length; i++) {
    let names = [];
    try { names = await fsp.readdir(out); } catch (e) { return nodePath.join(out, ...parts.slice(i)); }
    const hit = names.includes(parts[i]) ? parts[i] : names.find(n => n.toLowerCase() === parts[i].toLowerCase());
    if (!hit) return nodePath.join(out, ...parts.slice(i));
    out = nodePath.join(out, hit);
  }
  return out;
}

// Les dossiers « Windows » du jeu : ceux du PC, ou ceux du faux Windows du jeu sous Linux.
async function windowsFolders(o, prefix) {
  if (o.platform === 'win32') {
    const env = o.env || process.env;
    const profile = env.USERPROFILE || o.home();
    const local = env.LOCALAPPDATA || nodePath.join(profile, 'AppData', 'Local');
    const roaming = env.APPDATA || nodePath.join(profile, 'AppData', 'Roaming');
    return { profile, local, roaming, localLow: nodePath.join(profile, 'AppData', 'LocalLow'), documents: o.documents() || nodePath.join(profile, 'Documents'), savedGames: nodePath.join(profile, 'Saved Games'), roots: [o.home()] };
  }
  const users = nodePath.join(prefix, 'drive_c', 'users');
  let names;
  try { names = await fsp.readdir(users); } catch (e) { throw fail(LAUNCH_FIRST); }
  const others = names.filter(n => n !== 'Public' && !n.startsWith('.'));
  const user = others.includes('steamuser') ? 'steamuser' : others[0];
  if (!user) throw fail(LAUNCH_FIRST);
  const profile = nodePath.join(users, user);
  const real = async (p) => { try { return await fsp.realpath(p); } catch (e) { return p; } };
  return {
    profile, local: nodePath.join(profile, 'AppData', 'Local'), roaming: nodePath.join(profile, 'AppData', 'Roaming'), localLow: nodePath.join(profile, 'AppData', 'LocalLow'),
    documents: await real(nodePath.join(profile, 'Documents')), savedGames: nodePath.join(profile, 'Saved Games'), roots: [o.home(), prefix, users]
  };
}

// « Documents\My Games » est partagé par beaucoup de jeux : jamais en entier.
const rootsOf = (w) => w.roots.concat([w.profile, nodePath.join(w.profile, 'AppData'), w.local, w.roaming, w.localLow, w.documents, nodePath.join(w.documents, 'My Games'), w.savedGames]);

// ---------- Epic (Legendary) ----------

const APP_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

function epicAdapter(o) {
  const value = (attrs, name) => String((attrs && attrs[name] && attrs[name].value) || '');
  const list = (s) => s.split(',').map(x => x.trim()).filter(Boolean);
  const toolError = (r) => !r || r.code !== 0 || /\b(ERROR|FATAL|CRITICAL):|is missing|may be incomplete|Traceback/.test(String(r.stderr || '') + String(r.stdout || ''));
  return {
    async places(g, src, w) {
      const app = src.legendaryApp;
      if (!APP_RE.test(String(app || ''))) throw fail('Omni ne gère pas les sauvegardes de ce jeu.');
      let attrs;
      try { attrs = JSON.parse(await fsp.readFile(nodePath.join(o.configDir, 'metadata', app + '.json'), 'utf8')).metadata.customAttributes; } catch (e) { throw fail('La fiche Epic de ce jeu est introuvable : clique sur « Synchroniser », puis réessaie.'); }
      const folder = value(attrs, 'CloudSaveFolder').replace(/\\/g, '/');
      if (!folder) throw noCloud('Ce jeu n\'a pas de sauvegarde en ligne chez Epic.');
      const vars = { '{appdata}': w.local, '{userdir}': w.documents, '{userprofile}': w.profile, '{usersavedgames}': w.savedGames, '{installdir}': src.installPath };
      if (/\{epicid\}/i.test(folder)) {
        let id = '';
        try { id = String(JSON.parse(await fsp.readFile(nodePath.join(o.configDir, 'user.json'), 'utf8')).account_id || ''); } catch (e) { id = ''; }
        if (!/^[A-Za-z0-9]{8,64}$/.test(id)) throw fail('Ta connexion à Epic a expiré : reconnecte-toi dans la page « Connexion ».');
        vars['{epicid}'] = id;
      }
      const parts = folder.split('/').filter(Boolean).map((p) => {
        const v = vars[p.toLowerCase()];
        if (v) return v;
        if (/[{}%]/.test(p)) throw fail(UNKNOWN_DIR);
        return p;
      });
      if (!parts.length || !nodePath.isAbsolute(parts[0])) throw fail(UNKNOWN_DIR);
      return [{ name: 'Partie', dir: nodePath.join(...parts), include: list(value(attrs, 'CloudIncludeList')), exclude: list(value(attrs, 'CloudExcludeList')), installDir: src.installPath, app }];
    },
    // Télécharge la sauvegarde en ligne dans « tmp » (dossier vide) : rien d'autre n'est touché.
    async fetch(src, place, tmp, timeout) {
      const r = await o.run([place.app, '--force-download', '--skip-upload', '--save-path', tmp], timeout || TOOL_TIMEOUT_MS);
      if (toolError(r)) throw cloudFailed(toolWhy(r));
      const got = /Got (\d+) remote save game/.exec(String(r.stderr || '') + String(r.stdout || ''));
      if (!got) throw cloudFailed('outil : réponse inattendue');
      return Number(got[1]) > 0;
    },
    async push(src, place) {
      const r = await o.run([place.app, '--force-upload', '--skip-download', '--save-path', place.dir], TOOL_TIMEOUT_MS);
      if (toolError(r) || !/Finished uploading savegame/.test(String(r.stderr || '') + String(r.stdout || ''))) throw fail('L\'envoi vers Epic n\'a pas abouti.');
    }
  };
}

// ---------- GOG (gogdl) ----------

const GOG_VARS = { INSTALL: 'install', SAVED_GAMES: 'savedGames', APPLICATION_DATA_LOCAL: 'local', APPLICATION_DATA_LOCAL_LOW: 'localLow', APPLICATION_DATA_ROAMING: 'roaming', DOCUMENTS: 'documents' };

function gogPath(location, w, installPath) {
  let p = String(location || '').replace(/\\/g, '/');
  p = p.replace(/<\?(\w+)\?>/g, (all, name) => {
    const k = GOG_VARS[name];
    if (!k) throw fail(UNKNOWN_DIR);
    return k === 'install' ? installPath : w[k];
  });
  p = p.replace(/%([A-Za-z]+)%/g, (all, name) => {
    const k = { localappdata: 'local', appdata: 'roaming', userprofile: 'profile' }[name.toLowerCase()];
    if (!k) throw fail(UNKNOWN_DIR);
    return w[k];
  });
  if (/[<>?%$]/.test(p) || !nodePath.isAbsolute(p)) throw fail(UNKNOWN_DIR);
  return nodePath.resolve(p);
}

const readJson = async (file) => JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));

// Une page de GOG (rien de secret n'est envoyé) : null si elle n'existe pas.
async function gogGet(o, url) {
  let res;
  try { res = await o.fetch(url, { signal: AbortSignal.timeout(20000) }); } catch (e) { throw cloudFailed('réseau'); }
  if (res.status === 404) return null;
  if (!res.ok) throw cloudFailed('HTTP ' + res.status);
  return res;
}

// Les réglages « sauvegarde en ligne » que GOG donne pour ce numéro : null s'il n'y en a pas.
async function gogCloud(o, clientId) {
  const res = await gogGet(o, GOG_CONFIG_URL + clientId + '?component_version=' + GOG_CONFIG_VERSION);
  if (!res) return null;
  let json;
  try { json = await res.json(); } catch (e) { throw cloudFailed('réponse illisible'); }
  const cloud = json && json.content && json.content.Windows && json.content.Windows.cloudStorage;
  return cloud && cloud.enabled ? cloud : null;
}

// Le numéro donné par la fiche du jeu chez GOG (c'est ainsi que gogdl le trouve pour les sauvegardes).
async function gogOnlineId(o, id) {
  const list = await gogGet(o, GOG_BUILDS_URL + id + '/os/windows/builds?generation=2');
  if (!list) return '';
  const items = (await list.json()).items || [];
  const build = items.find(b => b && !b.branch) || items[0];
  const link = String((build && build.link) || '');
  if (!/^https:\/\//.test(link)) return '';
  const meta = await gogGet(o, link);
  if (!meta) return '';
  return JSON.parse(zlib.inflateSync(Buffer.from(await meta.arrayBuffer()), { maxOutputLength: 64 * 1024 * 1024 }).toString('utf8')).clientId;
}

// 2.1.8 : le « numéro en ligne » (clientId) sert à demander à GOG où le jeu range ses parties. Omni ne le cherchait que dans le petit fichier
// goggame-<id>.info du dossier du jeu ; quand il n'y est pas, il concluait à tort « pas de sauvegarde en ligne ». Trois sources : la liste du
// jeu gardée par gogdl (comme Heroic et Faugus), ce petit fichier, puis GOG lui-même. Rend { clientId, cloud } ou null.
async function gogSaveSettings(o, id, installPath) {
  const sources = [
    { sure: true, get: async () => { const file = o.manifest ? o.manifest(id) : ''; const m = file ? await readJson(file) : null; return m && m.version === 2 ? m.clientId : ''; } },
    { get: async () => (await readJson(nodePath.join(installPath, 'goggame-' + id + '.info'))).clientId },
    { online: true, get: () => gogOnlineId(o, id) }
  ];
  const asked = new Set();
  let broken = null;
  for (const source of sources) {
    let clientId = '';
    try { clientId = String((await source.get()) || ''); } catch (e) { if (source.online) broken = e.shown ? e : cloudFailed('réponse illisible'); }
    if (!CLIENT_ID_RE.test(clientId)) continue;
    if (!asked.has(clientId)) {
      asked.add(clientId);
      const cloud = await gogCloud(o, clientId);
      if (cloud) return { clientId, cloud };
    }
    if (source.sure) break;   // la liste écrite par gogdl à l'installation : inutile de chercher ailleurs
  }
  if (broken) throw broken;
  return null;
}

function gogAdapter(o) {
  const toolError = (r) => !r || r.code !== 0 || /Downloading file failed|error uploading a file|Traceback/i.test(String(r.stderr || '') + String(r.stdout || ''));
  const args = (dir, src, place, action) => [dir, String(src.externalId), '--platform', 'windows', '--ts', '0', '--name', place.gogName, action];
  return {
    async places(g, src, w) {
      const id = String(src.externalId || '');
      if (!/^\d{1,20}$/.test(id) || !src.installPath) throw fail('Omni ne gère pas les sauvegardes de ce jeu.');
      if (src.os === 'linux') throw noCloud('La version Linux de ce jeu n\'a pas de sauvegarde en ligne chez GOG.');
      const settings = await gogSaveSettings(o, id, src.installPath);
      if (!settings) throw noCloud('Ce jeu n\'a pas de sauvegarde en ligne chez GOG.');
      const { clientId, cloud } = settings;
      const locations = Array.isArray(cloud.locations) && cloud.locations.length
        ? cloud.locations : [{ name: '__default', location: '%LOCALAPPDATA%/GOG.com/Galaxy/Applications/' + clientId + '/Storage/Shared/Files' }];
      if (locations.length > 6) throw fail(UNKNOWN_DIR);
      return locations.map((l, i) => {
        const name = String((l && l.name) || '__default');
        if (!/^[A-Za-z0-9_][A-Za-z0-9 ._-]{0,60}$/.test(name)) throw fail(UNKNOWN_DIR);
        return { name: locations.length > 1 ? 'Partie ' + (i + 1) : 'Partie', gogName: name, dir: gogPath(l.location, w, src.installPath), include: [], exclude: [], installDir: src.installPath };
      });
    },
    async fetch(src, place, tmp, timeout) {
      const r = await o.run(args(tmp, src, place, '--skip-upload'), timeout || TOOL_TIMEOUT_MS);
      if (toolError(r)) throw cloudFailed(toolWhy(r));
    },
    async push(src, place) {
      const r = await o.run(args(place.dir, src, place, '--force-upload'), TOOL_TIMEOUT_MS);
      if (toolError(r)) throw fail('L\'envoi vers GOG n\'a pas abouti.');
    }
  };
}

// ---------- Chef d'orchestre ----------

const cleanName = (s) => String(s || 'Jeu').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || 'Jeu';
const stamp = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + 'h' + p(d.getMinutes()) + 'm' + p(d.getSeconds()) + 's'; };

class CloudSaves {
  // o : { platform, env, home(), documents(), backupRoot(), tmpRoot, now(), log(m), fetch, prefix(src, game), epic: { configDir, run(args, timeout) }, gog: { run(args, timeout) } }
  constructor(o) {
    this.o = o;
    this.busy = '';
    this.adapters = { Epic: o.epic ? epicAdapter(o.epic) : null, GOG: o.gog ? gogAdapter(Object.assign({ fetch: o.fetch }, o.gog)) : null };
  }

  log(m) { if (this.o.log) this.o.log(m); }
  now() { return this.o.now ? this.o.now() : Date.now(); }
  get insensitive() { return this.o.platform === 'win32'; }

  async _run(id, fn) {
    if (this.busy) return { ok: false, message: 'Une autre sauvegarde est en cours de lecture : attends la fin.' };
    this.busy = id;
    let tmp = '';
    try {
      await fsp.mkdir(this.o.tmpRoot, { recursive: true });
      tmp = await fsp.mkdtemp(nodePath.join(this.o.tmpRoot, 'omni-cloud-'));
      return await fn(tmp);
    } catch (e) {
      if (!e.shown) this.log('Sauvegardes en ligne : erreur (' + (e && e.code ? e.code : e && e.name ? e.name : 'inconnue') + ').');
      const why = e.why || (e.shown ? '' : String(e.code || e.name || 'erreur'));
      return Object.assign({ ok: false, message: e.shown ? e.message : 'Les sauvegardes n\'ont pas pu être traitées. Rien n\'a été supprimé sans copie de secours.' }, why ? { why } : {});
    } finally {
      this.busy = '';
      if (tmp) await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});   // seulement le dossier temporaire créé ci-dessus
    }
  }

  async _read(game, src, tmp) {
    const adapter = this.adapters[src.launcher];
    if (!adapter) throw fail('Omni ne gère pas les sauvegardes de ce jeu.');
    const w = await windowsFolders(this.o, this.o.platform === 'win32' ? '' : this.o.prefix(src, game));
    const places = await adapter.places(game, src, w);
    const sides = [];
    for (let i = 0; i < places.length; i++) {
      const place = places[i];
      if (this.o.platform !== 'win32') place.dir = await realCase(place.dir);
      assertSafeDir(place.dir, rootsOf(w).concat(this.o.backupRoot()), place);
      const cloudDir = nodePath.join(tmp, 'en-ligne-' + i);
      await fsp.mkdir(cloudDir, { recursive: true });
      const has = await adapter.fetch(src, place, cloudDir);
      const cloud = await scan(cloudDir, place, this.insensitive);
      if (has === true && !cloud.length) throw fail(CLOUD_FAILED);   // Epic annonce une sauvegarde mais rien n'est arrivé
      sides.push({ name: place.name, place, cloudDir, cloud, pc: await scan(place.dir, place, this.insensitive) });
    }
    return { adapter, sides };
  }

  _answer(sides) {
    return { ok: true, state: stateOf(sides), pc: summary(sides.map(s => s.pc)), cloud: summary(sides.map(s => s.cloud)), token: fingerprint(sides) };
  }

  // Copie de secours des deux côtés, avant de toucher à quoi que ce soit.
  async _keepBoth(game, src, sides) {
    const gameRoot = nodePath.join(this.o.backupRoot(), cleanName(game.title) + ' (' + src.launcher + ')');
    const when = stamp(this.now());
    const gameDir = nodePath.join(gameRoot, when);
    const pcBackup = (i) => nodePath.join(gameDir, 'PC', sides[i].name);
    for (let i = 0; i < sides.length; i++) {
      await backup(sides[i].place.dir, sides[i].pc, pcBackup(i));
      await backup(sides[i].cloudDir, sides[i].cloud, nodePath.join(gameDir, 'En ligne', sides[i].name));
    }
    await prune(gameRoot, when);
    // Chaque phrase reste entière (pour la traduction) : elles sont affichées l'une sous l'autre.
    return { pcBackup, kept: 'Les deux versions d\'avant sont gardées dans Documents › Omni › Sauvegardes en ligne.' };
  }

  // Met la version en ligne dans les dossiers du jeu ; en cas d'échec, remet ce qui y était.
  async _bringBack(game, src, sides, { pcBackup, kept }) {
    const done = [];
    try {
      for (let i = 0; i < sides.length; i++) {
        const s = sides[i];
        if (!s.cloud.length) continue;   // rien en ligne pour ce dossier : on laisse celui du PC
        done.push(i);
        await mirror(s.cloudDir, s.cloud, s.place.dir, s.place, this.insensitive);
        if (!sameFiles(await scan(s.place.dir, s.place, this.insensitive), s.cloud)) throw new Error('verif');
      }
    } catch (e) {
      try { for (const i of done) await mirror(pcBackup(i), sides[i].pc, sides[i].place.dir, sides[i].place, this.insensitive); } catch (e2) {
        this.log('Sauvegardes en ligne : récupération interrompue pour « ' + game.title + ' » ; la partie d\'avant est dans la copie de secours.');
        return { ok: false, message: 'La récupération a échoué et la partie d\'avant n\'a pas pu être remise toute seule.', notes: [kept], backup: true };
      }
      return { ok: false, message: 'La récupération a échoué : la partie de ce PC a été remise comme avant.', backup: true };
    }
    this.log('Sauvegardes en ligne : « ' + game.title + ' » (' + src.launcher + ') : version en ligne récupérée sur ce PC (copies de secours gardées).');
    return { ok: true, message: 'La sauvegarde en ligne est maintenant sur ce PC.', notes: [kept], backup: true };
  }

  // La version en ligne d'abord (avec des dossiers provisoires), puis les vrais dossiers du jeu. « ready » prépare le faux Windows du jeu
  // (Linux), et seulement s'il y a quelque chose en ligne. Rend { unsupported } ou { online: false, sides } ou { online: true, adapter, sides }.
  async _onlineFirst(game, src, tmp, ready, timeout) {
    const adapter = this.adapters[src.launcher];
    if (!adapter) return { unsupported: true };
    let places;
    try { places = await adapter.places(game, src, fakeFolders(nodePath.join(tmp, 'vide'))); } catch (e) { if (e.none) return { unsupported: true, why: e.message }; throw e; }
    const online = [];
    for (let i = 0; i < places.length; i++) {
      const dir = nodePath.join(tmp, 'en-ligne-' + i);
      await fsp.mkdir(dir, { recursive: true });
      const has = await adapter.fetch(src, places[i], dir, timeout);
      const files = await scan(dir, places[i], this.insensitive);
      if (has === true && !files.length) throw fail(CLOUD_FAILED);
      online.push({ name: places[i].name, dir, cloud: files });
    }
    if (!online.some(s => s.cloud.length)) return { online: false, sides: online };
    if (ready && !(await ready())) throw fail('Le jeu n\'a pas pu être préparé pour recevoir sa sauvegarde.');
    const w = await windowsFolders(this.o, this.o.platform === 'win32' ? '' : this.o.prefix(src, game));
    const real = await adapter.places(game, src, w);
    if (real.length !== online.length) throw fail(CLOUD_FAILED);
    const sides = [];
    for (let i = 0; i < real.length; i++) {
      const place = real[i];
      if (this.o.platform !== 'win32') place.dir = await realCase(place.dir);
      assertSafeDir(place.dir, rootsOf(w).concat(this.o.backupRoot()), place);
      sides.push({ name: place.name, place, cloudDir: online[i].dir, cloud: online[i].cloud, pc: await scan(place.dir, place, this.insensitive) });
    }
    return { online: true, adapter, sides };
  }

  // 2.1.6 (demandé) : juste après un téléchargement, la sauvegarde en ligne est récupérée toute seule, seulement s'il n'y a AUCUNE partie
  // sur cet ordinateur (rien ne peut être écrasé). state : 'unsupported' (pas de sauvegarde en ligne pour ce jeu), 'none' (rien en ligne),
  // 'kept' (une partie différente est déjà là), 'same', 'restored', 'failed'. « print » : l'empreinte de la partie, quand les deux sont identiques.
  async restore(game, src, ready) {
    const r = await this._run(game.id, async (tmp) => {
      const got = await this._onlineFirst(game, src, tmp, ready);
      if (got.unsupported) return Object.assign({ ok: true, state: 'unsupported' }, got.why ? { why: got.why } : {});
      if (!got.online) return { ok: true, state: 'none' };
      const { sides } = got;
      const state = stateOf(sides);
      if (state !== 'cloud-only') return state === 'same' ? { ok: true, state: 'same', print: printOf(sides, 'pc') } : { ok: true, state: 'kept' };
      const done = await this._bringBack(game, src, sides, await this._keepBoth(game, src, sides));
      return Object.assign(done, done.ok ? { state: 'restored', print: printOf(sides, 'cloud') } : { state: 'failed' });
    });
    return r.state && r.ok !== false ? r : Object.assign({}, r, { state: 'failed' });
  }

  // 2.1.7 (demandé) : juste avant « Jouer ». Récupère toute seule la partie en ligne quand il n'y en a aucune sur l'ordinateur ; sinon ne
  // modifie rien. state : 'unsupported', 'none' (rien en ligne), 'same', 'differ', 'pc-only', 'restored', 'failed' (rien n'a pu être lu ou
  // récupéré). Les empreintes « pcPrint » et « cloudPrint » servent à savoir, à la fermeture, si quelqu'un d'autre a joué entre-temps.
  async beforeLaunch(game, src, ready) {
    const r = await this._run(game.id, async (tmp) => {
      const got = await this._onlineFirst(game, src, tmp, ready, LAUNCH_TIMEOUT_MS);
      if (got.unsupported) return Object.assign({ ok: true, state: 'unsupported' }, got.why ? { why: got.why } : {});
      if (!got.online) return { ok: true, state: 'none', cloudPrint: printOf(got.sides.map(s => ({ name: s.name, cloud: [] })), 'cloud') };
      const { sides } = got;
      const seen = Object.assign(this._answer(sides), { pcPrint: printOf(sides, 'pc'), cloudPrint: printOf(sides, 'cloud') });
      if (seen.state !== 'cloud-only') return seen;
      const done = await this._bringBack(game, src, sides, await this._keepBoth(game, src, sides));
      return done.ok ? Object.assign(seen, { state: 'restored', pcPrint: seen.cloudPrint }) : { ok: false, state: 'failed', message: done.message };
    });
    return r.ok ? r : Object.assign({}, r, { state: 'failed' });
  }

  // 2.1.7 (demandé) : à la fermeture du jeu, la partie de ce PC est envoyée en ligne. « seen » : l'empreinte de la version en ligne telle
  // qu'elle était au lancement ; si elle a changé (un autre appareil), rien n'est envoyé. state : 'sent', 'same', 'nothing' (aucune partie
  // sur ce PC), 'unknown' (la version en ligne du lancement n'est pas connue), 'changed', 'unsupported', 'failed'.
  async send(game, src, seen) {
    const r = await this._run(game.id, async (tmp) => {
      let read;
      try { read = await this._read(game, src, tmp); } catch (e) { if (e.none) return { ok: true, state: 'unsupported' }; throw e; }
      const { adapter, sides } = read;
      const state = stateOf(sides);
      if (state === 'same') return { ok: true, state: 'same', print: printOf(sides, 'pc') };
      if (!sides.some(s => s.pc.length && !sameFiles(s.pc, s.cloud))) return { ok: true, state: 'nothing' };
      if (!seen) return { ok: true, state: 'unknown' };
      if (printOf(sides, 'cloud') !== seen) return { ok: true, state: 'changed' };
      await this._keepBoth(game, src, sides);
      await this._push(src, adapter, sides, tmp);
      this.log('Sauvegardes en ligne : « ' + game.title + ' » (' + src.launcher + ') : partie envoyée après le jeu (copies de secours gardées).');
      return { ok: true, state: 'sent', print: printOf(sides, 'pc') };
    });
    return r.ok ? r : Object.assign({}, r, { state: 'failed' });
  }

  // Envoie la partie de ce PC puis la relit en ligne pour vérifier.
  async _push(src, adapter, sides, tmp) {
    for (let i = 0; i < sides.length; i++) {
      const s = sides[i];
      if (!s.pc.length) continue;   // rien sur ce PC pour ce dossier : on ne touche pas à celui en ligne
      await adapter.push(src, s.place);
      const again = nodePath.join(tmp, 'verif-' + i);
      await fsp.mkdir(again, { recursive: true });
      await adapter.fetch(src, s.place, again);
      if (!sameFiles(await scan(again, s.place, this.insensitive), s.pc)) throw fail('L\'envoi n\'a pas pu être vérifié : la version en ligne n\'est pas identique à celle du PC.');
    }
  }

  // Compare sans rien modifier.
  async check(game, src) {
    return this._run(game.id, async (tmp) => this._answer((await this._read(game, src, tmp)).sides));
  }

  // choice : « pc » (envoyer celle du PC) ou « cloud » (récupérer celle en ligne) ; token : ce qui a été montré.
  async apply(game, src, choice, token) {
    if (choice !== 'pc' && choice !== 'cloud') return { ok: false, message: 'Choix inconnu.' };
    return this._run(game.id, async (tmp) => {
      const { adapter, sides } = await this._read(game, src, tmp);
      const seen = this._answer(sides);
      if (seen.token !== token) return Object.assign(seen, { ok: false, changed: true, message: 'Les sauvegardes ont changé depuis l\'affichage : regarde à nouveau avant de choisir.' });
      if (choice === 'pc' && !sides.some(s => s.pc.length)) return { ok: false, message: 'Il n\'y a pas de sauvegarde sur ce PC.' };
      if (choice === 'cloud' && !sides.some(s => s.cloud.length)) return { ok: false, message: 'Il n\'y a pas de sauvegarde en ligne.' };

      const copies = await this._keepBoth(game, src, sides);
      const { kept } = copies;
      if (choice === 'cloud') {
        const done = await this._bringBack(game, src, sides, copies);
        return done.ok ? Object.assign(done, { print: printOf(sides, 'cloud') }) : done;
      }

      try {
        await this._push(src, adapter, sides, tmp);
      } catch (e) {
        if (!e.shown) throw e;
        return { ok: false, message: e.message, notes: ['La partie de ce PC n\'a pas été touchée.', kept], backup: true };
      }
      this.log('Sauvegardes en ligne : « ' + game.title + ' » (' + src.launcher + ') : version du PC envoyée (copies de secours gardées).');
      return { ok: true, message: 'La sauvegarde de ce PC est maintenant en ligne.', notes: [kept], backup: true, print: printOf(sides, 'pc') };
    });
  }
}

module.exports = { CloudSaves, BACKUP_DIR, matches, scan, stateOf, assertSafeDir, gogPath, windowsFolders };
