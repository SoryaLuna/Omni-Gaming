// SPDX-License-Identifier: GPL-3.0-or-later
// Sites et suivis de lecture, enregistrés dans un fichier JSON (mêmes champs que sur Android).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const urls = require('./urls');
const merge = require('./merge');
const { STATUSES } = require('./library');

const SITES = 'sites'; // {id, name, url}
// status : 'todo' | 'reading' | 'done' | 'dropped' | 'stopped' (absent : 'reading')
const READS = 'reads'; // {id, title, url, page, pos, updated, added, series, rule, status, statusAt, cover}

class Store {
  constructor(file) {
    this.file = file;
    this.data = this.load(file) || this.load(file + '.bak');
    if (!this.data) {
      // fichier illisible : on le met de côté au lieu de l'écraser
      if (fs.existsSync(file)) fs.renameSync(file, file + '.illisible-' + Date.now());
      this.data = { sites: [], reads: [], options: {} };
    }
    this.data.gone = this.data.gone || [];   // suppressions, à transmettre aux autres appareils
    this.data.alias = this.data.alias || {}; // identifiants changés par la synchronisation
    this.onDelete = null;
    this.onEdit = null; // la lectrice a changé quelque chose : à synchroniser
  }

  load(file) {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!d || !Array.isArray(d.sites) || !Array.isArray(d.reads)) return null;
      d.options = d.options || {};
      return d;
    } catch (e) {
      return null;
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    if (this.load(this.file)) fs.copyFileSync(this.file, this.file + '.bak'); // version précédente
    this.replace(tmp);
  }

  /** Remplacement d'un coup : jamais de fichier à moitié écrit. */
  replace(tmp) {
    for (let attempt = 1; ; attempt++) {
      try {
        fs.renameSync(tmp, this.file);
        return;
      } catch (e) {
        // sous Windows, un antivirus peut tenir le fichier un court instant
        if (attempt >= 5) break;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
      }
    }
    fs.copyFileSync(tmp, this.file);
  }

  all(kind) {
    const list = JSON.parse(JSON.stringify(this.data[kind])); // copies : rien ne change sans put()
    if (kind === READS) list.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    return list;
  }

  /** L'identifiant actuel : la synchronisation peut en avoir changé. */
  current(id) {
    for (let i = 0; i < 8 && this.data.alias[id]; i++) id = this.data.alias[id];
    return id;
  }

  byId(kind, id) {
    const found = this.data[kind].find(o => o.id === id) || this.data[kind].find(o => o.id === this.current(id));
    return found ? JSON.parse(JSON.stringify(found)) : null;
  }

  /** Ajoute ou remplace l'élément (selon son identifiant, créé au besoin). */
  put(kind, item) {
    if (!item.id) item.id = crypto.randomUUID();
    const list = this.data[kind];
    const i = list.findIndex(o => o.id === item.id);
    const copy = JSON.parse(JSON.stringify(item));
    if (i < 0) list.push(copy);
    else list[i] = copy;
    this.save();
    if (this.onEdit) this.onEdit();
  }

  /**
   * Suppression voulue par la lectrice : elle vaut aussi pour les autres appareils.
   * onlyId : doublon qu'on efface en gardant la série elle-même.
   */
  remove(kind, id, onlyId = false) {
    const item = this.byId(kind, id);
    if (!item) return;
    if (this.onDelete) this.onDelete(kind, item.id);
    this.data[kind] = this.data[kind].filter(o => o.id !== item.id);
    this.data.gone.push({ kind, id: item.id, key: onlyId ? '' : merge.keyOf(kind, item),
      time: merge.stamp(Date.now(), item.updated, item.edited, item.added, item.statusAt) });
    this.save();
    if (this.onEdit) this.onEdit();
  }

  /** Ce qui est partagé entre les appareils. */
  snapshot() {
    return JSON.parse(JSON.stringify({ sites: this.data.sites, reads: this.data.reads, gone: this.data.gone }));
  }

  /** Résultat d'une synchronisation ou d'une restauration. */
  replaceAll(data, renamed) {
    for (const [from, to] of Object.entries(renamed || {})) {
      this.data.alias[from] = to;
      delete this.data.alias[to];
    }
    Object.assign(this.data, JSON.parse(JSON.stringify({ sites: data.sites, reads: data.reads, gone: data.gone })));
    this.save();
  }

  /** Nom de cet appareil pour la synchronisation. */
  device() {
    if (!this.data.options.device) this.setOption('device', crypto.randomUUID().slice(0, 8));
    return this.data.options.device;
  }

  deviceName() {
    return this.option('deviceName', 'PC');
  }

  /** La lectrice en est là, ici et maintenant : à noter avant d'enregistrer un marque-page. */
  moved(read) {
    read.updated = merge.stamp(Date.now(), read.updated, read.other && read.other.updated);
    read.device = this.device();
    read.deviceName = this.deviceName();
    delete read.other;
  }

  rename(id, title) {
    const read = this.byId(READS, id);
    const name = String(title || '').trim();
    if (!read || !name) return;
    read.title = name;
    read.edited = merge.stamp(Date.now(), read.edited);
    this.put(READS, read);
  }

  setStatus(id, status) {
    const read = this.byId(READS, id);
    if (!read || !STATUSES.includes(status)) return;
    read.status = status;
    read.statusAt = merge.stamp(Date.now(), read.statusAt);
    this.put(READS, read);
  }

  /** Une série notée à la main, pas encore commencée ; « url » (sa fiche) est facultative. */
  addSeries(title, url) {
    const now = Date.now();
    const read = { title, url: url || '', page: '', updated: 0, added: now, status: 'todo', statusAt: now };
    if (url) read.series = url;
    this.put(READS, read);
    if (url) this.setOption('skip:' + urls.analyze(url).key, 0);
    return read.id;
  }

  putSite(site) {
    site.edited = merge.stamp(Date.now(), site.edited);
    this.put(SITES, site);
  }

  /** « Ici » ou « sur l'autre appareil » : le choix devient la place de la série. */
  choosePlace(id, other) {
    const read = this.byId(READS, id);
    if (!read || !read.other) return;
    if (other) {
      const place = read.other;
      delete read.other;
      Object.assign(read, { url: place.url, page: place.page, updated: place.updated,
        device: place.device, deviceName: place.deviceName });
      if (place.pos) read.pos = place.pos;
      else delete read.pos;
    } else this.moved(read);
    this.put(READS, read);
  }

  /** Réglages d'affichage. */
  option(name, fallback) {
    const v = this.data.options[name];
    return v === undefined ? fallback : v;
  }

  setOption(name, value) {
    this.data.options[name] = value;
    this.save();
  }

  /** Le suivi auquel appartient cette page, ou null. */
  findRead(url) {
    const canonical = urls.canonical(url);
    if (!canonical) return null;
    const reads = this.all(READS);
    let found = reads.find(r => urls.canonical(r.url) === canonical);
    if (found) return found;
    const page = urls.analyze(url);
    if (page.chapter) {
      found = reads.find(r => urls.analyze(r.url).key === page.key);
      if (found) return found;
    }
    return reads.find(r => urls.related(url, r.url, r.series || '', r.rule || '')) || null;
  }
}

module.exports = { Store, SITES, READS };
