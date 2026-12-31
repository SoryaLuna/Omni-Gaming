'use strict';
// Lecture LOCALE de Steam (aucun réseau, aucun mot de passe, lecture seule) : de quoi compléter la bibliothèque quand les serveurs de Steam
// ne répondent pas ou que tu n'es pas connecté :
//  - « localconfig.vdf » (dossier userdata) : pour chaque jeu déjà lancé sur ce PC, la dernière partie et le temps de jeu ;
//  - « loginusers.vdf » : le compte Steam utilisé sur ce PC (pour reconnaître les jeux « Steam Famille », empruntés à un autre compte) ;
//  - « appinfo.vdf » (fichier binaire du cache de Steam) : nom, date de sortie, développeur, éditeur, manette, genres des jeux connus de Steam.
// Le format d'appinfo.vdf n'est pas documenté officiellement : il est lu avec prudence (toute anomalie ignore simplement cette source).
const path = require('path');
const fsp = require('fs/promises');
const { parseVdf } = require('./vdf');

// Navigation insensible à la casse dans un objet VDF (Steam n'est pas constant : « Software » / « software »…).
function ci(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  if (key in obj) return obj[key];
  const k = Object.keys(obj).find(x => x.toLowerCase() === String(key).toLowerCase());
  return k === undefined ? undefined : obj[k];
}
function dig(obj, keys) { let cur = obj; for (const k of keys) { cur = ci(cur, k); if (cur === undefined) return undefined; } return cur; }

const iso = sec => { const n = Number(sec); return Number.isFinite(n) && n > 86400 ? new Date(n * 1000).toISOString() : ''; };

// localconfig.vdf → { [appid]: { lastPlayed: ISO | '', hours: nombre } }
function parseLocalConfig(text) {
  const root = parseVdf(text);
  const apps = dig(root, ['UserLocalConfigStore', 'Software', 'Valve', 'Steam', 'apps']) || dig(root, ['UserLocalConfigStore', 'Software', 'Valve', 'Steam', 'Apps']);
  const out = {};
  if (!apps || typeof apps !== 'object') return out;
  for (const [id, v] of Object.entries(apps)) {
    if (!/^\d+$/.test(id) || !v || typeof v !== 'object') continue;
    const lastPlayed = iso(ci(v, 'LastPlayed'));
    const minutes = Number(ci(v, 'Playtime'));
    const hours = Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes / 60 * 10) / 10 : 0;
    if (lastPlayed || hours) out[id] = { lastPlayed, hours };
  }
  return out;
}

// loginusers.vdf → { users: [{ steamId, account, persona, mostRecent }], mostRecent: steamId | '' }
function parseLoginUsers(text) {
  const root = parseVdf(text);
  const users = ci(root, 'users') || {};
  const list = [];
  for (const [id, v] of Object.entries(users)) {
    if (!/^\d{17}$/.test(id) || !v || typeof v !== 'object') continue;
    list.push({ steamId: id, account: String(ci(v, 'AccountName') || ''), persona: String(ci(v, 'PersonaName') || ''), mostRecent: String(ci(v, 'MostRecent')) === '1', at: Number(ci(v, 'Timestamp')) || 0 });
  }
  list.sort((a, b) => (b.mostRecent - a.mostRecent) || (b.at - a.at));
  return { users: list, mostRecent: list.length ? list[0].steamId : '' };
}

// Identifiant de compte (« 3 chiffres ») : SteamID64 − 76561197960265728.
const accountId = steamId64 => { try { return String(BigInt(steamId64) - 76561197960265728n); } catch (e) { return ''; } };

