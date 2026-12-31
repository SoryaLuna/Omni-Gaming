'use strict';
// Omni Android 0.0.3 : la Roue des choix du PC en version téléphone (avec la synchronisation sans doublons), les filtres en menus,
// le booster du PC et le choix du navigateur. L'application elle-même n'est essayée sur aucun vrai téléphone ici.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ps = require('../src/core/phonesync');
const wheels = require('../src/core/phonewheels');
const cardbox = require('../src/core/cardbox');
const page = require('../android/roue-page');
const P = require('../android/web/core');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const box = data => JSON.stringify({ base: '', data, settings: null });
const parse = saved => (saved ? wheels.parseData(JSON.parse(saved).data) : new Map());
const names = saved => [...parse(saved).keys()].sort();
const items = (saved, name) => parse(saved).get(name);
const retouch = (holder, a, b) => { const x = JSON.parse(holder.saved); x.data = x.data.replace(a, b); holder.saved = JSON.stringify(x); };

// Un PC et un téléphone qui échangent comme le fait app.js : d'abord recevoir, puis envoyer.
function pair(pcData) {
  let n = 0;
  const makeId = () => 'r-' + (++n);
  const pc = { saved: box(pcData), links: '' };
  const phone = { saved: '', memory: {} };
  const turn = send => {
    let sent = [];
    if (send) { const r = P.wheelList(phone.saved, phone.memory, makeId); phone.memory = r.memory; sent = r.list; }
    const m = wheels.merge(pc.saved, pc.links, P.demand(P.emptyCards(), '0.0.3', sent, !send).wheels, 'téléphone');
    pc.saved = m.saved;
    pc.links = m.savedLinks;
    const pack = ps.pack({ games: [], userCats: [], wheels: ps.parseWheels(pc.saved), cards: cardbox.empty(), version: '1.4.2', links: m.links, updates: m.updates });
    const a = P.applyWheels(phone.saved, phone.memory, JSON.parse(JSON.stringify(pack)), makeId);
    phone.saved = a.saved;
    phone.memory = a.memory;
    return a;
  };
  return { pc, phone, sync() { turn(false); for (let i = 0; i < 2; i++) if (!turn(true).added) break; } };
}

test('Android 0.0.3 roue : les roues du PC arrivent, celles du téléphone repartent, sans doublon', () => {
  const t = pair('=== Soirée ===\nFilm\nBalade\n');
  t.sync();
  assert.deepEqual(names(t.phone.saved), ['Soirée']);
  t.phone.saved = box('=== Soirée ===\nFilm\nBalade\n=== Repas ===\nPizza\nSushi\n=== Ma bibliothèque ===\nUn jeu\n');
  for (let i = 0; i < 3; i++) t.sync();
  assert.deepEqual(names(t.pc.saved), ['Repas', 'Soirée'], 'la roue de la bibliothèque n\'est pas envoyée');
  assert.deepEqual(names(t.phone.saved), ['Ma bibliothèque', 'Repas', 'Soirée']);
});

test('Android 0.0.3 roue : modifier, renommer et supprimer, d\'un côté ou de l\'autre', () => {
  const t = pair('=== Soirée ===\nFilm\nBalade\n');
  t.sync();
  retouch(t.phone, 'Balade', 'Cinéma'); t.sync();
  assert.deepEqual(items(t.pc.saved, 'Soirée'), ['Film', 'Cinéma'], 'modifiée sur le téléphone');
  retouch(t.pc, 'Film', 'Jeu'); t.sync();
  assert.deepEqual(items(t.phone.saved, 'Soirée'), ['Jeu', 'Cinéma'], 'modifiée sur le PC');
  retouch(t.phone, '=== Soirée ===', '=== Dehors ==='); t.sync(); t.sync();
  assert.deepEqual(names(t.phone.saved), ['Dehors']);
  assert.ok(names(t.pc.saved).includes('Dehors'), 'le nouveau nom arrive sur le PC');
  const t2 = pair('=== Sorties ===\nParc\n');
  t2.sync();
  retouch(t2.pc, '=== Sorties ===', '=== Week-end ==='); t2.sync();
  assert.deepEqual(names(t2.phone.saved), ['Week-end'], 'renommée sur le PC : pas de doublon');
  t2.phone.saved = box(''); t2.phone.saved = box('=== Autre ===\nX\n'); t2.sync(); t2.sync();
  assert.deepEqual(names(t2.phone.saved), ['Autre'], 'supprimée sur le téléphone : elle ne revient pas');
  assert.deepEqual(names(t2.pc.saved), ['Autre', 'Week-end'], 'le PC la garde');
});

