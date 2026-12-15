'use strict';
const { acquiredFrom } = require('./acquired');
// Comptes lus par la session web (Battle.net, EA) : on se connecte sur le site officiel, dans une fenêtre de
// l'application, puis Omni Gaming relit — en lecture seule — la liste des jeux du compte avec cette session.
// Aucun mot de passe n'est vu, aucune modification n'est faite sur le compte, aucun jeu n'est touché.
//
// Ces adresses ne sont pas des interfaces officielles documentées : elles peuvent changer sans prévenir.
// Chaque étape écrit donc une ligne dans le journal (état HTTP, noms des champs reçus — jamais de jeton ni de
// contenu personnel) pour que l'on puisse corriger précisément si un service a changé.

const { battlenetCode } = require('./scan');

const NAME_KEYS = ['localizedGameName', 'gameName', 'displayName', 'name', 'title'];

function pick(obj, keys) {
  if (!obj || typeof obj !== 'object') return '';
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return '';
}

function loginError(message) {
  const e = new Error(message);
  e.code = 'login';
  return e;
}

function formatError(message) {
  const e = new Error(message);
  e.code = 'format';
  return e;
}

// Noms des champs d'un objet JSON (jamais les valeurs) : sert au journal.
function shapeOf(data) {
  if (Array.isArray(data)) return 'liste de ' + data.length + (data[0] && typeof data[0] === 'object' ? ' (champs : ' + Object.keys(data[0]).slice(0, 12).join(', ') + ')' : '');
  if (data && typeof data === 'object') {
    return Object.keys(data).slice(0, 14).map(k => k + (Array.isArray(data[k]) ? '[' + data[k].length + ']' : '')).join(', ');
  }
  return typeof data;
}

function parseJson(text) {
  const t = String(text || '').replace(/^﻿/, '').trim();
  if (!t || (t[0] !== '{' && t[0] !== '[')) return null;
  try { return JSON.parse(t); } catch (e) { return null; }
}

// ---------- Battle.net ----------

