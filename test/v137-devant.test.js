'use strict';
// Omni Gaming 1.3.7 : « Select » maintenu et « Revenir à la page » pareils sur les Linux (GNOME, KDE) ; Firefox piloté sait quand il n'est plus devant.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createMediaFront } = require('../src/core/mediafront');
const { userJs } = require('../src/core/mediabidi');

// Une fenêtre qui se comporte comme sous Wayland : réduite, elle le reste tant qu'on ne l'a pas « restaurée ».
function fake(start) {
  const s = Object.assign({ focused: false, min: false, full: false, max: false, shown: true, gone: false }, start);
  const done = [];
  const w = {
    isDestroyed: () => s.gone, isFocused: () => s.focused, isMinimized: () => s.min, isFullScreen: () => s.full, isMaximized: () => s.max,
    minimize: () => { done.push('minimize'); s.min = true; s.focused = false; },
    restore: () => { done.push('restore'); s.min = false; },
    hide: () => { done.push('hide'); s.shown = false; s.focused = false; },
    show: () => { done.push('show'); s.shown = true; if (!s.min) s.focused = true; },
    setFullScreen: v => { done.push('full:' + v); s.full = v; },
    maximize: () => { done.push('maximize'); s.max = true; },
    moveTop: () => done.push('moveTop'), blur: () => done.push('blur')
  };
  return { w, s, done };
}
const make = (f, extra) => createMediaFront(Object.assign({ platform: 'linux', getWin: () => f.w, focus: () => f.done.push('focus'), later: fn => fn() }, extra));
const flush = () => new Promise(r => setTimeout(r, 20));

test('Windows : comme avant (restaurer, montrer, passer devant), et on laisse la place au retour', () => {
  const f = fake({ min: true });
  const front = make(f, { platform: 'win32' });
  front.on('home');
  assert.deepStrictEqual(f.done, ['restore', 'show', 'moveTop', 'focus']);
  f.done.length = 0; front.on('show');
  assert.deepStrictEqual(f.done, ['blur']);
});

test('Linux : « Select » maintenu remet une fenêtre neuve devant, sans toucher à la page', async () => {
  const f = fake({});
  await make(f).on('home');
  assert.deepStrictEqual(f.done, ['hide', 'show', 'focus']);
  assert.ok(f.s.shown && f.s.focused);
});

test('Linux : « Revenir à la page » réduit Omni ; le retour le restaure avant de le remontrer, plein écran compris', async () => {
  const f = fake({ full: true, focused: true });
  const front = make(f);
  front.on('show');
  assert.ok(f.s.min);
  f.s.full = false;   // le bureau ne dit plus « plein écran » d'une fenêtre réduite : on s'en souvient
  f.done.length = 0;
  await front.on('home');
  assert.deepStrictEqual(f.done, ['restore', 'hide', 'show', 'full:true', 'focus']);
  assert.ok(f.s.focused && !f.s.min);
});

test('Linux : en mode console, Omni revient toujours en plein écran ; en bureau agrandi, il reste agrandi', async () => {
  const c = fake({});
  await make(c, { isConsole: () => true }).on('home');
  assert.ok(c.done.includes('full:true'));
  const m = fake({ max: true });
  const front = make(m);
  front.on('show'); m.s.max = false;
  await front.on('home');
  assert.ok(m.done.includes('maximize'));
});

test('Linux avec KDE : si KWin suffit, la fenêtre n\'est ni cachée ni remontrée ; sinon on insiste', async () => {
  const ok = fake({});
  await make(ok, { kde: async () => { ok.s.focused = true; return true; } }).on('home');
  assert.ok(!ok.done.includes('hide'));
  const no = fake({});
  let asked = 0;
  await make(no, { kde: async () => { asked++; return true; } }).on('home');
  assert.deepStrictEqual(no.done.slice(0, 2), ['hide', 'show']);
  assert.strictEqual(asked, 2);
});

test('Linux : à la fermeture de la page, Omni revient ; déjà devant, il ne clignote pas', async () => {
  const f = fake({ focused: true });
  make(f).on('closed'); await flush();
  assert.deepStrictEqual(f.done, ['focus']);
  const g = fake({ min: true });
  make(g).on('timer'); await flush();
  assert.deepStrictEqual(g.done, ['restore', 'hide', 'show', 'focus']);
});

test('fenêtre fermée ou autre message : rien n\'est fait', async () => {
  const f = fake({ gone: true });
  make(f).on('home'); make(f).on('show'); await flush();
  assert.deepStrictEqual(f.done, []);
  const g = fake({});
  make(g).on('playing'); await flush();
  assert.deepStrictEqual(g.done, []);
});

test('Linux : la page n\'est plus réduite ; ailleurs elle l\'est toujours', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'mediaservice.js'), 'utf8');
  assert.match(src, /if \(o\.platform !== 'linux' && !apart\(mine\.screen\)\) await mine\.pilot\.hide\(\)/);
});

test('Firefox piloté : ses réglages d\'essais automatiques sont refusés (il se croyait toujours devant)', () => {
  const js = userJs();
  assert.match(js, /user_pref\("remote\.prefs\.recommended", false\);/);
  assert.doesNotMatch(js, /focusmanager\.testmode", true/);
});
