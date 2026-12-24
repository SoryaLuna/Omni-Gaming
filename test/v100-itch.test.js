'use strict';
// 1.0 : itch.io (clé API personnelle + jeux installés par l'application itch). Aucun vrai compte ni vraie application itch n'a pu être essayé :
// ces tests vérifient le comportement face aux réponses documentées (https://itch.io/docs/api/serverside).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const itch = require('../src/core/itch');
const { canonicalLauncher, LAUNCHERS } = require('../src/core/launchers');
const backup = require('../src/core/backup');

const KEY = 'K3y_itchABCDEFGHIJKLMNOPQRSTUV0123456789';
const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => '' } });
const key = (id, gameId, title, extra) => ({ id, game_id: gameId, created_at: '2022-03-04T05:06:07.000000Z', game: Object.assign({ id: gameId, title, url: 'https://auteur.itch.io/jeu-' + gameId, cover_url: 'https://img.itch.zone/c' + gameId + '.png', classification: 'game' }, extra || {}) });

function fakeApi(pages, onCall) {
  let i = 0;
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url: String(url), auth: init && init.headers && init.headers.Authorization });
    if (onCall) { const r = onCall(String(url), init); if (r) return r; }
    if (/\/profile$/.test(String(url))) return resp(200, { user: { username: 'sorya', display_name: 'Sorya' } });
    const p = pages[i++];
    return resp(200, p || { owned_keys: [] });
  };
  f.calls = calls;
  return f;
}

test('itch.io : la clé est nettoyée et validée', () => {
  assert.strictEqual(itch.cleanKey('  "' + KEY + '"  '), KEY);
  assert.strictEqual(itch.cleanKey('trop court'), '');
  assert.strictEqual(itch.cleanKey('https://itch.io/user/settings/api-keys'), '');
  assert.strictEqual(itch.cleanKey(KEY + ' ' + KEY), '');
  assert.strictEqual(itch.cleanKey(null), '');
});

test('itch.io : bibliothèque lue page par page avec la clé en en-tête (jamais dans l\'adresse), doublons fusionnés', async () => {
  const api = fakeApi([
    { owned_keys: [key(1, 11, 'Jeu A'), key(2, 11, 'Jeu A', { cover_url: '' })] },
    { owned_keys: [key(3, 12, 'Jeu B', { url: 'http://pirate.example/x', cover_url: 'javascript:alert(1)' }), { id: 9, game_id: 99, game: { id: 99, title: '   ' } }, { id: 10 }] },
    { owned_keys: [] }
  ]);
  const r = await itch.fetchOwned({ apiKey: KEY, fetchImpl: api, sleep: async () => {} });
  assert.strictEqual(r.games.length, 2, 'doublon fusionné, entrées sans titre ignorées');
  const a = r.games.find(g => g.id === '11');
  assert.strictEqual(a.title, 'Jeu A');
  assert.strictEqual(a.url, 'https://auteur.itch.io/jeu-11');
  assert.strictEqual(a.cover, 'https://img.itch.zone/c11.png');
  assert.strictEqual(a.acquiredAt, '2022-03-04');
  const b = r.games.find(g => g.id === '12');
  assert.strictEqual(b.url, '', 'adresse hors itch.io refusée');
  assert.strictEqual(b.cover, '', 'image non https refusée');
  for (const c of api.calls) {
    assert.ok(!c.url.includes(KEY), 'la clé n\'est jamais dans l\'adresse');
    assert.strictEqual(c.auth, 'Bearer ' + KEY);
    assert.match(c.url, /^https:\/\/api\.itch\.io\/profile\/owned-keys\?page=\d+&per_page=100$/);
  }
});

