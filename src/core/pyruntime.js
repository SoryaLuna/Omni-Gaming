'use strict';
// Python pour les outils de connexion sur Linux (0.38.1).
//
// Sur Linux, Legendary (Epic) et gogdl (GOG) ne sont pas des programmes « tout en un » : ce sont de petits fichiers Python qui commencent par
// « #!/usr/bin/env python3 » et demandent donc que Python 3 soit installé. Sur Windows, ce sont de vrais .exe. Sur un système Nix comme GLF-OS ou
// NixOS, « python3 » n'est pas installé d'office : le système répond « introuvable » (code de sortie 127).
//
// Ce module règle ça sans rien installer sur le système :
//  1. il cherche d'abord un Python 3.10 ou plus récent déjà présent (et qui sait faire du HTTPS) ;
//  2. sinon il télécharge le Python autonome « python-build-standalone » (dépôt officiel astral-sh sur github.com), vérifie son empreinte SHA-256,
//     le range dans le dossier des outils d'Omni Gaming (jamais ailleurs) et le teste.
//
// Le réseau, le disque et le lancement des programmes sont injectés : tout est testable sans Internet.

const path = require('path');
const fsp = require('fs/promises');
const fsc = require('fs').constants;
const crypto = require('crypto');
const zlib = require('zlib');
const { promisify } = require('util');
const { execFile } = require('child_process');
const { JsonFile } = require('./store');

const gunzip = promisify(zlib.gunzip);

const MIN_VERSION = [3, 10, 0];
const LATEST_JSON = 'https://raw.githubusercontent.com/astral-sh/python-build-standalone/latest-release/latest-release.json';
const LATEST_API = 'https://api.github.com/repos/astral-sh/python-build-standalone/releases/latest';
const DOWNLOAD = 'https://github.com/astral-sh/python-build-standalone/releases/download/';
// Les séries de Python qu'on accepte, de la préférée à la moins bonne (les outils sont fabriqués avec Python 3.13).
const MINORS = ['3.13', '3.12', '3.14', '3.11'];
const TRIPLES = { 'linux-x64': 'x86_64-unknown-linux-gnu', 'linux-arm64': 'aarch64-unknown-linux-gnu' };
const MAX_ARCHIVE = 120 * 1024 * 1024;
const MAX_UNPACKED = 700 * 1024 * 1024;
const MAX_ENTRIES = 80000;
const PROBE_TIMEOUT_MS = 30 * 1000;

// Le test de bon fonctionnement : version, et les modules dont les outils ont besoin (HTTPS, compression, JSON, hachage).
const PROBE_CODE = 'import sys,ssl,zlib,json,hashlib,ctypes;print("%d.%d.%d" % sys.version_info[:3])';

function parsePyVersion(text) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}
const versionText = v => v.join('.');

function defaultExec(file, args, opts) {
  return new Promise(resolve => {
    execFile(file, args, { timeout: (opts && opts.timeout) || PROBE_TIMEOUT_MS, env: opts && opts.env, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : -1) : 0,
        stdout: String(stdout || ''), stderr: String(stderr || ''), timedOut: !!(err && err.killed)
      });
    });
  });
}

// ---------- Python déjà présent sur le système ----------

const NAMES = ['python3', 'python3.14', 'python3.13', 'python3.12', 'python3.11', 'python3.10', 'python'];

// Endroits où Python se cache : le PATH d'abord (dans l'ordre), puis des emplacements connus (Nix, Homebrew, système).
function candidatePaths(o) {
  const env = o.env || process.env;
  const home = o.home || '';
  const dirs = [];
  for (const d of String(env.PATH || '').split(':')) if (d && path.isAbsolute(d)) dirs.push(d);
  dirs.push('/usr/bin', '/usr/local/bin', '/bin', '/run/current-system/sw/bin', '/nix/var/nix/profiles/default/bin', '/home/linuxbrew/.linuxbrew/bin');
  if (home) dirs.push(path.join(home, '.nix-profile', 'bin'), path.join(home, '.local', 'bin'));
  const user = env.USER || env.LOGNAME || '';
  if (/^[A-Za-z0-9._-]+$/.test(user)) dirs.push('/etc/profiles/per-user/' + user + '/bin', '/nix/profiles/per-user/' + user + '/bin');
  const out = [];
  const seen = new Set();
  for (const d of dirs) for (const n of NAMES) {
    const p = path.join(d, n);
    if (!seen.has(p)) { seen.add(p); out.push(p); }
  }
  return out;
}

