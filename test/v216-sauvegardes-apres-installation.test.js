'use strict';
// 2.1.6 : après un téléchargement, la sauvegarde en ligne est récupérée toute seule, seulement s'il n'y a aucune partie sur l'appareil.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const cs = require('../src/core/cloudsaves');
const { methods } = require('../src/core/service-cloudsaves');
const linuxrun = require('../src/core/linuxrun');

const write = async (file, text) => { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, text); };
const read = async (file) => fsp.readFile(file, 'utf8').catch(() => null);
const exists = async (p) => fsp.access(p).then(() => true, () => false);

// Un appareil où le jeu vient d'être téléchargé : pas encore de faux Windows (Linux), une sauvegarde en ligne.
async function setup(kind, opts) {
  const o = opts || {};
  const platform = o.platform || 'linux';
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-cloud-test-'));
  const home = path.join(root, 'home');
  await fsp.mkdir(home, { recursive: true });
  const prefix = linuxrun.prefixFor(home, kind, kind === 'Epic' ? 'Ibis' : '123');
  const user = platform === 'win32' ? path.join(home, 'profil') : path.join(prefix, 'drive_c', 'users', 'steamuser');
  const makePrefix = () => fsp.mkdir(path.join(user, 'Documents'), { recursive: true });
  if (platform === 'win32') await makePrefix();
  const install = path.join(root, 'jeux', 'Jeu');
  await fsp.mkdir(install, { recursive: true });
  const saveDir = path.join(user, 'AppData', 'Local', 'JeuTest', 'Saves');
  const cloud = path.join(root, 'cloud');
  await fsp.mkdir(cloud, { recursive: true });
  if (o.online !== false) await write(path.join(cloud, 'partie.sav'), 'en ligne');
  const uploads = [];
  const logs = [];
  const fetch = async (dir) => { if (o.offline) return false; await fsp.cp(cloud, dir, { recursive: true }); return true; };
  let tool;
  if (kind === 'Epic') {
    const configDir = path.join(root, 'legendary');
    await write(path.join(configDir, 'metadata', 'Ibis.json'), JSON.stringify({ metadata: { customAttributes: o.noCloud ? {} : { CloudSaveFolder: { value: '{AppData}/JeuTest/Saves' } } } }));
    tool = { epic: { configDir, run: async (args) => {
      if (args.includes('--force-upload')) uploads.push(args);
      if (!(await fetch(args[args.indexOf('--save-path') + 1]))) return { code: 1, stdout: '', stderr: 'ERROR: réseau' };
      return { code: 0, stdout: '', stderr: '[cli] INFO: Got ' + ((await fsp.readdir(cloud)).length ? 1 : 0) + ' remote save game(s)\n' };
    } } };
  } else {
    await write(path.join(install, 'goggame-123.info'), JSON.stringify({ clientId: '50000000000000001' }));
    tool = { gog: { run: async (args) => {
      if (args.includes('--force-upload')) uploads.push(args);
      if (!(await fetch(args[0]))) return { code: 1, stdout: '', stderr: 'ERROR: réseau' };
      return { code: 0, stdout: '1', stderr: '' };
    } } };
  }
  const src = kind === 'Epic'
    ? { launcher: 'Epic', externalId: 'Ibis', legendaryApp: 'Ibis', installed: true, omniInstalled: 'legendary', installPath: install }
    : { launcher: 'GOG', externalId: '123', omniInstalled: 'gogdl', installed: true, installPath: install };
  const game = { id: 'g1', title: 'Jeu d\'essai', sources: [src] };
  const backups = path.join(root, 'Documents', 'Omni', 'Sauvegardes en ligne');
  const cloudSaves = new cs.CloudSaves(Object.assign({
    platform, env: platform === 'win32' ? { USERPROFILE: user } : {}, home: () => home, documents: () => path.join(user, 'Documents'), backupRoot: () => backups, tmpRoot: path.join(root, 'tmp'),
    log: m => logs.push(m), prefix: () => prefix,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ content: { Windows: { cloudStorage: { enabled: !o.noCloud, locations: [{ name: '__default', location: '<?APPLICATION_DATA_LOCAL?>/JeuTest/Saves' }] } } } }) })
  }, tool));
  // Le service, réduit à ce que la récupération utilise.
  const notices = [];
  const runs = [];
  const service = Object.assign({
    platform, cloudSaves, running: new Map(), launching: new Map(), library: { games: [game] },
    log: m => logs.push(m), emit: (name, p) => { if (name === 'notice') notices.push(p); },
    _protonFor: async () => null, linuxGameOut: null,
    linuxRun: platform === 'linux' ? {
      home, env: { PATH: '/usr/bin' }, exists: async p => p === '/usr/bin/umu-run' || exists(p), mkdir: d => fsp.mkdir(d, { recursive: true }),
      exec: async (file, args, x) => { runs.push({ file, args, env: x.env }); if (!o.broken) await makePrefix(); return { code: o.broken ? 1 : 0, stdout: '', stderr: '' }; }
    } : null
  }, methods);
  return { service, game, src, prefix, saveDir, cloud, backups, notices, runs, uploads, logs, makePrefix, root };
}

