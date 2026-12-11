'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSessionKeeper, targetsFor } = require('../src/core/sessionkeeper');
const shops = require('../src/core/shops');

function fakes(cookiesFor) {
  const calls = { ping: [], visit: [], flush: [] };
  const timers = [];
  const deps = {
    targets: () => targetsFor(shops.SHOPS, [{ partition: 'persist:steam', url: 'https://store.steampowered.com/', label: 'Connexion Steam', mode: 'visit' }]),
    hasCookies: async (p) => cookiesFor.includes(p),
    ping: async (p, u) => { calls.ping.push(p); return { ok: true, status: 200 }; },
    visit: async (p, u, ms) => { calls.visit.push(p); },
    flush: async (p) => { calls.flush.push(p); },
    setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; },
    clearTimer: (t) => { t.cleared = true; }
  };
  return { deps, calls, timers };
}

test('sessions : modes par boutique (Discord seulement écrit sur disque, les sites à scripts reçoivent une vraie visite)', () => {
  const t = targetsFor(shops.SHOPS, []);
  const mode = id => t.find(x => x.partition === 'persist:shop-' + id).mode;
  assert.strictEqual(mode('discord'), 'flush');
  for (const id of ['steam', 'battlenet', 'ea', 'ubisoft', 'rockstar', 'xbox']) assert.strictEqual(mode(id), 'visit', id);
  for (const id of ['epic', 'gog', 'amazon', 'instant']) assert.strictEqual(mode(id), 'ping', id);
});

test('sessions : le « coucou » ne touche que les sites où il y a des cookies, jamais Discord ; puis écriture sur disque', async () => {
  const { deps, calls } = fakes(['persist:shop-instant', 'persist:shop-discord', 'persist:steam']);
  const k = createSessionKeeper(deps);
  const n = await k.pingAll();
  assert.deepStrictEqual(calls.ping.sort(), ['persist:shop-instant', 'persist:steam']);
  assert.strictEqual(n, 2);
  assert.ok(calls.flush.includes('persist:shop-discord'), 'Discord : écrit sur disque');
  assert.ok(calls.flush.includes('persist:shop-instant'));
});

test('sessions : les visites en arrière-plan se font une à la fois, seulement pour les sites à scripts avec cookies', async () => {
  const { deps, calls } = fakes(['persist:shop-battlenet', 'persist:shop-instant']);
  const k = createSessionKeeper(deps);
  assert.strictEqual(await k.visitAll(), 1);
  assert.deepStrictEqual(calls.visit, ['persist:shop-battlenet']);
});

test('sessions : une erreur réseau ou de lecture est comptée mais ne casse rien', async () => {
  const { deps, calls } = fakes(['persist:shop-instant']);
  deps.ping = async () => { throw new Error('réseau'); };
  deps.flush = async () => { throw new Error('disque'); };
  const k = createSessionKeeper(deps);
  assert.strictEqual(await k.pingAll(), 0);
  assert.ok(k.stats.failed >= 1);
  assert.strictEqual(calls.ping.length, 0);
});

test('sessions : démarrage et arrêt des minuteries (écriture 2 min, coucou 20 min, visite 6 h, première visite 45 s)', () => {
  const { deps, timers } = fakes([]);
  const k = createSessionKeeper(deps);
  k.start();
  k.start();   // deuxième démarrage ignoré
  assert.deepStrictEqual(timers.map(t => t.ms).sort((a, b) => a - b), [45000, 120000, 1200000, 21600000]);
  k.stop();
  assert.ok(timers.every(t => t.cleared));
});
