'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Vault, KEEP, relOk, gameDirName, safeName } = require('../src/core/saves/vault');

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'omni-vault-')); }
const rm = d => fs.rmSync(d, { recursive: true, force: true });

// Un « PC » avec des sauvegardes de jeu dans <pc>/AppData/Jeu/
function makePc(root, files) {
  const base = path.join(root, 'pc', 'AppData');
  for (const [rel, content] of Object.entries(files)) {
    const f = path.join(base, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, content);
  }
  return base;
}
function itemsOf(base, rels) {
  return rels.map(rel => { const abs = path.join(base, ...rel.split('/')); const st = fs.statSync(abs); return { ph: 'winAppData', rel, abs, size: st.size, mtimeMs: Math.round(st.mtimeMs) }; });
}
let clock = Date.UTC(2026, 11, 9, 12, 0, 0);
const mkVault = (dir, extra) => new Vault(Object.assign({ dir, now: () => (clock += 60000) }, extra || {}));
const GAME = { key: 'elden ring', title: 'Elden Ring' };
const resolver = base => (ph, rel) => (ph === 'winAppData' && relOk(ph, rel) ? path.join(base, ...rel.split('/')) : null);

test('noms de dossiers sûrs', () => {
  assert.strictEqual(safeName('Jeu: le "retour" <3> ?'), 'Jeu le retour 3');
  assert.strictEqual(safeName('...'), 'jeu');
  assert.ok(gameDirName('k', 'Elden Ring').startsWith('Elden Ring ['));
  assert.notStrictEqual(gameDirName('a', 'X'), gameDirName('b', 'X'));
  assert.ok(!/[<>:"/\\|?*]/.test(gameDirName('k', 'a/b:c')));
});

test('backup : première sauvegarde, structure, empreintes, relecture', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/slot1.sav': 'AAAA', 'Jeu/sub/slot2.sav': 'BB' });
    const v = mkVault(path.join(root, 'coffre'));
    const r = await v.backup(GAME, itemsOf(base, ['Jeu/slot1.sav', 'Jeu/sub/slot2.sav']), { reason: 'manuel' });
    assert.strictEqual(r.status, 'created');
    assert.strictEqual(r.files, 2);
    assert.strictEqual(r.bytes, 6);
    const gdir = v.gameDir(GAME.key, GAME.title);
    const vs = await v.versions(gdir);
    assert.strictEqual(vs.length, 1);
    assert.strictEqual(fs.readFileSync(path.join(gdir, vs[0].id, 'files', 'winAppData', 'Jeu', 'sub', 'slot2.sav'), 'utf8'), 'BB');
    const meta = JSON.parse(fs.readFileSync(path.join(gdir, vs[0].id, 'version.json'), 'utf8'));
    assert.strictEqual(meta.files[0].sha256.length, 64);
    assert.strictEqual(meta.files[0].abs, path.join(base, 'Jeu', 'slot1.sav'));
    assert.deepStrictEqual((await v.verify(gdir, vs[0].id)).ok, true);
    assert.deepStrictEqual(fs.readdirSync(gdir).filter(n => n.startsWith('.tmp')), [], 'pas de dossier temporaire oublié');
    const games = await v.games();
    assert.strictEqual(games.length, 1);
    assert.strictEqual(games[0].title, 'Elden Ring');
    assert.strictEqual(games[0].last.id, vs[0].id);
  } finally { rm(root); }
});

test('backup : rien n\'a changé → pas de nouvelle version ; contenu changé → nouvelle version', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': '1111' });
    const v = mkVault(path.join(root, 'coffre'));
    const it = () => itemsOf(base, ['Jeu/a.sav']);
    assert.strictEqual((await v.backup(GAME, it())).status, 'created');
    assert.strictEqual((await v.backup(GAME, it())).status, 'unchanged');
    // la date change mais pas le contenu : toujours « déjà à jour »
    const f = path.join(base, 'Jeu', 'a.sav'); const t = new Date(Date.now() + 5000); fs.utimesSync(f, t, t);
    assert.strictEqual((await v.backup(GAME, it())).status, 'unchanged');
    assert.strictEqual((await v.versions(v.gameDir(GAME.key, GAME.title))).length, 1);
    fs.writeFileSync(f, '2222');
    assert.strictEqual((await v.backup(GAME, it())).status, 'created');
    assert.strictEqual((await v.versions(v.gameDir(GAME.key, GAME.title))).length, 2);
    assert.strictEqual((await v.backup(GAME, it(), { force: true })).status, 'created', 'force : on refait même sans changement');
  } finally { rm(root); }
});

