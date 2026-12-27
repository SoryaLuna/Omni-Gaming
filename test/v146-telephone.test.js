'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ps = require('../src/core/phonesync');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const post = (port, body) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: '/omni', method: 'POST' }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    res.on('error', reject);
  });
  req.on('error', reject);
  req.end(body);
});

test('1.4.6 la fenêtre du QR code se ferme après l\'envoi : la grosse liste arrive entière au téléphone', async () => {
  let server, sent = 0;
  const big = 'x'.repeat(6 * 1024 * 1024);
  // onSent ferme la porte tout de suite, comme la fenêtre du PC qui se ferme
  server = ps.createPhoneServer({ hosts: ['127.0.0.1'], listen: '127.0.0.1', port: 0, quiet: 0, onRequest: async () => ({ big }), onSent: () => { sent++; server.stop(); } });   // 1.4.12 : attente du 2e envoi nulle ici
  const r = await server.start();
  const res = await post(r.port, ps.seal(server.key, { app: 'omni-android' }, ps.AAD_REQ));
  assert.equal(res.status, 200);
  assert.equal(ps.unseal(server.key, res.body, ps.AAD_RES).big.length, big.length);
  await new Promise(done => setTimeout(done, 100));
  assert.equal(sent, 1);
});

test('1.4.6 une demande refusée ne ferme pas la fenêtre', async () => {
  let sent = 0;
  const server = ps.createPhoneServer({ hosts: ['127.0.0.1'], listen: '127.0.0.1', port: 0, onRequest: async () => { throw new Error('demande inconnue'); }, onSent: () => { sent++; } });
  const r = await server.start();
  const res = await post(r.port, ps.seal(server.key, { app: 'autre' }, ps.AAD_REQ));
  assert.equal(res.status, 500);
  await new Promise(done => setTimeout(done, 100));
  assert.equal(sent, 0);
  server.stop();
});

test('1.4.6 après la synchro : la fenêtre se ferme et un message le confirme, aussi sur la page Lecture', () => {
  assert.match(read('src/renderer/app.js'), /if \(box\) box\.close\(\);/);
  assert.match(read('src/preload.js'), /'lectureNotice'/);
  assert.match(read('src/lecture/ui/ui.js'), /message\.type === 'notice'/);
});
