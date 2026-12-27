'use strict';
// Le coffre : Documents/Omni/Sauvegarde jeux. Un dossier par jeu, et dans chacun des « versions » datées (les 5 dernières sont gardées).
//
//   Sauvegarde jeux/
//     Elden Ring [1a2b3c4d]/
//       game.json                         nom du jeu, identifiant
//       2026-12-09 14h02m11s/             une version (dossiers et fichiers tels qu'ils étaient, rangés par « point de départ »)
//                                         (0.39.0 : nom lisible = date puis heure locales ; les anciens noms « v-2026-12-09T14-02-11-123Z » sont renommés tout seuls)
//         version.json                    liste des fichiers, tailles, empreintes SHA-256, chemins d'origine
//         files/winAppData/EldenRing/…    les copies
//       avant-restauration/               ce qui existait juste avant la dernière restauration (pour pouvoir revenir en arrière)
//
// Le dossier est autonome : on peut le copier sur un autre PC (clé USB, OneDrive…) puis l'importer après une réinstallation.
//
// Règles de sécurité des données :
//   - une version n'existe qu'une fois COMPLÈTE : elle est écrite dans un dossier temporaire, relue et vérifiée, puis renommée ;
//   - les anciennes versions ne sont supprimées qu'après la réussite d'une nouvelle ;
//   - à la restauration, chaque fichier est vérifié avant d'être posé ; si la version est abîmée, on prend la précédente (retour arrière) ;
//   - avant d'écraser quoi que ce soit, l'état actuel est mis de côté ; si la restauration échoue en route, il est remis tel quel.

const fs = require('fs');
const crypto = require('crypto');
const nodePath = require('path');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { writeWhole, replaceFile } = require('../store');

const KEEP = 5;
const FORMAT = 1;
const VERSION_FILE = 'version.json';
const GAME_FILE = 'game.json';
const SNAPSHOT_DIR = 'avant-restauration';
// 0.39.0 : « 2026-12-09 14h02m11s » (année d'abord : l'Explorateur les range du plus ancien au plus récent) ; l'ancien nom (« v-…Z », en heure UTC) reste reconnu.
const LEGACY_RE = /^v-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;
const NAME_RE = /^\d{4}-\d{2}-\d{2} \d{2}h\d{2}m\d{2}s$/;
const VERSION_RE = { test: n => NAME_RE.test(n) || LEGACY_RE.test(n) };
const PH_RE = /^[A-Za-z]{1,40}$/;

const sha1 = s => crypto.createHash('sha1').update(String(s)).digest('hex');

// Nom de dossier sûr pour Windows, macOS et Linux.
function safeName(title) {
  const s = String(title || 'jeu').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return (s || 'jeu').slice(0, 60).trim();
}
const gameDirName = (key, title) => safeName(title) + ' [' + sha1(key).slice(0, 8) + ']';
const pad2 = n => String(n).padStart(2, '0');
const versionIdFor = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + 'h' + pad2(d.getMinutes()) + 'm' + pad2(d.getSeconds()) + 's'; };
// Date (texte ISO) d'un nom de version, ancien ou nouveau.
const isoFromId = id => {
  if (LEGACY_RE.test(id)) return id.slice(2).replace(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, '$1:$2:$3.$4Z');
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})h(\d{2})m(\d{2})s$/.exec(id);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};
// Nouveau nom d'une version, à partir d'un nom (ancien ou nouveau).
const nameOfId = id => { if (!LEGACY_RE.test(id)) return id; const ms = Date.parse(isoFromId(id)); return Number.isFinite(ms) ? versionIdFor(ms) : id; };

// Chemin « ph + rel » sûr à l'intérieur de files/ : pas de .., pas de chemin absolu.
function relOk(ph, rel) {
  if (typeof ph !== 'string' || typeof rel !== 'string' || !PH_RE.test(ph) || !rel) return false;
  return rel.split(/[\\/]/).every(s => s !== '' && s !== '.' && s !== '..' && !/[\0]/.test(s)) && !/^[A-Za-z]:/.test(rel) && !/^[\\/]/.test(rel);
}

