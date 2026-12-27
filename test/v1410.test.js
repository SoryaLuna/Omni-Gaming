'use strict';
// 1.4.10 : à la manette, la fenêtre « Réglages » d'une plateforme Multimédia se parcourt en entier et le menu « Ouvrir avec » se change sans liste à l'écran.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { EventEmitter } = require('events');
const { createMediaService } = require('../src/core/mediaservice');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const js = read('src/renderer/console.js');

test('1.4.10 : A passe au choix suivant d\'un menu, saute les choix grisés et revient au premier', () => {
  const src = js.match(/function nextChoice\(el\) \{[\s\S]*?\n {2}\}/)[0];
  const nextChoice = new Function('Event', src + '; return nextChoice;')(class { constructor(type) { this.type = type; } });
  const seen = [];
  const el = { options: [{ disabled: false }, { disabled: true }, { disabled: false }], selectedIndex: 0, dispatchEvent: e => seen.push(e.type) };
  nextChoice(el);
  assert.strictEqual(el.selectedIndex, 2);
  nextChoice(el);
  assert.strictEqual(el.selectedIndex, 0);
  assert.deepStrictEqual(seen, ['input', 'change', 'input', 'change']);
  const alone = { options: [{ disabled: false }], selectedIndex: 0, dispatchEvent: () => assert.fail('rien à changer') };
  nextChoice(alone);
});

