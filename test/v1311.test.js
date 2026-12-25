'use strict';
// 1.3.11 (demandé) : les bons réglages d'AdGuard allumés tout seuls, une seule fois, et la petite note. Essayé aussi avec le vrai AdGuard dans
// un vrai Chrome et un vrai Firefox (pour Firefox, sur une fausse page d'accueil : la vraie n'est pas joignable depuis l'atelier).
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createZip } = require('../src/core/zip');
const antipub = require('../src/core/antipub');
const { createPilot, WELCOME } = require('../src/core/mediapilot');
const { createBidiPilot } = require('../src/core/mediabidi');
const { createMediaService } = require('../src/core/mediaservice');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v1311-'));
const wait = ms => new Promise(r => setTimeout(r, ms));
const CHROME = { id: 'chrome', engine: 'chromium' }, FIREFOX = { id: 'firefox', engine: 'gecko' };
const manifest = o => ({ name: 'manifest.json', data: Buffer.from(JSON.stringify(Object.assign({ manifest_version: 3, name: 'essai', version: '1.0', action: { default_popup: 'pages/popup.html' } }, o || {}))) });
// Un faux Internet : la page de version de GitHub, l'archive, et le fichier signé de Mozilla.
function net() {
  const zip = createZip([manifest(), { name: 'pages/popup.html', data: Buffer.from('x') }]);
  const xpi = createZip([manifest({ browser_specific_settings: { gecko: { id: 'adguardadblocker@adguard.com' } } }), { name: 'META-INF/mozilla.rsa', data: Buffer.from('x') }]);
  const reply = (url, buf) => ({ ok: true, status: 200, url, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) });
  return async url => reply(url, url.includes('api.github.com') ? Buffer.from(JSON.stringify({ tag_name: 'v9.9.9', assets: [{ name: 'chrome-mv3.zip', browser_download_url: 'https://github.com/AdguardTeam/x/releases/download/v9.9.9/chrome-mv3.zip' }] })) : url.includes('addons.mozilla.org') ? xpi : zip);
}
async function blocker(browser, o) {
  const ab = antipub.createAdblock(Object.assign({ dir: tmp(), fetch: net(), log: () => {} }, o));
  await ab.prepare('adguard', browser);
  await ab.wait('adguard', browser);
  return ab;
}

test('réglages d\'AdGuard : une seule fois par profil ; deux échecs, puis une pause d\'une semaine ; à refaire s\'il revient neuf', async () => {
  let time = 1e12;
  for (const b of [CHROME, FIREFOX]) {
    const profile = tmp(), ab = await blocker(b, { now: () => time });
    assert.ok(await ab.install('adguard', b, profile));
    const t = await ab.tuning('adguard', b, profile);
    assert.ok(b === CHROME ? t.page === 'pages/popup.html' && t.script === antipub.TUNE_SCRIPT : t.url === antipub.TUNE_URL && t.read && t.tick);
    assert.strictEqual(await ab.tuning('ublock', b, profile), null);
    await ab.tuned(profile, false);
    assert.ok(await ab.tuning('adguard', b, profile));
    await ab.tuned(profile, false);
    assert.strictEqual(await ab.tuning('adguard', b, profile), null);        // deux échecs : la page n'attend plus pour rien
    time += 8 * 24 * 3600 * 1000;
    assert.ok(await ab.tuning('adguard', b, profile));
    await ab.tuned(profile, true);
    assert.strictEqual(await ab.isTuned(profile), true);
    time += 400 * 24 * 3600 * 1000;
    await ab.install('adguard', b, profile);
    assert.strictEqual(await ab.tuning('adguard', b, profile), null);        // la personne peut les changer : Omni n'y revient pas
    await ab.install('none', b, profile);
    await ab.install('adguard', b, profile);
    assert.ok(await ab.tuning('adguard', b, profile));
  }
});

test('Firefox : AdGuard n\'arrive pas pendant une connexion, mais y reste s\'il est déjà là', async () => {
  const profile = tmp(), ab = await blocker(FIREFOX);
  assert.strictEqual(await ab.install('adguard', FIREFOX, profile, true), '');
  assert.ok(await ab.install('adguard', FIREFOX, profile));
  assert.ok(await ab.install('adguard', FIREFOX, profile, true));
});

