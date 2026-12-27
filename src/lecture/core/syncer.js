// SPDX-License-Identifier: GPL-3.0-or-later
// Quand synchroniser, que faire sans connexion, et les 5 sauvegardes de sécurité (voir Syncer.java).
'use strict';
const fs = require('fs');
const path = require('path');
const cloud = require('./cloud');
const merge = require('./merge');

const KOOFR = 'https://app.koofr.net/dav/Koofr';
const KEEP = cloud.SLOTS;
const SPACING = 3600000;                            // au plus une sauvegarde de lecture par heure
const RETRY = [5000, 15000, 30000, 60000, 120000];  // nouveaux essais après une coupure
const PERIOD = 120000;                              // et de toute façon, toutes les deux minutes
const QUIET = 15000;                                // après une page lue : de quoi ménager un petit débit
const NAME = /^marque-page-\d{4}-\d\d-\d\d_\d\dh\d\dm\d\d(-\d+)?\.json$/;

const MESSAGES = {
  offline: 'Pas de connexion : tout est gardé ici et sera envoyé plus tard.',
  auth: 'L\'adresse e-mail ou le mot de passe d\'application est refusé.',
  phrase: 'La phrase secrète n\'est pas la même que sur ton autre appareil.',
  address: 'L\'adresse du serveur n\'est pas valable.',
  server: 'Le serveur ne répond pas comme prévu. Nouvel essai plus tard.',
  format: 'Un autre fichier porte déjà ce nom dans ton espace en ligne.',
  disk: 'Impossible d\'écrire sur cet ordinateur.',
};
const PASSING = ['offline', 'server', 'disk']; // ça peut s'arranger tout seul : on réessaie

const two = n => String(n).padStart(2, '0');
function fileName(time) {
  const d = new Date(time);
  return 'marque-page-' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate())
      + '_' + two(d.getHours()) + 'h' + two(d.getMinutes()) + 'm' + two(d.getSeconds());
}

/** Les sauvegardes d'un dossier, de la plus récente à la plus ancienne. */
function readBackups(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir).filter(n => NAME.test(n));
  } catch (e) {
    return [];
  }
  const out = [];
  for (const name of names) {
    try {
      const b = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (b && Array.isArray(b.reads) && Array.isArray(b.sites) && b.time > 0) out.push(Object.assign(b, { file: name }));
    } catch (e) { /* abîmée : ignorée */ }
  }
  return out.sort((a, b) => b.time - a.time);
}

/** Écrit la sauvegarde et ne garde que les 5 plus récentes (on ne touche à aucun autre fichier). */
function writeBackup(dir, backup) {
  fs.mkdirSync(dir, { recursive: true });
  let name = fileName(backup.time) + '.json';
  for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = fileName(backup.time) + '-' + i + '.json';
  const file = path.join(dir, name);
  fs.writeFileSync(file + '.tmp', JSON.stringify(backup, null, 1));
  fs.renameSync(file + '.tmp', file);
  for (const old of readBackups(dir).slice(KEEP)) {
    try {
      fs.unlinkSync(path.join(dir, old.file));
    } catch (e) { /* on réessaiera à la prochaine sauvegarde */ }
  }
}

const content = b => cloud.shape({ sites: b.sites, reads: b.reads.map(r => Object.assign({}, r, { other: null })) });

class Syncer {
  /**
   * dir : dossier des données ; fetch : accès réseau ; secret : { hide(texte), show(texte) } pour
   * ranger le mot de passe ; changed() : les lectures ont changé ; status() : l'état a changé.
   */
  constructor({ store, dir, fetch, secret, changed = () => {}, status = () => {}, retry = RETRY, period = PERIOD,
    timeout }) {
    Object.assign(this, { store, dir, fetch, secret, changed, onStatus: status, retry, period, timeout });
    this.file = path.join(dir, 'synchro.json');
    this.backupDir = path.join(dir, 'sauvegardes');
    this.config = this.load();
    this.state = this.config.password ? 'waiting' : 'off';
    this.error = null;       // code de la dernière erreur
    this.failures = 0;
    this.timer = null;
    this.running = null;
    this.again = false;
    this.settingUp = false;
    this.stopped = false;
    store.onDelete = (kind, id) => this.beforeDelete(kind, id);
    store.onEdit = () => this.request(QUIET);
  }

