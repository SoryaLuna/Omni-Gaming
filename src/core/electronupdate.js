'use strict';
// Mise à jour d'Electron, le moteur de l'application. Chromium (l'affichage des pages) en fait partie : mettre
// Electron à jour met aussi Chromium à jour.
//
// Principes :
//  - Electron est un composant téléchargé par npm dans le dossier de l'application. Il ne peut pas être remplacé
//    pendant que l'application tourne (Windows verrouille ses fichiers) : l'application prépare donc la mise à jour
//    en écrivant un petit fichier « maj-electron.txt » (juste un numéro de version), et c'est Demarrer.bat qui
//    l'installe au prochain lancement, avant d'ouvrir l'application. Si l'installation échoue, Demarrer.bat revient
//    à la version qui fonctionnait.
//  - seules les mises à jour de la même série (ex. 45.5.0 → 45.6.0) sont proposées : une nouvelle série
//    (ex. 46) peut changer des comportements et n'est pas testée avec cette version d'Omni Gaming ;
//  - la version vient du registre officiel de npm (https://registry.npmjs.org), jamais d'ailleurs ;
//  - uniquement pour une installation lancée avec Demarrer.bat / demarrer.sh (pas pour un .exe empaqueté).
//
// Le réseau, le dossier et l'horloge sont injectés : tout est testable sans Internet.

const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');

const TAGS_URL = 'https://registry.npmjs.org/-/package/electron/dist-tags';
const FLAG_NAME = 'maj-electron.txt';
const PREP_DIR = 'maj-electron-prep';   // Electron déjà téléchargé et rangé pendant que l'application tourne (Demarrer.bat n'a plus qu'à le mettre en place)
const PREP_TIMEOUT_MS = 20 * 60 * 1000;
const STABLE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,4})$/;   // version stable seulement : pas de « beta », « alpha », « nightly »
const MAX_BYTES = 200 * 1024;
const TIMEOUT_MS = 15 * 1000;