test('Chrome : Omni envoie à AdGuard seulement ce qui manque, et vérifie', async () => {
  const run = (enabled, o) => {
    const sent = [];
    let asked = 0;
    const chrome = { runtime: { sendMessage: async m => {
      sent.push(m);
      if (m.type === 'getIsAppInitialized') { if (o && o.asleep && ++asked <= o.asleep) throw new Error('endormie'); return true; }
      if (m.type === 'initializeFrameScript') return { enabledFilters: Object.fromEntries(enabled.map(i => [i, {}])) };
      if (m.type === 'addAndEnableFilter' && !(o && o.refuse)) enabled.push(m.data.filterId);
    } } };
    return vm.runInNewContext(antipub.TUNE_SCRIPT, { chrome, setTimeout: f => setImmediate(f) }).then(r => ({ r, on: sent.filter(m => m.type === 'addAndEnableFilter').map(m => m.data.filterId), sent }));
  };
  const first = await run([2, 10], { asleep: 3 });
  assert.strictEqual(first.r, 'ok');
  assert.deepStrictEqual(first.on, [3, 4]);
  assert.ok(first.sent.every(m => m.handlerName === 'app' && ['getIsAppInitialized', 'initializeFrameScript', 'addAndEnableFilter'].includes(m.type)));   // ni statistiques, ni autre réglage
  assert.deepStrictEqual((await run([2, 3, 4, 10])).on, []);
  assert.strictEqual((await run([2, 10], { refuse: true })).r, 'cases refusées');
  assert.strictEqual((await run([2], { asleep: 1000 })).r, 'extension pas prête');
});

// Une fausse page d'accueil d'AdGuard : chaque case, et ce qui a été cliqué.
function home(host, on) {
  const clicked = [];
  const ids = ['trackingFilterEnabledCheckbox', 'socialFilterEnabledCheckbox', 'allowAcceptableAds', 'safebrowsingEnabledCheckbox', 'sendSafebrowsingStatsCheckbox', 'sendAnonymizedData'];
  const box = Object.fromEntries(ids.map(id => [id, { checked: false, hasAttribute: () => on.includes(id), click() { this.checked = !this.checked; clicked.push(id + '=' + this.checked); } }]));
  const g = vm.createContext({ location: { hostname: host }, document: { getElementById: id => box[id] || null } });
  return { clicked, read: () => vm.runInContext(antipub.TUNE_READ, g), tick: () => vm.runInContext(antipub.TUNE_TICK, g) };
}
test('Firefox : seules les quatre cases sont cochées, et seulement sur le site d\'AdGuard', () => {
  const p = home('welcome.adguard.com', ['allowAcceptableAds']);
  assert.strictEqual(p.read(), '0010');
  assert.strictEqual(p.tick(), 'ok');
  assert.deepStrictEqual(p.clicked, ['trackingFilterEnabledCheckbox=true', 'socialFilterEnabledCheckbox=true', 'safebrowsingEnabledCheckbox=true']);
  assert.strictEqual(p.read(), '');                                           // déjà cochée : on relit sur une page neuve
  for (const other of ['www.netflix.com', 'pasadguard.com', 'adguard.com.exemple.fr']) {
    const q = home(other, []);
    assert.strictEqual(q.read(), '');
    q.tick();
    assert.deepStrictEqual(q.clicked, []);
  }
  assert.ok(WELCOME.test(antipub.TUNE_URL) && WELCOME.test('https://welcome.adguard.com/v2/thankyou.html?x=1'));
  for (const u of ['https://www.netflix.com/thankyou.html', 'https://pasadguard.com/a/thankyou.html', 'http://127.0.0.1/']) assert.ok(!WELCOME.test(u), u);
});

// Un faux Chrome au bout du tube privé.
function fakeChrome(answer) {
  const child = new EventEmitter(), out = new EventEmitter(), sent = [];
  let buf = '';
  child.kill = () => {};
  const push = m => out.emit('data', Buffer.from(JSON.stringify(m) + '\0'));
  const input = Object.assign(new EventEmitter(), { write: t => {
    buf += t;
    for (let i = buf.indexOf('\0'); i >= 0; i = buf.indexOf('\0')) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      sent.push(m);
      Promise.resolve(answer(m, push)).then(r => { if (r !== undefined) push(r && r.error ? { id: m.id, error: r.error } : { id: m.id, result: r }); });
      if (m.method === 'Browser.close') setImmediate(() => child.emit('exit'));
    }
  }, end: () => {} });
  child.stdio = [null, null, null, input, out];
  return { child, sent, push };
}
const basic = m => (m.method === 'Extensions.loadUnpacked' ? { id: 'a'.repeat(32) } : m.method === 'Target.getTargets' ? { targetInfos: [{ targetId: 'P', type: 'page', url: 'data:text/html,x' }] }
  : m.method === 'Target.attachToTarget' ? { sessionId: 'S-' + m.params.targetId } : m.method === 'Target.createTarget' ? { targetId: 'T' } : {});

