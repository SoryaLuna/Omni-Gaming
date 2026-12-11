'use strict';
const { acquiredFrom } = require('./acquired');
// GOG : connexion par la page officielle (le code renvoyé est confié à gogdl, l'outil libre de Heroic), puis lecture de
// la liste des jeux possédés avec le jeton que gogdl a rangé. Le mot de passe n'est jamais vu ; ni le code ni le jeton
// ne sont écrits dans le journal.
const path = require('path');
const fsp = require('fs/promises');
const { defaultExec, lastLines, lastJson } = require('./exec');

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
  const fs = o.fs || fsp;

  async function run(args, timeout) {
    const tool = await resolveTool();
    if (!tool || !tool.ok) { const e = new Error('gogdl n\'est pas installé.'); e.code = 'notool'; throw e; }
    await fs.mkdir(path.dirname(authFile), { recursive: true });
    const env = Object.assign({}, baseEnv, { PYTHONIOENCODING: 'utf-8' });
    const r = await exec(tool.path, ['--auth-config-path', authFile].concat(args), { env, timeout: timeout || 60000 });
    // Ni les arguments (le code de connexion y passe) ni la sortie (le jeton y passe) ne sont journalisés.
    if (r.code !== 0) log('gogdl ' + args[0] + ' : code ' + r.code + (r.timedOut ? ' (trop long)' : '') + ' — ' + lastLines(r.stderr).replace(/(code|token|secret)=\S+/gi, '$1=…'));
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

  return { auth, credentials, status, logout };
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

module.exports = { LOGIN_URL, codeFromUrl, codeFromText, createGogdl, parseFilteredProducts, fetchOwned, httpsImage, CODE_RE };

// Nom du compte (facultatif) : GET /userData.json.
async function fetchUserName(accessToken, fetchImpl) {
  const res = await fetchImpl('https://embed.gog.com/userData.json', { headers: { Authorization: 'Bearer ' + accessToken, 'User-Agent': 'OmniGaming' } });
  if (!res.ok) return '';
  const j = await res.json();
  return j && typeof j.username === 'string' ? j.username.trim().slice(0, 60) : '';
}

module.exports.fetchUserName = fetchUserName;
