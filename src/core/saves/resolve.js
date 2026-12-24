'use strict';
// Où sont, sur CE PC, les sauvegardes d'un jeu ? Transforme les « modèles » du manifeste Ludusavi (<winAppData>/Jeu/Saves, <base>/saves…)
// en vrais fichiers. Le registre Windows n'est jamais lu.
//
// Garde-fous : seuls les fichiers étiquetés « sauvegarde » (ou sans étiquette) sont pris ; des emplacements sensibles (clés SSH, mots de passe
// du navigateur…) sont toujours écartés ; un modèle trop large (tout le dossier personnel, tout AppData…) est refusé ; la taille et le
// nombre de fichiers par jeu sont plafonnés ; les liens symboliques ne sont pas suivis.

const fs = require('fs');
const nodePath = require('path');

const MAX_FILES = 5000;
const MAX_BYTES = 1024 * 1024 * 1024;     // 1 Go par jeu
const MAX_DEPTH = 12;
const MAX_COMBOS = 40;
const MAX_GLOB = 300;

// Emplacements qu'on ne copie jamais, quoi qu'en dise le manifeste.
const DENY = [
  /(^|[\\/])\.ssh([\\/]|$)/i,
  /(^|[\\/])\.gnupg([\\/]|$)/i,
  /(^|[\\/])\.aws([\\/]|$)/i,
  /[\\/]Microsoft[\\/](Credentials|Protect|Vault|Crypto)([\\/]|$)/i,
  /[\\/](Google[\\/]Chrome|Microsoft[\\/]Edge|BraveSoftware|Mozilla[\\/]Firefox|Opera Software)[\\/]/i,
  /(^|[\\/])(Login Data|Cookies|Web Data|Local State|key[34]\.db|logins\.json|id_rsa|id_ed25519)$/i,
  /\.(kdbx|pem|key|pfx|p12)$/i
];
const isDenied = p => DENY.some(r => r.test(String(p)));

// Dossiers « généraux » : un modèle qui n'ajoute rien de précis après eux est refusé (« <home>/* » copierait tout).
const BROAD = new Set(['home', 'winAppData', 'winLocalAppData', 'winLocalAppDataLow', 'winDocuments', 'winPublic', 'winProgramData', 'winDir', 'xdgData', 'xdgConfig']);

// 1.2.17 : les seuls points de départ reconnus. « winHome » : le dossier personnel à l'intérieur d'un Windows (vrai ou faux, sous Proton).
const PLACES = new Set(['root', 'base', 'home', 'winHome', 'winAppData', 'winLocalAppData', 'winLocalAppDataLow', 'winDocuments', 'winPublic', 'winProgramData', 'winDir', 'xdgData', 'xdgConfig']);

const STORES = { Steam: ['steam'], GOG: ['gog'], Epic: ['epic'], EA: ['origin', 'ea'], Ubisoft: ['uplay', 'ubisoft'], Xbox: ['microsoft'], Amazon: ['amazon'], 'Battle.net': [], Rockstar: [], Riot: [], Manuel: [] };

// Dossiers du système sur ce PC. o : { platform, env, homedir, documentsDir, steamDir, steamUserIds, osUserName }
function makeContext(o) {
  const opt = o || {};
  const platform = opt.platform || process.platform;
  const os = platform === 'win32' ? 'windows' : platform === 'darwin' ? 'mac' : 'linux';
  const p = os === 'windows' ? nodePath.win32 : nodePath.posix;
  const env = opt.env || process.env;
  const home = opt.homedir || (os === 'windows' ? (env.USERPROFILE || 'C:\\Users\\Public') : (env.HOME || '/'));
  const ctx = { os, p, home, steamDir: opt.steamDir || '', steamUserIds: Array.isArray(opt.steamUserIds) ? opt.steamUserIds.map(String) : [], osUserName: opt.osUserName || env.USERNAME || env.USER || '' };
  if (os === 'windows') {
    ctx.winAppData = env.APPDATA || p.join(home, 'AppData', 'Roaming');
    ctx.winLocalAppData = env.LOCALAPPDATA || p.join(home, 'AppData', 'Local');
    ctx.winLocalAppDataLow = p.join(home, 'AppData', 'LocalLow');
    ctx.winDocuments = opt.documentsDir || p.join(home, 'Documents');
    ctx.winPublic = env.PUBLIC || 'C:\\Users\\Public';
    ctx.winProgramData = env.PROGRAMDATA || 'C:\\ProgramData';
    ctx.winDir = env.WINDIR || env.SystemRoot || 'C:\\Windows';
  } else {
    ctx.xdgData = env.XDG_DATA_HOME || p.join(home, '.local', 'share');
    ctx.xdgConfig = env.XDG_CONFIG_HOME || p.join(home, '.config');
  }
  return ctx;
}

