'use strict';
// 2.0.2 : la nouvelle présentation des EPUB (titres des chapitres, ambiances, police de lecture).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const B = require('../src/lecture/books/formats.js');
const fflate = require('../src/lecture/books/vendor/fflate.js');
const { createBookStore } = require('../src/core/books');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const enc = s => new TextEncoder().encode(s);
const source = bytes => ({ size: bytes.length, read: async (o, n) => bytes.subarray(o, o + n) });
const container = '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';

function epub(manifest, extra) {
  const opf = '<package><metadata><dc:title>Essai</dc:title><dc:language>fr</dc:language></metadata><manifest>'
    + '<item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>'
    + manifest + '</manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>';
  const files = Object.assign({ mimetype: 'application/epub+zip', 'META-INF/container.xml': container, 'OEBPS/book.opf': opf,
    'OEBPS/text/ch1.xhtml': '<html><body><p>Un.</p></body></html>', 'OEBPS/text/ch2.xhtml': '<html><body><p>Deux.</p></body></html>' }, extra);
  return source(fflate.zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, enc(v)]))));
}

test('2.0.2 EPUB : les titres des chapitres viennent de la table des matières « nav »', async () => {
  const book = await B.epubOpen(epub('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', {
    'OEBPS/nav.xhtml': '<html><body><nav epub:type="landmarks"><a href="text/ch1.xhtml">Début</a></nav>'
      + '<nav epub:type="toc"><ol><li><a href="text/ch1.xhtml">La <em>première</em> marée</a></li><li><a href="text/ch2.xhtml#haut">Le phare &amp; la nuit</a></li>'
      + '<li><a href="text/ch2.xhtml#bas">Une sous-partie</a></li></ol></nav></body></html>' }));
  assert.equal(book.lang, 'fr');
  assert.equal(book.toc[book.spine[0].path], 'La première marée');
  assert.equal(book.toc[book.spine[1].path], 'Le phare & la nuit', 'le premier titre du fichier est gardé');
});

test('2.0.2 EPUB : sans « nav », les titres viennent du fichier NCX ; sans rien, le livre s\'ouvre quand même', async () => {
  const ncx = '<ncx><navMap><navPoint><navLabel><text>Prologue</text></navLabel><content src="text/ch1.xhtml"/></navPoint>'
    + '<navPoint><navLabel><text>Épilogue</text></navLabel><content src="text/ch2.xhtml#x"/></navPoint></navMap></ncx>';
  const book = await B.epubOpen(epub('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>', { 'OEBPS/toc.ncx': ncx }));
  assert.equal(book.toc[book.spine[0].path], 'Prologue');
  assert.equal(book.toc[book.spine[1].path], 'Épilogue');
  const bare = await B.epubOpen(epub('', {}));
  assert.deepEqual(bare.toc, {});
  const broken = await B.epubOpen(epub('<item id="ncx" href="absent.ncx" media-type="application/x-dtbncx+xml"/>', {}));
  assert.deepEqual(broken.toc, {});
});

test('2.0.2 lecteur : l\'ambiance choisie (papier, sépia, nuit) est gardée, et rien d\'autre n\'est accepté', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-amb-'));
  const store = createBookStore({ dir: path.join(dir, 'Livres') });
  assert.equal(store.set('ambiance', 'sepia'), true);
  assert.equal(store.set('ambiance', 'fluo'), false);
  assert.equal(createBookStore({ dir: path.join(dir, 'Livres') }).settings().ambiance, 'sepia');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('2.0.2 lecteur : la police Literata et sa licence sont fournies, sur PC comme dans l\'APK', () => {
  const dir = 'src/lecture/books/fonts';
  for (const set of ['latin', 'latin-ext']) {
    for (const face of ['400-normal', '400-italic', '600-normal', '700-normal', '700-italic']) {
      const f = path.join(root, dir, 'literata-' + set + '-' + face + '.woff2');
      assert.equal(fs.readFileSync(f).subarray(0, 4).toString('latin1'), 'wOF2', f);
    }
  }
  assert.match(read(dir + '/LICENSE-Literata-OFL.txt'), /SIL OPEN FONT LICENSE|SIL Open Font License/);
  assert.match(read('android/construire-apk.sh'), /cp -R "\$LIVRES\/fonts" "\$T\/assets\/lecture\/books\/"/);
  assert.match(read('src/lecture/books/assets.js'), /'\.woff2': 'font\/woff2'/);
  assert.match(read('android/java/io/github/soryaluna/omnigaming/books/BookActivity.java'), /font\/woff2/);
});
