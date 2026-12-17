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
  // 1.0 : la version a avancé ; les notes de la 0.40.3 restent dans LISEZ-MOI et dans le guide (la version en cours : voir v100-version.test.js)
  const V = pkg.version;
  assert.match(V, /^(0\.40\.[3-9]|[1-9]\d*\.\d+\.\d+)$/);
  const nouveautes = require('../src/core/nouveautes');
  assert.equal(nouveautes.NOTES[0].version, V);
  const lisez = read('LISEZ-MOI.txt');
  assert.ok(lisez.includes('OMNI GAMING – version ' + V) && lisez.includes('NOUVEAUTÉS DE LA ' + V) && lisez.includes('NOUVEAUTÉS DE LA 0.40.3'));
  const guide = read('linux/GUIDE-LINUX-NIXOS.txt');
  assert.ok(guide.startsWith('OMNI GAMING ' + V) && guide.includes('OmniGaming-' + V + '-x86_64.AppImage') && guide.includes('NOUVEAUTÉS DE LA ' + V) && guide.includes('NOUVEAUTÉS DE LA 0.40.3'));
  assert.ok(guide.includes('~/.local/share/omni-gaming/OmniGaming.AppImage'), 'le lien stable est expliqué');
  assert.ok(/Heroic/.test(guide) && /Lutris/.test(guide) && /Wayland/.test(guide));
  assert.ok(!/« Redémarrer en mode console » \(Windows seulement\)/.test(guide), 'sous Linux aussi maintenant');
});

test('0.40.3 patch note GitHub : format fixe (résumé, Nouveautés, À savoir, Télécharger), longueur libre, seulement la version en cours ; le détail et les anciennes versions sont dans l\'historique', () => {
  const n = read('docs/notes-de-version.md');
  assert.match(n, new RegExp('^## Omni Gaming ' + pkg.version.replace(/\./g, '\\.') + '\\r?\\n'));
  for (const h of ['### Nouveautés', '### À savoir', '### Télécharger']) assert.ok(n.includes(h), h);
  assert.ok(n.length > 300 && n.length < 100000, 'longueur libre (elle suit le nombre de changements), sous la limite de GitHub (125 000 caractères)');
  assert.equal((n.match(/^## /gm) || []).length, 1, 'une seule version : on ne rappelle pas les anciennes modifications');
  assert.ok(!/## Omni Gaming 0\.40\.2|Historique/.test(n));
  const art = pkg.build.nsis.artifactName.replace('${version}', pkg.version).replace('${ext}', 'exe');
  assert.ok(n.includes(art) && n.includes('OmniGaming-' + pkg.version + '-x86_64.AppImage'), 'les vrais noms de fichiers');
  assert.ok(!/(ghp_|github_pat_|password)/i.test(n));
  const h = read('docs/historique-des-versions.md');
  assert.ok(h.includes('## Omni Gaming 0.40.3 (détail complet)') && h.includes('## Omni Gaming 0.40.2') && h.includes('## Omni Gaming 0.40.0') && h.includes('## Omni Gaming 0.38.2'), 'le détail et les anciennes versions restent ici');
  assert.ok(/Ce qui n'a pas pu être vérifié/.test(h) && /Flatpak/.test(h) && /Wayland/.test(h), 'le détail complet reste honnête sur les limites');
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
  // 1.0 : console.css a perdu ses règles mortes (.c-set-*), à la demande de l'utilisateur : le verrou central (console-lock.js) suffit.
  assert.equal(sha1('src/renderer/console.js'), lock.js);
  assert.ok(/0\.40\.3 : \(demandé/.test(read('test/console-lock.js')), 'le changement est noté dans le verrou');
});

test('0.40.3 règles : licence GPL, Electron, aucun lancement de mot de passe, pas de signature Windows', () => {
  assert.equal(pkg.license, 'GPL-3.0-or-later');
  assert.ok(pkg.devDependencies && pkg.devDependencies.electron);
  assert.ok(!/forceCodeSigning|certificateFile|signtoolOptions/i.test(JSON.stringify(pkg.build)), 'pas de signature Windows');
});