test('Chrome : réglages depuis une page cachée, puis la plateforme ; « B » ne ramène plus à la page d\'attente', async () => {
  const events = [];
  let release;
  const gate = new Promise(r => { release = r; });
  let entries = { currentIndex: 1, entries: [{ id: 1, url: 'data:text/html,x' }, { id: 2, url: 'https://a.fr/' }] };
  const f = fakeChrome(m => {
    if (m.method === 'Runtime.evaluate' && m.sessionId === 'S-T') return m.params.expression === 'REGLE' ? gate.then(() => ({ result: { value: 'ok' } })) : { result: { value: true } };
    if (m.method === 'Page.getNavigationHistory') return entries;
    return basic(m);
  });
  const pilot = createPilot({ launch: () => f.child, url: 'https://a.fr/', script: '1', extension: '/ext', tune: { page: 'pages/popup.html', script: 'REGLE' }, onEvent: (n, v) => events.push([n, v]) });
  assert.strictEqual((await pilot.start()).blocking, true);
  await wait(20);
  const made = f.sent.find(m => m.method === 'Target.createTarget');
  assert.deepStrictEqual(made.params, { url: 'chrome-extension://' + 'a'.repeat(32) + '/pages/popup.html', background: true, hidden: true });
  assert.ok(!f.sent.some(m => m.method === 'Page.navigate'), 'la plateforme attend les réglages');
  release();
  await wait(20);
  assert.ok(f.sent.some(m => m.method === 'Page.navigate' && m.params.url === 'https://a.fr/' && m.sessionId === 'S-P'));
  assert.deepStrictEqual(events, [['tuned', 'ok']]);
  assert.ok(f.sent.some(m => m.method === 'Target.closeTarget' && m.params.targetId === 'T'));
  // « B » : retour seulement vers une vraie page.
  const b = () => f.push({ method: 'Runtime.bindingCalled', sessionId: 'S-P', params: { name: 'omniPad', payload: '{"t":"back"}' } });
  b();
  await wait(20);
  assert.ok(!f.sent.some(m => m.method === 'Page.navigateToHistoryEntry'));
  entries = { currentIndex: 2, entries: [{ id: 1, url: 'data:text/html,x' }, { id: 2, url: 'https://a.fr/' }, { id: 3, url: 'https://a.fr/film' }] };
  b();
  await wait(20);
  assert.strictEqual(f.sent.find(m => m.method === 'Page.navigateToHistoryEntry').params.entryId, 2);
  // La page d'accueil d'AdGuard, si elle s'ouvre, est refermée.
  f.push({ method: 'Target.targetInfoChanged', params: { targetInfo: { targetId: 'W', type: 'page', url: 'https://welcome.adguard.com/v2/thankyou.html' } } });
  await wait(20);
  assert.ok(f.sent.some(m => m.method === 'Target.closeTarget' && m.params.targetId === 'W'));
  await pilot.close();
});

test('Chrome : antipub refusé par le navigateur : la plateforme s\'ouvre tout de suite, et c\'est noté', async () => {
  const events = [];
  const f = fakeChrome(m => (m.method === 'Extensions.loadUnpacked' ? { error: { message: 'refusé' } } : basic(m)));
  const pilot = createPilot({ launch: () => f.child, url: 'https://a.fr/', script: '1', extension: '/ext', tune: { page: 'pages/popup.html', script: 'REGLE' }, onEvent: (n, v) => events.push([n, v]) });
  await pilot.start();
  assert.ok(f.sent.some(m => m.method === 'Page.navigate') && !f.sent.some(m => m.method === 'Target.createTarget'));
  assert.deepStrictEqual(events, [['tuned', 'antipub absent']]);
  await pilot.close();
});

