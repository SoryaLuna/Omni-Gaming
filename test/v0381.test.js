'use strict';
// 0.38.1 : Legendary et gogdl sont des scripts Python sur Linux. Sans « python3 » (GLF-OS, NixOS), le système répond « introuvable » (code 127) :
// Omni Gaming cherche un Python (système, sinon téléchargé et vérifié) et lance les outils avec lui.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { PythonRuntime, extractTar, pickArchive, skipPythonPath, parsePyVersion, candidatePaths } = require('../src/core/pyruntime');
const { ToolManager } = require('../src/core/tools');
const steam = require('../src/core/steam');
const { Service } = require('../src/core/service');

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-py-'));
const haveTar = (() => { try { execFileSync('tar', ['--version'], { stdio: 'ignore' }); return true; } catch (e) { return false; } })();

// ---------- petites archives tar faites à la main (pour les cas piégés) ----------
function tarHeader(name, size, type, link, mode) {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, 'utf8');
  h.write(((mode == null ? 0o644 : mode).toString(8)).padStart(7, '0') + '\0', 100);
  h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write(size.toString(8).padStart(11, '0') + '\0', 124);
  h.write('00000000000\0', 136);
  h.write('        ', 148);
  h.write(type || '0', 156);
  if (link) h.write(link, 157, 100, 'utf8');
  h.write('ustar\0', 257); h.write('00', 263);
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}
function tarOf(entries) {
  const parts = [];
  for (const e of entries) {
    const data = Buffer.from(e.data || '');
    parts.push(tarHeader(e.name, data.length, e.type, e.link, e.mode));
    if (data.length) { parts.push(data); parts.push(Buffer.alloc((512 - (data.length % 512)) % 512)); }
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

// ---------- choix de l'archive dans la liste d'empreintes ----------
test('0.38.1 : Python autonome : on choisit la série 3.13 la plus récente, pour la bonne machine, avec la bonne version de publication', () => {
  const h = c => c.repeat(64);
  const sums = [
    h('a') + '  cpython-3.13.7+20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz',
    h('b') + '  cpython-3.13.9+20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz',
    h('c') + '  cpython-3.13.10+20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz',
    h('d') + '  cpython-3.13.12+20261124-x86_64_v3-unknown-linux-gnu-install_only_stripped.tar.gz',
    h('e') + '  cpython-3.13.12+20261124-x86_64-unknown-linux-musl-install_only_stripped.tar.gz',
    h('f') + '  cpython-3.13.12+20261124-x86_64-unknown-linux-gnu-install_only.tar.gz',
    h('0') + '  cpython-3.13.12+20261001-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz',
    h('1') + '  cpython-3.14.1+20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz',
    h('2') + '  cpython-3.9.9+20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz',
    h('3') + '  cpython-3.13.9+20261124-aarch64-unknown-linux-gnu-install_only_stripped.tar.gz'
  ].join('\n');
  const x = pickArchive(sums, 'x86_64-unknown-linux-gnu', '20261124');
  assert.strictEqual(x.version, '3.13.10');
  assert.strictEqual(x.sha256, h('c'));
  const a = pickArchive(sums, 'aarch64-unknown-linux-gnu', '20261124');
  assert.strictEqual(a.version, '3.13.9');
  // 3.13 absent : la série suivante dans l'ordre de préférence
  const only312 = h('4') + '  cpython-3.12.8+20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz\n' + h('5') + '  cpython-3.14.2+20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz';
  assert.strictEqual(pickArchive(only312, 'x86_64-unknown-linux-gnu', '20261124').version, '3.12.8');
  assert.strictEqual(pickArchive('', 'x86_64-unknown-linux-gnu', '20261124'), null);
  assert.strictEqual(pickArchive('pas une ligne valide', 'x86_64-unknown-linux-gnu', '20261124'), null);
});

test('0.38.1 : versions de Python lues ; chemins écartés (tests, pip…) ; recherche : PATH d\'abord, puis emplacements Nix et système', () => {
  assert.deepStrictEqual(parsePyVersion('3.13.9\n'), [3, 13, 9]);
  assert.deepStrictEqual(parsePyVersion('Python 3.10.0'), [3, 10, 0]);
  assert.strictEqual(parsePyVersion('rien'), null);
  assert.strictEqual(skipPythonPath('python/lib/python3.13/test/support/x.py'), true);
  assert.strictEqual(skipPythonPath('python/lib/python3.13/site-packages/pip/x.py'), true);
  assert.strictEqual(skipPythonPath('python/lib/python3.13/config-3.13-x86_64-linux-gnu/libpython3.13.a'), true);
  assert.strictEqual(skipPythonPath('python/include/python3.13/Python.h'), true);
  assert.strictEqual(skipPythonPath('python/bin/python3.13'), false);
  assert.strictEqual(skipPythonPath('python/lib/python3.13/lib-dynload/_ssl.cpython-313-x86_64-linux-gnu.so'), false);
  assert.strictEqual(skipPythonPath('python/lib/python3.13/ssl.py'), false);
  assert.strictEqual(skipPythonPath('python/lib/libpython3.13.so.1.0'), false);
  const list = candidatePaths({ env: { PATH: '/mon/bin:relatif:/usr/bin', USER: 'sorya' }, home: '/home/sorya' });
  assert.strictEqual(list[0], '/mon/bin/python3');
  assert.ok(!list.some(p => p.startsWith('relatif')), 'un dossier du PATH qui n\'est pas absolu est ignoré');
  for (const must of ['/usr/bin/python3', '/run/current-system/sw/bin/python3', '/home/sorya/.nix-profile/bin/python3', '/etc/profiles/per-user/sorya/bin/python3', '/nix/var/nix/profiles/default/bin/python3']) assert.ok(list.includes(must), must);
  assert.strictEqual(new Set(list).size, list.length, 'pas de doublon');
});

// ---------- extraction ----------
test('0.38.1 : extraction tar : vraies archives (GNU et pax) : noms longs, liens, droits d\'exécution, fichiers écartés', { skip: !haveTar }, async () => {
  const src = tmp();
  const long = ['d'.repeat(60), 'e'.repeat(60), 'f'.repeat(60)].join('/');
  fs.mkdirSync(path.join(src, 'python', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(src, 'python', long), { recursive: true });
  fs.mkdirSync(path.join(src, 'python', 'lib', 'python3.13', 'test'), { recursive: true });
  fs.mkdirSync(path.join(src, 'python', 'lib', 'python3.13', 'lib-dynload'), { recursive: true });
  fs.writeFileSync(path.join(src, 'python', long, 'un-fichier-au-nom-tres-long-pour-depasser-les-cent-caracteres-du-format-tar-classique.txt'), 'long');
  fs.writeFileSync(path.join(src, 'python', 'bin', 'python3.13'), '#!/bin/sh\necho 3.13.9\n', { mode: 0o755 });
  fs.symlinkSync('python3.13', path.join(src, 'python', 'bin', 'python3'));
  fs.writeFileSync(path.join(src, 'python', 'lib', 'python3.13', 'test', 'ecarte.py'), 'x');
  fs.writeFileSync(path.join(src, 'python', 'lib', 'python3.13', 'lib-dynload', '_ssl.so'), 'so');
  fs.linkSync(path.join(src, 'python', 'lib', 'python3.13', 'lib-dynload', '_ssl.so'), path.join(src, 'python', 'lib', 'python3.13', 'lib-dynload', '_ssl_copie.so'));
  for (const format of ['gnu', 'pax']) {
    const tarFile = path.join(tmp(), 'a.tar');
    execFileSync('tar', ['--format=' + format, '-cf', tarFile, '-C', src, 'python']);
    const out = path.join(tmp(), 'sortie');
    const r = await extractTar(fs.readFileSync(tarFile), out, { skip: skipPythonPath });
    assert.ok(r.entries > 5, format);
    assert.strictEqual(fs.readFileSync(path.join(out, 'python', long, 'un-fichier-au-nom-tres-long-pour-depasser-les-cent-caracteres-du-format-tar-classique.txt'), 'utf8'), 'long', format);
    assert.strictEqual(fs.readlinkSync(path.join(out, 'python', 'bin', 'python3')), 'python3.13', format);
    assert.ok(fs.statSync(path.join(out, 'python', 'bin', 'python3.13')).mode & 0o100, 'exécutable : ' + format);
    assert.strictEqual(execFileSync(path.join(out, 'python', 'bin', 'python3')).toString().trim(), '3.13.9');
    assert.ok(!fs.existsSync(path.join(out, 'python', 'lib', 'python3.13', 'test')), 'dossier de tests écarté');
    assert.strictEqual(fs.readFileSync(path.join(out, 'python', 'lib', 'python3.13', 'lib-dynload', '_ssl_copie.so'), 'utf8'), 'so', 'lien dur copié : ' + format);
  }
});

test('0.38.1 : extraction tar : chemins et liens dangereux, archive abîmée ou tronquée : refusés, rien n\'est écrit hors du dossier', async () => {
  const bad = [
    [{ name: '../dehors.txt', data: 'x' }, /refusé/],
    [{ name: 'python/../../dehors.txt', data: 'x' }, /refusé/],
    [{ name: '/etc/passwd-bis', data: 'x' }, /refusé/],
    [{ name: 'python/lien', type: '2', link: '/etc' }, /lien refusé/],
    [{ name: 'python/lien', type: '2', link: '../../..' }, /hors du dossier/],
    [{ name: 'python/dur', type: '1', link: '../dehors' }, /refusé/]
  ];
  for (const [entry, re] of bad) {
    const root = tmp();
    const out = path.join(root, 'sortie');
    await assert.rejects(extractTar(tarOf([entry]), out), re, JSON.stringify(entry));
    assert.ok(!fs.existsSync(path.join(root, 'dehors.txt')) && !fs.existsSync(path.join(root, 'dehors')), 'rien hors du dossier');
  }
  // un lien vers l'intérieur est accepté
  const ok = path.join(tmp(), 'ok');
  await extractTar(tarOf([{ name: 'python/bin/python3.13', data: 'x', mode: 0o755 }, { name: 'python/bin/python3', type: '2', link: 'python3.13' }]), ok);
  assert.strictEqual(fs.readlinkSync(path.join(ok, 'python', 'bin', 'python3')), 'python3.13');
  // somme de contrôle fausse
  const corrupt = tarOf([{ name: 'a.txt', data: 'x' }]);
  corrupt[3] = corrupt[3] ^ 0x55;
  await assert.rejects(extractTar(corrupt, path.join(tmp(), 'c')), /abîmée/);
  // archive tronquée au milieu des données
  const cut = tarOf([{ name: 'gros.bin', data: Buffer.alloc(5000, 7) }]).subarray(0, 1500);
  await assert.rejects(extractTar(cut, path.join(tmp(), 't')), /tronquée/);
  // un lien ne permet pas d'écrire ailleurs : « sortie/x -> .. » est refusé, donc « x/fichier » ne peut pas sortir
  await assert.rejects(extractTar(tarOf([{ name: 'x', type: '2', link: '..' }, { name: 'x/fichier', data: 'y' }]), path.join(tmp(), 'l')), /hors du dossier/);
});

// ---------- recherche d'un Python sur le système ----------
function fakePython(dir, name, behaviour) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, '#!/bin/sh\n' + behaviour + '\n', { mode: 0o755 });
  return file;
}

test('0.38.1 : Python du système : trop ancien ou cassé écarté, le premier bon est pris (rien n\'est téléchargé)', async () => {
  const d = tmp();
  const old = fakePython(d, 'python3-old', 'echo 3.8.10');
  const broken = fakePython(d, 'python3-broken', 'echo "env: python3 introuvable" >&2; exit 127');
  const good = fakePython(d, 'python3-good', 'echo 3.12.4');
  const notExec = path.join(d, 'python3-sans-droit'); fs.writeFileSync(notExec, '#!/bin/sh\necho 3.13.0\n', { mode: 0o644 });
  let fetched = 0;
  const rt = new PythonRuntime({ dir: path.join(d, 'py'), platform: 'linux', arch: 'x64', candidates: [path.join(d, 'absent'), notExec, old, broken, good], fetchImpl: async () => { fetched++; throw new Error('pas de réseau attendu'); } });
  const r = await rt.find();
  assert.deepStrictEqual([r.path, r.version, r.source], [good, '3.12.4', 'system']);
  assert.strictEqual(fetched, 0);
  const none = new PythonRuntime({ dir: path.join(d, 'py2'), platform: 'linux', arch: 'x64', candidates: [old, broken] });
  assert.strictEqual(await none.find(), null);
});

test('0.38.1 : les réglages Python de l\'environnement (PYTHONHOME, PYTHONPATH) ne sont pas transmis au Python testé', async () => {
  const seen = [];
  const rt = new PythonRuntime({ dir: tmp(), platform: 'linux', arch: 'x64', env: { PATH: '/x', PYTHONHOME: '/zut', PYTHONPATH: '/zut2', HOME: '/h' }, candidates: ['/ici/python3'],
    exec: async (f, a, o) => { seen.push(o.env); return { code: 0, stdout: '3.13.1', stderr: '' }; } });
  assert.ok((await rt.probe('/ici/python3')).version === '3.13.1');
  assert.ok(!('PYTHONHOME' in seen[0]) && !('PYTHONPATH' in seen[0]) && seen[0].HOME === '/h');
});

// ---------- téléchargement de Python ----------
const TAG = '20261124';
function pbsArchive() {
  const src = tmp();
  fs.mkdirSync(path.join(src, 'python', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(src, 'python', 'lib', 'python3.13', 'test'), { recursive: true });
  fs.writeFileSync(path.join(src, 'python', 'bin', 'python3.13'), '#!/bin/sh\necho 3.13.9\n', { mode: 0o755 });
  fs.symlinkSync('python3.13', path.join(src, 'python', 'bin', 'python3'));
  fs.writeFileSync(path.join(src, 'python', 'lib', 'python3.13', 'test', 'x.py'), 'x');
  const tarFile = path.join(tmp(), 'p.tar');
  execFileSync('tar', ['-cf', tarFile, '-C', src, 'python']);
  return zlib.gzipSync(fs.readFileSync(tarFile));
}
function fakePbs(opts) {
  const o = opts || {};
  const archive = o.archive || pbsArchive();
  const name = 'cpython-3.13.9+' + TAG + '-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz';
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    if (o.down) throw new Error('réseau coupé');
    if (/latest-release\.json$/.test(url)) return o.noLatest ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => ({ version: 1, tag: TAG }) };
    if (/api\.github\.com.*releases\/latest$/.test(url)) return { ok: true, status: 200, json: async () => ({ tag_name: TAG }) };
    if (/\/SHA256SUMS$/.test(url)) {
      const real = sha(archive);
      // fausse empreinte : le premier caractère est TOUJOURS changé (avant, on mettait « f » : quand la vraie commençait par « f », l'empreinte « fausse » était juste, et le test échouait 1 fois sur 16)
      const shown = o.badSum ? (real[0] === 'f' ? '0' : 'f') + real.slice(1) : real;
      return { ok: true, status: 200, text: async () => shown + '  ' + name + '\n' + '0'.repeat(64) + '  autre-fichier\n' };
    }
    if (url.endsWith('/' + encodeURIComponent(name))) return { ok: true, status: 200, headers: { get: () => String(archive.length) }, arrayBuffer: async () => archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) };
    return { ok: false, status: 404 };
  };
  impl.calls = calls; impl.archiveName = name; impl.archive = archive;
  return impl;
}

