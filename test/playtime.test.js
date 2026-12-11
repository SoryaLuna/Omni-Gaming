'use strict';
// Temps de jeu des jeux hors Steam, suivi par Omni Gaming (lecture seule des programmes en cours).
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

async function make(isProcessRunning, extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-play-'));
  const events = [];
  const logs = [];
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: (c, p) => events.push([c, p]), sleep: async () => {}, enrichDelayMs: 0, log: m => logs.push(m),
    isProcessRunning,
    track: { startWaitMs: 9000, startPollMs: 3000, pollMs: 30000, flushEvery: 20, minSeconds: 60 }
  }, extra || {}));
  await svc.init();
  return { svc, events, logs };
}

// Faux « tasklist » : le jeu démarre au 3e appel et tourne pendant `n` relevés.
function runningFor(startAt, n) {
  let calls = 0;
  const f = async () => { calls++; return calls >= startAt && calls < startAt + n; };
  f.calls = () => calls;
  return f;
}

test('le temps passé est ajouté à la fiche quand le jeu se ferme (jeu hors Steam)', async () => {
  const proc = runningFor(3, 11);      // démarre au 3e relevé, puis 10 relevés « en cours »
  const { svc, events } = await make(proc);
  const g = lib.upsert(svc.library, { title: 'Mass Effect', launcher: 'EA', externalId: 'ME', exe: 'E:\\Jeux\\ME\\MassEffect.exe', installed: true, hours: 1.5 }, '2026-12-01T10:00:00Z').game;
  const r = await svc.launch(g.id, 0, 'play');
  assert.strictEqual(r.ok, true);
  await svc.idle();
  // 10 relevés × 30 s = 300 s = 5 min = 0,083 h  → 1,5 + 0,08
  assert.strictEqual(g.sources[0].hours, 1.58);
  assert.ok(g.sources[0].lastPlayed);
  assert.ok(events.some(e => e[0] === 'library' && e[1].reason === 'playtime'));
  assert.strictEqual(svc.tracking.size, 0);
});

