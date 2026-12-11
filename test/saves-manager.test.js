'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SaveManager, MANIFEST_URL } = require('../src/core/saves/manager');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const rm = d => fs.rmSync(d, { recursive: true, force: true });
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };

function manifestText(extra) {
  let t = `
Test Game One:
  files:
    <xdgData>/TestGameOne/saves:
      tags:
        - save
    <xdgData>/TestGameOne/graphics.cfg:
      tags:
        - config
  steam:
    id: 111
Test Game Two:
  files:
    <home>/.config/two/slots:
      tags:
        - save
    <base>/profile.sav:
      tags:
        - save
  installDir:
    Two Dir: {}
Game Three:
  files:
    <xdgConfig>/three:
      tags:
        - config
Game Alias Name:
  alias: "Test Game One"
`;
  for (let i = 0; i < 600; i++) t += 'Filler ' + i + ':\n  files:\n    <xdgData>/Filler' + i + '/saves:\n      tags:\n        - save\n  steam:\n    id: ' + (900000 + i) + '\n';
  return t + (extra || '');
}

function setup(o) {
  const opt = o || {};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-mgr-'));
  const home = path.join(root, 'home');
  const dirs = { root, home, data: path.join(root, 'data'), vault: path.join(root, 'docs', 'Omni', 'Sauvegarde jeux'), steam: path.join(root, 'steam'), lib: path.join(root, 'lib') };
  fs.mkdirSync(path.join(dirs.steam, 'userdata', '4242'), { recursive: true });
  const calls = [];
  const state = { text: opt.text || manifestText(), etag: '"abc"', status: 200, running: new Set(), settings: { savesAuto: true }, events: [], now: Date.UTC(2026, 11, 9, 12, 0, 0) };
  const games = [
    { id: 'g1', title: 'Test Game One', sources: [{ launcher: 'Steam', externalId: '111', installed: true, installPath: path.join(dirs.lib, 'steamapps', 'common', 'Test Game One') }] },
    { id: 'g2', title: 'Test Game Two™', sources: [{ launcher: 'Epic', externalId: 'zz', installed: true, installPath: path.join(dirs.lib, 'Two Dir') }] },
    { id: 'g3', title: 'Game Three', sources: [{ launcher: 'GOG', externalId: '33' }] },
    { id: 'g4', title: 'Totalement Inconnu', sources: [{ launcher: 'Steam', externalId: '5' }] },
    { id: 'g5', title: 'Game Alias Name', sources: [] }
  ];
  const m = new SaveManager({
    dataDir: dirs.data, vaultDir: () => dirs.vault, getGames: () => games, getSettings: () => state.settings,
    findSteamDir: async () => dirs.steam, documentsDir: () => path.join(root, 'docs'),
    fetchImpl: async (url, init) => {
      calls.push({ url, headers: (init && init.headers) || {} });
      if (state.fail) throw new Error('réseau coupé');
      if (init && init.headers && init.headers['If-None-Match'] === state.etag && state.status === 200) return { ok: false, status: 304, headers: { get: () => null }, text: async () => '' };
      return { ok: state.status === 200, status: state.status, headers: { get: k => (/etag/i.test(k) ? state.etag : /length/i.test(k) ? String(state.text.length) : null) }, text: async () => state.text };
    },
    now: () => (state.now += 1000), log: () => {}, emit: (c, p) => state.events.push(p),
    platform: 'linux', env: {}, homedir: home, osUserName: 'marie',
    isRunning: id => state.running.has(id), autoDelayMs: 20
  });
  // sauvegardes « sur le PC »
  put(path.join(home, '.local', 'share', 'TestGameOne', 'saves', 'slot1.sav'), 'un-un');
  put(path.join(home, '.local', 'share', 'TestGameOne', 'saves', 'slot2.sav'), 'un-deux');
  put(path.join(home, '.local', 'share', 'TestGameOne', 'graphics.cfg'), 'réglages');
  put(path.join(home, '.config', 'two', 'slots', 'a.sav'), 'deux-a');
  put(path.join(dirs.lib, 'Two Dir', 'profile.sav'), 'profil');
  put(path.join(home, '.config', 'three', 'x.cfg'), 'config seule');
  return { m, dirs, calls, state, games, done: () => { m.stop(); rm(root); } };
}