test('0.38.1 : Python autonome : téléchargé, vérifié (SHA-256), installé dans le dossier des outils, testé ; une seule fois même si on le demande deux fois', { skip: !haveTar }, async () => {
  const dir = path.join(tmp(), 'python');
  const f = fakePbs();
  const logs = [];
  const rt = new PythonRuntime({ dir, platform: 'linux', arch: 'x64', fetchImpl: f, candidates: [], log: m => logs.push(m) });
  await rt.init();
  assert.strictEqual(await rt.find(), null);
  const [a, b] = await Promise.all([rt.ensure(), rt.ensure()]);
  assert.strictEqual(a.path, b.path);
  assert.strictEqual(a.source, 'downloaded');
  assert.strictEqual(a.version, '3.13.9');
  assert.ok(a.path.startsWith(dir + path.sep), 'rangé dans le dossier des outils d\'Omni');
  assert.strictEqual(f.calls.filter(u => /install_only_stripped/.test(u)).length, 1, 'un seul téléchargement');
  assert.ok(f.calls.some(u => /20261124\/cpython-3\.13\.9%2B20261124-x86_64/.test(u)), 'le « + » du nom est codé dans l\'adresse');
  assert.ok(!fs.existsSync(path.join(dir, '3.13.9+' + TAG, 'python', 'lib', 'python3.13', 'test')), 'tests écartés');
  assert.strictEqual(rt.stateFile.data.current.tag, TAG);
  assert.ok(logs.some(m => /Python : 3\.13\.9 installé/.test(m)));
  // plus tard (nouveau démarrage) : retrouvé sans rien télécharger
  const f2 = fakePbs({ down: true });
  const rt2 = new PythonRuntime({ dir, platform: 'linux', arch: 'x64', fetchImpl: f2, candidates: [] });
  await rt2.init();
  const again = await rt2.ensure();
  assert.strictEqual(again.path, a.path);
  assert.strictEqual(f2.calls.length, 0);
  // ensureOwn : celui d'Omni même si le système en a un
  const rt3 = new PythonRuntime({ dir, platform: 'linux', arch: 'x64', fetchImpl: f2, candidates: [a.path] });
  await rt3.init();
  assert.strictEqual((await rt3.ensureOwn()).source, 'downloaded');
});

