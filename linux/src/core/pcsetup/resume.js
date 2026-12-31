'use strict';
// « Premier démarrage du PC » (2.0.1, demandé) : ce qui est gardé pour reprendre au même endroit après un plantage du logiciel ou du PC.
// Liste fermée : des choix et des identifiants connus seulement. Jamais de mot de passe, de nom de compte, ni de disque à formater.
const C = require('./catalog');
const CL = require('./catalog-linux');   // 2.1.1 : Linux a ses propres listes (logiciels, réglages, formes).

const PAGES = ['accounts', 'updates', 'disks', 'software', 'settings', 'mode', 'verify', 'install', 'bloat'];
const MODES = ['auto', 'semi', 'manual'];
const ids = (list, known) => (Array.isArray(list) ? list.map(String).filter(id => known(id)).slice(0, 400) : []);
const oneOf = (v, list, other) => (list.includes(v) ? v : other);

// 2.1.1 : sous Linux, un réglage garde aussi le choix fait (valeur prise dans une liste fermée), et chaque logiciel sa forme.
const FORMS = ['flatpak', 'nix', 'arch'];
const DESKTOP_FILE = /^[A-Za-z0-9._+-]{1,120}$/;
function cleanLinux(s) {
  const values = {}, formats = {};
  for (const [id, code] of Object.entries(s.values && typeof s.values === 'object' ? s.values : {})) {
    const x = CL.setting(id);
    if (!x || typeof code !== 'string') continue;
    if (x.kind === 'browser' ? DESKTOP_FILE.test(code) : (x.choices || []).some(q => q.code === code)) values[id] = code;
  }
  for (const [id, f] of Object.entries(s.formats && typeof s.formats === 'object' ? s.formats : {})) if (CL.software(id) && FORMS.includes(f)) formats[id] = f;
  return {
    v: 1,
    host: s.host === 'onb' ? 'onb' : 'modal',
    page: s.page,
    system: 'linux',
    sel: ids(s.sel, CL.software),
    opts: ids(s.opts, CL.setting),
    bloat: ids(s.bloat, CL.software),
    tb: { pos: '', al: '' },
    profile: CL.PROFILES.some(p => p.id === s.profile) ? s.profile : '',
    cat: CL.CATEGORIES.some(c => c.id === s.cat) ? s.cat : '',
    restore: false,
    mode: oneOf(s.mode, MODES, 'auto'),
    base: '', paths: {},
    wuFast: false, wuOther: false,
    values, formats, prefer: oneOf(s.prefer, FORMS, 'flatpak')
  };
}

function clean(state) {
  const s = state && typeof state === 'object' ? state : null;
  if (!s || s.v !== 1 || !PAGES.includes(s.page)) return null;
  if (s.system === 'linux') return cleanLinux(s);
  const paths = {};
  for (const [id, p] of Object.entries(s.paths && typeof s.paths === 'object' ? s.paths : {})) {
    if (C.software(id) && typeof p === 'string' && p.length <= 200 && /^[A-Za-z]:\\[^<>:"|?*\x00-\x1f]*$/.test(p)) paths[id] = p;
  }
  const base = typeof s.base === 'string' && s.base.length <= 200 && /^[A-Za-z]:\\[^<>:"|?*\x00-\x1f]*$/.test(s.base) ? s.base : '';
  const tb = s.tb && typeof s.tb === 'object' ? s.tb : {};
  return {
    v: 1,
    host: s.host === 'onb' ? 'onb' : 'modal',
    page: s.page,
    sel: ids(s.sel, C.software),
    opts: ids(s.opts, C.setting),
    bloat: ids(s.bloat, C.bloat),
    tb: { pos: oneOf(tb.pos, ['bottom', 'top', 'left', 'right'], ''), al: oneOf(tb.al, ['center', 'left'], '') },
    profile: C.PROFILES.some(p => p.id === s.profile) ? s.profile : '',
    cat: C.CATEGORIES.some(c => c.id === s.cat) ? s.cat : '',
    restore: s.restore !== false,
    mode: oneOf(s.mode, MODES, 'auto'),
    base, paths,
    wuFast: s.wuFast !== false,
    wuOther: s.wuOther !== false
  };
}

module.exports = { clean, PAGES };
