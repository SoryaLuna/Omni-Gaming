'use strict';
// 1.1.2 : la bibliothèque se met à jour toute seule après un téléchargement ou une installation.
//  - Téléchargement d'Omni fini mais jeu pas encore retrouvé : « src.omniPending » (gardé sur le jeu, donc réessayé même après un redémarrage).
//  - Installation demandée au launcher officiel (Steam, Epic, EA…) : on regarde de temps en temps si le jeu est apparu sur le disque.
//  - Téléchargement de Steam qui se termine (ou mise à jour) : la fiche passe à « installé » sans « Synchroniser ».
// Lecture seule : rien n'est modifié chez les launchers, aucun appel à Internet.
// Ces méthodes sont ajoutées à la classe Service (voir la fin de service.js).

const fsp = require('fs/promises');
const path = require('path');
const steam = require('./steam');
const { canonicalLauncher } = require('./launchers');
const heroicCore = require('./heroic');

const EVERY_MS = 20000;                         // entre deux vérifications
const REMOVED_EVERY_MS = 30000;                 // 1.1.4 : au plus une vérification des jeux retirés toutes les 30 s
const WATCH_MAX_MS = 12 * 3600 * 1000;          // installation par un launcher : on arrête de surveiller après 12 h
const PENDING_MAX_MS = 7 * 24 * 3600 * 1000;    // téléchargement d'Omni non retrouvé : abandon après 7 jours