test('0.38.1 : Python autonome : empreinte fausse, réseau coupé, système non pris en charge : refusés avec un message clair, rien d\'installé', { skip: !haveTar }, async () => {
  const mk = (f, extra) => new PythonRuntime(Object.assign({ dir: path.join(tmp(), 'python'), platform: 'linux', arch: 'x64', fetchImpl: f, candidates: [] }, extra || {}));
  const bad = mk(fakePbs({ badSum: true }));
  await assert.rejects(bad.download(), /empreinte.*ne correspond pas/);
  assert.ok(!fs.existsSync(path.join(bad.dir, '3.13.9+' + TAG)), 'rien d\'installé');
  assert.strictEqual((fs.existsSync(bad.dir) ? fs.readdirSync(bad.dir) : []).filter(n => n.startsWith('.part')).length, 0);
  await assert.rejects(mk(fakePbs({ down: true })).download(), /dernière version|connexion/);
  await assert.rejects(mk(fakePbs(), { platform: 'win32' }).download(), /indisponible/);
  // une archive qui contient un Python qui ne démarre pas : refusée, effacée
  const src = tmp(); fs.mkdirSync(path.join(src, 'python', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(src, 'python', 'bin', 'python3'), '#!/bin/sh\nexit 127\n', { mode: 0o755 });
  const tf = path.join(tmp(), 'b.tar'); execFileSync('tar', ['-cf', tf, '-C', src, 'python']);
  const broken = mk(fakePbs({ archive: zlib.gzipSync(fs.readFileSync(tf)) }));
  await assert.rejects(broken.download(), /ne démarre pas/);
  assert.ok(!fs.existsSync(path.join(broken.dir, '3.13.9+' + TAG)));
  // l'adresse « latest-release.json » absente : on retombe sur l'API de GitHub
  const viaApi = fakePbs({ noLatest: true });
  assert.strictEqual((await mk(viaApi).ensure()).version, '3.13.9');
  assert.ok(viaApi.calls.some(u => /api\.github\.com/.test(u)));
});

test('0.38.1 : pas de dossier Python créé hors Linux', async () => {
  const dir = path.join(tmp(), 'python');
  const rt = new PythonRuntime({ dir, platform: 'win32', arch: 'x64' });
  await rt.init();
  assert.ok(!fs.existsSync(dir));
  assert.strictEqual(await rt.find(), null);
});

// ---------- les outils ----------
const REPO = 'legendary-gl/legendary';
const SCRIPT = '#!/usr/bin/env python3\nPK-faux-zipapp';
function ghFor(bytes, tag) {
  const asset = { name: 'legendary_linux_x64', size: Buffer.byteLength(bytes), digest: 'sha256:' + sha(Buffer.from(bytes)), browser_download_url: 'https://github.com/' + REPO + '/releases/download/' + tag + '/legendary_linux_x64' };
  return async (url) => {
    if (/api\.github\.com/.test(url)) return { ok: true, status: 200, json: async () => ({ tag_name: tag, prerelease: false, draft: false, assets: [asset] }) };
    const b = Buffer.from(bytes);
    return { ok: true, status: 200, headers: { get: () => String(b.length) }, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  };
}
const TOOLS = { legendary: { label: 'Legendary', usedFor: 'Epic Games', repo: REPO, validated: { version: '0.21.1', tag: '0.21.1' }, assets: { 'linux-x64': 'legendary_linux_x64' } } };
// Faux système : lancé directement, le script répond « env: python3 introuvable » (127) ; lancé par son lanceur, il répond.
function fakeExec(state) {
  return async (file, args) => {
    state.calls.push([file, args]);
    if (file.endsWith('.sh')) {
      const text = fs.readFileSync(file, 'utf8');
      if (state.launcherBroken) return { code: 1, stdout: '', stderr: 'Traceback (most recent call last):\n  File "x", line 1\nImportError: pas de ssl' };
      return /exec '[^']+' '[^']+' "\$@"/.test(text) ? { code: 0, stdout: 'legendary version "0.21.1"', stderr: '' } : { code: 2, stdout: '', stderr: 'lanceur illisible' };
    }
    return { code: 127, stdout: '', stderr: "env: ‘python3’: No such file or directory\n" };
  };
}
function mgr(extra) {
  const state = { calls: [] };
  const fakePy = path.join(tmp(), 'python3'); fs.writeFileSync(fakePy, '#!/bin/sh\necho 3.13.9\n', { mode: 0o755 });
  const python = { path: fakePy, finds: [], owns: 0 };
  python.find = async () => { python.finds.push(1); return python.system || null; };
  python.ensureOwn = async () => { python.owns++; if (python.ownFails) throw new Error(python.ownFails); return { path: fakePy, version: '3.13.9', source: 'downloaded' }; };
  const logs = [];
  const m = new ToolManager(Object.assign({ dir: tmp(), fetchImpl: ghFor(SCRIPT, '0.21.1'), platform: 'linux', arch: 'x64', tools: TOOLS, exec: fakeExec(state), python, log: t => logs.push(t) }, extra || {}));
  return { m, state, python, logs, fakePy };
}

test('0.38.1 : outil Python sans « python3 » sur le système : installé avec un Python téléchargé, lancé par un lanceur', async () => {
  const { m, state, python, logs, fakePy } = mgr();
  await m.init();
  const r = await m.install('legendary');
  assert.strictEqual(r.ok, true, r.message);
  assert.strictEqual(python.owns, 1, 'Python d\'Omni demandé');
  const res = await m.resolve('legendary');
  assert.strictEqual(res.ok, true);
  assert.ok(res.path.endsWith('legendary_linux_x64.sh'), res.path);
  assert.strictEqual(res.python, fakePy);
  const text = fs.readFileSync(res.path, 'utf8');
  assert.ok(text.startsWith('#!/bin/sh\n'));
  assert.ok(text.includes("exec '" + fakePy + "' '" + path.join(m.dir, 'legendary', '0.21.1', 'legendary_linux_x64') + "' \"$@\""), text);
  assert.ok(/unset PYTHONHOME PYTHONPATH/.test(text));
  assert.ok(fs.statSync(res.path).mode & 0o100, 'lanceur exécutable');
  assert.ok(logs.some(l => /script Python et ne démarre pas tout seul \(code de sortie 127 ; le système dit : « env: ‘python3’: No such file or directory »\)/.test(l)), logs.join('\n'));
  // l'état est gardé : après un redémarrage, le lanceur est retrouvé
  const m2 = new ToolManager({ dir: m.dir, platform: 'linux', arch: 'x64', tools: TOOLS, exec: fakeExec(state), python });
  await m2.init();
  assert.strictEqual((await m2.resolve('legendary')).path, res.path);
});

test('0.38.1 : outil Python : un Python du système qui marche est préféré (rien n\'est téléchargé)', async () => {
  const { m, python, fakePy } = mgr();
  python.system = { path: fakePy, version: '3.12.0', source: 'system' };
  await m.init();
  const r = await m.install('legendary');
  assert.strictEqual(r.ok, true, r.message);
  assert.strictEqual(python.owns, 0);
  assert.ok((await m.resolve('legendary')).path.endsWith('.sh'));
});

test('0.38.1 : outil Python : le Python du système ne convient pas -> repli sur celui d\'Omni ; sinon échec avec le message du système', async () => {
  const a = mgr();
  a.python.system = { path: a.fakePy, version: '3.10.0', source: 'system' };
  let n = 0;
  const base = fakeExec(a.state);
  a.m.exec = async (file, args) => (file.endsWith('.sh') && n++ < 2) ? { code: 1, stdout: '', stderr: 'ImportError: libssl' } : base(file, args);
  await a.m.init();
  const r = await a.m.install('legendary');
  assert.strictEqual(r.ok, true, r.message);
  assert.strictEqual(a.python.owns, 1);
  assert.ok(a.logs.some(l => /impossible — code de sortie 1 ; le système dit : « ImportError: libssl »/.test(l)), a.logs.join('\n'));

  const b = mgr();
  b.state.launcherBroken = true;
  await b.m.init();
  const f = await b.m.install('legendary');
  assert.strictEqual(f.ok, false);
  assert.ok(/Python, qui ne démarre pas correctement sur ce système \(code de sortie 1 ; le système dit : « ImportError: pas de ssl »\)/.test(f.message), f.message);
  assert.strictEqual((await b.m.resolve('legendary')).ok, false);
  assert.ok(!fs.existsSync(path.join(b.m.dir, 'legendary', '0.21.1')), 'dossier effacé');
});

test('0.38.1 : outil Python : Python introuvable et impossible à télécharger -> message qui explique, rien de gardé, réessayé au prochain démarrage', async () => {
  const { m, python } = mgr();
  python.ownFails = 'Le téléchargement de Python a échoué (code 503).';
  await m.init();
  const r = await m.install('legendary');
  assert.strictEqual(r.ok, false);
  assert.ok(/Cet outil a besoin de Python, et Omni Gaming n'a pas pu en préparer un : Le téléchargement de Python a échoué/.test(r.message), r.message);
  assert.strictEqual(m.status()[0].state, 'absent');
  assert.strictEqual(m.status()[0].installable, true);
  assert.ok(/a besoin de Python/.test(m.status()[0].lastError));
  // une tentative automatique a eu lieu aujourd'hui ; après la mise à jour d'Omni (état ancien) elle est refaite tout de suite
  const dir = m.dir;
  fs.writeFileSync(path.join(dir, 'etat.json'), JSON.stringify({ tools: { legendary: { current: null, previous: null, latest: null, lastCheck: null, lastError: 'x', heldBack: null, files: {}, lastAutoTry: new Date().toISOString() } } }));
  const m2 = new ToolManager({ dir, fetchImpl: ghFor(SCRIPT, '0.21.1'), platform: 'linux', arch: 'x64', tools: TOOLS, exec: fakeExec({ calls: [] }), python });
  python.ownFails = '';
  await m2.init();
  const done = await m2.ensureInstalled();
  assert.strictEqual(done.length, 1);
  assert.strictEqual(done[0].ok, true, done[0].message);
});

test('0.38.1 : un vrai programme (pas un script Python) qui ne démarre pas : pas de Python, mais le message du système est dans l\'erreur', async () => {
  const state = { calls: [] };
  const python = { find: async () => { throw new Error('ne doit pas être appelé'); }, ensureOwn: async () => { throw new Error('ne doit pas être appelé'); } };
  const m = new ToolManager({ dir: tmp(), fetchImpl: ghFor('\x7fELF-binaire-pas-un-script', '0.21.1'), platform: 'linux', arch: 'x64', tools: TOOLS, python,
    exec: async (f, a) => { state.calls.push(f); return { code: 127, stdout: '', stderr: 'error while loading shared libraries: libz.so.1: cannot open shared object file\n' }; } });
  await m.init();
  const r = await m.install('legendary');
  assert.strictEqual(r.ok, false);
  assert.ok(/code de sortie 127 ; le système dit : « error while loading shared libraries: libz\.so\.1/.test(r.message), r.message);
});

test('0.38.1 : outil Python : si Python disparaît (système mis à jour, dossier effacé), l\'outil est écarté puis remis en marche au démarrage (une fois par jour)', async () => {
  const { m, python, fakePy } = mgr();
  await m.init();
  assert.strictEqual((await m.install('legendary')).ok, true);
  assert.strictEqual((await m.resolve('legendary')).ok, true);
  fs.unlinkSync(fakePy);                                   // le Python utilisé a disparu
  assert.strictEqual((await m.resolve('legendary')).ok, false);
  // un nouveau Python est disponible
  const newPy = path.join(tmp(), 'python3'); fs.writeFileSync(newPy, '#!/bin/sh\necho 3.13.9\n', { mode: 0o755 });
  python.system = { path: newPy, version: '3.13.9', source: 'system' };
  const done = await m.ensureInstalled();
  assert.strictEqual(done.length, 1);
  assert.strictEqual(done[0].ok, true, done[0].message);
  const res = await m.resolve('legendary');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.python, newPy);
  assert.ok(fs.readFileSync(res.path, 'utf8').includes("'" + newPy + "'"));
  // le lendemain, Python disparaît encore et rien ne peut le remplacer : une tentative, puis plus rien le même jour
  fs.unlinkSync(newPy);
  python.system = null; python.ownFails = 'hors ligne';
  m.now = () => Date.now() + 26 * 3600 * 1000;
  assert.strictEqual((await m.ensureInstalled()).length, 1);
  assert.strictEqual((await m.ensureInstalled()).length, 0);
});

test('0.38.1 : l\'installation sous Windows ne change pas (pas de Python, pas de lanceur)', async () => {
  const state = { calls: [] };
  const python = { find: async () => { throw new Error('non'); }, ensureOwn: async () => { throw new Error('non'); } };
  const tools = { legendary: Object.assign({}, TOOLS.legendary, { assets: { 'win32-x64': 'legendary_linux_x64' } }) };
  const m = new ToolManager({ dir: tmp(), fetchImpl: ghFor(SCRIPT, '0.21.1'), platform: 'win32', arch: 'x64', tools, python, exec: async (f) => { state.calls.push(f); return { code: 1, stdout: '', stderr: 'echec' }; } });
  await m.init();
  const r = await m.install('legendary');
  assert.strictEqual(r.ok, false);
  assert.ok(/ne démarre pas correctement \(code de sortie 1 ; le système dit : « echec »\)/.test(r.message), r.message);
});

test('0.38.1 : le lanceur marche vraiment (sh) : chemins avec espace ou apostrophe, arguments transmis, réglages Python et bibliothèques de l\'AppImage retirés', () => {
  const { spawnSync } = require('child_process');
  const root = tmp();
  const dir = path.join(root, "un dossier avec l'apostrophe");
  fs.mkdirSync(dir, { recursive: true });
  const py = path.join(dir, 'python3');
  fs.writeFileSync(py, '#!/bin/sh\necho "script=$1"; shift; echo "args=$*"; echo "pyhome=${PYTHONHOME-vide}"; echo "ld=${LD_LIBRARY_PATH-aucun}"\n', { mode: 0o755 });
  const tool = path.join(dir, "outil lancé");
  fs.writeFileSync(tool, '#!/usr/bin/env python3\n');
  const m = new ToolManager({ dir: root, platform: 'linux', arch: 'x64', tools: TOOLS });
  const launcher = path.join(dir, 'lanceur.sh');
  fs.writeFileSync(launcher, m._launcherText(py, tool), { mode: 0o755 });
  const run = env => spawnSync(launcher, ['auth', '--code=abc def'], { env: Object.assign({ PATH: process.env.PATH }, env), encoding: 'utf8' }).stdout;
  const out = run({ PYTHONHOME: '/zut', LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib:/opt/lib:/tmp/.mount_x', APPDIR: '/tmp/.mount_x' });
  assert.ok(out.includes('script=' + tool), out);
  assert.ok(out.includes('args=auth --code=abc def'), out);
  assert.ok(out.includes('pyhome=vide'), out);
  assert.ok(out.includes('ld=/opt/lib\n'), out);
  assert.ok(run({ LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib', APPDIR: '/tmp/.mount_x' }).includes('ld=aucun'));
  assert.ok(run({ LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib' }).includes('ld=/tmp/.mount_x/usr/lib'), 'sans APPDIR, rien n\'est touché');
});

test('0.38.1 : Python téléchargé qui ne démarre pas : l\'erreur donne la réponse du système', { skip: !haveTar }, async () => {
  const src = tmp(); fs.mkdirSync(path.join(src, 'python', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(src, 'python', 'bin', 'python3'), '#!/bin/sh\necho "error while loading shared libraries: libz.so.1: cannot open shared object file" >&2\nexit 127\n', { mode: 0o755 });
  const tf = path.join(tmp(), 'b.tar'); execFileSync('tar', ['-cf', tf, '-C', src, 'python']);
  const rt = new PythonRuntime({ dir: path.join(tmp(), 'python'), platform: 'linux', arch: 'x64', candidates: [], fetchImpl: fakePbs({ archive: zlib.gzipSync(fs.readFileSync(tf)) }) });
  await assert.rejects(rt.download(), /ne démarre pas sur ce système \(code de sortie 127 ; le système dit : « error while loading shared libraries: libz\.so\.1/);
});

// ---------- Steam ----------
test('0.38.1 : Steam sous Linux : dossier de données personnalisé, paquet Snap, installation Debian/Ubuntu', async () => {
  const home = '/home/sorya';
  const has = set => async p => set.includes(p);
  const dirOf = async (set, env) => steam.findSteamDir({ platform: 'linux', home, env: env || {}, exists: has(set) });
  assert.strictEqual(await dirOf([home + '/.local/share/Steam/steamapps']), home + '/.local/share/Steam');
  assert.strictEqual(await dirOf(['/donnees/Steam/steamapps'], { XDG_DATA_HOME: '/donnees' }), '/donnees/Steam');
  assert.strictEqual(await dirOf([home + '/snap/steam/common/.local/share/Steam/steamapps']), home + '/snap/steam/common/.local/share/Steam');
  assert.strictEqual(await dirOf([home + '/.steam/debian-installation/steamapps']), home + '/.steam/debian-installation');
  assert.strictEqual(await dirOf([home + '/.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps']), home + '/.var/app/com.valvesoftware.Steam/.local/share/Steam');
  assert.strictEqual(await dirOf([]), null);
  // l'ordre d'avant est gardé : ~/.steam/steam avant ~/.local/share/Steam
  assert.strictEqual(await dirOf([home + '/.steam/steam/steamapps', home + '/.local/share/Steam/steamapps']), home + '/.steam/steam');
  // un XDG_DATA_HOME relatif est ignoré
  assert.strictEqual(await dirOf(['relatif/Steam/steamapps'], { XDG_DATA_HOME: 'relatif' }), null);
});

test('0.38.1 : succès Steam : l\'erreur dit ce que Steam a répondu (sans le jeton) ; « no stats » reste « sans succès »', async () => {
  const token = 'eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiIxIn0.signature-secrete';
  const base = { accessToken: token, steamId: '76561198000000001', appid: '620' };
  const resp = (status, text) => async () => ({ ok: false, status, text: async () => text });
  const e1 = await steam.fetchAchievementsViaToken(Object.assign({ fetchImpl: resp(400, '{"playerstats":{"error":"Requested app has no stats","success":false}}') }, base));
  assert.deepStrictEqual(e1, { none: true });
  const e2 = await steam.fetchAchievementsViaToken(Object.assign({ fetchImpl: resp(400, '<html><body>Bad Request: Required parameter \'key\' is missing ' + token + '</body></html>') }, base)).catch(x => x);
  assert.strictEqual(e2.status, 400);
  assert.ok(/HTTP 400 pour les succès \(« Bad Request: Required parameter 'key' is missing … »\)/.test(e2.message), e2.message);
  assert.ok(!e2.message.includes(token) && !e2.message.includes('signature-secrete'));
  const e3 = await steam.fetchAchievementsViaToken(Object.assign({ fetchImpl: resp(500, '') }, base)).catch(x => x);
  assert.strictEqual(e3.message, 'Steam a répondu HTTP 500 pour les succès.');
  const e4 = await steam.fetchAchievementsViaToken(Object.assign({ fetchImpl: async () => ({ ok: false, status: 403 }) }, base)).catch(x => x);
  assert.strictEqual(e4.code, 'login');
});

test('0.38.1 : succès Steam : l\'API qui refuse 3 jeux de suite est laissée tranquille 30 minutes ; une seule ligne de journal par motif', () => {
  let t = 1000000;
  const logs = [];
  const svc = { clock: () => t, log: m => logs.push(m) };
  const failed = n => Service.prototype._achApiFailed.call(svc, n);
  const paused = () => Service.prototype._achApiPaused.call(svc);
  failed('Steam a répondu HTTP 400 pour les succès. (HTTP 400)');
  failed('Steam a répondu HTTP 400 pour les succès. (HTTP 400)');
  assert.strictEqual(logs.length, 1, 'même motif : une seule ligne');
  assert.strictEqual(paused(), false);
  failed('Steam a répondu HTTP 400 pour les succès. (HTTP 400)');
  assert.strictEqual(paused(), true);
  assert.ok(logs.some(l => /pendant 30 minutes/.test(l)));
  t += 29 * 60 * 1000; assert.strictEqual(paused(), true);
  t += 2 * 60 * 1000; assert.strictEqual(paused(), false);
  // un succès remet les compteurs à zéro
  failed('autre motif'); failed('autre motif');
  Service.prototype._achApiOk.call(svc);
  failed('autre motif');
  assert.strictEqual(paused(), false);
  assert.strictEqual(logs.filter(l => /autre motif/.test(l)).length, 2, 'après un succès, le motif est de nouveau signalé');
});

test('0.38.1 : une ligne de journal identique n\'est pas répétée pendant 10 minutes', () => {
  let t = 5;
  const logs = [];
  const svc = { clock: () => t, log: m => logs.push(m) };
  const say = m => Service.prototype._logRepeated.call(svc, m);
  say('a'); say('a'); say('a'); say('b'); say('a');
  assert.deepStrictEqual(logs, ['a', 'b', 'a']);
  t += 11 * 60 * 1000; say('a');
  assert.strictEqual(logs.length, 4);
});

// ---------- version et documents ----------
test('0.38.1 : version, notes de version, guide GLF-OS, journal : cohérents', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(/^(0\.(38|39|40)|[1-9]\d*\.\d+)\.\d+$/.test(pkg.version), pkg.version);   // 0.38.2 : la version a avancé ; les notes de la 0.38.1 restent dans les documents
  const notes = fs.readFileSync(path.join(root, 'docs', 'historique-des-versions.md'), 'utf8');
  assert.ok(/## Omni Gaming 0\.38\.1/.test(notes), 'notes : la 0.38.1 y figure toujours');
  const guide = fs.readFileSync(path.join(root, 'linux', 'GUIDE-LINUX-NIXOS.txt'), 'utf8');
  assert.ok(/0\.38\.1/.test(guide) && /Python/.test(guide) && /GLF-OS/.test(guide));
  const lisez = fs.readFileSync(path.join(root, 'LISEZ-MOI.txt'), 'utf8');
  assert.ok(/version \d+\.\d+\.\d+/.test(lisez.slice(0, 600)) && /NOUVEAUTÉS DE LA 0\.38\.1/.test(lisez));
  const main = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
  assert.ok(/new PythonRuntime\(/.test(main) && /\bpython,\n/.test(main), 'main.js donne Python aux outils');
  const app = fs.readFileSync(path.join(root, 'src', 'renderer', 'app.js'), 'utf8');
  assert.ok(/Sur Linux, ces programmes ont besoin de Python/.test(app));
});

// ---------- scripts de publication : pas de tuyau « | grep -q » (se trompe au hasard avec « pipefail ») ----------
test('0.38.1 : scripts de publication et workflow : aucun « commande | grep -q » (avec pipefail, il se trompe au hasard et peut bloquer une publication)', () => {
  const root = path.join(__dirname, '..');
  const files = [];
  for (const dir of [root, path.join(root, 'linux'), path.join(root, 'scripts')]) for (const f of fs.readdirSync(dir)) if (/\.sh$/.test(f)) files.push(path.join(dir, f));
  files.push(path.join(root, '.github', 'workflows', 'release.yml'));
  const bad = [];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    // seuls comptent les scripts qui utilisent pipefail, et le workflow (ses étapes « shell: bash » l'activent)
    if (!/pipefail/.test(text) && !/release\.yml$/.test(f)) continue;
    text.split('\n').forEach((line, i) => {
      if (/^\s*#/.test(line)) return;
      if (/\|\s*grep\s+-[A-Za-z]*q/.test(line)) bad.push(path.relative(root, f) + ':' + (i + 1) + ' ' + line.trim());
    });
  }
  assert.deepStrictEqual(bad, []);
  // et la lecture directe est bien en place
  const pub = fs.readFileSync(path.join(root, 'scripts', 'publier-release.sh'), 'utf8');
  assert.strictEqual((pub.match(/grep -qxF "\$n" <<< "\$(deja|fin)"/g) || []).length, 4);
  const comp = fs.readFileSync(path.join(root, 'scripts', 'completer-brouillon.sh'), 'utf8');
  assert.strictEqual((comp.match(/grep -qxF "\$n" <<< "\$(deja|fin)"/g) || []).length, 2);
});
