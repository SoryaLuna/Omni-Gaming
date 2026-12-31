'use strict';
// 1.1.3 (demandé) : désinstaller un jeu depuis Omni même quand son launcher n'est pas installé.
// Branché sur le service (voir la fin de service.js). Les façons de faire, dans l'ordre : ce qui existait déjà (Steam, Heroic, Legendary, gogdl, Nile),
// puis sous Windows : Aurelia pour un jeu Steam sans Steam, le désinstalleur enregistré dans Windows, et enfin le dossier du jeu à la Corbeille.
const path = require('path');
const desinstall = require('./desinstall');
const { runPowerShell, encodePowerShell } = require('./scan');

const steamId = src => src.launcher === 'Steam' && /^\d+$/.test(src.externalId || '');
const EPIC_LAUNCHER = ['Epic Games\\Launcher\\Portal\\Binaries\\Win32\\EpicGamesLauncher.exe', 'Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe'];
const WATCH_STEP_MS = 5000;
const WATCH_MAX_MS = 20 * 60000;

const methods = {
  // Le programme Steam est-il sur ce PC ? (sans réponse possible : oui, comme avant)
  async _steamClientPresent() {
    if (!this.winUninstall) return true;
    const dir = await this._steamDir();
    return !!dir && !!(await this.winUninstall.exists(path.win32.join(dir, 'steam.exe')));
  },

  async _aureliaReady() {
    try {
      if (!this.steamdl || !this.steamdl.aurelia || !this.steamdl.aurelia.uninstall || !(await this.steamdl.toolReady())) return false;
      return !!(await this.steamdl.aurelia.status()).loggedIn;
    } catch (e) { return false; }
  },

  async _uninstallEntries() {
    const r = await runPowerShell(desinstall.UNINST_SCRIPT, this.winUninstall.exec, 30000);
    if (!r.ok) { this.log('Désinstallation : liste des programmes de Windows illisible (' + r.error + ').'); return []; }
    return Array.isArray(r.data) ? r.data : (r.data ? [r.data] : []);
  },

  // Désinstalleur de Windows ou Corbeille.
  async _genericUninstall(g, src) {
    const none = message => ({ ok: true, kind: 'none', message });
    const byHand = 'Désinstalle « ' + g.title + ' » depuis son launcher, ou depuis « Applications installées » dans les paramètres de Windows.';
    if (!this.winUninstall || !src.installPath) return none('Omni ne sait pas désinstaller ce jeu lui-même. ' + byHand);
    const match = desinstall.matchEntry(await this._uninstallEntries(), { installPath: src.installPath, title: g.title });
    if (match) {
      const cmd = desinstall.parseUninstall(match.UninstallString);
      if (cmd.file === 'msiexec.exe' || await this.winUninstall.exists(cmd.file)) return { ok: true, kind: 'uninstaller', path: src.installPath, name: match.DisplayName || g.title, cmd };
    }
    if (src.launcher === 'Epic') {
      const roots = [this.env && this.env['ProgramFiles(x86)'], this.env && this.env.ProgramFiles].filter(Boolean);
      for (const root of roots) for (const rel of EPIC_LAUNCHER) {
        if (await this.winUninstall.exists(path.win32.join(root, rel))) return none('Ce jeu a été installé par le launcher Epic : désinstalle-le depuis la bibliothèque du launcher Epic. La liste se met à jour à la prochaine synchronisation.');
      }
    }
    const others = [];
    for (const x of this.library.games) for (const s of x.sources) if (x.id !== g.id && s.installPath) others.push(s.installPath);
    const safe = desinstall.safeTrashFolder(src.installPath, { title: g.title, otherPaths: others, env: this.env || {} });
    if (safe.ok && await this.winUninstall.exists(src.installPath)) return { ok: true, kind: 'trash', path: src.installPath };
    if (!safe.ok) this.log('Désinstallation : dossier non proposé à la Corbeille (' + safe.reason + ').');
    return none('Aucun désinstalleur n\'a été trouvé, et le dossier de ce jeu ne peut pas être supprimé sans risque. ' + byHand);
  },

  async _planFor(g, src) {
    const win = this.platform === 'win32' && !!this.winUninstall;
    if (steamId(src)) {
      // 1.1.4 (demandé) : un jeu installé par Omni se désinstalle par Omni, sans ouvrir Steam ; pour les autres, on laisse le choix.
      const aurelia = await this._aureliaReady();
      if (aurelia && src.omniSteam) return { ok: true, kind: 'aurelia', path: src.installPath || '', viaOmni: true };
      if (!win || await this._steamClientPresent()) return aurelia ? { ok: true, kind: 'steam', omni: true } : { ok: true, kind: 'steam' };
      if (aurelia) return { ok: true, kind: 'aurelia', path: src.installPath || '' };
      const other = await this._genericUninstall(g, src);
      if (other.kind === 'none') other.message = 'Steam n\'est pas installé. Connecte-toi à Steam dans la page « Connexion » pour qu\'Omni désinstalle ce jeu avec Aurelia.';
      return other;
    }
    if (src.detectedBy === 'heroic') return { ok: true, kind: 'heroic' };
    if ((src.omniInstalled && src.launcher !== 'Epic') || (src.launcher === 'Epic' && src.legendaryApp)) return { ok: true, kind: 'omni', path: src.installPath || '' };
    return this._genericUninstall(g, src);
  },

  // Ce que ferait « Désinstaller » (pour écrire la bonne question avant d'agir). Rien n'est modifié.
  async uninstallPlan(gameId, index) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src) return { ok: false, message: 'Jeu introuvable.' };
    if (!src.installed) return { ok: false, message: 'Ce jeu n\'est pas installé.' };
    const plan = Object.assign({}, await this._planFor(g, src));
    delete plan.cmd;
    return plan;
  },

  async _markUninstalled(src) {
    src.installed = false; src.installPath = ''; src.exe = ''; src.args = '';
    delete src.omniInstalled; delete src.nileApp; delete src.installedManual; delete src.detectedBy; delete src.omniSteam; delete src.dlcApps; delete src.os; delete src.adopted;
    await this.persist();
    this.emit('library', { reason: 'uninstall' });
  },

  // Le désinstalleur travaille dans sa propre fenêtre : on regarde de temps en temps si le jeu a disparu.
  _watchRemoval(g, src) {
    const dir = src.installPath;
    const exe = src.exe || '';
    const started = this.clock();
    let ticks = 0;
    const tick = async () => {
      try {
        if (!src.installed || src.installPath !== dir) return;
        ticks++;
        let gone = !(await this.winUninstall.exists(dir)) || (/^[A-Za-z]:[\\/]/.test(exe) && !(await this.winUninstall.exists(exe)));
        if (!gone && ticks % 6 === 0) gone = !desinstall.matchEntry(await this._uninstallEntries(), { installPath: dir, title: g.title });
        if (gone) { await this._markUninstalled(src); return; }
        if (this.clock() - started < WATCH_MAX_MS) arm();
      } catch (e) { this.log('Désinstallation : suivi interrompu (' + (e && e.message ? e.message : e) + ').'); }
    };
    const arm = () => { const t = setTimeout(tick, WATCH_STEP_MS); if (t.unref) t.unref(); };
    arm();
  },

  // kind : « uninstaller », « trash » ou « aurelia », tel que montré à la personne avant qu'elle confirme.
  async _uninstallConfirmed(g, src, kind) {
    // « aurelia » marche aussi sous Linux (1.1.4) : c'est Omni qui efface le jeu, sans programme de Windows.
    if (kind !== 'aurelia' && (this.platform !== 'win32' || !this.winUninstall)) return { ok: false, message: 'La désinstallation n\'est pas disponible ici.' };
    if (this.runningList().some(r => r.id === g.id)) return { ok: false, message: 'Ferme le jeu avant de le désinstaller.' };
    const plan = await this._planFor(g, src);
    if (plan.kind !== kind && !(kind === 'aurelia' && plan.kind === 'steam' && plan.omni)) return { ok: false, message: 'La situation a changé : relance la désinstallation.' };
    if (kind === 'uninstaller') {
      const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePowerShell(desinstall.startScript(plan.cmd))];
      const r = await this.winUninstall.exec('powershell.exe', args, { timeout: 120000 });
      if (r.code !== 0) { this.log('Désinstallation : le désinstalleur ne s\'est pas lancé (code ' + r.code + ').'); return { ok: false, message: 'Le désinstalleur ne s\'est pas lancé (autorisation refusée ?). Rien n\'a été supprimé.' }; }
      this._watchRemoval(g, src);
      return { ok: true, message: 'Le désinstalleur de « ' + g.title + ' » est ouvert : suis ses étapes. La bibliothèque se met à jour toute seule ensuite.' };
    }
    if (kind === 'trash') {
      try { await this.winUninstall.trash(path.win32.normalize(src.installPath)); } catch (e) {
        this.log('Désinstallation : mise à la Corbeille refusée (' + (e && e.message ? e.message : e) + ').');
        return { ok: false, message: 'Windows n\'a pas pu mettre le dossier à la Corbeille (fichier ouvert, droits manquants ou dossier trop gros). Rien n\'a été supprimé.' };
      }
      await this._markUninstalled(src);
      return { ok: true, message: '« ' + g.title + ' » est dans la Corbeille. Vide la Corbeille pour libérer la place.' };
    }
    if (kind === 'aurelia') {
      try { await this.steamdl.aurelia.uninstall(src.externalId); } catch (e) {
        this.log('Désinstallation Steam (Aurelia) échouée (' + src.externalId + ') : ' + (e && e.message ? e.message : e));
        return { ok: false, message: 'La désinstallation de « ' + g.title + ' » a échoué (détails dans journal.txt).' };
      }
      await this._markUninstalled(src);
      return { ok: true, message: '« ' + g.title + ' » est désinstallé.' };
    }
    return { ok: false, message: 'La désinstallation n\'est pas disponible ici.' };
  }
};

module.exports = { methods };
