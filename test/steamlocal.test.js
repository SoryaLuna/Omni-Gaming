'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const sl = require('../src/core/steamlocal');

const LOCALCONFIG = `"UserLocalConfigStore"
{
	"Software"
	{
		"Valve"
		{
			"Steam"
			{
				"apps"
				{
					"1145360" { "LastPlayed" "1700000000" "Playtime" "6000" }
					"220" { "LastPlayed" "1690000000" }
					"570" { "Playtime" "30" }
					"480" { "Cloud" "1" }
					"abc" { "LastPlayed" "1" }
				}
			}
		}
	}
}`;

test('Steam local : localconfig.vdf donne la dernière partie et le temps de jeu de chaque jeu lancé sur ce PC', () => {
  const s = sl.parseLocalConfig(LOCALCONFIG);
  assert.deepStrictEqual(Object.keys(s).sort(), ['1145360', '220', '570']);
  assert.deepStrictEqual(s['1145360'], { lastPlayed: new Date(1700000000 * 1000).toISOString(), hours: 100 });
  assert.deepStrictEqual(s['220'], { lastPlayed: new Date(1690000000 * 1000).toISOString(), hours: 0 });
  assert.deepStrictEqual(s['570'], { lastPlayed: '', hours: 0.5 });
  assert.deepStrictEqual(sl.parseLocalConfig('n\'importe quoi'), {});
  assert.deepStrictEqual(sl.parseLocalConfig(LOCALCONFIG.replace(/"apps"/, '"Apps"').replace('"Software"', '"software"')), s, 'casse indifférente');
});

test('Steam local : loginusers.vdf donne le compte utilisé sur ce PC ; identifiant de compte', () => {
  const t = `"users" { "76561198000000001" { "AccountName" "alice" "PersonaName" "Alice" "MostRecent" "0" "Timestamp" "1600000000" }
    "76561198000000002" { "AccountName" "bob" "PersonaName" "Bob" "MostRecent" "1" "Timestamp" "1500000000" } "pasunid" { "AccountName" "x" } }`;
  const u = sl.parseLoginUsers(t);
  assert.strictEqual(u.mostRecent, '76561198000000002');
  assert.deepStrictEqual(u.users.map(x => x.account), ['bob', 'alice']);
  assert.strictEqual(sl.accountId('76561198000000002'), '39734274');
  assert.strictEqual(sl.accountId('pas un id'), '');
});

test('Steam local : lecture du compte du PC (dossier userdata du bon compte), jamais un autre compte', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-sl-'));
  await fsp.mkdir(path.join(dir, 'config'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'config', 'loginusers.vdf'), '"users" { "76561198000000002" { "AccountName" "bob" "MostRecent" "1" } }');
  for (const [acc, hrs] of [['39734274', 6000], ['12345', 600]]) {
    await fsp.mkdir(path.join(dir, 'userdata', acc, 'config'), { recursive: true });
    await fsp.writeFile(path.join(dir, 'userdata', acc, 'config', 'localconfig.vdf'), LOCALCONFIG.replace('"6000"', '"' + hrs + '"'));
  }
  const r = await sl.readLocalStats(dir);
  assert.strictEqual(r.steamId, '76561198000000002');
  assert.strictEqual(r.stats['1145360'].hours, 100, 'le compte du PC (6000 min), pas l\'autre');
  const other = await sl.readLocalStats(dir, { steamId: '76561190000000000' });
  assert.deepStrictEqual(other.stats, {}, 'compte demandé absent : rien');
  assert.deepStrictEqual((await sl.readLocalStats(path.join(dir, 'inexistant'))).stats, {});
  assert.deepStrictEqual((await sl.readLocalStats('')).stats, {});
});

const { buildAppInfo } = require('./helpers/appinfo');

const HADES = { appid: 1145360, common: { name: 'Hades', type: 'Game', steam_release_date: 1600000000, controller_support: 'full', associations: { 0: { type: 'developer', name: 'Supergiant Games' }, 1: { type: 'publisher', name: 'Supergiant Games' } }, category: { category_2: 1, category_28: 1, category_9: 0 } } };
const DOTA = { appid: 570, common: { name: 'Dota 2', type: 'Game' } };

test('Steam local : appinfo.vdf (versions 28 et 29) → nom, date de sortie, studio, éditeur, manette', () => {
  for (const v of [0x28, 0x29]) {
    const buf = buildAppInfo(v, { 1145360: HADES, 570: DOTA });
    const r = sl.parseAppInfo(buf);
    assert.deepStrictEqual(r['1145360'], { name: 'Hades', type: 'game', releaseDate: '2020-09-13', controller: 'full', developers: ['Supergiant Games'], publishers: ['Supergiant Games'], categoryIds: [2, 28] }, 'v' + v.toString(16));
    assert.deepStrictEqual(r['570'], { name: 'Dota 2', type: 'game' });
    // seuls les jeux demandés sont décodés
    assert.deepStrictEqual(Object.keys(sl.parseAppInfo(buf, new Set(['570']))), ['570']);
  }
});

test('Steam local : appinfo.vdf illisible → erreur claire, jamais de plantage', () => {
  assert.throws(() => sl.parseAppInfo(Buffer.from('trop court')), /trop court/);
  const bad = Buffer.alloc(32); bad.writeUInt32LE(0x07564433);
  assert.throws(() => sl.parseAppInfo(bad), /version/);
  const buf = buildAppInfo(0x28, { 1145360: HADES });
  assert.throws(() => sl.parseAppInfo(buf.subarray(0, buf.length - 40)), /tronquée/);
  // une entrée corrompue est sautée, les autres restent lues
  const two = buildAppInfo(0x28, { 1145360: HADES, 570: DOTA });
  const idx = two.indexOf(Buffer.from('Hades'));
  two[idx - 2] = 0x63;   // type de valeur inconnu devant le nom
  const r = sl.parseAppInfo(two);
  assert.ok(r['570'] && r['570'].name === 'Dota 2');
});

test('Steam local : appinfo.vdf lu depuis le dossier de Steam, énorme fichier refusé', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-ai-'));
  await fsp.mkdir(path.join(dir, 'appcache'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'appcache', 'appinfo.vdf'), buildAppInfo(0x29, { 1145360: HADES }));
  assert.strictEqual((await sl.readAppInfo(dir, new Set(['1145360'])))['1145360'].name, 'Hades');
  await assert.rejects(sl.readAppInfo(dir, null, { fs: { stat: async () => ({ size: 700 * 1024 * 1024 }), readFile: async () => Buffer.alloc(0) } }), /trop gros/);
  assert.deepStrictEqual(await sl.readAppInfo('', null), {});
});
