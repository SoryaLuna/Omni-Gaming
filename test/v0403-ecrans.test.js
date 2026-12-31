'use strict';
// 0.40.3 : « Changer d'écran » (module screens.js : liste, écran mémorisé, rectangle de destination).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../src/core/screens');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const D = (id, x, y, w, h, o) => Object.assign({ id, label: '', bounds: { x, y, width: w, height: h }, size: { width: w, height: h }, scaleFactor: 1, displayFrequency: 60, internal: false }, o || {});

test('liste : triée de gauche à droite, numérotée, nom du système sinon « Écran N », Principal / Intégré / Ici', () => {
  const list = S.describe([
    D(7, 1920, 0, 2560, 1440, { label: 'DELL U2723QE', displayFrequency: 144 }),
    D(3, 0, 0, 1920, 1080, { label: 'Generic PnP Monitor', internal: true }),
    D(9, 4480, 0, 1280, 800, { label: '' })
  ], { hereId: 7, primaryId: 3 });
  assert.deepStrictEqual(list.map(s => s.number), [1, 2, 3]);
  assert.deepStrictEqual(list.map(s => s.id), [3, 7, 9]);
  assert.deepStrictEqual(list.map(s => s.name), ['Écran 1', 'DELL U2723QE', 'Écran 3']);
  assert.deepStrictEqual(list.map(s => s.primary), [true, false, false]);
  assert.deepStrictEqual(list.map(s => s.here), [false, true, false]);
  assert.strictEqual(list[0].internal, true);
  assert.strictEqual(S.modeText(list[1]), '2560×1440 · 144 Hz');
  assert.strictEqual(S.modeText(D(1, 0, 0, 0, 0) && { width: 0, height: 0, hz: 0 }), 'résolution inconnue');
});

test('liste : la résolution réelle tient compte de l\'échelle Windows (150 % : 1280×720 affichés = 1920×1080)', () => {
  const [s] = S.describe([D(1, 0, 0, 1280, 720, { scaleFactor: 1.5 })], { hereId: 1, primaryId: 1 });
  assert.strictEqual(s.width, 1920);
  assert.strictEqual(s.height, 1080);
});

test('liste : deux écrans du même modèle se distinguent par leur numéro', () => {
  const list = S.describe([D(1, 0, 0, 1920, 1080, { label: 'LG 27GL850' }), D(2, 1920, 0, 1920, 1080, { label: 'LG 27GL850' })], { hereId: 1, primaryId: 1 });
  assert.deepStrictEqual(list.map(s => s.name), ['LG 27GL850 (1)', 'LG 27GL850 (2)']);
});

test('liste : entrées abîmées ignorées, liste vide ou absente = rien, jamais d\'exception', () => {
  assert.deepStrictEqual(S.describe(null, {}), []);
  assert.deepStrictEqual(S.describe([null, {}, { id: 'x' }, { id: 1 }], {}), []);
  assert.strictEqual(S.describe([D(1, 0, 0, 800, 600)], undefined).length, 1);
});

test('noms inutiles écartés (Generic PnP Monitor, \\\\.\\DISPLAY1…), noms utiles gardés et raccourcis', () => {
  for (const t of ['Generic PnP Monitor', '\\\\.\\DISPLAY1', 'Unknown', '  ', 'Moniteur PnP (standard)', 'Display 2']) assert.strictEqual(S.cleanLabel(t), '', t);
  assert.strictEqual(S.cleanLabel('Samsung  Odyssey G7'), 'Samsung Odyssey G7');
  assert.strictEqual(S.cleanLabel('x'.repeat(100)).length, 40);
  assert.strictEqual(S.cleanLabel('Écran\u0000\u0007Test'), 'Écran Test');
});

test('écran mémorisé : retrouvé par le nom et la taille, sinon par la place et la taille ; sinon null (écran principal)', () => {
  const tv = D(5, 1920, 0, 3840, 2160, { label: 'LG TV' });
  const main = D(1, 0, 0, 1920, 1080, { label: 'DELL' });
  const saved = S.signature(tv);
  assert.strictEqual(S.match(saved, [main, tv]), tv);
  // les identifiants changent d'un démarrage à l'autre : on ne s'en sert pas
  const tv2 = D(42, 1920, 0, 3840, 2160, { label: 'LG TV' });
  assert.strictEqual(S.match(saved, [D(40, 0, 0, 1920, 1080, { label: 'DELL' }), tv2]), tv2);
  // écran rebranché ailleurs : le nom et la taille suffisent
  assert.strictEqual(S.match(saved, [main, D(8, 3000, 100, 3840, 2160, { label: 'LG TV' })]).id, 8);
  // sans nom : la place et la taille
  const anon = S.signature(D(3, 1920, 0, 1280, 800));
  assert.strictEqual(S.match(anon, [main, D(11, 1920, 0, 1280, 800)]).id, 11);
  // débranché : rien
  assert.strictEqual(S.match(saved, [main]), null);
  assert.strictEqual(S.match(null, [main]), null);
  assert.strictEqual(S.match({ width: 'x' }, [main]), null);
});

test('réglage mémorisé : seule la forme attendue passe, valeurs absurdes refusées', () => {
  assert.deepStrictEqual(S.cleanSaved({ label: 'TV', width: 1920, height: 1080, x: 0, y: 0 }), { label: 'TV', width: 1920, height: 1080, x: 0, y: 0 });
  for (const bad of [null, 'x', 5, {}, { width: 0, height: 10, x: 0, y: 0 }, { width: 1920, height: 1080, x: 'a', y: 0 }, { width: 99999999, height: 1080, x: 0, y: 0 }, { width: 1920, height: 1080, x: 1e9, y: 0 }]) assert.strictEqual(S.cleanSaved(bad), null, JSON.stringify(bad));
});