// account.battle.net/api/games-and-subs : { games: [ { titleId, localizedGameName, … } ], … }
function parseBattlenetGames(data) {
  const root = data && typeof data === 'object' ? data : {};
  let list = Array.isArray(root.games) ? root.games : null;
  if (!list) {
    list = Object.values(root).find(v => Array.isArray(v) && v.some(x => x && typeof x === 'object' && pick(x, NAME_KEYS))) || [];
  }
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const title = pick(item, NAME_KEYS);
    if (!title || /^battle\.net$/i.test(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const code = battlenetCode(title);
    // Même identifiant que la détection locale (code du jeu, sinon titre) : le jeu installé et le jeu possédé ne font qu'un.
    // Sans code connu, « battlenet:// » ouvre simplement l'application Battle.net (le jeu s'y installe depuis sa bibliothèque).
    out.push({ title, id: code || title, installUri: 'battlenet://' + (code || '') });
  }
  return out;
}

async function fetchBattlenetOwned(ctx) {
  const r = await ctx.fetchSession('https://account.battle.net/api/games-and-subs', { headers: { Accept: 'application/json' } });
  if (!ctx.quiet) ctx.log('Battle.net : liste des jeux, HTTP ' + r.status + (r.url && /login/i.test(r.url) ? ' (redirigé vers la page de connexion)' : ''));
  if (r.status === 401 || r.status === 403 || /\/login/i.test(String(r.url || ''))) {
    let where = '';
    try { const u = new URL(String(r.url || '')); where = ' (HTTP ' + r.status + ', page : ' + u.hostname + u.pathname.slice(0, 60) + ')'; } catch (e) { where = ' (HTTP ' + r.status + ')'; }
    throw loginError('Tu n\'es pas connecté à Battle.net' + where + '.');
  }
  if (!r.ok) throw formatError('Battle.net a répondu « HTTP ' + r.status + ' ».');
  const data = parseJson(r.text);
  if (!data) throw loginError('Battle.net n\'a pas renvoyé de liste (session absente ou expirée).');
  const games = parseBattlenetGames(data);
  if (!ctx.quiet) ctx.log('Battle.net : champs reçus : ' + shapeOf(data) + ' → ' + games.length + ' jeu(x) lisible(s).');
  if (!games.length && !Array.isArray(data.games)) throw formatError('Battle.net a répondu, mais la liste des jeux n\'a pas le format attendu (détails dans journal.txt).');
  const account = pick(data, ['battleTag', 'accountName', 'email']) || '';
  return { games, account };
}

// ---------- EA ----------

// Titre lisible à partir du chemin d'une offre (« /battlefield/battlefield-4/standard-edition » → « Battlefield 4 »).
function titleFromOfferPath(p) {
  const parts = String(p || '').split('/').filter(Boolean);
  if (!parts.length) return '';
  const slug = parts.length >= 2 ? parts[1] : parts[0];
  return slug.split('-').filter(Boolean).map(w => (/^(ii|iii|iv|vi|vii|viii|ix|xi|xii)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

const EA_NOT_BASE = /dlc|expansion|addon|add-on|pack|bonus|demo|trial|upgrade|content|currency|subscription|membership|beta/i;

function parseEaEntitlements(data) {
  const root = data && typeof data === 'object' ? data : {};
  const list = Array.isArray(root.entitlements) ? root.entitlements : (Array.isArray(data) ? data : []);
  const out = [];
  const seen = new Set();
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const kind = String(e.offerType || e.originDisplayType || e.gameDistributionSubType || e.entitlementType || '');
    if (kind && EA_NOT_BASE.test(kind) && !/basegame/i.test(kind)) continue;
    const title = String(e.displayName || e.gameName || e.name || '').trim() || titleFromOfferPath(e.offerPath || e.projectId || '');
    if (!title || EA_NOT_BASE.test(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, id: String(e.offerId || e.entitlementId || e.offerPath || title), installUri: EA_LIBRARY_URI, ...(acquiredFrom(e) ? { acquiredAt: acquiredFrom(e) } : {}) });
  }
  return out;
}

// « Installer » un jeu EA (0.28) : l'application EA n'accepte pas l'identifiant d'offre que donne la liste du compte (Origin.OFR.50.…) dans un
// lien de jeu : elle répond « Vous n'avez pas accès à ceci ». Le bon numéro (le « contentID » du jeu) ne se lit que dans un jeu déjà installé.
// Le bouton ouvre donc la bibliothèque de l'application EA, où le jeu se télécharge d'un clic.
const EA_LIBRARY_URI = 'origin2://library/open';

// Service « Juno » de l'application EA (GraphQL) : c'est lui qui donne aujourd'hui la liste des jeux du compte.
// (L'ancienne adresse d'Origin, ecommerce2/consolidatedentitlements, répond HTTP 404.)
// La requête reprend celle de l'extension EA de GOG Galaxy / Playnite : jeux complets, PC, magasins EA + Steam + Epic liés au compte.
const EA_JUNO_URL = 'https://service-aggregation-layer.juno.ea.com/graphql';
const EA_JUNO_QUERY = 'query { me { ownedGameProducts(locale: "DEFAULT", entitlementEnabled: true, storefronts: [EA, EPIC, STEAM], '
  + 'type: [DIGITAL_FULL_GAME, PACKAGED_FULL_GAME], platforms: [PC], paging: { limit: 9999 }) { '
  + 'items { originOfferId product { id name gameSlug baseItem { gameType } gameProductUser { ownershipMethods } } } } } }';

// Réponse : { data: { me: { ownedGameProducts: { items: [ { originOfferId, product: { id, name, gameSlug, baseItem: { gameType }, gameProductUser: { ownershipMethods } } } ] } } } }
function parseEaJuno(data) {
  const root = data && typeof data === 'object' ? data : {};
  const items = root.data && root.data.me && root.data.me.ownedGameProducts && root.data.me.ownedGameProducts.items;
  if (!Array.isArray(items)) return null;
  const out = [];
  const seen = new Set();
  for (const it of items) {
    const p = it && typeof it === 'object' ? it.product : null;
    if (!p || typeof p !== 'object') continue;
    const type = String(p.baseItem && p.baseItem.gameType || '');
    if (type && !/^BASE_GAME$/i.test(type)) continue;                      // extensions, collections, abonnements : pas des jeux
    const methods = p.gameProductUser && Array.isArray(p.gameProductUser.ownershipMethods) ? p.gameProductUser.ownershipMethods.map(String) : [];
    if (methods.length && methods.every(m => /^XGP_VAULT$/i.test(m))) continue;  // simple accès Xbox Game Pass : pas possédé
    const title = String(p.name || '').trim() || titleFromOfferPath(p.gameSlug || '');
    if (!title || EA_NOT_BASE.test(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    // Bouton « Installer » (0.27) : même lien que pour la liste historique, construit avec l'identifiant d'offre du jeu (rien d'autre n'y passe).
    out.push({ title, id: String(p.id || it.originOfferId || p.gameSlug || title), installUri: EA_LIBRARY_URI });
  }
  return out;
}

async function fetchEaJuno(ctx, token, log) {
  const r = await ctx.fetchSession(EA_JUNO_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: EA_JUNO_QUERY })
  });
  log('EA : liste des jeux (service Juno), HTTP ' + r.status);
  const d = parseJson(r.text);
  if (d && Array.isArray(d.errors) && d.errors.length) {
    // Message de GraphQL seulement (jamais le jeton) ; coupé pour rester lisible dans le journal.
    log('EA : Juno signale : ' + d.errors.slice(0, 2).map(e => String(e && e.message || e).slice(0, 160)).join(' | '));
  } else if (!d) {
    log('EA : Juno a répondu autre chose que du JSON : ' + String(r.text || '').replace(/\s+/g, ' ').slice(0, 160));
  }
  if (!r.ok) return null;
  const games = parseEaJuno(d);
  if (games) log('EA : champs reçus : ' + shapeOf(d.data && d.data.me && d.data.me.ownedGameProducts) + ' → ' + games.length + ' jeu(x) lisible(s).');
  return games;
}

async function fetchEaOwned(ctx) {
  const log = ctx.quiet ? () => {} : ctx.log;
  const tok = await ctx.fetchSession('https://accounts.ea.com/connect/auth?client_id=ORIGIN_JS_SDK&response_type=token&redirect_uri=nucleus:rest&prompt=none', { headers: { Accept: 'application/json' } });
  log('EA : jeton de session, HTTP ' + tok.status);
  const tokData = parseJson(tok.text);
  const token = tokData && typeof tokData.access_token === 'string' ? tokData.access_token : '';
  if (!token) {
    log('EA : pas de jeton' + (tokData ? ' (champs : ' + shapeOf(tokData) + ')' : ' (réponse non JSON)'));
    throw loginError('Tu n\'es pas connecté à EA.');
  }
  const auth = { Authorization: 'Bearer ' + token, Accept: 'application/json' };

  // 1) Service Juno (celui de l'application EA)
  let juno = null;
  try { juno = await fetchEaJuno(ctx, token, log); } catch (e) { log('EA : service Juno injoignable : ' + e.message); }
  if (juno) return { games: juno, account: '' };

  // 2) Ancienne méthode (Origin), gardée en secours : elle répond HTTP 404 aujourd'hui, mais ne coûte rien à essayer.
  const me = await ctx.fetchSession('https://gateway.ea.com/proxy/identity/pids/me', { headers: auth });
  log('EA : identité, HTTP ' + me.status);
  const meData = parseJson(me.text);
  const pid = meData && meData.pid && (meData.pid.pidId || meData.pid.id);
  if (!me.ok || !pid) throw formatError('EA n\'a pas donné la liste des jeux (le service de l\'application EA a refusé la requête ; détails dans journal.txt).');

  const ent = await ctx.fetchSession('https://api1.origin.com/ecommerce2/consolidatedentitlements/' + encodeURIComponent(String(pid)) + '?machine_hash=1', {
    headers: Object.assign({ 'X-Origin-Platform': 'PCWIN' }, auth)
  });
  log('EA : droits du compte (ancienne méthode), HTTP ' + ent.status);
  const entData = parseJson(ent.text);
  if (!ent.ok || !entData) throw formatError('EA n\'a pas donné la liste des jeux (HTTP ' + ent.status + ' ; détails dans journal.txt).');
  const games = parseEaEntitlements(entData);
  log('EA : champs reçus : ' + shapeOf(entData) + ' → ' + games.length + ' jeu(x) lisible(s).');
  if (!games.length && !Array.isArray(entData.entitlements)) throw formatError('EA a répondu, mais la liste n\'a pas le format attendu (détails dans journal.txt).');
  return { games, account: '' };
}

// ---------- Rockstar ----------

// Identifiants de jeux de la page « Social Club » (balises de suivi, valeurs finissant par _PC) → titres.
// Table reprise de l'extension Rockstar de GOG Galaxy ; les noms suivent ceux que le Rockstar Games Launcher inscrit dans le registre,
// pour qu'un jeu possédé et le même jeu installé ne fassent qu'une fiche.
const ROCKSTAR_TAGS = {
  GTAV_PC: 'Grand Theft Auto V', RDR2_PC: 'Red Dead Redemption 2', MP3_PC: 'Max Payne 3', LAN_PC: 'L.A. Noire',
  GTAIV_PC: 'Grand Theft Auto IV', GTASA_PC: 'Grand Theft Auto: San Andreas', GTAVC_PC: 'Grand Theft Auto: Vice City', GTAIII_PC: 'Grand Theft Auto III',
  Bully_PC: 'Bully: Scholarship Edition',
  GTA3UNREAL_PC: 'Grand Theft Auto III - The Definitive Edition', GTAVCUNREAL_PC: 'Grand Theft Auto: Vice City - The Definitive Edition',
  GTASAUNREAL_PC: 'Grand Theft Auto: San Andreas - The Definitive Edition'
};

// Réponse de /ajax/getGoogleTagManagerSetupData : { loginState: 'true'|'false', gamesOwned: 'GTAV_PC|RDR2_PC|Launcher_PC|…', … }
function parseRockstarOwned(data) {
  const root = data && typeof data === 'object' ? data : {};
  const raw = typeof root.gamesOwned === 'string' ? root.gamesOwned : (Array.isArray(root.gamesOwned) ? root.gamesOwned.join('|') : '');
  const games = [];
  const unknown = [];
  const seen = new Set();
  for (const tag of raw.split('|').map(x => x.trim()).filter(Boolean)) {
    if (/^launcher/i.test(tag)) continue;
    const title = ROCKSTAR_TAGS[tag];
    if (!title) { if (/_PC$/i.test(tag)) unknown.push(tag.replace(/[^A-Za-z0-9_]/g, '').slice(0, 40)); continue; }
    if (seen.has(title)) continue;
    seen.add(title);
    games.push({ title, id: title, installUri: '' });
  }
  return { games, unknown };
}

function tokenFromHtml(html) {
  const text = String(html || '');
  let m = /<input[^>]*name="__RequestVerificationToken"[^>]*value="([^"]+)"/i.exec(text);
  if (!m) m = /<input[^>]*value="([^"]+)"[^>]*name="__RequestVerificationToken"/i.exec(text);
  return m ? m[1] : '';
}

