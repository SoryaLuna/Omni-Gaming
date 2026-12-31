'use strict';
// 1.0.1 (test) : installation intégrée. Omni télécharge lui-même les jeux Epic (Legendary), GOG (gogdl) et Amazon (Nile) avec le compte
// de la personne, comme Heroic. 1.0.2 (test) : Steam aussi, par Aurelia (voir service-steam.js) ; sans connexion à Aurelia, Steam reste installé PAR
// le client Steam (steam://install) et son avancement est lu dans les fichiers de Steam.
//
// Ces méthodes sont ajoutées à la classe Service (voir la fin de service.js) : elles gardent service.js lisible.
// Règles : Windows, et Linux depuis la 1.1.3 (Epic, GOG, Amazon ; lancement avec Proton ou Wine, voir linuxrun.js) ; jamais de mot de passe vu ; aucun jeton dans le journal ; le dossier d'installation est
// choisi par Omni à partir du disque cliqué (le texte venant de l'interface n'est jamais utilisé comme chemin).

const path = require('path');
const fsp = require('fs/promises');
const { Installer } = require('./installer');
const { hideSecrets } = require('./exec');
const gogCore = require('./gog');
const folderSize = require('./foldersize');
const linuxrun = require('./linuxrun');
const linuxprep = require('./linuxprep');

const NATIVE = ['Epic', 'GOG', 'Amazon'];
const ROOT_NAME = 'Omni Games';
const FOLDER = { Epic: 'Epic', GOG: 'GOG', Amazon: 'Amazon' };
const SWAPS_TO_LINUX = /would swap app \d+'s Windows build for its Linux build/;
const TOOL_OF = { Epic: 'epic', GOG: 'gog', Amazon: 'amazon' };
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

// Nom de dossier sûr pour Windows à partir du titre du jeu.
function safeFolderName(title, fallback) {
  let n = String(title == null ? '' : title).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80).trim();
  if (!n || RESERVED.test(n)) n = (n ? n + '_' : '') || String(fallback || 'jeu');
  return n;
}

// Un chemin est « géré par Omni » s'il est de la forme <disque>\Omni Games\<boutique>\<dossier du jeu>[\…] : c'est la seule zone où
// Omni accepte de supprimer des fichiers (désinstallation d'un jeu GOG). Sous Linux : <dossier>/Omni Games/<boutique>/<jeu>[/…].
function isManagedPath(p, launcher) {
  const s = String(p || '');
  if (s.startsWith('/')) {
    const seg = s.split('/').filter(Boolean);
    if (seg.includes('..') || seg.includes('.')) return false;
    const i = seg.indexOf(ROOT_NAME);
    return i >= 0 && seg.length >= i + 3 && seg[i + 1] === FOLDER[launcher];
  }
  if (!/^[A-Za-z]:[\\/]/.test(s)) return false;
  const parts = path.win32.normalize(s).split('\\').filter(Boolean);
  return parts.length >= 4 && parts[1].toLowerCase() === ROOT_NAME.toLowerCase() && parts[2].toLowerCase() === FOLDER[launcher].toLowerCase() && !parts.includes('..');
}

