'use strict';
// 1.3.8 : écran « Ranger » et choix de l'accueil, vérification Cloudflare, pavé tactile dans les pages, vidéo qui n'avance plus,
// Omni mis devant sous Windows. La navigation aux flèches a été rejouée dans un vrai Chrome (page à bandeau fixe).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const media = require('../src/core/media');
const mediaPad = require('../src/core/mediapad');
const { createMediaService } = require('../src/core/mediaservice');
const { createMediaFront } = require('../src/core/mediafront');
const winfront = require('../src/core/winfront');

const wait = ms => new Promise(r => setTimeout(r, ms));

function service() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-138-'));
  const events = [], spawned = [], pilots = [], logs = [];
  const answer = { media: null };
  const fake = o => {
    const p = {
      opts: o, fed: [], closed: false, start: async () => { o.launch(['--x'], true); return { mode: 'pipe' }; },
      close: async () => { p.closed = true; }, media: async () => answer.media, control: async () => true, pad: s => p.fed.push(s)
    };
    pilots.push(p);
    return p;
  };
  const store = { data: {}, load: async () => store.data, save: async () => {} };
  const svc = createMediaService({
    platform: 'linux', userData: dir, home: dir, env: {}, binDirs: ['/usr/bin'], exists: async f => f === '/usr/bin/google-chrome',
    exec: async () => ({ code: 0, stdout: '' }), store, keys: { send: async () => true, now: async () => null }, installer: {},
    spawn: (file, args) => { const c = new EventEmitter(); c.kill = () => c.emit('exit'); c.pid = 42; spawned.push({ file, args, c }); return c; },
    createPilot: fake, createBidiPilot: fake, log: m => logs.push(m), emit: e => events.push(e), watchEvery: 8
  });
  return { svc, events, spawned, pilots, answer, logs, store };
}

test('ranger : l\'ordre choisi remplace « favoris d\'abord », et chaque plateforme peut quitter l\'accueil', async () => {
  const s = service();
  let st = await s.svc.state();
  const ids = st.sites.map(x => x.id);
  assert.ok(st.sites.every(x => x.home === true));
  assert.strictEqual(st.ranked, false);
  const order = ids.slice().reverse();
  st = await s.svc.save({ order: order.concat('inconnue', order[0]) });
  assert.deepStrictEqual(st.sites.map(x => x.id), order);
  assert.strictEqual(st.ranked, true);
  st = await s.svc.setSite(order[2], { home: false });
  assert.strictEqual(st.sites.find(x => x.id === order[2]).home, false);
  assert.deepStrictEqual(st.sites.map(x => x.id), order, 'quitter l\'accueil ne change pas la place');
  st = await s.svc.setSite(order[3], { fav: true });
  assert.strictEqual(st.sites[0].id, order[3], 'un nouveau favori passe en tête');
  st = await s.svc.addSite('Maison', 'https://exemple.test/');
  assert.strictEqual(st.sites[st.sites.length - 1].name, 'Maison');
  st = await s.svc.setSite(order[2], { home: true });
  assert.strictEqual(st.sites.find(x => x.id === order[2]).home, true);
  assert.deepStrictEqual(media.normalize({ order: 'x', nohome: [1] }).order, []);
});

test('Cloudflare : la page pilotée est fermée et rouverte dans une fenêtre ordinaire, sans code à usage unique ni trace de l\'adresse', async () => {
  const s = service();
  assert.ok((await s.svc.open('spotify')).ok);
  const p = s.pilots[0];
  await p.opts.onEvent('check', 'https://open.spotify.com/?__cf_chl_tk=SECRET&a=1');
  await wait(20);
  assert.ok(p.closed);
  const plain = s.spawned[s.spawned.length - 1];
  const line = plain.args.join(' ');
  assert.ok(line.includes('open.spotify.com/?a=1') && !line.includes('SECRET'));
  // 1.3.13 (demandé) : en plein écran, pour pouvoir y rester.
  assert.ok(!line.includes('remote-debugging') && line.includes('--start-fullscreen'), 'un navigateur ordinaire, sans lien avec Omni');
  const ev = s.events.find(e => e.type === 'check');
  assert.deepStrictEqual(ev, { type: 'check', site: 'spotify', name: 'Spotify' });
  assert.ok(!s.logs.join(' ').includes('SECRET') && !s.logs.join(' ').includes('spotify.com'));
  assert.strictEqual((await s.svc.open('spotify')).resumed, true, 'la fenêtre ordinaire est encore ouverte : on y retourne (1.4.0)');
  plain.c.emit('exit');   // la personne la ferme
  // 1.3.13 : le site est retenu ; il s'ouvre ensuite directement en fenêtre ordinaire, sans nouveau pilotage.
  const before = s.pilots.length;
  const r = await s.svc.open('spotify');
  assert.ok(r.ok && !r.piloted && r.check);
  assert.strictEqual(s.pilots.length, before);
  assert.ok(s.spawned[s.spawned.length - 1].args.join(' ').includes('--start-fullscreen'));
  await s.svc.close();
});

