'use strict';
// 0.33 : vue « Détails » = liste des jeux à gauche + fiche rapide à droite (image comme en mode console, Jouer / Installer, activité, détails) ;
// le son du partage d'écran Discord : mesures dans le journal (niveau reçu, piste branchée, octets envoyés).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('0.33 : version, LISEZ-MOI (BOM + fins de ligne Windows) et nouveautés', () => {
  assert.ok(/^(0\.(3[3-9]|[4-9]\d)|[1-9]\d*\.\d+)\.\d+$/.test(JSON.parse(read('package.json')).version), 'version ≥ 0.33 (la 0.34 a pris la suite : voir v034.test.js)');
  const raw = fs.readFileSync(path.join(__dirname, '..', 'LISEZ-MOI.txt'));
  assert.deepStrictEqual(Array.from(raw.slice(0, 3)), [0xef, 0xbb, 0xbf], 'BOM');
  const txt = raw.toString('utf8');
  assert.ok(!/[^\r]\n/.test(txt), 'fins de ligne Windows partout');
  assert.ok(/version \d+\.\d+\.\d+/.test(txt.split('\n')[0]) && /NOUVEAUTÉS DE LA 0\.33\.0/.test(txt));
});

test('0.33 : « Détails » = liste + fiche rapide (plus de tableau), images comme le mode console', () => {
  const app = read('src/renderer/app.js');
  assert.ok(/\['details', 'Panorama', 'split'/.test(app), 'icône et libellé du mode (0.34 : « Détails » devient « Panorama »)');
  assert.ok(!/detailsHead|DETAIL_COLS|lv-head|lv-details/.test(app), 'l\'ancien tableau est retiré');
  assert.ok(!/lv-head|lv-details|lv-th/.test(read('src/renderer/mosaique.css')), 'ses styles aussi');
  for (const id of ['md-pane', 'md-hero', 'md-play', 'md-fav', 'md-cat', 'md-more', 'md-ach', 'md-steam', 'md-time', 'md-d-plat']) assert.ok(app.includes(id), id);
  assert.ok(/'Jouer' : 'Installer'|'Jouer'/.test(app) && /'Installer'/.test(app));
  // même méthode que le fond du mode console : grande image, capture 16:9, jeu de base, dégradé ; jamais une affiche agrandie
  assert.ok(/BDROP\.candidates\(/.test(app) && /BDROP\.fit\(/.test(app) && /BDROP\.parentInfo\(/.test(app), '0.34 : mise à l\'échelle adaptative (BDROP.fit) au lieu d\'assess / chooser');
  assert.ok(/call\('ensureStoreImages'/.test(app) && /MD\.shotsAsked/.test(app), 'captures manquantes demandées une fois');
  assert.ok(/var\(--accent\) 34%/.test(read('src/renderer/mosaique.css')), 'dégradé de repli du mode console');
  // les succès se lisent sans redessiner toute la liste
  assert.ok(/loadSteamAchievements\(gameId, idx, manual, quiet\)/.test(app) && /mdRepaintIf\(gameId\)/.test(app));
  // Collections : la liste simple
  // (1.0 : itemFor choisit selon le mode ; hors Bibliothèque, toujours les lignes de la « Liste »)
  assert.ok(/if \(S\.view !== 'library'\) return listRow\(g, 'liste'\);/.test(app) && /return mdRow\(g\);/.test(app));
});

test('0.33 : le mode console n\'est pas touché', () => {
  const con = read('src/renderer/console.js');
  assert.ok(!/mdRow|mdPane|BDROP|md-pane/.test(con));
  const css = read('src/renderer/console.css');
  assert.ok(!/\.md-(row|pane|hero|layout)/.test(css));
});

test('0.33 : le son Discord — mesures notées dans le journal, rien de modifié avant un partage avec le son', () => {
  const pre = read('src/discord-preload.js');
  assert.ok(/probeLevel/.test(pre) && /gdm level/.test(pre) && /gdm send/.test(pre) && /hookConnections/.test(pre));
  assert.ok(/if \(at\[0\]\) \{ shared\[at\[0\]\.id\] = 1; hookConnections\(\)/.test(pre), 'les connexions ne sont suivies qu\'après un partage avec le son');
  const code = pre.replace(/\/\/.*$/gm, '');
  assert.ok(!/destination/.test(code), 'l\'écoute locale n\'est branchée sur aucun haut-parleur');
  assert.ok(!/localStorage|document\.cookie/.test(code));
});
