'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { ToolManager } = require('../src/core/tools');

const REPO = 'legendary-gl/legendary';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const tools = { legendary: { label: 'Legendary', usedFor: 'Epic Games', repo: REPO, validated: { version: '0.21.1', tag: '0.21.1' }, assets: { 'linux-x64': 'legendary_linux_x64' } } };

function make() {
  const releases = ['0.20.9', '0.21.1', '0.21.2', '0.22.0'];
  const json = tag => {
    const bytes = Buffer.from('binaire-' + tag);
    return { tag_name: tag, published_at: '2026-01-0' + (releases.indexOf(tag) + 1) + 'T00:00:00Z', assets: [{ name: 'legendary_linux_x64', size: bytes.length, digest: 'sha256:' + sha(bytes), browser_download_url: 'https://github.com/' + REPO + '/releases/download/' + tag + '/legendary_linux_x64' }] };
  };
  const impl = async url => {
    if (url.endsWith('/releases?per_page=30')) return { ok: true, status: 200, json: async () => releases.map(json).concat([{ tag_name: '0.23.0', prerelease: true, assets: [] }, { tag_name: '0.19.0', assets: [] }]) };
    const t = /releases\/tags\/([^/]+)$/.exec(url);
    if (t) return { ok: true, status: 200, json: async () => json(t[1]) };
    if (url.endsWith('/releases/latest')) return { ok: true, status: 200, json: async () => json('0.22.0') };
    const d = /releases\/download\/([^/]+)\//.exec(url);
    const b = Buffer.from('binaire-' + d[1]);
    return { ok: true, status: 200, headers: { get: () => String(b.length) }, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  };
  return new ToolManager({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'omni-outils-')), fetchImpl: impl, platform: 'linux', arch: 'x64', tools, exec: async () => ({ code: 0, stdout: 'ok', stderr: '' }) });
}

test('2.0.1 : « Choisir une version » propose les versions publiées et vérifiables, de la plus récente à la plus ancienne', async () => {
  const m = make();
  await m.init();
  const r = await m.versions('legendary');
  assert.equal(r.ok, true);
  assert.deepEqual(r.versions.map(v => v.version), ['0.22.0', '0.21.2', '0.21.1', '0.20.9']);
  assert.deepEqual(r.versions.map(v => v.latest), [true, false, false, false]);
});

test('2.0.1 : choisir la plus récente l\'installe ; revenir à une plus ancienne bloque les mises à jour pour la garder', async () => {
  const m = make();
  await m.init();
  assert.equal((await m.installVersion('legendary', '0.22.0')).ok, true);
  let s = m.status()[0];
  assert.equal(s.installed, '0.22.0');
  assert.equal(s.locked, false);
  await m.check('legendary');
  assert.equal(m.status()[0].state, 'ok');
  const back = await m.installVersion('legendary', '0.21.1');
  assert.equal(back.ok, true);
  assert.match(back.message, /bloquées pour garder cette version/);
  s = m.status()[0];
  assert.deepEqual([s.installed, s.previous, s.locked, s.installable], ['0.21.1', '0.22.0', true, false]);
  assert.equal((await m.installVersion('legendary', '9.9.9')).ok, false);
  assert.equal((await m.rollback('legendary')).ok, true);
  assert.equal(m.status()[0].installed, '0.22.0');
});
