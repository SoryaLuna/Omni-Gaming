'use strict';
// Fond d'écran du mode console (style PS5) : choix de l'image et cadrage (shared/backdrop.js), grande image Epic, captures Steam, réglage de flou.
// 0.27.0 : le fond est TOUJOURS plein écran, jamais posé en cadre.
// 0.29.0 : le fond est toujours net : grande image, puis capture d'écran 16:9, puis fond du jeu de base (DLC), puis dégradé aux couleurs du thème ;
//          une affiche en hauteur ou une petite vignette n'est JAMAIS agrandie en fond, plus aucun adoucissement automatique.
const test = require('node:test');
const assert = require('node:assert');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const BD = require('../src/shared/backdrop');
const steam = require('../src/core/steam');
const epic = require('../src/core/epic');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const SIZES = [[1920, 1080], [1280, 720], [1920, 823], [1280, 800], [1920, 1200], [1280, 548], [2560, 1080]];   // 16:9, 21:9, 16:10, très large…

// ---------- Que vaut chaque image ? ----------

test('library_hero Steam (1920×620) et capture 16:9 : grandes images ; petite image large : seulement si agrandie ≤ ×2 ; affiche, vignette : inutilisables', () => {
  assert.strictEqual(BD.assess(1920, 620, 1920, 1080).kind, 'hero');
  assert.strictEqual(BD.assess(1920, 1080, 1920, 1080).kind, 'hero', 'capture d\'écran');
  assert.strictEqual(BD.assess(2560, 1440, 1920, 1080).kind, 'hero', 'grande image Epic');
  assert.strictEqual(BD.assess(460, 215, 1920, 1080).kind, 'none', 'en-tête Steam : trop petit, agrandi il serait pixelisé');
  assert.strictEqual(BD.assess(700, 394, 1280, 720).kind, 'thumb', 'image GOG agrandie ×1,8 : encore acceptable');
  assert.strictEqual(BD.assess(639, 359, 1280, 720).kind, 'none', '… mais pas au-delà de ×2');
  assert.strictEqual(BD.assess(1200, 1800, 1920, 1080).kind, 'none', 'affiche en hauteur : jamais un fond');
  assert.strictEqual(BD.assess(600, 900, 1920, 1080).kind, 'none');
  assert.strictEqual(BD.assess(1024, 1024, 1920, 1080).kind, 'none', 'image carrée : jamais en plein écran');
  assert.strictEqual(BD.assess(0, 0, 1920, 1080).kind, 'none');
  // la même image peut être « grande » pour une petite fenêtre
  assert.strictEqual(BD.assess(1000, 563, 1920, 1080).kind, 'thumb');
  assert.strictEqual(BD.assess(1000, 563, 1280, 720).kind, 'hero');
  // un bandeau 1920×620 reste une grande image même dans une fenêtre très haute (il ne remplit pas toute la hauteur)
  assert.strictEqual(BD.assess(1920, 620, 1920, 1920).kind, 'hero');
});

test('notes : une grande image passe devant une image large un peu petite ; l\'inutilisable vaut 0', () => {
  const hero = BD.assess(1920, 620, 1920, 1080), thumb = BD.assess(1000, 563, 1920, 1080), poster = BD.assess(600, 900, 1920, 1080);
  assert.ok(hero.score > thumb.score && thumb.score > 0 && poster.score === 0, [hero, thumb, poster].map(x => x.score).join(' > '));
});

// ---------- Cadrage ----------

test('bandeau Steam : pleine largeur, collé en haut, fondu vers le bas, jamais agrandi', () => {
  for (const [W, H] of SIZES) {
    const p = BD.plan(1920, 620, W, H, 'hero');
    assert.ok(p.mode === 'banner' || p.mode === 'cover', W + 'x' + H + ' ' + p.mode);
    assert.ok(p.dx <= 0.5 && p.dx + p.dw >= W - 0.5, 'couvre toute la largeur : ' + W + 'x' + H);
    if (p.mode === 'banner') {
      assert.strictEqual(p.dy, 0, 'en haut');
      assert.ok(p.dh < H, 'ne remplit pas tout : le bas est un dégradé');
      assert.ok(p.fade.b > 0 && p.fade.l === 0 && p.fade.r === 0, 'seul le bas est fondu');
      assert.ok(Math.abs(p.dw / 1920 - W / 1920) < 1e-9, 'taille = largeur de l\'écran, sans zoom supplémentaire');
    }
  }
});