// Adresse sans paramètres (pour le journal : jamais de jeton ni d'identifiant dans l'adresse).
function plainUrl(u) {
  try { const x = new URL(String(u)); return x.hostname + x.pathname; } catch (e) { return ''; }
}

async function fetchRockstarOwned(ctx) {
  const log = ctx.quiet ? () => {} : ctx.log;
  // Le Social Club pose sa propre session à partir de celle de la connexion Rockstar (page de passage, comme dans un navigateur).
  try {
    const check = await ctx.fetchSession('https://signin.rockstargames.com/connect/check/socialclub?returnUrl=%2F&lang=en-US', { headers: { Accept: 'text/html' } });
    log('Rockstar : passage par le Social Club, HTTP ' + check.status + ' (' + plainUrl(check.url) + ')');
  } catch (e) { log('Rockstar : passage par le Social Club impossible : ' + e.message); }
  const home = await ctx.fetchSession('https://socialclub.rockstargames.com/', { headers: { Accept: 'text/html' } });
  log('Rockstar : page d\'accueil du Social Club, HTTP ' + home.status + ' (' + plainUrl(home.url) + ')');
  const token = tokenFromHtml(home.text);
  log('Rockstar : jeton de page ' + (token ? 'trouvé' : 'absent'));
  const headers = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://socialclub.rockstargames.com/' };
  if (token) { headers.RequestVerificationToken = token; headers.__RequestVerificationToken = token; }
  const r = await ctx.fetchSession('https://socialclub.rockstargames.com/ajax/getGoogleTagManagerSetupData?_=' + Date.now(), { headers });
  log('Rockstar : liste des jeux, HTTP ' + r.status + ' (' + plainUrl(r.url) + ')');
  if (r.status === 401 || r.status === 403) throw loginError('Tu n\'es pas connecté à Rockstar.');
  const data = parseJson(r.text);
  if (!data) {
    log('Rockstar : réponse qui n\'est pas du JSON : ' + String(r.text || '').replace(/\s+/g, ' ').slice(0, 120));
    throw loginError('Rockstar n\'a pas renvoyé de liste (session absente ou expirée).');
  }
  if (String(data.loginState) === 'false') throw loginError('Tu n\'es pas connecté à Rockstar.');
  if (!r.ok) throw formatError('Rockstar a répondu « HTTP ' + r.status + ' ».');
  const parsed = parseRockstarOwned(data);
  log('Rockstar : champs reçus : ' + shapeOf(data) + ' → ' + parsed.games.length + ' jeu(x) lisible(s)' + (parsed.unknown.length ? ' ; identifiants inconnus ignorés : ' + parsed.unknown.join(', ') : '') + '.');
  if (!parsed.games.length && typeof data.gamesOwned === 'undefined') throw formatError('Rockstar a répondu, mais la liste n\'a pas le format attendu (détails dans journal.txt).');
  return { games: parsed.games, account: '' };
}

