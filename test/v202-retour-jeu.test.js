// 2.0.2 (demandé : « c'est encore très long ») : Omni revient même quand Steam met plusieurs secondes à noter que le jeu est fermé.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

function fakeTime() {
  let now = 0;
  const queue = [];
  return {
    clock: () => now,
    sleep: ms => new Promise(resolve => { queue.push({ at: now + ms, resolve }); }),
    async run(until, step) {
      for (let i = 0; i < 200 && !queue.length; i++) await new Promise(r => setImmediate(r));   // le suivi a le temps de démarrer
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

// Une partie Steam : le jeu se ferme à 33,5 s ; Steam ne le note que « lag » millisecondes plus tard ; « seeFrom » : quand les programmes deviennent visibles.
async function session({ lag = 0, seeFrom = 0, closeAt = 33500 } = {}) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-retour2-'));
  const time = fakeTime();
  const world = { running: true, closedAt: 0, backAt: 0, logs: [] };
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: (c, p) => { if (c === 'game' && !p.running.length && !world.backAt) world.backAt = time.clock(); },
    sleep: time.sleep, clock: time.clock, enrichDelayMs: 0, log: m => world.logs.push(time.clock() + ' ' + String(m)),
    isSteamAppRunning: async () => world.running || time.clock() < world.closedAt + lag,
    isPathRunning: async () => world.running && time.clock() >= seeFrom,
    findGamePids: async () => (world.running && time.clock() >= seeFrom ? [4321] : []),
    isPidAlive: () => world.running
  });
  await svc.init();
  const g = lib.upsert(svc.library, { title: 'A', launcher: 'Steam', externalId: '570', installPath: 'C:\\Steam\\steamapps\\common\\A', installed: true }, '2026-12-01T10:00:00Z').game;
  await svc.launch(g.id, 0, 'play');
  await time.run(900000, async now => {
    if (world.running && now >= closeAt) { world.running = false; world.closedAt = now; }
    if (!world.backAt && world.logs.some(m => /fin de la partie reconnue/.test(m))) await svc.idle();   // l'enregistrement du temps joué écrit vraiment sur le disque
  });
  await svc.idle();
  await fsp.rm(dir, { recursive: true, force: true });
  return world;
}

test('2.0.2 : Steam en retard de 13 secondes : Omni revient quelques secondes après lui, pas un demi-tour de minute plus tard', async () => {
  const w = await session({ lag: 13500 });
  assert.ok(w.backAt > 0);
  assert.ok(w.backAt - w.closedAt <= 19000, 'retour en ' + (w.backAt - w.closedAt) + ' ms');
  assert.ok(w.logs.some(m => /programmes du jeu se sont fermés/.test(m)) && w.logs.some(m => /fin de la partie reconnue/.test(m)), 'le journal permet de mesurer');
});

test('2.0.2 : sans retard, le retour se fait en trois secondes environ', async () => {
  const w = await session();
  assert.ok(w.backAt - w.closedAt <= 4000, 'retour en ' + (w.backAt - w.closedAt) + ' ms');
});

test('2.0.2 : un jeu long à démarrer (plus d\'une minute) est tout de même surveillé chaque seconde', async () => {
  const w = await session({ seeFrom: 150000, closeAt: 333500 });
  assert.ok(w.backAt - w.closedAt <= 4000, 'retour en ' + (w.backAt - w.closedAt) + ' ms');
});
