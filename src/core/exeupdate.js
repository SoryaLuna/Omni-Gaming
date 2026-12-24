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

const NO_FEED = 'cette copie a été fabriquée sans adresse de mise à jour';

// Message d'erreur lisible et court (jamais de texte de page, d'adresse longue ni de jeton).
function shortError(e) {
  let t = String(e && e.message ? e.message : e || 'erreur');
  t = t.split('\n')[0].replace(/https?:\/\/\S+/g, '…').replace(/(token|authorization)[^\s,;]*/gi, '…').trim();
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|net::ERR/i.test(t)) return 'pas de connexion à Internet';
  if (/app-update\.yml/i.test(t)) return NO_FEED;
  if (/404|Cannot find latest|No published versions/i.test(t)) return 'aucune version publiée pour le moment';
  if (/403|rate limit/i.test(t)) return 'GitHub limite temporairement les demandes (réessaie plus tard)';
  return t.slice(0, 160);
}

class ExeUpdater {
  constructor(deps) {
    this.autoUpdater = deps.autoUpdater || null;
    this.isPackaged = !!deps.isPackaged;
    this.platform = deps.platform || process.platform;
    this.appImage = String(deps.appImage || '');   // 0.38 : chemin du fichier .AppImage en cours (Linux) ; vide partout ailleurs
    this.flatpak = !!deps.flatpak;                 // 1.2.10 : Flatpak (le module est alors core/flatpakupdate.js)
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
    this.transferred = 0;   // octets déjà reçus / à recevoir / par seconde (0.37 : barre de progression)
    this.total = 0;
    this.speed = 0;
    this.downloading = false;
    this.installing = false;
    this.installAfter = false;   // « Télécharger et installer » : installer dès que le téléchargement est vérifié
    // 0.39 : redémarrage automatique avec un décompte visible (3 s) ; « Annuler » l'arrête, et la mise à jour s'installe alors à la fermeture d'Omni Gaming.
    this.restartMs = deps.restartMs != null ? deps.restartMs : (deps.installDelayMs != null ? deps.installDelayMs : 3000);
    this.getAutoRestart = deps.getAutoRestart || (() => false);     // réglage « redémarrer tout seul » (main.js : activé par défaut)
    this.canAutoRestart = deps.canAutoRestart || (() => true);      // main.js : pas pendant une partie, pas fenêtre cachée ou réduite
    this.onAppImageMoved = deps.onAppImageMoved || (() => {});      // Linux : l'AppImage vient d'être remplacée (nouveau nom) : mettre le raccourci à jour tout de suite
    this.restartAt = 0;           // quand le redémarrage automatique aura lieu (0 : rien de prévu)
    this.restartCancelled = '';   // version pour laquelle l'utilisateur a annulé le décompte
    this._restartTimer = null;
    this._wired = false;
  }

  // Windows (installé avec le .exe) ou Linux (AppImage ou Flatpak) : tous lisent les « Releases » de GitHub.
  supported() {
    return !!this.autoUpdater && this.isPackaged && (this.platform === 'win32' || (this.platform === 'linux' && (!!this.appImage || this.flatpak)));
  }