test('capture 16:9 : remplit tout l\'écran, sans trou', () => {
  for (const [W, H] of SIZES) {
    const p = BD.plan(1920, 1080, W, H, 'hero');
    assert.strictEqual(p.mode, 'cover', W + 'x' + H);
    assert.ok(p.dx <= 0.5 && p.dy <= 0.5 && p.dx + p.dw >= W - 0.5 && p.dy + p.dh >= H - 0.5, 'aucun bord vide : ' + W + 'x' + H + ' ' + JSON.stringify(p));
    // recadrage centré à l'horizontale ; à la verticale, on garde plutôt le haut (têtes, logos) que le bas
    assert.ok(Math.abs(p.dx - (W - p.dw) / 2) < 1e-6, 'centré à l\'horizontale');
    if (p.dh > H + 1) assert.ok(-p.dy < (p.dh - H) / 2 + 1e-6, 'la part rognée en haut est inférieure à celle du bas');
  }
});

test('image large un peu petite : agrandie ≤ ×2 en plein écran, sans bord vide, cadrée vers le haut, JAMAIS adoucie (ni flou, ni sur-zoom)', () => {
  for (const [W, H] of SIZES) {
    for (const [iw, ih] of [[1000, 563], [1600, 900], [1280, 720], [1400, 700]]) {
      const a = BD.assess(iw, ih, W, H);
      if (a.kind === 'none') continue;
      const p = BD.plan(iw, ih, W, H, a.kind);
      const tag = iw + 'x' + ih + ' dans ' + W + 'x' + H;
      assert.ok(a.kind === 'thumb' || a.kind === 'hero', tag);
      if (a.kind === 'thumb') {
        assert.strictEqual(p.mode, 'cover', 'plein écran : ' + tag);
        assert.ok(p.dx <= 0.5 && p.dy <= 0.5 && p.dx + p.dw >= W - 0.5 && p.dy + p.dh >= H - 0.5, 'aucun bord vide : ' + tag + ' ' + JSON.stringify(p));
        assert.ok(Math.abs(p.dx - (W - p.dw) / 2) < 1e-6, 'centrée à l\'horizontale : ' + tag);
        assert.ok(Math.abs(p.dw / iw - p.dh / ih) < 1e-9, 'jamais déformée : ' + tag);
        assert.ok(p.dw / iw <= BD.MAX_UP + 1e-9, 'agrandie d\'au plus ×' + BD.MAX_UP + ' : ' + tag);
        if (p.dh > H + 1) assert.ok(-p.dy < (p.dh - H) / 2 + 1e-6, 'on garde plutôt le haut : ' + tag);
      }
      assert.strictEqual(p.soften, undefined, 'plus aucun adoucissement dans le plan : ' + tag);
    }
  }
  // une affiche, une vignette ou une image carrée n'ont pas de cadre : jamais dessinées
  for (const kind of ['poster', 'none']) assert.strictEqual(BD.plan(600, 900, 1920, 1080, kind).mode, 'none');
});

test('image absente ou nulle : aucun cadre', () => {
  assert.strictEqual(BD.plan(0, 10, 1920, 1080, 'hero').mode, 'none');
  assert.strictEqual(BD.plan(100, 100, 1920, 1080, 'none').mode, 'none');
});

test('dégradés de lisibilité : forts à gauche (sous le titre) et en bas (sous la ligne de jeux), nuls à droite et au centre haut', () => {
  const at = (list, x) => { for (let i = 1; i < list.length; i++) if (x <= list[i][0]) { const [x0, a0] = list[i - 1], [x1, a1] = list[i]; return a0 + (a1 - a0) * (x - x0) / (x1 - x0); } return list[list.length - 1][1]; };
  assert.ok(at(BD.SHADE.left, 0) >= 0.9 && at(BD.SHADE.left, 0.3) >= 0.7, 'sous le titre');
  assert.ok(at(BD.SHADE.left, 0.9) <= 0.1 && at(BD.SHADE.left, 1) === 0, 'l\'artwork reste net à droite');
  assert.ok(at(BD.SHADE.bottom, 0) >= 0.95 && at(BD.SHADE.bottom, 0.2) >= 0.8, 'sous la ligne de jeux');
  assert.strictEqual(at(BD.SHADE.bottom, 0.7), 0, 'rien dans le haut de l\'écran');
  for (const k of ['left', 'bottom', 'top']) for (const [x, a] of BD.SHADE[k]) assert.ok(x >= 0 && x <= 1 && a >= 0 && a <= 1);
});

