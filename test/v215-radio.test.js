'use strict';
// 2.1.5 : la radio (PC, mode console et Android). Aucun réseau ici : l'annuaire et les radios sont imités.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const fsp = require('fs/promises');
const { execFileSync, spawnSync } = require('child_process');
const radioCore = require('../src/core/radio');
const backup = require('../src/core/backup');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const id = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const raw = (n, more) => Object.assign({ stationuuid: id(n), name: 'Radio ' + n, url_resolved: 'https://flux' + n + '.example.org/live', countrycode: 'FR', tags: 'jazz,soul' }, more);

test('2.1.5 radio : les adresses du PC ou de la maison et les flux en morceaux sont refusés', () => {
  assert.ok(radioCore.cleanStation(raw(1)));
  for (const url of ['http://localhost/x', 'http://127.0.0.1/x', 'http://192.168.1.10/x', 'http://10.0.0.2/x', 'http://box.local/x', 'http://[::1]/x',
    'ftp://example.org/x', 'file:///etc/passwd', 'https://moi:secret@example.org/x', 'https://example.org/liste.m3u8', '']) {
    assert.strictEqual(radioCore.cleanStation(raw(2, { url_resolved: url })), null, url);
  }
  assert.strictEqual(radioCore.cleanStation(raw(3, { hls: 1 })), null);
  assert.strictEqual(radioCore.cleanStation(raw(4, { stationuuid: '../x' })), null);
  assert.strictEqual(radioCore.cleanStation(raw(5, { name: '   ' })), null);
});

test('2.1.5 radio : les réglages gardés sont nettoyés (sans doublon, volume et pays valides)', () => {
  const s = radioCore.cleanSaved({ favorites: [raw(1), raw(1), raw(2, { url_resolved: 'http://127.0.0.1/' })], country: 'ZZ', genre: 'x', volume: 9 });
  assert.strictEqual(s.favorites.length, 1);
  assert.deepStrictEqual([s.country, s.genre, s.volume, s.stopOnGame], ['', '', 0.7, true]);
  assert.strictEqual(radioCore.cleanSaved(s).favorites.length, 1, 'ce qui est gardé se relit');
});

test('2.1.5 radio : la recherche ne demande que ce qui est prévu, et enlève les doublons', () => {
  const p = radioCore.searchPath({ q: 'nuit & jour', country: 'ZZ', genre: 'jazz', offset: -5 });
  assert.match(p, /^\/json\/stations\/search\?name=nuit\+%26\+jour&tag=jazz&order=clickcount&reverse=true&hidebroken=true&limit=60&offset=0$/);
  const got = radioCore.stationsFrom([raw(1), raw(2, { name: 'radio 1' }), raw(3, { url_resolved: raw(1).url_resolved }), raw(4)], 'top');
  assert.deepStrictEqual(got.map(s => s.name), ['Radio 1', 'Radio 4']);
});

function fakeRadio(rows) {
  const asked = [];
  const radio = new radioCore.Radio({
    userAgent: 'Omni/essai',
    fetch: async url => {
      asked.push(url);
      if (url.endsWith('/json/servers')) return new Response(JSON.stringify([{ name: 'de1.api.radio-browser.info' }, { name: 'pirate.example.org' }]));
      return new Response(JSON.stringify(rows));
    },
    streamFetch: async url => {
      if (url.includes('flux2')) return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
      // Vieux serveur « Shoutcast » : tout arrive d'un bloc, sans type.
      if (url.includes('flux3')) return new Response(Buffer.from('ICY 200 OK\r\ncontent-type: audio/aac\r\n\r\nSON'));
      return new Response('SON', { headers: { 'content-type': 'audio/mpeg' } });
    }
  });
  return { radio, asked };
}

