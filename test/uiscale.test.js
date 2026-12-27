'use strict';
const test = require('node:test');
const assert = require('node:assert');
const u = require('../src/core/uiscale');
// les calculs « plan de référence » sont ceux de la méthode B : on la demande explicitement (la méthode par défaut est A depuis la 0.23)
const cs = (o) => u.computeScale(Object.assign({ method: 'B' }, o));

const z = (width, height, extra) => cs(Object.assign({ width, height }, extra || {}));

test('repères : 1080p ×1, 1440p ×1,33, 4K UHD ×2, 8K ×4', () => {
  assert.strictEqual(z(1920, 1080), 1);
  assert.strictEqual(z(2560, 1440), 1.33);
  assert.strictEqual(z(3840, 2160), 2);
  assert.strictEqual(z(7680, 4320), 4);
});

test('résolutions intermédiaires : un zoom continu, jamais de marche', () => {
  assert.strictEqual(z(1280, 720), 0.66);
  assert.strictEqual(z(1366, 768), 0.71);
  assert.strictEqual(z(1600, 900), 0.83);
  assert.strictEqual(z(1920, 1080), 1);
  assert.strictEqual(z(2048, 1152), 1.06);
  assert.strictEqual(z(2560, 1440), 1.33);
  assert.strictEqual(z(3200, 1800), 1.66);
  assert.strictEqual(z(3840, 2160), 2);
  let prev = z(1280, 720);
  for (let h = 740; h <= 2160; h += 20) {
    const r = z(Math.round(h * 16 / 9), h);
    assert.ok(r >= prev, 'croissant à ' + h);
    assert.ok(r - prev < 0.04, 'pas de saut à ' + h + ' : ' + prev + ' → ' + r);
    prev = r;
  }
});

test('écrans larges 21/9 : même zoom que le 16/9 de même hauteur, la page est seulement plus large', () => {
  assert.strictEqual(z(2560, 1080), 1);
  assert.strictEqual(z(3440, 1440), 1.33);
  assert.strictEqual(z(5120, 2160), 2);
  assert.strictEqual(z(3840, 1600), 1.48);
  const v = u.virtualSize(3440, 1440, z(3440, 1440));
  assert.ok(v.width >= 2580 && v.width <= 2600, 'page virtuelle de ' + v.width + ' de large');
  assert.ok(v.height >= 1078 && v.height <= 1084);
});

test('écrans très larges 32/9 : même zoom que le 16/9 de même hauteur', () => {
  assert.strictEqual(z(3840, 1080), 1);
  assert.strictEqual(z(5120, 1440), 1.33);
  assert.strictEqual(z(7680, 2160), 2);
  const v = u.virtualSize(5120, 1440, z(5120, 1440));
  assert.ok(v.width >= 3840 && v.width <= 3860, 'page virtuelle de ' + v.width + ' de large');
});

test('écrans plus carrés (16/10, 4/3, 5/4) : la largeur décide, la page est un peu plus haute', () => {
  assert.strictEqual(z(1920, 1200), 1);
  assert.strictEqual(z(2560, 1600), 1.33);
  assert.strictEqual(z(1680, 1050), 0.87);
  assert.strictEqual(z(1600, 1200), 0.83);
  assert.strictEqual(z(1280, 1024), 0.66);
  for (const [w, h] of [[1920, 1200], [2560, 1600], [1680, 1050], [1600, 1200], [1280, 1024]]) {
    const v = u.virtualSize(w, h, z(w, h));
    assert.ok(v.width >= 1920 - 2 && v.height >= 1080 - 2, w + '×' + h + ' → ' + v.width + '×' + v.height + ' : jamais plus petit que le plan');
  }
});

test('quel que soit l\'écran, la page n\'est jamais plus petite que le plan 1920×1080', () => {
  for (const [w, h] of [[1280, 720], [1366, 768], [1440, 900], [1600, 900], [1920, 1080], [2560, 1080], [2560, 1440], [3440, 1440], [3840, 1080], [3840, 1600], [3840, 2160], [5120, 1440], [5120, 2160], [7680, 2160]]) {
    const v = u.virtualSize(w, h, z(w, h));
    assert.ok(v.width >= 1920 - 2 && v.height >= 1080 - 2, w + '×' + h + ' → ' + v.width + '×' + v.height);
    if (Math.abs(w / h - 16 / 9) < 0.02) assert.ok(v.height <= 1080 * 1.06, w + '×' + h + ' : en 16/9, pas beaucoup plus grand que le plan');
  }
});

test('l\'échelle de Windows n\'entre pas dans le calcul (on part de la taille de l\'écran)', () => {
  assert.strictEqual(cs({ width: 2560, height: 1440, dsf: 1.5 }), 1.33);
  assert.strictEqual(cs({ width: 2560, height: 1440, dsf: 1 }), 1.33);
  assert.strictEqual(cs({ width: 1920, height: 1080, dsf: 1.25, mode: 'bureau' }), 1);
  assert.strictEqual(cs({ width: 1920, height: 1080, mode: 'console' }), 0.8, '1.4.6 : la console est 20 % plus petite');
});

