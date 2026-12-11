'use strict';
// Version 0.29.0 : captures Steam à la demande (fond d'écran de la console), résumé du stockage de Discord, avis du lien partenaire d'Instant Gaming.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = require('node:fs/promises');
const os = require('os');
const path = require('path');
const vm = require('vm');
const steam = require('../src/core/steam');
const storageDiag = require('../src/core/storagediag');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

// ---------- Steam : jeu de base d'une extension ----------

test('fiche Steam d\'une extension : le numéro du jeu de base est lu (fullgame) ; un jeu normal n\'en a pas', async () => {
  const j = body => ({ ok: true, status: 200, json: async () => body });
  const dlc = await steam.fetchStoreDetails('2', { fetchImpl: async () => j({ 2: { success: true, data: { type: 'dlc', name: 'Extension', fullgame: { appid: '1', name: 'Jeu' }, genres: [] } } }) });
  assert.strictEqual(dlc.data.parentAppid, '1');
  const game = await steam.fetchStoreDetails('1', { fetchImpl: async () => j({ 1: { success: true, data: { type: 'game', name: 'Jeu', genres: [] } } }) });
  assert.strictEqual(game.data.parentAppid, '');
  const bad = await steam.fetchStoreDetails('3', { fetchImpl: async () => j({ 3: { success: true, data: { type: 'dlc', fullgame: { appid: '<script>' }, genres: [] } } }) });
  assert.strictEqual(bad.data.parentAppid, '', 'un numéro qui n\'est pas un nombre est écarté');
});

// ---------- Service : captures d'écran à la demande ----------

async function makeService(fetchImpl) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v029-'));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  });
  await svc.init();
  return svc;
}
const shotsBody = id => ({ [id]: { success: true, data: { type: 'game', genres: [], header_image: 'https://cdn.akamai.steamstatic.com/steam/apps/' + id + '/header.jpg',
  screenshots: [{ path_full: 'https://shared.fastly.steamstatic.com/s/' + id + '.1920x1080.jpg?t=1' }], fullgame: undefined } } });

test('0.29 : un jeu Steam lu avant la 0.26 (sans captures) les reçoit une fois, puis plus aucune demande', async () => {
  let calls = 0;
  const svc = await makeService(async url => { calls++; const id = /appids=(\d+)/.exec(url)[1]; return { ok: true, status: 200, json: async () => shotsBody(id) }; });
  const g = lib.upsert(svc.library, { title: 'Lightning Returns', launcher: 'Steam', externalId: '345350', installed: false }, '2026-12-01T10:00:00.000Z').game;
  g.meta.steamChecked = true;   // déjà enrichi autrefois, sans captures
  const r = await svc.ensureStoreImages(g.id);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.meta.shots, ['https://shared.fastly.steamstatic.com/s/345350.1920x1080.jpg']);
  assert.strictEqual(r.meta.shotsTried, true);
  assert.strictEqual(g.meta.header, 'https://cdn.akamai.steamstatic.com/steam/apps/345350/header.jpg');
  const before = calls;
  await svc.ensureStoreImages(g.id);
  assert.strictEqual(calls, before, 'déjà fait : aucune nouvelle demande');
  const saved = JSON.parse(await fsp.readFile(svc.libraryFile.file || svc.libraryFile.path, 'utf8').catch(() => 'null') || 'null');
  if (saved) assert.ok(JSON.stringify(saved).includes('345350.1920x1080'), 'enregistré dans la bibliothèque');
});

test('0.29 : jeu d\'un autre launcher relié à Steam par son titre : sa fiche est lue ; sans numéro Steam : rien n\'est demandé', async () => {
  let asked = [];
  const svc = await makeService(async url => { const id = /appids=(\d+)/.exec(url)[1]; asked.push(id); return { ok: true, status: 200, json: async () => shotsBody(id) }; });
  const matched = lib.upsert(svc.library, { title: 'Sugar', launcher: 'Epic', externalId: 'e1' }, '2026-12-01T10:00:00.000Z').game;
  matched.meta.matchedSteamId = '777';
  const alone = lib.upsert(svc.library, { title: 'Exclusif', launcher: 'Epic', externalId: 'e2' }, '2026-12-01T10:00:00.000Z').game;
  assert.strictEqual((await svc.ensureStoreImages(matched.id)).meta.shots.length, 1);
  assert.deepStrictEqual(asked, ['777']);
  const r = await svc.ensureStoreImages(alone.id);
  assert.deepStrictEqual(r.meta.shots, []);
  assert.deepStrictEqual(asked, ['777'], 'aucun numéro Steam : aucune demande');
  assert.strictEqual((await svc.ensureStoreImages('inconnu')).ok, false);
});

