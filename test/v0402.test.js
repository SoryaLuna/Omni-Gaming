'use strict';
// 0.40.2 : Options du mode console (coque : liste / réglages / aide), 4 thèmes réservés à la console, pastilles de thème,
// touches A / E selon la disposition du clavier, boutons de manette dessinés, page Connexion du bureau, « Éléments refusés ».
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const pkg = JSON.parse(read('package.json'));
const PAL = require('../src/shared/palette');
const G = require('../src/shared/glyphs');
const K = require('../src/shared/kbdlayout');
const { validConsoleTheme, CONSOLE_THEME_IDS, DEFAULT_SETTINGS } = require('../src/core/service');
const NOTES = require('../src/core/nouveautes');
const fsp = require('fs/promises');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

// ---------- version et documents ----------

test('0.40.x version : package.json, « Nouveautés », notes de version, LISEZ-MOI et guide Linux au même numéro', () => {
  assert.match(pkg.version, /^(0\.40|[1-9]\d*\.\d+)\.\d+$/);   // 1.0 : la version a avancé, les notes de la 0.40.2 restent dans LISEZ-MOI
  const V = pkg.version, Vre = V.replace(/\./g, '\\.');
  const list = NOTES.NOTES || NOTES.notes || NOTES;
  const first = Array.isArray(list) ? list[0] : null;
  assert.ok(first && first.version === V && first.items.length >= 4, 'première entrée = la version du programme');
  assert.match(read('docs/notes-de-version.md'), new RegExp('^## Omni ' + Vre + '\\r?\\n'));
  const lisez = fs.readFileSync(path.join(ROOT, 'LISEZ-MOI.txt'), 'utf8');
  assert.ok(lisez.includes('OMNI – version ' + V) && lisez.includes('NOUVEAUTÉS DE LA ' + V) && lisez.includes('NOUVEAUTÉS DE LA 0.40.2'));
  const guide = read('linux/GUIDE-LINUX-NIXOS.txt');
  assert.ok(guide.startsWith('OMNI ' + V) && guide.includes(require('./linux-pause').appimageDuGuide(V)) && guide.includes('NOUVEAUTÉS DE LA ' + V));
});

test('0.40.2 documents : LISEZ-MOI garde son double BOM et ses fins de ligne CRLF ; le guide Linux reste en LF', () => {
  const d = fs.readFileSync(path.join(ROOT, 'LISEZ-MOI.txt'));
  assert.strictEqual(d.slice(0, 6).toString('hex'), 'efbbbfefbbbf');
  const crlf = (d.toString('utf8').match(/\r\n/g) || []).length, lf = (d.toString('utf8').match(/\n/g) || []).length;
  assert.strictEqual(crlf, lf, 'aucun retour à la ligne sans CR');
  assert.ok(!read('linux/GUIDE-LINUX-NIXOS.txt').includes('\r'));
  assert.ok(!/Q pour le menu/.test(d.toString('utf8')), 'l\'ancienne phrase « Q pour le menu, E pour l\'onglet suivant » est remplacée');
});

// ---------- thèmes réservés à la console ----------

test('0.40.2 thèmes console : quatre thèmes, qui passent le calcul de contraste sans aucune correction', () => {
  assert.deepStrictEqual(PAL.CONSOLE_THEMES.map(t => t.id), ['ps5-sombre', 'ps5-clair', 'xbox-sombre', 'xbox-clair']);
  assert.deepStrictEqual(PAL.CONSOLE_THEMES.map(t => t.label), ['Sombre Cinéma', 'Clair Cinéma', 'Sombre Mosaïque', 'Clair Mosaïque']);
  for (const t of PAL.CONSOLE_THEMES) {
    const d = PAL.derive(t);
    assert.strictEqual(d.fixes.length, 0, t.id + ' : aucune couleur n\'a dû être corrigée');
    assert.ok(d.ratios.text >= 12 && d.ratios.accentText >= 4.5 && d.ratios.onAccent >= 4.5 && d.ratios.focus >= 4.5, t.id + ' ' + JSON.stringify(d.ratios));
  }
  assert.strictEqual(PAL.derive(PAL.CONSOLE_THEMES[0]).base, 't-sombre');
  assert.strictEqual(PAL.derive(PAL.CONSOLE_THEMES[1]).base, 't-clair');
  assert.ok(!PAL.THEME_PRESETS.some(p => PAL.CONSOLE_THEMES.some(c => c.id === p.id)), 'ils ne sont pas des préréglages du bureau');
});

