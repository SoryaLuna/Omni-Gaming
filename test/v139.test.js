'use strict';
// 1.3.9 : la manette dans une fenêtre ordinaire sous Windows (souris), pavé tactile sans à-coups, fenêtres publicitaires fermées sur les
// sites ajoutés, et suivi de la sélection aux flèches dans le journal. Les flèches ont été rejouées dans un vrai Chrome (page à lignes
// qui arrivent au fur et à mesure). La souris Windows n'a pas pu être essayée ici : seul ce qui l'entoure est vérifié.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const winmouse = require('../src/core/winmouse');
const padmouse = require('../src/shared/padmouse');
const pilot = require('../src/core/mediapilot');
const { createMediaService } = require('../src/core/mediaservice');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-139-'));
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));

test('souris Windows : script en ASCII et CRLF, seuls les ordres prévus passent', () => {
  assert.ok(/^[\x00-\x7F]*$/.test(winmouse.SCRIPT));
  assert.ok(winmouse.SCRIPT.split('\r\n').length > 20);
  assert.ok(!winmouse.SCRIPT.replace(/\r\n/g, '').includes('\n'));
  for (const need of ['GetForegroundWindow', 'GetWindowThreadProcessId', 'mouse_event', 'ParentProcessId']) assert.ok(winmouse.SCRIPT.includes(need), need);
  assert.deepStrictEqual(winmouse.lines({ m: [12.6, -5000], w: -240, down: true }), ['M 13 -300', 'W -240', 'D']);
  assert.deepStrictEqual(winmouse.lines({ down: false, k: 'back', home: true, close: true }), ['U', 'K 166', 'H', 'C']);
  assert.deepStrictEqual(winmouse.lines({ k: 'F4' }), []);
  assert.deepStrictEqual(winmouse.lines({ k: '__proto__', m: ['a', 'b'], down: 'oui' }), []);
  assert.deepStrictEqual(winmouse.lines('rm -rf'), []);
  assert.deepStrictEqual(winmouse.lines({ m: ['1\nT 4', 1] }), ['M 0 1']);
});

test('souris Windows : l\'assistant reçoit le numéro du navigateur, et répond « home » ou « close »', async () => {
  const written = [], asks = [], logs = [];
  let child = null, files = 0;
  const m = winmouse.createWinMouse({
    dir: tmp(), exe: 'powershell.exe', fs: { writeFile: async () => { files++; } }, log: l => logs.push(l),
    spawn: () => {
      child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stdin = { write: t => written.push(t), end: () => written.push('fin') };
      return child;
    }
  });
  m.send({ down: true });
  assert.deepStrictEqual(written, [], 'rien tant qu\'aucune fenêtre n\'est ouverte');
  assert.ok(await m.start(4321, a => asks.push(a)));
  m.send({ m: [1, 2] });
  assert.ok(m.focus());
  child.stdout.emit('data', 'ho');
  child.stdout.emit('data', 'me\r\nclose\r\nautre\r\nready\r\nactive\r\n');
  assert.deepStrictEqual(asks, ['home', 'close']);
  assert.deepStrictEqual(logs, ['Manette : souris prête.', 'Manette : souris active dans la fenêtre ouverte.']);
  assert.deepStrictEqual(written, ['T 4321\n', 'M 1 2\n', 'F\n']);
  m.stop();
  m.send({ down: true });
  assert.strictEqual(written[written.length - 1], 'fin');
  assert.strictEqual(files, 1);
  assert.strictEqual(await m.start(0), false);
});

