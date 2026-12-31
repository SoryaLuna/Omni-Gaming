'use strict';
// 1.1.3 : DLC d'un jeu (possédés ou non), pour la fiche. Ajouté au Service (voir service.js).
const dlc = require('./dlc');
const steam = require('./steam');
const shops = require('./shops');

const TTL = 10 * 60 * 1000;

const methods = {
  // Les DLC que le compte Steam possède (mêmes numéros que la boutique). null = pas connecté.
  async _steamOwnedApps() {
    const hit = this._ownedApps;
    if (hit && this.clock() - hit.at < TTL) return hit.set;
    if (!this.steamSession) return null;
    try {
      if (!(await this.steamSession.status()).loggedIn) return null;
      const r = await this.steamSession.fetchText('https://store.steampowered.com/dynamicstore/userdata/');
      if (!r.ok) return null;
      const set = new Set(steam.parseOwnedApps(r.text));
      this._ownedApps = { at: this.clock(), set };
      return set;
    } catch (e) {
      this.log('DLC : liste de tes achats Steam illisible (' + (e && e.message ? e.message : e) + ').');
      return null;
    }
  },

  async _dlcGroup(src) {
    const launcher = src.launcher;
    if (launcher === 'Steam') {
      const owned = await this._steamOwnedApps();
      const items = await dlc.steam(this.fetchImpl, src.externalId, this.settings.lang, owned);
      return { launcher, items, hint: owned ? '' : 'Connecte-toi à Steam dans la page « Connexion » pour voir ceux que tu possèdes.' };
    }
    if (launcher === 'Epic') {
      const items = await dlc.epic(this.epic && this.epic.configDir, src.legendaryApp || String(src.externalId), this.dlcReadFile);
      if (items === null) return { launcher, items: null, hint: 'Connecte-toi à Epic dans la page « Connexion » puis synchronise pour voir les DLC.' };
      return { launcher, items, hint: '' };
    }
    let token = '';
    try { const c = this.gog && this.gog.gogdl && await this.gog.gogdl.credentials(); token = (c && c.accessToken) || ''; } catch (e) { token = ''; }
    const items = await dlc.gog(this.fetchImpl, src.externalId, token);
    return { launcher, items, hint: token || !items.length ? '' : 'Connecte-toi à GOG dans la page « Connexion » pour voir ceux que tu possèdes.' };
  },

  // { ok, groups: [{ launcher, items: [{ id, name, owned }] | null, hint, error }] } ; groups vide : ce jeu n'est ni Steam, ni Epic, ni GOG.
  async gameDlcs(gameId, force) {
    const g = this.library.games.find(x => x.id === gameId);
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    if (!this._dlcCache) this._dlcCache = new Map();
    const hit = this._dlcCache.get(gameId);
    if (hit && !force && this.clock() - hit.at < TTL) return hit.value;
    if (force) this._ownedApps = null;
    const groups = [];
    const done = new Set();
    let failed = false;
    for (const src of g.sources) {
      if (!['Steam', 'Epic', 'GOG'].includes(src.launcher) || !src.externalId || done.has(src.launcher)) continue;
      done.add(src.launcher);
      try {
        const group = await this._dlcGroup(src);
        if (group.items) group.items = dlc.sort(group.items).map(x => (dlc.isBonus(x.name) ? Object.assign({}, x, { bonus: true }) : x));
        groups.push(group);
      } catch (e) {
        failed = true;
        this.log('DLC (' + src.launcher + ') : liste illisible (' + (e && e.message ? e.message : e) + ').');
        groups.push({ launcher: src.launcher, items: null, hint: '', error: 'La liste des DLC n\'a pas pu être lue (Internet ?).' });
      }
    }
    const value = { ok: true, groups };
    // Une erreur n'est pas gardée : « Réessayer » doit vraiment réessayer.
    if (!failed) this._dlcCache.set(gameId, { at: this.clock(), value });
    if (this._dlcCache.size > 100) this._dlcCache.delete(this._dlcCache.keys().next().value);
    return value;
  },

  // Ouvre la page d'un DLC : seulement une adresse de la liste lue juste avant (jamais une adresse venue de l'écran).
  async openDlc(gameId, launcher, dlcId) {
    const hit = this._dlcCache && this._dlcCache.get(gameId);
    const group = hit && hit.value.groups.find(x => x.launcher === launcher);
    const item = group && group.items && group.items.find(x => x.id === dlcId);
    if (!item || !item.url) return { ok: false, message: 'Page boutique introuvable.' };
    const shop = shops.SHOPS.find(x => x.launcher === launcher && shops.pageAllowed(x.id, item.url));
    if (shop) return { ok: true, shop: shop.id, url: item.url };
    await this.openExternal(item.url);
    return { ok: true, external: true };
  }
};

module.exports = { methods };
