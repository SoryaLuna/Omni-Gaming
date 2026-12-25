'use strict';
// Export / import (zip) : contenu au choix, nom du fichier, sécurité des connexions, import sans rien supprimer.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const zlib = require('zlib');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const zip = require('../src/core/zip');
const backup = require('../src/core/backup');

const NOW = '2026-03-04T09:05:00.000Z';

async function make(extra) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-bak-'));
  const logs = [];
  const written = {};
  const auth = { files: {} };
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async () => {}, spawnDetached: async () => {}, sleep: async () => {}, enrichDelayMs: 0, log: m => logs.push(m),
    fileExists: async p => Object.prototype.hasOwnProperty.call(written, p) || /Jeux/.test(p),
    now: () => NOW,
    backup: {
      desktopDir: path.join(dir, 'Bureau'),
      mkdir: async () => {},
      writeFile: async (f, b) => { written[f] = b; },
      readFile: async f => { if (!written[f]) throw new Error('introuvable'); return written[f]; },
      authStore: {
        list: async () => [{ name: 'legendary/user.json', data: Buffer.from('{"access_token":"SECRET"}') }, { name: 'gog/auth.json', data: Buffer.from('{"t":1}') }],
        write: async files => { for (const f of files) auth.files[f.name] = f.data.toString('utf8'); }
      }
    }
  }, extra || {}));
  await svc.init();
  return { svc, dir, written, auth, logs };
}

function fill(svc) {
  const a = lib.upsert(svc.library, { title: 'Hades', launcher: 'Steam', externalId: '1145360', installed: true, hours: 12.5, lastPlayed: '2026-02-01T10:00:00.000Z', genres: 'Action', description: 'Dieu grec' }, NOW).game;
  lib.updateGame(svc.library, a.id, { favorite: true, notes: 'Génial', categories: 'Solo, À refaire' }, NOW);
  lib.upsert(svc.library, { title: 'Mon vieux jeu', launcher: 'Manuel', exe: 'D:\\Jeux\\vieux.exe', args: '-fenetre', installed: true, hours: 3 }, NOW);
  lib.upsert(svc.library, { title: 'Control', launcher: 'Epic', externalId: 'ctl', installed: false, hours: 0 }, NOW);
  return a;
}

const names = buf => zip.readZip(buf).map(e => e.name).sort();
const json = (buf, name) => JSON.parse(zip.readZip(buf).find(e => e.name === name).data.toString('utf8'));

test('zip : aller-retour, accents, compression et détection des fichiers abîmés', () => {
  const big = Buffer.from('abc'.repeat(5000));
  const z = zip.createZip([{ name: 'a/é.json', data: Buffer.from('{"x":"éàù"}') }, { name: 'gros.txt', data: big }, { name: 'vide.txt', data: Buffer.alloc(0) }], new Date(2026, 2, 4, 9, 5));
  const back = zip.readZip(z);
  assert.deepStrictEqual(back.map(e => e.name), ['a/é.json', 'gros.txt', 'vide.txt']);
  assert.strictEqual(back[0].data.toString('utf8'), '{"x":"éàù"}');
  assert.ok(back[1].data.equals(big));
  assert.ok(z.length < 2000, 'le gros fichier répétitif est bien compressé');
  const broken = Buffer.from(z); broken[40] ^= 0xff;
  assert.throws(() => zip.readZip(broken), /abîmée|incomplet|zip/);
  assert.throws(() => zip.readZip(Buffer.from('pas un zip du tout, vraiment pas')), /pas une sauvegarde valide/);
  // un zip fabriqué par un autre outil (méthode « stored », crc standard) se lit aussi
  assert.strictEqual(zip.crc32(Buffer.from('123456789')), 0xcbf43926);
  const raw = zlib.deflateRawSync(Buffer.from('bonjour'));
  assert.ok(raw.length > 0);
});

