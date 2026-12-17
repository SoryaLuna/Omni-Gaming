'use strict';
// 1.0 : la barre de volume du Centre de contrôle (mode console, carte « Son »). Demandé : « il faut remplacer la fenêtre de son par la barre de volume ».
// Ces tests lisent le code (le comportement réel — clavier, souris, molette, manette — a été essayé dans un navigateur de test, hors de la livraison).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const iconpack = require('../src/shared/iconpack');
const sound = require('../src/shared/sound');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const consoleJs = read('src/renderer/console.js');
const dockCss = read('src/renderer/dock.css');

test('volume : la fenêtre « Régler le volume » n\'existe plus, la carte « Son » montre la barre', () => {
  assert.ok(!/openVolume|cc-sound-open|vol-pop|soundBtn/.test(consoleJs), 'ancienne fenêtre encore présente');
  assert.ok(/\['sound', 'Son', 'volume',[^\n]*volumeBar\(\)\]/.test(consoleJs), 'la carte Son doit afficher volumeBar()');
  assert.ok(!/\.vol-pop/.test(dockCss), 'styles de l\'ancienne fenêtre à retirer');
  assert.ok(/\.vol-box\{/.test(dockCss) && /class: 'vol-box'/.test(read('src/renderer/app.js')), '.vol-box sert encore à la carte « Sons du mode console » des Options');
  assert.ok(/\.cc-vol\{/.test(dockCss) && /\.cc-vol-range::-webkit-slider-thumb/.test(dockCss) && /\.cc-mute\.is-muted/.test(dockCss));
});

test('volume : curseur natif de 0 à 100 par pas de 5 (la manette et le clavier le règlent déjà avec gauche / droite)', () => {
  assert.ok(/const VOL_STEP = 5;/.test(consoleJs));
  assert.ok(/type: 'range', id: 'cc-vol-range'[^\n]*min: '0', max: '100', step: String\(VOL_STEP\)/.test(consoleJs));
  assert.ok(/'aria-label': 'Volume des sons'/.test(consoleJs));
  assert.ok(/aria-valuetext/.test(consoleJs) && /aria-pressed/.test(consoleJs), 'lecteur d\'écran : valeur et état du bouton');
  // gauche / droite sur un curseur : déjà géré par doAct (stepRange), la barre ne le refait pas
  assert.ok(/ae\.type === 'range'\) \{ stepRange\(ae, k === 'right' \? 1 : -1\)/.test(consoleJs));
});

test('volume : molette ±5, LB / RB ±5 et X pour couper / rétablir, seulement quand la carte « Son » est affichée', () => {
  assert.ok(/addEventListener\('wheel',[^\n]*stepVol\(e\.deltaY < 0 \? 1 : -1\)[^\n]*passive: false/.test(consoleJs));
  assert.ok(/C\.ccSel === 'sound' && \(k === 'lb' \|\| k === 'rb'\)\) C\.ccApi\.stepVol\(k === 'rb' \? 1 : -1\)/.test(consoleJs));
  assert.ok(/C\.ccSel === 'sound' && k === 'x'\) C\.ccApi\.toggleMute\(\)/.test(consoleJs));
  // la touche M ferme le menu : elle ne peut pas servir à couper le son
  assert.ok(/e\.key === 'm' \|\| e\.key === 'M'[^\n]*k = 'menu'/.test(consoleJs));
  assert.ok(!/toggleMute\(\)[^\n]*e\.key === 'm'/i.test(consoleJs));
});

test('volume : couper retient le volume d\'avant, rétablir le remet (50 % à défaut), l\'enregistrement attend 250 ms', () => {
  const m = /toggleMute\(\) \{[\s\S]*?\n      \},/.exec(consoleJs);
  assert.ok(m, 'toggleMute introuvable');
  assert.ok(/C\.volBefore = v; ccApi\.setVol\(0, false\)/.test(m[0]) && /C\.volBefore > 0 \? C\.volBefore : 50/.test(m[0]));
  const s = /setVol\(v, user\) \{[\s\S]*?\n      \},/.exec(consoleJs);
  assert.ok(s && /Math\.round\(Number\(v\) \/ VOL_STEP\) \* VOL_STEP/.test(s[0]) && /saveSettings', \{ consoleVolume: n \}\), 250\)/.test(s[0]));
  assert.ok(/if \(n > 0 && user !== false && n !== was\) Snd\.play\('move'\)/.test(s[0]), 'petit son au volume choisi, jamais quand on coupe');
});

test('volume : l\'aide du bas propose « Régler le volume » et « Couper / Rétablir le son » sur la carte Son, et seulement là', () => {
  assert.ok(/C\.ccSel === 'sound' \? base\.concat\(\[\['lbrb', 'Régler le volume'\], \['x', volNow\(\) > 0 \? 'Couper le son' : 'Rétablir le son'\]\]\) : base/.test(consoleJs));
  assert.ok(/paintHints\(\);   \/\/ l'aide du bas dépend de la carte affichée/.test(consoleJs));
  assert.ok(/C\.ccApi = null;\s*C\.ccSel = null;/.test(consoleJs), 'à la fermeture du menu, plus de carte sélectionnée');
});

test('volume : les textes de la barre sont traduits en anglais', () => {
  const en = require('../src/shared/lang-en.js');
  const dict = en.dict || en.EN || en;
  for (const [fr, us] of [['Muet', 'Muted'], ['Couper le son', 'Mute'], ['Rétablir le son', 'Unmute'], ['Régler le volume', null]]) {
    const v = dict[fr];
    assert.ok(typeof v === 'string' && v.length, 'pas de traduction anglaise pour « ' + fr + ' »');
    if (us) assert.strictEqual(v, us);
  }
});

test('volume : icône « muet » dessinée dans les deux packs et en traits fins', () => {
  assert.strictEqual(iconpack.ALIASES.mute, 'muted');
  for (const st of ['ps5', 'xbox']) assert.ok(/<path/.test(iconpack.inner(st, 'mute') || ''), st);
  assert.ok(/mute: 'M11 5L6 9H2v6h4l5 4z/.test(read('src/renderer/app.js')));
});

test('volume : même échelle que le moteur de sons (0 = aucun son, 100 = plein volume)', () => {
  assert.strictEqual(sound.volumeGain(0), 0);
  assert.ok(sound.volumeGain(100) > sound.volumeGain(55) && sound.volumeGain(55) > sound.volumeGain(5));
  assert.strictEqual(sound.cleanVolume(0), 0);
  assert.strictEqual(sound.cleanVolume(250), 100);
});

// ---------- retours après la livraison : bande d'image sous la barre du haut + aperçu des icônes ----------
test('console : plus de bande d\'image entre la barre du haut et l\'en-tête de la bibliothèque, ni derrière Social / Boutiques', () => {
  const css = read('src/renderer/console.css');
  assert.ok(/\.c-head::before\{content:'';position:absolute;left:0;right:0;bottom:100%;height:\d+px;background:var\(--bg\)/.test(css), 'le fond plein de l\'en-tête doit monter jusqu\'à la barre');
  assert.ok(/html\.console\.c-fullpage #main\{padding:68px 10px 10px;gap:0;background:var\(--bg\)\}/.test(read('src/renderer/pages.css')), 'pages plein écran : fond plein');
});

test('options : aperçu des trois styles d\'icônes (le style choisi est entouré), dessiné même en mode bureau', () => {
  const app = read('src/renderer/app.js');
  assert.ok(/function iconIn\(style, name, size\)/.test(app) && /function classicIcon\(name, size\)/.test(app));
  assert.ok(/const ICON_PREVIEW = \['home', 'grid', 'star', 'layers', 'shop', 'pad', 'volume', 'cog'\]/.test(app));
  assert.ok(/ICON_STYLE_CHOICES\.map\(\(\[id, label\]\) => h\('div', \{ class: 'icon-prev-row' \+ \(id === cur \? ' on' : ''\)/.test(app));
  assert.ok(/h\('div', \{ class: 'icon-box' \}, iconSel, iconPreview\(\)\)/.test(app));
  const css = read('src/renderer/dock.css');   // options.css est réservé à la console : ces règles servent aussi au bureau
  assert.ok(/\.icon-prev-row\.on\{border-color:var\(--accent\)/.test(css) && /html\.console \.icon-prev-i\{/.test(css));
  // chaque icône montrée existe dans les deux packs (sinon l'aperçu retomberait sur les traits fins sans le dire)
  for (const n of ['home', 'grid', 'star', 'layers', 'shop', 'pad', 'volume', 'cog']) for (const st of ['ps5', 'xbox']) assert.ok(iconpack.inner(st, n), st + ' / ' + n);
});