test('status : avant le premier téléchargement', async () => {
  const t = setup();
  try {
    const s = await t.m.status();
    assert.strictEqual(s.manifest.present, false);
    assert.strictEqual(s.supported, true);
    assert.strictEqual(s.auto, true);
    assert.strictEqual(s.folder, t.dirs.vault);
    assert.ok(/PCGamingWiki/.test(s.attribution.text));
    assert.deepStrictEqual((await t.m.scan()).needManifest, true);
    assert.deepStrictEqual((await t.m.backup(null)).needManifest, true);
  } finally { t.done(); }
});

test('updateManifest : téléchargement, puis « déjà à jour » (ETag), puis forcé', async () => {
  const t = setup();
  try {
    const r = await t.m.updateManifest();
    assert.strictEqual(r.ok, true, r.message);
    assert.strictEqual(r.updated, true);
    assert.ok(r.entries >= 600);
    assert.strictEqual(t.calls[0].url, MANIFEST_URL);
    assert.ok(MANIFEST_URL.startsWith('https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/'));
    assert.ok(!('If-None-Match' in t.calls[0].headers));
    const s = await t.m.status();
    assert.strictEqual(s.manifest.present, true);
    assert.ok(s.manifest.entries >= 600);
    assert.strictEqual(s.manifest.ageDays, 0);
    const r2 = await t.m.updateManifest();
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(r2.updated, false);
    assert.strictEqual(t.calls[1].headers['If-None-Match'], '"abc"');
    const r3 = await t.m.updateManifest({ force: true });
    assert.strictEqual(r3.updated, true);
    assert.ok(!('If-None-Match' in t.calls[2].headers));
  } finally { t.done(); }
});

test('updateManifest : réseau coupé, erreur HTTP, fichier qui n\'est pas la base → rien ne change', async () => {
  const t = setup();
  try {
    t.state.fail = true;
    const a = await t.m.updateManifest();
    assert.strictEqual(a.ok, false); assert.ok(/GitHub/.test(a.message));
    t.state.fail = false; t.state.status = 503;
    const b = await t.m.updateManifest();
    assert.strictEqual(b.ok, false); assert.ok(/503/.test(b.message));
    t.state.status = 200; t.state.text = '<html>page d\'erreur</html>';
    const c = await t.m.updateManifest();
    assert.strictEqual(c.ok, false); assert.ok(/ne ressemble pas/.test(c.message));
    assert.strictEqual((await t.m.status()).manifest.present, false);
    // une bonne base est en place, puis une mauvaise arrive : l'ancienne reste
    t.state.text = manifestText();
    assert.strictEqual((await t.m.updateManifest()).ok, true);
    t.state.text = 'Seul:\n  files:\n    <base>/a:\n      tags: [save]\n';
    assert.strictEqual((await t.m.updateManifest({ force: true })).ok, false);
    assert.ok((await t.m.status()).manifest.entries >= 600);
    assert.strictEqual(t.m.busy, '');
  } finally { t.done(); }
});

test('scan : reconnaît les jeux (Steam, nom avec ™, alias), ignore réglages seuls et inconnus', async () => {
  const t = setup();
  try {
    await t.m.updateManifest();
    const r = await t.m.scan();
    assert.strictEqual(r.ok, true, r.message);
    const by = Object.fromEntries(r.rows.map(x => [x.id, x]));
    assert.ok(by.g1 && by.g2, JSON.stringify(r.rows));
    assert.strictEqual(by.g1.files, 2);       // slot1 + slot2, pas graphics.cfg (config)
    assert.strictEqual(by.g1.bytes, Buffer.byteLength('un-un') + Buffer.byteLength('un-deux'));
    assert.strictEqual(by.g2.files, 2);       // dossier + <base>
    assert.ok(!by.g3, 'réglages seuls : pas de sauvegarde');
    assert.ok(!by.g4, 'jeu inconnu');
    assert.ok(!by.g5, 'même jeu que Test Game One (alias) : une seule fois');
    assert.ok(r.matched >= 3);
    assert.strictEqual(r.total, 5);
  } finally { t.done(); }
});