test('Firefox : cases cochées dans un onglet à part, relues sur une page neuve, puis la plateforme', async () => {
  const sent = [], events = [], child = new EventEmitter();
  child.kill = () => {};
  let ticked = 0, visits = 0;
  class FakeWS {
    constructor() { setImmediate(() => this.onopen()); }
    send(text) {
      const m = JSON.parse(text);
      sent.push(m);
      const str = value => ({ type: 'success', result: { type: 'string', value } });
      let result = {};
      if (m.method === 'browsingContext.getTree') result = { contexts: [{ context: 'c1', url: 'about:blank' }] };
      else if (m.method === 'browsingContext.create') { result = { context: 'adg' }; this.onmessage({ data: JSON.stringify({ method: 'browsingContext.contextCreated', params: { context: 'adg', url: 'about:blank' } }) }); }
      else if (m.method === 'browsingContext.navigate' && m.params.context === 'adg') visits++;
      else if (m.method === 'script.evaluate' && m.params.expression === 'LIT') result = str(ticked ? '1111' : '0010');
      else if (m.method === 'script.evaluate' && m.params.expression === 'COCHE') { ticked++; result = str('ok'); }
      setImmediate(() => { this.onmessage({ data: JSON.stringify({ type: 'success', id: m.id, result }) }); if (m.method === 'browser.close') child.emit('exit'); });
    }
    close() {}
  }
  const portFile = path.join(tmp(), 'WebDriverBiDiServer.json');
  const pilot = createBidiPilot({ portFile, WebSocket: FakeWS, script: 'void 0', url: 'https://a.fr/', tune: { url: antipub.TUNE_URL, read: 'LIT', tick: 'COCHE', hello: '<p>attente' }, onEvent: (n, v) => events.push([n, v]),
    launch: () => { setTimeout(() => fs.writeFileSync(portFile, '{"ws_port":4444}'), 30); return child; } });
  await pilot.start();
  await wait(300);
  assert.ok(!sent.some(m => m.method === 'browsingContext.navigate' && m.params.url === 'https://a.fr/'), 'la plateforme attend les réglages');
  assert.ok(sent.some(m => m.method === 'script.callFunction' && m.params.target.context === 'c1' && m.params.arguments[0].value === '<p>attente'));
  await wait(6500);
  assert.deepStrictEqual(events, [['tuned', 'ok']]);
  assert.deepStrictEqual([ticked, visits], [1, 2]);
  assert.ok(sent.filter(m => m.method === 'script.evaluate').every(m => m.params.target.context === 'adg' && m.params.target.sandbox === 'omni-reglages'));
  assert.ok(sent.some(m => m.method === 'browsingContext.close' && m.params.context === 'adg'));
  assert.ok(sent.some(m => m.method === 'browsingContext.navigate' && m.params.url === 'https://a.fr/' && m.params.context === 'c1'));
  await pilot.close();
});

test('service : page d\'attente et réglages la première fois seulement, visibles sur la page « Multimédia »', async () => {
  const dir = tmp(), logs = [], made = [];
  let data = {};
  const fake = o => {
    made.push(o);
    let up = true;
    return { start: async () => { o.launch([], true); return { mode: 'pipe' }; }, close: async () => { up = false; }, running: () => up, media: async () => null };
  };
  const args = [];
  const svc = createMediaService({
    platform: 'linux', flat: null, userData: dir, home: dir, env: {}, exists: async p => p === '/bin/google-chrome-stable', binDirs: ['/bin'], exec: async () => ({ code: 0, stdout: '' }),
    spawn: (c, a) => { args.push(a.join(' ')); return Object.assign(new EventEmitter(), { pid: 1, kill() {} }); }, keys: { send: async () => false, now: async () => null }, installer: {},
    store: { load: async () => data, save: async () => {}, get data() { return data; }, set data(v) { data = v; } }, lang: () => 'fr',
    createPilot: fake, createBidiPilot: fake, log: m => logs.push(m), emit: () => {}, adFetch: net()
  });
  await svc.save({ setup: true, browser: 'chrome' });
  await svc._adblock().wait('adguard', CHROME);
  assert.deepStrictEqual((await svc.state()).adblock, { choice: 'adguard', status: 'ready', tuned: false, safe: false });
  assert.ok((await svc.open('netflix')).ok);
  assert.ok(made[0].tune && made[0].tune.page && /une%20seule%20fois/.test(args[0]) && !/'/.test(args[0]));
  await made[0].onEvent('tuned', 'ok');
  assert.ok(logs.includes('Multimédia : réglages d\'AdGuard activés.'));
  assert.strictEqual((await svc.state()).adblock.tuned, true);
  await svc.close();
  assert.ok((await svc.open('netflix')).ok);
  assert.ok(!made[1].tune && !/seule/.test(args[1]));
  await svc.close();
});

test('écran : la petite note, et l\'aide', () => {
  const media = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'media.js'), 'utf8');
  for (const t of ['ne coche que : pisteurs, réseaux sociaux, sites malicieux et publicités de recherche', 'ab.tuned', 'ab.safe']) assert.ok(media.includes(t), t);
  assert.ok(/allume tout seul les bons réglages d\\'AdGuard/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'helpdata.js'), 'utf8')));
});