test('Android 0.0.3 roue : même nom mais autres choix, chacun garde les siens ; rien n\'est effacé sur le téléphone', () => {
  const t = pair('=== Films ===\nA\nB\n');
  t.phone.saved = box('=== Films ===\nC\nD\n');
  for (let i = 0; i < 3; i++) t.sync();
  assert.deepEqual(items(t.pc.saved, 'Films'), ['A', 'B']);
  const all = names(t.phone.saved).map(n => items(t.phone.saved, n).join());
  assert.ok(all.includes('C,D'), 'la roue faite sur le téléphone est toujours là');
  assert.equal(all.length, new Set(all).size, 'aucun doublon');
  const unknown = P.applyWheels('{"data":42}', {}, { wheels: [{ name: 'X', items: ['1'] }] }, () => 'r-1');
  assert.equal(unknown.saved, '{"data":42}', 'forme inconnue : on ne réécrit pas');
});

test('Android 0.0.3 roue : les roues créées avec la 0.0.2 sont gardées', () => {
  const r = P.adoptWheels('', {}, [{ id: 'r1', name: 'Repas', items: ['Pizza'], pcName: 'Repas' }, { id: 'r2', name: 'Jeux', items: ['Dames'] }]);
  assert.equal(r.changed, true);
  assert.deepEqual(names(r.saved), ['Jeux', 'Repas']);
  assert.deepEqual(P.wheelList(r.saved, r.memory, () => 'neuf').list.map(w => w.id), ['r1', 'r2']);
});

test('Android 0.0.3 la page de la roue est celle du PC, en version téléphone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-roue-'));
  page.build(dir);
  const html = fs.readFileSync(path.join(dir, 'renderer', 'roue', 'roue.html'), 'utf8');
  assert.ok(/<script data-omni src="bibliotheque\.js"><\/script>\s*<script src="roue-mobile\.js"><\/script>/.test(html), 'les réglages Android viennent après le pont d\'Omni');
  for (const f of page.WHEEL.concat('roue-mobile.js')) assert.ok(fs.existsSync(path.join(dir, 'renderer', 'roue', f)), f);
  for (const f of page.SHARED) assert.ok(fs.existsSync(path.join(dir, 'shared', f)), f);
  assert.match(read('src/renderer/roue/omni-pre.js'), /'mobile'/);
  // une image ou un fichier enregistré depuis la roue garde ses octets (jamais « [object …] »)
  assert.match(read('android/web/roue.js'), /new Blob\(\[m\.content == null \? '' : m\.content\]\)/);
  assert.ok(!read('android/web/roue-mobile.js').includes('String(content)'));
  for (const name of ['saveBlob', 'wsWrite', 'downloadFile', 'renderShare']) assert.ok(html.includes('function ' + name + '('), name + ' existe toujours dans la page de la roue');
  assert.match(read('android/web/index.html'), /frame-src 'self'/);
  assert.match(read('android/java/io/github/soryaluna/omnigaming/MainActivity.java'), /setDomStorageEnabled\(true\)/, 'sans cela la roue ne garde rien');
});

test('Android 0.0.3 cartes : menus « Montrer » et « Trier par »', () => {
  const slot = (title, owned, rarity) => ({ title, owned, best: rarity || '', counts: rarity ? { [rarity]: 1 } : {}, total: owned ? 1 : 0, launchers: ['Steam'], last: '' });
  const all = [slot('B', true, 'rare'), slot('A', false), slot('C', true, 'omni')];
  assert.equal(P.showCards(all, 'all', 'name').length, 3);
  assert.deepEqual(P.showCards(all, 'got', 'name').map(x => x.title), ['B', 'C']);
  assert.deepEqual(P.showCards(all, 'miss', 'name').map(x => x.title), ['A']);
  assert.deepEqual(P.showCards(all, 'r:omni', 'name').map(x => x.title), ['C']);
  assert.ok(P.SORTS.length >= 3);
});

test('Android 0.0.3 l\'application : version, navigateurs, fichiers mis dans l\'APK, aucune liste privée dans les sources', () => {
  const manifest = read('android/AndroidManifest.xml');
  assert.match(manifest, /android:versionName="\d+\.\d+\.\d+(\.\d+)?"/);   // le numéro exact est vérifié par le test le plus récent
  for (const pkg of ['org.mozilla.firefox', 'com.brave.browser']) assert.ok(manifest.includes('<package android:name="' + pkg + '"'), pkg);
  const media = read('android/web/media.js');
  assert.match(media, /prefs\(\)\.browser\] \? prefs\(\)\.browser : 'firefox'/, 'Firefox par défaut');
  const html = read('android/web/index.html'), build = read('android/construire-apk.sh');
  for (const [, script] of html.matchAll(/<script src="([^"]+)"/g)) assert.ok(build.includes(script), script + ' est copié ou fabriqué par la construction');
  assert.match(build, /roue-page\.js/);
  for (const f of ['ui.js', 'roue.js', 'roue-mobile.js', 'cards.js', 'media.js', 'app.js', 'app.css', 'core.js']) assert.ok(!read('android/web/' + f).includes('\r'), f + ' : LF');
  assert.ok(!fs.readdirSync(path.join(ROOT, 'android')).some(f => /\.txt$/.test(f)), 'la liste des blocages reste hors des sources');
});
