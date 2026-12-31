'use strict';
// « À quoi jouer ? » : un petit questionnaire (5 à 10 questions tirées d'une banque plus large) qui propose 1 à 3 jeux de la bibliothèque
// à celles et ceux qui ont envie de jouer mais n'arrivent pas à se décider. Module pur, chargé par la page et testé par Node.
//
// La banque de questions est une simple liste de données (QUESTIONS) : pour en ajouter une, il suffit d'ajouter un objet à la liste.
// Chaque réponse agit de deux façons :
//   - un FILTRE (« hard ») : le jeu doit convenir (par exemple « déjà installé ») ;
//   - un SCORE : le jeu gagne des points s'il correspond (genre, mode de jeu, mots de sa description, heures jouées, date de sortie…).
// Les questions suivantes sont choisies pour départager au mieux les jeux encore en lice, après 5 questions au moins et 10 au plus.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./filter'), require('./sagas'));
  else root.OmniWhat = factory(root.LudoFilter, root.OmniSagas);
})(typeof self !== 'undefined' ? self : this, function (F, Sagas) {
  const MIN_Q = 5;
  const MAX_Q = 10;
  const SMALL_GB = 6;     // « rapide à télécharger » : moins de 6 Go
  const BIG_GB = 15;      // « gros jeu » : 15 Go ou plus
  const GB = 1024 * 1024 * 1024;

  const fold = F.fold;
  const intersects = (a, b) => a.some(x => b.includes(x));

  // ---------- Les questions ----------
  // option : { id, label, any? (« peu importe »), hard? { installed, size }, g (genres), ng (genres à éviter), w (mots), c (modes de jeu),
  //            hours [min, max], year [min, max], fav, added (jours) }
  const ANY = { id: 'any', label: 'Peu importe', any: true };
  const QUESTIONS = [
    { id: 'install', text: 'Côté installation, tu veux quoi ?', first: true, options: [
      { id: 'installed', label: 'Un jeu déjà installé', why: 'Déjà installé', hard: { installed: true } },
      { id: 'quick', label: 'Un jeu rapide à télécharger', why: 'Léger à télécharger (estimation)', hard: { installed: false, size: 'small' } },
      { id: 'big', label: 'Un gros jeu à installer', why: 'Gros jeu à installer (estimation)', hard: { installed: false, size: 'big' } },
      { id: 'all', label: 'Tout à la fois', any: true }] },

    { id: 'mood', text: 'Qu\'est-ce qui te tente ? (une ou plusieurs envies)', multi: true, second: true, options: [
      { id: 'adventure', label: 'Aventure et exploration', g: ['Aventure', 'Point-and-click'], w: ['adventure', 'aventure', 'exploration', 'explore', 'explorer', 'quête', 'quest'] },
      { id: 'action', label: 'Action et combat', g: ['Action', 'Hack and slash', 'Combat'], w: ['combat', 'fight', 'action', 'bataille', 'battle'] },
      { id: 'think', label: 'Réflexion et stratégie', g: ['Puzzle', 'Stratégie', 'Tour par tour', 'Tactique', 'Cartes et plateau'], w: ['puzzle', 'énigme', 'enigme', 'strategy', 'stratégie', 'tactic', 'réflexion'] },
      { id: 'survival', label: 'Survie et construction', w: ['survie', 'survival', 'craft', 'crafting', 'construire', 'build', 'base building', 'sandbox', 'bâtir'] },
      { id: 'rpg', label: 'Jeu de rôle (RPG)', g: ['RPG'], w: ['rpg', 'role-playing', 'jeu de rôle', 'roleplaying'] },
      { id: 'shoot', label: 'Tir (FPS, TPS…)', g: ['Tir'], w: ['shooter', 'fps', 'tir ', 'first-person shooter', 'third-person shooter'] },
      { id: 'race', label: 'Course et sport', g: ['Course automobile', 'Course', 'Sport'], w: ['racing', 'course', 'football', 'soccer', 'basket'] },
      { id: 'horror', label: 'Horreur et frissons', w: ['horreur', 'horror', 'terreur', 'effrayant', 'angoissant', 'creepy', 'frightening', 'survival horror', 'zombie'] },
      { id: 'chill', label: 'Détente, jeux tranquilles', g: ['Occasionnel'], w: ['relax', 'relaxant', 'détente', 'cosy', 'cozy', 'chill', 'paisible', 'tranquille', 'farming', 'ferme', 'jardin'] },
      { id: 'sim', label: 'Gestion et simulation', g: ['Simulation'], w: ['gestion', 'management', 'city builder', 'tycoon', 'simulation', 'simulator'] },
      ANY] },

    { id: 'time', text: 'Combien de temps as-tu devant toi ?', options: [
      { id: 't30', label: 'Une petite demi-heure', g: ['Arcade', 'Puzzle', 'Occasionnel', 'Course automobile', 'Sport', 'Combat', 'Plateforme'], ng: ['RPG'], w: ['roguelike', 'rogue-lite', 'roguelite', 'arcade', 'partie rapide', 'quick', 'short', 'court', 'session'] },
      { id: 't1', label: 'Environ une heure', g: ['Action', 'Plateforme', 'Puzzle', 'Arcade', 'Course automobile'] },
      { id: 't3', label: 'Deux à trois heures', g: ['Aventure', 'Action', 'Tir', 'Point-and-click', 'Hack and slash'] },
      { id: 'tlong', label: 'Toute la soirée (ou plus)', g: ['RPG', 'Stratégie', 'Simulation', 'Massivement multijoueur'], w: ['open world', 'monde ouvert', 'campagne', 'campaign', 'survie', 'survival', 'épique', 'epic', 'sandbox'] },
      ANY] },

    { id: 'company', text: 'Tu joues avec qui ? (une ou plusieurs réponses)', multi: true, options: [
      { id: 'solo', label: 'Seul(e)', c: ['Solo'], hard: null },
      { id: 'coop', label: 'En coopération avec des amis (en ligne)', c: ['Coop'], w: ['co-op', 'coop', 'coopératif', 'cooperative', 'coopération'] },
      { id: 'local', label: 'À plusieurs sur le même écran', c: ['Écran partagé'], w: ['split-screen', 'écran partagé', 'local co-op', 'couch', 'local multiplayer'] },
      { id: 'versus', label: 'Contre d\'autres joueurs', c: ['Multijoueur'], g: ['Massivement multijoueur'], w: ['multiplayer', 'multijoueur', 'pvp', 'versus', 'compétitif'] },
      ANY] },

    { id: 'energy', text: 'Quelle énergie as-tu ce soir ?', options: [
      { id: 'calm', label: 'Détente totale, je veux me vider la tête', g: ['Occasionnel', 'Simulation'], ng: ['Hack and slash', 'Combat', 'Tir'], w: ['relax', 'relaxant', 'détente', 'cosy', 'cozy', 'chill', 'paisible', 'tranquille', 'casual'] },
      { id: 'medium', label: 'Un peu de défi, sans me prendre la tête', g: ['Aventure', 'Plateforme', 'Puzzle'] },
      { id: 'hard', label: 'Du challenge : je veux transpirer !', g: ['Hack and slash', 'Combat', 'Tir', 'Arcade'], w: ['difficile', 'hardcore', 'challenge', 'défi', 'souls', 'roguelike', 'punishing', 'tough', 'difficult'] },
      ANY] },

    { id: 'fresh', text: 'Un jeu que tu connais déjà, ou du neuf ?', options: [
      { id: 'new', label: 'Un jeu que je n\'ai jamais lancé', hours: [0, 0] },
      { id: 'started', label: 'Un jeu commencé que je n\'ai pas fini', hours: [0.1, 8] },
      { id: 'loved', label: 'Un jeu que j\'aime déjà (je le retrouve avec plaisir)', hours: [8, Infinity] },
      { id: 'added', label: 'Un jeu ajouté récemment à ma bibliothèque', added: 120 },
      ANY] },

    { id: 'lastplay', text: 'Un jeu joué récemment, ou un jeu que tu as laissé de côté ?', options: [
      { id: 'recent', label: 'Un jeu auquel j\'ai joué ces dernières semaines', why: 'Joué récemment', idle: [0, 30] },
      { id: 'dusty', label: 'Un jeu que je n\'ai pas touché depuis longtemps', why: 'Pas touché depuis longtemps', idle: [120, Infinity] },
      { id: 'never', label: 'Un jeu que je n\'ai encore jamais lancé', why: 'Jamais lancé', idle: [Infinity, Infinity] },
      ANY] },

    { id: 'story', text: 'Plutôt une belle histoire ou du gameplay pur ?', options: [
      { id: 'story', label: 'Une belle histoire, une ambiance', g: ['Aventure', 'Visual novel', 'RPG', 'Point-and-click'], w: ['histoire', 'story', 'narrat', 'scénario', 'cinématique', 'narrative', 'story-rich', 'atmosphère', 'atmosphere'] },
      { id: 'gameplay', label: 'Du gameplay avant tout', g: ['Arcade', 'Puzzle', 'Plateforme', 'Course automobile', 'Sport', 'Combat'], ng: ['Visual novel'] },
      ANY] },

    { id: 'look', text: 'Quel style visuel te plaît ce soir ? (une ou plusieurs réponses)', multi: true, options: [
      { id: 'pixel', label: 'Pixel art, rétro', w: ['pixel', 'rétro', 'retro', '8-bit', '16-bit', '8 bits', '16 bits', 'old school', 'oldschool', '2d'], year: [0, 2013] },
      { id: 'drawn', label: 'Dessiné, coloré, mignon', w: ['hand-drawn', 'dessiné', 'dessin', 'coloré', 'colorful', 'cartoon', 'stylisé', 'stylized', 'charming', 'adorable', 'mignon'] },
      { id: 'real', label: 'Réaliste, cinématographique', w: ['réaliste', 'realistic', 'cinematic', 'cinématique', 'photoréaliste', 'photorealistic', 'triple-a', 'aaa'], year: [2016, 3000] },
      ANY] },

    { id: 'think', text: 'Réfléchir ou réagir vite ?', options: [
      { id: 'brain', label: 'Réfléchir, prendre mon temps', g: ['Puzzle', 'Stratégie', 'Tour par tour', 'Tactique', 'Point-and-click', 'Cartes et plateau'], ng: ['Arcade', 'Combat'] },
      { id: 'reflex', label: 'Réagir vite, de l\'action tout de suite', g: ['Action', 'Arcade', 'Tir', 'Combat', 'Plateforme', 'Course automobile', 'Hack and slash'], ng: ['Tour par tour'] },
      ANY] },

    { id: 'world', text: 'Dans quel univers ? (une ou plusieurs réponses)', multi: true, options: [
      { id: 'fantasy', label: 'Fantasy, magie, médiéval', w: ['fantasy', 'magic', 'magie', 'dragon', 'médiéval', 'medieval', 'wizard', 'sorcier', 'sword', 'épée', 'kingdom', 'royaume'] },
      { id: 'scifi', label: 'Science-fiction, espace, futur', w: ['sci-fi', 'science-fiction', 'science fiction', 'space', 'espace', 'futur', 'future', 'cyberpunk', 'robot', 'alien', 'galaxy', 'galaxie'] },
      { id: 'modern', label: 'Monde réaliste ou moderne', w: ['modern', 'moderne', 'ville', 'city', 'crime', 'police', 'guerre', 'war', 'world war', 'real life', 'vie réelle'] },
      { id: 'dark', label: 'Sombre, mystérieux', w: ['sombre', 'dark', 'mystère', 'mystery', 'noir', 'gothic', 'gothique', 'creepy', 'horreur', 'horror', 'monstre', 'monster'] },
      { id: 'fun', label: 'Léger, humoristique', w: ['humour', 'humor', 'funny', 'comédie', 'comedy', 'drôle', 'wacky', 'fun', 'cartoon', 'parody', 'parodie'] },
      ANY] },

    { id: 'open', text: 'Monde ouvert à explorer, ou aventure guidée ?', options: [
      { id: 'open', label: 'Un monde ouvert à explorer', w: ['open world', 'monde ouvert', 'exploration', 'sandbox', 'open-world', 'explore'] },
      { id: 'guided', label: 'Une aventure guidée, qui va droit au but', w: ['linear', 'linéaire', 'campagne', 'campaign', 'cinematic', 'story-driven'], g: ['Point-and-click', 'Visual novel'] },
      ANY] },

    { id: 'build', text: 'Construire, gérer, créer… ça te dit ?', options: [
      { id: 'yes', label: 'Oui, j\'aime bâtir et optimiser', g: ['Simulation', 'Stratégie'], w: ['build', 'construire', 'gestion', 'management', 'city builder', 'craft', 'crafting', 'tycoon', 'colony', 'colonie', 'factory', 'usine'] },
      { id: 'no', label: 'Non, plutôt jouer directement', ng: ['Simulation'] },
      ANY] },

    { id: 'progress', text: 'Besoin de progresser (niveaux, butin) ou de jouer l\'instant ?', options: [
      { id: 'grow', label: 'Progresser : niveaux, butin, améliorations', g: ['RPG', 'Hack and slash'], w: ['loot', 'level', 'niveaux', 'crafting', 'upgrade', 'amélior', 'progression', 'skill tree', 'butin', 'character'] },
      { id: 'instant', label: 'Jouer l\'instant, sans progression à suivre', g: ['Arcade', 'Puzzle', 'Course automobile', 'Sport', 'Combat'] },
      ANY] },

    { id: 'view', text: 'Quelle vue préfères-tu ? (une ou plusieurs réponses)', multi: true, options: [
      { id: 'd2', label: 'En 2D', w: ['2d', 'side-scroller', 'platformer', 'plateforme', 'pixel', 'top-down', 'vue du dessus'], g: ['Plateforme', 'Point-and-click'] },
      { id: 'fps', label: 'À la première personne', w: ['first-person', 'première personne', 'fps'], g: ['Tir'] },
      { id: 'tps', label: 'À la troisième personne', w: ['third-person', 'troisième personne', 'tps'] },
      ANY] },

    { id: 'era', text: 'Plutôt récent ou classique ?', options: [
      { id: 'recent', label: 'Récent (sorti depuis 2020)', year: [2020, 3000] },
      { id: 'mid', label: 'Des années 2010', year: [2010, 2019] },
      { id: 'classic', label: 'Un classique (avant 2010)', year: [0, 2009] },
      ANY] },

    { id: 'pad', text: 'Manette ou clavier-souris ?', options: [
      { id: 'pad', label: 'À la manette', pad: true },
      { id: 'kbm', label: 'Clavier et souris', ng: [] , w: ['clavier', 'keyboard', 'mouse', 'souris', 'point and click', 'point-and-click'] },
      ANY] },

    { id: 'fav', text: 'Un de tes favoris ?', options: [
      { id: 'fav', label: 'Oui, parmi mes favoris', fav: true },
      ANY] }
  ];

  // ---------- Informations sur un jeu ----------
  const textOf = g => fold((g.title || '') + ' ' + (g.description || ''));
  const genresOf = g => (g.genres || []).filter(Boolean);
  const yearOf = g => Sagas.yearOf(g);
  const SMALL_GENRES = ['Indépendant', 'Occasionnel', 'Puzzle', 'Plateforme', 'Point-and-click', 'Arcade', 'Visual novel', 'Cartes et plateau', 'Tour par tour'];
  const BIG_GENRES = ['Action', 'Tir', 'RPG', 'Course automobile', 'Sport', 'Simulation', 'Massivement multijoueur', 'Aventure'];

  // Estimation de la taille d'un jeu à partir de son genre et de son année : 'small', 'big', 'medium' ou 'unknown'.
  function sizeClass(g) {
    const gen = genresOf(g);
    if (!gen.length) return 'unknown';
    const y = yearOf(g);
    if ((y && y < 2010) || (intersects(gen, SMALL_GENRES) && !gen.includes('Massivement multijoueur'))) return 'small';
    if (intersects(gen, BIG_GENRES) && !gen.includes('Indépendant') && !gen.includes('Occasionnel') && y >= 2012) return 'big';
    return 'medium';
  }

  // Le jeu convient-il à ce filtre ? `sizes` (facultatif) : tailles réelles connues, en octets, par identifiant de jeu.
  // Sans elle (cas courant : un jeu non installé n'a pas de taille connue), on estime d'après le genre et l'année.
  function hardOk(g, hard, sizes) {
    if (!hard) return true;
    if (hard.installed === true && !F.isInstalled(g)) return false;
    if (hard.installed === false && F.isInstalled(g)) return false;
    if (hard.size) {
      const real = sizes && sizes[g.id];
      if (real > 0) return hard.size === 'small' ? real <= SMALL_GB * GB : real >= BIG_GB * GB;
      const c = sizeClass(g);
      return hard.size === 'small' ? (c === 'small' || c === 'unknown') : c === 'big';
    }
    return true;
  }

  // Points donnés par une option à un jeu, et raison (libellé) si elle s'applique.
  function optionScore(opt, g, now) {
    if (opt.any) return 0;
    let s = 0;
    const gen = genresOf(g);
    if (opt.g && intersects(gen, opt.g)) s += 3;
    if (opt.ng && opt.ng.length && intersects(gen, opt.ng)) s -= 3;
    if (opt.c && intersects(F.categoriesOf(g) || [], opt.c)) s += 2;
    if (opt.w) {
      const t = textOf(g);
      let n = 0;
      for (const k of opt.w) if (t.includes(fold(k))) n++;
      s += Math.min(n, 2) * 1.5;
    }
    if (opt.hours) {
      const h = F.gameHours(g) || 0;
      if (h >= opt.hours[0] && h <= opt.hours[1]) s += 4;
    }
    if (opt.year) {
      const y = yearOf(g);
      if (y && y >= opt.year[0] && y <= opt.year[1]) s += 2;
    }
    if (opt.idle) {
      const last = F.lastPlayedAt ? F.lastPlayedAt(g) : (g.lastLaunchedAt || '');
      const t = Date.parse(last || '');
      const days = Number.isFinite(t) ? Math.max(0, (now - t) / 86400000) : Infinity;   // jamais lancé : Infinity
      if (days >= opt.idle[0] && days <= opt.idle[1]) s += 4;
    }
    if (opt.fav && g.favorite) s += 4;
    if (opt.pad && F.padSupport && F.padSupport(g)) s += F.padSupport(g) === 'full' ? 4 : 2;
    if (opt.added) {
      const t = Date.parse(g.addedAt || '');
      if (Number.isFinite(t) && now - t <= opt.added * 86400000) s += 3;
    }
    return s;
  }

  // ---------- Les jeux possibles ----------
  // Retire ce qui n'est pas un jeu à jouer (bêta, bande originale, éditeur…) et les doublons du même jeu (on garde celui qui est installé).
  function playable(games) {
    const seen = new Map();
    for (const g of Array.isArray(games) ? games : []) {
      if (!g || !g.title || Sagas.isExtra(g.title)) continue;
      const k = Sagas.sameGameKey(g.title);
      const have = seen.get(k);
      if (!have || (F.isInstalled(g) && !F.isInstalled(have))) seen.set(k, g);
    }
    return Array.from(seen.values());
  }

  const chosen = (q, picks) => q.options.filter(o => picks.includes(o.id));

  // Classe les jeux selon les réponses : [{ game, score, reasons }] du meilleur au moins bon.
  //   answers : [{ q: 'install', picks: ['installed'] }, …]   ·   o.sizes : tailles réelles connues   ·   o.rng : hasard (tests)   ·   o.now : date (tests)
  function rank(games, answers, o) {
    const opt = o || {};
    const rng = typeof opt.rng === 'function' ? opt.rng : Math.random;
    const now = Number.isFinite(opt.now) ? opt.now : Date.now();
    const exclude = new Set(opt.exclude || []);
    const out = [];
    for (const g of playable(games)) {
      if (exclude.has(g.id)) continue;
      let ok = true, score = 0;
      const reasons = [];
      for (const a of answers || []) {
        const q = QUESTIONS.find(x => x.id === a.q);
        if (!q) continue;
        for (const op of chosen(q, a.picks || [])) {
          if (op.hard && !hardOk(g, op.hard, opt.sizes)) { ok = false; break; }
          if (op.hard && op.why) reasons.push(op.why);
          const s = optionScore(op, g, now);
          if (s > 0) { score += s; reasons.push(op.why || op.label); }
          else if (s < 0) score += s;
        }
        if (!ok) break;
      }
      if (!ok) continue;
      // Un tout petit peu de hasard : deux parties successives ne donnent pas toujours exactement la même liste. Les favoris passent un peu devant.
      score += rng() * 0.9 + (g.favorite ? 0.4 : 0);
      out.push({ game: g, score, reasons: Array.from(new Set(reasons)) });
    }
    out.sort((a, b) => b.score - a.score || a.game.title.localeCompare(b.game.title, 'fr'));
    return out;
  }

  // ---------- Choix de la prochaine question ----------
  // Une question est utile si ses options séparent vraiment les jeux encore en lice (ni tous, ni aucun).
  function usefulness(q, pool, now) {
    if (!pool.length) return 0;
    const sample = pool.length > 400 ? pool.filter((_, i) => i % Math.ceil(pool.length / 400) === 0) : pool;
    let info = 0;
    for (const op of q.options) {
      if (op.any) continue;
      let fit = 0;
      for (const g of sample) if (optionScore(op, g, now) > 0 || (op.hard && hardOk(g, op.hard))) fit++;
      const p = fit / sample.length;
      info += p * (1 - p);
    }
    return info;
  }

  // Prochaine question à poser, ou null si on peut s'arrêter. answers : réponses déjà données.
  //   Règles : « install » d'abord (si elle sépare des jeux installés et non installés), puis « mood », puis les plus utiles ;
  //   au moins 5 questions (si la banque le permet), au plus 10 ; on s'arrête dès que trois jeux se détachent nettement (après 5 questions).
  function nextQuestion(games, answers, o) {
    const opt = o || {};
    const asked = (answers || []).map(a => a.q);
    if (asked.length >= (opt.max || MAX_Q)) return null;
    const now = Number.isFinite(opt.now) ? opt.now : Date.now();
    const ranked = rank(games, answers, { rng: () => 0, now, sizes: opt.sizes });
    if (asked.length >= (opt.min || MIN_Q) && ranked.length <= 3) return null;
    if (asked.length >= (opt.min || MIN_Q) && ranked.length > 3 && ranked[2].score - ranked[3].score >= 2.5 && ranked[2].score > 0) return null;
    const pool = ranked.map(r => r.game);
    if (!pool.length) return null;
    const left = QUESTIONS.filter(q => !asked.includes(q.id));
    const scored = left.map(q => ({ q, info: usefulness(q, pool, now) })).filter(x => x.info > 0.02);
    if (!scored.length) return null;
    const first = scored.find(x => x.q.first);
    if (first) return first.q;
    const second = scored.find(x => x.q.second);
    if (second && asked.length <= 1) return second.q;
    // Parmi les questions les plus utiles, un peu de hasard pour ne pas poser toujours les mêmes.
    scored.sort((a, b) => b.info - a.info);
    const top = scored.slice(0, 3);
    const rng = typeof opt.rng === 'function' ? opt.rng : Math.random;
    return top[Math.min(top.length - 1, Math.floor(rng() * top.length))].q;
  }

  // Options choisies d'une question (utile à l'affichage du récapitulatif).
  const optionsFor = (qid, picks) => { const q = QUESTIONS.find(x => x.id === qid); return q ? chosen(q, picks || []) : []; };

  // Les 1 à 3 jeux à proposer. Retourne { picks: [{ game, score, reasons }], relaxed, total }.
  //   - un seul jeu si l'un d'eux domine nettement, sinon jusqu'à trois jeux proches du meilleur ;
  //   - jamais deux jeux de la même saga dans la même proposition ;
  //   - si le filtre d'installation ne laisse aucun jeu (par exemple « gros jeu » alors qu'aucun n'est reconnu comme tel), on le relâche (relaxed: true).
  function suggest(games, answers, o) {
    const opt = o || {};
    let list = rank(games, answers, opt);
    let relaxed = false;
    if (!list.length) {
      const soft = (answers || []).map(a => (a.q === 'install' ? { q: 'install', picks: ['all'] } : a));
      list = rank(games, soft, opt);
      relaxed = list.length > 0;
    }
    const all = Array.isArray(games) ? games : [];
    const picks = [];
    const seen = new Set();
    for (const r of list) {
      const info = Sagas.infoOf(all, r.game);
      const key = info && info.name ? 'saga:' + fold(info.name) : 'jeu:' + r.game.id;
      if (seen.has(key)) continue;
      if (picks.length) {
        const top = picks[0].score;
        if (picks.length >= 1 && top - r.score > Math.max(3, top * 0.4)) break;     // trop loin du meilleur : on ne le propose pas
      }
      seen.add(key);
      picks.push(r);
      if (picks.length >= 3) break;
    }
    // Un seul jeu quand le premier domine nettement.
    if (picks.length > 1 && picks[0].score - picks[1].score >= 5) picks.length = 1;
    return { picks, relaxed, total: list.length };
  }

  return { QUESTIONS, MIN_Q, MAX_Q, SMALL_GB, BIG_GB, sizeClass, hardOk, optionScore, playable, rank, nextQuestion, usefulness, suggest, optionsFor };
});
