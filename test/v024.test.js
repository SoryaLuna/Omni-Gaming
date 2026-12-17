'use strict';
// Nouveautés de la 0.24 : lien partenaire Instant Gaming, page d'un jeu dans les boutiques, « Pour toi », sagas et collections alphabétiques,
// densité de la grille, succès en français.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const F = require('../src/shared/filter');
const shops = require('../src/core/shops');
const ad = require('../src/core/adblock');

// ---------- Instant Gaming : « ?igr=SoryaLuna » à la fin de chaque page ----------

test('lien partenaire : ajouté à la fin de chaque adresse d\'Instant Gaming, jamais ailleurs, jamais deux fois', () => {
  const w = shops.withAffiliate;
  assert.strictEqual(w('https://www.instant-gaming.com/'), 'https://www.instant-gaming.com/?igr=SoryaLuna');
  assert.strictEqual(w('https://www.instant-gaming.com/fr/123-acheter-hades/'), 'https://www.instant-gaming.com/fr/123-acheter-hades/?igr=SoryaLuna');
  assert.strictEqual(w('https://www.instant-gaming.com/fr/rechercher/?q=zelda'), 'https://www.instant-gaming.com/fr/rechercher/?q=zelda&igr=SoryaLuna');
  assert.strictEqual(w('https://www.instant-gaming.com/fr/x/#avis'), 'https://www.instant-gaming.com/fr/x/?igr=SoryaLuna#avis', 'avant l\'ancre');
  assert.strictEqual(w('https://instant-gaming.com/fr/x/'), 'https://instant-gaming.com/fr/x/?igr=SoryaLuna');
  // déjà présent : rien ne change (le nôtre, ou celui de quelqu'un d'autre — on n'écrase jamais un identifiant)
  assert.strictEqual(w('https://www.instant-gaming.com/fr/x/?igr=SoryaLuna'), 'https://www.instant-gaming.com/fr/x/?igr=SoryaLuna');
  assert.strictEqual(w('https://www.instant-gaming.com/fr/x/?igr=Autre&a=1'), 'https://www.instant-gaming.com/fr/x/?igr=Autre&a=1');
  // autres sites, http, adresses invalides : intacts
  assert.strictEqual(w('https://store.steampowered.com/app/220'), 'https://store.steampowered.com/app/220');
  assert.strictEqual(w('http://www.instant-gaming.com/x'), 'http://www.instant-gaming.com/x');
  assert.strictEqual(w('https://www.instant-gaming.com.evil.example/x'), 'https://www.instant-gaming.com.evil.example/x');
  assert.strictEqual(w('pas une adresse'), 'pas une adresse');
  // et par la fonction qui construit l'adresse d'une boutique
  assert.strictEqual(shops.shopUrl('instant', ''), 'https://www.instant-gaming.com/?igr=SoryaLuna');
  assert.strictEqual(shops.shopUrl('instant', 'Hollow Knight'), 'https://www.instant-gaming.com/fr/rechercher/?q=Hollow%20Knight&igr=SoryaLuna');
  assert.strictEqual(shops.shopUrl('steam', 'Hollow Knight'), 'https://store.steampowered.com/search/?term=Hollow%20Knight');
});

test('lien partenaire : la requête d\'une page principale en GET est redirigée vers l\'adresse avec le lien ; images, scripts et formulaires jamais', () => {
  let handler;
  const ses = { webRequest: { onBeforeRequest(_f, fn) { handler = fn; } } };
  ad.attach(ses, { enabled: () => false, isTarget: id => id === 5, ownHosts: shops.HOSTS, rewrite: shops.withAffiliate });
  const run = (d) => { let r; handler(d, x => { r = x; }); return r; };
  assert.deepStrictEqual(run({ url: 'https://www.instant-gaming.com/fr/9-x/', resourceType: 'mainFrame', method: 'GET', webContentsId: 5 }), { redirectURL: 'https://www.instant-gaming.com/fr/9-x/?igr=SoryaLuna' });
  assert.deepStrictEqual(run({ url: 'https://www.instant-gaming.com/fr/9-x/?igr=SoryaLuna', resourceType: 'mainFrame', method: 'GET', webContentsId: 5 }), { cancel: false }, 'déjà bon : pas de boucle');
  assert.deepStrictEqual(run({ url: 'https://www.instant-gaming.com/fr/9-x/', resourceType: 'image', method: 'GET', webContentsId: 5 }), { cancel: false });
  assert.deepStrictEqual(run({ url: 'https://www.instant-gaming.com/fr/9-x/', resourceType: 'mainFrame', method: 'POST', webContentsId: 5 }), { cancel: false }, 'un formulaire envoyé n\'est pas réécrit');
  assert.deepStrictEqual(run({ url: 'https://www.instant-gaming.com/fr/9-x/', resourceType: 'mainFrame', method: 'GET', webContentsId: 6 }), { cancel: false }, 'autre fenêtre : intacte');
});

