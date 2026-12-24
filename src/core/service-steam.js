'use strict';
// 1.0.2 (test) : Steam téléchargé par Omni Gaming grâce à Aurelia (le client Steam « sans fenêtre » de Heroic 3.0).
//
// - Connexion (page « Connexion », ligne Steam) : QR code à scanner avec l'application Steam Mobile, jamais de mot de passe vu par Omni Gaming ;
//   de secours, la fenêtre noire d'Aurelia où la personne tape elle-même ses identifiants.
// - Installation : même file que Epic / GOG / Amazon (service-install.js). Le jeu va dans une bibliothèque Steam du disque choisi
//   (Steam la connaît déjà : Omni Gaming ne modifie jamais les fichiers de Steam lui-même).
// - Lancement et désinstallation : inchangés, c'est le client Steam (steam://…) : overlay, invitations et amis restent ceux de Steam.
//
// Ces méthodes sont ajoutées à la classe Service (voir la fin de service.js).
const steam = require('./steam');
const { libraryOk } = require('./steamdl');
const path = require('path');
const fsp = require('fs/promises');
const { parseVdf } = require('./vdf');

const DL_PLATFORMS = ['win32', 'linux'];
const NOT_HERE = 'Le téléchargement des jeux Steam par Omni Gaming n\'existe pas sur ce système.';
const LOGIN_HINT = 'Pour télécharger depuis Omni Gaming, connecte-toi d\'abord à Steam (téléchargements) dans la page « Connexion ».';