// 1.2.17, Linux : le « faux Windows » d'un dossier Proton ou Wine (drive_c), pour une personne donnée de ce faux Windows.
function prefixContext(ctx, prefix, user) {
  const p = ctx.p;
  const c = p.join(prefix, 'drive_c');
  const home = p.join(c, 'users', user);
  return Object.assign({}, ctx, {
    wine: true, whenOs: 'windows', home, osUserName: user, xdgData: '', xdgConfig: '',
    winAppData: p.join(home, 'AppData', 'Roaming'),
    winLocalAppData: p.join(home, 'AppData', 'Local'),
    winLocalAppDataLow: p.join(home, 'AppData', 'LocalLow'),
    winDocuments: p.join(home, 'Documents'),
    winPublic: p.join(c, 'users', 'Public'),
    winProgramData: p.join(c, 'ProgramData'),
    winDir: p.join(c, 'windows')
  });
}

const uniq = a => Array.from(new Set(a.filter(x => x !== '' && x != null)));

// Ce que le jeu apporte aux modèles : <base>, <root>, <game>, <storeGameId>, <storeUserId>.
function gameContext(game, entry, ctx) {
  const p = ctx.p;
  const bases = [], roots = [], names = [];
  const stores = [];
  let hasSteam = false, storeGameId = '';
  for (const s of game.sources || []) {
    for (const st of STORES[s.launcher] || []) stores.push(st);
    if (s.launcher === 'Steam') { hasSteam = true; if (/^\d+$/.test(String(s.externalId || ''))) storeGameId = String(s.externalId); }
    if (s.launcher === 'GOG' && !storeGameId && /^\d+$/.test(String(s.externalId || ''))) storeGameId = String(s.externalId);
    if (s.installPath) {
      bases.push(s.installPath);
      names.push(p.basename(s.installPath));
      const m = /^(.*)[\\/]steamapps[\\/]common[\\/][^\\/]+[\\/]?$/i.exec(s.installPath);
      roots.push(m ? m[1] : p.dirname(s.installPath));
    }
  }
  if (hasSteam && ctx.steamDir) roots.push(ctx.steamDir);
  for (const d of entry.dirs || []) names.push(d);
  names.push(entry.name);
  if (!storeGameId) storeGameId = String((entry.steam && entry.steam[0]) || (entry.gog && entry.gog[0]) || '');
  return { bases: uniq(bases), roots: uniq(roots), names: uniq(names), stores: uniq(stores), storeGameId, hasSteam };
}

// Les conditions « when » du manifeste conviennent-elles à ce jeu ?
function whenOk(w, gctx, ctx, lead) {
  if (!w || !w.length) return true;
  // Sous Linux, un jeu Windows a son dossier d'installation (et celui de Steam) parmi les dossiers de Linux : la condition « windows » y vaut aussi.
  const shared = ctx.os === 'linux' && (lead === 'base' || lead === 'root');
  return w.some(c => {
    if (c.os && c.os !== (ctx.whenOs || ctx.os) && !(shared && c.os === 'windows')) return false;
    if (c.store && !(gctx.stores.includes(c.store) || String(c.store).startsWith('other'))) return false;
    return true;
  });
}

function leadValues(name, gctx, ctx) {
  switch (name) {
    case 'root': return gctx.roots;
    case 'winHome': return ctx.os === 'windows' || ctx.wine ? [ctx.home] : [];
    case 'base': return gctx.bases;
    case 'game': return gctx.names;
    case 'storeGameId': return gctx.storeGameId ? [gctx.storeGameId] : [];
    case 'storeUserId': return gctx.hasSteam && ctx.steamUserIds.length ? ctx.steamUserIds : ['*'];
    case 'osUserName': return ctx.osUserName ? [ctx.osUserName] : [];
    default: return ctx[name] ? [ctx[name]] : [];
  }
}

// Remplace les <…> dans le reste du modèle (jamais au début). Retourne la liste des variantes, ou null si un nom est inconnu.
function fillRest(rest, gctx, ctx) {
  let out = [rest];
  const re = /<([A-Za-z]+)>/;
  for (let guard = 0; guard < 6; guard++) {
    if (!out.some(s => re.test(s))) return out;
    const next = [];
    for (const s of out) {
      const m = re.exec(s);
      if (!m) { next.push(s); continue; }
      const vals = leadValues(m[1], gctx, ctx);
      for (const v of vals) { next.push(s.slice(0, m.index) + String(v).replace(/[\\/]/g, '/') + s.slice(m.index + m[0].length)); if (next.length >= MAX_COMBOS) break; }
    }
    out = next.slice(0, MAX_COMBOS);
    if (!out.length) return [];
  }
  return out.some(s => re.test(s)) ? null : out;
}

