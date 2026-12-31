'use strict';
// 0.32 : recherche en loupe, barre de la Bibliothèque, Instant Gaming dans Boutiques, Système dans Options, Discord sans texte, son du partage.
// Les parties visibles sont vérifiées par le banc d'essai de l'interface (non livré) ; ici, les garde-fous sur les sources.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('0.32 : numéro de version, notes de version (accents et fins de ligne conservés)', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(/^(0\.(3[2-9]|[4-9]\d)|[1-9]\d*\.\d+)\.\d+$/.test(pkg.version), 'version ≥ 0.32 : ' + pkg.version);   // la 0.33 a pris la suite (voir v033.test.js)
  const b = fs.readFileSync(path.join(__dirname, '..', 'LISEZ-MOI.txt'));
  assert.deepStrictEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM conservé');
  const t = b.toString('utf8');
  assert.ok(/version \d+\.\d+\.\d+/.test(t.split('\n')[0]) && /NOUVEAUTÉS DE LA 0\.32\.0/.test(t), 'les notes de la 0.32 restent');
  assert.ok(!/[^\r]\n/.test(t), 'fins de ligne CRLF partout');
});

test('0.32 : le menu du bureau n\'a plus Instant Gaming ni Système ; ils sont dans Boutiques et dans Options', () => {
  const app = read('src/renderer/app.js');
  const nav = app.slice(app.indexOf('function renderChrome()'), app.indexOf('const add = $(\'#btn-add\')'));
  assert.ok(!/\['instant'/.test(nav) && !/\['system'/.test(nav), 'plus d\'entrée dans le menu du bureau');
  assert.ok(/\['shops', 'Boutiques'/.test(nav) && /\['sources', 'Options'/.test(nav));
  assert.ok(!/\['discord', 'Discord'/.test(nav), '0.37 : Discord est maintenant un onglet de la page Social');
  // 1.1.9 : au bureau, les rubriques sont dans un menu à gauche ; le panneau Système est dans « Mon PC et mises à jour », construit à l'ouverture
  assert.ok(/\['systeme', 'Mon PC et mises à jour',[^\n]*\(\) => buildSystemPanel\(true, \['machine', 'storage'\]\)/.test(app) && /const TABS = deskTabs\(\);/.test(app));   // 1.4.16 : les mêmes rubriques au bureau et en mode console ; 2.1.1 : les écrans ont leur rubrique
  assert.ok(/lazyTab\[4\] && !panels\[id\]\.dataset\.full/.test(app));
  // Instant Gaming : onglet de Boutiques placé juste après Steam, avec la mention du lien partenaire
  assert.ok(/!x\.standalone \|\| x\.id === 'instant'/.test(app) && /shops\.splice\(shops\.findIndex\(x => x\.id === 'steam'\) \+ 1, 0, it\)/.test(app));
  assert.ok(/id: 'shop-affiliate'/.test(app) && /Lien partenaire/.test(app));
  // mode console : 1.4.16, « Système » est rangé dans les Options comme au bureau ; 0.40 : Instant Gaming est un onglet de sa page Boutique
  const con = read('src/renderer/console.js');
  assert.ok(/view = 'sources'; }/.test(app) && /S\.optsTab = view === 'system' \? 'systeme' : 'comptes'/.test(app) && /\['shops', 'Boutique', 'shop'/.test(con));
});

test('0.32 : Discord n\'a plus de texte d\'explication sous son titre', () => {
  const app = read('src/renderer/app.js');
  assert.ok(/discord: \['Discord', null\]/.test(app));
  assert.ok(!/Messages et salons vocaux, dans une page à part : ta connexion reste/.test(app));
});

test('0.32 : la recherche de la Bibliothèque est une loupe qui se déploie ; la barre a deux lignes (haut : affichage, bas : filtres et tri)', () => {
  const app = read('src/renderer/app.js');
  assert.ok(/function fitSearch\(box, input, leaving\)/.test(app) && /class: 'search sx'/.test(app));
  assert.ok(/lib-row lib-top/.test(app) && /lib-row lib-filters/.test(app) && /class: 'lib-tools'/.test(app));
  const css = read('src/renderer/mosaique.css');
  assert.ok(/\.lib-row \.search\.sx\{[^}]*width:42px/.test(css), 'loupe seule : 42 px (0.34 : barre plus compacte)');
  assert.ok(!/data-fm="sort"\]\{order:99/.test(css), '0.34 : « Trié par » n\'est plus rejeté tout à droite (il est juste avant « Genres »)');
});

test('0.32 : le son du partage d\'écran — options « sans écho » retirées, relance sans le son, repli si Electron refuse', () => {
  const pre = read('src/discord-preload.js');
  assert.ok(/restrictOwnAudio/.test(pre) && /suppressLocalAudioPlayback/.test(pre) && /__omniRetry/.test(pre));
  const v = read('src/shop-view.js');
  assert.ok(/executeJavaScript\('\(function\(\)\{try\{if\(window\.__omniRetry\)window\.__omniRetry\(\);\}catch\(e\)\{\}\}\)\(\)', true\)/.test(v), 'relance avec « geste de l\'utilisateur »');
  assert.ok(/audioDefault: !audioFailed/.test(v), 'case « son » cochée au départ sauf après un échec');
  // aucune lecture de contenu : seules des options et des noms d'erreur sont notés
  assert.ok(!/localStorage|document\.cookie/.test(pre.replace(/\/\/.*$/gm, '')));
});

test('0.32 : le panneau Système charge la liste des disques dans ses propres éléments (il est construit avant d\'être posé dans la page)', () => {
  const app = read('src/renderer/app.js');
  assert.ok(/async function loadStorageInto\(box, btn\)/.test(app));
  assert.ok(/loadStorageInto\(storageList, storageBtn\);/.test(app), 'appel direct avec les éléments du panneau');
  assert.ok(!/\n\s+loadStorage\(\);/.test(app), 'plus d\'appel qui cherche #storage-list dans la page avant sa pose');
});
