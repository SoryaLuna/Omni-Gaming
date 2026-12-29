'use strict';
// Outil des langues (1.0) : repère les textes français écrits dans le code, pour vérifier qu'ils ont leur version anglaise (shared/lang-en.js).
//
//   node scripts/i18n-scan.js              → affiche le nombre de textes et ceux qui manquent en anglais
//   node scripts/i18n-scan.js --missing    → liste seulement ceux qui manquent (clé, fichier:ligne)
//   node scripts/i18n-scan.js --json       → écrit tout dans un fichier JSON (stdout)
//
// Deux sortes de textes :
//  - « fixe » : une phrase écrite telle quelle dans le code ('Jouer', 'Ton profil Steam est privé…') ;
//  - « à trous » : une phrase fabriquée avec des morceaux ('Steam : ' + n + ' jeux installés') → la clé est « Steam : {} jeux installés ».
// Ce n'est pas un vrai lecteur de JavaScript : il lit les guillemets et les « + », ce qui suffit pour la façon dont le code d'Omni est écrit.
// Les messages du journal (this.log(...), console.log(...)) restent en français exprès : ils ne sont pas comptés.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
// Fichiers qui ne contiennent pas de texte pour l'écran.
const SKIP_FILES = new Set(['shared/lang-en.js', 'shared/i18n.js', 'shared/sons-ps5.js', 'core/primary.js', 'core/winmouse.js', 'core/linuxmouse.js', 'renderer/roue/lang-en-roue.js', 'renderer/roue/roue.html']);
// sons-ps5.js : des sons en base64 ; primary.js, winmouse.js : des scripts Windows, linuxmouse.js : un script Python, aucun texte affiché ; la roue a son dictionnaire (voir scripts/roue-textes.js).
// Textes français volontairement laissés tels quels (journal, diagnostics, noms propres, formats…) : liste dans scripts/i18n-keep.json (avec la raison, en tête du fichier).
const KEEP = new Set();
try {
  if (process.env.I18N_NOKEEP) throw new Error('liste ignorée (outil de fabrication)');
  const k = JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n-keep.json'), 'utf8'));
  for (const f of Object.keys(k.gardes || {})) for (const t of k.gardes[f]) KEEP.add(t);
} catch (e) { /* pas de liste : rien n'est gardé */ }

// ----- 1. Lire les chaînes d'un fichier JavaScript -----
function literals(src) {
  const out = [];
  let i = 0, prev = '';
  const n = src.length;
  const regexAllowed = () => prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /(^|[^\w$.])(return|typeof|case|in|of|void|delete)\s*$/.test(src.slice(Math.max(0, i - 12), i));
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === '\'' || c === '"') {
      let j = i + 1, s = '';
      while (j < n && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\') { const e = src[j + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'u' ? String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16) || 63) : e; j += e === 'u' ? 6 : 2; }
        else s += src[j++];
      }
      out.push({ s, start: i, end: j + 1, q: c });
      i = j + 1; prev = 'x'; continue;
    }
    if (c === '`') {
      let j = i + 1, s = '', depth = 0;
      while (j < n) {
        if (src[j] === '\\') { s += src[j + 1]; j += 2; continue; }
        if (src[j] === '`' && depth === 0) break;
        if (src[j] === '$' && src[j + 1] === '{') { depth++; s += '${'; j += 2; continue; }
        if (src[j] === '}' && depth > 0) { depth--; s += '}'; j++; continue; }
        s += src[j++];
      }
      out.push({ s, start: i, end: j + 1, q: '`' });
      i = j + 1; prev = 'x'; continue;
    }
    if (c === '/' && regexAllowed()) {
      let j = i + 1, cls = false;
      while (j < n && src[j] !== '\n') { if (src[j] === '\\') { j += 2; continue; } if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) break; j++; }
      i = j + 1; prev = 'x'; continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
}

