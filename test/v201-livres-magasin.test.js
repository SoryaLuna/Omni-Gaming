'use strict';
// 2.0.1 : la bibliothèque de livres du PC : ajout, doublons, place, marque-pages, fusion avec le téléphone, fichiers refusés.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { createBookStore, hashFile } = require('../src/core/books');
const fflate = require('../src/lecture/books/vendor/fflate.js');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-livres-'));
  let clock = 1000;
  const store = createBookStore({ dir: path.join(root, 'Livres'), now: () => (clock += 10) });
  const write = (name, bytes) => { const f = path.join(root, name); fs.writeFileSync(f, bytes); return f; };
  const comic = (name, seed) => write(name, fflate.zipSync({ '1.png': new TextEncoder().encode('page ' + seed) }));
  return { root, store, write, comic };
}

test('livres : un livre ajouté est copié, et le même livre n\'est rangé qu\'une fois', async () => {
  const { store, comic } = setup();
  const a = await store.add(comic('Mon_voyage.cbz', 1));
  assert.equal(a.duplicate, false);
  assert.equal(a.book.title, 'Mon voyage');
  assert.equal(a.book.format, 'cbz');
  assert.ok(fs.existsSync(store.file(a.book.id)));
  const again = await store.add(comic('autre nom.cbz', 1));
  assert.equal(again.duplicate, true);
  assert.equal(store.list().length, 1);
});

test('livres : les fichiers qui ne sont pas des livres, vides ou protégés sont refusés', async () => {
  const { store, write } = setup();
  await assert.rejects(() => store.add(write('notes.txt', 'bonjour')), e => e.code === 'format');
  await assert.rejects(() => store.add(write('vide.cbz', fflate.zipSync({ 'a.txt': new Uint8Array(1) }))), e => e.code === 'empty');
  await assert.rejects(() => store.add(write('secret.pdf', '%PDF-1.6\n1 0 obj\ntrailer << /Encrypt 5 0 R >>\n%%EOF')), e => e.code === 'protected');
  await assert.rejects(() => store.add(write('rien.pdf', '')), e => e.code === 'size');
  assert.equal(store.list().length, 0);
});

test('livres : la place, les marque-pages et la couverture sont gardés après un redémarrage', async () => {
  const { root, store, comic } = setup();
  const { book } = await store.add(comic('a.cbz', 2));
  assert.equal(store.savePos(book.id, { page: 3 }, 0.5), true);
  assert.equal(store.savePos(book.id, { page: 3 }, 0.5), false, 'même place : rien à écrire');
  const m = store.addMark(book.id, { page: 3, text: 'ici', ratio: 0.5 });
  assert.ok(m.id);
  assert.equal(store.setCover(book.id, 'data:image/jpeg;base64,AAAA'), true);
  assert.equal(store.setCover(book.id, 'data:text/html;base64,AAAA'), false);
  const reread = createBookStore({ dir: path.join(root, 'Livres') }).get(book.id);
  assert.deepEqual(reread.pos, { page: 3 });
  assert.equal(reread.marks.length, 1);
  assert.equal(reread.cover, 'data:image/jpeg;base64,AAAA');
});

test('livres : en se synchronisant, la place la plus récente gagne et les marque-pages s\'additionnent', async () => {
  const { store, comic } = setup();
  const { book } = await store.add(comic('a.cbz', 3));
  store.savePos(book.id, { page: 1 }, 0.1);
  const mine = store.addMark(book.id, { page: 1 });
  const posAt = store.get(book.id).posAt;
  store.mergeOne(book.id, { pos: { page: 9 }, posAt: posAt - 5, marks: [{ id: 'tel-000001', page: 4, at: 1 }] });
  assert.deepEqual(store.get(book.id).pos, { page: 1 }, 'place plus ancienne ignorée');
  assert.equal(store.get(book.id).marks.length, 2);
  store.mergeOne(book.id, { pos: { page: 9 }, posAt: posAt + 500, ratio: 0.9, removedMarks: { [mine.id]: 5 }, marks: [mine] });
  assert.deepEqual(store.get(book.id).pos, { page: 9 });
  assert.deepEqual(store.get(book.id).marks.map(m => m.id), ['tel-000001'], 'un marque-page retiré ne revient pas');
});

test('livres : un livre reçu est vérifié avant d\'être rangé', async () => {
  const { store, comic } = setup();
  const src = comic('recu.cbz', 4);
  const id = await hashFile(src);
  const part = src + '.part';
  fs.copyFileSync(src, part);
  await assert.rejects(() => store.adopt(part, { id: crypto.randomBytes(32).toString('hex'), title: 'x', format: 'cbz' }), e => e.code === 'damaged');
  const book = await store.adopt(part, { id, title: 'Reçu du téléphone', format: 'cbz', pos: { page: 2 }, posAt: 50 });
  assert.equal(book.title, 'Reçu du téléphone');
  assert.deepEqual(store.get(id).pos, { page: 2 });
  assert.ok(!fs.existsSync(part));
});

test('livres : supprimer un livre enlève sa copie', async () => {
  const { store, comic } = setup();
  const { book } = await store.add(comic('a.cbz', 5));
  store.set('send', [book.id, 'pas-un-id']);
  assert.deepEqual(store.settings().send, [book.id]);
  const file = store.file(book.id);
  assert.equal(store.remove(book.id), true);
  assert.ok(!fs.existsSync(file));
  assert.deepEqual(store.settings().send, []);
});