const methods = {
  _getInstaller() {
    if (this.installer) return this.installer;
    this.installer = new Installer({
      log: m => this.log(m),
      emit: (c, p) => this.emit(c, p),
      clock: this.clock,
      probeMs: this.installProbeMs,
      retryMs: this.installRetryMs,
      save: this.queueFile ? (items) => { this.queueFile.data = { items }; return this.queueFile.save(); } : null,
      onEnd: (job) => this._installNotify(job),
      onFinish: (job, res) => this._installFinished(job, res),
      probe: async (job) => {
        if (!job.watchDir) return null;
        const r = await folderSize.folderSize(job.watchDir, { timeoutMs: 3000 });
        return r && r.ok ? r.bytes : null;
      },
      runners: {
        Epic: async (job, onProgress) => this.epic.legendary.startInstall(job.appId, job.base, onProgress, this._dlExtra(job)),
        GOG: async (job, onProgress) => this.gog.gogdl.startInstall(job.appId, job.base, this.settings.lang, onProgress, this._dlExtra(job)),
        Amazon: async (job, onProgress) => this.amazon.nile.startInstall(job.appId, job.path, onProgress, this._dlExtra(job)),
        Steam: async (job, onProgress) => this._steamRun(job, onProgress)
      }
    });
    return this.installer;
  },

  // 1.2.8 (Linux) : quand le jeu a une version Linux, Steam la choisirait lui-même. Aurelia refuse alors la version Windows tant que Steam est
  // ouvert : Omni télécharge la version Linux à la place (c'est aussi ce qui a été demandé : la version Linux quand elle existe).
  async _steamRun(job, onProgress) {
    const go = build => this.steamdl.aurelia.startInstall(job.appId, job.library, onProgress, Object.assign(this._dlExtra(job), { restartSteam: !!this.settings.steamDlRestart, build }));
    const first = await go(job.os || '');
    if (this.platform !== 'linux' || job.os || (job.mode && job.mode !== 'install')) return first;
    let current = first;
    let canceled = false;
    const done = first.done.then(async res => {
      if (canceled || !res || res.canceled || res.code === 0 || !SWAPS_TO_LINUX.test(String(res.tail || ''))) return res;
      this.log('Installation (Steam) : ce jeu a une version Linux, c\'est elle qu\'Omni télécharge.');
      job.os = 'linux';
      current = await go('linux');
      if (canceled) current.cancel();
      return current.done;
    });
    return { done, cancel: () => { canceled = true; return current.cancel(); } };
  },

  // Ce que reçoit le programme de téléchargement en plus. « dlSlow » : une seule connexion à la fois, pour laisser Internet aux autres
  // (les programmes ne savent pas limiter en Mo/s).
  _dlExtra(job) {
    const x = { mode: job.mode || 'install', dlc: !!job.dlc, lang: job.lang || '', workers: this.settings.dlSlow ? 1 : 0 };
    if (job.os === 'linux') x.os = 'linux';   // 1.2.2 : version Linux du jeu (Steam, GOG)
    if (Array.isArray(job.dlcApps)) x.dlcApps = job.dlcApps;   // 1.1.4 : DLC choisis
    return x;
  },

  _installNotify(job) {
    const done = job.state === 'error' ? 'Le téléchargement de « {} » s\'est arrêté.'
      : job.mode === 'update' ? '« {} » est à jour.' : job.mode === 'repair' ? 'Les fichiers de « {} » sont vérifiés.' : '« {} » est installé.';
    if (this.onNotif) this.onNotif('download', done, job.title);   // 1.1.3 : centre de notifications
    if (!this.notify || this.settings.dlNotify === false) return;
    try { this.notify(done, job.title); } catch (e) { /* facultatif */ }
  },

  installsList() { return this._getInstaller().snapshot(); },

  installCancel(id) { return { ok: this._getInstaller().cancel(String(id || '')) }; },
  installPause(id) { return { ok: this._getInstaller().pause(String(id || '')) }; },
  installResume(id) { return { ok: this._getInstaller().resume(String(id || '')) }; },
  installFirst(id) { return { ok: this._getInstaller().first(String(id || '')) }; },

  // Au démarrage : reprend la file gardée (« dlResume » désactivé : tout revient en pause).
  async resumeInstalls() {
    if (!this.queueFile) return 0;
    await this.queueFile.load();
    const items = this.queueFile.data && this.queueFile.data.items;
    if (!items || !items.length) return 0;
    const n = this._getInstaller().restore(items, this.settings.dlResume !== false);
    if (n) this.log('Téléchargements repris : ' + n + '.');
    return n;
  },

  // Qui sait mettre à jour ou réparer ce jeu : seulement les jeux qu'Omni gère lui-même.
  async _maintainerOf(src) {
    if (!src || !src.installed) return '';
    if (src.launcher === 'Epic' && src.omniInstalled === 'legendary' && this.epic) return 'Epic';
    if (src.launcher === 'GOG' && src.omniInstalled === 'gogdl' && this.gog && src.installPath) return 'GOG';
    if (src.launcher === 'Amazon' && src.omniInstalled === 'nile' && this.amazon && src.installPath) return 'Amazon';
    if (src.launcher === 'Steam' && this.steamdl && !(await this._steamClientPresent()) && await this._aureliaReady()) return 'Steam';
    return '';
  },

  // Les langues proposées par un jeu GOG (fenêtre d'installation).
  async installLangs(gameId, index) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src || src.launcher !== 'GOG' || !this.gog || !this.gog.gogdl) return { ok: false };
    try {
      const gi = await this.gog.gogdl.info(String(src.externalId), this.settings.lang);
      return gi ? { ok: true, languages: gi.languages, lang: gi.lang } : { ok: false };
    } catch (e) { return { ok: false }; }
  },

  // mode : « update » ou « repair ». opts.dlc : installer aussi les DLC possédés (Epic, GOG).
  async maintain(gameId, index, mode, opts) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src || (mode !== 'update' && mode !== 'repair')) return { ok: false, message: 'Jeu introuvable.' };
    const who = await this._maintainerOf(src);
    if (!who) return { ok: false, message: 'Ce jeu n\'est pas géré par Omni : passe par son launcher.' };
    if (this._getInstaller().has(src.launcher, src.externalId)) return { ok: false, message: 'Ce jeu est déjà dans les téléchargements.' };
    if (opts && opts.dlc) src.dlc = true;
    const dir = String(src.installPath || '');
    const spec = { launcher: who, appId: String(src.externalId), title: g.title, gameId: g.id, index, mode, dlc: !!src.dlc, lang: src.gameLang || '',
      base: who === 'GOG' ? dir : '', path: who === 'Amazon' ? dir : '', watchDir: '' };
    if (who === 'GOG' && src.os === 'linux') spec.os = 'linux';
    if (Array.isArray(src.dlcApps)) spec.dlcApps = src.dlcApps;   // 1.1.4 : mise à jour et vérification : les mêmes DLC que ceux choisis
    if (who === 'GOG') {
      try { const gi = await this.gog.gogdl.info(spec.appId, this.settings.lang, spec.os); if (gi && gi.buildId) spec.build = gi.buildId; if (gi && !spec.lang) spec.lang = gi.lang || ''; } catch (e) { /* le programme prendra la dernière version */ }
    }
    this._getInstaller().enqueue(spec);
    await this.persist();
    return { ok: true, message: mode === 'update' ? 'Mise à jour de « ' + g.title + ' » ajoutée aux téléchargements.' : 'Vérification de « ' + g.title + ' » ajoutée aux téléchargements.' };
  },

  // Cherche les mises à jour des jeux gérés par Omni. auto : les ajoute à la file si « dlAutoUpdate ».
  async checkUpdates() {
    const byWho = { Epic: [], GOG: [], Amazon: [], Steam: [] };
    for (const g of this.library.games) {
      for (let i = 0; i < g.sources.length; i++) {
        const who = await this._maintainerOf(g.sources[i]);
        if (who) byWho[who].push({ g, i, src: g.sources[i] });
      }
    }
    const failed = [];
    const found = [];
    this._steamUpd = new Set();
    const mark = (x, up) => { x.src.updateAvailable = !!up; if (up) { found.push(x); if (x.src.launcher === 'Steam') this._steamUpd.add(x.g.id + ':' + x.i); } };
    for (const who of Object.keys(byWho)) {
      const list = byWho[who];
      if (!list.length) continue;
      try {
        if (who === 'Epic') {
          const r = await this.epic.legendary.checkUpdates();
          for (const x of list) mark(x, r.some(u => u.appName === (x.src.legendaryApp || String(x.src.externalId)) && u.update));
        } else if (who === 'Amazon') {
          const r = await this.amazon.nile.checkUpdates();
          for (const x of list) mark(x, r.includes(String(x.src.externalId)));
        } else if (who === 'Steam') {
          const r = await this.steamdl.aurelia.checkUpdates();
          for (const x of list) mark(x, r.includes(String(x.src.externalId)));
        } else {
          for (const x of list) {
            const gi = await this.gog.gogdl.info(String(x.src.externalId), this.settings.lang, x.src.os);
            if (!gi || !gi.buildId) continue;
            // Jeu installé avant la 1.1.3 : version inconnue, on retient celle d'aujourd'hui (« Vérifier et réparer » met à la dernière).
            if (!x.src.gogBuild) x.src.gogBuild = gi.buildId;
            mark(x, gi.buildId !== x.src.gogBuild);
          }
        }
      } catch (e) {
        this.log('Mises à jour (' + who + ') : ' + (e && e.message ? e.message : e));
        failed.push(who);
      }
    }
    this.settings.lastUpdateCheck = this.clock();
    await this.settingsFile.save();
    await this.persist();
    this.emit('library', { reason: 'updates' });
    return { ok: true, count: found.length, failed, updates: this.pendingUpdates() };
  },

  pendingUpdates() {
    const out = [];
    for (const g of this.library.games) g.sources.forEach((s, i) => {
      if (s.installed && s.updateAvailable === true && (s.omniInstalled || (this._steamUpd && this._steamUpd.has(g.id + ':' + i)))) out.push({ gameId: g.id, index: i, title: g.title, launcher: s.launcher });
    });
    return out;
  },

  // Au démarrage puis une fois par jour : sans jeu géré par Omni, rien n'est appelé.
  async autoUpdates() {
    if (this.clock() - (Number(this.settings.lastUpdateCheck) || 0) < 20 * 3600 * 1000) return;
    if (!this.library.games.some(g => g.sources.some(s => s.installed && s.omniInstalled))) return;
    const r = await this.checkUpdates();
    if (this.settings.dlAutoUpdate) for (const u of r.updates) await this.maintain(u.gameId, u.index, 'update');
    else if (r.updates.length && this.notify && this.settings.dlNotify !== false) this.notify('Mises à jour de jeux disponibles : {}', String(r.updates.length));
  },

  // À la fermeture d'Omni : on arrête les téléchargements en cours ; la file est gardée et reprend au prochain démarrage.
  stopInstalls() {
    if (this.installer) this.installer.shutdown();
    if (this.steamdl && this.steamdl.aurelia && this.steamdl.aurelia.shutdown) this.steamdl.aurelia.shutdown().catch(() => { /* tant pis */ });   // 1.0.2 : l'arrière-plan d'Aurelia s'arrête avec Omni
  },

  // Peut-on installer ce jeu depuis Omni ? { native, reason?, message?, active? }
  async installInfo(gameId, index) {
    const info = await this._nativeInstallInfo(gameId, index);
    // 1.1.2 : « Via Heroic » est proposé quand Heroic est installé sur ce PC (Windows, jeux Epic, GOG, Amazon).
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (this.heroicWin && this.platform === 'win32' && src && !src.installed && NATIVE.includes(src.launcher) && src.externalId) {
      const h = await this.heroicInfo();
      if (h.present) info.heroic = { version: h.version };
    }
    // 1.2.2 (Linux, Steam) : version Linux quand elle existe, Proton sinon, et le client Steam comme autre méthode.
    if (this.platform === 'linux' && info.native && !info.active && src && src.launcher === 'Steam') {
      info.build = await this._linuxBuild(src);
      if (info.build !== 'linux') info.proton = await this._protonChoices(src);
      try { info.client = !!(await this._steamDir()); } catch (e) { info.client = false; }
    }
    // 1.1.3 (Linux) : dossier prévu sur chaque disque, présence de Proton ou Wine, et Heroic comme autre méthode.
    else if (this.platform === 'linux' && info.native && !info.active) {
      let disks = [];
      try { disks = (this.disks && (await this.disks.list())) || []; } catch (e) { disks = []; }
      info.dirs = {};
      for (const d of disks) if (d.mount) info.dirs[d.id] = linuxrun.installBase(this.linuxRun.home, d, disks, FOLDER[src.launcher]);
      info.runner = !!(await linuxrun.findRunner(this.linuxRun));
      try { if (this.linuxApps && await this.linuxApps.find('heroic')) info.heroic = { linux: true }; } catch (e) { /* Heroic absent */ }
      if (src.launcher === 'GOG') info.build = await this._linuxBuild(src);
      if (info.build !== 'linux') info.proton = await this._protonChoices(src);
    }
    return info;
  },

  async _nativeInstallInfo(gameId, index) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src) return { native: false, reason: 'game' };
    const onLinux = this.platform === 'linux' && !!this.linuxRun && (NATIVE.includes(src.launcher) || src.launcher === 'Steam');   // 1.1.3 ; 1.2.2 : Steam
    if (this.platform !== 'win32' && !onLinux) return { native: false, reason: 'platform' };
    if (src.launcher === 'Steam' && !src.installed) return this._steamInstallInfo(src);   // 1.0.2 : Aurelia
    if (!NATIVE.includes(src.launcher) || src.installed || !src.externalId) return { native: false, reason: 'launcher' };
    const mod = this[TOOL_OF[src.launcher]];
    const api = mod && (src.launcher === 'Epic' ? mod.legendary : src.launcher === 'GOG' ? mod.gogdl : mod.nile);
    if (!mod || !api || !api.startInstall) return { native: false, reason: 'unavailable' };
    if (this._getInstaller().has(src.launcher, src.externalId)) return { native: true, active: true };
    try {
      if (!(await mod.toolReady())) return { native: false, reason: 'tool', message: 'Pour installer depuis Omni, connecte-toi d\'abord à ' + src.launcher + ' dans la page « Connexion ».' };
      const st = src.launcher === 'Epic' ? await this.epicStatus() : src.launcher === 'GOG' ? await this.gogStatus() : await this.amazonStatus();
      if (!st || !st.loggedIn) return { native: false, reason: 'login', message: 'Pour installer depuis Omni, connecte-toi d\'abord à ' + src.launcher + ' dans la page « Connexion ».' };
    } catch (e) {
      this.log('Installation (' + src.launcher + ') : état de la connexion illisible : ' + (e && e.message ? e.message : e));
      return { native: false, reason: 'login', message: 'Je n\'ai pas pu vérifier ta connexion à ' + src.launcher + '.' };
    }
    return { native: true };
  },

  // 1.1.4 : les DLC cochés dans la fenêtre « Installer », retrouvés dans la liste lue par Omni (jamais un nom venu de l'écran).
  async _pickedDlcs(gameId, launcher, ids) {
    const wanted = new Set(ids.slice(0, 300).map(String));
    let r = null;
    try { r = await this.gameDlcs(gameId); } catch (e) { r = null; }
    const group = r && r.ok && r.groups.find(x => x.launcher === launcher);
    return ((group && group.items) || []).filter(i => wanted.has(i.id) && i.owned !== false).map(i => (launcher === 'Epic' ? i.app : i.id)).filter(Boolean);
  },

  // Lance l'installation sur le disque choisi (diskId = « D: » tel que donné par la liste des disques).
  async installGame(gameId, index, diskId, opts) {
    const info = await this.installInfo(gameId, index);
    if (!info.native) return { ok: false, message: info.message || 'L\'installation depuis Omni n\'est pas disponible pour ce jeu : le launcher s\'ouvre à la place.' };
    if (info.active) return { ok: false, message: 'Ce jeu est déjà en cours d\'installation.' };
    const g = this.library.games.find(x => x.id === gameId);
    const src = g.sources[index];
    const isSteam = src.launcher === 'Steam';
    let disk = null;
    let disks = [];
    let library = '';
    const P = this.platform === 'linux' ? path.posix : path.win32;
    if (isSteam) {
      // 1.0.2 : Steam range ses jeux dans ses bibliothèques ; on prend celle du disque choisi (elle doit déjà exister et être connue de Steam).
      const r = await this._steamLibraryOn(diskId);
      disk = r.disk; library = r.library;
      if (!disk) return { ok: false, message: 'Choisis un disque de la liste.' };
      if (!library) return { ok: false, message: 'Il n\'y a pas de bibliothèque Steam sur ' + disk.id + ' : dans Steam, ouvre Paramètres › Stockage et ajoutes-en une, ou choisis un autre disque.' };
    } else {
      try { disks = (this.disks && (await this.disks.list())) || []; disk = disks.find(d => d.id === String(diskId == null ? '' : diskId)); } catch (e) { disk = null; }
      if (!disk || !disk.mount || disk.kind === 'removable') return { ok: false, message: 'Choisis un disque de la liste.' };
    }
    const base = isSteam ? library : this.platform === 'linux' ? linuxrun.installBase(this.linuxRun.home, disk, disks, FOLDER[src.launcher]) : path.win32.join(disk.mount, ROOT_NAME, FOLDER[src.launcher]);
    // Place : seulement si on la connaît ; sinon l'outil refusera lui-même un disque trop petit.
    let need = { ok: false, bytes: 0 };
    try { need = await this.requiredSpace(gameId, index, true); } catch (e) { need = { ok: false, bytes: 0 }; }
    if (need && need.ok && need.bytes > disk.free) return { ok: false, message: 'Pas assez de place sur ' + disk.id + ' : il faut ' + Math.ceil(need.bytes / 1073741824) + ' Go et il en reste ' + Math.floor(disk.free / 1073741824) + '.' };
    const fsx = this.installFs || fsp;
    if (!isSteam) {
      try { await fsx.mkdir(base, { recursive: true }); } catch (e) {
        this.log('Installation : dossier ' + base + ' impossible à créer (' + (e && e.message ? e.message : e) + ').');
        return { ok: false, message: 'Je n\'ai pas pu créer le dossier « ' + ROOT_NAME + ' » sur ' + disk.id + ' (droits d\'écriture ?).' };
      }
    }
    const spec = { launcher: src.launcher, appId: String(src.externalId), title: g.title, gameId: g.id, index, base, bytesTotal: need && need.ok ? (need.downloadBytes || need.bytes) : 0, mode: 'install', dlc: !!(opts && opts.dlc) };
    if (isSteam) spec.library = library;
    if (info.build === 'linux') spec.os = 'linux';   // 1.2.2
    else if (this.platform === 'linux') { await this._protonAtInstall(src, opts && opts.proton); await this.persist(); }
    try {
      if (src.launcher === 'GOG') {
        let gi = null;
        try { gi = await this.gog.gogdl.info(spec.appId, this.settings.lang, spec.os); } catch (e) { this.log('GOG : informations du jeu illisibles (' + (e && e.message ? e.message : e) + ').'); }
        if (gi) {
          spec.lang = opts && opts.lang && (gi.languages || []).includes(opts.lang) ? opts.lang : (gi.lang || '');
          if (gi.buildId) spec.build = gi.buildId;
          spec.folderName = gi.folderName || '';
          if (gi.folderName) spec.watchDir = P.join(base, gi.folderName);
          if (gi.downloadBytes) spec.bytesTotal = gi.downloadBytes;
        }
      } else if (src.launcher === 'Amazon') {
        spec.folderName = safeFolderName(g.title, 'amazon-' + spec.appId);
        spec.path = P.join(base, spec.folderName);
        spec.watchDir = spec.path;
      }
    } catch (e) {
      return { ok: false, message: 'Préparation impossible : ' + (e && e.message ? e.message : e) };
    }
    // 1.1.4 (demandé) : seuls les DLC choisis (Epic : nom Legendary ; GOG : numéro du produit).
    if (spec.dlc && opts && Array.isArray(opts.dlcList) && (src.launcher === 'Epic' || src.launcher === 'GOG')) {
      spec.dlcApps = await this._pickedDlcs(gameId, src.launcher, opts.dlcList);
      if (!spec.dlcApps.length) spec.dlc = false;
    }
    const job = this._getInstaller().enqueue(spec);
    this.log('Installation intégrée : « ' + g.title + ' » (' + src.launcher + ') sur ' + disk.id + '.');
    return { ok: true, id: job.id, message: 'Installation de « ' + g.title + ' » lancée sur ' + disk.id + ' : suis-la dans « Téléchargements ».' };
  },

  // 1.1.3 (Linux) : lancement d'un jeu Windows avec Proton (umu-run) ou Wine, dans un préfixe propre au jeu.
  async _launchOnLinux(g, src, cmd) {
    let runner = await linuxrun.findRunner(this.linuxRun);
    if (!runner) return { ok: false, message: linuxrun.NEED };
    // 2.0 : NixOS et GLF-OS sans Steam du système : l'« umu-run » d'Omni ne peut pas démarrer, Nix installe le sien (core/nixumu.js).
    if (runner.own && this.linuxRun.nixUmu) {
      const got = await this.linuxRun.nixUmu(g.title);
      if (!got.ok) return { ok: false, message: got.message };
      if (got.path) runner = { kind: 'umu', path: got.path, nix: true };
    }
    const prefix = linuxrun.prefixFor(this.linuxRun.home, src.launcher, src.externalId || g.id);
    let first = false;
    try { first = !(await this.linuxRun.exists(prefix)); await this.linuxRun.mkdir(prefix); } catch (e) {
      this.log('Linux : dossier Proton impossible à créer (' + (e && e.message ? e.message : e) + ').');
      return { ok: false, message: 'Je n\'ai pas pu créer le dossier Proton du jeu (droits d\'écriture ?).' };
    }
    // 1.2.2 : le Proton choisi (jeu, sinon réglage, sinon le plus récent) ; sans Proton trouvé, umu prend le sien.
    const tool = runner.kind === 'umu' ? await this._protonFor(src) : null;
    const env = Object.assign(linuxrun.environment(src.launcher, prefix, this.linuxRun.env), tool ? { PROTONPATH: tool.path } : {}, linuxrun.userEnv(src.env));
    const extraArgs = linuxrun.userArgs(src.args);   // options de lancement du jeu (fiche)
    // 1.2.8 : avec l'AppImage, le jeu part hors de la « bulle » (core/linuxgameout.js) ; null : ancienne méthode.
    // 1.2.9 : « out.outside » faux : le jeu reste dans l'AppImage, mais ce que Proton écrit est quand même gardé pour journal.txt.
    const out = this.linuxGameOut ? await this.linuxGameOut.prepare(runner, m => this.log(m)) : null;
    const userKeys = Object.keys(linuxrun.userEnv(src.env));
    this.log('Linux : lancement de « ' + g.title + ' » avec ' + (runner.kind === 'umu' ? (tool ? tool.label + ' (umu)' : 'Proton (umu)') : 'Wine') + '.');
    if (runner.kind === 'umu') {
      const prepared = await this._preparePrefix(g, { prefix, tool, env, userKeys, runner, out });   // 1.2.13
      env.WINEDLLOVERRIDES = linuxprep.overrides(env.WINEDLLOVERRIDES);   // 1.2.14 : les fichiers de Microsoft ajoutés sont bien pris
      // 1.2.14 : juste après une préparation, Proton note aussi ce qu'il charge (journal.txt résume les fichiers Direct3D).
      if (prepared && prepared.done && !env.WINEDEBUG) env.WINEDEBUG = '-all,+loaddll';
    }
    if (cmd.type === 'legendary' || cmd.type === 'nile') {
      const api = cmd.type === 'legendary' ? this.epic && this.epic.legendary : this.amazon && this.amazon.nile;
      if (!api || !api.launch) return { ok: false, message: cmd.type === 'legendary' ? 'Le lancement par Legendary n\'est pas disponible ici.' : 'Le lancement par Nile n\'est pas disponible ici.' };
      const store = out ? ['--no-wine', '--wrapper', out.wrapper(env, userKeys, src.launcher)] : linuxrun.storeArgs(src.launcher, runner, prefix);
      // 1.2.10, Flatpak : Legendary et Nile tournent dans le bac à sable ; ils gardent ses réglages, plus ceux du jeu.
      const box = this.linuxRun.boxEnv;
      const added = ['WINEPREFIX', 'GAMEID', 'STORE', 'PROTONPATH', 'WINEDLLOVERRIDES', 'WINEDEBUG'].concat(userKeys).filter(k => env[k] !== undefined);
      const toolEnv = box ? Object.assign({}, box, ...added.map(k => ({ [k]: env[k] }))) : env;
      const r = await api.launch(cmd.app, { args: store.concat(extraArgs), env: toolEnv });
      if (!r.ok) return { ok: false, message: r.message };
    } else {
      if (!(await this.fileExists(cmd.exe))) return { ok: false, message: 'Fichier introuvable : ' + cmd.exe };
      const gameArgs = cmd.args && cmd.args.length ? cmd.args : extraArgs;
      const cwd = (await this._gogWorkDir(src, cmd.exe)) || path.posix.dirname(cmd.exe);
      if (out) {
        if (!(await out.start(env, userKeys, cwd, cmd.exe, gameArgs))) return { ok: false, message: 'Le lancement a échoué (détails dans journal.txt).' };
      } else await this.linuxRun.spawn(runner.path, [cmd.exe].concat(gameArgs), cwd, env);
    }
    if (out) {
      if (out.outside && out.flatpak) this.log('Jeu : « ' + g.title + ' » démarré hors du Flatpak.');
      else if (out.outside) this.log('Jeu : « ' + g.title + ' » démarré hors de l\'AppImage.');
      out.watch(g.title);
    }
    return { ok: true, first: first && runner.kind === 'umu' };
  },

  // 1.2.13 (Linux) : le « faux Windows » du jeu est complété comme un vrai Windows avant le lancement (core/linuxprep.js), une seule fois.
  // Si cela ne marche pas (pas d'Internet…), le jeu est lancé quand même et l'essai reprendra la fois suivante.
  async _preparePrefix(g, { prefix, tool, env, userKeys, runner, out }) {
    const io = this.linuxRun;
    if (!io.readHead || !io.readFile || !io.writeFile) return;
    const run = out && out.wait ? (list, timeout) => out.wait(env, userKeys, list, timeout)
      : io.exec ? (list, timeout) => io.exec(runner.path, list, { env, timeout }) : null;
    if (!run) return;
    try {
      // Les Proton de Valve n'embarquent pas winetricks : rien à faire avec eux.
      if (tool && !(await io.exists(path.posix.join(tool.path, 'protonfixes', 'winetricks')))) return;
      const r = await linuxprep.prepare({
        prefix, io, run, toolKey: tool ? tool.label : 'umu',
        start: todo => {
          this.log('Linux : préparation de « ' + g.title + ' » (ajout de ' + todo.join(' et ') + ' de Microsoft, une seule fois).');
          this.emit('notice', { message: '« ' + g.title + ' » : préparation du jeu, une seule fois. Ça peut prendre quelques minutes.' });
        }
      });
      if (r.done) {
        this.log('Linux : préparation de « ' + g.title + ' » ' + (r.ok ? 'terminée.' : 'impossible (code ' + r.code + ') : le jeu est lancé quand même.'));
        if (!r.ok && out && out.lines) for (const l of await out.lines()) this.log('Jeu :   ' + l);
        if (out && out.reset) await out.reset();
      }
      return r;
    } catch (e) { this.log('Linux : préparation de « ' + g.title + ' » impossible (' + (e && e.message ? e.message : e) + ').'); }
  },

  // 1.2.13 (Linux) : un jeu présent sur le disque (trouvé par la recherche) qu'aucun programme ne sait lancer. L'outil officiel de la boutique
  // le reprend tel quel (« nile import », « legendary import » ; GOG : sa fiche « goggame »), sans rien retélécharger : Omni peut alors le lancer
  // avec Proton. Rend { ok } ; « message » : la copie est incomplète, le jeu redevient « à installer ».
  async _adoptFromDisk(g, src) {
    const no = { ok: false };
    if (this.platform !== 'linux' || !src.installed || !src.installPath || src.omniInstalled || src.installedManual) return no;
    const id = String(src.externalId || '');
    if (!id) return no;
    try {
      if (!(await this.fileExists(src.installPath))) return no;
      if (src.launcher === 'GOG') {
        if (!/^\d{1,20}$/.test(id)) return no;
        const dir = src.installPath;
        const play = gogCore.parseGameInfo(await (this.installFs || fsp).readFile(path.posix.join(dir, 'goggame-' + id + '.info'), 'utf8'), dir);
        if (!play) return no;
        if (this.linuxRun && this.linuxRun.readdir) play.exe = await linuxrun.fixCase(dir, play.exe, this.linuxRun.readdir);
        if (!(await this.fileExists(play.exe))) return no;
        Object.assign(src, { exe: play.exe, args: play.args || '', adopted: true });
      } else {
        const amazon = src.launcher === 'Amazon';
        const api = amazon ? this.amazon && this.amazon.nile : src.launcher === 'Epic' ? this.epic && this.epic.legendary : null;
        if (!api || !api.importGame) return no;
        if (!(await (amazon ? this.amazonStatus() : this.epicStatus())).loggedIn) return no;
        this.emit('notice', { message: '« ' + g.title + ' » : Omni reprend la copie trouvée sur ton disque (vérification des fichiers)…' });
        this.log('Linux : « ' + g.title + ' » (' + src.launcher + ') présent sur le disque : reprise par ' + (amazon ? 'Nile' : 'Legendary') + '.');
        const r = await api.importGame(id, src.installPath);
        if (!r.ok) {
          if (!r.broken) return no;
          Object.assign(src, { diskIgnore: src.installPath, installed: false, installPath: '' });
          delete src.detectedBy;
          await this.persist();
          this.emit('library', { reason: 'removed' });
          return { ok: false, message: 'La copie de « ' + g.title + ' » trouvée sur ton disque est incomplète : Omni l\'affiche de nouveau « à installer ».' };
        }
        if (amazon) src.nileApp = id; else src.legendaryApp = id;
      }
      src.detectedBy = 'omni-import';
      await this.persist();
      this.emit('library', { reason: 'install' });
      this.log('Linux : « ' + g.title + ' » (' + src.launcher + ') repris par Omni.');
      return { ok: true };
    } catch (e) {
      this.log('Linux : « ' + g.title + ' » non repris (' + (e && e.message ? e.message : e) + ').');
      return no;
    }
  },

  // Fin d'un téléchargement réussi : le jeu devient « installé » dans la bibliothèque. S'il n'est pas encore retrouvé (fiche pas encore écrite,
  // Steam pas au courant), on le note sur le jeu (« omniPending ») et on réessaie tout seul (1.1.2, voir service-watch.js).
  async _installFinished(job, res) {
    const g = this.library.games.find(x => x.id === job.gameId);
    const src = g && g.sources.find(s => s.launcher === job.launcher && String(s.externalId) === job.appId);
    if (!src) return { warning: 'Le jeu est installé, mais il n\'est plus dans ta bibliothèque : lance « Synchroniser ».' };
    if (job.mode === 'update' || job.mode === 'repair') {
      delete src.updateAvailable;
      if (job.build) src.gogBuild = job.build;
      await this.persist();
      this.emit('library', { reason: 'install' });
      return { message: job.mode === 'update' ? '« ' + g.title + ' » est à jour.' : 'Les fichiers de « ' + g.title + ' » sont vérifiés et complets.' };
    }
    const info = { appId: job.appId, base: job.base || '', folderName: job.folderName || '', path: job.path || '', library: job.library || '', lang: job.lang || '', dlc: !!job.dlc, build: job.build || '' };
    if (job.os === 'linux') info.os = 'linux';
    if (Array.isArray(job.dlcApps)) info.dlcApps = job.dlcApps;
    const r = await this._completeOmniInstall(g, src, info);
    if (!r.ok) {
      // 1.2.13 : sans cette ligne, un téléchargement « réussi » qui n'a rien laissé ne se voyait nulle part.
      const said = hideSecrets(String((res && res.tail) || '').split('\n').filter(Boolean).slice(-3).join(' | ').replace(/https?:\/\/\S+/g, '<adresse>')).slice(0, 400);
      this.log('Installation : « ' + g.title + ' » (' + src.launcher + ') : téléchargement terminé, mais le jeu est introuvable' + (said ? ' — ' + said : '') + '.');
      src.omniPending = Object.assign({ at: this.clock() }, info);
      await this.persist();
      this._armInstallWatch();
      return { warning: r.warning };
    }
    this._restoreSavesAfterInstall(g, src);   // 2.1.6 : sans attendre : le jeu est déjà noté installé
    if (res && res.dlcFailed) return { warning: '« ' + g.title + ' » est installé, mais ' + res.dlcFailed + ' DLC n\'ont pas pu l\'être : lance « Vérifier les fichiers » plus tard.' };
    return r.warning ? { warning: r.warning } : { message: r.message };
  },

  // Cherche le jeu téléchargé et le note « installé ». Retourne { ok, message, warning } ; ok = false : pas encore retrouvé.
  async _completeOmniInstall(g, src, info) {
    let message = '« ' + g.title + ' » est installé.';
    let warning = '';
    if (src.launcher === 'Steam') {
      const found = await this._steamDownloadedState(info.appId, info.library);   // 1.0.2
      if (!found) return { ok: false, warning: 'Le téléchargement est terminé, mais Steam ne montre pas encore « ' + g.title + ' » comme installé. Omni réessaie tout seul ; si ça dure, ferme puis rouvre Steam, ou active « Redémarrer Steam après un téléchargement » dans la page « Connexion ».' };
      Object.assign(src, { installed: true, installPath: found.installPath, sizeOnDisk: found.sizeOnDisk || src.sizeOnDisk || 0, detectedBy: 'steam-manifest', omniSteam: true });   // 1.1.4 : Omni saura le désinstaller lui-même
      if (found.updateAvailable !== undefined) src.updateAvailable = !!found.updateAvailable;
      if (found.manifestOnly) src.manifestOnly = found.manifestOnly; else delete src.manifestOnly;
      message = '« ' + g.title + ' » est installé : Steam le voit dans ta bibliothèque.';
      if (this.platform === 'linux') src.os = info.os === 'linux' ? 'linux' : 'windows';   // 1.2.2 : les mises à jour gardent cette version (Aurelia)
      if (this.platform === 'linux' && src.os !== 'linux' && src.proton) {   // 1.2.2 : le Proton choisi est écrit dans le réglage de Steam
        try { const r = await this._applySteamProton(src); if (r === 'steam-open') warning = '« ' + g.title + ' » est installé. Steam est ouvert : ferme-le puis lance le jeu depuis Omni pour que ton choix de Proton soit écrit.'; }
        catch (e) { this.log('Proton : réglage de Steam non modifié (' + (e && e.message ? e.message : e) + ').'); warning = '« ' + g.title + ' » est installé, mais choisis son Proton dans Steam (Propriétés › Compatibilité).'; }
      }
      // 1.2.4 (Linux) : un Steam déjà ouvert ne voit un nouveau jeu qu'après avoir été fermé puis rouvert.
      // 1.2.12 : le jeu est noté, et Omni redémarre Steam lui-même au premier « Jouer » (core/linuxopen.js, closeSteam).
      const open = this.platform === 'linux' && !!this.protonDeps && !!this.protonDeps.steamRunning && await this.protonDeps.steamRunning().catch(() => false);
      const restarts = !!(this.linuxOutside && this.linuxOutside.closeSteam);
      if (open && restarts) {
        src.steamStale = true;
        warning = '« ' + g.title + ' » est installé. Steam était ouvert : Omni le redémarrera au premier « Jouer » pour qu\'il voie le jeu.';
      } else {
        delete src.steamStale;
        if (open && !warning && !this.settings.steamDlRestart) warning = '« ' + g.title + ' » est installé. Steam est ouvert : ferme-le complètement, puis lance le jeu pour qu\'il le voie.';
      }
    } else if (src.launcher === 'Epic') {
      const list = this.epic && this.epic.legendary && this.epic.legendary.installed ? await this.epic.legendary.installed() : [];
      const e = list.find(x => x.appName === info.appId);
      if (!e) return { ok: false, warning: 'Le téléchargement est terminé, mais Legendary ne liste pas encore le jeu : Omni réessaie tout seul.' };
      Object.assign(src, { installed: true, installPath: e.installPath, legendaryApp: e.appName, detectedBy: 'legendary', omniInstalled: 'legendary' });
      if (e.installSize > 0) src.sizeOnDisk = e.installSize;
    } else if (src.launcher === 'GOG') {
      const fsx = this.installFs || fsp;
      const dir = await gogCore.findInstallDir(info.base, info.appId, info.folderName || '', fsx);
      if (!dir) return { ok: false, warning: 'Le téléchargement est terminé, mais le dossier du jeu n\'est pas encore retrouvé : Omni réessaie tout seul.' };
      let play = null;
      const P = this.platform === 'linux' ? path.posix : path.win32;
      if (info.os === 'linux') {   // 1.2.2 : la version Linux de GOG se lance par « start.sh »
        try { await fsx.access(P.join(dir, 'start.sh')); play = { exe: P.join(dir, 'start.sh'), args: '' }; } catch (e) { play = null; }
      } else try { play = gogCore.parseGameInfo(await fsx.readFile(P.join(dir, 'goggame-' + info.appId + '.info'), 'utf8'), dir); } catch (e) { play = null; }
      // 1.1.3 (Linux) : GOG écrit le chemin du programme sans respecter les majuscules : on reprend le vrai nom du fichier.
      if (play && this.platform === 'linux' && this.linuxRun && this.linuxRun.readdir) play.exe = await linuxrun.fixCase(dir, play.exe, this.linuxRun.readdir);
      Object.assign(src, { installed: true, installPath: dir, exe: play ? play.exe : '', args: play ? play.args : '', detectedBy: 'omni-gogdl', omniInstalled: 'gogdl' });
      if (!play) warning = '« ' + g.title + ' » est installé, mais je n\'ai pas trouvé le fichier à lancer : indique-le dans la fiche du jeu (« Modifier »).';
    } else if (src.launcher === 'Amazon') {
      let dir = info.path;
      try { const e = (await this.amazon.nile.installed()).find(x => x.id === info.appId || x.productId === info.appId); if (e && e.installPath) dir = e.installPath; } catch (e) { /* le dossier demandé fait foi */ }
      Object.assign(src, { installed: true, installPath: dir, nileApp: info.appId, detectedBy: 'omni-nile', omniInstalled: 'nile' });
    } else return { ok: false, warning: '' };
    delete src.omniPending;
    delete src.updateAvailable;
    delete src.diskIgnore; delete src.adopted;   // 1.2.13
    if (this.platform === 'linux') src.os = info.os === 'linux' ? 'linux' : 'windows';
    if (info.dlc) src.dlc = true;
    if (Array.isArray(info.dlcApps)) src.dlcApps = info.dlcApps; else delete src.dlcApps;
    if (src.launcher === 'GOG') { if (info.lang) src.gameLang = info.lang; if (info.build) src.gogBuild = info.build; }
    await this.persist();
    this.emit('library', { reason: 'install' });
    this.log('Installation intégrée terminée : « ' + g.title + ' » (' + src.launcher + ').');
    await this._flushShortcuts();   // « Créer un raccourci » coché au moment d'installer
    return { ok: true, message, warning };
  },

  // Un jeu installé par Omni (GOG, Amazon) reste « installé » tant que son dossier existe ; s'il a disparu, il redevient « à installer ».
  async _verifyOmniInstalls() {
    let changed = 0;
    for (const g of this.library.games) for (const src of g.sources) {
      if (src.launcher === 'Steam' && src.manifestOnly) {   // 1.1.2 : téléchargé par Omni dans une bibliothèque que Steam ne liste pas encore
        if (await this._steamManifest(src.manifestOnly, src.externalId)) { if (!src.installed) { src.installed = true; changed++; } }
        else { delete src.manifestOnly; src.installed = false; src.installPath = ''; changed++; }
        continue;
      }
      if (src.omniInstalled !== 'gogdl' && src.omniInstalled !== 'nile') continue;
      let ok = false;
      try { ok = !!(src.installPath && await this.fileExists(src.installPath)); } catch (e) { ok = false; }
      if (ok) { if (!src.installed) { src.installed = true; changed++; } continue; }
      src.installed = false; src.installPath = ''; src.exe = ''; src.args = ''; delete src.omniInstalled; delete src.nileApp; delete src.os; changed++;
      this.log('Jeu « ' + g.title + ' » (' + src.launcher + ') : son dossier d\'installation est introuvable, retour à « à installer ».');
    }
    if (changed) await this.persist();
    return changed;
  },

  // Désinstallation d'un jeu installé par Omni (GOG : suppression du dossier géré ; Amazon : par Nile).
  async _uninstallOmni(g, src) {
    if (src.launcher === 'Amazon' && src.nileApp) {
      if (!this.amazon || !this.amazon.nile || !this.amazon.nile.uninstall) return { ok: false, message: 'La désinstallation n\'est pas disponible ici.' };
      try {
        await this.amazon.nile.uninstall(src.nileApp);
        const still = this.amazon.nile.installed ? await this.amazon.nile.installed() : [];
        if (still.some(x => x.id === src.nileApp || x.productId === src.nileApp)) throw new Error('le jeu est toujours listé par Nile');
      } catch (e) {
        this.log('Désinstallation Amazon échouée (' + src.nileApp + ') : ' + e.message + (e.tail ? ' — ' + e.tail : ''));
        return { ok: false, message: 'La désinstallation de « ' + g.title + ' » a échoué (détails dans journal.txt).' };
      }
    } else if (src.launcher === 'GOG' && src.omniInstalled === 'gogdl') {
      if (!isManagedPath(src.installPath, 'GOG')) return { ok: false, message: 'Pour ta sécurité, Omni ne supprime que les jeux qu\'il a installés dans son dossier « ' + ROOT_NAME + ' ». Supprime celui-ci toi-même.' };
      try { await (this.installFs || fsp).rm(src.installPath, { recursive: true, force: true }); } catch (e) {
        this.log('Désinstallation GOG échouée (' + src.externalId + ') : ' + (e && e.message ? e.message : e));
        return { ok: false, message: 'Je n\'ai pas pu supprimer le dossier du jeu (un fichier est peut-être ouvert). Ferme le jeu et réessaie.' };
      }
      if (this.gog && this.gog.gogdl && this.gog.gogdl.forget) await this.gog.gogdl.forget(src.externalId).catch(() => {});   // 1.2.13
    } else return { ok: false, message: 'La désinstallation depuis l\'application n\'est pas disponible pour ' + src.launcher + '.' };
    src.installed = false; src.installPath = ''; src.exe = ''; src.args = ''; delete src.omniInstalled; delete src.nileApp; delete src.os; delete src.adopted;
    await this.persist();
    this.emit('library', { reason: 'uninstall' });
    this.log('Désinstallation : « ' + g.title + ' » (' + src.launcher + ') désinstallé par Omni.');   // 1.2.13
    return { ok: true, message: '« ' + g.title + ' » est désinstallé.' };
  },

  // Taille d'un jeu GOG avant installation (rien n'est téléchargé).
  async _gogRequiredSpace(src) {
    let os = '';
    if (this.platform === 'linux') os = await this._linuxBuild(src);   // 1.2.2 : la taille de la version qui sera installée
    const key = 'gog:' + src.externalId + (os === 'linux' ? ':linux' : '');
    if (this.sizeCache.has(key)) return this.sizeCache.get(key);
    try {
      if (!this.gog || !this.gog.gogdl || !this.gog.gogdl.info || !(await this.gog.toolReady())) return { ok: false, bytes: 0 };
      if (!(await this.gogStatus()).loggedIn) return { ok: false, bytes: 0 };
      const r = await this.gog.gogdl.info(src.externalId, this.settings.lang, os);
      const out = r && r.installBytes ? { ok: true, bytes: r.installBytes, downloadBytes: r.downloadBytes || 0, kind: 'gogdl' } : { ok: false, bytes: 0 };
      if (out.ok) this.sizeCache.set(key, out);
      return out;
    } catch (e) {
      this.log('Place nécessaire (GOG ' + src.externalId + ') illisible : ' + (e && e.message ? e.message : e));
      return { ok: false, bytes: 0 };
    }
  }
};

module.exports = { methods, safeFolderName, isManagedPath, ROOT_NAME, NATIVE };
