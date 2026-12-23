'use strict';
// 1.1.3 : gestionnaire de téléchargements (pause, reprise, coupure, mémoire, ordre), mises à jour et DLC.
const test = require('node:test');
const assert = require('node:assert');
const { Installer } = require('../src/core/installer');
const dlc = require('../src/core/dlc');
const epic = require('../src/core/epic');
const gog = require('../src/core/gog');

const tick = () => new Promise(r => setImmediate(r));
function fake() {
  const runs = [];
  const runner = async (job) => {
    let end;
    const done = new Promise(r => { end = r; });
    const run = { job: Object.assign({}, job), end, cancel: () => end({ code: 1, canceled: true, tail: '' }) };
    runs.push(run);
    return { done, cancel: run.cancel };
  };
  return { runs, runners: { Epic: runner, GOG: runner } };
}
const spec = (appId, extra) => Object.assign({ launcher: 'Epic', appId, title: appId, gameId: appId, index: 0, base: 'D:\\Omni Games\\Epic' }, extra);

test('pause puis reprise : la tâche garde sa place et repart avec les mêmes informations', async () => {
  const f = fake();
  const ins = new Installer({ runners: f.runners });
  const a = ins.enqueue(spec('a', { dlc: true }));
  await tick();
  assert.ok(ins.pause(a.id));
  await tick(); await tick();
  assert.strictEqual(a.state, 'paused');
  assert.ok(ins.has('Epic', 'a'), 'en pause = toujours dans la file');
  assert.ok(ins.resume(a.id));
  await tick();
  assert.strictEqual(a.state, 'running');
  assert.strictEqual(f.runs.length, 2);
  assert.strictEqual(f.runs[1].job.dlc, true);
  ins.cancel(a.id);
});

test('coupure d\'Internet : nouvel essai tout seul, puis en pause (jamais perdu)', async () => {
  const f = fake();
  const ins = new Installer({ runners: f.runners, retryMs: [5] });
  const a = ins.enqueue(spec('a'));
  await tick();
  f.runs[0].end({ code: 1, canceled: false, tail: 'Connection error: getaddrinfo failed' });
  await tick(); await tick();
  assert.strictEqual(a.state, 'waiting');
  await new Promise(r => setTimeout(r, 40));
  assert.strictEqual(f.runs.length, 2, 'réessayé tout seul');
  f.runs[1].end({ code: 1, canceled: false, tail: 'Connection error' });
  await tick(); await tick();
  assert.strictEqual(a.state, 'paused');
});

test('la file est gardée à la fermeture et reprend au démarrage ; « reprendre au démarrage » désactivé : en pause', async () => {
  const f = fake();
  let saved = [];
  const ins = new Installer({ runners: f.runners, save: l => { saved = l; } });
  ins.enqueue(spec('a', { mode: 'update' }));
  ins.enqueue(spec('b'));
  await tick();
  ins.shutdown();
  await tick(); await tick();
  assert.deepStrictEqual(saved.map(j => [j.appId, j.state, j.mode]), [['a', 'waiting', 'update'], ['b', 'waiting', 'install']]);
  const f2 = fake();
  const again = new Installer({ runners: f2.runners });
  assert.strictEqual(again.restore(saved, true), 2);
  await tick();
  assert.deepStrictEqual(again.jobs.map(j => j.state), ['running', 'waiting']);
  assert.strictEqual(f2.runs[0].job.mode, 'update');
  const paused = new Installer({ runners: fake().runners });
  paused.restore(saved, false);
  assert.deepStrictEqual(paused.jobs.map(j => j.state), ['paused', 'paused']);
  again.shutdown();
});

test('« Passer en premier » met la tâche devant les autres en attente ; notification à la fin', async () => {
  const f = fake();
  const ended = [];
  const ins = new Installer({ runners: f.runners, onEnd: j => ended.push(j.appId + ':' + j.state) });
  ins.enqueue(spec('a')); ins.enqueue(spec('b'));
  const c = ins.enqueue(spec('c'));
  assert.ok(ins.first(c.id));
  await tick();
  f.runs[0].end({ code: 0 });
  await tick(); await tick();
  assert.strictEqual(f.runs[1].job.appId, 'c');
  assert.deepStrictEqual(ended, ['a:done']);
  ins.shutdown();
});

test('mises à jour Epic : lecture du tableau de Legendary', () => {
  const tsv = 'App name\tApp title\tInstalled version\tAvailable version\tUpdate available\tInstall size\tInstall path\tPlatform\nA\tJeu A\t1\t2\tTrue\t1\tD:\\a\tWindows\nB\tJeu B\t1\t1\tFalse\t1\tD:\\b\tWindows\n';
  assert.deepStrictEqual(epic.parseUpdatesTsv(tsv), [{ appName: 'A', update: true }, { appName: 'B', update: false }]);
  assert.deepStrictEqual(epic.parseUpdatesTsv(''), []);
});