// ---------- Ubisoft ----------

// Ubisoft Connect (site web) : identifiants publics de l'application web d'Ubisoft, que d'autres outils libres utilisent aussi.
// Ubisoft les change de temps en temps : si la connexion cesse de marcher, c'est la première chose à vérifier (journal.txt).
const UBI_APP_ID = '314d4fef-e568-454a-ae06-43e3bece12a6';
const UBI_GENOME_ID = '85c31714-0941-4876-a18d-2c7e9dce8d40';
const UBI_LOGIN_URL = 'https://connect.ubisoft.com/login?appId=' + UBI_APP_ID + '&genomeId=' + UBI_GENOME_ID + '&lang=fr-FR&nextUrl=' + encodeURIComponent('https://connect.ubisoft.com/ready');
const UBI_GRAPHQL_URL = 'https://public-ubiservices.ubi.com/v1/profiles/me/uplay/graphql';
const UBI_QUERY = 'query AllGames { viewer { id ...ownedGamesList } } '
  + 'fragment gameProps on Game { id spaceId name } '
  + 'fragment ownedGameProps on Game { ...gameProps viewer { meta { id ownedPlatformGroups { id name type } } } } '
  + 'fragment ownedGamesList on User { ownedGames: games(filterBy: {isOwned: true}) { totalCount nodes { ...ownedGameProps } } }';
