'use strict';
// Omni 1.4.10 (demandé) : la manette dans une fenêtre ordinaire, sous Linux.
// Comme core/winmouse.js sous Windows : Omni lit la manette (shared/padmouse.js) et un petit assistant la traduit. Ici, c'est un script Python qui crée une
// souris et un clavier virtuels (« uinput », la même technique que Steam Input) : cela ne dépend ni de X11 ou Wayland, ni du bureau (KDE, GNOME).
// Aucun mot de passe : le droit d'écrire dans /dev/uinput est donné par le système (les règles udev de Steam le donnent). Rien n'est lu à l'écran, et le
// navigateur reste un navigateur ordinaire. Python : celui du système, sinon celui qu'Omni télécharge déjà pour ses outils (core/pyruntime.js).
// Limite : Linux ne dit pas à un programme quelle fenêtre est devant. Omni n'envoie donc rien quand lui-même est devant ou qu'un jeu qu'il a lancé tourne,
// et l'assistant s'arrête avec la fenêtre.

const nodePath = require('path');
const { constants } = require('fs');
const { lines } = require('./winmouse');

// Les mêmes touches que sous Windows, avec les codes de Linux. « Retour » : Alt + flèche gauche, compris par tous les navigateurs.
const KEYS = { left: '105', up: '103', right: '106', down: '108', space: '57', enter: '28', back: '56+105', f: '33' };

