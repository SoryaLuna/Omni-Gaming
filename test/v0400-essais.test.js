'use strict';
// 0.40.0 : les effets du fond, la transition et le style unique (l'ancien bureau et l'ancienne console ne sont plus proposés).
// Règle vérifiée ici : plus aucun interrupteur d'ancien style ; seules les feuilles réservées (studio.css, ps5.css) décident de l'allure.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const backup = require('../src/core/backup');
const bgfx = require('../src/shared/bgfx');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

async function makeService() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0400e-'));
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

// ---------- Réglages ----------

test('0.40 réglages : le nouveau style est le SEUL (plus d\'interrupteurs d\'essai) ; particules du fond allumées (1.0), transition « standard » par défaut', async () => {
  const { svc, dir } = await makeService();
  for (const k of ['uiStudio', 'uiPs5', 'newTransition']) assert.ok(!(k in svc.settings), k + ' n\'existe plus');
  assert.strictEqual(svc.settings.consoleParticles, true, '1.0 : particules et lumière du fond allumées par défaut');
  assert.ok(!('consoleFx' in svc.settings), 'l\'ancien réglage « Effets du fond » n\'existe plus');
  assert.strictEqual(svc.settings.transitionSpeed, 'standard');
  assert.strictEqual(svc.settings.modeTransition, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('0.40 réglages : seuls « vrai » et « faux » sont acceptés pour les particules du fond, et seules « standard » / « fast » pour la durée ; les anciens interrupteurs sont ignorés', async () => {
  const { svc, dir } = await makeService();
  await svc.saveSettings({ consoleParticles: false, transitionSpeed: 'fast', uiStudio: true, uiPs5: true, newTransition: true, consoleFx: true });
  assert.strictEqual(svc.settings.consoleParticles, false);
  assert.strictEqual(svc.settings.transitionSpeed, 'fast');
  for (const k of ['uiStudio', 'uiPs5', 'newTransition', 'consoleFx']) assert.ok(!(k in svc.settings), k + ' : ignoré');
  await svc.saveSettings({ consoleParticles: 'true', transitionSpeed: 'turbo' });
  assert.strictEqual(svc.settings.consoleParticles, false, 'valeur absurde ignorée');
  assert.strictEqual(svc.settings.transitionSpeed, 'fast', 'durée inconnue ignorée');
  await svc.saveSettings({ consoleParticles: true });
  assert.strictEqual(svc.settings.consoleParticles, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('0.40 réglages : un fichier de réglages abîmé (ou venant de la première passe) retombe sur « allumé » (1.0) et « standard » ; les anciens interrupteurs disparaissent', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0400f-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ uiStudio: true, uiPs5: true, newTransition: true, consoleFx: true, consoleParticles: [], transitionSpeed: 'warp' }));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('non'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0, achDelayMs: 0, achAfterGameMs: -1, emit: () => {}, log: () => {}
  });
  await svc.init();
  assert.strictEqual(svc.settings.consoleParticles, true);
  assert.strictEqual(svc.settings.transitionSpeed, 'standard');
  for (const k of ['uiStudio', 'uiPs5', 'newTransition', 'consoleFx']) assert.ok(!(k in svc.settings), k);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('0.40 sauvegarde : les réglages de la 0.40 voyagent dans l\'export / import des réglages (les anciens interrupteurs d\'essai n\'y sont plus)', () => {
  for (const k of ['transitionSpeed', 'consoleParticles', 'uiScale', 'uiScaleConsole']) assert.ok(backup.SETTINGS_EXPORTED.includes(k), k);
  assert.ok(!backup.SETTINGS_EXPORTED.includes('consoleFx'), 'remplacé par consoleParticles');
  for (const k of ['newTransition', 'uiStudio', 'uiPs5']) assert.ok(!backup.SETTINGS_EXPORTED.includes(k), k);
});

// ---------- Isolation des feuilles de style ----------

// Découpe un fichier CSS en [sélecteur, blocs] (à plat, @media dépliés, @keyframes ignorés).
function selectors(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  let i = 0;
  function block(from, to, keyframes) {
    let pos = from;
    while (pos < to) {
      const open = css.indexOf('{', pos);
      if (open < 0 || open >= to) break;
      const head = css.slice(pos, open).trim();
      let depth = 1, j = open + 1;
      while (j < to && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
      if (/^@(media|supports)/.test(head)) block(open + 1, j - 1, keyframes);
      else if (/^@/.test(head)) { /* @keyframes, @font-face… : ignoré */ }
      else if (!keyframes) for (const s of head.split(',')) out.push(s.trim());
      pos = j;
    }
  }
  block(0, css.length, false);
  void i;
  return out;
}

test('0.40 isolation : chaque règle de studio.css est réservée à « html.ui-studio » (sauf le bouton Filtres, masqué par défaut)', () => {
  const sels = selectors(read('src/renderer/studio.css'));
  assert.ok(sels.length > 60);
  const free = sels.filter(s => !/^html\.ui-studio[.: ]/.test(s));
  assert.deepStrictEqual(free, ['.lib-fbtn'], 'sélecteurs non réservés : ' + free.join(' | '));
  assert.match(read('src/renderer/studio.css'), /\.lib-fbtn\{display:none\}/);
});

test('0.40 isolation : chaque règle de ps5.css est réservée à « html.console.ui-ps5 » / « ui-fx » (ou au canevas des particules)', () => {
  const sels = selectors(read('src/renderer/ps5.css'));
  assert.ok(sels.length > 25);
  const ok = s => /^html\.console\.ui-ps5(?:[.: >#\[]|$)/.test(s) || /^html\.console\.t-clair\.ui-ps5(?:[.: ]|$)/.test(s) || /^html\.console\.ui-fx[.: ]/.test(s)
    || /^html\.a11y-calm(\.console\.ui-fx)?[.: ]/.test(s) || /^html\.(mt-busy|game-running|win-blur) #c-bg/.test(s) || /^html\.onb-open #c-fx/.test(s) || /^#c-fx$/.test(s);   // 1.0 : le fond se fige pendant un jeu, une fenêtre en arrière-plan et l\'écran de bienvenue
  const bad = sels.filter(s => !ok(s));
  assert.deepStrictEqual(bad, [], 'sélecteurs non réservés : ' + bad.join(' | '));
  assert.ok(!/@media[^{]*\{[^}]*html\.console\s+#main\b/.test(read('src/renderer/ps5.css')));
});

test('0.40 isolation : console.css correspond au verrou (seul le vieux « Menu » en feuille en est sorti ; le reste vit dans dock.css et ps5.css)', () => {
  const lock = require('./console-lock');
  const sha = require('crypto').createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'src/renderer/console.css'))).digest('hex');
  assert.strictEqual(sha, lock.css);
});

test('0.40 isolation : index.html charge les feuilles de style et le module des effets, dans le bon ordre', () => {
  const html = read('src/renderer/index.html');
  const order = ['styles.css', 'mosaique.css', 'studio.css', 'console.css', 'dock.css', 'ps5.css'].map(f => html.indexOf('href="' + f + '"'));
  assert.ok(order.every(n => n > 0) && order.every((n, i) => !i || n > order[i - 1]), 'ordre des feuilles : ' + order);
  assert.ok(html.includes('../shared/bgfx.js') && html.includes('../shared/modetransition.js'));
});

test('0.40 console : la transition est prise si elle est permise (interrupteur « Animation entre les modes ») ET si les animations ne sont pas réduites ; sinon l\'ancien voile sert de secours', () => {
  const js = read('src/renderer/console.js');
  assert.match(js, /S\.settings\.modeTransition !== false && !calmMotion\(\)/);
  assert.ok(!/newTransition/.test(js), 'plus d\'interrupteur d\'essai');
  assert.match(js, /document\.documentElement\.classList\.contains\('mt-busy'\)/, 'la manette est ignorée sous l\'overlay');
  assert.match(js, /'data-title': g\.title/);
});

test('0.40 Options : plus d\'onglet « Essais » ; la durée, « Voir la transition », « Tester le son » et « Effets du fond » sont dans Options > Mode console ; le nouveau style est posé d\'office', () => {
  const js = read('src/renderer/app.js');
  assert.ok(!/\['essais', 'Essais'/.test(js) && !js.includes('buildTrialCards'), 'onglet Essais supprimé');
  for (const id of ['s-console-particles', 's-transition-speed', 'btn-trial-transition', 'btn-trial-sound']) assert.ok(js.includes("'" + id + "'"), id);
  for (const id of ['s-ui-studio', 's-ui-ps5', 's-new-transition']) assert.ok(!js.includes("'" + id + "'"), id + ' supprimé');
  assert.match(js, /cl?assList\.toggle\('ui-fx', s\.consoleParticles !== false\)/);
  assert.ok(!/toggle\('ui-studio'|toggle\('ui-ps5'/.test(js), 'les classes ne dépendent plus d\'un réglage');
  assert.match(read('src/renderer/index.html'), /<html lang="fr" class="ui-studio ui-ps5">/);
  const card = js.slice(js.indexOf('function buildConsoleCard'), js.indexOf('// Affichage (Réglages du mode console)'));
  for (const id of ['s-transition-speed', 'btn-trial-transition', 'btn-trial-sound', 's-console-particles']) assert.ok(card.includes("'" + id + "'"), id + ' est dans la carte Mode console');
});

// ---------- Particules ----------

function fakeEnv(classes, extra) {
  const cls = new Set(classes);
  const calls = { raf: [], caf: [] };
  const canvases = [];
  const ctxCalls = { clear: 0, arc: 0 };
  const doc = {
    hidden: false,
    documentElement: { classList: { contains: c => cls.has(c) } },
    getElementById: () => null,
    createElement: () => {
      const c = { id: '', width: 0, height: 0, setAttribute() {}, remove() { c.removed = true; }, getContext: () => ({
        clearRect() { ctxCalls.clear++; }, beginPath() {}, arc() { ctxCalls.arc++; }, fill() {}, set globalAlpha(v) {}, set fillStyle(v) {} }) };
      canvases.push(c);
      return c;
    },
    body: { appendChild() {} },
    addEventListener() {}
  };
  const win = { innerWidth: 1920, innerHeight: 1080, matchMedia: () => ({ matches: !!(extra && extra.reduced) }), addEventListener() {},
    requestAnimationFrame: f => { calls.raf.push(f); return calls.raf.length; }, cancelAnimationFrame: i => calls.caf.push(i) };
  return { cls, calls, canvases, ctxCalls, doc, win };
}

test('0.40 effets : réglage coupé = aucun canevas, aucune animation', () => {
  const e = fakeEnv(['console', 'on-art']);
  const fx = bgfx.create({ document: e.doc, window: e.win });
  fx.sync();
  assert.strictEqual(e.canvases.length, 0);
  assert.strictEqual(e.calls.raf.length, 0);
});

test('0.40 effets : allumé dans la console = un petit canevas (moitié de la fenêtre) et des particules qui bougent, avec ou sans image de fond (1.0 : partout)', () => {
  const e = fakeEnv(['console', 'ui-fx']);
  const fx = bgfx.create({ document: e.doc, window: e.win, random: (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })() });
  fx.sync();
  assert.strictEqual(e.canvases.length, 1);
  assert.deepStrictEqual([e.canvases[0].width, e.canvases[0].height], [960, 540]);
  assert.strictEqual(fx.particles().length, bgfx.COUNT);
  const y0 = fx.particles().map(p => p.y);
  e.calls.raf[0](1000); e.calls.raf[e.calls.raf.length - 1](1100);
  assert.ok(e.ctxCalls.arc >= bgfx.COUNT, 'les particules sont dessinées');
  assert.ok(fx.particles().some((p, i) => p.y !== y0[i]), 'elles se déplacent');
});

test('0.40 effets : tout s\'arrête (fenêtre cachée, animations réduites, transition en cours, jeu lancé, fenêtre en arrière-plan, écran de bienvenue) et le canevas disparaît quand on coupe', () => {
  for (const [name, mk] of [['fenêtre cachée', e => { e.doc.hidden = true; }], ['animations réduites (système)', null], ['« calme »', e => e.cls.add('a11y-calm')],
    ['transition en cours', e => e.cls.add('mt-busy')], ['jeu lancé', e => e.cls.add('game-running')], ['fenêtre en arrière-plan', e => e.cls.add('win-blur')],
    ['écran de bienvenue', e => e.cls.add('onb-open')]]) {
    const e = fakeEnv(['console', 'on-art', 'ui-fx'], { reduced: name.startsWith('animations') });
    if (mk) mk(e);
    const fx = bgfx.create({ document: e.doc, window: e.win });
    fx.sync();
    assert.strictEqual(e.calls.raf.length, 0, name + ' : aucune animation demandée');
    assert.strictEqual(fx.wanted(), false, name);
  }
  const e = fakeEnv(['console', 'on-art', 'ui-fx']);
  const fx = bgfx.create({ document: e.doc, window: e.win });
  fx.sync();
  assert.strictEqual(e.canvases.length, 1);
  e.cls.delete('ui-fx');
  fx.sync();
  assert.ok(e.canvases[0].removed, 'canevas retiré : plus de mémoire gardée');
  assert.strictEqual(fx.canvas(), null);
});

test('0.40 effets : step garde les particules dans la fenêtre (une qui sort par le haut revient par le bas)', () => {
  const parts = [{ x: 10, y: -7, vx: 0, vy: -10, ph: 0, sp: 1, r: 1, a: .2 }, { x: 5, y: 50, vx: -200, vy: 0, ph: 0, sp: 1, r: 1, a: .2 }];
  bgfx.step(parts, 0.1, 100, 80);
  assert.ok(parts[0].y > 80, 'revient par le bas');
  assert.strictEqual(parts[1].x, 106, 'revient par la droite');
  const a = bgfx.alphaOf({ a: .3, ph: 0 });
  assert.ok(a > 0 && a <= .3);
});