const methods = {
  // État de la connexion « téléchargements Steam » (la connexion de la liste des jeux est une autre chose : steamStatus).
  async steamDlStatus(force) {
    const base = { ok: true, supported: this.platform === 'win32' || this.platform === 'linux', restart: !!this.settings.steamDlRestart };
    if (!this.steamdl || !base.supported) return Object.assign(base, { available: false, toolReady: false, loggedIn: false, account: '' });
    const toolReady = await this.steamdl.toolReady();
    if (!toolReady) return Object.assign(base, { available: true, toolReady: false, loggedIn: false, account: '' });
    if (!force && this.steamDlCache && Date.now() - this.steamDlCache.at < 5 * 60 * 1000) {
      return Object.assign(base, { available: true, toolReady: true, loggedIn: this.steamDlCache.loggedIn, account: this.steamDlCache.account });
    }
    try {
      const st = await this.steamdl.aurelia.status();
      this.steamDlCache = { loggedIn: st.loggedIn, account: st.account, at: Date.now() };
      return Object.assign(base, { available: true, toolReady: true, loggedIn: st.loggedIn, account: st.account });
    } catch (e) {
      this.log('État de la connexion Steam (téléchargements) illisible : ' + (e && e.message ? e.message : e));
      return Object.assign(base, { available: true, toolReady: true, loggedIn: false, account: '', message: 'Aurelia ne répond pas (détails dans journal.txt).' });
    }
  },

  // Connexion par QR code. Les QR successifs sont envoyés à l'interface (canal « steamqr ») ; l'appel se termine quand la connexion est finie.
  async steamDlLogin() {
    if (!this.steamdl || !DL_PLATFORMS.includes(this.platform)) return { ok: false, message: NOT_HERE };
    if (this.steamDlBusy) return { ok: false, message: 'Une connexion à Steam est déjà en cours.' };
    this.steamDlBusy = true;
    try {
      if (!(await this.steamdl.toolReady())) {
        const t = await this.steamdl.installTool();
        if (!t || !t.ok) return { ok: false, message: (t && t.message) || 'Je n\'ai pas pu installer Aurelia (détails dans journal.txt).' };
      }
      this.emit('steamqr', { state: 'starting' });
      let run;
      try {
        run = await this.steamdl.aurelia.startQrLogin({
          onQr: url => this.emit('steamqr', { state: 'qr', url }),
          onGuard: guard => this.emit('steamqr', { state: 'guard', guard })
        });
      } catch (e) {
        this.log('Connexion Steam (QR) : démarrage impossible (' + (e && e.code ? e.code : (e && e.message ? e.message : e)) + ').');
        this.emit('steamqr', { state: 'error', message: 'Aurelia n\'a pas pu démarrer.' });
        return { ok: false, message: 'Aurelia n\'a pas pu démarrer (détails dans journal.txt).' };
      }
      this.steamQr = run;
      const r = await run.done;
      if (r.ok) {
        const st = await this.steamDlStatus(true);
        if (st.loggedIn) {
          this.log('Connexion Steam (téléchargements) : réussie');
          this.emit('steamqr', { state: 'ok' });
          return { ok: true, loggedIn: true, account: st.account, message: 'Connecté à Steam pour les téléchargements.' };
        }
        this.emit('steamqr', { state: 'error', message: 'Steam n\'a pas confirmé la connexion.' });
        return { ok: false, message: 'Steam n\'a pas confirmé la connexion. Réessaie.' };
      }
      this.emit('steamqr', { state: r.canceled ? 'canceled' : 'error', message: r.message || '' });
      return { ok: false, canceled: !!r.canceled, message: r.message || 'La connexion à Steam a échoué.' };
    } catch (e) {
      this.log('Connexion Steam (QR) : ' + (e && e.message ? e.message : e));
      this.emit('steamqr', { state: 'error', message: 'La connexion a échoué.' });
      return { ok: false, message: 'La connexion à Steam a échoué (détails dans journal.txt).' };
    } finally {
      this.steamQr = null;
      this.steamDlBusy = false;
    }
  },

  // 1.1.5 (demandé) : identifiant, mot de passe et code tapés dans Omni. Le formulaire n'est jamais gardé ni écrit dans le journal.
  async steamDlPasswordLogin(form) {
    if (!this.steamdl || !DL_PLATFORMS.includes(this.platform)) return { ok: false, message: NOT_HERE };
    if (this.steamDlBusy) return { ok: false, message: 'Une connexion à Steam est déjà en cours.' };
    this.steamDlBusy = true;
    this.steamDlPending = { code: '', canceled: false };   // ce qui est demandé avant que le programme de connexion soit lancé
    try {
      if (!(await this.steamdl.toolReady())) {
        this.emit('steamqr', { state: 'password-install' });
        const t = await this.steamdl.installTool();
        if (!t || !t.ok) return { ok: false, message: (t && t.message) || 'Je n\'ai pas pu installer Aurelia (détails dans journal.txt).' };
      }
      if (this.steamDlPending.canceled) return { ok: false, canceled: true, message: 'Connexion annulée.' };
      this.emit('steamqr', { state: 'password-start' });
      const run = await this.steamdl.aurelia.startPasswordLogin(form, {
        onWait: () => this.emit('steamqr', { state: 'password-wait' }),
        onMethods: methods => this.emit('steamqr', { state: 'password-methods', methods }),
        onGuard: guard => this.emit('steamqr', { state: 'password-guard', guard })
      });
      this.steamQr = run;
      if (this.steamDlPending.canceled) run.cancel();
      else if (this.steamDlPending.code) run.sendCode(this.steamDlPending.code);
      const r = await run.done;
      if (!r.ok) return { ok: false, canceled: !!r.canceled, message: r.message || 'La connexion à Steam a échoué.' };
      // Un programme de fond d'Aurelia lancé avant la connexion ne la connaîtrait pas : on l'arrête (sauf téléchargement en cours).
      const downloading = !!(this.installer && this.installer.active().some(j => j.launcher === 'Steam'));
      if (!downloading && this.steamdl.aurelia.shutdown) await this.steamdl.aurelia.shutdown();
      let st = await this.steamDlStatus(true);
      if (!st.loggedIn && st.message) {
        // Aurelia a dit « connecté » et seule la relecture a échoué : on la croit.
        this.steamDlCache = { loggedIn: true, account: r.account || '', at: Date.now() };
        st = { loggedIn: true, account: r.account || '' };
      }
      if (!st.loggedIn) return { ok: false, message: 'Steam n\'a pas confirmé la connexion. Réessaie.' };
      this.log('Connexion Steam (téléchargements) : réussie');
      return { ok: true, loggedIn: true, account: st.account, message: 'Connecté à Steam pour les téléchargements.' };
    } catch (e) {
      if (e && e.code === 'invalid') return { ok: false, message: e.message };
      this.log('Connexion Steam (identifiant) : ' + (e && e.code ? e.code : 'échec du démarrage d\'Aurelia'));
      return { ok: false, message: 'La connexion à Steam a échoué (détails dans journal.txt).' };
    } finally {
      this.steamQr = null;
      this.steamDlPending = null;
      this.steamDlBusy = false;
    }
  },

  steamDlGuardCode(code) {
    const c = String(code == null ? '' : code).trim();
    if (!/^[A-Za-z0-9]{4,8}$/.test(c)) return { ok: false, message: 'Le code Steam Guard se compose de 5 lettres ou chiffres.' };
    if (this.steamQr && this.steamQr.sendCode) return this.steamQr.sendCode(c) ? { ok: true } : { ok: false, message: 'Un code a déjà été envoyé à Steam : patiente, ou annule et recommence.' };
    if (this.steamDlPending) { this.steamDlPending.code = c; return { ok: true }; }
    return { ok: false, message: 'La connexion est terminée : recommence avec « Se connecter ».' };
  },

  steamDlLoginCancel() {
    if (this.steamDlPending) this.steamDlPending.canceled = true;
    if (this.steamQr) { try { this.steamQr.cancel(); } catch (e) { /* déjà terminé */ } }
    return { ok: true };
  },

  // Secours : la fenêtre noire d'Aurelia. Omni Gaming ne voit rien de ce qui y est tapé ; « Vérifier » relit ensuite l'état.
  async steamDlLoginWindow() {
    if (!this.steamdl || this.platform !== 'win32') return { ok: false, message: 'Cette connexion n\'existe que sous Windows pour l\'instant.' };
    try {
      if (!(await this.steamdl.toolReady())) {
        const t = await this.steamdl.installTool();
        if (!t || !t.ok) return { ok: false, message: (t && t.message) || 'Je n\'ai pas pu installer Aurelia (détails dans journal.txt).' };
      }
      const r = await this.steamdl.aurelia.openLoginWindow();
      if (r.ok) this.log('Connexion Steam (téléchargements) : fenêtre d\'Aurelia ouverte');
      return r.ok ? { ok: true, message: 'Une fenêtre noire s\'est ouverte : réponds à ses questions (Omni Gaming ne voit rien de ce que tu tapes). Quand elle dit que tu es connecté, clique sur « Vérifier ».' } : r;
    } catch (e) {
      this.log('Connexion Steam (fenêtre) : ' + (e && e.message ? e.message : e));
      return { ok: false, message: 'Je n\'ai pas pu ouvrir la fenêtre de connexion (détails dans journal.txt).' };
    }
  },

  async steamDlLogout() {
    if (!this.steamdl) return { ok: true };
    try { if (await this.steamdl.toolReady()) await this.steamdl.aurelia.logout(); } catch (e) { this.log('Déconnexion Steam (téléchargements) : ' + (e && e.message ? e.message : e)); }
    this.steamDlCache = { loggedIn: false, account: '', at: Date.now() };
    this.log('Déconnexion de Steam (téléchargements)');
    return { ok: true, message: 'Déconnecté de Steam (téléchargements).' };
  },

  // ----- installation (appelé par service-install.js) -----

  async _steamInstallInfo(src) {
    const id = String(src.externalId == null ? '' : src.externalId);
    if (src.origin === 'family' || !/^[1-9]\d{0,9}$/.test(id)) return { native: false, reason: 'launcher' };   // jeux de la Steam Famille : le client Steam
    if (!this.steamdl || !this.steamdl.aurelia) return { native: false, reason: 'unavailable' };
    if (this._getInstaller().has('Steam', id)) return { native: true, active: true };
    try {
      if (!(await this.steamdl.toolReady())) return { native: false, reason: 'tool', message: LOGIN_HINT };
      const st = await this.steamDlStatus();
      if (!st.loggedIn) return { native: false, reason: 'login', message: LOGIN_HINT };
    } catch (e) {
      this.log('Installation (Steam) : état de la connexion illisible : ' + (e && e.message ? e.message : e));
      return { native: false, reason: 'login', message: 'Je n\'ai pas pu vérifier ta connexion à Steam (téléchargements).' };
    }
    return { native: true };
  },

  // Bibliothèque Steam du disque choisi (déjà connue de Steam). Les disques viennent de la détection d'Omni Gaming, jamais de l'interface.
  async _steamLibraryOn(diskId) {
    const ov = await this.storageOverview();
    if (!ov || !ov.ok) return { disk: null, library: '' };
    const disk = ov.disks.find(d => d.id === String(diskId == null ? '' : diskId)) || null;
    if (!disk || !disk.mount || disk.kind === 'removable') return { disk: null, library: '' };
    const library = ((disk.steam && disk.steam.libraries) || []).find(l => libraryOk(l, this.platform)) || '';
    return { disk, library };
  },

  // Fiche « appmanifest » d'un jeu dans une bibliothèque Steam : { installDir, size } quand le jeu y est complètement installé, sinon null.
  async _steamManifest(library, appId) {
    if (!library || !/^\d+$/.test(String(appId))) return null;
    const p = /^[A-Za-z]:/.test(library) ? path.win32 : path;
    try {
      const fsx = this.installFs || fsp;
      const st = (parseVdf(String(await fsx.readFile(p.join(library, 'steamapps', 'appmanifest_' + appId + '.acf'), 'utf8')).replace(/^\uFEFF/, '')).AppState) || {};
      if (((parseInt(st.StateFlags, 10) || 0) & 4) !== 4) return null;
      return { installDir: st.installdir ? p.join(library, 'steamapps', 'common', String(st.installdir)) : '', size: Number(st.SizeOnDisk) || 0 };
    } catch (e) { return null; }
  },

  // Fin d'un téléchargement Steam : le jeu est-il là ? D'abord la liste normale de Steam, puis la fiche de la bibliothèque choisie.
  async _steamDownloadedState(appId, library) {
    try {
      const dir = await this._steamDir();
      const found = dir ? (await steam.readInstalledGames(dir)).games.find(x => x.appid === appId && x.installed) : null;
      if (found) return { installPath: found.installPath, sizeOnDisk: found.sizeOnDisk, updateAvailable: found.updateAvailable, manifestOnly: '' };
    } catch (e) { this.log('Steam : lecture des jeux installés impossible après le téléchargement (' + (e && e.message ? e.message : e) + ').'); }
    const m = await this._steamManifest(library, appId);
    return m ? { installPath: m.installDir, sizeOnDisk: m.size, updateAvailable: false, manifestOnly: library } : null;
  }
};

module.exports = { methods, LOGIN_HINT };
