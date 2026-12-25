'use strict';
// 1.3.5 : le Flatpak choisit une fois son dossier de données et n'en change plus (retour d'essai sur Bazzite : « j'ai dû me reconnecter »).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pickFlatpakDir, CHOICE_FILE } = require('../src/core/datadir');

function place() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-flat-'));
  const own = path.join(root, 'flatpak', 'Omni Gaming'), shared = path.join(root, 'config', 'Omni Gaming');
  const put = (dir, rel, hour) => {
    const f = path.join(dir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, 'x');
    if (hour) { const d = new Date('2026-12-24T' + hour + ':00Z'); fs.utimesSync(f, d, d); }
  };
  return { own, shared, put, pick: () => pickFlatpakDir(own, shared, fs), kept: () => JSON.parse(fs.readFileSync(path.join(own, CHOICE_FILE), 'utf8')).dossier };
}

test('première installation sans AppImage : dossier du Flatpak, et il le garde quand l\'AppImage apparaît', () => {
  const w = place();
  assert.equal(w.pick(), w.own);
  assert.equal(w.kept(), 'flatpak');
  w.put(w.own, 'legendary/user.json', '16:54');
  w.put(w.shared, 'donnees/x');
  w.put(w.shared, 'Local State');
  assert.equal(w.pick(), w.own, 'ouvrir l\'AppImage une fois ne fait plus basculer');
});

test('venir de l\'AppImage : ses jeux et ses connexions sont repris, et le choix reste', () => {
  const w = place();
  w.put(w.shared, 'gog/auth.json', '10:00');
  assert.equal(w.pick(), w.shared);
  assert.equal(w.kept(), 'appimage');
  assert.equal(w.pick(), w.shared);
});

test('les deux dossiers existent déjà : celui de la connexion la plus récente (cas du retour d\'essai)', () => {
  const w = place();
  w.put(w.own, 'Local State'); w.put(w.own, 'legendary/user.json', '16:54'); w.put(w.own, 'aurelia/compte', '17:01');
  w.put(w.shared, 'Local State'); w.put(w.shared, 'legendary/user.json', '18:13'); w.put(w.shared, 'gog/auth.json', '18:19');
  assert.equal(w.pick(), w.shared, 'reconnecté dans le dossier commun : il est gardé');
});

test('les deux existent, mais aucune connexion dans celui de l\'AppImage : dossier du Flatpak', () => {
  const w = place();
  w.put(w.own, 'Local State'); w.put(w.own, 'aurelia/compte', '16:52');
  w.put(w.shared, 'donnees/x'); w.put(w.shared, 'Local State');
  assert.equal(w.pick(), w.own);
});

test('aucune connexion nulle part : comme avant, le dossier de l\'AppImage', () => {
  const w = place();
  w.put(w.own, 'Local State');
  w.put(w.shared, 'Local State');
  assert.equal(w.pick(), w.shared);
});

test('choix illisible : on rechoisit, sans planter', () => {
  const w = place();
  w.put(w.own, CHOICE_FILE);
  w.put(w.shared, 'nile/user.json', '12:00');
  assert.equal(w.pick(), w.shared);
  assert.equal(w.kept(), 'appimage');
});

test('dossier de l\'AppImage repris puis supprimé : on rechoisit au lieu de repartir d\'un dossier vide', () => {
  const w = place();
  w.put(w.shared, 'gog/auth.json', '10:00');
  assert.equal(w.pick(), w.shared);
  w.put(w.own, 'donnees/x');
  fs.rmSync(w.shared, { recursive: true, force: true });
  assert.equal(w.pick(), w.own);
  assert.equal(w.kept(), 'flatpak');
});