const keyOf = (launcher, id) => launcher + '\u0000' + id;
// Identifiant de catalogue Epic (espace de noms + objet) : un même jeu peut avoir deux noms différents selon le fichier lu.
const catalogKey = uri => {
  const p = String(uri || '').replace(/^.*\/apps\//, '').replace(/\?.*$/, '').split('%3A');
  return p.length === 3 && p[0] && p[1] ? p[0] + '%3A' + p[1] : '';
};

const methods = {
  _hasPendingInstalls() {
    return this.watchedInstalls.size > 0 || this.library.games.some(g => g.sources.some(s => s.omniPending || (s.wantShortcut && s.installed)));
  },

  // Prépare la prochaine vérification (seulement quand il y a quelque chose à attendre).
  _armInstallWatch() {
    if (this.installWatchTimer || !this.installWatchMs || !this._hasPendingInstalls()) return;
    this.installWatchTimer = setTimeout(() => {
      this.installWatchTimer = null;
      this.checkPendingInstalls().catch(e => this.log('Vérification des installations : ' + (e && e.message ? e.message : e)))
        .then(() => this._armInstallWatch());
    }, this.installWatchMs);
    if (this.installWatchTimer.unref) this.installWatchTimer.unref();
  },

  startInstallWatch(everyMs) {
    this.stopInstallWatch();
    this.installWatchMs = everyMs || EVERY_MS;
    this._armInstallWatch();
  },

  stopInstallWatch() {
    if (this.installWatchTimer) clearTimeout(this.installWatchTimer);
    this.installWatchTimer = null;
    this.installWatchMs = 0;
  },

  // Une installation vient d'être demandée au launcher officiel : on la surveille.
  _watchInstall(g, src) {
    if (!g || !src || src.installed || !src.externalId) return;
    delete src.omniSteam;   // 1.1.4 : installé par le launcher, ce n'est plus un jeu installé par Omni
    this.watchedInstalls.set(keyOf(src.launcher, src.externalId), { gameId: g.id, launcher: src.launcher, externalId: String(src.externalId), since: this.clock() });
    this._armInstallWatch();
  },

  // Vérifie les installations attendues (minuterie, retour sur la fenêtre d'Omni). Retourne le nombre de jeux mis à jour.
  async checkPendingInstalls() {
    if (this.checkingInstalls || !this._hasPendingInstalls()) return 0;
    this.checkingInstalls = true;
    let changed = 0;
    try {
      const now = this.clock();
      for (const g of this.library.games) for (const src of g.sources) {
        const p = src.omniPending;
        if (!p) continue;
        if (src.installed) { delete src.omniPending; await this.persist(); continue; }
        const r = await this._completeOmniInstall(g, src, p);
        if (r.ok) { changed++; this._noteInstallDone(src, r); this._restoreSavesAfterInstall(g, src); }
        else if (now - (p.at || 0) > PENDING_MAX_MS) { delete src.omniPending; await this.persist(); }
      }
      changed += await this._checkWatchedInstalls(now);
      await this._flushShortcuts();
    } finally {
      this.checkingInstalls = false;
    }
    return changed;
  },

  // La ligne du téléchargement (page « Téléchargements ») dit maintenant que le jeu est installé.
  _noteInstallDone(src, r) {
    const job = this.installer && this.installer.jobs.find(j => j.launcher === src.launcher && j.appId === String(src.externalId) && j.state === 'done');
    if (!job) return;
    job.warning = r.warning || '';
    job.message = r.warning || r.message;
    this.installer._notify(true);
  },

  async _checkWatchedInstalls(now) {
    const targets = [];
    for (const [key, w] of Array.from(this.watchedInstalls.entries())) {
      const g = this.library.games.find(x => x.id === w.gameId);
      const src = g && g.sources.find(s => s.launcher === w.launcher && String(s.externalId) === w.externalId);
      if (!src || src.installed || now - w.since > WATCH_MAX_MS) { this.watchedInstalls.delete(key); continue; }
      targets.push({ key, g, src });
    }
    if (!targets.length) return 0;
    const found = await this._localInstalls(new Set(targets.map(t => t.src.launcher)));
    let changed = 0;
    for (const t of targets) {
      const k = t.src.launcher === 'Epic' ? catalogKey(t.src.installUri) : '';
      const f = found.get(keyOf(t.src.launcher, t.src.externalId)) || (k && found.get(keyOf('Epic catalogue', k)));
      if (!f) continue;
      Object.assign(t.src, { installed: true }, f);
      this.watchedInstalls.delete(t.key);
      this.log('Installation terminée : « ' + t.g.title + ' » (' + t.src.launcher + ') est détecté.');
      changed++;
    }
    if (changed) {
      await this.persist();
      this.emit('library', { reason: 'install' });
    }
    // Linux : Heroic, Lutris et Faugus (la même lecture que « Synchroniser »).
    const rest = targets.filter(t => !t.src.installed);
    if (rest.length && this.platform === 'linux' && this.linuxDetect) {
      await this._syncLinuxLaunchers();
      const got = rest.filter(t => t.src.installed);
      for (const t of got) this.watchedInstalls.delete(t.key);
      if (got.length) { changed += got.length; this.emit('library', { reason: 'install' }); }
    }
    return changed;
  },

  // 1.1.4 (demandé) : un jeu désinstallé hors d'Omni (launcher, Windows, dossier effacé) restait « installé » ; et un jeu Steam ou Epic
  // installé hors d'Omni restait « à installer » jusqu'à « Synchroniser ». On regarde le disque (au démarrage et au retour sur la fenêtre).
  // Disque ou clé débranchés : on ne change rien. Retourne le nombre de jeux mis à jour.
  async checkRemovedInstalls(force) {
    const now = this.clock();
    if (this.checkingRemoved || (!force && this.removedAt && now - this.removedAt < REMOVED_EVERY_MS)) return 0;
    this.checkingRemoved = true;
    this.removedAt = now;
    const stat = this.gameStat || (p => fsp.stat(p));
    const readdir = this.gameReaddir || (d => fsp.readdir(d));
    // « absent » seulement quand le disque le dit clairement : un refus d'accès (dossier protégé) ne compte pas comme une désinstallation.
    const there = async p => { try { await stat(p); return true; } catch (e) { return !(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')); } };
    const list = async d => { try { return await readdir(d); } catch (e) { return null; } };
    let gone = 0, back = 0;
    try {
      for (const g of this.library.games) for (const src of g.sources) {
        if (!src.installed || src.installedManual || !src.installPath) continue;
        const win = /^[A-Za-z]:[\\/]/.test(src.installPath);
        const P = win ? path.win32 : path.posix;
        if (!P.isAbsolute(src.installPath)) continue;
        if (!(await there(win ? P.parse(src.installPath).root : P.dirname(src.installPath)))) continue;
        const exe = src.exe && P.isAbsolute(src.exe) ? src.exe : '';
        const exeThere = !!exe && await there(exe);
        let removed = false, why = 'dossier introuvable';
        if (!(await there(src.installPath))) removed = !exeThere;
        else if (src.launcher === 'Steam' && src.detectedBy === 'steam-manifest' && /^\d+$/.test(src.externalId || '') && /[\\/]steamapps[\\/]common[\\/][^\\/]+[\\/]?$/i.test(src.installPath)) {
          // Steam efface la fiche « appmanifest » en désinstallant, même quand le dossier du jeu reste
          removed = !(await there(P.join(P.dirname(P.dirname(src.installPath)), 'appmanifest_' + src.externalId + '.acf')));
          why = 'fiche Steam effacée';
        } else if (!exeThere) {
          // dossier resté après la désinstallation : vide, ou le programme du jeu qui était dedans n'y est plus
          const names = await list(src.installPath);
          removed = !!(names && !names.length) || (!!exe && P.normalize(exe).toLowerCase().startsWith(P.normalize(src.installPath).toLowerCase() + P.sep));
          why = names && !names.length ? 'dossier vide' : 'programme du jeu introuvable';
        }
        if (!removed) continue;
        Object.assign(src, { installed: false, installPath: '', exe: '', args: '' });
        delete src.omniInstalled; delete src.nileApp; delete src.legendaryApp; delete src.detectedBy; delete src.omniSteam; delete src.dlcApps; delete src.adopted;
        this.log('Jeu retiré du disque : « ' + g.title + ' » (' + src.launcher + ') repasse à « à installer » (' + why + ').');   // 2.1.5 : la raison, sans chemin
        gone++;
      }
      // 1.1.5 : DLC de GOG retirés, et fichier à lancer retrouvé pour les jeux GOG installés (« Lancement non configuré »).
      if (this._tidyGog && !this.isOff('GOG')) { try { if (await this._tidyGog()) this.emit('library', { reason: 'removed' }); } catch (e) { this.log('GOG (DLC) : ' + e.message); } }
      // L'inverse, pour Steam et Epic (leurs listes se lisent vite) : un jeu installé hors d'Omni passe à « installé ».
      const missing = [];
      for (const g of this.library.games) for (const src of g.sources) if (!src.installed && src.externalId && (src.launcher === 'Steam' || src.launcher === 'Epic')) missing.push({ g, src });
      if (missing.length) {
        const found = await this._localInstalls(new Set(missing.map(t => t.src.launcher)));
        for (const t of missing) {
          const k = t.src.launcher === 'Epic' ? catalogKey(t.src.installUri) : '';
          const f = found.get(keyOf(t.src.launcher, t.src.externalId)) || (k && found.get(keyOf('Epic catalogue', k)));
          if (!f || !f.installPath || !(await there(f.installPath))) continue;
          const names = await list(f.installPath);
          if (names && !names.length) continue;   // dossier vide : la liste du launcher n'est pas à jour
          Object.assign(t.src, { installed: true }, f);
          this.log('Jeu trouvé sur le disque : « ' + t.g.title + ' » (' + t.src.launcher + ') passe à « installé ».');
          back++;
        }
      }
      if (gone || back) {
        await this.persist();
        this.emit('library', { reason: gone ? 'uninstall' : 'install' });
        if (back) await this._flushShortcuts();
      }
    } finally {
      this.checkingRemoved = false;
    }
    return gone + back;
  },

  // 2.1.5 : ce dossier contient-il quelque chose ? Un refus d'accès (dossier protégé) compte comme « oui ».
  async _folderHasGame(dir) {
    if (!dir) return false;
    const stat = this.gameStat || (p => fsp.stat(p));
    const readdir = this.gameReaddir || (d => fsp.readdir(d));
    try { await stat(dir); } catch (e) { return !(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')); }
    try { return (await readdir(dir)).length > 0; } catch (e) { return true; }
  },

  // Parmi les dossiers notés pour un jeu, le premier qui contient vraiment quelque chose (sinon le premier noté).
  async _epicPath(dirs) {
    const list = dirs.filter(Boolean);
    for (const d of list) if (await this._folderHasGame(d)) return d;
    return list[0] || '';
  },

  // Jeux installés sur ce PC pour les launchers demandés : Map « launcher + identifiant » → champs à noter sur le jeu.
  async _localInstalls(launchers) {
    const out = new Map();
    const put = (launcher, id, fields) => {
      if (!id) return;
      const f = {};
      for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== '' && v !== 0) f[k] = v;
      out.set(keyOf(launcher, id), f);
    };
    const quiet = async (label, fn) => { try { await fn(); } catch (e) { this.log('Vérification des installations (' + label + ') : ' + (e && e.message ? e.message : e)); } };
    // 1.1.2 : installé avec Heroic (Windows) : lu en premier, pour que le launcher officiel (s'il voit aussi le jeu) garde la priorité.
    if (this.platform === 'win32' && this.heroicWin) await quiet('Heroic', async () => {
      for (const x of await heroicCore.readInstalled(this.heroicWin)) if (launchers.has(x.launcher)) put(x.launcher, x.appName, { installPath: x.installPath, detectedBy: 'heroic', altLaunchUri: x.link });
    });
    if (launchers.has('Steam')) await quiet('Steam', async () => {
      const dir = await this._steamDir();
      if (!dir) return;
      for (const x of (await steam.readInstalledGames(dir)).games) if (x.installed) put('Steam', x.appid, { installPath: x.installPath, sizeOnDisk: x.sizeOnDisk, detectedBy: 'steam-manifest' });
    });
    if (launchers.has('Epic') && this.epic && this.epic.readInstalled) await quiet('Epic', async () => {
      const r = await this.epic.readInstalled();
      // 2.1.5 : les listes d'Epic peuvent se contredire (ancienne fiche restée après un déplacement) : on garde le dossier qui contient le jeu.
      const cands = new Map();
      const add = (e, how, more) => {
        const c = { installPath: e.installPath, fields: Object.assign({ installPath: e.installPath, detectedBy: how }, more) };
        const keys = [['Epic', e.appName]];
        if (e.namespace && e.catalogItemId) keys.push(['Epic catalogue', encodeURIComponent(e.namespace) + '%3A' + encodeURIComponent(e.catalogItemId)]);
        for (const [l, id] of keys) {
          if (!id) continue;
          const k = keyOf(l, id);
          if (!cands.has(k)) cands.set(k, { launcher: l, id, list: [] });
          cands.get(k).list.unshift(c);   // la dernière lue passe devant
        }
      };
      for (const e of (r.dat && r.dat.entries) || []) add(e, 'epic-dat');
      for (const e of (r.jsonl && r.jsonl.entries) || []) add(e, 'epic-jsonl');
      for (const e of r.games || []) add(e, 'epic-item', { launchUri: e.launchUri });
      for (const x of cands.values()) {
        const dir = await this._epicPath(x.list.map(c => c.installPath));
        put(x.launcher, x.id, (x.list.find(c => c.installPath === dir) || x.list[0]).fields);
      }
    });
    if (launchers.has('Epic') && this.epic && this.epic.legendary && this.epic.legendary.installed) await quiet('Legendary', async () => {
      for (const e of await this.epic.legendary.installed()) put('Epic', e.appName, { installPath: e.installPath, legendaryApp: e.appName, detectedBy: 'legendary' });
    });
    if (this.scanner && Array.from(launchers).some(l => l !== 'Steam' && l !== 'Epic')) await quiet('launchers', async () => {
      const r = await this.scanner.scan();
      for (const [name, res] of Object.entries((r && r.launchers) || {})) {
        if (!res || !res.ok) continue;
        for (const g of res.games || []) put(canonicalLauncher(name), g.externalId, { installPath: g.installPath, launchUri: g.launchUri, exe: g.exe, args: g.args, watchExe: g.watchExe, detectedBy: 'launcher-scan' });
      }
    });
    return out;
  },

  // Des téléchargements de Steam viennent de disparaître de la liste (finis, ou arrêtés) : on relit les fiches de Steam.
  async _steamDownloadsDone(appids) {
    let games = [];
    try {
      const dir = await this._steamDir();
      if (dir) games = (await steam.readInstalledGames(dir)).games;
    } catch (e) { return 0; }
    let changed = 0;
    for (const appid of appids) {
      const found = games.find(x => x.appid === appid && x.installed);
      if (!found) continue;
      for (const g of this.library.games) for (const src of g.sources) {
        if (src.launcher !== 'Steam' || src.externalId !== appid) continue;
        if (src.installed && !(src.updateAvailable && !found.updateAvailable)) continue;
        src.installed = true;
        src.installPath = found.installPath;
        if (found.sizeOnDisk) src.sizeOnDisk = found.sizeOnDisk;
        src.updateAvailable = !!found.updateAvailable;
        this.watchedInstalls.delete(keyOf('Steam', appid));
        this.log('Téléchargement Steam terminé : « ' + g.title + ' ».');
        changed++;
      }
    }
    if (changed) {
      await this.persist();
      this.emit('library', { reason: 'install' });
      await this._flushShortcuts();
    }
    return changed;
  }
};

module.exports = { methods, EVERY_MS, WATCH_MAX_MS, PENDING_MAX_MS, REMOVED_EVERY_MS };