test('Cloudflare : la page reconnaît la vérification, pas le petit script présent sur les pages normales', () => {
  const src = mediaPad.source({ lang: 'fr' });
  assert.ok(src.includes('challenge-platform/"][src*="/orchestrate/"]') && src.includes('cf-turnstile-response'));
  assert.ok(!src.includes('/scripts/jsd/'));
  assert.ok(!/webdriver/i.test(src), 'Omni ne maquille pas le navigateur');
});

test('pavé tactile : seuls deux nombres raisonnables arrivent à la page', async () => {
  const s = service();
  assert.ok((await s.svc.open('spotify')).ok);
  await s.svc.pad({ touch: [12.5, -9999] });
  await s.svc.pad({ touch: ['x', 3] });
  assert.deepStrictEqual(s.pilots[0].fed, [{ touch: [12.5, -800] }, { touch: [0, 3] }]);
  await s.svc.close();
  const T = require('../src/shared/touchpad');
  assert.strictEqual(typeof T.watchTouch, 'function');
});

test('vidéo qui n\'avance plus : notée au journal avec des nombres, sans titre ni adresse, trois fois au plus', async () => {
  const s = service();
  assert.ok((await s.svc.open('youtube').then(r => (r.ok ? r : s.svc.open('spotify')))).ok);
  const video = at => ({ playing: true, title: 'Titre privé', artist: '', next: false, prev: false, at, held: false, rs: 2, ns: 2, err: 0 });
  for (let round = 0; round < 5; round++) {
    s.answer.media = video(10 + round); await wait(30);
    s.answer.media = video(46 + round); await wait(70);
  }
  const lines = s.logs.filter(l => l.includes('n\'avance plus'));
  assert.strictEqual(lines.length, 3);
  assert.ok(lines[0].includes(' 46 s') && lines[0].includes('données : 2') && !lines.join(' ').includes('Titre privé'));
  await s.svc.close();
});

test('premier plan : Windows appelle l\'assistant au retour d\'Omni, jamais quand on retourne à la page, et pas sous Linux', async () => {
  const run = async (platform, type) => {
    let called = 0;
    const w = { isDestroyed: () => false, isMinimized: () => false, isFocused: () => true, isFullScreen: () => false, isMaximized: () => false,
      restore() {}, show() {}, moveTop() {}, blur() {}, minimize() {}, hide() {}, setFullScreen() {}, maximize() {} };
    const front = createMediaFront({ platform, getWin: () => w, focus: () => {}, winFront: () => { called++; }, later: fn => fn() });
    await front.on(type);
    return called;
  };
  assert.strictEqual(await run('win32', 'home'), 1);
  assert.strictEqual(await run('win32', 'closed'), 1);
  assert.strictEqual(await run('win32', 'timer'), 1);
  assert.strictEqual(await run('win32', 'show'), 0);
  assert.strictEqual(await run('linux', 'home'), 0);
});

test('assistant Windows : script en ASCII, une ligne par demande, réponse lue, numéro de fenêtre seulement', async () => {
  assert.ok(/^[\x00-\x7f]*$/.test(winfront.SCRIPT) && winfront.SCRIPT.includes('\r\n'));
  const buf = Buffer.alloc(8); buf.writeBigUInt64LE(987654n);
  assert.strictEqual(winfront.handleText(buf), '987654');
  assert.strictEqual(winfront.handleText(null), '');
  const written = [], files = [], logs = [], after = [];
  let child = null, args = null;
  const front = winfront.createWinFront({
    dir: '/tmp/x', exe: 'powershell.exe', fs: { writeFile: async (f, t) => files.push([f, t]) }, handle: () => buf, log: m => logs.push(m), after: ok => after.push(ok), later: () => 0,
    spawn: (file, a) => { args = a; child = new EventEmitter(); child.stdin = { write: t => written.push(t), end: () => written.push('fin'), on() {} }; child.stdout = new EventEmitter(); return child; }
  });
  await front.warm();
  assert.ok(await front.front());
  assert.ok(await front.front());
  assert.strictEqual(files.length, 1);
  assert.deepStrictEqual(written, ['987654\n', '987654\n']);
  assert.ok(args.includes('-File') && !args.join(' ').includes('EncodedCommand'));
  child.stdout.emit('data', 'ok\r\nko\r\nautre chose\r\n');
  assert.deepStrictEqual(after, [true, false]);
  assert.strictEqual(logs.length, 2);
  front.stop();
  assert.strictEqual(written[written.length - 1], 'fin');
});

test('glisser-déposer : le blocage général d\'Omni laisse passer les vignettes à ranger, et elles seules', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  const line = src.split(/\r?\n/).find(l => l.includes("addEventListener('dragstart'"));
  let handler = null;
  new Function('window', line)({ addEventListener: (type, fn) => { if (type === 'dragstart') handler = fn; } });
  const blocked = target => { let stop = false; handler({ target, preventDefault: () => { stop = true; } }); return stop; };
  assert.strictEqual(blocked({ matches: sel => sel === '.media-tile[draggable="true"]' }), false);
  assert.strictEqual(blocked({ matches: () => false }), true);
  assert.strictEqual(blocked({ nodeType: 3 }), true);
});