// Une ligne reçue : « M dx dy », « W cran » (120 = un cran), « D », « U », « K code[+code] », « H » (maintien de Select), « C » (fermer),
// « S texte en base64 » (1.4.12, clavier à l'écran : tapé selon la disposition du clavier du système, avec libxkbcommon présente sur tout bureau Linux).
// Il répond « ready », « fail <raison> », « home » ou « close ».
const SCRIPT = [
  '# Ecrit par Omni : la manette devient une souris et quelques touches pour une fenetre ordinaire.',
  'import base64, ctypes, errno, fcntl, os, struct, sys, time, unicodedata',
  '',
  'EV_SYN, EV_KEY, EV_REL = 0, 1, 2',
  'REL_X, REL_Y, REL_HWHEEL, REL_WHEEL, REL_WHEEL_HI_RES = 0, 1, 6, 8, 11',
  'BTN_LEFT, BTN_RIGHT, BTN_MIDDLE = 0x110, 0x111, 0x112',
  'UI_DEV_CREATE, UI_DEV_DESTROY, UI_DEV_SETUP = 0x5501, 0x5502, 0x405C5503',
  'UI_SET_EVBIT, UI_SET_KEYBIT, UI_SET_RELBIT = 0x40045564, 0x40045565, 0x40045566',
  "PATH = sys.argv[1] if len(sys.argv) > 1 else '/dev/uinput'",
  '',
  'def say(text):',
  "    sys.stdout.write(text + '\\n')",
  '    sys.stdout.flush()',
  '',
  'def device(name, product, keys, rels):',
  '    fd = os.open(PATH, os.O_WRONLY | os.O_NONBLOCK)',
  '    fcntl.ioctl(fd, UI_SET_EVBIT, EV_KEY)',
  '    for k in keys:',
  '        fcntl.ioctl(fd, UI_SET_KEYBIT, k)',
  '    if rels:',
  '        fcntl.ioctl(fd, UI_SET_EVBIT, EV_REL)',
  '        for r in rels:',
  '            fcntl.ioctl(fd, UI_SET_RELBIT, r)',
  "    fcntl.ioctl(fd, UI_DEV_SETUP, struct.pack('HHHH80sI', 0x06, 0, product, 1, name, 0))",
  '    fcntl.ioctl(fd, UI_DEV_CREATE)',
  '    return fd',
  '',
  'def emit(fd, events):',
  "    os.write(fd, b''.join(struct.pack('llHHi', 0, 0, t, c, v) for t, c, v in events + [(EV_SYN, 0, 0)]))",
  '',
  "LAYOUT = sys.argv[2] if len(sys.argv) > 2 else 'us'",
  "VARIANT = sys.argv[3] if len(sys.argv) > 3 else ''",
  '',
  '# Quelle(s) touche(s) donnent quel caractere avec cette disposition (le systeme l\'applique aussi au clavier virtuel).',
  "DEAD = {0xFE50: '\\u0300', 0xFE51: '\\u0301', 0xFE52: '\\u0302', 0xFE53: '\\u0303', 0xFE57: '\\u0308', 0xFE5B: '\\u0327'}",
  'def table():',
  "    x = ctypes.CDLL('libxkbcommon.so.0')",
  '    class Names(ctypes.Structure):',
  "        _fields_ = [(n, ctypes.c_char_p) for n in ('rules', 'model', 'layout', 'variant', 'options')]",
  '    P, U = ctypes.c_void_p, ctypes.c_uint32',
  '    x.xkb_context_new.restype, x.xkb_context_new.argtypes = P, [ctypes.c_int]',
  '    x.xkb_keymap_new_from_names.restype, x.xkb_keymap_new_from_names.argtypes = P, [P, ctypes.POINTER(Names), ctypes.c_int]',
  '    x.xkb_keymap_num_levels_for_key.restype, x.xkb_keymap_num_levels_for_key.argtypes = U, [P, U, U]',
  '    x.xkb_keymap_key_get_syms_by_level.restype = ctypes.c_int',
  '    x.xkb_keymap_key_get_syms_by_level.argtypes = [P, U, U, U, ctypes.POINTER(ctypes.POINTER(U))]',
  '    x.xkb_keymap_key_get_mods_for_level.restype = ctypes.c_size_t',
  '    x.xkb_keymap_key_get_mods_for_level.argtypes = [P, U, U, U, ctypes.POINTER(U), ctypes.c_size_t]',
  '    x.xkb_keymap_mod_get_index.restype, x.xkb_keymap_mod_get_index.argtypes = U, [P, ctypes.c_char_p]',
  '    x.xkb_keysym_to_utf32.restype, x.xkb_keysym_to_utf32.argtypes = U, [U]',
  '    ctx = x.xkb_context_new(0)',
  '    names = Names(None, None, LAYOUT.encode(), VARIANT.encode() or None, None)',
  '    km = x.xkb_keymap_new_from_names(ctx, ctypes.byref(names), 0)',
  '    if not km:',
  "        raise OSError('disposition inconnue')",
  "    shift = 1 << x.xkb_keymap_mod_get_index(km, b'Shift')",
  "    altgr = 1 << x.xkb_keymap_mod_get_index(km, b'Mod5')",
  '    wanted = {0: [], shift: [42], altgr: [100], shift | altgr: [42, 100]}',
  '    chars, dead = {}, {}',
  '    for code in range(2, 128):',
  '        for level in range(x.xkb_keymap_num_levels_for_key(km, code + 8, 0)):',
  '            syms = ctypes.POINTER(U)()',
  '            if x.xkb_keymap_key_get_syms_by_level(km, code + 8, 0, level, ctypes.byref(syms)) != 1:',
  '                continue',
  '            masks = (U * 16)()',
  '            n = x.xkb_keymap_key_get_mods_for_level(km, code + 8, 0, level, masks, 16)',
  '            mods = [wanted[masks[i]] for i in range(n) if masks[i] in wanted]',
  '            if not mods:',
  '                continue',
  '            keys = sorted(mods, key=len)[0] + [code]',
  '            sym = syms[0]',
  '            into, what = (dead, DEAD[sym]) if sym in DEAD else (chars, chr(x.xkb_keysym_to_utf32(sym)))',
  "            if what != '\\x00' and (what not in into or (len(keys), code >= 70) < (len(into[what]), into[what][-1] >= 70)):",
  '                into[what] = keys   # le moins de touches possible, et le pave numerique en dernier',
  '    return chars, dead',
  '',
  '# La suite des touches (chacune avec ses modificateurs) pour un texte. Les caracteres introuvables sont sautes (et signales : "skip").',
  "SPACING = {'^': '\\u0302', '`': '\\u0300', '~': '\\u0303', '\\u00a8': '\\u0308', '\\u00b4': '\\u0301'}   # accent seul : touche morte puis espace",
  'def strokes(text, chars, dead):',
  '    out, lost = [], 0',
  '    for c in text:',
  '        if c in chars:',
  '            out.append(chars[c])',
  '            continue',
  "        parts = unicodedata.normalize('NFD', c)",
  '        if len(parts) == 2 and parts[1] in dead and parts[0] in chars:',
  '            out.extend([dead[parts[1]], chars[parts[0]]])',
  "        elif SPACING.get(c) in dead and ' ' in chars:",
  "            out.extend([dead[SPACING[c]], chars[' ']])",
  '        else:',
  '            lost += 1',
  '    return out, lost',
  '',
  'def press(fd, keys):',
  '    for k in keys:',
  '        emit(fd, [(EV_KEY, k, 1)])',
  '    for k in reversed(keys):',
  '        emit(fd, [(EV_KEY, k, 0)])',
  '',
  'try:',
  "    mouse = device(b'Omni souris (manette)', 1, [BTN_LEFT, BTN_RIGHT, BTN_MIDDLE], [REL_X, REL_Y, REL_WHEEL, REL_HWHEEL, REL_WHEEL_HI_RES])",
  "    board = device(b'Omni clavier (manette)', 2, range(1, 128), [])",
  'except OSError as e:',
  "    say('fail ' + errno.errorcode.get(e.errno, 'erreur'))",
  '    sys.exit(1)',
  "say('ready')",
  '',
  'down, wheel = False, 0',
  'KEYMAP = None',
  "for line in iter(sys.stdin.readline, ''):",
  '    a = line.split()',
  '    try:',
  "        if not a:",
  '            continue',
  "        if a[0] == 'M':",
  '            emit(mouse, [(EV_REL, REL_X, int(a[1])), (EV_REL, REL_Y, int(a[2]))])',
  "        elif a[0] == 'W':",
  '            n = int(a[1])',
  '            wheel += n',
  '            steps = int(wheel / 120)',
  '            wheel -= steps * 120',
  '            emit(mouse, [(EV_REL, REL_WHEEL_HI_RES, n)] + ([(EV_REL, REL_WHEEL, steps)] if steps else []))',
  "        elif a[0] == 'D':",
  '            emit(mouse, [(EV_KEY, BTN_LEFT, 1)])',
  '            down = True',
  "        elif a[0] == 'U' and down:",
  '            emit(mouse, [(EV_KEY, BTN_LEFT, 0)])',
  '            down = False',
  "        elif a[0] == 'K':",
  "            press(board, [int(k) for k in a[1].split('+')])",
  "        elif a[0] == 'S':",
  '            if KEYMAP is None:',
  '                KEYMAP = table()',
  "            found, lost = strokes(base64.b64decode(a[1]).decode('utf-8'), *KEYMAP)",
  '            for keys in found:',
  '                press(board, keys)',
  '                time.sleep(0.006)   # certains programmes perdent des touches envoyees d\'un bloc',
  '            if lost:',
  "                say('skip')",
  "        elif a[0] == 'H':",
  "            say('home')",
  "        elif a[0] == 'C':",
  "            say('close')",
  '    except (ValueError, IndexError, OSError, AttributeError):',
  '        pass',
  '',
  'if down:',
  '    emit(mouse, [(EV_KEY, BTN_LEFT, 0)])',
  'for fd in (mouse, board):',
  '    fcntl.ioctl(fd, UI_DEV_DESTROY)',
  '    os.close(fd)',
  ''
].join('\n');

