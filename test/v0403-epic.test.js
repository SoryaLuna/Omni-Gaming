'use strict';
// 0.40.3 : le nouveau launcher d'Epic range ses jeux installés dans installations.jsonl ; la détection Epic doit toujours être écrite dans le journal.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const epic = require('../src/core/epic');
const lib = require('../src/core/library');
const { maskUser } = require('../src/core/privacy');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v0403-'));

const jl = (...lines) => lines.map(l => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
const HEADER = { formatVersion: 1 };

test('installationsPath : sous Windows, dans %LOCALAPPDATA%\\com.epicgames.eglv2 ; ailleurs, rien', () => {
  const p = epic.installationsPath({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\Marie\\AppData\\Local' } });
  assert.ok(/com\.epicgames\.eglv2[\\/]installations\.jsonl$/.test(p), p);
  assert.strictEqual(epic.installationsPath({ platform: 'linux', env: {} }), null);
});

test('readInstallations : en-tête ignoré, extensions et installations incomplètes écartées, BOM toléré', async () => {
  const dir = await tmp();
  const f = path.join(dir, 'installations.jsonl');
  await fsp.writeFile(f, '\uFEFF' + jl(HEADER,
    { dir: 'D:\\Epic\\Wonderlands', artifactId: 'Ibis', namespace: 'ns1', itemId: 'it1', complete: true, launchExecutable: 'Wonderlands.exe' },
    { dir: 'D:\\Epic\\Wonderlands\\DLC1', artifactId: 'IbisDLC', namespace: 'ns1', itemId: 'it2', complete: true, parentInstallationId: 'x' },
    { dir: 'E:\\Epic\\Partiel', artifactId: 'Partiel', namespace: 'ns2', itemId: 'it3', complete: false },
    '{ ceci n\'est pas du json',
    ''));
  const r = await epic.readInstallations(f);
  assert.strictEqual(r.found, true);
  assert.strictEqual(r.entries.length, 1);
  assert.strictEqual(r.entries[0].appName, 'Ibis');
  assert.strictEqual(r.entries[0].installPath, 'D:\\Epic\\Wonderlands');
  assert.deepStrictEqual(r.skipped.map(x => x.reason).sort(), ['dlc', 'incomplete']);
  assert.ok(r.warnings.some(w => /1 ligne/.test(w)), 'la ligne illisible est signalée');
});

test('readInstallations : fichier absent = introuvable, sans erreur', async () => {
  const r = await epic.readInstallations(path.join(await tmp(), 'absent.jsonl'));
  assert.strictEqual(r.found, false);
  assert.deepStrictEqual(r.warnings, []);
});

async function setup({ jsonl, owned, items }) {
  const dir = await tmp();
  const f = path.join(dir, 'installations.jsonl');
  if (jsonl) await fsp.writeFile(f, jsonl);
  const logs = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => logs.push(m), emit: () => {},
    epic: {
      readInstalled: async () => {
        const r = await epic.readInstalledFromLauncher(path.join(dir, 'Manifests-absent'));
        r.dat = await epic.readInstalledDat(path.join(dir, 'LauncherInstalled-absent.dat'));
        r.jsonl = await epic.readInstallations(f);
        r.paths = { manifests: 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests', dat: 'C:\\ProgramData\\Epic\\UnrealEngineLauncher\\LauncherInstalled.dat', jsonl: 'C:\\Users\\Marie\\AppData\\Local\\com.epicgames.eglv2\\installations.jsonl' };
        return r;
      },
      toolReady: async () => true,
      legendary: { status: async () => ({ loggedIn: !!owned }), listOwned: async () => owned || [], installed: async () => [] }
    }
  });
  await svc.init();
  return { svc, logs };
}

const owned = [{ appName: 'Ibis', title: 'Tiny Tina\'s Wonderlands', namespace: 'ns1', catalogItemId: 'it1' }];

test('nouveau launcher : le jeu possédé passe à « installé » grâce à installations.jsonl', async () => {
  const { svc, logs } = await setup({ owned, jsonl: jl(HEADER, { dir: 'D:\\Epic\\Wonderlands', artifactId: 'Ibis', namespace: 'ns1', itemId: 'it1', complete: true }) });
  const r = await svc._syncEpic();
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(svc.library.games.length, 1);
  const src = svc.library.games[0].sources[0];
  assert.strictEqual(src.installed, true);
  assert.strictEqual(src.installPath, 'D:\\Epic\\Wonderlands');
  assert.ok(logs.some(l => /^Détection Epic : .*installations\.jsonl\) : 1 installation/.test(l)), logs.join('\n'));
});

test('nouveau launcher : rapprochement par catalogue quand l\'identifiant d\'application a changé', async () => {
  const { svc } = await setup({ owned, jsonl: jl(HEADER, { dir: 'D:\\Epic\\W', artifactId: 'AutreNom', namespace: 'ns1', itemId: 'it1', complete: true }) });
  await svc._syncEpic();
  assert.strictEqual(svc.library.games.length, 1, 'pas de doublon');
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
});

test('nouveau launcher : un jeu inconnu de la bibliothèque n\'est pas ajouté tout seul (il va dans le rapport)', async () => {
  const { svc } = await setup({ owned, jsonl: jl(HEADER, { dir: 'D:\\Epic\\Inconnu', artifactId: 'Zzz', namespace: 'nsZ', itemId: 'itZ', complete: true }) });
  await svc._syncEpic();
  assert.strictEqual(svc.library.games.length, 1);
  assert.strictEqual(svc.library.games[0].sources[0].installed, false);
  assert.strictEqual(svc.detect.epic.jsonl.unmatched.length, 1);
});

test('la ligne « Détection Epic » s\'écrit même quand rien n\'est trouvé, avec les chemins (nom d\'utilisateur masqué)', async () => {
  const { svc, logs } = await setup({ owned });
  await svc._syncEpic();
  const line = logs.find(l => /^Détection Epic/.test(l));
  assert.ok(line, 'ligne présente');
  assert.ok(/ancien launcher \(fiches \.item\) : introuvable/.test(line));
  assert.ok(/nouveau launcher \(installations\.jsonl\) : introuvable/.test(line));
  assert.ok(!/Marie/.test(line), 'le nom d\'utilisateur est masqué : ' + line);
  assert.ok(/<utilisateur>/.test(line));
});

test('maskUser : Windows, Linux, dossiers montés', () => {
  assert.strictEqual(maskUser('C:\\Users\\Marie\\AppData\\Local\\x'), 'C:\\Users\\<utilisateur>\\AppData\\Local\\x');
  assert.strictEqual(maskUser('/home/marie/.config/heroic'), '/home/<utilisateur>/.config/heroic');
  assert.strictEqual(maskUser('/run/media/marie/Jeux/Steam'), '/run/media/<utilisateur>/Jeux/Steam');
  assert.strictEqual(maskUser('D:\\Games\\Marie Quest', 'C:\\Users\\Marie'), 'D:\\Games\\<utilisateur> Quest');
  assert.strictEqual(maskUser('D:\\Games'), 'D:\\Games');
});

// ---------- .exe choisi à la main = jeu installé ----------

const owned2 = [{ appName: 'Ibis', title: 'Tiny Tina\'s Wonderlands', namespace: 'ns1', catalogItemId: 'it1' }];

async function setupManual(existing) {
  const dir = await tmp();
  const logs = [];
  const files = new Set(existing || []);
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => logs.push(m), emit: () => {},
    fileExists: async f => files.has(f),
    epic: {
      readInstalled: async () => ({ found: true, games: [], warnings: [], read: 0, ignored: [], dat: { found: false, entries: [], warnings: [] }, jsonl: { found: false, entries: [], warnings: [], lines: 0, skipped: [] }, paths: {} }),
      toolReady: async () => true,
      legendary: { status: async () => ({ loggedIn: true }), listOwned: async () => owned2, installed: async () => [] }
    }
  });
  await svc.init();
  await svc._syncEpic();
  return { svc, logs, files };
}