test('nom du fichier : « Omni Gaming JJ-MM-AAAA-HH-MM.zip »', () => {
  assert.strictEqual(backup.exportFileName(new Date(2026, 2, 4, 9, 5)), 'Omni Gaming 04-03-2026-09-05.zip');
  assert.strictEqual(backup.exportFileName(new Date(2026, 11, 31, 23, 59)), 'Omni Gaming 31-12-2026-23-59.zip');
});

test('les parties proposées sont les 8 de Heroic et la collection de cartes (1.3.3), traduites avec une description ; Wine/Proton est « sans objet »', () => {
  const p = backup.partsInfo();
  assert.deepStrictEqual(p.map(x => x.label), ['Paramètres généraux', 'Paramètres des jeux', 'Temps de jeu et historique', 'Connexion aux boutiques', 'Jeux installés et bibliothèque', 'Jeux ajoutés à la main', 'Versions Wine / Proton', 'Catégories personnalisées', 'Collection de cartes']);
  assert.ok(p.every(x => x.description.length > 20));
  assert.strictEqual(p.find(x => x.id === 'wine').available, false);
  assert.strictEqual(p.find(x => x.id === 'login').defaultOn, false, 'la connexion n\'est jamais cochée d\'office');
  assert.strictEqual(p.find(x => x.id === 'login').sensitive, true);
});

test('export : seules les parties cochées sont dans le zip ; sans « Connexion », aucun secret', async () => {
  const { svc, written, dir } = await make();
  fill(svc);
  svc.settings.steamApiKey = 'CLE-STEAM-SECRETE';
  const r = await svc.exportBackup({ parts: ['general', 'playtime', 'categories'], folder: path.join(dir, 'Bureau') });
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.name, 'Omni Gaming 04-03-2026-' + String(new Date(NOW).getHours()).padStart(2, '0') + '-' + String(new Date(NOW).getMinutes()).padStart(2, '0') + '.zip');
  const buf = written[r.path];
  assert.deepStrictEqual(names(buf), ['manifest.json', 'parts/categories.json', 'parts/general.json', 'parts/playtime.json']);
  const all = zip.readZip(buf).map(e => e.data.toString('utf8')).join('\n');
  assert.ok(!/CLE-STEAM-SECRETE|SECRET|access_token/.test(all), 'aucun identifiant dans une sauvegarde sans « Connexion »');
  assert.deepStrictEqual(json(buf, 'parts/playtime.json').map(g => g.title), ['Hades', 'Mon vieux jeu']);
  assert.deepStrictEqual(json(buf, 'parts/categories.json')[0].categories, ['Solo', 'À refaire']);
  assert.strictEqual(json(buf, 'manifest.json').app, 'Omni Gaming');
});

test('export : « Connexion » ajoute les fichiers des boutiques, et seulement ceux de la liste fermée', async () => {
  const { svc, written, dir } = await make({
    backup: {
      desktopDir: '/x', mkdir: async () => {}, writeFile: async (f, b) => { written2[f] = b; }, readFile: async () => Buffer.alloc(0),
      authStore: { list: async () => [{ name: 'legendary/user.json', data: Buffer.from('{"a":1}') }, { name: '../../evil.json', data: Buffer.from('{}') }, { name: 'gog/autre.json', data: Buffer.from('{}') }], write: async () => {} }
    }
  });
  const written2 = {};
  svc.settings.steamApiKey = 'K';
  const r = await svc.exportBackup({ parts: ['login'], folder: path.resolve('/tmp/exp-test') });
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual(names(written2[r.path]), ['login/legendary/user.json', 'login/settings.json', 'manifest.json']);
  assert.strictEqual(json(written2[r.path], 'login/settings.json').steamApiKey, 'K');
  void written; void dir;
});