async function isExecutableFile(p, fs) {
  try {
    const st = await (fs || fsp).stat(p);
    if (!st.isFile()) return false;
    await (fs || fsp).access(p, fsc.X_OK);
    return true;
  } catch (e) {
    return false;
  }
}

class PythonRuntime {
  // dir : dossier réservé à Python dans celui des outils.
  constructor(opts) {
    const o = opts || {};
    this.dir = o.dir;
    this.fetchImpl = o.fetchImpl || ((u, init) => fetch(u, init));
    this.exec = o.exec || defaultExec;
    this.platform = o.platform || process.platform;
    this.arch = o.arch || process.arch;
    this.env = o.env || process.env;
    this.home = o.home || require('os').homedir();
    this.log = o.log || (() => {});
    this.fs = o.fs || fsp;
    this.candidates = o.candidates || null;   // pour les tests : liste de chemins à essayer à la place de la recherche habituelle
    this.stateFile = new JsonFile(path.join(this.dir, 'etat.json'), () => ({ current: null }));
    this._finding = null;
    this._ensuring = null;
  }

  async init() {
    if (this.platform !== 'linux') return;   // ailleurs, Python n'est pas utilisé : aucun dossier n'est créé
    await this.stateFile.load();
    if (!this.stateFile.data || typeof this.stateFile.data !== 'object') this.stateFile.data = { current: null };
  }

  platformKey() { return this.platform + '-' + this.arch; }
  supported() { return this.platform === 'linux' && !!TRIPLES[this.platformKey()]; }

  // Teste un Python : renvoie { path, version } s'il est assez récent et complet, sinon null (la raison est gardée dans this.lastProbeFailure).
  async probe(file) {
    this.lastProbeFailure = '';
    let r;
    try { r = await this.exec(file, ['-c', PROBE_CODE], { timeout: PROBE_TIMEOUT_MS, env: this._cleanEnv() }); } catch (e) { this.lastProbeFailure = String(e && e.message || e).slice(0, 160); return null; }
    if (!r || r.code !== 0) {
      const line = String((r && r.stderr) || '').split(/\r?\n/).map(x => x.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).filter(Boolean).pop() || '';
      this.lastProbeFailure = 'code de sortie ' + (r && r.code) + (line ? ' ; le système dit : « ' + line.slice(0, 160) + ' »' : '');
      return null;
    }
    const v = parsePyVersion(r.stdout);
    if (!v || cmp(v, MIN_VERSION) < 0) { this.lastProbeFailure = 'version trop ancienne (' + String(r.stdout).trim().slice(0, 20) + ')'; return null; }
    return { path: file, version: versionText(v) };
  }

  // Un Python lancé par Omni ne doit pas hériter des réglages Python de l'environnement (PYTHONHOME, PYTHONPATH…).
  _cleanEnv() {
    const e = Object.assign({}, this.env);
    for (const k of ['PYTHONHOME', 'PYTHONPATH', 'PYTHONSTARTUP', 'PYTHONINSPECT', 'PYTHONUSERBASE']) delete e[k];
    return e;
  }

  // Python déjà installé sur le système ? (rien n'est téléchargé)
  async findSystem() {
    if (this.platform !== 'linux') return null;
    for (const p of (this.candidates || candidatePaths({ env: this.env, home: this.home }))) {
      if (!(await isExecutableFile(p, this.fs))) continue;
      const found = await this.probe(p);
      if (found) return Object.assign(found, { source: 'system' });
    }
    return null;
  }

  // Python téléchargé par Omni Gaming, s'il est toujours là et fonctionne.
  async findDownloaded() {
    const cur = this.stateFile.data && this.stateFile.data.current;
    if (!cur || typeof cur.bin !== 'string') return null;
    const file = path.join(this.dir, cur.bin);
    if (!(await isExecutableFile(file, this.fs))) return null;
    const found = await this.probe(file);
    return found ? Object.assign(found, { source: 'downloaded' }) : null;
  }

  // Le Python à utiliser (système d'abord, puis celui d'Omni) ; null si aucun. Rien n'est téléchargé.
  find() {
    if (!this._finding) this._finding = (async () => (await this.findSystem()) || (await this.findDownloaded()))().finally(() => { this._finding = null; });
    return this._finding;
  }

  // Comme find(), et télécharge Python s'il n'y en a pas. Une seule installation à la fois. Lève une erreur au message lisible.
  ensure() {
    if (!this._ensuring) this._ensuring = this._ensure().finally(() => { this._ensuring = null; });
    return this._ensuring;
  }

  async _ensure() {
    const have = await this.find();
    if (have) return have;
    return this.download();
  }

