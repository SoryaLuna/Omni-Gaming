'use strict';
// Mises à jour contrôlées des outils de connexion (Legendary pour Epic, gogdl pour GOG, Nile pour Amazon, Aurelia pour les téléchargements Steam).
//
// Principes :
//  - les fichiers viennent uniquement des dépôts officiels sur github.com ;
//  - chaque téléchargement est vérifié (taille + empreinte SHA-256 publiée par GitHub) ;
//  - la nouvelle version doit passer un test de démarrage (commande en lecture seule) avant d'être adoptée ;
//  - l'ancienne version est gardée pour pouvoir revenir en arrière ;
//  - 2.0.3 (demandé) : toujours la version la plus récente publiée ; la précédente est gardée pour revenir en arrière ;
//    la version « validée » (celle qui a servi à écrire Omni) ne sert que de repli.
//
// Le dossier, le réseau, le lancement des programmes et l'horloge sont injectés : tout est testable sans Internet.

const path = require('path');
const fsp = require('fs/promises');
const fsc = require('fs').constants;
const crypto = require('crypto');
const { execFile } = require('child_process');
const { JsonFile } = require('./store');
const { extractTar } = require('./pyruntime');

const MAX_BYTES = 100 * 1024 * 1024;
const CHECK_EVERY_MS = 24 * 3600 * 1000;
const SMOKE_TIMEOUT_MS = 60 * 1000; // ces programmes mettent quelques secondes à démarrer la première fois
const API = 'https://api.github.com/repos/';

