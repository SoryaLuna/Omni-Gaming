'use strict';
// 1.1.2 : choix de la méthode d'installation ; Heroic sous Windows.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('../src/core/heroic');
const lib = require('../src/core/library');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const ENV = { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local', APPDATA: 'C:\\Users\\a\\AppData\\Roaming', ProgramFiles: 'C:\\Program Files' };
const EXE = 'C:\\Users\\a\\AppData\\Local\\Programs\\heroic\\Heroic.exe';
const CONF = 'C:\\Users\\a\\AppData\\Roaming\\heroic';

function fake(files) {
  return {
    env: ENV,
    exists: async p => p in files || Object.keys(files).some(k => k.startsWith(p + '\\')),
    readFile: async p => { if (typeof files[p] !== 'string') throw new Error('absent'); return files[p]; },
    exec: async () => ({ code: 0, stdout: '2.18.1\r\n' })
  };
}

test('1.1.2 Heroic (Windows) : programme, version, lien adapté, jeux installés dont le dossier existe', async () => {
  const files = {
    [EXE]: 'x',
    [CONF + '\\gog_store\\installed.json']: JSON.stringify({ installed: [{ appName: '1207658924', install_path: 'D:\\Jeux\\Witcher' }, { appName: '2', install_path: 'D:\\Parti' }] }),
    [CONF + '\\legendaryConfig\\legendary\\installed.json']: JSON.stringify({ Fortnite: { app_name: 'Fortnite', install_path: 'D:\\Jeux\\FN' } }),
    'D:\\Jeux\\Witcher\\a': '', 'D:\\Jeux\\FN\\a': ''
  };
  const f = fake(files);
  assert.equal(await H.findExe(ENV, f.exists), EXE);
  assert.equal(await H.readVersion(EXE, f.exec), '2.18.1');
  const src = { launcher: 'GOG', externalId: '1207658924' };
  assert.equal(H.link(src, '2.18.1'), 'heroic://launch?appName=1207658924&runner=gog');
  assert.equal(H.link(src, '2.3.4'), 'heroic://launch/1207658924', 'ancienne version : ancienne forme du lien');
  const games = await H.readInstalled(f);
  assert.deepEqual(games.map(g => g.launcher + ':' + g.appName).sort(), ['Epic:Fortnite', 'GOG:1207658924']);
});

test('1.1.2 Heroic (Windows) : proposé à l\'installation, jeux notés installés et lancés par Heroic, puis retirés', async () => {
  const files = { [EXE]: 'x', [CONF + '\\gog_store\\installed.json']: JSON.stringify({ installed: [] }) };
  const f = fake(files);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-heroic-'));
  const spawned = [], opened = [];
  const s = new Service({ libraryFile: new JsonFile(path.join(dir, 'l.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 's.json'), () => ({})), platform: 'win32', log: () => {}, emit: () => {}, heroicWin: f, spawnDetached: async (exe, args) => spawned.push([exe].concat(args)), openExternal: async u => opened.push(u) });
  await s.init();
  lib.upsert(s.library, { title: 'The Witcher', launcher: 'GOG', externalId: '1207658924', installed: false, installUri: 'goggalaxy://openGameView/1207658924' });
  const g = s.library.games[0];
  const info = await s.installInfo(g.id, 0);
  assert.equal(info.heroic.version, '2.18.1');
  const r = await s.installViaHeroic(g.id, 0);
  assert.equal(r.ok, true);
  assert.deepEqual(spawned[0], [EXE]);   // 1.1.3 : Heroic s'ouvre sans lien (son lien d'installation ne fait rien), le nom est copié
  assert.equal(r.copy, 'The Witcher');

  files[CONF + '\\gog_store\\installed.json'] = JSON.stringify({ installed: [{ appName: '1207658924', install_path: 'D:\\Jeux\\W' }] });
  files['D:\\Jeux\\W\\a'] = '';
  const sync = await s._syncHeroicWindows();
  assert.equal(sync.ok, true);
  assert.equal(g.sources[0].detectedBy, 'heroic');
  assert.equal(g.sources[0].installed, true);
  await s.launch(g.id, 0, 'play');
  assert.deepEqual(spawned[1], [EXE, 'heroic://launch?appName=1207658924&runner=gog']);   // jouer à un jeu installé : le lien de Heroic reste le bon
  assert.equal(opened.length, 0);
  const un = await s.uninstall(g.id, 0);
  assert.equal(un.ok, true);
  assert.deepEqual(spawned[2], [EXE]);

  delete files['D:\\Jeux\\W\\a'];
  await s._syncHeroicWindows();
  assert.equal(g.sources[0].installed, false);
});

test('1.1.2 : la fenêtre « Comment installer ? » propose les méthodes demandées', () => {
  const app = read('src/renderer/app.js');
  for (const bit of ['function installMethods(src, nat)', 'function methodDialog(', "label: 'Directement dans Omni'", "label: 'Via Heroic'", "label: 'Via Steam'", "label: 'Via Omni'", "call('installViaHeroic'", 'methods.length > 1']) assert.ok(app.includes(bit), bit);
  assert.match(read('src/main.js'), /heroicWin: process\.platform === 'win32'/);
  assert.match(read('src/preload.js'), /'installViaHeroic'/);
});
