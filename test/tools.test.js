'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { ToolManager, parseVersion, compare } = require('../src/core/tools');

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-tools-'));

// Faux GitHub : des versions publiées, avec leurs fichiers.
function fakeGithub(releases, repo) {
  const calls = [];
  const byTag = { get: tag => releases.find(r => r.tag === tag) };
  const latest = () => releases[releases.length - 1];
  const asset = (r, name) => {
    const bytes = Buffer.from(r.bytes || ('binaire-' + r.tag));
    return {
      name, size: bytes.length, digest: r.digest === null ? null : 'sha256:' + (r.badDigest || sha(bytes)),
      browser_download_url: r.url || ('https://github.com/' + repo + '/releases/download/' + r.tag + '/' + name), bytes
    };
  };
  const names = ['legendary_windows_x64.exe', 'legendary_linux_x64'];
  const impl = async (url) => {
    calls.push(url);
    let m = /api\.github\.com\/repos\/([^/]+\/[^/]+)\/releases\/(latest|tags\/(.+))$/.exec(url);
    if (m) {
      if (impl.down) throw new Error('réseau coupé');
      if (impl.status) return { ok: false, status: impl.status };
      const r = m[2] === 'latest' ? latest() : byTag.get(decodeURIComponent(m[3]));
      if (!r) return { ok: false, status: 404 };
      return { ok: true, status: 200, json: async () => ({ tag_name: r.tag, prerelease: !!r.prerelease, draft: false, assets: names.map(n => { const a = asset(r, n); return { name: a.name, size: a.size, digest: a.digest, browser_download_url: a.browser_download_url }; }) }) };
    }
    m = /releases\/download\/([^/]+)\/(.+)$/.exec(url);
    if (m) {
      const r = byTag.get(m[1]);
      const a = asset(r, m[2]);
      let bytes = a.bytes;
      if (r.truncated) bytes = bytes.subarray(0, 3);
      return { ok: true, status: 200, headers: { get: () => String(bytes.length) }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    }
    return { ok: false, status: 404 };
  };
  impl.calls = calls;
  return impl;
}

const REPO = 'legendary-gl/legendary';
const only = (extra) => Object.assign({
  legendary: { label: 'Legendary', usedFor: 'Epic Games', repo: REPO, validated: { version: '0.21.1', tag: '0.21.1' },
    assets: { 'linux-x64': 'legendary_linux_x64', 'win32-x64': 'legendary_windows_x64.exe' } }
}, extra);

function make(releases, opts) {
  const gh = fakeGithub(releases, REPO);
  const execs = [];
  const mgr = new ToolManager(Object.assign({
    dir: tmp(), fetchImpl: gh, platform: 'linux', arch: 'x64', tools: only(),
    exec: async (file, args) => { execs.push([file, args]); return { code: 0, stdout: 'legendary version "x"', stderr: '' }; }
  }, opts || {}));
  mgr.gh = gh; mgr.execs = execs;
  return mgr;
}

test('versions : seules les versions stables sont reconnues', () => {
  assert.deepStrictEqual(parseVersion('v1.2.0'), [1, 2, 0]);
  assert.deepStrictEqual(parseVersion('0.21.1'), [0, 21, 1]);
  assert.strictEqual(parseVersion('0.21.1-rc1'), null);
  assert.strictEqual(parseVersion('nightly'), null);
  assert.strictEqual(compare([0, 21, 1], [0, 21, 9]), -1);
  assert.strictEqual(compare([0, 22, 0], [0, 21, 9]), 1);
});

test('première installation : la version validée est téléchargée, vérifiée, testée', async () => {
  const m = make([{ tag: '0.21.1' }]);
  await m.init();
  assert.strictEqual(m.status()[0].state, 'absent');
  assert.strictEqual(m.status()[0].installable, true);
  const r = await m.install('legendary');
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.status.installed, '0.21.1');
  assert.strictEqual(r.status.state, 'ok');
  const p = await m.resolve('legendary');
  assert.ok(p.ok && fs.existsSync(p.path) && !p.fallback);
  assert.strictEqual(fs.readFileSync(p.path, 'utf8'), 'binaire-0.21.1');
  assert.deepStrictEqual(m.execs[0][1], ['--version']);
  assert.ok(fs.statSync(p.path).mode & 0o100, 'exécutable sur Linux');
});

test('première installation : la version la plus récente, même d\'une nouvelle série', async () => {
  const m = make([{ tag: '0.21.1' }, { tag: '0.22.0' }]);
  await m.init();
  await m.check('legendary');
  assert.strictEqual(m.status()[0].target, '0.22.0');
  const r = await m.install('legendary');
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.status.installed, '0.22.0');
  assert.strictEqual(r.status.state, 'ok');
});

