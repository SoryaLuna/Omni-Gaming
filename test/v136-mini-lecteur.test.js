'use strict';
// 1.3.6 (demandé) : le mini lecteur global. La sonde placée dans la page, et le suivi côté Omni.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const probe = require('../src/core/mediaprobe');
const { createMediaService } = require('../src/core/mediaservice');

const wait = ms => new Promise(r => setTimeout(r, ms));
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

// Une fausse page : juste ce que la sonde touche.
function page() {
  const elements = [];
  function Media(o) { Object.assign(this, { muted: false, volume: 1, ended: false, readyState: 4, duration: 200, currentTime: 0, paused: true }, o || {}); }
  Media.prototype.play = function () { this.paused = false; return Promise.resolve(); };
  Media.prototype.pause = function () { this.paused = true; };
  const session = { playbackState: 'none', metadata: null, handlers: {}, setActionHandler(a, h) { this.handlers[a] = h; } };
  const window = { HTMLMediaElement: Media };
  window.top = window;
  const context = vm.createContext({ window, navigator: { mediaSession: session }, document: { title: 'Titre privé — moi@exemple.fr', querySelectorAll: () => elements }, Set, Array, Object, String, JSON, Promise });
  vm.runInContext(probe.source(), context);
  const read = () => probe.parse(window.__omniMedia.read());
  const act = a => window.__omniMedia.act(a);
  return { Media, session, elements, read, act, window };
}

// 1.3.8 : la sonde dit aussi où en est la vidéo (at, held, rs, ns, err : des nombres seulement), pour le journal.
const where = { at: 0, held: false, rs: 4, ns: 0, err: 0 };
test('sonde : rien tant que rien ne joue, et jamais pour une vidéo muette ou un petit bruit', () => {
  const p = page();
  assert.strictEqual(p.read(), null);
  p.elements.push(new p.Media({ paused: false, muted: true }), new p.Media({ paused: false, duration: 3 }), new p.Media({ paused: false, volume: 0 }));
  assert.strictEqual(p.read(), null);
  p.elements.push(new p.Media({ paused: false }));
  assert.deepStrictEqual(p.read(), { playing: true, title: '', artist: '', next: false, prev: false, ...where });   // jamais le titre de l'onglet
});

test('sonde : son joué hors de la page, titre et artiste déclarés par le site, adresses effacées', () => {
  const p = page();
  const audio = new p.Media();
  audio.play();
  p.session.metadata = { title: 'Morceau 1 moi@exemple.fr', artist: 'Artiste' };
  assert.deepStrictEqual(p.read(), { playing: true, title: 'Morceau 1', artist: 'Artiste', next: false, prev: false, ...where });
  assert.strictEqual(p.act('playpause'), 'ok');
  assert.strictEqual(audio.paused, true);
  assert.strictEqual(p.act('next'), '');
});

test('sonde : les commandes que le site déclare au système sont utilisées', () => {
  const p = page();
  const done = [];
  for (const a of ['play', 'pause', 'nexttrack', 'previoustrack']) p.session.setActionHandler(a, () => done.push(a));
  assert.strictEqual(typeof p.session.handlers.nexttrack, 'function');   // le site reste servi comme avant
  p.session.playbackState = 'playing';
  p.session.metadata = { title: 'T', album: 'Album' };
  assert.deepStrictEqual(p.read(), { playing: true, title: 'T', artist: 'Album', next: true, prev: true, at: 0, held: false, rs: 0, ns: 0, err: 0 });
  p.act('next'); p.act('prev'); p.act('playpause');
  p.session.playbackState = 'paused';
  p.act('playpause');
  assert.deepStrictEqual(done, ['nexttrack', 'previoustrack', 'pause', 'play']);
});

test('réponses de la page : rien d\'imprévu ne passe', () => {
  for (const bad of ['', 'x', '1', 'null', 7, null, '{"a":1'.repeat(1), JSON.stringify({ title: 'a'.repeat(3000) })]) assert.strictEqual(probe.parse(bad), null, String(bad).slice(0, 20));
  const m = probe.parse(JSON.stringify({ playing: 'oui', title: 'a'.repeat(500), artist: { x: 1 }, next: 1, autre: '<b>' }));
  assert.deepStrictEqual(Object.keys(m), ['playing', 'title', 'artist', 'next', 'prev', 'at', 'held', 'rs', 'ns', 'err']);
  assert.ok(m.playing === false && m.title.length === 120 && m.artist === '' && m.next === false);
  assert.strictEqual(probe.actScript('playpause").x("'), '');
});