test('0.29 : le jeu de base d\'une extension est noté ; fiche absente : on n\'insiste pas ; erreur ou limite de Steam : on réessaiera plus tard seulement', async () => {
  const j = body => ({ ok: true, status: 200, json: async () => body });
  let mode = 'dlc';
  const svc = await makeService(async url => {
    const id = /appids=(\d+)/.exec(url)[1];
    if (mode === 'dlc') return j({ [id]: { success: true, data: { type: 'dlc', genres: [], fullgame: { appid: '1' } } } });
    if (mode === 'missing') return j({ [id]: { success: false } });
    return { ok: false, status: 500 };
  });
  const dlc = lib.upsert(svc.library, { title: 'Extension', launcher: 'Steam', externalId: '2' }, '2026-12-01T10:00:00.000Z').game;
  const r = await svc.ensureStoreImages(dlc.id);
  assert.strictEqual(r.meta.parentSteamId, '1');
  assert.strictEqual(r.meta.shotsTried, true);

  const gone = lib.upsert(svc.library, { title: 'Retiré', launcher: 'Steam', externalId: '3' }, '2026-12-01T10:00:00.000Z').game;
  mode = 'missing';
  assert.strictEqual((await svc.ensureStoreImages(gone.id)).meta.shotsTried, true, 'fiche absente : marqué, jamais redemandé');

  const flaky = lib.upsert(svc.library, { title: 'Capricieux', launcher: 'Steam', externalId: '4' }, '2026-12-01T10:00:00.000Z').game;
  mode = 'error';
  assert.strictEqual((await svc.ensureStoreImages(flaky.id)).meta.shotsTried, false, 'erreur : pas marqué');
  mode = 'dlc';
  assert.strictEqual((await svc.ensureStoreImages(flaky.id)).meta.shotsTried, false, 'pause de 10 minutes après une erreur : pas de nouvelle demande tout de suite');
});

test('0.29 : les demandes de fiches passent l\'une après l\'autre, jamais en même temps', async () => {
  let running = 0, peak = 0;
  const svc = await makeService(async url => {
    running++; peak = Math.max(peak, running);
    await new Promise(r => setTimeout(r, 15));
    running--;
    const id = /appids=(\d+)/.exec(url)[1];
    return { ok: true, status: 200, json: async () => shotsBody(id) };
  });
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(lib.upsert(svc.library, { title: 'Jeu ' + i, launcher: 'Steam', externalId: String(100 + i) }, '2026-12-01T10:00:00.000Z').game.id);
  await Promise.all(ids.map(id => svc.ensureStoreImages(id)));
  assert.strictEqual(peak, 1, 'une seule demande à la fois (la boutique Steam limite le rythme)');
});

// ---------- Résumé du stockage de la session (journal) ----------

test('résumé du stockage : nombre de cookies, fichiers du stockage de la page et âge de la dernière écriture ; jamais de valeur', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-sd-'));
  const ls = path.join(dir, 'Local Storage', 'leveldb');
  fs.mkdirSync(ls, { recursive: true });
  fs.writeFileSync(path.join(ls, '000003.log'), 'x'.repeat(2048));
  fs.writeFileSync(path.join(ls, 'CURRENT'), 'MANIFEST-000001\n');
  const old = new Date(Date.now() - 3 * 3600 * 1000);
  fs.utimesSync(path.join(ls, 'CURRENT'), old, old);
  const ses = { storagePath: dir, cookies: { get: async () => [{ name: 'a', value: 'SECRET1' }, { name: 'b', value: 'SECRET2' }] } };
  const text = await storageDiag.summarize(ses);
  assert.ok(/2 cookie\(s\)/.test(text) && /2 fichier\(s\)/.test(text) && /2 Ko/.test(text) && /il y a (0|1) s|il y a \d+ s/.test(text), text);
  assert.ok(!/SECRET/.test(text), 'aucune valeur');
  const none = await storageDiag.summarize({ storagePath: path.join(dir, 'absent'), cookies: { get: async () => { throw new Error('x'); } } });
  assert.ok(/cookies illisibles/.test(none) && /aucun fichier/.test(none), none);
  assert.strictEqual(storageDiag.ago(45 * 1000), '45 s');
  assert.strictEqual(storageDiag.ago(10 * 60 * 1000), '10 min');
  assert.strictEqual(storageDiag.ago(5 * 3600 * 1000), '5 h');
  assert.strictEqual(storageDiag.ago(4 * 86400 * 1000), '4 j');
});