test('le jeu ne démarre jamais, ou ne tient que quelques secondes : rien n\'est compté', async () => {
  const never = await make(async () => false);
  const a = lib.upsert(never.svc.library, { title: 'A', launcher: 'EA', externalId: '1', exe: 'C:\\a.exe' }, '2026-12-01T10:00:00Z').game;
  await never.svc.launch(a.id, 0, 'play');
  await never.svc.idle();
  assert.strictEqual(a.sources[0].hours, 0);
  assert.ok(never.logs.some(l => /n'a pas démarré/.test(l)));

  const proc = runningFor(1, 1);       // un seul relevé « en cours » : 30 s < 60 s
  const brief = await make(proc);
  const b = lib.upsert(brief.svc.library, { title: 'B', launcher: 'EA', externalId: '2', exe: 'C:\\b.exe' }, '2026-12-01T10:00:00Z').game;
  await brief.svc.launch(b.id, 0, 'play');
  await brief.svc.idle();
  assert.strictEqual(b.sources[0].hours, 0);
});

test('un jeu sans .exe ni dossier connu n\'est pas suivi (il reste « en cours » un court moment) ; pas de double suivi', async () => {
  let asked = 0;
  const { svc, events } = await make(async () => { asked++; return false; }, { track: { startWaitMs: 9000, startPollMs: 3000, pollMs: 30000, flushEvery: 20, minSeconds: 60, untrackedGraceMs: 20 } });
  const n = lib.upsert(svc.library, { title: 'N', launcher: 'GOG', externalId: '11', launchUri: 'goggalaxy://openGameView/11' }, '2026-12-01T10:00:00Z').game;
  await svc.launch(n.id, 0, 'play');
  await svc.idle();
  assert.strictEqual(asked, 0, 'rien à surveiller');
  assert.deepStrictEqual(svc.runningList().map(r => r.state), ['starting'], 'en cours pendant un court moment');
  await new Promise(r => setTimeout(r, 60));
  assert.deepStrictEqual(svc.runningList(), [], 'puis libéré');
  assert.ok(events.filter(e => e[0] === 'game').length >= 2);
  const x = lib.upsert(svc.library, { title: 'X', launcher: 'EA', externalId: '12', exe: 'C:\\Jeux\\X\\x.exe' }, '2026-12-01T10:00:00Z').game;
  const first = svc._trackPlaytime(x, x.sources[0]);
  const second = svc._trackPlaytime(x, x.sources[0]);
  assert.ok(first && second === null, 'un seul suivi à la fois par jeu');
  await svc.idle();
  // Nom de fichier étrange : ignoré (le nom est passé à tasklist) ; rien à surveiller non plus
  const y = lib.upsert(svc.library, { title: 'Y', launcher: 'EA', externalId: '13', exe: 'C:\\y;calc.exe' }, '2026-12-01T10:00:00Z').game;
  assert.strictEqual(svc._trackPlaytime(y, y.sources[0]), null);
});

test('Steam : le temps est mesuré par le dossier du jeu, gardé à part (« localHours »), jamais ajouté aux heures de Steam', async () => {
  const seenDirs = [];
  let calls = 0;
  const isPathRunning = async dir => { seenDirs.push(dir); calls++; return calls >= 2 && calls < 2 + 11; };   // démarre au 2e relevé, puis 10 relevés
  const { svc, events } = await make(async () => false, { isPathRunning });
  const g = lib.upsert(svc.library, { title: 'Hades', launcher: 'Steam', externalId: '1145360', installed: true, hours: 40, lastPlayed: '2026-11-01T10:00:00Z', installPath: 'D:\\SteamLibrary\\steamapps\\common\\Hades' }, '2026-12-01T10:00:00Z').game;
  const states = [];
  svc.emit = (c, p) => { events.push([c, p]); if (c === 'game') states.push(p.running.map(r => r.state).join('')); };
  const r = await svc.launch(g.id, 0, 'play');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(svc.runningList().map(x => x.id), [g.id], 'en cours dès le lancement');
  await svc.idle();
  const s = g.sources[0];
  assert.strictEqual(s.hours, 40, 'les heures de Steam ne sont pas touchées');
  assert.strictEqual(s.localHours, 0.08, '10 relevés × 30 s mesurés par Omni Gaming');
  assert.ok(s.localLastPlayed && s.localLastPlayed > '2026-11-01');
  assert.deepStrictEqual(seenDirs.slice(0, 1), ['D:\\SteamLibrary\\steamapps\\common\\Hades']);
  assert.ok(g.lastLaunchedAt, 'dernier lancement noté');
  assert.deepStrictEqual(states, ['starting', 'running', ''], 'starting → running → libéré');
  assert.deepStrictEqual(svc.runningList(), []);
  // affichage : la plus grande des deux valeurs, jamais la somme
  const F = require('../src/shared/filter');
  assert.strictEqual(F.gameHours(g), 40);
  s.hours = 0;
  assert.strictEqual(F.gameHours(g), 0.1);
  assert.strictEqual(F.lastPlayedAt(g), s.localLastPlayed, 'la partie mesurée est la plus récente');
  assert.ok(svc.getState().running.length === 0 && Array.isArray(svc.getState().running));
});

test('jeu lancé par un launcher tiers : reconnu par son dossier d\'installation même sans .exe connu', async () => {
  let calls = 0;
  const { svc } = await make(null, { isPathRunning: async () => { calls++; return calls >= 3 && calls < 3 + 4; } });
  const g = lib.upsert(svc.library, { title: 'Heroic', launcher: 'GOG', externalId: '77', installed: true, installPath: 'E:\\GOG Games\\Heroic Quest', launchUri: 'goggalaxy://openGameView/77' }, '2026-12-01T10:00:00Z').game;
  await svc.launch(g.id, 0, 'play');
  await svc.idle();
  assert.strictEqual(g.sources[0].hours, 0.03, '3 relevés × 30 s = 90 s');
  assert.ok(g.sources[0].lastPlayed);
});

test('installation : aucun suivi', async () => {
  let asked = 0;
  const { svc } = await make(async () => { asked++; return false; });
  const g = lib.upsert(svc.library, { title: 'I', launcher: 'EA', externalId: '1', exe: 'C:\\i.exe', installUri: 'origin2://game/launch?offerIds=1' }, '2026-12-01T10:00:00Z').game;
  await svc.launch(g.id, 0, 'install');
  await svc.idle();
  assert.strictEqual(asked, 0);
});
