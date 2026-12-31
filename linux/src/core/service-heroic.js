'use strict';
// 1.1.2 (demandé) : Heroic sous Windows, côté service (méthodes ajoutées à la classe Service, voir la fin de service.js).
// « heroicWin » ({ env, exists, readFile, exec }) n'est fourni par main.js que sous Windows : sans lui, rien ne change.

const path = require('path');
const heroicCore = require('./heroic');

const STORES = ['Epic', 'GOG', 'Amazon'];
const CACHE_MS = 300000;

const methods = {
  // Heroic est-il installé, et quelle version ? (réponse gardée cinq minutes)
  async heroicInfo() {
    if (this.platform !== 'win32' || !this.heroicWin) return { present: false, version: '', file: '' };
    const now = this.clock();
    if (this._heroic && now - this._heroic.at < CACHE_MS) return this._heroic;
    const file = await heroicCore.findExe(this.heroicWin.env, this.heroicWin.exists);
    const version = file ? await heroicCore.readVersion(file, this.heroicWin.exec) : '';
    this._heroic = { present: !!file, file, version, at: now };
    return this._heroic;
  },

  async openHeroic(args) {
    const h = await this.heroicInfo();
    if (!h.present) return false;
    await this.spawnDetached(h.file, args || [], path.win32.dirname(h.file));
    return true;
  },

  // Choix « Via Heroic » : Heroic s'ouvre NORMALEMENT et la personne clique « Installer » dans Heroic.
  // (1.1.3 : on n'envoie plus le lien « heroic://launch » : dans Heroic 2.22, après « Oui » la fenêtre d'installation ne s'affiche jamais.
  // Le nom du jeu est rendu à l'interface, qui le copie pour la recherche de Heroic.)
  async installViaHeroic(gameId, index) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src || src.installed || !STORES.includes(src.launcher)) return { ok: false, message: 'Ce jeu ne peut pas être installé avec Heroic.' };
    const h = await this.heroicInfo();
    if (!h.present) return { ok: false, message: 'Heroic n\'est pas installé sur ce PC.' };
    try { await this.openHeroic([]); } catch (e) { return { ok: false, message: 'Heroic n\'a pas pu s\'ouvrir : ' + (e && e.message ? e.message : e) }; }
    this.log('Heroic ' + (h.version || '(version inconnue)') + ' : ouvert pour installer un jeu (' + src.launcher + ').');
    this._watchInstall(g, src);
    return { ok: true, copy: g.title, message: 'Heroic s\'ouvre. Le nom « ' + g.title + ' » est copié : colle-le dans sa recherche (Ctrl + V), ouvre le jeu et clique sur « Installer ».' };
  },

  // Jeux installés avec Heroic : notés « installés » et lancés par Heroic ; ceux que Heroic n'a plus repassent à « à installer ».
  async _syncHeroicWindows() {
    const games = await heroicCore.readInstalled(this.heroicWin);
    const byKey = new Map(games.map(x => [x.launcher + '|' + x.appName, x]));
    const marked = [];
    let changed = 0;
    for (const g of this.library.games) for (const src of g.sources) {
      if (!STORES.includes(src.launcher) || this.isOff(src.launcher)) continue;
      const hit = byKey.get(src.launcher + '|' + String(src.externalId));
      if (hit) {
        if (src.installed && src.detectedBy !== 'heroic') continue;   // déjà connu par son launcher : on ne change rien
        if (src.detectedBy !== 'heroic') marked.push(g.title);
        if (!src.installed || src.altLaunchUri !== hit.link) changed++;
        Object.assign(src, { installed: true, installPath: hit.installPath, detectedBy: 'heroic', altLaunchUri: hit.link });
      } else if (src.detectedBy === 'heroic') {
        src.installed = false;
        delete src.altLaunchUri;
        delete src.detectedBy;
        changed++;
      }
    }
    if (changed || marked.length) await this.persist();
    if (!marked.length) return { ok: false, skipped: true, warnings: [] };
    this.log('Détection Heroic (Windows) : ' + marked.length + ' jeu(x) installé(s) retrouvé(s).');
    return { ok: true, added: 0, warnings: [], message: 'Heroic : ' + marked.length + ' jeu(x) installé(s) retrouvé(s).' };
  }
};

module.exports = { methods };
