'use strict';
// Omni Gaming 1.3.5 : « Multimédia » (plateformes, navigateurs, logos, pilotage, mini lecteur).
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const media = require('../src/core/media');
const { createMediaService } = require('../src/core/mediaservice');
const { checkCommand } = require('../src/core/mediapilot');
const { createBidiPilot, userJs } = require('../src/core/mediabidi');
const icons = require('../src/core/mediaicons');
const keys = require('../src/core/mediakeys');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-media-'));
const wait = ms => new Promise(r => setTimeout(r, ms));

test('adresses acceptées : https, ou http seulement pour un serveur de la maison, jamais d\'identifiant', () => {
  assert.strictEqual(media.cleanUrl('youtube.com'), 'https://youtube.com/');
  assert.strictEqual(media.cleanUrl('http://192.168.1.20:8096'), 'http://192.168.1.20:8096/');
  assert.strictEqual(media.cleanUrl('http://jellyfin.local'), 'http://jellyfin.local/');
  for (const bad of ['http://example.com', 'https://moi:secret@example.com', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'ftp://example.com', 'https://a b.com', '']) assert.strictEqual(media.cleanUrl(bad), '', bad);
});

test('réglages : les valeurs inconnues sont écartées', () => {
  const c = media.normalize({ setup: 'oui', browser: 'lynx', hidden: ['netflix', 'zzz'], fav: ['prime', 'prime', 'zzz'], last: 'zzz',
    custom: [{ id: 'c1', name: '<b>Mon site</b>', url: 'https://example.com' }, { id: '../x', name: 'n', url: 'https://example.com' }], per: { netflix: { browser: 'edge', autre: 1 } } });
  assert.strictEqual(c.setup, false);
  assert.strictEqual(c.browser, '');
  assert.deepStrictEqual(c.hidden, ['netflix']);
  assert.deepStrictEqual(c.fav, ['prime']);
  assert.strictEqual(c.last, '');
  assert.strictEqual(c.custom.length, 1);
  assert.ok(!/[<>]/.test(c.custom[0].name));
  assert.deepStrictEqual(c.per, { netflix: { browser: 'edge' } });
});

test('navigateurs trouvés : Windows, distribution, Flatpak', async () => {
  const win = await media.detect({ platform: 'win32', env: { ProgramFiles: 'C:\\PF', 'ProgramFiles(x86)': 'C:\\PF86' }, exists: async f => /msedge\.exe$|firefox\.exe$/.test(f) });
  assert.deepStrictEqual(win.map(b => b.id), ['edge', 'firefox']);
  const linux = await media.detect({ platform: 'linux', home: '/home/x', binDirs: ['/usr/bin'], exists: async f => f === '/usr/bin/firefox' || f === '/var/lib/flatpak/app/com.google.Chrome' });
  assert.deepStrictEqual(linux.map(b => [b.id, b.how, b.engine]), [['chrome', 'Flatpak', 'chromium'], ['firefox', '', 'gecko']]);
});

test('ouverture : profil réservé à Omni, fenêtre ordinaire sans lien pour se connecter', () => {
  const c = media.launchArgs({ id: 'chrome' }, { url: 'https://a.fr/', profile: '/p' });
  assert.ok(c.includes('--user-data-dir=/p') && c.includes('--app=https://a.fr/'));
  assert.ok(!c.some(a => /remote-debugging/.test(a)));
  assert.ok(!media.launchArgs({ id: 'chrome' }, { url: 'https://a.fr/', profile: '/p', plain: true }).includes('--start-fullscreen'));
  assert.deepStrictEqual(media.launchArgs({ id: 'firefox', engine: 'gecko' }, { url: 'https://a.fr/', profile: '/p', win: true }), ['--no-remote', '--profile', '/p', '--wait-for-browser', '--kiosk', 'https://a.fr/']);
  assert.ok(media.profileDir({ flatpak: 'org.mozilla.firefox' }, '/u', '/home/x').startsWith('/home/x/.var/app/org.mozilla.firefox/'));
});

test('ordres venus de la page : seuls les ordres prévus passent', () => {
  for (const bad of ['', '{', '"x"', '{"t":"eval"}', '{"t":"key","k":"F5"}', '{"t":"text","s":"ab"}', '{"t":"text","s":"\\n"}', '{"t":"click","x":"1","y":2}', '{"t":"pad","b":"../x"}', '{"t":"__proto__"}']) assert.strictEqual(checkCommand(bad), null, bad);
  assert.deepStrictEqual(checkCommand('{"t":"click","x":-5,"y":3,"autre":1}'), { t: 'click', x: 0, y: 3 });
  assert.deepStrictEqual(checkCommand('{"t":"exit","x":1}'), { t: 'exit' });
});

