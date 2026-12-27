'use strict';
// Sauvegardes de jeux : le chef d'orchestre.
//   1. la base de règles (manifeste Ludusavi) est téléchargée SUR TON PC, à ta demande (rien n'est redistribué avec l'application) ;
//   2. pour chaque jeu de la bibliothèque reconnu, on cherche ses fichiers de sauvegarde sur ce PC (resolve.js) ;
//   3. on les copie dans Documents/Omni/Sauvegarde jeux, avec versions et vérification (vault.js) ;
//   4. à la demande, on remet une version à son emplacement d'origine, même après une réinstallation de Windows.
//
// Les données du manifeste viennent de PCGamingWiki (CC BY-NC-SA) via le projet Ludusavi (mtkennerly/ludusavi-manifest) : voir ATTRIBUTION.
// Aucun mot de passe, aucun jeton, aucune clé n'est lu ; le registre Windows n'est pas utilisé ; aucun fichier de protection (DRM) n'est touché.

const fs = require('fs');
const nodePath = require('path');
const manifest = require('./manifest');
const resolve = require('./resolve');
const prefixes = require('./prefixes');
const steam = require('../steam');
const { Vault } = require('./vault');
const { writeWhole, replaceFile } = require('../store');

const MANIFEST_URL = 'https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/master/data/manifest.yaml';
const MAX_MANIFEST_BYTES = 200 * 1024 * 1024;
const MIN_ENTRIES = 500;           // un fichier qui contient moins de jeux n'est pas le bon : on garde l'ancien
const STALE_DAYS = 30;
const EXPORT_DIR = 'Sauvegarde jeux Omni';
const ATTRIBUTION = {
  text: 'Les emplacements de sauvegarde viennent de la base communautaire Ludusavi, elle-même issue de PCGamingWiki (licence CC BY-NC-SA).',
  links: [['PCGamingWiki', 'https://www.pcgamingwiki.com/'], ['Ludusavi', 'https://github.com/mtkennerly/ludusavi-manifest']]
};

