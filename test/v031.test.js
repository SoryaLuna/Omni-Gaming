'use strict';
// 0.31.x : coin « Social » (chat Steam dans la fenêtre + applications des autres launchers) et branchements de la version.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');
const shops = require('../src/core/shops');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

async function make(extra, settings) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v031-'));
  const logs = []; const opened = [];
  const sfile = new JsonFile(path.join(dir, 'settings.json'), () => ({}));
  const svc = new Service(Object.assign({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: sfile,
    fetchImpl: async () => { throw new Error('pas de réseau'); },
    openExternal: async u => { opened.push(u); }, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, enrichDelayMs: 0, log: m => logs.push(m)
  }, extra || {}));
  await svc.init();
  Object.assign(svc.settings, settings || {});
  return { svc, logs, opened };
}

// ---------- Listes de pages sociales ----------

test('shops : la page sociale (chat Steam) et les applications sont à part des boutiques', () => {
  assert.deepStrictEqual(shops.SOCIAL.map(x => x.id), ['element', 'soc-steam'], '0.31.1 : plus de GOG, Xbox ni Rockstar ; 0.37 : Element avant le chat Steam');
  for (const x of shops.SOCIAL) {
    assert.ok(x.social === true && /^https:\/\//.test(x.home), x.id);
    if (x.id === 'soc-steam') assert.ok(/^persist:shop-steam$/.test(x.partition), x.id + ' partage la session de la boutique Steam');
    else assert.strictEqual(shops.partitionOf(x.id), 'persist:shop-' + x.id, x.id + ' a sa propre session');
    assert.ok(!shops.SHOPS.some(s => s.id === x.id), x.id + ' ne doit pas être une boutique (sessionkeeper, onglets Boutiques)');
    assert.ok(shops.HOSTS.includes(new URL(x.home).hostname), x.id + ' : l\'hôte est autorisé');
  }
  assert.ok(!shops.HOSTS.includes('account.xbox.com') && !shops.HOSTS.includes('socialclub.rockstargames.com'), 'plus d\'hôte social inutile');
  assert.strictEqual(shops.partitionOf('soc-steam'), 'persist:shop-steam');
  assert.strictEqual(shops.partitionOf('gog'), 'persist:shop-gog', 'les boutiques gardent leur session');
  assert.strictEqual(shops.partitionOf('discord'), 'persist:shop-discord');
  assert.strictEqual(shops.findShop('soc-steam').id, 'soc-steam');
  assert.strictEqual(shops.findShop('soc-gog'), null);
  assert.strictEqual(shops.findShop('nimporte'), null);
});

test('shops : « Autres launchers » : applications à ouvrir pour Epic, Ubisoft, EA, Battle.net (et Steam) ; GOG, Xbox, Rockstar « pas disponible » sans lien ; pas de Discord', () => {
  const apps = shops.SOCIAL_APPS;
  assert.deepStrictEqual(apps.filter(a => a.uri).map(a => a.launcher), ['Steam', 'Epic', 'Ubisoft', 'EA', 'Battle.net']);
  assert.deepStrictEqual(apps.filter(a => a.unavailable).map(a => a.launcher), ['GOG', 'Xbox', 'Rockstar']);
  assert.ok(!apps.some(a => /discord/i.test(a.launcher + a.label)), 'Discord a sa propre page : pas dans « Autres launchers »');
  for (const a of apps.filter(x => x.uri)) assert.ok(/^[a-z0-9.+-]+:\/\//.test(a.uri) && a.note.length > 20, a.launcher);
  for (const a of apps.filter(x => x.unavailable)) assert.ok(!a.uri && /pas disponible/i.test(a.note), a.launcher + ' : pas de lien, et la carte le dit');
});

test('shops : la page du chat Steam n\'accepte que le site prévu', () => {
  assert.strictEqual(shops.pageAllowed('soc-steam', 'https://steamcommunity.com/chat/'), true);
  assert.strictEqual(shops.pageAllowed('soc-steam', 'https://evil.example/steamcommunity.com'), false);
  assert.strictEqual(shops.pageAllowed('soc-steam', 'http://steamcommunity.com/chat/'), false, 'https seulement');
  assert.strictEqual(shops.pageAllowed('soc-xbox', 'https://account.xbox.com/fr-FR/social'), false, 'page retirée');
  assert.strictEqual(shops.shopUrl('soc-steam', '').length > 10, true);
});

test('les launchers dont le lien est ouvert par « socialApp » sont tous autorisés par Omni (liste des protocoles de lancement)', () => {
  const allowed = require('../src/core/library').LAUNCH_PROTOCOLS;
  for (const a of shops.SOCIAL_APPS.filter(x => x.uri)) assert.ok(allowed.includes(a.uri.split('//')[0]), a.launcher + ' : ' + a.uri.split('//')[0] + ' absent de LAUNCH_PROTOCOLS');
});

// ---------- État donné à l'interface ----------

test('getState : la page sociale et les applications sont envoyées (sans lien interne)', async () => {
  const { svc } = await make();
  const st = svc.getState();
  assert.deepStrictEqual(st.social.map(x => x.id), ['element', 'soc-steam']);
  assert.ok(st.social.every(x => !('home' in x) && !('partition' in x)));
  assert.deepStrictEqual(st.socialApps.map(x => [x.launcher, x.unavailable]), [['Steam', false], ['Epic', false], ['Ubisoft', false], ['EA', false], ['Battle.net', false], ['GOG', true], ['Xbox', true], ['Rockstar', true]]);
  assert.ok(st.socialApps.every(x => !('uri' in x)), 'l\'interface ne choisit jamais le lien ouvert');
  assert.ok(!st.shops.some(x => /^soc-/.test(x.id)), 'la page sociale n\'est pas dans les boutiques');
});

// ---------- Applications des launchers ----------

test('socialApp : n\'ouvre que les liens de la liste d\'Omni, un launcher à la fois ; un launcher « pas disponible » n\'ouvre rien', async () => {
  const { svc, opened } = await make();
  assert.strictEqual((await svc.socialApp('Epic')).ok, true);
  assert.strictEqual((await svc.socialApp('Steam')).ok, true);
  assert.deepStrictEqual(opened, ['com.epicgames.launcher://apps', 'steam://open/friends']);
  for (const bad of ['', 'Inconnu', 'steam://open/friends', 'javascript:alert(1)', null, undefined]) assert.strictEqual((await svc.socialApp(bad)).ok, false);
  for (const off of ['GOG', 'Xbox', 'Rockstar']) {
    const r = await svc.socialApp(off);
    assert.strictEqual(r.ok, false);
    assert.ok(/pas disponible/.test(r.message), r.message);
  }
  assert.strictEqual(opened.length, 2, 'rien d\'autre n\'a été ouvert');
});

test('socialApp : un lien qui ne s\'ouvre pas donne un message, pas une exception', async () => {
  const { svc } = await make({ openExternal: async () => { throw new Error('refusé'); } });
  const r = await svc.socialApp('Epic');
  assert.strictEqual(r.ok, false);
  assert.ok(/refusé/.test(r.message));
});

// 1.1.3 : la liste d'amis Steam, retirée en 0.31.1, est revenue à la demande de l'utilisateur, dans « Pour toi » (pas dans la page Social).
test('1.1.3 : la liste d\'amis Steam vit dans « Pour toi » : lecture seule par la méthode officielle ; l\'ancien « socialOpen » reste absent', () => {
  const all = read('src/main.js') + read('src/preload.js') + read('src/core/service.js') + read('src/renderer/app.js');
  assert.ok(!/socialOpen/.test(all), 'socialOpen devrait avoir disparu');
  assert.ok(/'steamFriends'/.test(read('src/preload.js')) && /on\('steamFriends'/.test(read('src/main.js')));
  const src = read('src/core/steamfriends.js');
  assert.ok(/GetFriendList/.test(src) && !/method:\s*'(POST|PUT|DELETE)'/.test(src), 'lecture seule');
});

// ---------- Branchements (main, preload, interface) ----------

test('main / preload : « socialApp » existe des deux côtés et la valeur reçue est vérifiée', () => {
  const m = read('src/main.js'); const p = read('src/preload.js');
  assert.ok(/'socialApp'/.test(p), 'absent du preload');
  assert.ok(/on\('socialApp'/.test(m), 'absent de main.js');
  assert.ok(/typeof launcher === 'string'/.test(m));
});

test('interface : Social est dans le menu du bureau et dans le menu du bas de la console (0.40) ; la page web utilise la zone des boutiques ; plus de liste d\'amis', () => {
  const a = read('src/renderer/app.js'); const c = read('src/renderer/console.js');
  assert.ok(/\['social', 'Social', 'users', 'view'\]/.test(a));
  assert.ok(/\['social', 'Social', 'users',[^\n]*A\.showView\('social'\)/.test(c));
  assert.ok(/v === 'social'/.test(a) && /view === 'social'\) renderSocial\(\)/.test(a));
  assert.ok(require('../src/shared/icons.js').has('users'), 'icône');
  const at = a.indexOf('function renderSocial()');
  const body = a.slice(at, a.indexOf("Cadence des animations d'Omni Gaming", at));
  // 1.4.4 (maquettes de la 2.0 validées) : au bureau, « Amis Steam » est un onglet ; la liste reste dessinée par extras.js.
  assert.ok(!/fr-row|steamFriends/i.test(body), 'la page Social ne construit pas elle-même la liste d\'amis');
  assert.ok(/renderSection\('friends', native\)/.test(body));
  assert.ok(/social-keyboard-note/.test(body) && /S\.console/.test(body) && /il faut un clavier/.test(body), 'mention du clavier en mode console');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(body), 'pas de HTML construit dans la page Social');
});

test('shop-view : une page sociale partage la session de sa boutique, sans second bloqueur de publicités, et les réglages de session ne sont posés qu\'une fois', () => {
  const v = read('src/shop-view.js');
  assert.ok(/shops\.partitionOf\(id\)/.test(v));
  assert.ok(/configuredSessions = new WeakSet\(\)/.test(v) && /configuredSessions\.has\(ses\)/.test(v));
  assert.ok(/!shop\.social/.test(v));
  const ids = shops.SOCIAL.map(x => x.id);
  assert.ok(ids.every(i => shops.findShop(i)));
});

test('Discord : le script de préparation est branché (préchargement) et livré avec le programme', () => {
  const m = read('src/main.js');
  assert.ok(/discordPreload: path\.join\(__dirname, 'discord-preload\.js'\)/.test(m));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'discord-preload.js')));
  const pkg = JSON.parse(read('package.json'));
  assert.ok((pkg.build && pkg.build.files || []).some(f => /src\/\*\*/.test(f)), 'src/** est dans le paquet');
  const pre = read('src/discord-preload.js');
  assert.ok(/discord\.com/.test(pre) && /outerWidth/.test(pre) && /getDisplayMedia/.test(pre));
  assert.ok(!/localStorage|document\.cookie/.test(pre.replace(/\/\/.*$/gm, '')), 'le préchargement ne lit ni stockage ni cookies');
});

test('lanceur (sessionkeeper) : les pages sociales ne sont pas visitées en cachette', () => {
  const m = read('src/main.js');
  const at = m.indexOf('targetsFor(shopsCore.SHOPS');
  assert.ok(at > 0);
  assert.ok(!/SOCIAL/.test(m.slice(at, at + 600)));
});