test('Firefox : profil avec contenu protégé autorisé, ordres traduits, fermeture', async () => {
  assert.ok(/media\.eme\.enabled", true/.test(userJs()));
  const sent = [];
  const child = new EventEmitter();
  child.kill = () => {};
  let socket = null;
  class FakeWS {
    constructor() { socket = this; setImmediate(() => this.onopen()); }
    send(text) {
      const m = JSON.parse(text);
      sent.push(m);
      const result = m.method === 'browsingContext.getTree' ? { contexts: [{ context: 'c1', url: 'https://a.fr/' }] } : {};
      setImmediate(() => { this.onmessage({ data: JSON.stringify({ type: 'success', id: m.id, result }) }); if (m.method === 'browser.close') child.emit('exit'); });
    }
    close() {}
  }
  const dir = tmp();
  const portFile = path.join(dir, 'WebDriverBiDiServer.json');
  const events = [];
  const pilot = createBidiPilot({ portFile, WebSocket: FakeWS, script: 'void 0', onEvent: n => events.push(n), launch: () => { setTimeout(() => fs.writeFileSync(portFile, '{"ws_host":"127.0.0.1","ws_port":4444}'), 50); return child; } });
  assert.deepStrictEqual(await pilot.start(), { mode: 'port' });
  const say = cmd => socket.onmessage({ data: JSON.stringify({ type: 'event', method: 'script.message', params: { channel: 'omniPad', source: { context: 'c1' }, data: { type: 'string', value: JSON.stringify(cmd) } } }) });
  say({ t: 'key', k: 'Space' }); say({ t: 'back' }); say({ t: 'eval' });
  await wait(30);
  assert.ok(sent.some(m => m.method === 'input.performActions' && m.params.actions[0].actions[0].value === ' '));
  assert.ok(sent.some(m => m.method === 'browsingContext.traverseHistory' && m.params.delta === -1));
  say({ t: 'exit' });
  await wait(60);
  assert.ok(sent.some(m => m.method === 'browser.close'));
  assert.ok(events.includes('closed'));
});

test('logos : liens de la page, manifeste, type vérifié par le contenu', () => {
  const site = 'https://a.fr/';
  const page = icons.parsePage('<link rel="manifest" href="/m.json"><link rel="apple-touch-icon" sizes="180x180" href="/a.png"><link rel="icon" href="http://ailleurs.fr/f.ico"><link rel="icon" href="data:image/png;base64,AA">', site, site);
  assert.strictEqual(page.manifest, 'https://a.fr/m.json');
  assert.deepStrictEqual(page.icons.map(i => i.url), ['https://a.fr/a.png']);
  const m = icons.parseManifest('{"icons":[{"src":"/192.png","sizes":"192x192","purpose":"maskable"},{"src":"/m.png","purpose":"monochrome"}]}', site, site);
  assert.deepStrictEqual(m.map(i => [i.url, i.fill]), [['https://a.fr/192.png', true]]);
  assert.strictEqual(icons.imageType(Buffer.from('<!doctype html><html><body>pas une image</body></html>')), '');
});

test('logos : gardés sur l\'ordinateur, demandés sans témoin, échec non répété tout de suite', async () => {
  const png = Buffer.alloc(64);
  png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(256, 16); png[25] = 2;
  const asked = [];
  let time = 1000, down = false;
  const res = (body, type) => ({ ok: true, headers: { get: () => null }, arrayBuffer: async () => body });
  const store = icons.createIconStore({ dir: tmp(), now: () => time, fetch: async (url, init) => {
    asked.push([url, init.credentials]);
    if (down) throw new Error('hors ligne');
    if (url === 'https://a.fr/') return res(Buffer.from('<link rel="apple-touch-icon" href="/a.png">'));
    if (url === 'https://a.fr/a.png') return res(png);
    return { ok: false };
  } });
  const site = { id: 'c1', url: 'https://a.fr/' };
  const got = await store.icon(site);
  assert.ok(got.src.startsWith('data:image/png;base64,') && got.fill === true);
  assert.ok(asked.every(a => a[1] === 'omit'));
  const n = asked.length;
  await store.icon(site);
  assert.strictEqual(asked.length, n);
  down = true; time += 40 * 24 * 3600 * 1000;
  assert.ok((await store.icon(site)).src);   // hors ligne : l'ancienne icône reste
});

test('mini lecteur : lecture du titre et de l\'artiste (Linux)', async () => {
  assert.deepStrictEqual(keys.playersIn("(['org.mpris.MediaPlayer2.spotify', 'org.mpris.MediaPlayer2.playerctld'],)"), ['org.mpris.MediaPlayer2.spotify']);
  assert.strictEqual(keys.gTitle("{'xesam:title': <\"L'été\">}"), "L'été");
  assert.strictEqual(keys.gArtist("{'xesam:artist': <['Moi']>}"), 'Moi');
  const k = keys.createMediaKeys({ platform: 'linux', exec: async () => ({ code: 0, stdout: '' }) });
  assert.strictEqual(await k.send('rm -rf'), false);
});

// ---------- le service ----------
function service(extra) {
  const dir = tmp();
  const journal = [], events = [], spawned = [], pilots = [];
  const fakePilot = o => {
    const p = { opts: o, closed: false, start: async () => { o.launch(['--x'], true); return { mode: 'pipe' }; }, close: async () => { p.closed = true; } };
    pilots.push(p);
    return p;
  };
  const store = { data: {}, load: async () => store.data, save: async () => {} };
  const svc = createMediaService(Object.assign({
    platform: 'linux', userData: dir, home: dir, env: {}, binDirs: ['/usr/bin'], exists: async f => f === '/usr/bin/google-chrome' || f === '/usr/bin/firefox',
    exec: async () => ({ code: 0, stdout: '' }), store, keys: { send: async () => true, now: async () => null }, installer: {},
    spawn: (file, args) => { const c = new EventEmitter(); c.kill = () => c.emit('exit'); c.pid = 42; spawned.push({ file, args, c }); return c; },
    createPilot: fakePilot, createBidiPilot: fakePilot, log: m => journal.push(m), emit: e => events.push(e)
  }, extra || {}));
  return { svc, journal, events, spawned, pilots, dir };
}

test('service : ouverture à la manette, connexion sans lien, journal sans adresse', async () => {
  const s = service();
  const r = await s.svc.open('netflix');
  assert.ok(r.ok && r.piloted && r.browser === 'Google Chrome');
  await s.svc.close();
  const l = await s.svc.open('netflix', { login: true });
  assert.ok(l.ok && l.login && !l.piloted);
  const last = s.spawned[s.spawned.length - 1];
  assert.ok(!last.args.some(a => /remote-debugging/.test(a)) && !last.args.includes('--x'));
  assert.ok(!(await s.svc.open('netflix')).ok);   // tant que la fenêtre de connexion est ouverte
  last.c.emit('exit');
  assert.ok((await s.svc.open('netflix')).ok);
  assert.ok(!s.journal.some(m => /https?:|netflix\.com/i.test(m)), s.journal.join('\n'));
});

test('service : relancer l\'essai de la manette garde la page d\'essai disponible', async () => {
  const s = service();
  const get = url => new Promise((resolve, reject) => require('http').get(url, r => { r.resume(); resolve(r.statusCode); }).on('error', reject));
  const url = () => { const a = s.spawned[s.spawned.length - 1].args.find(x => x.startsWith('--app=')); return a.slice(6); };
  try {
    assert.ok((await s.svc.test()).ok);
    assert.strictEqual(await get(url()), 200);
    assert.ok((await s.svc.test()).ok);
    assert.strictEqual(await get(url()), 200);
  } finally { await s.svc.close(); }
});

test('service : Omni en Flatpak passe par l\'ordinateur et transmet le tube privé', async () => {
  const flat = { args: (file, list) => ['--host', '--watch-bus', '--directory=/home/x', file].concat(list) };
  const s = service({ flat, exists: async () => false, exec: async file => ({ code: 0, stdout: file === 'sh' ? '/var/lib/flatpak/app/com.google.Chrome\n' : '' }) });
  assert.ok((await s.svc.open('spotify')).ok);
  const run = s.spawned[0];
  assert.strictEqual(run.file, 'flatpak-spawn');
  assert.deepStrictEqual(run.args.slice(0, 4), ['--host', '--forward-fd=3', '--forward-fd=4', '--watch-bus']);
  assert.ok(run.args.join(' ').includes('flatpak run com.google.Chrome'));
  await s.svc.close();
});

test('service : minuteur et permission « manette »', async () => {
  const calls = [];
  const s = service({ exec: async (file, args) => { calls.push([file].concat(args)); return { code: 0, stdout: '' }; }, exists: async f => f === '/var/lib/flatpak/app/org.mozilla.firefox' });
  assert.ok(!(await s.svc.setTimer(7)).ok);
  assert.strictEqual((await s.svc.setTimer(15)).timer.minutes, 15);
  assert.strictEqual((await s.svc.setTimer(0)).timer.minutes, 0);
  assert.strictEqual((await s.svc.state()).browsers[0].pad, false);
  assert.ok((await s.svc.allowPad('firefox')).ok);
  assert.ok(calls.some(c => c.join(' ') === 'flatpak override --user --filesystem=/run/udev:ro org.mozilla.firefox'));
  assert.ok(!(await s.svc.allowPad('chrome')).ok);
});

test('service : rien n\'est demandé aux sites avant le choix des plateformes', async () => {
  let asked = 0;
  const s = service({ iconFetch: async () => { asked++; return { ok: false }; } });
  await s.svc.icons();
  assert.strictEqual(asked, 0);
  await s.svc.save({ setup: true });
  await s.svc.icons();
  assert.ok(asked > 0);
});

test('service : sous Windows, la fenêtre ordinaire de Firefox est fermée par son second processus', async () => {
  const calls = [];
  const nodisk = { promises: { mkdir: async () => {}, writeFile: async () => {} } };   // chemins Windows : rien n'est écrit ici
  const s = service({ fs: nodisk, platform: 'win32', env: { ProgramFiles: 'C:\\PF' }, exists: async f => /firefox\.exe$/.test(f), exec: async (file, args) => { calls.push([file].concat(args)); return { code: 0, stdout: '' }; }, powershell: 'powershell.exe' });
  assert.ok((await s.svc.open('netflix', { login: true })).ok);
  await s.svc.close();
  assert.ok(calls.some(c => c[0] === 'powershell.exe' && /ParentProcessId=42\b/.test(c[c.length - 1]) && /CloseMainWindow/.test(c[c.length - 1])));
});

test('Omni en Flatpak : tous les emplacements des navigateurs sont demandés en une seule fois', async () => {
  const calls = [];
  const flat = { args: (file, list) => [file].concat(list) };
  const s = service({ flat, binDirs: ['/usr/bin', '/usr/local/bin'], exists: async () => { throw new Error('question par question'); },
    exec: async (file, args) => { calls.push(file); return { code: 0, stdout: file === 'sh' ? '/usr/bin/firefox\n/var/lib/flatpak/app/com.google.Chrome\n' : '' }; } });
  const st = await s.svc.state();
  assert.deepStrictEqual(st.browsers.map(b => [b.id, b.flatpak]), [['chrome', true], ['firefox', false]]);
  assert.strictEqual(calls.filter(f => f === 'sh').length, 1);
});

test('la petite commande de recherche ne rend que les chemins qui existent', { skip: process.platform === 'win32' }, async () => {
  const s = service({ flat: { args: (f, l) => l }, binDirs: ['/usr/bin'], exec: async (file, args) => {
    if (file !== 'sh') return { code: 0, stdout: '' };
    const r = require('child_process').spawnSync('sh', args, { encoding: 'utf8' });
    const got = r.stdout.split('\n').filter(Boolean);
    assert.ok(got.every(p => fs.existsSync(p)), r.stdout);
    return { code: r.status, stdout: r.stdout };
  } });
  assert.ok((await s.svc.state()).ok);
});

test('remise à zéro et désinstallation : les connexions des plateformes partent aussi', () => {
  const selfmanage = require('../src/core/selfmanage');
  const home = tmp(), userData = path.join(home, '.config', 'Omni Gaming');
  const flatProfile = path.join(home, '.var', 'app', 'org.mozilla.firefox', 'config', 'omni-multimedia');
  const other = path.join(home, '.var', 'app', 'org.mozilla.firefox', '.mozilla');
  for (const d of [path.join(userData, 'multimedia', 'chrome'), flatProfile, other]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(userData, 'multimedia.json'), '{}');
  assert.ok(selfmanage.fullRemovalPaths({ userData, platform: 'linux', env: {}, home }).includes(flatProfile));
  assert.ok(!selfmanage.fullRemovalPaths({ userData, platform: 'win32', env: {}, home }).includes(flatProfile));
  assert.ok(selfmanage.applyReset({ userData, documentsDir: '', home }).done);
  assert.ok(!fs.existsSync(path.join(userData, 'multimedia')) && !fs.existsSync(path.join(userData, 'multimedia.json')) && !fs.existsSync(flatProfile));
  assert.ok(fs.existsSync(other), 'le profil habituel de la personne n\'est pas touché');
});