// Page légère du site : on y lit seulement la donnée de connexion que le site a rangée dans le stockage du navigateur.
const UBI_STORAGE_URL = 'https://connect.ubisoft.com/change_domain/';
const UBI_STORAGE_SCRIPT = '(function(){try{return JSON.stringify({login:localStorage.getItem("PRODloginData")||"",last:localStorage.getItem("PRODlastProfile")||""});}catch(e){return "";}})()';

// Donnée de connexion rangée par le site d'Ubisoft : un objet JSON (parfois encodé en base64) avec le jeton de session.
function parseUbiLogin(raw) {
  let t = String(raw || '').trim();
  if (!t) return null;
  let obj = null;
  try { obj = JSON.parse(t); } catch (e) { obj = null; }
  if (!obj) { try { obj = JSON.parse(Buffer.from(t, 'base64').toString('utf8')); } catch (e) { obj = null; } }
  if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch (e) { obj = null; } }
  if (!obj || typeof obj !== 'object') return null;
  const ticket = typeof obj.ticket === 'string' ? obj.ticket : '';
  const sessionId = typeof obj.sessionId === 'string' ? obj.sessionId : '';
  if (!ticket) return { ticket: '', sessionId: '', account: '', expired: false, shape: shapeOf(obj) };
  const exp = obj.expiration ? Date.parse(String(obj.expiration)) : NaN;
  return {
    ticket, sessionId,
    account: typeof obj.nameOnPlatform === 'string' ? obj.nameOnPlatform : (typeof obj.username === 'string' ? obj.username : ''),
    expired: Number.isFinite(exp) && exp < Date.now(),
    shape: shapeOf(obj)
  };
}

