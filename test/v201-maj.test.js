'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pick, newer, code } = require('../src/core/apkupdate');

const asset = (name, extra) => Object.assign({ name, browser_download_url: 'https://github.com/SoryaLuna/Omni/releases/download/v2.1.0/' + name, size: 1000 }, extra);
const release = (assets, extra) => JSON.stringify(Object.assign({ assets }, extra));

test('2.0.1 : une version plus récente avec son APK est proposée', () => {
  const r = pick(release([asset('Omni-2.1.0-installateur.exe'), asset('OmniAndroid-2.1.0.apk', { digest: 'sha256:' + 'ab'.repeat(32) })]), '2.0.1');
  assert.equal(r.version, '2.1.0');
  assert.equal(r.code, 20100);
  assert.equal(r.sha256, 'ab'.repeat(32));
  assert.match(r.url, /OmniAndroid-2\.1\.0\.apk$/);
});

test('2.0.1 : rien à proposer si la version publiée est la même, plus ancienne, ou sans APK', () => {
  for (const assets of [[asset('OmniAndroid-2.0.1.apk')], [asset('OmniAndroid-2.0.0.apk')], [asset('Omni-2.1.0-installateur.exe')], []]) {
    assert.deepEqual(pick(release(assets), '2.0.1'), { version: '' });
  }
  assert.deepEqual(pick(release([asset('OmniAndroid-2.1.0.apk')], { prerelease: true }), '2.0.1'), { version: '' });
});

test('2.0.1 : une adresse hors du compte du projet est refusée, une réponse illisible ne donne rien', () => {
  const bad = asset('OmniAndroid-9.0.0.apk', { browser_download_url: 'https://exemple.test/OmniAndroid-9.0.0.apk' });
  assert.deepEqual(pick(release([bad]), '2.0.1'), { version: '' });
  assert.equal(pick('pas du JSON', '2.0.1'), null);
  assert.equal(pick('{"message":"rate limit"}', '2.0.1'), null);
  assert.equal(newer('2.10.0', '2.9.9'), true);
  assert.equal(newer('2.0', '1.0.0'), false);
  assert.equal(code('2.0.1'), 20001);
});

test('2.0.1 : l\'application Android demande l\'autorisation d\'installer et vérifie le fichier reçu', () => {
  const root = path.join(__dirname, '..', 'android');
  const manifest = fs.readFileSync(path.join(root, 'AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /REQUEST_INSTALL_PACKAGES/);
  assert.match(manifest, /android:name="\.UpdateReceiver" android:exported="false"/);
  const java = fs.readFileSync(path.join(root, 'java/io/github/soryaluna/omnigaming/Update.java'), 'utf8');
  assert.match(java, /getPackageArchiveInfo/);
  assert.match(java, /getPackageName\(\)\.equals\(info\.packageName\)/);
  assert.match(java, /startsWith\(FROM\)/);
});