test('backup : aucune sauvegarde sur le PC → « vide », sans dossier inutile', async () => {
  const root = tmpdir();
  try {
    const v = mkVault(path.join(root, 'coffre'));
    const r = await v.backup(GAME, []);
    assert.strictEqual(r.status, 'empty');
    assert.strictEqual(fs.existsSync(path.join(root, 'coffre')), false);
  } finally { rm(root); }
});

test('prune : on ne garde que les 5 dernières versions, les plus récentes', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'v0' });
    const v = mkVault(path.join(root, 'coffre'));
    const ids = [];
    for (let i = 0; i < KEEP + 3; i++) {
      // taille différente à chaque tour : sinon, deux écritures dans la même milliseconde ont la même date et le même poids, et la sauvegarde répond « déjà à jour »
      fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'version ' + i + '.'.repeat(i));
      const r = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
      assert.strictEqual(r.status, 'created');
      ids.push(r.versionId);
    }
    const vs = await v.versions(v.gameDir(GAME.key, GAME.title));
    assert.strictEqual(vs.length, KEEP);
    assert.deepStrictEqual(vs.map(x => x.id), ids.slice(-KEEP).reverse());
  } finally { rm(root); }
});

test('backup : échec de copie → rien de cassé, anciennes versions intactes, pas de dossier temporaire', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'ok' });
    const v = mkVault(path.join(root, 'coffre'));
    assert.strictEqual((await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']))).status, 'created');
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'nouveau');
    // un « fichier » qui est en réalité un dossier : la copie échoue (EISDIR)
    fs.mkdirSync(path.join(base, 'Jeu', 'dossier'));
    const items = itemsOf(base, ['Jeu/a.sav']).concat([{ ph: 'winAppData', rel: 'Jeu/dossier', abs: path.join(base, 'Jeu', 'dossier'), size: 1, mtimeMs: 1 }]);
    const r = await v.backup(GAME, items);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.status, 'error');
    assert.ok(/Copie impossible/.test(r.message));
    const gdir = v.gameDir(GAME.key, GAME.title);
    const vs = await v.versions(gdir);
    assert.strictEqual(vs.length, 1);
    assert.strictEqual((await v.verify(gdir, vs[0].id)).ok, true);
    assert.deepStrictEqual(fs.readdirSync(gdir).filter(n => n.startsWith('.tmp')), []);
  } finally { rm(root); }
});

test('backup : un fichier qui disparaît pendant la copie est simplement oublié', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'ok', 'Jeu/b.sav': 'zz' });
    const v = mkVault(path.join(root, 'coffre'));
    const items = itemsOf(base, ['Jeu/a.sav', 'Jeu/b.sav']);
    fs.rmSync(path.join(base, 'Jeu', 'b.sav'));
    const r = await v.backup(GAME, items);
    assert.strictEqual(r.status, 'created');
    assert.strictEqual(r.files, 1);
  } finally { rm(root); }
});