  kind() { return this.platform !== 'linux' ? 'exe' : this.flatpak ? 'flatpak' : 'appimage'; }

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
        // Téléchargement automatique : il part tout seul, la barre de progression l'annonce tout de suite.
        if (this.getAuto() && this.pendingVersion !== v) { this.downloading = true; this.progress = 0; this.transferred = 0; this.total = 0; this.speed = 0; }
      }
      this.onChange();
    });
    on('update-not-available', () => { this.available = null; this.downloading = false; this.onChange(); });
    on('download-progress', p => {
      this.downloading = true;
      this.progress = Math.max(0, Math.min(100, Math.round(Number(p && p.percent) || 0)));
      const n = x => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.round(Number(x)) : 0);
      this.transferred = n(p && p.transferred);
      this.total = n(p && p.total);
      this.speed = n(p && p.bytesPerSecond);
      this.onChange();
    });
    on('update-downloaded', info => {
      const v = cleanVersion(info && info.version) || this.available;
      this.downloading = false;
      if (v && compareVersions(v, this.installed) > 0) {
        this.pendingVersion = v;
        this.available = v;
        this.progress = 100;
        this.speed = 0;
        this.log('Omni Gaming : version ' + v + ' téléchargée et vérifiée ; elle s\'installe à la fermeture d\'Omni Gaming (ou tout de suite avec « Redémarrer et installer »).');
        // « Télécharger et installer » : le fichier est vérifié, le décompte de redémarrage démarre. Sans cette demande, il démarre quand même
        // si le réglage le permet et que ce n'est pas le bon moment pour rien déranger (partie en cours, fenêtre cachée…) : sinon, installation à la fermeture.
        if (this.installAfter) {
          this.installAfter = false;
          this.scheduleRestart(true);
        } else if (this.restartCancelled !== v && this.getAutoRestart() && this.canAutoRestart()) {
          this.scheduleRestart(false);
        }
        // Notification du système (une fois par version) seulement si l'installation n'est pas déjà en route : sinon le décompte à l'écran suffit.
        if (this.notified !== v && !this.restartAt && !this.installing) {
          this.notified = v;
          try { this.onReady(v); } catch (e) { /* une notification qui échoue ne doit rien arrêter */ }
        }
      }
      this.onChange();
    });
    // Linux : electron-updater remplace l'AppImage (nom avec le nouveau numéro) juste avant de la relancer. On met le raccourci à jour tout de suite,
    // sans attendre le premier démarrage de la nouvelle version : un raccourci épinglé qui visait l'ancien nom ne reste pas cassé.
    on('appimage-filename-updated', dest => {
      try { this.onAppImageMoved(String(dest || '')); } catch (e) { /* le raccourci sera refait au prochain démarrage */ }
    });
    on('error', e => {
      this.clearRestart();
      this.lastError = (this.downloading ? 'téléchargement impossible (' : 'vérification impossible (') + shortError(e) + ')';
      this.downloading = false;
      this.installAfter = false;
      this._sayError(shortError(e));
      this.onChange();
    });
  }

  // 1.1.8 : un programme fabriqué à la main (Creer-exe) n'a pas d'adresse de mise à jour : ce n'est pas une panne, le journal le dit une seule fois.
  _sayError(why) {
    if (why !== NO_FEED) { this.log('Omni Gaming : ' + this.lastError); return; }
    if (this.saidNoFeed) return;
    this.saidNoFeed = true;
    this.log('Omni Gaming : copie fabriquée à la main, sans mise à jour automatique : les nouvelles versions se prennent sur GitHub.');
  }

  // Où en est-on, en un mot : idle, checking, available, downloading, verifying, ready, installing, error.
  phase() {
    if (this.installing) return 'installing';
    if (this.pendingVersion && this.pendingVersion === this.available) return 'ready';
    if (this.downloading) return this.progress >= 100 ? 'verifying' : 'downloading';
    if (this.available && compareVersions(this.available, this.installed) > 0) return this.lastError ? 'error' : 'available';
    if (this.busy) return 'checking';
    return this.lastError ? 'error' : 'idle';
  }

  // Même contenu que status(), sans attendre (sert aussi aux messages envoyés à la fenêtre pendant le téléchargement).
  snapshot() {
    return {
      mode: this.mode, kind: this.kind(), supported: this.supported(), feed: this.supported(), installed: this.installed,
      checked: this.checked, checkedAt: this.checkedAt, available: this.available && compareVersions(this.available, this.installed) > 0 ? this.available : null,
      notes: this.notes, pending: this.pendingVersion, auto: !!this.getAuto(), busy: this.busy, lastError: this.lastError, progress: this.progress,
      phase: this.phase(), transferred: this.transferred, total: this.total, speed: this.speed, installAfter: this.installAfter,
      restartIn: this.restartAt ? Math.max(0, this.restartAt - this.now()) : 0, autoRestart: !!this.getAutoRestart()
    };
  }

  async status() { return this.snapshot(); }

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
      this._sayError(shortError(e));
    } finally {
      if (timer) clearTimeout(timer);
      this.busy = false;
    }
    return this.status();
  }

  // 2. Télécharger (quand le téléchargement automatique est coupé). Rend la main dès que le téléchargement est fini.
  // opts.install : « Télécharger et installer » : l'installation démarre toute seule dès que le fichier est téléchargé et vérifié.
  async stage(opts) {
    if (!this.supported()) return { ok: false, message: 'Cette installation ne peut pas se mettre à jour toute seule.' };
    if (!this.available) return { ok: false, message: 'Aucune nouvelle version à télécharger.' };
    const install = !!(opts && opts.install);
    if (this.pendingVersion === this.available) {
      if (install) { this.scheduleRestart(true); return { ok: true, message: this.restartAt ? 'Omni Gaming redémarre dans quelques secondes pour installer la version ' + this.available + '.' : 'Installation en cours : Omni Gaming va redémarrer.' }; }
      return { ok: true, message: 'La version ' + this.available + ' est déjà téléchargée : elle s\'installera quand tu fermeras Omni Gaming.' };
    }
    if (install) this.installAfter = true;
    // Un téléchargement est déjà en route (téléchargement automatique) : on n'en lance pas un deuxième.
    if (this.downloading) { this.onChange(); return { ok: true, message: 'Le téléchargement est en cours' + (install ? ' : l\'installation démarrera dès qu\'il sera terminé.' : '.') }; }
    this.downloading = true;
    this.progress = 0; this.transferred = 0; this.total = 0; this.speed = 0;
    this.lastError = '';
    this.onChange();
    try {
      if (typeof this.autoUpdater.downloadUpdate === 'function') await this.autoUpdater.downloadUpdate();
    } catch (e) {
      this.downloading = false;
      this.installAfter = false;
      this.lastError = 'téléchargement impossible (' + shortError(e) + ')';
      this.log('Omni Gaming : ' + this.lastError);
      this.onChange();
      return { ok: false, message: this.lastError };
    }
    return { ok: true, message: install ? 'Omni Gaming ' + this.available + ' est téléchargé : l\'installation démarre.' : 'Omni Gaming ' + this.available + ' est téléchargé : il s\'installera quand tu fermeras Omni Gaming.' };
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

  // 0.37 : recherche prévue (au démarrage, puis tous les 1 jour / 1 semaine / 1 mois) : elle a lieu même sans téléchargement automatique,
  // pour que la fenêtre d'annonce puisse proposer la mise à jour. Avec le téléchargement automatique, il part tout seul.
  async scheduledCheck() {
    if (!this.supported()) return null;
    await this.check();
    return this.snapshot();
  }

  // Décompte avant le redémarrage (visible dans la fenêtre d'annonce). force : l'utilisateur l'a demandé (« Télécharger et installer ») ; sinon c'est le redémarrage automatique.
  scheduleRestart(force) {
    if (!this.supported() || !this.pendingVersion) return false;
    this.clearRestart(true);
    if (this.restartMs <= 0) { this.installNow(); return true; }
    this.restartAt = this.now() + this.restartMs;
    this.log('Omni Gaming : redémarrage dans ' + Math.round(this.restartMs / 1000) + ' s pour installer la version ' + this.pendingVersion + (force ? ' (demandé).' : ' (automatique, annulable).'));
    this._restartTimer = setTimeout(() => { this._restartTimer = null; this.restartAt = 0; this.installNow(); }, this.restartMs);
    if (this._restartTimer && this._restartTimer.unref) this._restartTimer.unref();
    this.onChange();
    return true;
  }
  clearRestart(silent) {
    if (this._restartTimer) { clearTimeout(this._restartTimer); this._restartTimer = null; }
    const had = this.restartAt > 0;
    this.restartAt = 0;
    if (had && !silent) this.onChange();
    return had;
  }
  // « Annuler » pendant le décompte : plus de redémarrage automatique pour cette version ; elle s'installera à la fermeture d'Omni Gaming.
  cancelRestart() {
    const had = this.clearRestart(true);
    this.restartCancelled = this.pendingVersion || this.available || '';
    this.onChange();
    return { ok: true, message: had ? 'Redémarrage annulé : la mise à jour s\'installera quand tu fermeras Omni Gaming.' : 'Aucun redémarrage n\'était prévu.' };
  }

  // « Redémarrer et installer » : seulement quand une version est téléchargée. Installation silencieuse, puis Omni Gaming se relance.
  // (Pendant l'installation elle-même, Windows ne donne aucune mesure : la fenêtre affiche une barre « en cours », pas un pourcentage.)
  installNow() {
    if (!this.supported() || !this.pendingVersion) return { ok: false, message: 'Aucune mise à jour n\'est prête à s\'installer.' };
    try {
      this.clearRestart(true);
      this.log('Omni Gaming : installation de la version ' + this.pendingVersion + ' et redémarrage.');
      this.installing = true;
      this.onChange();
      this.autoUpdater.quitAndInstall(true, true);
      return { ok: true, message: 'Installation en cours : Omni Gaming va redémarrer.' };
    } catch (e) {
      this.installing = false;
      this.lastError = 'installation impossible (' + shortError(e) + ')';
      this.log('Omni Gaming : ' + this.lastError);
      this.onChange();
      return { ok: false, message: this.lastError };
    }
  }
}

module.exports = { ExeUpdater, shortError, parseVersion, compareVersions, cleanVersion };
