'use strict';
// 1.0 : preuves des corrections issues de l'audit (docs : rapport d'audit 1.0). Un test par point corrigé ; le nom commence par le numéro du point.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const winbat = require('../src/core/winbat');
const { createCrashNotice } = require('../src/core/crashnotice');

const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-audit-'));

// ----- B1 : les jaquettes d'itch.io doivent être autorisées par la CSP de la page -----
test('B1 : la CSP autorise les images d\'itch.io, et toute adresse de jaquette connue est couverte', () => {
  const html = read('src', 'renderer', 'index.html');
  const csp = (html.match(/Content-Security-Policy"\s+content="([^"]+)"/) || [])[1] || '';
  const img = (csp.match(/img-src([^;]*)/) || [])[1] || '';
  assert.ok(img, 'img-src trouvé dans la CSP');
  const allowed = img.split(/\s+/).filter(Boolean);
  const covers = (host) => allowed.some(a => a === 'https://' + host || (a.startsWith('https://*.') && host.endsWith(a.slice('https://*'.length))));
  // Les adresses d'images que le programme sait fabriquer ou recevoir (Steam, Epic, GOG, Amazon, itch.io).
  for (const host of ['cdn.akamai.steamstatic.com', 'cdn2.unrealengine.com', 'cdn1.epicgames.com', 'images.gog-statics.com', 'm.media-amazon.com', 'images-na.ssl-images-amazon.com', 'img.itch.zone', 'img.itch.zone']) {
    assert.ok(covers(host), host + ' doit être autorisé par img-src');
  }
  // Et le module itch ne reçoit que des adresses https (le test lit la source : l'adresse de la jaquette vient de l'API, domaine itch.zone).
  assert.match(read('src', 'core', 'itch.js'), /cover: httpsUrl\(g\.cover_url\)/);
});

// ----- B2 : lancer un .bat / .cmd sous Windows -----
test('B2 : un .bat ou .cmd passe par cmd.exe avec chemin et arguments entre guillemets', () => {
  assert.strictEqual(winbat.isBatch('C:\\Jeux\\lance.bat'), true);
  assert.strictEqual(winbat.isBatch('C:\\Jeux\\LANCE.CMD'), true);
  assert.strictEqual(winbat.isBatch('C:\\Jeux\\jeu.exe'), false);
  assert.strictEqual(winbat.isBatch('C:\\Jeux\\bat.exe'), false);
  const r = winbat.batchLaunch('C:\\Mes Jeux\\lance.bat', ['-fenetre', 'deux mots'], { comspec: 'C:\\Windows\\System32\\cmd.exe' });
  assert.strictEqual(r.file, 'C:\\Windows\\System32\\cmd.exe');
  assert.deepStrictEqual(r.args, ['/d', '/s', '/c', '""C:\\Mes Jeux\\lance.bat" "-fenetre" "deux mots""']);
  assert.strictEqual(r.options.windowsVerbatimArguments, true);
  assert.strictEqual(winbat.batchLaunch('a.bat', []).file, 'cmd.exe');
  assert.strictEqual(winbat.batchLaunch('a.bat').args[3], '"\"a.bat\""'.replace(/\\"/g, '"'));
});

test('B2 : guillemet, « % » ou saut de ligne dans le chemin ou un argument = lancement refusé (pas d\'injection de commande)', () => {
  for (const bad of ['a"b', '%PATH%', 'x\ny', 'x\ry', 'x\0y']) {
    assert.ok(winbat.batchLaunch('C:\\ok.bat', [bad]).error, 'argument refusé : ' + JSON.stringify(bad));
    assert.ok(winbat.batchLaunch(bad + '.bat', []).error, 'chemin refusé : ' + JSON.stringify(bad));
  }
  // Les autres caractères sensibles sont inoffensifs entre guillemets : acceptés.
  const ok = winbat.batchLaunch('C:\\ok.bat', ['a&b', 'c|d', 'e>f', 'g^h']);
  assert.ok(!ok.error);
  assert.match(ok.args[3], /"a&b" "c\|d" "e>f" "g\^h"/);
});

test('B2 : le programme principal utilise winbat uniquement sous Windows', () => {
  const main = read('src', 'main.js');
  assert.match(main, /process\.platform === 'win32' && winbat\.isBatch\(exe\)/);
  assert.match(main, /if \(b\.error\) return Promise\.reject\(new Error\(b\.error\)\)/);
});

// ----- B3 : un échec d'enregistrement après le lancement ne casse ni le lancement ni le suivi -----
test('B3 : si l\'enregistrement échoue après le lancement, le jeu est lancé, le suivi du temps démarre et l\'erreur va au journal', async () => {
  const dir = await tmp();
  const logs = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0, log: m => logs.push(m),
    isProcessRunning: async () => false
  });
  await svc.init();
  const g = lib.upsert(svc.library, { title: 'Test B3', launcher: 'EA', externalId: 'B3', exe: 'E:\\Jeux\\B3\\b3.exe', installed: true }, '2026-12-17').game;
  const tracked = [];
  svc._trackPlaytime = (...a) => { tracked.push(a); };
  svc.persist = async () => { throw new Error('disque plein'); };
  const r = await svc.launch(g.id, 0, 'play');
  assert.strictEqual(r.ok, true, 'le lancement réussit malgré le disque plein');
  assert.strictEqual(tracked.length, 1, 'le suivi du temps de jeu démarre quand même');
  assert.ok(logs.some(m => /Enregistrement après lancement impossible : disque plein/.test(m)), 'l\'erreur est écrite dans le journal');
});

// ----- B4 : avertir une fois, sans harceler -----
test('B4 : l\'avertissement d\'erreur inattendue est limité (1 par 10 min, 3 par lancement)', () => {
  let t = 1000;
  const n = createCrashNotice({ now: () => t });
  assert.strictEqual(n.shouldNotify(), true, 'la 1re erreur avertit');
  assert.strictEqual(n.shouldNotify(), false, 'la suivante, tout de suite : non');
  t += 9 * 60 * 1000;
  assert.strictEqual(n.shouldNotify(), false, 'après 9 minutes : non');
  t += 2 * 60 * 1000;
  assert.strictEqual(n.shouldNotify(), true, 'après 11 minutes : oui');
  t += 11 * 60 * 1000;
  assert.strictEqual(n.shouldNotify(), true, '3e avertissement');
  t += 60 * 60 * 1000;
  assert.strictEqual(n.shouldNotify(), false, 'plus de 3 par lancement');
  assert.deepStrictEqual(n.stats(), { seen: 6, shown: 3 });
});

test('B4 : le programme principal affiche la boîte (Continuer / Redémarrer) et ne plante pas en cas d\'erreur dans l\'avertissement', () => {
  const main = read('src', 'main.js');
  assert.match(main, /process\.on\('uncaughtException'/);
  assert.match(main, /crashNotice\.shouldNotify\(\)/);
  assert.match(main, /i18n\.tr\('Redémarrer Omni'\)/);
  assert.match(main, /crashRestart = \(\) => restartOmni\(\)/);
});

// ----- B5 : la boîte « ne peut pas démarrer » est traduite -----
test('B5 : la boîte d\'erreur de démarrage passe par i18n et a son anglais', () => {
  assert.match(read('src', 'main.js'), /showErrorBox\(i18n\.tr\('Omni ne peut pas démarrer'\)/);
  const en = require('../src/shared/lang-en');
  assert.ok(en['Omni ne peut pas démarrer'], 'traduction anglaise présente');
  assert.ok(en['Une erreur inattendue est survenue.']);
  assert.ok(en['Redémarrer Omni']);
});

// ----- B6 : au plus 3 copies « .corrompu-… » par fichier -----
test('B6 : les copies de fichiers illisibles sont limitées aux 3 plus récentes', async () => {
  const dir = await tmp();
  const file = path.join(dir, 'reglages.json');
  await fsp.writeFile(file, '{ pas du json');
  for (const ts of [1000, 2000, 3000, 4000, 5000]) await fsp.writeFile(file + '.corrompu-' + ts, 'vieux ' + ts);
  await fsp.writeFile(path.join(dir, 'autre.json.corrompu-1'), 'autre fichier : à ne pas toucher');
  const jf = new JsonFile(file, () => ({ ok: true }));
  const data = await jf.load();
  assert.deepStrictEqual(data, { ok: true }, 'le fichier illisible est remplacé par les valeurs par défaut');
  const left = (await fsp.readdir(dir)).filter(n => n.startsWith('reglages.json.corrompu-')).sort();
  assert.strictEqual(left.length, 3, 'trois copies restent : ' + left.join(', '));
  assert.ok(!left.includes('reglages.json.corrompu-1000') && !left.includes('reglages.json.corrompu-2000'), 'les plus anciennes sont supprimées');
  assert.ok(left.some(n => /corrompu-\d{13}$/.test(n)), 'la copie toute fraîche est gardée');
  assert.ok((await fsp.readdir(dir)).includes('autre.json.corrompu-1'), 'les copies d\'un autre fichier ne sont pas touchées');
});

// ----- M2 / M3 : code mort retiré -----
test('M2 : les constantes jamais utilisées sont retirées (READ_MAX, REF_W, LABELS)', () => {
  assert.doesNotMatch(read('src', 'core', 'procwatch.js'), /READ_MAX/);
  assert.doesNotMatch(read('src', 'core', 'uiscale.js'), /\bREF_W\b/);
  assert.doesNotMatch(read('src', 'core', 'updateschedule.js'), /\bLABELS\b/);
  const ui = require('../src/core/uiscale');
  assert.strictEqual(ui.REF_W, undefined);
  assert.strictEqual(ui.PLAN_W, 1920);
  assert.ok(require('../src/core/updateschedule').EVERY);
});

test('M3 : le canal « detectionReport », que l\'interface n\'appelait jamais, n\'est plus exposé', () => {
  assert.doesNotMatch(read('src', 'preload.js'), /detectionReport/);
  assert.doesNotMatch(read('src', 'main.js'), /on\('detectionReport'/);
  // Les canaux réellement appelés par l'interface existent toujours.
  assert.match(read('src', 'preload.js'), /'detectionTest'/);
});

// ----- S1 : les clés d'API quittent Documents pour un fichier privé -----
const { SplitJsonFile } = require('../src/core/store');
const KEYS = ['steamApiKey', 'itchApiKey'];
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

async function splitEnv() {
  const dir = await tmp();
  const docs = path.join(dir, 'Documents', 'Omni', 'Mes Données');
  const priv = path.join(dir, 'userData', 'prive', 'cles-api.json');
  await fsp.mkdir(docs, { recursive: true });
  return { dir, docs, priv, main: path.join(docs, 'reglages.json'), make: () => new SplitJsonFile(path.join(docs, 'reglages.json'), () => ({}), { keys: KEYS, secretFile: priv }) };
}

test('S1 : des clés laissées dans reglages.json par une ancienne version sont déplacées, ET retirées de la copie .bak', async () => {
  const e = await splitEnv();
  await fsp.writeFile(e.main, JSON.stringify({ theme: 'clair', steamApiKey: 'STEAMKEY0123456789ABCDEF', itchApiKey: 'ITCHKEY_abcdefghijklmnop', steamId: '7656119' }));
  await fsp.writeFile(e.main + '.bak', JSON.stringify({ steamApiKey: 'STEAMKEY0123456789ABCDEF' }));
  const f = e.make();
  const data = await f.load();
  assert.strictEqual(data.steamApiKey, 'STEAMKEY0123456789ABCDEF', 'le programme voit toujours la clé');
  assert.strictEqual(data.itchApiKey, 'ITCHKEY_abcdefghijklmnop');
  const main = fs.readFileSync(e.main, 'utf8'), bak = fs.readFileSync(e.main + '.bak', 'utf8');
  assert.ok(!/STEAMKEY|ITCHKEY|steamApiKey|itchApiKey/.test(main), 'reglages.json ne contient plus aucune clé');
  assert.ok(!/STEAMKEY|ITCHKEY/.test(bak), 'la copie .bak non plus');
  assert.deepStrictEqual(readJson(e.priv), { steamApiKey: 'STEAMKEY0123456789ABCDEF', itchApiKey: 'ITCHKEY_abcdefghijklmnop' });
  assert.strictEqual(readJson(e.main).theme, 'clair', 'les autres réglages sont intacts');
  assert.strictEqual(readJson(e.main).steamId, '7656119');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(e.priv).mode & 0o777, 0o600, 'fichier privé : lecture et écriture pour toi seul');
});

test('S1 : une clé saisie ensuite va dans le fichier privé, jamais dans reglages.json ; une clé vidée disparaît', async () => {
  const e = await splitEnv();
  const f = e.make();
  await f.load();
  f.data.theme = 'sombre';
  f.data.steamApiKey = 'NEWSTEAMKEY0123456789ABCD';
  await f.save();
  assert.ok(!/NEWSTEAMKEY|steamApiKey/.test(fs.readFileSync(e.main, 'utf8')));
  assert.strictEqual(readJson(e.priv).steamApiKey, 'NEWSTEAMKEY0123456789ABCD');
  // un nouveau démarrage retrouve la clé
  const g = e.make();
  assert.strictEqual((await g.load()).steamApiKey, 'NEWSTEAMKEY0123456789ABCD');
  // la clé est effacée : elle disparaît du fichier privé aussi
  g.data.steamApiKey = '';
  await g.save();
  assert.deepStrictEqual(readJson(e.priv), {});
  assert.ok(!/steamApiKey/.test(fs.readFileSync(e.main, 'utf8')));
});

test('S1 : si les deux fichiers ont une clé, celle du fichier privé fait foi', async () => {
  const e = await splitEnv();
  await fsp.mkdir(path.dirname(e.priv), { recursive: true });
  await fsp.writeFile(e.priv, JSON.stringify({ steamApiKey: 'PRIVATE_KEY_0123456789ABCDEF' }));
  await fsp.writeFile(e.main, JSON.stringify({ steamApiKey: 'OLD_KEY_IN_DOCUMENTS_0123456' }));
  const d = await e.make().load();
  assert.strictEqual(d.steamApiKey, 'PRIVATE_KEY_0123456789ABCDEF');
  assert.ok(!/OLD_KEY/.test(fs.readFileSync(e.main, 'utf8')));
});

test('S1 : si le dossier privé est inutilisable, la clé n\'est PAS perdue (elle reste dans reglages.json) et Omni démarre', async () => {
  const e = await splitEnv();
  const blocker = path.join(e.dir, 'fichier-pas-un-dossier');
  await fsp.writeFile(blocker, 'x');
  await fsp.writeFile(e.main, JSON.stringify({ steamApiKey: 'KEEPME_0123456789ABCDEFGHIJ' }));
  const f = new SplitJsonFile(e.main, () => ({}), { keys: KEYS, secretFile: path.join(blocker, 'prive', 'cles-api.json') });
  const d = await f.load();
  assert.strictEqual(d.steamApiKey, 'KEEPME_0123456789ABCDEFGHIJ');
  d.itchApiKey = 'ITCH_NEW_KEY_0123456789';
  await f.save();
  assert.ok(f.secretError, 'la raison est gardée');
  const main = readJson(e.main);
  assert.strictEqual(main.steamApiKey, 'KEEPME_0123456789ABCDEFGHIJ');
  assert.strictEqual(main.itchApiKey, 'ITCH_NEW_KEY_0123456789');
});

test('S1 : un fichier privé abîmé est mis de côté, signalé, et ne bloque pas le démarrage', async () => {
  const e = await splitEnv();
  await fsp.mkdir(path.dirname(e.priv), { recursive: true });
  await fsp.writeFile(e.priv, '{ pas du json');
  const f = e.make();
  const d = await f.load();
  assert.strictEqual(d.steamApiKey, undefined);
  assert.match(f.recovered || '', /cles-api\.json/);
});

test('S1 : le service garde le même comportement (la clé est utilisée, jamais envoyée à l\'interface pour itch.io) avec le fichier scindé', async () => {
  const e = await splitEnv();
  const svc = new Service({
    libraryFile: new JsonFile(path.join(e.docs, 'bibliotheque.json'), lib.emptyLibrary),
    settingsFile: e.make(),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0, log: () => {}
  });
  await svc.init();
  await svc.saveSettings({ steamApiKey: 'SVCSTEAMKEY0123456789ABCDEF', itchApiKey: 'SVCITCHKEY_0123456789abcdef' });
  assert.strictEqual(svc.settings.steamApiKey, 'SVCSTEAMKEY0123456789ABCDEF');
  const disk = fs.readFileSync(e.main, 'utf8');
  assert.ok(!/SVCSTEAMKEY|SVCITCHKEY/.test(disk), 'rien de secret dans Documents');
  assert.strictEqual(readJson(e.priv).itchApiKey, 'SVCITCHKEY_0123456789abcdef');
  const ui = svc.settingsForUi();
  assert.strictEqual(ui.itchApiKey, undefined, 'la clé itch.io n\'est jamais renvoyée à l\'interface');
});

test('S1 : le programme principal utilise le fichier scindé, dans le dossier privé de l\'application', () => {
  const main = read('src', 'main.js');
  assert.match(main, /new SplitJsonFile\(path\.join\(dataDir, 'reglages\.json'\)/);
  assert.match(main, /keys: \['steamApiKey', 'itchApiKey'\]/);
  assert.match(main, /app\.getPath\('userData'\), 'prive', 'cles-api\.json'/);
});

// ----- S2 : une sauvegarde importée montre les programmes qu'elle ajoute -----
test('S2 : inspect() liste les programmes (et arguments) que la partie « jeux ajoutés à la main » ajouterait', () => {
  const backup = require('../src/core/backup');
  const L = lib.emptyLibrary();
  for (let i = 1; i <= 8; i++) lib.upsert(L, { title: 'Jeu manuel ' + i, launcher: 'Manuel', exe: 'C:\\Jeux\\J' + i + '\\j' + i + '.exe', args: i === 1 ? '-fenetre -x' : '' }, '2026-12-17T10:00:00.000Z');
  lib.upsert(L, { title: 'Sans programme', launcher: 'Manuel', exe: '' }, '2026-12-17T10:00:00.000Z');
  const zipBuf = backup.buildZip({ library: L, settings: {}, authFiles: [], now: '2026-12-17T10:00:00.000Z', appVersion: '1.0.0', parts: ['sideloaded', 'general'] });
  const op = backup.inspect(zipBuf);
  const part = op.available.find(p => p.id === 'sideloaded');
  assert.ok(part, 'la partie existe');
  assert.strictEqual(part.programTotal, 8, 'le total compte les programmes (le jeu sans programme est ignoré)');
  assert.strictEqual(part.programs.length, 8, 'tous les programmes sont montrés (liste qui défile)');
  assert.ok(part.programs.some(x => x.args === '-fenetre -x'), 'les arguments sont montrés');
  assert.ok(part.programs.every(x => x.exe && x.title));
  assert.strictEqual(op.available.find(p => p.id === 'general').programs, undefined, 'les autres parties n\'ont pas cette liste');
});

test('S2 : l\'interface montre la liste et demande de cliquer deux fois sur « Importer » quand la partie est cochée', () => {
  const app = read('src', 'renderer', 'app.js');
  assert.match(app, /Programmes que cette sauvegarde ajoute à lancer \(/);
  assert.match(app, /if \(side && parts\.includes\('sideloaded'\) && !sideConfirmed\)/);
  assert.match(app, /sideBox\.addEventListener\('change', paint\)/);
});

// ----- S3 : le site est toujours visible dans la barre des boutiques -----
test('S3 : les deux barres (boutiques et Social) affichent le site avant le titre', () => {
  const app = read('src', 'renderer', 'app.js');
  assert.strictEqual((app.match(/\+ shopWhere\(info\)/g) || []).length, 2, 'les deux barres utilisent shopWhere');
  assert.match(app, /return host \+ ' · ' \+ title;/);
  assert.match(app, /hostname\.replace\(\/\^www\\\.\/, ''\)/);
});

// ----- S4 : le lanceur Linux garde une trace quand il retire le bac à sable -----
const { spawnSync } = require('child_process');
function wrapperEnv(extraBin) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-wrap-'));
  const home = path.join(root, 'home'); fs.mkdirSync(home);
  const bin = path.join(root, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(root, 'omni-gaming'), require('../build/linux-afterpack').WRAPPER, { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'omni-gaming.bin'), '#!/bin/sh\necho "args:$* note:$OMNI_SANDBOX_NOTE" >> "' + root + '/calls.txt"\nif [ -n "$FAKE_CRASH" ] && ! echo "$*" | grep -q -- "--no-sandbox"; then exit 7; fi\nexit 0\n', { mode: 0o755 });
  if (extraBin) for (const [n, body] of Object.entries(extraBin)) fs.writeFileSync(path.join(bin, n), body, { mode: 0o755 });
  const run = (env) => spawnSync('sh', [path.join(root, 'omni-gaming')], { env: Object.assign({ PATH: bin + ':' + process.env.PATH, HOME: home }, env || {}), encoding: 'utf8' });
  const calls = () => (fs.existsSync(root + '/calls.txt') ? fs.readFileSync(root + '/calls.txt', 'utf8') : '');
  const log = () => { const f = path.join(home, '.local', 'state', 'omni-gaming', 'lanceur.log'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; };
  return { root, home, run, calls, log };
}
const SKIP_SH = process.platform === 'win32' ? 'sh indisponible sous Windows' : false;

test('S4 : sans espaces de noms utilisateur, le bac à sable est retiré ET c\'est écrit dans lanceur.log et transmis au programme', { skip: SKIP_SH }, () => {
  const e = wrapperEnv({ unshare: '#!/bin/sh\nexit 1\n' });   // « unshare --user » échoue : le système refuse
  const r = e.run();
  assert.strictEqual(r.status, 0);
  assert.match(e.calls(), /--no-sandbox/);
  assert.match(e.calls(), /note:sans bac à sable : ce système interdit les espaces de noms utilisateur/);
  assert.match(e.log(), /bac à sable de Chromium retiré : ce système interdit les espaces de noms utilisateur/);
});

test('S4 : OMNI_SANS_SANDBOX=1 est noté aussi ; sans demande ni refus du système, rien n\'est écrit', { skip: SKIP_SH }, () => {
  const a = wrapperEnv({ unshare: '#!/bin/sh\nexit 0\n' });
  a.run({ OMNI_SANS_SANDBOX: '1' });
  assert.match(a.log(), /demandé avec OMNI_SANS_SANDBOX/);
  const b = wrapperEnv({ unshare: '#!/bin/sh\nexit 0\n' });
  b.run();
  assert.doesNotMatch(b.calls(), /--no-sandbox/);
  assert.strictEqual(b.log(), '', 'tout va bien : aucune trace');
});

test('S4 : un arrêt immédiat avec le bac à sable provoque UN nouvel essai sans lui, écrit dans le fichier', { skip: SKIP_SH }, () => {
  const e = wrapperEnv({ unshare: '#!/bin/sh\nexit 0\n' });
  const r = e.run({ FAKE_CRASH: '1' });
  assert.strictEqual(r.status, 0, 'le nouvel essai réussit');
  const lines = e.calls().trim().split('\n');
  assert.strictEqual(lines.length, 2, 'deux lancements exactement : avec puis sans');
  assert.doesNotMatch(lines[0], /--no-sandbox/);
  assert.match(lines[1], /--no-sandbox/);
  assert.match(lines[1], /note:sans bac à sable : nouvel essai après un arrêt immédiat \(code 7\)/);
  assert.match(e.log(), /arrêt immédiat avec le bac à sable \(code 7\) : nouvel essai SANS/);
});

test('S4 : le fichier lanceur.log ne grossit pas sans fin', { skip: SKIP_SH }, () => {
  const e = wrapperEnv({ unshare: '#!/bin/sh\nexit 1\n' });
  const dir = path.join(e.home, '.local', 'state', 'omni-gaming'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'lanceur.log'), ('ligne ancienne de remplissage 0123456789012345678901234567890\n').repeat(1500));   // ≈ 90 Ko
  e.run();
  const size = fs.statSync(path.join(dir, 'lanceur.log')).size;
  assert.ok(size < 20000, 'réduit à quelques lignes : ' + size + ' octets');
  assert.match(e.log(), /bac à sable de Chromium retiré/, 'la nouvelle ligne est bien là');
});

test('S4 : demarrer.sh (dossier décompressé) a le même journal, en fins de ligne LF, et le programme le met dans son journal', () => {
  const sh = fs.readFileSync(path.join(ROOT, 'linux', 'demarrer.sh'));
  assert.ok(!sh.includes(13), 'LF seulement');
  const t = sh.toString('utf8');
  assert.match(t, /lanceur\.log/);
  assert.match(t, /OMNI_SANDBOX_NOTE/);
  assert.match(read('src', 'main.js'), /process\.env\.OMNI_SANDBOX_NOTE/);
  assert.strictEqual(spawnSync('sh', ['-n', path.join(ROOT, 'linux', 'demarrer.sh')]).status, 0, 'syntaxe sh valide');
});

// ----- P1 / P2 / P3 : mémoire -----
test('P3 : les pages débranchent ce qu\'elles ont branché sur la fenêtre (resize, mises à jour, sauvegardes)', () => {
  const app = read('src', 'renderer', 'app.js');
  assert.match(app, /function showView\(view, opts\) \{[^\n]*\n[^\n]*placeNow\(\)[^\n]*\n\s*leavePage\(\);/);
  assert.match(app, /onLeavePage\(\(\) => \{ window\.removeEventListener\('resize', onResize\); clearTimeout\(timer\); \}\)/);
  assert.match(app, /onLeavePage\(\(\) => UPD\.subs\.delete\(onUpd\)\)/);
  assert.match(app, /onLeavePage\(\(\) => \{ if \(S\.savesUi === savesHandler\) S\.savesUi = null; \}\)/);
});

test('P1 : la grille du bureau ET celle du mode console vident les jeux éloignés de l\'écran (le mode Panorama garde ses lignes)', () => {
  const app = read('src', 'renderer', 'app.js'), con = read('src', 'renderer', 'console.js');
  assert.match(app, /function makeRecycler\(opts\)/);
  assert.match(app, /const RECYCLE_SCREENS = 2\.5;/);
  assert.match(app, /if \(!el\.isConnected \|\| el\.dataset\.hollow \|\| el\.contains\(document\.activeElement\)\) return;/, 'une case qui a le focus n\'est jamais vidée');
  assert.match(app, /const recyclable = !\(S\.view === 'library' && viewModeId\(\) === 'details'\);/);
  assert.match(app, /RECYCLERS\.forEach\(r => r\.stop\(\)\)/);
  assert.match(app, /THEMES, PAGE_SIZE, makeRecycler,/);
  assert.match(con, /A\.makeRecycler\(\{ build: itemFor, aria: false \}\)/);   // 2.1.1 : jaquette ou ligne, selon l'affichage choisi
  assert.match(con, /recycle\.watch\(grid\);/);
});

test('P2 : le délai de fermeture des boutiques est de 10 minutes, Discord et Element exceptés', () => {
  const src = read('src', 'shop-view.js');
  assert.match(src, /const IDLE_CLOSE_MS = 10 \* 60 \* 1000;/);
  assert.match(src, /const keepsAlive = \(id\) => id === 'discord' \|\| id === 'element';/);
  assert.match(src, /isCurrentlyAudible/);
});

// ----- S5 : droits minimaux du workflow de publication -----
test('S5 : le workflow lit seulement par défaut ; seuls les trois travaux qui publient peuvent écrire, pas les tests', () => {
  const w = read('.github', 'workflows', 'release.yml').replace(/\r\n/g, '\n');
  assert.match(w, /\npermissions:\n  contents: read\n/, 'droit par défaut : lecture');
  assert.doesNotMatch(w, /\npermissions:\n  contents: write/, 'plus d\'écriture pour tout le workflow');
  const job = (name) => { const m = w.match(new RegExp('\\n  ' + name + ':\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n|$)')); assert.ok(m, 'travail ' + name); return m[1]; };
  assert.match(job('tests'), /permissions:\n      contents: read/);
  assert.match(job('tests'), /persist-credentials: false/);
  for (const j of ['exe', 'appimage', 'publier']) assert.match(job(j), /permissions:\n      contents: write/, j + ' peut publier');
  // Le test lancé par le workflow est bien celui de la suite complète.
  assert.match(job('tests'), /node --test test\/\*\.test\.js/);
});

// ---------- retour après la livraison : « isCtrlR is not defined » à chaque touche pressée ----------
test('Ctrl + R : isCtrlR et askRestart sont définies au niveau du fichier de main.js (createWindow s\'en sert à chaque touche)', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(/^function askRestart\(\) \{/m.test(main), 'askRestart doit être au niveau du fichier');
  assert.ok(/^function isCtrlR\(input\) \{/m.test(main), 'isCtrlR doit être au niveau du fichier');
  assert.ok(!/^ {2}(const|let|function) (askRestart|isCtrlR)\b/m.test(main), 'plus de seconde déclaration cachée dans start()');
  // l'écouteur de touches de la fenêtre s'en sert : s'il était hors de portée, chaque touche ferait une erreur inattendue
  assert.ok(/before-input-event[\s\S]{0,200}if \(isCtrlR\(input\)\) \{ e\.preventDefault\(\); askRestart\(\); return; \}/.test(main));
  const src = /^function isCtrlR\(input\) \{[\s\S]*?^\}/m.exec(main)[0];
  const isCtrlR = new Function(src + '; return isCtrlR;')();
  const k = (key, o) => Object.assign({ type: 'keyDown', key, control: false, shift: false, alt: false, meta: false }, o);
  assert.strictEqual(isCtrlR(k('r', { control: true })), true);
  assert.strictEqual(isCtrlR(k('R', { control: true })), true);
  for (const bad of [k('r'), k('r', { control: true, shift: true }), k('r', { control: true, alt: true }), k('PrintScreen'), k('a', { control: true }), k('r', { control: true, type: 'keyUp' }), null, undefined]) assert.strictEqual(isCtrlR(bad), false);
});