async function sha256File(fsx, file) {
  const h = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}

// Copie un fichier en calculant son empreinte au passage.
async function copyHash(src, dest) {
  const h = crypto.createHash('sha256');
  let size = 0;
  await fs.promises.mkdir(nodePath.dirname(dest), { recursive: true });
  await pipeline(fs.createReadStream(src), new Transform({ transform(chunk, enc, cb) { h.update(chunk); size += chunk.length; cb(null, chunk); } }), fs.createWriteStream(dest));
  return { sha256: h.digest('hex'), size };
}

async function writeJson(file, obj) {
  const tmp = file + '.tmp';
  await writeWhole(tmp, JSON.stringify(obj, null, 1));
  await replaceFile(tmp, file);
}
async function readJson(file) { return JSON.parse(await fs.promises.readFile(file, 'utf8')); }
const exists = async p => { try { await fs.promises.access(p); return true; } catch (e) { return false; } };
const rmrf = p => fs.promises.rm(p, { recursive: true, force: true });

const treeHashOf = files => crypto.createHash('sha256').update(files.map(f => f.ph + '|' + f.rel + '|' + f.sha256 + '|' + f.size).sort().join('\n')).digest('hex');

class Vault {
  // o : { dir, now, keep }
  constructor(o) {
    this.dir = o.dir;
    this.now = o.now || (() => Date.now());
    this.keep = o.keep || KEEP;
  }

  gameDir(key, title) { return nodePath.join(this.dir, gameDirName(key, title)); }

  // 0.39.0 : renomme les anciennes versions (« v-2026-12-09T14-02-11-123Z ») en « 2026-12-09 14h02m11s ». Seuls des dossiers DU COFFRE sont renommés (jamais
  // les vrais dossiers de sauvegarde des jeux, jamais un fichier) ; rien n'est supprimé ni recopié ; en cas d'échec, l'ancien nom reste valable.
  // Renvoie le nombre de versions renommées. Une seule passe par session.
  ensureMigrated() {
    if (!this._migration) this._migration = this.migrateNames().catch(() => 0);
    return this._migration;
  }

  async migrateNames() {
    let renamed = 0;
    let games = [];
    try { games = await fs.promises.readdir(this.dir); } catch (e) { return 0; }
    for (const gn of games) {
      const gdir = nodePath.join(this.dir, gn);
      let g = null;
      try { g = await readJson(nodePath.join(gdir, GAME_FILE)); } catch (e) { continue; }
      if (!g || typeof g.key !== 'string') continue;
      let names = [];
      try { names = await fs.promises.readdir(gdir); } catch (e) { continue; }
      for (const n of names.filter(x => LEGACY_RE.test(x)).sort()) {
        const ms = Date.parse(isoFromId(n));
        if (!Number.isFinite(ms)) continue;
        let target = versionIdFor(ms);
        for (let k = 1; await exists(nodePath.join(gdir, target)); k++) target = versionIdFor(ms + 1000 * k);
        try { await fs.promises.rename(nodePath.join(gdir, n), nodePath.join(gdir, target)); renamed++; } catch (e) { /* ancien nom conservé */ }
      }
    }
    return renamed;
  }

  async _writeGameFile(gdir, key, title) {
    await fs.promises.mkdir(gdir, { recursive: true });
    let cur = null;
    try { cur = await readJson(nodePath.join(gdir, GAME_FILE)); } catch (e) { /* nouveau jeu */ }
    if (!cur || cur.key !== key || cur.title !== title) await writeJson(nodePath.join(gdir, GAME_FILE), { format: FORMAT, key, title, updatedAt: new Date(this.now()).toISOString() });
  }

