'use strict';
// 1.1.2 : raccourci sur le Bureau pour lancer un jeu. Le raccourci ouvre Omni Gaming avec « --omni-jeu=… » : Omni lance alors le jeu
// par son launcher habituel (temps de jeu, sauvegardes et retour à Omni à la fin de la partie comme d'habitude).
// Partie pure (noms, arguments, fichier Linux) : se teste sans Windows ni Linux. L'écriture du fichier est faite par main.js.
const { quoteArg } = require('./autostart');

const GAME_FLAG = '--omni-jeu=';
const STORE_FLAG = '--omni-boutique=';
const ID_RE = /^[\w-]{1,64}$/;
const STORE_RE = /^[\w .!'&()+-]{1,40}$/;
const WANT_MAX_MS = 7 * 24 * 3600 * 1000;   // « créer un raccourci à la fin » : oublié après 7 jours sans installation

// Nom de fichier sûr (Windows et Linux) à partir du titre.
function safeName(title) {
  let n = String(title == null ? '' : title).replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+/, '').replace(/[. ]+$/, '').slice(0, 80).trim();
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = n ? n + ' (jeu)' : 'Jeu';
  return n;
}

function launchArgs(gameId, launcher) {
  const id = String(gameId);
  if (!ID_RE.test(id)) throw new Error('Identifiant de jeu invalide.');
  return [GAME_FLAG + id, STORE_FLAG + encodeURIComponent(String(launcher || ''))];
}

// Retrouve la demande dans les arguments d'un lancement ; null s'il n'y en a pas (ou si elle est mal formée).
function parseArgs(argv) {
  const list = Array.isArray(argv) ? argv.map(String) : [];
  // 1.1.3 : lien « omni://launch/<jeu> » (raccourcis, navigateur, autres programmes) : il ne peut que lancer un jeu déjà installé.
  const link = list.map(a => /^omni:\/\/launch\/([\w-]{1,64})\/?$/i.exec(a)).find(Boolean);
  if (link) return { gameId: link[1], launcher: '' };
  const g = list.find(a => a.startsWith(GAME_FLAG));
  if (!g) return null;
  const gameId = g.slice(GAME_FLAG.length);
  if (!ID_RE.test(gameId)) return null;
  let launcher = '';
  const s = list.find(a => a.startsWith(STORE_FLAG));
  if (s) { try { launcher = decodeURIComponent(s.slice(STORE_FLAG.length)); } catch (e) { launcher = ''; } }
  return { gameId, launcher: STORE_RE.test(launcher) ? launcher : '' };
}

const isLaunchArg = a => String(a).startsWith(GAME_FLAG) || String(a).startsWith(STORE_FLAG) || /^omni:/i.test(String(a));

// Ligne d'arguments d'un raccourci Windows (.lnk) : guillemets seulement quand il le faut.
function winQuote(a) {
  const s = String(a);
  if (/["\r\n\0]/.test(s)) throw new Error('Argument de raccourci invalide.');
  return /\s/.test(s) ? '"' + s + '"' : s;
}

// Fichier « .desktop » (KDE, GNOME…). « parts » : programme puis arguments. « icon » : chemin complet de l'image (1.1.4).
function linuxEntry(title, parts, icon) {
  const image = typeof icon === 'string' && icon.startsWith('/') && !/[\r\n\0]/.test(icon) ? icon : 'omni-gaming';
  return ['[Desktop Entry]', 'Type=Application', 'Name=' + safeName(title), 'Comment=Omni Gaming',
    'Exec=' + parts.map(quoteArg).join(' '), 'Icon=' + image, 'Terminal=false', 'Categories=Game;', ''].join('\n');
}

const methods = {
  // Crée le raccourci d'un jeu installé. « index » : la boutique choisie (sinon la première installée).
  async createShortcut(gameId, index, where) {
    const menu = where === 'menu';   // 1.1.3 : menu Démarrer (Windows) ou menu des applications (Linux)
    const g = this.library.games.find(x => x.id === gameId);
    if (!g) return { ok: false, message: 'Jeu introuvable.' };
    const src = g.sources[index] && g.sources[index].installed ? g.sources[index] : g.sources.find(s => s.installed);
    if (!src) return { ok: false, message: 'Ce jeu n\'est pas installé.' };
    if (!this.shortcuts || !this.shortcuts.write) return { ok: false, message: 'Le raccourci n\'est pas disponible ici.' };
    try {
      await this.shortcuts.write(g, src, menu ? 'menu' : 'desktop');
    } catch (e) {
      this.log('Raccourci : ' + (e && e.message ? e.message : e));
      return { ok: false, message: menu ? 'Je n\'ai pas pu créer le raccourci dans le menu (détails dans journal.txt).' : 'Je n\'ai pas pu créer le raccourci sur le Bureau (détails dans journal.txt).' };
    }
    this.log('Raccourci créé ' + (menu ? 'dans le menu' : 'sur le Bureau') + ' pour « ' + g.title + ' » (' + src.launcher + ').');
    return { ok: true, message: menu ? 'Raccourci « ' + g.title + ' » ajouté au menu.' : 'Raccourci « ' + g.title + ' » créé sur le Bureau.' };
  },

  // La personne a coché « Créer un raccourci sur le Bureau » au moment d'installer : il sera créé dès que le jeu sera installé.
  async wantShortcut(gameId, index, want) {
    const g = this.library.games.find(x => x.id === gameId);
    const src = g && g.sources[index];
    if (!src) return { ok: false, message: 'Jeu introuvable.' };
    if (want) src.wantShortcut = this.clock(); else delete src.wantShortcut;
    await this.persist();
    this._armInstallWatch();
    return { ok: true };
  },

  async _flushShortcuts() {
    let changed = false;
    for (const g of this.library.games) for (let i = 0; i < g.sources.length; i++) {
      const src = g.sources[i];
      if (!src.wantShortcut) continue;
      if (!src.installed) {
        if (this.clock() - src.wantShortcut > WANT_MAX_MS) { delete src.wantShortcut; changed = true; }
        continue;
      }
      delete src.wantShortcut;
      changed = true;
      await this.createShortcut(g.id, i);
    }
    if (changed) await this.persist();
  },

  // Lancement demandé par un raccourci du Bureau.
  async launchShortcut(req) {
    const g = req && this.library.games.find(x => x.id === req.gameId);
    if (!g) return { ok: false, message: 'Ce raccourci vise un jeu qui n\'est plus dans ta bibliothèque.' };
    const index = [
      g.sources.findIndex(s => s.installed && s.launcher === req.launcher),
      g.sources.findIndex(s => s.installed)
    ].find(i => i >= 0);
    if (index === undefined) return { ok: false, message: '« ' + g.title + ' » n\'est pas installé.' };
    return this.launch(g.id, index, 'play');
  }
};

module.exports = { safeName, launchArgs, parseArgs, isLaunchArg, winQuote, linuxEntry, methods, GAME_FLAG, STORE_FLAG, WANT_MAX_MS };
