'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/shared/palette');

test('palette : HEX, RGB, HSL se convertissent dans les deux sens', () => {
  assert.strictEqual(P.normHex('#abc'), '#AABBCC');
  assert.strictEqual(P.normHex('a78bfa'), '#A78BFA');
  assert.strictEqual(P.normHex('zzz', '#000000'), '#000000');
  assert.strictEqual(P.normHex('#12345'), '');
  assert.deepStrictEqual(P.hexToRgb('#A78BFA'), [167, 139, 250]);
  assert.strictEqual(P.rgbToHex(167, 139, 250), '#A78BFA');
  assert.strictEqual(P.rgbToHex(-5, 300, 12.4), '#00FF0C');
  assert.deepStrictEqual(P.rgbToHsl(255, 0, 0), [0, 100, 50]);
  assert.deepStrictEqual(P.rgbToHsl(0, 0, 0), [0, 0, 0]);
  assert.strictEqual(P.hslToHex(120, 100, 50), '#00FF00');
  for (const hex of ['#A78BFA', '#0B0B14', '#F4F2FA', '#FF8A4C', '#6FD08C', '#808080']) {
    const [h, s, l] = P.hexToHsl(hex);
    const back = P.hexToRgb(P.hslToHex(h, s, l));
    const orig = P.hexToRgb(hex);
    assert.ok(back.every((v, i) => Math.abs(v - orig[i]) <= 3), hex + ' → ' + back);   // l'arrondi des pourcentages tolère quelques unités
  }
});

test('palette : contraste WCAG (noir/blanc = 21, identique = 1)', () => {
  assert.ok(Math.abs(P.contrast('#000000', '#FFFFFF') - 21) < 0.01);
  assert.strictEqual(P.contrast('#123456', '#123456'), 1);
  assert.ok(P.isDark('#0B0B14') && !P.isDark('#F4F2FA'));
});

test('palette : règle de lisibilité — un texte trop proche du fond est corrigé (teinte gardée), un bon texte ne bouge pas', () => {
  const near = P.ensureContrast('#202020', '#1A1A1A', 7);
  assert.ok(P.contrast(near, '#1A1A1A') >= 7, near);
  const warm = P.ensureContrast('#4A3A2A', '#101010', 4.5);
  assert.ok(P.contrast(warm, '#101010') >= 4.5);
  const [h] = P.hexToHsl(warm);
  assert.ok(Math.abs(h - P.hexToHsl('#4A3A2A')[0]) <= 8, 'teinte gardée');
  assert.strictEqual(P.ensureContrast('#FFFFFF', '#000000', 7), '#FFFFFF');
  // sur fond clair on fonce
  assert.ok(P.contrast(P.ensureContrast('#DDDDDD', '#FFFFFF', 4.5), '#FFFFFF') >= 4.5);
});

test('palette : toutes les combinaisons restent lisibles, y compris les pires (texte = fond, accent = fond)', () => {
  const samples = [
    P.DEFAULT_CUSTOM, { bg: '#FFFFFF', surface: '#FFFFFF', accent: '#FFFFFF', text: '#FFFFFF' }, { bg: '#000000', surface: '#000000', accent: '#000000', text: '#000000' },
    { bg: '#808080', surface: '#808080', accent: '#808080', text: '#808080' }, { bg: '#FF0000', surface: '#00FF00', accent: '#0000FF', text: '#FFFF00' },
    { bg: '#F4F2FA', surface: '#FFFFFF', accent: '#F5B84B', text: '#E0E0E0' }, { bg: '#123456', surface: '#123457', accent: '#123458', text: '#123459' }
  ].concat(P.PRESETS);
  for (const s of samples) {
    const d = P.derive(s);
    const v = d.vars;
    for (const plane of [v['--bg'], v['--surface'], v['--surface2'], v['--sel']]) {
      assert.ok(P.contrast(v['--text'], plane) >= 7, JSON.stringify(s) + ' texte sur ' + plane + ' = ' + P.contrast(v['--text'], plane));
      assert.ok(P.contrast(v['--text2'], plane) >= 4.5, 'texte secondaire ' + JSON.stringify(s));
      assert.ok(P.contrast(v['--muted'], plane) >= 4.4, 'texte discret ' + JSON.stringify(s));
    }
    assert.ok(P.contrast(v['--on-accent'], v['--accent']) >= 4.5, 'texte sur bouton ' + JSON.stringify(s));
    assert.ok(P.contrast(v['--accent-text'], v['--surface']) >= 4.5 && P.contrast(v['--accent-text'], v['--bg']) >= 4.5, 'accent en texte ' + JSON.stringify(s));
    assert.ok(P.contrast(v['--accent'], v['--bg']) >= 3, 'contour visible ' + JSON.stringify(s));
    assert.ok(d.ratios.text >= 7 && d.ratios.focus >= 3);
    for (const [k, val] of Object.entries(v)) assert.ok(k === '--shade' ? /^\d+,\d+,\d+$/.test(val) : /^#[0-9A-F]{6}$/.test(val), k + '=' + val);
  }
});

test('palette : thème clair ou sombre déduit du fond, corrections signalées, valeurs de départ', () => {
  const dark = P.derive({ bg: '#0B0B14', surface: '#14141F', accent: '#A78BFA', text: '#F1F0FA' });
  assert.strictEqual(dark.base, 't-sombre'); assert.strictEqual(dark.dark, true);
  assert.deepStrictEqual(dark.fixes, [], 'rien à corriger');
  assert.strictEqual(dark.vars['--bg'], '#0B0B14'); assert.strictEqual(dark.vars['--accent'], '#A78BFA'); assert.strictEqual(dark.vars['--shade'], '11,11,20');
  const light = P.derive({ bg: '#F4F2FA', surface: '#FFFFFF', accent: '#6D4FD4', text: '#17151F' });
  assert.strictEqual(light.base, 't-clair');
  const bad = P.derive({ bg: '#101010', surface: '#181818', accent: '#111111', text: '#202020' });
  assert.deepStrictEqual(bad.fixes.sort(), ['accent', 'text']);
  // fond « mi-teinte » : ni blanc ni noir n'y sont lisibles, il est rapproché du côté choisi et la correction est signalée
  const mid = P.derive({ bg: '#808080', surface: '#8A8A8A', accent: '#F5B84B', text: '#FFFFFF' });
  assert.ok(mid.fixes.includes('bg') && mid.fixes.includes('surface'), mid.fixes.join(','));
  assert.ok(P.contrast(mid.vars['--text'], mid.vars['--bg']) >= 7);
  assert.deepStrictEqual(P.normalizeCustom(null), P.DEFAULT_CUSTOM);
  assert.deepStrictEqual(P.normalizeCustom({ bg: 'nope', accent: '#fff' }), Object.assign({}, P.DEFAULT_CUSTOM, { accent: '#FFFFFF' }));
  assert.ok(P.PRESETS.length >= 5 && new Set(P.PRESETS.map(p => p.id)).size === P.PRESETS.length);
});
