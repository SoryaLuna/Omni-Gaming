'use strict';
// 1.3.14 : retour de la liste d'essais 1.3.13 : les publicités s'ouvraient dans la fenêtre ordinaire (sites Cloudflare).
// Choix de l'utilisateur : Firefox pour ces sites, avec plus aucune nouvelle fenêtre.
const test = require('node:test');
const assert = require('node:assert');
const EventEmitter = require('events');
const { createMediaService } = require('../src/core/mediaservice');
const { userJs, POPUP_PREFS } = require('../src/core/mediabidi');

const wait = ms => new Promise(r => setTimeout(r, ms));
function service(opts) {
  const o = opts || {};
  const events = [], spawned = [], pilots = [], files = {}, logs = [];
  const store = { data: { setup: true, adblock: 'none', browser: o.browser || 'chrome' }, load: async () => store.data, save: async () => {} };
  const fsp = {
    mkdir: async () => {}, rm: async () => {},
    readFile: async f => { for (const k of Object.keys(files)) if (f === k) return files[k]; throw new Error('absent'); },
    writeFile: async (f, t) => { files[f] = String(t); }
  };
  const make = opt => { const p = { opts: opt, closed: false, start: async () => { opt.launch([], true); return { mode: 'pipe' }; }, close: async () => { p.closed = true; }, running: () => true, show: async () => true, hide: async () => true, pid: () => 9, pad: () => {} }; pilots.push(p); return p; };
  const svc = createMediaService({
    platform: 'win32', userData: 'C:\\omni', home: 'C:\\Users\\x', env: {}, exists: async f => (o.firefox === false ? /chrome\.exe$/i : /(chrome|firefox)\.exe$/i).test(f), exec: async () => ({ code: 0, stdout: '' }),
    spawn: (file, args) => { const c = new EventEmitter(); c.pid = 100 + spawned.length; c.kill = () => {}; spawned.push({ file, args, c }); return c; }, fs: { promises: fsp },
    store, keys: { send: async () => true, now: async () => null }, log: m => logs.push(m), emit: e => events.push(e), lang: () => 'fr',
    createPilot: make, createBidiPilot: make
  });
  const custom = async () => { const st = await svc.addSite('Maison', 'https://exemple.test/'); return st.sites[st.sites.length - 1].id; };
  const flag = async id => { store.data = Object.assign({}, store.data, { per: Object.assign({}, store.data.per, { [id]: { check: true } }) }); };
  const userFile = () => Object.keys(files).filter(f => f.endsWith('user.js')).map(f => files[f]).join('');
  return { svc, events, spawned, pilots, files, logs, custom, flag, userFile, store };
}
const blocked = text => POPUP_PREFS.every(([k, v]) => text.includes('user_pref(' + JSON.stringify(k) + ', ' + JSON.stringify(v) + ');'));

test('pubs : les réglages refusent toute nouvelle fenêtre', () => {
  assert.deepStrictEqual(POPUP_PREFS.slice(0, 2), [['dom.popup_maximum', 0], ['dom.popup_allowed_events', '']]);
  assert.ok(blocked(userJs(POPUP_PREFS)) && !blocked(userJs([])));
});

test('pubs : un site ajouté retenu pour Cloudflare s\'ouvre avec Firefox, même si Chrome est choisi', async () => {
  const s = service();
  const id = await s.custom();
  await s.flag(id);
  const r = await s.svc.open(id);
  assert.ok(r.ok && !r.piloted && r.check);
  assert.strictEqual(r.popups, 'blocked');
  assert.strictEqual(r.browser, 'Firefox');
  const last = s.spawned[s.spawned.length - 1];
  assert.match(last.file, /firefox\.exe$/i);
  assert.ok(last.args.includes('--kiosk') && last.args.includes('https://exemple.test/'));
  assert.ok(blocked(s.userFile()));
  await s.svc.close();
});

test('pubs : la vérification vue dans Chrome rouvre la page dans Firefox', async () => {
  const s = service();
  const id = await s.custom();
  assert.ok((await s.svc.open(id)).ok);
  assert.match(s.spawned[0].file, /chrome\.exe$/i);
  await s.pilots[0].opts.onEvent('check', 'https://exemple.test/film?__cf_chl_tk=SECRET');
  await wait(20);
  assert.ok(s.pilots[0].closed);
  const last = s.spawned[s.spawned.length - 1];
  assert.match(last.file, /firefox\.exe$/i);
  assert.ok(last.args.includes('https://exemple.test/film') && !last.args.join(' ').includes('SECRET'));
  assert.ok(blocked(s.userFile()));
  assert.deepStrictEqual(s.events.find(e => e.type === 'check'), { type: 'check', site: id, name: 'Maison', popups: 'blocked' });
});

test('pubs : un site ajouté dont la manette est éteinte à la main passe aussi par Firefox', async () => {
  const s = service();
  const id = await s.custom();
  await s.svc.setSite(id, { pilot: false });
  const r = await s.svc.open(id);
  assert.ok(r.ok && !r.piloted && !r.check);
  assert.strictEqual(r.popups, 'blocked');
  assert.match(s.spawned[s.spawned.length - 1].file, /firefox\.exe$/i);
  assert.ok(blocked(s.userFile()));
  await s.svc.close();
});

test('pubs : sans Firefox, le site s\'ouvre comme avant et Omni le dit', async () => {
  const s = service({ firefox: false });
  const id = await s.custom();
  await s.flag(id);
  const r = await s.svc.open(id);
  assert.ok(r.ok && !r.piloted);
  assert.strictEqual(r.popups, 'nofox');
  assert.match(s.spawned[s.spawned.length - 1].file, /chrome\.exe$/i);
  await s.svc.close();
});

test('pubs : une plateforme connue retenue pour Cloudflare garde le navigateur choisi et ses fenêtres', async () => {
  const s = service();
  await s.flag('netflix');
  const r = await s.svc.open('netflix');
  assert.strictEqual(r.popups, '');
  assert.match(s.spawned[s.spawned.length - 1].file, /chrome\.exe$/i);
  await s.svc.close();
});

test('pubs : avec la manette ou pour se connecter, Firefox retrouve ses réglages de fenêtres', async () => {
  for (const opts of [undefined, { login: true }]) {
    const s = service({ browser: 'firefox' });
    const id = await s.custom();
    // ce que Firefox a recopié après une fenêtre sans publicités
    const prefs = 'C:\\omni\\multimedia\\firefox\\prefs.js';
    s.files[prefs] = 'user_pref("dom.popup_maximum", 0);\nuser_pref("dom.popup_allowed_events", "");\nuser_pref("autre", 1);\n';
    const r = await s.svc.open(id, opts);
    assert.ok(r.ok);
    assert.strictEqual(r.popups, '');
    assert.strictEqual(s.files[prefs], 'user_pref("autre", 1);\n');
    assert.ok(!s.userFile().includes('dom.popup'));
    await s.svc.close();
  }
});
