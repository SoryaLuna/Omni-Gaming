'use strict';
// 0.40.3 : rapport de détection des jeux installés (module detectreport + service + branchements).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildReport, reportText, WHY } = require('../src/core/detectreport');

const lib = {
  games: [
    { id: 'a', title: 'Alpha', sources: [{ launcher: 'Steam', installed: true, detectedBy: 'steam-manifest', installPath: 'C:\\Users\\Marie\\Steam\\Alpha' }] },
    { id: 'b', title: 'Beta', sources: [{ launcher: 'Epic', installed: true, detectedBy: 'epic-jsonl', installPath: 'D:\\Epic\\Beta' }] },
    { id: 'c', title: 'Gamma', sources: [{ launcher: 'GOG', installed: false }] },
    { id: 'd', title: 'Delta', sources: [{ launcher: 'EA', installed: true, installPath: '/home/marie/Games/Delta' }] }
  ]
};

test('rapport : ne liste que les jeux installés, avec l\'origine de l\'information', () => {
  const rep = buildReport({}, lib, { version: '0.40.3', platform: 'win32' });
  assert.strictEqual(rep.installedCount, 3);
  assert.deepStrictEqual(rep.byLauncher, { EA: 1, Epic: 1, Steam: 1 });
  const txt = reportText(rep, 'C:\\Users\\Marie');
  assert.match(txt, /\[Steam\] Alpha — fiche appmanifest de Steam/);
  assert.match(txt, /\[Epic\] Beta — nouveau launcher Epic/);
  assert.match(txt, /\[EA\] Delta — origine non notée/);
  assert.ok(!/Gamma/.test(txt), 'un jeu non installé n\'apparaît pas');
});

test('rapport : le nom d\'utilisateur est masqué partout (Windows et Linux)', () => {
  const rep = buildReport({
    steam: { dir: 'C:\\Users\\Marie\\Steam', libraries: ['C:\\Users\\Marie\\Steam', '/home/marie/.steam'], manifests: 3, installed: 2, notInstalled: 1, warnings: ['Dossier illisible : /home/marie/x'] },
    epic: { old: { path: 'C:\\ProgramData\\Epic', found: false, read: 0, games: 0, ignored: [{ title: 'Pack', reason: 'dlc', installPath: 'C:\\Users\\Marie\\Epic\\Pack' }] }, dat: { path: '', found: false, entries: 0 }, jsonl: { path: 'C:\\Users\\Marie\\AppData\\Local\\com.epicgames.eglv2\\installations.jsonl', found: true, lines: 4, entries: 2, skipped: [{ reason: 'incomplete' }], unmatched: [{ appName: 'Zed', installPath: 'D:\\Zed' }] }, recovered: 1, warnings: [] }
  }, lib, { version: '0.40.3', platform: 'win32' });
  const txt = reportText(rep, 'C:\\Users\\Marie');
  assert.ok(!/Marie|marie/.test(txt), 'aucune trace du nom d\'utilisateur :\n' + txt);
  assert.match(txt, /<utilisateur>/);
  assert.match(txt, /écarté : Pack — extension \(DLC\)/);
  assert.match(txt, /installé mais pas dans ta bibliothèque Epic : Zed/);
  assert.match(txt, /écarté : installation incomplète/);
});

test('rapport : parties pas encore lues = phrase claire, pas de plantage', () => {
  const txt = reportText(buildReport(null, { games: [] }, { platform: 'linux' }));
  assert.match(txt, /STEAM\n {2}Pas encore lu/);
  assert.match(txt, /EPIC GAMES\n {2}Pas encore lu/);
  assert.match(txt, /RECHERCHE SUR LES DISQUES\n {2}Pas lancée/);
  assert.match(txt, /Aucun\./);
});

test('rapport : les codes d\'origine du rapport et ceux de la fiche (app.js) sont les mêmes', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  const m = /const DETECT_WHY = \{([\s\S]*?)\n  \};/.exec(app);
  assert.ok(m, 'table DETECT_WHY trouvée');
  const keys = [...m[1].matchAll(/'([a-z-]+)':/g)].map(x => x[1]).sort();
  assert.deepStrictEqual(keys, Object.keys(WHY).sort());
});

test('rapport : branché (IPC, liste blanche du preload, bouton dans Options › Outils, ligne « Détection » dans la fiche)', () => {
  const root = path.join(__dirname, '..', 'src');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const pre = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
  assert.match(main, /on\('detectionTest'/);
  assert.doesNotMatch(main, /on\('detectionReport'/, '1.0 (audit M3) : le canal detectionReport, jamais appelé par l\'interface, est retiré');
  assert.match(pre, /'detectionTest'/);
  assert.doesNotMatch(pre, /'detectionReport'/);
  assert.match(app, /Tester la détection des jeux installés/);
  assert.match(app, /Détection : ' \+ DETECT_WHY/);
});
