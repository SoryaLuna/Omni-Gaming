'use strict';
// 2.1.5 (demandé) : sauvegardes en ligne (jeux Epic et GOG téléchargés par Omni) : les demandes de l'interface. Voir core/cloudsaves.js.
// 2.1.6 (demandé) : après un téléchargement, la sauvegarde en ligne est récupérée toute seule s'il n'y a aucune partie sur l'ordinateur.
// 2.1.7 (demandé) : la même chose pour les jeux déjà installés ; au lancement, si les deux parties sont différentes, Omni demande laquelle
// utiliser (le choix peut être retenu jeu par jeu) ; à la fermeture du jeu, la partie est envoyée en ligne.
// Ce qui est noté sur la ligne du jeu (jamais envoyé ailleurs) : saveChoice (choix retenu), saveSynced (empreinte de la dernière partie
// identique des deux côtés), savePending (la dernière partie n'a peut-être pas été envoyée), cloudSeen (la version en ligne au lancement),
// saveSwept (jeu déjà installé, déjà regardé).

const path = require('path');
const linuxrun = require('./linuxrun');
const playsession = require('./playsession');

const PREFIX_TIMEOUT_MS = 20 * 60 * 1000;   // la première fois, Proton est téléchargé
const COPYING = 'Les sauvegardes de ce jeu sont en cours de copie : attends la fin.';
// Ce qui est noté dans le journal pour chaque recherche (le titre et le magasin seulement : ni chemin ni identifiant).
const OUTCOME = { restored: 'sauvegarde en ligne récupérée', kept: 'une partie différente est déjà là, rien changé', same: 'déjà identique', none: 'rien en ligne', unsupported: 'pas de sauvegarde en ligne', 'pc-only': 'partie seulement sur ce PC', differ: 'les deux parties sont différentes', failed: 'échec' };

// Seulement les jeux qu'Omni a téléchargés lui-même (les autres sont suivis par leur launcher).
const handles = src => !!src && !!src.installed
  && ((src.launcher === 'Epic' && !!src.legendaryApp) || (src.launcher === 'GOG' && !!src.omniInstalled && src.os !== 'linux'));

