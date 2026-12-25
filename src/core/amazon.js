'use strict';
const { acquiredFrom } = require('./acquired');
// Amazon Games : connexion par la page officielle d'Amazon avec l'outil libre Nile (celui de Heroic).
// Nile prépare l'adresse de connexion ; Amazon renvoie ensuite un code, que Nile transforme en session
// (« nile register »). Le mot de passe n'est jamais vu ; ni le code ni les identifiants ne sont journalisés.
const path = require('path');
const fsp = require('fs/promises');
const { defaultExec, lastLines, lastJson } = require('./exec');
const dlrun = require('./dlrun');
const { spawn } = require('child_process');

const CODE_RE = /^[A-Za-z0-9_.~-]{6,800}$/;
const CLIENT_ID_RE = /^[A-Fa-f0-9]{20,300}$/;
const VERIFIER_RE = /^[A-Za-z0-9_-]{20,200}$/;
const SERIAL_RE = /^[A-Fa-f0-9]{16,64}$/;
// Seuls les vrais sites d'Amazon sont reconnus (pas « amazon.autre-site.example »).
const AMAZON_HOST_RE = /^(www\.)?amazon\.(com|co\.uk|de|fr|es|it|nl|se|pl|ca|com\.au|co\.jp|in|com\.br|com\.mx|com\.tr|sg|ae|sa|eg)$/i;

// Amazon termine la connexion en revenant sur sa page d'accueil avec le code dans l'adresse.
function codeFromUrl(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:' || !AMAZON_HOST_RE.test(u.hostname)) return '';
    const code = u.searchParams.get('openid.oa2.authorization_code') || '';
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
  const m = /openid\.oa2\.authorization_code=([A-Za-z0-9_.~%-]{6,800})/.exec(t);
  if (m) { try { const c = decodeURIComponent(m[1]); if (CODE_RE.test(c)) return c; } catch (e) { /* mal encodé */ } }
  return /^[A-Za-z0-9_.~-]{16,800}$/.test(t) ? t : '';
}

function isLoginUrl(url) {
  try {
    const u = new URL(String(url || ''));
    return u.protocol === 'https:' && AMAZON_HOST_RE.test(u.hostname) && u.pathname === '/ap/signin';
  } catch (e) {
    return false;
  }
}

// Données de connexion préparées par « nile auth --login --non-interactive ».
function parseLoginData(j) {
  if (!j || typeof j !== 'object') return null;
  const d = { url: String(j.url || ''), clientId: String(j.client_id || ''), codeVerifier: String(j.code_verifier || ''), serial: String(j.serial || '') };
  if (!isLoginUrl(d.url) || !CLIENT_ID_RE.test(d.clientId) || !VERIFIER_RE.test(d.codeVerifier) || !SERIAL_RE.test(d.serial)) return null;
  return d;
}

function httpsUrl(u) {
  try { const x = new URL(String(u || '')); return x.protocol === 'https:' ? x.toString() : ''; } catch (e) { return ''; }
}

// library.json de Nile : une liste d'entrées { id, product: { id, title, productDetail: { iconUrl, details: {...} } } }.
// La lecture est tolérante : une entrée sans titre est ignorée.
function parseLibrary(json) {
  const list = Array.isArray(json) ? json : (json && Array.isArray(json.games) ? json.games : []);
  const games = [];
  let skipped = 0;
  for (const e of list) {
    const p = (e && e.product) || {};
    const detail = p.productDetail || {};
    const details = detail.details || {};
    const id = String(e && e.id != null ? e.id : (p.id != null ? p.id : '')).trim();
    const title = String(p.title || (e && e.title) || detail.title || '').trim();
    if (!id || !title || !/^[A-Za-z0-9._:-]+$/.test(id)) { skipped++; continue; }
    const genres = Array.isArray(details.genres) ? details.genres.map(String) : [];
    games.push({
      id, title,
      cover: httpsUrl(detail.iconUrl || detail.mainPhotoUrl || (p.productDetail && p.productDetail.iconUrl)),
      developers: details.developer ? [String(details.developer)] : [],
      publishers: details.publisher ? [String(details.publisher)] : [],
      releaseDate: details.releaseDate ? String(details.releaseDate).slice(0, 10) : '',
      genres,
      ...(acquiredFrom(e, p) ? { acquiredAt: acquiredFrom(e, p) } : {})
    });
  }
  return { games, skipped, total: list.length };
}

function parseInstalled(json) {
  const out = [];
  for (const e of Array.isArray(json) ? json : []) {
    const id = e && e.id != null ? String(e.id) : '';
    const p = e && typeof e.path === 'string' ? e.path : '';
    if (id && p) out.push({ id, installPath: p });
  }
  return out;
}