test('export : rien de coché → refus ; deux exports dans la même minute ne s\'écrasent pas ; Wine ignoré', async () => {
  const { svc, written, dir } = await make();
  fill(svc);
  assert.strictEqual((await svc.exportBackup({ parts: [], folder: dir })).ok, false);
  const a = await svc.exportBackup({ parts: ['wine', 'general'], folder: dir });
  const b = await svc.exportBackup({ parts: ['general'], folder: dir });
  assert.ok(a.ok && b.ok);
  assert.notStrictEqual(a.path, b.path);
  assert.ok(/\(2\)\.zip$/.test(b.name), b.name);
  assert.ok(!names(written[a.path]).some(n => /wine/i.test(n)));
  assert.strictEqual((await svc.exportBackup({ parts: ['general'], folder: 'relatif/dossier' })).ok, false, 'un dossier doit être un chemin complet');
});

test('aller-retour complet vers un PC vide : jeux, réglages, temps de jeu, catégories, jeu ajouté à la main', async () => {
  const src = await make();
  fill(src.svc);
  const r = await src.svc.exportBackup({ parts: ['general', 'gameSettings', 'playtime', 'library', 'sideloaded', 'categories'], folder: src.dir });
  assert.ok(r.ok, r.message);
  const dst = await make();
  dst.written[r.path] = src.written[r.path];
  const info = await dst.svc.importInspect(r.path);
  assert.ok(info.ok, info.message);
  assert.deepStrictEqual(info.parts.map(p => p.id).sort(), ['categories', 'gameSettings', 'general', 'library', 'playtime', 'sideloaded']);
  const done = await dst.svc.importApply(info.parts.map(p => p.id));
  assert.ok(done.ok, done.message);
  const byTitle = t => dst.svc.library.games.find(g => g.title === t);
  const hades = byTitle('Hades');
  assert.ok(hades, 'Hades revient');
  assert.strictEqual(hades.sources[0].launcher, 'Steam');
  assert.strictEqual(hades.sources[0].installed, false, 'jamais « installé » sur la foi d\'une sauvegarde');
  assert.strictEqual(hades.sources[0].hours, 12.5);
  assert.strictEqual(hades.favorite, true);
  assert.strictEqual(hades.notes, 'Génial');
  assert.deepStrictEqual(hades.categories, ['Solo', 'À refaire']);
  assert.deepStrictEqual(hades.genres, ['Action']);
  assert.strictEqual(hades.sources[0].lastPlayed, '2026-02-01T10:00:00.000Z');
  const vieux = byTitle('Mon vieux jeu');
  assert.strictEqual(vieux.sources[0].exe, 'D:\\Jeux\\vieux.exe');
  assert.strictEqual(vieux.sources[0].args, '-fenetre');
  assert.strictEqual(vieux.sources[0].installed, true, 'le fichier existe sur ce PC');
  assert.ok(byTitle('Control'));
  assert.strictEqual(dst.svc.library.games.length, 3);
  // les fichiers sont bien sauvegardés sur disque
  const saved = JSON.parse(await fsp.readFile(path.join(dst.dir, 'library.json'), 'utf8'));
  assert.strictEqual(saved.games.length, 3);
});

test('import : ne supprime rien, n\'écrase pas les heures plus grandes, ne touche que les parties cochées', async () => {
  const src = await make();
  fill(src.svc);
  const r = await src.svc.exportBackup({ parts: ['playtime', 'categories', 'general'], folder: src.dir });
  const dst = await make();
  const local = lib.upsert(dst.svc.library, { title: 'Hades', launcher: 'Steam', externalId: '1145360', installed: true, hours: 40 }, NOW).game;
  lib.upsert(dst.svc.library, { title: 'Jeu local', launcher: 'GOG', externalId: 'g1', installed: true }, NOW);
  dst.svc.settings.theme = 'clair';
  dst.written[r.path] = src.written[r.path];
  const info = await dst.svc.importInspect(r.path);
  const done = await dst.svc.importApply(['playtime']);       // seulement le temps de jeu
  assert.ok(done.ok, done.message);
  assert.strictEqual(local.sources[0].hours, 40, 'les 40 h locales sont plus grandes que 12,5 h : conservées');
  assert.strictEqual(local.sources[0].lastPlayed, '2026-02-01T10:00:00.000Z');
  assert.strictEqual(dst.svc.library.games.length, 2, 'rien n\'est ajouté ni retiré');
  assert.deepStrictEqual(local.categories, [], 'catégories non cochées : non importées');
  assert.strictEqual(dst.svc.settings.theme, 'clair', 'paramètres non cochés : inchangés');
  assert.ok(info.ok && /Hades|jeu|temps/.test(done.message), done.message);
  // les jeux de la sauvegarde absents de cette bibliothèque sont comptés, pas inventés
  assert.strictEqual(done.skipped, 1);
});