  load() {
    try {
      const c = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return c && typeof c === 'object' ? c : {};
    } catch (e) {
      return {};
    }
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.config, null, 1));
    fs.renameSync(this.file + '.tmp', this.file);
  }

  configured() {
    return !!this.config.password;
  }

  /** Ce que l'écran de réglage a le droit de voir : jamais le mot de passe ni la phrase. */
  info() {
    const c = this.config;
    return {
      configured: this.configured(), server: c.server || KOOFR, user: c.user || '',
      koofr: !c.server || c.server === KOOFR, copyTo: c.copyTo || '', lastSync: c.lastSync || 0,
      state: this.state, error: this.error, message: this.error ? MESSAGES[this.error] : '',
    };
  }

  set(state, error = null) {
    this.state = state;
    this.error = error;
    this.onStatus(this.info());
  }

  dav(config, password) {
    return new cloud.Dav({ url: config.server || KOOFR, user: config.user, password, fetch: this.fetch,
      timeout: this.timeout });
  }

  /** Mot de passe ou phrase rangés ; illisibles (autre session Windows…), ils sont à retaper. */
  secretOf(name) {
    try {
      return this.secret.show(this.config[name]);
    } catch (e) {
      throw Object.assign(new Error('auth'), { code: 'auth' });
    }
  }

  local() {
    return {
      read: () => this.store.snapshot(),
      write: (data, renamed) => {
        this.store.replaceAll(data, renamed);
        this.localChanged = true;
      },
    };
  }

  /**
   * Premier réglage : on n'enregistre que si la connexion, le mot de passe et la phrase sont bons.
   * replace : la phrase a été oubliée, la copie en ligne est remplacée par celle d'ici.
   */
  async setup({ server, user, password, phrase, replace }) {
    const next = { server: String(server || '').trim() || KOOFR, user: String(user || '').trim(),
      copyTo: this.config.copyTo };
    password = String(password || '').replace(/\s+/g, '');
    phrase = String(phrase || '').trim();
    if (!next.user || !password) return { error: 'Indique l\'adresse e-mail et le mot de passe d\'application.' };
    if (phrase.length < 6) return { error: 'La phrase secrète doit faire au moins 6 caractères.' };
    this.settingUp = true; // aucun passage avec l'ancien réglage pendant ce temps
    clearTimeout(this.timer);
    this.timer = null;
    try {
      await this.running;
      const dav = this.dav(next, password);
      this.localChanged = false;
      await cloud.sync({ dav, phrase, device: this.store.device(), local: this.local(), replace });
    } catch (e) {
      const code = MESSAGES[e.code] ? e.code : 'disk';
      this.settingUp = false;
      this.request(this.period);
      return { error: code === 'offline' ? 'Pas de connexion au serveur. Réessaie quand internet sera là.'
          : MESSAGES[code], code };
    }
    this.settingUp = false;
    this.config = Object.assign(next, { password: this.secret.hide(password), phrase: this.secret.hide(phrase),
      lastSync: Date.now(), pending: readBackups(this.backupDir).map(b => b.time) });
    this.save();
    if (this.localChanged) this.changed();
    this.set('ok');
    this.request(0); // envoie les sauvegardes déjà faites
    return { ok: true };
  }

  disable() {
    clearTimeout(this.timer);
    this.config = { copyTo: this.config.copyTo };
    this.save();
    this.set('off');
  }

  /** Programme un passage ; les demandes rapprochées n'en font qu'un. */
  request(delay = 4000) {
    if (!this.configured() || this.stopped) return;
    const at = Date.now() + delay;
    if (this.timer && this.due <= at) return;
    clearTimeout(this.timer);
    this.due = at;
    this.timer = setTimeout(() => this.run(), delay);
  }

  /** Un passage maintenant (un seul à la fois). */
  run() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.configured() || this.stopped || this.settingUp) return Promise.resolve(false);
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.pass().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        this.request(0);
      }
    });
    return this.running;
  }

  async pass() {
    const config = this.config;
    this.set('syncing', this.error);
    this.localChanged = false;
    try {
      const pending = (config.pending || []).slice();
      const backups = readBackups(this.backupDir).filter(b => pending.includes(b.time)).reverse()
          .map(b => Object.assign({}, b, { file: undefined }));
      await cloud.sync({ dav: this.dav(config, this.secretOf('password')),
        phrase: this.secretOf('phrase'), device: this.store.device(), local: this.local(), backups });
      if (this.config !== config) return false; // désactivée ou réglée autrement entre-temps
      config.pending = (config.pending || []).filter(t => !pending.includes(t));
      config.lastSync = Date.now();
      this.save();
      this.failures = 0;
      this.set('ok');
      this.request(this.period);
      return true;
    } catch (e) {
      if (this.config !== config) return false;
      const code = MESSAGES[e.code] ? e.code : 'disk';
      this.set(code === 'offline' ? 'offline' : 'error', code);
      if (PASSING.includes(code)) {
        this.timer = null;
        this.request(this.retry[Math.min(this.failures, this.retry.length - 1)]);
        this.failures++;
      }
      return false;
    } finally {
      if (this.localChanged) this.changed();
    }
  }

  /** Attend au plus « ms » un passage : avant d'ouvrir une série, sans bloquer si la connexion traîne. */
  async refresh(ms, maxAge = 0) {
    if (!this.configured() || Date.now() - (this.config.lastSync || 0) < maxAge && this.state === 'ok') return;
    let timer;
    await Promise.race([this.run(), new Promise(resolve => { timer = setTimeout(resolve, ms); })]);
    clearTimeout(timer);
  }

  /* ---------- sauvegardes ---------- */

  snapshot() {
    const data = this.store.snapshot();
    for (const read of data.reads) delete read.other;
    return { app: 'Marque-Page', time: Date.now(), device: this.store.device(), deviceName: this.store.deviceName(),
      sites: data.sites, reads: data.reads };
  }

  /** Crée une sauvegarde si les lectures ont changé. spaced : pas plus d'une par heure. */
  backup(spaced = false) {
    const now = this.snapshot();
    if (!now.reads.length && !now.sites.length) return false;
    const last = readBackups(this.backupDir)[0];
    if (last && content(last) === content(now)) return false;
    // deux sauvegardes dans la même milliseconde gardent leur ordre
    if (last && last.time >= now.time && last.time - now.time < 5000) now.time = last.time + 1;
    if (last && spaced && now.time - last.time < SPACING && now.time >= last.time) return false;
    try {
      writeBackup(this.backupDir, now);
    } catch (e) {
      return false;
    }
    if (this.configured()) {
      this.config.pending = (this.config.pending || []).concat(now.time).slice(-KEEP);
      this.save();
    }
    this.copy(now);
    return true;
  }

  /** Copie dans un dossier choisi (celui de Proton Drive par exemple). */
  copy(backup) {
    if (!this.config.copyTo) return true;
    try {
      // le dossier a disparu (clé retirée, Proton Drive désinstallé…) : on ne le recrée pas
      if (!fs.statSync(this.config.copyTo).isDirectory()) return false;
      writeBackup(this.config.copyTo, backup);
      return true;
    } catch (e) {
      return false;
    }
  }

  setCopyFolder(dir) {
    this.config.copyTo = dir || '';
    this.save();
    if (!dir) return true;
    const last = readBackups(this.backupDir)[0];
    return this.copy(last ? Object.assign(last, { file: undefined }) : this.snapshot());
  }

  /** Avant une suppression : la dernière sauvegarde doit contenir ce qu'on va effacer. */
  beforeDelete(kind, id) {
    const last = readBackups(this.backupDir)[0];
    if (!last || !last[kind].some(x => x.id === id)) this.backup();
  }

  /** Toutes les sauvegardes connues : d'ici, du dossier de copie et (si possible) en ligne. */
  async allBackups() {
    const found = readBackups(this.backupDir);
    const add = list => {
      for (const b of list) if (!found.some(f => f.time === b.time && f.device === b.device)) found.push(b);
    };
    if (this.config.copyTo) add(readBackups(this.config.copyTo));
    let online = !this.configured();
    if (this.configured()) {
      try {
        add(await cloud.onlineBackups(this.dav(this.config, this.secretOf('password')),
            this.secretOf('phrase')));
        online = true;
      } catch (e) { /* hors ligne : seulement celles d'ici */ }
    }
    found.sort((a, b) => b.time - a.time);
    return { online, list: found };
  }

  async backups() {
    const { online, list } = await this.allBackups();
    this.known = list;
    return {
      online,
      list: list.map((b, i) => ({ index: i, time: b.time, deviceName: b.deviceName || '', series: b.reads.length,
        sites: b.sites.length, titles: b.reads.slice(0, 4).map(r => r.title) })),
    };
  }

  /** Remet une sauvegarde de la liste. L'état actuel est d'abord sauvegardé à son tour. */
  restore(index) {
    const saved = this.known && this.known[index];
    if (!saved) return false;
    const copy = JSON.parse(JSON.stringify(saved)); // la sauvegarde qui suit peut effacer son fichier
    this.backup();
    this.store.replaceAll(merge.restore(this.store.snapshot(), copy, this.store.device(), this.store.deviceName(),
        Date.now()));
    this.changed();
    this.request(0);
    return true;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    return Promise.resolve(this.running);
  }
}

module.exports = { Syncer, KOOFR, KEEP, MESSAGES, readBackups, writeBackup };