  // Le Python d'Omni Gaming (celui qu'il a téléchargé), même si le système en a un : sert quand celui du système ne convient pas.
  ensureOwn() {
    return (async () => (await this.findDownloaded()) || this.download())();
  }

  // Télécharge et installe Python (même si un Python système existe : sert quand celui-là a échoué).
  download() {
    if (!this._downloading) this._downloading = this._download().finally(() => { this._downloading = null; });
    return this._downloading;
  }

  async _download() {
    if (!this.supported()) throw new Error('Python autonome indisponible pour ce système (' + this.platformKey() + ').');
    const triple = TRIPLES[this.platformKey()];
    const tag = await this._latestTag();
    const sums = await this._getText(DOWNLOAD + tag + '/SHA256SUMS', 'la liste des empreintes');
    const pick = pickArchive(sums, triple, tag);
    if (!pick) throw new Error('Aucun Python adapté à ce système dans la version ' + tag + '.');
    this.log('Python : téléchargement de ' + pick.version + ' (version ' + tag + ', Python autonome officiel, pour les outils Epic et GOG).');

    const url = DOWNLOAD + tag + '/' + encodeURIComponent(pick.name);
    let buf;
    try {
      const res = await this.fetchImpl(url, { headers: { 'User-Agent': 'Omni-Gaming' } });
      if (!res || !res.ok) throw new Error('code ' + (res && res.status));
      const announced = Number(res.headers && res.headers.get && res.headers.get('content-length'));
      if (announced > MAX_ARCHIVE) throw new Error('fichier anormalement gros');
      buf = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      throw new Error('Le téléchargement de Python a échoué (' + (e && e.message ? e.message : e) + ').');
    }
    if (buf.length > MAX_ARCHIVE) throw new Error('Le fichier de Python est anormalement gros : téléchargement refusé.');
    const sum = crypto.createHash('sha256').update(buf).digest('hex');
    if (sum !== pick.sha256) throw new Error('L\'empreinte du fichier de Python ne correspond pas : fichier rejeté.');

    const slug = pick.version + '+' + tag;
    const finalDir = path.join(this.dir, slug);
    const part = path.join(this.dir, '.part-' + process.pid + '-' + Date.now());
    try {
      await this.fs.mkdir(this.dir, { recursive: true });
      const tar = await gunzip(buf, { maxOutputLength: MAX_UNPACKED });
      await extractTar(tar, part, { skip: skipPythonPath, fs: this.fs });
      await this.fs.rm(finalDir, { recursive: true, force: true });
      await this.fs.rename(part, finalDir);
    } catch (e) {
      await this._remove(part);
      throw new Error('Python n\'a pas pu être installé (' + (e && e.message ? e.message : e) + ').');
    }

    const bin = path.join(slug, 'python', 'bin', 'python3');
    const found = await this.probe(path.join(this.dir, bin));
    if (!found) {
      await this._remove(finalDir);
      throw new Error('Le Python téléchargé ne démarre pas sur ce système' + (this.lastProbeFailure ? ' (' + this.lastProbeFailure + ')' : '') + '.');
    }
    this.stateFile.data.current = { version: pick.version, tag, bin };
    await this.stateFile.save();
    await this._cleanup(slug);
    this.log('Python : ' + pick.version + ' installé pour les outils (dans le dossier des outils d\'Omni Gaming).');
    return Object.assign(found, { source: 'downloaded' });
  }

  async _latestTag() {
    const bad = () => new Error('Impossible de savoir quelle est la dernière version de Python autonome (pas de connexion à GitHub ?).');
    for (const [url, pick] of [[LATEST_JSON, j => j && j.tag], [LATEST_API, j => j && j.tag_name]]) {
      try {
        const res = await this.fetchImpl(url, { headers: { 'User-Agent': 'Omni-Gaming', Accept: 'application/json' } });
        if (!res || !res.ok) continue;
        const tag = String(pick(await res.json()) || '');
        if (/^\d{8}$/.test(tag)) return tag;
      } catch (e) { /* on essaie l'autre adresse */ }
    }
    throw bad();
  }

  async _getText(url, what) {
    let res;
    try { res = await this.fetchImpl(url, { headers: { 'User-Agent': 'Omni-Gaming' } }); } catch (e) { throw new Error('Pas de connexion à GitHub pour récupérer ' + what + '.'); }
    if (!res || !res.ok) throw new Error('GitHub ne donne pas ' + what + ' (code ' + (res && res.status) + ').');
    const text = await res.text();
    if (String(text).length > 8 * 1024 * 1024) throw new Error('Réponse anormalement grosse pour ' + what + '.');
    return String(text);
  }

