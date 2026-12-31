'use strict';
// Écrit les blocages préparés à part (un lien de publicité par ligne, « # » pour un commentaire) dans le script lu par l'application.
const fs = require('fs');

function build(file) {
  const lines = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')) : [];
  return 'window.OMNI_BLOCAGES = ' + JSON.stringify(lines) + ';\n';
}

module.exports = { build };
if (require.main === module) process.stdout.write(build(process.argv[2]));
