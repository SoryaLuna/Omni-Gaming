'use strict';
// 1.4.12 : synchronisation du téléphone en deux envois, clavier à l'écran partout en mode console, « Pour toi » sur toute la largeur.
// Rien de réel n'est touché : faux dossiers, faux programmes, faux affichage.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));

const post = (port, body) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: '/omni', method: 'POST' }, res => {
    const c = [];
    res.on('data', d => c.push(d));
    res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(c) }));
  });
  req.on('error', reject);
  req.end(body);
});

test('téléphone : la porte reste ouverte entre les deux envois, et « fini » n\'est dit qu\'une fois le téléphone silencieux', async () => {
  const ps = require('../src/core/phonesync');
  let done = 0;
  const got = [];
  const server = ps.createPhoneServer({ hosts: ['127.0.0.1'], listen: '127.0.0.1', port: 0, quiet: 120, onRequest: async d => { got.push(d.n); return { n: d.n }; }, onSent: () => { done++; server.stop(); } });
  const r = await server.start();
  const send = n => post(r.port, ps.seal(server.key, { n }, ps.AAD_REQ));
  assert.equal((await send(1)).status, 200);
  await wait(40);
  assert.equal(done, 0, 'rien n\'est fini après le premier envoi');
  const second = await send(2);
  assert.equal(second.status, 200, 'le deuxième envoi passe');
  assert.equal(ps.unseal(server.key, second.body, ps.AAD_RES).n, 2);
  await wait(300);
  assert.equal(done, 1);
  assert.deepEqual(got, [1, 2]);
  await assert.rejects(send(3), /ECONNREFUSED|socket hang up/, 'puis la porte est fermée');
});

test('clavier à l\'écran : rangées AZERTY, QWERTY, symboles ; la manette tape, efface, met en majuscules et ferme', () => {
  const O = require('../src/shared/osk');
  assert.equal(O.rows({ layout: 'azerty' })[1].join(''), 'azertyuiop');
  assert.equal(O.rows({ layout: 'qwerty', upper: true })[1].join(''), 'QWERTYUIOP');
  assert.ok(O.rows({ symbols: true }).flat().includes('@'));
  assert.equal(O.nearest(10, 0.99), 9);

  // un faux affichage, juste assez pour le clavier
  const node = tag => {
    const n = { tag, children: [], className: '', textContent_: '', style: {}, listeners: {},
      classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, focus() {}, addEventListener(k, f) { n.listeners[k] = f; },
      appendChild(c) { n.children.push(c); c.parent = n; return c; }, remove() { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); },
      get textContent() { return n.textContent_; }, set textContent(v) { n.textContent_ = String(v); if (v === '') n.children.length = 0; },
      get firstChild() { return n.children[0]; }, offsetHeight: 300 };
    return n;
  };
  const doc = { createElement: node, body: node('body'), documentElement: node('html'), addEventListener() {}, removeEventListener() {} };
  const seen = { typed: '', erased: 0, values: [], closed: [] };
  const k = O.create({ doc });
  k.open({ secret: true, onText: c => { seen.typed += c; }, onErase: () => { seen.erased++; }, onChange: v => seen.values.push(v), onClose: h => seen.closed.push(h) });
  assert.ok(k.isOpen());
  k.pad('ok'); k.pad('right'); k.pad('ok');            // a, z
  k.pad('lb'); k.pad('ok'); k.pad('ok');               // Z puis z : une seule majuscule
  k.pad('y'); k.pad('x');                              // espace puis effacer
  assert.equal(seen.typed, 'azZz ');
  assert.equal(seen.erased, 1);
  assert.equal(k.value(), 'azZz');
  const field = doc.body.children[0].children[0].children[0].children[1];
  assert.equal(field.textContent, '••••', 'un mot de passe reste en points');
  assert.equal(k.pad('menu'), false, 'le Menu ferme le clavier puis s\'ouvre');
  assert.equal(k.isOpen(), false);
  assert.deepEqual(seen.closed, ['back']);
  assert.equal(doc.body.children.length, 0);
});

test('fenêtre ordinaire : Y demande le clavier, Start met en plein écran, Select + Start ne fait que fermer', () => {
  const pm = require('../src/shared/padmouse');
  const pad = on => { const b = []; for (const i of on) b[i] = true; return { b, a: [0, 0, 0, 0] }; };
  const p = pm.create();
  let t = 0;
  const go = on => p.step(pad(on), (t += 16), true);
  go([]);
  assert.deepEqual(go([3]), { kb: true });
  go([]);
  assert.deepEqual(go([9]), { k: 'f' });
  go([]);
  go([8]);
  assert.equal((go([8, 9]) || {}).k, undefined);
});

