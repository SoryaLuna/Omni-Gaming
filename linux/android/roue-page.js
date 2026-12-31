'use strict';
// La page de la roue pour l'APK : celle du PC, sans la modifier sur le PC, avec en plus ce qui est propre à Android.
// Usage : node android/roue-page.js <dossier assets>
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WHEEL = ['omni.css', 'booster.css', 'cartes.css', 'omni-pre.js', 'omni.js', 'booster.js', 'bibliotheque.js', 'lang-en-roue.js'];
const SHARED = ['i18n.js', 'lang-en.js', 'rarity.js', 'tcg.js', 'tcg.css'];
const OWN = ['roue-mobile.js', 'roue-tel.js'];   // propres à Android
const LAST = '<script data-omni src="bibliotheque.js"></script>';

function page() {
  const html = fs.readFileSync(path.join(ROOT, 'src/renderer/roue/roue.html'), 'utf8');
  if (html.split(LAST).length !== 2) throw new Error('roue.html a changé : la ligne de bibliotheque.js est introuvable');
  return html.replace(LAST, () => LAST + '\n    <script src="roue-mobile.js"></script>\n    <script src="roue-tel.js"></script>');
}

function build(assets) {
  const wheel = path.join(assets, 'renderer', 'roue'), shared = path.join(assets, 'shared');
  fs.mkdirSync(wheel, { recursive: true });
  fs.mkdirSync(shared, { recursive: true });
  fs.writeFileSync(path.join(wheel, 'roue.html'), page());
  for (const f of WHEEL) fs.copyFileSync(path.join(ROOT, 'src/renderer/roue', f), path.join(wheel, f));
  for (const f of SHARED) fs.copyFileSync(path.join(ROOT, 'src/shared', f), path.join(shared, f));
  for (const f of OWN) fs.copyFileSync(path.join(__dirname, 'web', f), path.join(wheel, f));
}

module.exports = { build, page, WHEEL, SHARED, OWN };
if (require.main === module) build(process.argv[2]);
