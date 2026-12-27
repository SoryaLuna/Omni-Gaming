'use strict';
// 1.1.3 : réglages partagés entre tes appareils par un dossier de ton choix (OneDrive, Syncthing, clé USB…), sans serveur.
// Sont partagés : préférences, catégories, favoris, notes, suivi, jaquettes. Jamais : connexions, clés, chemins des jeux.
const path = require('path');
const crypto = require('crypto');
const backup = require('./backup');
const { createZip } = require('./zip');

const FILE = 'omni-synchro.zip';
const PARTS = ['general', 'gameSettings', 'categories'];
const LOCAL_ONLY = ['uiScale', 'uiScaleConsole', 'consoleAutoStart', 'closeToTray', 'minimizeOnLaunch', 'updateFeedUrl', 'steamQuietStart'];

// Contenu partagé, sans les chemins propres à cet appareil, et son empreinte (la date ne compte pas).
function content(svc, now) {
  const entries = backup.buildEntries({ library: svc.library, settings: svc.settings, authFiles: [], parts: PARTS, now, appVersion: svc.version || '' });
  for (const e of entries) {
    if (e.name !== 'parts/game-settings.json' && e.name !== 'parts/general.json') continue;
    let value = JSON.parse(e.data.toString('utf8'));
    if (e.name === 'parts/general.json') for (const k of LOCAL_ONLY) delete value[k];
    else value = value.map(g => Object.assign(g, { sources: [] }));
    e.data = Buffer.from(JSON.stringify(value, null, 2), 'utf8');
  }
  const hash = crypto.createHash('sha1');
  for (const e of entries) if (e.name !== 'manifest.json') hash.update(e.name).update(e.data);
  return { entries, hash: hash.digest('hex') };
}

const methods = {
  // Récupère ce qu'un autre appareil a envoyé (s'il est plus récent), puis envoie ce qui a changé ici.
  async syncFolder() {
    const d = this.backupDeps;
    const dir = String(this.settings.syncDir || '');
    if (!d || !dir || !path.isAbsolute(dir)) return { ok: false, message: 'Choisis d\'abord le dossier de synchronisation.' };
    if (this.folderSyncing) return { ok: true, message: 'Synchronisation déjà en cours.' };
    this.folderSyncing = true;
    try {
      const file = path.join(dir, FILE);
      let pulled = false;
      let remote = null;
      try { remote = backup.inspect(await d.readFile(file)); this.syncUnread = 0; } catch (e) {
        // 1.4.11 (audit) : le fichier est là mais ne se lit pas : l'autre appareil (ou le cloud) est sans doute en train de le copier. L'écraser effacerait ses
        // changements : on attend le prochain passage. Toujours illisible après quatre passages (une heure) : il est abîmé, on le remplace.
        if (e && e.code !== 'ENOENT' && (this.syncUnread = (this.syncUnread || 0) + 1) < 5) {
          return { ok: false, message: 'Le fichier de synchronisation n\'est pas encore complet : Omni réessaiera dans un quart d\'heure.' };
        }
        remote = null;
      }
      const stamp = remote ? String(remote.manifest.exportedAt || '') : '';
      // Un autre « cachet » que le dernier vu : le fichier vient d'un autre appareil (l'heure des appareils ne compte pas).
      if (remote && stamp && stamp !== String(this.settings.syncStamp || '')) {
        // Des changements d'ici n'ont pas encore été envoyés : après la récupération, on renvoie le tout.
        const unsent = content(this, new Date(this.now())).hash !== this.settings.syncHash;
        const r = await backup.apply(remote, remote.available.map(a => a.id).filter(id => PARTS.includes(id)), { library: this.library, now: this.now() }, { fileExists: p => this.fileExists(p) });
        const patch = Object.assign({}, r.settingsPatch);
        for (const k of LOCAL_ONLY) delete patch[k];
        if (Object.keys(patch).length) await this.saveSettings(patch);
        await this.persist();
        this.settings.syncStamp = stamp;
        this.settings.syncHash = unsent ? '' : content(this, new Date(this.now())).hash;
        pulled = true;
      }
      const when = new Date(this.now());
      const mine = content(this, when);
      let pushed = false;
      if (mine.hash !== this.settings.syncHash || !remote) {
        const zip = createZip(mine.entries, when);
        await d.mkdir(dir);
        await d.writeFile(file, zip);
        this.settings.syncHash = mine.hash;
        this.settings.syncStamp = String(backup.inspect(zip).manifest.exportedAt || '');
        pushed = true;
      }
      await this.settingsFile.save();
      return { ok: true, pulled, pushed, message: pulled ? 'Réglages récupérés depuis le dossier.' : pushed ? 'Réglages envoyés dans le dossier.' : 'Tout est déjà à jour.' };
    } catch (e) {
      this.log('Synchronisation par dossier : ' + (e && e.message ? e.message : e));
      return { ok: false, message: 'Synchronisation impossible : le dossier est-il accessible ? (détails dans journal.txt)' };
    } finally { this.folderSyncing = false; }
  }
};

module.exports = { methods, content, FILE, PARTS };
