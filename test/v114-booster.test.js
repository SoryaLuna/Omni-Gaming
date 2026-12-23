'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const booster = require('../src/renderer/roue/booster.js');
const roucards = require('../src/core/roucards');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('le paquet a toujours 10 cartes, la ou les gagnantes à la fin', () => {
  for (const total of [1, 2, 3, 9, 10, 11, 40, 500]) {
    for (const n of [1, 3, 10]) {
      if (n > total) continue;
      const winners = Array.from({ length: n }, (_, i) => total - 1 - i);
      for (let k = 0; k < 20; k++) {
        const deck = booster.buildDeck(total, winners);
        assert.strictEqual(deck.length, booster.SIZE);
        assert.deepStrictEqual(deck.slice(-n), winners);
        assert.ok(deck.every(i => i >= 0 && i < total));
      }
    }
  }
});

test('assez de choix : pas de doublon et pas de gagnant avant la fin', () => {
  for (let k = 0; k < 200; k++) {
    const deck = booster.buildDeck(30, [7]);
    assert.strictEqual(new Set(deck).size, 10);
    assert.strictEqual(deck.indexOf(7), 9);
  }
});

test('peu de choix : tous les choix apparaissent avant la dernière carte (on ne devine pas le gagnant)', () => {
  for (let k = 0; k < 200; k++) {
    for (const total of [2, 4, 9]) {
      const first = booster.buildDeck(total, [1]).slice(0, 9);
      assert.strictEqual(new Set(first).size, total);
    }
  }
});

test('le mélange des cartes est tiré au hasard sans biais', () => {
  let calls = 0;
  const source = { getRandomValues: (box) => { box[0] = calls++ === 0 ? 0xffffffff : 5; return box; } };
  assert.strictEqual(booster.randomInt(3, source), 2);   // la valeur hors limite est rejetée et retirée
  assert.strictEqual(calls, 2);
});

test('les jaquettes et les genres viennent du jeu qui porte ce nom', () => {
  const games = [
    { title: 'FINAL FANTASY XIV Online', cover: 'https://x/ff.jpg', genres: ['MMORPG'] },
    { title: 'Hades™', coverFallback: 'https://x/h.jpg', genres: ['Action', 'Rogue-like', 'Indé', 'RPG', 'Autre'] },
    { title: 'Portal', cover: 'https://x/p.jpg' },
    { title: 'Portal 2', cover: 'https://x/p2.jpg' }
  ];
  const cards = roucards.lookup(['Final Fantasy 14', 'Hades', 'Portal', 'Pizza'], games);
  assert.deepStrictEqual(cards['Final Fantasy 14'].sources, ['https://x/ff.jpg']);
  assert.strictEqual(cards.Hades.genres.length, 4);
  assert.deepStrictEqual(cards.Portal.sources, ['https://x/p.jpg']);
  assert.ok(!cards.Pizza);
});

test('les sons du booster : déchirure, frottement, pose et carte gagnante', () => {
  const made = [];
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = (kind) => ({ kind, type: '', frequency: param(), Q: param(), gain: param(), connect() {}, start() { made.push(kind); }, stop() {} });
  const ctx = {
    sampleRate: 8000,
    createBuffer: (c, len) => { const d = new Float32Array(len); return { getChannelData: () => d }; },
    createBufferSource: () => node('noise'),
    createBiquadFilter: () => node('filter'),
    createGain: () => node('gain'),
    createOscillator: () => node('tone')
  };
  const kit = booster.sounds(ctx, node('out'));
  for (const name of ['tear', 'crinkle', 'swish', 'place', 'rise', 'win']) {
    const before = made.length;
    kit[name](0, 0.3);
    assert.ok(made.length > before, name);
  }
});

test('la page de la roue charge le booster et propose ce réglage', () => {
  const html = read('src/renderer/roue/roue.html');
  assert.match(html, /<script data-omni src="booster\.js"><\/script>/);
  assert.match(html, /<option value="c">Booster/);
  const served = read('src/core/roue.js');
  assert.ok(served.includes('booster.js') && served.includes('booster.css'));
});