test('0.40.2 thèmes console : réglage « consoleTheme » séparé du thème du bureau (vide par défaut, valeurs connues seulement)', () => {
  assert.strictEqual(DEFAULT_SETTINGS.consoleTheme, '');
  assert.deepStrictEqual(CONSOLE_THEME_IDS, PAL.CONSOLE_THEMES.map(t => t.id));
  assert.ok(validConsoleTheme('') && validConsoleTheme('xbox-clair'));
  assert.ok(validConsoleTheme('sombre') && validConsoleTheme('perso'), '1.1.2 : la console peut aussi avoir un thème normal, choisi à part du bureau');
  for (const bad of ['x1', 'ps5', 'PS5-SOMBRE', null, undefined, 3]) assert.ok(!validConsoleTheme(bad), String(bad));
  assert.ok(require('../src/core/backup').SETTINGS_EXPORTED.includes('consoleTheme'), 'dans la sauvegarde des réglages');
});

test('0.40.2 thèmes console : enregistrés sans toucher au thème du bureau, valeur inconnue refusée, rechargés au démarrage', async () => {
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const { emptyLibrary } = require('../src/core/library');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-ct-'));
  const mk = () => new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  });
  const a = mk(); await a.init();
  await a.saveSettings({ theme: 'clair' });
  await a.saveSettings({ consoleTheme: 'xbox-sombre' });
  assert.strictEqual(a.getState().settings.theme, 'clair', 'le bureau n\'a pas bougé');
  assert.strictEqual(a.getState().settings.consoleTheme, 'xbox-sombre');
  await a.saveSettings({ consoleTheme: 'n\'importe quoi' });
  assert.strictEqual(a.getState().settings.consoleTheme, 'xbox-sombre', 'valeur inconnue : on garde l\'ancienne');
  const b = mk(); await b.init();
  assert.strictEqual(b.getState().settings.consoleTheme, 'xbox-sombre');
  await b.saveSettings({ consoleTheme: '' });
  assert.strictEqual(b.getState().settings.consoleTheme, '');
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ consoleTheme: 'inconnu', theme: 'sombre' }));
  const c = mk(); await c.init();
  assert.strictEqual(c.getState().settings.consoleTheme, '', 'un fichier de réglages abîmé est nettoyé');
});

test('0.40.2 thèmes console : app.js applique le thème de la console en mode console seulement, et main.js colore la fenêtre au démarrage', () => {
  const a = read('src/renderer/app.js');
  assert.match(a, /const curTheme = \(\) =>|function curTheme\(\)/);
  assert.match(a, /S\.console && c\) \? c : S\.settings\.theme/);
  assert.match(a, /if \(S\.console\) \{ S\.settings\.consoleTheme = id; patch\.consoleTheme = id; \}/, '1.1.2 : choisir un thème en console n\'écrit que consoleTheme');
  assert.match(a, /Réservés au mode console/);
  assert.match(a, /closeThemePop, curTheme/, 'exporté pour la console');
  const m = read('src/main.js');
  assert.match(m, /const ownTheme = uiMode === 'console' \? service\.settings\.consoleTheme : '';/);
  assert.match(m, /palette\.CONSOLE_THEMES\.find\(c => c\.id === ownTheme\)/);
  assert.match(read('src/renderer/console.js'), /A\.applyTheme\(\);.*thèmes/, 'le thème est réappliqué au changement de mode');
});

// ---------- touches : position et disposition du clavier ----------

