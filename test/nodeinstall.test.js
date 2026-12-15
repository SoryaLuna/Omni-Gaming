'use strict';
// 0.25 : les fichiers .bat détectent Node.js et, s'il manque, l'installent tout seuls (copie portable, sans droits administrateur).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f));

for (const f of ['Demarrer.bat', 'windows/Creer-exe.bat', 'windows/verifier-node.bat', 'windows/installer-node.ps1', 'windows/Nettoyer-ancienne-version.bat']) {
  test(f + ' : ASCII seulement et fins de ligne Windows (CRLF)', () => {
    const buf = read(f);
    assert.ok(buf.every(b => b < 128), 'un caractère non ASCII s\'afficherait de travers dans l\'invite de commandes');
    assert.ok(!/[^\r]\n/.test(buf.toString('ascii')), 'CRLF');
  });
}

test('Demarrer.bat et windows/Creer-exe.bat passent par verifier-node.bat avant tout appel à npm', () => {
  // 0.40 : Demarrer.bat reste à la racine et appelle windows\\verifier-node.bat (ancien emplacement toléré) ; Creer-exe.bat est dans « windows »
  const dem = read('Demarrer.bat').toString('ascii');
  assert.match(dem, /set "VERIF=%~dp0windows\\verifier-node\.bat"\r\nif not exist "%VERIF%" set "VERIF=%~dp0verifier-node\.bat"\r\ncall "%VERIF%"\r\nif errorlevel 1 \(\r\n  pause\r\n  exit \/b 1\r\n\)/);
  assert.ok(dem.indexOf('verifier-node.bat') < dem.indexOf('npm install'), 'Demarrer.bat : Node.js d\'abord');
  const cre = read('windows/Creer-exe.bat').toString('ascii');
  assert.match(cre, /cd \/d "%~dp0\.\."/, 'Creer-exe.bat travaille dans le dossier du projet (parent de windows)');
  assert.match(cre, /call "%~dp0verifier-node\.bat"\r\nif errorlevel 1 \(\r\n  pause\r\n  exit \/b 1\r\n\)/);
  assert.ok(cre.indexOf('verifier-node.bat') < cre.indexOf('npm install'), 'Creer-exe.bat : Node.js d\'abord');
  for (const bat of [dem, cre]) assert.ok(!/where node/.test(bat), 'l\'ancien test « where node » est remplacé');
});

test('verifier-node.bat : version 18 ou plus, installation portable puis repli manuel, PATH visible de l\'appelant', () => {
  const bat = read('windows/verifier-node.bat').toString('ascii');
  assert.ok(!/^setlocal/im.test(bat), 'sans setlocal, le PATH modifié reste valable pour Demarrer.bat');
  assert.match(bat, /node -e "process\.exit\(parseInt\(process\.versions\.node,10\)>=18\?0:1\)"/);
  // 0.40 : le fichier est dans « windows » ; la copie portable de Node.js reste à la racine du projet (dossier node-portable, comme avant)
  assert.match(bat, /for %%I in \("%~dp0\.\."\) do set "OMNI_RACINE=%%~fI"/);
  assert.match(bat, /if exist "%OMNI_RACINE%\\node-portable\\node\.exe" set "PATH=%OMNI_RACINE%\\node-portable;%PATH%"/, 'une copie portable déjà installée est réutilisée');
  assert.match(bat, /powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer-node\.ps1" -Dest "%OMNI_RACINE%\\node-portable" -Arch %NODE_ARCH%/);
  assert.match(bat, /PROCESSOR_ARCHITECTURE%"=="ARM64"/);
  assert.match(bat, /:manuel[\s\S]*https:\/\/nodejs\.org\/fr\/download[\s\S]*exit \/b 1/, 'repli : page de téléchargement');
  // chaque étiquette utilisée existe
  for (const m of bat.matchAll(/(?:goto|call) :(\w+)/g)) assert.ok(bat.includes('\r\n:' + m[1] + '\r\n'), 'étiquette manquante : ' + m[1]);
  // aucun bloc entre parenthèses ne contient un chemin du dossier (un « ) » dans le chemin casserait le fichier)
  const blocks = bat.match(/\(\r\n[\s\S]*?\r\n\)/g) || [];
  for (const b of blocks) assert.ok(!/%~dp0/.test(b), 'chemin dans un bloc : ' + b.slice(0, 40));
});

test('installer-node.ps1 : version LTS officielle, empreinte SHA-256 vérifiée avant usage, dossier de travail nettoyé', () => {
  const ps = read('windows/installer-node.ps1').toString('ascii');
  assert.match(ps, /\$base = 'https:\/\/nodejs\.org\/dist'/, 'seulement nodejs.org');
  assert.ok(!/http:\/\//.test(ps), 'jamais de http en clair');
  assert.match(ps, /index\.json/);
  assert.match(ps, /\$v\.lts -and \(\$v\.files -contains \$flag\)/);
  assert.match(ps, /SHASUMS256\.txt/);
  assert.match(ps, /Get-FileHash -Path \$zip -Algorithm SHA256/);
  assert.ok(ps.indexOf('Get-FileHash') < ps.indexOf('ExtractToDirectory'), 'vérification AVANT extraction');
  assert.ok(ps.indexOf('ExtractToDirectory') < ps.indexOf('Move-Item'), 'extraction dans un dossier voisin puis déplacement');
  assert.match(ps, /\^v\\d\+\\\.\\d\+\\\.\\d\+\$/, 'numéro de version validé');
  assert.match(ps, /finally \{[\s\S]*Remove-Item/, 'nettoyage même en cas d\'échec');
  assert.match(ps, /exit \$code/);
  // accolades et parenthèses équilibrées (sans PowerShell ici, au moins la structure)
  const strip = ps.replace(/^#.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''");
  for (const [a, b] of [['{', '}'], ['(', ')']]) assert.strictEqual(strip.split(a).length, strip.split(b).length, a + b);
});

test('la mise à jour d\'Omni (0.23) ne copie ni n\'écrase le dossier node-portable', () => {
  const bat = read('Demarrer.bat').toString('ascii');
  assert.match(bat, /\/XD node_modules maj-omni maj-electron-prep node-portable \.git/);
  assert.match(bat, /\/XD node_modules maj-omni maj-electron-prep node-portable \/XF/);
  assert.match(fs.readFileSync(path.join(root, 'src', 'core', 'appupdate.js'), 'utf8'), /'node-portable'/);
});