test('2.1.5 radio : la page ne reçoit jamais l\'adresse du flux, et seul un flux audio est joué', async () => {
  const { radio, asked } = fakeRadio([raw(1), raw(2), raw(3)]);
  const r = await radio.search({ country: 'FR' });
  assert.ok(r.ok);
  assert.ok(!JSON.stringify(r).includes('flux1'), 'pas d\'adresse vers la page');
  assert.ok(asked.every(u => /^https:\/\/(all|de1)\.api\.radio-browser\.info\//.test(u)), 'seulement l\'annuaire : ' + asked.join(' '));
  const ok = await radio.stream(id(1));
  assert.deepStrictEqual([ok.status, await ok.text()], [200, 'SON']);
  assert.strictEqual((await radio.stream(id(2))).status, 502, 'une page web n\'est pas une radio');
  const old = await radio.stream(id(3));
  assert.deepStrictEqual([old.status, old.headers.get('content-type'), await old.text()], [200, 'audio/aac', 'SON']);
  assert.strictEqual((await radio.stream(id(9))).status, 404, 'une radio inconnue');
});

test('2.1.5 radio : favoris gardés par le service, sauvegarde et import compris', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-radio-'));
  const { radio } = fakeRadio([raw(1), raw(4)]);
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: () => {}, emit: () => {}, radio
  });
  await svc.init();
  assert.strictEqual((await svc.radioFavorite(id(1), true)).ok, false, 'un identifiant jamais donné est refusé');
  await svc.radioSearch({ country: 'FR' });
  assert.ok((await svc.radioFavorite(id(1), true)).ok);
  const state = svc.radioState();
  assert.strictEqual(state.favorites.length, 1);
  assert.ok(!JSON.stringify(state).includes('flux1'));
  assert.ok(!JSON.stringify(svc.settingsForUi()).includes('flux1'), 'les réglages envoyés à la page non plus');

  const zip = backup.buildZip({ library: { games: [] }, settings: svc.settings, parts: ['general'], now: new Date() });
  const got = await backup.apply(backup.inspect(zip), ['general'], { library: lib.emptyLibrary() }, {});
  assert.strictEqual(got.radio.favorites.length, 1);
  await svc.radioImport({ favorites: [raw(4)], volume: 0.3 });
  assert.strictEqual(svc.radioState().favorites.length, 2, 'les favoris s\'ajoutent');
});

// ---------- Android ----------
test('2.1.5 radio : le téléphone utilise les mêmes règles que le PC', () => {
  const ctx = { URL, URLSearchParams, Intl, console };
  vm.createContext(ctx);
  vm.runInContext(require('../android/bundle').bundle() + '\nthis.P = OmniModules("android/web/core");', ctx);
  assert.match(ctx.P.radio.searchPath({ country: 'FR' }), /countrycode=FR/);
  assert.strictEqual(ctx.P.radio.stationsFrom([raw(1), raw(2, { url_resolved: 'http://192.168.0.1/' })], 'top').length, 1);
});

test('2.1.5 radio : l\'application Android déclare son service et fabrique sa page', () => {
  const manifest = read('android/AndroidManifest.xml');
  assert.match(manifest, /android:name="\.RadioService"[\s\S]{0,120}android:foregroundServiceType="0x2"/);
  for (const p of ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'WAKE_LOCK']) assert.ok(manifest.includes('android.permission.' + p + '"'), p);
  const build = read('android/construire-apk.sh');
  assert.ok(build.includes('"$ICI/web/radio.js"') && build.includes('-I "$T/attrs.apk"'));
  assert.match(read('android/attrs/res/values/attrs.xml'), /foregroundServiceType" id="0x01010599"/);
  assert.match(read('android/web/index.html'), /<script src="radio\.js"><\/script>\n<script src="qrcode\.js">/);
  for (const f of ['android/web/radio.js', 'android/java/io/github/soryaluna/omnigaming/RadioService.java', 'android/java/io/github/soryaluna/omnigaming/Radios.java']) assert.ok(!read(f).includes('\r'), f + ' : LF');
});

