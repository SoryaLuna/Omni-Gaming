'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('../src/core/saves/resolve');

// ---------- Système de fichiers imaginaire, avec des chemins Windows (insensible à la casse) ----------
function fakeFs(files) {
  const norm = p => path.win32.normalize(p).replace(/[\\/]+$/, '').toLowerCase();
  const nodes = new Map();
  const add = (p, node) => nodes.set(norm(p), node);
  for (const [p, size] of Object.entries(files)) {
    let cur = path.win32.dirname(p);
    while (cur && cur !== path.win32.dirname(cur)) { if (!nodes.has(norm(cur))) add(cur, { dir: true, name: path.win32.basename(cur) }); cur = path.win32.dirname(cur); }
    add(p, { size, mtimeMs: 1700000000000, name: path.win32.basename(p) });
  }
  const dirent = (name, n) => ({ name, isDirectory: () => !!n.dir, isFile: () => !n.dir && !n.link, isSymbolicLink: () => !!n.link });
  return {
    async readdir(p) {
      const key = norm(p); const n = nodes.get(key);
      if (!n || !n.dir) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
      const out = [];
      for (const [k, v] of nodes) if (path.win32.dirname(k) === key) out.push(dirent(v.name, v));
      return out;
    },
    async lstat(p) {
      const n = nodes.get(norm(p));
      if (!n) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
      return { size: n.size || 0, mtimeMs: n.mtimeMs || 0, isDirectory: () => !!n.dir, isFile: () => !n.dir && !n.link, isSymbolicLink: () => !!n.link };
    },
    link(p) { const n = nodes.get(norm(p)); n.link = true; }
  };
}

const winCtx = (extra) => R.makeContext(Object.assign({
  platform: 'win32', homedir: 'C:\\Users\\Marie', documentsDir: 'C:\\Users\\Marie\\Documents',
  env: { APPDATA: 'C:\\Users\\Marie\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\Marie\\AppData\\Local', USERNAME: 'Marie' },
  steamDir: 'C:\\Program Files (x86)\\Steam', steamUserIds: ['4242'], osUserName: 'Marie'
}, extra || {}));

const entry = (o) => Object.assign({ name: 'Jeu', alias: '', steam: [], gog: [], dirs: [], files: [] }, o);
const steamGame = { id: 'g1', title: 'Jeu', sources: [{ launcher: 'Steam', externalId: '777', installed: true, installPath: 'D:\\Steam\\steamapps\\common\\Jeu Dir' }] };

test('makeContext : dossiers Windows et Linux', () => {
  const w = winCtx();
  assert.strictEqual(w.os, 'windows');
  assert.strictEqual(w.winAppData, 'C:\\Users\\Marie\\AppData\\Roaming');
  assert.strictEqual(w.winLocalAppDataLow, 'C:\\Users\\Marie\\AppData\\LocalLow');
  assert.strictEqual(w.winDocuments, 'C:\\Users\\Marie\\Documents');
  const l = R.makeContext({ platform: 'linux', homedir: '/home/marie', env: {} });
  assert.strictEqual(l.xdgData, '/home/marie/.local/share');
  assert.strictEqual(l.xdgConfig, '/home/marie/.config');
});

test('locate (Windows) : AppData, dossier à jokers, <base>, Steam userdata', async () => {
  const fx = fakeFs({
    'C:\\Users\\Marie\\AppData\\Roaming\\MonJeu\\Saves\\slot1.sav': 100,
    'C:\\Users\\Marie\\AppData\\Roaming\\MonJeu\\Saves\\sub\\slot2.sav': 50,
    'C:\\Users\\Marie\\AppData\\Roaming\\MonJeu\\Cache\\tmp.bin': 999,
    'C:\\Users\\Marie\\Documents\\Mes Jeux\\Profil1\\p.dat': 10,
    'C:\\Users\\Marie\\Documents\\Mes Jeux\\Profil2\\p.dat': 20,
    'D:\\Steam\\steamapps\\common\\Jeu Dir\\Data\\save.bin': 7,
    'C:\\Program Files (x86)\\Steam\\userdata\\4242\\777\\remote\\cloud.sav': 5,
    'C:\\Program Files (x86)\\Steam\\userdata\\9999\\777\\remote\\autre.sav': 5
  });
  const e = entry({ steam: [777], files: [
    { p: '<winAppData>/MonJeu/Saves', t: 's' },
    { p: '<winDocuments>/Mes Jeux/*/p.dat', t: 's' },
    { p: '<base>/Data/save.bin', t: '' },
    { p: '<root>/userdata/<storeUserId>/<storeGameId>/remote', t: 's' },
    { p: '<winAppData>/MonJeu/Cache', t: 'c' }
  ] });
  const r = await R.locate(steamGame, e, winCtx(), { fs: fx });
  const rels = r.items.map(x => x.ph + ':' + x.rel).sort();
  assert.deepStrictEqual(rels, [
    'base:Data/save.bin',
    'root:userdata/4242/777/remote/cloud.sav',
    'winAppData:MonJeu/Saves/slot1.sav',
    'winAppData:MonJeu/Saves/sub/slot2.sav',
    'winDocuments:Mes Jeux/Profil1/p.dat',
    'winDocuments:Mes Jeux/Profil2/p.dat'
  ].sort());
  assert.strictEqual(r.bytes, 100 + 50 + 10 + 20 + 7 + 5);
  assert.ok(!r.items.some(x => /Cache/.test(x.rel)), 'les réglages seuls (config) ne sont pas copiés');
  assert.ok(!r.items.some(x => /9999/.test(x.rel)), 'un autre compte Steam n\'est pas pris');
});

