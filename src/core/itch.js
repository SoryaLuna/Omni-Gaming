'use strict';
// itch.io (1.0) : bibliothèque lue avec la CLÉ API personnelle du compte (méthode officielle : https://itch.io/docs/api/serverside), jeux installés par
// l'application itch (un « reçu » dans le dossier de chaque jeu). Le mot de passe n'est jamais vu : il n'y a que la clé, créée par la personne dans les
// réglages de son compte itch.io (« Clés d'API »), et elle n'apparaît ni dans une adresse ni dans le journal (en-tête « Authorization » seulement).
// Non vérifié sur un vrai compte ni avec la vraie application itch : voir les notes de version.
const path = require('path');
const zlib = require('zlib');
const { acquiredFrom } = require('./acquired');

const API = 'https://api.itch.io';
const KEY_RE = /^[A-Za-z0-9_-]{20,80}$/;
const PER_PAGE = 100;
const MAX_PAGES = 80;   // 8 000 jeux : largement assez, et une garantie contre une réponse qui ne se termine jamais
const GAME_ID_RE = /^\d{1,12}$/;

// Clé collée par la personne : on retire les espaces et les guillemets autour ; une adresse ou une phrase entière n'est pas une clé.
function cleanKey(text) {
  const k = String(text == null ? '' : text).trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  return KEY_RE.test(k) ? k : '';
}

function httpsUrl(u) {
  try { const x = new URL(String(u || '')); return x.protocol === 'https:' ? x.toString() : ''; } catch (e) { return ''; }
}
// Une page de jeu itch.io : https://<auteur>.itch.io/<jeu>
function isItchPage(u) {
  try { const x = new URL(String(u || '')); return x.protocol === 'https:' && (x.hostname === 'itch.io' || /^[a-z0-9-]{1,63}\.itch\.io$/.test(x.hostname)); } catch (e) { return false; }
}

// Lien qui ouvre la page du jeu dans l'application itch (bouton « Lancer » / « Installer » dedans).
function gameUri(id) { return GAME_ID_RE.test(String(id)) ? 'itch://games/' + id : ''; }

function failure(code, message) { const e = new Error(message); e.code = code; return e; }

