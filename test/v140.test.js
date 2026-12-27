'use strict';
// 1.4.0 : plateformes masquées réaffichables (demandé), YouTube sans coupure (retour d'essai), et les points de l'audit d'avant publication.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const EventEmitter = require('events');
const media = require('../src/core/media');
const { createMediaService } = require('../src/core/mediaservice');
const { POPUP_PREFS } = require('../src/core/mediabidi');

const wait = ms => new Promise(r => setTimeout(r, ms));
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const exe = x => x.file.replace(/.*[\\/]/, '');

function service(opts) {
  const o = opts || {}, win = o.platform !== 'linux';
  const events = [], spawned = [], pilots = [], files = {}, logs = [], fed = [];
  const store = { data: Object.assign({ setup: true, adblock: 'none', browser: 'chrome' }, o.data), load: async () => store.data, save: async () => {} };
  const make = opt => {
    const p = {
      opts: opt, closed: false, running: () => !p.closed, show: async () => true, hide: async () => true, pid: () => 9, pad: s => fed.push(s),
      start: async () => { opt.launch([], true); if (o.slow) await wait(o.slow); return { mode: 'pipe' }; },
      close: async () => { p.closed = true; }
    };
    pilots.push(p);
    return p;
  };
  const svc = createMediaService({
    platform: win ? 'win32' : 'linux', userData: win ? 'C:\\omni' : '/omni', home: win ? 'C:\\Users\\x' : '/home/x', env: {}, binDirs: ['/usr/bin'],
    exists: async f => (o.firefox === false ? /chrome(\.exe)?$/i : /(chrome|firefox)(\.exe)?$/i).test(f),
    exec: async () => { if (!o.stubborn) { const s = spawned.filter(x => !x.piped).at(-1); if (s) s.c.emit('exit'); } return { code: 0, stdout: '' }; },   // Windows : la fenêtre obéit à la demande de fermeture
    spawn: (file, args, sp) => { const c = new EventEmitter(); c.pid = 100 + spawned.length; c.kill = () => { if (!o.stubborn) c.emit('exit'); }; spawned.push({ file, args, c, piped: Array.isArray(sp && sp.stdio) }); return c; },
    fs: { promises: {
      mkdir: async () => {}, rm: async f => { delete files[f]; }, access: async f => { if (!(f in files)) throw new Error('absent'); },
      readFile: async f => { if (f in files) return files[f]; throw new Error('absent'); }, writeFile: async (f, t) => { files[f] = t; }
    } },
    store, keys: { send: async () => true, now: async () => null }, log: m => logs.push(m), emit: e => events.push(e), lang: () => 'fr', leaveWait: 60,
    iconFetch: o.iconFetch, createPilot: make, createBidiPilot: make
  });
  const add = async (name, url) => { await wait(2); return (await svc.addSite(name, url)).sites.find(x => x.name === name).id; };   // un numéro par milliseconde
  return { svc, events, spawned, pilots, files, logs, fed, store, add };
}

// ---------- YouTube ----------
test('YouTube : reconnu à son adresse, et rien d\'autre', () => {
  for (const u of ['https://www.youtube.com/', 'https://youtube.com', 'https://m.youtube.com/watch?v=x', 'https://music.youtube.com/', 'https://youtu.be/x', 'https://www.youtubekids.com/']) assert.ok(media.cutsPiloted(u), u);
  for (const u of ['https://pasyoutube.com/', 'https://youtube.com.exemple.fr/', 'https://www.twitch.tv/', 'https://exemple.fr/?u=youtube.com', '']) assert.ok(!media.cutsPiloted(u), u);
});

