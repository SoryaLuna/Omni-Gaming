'use strict';
// 2.1.5 : sauvegardes en ligne (Epic, GOG). Faux outils : un dossier joue le rôle du « cloud ».
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const cs = require('../src/core/cloudsaves');
const { handles, methods } = require('../src/core/service-cloudsaves');

const write = async (file, text) => { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, text); };
const read = async (file) => fsp.readFile(file, 'utf8').catch(() => null);
const copyTree = async (from, to) => fsp.cp(from, to, { recursive: true, force: true }).catch(e => { if (e.code !== 'ENOENT') throw e; });

// Un PC « Linux » avec le faux Windows du jeu.
async function setup(kind, opts) {
  const o = opts || {};
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-cloud-test-'));
  const prefix = path.join(root, 'home', 'prefix');
  const user = path.join(prefix, 'drive_c', 'users', 'steamuser');
  await fsp.mkdir(path.join(user, 'Documents'), { recursive: true });
  const install = path.join(root, 'jeux', 'Jeu');
  await fsp.mkdir(install, { recursive: true });
  const saveDir = path.join(user, 'AppData', 'Local', 'JeuTest', 'Saves');
  const cloudStore = path.join(root, 'cloud');
  await fsp.mkdir(cloudStore, { recursive: true });
  const logs = [];
  const calls = [];
  const fail = { fetch: false, push: false };
  const cloudRun = async (tmpOrDir, upload) => {
    if (upload) { if (fail.push) return { code: 0, stdout: '', stderr: 'ERROR: boom' }; await fsp.rm(cloudStore, { recursive: true, force: true }); await copyTree(tmpOrDir, cloudStore); await fsp.mkdir(cloudStore, { recursive: true }); }
    else { if (fail.fetch) return { code: 1, stdout: '', stderr: 'ERROR: réseau' }; await copyTree(cloudStore, tmpOrDir); }
    return null;
  };
  let tool;
  if (kind === 'Epic') {
    const configDir = path.join(root, 'legendary');
    await write(path.join(configDir, 'metadata', 'Ibis.json'), JSON.stringify({ metadata: { customAttributes: Object.assign({ CloudSaveFolder: { value: o.folder || '{AppData}/JeuTest/Saves' } }, o.exclude ? { CloudExcludeList: { value: o.exclude } } : {}) } }));
    tool = {
      epic: {
        configDir,
        run: async (args) => {
          calls.push(args.slice());
          const dir = args[args.indexOf('--save-path') + 1];
          const upload = args.includes('--force-upload');
          const bad = await cloudRun(dir, upload);
          if (bad) return bad;
          const n = (await fsp.readdir(cloudStore)).length ? 1 : 0;
          return { code: 0, stdout: '', stderr: '[cli] INFO: Got ' + n + ' remote save game(s)\n' + (upload ? '[core] INFO: Finished uploading savegame.' : '') };
        }
      }
    };
  } else {
    await write(path.join(install, 'goggame-123.info'), '\uFEFF' + JSON.stringify({ clientId: '50000000000000001' }));
    tool = {
      gog: {
        run: async (args) => {
          calls.push(args.slice());
          const bad = await cloudRun(args[0], args.includes('--force-upload'));
          return bad || { code: 0, stdout: '1', stderr: '' };
        }
      }
    };
  }
  const src = kind === 'Epic'
    ? { launcher: 'Epic', externalId: 'Ibis', legendaryApp: 'Ibis', installed: true, installPath: install }
    : { launcher: 'GOG', externalId: '123', omniInstalled: true, installed: true, installPath: install };
  const game = { id: 'g1', title: 'Jeu : d\'essai ?', sources: [src] };
  const backups = path.join(root, 'Documents', 'Omni', 'Sauvegardes en ligne');
  const c = new cs.CloudSaves(Object.assign({
    platform: 'linux', env: {}, home: () => path.join(root, 'home'), documents: () => path.join(root, 'Documents'), backupRoot: () => backups, tmpRoot: path.join(root, 'tmp'),
    log: m => logs.push(m), prefix: () => prefix,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ content: { Windows: { cloudStorage: { enabled: o.enabled !== false, locations: o.locations || [{ name: '__default', location: '<?APPLICATION_DATA_LOCAL?>/JeuTest/Saves' }] } } } }) })
  }, tool));
  const backupFile = async (side, rel) => {
    const games = await fsp.readdir(backups);
    const stamps = await fsp.readdir(path.join(backups, games[0]));
    return read(path.join(backups, games[0], stamps.sort()[0], side, 'Partie', rel));
  };
  return { c, game, src, saveDir, cloudStore, backups, backupFile, logs, calls, fail, root, user, install };
}