test('0.40.2 clavier : LB / RB sont les touches de position Q et E ; l\'aide écrit la lettre gravée (AZERTY : A, E)', () => {
  const az = K.create({ language: 'fr-FR' }), qw = K.create({ language: 'en-US' });
  assert.strictEqual(az.pairLabel(), 'A·E');
  assert.strictEqual(qw.pairLabel(), 'Q·E');
  assert.strictEqual(az.kind(), 'azerty');
  assert.strictEqual(K.create({ language: 'fr-BE' }).pairLabel(), 'A·E');
  assert.strictEqual(K.create({ language: 'fr-CH' }).pairLabel(), 'Q·E', 'le clavier suisse est QWERTZ : même position, lettre Q');
  assert.strictEqual(K.create({ language: 'fr-CA' }).pairLabel(), 'Q·E');
  // la touche physique « A » d'un AZERTY envoie code KeyQ (position) et key « a »
  assert.ok(az.is('lb', { code: 'KeyQ', key: 'a' }) && az.is('rb', { code: 'KeyE', key: 'e' }));
  assert.ok(!az.is('lb', { code: 'KeyA', key: 'q' }), 'la touche « Q » d\'un AZERTY (position A) n\'est pas LB');
  assert.ok(!az.is('lb', { code: 'KeyW', key: 'z' }) && !az.is('rb', { code: 'KeyZ', key: 'w' }), 'ZQSD ne fait pas partie des raccourcis');
  assert.ok(az.is('lb', { key: 'a' }) && az.is('lb', { key: 'q' }) && az.is('rb', { key: 'E' }), 'sans « code » : lettre usuelle');
  assert.ok(!az.is('menu', { code: 'KeyQ' }) && !az.is('lb', null));
});

test('0.40.2 clavier : la disposition réelle l\'emporte (plan du clavier, puis touches pressées), les abonnés sont prévenus', async () => {
  const seen = [];
  const k = K.create({ language: 'en-US', keyboard: { getLayoutMap: async () => new Map([['KeyQ', 'a'], ['KeyE', 'e']]) } });
  k.onChange(() => seen.push(k.pairLabel()));
  assert.strictEqual(k.pairLabel(), 'Q·E', 'avant la lecture : la langue décide');
  assert.strictEqual(await k.load(), true);
  assert.strictEqual(k.pairLabel(), 'A·E');
  assert.deepStrictEqual(seen, ['A·E']);
  // sans plan du clavier : on apprend en lisant les touches pressées
  const l = K.create({ language: 'en-US' });
  assert.strictEqual(await l.load(), false);
  l.learn({ code: 'KeyQ', key: 'a' });
  assert.strictEqual(l.pairLabel(), 'A·E');
  l.learn({ code: 'KeyQ', key: 'Dead' }); l.learn({ code: 'KeyE', key: '€' }); l.learn({ code: 'Digit1', key: '&' }); l.learn(null);
  assert.strictEqual(l.pairLabel(), 'A·E', 'touches mortes et symboles ignorés');
  const bad = K.create({ language: 'fr', keyboard: { getLayoutMap: async () => { throw new Error('refusé'); } } });
  assert.strictEqual(await bad.load(), false);
  assert.strictEqual(bad.pairLabel(), 'A·E');
});

test('0.40.2 clavier : console.js utilise la position des touches, plus de Q / E écrits en dur, et jamais de ZQSD', () => {
  const js = read('src/renderer/console.js');
  assert.match(js, /else if \(KB && KB\.is\('lb', e\)\) k = 'lb'/);
  assert.match(js, /else if \(KB && KB\.is\('rb', e\)\) k = 'rb'/);
  assert.ok(!/e\.key === 'q'|e\.key === 'Q'|e\.key === 'e'|e\.key === 'E'/.test(js), 'plus de lettre écrite en dur pour LB / RB');
  assert.ok(!/e\.key === '[zs]'|e\.key === '[ZS]'|KeyW|KeyS\b|KeyZ/.test(js), 'ZQSD n\'est pas un raccourci (flèches seulement)');
  assert.match(js, /KB\.pairLabel\(\)/, 'l\'aide du bas affiche les lettres de la disposition');
  assert.match(js, /document\.addEventListener\('keydown', \(e\) => KB\.learn\(e\), true\)/);
  const html = read('src/renderer/index.html');
  assert.ok(html.indexOf('../shared/kbdlayout.js') > html.indexOf('../shared/glyphs.js') && html.indexOf('../shared/kbdlayout.js') < html.indexOf('src="console.js"'));
});

// ---------- boutons de manette dessinés ----------

