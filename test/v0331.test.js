'use strict';
// 0.33.1 : vue « Détails » — grande image agrandie (cadre rouge de la capture), flèches Haut / Bas qui changent de jeu même hors de la liste ;
// Discord : le journal note les sorties son quand le son de l'ordinateur ne démarre pas.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('0.33.1 : version, LISEZ-MOI (BOM + fins de ligne Windows) et nouveautés', () => {
  const v = JSON.parse(read('package.json')).version.split('.').map(Number);
  assert.ok(v[0] >= 1 || (v[0] === 0 && (v[1] > 33 || (v[1] === 33 && v[2] >= 1))), 'version ' + v.join('.'));
  const raw = fs.readFileSync(path.join(__dirname, '..', 'LISEZ-MOI.txt'));
  assert.deepStrictEqual(Array.from(raw.slice(0, 3)), [0xef, 0xbb, 0xbf], 'BOM');
  const txt = raw.toString('utf8');
  assert.ok(!/[^\r]\n/.test(txt), 'fins de ligne Windows partout');
  assert.ok(/NOUVEAUTÉS DE LA 0\.33\.1/.test(txt) && /Could not start audio source/.test(txt) && /CE QUI N'A PAS PU ÊTRE ESSAYÉ \(0\.33\.1\)/.test(txt));
  assert.ok(txt.indexOf('NOUVEAUTÉS DE LA 0.33.1') < txt.indexOf('NOUVEAUTÉS DE LA 0.33.0'), 'les nouveautés récentes d\'abord');
});

test('0.33.1 : la grande image de la fiche est agrandie (hauteur selon la fenêtre, plus de bandeau plat) et va près du bord droit', () => {
  const css = read('src/renderer/mosaique.css');
  const hero = /\n\.md-hero\{[^}]*\}/.exec(css);
  assert.ok(hero, 'règle .md-hero');
  assert.ok(/height:clamp\(240px,calc\(\(100vh - var\(--hdr\) - var\(--lib-barh,130px\)\) \* \.65\),820px\)/.test(hero[0]), 'hauteur : environ 65 % de la place libre');
  assert.ok(!/aspect-ratio|max-height/.test(hero[0]), 'ni proportion fixe ni plafond de 480 px');
  const lay = /html:not\(\.console\) \.md-layout\{[^}]*\}/.exec(css);
  assert.ok(lay && /padding-right:0/.test(lay[0]) && /margin-right:-14px/.test(lay[0]), 'bord droit : près du bord de la fenêtre');
  assert.ok(/\.card\{scroll-margin-top/.test(css), 'la ligne choisie reste visible sous la barre du haut');
});

test('0.33.1 : flèches Haut / Bas dans la vue « Détails » seulement, même hors de la liste', () => {
  const app = read('src/renderer/app.js');
  const fn = /function mdPageKey\(e\) \{[\s\S]*?\n  \}\n/.exec(app);
  assert.ok(fn, 'mdPageKey');
  const body = fn[0];
  assert.ok(/window\.addEventListener\('keydown', mdPageKey\)/.test(app), 'branché sur la fenêtre');
  assert.ok(/S\.console/.test(body) && /e\.defaultPrevented/.test(body) && /viewModeId\(\) !== 'details'/.test(body) && /S\.view !== 'library'/.test(body), 'seulement : bureau, bibliothèque, vue Détails');
  assert.ok(/INPUT/.test(body) && /TEXTAREA/.test(body) && /SELECT/.test(body) && /isContentEditable/.test(body), 'pas pendant qu\'on écrit');
  assert.ok(/mdUiBusy\(\)/.test(body) && /closest\('#md-layout #grid'\)/.test(body), 'ni menu / fenêtre ouverts, ni double traitement avec la liste');
  assert.ok(/e\.shiftKey|e\.ctrlKey/.test(body), 'pas avec Maj / Ctrl');
  assert.ok(/preventDefault\(\)/.test(body) && /mdSelect\(/.test(body) && /scrollIntoView\(\{ block: 'nearest' \}\)/.test(body));
  assert.ok(/grid-sentinel/.test(body), 'dernière ligne : la suite de la liste est chargée');
  const busy = /function mdUiBusy\(\) \{[\s\S]*?\n  \}\n/.exec(app)[0];
  for (const k of ['#modal-root .modal', 'S.fmenu', 'S.platOpen', '#cat-pop', '#md-menu', '#theme-pop']) assert.ok(busy.includes(k), k);
  // la liste garde ses propres touches (Début, Fin, Page, Entrée)
  assert.ok(/function mdListKey/.test(app) && /onkeydown: mdListKey/.test(app));
});

test('0.33.1 : le mode console n\'est pas touché ; Discord note les sorties son seulement quand le son ne démarre pas', () => {
  const con = read('src/renderer/console.js');
  assert.ok(!/mdRow|mdPane|mdPageKey|BDROP|md-pane/.test(con));
  assert.ok(!/\.md-(row|pane|hero|layout)/.test(read('src/renderer/console.css')));
  const pre = read('src/discord-preload.js');
  assert.ok(/var devicesDiag = function/.test(pre) && /if \(wantsAudio && name === 'NotReadableError'\) devicesDiag\(\);/.test(pre));
  const code = pre.replace(/\/\/.*$/gm, '');
  const dd = /var devicesDiag = function \(\) \{[\s\S]*?\n          \};\n/.exec(pre);
  assert.ok(dd && /enumerateDevices/.test(dd[0]) && !/getUserMedia|getDisplayMedia/.test(dd[0]), 'aucune ouverture de micro pour lister les appareils');
  assert.ok(!/localStorage|document\.cookie/.test(code));
});
