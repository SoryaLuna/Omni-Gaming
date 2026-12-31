'use strict';
// 2.1.5 : un jeu Epic installé était vu comme désinstallé quand une ancienne fiche (dossier disparu) passait devant la bonne.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const epic = require('../src/core/epic');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');

const jl = (...lines) => lines.map(l => JSON.stringify(l)).join('\n') + '\n';
const owned = [{ appName: 'Ibis', title: 'Jeu d\'essai', namespace: 'ns1', catalogItemId: 'it1' }];

async function setup(lines, items) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-v215-'));
  const good = path.join(dir, 'Epic', 'Bon');
  await fsp.mkdir(good, { recursive: true });
  await fsp.writeFile(path.join(good, 'jeu.exe'), 'x');
  const empty = path.join(dir, 'Epic', 'Vide');
  await fsp.mkdir(empty);
  const gone = path.join(dir, 'Epic', 'Ancien');
  const at = { good, empty, gone };
  const f = path.join(dir, 'installations.jsonl');
  await fsp.writeFile(f, jl({ formatVersion: 1 }, ...lines.map(k => ({ dir: at[k], artifactId: 'Ibis', namespace: 'ns1', itemId: 'it1', complete: true }))));
  const logs = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({})),
    platform: 'win32', log: m => logs.push(m), emit: () => {},
    epic: {
      readInstalled: async () => {
        const r = await epic.readInstalledFromLauncher(path.join(dir, 'Manifests-absent'));
        if (items) { r.found = true; r.games = items.map(k => ({ appName: 'Ibis', title: 'Jeu d\'essai', namespace: 'ns1', catalogItemId: 'it1', installPath: at[k], installSize: 0, launchUri: '' })); }
        r.dat = await epic.readInstalledDat(path.join(dir, 'absent.dat'));
        r.jsonl = await epic.readInstallations(f);
        r.paths = { manifests: '', dat: '', jsonl: f };
        return r;
      },
      toolReady: async () => true,
      legendary: { status: async () => ({ loggedIn: true }), listOwned: async () => owned, installed: async () => [] }
    }
  });
  await svc.init();
  return { svc, logs, at, src: () => svc.library.games[0].sources[0] };
}

for (const [name, lines, items] of [
  ['ancienne ligne avant la bonne', ['gone', 'good'], null],
  ['ancienne ligne après la bonne', ['good', 'gone'], null],
  ['dossier resté vide avant la bonne', ['empty', 'good'], null],
  ['ancienne fiche .item, bonne ligne du nouveau launcher', ['good'], ['gone']]
]) {
  test('Epic : ' + name + ' : le jeu reste installé, avec le bon dossier', async () => {
    const t = await setup(lines, items);
    await t.svc._syncEpic();
    assert.strictEqual(t.src().installed, true);
    assert.strictEqual(t.src().installPath, t.at.good);
    assert.strictEqual(await t.svc.checkRemovedInstalls(true), 0, t.logs.join('\n'));
    assert.strictEqual(t.src().installed, true);
  });
}

test('Epic : un jeu vraiment absent repasse à « à installer », et le journal dit pourquoi', async () => {
  const t = await setup(['gone'], null);
  await t.svc._syncEpic();
  await t.svc.checkRemovedInstalls(true);
  assert.strictEqual(t.src().installed, false);
  assert.ok(t.logs.some(l => /repasse à « à installer » \(dossier introuvable\)/.test(l)), t.logs.join('\n'));
});

test('Epic : retiré à tort auparavant, le jeu revient au prochain contrôle', async () => {
  const t = await setup(['good', 'gone'], null);
  await t.svc._syncEpic();
  Object.assign(t.src(), { installed: false, installPath: '' });
  assert.ok(await t.svc.checkRemovedInstalls(true) >= 1);
  assert.strictEqual(t.src().installPath, t.at.good);
});