for (const kind of ['Epic', 'GOG']) {
  test(kind + ' (Linux) : rien sur l\'appareil : le faux Windows est créé sans lancer le jeu, puis la partie en ligne arrive', async () => {
    const t = await setup(kind);
    await t.service._restoreSavesAfterInstall(t.game, t.src);
    assert.strictEqual(await read(path.join(t.saveDir, 'partie.sav')), 'en ligne');
    assert.strictEqual(t.runs.length, 1);
    assert.deepStrictEqual(t.runs[0].args, ['']);   // « umu-run "" »
    assert.strictEqual(t.runs[0].env.WINEPREFIX, t.prefix);
    assert.strictEqual(t.uploads.length, 0);
    assert.strictEqual(t.notices[t.notices.length - 1].message, '« Jeu d\'essai » : ta sauvegarde en ligne a été récupérée.');
    assert.strictEqual(t.service.cloudRestoring.size, 0);
  });

  test(kind + ' (Windows) : rien sur le PC : la partie en ligne arrive, sans rien préparer', async () => {
    const t = await setup(kind, { platform: 'win32' });
    await t.service._restoreSavesAfterInstall(t.game, t.src);
    assert.strictEqual(await read(path.join(t.saveDir, 'partie.sav')), 'en ligne');
    assert.strictEqual(t.runs.length, 0);
    assert.strictEqual(t.uploads.length, 0);
  });

  test(kind + ' : une partie différente est déjà là : rien n\'est écrit', async () => {
    const t = await setup(kind);
    await t.makePrefix();
    await write(path.join(t.saveDir, 'partie.sav'), 'sur cet appareil');
    await t.service._restoreSavesAfterInstall(t.game, t.src);
    assert.strictEqual(await read(path.join(t.saveDir, 'partie.sav')), 'sur cet appareil');
    assert.strictEqual(t.uploads.length, 0);
    assert.strictEqual(await exists(t.backups), false);
    assert.match(t.notices[0].message, /une partie existe déjà sur cet appareil/);
  });

  test(kind + ' : rien en ligne, ou jeu sans sauvegarde en ligne : silence, et aucun faux Windows créé', async () => {
    for (const opts of [{ online: false }, { noCloud: true }]) {
      const t = await setup(kind, opts);
      await t.service._restoreSavesAfterInstall(t.game, t.src);
      assert.strictEqual(t.runs.length, 0, JSON.stringify(opts));
      assert.strictEqual(t.notices.length, 0, JSON.stringify(opts));
      assert.strictEqual(await exists(t.prefix), false);
    }
  });

  test(kind + ' : réseau coupé, ou préparation impossible : un message qui renvoie vers le bouton', async () => {
    for (const opts of [{ offline: true }, { broken: true }]) {
      const t = await setup(kind, opts);
      await t.service._restoreSavesAfterInstall(t.game, t.src);
      const last = t.notices[t.notices.length - 1];
      assert.strictEqual(last.error, true, JSON.stringify(opts));
      assert.match(last.message, /n'a pas pu être récupérée/);
      assert.strictEqual(await read(path.join(t.saveDir, 'partie.sav')), null);
    }
  });
}

test('Pendant la récupération : « Jouer » et la comparaison à la main attendent ; un jeu à la fois', async () => {
  const t = await setup('Epic');
  const done = t.service._restoreSavesAfterInstall(t.game, t.src);
  assert.strictEqual(t.service.cloudRestoring.has('g1'), true);
  assert.match((await t.service.cloudSaveCheck('g1', 0)).message, /en cours de copie/);
  await done;
  assert.strictEqual(t.service.cloudRestoring.size, 0);
});

test('Jeu non géré (autre boutique, pas téléchargé par Omni) : rien', async () => {
  const t = await setup('Epic');
  await t.service._restoreSavesAfterInstall(t.game, { launcher: 'Steam', installed: true });
  await t.service._restoreSavesAfterInstall(t.game, { launcher: 'Epic', installed: true });
  assert.strictEqual(t.runs.length, 0);
  assert.strictEqual(t.notices.length, 0);
});

test('« Jouer » est refusé tant que la copie n\'est pas finie', async () => {
  const src = await fsp.readFile(path.join(__dirname, '..', 'src', 'core', 'service.js'), 'utf8');
  assert.match(src, /this\.cloudRestoring && this\.cloudRestoring\.has\(id\)/);
});
