// 2.0.1 : « Mes fichiers » (MP3, MP4) : la liste, le refus du reste, les chemins jamais donnés à la page, et la lecture avec « Range ».
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMediaFiles, serve } = require('../src/core/mediafiles');

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-fichiers-'));
  const music = path.join(home, 'Musique');
  fs.mkdirSync(path.join(music, 'Album'), { recursive: true });
  fs.writeFileSync(path.join(music, 'Album', 'piste 2.mp3'), Buffer.from('0123456789'));
  fs.writeFileSync(path.join(music, 'Album', 'piste 10.mp3'), Buffer.from('abc'));
  fs.writeFileSync(path.join(music, 'film.MP4'), Buffer.from('xyz'));
  fs.writeFileSync(path.join(music, 'note.txt'), 'non');
  fs.writeFileSync(path.join(music, '.cache.mp3'), 'non');
  return { home, music, media: createMediaFiles({ dir: path.join(home, 'Multimedia'), now: () => 1000 }) };
}
const read = stream => new Promise((resolve, reject) => { const parts = []; stream.on('data', d => parts.push(d)); stream.on('end', () => resolve(Buffer.concat(parts).toString())); stream.on('error', reject); });

test('un dossier ajouté : musiques et vidéos seulement, rangées comme on compte, sans chemin pour la page', () => {
  const t = setup();
  assert.equal(t.media.add([t.music]), 3);
  assert.equal(t.media.add([t.music]), 0, 'pas de doublon');
  const list = t.media.list();
  assert.deepEqual(list.map(i => i.name), ['piste 2', 'piste 10', 'film']);
  assert.deepEqual(list.map(i => i.kind), ['audio', 'audio', 'video']);
  assert.ok(!JSON.stringify(list).includes(t.home), 'aucun chemin du disque');
  fs.rmSync(t.home, { recursive: true, force: true });
});

test('lecture : seuls les fichiers de la liste sont servis, en entier ou par morceaux', async () => {
  const t = setup();
  t.media.add([t.music]);
  const id = t.media.list()[0].id;
  const all = serve(t.media, 'omni-media://file/' + id, null);
  assert.equal(all.status, 200);
  assert.equal(all.headers['Content-Type'], 'audio/mpeg');
  assert.equal(await read(all.stream), '0123456789');
  const part = serve(t.media, 'omni-media://file/' + id, 'bytes=2-5');
  assert.equal(part.status, 206);
  assert.equal(part.headers['Content-Range'], 'bytes 2-5/10');
  assert.equal(await read(part.stream), '2345');
  const end = serve(t.media, 'omni-media://file/' + id, 'bytes=-3');
  assert.equal(await read(end.stream), '789');
  assert.equal(serve(t.media, 'omni-media://file/' + id, 'bytes=50-').status, 416);
  for (const bad of ['omni-media://file/0000000000000000', 'omni-media://file/../../etc/passwd', 'omni-media://autre/' + id, 'file:///etc/passwd']) {
    assert.equal(serve(t.media, bad, null).status, 404, bad);
  }
  fs.rmSync(t.home, { recursive: true, force: true });
});

test('la place est retenue, un fichier disparu est signalé, « retirer » laisse le fichier sur le disque', () => {
  const t = setup();
  t.media.add([t.music]);
  const [a, b] = t.media.list();
  assert.ok(t.media.position(a.id, 42.4, 300));
  assert.equal(t.media.list()[0].pos, 42);
  t.media.position(a.id, 295, 300);
  assert.equal(t.media.list()[0].pos, 0, 'presque fini : depuis le début');
  fs.rmSync(path.join(t.music, 'Album', 'piste 10.mp3'));
  assert.equal(t.media.list().find(i => i.id === b.id).missing, true);
  assert.equal(t.media.clean(), 1);
  assert.ok(t.media.remove(a.id));
  assert.ok(fs.existsSync(path.join(t.music, 'Album', 'piste 2.mp3')));
  fs.rmSync(t.home, { recursive: true, force: true });
});

test('la page n\'autorise que les adresses privées des fichiers de la liste et des radios, et le lecteur est chargé', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
  assert.ok(html.includes('media-src omni-media: omni-radio:;'));   // 2.1.5 : la radio (core/radio.js), jamais une adresse d'internet directement
  assert.ok(html.includes('<script src="player.js"></script>') && html.includes('href="player.css"'));
  const booster = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/roue/booster.js'), 'utf8');
  assert.ok(booster.includes('href="#bo-omni-mark"') && !booster.includes('href="#omni-mark"'), 'le booster a son propre logo');
  const wheel = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/roue/omni.js'), 'utf8');
  assert.ok(!wheel.includes('#omni-g stop'), 'le logo ne prend plus les couleurs de la roue');
});
