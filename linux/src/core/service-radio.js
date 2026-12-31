'use strict';
// 2.1.5 : la radio vue par le service : favoris et réglages gardés dans reglages.json, recherche dans l'annuaire (core/radio.js).
const crypto = require('crypto');
const radioCore = require('./radio');

const methods = {
  _radioSaved() {
    this.settings.radio = radioCore.cleanSaved(this.settings.radio);
    return this.settings.radio;
  },

  radioState() {
    const r = this._radioSaved();
    if (this.radio) this.radio.remember(r.favorites.concat(r.last || []));
    return {
      ok: !!this.radio,
      favorites: r.favorites.map(radioCore.publicStation),
      last: radioCore.publicStation(r.last),
      country: r.country || radioCore.defaultCountry(this.systemLocale, this.settings.lang),
      genre: r.genre, volume: r.volume, stopOnGame: r.stopOnGame,
      countries: radioCore.COUNTRIES.slice(), genres: radioCore.GENRES.map(g => g.slice())
    };
  },

  async radioSearch(o) {
    if (!this.radio) return { ok: false, message: 'La radio n\'est pas disponible ici.' };
    const p = o && typeof o === 'object' ? o : {};
    return this.radio.search({ q: p.q, country: p.country, genre: p.genre, view: p.view === 'all' ? 'all' : 'top', offset: p.offset });
  },

  // Ajoute ou retire un favori. Seul un identifiant déjà donné par Omni est accepté : la page ne peut pas glisser une adresse.
  async radioFavorite(id, on) {
    const r = this._radioSaved();
    if (on) {
      const s = this.radio && this.radio.known(id);
      if (!s) return { ok: false, message: 'Cette radio n\'a pas été trouvée : relance la recherche.' };
      if (!r.favorites.some(x => x.id === s.id)) {
        if (r.favorites.length >= radioCore.MAX_FAVORITES) return { ok: false, message: 'La liste des favoris est pleine.' };
        r.favorites.push(Object.assign({}, s));
      }
    } else r.favorites = r.favorites.filter(x => x.id !== String(id));
    await this.settingsFile.save();
    return { ok: true, favorites: r.favorites.map(radioCore.publicStation) };
  },

  // Une radio tapée à la main (demandé) : elle est vérifiée, puis rangée dans les favoris.
  async radioAdd(o) {
    if (!this.radio) return { ok: false, message: 'La radio n\'est pas disponible ici.' };
    const name = radioCore.oneLine(o && o.name, 80);
    if (!name) return { ok: false, message: 'Donne un nom à cette radio.' };
    if (this._radioSaved().favorites.length >= radioCore.MAX_FAVORITES) return { ok: false, message: 'La liste des favoris est pleine.' };
    const found = await this.radio.probe(o && o.url);
    if (!found.url) return { ok: false, message: radioCore.PROBLEMS[found.problem] || radioCore.PROBLEMS.silent };
    const r = this._radioSaved();
    if (r.favorites.some(s => s.url === found.url)) return { ok: false, message: 'Cette radio est déjà dans tes favoris.' };
    const s = radioCore.cleanStation({ id: crypto.randomUUID(), name, url: found.url, own: true });
    if (!s) return { ok: false, message: radioCore.PROBLEMS.address };
    r.favorites.push(s);
    this.radio.remember([s]);
    await this.settingsFile.save();
    return { ok: true, station: radioCore.publicStation(s), favorites: r.favorites.map(radioCore.publicStation) };
  },

  async radioPrefs(patch) {
    const r = this._radioSaved();
    const p = patch && typeof patch === 'object' ? patch : {};
    const next = Object.assign({}, r);
    for (const k of ['country', 'genre', 'volume', 'stopOnGame']) if (p[k] !== undefined) next[k] = p[k];
    this.settings.radio = radioCore.cleanSaved(next);
    await this.settingsFile.save();
    return { ok: true };
  },

  // Import d'une sauvegarde d'Omni : les favoris s'ajoutent à ceux de ce PC, les réglages de la radio sont repris.
  async radioImport(saved) {
    const mine = this._radioSaved();
    this.settings.radio = radioCore.cleanSaved(Object.assign({}, saved, { favorites: mine.favorites.concat(saved.favorites || []), last: mine.last || saved.last }));
    await this.settingsFile.save();
  },

  async radioPlayed(id) {
    const r = this._radioSaved();
    const s = this.radio && this.radio.known(id);
    if (!s) return { ok: false };
    r.last = Object.assign({}, s);
    await this.settingsFile.save();
    return { ok: true };
  }
};

module.exports = { methods };