test('backup : tout sauvegarder, puis « déjà à jour », puis nouvelle version après un changement', async () => {
  const t = setup();
  try {
    await t.m.updateManifest();
    const a = await t.m.backup(null, { reason: 'manuel' });
    assert.strictEqual(a.ok, true, JSON.stringify(a));
    assert.strictEqual(a.created, 2);
    assert.strictEqual(a.files, 4);
    assert.deepStrictEqual(a.titles.sort(), ['Test Game One', 'Test Game Two™']);
    assert.ok(/2 jeux sauvegardés/.test(a.message));
    const b = await t.m.backup(null);
    assert.strictEqual(b.created, 0);
    assert.strictEqual(b.unchanged, 2);
    fs.writeFileSync(path.join(t.dirs.home, '.local', 'share', 'TestGameOne', 'saves', 'slot1.sav'), 'modifié !');
    const c = await t.m.backup(['g1']);
    assert.strictEqual(c.created, 1);
    const s = await t.m.status();
    assert.strictEqual(s.vault.games, 2);
    assert.strictEqual(s.vault.versions, 3);
    assert.ok(s.vault.last);
    const v = await t.m.versions('g1');
    assert.strictEqual(v.versions.length, 2);
    assert.strictEqual(v.title, 'Test Game One');
    const files = fs.readdirSync(t.dirs.vault);
    assert.ok(files.some(n => n.startsWith('Test Game One [')));
    assert.ok(t.state.events.some(e => e && e.kind === 'backup' && e.finished));
  } finally { t.done(); }
});

test('backup : un jeu ouvert est ignoré ; une opération déjà en cours refuse la suivante', async () => {
  const t = setup();
  try {
    await t.m.updateManifest();
    t.state.running.add('g1');
    const a = await t.m.backup(null);
    assert.strictEqual(a.running, 1);
    assert.strictEqual(a.created, 1);
    t.state.running.clear();
    t.m.busy = 'scan';
    const b = await t.m.backup(null);
    assert.strictEqual(b.ok, false);
    assert.ok(/déjà en cours/.test(b.message));
    t.m.busy = '';
  } finally { t.done(); }
});

test('backup : un jeu trop volumineux n\'est pas copié et on le dit', async () => {
  const t = setup();
  try {
    await t.m.updateManifest();
    const resolve = require('../src/core/saves/resolve');
    const big = path.join(t.dirs.home, '.local', 'share', 'TestGameOne', 'saves');
    for (let i = 0; i < resolve.MAX_FILES + 5; i++) fs.writeFileSync(path.join(big, 'f' + i + '.sav'), '');
    const a = await t.m.backup(['g1']);
    assert.strictEqual(a.created, 0);
    assert.strictEqual(a.errors.length, 1);
    assert.ok(/Trop de fichiers/.test(a.errors[0].message));
  } finally { t.done(); }
});

