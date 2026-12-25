'use strict';
// 1.0.1 (test) : file d'installation intégrée (Epic par Legendary, GOG par gogdl, Amazon par Nile).
//
// Un seul téléchargement à la fois (les autres attendent leur tour). Le programme de téléchargement, le disque et l'horloge sont injectés :
// tout est testable sans Internet. Ce module ne touche pas à la bibliothèque : « onFinish » le fait (voir service.js).
// 1.1.3 (demandé) : pause et reprise, ordre de la file, nouvel essai après une coupure d'Internet, et liste gardée sur le disque pour reprendre
// après la fermeture d'Omni ou l'extinction du PC. Les programmes de téléchargement reprennent eux-mêmes les fichiers déjà reçus.

const { hideSecrets } = require('./exec');

const LOGIN_ERR = /(no saved credentials|not logged in|login failed|invalid_grant|refresh token|re-?authenticate|please log in|unauthori[sz]ed)/i;
const SPACE_ERR = /(no space left|not enough (free )?(disk )?space|insufficient (disk )?space|enospc|disk is full|espace insuffisant)/i;
const NET_ERR = /(connection(error| reset| aborted| refused)?|timed? ?out|name resolution|temporary failure|getaddrinfo|network is unreachable|remote end closed)/i;

// Attentes avant un nouvel essai après une coupure (puis on abandonne).
const RETRY_MS = [15000, 60000, 180000, 600000, 600000];
const PENDING = new Set(['waiting', 'running', 'paused']);
// Ce qu'on garde d'une tâche pour la reprendre plus tard (ni fonction, ni débit).
const SAVED = ['launcher', 'appId', 'title', 'gameId', 'index', 'base', 'path', 'library', 'lang', 'dlc', 'dlcApps', 'build', 'os', 'mode', 'folderName', 'watchDir', 'bytesTotal', 'bytesDone', 'percent', 'state'];

// Message simple pour la personne ; le détail technique est dans journal.txt.
function describeFailure(launcher, tail) {
  const text = String(tail || '');
  if (SPACE_ERR.test(text)) return 'Pas assez de place sur le disque choisi.';
  if (LOGIN_ERR.test(text)) return 'Ta connexion à ' + launcher + ' a expiré : reconnecte-toi dans la page « Connexion ».';
  if (NET_ERR.test(text)) return 'La connexion à Internet s\'est coupée. Relance « Installer » : le téléchargement reprend là où il s\'est arrêté.';
  if (/Close Steam and run the command again/.test(text)) return 'Steam est ouvert et doit être fermé pour ce jeu : quitte Steam (icône près de l\'horloge), puis relance l\'installation.';
  return 'L\'installation a échoué (détails dans journal.txt).';
}

class Installer {
  constructor(o) {
    const opts = o || {};
    this.runners = opts.runners || {};          // { Epic: async (job, onProgress) => { done, cancel }, GOG: …, Amazon: … }
    this.log = opts.log || (() => {});
    this.emit = opts.emit || (() => {});
    this.clock = opts.clock || (() => Date.now());
    this.onFinish = opts.onFinish || null;      // async (job, résultat) : met à jour la bibliothèque ; peut renvoyer { message }
    this.probe = opts.probe || null;            // async (job) => octets déjà écrits (secours quand le programme ne donne aucun pourcentage)
    this.probeMs = opts.probeMs === undefined ? 4000 : opts.probeMs;
    this.max = opts.maxParallel || 1;
    this.keepMs = opts.keepMs === undefined ? 60000 : opts.keepMs;
    this.throttleMs = opts.throttleMs === undefined ? 800 : opts.throttleMs;
    this.jobs = [];
    this.seq = 0;
    this.lastEmit = 0;
    this.timer = null;
    this.idleWaiters = [];
    this.save = opts.save || null;              // (liste) => garde la file sur le disque
    this.onEnd = opts.onEnd || null;            // (tâche) => notification de fin
    this.retryMs = opts.retryMs || RETRY_MS;
    this.retryTimer = null;
    this.closing = false;
  }

  static describeFailure(launcher, tail) { return describeFailure(launcher, tail); }

  active() { return this.jobs.filter(j => j.state === 'waiting' || j.state === 'running'); }

