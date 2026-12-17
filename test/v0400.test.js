'use strict';
// 0.40.0 : arborescence du zip rangée en dossiers (windows, linux, docs, assets) ; transition, nouveaux styles d'essai (voir plus bas).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const exists = f => fs.existsSync(path.join(ROOT, f));

test('0.40 arborescence : la racine ne garde que l\'essentiel, le reste est rangé par usage', () => {
  const racine = fs.readdirSync(ROOT).filter(n => !['node_modules', 'dist', 'node-portable', 'maj-omni', 'maj-electron-prep', '_a-supprimer', 'donnees', '.git'].includes(n)).sort();
  assert.deepStrictEqual(racine, ['.gitattributes', '.github', '.gitignore', 'Demarrer.bat', 'LICENSE', 'LISEZ-MOI.txt', 'README.md', 'assets', 'build', 'docs', 'linux', 'package.json', 'scripts', 'src', 'test', 'windows']);
  for (const f of ['windows/Creer-exe.bat', 'windows/verifier-node.bat', 'windows/installer-node.ps1', 'windows/Nettoyer-ancienne-version.bat',
    'linux/demarrer.sh', 'linux/lancer-appimage.sh', 'linux/lancer-nixos.sh', 'linux/construire-appimage.sh', 'linux/GUIDE-LINUX-NIXOS.txt',
    'docs/notes-de-version.md', 'docs/captures/bibliotheque.jpg', 'assets/scale-method.txt', 'assets/logo/omni-gaming-symbole.svg']) assert.ok(exists(f), f);
  for (const f of ['Creer-exe.bat', 'verifier-node.bat', 'installer-node.ps1', 'demarrer.sh', 'lancer-appimage.sh', 'lancer-nixos.sh', 'construire-appimage.sh',
    'GUIDE-LINUX-NIXOS.txt', 'notes-de-version.md', 'scale-method.txt', 'Captures', 'logo']) assert.ok(!exists(f), 'plus à la racine : ' + f);
});

test('0.40 arborescence : les scripts rangés travaillent dans le dossier du projet (leur parent) et se citent avec le bon chemin', () => {
  for (const f of ['linux/demarrer.sh', 'linux/lancer-appimage.sh', 'linux/lancer-nixos.sh', 'linux/construire-appimage.sh']) {
    const t = read(f);
    assert.ok(/cd "\$\(dirname "[^\n]*"\)(\/\.\.)?" \|\| exit 1/.test(t) && /\/\.\.\"/.test(t.split('\n').filter(l => /^cd /.test(l)).join('\n')), f + ' : cd vers le dossier du projet');
    assert.ok(!/\r/.test(t), f + ' : fins de ligne Unix');
  }
  assert.ok(/bash \.\/linux\/demarrer\.sh/.test(read('linux/lancer-nixos.sh')));
  assert.ok(/bash linux\/lancer-appimage\.sh/.test(read('linux/construire-appimage.sh')));
  assert.ok(/bash linux\/construire-appimage\.sh/.test(read('linux/lancer-appimage.sh')));
  assert.ok(/docs\/notes-de-version\.md/.test(read('scripts/publier-release.sh')));
});

test('0.40 arborescence : l\'emballage (electron-builder) et le programme lisent scale-method.txt dans assets, avec repli sur l\'ancien emplacement', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('assets/scale-method.txt') && !pkg.build.files.includes('scale-method.txt'));
  const main = read('src/main.js');
  assert.ok(/\[\['assets', 'scale-method\.txt'\], \['scale-method\.txt'\]\]/.test(main));
  assert.match(read('assets/scale-method.txt'), /^A\r?$/m);
});

test('0.40 arborescence : GitHub ignore les fichiers de documentation même rangés dans des dossiers ; le dossier de rangement est ignoré', () => {
  const w = read('.github/workflows/release.yml');
  for (const p of ["'**.md'", "'**.txt'", "'LICENSE'", "'docs/**'", "'assets/logo/**'"]) assert.ok(w.includes('- ' + p), p);
  assert.ok(/^_a-supprimer\/$/m.test(read('.gitignore')));
});

test('0.40 arborescence : Nettoyer-ancienne-version.bat ne déplace un ancien fichier que si le nouveau existe, et n\'efface rien', () => {
  const b = fs.readFileSync(path.join(ROOT, 'windows', 'Nettoyer-ancienne-version.bat')).toString('ascii');
  assert.ok(/cd \/d "%~dp0\.\."/.test(b));
  assert.ok(!/\bdel\b|\brmdir\b|\brd\b|\berase\b/i.test(b.replace(/^rem .*$/gim, '')), 'aucune suppression');
  assert.ok(/if not exist "%~2" exit \/b 0/.test(b) && /if not exist "%~2\\" exit \/b 0/.test(b), 'le nouveau fichier doit exister');
  for (const [a, n] of [['Creer-exe.bat', 'windows\\Creer-exe.bat'], ['verifier-node.bat', 'windows\\verifier-node.bat'], ['installer-node.ps1', 'windows\\installer-node.ps1'],
    ['demarrer.sh', 'linux\\demarrer.sh'], ['notes-de-version.md', 'docs\\notes-de-version.md'], ['scale-method.txt', 'assets\\scale-method.txt']]) {
    assert.ok(b.includes('call :fichier "' + a + '" "' + n + '"'), a);
  }
  assert.ok(b.includes('call :dossier "Captures" "docs\\captures"') && b.includes('call :dossier "logo" "assets\\logo"'));
});