test('YouTube : fenêtre ordinaire par défaut, avec Firefox s\'il est là ; « Utiliser la manette » permet de réessayer', async () => {
  const s = service();
  const id = await s.add('YouTube', 'https://www.youtube.com');
  const site = async () => (await s.svc.state()).sites.find(x => x.id === id);
  assert.deepStrictEqual([(await site()).pilot, (await site()).strict], [false, true]);
  let r = await s.svc.open(id);
  assert.ok(r.ok && !r.piloted && r.cuts, JSON.stringify(r));
  assert.strictEqual(exe(s.spawned.at(-1)), 'firefox.exe');
  assert.ok(!s.spawned.at(-1).args.join(' ').includes('remote-debugging'), 'aucun programme ne commande la page');
  await s.svc.close();
  await s.svc.setSite(id, { pilot: true });
  assert.strictEqual((await site()).pilot, true);
  assert.strictEqual(media.normalize(JSON.parse(JSON.stringify(s.store.data))).per[id].pilot, true, 'le choix est gardé sur le disque');
  r = await s.svc.open(id);
  assert.ok(r.ok && r.piloted && !r.cuts);
  await s.svc.close();
  await s.svc.setSite(id, { pilot: false });
  assert.strictEqual((await site()).pilot, false);
});

test('YouTube : sans Firefox, le navigateur habituel, et les autres sites gardent la manette', async () => {
  const s = service({ firefox: false });
  const yt = await s.add('YouTube', 'https://www.youtube.com'), other = await s.add('Maison', 'https://exemple.test/');
  const r = await s.svc.open(yt);
  assert.ok(r.ok && !r.piloted && r.cuts && r.popups === 'nofox' && r.browser === 'Google Chrome');
  await s.svc.close();
  assert.ok((await s.svc.open(other)).piloted);
  await s.svc.setSite(other, { pilot: true });
  assert.ok(!(s.store.data.per[other] || {}).pilot, 'rien à garder : c\'est déjà la règle');
  await s.svc.close();
  for (const f of ['media', 'mediapad', 'mediapilot', 'mediabidi', 'mediaservice']) assert.ok(!/navigator\.webdriver|AutomationControlled|dom\.webdriver/i.test(src('core/' + f + '.js')), 'Omni ne cache pas au site que la page est commandée : ' + f);
});

// ---------- plateformes masquées ----------
test('masquées : retrouvées une par une ou toutes ; leurs logos ne sont demandés que si on les affiche', async () => {
  const asked = [];
  const s = service({ iconFetch: async url => { asked.push(new URL(url).hostname); return { ok: false, status: 404, url }; } });
  await s.svc.setSite('netflix', { hidden: true });
  await s.svc.setSite('hbo', { hidden: true });
  await s.svc.icons(false);
  assert.ok(asked.some(h => /spotify/.test(h)) && !asked.some(h => /netflix/.test(h)));
  await s.svc.icons(true);
  assert.ok(asked.some(h => /netflix/.test(h)));
  const hidden = st => st.sites.filter(x => x.hidden).map(x => x.id);
  assert.deepStrictEqual(hidden(await s.svc.state()), ['netflix', 'hbo']);
  assert.deepStrictEqual(hidden(await s.svc.setSite('netflix', { hidden: false })), ['hbo']);
  assert.deepStrictEqual(hidden(await s.svc.save({ hidden: [] })), []);
});