test('0.40.2 manette : les boutons sont décrits comme des dessins (PlayStation : croix, rond, carré, triangle ; Xbox / Nintendo : lettres)', () => {
  assert.deepStrictEqual(['ok', 'back', 'x', 'y'].map(k => G.shape('playstation', k).sym), ['cross', 'circle', 'square', 'triangle']);
  for (const k of ['ok', 'back', 'x', 'y']) {
    const s = G.shape('playstation', k);
    assert.strictEqual(s.kind, 'face');
    assert.match(s.path, /^[MmlLcCaAzZhHvV\d. ,\-]+$/, 'un tracé SVG simple, sans caractère de police');
    assert.strictEqual(s.color, G.color('playstation', k));
  }
  assert.deepStrictEqual(['ok', 'back', 'x', 'y'].map(k => G.shape('xbox', k).letter), ['A', 'B', 'X', 'Y']);
  assert.deepStrictEqual(['ok', 'back', 'x', 'y'].map(k => G.shape('nintendo', k).letter), ['B', 'A', 'Y', 'X']);
  assert.deepStrictEqual(G.shape('xbox', 'lbrb').parts, ['LB', 'RB']);
  assert.deepStrictEqual(G.shape('playstation', 'lbrb').parts, ['L1', 'R1']);
  assert.deepStrictEqual(G.shape('nintendo', 'lt').parts, ['ZL', 'ZR']);
  assert.strictEqual(G.shape('xbox', 'menu').style, 'lines');
  assert.strictEqual(G.shape('playstation', 'menu').style, 'lines');
  assert.strictEqual(G.shape('nintendo', 'menu').style, 'plus');
  assert.strictEqual(G.shape('xbox', 'rs').kind, 'stick');
  assert.strictEqual(G.shape('inconnue', 'ok').letter, 'A', 'famille inconnue : Xbox');
  for (const f of ['xbox', 'playstation', 'nintendo']) for (const k of ['ok', 'back', 'x', 'y', 'lt', 'lbrb', 'menu', 'rs']) assert.strictEqual(G.shape(f, k).text, k === 'menu' && f !== 'playstation' ? 'Menu' : G.label(f, k), 'le texte lu par les lecteurs d\'écran : le nom du bouton (« Menu » à la place du dessin ≡ ou +)');
});