const globRe = (seg, ci) => new RegExp('^' + seg.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.') + '$', ci ? 'i' : '');
const hasWild = s => /[*?]/.test(s);

// Développe les * et ? segment par segment, à partir d'un dossier.
// ci (1.2.17) : dans un dossier de jeu Windows sous Linux, « Saves » et « saves » désignent le même dossier.
async function globFrom(base, segs, ctx, fsx, ci) {
  let cur = [base];
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const next = [];
    for (const dir of cur) {
      if (!hasWild(seg)) {
        let name = seg;
        if (ci) {
          try { await fsx.lstat(ctx.p.join(dir, seg)); } catch (e) {
            try { name = (await fsx.readdir(dir)).map(String).find(n => n.toLowerCase() === seg.toLowerCase()) || seg; } catch (e2) { name = seg; }
          }
        }
        next.push(ctx.p.join(dir, name));
        continue;
      }
      let names = [];
      try { names = await fsx.readdir(dir, { withFileTypes: true }); } catch (e) { continue; }
      const re = globRe(seg, ctx.os !== 'linux' || !!ci);
      for (const d of names) {
        if (!re.test(d.name)) continue;
        if (i < segs.length - 1 && !d.isDirectory()) continue;
        next.push(ctx.p.join(dir, d.name));
        if (next.length >= MAX_GLOB) break;
      }
    }
    cur = next.slice(0, MAX_GLOB);
    if (!cur.length) break;
  }
  return cur;
}

// Fichiers d'un dossier (récursif, sans lien symbolique). acc : { files, bytes, truncated }
async function walk(dir, rootDir, ctx, fsx, acc, depth) {
  if (depth > MAX_DEPTH) return;
  let ents = [];
  try { ents = await fsx.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const d of ents) {
    if (acc.truncated) return;
    const abs = ctx.p.join(dir, d.name);
    if (d.isSymbolicLink() || isDenied(abs)) continue;
    if (d.isDirectory()) { await walk(abs, rootDir, ctx, fsx, acc, depth + 1); continue; }
    if (!d.isFile()) continue;
    let st = null;
    try { st = await fsx.lstat(abs); } catch (e) { continue; }
    if (acc.files.length >= MAX_FILES || acc.bytes + st.size > MAX_BYTES) { acc.truncated = true; return; }
    acc.files.push({ abs, rel: ctx.p.relative(rootDir, abs).replace(/\\/g, '/'), size: st.size, mtimeMs: Math.round(st.mtimeMs) });
    acc.bytes += st.size;
  }
}

// Fichiers de sauvegarde existants d'un jeu sur ce PC.
//   Retourne { items: [{ ph, rel, abs, size, mtimeMs }], bytes, truncated, templates, world } — ph : dossier de départ (« winAppData »…), rel : chemin à partir de lui.
//   opts.worlds (1.2.17, Linux) : les faux Windows de ce jeu (saves/prefixes.js). « world » : celui où ses sauvegardes ont été trouvées.
async function locate(game, entry, ctx, opts) {
  const fsx = (opts && opts.fs) || fs.promises;
  const gctx = gameContext(game, entry, ctx);
  const acc = { files: [], bytes: 0, truncated: false };
  const seen = new Set();
  let templates = 0;
  let world = null;

  // Un passage : les dossiers de ce PC, ou ceux d'un faux Windows.
  async function pass(c) {
    for (const f of entry.files || []) {
      if (acc.truncated) break;
      if (f.t === 'c') continue;                         // réglages seulement : pas des sauvegardes
      const m = /^<([A-Za-z]+)>(.*)$/.exec(f.p);
      if (!m) continue;                                  // un modèle sans point de départ connu n'est pas portable : on l'ignore
      const lead = m[1];
      const ph = c.wine && lead === 'home' ? 'winHome' : lead;
      if (!PLACES.has(ph) || !whenOk(f.w, gctx, c, lead)) continue;
      const rests = fillRest(m[2].replace(/^[\\/]+/, ''), gctx, c);
      if (!rests) continue;
      const ci = !!c.wine || (c.os === 'linux' && lead === 'base');
      for (const rest of rests) {
        const segs = rest.split('/').filter(s => s !== '' && s !== '.');
        if (segs.some(s => s === '..')) continue;
        if (BROAD.has(lead) && !segs.some(s => !hasWild(s))) continue;
        for (const base of leadValues(ph, gctx, c)) {
          if (!base || base === '*') continue;
          templates++;
          const found = await globFrom(base, segs, c, fsx, ci);
          for (const abs of found) {
            if (isDenied(abs) || seen.has(c.os === 'linux' ? abs : abs.toLowerCase())) continue;
            let st = null;
            try { st = await fsx.lstat(abs); } catch (e) { continue; }
            if (st.isSymbolicLink()) continue;
            seen.add(c.os === 'linux' ? abs : abs.toLowerCase());
            if (st.isDirectory()) {
              const sub = { files: [], bytes: 0, truncated: false };
              await walk(abs, base, c, fsx, sub, 0);
              for (const x of sub.files) {
                if (acc.files.length >= MAX_FILES || acc.bytes + x.size > MAX_BYTES) { acc.truncated = true; break; }
                acc.files.push({ ph, rel: x.rel, abs: x.abs, size: x.size, mtimeMs: x.mtimeMs });
                acc.bytes += x.size;
              }
              if (sub.truncated) acc.truncated = true;
            } else if (st.isFile()) {
              if (acc.files.length >= MAX_FILES || acc.bytes + st.size > MAX_BYTES) { acc.truncated = true; break; }
              acc.files.push({ ph, rel: c.p.relative(base, abs).replace(/\\/g, '/'), abs, size: st.size, mtimeMs: Math.round(st.mtimeMs) });
              acc.bytes += st.size;
            }
          }
        }
      }
    }
  }

  await pass(ctx);
  // Faux Windows : le premier (dans l'ordre de préférence) qui contient des sauvegardes. On n'en mélange pas deux.
  for (const w of (ctx.os === 'linux' && opts && opts.worlds) || []) {
    for (const user of w.users) {
      const before = acc.files.length;
      await pass(prefixContext(ctx, w.prefix, user));
      if (acc.files.slice(before).some(x => x.abs.startsWith(w.prefix + '/'))) { world = { prefix: w.prefix, user }; break; }
    }
    if (world) break;
  }

  // Un même fichier retrouvé par deux modèles ne compte qu'une fois (mêmes ph + rel).
  const keys = new Set();
  const items = acc.files.filter(x => { const k = x.ph + '|' + (ctx.os === 'linux' ? x.rel : x.rel.toLowerCase()); if (keys.has(k)) return false; keys.add(k); return true; });
  return { items, bytes: items.reduce((n, x) => n + x.size, 0), truncated: acc.truncated, templates, world };
}

