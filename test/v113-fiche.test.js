'use strict';
// 1.1.3 : suivi, jaquette choisie, options de lancement Linux, actualités et compatibilité, sauvegarde de ces choix.
const test = require('node:test');
const assert = require('node:assert');
const lib = require('../src/core/library');
const F = require('../src/shared/filter');
const linuxrun = require('../src/core/linuxrun');
const info = require('../src/core/gameinfo');

const fresh = () => { const L = { games: [] }; const r = lib.upsert(L, { title: 'Portal 2', launcher: 'GOG', externalId: '12' }, '2026-12-22T00:00:00Z'); return { L, g: r.game }; };

test('suivi et jaquette : seules les valeurs prévues sont gardées', () => {
  const { L, g } = fresh();
  lib.updateGame(L, g.id, { status: 'done', customCover: 'data:image/jpeg;base64,AAAA' });
  assert.strictEqual(g.status, 'done');
  assert.strictEqual(g.customCover, 'data:image/jpeg;base64,AAAA');
  lib.updateGame(L, g.id, { status: 'n\'importe quoi', customCover: 'https://exemple.test/x.jpg' });
  assert.ok(!('status' in g));
  assert.ok(!('customCover' in g));
});

test('filtre « Suivi »', () => {
  const { L, g } = fresh();
  const f = Object.assign(F.blankFilter(), { statuses: ['playing'] });
  assert.strictEqual(F.matches(g, f), false);
  lib.updateGame(L, g.id, { status: 'playing' });
  assert.strictEqual(F.matches(g, f), true);
  assert.strictEqual(F.activeCount(f), 1);
});

test('options de lancement : variables simples seulement, arguments avec guillemets', () => {
  assert.deepStrictEqual(linuxrun.userEnv('PROTON_USE_WINED3D=1 DXVK_HUD="fps gpu" PATH=/tmp LD_PRELOAD=x.so WINEPREFIX=/x ; rm'), { PROTON_USE_WINED3D: '1', DXVK_HUD: 'fps gpu' });
  assert.deepStrictEqual(linuxrun.userArgs('-windowed -name "Le Joueur"'), ['-windowed', '-name', 'Le Joueur']);
  const { L, g } = fresh();
  lib.updateSource(L, g.id, 0, { env: ' A=1 ' });
  assert.strictEqual(g.sources[0].env, 'A=1');
  lib.updateSource(L, g.id, 0, { env: '' });
  assert.ok(!('env' in g.sources[0]));
});

test('actualités et compatibilité : seul le numéro Steam part, les réponses douteuses sont ignorées', async () => {
  const asked = [];
  const fake = async url => {
    asked.push(url);
    const body = url.includes('ISteamNews') ? { appnews: { newsitems: [{ title: 'Mise à jour', url: 'https://exemple.test/a', date: 1700000000 }, { title: 'x', url: 'javascript:alert(1)' }] } }
      : url.includes('protondb') ? { tier: 'gold', total: 12 } : { results: { resolved_category: 3 } };
    return { ok: true, json: async () => body };
  };
  const v = await info.gameExtras('620', fake, 0);
  assert.strictEqual(v.news.length, 1);
  assert.deepStrictEqual(v.proton, { tier: 'gold', total: 12 });
  assert.strictEqual(v.deck, 3);
  assert.ok(asked.every(u => u.includes('620')));
  assert.strictEqual(info.parseProton({ tier: 'autre' }), null);
  assert.strictEqual((await info.gameExtras('../x', fake)).appid, '');
});

test('2.0.1 : actualités en français, l\'anglais sinon ; seules les adresses https passent', async () => {
  const rss = titre => '<rss><channel><item><title><![CDATA[' + titre + ']]></title><link><![CDATA[https://store.steampowered.com/news/app/621/view/1]]></link><pubDate>Fri, 11 Dec 2026 15:00:00 +0000</pubDate></item>'
    + '<item><title>A &amp; B &#233;</title><link>https://store.steampowered.com/x</link><pubDate>n\'importe quoi</pubDate></item><item><title>piège</title><link>javascript:alert(1)</link></item></channel></rss>';
  const asked = [];
  const fake = async url => { asked.push(url); return { ok: true, text: async () => (url.includes('l=french') ? rss('Bienvenue') : url.includes('l=english') ? rss('Welcome') : ''), json: async () => null }; };
  const fr = await info.gameExtras('621', fake, 0, 'fr');
  assert.deepStrictEqual(fr.news.map(n => [n.title, n.date]), [['Bienvenue', '2026-12-11'], ['A & B é', '']]);
  assert.strictEqual((await info.gameExtras('621', fake, 0, 'en')).news[0].title, 'Welcome', 'gardé à part pour chaque langue');
  assert.ok(!asked.some(u => u.includes('ISteamNews')), 'l\'API n\'est demandée que sans flux');
  const seulementAnglais = async url => ({ ok: !url.includes('l=french'), text: async () => rss('Only English'), json: async () => null });
  assert.strictEqual((await info.gameExtras('622', seulementAnglais, 0, 'fr')).news[0].title, 'Only English');
});

test('le suivi et la jaquette sont dans la sauvegarde', () => {
  const backup = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'core', 'backup.js'), 'utf8');
  assert.ok(backup.includes('userExtras(g)'));
  assert.ok(backup.includes('s.env'));
});
