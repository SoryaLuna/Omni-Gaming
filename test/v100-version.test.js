'use strict';
// 1.0.0 : version, documents, patch note GitHub, règles de la console et fins de ligne.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const sha1 = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');

test('1.0 version : package.json, Nouveautés, patch note, LISEZ-MOI, guide Linux et historique au même numéro', () => {
  // 1.1 : la version en cours est lue dans package.json ; les notes de la 1.0 restent dans le pop-up (de la 0.40.3 à la 1.1, on montre les deux), dans LISEZ-MOI et dans l'historique.
  assert.match(pkg.version, /^(1\.[1234]|2\.[012])\.\d+$/);   // 1.1.1 : version de test (le dernier chiffre n'est pas 0), construite sur la 1.1.0 ; 1.2.0, 1.3.0, 1.4.0, 2.0.0, 2.1.0 et 2.2.0 : versions publiques suivantes
  const nouveautes = require('../src/core/nouveautes');
  assert.ok(nouveautes.NOTES.length <= 2, 'le pop-up ne garde que la version en cours et la 1.0 : le reste est dans l\'historique');
  assert.equal(nouveautes.NOTES[0].version, pkg.version);
  assert.ok(nouveautes.NOTES.every(n => n.items.length >= 4 && n.items.every(s => s.length > 40 && s.length < 420) && n.title.length < 80));
  const lisez = read('LISEZ-MOI.txt');
  assert.ok(lisez.includes('OMNI – version ' + pkg.version) && lisez.includes('NOUVEAUTÉS DE LA ' + pkg.version) && lisez.includes('NOUVEAUTÉS DE LA 1.0.0') && lisez.includes('NOUVEAUTÉS DE LA 0.40.3'));
  assert.ok(lisez.indexOf('NOUVEAUTÉS DE LA ' + pkg.version) < lisez.indexOf('NOUVEAUTÉS DE LA 1.0.0') && lisez.indexOf('NOUVEAUTÉS DE LA 1.0.0') < lisez.indexOf('NOUVEAUTÉS DE LA 0.40.3'), 'la plus récente est en haut');
  assert.ok(/2 Go/.test(lisez) && /Ctrl \+ R/.test(lisez), 'la note sur la mémoire et le redémarrage');
  const guide = read('linux/GUIDE-LINUX-NIXOS.txt');
  assert.ok(guide.startsWith('OMNI ' + pkg.version) && guide.includes(require('./linux-pause').appimageDuGuide(pkg.version)) && guide.includes('NOUVEAUTÉS DE LA ' + pkg.version) && guide.includes('NOUVEAUTÉS DE LA 1.0.0') && guide.includes('NOUVEAUTÉS DE LA 0.40.3'));
  assert.ok(!guide.split('\n').slice(0, 8).join('\n').includes('0.40.3'), 'en-tête du guide : plus l\'ancienne version');
  const h = read('docs/historique-des-versions.md');
  const iNow = h.indexOf('## Omni ' + pkg.version + ' (détail complet)');
  assert.ok(iNow > 0 && iNow < h.indexOf('## Omni Gaming 1.0.0 (détail complet)') && h.indexOf('## Omni Gaming 1.0.0 (détail complet)') < h.indexOf('## Omni Gaming 0.40.3 (détail complet)'));
  assert.ok(/Ce qui n'a pas pu être vérifié/.test(h.slice(iNow, h.indexOf('## Omni Gaming 1.0.0 (détail complet)'))), 'le détail de la version en cours reste honnête sur les limites');
  for (const [nom, txt] of [['historique', h.slice(iNow, h.indexOf('## Omni Gaming 1.0.0 (détail complet)'))], ['LISEZ-MOI', lisez.slice(lisez.indexOf('NOUVEAUTÉS DE LA ' + pkg.version), lisez.indexOf('NOUVEAUTÉS DE LA 1.0.0'))], ['guide Linux', guide.slice(guide.indexOf('NOUVEAUTÉS DE LA ' + pkg.version), guide.indexOf('NOUVEAUTÉS DE LA 1.0.0'))], ['pop-up', nouveautes.NOTES[0].items.join(' ')], ['patch note', read('docs/notes-de-version.md')]]) assert.ok(!/1\.0\.[12]\b/.test(txt), 'les versions de test 1.0.1 et 1.0.2 ne sont pas reprises (' + nom + ')');
  assert.ok(/mémoire/i.test(read('README.md')) && /itch\.io/.test(read('README.md')) && /English/.test(read('README.md')));
});

// La version publique d'avant : 1.2.1 (test) part de la 1.2.0 ; 1.3.0 (publique) part de la 1.2.0.
const [major, minor, patch] = pkg.version.split('.').map(Number);
const previousPublic = major === 2 && !minor && !patch ? '1.4.0' : major + '.' + (patch ? minor : minor - 1) + '.0';

test('1.0 patch note GitHub : format fixe (résumé, Nouveautés, À savoir, Télécharger), seulement la version en cours, vrais noms de fichiers', () => {
  const n = read('docs/notes-de-version.md');
  assert.match(n, new RegExp('^## Omni ' + pkg.version.replace(/\./g, '\\.') + '\\r?\\n'));
  for (const h of ['### Nouveautés', '### À savoir', '### Télécharger']) assert.ok(n.includes(h), h);
  assert.ok(n.includes('> [!NOTE]') && n.includes('> [!WARNING]') && n.includes('**Mise à jour depuis la ' + previousPublic + ' :**'));
  assert.ok(n.length > 300 && n.length < 100000, 'sous la limite de GitHub (125 000 caractères)');
  assert.equal((n.match(/^## /gm) || []).length, 1, 'une seule version : on ne rappelle pas les anciennes modifications');
  assert.ok(!n.includes('\r'), 'LF');
  assert.ok(!/## Omni Gaming 0\.40|Historique/.test(n));
  const art = pkg.build.nsis.artifactName.replace('${version}', pkg.version).replace('${ext}', 'exe');
  assert.ok(n.includes(art) && require('./linux-pause').appimageDesNotes(n, pkg.version), 'les vrais noms de fichiers');
  assert.ok(!/(ghp_|github_pat_|password:)/i.test(n));
  assert.ok(/pas encore sur matériel réel/.test(n), 'dit ce qui n\'a pas été essayé');
});

test('1.0 documents : LISEZ-MOI garde son double BOM et ses CRLF, le guide Linux et tous les .sh restent en LF, les .bat / .ps1 en ASCII + CRLF', () => {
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
  const bat = fs.readFileSync(path.join(ROOT, 'Demarrer.bat')).toString('latin1');
  assert.ok(![...bat].some(c => c.charCodeAt(0) > 127) && (bat.match(/\r\n/g) || []).length === (bat.match(/\n/g) || []).length, 'Demarrer.bat : ASCII + CRLF');
});

test('1.0 console : console.css est inchangé ; console.js suit son verrou', () => {
  const lock = require('./console-lock');
  assert.equal(sha1('src/renderer/console.css'), lock.css);
  assert.ok(/1\.0 \(audit, demandé\)/.test(read('test/console-lock.js')), 'le changement de console.css (règles mortes retirées) est noté dans le verrou');
  assert.equal(sha1('src/renderer/console.js'), lock.js);
});

test('1.0 règles : licence GPL, Electron, pas de signature Windows, fenêtres sécurisées', () => {
  assert.equal(pkg.license, 'GPL-3.0-or-later');
  assert.ok(pkg.devDependencies && pkg.devDependencies.electron);
  assert.ok(!/forceCodeSigning|certificateFile|signtoolOptions/i.test(JSON.stringify(pkg.build)), 'pas de signature Windows');
  const main = read('src/main.js');
  assert.ok(!/nodeIntegration:\s*true/.test(main) && !/contextIsolation:\s*false/.test(main), 'pas de nodeIntegration, isolation du contexte gardée');
  assert.ok(/contextIsolation: true/.test(main) && /sandbox: true/.test(main));
});
