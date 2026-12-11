'use strict';
// Mise à jour silencieuse d'Omni Gaming lui-même.
//
// Principe : l'application reste utilisable le plus longtemps possible. TOUT ce qui est long (vérifier, télécharger, contrôler, décompresser)
// se fait pendant qu'elle tourne, sans fenêtre ni question. Au prochain démarrage, Demarrer.bat n'a plus qu'à copier des fichiers déjà prêts
// (quelques secondes) ; si la copie échoue, il remet l'ancienne version.
//
// Flux : une adresse (https) renvoie un petit fichier JSON :  { "version": "0.23.1", "url": "https://…/omni-gaming-0.23.1.zip",
//        "sha256": "…64 caractères…", "size": 1234567, "notes": "…" }.
//  1. vérifier  : le JSON est lu (taille et durée limitées) et contrôlé ; seule une version plus récente que celle installée compte ;
//  2. préparer  : le zip est téléchargé, son empreinte SHA-256 et sa taille doivent correspondre au JSON, puis chaque fichier est vérifié
//                 (aucun chemin qui sort du dossier, aucun fichier de données ni de node_modules) et rangé dans « maj-omni/<version>/ » ;
//                 le contenu doit être une vraie version d'Omni Gaming (même nom de paquet, bonne version, src/main.js présent) ;
//  3. repère    : « maj-omni/pret.txt » contient la version prête. Demarrer.bat l'installe au prochain lancement.
//
// Rien ici ne touche à tes données (bibliothèque, réglages, connexions : elles sont ailleurs que dans le dossier de l'application),
// ni à node_modules. Le réseau, le disque et l'horloge sont injectés : tout est testable sans Internet.

const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');
const { readZip } = require('./zip');

const STAGE_DIR = 'maj-omni';
const READY_FILE = 'pret.txt';
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_ZIP_BYTES = 80 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const TIMEOUT_MS = 20 * 1000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const SEMVER = /^(\d{1,3})\.(\d{1,3})\.(\d{1,4})$/;
const SHA256 = /^[0-9a-f]{64}$/i;
// Jamais écrasé ni livré par une mise à jour : dépendances installées, dossiers de préparation, repères de mise à jour d'Electron.
const FORBIDDEN_TOP = new Set(['node_modules', STAGE_DIR, 'maj-electron-prep', 'node-portable', 'donnees', 'data', '.git']);
const FORBIDDEN_FILES = new Set(['maj-electron.txt']);

function parseVersion(v) {
  const m = SEMVER.exec(String(v == null ? '' : v).trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

// Adresse du flux : https obligatoire, sans identifiants dans l'adresse. Renvoie l'adresse nettoyée, ou '' si elle n'est pas acceptable.
function cleanFeedUrl(text) {
  const t = String(text == null ? '' : text).trim();
  if (!t) return '';
  let u;
  try { u = new URL(t); } catch (e) { return ''; }
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return '';
  return u.toString();
}

// Contrôle le JSON du flux. Renvoie { ok, manifest } ou { ok: false, message }.
function validateManifest(raw, feedUrl) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, message: 'Le flux de mise à jour est illisible.' };
  const version = String(raw.version == null ? '' : raw.version).trim();
  if (!parseVersion(version)) return { ok: false, message: 'Le flux annonce un numéro de version invalide.' };
  let url;
  try { url = new URL(String(raw.url || ''), feedUrl); } catch (e) { return { ok: false, message: 'Le flux donne une adresse de téléchargement invalide.' }; }
  if (url.protocol !== 'https:' || url.username || url.password) return { ok: false, message: 'Le téléchargement doit se faire en https.' };
  const sha = String(raw.sha256 || '').trim().toLowerCase();
  if (!SHA256.test(sha)) return { ok: false, message: 'Le flux ne donne pas d\'empreinte SHA-256 valide : la mise à jour est refusée.' };
  const size = Number(raw.size);
  if (!Number.isFinite(size) || size <= 0 || size > MAX_ZIP_BYTES) return { ok: false, message: 'Le flux annonce une taille de fichier invalide.' };
  const notes = typeof raw.notes === 'string' ? raw.notes.slice(0, 600) : '';
  return { ok: true, manifest: { version, url: url.toString(), sha256: sha, size: Math.round(size), notes } };
}