test('0.40.2 manette : console.js dessine les touches en SVG et n\'écrit plus ✕ ○ □ △ ≡ comme texte', () => {
  const js = read('src/renderer/console.js');
  assert.match(js, /function glyphSvg\(parts, cls\)/);
  assert.match(js, /createElementNS\(SVGNS, 'svg'\)/);
  assert.match(js, /const keyChip = k => fillKey\(h\('span'\), k, 'c-key'\)/);
  assert.ok(!/\/\^\[✕○□△\]\$\//.test(js), 'plus de test de caractères de police');
  const css = read('src/renderer/options.css');
  assert.match(css, /\.kg\{[^}]*stroke:currentColor/);
  assert.match(css, /\.kp\{/);
});

// ---------- coque des réglages ----------

test('0.40.2 réglages console : index.html charge options.css en dernier ; chaque règle propre à la console est réservée à « html.console.ui-ps5 »', () => {
  const html = read('src/renderer/index.html');
  const order = ['styles.css', 'mosaique.css', 'studio.css', 'console.css', 'dock.css', 'ps5.css', 'options.css'].map(f => html.indexOf('href="' + f + '"'));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), 'ordre des feuilles : ' + order);
  const css = read('src/renderer/options.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const sels = [];
  (function walk(from, to) {
    let pos = from;
    while (pos < to) {
      const open = css.indexOf('{', pos);
      if (open < 0 || open >= to) break;
      const head = css.slice(pos, open).trim();
      let depth = 1, j = open + 1;
      while (j < to && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
      if (/^@(media|supports)/.test(head)) walk(open + 1, j - 1);
      else if (!/^@/.test(head)) for (const s of head.split(',')) sels.push(s.trim());
      pos = j;
    }
  })(0, css.length);
  assert.ok(sels.length > 100);
  // communes au bureau et à la console (touches dessinées, page Connexion) : seules exceptions
  // 1.0 : « html:not(.console) » = règles réservées au bureau (page Connexion en deux panneaux, ligne des outils) : elles ne touchent jamais la console
  const shared = /^(html:not\(\.console\) |\.kg\b|\.c-key\.(sym|col|pair)|\.btn-key\b|\.kp\b|\.btn:(focus|hover) \.btn-key|\.conn-)/;
  const free = sels.filter(s => !/^html\.console\.ui-ps5[.: ]/.test(s) && !shared.test(s));
  assert.deepStrictEqual(free, [], 'sélecteurs non réservés : ' + free.join(' | '));
});

test('0.40.2 réglages console : la coque (barre, liste, réglages, aide) et sa navigation existent', () => {
  const js = read('src/renderer/console.js');
  for (const frag of ['function addSettingsShell(view)', 'function buildRail(view, rail, pane)', 'function shellNav(dir, a, els)', 'function updateHelp(e)', 'function helpFor(e)', "const SHELL_VIEWS = ['sources']",
    "requestAnimationFrame(() => { addSettingsShell(view); focusInitial(view); })", "id: 'c-shell'", "id: 'c-pane'", "id: 'c-rail'", "id: 'c-sethelp'", 'hooks.themes = () =>']) assert.ok(js.includes(frag), frag);
  assert.ok(!/addSettingsBar/.test(js), 'l\'ancienne barre n\'est plus utilisée');
  // 1.4.16 : « Connexion » et « Système » sont dans les Options ; LB / RB y changent de rubrique (PS5) ou de groupe (Xbox)
  assert.match(js, /if \(SHELL_VIEWS\.includes\(S\.view\)\) \{ stepSettings\(delta\); return; \}/);
  assert.match(read('src/renderer/app.js'), /if \(S\.console && \(view === 'connexion' \|\| view === 'system'\)\) \{ S\.optsTab = view === 'system' \? 'systeme' : 'comptes'; view = 'sources'; \}/);
  // la partie de droite défile (stick, PgPréc / PgSuiv), pas la fenêtre
  assert.match(js, /sp\.scrollTop \+= px/);
  assert.match(js, /sp\.scrollBy\(\{ top: delta \* sp\.clientHeight \* 0\.8/);
  // Retour : d'abord la liste, puis les Réglages ; la liste des thèmes se ferme avant tout
  assert.match(js, /if \(popEl\(\)\) \{ A\.closeThemePop\(true\); return; \}/);
  // la liste « Personnalisés ▾ » est dans le champ de la manette (ses touches ne partent pas ailleurs)
  assert.match(js, /popEl\(\) \? \[popEl\(\)\]/);
  assert.match(js, /if \(popEl\(\)\) return \[\['ok', 'Choisir'\], \['back', 'Fermer la liste'\]\]/);
});

test('0.40.2 réglages console : aucune logique de réglage n\'a été dupliquée dans console.js (les lignes viennent d\'app.js)', () => {
  const js = read('src/renderer/console.js');
  assert.ok(!/saveSettings/.test(js.slice(js.indexOf('function addSettingsShell'), js.indexOf('// ---------- Navigation : focus'))), 'la coque ne sauvegarde rien elle-même');
  const a = read('src/renderer/app.js');
  assert.match(a, /renderSources\(\)/);
  assert.ok(a.includes("S.console ? 'Apparence, démarrage, comptes, mode console, données et outils.'"));
});

// ---------- pastilles de thème ----------

test('0.40.2 pastilles : Noir OLED, Sombre, Clair, Personnalisé ; un autre thème s\'insère AVANT « Personnalisé » ; « Personnalisés ▾ » comme au bureau', () => {
  const a = read('src/renderer/app.js');
  assert.match(a, /\['noir', 'Noir OLED', '#030407'\],\s*\['sombre', 'Sombre', '#1A1E26'\],\s*\['clair', 'Clair', '#F3F4F8'\],\s*\['perso', 'Personnalisé', ''\]/);
  assert.match(a, /if \(S\.console && pre\) \{[^}]*findIndex\(x => isCustomTheme\(x\[0\]\)\)[^}]*base\.slice\(0, at\)\.concat\(\[\[pre\.id, pre\.label, ''\]\], base\.slice\(at\)\)/s);
  assert.match(a, /const menu = multi && \(id === 'perso' \|\| isCustomTheme\(id\)\)/);
  assert.match(a, /'Personnalisés ▾'/);
  const js = read('src/renderer/console.js');
  assert.match(js, /h\('div', \{ class: 'c-dots', id: 'c-dots' \}, A\.themeGroup\(\)\)/);
});

// ---------- bureau : Connexion, « Éléments refusés » ----------

test('0.40.2 bureau : la page Connexion a ses titres de cartes et ses lignes à pastille ronde ; « Éléments refusés » n\'affiche plus un objet', () => {
  const a = read('src/renderer/app.js');
  assert.match(a, /h\('section', \{ class: 'panel' \}, h\('h2', \{ class: 'display', style: 'font-size:18px' \}, 'Plateformes'\), list\)/);
  assert.match(a, /setRow\('Éléments refusés', null, count\)/);
  assert.ok(!/setRow\('Éléments refusés', count\)/.test(a));
  const css = read('src/renderer/options.css');
  assert.match(css, /\.conn-badge\{width:50px;height:50px;border-radius:50%/);
  assert.match(css, /\.conn-ok::before\{/);
});

// ---------- le reste du mode console n'a pas bougé ----------

test('0.40.2 console.css est inchangé (les styles vivent dans options.css) ; console.js est verrouillé', () => {
  const sha1 = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
  const lock = require('./console-lock');
  // 1.0 : console.css a perdu ses règles mortes (.c-set-*), à la demande de l'utilisateur : l'empreinte d'origine n'est plus exigée, le verrou central (console-lock.js) suffit.
  assert.strictEqual(sha1('src/renderer/console.css'), lock.css);
  assert.strictEqual(sha1('src/renderer/console.js'), lock.js);
});

test('0.40.2 manette : le comportement (A, B, X, Y, LB, RB, LT, RT, Menu) n\'a pas changé', () => {
  // 1.4.6 (demandé) : sur la page « Jeux », X ouvre « Filtres et tri » au lieu de la fiche. Le reste est inchangé.
  const js = read('src/renderer/console.js');
  for (const frag of ["if (k === 'lb') stepTab(-1)", "k === 'rb') stepTab(1)", "k === 'lt') jump(-1)", "k === 'rt') jump(1)", "k === 'x') { if (S.view === 'home') openDetails(targetGameId()); else if (S.view === 'library') openFilters(); }", "k === 'menu') openGuide()"]) assert.ok(js.includes(frag.replace(/^if /, '')) || js.includes(frag), frag);
});

// ---------- retours après la première 0.40.2 : espace vide, Options unique, pages plein écran, vignettes, thèmes du prototype ----------

test('0.40.2 console : l\'espace vide au-dessus de Bibliothèque / Collections (classe « c-opts » restée) est corrigé', () => {
  const js = read('src/renderer/console.js');
  assert.match(js, /main\.classList\.remove\('c-page', 'c-home', 'c-opts', 'c-what'\)/, 'chaque changement de page repart d\'une page propre');
  assert.match(read('src/renderer/options.css'), /#main\.c-opts\{[^}]*padding:112px 64px 92px/);
});

test('0.40.2 console : le nouveau menu Options remplace entièrement l\'ancienne page « Réglages »', () => {
  const js = read('src/renderer/console.js');
  assert.ok(!/csettings/.test(js), 'plus aucune trace de l\'ancienne page');
  assert.ok(!/function renderSettings\b/.test(js));
  assert.match(js, /const SETTINGS_VIEWS = \['connexion', 'system', 'sources'\]/);
  assert.match(js, /const openSettings = \(\) => A\.showView\(SHELL_VIEWS\.includes\(C\.setView\) \? C\.setView : 'sources'\)/);
  assert.match(js, /const leaveSettings = \(\) => A\.showView\(\['home', 'library', 'collections'\]\.includes\(C\.setFrom\) \? C\.setFrom : 'home'\)/);
  assert.match(js, /\['settings', 'Options', 'cog'[^\n]*go\(\(\) => openSettings\(\)\)/);
});

test('0.40.2 console : « À quoi jouer ? » est une vraie page (comme au bureau) ; Social et Boutiques occupent tout l\'écran (pages.css, console seulement)', () => {
  const a = read('src/renderer/app.js'), js = read('src/renderer/console.js');
  assert.match(a, /if \(S\.console && !document\.querySelector\('#modal-root \.modal'\)\) \{ showView\('what'\); return; \}/);
  assert.match(js, /view === 'what'\) \{ main\.classList\.add\('c-page', 'c-what'\)/);
  const html = read('src/renderer/index.html');
  assert.ok(html.indexOf('options.css') > 0 && html.indexOf('pages.css') > html.indexOf('options.css'), 'pages.css est chargé après options.css');
  const css = read('src/renderer/pages.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const sel = [];
  css.replace(/(^|\})\s*([^{}@]+)\{/g, (m, b, s) => { sel.push(...s.split(',').map(x => x.trim()).filter(Boolean)); return m; });
  assert.ok(sel.length > 10);
  for (const x of sel) assert.ok(/^html\.console/.test(x) || /^html\.c-/.test(x), 'pages.css ne touche que la console : ' + x);
});

test('0.40.2 console : accueil sans nom à côté de la vignette, flou du fond baissé (5 px), vignettes d\'apparence régulières avec leur phrase', () => {
  const ps5 = read('src/renderer/ps5.css');
  assert.ok(!/\.r-tile\.sel::after\s*\{/.test(ps5), 'plus de titre à côté de la miniature');
  assert.match(read('src/renderer/console.js'), /const soft = 5 \* W \/ 1920, m = W \* 0\.016;/);
  const a = read('src/renderer/app.js');
  assert.match(a, /const THEME_SUBS = \{/);
  assert.ok(!/tc-tag/.test(a), 'plus d\'étiquette de version sur le groupe');
  assert.match(read('src/renderer/options.css'), /\.theme-cards\{[^}]*repeat\(auto-fill,minmax\(232px,1fr\)\)/);
});

test('0.40.2 thèmes : Noir OLED, Océan, Forêt, Braise, Rose, Sombre PS5 et Clair PS5 reprennent les couleurs du prototype, lisibles sans correction', () => {
  const by = id => PAL.PRESETS.find(p => p.id === id);
  const expect = {
    noir: ['#030407', '#38BDF8'], ocean: ['#04121B', '#22D3EE'], foret: ['#04130E', '#34D399'], braise: ['#140804', '#FB923C'], rose: ['#14060E', '#F472B6']
  };
  for (const [id, [bg, accent]] of Object.entries(expect)) {
    assert.deepStrictEqual([by(id).bg, by(id).accent], [bg, accent], id);
    assert.strictEqual(PAL.derive(by(id)).fixes.length, 0, id + ' : aucune couleur corrigée');
  }
  const c = id => PAL.CONSOLE_THEMES.find(t => t.id === id);
  assert.deepStrictEqual([c('ps5-sombre').bg, c('ps5-sombre').accent], ['#070D1F', '#60A5FA']);
  assert.deepStrictEqual([c('ps5-clair').bg], ['#E8EDF5']);
  // La classe « Noir OLED » du bureau suit la même palette
  const css = read('src/renderer/mosaique.css');
  assert.match(css, /html\.t-oled\{--bg:#030407;[^}]*--accent:#38BDF8/);
  assert.match(read('src/renderer/styles.css'), /\.t-oled\{--bg:#030407;/);
  assert.match(read('src/renderer/app.js'), /noir: \{ bg: '#030407', bar: '#0A0C14', tile: '#0F121F', accent: '#38BDF8' \}/);
});

// ---------- succès pour tous les jeux Steam (possédés, installés, Steam Famille) ----------

async function achService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-ach402-'));
  const logs = [];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau dans ce test'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0, achDelayMs: 0, achAfterGameMs: -1, emit: () => {}, log: m => logs.push(m)
  }, extra || {}));
  await svc.init();
  return { svc, logs };
}
const steamGame = (svc, title, id, extra) => lib.upsert(svc.library, Object.assign({ title, launcher: 'Steam', externalId: id }, extra || {}));

test('0.40.2 succès : tous les jeux Steam jamais lus sont relus (possédés, installés, famille), les jeux installés ou joués d\'abord', async () => {
  const { svc } = await achService();
  const t0 = 1_800_000_000_000;
  svc.clock = () => t0;
  steamGame(svc, 'Possédé', '1');
  steamGame(svc, 'Installé jamais lancé', '2', { installed: true });
  steamGame(svc, 'Joué', '3', { hours: 4, lastPlayed: '2026-12-01' });
  steamGame(svc, 'Famille', '4', { origin: 'family', ownerId: '76561198000000002' });
  const order = svc._achievementCandidates();
  const prio = Object.fromEntries(order.map(c => [c.title, c.prio]));
  assert.deepStrictEqual(prio, { 'Installé jamais lancé': 2, 'Joué': 2, 'Possédé': 5, 'Famille': 5 });
  assert.ok(order.findIndex(c => c.title === 'Possédé') > order.findIndex(c => c.title === 'Joué'), 'les jeux jamais lancés viennent après');
  assert.strictEqual(svc._achievementBacklog(), 2);
});

test('0.40.2 succès : un jeu jamais lancé déjà lu n\'est pas relu chaque semaine ; un jeu installé ou joué, si', async () => {
  const { svc } = await achService();
  const t0 = 1_800_000_000_000;
  const DAY = 24 * 3600 * 1000;
  svc.clock = () => t0;
  const done = (title, extra) => {
    steamGame(svc, title, String(100 + svc.library.games.length), extra);
    const src = svc.library.games.find(g => g.title === title).sources[0];
    src.achievements = { unlocked: 0, total: 10, fetchedAt: t0 - 9 * DAY, lang: 'fr', hoursAt: Number(src.hours) || 0, lastAt: String(src.lastPlayed || ''), localAt: 0 };
  };
  done('Jamais lancé');
  done('Installé', { installed: true });
  done('Joué', { hours: 2, lastPlayed: '2026-11-01' });
  assert.deepStrictEqual(svc._achievementCandidates().map(c => c.title).sort(), ['Installé', 'Joué']);
});

test('0.40.2 succès : le journal dit combien de jeux attendent les prochaines synchronisations ; la lecture se fait sans connexion Steam dans Omni', async () => {
  const hits = [];
  const fetchImpl = async url => { hits.push(url); return { ok: true, status: 200, url, text: async () => '<playerstats><achievements><achievement closed="1"><name>A</name></achievement><achievement closed="0"><name>B</name></achievement></achievements></playerstats>' }; };
  const { svc, logs } = await achService({ fetchImpl, steamId: '76561198000000001' });
  svc.settings.steamId = '76561198000000001';
  for (let i = 0; i < 6; i++) steamGame(svc, 'Jeu ' + i, String(500 + i));
  const r = await svc.refreshAchievements({ limit: 4 });
  assert.strictEqual(r.checked <= 4, true);
  assert.ok(logs.some(l => /4 jeux à relire/.test(l) && /2 autre\(s\) aux prochaines synchronisations/.test(l)), logs.join(' | '));
});

test('0.40.2 succès : après la fermeture d\'un jeu Steam, deux lectures (juste après, puis quelques minutes plus tard)', async () => {
  const { svc } = await achService({ achAfterGameMs: 7 });
  steamGame(svc, 'Jeu', '77', { hours: 2 });
  const delays = [];
  const real = global.setTimeout;
  global.setTimeout = (fn, ms, ...rest) => { delays.push(ms); return real(() => {}, 0, ...rest); };
  try { svc._scheduleAchievementsAfterGame(svc.library.games[0].id); } finally { global.setTimeout = real; }
  assert.deepStrictEqual(delays, [7, 7 + 4 * 60 * 1000]);
  const off = await achService({ achAfterGameMs: -1 });
  const seen = [];
  global.setTimeout = (fn, ms) => { seen.push(ms); return real(() => {}, 0); };
  try { off.svc._scheduleAchievementsAfterGame('x'); } finally { global.setTimeout = real; }
  assert.deepStrictEqual(seen, [], 'délai négatif = désactivé');
});

// ---------- jeux installés hors d'Omni ----------

test('0.40.2 installés : Epic lit aussi LauncherInstalled.dat, ignore le BOM, journalise ce qui est lu (voir v0402-installed.test.js)', () => {
  const e = read('src/core/epic.js'), s = read('src/core/service.js'), m = read('src/main.js');
  assert.match(e, /const stripBom = /);
  assert.match(e, /function installedDatPath\(/);
  assert.match(m, /r\.dat = await epicCore\.readInstalledDat\(epicCore\.installedDatPath\(\)\)/);
  assert.match(s, /Fiches non retenues : /);
});
