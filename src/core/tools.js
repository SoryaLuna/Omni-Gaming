'use strict';
// Mises à jour contrôlées des outils de connexion (Legendary pour Epic, gogdl pour GOG, Nile pour Amazon).
//
// Principes :
//  - les fichiers viennent uniquement des dépôts officiels sur github.com ;
//  - chaque téléchargement est vérifié (taille + empreinte SHA-256 publiée par GitHub) ;
//  - la nouvelle version doit passer un test de démarrage (commande en lecture seule) avant d'être adoptée ;
//  - l'ancienne version est gardée pour pouvoir revenir en arrière ;
//  - seules les petites corrections (même série, ex. 0.21.1 → 0.21.2) s'installent toutes seules ;
//    une nouvelle série (ex. 0.22.0) est annoncée mais attend d'être validée dans une version d’Omni Gaming.
//
// Le dossier, le réseau, le lancement des programmes et l'horloge sont injectés : tout est testable sans Internet.

const path = require('path');
const fsp = require('fs/promises');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { JsonFile } = require('./store');

const MAX_BYTES = 100 * 1024 * 1024;
const CHECK_EVERY_MS = 24 * 3600 * 1000;
const SMOKE_TIMEOUT_MS = 60 * 1000; // ces programmes mettent quelques secondes à démarrer la première fois
const API = 'https://api.github.com/repos/';

// `validated` = la série de versions avec laquelle cette version d’Omni Gaming a été écrite.
const TOOLS = {
  legendary: {
    label: 'Legendary', usedFor: 'Epic Games', repo: 'legendary-gl/legendary',
    validated: { version: '0.21.1', tag: '0.21.1' },
    assets: {
      'win32-x64': 'legendary_windows_x64.exe', 'win32-arm64': 'legendary_windows_arm64.exe',
      'linux-x64': 'legendary_linux_x64', 'linux-arm64': 'legendary_linux_arm64'
    }
  },
  gogdl: {
    label: 'gogdl', usedFor: 'GOG', repo: 'Heroic-Games-Launcher/heroic-gogdl',
    validated: { version: '1.3.0', tag: 'v1.3.0' },
    assets: {
      'win32-x64': 'gogdl_windows_x86_64.exe', 'win32-arm64': 'gogdl_windows_arm64.exe',
      'linux-x64': 'gogdl_linux_x86_64', 'linux-arm64': 'gogdl_linux_arm64'
    }
  },
  nile: {
    label: 'Nile', usedFor: 'Amazon Games', repo: 'imLinguin/nile',
    validated: { version: '1.2.0', tag: 'v1.2.0' },
    assets: {
      'win32-x64': 'nile_windows_x86_64.exe',
      'linux-x64': 'nile_linux_x86_64', 'linux-arm64': 'nile_linux_arm64'
    }
  }
};

// Test de démarrage : on essaie dans l'ordre ; une commande qui répond sans erreur suffit.
const SMOKE_ARGS = [['--version'], ['--help']];

function parseVersion(text) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(text || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
const versionText = v => v.join('.');
function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}
// « Série » = les deux premiers nombres (0.21 pour 0.21.1).
function compareLine(a, b) {
  return a[0] !== b[0] ? (a[0] < b[0] ? -1 : 1) : (a[1] !== b[1] ? (a[1] < b[1] ? -1 : 1) : 0);
}

function defaultExec(file, args, opts) {
  return new Promise(resolve => {
    execFile(file, args, { timeout: opts.timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : -1) : 0,
        stdout: String(stdout || ''), stderr: String(stderr || ''), timedOut: !!(err && err.killed)
      });
    });
  });
}

class ToolManager {
  constructor(opts) {
    const o = opts || {};
    this.dir = o.dir;
    this.fetchImpl = o.fetchImpl || ((u, init) => fetch(u, init));
    this.exec = o.exec || defaultExec;
    this.platform = o.platform || process.platform;
    this.arch = o.arch || process.arch;
    this.log = o.log || (() => {});
    this.now = o.now || (() => Date.now());
    this.getAuto = o.getAuto || (() => true);
    this.getEnsure = o.getEnsure || (() => true);
    this.tools = o.tools || TOOLS;
    this.stateFile = new JsonFile(path.join(this.dir, 'etat.json'), () => ({ tools: {} }));
    this.queue = Promise.resolve();
    this.busy = null;
  }

