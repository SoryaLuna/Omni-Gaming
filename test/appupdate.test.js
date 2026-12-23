'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createZip } = require('../src/core/zip');
const U = require('../src/core/appupdate');

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');

function mkApp(version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-upd-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'omni-gaming', version }));
  return dir;
}

function zipOf(files) {
  return createZip(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data) })));
}

function goodFiles(version, prefix) {
  const p = prefix || '';
  return {
    [p + 'package.json']: JSON.stringify({ name: 'omni-gaming', version, main: 'src/main.js' }),
    [p + 'src/main.js']: '// main ' + version,
    [p + 'src/core/service.js']: '// service',
    [p + 'LISEZ-MOI.txt']: 'lisez-moi'
  };
}

// Faux réseau : { feed: json, zip: Buffer }
function netWith(manifest, zipBuf, o) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === 'https://exemple.fr/flux.json') return { ok: true, status: 200, text: async () => (typeof manifest === 'string' ? manifest : JSON.stringify(manifest)) };
    if (/\.zip$/.test(url)) return { ok: !(o && o.zipStatus), status: (o && o.zipStatus) || 200, headers: { get: () => String(zipBuf.length) }, arrayBuffer: async () => zipBuf.buffer.slice(zipBuf.byteOffset, zipBuf.byteOffset + zipBuf.length) };
    return { ok: false, status: 404, text: async () => '' };
  };
  return { fetchImpl, calls };
}

function updater(dir, net, extra) {
  return new U.AppUpdater(Object.assign({ appDir: dir, installed: '0.23.0', fetchImpl: net.fetchImpl, getFeed: () => 'https://exemple.fr/flux.json', log: () => {} }, extra || {}));
}

test('versions : comparaison et adresse du flux (https obligatoire, sans identifiants)', () => {
  assert.strictEqual(U.compareVersions('0.23.1', '0.23.0'), 1);
  assert.strictEqual(U.compareVersions('0.23.0', '0.23.0'), 0);
  assert.strictEqual(U.compareVersions('0.9.9', '0.23.0'), -1);
  assert.strictEqual(U.compareVersions('1.0.0-beta', '0.23.0'), 0, 'version invalide : jamais « plus récente »');
  assert.strictEqual(U.cleanFeedUrl('https://exemple.fr/flux.json'), 'https://exemple.fr/flux.json');
  assert.strictEqual(U.cleanFeedUrl('http://exemple.fr/flux.json'), '');
  assert.strictEqual(U.cleanFeedUrl('https://moi:mdp@exemple.fr/x'), '');
  assert.strictEqual(U.cleanFeedUrl('file:///C:/x'), '');
  assert.strictEqual(U.cleanFeedUrl('pas une adresse'), '');
  assert.strictEqual(U.cleanFeedUrl(''), '');
});

test('flux : empreinte SHA-256, taille, https et version obligatoires', () => {
  const ok = { version: '0.24.0', url: 'https://exemple.fr/o.zip', sha256: 'a'.repeat(64), size: 1000 };
  assert.strictEqual(U.validateManifest(ok, 'https://exemple.fr/flux.json').ok, true);
  assert.strictEqual(U.validateManifest(Object.assign({}, ok, { url: '/o.zip' }), 'https://exemple.fr/flux.json').manifest.url, 'https://exemple.fr/o.zip', 'adresse relative au flux');
  for (const bad of [
    { version: '1.x' }, { url: 'http://exemple.fr/o.zip' }, { sha256: '' }, { sha256: 'zz'.repeat(32) }, { size: 0 }, { size: 99999999999 }, { url: 'ftp://exemple.fr/o.zip' }
  ]) assert.strictEqual(U.validateManifest(Object.assign({}, ok, bad), 'https://exemple.fr/flux.json').ok, false, JSON.stringify(bad));
  assert.strictEqual(U.validateManifest(null, 'https://x').ok, false);
  assert.strictEqual(U.validateManifest([], 'https://x').ok, false);
});

test('chemins du zip : rien ne sort du dossier', () => {
  assert.strictEqual(U.safeRelPath('src/main.js'), 'src/main.js');
  assert.strictEqual(U.safeRelPath('src\\core\\a.js'), 'src/core/a.js');
  for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:\\Windows\\x', 'C:/x', 'a/b:c', 'a/nul\u0000', '', '..', 'a/./..']) assert.strictEqual(U.safeRelPath(bad), '', bad);
});

