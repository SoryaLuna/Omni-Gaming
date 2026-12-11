'use strict';
const test = require('node:test');
const assert = require('node:assert');
const PF = require('../src/shared/padfilter');

const pad = (id, o) => Object.assign({ id, connected: true, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }, o || {});

test('les vraies manettes sont gardées (Xbox, PlayStation, Nintendo, génériques)', () => {
  for (const id of ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)', 'DualSense Wireless Controller',
    'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'Logitech Gamepad F310', '8BitDo Pro 2', 'Steam Virtual Gamepad']) {
    assert.strictEqual(PF.isGamepad(pad(id)), true, id);
  }
});

test('casques, claviers et souris déclarés comme manettes sont ignorés (Sony INZONE H9 II « Chat »)', () => {
  for (const id of ['INZONE H9 II Chat (Vendor: 054c Product: 0ee6)', 'INZONE H9 II', 'Sony INZONE H9 II Game', 'Logitech G PRO X Headset', 'Razer Kraken V3', 'SteelSeries Arctis Nova 7',
    'USB Audio Device', 'Casque sans fil', 'Razer BlackWidow Keyboard', 'Logitech Mouse', 'HyperX Cloud II Wireless', 'Corsair VOID Pro']) {
    assert.strictEqual(PF.isGamepad(pad(id)), false, id);
  }
});

test('forme : un appareil sans de quoi jouer n\'est pas une manette, même au nom neutre', () => {
  assert.strictEqual(PF.isGamepad(pad('Truc HID', { buttons: [{}, {}], mapping: '' })), false, '2 boutons seulement');
  assert.strictEqual(PF.isGamepad(pad('Truc HID', { mapping: '', axes: [0] })), false, 'pas assez d\'axes hors disposition standard');
  assert.strictEqual(PF.isGamepad(pad('Truc HID', { mapping: '', axes: [0, 0, 0, 0] })), true);
  assert.strictEqual(PF.isGamepad(pad('Xbox Wireless Controller', { connected: false })), false, 'débranchée');
  assert.strictEqual(PF.isGamepad(null), false);
  assert.strictEqual(PF.isGamepad('Xbox'), false, 'une simple chaîne n\'est pas un appareil');
});

test('realPads : ne garde que les vraies manettes et accepte les trous (null) de getGamepads()', () => {
  const list = [null, pad('INZONE H9 II Chat'), pad('Xbox Wireless Controller'), undefined];
  assert.deepStrictEqual(PF.realPads(list).map(p => p.id), ['Xbox Wireless Controller']);
  assert.deepStrictEqual(PF.realPads(null), []);
});

test('nom lisible : sans le détail technique', () => {
  assert.strictEqual(PF.shortName('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'), 'Xbox Wireless Controller');
  assert.strictEqual(PF.shortName(''), '');
  assert.strictEqual(PF.shortName(null), '');
});

test('toucher la manette : un bouton quelconque ou un stick poussé ; le casque ne compte jamais', () => {
  const p = pad('Xbox Wireless Controller');
  assert.strictEqual(PF.touched(p), false);
  p.buttons[11] = { pressed: true, value: 1 };
  assert.strictEqual(PF.touched(p), true, 'un bouton qui n\'a aucun rôle dans Omni compte quand même');
  const q = pad('Xbox Wireless Controller', { axes: [0, 0, 0, 0.8] });
  assert.strictEqual(PF.touched(q), true, 'stick droit poussé');
  assert.strictEqual(PF.touched(pad('Xbox Wireless Controller', { axes: [0.3, -0.2, 0.1, 0.4] })), false, 'petit mouvement sous la zone morte');
  const trig = pad('Xbox Wireless Controller'); trig.buttons[7] = { pressed: false, value: 0.7 };
  assert.strictEqual(PF.touched(trig), true, 'gâchette à moitié enfoncée');
  const hs = pad('INZONE H9 II Chat'); hs.buttons[0] = { pressed: true, value: 1 };
  assert.strictEqual(PF.touched(hs), false, 'un bouton du casque ne fait pas passer en mode manette');
  assert.strictEqual(PF.anyTouched([null, hs, p]), true);
  assert.strictEqual(PF.anyTouched([null, hs]), false);
});

test('souris : un vrai déplacement compte, un « mouvement » immobile non', () => {
  const w = PF.createPointerWatch(4);
  assert.strictEqual(w.moved(100, 100), false, 'première position : repère seulement');
  assert.strictEqual(w.moved(100, 100), false, 'même position (la page a changé sous le curseur)');
  assert.strictEqual(w.moved(101, 100), false, 'tremblement de 1 px');
  assert.strictEqual(w.moved(110, 100), true);
  assert.strictEqual(w.moved(110, 101), false);
  assert.strictEqual(w.moved(NaN, 3), false);
});

test('touches : Maj, Ctrl, Alt… seuls ne changent pas de mode', () => {
  for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']) assert.strictEqual(PF.isRealKey(k), false, k);
  for (const k of ['ArrowUp', 'a', 'Enter', 'Escape', ' ']) assert.strictEqual(PF.isRealKey(k), true, k);
});
