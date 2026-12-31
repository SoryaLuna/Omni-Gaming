'use strict';
// 2.1.7 : au lancement, si les deux parties sont différentes, Omni demande laquelle utiliser (choix retenu possible) ; à la fermeture du jeu,
// la partie est envoyée en ligne ; rien n'écrase une partie que quelqu'un n'a pas choisie.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const cs = require('../src/core/cloudsaves');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

const write = async (file, text) => { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, text); };
const read = async (file) => fsp.readFile(file, 'utf8').catch(() => null);

// Un PC Windows avec un jeu Epic téléchargé par Omni. « world » commande ce qui se passe : réseau, envoi, partie jouée.
async function setup(opts) {
  const o = opts || {};
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-cloud-test-'));
  const home = path.join(root, 'home');
  const user = path.join(home, 'profil');
  await fsp.mkdir(path.join(user, 'Documents'), { recursive: true });
  const install = path.join(root, 'jeux', 'Jeu');
  await fsp.mkdir(install, { recursive: true });
  const saveFile = path.join(user, 'AppData', 'Local', 'JeuTest', 'Saves', 'partie.sav');
  const cloudDir = path.join(root, 'cloud');
  const cloudFile = path.join(cloudDir, 'partie.sav');
  await fsp.mkdir(cloudDir, { recursive: true });
  if (o.cloud !== null) await write(cloudFile, o.cloud || 'en ligne');
  if (o.pc !== null) await write(saveFile, o.pc || 'sur le PC');

  const world = { offline: false, uploadFails: false, uploads: 0, downloads: 0, launched: 0, detected: true, polls: 0, during: async () => write(saveFile, 'partie jouée') };
  const configDir = path.join(root, 'legendary');
  await write(path.join(configDir, 'metadata', 'Ibis.json'), JSON.stringify({ metadata: { customAttributes: o.noCloud ? {} : { CloudSaveFolder: { value: '{AppData}/JeuTest/Saves' } } } }));
  const run = async (args) => {
    if (world.offline) return { code: 1, stdout: '', stderr: 'ERROR: réseau' };
    const dir = args[args.indexOf('--save-path') + 1];
    if (args.includes('--force-upload')) {
      if (world.uploadFails) return { code: 1, stdout: '', stderr: 'ERROR: envoi' };
      world.uploads++;
      await fsp.rm(cloudDir, { recursive: true, force: true });
      await fsp.cp(dir, cloudDir, { recursive: true });
      return { code: 0, stdout: '', stderr: '[cli] INFO: Finished uploading savegame' };
    }
    world.downloads++;
    await fsp.cp(cloudDir, dir, { recursive: true });
    return { code: 0, stdout: '', stderr: '[cli] INFO: Got ' + ((await fsp.readdir(cloudDir)).length ? 1 : 0) + ' remote save game(s)\n' };
  };
  const logs = [];
  const notices = [];
  const backups = path.join(user, 'Documents', 'Omni', 'Sauvegardes en ligne');
  const cloudSaves = new cs.CloudSaves({
    platform: 'win32', env: { USERPROFILE: user }, home: () => home, documents: () => path.join(user, 'Documents'), backupRoot: () => backups,
    tmpRoot: path.join(root, 'tmp'), log: m => logs.push(m), epic: { configDir, run }
  });
  const svc = new Service({
    libraryFile: new JsonFile(path.join(root, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(root, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: (c, p) => { if (c === 'notice') notices.push(p); }, sleep: async () => {}, enrichDelayMs: 0, log: m => logs.push(m),
    platform: 'win32', cloudSaves,
    epic: { legendary: { launch: async () => { world.launched++; world.polls = 0; return { ok: true }; } } },
    // Le jeu « tourne » pendant deux relevés ; au premier, il écrit sa partie.
    isPathRunning: async () => {
      if (!world.detected) return false;
      world.polls++;
      if (world.polls === 1) await world.during();
      return world.polls < 3;
    },
    track: { startWaitMs: 9000, startPollMs: 3000, pollMs: 30000, flushEvery: 20, minSeconds: 60, saveSettleMs: 0 }
  });
  await svc.init();
  const game = lib.upsert(svc.library, { title: 'Jeu d\'essai', launcher: 'Epic', externalId: 'Ibis', legendaryApp: 'Ibis', installed: true, installPath: install }, '2026-12-01T10:00:00Z').game;
  const src = game.sources[0];
  const play = async (answer) => {
    const r = await svc.launch(game.id, 0, 'play', answer);
    await svc.idle();
    await svc.cloudChain;
    return r;
  };
  const last = () => (notices.length ? notices[notices.length - 1].message : '');
  return { svc, game, src, world, saveFile, cloudFile, backups, notices, logs, play, last, root };
}

const answerTo = (r, choice, remember) => ({ choice, token: r.saveChoice.token, remember: !!remember });

test('parties différentes : la question est posée, rien n\'est lancé ni modifié', async () => {
  const t = await setup();
  const r = await t.play();
  assert.strictEqual(r.ok, false);
  assert.ok(r.saveChoice);
  assert.deepStrictEqual([r.saveChoice.gameId, r.saveChoice.index, r.saveChoice.unsent, r.saveChoice.remembered], [t.game.id, 0, false, '']);
  assert.strictEqual(r.saveChoice.pc.files, 1);
  assert.strictEqual(r.saveChoice.cloud.files, 1);
  assert.strictEqual(t.world.launched, 0);
  assert.strictEqual(await read(t.saveFile), 'sur le PC');
  assert.strictEqual(await read(t.cloudFile), 'en ligne');
});

test('choix « ce PC » : le jeu démarre, puis la partie jouée est envoyée, avec copie de secours', async () => {
  const t = await setup();
  const r = await t.play(answerTo(await t.play(), 'pc'));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(t.world.launched, 1);
  assert.strictEqual(await read(t.cloudFile), 'partie jouée');
  assert.strictEqual(t.world.uploads, 1);
  assert.strictEqual(t.src.savePending, undefined);
  assert.strictEqual(t.src.saveChoice, undefined);
  assert.strictEqual(t.last(), '« Jeu d\'essai » : ta partie a été envoyée en ligne.');
  assert.ok((await fsp.readdir(path.join(t.backups, 'Jeu d\'essai (Epic)'))).length >= 1);
});

test('choix « en ligne » retenu : récupérée avant de jouer ; la fois suivante, plus de question', async () => {
  const t = await setup();
  t.world.during = async () => { assert.strictEqual(await read(t.saveFile), 'en ligne'); await write(t.saveFile, 'niveau 2'); };
  const r = await t.play(answerTo(await t.play(), 'cloud', true));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(t.src.saveChoice, 'cloud');
  assert.strictEqual(await read(t.cloudFile), 'niveau 2');
  // Un autre appareil joue : au lancement suivant, la partie en ligne est prise sans rien demander.
  await write(t.cloudFile, 'niveau 3 ailleurs');
  t.world.during = async () => {};
  const again = await t.play();
  assert.strictEqual(again.ok, true);
  assert.strictEqual(again.message, '« Jeu d\'essai » démarre avec la partie en ligne (ton choix retenu).');
  assert.strictEqual(await read(t.saveFile), 'niveau 3 ailleurs');
});

test('choix retenu « en ligne », mais la partie d\'ici a avancé sans être envoyée : la question revient', async () => {
  const t = await setup();
  await t.play(answerTo(await t.play(), 'cloud', true));
  await write(t.saveFile, 'joué hors d\'Omni');
  await write(t.cloudFile, 'autre appareil');
  const r = await t.play();
  assert.strictEqual(r.saveChoice.unsent, true);
  assert.strictEqual(r.saveChoice.remembered, 'cloud');
  assert.strictEqual(await read(t.saveFile), 'joué hors d\'Omni');
});

test('choix retenu « ce PC » : plus de question quand la version en ligne change', async () => {
  const t = await setup();
  await t.play(answerTo(await t.play(), 'pc', true));
  await write(t.cloudFile, 'autre appareil');
  t.world.during = async () => {};
  const r = await t.play();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(await read(t.saveFile), 'partie jouée');
  assert.strictEqual(await read(t.cloudFile), 'partie jouée');
});

test('la version en ligne change pendant la partie : rien n\'est envoyé, et la question revient', async () => {
  const t = await setup();
  t.world.during = async () => { await write(t.saveFile, 'partie jouée'); await write(t.cloudFile, 'autre appareil'); };
  await t.play(answerTo(await t.play(), 'pc', true));
  assert.strictEqual(await read(t.cloudFile), 'autre appareil');
  assert.strictEqual(t.world.uploads, 0);
  assert.match(t.last(), /a changé pendant que tu jouais/);
  assert.strictEqual(t.src.savePending, true);
  const r = await t.play();
  assert.strictEqual(r.saveChoice.unsent, true);
});

test('envoi raté : message, la partie reste ici, et la question revient même avec un choix retenu', async () => {
  const t = await setup();
  t.world.during = async () => { await write(t.saveFile, 'partie jouée'); t.world.uploadFails = true; };
  await t.play(answerTo(await t.play(), 'pc', true));
  assert.strictEqual(t.last(), '« Jeu d\'essai » : envoi impossible. Ta partie reste sur ce PC, Omni reposera la question au prochain lancement.');
  assert.strictEqual(await read(t.saveFile), 'partie jouée');
  assert.strictEqual(await read(t.cloudFile), 'en ligne');
  t.world.uploadFails = false;
  const r = await t.play();
  assert.strictEqual(r.saveChoice.unsent, true);
});

test('sans Internet au lancement : le jeu démarre avec la partie d\'ici et rien n\'écrase la version en ligne', async () => {
  const t = await setup();
  t.world.offline = true;
  t.world.during = async () => { await write(t.saveFile, 'partie jouée'); t.world.offline = false; };
  const r = await t.play();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.message, '« Jeu d\'essai » : sauvegarde en ligne illisible, le jeu démarre avec la partie de ce PC.');
  assert.strictEqual(await read(t.cloudFile), 'en ligne');
  assert.strictEqual(t.world.uploads, 0);
  assert.match(t.last(), /n'avait pas pu être lue au lancement/);
  assert.ok((await t.play()).saveChoice);
});

test('rien sur le PC : la partie en ligne est récupérée avant de jouer', async () => {
  const t = await setup({ pc: null });
  t.world.during = async () => { assert.strictEqual(await read(t.saveFile), 'en ligne'); };
  const r = await t.play();
  assert.strictEqual(r.ok, true);
  assert.match(r.message, /qui vient d'être récupérée/);
  assert.strictEqual(t.world.uploads, 0);
  assert.strictEqual(t.src.savePending, undefined);
});

test('rien en ligne : pas de question, la première partie est envoyée après le jeu', async () => {
  const t = await setup({ cloud: null, pc: null });
  const r = await t.play();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(await read(t.cloudFile), 'partie jouée');
});

test('jeu sans sauvegarde en ligne : lancé comme avant, sans rien noter', async () => {
  const t = await setup({ noCloud: true });
  const r = await t.play();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(t.world.downloads + t.world.uploads, 0);
  assert.strictEqual(t.src.savePending, undefined);
  assert.strictEqual(t.notices.length, 0);
});

test('jeu jamais vu à l\'écran : message, rien d\'envoyé, la question reviendra', async () => {
  const t = await setup();
  const first = await t.play();
  t.world.detected = false;
  await t.play(answerTo(first, 'pc'));
  assert.strictEqual(t.world.uploads, 0);
  assert.match(t.last(), /n'a pas vu le jeu se lancer/);
  assert.strictEqual(t.src.savePending, true);
});

test('fermeture forcée : la partie n\'est pas envoyée toute seule', async () => {
  const t = await setup();
  const first = await t.play();
  t.svc.killGame = async () => ({ ok: true, killed: 1 });
  t.world.during = async () => { await write(t.saveFile, 'coupée'); await t.svc.forceCloseGame(''); };
  await t.play(answerTo(first, 'pc'));
  assert.strictEqual(t.world.uploads, 0);
  assert.strictEqual(t.src.savePending, true);
});

test('lancement raté : rien n\'est noté ; réponse périmée : la question est reposée', async () => {
  const t = await setup();
  const first = await t.play();
  const stale = await t.play({ choice: 'cloud', token: 'autre', remember: true });
  assert.ok(stale.saveChoice);
  assert.strictEqual(await read(t.saveFile), 'sur le PC');
  t.svc.epic.legendary.launch = async () => ({ ok: false, message: 'Legendary refuse.' });
  const r = await t.play(answerTo(stale, 'pc'));
  assert.strictEqual(r.ok, false);
  assert.strictEqual(t.src.savePending, undefined);
  assert.ok(first.saveChoice);
});

test('jeux déjà installés : à l\'ouverture, récupération seulement là où il n\'y a aucune partie, une seule fois', async () => {
  const empty = await setup({ pc: null });
  await empty.svc.sweepSaves();
  assert.strictEqual(await read(empty.saveFile), 'en ligne');
  assert.strictEqual(empty.last(), '« Jeu d\'essai » : ta sauvegarde en ligne a été récupérée.');
  assert.strictEqual(empty.src.saveSwept, true);
  const count = empty.world.downloads;
  await empty.svc.sweepSaves();
  assert.strictEqual(empty.world.downloads, count);

  const kept = await setup();
  await kept.svc.sweepSaves();
  assert.strictEqual(await read(kept.saveFile), 'sur le PC');
  assert.strictEqual(kept.notices.length, 0);

  const down = await setup({ pc: null });
  down.world.offline = true;
  await down.svc.sweepSaves();
  assert.strictEqual(down.src.saveSwept, undefined, 'réessayé à la prochaine ouverture');
  assert.strictEqual(down.notices.length, 0);
});

test('le choix de la fiche : enregistré, effacé, et refusé pour une valeur inconnue', async () => {
  const t = await setup();
  assert.strictEqual((await t.svc.setSaveChoice(t.game.id, 0, 'cloud')).ok, true);
  assert.strictEqual(t.src.saveChoice, 'cloud');
  assert.strictEqual((await t.svc.setSaveChoice(t.game.id, 0, 'tout')).ok, false);
  assert.strictEqual((await t.svc.setSaveChoice(t.game.id, 0, '')).ok, true);
  assert.strictEqual(t.src.saveChoice, undefined);
});

test('2.2 copies de secours : les 5 plus récentes par jeu, sans toucher aux dossiers de la personne', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-copies-'));
  let t = Date.UTC(2026, 11, 20, 10, 0, 0);
  const saves = new cs.CloudSaves({ backupRoot: () => root, now: () => (t += 3600000), log: () => {} });
  const sides = [{ name: 'a', place: { dir: root }, pc: [], cloudDir: root, cloud: [] }];
  const gameRoot = path.join(root, 'Jeu (GOG)');
  await write(path.join(gameRoot, '2001-01-01 10h00m00s', 'notes.txt'), 'à moi');   // autre chose dedans : jamais touché
  await write(path.join(gameRoot, 'ma copie', 'PC', 'partie.sav'), 'à moi');          // dossier renommé : jamais touché
  const made = [];
  for (let i = 0; i < 8; i++) made.push(path.basename(path.dirname(path.dirname((await saves._keepBoth({ title: 'Jeu' }, { launcher: 'GOG' }, sides)).pcBackup(0)))));
  const names = await fsp.readdir(gameRoot);
  assert.deepStrictEqual(names.sort(), ['2001-01-01 10h00m00s', 'ma copie'].concat(made.slice(-5)).sort());
  assert.strictEqual(await read(path.join(gameRoot, 'ma copie', 'PC', 'partie.sav')), 'à moi');
});
