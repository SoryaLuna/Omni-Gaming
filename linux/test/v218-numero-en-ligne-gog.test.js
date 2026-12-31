'use strict';
// 2.1.8 : le « numéro en ligne » d'un jeu GOG se trouve aussi quand le petit fichier du dossier du jeu ne le donne pas.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const fsp = require('fs/promises');
const cs = require('../src/core/cloudsaves');
const { methods } = require('../src/core/service-cloudsaves');

const write = async (file, text) => { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, text); };
const read = async (file) => fsp.readFile(file, 'utf8').catch(() => null);
const ID = '1495134320';
const CLIENT = '49292044087338605';

// o.info : contenu du fichier goggame ; o.manifest : contenu de la liste de gogdl ; o.enabled ; o.offline : GOG injoignable pour la fiche.
async function setup(o) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-gog-id-'));
  const prefix = path.join(root, 'home', 'prefix');
  const user = path.join(prefix, 'drive_c', 'users', 'steamuser');
  await fsp.mkdir(path.join(user, 'Documents'), { recursive: true });
  const install = path.join(root, 'jeux', 'Jeu');
  await fsp.mkdir(install, { recursive: true });
  if (o.info !== undefined) await write(path.join(install, 'goggame-' + ID + '.info'), JSON.stringify(o.info));
  const manifestFile = path.join(root, 'manifests', ID);
  if (o.manifest !== undefined) await write(manifestFile, JSON.stringify(o.manifest));
  const cloud = path.join(root, 'cloud');
  await write(path.join(cloud, 'gamesaves', 'partie.sav'), 'ma partie');
  const asked = [];
  const logs = [];
  const json = (v) => ({ ok: true, status: 200, json: async () => v });
  const fetch = async (url) => {
    asked.push(url);
    if (url.startsWith('https://content-system.gog.com/')) {
      if (o.offline) throw new Error('hors ligne');
      return json({ items: [{ branch: 'essai', link: 'https://cdn.gog.com/autre' }, { branch: null, link: 'https://cdn.gog.com/meta' }] });
    }
    if (url === 'https://cdn.gog.com/meta') {
      const packed = zlib.deflateSync(Buffer.from(JSON.stringify({ version: 2, clientId: CLIENT })));
      return { ok: true, status: 200, arrayBuffer: async () => packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength) };
    }
    assert.ok(url.startsWith('https://remote-config.gog.com/'), url);
    return json({ content: { Windows: { cloudStorage: { enabled: o.enabled !== false, locations: [{ name: 'saves', location: '<?DOCUMENTS?>\\The Jeu' }] } } } });
  };
  const src = { launcher: 'GOG', externalId: ID, omniInstalled: true, installed: true, installPath: install };
  const game = { id: 'g1', title: 'Jeu', sources: [src] };
  const c = new cs.CloudSaves({
    platform: 'linux', env: {}, home: () => path.join(root, 'home'), documents: () => path.join(root, 'Documents'), backupRoot: () => path.join(root, 'secours'), tmpRoot: path.join(root, 'tmp'),
    log: m => logs.push(m), prefix: () => prefix, fetch,
    gog: { manifest: () => manifestFile, run: async (args) => { if (o.toolCode) return { code: o.toolCode, stdout: '', stderr: '' }; await fsp.cp(cloud, args[0], { recursive: true }); return { code: 0, stdout: '1', stderr: '' }; } }
  });
  const save = path.join(user, 'Documents', 'The Jeu', 'gamesaves', 'partie.sav');
  const builds = () => asked.filter(u => u.startsWith('https://content-system.gog.com/')).length;
  return { c, game, src, save, asked, logs, builds, cloud };
}

test('GOG : sans numéro dans le fichier du jeu, Omni le demande à GOG et récupère la partie', async () => {
  const t = await setup({ info: { gameId: ID } });
  const r = await t.c.restore(t.game, t.src);
  assert.strictEqual(r.state, 'restored', JSON.stringify(r));
  assert.strictEqual(await read(t.save), 'ma partie');
  assert.ok(t.asked.some(u => u.includes('/clients/' + CLIENT)));
  assert.ok(!t.asked.includes('https://cdn.gog.com/autre'), 'pas une version d\'essai');
});

test('GOG : pas de fichier du jeu du tout, même résultat', async () => {
  const t = await setup({});
  assert.strictEqual((await t.c.restore(t.game, t.src)).state, 'restored');
});

test('GOG : la liste gardée par gogdl suffit, sans rien demander de plus à GOG', async () => {
  const t = await setup({ manifest: { version: 2, clientId: CLIENT } });
  assert.strictEqual((await t.c.restore(t.game, t.src)).state, 'restored');
  assert.strictEqual(t.builds(), 0);
});

test('GOG : « pas de sauvegarde en ligne » seulement quand GOG le dit', async () => {
  const sure = await setup({ manifest: { version: 2, clientId: CLIENT }, enabled: false });
  const a = await sure.c.restore(sure.game, sure.src);
  assert.strictEqual(a.state, 'unsupported', JSON.stringify(a));
  assert.strictEqual(sure.builds(), 0);
  const other = await setup({ info: { clientId: '50000000000000001' }, enabled: false });
  assert.strictEqual((await other.c.restore(other.game, other.src)).state, 'unsupported');
});

test('GOG : numéro introuvable parce que GOG est injoignable : un échec, réessayé plus tard', async () => {
  const t = await setup({ info: { gameId: ID }, offline: true });
  const r = await t.c.restore(t.game, t.src);
  assert.strictEqual(r.state, 'failed', JSON.stringify(r));
  assert.strictEqual(r.why, 'réseau');
  assert.strictEqual(await read(t.save), null);
});

test('GOG : un outil qui s\'arrête donne sa raison courte', async () => {
  const t = await setup({ manifest: { version: 2, clientId: CLIENT }, toolCode: 2 });
  const r = await t.c.beforeLaunch(t.game, t.src);
  assert.strictEqual(r.state, 'failed');
  assert.strictEqual(r.why, 'outil arrêté, code 2');
});

// Un jeu classé à tort « sans sauvegarde » par la 2.1.7 est revu une fois ; le journal dit ce qui s'est passé, sans chemin.
test('GOG : les jeux déjà installés sont revus une fois', async () => {
  const t = await setup({ info: { gameId: ID } });
  t.src.saveSwept = true;
  const lines = [];
  const svc = Object.assign({
    cloudSaves: t.c, platform: 'win32', library: { games: [t.game] }, running: new Map(), launching: new Set(),
    log: m => lines.push(m), emit: () => {}, persist: async () => {}
  }, methods);
  await svc.sweepSaves();
  assert.strictEqual(await read(t.save), 'ma partie');
  assert.strictEqual(t.src.saveSweptGog, true);
  assert.ok(lines.some(l => /« Jeu » \(GOG\), jeu déjà installé : sauvegarde en ligne récupérée/.test(l)), lines.join('\n'));
  assert.ok(!lines.some(l => l.includes('omni-gog-id-')), 'aucun chemin');
  const before = t.asked.length;
  await svc.sweepSaves();
  assert.strictEqual(t.asked.length, before, 'une seule fois');
});
