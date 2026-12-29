'use strict';
// « Premier démarrage du PC » (2.0.1, demandé) : ce qui est gardé pour reprendre au même endroit après un plantage du logiciel ou du PC.
// Liste fermée : des choix et des identifiants connus seulement. Jamais de mot de passe, de nom de compte, ni de disque à formater.
const C = require('./catalog');

const PAGES = ['accounts', 'updates', 'disks', 'software', 'settings', 'mode', 'verify', 'install', 'bloat'];
const MODES = ['auto', 'semi', 'manual'];
const ids = (list, known) => (Array.isArray(list) ? list.map(String).filter(id => known(id)).slice(0, 400) : []);
const oneOf = (v, list, other) => (list.includes(v) ? v : other);

function clean(state) {
  const s = state && typeof state === 'object' ? state : null;
  if (!s || s.v !== 1 || !PAGES.includes(s.page)) return null;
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
