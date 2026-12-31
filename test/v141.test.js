'use strict';
// 1.4.1 : « Omni sur Android » et l'échange avec le PC.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const ps = require('../src/core/phonesync');
const cardbox = require('../src/core/cardbox');
const P = require('../android/web/core');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const GAMES = [
  { id: 'a', title: 'Alpha', favorite: true, genres: ['Action'], description: 'Un jeu', notes: 'note privée', cover: 'https://cdn.example.com/a.jpg', sources: [{ launcher: 'Steam', externalId: '620', installed: true, hours: 3, installPath: 'C:\\Users\\moi\\Jeux', exe: 'a.exe', args: '-x' }], userEdited: {} },
  { id: 'b', title: 'Bravo', cover: 'http://non.chiffre/b.jpg', sources: [{ launcher: 'GOG', externalId: 'x', installed: false }], userEdited: {} },
  { id: '', title: 'Sans identifiant', sources: [] }
];
const payload = o => ps.pack(Object.assign({ games: GAMES, userCats: [{ id: 'c', name: 'Soir', games: ['a', 'disparu'] }], wheels: [], cards: cardbox.empty(), version: '1.4.1' }, o));

test('1.4.1 la liste envoyée au téléphone : ni chemin, ni note, ni programme du PC', () => {
  const p = payload({ media: { custom: [{ name: 'Site', url: 'https://example.com/' }, { name: 'Local', url: 'file:///etc/passwd' }], hidden: ['hbo'] } });
  assert.equal(p.games.length, 2);
  assert.ok(!/note privée|installPath|Users|a\.exe|-x"|passwd|non\.chiffre/.test(JSON.stringify(p)));
  assert.equal(p.games[0].a, '620');
  assert.deepEqual(p.cats, [{ id: 'c', name: 'Soir', games: ['a'] }]);
  assert.deepEqual(p.media, { custom: [{ name: 'Site', url: 'https://example.com/' }], hidden: ['hbo'] });
});

test('1.4.1 les roues enregistrées sur le PC partent, sauf « Ma bibliothèque » que le téléphone fait lui-même', () => {
  const saved = JSON.stringify({ base: 0, data: '=== Ma bibliothèque ===\nX\n=== Soirée ===\nFilm (50%)\n\nBalade\n=== Vide ===\n' });
  assert.deepEqual(ps.parseWheels(saved), [{ name: 'Soirée', items: ['Film (50%)', 'Balade'] }]);
  assert.deepEqual(ps.parseWheels('pas du JSON'), []);
});

test('1.4.1 adresses proposées dans le QR code : réseau de la maison seulement, pas les cartes virtuelles', () => {
  const a = address => ({ family: 'IPv4', internal: false, address });
  assert.deepEqual(ps.addresses({ 'Wi-Fi': [a('10.0.0.5')], Ethernet: [a('192.168.1.20'), a('169.254.3.3'), a('203.0.113.9')], 'vEthernet (WSL)': [a('172.20.0.1')], docker0: [a('172.17.0.1')], tailscale0: [a('100.101.102.103')] }), ['192.168.1.20', '10.0.0.5']);
  assert.deepEqual(ps.addresses({ Ethernet: [a('203.0.113.9')] }), []);
});

test('1.4.1 chiffrement : une autre clé, un autre sens ou un octet changé sont refusés', () => {
  const key = crypto.randomBytes(32);
  const sealed = ps.seal(key, { bonjour: 'é' }, ps.AAD_REQ);
  assert.deepEqual(ps.unseal(key, sealed, ps.AAD_REQ), { bonjour: 'é' });
  assert.throws(() => ps.unseal(crypto.randomBytes(32), sealed, ps.AAD_REQ));
  assert.throws(() => ps.unseal(key, sealed, ps.AAD_RES));
  const changed = Buffer.from(sealed);
  changed[20] ^= 1;
  assert.throws(() => ps.unseal(key, changed, ps.AAD_REQ));
});

const post = (port, body, url) => new Promise(resolve => {
  const req = http.request({ host: '127.0.0.1', port, path: url || '/omni', method: 'POST' }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
  });
  req.on('error', e => resolve({ status: 0, error: e.code }));
  req.end(body);
});

test('1.4.1 la porte du PC : répond à la bonne clé, refuse le reste, se referme', async () => {
  let closed = '';
  const server = ps.createPhoneServer({ hosts: ['192.168.1.20'], port: 0, listen: '127.0.0.1', onClose: r => { closed = r; }, onRequest: async d => ({ recu: d.app }) });
  const s = await server.start();
  assert.ok(s.ok && s.code.startsWith('omni1:192.168.1.20:' + s.port + ':') && s.svg.startsWith('<svg'));
  const good = await post(s.port, ps.seal(server.key, { app: 'omni-android' }, ps.AAD_REQ));
  assert.equal(good.status, 200);
  assert.deepEqual(ps.unseal(server.key, good.body, ps.AAD_RES), { recu: 'omni-android' });
  assert.equal((await post(s.port, ps.seal(crypto.randomBytes(32), {}, ps.AAD_REQ))).status, 403);
  assert.equal((await post(s.port, 'x', '/autre')).status, 404);
  for (let i = 0; i < 19; i++) await post(s.port, 'n\'importe quoi');
  assert.equal(closed, 'refus', 'trop de mauvaises demandes : la porte se ferme');
  assert.equal((await post(s.port, 'x')).status, 0);
  const short = ps.createPhoneServer({ hosts: ['192.168.1.20'], port: 0, listen: '127.0.0.1', ttl: 50, onClose: r => { closed = r; }, onRequest: async () => ({}) });
  await short.start();
  await new Promise(r => setTimeout(r, 200));
  assert.equal(closed, 'delai');
  assert.deepEqual(await ps.createPhoneServer({ hosts: [], onRequest: async () => ({}) }).start(), { ok: false, reason: 'reseau' });
});