// o : { spawn, fs (promises), dir, python (core/pyruntime.js : ensure()), env, device (pour les tests), log }
function createLinuxMouse(o) {
  const file = nodePath.join(o.dir, 'omni-souris.py');
  const device = o.device || '/dev/uinput';
  const log = o.log || (() => {});
  let child = null, starting = null, target = 0, ask = null, rest = '';

  const write = text => { if (child) { try { child.stdin.write(text + '\n'); } catch (e) { /* arrêté */ } } };
  const tell = what => { if (target && ask) ask(what); };
  function stop() {
    target = 0;
    const c = child;
    child = null;
    if (c) { try { c.stdin.end(); } catch (e) { /* déjà arrêté */ } }
  }
  // Le système laisse-t-il créer une souris virtuelle ?
  async function available() {
    try { await o.fs.access(device, constants.W_OK); return true; } catch (e) { return false; }
  }
  async function boot() {
    if (child) return;
    if (!starting) {
      starting = (async () => {
        const py = await o.python.ensure();
        await o.fs.writeFile(file, SCRIPT, 'utf8');
        const env = Object.assign({}, o.env);
        for (const k of Object.keys(env)) if (k.startsWith('PYTHON')) delete env[k];
        let kb = { layout: 'us', variant: '' };
        try { kb = o.layout ? await o.layout() : kb; } catch (e) { /* disposition inconnue : américaine */ }
        const c = o.spawn(py.path, ['-I', '-u', file, device, kb.layout, kb.variant], { stdio: ['pipe', 'pipe', 'ignore'], env });
        const gone = () => { if (child === c) child = null; };
        c.on('error', e => { log('Manette : assistant de la souris indisponible (' + e.code + ').'); gone(); });
        c.on('exit', gone);
        if (c.stdin.on) c.stdin.on('error', gone);
        rest = '';
        c.stdout.on('data', d => {
          rest += String(d);
          const got = rest.split('\n');
          rest = got.pop();
          for (const l of got) {
            if (l === 'home' || l === 'close' || l === 'skip') tell(l);
            else if (l === 'ready') log('Manette : souris prête.');
            else if (l.startsWith('fail')) { log('Manette : souris indisponible (' + l.slice(5, 30) + ').'); tell('fail'); }
          }
        });
        child = c;
      })();
    }
    try { await starting; } finally { starting = null; }
  }
  // Une fenêtre ordinaire vient de s'ouvrir.
  async function start(pid, onAsk) {
    if (!pid) return false;
    target = Math.trunc(pid);
    ask = onAsk;
    try {
      await boot();
      if (!target) { stop(); return false; }   // la fenêtre s'est refermée entre-temps
      return true;
    } catch (e) {
      log('Manette : souris impossible (' + (e && e.message) + ').');
      tell('fail');
      return false;
    }
  }
  const send = cmd => { if (target) for (const l of lines(cmd, KEYS)) write(l); };
  // Linux ne permet pas de mettre la fenêtre d'un autre programme devant : Omni s'efface à la place (core/mediafront.js).
  const focus = () => false;

  return { start, send, focus, stop, available, file };
}

