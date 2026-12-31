'use strict';
// 1.1.3 (demandé) : choisir, launcher par launcher, si Omni cherche les jeux tout seul (recherche automatique) ou pas (manuelle).
const choice = require('./detectchoice');
const { canonicalLauncher } = require('./launchers');

const OFF_MESSAGE = 'La recherche des jeux de ce launcher est désactivée (Options, détection des jeux).';
const skippedOff = () => ({ ok: false, skipped: true, warnings: [], message: OFF_MESSAGE });

const methods = {
  isOff(launcher) {
    return choice.cleanOff(this.settings.detectOff).includes(canonicalLauncher(launcher));
  },

  // Comptes connectés parmi ces launchers.
  async _detectConnected(list) {
    const out = [];
    const ask = async (name, fn) => {
      if (!list.includes(name)) return;
      try { const r = await fn(); if (r && r.loggedIn) out.push(name); } catch (e) { /* état illisible : traité comme non connecté */ }
    };
    await ask('Steam', async () => {
      const a = await this.steamStatus();
      if (a && a.loggedIn) return a;
      return this.steamDlStatus ? this.steamDlStatus() : a;
    });
    await ask('Epic', () => this.epicStatus());
    await ask('GOG', () => this.gogStatus());
    await ask('Amazon', () => this.amazonStatus());
    await ask('itch.io', () => this.itchStatus());
    for (const name of Object.keys(this.webAccounts || {})) await ask(canonicalLauncher(name), () => this.webStatus(name));
    return out;
  },

  async _detectLogout(name) {
    if (name === 'Steam') {
      await this.steamLogout();
      if (this.steamDlLogout) await this.steamDlLogout();
      return;
    }
    if (name === 'Epic') return this.epicLogout();
    if (name === 'GOG') return this.gogLogout();
    if (name === 'Amazon') return this.amazonLogout();
    if (name === 'itch.io') return this.itchLogout();
    for (const web of Object.keys(this.webAccounts || {})) if (canonicalLauncher(web) === name) await this.webLogout(web);
  },

  // 1.1.4 (demandé) : parmi les launchers recochés, ceux qui ont un compte dans Omni et ne sont pas connectés (on proposera de se reconnecter).
  async _detectNeedsLogin(list) {
    if (!list.length) return [];
    const connectable = ['Steam', 'Epic', 'GOG', 'Amazon', 'itch.io'].concat(Object.keys(this.webAccounts || {}).map(canonicalLauncher));
    const on = await this._detectConnected(list);
    return list.filter(n => connectable.includes(n) && !on.includes(n));
  },

  detectInfo() {
    return { ok: true, launchers: choice.DETECTABLE.slice(), off: choice.cleanOff(this.settings.detectOff) };
  },

  // confirmed = false : dit seulement ce qui se passerait ; rien n'est touché tant qu'il faut confirmer.
  async detectApply(wanted, confirmed) {
    if (this.busy === 'sync') return { ok: false, message: 'Une synchronisation est en cours : recommence dans un instant.' };
    const off = choice.cleanOff(wanted);
    const before = choice.cleanOff(this.settings.detectOff);
    const newlyOff = off.filter(n => !before.includes(n));
    const newlyOn = before.filter(n => !off.includes(n));
    if (!newlyOff.length && !newlyOn.length) return { ok: true, changed: false, message: 'Rien n\'a changé.' };
    const removed = choice.countFound(this.library, newlyOff);
    const disconnect = await this._detectConnected(newlyOff);
    if (!confirmed && (removed || disconnect.length)) return { ok: true, needConfirm: true, removed, disconnect };
    this.busy = 'sync';
    let back = 0, gone = 0;
    try {
      for (const name of disconnect) {
        try { await this._detectLogout(name); } catch (e) { this.log('Détection : déconnexion de ' + name + ' : ' + (e && e.message ? e.message : e)); }
      }
      gone = choice.park(this.library, newlyOff);
      back = choice.restore(this.library, newlyOn);
      this.settings.detectOff = off;
      await this.persist();
      await this.settingsFile.save();
    } finally { this.busy = null; }
    this.log('Détection des jeux : désactivée pour ' + (off.join(', ') || 'aucun launcher') + ' (' + gone + ' mis de côté, ' + back + ' revenus).');
    return { ok: true, changed: true, enabled: newlyOn, removed: gone, restored: back, reconnect: await this._detectNeedsLogin(newlyOn), message: 'Choix appliqué.' };
  },

  // Après une connexion réussie : la recherche se réactive pour ce launcher s'il était décoché.
  async detectAfterLogin(launcher, result) {
    try {
      if (result && result.ok && this.isOff(launcher) && (await this._detectConnected([canonicalLauncher(launcher)])).length) await this.detectEnable(launcher);
    } catch (e) { this.log('Détection après connexion : ' + (e && e.message ? e.message : e)); }
    return result;
  },

  // Se connecter à un compte veut dire qu'on veut ses jeux : la recherche se réactive pour lui.
  async detectEnable(launcher) {
    const name = canonicalLauncher(launcher);
    if (!this.isOff(name)) return false;
    this.settings.detectOff = choice.cleanOff(this.settings.detectOff).filter(n => n !== name);
    choice.restore(this.library, [name]);
    await this.persist();
    await this.settingsFile.save();
    return true;
  }
};

module.exports = { methods, skippedOff, OFF_MESSAGE };
