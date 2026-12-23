'use strict';
// 1.1.1 : journal lisible (heure locale, un titre par jour, résumé du jour, « HH:MM:SS | [NIVEAU] | Source | message »).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const j = require('../src/core/journal');

const D = (y, m, d, h, mi, s) => new Date(y, m - 1, d, h || 0, mi || 0, s || 0);   // heure locale, comme le programme

test('niveaux : erreur, avertissement, information', () => {
  assert.strictEqual(j.levelOf('Erreur : ReferenceError: isCtrlR is not defined'), 'ERREUR');
  assert.strictEqual(j.levelOf('Outils : vérification de Legendary impossible — GitHub limite temporairement les demandes'), 'ERREUR');
  assert.strictEqual(j.levelOf('Boutique epic : navigation refusée (pas en https).'), 'AVERT.');
  assert.strictEqual(j.levelOf('Discord : page connectée, la connexion est dans le stockage de la page (oui).'), 'INFO');
  assert.strictEqual(j.levelOf('Omni Gaming 1.1.1 démarre'), 'INFO');
});

test('source et message : début court = source ; début long = source raccourcie, message entier', () => {
  assert.deepStrictEqual(j.splitSource('Outils : vérification faite'), { source: 'Outils', message: 'vérification faite' });
  assert.deepStrictEqual(j.splitSource('Sans deux-points du tout'), { source: 'Omni', message: 'Sans deux-points du tout' });
  const r = j.splitSource('Connexion Steam (téléchargements) : fenêtre d\'Aurelia ouverte');
  assert.strictEqual(r.source, 'Connexion Steam');
  assert.strictEqual(r.message, 'Connexion Steam (téléchargements) : fenêtre d\'Aurelia ouverte', 'rien ne se perd');
  assert.ok(j.splitSource('x'.repeat(30) + ' : y').source.length <= 16);
});

test('une entrée : heure locale, niveau et source alignés, lignes suivantes (trace d\'erreur) décalées', () => {
  const e = j.formatEntry(D(2026, 12, 18, 9, 14, 2), 'Steam : connexion refusée\n    at truc (fichier.js:1:1)\n    at autre (x.js:2:2)');
  const lines = e.text.split('\n');
  assert.match(lines[0], /^ {2}09:14:02 \| \[AVERT\.\] \| Steam {12}\| connexion refusée$/);
  assert.strictEqual(lines.length, 4);
  assert.ok(lines[1].startsWith(' '.repeat(lines[0].indexOf('connexion'))) && /at truc/.test(lines[1]));
  assert.strictEqual(lines[3], '');
  assert.strictEqual(e.level, 'AVERT.');
});

test('fichier : bandeau au début, titre du jour avec le jour de la semaine, résumé du jour précédent quand le jour change', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-j-'));
  const file = path.join(dir, 'journal.txt');
  let now = D(2026, 12, 17, 18, 5, 11);   // jeudi
  const w = j.createWriter({ fs, file, now: () => now });
  w.write('Init : démarrage d\'Omni Gaming 1.1.1');
  now = D(2026, 12, 17, 18, 12, 40); w.write('Epic : installation de « Alan Wake » terminée');
  now = D(2026, 12, 17, 19, 40, 2); w.write('Outils : vérification de Nile impossible — GitHub limite');
  now = D(2026, 12, 18, 9, 14, 2); w.write('Init : démarrage d\'Omni Gaming 1.1.1');   // vendredi
  const t = fs.readFileSync(file, 'utf8');
  assert.ok(t.startsWith('='.repeat(80) + '\n OMNI GAMING - JOURNAL D\'ACTIVITÉ'));
  assert.ok(t.includes(' Jeudi 17 décembre 2026') && t.includes(' Vendredi 18 décembre 2026'));
  assert.ok(t.indexOf(' Jeudi 17 décembre 2026') < t.indexOf(' Vendredi 18 décembre 2026'), 'ordre chronologique, le plus récent en bas');
  assert.match(t, /Résumé du jour : 3 entrées \| 0 avertissement \| 1 erreur\n/);
  assert.ok(t.indexOf('Résumé du jour') < t.indexOf(' Vendredi 18 décembre 2026'), 'le résumé est écrit à la fin du jour qui se termine');
  assert.ok(!/\d{4}-\d{2}-\d{2}T\d\d:\d\d/.test(t), 'plus d\'heure UTC au format ISO');
});

test('redémarrage le même jour : pas de nouveau titre, le résumé compte aussi les lignes d\'avant ; vieux journal à l\'ancien format : un titre est ajouté', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-j-'));
  const file = path.join(dir, 'journal.txt');
  let now = D(2026, 12, 18, 9, 0, 0);
  j.createWriter({ fs, file, now: () => now }).write('A : un');
  now = D(2026, 12, 18, 10, 0, 0);
  const w2 = j.createWriter({ fs, file, now: () => now });   // « redémarrage »
  w2.write('A : deux');
  assert.strictEqual((fs.readFileSync(file, 'utf8').match(/^ Vendredi /gm) || []).length, 1, 'un seul titre pour le vendredi');
  now = D(2026, 12, 19, 8, 0, 0);
  w2.write('A : trois');
  assert.match(fs.readFileSync(file, 'utf8'), /Résumé du jour : 2 entrées/);
  // ancien format
  const old = path.join(dir, 'ancien.txt');
  fs.writeFileSync(old, '[2026-12-16T07:37:05.070Z] Discord : session sur le disque au démarrage\n');
  j.createWriter({ fs, file: old, now: () => D(2026, 12, 21, 12, 0, 0) }).write('Init : suite');
  const t = fs.readFileSync(old, 'utf8');
  assert.ok(t.startsWith('[2026-12-16T07:37:05.070Z]') && t.includes(' Lundi 21 décembre 2026') && !t.includes('Résumé du jour'), 'rien de l\'ancien contenu n\'est perdu ni résumé inventé');
});

test('main.js : le journal passe par core/journal.js et le rapport « Copier le diagnostic » (logtail) lit toujours du texte', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(/journalCore\.createWriter/.test(main) && !/toISOString\(\) \+ '\] ' \+ message/.test(main));
  const { tail } = require('../src/core/logtail');
  const e = j.formatEntry(D(2026, 12, 18, 9, 14, 2), 'Steam : bonjour test@example.com').text;
  assert.ok(/«e-mail»/.test(tail(e)));
});

test('1.1.3 : la date du jour en toutes lettres ; un titre écrit par une version d\'avant est reconnu (pas de doublon le jour de la mise à jour)', () => {
  assert.ok(j.dayHeader(D(2027, 1, 1, 8, 0, 0)).includes(' Vendredi 1er janvier 2027'));
  assert.ok(j.dayHeader(D(2027, 2, 2, 8, 0, 0)).includes(' Mardi 2 février 2027'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-j-'));
  const file = path.join(dir, 'journal.txt');
  fs.writeFileSync(file, 'x\n' + '-'.repeat(80) + '\n 2026-12-22 (Mardi)\n' + '-'.repeat(80) + '\n  09:00:00 | [INFO]   | A                | un\n');
  j.createWriter({ fs, file, now: () => D(2026, 12, 22, 10, 0, 0) }).write('A : deux');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('Mardi 22 décembre 2026'));
  assert.strictEqual(j.scanTail(j.dayHeader(D(2026, 8, 1, 0, 0, 0))).day, '2026-08-01');
});