// ---------- Page d'un jeu dans l'onglet Boutiques ----------

test('page d\'un jeu : acceptée seulement en https sur le site de la boutique concernée', () => {
  assert.strictEqual(shops.pageAllowed('steam', 'https://store.steampowered.com/app/227300'), true);
  assert.strictEqual(shops.pageAllowed('epic', 'https://store.epicgames.com/fr/p/rocket-league'), true);
  assert.strictEqual(shops.pageAllowed('gog', 'https://www.gog.com/game/hades'), true);
  assert.strictEqual(shops.pageAllowed('steam', 'https://store.epicgames.com/fr/p/x'), false, 'autre boutique');
  assert.strictEqual(shops.pageAllowed('steam', 'http://store.steampowered.com/app/1'), false, 'pas https');
  assert.strictEqual(shops.pageAllowed('steam', 'https://store.steampowered.com.evil.example/app/1'), false);
  assert.strictEqual(shops.pageAllowed('steam', 'javascript:alert(1)'), false);
  assert.strictEqual(shops.pageAllowed('discord', 'https://discord.com/app'), false, 'pas une boutique de jeux');
  assert.strictEqual(shops.pageAllowed('inconnue', 'https://store.steampowered.com/'), false);
});

test('Rockstar a son onglet ; Discord n\'a plus d\'accès rapides', () => {
  assert.ok(shops.SHOPS.some(s => s.id === 'rockstar' && /Rockstar/.test(s.label)));
  assert.strictEqual(shops.quickUrl, undefined);
  assert.strictEqual(shops.QUICK, undefined);
});

const G = (title, o) => Object.assign({ id: title, title, genres: ['Action'], sources: [{ launcher: 'Steam', installed: false, hours: 0 }] }, o || {});

// ---------- Collections : sagas, ordre alphabétique ----------

test('collections : sagas (au moins 2 jeux) rangées par date de sortie, par ordre alphabétique', () => {
  const games = [
    G('Zelda II', { sagaName: 'Zelda', releaseDate: '1988' }), G('Zelda I', { sagaName: 'Zelda', releaseDate: '1986' }),
    G('Zelda Origine', { sagaName: 'Zelda', releaseDate: '2011' }), G('Zelda sans date', { sagaName: 'Zelda' }),
    G('Mario B', { sagaName: 'Mario', releaseDate: '1990' }), G('Mario A', { sagaName: 'Mario', releaseDate: '1985' }),
    G('Éclair 2', { sagaName: 'éclair' }), G('Éclair 1', { sagaName: 'éclair' }),
    G('Seul', { sagaName: 'Une seule' }), G('Sans saga')
  ];
  const cols = F.collections(games);
  const sagas = cols.filter(c => c.kind === 'saga');
  assert.deepStrictEqual(sagas.map(c => c.name), ['éclair', 'Mario', 'Zelda'], 'alphabétique sans tenir compte des accents ni de la casse ; pas de saga d\'un seul jeu');
  assert.strictEqual(sagas.find(c => c.name === 'Zelda').id, 'saga:Zelda');
  assert.deepStrictEqual(sagas.find(c => c.name === 'Zelda').games.map(g => g.title), ['Zelda I', 'Zelda II', 'Zelda Origine', 'Zelda sans date'], 'date de sortie, sans date en dernier');
  assert.deepStrictEqual(sagas.find(c => c.name === 'Mario').games.map(g => g.title), ['Mario A', 'Mario B']);
  assert.deepStrictEqual(sagas.find(c => c.name === 'éclair').games.map(g => g.title), ['Éclair 1', 'Éclair 2'], 'sans date : numéro du titre');
  assert.ok(F.COLLECTION_KINDS.some(([k, l]) => k === 'saga' && l === 'Sagas'));
  const kinds = Array.from(new Set(cols.map(c => c.kind)));
  assert.ok(kinds.indexOf('saga') < kinds.indexOf('genre'), 'les sagas viennent avant les genres');
});