test('verify : détecte un fichier abîmé, absent ou de mauvaise taille', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'AAAA', 'Jeu/b.sav': 'BBBB', 'Jeu/c.sav': 'CCCC' });
    const v = mkVault(path.join(root, 'coffre'));
    const r = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav', 'Jeu/b.sav', 'Jeu/c.sav']));
    const gdir = v.gameDir(GAME.key, GAME.title);
    const fdir = path.join(gdir, r.versionId, 'files', 'winAppData', 'Jeu');
    fs.writeFileSync(path.join(fdir, 'a.sav'), 'AAAX');         // même taille, contenu différent
    fs.writeFileSync(path.join(fdir, 'b.sav'), 'BB');           // taille différente
    fs.rmSync(path.join(fdir, 'c.sav'));                        // absent
    const chk = await v.verify(gdir, r.versionId);
    assert.strictEqual(chk.ok, false);
    assert.deepStrictEqual(chk.bad.map(b => b.rel + ':' + b.problem).sort(), ['Jeu/a.sav:contenu abîmé', 'Jeu/b.sav:taille différente', 'Jeu/c.sav:fichier absent']);
  } finally { rm(root); }
});

test('restore : remet les fichiers, met l\'ancien état de côté, puis « annuler » le restitue', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'ancien A', 'Jeu/b.sav': 'ancien B' });
    const v = mkVault(path.join(root, 'coffre'));
    await v.backup(GAME, itemsOf(base, ['Jeu/a.sav', 'Jeu/b.sav']));
    const gdir = v.gameDir(GAME.key, GAME.title);
    // la sauvegarde du PC évolue, un fichier est supprimé
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'NOUVEAU A');
    fs.rmSync(path.join(base, 'Jeu', 'b.sav'));
    const r = await v.restore(gdir, { resolveTarget: resolver(base) });
    assert.strictEqual(r.ok, true, r.message);
    assert.strictEqual(r.restored, 2);
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'a.sav'), 'utf8'), 'ancien A');
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'b.sav'), 'utf8'), 'ancien B');
    assert.strictEqual(fs.readFileSync(path.join(gdir, 'avant-restauration', 'files', 'winAppData', 'Jeu', 'a.sav'), 'utf8'), 'NOUVEAU A');
    assert.deepStrictEqual(fs.readdirSync(path.join(base, 'Jeu')).filter(n => n.endsWith('.omni-tmp')), []);
    // annuler
    const u = await v.undoRestore(gdir, resolver(base));
    assert.strictEqual(u.ok, true, u.message);
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'a.sav'), 'utf8'), 'NOUVEAU A');
    assert.strictEqual(fs.existsSync(path.join(base, 'Jeu', 'b.sav')), false, 'b.sav n\'existait pas avant la restauration');
    assert.strictEqual((await v.undoRestore(gdir, resolver(base))).ok, false, 'on ne peut annuler qu\'une fois');
  } finally { rm(root); }
});

// Deux écritures à quelques millisecondes d'écart peuvent recevoir la même date de fichier : on avance la seconde, comme dans la vraie vie.
const later = f => { const t = new Date(Date.now() + 2000); fs.utimesSync(f, t, t); };

test('restore : retour arrière automatique sur la version précédente si la dernière est abîmée', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'version 1' });
    const v = mkVault(path.join(root, 'coffre'));
    const r1 = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'version 2');
    later(path.join(base, 'Jeu', 'a.sav'));
    const r2 = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    const gdir = v.gameDir(GAME.key, GAME.title);
    fs.writeFileSync(path.join(gdir, r2.versionId, 'files', 'winAppData', 'Jeu', 'a.sav'), 'version X');     // abîmée
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'état actuel');
    const r = await v.restore(gdir, { resolveTarget: resolver(base) });
    assert.strictEqual(r.ok, true, r.message);
    assert.strictEqual(r.versionId, r1.versionId);
    assert.strictEqual(r.usedFallback, true);
    assert.strictEqual(r.corrupted.length, 1);
    assert.strictEqual(r.corrupted[0].id, r2.versionId);
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'a.sav'), 'utf8'), 'version 1');
  } finally { rm(root); }
});

