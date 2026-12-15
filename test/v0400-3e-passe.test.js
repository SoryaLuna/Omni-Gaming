'use strict';
// 0.40.0, 3e passe : taille de l'interface séparée bureau / console, « Voir en direct » supprimé, police OpenDyslexic fournie,
// « Ne pas compter sur la couleur » par défaut, console : plus de bouton Options en haut, boutons homogènes, touches colorées, flou plus léger, sons.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const G = require('../src/shared/glyphs');
const Sound = require('../src/shared/sound');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

async function makeService(saved) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0400p3-'));
  if (saved) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(saved));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau dans ce test'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0, achDelayMs: 0, achAfterGameMs: -1,
    emit: () => {}, log: () => {}
  });
  await svc.init();
  return { svc, dir };
}

// ---------- Taille de l'interface : un réglage par mode ----------

test('0.40 taille : la console reprend la taille déjà choisie la première fois (rien ne saute), puis chaque mode a la sienne', async () => {
  const { svc, dir } = await makeService({ uiScale: 'large' });   // ancien fichier : une seule taille
  assert.strictEqual(svc.settings.uiScale, 'large');
  assert.strictEqual(svc.settings.uiScaleConsole, 'large', 'migration : la console garde ce que l\'utilisateur voyait');
  await svc.saveSettings({ uiScale: 'small' });
  assert.strictEqual(svc.settings.uiScale, 'small');
  assert.strictEqual(svc.settings.uiScaleConsole, 'large', 'changer le bureau ne touche pas la console');
  await svc.saveSettings({ uiScaleConsole: 'xlarge' });
  assert.strictEqual(svc.settings.uiScaleConsole, 'xlarge');
  assert.strictEqual(svc.settings.uiScale, 'small', 'changer la console ne touche pas le bureau');
  await svc.saveSettings({ uiScale: 'énorme', uiScaleConsole: 42 });
  assert.strictEqual(svc.settings.uiScale, 'small'); assert.strictEqual(svc.settings.uiScaleConsole, 'xlarge', 'valeurs inconnues ignorées');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('0.40 taille : nouveau fichier de réglages = « Auto » partout ; une valeur abîmée retombe sur la taille du bureau, puis sur « Auto »', async () => {
  const a = await makeService();
  assert.strictEqual(a.svc.settings.uiScale, 'auto'); assert.strictEqual(a.svc.settings.uiScaleConsole, 'auto');
  const b = await makeService({ uiScale: 'tiny', uiScaleConsole: 'blabla' });
  assert.strictEqual(b.svc.settings.uiScaleConsole, 'tiny');
  const c = await makeService({ uiScale: 'blabla', uiScaleConsole: 'blabla' });
  assert.strictEqual(c.svc.settings.uiScale, 'auto'); assert.strictEqual(c.svc.settings.uiScaleConsole, 'auto');
  for (const x of [a, b, c]) fs.rmSync(x.dir, { recursive: true, force: true });
});

test('0.40 taille : le processus principal calcule le zoom avec le réglage DU MODE en cours, et réagit aux deux réglages', () => {
  const main = read('src/main.js');
  assert.match(main, /function scalePref\(\) \{[\s\S]*uiMode === 'console' \? s\.uiScaleConsole : s\.uiScale/);
  assert.match(main, /pref: prefOverride \|\| scalePref\(\)/);
  assert.match(main, /info\.pref = scalePref\(\)/);
  assert.match(main, /p\.uiScale !== undefined \|\| p\.uiScaleConsole !== undefined\)\) applyUiScale\(\)/);
  assert.match(main, /uiMode = on \? 'console' : 'bureau';[\s\S]{0,200}zoom: applyUiScale\(\)/, 'le changement de mode recalcule la taille');
});

test('0.40 taille : les Options règlent la taille du mode en cours (avec miniature) ; depuis le bureau on règle aussi celle de la console', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /const scaleKey = \(\) => \(S\.console \? 'uiScaleConsole' : 'uiScale'\)/);
  assert.match(app, /save\(\{ \[KEY\]: v \}\)/);
  assert.match(app, /Taille de l\\'interface \(mode console\)/);
  assert.match(app, /Taille de l\\'interface \(mode bureau\)/);
  assert.match(app, /s-uiscale-console/);
  assert.match(app, /sizeOther: S\.console \? null/, 'dans la console : une seule ligne (la sienne)');
});

// ---------- Police OpenDyslexic fournie ----------

test('0.40 police : OpenDyslexic (normale et grasse, licence SIL OFL) est livrée avec Omni et chargée par la page ; elle diffère de « Lisible »', () => {
  for (const f of ['OpenDyslexic-Regular.woff2', 'OpenDyslexic-Bold.woff2']) {
    const b = fs.readFileSync(path.join(ROOT, 'src/assets/fonts', f));
    assert.strictEqual(b.slice(0, 4).toString('latin1'), 'wOF2', f + ' : vraie police WOFF2');
    assert.ok(b.length > 50000 && b.length < 400000, f + ' : taille raisonnable');
  }
  const ofl = read('src/assets/fonts/OFL-OpenDyslexic.txt');
  assert.match(ofl, /SIL OPEN FONT LICENSE Version 1\.1/); assert.match(ofl, /Abbie Gonzalez/);
  const css = read('src/renderer/styles.css');
  assert.match(css, /@font-face\{font-family:"OpenDyslexic";src:url\("\.\.\/assets\/fonts\/OpenDyslexic-Regular\.woff2"\) format\("woff2"\);font-weight:400/);
  assert.match(css, /@font-face\{font-family:"OpenDyslexic";src:url\("\.\.\/assets\/fonts\/OpenDyslexic-Bold\.woff2"\) format\("woff2"\);font-weight:700/);
  const dys = /html\.a11y-font-dyslexic body[^{]*\{font-family:([^}]*)!important\}/.exec(css)[1];
  const rea = /html\.a11y-font-readable body[^{]*\{font-family:([^}]*)!important\}/.exec(css)[1];
  assert.ok(dys.startsWith('OpenDyslexic,') && !rea.includes('OpenDyslexic'), 'deux polices différentes');
  assert.notStrictEqual(dys, rea);
  assert.match(read('src/renderer/index.html'), /font-src 'self'/, 'la politique de sécurité autorise les polices du dossier de l\'application');
  assert.ok(fs.existsSync(path.join(ROOT, 'src/assets/fonts/OpenDyslexic-Regular.woff2')) && /"src\/\*\*\/\*"/.test(read('package.json')), 'embarquée par electron-builder (src/**/*)');
  assert.match(read('LICENSE') + read('README.md'), /OpenDyslexic/, 'la police et sa licence sont citées');
});

test('0.40 accessibilité : « Ne pas compter sur la couleur » est activé par défaut, et la lettre tient dans le rond du style Studio', () => {
  const A = require('../src/shared/a11y');
  assert.strictEqual(A.DEFAULTS.nocolor, true);
  assert.ok(A.classesOf({}).includes('a11y-nocolor'));
  assert.strictEqual(A.clean({ font: 'dyslexic' }).nocolor, true, 'pas encore réglé : activé');
  assert.strictEqual(A.clean({ nocolor: false }).nocolor, false, 'choix explicite respecté');
  assert.match(read('src/renderer/studio.css'), /html\.ui-studio\.a11y-nocolor:not\(\.console\) \.md-dot\{width:17px;height:17px\}/);
});

// ---------- Console : bouton Options, boutons homogènes, touches colorées, flou ----------

test('0.40 console : plus de bouton Options en haut à droite (les Options restent dans le menu du bas et avec LB / RB)', () => {
  const js = read('src/renderer/console.js');
  assert.ok(!js.includes("id: 'c-settings'") && !js.includes('paintGear'), 'bouton retiré');
  assert.ok(js.includes("['settings', 'Options'") || /'settings', 'Options'/.test(js), 'Options toujours dans le menu du bas');
  assert.match(js, /const SECTIONS = \['installed', 'library', 'collections', 'fav', 'what', 'settings'\]/);
});

test('0.40 console : les boutons (Accueil, Bibliothèque, Jouer, Favori, Détails, fiche) et l\'aide du bas ont la même matière que le menu du bas', () => {
  const css = read('src/renderer/ps5.css');
  for (const frag of ['html.console.ui-ps5 .nav-item', 'html.console.ui-ps5 .h-play', 'html.console.ui-ps5 .h-round', 'html.console.ui-ps5 .c-actions .btn', 'html.console.ui-ps5 #c-hints', 'html.console.ui-ps5 .c-key.col']) assert.ok(css.includes(frag), frag);
  assert.match(css, /\.nav-item:focus,html\.console\.ui-ps5 \.nav-item:hover[^{]*\{[^}]*background:var\(--text\);color:var\(--bg\)/, 'la sélection s\'inverse comme dans le menu du bas');
  assert.match(css, /html\.console\.ui-ps5 #c-hints\{[^}]*border-radius:999px/, 'capsule de verre');
});

test('0.40 console : à la manette, les boutons de face prennent la couleur de la manette détectée (Xbox, PlayStation) ; Nintendo et les autres touches restent neutres', () => {
  assert.deepStrictEqual(['ok', 'back', 'x', 'y'].map(k => G.color('xbox', k)), ['#6ec65b', '#f0524a', '#4aa3f0', '#f5c230']);
  assert.deepStrictEqual(['ok', 'back', 'x', 'y'].map(k => G.color('playstation', k)), ['#6aa6ff', '#ff6b75', '#f08fd0', '#4fd1a5']);
  for (const k of ['ok', 'back', 'x', 'y', 'lt', 'menu']) assert.strictEqual(G.color('nintendo', k), '');
  for (const f of ['xbox', 'playstation']) for (const k of ['lt', 'lbrb', 'menu', 'rs']) assert.strictEqual(G.color(f, k), '', f + ' ' + k);
  assert.strictEqual(G.color('inconnue', 'ok'), '');
  const js = read('src/renderer/console.js');
  assert.match(js, /const padColor = k => \(C\.device === 'pad' && GL && GL\.color \? GL\.color\(glyphFamily\(\), k\) : ''\)/, 'seulement à la manette, jamais au clavier');
  // 0.40.2 : une seule fonction dessine toutes les touches (aide du bas, boutons de la fiche, barre des réglages) et pose la couleur (--kc) et la classe « col »
  assert.match(js, /el\.style\.setProperty\('--kc', col\)/);
  assert.match(js, /function fillKey\(el, k, base\)/, 'les touches dans les boutons de la fiche aussi');
});

test('0.40 console : le « Flou d\'arrière-plan » de l\'accueil est plus léger (10 px → 7 px en 0.40, puis 5 px en 0.40.2, à 1920 de large)', () => {
  const js = read('src/renderer/console.js');
  assert.match(js, /const soft = 5 \* W \/ 1920/);   // 0.40.2 : encore un peu moins flou (demandé)
  assert.ok(!/const soft = 10 \* W/.test(js) && !/const soft = 7 \* W/.test(js));
});

// ---------- Sons de navigation ----------

test('0.40 sons : les sons de navigation utilisent les notes de la signature (sol majeur), un timbre doux (triangle + filtre) et restent courts', () => {
  const GMAJ = [392, 440, 493.88, 587.33, 659.25, 739.99, 783.99, 880, 987.77, 1174.66];
  const near = f => GMAJ.some(g => Math.abs(g - f) < 0.02);
  for (const name of ['move', 'tab', 'ok', 'back']) {
    const notes = Sound.SOUNDS[name];
    assert.ok(notes.length >= 1 && notes.length <= 3, name);
    for (const n of notes) {
      assert.ok(near(n.f), name + ' : ' + n.f + ' Hz est une note de sol majeur');
      if (n.to) assert.ok(near(n.to), name + ' : ' + n.to + ' Hz');
      assert.ok(n.at + n.d <= 0.25, name + ' : bref');
    }
    assert.ok(notes.some(n => n.type === 'triangle' && n.cut >= 1500 && n.cut <= 4000), name + ' : timbre doux');
  }
  assert.ok(Sound.SOUNDS.ok[0].f < Sound.SOUNDS.ok[1].f, 'valider monte');
  assert.ok(Sound.SOUNDS.back[0].f > Sound.SOUNDS.back[0].to, 'retour descend');
});

test('0.40 sons : le filtre doux est branché (oscillateur → filtre → gain) quand le navigateur le permet, et ignoré sinon', () => {
  const mk = (withFilter) => {
    const rec = { filters: 0, chain: [] };
    class Ctx {
      constructor() { this.state = 'running'; this.currentTime = 1; this.destination = {}; }
      createOscillator() { const o = { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect(n) { rec.chain.push(['osc', n.kind || 'x']); }, start() {}, stop() {} }; o.kind = 'osc'; return o; }
      createGain() { const g = { kind: 'gain', gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; return g; }
    }
    if (withFilter) Ctx.prototype.createBiquadFilter = function () { rec.filters++; return { kind: 'filter', Q: {}, frequency: { setValueAtTime() {} }, connect() {} }; };
    return { Ctx, rec };
  };
  const a = mk(true);
  assert.strictEqual(Sound.create({ AudioContext: a.Ctx, getLevel: () => 'medium', now: () => 0 }).play('ok'), true);
  assert.strictEqual(a.rec.filters, Sound.SOUNDS.ok.filter(n => n.cut).length, 'un filtre par note adoucie');
  const b = mk(false);
  assert.strictEqual(Sound.create({ AudioContext: b.Ctx, getLevel: () => 'medium', now: () => 0 }).play('ok'), true, 'sans filtre : le son joue quand même');
});

// ---------- Transition : le satellite et sa petite traînée ----------

test('0.40 transition : la barre blanche n\'est plus « tracée » par le satellite : elle apparaît peu à peu (paramètre LAG) et le satellite a une petite traînée de 9 morceaux', () => {
  const MT = require('../src/shared/modetransition.js');
  assert.ok(MT.LAG > 0 && MT.LAG < 0.5); assert.strictEqual(MT.TAIL_N, 9);
  const src = read('src/shared/modetransition.js');
  assert.ok(!/trail1|trail2|tr1b|tr2b/.test(src), 'plus de longs traits de traînée');
  assert.match(src, /tailF: tails\(TAIL_N\)/);
});

test('0.40.0 (3e passe) : le repère de « défilement continu » est DANS la liste qui défile (sinon tout se charge d\'un coup)', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
  assert.match(app, /const inside = !!own && \/\^\(auto\|scroll\)\$\/\.test\(getComputedStyle\(own\)\.overflowY\)/);
  assert.match(app, /\(inside \? own : host\)\.appendChild\(sentinel\)/);
  assert.match(app, /grid\.insertBefore\(frag, sentinel\)/);
});