test('vérifier : version plus récente détectée ; identique ou plus ancienne ignorée ; flux vide = rien à faire', async () => {
  const dir = mkApp('0.23.0');
  const z = zipOf(goodFiles('0.24.0'));
  const net = netWith({ version: '0.24.0', url: 'https://exemple.fr/o.zip', sha256: sha(z), size: z.length, notes: 'Nouveautés' }, z);
  const u = updater(dir, net);
  let st = await u.check();
  assert.strictEqual(st.available, '0.24.0');
  assert.strictEqual(st.notes, 'Nouveautés');
  assert.deepStrictEqual(net.calls, ['https://exemple.fr/flux.json'], 'la vérification ne télécharge rien');
  const same = updater(dir, netWith({ version: '0.23.0', url: 'https://exemple.fr/o.zip', sha256: 'b'.repeat(64), size: 10 }, z));
  st = await same.check();
  assert.strictEqual(st.available, null);
  const none = new U.AppUpdater({ appDir: dir, installed: '0.23.0', fetchImpl: net.fetchImpl, getFeed: () => '' });
  st = await none.check();
  assert.strictEqual(st.feed, false);
  assert.strictEqual((await none.autoCheck()), null);
});

test('préparer : zip contrôlé puis rangé dans maj-omni/<version>, repère « prêt » écrit en dernier ; données et node_modules jamais livrés', async () => {
  const dir = mkApp('0.23.0');
  const files = Object.assign(goodFiles('0.24.0', 'omni-gaming/'), {
    'omni-gaming/node_modules/x/index.js': 'NON', 'omni-gaming/maj-electron.txt': 'NON', 'omni-gaming/donnees/biblio.json': 'NON', 'omni-gaming/maj-omni/pret.txt': 'NON'
  });
  const z = zipOf(files);
  const net = netWith({ version: '0.24.0', url: 'https://exemple.fr/o.zip', sha256: sha(z), size: z.length }, z);
  const u = updater(dir, net);
  const r = await u.run();
  assert.strictEqual(r.ok, true, r.message);
  assert.ok(/prêt|prête/.test(r.message) && /prochain démarrage/.test(r.message), r.message);
  const stage = path.join(dir, 'maj-omni', '0.24.0');
  assert.ok(fs.existsSync(path.join(stage, 'package.json')));
  assert.ok(fs.existsSync(path.join(stage, 'src', 'main.js')));
  assert.ok(fs.existsSync(path.join(stage, 'LISEZ-MOI.txt')));
  assert.ok(!fs.existsSync(path.join(stage, 'node_modules')), 'node_modules ignoré');
  assert.ok(!fs.existsSync(path.join(stage, 'donnees')), 'données ignorées');
  assert.ok(!fs.existsSync(path.join(stage, 'maj-electron.txt')));
  assert.strictEqual(fs.readFileSync(path.join(dir, 'maj-omni', 'pret.txt'), 'utf8').trim(), '0.24.0');
  assert.ok(!fs.readdirSync(path.join(dir, 'maj-omni')).some(n => n.startsWith('.travail')), 'dossier de travail renommé');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').includes('0.24.0'), false, 'le dossier de l\'application n\'est pas touché');
  assert.strictEqual((await u.status()).pending, '0.24.0');
  // déjà prête : pas de second téléchargement
  const before = net.calls.length;
  const r2 = await u.run();
  assert.ok(/déjà prête/.test(r2.message));
  assert.strictEqual(net.calls.length, before + 1, 'seul le flux est relu');
});

test('préparer : empreinte fausse, taille fausse, autre paquet, mauvaise version, chemin piégé, src/main.js manquant → refusé, rien d\'écrit, rien de prêt', async () => {
  const cases = {
    'empreinte': () => ({ manifest: () => ({ sha256: 'c'.repeat(64) }) }),
    'taille': () => ({ manifest: (z) => ({ size: z.length + 5 }) }),
    'autre paquet': () => ({ files: Object.assign(goodFiles('0.24.0'), { 'package.json': JSON.stringify({ name: 'autre-chose', version: '0.24.0' }) }) }),
    'mauvaise version': () => ({ files: Object.assign(goodFiles('0.24.0'), { 'package.json': JSON.stringify({ name: 'omni-gaming', version: '0.25.0' }) }) }),
    'chemin piégé': () => ({ files: Object.assign(goodFiles('0.24.0'), { '../evil.js': 'x' }) }),
    'main manquant': () => { const f = goodFiles('0.24.0'); delete f['src/main.js']; return { files: f }; },
    'sans package.json': () => ({ files: { 'src/main.js': 'x' } })
  };
  for (const [name, mk] of Object.entries(cases)) {
    const dir = mkApp('0.23.0');
    const c = mk();
    const z = zipOf(c.files || goodFiles('0.24.0'));
    const manifest = Object.assign({ version: '0.24.0', url: 'https://exemple.fr/o.zip', sha256: sha(z), size: z.length }, c.manifest ? c.manifest(z) : {});
    const u = updater(dir, netWith(manifest, z));
    const r = await u.run();
    assert.strictEqual(r.ok, false, name + ' : ' + r.message);
    assert.strictEqual(fs.existsSync(path.join(dir, 'maj-omni', 'pret.txt')), false, name + ' : rien de prêt');
    assert.strictEqual(fs.existsSync(path.join(dir, 'maj-omni', '0.24.0')), false, name + ' : rien de rangé');
    assert.strictEqual(fs.existsSync(path.join(dir, '..', 'evil.js')), false, name);
  }
});

