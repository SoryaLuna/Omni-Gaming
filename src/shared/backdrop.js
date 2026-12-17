'use strict';
// Fond d'écran du mode console, façon PS5 : quelle image prendre, et comment la cadrer.
// Module pur (aucune dépendance au navigateur) : chargé par la page et testé par Node. Le dessin (canevas) reste dans console.js.
//
// Règles (0.29) :
//  - le fond est TOUJOURS net et en plein écran (« cover »), jamais posé dans un cadre à droite, jamais flouté ni étiré :
//    1. la grande image du jeu (library_hero Steam, grande image Epic…) ; 2. sinon une capture d'écran officielle 16:9 (fiche Steam) ;
//    3. sinon, pour une extension / un DLC, le fond du jeu de base s'il est dans la bibliothèque ; 4. sinon un fond sombre dégradé aux
//    couleurs d'accent du thème (dessiné par la page, pas ici) ;
//  - une affiche en hauteur ou une petite vignette n'est JAMAIS agrandie pour servir de fond : une image n'est utilisable que si l'agrandir à la
//    taille de l'écran la grossit d'au plus ×2 (au-delà, les pixels se voient).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniBackdrop = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps/';
  const WIDE_RATIO = 1.2;     // largeur / hauteur à partir de laquelle une image est « large »
  const HERO_MIN = 0.62;      // une image large sert de grande image si elle couvre au moins 62 % de la largeur à taille réelle (agrandie ≤ ×1,6)
  const MAX_UP = 2;           // une image agrandie de plus de ×2 pour remplir l'écran n'est plus assez nette : elle ne sert pas de fond
  const MAX_TRIES = 8;        // images essayées au plus pour un jeu

  const num = (v, d) => (Number.isFinite(v) ? v : d);

  // Combien faut-il agrandir cette image pour qu'elle remplisse tout l'écran (1 = taille réelle) ?
  const coverScale = (iw, ih, W, H) => Math.max(W / iw, H / ih);

  // Que vaut cette image comme fond d'écran ? kind : hero (grande image large) | thumb (image large un peu petite, agrandie ≤ ×2) | none (inutilisable :
  // image en hauteur, petite vignette, ou trop agrandie).
  function assess(iw, ih, W, H) {
    if (!(iw > 0 && ih > 0 && W > 0 && H > 0)) return { kind: 'none', score: 0, up: 0 };
    const up = coverScale(iw, ih, W, H);
    if (iw / ih < WIDE_RATIO) return { kind: 'none', score: 0, up };
    if (iw >= HERO_MIN * W) return { kind: 'hero', score: Math.round(1000 + Math.min(iw / W, 1.5) * 100), up };   // un bandeau (1920×620) n'a pas à remplir toute la hauteur
    if (up > MAX_UP) return { kind: 'none', score: 0, up };
    return { kind: 'thumb', score: Math.round(40 + 500 * Math.min(1, 1.6 / up)), up };
  }

  // « Mise à l'échelle adaptative » (0.34, grande image de la vue Panorama du bureau ; le mode console garde assess / plan ci-dessus).
  // Une image doit s'adapter à n'importe quelle taille de cadre sans se déformer ni se pixelliser :
  //  - « cover » : l'image remplit tout le cadre, recadrée, à condition de ne perdre qu'au plus 28 % d'elle-même (bandeau 1920×620 dans un cadre large) ;
  //  - « fit »   : sinon (capture 16:9 dans un cadre très large…), l'image est montrée EN ENTIER, centrée, sur une copie floue d'elle-même qui remplit les bords ;
  //                elle n'est agrandie que de ×2 au plus et doit couvrir au moins 45 % de la largeur du cadre ;
  //  - « none »  : image en hauteur (pochette, affiche), vignette trop petite : on ne s'en sert pas.
  // W et H sont les dimensions du cadre en pixels réels de l'écran. Note : plus haute = meilleure (cover bien cadrée > cover recadrée > fit).
  const FIT_VISIBLE_MIN = 0.72;
  const FIT_WIDTH_MIN = 0.45;
  function fit(iw, ih, W, H) {
    const none = { mode: 'none', score: 0, up: 0, visible: 0, hero: false };
    if (!(iw > 0 && ih > 0 && W > 0 && H > 0)) return none;
    const up = coverScale(iw, ih, W, H);
    if (iw / ih < WIDE_RATIO) return Object.assign({}, none, { up });
    const ri = iw / ih, rb = W / H;
    const visible = Math.min(ri / rb, rb / ri);   // part de l'image qui reste visible quand elle remplit le cadre
    const hero = iw >= HERO_MIN * W;
    if (visible >= FIT_VISIBLE_MIN && (up <= MAX_UP || hero)) return { mode: 'cover', score: Math.round(1000 + visible * 100), up, visible, hero };
    const sFit = Math.min(W / iw, H / ih);
    if (sFit <= MAX_UP && iw * sFit >= FIT_WIDTH_MIN * W) return { mode: 'fit', score: Math.round(500 + 100 * Math.min(1, iw * sFit / W)), up, visible, hero, scale: sFit };
    return { mode: 'none', score: 0, up, visible, hero };
  }

  // Où dessiner l'image dans un canevas W × H, et quels bords fondre (en pixels). mode : cover | banner | none.
  function plan(iw, ih, W, H, kind) {
    const none = { mode: 'none', dx: 0, dy: 0, dw: 0, dh: 0, fade: { l: 0, r: 0, t: 0, b: 0 } };
    if (!(iw > 0 && ih > 0 && W > 0 && H > 0)) return none;
    if (kind === 'hero') {
      const k = W / iw;
      if (ih * k >= H * 0.9) {
        // image presque aussi haute que l'écran (capture 16:9) : elle remplit tout ; le recadrage éventuel est centré, un peu vers le haut
        // (têtes et logos), et seulement sur les bords de l'écran
        const s = Math.max(k, H / ih);
        const dw = iw * s, dh = ih * s;
        return { mode: 'cover', dx: (W - dw) * 0.5, dy: (H - dh) * 0.2, dw, dh, fade: { l: 0, r: 0, t: 0, b: 0 } };
      }
      // bandeau (library_hero 1920×620…) : pleine largeur, en haut, fondu vers le bas
      const dw = iw * k, dh = ih * k;
      return { mode: 'banner', dx: 0, dy: 0, dw, dh, fade: { l: 0, r: 0, t: 0, b: dh * 0.4 } };
    }
    if (kind === 'thumb') {
      // image large un peu petite : elle remplit tout l'écran (agrandie ≤ ×2), centrée, cadrée vers le haut, sans bord vide
      const s = coverScale(iw, ih, W, H);
      const dw = iw * s, dh = ih * s;
      return { mode: 'cover', dx: (W - dw) * 0.5, dy: (H - dh) * 0.3, dw, dh, fade: { l: 0, r: 0, t: 0, b: 0 } };
    }
    return none;
  }

  // Les images à essayer pour un jeu, la plus intéressante d'abord : sa grande image, ses captures d'écran officielles, puis (extension / DLC)
  // celles du jeu de base. ids : numéros Steam du jeu (sa fiche Steam, ou celle trouvée par son titre). parent : { game, ids } du jeu de base, ou null.
  // Pas de pochette ni d'affiche : une image en hauteur ou une vignette n'est jamais agrandie en fond d'écran.
  function candidates(game, steamIds, parent) {
    const out = [];
    const add = (u) => { if (typeof u === 'string' && /^https:\/\//i.test(u) && !out.includes(u)) out.push(u); };
    const from = (g, steamIdList) => {
      const meta = (g && g.meta) || {};
      const ids = [];
      for (const id of steamIdList || []) { const s = String(id == null ? '' : id); if (/^\d+$/.test(s) && !ids.includes(s)) ids.push(s); }
      for (const id of ids) add(STEAM_CDN + id + '/library_hero.jpg');
      add(meta.hero);
      for (const u of (Array.isArray(meta.shots) ? meta.shots : []).slice(0, 3)) add(u);
    };
    from(game, steamIds);
    if (parent && parent.game) from(parent.game, parent.ids);
    return out.slice(0, MAX_TRIES);
  }

  // Titre « à plat » pour comparer deux titres : minuscules, sans accents ni signes (™, ®, :, -…), espaces simples.
  const plainTitle = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // Ce qui, après le titre d'un jeu, annonce une extension ou un contenu additionnel.
  const ADDON_WORDS = /\b(expansions?|dlc|season pass|add ?ons?|packs?|bundle|upgrade|soundtrack|artbook|costumes?|episodes?|chapters?|extension|supporter|booster|content|part \d+|vol(?:ume)? \d+)\b/;

  // Le jeu de base d'une extension / d'un DLC présent dans la bibliothèque, ou null. D'abord par le numéro Steam du jeu de base (game.meta.parentSteamId,
  // lu sur la fiche Steam), puis par le titre : « Forza Horizon 6 Expansion 1 » → « Forza Horizon 6 » (le titre commence par celui d'un autre jeu,
  // suivi d'un mot d'extension). idsOf(game) donne les numéros Steam d'un jeu.
  function parentOf(game, games, idsOf) {
    if (!game || !Array.isArray(games)) return null;
    const same = (x) => x === game || (x && game.id != null && x.id === game.id);
    const pid = game.meta && game.meta.parentSteamId ? String(game.meta.parentSteamId) : '';
    if (pid && typeof idsOf === 'function') {
      const hit = games.find(x => x && !same(x) && idsOf(x).includes(pid));
      if (hit) return hit;
    }
    const t = plainTitle(game.title);
    let best = null, bestLen = 0;
    for (const x of games) {
      if (!x || same(x)) continue;
      const p = plainTitle(x.title);
      if (p.length < 4 || p.length <= bestLen || p.length >= t.length) continue;
      if (!t.startsWith(p + ' ')) continue;
      const rest = t.slice(p.length + 1);
      // « Hades II Season Pass » n'est pas une extension de « Hades » : un numéro ou un chiffre romain juste après le titre annonce une suite, pas un contenu additionnel
      if (/^(\d+|[ivx]+)( |$)/.test(rest) || !ADDON_WORDS.test(rest)) continue;
      best = x; bestLen = p.length;
    }
    return best;
  }

  // Numéros Steam utiles pour un jeu : sa fiche Steam (source Steam), ou celle retrouvée par son titre (jeux Epic, GOG…).
  function steamIdsOf(game) {
    const ids = [];
    const add = (v) => { const s = String(v == null ? '' : v); if (/^\d+$/.test(s) && !ids.includes(s)) ids.push(s); };
    for (const src of (game && Array.isArray(game.sources)) ? game.sources : []) if (src && src.launcher === 'Steam') add(src.externalId);
    if (game && game.meta) add(game.meta.matchedSteamId);
    return ids;
  }

  // Jeu de base d'une extension / d'un DLC avec ses numéros Steam : { game, ids } ou null (la vue « Détails » de la bibliothèque s'en sert,
  // comme le mode console).
  function parentInfo(game, games) {
    const p = parentOf(game, games, steamIdsOf);
    return p ? { game: p, ids: steamIdsOf(p) } : null;
  }

  // Suit les images essayées une à une et dit quand arrêter : dès qu'une grande image est là ou que la limite est atteinte ; sinon on continue et
  // on garde la meilleure (la note la plus haute ; à égalité, la première).
  function chooser() {
    let best = null, tried = 0;
    return {
      add(item, a) {
        tried++;
        if (a && a.kind !== 'none' && (!best || a.score > best.a.score)) best = { item, a };
        if (best && best.a.kind === 'hero') return true;
        return tried >= MAX_TRIES;
      },
      best() { return best; },
      tried() { return tried; }
    };
  }

  // Jeux voisins à préparer à l'avance, les plus proches d'abord, du côté où l'on avance en premier : dir > 0 vers la droite, < 0 vers la gauche.
  function neighbourOrder(len, idx, dir, reach) {
    const n = Math.max(1, num(reach, 3));
    const first = dir < 0 ? -1 : 1;
    const ahead = [], behind = [];
    for (let d = 1; d <= n; d++) { ahead.push(idx + first * d); behind.push(idx - first * d); }
    // le suivant dans le sens de la marche, puis le précédent (un demi-tour est fréquent), puis la suite dans le sens de la marche, puis l'autre côté
    const order = [ahead[0], behind[0]].concat(ahead.slice(1), behind.slice(1));
    return order.filter(i => i >= 0 && i < len && i !== idx);
  }

  // Dégradés de lisibilité (couleurs en alpha, de 0 à 1) : sombre à gauche sous le titre, sombre en bas sous la ligne de jeux, léger en haut
  // sous la barre. L'image reste nette au centre et à droite.
  const SHADE = {
    left: [[0, 0.92], [0.3, 0.76], [0.55, 0.34], [0.8, 0.08], [1, 0]],
    bottom: [[0, 0.97], [0.2, 0.82], [0.35, 0.38], [0.5, 0]],   // 1.0 : le voile sombre du bas monte moins haut (il montait jusqu'à 62 % de la hauteur, maintenant 50 %)
    top: [[0, 0.5], [0.14, 0]]
  };

  return { STEAM_CDN, WIDE_RATIO, HERO_MIN, MAX_UP, MAX_TRIES, FIT_VISIBLE_MIN, FIT_WIDTH_MIN, coverScale, assess, fit, plan, candidates, parentOf, steamIdsOf, parentInfo, plainTitle, chooser, neighbourOrder, SHADE };
});
