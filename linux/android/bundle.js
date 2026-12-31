'use strict';
// Réunit en un seul script les fichiers que l'application Android partage avec le PC (raretés, filtres, sagas, cartes) et sa logique (web/core.js).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MODULES = ['src/shared/rarity.js', 'src/shared/sagas.js', 'src/shared/filter.js', 'src/core/roucards.js', 'src/core/cardbox.js', 'src/core/phonewheels.js', 'src/core/apkupdate.js', 'src/core/radio.js', 'src/renderer/cartes.js', 'android/web/core.js'];

function bundle() {
  let out = '// Fabriqué par android/bundle.js : ne pas modifier.\n'
    + 'var OmniModules = (function () {\n'
    + '  const defs = {}, cache = {};\n'
    + '  function resolve(from, rel) { const parts = from.split(\'/\').slice(0, -1); for (const p of rel.split(\'/\')) { if (p === \'..\') parts.pop(); else if (p !== \'.\') parts.push(p); } return parts.join(\'/\'); }\n'
    + '  function load(name) {\n'
    + '    if (!cache[name]) { if (!defs[name]) throw new Error(\'module absent : \' + name); const module = { exports: {} }; cache[name] = module; defs[name](module, module.exports, rel => load(resolve(name, rel))); }\n'
    + '    return cache[name].exports;\n'
    + '  }\n';
  for (const f of MODULES) out += '  defs[\'' + f.replace(/\.js$/, '') + '\'] = function (module, exports, require) {\n' + fs.readFileSync(path.join(ROOT, f), 'utf8') + '\n  };\n';
  return out + '  return load;\n})();\n';
}

module.exports = { bundle, MODULES };
if (require.main === module) process.stdout.write(bundle());
