'use strict';
// 1.2.2 (test) : Linux — choix du Proton (détection, téléchargement, choix par jeu) et version Linux des jeux Steam et GOG.
// Ces méthodes sont ajoutées à la classe Service (voir la fin de service.js). « protonDeps » n'existe que sous Linux (voir main.js).
const proton = require('./proton');
const steam = require('./steam');

const PUBLIC = t => ({ id: t.id, label: t.label, kind: t.kind, source: t.source, removable: t.removable });

const methods = {
  async _protonList(force) {
    if (!this.protonDeps) return [];
    if (!force && this.protonCache && this.clock() - this.protonCache.at < 60000) return this.protonCache.list;
    let libraries = [];
    try { const dir = await this._steamDir(); if (dir) libraries = await steam.readLibraryFolders(dir); } catch (e) { libraries = []; }
    let list = [];
    try { list = await proton.detect(Object.assign({}, this.protonDeps, { libraries })); }
    catch (e) { this.log('Proton : recherche impossible (' + (e && e.message ? e.message : e) + ').'); }
    this.protonCache = { list, at: this.clock() };
    return list;
  },

  _protonJobView() {
    const j = this.protonJob;
    return j ? { kind: j.kind, label: proton.KINDS[j.kind].label, phase: j.phase, done: j.done, total: j.total } : null;
  },

  // Ce que montre Options : la liste, le Proton par défaut et le téléchargement en cours.
  async protonState(force) {
    if (!this.protonDeps) return { ok: true, supported: false, list: [] };
    const list = await this._protonList(!!force);
    const auto = proton.pickAuto(list);
    return {
      ok: true, supported: true, list: list.map(PUBLIC), selected: this.settings.protonDefault || '', auto: auto ? auto.label : '',
      kinds: Object.keys(proton.KINDS).map(kind => ({ kind, label: proton.KINDS[kind].label })), job: this._protonJobView(), message: this.protonMessage || ''
    };
  },

  // Un choix acceptable : « » (automatique), un Proton trouvé, ou le nom d'une famille (« le plus récent de GE-Proton »).
  async _protonValid(id) {
    const v = String(id == null ? '' : id);
    if (!v) return '';
    if (Object.values(proton.KINDS).some(k => k.label === v)) return v;
    return (await this._protonList()).some(t => t.id === v) ? v : null;
  },

  async protonSetDefault(id) {
    const v = await this._protonValid(id);
    if (v === null) return { ok: false, message: 'Ce Proton n\'est plus là.' };
    this.settings.protonDefault = v;
    await this.settingsFile.save();
    return { ok: true, message: 'Proton par défaut enregistré.' };
  },

  // Le téléchargement continue en arrière-plan : la fenêtre « proton » reçoit l'avancement.
  protonDownload(kind) {
    if (!this.protonDeps) return { ok: false, message: 'Proton ne sert que sous Linux.' };
    if (!Object.prototype.hasOwnProperty.call(proton.KINDS, kind)) return { ok: false, message: 'Proton inconnu.' };
    const label = proton.KINDS[kind].label;
    if (this.protonJob) return { ok: false, busy: true, message: 'Un Proton est déjà en cours de téléchargement.' };
    this.protonMessage = '';
    const job = this.protonJob = { kind, phase: 'start', done: 0, total: 0, canceled: false, at: 0, stop: new AbortController() };
    job.promise = this._runProtonDownload(job);
    return { ok: true, message: label + ' : téléchargement lancé. Tu peux continuer à utiliser Omni.' };
  },

  async _runProtonDownload(job) {
    const label = proton.KINDS[job.kind].label;
    const send = () => { try { this.emit('proton', { job: this._protonJobView(), message: this.protonMessage || '' }); } catch (e) { /* affichage seulement */ } };
    try {
      send();
      const list = await this._protonList(true);
      const tar = this.protonDeps.findTar ? await this.protonDeps.findTar() : 'tar';
      const r = await proton.install(job.kind, Object.assign({}, this.protonDeps, {
        list, tar,
        canceled: () => job.canceled, signal: job.stop.signal,
        onProgress: p => {
          const changed = p.phase !== job.phase;
          job.phase = p.phase; job.done = p.done; job.total = p.total;
          const now = Date.now();
          if (changed || now - job.at > 500) { job.at = now; send(); }
        }
      }));
      this.protonMessage = r.message;
      this.log('Proton : ' + r.message);
    } catch (e) {
      this.protonMessage = e && e.code === 'canceled' ? 'Téléchargement de ' + label + ' annulé.' : label + ' : ' + (e && e.message ? e.message : e);
      this.log('Proton : ' + this.protonMessage);
    } finally {
      this.protonJob = null;
      this.protonCache = null;
      send();
    }
    try { await this._applyPendingProton(); } catch (e) { this.log('Proton : choix non écrit dans Steam (' + (e && e.message ? e.message : e) + ').'); }
  },

  // 1.3.12 (audit B6) : au démarrage, efface les restes d'un téléchargement de Proton interrompu.
  async protonSweep() {
    if (!this.protonDeps) return 0;
    let n = 0;
    try { n = await proton.sweep(this.protonDeps); } catch (e) { this.log('Proton : restes de téléchargement non vérifiés (' + (e && e.message ? e.message : e) + ').'); }
    if (n) this.log('Proton : ' + n + (n > 1 ? ' téléchargements interrompus effacés.' : ' téléchargement interrompu effacé.'));
    return n;
  },

  protonCancel() {
    if (this.protonJob) { this.protonJob.canceled = true; this.protonJob.stop.abort(); }   // 1.3.12 : l'arrêt est immédiat (avant : au prochain morceau reçu)
    return { ok: true };
  },

  async protonRemove(id) {
    const tool = (await this._protonList(true)).find(t => t.id === id);
    if (!tool) return { ok: false, message: 'Ce Proton n\'est plus là.' };
    let done = false;
    try { done = await proton.remove(tool, this.protonDeps.fs); } catch (e) { this.log('Proton : suppression impossible (' + (e && e.message ? e.message : e) + ').'); }
    this.protonCache = null;
    if (!done) return { ok: false, message: 'Omni ne supprime que les Proton qu\'il a téléchargés.' };
    if (this.settings.protonDefault === id) { this.settings.protonDefault = ''; await this.settingsFile.save(); }
    return { ok: true, message: tool.label + ' est supprimé.' };
  },

  // Le Proton à utiliser pour ce jeu (null : umu-launcher prend le sien).
  async _protonFor(src) {
    if (!this.protonDeps) return null;
    return proton.choose(await this._protonList(), (src && src.proton) || this.settings.protonDefault || '');
  },

  // Fiche du jeu : quel Proton, et peut-on le choisir ?
  async protonForGame(gameId, index) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src || !this.protonDeps || !['Steam', 'Epic', 'GOG', 'Amazon'].includes(src.launcher) || src.os === 'linux'
      || (src.launcher !== 'Steam' && !src.omniInstalled && !src.legendaryApp && !src.nileApp && !src.adopted)) return { ok: false };
    const list = await this._protonList();
    const isSteam = src.launcher === 'Steam';
    const auto = proton.choose(list, this.settings.protonDefault || '');
    return {
      ok: true, steam: isSteam, selected: src.proton || '', pending: !!src.protonPending,
      auto: !isSteam && auto ? auto.label : '', list: list.filter(t => isSteam || t.kind !== 'valve').map(PUBLIC)
    };
  },

  async protonSetGame(gameId, index, id) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src || !this.protonDeps) return { ok: false, message: 'Jeu introuvable.' };
    const v = await this._protonValid(id);
    if (v === null) return { ok: false, message: 'Ce Proton n\'est plus là.' };
    if (v) src.proton = v; else delete src.proton;
    let message = 'Proton enregistré pour « ' + g.title + ' ».';
    let ok = true;
    if (src.launcher === 'Steam') {
      try {
        const r = await this._applySteamProton(src);
        if (r === 'steam-open') message = 'Steam est ouvert : ferme-le, puis lance le jeu depuis Omni pour que le choix soit écrit dans Steam.';
        else if (r === 'wait') message = 'Ce Proton n\'est pas encore installé : le choix sera écrit dans Steam après son téléchargement.';
        else if (r === 'done') message = 'Choix écrit dans Steam pour « ' + g.title + ' ».';
      } catch (e) {
        this.log('Proton : réglage de Steam non modifié (' + (e && e.message ? e.message : e) + ').');
        ok = false;
        message = 'Je n\'ai pas pu changer le réglage de Steam : choisis le Proton dans Steam (Propriétés › Compatibilité).';
      }
    }
    await this.persist();
    return { ok, message };
  },

  // Écrit dans Steam le Proton choisi pour ce jeu. Renvoie 'done', 'steam-open', 'wait' ou ''.
  async _applySteamProton(src) {
    if (!this.protonDeps || !src || src.launcher !== 'Steam' || !/^\d+$/.test(String(src.externalId || ''))) return '';
    const wanted = src.proton || '';
    if (!wanted && !src.protonApplied) { delete src.protonPending; return ''; }   // jamais touché : Steam garde son réglage
    let tool = null;
    if (wanted) {
      const list = await this._protonList();
      tool = proton.choose(list, wanted);
      const family = proton.kindOf(wanted);
      if (!tool || (!list.some(t => t.id === wanted) && family !== 'autre' && tool.kind !== family)) { src.protonPending = true; return 'wait'; }
    }
    if (this.protonDeps.steamRunning && await this.protonDeps.steamRunning()) { src.protonPending = true; return 'steam-open'; }
    const dir = await this._steamDir();
    if (!dir) return '';
    await proton.applyMapping(dir, src.externalId, tool ? tool.internal : '', this.protonDeps.fs);
    if (tool) src.protonApplied = true; else delete src.protonApplied;
    delete src.protonPending;
    return 'done';
  },

  async _applyPendingProton() {
    let changed = 0;
    for (const g of this.library.games) for (const src of g.sources) {
      if (src.protonPending && src.installed && await this._applySteamProton(src) === 'done') changed++;
    }
    if (changed) await this.persist();
    return changed;
  },

  // ---------- Version Linux ----------

  // « linux » quand le jeu existe en version Linux, « windows » sinon, « » quand on ne sait pas.
  async _linuxBuild(src) {
    if (this.platform !== 'linux') return '';
    const id = String(src.externalId || '');
    const key = src.launcher + ':' + id;
    this.buildCache = this.buildCache || new Map();
    if (this.buildCache.has(key)) return this.buildCache.get(key);
    let out = '';
    try {
      if (src.launcher === 'Steam' && this.steamdl && this.steamdl.aurelia.platforms) {
        const list = await this.steamdl.aurelia.platforms(id);
        if (list) out = list.includes('linux') ? 'linux' : 'windows';
      } else if (src.launcher === 'GOG' && this.gog && this.gog.gogdl && this.gog.gogdl.info) {
        out = (await this.gog.gogdl.info(id, this.settings.lang, 'linux')) ? 'linux' : 'windows';
      } else if (src.launcher === 'Epic' || src.launcher === 'Amazon') out = 'windows';
    } catch (e) {
      this.log('Version Linux (' + src.launcher + ' ' + id + ') : ' + (e && e.message ? e.message : e));
    }
    if (out) this.buildCache.set(key, out);
    return out;
  },

  // La liste proposée dans la fenêtre « Installer ».
  async _protonChoices(src) {
    const list = await this._protonList(true);
    const isSteam = src.launcher === 'Steam';
    const usable = list.filter(t => isSteam || t.kind !== 'valve');
    const auto = proton.choose(list, this.settings.protonDefault || '');
    const has = kind => list.some(t => t.kind === kind);
    return {
      steam: isSteam, none: !usable.length, auto: !isSteam && auto ? auto.label : '',
      list: usable.map(PUBLIC),
      downloads: Object.keys(proton.KINDS).filter(k => !has(k)).map(kind => ({ kind, label: proton.KINDS[kind].label }))
    };
  },

  // Le choix fait dans la fenêtre « Installer » : « » (automatique), un Proton trouvé, ou « download:ge » (à télécharger).
  async _protonAtInstall(src, choice) {
    if (!this.protonDeps || choice === undefined || choice === null) return;
    const m = /^download:([a-z]+)$/.exec(String(choice));
    if (m) {
      if (!Object.prototype.hasOwnProperty.call(proton.KINDS, m[1])) return;
      src.proton = proton.KINDS[m[1]].label;
      this.protonDownload(m[1]);
      return;
    }
    const v = await this._protonValid(choice);
    if (v) src.proton = v; else delete src.proton;
  }
};

module.exports = { methods };
