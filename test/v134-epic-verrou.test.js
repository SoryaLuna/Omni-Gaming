// Omni Gaming 1.3.4 : Legendary ne fait qu'une chose à la fois (vu dans un journal Bazzite : « Failed to acquire installed data lock »).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const { createLegendary } = require('../src/core/epic');

function fake() {
  const children = [];
  const spawn = (_file, args) => {
    const c = new EventEmitter();
    c.args = args; c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.stdin = { write() {}, end() {} };
    c.killed = false;
    c.kill = () => { c.killed = true; setImmediate(() => c.emit('close', 1)); };
    c.finish = text => { c.stdout.emit('data', text || 'Install size: 2048.00 MiB\nDownload size: 1024.00 MiB\n'); c.emit('close', 0); };
    children.push(c);
    return c;
  };
  return { children, spawn };
}
const tick = () => new Promise(r => setTimeout(r, 30));
function make(f, logs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-verrou-'));
  return createLegendary({ resolveTool: async () => ({ ok: true, path: 'legendary' }), configDir: dir, tmpDir: dir, spawn: f.spawn, log: m => logs && logs.push(m) });
}

test('les tailles sont demandées une par une, et une seule fois pour le même jeu', async () => {
  const f = fake(), lg = make(f);
  const a = lg.installSize('Salt'), a2 = lg.installSize('Salt'), b = lg.installSize('Pepper');
  await tick();
  assert.strictEqual(f.children.length, 1, 'Pepper attend son tour');
  f.children[0].finish();
  await tick();
  assert.strictEqual(f.children.length, 2);
  f.children[1].finish();
  assert.ok((await a).installBytes > 0);
  assert.strictEqual(await a2, await a);
  assert.ok((await b).installBytes > 0);
});

test('une installation arrête la demande de taille en cours, et aucune ne démarre pendant qu\'elle tourne', async () => {
  const f = fake(), logs = [], lg = make(f, logs);
  const size = lg.installSize('Pepper');
  await tick();
  const run = await lg.startInstall('Salt', os.tmpdir(), null, { mode: 'install' });
  assert.strictEqual(f.children[0].killed, true);
  assert.strictEqual(f.children.length, 2, 'l\'installation est lancée');
  assert.strictEqual(await size, null);
  assert.strictEqual(await lg.installSize('Other'), null, 'pas de demande pendant l\'installation');
  assert.strictEqual(f.children.length, 2);
  f.children[1].emit('close', 0);
  assert.strictEqual((await run.done).code, 0);
  const after = lg.installSize('Other');
  await tick();
  assert.strictEqual(f.children.length, 3, 'après l\'installation, les tailles reviennent');
  f.children[2].finish();
  assert.ok((await after).installBytes > 0);
  assert.ok(!logs.some(m => /aucune taille lue/.test(m)), 'rien d\'alarmant dans le journal');
});
