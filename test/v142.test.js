'use strict';
// 1.4.2 : les roues du téléphone reçues sur le PC sans doublons, et l'antipub / le Multimédia partagés avec Android.
// L'application Android elle-même est vérifiée dans android003.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ps = require('../src/core/phonesync');
const wheels = require('../src/core/phonewheels');
const cardbox = require('../src/core/cardbox');
const blocages = require('../android/blocages');
const P = require('../android/web/core');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const memory = data => JSON.stringify({ base: 0, data, settings: { duree: 4 } });
const names = saved => [...wheels.parseData(JSON.parse(saved).data).keys()];
const items = (saved, name) => wheels.parseData(JSON.parse(saved).data).get(name);
const PC = memory('=== Soirée ===\nFilm\nBalade\n');
const phone = (id, name, list) => ({ id, name, items: list });

test('1.4.2 roues du téléphone : ajoutées une fois, jamais en double', () => {
  const first = wheels.merge(PC, '', [phone('r1', 'Repas', ['Pizza', 'Sushi'])], 'téléphone');
  assert.equal(first.added, 1);
  assert.deepEqual(names(first.saved), ['Soirée', 'Repas']);
  assert.deepEqual(JSON.parse(first.saved).settings, { duree: 4 }, 'les réglages de la roue restent');
  const again = wheels.merge(first.saved, first.savedLinks, [phone('r1', 'Repas', ['Pizza', 'Sushi'])], 'téléphone');
  assert.equal(again.changed, false);
  assert.equal(again.saved, first.saved);
  // la même roue faite à la main des deux côtés (ordre et majuscules différents) : rien n'est ajouté
  const same = wheels.merge(PC, '', [phone('r2', 'soirée', ['balade', 'FILM'])], 'téléphone');
  assert.equal(same.changed, false);
  assert.equal(same.links.r2, 'Soirée');
});

test('1.4.2 roues du téléphone : même nom mais autres choix, le PC garde la sienne', () => {
  const r = wheels.merge(PC, '', [phone('r3', 'Soirée', ['Jeu'])], 'téléphone');
  assert.deepEqual(names(r.saved), ['Soirée', 'Soirée (téléphone)']);
  assert.deepEqual(items(r.saved, 'Soirée'), ['Film', 'Balade']);
});

test('1.4.2 roues du téléphone : modifications dans les deux sens, et rien n\'est supprimé sur le PC', () => {
  const a = wheels.merge(PC, '', [phone('r1', 'Repas', ['Pizza'])], 'téléphone');
  const b = wheels.merge(a.saved, a.savedLinks, [phone('r1', 'Repas', ['Pizza', 'Tacos'])], 'téléphone');
  assert.equal(b.updated, 1);
  assert.deepEqual(names(b.saved), ['Soirée', 'Repas']);
  assert.deepEqual(items(b.saved, 'Repas'), ['Pizza', 'Tacos']);
  const edited = memory('=== Soirée ===\nFilm\nBalade\n=== Repas ===\nPizza\nRamen\n');
  const c = wheels.merge(edited, b.savedLinks, [phone('r1', 'Repas', ['Pizza', 'Tacos'])], 'téléphone');
  assert.equal(c.changed, false);
  assert.deepEqual(c.updates, { r1: ['Pizza', 'Ramen'] });
  const deletedOnPc = wheels.merge(PC, b.savedLinks, [phone('r1', 'Repas', ['Pizza', 'Tacos'])], 'téléphone');
  assert.equal(deletedOnPc.changed, false, 'supprimée sur le PC : elle ne revient pas');
  const nothingFromPhone = wheels.merge(b.saved, b.savedLinks, [], 'téléphone');
  assert.equal(nothingFromPhone.saved, b.saved, 'supprimée sur le téléphone : elle reste sur le PC');
});

