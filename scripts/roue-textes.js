'use strict';
// Textes français de la « Roue des choix » (renderer/roue/roue.html) : ceux de la page et ceux que son script fabrique.
// La roue vient d'un programme à part : son anglais est dans son propre dictionnaire (renderer/roue/lang-en-roue.js).
//   node scripts/roue-textes.js            → nombre de textes et de textes sans anglais
//   node scripts/roue-textes.js --missing  → la liste des textes sans anglais
const fs = require('fs');
const path = require('path');
const scan = require('./i18n-scan');

const PAGE = path.join(__dirname, '..', 'src', 'renderer', 'roue', 'roue.html');
const ATTR = /\b(?:title|aria-label|placeholder|alt|data-tip)="([^"<>]+)"/g;

// Un morceau de HTML écrit dans le script : on garde ce qui s'affiche (textes entre les balises et attributs lus).
function fragments(key) {
  if (key.indexOf('<') < 0 && !/="/.test(key)) return [key];
  const out = [];
  let m;
  ATTR.lastIndex = 0;
  while ((m = ATTR.exec(key))) out.push(m[1]);
  let text = key.replace(/<[^<>]*>/g, '\u0001').replace(/<[^<>]*$/, '\u0001').replace(/^[^<>]*>/, (x) => (/="|"\s*$/.test(x) ? '\u0001' : x.replace(/>$/, '\u0001')));
  for (const part of text.split('\u0001')) if (!/="|^\s*[\w-]+\s*$/.test(part)) out.push(part);
  return out;
}

// Le script de la roue est compacté : les accents y sont écrits « \xE9 », « \u203A »… On les remet en clair (sans toucher aux guillemets).
const plain = (code) => code.replace(/\\x([89A-Fa-f][0-9A-Fa-f])|\\u([0-9A-Fa-f]{4})|\\u\{([0-9A-Fa-f]+)\}/g, (m, a, b, c) => { const n = parseInt(a || b || c, 16); return n >= 0x80 ? String.fromCodePoint(n) : m; });
// « ${…} » (modèles de texte) → un trou « {} », accolades imbriquées comprises.
function holes(s) {
  let out = '', i = 0;
  while (i < s.length) {
    if (s[i] === '$' && s[i + 1] === '{') {
      let depth = 1, j = i + 2;
      while (j < s.length && depth) { if (s[j] === '{') depth++; else if (s[j] === '}') depth--; j++; }
      out += '{}'; i = j;
    } else out += s[i++];
  }
  return out;
}

function roueTexts(src) {
  const html = src || fs.readFileSync(PAGE, 'utf8');
  const keys = new Map();   // texte → ligne
  const add = (k, line) => {
    const t = String(k).replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim().replace(/&#10;/g, '\n');
    if (!t || !/[A-Za-zÀ-ÿ]{2}/.test(t.replace(/\{\}/g, ' ')) || keys.has(t) || scan.KEEP.has(t)) return;
    keys.set(t, line);
  };
  for (const f of scan.scanHtml(html)) add(f.key, f.line);
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const base = html.slice(0, m.index).split('\n').length;
    for (const f of scan.scanJs(plain(m[1]))) for (const part of fragments(holes(f.key))) if (scan.isFrench(part.replace(/\{\}/g, ' ').trim())) add(part, base + f.line - 1);
  }
  return keys;
}

module.exports = { roueTexts, fragments, PAGE };

if (require.main === module) {
  const all = roueTexts();
  const dict = Object.assign({}, require('../src/shared/lang-en.js'));
  try { Object.assign(dict, require('../src/renderer/roue/lang-en-roue.js')); } catch (e) { /* pas encore écrit */ }
  const missing = [...all.keys()].filter(k => dict[k] === undefined);
  if (process.argv.includes('--missing')) missing.forEach((k, i) => console.log(i + '|' + k));
  else console.log('Textes de la roue : ' + all.size + '. Sans anglais : ' + missing.length + '.');
}