test('portrait : plan 1080×1920', () => {
  assert.strictEqual(z(1080, 1920), 1);
  assert.strictEqual(z(720, 1280), 0.66);
  assert.strictEqual(z(2160, 3840), 2);
  assert.deepStrictEqual(u.virtualSize(1080, 1920, 1), { width: 1080, height: 1920 });
});

test('« Taille de l\'interface » : très petite / plus petite / plus grande / très grande, en plus du calcul automatique', () => {
  assert.strictEqual(z(1920, 1080, { pref: 'tiny' }), 0.7);
  assert.strictEqual(z(1920, 1080, { pref: 'auto' }), 1);
  assert.strictEqual(z(1920, 1080, { pref: 'small' }), 0.85);
  assert.strictEqual(z(1920, 1080, { pref: 'large' }), 1.15);
  assert.strictEqual(z(1920, 1080, { pref: 'xlarge' }), 1.3);
  assert.strictEqual(z(1920, 1080, { pref: 'inconnu' }), 1, 'valeur inconnue : automatique');
  assert.strictEqual(z(3840, 2160, { pref: 'xlarge' }), 2.6);
  assert.deepStrictEqual(u.PREF_IDS.slice().sort(), ['auto', 'large', 'small', 'tiny', 'xlarge']);
});

test('valeurs absurdes : jamais de zoom hors limites ni de NaN', () => {
  for (const o of [{}, { width: 0, height: 0 }, { width: -5, height: 'x' }, { width: 100, height: 100 }, { width: 99999, height: 99999 }, { width: 99999, height: 99999, pref: 'xlarge' }, { winWidth: 10, winHeight: 10 }]) {
    const r = cs(o);
    assert.ok(Number.isFinite(r) && r >= u.MIN_ZOOM && r <= u.MAX_ZOOM, JSON.stringify(o) + ' → ' + r);
  }
  assert.strictEqual(cs(), 1);
});

test('la fenêtre décide quand on la donne (mode console), de façon continue', () => {
  const w = (ww, wh, extra) => cs(Object.assign({ width: 2560, height: 1440, winWidth: ww, winHeight: wh }, extra || {}));
  assert.strictEqual(w(1920, 1080), 1, 'fenêtre 1080p sur un écran 1440p');
  assert.strictEqual(w(1600, 900), 0.83);
  assert.strictEqual(w(2560, 1440), 1.33);
  assert.strictEqual(w(1000, 1000), 0.6, 'jamais sous le minimum');
  assert.strictEqual(w(1080, 1920), 1, 'fenêtre en portrait');
  assert.strictEqual(w(3440, 1440), 1.33, 'fenêtre 21/9 : la hauteur décide');
  assert.strictEqual(cs({ width: 1920, height: 1080, winWidth: 800, winHeight: 600 }), 0.6);
  let prev = 0;
  for (let px = 1280; px <= 3840; px += 40) {
    const r = w(px, Math.round(px * 9 / 16));
    assert.ok(r >= prev, 'croissant : ' + px);
    const v = u.virtualSize(px, Math.round(px * 9 / 16), r);
    assert.ok(v.width >= 1920 - 1 && v.width <= 1920 * 1.02, px + ' → ' + v.width + ' de large (le plan, à 2 % près)');
    prev = r;
  }
});

test('proportions d\'écran reconnues : 16/9, 16/10, 21/9, 32/9…', () => {
  const a = (w, h) => u.aspectOf(w, h).id;
  assert.strictEqual(a(1920, 1080), '16/9');
  assert.strictEqual(a(2560, 1440), '16/9');
  assert.strictEqual(a(3840, 2160), '16/9');
  assert.strictEqual(a(1366, 768), '16/9');
  assert.strictEqual(a(1920, 1200), '16/10');
  assert.strictEqual(a(1680, 1050), '16/10');
  assert.strictEqual(a(1600, 1200), '4/3');
  assert.strictEqual(a(1280, 1024), '5/4');
  assert.strictEqual(a(2560, 1080), '21/9');
  assert.strictEqual(a(3440, 1440), '21/9');
  assert.strictEqual(a(5120, 2160), '21/9');
  assert.strictEqual(a(3840, 1600), '21/9');
  assert.strictEqual(a(3840, 1080), '32/9');
  assert.strictEqual(a(5120, 1440), '32/9');
  assert.strictEqual(a(7680, 2160), '32/9');
  assert.strictEqual(a(1080, 1920), '16/9', 'portrait : même famille');
});

