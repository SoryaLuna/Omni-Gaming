'use strict';
// 1.4.14 : la porte du téléphone attend assez longtemps, dit ce qu'elle reçoit ; « Synchroniser (QR code) » et « Importer » sur la page Cartes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));
const ask = (port, method, body) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: method === 'GET' ? '/' : '/omni', method }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.on('error', reject);
  req.end(body);
});

test('téléphone : longue attente après la lecture, courte après les cartes, et chaque contact est noté', async () => {
  const ps = require('../src/core/phonesync');
  let done = 0;
  const notes = [];
  const server = ps.createPhoneServer({ hosts: ['127.0.0.1'], listen: '127.0.0.1', port: 0, quiet: 60, first: 600, onRequest: async () => ({}), onSent: () => done++, onNote: t => notes.push(t) });
  const r = await server.start();
  assert.equal(await ask(r.port, 'GET'), 404);
  assert.match(notes[0], /le PC est joignable/);
  assert.equal(await ask(r.port, 'POST', ps.seal(server.key, { boosters: [], wheels: [] }, ps.AAD_REQ)), 200);
  await wait(200);
  assert.equal(done, 0, 'après la simple lecture, le PC attend encore les cartes');
  assert.equal(await ask(r.port, 'POST', ps.seal(server.key, { boosters: [], wheels: [], cards: { cards: {} } }, ps.AAD_REQ)), 200);
  await wait(200);
  assert.equal(done, 1);
  assert.equal(await ask(r.port, 'POST', 'n importe quoi'), 403);
  assert.ok(notes.includes('demande reçue.') && notes.some(n => /ancien QR code/.test(n)));
  server.stop();
  const source = read('src/core/phonesync.js');
  assert.match(source, /const QUIET = 20000, FIRST = 90000;/);
});

test('PC : aucune étape ne reste muette, le journal donne le port et la version, la fenêtre confirme', () => {
  const main = read('src/main.js');
  assert.match(main, /await within\(run\(read, keep\), 'mémoire de la roue muette'\)/);
  assert.match(main, /await within\(multimedia\(\)\.state\(\), 'liste des plateformes muette'\)/);
  assert.match(main, /onNote: text => log\('Téléphone : ' \+ text\.split\(os\.homedir\(\)\)\.join\('~'\)\)/);
  assert.match(main, /en attente sur le réseau local, port ' \+ r\.port/);
  assert.match(main, /log\('Démarrage — Omni ' \+ app\.getVersion\(\)/);
  assert.match(read('src/renderer/app.js'), /ev\.type === 'received'/);
});

test('page « Cartes » : un bouton QR code qui envoie et reçoit, et « Importer » pour un fichier', () => {
  const js = read('src/renderer/cartes.js');
  assert.match(js, /id: 'omc-send'[^\n]*onclick: openPhoneModal \}, icon\('qr', 18\), h\('span', null, 'Synchroniser \(QR code\)'\)\)/);
  assert.match(js, /id: 'omc-receive'[\s\S]{0,400}'Importer'\)\)/);
  assert.doesNotMatch(js, /'Recevoir'|'Envoyer au téléphone'/);
  assert.match(read('src/renderer/app.js'), /\n    qr: 'M4 4h6v6H4z/);
});