test('itch.io : clé refusée -> erreur « login » claire sans la clé ; trop de demandes ; réponse illisible', async () => {
  await assert.rejects(() => itch.fetchOwned({ apiKey: KEY, fetchImpl: async () => resp(401, { errors: ['invalid key'] }), sleep: async () => {} }), e => e.code === 'login' && !e.message.includes(KEY) && /clé API/.test(e.message));
  await assert.rejects(() => itch.fetchOwned({ apiKey: KEY, fetchImpl: async () => resp(429, {}), sleep: async () => {} }), e => e.code === 'rate');
  await assert.rejects(() => itch.fetchOwned({ apiKey: KEY, fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error('x'); } }), sleep: async () => {} }), e => e.code === 'json');
  await assert.rejects(() => itch.fetchOwned({ apiKey: 'pas une clé', fetchImpl: async () => resp(200, {}) }), e => e.code === 'login');
  // trop de demandes APRÈS la première page : on garde ce qui est lu
  let n = 0;
  const r = await itch.fetchOwned({ apiKey: KEY, fetchImpl: async () => (++n === 1 ? resp(200, { owned_keys: [key(1, 11, 'Jeu A')] }) : resp(429, {})), sleep: async () => {} });
  assert.strictEqual(r.games.length, 1);
});

test('itch.io : jamais plus de MAX_PAGES demandes même si la réponse ne se termine pas', async () => {
  let n = 0;
  const r = await itch.fetchOwned({ apiKey: KEY, fetchImpl: async () => { n++; return resp(200, { owned_keys: [key(n, n, 'Jeu ' + n)] }); }, sleep: async () => {} });
  assert.ok(n <= 80, 'arrêt à 80 pages (' + n + ')');
  assert.ok(r.games.length > 0);
});

test('itch.io : vérification de la clé et lecture du nom du compte', async () => {
  const ok = await itch.checkKey({ apiKey: ' ' + KEY + ' ', fetchImpl: fakeApi([{ owned_keys: [] }]) });
  assert.deepStrictEqual({ key: ok.key, account: ok.account }, { key: KEY, account: 'Sorya' });
  const noName = await itch.checkKey({ apiKey: KEY, fetchImpl: fakeApi([{ owned_keys: [] }], (u) => (/\/profile$/.test(u) ? resp(403, {}) : null)) });
  assert.strictEqual(noName.account, '', 'clé bonne même si le nom n\'est pas lisible');
  await assert.rejects(() => itch.checkKey({ apiKey: 'xx', fetchImpl: fakeApi([]) }), e => e.code === 'login' && /bonne forme/.test(e.message));
});

test('itch.io : reçus des jeux installés (compressés), dossiers Windows et Linux', async () => {
  const receipt = (id, title) => zlib.gzipSync(Buffer.from(JSON.stringify({ game: { id, title }, upload: { id: 5 } })));
  assert.deepStrictEqual(itch.parseReceipt(receipt(77, 'Mon jeu')), { id: '77', title: 'Mon jeu' });
  assert.strictEqual(itch.parseReceipt(Buffer.from('pas du json')), null);
  assert.strictEqual(itch.parseReceipt(zlib.gzipSync(Buffer.from('{"game":{"id":"abc"}}'))), null, 'identifiant non numérique refusé');
  assert.strictEqual(itch.parseReceipt(Buffer.alloc(3 * 1024 * 1024, 1)), null, 'reçu énorme refusé');
  assert.deepStrictEqual(itch.appDirs({ platform: 'win32', env: { APPDATA: 'C:\\Users\\x\\AppData\\Roaming' } }), ['C:\\Users\\x\\AppData\\Roaming\\itch\\apps']);
  // 1.2.17 : le dossier de l'application itch en Flatpak est regardé aussi.
  const flat = '/home/x/.var/app/io.itch.itch/config/itch/apps';
  assert.deepStrictEqual(itch.appDirs({ platform: 'linux', env: {}, home: '/home/x' }), ['/home/x/.config/itch/apps', flat]);
  assert.deepStrictEqual(itch.appDirs({ platform: 'linux', env: { XDG_CONFIG_HOME: '/cfg' }, home: '/home/x' }), ['/cfg/itch/apps', flat]);
  assert.deepStrictEqual(itch.appDirs({ platform: 'darwin', env: {}, home: '/Users/x' }), []);
  const files = { '/home/x/.config/itch/apps/jeu-a/.itch/receipt.json.gz': receipt(11, 'Jeu A'), '/home/x/.config/itch/apps/vide/.itch/receipt.json.gz': Buffer.from('xx') };
  const r = await itch.scanInstalled({
    platform: 'linux', env: {}, home: '/home/x',
    readdir: async d => { if (d === '/home/x/.config/itch/apps') return ['jeu-a', 'vide', 'sans-recu']; throw new Error('absent'); },
    readFile: async f => { if (files[f]) return files[f]; throw new Error('absent'); }
  });
  assert.deepStrictEqual(r, { dirs: 1, games: [{ id: '11', title: 'Jeu A', installPath: '/home/x/.config/itch/apps/jeu-a' }] });
  const none = await itch.scanInstalled({ platform: 'linux', env: {}, home: '/home/x', readdir: async () => { throw new Error('absent'); }, readFile: async () => { throw new Error('x'); } });
  assert.deepStrictEqual(none, { dirs: 0, games: [] });
});