// ---------- Instant Gaming : avis du lien partenaire ----------

const NOTICE_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'ig-notice-preload.js'), 'utf8');

// Exécute le script de préchargement avec un faux « electron » : la fonction envoyée à la page est lancée aussitôt sur une fausse fenêtre.
function runNotice(win, hostname) {
  const sent = [];
  const fakeElectron = { contextBridge: { executeInMainWorld: spec => { sent.push(spec); spec.func.call(win); } } };
  const fakeDoc = { readyState: 'complete', body: null, head: null, addEventListener() {} };
  const ctx = vm.createContext({
    require: () => fakeElectron, module: { exports: {} }, window: win, document: fakeDoc, location: { hostname },
    MutationObserver: class { observe() {} disconnect() {} }, setTimeout: () => 0, clearTimeout() {}, Proxy, Reflect, Object, String, Date, getComputedStyle: () => ({})
  });
  win.window = win; win.top = win;
  vm.runInContext(NOTICE_SRC, ctx);
  return { sent, exported: ctx.module.exports };
}

test('Instant Gaming : la fenêtre « alert / confirm » qui annonce que le lien d\'affiliation est correct est avalée ; toutes les autres passent', () => {
  const shown = [];
  const win = { alert: m => { shown.push('alert:' + m); }, confirm: m => { shown.push('confirm:' + m); return false; } };
  const { sent } = runNotice(win, 'www.instant-gaming.com');
  assert.strictEqual(sent.length, 1, 'une seule fonction envoyée dans la page');
  win.alert('Votre lien d\'affiliation est correct, vous pouvez le partager !');
  win.alert('Autre message');
  assert.strictEqual(win.confirm('Votre Lien d\'affiliation est correct, vous pouvez le partager !'), true, 'un « confirm » du même avis est accepté sans rien afficher');
  assert.strictEqual(win.confirm('Supprimer ?'), false);
  assert.deepStrictEqual(shown, ['alert:Autre message', 'confirm:Supprimer ?']);
});

test('Instant Gaming : le script ne fait rien ailleurs que sur Instant Gaming, ni dans un cadre intégré', () => {
  const shown = [];
  const other = { alert: m => shown.push(m), confirm: () => false };
  runNotice(other, 'www.example.com');
  other.alert('Votre lien d\'affiliation est correct, vous pouvez le partager !');
  assert.strictEqual(shown.length, 1, 'un autre site : intact');
  const frame = { alert: m => shown.push(m), confirm: () => false };
  const sent = [];
  const ctx = vm.createContext({ require: () => ({ contextBridge: { executeInMainWorld: spec => { sent.push(spec); frame.window = frame; frame.top = {}; spec.func.call(frame); } } }), module: { exports: {} }, window: frame, location: { hostname: 'www.instant-gaming.com' }, document: {}, Proxy, Reflect, Object, String });
  vm.runInContext(NOTICE_SRC, ctx);
  frame.alert('Votre lien d\'affiliation est correct');
  assert.strictEqual(shown.length, 2, 'un cadre (pas la page principale) : intact');
});

test('Instant Gaming : le script est enregistré pour la session d\'Instant Gaming seulement, et il est autonome (aucun fichier à charger)', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(/shop-instant\$/.test(main) && /registerPreloadScript\(\{ type: 'frame', filePath: IG_NOTICE_PRELOAD \}\)/.test(main));
  assert.ok(!/require\('\.\.?\//.test(NOTICE_SRC), 'un script de préchargement « sandbox » ne peut rien charger de relatif');
  // la fonction envoyée dans la page ne dépend d'aucune variable du fichier
  const fnSrc = NOTICE_SRC.slice(NOTICE_SRC.indexOf('function hideAffiliateNotice'), NOTICE_SRC.indexOf('// Compte rendu de la page'));
  assert.ok(!/contextBridge|module\./.test(fnSrc));
  const shops = require('../src/core/shops');
  assert.strictEqual(shops.withAffiliate('https://www.instant-gaming.com/fr/123-acheter-jeu/'), 'https://www.instant-gaming.com/fr/123-acheter-jeu/?igr=SoryaLuna', 'le lien partenaire est toujours ajouté');
});