test('rectangle de destination : bien à l\'intérieur de l\'écran visé, même à gauche ou au-dessus de l\'écran principal', () => {
  for (const b of [{ x: 1920, y: 0, width: 2560, height: 1440 }, { x: -1920, y: -200, width: 1920, height: 1080 }, { x: 0, y: 0, width: 800, height: 600 }]) {
    const r = S.targetRect(b);
    assert.ok(r.x >= b.x && r.y >= b.y && r.x + r.width <= b.x + b.width && r.y + r.height <= b.y + b.height || b.width < 800, JSON.stringify(b) + ' → ' + JSON.stringify(r));
  }
  assert.deepStrictEqual(S.targetRect({ x: 1920, y: 0, width: 2560, height: 1440 }), { x: 1920 + 256, y: 144, width: 2048, height: 1152 });
});

test('Wayland : reconnu à l\'avance (Linux seulement, OMNI_X11 le désactive)', () => {
  assert.strictEqual(S.waylandLikely('linux', { XDG_SESSION_TYPE: 'wayland' }), true);
  assert.strictEqual(S.waylandLikely('linux', { WAYLAND_DISPLAY: 'wayland-0' }), true);
  assert.strictEqual(S.waylandLikely('linux', { WAYLAND_DISPLAY: 'wayland-0', OMNI_X11: '1' }), false);
  assert.strictEqual(S.waylandLikely('linux', { XDG_SESSION_TYPE: 'x11' }), false);
  assert.strictEqual(S.waylandLikely('win32', { XDG_SESSION_TYPE: 'wayland' }), false);
});

test('retour automatique : 10 secondes', () => { assert.strictEqual(S.CONFIRM_SECONDS, 10); });

test('texte d\'un écran : le module de la page (shared/screens.js) donne le même texte que core/screens.js', () => {
  const sh = require('../src/shared/screens.js');
  for (const s of [{ width: 2560, height: 1440, hz: 144 }, { width: 1920, height: 1080, hz: 0 }, { width: 0, height: 0, hz: 60 }, {}]) assert.strictEqual(sh.modeText(s), S.modeText(Object.assign({ width: 0, height: 0, hz: 0 }, s)));
  assert.match(read('src/renderer/index.html'), /<script src="\.\.\/shared\/screens\.js"><\/script>/);
});

test('console : carte « Écran » du menu du bas seulement avec 2 écrans ou plus ; sélecteur, confirmation de 10 s, secours Wayland', () => {
  const con = read('src/renderer/console.js');
  assert.match(con, /\]\.concat\(scr\.length >= 2 \? \[screenTool\] : \[\], \[/);
  assert.match(con, /'Changer d\\'écran'/);
  assert.match(con, /call\('moveToScreen', s\.id\)/);
  assert.match(con, /title: 'Garder cet écran \?'/);
  assert.match(con, /Retour automatique à l\\'écran d\\'avant dans /);
  assert.match(con, /if \(C\.screens && C\.screens\.wayland\) \{ screenByHand\(\); return; \}/);
  assert.match(con, /label: 'Passer en mode bureau'/);
  assert.match(con, /onClose: \(\) => \{ if \(!answered\) back\(\); \}/, 'fenêtre fermée sans réponse = retour à l\'écran d\'avant');
  for (const w of ['Ici', 'Principal', 'Intégré']) assert.ok(con.includes("'" + w + "'"), w);
  assert.ok(!/sc-/.test(read('src/renderer/console.css')), 'console.css reste inchangé');
});

test('main.js : IPC listScreens / moveToScreen (quitter le plein écran → poser sur l\'écran visé → plein écran), écran mémorisé à l\'ouverture de la console', () => {
  const m = read('src/main.js');
  assert.match(m, /on\('listScreens'/);
  assert.match(m, /on\('moveToScreen'/);
  const i = m.indexOf("on('moveToScreen'");
  const body = m.slice(i, m.indexOf("on('quitApp'", i));
  assert.ok(body.indexOf('setFullScreen(false)') < body.indexOf('placeWindow(win, screensCore.targetRect') && body.indexOf('placeWindow(win, screensCore.targetRect') < body.indexOf('setFullScreen(true)'));
  assert.match(body, /consoleScreen: screensCore\.signature\(target\)/);
  assert.match(body, /unsupported: true/);
  assert.match(m, /screensCore\.match\(saved, screen\.getAllDisplays\(\)\)/);
  assert.match(m, /l\\'écran mémorisé n\\'est plus branché, ouverture sur l\\'écran habituel/);
  assert.match(read('src/preload.js'), /'listScreens', 'moveToScreen'/);
});

test('réglage « consoleScreen » : null par défaut, seule la bonne forme est gardée', async () => {
  const os = require('os');
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const lib = require('../src/core/library');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-scr-'));
  const svc = new Service({ libraryFile: new JsonFile(path.join(dir, 'l.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 's.json'), () => ({})), platform: 'win32', log: () => {}, emit: () => {} });
  await svc.init();
  assert.strictEqual(svc.settings.consoleScreen, null);
  await svc.saveSettings({ consoleScreen: { label: 'TV', width: 3840, height: 2160, x: 1920, y: 0 } });
  assert.deepStrictEqual(svc.settings.consoleScreen, { label: 'TV', width: 3840, height: 2160, x: 1920, y: 0 });
  await svc.saveSettings({ consoleScreen: { width: 'x' } });
  assert.strictEqual(svc.settings.consoleScreen, null);
});