test('restore : version choisie abîmée → on ne touche à rien ; toutes abîmées → rien ne change', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'v1' });
    const v = mkVault(path.join(root, 'coffre'));
    const r1 = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'v2');
    later(path.join(base, 'Jeu', 'a.sav'));
    const r2 = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    const gdir = v.gameDir(GAME.key, GAME.title);
    fs.writeFileSync(path.join(gdir, r2.versionId, 'files', 'winAppData', 'Jeu', 'a.sav'), 'XX');
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'actuel');
    const one = await v.restore(gdir, { versionId: r2.versionId, resolveTarget: resolver(base) });
    assert.strictEqual(one.ok, false);
    assert.ok(/abîmée/.test(one.message));
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'a.sav'), 'utf8'), 'actuel');
    fs.writeFileSync(path.join(gdir, r1.versionId, 'files', 'winAppData', 'Jeu', 'a.sav'), 'YY');
    const all = await v.restore(gdir, { resolveTarget: resolver(base) });
    assert.strictEqual(all.ok, false);
    assert.strictEqual(all.corrupted.length, 2);
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'a.sav'), 'utf8'), 'actuel');
    assert.strictEqual(fs.existsSync(path.join(gdir, 'avant-restauration')), false);
  } finally { rm(root); }
});

test('restore : choisir une ancienne version précise', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'un' });
    const v = mkVault(path.join(root, 'coffre'));
    const r1 = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'deux'); await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    const r = await v.restore(v.gameDir(GAME.key, GAME.title), { versionId: r1.versionId, resolveTarget: resolver(base) });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'a.sav'), 'utf8'), 'un');
    assert.strictEqual(r.usedFallback, false);
  } finally { rm(root); }
});

test('restore : échec en route (dossier de destination impossible) → état d\'avant remis', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'A1', 'Jeu/b.sav': 'B1' });
    const v = mkVault(path.join(root, 'coffre'));
    await v.backup(GAME, itemsOf(base, ['Jeu/a.sav', 'Jeu/b.sav']));
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'A-actuel');
    // b.sav devient un dossier : le poser par-dessus échoue après avoir posé a.sav
    fs.rmSync(path.join(base, 'Jeu', 'b.sav'));
    fs.mkdirSync(path.join(base, 'Jeu', 'b.sav'));
    fs.writeFileSync(path.join(base, 'Jeu', 'b.sav', 'x'), 'x');
    const r = await v.restore(v.gameDir(GAME.key, GAME.title), { resolveTarget: resolver(base) });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(fs.readFileSync(path.join(base, 'Jeu', 'a.sav'), 'utf8'), 'A-actuel', 'a.sav remis comme avant');
    assert.ok(fs.statSync(path.join(base, 'Jeu', 'b.sav')).isDirectory());
  } finally { rm(root); }
});

test('restore : emplacement inconnu ou dangereux → refusé, rien d\'écrit', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'A1' });
    const v = mkVault(path.join(root, 'coffre'));
    await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    const gdir = v.gameDir(GAME.key, GAME.title);
    const r = await v.restore(gdir, { resolveTarget: () => null });
    assert.strictEqual(r.ok, false);
    assert.ok(/où remettre/.test(r.message));
    assert.ok(!relOk('winAppData', '../../x'));
    assert.ok(!relOk('win/AppData', 'a'));
    assert.ok(!relOk('winAppData', '/abs'));
    assert.ok(!relOk('winAppData', 'C:\\x'));
    assert.ok(relOk('winAppData', 'Dossier avec espaces/é.sav'));
  } finally { rm(root); }
});