test('locate : <storeUserId> sans compte connu devient un joker', async () => {
  const fx = fakeFs({ 'C:\\Program Files (x86)\\Steam\\userdata\\1\\777\\remote\\a.sav': 1, 'C:\\Program Files (x86)\\Steam\\userdata\\2\\777\\remote\\b.sav': 1 });
  const e = entry({ files: [{ p: '<root>/userdata/<storeUserId>/<storeGameId>/remote', t: 's' }], steam: [777] });
  const r = await R.locate(steamGame, e, winCtx({ steamUserIds: [] }), { fs: fx });
  assert.strictEqual(r.items.length, 2);
});

test('locate : conditions « store » et « os » respectées', async () => {
  const fx = fakeFs({ 'C:\\Users\\Marie\\AppData\\Roaming\\A\\s.sav': 1, 'C:\\Users\\Marie\\AppData\\Roaming\\B\\s.sav': 1, 'C:\\Users\\Marie\\AppData\\Roaming\\C\\s.sav': 1 });
  const e = entry({ files: [
    { p: '<winAppData>/A', t: 's', w: [{ os: 'windows', store: 'steam' }] },
    { p: '<winAppData>/B', t: 's', w: [{ os: 'windows', store: 'epic' }] },
    { p: '<winAppData>/C', t: 's', w: [{ os: 'linux' }] }
  ] });
  const r = await R.locate(steamGame, e, winCtx(), { fs: fx });
  assert.deepStrictEqual(r.items.map(x => x.rel), ['A/s.sav']);
  const epic = { id: 'g2', title: 'Jeu', sources: [{ launcher: 'Epic', externalId: 'x' }] };
  const r2 = await R.locate(epic, e, winCtx(), { fs: fx });
  assert.deepStrictEqual(r2.items.map(x => x.rel), ['B/s.sav']);
});

test('locate : <game> prend le dossier d\'installation, puis installDir, puis le nom du jeu', async () => {
  const fx = fakeFs({ 'C:\\Users\\Marie\\Documents\\Jeu Dir\\a.sav': 1, 'C:\\Users\\Marie\\Documents\\Nom Officiel\\b.sav': 1 });
  const e = entry({ name: 'Nom Officiel', dirs: ['Autre Dir'], files: [{ p: '<winDocuments>/<game>', t: 's' }] });
  const r = await R.locate(steamGame, e, winCtx(), { fs: fx });
  assert.deepStrictEqual(r.items.map(x => x.rel).sort(), ['Jeu Dir/a.sav', 'Nom Officiel/b.sav']);
});

test('locate : modèles trop larges, chemins dangereux, liens symboliques et emplacements sensibles refusés', async () => {
  const fx = fakeFs({
    'C:\\Users\\Marie\\Documents\\perso\\secret.txt': 1,
    'C:\\Users\\Marie\\.ssh\\id_rsa': 1,
    'C:\\Users\\Marie\\AppData\\Roaming\\X\\ok.sav': 1,
    'C:\\Users\\Marie\\AppData\\Roaming\\X\\mot.kdbx': 1,
    'C:\\Users\\Marie\\AppData\\Roaming\\X\\lien': 1
  });
  fx.link('C:\\Users\\Marie\\AppData\\Roaming\\X\\lien');
  const e = entry({ files: [
    { p: '<winDocuments>/*', t: 's' },
    { p: '<home>/.ssh', t: 's' },
    { p: '<home>/*', t: 's' },
    { p: '<winAppData>/../Documents/perso', t: 's' },
    { p: '<winAppData>/X', t: 's' }
  ] });
  const r = await R.locate(steamGame, e, winCtx(), { fs: fx });
  assert.deepStrictEqual(r.items.map(x => x.rel), ['X/ok.sav']);
});