test('1.4.2 roues du téléphone : un envoi mal fait ne casse rien', () => {
  assert.deepEqual(wheels.clean([null, phone('../x', 'A', ['1']), phone('a', '', ['1']), phone('b', 'B', []), phone('c', 'Ma bibliothèque', ['1'])]), []);
  assert.deepEqual(wheels.clean([phone('d', '=== N\nom ===', ['=== Piège ===', 'x\ny', 3])]), [{ id: 'd', name: 'N om', items: ['x y'] }]);
  const unknown = wheels.merge('{"data":42}', '', [phone('e', 'E', ['1'])]);
  assert.equal(unknown.changed, false);
  assert.equal(unknown.saved, '{"data":42}', 'forme inconnue : on ne réécrit pas');
  const old = wheels.merge('=== Vieille ===\nX\n', '', [phone('f', 'F', ['1'])]);
  assert.deepEqual(names(old.saved), ['Vieille', 'F']);
});

test('1.4.2 la réponse au téléphone dit quelle roue du PC vient de quelle roue', () => {
  const p = ps.pack({ games: [], userCats: [], wheels: [], cards: cardbox.empty(), version: '1.4.2', links: { r1: 'Repas' }, updates: { r1: ['A'] } });
  assert.deepEqual(p.wheelLinks, { r1: 'Repas' });
  assert.deepEqual(p.wheelUpdates, { r1: ['A'] });
  assert.match(read('src/main.js'), /mergeWheels\(demand\.wheels\)[\s\S]+mergeWheels\(data\.wheels\)/, 'par le QR code et par fichier');
});

test('1.4.2 antipub : les règles à coller dans uBlock Origin', () => {
  assert.deepEqual(P.blockFilters('https://www.pub.example/merci?utm_source=regie&jeton=abc'), {
    host: 'pub.example', filters: ['||pub.example^$popup,third-party', '||pub.example^*utm_source=regie$document']
  });
  assert.deepEqual(P.blockFilters('pub.example').filters, ['||pub.example^$popup,third-party', '||pub.example^$document']);
  for (const bad of ['', 'deux mots', 'javascript:alert(1)', 'https://localhost/x', 'file:///etc/passwd']) assert.equal(P.blockFilters(bad), null, bad);
  assert.equal(blocages.build(''), 'window.OMNI_BLOCAGES = [];\n');
});

test('1.4.2 Multimédia : ordre, masquage et ouverture de chaque carte', () => {
  const platforms = [{ id: 'netflix', name: 'Netflix', pkg: 'n', url: 'https://n.example/' }, { id: 'youtube', name: 'YouTube', pkg: 'y', url: 'https://y.example/' }, { id: 'hbo', name: 'HBO', pkg: 'h', url: 'https://h.example/' }];
  const list = P.mediaList(platforms, { hidden: ['hbo'], custom: [{ name: 'PC', url: 'https://pc.example/' }] }, [{ name: 'Tel', url: 'https://tel.example/' }], { order: ['youtube', 'netflix'], open: { netflix: 'firefox' } });
  assert.deepEqual(list.map(x => x.key), ['youtube', 'netflix', 'hbo', 'pc:https://pc.example/', 'tel:https://tel.example/']);
  assert.deepEqual(list.map(x => x.shown), [true, true, false, true, true]);
  assert.deepEqual(list.map(x => x.open), ['firefox', 'firefox', 'app', 'firefox', 'firefox']);
});

test('1.4.2 les roues sont lues et écrites dans le même rangement que la page de la roue (un cadre dans une page d\'Omni)', () => {
  const main = read('src/main.js');
  assert.match(main, /loadFile\(path\.join\(__dirname, 'renderer', 'roue-porte\.html'\)\)[\s\S]{0,200}mainFrame\.frames/);
  assert.ok(!/loadURL\([^)]*roue\/vide\.html/.test(main), 'ouverte directement, la page aurait un autre rangement');
  const porte = read('src/renderer/roue-porte.html');
  assert.match(porte, /<iframe src="omni-roue:\/\/app\/renderer\/roue\/vide\.html">/);
  assert.match(porte, /frame-src omni-roue:/);
});