const methods = {
  _cloudTarget(gameId, index) {
    const game = this.library.games.find(x => x.id === gameId);
    const src = game && game.sources[index];
    if (!this.cloudSaves || !handles(src)) return { error: 'Les sauvegardes en ligne ne sont pas disponibles pour ce jeu.' };
    if (this.running.has(game.id) || this.launching.has(game.id)) return { error: 'Ferme le jeu avant de toucher à ses sauvegardes.' };
    if (this.cloudRestoring && this.cloudRestoring.has(game.id)) return { error: COPYING };
    return { game, src };
  },

  _logSaves(g, src, when, r) {
    const why = (r.why ? ' (' + r.why + ')' : '') + (r.state === 'failed' && r.message ? ' ' + r.message : '');
    this.log('Sauvegardes en ligne : « ' + g.title + ' » (' + src.launcher + '), ' + when + ' : ' + (OUTCOME[r.state] || r.state) + why);
  },

  // Attend que la copie en cours (une seule à la fois) soit finie.
  async _cloudIdle(seconds) {
    for (let i = 0; this.cloudSaves.busy && i < seconds * 5; i++) await new Promise(done => setTimeout(done, 200));
    return !this.cloudSaves.busy;
  },

  async _saveQuietly() {
    try { await this.persist(); } catch (e) { this.log('Sauvegardes en ligne : réglage non enregistré (' + (e && e.code ? e.code : 'inconnue') + ').'); }
  },

  // Le choix fait sur la fiche : '' (me demander), 'cloud' (toujours en ligne) ou 'pc' (toujours ce PC).
  async setSaveChoice(gameId, index, value) {
    const game = this.library.games.find(x => x.id === gameId);
    const src = game && game.sources[index];
    if (!this.cloudSaves || !handles(src) || !['', 'cloud', 'pc'].includes(value)) return { ok: false, message: 'Les sauvegardes en ligne ne sont pas disponibles pour ce jeu.' };
    if (value) src.saveChoice = value; else delete src.saveChoice;
    await this._saveQuietly();
    this.emit('library', { reason: 'saves' });
    return { ok: true };
  },

  async cloudSaveCheck(gameId, index) {
    const t = this._cloudTarget(gameId, index);
    return t.error ? { ok: false, message: t.error } : this.cloudSaves.check(t.game, t.src);
  },

  async cloudSaveApply(gameId, index, choice, token) {
    const t = this._cloudTarget(gameId, index);
    if (t.error) return { ok: false, message: t.error };
    const r = await this.cloudSaves.apply(t.game, t.src, choice, token);
    if (r.ok && r.print) { t.src.saveSynced = r.print; delete t.src.savePending; await this._saveQuietly(); }
    return r;
  },

  // Juste avant « Jouer ». Rend {} (rien à voir avec les sauvegardes), { stop } (ne pas lancer : la fenêtre de choix, ou un message) ou
  // { session } (lancer ; « seen » : la version en ligne à ce moment, pour l'envoi à la fermeture).
  async _savesBeforeLaunch(game, src, answer) {
    if (!this.cloudSaves || !handles(src) || this.running.has(game.id) || this.trackEntries.has(game.id + '|' + src.launcher)) return {};
    if (!(await this._cloudIdle(120))) return { stop: { ok: false, message: 'Une autre sauvegarde est en cours de lecture : attends la fin.' } };
    const key = game.id + '|' + src.launcher;
    if (!this.cloudAsked) this.cloudAsked = new Map();
    const asked = this.cloudAsked.get(key);
    const unread = '« ' + game.title + ' » : sauvegarde en ligne illisible, le jeu démarre avec la partie de ce PC.';

    // La réponse à la fenêtre de choix.
    if (answer && (answer.choice === 'pc' || answer.choice === 'cloud') && asked && asked.token === answer.token) {
      this.cloudAsked.delete(key);
      if (answer.choice === 'cloud') {
        const r = await this.cloudSaves.apply(game, src, 'cloud', asked.token);
        if (r.changed) return this._savesBeforeLaunch(game, src, null);   // tout a changé depuis : on remontre
        if (!r.ok) return { stop: { ok: false, message: r.message } };
      }
      if (answer.remember === true) src.saveChoice = answer.choice; else delete src.saveChoice;
      return { session: { seen: asked.cloudPrint, synced: answer.choice === 'cloud' ? asked.cloudPrint : '' } };
    }

    const r = await this.cloudSaves.beforeLaunch(game, src, this.platform === 'linux' ? () => this._prepareWineFolder(game, src) : null);
    this._logSaves(game, src, 'au lancement', r);
    if (r.state === 'unsupported') return {};
    if (r.state === 'failed') {
      return { session: { seen: '', note: unread } };
    }
    if (r.state === 'none' || r.state === 'pc-only') return { session: { seen: r.cloudPrint } };
    if (r.state === 'same') return { session: { seen: r.cloudPrint, synced: r.pcPrint } };
    if (r.state === 'restored') return { session: { seen: r.cloudPrint, synced: r.cloudPrint, note: '« ' + game.title + ' » démarre avec ta sauvegarde en ligne, qui vient d\'être récupérée.' } };

    // Les deux parties sont différentes. Un choix retenu ne sert jamais à écraser une partie d'ici qui n'a pas été envoyée.
    const unsent = !!src.savePending || (src.saveChoice === 'cloud' && !!src.saveSynced && r.pcPrint !== src.saveSynced);
    if (!unsent && src.saveChoice === 'pc') return { session: { seen: r.cloudPrint } };
    if (!unsent && src.saveChoice === 'cloud') {
      const done = await this.cloudSaves.apply(game, src, 'cloud', r.token);
      if (done.ok) return { session: { seen: r.cloudPrint, synced: r.cloudPrint, note: '« ' + game.title + ' » démarre avec la partie en ligne (ton choix retenu).' } };
      if (!done.changed) return { session: { seen: '', note: unread } };
    }
    this.cloudAsked.set(key, { token: r.token, cloudPrint: r.cloudPrint });
    return { stop: { ok: false, saveChoice: { token: r.token, pc: r.pc, cloud: r.cloud, remembered: src.saveChoice || '', unsent } } };
  },

  // Un numéro par jeu, augmenté à chaque nouveau « Jouer » : la fin d'une partie d'avant n'envoie alors plus rien pendant qu'on relance.
  _saveSession(gameId, src) { return (this.saveSessions && this.saveSessions.get(gameId + '|' + src.launcher)) || 0; },

  // « Jouer » avec les sauvegardes : appelé par launch (service.js), qui empêche déjà le double clic.
  async _launchWithSaves(game, src, index, mode, answer) {
    if (this.cloudSaves && handles(src) && !this.running.has(game.id)) {
      if (!this.saveSessions) this.saveSessions = new Map();
      this.saveSessions.set(game.id + '|' + src.launcher, this._saveSession(game.id, src) + 1);
    }
    const saves = await this._savesBeforeLaunch(game, src, answer);
    if (saves.stop) return saves.stop;
    const session = saves.session;
    if (!session) return this._launchNow(game.id, index, mode);
    const before = { savePending: src.savePending, cloudSeen: src.cloudSeen };
    src.savePending = true;
    src.cloudSeen = session.seen;
    if (session.synced) src.saveSynced = session.synced;
    let r = null;
    try {
      r = await this._launchNow(game.id, index, mode);
    } finally {
      if (!r || !r.ok) for (const k of Object.keys(before)) { if (before[k] === undefined) delete src[k]; else src[k] = before[k]; }
      await this._saveQuietly();
    }
    if (r.ok && session.note) r.message = session.note;
    return r;
  },

  // À la fermeture du jeu : la partie est envoyée en ligne. La promesse rendue ne sert qu'aux tests.
  _sendSavesAfterGame(g, src) {
    if (!this.cloudSaves || !handles(src) || !src.savePending) return Promise.resolve();
    return this._queueSaves(g, () => this._sendSaves(g, src));
  },

  // Une copie à la fois ; pendant ce temps, « Jouer » attend la fin pour ce jeu (service.js, launch).
  _queueSaves(g, job) {
    if (!this.cloudRestoring) this.cloudRestoring = new Set();
    this.cloudRestoring.add(g.id);
    this.cloudChain = (this.cloudChain || Promise.resolve()).then(job)
      .catch(e => this.log('Sauvegardes en ligne : copie interrompue (' + (e && e.code ? e.code : e && e.name ? e.name : 'inconnue') + ').'))
      .then(() => { this.cloudRestoring.delete(g.id); });
    return this.cloudChain;
  },

  async _sendSaves(g, src) {
    await this.sleep(this.track.saveSettleMs);   // le jeu finit d'écrire sa partie
    const target = playsession.watchTarget(src);
    if (target && await this._isRunning(target)) return;   // toujours (ou de nouveau) ouvert : la question sera posée au prochain lancement
    await this._cloudIdle(900);
    const r = await this.cloudSaves.send(g, src, src.cloudSeen || src.saveSynced || '');
    if (['sent', 'same', 'nothing', 'unsupported'].includes(r.state)) {
      delete src.savePending;
      delete src.cloudSeen;
      if (r.print) src.saveSynced = r.print;
      await this._saveQuietly();
    }
    const say = (message, error) => this.emit('notice', { message, error: !!error });
    if (r.state === 'sent') say('« ' + g.title + ' » : ta partie a été envoyée en ligne.');
    else if (r.state === 'changed') say('« ' + g.title + ' » : la sauvegarde en ligne a changé pendant que tu jouais. Omni n\'a rien envoyé et te demandera au prochain lancement.', true);
    else if (r.state === 'unknown') say('« ' + g.title + ' » : la sauvegarde en ligne n\'avait pas pu être lue au lancement. Omni n\'a rien envoyé et te demandera au prochain lancement.', true);
    else if (r.state === 'failed') {
      this.log('Sauvegardes en ligne : « ' + g.title + ' » : ' + r.message);
      say('« ' + g.title + ' » : envoi impossible. Ta partie reste sur ce PC, Omni reposera la question au prochain lancement.', true);
    }
  },

  // Les jeux déjà installés (à l'ouverture d'Omni) : la sauvegarde en ligne est récupérée là où il n'y a aucune partie. Une fois par jeu.
  sweepSaves() {
    if (!this.cloudSaves) return Promise.resolve();
    const todo = [];
    // 2.1.8 : les jeux GOG sont revus une fois, car certains avaient été classés à tort « sans sauvegarde en ligne ».
    for (const g of this.library.games) for (const src of g.sources) if (handles(src) && (!src.saveSwept || (src.launcher === 'GOG' && !src.saveSweptGog))) todo.push([g, src]);
    if (!todo.length) return Promise.resolve();
    if (!this.cloudRestoring) this.cloudRestoring = new Set();
    this.cloudSweep = (async () => {
      const got = [];
      for (const [g, src] of todo) {
        if (!handles(src) || this.running.has(g.id) || this.launching.has(g.id) || this.cloudRestoring.has(g.id)) continue;
        await this._queueSaves(g, async () => {
          await this._cloudIdle(900);
          const r = await this.cloudSaves.restore(g, src, this.platform === 'linux' ? () => this._prepareWineFolder(g, src) : null);
          this._logSaves(g, src, 'jeu déjà installé', r);
          if (r.state === 'failed') return;
          src.saveSwept = true;
          if (src.launcher === 'GOG') src.saveSweptGog = true;
          if (r.print) src.saveSynced = r.print;
          if (r.state === 'restored') got.push(g.title);
          await this._saveQuietly();
        });
      }
      if (got.length === 1) this.emit('notice', { message: '« ' + got[0] + ' » : ta sauvegarde en ligne a été récupérée.' });
      else if (got.length) this.emit('notice', { message: 'Sauvegardes en ligne récupérées pour ' + got.length + ' jeux.' });
    })();
    return this.cloudSweep;
  },

  // Après une installation. La promesse rendue ne sert qu'aux tests.
  _restoreSavesAfterInstall(g, src) {
    if (!this.cloudSaves || !handles(src)) return Promise.resolve();
    return this._queueSaves(g, () => this._restoreSaves(g, src));
  },

  async _restoreSaves(g, src) {
    await this._cloudIdle(900);   // une comparaison demandée à la main est peut-être en cours
    if (!src.installed || this.running.has(g.id)) return;
    const r = await this.cloudSaves.restore(g, src, this.platform === 'linux' ? () => this._prepareWineFolder(g, src) : null);
    this._logSaves(g, src, 'après installation', r);
    if (r.state !== 'failed') { src.saveSwept = true; if (src.launcher === 'GOG') src.saveSweptGog = true; if (r.print) src.saveSynced = r.print; await this._saveQuietly(); }
    const say = (message, error) => this.emit('notice', { message, error: !!error });
    if (r.state === 'restored') say('« ' + g.title + ' » : ta sauvegarde en ligne a été récupérée.');
    else if (r.state === 'kept') say('« ' + g.title + ' » : une partie existe déjà sur cet appareil, Omni n\'y a pas touché. Au prochain lancement, il te demandera laquelle utiliser.');
    else if (r.state === 'failed') {
      say('« ' + g.title + ' » : la sauvegarde en ligne n\'a pas pu être récupérée. Réessaie depuis sa fiche, avec « Sauvegarde en ligne ».', true);
    }
  },

  // Linux : le faux Windows d'un jeu n'existe qu'à partir de son premier lancement. Omni le crée ici sans lancer le jeu (« umu-run "" »).
  async _prepareWineFolder(g, src) {
    const io = this.linuxRun;
    if (!io) return false;
    const prefix = linuxrun.prefixFor(io.home, src.launcher, src.externalId || g.id);
    const users = path.posix.join(prefix, 'drive_c', 'users');
    if (await io.exists(users)) return true;
    let runner = await linuxrun.findRunner(io);
    if (!runner) return false;
    if (runner.own && io.nixUmu) {   // NixOS et GLF-OS sans Steam : voir core/nixumu.js
      const got = await io.nixUmu(g.title);
      if (!got.ok) return false;
      if (got.path) runner = { kind: 'umu', path: got.path, nix: true };
    }
    this.emit('notice', { message: '« ' + g.title + ' » : Omni prépare le jeu pour y mettre ta sauvegarde en ligne. Ça peut prendre quelques minutes.' });
    await io.mkdir(prefix);
    const tool = runner.kind === 'umu' ? await this._protonFor(src) : null;
    const env = Object.assign(linuxrun.environment(src.launcher, prefix, io.env), tool ? { PROTONPATH: tool.path } : {}, linuxrun.userEnv(src.env));
    const keys = Object.keys(linuxrun.userEnv(src.env));
    const list = runner.kind === 'umu' ? [''] : ['wineboot'];
    const out = this.linuxGameOut ? await this.linuxGameOut.prepare(runner, m => this.log(m)) : null;
    if (out && out.wait) await out.wait(env, keys, list, PREFIX_TIMEOUT_MS);
    else if (io.exec) await io.exec(runner.path, list, { env, timeout: PREFIX_TIMEOUT_MS });
    const ready = await io.exists(users);
    if (!ready && out && out.lines) for (const l of await out.lines()) this.log('Jeu :   ' + l);
    if (out && out.reset) await out.reset();
    return ready;
  }
};

module.exports = { methods, handles };