test('première installation : si la toute dernière ne démarre pas, celle qui a servi à écrire Omni est installée', async () => {
  const m = make([{ tag: '0.21.1' }, { tag: '0.22.0' }], {
    exec: async (file) => (file.includes('0.22.0') ? { code: 1, stdout: '', stderr: 'boum' } : { code: 0, stdout: 'ok', stderr: '' })
  });
  await m.init();
  await m.check('legendary');
  const r = await m.install('legendary');
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.status.installed, '0.21.1');
  assert.ok(!fs.existsSync(path.join(m.dir, 'legendary', '0.22.0')));
});

test('petite correction (même série) : installée, l\'ancienne version est gardée', async () => {
  const rels = [{ tag: '0.21.1' }];
  const m = make(rels);
  await m.init();
  await m.install('legendary');
  rels.push({ tag: '0.21.2' });
  await m.check('legendary');
  assert.strictEqual(m.status()[0].state, 'update');
  const r = await m.install('legendary');
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.status.installed, '0.21.2');
  assert.strictEqual(r.status.previous, '0.21.1');
  assert.ok(fs.existsSync(path.join(m.dir, 'legendary', '0.21.1', 'legendary_linux_x64')));
  // retour en arrière
  const back = await m.rollback('legendary');
  assert.ok(back.ok, back.message);
  assert.strictEqual(back.status.installed, '0.21.1');
  assert.strictEqual(back.status.previous, null);
  assert.ok(!fs.existsSync(path.join(m.dir, 'legendary', '0.21.2')), 'la version retirée est supprimée');
  // et elle n'est pas réinstallée aussitôt
  assert.strictEqual(m.status()[0].target, null);
});

test('nouvelle série : installée aussi, l\'ancienne reste pour revenir en arrière', async () => {
  const rels = [{ tag: '0.21.1' }];
  const m = make(rels);
  await m.init();
  await m.install('legendary');
  rels.push({ tag: '0.22.0' });
  await m.check('legendary');
  assert.strictEqual(m.status()[0].state, 'update');
  const r = await m.install('legendary');
  assert.ok(r.ok, r.message);
  assert.strictEqual(r.status.installed, '0.22.0');
  assert.strictEqual(r.status.previous, '0.21.1');
  const back = await m.rollback('legendary');
  assert.strictEqual(back.status.installed, '0.21.1');
  assert.strictEqual(back.status.held, '0.22.0', 'la version retirée est signalée, pas reproposée');
  assert.strictEqual(back.status.state, 'ok');
});

test('2.0.3 : « Chercher les mises à jour et installer » installe la dernière version, sauf si les mises à jour sont bloquées', async () => {
  const rels = [{ tag: '0.21.1' }];
  const m = make(rels);
  await m.init();
  assert.strictEqual((await m.updateAll()).length, 1, 'l\'outil manquant est installé');
  assert.deepStrictEqual(await m.updateAll(), []);
  rels.push({ tag: '0.22.0' });
  await m.setLock('legendary', true);
  assert.deepStrictEqual(await m.updateAll(), []);
  assert.strictEqual(m.status()[0].installed, '0.21.1');
  await m.setLock('legendary', false);
  assert.match((await m.updateAll()).join(' '), /0\.22\.0/);
  assert.strictEqual(m.status()[0].installed, '0.22.0');
});

test('empreinte incorrecte, fichier incomplet, empreinte absente, adresse inattendue : tout est refusé', async () => {
  for (const [bad, expect] of [
    [{ badDigest: '0'.repeat(64) }, /empreinte/],
    [{ truncated: true }, /incomplet/],
    [{ digest: null }, /empreinte de vérification/],
    [{ url: 'https://exemple.test/legendary_linux_x64' }, /Adresse de téléchargement/]
  ]) {
    const m = make([Object.assign({ tag: '0.21.1' }, bad)]);
    await m.init();
    const r = await m.install('legendary');
    assert.strictEqual(r.ok, false);
    assert.ok(expect.test(r.message), r.message);
    assert.strictEqual(m.status()[0].installed, null);
    assert.ok(!fs.existsSync(path.join(m.dir, 'legendary', '0.21.1')), 'rien ne reste sur le disque');
  }
});

test('test de démarrage raté : l\'ancienne version reste en place et la nouvelle n\'est pas retentée', async () => {
  const rels = [{ tag: '0.21.1' }];
  let failFor = null;
  const m = make(rels, {
    exec: async (file) => (failFor && file.includes(failFor) ? { code: 1, stdout: '', stderr: 'boum' } : { code: 0, stdout: 'ok', stderr: '' })
  });
  await m.init();
  await m.install('legendary');
  rels.push({ tag: '0.21.2' });
  failFor = '0.21.2';
  await m.check('legendary');
  const r = await m.install('legendary');
  assert.strictEqual(r.ok, false);
  assert.ok(/ne démarre pas/.test(r.message) && /0\.21\.1/.test(r.message), r.message);
  assert.strictEqual(m.status()[0].installed, '0.21.1');
  assert.ok(!fs.existsSync(path.join(m.dir, 'legendary', '0.21.2')));
  assert.strictEqual(m.status()[0].target, null, 'pas de nouvelle tentative en boucle');
  rels.push({ tag: '0.21.3' });
  failFor = null;
  await m.check('legendary');
  assert.strictEqual(m.status()[0].target, '0.21.3', 'une version suivante est de nouveau proposée');
});