// Réponse GraphQL : { data: { viewer: { ownedGames: { nodes: [ { id, spaceId, name, viewer: { meta: { ownedPlatformGroups: [[{ type, name }]] } } } ] } } } }
function parseUbiGames(data) {
  const nodes = data && data.data && data.data.viewer && data.data.viewer.ownedGames && data.data.viewer.ownedGames.nodes;
  if (!Array.isArray(nodes)) return null;
  const out = [];
  const seen = new Set();
  let nonPc = 0;
  for (const n of nodes) {
    if (!n || typeof n !== 'object') continue;
    const title = String(n.name || '').trim();
    if (!title) continue;
    const groups = n.viewer && n.viewer.meta && n.viewer.meta.ownedPlatformGroups;
    // Si Ubisoft donne les plateformes, on ne garde que le PC (Ubisoft Connect) ; sinon on garde tout.
    if (Array.isArray(groups) && groups.length && !/\b(pc|uplay|windows|ubisoft)\b/i.test(JSON.stringify(groups))) { nonPc++; continue; }
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, id: String(n.id || n.spaceId || title), installUri: '' });
  }
  return { games: out, nonPc };
}

async function fetchUbisoftOwned(ctx) {
  const log = ctx.quiet ? () => {} : ctx.log;
  const raw = await ctx.readPage(UBI_STORAGE_URL, UBI_STORAGE_SCRIPT);
  const stored = parseJson(raw);
  const login = parseUbiLogin(stored && stored.login);
  if (!login || !login.ticket) {
    log('Ubisoft : pas de donnée de connexion' + (login && login.shape ? ' (champs : ' + login.shape + ')' : ' dans le site'));
    throw loginError('Tu n\'es pas connecté à Ubisoft.');
  }
  log('Ubisoft : donnée de connexion trouvée (champs : ' + login.shape + ')' + (login.expired ? ', mais expirée' : ''));
  if (login.expired) throw loginError('La connexion à Ubisoft a expiré.');
  const headers = { Authorization: 'Ubi_v1 t=' + login.ticket, 'Ubi-AppId': UBI_APP_ID, 'Content-Type': 'application/json', Accept: 'application/json' };
  if (login.sessionId) headers['Ubi-SessionId'] = login.sessionId;
  const r = await ctx.fetchSession(UBI_GRAPHQL_URL, { method: 'POST', headers, body: JSON.stringify({ operationName: 'AllGames', variables: { owned: true }, query: UBI_QUERY }) });
  log('Ubisoft : liste des jeux, HTTP ' + r.status);
  if (r.status === 401 || r.status === 403) throw loginError('Ubisoft a refusé la session (elle a peut-être expiré).');
  const data = parseJson(r.text);
  if (data && Array.isArray(data.errors) && data.errors.length) log('Ubisoft : GraphQL signale : ' + data.errors.slice(0, 2).map(e => String(e && e.message || e).slice(0, 160)).join(' | '));
  if (!r.ok || !data) throw formatError('Ubisoft a répondu « HTTP ' + r.status + ' » (détails dans journal.txt).');
  const parsed = parseUbiGames(data);
  if (!parsed) throw formatError('Ubisoft a répondu, mais la liste n\'a pas le format attendu (détails dans journal.txt).');
  log('Ubisoft : ' + parsed.games.length + ' jeu(x) possédé(s) sur PC' + (parsed.nonPc ? ', ' + parsed.nonPc + ' pour une autre plateforme ignoré(s)' : '') + '.');
  return { games: parsed.games, account: login.account };
}