async function setup(fetchImpl, itchFs, platform) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-itch-'));
  const logs = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: platform || 'linux', home: '/home/x', env: {}, log: m => logs.push(m), emit: () => {}, fetchImpl, itchFs, sleep: async () => {},
    fileExists: async () => false
  });
  await svc.init();
  return { svc, logs, dir };
}
const noFs = { readdir: async () => { throw new Error('absent'); }, readFile: async () => { throw new Error('absent'); } };

test('itch.io : connexion = clé enregistrée, jamais renvoyée à l\'interface ni écrite dans le journal ; déconnexion l\'efface', async () => {
  const api = fakeApi([{ owned_keys: [] }]);
  const { svc, logs } = await setup(api, noFs);
  assert.deepStrictEqual(svc.itchStatus(), { ok: true, available: true, loggedIn: false, account: '' });
  const bad = await svc.itchLogin('n importe quoi');
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(svc.settings.itchApiKey, '');
  const r = await svc.itchLogin('  ' + KEY + ' ');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.account, 'Sorya');
  assert.strictEqual(svc.settings.itchApiKey, KEY);
  assert.strictEqual(svc.settings.itchAccount, '', 'le pseudo n\'est pas écrit dans les réglages (1.1.10)');
  assert.deepStrictEqual(svc.itchStatus(), { ok: true, available: true, loggedIn: true, account: '' });
  const ui = svc.getState().settings;
  assert.strictEqual(ui.itchApiKey, undefined, 'la clé ne part pas vers l\'interface');
  assert.strictEqual(ui.itchKeySet, true);
  assert.ok(!JSON.stringify(svc.getState()).includes(KEY));
  assert.ok(logs.every(l => !l.includes(KEY)), 'la clé n\'est jamais dans le journal');
  const out = await svc.itchLogout();
  assert.strictEqual(out.ok, true);
  assert.strictEqual(svc.settings.itchApiKey, '');
  assert.strictEqual(svc.itchStatus().loggedIn, false);
});