test('2.1.5 radio : côté Android, seules une recherche d\'annuaire et une adresse publique passent', t => {
  if (spawnSync('javac', ['-version']).status !== 0) return t.skip('javac absent');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-radios-'));
  const pkg = path.join(dir, 'io', 'github', 'soryaluna', 'omnigaming');
  fs.mkdirSync(pkg, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'android/java/io/github/soryaluna/omnigaming/Radios.java'), path.join(pkg, 'Radios.java'));
  fs.writeFileSync(path.join(pkg, 'Essai.java'), 'package io.github.soryaluna.omnigaming; public class Essai { public static void main(String[] a) {'
    + ' for (String s : a) System.out.println(Radios.playable(s) + " " + Radios.isSearch(s)); } }');
  execFileSync('javac', ['-encoding', 'UTF-8', '-d', dir, path.join(pkg, 'Radios.java'), path.join(pkg, 'Essai.java')], { stdio: 'pipe' });
  const out = execFileSync('java', ['-cp', dir, 'io.github.soryaluna.omnigaming.Essai', 'https://flux.example.org/live', 'http://192.168.1.2/x', 'http://localhost:80/',
    '/json/stations/search?countrycode=FR&limit=60', '/json/stations/byuuid?x=1'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.deepStrictEqual(out.trim().split(/\r?\n/), ['true false', 'false false', 'false false', 'false true', 'false false']);
});

// ---------- une radio tapée à la main (demandé) ----------
test('2.1.5 radio : une adresse tapée est complétée et jugée, une liste .pls ou .m3u est lue', () => {
  assert.strictEqual(radioCore.typedUrl(' flux.example.org:8000/live '), 'http://flux.example.org:8000/live');
  for (const bad of ['', '   ', 'http://192.168.1.4/x', 'file:///x', 'localhost:80', 'https://moi:secret@example.org/x']) assert.strictEqual(radioCore.typedUrl(bad), '', bad);
  assert.strictEqual(radioCore.fromPlaylist('[playlist]\nFile1=http://192.168.1.2/a\nFile2=http://flux.example.org/b\n'), 'http://flux.example.org/b', 'jamais la maison');
  assert.strictEqual(radioCore.fromPlaylist('#EXTM3U\r\n#EXTINF:-1,x\r\nhttps://flux.example.org/c\r\n'), 'https://flux.example.org/c');
  const u = 'http://flux.example.org/live';
  assert.deepStrictEqual(radioCore.judge(u, 'audio/mpeg', ''), { url: u });
  assert.deepStrictEqual(radioCore.judge(u, '', ''), { url: u }, 'vieux serveur sans type');
  assert.deepStrictEqual(radioCore.judge(u, 'text/html; charset=utf-8', ''), { problem: 'page' });
  assert.deepStrictEqual(radioCore.judge(u, 'application/json', ''), { problem: 'silent' });
  assert.deepStrictEqual(radioCore.judge(u + '.m3u8', 'audio/mpeg', ''), { problem: 'hls' });
  assert.deepStrictEqual(radioCore.judge(u + '.m3u', 'audio/x-mpegurl', '#EXTM3U\n#EXT-X-TARGETDURATION:6\n'), { problem: 'hls' });
  assert.deepStrictEqual(radioCore.judge(u + '.pls', 'audio/x-scpls', 'File1=' + u), { next: u });
  for (const p of ['address', 'hls', 'page', 'silent']) assert.ok(radioCore.PROBLEMS[p].length > 20, p);
});

function typedRadio() {
  const radio = new radioCore.Radio({
    userAgent: 'Omni/essai',
    fetch: async () => new Response('[]'),
    streamFetch: async url => {
      if (url.includes('panne')) throw new Error('injoignable');
      if (url.includes('site')) return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
      if (url.endsWith('.pls')) return new Response('[playlist]\nFile1=http://flux.example.org:8000/live\n', { headers: { 'content-type': 'audio/x-scpls' } });
      return new Response('SON', { headers: { 'content-type': 'audio/mpeg' } });
    }
  });
  return radio;
}

test('2.1.5 radio : à la main, seule une adresse qui donne du son est acceptée', async () => {
  const radio = typedRadio();
  assert.deepStrictEqual(await radio.probe('flux.example.org/liste.pls'), { url: 'http://flux.example.org:8000/live' });
  assert.deepStrictEqual(await radio.probe('https://flux.example.org/a'), { url: 'https://flux.example.org/a' });
  assert.deepStrictEqual(await radio.probe('https://site.example.org/'), { problem: 'page' });
  assert.deepStrictEqual(await radio.probe('https://panne.example.org/'), { problem: 'silent' });
  assert.deepStrictEqual(await radio.probe('https://flux.example.org/a.m3u8'), { problem: 'hls' });
  assert.deepStrictEqual(await radio.probe('http://10.0.0.1/a'), { problem: 'address' });
});

test('2.1.5 radio : une radio ajoutée à la main reste dans les favoris, sauvegarde comprise', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-radio-main-'));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: () => {}, emit: () => {}, radio: typedRadio()
  });
  await svc.init();
  assert.strictEqual((await svc.radioAdd({ name: '  ', url: 'http://flux.example.org/a' })).ok, false);
  assert.strictEqual((await svc.radioAdd({ name: 'Page', url: 'https://site.example.org/' })).message, radioCore.PROBLEMS.page);
  const r = await svc.radioAdd({ name: 'Ma radio', url: 'flux.example.org/liste.pls' });
  assert.ok(r.ok);
  assert.deepStrictEqual([r.station.name, r.station.own, r.favorites.length], ['Ma radio', true, 1]);
  assert.ok(!JSON.stringify(r).includes('flux.example'), 'pas d\'adresse vers la page');
  assert.strictEqual((await svc.radioAdd({ name: 'Encore', url: 'http://flux.example.org:8000/live' })).ok, false, 'déjà là');
  const zip = backup.buildZip({ library: { games: [] }, settings: svc.settings, parts: ['general'], now: new Date() });
  const got = await backup.apply(backup.inspect(zip), ['general'], { library: lib.emptyLibrary() }, {});
  assert.deepStrictEqual([got.radio.favorites[0].own, got.radio.favorites[0].url], [true, 'http://flux.example.org:8000/live']);
  assert.strictEqual(radioCore.cleanSaved(got.radio).favorites[0].own, true);
  assert.match(read('src/main.js'), /on\('radioAdd'/);
  assert.match(read('src/preload.js'), /'radioAdd'/);
});