// ---------- Plateformes ----------

const PLATFORMS = {
  'Battle.net': {
    id: 'battlenet', label: 'Battle.net', partition: 'persist:shop-battlenet',
    loginUrl: 'https://account.battle.net/login',
    hosts: /(^|\.)(battle\.net|blizzard\.com|battlenet\.com\.cn)$/i,
    fetchOwned: fetchBattlenetOwned
  },
  Ubisoft: {
    // MIS DE CÔTÉ (0.18) : le site d'Ubisoft est protégé par DataDome (cookie « datadome », HTTP 403 à la connexion), qui refuse les fenêtres
    // intégrées aux applications. Le code reste, testé, mais main.js ne crée plus cette connexion.
    setAside: true,
    id: 'ubisoft', label: 'Ubisoft Connect', partition: 'persist:shop-ubisoft', pollMs: 8000,
    loginUrl: UBI_LOGIN_URL,
    hosts: /(^|\.)(ubisoft\.com|ubi\.com)$/i,
    fetchOwned: fetchUbisoftOwned
  },
  Rockstar: {
    // MIS DE CÔTÉ (0.18) : Rockstar retire peu à peu le Social Club (le site redirige vers rockstargames.com) ; la lecture de la liste
    // répond HTTP 401 même connecté. Le code reste, testé, mais main.js ne crée plus cette connexion.
    setAside: true,
    id: 'rockstar', label: 'Rockstar Games', partition: 'persist:shop-rockstar', pollMs: 5000,
    // On part du Social Club lui-même (bouton « Se connecter ») : la connexion en revient alors avec la session du Social Club, celle
    // que la lecture de la liste utilise. L'ancienne adresse (connexion du lanceur Rockstar) laissait la fenêtre sur le site de connexion.
    loginUrl: 'https://socialclub.rockstargames.com/',
    hosts: /(^|\.)rockstargames\.com$/i,
    fetchOwned: fetchRockstarOwned
  },
  EA: {
    id: 'ea', label: 'EA', partition: 'persist:shop-ea',
    // Page de connexion du site ea.com (la même que celle utilisée par les modules de connexion de GOG Galaxy) :
    // l'ancienne adresse « ORIGIN_JS_SDK + response_type=code » est refusée par EA (« response_type is invalid »).
    loginUrl: 'https://accounts.ea.com/connect/auth?response_type=code&locale=fr_FR&client_id=EADOTCOM-WEB-SERVER&display=junoWeb/login&redirect_uri=https%3A%2F%2Fwww.ea.com%2Flogin_check',
    hosts: /(^|\.)(ea\.com|origin\.com)$/i,
    fetchOwned: fetchEaOwned
  }
};

function isAllowedUrl(platform, url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && platform.hosts.test(u.hostname);
  } catch (e) { return false; }
}

