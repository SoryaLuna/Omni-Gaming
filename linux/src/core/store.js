'use strict';
const path = require('path');
const fsp = require('fs/promises');

// 1.3.12 (audit B5) : un fichier lisible mais dont le contenu n'a pas la forme attendue (« null », une liste à la place des jeux…) est traité comme un
// fichier abîmé : mis de côté, et la copie « .bak » est reprise. La forme attendue est celle du contenu par défaut.
const kind = v => (Array.isArray(v) ? 'liste' : v && typeof v === 'object' ? 'objet' : 'valeur');
function sameShape(data, model) {
  if (kind(data) !== kind(model)) return false;
  return kind(model) !== 'objet' || Object.keys(model).every(k => kind(model[k]) === 'valeur' || kind(data[k]) === kind(model[k]));
}

// 1.4.11 (audit) : un antivirus, OneDrive ou l'indexation de Windows peut tenir un fichier une fraction de seconde : l'opération échouait et l'enregistrement
// était perdu. On réessaie quelques fois (moins de 2 secondes en tout) ; toute autre erreur passe tout de suite.
const HELD = new Set(['EPERM', 'EACCES', 'EBUSY']);
async function patient(run, waits) {
  for (const ms of waits || [40, 80, 160, 320, 640]) {
    try { return await run(); } catch (e) { if (!e || !HELD.has(e.code)) throw e; }
    await new Promise(r => setTimeout(r, ms));
  }
  return run();
}
// Écrit un fichier en entier et attend qu'il soit vraiment sur le disque : une coupure de courant juste après le remplacement ne laisse pas un fichier vide.
async function writeWhole(file, data, mode) {
  const h = await fsp.open(file, 'w', mode || 0o666);
  try {
    await h.writeFile(data, 'utf8');
    try { await h.sync(); } catch (e) { /* disque réseau qui ne sait pas le faire */ }
  } finally { await h.close(); }
}
const replaceFile = (from, to) => patient(() => fsp.rename(from, to));

// Fichier JSON avec écriture sécurisée : on écrit d'abord dans un fichier temporaire,
// on garde une copie « .bak » de la version précédente, puis on remplace.
class JsonFile {
  constructor(file, makeDefault) {
    this.file = file;
    this.makeDefault = makeDefault;
    this.data = makeDefault();
    this.queue = Promise.resolve();
    this.recovered = null; // message si on a dû récupérer une sauvegarde
  }

  async load() {
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    const tryRead = async (f) => {
      const data = JSON.parse(await fsp.readFile(f, 'utf8'));
      if (!sameShape(data, this.makeDefault())) throw new Error('contenu inattendu');
      return data;
    };
    try {
      this.data = await tryRead(this.file);
      return this.data;
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // fichier abîmé : on le met de côté sans rien perdre
        try { await fsp.rename(this.file, this.file + '.corrompu-' + Date.now()); } catch (e2) { /* ignoré */ }
        await this.pruneCorrupted();
        this.recovered = 'Le fichier ' + path.basename(this.file) + ' était illisible ; une copie a été mise de côté.';
      }
    }
    try {
      this.data = await tryRead(this.file + '.bak');
      this.recovered = (this.recovered ? this.recovered + ' ' : '') + 'La dernière sauvegarde a été restaurée.';
    } catch (e) {
      this.data = this.makeDefault();
    }
    return this.data;
  }

  // 1.3.12 (audit B5) : garde une copie du fichier tel qu'il est, avant une réparation.
  async setAside() {
    try { await fsp.copyFile(this.file, this.file + '.corrompu-' + Date.now()); } catch (e) { return false; }
    await this.pruneCorrupted();
    return true;
  }

  // 1.0 (audit B6) : on garde les 3 copies « .corrompu-… » les plus récentes de ce fichier ; les plus anciennes sont supprimées.
  async pruneCorrupted(keep) {
    const max = keep == null ? 3 : keep;
    try {
      const prefix = path.basename(this.file) + '.corrompu-';
      const names = (await fsp.readdir(path.dirname(this.file))).filter(n => n.startsWith(prefix) && /^\d+$/.test(n.slice(prefix.length)));
      names.sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)));
      for (const n of names.slice(0, Math.max(0, names.length - max))) {
        try { await fsp.unlink(path.join(path.dirname(this.file), n)); } catch (e) { /* déjà supprimée */ }
      }
    } catch (e) { /* dossier illisible : rien à nettoyer */ }
  }

  // Écriture sécurisée d'un contenu : fichier temporaire, copie « .bak » de la version précédente, puis remplacement. « mode » (0o600 pour un fichier privé) ne
  // compte que sous Linux/macOS ; sous Windows, le dossier de l'utilisateur est déjà privé.
  async _writeNow(obj) {
    const tmp = this.file + '.tmp';
    const text = JSON.stringify(obj);
    const write = () => patient(() => writeWhole(tmp, text, this.mode));
    try { await write(); } catch (e) {
      if (!e || e.code !== 'ENOENT') throw e;
      await fsp.mkdir(path.dirname(this.file), { recursive: true });   // 1.3.12 (audit B7) : dossier supprimé ou déplacé pendant qu'Omni tourne : refait
      await write();
    }
    try { await fsp.copyFile(this.file, this.file + '.bak'); } catch (e) { /* première écriture */ }
    await replaceFile(tmp, this.file);
  }

  // Plusieurs demandes pendant une écriture : une seule écriture de plus suffit, elle prend tout ce qui a changé (1.4.11).
  _queue(write) {
    if (this.next) return this.next;
    const run = () => { this.next = null; return write(); };
    this.next = this.queue.then(run, run);
    this.queue = this.next;
    return this.next;
  }

  save() { return this._queue(() => this._writeNow(this.data)); }
}