test('collections : genres, modes, launchers et studios rangés par ordre alphabétique ; « Sans genre » toujours en dernier', () => {
  const g = (t, genres, extra) => G(t, Object.assign({ genres }, extra || {}));
  const games = [g('1', ['Stratégie']), g('2', ['Action', 'Stratégie']), g('3', ['Épopée']), g('4', ['aventure']), g('5', [])];
  assert.deepStrictEqual(F.collections(games).filter(c => c.kind === 'genre').map(c => c.name), ['Action', 'aventure', 'Épopée', 'Stratégie', 'Sans genre']);
  const launchers = [G('a', { sources: [{ launcher: 'Steam' }] }), G('b', { sources: [{ launcher: 'GOG' }] }), G('c', { sources: [{ launcher: 'Epic' }, { launcher: 'Steam' }] })];
  assert.deepStrictEqual(F.collections(launchers).filter(c => c.kind === 'launcher').map(c => c.name), ['Epic', 'GOG', 'Steam']);
  const st = [];
  for (const [d, n] of [['Zebra', 3], ['Alpha', 4], ['Milieu', 5]]) for (let i = 0; i < n; i++) st.push(G(d + i, { developers: [d] }));
  assert.deepStrictEqual(F.collections(st).filter(c => c.kind === 'studio').map(c => c.name), ['Alpha', 'Milieu', 'Zebra']);
  const modes = F.collections([G('m1', { categories: ['Solo', 'Coop'] }), G('m2', { categories: ['MMO'] })]).filter(c => c.kind === 'mode').map(c => c.name);
  assert.deepStrictEqual(modes, ['Coop', 'MMO', 'Solo']);
});

// ---------- Réglage de densité ----------

test('densité de la grille : Normal par défaut, trois valeurs seulement, tout est enregistré', async () => {
  const os = require('os'), fsp = require('fs/promises');
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const { emptyLibrary } = require('../src/core/library');
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-dens-'));
  const mk = () => new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  });
  const svc = mk();
  await svc.init();
  assert.strictEqual(svc.getState().settings.gridDensity, 'normal');
  await svc.saveSettings({ gridDensity: 'compact' });
  assert.strictEqual(svc.getState().settings.gridDensity, 'compact');
  for (const bad of ['enorme', '', 8, null, '__proto__']) { await svc.saveSettings({ gridDensity: bad }); assert.strictEqual(svc.getState().settings.gridDensity, 'compact', String(bad)); }
  await svc.saveSettings({ gridDensity: 'large' });
  const again = mk();
  await again.init();
  assert.strictEqual(again.getState().settings.gridDensity, 'large', 'retenu après un redémarrage');
});

// ---------- Succès en français ----------

test('succès : demandés en français (paramètre de langue et cookie), reconnus comme à jour seulement s\'ils sont en français', () => {
  const src = require('fs').readFileSync(path.join(__dirname, '..', 'src', 'core', 'service.js'), 'utf8');
  // 1.0 : la langue suit celle d'Omni Gaming (steamLang() : « french » ou « english ») ; en français, comme avant.
  assert.ok(/language: this\.steamLang\(\)/.test(src) && /Steam_Language=' \+ this\.steamLang\(\)/.test(src), 'les deux chemins (session Steam et anonyme) demandent la langue d\'Omni Gaming');
  assert.ok(/steamLang\(\) \{ return [^}]*'french'/.test(src), 'le français est la langue par défaut');
  assert.ok(/a\.lang = this\.settings[^;]*'fr'/.test(src), 'les succès enregistrés portent la langue');
});
