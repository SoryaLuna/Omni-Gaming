'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ad = require('../src/core/adblock');
const shops = require('../src/core/shops');

test('bloqueur : régies et traqueurs connus refusés, sous-domaines compris', () => {
  for (const u of ['https://securepubads.g.doubleclick.net/gampad/ads', 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', 'https://cdn.taboola.com/libtrc/x.js', 'https://www.google-analytics.com/collect', 'https://static.criteo.net/js/ld/ld.js']) {
    assert.strictEqual(ad.shouldBlock({ url: u, resourceType: 'script' }), true, u);
  }
});

test('bloqueur : jamais la page principale, jamais un site ordinaire, connexion, paiement ni captcha', () => {
  assert.strictEqual(ad.shouldBlock({ url: 'https://ads.doubleclick.net/', resourceType: 'mainFrame' }), false);
  for (const u of [
    'https://store.steampowered.com/app/10/', 'https://www.instant-gaming.com/fr/', 'https://www.google.com/recaptcha/api.js', 'https://hcaptcha.com/1/api.js',
    'https://www.paypal.com/sdk/js', 'https://js.stripe.com/v3/', 'https://accounts.google.com/signin', 'https://login.live.com/', 'https://cdn.discordapp.com/x.png',
    'https://fakedoubleclick.net.example.com/', 'https://notdoubleclick.net/'
  ]) assert.strictEqual(ad.shouldBlock({ url: u, resourceType: 'script' }), false, u);
});

test('bloqueur : les domaines des boutiques elles-mêmes ne sont jamais bloqués (domaines « amis »)', () => {
  assert.strictEqual(ad.shouldBlock({ url: 'https://ads.doubleclick.net/x', resourceType: 'image' }, { ownHosts: ['doubleclick.net'] }), false);
  // aucune boutique n'a un domaine de la liste (sinon la boutique serait cassée)
  for (const h of shops.HOSTS) assert.strictEqual(ad.isAdHost(h), false, h);
  // la liste ne contient aucun doublon ni espace
  assert.strictEqual(new Set(ad.AD_HOSTS).size, ad.AD_HOSTS.length);
  assert.ok(ad.AD_HOSTS.every(h => /^[a-z0-9.-]+$/.test(h)));
});

function fakeSession() {
  const s = { handler: null, removed: false, webRequest: { onBeforeRequest(filter, fn) { if (fn === undefined && filter === null) { s.removed = true; return; } s.filter = filter; s.handler = fn; } } };
  return s;
}
const run = (s, details) => { let res; s.handler(details, r => { res = r; }); return res; };

test('bloqueur : branché sur la session, il ne touche que la vue visée et respecte le réglage', () => {
  const s = fakeSession();
  let on = true; const seen = [];
  const a = ad.attach(s, { enabled: () => on, isTarget: id => id === 7, ownHosts: shops.HOSTS, onBlock: h => seen.push(h) });
  assert.strictEqual(a.attached, true);
  assert.deepStrictEqual(s.filter, { urls: ['https://*/*'] });
  assert.deepStrictEqual(run(s, { url: 'https://ads.doubleclick.net/a', resourceType: 'script', webContentsId: 7 }), { cancel: true });
  assert.deepStrictEqual(run(s, { url: 'https://ads.doubleclick.net/a', resourceType: 'script', webContentsId: 8 }), { cancel: false }, 'autre fenêtre : intacte');
  assert.deepStrictEqual(run(s, { url: 'https://store.steampowered.com/', resourceType: 'script', webContentsId: 7 }), { cancel: false });
  on = false;
  assert.deepStrictEqual(run(s, { url: 'https://ads.doubleclick.net/a', resourceType: 'script', webContentsId: 7 }), { cancel: false }, 'réglage désactivé');
  assert.strictEqual(a.stats.blocked, 1);
  assert.deepStrictEqual(seen, ['ads.doubleclick.net']);
  a.detach();
  assert.strictEqual(s.removed, true);
});

test('bloqueur : sans API webRequest ou en cas d\'erreur interne, la page n\'est jamais cassée', () => {
  assert.strictEqual(ad.attach({}, {}).attached, false);
  const s = fakeSession();
  ad.attach(s, { enabled: () => { throw new Error('boum'); } });
  assert.deepStrictEqual(run(s, { url: 'https://ads.doubleclick.net/a', resourceType: 'script' }), { cancel: false });
});

test('bloqueur : masquage des cases publicitaires vides, seulement si activé', async () => {
  const css = [];
  const wc = { insertCSS: async c => { css.push(c); } };
  assert.strictEqual(await ad.hideSlots(wc, () => false), false);
  assert.strictEqual(css.length, 0);
  assert.strictEqual(await ad.hideSlots(wc, () => true), true);
  assert.ok(/adsbygoogle/.test(css[0]) && /display: none !important/.test(css[0]));
  assert.strictEqual(await ad.hideSlots({ insertCSS: async () => { throw new Error('x'); } }, () => true), false);
});
