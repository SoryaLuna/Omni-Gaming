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
function whenOk(w, gctx, ctx) {
  if (!w || !w.length) return true;
  return w.some(c => {
    if (c.os && c.os !== ctx.os) return false;
    if (c.store && !(gctx.stores.includes(c.store) || String(c.store).startsWith('other'))) return false;
    return true;
  });
}

function leadValues(name, gctx, ctx) {
  switch (name) {
    case 'root': return gctx.roots;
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
async function globFrom(base, segs, ctx, fsx) {
  let cur = [base];
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const next = [];
    for (const dir of cur) {
      if (!hasWild(seg)) { next.push(ctx.p.join(dir, seg)); continue; }
      let names = [];
      try { names = await fsx.readdir(dir, { withFileTypes: true }); } catch (e) { continue; }
      const re = globRe(seg, ctx.os !== 'linux');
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
//   Retourne { items: [{ ph, rel, abs, size, mtimeMs }], bytes, truncated, templates } — ph : dossier de départ (« winAppData »…), rel : chemin à partir de lui.
async function locate(game, entry, ctx, opts) {
  const fsx = (opts && opts.fs) || fs.promises;
  const gctx = gameContext(game, entry, ctx);
  const acc = { files: [], bytes: 0, truncated: false };
  const seen = new Set();
  let templates = 0;

  for (const f of entry.files || []) {
    if (acc.truncated) break;
    if (f.t === 'c') continue;                         // réglages seulement : pas des sauvegardes
    if (!whenOk(f.w, gctx, ctx)) continue;
    const m = /^<([A-Za-z]+)>(.*)$/.exec(f.p);
    if (!m) continue;                                  // un modèle sans point de départ connu n'est pas portable : on l'ignore
    const lead = m[1];
    if (lead === 'skip') continue;
    const rests = fillRest(m[2].replace(/^[\\/]+/, ''), gctx, ctx);
    if (!rests) continue;
    for (const rest of rests) {
      const segs = rest.split('/').filter(s => s !== '' && s !== '.');
      if (segs.some(s => s === '..')) continue;
      if (BROAD.has(lead) && !segs.some(s => !hasWild(s))) continue;
      for (const base of leadValues(lead, gctx, ctx)) {
        if (!base || base === '*') continue;
        templates++;
        const found = await globFrom(base, segs, ctx, fsx);
        for (const abs of found) {
          if (isDenied(abs) || seen.has(ctx.os === 'linux' ? abs : abs.toLowerCase())) continue;
          let st = null;
          try { st = await fsx.lstat(abs); } catch (e) { continue; }
          if (st.isSymbolicLink()) continue;
          seen.add(ctx.os === 'linux' ? abs : abs.toLowerCase());
          if (st.isDirectory()) {
            const sub = { files: [], bytes: 0, truncated: false };
            await walk(abs, base, ctx, fsx, sub, 0);
            for (const x of sub.files) {
              if (acc.files.length >= MAX_FILES || acc.bytes + x.size > MAX_BYTES) { acc.truncated = true; break; }
              acc.files.push({ ph: lead, rel: x.rel, abs: x.abs, size: x.size, mtimeMs: x.mtimeMs });
              acc.bytes += x.size;
            }
            if (sub.truncated) acc.truncated = true;
          } else if (st.isFile()) {
            if (acc.files.length >= MAX_FILES || acc.bytes + st.size > MAX_BYTES) { acc.truncated = true; break; }
            acc.files.push({ ph: lead, rel: ctx.p.relative(base, abs).replace(/\\/g, '/'), abs, size: st.size, mtimeMs: Math.round(st.mtimeMs) });
            acc.bytes += st.size;
          }
        }
      }
    }
  }
  // Un même fichier retrouvé par deux modèles ne compte qu'une fois (mêmes ph + rel).
  const keys = new Set();
  const items = acc.files.filter(x => { const k = x.ph + '|' + (ctx.os === 'linux' ? x.rel : x.rel.toLowerCase()); if (keys.has(k)) return false; keys.add(k); return true; });
  return { items, bytes: items.reduce((n, x) => n + x.size, 0), truncated: acc.truncated, templates };
}

// Où remettre un fichier ? Recalcule le dossier de départ (ph) sur CE PC. null si on ne sait pas, ou si le chemin serait dangereux.
function targetFor(ph, rel, game, entry, ctx) {
  if (typeof ph !== 'string' || typeof rel !== 'string' || !/^[A-Za-z]+$/.test(ph)) return null;
  const segs = rel.split(/[\\/]/);
  if (!segs.length || segs.some(s => s === '' || s === '.' || s === '..' || /[\0<>:"|?*]/.test(s))) return null;
  const gctx = gameContext(game, entry || { name: game.title, dirs: [], files: [], steam: [], gog: [] }, ctx);
  let vals = leadValues(ph, gctx, ctx).filter(v => v && v !== '*');
  if (!vals.length) return null;
  const base = vals[0];
  const abs = ctx.p.join(base, ...segs);
  const relBack = ctx.p.relative(base, abs);
  if (relBack.startsWith('..') || ctx.p.isAbsolute(relBack)) return null;
  if (isDenied(abs)) return null;
  return abs;
}

module.exports = { MAX_FILES, MAX_BYTES, makeContext, gameContext, whenOk, locate, targetFor, isDenied, globFrom, BROAD, STORES };
