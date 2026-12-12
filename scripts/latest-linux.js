'use strict';
// Filet de sécurité de la fabrication de l'AppImage (lancé par .github/workflows/release.yml) : verifie que le fichier « latest-linux.yml »
// (la fiche que les Omni Gaming Linux lisent pour trouver la nouvelle version) existe dans « dist » ; s'il manque, il l'écrit lui-même
// à partir du fichier .AppImage (même format que celui d'electron-builder : numéro de version, empreinte SHA-512, taille).
// Tu n'as jamais besoin de le lancer toi-même.   Usage : node scripts/latest-linux.js [dossier_dist]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function sha512(file) {
  const h = crypto.createHash('sha512');
  h.update(fs.readFileSync(file));
  return h.digest('base64');
}

// Texte du fichier latest-linux.yml pour un .AppImage donné.
function yaml(name, version, sha, size, date) {
  return [
    'version: ' + version,
    'files:',
    '  - url: ' + name,
    '    sha512: ' + sha,
    '    size: ' + size,
    'path: ' + name,
    'sha512: ' + sha,
    "releaseDate: '" + date + "'",
    ''
  ].join('\n');
}

function main(dist, log, now) {
  const d = dist || 'dist';
  const target = path.join(d, 'latest-linux.yml');
  const images = fs.existsSync(d) ? fs.readdirSync(d).filter(f => /\.AppImage$/i.test(f)) : [];
  if (images.length !== 1) throw new Error('Il faut exactement un fichier .AppImage dans « ' + d + ' » (trouvé : ' + images.length + ').');
  const name = images[0];
  const m = /^OmniGaming-(\d{1,3}\.\d{1,3}\.\d{1,4})-x86_64\.AppImage$/.exec(name);
  if (!m) throw new Error('Nom inattendu pour l\'AppImage : ' + name);
  if (fs.existsSync(target)) {
    const t = fs.readFileSync(target, 'utf8');
    if (t.includes('version: ' + m[1]) && t.includes(name)) { log('latest-linux.yml est déjà là (version ' + m[1] + ').'); return { created: false, name, version: m[1] }; }
    log('latest-linux.yml ne correspond pas à ' + name + ' : il est réécrit.');
  }
  const file = path.join(d, name);
  fs.writeFileSync(target, yaml(name, m[1], sha512(file), fs.statSync(file).size, (now ? now() : new Date()).toISOString()), 'utf8');
  log('latest-linux.yml écrit pour ' + name + '.');
  return { created: true, name, version: m[1] };
}

if (require.main === module) {
  try { main(process.argv[2], m => console.log(m)); }
  catch (e) { console.error('ERREUR : ' + (e && e.message ? e.message : e)); process.exit(1); }
}

module.exports = { yaml, sha512, main };
