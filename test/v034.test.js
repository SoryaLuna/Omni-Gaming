'use strict';
// 0.34 : en-tête de la Bibliothèque fixe, « Tous les filtres » retiré, vue « Panorama » par défaut (taille sur le disque, À propos au-dessus de Activité),
// image adaptative, règle A–Z à gauche, la croix réduit dans la zone de notification. Les parties visibles sont vérifiées par le banc d'essai de
// l'interface (non livré) ; ici, les calculs et les garde-fous sur les sources.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('0.34 : numéro de version, LISEZ-MOI (BOM + fins de ligne Windows) et nouveautés', () => {
  const v = JSON.parse(read('package.json')).version.split('.').map(Number);
  assert.ok(v[0] >= 1 || (v[0] === 0 && v[1] >= 34), 'version ' + v.join('.'));
  const raw = fs.readFileSync(path.join(__dirname, '..', 'LISEZ-MOI.txt'));
  assert.deepStrictEqual(Array.from(raw.slice(0, 3)), [0xef, 0xbb, 0xbf], 'BOM');
  const txt = raw.toString('utf8');
  assert.ok(!/[^\r]\n/.test(txt), 'fins de ligne Windows partout');
  assert.ok(/NOUVEAUTÉS DE LA 0\.34\.0/.test(txt) && /CE QUI N'A PAS PU ÊTRE ESSAYÉ \(0\.34\.0\)/.test(txt));
  assert.ok(txt.indexOf('NOUVEAUTÉS DE LA 0.34.0') < txt.indexOf('NOUVEAUTÉS DE LA 0.33.1'), 'les nouveautés récentes d\'abord');
});

// ---------------------------------------------------------------- en-tête fixe, filtres

