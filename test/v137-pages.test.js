'use strict';
// 1.3.7 (demandé) : antipub ajouté tout seul, manette PS5 dans les pages, « Select maintenu » qui ramène Omni sans couper la page.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createZip } = require('../src/core/zip');
const antipub = require('../src/core/antipub');
const media = require('../src/core/media');
const mediapad = require('../src/core/mediapad');
const touchpad = require('../src/shared/touchpad');
const { NOT_A_PAD } = require('../src/shared/padfilter');
const { createMediaService } = require('../src/core/mediaservice');

const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v137-'));
const manifest = o => ({ name: 'manifest.json', data: Buffer.from(JSON.stringify(Object.assign({ manifest_version: 3, name: 'essai', version: '1.0' }, o || {}))) });

// Un faux Internet : la page de version de GitHub, l'archive, et le fichier signé de Mozilla.
function net(o) {
  const asked = [];
  const zip = createZip((o && o.entries) || [manifest(), { name: 'js/bg.js', data: Buffer.from('1') }]);
  const xpi = createZip([manifest({ browser_specific_settings: { gecko: { id: 'adguardadblocker@adguard.com' } } }), { name: 'META-INF/mozilla.rsa', data: Buffer.from('x') }]);
  const reply = (url, buf) => ({ ok: true, status: 200, url, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) });
  const fetch = async (url, init) => {
    asked.push({ url, credentials: init && init.credentials });
    if (url.includes('api.github.com')) return reply(url, Buffer.from(JSON.stringify({ tag_name: 'v9.9.9', assets: [{ name: 'chrome-mv3.zip', browser_download_url: (o && o.asset) || 'https://github.com/AdguardTeam/x/releases/download/v9.9.9/chrome-mv3.zip' }] })));
    if (url.includes('addons.mozilla.org')) return reply((o && o.redirect) || url, xpi);
    return reply(url, zip);
  };
  return { fetch, asked };
}
const CHROME = { id: 'chrome', engine: 'chromium' }, FIREFOX = { id: 'firefox', engine: 'gecko' };

test('antipub : AdGuard par défaut, uBlock Origin ou « aucun » au choix', () => {
  assert.strictEqual(media.normalize({}).adblock, 'adguard');
  assert.strictEqual(media.normalize({ adblock: 'ublock' }).adblock, 'ublock');
  assert.strictEqual(media.normalize({ adblock: 'none' }).adblock, 'none');
  assert.strictEqual(media.normalize({ adblock: '../x' }).adblock, 'adguard');
});

test('antipub : téléchargé tout seul depuis les auteurs, sans témoin, puis mis dans le profil du navigateur d\'Omni', async () => {
  const dir = tmp(), profile = tmp(), n = net(), ready = [];
  const ab = antipub.createAdblock({ dir, fetch: n.fetch, log: () => {}, onReady: x => ready.push(x) });
  assert.strictEqual(await ab.install('adguard', CHROME, profile), '');          // pas encore là : la page s'ouvre quand même
  assert.strictEqual(await ab.prepare('adguard', CHROME), 'loading');
  await ab.wait('adguard', CHROME);
  assert.strictEqual(await ab.prepare('adguard', CHROME), 'ready');
  assert.deepStrictEqual(ready, ['AdGuard']);
  assert.ok(n.asked.every(a => a.credentials === 'omit' && a.url.startsWith('https://')));
  const at = await ab.install('adguard', CHROME, profile);
  assert.strictEqual(at, path.join(profile, 'omni-antipub', 'adguard'));
  assert.ok(fs.existsSync(path.join(at, 'manifest.json')) && fs.existsSync(path.join(at, 'js', 'bg.js')));
  assert.strictEqual(await ab.install('none', CHROME, profile), '');
  assert.ok(!fs.existsSync(at));                                                  // « Aucun » : il est retiré
});

test('antipub Firefox : seulement un fichier signé par Mozilla, posé dans le profil d\'Omni', async () => {
  const dir = tmp(), profile = tmp();
  const ab = antipub.createAdblock({ dir, fetch: net().fetch, log: () => {} });
  await ab.prepare('adguard', FIREFOX);
  await ab.wait('adguard', FIREFOX);
  const file = await ab.install('adguard', FIREFOX, profile);
  assert.strictEqual(file, path.join(profile, 'extensions', 'adguardadblocker@adguard.com.xpi'));
  assert.ok(fs.existsSync(file));
  await ab.install('ublock', FIREFOX, profile);
  assert.ok(!fs.existsSync(file));                                                // un seul antipub à la fois
});

test('antipub : archive piégée, adresse détournée ou redirection ailleurs : rien n\'est gardé', async () => {
  for (const o of [{ entries: [manifest(), { name: '../dehors.js', data: Buffer.from('1') }] }, { asset: 'https://exemple.invalid/chrome-mv3.zip' }]) {
    const ab = antipub.createAdblock({ dir: tmp(), fetch: net(o).fetch, log: () => {} });
    await ab.prepare('adguard', CHROME);
    await ab.wait('adguard', CHROME);
    assert.strictEqual(await ab.prepare('adguard', CHROME), 'error');
    assert.strictEqual(await ab.install('adguard', CHROME, tmp()), '');
  }
  const ab = antipub.createAdblock({ dir: tmp(), fetch: net({ redirect: 'https://exemple.invalid/a.xpi' }).fetch, log: () => {} });
  await ab.prepare('adguard', FIREFOX);
  await ab.wait('adguard', FIREFOX);
  assert.strictEqual(await ab.install('adguard', FIREFOX, tmp()), '');
  for (const bad of ['../a', '/a', 'a/../../b', 'C:\\a', 'a\0b', '']) assert.ok(!antipub.safeName(bad), bad);
});