test('--version refusé mais --help accepté : le test de démarrage passe', async () => {
  const m = make([{ tag: '0.21.1' }], {
    exec: async (f, args) => (args[0] === '--version' ? { code: 2, stdout: '', stderr: 'unrecognized' } : { code: 0, stdout: 'usage: …', stderr: '' })
  });
  await m.init();
  assert.ok((await m.install('legendary')).ok);
});

test('réseau coupé, limite GitHub, version étrange : message clair, rien de cassé', async () => {
  const m = make([{ tag: '0.21.1' }]);
  await m.init();
  m.gh.down = true;
  let s = await m.check('legendary');
  assert.ok(/Pas de connexion/.test(s.lastError));
  m.gh.down = false;
  m.gh.status = 403;
  s = await m.check('legendary');
  assert.ok(/limite/.test(s.lastError));
  m.gh.status = 0;
  const odd = make([{ tag: '0.21.1', prerelease: true }]);
  await odd.init();
  s = await odd.check('legendary');
  assert.ok(/inattendue/.test(s.lastError));
});

test('mises à jour automatiques : une fois par jour, seulement si l\'outil est installé et l\'option active', async () => {
  const rels = [{ tag: '0.21.1' }];
  let now = Date.parse('2026-12-01T10:00:00Z');
  let auto = true;
  const m = make(rels, { now: () => now, getAuto: () => auto });
  await m.init();
  assert.deepStrictEqual(await m.autoUpdate(), [], 'rien n\'est installé : rien ne se télécharge tout seul');
  assert.strictEqual(m.gh.calls.length, 0);
  await m.install('legendary');
  const callsAfterInstall = m.gh.calls.length;
  rels.push({ tag: '0.21.2' });
  now += 3600 * 1000;
  assert.deepStrictEqual(await m.autoUpdate(), [], 'moins de 24 h depuis la dernière vérification');
  now += 25 * 3600 * 1000;
  auto = false;
  assert.deepStrictEqual(await m.autoUpdate(), [], 'option désactivée');
  auto = true;
  const done = await m.autoUpdate();
  assert.strictEqual(done.length, 1);
  assert.ok(done[0].ok);
  assert.strictEqual(m.status()[0].installed, '0.21.2');
  assert.ok(m.gh.calls.length > callsAfterInstall);
});

test('état conservé entre deux démarrages, et repli sur la version précédente si l\'actuelle est abîmée', async () => {
  const rels = [{ tag: '0.21.1' }];
  const m = make(rels);
  await m.init();
  await m.install('legendary');
  rels.push({ tag: '0.21.2' });
  await m.check('legendary');
  await m.install('legendary');
  const again = new ToolManager({ dir: m.dir, fetchImpl: m.gh, platform: 'linux', arch: 'x64', tools: only(), exec: m.exec });
  await again.init();
  assert.strictEqual(again.status()[0].installed, '0.21.2');
  fs.writeFileSync(path.join(m.dir, 'legendary', '0.21.2', 'legendary_linux_x64'), 'abîmé');
  const p = await again.resolve('legendary');
  assert.ok(p.ok && p.fallback && p.version === '0.21.1', 'repli sur la version précédente');
  fs.rmSync(path.join(m.dir, 'legendary', '0.21.1'), { recursive: true });
  assert.strictEqual((await again.resolve('legendary')).ok, false);
});

test('système non pris en charge : aucun téléchargement', async () => {
  const m = make([{ tag: '0.21.1' }], { platform: 'freebsd' });
  await m.init();
  assert.strictEqual(m.status()[0].state, 'unsupported');
  const r = await m.install('legendary');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(m.gh.calls.length, 0);
});

test('les vrais noms de fichiers publiés sont dans la liste (Windows et Linux)', () => {
  const { TOOLS } = require('../src/core/tools');
  assert.strictEqual(TOOLS.legendary.assets['win32-x64'], 'legendary_windows_x64.exe');
  assert.strictEqual(TOOLS.legendary.assets['linux-x64'], 'legendary_linux_x64');
  assert.strictEqual(TOOLS.nile.assets['win32-x64'], 'nile_windows_x86_64.exe');
  assert.strictEqual(TOOLS.nile.assets['linux-x64'], 'nile_linux_x86_64');
  assert.strictEqual(TOOLS.gogdl.assets['win32-x64'], 'gogdl_windows_x86_64.exe');
  assert.strictEqual(TOOLS.gogdl.assets['linux-x64'], 'gogdl_linux_x86_64');
  for (const t of Object.values(TOOLS)) assert.ok(parseVersion(t.validated.version) && parseVersion(t.validated.tag));
});

