'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { durableCookie, keepSessionCookies, KEEP_DAYS } = require('../src/core/cookies');

const NOW = Date.UTC(2026, 11, 2, 12, 0, 0);
const flush = () => new Promise(r => setImmediate(r));

function fakeSession(existing, setImpl) {
  const cookies = new EventEmitter();
  cookies.sets = [];
  cookies.set = async d => { cookies.sets.push(d); if (setImpl) return setImpl(d); };
  cookies.get = async () => existing || [];
  return { cookies };
}
const sess = (o) => Object.assign({ name: 'tok', value: 'abc', domain: 'account.battle.net', hostOnly: true, path: '/', secure: true, httpOnly: true, session: true, sameSite: 'lax' }, o);

test('un cookie de session reçoit une date de fin à 30 jours, sans changer son contenu', () => {
  const d = durableCookie(sess(), NOW, KEEP_DAYS);
  assert.strictEqual(d.url, 'https://account.battle.net/');
  assert.strictEqual(d.name, 'tok'); assert.strictEqual(d.value, 'abc');
  assert.strictEqual(d.expirationDate, Math.floor(NOW / 1000) + 30 * 86400);
  assert.strictEqual(d.secure, true); assert.strictEqual(d.httpOnly, true); assert.strictEqual(d.sameSite, 'lax');
  assert.strictEqual('domain' in d, false, 'cookie lié à l\'hôte : pas de domaine');
});

test('un cookie de domaine garde son domaine (avec le point), l\'adresse n\'en a pas', () => {
  const d = durableCookie(sess({ domain: '.steampowered.com', hostOnly: false, path: '/login' }), NOW);
  assert.strictEqual(d.domain, '.steampowered.com');
  assert.strictEqual(d.url, 'https://steampowered.com/login');
});

test('un cookie qui a déjà une date de fin, ou sans nom ni domaine, est laissé tel quel', () => {
  assert.strictEqual(durableCookie(sess({ session: false, expirationDate: 99 }), NOW), null);
  assert.strictEqual(durableCookie(sess({ name: '' }), NOW), null);
  assert.strictEqual(durableCookie(sess({ domain: '' }), NOW), null);
  assert.strictEqual(durableCookie(null, NOW), null);
});

test('cookie non sécurisé : adresse http, sameSite « unspecified » omis', () => {
  const d = durableCookie(sess({ secure: false, sameSite: 'unspecified' }), NOW);
  assert.ok(d.url.startsWith('http://'));
  assert.strictEqual('sameSite' in d, false);
});

test('les cookies créés ensuite sont rendus durables ; ceux qui le sont déjà ou qu\'on supprime sont ignorés', async () => {
  const ses = fakeSession([]);
  const stop = keepSessionCookies(ses, { now: () => NOW });
  ses.cookies.emit('changed', {}, sess({ name: 'a' }), 'explicit', false);
  ses.cookies.emit('changed', {}, sess({ name: 'b', session: false, expirationDate: 5 }), 'explicit', false);
  ses.cookies.emit('changed', {}, sess({ name: 'c' }), 'explicit', true);
  await flush();
  assert.deepStrictEqual(ses.cookies.sets.map(s => s.name), ['a']);
  stop();
  ses.cookies.emit('changed', {}, sess({ name: 'd' }), 'explicit', false);
  await flush();
  assert.deepStrictEqual(ses.cookies.sets.map(s => s.name), ['a'], 'plus rien après l\'arrêt');
});

test('les cookies déjà présents au démarrage de la surveillance sont aussi traités', async () => {
  const ses = fakeSession([sess({ name: 'x' }), sess({ name: 'y', session: false })]);
  keepSessionCookies(ses, { now: () => NOW });
  await flush(); await flush();
  assert.deepStrictEqual(ses.cookies.sets.map(s => s.name), ['x']);
});

test('un cookie refusé par Chromium ne casse rien et n\'est noté qu\'une fois dans le journal', async () => {
  const logs = [];
  const ses = fakeSession([], async () => { throw new Error('refusé'); });
  keepSessionCookies(ses, { now: () => NOW, log: m => logs.push(m) });
  for (const n of ['a', 'b', 'c']) ses.cookies.emit('changed', {}, sess({ name: n }), 'explicit', false);
  await flush(); await flush();
  assert.strictEqual(ses.cookies.sets.length, 3);
  assert.strictEqual(logs.length, 1);
  assert.ok(/refusé/.test(logs[0]) && !/abc/.test(logs[0]), 'jamais la valeur du cookie dans le journal');
});

test('une session sans gestion des cookies (autre version d\'Electron) est simplement ignorée', () => {
  const stop = keepSessionCookies({}, {});
  assert.strictEqual(typeof stop, 'function');
  stop();
});

test('une écriture sur le disque est demandée peu après les changements (une seule pour plusieurs cookies)', async () => {
  const ses = fakeSession([]);
  let flushes = 0;
  ses.cookies.flushStore = async () => { flushes++; };
  keepSessionCookies(ses, { now: () => NOW, flushDelayMs: 5 });
  for (const n of ['a', 'b', 'c']) ses.cookies.emit('changed', {}, sess({ name: n }), 'explicit', false);
  await new Promise(r => setTimeout(r, 40));
  assert.strictEqual(flushes, 1);
});