test('clavier à l\'écran → fenêtre : la manette ne peut pas envoyer de texte, et le texte part après le retour à la fenêtre', () => {
  const { lines } = require('../src/core/winmouse');
  assert.deepEqual(lines({ t: 'a b+é' }), ['S ' + Buffer.from('a b+é').toString('base64')]);
  const win = require('../src/core/winmouse').SCRIPT;
  assert.match(win, /'S' \{ if \(Test-Mine\)/, 'tapé seulement si la bonne fenêtre est devant');
  assert.ok(/^[\x00-\x7f]*$/.test(win));
  const svc = read('src/core/mediaservice.js');
  assert.match(svc, /delete rest\.t;\s+o\.mouse\.send\(rest\);/);
  assert.match(svc, /emit\(\{ type: 'show' \}\);\s+o\.mouse\.focus\(\);/);
  assert.doesNotMatch(svc.slice(svc.indexOf('async function type(text, enter)'), svc.indexOf('async function type(text, enter)') + 800), /log\(/, 'rien dans le journal');
});

test('Linux : la disposition du clavier est lue (KDE, GNOME, localectl)', async () => {
  const { detectLayout } = require('../src/core/linuxmouse');
  const exec = answers => async (file) => (answers[file] ? { code: 0, stdout: answers[file] } : { code: 1, stdout: '' });
  assert.deepEqual(await detectLayout({ exec: exec({ cat: '[Layout]\nLayoutList=fr,us\nVariantList=oss,\n' }), home: '/h', env: { XDG_CURRENT_DESKTOP: 'KDE' } }), { layout: 'fr', variant: 'oss' });
  assert.deepEqual(await detectLayout({ exec: exec({ gsettings: "[('xkb', 'be'), ('xkb', 'us')]" }), home: '/h', env: { XDG_CURRENT_DESKTOP: 'GNOME' } }), { layout: 'be', variant: '' });
  assert.deepEqual(await detectLayout({ exec: exec({ localectl: '   X11 Layout: ch\n  X11 Variant: fr\n' }), home: '/h', env: {} }), { layout: 'ch', variant: 'fr' });
  assert.deepEqual(await detectLayout({ exec: exec({}), home: '/h', env: {}, lang: 'fr' }), { layout: 'fr', variant: '' });
});

test('Linux : chaque caractère tapé par l\'assistant ressort juste avec la disposition du système', t => {
  const script = require('../src/core/linuxmouse').SCRIPT;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-1412-'));
  const helper = path.join(dir, 'h.py');
  fs.writeFileSync(helper, script);
  // On remplace le matériel par une liste d'événements, puis on relit ces événements avec libxkbcommon, comme le ferait le bureau.
  const check = `
import sys, io, os, fcntl, struct, base64, ctypes, runpy, unicodedata
try:
    x = ctypes.CDLL('libxkbcommon.so.0')
except OSError:
    print('SKIP'); sys.exit(0)
P, U = ctypes.c_void_p, ctypes.c_uint32
class N(ctypes.Structure): _fields_ = [(n, ctypes.c_char_p) for n in ('rules','model','layout','variant','options')]
x.xkb_context_new.restype = P; x.xkb_keymap_new_from_names.restype = P; x.xkb_keymap_new_from_names.argtypes = [P, ctypes.POINTER(N), ctypes.c_int]
x.xkb_state_new.restype = P; x.xkb_state_new.argtypes = [P]; x.xkb_state_update_key.argtypes = [P, U, ctypes.c_int]
x.xkb_state_key_get_one_sym.restype = U; x.xkb_state_key_get_one_sym.argtypes = [P, U]; x.xkb_keysym_to_utf32.restype = U; x.xkb_keysym_to_utf32.argtypes = [U]
TEXT = 'Abc 0123 @#{}[]^~|\\\\\\\\ &"(-_)= àéèùç €!?:;.,$*'
DEAD = {0xFE50: '\\u0300', 0xFE51: '\\u0301', 0xFE52: '\\u0302', 0xFE53: '\\u0303', 0xFE57: '\\u0308', 0xFE5B: '\\u0327'}
ALONE = {'\\u0300': '\`', '\\u0301': '\\u00b4', '\\u0302': '^', '\\u0303': '~', '\\u0308': '\\u00a8'}
real = (os.open, os.write, os.close)
for layout, variant in (('fr', ''), ('be', ''), ('us', ''), ('de', '')):
    events = []
    fcntl.ioctl = lambda *a: 0
    os.open = lambda p, f, *a: 100 if 'uinput' in p else real[0](p, f, *a)
    os.write = lambda fd, b: events.extend(struct.unpack_from('llHHi', b, i)[2:] for i in range(0, len(b), struct.calcsize('llHHi'))) if fd == 100 else real[1](fd, b)
    os.close = lambda fd: None if fd == 100 else real[2](fd)
    text = TEXT if layout != 'us' else ''.join(c for c in TEXT if ord(c) < 128)
    if layout == 'de': text = text.replace('\\u00e7', '')
    out, said = sys.stdout, io.StringIO()
    sys.stdin, sys.stdout, sys.argv = io.StringIO('S ' + base64.b64encode(text.encode()).decode() + '\\n'), said, ['h', '/dev/uinput', layout, variant]
    runpy.run_path(sys.argv[0] if False else r'${helper.replace(/\\/g, '\\\\')}', run_name='__main__')
    sys.stdout = out; os.open, os.write, os.close = real
    st = x.xkb_state_new(x.xkb_keymap_new_from_names(x.xkb_context_new(0), ctypes.byref(N(None, None, layout.encode(), None, None)), 0))
    got, pending = '', ''
    for kind, code, val in events:
        if kind != 1 or code >= 256: continue
        if val == 1 and code not in (42, 100):
            sym = x.xkb_state_key_get_one_sym(st, code + 8)
            if sym in DEAD: pending = DEAD[sym]
            else:
                c = chr(x.xkb_keysym_to_utf32(sym))
                got += (ALONE[pending] if c == ' ' else unicodedata.normalize('NFC', c + pending)) if pending else c
                pending = ''
        x.xkb_state_update_key(st, code + 8, 1 if val else 0)
    if got != text or 'skip' in said.getvalue(): print('ERREUR', layout, repr(got), repr(text)); sys.exit(1)
print('OK')
`;
  fs.writeFileSync(path.join(dir, 'check.py'), check);
  let out = '';
  try { out = execFileSync('python3', ['-I', path.join(dir, 'check.py')], { encoding: 'utf8' }); }
  catch (e) { if (e.code === 'ENOENT') { t.skip('Python absent'); return; } assert.fail(String(e.stdout || e.message)); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
  if (/^SKIP/.test(out)) t.skip('libxkbcommon absente');
  else assert.match(out, /^OK/);
});

test('mode console : « Pour toi » prend toute la largeur, les rubriques restent en haut, la manette n\'avale plus « gauche / droite »', () => {
  const css = read('src/renderer/console2.css'), js = read('src/renderer/console.js');
  assert.match(css, /html\.console #main\.page-center>\*[^{]*\{max-width:none\}/);
  assert.match(css, /#main>#fy-tabs\{position:sticky;top:96px/);
  assert.match(js, /a\.id === 'c-sync-lib' \|\| a\.id === 'c-sort-btn' \|\| a\.id === 'c-search'/);
  assert.match(js, /function tabsNav\(dir, a\)/);
  assert.match(js, /if \(oskOpen\(\) && Osk\.pad\(k\)\)/);
  assert.match(js, /if \(isTyping\(e\)\) \{ if \(C\.device === 'pad'\) oskForInput\(e\); return; \}/);
  for (const f of ['src/renderer/index.html', 'src/lecture/ui/index.html']) assert.match(read(f), /shared\/osk\.js[\s\S]*|shared\/osk\.css[\s\S]*/, f);
});

test('Boutique et Social : la page dit seulement si le champ est un champ de texte, jamais ce qu\'il contient', () => {
  const view = read('src/shop-view.js');
  const field = view.slice(view.indexOf('const FIELD_JS'), view.indexOf('const FIELD_JS') + 500);
  assert.doesNotMatch(field, /\.value\b/);
  assert.match(field, /secret:t==="INPUT"&&k==="password"/);
  const type = view.slice(view.indexOf('async function type(action, value)'), view.indexOf('return { type, exitFull'));
  assert.doesNotMatch(type, /log\(/);
});
