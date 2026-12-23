'use strict';
// 1.1.2 : la « Roue des choix » intégrée à Omni (protocole isolé, enregistrements vérifiés, traduction, branchement bureau et console).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const roue = require('../src/core/roue');

const SRC = path.join(__dirname, '..', 'src');
const read = (rel) => fs.readFileSync(path.join(SRC, ...rel.split('/')), 'utf8');

test('protocole : seuls les fichiers prévus de la roue sont servis', () => {
  const ok = roue.resolve(roue.PAGE + '?mode=console&lang=en-US', SRC);
  assert.equal(ok.file, path.join(SRC, 'renderer', 'roue', 'roue.html'));
  assert.match(ok.type, /^text\/html/);
  for (const rel of Object.keys(roue.SERVED)) assert.ok(fs.existsSync(path.join(SRC, ...rel.split('/'))), 'fichier servi absent : ' + rel);
  for (const bad of ['omni-roue://app/main.js', 'omni-roue://app/renderer/app.js', 'omni-roue://app/renderer/roue/..%2F..%2Fmain.js', 'omni-roue://app/renderer/roue/%2e%2e/%2e%2e/main.js',
    'omni-roue://autre/renderer/roue/roue.html', 'file:///renderer/roue/roue.html', 'https://app/renderer/roue/roue.html', 'pas une adresse', 'omni-roue://app/toString']) {
    assert.equal(roue.resolve(bad, SRC), null, bad);
  }
});

test('tout fichier chargé par la page de la roue est dans la liste servie', () => {
  const html = read('renderer/roue/roue.html');
  const wanted = [...html.matchAll(/<(?:script|link)[^>]*\bdata-omni\b[^>]*?(?:src|href)="([^"]+)"/g)].map(m => m[1]);
  assert.ok(wanted.length >= 6, 'les scripts et la feuille d\'Omni sont dans la page');
  for (const w of wanted) assert.ok(roue.resolve(new URL(w, roue.PAGE).href, SRC), 'non servi : ' + w);
});

test('la page de la roue ne peut ouvrir aucune connexion et ne contient plus l\'ancien système de mise à jour', () => {
  const html = read('renderer/roue/roue.html');
  assert.match(html, /default-src 'none'/);
  assert.match(html, /connect-src 'none'/);
  for (const gone of ['updLoader', 'updDlg', 'S.updUrl', 'Mettre à jour l\'application', 'Mes Roues des Choix']) assert.ok(!html.includes(gone), 'encore là : ' + gone);
  const index = read('renderer/index.html');
  assert.match(index, /frame-src omni-roue:;/);
});

test('noms de fichiers : jamais de dossier, seulement les types prévus', () => {
  assert.equal(roue.safeName('2026-12-22.json'), '2026-12-22.json');
  assert.equal(roue.safeName('Mes jeux : soir?.csv'), 'Mes jeux _ soir_.csv');
  assert.equal(roue.safeName('con.txt'), '_con.txt');
  for (const bad of ['../x.json', 'a\\b.json', '/etc/passwd', 'virus.exe', 'script.bat', 'sans-extension', '', null]) assert.equal(roue.safeName(bad), '', String(bad));
});

