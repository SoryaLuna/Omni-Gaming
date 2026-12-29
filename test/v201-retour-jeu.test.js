// 2.0.1 (demandé) : revenir plus vite dans Omni après un jeu (Windows) : les programmes du jeu sont surveillés chaque seconde.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const procwatch = require('../src/core/procwatch');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

// Une horloge à soi : chaque attente avance le temps et laisse tourner le reste.
function fakeTime() {
  let now = 0;
  const waits = [];
  const queue = [];
  return {
    clock: () => now, waits,
    sleep: ms => new Promise(resolve => { queue.push({ at: now + ms, resolve, ms }); }),
    async run(until, step) {
      while (queue.length && now < until) {
        queue.sort((a, b) => a.at - b.at);
        const next = queue.shift();
        now = next.at;
        next.resolve();
        for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
        if (step) await step(now);
      }
    }
  };
}

async function session(findPids) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-retour-'));
  const time = fakeTime();
  const world = { running: true, closedAt: 0, backAt: 0, finds: 0 };
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: (c, p) => { if (c === 'game' && !p.running.length && !world.backAt) world.backAt = time.clock(); },
    sleep: time.sleep, clock: time.clock, enrichDelayMs: 0, log: () => {},
    isProcessRunning: async () => world.running,
    findGamePids: findPids ? async () => { world.finds++; return world.running ? [4321] : []; } : null,
    isPidAlive: findPids ? () => world.running : null
  });
  await svc.init();
  const g = lib.upsert(svc.library, { title: 'A', launcher: 'EA', externalId: '1', exe: 'C:\\Jeux\\A\\a.exe', installed: true }, '2026-12-01T10:00:00Z').game;
  await svc.launch(g.id, 0, 'play');
  // Le jeu se ferme juste après un relevé (le pire moment pour le relevé ordinaire).
  await time.run(600000, async now => { if (world.running && now >= 33500) { world.running = false; world.closedAt = now; } });
  await fsp.rm(dir, { recursive: true, force: true });
  return world;
}

test('avec les numéros des programmes : Omni voit la fermeture en quelques secondes', async () => {
  const fast = await session(true);
  assert.ok(fast.backAt > 0);
  assert.ok(fast.backAt - fast.closedAt <= 6000, 'retour en ' + (fast.backAt - fast.closedAt) + ' ms');
  const slow = await session(false);
  assert.ok(slow.backAt - slow.closedAt > 10000, 'sans eux : ' + (slow.backAt - slow.closedAt) + ' ms');
});

test('les numéros sont demandés à Windows seulement, en lecture, avec le dossier caché dans la commande', async () => {
  let asked = null;
  const exec = async (file, args) => { asked = { file, args }; return { code: 0, stdout: '4321\r\n12\r\nabc\r\n3\r\n' }; };
  assert.deepEqual(await procwatch.gamePids({ dir: 'C:\\Jeux\\Editeur\\A', exe: 'a.exe' }, exec, 'win32'), [4321, 12]);
  assert.equal(asked.file, 'powershell.exe');
  const script = Buffer.from(asked.args[asked.args.length - 1], 'base64').toString('utf16le');
  assert.ok(!script.includes('Editeur') && !/Stop-Process|Kill/i.test(script));
  asked = null;
  assert.deepEqual(await procwatch.gamePids({ dir: 'C:\\Jeux', exe: 'explorer.exe' }, exec, 'win32'), [], 'dossier trop large et lanceur : rien');
  assert.deepEqual(await procwatch.gamePids({ dir: 'C:\\Jeux\\Editeur\\A' }, exec, 'linux'), []);
  assert.equal(asked, null);
  assert.ok(procwatch.isPidAlive(process.pid));
  assert.ok(!procwatch.isPidAlive(2147483646));
});