test('itch.io : synchro = jeux possédés + jeux installés, lien itch://games/ID, sans clé = seulement les installés', async () => {
  const receipt = (id, title) => zlib.gzipSync(Buffer.from(JSON.stringify({ game: { id, title } })));
  const files = {
    '/home/x/.config/itch/apps/jeu-a/.itch/receipt.json.gz': receipt(11, 'Jeu A'),
    '/home/x/.config/itch/apps/gratuit/.itch/receipt.json.gz': receipt(55, 'Jeu gratuit')   // installé mais absent des clés
  };
  let dirOk = true;
  const itchFs = {
    readdir: async d => { if (dirOk && d === '/home/x/.config/itch/apps') return ['jeu-a', 'gratuit']; throw new Error('absent'); },
    readFile: async f => { if (files[f]) return files[f]; throw new Error('absent'); }
  };
  const api = fakeApi([{ owned_keys: [key(1, 11, 'Jeu A'), key(2, 12, 'Jeu B')] }, { owned_keys: [] }]);
  const { svc } = await setup(api, itchFs);
  svc.settings.itchApiKey = KEY;
  const r = await svc._syncItch();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.added, 3);
  const src = t => svc.library.games.find(g => g.title === t).sources[0];
  assert.strictEqual(src('Jeu A').launcher, 'itch.io');
  assert.strictEqual(src('Jeu A').externalId, '11');
  assert.strictEqual(src('Jeu A').installed, true);
  assert.strictEqual(src('Jeu A').installPath, '/home/x/.config/itch/apps/jeu-a');
  assert.strictEqual(src('Jeu A').launchUri, 'itch://games/11');
  assert.strictEqual(src('Jeu A').storeUrl, 'https://auteur.itch.io/jeu-11');
  assert.ok(!src('Jeu B').installed);
  assert.strictEqual(src('Jeu gratuit').installed, true, 'installé sans clé : ajouté quand même');
  // lancement et page boutique
  assert.deepStrictEqual(lib.launchCommand(src('Jeu A')), { type: 'uri', uri: 'itch://games/11' });
  assert.deepStrictEqual(lib.launchCommand(src('Jeu B'), 'install'), { type: 'uri', uri: 'itch://games/12' });
  assert.strictEqual(lib.storePage(src('Jeu A')), 'https://auteur.itch.io/jeu-11');
  // le dossier ne contient plus « Jeu A » : il n'est plus installé
  files['/home/x/.config/itch/apps/jeu-a/.itch/receipt.json.gz'] = undefined;
  api.calls.length = 0;
  await svc._syncItch();
  assert.strictEqual(src('Jeu A').installed, false);
  // dossier illisible (application itch absente) : on ne touche pas à l'état « installé »
  files['/home/x/.config/itch/apps/jeu-a/.itch/receipt.json.gz'] = receipt(11, 'Jeu A');
  await svc._syncItch();
  assert.strictEqual(src('Jeu A').installed, true);
  dirOk = false;
  await svc._syncItch();
  assert.strictEqual(src('Jeu A').installed, true, 'dossier illisible : état conservé');
  // sans clé et sans dossier : rien à faire
  svc.settings.itchApiKey = '';
  const none = await svc._syncItch();
  assert.strictEqual(none.skipped, true);
});

test('itch.io : clé refusée pendant la synchro -> message clair, bibliothèque conservée', async () => {
  const { svc } = await setup(async () => resp(401, { errors: ['invalid key'] }), noFs);
  svc.settings.itchApiKey = KEY;
  lib.upsert(svc.library, { title: 'Jeu A', launcher: 'itch.io', externalId: '11' }, svc.now());
  const r = await svc._syncItch();
  assert.strictEqual(r.ok, false);
  assert.match(r.warnings.join(' '), /refuse ta clé API/);
  assert.strictEqual(svc.library.games.length, 1);
});

test('itch.io : lanceur reconnu, lien itch:// autorisé, pages auteur.itch.io acceptées, clé dans la sauvegarde « identifiants »', () => {
  assert.strictEqual(canonicalLauncher('itch'), 'itch.io');
  assert.strictEqual(canonicalLauncher('Itch.io'), 'itch.io');
  assert.strictEqual(canonicalLauncher('itchio'), 'itch.io');
  assert.ok(LAUNCHERS.includes('itch.io'));
  assert.ok(lib.LAUNCH_PROTOCOLS.includes('itch:'));
  assert.strictEqual(lib.launchCommand({ launcher: 'itch.io', launchUri: 'itch://games/1' }).uri, 'itch://games/1');
  assert.strictEqual(lib.launchCommand({ launcher: 'itch.io', launchUri: 'javascript:alert(1)' }), null);
  assert.ok(lib.isStoreHost('itch.io') && lib.isStoreHost('auteur.itch.io') && lib.isStoreHost('www.gog.com'));
  assert.ok(!lib.isStoreHost('itch.io.evil.example') && !lib.isStoreHost('evil-itch.io') && !lib.isStoreHost('x.y.itch.io'));
  assert.strictEqual(lib.storePage({ storeUrl: 'https://evil-itch.io/x' }), null);
  assert.strictEqual(itch.gameUri('12'), 'itch://games/12');
  assert.strictEqual(itch.gameUri('12; calc'), '');
  const zip = backup.buildZip({ library: lib.emptyLibrary(), settings: { itchApiKey: KEY, steamId: '' }, authFiles: [], parts: ['login'], now: new Date(), appVersion: '1.0.0' });
  assert.ok(zip.length > 0);
});