// ---------- Quelles images essayer, dans quel ordre ----------

test('Steam : library_hero d\'abord, puis les captures ; ni pochette, ni en-tête, ni affiche (jamais agrandis en fond)', () => {
  const g = { cover: 'https://cdn.akamai.steamstatic.com/steam/apps/10/library_600x900.jpg', coverFallback: 'https://cdn.akamai.steamstatic.com/steam/apps/10/header.jpg',
    meta: { header: 'https://cdn.akamai.steamstatic.com/steam/apps/10/header.jpg', shots: ['https://shared.steamstatic.com/a.jpg', 'https://shared.steamstatic.com/b.jpg'] } };
  assert.deepStrictEqual(BD.candidates(g, ['10']), [BD.STEAM_CDN + '10/library_hero.jpg', 'https://shared.steamstatic.com/a.jpg', 'https://shared.steamstatic.com/b.jpg']);
  assert.deepStrictEqual(BD.candidates({ cover: 'https://x.com/tall.jpg', meta: {} }, []), [], 'une affiche seule : rien à essayer (dégradé du thème)');
});

test('jeu Epic ou GOG relié à une fiche Steam par son titre : sa library_hero Steam est utilisée ; grande image Epic aussi', () => {
  const g = { cover: 'https://cdn1.epicgames.com/t.jpg?h=480', coverFallback: 'https://cdn1.epicgames.com/t.jpg', meta: { hero: 'https://cdn1.epicgames.com/wide.jpg' } };
  assert.deepStrictEqual(BD.candidates(g, ['292030']), [BD.STEAM_CDN + '292030/library_hero.jpg', 'https://cdn1.epicgames.com/wide.jpg']);
});

test('0.29 : extension / DLC sans image à lui : après les siennes, la library_hero, la grande image et les captures du jeu de base', () => {
  const dlc = { meta: { shots: ['https://shared.steamstatic.com/dlc.jpg'] } };
  const base = { meta: { hero: 'https://cdn1.epicgames.com/base-wide.jpg', shots: ['https://shared.steamstatic.com/b1.jpg'] } };
  assert.deepStrictEqual(BD.candidates(dlc, ['2'], { game: base, ids: ['1'] }), [
    BD.STEAM_CDN + '2/library_hero.jpg', 'https://shared.steamstatic.com/dlc.jpg',
    BD.STEAM_CDN + '1/library_hero.jpg', 'https://cdn1.epicgames.com/base-wide.jpg', 'https://shared.steamstatic.com/b1.jpg'
  ]);
  assert.deepStrictEqual(BD.candidates({ meta: {} }, [], { game: null, ids: [] }), []);
});