  async _remove(p) {
    try { await this.fs.rm(p, { recursive: true, force: true }); } catch (e) { /* ignoré */ }
  }

  // On ne garde que la version actuelle.
  async _cleanup(keepSlug) {
    let names = [];
    try { names = await this.fs.readdir(this.dir); } catch (e) { return; }
    for (const n of names) {
      if (n === keepSlug || n === 'etat.json' || n === 'etat.json.tmp') continue;
      if (/^\d+\.\d+\.\d+\+\d{8}$/.test(n) || /^\.part-/.test(n)) await this._remove(path.join(this.dir, n));
    }
  }
}

// Dans la liste des empreintes (« empreinte  nom-du-fichier » par ligne), le meilleur Python pour ce système.
function pickArchive(sumsText, triple, tag) {
  const esc = s => s.replace(/[.+*?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('^cpython-(\\d+\\.\\d+)\\.(\\d+)\\+' + esc(tag) + '-' + esc(triple) + '-install_only_stripped\\.tar\\.gz$');
  let best = null;
  for (const line of String(sumsText).split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(\S+)\s*$/.exec(line);
    if (!m) continue;
    const f = re.exec(m[2]);
    if (!f) continue;
    const rank = MINORS.indexOf(f[1]);
    if (rank < 0) continue;
    const patch = Number(f[2]);
    if (!best || rank < best.rank || (rank === best.rank && patch > best.patch)) {
      best = { rank, patch, name: m[2], sha256: m[1].toLowerCase(), version: f[1] + '.' + f[2] };
    }
  }
  return best;
}

// On n'a pas besoin des tests, des outils de développement ni de pip : l'installation reste petite et rapide.
function skipPythonPath(rel) {
  const seg = rel.split('/');
  if (seg.length >= 2 && (seg[1] === 'include' || seg[1] === 'share')) return true;
  if (seg.length >= 3 && seg[1] === 'lib' && /^(tcl|tk|itcl|thread|tix)/i.test(seg[2])) return true;
  for (const s of seg.slice(1)) {
    if (s === 'test' || s === 'tests' || s === 'idlelib' || s === 'tkinter' || s === 'turtledemo' || s === 'lib2to3' || s === 'ensurepip' || s === 'site-packages' || s === '__pycache__') return true;
    if (/^config-\d/.test(s)) return true;
  }
  return false;
}

// ---------- Extraction d'une archive tar (sans programme extérieur), avec garde-fous ----------

function cstr(buf, start, len) {
  const slice = buf.subarray(start, start + len);
  const z = slice.indexOf(0);
  return slice.subarray(0, z < 0 ? slice.length : z).toString('utf8');
}
function octal(buf, start, len) {
  // Nombre très grand : codé en binaire (bit de poids fort levé).
  if (buf[start] & 0x80) {
    let n = 0;
    for (let i = start + 1; i < start + len; i++) n = n * 256 + buf[i];
    return n;
  }
  const t = cstr(buf, start, len).trim();
  return t ? parseInt(t, 8) : 0;
}
function headerChecksumOk(hdr) {
  const stored = octal(hdr, 148, 8);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += (i >= 148 && i < 156) ? 32 : hdr[i];
  return sum === stored;
}
// Enregistrements « pax » : « longueur clé=valeur\n ».
function parsePax(data) {
  const out = {};
  let i = 0;
  while (i < data.length) {
    const sp = data.indexOf(0x20, i);
    if (sp < 0) break;
    const len = parseInt(data.subarray(i, sp).toString('utf8'), 10);
    if (!Number.isFinite(len) || len <= 0 || i + len > data.length) break;
    const rec = data.subarray(sp + 1, i + len - 1).toString('utf8');
    const eq = rec.indexOf('=');
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    i += len;
  }
  return out;
}
// Chemin relatif sûr à l'intérieur de l'archive : pas absolu, pas de « .. ». Renvoie '' si le chemin est refusé.
function safeRel(name) {
  let n = String(name || '').replace(/\\/g, '/');
  if (!n || n.includes('\0') || n.startsWith('/') || /^[A-Za-z]:/.test(n)) return '';
  const parts = [];
  for (const s of n.split('/')) {
    if (!s || s === '.') continue;
    if (s === '..') return '';
    parts.push(s);
  }
  return parts.join('/');
}

async function extractTar(tar, destDir, opts) {
  const o = opts || {};
  const fs = o.fs || fsp;
  const skip = o.skip || (() => false);
  const root = path.resolve(destDir);
  await fs.mkdir(root, { recursive: true });
  const realRoot = await fs.realpath(root);
  const goodDirs = new Set([root]);
  let off = 0;
  let entries = 0;
  let total = 0;
  let longName = null;
  let longLink = null;
  let pax = {};

  const inside = p => p === root || p.startsWith(root + path.sep);
  // On vérifie que le dossier parent, une fois « déplié » (liens compris), est bien dans le dossier d'installation.
  const ensureParent = async dir => {
    if (goodDirs.has(dir)) return;
    await fs.mkdir(dir, { recursive: true });
    const real = await fs.realpath(dir);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new Error('chemin hors du dossier d\'installation');
    goodDirs.add(dir);
  };

  while (off + 512 <= tar.length) {
    const hdr = tar.subarray(off, off + 512);
    if (hdr.every(b => b === 0)) break;
    if (!headerChecksumOk(hdr)) throw new Error('archive abîmée');
    const size = octal(hdr, 124, 12);
    const mode = octal(hdr, 100, 8);
    const type = hdr[156] === 0 ? '0' : String.fromCharCode(hdr[156]);
    let name = cstr(hdr, 0, 100);
    const link = cstr(hdr, 157, 100);
    // Le « préfixe » du nom n'existe que dans le format POSIX (« ustar » suivi d'un zéro) ; le format GNU y met d'autres informations.
    if (cstr(hdr, 257, 6) === 'ustar') {
      const prefix = cstr(hdr, 345, 155);
      if (prefix) name = prefix + '/' + name;
    }
    off += 512;
    if (!Number.isFinite(size) || size < 0 || off + size > tar.length) throw new Error('archive tronquée');
    const data = tar.subarray(off, off + size);
    off += Math.ceil(size / 512) * 512;

    if (type === 'L') { longName = cstr(data, 0, data.length); continue; }
    if (type === 'K') { longLink = cstr(data, 0, data.length); continue; }
    if (type === 'x') { pax = Object.assign(pax, parsePax(data)); continue; }
    if (type === 'g') continue;

    const entryName = pax.path || longName || name;
    const entryLink = pax.linkpath || longLink || link;
    pax = {}; longName = null; longLink = null;

    if (++entries > MAX_ENTRIES) throw new Error('trop de fichiers dans l\'archive');
    total += size;
    if (total > MAX_UNPACKED) throw new Error('archive trop grosse une fois ouverte');

    const rel = safeRel(entryName);
    if (!rel) throw new Error('chemin refusé dans l\'archive');
    if (skip(rel)) continue;
    const dest = path.resolve(root, rel);
    if (!inside(dest) || dest === root) { if (dest === root) continue; throw new Error('chemin hors du dossier d\'installation'); }

    if (type === '5') { await ensureParent(dest); continue; }
    if (type === '0' || type === '7') {
      await ensureParent(path.dirname(dest));
      await fs.rm(dest, { recursive: true, force: true });
      await fs.writeFile(dest, data);
      await fs.chmod(dest, (mode & 0o777) | 0o600);
    } else if (type === '2') {
      // Lien : seulement vers un endroit du même dossier, en chemin relatif.
      if (!entryLink || path.isAbsolute(entryLink) || entryLink.includes('\0')) throw new Error('lien refusé dans l\'archive');
      const target = path.resolve(path.dirname(dest), entryLink);
      if (!inside(target) && target !== root) throw new Error('lien hors du dossier d\'installation');
      await ensureParent(path.dirname(dest));
      await fs.rm(dest, { recursive: true, force: true });
      await fs.symlink(entryLink, dest);
    } else if (type === '1') {
      // Lien dur : une copie du fichier déjà extrait.
      const srcRel = safeRel(entryLink);
      if (!srcRel) throw new Error('lien refusé dans l\'archive');
      const src = path.resolve(root, srcRel);
      if (!inside(src)) throw new Error('lien hors du dossier d\'installation');
      await ensureParent(path.dirname(dest));
      await fs.rm(dest, { recursive: true, force: true });
      try {
        await fs.copyFile(src, dest);
        await fs.chmod(dest, (mode & 0o777) | 0o600);
      } catch (e) {
        if (!(e && e.code === 'ENOENT')) throw e;   // la source n'a pas été extraite (fichier écarté) : on ignore ce lien
      }
    }
    // les autres types (périphériques, files d'attente…) sont ignorés
    if (entries % 400 === 0) await new Promise(r => setImmediate(r));
  }
  return { entries, bytes: total };
}

module.exports = { PythonRuntime, extractTar, pickArchive, skipPythonPath, candidatePaths, parsePyVersion, MIN_VERSION, MINORS, PROBE_CODE };