test('repère de résolution le plus proche', () => {
  const t = (w, h) => u.tierOf(w, h).id;
  assert.strictEqual(t(1280, 720), '720p');
  assert.strictEqual(t(1366, 768), '720p');
  assert.strictEqual(t(1600, 900), '1080p');
  assert.strictEqual(t(1920, 1080), '1080p');
  assert.strictEqual(t(2560, 1080), '1080p');
  assert.strictEqual(t(2560, 1440), '1440p');
  assert.strictEqual(t(3440, 1440), '1440p');
  assert.strictEqual(t(5120, 1440), '1440p');
  assert.strictEqual(t(3840, 2160), '2160p');
  assert.strictEqual(t(5120, 2160), '2160p');
  assert.strictEqual(t(7680, 4320), '4320p');
  assert.strictEqual(u.tierOf(3840, 2160).label, '4K UHD');
});

test('description pour la page Système', () => {
  const d = u.describe({ width: 3440, height: 1440, method: 'B' });
  assert.strictEqual(d.tier, '1440p');
  assert.strictEqual(d.aspect, '21/9');
  assert.strictEqual(d.zoom, 1.33);
  assert.strictEqual(d.wide, true);
  assert.strictEqual(d.ultra, false);
  assert.ok(d.virtual.width > 2500 && d.virtual.height <= 1084);
  const s = u.describe({ width: 3840, height: 1080, method: 'B' });
  assert.strictEqual(s.aspect, '32/9');
  assert.strictEqual(s.ultra, true);
  assert.deepStrictEqual(u.describe({ width: 1920, height: 1080, zoom: 1 }).virtual, { width: 1920, height: 1080 });
  const win = u.describe({ width: 2560, height: 1440, winWidth: 1920, winHeight: 1080, zoom: 1 });
  assert.deepStrictEqual(win.virtual, { width: 1920, height: 1080 }, 'la page virtuelle est celle de la fenêtre');
});


test('méthode A (échelle de Windows) : bureau = taille de Windows × réglage ; console = suit la fenêtre ; méthode B ou inconnue = plan 1080p partout', () => {
  const big = { width: 3840, height: 2160 };
  // B : le plan de référence décide dans les deux modes
  assert.strictEqual(cs(Object.assign({ method: 'B', mode: 'desktop' }, big)), 2);
  assert.strictEqual(u.computeScale(Object.assign({ mode: 'desktop' }, big)), 1, 'sans méthode : A (méthode retenue depuis la 0.23)');
  // A, bureau : ×1 (Windows a déjà appliqué son échelle), puis le réglage
  assert.strictEqual(cs(Object.assign({ method: 'A', mode: 'desktop' }, big)), 1);
  assert.strictEqual(cs({ method: 'A', mode: 'desktop', width: 1920, height: 1080, pref: 'large' }), 1.15);
  assert.strictEqual(cs({ method: 'A', mode: 'desktop', width: 2560, height: 1440, pref: 'small' }), 0.85);
  assert.strictEqual(cs({ method: 'a', mode: 'desktop', width: 2560, height: 1440, pref: 'xlarge' }), 1.3);
  // A, console : la taille suit la fenêtre, comme en B (et 20 % plus petite depuis la 1.4.6)
  assert.strictEqual(cs({ method: 'A', mode: 'console', width: 3840, height: 2160, winWidth: 3840, winHeight: 2160 }), 1.6);
  assert.strictEqual(cs({ method: 'A', mode: 'console', width: 2560, height: 1440, winWidth: 2560, winHeight: 1440 }), 1.06);
  assert.strictEqual(cs({ method: 'A', mode: 'console', width: 2560, height: 1440, winWidth: 1280, winHeight: 720 }), 0.6, 'jamais sous le minimum');
  assert.strictEqual(cs({ method: 'A', mode: 'console', width: 1920, height: 1080, pref: 'xlarge' }), 1.04, '« Très grande » redonne à peu près l\'ancienne taille');
  assert.strictEqual(cs({ method: 'B', mode: 'console', width: 3440, height: 1440 }), 1.06, '21/9 : la hauteur décide');
});

test('scale-method.txt : une lettre A ou B, commentaires ignorés, tout le reste = A', () => {
  assert.strictEqual(u.parseMethod('A'), 'A');
  assert.strictEqual(u.parseMethod('A\r\n'), 'A');
  assert.strictEqual(u.parseMethod('\uFEFF# Méthode\r\n# A ou B\r\nA\r\n'), 'A');
  assert.strictEqual(u.parseMethod('b'), 'B');
  for (const bad of ['', null, undefined, 'C', 'Autre', 'AB', '# A', 12]) assert.strictEqual(u.parseMethod(bad), 'A', String(bad));
  assert.strictEqual(u.describe({ width: 3840, height: 2160, method: 'A', mode: 'desktop' }).method, 'A');
  assert.strictEqual(u.describe({ width: 3840, height: 2160 }).method, 'A');
});
