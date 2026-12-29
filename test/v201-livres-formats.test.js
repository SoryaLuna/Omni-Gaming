'use strict';
// 2.0.1 : les livres en fichiers (PDF, EPUB, CBZ, CBR) : reconnaître, lire une archive, comprendre un EPUB, repérer une phrase.
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../src/lecture/books/formats.js');
const fflate = require('../src/lecture/books/vendor/fflate.js');

const enc = s => new TextEncoder().encode(s);
const source = bytes => ({ size: bytes.length, read: async (o, n) => bytes.subarray(o, o + n) });
const zip = files => fflate.zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? enc(v) : v])));
const container = '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
const opf = '<package><metadata><dc:title>Le Phare &amp; la mer</dc:title><dc:creator>Une autrice</dc:creator><meta name="cover" content="img"/></metadata>'
  + '<manifest><item id="img" href="images/c.jpg" media-type="image/jpeg"/><item id="c2" href="text/ch%202.xhtml" media-type="application/xhtml+xml"/>'
  + '<item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>';
const epubFiles = extra => Object.assign({ mimetype: 'application/epub+zip', 'META-INF/container.xml': container, 'OEBPS/book.opf': opf, 'OEBPS/images/c.jpg': new Uint8Array([255, 216, 255]),
  'OEBPS/text/ch1.xhtml': '<html><body><p>Un.</p></body></html>', 'OEBPS/text/ch 2.xhtml': '<html><body><p>Deux.</p></body></html>' }, extra);

test('livres : le format se reconnaît au contenu, pas seulement au nom', () => {
  assert.equal(B.formatOf(enc('%PDF-1.7\n'), 'a.pdf'), 'pdf');
  assert.equal(B.formatOf(zip(epubFiles()), 'roman.epub'), 'epub');
  assert.equal(B.formatOf(zip({ '1.jpg': 'x' }), 'bd.cbz'), 'cbz');
  assert.equal(B.formatOf(zip({ '1.jpg': 'x' }), 'bd.cbr'), 'cbz', 'un « cbr » qui est en réalité un ZIP');
  assert.equal(B.formatOf(enc('Rar!\x1a\x07\x00'), 'bd.cbr'), 'cbr');
  assert.equal(B.formatOf(enc('Rar!\x1a\x07\x00'), 'bd.cbz'), 'cbr');
  assert.equal(B.formatOf(enc('MZ programme'), 'faux.pdf'), '');
  assert.equal(B.formatOf(zip({ 'a.txt': 'x' }), 'archive.docx'), '');
  assert.equal(B.titleFromName('C:\\Livres\\Le_grand   voyage.tome 1.cbz'), 'Le grand voyage.tome 1');
});

test('livres : les pages d\'une bande dessinée sont rangées dans l\'ordre naturel, sans les fichiers cachés', async () => {
  const bytes = zip({ 'p10.png': 'a', 'p2.png': 'b', '__MACOSX/p1.png': 'c', '.cache/p3.jpg': 'd', 'infos.txt': 'e', 'p1.JPG': 'f' });
  const pages = B.comicPages(await B.zipList(source(bytes)));
  assert.deepEqual(pages.map(p => p.name), ['p1.JPG', 'p2.png', 'p10.png']);
  assert.equal(new TextDecoder().decode(await B.zipRead(source(bytes), pages[0])), 'f');
});

test('livres : une archive lue par morceaux rend les mêmes octets (compressé ou non)', async () => {
  const big = new Uint8Array(300000).map((v, i) => i % 7);
  const bytes = fflate.zipSync({ 'grand.png': big, 'brut.png': [big, { level: 0 }] });
  const list = await B.zipList(source(bytes));
  for (const e of list) assert.deepEqual(await B.zipRead(source(bytes), e), big);
});

test('livres : un fichier abîmé ou verrouillé est refusé avec une raison claire', async () => {
  await assert.rejects(() => B.zipList(source(enc('pas une archive'.repeat(10)))), e => e.code === 'damaged');
  const bytes = zip({ '1.jpg': 'x' });
  const [entry] = await B.zipList(source(bytes));
  await assert.rejects(() => B.zipRead(source(bytes), Object.assign({}, entry, { flags: 1 })), e => e.code === 'protected');
  await assert.rejects(() => B.zipRead(source(bytes), Object.assign({}, entry, { usize: 3e9 })), e => e.code === 'damaged');
});

test('livres : un EPUB donne son titre, son auteur, sa couverture et ses chapitres dans l\'ordre', async () => {
  const epub = await B.epubOpen(source(zip(epubFiles())));
  assert.equal(epub.title, 'Le Phare & la mer');
  assert.equal(epub.author, 'Une autrice');
  assert.equal(epub.cover, 'OEBPS/images/c.jpg');
  assert.deepEqual(epub.spine.map(s => s.path), ['OEBPS/text/ch1.xhtml', 'OEBPS/text/ch 2.xhtml']);
  assert.match(await epub.text(epub.spine[1].path), /Deux\./);
});

test('livres : un EPUB protégé n\'est pas ouvert, mais des polices brouillées sont admises', async () => {
  const enc1 = alg => '<encryption><EncryptedData><EncryptionMethod Algorithm="' + alg + '"/></EncryptedData></encryption>';
  await assert.rejects(() => B.epubOpen(source(zip(epubFiles({ 'META-INF/encryption.xml': enc1('http://www.w3.org/2001/04/xmlenc#aes128-cbc') })))), e => e.code === 'protected');
  const fonts = await B.epubOpen(source(zip(epubFiles({ 'META-INF/encryption.xml': enc1('http://www.idpf.org/2008/embedding') }))));
  assert.equal(fonts.spine.length, 2);
});

test('livres : un chemin de l\'archive ne sort jamais de l\'archive', () => {
  assert.equal(B.resolvePath('OEBPS/book.opf', '../../../etc/passwd'), 'etc/passwd');
  assert.equal(B.resolvePath('a/b/c.xhtml', '../img/x.png#y'), 'a/img/x.png');
});

test('livres : la phrase touchée est retrouvée en entier', () => {
  const t = 'Il pleuvait. La gardienne alluma la lampe ! Puis « tout va bien ? » demanda-t-elle.\nNouveau paragraphe sans point';
  assert.equal(B.sentenceAt(t, t.indexOf('alluma')).text, 'La gardienne alluma la lampe !');
  assert.equal(B.sentenceAt(t, 0).text, 'Il pleuvait.');
  assert.equal(B.sentenceAt(t, t.indexOf('paragraphe')).text, 'Nouveau paragraphe sans point');
  const s = B.sentenceAt(t, t.indexOf('alluma'));
  assert.equal(t.slice(s.start, s.end), 'La gardienne alluma la lampe !');
  assert.equal(B.sentenceAt('', 3).text, '');
});

test('livres : la part lue est calculée pour chaque format', () => {
  assert.equal(B.ratioOf('pdf', { page: 4 }, 10), 0.5);
  assert.equal(B.ratioOf('cbz', null, 10), 0);
  assert.equal(B.ratioOf('epub', { ch: 1, off: 50 }, 2, [100, 100]), 0.75);
});