test('manette → souris : boutons déjà enfoncés ignorés, clic, retour, flèches répétées, Select et Select + Start', () => {
  const pad = (on, a) => { const b = []; for (const i of on) b[i] = true; return { b, a: a || [0, 0, 0, 0] }; };
  const p = padmouse.create();
  let t = 0;
  const go = (on, a, active) => p.step(pad(on, a), (t += 16), active !== false);
  assert.strictEqual(go([0]), null);                       // A enfoncé à l'ouverture : il ne clique pas
  assert.strictEqual(go([0]), null);
  go([]);
  assert.deepStrictEqual(go([0]), { down: true });
  assert.strictEqual(go([0]), null);
  assert.deepStrictEqual(go([]), { down: false });
  assert.deepStrictEqual(go([1]), { k: 'back' });
  go([]);
  const moved = go([], [1, 0, 0, 0]);
  assert.ok(moved.m[0] > 10 && moved.m[1] === 0);
  assert.strictEqual(go([], [0.1, 0.05, 0, 0]), null);     // stick au repos
  const wheel = [];
  for (let i = 0; i < 10; i++) { const c = go([], [0, 0, 0, 1]); if (c && c.w) wheel.push(c.w); }
  assert.ok(wheel.length && wheel.every(w => w < 0), 'stick droit vers le bas : la page descend');
  go([]);
  const keys = [];
  for (let i = 0; i < 40; i++) { const c = go([13]); if (c && c.k) keys.push(c.k); }
  assert.ok(keys.length >= 3 && keys.every(k => k === 'down'));
  go([]);
  go([0]);
  assert.deepStrictEqual(go([0], null, false), { down: false }, 'Omni repasse devant : le clic est relâché');
  assert.strictEqual(go([0]), null);
  go([]);
  let home = 0, close = 0;
  for (let i = 0; i < 80; i++) { const c = go([8]); if (c && c.home) home++; if (c && c.close) close++; }
  assert.deepStrictEqual([home, close], [1, 0]);
  go([]);
  home = 0;
  for (let i = 0; i < 80; i++) { const c = go([8, 9]); if (c && c.home) home++; if (c && c.close) close++; }
  assert.deepStrictEqual([home, close], [0, 1]);
});

function service(extra) {
  const events = [], spawned = [], pilots = [], calls = [], mouse = [];
  const fake = o => { const p = { opts: o, start: async () => { o.launch(['--x'], true); return { mode: 'pipe' }; }, close: async () => {} }; pilots.push(p); return p; };
  const store = { data: {}, load: async () => store.data, save: async () => {} };
  const dir = tmp();
  const helper = { ask: null, start: (pid, ask) => { mouse.push(['start', pid]); helper.ask = ask; }, send: c => mouse.push(['send', c]), focus: () => { mouse.push(['focus']); return true; }, stop: () => mouse.push(['stop']) };
  const svc = createMediaService(Object.assign({
    platform: 'win32', userData: dir, home: dir, env: { ProgramFiles: 'C:\\PF' }, exists: async f => /chrome\.exe$/.test(f),
    fs: { promises: { mkdir: async () => {}, writeFile: async () => {}, rm: async () => {}, unlink: async () => {}, readFile: async () => { throw new Error('absent'); } } },
    exec: async (file, args) => { calls.push([file].concat(args)); return { code: 0, stdout: '' }; }, powershell: 'powershell.exe',
    store, keys: { send: async () => true, now: async () => null }, installer: {}, mouse: helper,
    spawn: (file, args) => { const c = new EventEmitter(); c.kill = () => c.emit('exit'); c.pid = 42; spawned.push({ file, args, c }); return c; },
    createPilot: fake, createBidiPilot: fake, log: () => {}, emit: e => events.push(e)
  }, extra || {}));
  return { svc, events, spawned, pilots, calls, mouse };
}

test('service : la manette suit la fenêtre ordinaire (Windows), et s\'arrête avec elle', async () => {
  const s = service();
  await s.svc.save({ browser: 'chrome', setup: true });
  assert.ok((await s.svc.open('netflix', { login: true })).ok);
  assert.deepStrictEqual(s.mouse[0], ['start', 42]);
  assert.ok(s.events.some(e => e.type === 'plain' && e.on));
  s.svc.mouse({ m: [1, 1] });
  assert.deepStrictEqual(s.mouse[1], ['send', { m: [1, 1] }]);
  s.mouse.length = 0;
  const helper = s.events.length;
  const again = await s.svc.open('netflix');
  assert.ok(again.ok && again.resumed, JSON.stringify(again));
  assert.deepStrictEqual(s.mouse, [['focus']]);
  assert.deepStrictEqual(s.events.slice(helper).map(e => e.type), ['show']);
  assert.strictEqual(s.spawned.length, 1, 'pas de deuxième fenêtre');
  const other = await s.svc.open('spotify');
  assert.ok(!other.ok && /encore ouverte/.test(other.message));
  s.spawned[0].c.emit('exit');
  assert.ok(s.mouse.some(m => m[0] === 'stop'));
  assert.ok(s.events.some(e => e.type === 'plain' && !e.on));
  s.mouse.length = 0;
  s.svc.mouse({ down: true });
  assert.deepStrictEqual(s.mouse, [], 'plus de fenêtre : plus d\'ordre');
});

