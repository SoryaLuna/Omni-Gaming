'use strict';
const path = require('path');
const fsp = require('fs/promises');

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
    const tryRead = async (f) => JSON.parse(await fsp.readFile(f, 'utf8'));
    try {
      this.data = await tryRead(this.file);
      return this.data;
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // fichier abîmé : on le met de côté sans rien perdre
        try { await fsp.rename(this.file, this.file + '.corrompu-' + Date.now()); } catch (e2) { /* ignoré */ }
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

  save() {
    const run = async () => {
      const tmp = this.file + '.tmp';
      await fsp.writeFile(tmp, JSON.stringify(this.data), 'utf8');
      try { await fsp.copyFile(this.file, this.file + '.bak'); } catch (e) { /* première écriture */ }
      await fsp.rename(tmp, this.file);
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }
}

module.exports = { JsonFile };