// Chemin d'un fichier du zip, nettoyé. Renvoie '' pour tout ce qui est refusé (chemin qui sort du dossier, absolu, lecteur Windows, caractères interdits…).
function safeRelPath(name) {
  const n = String(name || '').replace(/\\/g, '/');
  if (!n || n.startsWith('/') || /^[a-zA-Z]:/.test(n) || /[\u0000-\u001f]/.test(n)) return '';
  const parts = n.split('/').filter(p => p !== '' && p !== '.');
  if (!parts.length || parts.some(p => p === '..' || /[<>:"|?*]/.test(p) || /[. ]$/.test(p))) return '';
  return parts.join('/');
}

class AppUpdater {
  constructor(deps) {
    this.appDir = deps.appDir;
    this.installed = deps.installed;                 // version d'Omni Gaming en cours (package.json)
    this.packageName = deps.packageName || 'omni-gaming';
    this.isPackaged = !!deps.isPackaged;
    this.fetchImpl = deps.fetchImpl;
    this.log = deps.log || (() => {});
    this.getFeed = deps.getFeed || (() => '');       // adresse du flux (réglage)
    this.getAuto = deps.getAuto || (() => true);     // préparer tout seul, sans rien demander
    this.now = deps.now || (() => Date.now());
    this.last = null;                                // { manifest|null, at }
    this.lastError = '';
    this.busy = false;
  }

  supported() {
    return !this.isPackaged && !!this.appDir && fs.existsSync(path.join(this.appDir, 'package.json'));
  }

  stageRoot() { return path.join(this.appDir, STAGE_DIR); }
  readyPath() { return path.join(this.stageRoot(), READY_FILE); }

  // Version prête à être installée au prochain lancement (ou null). Un repère périmé (déjà installée, dossier disparu) est effacé.
  async pending() {
    if (!this.appDir) return null;
    let v = '';
    try { v = (await fsp.readFile(this.readyPath(), 'utf8')).trim(); } catch (e) { return null; }
    const ok = parseVersion(v) && compareVersions(v, this.installed) > 0 && fs.existsSync(path.join(this.stageRoot(), v, 'package.json'));
    if (!ok) { await this.cancel(); return null; }
    return v;
  }

  async status() {
    const feed = cleanFeedUrl(this.getFeed());
    const m = this.last && this.last.manifest;
    const available = m && compareVersions(m.version, this.installed) > 0 ? m.version : null;
    return {
      supported: this.supported(), feed: !!feed, installed: this.installed,
      checked: !!this.last, checkedAt: this.last ? this.last.at : 0,
      available, notes: available ? m.notes : '', pending: await this.pending(),
      auto: !!this.getAuto(), busy: this.busy, lastError: this.lastError
    };
  }

  async _fetchJson(url) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
    try {
      const res = await this.fetchImpl(url, ctl ? { signal: ctl.signal, headers: { accept: 'application/json' }, redirect: 'follow' } : { headers: { accept: 'application/json' } });
      if (!res || !res.ok) throw new Error('réponse ' + (res && res.status));
      const text = await res.text();
      if (text.length > MAX_MANIFEST_BYTES) throw new Error('réponse trop grande');
      return JSON.parse(text);
    } finally { if (timer) clearTimeout(timer); }
  }

  // 1. Vérifier : lit le flux. Ne télécharge rien.
  async check() {
    const feed = cleanFeedUrl(this.getFeed());
    if (!feed) { this.lastError = ''; this.last = null; return this.status(); }
    try {
      const raw = await this._fetchJson(feed);
      const v = validateManifest(raw, feed);
      if (!v.ok) throw new Error(v.message);
      this.last = { manifest: v.manifest, at: this.now() };
      this.lastError = '';
    } catch (e) {
      this.lastError = 'vérification impossible (' + (e && e.message ? e.message : 'erreur') + ')';
      this.log('Omni Gaming : ' + this.lastError);
    }
    return this.status();
  }

  async _download(manifest) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), DOWNLOAD_TIMEOUT_MS) : null;
    try {
      const res = await this.fetchImpl(manifest.url, ctl ? { signal: ctl.signal, redirect: 'follow' } : {});
      if (!res || !res.ok) throw new Error('réponse ' + (res && res.status));
      const len = Number(res.headers && res.headers.get && res.headers.get('content-length'));
      if (Number.isFinite(len) && len > MAX_ZIP_BYTES) throw new Error('fichier trop gros');
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_ZIP_BYTES) throw new Error('fichier trop gros');
      return buf;
    } finally { if (timer) clearTimeout(timer); }
  }

  // 2. Préparer : télécharge, contrôle, range. Pendant ce temps l'application reste utilisable. N'écrit que dans maj-omni/.
  async stage() {
    if (!this.supported()) return { ok: false, message: 'Cette installation ne peut pas se mettre à jour toute seule.' };
    if (this.busy) return { ok: false, message: 'Une mise à jour est déjà en préparation.' };
    this.busy = true;
    const failMsg = (m) => { this.lastError = m; this.log('Omni Gaming : ' + m); return { ok: false, message: m }; };
    let dest = '';
    try {
      const m = this.last && this.last.manifest;
      if (!m || compareVersions(m.version, this.installed) <= 0) return { ok: false, message: 'Aucune nouvelle version à préparer.' };
      if ((await this.pending()) === m.version) return { ok: true, message: 'La version ' + m.version + ' est déjà prête : elle s\'installera au prochain démarrage.' };

      let buf;
      try { buf = await this._download(m); } catch (e) { return failMsg('téléchargement impossible (' + (e && e.message ? e.message : 'erreur') + ')'); }
      if (buf.length !== m.size) return failMsg('le fichier téléchargé n\'a pas la taille annoncée : mise à jour refusée.');
      if (crypto.createHash('sha256').update(buf).digest('hex') !== m.sha256) return failMsg('l\'empreinte SHA-256 du fichier ne correspond pas : mise à jour refusée.');

      let entries;
      try { entries = readZip(buf); } catch (e) { return failMsg('fichier de mise à jour illisible (' + (e && e.message ? e.message : 'erreur') + ')'); }
      const files = this._plan(entries);
      if (!files.ok) return failMsg(files.message);
      const pkg = files.list.find(f => f.rel === 'package.json');
      let meta;
      try { meta = JSON.parse(pkg.data.toString('utf8')); } catch (e) { return failMsg('le package.json de la mise à jour est illisible.'); }
      if (!meta || meta.name !== this.packageName) return failMsg('ce fichier n\'est pas une version d\'Omni Gaming : mise à jour refusée.');
      if (meta.version !== m.version) return failMsg('la version du fichier (' + meta.version + ') n\'est pas celle annoncée (' + m.version + ').');
      if (!files.list.some(f => f.rel === 'src/main.js')) return failMsg('la mise à jour est incomplète (src/main.js manque).');

      // Écriture : dans un dossier de travail, puis renommé d'un coup ; le repère « prêt » n'est écrit qu'à la fin.
      const root = this.stageRoot();
      dest = path.join(root, m.version);
      const work = path.join(root, '.travail-' + m.version);
      await fsp.rm(work, { recursive: true, force: true });
      await fsp.rm(dest, { recursive: true, force: true });
      for (const f of files.list) {
        const target = path.join(work, ...f.rel.split('/'));
        await fsp.mkdir(path.dirname(target), { recursive: true });
        await fsp.writeFile(target, f.data);
      }
      await fsp.rename(work, dest);
      await fsp.writeFile(this.readyPath(), m.version + '\n', 'utf8');
      this.lastError = '';
      this.log('Omni Gaming : version ' + m.version + ' préparée (' + files.list.length + ' fichiers), installation au prochain démarrage');
      return { ok: true, message: 'Omni Gaming ' + m.version + ' est téléchargé et prêt : il s\'installera tout seul au prochain démarrage (quelques secondes).' };
    } catch (e) {
      return failMsg('préparation impossible (' + (e && e.message ? e.message : 'erreur') + ')');
    } finally {
      this.busy = false;
    }
  }

  // Liste des fichiers à écrire : chemins nettoyés, dossier d'enveloppe retiré, interdits ignorés ou refusés.
  _plan(entries) {
    const cleaned = [];
    for (const e of entries) {
      const rel = safeRelPath(e.name);
      if (!rel) return { ok: false, message: 'la mise à jour contient un chemin de fichier refusé (« ' + String(e.name).slice(0, 80) + ' »).' };
      cleaned.push({ rel, data: e.data });
    }
    // Dossier d'enveloppe : si package.json n'est pas à la racine, on retire le préfixe commun du plus proche.
    const pk = cleaned.filter(f => f.rel === 'package.json' || f.rel.endsWith('/package.json')).sort((a, b) => a.rel.length - b.rel.length)[0];
    if (!pk) return { ok: false, message: 'la mise à jour ne contient pas de package.json.' };
    const prefix = pk.rel === 'package.json' ? '' : pk.rel.slice(0, -'package.json'.length);
    const list = [];
    let total = 0;
    for (const f of cleaned) {
      if (prefix && !f.rel.startsWith(prefix)) continue;
      const rel = f.rel.slice(prefix.length);
      if (!rel) continue;
      const top = rel.split('/')[0];
      if (FORBIDDEN_TOP.has(top) || FORBIDDEN_FILES.has(rel)) continue;   // jamais livrés : on les ignore
      total += f.data.length;
      if (total > MAX_TOTAL_BYTES) return { ok: false, message: 'la mise à jour est trop volumineuse.' };
      list.push({ rel, data: f.data });
    }
    return { ok: true, list };
  }

  async cancel() {
    try { await fsp.rm(this.stageRoot(), { recursive: true, force: true }); } catch (e) { /* rien à annuler */ }
    return { ok: true, message: 'Mise à jour annulée.' };
  }

  // Tout d'un coup : vérifier puis préparer s'il y a plus récent. Utilisé par « Vérifier les mises à jour » et par la vérification automatique.
  async run() {
    const st = await this.check();
    if (!st.feed) return { ok: true, message: '', state: st };
    if (st.lastError) return { ok: false, message: st.lastError, state: st };
    if (!st.available) return { ok: true, message: 'Omni Gaming est à jour (version ' + this.installed + ').', state: st };
    if (st.pending === st.available) return { ok: true, message: 'La version ' + st.available + ' est déjà prête : elle s\'installera au prochain démarrage.', state: st };
    const r = await this.stage();
    return { ok: r.ok, message: r.message, state: await this.status() };
  }

  // Vérification discrète (démarrage, puis toutes les quelques heures) : seulement si l'option est cochée et qu'un flux est configuré.
  async autoCheck() {
    if (!this.supported() || !this.getAuto() || !cleanFeedUrl(this.getFeed())) return null;
    return this.run();
  }
}

module.exports = { AppUpdater, parseVersion, compareVersions, cleanFeedUrl, validateManifest, safeRelPath, STAGE_DIR, READY_FILE, MAX_ZIP_BYTES };