test('enregistrements : Documents › Omni › Roue Des choix, sans écraser, 50 sauvegardes au plus', async () => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-roue-'));
  const base = path.join(docs, 'Omni', 'Roue Des choix');
  assert.equal(await roue.write(docs, 'Sauvegarde', 'roue.json', '{"a":1}'), 'roue.json');
  assert.equal(await roue.write(docs, 'Sauvegarde', 'roue.json', '{"a":2}'), 'roue (2).json');
  assert.equal(fs.readFileSync(path.join(base, 'Sauvegarde', 'roue.json'), 'utf8'), '{"a":1}');
  assert.equal(await roue.write(docs, 'Sauvegarde', 'image.png', new Uint8Array([1, 2, 3]).buffer), 'image.png');
  assert.equal(fs.statSync(path.join(base, 'Sauvegarde', 'image.png')).size, 3);
  for (const f of roue.FOLDERS) assert.ok(fs.existsSync(path.join(base, f)), 'dossier créé : ' + f);
  // refusé : autre dossier, autre type, autre forme de contenu, trop gros
  assert.equal(await roue.write(docs, '..', 'x.json', 'x'), null);
  assert.equal(await roue.write(docs, 'Sauvegarde', 'x.exe', 'x'), null);
  assert.equal(await roue.write(docs, 'Sauvegarde', 'x.json', { a: 1 }), null);
  assert.equal(await roue.write(docs, 'Sauvegarde', 'x.json', new Uint8Array(roue.MAX_BYTES + 1)), null);
  assert.equal(await roue.write(null, 'Sauvegarde', 'x.json', 'x'), null);
  // sauvegarde du jour : remplacée ; au-delà de 50 jours, les plus anciennes partent ; les autres fichiers restent
  fs.writeFileSync(path.join(base, 'BackUp', 'note-perso.txt'), 'à garder');
  for (let d = 1; d <= 55; d++) {
    const date = new Date(Date.UTC(2026, 0, d)).toISOString().slice(0, 10);
    await roue.write(docs, 'BackUp', date + '.json', String(d));
  }
  await roue.write(docs, 'BackUp', '2026-02-24.json', 'dernier');
  const list = fs.readdirSync(path.join(base, 'BackUp')).sort();
  assert.equal(list.filter(n => n.endsWith('.json')).length, 50);
  assert.ok(list.includes('note-perso.txt'));
  assert.ok(!list.includes('2026-01-05.json') && list.includes('2026-01-06.json'));
  assert.equal(fs.readFileSync(path.join(base, 'BackUp', '2026-02-24.json'), 'utf8'), 'dernier');
});

test('programme principal : protocole déclaré, commandes de la roue vérifiées, seule la page d\'Omni peut les appeler', () => {
  const main = read('main.js');
  assert.match(main, /registerSchemesAsPrivileged\(\[\{ scheme: roue\.SCHEME/);
  assert.match(main, /protocol\.handle\(roue\.SCHEME/);
  for (const n of ['roueWrite', 'roueOpen', 'roueImage']) {
    assert.ok(main.includes("on('" + n + "'"), n);
    assert.ok(read('preload.js').includes("'" + n + "'"), n + ' (preload)');
  }
  assert.match(main, /event\.sender === win\.webContents && frame && !frame\.parent && String\(frame\.url\)\.startsWith\('file:\/\/'\)/);   // 1.1.10
});

test('bureau et console : le bouton, la page et la manette', () => {
  const app = read('renderer/app.js'), con = read('renderer/console.js'), omni = read('renderer/roue/omni.js');
  assert.match(app, /id: 'what-roue'/);
  assert.match(app, /view === 'roue' && window\.OmniRoueHost/);
  assert.match(con, /S\.view === 'roue' && k !== 'menu'/);
  assert.match(con, /if \(S\.view === 'roue'\) \{ A\.showView\('what'\); return; \}/);
  assert.match(omni, /padPoll = function \(\) \{\};/, 'la roue ne lit plus la manette elle-même');
  assert.match(read('renderer/index.html'), /<script src="roue-host\.js"><\/script>/);
});

test('anglais : tous les textes de la roue ont leur traduction', () => {
  const { roueTexts } = require('../scripts/roue-textes');
  const dict = Object.assign({}, require('../src/shared/lang-en.js'), require('../src/renderer/roue/lang-en-roue.js'));
  const missing = [...roueTexts().keys()].filter(k => dict[k] === undefined);
  assert.deepStrictEqual(missing.slice(0, 20), [], missing.length + ' texte(s) sans anglais (voir node scripts/roue-textes.js --missing)');
  for (const [k, v] of Object.entries(require('../src/renderer/roue/lang-en-roue.js'))) assert.ok(typeof v === 'string' && v.trim(), 'vide : ' + k);
});
