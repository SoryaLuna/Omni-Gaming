// 2.1 : Linux est en pause tant que release.yml publie avec OMNI_SANS_LINUX. Le guide Linux et les notes ne
// promettent alors aucun fichier Linux de la version en cours : le guide renvoie à la dernière version Linux publiée.
// En retirant ce réglage (2.2), les tests de version exigent de nouveau l'AppImage au même numéro.
const fs = require('node:fs');
const path = require('node:path');
const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'release.yml'), 'utf8');
const enPause = /OMNI_SANS_LINUX: "1"/.test(yml);
const DERNIERE = '2.0.0';
module.exports = {
  appimageDuGuide: V => 'Omni-' + (enPause ? DERNIERE : V) + '-x86_64.AppImage',
  appimageDesNotes: (notes, V) => enPause ? !/Omni-[\d.]+-x86_64\.AppImage/.test(notes) : notes.includes('Omni-' + V + '-x86_64.AppImage'),
};
