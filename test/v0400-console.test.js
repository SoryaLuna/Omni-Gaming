'use strict';
// 0.40.0 : mode console — barre du haut réduite à « Accueil » et « Bibliothèque », menu du bas façon « centre de contrôle » (touche Menu / Start,
// M, C ou Échap sur l'accueil), liste « Arrêt », Social et Boutique en pleine page avec une barre « Retour ».
// Le comportement complet (clavier, manette, souris) est vérifié dans l'interface par un banc d'essai ; ici : la structure du code et les feuilles de style.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const con = read('src/renderer/console.js');
const app = read('src/renderer/app.js');

function selectors(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  function block(from, to) {
    let pos = from;
    while (pos < to) {
      const open = css.indexOf('{', pos);
      if (open < 0 || open >= to) break;
      const head = css.slice(pos, open).trim();
      let depth = 1, j = open + 1;
      while (j < to && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
      if (/^@(media|supports)/.test(head)) block(open + 1, j - 1);
      else if (!/^@/.test(head)) for (const s of head.split(',')) out.push(s.trim());
      pos = j;
    }
  }
  block(0, css.length);
  return out;
}

test('console : la barre du haut suit la maquette validée (1.4.5) : Accueil, Jeux, Collections, Cartes, Multimédia', () => {
  const at = con.indexOf('hooks.navItems = () => [');
  const body = con.slice(at, con.indexOf('];', at));
  const items = [...body.matchAll(/\['(\w+)', '([^']+)'/g)].map(m => [m[1], m[2]]);
  assert.deepStrictEqual(items, [['home', 'Accueil'], ['library', 'Jeux'], ['collections', 'Collections'], ['cartes', 'Cartes'], ['media', 'Multimédia']]);
  assert.match(con, /if \(id === 'home'\) return view === 'home';/);
  // « Favoris » et « À quoi jouer ? » restent dans le menu.
  for (const id of ['fav', 'what']) assert.ok(con.includes("['" + id + "', "), id);
});

test('0.40 console : le menu du bas a les entrées demandées + Manette, Son + Arrêt, dans cet ordre', () => {
  const at = con.indexOf('const nav = [');
  const nav = [...con.slice(at, con.indexOf('];', at)).matchAll(/\['(\w+)', '([^']+)', '(\w+)'/g)].map(m => m[2]);
  // 1.0 : ordre demandé : Accueil · Bibliothèque · Favoris · Collections · À quoi jouer ? · Social · Boutique · Activité · Manette · Son · Changer d'écran · Options · Extinction
  // 1.0.2 (demandé) : « Téléchargements » juste après « Boutique »
  // 1.1.4 (demandé) : « Pour toi » dans le menu principal, juste après « Boutique »
  // 1.3.5 (demandé) : « Multimédia »
  // 1.4.6 (demandé, maquette) : « Collections » reste dans la barre du haut ; la carte « Activité » devient « Synchroniser »
  assert.deepStrictEqual(nav, ['Accueil', 'Bibliothèque', 'Favoris', 'Multimédia', 'À quoi jouer ?', 'Social', 'Boutique', 'Pour toi', 'Téléchargements']);
  const tAt = con.indexOf('const tools = [');
  const tools = [...con.slice(tAt, con.indexOf('].concat(', tAt)).matchAll(/\['(\w+)', '([^']+)', '(\w+)'/g)].map(m => m[2]);
  assert.deepStrictEqual(tools, ['Manette', 'Son']);   // 0.40.3 : + « Écran » (seulement avec 2 écrans ou plus, voir v0403-ecrans.test.js) ; 1.0 : puis « Options »
  assert.match(con, /\[\],? ?\[\s*\['settings', 'Options', 'cog'/, '« Options » vient juste avant « Arrêt »');
  assert.match(con, /const powerItem = \['power', 'Arrêt', 'power'/);
  // 1.4.6 : l'ordre du menu PS5, tel que la maquette
  const i2 = con.indexOf('const items2 = [');
  const ps5 = [...con.slice(i2, con.indexOf('const names = {};', i2)).matchAll(/\['([\w-]+)', '((?:\\.|[^'])+)', '(\w+)'/g)].map(m => m[1]);
  assert.deepStrictEqual(ps5, ['home', 'foryou', 'social', 'shops', 'what', 'media', 'sync', 'downloads', 'sound', 'pad', 'screen', 'style', 'settings', 'guide-desktop', 'power']);   // 1.4.11 (demandé) : « Style » (PS5 / Xbox) à la place de « Thème »
  // chaque icône existe
  for (const ic of ['home', 'grid', 'tv', 'layers', 'star', 'dice', 'users', 'shop', 'gift', 'down', 'cog', 'bell', 'pad', 'volume', 'power', 'restart', 'exit']) assert.match(app, new RegExp('\\n\\s+' + ic + ": '"), 'icône ' + ic);
});

test('0.40.3 console : la liste « Arrêt » : quatre actions (le redémarrage en mode console est devenu un choix de la même fenêtre) ; éteindre / redémarrer ouvrent la fenêtre à deux cartes', () => {
  const at = con.indexOf('const power = [');
  const labels = [...con.slice(at, con.indexOf('];', at)).matchAll(/\['([\w-]+)', '([^']+)'/g)].map(m => m[2]);
  assert.deepStrictEqual(labels, ['Éteindre le système', 'Redémarrer le système', 'Quitter le mode console', 'Quitter Omni']);
  for (const kind of ['shutdown', 'restart']) assert.match(con, new RegExp("askPowerMode\\('" + kind + "'\\)"), 'fenêtre de choix pour ' + kind);
  assert.ok(!/restartConsole|restartc/.test(con), 'plus de ligne « Redémarrer en mode console » : c\'est une carte de la fenêtre');
  assert.match(con, /call\('powerAction', kind, startMode \|\| ''\)/);
  assert.match(con, /label: 'Quitter', confirm: true, run: \(\) => call\('quitApp'\)/, 'Quitter Omni demande confirmation');
  assert.match(con, /run: \(\) => \{ closeGuide\(true\); A\.setConsole\(false\); \}/, 'Quitter le mode console');
  // la commande système elle-même est inchangée (côté programme)
  assert.match(read('src/main.js'), /on\('powerAction'/);
  assert.match(read('src/preload.js'), /'powerAction'/);
});

test('0.40 console : touches — Menu / Start, M, C ouvrent le menu ; Retour le ferme (la liste « Arrêt » d\'abord) ; Retour sur l\'accueil l\'ouvre', () => {
  assert.match(con, /e\.key === 'm' \|\| e\.key === 'M' \|\| e\.key === 'c' \|\| e\.key === 'C'\) k = 'menu'/);
  assert.match(con, /9: 'menu', 11: 'cursor', 16: 'menu'/, 'Start / Menu de la manette');
  assert.match(con, /if \(guideOpen\(\)\) \{ if \(powerMenuOpen\(\)\) closePowerMenu\(true\); else closeGuide\(\); return; \}/);
  assert.match(con, /openGuide\(\);   \/\/ sur l'accueil, Retour \(B \/ Échap\) ouvre le menu du bas/);
  // la liste ouverte est seule dans la zone de navigation (les flèches ne sautent pas vers la carte)
  assert.match(con, /guide \? \[powerMenuOpen\(\) \? powerMenuEl\(\) : guide\]/);
  assert.match(con, /\['back', 'Fermer la liste'\]/);
});

test('0.40 console : L1 / R1 parcourent toujours toutes les sections', () => {
  assert.match(con, /const SECTIONS = \['installed', 'library', 'collections', 'cartes', 'media'\];/);   // 1.4.5 : les sections de la barre du haut
});

test('0.40 console : Social et Boutique ouvrent une page web sur tout l\'écran, avec une barre « Retour » (Échap, B ou clic) qui revient où l\'on était', () => {
  assert.match(con, /const FULL_VIEWS = \['shops', 'social', 'instant', 'discord'\];/);
  assert.match(con, /classList\.toggle\('c-fullpage', full\)/);
  assert.match(con, /id: 'c-backbar'/);
  assert.match(con, /id: 'c-bar-back', onclick: \(\) => goBack\(\)/);
  assert.match(con, /if \(FULL_VIEWS\.includes\(S\.view\)\) \{ A\.showView\(/);
  assert.match(con, /classList\.remove\('on-art', 'c-fullpage', 'c-noside'\)/, 'quitter le mode console retire la classe');
  // le mode console a les mêmes onglets Social que le bureau (Discord, Element, Chat Steam) et garde la mention du clavier
  assert.match(app, /const withChat = true;/);
  assert.match(app, /social-keyboard-note/);
  // la page web native est retirée tant que le menu est ouvert (identifiant du menu inchangé)
  assert.match(app, /document\.querySelector\('#c-guide'\)/);
  assert.match(con, /const root = h\('div', \{ id: 'c-guide' \}/);
});

test('0.40 console : dock.css est chargé après console.css et avant ps5.css ; chaque règle est réservée au mode console ou à ses propres éléments', () => {
  const html = read('src/renderer/index.html');
  const iC = html.indexOf('href="console.css"'), iD = html.indexOf('href="dock.css"'), iP = html.indexOf('href="ps5.css"');
  assert.ok(iC > 0 && iD > iC && iP > iD);
  const css = read('src/renderer/dock.css');
  const sels = selectors(css);
  assert.ok(sels.length > 40);
  const ok = s => /^(#c-bg |#c-guide|\.g-scrim|\.cc-|#onb-root|html\.a11y-calm #onb-root|\.onb-|\.vol-|\.icon-(box|prev)|\.run-bar|html\.console[.: ]|html\.a11y-calm (\.g-scrim|\.cc-)|\.c-backbar$|\.c-backbtn$|\.c-bartitle$|\.c-barhint$|\.pw-|\.sc-|\.modal\.pw-wide$)/.test(s);   // 1.0 : « icon-box / icon-prev » = aperçu des styles d'icônes dans Options (bureau et console) ; 0.40.3 : « pw- » = fenêtre Éteindre / Redémarrer, « sc- » = fenêtre Changer d'écran (créées par console.js seulement)
  const bad = sels.filter(s => !ok(s));
  assert.deepStrictEqual(bad, [], 'sélecteurs non réservés : ' + bad.join(' | '));
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)/, 'animations réduites');
  assert.match(css, /html\.a11y-calm/, 'mode « animations calmes »');
});

test('0.40 console : console.css n\'a plus l\'ancien « Menu » en feuille (il est remplacé par le menu du bas)', () => {
  const css = read('src/renderer/console.css');
  for (const old of ['.g-sheet', '.g-short', '.g-pow', '.g-cards', '.g-card', '.g-power']) assert.ok(!css.includes(old), old + ' encore présent');
  assert.ok(css.includes('.g-glyphs'), 'les icônes de la manette gardent leur style');
  assert.ok(!/g-sheet|g-short|g-cards/.test(con), 'plus de trace de l\'ancienne feuille dans console.js');
});

test('0.40 console : package.json embarque dock.css (src/**/*) et le verrou de la console est à jour', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('src/**/*'));
  const lock = require('./console-lock');
  const sha = f => require('crypto').createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
  assert.strictEqual(sha('src/renderer/console.js'), lock.js);
  assert.strictEqual(sha('src/renderer/console.css'), lock.css);
});
