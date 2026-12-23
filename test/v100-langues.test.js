'use strict';
// 1.0 : les langues. Ce test BLOQUE la publication (release.yml lance toute la suite avant de fabriquer les fichiers) si :
//  - un texte français écrit dans le code n'a ni version anglaise (src/shared/lang-en.js) ni place dans la liste « gardés » (scripts/i18n-keep.json) ;
//  - une phrase anglaise est mal faite (trou qui n'existe pas dans le français, texte vide, français resté dedans) ;
//  - le traducteur (src/shared/i18n.js) se comporte mal (pluriels, trous, espaces, listes).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const scan = require('../scripts/i18n-scan');
const dict = require('../src/shared/lang-en.js');
const I18n = require('../src/shared/i18n');

function fresh() {
  I18n.register('en-US', dict);
  I18n.setLang('en-US');
  return I18n;
}

test('couverture : tout texte français du code a son anglais (ou est gardé en français exprès)', () => {
  const found = scan.scanAll();                       // clé → { kind, where }  (hors textes « gardés »)
  const missing = [];
  for (const [k, v] of found) {
    if (!Object.prototype.hasOwnProperty.call(dict, k)) missing.push(k.replace(/\n/g, '\\n') + '   ← ' + v.where[0]);
  }
  assert.deepStrictEqual(missing.slice(0, 25), [],
    missing.length + ' texte(s) français sans anglais. Ajoute-les dans src/shared/lang-en.js (ou, pour du journal / un diagnostic, dans scripts/i18n-keep.json).');
});

test('la liste « gardés » est bien formée et ne double rien', () => {
  const keep = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/i18n-keep.json'), 'utf8'));
  assert.ok(keep._pourquoi && keep.gardes && typeof keep.gardes === 'object');
  const all = [];
  for (const f of Object.keys(keep.gardes)) {
    assert.ok(fs.existsSync(path.join(ROOT, 'src', f)), 'fichier inconnu dans la liste « gardés » : ' + f);
    for (const k of keep.gardes[f]) { assert.equal(typeof k, 'string'); all.push(k); }
  }
  assert.strictEqual(new Set(all).size, all.length, 'un texte gardé est écrit deux fois');
  for (const k of all) assert.ok(!Object.prototype.hasOwnProperty.call(dict, k), 'à la fois gardé et traduit : ' + k.slice(0, 60));
});

test('chaque phrase anglaise est bien faite (trous, vides, français oublié ; 1.0.1 : les trous nommés de I18N.t, comme {size}, sont permis)', () => {
  const problems = [];
  const KNOWN_FR = /Mes Données|Sauvegarde jeux|<utilisateur>|Français/;   // noms de dossiers et repères du programme : restent tels quels
  for (const [k, v] of Object.entries(dict)) {
    if (typeof v !== 'string' || !v.trim()) { problems.push('vide : ' + k.slice(0, 50)); continue; }
    const n = k.split('{}').length - 1;
    const refs = [...v.matchAll(/\{(\d+)(?::[^|{}]*\|[^{}]*)?\}/g)].map(m => +m[1]);
    const plain = (v.match(/\{\}/g) || []).length;
    if (plain > n) problems.push('trop de {} (' + plain + ' pour ' + n + ') : ' + k.slice(0, 60));
    if (refs.length && Math.max(...refs) >= n) problems.push('trou {' + Math.max(...refs) + '} qui n\'existe pas : ' + k.slice(0, 60));
    if (n === 0 && /\{[^}]*\}/.test(v.replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, '')) && !/\{\d/.test(v)) problems.push('accolades dans une phrase sans trou : ' + k.slice(0, 60));
    if (/[éèêëàâùûüôîïçœ«»]/.test(v) && !KNOWN_FR.test(v)) problems.push('français resté dans l\'anglais : ' + v.slice(0, 60));
    if (/  /.test(v.trim()) && !/  /.test(k.trim())) problems.push('double espace : ' + v.slice(0, 60));
  }
  assert.deepStrictEqual(problems.slice(0, 20), []);
});

test('traducteur : textes simples, trous, nombres, pluriels', () => {
  const T = fresh();
  assert.strictEqual(T.tr('Jouer'), 'Play');
  assert.strictEqual(T.tr('Installer'), 'Install');
  assert.strictEqual(T.tr('  Jouer '), '  Play ', 'les espaces autour sont gardés');
  assert.strictEqual(T.tr('Texte qui n\'existe pas du tout'), 'Texte qui n\'existe pas du tout', 'sans ligne : le français reste');
  assert.strictEqual(T.tr('Omni Gaming 1.2.3 est prêt'), 'Omni Gaming 1.2.3 is ready');
  assert.strictEqual(T.tr('Version 1.2.3 installée · à jour.'), 'Version 1.2.3 installed · up to date.');
  assert.strictEqual(T.tr('1 jeu restauré'), '1 game restored');
  assert.strictEqual(T.tr('3 jeux restaurés'), '3 games restored');
  assert.strictEqual(T.tr('0 jeu restauré'), '0 games restored');
  assert.strictEqual(T.tr('Aucun jeu ne correspond à « Hades ».'), 'No game matches “Hades”.');
});