test('locate : plafonds de taille et de nombre de fichiers', async () => {
  const many = {};
  for (let i = 0; i < R.MAX_FILES + 20; i++) many['C:\\Users\\Marie\\AppData\\Roaming\\Gros\\f' + i + '.sav'] = 1;
  const r = await R.locate(steamGame, entry({ files: [{ p: '<winAppData>/Gros', t: 's' }] }), winCtx(), { fs: fakeFs(many) });
  assert.strictEqual(r.items.length, R.MAX_FILES);
  assert.strictEqual(r.truncated, true);
  const big = await R.locate(steamGame, entry({ files: [{ p: '<winAppData>/Enorme', t: 's' }] }), winCtx(), { fs: fakeFs({ 'C:\\Users\\Marie\\AppData\\Roaming\\Enorme\\a.bin': R.MAX_BYTES + 1 }) });
  assert.strictEqual(big.items.length, 0);
  assert.strictEqual(big.truncated, true);
});

test('locate : nom d\'utilisateur différent sur un autre PC, mêmes fichiers retrouvés', async () => {
  const fx = fakeFs({ 'C:\\Users\\Paul\\AppData\\Roaming\\MonJeu\\Saves\\a.sav': 3 });
  const ctx = winCtx({ homedir: 'C:\\Users\\Paul', documentsDir: 'C:\\Users\\Paul\\Documents', env: { APPDATA: 'C:\\Users\\Paul\\AppData\\Roaming' }, osUserName: 'Paul' });
  const r = await R.locate(steamGame, entry({ files: [{ p: '<winAppData>/MonJeu/Saves', t: 's' }] }), ctx, { fs: fx });
  assert.strictEqual(r.items[0].abs, 'C:\\Users\\Paul\\AppData\\Roaming\\MonJeu\\Saves\\a.sav');
  assert.strictEqual(r.items[0].ph, 'winAppData');
  assert.strictEqual(r.items[0].rel, 'MonJeu/Saves/a.sav');
});

test('targetFor : replace un fichier à son emplacement d\'origine, refuse tout ce qui sort du dossier', () => {
  const ctx = winCtx();
  const e = entry();
  assert.strictEqual(R.targetFor('winAppData', 'MonJeu/Saves/a.sav', steamGame, e, ctx), 'C:\\Users\\Marie\\AppData\\Roaming\\MonJeu\\Saves\\a.sav');
  assert.strictEqual(R.targetFor('base', 'Data/save.bin', steamGame, e, ctx), 'D:\\Steam\\steamapps\\common\\Jeu Dir\\Data\\save.bin');
  assert.strictEqual(R.targetFor('root', 'userdata/4242/777/remote/c.sav', steamGame, e, ctx), 'D:\\Steam\\userdata\\4242\\777\\remote\\c.sav');
  for (const bad of ['../x.sav', 'a/../../x', '/etc/passwd', 'C:\\x', 'a//b', '', 'a/b?c', '.ssh/id_rsa']) {
    assert.strictEqual(R.targetFor('winAppData', bad, steamGame, e, ctx), null, 'refusé : ' + bad);
  }
  assert.strictEqual(R.targetFor('inconnu', 'a.sav', steamGame, e, ctx), null);
  assert.strictEqual(R.targetFor('base', 'a.sav', { id: 'x', title: 'Sans dossier', sources: [] }, e, ctx), null, 'pas de dossier d\'installation connu');
  assert.strictEqual(R.targetFor('../x', 'a.sav', steamGame, e, ctx), null);
});

test('locate (vrai disque, Linux) : <home>, <xdgData>, jokers', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-res-'));
  try {
    const home = path.join(tmp, 'home');
    fs.mkdirSync(path.join(home, '.local', 'share', 'Jeu', 'saves'), { recursive: true });
    fs.writeFileSync(path.join(home, '.local', 'share', 'Jeu', 'saves', 'a.sav'), 'abc');
    fs.mkdirSync(path.join(home, '.config', 'Jeu', 'p1'), { recursive: true });
    fs.writeFileSync(path.join(home, '.config', 'Jeu', 'p1', 'x.cfg'), 'x');
    const ctx = R.makeContext({ platform: 'linux', homedir: home, env: {} });
    const e = entry({ files: [{ p: '<xdgData>/Jeu/saves', t: 's' }, { p: '<xdgConfig>/Jeu/*/x.cfg', t: 's' }, { p: '<home>/.nexiste/pas', t: 's' }] });
    const r = await R.locate({ id: 'l', title: 'Jeu', sources: [] }, e, ctx);
    assert.deepStrictEqual(r.items.map(x => x.ph + ':' + x.rel).sort(), ['xdgConfig:Jeu/p1/x.cfg', 'xdgData:Jeu/saves/a.sav']);
    assert.strictEqual(r.bytes, 4);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