test('réseau coupé : message clair, rien de prêt ; zip en erreur 404', async () => {
  const dir = mkApp('0.23.0');
  const z = zipOf(goodFiles('0.24.0'));
  const bad = { fetchImpl: async () => { throw new Error('ENOTFOUND'); }, calls: [] };
  const u = updater(dir, bad);
  const r = await u.run();
  assert.strictEqual(r.ok, false);
  assert.ok(/vérification impossible/.test(r.message), r.message);
  const net = netWith({ version: '0.24.0', url: 'https://exemple.fr/o.zip', sha256: sha(z), size: z.length }, z, { zipStatus: 404 });
  const r2 = await updater(dir, net).run();
  assert.strictEqual(r2.ok, false);
  assert.ok(/téléchargement impossible/.test(r2.message), r2.message);
  assert.strictEqual(fs.existsSync(path.join(dir, 'maj-omni', 'pret.txt')), false);
});

test('repère périmé (version déjà installée) nettoyé ; annuler efface tout', async () => {
  const dir = mkApp('0.24.0');
  fs.mkdirSync(path.join(dir, 'maj-omni', '0.24.0'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'maj-omni', 'pret.txt'), '0.24.0\n');
  const u = updater(dir, netWith({}, Buffer.alloc(0)), { installed: '0.24.0' });
  assert.strictEqual(await u.pending(), null);
  assert.strictEqual(fs.existsSync(path.join(dir, 'maj-omni')), false);
  fs.mkdirSync(path.join(dir, 'maj-omni', '0.25.0'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'maj-omni', '0.25.0', 'package.json'), '{}');
  fs.writeFileSync(path.join(dir, 'maj-omni', 'pret.txt'), '0.25.0\n');
  assert.strictEqual(await u.pending(), '0.25.0');
  await u.cancel();
  assert.strictEqual(await u.pending(), null);
});

test('vérification automatique : seulement si l\'option est cochée et qu\'un flux est configuré ; installation empaquetée refusée', async () => {
  const dir = mkApp('0.23.0');
  const z = zipOf(goodFiles('0.24.0'));
  const net = netWith({ version: '0.24.0', url: 'https://exemple.fr/o.zip', sha256: sha(z), size: z.length }, z);
  assert.strictEqual(await updater(dir, net, { getAuto: () => false }).autoCheck(), null);
  assert.strictEqual(net.calls.length, 0, 'option décochée : aucune requête');
  const packaged = updater(dir, net, { isPackaged: true });
  assert.strictEqual(await packaged.autoCheck(), null);
  assert.strictEqual((await packaged.stage()).ok, false);
  const ok = await updater(dir, net, { getAuto: () => true }).autoCheck();
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'maj-omni', 'pret.txt'), 'utf8').trim(), '0.24.0');
});

// ----- Réglages de la mise à jour (service) -----
test('réglages : adresse du flux https seulement, mise à jour automatique activée par défaut, tout est dans la sauvegarde', async () => {
  const os = require('os'), fsp = require('fs/promises');
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const { emptyLibrary } = require('../src/core/library');
  const backup = require('../src/core/backup');
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-upd-'));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  });
  await svc.init();
  const s0 = svc.getState().settings;
  assert.strictEqual(s0.appAutoUpdate, true);
  assert.strictEqual(s0.electronAutoUpdate, true);
  assert.strictEqual(s0.updateFeedUrl, '');
  await svc.saveSettings({ updateFeedUrl: '  https://exemple.org/omni/flux.json  ' });
  assert.strictEqual(svc.getState().settings.updateFeedUrl, 'https://exemple.org/omni/flux.json');
  for (const bad of ['http://exemple.org/flux.json', 'file:///C:/x.json', 'javascript:alert(1)', 'https://u:p@exemple.org/x.json', 'n\'importe quoi']) {
    await svc.saveSettings({ updateFeedUrl: bad });
    assert.strictEqual(svc.getState().settings.updateFeedUrl, '', bad);
  }
  await svc.saveSettings({ updateFeedUrl: 'https://exemple.org/flux.json' });
  await svc.saveSettings({ appAutoUpdate: false, electronAutoUpdate: false });
  const s1 = svc.getState().settings;
  assert.strictEqual(s1.appAutoUpdate, false);
  assert.strictEqual(s1.electronAutoUpdate, false);
  // persistance
  const svc2 = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('x'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  });
  await svc2.init();
  assert.strictEqual(svc2.getState().settings.appAutoUpdate, false);
  assert.strictEqual(svc2.getState().settings.updateFeedUrl, 'https://exemple.org/flux.json');
  // sauvegarde exportable
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'backup.js'), 'utf8');
  assert.ok(/'appAutoUpdate'/.test(src));
  assert.ok(!backup.SETTINGS_EXPORTED.includes('updateFeedUrl'), 'l\'adresse des mises à jour ne voyage pas par une sauvegarde (1.1.10)');
  assert.ok(backup);
});