// 1.0 (audit S1) : les réglages, sans leurs clés secrètes. Les clés (clé d'API Steam, clé d'API itch.io) vont dans un fichier PRIVÉ, dans le dossier de l'application
// (« userData », comme les connexions GOG, Epic ou Amazon), au lieu de rester en clair dans Documents › Omni › Mes Données, un dossier qu'on copie, qu'on
// synchronise (OneDrive…) et qu'on partage plus facilement. Pour le reste du programme rien ne change : « data » contient toujours les clés.
//  - lecture : les clés du fichier privé sont remises dans « data » ; celles qui seraient encore dans l'ancien fichier (versions d'avant la 1.0) sont déplacées
//    vers le fichier privé, et l'ancien fichier est réécrit sans elles ;
//  - écriture : le fichier privé d'abord, puis les réglages sans les clés. Si le fichier privé n'est pas écrivable, les clés restent dans les réglages
//    plutôt que d'être perdues (« secretError » dit pourquoi).
class SplitJsonFile extends JsonFile {
  constructor(file, makeDefault, opts) {
    super(file, makeDefault);
    const o = opts || {};
    this.keys = Array.isArray(o.keys) ? o.keys.slice() : [];
    this.secrets = new JsonFile(o.secretFile, () => ({}));
    this.secrets.mode = 0o600;
    this.secretError = '';
  }

  async load() {
    const data = await super.load();
    try { await this.secrets.load(); } catch (e) { this.secretError = e && e.message ? e.message : String(e); this.secrets.data = {}; }   // dossier privé inutilisable : les clés restent où elles sont
    const priv = this.secrets.data && typeof this.secrets.data === 'object' ? this.secrets.data : {};
    let legacy = false;
    for (const k of this.keys) {
      const inMain = data && typeof data[k] === 'string' && data[k];
      if (inMain) legacy = true;
      if (typeof priv[k] === 'string' && priv[k]) data[k] = priv[k];   // le fichier privé fait foi (écrit par une version récente)
      else if (inMain) priv[k] = data[k];
    }
    this.secrets.data = priv;
    const lost = this.secrets.recovered;
    if (lost) this.recovered = [this.recovered, lost].filter(Boolean).join(' ');
    // Retire les clés de l'ancien fichier tout de suite. Deux écritures : la première laisse l'ancienne version (avec les clés) dans la copie « .bak », la seconde
    // remplace cette copie par la version propre.
    if (legacy) { try { await this.save(); await this.save(); } catch (e) { /* sera retenté à la prochaine écriture */ } }
    return data;
  }

  save() {
    return this._queue(async () => {
      const pub = Object.assign({}, this.data);
      const sec = {};
      for (const k of this.keys) {
        const v = pub[k];
        delete pub[k];
        if (typeof v === 'string' && v) sec[k] = v;
      }
      let kept = false;
      this.secrets.data = sec;
      try { await this.secrets._writeNow(sec); this.secretError = ''; } catch (e) { this.secretError = e && e.message ? e.message : String(e); kept = true; }
      await this._writeNow(kept ? this.data : pub);
    });
  }
}

module.exports = { JsonFile, SplitJsonFile, sameShape, patient, writeWhole, replaceFile };
