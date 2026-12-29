'use strict';
// Nouveautés de la 0.21 : alimentation, Discord, XIVLauncher, collections, tri « lancés récemment », réglages, boutiques.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const power = require('../src/core/power');
const discord = require('../src/core/discord');
const scan = require('../src/core/scan');
const shops = require('../src/core/shops');
const F = require('../src/shared/filter');
const { canonicalLauncher } = require('../src/core/launchers');
const { canonicalGenres } = require('../src/core/genres');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const { emptyLibrary } = require('../src/core/library');
const backup = require('../src/core/backup');

async function makeService(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v021-'));
  const calls = { external: [], spawn: [] };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async u => { calls.external.push(u); },
    spawnDetached: async (exe, args, cwd) => { calls.spawn.push({ exe, args, cwd }); },
    fileExists: async () => true, sleep: async () => {}, enrichDelayMs: 0
  }, extra || {}));
  await svc.init();
  return { svc, calls };
}

// ---------- Alimentation ----------

test('alimentation (Windows) : éteindre et redémarrer = shutdown.exe, sans shell', () => {
  const off = power.powerCommand('shutdown', { platform: 'win32' });
  assert.deepStrictEqual(off, { ok: true, steps: [{ file: 'shutdown.exe', args: ['/s', '/t', '0'] }] });
  const re = power.powerCommand('restart', { platform: 'win32' });
  assert.deepStrictEqual(re.steps, [{ file: 'shutdown.exe', args: ['/r', '/t', '0'] }]);
});

test('alimentation : redémarrer en mode console écrit RunOnce (une seule fois) puis redémarre', () => {
  const r = power.powerCommand('restartConsole', { platform: 'win32', execPath: 'C:\\Prog Files\\electron.exe', appPath: 'C:\\Omni Gaming', defaultApp: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.steps.length, 2);
  assert.strictEqual(r.steps[0].file, 'reg.exe');
  assert.deepStrictEqual(r.steps[0].args.slice(0, 5), ['add', power.RUN_ONCE_KEY, '/v', power.RUN_ONCE_NAME, '/t']);
  assert.ok(r.steps[0].args.includes('"C:\\Prog Files\\electron.exe" "C:\\Omni Gaming" --omni-console'));
  assert.ok(r.steps[0].args.includes('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'), 'clé du seul utilisateur : pas besoin d\'être administrateur');
  assert.strictEqual(r.steps[1].file, 'shutdown.exe');
  const packaged = power.powerCommand('restartConsole', { platform: 'win32', execPath: 'C:\\Omni\\Omni Gaming.exe', appPath: 'C:\\x', defaultApp: false });
  assert.ok(packaged.steps[0].args.includes('"C:\\Omni\\Omni Gaming.exe" --omni-console'));
});

test('alimentation : action inconnue, chemin douteux et autres systèmes refusés', () => {
  assert.strictEqual(power.powerCommand('format-c', { platform: 'win32' }).ok, false);
  assert.strictEqual(power.powerCommand('restartConsole', { platform: 'win32', execPath: 'C:\\a"b\\e.exe' }).ok, false);
  assert.strictEqual(power.powerCommand('restartConsole', { platform: 'win32', execPath: '' }).ok, false);
  assert.strictEqual(power.powerCommand('restartConsole', { platform: 'linux', execPath: '/x' }).ok, false);
  assert.strictEqual(power.powerCommand('shutdown', { platform: 'darwin' }).ok, false);
  assert.deepStrictEqual(power.powerCommand('shutdown', { platform: 'linux' }).steps, [{ file: 'systemctl', args: ['poweroff'] }]);
  assert.deepStrictEqual(power.cancelRunOnce('win32').args.slice(0, 2), ['delete', power.RUN_ONCE_KEY]);
  assert.strictEqual(power.cancelRunOnce('linux'), null);
});

// ---------- Discord ----------

test('Discord : l\'application installée est lancée comme son raccourci, sinon la version web', async () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\moi\\AppData\\Local' };
  const yes = await discord.discordCommand({ platform: 'win32', env, exists: async () => true });
  assert.deepStrictEqual(yes, { type: 'exe', exe: 'C:\\Users\\moi\\AppData\\Local\\Discord\\Update.exe', args: ['--processStart', 'Discord.exe'] });
  const no = await discord.discordCommand({ platform: 'win32', env, exists: async () => false });
  assert.deepStrictEqual(no, { type: 'web', url: 'https://discord.com/app' });
  const lin = await discord.discordCommand({ platform: 'linux', env, exists: async () => true });
  assert.strictEqual(lin.type, 'web');
});