// Sous Linux, le nom réellement présent sur le disque (« Saves » ou « saves »), pour ne pas créer un second dossier à côté.
function sameCase(base, segs, p) {
  let cur = base;
  for (const seg of segs) {
    let name = seg;
    try {
      const names = fs.readdirSync(cur);
      if (!names.includes(seg)) name = names.find(n => n.toLowerCase() === seg.toLowerCase()) || seg;
    } catch (e) { /* dossier pas encore créé */ }
    cur = p.join(cur, name);
  }
  return cur;
}

// Où remettre un fichier ? Recalcule le dossier de départ (ph) sur CE PC. null si on ne sait pas, ou si le chemin serait dangereux.
//   extra (1.2.17) : { world: { prefix, user } — le faux Windows du jeu sous Linux ; abs — l'endroit d'origine, pour savoir d'où vient la copie }
function targetFor(ph, rel, game, entry, ctx, extra) {
  if (typeof ph !== 'string' || typeof rel !== 'string' || !PLACES.has(ph)) return null;
  const segs = rel.split(/[\\/]/);
  if (!segs.length || segs.some(s => s === '' || s === '.' || s === '..' || /[\0<>:"|?*]/.test(s))) return null;
  const o = extra || {};
  let c = ctx, lead = ph;
  // Une copie faite sous Windows (ou dans un faux Windows) retourne dans le faux Windows du jeu.
  const fromWindows = /^[A-Za-z]:[\\/]/.test(String(o.abs || ''));
  if (ctx.os === 'linux' && (lead.startsWith('win') || (lead === 'home' && fromWindows))) {
    if (!o.world) return null;
    c = prefixContext(ctx, o.world.prefix, o.world.user);
    if (lead === 'home') lead = 'winHome';
  }
  const gctx = gameContext(game, entry || { name: game.title, dirs: [], files: [], steam: [], gog: [] }, c);
  const vals = leadValues(lead, gctx, c).filter(v => v && v !== '*');
  if (!vals.length) return null;
  const base = vals[0];
  if (!c.p.isAbsolute(base)) return null;
  const abs = ctx.os === 'linux' && (c.wine || lead === 'base') ? sameCase(base, segs, c.p) : c.p.join(base, ...segs);
  const relBack = c.p.relative(base, abs);
  if (relBack.startsWith('..') || c.p.isAbsolute(relBack)) return null;
  if (isDenied(abs)) return null;
  return abs;
}

module.exports = { MAX_FILES, MAX_BYTES, PLACES, makeContext, prefixContext, gameContext, whenOk, locate, targetFor, isDenied, globFrom, BROAD, STORES };