  pending() { return this.jobs.filter(j => PENDING.has(j.state)); }

  // La file à garder : tout ce qui n'est pas fini (« en cours » redevient « en attente »).
  saved() {
    return this.pending().map(j => {
      const o = {};
      for (const k of SAVED) if (j[k] !== undefined) o[k] = j[k];
      o.state = j.state === 'paused' ? 'paused' : 'waiting';
      return o;
    });
  }

  _persist() {
    if (!this.save || this.closing) return;
    try { const r = this.save(this.saved()); if (r && r.catch) r.catch(e => this.log('Téléchargements : liste non gardée (' + (e && e.message ? e.message : e) + ').')); }
    catch (e) { this.log('Téléchargements : liste non gardée (' + (e && e.message ? e.message : e) + ').'); }
  }

  // Au démarrage : remet la file gardée. resume = false : tout revient en pause.
  restore(list, resume) {
    let n = 0;
    for (const o of Array.isArray(list) ? list : []) {
      if (!o || !this.runners[o.launcher] || !o.appId || this.pending().some(j => j.launcher === o.launcher && j.appId === String(o.appId))) continue;
      const spec = {};
      for (const k of SAVED) if (o[k] !== undefined && k !== 'state') spec[k] = o[k];
      spec.appId = String(spec.appId);
      const paused = !resume || o.state === 'paused';
      this.jobs.push(Object.assign(this._blank(), spec, {
        state: paused ? 'paused' : 'waiting',
        message: paused ? 'En pause. Les fichiers déjà reçus sont gardés.' : ''
      }));
      n++;
    }
    if (n) { this._persist(); this._notify(true); this._pump(); }
    return n;
  }

  _blank() {
    return { id: 'i' + (++this.seq), state: 'waiting', mode: 'install', percent: null, speed: 0, etaSeconds: null, bytesDone: 0, bytesTotal: 0,
      message: '', startedAt: null, finishedAt: null, cancel: null, canceled: false, pausing: false, retries: 0, notBefore: 0 };
  }

  has(launcher, appId) { return this.pending().some(j => j.launcher === launcher && j.appId === appId); }

  snapshot() {
    const now = this.clock();
    this.jobs = this.jobs.filter(j => PENDING.has(j.state) || now - (j.finishedAt || 0) < this.keepMs).slice(-30);
    return {
      items: this.jobs.map(j => ({
        id: j.id, launcher: j.launcher, appId: j.appId, title: j.title, gameId: j.gameId, state: j.state,
        percent: j.percent, speed: j.speed, etaSeconds: j.etaSeconds, bytesDone: j.bytesDone, bytesTotal: j.bytesTotal,
        message: j.message, folder: j.folderName || '', mode: j.mode || 'install'
      })),
      at: now
    };
  }

  _notify(force) {
    const now = this.clock();
    if (!force && now - this.lastEmit < this.throttleMs) {
      if (!this.timer) {
        this.timer = setTimeout(() => { this.timer = null; this._notify(true); }, this.throttleMs);
        if (this.timer.unref) this.timer.unref();
      }
      return;
    }
    this.lastEmit = now;
    try { this.emit('installs', this.snapshot()); } catch (e) { /* l'affichage ne doit jamais gêner l'installation */ }
  }

  // spec : { launcher, appId, title, gameId, index, base, path?, bytesTotal?, … } ; renvoie la tâche (ou celle déjà en cours).
  enqueue(spec) {
    const dup = this.pending().find(j => j.launcher === spec.launcher && j.appId === spec.appId);
    if (dup) { if (dup.state === 'paused') this.resume(dup.id); return dup; }
    const job = Object.assign(this._blank(), spec, { bytesTotal: Number(spec.bytesTotal) || 0 });
    this.jobs.push(job);
    this._persist();
    this._notify(true);
    this._pump();
    return job;
  }

  pause(id) {
    const job = this.jobs.find(j => j.id === id);
    if (!job) return false;
    if (job.state === 'waiting') { job.state = 'paused'; job.message = 'En pause. Les fichiers déjà reçus sont gardés.'; this._persist(); this._notify(true); return true; }
    if (job.state !== 'running' || job.canceled) return false;
    job.pausing = true;
    if (job.cancel) { try { job.cancel(); } catch (e) { /* déjà terminé */ } }
    return true;
  }

