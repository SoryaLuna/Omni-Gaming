'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dm = require('../src/core/datamove');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'omni-dm-')); }
function setup(files) {
  const root = tmp();
  const docs = path.join(root, 'Documents');
  const old = path.join(root, 'AppData', 'Omni Gaming', 'donnees');
  fs.mkdirSync(docs, { recursive: true });
  fs.mkdirSync(old, { recursive: true });
  for (const [n, c] of Object.entries(files || {})) fs.writeFileSync(path.join(old, n), c);
  return { root, docs, old, target: path.join(docs, 'Omni', 'Mes Données') };
}

test('première installation : le dossier Documents/Omni/Mes Données est créé et utilisé', () => {
  const s = setup();
  const r = dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old });
  assert.strictEqual(r.state, 'neuf');
  assert.strictEqual(r.dir, s.target);
  assert.ok(fs.existsSync(s.target));
});

test('déplacement : copie vérifiée, ancien dossier conservé avec une note, outils non touchés', () => {
  const s = setup({ 'bibliotheque.json': '{"games":[1,2,3]}', 'bibliotheque.json.bak': '{"games":[1]}', 'reglages.json': '{"steamId":"1"}', 'journal.txt': 'ligne\n' });
  fs.mkdirSync(path.join(s.old, 'outils'));
  fs.writeFileSync(path.join(s.old, 'outils', 'legendary.exe'), 'x');
  const r = dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old });
  assert.strictEqual(r.state, 'migre');
  assert.strictEqual(r.dir, s.target);
  for (const n of ['bibliotheque.json', 'bibliotheque.json.bak', 'reglages.json', 'journal.txt']) {
    assert.strictEqual(fs.readFileSync(path.join(s.target, n), 'utf8'), fs.readFileSync(path.join(s.old, n), 'utf8'), n);
  }
  assert.ok(fs.existsSync(path.join(s.old, 'DEPLACE.txt')));
  assert.ok(fs.existsSync(path.join(s.old, 'outils', 'legendary.exe')), 'les outils restent');
  assert.ok(!fs.existsSync(path.join(s.target, 'outils')), 'les outils ne sont pas copiés');
  assert.deepStrictEqual(fs.readdirSync(s.target).filter(f => f.includes('deplacement')), [], 'aucun fichier provisoire');
});

test('après le déplacement, les lancements suivants utilisent le nouveau dossier sans rien recopier', () => {
  const s = setup({ 'bibliotheque.json': '{"games":[1]}' });
  dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old });
  fs.writeFileSync(path.join(s.target, 'bibliotheque.json'), '{"games":[1,2]}');
  const r = dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old });
  assert.strictEqual(r.state, 'nouveau');
  assert.strictEqual(fs.readFileSync(path.join(s.target, 'bibliotheque.json'), 'utf8'), '{"games":[1,2]}');
});

test('nouveau dossier disparu après un déplacement : repli sur l\'ancien, qui a encore les données', () => {
  const s = setup({ 'bibliotheque.json': '{"games":[1]}' });
  dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old });
  fs.rmSync(path.join(s.docs, 'Omni'), { recursive: true });
  const r = dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old });
  assert.strictEqual(r.state, 'repli');
  assert.strictEqual(r.dir, s.old);
});

test('Documents introuvable : on reste dans l\'ancien dossier', () => {
  const s = setup({ 'bibliotheque.json': '{}' });
  const r = dm.resolveDataDir({ documentsDir: null, oldDir: s.old });
  assert.strictEqual(r.state, 'ancien');
  assert.strictEqual(r.dir, s.old);
});

test('copie qui ne correspond pas à l\'original : déplacement annulé, provisoires effacés, ancien dossier gardé', () => {
  const s = setup({ 'bibliotheque.json': '{"games":[1,2,3]}', 'reglages.json': '{"a":1}' });
  const x = Object.assign({}, fs, {
    copyFileSync: (a, b) => { fs.copyFileSync(a, b); if (path.basename(a) === 'reglages.json') fs.writeFileSync(b, 'abime'); }
  });
  const r = dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old, fsx: x });
  assert.strictEqual(r.state, 'ancien');
  assert.strictEqual(r.dir, s.old);
  assert.ok(!fs.existsSync(path.join(s.target, 'bibliotheque.json')), 'rien de gardé dans le nouveau dossier');
  assert.deepStrictEqual(fs.existsSync(s.target) ? fs.readdirSync(s.target) : [], []);
  assert.ok(!fs.existsSync(path.join(s.old, 'DEPLACE.txt')));
  assert.strictEqual(fs.readFileSync(path.join(s.old, 'bibliotheque.json'), 'utf8'), '{"games":[1,2,3]}');
});

test('dossier Documents non inscriptible : ancien dossier, aucune exception', () => {
  const s = setup({ 'bibliotheque.json': '{}' });
  const x = Object.assign({}, fs, { mkdirSync: () => { throw new Error('refusé'); } });
  const r = dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old, fsx: x });
  assert.strictEqual(r.state, 'ancien');
  assert.strictEqual(r.dir, s.old);
});

test('peekDataDir (lecture seule) : nouveau dossier s\'il a des données, sinon ancien', () => {
  const s = setup({ 'reglages.json': '{}' });
  assert.strictEqual(dm.peekDataDir({ documentsDir: s.docs, oldDir: s.old }), s.old);
  dm.resolveDataDir({ documentsDir: s.docs, oldDir: s.old });
  assert.strictEqual(dm.peekDataDir({ documentsDir: s.docs, oldDir: s.old }), s.target);
  assert.strictEqual(dm.peekDataDir({ documentsDir: null, oldDir: s.old }), s.old);
});

test('chemins : Sauvegarde jeux est à côté de Mes Données', () => {
  assert.strictEqual(dm.savesDir('/d'), path.join('/d', 'Omni', 'Sauvegarde jeux'));
  assert.strictEqual(dm.newDataDir('/d'), path.join('/d', 'Omni', 'Mes Données'));
});