  async init() {
    await this.stateFile.load();
    if (!this.stateFile.data || typeof this.stateFile.data.tools !== 'object') this.stateFile.data = { tools: {} };
  }

  platformKey() { return this.platform + '-' + this.arch; }

  _entry(name) {
    const all = this.stateFile.data.tools;
    if (!all[name]) all[name] = { current: null, previous: null, latest: null, lastCheck: null, lastError: null, heldBack: null, files: {} };
    return all[name];
  }

  _def(name) {
    const def = this.tools[name];
    if (!def) throw new Error('Outil inconnu.');
    return def;
  }

  // Ce que l'interface affiche (aucun accès réseau).
  status() {
    return Object.keys(this.tools).map(name => this._describe(name));
  }

  _describe(name) {
    const def = this.tools[name];
    const st = this._entry(name);
    const supported = !!def.assets[this.platformKey()];
    const plan = this._plan(name);
    let state = 'absent';
    if (!supported) state = 'unsupported';
    else if (st.current) state = plan.target ? 'update' : (plan.pending ? 'pending' : 'ok');
    return {
      name, label: def.label, usedFor: def.usedFor, supported, state,
      installed: st.current, previous: st.previous,
      target: plan.target, pending: plan.pending, installable: supported && !!plan.target,
      validated: def.validated.version, lastCheck: st.lastCheck, lastError: st.lastError,
      busy: this.busy === name
    };
  }

  // Quelle version peut-on installer, et quelle version attend d'être validée ?
  _plan(name) {
    const def = this._def(name);
    const st = this._entry(name);
    const validated = parseVersion(def.validated.version);
    const current = st.current ? parseVersion(st.current) : null;
    const latest = st.latest ? parseVersion(st.latest) : null;
    let target = null;
    let pending = null;
    if (latest && validated && compareLine(latest, validated) === 0 && compare(latest, validated) >= 0) {
      if (!current || compare(latest, current) > 0) target = versionText(latest);
    } else if (!current || compare(current, validated) < 0) {
      target = versionText(validated); // la version qui a servi à écrire l'application
    }
    if (latest && compareLine(latest, validated) > 0) pending = versionText(latest);
    if (target && st.heldBack === target) target = null;
    return { target, pending };
  }

  // Interroge GitHub (une requête, rien n'est installé).
  check(name) { return this._serial(name, () => this._check(name)); }

  async _check(name) {
    const def = this._def(name);
    const st = this._entry(name);
    try {
      const rel = await this._fetchRelease(def, null);
      st.latest = rel.version;
      st.lastError = null;
    } catch (e) {
      st.lastError = e.message;
      this.log('Outils : vérification de ' + def.label + ' impossible — ' + e.message);
    }
    st.lastCheck = new Date(this.now()).toISOString();
    await this.stateFile.save();
    return this._describe(name);
  }

  // Installe (ou met à jour vers) la version proposée par le plan.
  install(name) { return this._serial(name, () => this._install(name)); }