test('installation par défaut : les outils manquants s\'installent d\'eux-mêmes, une tentative par jour', async () => {
  const rels = [{ tag: '0.21.1' }];
  let now = Date.parse('2026-12-01T10:00:00Z');
  let ensure = true;
  const m = make(rels, { now: () => now, getEnsure: () => ensure });
  await m.init();
  m.gh.down = true;                       // pas d'Internet au premier essai
  let done = await m.ensureInstalled();
  assert.strictEqual(done.length, 1);
  assert.strictEqual(done[0].ok, false);
  assert.strictEqual(m.status()[0].state, 'absent');
  done = await m.ensureInstalled();
  assert.deepStrictEqual(done, [], 'un seul essai par jour');
  m.gh.down = false;
  now += 25 * 3600 * 1000;
  ensure = false;
  assert.deepStrictEqual(await m.ensureInstalled(), [], 'option désactivée : rien ne se télécharge');
  ensure = true;
  done = await m.ensureInstalled();
  assert.strictEqual(done.length, 1);
  assert.strictEqual(done[0].ok, true, JSON.stringify(done));
  assert.strictEqual(m.status()[0].installed, '0.21.1');
  assert.deepStrictEqual(await m.ensureInstalled(), [], 'déjà installé : rien à faire');
  // Système sans version du programme : ignoré
  const win = make(rels, { platform: 'darwin' });
  await win.init();
  assert.deepStrictEqual(await win.ensureInstalled(), []);
});

test('1.1.1 : quand GitHub limite les demandes, Omni attend (au plus 1 h), ne réessaie pas à chaque outil et n\'écrit qu\'une ligne dans le journal', async () => {
  let now = Date.parse('2026-12-01T10:00:00Z');
  const lines = [];
  const m = make([{ tag: '0.21.1' }], { now: () => now, log: l => lines.push(l) });
  await m.init();
  m.gh.status = 403;
  let s = await m.check('legendary');
  assert.ok(/limite/.test(s.lastError));
  const calls = m.gh.calls ? m.gh.calls.length : null;
  s = await m.check('legendary');
  s = await m.check('legendary');
  assert.ok(/limite/.test(s.lastError));
  if (calls !== null) assert.strictEqual(m.gh.calls.length, calls, 'pas de nouvelle demande pendant la pause');
  assert.strictEqual(lines.filter(l => /vérification de/.test(l)).length, 1, 'une seule ligne dans le journal');
  now += 61 * 60 * 1000;
  m.gh.status = 0;
  s = await m.check('legendary');
  assert.strictEqual(s.lastError, null, 'après la pause, la vérification reprend');
});

// 1.1.5 : sous Windows l'antivirus tient parfois le fichier tout juste téléchargé (« EPERM » au renommage).
const eperm = () => Promise.reject(Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' }));

test('fichier tenu quelques secondes : on réessaie et l\'installation réussit', async () => {
  let tries = 0;
  const m = make([{ tag: '0.21.1' }], { sleep: async () => {}, rename: async (a, b) => { if (++tries < 4) return eperm(); return fs.promises.rename(a, b); } });
  await m.init();
  const r = await m.install('legendary');
  assert.ok(r.ok, r.message);
  assert.strictEqual(tries, 4);
  assert.ok((await m.resolve('legendary')).ok);
});

test('renommage toujours refusé : le contenu est copié et revérifié', async () => {
  const m = make([{ tag: '0.21.1' }], { sleep: async () => {}, rename: eperm });
  await m.init();
  const r = await m.install('legendary');
  assert.ok(r.ok, r.message);
  const p = await m.resolve('legendary');
  assert.strictEqual(fs.readFileSync(p.path, 'utf8'), 'binaire-0.21.1');
  assert.strictEqual(fs.existsSync(p.path + '.part'), false);
});

test('le même fichier déjà présent (programme de fond ouvert) est gardé sans retélécharger', async () => {
  const m = make([{ tag: '0.21.1' }], { rename: eperm, sleep: async () => {} });
  await m.init();
  fs.mkdirSync(path.join(m.dir, 'legendary', '0.21.1'), { recursive: true });
  fs.writeFileSync(path.join(m.dir, 'legendary', '0.21.1', 'legendary_linux_x64'), 'binaire-0.21.1');
  const r = await m.install('legendary');
  assert.ok(r.ok, r.message);
  assert.strictEqual(m.gh.calls.filter(u => /releases\/download\//.test(u)).length, 0);
});