test('1.4.10 : les fenêtres de Multimédia se parcourent rangée par rangée, et la liste native ne s\'ouvre pas à la manette', () => {
  assert.match(js, /querySelector\('\.c-filters, \.media-form'\)\) \{ rowNav\(/);
  assert.match(js, /if \(C\.device === 'pad'\) nextChoice\(e\); else \{ try \{ e\.showPicker\(\); \}/);
  assert.match(read('src/renderer/media.js'), /media-form/);
});

const media = require('../src/core/media');
const prime = (config, platform) => media.siteList(config, true, platform).find(s => s.id === 'prime');

test('1.4.10 : sous Linux, Prime Video s\'ouvre sans la manette ; sous Windows, rien ne change', () => {
  const none = media.normalize({});
  assert.strictEqual(prime(none, 'linux').pilot, false);
  assert.strictEqual(prime(none, 'linux').refused, true);
  assert.strictEqual(prime(none, 'win32').pilot, true);
  assert.strictEqual(prime(none, 'win32').refused, false);
  // Les autres plateformes ne bougent pas.
  assert.ok(media.siteList(none, true, 'linux').filter(s => s.id !== 'prime').every(s => s.pilot && !s.refused));
});

test('1.4.10 : « Utiliser la manette » rallumé pour Prime Video est gardé, éteint aussi', () => {
  const on = media.normalize({ per: { prime: { pilot: true }, netflix: { pilot: true } } });
  assert.deepStrictEqual(on.per, { prime: { pilot: true } });
  assert.strictEqual(prime(on, 'linux').pilot, true);
  const off = media.normalize({ per: { prime: { pilot: false } } });
  assert.strictEqual(prime(off, 'linux').pilot, false);
  assert.strictEqual(prime(off, 'win32').pilot, false);
});

test('1.4.10 : sous Linux, Prime Video est lancé sans aucun lien de pilotage, et la manette revient quand on rallume', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v1410-'));
  const spawned = [], data = {};
  const fakePilot = o => ({ start: async () => { o.launch(['--x'], true); return { mode: 'pipe' }; }, close: async () => {} });
  const svc = createMediaService({
    platform: 'linux', userData: dir, home: dir, env: {}, binDirs: ['/usr/bin'], exists: async f => f === '/usr/bin/google-chrome',
    exec: async () => ({ code: 0, stdout: '' }), store: { load: async () => data, save: async v => { Object.assign(data, v); } },
    keys: { send: async () => true, now: async () => null }, installer: {},
    spawn: (file, args) => { const c = new EventEmitter(); c.kill = () => c.emit('exit'); c.pid = 42; spawned.push({ args, c }); return c; },
    createPilot: fakePilot, createBidiPilot: fakePilot, log: () => {}, emit: () => {}
  });
  const plain = await svc.open('prime');
  assert.ok(plain.ok && !plain.piloted && plain.noPad, JSON.stringify(plain));
  assert.ok(!spawned[0].args.some(a => /remote-debugging|^--x$/.test(a)));
  spawned[0].c.emit('exit');
  await svc.setSite('prime', { pilot: true });
  const piloted = await svc.open('prime');
  assert.ok(piloted.ok && piloted.piloted, JSON.stringify(piloted));
  await svc.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- la manette en souris sous Linux ----------
const { createLinuxMouse, KEYS, SCRIPT } = require('../src/core/linuxmouse');
const winmouse = require('../src/core/winmouse');
const { execFileSync, spawnSync } = require('child_process');

test('1.4.10 : sous Linux, mêmes ordres que sous Windows, avec les codes de touches de Linux', () => {
  assert.deepStrictEqual(winmouse.lines({ m: [12.6, -5000], w: -240, down: true }, KEYS), ['M 13 -300', 'W -240', 'D']);
  assert.deepStrictEqual(winmouse.lines({ down: false, k: 'back', home: true, close: true }, KEYS), ['U', 'K 56+105', 'H', 'C']);
  for (const k of Object.keys(winmouse.KEYS)) assert.match(KEYS[k], /^\d+(\+\d+)?$/, k);
  assert.ok(/^[\x00-\x7F]*$/.test(SCRIPT));
});

const python = spawnSync('python3', ['-c', 'print(1)']).status === 0;
test('1.4.10 : le script crée une souris et un clavier virtuels, et envoie les bons événements', { skip: process.platform !== 'linux' || process.arch !== 'x64' || !python }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-souris-'));
  const file = path.join(dir, 'omni-souris.py'), device = path.join(dir, 'uinput');
  fs.writeFileSync(file, SCRIPT);
  fs.writeFileSync(device, '');
  // Faux « uinput » : les réglages du périphérique et les événements sont notés au lieu d'aller au noyau.
  const fake = 'import fcntl, os, runpy, sys\n' +
    'fcntl.ioctl = lambda fd, req, arg=0: sys.stderr.write("I %d %x\\n" % (fd, req))\n' +
    'os.write = lambda fd, data: sys.stderr.write("E %d %s\\n" % (fd, data.hex()))\n' +
    'sys.argv = sys.argv[1:]\n' +
    'runpy.run_path(sys.argv[0], run_name="__main__")\n';
  const r = spawnSync('python3', ['-I', '-c', fake, file, device], { input: 'M 5 -3\nW -240\nD\nU\nK 56+105\nH\nC\nX 1\nM a b\n\nD\n', encoding: 'utf8', timeout: 20000 });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.stdout.trim().split('\n'), ['ready', 'home', 'close']);
  const rows = r.stderr.trim().split('\n').map(l => l.split(' '));
  const mouse = rows.find(x => x[0] === 'E')[1];
  const events = rows.filter(x => x[0] === 'E').map(x => {
    const b = Buffer.from(x[2], 'hex'), out = [x[1] === mouse ? 'souris' : 'clavier'];
    for (let i = 0; i + 24 < b.length; i += 24) out.push([b.readUInt16LE(i + 16), b.readUInt16LE(i + 18), b.readInt32LE(i + 20)].join(','));
    assert.strictEqual(b.readUInt16LE(b.length - 8), 0);   // chaque envoi se termine par « SYN »
    return out.join(' ');
  });
  assert.deepStrictEqual(events, [
    'souris 2,0,5 2,1,-3', 'souris 2,11,-240 2,8,-2', 'souris 1,272,1', 'souris 1,272,0',
    'clavier 1,56,1', 'clavier 1,105,1', 'clavier 1,105,0', 'clavier 1,56,0',
    'souris 1,272,1', 'souris 1,272,0'   // le bouton encore enfoncé à la fin est relâché
  ]);
  assert.strictEqual(rows.filter(x => x[0] === 'I' && x[2] === '5501').length, 2);   // deux périphériques créés…
  assert.strictEqual(rows.filter(x => x[0] === 'I' && x[2] === '5502').length, 2);   // … puis retirés
  // Sans le droit d'écrire dans uinput (ou sans uinput) : il le dit et s'arrête.
  assert.throws(() => execFileSync('python3', ['-I', file, path.join(dir, 'absent', 'uinput')], { input: '', stdio: ['pipe', 'pipe', 'ignore'] }), e => /^fail ENOENT/.test(String(e.stdout)));
  fs.rmSync(dir, { recursive: true, force: true });
});

function fakeChild(spawned) {
  return (file, args) => {
    const c = new EventEmitter();
    c.sent = '';
    c.stdin = { write: t => { c.sent += t; }, end: () => { c.ended = true; }, on: () => {} };
    c.stdout = new EventEmitter();
    spawned.push({ file, args, c });
    return c;
  };
}

test('1.4.10 : l\'assistant Linux démarre avec Python, transmet « Select » et dit quand le système refuse', async () => {
  const spawned = [], written = {}, asked = [], journal = [];
  const mouse = createLinuxMouse({ spawn: fakeChild(spawned), fs: { writeFile: async (f, t) => { written[f] = t; }, access: async () => {} }, dir: '/d', python: { ensure: async () => ({ path: '/usr/bin/python3' }) }, env: { PYTHONPATH: '/x', HOME: '/h' }, log: m => journal.push(m) });
  assert.strictEqual(await mouse.available(), true);
  assert.strictEqual(await mouse.start(42, a => asked.push(a)), true);
  const { file, args, c } = spawned[0];
  assert.strictEqual(file, '/usr/bin/python3');
  assert.deepStrictEqual(args, ['-I', '-u', mouse.file, '/dev/uinput', 'us', '']);   // 1.4.12 : la disposition du clavier, pour le clavier à l'écran
  assert.strictEqual(written[mouse.file], SCRIPT);
  mouse.send({ m: [1, 2], k: 'enter' });
  assert.strictEqual(c.sent, 'M 1 2\nK 28\n');
  c.stdout.emit('data', 'ready\nho');
  c.stdout.emit('data', 'me\nclose\nfail EACCES\n');
  assert.deepStrictEqual(asked, ['home', 'close', 'fail']);
  assert.strictEqual(mouse.focus(), false);
  mouse.stop();
  assert.ok(c.ended);
  c.stdout.emit('data', 'home\n');   // arrêté : plus rien n'est demandé
  assert.strictEqual(asked.length, 3);
});

test('1.4.10 : la manette sert de souris dans la fenêtre ordinaire de Prime Video ; un refus ne ferme pas la fenêtre', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v1410b-'));
  const spawned = [], events = [], started = [];
  let answer = null;
  const mouse = { start: (pid, ask) => { started.push(pid); answer = ask; return Promise.resolve(true); }, send: () => {}, stop: () => {}, focus: () => false, available: async () => true };
  const base = { platform: 'linux', userData: dir, home: dir, env: {}, binDirs: ['/usr/bin'], exists: async f => f === '/usr/bin/google-chrome', exec: async () => ({ code: 0, stdout: '' }),
    store: { load: async () => ({}), save: async () => {} }, keys: { send: async () => true, now: async () => null }, installer: {},
    spawn: () => { const c = new EventEmitter(); c.pid = 42; c.killed = false; c.kill = () => { c.killed = true; c.emit('exit'); }; spawned.push(c); return c; }, log: () => {}, emit: e => events.push(e) };
  const svc = createMediaService(Object.assign({ mouse }, base));
  assert.strictEqual((await svc.state()).padMouse, true);
  const r = await svc.open('prime');
  assert.ok(r.ok && !r.piloted, JSON.stringify(r));
  assert.deepStrictEqual(started, [42]);
  answer('fail');
  assert.ok(events.some(e => e.type === 'nomouse'));
  assert.strictEqual(spawned[0].killed, false);
  answer('close');
  await new Promise(done => setImmediate(done));
  assert.strictEqual(spawned[0].killed, true);
  assert.strictEqual((await createMediaService(base).state()).padMouse, false);
  fs.rmSync(dir, { recursive: true, force: true });
});
