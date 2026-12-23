'use strict';
// 1.1.1 : écran de veille du mode console (délais, réglage, cas où il ne se lance jamais, fichiers branchés, seulement transform / opacity).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const V = require('../src/shared/veille');
const R = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(R, p), 'utf8');

test('délais : jamais, 1, 5, 15 ou 30 minutes ; une valeur inconnue retombe sur 15', () => {
  assert.deepStrictEqual(V.CHOICES, ['off', '1', '5', '15', '30']);
  assert.strictEqual(V.DEFAULT, '15');
  assert.strictEqual(V.delayMs('off'), 0);
  assert.strictEqual(V.delayMs('1'), 60000);
  assert.strictEqual(V.delayMs('5'), 300000);
  assert.strictEqual(V.delayMs('15'), 900000);
  assert.strictEqual(V.delayMs('30'), 1800000);
  for (const bad of [undefined, null, '', '2', 'abc', 7, '0']) assert.strictEqual(V.normalize(bad), '15');
  assert.strictEqual(V.normalize(5), '5');
});

test('due : seulement quand le délai est écoulé, jamais avec « Jamais »', () => {
  assert.strictEqual(V.due(59999, 0, 60000), false);
  assert.strictEqual(V.due(60000, 0, 60000), true);
  assert.strictEqual(V.due(10 ** 9, 0, 0), false);
});

test('mode économie : batterie (pas en charge), animations réduites ou demande du système', () => {
  assert.strictEqual(V.ecoWanted({ battery: { charging: false } }), true);
  assert.strictEqual(V.ecoWanted({ battery: { charging: true } }), false);
  assert.strictEqual(V.ecoWanted({ reduced: true }), true);
  assert.strictEqual(V.ecoWanted({ calm: true }), true);
  assert.strictEqual(V.ecoWanted({}), false);
  assert.strictEqual(V.ecoWanted(null), false);
});

test('jamais de lancement automatique : bureau, jeu en cours, fenêtre pas devant, transition, bienvenue, page web intégrée', () => {
  const has = (...cl) => (c) => cl.includes(c);
  assert.strictEqual(V.blockedBy(has('console'), {}), '');
  assert.strictEqual(V.blockedBy(has(), {}), 'desktop');
  for (const c of ['game-running', 'win-blur', 'onb-open', 'mt-busy']) assert.strictEqual(V.blockedBy(has('console', c), {}), c);
  assert.strictEqual(V.blockedBy(has('console', 'mt-busy'), { ownBusy: true }), '', 'la garde posée par l\'écran de veille lui-même ne le bloque pas');
  for (const view of ['shops', 'social', 'instant', 'discord']) assert.strictEqual(V.blockedBy(has('console'), { view }), 'webview');
  assert.strictEqual(V.blockedBy(has('console'), { view: 'home' }), '');
  assert.strictEqual(V.blockedBy(has('console'), { shopMode: true }), 'webview');
  assert.strictEqual(V.blockedBy(has('console'), { hidden: true }), 'hidden');
  // les vues web du mode console sont bien celles que console.js met en pleine page
  const m = read('src/renderer/console.js').match(/const FULL_VIEWS = \[([^\]]*)\]/);
  assert.ok(m, 'FULL_VIEWS introuvable dans console.js');
  assert.deepStrictEqual(m[1].split(',').map(s => s.trim().replace(/'/g, '')), V.FULL_VIEWS);
});

test('Node : aucun contrôleur (pas de page), les commandes ne font rien', () => {
  assert.strictEqual(V.ctl, null);
  assert.strictEqual(V.preview(), false);
  assert.strictEqual(V.isActive(), false);
});

test('réglage « consoleSaver » : valeur par défaut, nettoyage au chargement, refus d\'une valeur inconnue', () => {
  const svc = read('src/core/service.js');
  assert.ok(/consoleSaver: '15'/.test(svc), 'valeur par défaut 15 minutes');
  assert.ok(/this\.settings\.consoleSaver = veille\.normalize\(this\.settings\.consoleSaver\)/.test(svc), 'nettoyage au chargement');
  assert.ok(/veille\.CHOICES\.includes\(p\.consoleSaver\)\) s\.consoleSaver = p\.consoleSaver/.test(svc), 'enregistrement limité aux valeurs permises');
});

test('l\'écran de veille est branché : feuille de style, script avant app.js, ligne dans Options > Mode console, bouton d\'aperçu', () => {
  const idx = read('src/renderer/index.html');
  assert.ok(idx.includes('href="veille.css"'));
  const a = idx.indexOf('../shared/veille.js'), b = idx.indexOf('src="app.js"');
  assert.ok(a > 0 && b > a, 'veille.js chargé avant app.js (ses écouteurs passent avant ceux de la console)');
  assert.ok(idx.indexOf('../shared/padfilter.js') < a, 'padfilter.js chargé avant');
  const app = read('src/renderer/app.js');
  assert.ok(app.includes("segmented('s-consolesaver'") && app.includes("id: 'btn-trial-saver'") && app.includes('OmniVeille.preview()'));
  assert.ok(/\['off', 'Jamais'\], \['1', '1 minute'\], \['5', '5 minutes'\], \['15', '15 minutes'\], \['30', '30 minutes'\]/.test(app));
});

test('veille.css : seules les propriétés transform et opacity sont animées, aucun flou ni aucune ombre animés', () => {
  const css = read('src/renderer/veille.css');
  const kf = [...css.matchAll(/@keyframes\s+(vl-[\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)];
  assert.strictEqual(kf.length, 11, 'onze animations : twinkle, dx, dy, aura, breath, hint, et (1.1.2) spin, unspin, depth, front, back du satellite');
  for (const [, name, body] of kf) {
    const props = new Set([...body.matchAll(/([a-z-]+)\s*:/g)].map(x => x[1]));
    for (const p of props) assert.ok(p === 'transform' || p === 'opacity', name + ' anime « ' + p + ' »');
  }
  assert.ok(!/animation[^;}]*(blur|shadow)/i.test(css));
  assert.ok(/\.vl-eco \.vl-stars\{display:none\}/.test(css), 'mode économie : plus d\'étoiles');
});

test('le mode console n\'est pas touché : l\'écran de veille vit dans ses propres fichiers (verrou console-lock inchangé)', () => {
  const lock = require('./console-lock');
  const sha = (p) => require('node:crypto').createHash('sha1').update(fs.readFileSync(path.join(R, p))).digest('hex');
  assert.strictEqual(sha('src/renderer/console.js'), lock.js);
  assert.strictEqual(sha('src/renderer/console.css'), lock.css);
  const js = read('src/shared/veille.js');
  assert.ok(!/require\(|fetch\(|XMLHttpRequest|localStorage|writeFile/.test(js), 'aucun réseau, aucune écriture');
});