async function call(path_, { apiKey, fetchImpl, query }) {
  const url = API + path_ + (query ? '?' + new URLSearchParams(query).toString() : '');
  const res = await fetchImpl(url, { headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' } });
  if (res.status === 401 || res.status === 403) throw failure('login', 'itch.io refuse ta clé API : crée-en une nouvelle dans les réglages de ton compte itch.io (Clés d\'API) et colle-la dans la page « Connexion ».');
  if (res.status === 429) throw failure('rate', 'itch.io demande d\'attendre un peu avant de relire la bibliothèque.');
  if (!res.ok) throw failure('http', 'itch.io a répondu par une erreur (HTTP ' + res.status + ').');
  let body;
  try { body = await res.json(); } catch (e) { throw failure('json', 'itch.io a répondu par autre chose que des données.'); }
  if (body && Array.isArray(body.errors) && body.errors.length) throw failure(/invalid key|credentials|forbidden/i.test(String(body.errors[0])) ? 'login' : 'http', 'itch.io : ' + String(body.errors[0]).slice(0, 120));
  return body || {};
}

// Les jeux possédés (clés de téléchargement : achats, jeux gratuits « réclamés », dons) : pages de 100 jusqu'à une page vide.
async function fetchOwned({ apiKey, fetchImpl, sleep, log }) {
  if (!cleanKey(apiKey)) throw failure('login', 'Clé API itch.io absente ou mal copiée.');
  const wait = typeof sleep === 'function' ? sleep : (ms => new Promise(r => setTimeout(r, ms)));
  const games = new Map();
  let pages = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    let body;
    try {
      body = await call('/profile/owned-keys', { apiKey, fetchImpl, query: { page: String(page), per_page: String(PER_PAGE) } });
    } catch (e) {
      if (e.code === 'rate' && page > 1) { if (log) log('itch.io : trop de demandes, lecture arrêtée à la page ' + (page - 1) + '.'); break; }
      throw e;
    }
    const keys = Array.isArray(body.owned_keys) ? body.owned_keys : [];
    if (!keys.length) break;
    pages++;
    for (const k of keys) {
      const g = k && k.game;
      const id = String((g && g.id) || (k && k.game_id) || '');
      if (!GAME_ID_RE.test(id) || !g || typeof g.title !== 'string' || !g.title.trim()) continue;
      const prev = games.get(id);
      const acquired = acquiredFrom({ acquiredAt: k.created_at });   // « AAAA-MM-JJ » ou rien (date de la clé : achat, réclamation, don)
      const entry = {
        id, title: g.title.trim().slice(0, 200), url: isItchPage(g.url) ? String(g.url) : '', cover: httpsUrl(g.cover_url),
        kind: String(g.classification || g.type || '').slice(0, 30),
        acquiredAt: acquired || undefined
      };
      // Plusieurs clés pour un même jeu : une seule fiche, la plus ancienne date d'ajout, et ce qui manque est complété par l'autre clé.
      if (!prev) { games.set(id, entry); continue; }
      for (const f of ['url', 'cover', 'kind']) if (!prev[f] && entry[f]) prev[f] = entry[f];
      if (entry.acquiredAt && (!prev.acquiredAt || entry.acquiredAt < prev.acquiredAt)) prev.acquiredAt = entry.acquiredAt;
    }
    if (page < MAX_PAGES) await wait(120);
  }
  return { games: Array.from(games.values()), pages };
}

// « Qui est connecté ? » : le nom du compte, sans rien d'autre ; renvoie '' si la clé n'a pas le droit de le lire (la clé reste bonne).
async function fetchAccount({ apiKey, fetchImpl }) {
  const b = await call('/profile', { apiKey, fetchImpl });
  const u = b && b.user;
  return u ? String(u.display_name || u.username || '').slice(0, 60) : '';
}

// Vérifie une clé : une page de 1 jeu suffit (refusée → erreur « login »).
async function checkKey({ apiKey, fetchImpl }) {
  const k = cleanKey(apiKey);
  if (!k) throw failure('login', 'Cette clé API n\'a pas la bonne forme : colle-la telle que itch.io l\'affiche (lettres, chiffres, « - » et « _ », sans espace).');
  await call('/profile/owned-keys', { apiKey: k, fetchImpl, query: { page: '1', per_page: '1' } });
  let account = '';
  try { account = await fetchAccount({ apiKey: k, fetchImpl }); } catch (e) { /* la clé est bonne même si le nom n'est pas lisible */ }
  return { key: k, account };
}

// ---------- Jeux installés par l'application itch ----------

// Dossiers « apps » de l'application itch (installation par défaut). Les autres emplacements d'installation choisis dans itch sont dans sa base :
// non lus ici (voir les notes de version).
function appDirs({ platform, env, home }) {
  const e = env || {};
  if (platform === 'win32') return e.APPDATA ? [path.win32.join(e.APPDATA, 'itch', 'apps')] : [];
  if (platform === 'linux') {
    const base = e.XDG_CONFIG_HOME || (home ? path.posix.join(home, '.config') : '');
    const out = base ? [path.posix.join(base, 'itch', 'apps')] : [];
    // 1.2.17 : l'application itch installée en Flatpak range ses jeux dans son propre dossier.
    if (home) out.push(path.posix.join(home, '.var', 'app', 'io.itch.itch', 'config', 'itch', 'apps'));
    return out;
  }
  return [];
}

// Lit un reçu (« .itch/receipt.json.gz », JSON compressé) : renvoie { id, title } ou null. Taille limitée (jamais de « bombe » de décompression).
function parseReceipt(buf) {
  try {
    const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf || ''), 'binary');
    if (!raw.length || raw.length > 2 * 1024 * 1024) return null;
    const text = (raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw, { maxOutputLength: 8 * 1024 * 1024 }) : raw).toString('utf8');
    const j = JSON.parse(text);
    const g = j && j.game;
    const id = String((g && g.id) || '');
    if (!GAME_ID_RE.test(id)) return null;
    return { id, title: String(g.title || '').trim().slice(0, 200) };
  } catch (e) { return null; }
}

// Parcourt les dossiers des jeux installés. deps : { platform, env, home, readdir(dir) → [noms], readFile(file) → Buffer }.
// Renvoie { dirs: nombre de dossiers « apps » lus, games: [{ id, title, installPath }] } ; ne lève jamais d'exception.
async function scanInstalled(deps) {
  const d = deps || {};
  const out = { dirs: 0, games: [] };
  const join = d.platform === 'win32' ? path.win32.join : path.posix.join;
  for (const dir of appDirs(d)) {
    let names;
    try { names = await d.readdir(dir); } catch (e) { continue; }
    out.dirs++;
    for (const name of (names || []).slice(0, 5000)) {
      const folder = join(dir, String(name));
      let buf;
      try { buf = await d.readFile(join(folder, '.itch', 'receipt.json.gz')); } catch (e) { continue; }
      const r = parseReceipt(buf);
      if (r) out.games.push({ id: r.id, title: r.title || String(name), installPath: folder });
    }
  }
  return out;
}

module.exports = { API, KEY_RE, cleanKey, isItchPage, gameUri, fetchOwned, fetchAccount, checkKey, appDirs, parseReceipt, scanInstalled };