test('2.1.5 radio : côté Android, l\'adresse tapée est lue renvoi par renvoi', t => {
  if (spawnSync('javac', ['-version']).status !== 0) return t.skip('javac absent');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-radio-java-'));
  const pkg = path.join(dir, 'io', 'github', 'soryaluna', 'omnigaming');
  fs.mkdirSync(pkg, { recursive: true });
  // La copie d'essai accepte ce PC, pour parler à un faux serveur de radio.
  const src = read('android/java/io/github/soryaluna/omnigaming/Radios.java');
  const open = 'static boolean local(String host) {\n';
  assert.ok(src.includes(open));
  fs.writeFileSync(path.join(pkg, 'Radios.java'), src.replace(open, open + '        if (Boolean.getBoolean("essai")) return false;\n'));
  fs.writeFileSync(path.join(pkg, 'Essai.java'), [
    'package io.github.soryaluna.omnigaming;',
    'import com.sun.net.httpserver.HttpServer;',
    'import com.sun.net.httpserver.HttpExchange;',
    'import com.sun.net.httpserver.HttpHandler;',
    'public class Essai {',
    '  static void add(HttpServer s, String p, final int code, final String type, final String body, final String to) {',
    '    s.createContext(p, new HttpHandler() { public void handle(HttpExchange x) throws java.io.IOException {',
    '      if (type != null) x.getResponseHeaders().add("Content-Type", type);',
    '      if (to != null) x.getResponseHeaders().add("Location", to);',
    '      byte[] b = body.getBytes("UTF-8"); x.sendResponseHeaders(code, b.length == 0 ? -1 : b.length); x.getResponseBody().write(b); x.close(); } });',
    '  }',
    '  static void look(String u) { try { System.out.println(Radios.look(u, "Omni/essai")); } catch (java.io.IOException e) { System.out.println("non"); } }',
    '  public static void main(String[] a) throws Exception {',
    '    HttpServer s = HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);',
    '    add(s, "/son", 200, "audio/mpeg", "SON", null); add(s, "/vide", 200, "audio/mpeg", "", null);',
    '    add(s, "/va", 302, null, "", "/liste.pls"); add(s, "/liste.pls", 200, "audio/x-scpls", "File1=\\"a\\"\\n", null);',
    '    add(s, "/rond", 302, null, "", "/rond"); add(s, "/absent", 404, null, "", null);',
    '    s.start();',
    '    String base = "http://127.0.0.1:" + s.getAddress().getPort();',
    '    System.setProperty("essai", "true");',
    '    for (String p : new String[] { "/son", "/vide", "/va", "/rond", "/absent" }) look(base + p);',
    '    System.setProperty("essai", "false");',
    '    look(base + "/son");',
    '    s.stop(0);',
    '  }',
    '}'
  ].join('\n'));
  execFileSync('javac', ['-encoding', 'UTF-8', '-d', dir, path.join(pkg, 'Radios.java'), path.join(pkg, 'Essai.java')], { stdio: 'pipe' });
  const out = execFileSync('java', ['-cp', dir, 'io.github.soryaluna.omnigaming.Essai'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000 }).trim().split(/\r?\n/);
  assert.strictEqual(out.length, 6, out.join(' | '));
  assert.deepStrictEqual([JSON.parse(out[0]).type, JSON.parse(out[0]).text], ['audio/mpeg', '']);
  assert.strictEqual(out[1], 'non', 'aucun son');
  const list = JSON.parse(out[2]);
  assert.deepStrictEqual([list.url.endsWith('/liste.pls'), list.text], [true, 'File1="a"\n']);
  assert.deepStrictEqual(out.slice(3), ['non', 'non', 'non'], 'renvois sans fin, absent, et ce PC refusé');
  assert.match(read('android/java/io/github/soryaluna/omnigaming/MainActivity.java'), /public void radioProbe\(/);
});

test('2.1.5 radio : Android demande l\'accord pour la barre « Pause / Arrêter » à la première écoute', () => {
  const dir = 'android/java/io/github/soryaluna/omnigaming/';
  const activity = read(dir + 'MainActivity.java'), service = read(dir + 'RadioService.java');
  assert.match(read('android/AndroidManifest.xml'), /uses-permission android:name="android\.permission\.POST_NOTIFICATIONS"/);
  assert.match(activity, /Build\.VERSION\.SDK_INT < 33 \|\| noticesAsked/);
  assert.match(activity, /RadioService\.PLAY\)[\s\S]{0,260}askNotices\(\);/, 'demandé quand une radio est lancée');
  assert.match(activity, /code == ASK_NOTICES[\s\S]{0,220}RadioService\.SHOW/);
  assert.match(service, /SHOW\.equals\(action\)\) \{\s*publish\(\);/);
});

test('2.1.5.1 Android : fermer complètement Omni arrête la radio', () => {
  const service = read('android/java/io/github/soryaluna/omnigaming/RadioService.java');
  assert.match(service, /public void onTaskRemoved\(Intent root\) \{[^}]*?if \(!"idle"\.equals\(status\)\) end\(\);/);
});

test('2.1.5.1 Android : un numéro à quatre nombres reste compris (mises à jour, boosters d\'essai)', () => {
  const apk = require('../src/core/apkupdate');
  assert.equal(apk.newer('2.2.0', '2.1.5.1'), true, 'la prochaine version publique est proposée');
  assert.equal(apk.newer('2.1.5', '2.1.5.1'), false);
  assert.equal(apk.newer('2.1.5.1', '2.1.5'), true);
  assert.equal(apk.code('2.1.5.1'), 20106);   // le numéro du manifeste, lui, est vérifié à chaque version par v143
  const P = require('../android/web/core.js');
  assert.equal(P.testBoosters(P.emptyCards(), {}, '2.1.5.1', Date.now()), true);
  assert.equal(P.testBoosters(P.emptyCards(), {}, '2.2.0', Date.now()), false);
});
