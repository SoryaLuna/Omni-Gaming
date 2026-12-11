'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'passkey-preload.js'), 'utf8');

// Exécute le script de préchargement avec un faux « electron » : la fonction envoyée à la page est lancée aussitôt
// sur une fausse fenêtre, comme le ferait executeInMainWorld.
function run(win, bridge) {
  const sent = [];
  const fakeElectron = { contextBridge: bridge || { executeInMainWorld: spec => { sent.push(spec); spec.func.call(win); } } };
  class FakeDOMException extends Error { constructor(m, n) { super(m); this.name = n; } }
  const ctx = vm.createContext({ require: () => fakeElectron, module: { exports: {} }, window: win, DOMException: FakeDOMException });
  vm.runInContext(SRC, ctx);
  return { sent, exported: ctx.module.exports };
}

function fakeWindow() {
  return {
    CredentialsContainer: { prototype: { get(o) { return 'orig-get:' + JSON.stringify(o || {}); }, create(o) { return 'orig-create'; } } },
    PublicKeyCredential: { isConditionalMediationAvailable() { return Promise.resolve(true); }, isUserVerifyingPlatformAuthenticatorAvailable() { return Promise.resolve(true); } }
  };
}

test('clés d\'accès : une demande « publicKey » est refusée (NotAllowedError), les autres identifiants passent', async () => {
  const win = fakeWindow();
  run(win);
  const proto = win.CredentialsContainer.prototype;
  await assert.rejects(() => proto.get({ publicKey: { challenge: 'x' }, mediation: 'conditional' }), e => e.name === 'NotAllowedError');
  await assert.rejects(() => proto.create({ publicKey: {} }), e => e.name === 'NotAllowedError');
  assert.strictEqual(proto.get({ password: true }), 'orig-get:{"password":true}', 'mot de passe enregistré : inchangé');
  assert.strictEqual(proto.create(), 'orig-create');
  assert.strictEqual(proto.get(), 'orig-get:{}', 'sans option : inchangé');
});

test('clés d\'accès : « PublicKeyCredential » reste présent mais ne signale aucun authentificateur', async () => {
  const win = fakeWindow();
  const pk = win.PublicKeyCredential;
  run(win);
  assert.strictEqual(win.PublicKeyCredential, pk, 'jamais supprimé : un Chrome normal l\'a toujours');
  assert.strictEqual(await pk.isConditionalMediationAvailable(), false);
  assert.strictEqual(await pk.isUserVerifyingPlatformAuthenticatorAvailable(), false);

  const sealed = fakeWindow();
  const pk2 = sealed.PublicKeyCredential;
  Object.defineProperty(sealed, 'PublicKeyCredential', { value: pk2, configurable: false, writable: false });
  run(sealed);
  assert.strictEqual(await pk2.isConditionalMediationAvailable(), false);
});

test('clés d\'accès : les fonctions modifiées gardent leur nom et leur aspect « code natif » (pas de détection par les sites anti-robots)', () => {
  const win = fakeWindow();
  const before = win.CredentialsContainer.prototype.get;
  run(win);
  const after = win.CredentialsContainer.prototype.get;
  assert.notStrictEqual(after, undefined);
  assert.strictEqual(after.name, before.name);
  assert.strictEqual(after.length, before.length);
  assert.ok(/\[native code\]/.test(Function.prototype.toString.call(after)), Function.prototype.toString.call(after));
  assert.ok(/\[native code\]/.test(Function.prototype.toString.call(win.PublicKeyCredential.isConditionalMediationAvailable)));
  const d = Object.getOwnPropertyDescriptor(win.CredentialsContainer.prototype, 'get');
  assert.strictEqual(d.enumerable, true === !!Object.getOwnPropertyDescriptor(fakeWindow().CredentialsContainer.prototype, 'get').enumerable, 'même visibilité qu\'avant');
});

test('clés d\'accès : une page sans API de clés d\'accès, ou une erreur d\'Electron, ne casse rien', () => {
  assert.doesNotThrow(() => run({}));
  assert.doesNotThrow(() => run(fakeWindow(), { executeInMainWorld: () => { throw new Error('non pris en charge'); } }));
  const r = run(fakeWindow());
  assert.strictEqual(r.sent.length, 1);
  assert.strictEqual(typeof r.sent[0].func, 'function');
  assert.ok(!/require\(/.test(r.sent[0].func.toString()), 'la fonction envoyée à la page est autonome');
});

test('le script de préchargement n\'utilise aucun require relatif (interdit dans un script « sandbox »)', () => {
  const requires = SRC.match(/require\(['"][^'"]+['"]\)/g) || [];
  assert.deepStrictEqual(requires, ['require(\'electron\')']);
});
