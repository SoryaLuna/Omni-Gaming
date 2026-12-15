'use strict';
// 0.28.0 : aperçu en miniature de « Taille de l'interface » (shared/uipreview.js) : mêmes coefficients que le zoom réel, rien d'attendu, rien de changé.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const UP = require('../src/shared/uipreview');
const uiscale = require('../src/core/uiscale');

test('la miniature et le zoom réel utilisent exactement les mêmes coefficients', () => {
  assert.deepStrictEqual(UP.PREFS, uiscale.PREFS);
  assert.deepStrictEqual(Object.keys(UP.PREFS), ['tiny', 'small', 'auto', 'large', 'xlarge']);
});

test('plus la taille est grande, plus la barre, les filtres et les textes de la miniature sont grands ; les jaquettes gardent leur largeur', () => {
  const l = Object.keys(UP.PREFS).map(pref => UP.layout({ pref, saved: 'auto', viewW: 1920, viewH: 1080, frameW: 340 }));
  for (let i = 1; i < l.length; i++) {
    assert.ok(l[i].bar.h > l[i - 1].bar.h && l[i].chips.h > l[i - 1].chips.h && l[i].cards[0].cap.h > l[i - 1].cards[0].cap.h, 'taille ' + i);
    assert.ok(Math.abs(l[i].cards[0].w - l[0].cards[0].w) < 3, 'jaquettes de même largeur à quelques pixels près (les marges de la page grandissent un peu) : ' + l[i].cards[0].w + ' / ' + l[0].cards[0].w);
  }
  assert.deepStrictEqual(l.map(x => x.pct), [70, 85, 100, 115, 130]);
});

test('le choix enregistré est la référence : la miniature de ce choix ne dépend pas de la taille enregistrée', () => {
  // à 1080p avec « Auto » enregistré, ou à la même fenêtre physique avec « Grande » enregistré (la page est alors plus petite en pixels de page)
  const a = UP.layout({ pref: 'large', saved: 'auto', viewW: 1920, viewH: 1080, frameW: 340 });
  const b = UP.layout({ pref: 'large', saved: 'large', viewW: 1920 / 1.15, viewH: 1080 / 1.15, frameW: 340 });
  assert.strictEqual(a.rows, b.rows);
  assert.strictEqual(a.cols, b.cols);
  assert.ok(Math.abs(a.bar.h - b.bar.h) < 1e-6);
});

test('la miniature garde la forme de la fenêtre et ne dessine rien en dehors', () => {
  for (const [w, h] of [[1920, 1080], [1280, 720], [2560, 1080], [3440, 1440], [1000, 1000]]) {
    for (const pref of Object.keys(UP.PREFS)) {
      const l = UP.layout({ pref, saved: 'auto', viewW: w, viewH: h, frameW: 340 });
      assert.strictEqual(l.frameW, 340);
      assert.ok(l.frameH >= 100 && l.frameH <= 340, w + 'x' + h + ' : ' + l.frameH);
      assert.ok(l.cols >= 1 && l.rows >= 1);
      for (const c of l.cards) assert.ok(c.y < l.frameH && c.y + c.h <= l.frameH + 0.01 && c.x >= 0 && c.x + c.w <= l.frameW + 0.01, JSON.stringify(c));
    }
  }
});

test('valeurs absurdes : repli sur des valeurs sûres, jamais d\'erreur', () => {
  for (const o of [undefined, null, {}, { pref: 'zzz', saved: 'yyy', viewW: 0, viewH: -5, frameW: 'x' }]) {
    const l = UP.layout(o);
    assert.ok(Number.isFinite(l.frameW) && Number.isFinite(l.frameH) && l.cards.every(c => [c.x, c.y, c.w, c.h, c.cap.y, c.cap.h, c.cap.w].every(Number.isFinite)));
  }
});

test('phrase sous la miniature : le choix, son pourcentage, « choix actuel » pour celui qui est enregistré', () => {
  const l = UP.layout({ pref: 'small', saved: 'auto', viewW: 1920, viewH: 1080 });
  assert.match(UP.caption('Petite', l, false), /^Petite : textes et boutons à 85 % de la taille automatique\.$/);
  assert.match(UP.caption('Auto', l, true), /choix actuel/);
});

test('Options : la page charge le module ; l\'ancien aperçu « souris immobile » a disparu ; 0.40 : « Voir en direct (5 s) » est supprimé (la miniature reste)', () => {
  const root = path.join(__dirname, '..', 'src');
  assert.ok(/shared\/uipreview\.js/.test(fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8')));
  const app = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
  for (const f of ['renderer/app.js', 'main.js', 'preload.js', 'renderer/styles.css']) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/previewUiScale|scale-live|Voir en direct \(5 s\)|s-uiscale-live/.test(t), f + ' : plus rien de « Voir en direct (5 s) »');
  }
  assert.ok(/s-uiscale-prev/.test(app) && /UP\.layout/.test(app), 'la miniature (survol, clavier, manette) est toujours là');
});