test('0.40 arborescence : le README montre le nouvel arbre et les images pointent vers docs/captures', () => {
  const r = read('README.md');
  assert.ok(r.includes('## Où sont les fichiers') && r.includes('windows/') && r.includes('linux/'));
  assert.ok(!/\]\(Captures\//.test(r));
  for (const m of r.matchAll(/\]\((docs\/captures\/[^)]+)\)/g)) assert.ok(exists(m[1]), m[1]);
});

// ---------- Version, notes, documents ----------

test('0.40.x version : package.json, notes de version, nouveautés, LISEZ-MOI (double BOM + CRLF) et guide Linux à la même version', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.version, /^(0\.40|[1-9]\d*\.\d+)\.\d+$/);   // 1.0 : la version a avancé ; la 0.40.0 reste dans les documents (la version en cours est vérifiée par v100-version.test.js)
  const V = pkg.version, Vre = V.replace(/\./g, '\\.');
  assert.match(read('docs/notes-de-version.md'), new RegExp('^## Omni Gaming ' + Vre + '\\r?\\n'));
  assert.ok(read('docs/historique-des-versions.md').includes('## Omni Gaming 0.40.0'), 'le détail de la 0.40.0 reste dans l\'historique');
  const nouveautes = require('../src/core/nouveautes');
  assert.strictEqual(nouveautes.NOTES[0].version, V);
  assert.ok(nouveautes.NOTES[0].items.length >= 3 && nouveautes.NOTES[0].items.every(s => s.length > 40));
  const raw = fs.readFileSync(path.join(ROOT, 'LISEZ-MOI.txt'));
  assert.deepStrictEqual([...raw.slice(0, 6)], [0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf], 'double BOM d\'origine conservé');
  const txt = raw.toString('utf8');
  assert.ok(new RegExp('version ' + Vre).test(txt.slice(0, 200)) && txt.includes('NOUVEAUTÉS DE LA ' + V) && txt.includes('NOUVEAUTÉS DE LA 0.40.0'));
  assert.ok(txt.indexOf('NOUVEAUTÉS DE LA ' + V) <= txt.indexOf('NOUVEAUTÉS DE LA 0.40.0') && txt.indexOf('NOUVEAUTÉS DE LA 0.40.0') < txt.indexOf('NOUVEAUTÉS DE LA 0.39.0'), 'la plus récente est en haut');
  assert.ok(!/[^\r]\n/.test(txt), 'LISEZ-MOI.txt : fins de ligne CRLF partout');
  const guide = read('linux/GUIDE-LINUX-NIXOS.txt');
  assert.ok(guide.split('\n').slice(0, 8).join('\n').includes(V) && guide.includes('NOUVEAUTÉS DE LA ' + V) && guide.includes('NOUVEAUTÉS DE LA 0.40.0'));
  assert.ok(!/Options > Essais/.test(guide), 'le guide Linux ne parle plus des anciens essais');
  assert.ok(!/\r/.test(guide), 'guide Linux : fins de ligne LF');
  assert.ok(!/bash (demarrer|lancer-appimage|lancer-nixos|construire-appimage)\.sh/.test(guide), 'le guide cite les scripts avec « linux/ »');
  for (const f of ['scripts/publier-release.sh', 'scripts/completer-brouillon.sh', 'linux/construire-appimage.sh', 'linux/demarrer.sh', 'linux/lancer-appimage.sh', 'linux/lancer-nixos.sh']) {
    if (exists(f)) assert.ok(!/\r/.test(read(f)), f + ' : LF');
  }
  for (const f of ['Demarrer.bat', 'windows/Creer-exe.bat', 'windows/verifier-node.bat', 'windows/Nettoyer-ancienne-version.bat']) {
    const b = fs.readFileSync(path.join(ROOT, f));
    assert.ok(![...b].some(c => c > 127), f + ' : ASCII seulement');
    assert.ok(!/[^\r]\n/.test(b.toString('latin1')), f + ' : CRLF');
  }
  const ps = fs.readFileSync(path.join(ROOT, 'windows/installer-node.ps1'));
  assert.ok(![...ps].some(c => c > 127) && !/[^\r]\n/.test(ps.toString('latin1')), 'installer-node.ps1 : ASCII + CRLF');
});