test('restore : remet la sauvegarde à sa place ; refuse si le jeu est ouvert ; annulation possible', async () => {
  const t = setup();
  try {
    await t.m.updateManifest();
    await t.m.backup(null);
    const f1 = path.join(t.dirs.home, '.local', 'share', 'TestGameOne', 'saves', 'slot1.sav');
    const f2 = path.join(t.dirs.home, '.local', 'share', 'TestGameOne', 'saves', 'slot2.sav');
    fs.writeFileSync(f1, 'corrompu par un plantage'); fs.rmSync(f2);
    t.state.running.add('g1');
    const no = await t.m.restore('g1');
    assert.strictEqual(no.ok, false);
    assert.ok(/Ferme d'abord/.test(no.message));
    assert.strictEqual(fs.readFileSync(f1, 'utf8'), 'corrompu par un plantage');
    t.state.running.clear();
    const ok = await t.m.restore('g1');
    assert.strictEqual(ok.ok, true, ok.message);
    assert.strictEqual(fs.readFileSync(f1, 'utf8'), 'un-un');
    assert.strictEqual(fs.readFileSync(f2, 'utf8'), 'un-deux');
    const back = await t.m.undoRestore('g1');
    assert.strictEqual(back.ok, true, back.message);
    assert.strictEqual(fs.readFileSync(f1, 'utf8'), 'corrompu par un plantage');
    assert.strictEqual(fs.existsSync(f2), false);
    assert.strictEqual((await t.m.restore('g4')).ok, false);
    assert.strictEqual((await t.m.restore('inexistant')).ok, false);
    // <base> : le dossier d'installation du jeu 2 est retrouvé
    fs.rmSync(path.join(t.dirs.lib, 'Two Dir', 'profile.sav'));
    assert.strictEqual((await t.m.restore('g2')).ok, true);
    assert.strictEqual(fs.readFileSync(path.join(t.dirs.lib, 'Two Dir', 'profile.sav'), 'utf8'), 'profil');
  } finally { t.done(); }
});

test('restore : retour arrière si la dernière version est abîmée', async () => {
  const t = setup();
  try {
    await t.m.updateManifest();
    await t.m.backup(['g1']);
    const f1 = path.join(t.dirs.home, '.local', 'share', 'TestGameOne', 'saves', 'slot1.sav');
    fs.writeFileSync(f1, 'deuxième état');
    await t.m.backup(['g1']);
    const v = await t.m.versions('g1');
    assert.strictEqual(v.versions.length, 2);
    const gdir = fs.readdirSync(t.dirs.vault).find(n => n.startsWith('Test Game One ['));
    fs.writeFileSync(path.join(t.dirs.vault, gdir, v.versions[0].id, 'files', 'xdgData', 'TestGameOne', 'saves', 'slot1.sav'), 'ABIME');
    const r = await t.m.restore('g1');
    assert.strictEqual(r.ok, true, r.message);
    assert.strictEqual(r.usedFallback, true);
    assert.ok(/abîmée/.test(r.message));
    assert.strictEqual(fs.readFileSync(f1, 'utf8'), 'un-un');
  } finally { t.done(); }
});

test('list : tout le coffre, avec le lien vers la bibliothèque', async () => {
  const t = setup();
  try {
    await t.m.updateManifest();
    await t.m.backup(null);
    const l = await t.m.list();
    assert.deepStrictEqual(l.games.map(g => g.title), ['Test Game One', 'Test Game Two']);
    assert.strictEqual(l.games[0].id, 'g1');
    assert.strictEqual(l.games[1].id, 'g2');
    assert.strictEqual(l.games[0].versions, 1);
    assert.ok(l.games[0].bytes > 0);
    // un jeu qui n'est plus dans la bibliothèque reste listé, sans lien
    t.games.splice(0, 1);
    const l2 = await t.m.list();
    assert.strictEqual(l2.games.find(g => g.title === 'Test Game One').id, 'g5', 'un jeu du même nom officiel (alias) reprend le lien');
    t.games.splice(t.games.findIndex(g => g.id === 'g5'), 1);
    assert.strictEqual((await t.m.list()).games.find(g => g.title === 'Test Game One').id, '');
  } finally { t.done(); }
});

test('export puis import sur un « nouveau PC » (autre dossier personnel), puis restauration', async () => {
  const a = setup();
  const b = setup();
  try {
    await a.m.updateManifest(); await a.m.backup(null);
    const usb = path.join(a.dirs.root, 'usb');
    const ex = await a.m.exportTo(usb);
    assert.strictEqual(ex.ok, true, ex.message);
    assert.ok(/2 jeux exportés/.test(ex.message), ex.message);
    assert.ok(fs.existsSync(path.join(usb, 'Sauvegarde jeux Omni')));
    // PC « neuf » : aucune sauvegarde de jeu, la base de règles est retéléchargée
    fs.rmSync(path.join(b.dirs.home, '.local'), { recursive: true, force: true });
    fs.rmSync(path.join(b.dirs.home, '.config'), { recursive: true, force: true });
    fs.rmSync(path.join(b.dirs.lib, 'Two Dir'), { recursive: true, force: true });
    await b.m.updateManifest();
    const bad = await b.m.importFrom(path.join(a.dirs.root, 'nexiste-pas'));
    assert.strictEqual(bad.ok, false);
    const im = await b.m.importFrom(usb);                       // le dossier qui contient « Sauvegarde jeux Omni »
    assert.strictEqual(im.ok, true, im.message);
    assert.strictEqual(im.added, 2);
    assert.strictEqual((await b.m.importFrom(path.join(usb, 'Sauvegarde jeux Omni'))).added, 0, 'réimporter ne duplique rien');
    const r1 = await b.m.restore('g1');
    assert.strictEqual(r1.ok, true, r1.message);
    assert.strictEqual(fs.readFileSync(path.join(b.dirs.home, '.local', 'share', 'TestGameOne', 'saves', 'slot2.sav'), 'utf8'), 'un-deux');
    const r2 = await b.m.restore('g2');
    assert.strictEqual(r2.ok, true, r2.message);
    assert.strictEqual(fs.readFileSync(path.join(b.dirs.lib, 'Two Dir', 'profile.sav'), 'utf8'), 'profil');
    assert.strictEqual((await a.m.exportTo('relatif/chemin')).ok, false);
  } finally { a.done(); b.done(); }
});

test('sauvegarde automatique : après la fin d\'une partie (et seulement si elle a vraiment démarré)', async () => {
  const t = setup();
  try {
    await t.m.updateManifest();
    t.m.onRunning([{ id: 'g1', state: 'starting' }]);
    t.m.onRunning([]);                                  // jamais passé à « running » (lancement raté) : rien
    await sleep(120);
    assert.strictEqual((await t.m.list()).games.length, 0);
    t.m.onRunning([{ id: 'g1', state: 'running' }]);
    await sleep(30);
    assert.strictEqual((await t.m.list()).games.length, 0, 'pas pendant la partie');
    t.m.onRunning([]);
    await sleep(250);
    const l = await t.m.list();
    assert.deepStrictEqual(l.games.map(g => g.title), ['Test Game One']);
    assert.ok(t.state.events.some(e => e && e.kind === 'auto' && e.id === 'g1'));
    const s = await t.m.versions('g1');
    assert.strictEqual(s.versions.length, 1);
  } finally { t.done(); }
});

test('sauvegarde automatique : désactivée, jeu rouvert entre-temps ou base absente → rien', async () => {
  const t = setup();
  try {
    t.m.onRunning([{ id: 'g1', state: 'running' }]); t.m.onRunning([]);
    await sleep(120);
    assert.strictEqual((await t.m.list()).games.length, 0, 'sans base de règles : rien');
    await t.m.updateManifest();
    t.state.settings.savesAuto = false;
    t.m.onRunning([{ id: 'g1', state: 'running' }]); t.m.onRunning([]);
    await sleep(120);
    assert.strictEqual((await t.m.list()).games.length, 0, 'réglage désactivé');
    t.state.settings.savesAuto = true;
    t.m.onRunning([{ id: 'g1', state: 'running' }]); t.m.onRunning([]);
    t.state.running.add('g1');                           // relancé avant la fin du délai
    await sleep(120);
    assert.strictEqual((await t.m.list()).games.length, 0, 'jeu rouvert');
  } finally { t.done(); }
});

test('maybeRefresh : seulement si la base date de plus d\'un mois', async () => {
  const t = setup();
  try {
    assert.strictEqual(await t.m.maybeRefresh(), null, 'jamais téléchargée : on ne télécharge pas sans accord');
    await t.m.updateManifest();
    const n = t.calls.length;
    assert.strictEqual(await t.m.maybeRefresh(), null);
    assert.strictEqual(t.calls.length, n);
    t.state.now += 40 * 86400000;
    const r = await t.m.maybeRefresh();
    assert.ok(r && r.ok);
    assert.strictEqual(t.calls.length, n + 1);
    t.state.settings.savesAuto = false;
    t.state.now += 40 * 86400000;
    assert.strictEqual(await t.m.maybeRefresh(), null);
  } finally { t.done(); }
});

test('système non pris en charge (macOS) : message clair, rien ne bouge', async () => {
  const t = setup();
  try {
    t.m.o.platform = 'darwin';
    assert.strictEqual((await t.m.status()).supported, false);
    assert.strictEqual((await t.m.updateManifest()).ok, false);
    assert.strictEqual((await t.m.scan()).ok, false);
    assert.strictEqual((await t.m.backup(null)).ok, false);
    assert.strictEqual(t.calls.length, 0);
  } finally { t.done(); }
});

test('restorePlan / restoreAll : après un import, tout remettre en place d\'un coup (jeux ouverts ignorés, retour arrière possible jeu par jeu)', async () => {
  const a = setup();
  const b = setup();
  try {
    await a.m.updateManifest(); await a.m.backup(null);
    const usb = path.join(a.dirs.root, 'usb');
    await a.m.exportTo(usb);
    fs.rmSync(path.join(b.dirs.home, '.local'), { recursive: true, force: true });
    fs.rmSync(path.join(b.dirs.home, '.config'), { recursive: true, force: true });
    fs.rmSync(path.join(b.dirs.lib, 'Two Dir'), { recursive: true, force: true });
    await b.m.updateManifest();
    assert.deepStrictEqual((await b.m.restorePlan()).items, [], 'rien dans le coffre avant l\'import');
    assert.strictEqual((await b.m.restoreAll(null)).ok, false);
    await b.m.importFrom(usb);

    // le plan : les jeux de la bibliothèque qui ont une sauvegarde lisible ; rien n'est écrit
    const plan = await b.m.restorePlan();
    assert.deepStrictEqual(plan.items.map(i => i.id), ['g1', 'g2']);
    assert.ok(plan.items.every(i => i.title && i.files > 0 && i.last));
    assert.strictEqual(plan.notInLibrary, 0);
    assert.ok(!fs.existsSync(path.join(b.dirs.home, '.local', 'share', 'TestGameOne')), 'le plan n\'écrit rien');

    // un jeu ouvert est ignoré, l'autre est restauré
    b.state.running.add('g2');
    const part = await b.m.restoreAll(null);
    assert.strictEqual(part.restored, 1);
    assert.strictEqual(part.skipped, 1);
    assert.ok(/1 jeu restauré, 1 ignoré/.test(part.message), part.message);
    assert.strictEqual(fs.readFileSync(path.join(b.dirs.home, '.local', 'share', 'TestGameOne', 'saves', 'slot2.sav'), 'utf8'), 'un-deux');
    assert.ok(!fs.existsSync(path.join(b.dirs.lib, 'Two Dir', 'profile.sav')), 'le jeu ouvert n\'est pas touché');

    // une sélection : seulement les jeux demandés ; une opération en cours refuse la suivante ; la progression est annoncée
    b.state.running.clear();
    b.state.events.length = 0;
    const sel = await b.m.restoreAll(['g2']);
    assert.strictEqual(sel.restored, 1);
    assert.strictEqual(fs.readFileSync(path.join(b.dirs.lib, 'Two Dir', 'profile.sav'), 'utf8'), 'profil');
    assert.ok(b.state.events.some(e => e && e.kind === 'restore' && e.finished), 'fin annoncée');
    assert.strictEqual((await b.m.restoreAll(['inconnu'])).ok, false);
    b.m.busy = 'backup';
    assert.strictEqual((await b.m.restoreAll(null)).ok, false);
    b.m.busy = '';

    // retour arrière jeu par jeu : un fichier modifié depuis est remis de côté puis récupéré
    fs.writeFileSync(path.join(b.dirs.lib, 'Two Dir', 'profile.sav'), 'modifié depuis');
    assert.strictEqual((await b.m.restoreAll(['g2'])).restored, 1);
    assert.strictEqual(fs.readFileSync(path.join(b.dirs.lib, 'Two Dir', 'profile.sav'), 'utf8'), 'profil');
    assert.strictEqual((await b.m.undoRestore('g2')).ok, true);
    assert.strictEqual(fs.readFileSync(path.join(b.dirs.lib, 'Two Dir', 'profile.sav'), 'utf8'), 'modifié depuis');
  } finally { a.done(); b.done(); }
});

test('restorePlan : un jeu du coffre absent de la bibliothèque est compté à part (on ne sait pas où le remettre)', async () => {
  const t = setup();
  try {
    await t.m.updateManifest(); await t.m.backup(null);
    t.games.splice(t.games.findIndex(g => g.id === 'g2'), 1);
    const plan = await t.m.restorePlan();
    assert.deepStrictEqual(plan.items.map(i => i.id), ['g1']);
    assert.strictEqual(plan.notInLibrary, 1);
    assert.ok(/Test Game Two/.test(plan.notInLibraryTitles[0]));
  } finally { t.done(); }
});
