'use strict';
// 1.1.4 : jeux retirés du disque, désinstallation par Omni, DLC au choix.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { methods: watch } = require('../src/core/service-watch');
const { methods: unin } = require('../src/core/service-uninstall');
const dlc = require('../src/core/dlc');

function fakeDisk(paths, folders) {
  const set = new Set(paths);
  const err = () => { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; };
  return {
    gameStat: async p => { if (p === 'DENIED') { const e = new Error('EPERM'); e.code = 'EPERM'; throw e; } return set.has(p) ? {} : err(); },
    gameReaddir: async d => (folders && folders[d]) || ['fichier.dat']
  };
}
function svc(games, disk, extra) {
  const events = [];
  return Object.assign({
    library: { games }, clock: () => 100000, log() {}, emit: (n, p) => events.push(p.reason), persist: async () => {},
    _steamDir: async () => null, _localInstalls: async () => new Map(), _flushShortcuts: async () => {}, events
  }, disk, watch, extra || {});
}
const game = (title, launcher, installPath, more) => ({ id: title, title, sources: [Object.assign({ launcher, externalId: title === 'S' ? '620' : title, installed: true, installPath }, more)] });

test('1.1.4 : un jeu dont le dossier a disparu repasse à « à installer », un disque débranché ne change rien', async () => {
  const gone = game('A', 'GOG', 'D:\\Jeux\\A', { omniInstalled: 'gogdl' });
  const unplugged = game('B', 'GOG', 'E:\\Jeux\\B');
  const kept = game('C', 'GOG', 'D:\\Jeux\\C');
  const manual = game('D', 'GOG', 'D:\\Jeux\\Perdu', { installedManual: true });
  const s = svc([gone, unplugged, kept, manual], fakeDisk(['D:\\', 'D:\\Jeux\\C']));
  assert.equal(await s.checkRemovedInstalls(true), 1);
  assert.equal(gone.sources[0].installed, false);
  assert.equal(gone.sources[0].installPath, '');
  assert.equal(gone.sources[0].omniInstalled, undefined);
  assert.equal(unplugged.sources[0].installed, true);
  assert.equal(kept.sources[0].installed, true);
  assert.equal(manual.sources[0].installed, true);
  assert.deepEqual(s.events, ['uninstall']);
});

test('1.1.4 : dossier resté vide, fiche Steam effacée, accès refusé', async () => {
  const empty = game('E', 'Epic', 'D:\\Jeux\\E');
  const steam = game('S', 'Steam', 'D:\\Lib\\steamapps\\common\\S', { detectedBy: 'steam-manifest' });
  const exeGone = game('F', 'Ubisoft', 'D:\\Jeux\\F', { exe: 'D:\\Jeux\\F\\f.exe' });
  const exeThere = game('G', 'Ubisoft', 'D:\\Jeux\\G', { exe: 'D:\\Jeux\\G\\g.exe' });
  const s = svc([empty, steam, exeGone, exeThere], fakeDisk(['D:\\', 'D:\\Jeux\\E', 'D:\\Lib\\steamapps\\common\\S', 'D:\\Jeux\\F', 'D:\\Jeux\\G', 'D:\\Jeux\\G\\g.exe'], { 'D:\\Jeux\\E': [] }));
  assert.equal(await s.checkRemovedInstalls(true), 3);
  assert.deepEqual([empty, steam, exeGone, exeThere].map(g => g.sources[0].installed), [false, false, false, true]);
  // un refus d'accès n'est pas une désinstallation
  const locked = game('H', 'Xbox', '/x/H');
  const s2 = svc([locked], { gameStat: async () => { const e = new Error('EPERM'); e.code = 'EPERM'; throw e; }, gameReaddir: async () => { throw new Error('EPERM'); } });
  assert.equal(await s2.checkRemovedInstalls(true), 0);
  assert.equal(locked.sources[0].installed, true);
});

test('1.1.4 : un jeu Steam installé hors d\'Omni passe à « installé », pas un dossier vide', async () => {
  const a = game('S', 'Steam', '', {}); a.sources[0].installed = false;
  const b = game('T', 'Epic', '', {}); b.sources[0].installed = false;
  const found = new Map([['Steam\u0000620', { installPath: '/g/S', detectedBy: 'steam-manifest' }], ['Epic\u0000T', { installPath: '/g/T' }]]);
  const s = svc([a, b], fakeDisk(['/g/S', '/g/T'], { '/g/T': [] }), { _localInstalls: async () => found });
  assert.equal(await s.checkRemovedInstalls(true), 1);
  assert.equal(a.sources[0].installed, true);
  assert.equal(b.sources[0].installed, false);
});

test('1.1.4 : jeu Steam installé par Omni désinstallé par Omni, sinon les deux choix', async () => {
  const gone = [];
  const make = () => Object.assign({
    platform: 'win32', log() {}, runningList: () => [], persist: async () => {}, emit() {},
    winUninstall: { exists: async () => true, exec: async () => ({ code: 0 }) }, _steamDir: async () => 'C:\\Steam',
    steamdl: { toolReady: async () => true, aurelia: { status: async () => ({ loggedIn: true }), uninstall: async id => gone.push(id) } }
  }, unin);
  const s = make();
  const byOmni = { id: 'x', title: 'X' }, src = { launcher: 'Steam', externalId: '620', installed: true, installPath: 'D:\\L\\x', omniSteam: true };
  const plan = await s._planFor(byOmni, src);
  assert.deepEqual([plan.kind, plan.viaOmni], ['aurelia', true]);
  const other = { launcher: 'Steam', externalId: '70', installed: true, installPath: 'D:\\L\\y' };
  const p2 = await s._planFor(byOmni, other);
  assert.deepEqual([p2.kind, p2.omni], ['steam', true]);
  const r = await s._uninstallConfirmed(byOmni, other, 'aurelia');
  assert.equal(r.ok, true);
  assert.deepEqual(gone, ['70']);
  assert.equal(other.installed, false);
});

test('1.1.4 : DLC bonus reconnus', () => {
  for (const n of ['Official Soundtrack', 'Digital Artbook', 'Fonds d\'écran', 'Wallpapers Pack', 'Strategy Guide']) assert.equal(dlc.isBonus(n), true, n);
  for (const n of ['Blood and Wine', 'Season Pass', 'The Frozen Wilds']) assert.equal(dlc.isBonus(n), false, n);
});