  resume(id) {
    const job = this.jobs.find(j => j.id === id);
    if (!job || (job.state !== 'paused' && job.state !== 'error')) return false;
    Object.assign(job, { state: 'waiting', message: '', canceled: false, pausing: false, retries: 0, notBefore: 0, finishedAt: null });
    this._persist();
    this._notify(true);
    this._pump();
    return true;
  }

  // « Passer en premier » : devant les autres tâches en attente.
  first(id) {
    const job = this.jobs.find(j => j.id === id);
    if (!job || job.state !== 'waiting') return false;
    this.jobs.splice(this.jobs.indexOf(job), 1);
    const at = this.jobs.findIndex(j => j.state === 'waiting');
    this.jobs.splice(at < 0 ? this.jobs.length : at, 0, job);
    job.notBefore = 0;
    this._persist();
    this._notify(true);
    this._pump();
    return true;
  }

  _pump() {
    if (this.closing) return;
    while (this.active().filter(j => j.state === 'running').length < this.max) {
      const now = this.clock();
      const next = this.jobs.find(j => j.state === 'waiting' && (j.notBefore || 0) <= now);
      if (!next) break;
      next.state = 'running';
      next.message = '';
      next.startedAt = now;
      this._run(next);
    }
    this._armRetry();
  }

  _armRetry() {
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    const times = this.jobs.filter(j => j.state === 'waiting' && j.notBefore > this.clock()).map(j => j.notBefore);
    if (!times.length) return;
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this._pump(); }, Math.max(10, Math.min(...times) - this.clock()));
    if (this.retryTimer.unref) this.retryTimer.unref();
  }

  async _run(job) {
    const onProgress = (p) => {
      if (job.state !== 'running') return;
      if (typeof p.percent === 'number') job.percent = Math.max(0, Math.min(100, p.percent));
      if (typeof p.speed === 'number') job.speed = p.speed;
      if (typeof p.etaSeconds === 'number') job.etaSeconds = p.etaSeconds;
      if (typeof p.bytesDone === 'number') { if (p.bytesDone > job.bytesDone) job.retries = 0; job.bytesDone = p.bytesDone; }
      if (typeof p.bytesTotal === 'number' && p.bytesTotal > 0) job.bytesTotal = p.bytesTotal;
      this._notify(false);
    };
    let probeTimer = null;
    let result;
    try {
      const runner = this.runners[job.launcher];
      if (!runner) throw new Error('installation non disponible pour ' + job.launcher);
      const run = await runner(job, onProgress);
      job.cancel = run.cancel;
      if (job.canceled || job.pausing || this.closing) run.cancel();   // « Annuler » ou « Pause » demandé pendant le démarrage
      if (this.probe && this.probeMs > 0) {
        // Secours : si le programme ne donne aucun pourcentage, on suit la taille du dossier.
        probeTimer = setInterval(async () => {
          if (job.state !== 'running' || job.percent !== null) return;
          try {
            const bytes = await this.probe(job);
            if (typeof bytes === 'number' && bytes >= 0 && job.state === 'running') {
              job.bytesDone = bytes;
              if (job.bytesTotal > 0) job.percent = Math.max(0, Math.min(99, bytes / job.bytesTotal * 100));
              this._notify(false);
            }
          } catch (e) { /* facultatif */ }
        }, this.probeMs);
        if (probeTimer.unref) probeTimer.unref();
      }
      result = await run.done;
    } catch (e) {
      result = { code: -1, canceled: false, tail: String(e && e.message ? e.message : e), error: e };
    } finally {
      if (probeTimer) clearInterval(probeTimer);
    }
    job.cancel = null;
    job.speed = 0;
    job.etaSeconds = null;
    if (this.closing) return;   // Omni se ferme : la tâche reste dans la liste gardée et reprendra
    if (job.pausing && !job.canceled && !(result && result.code === 0)) {
      job.pausing = false;
      job.state = 'paused';
      job.message = 'En pause. Les fichiers déjà reçus sont gardés.';
      this._persist();
      this._notify(true);
      this._pump();
      return;
    }
    job.pausing = false;
    const tailText = String((result && result.tail) || '');
    const netCut = result && result.code !== 0 && !job.canceled && !result.canceled && NET_ERR.test(tailText) && !SPACE_ERR.test(tailText) && !LOGIN_ERR.test(tailText);
    if (netCut) {
      if (job.retries < this.retryMs.length) {
        job.notBefore = this.clock() + this.retryMs[job.retries++];
        job.state = 'waiting';
        job.message = 'Connexion coupée : nouvel essai tout seul dans un moment.';
      } else {
        job.state = 'paused';
        job.retries = 0;
        job.message = 'Pas de connexion : en pause. Clique sur « Reprendre » quand Internet revient.';
      }
      this._persist();
      this._notify(true);
      this._pump();
      return;
    }
    if (job.canceled || (result && result.canceled)) {
      job.state = 'canceled';
      job.message = job.mode === 'install' ? 'Installation annulée. Les fichiers déjà reçus sont gardés : « Installer » reprend où elle s\'est arrêtée.' : 'Annulé. Les fichiers déjà reçus sont gardés.';
    } else if (result && result.code === 0) {
      job.percent = 100;
      job.state = 'done';
      job.message = '';
      if (this.onFinish) {
        try {
          const r = await this.onFinish(job, result);
          if (r && r.message) job.message = r.message;
          if (r && r.warning) { job.warning = r.warning; if (!job.message) job.message = r.warning; }
        } catch (e) {
          this.log(job.launcher + ' : installation terminée, mais la bibliothèque n\'a pas pu être mise à jour (' + (e && e.message ? e.message : e) + ').');
          job.warning = 'Le jeu est installé, mais Omni Gaming n\'a pas pu le retrouver : lance « Synchroniser ».';
          job.message = job.warning;
        }
      }
    } else {
      job.state = 'error';
      job.message = describeFailure(job.launcher, result && result.tail);
      // 1.2.13 : toujours écrit dans le journal, avec le nom du jeu (les adresses, qui peuvent porter un jeton, sont retirées).
      const said = hideSecrets(String((result && result.tail) || '').split('\n').filter(Boolean).slice(-3).join(' | ').replace(/https?:\/\/\S+/g, '<adresse>')).slice(0, 400);
      this.log('Installation : « ' + job.title + ' » (' + job.launcher + ') a échoué' + (said ? ' — ' + said : '') + '.');
    }
    job.finishedAt = this.clock();
    this._persist();
    this._notify(true);
    if (this.onEnd && (job.state === 'done' || job.state === 'error')) { try { this.onEnd(job); } catch (e) { /* la notification est facultative */ } }
    this._pump();
    if (!this.active().length) { const w = this.idleWaiters; this.idleWaiters = []; for (const f of w) f(); }
  }

  cancel(id) {
    const job = this.jobs.find(j => j.id === id);
    if (!job) return false;
    if (job.state === 'waiting' || job.state === 'paused') {
      job.state = 'canceled'; job.canceled = true; job.finishedAt = this.clock();
      job.message = job.mode === 'install' ? 'Installation annulée.' : 'Annulé.';
      this._persist();
      this._notify(true);
      return true;
    }
    if (job.state === 'running') {
      job.canceled = true;
      if (job.cancel) { try { job.cancel(); } catch (e) { /* déjà terminé */ } }
      return true;
    }
    return false;
  }

  // À la fermeture d'Omni Gaming : rien ne doit continuer à télécharger en cachette. La liste est gardée AVANT d'arrêter : rien n'est perdu.
  cancelAll() { for (const j of this.active()) this.cancel(j.id); }

  shutdown() {
    if (this.closing) return;
    this._persist();
    this.closing = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    for (const j of this.jobs) if (j.state === 'running' && j.cancel) { try { j.cancel(); } catch (e) { /* déjà terminé */ } }
  }

  // Pour les tests : attend la fin de toutes les tâches.
  idle() { return this.active().length ? new Promise(r => this.idleWaiters.push(r)) : Promise.resolve(); }
}

module.exports = { Installer, describeFailure, RETRY_MS };
