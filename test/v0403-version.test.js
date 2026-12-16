'use strict';
// 0.40.3 : version, documents, patch note GitHub, règles de la console et fins de ligne.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const sha1 = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');

test('0.40.3 version : package.json, Nouveautés, patch note, LISEZ-MOI et guide Linux', () => {
  assert.equal(pkg.version, '0.40.3');
  const nouveautes = require('../src/core/nouveautes');
  assert.equal(nouveautes.NOTES[0].version, '0.40.3');
  const lisez = read('LISEZ-MOI.txt');
  assert.ok(lisez.includes('OMNI GAMING – version 0.40.3') && lisez.includes('NOUVEAUTÉS DE LA 0.40.3'));
  const guide = read('linux/GUIDE-LINUX-NIXOS.txt');
  assert.ok(guide.startsWith('OMNI GAMING 0.40.3') && guide.includes('OmniGaming-0.40.3-x86_64.AppImage') && guide.includes('NOUVEAUTÉS DE LA 0.40.3'));
  assert.ok(guide.includes('~/.local/share/omni-gaming/OmniGaming.AppImage'), 'le lien stable est expliqué');
  assert.ok(/Heroic/.test(guide) && /Lutris/.test(guide) && /Wayland/.test(guide));
  assert.ok(!/« Redémarrer en mode console » \(Windows seulement\)/.test(guide), 'sous Linux aussi maintenant');
});

test('0.40.3 patch note GitHub : en tête du fichier lu par la publication, structuré, honnête sur ce qui n\'est pas testé', () => {
  const n = read('docs/notes-de-version.md');
  assert.match(n, /^## Omni Gaming 0\.40\.3\r?\n/);
  for (const h of ['### Télécharger', '### En bref', '### Jeux installés : mieux détectés', '### Mode console', '### Succès Steam', '### Windows : icône et raccourcis', '### Linux : AppImage plus stable',
    '### Mise à jour : ce qu\'il faut savoir', '### Ce qui n\'a pas pu être vérifié', '### Choix faits, et ce qui n\'est pas dans cette version']) assert.ok(n.includes(h), h);
  assert.ok(n.includes('OmniGaming-0.40.3-installateur.exe') && n.includes('OmniGaming-0.40.3-x86_64.AppImage'), 'les vrais noms de fichiers');
  assert.ok(/Flatpak/.test(n) && /Wayland/.test(n) && /GPL|DRM/.test(n));
  assert.ok(n.includes('# Historique des versions précédentes') && n.includes('## Omni Gaming 0.40.2') && n.includes('## Omni Gaming 0.40.0'), 'l\'historique reste dessous');
  assert.ok(n.length < 120000, 'la page d\'une version GitHub accepte 125 000 caractères au plus');
  const art = pkg.build.nsis.artifactName.replace('${version}', '0.40.3').replace('${ext}', 'exe');
  assert.ok(n.includes(art), 'nom de l\'installateur = celui de electron-builder');
});

test('0.40.3 documents : LISEZ-MOI garde son double BOM et ses CRLF, le guide Linux et tous les .sh restent en LF, les .bat / .ps1 en ASCII + CRLF', () => {
  const d = fs.readFileSync(path.join(ROOT, 'LISEZ-MOI.txt'));
  assert.equal(d.slice(0, 6).toString('hex'), 'efbbbfefbbbf');
  const txt = d.toString('utf8');
  assert.equal((txt.match(/\r\n/g) || []).length, (txt.match(/\n/g) || []).length, 'aucun retour sans CR');
  assert.ok(!read('linux/GUIDE-LINUX-NIXOS.txt').includes('\r'));
  for (const dir of ['linux', 'scripts']) for (const f of fs.readdirSync(path.join(ROOT, dir)).filter(x => x.endsWith('.sh'))) assert.ok(!fs.readFileSync(path.join(ROOT, dir, f), 'utf8').includes('\r'), dir + '/' + f + ' doit rester en LF');
  for (const f of fs.readdirSync(path.join(ROOT, 'windows')).filter(x => /\.(bat|ps1)$/.test(x))) {
    const b = fs.readFileSync(path.join(ROOT, 'windows', f));
    assert.ok(![...b].some(c => c > 127), 'windows/' + f + ' : ASCII seulement');
    const s = b.toString('latin1');
    assert.equal((s.match(/\r\n/g) || []).length, (s.match(/\n/g) || []).length, 'windows/' + f + ' : CRLF');
  }
  const bat = fs.readFileSync(path.join(ROOT, 'Demarrer.bat'));
  assert.ok(![...bat].some(c => c > 127) && (bat.toString('latin1').match(/\r\n/g) || []).length === (bat.toString('latin1').match(/\n/g) || []).length, 'Demarrer.bat : ASCII + CRLF');
});

test('0.40.3 console : console.css est inchangé ; console.js suit son verrou (modifié exprès pour la fenêtre Éteindre / Redémarrer, la barre d\'aide cliquable et « Écran »)', () => {
  const lock = require('./console-lock');
  assert.equal(sha1('src/renderer/console.css'), lock.css);
  assert.equal(lock.css, 'ff86dc61d744760e6a29fb7454e9fb23b114f1d9', 'console.css : empreinte d\'origine');
  assert.equal(sha1('src/renderer/console.js'), lock.js);
  assert.ok(/0\.40\.3 : \(demandé/.test(read('test/console-lock.js')), 'le changement est noté dans le verrou');
});

test('0.40.3 règles : licence GPL, Electron, aucun lancement de mot de passe, pas de signature Windows', () => {
  assert.equal(pkg.license, 'GPL-3.0-or-later');
  assert.ok(pkg.devDependencies && pkg.devDependencies.electron);
  assert.ok(!/forceCodeSigning|certificateFile|signtoolOptions/i.test(JSON.stringify(pkg.build)), 'pas de signature Windows');
});