test('adresses : https seulement, doublons et numéros non numériques écartés, liste bornée', () => {
  const g = { cover: 'http://exemple.com/a.jpg', coverFallback: 'https://x.com/a.jpg', meta: { header: 'https://x.com/a.jpg', hero: 'javascript:alert(1)', shots: 'pas une liste' } };
  assert.deepStrictEqual(BD.candidates(g, ['abc', '', null, '5', '5']), [BD.STEAM_CDN + '5/library_hero.jpg']);
  assert.deepStrictEqual(BD.candidates(null, []), []);
  const many = BD.candidates({ meta: { shots: ['https://a/1', 'https://a/2', 'https://a/3', 'https://a/4'] } }, ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.ok(many.length <= BD.MAX_TRIES, 'jamais plus de ' + BD.MAX_TRIES + ' essais : ' + many.length);
});

// ---------- Jeu de base d'une extension ----------

test('0.29 : « Forza Horizon 6 Expansion 1 » retrouve « Forza Horizon 6 » ; deux vrais jeux de la même série ne se confondent pas', () => {
  const games = [
    { id: 'a', title: 'Forza Horizon 6' }, { id: 'b', title: 'Forza Horizon 6 Expansion 1' }, { id: 'c', title: 'Forza Horizon 5' },
    { id: 'd', title: 'Dark Souls' }, { id: 'e', title: 'Dark Souls III' }, { id: 'f', title: 'Dark Souls III - The Ringed City DLC' },
    { id: 'g', title: 'Mass Effect™ Legendary Edition' }, { id: 'h', title: 'Hades' }, { id: 'i', title: 'Hades II Season Pass' }
  ];
  const by = id => games.find(x => x.id === id);
  const pid = id => { const p = BD.parentOf(by(id), games, () => []); return p ? p.id : null; };
  assert.strictEqual(pid('b'), 'a', 'extension → jeu de base');
  assert.strictEqual(pid('a'), null);
  assert.strictEqual(pid('e'), null, 'Dark Souls III est un vrai jeu, pas une extension de Dark Souls');
  assert.strictEqual(pid('f'), 'e', 'le jeu de base le plus proche (titre le plus long) l\'emporte');
  assert.strictEqual(pid('i'), null, 'pas de « Hades II » dans la bibliothèque : « Hades » n\'est pas son jeu de base');
  assert.strictEqual(BD.parentOf(null, games, () => []), null);
  assert.strictEqual(BD.parentOf(by('b'), null, () => []), null);
  assert.strictEqual(BD.plainTitle('Mass Effect™ Legendary Edition'), 'mass effect legendary edition');
});

test('0.29 : le numéro Steam du jeu de base (lu sur la fiche) passe avant la comparaison des titres', () => {
  const games = [{ id: 'x', title: 'Un tout autre nom', sources: [{ id: '777' }] }, { id: 'y', title: 'Titre de l\'extension', meta: { parentSteamId: '777' } }];
  const idsOf = g => (g.sources || []).map(s => s.id);
  assert.strictEqual(BD.parentOf(games[1], games, idsOf).id, 'x');
  assert.strictEqual(BD.parentOf(games[0], games, idsOf), null);
});

// ---------- Quand s'arrêter, quoi garder ----------

test('on s\'arrête dès qu\'une grande image est trouvée (une seule requête pour la plupart des jeux Steam)', () => {
  const ch = BD.chooser();
  assert.strictEqual(ch.add('hero', BD.assess(1920, 620, 1920, 1080)), true);
  assert.strictEqual(ch.best().item, 'hero');
  assert.strictEqual(ch.tried(), 1);
});

test('une image inutilisable (affiche, vignette, introuvable) n\'est jamais gardée ; une image large un peu petite n\'arrête pas la recherche d\'une vraie grande image', () => {
  const ch = BD.chooser();
  assert.strictEqual(ch.add('hero-introuvable', { kind: 'none', score: 0 }), false);
  assert.strictEqual(ch.add('affiche', BD.assess(1200, 1800, 1920, 1080)), false);
  assert.strictEqual(ch.add('en-tete', BD.assess(460, 215, 1920, 1080)), false);
  assert.strictEqual(ch.best(), null, 'rien d\'utilisable jusque-là');
  assert.strictEqual(ch.add('petite', BD.assess(1000, 563, 1920, 1080)), false, 'il reste peut-être une vraie grande image');
  assert.strictEqual(ch.add('capture', BD.assess(1920, 1080, 1920, 1080)), true);
  assert.strictEqual(ch.best().item, 'capture', 'la grande image l\'emporte');
});

test('rien d\'utilisable : aucun choix (le dégradé aux couleurs du thème sert de fond) ; la recherche est bornée', () => {
  const ch = BD.chooser();
  let stop = false;
  for (let i = 0; i < BD.MAX_TRIES + 3 && !stop; i++) stop = ch.add('x' + i, { kind: 'none', score: 0 });
  assert.strictEqual(stop, true);
  assert.strictEqual(ch.best(), null);
  assert.ok(ch.tried() <= BD.MAX_TRIES);
});

// ---------- Préchargement des voisins ----------

test('voisins à préparer : le suivant dans le sens de la marche, le précédent, puis la suite ; jamais hors de la liste', () => {
  assert.deepStrictEqual(BD.neighbourOrder(85, 10, 1, 3), [11, 9, 12, 13, 8, 7]);
  assert.deepStrictEqual(BD.neighbourOrder(85, 10, -1, 3), [9, 11, 8, 7, 12, 13]);
  assert.deepStrictEqual(BD.neighbourOrder(85, 0, 1, 3), [1, 2, 3]);
  assert.deepStrictEqual(BD.neighbourOrder(85, 84, 1, 3), [83, 82, 81]);
  assert.deepStrictEqual(BD.neighbourOrder(1, 0, 1, 3), []);
  assert.deepStrictEqual(BD.neighbourOrder(3, 1, 1, 3), [2, 0]);
  const all = BD.neighbourOrder(85, 40, 1, 3);
  assert.strictEqual(new Set(all).size, all.length, 'pas de doublon');
});

// ---------- Données : grande image Epic, captures Steam, réglage de flou ----------

test('Epic : la grande image large est gardée à côté de l\'affiche en hauteur', () => {
  const keyImages = [
    { type: 'DieselGameBoxTall', url: 'https://cdn1.epicgames.com/offer/x/tall.jpg' },
    { type: 'OfferImageWide', url: 'https://cdn1.epicgames.com/offer/x/wide.jpg' },
    { type: 'DieselGameBox', url: 'http://pas-https.example.com/w.jpg' }
  ];
  const imgs = epic.parseOwned(JSON.stringify([{ app_name: 'X', app_title: 'X', metadata: { id: 'i', namespace: 'n', title: 'X', keyImages } }]));
  assert.strictEqual(imgs[0].hero, 'https://cdn1.epicgames.com/offer/x/wide.jpg');
  assert.strictEqual(imgs[0].coverFallback, 'https://cdn1.epicgames.com/offer/x/tall.jpg', 'l\'affiche reste la pochette');
  const onlyTall = epic.parseOwned(JSON.stringify([{ app_name: 'Y', app_title: 'Y', metadata: { id: 'i', namespace: 'n', title: 'Y', keyImages: [keyImages[0]] } }]));
  assert.strictEqual(onlyTall[0].hero, '');
  const none = epic.parseOwned(JSON.stringify([{ app_name: 'Z', app_title: 'Z', metadata: { id: 'i', namespace: 'n', title: 'Z', keyImages: [] } }]));
  assert.deepStrictEqual([none[0].cover, none[0].hero], ['', '']);
});

test('Steam : captures d\'écran de la fiche boutique (3 au plus, https Steam seulement, sans paramètres)', async () => {
  const shots = [
    { path_full: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/ss_1.1920x1080.jpg?t=1699' },
    { path_full: 'http://shared.fastly.steamstatic.com/a.jpg' },
    { path_full: 'https://evil.example.com/b.jpg' },
    { path_full: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/ss_2.1920x1080.jpg' },
    { path_full: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/ss_1.1920x1080.jpg' },
    { path_full: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/ss_3.1920x1080.jpg' },
    { path_full: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/ss_4.1920x1080.jpg' }
  ];
  const body = { 220: { success: true, data: { genres: [], short_description: '', developers: [], publishers: [], screenshots: shots, header_image: 'https://shared.fastly.steamstatic.com/x/220/header.jpg' } } };
  const r = await steam.fetchStoreDetails('220', { fetchImpl: async () => ({ ok: true, status: 200, json: async () => body }) });
  assert.deepStrictEqual(r.data.screenshots, [
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/ss_1.1920x1080.jpg',
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/ss_2.1920x1080.jpg',
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/220/ss_3.1920x1080.jpg'
  ]);
  const none = await steam.fetchStoreDetails('220', { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ 220: { success: true, data: { genres: [] } } }) }) });
  assert.deepStrictEqual(none.data.screenshots, []);
});

async function makeService(fetchImpl, settings) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-bd-'));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => settings || {}),
    fetchImpl, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0,
    epic: {
      toolReady: async () => true, manifestsPath: '', readInstalled: async () => ({ found: false, games: [], warnings: [] }),
      legendary: {
        status: async () => ({ loggedIn: true, account: 'J' }), installed: async () => [],
        listOwned: async () => epic.parseOwned(JSON.stringify([{ app_name: 'Sugar', app_title: 'Sugar', metadata: { id: 'i', namespace: 'n', title: 'Sugar', keyImages: [
          { type: 'DieselGameBoxTall', url: 'https://cdn1.epicgames.com/offer/s/tall.jpg' }, { type: 'OfferImageWide', url: 'https://cdn1.epicgames.com/offer/s/wide.jpg' }] } }]))
      }
    }
  });
  await svc.init();
  return svc;
}