test('manette PS5 : ce qu\'Omni lit est transmis au format court, et le casque « Chat » est ignoré', () => {
  const state = { pressed: new Array(18).fill(false), axes: [0.511, -0.2, 0, 1], triggers: [0.9, 0.1] };
  state.pressed[0] = true;
  const r = touchpad.relayed(state);
  assert.strictEqual(r.b.length, 18);
  assert.deepStrictEqual([r.b[0], r.b[6], r.b[7]], [true, true, false]);
  assert.deepStrictEqual(r.a, [0.52, -0.2, 0, 1]);
  assert.ok(NOT_A_PAD.test('INZONE H9 II - Chat (Vendor: 054c Product: 0fa8)'));
  assert.ok(!NOT_A_PAD.test('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'));
  const script = mediapad.source({ lang: 'fr' });
  assert.ok(script.includes(JSON.stringify(NOT_A_PAD.source)) && script.includes('__omniPadFeed'));
  new Function(script);
  assert.ok(script.includes("e.key === 'Escape'") && script.includes("t: 'exit'"));   // Échap maintenu ferme la page
});

// Un faux navigateur piloté, pour suivre ce que le service lui demande.
function fakeService(extra) {
  const calls = [], events = [], run = tmp();
  let data = {}, onPilot = null;
  const svc = createMediaService(Object.assign({
    platform: 'linux', flat: null, userData: path.join(run, 'ud'), home: run, env: {},
    exists: async p => p.endsWith('/google-chrome'), exec: async () => ({ code: 1, stdout: '', stderr: '' }), spawn: () => ({ on() {}, unref() {} }), binDirs: [run],
    keys: { send: async () => false, now: async () => null }, log: () => {}, installer: {},
    store: { load: async () => data, save: async () => {}, get data() { return data; }, set data(v) { data = v; } },
    lang: () => 'fr', steamRunning: async () => false, emit: e => events.push(e),
    createPilot: o => {
      onPilot = o.onEvent;
      let on = false;
      return { start: async () => { on = true; calls.push('start'); return { mode: 'pipe' }; }, running: () => on, stop: async () => { on = false; }, close: async () => { on = false; }, media: async () => null, key: async () => true,
        hide: async () => calls.push('hide'), show: async () => calls.push('show'), pad: async s => calls.push(['pad', s]) };
    }
  }, extra || {}));
  return { svc, calls, events, command: (name, value) => onPilot(name, value) };
}

test('Select maintenu : la page reste ouverte et la même plateforme y revient ; la manette transmise est vérifiée', async () => {
  const f = fakeService();
  await f.svc.save({ browser: 'chrome', setup: true });
  const id = (await f.svc.state()).sites.find(s => !s.hidden).id;
  const first = await f.svc.open(id);
  assert.ok(first.ok, first.message);
  assert.ok(f.events.some(e => e.type === 'pilot' && e.on === true));
  f.command('home');
  await new Promise(r => setTimeout(r, 30));
  assert.ok(!f.calls.includes('hide'));   // Linux : la page n'est pas réduite, c'est Omni qui passe devant
  assert.ok(f.events.some(e => e.type === 'home'));
  const again = await f.svc.open(id);
  assert.ok(again.ok && again.resumed, JSON.stringify(again));
  assert.ok(f.calls.includes('show'));
  assert.strictEqual(f.calls.filter(c => c === 'start').length, 1);               // pas de deuxième fenêtre
  await f.svc.pad({ b: [true, 'oui', 1], a: ['x', 9, -9, 0.5], autre: 'non' });
  const sent = f.calls.filter(c => c[0] === 'pad').pop()[1];
  assert.strictEqual(sent.b.length, 18);
  assert.ok(sent.b.every(v => typeof v === 'boolean'));
  assert.ok(sent.a.length === 4 && sent.a.every(v => typeof v === 'number' && Math.abs(v) <= 1));
  assert.deepStrictEqual(Object.keys(sent).sort(), ['a', 'b']);
  await f.svc.close();
});

test('Select maintenu sous Windows : la page est réduite, comme avant', async () => {
  const f = fakeService({ platform: 'win32', exists: async p => /chrome\.exe$/i.test(p), env: { LOCALAPPDATA: tmp(), PROGRAMFILES: tmp() }, powershell: async () => ({ code: 1, stdout: '' }) });
  await f.svc.save({ browser: 'chrome', setup: true });
  const id = (await f.svc.state()).sites.find(s => !s.hidden).id;
  const r = await f.svc.open(id);
  assert.ok(r.ok, r.message);
  f.command('home');
  await new Promise(x => setTimeout(x, 30));
  assert.ok(f.calls.includes('hide'));
  await f.svc.close();
});

test('écran : choix de l\'antipub, « Revenir à la page » au mini lecteur, et relais de la manette', () => {
  const ui = src('renderer/media.js');
  for (const needle of ['mad-', 'mn-show', 'mediaShow', 'mediaPad', 'OmniTouchpad.watch', 'Select (maintenu)', 'uBlock Origin']) assert.ok(ui.includes(needle), needle);
  const preload = src('preload.js'), main = src('main.js');
  for (const n of ['mediaPad', 'mediaShow']) assert.ok(preload.includes(n) && main.includes(n), n);
});