const rd = async (file) => JSON.parse(await fs.promises.readFile(file, 'utf8'));
async function wr(file, obj) {
  await fs.promises.mkdir(nodePath.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await writeWhole(tmp, typeof obj === 'string' ? obj : JSON.stringify(obj));
  await replaceFile(tmp, file);
}
const yieldNow = () => new Promise(r => setImmediate(r));

class SaveManager {
  // o : { dataDir, vaultDir(), getGames(), getSettings(), findSteamDir(), documentsDir(), fetchImpl, now, log, emit,
  //       platform, env, homedir, osUserName, isRunning(id), autoDelayMs }
  constructor(o) {
    this.o = o;
    this.vault = null;
    this.lookup = null;
    this.lookupStamp = '';
    this.busy = '';
    this.seen = new Set();
    this.timers = new Map();
    this.lastScan = null;
  }

  get os() { const p = this.o.platform || process.platform; return p === 'win32' ? 'windows' : p === 'darwin' ? 'mac' : 'linux'; }
  get supported() { return this.os === 'windows' || this.os === 'linux'; }
  now() { return this.o.now ? this.o.now() : Date.now(); }
  log(m) { if (this.o.log) this.o.log(m); }
  emit(payload) { if (this.o.emit) this.o.emit('saves', payload); }
  files() { const d = this.o.dataDir; return { manifest: nodePath.join(d, 'manifest.yaml'), meta: nodePath.join(d, 'meta.json'), index: nodePath.join(d, 'index-' + this.os + '.json') }; }
  getVault() {
    const dir = this.o.vaultDir();
    if (!this.vault || this.vault.dir !== dir) this.vault = new Vault({ dir, now: () => this.now() });
    return this.vault;
  }
  settings() { return (this.o.getSettings && this.o.getSettings()) || {}; }
  games() { return (this.o.getGames && this.o.getGames()) || []; }

  async _meta() { try { return await rd(this.files().meta); } catch (e) { return null; } }

  async status() {
    const meta = await this._meta();
    const vault = this.getVault();
    let games = [];
    try { games = await vault.games(); } catch (e) { games = []; }
    let last = '';
    for (const g of games) if (g.last && g.last.createdAt > last) last = g.last.createdAt;
    const ageDays = meta && meta.fetchedAt ? Math.floor((this.now() - Date.parse(meta.fetchedAt)) / 86400000) : null;
    return {
      ok: true, supported: this.supported, os: this.os, busy: this.busy, folder: vault.dir,
      auto: this.settings().savesAuto !== false,
      manifest: { present: !!meta, fetchedAt: meta ? meta.fetchedAt : '', entries: meta ? meta.entries : 0, ageDays, stale: ageDays !== null && ageDays >= STALE_DAYS },
      vault: { games: games.length, versions: games.reduce((n, g) => n + g.versions.filter(v => v.ok).length, 0), last, corrupted: games.reduce((n, g) => n + g.versions.filter(v => !v.ok).length, 0) },
      scan: this.lastScan ? { at: this.lastScan.at, games: this.lastScan.rows.length, matched: this.lastScan.matched } : null,
      attribution: ATTRIBUTION
    };
  }

  // ---------- La base de règles ----------

  // Télécharge (ou met à jour) la base de règles. Redemander ne retélécharge rien si elle n'a pas changé (ETag).
  async updateManifest(opt) {
    const o = opt || {};
    if (!this.supported) return { ok: false, message: 'Les sauvegardes de jeux ne sont pas encore prises en charge sur ce système.' };
    if (this.busy) return { ok: false, message: 'Une opération est déjà en cours.' };
    this.busy = 'manifest';
    try {
      const meta = await this._meta();
      const headers = { 'User-Agent': 'Omni-Gaming' };
      if (meta && meta.etag && !o.force && meta.os === this.os) headers['If-None-Match'] = meta.etag;
      this.emit({ kind: 'manifest', step: 'download' });
      let res;
      try { res = await this.o.fetchImpl(MANIFEST_URL, { headers }); } catch (e) { return { ok: false, message: 'Impossible de joindre GitHub : ' + (e && e.message ? e.message : e) }; }
      if (res.status === 304 && meta) {
        meta.fetchedAt = new Date(this.now()).toISOString();
        await wr(this.files().meta, meta);
        return { ok: true, updated: false, entries: meta.entries, message: 'La base de règles est déjà à jour.' };
      }
      if (!res.ok) return { ok: false, message: 'GitHub a répondu « ' + res.status + ' » : réessaie plus tard.' };
      const len = Number(res.headers && res.headers.get && res.headers.get('content-length')) || 0;
      if (len > MAX_MANIFEST_BYTES) return { ok: false, message: 'Le fichier est anormalement gros : rien n\'a été changé.' };
      const text = await res.text();
      if (text.length > MAX_MANIFEST_BYTES) return { ok: false, message: 'Le fichier est anormalement gros : rien n\'a été changé.' };
      this.emit({ kind: 'manifest', step: 'index' });
      const parsed = await manifest.parseManifest(text, { os: this.os });
      if (parsed.total < MIN_ENTRIES || parsed.entries.length < MIN_ENTRIES / 5) return { ok: false, message: 'Le fichier reçu ne ressemble pas à la base de règles : rien n\'a été changé.' };
      const f = this.files();
      await wr(f.manifest, text);
      await wr(f.index, { version: manifest.INDEX_VERSION, os: this.os, entries: parsed.entries });
      const etag = (res.headers && res.headers.get && res.headers.get('etag')) || '';
      await wr(f.meta, { url: MANIFEST_URL, etag, fetchedAt: new Date(this.now()).toISOString(), bytes: text.length, entries: parsed.entries.length, total: parsed.total, os: this.os, indexVersion: manifest.INDEX_VERSION });
      this.lookup = null;
      return { ok: true, updated: true, entries: parsed.entries.length, message: 'Base de règles à jour : ' + parsed.entries.length + ' jeux connus.' };
    } finally { this.busy = ''; }
  }

  // La recherche « jeu de la bibliothèque → règles » (recréée depuis le fichier téléchargé si besoin).
  async _lookup() {
    const meta = await this._meta();
    if (!meta) return null;
    const stamp = meta.fetchedAt + '|' + this.os;
    if (this.lookup && this.lookupStamp === stamp) return this.lookup;
    const f = this.files();
    let idx = null;
    try { idx = await rd(f.index); } catch (e) { idx = null; }
    if (!idx || idx.version !== manifest.INDEX_VERSION || idx.os !== this.os || !Array.isArray(idx.entries)) {
      let text = '';
      try { text = await fs.promises.readFile(f.manifest, 'utf8'); } catch (e) { return null; }
      const parsed = await manifest.parseManifest(text, { os: this.os });
      idx = { version: manifest.INDEX_VERSION, os: this.os, entries: parsed.entries };
      try { await wr(f.index, idx); } catch (e) { /* tant pis : on le refera */ }
    }
    this.lookup = manifest.buildLookup(idx.entries);
    this.lookupStamp = stamp;
    return this.lookup;
  }

  async _context() {
    let steamDir = '';
    try { steamDir = (this.o.findSteamDir ? await this.o.findSteamDir() : '') || ''; } catch (e) { steamDir = ''; }
    let ids = [];
    if (steamDir) { try { ids = (await fs.promises.readdir(nodePath.join(steamDir, 'userdata'))).filter(n => /^\d+$/.test(n) && n !== '0'); } catch (e) { ids = []; } }
    return resolve.makeContext({ platform: this.o.platform, env: this.o.env, homedir: this.o.homedir, documentsDir: this.o.documentsDir ? this.o.documentsDir() : '', steamDir, steamUserIds: ids, osUserName: this.o.osUserName });
  }

  // 1.2.17, Linux : de quoi retrouver les faux Windows (Proton, Wine) des jeux. Lu une fois par opération ; null ailleurs.
  async _linux(ctx) {
    if (this.os !== 'linux') return null;
    const o = { home: ctx.home, env: this.o.env || process.env, steamDir: ctx.steamDir, userName: ctx.osUserName, steamLibraries: [] };
    try { if (ctx.steamDir) o.steamLibraries = await steam.readLibraryFolders(ctx.steamDir); } catch (e) { o.steamLibraries = []; }
    try { o.apps = await prefixes.readApps(o); } catch (e) { o.apps = undefined; }
    return o;
  }

  // Les sauvegardes d'un jeu sur ce PC, faux Windows compris.
  async _locate(game, entry, ctx, linux) {
    const worlds = linux ? await prefixes.forGame(game, linux) : [];
    const loc = await resolve.locate(game, entry, ctx, { worlds });
    loc.worlds = worlds;
    return loc;
  }

  // Où remettre les fichiers d'un jeu. Sous Linux : dans le faux Windows qui contient déjà ses sauvegardes, sinon le plus probable.
  async _targets(game, entry, ctx) {
    let world = null;
    const linux = await this._linux(ctx);
    if (linux) {
      const loc = entry ? await this._locate(game, entry, ctx, linux) : { world: null, worlds: await prefixes.forGame(game, linux) };
      world = loc.world || (loc.worlds[0] ? { prefix: loc.worlds[0].prefix, user: loc.worlds[0].users[0] } : null);
    }
    return { world, resolve: (ph, rel, f) => resolve.targetFor(ph, rel, game, entry, ctx, { world, abs: f && f.abs }) };
  }

  keyOf(entryOrTitle) { return manifest.nameKey(typeof entryOrTitle === 'string' ? entryOrTitle : entryOrTitle.name); }

  // ---------- Détection ----------

  // Parcourt la bibliothèque : quels jeux ont des sauvegardes sur ce PC ? (rien n'est copié)
  async scan() {
    if (!this.supported) return { ok: false, message: 'Pas encore pris en charge sur ce système.' };
    const L = await this._lookup();
    if (!L) return { ok: false, needManifest: true, message: 'Télécharge d\'abord la base de règles.' };
    if (this.busy) return { ok: false, message: 'Une opération est déjà en cours.' };
    this.busy = 'scan';
    try {
      const ctx = await this._context();
      const linux = await this._linux(ctx);
      const vaultGames = await this.getVault().games();
      const byKey = new Map(vaultGames.map(g => [g.key, g]));
      const games = this.games();
      const rows = [];
      const seenKeys = new Set();
      let matched = 0;
      for (let i = 0; i < games.length; i++) {
        const g = games[i];
        if (i % 25 === 0) { this.emit({ kind: 'scan', done: i, total: games.length, title: g.title }); await yieldNow(); }
        const entry = L.find(g);
        if (!entry) continue;
        const key = this.keyOf(entry);
        if (seenKeys.has(key)) continue;
        matched++;
        let loc = null;
        try { loc = await this._locate(g, entry, ctx, linux); } catch (e) { continue; }
        seenKeys.add(key);
        if (!loc.items.length) continue;
        const vg = byKey.get(key);
        rows.push({ id: g.id, title: g.title, entry: entry.name, key, files: loc.items.length, bytes: loc.bytes, truncated: loc.truncated, versions: vg ? vg.versions.filter(v => v.ok).length : 0, last: vg && vg.last ? vg.last.createdAt : '' });
      }
      rows.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
      this.lastScan = { at: new Date(this.now()).toISOString(), rows, matched };
      this.emit({ kind: 'scan', done: games.length, total: games.length, finished: true });
      return { ok: true, rows, matched, total: games.length, at: this.lastScan.at };
    } finally { this.busy = ''; }
  }

  // ---------- Sauvegarde ----------

  // ids : liste d'identifiants de jeux, ou null pour toute la bibliothèque. opt : { reason }
  async backup(ids, opt) {
    const o = opt || {};
    if (!this.supported) return { ok: false, message: 'Pas encore pris en charge sur ce système.' };
    const L = await this._lookup();
    if (!L) return { ok: false, needManifest: true, message: 'Télécharge d\'abord la base de règles.' };
    if (this.busy) return { ok: false, busy: true, message: 'Une opération est déjà en cours.' };
    this.busy = 'backup';
    const sum = { ok: true, created: 0, unchanged: 0, empty: 0, running: 0, errors: [], games: 0, bytes: 0, files: 0, titles: [] };
    try {
      const ctx = await this._context();
      const linux = await this._linux(ctx);
      const vault = this.getVault();
      const want = Array.isArray(ids) ? new Set(ids) : null;
      const games = this.games().filter(g => !want || want.has(g.id));
      const seenKeys = new Set();
      for (let i = 0; i < games.length; i++) {
        const g = games[i];
        if (i % 10 === 0) { this.emit({ kind: 'backup', done: i, total: games.length, title: g.title }); await yieldNow(); }
        const entry = L.find(g);
        if (!entry) continue;
        const key = this.keyOf(entry);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        if (this.o.isRunning && this.o.isRunning(g.id)) { sum.running++; continue; }
        let loc = null;
        try { loc = await this._locate(g, entry, ctx, linux); } catch (e) { sum.errors.push({ title: g.title, message: e.message }); continue; }
        if (!loc.items.length) { sum.empty++; continue; }
        if (loc.truncated) { sum.errors.push({ title: g.title, message: 'Trop de fichiers ou trop volumineux (plus de 1 Go) : ce jeu n\'est pas sauvegardé.' }); continue; }
        sum.games++;
        const r = await vault.backup({ key, title: entry.name }, loc.items, { reason: o.reason || 'manuel', force: !!o.force });
        if (!r.ok) { sum.errors.push({ title: g.title, message: r.message }); continue; }
        if (r.status === 'created') { sum.created++; sum.bytes += r.bytes; sum.files += r.files; sum.titles.push(g.title); }
        else if (r.status === 'unchanged') sum.unchanged++;
        else sum.empty++;
      }
      this.emit({ kind: 'backup', done: games.length, total: games.length, finished: true });
      sum.ok = sum.errors.length === 0 || sum.created + sum.unchanged > 0;
      sum.message = this._summaryText(sum, !!want);
      return sum;
    } finally { this.busy = ''; }
  }

  _summaryText(s, single) {
    const parts = [];
    if (s.created) parts.push(s.created + (s.created > 1 ? ' jeux sauvegardés' : ' jeu sauvegardé'));
    if (s.unchanged) parts.push(s.unchanged + ' déjà à jour');
    if (s.running) parts.push(s.running + ' ignoré' + (s.running > 1 ? 's' : '') + ' (jeu ouvert)');
    if (s.errors.length) parts.push(s.errors.length + ' erreur' + (s.errors.length > 1 ? 's' : ''));
    if (!parts.length) return single ? 'Aucune sauvegarde trouvée sur ce PC pour ce jeu.' : 'Aucune sauvegarde de jeu trouvée sur ce PC.';
    return parts.join(' · ') + '.';
  }

  // ---------- Versions, restauration ----------

  _find(id) { return this.games().find(g => g.id === id) || null; }

  async _vaultGame(game) {
    const L = await this._lookup();
    const entry = L ? L.find(game) : null;
    const keys = [entry && this.keyOf(entry), manifest.nameKey(game.title)].filter(Boolean);
    const all = await this.getVault().games();
    const vg = all.find(g => keys.includes(g.key)) || null;
    return { entry, vg };
  }

  async versions(id) {
    const g = this._find(id);
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    const { vg } = await this._vaultGame(g);
    return { ok: true, title: vg ? vg.title : g.title, versions: vg ? vg.versions : [], running: !!(this.o.isRunning && this.o.isRunning(id)) };
  }

  async restore(id, versionId) {
    const g = this._find(id);
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    if (this.o.isRunning && this.o.isRunning(id)) return { ok: false, message: 'Ferme d\'abord « ' + g.title + ' » : on ne remplace pas la sauvegarde d\'un jeu ouvert.' };
    if (this.busy) return { ok: false, message: 'Une opération est déjà en cours.' };
    this.busy = 'restore';
    try { return await this._restoreOne(g, versionId); } finally { this.busy = ''; }
  }

  async _restoreOne(g, versionId) {
    const { entry, vg } = await this._vaultGame(g);
    if (!vg) return { ok: false, message: 'Aucune sauvegarde de « ' + g.title + ' » dans le dossier de sauvegardes.' };
    const ctx = await this._context();
    const t = await this._targets(g, entry, ctx);
    const r = await this.getVault().restore(vg.dir, { versionId, resolveTarget: t.resolve });
    // Sous Linux, un jeu jamais lancé sur ce PC n'a pas encore son faux Windows : on ne sait pas où remettre ses fichiers.
    const never = this.os === 'linux' && !t.world && (r.unresolved || []).some(x => /^(win|home\/)/.test(x));
    if (!r.ok && never) r.message = 'Lance d\'abord « ' + g.title + ' » une fois sur ce PC, ferme-le, puis recommence la restauration.';
    if (r.ok) {
      r.title = g.title;
      if (r.usedFallback) r.message += ' La version la plus récente était abîmée : la précédente a été utilisée.';
      if (r.unresolved && r.unresolved.length) r.message += ' ' + r.unresolved.length + ' fichier(s) n\'ont pas pu être replacés.';
      if (never) r.message += ' Lance le jeu une fois sur ce PC, ferme-le, puis recommence la restauration.';
    }
    return r;
  }

  // Restauration en bloc (après un import, une réinstallation) : qu'est-ce qui serait remis en place ? Rien n'est écrit ici.
  async restorePlan() {
    const l = await this.list();
    const running = id => !!(this.o.isRunning && this.o.isRunning(id));
    const items = [];
    const missing = [];
    for (const g of l.games) {
      if (!g.versions) continue;   // aucune version lisible
      if (!g.id) { missing.push(g.title); continue; }   // jeu absent de la bibliothèque : on ne sait pas où le remettre
      items.push({ id: g.id, title: g.title, last: g.last, files: g.files, bytes: g.bytes, running: running(g.id) });
    }
    items.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    return { ok: true, items, notInLibrary: missing.length, notInLibraryTitles: missing.slice(0, 20) };
  }

  // Remet la version la plus récente et lisible de chaque jeu demandé à l'emplacement d'origine. L'état actuel de chaque jeu est d'abord mis de côté
  // (comme pour une restauration à l'unité) : « Annuler la dernière restauration » reste possible jeu par jeu. Un jeu ouvert est ignoré.
  async restoreAll(ids) {
    if (this.busy) return { ok: false, message: 'Une opération est déjà en cours.' };
    const want = Array.isArray(ids) ? ids : null;
    const plan = await this.restorePlan();
    const todo = plan.items.filter(i => !want || want.includes(i.id));
    if (!todo.length) return { ok: false, message: 'Aucune sauvegarde à restaurer pour ces jeux.', restored: 0, skipped: 0, failed: 0, results: [] };
    this.busy = 'restore';
    const results = [];
    let restored = 0, skipped = 0, failed = 0;
    try {
      for (let i = 0; i < todo.length; i++) {
        const it = todo[i];
        this.emit({ kind: 'restore', done: i, total: todo.length, title: it.title });
        if (this.o.isRunning && this.o.isRunning(it.id)) { skipped++; results.push({ id: it.id, title: it.title, ok: false, skipped: true, message: 'jeu ouvert' }); continue; }
        const g = this._find(it.id);
        if (!g) { skipped++; results.push({ id: it.id, title: it.title, ok: false, skipped: true, message: 'jeu introuvable' }); continue; }
        let r;
        try { r = await this._restoreOne(g); } catch (e) { r = { ok: false, message: e && e.message ? e.message : 'erreur' }; }
        if (r.ok) { restored++; results.push({ id: it.id, title: it.title, ok: true, message: r.message || '', unresolved: (r.unresolved || []).length }); }
        else { failed++; results.push({ id: it.id, title: it.title, ok: false, message: r.message || 'échec' }); }
      }
    } finally {
      this.busy = '';
      this.emit({ kind: 'restore', done: todo.length, total: todo.length, finished: true });
    }
    const bits = [restored + ' jeu' + (restored > 1 ? 'x' : '') + ' restauré' + (restored > 1 ? 's' : '')];
    if (skipped) bits.push(skipped + ' ignoré' + (skipped > 1 ? 's' : '') + ' (jeu ouvert ou introuvable)');
    if (failed) bits.push(failed + ' en échec');
    this.log('Sauvegardes : restauration en bloc -> ' + bits.join(', ') + '.');
    return { ok: restored > 0 || (!failed && !skipped), restored, skipped, failed, results, message: bits.join(', ') + '.' + (restored ? ' Pour revenir en arrière : « Versions » du jeu > « Annuler la dernière restauration ».' : '') };
  }

  async undoRestore(id) {
    const g = this._find(id);
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    if (this.o.isRunning && this.o.isRunning(id)) return { ok: false, message: 'Ferme d\'abord « ' + g.title + ' ».' };
    const { entry, vg } = await this._vaultGame(g);
    if (!vg) return { ok: false, message: 'Rien à annuler pour ce jeu.' };
    const ctx = await this._context();
    const t = await this._targets(g, entry, ctx);
    return this.getVault().undoRestore(vg.dir, t.resolve);
  }

  // Tout ce qui est dans le dossier de sauvegardes (même les jeux qui ne sont plus dans la bibliothèque).
  async list() {
    const vault = this.getVault();
    const all = await vault.games();
    const L = await this._lookup();
    const idByKey = new Map();
    for (const g of this.games()) {
      const entry = L ? L.find(g) : null;
      for (const k of [entry && this.keyOf(entry), manifest.nameKey(g.title)]) if (k && !idByKey.has(k)) idByKey.set(k, g.id);
    }
    return {
      ok: true, folder: vault.dir,
      games: all.map(g => ({
        key: g.key, title: g.title, id: idByKey.get(g.key) || '',
        versions: g.versions.filter(v => v.ok).length, corrupted: g.versions.filter(v => !v.ok).length,
        last: g.last ? g.last.createdAt : '', bytes: g.last ? g.last.bytes : 0, files: g.last ? g.last.files : 0
      }))
    };
  }

  // ---------- Export / import (changement de PC, réinstallation) ----------

  async exportTo(destDir) {
    if (this.busy) return { ok: false, message: 'Une opération est déjà en cours.' };
    if (typeof destDir !== 'string' || !nodePath.isAbsolute(destDir)) return { ok: false, message: 'Dossier invalide.' };
    this.busy = 'export';
    try {
      const target = nodePath.join(destDir, EXPORT_DIR);
      const r = await this.getVault().mergeInto(this.getVault().dir, target);
      if (!r.ok) return r;
      r.folder = target;
      r.message = r.games + ' jeu' + (r.games > 1 ? 'x' : '') + ' exporté' + (r.games > 1 ? 's' : '') + ' (' + r.added + ' version' + (r.added > 1 ? 's' : '') + ' copiée' + (r.added > 1 ? 's' : '') + (r.skipped ? ', ' + r.skipped + ' déjà présente' + (r.skipped > 1 ? 's' : '') : '') + ')' + (r.errors.length ? ', ' + r.errors.length + ' erreur(s)' : '') + '.';
      return r;
    } finally { this.busy = ''; }
  }

  // src : le dossier « Sauvegarde jeux » exporté, ou le dossier qui le contient (clé USB, OneDrive…).
  async importFrom(srcDir) {
    if (this.busy) return { ok: false, message: 'Une opération est déjà en cours.' };
    if (typeof srcDir !== 'string' || !nodePath.isAbsolute(srcDir)) return { ok: false, message: 'Dossier invalide.' };
    this.busy = 'import';
    try {
      const root = await this._vaultRootIn(srcDir);
      if (!root) return { ok: false, message: 'Ce dossier ne contient pas de sauvegardes de jeux d\'Omni.' };
      const r = await this.getVault().mergeInto(root, this.getVault().dir, { prune: true });
      if (!r.ok) return r;
      r.message = r.added + ' version' + (r.added > 1 ? 's' : '') + ' importée' + (r.added > 1 ? 's' : '') + ' (' + r.games + ' jeu' + (r.games > 1 ? 'x' : '') + (r.skipped ? ', ' + r.skipped + ' déjà présente' + (r.skipped > 1 ? 's' : '') : '') + ')' + (r.errors.length ? ', ' + r.errors.length + ' abîmée(s) ignorée(s)' : '') + '.';
      return r;
    } finally { this.busy = ''; }
  }

  async _vaultRootIn(dir) {
    const hasGames = async d => {
      let names = [];
      try { names = await fs.promises.readdir(d); } catch (e) { return false; }
      for (const n of names) { try { await fs.promises.access(nodePath.join(d, n, 'game.json')); return true; } catch (e) { /* suivant */ } }
      return false;
    };
    if (await hasGames(dir)) return dir;
    for (const n of [EXPORT_DIR, 'Sauvegarde jeux']) if (await hasGames(nodePath.join(dir, n))) return nodePath.join(dir, n);
    return null;
  }

  // ---------- Sauvegarde automatique après une partie ----------

  // Appelé à chaque changement de la liste des jeux en cours (service → événement « game »).
  onRunning(list) {
    const now = new Map((Array.isArray(list) ? list : []).map(r => [r.id, r.state]));
    for (const [id, state] of now) if (state === 'running') this.seen.add(id);
    for (const id of Array.from(this.seen)) {
      if (now.has(id)) continue;
      this.seen.delete(id);
      this._schedule(id);
    }
  }

  _schedule(id) {
    if (this.settings().savesAuto === false || !this.supported) return;
    clearTimeout(this.timers.get(id));
    const delay = this.o.autoDelayMs != null ? this.o.autoDelayMs : 8000;
    const t = setTimeout(async () => {
      this.timers.delete(id);
      try {
        if (this.o.isRunning && this.o.isRunning(id)) return;
        if (!(await this._meta())) return;                       // pas de base de règles : rien à faire
        for (let n = 0; n < 6 && this.busy; n++) await new Promise(r => setTimeout(r, Math.min(delay, 2000) || 10));
        const r = await this.backup([id], { reason: 'auto' });
        if (r && r.ok && r.created) this.emit({ kind: 'auto', id, title: (this._find(id) || {}).title || '', message: r.message });
        else if (r && r.errors && r.errors.length) this.log('Sauvegarde automatique de « ' + ((this._find(id) || {}).title || id) + ' » : ' + r.errors[0].message);
      } catch (e) { this.log('Sauvegarde automatique : ' + (e && e.message ? e.message : e)); }
    }, delay);
    if (t.unref) t.unref();
    this.timers.set(id, t);
  }

  // Au démarrage : met la base à jour en silence si elle date de plus d'un mois (seulement si elle a déjà été téléchargée une fois).
  async maybeRefresh() {
    try {
      const meta = await this._meta();
      if (!meta || this.settings().savesAuto === false) return null;
      const age = (this.now() - Date.parse(meta.fetchedAt)) / 86400000;
      if (age < STALE_DAYS) return null;
      return await this.updateManifest();
    } catch (e) { return null; }
  }

  stop() { for (const t of this.timers.values()) clearTimeout(t); this.timers.clear(); }
}

module.exports = { SaveManager, MANIFEST_URL, ATTRIBUTION, EXPORT_DIR, STALE_DAYS };