// `validated` = la série de versions avec laquelle cette version d’Omni a été écrite.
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
  },
  // 1.0.2 (test) : Aurelia, client Steam sans fenêtre (celui de Heroic 3.0) : il télécharge les jeux Steam dans les bibliothèques de Steam.
  // 1.2.2 (test) : Linux aussi (binaire officiel de la même version).
  aurelia: {
    label: 'Aurelia', usedFor: 'Steam (téléchargements)', repo: 'Drackrath/Aurelia',
    validated: { version: '0.6.2', tag: 'v0.6.2' },
    assets: {
      'win32-x64': 'aurelia_windows_x86_64.exe', 'win32-arm64': 'aurelia_windows_arm64.exe',
      'linux-x64': 'aurelia_linux_x86_64', 'linux-arm64': 'aurelia_linux_arm64'
    }
  },
  // 1.2.2 (test, Linux seulement) : umu-launcher (« umu-run »), le programme qui lance un jeu Windows avec le Proton choisi, sans Steam.
  // Utilisé seulement si le système n'en a pas déjà un. « extract » : le fichier à sortir de l'archive vérifiée ; « {v} » : la version.
  umu: {
    label: 'umu-launcher', usedFor: 'Proton (Linux)', repo: 'Open-Wine-Components/umu-launcher',
    // 1.2.12 : 1.4.4. Les versions d'avant ne savent plus installer le moteur des jeux (Steam Linux Runtime) : « Digest mismatched ».
    validated: { version: '1.4.4', tag: '1.4.4' },
    assets: { 'linux-x64': 'umu-launcher-{v}-zipapp.tar' },
    extract: 'umu/umu-run',
    required: true,   // une version plus ancienne que celle-ci est remplacée tout de suite, sans attendre la vérification du jour
    onlyWhereSupported: true   // pas affiché sous Windows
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

// Dernière ligne utile d'un message (un message d'erreur Python se termine par l'erreur elle-même).
function lastLine(text) {
  const lines = String(text || '').split(/\r?\n/).map(x => x.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1].slice(0, 160) : '';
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
    // 0.38.1 : Python (système ou téléchargé) pour les outils Linux qui sont des scripts Python ; voir core/pyruntime.js.
    this.python = o.python || null;
    this.tools = o.tools || TOOLS;
    this.rename = o.rename || fsp.rename;
    this.sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    this.stateFile = new JsonFile(path.join(this.dir, 'etat.json'), () => ({ tools: {} }));
    this.queue = Promise.resolve();
    this.busy = null;
    // 1.1.1 : quand GitHub dit « trop de demandes » (403 / 429), on s'arrête pour tous les outils jusqu'à l'heure donnée par GitHub (1 h au plus tard), sans réessayer ni remplir le journal.
    this.blockedUntil = 0;
  }

  async init() {
    await this.stateFile.load();
    if (!this.stateFile.data || typeof this.stateFile.data.tools !== 'object') this.stateFile.data = { tools: {} };
    // 0.38.1 : un outil qui n'a pas pu s'installer avant cette version (Python manquant sur Linux) est réessayé dès le prochain démarrage.
    if (this.stateFile.data.schema !== 2) {
      for (const e of Object.values(this.stateFile.data.tools)) if (e && !e.current) delete e.lastAutoTry;
      this.stateFile.data.schema = 2;
      await this.stateFile.save();
    }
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
    return Object.keys(this.tools).filter(name => !this.tools[name].onlyWhereSupported || this.tools[name].assets[this.platformKey()]).map(name => this._describe(name));
  }

  _describe(name) {
    const def = this.tools[name];
    const st = this._entry(name);
    const supported = !!def.assets[this.platformKey()];
    const plan = this._plan(name);
    let state = 'absent';
    if (!supported) state = 'unsupported';
    else if (st.current) state = plan.target ? 'update' : 'ok';
    // La version mise de côté (retour en arrière, ou elle ne démarrait pas) quand elle est plus récente que celle installée.
    const held = st.heldBack && st.current && compare(parseVersion(st.heldBack), parseVersion(st.current)) > 0 ? st.heldBack : null;
    return {
      name, label: def.label, usedFor: def.usedFor, supported, state,
      installed: st.current, previous: st.previous,
      target: plan.target, held, installable: supported && !!plan.target && !(st.locked && st.current), locked: !!st.locked,
      validated: def.validated.version, lastCheck: st.lastCheck, lastError: st.lastError,
      busy: this.busy === name
    };
  }

  // Quelle version installer ? 2.0.3 (demandé) : toujours la plus récente publiée ; la version qui a servi à écrire Omni
  // ne sert plus que de repli (GitHub injoignable, ou la toute dernière ne démarre pas au premier essai).
  _plan(name) {
    const def = this._def(name);
    const st = this._entry(name);
    const validated = parseVersion(def.validated.version);
    const current = st.current ? parseVersion(st.current) : null;
    const latest = st.latest ? parseVersion(st.latest) : null;
    let best = latest && compare(latest, validated) >= 0 ? latest : validated;
    if (st.heldBack === versionText(best)) best = current ? null : validated;
    const target = best && (!current || compare(best, current) > 0) ? versionText(best) : null;
    return { target };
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
      if (!this._loggedBlock || !this.blockedUntil || this._loggedBlock !== this.blockedUntil) {
        this.log('Outils : vérification de ' + def.label + ' impossible — ' + e.message);
        if (this.blockedUntil) this._loggedBlock = this.blockedUntil;
      }
    }
    st.lastCheck = new Date(this.now()).toISOString();
    await this.stateFile.save();
    return this._describe(name);
  }

  // Installe (ou met à jour vers) la version proposée par le plan.
  install(name) {
    return this._serial(name, async () => {
      const def = this._def(name);
      const st = this._entry(name);
      if (st.locked && st.current) return { ok: false, message: def.label + ' : les mises à jour sont bloquées (réglable sur la ligne de cet outil, dans les Options).', status: this._describe(name) };
      const r = await this._install(name);
      // La toute dernière version ne s'installe pas et il n'y avait rien avant : on met celle qui a servi à écrire Omni.
      if (!r.ok && !st.current && st.latest && st.latest !== def.validated.version) {
        const safe = await this._install(name, { version: def.validated.version, tag: def.validated.tag });
        if (safe.ok) return safe;
      }
      return r;
    });
  }

  // 2.0.3 (demandé) : un seul bouton pour chercher puis installer la dernière version de chaque outil (sauf ceux bloqués).
  async updateAll() {
    const lines = [];
    for (const t of this.status()) {
      const st = this._entry(t.name);
      if (!t.supported || (st.locked && st.current)) continue;
      await this.check(t.name);
      if (st.lastError) {
        // GitHub injoignable : on le dit une fois et on s'arrête, sans le répéter pour chaque outil.
        if (this.blockedUntil > this.now() || /^Pas de connexion/.test(st.lastError)) { lines.push(st.lastError); break; }
        lines.push(t.label + ' : ' + st.lastError);
        continue;
      }
      if (!this._plan(t.name).target) continue;
      const r = await this.install(t.name);
      lines.push(r.message);
    }
    return lines;
  }

  // 1.1.3 (demandé) : bloquer (ou débloquer) les mises à jour d'un outil ; l'installation s'il manque reste possible.
  setLock(name, on) {
    return this._serial(name, async () => {
      this._def(name);
      this._entry(name).locked = on === true;
      await this.stateFile.save();
      const label = this._def(name).label;
      return { ok: true, message: on === true ? label + ' : mises à jour bloquées.' : label + ' : mises à jour de nouveau permises.', status: this._describe(name) };
    });
  }

  async _sameFile(file, size, digest) {
    try {
      if ((await fsp.stat(file)).size !== size) return false;
      return crypto.createHash('sha256').update(await fsp.readFile(file)).digest('hex') === digest;
    } catch (e) { return false; }
  }

  // 1.1.5 : sous Windows, le fichier tout juste écrit est souvent tenu quelques secondes (antivirus) : renommer donne « EPERM ».
  // On réessaie (environ 15 secondes), puis on copie le contenu ; l'empreinte est revérifiée.
  async _moveIntoPlace(part, finalFile, size, digest) {
    const waits = [200, 500, 1000, 1500, 2000, 2500, 3000, 4000];
    for (let i = 0; ; i++) {
      try { await this.rename(part, finalFile); return; }
      catch (e) {
        if (!e || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
        if (i < waits.length) { await this.sleep(waits[i]); continue; }
        try { await fsp.copyFile(part, finalFile); } catch (e2) { /* le message ci-dessous l'explique */ }
        if (await this._sameFile(finalFile, size, digest)) { await fsp.rm(part, { force: true }).catch(() => {}); return; }
        this.log('Outils : fichier bloqué (' + e.code + ') après plusieurs essais.');
        throw new Error('Windows bloque le fichier de l\'outil (souvent l\'antivirus, ou un programme resté ouvert). Redémarre l\'ordinateur, puis réessaie.');
      }
    }
  }

  async _install(name, chosen) {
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

    if (!chosen && !st.latest) await this._check(name); // pas encore de renseignement : on interroge d'abord
    const plan = chosen ? { target: chosen.version } : this._plan(name);
    if (!plan.target) {
      return { ok: true, message: def.label + ' est déjà à jour.', status: this._describe(name) };
    }
    const wantsLatest = !chosen && st.latest === plan.target;
    let rel;
    try {
      rel = await this._fetchRelease(def, chosen ? chosen.tag : wantsLatest ? null : def.validated.tag);
    } catch (e) {
      return fail(e.message);
    }
    if (rel.version !== plan.target) return fail('La version trouvée (' + rel.version + ') n\'est pas celle attendue (' + plan.target + ').');
    const assetName = asset.replace('{v}', rel.version);
    const info = rel.assets.find(a => a && a.name === assetName);
    if (!info) return fail('Le fichier ' + assetName + ' est introuvable dans la version ' + rel.version + '.');
    const expectedUrl = 'https://github.com/' + def.repo + '/releases/download/';
    if (typeof info.browser_download_url !== 'string' || !info.browser_download_url.startsWith(expectedUrl)) {
      return fail('Adresse de téléchargement inattendue : téléchargement refusé.');
    }
    const m = /^sha256:([0-9a-f]{64})$/i.exec(String(info.digest || ''));
    if (!m) return fail('GitHub ne fournit pas d\'empreinte de vérification pour ce fichier : installation refusée par sécurité.');
    const digest = m[1].toLowerCase();
    if (!Number.isFinite(info.size) || info.size <= 0 || info.size > MAX_BYTES) return fail('Taille de fichier anormale : téléchargement refusé.');

    const folder = path.join(this.dir, name, rel.version);
    let finalFile = path.join(folder, assetName);
    const part = finalFile + '.part';
    let kept = assetName;   // le fichier qu'on garde et qu'on lance
    let keptSize = info.size;
    try {
      await fsp.mkdir(folder, { recursive: true });
      // 1.1.5 : le même fichier (même empreinte) est déjà là, par exemple resté ouvert par un programme de fond : on le garde.
      if (!(await this._sameFile(finalFile, info.size, digest))) {
        const res = await this.fetchImpl(info.browser_download_url, { headers: { 'User-Agent': 'Omni-Gaming' } });
        if (!res || !res.ok) throw new Error('Téléchargement impossible (code ' + (res && res.status) + ').');
        const announced = Number(res.headers && res.headers.get && res.headers.get('content-length'));
        if (announced > MAX_BYTES) throw new Error('Fichier anormalement gros : téléchargement arrêté.');
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length !== info.size) throw new Error('Le fichier téléchargé est incomplet.');
        const sum = crypto.createHash('sha256').update(buf).digest('hex');
        if (sum !== digest) throw new Error('L\'empreinte du fichier ne correspond pas : fichier rejeté.');
        await fsp.writeFile(part, buf, { mode: 0o755 });
        await this._moveIntoPlace(part, finalFile, info.size, digest);
      }
      if (def.extract) {
        const tar = await fsp.readFile(finalFile);
        const out = path.join(folder, 'contenu');
        await extractTar(tar, out, { skip: rel2 => rel2 !== def.extract && !def.extract.startsWith(rel2 + '/') });
        kept = path.basename(def.extract);
        await fsp.rm(finalFile, { force: true });
        finalFile = path.join(folder, kept);
        await fsp.rename(path.join(out, ...def.extract.split('/')), finalFile);
        await fsp.rm(out, { recursive: true, force: true });
        keptSize = (await fsp.stat(finalFile)).size;
      }
      if (this.platform !== 'win32') await fsp.chmod(finalFile, 0o755);
    } catch (e) {
      await this._removeDir(folder);
      return fail(e.message);
    }

    let smoke = await this._smoke(finalFile);
    let launch = null;
    if (!smoke.ok && this.platform === 'linux' && this.python && await this._isPythonScript(finalFile)) {
      // 0.38.1 : sur Linux, Legendary et gogdl sont des scripts Python. Sans « python3 » sur le système (GLF-OS, NixOS…), le système répond
      // « introuvable » (code 127) : on les lance alors avec un Python trouvé ou téléchargé par Omni.
      this.log('Outils : ' + def.label + ' est un script Python et ne démarre pas tout seul (' + smoke.reason + (smoke.detail ? ' ; le système dit : « ' + smoke.detail + ' »' : '') + ') : essai avec un Python.');
      const via = await this._viaPython(finalFile);
      if (via.ok) { smoke = { ok: true }; launch = via; } else smoke = { ok: false, message: via.message };
    }
    if (!smoke.ok) {
      await this._removeDir(folder);
      if (st.current) st.heldBack = rel.version; // on ne réessaie pas en boucle une version qui ne démarre pas
      const keep = st.current ? ' L\'ancienne version (' + st.current + ') reste en place.' : '';
      const why = smoke.message || ('La version ' + rel.version + ' ne démarre pas correctement (' + smoke.reason + (smoke.detail ? ' ; le système dit : « ' + smoke.detail + ' »' : '') + ').');
      return fail(why + keep);
    }

    const old = st.current;
    st.previous = old && old !== rel.version ? old : st.previous;
    st.current = rel.version;
    st.files[rel.version] = { file: path.join(rel.version, kept), size: keptSize, sha256: digest };
    if (launch) { st.files[rel.version].launcher = path.join(rel.version, kept + '.sh'); st.files[rel.version].python = launch.python; }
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

  // 2.0.1 (demandé) : les versions publiées sur GitHub, pour en choisir une (la plus récente, ou une plus ancienne).
  // Seules celles qui ont un fichier vérifiable pour cet ordinateur sont proposées.
  versions(name) { return this._serial(name, () => this._versions(name)); }

  async _versions(name) {
    const def = this._def(name);
    const st = this._entry(name);
    const asset = def.assets[this.platformKey()];
    if (!asset) return { ok: false, message: 'Cet outil n\'existe pas pour ce système (' + this.platformKey() + ').' };
    let body;
    try {
      body = await this._github(API + def.repo + '/releases?per_page=30');
    } catch (e) {
      return { ok: false, message: e.message };
    }
    const prefix = 'https://github.com/' + def.repo + '/releases/download/';
    const list = [];
    for (const r of Array.isArray(body) ? body : []) {
      const v = parseVersion(r && r.tag_name);
      if (!v || r.prerelease || r.draft) continue;
      const file = asset.replace('{v}', versionText(v));
      const info = (Array.isArray(r.assets) ? r.assets : []).find(a => a && a.name === file);
      if (!info || !/^sha256:[0-9a-f]{64}$/i.test(String(info.digest || '')) || !String(info.browser_download_url || '').startsWith(prefix)) continue;
      if (!(info.size > 0 && info.size <= MAX_BYTES)) continue;
      list.push({ version: versionText(v), v, tag: String(r.tag_name), date: String(r.published_at || '').slice(0, 10) });
    }
    list.sort((a, b) => compare(b.v, a.v));
    const kept = list.slice(0, 12);
    this.lists = this.lists || {};
    this.lists[name] = kept;
    return {
      ok: true,
      versions: kept.map((x, i) => ({ version: x.version, date: x.date, installed: x.version === st.current, latest: i === 0 }))
    };
  }

  // Installer la version choisie. Une version plus ancienne que la dernière bloque les mises à jour automatiques, pour la garder.
  installVersion(name, version) {
    return this._serial(name, async () => {
      const def = this._def(name);
      const st = this._entry(name);
      let list = this.lists && this.lists[name];
      if (!list) { await this._versions(name); list = this.lists && this.lists[name]; }
      const chosen = (list || []).find(x => x.version === version);
      if (!chosen) return { ok: false, message: 'Cette version n\'est pas proposée.', status: this._describe(name) };
      if (st.current === chosen.version) return { ok: true, message: def.label + ' ' + chosen.version + ' est déjà installé.', status: this._describe(name) };
      const r = await this._install(name, chosen);
      if (r.ok && st.current === chosen.version) {
        const older = compare(chosen.v, list[0].v) < 0;
        st.locked = older;
        await this.stateFile.save();
        if (older) r.message += ' Les mises à jour de cet outil sont bloquées pour garder cette version.';
        r.status = this._describe(name);
      }
      return r;
    });
  }

  // Revenir à la version précédente (si elle est toujours là et démarre bien).
  rollback(name) { return this._serial(name, () => this._rollback(name)); }

  async _rollback(name) {
    const def = this._def(name);
    const st = this._entry(name);
    if (!st.previous || !st.files[st.previous]) return { ok: false, message: 'Il n\'y a pas de version précédente.', status: this._describe(name) };
    const prev = st.files[st.previous];
    const file = path.join(this.dir, name, prev.file);
    if (!(await this._fileOk(file, prev.size))) {
      return { ok: false, message: 'La version précédente n\'est plus disponible sur cet ordinateur.', status: this._describe(name) };
    }
    const smoke = await this._smoke(prev.launcher ? path.join(this.dir, name, prev.launcher) : file);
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
  // Un outil lancé avec Python (0.38.1) passe par son lanceur ; si le Python qu'il utilise a disparu, la version est écartée.
  async resolve(name) {
    const st = this._entry(name);
    for (const [version, fallback] of [[st.current, false], [st.previous, true]]) {
      const rec = version && st.files[version];
      if (!rec) continue;
      const file = path.join(this.dir, name, rec.file);
      if (!(await this._fileOk(file, rec.size))) continue;
      if (rec.launcher) {
        const launcher = path.join(this.dir, name, rec.launcher);
        if (await this._executable(launcher) && await this._executable(rec.python)) return { ok: true, path: launcher, version, fallback, python: rec.python };
        continue;
      }
      return { ok: true, path: file, version, fallback };
    }
    return { ok: false };
  }

  async _executable(file) {
    try { await fsp.access(String(file || ''), fsc.X_OK); return true; } catch (e) { return false; }
  }

  // Un outil lancé avec Python dont le lanceur ou le Python a disparu (Python du système désinstallé, dossier effacé) : on refait le lanceur.
  repair(name) { return this._serial(name, () => this._repair(name)); }

  async _repair(name) {
    const def = this._def(name);
    const st = this._entry(name);
    const rec = st.current && st.files[st.current];
    if (!rec || !rec.launcher || !this.python) return { ok: false, message: 'Rien à réparer.' };
    const file = path.join(this.dir, name, rec.file);
    if (!(await this._fileOk(file, rec.size))) return { ok: false, message: def.label + ' : le fichier de l\'outil est abîmé ou absent ; utilise « Installer ».' };
    const via = await this._viaPython(file);
    if (!via.ok) {
      st.lastError = via.message;
      await this.stateFile.save();
      this.log('Outils : réparation de ' + def.label + ' impossible — ' + via.message);
      return { ok: false, message: via.message };
    }
    rec.launcher = path.join(st.current, path.basename(via.launcher));
    rec.python = via.python;
    st.lastError = null;
    await this.stateFile.save();
    this.log('Outils : ' + def.label + ' remis en marche avec Python (' + via.python + ').');
    return { ok: true, message: def.label + ' est de nouveau prêt.' };
  }

  // Installe les outils qui manquent (premier démarrage). Une tentative par jour au plus pour chaque outil :
  // sans Internet, on réessaie le lendemain ; le bouton « Installer » reste disponible à tout moment.
  async ensureInstalled() {
    if (!this.getEnsure()) return [];
    const done = [];
    for (const name of Object.keys(this.tools)) {
      const st = this._entry(name);
      const def = this.tools[name];
      // 0.38.1 : un outil lancé avec Python dont le Python a disparu est remis en marche (une tentative par jour au plus).
      const rec = st.current && st.files[st.current];
      if (rec && rec.launcher && this.python && !(await this.resolve(name)).ok) {
        const lastTry = st.lastRepair ? Date.parse(st.lastRepair) : 0;
        if (this.now() - lastTry >= CHECK_EVERY_MS) {
          st.lastRepair = new Date(this.now()).toISOString();
          await this.stateFile.save();
          const r = await this.repair(name);
          done.push({ name, ok: r.ok, message: def.label + ' : ' + r.message });
        }
        continue;
      }
      if (def.required && st.current) {
        const r = await this.requireMinimum(name);
        if (r) done.push({ name, ok: r.ok, message: r.message });
        continue;
      }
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

  // 1.2.12 : un outil obligatoire plus ancien que la version validée est remplacé tout de suite (au démarrage, ou juste avant de s'en servir).
  // Sans réseau, on réessaie au bout d'une heure ; en attendant, l'ancienne version reste là. Renvoie null quand il n'y a rien à faire.
  async requireMinimum(name) {
    const def = this._def(name);
    const st = this._entry(name);
    const current = st.current ? parseVersion(st.current) : null;
    if (!current || st.locked || !this.getEnsure() || !def.assets[this.platformKey()]) return null;
    if (compare(current, parseVersion(def.validated.version)) >= 0) return null;
    if (st.lastRequired && this.now() - Date.parse(st.lastRequired) < 3600 * 1000) return null;
    st.lastRequired = new Date(this.now()).toISOString();
    await this.stateFile.save();
    return this.install(name);
  }

  // Appelé régulièrement : une vérification par jour, et seulement pour les outils déjà installés.
  async autoUpdate() {
    if (!this.getAuto()) return [];
    const done = [];
    for (const name of Object.keys(this.tools)) {
      const st = this._entry(name);
      if (!st.current || st.locked) continue;   // 1.1.3 : mises à jour bloquées pour cet outil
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
    const body = await this._github(API + def.repo + '/releases/' + (tag ? 'tags/' + encodeURIComponent(tag) : 'latest'));
    const v = parseVersion(body && body.tag_name);
    if (!v || body.prerelease || body.draft) throw new Error('Version inattendue : ignorée.');
    return { version: versionText(v), assets: Array.isArray(body.assets) ? body.assets : [] };
  }

  async _github(url) {
    if (this.blockedUntil && this.now() < this.blockedUntil) throw new Error('GitHub limite temporairement les demandes ; réessaie plus tard.');
    let res;
    try {
      res = await this.fetchImpl(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Omni-Gaming', 'X-GitHub-Api-Version': '2022-11-28' } });
    } catch (e) {
      throw new Error('Pas de connexion à GitHub pour le moment.');
    }
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) {
        // L'en-tête x-ratelimit-reset (secondes) ou retry-after dit quand GitHub reprend ; sans réponse claire : une heure.
        let wait = 3600 * 1000;
        try {
          const h = res.headers && typeof res.headers.get === 'function' ? res.headers : null;
          const reset = h ? Number(h.get('x-ratelimit-reset')) : NaN;
          const retry = h ? Number(h.get('retry-after')) : NaN;
          if (Number.isFinite(retry) && retry > 0) wait = retry * 1000;
          else if (Number.isFinite(reset) && reset > 0) wait = reset * 1000 - this.now();
        } catch (e) { /* une heure */ }
        this.blockedUntil = this.now() + Math.min(Math.max(wait, 60 * 1000), 3600 * 1000);
        throw new Error('GitHub limite temporairement les demandes ; réessaie plus tard.');
      }
      throw new Error('GitHub ne répond pas comme prévu (code ' + res.status + ').');
    }
    return res.json();
  }

  async _smoke(file) {
    let last = 'aucune réponse';
    let detail = '';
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
      detail = lastLine(r.stderr) || lastLine(r.stdout);
    }
    return { ok: false, reason: last, detail };
  }

  // Un script Python commence par « #!/usr/bin/env python3 » (c'est le cas de Legendary et de gogdl sur Linux).
  async _isPythonScript(file) {
    let fh = null;
    try {
      fh = await fsp.open(file, 'r');
      const b = Buffer.alloc(200);
      const { bytesRead } = await fh.read(b, 0, 200, 0);
      const first = b.subarray(0, bytesRead).toString('latin1').split('\n')[0];
      return first.startsWith('#!') && /python/i.test(first);
    } catch (e) {
      return false;
    } finally {
      if (fh) await fh.close().catch(() => {});
    }
  }

  // Lanceur : un petit fichier qui appelle Python avec le chemin complet, au lieu de compter sur « python3 » dans le PATH.
  _launcherText(python, file) {
    const q = t => "'" + String(t).replace(/'/g, "'\\''") + "'";
    return '#!/bin/sh\n# Écrit par Omni : lance cet outil avec Python sans dépendre du PATH.\n' +
      'unset PYTHONHOME PYTHONPATH PYTHONSTARTUP PYTHONINSPECT PYTHONUSERBASE\n' +
      // Dans une AppImage, les bibliothèques d'Omni ne doivent pas être imposées à Python : on les retire de LD_LIBRARY_PATH.
      'if [ -n "$APPDIR" ] && [ -n "$LD_LIBRARY_PATH" ]; then\n' +
      '  _omni_new=""; _omni_ifs=$IFS; IFS=:\n' +
      '  for _omni_d in $LD_LIBRARY_PATH; do\n' +
      '    case "$_omni_d" in "$APPDIR"|"$APPDIR"/*) ;; *) _omni_new="${_omni_new:+$_omni_new:}$_omni_d" ;; esac\n' +
      '  done\n' +
      '  IFS=$_omni_ifs\n' +
      '  if [ -n "$_omni_new" ]; then export LD_LIBRARY_PATH="$_omni_new"; else unset LD_LIBRARY_PATH; fi\n' +
      'fi\n' +
      'exec ' + q(python) + ' ' + q(file) + ' "$@"\n';
  }

  // L'outil ne démarre pas tout seul : on le lance avec un Python (celui du système, sinon celui qu'Omni télécharge). Renvoie
  // { ok, launcher, python } ou { ok: false, message }.
  async _viaPython(file) {
    const launcher = file + '.sh';
    const attempt = async py => {
      await fsp.writeFile(launcher, this._launcherText(py.path, file), { mode: 0o755 });
      await fsp.chmod(launcher, 0o755);
      const s = await this._smoke(launcher);
      return s.ok ? { ok: true, launcher, python: py.path } : { ok: false, reason: s.reason, detail: s.detail };
    };
    const why = r => r.reason + (r.detail ? ' ; le système dit : « ' + r.detail + ' »' : '');
    let lastFail = null;
    let found = null;
    try { found = await this.python.find(); } catch (e) { found = null; }
    if (found) {
      lastFail = await attempt(found);
      if (lastFail.ok) return lastFail;
      this.log('Outils : lancement avec Python ' + found.version + ' (' + (found.source === 'system' ? 'celui du système' : 'celui d\'Omni') + ') impossible — ' + why(lastFail));
    }
    if (!found || found.source === 'system') {
      let own;
      try { own = await this.python.ensureOwn(); } catch (e) {
        return { ok: false, message: 'Cet outil a besoin de Python, et Omni n\'a pas pu en préparer un : ' + (e && e.message ? e.message : e) };
      }
      const r = await attempt(own);
      if (r.ok) return r;
      lastFail = r;
    }
    return { ok: false, message: 'Cet outil a besoin de Python, qui ne démarre pas correctement sur ce système (' + why(lastFail) + ').' };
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

module.exports = { ToolManager, TOOLS, parseVersion, compare, CHECK_EVERY_MS };