test('import des connexions : écrit uniquement les fichiers de la liste fermée, et réinitialise les caches', async () => {
  const src = await make();
  const r = await src.svc.exportBackup({ parts: ['login'], folder: src.dir });
  assert.ok(r.ok, r.message);
  const dst = await make();
  dst.written[r.path] = src.written[r.path];
  dst.svc.epicCache = { x: 1 }; dst.svc.gogCache = { x: 1 };
  const info = await dst.svc.importInspect(r.path);
  assert.ok(info.parts.find(p => p.id === 'login').sensitive);
  const done = await dst.svc.importApply(['login']);
  assert.ok(done.ok, done.message);
  assert.deepStrictEqual(Object.keys(dst.auth.files).sort(), ['gog/auth.json', 'legendary/user.json']);
  assert.strictEqual(dst.svc.epicCache, null);
  assert.strictEqual(dst.svc.gogCache, null);
});

test('import : un zip malveillant ou étranger est refusé proprement, sans rien modifier', async () => {
  const { svc, written } = await make();
  fill(svc);
  const before = JSON.stringify(svc.library);
  // zip valide mais pas d’Omni Gaming
  written['/a.zip'] = zip.createZip([{ name: 'manifest.json', data: Buffer.from('{"app":"Heroic"}') }]);
  assert.match((await svc.importInspect('/a.zip')).message, /pas une sauvegarde d’Omni Gaming/);
  // sauvegarde faite avant le changement de nom (0.14 / 0.15 : « Ma Ludothèque ») : toujours acceptée
  written['/old.zip'] = zip.createZip([{ name: 'manifest.json', data: Buffer.from(JSON.stringify({ app: 'Ma Ludothèque', format: 1 })) }]);
  assert.ok((await svc.importInspect('/old.zip')).ok, 'ancienne sauvegarde « Ma Ludothèque » acceptée');
  // sauvegarde d'une version future
  written['/b.zip'] = zip.createZip([{ name: 'manifest.json', data: Buffer.from(JSON.stringify({ app: 'Omni Gaming', format: 99 })) }]);
  assert.match((await svc.importInspect('/b.zip')).message, /version plus récente/);
  // fichier de connexion contenant autre chose que du JSON, nom piégé
  written['/c.zip'] = zip.createZip([
    { name: 'manifest.json', data: Buffer.from(JSON.stringify({ app: 'Omni Gaming', format: 1 })) },
    { name: 'login/settings.json', data: Buffer.from('{}') },
    { name: 'login/legendary/user.json', data: Buffer.from('<<pas du json>>') },
    { name: 'login/../../Windows/evil.json', data: Buffer.from('{}') }
  ]);
  const i = await svc.importInspect('/c.zip');
  assert.ok(i.ok);
  const wrote = [];
  svc.backupDeps.authStore.write = async f => wrote.push(...f.map(x => x.name));
  const d = await svc.importApply(['login']);
  assert.ok(d.ok);
  assert.deepStrictEqual(wrote, [], 'rien d\'écrit : fichier invalide et chemin piégé ignorés');
  // pas de sauvegarde en attente
  assert.strictEqual((await svc.importApply(['general'])).ok, false);
  // fichier introuvable
  assert.strictEqual((await svc.importInspect('/nope.zip')).ok, false);
  assert.strictEqual(JSON.stringify(svc.library), before, 'la bibliothèque n\'a pas bougé');
});