test('service : openDiscord lance le programme ou ouvre le navigateur, et explique les échecs', async () => {
  const a = await makeService({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\L' } });
  const r = await a.svc.openDiscord();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(a.calls.spawn.length, 1);
  assert.deepStrictEqual(a.calls.spawn[0].args, ['--processStart', 'Discord.exe']);
  const b = await makeService({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\L' }, fileExists: async () => false });
  assert.strictEqual((await b.svc.openDiscord()).ok, true);
  assert.deepStrictEqual(b.calls.external, ['https://discord.com/app']);
  const c = await makeService({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\L' }, spawnDetached: async () => { throw new Error('refusé'); } });
  const bad = await c.svc.openDiscord();
  assert.strictEqual(bad.ok, false);
  assert.match(bad.message, /refusé/);
});

// ---------- XIVLauncher ----------

test('XIVLauncher : les emplacements habituels sont cherchés, le premier qui existe est gardé', async () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\moi\\AppData\\Local', ProgramFiles: 'C:\\Program Files' };
  const c = scan.xivLauncherCandidates(env);
  assert.strictEqual(c[0], 'C:\\Users\\moi\\AppData\\Local\\XIVLauncher\\XIVLauncher.exe');
  assert.ok(c.some(x => x.startsWith('C:\\Program Files\\XIVLauncher')));
  assert.strictEqual(await scan.findXivLauncher(env, async p => p === c[1]), c[1]);
  assert.strictEqual(await scan.findXivLauncher(env, async () => false), null);
  assert.deepStrictEqual(scan.xivLauncherCandidates({}), []);
});

test('XIVLauncher : le nom du launcher est reconnu sous plusieurs écritures', () => {
  for (const n of ['XIVLauncher', 'xiv launcher', 'FFXIV', 'Final Fantasy XIV']) assert.strictEqual(canonicalLauncher(n), 'XIVLauncher', n);
});

// ---------- Boutiques ----------

test('boutiques : adresse Xbox mise à jour, Instant Gaming à part avec le lien partenaire', () => {
  assert.strictEqual(shops.shopUrl('xbox', ''), 'https://www.xbox.com/fr-FR/games/all-games/pc?PlayWith=PC,CloudGaming,XboxPlayAnywhere');
  assert.strictEqual(shops.shopUrl('instant', ''), 'https://www.instant-gaming.com/?igr=SoryaLuna');
  assert.strictEqual(shops.shopUrl('instant', 'Hades'), 'https://www.instant-gaming.com/fr/rechercher/?q=Hades&igr=SoryaLuna');
  assert.ok(shops.HOSTS.includes('www.instant-gaming.com'));
  const inst = shops.SHOPS.find(s => s.id === 'instant');
  assert.strictEqual(inst.standalone, true);
  assert.ok(shops.SHOPS.filter(s => s.id !== 'instant' && s.id !== 'discord').every(s => !s.standalone));
  assert.ok(/partenaire/i.test(inst.about), 'le lien partenaire est annoncé');
});

// ---------- Collections et tri ----------

test('collections : genres (ordre alphabétique, « Sans genre » en dernier), puis les autres familles', () => {
  const g = (title, genres, extra) => Object.assign({ title, genres, sources: [{ launcher: 'Steam', installed: true, hours: 0 }] }, extra || {});
  const cols = F.collections([g('A', ['Action', 'Aventure']), g('B', ['Action']), g('C', []), g('D', ['Puzzle']), g('E', ['Puzzle']), g('F', ['Puzzle'])]);
  assert.deepStrictEqual(cols.filter(c => c.kind === 'genre').map(c => c.name + ':' + c.count), ['Action:2', 'Aventure:1', 'Puzzle:3', 'Sans genre:1']);
  assert.deepStrictEqual(F.collections([]), []);
  assert.deepStrictEqual(F.collections(null), []);
});

test('collections : modes de jeu, statut, launchers, époques et studios', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  const mk = (title, o) => Object.assign({ title, genres: ['Action'], sources: [{ launcher: 'Steam', installed: true, hours: 0 }] }, o);
  const games = [
    mk('A', { categories: ['Solo', 'Manette'], releaseDate: '12 mars 2026', developers: ['Studio X'], favorite: true, sources: [{ launcher: 'Steam', installed: true, hours: 80, lastPlayed: '2026-12-01T10:00:00Z' }] }),
    mk('B', { categories: ['Multijoueur', 'Coop'], releaseDate: '2019', developers: ['Studio X'], sources: [{ launcher: 'Epic', installed: false, hours: 12 }, { launcher: 'GOG', installed: false, hours: 0 }] }),
    mk('C', { releaseDate: '2003', developers: ['Studio X', 'Autre'], sources: [{ launcher: 'GOG', installed: true, hours: 3 }] }),
    mk('D', { releaseDate: 'Bientôt', sources: [{ launcher: 'Epic', installed: false, hours: 0 }] })
  ];
  const cols = F.collections(games, now);
  const by = (id) => (cols.find(c => c.id === id) || { games: [] }).games.map(x => x.title).join('');
  assert.strictEqual(by('mode:Solo'), 'A');
  assert.strictEqual(by('mode:Manette'), 'A');
  assert.strictEqual(by('mode:Coop'), 'B');
  assert.strictEqual(by('library:Installés'), 'AC');
  assert.strictEqual(by('library:À installer'), 'BD');
  assert.strictEqual(by('library:Favoris'), 'A');
  assert.strictEqual(by('library:Joués ce mois-ci'), 'A');
  assert.strictEqual(by('library:Jamais lancés'), 'D', 'les jeux avec des heures importées comptent comme déjà joués');
  assert.strictEqual(by('library:Plus de 50 h'), 'A');
  assert.strictEqual(by('library:10 à 50 h'), 'B');
  assert.strictEqual(by('library:Moins de 10 h'), 'C');
  assert.strictEqual(by('library:Dans plusieurs launchers'), 'B');
  assert.strictEqual(by('launcher:Steam'), 'A');
  assert.strictEqual(by('launcher:GOG'), 'BC');
  assert.strictEqual(by('era:Sortis en 2026'), 'A');
  assert.strictEqual(by('era:Années 2010'), 'B');
  assert.strictEqual(by('era:Années 2000'), 'C');
  assert.strictEqual(by('studio:Studio X'), 'ABC');
  assert.ok(!cols.some(c => c.id === 'studio:Autre'), 'un studio n\'a sa collection qu\'à partir de 3 jeux');
  // depuis la 0.26 : plus de famille « Pour toi »
  assert.deepStrictEqual(Array.from(new Set(cols.map(c => c.kind))), ['genre', 'mode', 'library', 'launcher', 'era', 'studio'], 'ordre des familles (aucune saga ici)');
  assert.ok(F.COLLECTION_KINDS.length === 8 && F.COLLECTION_KINDS[0][0] === 'perso', 'mes catégories (0.27), puis les sagas, genres, modes, bibliothèque, launchers, époques, studios');
});

test('genres : « énigme » et « réflexion » rejoignent « Puzzle »', () => {
  assert.deepStrictEqual(canonicalGenres(['Énigme', 'Réflexion', 'Action']), ['Puzzle', 'Action']);
});

test('tri par défaut : lancés récemment d\'abord, puis les jamais lancés du plus récemment ajouté au plus ancien', () => {
  const games = [
    { title: 'Jamais vieux', addedAt: '2024-01-01', sources: [] },
    { title: 'Lancé hier', addedAt: '2023-01-01', lastLaunchedAt: '2026-12-03T10:00:00Z', sources: [] },
    { title: 'Jamais neuf', addedAt: '2026-11-01', sources: [] },
    { title: 'Lancé avant-hier', addedAt: '2022-01-01', sources: [{ launcher: 'Steam', lastPlayed: '2026-12-02T10:00:00Z' }] }
  ];
  assert.strictEqual(F.blankFilter().sort, 'played');
  assert.deepStrictEqual(F.apply(games, F.blankFilter()).map(x => x.title), ['Lancé hier', 'Lancé avant-hier', 'Jamais neuf', 'Jamais vieux']);
});

// ---------- Réglages ----------

test('réglages : stick droit, synchronisation automatique (valeurs par défaut, validation, sauvegarde)', async () => {
  const { svc } = await makeService();
  assert.strictEqual(svc.settings.consoleStick, 'normal');
  assert.strictEqual(svc.settings.autoSyncStart, true);
  assert.strictEqual(svc.settings.autoSyncEvery, 240);   // 2.0.1 (demandé) : toutes les 4 h par défaut
  await svc.saveSettings({ consoleStick: 'inverted', autoSyncStart: false, autoSyncEvery: 15 });
  assert.strictEqual(svc.settings.consoleStick, 'inverted');
  assert.strictEqual(svc.settings.autoSyncStart, false);
  assert.strictEqual(svc.settings.autoSyncEvery, 15);
  await svc.saveSettings({ consoleStick: 'diagonal', autoSyncStart: 'oui', autoSyncEvery: 7 });
  assert.strictEqual(svc.settings.consoleStick, 'inverted', 'valeur inconnue ignorée');
  assert.strictEqual(svc.settings.autoSyncStart, false);
  assert.strictEqual(svc.settings.autoSyncEvery, 15, 'délai non prévu ignoré');
  await svc.saveSettings({ autoSyncEvery: 0 });
  assert.strictEqual(svc.settings.autoSyncEvery, 0, '0 = pas de synchronisation périodique');
  for (const k of ['consoleStick', 'autoSyncStart', 'autoSyncEvery']) assert.ok(backup.SETTINGS_EXPORTED.includes(k), k + ' est exporté');
});

test('réglages : un fichier abîmé revient aux valeurs par défaut', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v021b-'));
  await fsp.writeFile(path.join(dir, 'settings.json'), JSON.stringify({ consoleStick: 5, autoSyncEvery: 'x', autoSyncStart: null }));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('x'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true, sleep: async () => {}
  });
  await svc.init();
  assert.strictEqual(svc.settings.consoleStick, 'normal');
  assert.strictEqual(svc.settings.autoSyncEvery, 240);   // 2.0.1 (demandé) : toutes les 4 h par défaut
  assert.strictEqual(svc.settings.autoSyncStart, true);
});