// ----- 2. Ce qui ressemble à du français -----
const STOP = /(^|[\s'’(«])(le|la|les|un|une|des|du|de|d'|ton|ta|tes|tu|est|pas|pour|avec|sur|dans|ou|et|en|ce|cette|qui|que|jeu|jeux|ne|se|sont|au|aux|il|elle|votre|mon|ma|mes|nos|vos|plus|moins|aucun|aucune|tous|toutes|si|sans|par|lance|ouvre|choisis|clique|voir|aussi|déjà|encore|bientôt)([\s'’.,:;!?)»]|$)/i;
const ACC = /[éèêëàâùûüôîïçœÉÀÈ«»…]/;
// Mots français courts, sans accent, qui n'ont ni accent ni petit mot (« le », « de »…) pour les trahir : « Jouer », « Annuler », « Installer »…
// Un texte qui contient l'un d'eux (mot entier) est compté comme français. À compléter si un mot manque (le test de couverture le dira à l'écran, pas ici).
const LEX_WORDS = ['famille', 'muet', 'reste', 'choisi', 'erreur', 'impossible', 'fait', 'inconnue?', 'libres?', 'obtenus', 'reconnue', 'automatiquement', 'automatique', 'cadence', 'avant', 'batterie', 'taper', 'trier', 'principal', 'stockage', 'voici', 'continuer', 'informations?', 'progression', 'changer', 'portable', 'fixe', 'insuffisante', 'comment', 'doux', 'vert', 'blanc', 'lettre', 'maintenu', 'illisible', 'secondes?', 'jour', 'emplacements?', 'copie', 'maj', 'grand', 'stick d', 'rvb', 'tsl', 'moins', 'plus', 'suivante', 'precedente', 'autres?', 'sagas?', 'mode', 'outils', 'surfaces', 'braise', 'rose', 'protanopie', 'deuteranopie', 'tritanopie', 'achromatopsie', 'code hex', 'launchers?', 'studios?', 'interface', 'accueil', 'actualiser', 'aide', 'ajouter', 'annuler', 'apparence', 'boutiques?', 'chercher', 'choisir', 'clair', 'clavier', 'compris', 'comptes?',
  'connexion', 'doublons', 'effacer', 'enregistrer', 'espace', 'exporter', 'facultatif', 'favoris?', 'fermer', 'fiche', 'filtrer', 'filtres', 'grandes?', 'importer',
  'installer', 'installation', 'jamais', 'jaquettes', 'jouer', 'lancer', 'langue', 'lier', 'lisible', 'liste', 'logiciel', 'manette', 'manuel', 'masquer', 'nom', 'normale',
  'nouveau', 'occasionnel', 'oui', 'ouvrir', 'partager', 'plateformes?', 'police', 'quitter', 'recherche', 'rechercher', 'recommencer', 'relier', 'renommer', 'restaurer',
  'retirer', 'retour', 'sauvegardes?', 'sauvegarder', 'son', 'sortie', 'suivant', 'supprimer', 'synchroniser', 'synchronisation', 'teinte', 'texte', 'toi', 'tout',
  'valider', 'petites?', 'moyennes?', 'sombre', 'noir', 'importe', 'daltonisme', 'dyslexie', 'contraste', 'aventure', 'course', 'horreur', 'survie', 'tactique', 'tir',
  'multijoueur', 'ordinateur', 'disque', 'dernier', 'ici', 'seul', 'provenance', 'rapide', 'suggestion', 'affichages?', 'affichage', 'fond', 'fichiers?', 'dossiers?',
  'carte graphique', 'processeur', 'jeux?', 'jeu', 'bibliotheque', 'lancement', 'mise à jour', 'mises à jour', 'rapport', 'réglages?', 'reglages?', 'actions?', 'taille', 'volume'];
const LEX = new RegExp('(^|[^A-Za-zÀ-ÿ])(' + LEX_WORDS.join('|') + ')($|[^A-Za-zÀ-ÿ])', 'i');
function isFrench(s) {
  if (s.length < 2 || !/[A-Za-zÀ-ÿ]/.test(s)) return false;
  if (/^(https?:|file:|[A-Za-z]:\\|\.{0,2}\/|data:|#[0-9a-f]{3,8}$|rgba?\(|--)/.test(s)) return false;
  // Une petite phrase en minuscules (« il y a », « de jeu », « en cours ») est du français, pas un nom de classe.
  if (/^[a-zàâçéèêëîïôûù' ]+$/.test(s) && /\s/.test(s.trim()) && STOP.test(s)) return true;
  if (/^[a-z0-9_.:#\-/[\]="'@,>~+*() |&{}$]+$/.test(s) && !/\s[a-z]{2,}\s/.test(s) && !(/\s/.test(s) && LEX.test(s))) return false;   // sélecteurs, identifiants, noms de classes
  return ACC.test(s) || STOP.test(s) || LEX.test(s);
}

// ----- 3. Les textes fabriqués avec des « + » -----
// Fin de l'opérande qui commence en p (vers la droite).
function operandEndRight(src, p, byStart) {
  if (byStart.has(p)) return byStart.get(p).end;
  let depth = 0, i = p;
  const n = src.length;
  while (i < n) {
    if (byStart.has(i)) { i = byStart.get(i).end; continue; }
    const c = src[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (depth === 0) break; depth--; }
    else if (depth === 0 && (c === '+' || c === ',' || c === ';' || c === '?' || c === ':' || c === '<' || c === '>' || c === '&' || c === '|' || c === '\n' && false)) break;
    else if (depth === 0 && c === '=') break;
    i++;
  }
  return i;
}
// Début de l'opérande qui finit en p (exclu), vers la gauche.
function operandStartLeft(src, p, byEnd) {
  if (byEnd.has(p)) return byEnd.get(p).start;
  let depth = 0, i = p;
  while (i > 0) {
    const c = src[i - 1];
    if (byEnd.has(i)) { i = byEnd.get(i).start; continue; }
    if (c === ')' || c === ']' || c === '}') depth++;
    else if (c === '(' || c === '[' || c === '{') { if (depth === 0) break; depth--; }
    else if (depth === 0 && (c === '+' || c === ',' || c === ';' || c === '?' || c === ':' || c === '=' || c === '<' || c === '>' || c === '&' || c === '|')) break;
    i--;
  }
  return i;
}
const skipWsRight = (src, i) => { while (i < src.length && /\s/.test(src[i])) i++; return i; };
const skipWsLeft = (src, i) => { while (i > 0 && /\s/.test(src[i - 1])) i--; return i; };
const plusAt = (src, i) => src[i] === '+' && src[i + 1] !== '+' && src[i + 1] !== '=' && src[i - 1] !== '+';

// La suite d'opérandes reliés par « + » qui contient le texte lit[idx].
function chainOf(src, lits, idx, byStart, byEnd) {
  const ops = [{ start: lits[idx].start, end: lits[idx].end, lit: lits[idx] }];
  // vers la droite
  for (;;) {
    const last = ops[ops.length - 1];
    const q = skipWsRight(src, last.end);
    if (!plusAt(src, q)) break;
    const s = skipWsRight(src, q + 1);
    const e = operandEndRight(src, s, byStart);
    if (e <= s) break;
    ops.push({ start: s, end: e, lit: byStart.get(s) || null });
  }
  // vers la gauche
  for (;;) {
    const first = ops[0];
    const q = skipWsLeft(src, first.start);
    if (q < 1 || !plusAt(src, q - 1)) break;
    const e = skipWsLeft(src, q - 1);
    const s = operandStartLeft(src, e, byEnd);
    if (s >= e) break;
    ops.unshift({ start: s, end: e, lit: byEnd.get(e) || null });
  }
  return ops;
}

// Texte d'un opérande : le texte lui-même, ou « {} » pour une valeur calculée.
function chainKey(ops) {
  let key = '';
  for (const o of ops) key += o.lit && o.lit.q !== '`' ? o.lit.s : o.lit && !o.lit.s.includes('${') ? o.lit.s : '{}';
  return key.replace(/(\{\})(\s*\{\})+/g, '{}');
}

// Les messages d'erreur (« new Error('…') ») ne sont plus écartés : beaucoup finissent à l'écran (message de l'erreur affiché tel quel).
const LOGGER = /(\blog|\.log|_logRepeated|logLine|_progFailed|_achApiFailed|console\.\w+|\.warn|\.error)\s*\(\s*$/;

// ----- 4. Un fichier JavaScript -----
function scanJs(src) {
  const lits = literals(src);
  const byStart = new Map(), byEnd = new Map();
  for (const l of lits) { byStart.set(l.start, l); byEnd.set(l.end, l); }
  const lineOf = (pos) => { let a = 1; for (let i = 0; i < pos; i++) if (src.charCodeAt(i) === 10) a++; return a; };
  const lineIdx = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) lineIdx.push(i + 1);
  const lineAt = (pos) => { let lo = 0, hi = lineIdx.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (lineIdx[m] <= pos) lo = m; else hi = m - 1; } return lo + 1; };
  void lineOf;
  const seenChain = new Set();
  const found = [];
  lits.forEach((l, idx) => {
    // Les mots passés à plural(n, 'jeu', 'jeux') sont des textes d'écran même s'ils n'ont ni accent ni petit mot (« jeu », « fichiers »).
    if (/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]*$/.test(l.s) && /plural\([^;\n]*$/.test(src.slice(Math.max(0, l.start - 120), l.start)) && !/^(x|s|es)$/.test(l.s)) {
      found.push({ kind: 'fixe', key: l.s, line: lineAt(l.start) });
      return;
    }
    if (!isFrench(l.s) && !(chainHasFrench(src, lits, idx, byStart, byEnd))) return;
    const ops = chainOf(src, lits, idx, byStart, byEnd);
    const sig = ops[0].start + ':' + ops[ops.length - 1].end;
    if (ops.length === 1) {
      if (!isFrench(l.s)) return;
      const before = src.slice(Math.max(0, l.start - 40), l.start);
      if (LOGGER.test(before)) return;
      found.push({ kind: 'fixe', key: l.s, line: lineAt(l.start) });
      return;
    }
    if (seenChain.has(sig)) return;
    seenChain.add(sig);
    const before = src.slice(Math.max(0, ops[0].start - 40), ops[0].start);
    if (LOGGER.test(before)) return;
    const key = chainKey(ops);
    const text = key.replace(/\{\}/g, '');
    if (!isFrench(key.replace(/\{\}/g, ' ').trim()) && !ACC.test(text) && !LEX.test(text)) return;
    if ((text.match(/[A-Za-zÀ-ÿ]/g) || []).length < 3) return;
    found.push({ kind: key.indexOf('{}') >= 0 ? 'trous' : 'fixe', key, line: lineAt(ops[0].start) });
  });
  return found;
}
function chainHasFrench(src, lits, idx, byStart, byEnd) {
  const l = lits[idx];
  const q1 = skipWsRight(src, l.end), q2 = skipWsLeft(src, l.start);
  if (!(plusAt(src, q1) || (q2 > 0 && plusAt(src, q2 - 1)))) return false;
  const ops = chainOf(src, lits, idx, byStart, byEnd);
  return ops.some(o => o.lit && isFrench(o.lit.s));
}

// ----- 5. La page HTML -----
function scanHtml(src) {
  const found = [];
  const body = src.replace(/<script[\s\S]*?<\/script>/gi, m => m.replace(/[^\n]/g, ' ')).replace(/<style[\s\S]*?<\/style>/gi, m => m.replace(/[^\n]/g, ' '));
  const lineAt = (pos) => body.slice(0, pos).split('\n').length;
  const re = />([^<>]+)</g;
  let m;
  while ((m = re.exec(body))) {
    const t = m[1].replace(/\s+/g, ' ').trim();
    if (t && /[A-Za-zÀ-ÿ]{2}/.test(t) && !/^\{/.test(t)) found.push({ kind: 'fixe', key: t, line: lineAt(m.index) });
  }
  const ra = /\s(title|aria-label|placeholder|alt)="([^"]+)"/g;
  while ((m = ra.exec(body))) found.push({ kind: 'fixe', key: m[2], line: lineAt(m.index) });
  return found.filter(f => /[A-Za-zÀ-ÿ]{2}/.test(f.key));
}

// ----- 6. Tout le projet -----
function listFiles(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'assets' && e.name !== 'vendor') listFiles(p, out); } else if (/\.(js|html)$/.test(e.name)) out.push(p);
  }
  return out;
}
function scanAll() {
  const res = new Map();   // clé → { kind, where: [ 'fichier:ligne' ] }
  for (const f of listFiles(SRC, [])) {
    const rel = path.relative(SRC, f).replace(/\\/g, '/');
    if (SKIP_FILES.has(rel)) continue;
    const src = fs.readFileSync(f, 'utf8');
    const items = /\.html$/.test(f) ? scanHtml(src) : scanJs(src);
    for (const it of items) {
      if (KEEP.has(it.key)) continue;
      const r = res.get(it.key) || { kind: it.kind, where: [] };
      if (r.where.length < 3) r.where.push(rel + ':' + it.line);
      res.set(it.key, r);
    }
  }
  return res;
}

function loadDict() {
  try { delete require.cache[require.resolve('../src/shared/lang-en.js')]; return require('../src/shared/lang-en.js'); } catch (e) { return {}; }
}

module.exports = { literals, isFrench, scanJs, scanHtml, scanAll, loadDict, KEEP };

if (require.main === module) {
  const all = scanAll();
  const dict = loadDict();
  const missing = [...all.entries()].filter(([k]) => dict[k] === undefined);
  if (process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify([...all.entries()].map(([k, v]) => ({ key: k, kind: v.kind, where: v.where })), null, 1));
  } else if (process.argv.includes('--missing')) {
    for (const [k, v] of missing) console.log(JSON.stringify(k) + '   ' + v.where[0]);
  } else {
    const fixes = [...all.values()].filter(v => v.kind === 'fixe').length;
    console.log('Textes français trouvés : ' + all.size + ' (' + fixes + ' fixes, ' + (all.size - fixes) + ' à trous). Sans traduction anglaise : ' + missing.length + '.');
  }
}