function parseVersion(v) {
  const m = STABLE.exec(String(v == null ? '' : v).trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

// À partir de la version installée et des étiquettes du registre, que proposer ?
//  sameMajor : version plus récente de la même série (ou null) ; latest : toute dernière version stable ;
//  newerMajor : numéro de la série suivante si elle existe (jamais installée automatiquement).
function plan(installed, tags) {
  const cur = parseVersion(installed);
  const t = tags && typeof tags === 'object' ? tags : {};
  if (!cur) return { installed: String(installed || ''), sameMajor: null, latest: null, newerMajor: null };
  const tag = t[cur[0] + '-x-y'];
  const sameMajor = parseVersion(tag) && parseVersion(tag)[0] === cur[0] && compareVersions(tag, installed) > 0 ? String(tag).trim() : null;
  const latest = parseVersion(t.latest) ? String(t.latest).trim() : null;
  const newerMajor = latest && parseVersion(latest)[0] > cur[0] ? parseVersion(latest)[0] : null;
  return { installed: String(installed), sameMajor, latest, newerMajor };
}

async function fetchTags(fetchImpl) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetchImpl(TAGS_URL, ctl ? { signal: ctl.signal, headers: { accept: 'application/json' } } : { headers: { accept: 'application/json' } });
    if (!res || !res.ok) throw new Error('réponse ' + (res && res.status));
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('réponse trop grande');
    const tags = JSON.parse(text);
    if (!tags || typeof tags !== 'object' || Array.isArray(tags)) throw new Error('réponse inattendue');
    return tags;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

class ElectronUpdater {
  constructor(deps) {
    this.appDir = deps.appDir;
    this.installed = deps.installed;           // process.versions.electron
    this.chrome = deps.chrome || '';           // process.versions.chrome
    this.isPackaged = !!deps.isPackaged;
    this.fetchImpl = deps.fetchImpl;
    this.log = deps.log || (() => {});
    this.getAuto = deps.getAuto || (() => false);
    this.run = deps.run || null;                // (commande, arguments, options) → { code, out } ; injecté (npm), absent = pas de préparation à l'avance
    this.exists = deps.exists || (p => fs.existsSync(p));
    this.last = null;                          // dernier résultat de vérification (en mémoire)
    this.lastError = '';
  }

  // Cette installation peut-elle se mettre à jour toute seule ? (Demarrer.bat + dossier node_modules)
  supported() {
    if (this.isPackaged) return false;
    return !!this.appDir && this.exists(path.join(this.appDir, 'node_modules', 'electron', 'package.json'));
  }

  flagPath() { return path.join(this.appDir, FLAG_NAME); }
  prepDir() { return path.join(this.appDir, PREP_DIR); }

  // Electron est-il déjà téléchargé et prêt à être mis en place, pour cette version ?
  async prepared(version) {
    try {
      const pkg = JSON.parse(await fsp.readFile(path.join(this.prepDir(), 'node_modules', 'electron', 'package.json'), 'utf8'));
      if (pkg.version !== String(version).trim()) return false;
      await fsp.access(path.join(this.prepDir(), 'node_modules', 'electron', 'path.txt'));   // écrit par Electron une fois son moteur téléchargé et décompressé
      return true;
    } catch (e) { return false; }
  }

  // 1.1.1 : pourquoi Electron n'est-il pas prêt ? (le journal disait « npm a échoué : added 13 packages » alors que npm avait réussi : le moteur n'était pas téléchargé)
  async whyNotPrepared(version) {
    const dir = path.join(this.prepDir(), 'node_modules', 'electron');
    let pkg = null;
    try { pkg = JSON.parse(await fsp.readFile(path.join(dir, 'package.json'), 'utf8')); } catch (e) { return 'le paquet Electron n\'a pas été posé'; }
    if (pkg.version !== String(version).trim()) return 'version trouvée ' + String(pkg.version).slice(0, 20) + ' au lieu de ' + String(version).trim();
    try { await fsp.access(path.join(dir, 'path.txt')); } catch (e) { return 'le moteur d\'Electron n\'a pas été téléchargé (path.txt absent)'; }
    return '';
  }

  // Télécharge Electron (≈ 100 Mo) dans un dossier à part PENDANT que l'application tourne : au prochain lancement, la mise à jour ne prend que
  // quelques secondes. Rien du dossier node_modules en service n'est touché ici.
  async prepare(version) {
    if (!this.supported()) return { ok: false, message: 'Cette installation ne peut pas mettre Electron à jour toute seule.' };
    const want = parseVersion(version), cur = parseVersion(this.installed);
    if (!want || !cur || want[0] !== cur[0] || compareVersions(version, this.installed) <= 0) return { ok: false, message: 'Version d\'Electron refusée (même série et plus récente uniquement).' };
    const v = String(version).trim();
    if (await this.prepared(v)) return this.schedule(v);
    if (!this.run) return this.schedule(v);   // pas de préparation à l'avance possible : l'installation se fera au prochain lancement
    if (/["&%^|<>\r\n]/.test(this.appDir)) return this.schedule(v);   // chemin qu'un interpréteur de commandes lirait de travers : on laisse Demarrer.bat s'en charger
    try {
      await fsp.rm(this.prepDir(), { recursive: true, force: true });
      await fsp.mkdir(this.prepDir(), { recursive: true });
      this.log('Electron : téléchargement de la version ' + v + ' en arrière-plan');
      const r = await this.run('npm', ['install', 'electron@' + v, '--prefix', '"' + this.prepDir() + '"', '--no-save', '--no-audit', '--no-fund', '--no-package-lock'], { cwd: this.prepDir(), timeout: PREP_TIMEOUT_MS });
      const tail = () => (r && r.out ? ' : ' + String(r.out).slice(-200).replace(/\s+/g, ' ') : '');
      if (!r || r.code !== 0) throw new Error('npm a échoué (code ' + (r ? r.code : '?') + ')' + tail());
      if (!(await this.prepared(v))) {
        // npm a posé le paquet mais pas le moteur (réglage « ignore-scripts » de npm, ou téléchargement interrompu) : on lance nous-mêmes l'étape que npm saute.
        const why1 = await this.whyNotPrepared(v);
        if (/path\.txt/.test(why1)) {
          const eDir = path.join(this.prepDir(), 'node_modules', 'electron');
          this.log('Electron : ' + why1 + ' ; je lance moi-même son installation.');
          const r2 = await this.run('node', ['"' + path.join(eDir, 'install.js') + '"'], { cwd: eDir, timeout: PREP_TIMEOUT_MS });
          if (!r2 || r2.code !== 0) throw new Error('l\'installation du moteur a échoué (code ' + (r2 ? r2.code : '?') + ')' + (r2 && r2.out ? ' : ' + String(r2.out).slice(-200).replace(/\s+/g, ' ') : ''));
        }
        if (!(await this.prepared(v))) throw new Error((await this.whyNotPrepared(v)) || 'Electron n\'est pas prêt');
      }
    } catch (e) {
      await fsp.rm(this.prepDir(), { recursive: true, force: true }).catch(() => {});
      const msg = 'téléchargement impossible (' + (e && e.message ? e.message : 'erreur') + ')';
      this.lastError = msg;
      this.log('Electron : ' + msg);
      return { ok: false, message: 'Electron ' + v + ' : ' + msg + '. Nouvel essai à la prochaine vérification.' };
    }
    this.lastError = '';
    const r = await this.schedule(v);
    return { ok: r.ok, message: r.ok ? 'Electron ' + v + ' est téléchargé et prêt : il se mettra en place tout seul au prochain démarrage (quelques secondes).' : r.message };
  }

  async pending() {
    if (!this.appDir) return null;
    let v = '';
    try { v = (await fsp.readFile(this.flagPath(), 'utf8')).trim(); } catch (e) { return null; }
    if (!parseVersion(v)) { await this.cancel(); return null; }
    if (compareVersions(v, this.installed) <= 0) { await this.cancel(); return null; }   // déjà installée : le repère est périmé
    return v;
  }

  async status() {
    const pending = await this.pending();
    const p = this.last ? plan(this.installed, this.last.tags) : { installed: this.installed, sameMajor: null, latest: null, newerMajor: null };
    return {
      supported: this.supported(),
      installed: this.installed, chrome: this.chrome,
      checked: !!this.last, checkedAt: this.last ? this.last.at : 0,
      available: p.sameMajor, latest: p.latest, newerMajor: p.newerMajor,
      pending, auto: !!this.getAuto(), lastError: this.lastError
    };
  }

  async check(now) {
    try {
      const tags = await fetchTags(this.fetchImpl);
      this.last = { tags, at: now === undefined ? Date.now() : now };
      this.lastError = '';
    } catch (e) {
      this.lastError = 'vérification impossible (' + (e && e.message ? e.message : 'erreur') + ')';
      this.log('Electron : ' + this.lastError);
    }
    return this.status();
  }

  // Prépare l'installation au prochain lancement. Refuse tout ce qui n'est pas une version stable plus récente de la même série.
  async schedule(version) {
    if (!this.supported()) return { ok: false, message: 'Cette installation ne peut pas mettre Electron à jour toute seule.' };
    const want = parseVersion(version), cur = parseVersion(this.installed);
    if (!want || !cur) return { ok: false, message: 'Numéro de version invalide.' };
    if (want[0] !== cur[0]) return { ok: false, message: 'Seules les mises à jour de la même série (Electron ' + cur[0] + ') sont proposées.' };
    if (compareVersions(version, this.installed) <= 0) return { ok: false, message: 'Cette version est déjà installée.' };
    await fsp.writeFile(this.flagPath(), String(version).trim() + '\n', 'utf8');
    this.log('Electron : mise à jour vers ' + version + ' préparée (installation au prochain lancement avec Demarrer.bat)');
    return { ok: true, message: 'Mise à jour préparée : ferme Omni Gaming puis relance-le avec Demarrer.bat. Electron ' + version + ' s\'installera avant l\'ouverture (quelques minutes, une seule fois).' };
  }

  async cancel() {
    try { await fsp.unlink(this.flagPath()); } catch (e) { /* rien à annuler */ }
    try { await fsp.rm(this.prepDir(), { recursive: true, force: true }); } catch (e) { /* rien à nettoyer */ }
    return { ok: true, message: 'Mise à jour annulée.' };
  }

  // Vérification discrète au démarrage : si l'option est cochée, la mise à jour de la même série est préparée toute seule.
  async autoCheck(now) {
    if (!this.supported() || !this.getAuto()) return null;   // option décochée : aucune vérification en arrière-plan
    const st = await this.check(now);
    if (!st.available || st.pending === st.available) return st;
    const r = await this.prepare(st.available);
    if (r.ok) this.log('Electron : mise à jour automatique préparée vers ' + st.available);
    return this.status();
  }
}

module.exports = { ElectronUpdater, parseVersion, compareVersions, plan, fetchTags, TAGS_URL, FLAG_NAME, PREP_DIR };
