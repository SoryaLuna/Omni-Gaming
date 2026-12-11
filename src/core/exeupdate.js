'use strict';
// Mise à jour d'Omni Gaming INSTALLÉ avec l'installateur .exe (0.35).
//
// Le .exe installé ne peut pas se mettre à jour comme la version « dossier + Demarrer.bat » (copie de fichiers) : on utilise le module standard d'Electron
// pour cela, « electron-updater », qui lit les versions publiées sur GitHub (page « Releases » du projet, fichier latest.yml), télécharge le nouvel
// installateur, vérifie son empreinte (SHA-512 notée dans latest.yml) et l'installe en silence quand on ferme Omni Gaming (ou tout de suite sur demande).
//
// Rien n'est jamais redémarré tout seul. Le module est injecté (« autoUpdater ») : tout se teste sans Internet ni Windows.
// Même interface que AppUpdater (status / check / run / autoCheck / cancel), pour que l'écran Options n'ait presque rien à changer.

const SEMVER = /^(\d{1,3})\.(\d{1,3})\.(\d{1,4})$/;
const CHECK_TIMEOUT_MS = 45 * 1000;

function parseVersion(v) {
  const m = SEMVER.exec(String(v == null ? '' : v).trim().replace(/^v/i, ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
const cleanVersion = v => { const p = parseVersion(v); return p ? p.join('.') : ''; };

// Message d'erreur lisible et court (jamais de texte de page, d'adresse longue ni de jeton).
function shortError(e) {
  let t = String(e && e.message ? e.message : e || 'erreur');
  t = t.split('\n')[0].replace(/https?:\/\/\S+/g, '…').replace(/(token|authorization)[^\s,;]*/gi, '…').trim();
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|net::ERR/i.test(t)) return 'pas de connexion à Internet';
  if (/app-update\.yml/i.test(t)) return 'cette copie a été fabriquée sans adresse de mise à jour';
  if (/404|Cannot find latest|No published versions/i.test(t)) return 'aucune version publiée pour le moment';
  if (/403|rate limit/i.test(t)) return 'GitHub limite temporairement les demandes (réessaie plus tard)';
  return t.slice(0, 160);
}

class ExeUpdater {
  constructor(deps) {
    this.autoUpdater = deps.autoUpdater || null;
    this.isPackaged = !!deps.isPackaged;
    this.platform = deps.platform || process.platform;
    this.installed = cleanVersion(deps.installed) || String(deps.installed || '');
    this.log = deps.log || (() => {});
    this.getAuto = deps.getAuto || (() => true);
    this.now = deps.now || (() => Date.now());
    this.onChange = deps.onChange || (() => {});
    this.onReady = deps.onReady || (() => {});   // appelée une seule fois par version téléchargée (pour prévenir l'utilisateur)
    this.notified = '';
    this.timeoutMs = deps.timeoutMs || CHECK_TIMEOUT_MS;
    this.mode = 'exe';
    this.checked = false;
    this.checkedAt = 0;
    this.available = null;       // version plus récente trouvée sur GitHub
    this.pendingVersion = null;  // version téléchargée et vérifiée, prête à s'installer
    this.notes = '';
    this.lastError = '';
    this.busy = false;
    this.progress = 0;
    this._wired = false;
  }

  supported() {
    return !!this.autoUpdater && this.isPackaged && this.platform === 'win32';
  }

  // Branche les événements du module une seule fois, et règle ses options : on journalise nous-mêmes, jamais de version préliminaire, jamais de retour en arrière.
  init() {
    if (!this.supported() || this._wired) return;
    this._wired = true;
    const u = this.autoUpdater;
    try {
      u.logger = null;
      u.autoDownload = !!this.getAuto();
      u.autoInstallOnAppQuit = true;
      u.allowPrerelease = false;
      u.allowDowngrade = false;
    } catch (e) { /* option absente dans une autre version du module : tant pis */ }
    const on = (ev, fn) => { try { if (typeof u.on === 'function') u.on(ev, fn); } catch (e) { /* module incomplet */ } };
    on('update-available', info => {
      const v = cleanVersion(info && info.version);
      if (v && compareVersions(v, this.installed) > 0) {
        this.available = v;
        this.notes = typeof (info && info.releaseNotes) === 'string' ? String(info.releaseNotes).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600) : '';
        this.log('Omni Gaming : version ' + v + ' trouvée sur GitHub.');
      }
      this.onChange();
    });
    on('update-not-available', () => { this.available = null; this.onChange(); });
    on('download-progress', p => { this.progress = Math.max(0, Math.min(100, Math.round(Number(p && p.percent) || 0))); });
    on('update-downloaded', info => {
      const v = cleanVersion(info && info.version) || this.available;
      if (v && compareVersions(v, this.installed) > 0) {
        this.pendingVersion = v;
        this.available = v;
        this.progress = 100;
        this.log('Omni Gaming : version ' + v + ' téléchargée et vérifiée ; elle s\'installe à la fermeture d\'Omni Gaming (ou tout de suite avec « Redémarrer et installer »).');
        if (this.notified !== v) {
          this.notified = v;
          try { this.onReady(v); } catch (e) { /* une notification qui échoue ne doit rien arrêter */ }
        }
      }
      this.onChange();
    });
    on('error', e => {
      this.lastError = 'vérification impossible (' + shortError(e) + ')';
      this.log('Omni Gaming : ' + this.lastError);
      this.onChange();
    });
  }

  async status() {
    return {
      mode: this.mode, supported: this.supported(), feed: this.supported(), installed: this.installed,
      checked: this.checked, checkedAt: this.checkedAt, available: this.available && compareVersions(this.available, this.installed) > 0 ? this.available : null,
      notes: this.notes, pending: this.pendingVersion, auto: !!this.getAuto(), busy: this.busy, lastError: this.lastError, progress: this.progress
    };
  }

  // 1. Vérifier : interroge GitHub. Avec le réglage automatique, le téléchargement démarre tout seul si une version plus récente existe.
  async check() {
    if (!this.supported()) return this.status();
    this.init();
    if (this.busy) return this.status();
    this.busy = true;
    this.lastError = '';
    let timer = null;
    try {
      try { this.autoUpdater.autoDownload = !!this.getAuto(); } catch (e) { /* option fixe */ }
      const res = await Promise.race([
        Promise.resolve(this.autoUpdater.checkForUpdates()),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('délai dépassé')), this.timeoutMs); })
      ]);
      this.checked = true;
      this.checkedAt = this.now();
      const v = cleanVersion(res && res.updateInfo && res.updateInfo.version);
      if (v && compareVersions(v, this.installed) > 0) { if (!this.available) this.available = v; }
      else if (v) this.available = null;
    } catch (e) {
      this.lastError = 'vérification impossible (' + shortError(e) + ')';
      this.log('Omni Gaming : ' + this.lastError);
    } finally {
      if (timer) clearTimeout(timer);
      this.busy = false;
    }
    return this.status();
  }

  // 2. Télécharger (quand le téléchargement automatique est coupé). Rend la main dès que le téléchargement est parti ou fini.
  async stage() {
    if (!this.supported()) return { ok: false, message: 'Cette installation ne peut pas se mettre à jour toute seule.' };
    if (!this.available) return { ok: false, message: 'Aucune nouvelle version à télécharger.' };
    if (this.pendingVersion === this.available) return { ok: true, message: 'La version ' + this.available + ' est déjà téléchargée : elle s\'installera quand tu fermeras Omni Gaming.' };
    try {
      if (typeof this.autoUpdater.downloadUpdate === 'function') await this.autoUpdater.downloadUpdate();
    } catch (e) {
      this.lastError = 'téléchargement impossible (' + shortError(e) + ')';
      this.log('Omni Gaming : ' + this.lastError);
      return { ok: false, message: this.lastError };
    }
    return { ok: true, message: 'Omni Gaming ' + this.available + ' est téléchargé : il s\'installera quand tu fermeras Omni Gaming.' };
  }

  async cancel() { return { ok: true, message: 'Rien à annuler : la mise à jour ne s\'installe qu\'à la fermeture d\'Omni Gaming.' }; }

  // Vérifie, puis télécharge s'il y a plus récent. Utilisé par « Vérifier les mises à jour » et par la vérification automatique.
  async run() {
    const st = await this.check();
    if (!st.supported) return { ok: true, message: '', state: st };
    if (st.lastError) return { ok: false, message: st.lastError, state: st };
    if (!st.available) return { ok: true, message: 'Omni Gaming est à jour (version ' + this.installed + ').', state: st };
    if (st.pending === st.available) return { ok: true, message: 'La version ' + st.available + ' est prête : elle s\'installera quand tu fermeras Omni Gaming.', state: st };
    if (this.getAuto()) return { ok: true, message: 'La version ' + st.available + ' est trouvée : le téléchargement se fait en arrière-plan.', state: await this.status() };
    const r = await this.stage();
    return { ok: r.ok, message: r.message, state: await this.status() };
  }

  async autoCheck() {
    if (!this.supported() || !this.getAuto()) return null;
    return this.run();
  }

  // « Redémarrer et installer » : seulement quand une version est téléchargée. Installation silencieuse, puis Omni Gaming se relance.
  installNow() {
    if (!this.supported() || !this.pendingVersion) return { ok: false, message: 'Aucune mise à jour n\'est prête à s\'installer.' };
    try {
      this.log('Omni Gaming : installation de la version ' + this.pendingVersion + ' et redémarrage.');
      this.autoUpdater.quitAndInstall(true, true);
      return { ok: true, message: 'Installation en cours : Omni Gaming va redémarrer.' };
    } catch (e) {
      this.lastError = 'installation impossible (' + shortError(e) + ')';
      this.log('Omni Gaming : ' + this.lastError);
      return { ok: false, message: this.lastError };
    }
  }
}

module.exports = { ExeUpdater, shortError, parseVersion, compareVersions, cleanVersion };