// Lit les statistiques locales du compte indiqué (ou du dernier compte connecté). Renvoie { stats, steamId, file } ; stats vide si rien de lisible.
async function readLocalStats(steamDir, opts) {
  const o = opts || {};
  const fs = o.fs || fsp;
  const res = { stats: {}, steamId: '', file: '', users: [] };
  if (!steamDir) return res;
  let users = { users: [], mostRecent: '' };
  try { users = parseLoginUsers(await fs.readFile(path.join(steamDir, 'config', 'loginusers.vdf'), 'utf8')); } catch (e) { /* pas de fichier : tant pis */ }
  res.users = users.users;   // les comptes connus de ce Steam (leurs pseudos servent à dire à qui appartient un jeu partagé)
  const wanted = o.steamId || users.mostRecent;
  res.steamId = wanted || '';
  const base = path.join(steamDir, 'userdata');
  let dirs = [];
  try { dirs = (await fs.readdir(base)).filter(d => /^\d+$/.test(d)); } catch (e) { return res; }
  const pick = wanted ? dirs.filter(d => d === accountId(wanted)) : [];
  const order = pick.length ? pick : (wanted ? [] : dirs);   // un compte précis demandé mais absent : rien (on ne mélange pas les comptes)
  for (const d of order) {
    const file = path.join(base, d, 'config', 'localconfig.vdf');
    try {
      const stats = parseLocalConfig(await fs.readFile(file, 'utf8'));
      if (Object.keys(stats).length) { res.stats = stats; res.file = file; if (!res.steamId) res.steamId = String(BigInt(d) + 76561197960265728n); break; }
    } catch (e) { /* fichier absent ou illisible : on essaie le suivant */ }
  }
  return res;
}

// ---------- appinfo.vdf (binaire) ----------
// En-tête : 4 octets de version (0x07564426 + 0x01 par version : 27, 28, 29), 4 octets « univers », [v29 : 8 octets = adresse de la table des chaînes],
// puis une suite d'entrées : appid (4), taille (4), puis `taille` octets : état (4), mise à jour (4), jeton (8), empreinte (20), numéro de
// changement (4), [v28+ : empreinte binaire (20)], puis les données binaires (clé/valeur). appid = 0 : fin.
// Types de valeur : 0 = sous-arbre, 1 = texte, 2 = entier 32 bits, 3 = flottant, 4/6 = entier, 5 = texte large, 7 = entier 64 bits, 10 = entier 64 bits signé, 8 = fin de sous-arbre.
const MAGIC = 0x07564400;

function readCString(buf, pos) {
  let end = pos;
  while (end < buf.length && buf[end] !== 0) end++;
  if (end >= buf.length) throw new Error('texte non terminé');
  return { s: buf.toString('utf8', pos, end), next: end + 1 };
}

function readKV(buf, start, end, strings) {
  let pos = start;
  const parseObject = () => {
    const obj = {};
    for (;;) {
      if (pos >= end) throw new Error('données tronquées');
      const type = buf[pos++];
      if (type === 8) return obj;
      let key;
      if (strings) {
        if (pos + 4 > end) throw new Error('clé tronquée');
        const idx = buf.readUInt32LE(pos); pos += 4;
        if (idx >= strings.length) throw new Error('clé inconnue');
        key = strings[idx];
      } else { const r = readCString(buf, pos); key = r.s; pos = r.next; }
      if (type === 0) obj[key] = parseObject();
      else if (type === 1) { const r = readCString(buf, pos); obj[key] = r.s; pos = r.next; }
      else if (type === 2 || type === 4 || type === 6) { obj[key] = buf.readInt32LE(pos); pos += 4; }
      else if (type === 3) { obj[key] = buf.readFloatLE(pos); pos += 4; }
      else if (type === 7) { obj[key] = Number(buf.readBigUInt64LE(pos)); pos += 8; }
      else if (type === 10) { obj[key] = Number(buf.readBigInt64LE(pos)); pos += 8; }
      else if (type === 5) { let e = pos; while (e + 1 < end && !(buf[e] === 0 && buf[e + 1] === 0)) e += 2; obj[key] = buf.toString('utf16le', pos, e); pos = e + 2; }
      else throw new Error('type inconnu ' + type);
    }
  };
  // L'arbre commence par un sous-arbre « appinfo » (ou « common »… selon la version).
  const t = buf[pos++];
  if (t !== 0) throw new Error('arbre attendu');
  if (strings) pos += 4; else pos = readCString(buf, pos).next;
  return parseObject();
}