test('1.4.1 les boosters du téléphone comptent une seule fois ; une carte mal faite est ignorée', () => {
  const booster = { id: 'tel-0123456789abcdef', at: '2026-12-20T10:00:00.000Z', cards: [{ title: 'Alpha', rarity: 'omni', cover: 'https://cdn.example.com/a.jpg', launchers: ['Steam'] }, { title: 'Bravo', rarity: 'inventée' }, { title: '', rarity: 'rare' }] };
  const first = cardbox.addBoosters(cardbox.empty(), [booster]);
  assert.equal(first.packs, 1);
  assert.equal(first.cards, 1);
  const again = cardbox.addBoosters(first.data, [booster, { id: '../..', cards: booster.cards }]);
  assert.equal(again.packs, 0);
  assert.equal(Object.values(again.data.cards).length, 1);
  assert.deepEqual(Object.values(again.data.cards)[0].counts, { omni: 1 });
});

test('1.4.1 le téléphone : lit la liste, ouvre un booster, l\'envoie, puis l\'oublie quand le PC l\'a reçu', () => {
  const lib = P.library(payload({}));
  assert.equal(lib.games.length, 2);
  assert.throws(() => P.library({ app: 'autre' }), /pas une liste d'Omni/);
  assert.throws(() => P.library(Object.assign(payload({}), { v: 2 })), /mets à jour/);
  const state = P.emptyCards();
  assert.ok(P.openBooster(state, lib.games, Date.now(), n => n - 1).ok);
  assert.equal(state.pending.length, 1);
  const demand = P.demand(state, '0.0.1');
  assert.equal(demand.app, 'omni-android');
  const pc = cardbox.addBoosters(cardbox.empty(), demand.boosters);
  assert.equal(pc.packs, 1);
  P.received(state, payload({ cards: cardbox.clean(pc.data), ack: pc.data.phone }));
  assert.equal(state.pending.length, 0);
  assert.ok(Object.keys(state.cards.cards).length >= 1);
});

test('1.4.1 l\'application Android : peu d\'autorisations, et le code partagé avec le PC s\'assemble', () => {
  const manifest = read('android/AndroidManifest.xml');
  // 1.4.2 : la vibration s'ajoute (roue et boosters) ; la version de l'application est vérifiée dans v142
  // 1.4.5 : ACCESS_NETWORK_STATE, exigée par Android 14 pour l'envoi des lectures sur Koofr quand le réseau revient ;
  // BIND_JOB_SERVICE n'est pas demandée par l'application : elle protège ce service (seul Android peut l'appeler).
  // 1.4.15 : CHANGE_WIFI_STATE, pour refuser la liaison Wi-Fi directe avec le PC (elle bloquait la synchro sur certaines cartes).
  // 2.0.1 (demandé) : REQUEST_INSTALL_PACKAGES, pour installer les mises à jour d'Omni depuis GitHub (Android demande toujours confirmation).
  // 2.1.5 (demandé : la radio) : FOREGROUND_SERVICE, FOREGROUND_SERVICE_MEDIA_PLAYBACK et WAKE_LOCK, pour qu'elle continue écran éteint.
  assert.deepEqual(manifest.match(/<uses-permission [^>]*android\.permission\.([A-Z_]+)/g).map(x => x.split('permission.')[1]), ['INTERNET', 'CAMERA', 'VIBRATE', 'ACCESS_NETWORK_STATE', 'CHANGE_WIFI_STATE', 'REQUEST_INSTALL_PACKAGES', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'WAKE_LOCK', 'POST_NOTIFICATIONS']);
  assert.match(manifest, /android:allowBackup="false"/);
  const load = new Function(require('../android/bundle').bundle() + '\nreturn OmniModules;')();
  assert.equal(typeof load('android/web/core').openBooster, 'function');
  const html = read('android/web/index.html');
  assert.match(html, /connect-src 'none'/, 'la page ne parle à aucun serveur : seul le code Java échange avec le PC');
  for (const f of ['android/construire-apk.sh', 'android/web/app.js', 'android/java/io/github/soryaluna/omnigaming/Sync.java']) assert.ok(!read(f).includes('\r'), f + ' : LF');
  const tracked = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) { if (e.name !== 'build') walk(path.join(d, e.name)); } else tracked.push(e.name); } })(path.join(ROOT, 'android'));
  assert.ok(!tracked.some(f => /\.(keystore|jks|apk)$/.test(f)), 'ni clé de signature ni APK dans les sources');
  assert.match(read('.gitignore'), /\*\.keystore/);
});

test('1.4.1 le même message chiffré est lisible dans les deux sens par le code Java (format : iv, données, sceau)', () => {
  const key = crypto.randomBytes(32);
  const sealed = ps.seal(key, { a: 1 }, ps.AAD_REQ);
  const d = crypto.createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
  d.setAAD(Buffer.from('omni-tel-1-demande'));
  d.setAuthTag(sealed.subarray(-16));
  assert.equal(zlib.gunzipSync(Buffer.concat([d.update(sealed.subarray(12, -16)), d.final()])).toString(), '{"a":1}');
  const java = read('android/java/io/github/soryaluna/omnigaming/Sync.java');
  assert.ok(java.includes('"omni-tel-1-demande"') && java.includes('"omni-tel-1-reponse"') && java.includes('"omni1"'));
});