// 1.4.12 : la disposition du clavier du système, pour que le clavier à l'écran tape les bonnes lettres (KDE, GNOME, puis localectl).
// o : { exec(fichier, args) → { code, stdout }, home, env, lang (langue d'Omni) }
const LAYOUT = /^[a-z]{2,8}$/, VARIANT = /^[A-Za-z0-9_-]{0,30}$/;
async function detectLayout(o) {
  const run = async (file, args) => { try { const r = await o.exec(file, args); return r && r.code === 0 ? String(r.stdout || '') : ''; } catch (e) { return ''; } };
  const found = (layout, variant) => {
    const l = String(layout || '').split(',')[0].trim(), v = String(variant || '').split(',')[0].trim();
    return LAYOUT.test(l) ? { layout: l, variant: VARIANT.test(v) ? v : '' } : null;
  };
  const env = o.env || {};
  let r = null;
  if (/KDE/i.test(env.XDG_CURRENT_DESKTOP || '')) {
    const t = await run('cat', [nodePath.posix.join(o.home, '.config', 'kxkbrc')]);
    const l = /^LayoutList=(.*)$/m.exec(t), v = /^VariantList=(.*)$/m.exec(t);
    if (l) r = found(l[1], v && v[1]);
  } else if (/GNOME/i.test(env.XDG_CURRENT_DESKTOP || '')) {
    const m = /'xkb', '([a-z]+)(?:\+([A-Za-z0-9_-]+))?'/.exec(await run('gsettings', ['get', 'org.gnome.desktop.input-sources', 'sources']));
    if (m) r = found(m[1], m[2]);
  }
  if (!r) {
    const t = await run('localectl', ['status']);
    const l = /X11 Layout:\s*(\S+)/.exec(t), v = /X11 Variant:\s*(\S+)/.exec(t);
    if (l) r = found(l[1], v && v[1]);
  }
  return r || found(env.XKB_DEFAULT_LAYOUT, env.XKB_DEFAULT_VARIANT) || { layout: /^fr/i.test(o.lang || '') ? 'fr' : 'us', variant: '' };
}

module.exports = { createLinuxMouse, detectLayout, KEYS, SCRIPT };