// ---------- côté Omni ----------
function service() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-mini-'));
  const events = [], spawned = [], pilots = [];
  const answer = { media: null };
  const fakePilot = o => {
    const p = {
      opts: o, asked: [], start: async () => { o.launch(['--x'], true); return { mode: 'pipe' }; }, close: async () => {},
      media: async () => answer.media, control: async a => { p.asked.push(a); return true; }
    };
    pilots.push(p);
    return p;
  };
  const store = { data: {}, load: async () => store.data, save: async () => {} };
  const svc = createMediaService({
    platform: 'linux', userData: dir, home: dir, env: {}, binDirs: ['/usr/bin'], exists: async f => f === '/usr/bin/google-chrome',
    exec: async () => ({ code: 0, stdout: '' }), store, keys: { send: async () => true, now: async () => null }, installer: {},
    spawn: (file, args) => { const c = new EventEmitter(); c.kill = () => c.emit('exit'); c.pid = 42; spawned.push({ file, args }); return c; },
    createPilot: fakePilot, createBidiPilot: fakePilot, log: () => {}, emit: e => { if (e.type === 'playing') events.push(e.now); }, watchEvery: 10
  });
  return { svc, events, spawned, pilots, answer };
}
const song = playing => ({ playing, title: 'Morceau', artist: 'Artiste', next: true, prev: false });

test('mini lecteur : apparaît quand ça joue, reste en pause, disparaît quand la page se vide ou se ferme', async () => {
  const s = service();
  assert.ok((await s.svc.open('spotify')).ok);
  await wait(60);
  assert.strictEqual(s.events.length, 0);
  s.answer.media = song(false);   // une page qui a un lecteur en pause sans avoir rien joué : toujours caché
  await wait(60);
  assert.strictEqual(s.events.length, 0);
  assert.deepStrictEqual(await s.svc.control('playpause'), { ok: false });
  s.answer.media = song(true);
  await wait(60);
  assert.strictEqual(s.events.length, 1);
  assert.deepStrictEqual(s.events[0], { site: 'spotify', name: 'Spotify', custom: false, title: 'Morceau', artist: 'Artiste', playing: true, next: true, prev: false });
  assert.ok((await s.svc.control('next')).ok);
  assert.deepStrictEqual(await s.svc.control('rm -rf'), { ok: false });
  assert.deepStrictEqual(s.pilots[0].asked, ['next']);
  s.answer.media = song(false);
  await wait(60);
  assert.strictEqual(s.events[s.events.length - 1].playing, false);
  assert.strictEqual((await s.svc.state()).playing.title, 'Morceau');
  s.answer.media = null;
  await wait(80);
  assert.strictEqual(s.events[s.events.length - 1], null);
  s.answer.media = song(true);
  await wait(60);
  assert.ok(s.events[s.events.length - 1]);
  await s.svc.close();
  assert.strictEqual(s.events[s.events.length - 1], null);
  const n = s.events.length;
  await wait(50);
  assert.strictEqual(s.events.length, n);
  assert.deepStrictEqual(await s.svc.control('playpause'), { ok: false });
});

test('mini lecteur : seulement les pages pilotées ; l\'essai de la manette et la connexion ne sont pas regardés', async () => {
  const s = service();
  s.answer.media = song(true);
  await s.svc.open('spotify');
  const real = s.pilots[0].opts;
  assert.strictEqual(real.url, 'https://open.spotify.com/');
  assert.ok(real.probe.includes('__omniMedia'));
  assert.ok(s.spawned[0].args.some(a => a.startsWith('--app=data:text/html,')) && !s.spawned[0].args.some(a => a.includes('spotify.com')));
  await s.svc.close();
  s.events.length = 0;
  await s.svc.test();
  const essai = s.pilots[1].opts;
  assert.ok(essai.probe === '' && essai.url === '');
  await wait(50);
  assert.strictEqual(s.events.filter(Boolean).length, 0);
  await s.svc.close();
  await s.svc.open('spotify', { login: true });
  await wait(50);
  assert.strictEqual(s.pilots.length, 2);
  assert.strictEqual(s.events.filter(Boolean).length, 0);
  await s.svc.close();
});

test('mini lecteur : relié à l\'écran, au mode console, et caché par défaut', () => {
  assert.match(src('preload.js'), /'mediaControl'/);
  assert.match(src('main.js'), /on\('mediaControl'/);
  const ui = src('renderer/media.js');
  assert.match(ui, /ev\.type === 'playing'/);
  assert.match(ui, /id: 'media-now'/);
  assert.match(src('renderer/media.css'), /#media-now\[hidden\]\{display:none\}/);
  assert.match(src('renderer/console.js'), /const nowBar = \(\) =>/);
});

test('manette dans une page (retour d\'essai Windows) : « bas » ne remonte pas, défilement à chaque image, manette nommée à l\'essai', () => {
  const pad = require('../src/core/mediapad').source({ lang: 'fr' });
  assert.ok(pad.includes('x.r.top >= from.top - 4') && pad.includes('x.r.bottom <= from.bottom + 4'), 'pas de grand bloc qui ferait défiler à l\'envers');
  assert.ok(pad.includes('!inView(cur)) return restart(list)'), 'un bouton sorti de l\'écran n\'est plus le point de départ');
  assert.ok(pad.includes("else el.scrollBy({ top: dy, behavior: 'instant' })"), 'le joystick droit fait défiler à chaque image');
  const { testPage } = require('../src/core/mediatest');
  const script = testPage('fr').split('<script>')[1].split('</script>')[0];
  assert.doesNotThrow(() => new Function(script));
  assert.ok(script.includes('p.mapping') && script.includes('p.id'));
});