  async _install(name) {
    const def = this._def(name);
    const st = this._entry(name);
    const fail = async (message) => {
      st.lastError = message;
      this.log('Outils : ' + def.label + ' — ' + message);
      await this.stateFile.save();
      return { ok: false, message, status: this._describe(name) };
    };
    const asset = def.assets[this.platformKey()];
    if (!asset) return fail('Cet outil n\'existe pas pour ce système (' + this.platformKey() + ').');

    if (!st.latest) await this._check(name); // pas encore de renseignement : on interroge d'abord
    const plan = this._plan(name);
    if (!plan.target) {
      return { ok: true, message: def.label + ' est déjà à jour.', status: this._describe(name) };
    }
    const wantsLatest = st.latest === plan.target;
    let rel;
    try {
      rel = await this._fetchRelease(def, wantsLatest ? null : def.validated.tag);
    } catch (e) {
      return fail(e.message);
    }
    if (rel.version !== plan.target) return fail('La version trouvée (' + rel.version + ') n\'est pas celle attendue (' + plan.target + ').');
    const info = rel.assets.find(a => a && a.name === asset);
    if (!info) return fail('Le fichier ' + asset + ' est introuvable dans la version ' + rel.version + '.');
    const expectedUrl = 'https://github.com/' + def.repo + '/releases/download/';
    if (typeof info.browser_download_url !== 'string' || !info.browser_download_url.startsWith(expectedUrl)) {
      return fail('Adresse de téléchargement inattendue : téléchargement refusé.');
    }
    const m = /^sha256:([0-9a-f]{64})$/i.exec(String(info.digest || ''));
    if (!m) return fail('GitHub ne fournit pas d\'empreinte de vérification pour ce fichier : installation refusée par sécurité.');
    const digest = m[1].toLowerCase();
    if (!Number.isFinite(info.size) || info.size <= 0 || info.size > MAX_BYTES) return fail('Taille de fichier anormale : téléchargement refusé.');

    const folder = path.join(this.dir, name, rel.version);
    const finalFile = path.join(folder, asset);
    const part = finalFile + '.part';
    try {
      await fsp.mkdir(folder, { recursive: true });
      const res = await this.fetchImpl(info.browser_download_url, { headers: { 'User-Agent': 'Omni-Gaming' } });
      if (!res || !res.ok) throw new Error('Téléchargement impossible (code ' + (res && res.status) + ').');
      const announced = Number(res.headers && res.headers.get && res.headers.get('content-length'));
      if (announced > MAX_BYTES) throw new Error('Fichier anormalement gros : téléchargement arrêté.');
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length !== info.size) throw new Error('Le fichier téléchargé est incomplet.');
      const sum = crypto.createHash('sha256').update(buf).digest('hex');
      if (sum !== digest) throw new Error('L\'empreinte du fichier ne correspond pas : fichier rejeté.');
      await fsp.writeFile(part, buf, { mode: 0o755 });
      await fsp.rename(part, finalFile);
      if (this.platform !== 'win32') await fsp.chmod(finalFile, 0o755);
    } catch (e) {
      await this._removeDir(folder);
      return fail(e.message);
    }

    const smoke = await this._smoke(finalFile);
    if (!smoke.ok) {
      await this._removeDir(folder);
      if (st.current) st.heldBack = rel.version; // on ne réessaie pas en boucle une version qui ne démarre pas
      const keep = st.current ? ' L\'ancienne version (' + st.current + ') reste en place.' : '';
      return fail('La version ' + rel.version + ' ne démarre pas correctement (' + smoke.reason + ').' + keep);
    }

