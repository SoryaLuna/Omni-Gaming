// Fabrique src/shared/sons-ps5.js et sons-orbite.js à partir des sons de assets/sons-ps5/ et assets/sons-orbite/ (fichiers .ogg).
// Usage : node scripts/faire-sons.js   (à relancer quand un son est remplacé).
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
// 1.1.4 : deux packs enregistrés : « ps5 » et « orbite » (style « Xbox »).
const PACKS = {
  ps5: { dir: 'sons-ps5', global: 'LudoSonsPs5', note: 'Sons du mode console (pack « ps5 »), synthétisés pour Omni Gaming (aucun échantillon extérieur).' },
  orbite: { dir: 'sons-orbite', global: 'LudoSonsOrbite', note: 'Sons du mode console (style « Xbox », identité « Orbite ») : sons originaux synthétisés, fournis par l\'auteur.' }
};

function build(pack) {
  const p = PACKS[pack || 'ps5'];
  const dir = path.join(root, 'assets', p.dir);
  const names = fs.readdirSync(dir).filter(f => f.endsWith('.ogg')).map(f => f.slice(0, -4)).sort();
  const lines = names.map(n => '    ' + n + ': \'' + fs.readFileSync(path.join(dir, n + '.ogg')).toString('base64') + '\'');
  return '// Fichier fabriqué par scripts/faire-sons.js à partir de assets/' + p.dir + '/ : ne pas le modifier à la main.\n'
    + '// ' + p.note + '\n'
    + '(function (root, factory) {\n'
    + '  if (typeof module === \'object\' && module.exports) module.exports = factory();\n'
    + '  else root.' + p.global + ' = factory();\n'
    + '})(typeof self !== \'undefined\' ? self : this, function () {\n'
    + '  return {\n' + lines.join(',\n') + '\n  };\n});\n';
}

if (require.main === module) for (const name of Object.keys(PACKS)) fs.writeFileSync(path.join(root, 'src', 'shared', PACKS[name].dir + '.js'), build(name));
module.exports = { build };
