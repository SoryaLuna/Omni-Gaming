'use strict';
// 2.0.1 : échange des livres avec le téléphone : seuls les livres choisis, jamais deux fois, reprise après coupure, fichier vérifié.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { createBookStore } = require('../src/core/books');
const { createBookShare, CHUNK } = require('../src/core/bookshare');
const fflate = require('../src/lecture/books/vendor/fflate.js');

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
// Une bande dessinée de plus d'un morceau (données non compressibles).
const comic = seed => {
  const page = crypto.createHash('sha512').update(String(seed)).digest();
  const big = new Uint8Array(CHUNK + 5000);
  for (let i = 0; i < big.length; i += 64) big.set(page.subarray(0, Math.min(64, big.length - i)), i);
  return Buffer.from(fflate.zipSync({ '1.png': [big, { level: 0 }] }));
};
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-echange-'));
  let clock = 1000;
  const store = createBookStore({ dir: path.join(root, 'Livres'), now: () => (clock += 10) });
  const add = async (name, bytes) => { const f = path.join(root, name); fs.writeFileSync(f, bytes); return (await store.add(f)).book; };
  const seen = [];
  return { root, store, add, share: createBookShare({ store, onProgress: p => seen.push(p) }), seen };
}
const metaOf = (bytes, title) => ({ id: sha(bytes), title, format: 'cbz', size: bytes.length });

test('échange : un livre présent des deux côtés n\'est pas renvoyé, sa place se met à jour', async () => {
  const { store, add, share } = setup();
  const bytes = comic(1);
  const book = await add('a.cbz', bytes);
  store.set('send', [book.id]);
  const plan = share.start({ list: [{ id: book.id, pos: { page: 0 }, posAt: 999999, ratio: 1, marks: [] }], offer: [metaOf(bytes, 'a')] });
  assert.deepEqual(plan.send, []);
  assert.deepEqual(plan.want, []);
  assert.deepEqual(plan.merged[book.id].pos, { page: 0 });
});

test('échange : seuls les livres choisis partent, morceau par morceau', async () => {
  const { store, add, share, seen } = setup();
  const one = comic(2), two = comic(3);
  const a = await add('choisi.cbz', one);
  await add('pas-choisi.cbz', two);
  store.set('send', [a.id]);
  const plan = share.start({ list: [], offer: [] });
  assert.deepEqual(plan.send.map(m => m.id), [a.id]);
  const parts = [];
  for (let at = 0; at < plan.send[0].size;) {
    const r = await share.handle({ get: a.id, at });
    const b = Buffer.from(r.data, 'base64');
    parts.push(b); at += b.length;
  }
  assert.equal(sha(Buffer.concat(parts)), a.id);
  assert.ok(parts.length > 1);
  assert.equal(seen[seen.length - 1].done, seen[seen.length - 1].total);
  assert.deepEqual(await share.handle({ get: sha(two), at: 0 }), { error: 'refus' }, 'un livre non choisi ne part pas');
  assert.deepEqual(await share.handle({ done: true }), { ok: true, got: 0, sent: 1 });
  assert.deepEqual(await share.handle({ get: a.id, at: 0 }), { error: 'fini' });
});

test('échange : un livre du téléphone arrive, même après une coupure, et il est vérifié', async () => {
  const { store, share } = setup();
  const bytes = comic(4);
  const meta = Object.assign(metaOf(bytes, 'Du téléphone'), { pos: { page: 0 }, posAt: 5 });
  let plan = share.start({ list: [], offer: [meta] });
  assert.deepEqual(plan.want, [{ id: meta.id, at: 0 }]);
  const chunk = at => bytes.subarray(at, at + CHUNK).toString('base64');
  assert.deepEqual(await share.handle({ put: meta.id, at: 0, data: chunk(0) }), { id: meta.id, next: CHUNK });
  // coupure : on recommence un échange, la reprise part du bon endroit
  plan = share.start({ list: [], offer: [meta] });
  assert.deepEqual(plan.want, [{ id: meta.id, at: CHUNK }]);
  assert.deepEqual(await share.handle({ put: meta.id, at: 0, data: chunk(0) }), { id: meta.id, next: CHUNK });
  const last = await share.handle({ put: meta.id, at: CHUNK, data: chunk(CHUNK) });
  assert.equal(last.done, true);
  assert.equal(store.get(meta.id).title, 'Du téléphone');
  assert.deepEqual(await share.handle({ done: true }), { ok: true, got: 1, sent: 0 });
});

test('échange : un fichier abîmé en route est refusé et effacé', async () => {
  const { store, share } = setup();
  const bytes = comic(5);
  const meta = metaOf(bytes, 'x');
  share.start({ list: [], offer: [meta] });
  const bad = Buffer.from(bytes); bad[bad.length - 100] ^= 1;
  await share.handle({ put: meta.id, at: 0, data: bad.subarray(0, CHUNK).toString('base64') });
  const r = await share.handle({ put: meta.id, at: CHUNK, data: bad.subarray(CHUNK).toString('base64') });
  assert.equal(r.error, 'abime');
  assert.equal(store.list().length, 0);
  assert.ok(!fs.existsSync(path.join(store.dir, meta.id + '.recu')));
});

test('échange : des demandes mal formées sont refusées', async () => {
  const { share } = setup();
  const plan = share.start({ list: [{ id: '../x' }], offer: [{ id: 'zz', format: 'cbz', size: 10 }, { id: 'a'.repeat(64), format: 'exe', size: 10 }] });
  assert.deepEqual(plan.want, []);
  assert.deepEqual(await share.handle({ put: 'a'.repeat(64), at: 0, data: 'AAAA' }), { error: 'refus' });
  assert.deepEqual(await share.handle({ zzz: 1 }), { error: 'refus' });
});