test('GOG : le numéro de version du jeu est lu (pour les mises à jour)', () => {
  assert.strictEqual(gog.parseInfo({ size: {}, buildId: '5612' }, '').buildId, '5612');
  assert.strictEqual(gog.parseInfo({ size: {} }, '').buildId, undefined);
});

const res = body => ({ ok: true, json: async () => body });

test('DLC Steam : possédé / non possédé ; inconnu sans connexion', async () => {
  const fetch = async url => url.includes('appdetails')
    ? res({ 10: { success: true, data: { dlc: [11, 12] } } })
    : res({ response: { store_items: [{ appid: 11, name: 'Un' }, { appid: 12, name: 'Deux' }] } });
  const mine = await dlc.steam(fetch, '10', 'fr', new Set(['12']));
  assert.deepStrictEqual(dlc.sort(mine).map(x => [x.name, x.owned]), [['Deux', true], ['Un', false]]);
  assert.strictEqual(mine[0].url, 'https://store.steampowered.com/app/11/');
  assert.deepStrictEqual((await dlc.steam(fetch, '10', 'fr', null)).map(x => x.owned), [null, null]);
});

test('DLC Epic : liste du jeu et droits du compte, lus dans les fichiers de Legendary (installé ou pas)', async () => {
  const files = { 'App1.json': { metadata: { dlcItemList: [{ id: 'x', title: 'Pack', entitlementName: 'e1' }, { id: 'y', title: 'Suite', entitlementName: 'e2' }] } }, 'entitlements.json': [{ entitlementName: 'e2' }] };
  const read = async f => { const n = f.split(/[\\/]/).pop(); if (!files[n]) throw new Error('absent'); return JSON.stringify(files[n]); };
  assert.deepStrictEqual((await dlc.epic('/c', 'App1', read)).map(x => [x.name, x.owned]), [['Pack', false], ['Suite', true]]);
  assert.strictEqual(await dlc.epic('/c', 'Autre', read), null);
  assert.strictEqual(await dlc.epic('/c', '../x', read), null);
});

test('DLC GOG : liste publique, droits lus avec le compte', async () => {
  const fetch = async url => url.includes('expanded_dlcs')
    ? res({ expanded_dlcs: [{ id: 5, title: 'Extension', links: { product_card: 'https://www.gog.com/game/x' } }, { id: 6, title: 'Autre', links: { product_card: 'http://exemple' } }] })
    : res({ owned: [5] });
  const out = await dlc.gog(fetch, '1', 'jeton');
  assert.deepStrictEqual(out.map(x => x.owned), [true, false]);
  assert.match(out[1].url, /^https:\/\/www\.gog\.com\/games\?query=/);
});

test('Omni : vérifier et réparer un jeu GOG installé par Omni (avec DLC), puis « à jour »', async () => {
  const fsp = require('fs/promises');
  const os = require('os');
  const path = require('path');
  const lib = require('../src/core/library');
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-dl-'));
  const started = [];
  const notes = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    queueFile: new JsonFile(path.join(dir, 'file.json'), () => ({ items: [] })), notify: (t, x) => notes.push([t, x]),
    platform: 'win32', log: () => {}, emit: () => {}, fileExists: async () => true, spawnDetached: async () => {}, installProbeMs: 0,
    gog: { toolReady: async () => true, gogdl: {
      info: async () => ({ buildId: '20', lang: 'fr-FR', languages: ['fr-FR'] }),
      startInstall: async (id, base, appLang, onProgress, extra) => { let end; const done = new Promise(r => { end = r; }); started.push({ id, base, extra, end }); return { done, cancel: () => end({ code: 1, canceled: true }) }; }
    } }
  });
  await svc.init();
  svc.library.games.push({ id: 'g1', title: 'Jeu', sources: [{ launcher: 'GOG', externalId: '7', installed: true, omniInstalled: 'gogdl', installPath: 'D:\\Omni Games\\GOG\\Jeu', gogBuild: '10' }] });
  const up = await svc.checkUpdates();
  assert.strictEqual(up.count, 1);
  assert.deepStrictEqual(svc.pendingUpdates().map(u => u.title), ['Jeu']);
  assert.ok((await svc.maintain('g1', 0, 'repair', { dlc: true })).ok);
  await tick();
  assert.deepStrictEqual(started[0].extra, { mode: 'repair', dlc: true, lang: 'fr-FR', workers: 0 });
  assert.strictEqual(started[0].base, 'D:\\Omni Games\\GOG\\Jeu');
  assert.strictEqual((await svc.maintain('g1', 0, 'update')).ok, false, 'déjà dans la file');
  started[0].end({ code: 0 });
  await svc.installer.idle();
  const src = svc.library.games[0].sources[0];
  assert.strictEqual(src.gogBuild, '20');
  assert.strictEqual(src.updateAvailable, undefined);
  assert.strictEqual(src.dlc, true);
  assert.deepStrictEqual(notes, [['Les fichiers de « {} » sont vérifiés.', 'Jeu']]);
});