    const old = st.current;
    st.previous = old && old !== rel.version ? old : st.previous;
    st.current = rel.version;
    st.files[rel.version] = { file: path.join(rel.version, asset), size: info.size, sha256: digest };
    st.heldBack = null;
    st.lastError = null;
    await this._cleanup(name);
    await this.stateFile.save();
    this.log('Outils : ' + def.label + ' ' + rel.version + ' installé' + (old ? ' (remplace ' + old + ')' : '') + '.');
    return {
      ok: true,
      message: def.label + ' ' + rel.version + (old ? ' remplace la version ' + old + '.' : ' est installé.'),
      status: this._describe(name)
    };
  }

  // Revenir à la version précédente (si elle est toujours là et démarre bien).
  rollback(name) { return this._serial(name, () => this._rollback(name)); }

  async _rollback(name) {
    const def = this._def(name);
    const st = this._entry(name);
    if (!st.previous || !st.files[st.previous]) return { ok: false, message: 'Il n\'y a pas de version précédente.', status: this._describe(name) };
    const file = path.join(this.dir, name, st.files[st.previous].file);
    if (!(await this._fileOk(file, st.files[st.previous].size))) {
      return { ok: false, message: 'La version précédente n\'est plus disponible sur cet ordinateur.', status: this._describe(name) };
    }
    const smoke = await this._smoke(file);
    if (!smoke.ok) return { ok: false, message: 'La version précédente ne démarre pas non plus (' + smoke.reason + ').', status: this._describe(name) };
    const bad = st.current;
    st.current = st.previous;
    st.previous = null;
    st.heldBack = bad; // pour ne pas la réinstaller aussitôt
    await this._cleanup(name);
    await this.stateFile.save();
    this.log('Outils : retour de ' + def.label + ' à la version ' + st.current + ' (retirée : ' + bad + ').');
    return { ok: true, message: def.label + ' est revenu à la version ' + st.current + '.', status: this._describe(name) };
  }

  // Chemin à utiliser pour lancer l'outil : la version actuelle, sinon la précédente si l'actuelle est abîmée.
  async resolve(name) {
    const st = this._entry(name);
    for (const [version, fallback] of [[st.current, false], [st.previous, true]]) {
      const rec = version && st.files[version];
      if (!rec) continue;
      const file = path.join(this.dir, name, rec.file);
      if (await this._fileOk(file, rec.size)) return { ok: true, path: file, version, fallback };
    }
    return { ok: false };
  }

  // Installe les outils qui manquent (premier démarrage). Une tentative par jour au plus pour chaque outil :
  // sans Internet, on réessaie le lendemain ; le bouton « Installer » reste disponible à tout moment.
  async ensureInstalled() {
    if (!this.getEnsure()) return [];
    const done = [];
    for (const name of Object.keys(this.tools)) {
      const st = this._entry(name);
      const def = this.tools[name];
      if (st.current || !def.assets[this.platformKey()]) continue;
      const last = st.lastAutoTry ? Date.parse(st.lastAutoTry) : 0;
      if (this.now() - last < CHECK_EVERY_MS) continue;
      st.lastAutoTry = new Date(this.now()).toISOString();
      await this.stateFile.save();
      const r = await this.install(name);
      done.push({ name, ok: r.ok, message: def.label + ' : ' + (r.message || (r.ok ? 'installé.' : 'échec.')) });
    }
    return done;
  }

  // Appelé régulièrement : une vérification par jour, et seulement pour les outils déjà installés.
  async autoUpdate() {
    if (!this.getAuto()) return [];
    const done = [];
    for (const name of Object.keys(this.tools)) {
      const st = this._entry(name);
      if (!st.current) continue;
      const last = st.lastCheck ? Date.parse(st.lastCheck) : 0;
      if (this.now() - last < CHECK_EVERY_MS) continue;
      await this.check(name);
      if (this._plan(name).target) {
        const r = await this.install(name);
        done.push({ name, ok: r.ok, message: r.message });
      }
    }
    return done;
  }

  // ---------- interne ----------

  _serial(name, fn) {
    const run = async () => {
      this.busy = name;
      try { return await fn(); } finally { this.busy = null; }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  async _fetchRelease(def, tag) {
    const url = API + def.repo + '/releases/' + (tag ? 'tags/' + encodeURIComponent(tag) : 'latest');
    let res;
    try {
      res = await this.fetchImpl(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Omni-Gaming', 'X-GitHub-Api-Version': '2022-11-28' } });
    } catch (e) {
      throw new Error('Pas de connexion à GitHub pour le moment.');
    }
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) throw new Error('GitHub limite temporairement les demandes ; réessaie plus tard.');
      throw new Error('GitHub ne répond pas comme prévu (code ' + res.status + ').');
    }
    const body = await res.json();
    const v = parseVersion(body && body.tag_name);
    if (!v || body.prerelease || body.draft) throw new Error('Version inattendue : ignorée.');
    return { version: versionText(v), assets: Array.isArray(body.assets) ? body.assets : [] };
  }

  async _smoke(file) {
    let last = 'aucune réponse';
    for (const args of SMOKE_ARGS) {
      let r;
      try {
        r = await this.exec(file, args, { timeout: SMOKE_TIMEOUT_MS });
      } catch (e) {
        last = e.message || String(e);
        continue;
      }
      if (r.code === 0 && (String(r.stdout).trim() || String(r.stderr).trim())) return { ok: true };
      last = r.timedOut ? 'trop long à démarrer' : 'code de sortie ' + r.code;
    }
    return { ok: false, reason: last };
  }

  async _fileOk(file, size) {
    try {
      const s = await fsp.stat(file);
      return s.isFile() && s.size === size;
    } catch (e) {
      return false;
    }
  }

  async _removeDir(dir) {
    try { await fsp.rm(dir, { recursive: true, force: true }); } catch (e) { /* ignoré */ }
  }

  // On ne garde que la version actuelle et la précédente.
  async _cleanup(name) {
    const st = this._entry(name);
    const keep = new Set([st.current, st.previous].filter(Boolean));
    for (const v of Object.keys(st.files)) {
      if (!keep.has(v)) {
        await this._removeDir(path.join(this.dir, name, v));
        delete st.files[v];
      }
    }
  }
}

module.exports = { ToolManager, TOOLS, parseVersion, compare, compareLine, CHECK_EVERY_MS };