const EXE = 'D:\\Epic\\Wonderlands\\Wonderlands.exe';

test('.exe indiqué à la main : le jeu passe à « installé » et se lance avec ce fichier', async () => {
  const { svc } = await setupManual([EXE]);
  const g = svc.library.games[0];
  assert.strictEqual(g.sources[0].installed, false, 'au départ : à installer');
  await svc.updateSource(g.id, 0, { exe: EXE });
  const src = svc.library.games[0].sources[0];
  assert.strictEqual(src.installed, true);
  assert.strictEqual(src.installedManual, true);
  assert.strictEqual(src.installPath, 'D:\\Epic\\Wonderlands');
  const cmd = lib.launchCommand(src, 'play');
  assert.strictEqual(cmd.type, 'exe');
  assert.strictEqual(cmd.exe, EXE);
});

test('.exe indiqué à la main : la synchronisation ne l\'efface pas', async () => {
  const { svc } = await setupManual([EXE]);
  await svc.updateSource(svc.library.games[0].id, 0, { exe: EXE });
  await svc._syncEpic();
  await svc.syncAll().catch(() => {});
  assert.strictEqual(svc.library.games[0].sources[0].installed, true);
});

test('.exe indiqué à la main : un fichier qui n\'existe pas ne rend pas le jeu « installé »', async () => {
  const { svc } = await setupManual([]);
  await svc.updateSource(svc.library.games[0].id, 0, { exe: EXE });
  assert.strictEqual(svc.library.games[0].sources[0].installed, false);
  assert.ok(!svc.library.games[0].sources[0].installedManual);
});

test('.exe indiqué à la main : fichier disparu = retour à « à installer », dit dans le journal', async () => {
  const { svc, logs, files } = await setupManual([EXE]);
  await svc.updateSource(svc.library.games[0].id, 0, { exe: EXE });
  files.delete(EXE);
  const n = await svc._verifyManualInstalls();
  assert.strictEqual(n, 1);
  assert.strictEqual(svc.library.games[0].sources[0].installed, false);
  assert.ok(logs.some(l => /introuvable, retour à « à installer »/.test(l)));
});

test('.exe indiqué à la main : vider le champ revient à « à installer »', async () => {
  const { svc } = await setupManual([EXE]);
  const id = svc.library.games[0].id;
  await svc.updateSource(id, 0, { exe: EXE });
  await svc.updateSource(id, 0, { exe: '' });
  assert.strictEqual(svc.library.games[0].sources[0].installed, false);
  assert.ok(!svc.library.games[0].sources[0].installedManual);
});