function createNile(opts) {
  const o = opts || {};
  const resolveTool = o.resolveTool;
  const exec = o.exec || defaultExec;
  const configDir = o.configDir;
  const log = o.log || (() => {});
  const baseEnv = o.env || process.env;
  const certEnv = () => (o.certs ? o.certs.toolEnv() : {});   // 1.3.12 : voir core/certs.js
  const fs = o.fs || fsp;

  async function run(args, timeout) {
    const tool = await resolveTool();
    if (!tool || !tool.ok) { const e = new Error('Nile n\'est pas installé.'); e.code = 'notool'; throw e; }
    await fs.mkdir(configDir, { recursive: true });
    const go = () => exec(tool.path, args, { env: Object.assign({}, baseEnv, certEnv(), { NILE_CONFIG_PATH: configDir, PYTHONIOENCODING: 'utf-8' }), timeout: timeout || 60000 });
    let r = await go();
    if (r.code !== 0 && o.certs && await o.certs.retry(r.stderr)) r = await go();
    if (r.code !== 0) log('Nile ' + args[0] + ' : code ' + r.code + (r.timedOut ? ' (trop long)' : '') + ' — ' + lastLines(r.stderr));
    return r;
  }

  async function readJson(name) {
    try { return JSON.parse(String(await fs.readFile(path.join(configDir, 'nile', name), 'utf8')).replace(/^﻿/, '')); } catch (e) { return null; }
  }

  async function status() {
    const r = await run(['auth', '--status'], 60000);
    const j = lastJson(r.stdout);
    if (r.code !== 0 || !j || typeof j !== 'object') throw new Error('Nile ne répond pas (code ' + r.code + ').');
    return { loggedIn: j.LoggedIn === true, account: j.LoggedIn === true ? String(j.Username || '') : '' };
  }

  // Étape 1 : préparer la connexion (adresse à ouvrir + éléments à garder jusqu'à l'étape 2).
  async function prepareLogin() {
    const r = await run(['auth', '--login', '--non-interactive'], 60000);
    const d = r.code === 0 ? parseLoginData(lastJson(r.stdout)) : null;
    if (!d) { const e = new Error('Nile n\'a pas pu préparer la connexion Amazon (détails dans journal.txt).'); e.code = 'prepare'; throw e; }
    return d;
  }

  // Étape 2 : donner le code d'Amazon à Nile.
  async function register(data, code) {
    if (!CODE_RE.test(String(code || '')) || !data || !CLIENT_ID_RE.test(data.clientId) || !VERIFIER_RE.test(data.codeVerifier) || !SERIAL_RE.test(data.serial)) {
      const e = new Error('Données de connexion Amazon invalides.'); e.code = 'auth'; throw e;
    }
    // Forme « --option=valeur » : une valeur qui commence par « - » serait sinon prise pour une option par l'outil.
    const r = await run(['register', '--code=' + code, '--client-id=' + data.clientId, '--code-verifier=' + data.codeVerifier, '--serial=' + data.serial], 90000);
    const st = await status();
    if (!st.loggedIn) {
      if (r.code === 0) log('Nile register : terminé sans connexion — ' + lastLines(r.stderr));
      const e = new Error('Amazon a refusé la connexion. Réessaie ; si cela recommence, les détails sont dans journal.txt.');
      e.code = 'auth';
      throw e;
    }
    return st;
  }

  async function logout() {
    await run(['auth', '--logout'], 60000);
    return { ok: true };
  }

  // Synchronise puis lit la bibliothèque.
  async function listOwned() {
    const r = await run(['library', 'sync'], 5 * 60 * 1000);
    if (/not logged in/i.test(r.stderr + r.stdout)) { const e = new Error('Ta connexion à Amazon a expiré : reconnecte-toi dans la page « Connexion ».'); e.code = 'login'; throw e; }
    if (r.code !== 0) throw new Error('Nile n\'a pas pu lire ta bibliothèque Amazon.');
    const raw = await readJson('library.json');
    if (raw === null) throw new Error('Nile n\'a pas produit de bibliothèque Amazon lisible.');
    const parsed = parseLibrary(raw);
    if (parsed.total && !parsed.games.length) log('Nile : bibliothèque de ' + parsed.total + ' entrée(s) mais aucune lisible (format inattendu : ' + Object.keys((Array.isArray(raw) ? raw[0] : raw) || {}).slice(0, 8).join(',') + ').');
    else if (parsed.skipped) log('Nile : ' + parsed.skipped + ' entrée(s) de la bibliothèque ignorée(s) (sans titre).');
    return parsed.games;
  }

  // 1.2.12 : dans la bibliothèque de Nile, chaque jeu a deux numéros : celui de l'achat (« id », celui qu'Omni garde) et celui du jeu
  // (« product.id »), le seul que « install », « launch » et « uninstall » comprennent. Avec le numéro d'achat, Nile répond « introuvable »
  // sans signaler d'erreur : le jeu passait pour installé alors que rien n'était téléchargé.
  async function numbers() {
    const list = await readJson('library.json');
    const game = new Map();
    const owned = new Map();
    for (const e of Array.isArray(list) ? list : []) {
      const a = e && e.id != null ? String(e.id) : '';
      const b = e && e.product && e.product.id != null ? String(e.product.id) : '';
      if (a && b && a !== b && ID_RE.test(b) && !b.startsWith('-')) { game.set(a, b); owned.set(b, a); }
    }
    return { toNile: id => game.get(String(id)) || String(id), toOmni: id => owned.get(String(id)) || String(id) };
  }

  // Jeux notés installés par Nile, avec le numéro qu'Omni connaît (« productId » : celui de Nile, quand il est différent).
  async function installed() {
    const n = await numbers();
    return parseInstalled(await readJson('installed.json')).map(e => {
      const id = n.toOmni(e.id);
      return id === e.id ? e : { id, installPath: e.installPath, productId: e.id };
    });
  }

  // ---------- Installation, lancement, désinstallation (1.0.1, test) ----------
  const ID_RE = /^[A-Za-z0-9._:-]{1,160}$/;
  const abs = p => path.isAbsolute(p) || path.win32.isAbsolute(p);

  // Installation dans le dossier exact donné. Retourne tout de suite { done, cancel } (voir core/dlrun.js).
  // 1.1.3 : numéros des jeux installés qui ont une version plus récente.
  async function checkUpdates() {
    const r = await run(['list-updates', '--json'], 180000);
    if (r.code !== 0) { const e = new Error('Nile n\'a pas pu chercher les mises à jour.'); e.tail = lastLines(r.stderr); throw e; }
    let list = null;
    for (const line of String(r.stdout || '').split(/\r?\n/).reverse()) {
      try { const v = JSON.parse(line); if (Array.isArray(v)) { list = v; break; } } catch (e) { /* ligne de journal */ }
    }
    const n = await numbers();
    const ids = (list || []).map(String).filter(x => ID_RE.test(x));
    return Array.from(new Set(ids.map(n.toOmni).concat(ids)));
  }

  // Des fichiers sont-ils vraiment arrivés (dossier demandé, ou dossier noté par Nile) ?
  async function landed(gameId, dir) {
    const list = await readJson('installed.json');
    const noted = Array.isArray(list) ? list.find(e => e && String(e.id) === gameId) : null;
    for (const p of [noted && noted.path, dir]) {
      if (typeof p !== 'string' || !p) continue;
      try { if ((await fs.readdir(p)).length) return true; } catch (e) { /* dossier absent */ }
    }
    return false;
  }

  // 1.2.9 : Nile garde la trace d'un jeu dont le dossier a disparu, répond « déjà à jour » et ne retélécharge rien.
  // Avant une installation, cette trace est effacée si le dossier n'existe plus ou est vide (réglages de Nile propres à Omni Gaming).
  async function forgetMissing(id) {
    const list = await readJson('installed.json');
    if (!Array.isArray(list)) return;
    const old = list.find(e => e && String(e.id) === id);
    if (!old || typeof old.path !== 'string' || !old.path) return;
    try { if ((await fs.readdir(old.path)).length) return; }
    catch (e) { if (!e || (e.code !== 'ENOENT' && e.code !== 'ENOTDIR')) return; }
    try {
      await fs.writeFile(path.join(configDir, 'nile', 'installed.json'), JSON.stringify(list.filter(e => e !== old)));
      await fs.unlink(path.join(configDir, 'nile', 'manifests', id + '.raw')).catch(() => {});
      log('Amazon : une ancienne trace de ce jeu (dossier disparu) a été effacée, pour le retélécharger.');
    } catch (e) { log('Amazon : ancienne trace du jeu non effacée (' + (e && e.message ? e.message : e) + ').'); }
  }

  async function startInstall(id, exactPath, onProgress, extra) {
    if (!ID_RE.test(String(id || '')) || String(id).startsWith('-')) { const e = new Error('Identifiant de jeu Amazon invalide.'); e.code = 'invalid'; throw e; }
    const dir = String(exactPath || '');
    if (!dir || dir.startsWith('-') || !abs(dir)) { const e = new Error('Dossier d\'installation invalide.'); e.code = 'invalid'; throw e; }
    const tool = await resolveTool();
    if (!tool || !tool.ok) { const e = new Error('Nile n\'est pas installé.'); e.code = 'notool'; throw e; }
    await fs.mkdir(configDir, { recursive: true });
    const env = Object.assign({}, baseEnv, certEnv(), { NILE_CONFIG_PATH: configDir, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' });
    const x = extra || {};
    const gameId = (await numbers()).toNile(id);
    const fresh = x.mode !== 'update' && x.mode !== 'repair';
    if (fresh) await forgetMissing(gameId);
    const args = [x.mode === 'update' ? 'update' : x.mode === 'repair' ? 'verify' : 'install', gameId, '--path', dir];
    if (x.workers > 0) args.push('--max-workers', String(Math.min(16, Math.round(x.workers))));
    const job = dlrun.runDownload({ file: tool.path, args, env, spawn: o.spawn, parseLine: dlrun.parseNileProgress, onProgress, log, label: 'Nile install', platform: o.platform });
    if (!fresh) return job;
    // 1.2.12 : Nile peut s'arrêter sans rien télécharger tout en annonçant une réussite : on regarde si des fichiers sont là.
    const done = job.done.then(async r => {
      if (r.code !== 0 || r.canceled || await landed(gameId, dir)) return r;
      log('Nile install : rien n\'a été téléchargé — ' + (lastLines(r.tail) || 'Nile n\'a rien dit'));
      return { code: -1, canceled: false, tail: r.tail };
    });
    return { done, cancel: job.cancel };
  }

  // Désinstallation par Nile (il supprime les fichiers du jeu).
  // 1.2.13 : « nile import » : reprendre un jeu Amazon déjà présent sur le disque. Nile compare ses fichiers à ceux d'Amazon, sans rien
  // télécharger ni modifier, puis le note installé. { ok } ; « broken » : la copie est incomplète (ou d'une ancienne version).
  async function importGame(id, dir) {
    if (!ID_RE.test(String(id || '')) || String(id).startsWith('-') || !abs(String(dir || '')) || String(dir).startsWith('-')) return { ok: false };
    const gameId = (await numbers()).toNile(id);
    const r = await run(['import', '--path', String(dir), gameId], 20 * 60 * 1000);
    const listed = (await installed()).some(x => x.id === String(id) || x.productId === gameId);
    if (listed) return { ok: true };
    const text = lastLines(r.stderr);
    log('Nile import : le jeu n\'est pas repris — ' + (text || 'Nile n\'a rien dit'));
    return { ok: false, broken: /missing or corrupted|Failed import/i.test(String(r.stderr || '')) };
  }

  async function uninstall(id) {
    if (!ID_RE.test(String(id || '')) || String(id).startsWith('-')) { const e = new Error('Identifiant de jeu Amazon invalide.'); e.code = 'invalid'; throw e; }
    const r = await run(['uninstall', (await numbers()).toNile(id)], 10 * 60 * 1000);
    if (r.code !== 0) { const e = new Error(r.timedOut ? 'Nile a mis trop de temps à répondre.' : 'Nile n\'a pas pu désinstaller le jeu.'); e.tail = lastLines(r.stderr + ' ' + r.stdout); throw e; }
    return { ok: true };
  }

  // Lance un jeu installé par Nile. Si le lancement échoue tout de suite, on le dit ; sinon on laisse le jeu tourner tout seul.
  async function launch(id, extra) {
    if (!ID_RE.test(String(id || '')) || String(id).startsWith('-')) return { ok: false, message: 'Identifiant de jeu Amazon invalide.' };
    const tool = await resolveTool();
    if (!tool || !tool.ok) return { ok: false, message: 'Nile n\'est pas installé.' };
    await fs.mkdir(configDir, { recursive: true });
    const x = extra || {};   // 1.1.3 : Linux : Proton ou Wine (core/linuxrun.js)
    const env = Object.assign({}, x.env || baseEnv, certEnv(), { NILE_CONFIG_PATH: configDir, PYTHONIOENCODING: 'utf-8' });
    const spawnImpl = o.spawn || spawn;
    const windowMs = o.launchWindowMs === undefined ? 8000 : o.launchWindowMs;
    const gameId = (await numbers()).toNile(id);
    return new Promise(resolve => {
      let child;
      try {
        child = spawnImpl(tool.path, ['launch', gameId].concat(x.args || []), { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      } catch (e) { resolve({ ok: false, message: 'Le lancement a échoué : ' + e.message }); return; }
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
        log('Nile launch : code ' + code + ' — ' + text.slice(-400));
        finish({ ok: false, message: /not logged in|login|expired|token/i.test(text)
          ? 'Ta connexion à Amazon a expiré : reconnecte-toi dans la page « Connexion ».'
          : 'Nile n\'a pas pu lancer le jeu (détails dans journal.txt).' });
      });
      const timer = setTimeout(() => finish({ ok: true }), windowMs);
    });
  }

  return { status, prepareLogin, register, logout, listOwned, installed, startInstall, checkUpdates, uninstall, launch, importGame };
}

module.exports = { CODE_RE, codeFromUrl, codeFromText, isLoginUrl, parseLoginData, parseLibrary, parseInstalled, createNile };