// La page, avec juste ce qu'il faut de navigateur : des objets à la place des éléments.
function page(state) {
  const all = [];
  const el = (tag, attrs, ...kids) => {
    const n = { tag, attrs: attrs || {}, kids: [], isConnected: true, focus() { doc.activeElement = n; }, addEventListener() {}, classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, contains: () => true };
    n.id = n.attrs.id || '';
    for (const k of kids.flat(4)) if (k !== null && k !== undefined && k !== false) n.kids.push(k);
    n.appendChild = k => { n.kids.push(k); return k; };
    n.querySelector = q => find(n, q)[0] || null;
    return n;
  };
  const text = n => (typeof n === 'object' ? n.kids.map(text).join('') : String(n));
  const walk = (n, f) => { if (typeof n !== 'object') return; f(n); n.kids.forEach(k => walk(k, f)); };
  const match = (n, q) => (q.startsWith('#') ? n.id === q.slice(1) : q.startsWith('.') ? String(n.attrs.class || '').split(' ').includes(q.slice(1)) : n.tag === q);
  const find = (root, q) => { const parts = q.split(' '); let list = [root]; for (const p of parts) { const next = []; list.forEach(r => r.kids.forEach(k => walk(k, n => { if (match(n, p)) next.push(n); }))); list = next; } return list; };
  const box = el('div', { id: 'media-page' });
  const doc = { activeElement: null, hidden: false, hasFocus: () => true, documentElement: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } }, getElementById: id => find(box, '#' + id)[0] || null, querySelector: q => find(box, q)[0] || null, querySelectorAll: () => [] };
  const calls = [], toasts = [], modals = [];
  let st = state;
  const act = {
    mediaState: () => st, mediaIcons: () => ({ ok: true, icons: {} }), mediaNow: () => ({ ok: true, now: null }),
    mediaSite: (id, patch) => { st = Object.assign({}, st, { sites: st.sites.map(s => (s.id === id ? Object.assign({}, s, patch) : s)) }); return st; },
    mediaSave: patch => { st = Object.assign({}, st, { sites: st.sites.map(s => Object.assign({}, s, { hidden: (patch.hidden || []).includes(s.id) })) }); return st; },
    mediaOpen: () => page.answer
  };
  const app = {
    h: el, S: { console: false }, icon: () => 'i', clear: n => { n.kids = []; }, toast: m => { if (m) toasts.push(m); }, showView() {},
    call: async (name, ...a) => { calls.push([name].concat(a)); return act[name] ? act[name](...a) : { ok: true }; },
    openModal: m => { modals.push(m); return { modal: el('div'), close() {} }; }, switchRow: (id, title, text2) => el('div', { id }, title, text2), confirmModal: async () => true, setRow: (t, d, c) => el('div', {}, t, d, c)
  };
  const win = { LudoApp: app, api: {}, addEventListener() {} };
  vm.runInNewContext(src('renderer/media.js'), { window: win, document: doc, navigator: {}, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, console, Map, Date, performance: { now: () => 0 } });
  const click = id => { const n = doc.getElementById(id); assert.ok(n, 'bouton absent : ' + id); return n.attrs.onclick(); };
  return { media: win.OmniMedia, box, doc, find: q => find(box, q), text, click, calls, toasts, modals };
}
const site = (id, name, more) => Object.assign({ id, name, url: 'https://' + id + '.test/', color: '#333', custom: false, fav: false, hidden: false, home: true, browser: '', pilot: true, check: false, strict: false }, more);
const BROWSERS = [{ id: 'chrome', name: 'Google Chrome', pilot: true, drm: true }, { id: 'firefox', name: 'Firefox', pilot: true, drm: true }];
const stateOf = (sites, more) => Object.assign({ ok: true, platform: 'win32', padMouse: true, setup: true, browser: 'chrome', last: '', ranked: false, browsers: BROWSERS, installable: [], sites, open: '', piloted: false, playing: null, adblock: { choice: 'none', status: 'off' }, timer: { minutes: 0, left: 0 }, test: null }, more);

test('masquées : le bouton n\'apparaît que s\'il y en a, montre les vignettes, et la sélection n\'est jamais perdue', async () => {
  const p = page(stateOf([site('netflix', 'Netflix', { hidden: true }), site('hbo', 'HBO Max', { hidden: true }), site('spotify', 'Spotify')]));
  p.media.build(p.box, () => {});
  await wait(5);
  const label = () => { const b = p.doc.getElementById('media-off-toggle'); return b ? p.text(b) : ''; };
  assert.strictEqual(label(), 'Afficher les masquées (2)');
  assert.strictEqual(p.find('.media-tile').length, 1);
  p.click('media-off-toggle');
  await wait(5);
  assert.strictEqual(label(), 'Ne plus afficher les masquées');
  assert.deepStrictEqual(p.find('.off').map(n => n.attrs['data-site']), ['netflix', 'hbo']);
  assert.strictEqual(p.doc.activeElement.id, 'media-show-netflix');
  assert.ok(p.calls.some(c => c[0] === 'mediaIcons' && c[1] === true));
  assert.ok(!p.doc.getElementById('media-fav-netflix') && p.doc.getElementById('media-set-netflix'), 'masquée : « Réafficher » et « Réglages » seulement');
  await p.click('media-show-netflix');
  assert.strictEqual(p.doc.activeElement.id, 'media-show-hbo');
  assert.match(p.toasts.at(-1), /Netflix est de retour/);
  await p.click('media-show-hbo');
  assert.strictEqual(p.doc.activeElement.id, 'media-open-hbo');
  assert.strictEqual(label(), '', 'plus rien de masqué : plus de bouton');
});

