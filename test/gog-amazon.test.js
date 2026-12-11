'use strict';
// GOG (gogdl) et Amazon (Nile) : adresses de connexion, lecture des bibliothèques, commandes exactes, secrets jamais journalisés.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const gog = require('../src/core/gog');
const amazon = require('../src/core/amazon');
const shops = require('../src/core/shops');
const lib = require('../src/core/library');

async function tmp() { return fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-ga-')); }
const TOOL = async () => ({ ok: true, path: '/outils/outil' });
const CODE = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';

// ---------- GOG ----------

test('GOG : le code n\'est lu que dans l\'adresse de fin de connexion officielle', () => {
  assert.strictEqual(gog.codeFromUrl('https://embed.gog.com/on_login_success?origin=client&code=' + CODE), CODE);
  assert.strictEqual(gog.codeFromUrl('http://embed.gog.com/on_login_success?code=' + CODE), '', 'pas en http');
  assert.strictEqual(gog.codeFromUrl('https://evil.example/on_login_success?code=' + CODE), '', 'pas un autre site');
  assert.strictEqual(gog.codeFromUrl('https://embed.gog.com/autre?code=' + CODE), '');
  assert.strictEqual(gog.codeFromUrl('https://embed.gog.com/on_login_success?code=court'), '');
  assert.strictEqual(gog.codeFromUrl('https://embed.gog.com/on_login_success?code=' + encodeURIComponent('a b;rm -rf /' + 'x'.repeat(20))), '');
  assert.strictEqual(gog.codeFromUrl('n\'importe quoi'), '');
  const u = new URL(gog.LOGIN_URL);
  assert.strictEqual(u.protocol + '//' + u.host, 'https://auth.gog.com');
});

test('GOG : gogdl reçoit le code sans shell ; ni le code ni le jeton ne vont dans le journal', async () => {
  const dir = await tmp();
  const calls = [];
  const logs = [];
  const mk = (code, stdout, stderr) => gog.createGogdl({
    resolveTool: TOOL, authFile: path.join(dir, 'gog', 'auth.json'), log: m => logs.push(m),
    exec: async (file, args, opts) => { calls.push({ file, args, env: opts.env }); return { code, stdout, stderr: stderr || '' }; }
  });
  const ok = JSON.stringify({ access_token: 'SECRET-TOKEN', user_id: '123456', refresh_token: 'R' });
  const g = mk(0, 'avertissement\n' + ok + '\n');
  const c = await g.auth(CODE);
  assert.deepStrictEqual(c, { accessToken: 'SECRET-TOKEN', userId: '123456' });
  assert.deepStrictEqual(calls[0].args, ['--auth-config-path', path.join(dir, 'gog', 'auth.json'), 'auth', '--code=' + CODE]);
  assert.strictEqual(calls[0].file, '/outils/outil');
  assert.strictEqual(calls[0].env.PYTHONIOENCODING, 'utf-8');

  await assert.rejects(() => g.auth('a b; rm -rf /'), /invalide/);
  await assert.rejects(() => g.auth('--code'), /invalide/);
  assert.strictEqual(calls.length, 1, 'un code invalide ne lance rien');

  const bad = mk(1, '', 'Traceback code=' + CODE + ' token=SECRET-TOKEN');
  await assert.rejects(() => bad.auth(CODE), e => e.code === 'auth');
  assert.ok(logs.length >= 1);
  assert.ok(!logs.join('\n').includes(CODE) && !logs.join('\n').includes('SECRET-TOKEN'), 'secrets absents du journal');

  assert.deepStrictEqual(await mk(0, 'null\n').status(), { loggedIn: false, userId: '' });
  assert.deepStrictEqual(await mk(0, ok + '\n').status(), { loggedIn: true, userId: '123456' });
  assert.strictEqual(await mk(0, 'null').credentials(), null);
  await fsp.mkdir(path.join(dir, 'gog'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'gog', 'auth.json'), '{}');
  await g.logout();
  await assert.rejects(() => fsp.access(path.join(dir, 'gog', 'auth.json')));

  const none = gog.createGogdl({ resolveTool: async () => ({ ok: false }), authFile: path.join(dir, 'x.json'), exec: async () => { throw new Error('ne doit pas être appelé'); } });
  await assert.rejects(() => none.status(), e => e.code === 'notool');
});

test('GOG : liste des jeux (pages, doublons, images https seulement)', () => {
  const r = gog.parseFilteredProducts({
    totalPages: 3,
    products: [
      { id: 1207658930, title: ' The Witcher ', slug: 'the_witcher', image: '//images.gog-statics.com/abc' },
      { id: 1207658930, title: 'Doublon', slug: 'x', image: '' },
      { id: 'pas-un-nombre', title: 'Piège' },
      { id: 5, title: '' },
      { id: 7, title: 'Sans image', slug: 'bad slug!', image: 'http://insecure.example/i' }
    ]
  });
  assert.strictEqual(r.totalPages, 3);
  assert.strictEqual(r.products.length, 3);
  assert.deepStrictEqual(r.products[0], {
    id: '1207658930', title: 'The Witcher', slug: 'the_witcher',
    cover: 'https://images.gog-statics.com/abc.jpg', coverFallback: 'https://images.gog-statics.com/abc_product_card_v2_mobile_slider_639.jpg',
    storeUrl: 'https://www.gog.com/game/the_witcher'
  });
  assert.strictEqual(r.products[2].cover, '');
  assert.strictEqual(r.products[2].storeUrl, '');
  assert.deepStrictEqual(gog.parseFilteredProducts(null), { products: [], totalPages: 1 });
});

function fakeFetch(routes, seen) {
  return async (url, opts) => {
    seen.push({ url, auth: opts && opts.headers && opts.headers.Authorization });
    for (const [prefix, answer] of routes) {
      if (url.startsWith(prefix)) {
        const a = typeof answer === 'function' ? answer(url) : answer;
        return { ok: a.status === undefined || a.status < 400, status: a.status || 200, json: async () => a.body };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test('GOG : toutes les pages sont lues avec le jeton ; 401 = reconnexion demandée', async () => {
  const seen = [];
  const f = fakeFetch([['https://embed.gog.com/account/getFilteredProducts', u => {
    const page = Number(new URL(u).searchParams.get('page'));
    return { body: { totalPages: 2, products: [{ id: page * 10, title: 'Jeu ' + page, slug: 'jeu_' + page }] } };
  }]], seen);
  const r = await gog.fetchOwned({ accessToken: 'T0K', fetchImpl: f, sleep: async () => {} });
  assert.deepStrictEqual(r.games.map(g => g.title), ['Jeu 1', 'Jeu 2']);
  assert.strictEqual(r.via, 'liste');
  assert.ok(seen.every(x => x.auth === 'Bearer T0K'));

  await assert.rejects(() => gog.fetchOwned({ accessToken: 'x', fetchImpl: fakeFetch([['https://', { status: 401, body: {} }]], []), sleep: async () => {} }), e => e.code === 'login');
});

test('GOG : si la liste complète échoue, repli sur les identifiants possédés', async () => {
  const seen = [];
  const logs = [];
  const f = fakeFetch([
    ['https://embed.gog.com/account/getFilteredProducts', { status: 500, body: {} }],
    ['https://embed.gog.com/user/data/games', { body: { owned: [10, '20', 'bizarre', 30] } }],
    ['https://api.gog.com/products/10', { body: { title: 'Dix' } }],
    ['https://api.gog.com/products/20', { body: { title: 'Vingt' } }],
    ['https://api.gog.com/products/30', { status: 404, body: {} }]
  ], seen);
  const r = await gog.fetchOwned({ accessToken: 't', fetchImpl: f, sleep: async () => {}, log: m => logs.push(m) });
  assert.strictEqual(r.via, 'identifiants');
  assert.deepStrictEqual(r.games.map(g => g.id + ':' + g.title), ['10:Dix', '20:Vingt']);
  assert.ok(logs.some(l => /liste complète indisponible/.test(l)));
});

// ---------- Amazon ----------

test('Amazon : le code n\'est lu que sur un site Amazon en https', () => {
  assert.strictEqual(amazon.codeFromUrl('https://www.amazon.com/?openid.oa2.authorization_code=ANabc123xyz_-'), 'ANabc123xyz_-');
  assert.strictEqual(amazon.codeFromUrl('https://www.amazon.fr/?openid.oa2.authorization_code=ANabc123xyz'), 'ANabc123xyz');
  assert.strictEqual(amazon.codeFromUrl('http://www.amazon.com/?openid.oa2.authorization_code=ANabc123xyz'), '');
  assert.strictEqual(amazon.codeFromUrl('https://amazon.evil.example/?openid.oa2.authorization_code=ANabc123xyz'), '');
  assert.strictEqual(amazon.codeFromUrl('https://www.amazon.com/?openid.oa2.authorization_code=' + encodeURIComponent('a b;c')), '');
  assert.strictEqual(amazon.codeFromUrl('https://www.amazon.com/ap/signin'), '');
});

const LOGIN_JSON = {
  client_id: 'a'.repeat(40), code_verifier: 'V'.repeat(43), serial: 'ab12'.repeat(8),
  url: 'https://www.amazon.com/ap/signin?openid.oa2.client_id=device%3Aabc'
};

test('Amazon : données de connexion de Nile vérifiées avant usage', () => {
  assert.deepStrictEqual(amazon.parseLoginData(LOGIN_JSON), { url: LOGIN_JSON.url, clientId: LOGIN_JSON.client_id, codeVerifier: LOGIN_JSON.code_verifier, serial: LOGIN_JSON.serial });
  assert.strictEqual(amazon.parseLoginData(Object.assign({}, LOGIN_JSON, { url: 'https://evil.example/ap/signin' })), null);
  assert.strictEqual(amazon.parseLoginData(Object.assign({}, LOGIN_JSON, { url: 'http://www.amazon.com/ap/signin' })), null);
  assert.strictEqual(amazon.parseLoginData(Object.assign({}, LOGIN_JSON, { client_id: 'x; rm' })), null);
  assert.strictEqual(amazon.parseLoginData(Object.assign({}, LOGIN_JSON, { serial: '' })), null);
  assert.strictEqual(amazon.parseLoginData(null), null);
});

test('Amazon : lecture tolérante de library.json', () => {
  const r = amazon.parseLibrary([
    { id: 'amzn1.adg.product.AAA', product: { id: 'amzn1.adg.product.AAA', title: 'Jeu A', productDetail: { iconUrl: 'https://m.media-amazon.com/a.png', details: { developer: 'Studio', publisher: 'Edit', releaseDate: '2020-05-01T00:00:00Z', genres: ['Action'] } } } },
    { product: { id: 'amzn1.adg.product.BBB', title: 'Jeu B', productDetail: { iconUrl: 'http://pas-https/b.png' } } },
    { id: 'amzn1.adg.product.CCC', product: {} },
    { id: 'avec espace', product: { title: 'Mauvais id' } },
    null
  ]);
  assert.strictEqual(r.total, 5);
  assert.strictEqual(r.skipped, 3);
  assert.deepStrictEqual(r.games[0], {
    id: 'amzn1.adg.product.AAA', title: 'Jeu A', cover: 'https://m.media-amazon.com/a.png',
    developers: ['Studio'], publishers: ['Edit'], releaseDate: '2020-05-01', genres: ['Action']
  });
  assert.strictEqual(r.games[1].cover, '');
  assert.deepStrictEqual(amazon.parseLibrary({}), { games: [], skipped: 0, total: 0 });
  assert.deepStrictEqual(amazon.parseInstalled([{ id: 'x', path: 'D:\\g' }, { id: 'y' }]), [{ id: 'x', installPath: 'D:\\g' }]);
});

test('Amazon : commandes exactes de Nile, connexion en deux étapes, bibliothèque lue', async () => {
  const dir = await tmp();
  const calls = [];
  const logs = [];
  let loggedIn = false;
  const exec = async (file, args, opts) => {
    calls.push({ args, config: opts.env.NILE_CONFIG_PATH });
    const cmd = args[0] + (args[1] ? ' ' + args[1] : '');
    if (cmd === 'auth --login') return { code: 0, stdout: JSON.stringify(LOGIN_JSON) + '\n', stderr: '' };
    if (cmd.startsWith('register --code')) { loggedIn = true; return { code: 0, stdout: '', stderr: '' }; }
    if (cmd === 'auth --status') return { code: 0, stdout: JSON.stringify({ Username: 'Moi', LoggedIn: loggedIn }) + '\n', stderr: '' };
    if (cmd === 'library sync') {
      await fsp.mkdir(path.join(dir, 'nile'), { recursive: true });
      await fsp.writeFile(path.join(dir, 'nile', 'library.json'), JSON.stringify([{ id: 'g1', product: { id: 'g1', title: 'Jeu Un' } }]));
      return { code: 0, stdout: '', stderr: '' };
    }
    if (cmd === 'auth --logout') { loggedIn = false; return { code: 0, stdout: '', stderr: '' }; }
    return { code: 2, stdout: '', stderr: 'commande inconnue' };
  };
  const n = amazon.createNile({ resolveTool: TOOL, configDir: dir, exec, log: m => logs.push(m) });
  assert.deepStrictEqual(await n.status(), { loggedIn: false, account: '' });
  const data = await n.prepareLogin();
  assert.deepStrictEqual(calls.at(-1).args, ['auth', '--login', '--non-interactive']);
  assert.strictEqual(calls.at(-1).config, dir);
  const st = await n.register(data, 'ANabc123xyz');
  assert.deepStrictEqual(st, { loggedIn: true, account: 'Moi' });
  const reg = calls.find(c => c.args[0] === 'register');
  assert.deepStrictEqual(reg.args, ['register', '--code=ANabc123xyz', '--client-id=' + LOGIN_JSON.client_id, '--code-verifier=' + LOGIN_JSON.code_verifier, '--serial=' + LOGIN_JSON.serial]);
  await assert.rejects(() => n.register(data, 'a b'), e => e.code === 'auth');
  await assert.rejects(() => n.register(Object.assign({}, data, { serial: '--x' }), 'ANabc123xyz'), e => e.code === 'auth');
  assert.deepStrictEqual((await n.listOwned()).map(g => g.title), ['Jeu Un']);
  assert.deepStrictEqual(await n.installed(), []);
  await n.logout();
  assert.strictEqual((await n.status()).loggedIn, false);
});

test('Amazon : refus du code ou session expirée = messages clairs, rien de secret dans le journal', async () => {
  const dir = await tmp();
  const logs = [];
  const n = amazon.createNile({
    resolveTool: TOOL, configDir: dir, log: m => logs.push(m),
    exec: async (file, args) => {
      if (args[0] === 'register') return { code: 1, stdout: '', stderr: 'erreur réseau' };
      if (args[0] === 'auth') return { code: 0, stdout: JSON.stringify({ LoggedIn: false }), stderr: '' };
      return { code: 1, stdout: '', stderr: 'ERROR [CLI]: User not logged in' };
    }
  });
  await assert.rejects(() => n.register(amazon.parseLoginData(LOGIN_JSON), 'ANsecretcode123'), e => e.code === 'auth' && /refusé/.test(e.message));
  await assert.rejects(() => n.listOwned(), e => e.code === 'login');
  assert.ok(!logs.join('\n').includes('ANsecretcode123'));
});

// ---------- Boutiques ----------

test('Boutiques : adresses officielles, recherche encodée, inconnue refusée', () => {
  assert.strictEqual(shops.shopUrl('steam', 'Half-Life 2'), 'https://store.steampowered.com/search/?term=Half-Life%202');
  assert.strictEqual(shops.shopUrl('steam', '  '), 'https://store.steampowered.com/');
  assert.strictEqual(shops.shopUrl('ea', 'fifa'), 'https://www.ea.com/fr-fr/games', 'sans recherche : page d\'accueil');
  assert.strictEqual(shops.shopUrl('gog', 'a&b=c#d'), 'https://www.gog.com/fr/games?query=a%26b%3Dc%23d');
  assert.strictEqual(shops.shopUrl('inconnue'), '');
  assert.strictEqual(shops.shopUrl('__proto__'), '');
  for (const s of shops.SHOPS) {
    for (const u of [s.home, s.search].filter(Boolean)) assert.strictEqual(new URL(u).protocol, 'https:');
  }
});

test('Lancement : protocole Amazon autorisé, boutique GOG autorisée', () => {
  assert.ok(lib.LAUNCH_PROTOCOLS.includes('amazon-games:'));
  assert.ok(lib.STORE_HOSTS.includes('www.gog.com'));
  assert.deepStrictEqual(lib.launchCommand({ launcher: 'Amazon', externalId: 'g1', installed: false, launchUri: 'amazon-games://play/g1', installUri: 'amazon-games://play/g1' }, 'install'), { type: 'uri', uri: 'amazon-games://play/g1' });
  assert.deepStrictEqual(lib.launchCommand({ launcher: 'GOG', externalId: '1', installed: false, installUri: 'goggalaxy://openGameView/1' }, 'install'), { type: 'uri', uri: 'goggalaxy://openGameView/1' });
  assert.strictEqual(lib.launchCommand({ launcher: 'Amazon', launchUri: 'javascript:alert(1)' }, 'launch'), null);
  assert.strictEqual(lib.storePage({ launcher: 'GOG', storeUrl: 'https://www.gog.com/game/the_witcher' }), 'https://www.gog.com/game/the_witcher');
  assert.strictEqual(lib.storePage({ launcher: 'GOG', storeUrl: 'https://evil.example/game/x' }), null);
});