test('traducteur : un nombre devant un mot traduit, une liste de morceaux, une espace au bord', () => {
  const T = fresh();
  assert.strictEqual(T.tr('3 jeux ajoutés'), '3 games added');
  assert.strictEqual(T.tr('1 jeu ajouté'), '1 game added');
  assert.strictEqual(T.tr('Import terminé : 3 jeux ajoutés, 1 jeu catégorisé.'), 'Import finished: 3 games added, 1 game categorized.');
  assert.strictEqual(T.tr('Retirer des favoris : Hades'), 'Remove from favorites: Hades');
  assert.strictEqual(T.tr('Ajouter aux favoris : Half-Life, Alyx'), 'Add to favorites: Half-Life, Alyx', 'un titre avec virgule n\'est pas coupé');
  assert.strictEqual(T.tr('3 jeux sauvegardés'), '3 games saved');
  assert.strictEqual(T.tr('Half-Life, Alyx'), 'Half-Life, Alyx', 'un titre de jeu reste tel quel');
});

test('traducteur : guillemets collés quand un texte est coupé autour d\'un nom', () => {
  const T = fresh();
  assert.strictEqual(T.tr('Thème prédéfini « '), 'Preset theme “');
  assert.ok(/^”: /.test(T.tr(' » : ses couleurs sont fixes et ton thème « Personnalisé » n\'est pas touché.')));
});

test('traducteur : changer de langue, français intact, plural()', () => {
  const T = fresh();
  assert.strictEqual(T.setLang('fr'), 'fr');
  assert.strictEqual(T.tr('Jouer'), 'Jouer');
  assert.strictEqual(T.plural(0, 'jeu', 'jeux'), '0 jeu');
  assert.strictEqual(T.plural(2, 'jeu', 'jeux'), '2 jeux');
  T.setLang('en-US');
  assert.strictEqual(T.plural(1, 'jeu', 'jeux'), '1 game');
  assert.strictEqual(T.plural(0, 'jeu', 'jeux'), '0 games');
  assert.strictEqual(T.setLang('xx'), 'fr', 'langue inconnue : français');
  assert.strictEqual(T.fromSystem('fr-CA'), 'fr');
  assert.strictEqual(T.fromSystem('de-DE'), 'en-US');
  assert.deepStrictEqual(T.LANGS.map(l => l[0]), ['fr', 'en-US']);
});

test('« Terminé » : un seul mot pour le bouton de l\'accueil, du clavier et du statut', () => {
  const T = fresh();
  assert.strictEqual(T.tr('Terminé'), 'Done');
});

test('anglais : les mots de l\'interface les plus vus sont les bons', () => {
  const T = fresh();
  const want = {
    'Annuler': 'Cancel', 'Fermer': 'Close', 'Retour': 'Back', 'Synchroniser': 'Sync', 'Bibliothèque': 'Library', 'Favoris': 'Favorites',
    'Boutiques': 'Stores', 'Connexion': 'Connection', 'Accueil': 'Home', 'À quoi jouer ?': 'What to play?', 'Logiciel': 'Software',
    'Doublons': 'Duplicates', 'Installés': 'Installed', 'Tous': 'All', 'Quitter': 'Quit'
  };
  for (const [fr, en] of Object.entries(want)) assert.strictEqual(T.tr(fr), en, fr);
});

test('les écrans chargent bien l\'anglais (page bureau, console, processus principal)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
  assert.ok(/shared\/i18n\.js/.test(html) && /shared\/lang-en\.js/.test(html), 'index.html doit charger i18n.js puis lang-en.js');
  assert.ok(html.indexOf('shared/i18n.js') < html.indexOf('shared/lang-en.js'), 'i18n.js avant lang-en.js');
  const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  assert.ok(/register\('en-US', require\('\.\/shared\/lang-en'\)\)/.test(main));
  const consoleHtml = fs.readdirSync(path.join(ROOT, 'src/renderer')).filter(f => /\.html$/.test(f));
  for (const f of consoleHtml) {
    const h = fs.readFileSync(path.join(ROOT, 'src/renderer', f), 'utf8');
    if (/i18n\.js/.test(h)) assert.ok(/lang-en\.js/.test(h), f + ' charge i18n.js sans lang-en.js');
  }
});

test('anglais : tailles (Go → GB), temps relatif (« il y a 3 h ») et petits mots isolés', () => {
  const T = require('../src/shared/i18n');
  T.register('en-US', require('../src/shared/lang-en'));
  T.setLang('en-US');
  try {
    assert.equal(T.tr('12,5\u00A0Go').replace(/\u00A0/g, ' '), '12.5 GB');
    assert.equal(T.tr('1\u00A0234\u00A0Mo').replace(/\u00A0/g, ' '), '1,234 MB');
    assert.equal(T.tr('12\u00A0Go libres sur 100\u00A0Go').replace(/\u00A0/g, ' '), '12 GB free of 100 GB');
    assert.equal(T.tr('3 Ko/s').replace(/\u00A0/g, ' '), '3 KB/s');
    assert.equal(T.tr('Mes Gogos'), 'Mes Gogos', 'seuls les nombres suivis d\'une unité changent');
    assert.equal(T.tr('il y a 7 h'), '7 h ago');
    assert.equal(T.tr('il y a 1 jour'), '1 day ago');
    assert.equal(T.tr('il y a 3 jours'), '3 days ago');
    assert.equal(T.tr('il y a 1 mois'), '1 month ago');
    assert.equal(T.tr('il y a 2 ans'), '2 years ago');
    for (const [fr, en] of [['Inconnu', 'Unknown'], ['Stockage', 'Storage'], ['Continuer', 'Continue'], ['Trier', 'Sort'], ['Steam Famille', 'Steam Family'], ['Informations', 'Information'], ['Mode console', 'Console mode'], ['Mode bureau', 'Desktop mode']]) assert.equal(T.tr(fr), en, fr);
    assert.equal(T.tr('Teinte moins'), 'Less Hue');
  } finally { T.setLang('fr'); }
  assert.equal(T.tr('12,5\u00A0Go'), '12,5\u00A0Go', 'en français, rien ne change');
});