// deps : { platform, fetchSession(partition, url, opts) -> {ok,status,url,text}, openLogin(platform, poll) -> {ok}|{canceled}, clear(partition), log }
function createWebAccount(deps) {
  const p = deps.platform;
  const log = deps.log || (() => {});
  const ctxFor = quiet => ({
    quiet: !!quiet, log,
    fetchSession: (url, opts) => {
      if (!isAllowedUrl(p, url)) throw new Error('Adresse non autorisée.');
      return deps.fetchSession(p.partition, url, opts || {});
    },
    // Lit une valeur dans une page du site (fenêtre cachée, même session) : seulement une adresse du site de la plateforme.
    readPage: (url, script) => {
      if (!isAllowedUrl(p, url)) throw new Error('Adresse non autorisée.');
      if (typeof deps.readPage !== 'function') throw new Error('Lecture de page indisponible.');
      return deps.readPage(p.partition, url, script);
    }
  });
  async function fetchOwned(opts) {
    return p.fetchOwned(ctxFor(opts && opts.quiet));
  }
  // 0.39.0 : le journal garde la TRACE de l'état (une ligne seulement quand il change : « connecté » <-> « pas connecté » + la raison), et, la première
  // fois, les NOMS des cookies du site et combien survivent à un redémarrage (jamais leur contenu) : de quoi comprendre une connexion qui se perd.
  let lastNote = '';
  let cookieNote = false;
  async function noteState(text) {
    if (text !== lastNote) { lastNote = text; log('Connexion ' + p.label + ' : ' + text); }
    if (!cookieNote && typeof deps.cookieStats === 'function') {
      cookieNote = true;
      try {
        const c = await deps.cookieStats(p.partition, p.hosts);
        log('Connexion ' + p.label + ' : cookies du site : ' + c.total + ' (dont ' + c.durable + ' durable(s), ' + c.session + ' de session) ; noms : ' + (c.names.length ? c.names.join(', ') : 'aucun'));
      } catch (e) { /* diagnostic seulement */ }
    }
  }
  async function status() {
    try {
      const r = await fetchOwned({ quiet: true });
      await noteState('connecté (' + r.games.length + ' jeu(x) lisible(s)).');
      return { loggedIn: true, account: r.account || '', count: r.games.length };
    } catch (e) {
      await noteState('pas connecté (' + String(e && e.message || 'erreur').slice(0, 160) + ').');
      return { loggedIn: false, account: '', code: e.code || 'error', message: e.message };
    }
  }
  async function login() {
    const w = await deps.openLogin(p, async () => (await status()).loggedIn);
    // Fenêtre fermée à la main : la connexion a peut-être réussi quand même, on vérifie toujours.
    const st = await status();
    if (st.loggedIn) {
      log('Connexion ' + p.label + ' : réussie (' + st.count + ' jeu(x) lisible(s)).');
      return { ok: true, loggedIn: true, account: st.account, count: st.count };
    }
    // Échec : une lecture bavarde met les détails (état HTTP, noms des champs) dans le journal.
    try { await fetchOwned(); } catch (e) { log('Connexion ' + p.label + ' : ' + e.message); }
    // Et les NOMS des cookies que le site a posés (jamais leur contenu) : ils disent si la connexion a eu lieu sans être reconnue.
    if (typeof deps.cookieNames === 'function') {
      try {
        const names = Array.from(new Set(await deps.cookieNames(p.partition, p.hosts))).sort().slice(0, 40);
        log('Connexion ' + p.label + ' : cookies du site présents (noms seulement) : ' + (names.length ? names.join(', ') : 'aucun'));
      } catch (e) { /* diagnostic seulement */ }
    }
    if (w && w.canceled && st.code === 'login') return { ok: false, canceled: true, message: 'Connexion annulée.' };
    return { ok: false, message: st.code === 'format' ? st.message : 'La connexion à ' + p.label + ' n\'a pas abouti.' };
  }
  async function logout() {
    await deps.clear(p.partition);
    return { ok: true };
  }
  return { platform: p, status, login, logout, fetchOwned };
}

module.exports = {
  PLATFORMS, createWebAccount, isAllowedUrl, parseBattlenetGames, parseEaEntitlements, EA_LIBRARY_URI, parseEaJuno, EA_JUNO_URL, EA_JUNO_QUERY, titleFromOfferPath, shapeOf, parseJson,
  parseRockstarOwned, ROCKSTAR_TAGS, tokenFromHtml, parseUbiLogin, parseUbiGames, UBI_APP_ID, UBI_GENOME_ID, UBI_LOGIN_URL, UBI_GRAPHQL_URL, UBI_QUERY, UBI_STORAGE_URL
};
