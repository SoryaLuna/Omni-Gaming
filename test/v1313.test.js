'use strict';
// 1.3.13 : retours de la liste d'essais 1.3.12 (petit freez de la roue, manette après « maintenir Select » sur un autre écran, Cloudflare).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const between = (text, from, to) => {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  assert.ok(a >= 0 && b > a, 'repère introuvable : ' + from);
  return text.slice(a, b);
};

// La recherche de doublons d'origine (roue.html) et celle d'Omni (omni.js), dans le même bac à sable.
function dupSandbox(database, skipImports) {
  const html = read('src/renderer/roue/roue.html'), omni = read('src/renderer/roue/omni.js');
  const parse = html.slice(html.indexOf('function parseOptions(e) {'));
  const ctx = vm.createContext({ setTimeout, clearTimeout, JSON });
  vm.runInContext(`
    var wheelsDatabase = ${JSON.stringify(database)};
    var norm = e => e.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().trim();
    var lastSeg = e => e.split(" / ").pop(), wheelNames = () => Object.keys(wheelsDatabase), commitCurrentWheel = () => {};
    var isSpinning = false, chain = null, window = {}, dupT = 0, root = { classList: { contains: () => false } };
  `, ctx);
  vm.runInContext(parse.slice(0, parse.indexOf('\n}\n') + 3), ctx);
  vm.runInContext(between(html, 'let dupSkipImp', 'function checkDups()'), ctx);
  vm.runInContext('var checkDups = () => {}; var original = findDups; dupSkipImp = ' + !!skipImports + ';', ctx);
  vm.runInContext(between(omni, '// ---------- recherche des doublons', '// ---------- sons plus doux') + '\nclearTimeout(dupWait);', ctx);
  return ctx;
}

// Des roues tirées au hasard (graine fixe) : séries, chiffres romains, fautes de frappe, débuts communs, articles, doublons entre roues.
function randomDatabase(seed) {
  let s = seed;
  const rnd = n => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % n; };
  const words = ['dark', 'souls', 'star', 'wars', 'the', 'final', 'fantasy', 'le', 'monde', 'de', 'nemo', 'portal', 'half', 'life', 'ii', 'iii', 'x', '2', '3', '2077', 'edition', 'remastered', 'hades', 'hadès', 'celeste', 'doom', 'eternal', '&', 'and', 'a', 'x4'];
  const typo = name => { const i = rnd(name.length), c = 'abcdeft'[rnd(7)]; return rnd(2) ? name.slice(0, i) + c + name.slice(i + 1) : name.slice(0, i) + name.slice(i + 1); };
  const db = {}, seen = [];
  const make = () => {
    if (seen.length && rnd(5) === 0) return typo(seen[rnd(seen.length)]);
    if (seen.length && rnd(8) === 0) return seen[rnd(seen.length)];
    if (seen.length && rnd(8) === 0) return seen[rnd(seen.length)] + ' ' + words[rnd(words.length)];
    return Array.from({ length: 1 + rnd(4) }, () => words[rnd(words.length)]).join(' ');
  };
  for (const wheel of ['Ma première roue', 'Importation / A', 'Jeux / B', 'Films']) {
    db[wheel] = Array.from({ length: 20 + rnd(60) }, () => { const n = make(); seen.push(n); return n; }).filter(n => n.trim());
  }
  db['Toutes'] = ['Films', 'B'];   // une roue de roues : ignorée par les deux
  return db;
}
const plain = r => JSON.stringify(r, (k, v) => (v && v.words && v.key ? [v.name, v.w] : v));

test('roue : la recherche de doublons d\'Omni donne exactement le résultat de celle d\'origine', () => {
  let near = 0, prefix = 0, series = 0, exact = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const ctx = dupSandbox(randomDatabase(seed), seed % 3 === 0);
    const before = vm.runInContext('original()', ctx), after = vm.runInContext('findDups()', ctx);
    assert.equal(plain(after), plain(before), 'graine ' + seed);
    near += after.near.length; prefix += after.prefix.length; series += after.series.length; exact += after.exact.length;
  }
  assert.ok(near > 50 && prefix > 50 && series > 50 && exact > 50, 'les essais couvrent les quatre cas');
});

