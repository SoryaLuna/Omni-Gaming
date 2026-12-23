'use strict';
// 1.1.6 : une seule connexion Steam (Aurelia donne aussi les jeux possédés) ; roue en mode console (liste directe, clavier devant tout).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { Service } = require('../src/core/service');
const lib = require('../src/core/library');
const { JsonFile } = require('../src/core/store');
const { createAurelia, parseOwnedList } = require('../src/core/steamdl');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const LIST = [
  { app_id: 220, name: 'Half-Life 2', playtime_forever_minutes: 660, last_played: 1700000000, is_owned: true, type: 'Game' },
  { app_id: 400, name: 'Portal', playtime_forever_minutes: 0, last_played: null, is_owned: true, type: null },
  { app_id: 570, name: 'Dota 2', is_owned: false, is_family_shared: true, type: 'Game' },
  { app_id: 323130, name: 'Half-Life 2 Soundtrack', is_owned: true, type: 'Soundtrack' },
  { app_id: 999, name: 'App 999', is_owned: true },
  { app_id: 0, name: 'Zéro', is_owned: true },
  null
];

test('liste Aurelia : seuls les jeux possédés, avec heures et dernière partie ; ni prêts de la famille, ni bandes-son', () => {
  const out = parseOwnedList(LIST);
  assert.deepStrictEqual(out.map(g => g.appid), ['220', '400']);
  assert.strictEqual(out[0].hours, 11);
  assert.strictEqual(out[0].lastPlayed, new Date(1700000000 * 1000).toISOString());
  assert.strictEqual(out[1].lastPlayed, null);
  assert.strictEqual(parseOwnedList({ error: 'not logged in' }), null);
  assert.strictEqual(parseOwnedList(null), null);
});

test('liste Aurelia : commande « list --json » ; une erreur ou une liste vide est signalée', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'v116-'));
  const calls = [];
  let out = JSON.stringify(LIST), code = 0;
  const aurelia = createAurelia({ configDir: dir, resolveTool: async () => ({ ok: true, path: 'aurelia' }), exec: async (file, args) => { calls.push(args.join(' ')); return { code, stdout: out, stderr: '' }; } });
  assert.strictEqual((await aurelia.ownedGames()).length, 2);
  assert.deepStrictEqual(calls, ['list --json']);
  out = '[]';
  await assert.rejects(aurelia.ownedGames(), /liste de tes jeux/);
  out = ''; code = 1;
  await assert.rejects(aurelia.ownedGames(), /liste de tes jeux/);
});

async function make(aurelia) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'v116-'));
  const logs = [];
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'lib.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'set.json'), () => ({ steamDir: path.join(dir, 'absent') })),
    platform: 'win32', log: m => logs.push(m), emit: () => {}, steamOpts: { platform: 'win32', env: {}, homedir: dir },
    steamdl: { toolReady: async () => true, aurelia }, installProbeMs: 0, spawnDetached: async () => {}
  });
  await svc.init();
  return { svc, logs };
}
const sources = svc => svc.library.games.flatMap(g => g.sources).filter(s => s.launcher === 'Steam');

test('synchronisation sans connexion par page web : la connexion des téléchargements (Aurelia) donne les jeux', async () => {
  const { svc, logs } = await make({ status: async () => ({ loggedIn: true, account: 'moncompte77' }), ownedGames: async () => parseOwnedList(LIST) });
  const r = await svc.syncSteam();
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual(sources(svc).map(s => s.externalId).sort(), ['220', '400']);
  assert.strictEqual(sources(svc).find(s => s.externalId === '220').hours, 11);
  assert.ok(!/connecte-toi à Steam dans la page/i.test((r.warnings || []).join(' ')), 'pas de demande de seconde connexion : ' + (r.warnings || []).join(' '));
  assert.ok(!(r.message + JSON.stringify(r.warnings || []) + logs.join('\n') + JSON.stringify(svc.library)).includes('moncompte77'), 'aucun identifiant affiché, noté ou gardé');
});

test('synchronisation : Aurelia non connecté = comme avant ; Aurelia en échec = un avertissement, rien ne casse', async () => {
  let asked = 0;
  const a = await make({ status: async () => ({ loggedIn: false, account: '' }), ownedGames: async () => { asked++; return []; } });
  const r = await a.svc.syncSteam();
  assert.strictEqual(asked, 0);
  assert.match((r.warnings || []).join(' ') + ' ' + r.message, /connecte-toi à Steam/);
  const b = await make({ status: async () => ({ loggedIn: true, account: '' }), ownedGames: async () => { throw new Error('panne'); } });
  const r2 = await b.svc.syncSteam();
  assert.match((r2.warnings || []).join(' ') + ' ' + r2.message, /Aurelia n'a pas donné la liste/);
  assert.ok(b.logs.some(l => /panne/.test(l)));
});

test('roue, mode console : clavier à l\'écran en fenêtre modale (devant tout), vrai clavier accepté, liste à boutons directs', () => {
  const js = read('src/renderer/roue/omni.js'), css = read('src/renderer/roue/omni.css');
  assert.match(js, /mk\('dialog'\); box\.id = 'omni-kb'/);
  assert.match(js, /box\.showModal\(\)/);
  assert.match(js, /if \(document\.getElementById\('omni-kb'\) && kbType\(e\)\)/);
  assert.match(js, /rowKeys\(k\)\) return;/);
  for (const label of ['Modifier', 'Supprimer', 'Poids', 'Terminer', 'Part égale']) assert.ok(js.includes("'" + label + "'"), label);
  assert.match(css, /dialog#omni-kb \{[^}]*transform: none/);
  assert.match(css, /html\.omni-console\.omni-in-list \.omni-help \.omni-help-row/);
});
