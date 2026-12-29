'use strict';
// 2.0.1 : « Mes livres » sur Android. L'écran du téléphone (android/web/books.js) échange avec le vrai code du PC, à travers un faux pont Android.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createBookStore } = require('../src/core/books');
const { createBookShare } = require('../src/core/bookshare');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const pdfBytes = (text, size) => Buffer.concat([Buffer.from('%PDF-1.4\n% ' + text + '\n'), Buffer.alloc(size || 100, 32)]);

// Le téléphone : ses fichiers en mémoire, avec les mêmes règles que BookFiles.java.
function phone() {
  const files = new Map(), parts = new Map();
  let index = '';
  const N = {
    bookIndex: () => index,
    bookIndexSave: j => { index = j; return true; },
    bookSize: id => (files.has(id) ? files.get(id).length : -1),
    bookChunk: (id, o, n) => (files.has(id) ? files.get(id).subarray(o, o + n).toString('base64') : ''),
    bookPartSize: id => (parts.has(id) ? parts.get(id).length : 0),
    bookAppend: (id, at, data) => {
      const have = parts.get(id) || Buffer.alloc(0);
      if (at !== have.length) return have.length;
      parts.set(id, Buffer.concat([have, Buffer.from(data, 'base64')]));
      return parts.get(id).length;
    },
    bookFinish: id => { const p = parts.get(id); parts.delete(id); if (!p || sha(p) !== id) return false; files.set(id, p); return true; },
    bookDelete: id => { files.delete(id); parts.delete(id); }
  };
  const window = { OmniUI: { N, h: () => null, toast: () => {} }, OmniBooks: require('../src/lecture/books/formats'), OmniBookMeta: require('../src/lecture/books/meta') };
  new Function('window', read('android/web/books.js'))(window);
  const books = window.OmniPhoneBooks({ ask: () => Promise.resolve({ ok: false, data: '' }), scan: () => {} });
  const put = (bytes, title, send) => {
    const id = sha(bytes);
    files.set(id, bytes);
    const d = index ? JSON.parse(index) : { books: [], settings: {} };
    d.books.push(Object.assign(window.OmniBookMeta.fresh(id, 1), { title, format: 'pdf', size: bytes.length }));
    if (send) d.settings.send = (d.settings.send || []).concat(id);
    index = JSON.stringify(d);
    return id;
  };
  return { books, files, parts, put, data: () => JSON.parse(index) };
}

async function pcSide(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-livres-android-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createBookStore({ dir: path.join(dir, 'Livres') });
  const add = async (bytes, name) => { const f = path.join(dir, name); fs.writeFileSync(f, bytes); return (await store.add(f)).book.id; };
  return { store, add, share: createBookShare({ store }) };
}

test('2.0.1 Android : les livres choisis passent dans les deux sens, en plusieurs morceaux', async t => {
  const pc = await pcSide(t), tel = phone();
  const big = pdfBytes('du PC', 2 * 1024 * 1024 + 500);
  const fromPc = await pc.add(big, 'Grand_livre.pdf');
  pc.store.set('send', [fromPc]);
  const fromPhone = tel.put(pdfBytes('du téléphone', 1024 * 1024 + 70), 'Du téléphone', true);
  const plan = pc.share.start(tel.books.demand());
  const asked = [], seen = [];
  const r = await tel.books.transfer(plan, async d => { asked.push(Object.keys(d)[0]); return pc.share.handle(d); }, (done, total) => seen.push([done, total]));
  assert.deepStrictEqual(r, { got: 1, sent: 1, failed: 0 });
  assert.ok(tel.files.get(fromPc).equals(big), 'le livre du PC arrive entier');
  assert.ok(pc.store.get(fromPhone), 'le livre du téléphone est rangé sur le PC');
  assert.deepStrictEqual(asked, ['get', 'get', 'get', 'put', 'put', 'done']);
  assert.strictEqual(seen[seen.length - 1][0], seen[seen.length - 1][1]);
  assert.deepStrictEqual(tel.data().settings.send, []);
  // au prochain échange, plus rien ne part : les deux côtés ont les mêmes livres
  const again = pc.share.start(tel.books.demand());
  assert.deepStrictEqual([again.send.length, again.want.length], [0, 0]);
});

test('2.0.1 Android : une coupure garde ce qui est arrivé, la place et les marque-pages se réunissent', async t => {
  const pc = await pcSide(t), tel = phone();
  const big = pdfBytes('coupé', 1024 * 1024 + 900);
  const id = await pc.add(big, 'Coupe.pdf');
  pc.store.set('send', [id]);
  let n = 0;
  const first = await tel.books.transfer(pc.share.start(tel.books.demand()), async d => (++n > 1 ? null : pc.share.handle(d)), () => {});
  assert.deepStrictEqual(first, { got: 0, sent: 0, failed: 1 });
  assert.strictEqual(tel.parts.get(id).length, 1024 * 1024);
  const second = await tel.books.transfer(pc.share.start(tel.books.demand()), async d => pc.share.handle(d), () => {});
  assert.deepStrictEqual(second, { got: 1, sent: 0, failed: 0 });
  assert.ok(tel.files.get(id).equals(big));
  pc.store.savePos(id, { page: 3 }, 0.5);
  pc.store.addMark(id, { page: 2, text: 'Une phrase.' });
  await tel.books.transfer(pc.share.start(tel.books.demand()), async d => pc.share.handle(d), () => {});
  const b = tel.data().books.find(x => x.id === id);
  assert.deepStrictEqual(b.pos, { page: 3 });
  assert.strictEqual(b.marks[0].text, 'Une phrase.');
});

test('2.0.1 Android : le lecteur et ses fichiers sont dans l\'APK, et son écran ne sort pas de l\'application', () => {
  const build = read('android/construire-apk.sh');
  for (const [, script] of read('src/lecture/books/reader.html').matchAll(/<script src="([^"]+)"/g)) {
    assert.ok(build.includes(path.basename(script).replace(/^/, '')) || /vendor\//.test(script), script + ' est copié par la construction');
  }
  assert.match(build, /cp -R "\$LIVRES\/vendor" "\$T\/assets\/lecture\/books\/"/);
  assert.match(read('android/AndroidManifest.xml'), /android:name="\.books\.BookActivity"\s+android:exported="false"/);
  const java = read('android/java/io/github/soryaluna/omnigaming/books/BookActivity.java');
  assert.match(java, /public boolean onRenderProcessGone\(WebView view, RenderProcessGoneDetail detail\)/);
  assert.match(java, /setAllowFileAccess\(false\)/);
  assert.match(read('android/web/index.html'), /connect-src 'none'/);
  assert.ok(!read('android/web/books.js').includes('fetch('), 'la page principale passe par le pont, sans requête');
  for (const f of ['android/web/books.js', 'src/lecture/books/meta.js', 'src/lecture/books/host-android.js']) assert.ok(!read(f).includes('\r'), f + ' : LF');
});
