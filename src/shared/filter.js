/* Recherche et filtres, utilisés par l'interface (et testés côté Node). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sagas'));
  else root.LudoFilter = factory(root.OmniSagas);
})(typeof self !== 'undefined' ? self : this, function (Sagas) {
  'use strict';

  const HOURS = ['Moins de 10 h', '10 à 50 h', 'Plus de 50 h'];

  function fold(s) {
    return String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  // Le jeu se joue-t-il à la manette ? 'full' (prise en charge totale), 'partial' (partielle, d'après Steam) ou '' (inconnu : rien n'est affirmé).
  function padSupport(g) {
    const cats = (categoriesOf(g) || []).map(fold);
    if (cats.includes('manette')) return 'full';
    if (cats.includes('manette partielle')) return 'partial';
    return '';
  }

  // Saut alphabétique (console) : la lettre d'un titre (A–Z sans accent, « # » pour un chiffre ou un symbole), et la lettre suivante ou précédente
  // dans une liste déjà triée de A à Z. Revenir en arrière d'abord au début de la lettre en cours, comme dans un annuaire.
  function letterOf(title) {
    const c = fold(String(title == null ? '' : title)).replace(/^[^a-z0-9]+/, '').charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : '#';
  }
  function lettersOf(list) {
    const out = [];
    for (const g of list || []) { const l = letterOf(g && g.title); if (out[out.length - 1] !== l && !out.includes(l)) out.push(l); }
    return out;
  }
  function letterIndex(list, letter) {
    for (let i = 0; i < (list || []).length; i++) if (letterOf(list[i].title) === letter) return i;
    return -1;
  }
  // Première lettre présente à partir de « letter » vers la fin (ou, à défaut, la dernière avant) : pour Maj + lettre au clavier.
  function nearestLetter(list, letter) {
    const ls = lettersOf(list);
    if (!ls.length) return '';
    if (ls.includes(letter)) return letter;
    const after = ls.find(l => l !== '#' && l > letter);
    return after || ls[ls.length - 1];
  }
  function stepLetter(list, idx, dir) {
    const ls = lettersOf(list);
    if (!ls.length) return null;
    const cur = letterOf(list[Math.max(0, Math.min(list.length - 1, idx))].title);
    const first = letterIndex(list, cur);
    let letter = cur;
    if (dir < 0 && idx > first) letter = cur;                                 // d'abord le début de la lettre en cours
    else { const p = ls.indexOf(cur); letter = ls[(p + (dir < 0 ? -1 : 1) + ls.length) % ls.length]; }
    return { letter, index: letterIndex(list, letter), letters: ls };
  }

  // Date de sortie en nombre (ms), pour trier : voir sagas.js (le même calcul sert à ranger les jeux d'une saga).
  const releaseKey = Sagas.releaseKey;

  // Studios : « Valve Corporation » et « Valve » sont le même studio ; casse, accents et forme juridique (Inc., LLC, GmbH…) ignorés.
  const LEGAL = /[\s,]+(inc|llc|ltd|limited|gmbh|co|corp|corporation|s\.?a\.?s?|s\.?a|ab|oy|bv|b\.v|pty|plc|sarl|srl|s\.?l|k\.?k)\.?$/i;
  function studioKey(name) {
    let n = String(name == null ? '' : name).trim();
    for (let i = 0; i < 3 && LEGAL.test(n); i++) n = n.replace(LEGAL, '');
    return fold(n).replace(/[^a-z0-9]+/g, ' ').trim();
  }
  // Nom affiché de chaque studio de la bibliothèque : parmi les écritures équivalentes, la plus courte (« Valve » plutôt que « Valve Corporation »).
  function studioNames(games) {
    const disp = new Map();
    for (const g of games || []) for (const x of g.developers || []) {
      const name = String(x || '').trim();
      const k = studioKey(name);
      if (!k) continue;
      const cur = disp.get(k);
      if (cur === undefined || name.length < cur.length || (name.length === cur.length && name.localeCompare(cur, 'fr') < 0)) disp.set(k, name);
    }
    return disp;
  }
  // Studios de la bibliothèque avec leur nombre de jeux (pour la liste à cocher du filtre « Studio ») : seulement ceux qui existent, les plus fournis d'abord.
  function studioFacet(games) {
    const disp = studioNames(games);
    const counts = new Map();
    for (const g of games || []) for (const n of studiosOf(g)) { const k = studioKey(n); counts.set(k, (counts.get(k) || 0) + 1); }
    return Array.from(counts.entries()).map(([k, count]) => ({ value: disp.get(k), count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'fr'));
  }

  // Développeurs du jeu, sans doublon de forme (la première écriture rencontrée sert de nom affiché).
  function studiosOf(g) {
    const seen = new Set();
    const out = [];
    for (const x of g.developers || []) {
      const name = String(x || '').trim();
      const k = studioKey(name);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(name);
    }
    return out;
  }

  function blankFilter() {
    return {
      query: '', launcher: 'Tous', launchers: [], dupOnly: false, familyOnly: false, installedOnly: false, favOnly: false, recentOnly: false, softwareOnly: false,
      genres: [], tags: [], tagMode: 'any', categories: [], userCats: [], statuses: [], hours: [], studios: [], sort: 'played'
    };
  }

  // Heures d'un launcher : la plus grande des heures importées (Steam…) et du temps mesuré par Omni Gaming (jamais la somme).
  function sourceHours(x) {
    return Math.max(Number(x && x.hours) || 0, Number(x && x.localHours) || 0);
  }

  function gameHours(g) {
    // Par launcher : la plus grande des heures importées (Steam…) et du temps mesuré par Omni Gaming (jamais la somme : la même partie serait comptée deux fois).
    return Math.round((g.sources || []).reduce((s, x) => s + sourceHours(x), 0) * 10) / 10;
  }

  function launchersOf(g) {
    return Array.from(new Set((g.sources || []).map(s => s.launcher)));
  }

  // Jeu prêté par la Steam Famille : au moins un launcher de ce jeu est marqué « famille » (détecté ou choisi à la main dans la fiche).
  function isFamily(g) {
    return (g.sources || []).some(s => s.origin === 'family');
  }

  // 1.0 : « Logiciel » : un outil ou un logiciel de création rangé dans la bibliothèque (pas un jeu). Détection automatique d'après les genres de la fiche
  // (Steam : Utilitaires, Conception et illustration, Montage vidéo…, en français comme en anglais) ; le choix fait à la main dans la fiche prime toujours.
  const SOFTWARE_GENRES = new Set([
    'utilities', 'utilitaires', 'design illustration', 'conception et illustration', 'video production', 'production video', 'montage video',
    'audio production', 'production audio', 'animation modeling', 'animation et modelisation', 'photo editing', 'retouche photo',
    'software training', 'formation logicielle', 'formation de logiciel', 'web publishing', 'creation de sites web', 'publication web',
    'game development', 'developpement de jeux', 'accounting', 'comptabilite', 'software', 'logiciel'
  ]);
  function softwareByGenre(g) {
    return (g.genres || []).some(x => SOFTWARE_GENRES.has(fold(x).replace(/&/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()));
  }
  function isSoftware(g) {
    if (g.software === true) return true;
    if (g.software === false) return false;
    return softwareByGenre(g);
  }

  // Une mise à jour attend d'être téléchargée (Steam, d'après les fichiers du client sur ce PC) : seulement pour un jeu installé.
  function updateAvailable(g) {
    return (g.sources || []).some(s => s.installed && s.updateAvailable === true);
  }

  // Le bouton « Mettre à jour » (au survol d'un jeu installé) : il ouvre le launcher du jeu (voir core/library.js, updateCommand).
  // Même liste que le programme : un test vérifie qu'elles restent identiques.
  const UPDATE_LAUNCHERS = ['Steam', 'Epic', 'GOG', 'Amazon', 'EA', 'Ubisoft', 'Battle.net', 'Xbox'];
  function canUpdate(src) {
    return !!src && !!src.installed && UPDATE_LAUNCHERS.indexOf(src.launcher) >= 0 && !(src.launcher === 'Epic' && src.legendaryApp) && !src.omniInstalled;   // 1.0.1 : un jeu installé par Omni Gaming n'a pas de launcher à ouvrir
  }
  // Index de la première source dont on peut ouvrir le launcher pour mettre à jour ; -1 sinon.
  function updateIndex(g) {
    const list = (g && g.sources) || [];
    for (let i = 0; i < list.length; i++) if (canUpdate(list[i])) return i;
    return -1;
  }

  // Date d'ajout dans la bibliothèque du launcher (la plus ancienne des sources qui la connaissent), « AAAA-MM-JJ » ; '' si aucun launcher ne la donne.
  function acquiredOf(g) {
    let best = '';
    for (const s of g.sources || []) { const d = String(s.acquiredAt || ''); if (/^\d{4}-\d{2}-\d{2}/.test(d) && (!best || d < best)) best = d.slice(0, 10); }
    return best;
  }

  // Propriétaire du jeu quand il vient de la Steam Famille : identifiant à 17 chiffres du compte, ou ''.
  function familyOwnerOf(g) {
    const s = (g.sources || []).find(x => x.origin === 'family' && /^\d{17}$/.test(String(x.ownerId || '')));
    return s ? String(s.ownerId) : '';
  }

  function isInstalled(g) {
    return (g.sources || []).some(s => s.installed);
  }

  // Les favoris comptent comme une catégorie « Favoris ».
  function categoriesOf(g) {
    const list = (g.categories || []).slice();
    if (g.favorite && !list.includes('Favoris')) list.push('Favoris');
    return list;
  }

  // Dernière fois jouée : lancement depuis l'application, ou date importée (Steam, Playnite...).
  function lastPlayedAt(g) {
    let best = g.lastLaunchedAt || '';
    for (const s of g.sources || []) for (const d of [s.lastPlayed, s.localLastPlayed]) if (d && String(d) > best) best = d;
    return best || null;
  }

  // « Récents » : jeux déjà lancés ET encore installés (un jeu désinstallé disparaît de la liste, il reste dans la bibliothèque).
  function isRecent(g) {
    return !!lastPlayedAt(g) && isInstalled(g);
  }

  function bucket(h) {
    return h < 10 ? HOURS[0] : (h <= 50 ? HOURS[1] : HOURS[2]);
  }

  function matches(g, f) {
    const launchers = launchersOf(g);
    if (f.launcher !== 'Tous' && !launchers.includes(f.launcher)) return false;
    if (f.launchers && f.launchers.length && !launchers.some(l => f.launchers.includes(l))) return false;   // plusieurs plateformes cochées : le jeu doit être sur l'une d'elles
    if (f.dupOnly && launchers.length < 2) return false;
    if (f.familyOnly && !isFamily(g)) return false;
    if (f.installedOnly && !isInstalled(g)) return false;
    if (f.favOnly && !g.favorite) return false;
    if (f.softwareOnly && !isSoftware(g)) return false;
    if (f.recentOnly && !isRecent(g)) return false;
    if (f.genres.length && !(g.genres || []).some(x => f.genres.includes(x))) return false;
    if (f.studios && f.studios.length) {
      const keys = new Set(f.studios.map(studioKey));
      if (!studiosOf(g).some(x => keys.has(studioKey(x)))) return false;
    }
    if (f.tags.length) {
      const have = g.tags || [];
      const ok = f.tagMode === 'all' ? f.tags.every(x => have.includes(x)) : have.some(x => f.tags.includes(x));
      if (!ok) return false;
    }
    if (f.categories.length && !categoriesOf(g).some(x => f.categories.includes(x))) return false;
    if (f.userCats && f.userCats.length && !(g.userCats || []).some(x => f.userCats.includes(x))) return false;   // « Mes catégories » (voir plus bas)
    if (f.hours.length && !f.hours.includes(bucket(gameHours(g)))) return false;
    if (f.statuses && f.statuses.length && !f.statuses.includes(g.status || '')) return false;   // 1.1.3 : suivi
    const q = fold(f.query).trim();
    if (q) {
      const hay = fold(g.title) + ' ' + launchers.map(fold).join(' ');
      if (!q.split(/\s+/).every(part => hay.includes(part))) return false;
    }
    return true;
  }

  function apply(games, f) {
    const out = games.filter(g => matches(g, f));
    if (f.sort === 'az') out.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    else if (f.sort === 'long') out.sort((a, b) => gameHours(b) - gameHours(a));
    else if (f.sort === 'played') {
      // Les jeux lancés le plus récemment d'abord ; ceux jamais lancés suivent, du plus récemment ajouté au plus ancien.
      // 0.39 : les jeux installés passent toujours avant les jeux désinstallés (un jeu désinstallé tombe à la suite des installés).
      out.sort((a, b) => (isInstalled(b) ? 1 : 0) - (isInstalled(a) ? 1 : 0) || String(lastPlayedAt(b) || '').localeCompare(String(lastPlayedAt(a) || '')) || String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
    }
    else if (f.sort === 'release') {
      // Date de sortie : les plus récents d'abord ; les dates inconnues à la fin.
      out.sort((a, b) => (releaseKey(a) === 0) - (releaseKey(b) === 0) || releaseKey(b) - releaseKey(a) || a.title.localeCompare(b.title, 'fr'));
    } else if (f.sort === 'releaseasc') {
      out.sort((a, b) => (releaseKey(a) === 0) - (releaseKey(b) === 0) || releaseKey(a) - releaseKey(b) || a.title.localeCompare(b.title, 'fr'));
    }
    else out.sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
    // 1.0 : les favoris passent toujours en premier, quel que soit le tri (le tri reste le même à l'intérieur des favoris, puis des autres jeux).
    const favs = [], rest = [];
    for (const g of out) (g.favorite ? favs : rest).push(g);
    return favs.length && rest.length ? favs.concat(rest) : out;
  }

  function activeCount(f) {
    return f.genres.length + f.tags.length + f.categories.length + (f.userCats ? f.userCats.length : 0) + (f.statuses ? f.statuses.length : 0) + f.hours.length + (f.studios ? f.studios.length : 0) +
      (f.dupOnly ? 1 : 0) + (f.familyOnly ? 1 : 0) + (f.installedOnly ? 1 : 0) + (f.favOnly ? 1 : 0) + (f.recentOnly ? 1 : 0) + (f.softwareOnly ? 1 : 0) + (f.launcher !== 'Tous' ? 1 : 0) + (f.launchers ? f.launchers.length : 0);
  }

  // Compte les jeux par valeur (genres, tags...) pour afficher « (12) » à côté des options.
  function facet(games, pick) {
    const counts = new Map();
    for (const g of games) for (const v of pick(g)) counts.set(v, (counts.get(v) || 0) + 1);
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))
      .map(([value, count]) => ({ value, count }));
  }

  // ----- Mes catégories (0.27) : listes de jeux créées par l'utilisateur (« Coop entre amis », « À finir cet été »…) -----
  // Elles sont gardées dans les réglages : [{ id, name, games: [identifiants de jeux] }]. Chaque jeu porte, côté interface, la liste de ses catégories
  // (champ « userCats », recalculé à chaque lecture de la bibliothèque) : filtres, collections et fiche s'appuient dessus.
  const USERCAT_MAX = 60;
  const USERCAT_NAME_MAX = 40;
  const USERCAT_GAMES_MAX = 20000;
  let userCatDefs = [];

  function cleanUserCats(list) {
    const out = [];
    const names = new Set();
    const ids = new Set();
    for (const c of Array.isArray(list) ? list : []) {
      if (!c || typeof c !== 'object') continue;
      const name = String(c.name == null ? '' : c.name).replace(/\s+/g, ' ').trim().slice(0, USERCAT_NAME_MAX);
      const key = fold(name);
      if (!name || names.has(key)) continue;
      let id = String(c.id == null ? '' : c.id);
      if (!/^c[0-9a-z]{1,12}$/.test(id) || ids.has(id)) {
        let n = 1;
        while (ids.has('c' + n)) n++;
        id = 'c' + n;
      }
      const seen = new Set();
      const games = [];
      for (const gid of Array.isArray(c.games) ? c.games : []) {
        const v = String(gid == null ? '' : gid);
        if (!v || v.length > 80 || seen.has(v)) continue;
        seen.add(v);
        games.push(v);
        if (games.length >= USERCAT_GAMES_MAX) break;
      }
      names.add(key); ids.add(id);
      out.push({ id, name, games });
      if (out.length >= USERCAT_MAX) break;
    }
    return out;
  }

  // Les catégories connues de la page (appelé quand les réglages changent) et le champ « userCats » de chaque jeu.
  function setUserCats(list, games) {
    userCatDefs = cleanUserCats(list);
    if (games) annotateUserCats(games);
    return userCatDefs;
  }
  function getUserCats() { return userCatDefs; }
  function annotateUserCats(games) {
    const by = new Map();
    for (const c of userCatDefs) for (const gid of c.games) { if (!by.has(gid)) by.set(gid, []); by.get(gid).push(c.id); }
    for (const g of games || []) g.userCats = by.get(g.id) || [];
    return games;
  }
  const userCatName = (id) => { const c = userCatDefs.find(x => x.id === id); return c ? c.name : ''; };

  // Collections : les jeux rangés automatiquement, de plusieurs façons à la fois (un jeu peut être dans plusieurs collections) :
  // par genre (Action, Aventure, Indépendant, Puzzle…), par mode de jeu (Solo, Multijoueur, Coop…), selon ma bibliothèque (installés, favoris,
  // jamais lancés, temps de jeu…), par launcher, par époque de sortie et par studio. Chaque collection a un identifiant « famille:nom ».
  const NO_GENRE = 'Sans genre';
  const COLLECTION_KINDS = [['perso', 'Mes catégories'], ['saga', 'Sagas'], ['genre', 'Genres'], ['mode', 'Modes de jeu'], ['library', 'Ma bibliothèque'], ['launcher', 'Launchers'], ['era', 'Époques'], ['studio', 'Studios']];
  const MODES = ['Solo', 'Multijoueur', 'Coop', 'Écran partagé', 'MMO', 'Battle Royale', 'Manette', 'VR'];
  const STATUSES = ['En cours', 'À faire', 'Terminé', 'En pause', 'Abandonné'];
  const MONTH_MS = 30 * 24 * 3600 * 1000;
  const STUDIO_MIN = 3;       // un studio a sa collection à partir de 3 jeux
  const STUDIO_MAX = 40;

  const yearOf = (g) => { const m = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(String(g.releaseDate || '')); return m ? Number(m[1]) : 0; };

  function collections(games, now) {
    const list = Array.isArray(games) ? games : [];
    const t = Number.isFinite(now) ? now : Date.now();
    const out = [];
    const add = (kind, name, items, sort) => { if (items.length) out.push({ id: kind + ':' + name, kind, name, count: items.length, games: items, sort: sort == null ? 0 : sort }); };
    // Mes catégories : toujours en premier, même vides (on les remplit ensuite) ; l'ordre est celui où l'utilisateur les a créées.
    for (const uc of userCatDefs) {
      const items = list.filter(g => (g.userCats || []).includes(uc.id));
      out.push({ id: 'perso:' + uc.id, kind: 'perso', name: uc.name, count: items.length, games: items, sort: 0, userCat: uc.id });
    }
    const group = (pick) => {
      const map = new Map();
      for (const g of list) for (const n of pick(g)) { if (!map.has(n)) map.set(n, []); map.get(n).push(g); }
      return map;
    };
    const bySize = (a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0]), 'fr');
    const byName = (a, b) => fold(String(a[0])).localeCompare(fold(String(b[0])), 'fr') || String(a[0]).localeCompare(String(b[0]), 'fr');   // ordre alphabétique (sans tenir compte des accents ni des majuscules)

    // Sagas : les jeux d'une même saga (au moins deux), rangés par date de sortie ; les sagas par ordre alphabétique.
    // Elles viennent de la fiche du jeu, de la liste intégrée ou du titre (voir shared/sagas.js).
    for (const grp of Sagas.index(list).groups) if (grp.collection) add('saga', grp.name, grp.games.slice());

    // Genres (par ordre alphabétique ; « Sans genre » toujours en dernier)
    const genres = group(g => { const n = (g.genres || []).filter(Boolean); return n.length ? n : [NO_GENRE]; });
    Array.from(genres.entries()).sort((a, b) => (a[0] === NO_GENRE) - (b[0] === NO_GENRE) || byName(a, b)).forEach(([n, l]) => add('genre', n, l));

    // Modes de jeu (par ordre alphabétique)
    const cats = group(g => (g.categories || []).filter(c => MODES.includes(c)));
    MODES.slice().sort((a, b) => byName([a], [b])).forEach(n => cats.has(n) && add('mode', n, cats.get(n)));

    // Ma bibliothèque
    const hours = list.map(g => gameHours(g));
    const lp = list.map(g => lastPlayedAt(g));
    const pick = (fn) => list.filter((g, i) => fn(g, i));
    add('library', 'Installés', pick(g => isInstalled(g)));
    add('library', 'À installer', pick(g => !isInstalled(g)));
    add('library', 'Favoris', pick(g => !!g.favorite));
    add('library', 'Joués ce mois-ci', pick((g, i) => lp[i] && t - Date.parse(lp[i]) <= MONTH_MS && t - Date.parse(lp[i]) >= -86400000));
    add('library', 'Jamais lancés', pick((g, i) => !lp[i] && !(hours[i] > 0)));
    add('library', 'Plus de 50 h', pick((g, i) => hours[i] > 50));
    add('library', '10 à 50 h', pick((g, i) => hours[i] >= 10 && hours[i] <= 50));
    add('library', 'Moins de 10 h', pick((g, i) => hours[i] > 0 && hours[i] < 10));
    add('library', 'Dans plusieurs launchers', pick(g => launchersOf(g).length > 1));
    add('library', 'Steam Famille', pick(g => isFamily(g)));
    for (const n of STATUSES) add('library', n, pick(g => (g.categories || []).includes(n)));

    // Launchers
    Array.from(group(g => launchersOf(g).filter(Boolean)).entries()).sort(byName).forEach(([n, l]) => add('launcher', n, l));

    // Époques (année de sortie)
    const year = new Date(t).getFullYear();
    const eras = [['Sortis en ' + year, y => y === year], ['Sortis en ' + (year - 1), y => y === year - 1]];
    for (let d = Math.floor(year / 10) * 10; d >= 1990; d -= 10) eras.push(['Années ' + d, y => y >= d && y < d + 10]);
    eras.push(['Avant 1990', y => y < 1990]);
    for (const [n, fn] of eras) add('era', n, list.filter(g => { const y = yearOf(g); return y > 0 && fn(y); }));

    // Studios (3 jeux ou plus)
    const sdisp = studioNames(list);
    Array.from(group(g => studiosOf(g).map(n => sdisp.get(studioKey(n)))).entries())
      .filter(([, l]) => l.length >= STUDIO_MIN).sort(bySize).slice(0, STUDIO_MAX).sort(byName).forEach(([n, l]) => add('studio', n, l));   // les 40 plus fournis, rangés alphabétiquement

    return out;
  }

  const sagaInfo = (games, g) => Sagas.infoOf(games, g);
  const SAGA_NONE = Sagas.NO_SAGA;

  return { isSoftware, softwareByGenre, setUserCats, getUserCats, annotateUserCats, cleanUserCats, userCatName, USERCAT_MAX, USERCAT_NAME_MAX, sagaInfo, SAGA_NONE, updateAvailable, canUpdate, updateIndex, UPDATE_LAUNCHERS, acquiredOf, familyOwnerOf, padSupport, letterOf, lettersOf, letterIndex, nearestLetter, stepLetter, releaseKey, studioKey, studiosOf, studioNames, studioFacet, sourceHours, isFamily, HOURS, NO_GENRE, COLLECTION_KINDS, collections, fold, blankFilter, gameHours, lastPlayedAt, isRecent, launchersOf, isInstalled, categoriesOf, bucket, matches, apply, activeCount, facet };
});