for (const kind of ['Epic', 'GOG']) {
  test(kind + ' : regarder ne modifie rien ; les états sont reconnus', async () => {
    const t = await setup(kind);
    let r = await t.c.check(t.game, t.src);
    assert.strictEqual(r.state, 'none', JSON.stringify(r));
    await write(path.join(t.saveDir, 'slot1.sav'), 'pc');
    r = await t.c.check(t.game, t.src);
    assert.strictEqual(r.state, 'pc-only');
    await write(path.join(t.cloudStore, 'slot1.sav'), 'pc');
    assert.strictEqual((await t.c.check(t.game, t.src)).state, 'same');
    await write(path.join(t.cloudStore, 'slot1.sav'), 'nuage');
    r = await t.c.check(t.game, t.src);
    assert.strictEqual(r.state, 'differ');
    assert.strictEqual(r.pc.files, 1);
    assert.strictEqual(r.cloud.files, 1);
    assert.strictEqual(await read(path.join(t.saveDir, 'slot1.sav')), 'pc');
    assert.strictEqual(await read(path.join(t.cloudStore, 'slot1.sav')), 'nuage');
    assert.ok(!t.calls.some(a => a.includes('--force-upload')), 'aucun envoi');
    assert.strictEqual(await read(path.join(t.backups, 'x')), null);
    assert.deepStrictEqual(await fsp.readdir(path.join(t.root, 'tmp')), [], 'le dossier temporaire est retiré');
  });

  test(kind + ' : garder celle en ligne : copie de secours des deux, puis le PC devient identique ; l\'outil n\'écrit jamais dans la partie', async () => {
    const t = await setup(kind);
    await write(path.join(t.saveDir, 'slot1.sav'), 'pc');
    await write(path.join(t.saveDir, 'seulement-pc.sav'), 'x');
    await write(path.join(t.cloudStore, 'slot1.sav'), 'nuage');
    await write(path.join(t.cloudStore, 'sous', 'slot2.sav'), 'nuage2');
    const r = await t.c.check(t.game, t.src);
    const done = await t.c.apply(t.game, t.src, 'cloud', r.token);
    assert.ok(done.ok, JSON.stringify(done));
    assert.strictEqual(await read(path.join(t.saveDir, 'slot1.sav')), 'nuage');
    assert.strictEqual(await read(path.join(t.saveDir, 'sous', 'slot2.sav')), 'nuage2');
    assert.strictEqual(await read(path.join(t.saveDir, 'seulement-pc.sav')), null);
    assert.strictEqual(await t.backupFile('PC', 'slot1.sav'), 'pc');
    assert.strictEqual(await t.backupFile('PC', 'seulement-pc.sav'), 'x');
    assert.strictEqual(await t.backupFile('En ligne', 'slot1.sav'), 'nuage');
    assert.ok(t.calls.every(a => !a.includes(t.saveDir)), 'le dossier de la partie n\'est jamais donné à l\'outil pour écrire');
    assert.ok(t.logs.every(l => !l.includes(t.root)), 'aucun chemin dans le journal');
  });

  test(kind + ' : garder celle du PC : la version en ligne est d\'abord gardée, puis remplacée et vérifiée', async () => {
    const t = await setup(kind);
    await write(path.join(t.saveDir, 'slot1.sav'), 'pc');
    await write(path.join(t.cloudStore, 'slot1.sav'), 'nuage');
    const r = await t.c.check(t.game, t.src);
    const done = await t.c.apply(t.game, t.src, 'pc', r.token);
    assert.ok(done.ok, JSON.stringify(done));
    assert.strictEqual(await read(path.join(t.cloudStore, 'slot1.sav')), 'pc');
    assert.strictEqual(await read(path.join(t.saveDir, 'slot1.sav')), 'pc');
    assert.strictEqual(await t.backupFile('En ligne', 'slot1.sav'), 'nuage');
  });

  test(kind + ' : rien sans accord : changement depuis l\'affichage, lecture en ligne impossible, envoi raté', async () => {
    const t = await setup(kind);
    await write(path.join(t.saveDir, 'slot1.sav'), 'pc');
    await write(path.join(t.cloudStore, 'slot1.sav'), 'nuage');
    const r = await t.c.check(t.game, t.src);
    await write(path.join(t.saveDir, 'slot1.sav'), 'pc, une partie plus loin');
    const changed = await t.c.apply(t.game, t.src, 'cloud', r.token);
    assert.strictEqual(changed.changed, true);
    assert.strictEqual(await read(path.join(t.saveDir, 'slot1.sav')), 'pc, une partie plus loin');

    t.fail.fetch = true;
    const off = await t.c.apply(t.game, t.src, 'cloud', changed.token);
    assert.strictEqual(off.ok, false);
    assert.match(off.message, /en ligne n'a pas pu être lue/);
    assert.strictEqual(await read(path.join(t.saveDir, 'slot1.sav')), 'pc, une partie plus loin');

    t.fail.fetch = false; t.fail.push = true;
    const push = await t.c.apply(t.game, t.src, 'pc', changed.token);
    assert.strictEqual(push.ok, false);
    assert.strictEqual(await read(path.join(t.saveDir, 'slot1.sav')), 'pc, une partie plus loin');
    assert.strictEqual(await read(path.join(t.cloudStore, 'slot1.sav')), 'nuage');
  });
}

test('Epic : les fichiers écartés par l\'éditeur ne comptent pas et ne sont jamais effacés', async () => {
  const t = await setup('Epic', { exclude: '*.log,cache/' });
  await write(path.join(t.saveDir, 'slot1.sav'), 'pc');
  await write(path.join(t.saveDir, 'jeu.log'), 'journal');
  await write(path.join(t.saveDir, 'cache', 'a.bin'), 'cache');
  await write(path.join(t.cloudStore, 'slot1.sav'), 'nuage');
  const r = await t.c.check(t.game, t.src);
  assert.strictEqual(r.pc.files, 1);
  assert.ok((await t.c.apply(t.game, t.src, 'cloud', r.token)).ok);
  assert.strictEqual(await read(path.join(t.saveDir, 'jeu.log')), 'journal');
  assert.strictEqual(await read(path.join(t.saveDir, 'cache', 'a.bin')), 'cache');
});

test('Un dossier trop large (AppData, Documents, My Games, dossier du jeu entier) est refusé sans rien toucher', async () => {
  for (const [kind, o] of [
    ['Epic', { folder: '{AppData}' }], ['Epic', { folder: '{UserDir}/My Games' }], ['Epic', { folder: '{InstallDir}' }], ['Epic', { folder: '{UserProfile}/../..' }],
    ['GOG', { locations: [{ name: '__default', location: '<?DOCUMENTS?>' }] }], ['GOG', { locations: [{ name: '__default', location: '<?INSTALL?>' }] }],
    ['GOG', { locations: [{ name: '__default', location: '<?INSTALL?>/../..' }] }], ['GOG', { locations: [{ name: '__default', location: '<?INCONNU?>/x' }] }]
  ]) {
    const t = await setup(kind, o);
    await write(path.join(t.user, 'Documents', 'perso.txt'), 'à moi');
    const r = await t.c.check(t.game, t.src);
    assert.strictEqual(r.ok, false, JSON.stringify(o));
    assert.match(r.message, /pas sûr|ne sait pas retrouver/, JSON.stringify(o));
    assert.strictEqual(t.calls.length, 0, 'aucun outil lancé : ' + JSON.stringify(o));
    assert.strictEqual(await read(path.join(t.user, 'Documents', 'perso.txt')), 'à moi');
  }
});

test('Sans sauvegarde en ligne chez l\'éditeur, ou sans avoir lancé le jeu sous Linux : un message clair', async () => {
  const gog = await setup('GOG', { enabled: false });
  assert.match((await gog.c.check(gog.game, gog.src)).message, /pas de sauvegarde en ligne chez GOG/);
  const t = await setup('Epic');
  await fsp.rm(path.join(t.root, 'home', 'prefix'), { recursive: true, force: true });
  assert.match((await t.c.check(t.game, t.src)).message, /Lance ce jeu une fois/);
});

test('Le service refuse un jeu en cours, ou un jeu non téléchargé par Omni', async () => {
  assert.strictEqual(handles({ launcher: 'Epic', installed: true }), false);
  assert.strictEqual(handles({ launcher: 'GOG', installed: true, omniInstalled: true, os: 'linux' }), false);
  assert.strictEqual(handles({ launcher: 'GOG', installed: true, omniInstalled: true }), true);
  const svc = Object.assign({ library: { games: [{ id: 'a', sources: [{ launcher: 'GOG', installed: true, omniInstalled: true }] }] }, running: new Map([['a', {}]]), launching: new Map(), cloudSaves: {} }, methods);
  assert.match((await svc.cloudSaveCheck('a', 0)).message, /Ferme le jeu/);
  assert.match((await svc.cloudSaveApply('a', 7, 'pc', '')).message, /pas disponibles/);
});