test('fiche Steam d\'un jeu : en-tête et captures gardés dans meta (fond d\'écran du mode console)', async () => {
  const j = data => ({ ok: true, status: 200, json: async () => data });
  const fetchImpl = async url => {
    if (/storesearch/.test(url)) return j({ total: 1, items: [{ type: 'app', id: 292030, name: 'The Witcher® 3: Wild Hunt' }] });
    if (/appdetails/.test(url)) return j({ 292030: { success: true, data: { genres: [{ description: 'RPG' }], short_description: 'x', developers: [], publishers: [], release_date: { date: '2015' },
      header_image: 'https://cdn.akamai.steamstatic.com/steam/apps/292030/header.jpg', screenshots: [{ path_full: 'https://shared.fastly.steamstatic.com/s/1.1920x1080.jpg' }] } } });
    return { ok: false, status: 404 };
  };
  const svc = await makeService(fetchImpl);
  const w = lib.upsert(svc.library, { title: 'The Witcher 3: Wild Hunt', launcher: 'GOG', externalId: '1207664643', installed: true }, '2026-12-01T10:00:00.000Z').game;
  const r = await svc.enrichSteam();
  assert.strictEqual(r.ok, true, r.message);
  assert.strictEqual(w.meta.header, 'https://cdn.akamai.steamstatic.com/steam/apps/292030/header.jpg');
  assert.deepStrictEqual(w.meta.shots, ['https://shared.fastly.steamstatic.com/s/1.1920x1080.jpg']);
  assert.strictEqual(w.meta.matchedSteamId, '292030', 'le numéro Steam trouvé par titre sert aussi pour la library_hero');
  assert.strictEqual(BD.candidates(w, [w.meta.matchedSteamId])[0], BD.STEAM_CDN + '292030/library_hero.jpg');
});