test('vignettes et messages : le navigateur qui ouvrira vraiment, et un seul message', async () => {
  const p = page(stateOf([site('cyt', 'YouTube', { custom: true, pilot: false, strict: true }), site('cfl', 'Flux', { custom: true, pilot: false, check: true }), site('netflix', 'Netflix')]));
  p.media.build(p.box, () => {});
  await wait(5);
  const sub = id => p.text(p.find('.media-tile').find(n => n.attrs['data-site'] === id).querySelector('.media-sub'));
  assert.strictEqual(sub('cyt'), 'Firefox · souris à la manette');
  assert.strictEqual(sub('netflix'), 'Google Chrome · manette');
  const card = p.media.optionsCard(), rows = p.text(card);
  assert.ok(/YouTubeS'ouvre avec Firefox, parce que/.test(rows) && /NetflixManette active/.test(rows), rows.slice(0, 400));
  assert.ok(p.doc.getElementById('media-firefox-terms'), 'les conditions de Firefox sont annoncées dès qu\'un site passe par lui');
  const say = async (id, answer) => { p.toasts.length = 0; page.answer = Object.assign({ ok: true, piloted: false, browser: 'Firefox', noPad: true, pad: null }, answer); await p.media.open(id); return p.toasts.slice(); };
  for (const [id, answer, re] of [
    ['cyt', { cuts: true, popups: 'blocked' }, /pas coupées.*stick gauche/], ['cyt', { cuts: true, popups: 'nofox' }, /Installe Firefox pour y garder l'antipub/],
    ['cfl', { check: true, popups: 'blocked' }, /Cloudflare.*Firefox, qui bloque/], ['cfl', { check: true, popups: 'nofox' }, /Cloudflare.*Installe Firefox/], ['cfl', { popups: 'blocked' }, /publicités surgissantes sont bloquées/],
    ['cfl', { adWaiting: true, popups: 'blocked' }, /en cours de téléchargement/], ['netflix', { login: true }, /Connecte-toi/], ['netflix', { byDesk: true }, /Ton bureau a choisi/]
  ]) { const got = await say(id, answer); assert.strictEqual(got.length, 1, JSON.stringify(got)); assert.match(got[0], re); }
  assert.deepStrictEqual(await say('netflix', { piloted: true, noPad: false, browser: 'Google Chrome' }), []);
});

// ---------- audit ----------
test('« Se connecter » ouvre le même navigateur que la page, sinon la connexion ne servirait à rien', async () => {
  const s = service();
  const id = await s.add('Maison', 'https://exemple.test/');
  for (const pilot of [true, false]) {
    await s.svc.setSite(id, { pilot });
    await s.svc.open(id); const page = exe(s.spawned.at(-1)); await s.svc.close();
    const r = await s.svc.open(id, { login: true }); const login = exe(s.spawned.at(-1)); await s.svc.close();
    assert.ok(r.ok && r.login);
    assert.strictEqual(login, page);
    assert.strictEqual(page, pilot ? 'chrome.exe' : 'firefox.exe');
  }
  const user = Object.keys(s.files).find(f => /user\.js$/.test(f));
  await s.svc.open(id, { login: true });
  assert.ok(!POPUP_PREFS.some(([k]) => String(s.files[user]).includes(k)), 'la connexion peut ouvrir une fenêtre (« Continuer avec Google »)');
  await s.svc.close();
});

test('page sans la manette encore ouverte : la suivante prend sa place ; une fenêtre de connexion n\'est jamais fermée', async () => {
  for (const platform of ['win32', 'linux']) {
    const s = service({ platform });
    const id = await s.add('Maison', 'https://exemple.test/');
    await s.svc.setSite(id, { pilot: false });
    await s.svc.open(id);
    s.events.length = 0;
    const r = await s.svc.open('spotify');
    assert.ok(r.ok && r.piloted, platform);
    assert.ok(!s.events.some(e => e.type === 'closed'), 'Omni ne passe pas devant la nouvelle page');
    assert.strictEqual(s.svc._plain(), null);
    await s.svc.close();
    await s.svc.open('netflix', { login: true });
    const no = await s.svc.open('spotify');
    assert.ok(!no.ok && /fenêtre de connexion/.test(no.message));
    assert.ok(s.svc._plain());
    await s.svc.close();
  }
  const s = service({ stubborn: true });   // la fenêtre refuse de se fermer : le message le dit, sans rien casser
  const id = await s.add('Maison', 'https://exemple.test/');
  await s.svc.setSite(id, { pilot: false });
  await s.svc.open(id);
  const r = await s.svc.open('spotify');
  assert.ok(!r.ok && /ferme-la/.test(r.message));
  s.spawned.at(-1).c.emit('exit');
  assert.ok(s.events.some(e => e.type === 'closed'), 'fermée plus tard par la personne : Omni revient');
});

test('AdGuard dans Firefox sans la manette : réglé une fois, puis la page s\'ouvre sans aucun lien', async () => {
  const xpi = require('../src/core/zip').createZip([
    { name: 'manifest.json', data: Buffer.from(JSON.stringify({ manifest_version: 2, name: 'x', version: '5.6.2', browser_specific_settings: { gecko: { id: 'adguardadblocker@adguard.com' } } })) },
    { name: 'META-INF/mozilla.rsa', data: Buffer.from('x') }]);
  const adFetch = async url => (url.includes('addons.mozilla.org') ? { ok: true, status: 200, url, arrayBuffer: async () => xpi.buffer.slice(xpi.byteOffset, xpi.byteOffset + xpi.length) } : { ok: false, status: 404, url });
  for (const tuned of ['ok', 'cases refusées']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-v140-'));
    try {
      const disk = createReal(root, adFetch, tuned);
      const id = await disk.add('Maison', 'https://exemple.test/');
      await disk.svc.setSite(id, { pilot: false });
      for (let i = 0; i < 100 && (await disk.svc.state()).adblock.status !== 'ready'; i++) await wait(10);
      const r = await disk.svc.open(id);
      assert.ok(r.ok && !r.piloted && r.popups === 'blocked', JSON.stringify(r));
      assert.strictEqual(disk.pilots.length, 1, 'un Firefox relié à Omni, le temps des réglages');
      assert.ok(disk.pilots[0].opts.tune && disk.pilots[0].opts.tune.hello && disk.pilots[0].opts.url === '' && disk.pilots[0].closed);
      assert.ok(!disk.spawned.at(-1).args.join(' ').includes('remote-debugging') && disk.spawned.at(-1).args.includes('https://exemple.test/'));
      const prof = path.dirname(find(root, 'omni-antipub.json'));
      assert.strictEqual(!!JSON.parse(fs.readFileSync(path.join(prof, 'omni-antipub.json'), 'utf8')).done, tuned === 'ok');
      assert.ok(fs.readFileSync(path.join(prof, 'user.js'), 'utf8').includes('dom.popup_maximum'), 'la page, elle, refuse les nouvelles fenêtres');
      await disk.svc.close();
      await disk.svc.open(id);
      assert.strictEqual(disk.pilots.length, tuned === 'ok' ? 1 : 2, 'déjà réglé : la page s\'ouvre tout de suite');
      await disk.svc.close();
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
});
const find = (dir, name) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { const f = find(p, name); if (f) return f; } else if (e.name === name) return p; } return ''; };
function createReal(root, adFetch, tuned) {   // le même service, avec un vrai dossier
  const spawned = [], pilots = [];
  const store = { data: { setup: true, adblock: 'adguard', browser: 'chrome' }, load: async () => store.data, save: async () => {} };
  const make = opt => { const p = { opts: opt, closed: false, start: async () => { opt.launch(['--remote-debugging-port=0'], true); setTimeout(() => opt.onEvent('tuned', tuned), 5); return { mode: 'port' }; }, close: async () => { p.closed = true; } }; pilots.push(p); return p; };
  const svc = createMediaService({
    platform: 'linux', userData: path.join(root, 'ud'), home: root, env: {}, binDirs: ['/usr/bin'], exists: async f => /^\/usr\/bin\/(google-chrome|firefox)$/.test(f), exec: async () => ({ code: 0, stdout: '' }),
    spawn: (file, args) => { const c = new EventEmitter(); c.pid = 7; c.kill = () => c.emit('exit'); spawned.push({ file, args, c }); return c; },
    store, keys: { send: async () => true, now: async () => null }, log: () => {}, emit: () => {}, lang: () => 'fr', adFetch, createPilot: make, createBidiPilot: make, tuneWait: 400
  });
  return { svc, spawned, pilots, add: async (name, url) => (await svc.addSite(name, url)).sites.find(x => x.name === name).id };
}

test('un réglage changé pendant l\'ouverture d\'une page n\'est pas oublié', async () => {
  const s = service({ slow: 60 });
  const opening = s.svc.open('netflix');
  await wait(20);
  await s.svc.setSite('spotify', { fav: true });
  await s.svc.setSite('hbo', { hidden: true });
  assert.ok((await opening).ok);
  const st = await s.svc.state();
  assert.ok(st.sites.find(x => x.id === 'spotify').fav && st.sites.find(x => x.id === 'hbo').hidden && st.last === 'netflix');
  await s.svc.close();
});

test('page rechargée pendant qu\'Omni garde la manette : elle se tait encore ; pas de deuxième page pendant la bascule Cloudflare', async () => {
  const s = service();
  await s.svc.open('netflix');
  s.svc.hold(true);
  await s.pilots[0].opts.onEvent('ready', '');
  assert.deepStrictEqual(s.fed, [{ away: true }, { away: true }]);
  s.svc.hold(false);
  await s.pilots[0].opts.onEvent('ready', '');
  assert.deepStrictEqual(s.fed.slice(2), [{ away: false }]);
  const id = await s.add('Maison', 'https://exemple.test/');
  await s.svc.open(id);
  const before = s.spawned.length;
  const move = s.pilots.at(-1).opts.onEvent('check', 'https://exemple.test/');
  const other = await s.svc.open('spotify');
  await move;
  assert.ok(!other.ok && /en train de s'ouvrir/.test(other.message));
  assert.strictEqual(s.spawned.length, before + 1);
  assert.strictEqual(exe(s.spawned.at(-1)), 'firefox.exe');
  assert.ok((await s.svc.open('spotify')).ok, 'ensuite, tout marche');
  await s.svc.close();
});

test('anglais : « Il y a 3 mois », avec sa majuscule, est traduit lui aussi', () => {
  const i18n = require('../src/shared/i18n');
  i18n.register('en-US', require('../src/shared/lang-en'));
  const say = t => i18n.tr(t, 'en-US');
  assert.deepStrictEqual(['Il y a 12 mois', 'Il y a 1 mois', 'Il y a 3 jours', 'Il y a 1 jour', 'Il y a 5 h', 'Il y a 20 min', 'Il y a 2 ans', 'À l\'instant'].map(say),
    ['12 months ago', '1 month ago', '3 days ago', '1 day ago', '5 h ago', '20 min ago', '2 years ago', 'Just now']);
});