test('mergeInto (export puis import) : copie vérifiée, versions déjà présentes sautées', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'un' });
    const v = mkVault(path.join(root, 'coffre'));
    await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'deux'); await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    await v.backup({ key: 'autre', title: 'Autre jeu' }, itemsOf(base, ['Jeu/a.sav']));
    const usb = path.join(root, 'usb', 'Sauvegarde jeux');
    const ex = await v.mergeInto(v.dir, usb);
    assert.strictEqual(ex.ok, true);
    assert.strictEqual(ex.games, 2);
    assert.strictEqual(ex.added, 3);
    assert.deepStrictEqual(ex.errors, []);
    const ex2 = await v.mergeInto(v.dir, usb);
    assert.strictEqual(ex2.added, 0);
    assert.strictEqual(ex2.skipped, 3);
    // « nouveau PC » : coffre vide, import depuis la clé
    const v2 = mkVault(path.join(root, 'coffre2'));
    const im = await v2.mergeInto(usb, v2.dir, { prune: true });
    assert.strictEqual(im.added, 3);
    const games = await v2.games();
    assert.deepStrictEqual(games.map(g => g.title), ['Autre jeu', 'Elden Ring']);
    assert.strictEqual(games.find(g => g.key === 'elden ring').versions.length, 2);
    const g2 = games.find(g => g.key === 'elden ring');
    assert.strictEqual((await v2.verify(g2.dir, g2.versions[0].id)).ok, true);
    // et on peut restaurer depuis le coffre importé, même avec un autre nom d'utilisateur (autre dossier de base)
    const base2 = path.join(root, 'pc2', 'AppData');
    const r = await v2.restore(g2.dir, { resolveTarget: resolver(base2) });
    assert.strictEqual(r.ok, true, r.message);
    assert.strictEqual(fs.readFileSync(path.join(base2, 'Jeu', 'a.sav'), 'utf8'), 'deux');
  } finally { rm(root); }
});

test('mergeInto : une version abîmée à la source n\'est pas importée, les autres le sont', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'un' });
    const v = mkVault(path.join(root, 'coffre'));
    const r1 = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'deux'); await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    const gdir = v.gameDir(GAME.key, GAME.title);
    fs.writeFileSync(path.join(gdir, r1.versionId, 'files', 'winAppData', 'Jeu', 'a.sav'), 'XX');
    const v2 = mkVault(path.join(root, 'coffre2'));
    const im = await v2.mergeInto(v.dir, v2.dir);
    assert.strictEqual(im.added, 1);
    assert.strictEqual(im.errors.length, 1);
    assert.ok(/abîmée/.test(im.errors[0]));
    assert.deepStrictEqual(fs.readdirSync(v2.gameDir(GAME.key, GAME.title)).filter(n => n.startsWith('.tmp')), []);
  } finally { rm(root); }
});

test('mergeInto : refuse un dossier dans le coffre (ou qui le contient), ignore les dossiers étrangers', async () => {
  const root = tmpdir();
  try {
    const v = mkVault(path.join(root, 'coffre'));
    fs.mkdirSync(v.dir, { recursive: true });
    assert.strictEqual((await v.mergeInto(v.dir, path.join(v.dir, 'sous'))).ok, false);
    assert.strictEqual((await v.mergeInto(root, v.dir)).ok, false);
    const etranger = path.join(root, 'etranger'); fs.mkdirSync(path.join(etranger, 'Photos'), { recursive: true }); fs.writeFileSync(path.join(etranger, 'Photos', 'x.jpg'), 'x');
    const r = await v.mergeInto(etranger, path.join(root, 'dest'));
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.games, 0);
    assert.strictEqual(r.added, 0);
  } finally { rm(root); }
});

test('versions : un dossier de version sans description lisible est signalé, et nettoyé après une bonne sauvegarde', async () => {
  const root = tmpdir();
  try {
    const base = makePc(root, { 'Jeu/a.sav': 'un' });
    const v = mkVault(path.join(root, 'coffre'));
    const r1 = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    const gdir = v.gameDir(GAME.key, GAME.title);
    fs.writeFileSync(path.join(gdir, r1.versionId, 'version.json'), '{ pas du json');
    let vs = await v.versions(gdir);
    assert.strictEqual(vs[0].ok, false);
    assert.strictEqual((await v.restore(gdir, { resolveTarget: resolver(base) })).ok, false);
    fs.writeFileSync(path.join(base, 'Jeu', 'a.sav'), 'deux');
    const r2 = await v.backup(GAME, itemsOf(base, ['Jeu/a.sav']));
    assert.strictEqual(r2.status, 'created');
    vs = await v.versions(gdir);
    assert.strictEqual(vs.length, 1, 'la version illisible plus ancienne est retirée');
    assert.strictEqual(vs[0].ok, true);
  } finally { rm(root); }
});