test('synchronisation Epic : la grande image est enregistrée dans meta.hero', async () => {
  const svc = await makeService(async () => ({ ok: false, status: 404 }));
  const r = await svc._syncEpic();
  assert.ok(r.ok, JSON.stringify(r));
  const g = svc.library.games.find(x => x.title === 'Sugar');
  assert.ok(g, 'le jeu Epic est dans la bibliothèque');
  assert.strictEqual(g.meta.hero, 'https://cdn1.epicgames.com/offer/s/wide.jpg');
  assert.ok(/tall\.jpg/.test(g.coverFallback), 'la pochette reste l\'affiche en hauteur');
  assert.strictEqual(BD.candidates(g, [])[0], 'https://cdn1.epicgames.com/offer/s/wide.jpg');
});

test('réglage « Flou d\'arrière-plan » : désactivé par défaut, enregistré, jamais autre chose qu\'un booléen, exporté avec les réglages', async () => {
  const svc = await makeService(async () => ({ ok: false, status: 404 }));
  assert.strictEqual(svc.settings.consoleBgBlur, false, 'net par défaut');
  await svc.saveSettings({ consoleBgBlur: true });
  assert.strictEqual(svc.settings.consoleBgBlur, true);
  await svc.saveSettings({ consoleBgBlur: 'oui' });
  assert.strictEqual(svc.settings.consoleBgBlur, true, 'une valeur qui n\'est pas un booléen est ignorée');
  await svc.saveSettings({ consoleBgBlur: false });
  assert.strictEqual(svc.settings.consoleBgBlur, false);
  const backup = require('../src/core/backup');
  assert.ok(backup.SETTINGS_EXPORTED.includes('consoleBgBlur'));
  const old = await makeService(async () => ({ ok: false, status: 404 }), { consoleBgBlur: 'x' });
  assert.strictEqual(old.settings.consoleBgBlur, false, 'un fichier de réglages abîmé retombe sur « net »');
});

test('0.33 : numéros Steam d\'un jeu et jeu de base d\'une extension (vue « Détails » de la bibliothèque, comme le mode console)', () => {
  const steam = { id: 'a', title: 'Forza Horizon 6', sources: [{ launcher: 'Steam', externalId: '2483190' }, { launcher: 'Epic', externalId: 'abc' }] };
  assert.deepStrictEqual(BD.steamIdsOf(steam), ['2483190']);
  const epic = { id: 'b', title: 'Sugar', sources: [{ launcher: 'Epic', externalId: 'ep1' }], meta: { matchedSteamId: '99' } };
  assert.deepStrictEqual(BD.steamIdsOf(epic), ['99'], 'la fiche Steam trouvée par le titre compte aussi');
  assert.deepStrictEqual(BD.steamIdsOf({ sources: [{ launcher: 'Steam', externalId: 'pas-un-numero' }], meta: { matchedSteamId: 'x1' } }), []);
  assert.deepStrictEqual(BD.steamIdsOf({ sources: [{ launcher: 'Steam', externalId: '7' }], meta: { matchedSteamId: '7' } }), ['7'], 'sans doublon');
  assert.deepStrictEqual(BD.steamIdsOf(null), []);
  const dlc = { id: 'c', title: 'Forza Horizon 6 Expansion 1', sources: [{ launcher: 'Steam', externalId: '555' }] };
  const p = BD.parentInfo(dlc, [steam, dlc, epic]);
  assert.ok(p && p.game === steam && JSON.stringify(p.ids) === '["2483190"]');
  assert.strictEqual(BD.parentInfo(steam, [steam, dlc, epic]), null);
});