  // Versions d'un jeu, de la plus récente à la plus ancienne. { id, createdAt, files, bytes, reason, ok, problem }
  async versions(gdir) {
    let names = [];
    try { names = await fs.promises.readdir(gdir); } catch (e) { return []; }
    const out = [];
    for (const n of names) {
      if (!VERSION_RE.test(n)) continue;
      const base = { id: n, createdAt: isoFromId(n) };
      try {
        const v = await readJson(nodePath.join(gdir, n, VERSION_FILE));
        if (!v || v.format !== FORMAT || !Array.isArray(v.files)) throw new Error('format inconnu');
        out.push(Object.assign(base, { createdAt: v.createdAt || base.createdAt, files: v.files.length, bytes: v.totalBytes || 0, reason: v.reason || '', treeHash: v.treeHash || '', ok: true }));
      } catch (e) { out.push(Object.assign(base, { files: 0, bytes: 0, reason: '', ok: false, problem: 'description illisible' })); }
    }
    out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : (a.id < b.id ? 1 : -1)));
    return out;
  }

  // Tous les jeux du coffre : [{ key, title, dir, name, versions }]
  async games() {
    await this.ensureMigrated();
    let names = [];
    try { names = await fs.promises.readdir(this.dir); } catch (e) { return []; }
    const out = [];
    for (const n of names) {
      const gdir = nodePath.join(this.dir, n);
      let g = null;
      try { g = await readJson(nodePath.join(gdir, GAME_FILE)); } catch (e) { continue; }
      if (!g || typeof g.key !== 'string') continue;
      const versions = await this.versions(gdir);
      out.push({ key: g.key, title: String(g.title || n), dir: gdir, name: n, versions, last: versions.find(v => v.ok) || null });
    }
    out.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    return out;
  }

  // Vérifie une version : chaque fichier doit être là, avec la bonne taille et la bonne empreinte.
  async verify(gdir, id) {
    let v = null;
    try { v = await readJson(nodePath.join(gdir, id, VERSION_FILE)); } catch (e) { return { ok: false, checked: 0, bad: [{ rel: VERSION_FILE, problem: 'illisible' }] }; }
    if (!v || v.format !== FORMAT || !Array.isArray(v.files)) return { ok: false, checked: 0, bad: [{ rel: VERSION_FILE, problem: 'format inconnu' }] };
    const bad = [];
    for (const f of v.files) {
      if (!relOk(f.ph, f.rel)) { bad.push({ rel: String(f.rel), problem: 'chemin invalide' }); continue; }
      const file = nodePath.join(gdir, id, 'files', f.ph, ...f.rel.split('/'));
      try {
        const st = await fs.promises.stat(file);
        if (st.size !== f.size) { bad.push({ rel: f.rel, problem: 'taille différente' }); continue; }
        if ((await sha256File(null, file)) !== f.sha256) bad.push({ rel: f.rel, problem: 'contenu abîmé' });
      } catch (e) { bad.push({ rel: f.rel, problem: 'fichier absent' }); }
    }
    return { ok: bad.length === 0, checked: v.files.length, bad };
  }

  // Sauvegarde un jeu. game : { key, title } ; items : [{ ph, rel, abs, size, mtimeMs }] (voir resolve.locate)
  //   Retourne { ok, status: 'created' | 'unchanged' | 'empty' | 'error', versionId, files, bytes, pruned, message }
  async backup(game, items, o) {
    const opt = o || {};
    if (!items || !items.length) return { ok: true, status: 'empty', files: 0, bytes: 0, message: 'Aucune sauvegarde trouvée sur ce PC pour ce jeu.' };
    const gdir = this.gameDir(game.key, game.title);
    let tmp = null;
    try {
      await this.ensureMigrated();
      await this._writeGameFile(gdir, game.key, game.title);
      const existing = await this.versions(gdir);
      const last = existing.find(v => v.ok);

      // Rien n'a changé (mêmes fichiers, mêmes tailles, mêmes dates) : inutile de recopier.
      if (last && !opt.force) {
        try {
          const lv = await readJson(nodePath.join(gdir, last.id, VERSION_FILE));
          const prev = new Map(lv.files.map(f => [f.ph + '|' + f.rel, f]));
          if (prev.size === items.length && items.every(x => { const p = prev.get(x.ph + '|' + x.rel); return p && p.size === x.size && p.mtimeMs === x.mtimeMs; })) {
            return { ok: true, status: 'unchanged', versionId: last.id, files: items.length, bytes: lv.totalBytes || 0, message: 'Déjà à jour.' };
          }
        } catch (e) { /* on refait une copie */ }
      }

      const at = this.now();
      let id = versionIdFor(at);
      for (let k = 1; existing.some(v => v.id === id) || await exists(nodePath.join(gdir, id)); k++) id = versionIdFor(at + 1000 * k);   // même seconde : on passe à la suivante
      tmp = nodePath.join(gdir, '.tmp-' + id);
      await rmrf(tmp);
      await fs.promises.mkdir(nodePath.join(tmp, 'files'), { recursive: true });

      const files = [];
      for (const x of items) {
        if (!relOk(x.ph, x.rel)) continue;
        const dest = nodePath.join(tmp, 'files', x.ph, ...x.rel.split('/'));
        let r = null;
        try { r = await copyHash(x.abs, dest); } catch (e) {
          if (e && e.code === 'ENOENT') continue;     // le fichier a disparu entre-temps : on l'oublie
          throw new Error('Copie impossible de « ' + x.rel + ' » (' + (e && e.code ? e.code : e.message) + '). Le jeu est peut-être encore ouvert.');
        }
        files.push({ ph: x.ph, rel: x.rel, abs: x.abs, size: r.size, sha256: r.sha256, mtimeMs: x.mtimeMs });
      }
      if (!files.length) { await rmrf(tmp); return { ok: true, status: 'empty', files: 0, bytes: 0, message: 'Aucune sauvegarde trouvée sur ce PC pour ce jeu.' }; }

      // Relecture : ce qui est écrit sur le disque doit être identique à ce qui a été lu.
      for (const f of files) {
        const file = nodePath.join(tmp, 'files', f.ph, ...f.rel.split('/'));
        if ((await sha256File(null, file)) !== f.sha256) throw new Error('La copie de « ' + f.rel + ' » est incorrecte (disque ou dossier de destination en cause).');
      }
      const treeHash = treeHashOf(files);
      // Même contenu que la dernière version (seules les dates ont changé) : rien de nouveau à garder.
      if (last && last.treeHash === treeHash && !opt.force) {
        await rmrf(tmp); tmp = null;
        return { ok: true, status: 'unchanged', versionId: last.id, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), message: 'Déjà à jour.' };
      }
      const totalBytes = files.reduce((n, f) => n + f.size, 0);
      await writeJson(nodePath.join(tmp, VERSION_FILE), { format: FORMAT, id, createdAt: new Date(at).toISOString(), reason: opt.reason || 'manuel', title: game.title, key: game.key, treeHash, totalBytes, files });
      await fs.promises.rename(tmp, nodePath.join(gdir, id));
      tmp = null;
      const pruned = await this.prune(gdir, id);
      return { ok: true, status: 'created', versionId: id, files: files.length, bytes: totalBytes, pruned, message: 'Sauvegarde faite.' };
    } catch (e) {
      if (tmp) { try { await rmrf(tmp); } catch (e2) { /* ignoré */ } }
      return { ok: false, status: 'error', files: 0, bytes: 0, message: e && e.message ? e.message : String(e) };
    }
  }

  // Ne garde que les `keep` dernières versions valides (et jamais celle qui vient d'être créée) ; retire les versions illisibles plus anciennes.
  async prune(gdir, keepId) {
    const vs = await this.versions(gdir);
    const good = vs.filter(v => v.ok);
    let n = 0;
    for (const v of vs) {
      if (v.id === keepId) continue;
      const rankGood = good.findIndex(g => g.id === v.id);
      const old = v.ok ? rankGood >= this.keep : good.some(g => g.createdAt > v.createdAt);
      if (!old) continue;
      try { await rmrf(nodePath.join(gdir, v.id)); n++; } catch (e) { /* on réessaiera la prochaine fois */ }
    }
    // dossiers temporaires oubliés (arrêt brutal pendant une copie)
    try { for (const nme of await fs.promises.readdir(gdir)) if (nme.startsWith('.tmp-') && nme !== '.tmp-' + keepId) await rmrf(nodePath.join(gdir, nme)); } catch (e) { /* ignoré */ }
    return n;
  }

  // Remet une version en place. o : { versionId?, resolveTarget(ph, rel) → chemin | null }
  //   Si la version demandée (ou la plus récente) est abîmée, la précédente intacte est utilisée (retour arrière).
  async restore(gdir, o) {
    const opt = o || {};
    await this.ensureMigrated();
    const all = await this.versions(gdir);
    const valid = all.filter(v => v.ok);
    if (!valid.length) return { ok: false, message: 'Aucune sauvegarde à restaurer pour ce jeu.', corrupted: all.filter(v => !v.ok).map(v => v.id) };
    // Sans choix particulier : la plus récente intacte (retour arrière automatique sur la précédente si elle est abîmée).
    // Avec un choix explicite : cette version-là ou rien (on ne remet pas en douce une version plus ancienne que celle demandée).
    let candidates = valid;
    if (opt.versionId) {
      const one = valid.find(v => v.id === opt.versionId);
      if (!one) return { ok: false, message: 'Cette version n\'existe pas (ou est illisible).' };
      candidates = [one];
    }
    const corrupted = [];
    for (const v of candidates) {
      const chk = await this.verify(gdir, v.id);
      if (!chk.ok) { corrupted.push({ id: v.id, bad: chk.bad.slice(0, 5) }); continue; }
      const r = await this._apply(gdir, v.id, opt.resolveTarget);
      if (!r.ok) return Object.assign(r, { corrupted });
      return Object.assign(r, { versionId: v.id, usedFallback: corrupted.length > 0, corrupted });
    }
    return { ok: false, message: opt.versionId ? 'Cette version est abîmée : rien n\'a été changé.' : 'Toutes les versions de ce jeu sont abîmées : rien n\'a été changé.', corrupted };
  }

  async _apply(gdir, id, resolveTarget) {
    const v = await readJson(nodePath.join(gdir, id, VERSION_FILE));
    const jobs = [];
    const unresolved = [];
    for (const f of v.files) {
      const target = resolveTarget ? resolveTarget(f.ph, f.rel, f) : null;
      if (!target) { unresolved.push(f.ph + '/' + f.rel); continue; }
      jobs.push({ f, target, src: nodePath.join(gdir, id, 'files', f.ph, ...f.rel.split('/')) });
    }
    if (!jobs.length) return { ok: false, message: 'Impossible de savoir où remettre ces fichiers sur ce PC (dossier du jeu introuvable ?).', unresolved };

    // 1. Mettre de côté ce qui existe déjà.
    const snapTmp = nodePath.join(gdir, SNAPSHOT_DIR + '.tmp');
    const snapDir = nodePath.join(gdir, SNAPSHOT_DIR);
    await rmrf(snapTmp);
    const before = [];      // { target, had }
    try {
      for (const j of jobs) {
        let had = false;
        try { const st = await fs.promises.lstat(j.target); had = st.isFile(); } catch (e) { had = false; }
        before.push({ ph: j.f.ph, rel: j.f.rel, abs: j.f.abs, target: j.target, had });
        if (had) await copyHash(j.target, nodePath.join(snapTmp, 'files', j.f.ph, ...j.f.rel.split('/')));
      }
      await fs.promises.mkdir(snapTmp, { recursive: true });
      await writeJson(nodePath.join(snapTmp, 'info.json'), { format: FORMAT, createdAt: new Date(this.now()).toISOString(), replacedBy: id, files: before.map(b => ({ ph: b.ph, rel: b.rel, had: b.had, abs: b.abs })) });
      await rmrf(snapDir);
      await fs.promises.rename(snapTmp, snapDir);
    } catch (e) {
      await rmrf(snapTmp);
      return { ok: false, message: 'Impossible de mettre de côté les fichiers actuels : rien n\'a été changé (' + (e && e.message ? e.message : e) + ').', unresolved };
    }

    // 2. Poser les fichiers, un par un, en vérifiant chacun.
    const done = [];
    try {
      for (let i = 0; i < jobs.length; i++) {
        const j = jobs[i];
        await fs.promises.mkdir(nodePath.dirname(j.target), { recursive: true });
        const tmpFile = j.target + '.omni-tmp';
        const r = await copyHash(j.src, tmpFile);
        if (r.sha256 !== j.f.sha256) { await rmrf(tmpFile); throw new Error('« ' + j.f.rel + ' » est abîmé dans la sauvegarde.'); }
        await fs.promises.rename(tmpFile, j.target);
        try { const t = new Date(j.f.mtimeMs || this.now()); await fs.promises.utimes(j.target, t, t); } catch (e) { /* la date n'est pas essentielle */ }
        done.push(i);
      }
    } catch (e) {
      // Échec en route : on remet l'état d'avant, fichier par fichier.
      let undone = 0;
      for (const i of done) {
        const j = jobs[i];
        try {
          if (before[i].had) await fs.promises.copyFile(nodePath.join(snapDir, 'files', j.f.ph, ...j.f.rel.split('/')), j.target);
          else await fs.promises.rm(j.target, { force: true });
          undone++;
        } catch (e2) { /* on continue à défaire le reste */ }
      }
      return { ok: false, message: 'La restauration a échoué : ' + (e && e.message ? e.message : e) + ' Les fichiers d\'avant ont été remis (' + undone + ').', unresolved };
    }
    return { ok: true, restored: jobs.length, unresolved, snapshot: true, message: jobs.length + ' fichier' + (jobs.length > 1 ? 's' : '') + ' remis à leur place.' };
  }

  // Annule la dernière restauration : remet les fichiers qui étaient là avant, et retire ceux que la restauration avait créés.
  async undoRestore(gdir, resolveTarget) {
    const snapDir = nodePath.join(gdir, SNAPSHOT_DIR);
    let info = null;
    try { info = await readJson(nodePath.join(snapDir, 'info.json')); } catch (e) { return { ok: false, message: 'Rien à annuler pour ce jeu.' }; }
    if (!info || !Array.isArray(info.files)) return { ok: false, message: 'Rien à annuler pour ce jeu.' };
    const jobs = [];
    for (const f of info.files) {
      const target = relOk(f.ph, f.rel) && resolveTarget ? resolveTarget(f.ph, f.rel, f) : null;
      if (target) jobs.push({ f, target });
    }
    if (!jobs.length) return { ok: false, message: 'Impossible de savoir où remettre ces fichiers sur ce PC.' };
    // Les copies de secours doivent être intactes avant de toucher à quoi que ce soit.
    for (const j of jobs) {
      if (!j.f.had) continue;
      try { await fs.promises.access(nodePath.join(snapDir, 'files', j.f.ph, ...j.f.rel.split('/'))); } catch (e) { return { ok: false, message: 'La copie de secours est incomplète : rien n\'a été changé.' }; }
    }
    let back = 0, removed = 0;
    for (const j of jobs) {
      if (j.f.had) {
        await fs.promises.mkdir(nodePath.dirname(j.target), { recursive: true });
        const tmpFile = j.target + '.omni-tmp';
        await fs.promises.copyFile(nodePath.join(snapDir, 'files', j.f.ph, ...j.f.rel.split('/')), tmpFile);
        await fs.promises.rename(tmpFile, j.target);
        back++;
      } else {
        try { await fs.promises.rm(j.target, { force: true }); removed++; } catch (e) { /* ignoré */ }
      }
    }
    await rmrf(snapDir);
    return { ok: true, restored: back, removed, message: 'Restauration annulée : ' + back + ' fichier' + (back > 1 ? 's' : '') + ' remis comme avant.' };
  }

  // Copie complète d'un coffre vers un autre (export : coffre → dossier choisi ; import : dossier choisi → coffre).
  //   Chaque version est copiée dans un dossier temporaire, vérifiée, puis renommée ; une version déjà présente est sautée.
  async mergeInto(srcDir, dstDir, o) {
    const opt = o || {};
    const res = { games: 0, added: 0, skipped: 0, errors: [] };
    const srcReal = nodePath.resolve(srcDir), dstReal = nodePath.resolve(dstDir);
    if (srcReal === dstReal || (srcReal + nodePath.sep).startsWith(dstReal + nodePath.sep) || (dstReal + nodePath.sep).startsWith(srcReal + nodePath.sep)) {
      return Object.assign(res, { ok: false, message: 'Le dossier choisi ne doit pas être dans le coffre ni le contenir.' });
    }
    let names = [];
    try { names = await fs.promises.readdir(srcDir); } catch (e) { return Object.assign(res, { ok: false, message: 'Dossier illisible.' }); }
    await fs.promises.mkdir(dstDir, { recursive: true });
    const touched = [];
    for (const n of names) {
      const sg = nodePath.join(srcDir, n);
      let g = null;
      try { g = await readJson(nodePath.join(sg, GAME_FILE)); } catch (e) { continue; }
      if (!g || typeof g.key !== 'string' || !g.key) continue;
      res.games++;
      const dg = nodePath.join(dstDir, gameDirName(g.key, g.title));
      await fs.promises.mkdir(dg, { recursive: true });
      let have = null;
      try { have = await readJson(nodePath.join(dg, GAME_FILE)); } catch (e) { have = null; }
      if (!have) await writeJson(nodePath.join(dg, GAME_FILE), { format: FORMAT, key: g.key, title: String(g.title || n), updatedAt: new Date(this.now()).toISOString() });
      let vnames = [];
      try { vnames = await fs.promises.readdir(sg); } catch (e) { continue; }
      for (const vn of vnames) {
        if (!VERSION_RE.test(vn)) continue;
        const dn = nameOfId(vn);   // 0.39.0 : un ancien nom arrive déjà avec le nouveau
        if (await exists(nodePath.join(dg, dn, VERSION_FILE)) || await exists(nodePath.join(dg, vn, VERSION_FILE))) { res.skipped++; continue; }
        const tmp = nodePath.join(dg, '.tmp-' + dn);
        try {
          await rmrf(tmp);
          const chk = await this.verify(sg, vn);
          if (!chk.ok) throw new Error('version abîmée à la source (' + (chk.bad[0] ? chk.bad[0].rel + ' : ' + chk.bad[0].problem : 'illisible') + ')');
          const v = await readJson(nodePath.join(sg, vn, VERSION_FILE));
          for (const f of v.files) await copyHash(nodePath.join(sg, vn, 'files', f.ph, ...f.rel.split('/')), nodePath.join(tmp, 'files', f.ph, ...f.rel.split('/')));
          await fs.promises.copyFile(nodePath.join(sg, vn, VERSION_FILE), nodePath.join(tmp, VERSION_FILE));
          const back = await this.verify(dg, nodePath.relative(dg, tmp));
          if (!back.ok) throw new Error('la copie n\'est pas identique');
          await fs.promises.rename(tmp, nodePath.join(dg, dn));
          res.added++;
        } catch (e) {
          try { await rmrf(tmp); } catch (e2) { /* ignoré */ }
          res.errors.push(g.title + ' ' + vn + ' : ' + (e && e.message ? e.message : e));
        }
      }
      touched.push(dg);
    }
    if (opt.prune) for (const dg of touched) { try { await this.prune(dg, ''); } catch (e) { /* ignoré */ } }
    return Object.assign(res, { ok: true });
  }
}

module.exports = { Vault, KEEP, FORMAT, VERSION_RE, LEGACY_RE, NAME_RE, isoFromId, nameOfId, safeName, gameDirName, versionIdFor, relOk, treeHashOf, sha256File, copyHash };