test('0.34 : l\'en-tête de la Bibliothèque est fixe (plus de mode « compact » au défilement) et sans espace vide au-dessus', () => {
  const app = read('src/renderer/app.js');
  const css = read('src/renderer/mosaique.css');
  assert.ok(!/classList\.(toggle|add|remove)\('compact'/.test(app), 'plus de bascule « compact »');
  assert.ok(!/\.lib-bar\.compact/.test(css), 'plus de règles « compact »');
  assert.ok(/function barMetrics\(/.test(app) && /function watchBar\(/.test(app) && /ResizeObserver/.test(app), 'hauteur de la barre mesurée et suivie');
  assert.ok(/\.lib-bar\{position:sticky;top:var\(--hdr\)/.test(css));
  assert.ok(/html:not\(\.console\) #main:has\(> #lib-full\)\{padding-top:0/.test(css), 'la barre touche le menu dès le haut de la page (plus de saut)');
  assert.ok(/--hdr:72px/.test(css));
});

test('0.34 : « Tous les filtres » et son volet sont retirés ; « Trié par » est juste avant « Genres » ; rien n\'est perdu', () => {
  const app = strip(read('src/renderer/app.js'));
  for (const gone of ['btn-filters', 'renderFacets', 'facetRow', 'openFacets', 'closeFacets', 'applyFacetsState', 'facetsOpen', 'facets-scrim', "id: 'facets'"]) assert.ok(!app.includes(gone), gone + ' retiré');
  const css = strip(read('src/renderer/styles.css') + read('src/renderer/mosaique.css'));
  assert.ok(!/\.facets|\.facet-|#facets/.test(css), 'styles du volet retirés');
  assert.ok(!/data-fm="sort"\]\{order:99/.test(css), '« Trié par » n\'est plus poussé à droite');
  // tout ce que le volet proposait existe toujours dans la barre : menus Genres / Plateformes / etc. et « Tout effacer »
  assert.ok(/clearAllFilters/.test(app) && /resetFilters/.test(app));
  assert.ok(/'sort'/.test(app) && /'genre'/.test(app));
  const html = read('src/renderer/index.html');
  assert.ok(!/facets/.test(html));
});

// ---------------------------------------------------------------- Panorama

test('0.34 : la vue « Panorama » (identifiant details) est la vue par défaut, une seule fois pour tout le monde', async () => {
  const svc = read('src/core/service.js');
  assert.ok(/viewMode: 'details'/.test(svc.slice(svc.indexOf('const DEFAULT_SETTINGS'), svc.indexOf('const DEFAULT_SETTINGS') + 4000)));
  assert.ok(/viewModeV034 !== true/.test(svc) && /this\.settings\.viewMode = 'details'/.test(svc));
  const app = read('src/renderer/app.js');
  assert.ok(/\['details', 'Panorama', 'split'/.test(app));
  assert.ok(!/'Détails', 'split'/.test(app), 'l\'ancien nom a disparu');

  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const { emptyLibrary } = require('../src/core/library');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni034-'));
  const make = async () => {
    const s = new Service({
      libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
      settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
      fetchImpl: async () => { throw new Error('pas de réseau'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
      emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
    });
    await s.init();
    return s;
  };
  try {
    const first = await make();
    assert.strictEqual(first.settings.viewMode, 'details', 'nouvelle installation');
    await first.saveSettings({ viewMode: 'jaquettes' });   // 0.39 : « liste » n'existe plus (elle devient Panorama), « jaquettes » reste un vrai choix
    assert.strictEqual((await make()).settings.viewMode, 'jaquettes', 'le choix de chacun est gardé ensuite');
    // une installation d'avant la 0.34 (réglage jaquettes, pas de marque) passe une fois en Panorama
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ viewMode: 'jaquettes' }));
    const old = await make();
    assert.strictEqual(old.settings.viewMode, 'details');
    await old.saveSettings({ viewMode: 'jaquettes' });
    assert.strictEqual((await make()).settings.viewMode, 'jaquettes', 'la migration ne rejoue pas');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('0.34 : Panorama — « Taille sur le disque » à la place de « Ajouté le », « À propos » au-dessus de « Activité »', () => {
  const app = strip(read('src/renderer/app.js'));
  assert.ok(/'Taille sur le disque'/.test(app) && /md-s-size/.test(app));
  assert.ok(!/stat\('Ajouté le'/.test(app) && !/md-s-added/.test(app), '« Ajouté le » retiré de la fiche Panorama (la fenêtre de détails classique le garde)');
  assert.ok(/h\('div', \{ class: 'md-cols' \}, activity, details\)/.test(app));
  assert.ok(app.indexOf('hero, actions, about, h(\'div\', { class: \'md-cols\' }') > 0, 'ordre : image, boutons, À propos, puis Activité / Détails');
  assert.ok(/'installSize'/.test(read('src/preload.js')), 'appel autorisé dans le pont');
  assert.ok(/on\('installSize'/.test(read('src/main.js')) && /async installSize\(id\)/.test(read('src/core/service.js')));
  assert.ok(/function fmtDisk\(/.test(app) && /function mdWatchSize\(/.test(app));
});

test('0.34 : taille d\'un dossier — somme des fichiers, liens ignorés, plafond, dossiers trop généraux refusés', async () => {
  const fsz = require('../src/core/foldersize');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni034-size-'));
  try {
    const game = path.join(dir, 'Jeu');
    fs.mkdirSync(path.join(game, 'data', 'deep'), { recursive: true });
    fs.writeFileSync(path.join(game, 'a.bin'), Buffer.alloc(1000));
    fs.writeFileSync(path.join(game, 'data', 'b.bin'), Buffer.alloc(2500));
    fs.writeFileSync(path.join(game, 'data', 'deep', 'c.bin'), Buffer.alloc(500));
    const big = path.join(dir, 'ailleurs.bin');
    fs.writeFileSync(big, Buffer.alloc(100000));
    try { fs.symlinkSync(big, path.join(game, 'lien.bin')); fs.symlinkSync(dir, path.join(game, 'lien-dossier')); } catch (e) { /* liens non permis ici : le test reste valable */ }
    const r = await fsz.folderSize(game);
    assert.deepStrictEqual({ ok: r.ok, bytes: r.bytes, files: r.files, partial: r.partial }, { ok: true, bytes: 4000, files: 3, partial: false }, 'les liens ne sont pas suivis');

    const capped = await fsz.folderSize(game, { maxEntries: 2 });
    assert.ok(capped.ok && capped.partial === true && capped.bytes <= 4000, 'plafond : taille « au moins »');

    assert.strictEqual((await fsz.folderSize(path.join(dir, 'nexistepas'))).ok, false);
    assert.strictEqual((await fsz.folderSize(big)).ok, false, 'un fichier n\'est pas un dossier');
    for (const bad of ['', 'relatif/dossier', path.parse(os.tmpdir()).root]) assert.ok(fsz.refusedPath(bad), 'refusé : ' + JSON.stringify(bad));
    assert.strictEqual(fsz.refusedPath(game), '');

    const two = await fsz.sizeOfDirs([game, path.join(game, 'data'), game]);
    assert.ok(two.ok && two.bytes === 4000 && two.folders === 1, 'un dossier contenu dans un autre n\'est pas compté deux fois');
    assert.deepStrictEqual(fsz.uniqueDirs([game, path.join(game, 'data'), '']), [path.resolve(game)]);
    assert.strictEqual((await fsz.sizeOfDirs([])).ok, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('0.34 : Service.installSize — dossiers des sources installées seulement, résultat gardé', async () => {
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const { emptyLibrary } = require('../src/core/library');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni034-svc-'));
  try {
    const game = path.join(dir, 'Jeux', 'Celeste');
    fs.mkdirSync(game, { recursive: true });
    fs.writeFileSync(path.join(game, 'x.bin'), Buffer.alloc(1234));
    const svc = new Service({
      libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
      settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
      fetchImpl: async () => { throw new Error('pas de réseau'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
      emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
    });
    await svc.init();
    svc.library.games.push(
      { id: 'a', title: 'A', sources: [{ launcher: 'Steam', installed: true, installPath: game }] },
      { id: 'b', title: 'B', sources: [{ launcher: 'Epic', installed: false, installPath: game }] },
      { id: 'c', title: 'C', sources: [{ launcher: 'GOG', installed: true }] }
    );
    const a = await svc.installSize('a');
    assert.deepStrictEqual({ ok: a.ok, bytes: a.bytes, partial: a.partial }, { ok: true, bytes: 1234, partial: false });
    assert.strictEqual((await svc.installSize('a')).bytes, 1234, 'redemandé : réponse gardée');
    assert.strictEqual((await svc.installSize('b')).none, true, 'non installé : rien à mesurer');
    assert.strictEqual((await svc.installSize('c')).none, true, 'pas de dossier connu');
    assert.strictEqual((await svc.installSize('zz')).ok, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- image adaptative

test('0.34 : mise à l\'échelle adaptative de la grande image (BDROP.fit)', () => {
  const B = require('../src/shared/backdrop.js');
  const mode = (iw, ih, W, H) => B.fit(iw, ih, W, H).mode;
  assert.strictEqual(mode(1920, 620, 2128, 813), 'cover', 'bandeau Steam dans un cadre large : il remplit');
  assert.strictEqual(mode(1920, 1080, 2128, 813), 'fit', 'capture 16:9 dans un cadre très large : montrée en entier, sur fond flou');
  assert.strictEqual(mode(2560, 1440, 2128, 813), 'fit');
  assert.strictEqual(mode(1920, 1080, 1280, 720), 'cover', 'cadre 16:9 : plein cadre');
  assert.strictEqual(mode(600, 900, 2128, 813), 'none', 'une pochette en hauteur n\'est jamais agrandie');
  assert.strictEqual(mode(460, 215, 2128, 813), 'none', 'une vignette trop petite n\'est pas agrandie à l\'excès');
  assert.strictEqual(mode(0, 0, 100, 100), 'none');
  assert.strictEqual(mode(1920, 1080, 0, 0), 'none');
  // jamais d'agrandissement au-delà de ×2 en mode « entier »
  for (const [iw, ih, W, H] of [[1280, 720, 2128, 813], [1000, 560, 2400, 1000], [1920, 620, 3840, 1500]]) {
    const r = B.fit(iw, ih, W, H);
    if (r.mode === 'fit') assert.ok(r.scale <= B.MAX_UP + 1e-9, 'agrandissement ≤ ×2 : ' + JSON.stringify(r));
  }
  // une image qui remplit le cadre vaut plus qu'une image montrée en entier
  assert.ok(B.fit(1920, 620, 2128, 813).score > B.fit(1920, 1080, 2128, 813).score);
  // le mode console garde ses règles (assess / plan) inchangées
  assert.strictEqual(B.assess(1920, 620, 2560, 1440).kind, 'hero');
  assert.strictEqual(B.assess(600, 900, 2560, 1440).kind, 'none');
});

test('0.34 : l\'image adaptative est branchée (copie floue derrière l\'image montrée en entier), sans toucher au mode console', () => {
  const app = read('src/renderer/app.js');
  const css = read('src/renderer/mosaique.css');
  assert.ok(/BDROP\.fit\(/.test(app) && /md-hero-blur/.test(app) && /box\.dataset\.fit/.test(app));
  assert.ok(/\.md-hero-blur\{[^}]*filter:blur\(/.test(css) && /\.md-hero\[data-fit="1"\] \.md-hero-img\{object-fit:contain/.test(css));
  assert.ok(!/BDROP\.fit|md-hero/.test(read('src/renderer/console.js')), 'le mode console n\'utilise pas la nouvelle méthode');
});

// ---------------------------------------------------------------- règle A–Z

test('0.34 : la règle A–Z est à gauche, dans tous les modes d\'affichage', () => {
  const css = read('src/renderer/mosaique.css');
  const rule = /\n\.az-ruler\{[^}]*\}/.exec(css);
  assert.ok(rule, 'règle .az-ruler');
  assert.ok(/left:max\(4px,calc\(var\(--padx\) - 32px\)\)/.test(rule[0]) && !/right:/.test(rule[0]), 'à gauche, dans la marge de la page');
  assert.ok(/width:22px/.test(rule[0]) && /--pad:40px/.test(css), 'tient dans la marge de 40 px');
  assert.ok(!/\.az-ruler/.test(read('src/renderer/console.css')) && !/az-ruler/.test(read('src/renderer/console.js')));
});

// ---------------------------------------------------------------- zone de notification

function fakeParts(over) {
  const calls = [];
  const win = {
    visible: true, minimized: false, destroyed: false,
    isDestroyed() { return this.destroyed; }, isVisible() { return this.visible; }, isMinimized() { return this.minimized; },
    show() { this.visible = true; calls.push('show'); }, hide() { this.visible = false; calls.push('hide'); },
    restore() { this.minimized = false; calls.push('restore'); }, focus() { calls.push('focus'); }
  };
  let trays = 0;
  class Tray {
    constructor(img) { trays++; this.img = img; this.handlers = {}; this.destroyed = false; if (over && over.trayThrows) throw new Error('pas d\'icône'); this.last = this; Tray.last = this; }
    setToolTip(t) { this.tip = t; }
    setContextMenu(m) { this.menu = m; }
    on(n, f) { this.handlers[n] = f; }
    destroy() { this.destroyed = true; calls.push('tray-destroy'); }
    isDestroyed() { return this.destroyed; }
    displayBalloon(o) { calls.push('balloon:' + o.title); }
  }
  const settings = Object.assign({ closeToTray: true }, over && over.settings);
  const saved = [];
  const state = { mode: 'bureau' };
  const d = {
    app: { quit() { calls.push('quit'); } },
    Tray,
    Menu: { buildFromTemplate: t => t },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
    Notification: class { static isSupported() { return false; } },
    iconPath: 'icon.png', log: () => {}, platform: (over && over.platform) || 'win32',
    getWin: () => win, getSettings: () => settings, getUiMode: () => state.mode,
    saveSettings: async p => { saved.push(p); Object.assign(settings, p); return { ok: true }; }
  };
  return { d, win, calls, settings, saved, state, Tray, trays: () => trays };
}
const closeEvent = () => ({ prevented: false, preventDefault() { this.prevented = true; } });

test('0.34 : la croix réduit dans la zone de notification (icône, menu, bulle une seule fois), puis l\'icône rouvre la fenêtre', async () => {
  const { createTrayMode } = require('../src/tray');
  const p = fakeParts();
  const t = createTrayMode(p.d);
  const e = closeEvent();
  assert.strictEqual(t.onWindowClose(e), true);
  assert.strictEqual(e.prevented, true, 'la fermeture est empêchée');
  assert.strictEqual(p.win.visible, false, 'la fenêtre est cachée');
  assert.ok(p.calls.includes('balloon:Omni Gaming reste actif'), 'bulle d\'explication');
  assert.deepStrictEqual(p.saved, [{ trayHintShown: true }], 'la bulle ne reviendra pas');
  assert.strictEqual(p.Tray.last.tip, 'Omni Gaming');
  assert.deepStrictEqual(p.Tray.last.menu.filter(m => m.label).map(m => m.label), ['Ouvrir Omni Gaming', 'Quitter Omni Gaming']);

  // deuxième fermeture : réduit encore, sans nouvelle bulle ni nouvelle icône
  t.showMainWindow();
  assert.strictEqual(p.win.visible, true);
  const e2 = closeEvent();
  assert.strictEqual(t.onWindowClose(e2), true);
  assert.strictEqual(p.calls.filter(c => c.startsWith('balloon')).length, 1, 'une seule bulle');
  assert.strictEqual(p.trays(), 1, 'une seule icône');

  // un clic sur l'icône rouvre ; « Ouvrir » aussi ; « Quitter » quitte vraiment
  p.Tray.last.handlers.click();
  assert.strictEqual(p.win.visible, true);
  p.win.visible = false; p.win.minimized = true;
  p.Tray.last.menu.find(m => m.label === 'Ouvrir Omni Gaming').click();
  assert.ok(p.win.visible && !p.win.minimized);
  p.Tray.last.menu.find(m => m.label === 'Quitter Omni Gaming').click();
  assert.ok(p.calls.includes('quit'));
});

test('0.34 : la croix ferme vraiment quand il le faut (réglage coupé, mode console, Linux, icône impossible, application qui quitte)', () => {
  const { createTrayMode } = require('../src/tray');
  const closes = (p, t) => { const e = closeEvent(); const r = t.onWindowClose(e); return r === false && e.prevented === false && p.win.visible === true; };
  let p = fakeParts({ settings: { closeToTray: false } });
  assert.ok(closes(p, createTrayMode(p.d)), 'réglage coupé');
  p = fakeParts(); p.state.mode = 'console';
  assert.ok(closes(p, createTrayMode(p.d)), 'mode console : se ferme comme avant');
  p = fakeParts({ platform: 'linux' });
  assert.ok(closes(p, createTrayMode(p.d)), 'Linux : l\'icône peut ne pas exister');
  p = fakeParts({ trayThrows: true });
  assert.ok(closes(p, createTrayMode(p.d)), 'icône impossible : jamais de fenêtre cachée sans moyen de la rouvrir');
  p = fakeParts(); let t = createTrayMode(p.d); t.markQuitting();
  assert.ok(closes(p, t), 'Quitter / mise à jour / arrêt de Windows');
  p = fakeParts(); p.win.destroyed = true;
  assert.strictEqual(createTrayMode(p.d).onWindowClose(closeEvent()), false);
  // réglage jamais écrit : le défaut est « oui »
  p = fakeParts(); delete p.settings.closeToTray;
  assert.strictEqual(createTrayMode(p.d).onWindowClose(closeEvent()), true);
});

test('0.34 : réglage coupé = icône retirée ; la bulle n\'est pas rejouée si elle a déjà été vue', () => {
  const { createTrayMode } = require('../src/tray');
  const p = fakeParts({ settings: { trayHintShown: true } });
  const t = createTrayMode(p.d);
  t.onWindowClose(closeEvent());
  assert.ok(!p.calls.some(c => c.startsWith('balloon')) && p.saved.length === 0, 'bulle déjà vue');
  t.showMainWindow();
  t.onSettingsSaved({ autoStartOs: true });
  assert.ok(t.hasIcon(), 'autre réglage : l\'icône reste');
  t.onSettingsSaved({ closeToTray: false });
  assert.ok(!t.hasIcon() && p.calls.includes('tray-destroy'), 'plus d\'icône quand la fonction est coupée');
});

test('0.34 : la zone de notification est branchée dans main.js, le réglage dans service / Options / sauvegarde, Discord reste actif en arrière-plan', () => {
  const main = read('src/main.js');
  assert.ok(/require\('\.\/tray'\)/.test(main) && /createTrayMode\(/.test(main));
  assert.ok(/win\.on\('close', e => \{ trayMode\.onWindowClose\(e\); \}\)/.test(main));
  assert.ok(/win\.on\('session-end', \(\) => trayMode\.markQuitting\(\)\)/.test(main), 'arrêt de Windows : rien n\'est retenu');
  assert.ok(/app\.on\('before-quit', \(event\) => \{\s*trayMode\.markQuitting\(\)/.test(main), 'Quitter : la croix ne retient plus la fenêtre');
  assert.ok(/trayMode\.destroyTray\(\)/.test(main) && /app\.on\('second-instance', \(_event, argv\) => \{[\s\S]{0,300}?trayMode\.showMainWindow\(\)/.test(main));   // 1.1.2 : un raccourci de jeu passe avant, sans montrer la fenêtre
  assert.ok(/trayMode\.onSettingsSaved\(p\)/.test(main));
  const svc = read('src/core/service.js');
  assert.ok(/closeToTray: true/.test(svc) && /typeof p\.closeToTray === 'boolean'/.test(svc) && /typeof p\.trayHintShown === 'boolean'/.test(svc));
  assert.ok(/'closeToTray'/.test(read('src/core/backup.js')), 'le réglage suit la sauvegarde des réglages');
  const app = read('src/renderer/app.js');
  assert.ok(/switchRow\('s-closetray'/.test(app) && /closeToTray: e\.target\.checked/.test(app));
  assert.ok(/prefsWeb\.backgroundThrottling = false/.test(read('src/shop-view.js')), 'la page Discord n\'est pas endormie quand Omni est réduit');
  // le mode console garde sa façon de quitter
  assert.ok(/on\('quitApp', \(\) => \{ setTimeout\(\(\) => app\.quit\(\), 50\)/.test(main));
});
