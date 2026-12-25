'use strict';
// Petit outil utilisé par la fabrication automatique sur GitHub (.github/workflows/release.yml). Tu n'as jamais besoin de le lancer toi-même.
//
// 1.3.12 (audit S1) : les outils qui fabriquent Omni Gaming viennent d'une liste FIGÉE, build/fabrication/ : versions exactes, chacune vérifiée
// par son empreinte. Avant, GitHub prenait les dernières versions du moment : une version piratée d'un seul outil aurait pu se glisser dans Omni.
// Ce programme recopie cette liste à la racine, sur la copie du projet que GitHub prépare (jamais sur tes fichiers), juste avant « npm ci ».
//
// La liste n'est pas à la racine du dépôt pour ne pas alourdir Demarrer.bat, qui n'a besoin que d'Electron.
// Pour changer une version : modifier build/fabrication/package.json, puis « npm install --package-lock-only --ignore-scripts » dans ce dossier.

const fs = require('fs');
const path = require('path');

const EXACT = /^\d+\.\d+\.\d+$/;
const KINDS = ['dependencies', 'devDependencies'];

// Renvoie une copie de package.json avec les versions exactes ; le reste est inchangé.
function freeze(pkg, tools) {
  const out = JSON.parse(JSON.stringify(pkg));
  for (const kind of KINDS) {
    const list = tools[kind] || {};
    for (const [name, v] of Object.entries(list)) if (!EXACT.test(v)) throw new Error(name + ' : « ' + v + ' » n\'est pas une version exacte (build/fabrication/package.json).');
    for (const name of Object.keys(pkg[kind] || {})) if (!list[name]) throw new Error(name + ' manque dans build/fabrication/package.json.');
    out[kind] = Object.assign({}, list);
  }
  return out;
}

function main(cwd, log) {
  const dir = path.join(cwd, 'build', 'fabrication');
  const file = path.join(cwd, 'package.json');
  const tools = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const next = freeze(JSON.parse(fs.readFileSync(file, 'utf8')), tools);
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n', 'utf8');
  fs.copyFileSync(path.join(dir, 'package-lock.json'), path.join(cwd, 'package-lock.json'));
  log('Outils figés : ' + KINDS.flatMap(k => Object.entries(next[k])).map(x => x.join(' ')).join(', ') + '.');
  return next;
}

if (require.main === module) {
  try { main(process.cwd(), m => console.log(m)); }
  catch (e) { console.error('ERREUR : ' + (e && e.message ? e.message : e)); process.exit(1); }
}

module.exports = { freeze, main };