test('service : Select maintenu ramène Omni, Select + Start ferme la fenêtre ordinaire', async () => {
  let ask = null;
  const calls = [];
  const s = service({ mouse: { start: (pid, a) => { ask = a; }, send() {}, focus: () => true, stop() {} }, exec: async (file, args) => { calls.push([file].concat(args)); return { code: 0, stdout: '' }; } });
  await s.svc.save({ browser: 'chrome', setup: true });
  assert.ok((await s.svc.open('netflix', { login: true })).ok);
  ask('home');
  const home = s.events.find(e => e.type === 'home');
  assert.ok(home && home.plain && home.name === 'Netflix', JSON.stringify(home));
  ask('close');
  await wait(20);
  assert.ok(calls.some(c => c[0] === 'taskkill.exe' && c.includes('42') && !c.includes('/F')));
});

test('fenêtres publicitaires : fermées sur un site ajouté seulement, jamais les pages de connexion ou de paiement', async () => {
  const s = service();
  await s.svc.save({ browser: 'chrome', setup: true });
  const st = await s.svc.addSite('Maison', 'https://exemple.test/');
  assert.ok((await s.svc.open('netflix')).ok);
  assert.strictEqual(s.pilots[0].opts.popups, '');
  await s.svc.close();
  assert.ok((await s.svc.open(st.sites[st.sites.length - 1].id)).ok);
  assert.strictEqual(s.pilots[1].opts.popups, 'block');
  assert.strictEqual(s.pilots[1].opts.home, 'https://exemple.test/');
  const allowed = ['exemple.test'];
  assert.ok(pilot.unwantedPopup('https://www.opera.com/fr/computer/thanks?x=1', allowed));
  assert.ok(pilot.unwantedPopup('chrome-extension://ddkjiahejlhfcafbddmgiahcphecmpfh/strictblock.html#https://pub.test/', allowed));
  assert.ok(!pilot.unwantedPopup('https://video.exemple.test/lecteur', allowed));
  assert.ok(!pilot.unwantedPopup('https://accounts.google.com/o/oauth2/auth', allowed));
  assert.ok(!pilot.unwantedPopup('about:blank', allowed));
  assert.strictEqual(pilot.siteOf('https://a.b.exemple.co.uk/x'), 'exemple.co.uk');
});

test('journal des flèches : des noms d\'éléments et des positions, jamais de texte ni d\'adresse', () => {
  const ok = pilot.checkCommand(JSON.stringify({ t: 'nav', d: 'down', how: 'near', a: 'a.slider-item 10,20 200x100', b: 'button.more 10,140 80x40', y: 120, v: '1920x1080' }));
  assert.ok(ok && ok.t === 'nav', JSON.stringify(ok));
  assert.strictEqual(pilot.checkCommand(JSON.stringify({ t: 'nav', d: 'down', how: 'near', a: 'https://x.test/?token=1', b: 'x', y: 0, v: '1x1' })), null);
});

test('interface : le pavé tactile part sans minuterie, et la manette de la fenêtre ordinaire est branchée de bout en bout', () => {
  const ui = src('renderer/media.js');
  const relay = ui.slice(ui.indexOf('function relayTouch'), ui.indexOf('OmniTouchpad.watchTouch(relayTouch)'));
  assert.ok(relay.includes('mediaPad') && relay.includes('mediaMouse') && !relay.includes('setTimeout'));
  assert.ok(ui.includes('OmniPadMouse') && ui.includes("ev.type === 'plain'"));
  assert.ok(src('renderer/index.html').includes('../shared/padmouse.js'));
  assert.ok(src('preload.js').includes("'mediaMouse'"));
  const main = src('main.js');
  for (const n of ['createWinMouse', 'mediaMouse', 'setBackgroundThrottling']) assert.ok(main.includes(n), n);
});