test('roue : les doublons ne sont cherchés qu\'au repos, et pas derrière un booster', () => {
  const omni = read('src/renderer/roue/omni.js');
  const part = between(omni, '// ---------- recherche des doublons', '// ---------- sons plus doux');
  assert.match(part, /!isSpinning && !chain && !\(window\.OmniBooster && window\.OmniBooster\.isOpen\(\)\)/);
  assert.match(part, /omni-booster-only'\)\) return/);
  assert.match(part, /if \(!atRest\(\)\) \{ dupWait = setTimeout\(look, 1500\); return; \}/);
});

test('roue : les lignes hors de l\'écran de « Ma bibliothèque » ne sont pas mises en page, sauf la ligne choisie', () => {
  const css = read('src/renderer/roue/omni.css');
  assert.match(css, /\.lrow\[data-i\]:not\(:focus-within\):not\(\.over\) \{ content-visibility: auto; contain-intrinsic-size: auto 2\.35rem; \}/);
  assert.match(css, /\.lrow\[data-i\] \{ min-height: 2\.35rem; box-sizing: border-box; \}/);
});

const { EventEmitter } = require('events');
const { createPadHold } = require('../src/core/padhold');

test('manette : après « Select », Omni la garde jusqu\'au retour, à la fermeture ou à un passage ailleurs', () => {
  let t = 1000;
  const changes = [];
  const h = createPadHold({ now: () => t, change: on => changes.push(on) });
  h.media({ type: 'pilot', on: true });
  assert.ok(!h.held());
  h.media({ type: 'home' });
  t += 500; h.blur();                       // Omni est encore en train de revenir devant : on garde
  assert.ok(h.held());
  t += 2500; h.blur();                      // puis l'utilisateur passe ailleurs
  assert.ok(!h.held());
  for (const ev of [{ type: 'show' }, { type: 'closed' }, { type: 'timer' }, { type: 'mine' }, { type: 'pilot', on: false }, { type: 'plain', on: false }]) {
    h.media({ type: 'home' }); h.media(ev);
    assert.ok(!h.held(), ev.type);
  }
  h.media({ type: 'home' }); h.media({ type: 'playing' }); h.media({ type: 'plain', on: true });
  assert.ok(h.held(), 'le reste ne la rend pas');
  h.release(); h.release();
  assert.deepStrictEqual(changes, [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false], 'un changement à la fois');
});

test('manette : la page prêtée se tait, et un clic à la souris la lui rend', () => {
  const pad = read('src/core/mediapad.js');
  assert.match(pad, /typeof m\.away === 'boolean'\) \{ lent = m\.away; return; \}/);
  assert.match(pad, /if \(lent \|\| now < away\)/);
  assert.match(pad, /e\.isTrusted && e\.pointerType === 'mouse'\) \{ lent = false; away = 0; send\(\{ t: 'mine' \}\)/);
  for (const f of ['src/core/mediapilot.js', 'src/core/mediabidi.js']) assert.match(read(f), /c\.t === 'mine'\) emit\('mine', ''\)/, f);
  assert.match(read('src/core/mediapilot.js'), /m\.t === 'mine'/);
  const main = read('src/main.js');
  assert.match(main, /padHold\.media\(ev\)/);
  assert.match(main, /Emulation\.setFocusEmulationEnabled/);
  assert.match(main, /focused: windowFront\(\) \|\| padHold\.held\(\)/);
});

const { createMediaService } = require('../src/core/mediaservice');
function service(extra) {
  const events = [], fed = [], raised = [], pilots = [];
  const store = { data: { setup: true, adblock: 'none', browser: 'chrome' }, load: async () => store.data, save: async () => {} };
  const svc = createMediaService(Object.assign({
    platform: 'win32', userData: 'C:\\omni', home: 'C:\\Users\\x', env: {}, exists: async f => /chrome\.exe$/i.test(f), exec: async () => ({ code: 0, stdout: '' }),
    spawn: () => { const c = new EventEmitter(); c.pid = 77; c.kill = () => {}; return c; }, fs: { promises: { mkdir: async () => {}, readFile: async () => { throw new Error('absent'); }, writeFile: async () => {}, rm: async () => {} } },
    store, keys: { send: async () => true, now: async () => null }, log: () => {}, emit: e => events.push(e), lang: () => 'fr', raise: pid => raised.push(pid),
    createPilot: o => { const p = { o, start: async () => { o.launch([], true); return { mode: 'pipe' }; }, close: async () => {}, hide: async () => true, show: async () => true, running: () => true, pid: () => 88, pad: s => fed.push(s) }; pilots.push(p); return p; }
  }, extra || {}));
  return { svc, events, fed, raised, pilots };
}