// wanted : Set d'identifiants à lire (les autres sont sautés sans être décodés). Renvoie { [appid]: { name, ... } } pour ceux qui sont lisibles.
function parseAppInfo(buf, wanted) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) throw new Error('fichier trop court');
  const magic = buf.readUInt32LE(0);
  const version = magic & 0xff;
  if ((magic & 0xffffff00) !== MAGIC || version < 0x27 || version > 0x29) throw new Error('version d\'appinfo non reconnue');
  let pos = 8;
  let strings = null;
  if (version >= 0x29) {
    const off = Number(buf.readBigInt64LE(8));
    pos = 16;
    if (off <= 16 || off + 4 > buf.length) throw new Error('table des chaînes introuvable');
    const count = buf.readUInt32LE(off);
    strings = [];
    let p = off + 4;
    for (let i = 0; i < count; i++) { const r = readCString(buf, p); strings.push(r.s); p = r.next; }
  }
  const head = version >= 0x28 ? 4 + 4 + 8 + 20 + 4 + 20 : 4 + 4 + 8 + 20 + 4;
  const out = {};
  const limit = strings ? Number(buf.readBigInt64LE(8)) : buf.length;
  while (pos + 8 <= limit) {
    const appid = buf.readUInt32LE(pos);
    if (appid === 0) break;
    const size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (size < head || body + size > buf.length) throw new Error('entrée tronquée');
    if (!wanted || wanted.has(String(appid))) {
      try { out[appid] = summarizeApp(readKV(buf, body + head, body + size, strings)); } catch (e) { /* cette entrée est illisible : on la saute */ }
    }
    pos = body + size;
  }
  return out;
}

// Ce qui nous intéresse d'une fiche d'application.
function summarizeApp(kv) {
  const common = (kv && (kv.common || (kv.appinfo && kv.appinfo.common))) || kv.common || kv || {};
  const o = {};
  if (typeof common.name === 'string' && common.name) o.name = common.name;
  if (typeof common.type === 'string') o.type = common.type.toLowerCase();
  const rel = Number(common.steam_release_date || common.original_release_date);
  if (Number.isFinite(rel) && rel > 86400) o.releaseDate = new Date(rel * 1000).toISOString().slice(0, 10);
  if (typeof common.controller_support === 'string') o.controller = common.controller_support.toLowerCase();   // « full », « partial »
  const assoc = common.associations;
  if (assoc && typeof assoc === 'object') {
    const dev = [], pub = [];
    for (const v of Object.values(assoc)) {
      if (!v || typeof v !== 'object' || !v.name) continue;
      if (v.type === 'developer' && !dev.includes(v.name)) dev.push(v.name);
      else if (v.type === 'publisher' && !pub.includes(v.name)) pub.push(v.name);
    }
    if (dev.length) o.developers = dev;
    if (pub.length) o.publishers = pub;
  }
  if (common.category && typeof common.category === 'object') {
    const cats = Object.keys(common.category).filter(k => /^category_\d+$/.test(k) && Number(common.category[k]) === 1).map(k => Number(k.split('_')[1]));
    if (cats.length) o.categoryIds = cats;
  }
  return o;
}

async function readAppInfo(steamDir, wanted, opts) {
  const o = opts || {};
  const fs = o.fs || fsp;
  if (!steamDir) return {};
  const file = path.join(steamDir, 'appcache', 'appinfo.vdf');
  const st = await fs.stat(file);
  if (st.size > 600 * 1024 * 1024) throw new Error('appinfo.vdf trop gros (' + Math.round(st.size / 1048576) + ' Mo) : ignoré');
  return parseAppInfo(await fs.readFile(file), wanted);
}

module.exports = { ci, dig, parseLocalConfig, parseLoginUsers, accountId, readLocalStats, parseAppInfo, readAppInfo, summarizeApp };
