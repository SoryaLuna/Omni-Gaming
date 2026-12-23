'use strict';
// 1.1.3 : ajouter Omni Gaming à Steam (« jeu non Steam »), pour le lancer depuis Steam ou le mode jeu du Steam Deck.
// Le fichier « shortcuts.vdf » est un format binaire simple : 0 = groupe, 1 = texte, 2 = nombre ; 8 = fin du groupe.
// Règle : au moindre élément inconnu, on ne touche à rien.
const { crc32 } = require('./zip');

function parse(buf) {
  let i = 0;
  const str = () => {
    const end = buf.indexOf(0, i);
    if (end < 0) throw new Error('fichier coupé');
    const s = buf.slice(i, end);
    i = end + 1;
    return s;
  };
  const map = depth => {
    const out = [];
    for (;;) {
      if (i >= buf.length) throw new Error('fichier coupé');
      const type = buf[i++];
      if (type === 8) return out;
      const key = str();
      if (type === 0) { if (depth > 5) throw new Error('trop profond'); out.push([0, key, map(depth + 1)]); }
      else if (type === 1) out.push([1, key, str()]);
      else if (type === 2) { if (i + 4 > buf.length) throw new Error('fichier coupé'); out.push([2, key, buf.slice(i, i + 4)]); i += 4; }
      else throw new Error('type inconnu ' + type);
    }
  };
  const root = map(0);
  if (i !== buf.length) throw new Error('données en trop');
  return root;
}

function build(entries) {
  const parts = [];
  const zero = Buffer.from([0]);
  const write = list => {
    for (const [type, key, value] of list) {
      parts.push(Buffer.from([type]), key, zero);
      if (type === 0) write(value);
      else if (type === 1) parts.push(value, zero);
      else parts.push(value);
    }
    parts.push(Buffer.from([8]));
  };
  write(entries);
  return Buffer.concat(parts);
}

const S = s => Buffer.from(String(s), 'utf8');
const N = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

const appId = (exe, name) => (crc32(S(exe + name)) | 0x80000000) >>> 0;

// buf : contenu actuel (ou null). Renvoie le nouveau contenu, ou null si Omni y est déjà.
function addOmni(buf, { exe, dir, options, icon }) {
  const root = buf && buf.length ? parse(buf) : [[0, S('shortcuts'), []]];
  const list = root.find(e => e[0] === 0 && e[1].toString().toLowerCase() === 'shortcuts');
  if (!list) throw new Error('fichier inattendu');
  const quoted = '"' + exe + '"';
  const same = e => e[0] === 0 && e[2].some(f => f[0] === 1 && f[1].toString().toLowerCase() === 'appname' && f[2].toString() === 'Omni Gaming');
  if (list[2].some(same)) return null;
  list[2].push([0, S(list[2].length), [
    [2, S('appid'), N(appId(quoted, 'Omni Gaming'))],
    [1, S('AppName'), S('Omni Gaming')],
    [1, S('Exe'), S(quoted)],
    [1, S('StartDir'), S('"' + dir + '"')],
    [1, S('icon'), S(icon || '')],
    [1, S('ShortcutPath'), S('')],
    [1, S('LaunchOptions'), S(options || '')],
    [2, S('IsHidden'), N(0)],
    [2, S('AllowDesktopConfig'), N(1)],
    [2, S('AllowOverlay'), N(1)],
    [2, S('OpenVR'), N(0)],
    [2, S('Devkit'), N(0)],
    [1, S('DevkitGameID'), S('')],
    [2, S('DevkitOverrideAppID'), N(0)],
    [2, S('LastPlayTime'), N(0)],
    [1, S('FlatpakAppID'), S('')],
    [0, S('tags'), []]
  ]]);
  return build(root);
}

// 1.1.4 : retire l'entrée « Omni Gaming » qui lance CE programme (« tout supprimer »). Renvoie le nouveau contenu, ou null s'il n'y en a pas.
function removeOmni(buf, exe) {
  if (!buf || !buf.length) return null;
  const root = parse(buf);
  const list = root.find(e => e[0] === 0 && e[1].toString().toLowerCase() === 'shortcuts');
  if (!list) return null;
  const field = (e, name) => { const f = e[0] === 0 && e[2].find(x => x[0] === 1 && x[1].toString().toLowerCase() === name); return f ? f[2].toString() : ''; };
  const ours = e => field(e, 'appname') === 'Omni Gaming' && field(e, 'exe').replace(/^"|"$/g, '').toLowerCase() === String(exe).toLowerCase();
  const rest = list[2].filter(e => !ours(e));
  if (rest.length === list[2].length) return null;
  list[2] = rest.map((e, n) => [e[0], S(n), e[2]]);
  return build(root);
}

module.exports = { parse, build, addOmni, removeOmni, appId };