test('manette : la page pilotée reçoit « prêtée / rendue », et son clic à la souris est annoncé', async () => {
  const s = service();
  assert.ok((await s.svc.open('netflix')).ok);
  s.svc.hold(true); s.svc.hold(false);
  assert.deepStrictEqual(s.fed, [{ away: true }, { away: false }]);
  await s.pilots[0].o.onEvent('mine', '');
  assert.ok(s.events.some(e => e.type === 'mine'));
});

test('manette : « A » retrouve aussi une fenêtre ordinaire', async () => {
  const s = service();
  assert.strictEqual((await s.svc.show()).ok, false, 'rien d\'ouvert');
  assert.ok((await s.svc.open('netflix', { login: true })).ok);
  assert.ok((await s.svc.show()).ok);
  assert.deepStrictEqual(s.raised, [77]);
  assert.ok(s.events.some(e => e.type === 'show'));
});

test('Windows : l\'assistant dit aussi si la page est bien revenue devant', async () => {
  const { createWinFront, SCRIPT } = require('../src/core/winfront');
  assert.ok(/^[\x00-\x7f]*$/.test(SCRIPT) && SCRIPT.includes("('p' + $done)") && SCRIPT.includes("WriteLine('pko'); continue"));
  const logs = [], after = [];
  const child = new EventEmitter();
  child.stdin = Object.assign(new EventEmitter(), { write: () => {}, end: () => {} });
  child.stdout = new EventEmitter();
  const f = createWinFront({ dir: 'C:\\omni', fs: { writeFile: async () => {} }, spawn: () => child, handle: () => Buffer.from([1, 0, 0, 0]), log: m => logs.push(m), after: ok => after.push(ok), later: () => 0 });
  await f.raise(4321);
  child.stdout.emit('data', 'pok\r\npko\r\nok\r\n');
  assert.deepStrictEqual(logs.map(l => l.replace(/^Fenêtre : /, '')), ['page remise devant : oui.', 'page remise devant : non.', 'Omni Gaming mis devant : oui.']);
  assert.deepStrictEqual(after, [true], 'la réponse pour la page ne ramène pas Omni');
});

test('Cloudflare : le site est retenu même après un redémarrage, et « Utiliser la manette » permet de réessayer', async () => {
  const media = require('../src/core/media');
  assert.deepStrictEqual(media.normalize({ per: { netflix: { check: true }, spotify: { check: 'oui' } } }).per, { netflix: { check: true } });
  let st = media.siteList(media.normalize({ per: { netflix: { check: true } } })).find(x => x.id === 'netflix');
  assert.ok(st.check && !st.pilot);
  const s = service();
  await s.svc.setSite('netflix', {});
  assert.ok((await s.svc.open('netflix')).ok);
  await s.pilots[0].o.onEvent('check', 'https://www.netflix.com/');
  st = (await s.svc.state()).sites.find(x => x.id === 'netflix');
  assert.ok(st.check && !st.pilot);
  st = (await s.svc.setSite('netflix', { pilot: true })).sites.find(x => x.id === 'netflix');
  assert.ok(!st.check && st.pilot);
});

test('Cloudflare : la vérification qui revient à la page suivante change de fenêtre tout de suite', async () => {
  let t = 100000;
  const s = service({ clock: () => t });
  assert.ok((await s.svc.open('netflix')).ok);
  const ev = s.pilots[0].o.onEvent;
  const page = async (seen, after) => { await ev('ready', ''); if (seen) await ev('checking', 'https://www.netflix.com/'); t += after; };
  // une vérification qui passe toute seule, puis une autre plus tard : rien ne change
  await page(true, 1000); await ev('passed', ''); t += 9000; await page(true, 1000);
  // elle passe en rechargeant la page : la page suivante n'en a plus, on oublie
  await page(false, 9000); await page(true, 4000);
  assert.ok(!s.events.some(e => e.type === 'check'));
  // elle revient sur la page suivante : c'est la boucle
  await page(true, 100);
  assert.strictEqual(s.events.filter(e => e.type === 'check').length, 1);
  assert.match(read('src/core/mediapad.js'), /send\(\{ t: 'checking' \}\)/);
  assert.match(read('src/core/mediapad.js'), /send\(\{ t: 'passed' \}\)/);
  for (const f of ['src/core/mediapilot.js', 'src/core/mediabidi.js']) assert.match(read(f), /c\.t === 'checking'\) \{/, f);
});
