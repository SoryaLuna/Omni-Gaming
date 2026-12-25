'use strict';
// 1.2.2 (test) : les Proton sous Linux.
//  - détection : ceux de Steam (dossier compatibilitytools.d, bibliothèques), du système (paquets Nix de GLF-OS / NixOS compris), de Heroic et de Lutris ;
//  - téléchargement : GE-Proton, Proton-CachyOS ou UMU-Proton, depuis la page officielle de chaque projet, avec vérification de l'empreinte SHA-512 ;
//  - jeux Steam : le choix est écrit dans le réglage de compatibilité de Steam (config.vdf), seulement quand Steam est fermé, avec une copie de l'ancien fichier.
// Réseau, disque et programmes sont injectés : tout est testable sans Internet.

const path = require('path');
const fsp = require('fs/promises');
const nodeFs = require('fs');
const crypto = require('crypto');
const { parseVdf } = require('./vdf');

const P = path.posix;

const KINDS = {
  ge: { label: 'GE-Proton', repo: 'GloriousEggroll/proton-ge-custom', asset: /^GE-Proton\d+-\d+(-x86_64)?\.tar\.gz$/, sum: n => n.replace(/\.tar\.gz$/, '.sha512sum') },
  cachyos: { label: 'Proton-CachyOS', repo: 'CachyOS/proton-cachyos', asset: /^proton-cachyos-[\d.]+-\d+-slr-x86_64\.tar\.xz$/, sum: n => n.replace(/\.tar\.xz$/, '.sha512sum') },
  umu: { label: 'UMU-Proton', repo: 'Open-Wine-Components/umu-proton', asset: /^UMU-Proton-[\d.]+-[\d.]+[a-z]?(-x86_64)?\.tar\.gz$/, sum: n => n.replace(/\.tar\.gz$/, '.sha512sum') }
};
const MARKER = 'omni-gaming.json';
const MAX_ARCHIVE = 2 * 1024 * 1024 * 1024;
const NIX_SUFFIX = '-steamcompattool';

function kindOf(name, source) {
  const n = String(name || '');
  if (/cachyos/i.test(n)) return 'cachyos';
  if (/^UMU-Proton/i.test(n)) return 'umu';
  if (/^GE-Proton|proton-ge/i.test(n)) return 'ge';
  if (source === 'valve') return 'valve';
  return 'autre';
}

// Nom que Steam donne à ses propres Proton dans son réglage (les dossiers s'appellent « Proton 9.0 (Beta) », « Proton - Experimental »…).
function valveName(folder) {
  const f = String(folder || '');
  if (/experimental/i.test(f)) return 'proton_experimental';
  if (/hotfix/i.test(f)) return 'proton_hotfix';
  const m = /^Proton (\d+)\.(\d+)/.exec(f);
  return m ? 'proton_' + m[1] + (m[2] === '0' ? '' : m[2]) : '';
}

const versionKey = s => String(s).split(/[^0-9]+/).filter(Boolean).map(Number);
function compareVersion(a, b) {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

// ---------- Détection ----------

function steamRoots(home, env) {
  const out = [
    { dir: P.join(home, '.local', 'share', 'Steam'), source: 'steam' },
    { dir: P.join(home, '.steam', 'root'), source: 'steam' },
    { dir: P.join(home, '.steam', 'steam'), source: 'steam' }
  ];
  const data = env && env.XDG_DATA_HOME;
  if (data && P.isAbsolute(data)) out.push({ dir: P.join(data, 'Steam'), source: 'steam' });
  const flat = P.join(home, '.var', 'app', 'com.valvesoftware.Steam');
  out.push({ dir: P.join(flat, 'data', 'Steam'), source: 'flatpak' }, { dir: P.join(flat, '.local', 'share', 'Steam'), source: 'flatpak' });
  return out;
}

function toolDirs(home, env) {
  const out = steamRoots(home, env).map(r => ({ dir: P.join(r.dir, 'compatibilitytools.d'), source: r.source }));
  out.push({ dir: '/usr/share/steam/compatibilitytools.d', source: 'systeme' }, { dir: '/usr/local/share/steam/compatibilitytools.d', source: 'systeme' });
  for (const d of String((env && env.STEAM_EXTRA_COMPAT_TOOLS_PATHS) || '').split(':')) {
    if (d && P.isAbsolute(d)) out.push({ dir: d, source: 'systeme' });
  }
  out.push({ dir: P.join(home, '.config', 'heroic', 'tools', 'proton'), source: 'heroic' },
    { dir: P.join(home, '.var', 'app', 'com.heroicgameslauncher.hgl', 'config', 'heroic', 'tools', 'proton'), source: 'heroic' },
    { dir: P.join(home, '.local', 'share', 'lutris', 'runners', 'proton'), source: 'lutris' });
  return out;
}

async function readText(fs, file, max) {
  try {
    const t = String(await fs.readFile(file, 'utf8'));
    return t.length > (max || 2 * 1024 * 1024) ? '' : t;
  } catch (e) { return ''; }
}

// Le dossier est-il un Proton ? (il contient le programme « proton ») Renvoie la fiche, ou null.
async function readTool(fs, dir, source, label) {
  try { if (!(await fs.stat(P.join(dir, 'proton'))).isFile()) return null; } catch (e) { return null; }
  const folder = P.basename(dir);
  let internal = '', display = '';
  const vdf = await readText(fs, P.join(dir, 'compatibilitytool.vdf'));
  if (vdf) {
    const root = parseVdf(vdf);
    const tools = (root.compatibilitytools && root.compatibilitytools.compat_tools) || root.compat_tools || {};
    internal = Object.keys(tools)[0] || '';
    display = internal && tools[internal] && typeof tools[internal].display_name === 'string' ? tools[internal].display_name : '';
  }
  if (!internal && source === 'valve') internal = valveName(folder);
  const name = label || folder;
  let marker = null;
  try { marker = JSON.parse(await fs.readFile(P.join(dir, MARKER), 'utf8')); } catch (e) { marker = null; }
  return {
    id: name, label: name, path: dir, source: marker ? 'omni' : source, kind: kindOf(name + ' ' + display, source),
    internal: internal || folder, removable: !!marker, tag: marker && typeof marker.tag === 'string' ? marker.tag : ''
  };
}

// GLF-OS et NixOS rangent les Proton du système dans /nix/store (« …-proton-ge-bin-GE-Proton10-34-steamcompattool »).
async function nixTools(o) {
  const fs = o.fs || fsp;
  const store = o.nixStore || '/nix/store';
  let paths = [];
  if (o.exec) {
    // Seulement les paquets du système actuel (pas les anciennes versions gardées par Nix).
    const r = await o.exec('/run/current-system/sw/bin/nix-store', ['--query', '--requisites', '/run/current-system'], { timeout: 6000, env: o.env }).catch(() => null);
    if (r && r.code === 0) paths = String(r.stdout).split('\n').map(s => s.trim()).filter(s => s.startsWith(store + '/') && s.endsWith(NIX_SUFFIX));
  }
  if (!paths.length) {
    let names = [];
    try { names = await fs.readdir(store); } catch (e) { return []; }
    paths = names.filter(n => n.endsWith(NIX_SUFFIX)).slice(0, 60).map(n => P.join(store, n));
  }
  return paths.filter(p => /proton/i.test(P.basename(p))).map(p => ({
    dir: p, source: 'systeme',
    label: P.basename(p).replace(/^[a-z0-9]{32}-/, '').slice(0, -NIX_SUFFIX.length).replace(/^proton-ge-bin-/, '')
  }));
}

// o : { home, env, fs, exec, libraries (dossiers Steam), nixStore }. Renvoie la liste, sans doublons, les plus récents d'abord.
async function detect(o) {
  const fs = o.fs || fsp;
  const home = o.home;
  const env = o.env || {};
  const found = [];
  const seenDirs = new Set();
  const seenNames = new Set();
  const add = async (dir, source, label) => {
    let real = dir;
    try { if (fs.realpath) real = await fs.realpath(dir); } catch (e) { return; }
    if (seenDirs.has(real)) return;
    seenDirs.add(real);
    const t = await readTool(fs, dir, source, label);
    if (!t || seenNames.has(t.id.toLowerCase())) return;
    seenNames.add(t.id.toLowerCase());
    found.push(t);
  };
  const names = async dir => { try { return await fs.readdir(dir); } catch (e) { return []; } };
  for (const d of toolDirs(home, env)) {
    for (const n of await names(d.dir)) if (!n.startsWith('.')) await add(P.join(d.dir, n), d.source);
  }
  const libs = steamRoots(home, env).map(r => r.dir).concat(o.libraries || []);
  for (const lib of libs) {
    const common = P.join(lib, 'steamapps', 'common');
    for (const n of await names(common)) if (/^Proton\b/i.test(n)) await add(P.join(common, n), 'valve');
  }
  for (const x of await nixTools(o)) await add(x.dir, x.source, x.label);
  const rank = { ge: 0, cachyos: 1, umu: 2, autre: 3, valve: 4 };
  return found.sort((a, b) => (rank[a.kind] - rank[b.kind]) || compareVersion(b.label, a.label) || a.label.localeCompare(b.label));
}

// « Automatique » : le GE-Proton le plus récent, sinon Proton-CachyOS, sinon UMU-Proton. Les Proton de Steam ne sont pas pris d'office.
function pickAuto(list) {
  return (list || []).find(t => t.kind !== 'valve') || null;
}
// Le Proton demandé ; s'il a disparu (mis à jour), le plus récent de la même famille.
function choose(list, id) {
  if (!id) return pickAuto(list);
  const exact = (list || []).find(t => t.id === id);
  if (exact) return exact;
  const kind = kindOf(id, /^Proton/.test(id) ? 'valve' : '');
  return (kind !== 'autre' && (list || []).find(t => t.kind === kind)) || pickAuto(list);
}

// ---------- Téléchargement ----------

// Dossier où ranger un Proton téléchargé : celui que Steam regarde (et qu'umu-run sait utiliser).
const steamDirs = home => [P.join(home, '.local', 'share', 'Steam'), P.join(home, '.steam', 'root'), P.join(home, '.var', 'app', 'com.valvesoftware.Steam', 'data', 'Steam')];
const installRoots = home => steamDirs(home).map(d => P.join(d, 'compatibilitytools.d'));
async function installRoot(o) {
  const fs = o.fs || fsp;
  const dirs = steamDirs(o.home);
  for (const [i, d] of dirs.entries()) {
    try { await fs.stat(d); return installRoots(o.home)[i]; } catch (e) { /* suivant */ }
  }
  return installRoots(o.home)[0];
}

// La dernière version publiée. 1.2.3 : si la version marquée « dernière » n'a pas les fichiers pour PC (variantes « native », « base »…),
// on prend la plus récente des dernières versions qui les a (une demande de plus, seulement dans ce cas).
async function latest(kind, fetchImpl) {
  const def = KINDS[kind];
  if (!def) throw new Error('Proton inconnu.');
  const ask = async what => {
    let res;
    try { res = await fetchImpl('https://api.github.com/repos/' + def.repo + '/' + what, { headers: { 'User-Agent': 'Omni-Gaming', Accept: 'application/vnd.github+json' } }); }
    catch (e) { throw new Error('Pas de connexion à GitHub.'); }
    if (!res || !res.ok) throw new Error(res && (res.status === 403 || res.status === 429) ? 'GitHub limite temporairement les demandes ; réessaie plus tard.' : 'GitHub ne répond pas (code ' + (res && res.status) + ').');
    return res.json();
  };
  const filesOf = release => {
    const assets = Array.isArray(release && release.assets) ? release.assets : [];
    const file = assets.find(a => a && def.asset.test(String(a.name)));
    const sum = file && assets.find(a => a && a.name === def.sum(file.name));
    return file && sum ? { file, sum } : null;
  };
  let j = await ask('releases/latest');
  let found = filesOf(j);
  if (!found) {
    const list = await ask('releases?per_page=15');
    j = (Array.isArray(list) ? list : []).find(r => r && !r.draft && !r.prerelease && filesOf(r));
    found = j ? filesOf(j) : null;
  }
  if (!found) throw new Error('La dernière version de ' + def.label + ' n\'a pas les fichiers attendus.');
  const { file, sum } = found;
  const prefix = 'https://github.com/' + def.repo + '/releases/download/';
  for (const a of [file, sum]) if (typeof a.browser_download_url !== 'string' || !a.browser_download_url.startsWith(prefix)) throw new Error('Adresse de téléchargement inattendue : téléchargement refusé.');
  if (!(file.size > 0 && file.size <= MAX_ARCHIVE)) throw new Error('Taille de fichier anormale : téléchargement refusé.');
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(String(file.digest || ''));
  return {
    kind, label: def.label, tag: String(j.tag_name || '').slice(0, 80), name: file.name, size: file.size,
    url: file.browser_download_url, sumUrl: sum.browser_download_url, sha256: digest ? digest[1].toLowerCase() : ''
  };
}

// Empreinte SHA-512 attendue, lue dans le petit fichier « .sha512sum » publié à côté.
function expectedSum(text, name) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{128})\s+\*?(\S+)\s*$/.exec(line);
    if (m && P.basename(m[2]) === name) return m[1].toLowerCase();
  }
  return '';
}

function stopIfCanceled(o) {
  if (o.canceled && o.canceled()) throw Object.assign(new Error('Téléchargement annulé.'), { code: 'canceled' });
}

async function downloadTo(res, file, o) {
  const sha512 = crypto.createHash('sha512');
  const sha256 = crypto.createHash('sha256');
  const out = (o.createWriteStream || nodeFs.createWriteStream)(file);
  let failure = null;
  out.on('error', e => { failure = e; });
  let done = 0;
  try {
    for await (const chunk of res.body) {
      stopIfCanceled(o);
      if (failure) throw failure;
      const buf = Buffer.from(chunk);
      done += buf.length;
      if (done > o.size) throw new Error('Le fichier reçu est plus gros que prévu.');
      sha512.update(buf); sha256.update(buf);
      if (!out.write(buf)) await new Promise(r => { const go = () => { out.off('drain', go); out.off('error', go); r(); }; out.on('drain', go); out.on('error', go); });
      if (o.onProgress) o.onProgress({ phase: 'download', done, total: o.size });
    }
  } finally {
    await new Promise(r => { out.end(r); });
  }
  if (failure) throw failure;
  if (done !== o.size) throw new Error('Le fichier téléchargé est incomplet.');
  return { sha512: sha512.digest('hex'), sha256: sha256.digest('hex') };
}

// o : { home, env, fs, fetchImpl, exec, tar (chemin de « tar »), onProgress, canceled(), list (déjà détectés) }
async function install(kind, o) {
  const fs = o.fs || fsp;
  const info = await latest(kind, o.fetchImpl);
  const have = (o.list || []).find(t => t.kind === kind && (t.tag === info.tag || info.name.startsWith(t.label)));
  if (have) return { ok: true, already: true, tool: have, message: have.label + ' est déjà installé.' };
  const root = await installRoot(o);
  await fs.mkdir(root, { recursive: true });
  if (fs.statfs) {
    try {
      const s = await fs.statfs(root);
      if (Number(s.bavail) * Number(s.bsize) < info.size * 5) throw Object.assign(new Error('Pas assez de place : il faut environ ' + Math.ceil(info.size * 5 / 1073741824) + ' Go libres.'), { code: 'space' });
    } catch (e) { if (e && e.code === 'space') throw e; }
  }
  const tmp = P.join(root, '.omni-tmp-' + process.pid + '-' + Date.now());
  const outDir = P.join(tmp, 'out');
  const archive = P.join(tmp, info.name);
  try {
    await fs.mkdir(outDir, { recursive: true });
    const sumRes = await o.fetchImpl(info.sumUrl, { headers: { 'User-Agent': 'Omni-Gaming' } });
    if (!sumRes || !sumRes.ok) throw new Error('GitHub ne donne pas l\'empreinte de vérification.');
    const sum = expectedSum(await sumRes.text(), info.name);
    if (!sum) throw new Error('Empreinte de vérification illisible : installation refusée par sécurité.');
    const res = await o.fetchImpl(info.url, { headers: { 'User-Agent': 'Omni-Gaming' }, signal: o.signal });
    if (!res || !res.ok || !res.body) throw new Error('Téléchargement impossible (code ' + (res && res.status) + ').');
    const got = await downloadTo(res, archive, { size: info.size, onProgress: o.onProgress, canceled: o.canceled, createWriteStream: o.createWriteStream });
    if (got.sha512 !== sum || (info.sha256 && got.sha256 !== info.sha256)) throw new Error('L\'empreinte du fichier ne correspond pas : fichier rejeté.');
    if (o.onProgress) o.onProgress({ phase: 'extract', done: info.size, total: info.size });
    const r = await o.exec(o.tar || 'tar', ['-xf', archive, '-C', outDir, '--no-same-owner'], { timeout: 20 * 60000, env: o.env });
    stopIfCanceled(o);
    if (r.code !== 0) throw new Error('L\'archive n\'a pas pu être ouverte' + (r.stderr ? ' (' + String(r.stderr).trim().split('\n')[0].slice(0, 120) + ')' : '') + '.');
    const tops = (await fs.readdir(outDir)).filter(n => !n.startsWith('.'));
    if (tops.length !== 1 || !(await readTool(fs, P.join(outDir, tops[0]), 'omni'))) throw new Error('L\'archive ne contient pas un Proton.');
    const dest = P.join(root, tops[0]);
    let exists = false;
    try { await fs.stat(dest); exists = true; } catch (e) { exists = false; }
    if (exists) {
      const old = await readTool(fs, dest, 'steam');
      if (old) return { ok: true, already: true, tool: old, message: old.label + ' est déjà installé.' };
      throw new Error('Un dossier du même nom existe déjà : ' + tops[0] + '.');
    }
    await fs.writeFile(P.join(outDir, tops[0], MARKER), JSON.stringify({ kind, tag: info.tag }));
    await fs.rename(P.join(outDir, tops[0]), dest);
    const tool = await readTool(fs, dest, 'omni');
    return { ok: true, tool, message: tool.label + ' est installé.' };
  } catch (e) {
    stopIfCanceled(o);   // « Annuler » coupe la connexion : l'erreur qui en vient est une annulation
    throw e;
  } finally {
    try { await fs.rm(tmp, { recursive: true, force: true }); } catch (e) { /* ignoré */ }
  }
}

// 1.3.12 (audit B6) : Omni fermé ou PC éteint pendant un téléchargement : le dossier provisoire (caché, jusqu'à environ 2 Go) restait pour toujours.
// Efface les restes de plus de 15 minutes (un autre Omni télécharge peut-être en ce moment). Renvoie le nombre de dossiers effacés.
const LEFTOVER = /^\.omni-tmp-\d+-\d+$/;
async function sweep(o) {
  const fs = o.fs || fsp;
  const now = (o.now || Date.now)();
  const newest = async (dir, depth) => {
    let t = 0;
    try { t = (await fs.stat(dir)).mtimeMs; } catch (e) { return now; }
    if (!(t > 0)) return now;   // date inconnue : on n'y touche pas
    let names = [];
    try { names = await fs.readdir(dir); } catch (e) { return t; }
    for (const n of names.slice(0, 50)) t = Math.max(t, depth > 0 ? await newest(P.join(dir, n), depth - 1) : 0);
    return t;
  };
  let removed = 0;
  for (const root of installRoots(o.home)) {
    let names = [];
    try { names = (await fs.readdir(root)).map(String); } catch (e) { continue; }
    for (const n of names.filter(x => LEFTOVER.test(x))) {
      const dir = P.join(root, n);
      if (now - await newest(dir, 2) < 15 * 60000) continue;
      try { await fs.rm(dir, { recursive: true, force: true }); removed++; } catch (e) { /* on réessaiera au prochain démarrage */ }
    }
  }
  return removed;
}

// Supprime un Proton qu'Omni a lui-même installé (et seulement celui-là).
async function remove(tool, fs) {
  const fsx = fs || fsp;
  if (!tool || !tool.removable || P.basename(P.dirname(tool.path)) !== 'compatibilitytools.d') return false;
  try { await fsx.stat(P.join(tool.path, MARKER)); } catch (e) { return false; }
  await fsx.rm(tool.path, { recursive: true, force: true });
  return true;
}

// ---------- Réglage de compatibilité de Steam (config.vdf) ----------

function vdfTokens(text) {
  const out = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
    if (c === '{' || c === '}') { out.push({ t: c, start: i, end: i + 1 }); i++; continue; }
    if (c === '"') {
      const start = i++;
      let v = '';
      while (i < n && text[i] !== '"') { if (text[i] === '\\' && i + 1 < n) i++; v += text[i++]; }
      i++;
      out.push({ t: 's', v, start, end: i });
      continue;
    }
    if (/\s/.test(c)) { i++; continue; }
    const start = i;
    let v = '';
    while (i < n && !/[\s{}"]/.test(text[i])) v += text[i++];
    out.push({ t: 's', v, start, end: i });
  }
  return out;
}

// Le bloc « key » placé directement dans le bloc ouvert au jeton « open » (-1 : tout en haut). { key, open, close } ou null.
function childBlock(toks, open, name) {
  const want = String(name).toLowerCase();
  let i = open + 1;
  while (i < toks.length && toks[i].t !== '}') {
    if (toks[i].t !== 's') { i++; continue; }
    const next = toks[i + 1];
    if (next && next.t === '{') {
      let depth = 0, j = i + 1;
      for (; j < toks.length; j++) {
        if (toks[j].t === '{') depth++;
        else if (toks[j].t === '}' && --depth === 0) break;
      }
      if (j >= toks.length) return null;
      if (toks[i].v.toLowerCase() === want) return { key: i, open: i + 1, close: j };
      i = j + 1;
    } else i += 2;
  }
  return null;
}

function mappings(text) {
  const ci = (o, k) => { if (!o || typeof o !== 'object') return undefined; const hit = Object.keys(o).find(x => x.toLowerCase() === k.toLowerCase()); return hit === undefined ? undefined : o[hit]; };
  let node = parseVdf(text);
  for (const k of ['InstallConfigStore', 'Software', 'Valve', 'Steam', 'CompatToolMapping']) node = ci(node, k);
  const out = {};
  if (node && typeof node === 'object') for (const [id, e] of Object.entries(node)) { const name = ci(e, 'name'); if (typeof name === 'string' && name) out[id] = name; }
  return out;
}

// Texte de config.vdf avec le Proton « tool » pour le jeu « appId » ; « tool » vide : on retire le choix. Lève une erreur sans rien changer si le fichier surprend.
function setMapping(text, appId, tool) {
  const id = String(appId);
  if (!/^\d{1,10}$/.test(id)) throw new Error('Numéro de jeu Steam invalide.');
  if (tool && !/^[A-Za-z0-9 ._()+-]{1,100}$/.test(tool)) throw new Error('Nom de Proton invalide.');
  const before = mappings(text);
  if ((before[id] || '') === (tool || '')) return text;
  const toks = vdfTokens(text);
  let at = -1;
  for (const k of ['InstallConfigStore', 'Software', 'Valve', 'Steam']) {
    const b = childBlock(toks, at, k);
    if (!b) throw new Error('Réglages de Steam non reconnus : rien n\'a été changé.');
    at = b.open;
  }
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const entry = d => '\t'.repeat(d) + '"' + id + '"' + nl + '\t'.repeat(d) + '{' + nl + '\t'.repeat(d + 1) + '"name"\t\t"' + tool + '"' + nl
    + '\t'.repeat(d + 1) + '"config"\t\t""' + nl + '\t'.repeat(d + 1) + '"priority"\t\t"250"' + nl + '\t'.repeat(d) + '}' + nl;
  const lineStart = pos => text.lastIndexOf('\n', pos - 1) + 1;
  const map = childBlock(toks, at, 'CompatToolMapping');
  let out;
  if (map) {
    const old = childBlock(toks, map.open, id);
    if (old) {
      const from = lineStart(toks[old.key].start);
      let to = text.indexOf('\n', toks[old.close].end);
      to = to < 0 ? text.length : to + 1;
      out = text.slice(0, from) + (tool ? entry(5) : '') + text.slice(to);
    } else if (tool) {
      const pos = lineStart(toks[map.close].start);
      out = text.slice(0, pos) + entry(5) + text.slice(pos);
    } else return text;
  } else {
    if (!tool) return text;
    let depth = 0, j = at;
    for (; j < toks.length; j++) {
      if (toks[j].t === '{') depth++;
      else if (toks[j].t === '}' && --depth === 0) break;
    }
    if (j >= toks.length) throw new Error('Réglages de Steam incomplets : rien n\'a été changé.');
    const pos = lineStart(toks[j].start);
    out = text.slice(0, pos) + '\t\t\t\t"CompatToolMapping"' + nl + '\t\t\t\t{' + nl + entry(5) + '\t\t\t\t}' + nl + text.slice(pos);
  }
  // Relecture avant de faire confiance : seul ce jeu doit avoir changé.
  const after = mappings(out);
  const expected = Object.assign({}, before);
  if (tool) expected[id] = tool; else delete expected[id];
  const same = Object.keys(expected).length === Object.keys(after).length && Object.keys(expected).every(k => after[k] === expected[k]);
  if (!same) throw new Error('La modification n\'a pas pu être vérifiée : rien n\'a été changé.');
  return out;
}

// Écrit le choix dans Steam (Steam doit être fermé : c'est à l'appelant de le vérifier). L'ancien fichier est gardé à côté.
async function applyMapping(steamDir, appId, tool, fs) {
  const fsx = fs || fsp;
  const file = P.join(steamDir, 'config', 'config.vdf');
  const text = String(await fsx.readFile(file, 'utf8'));
  const next = setMapping(text, appId, tool);
  if (next === text) return { changed: false };
  await fsx.copyFile(file, file + '.omni-backup');
  await fsx.writeFile(file + '.omni-tmp', next);
  await fsx.rename(file + '.omni-tmp', file);
  return { changed: true };
}

module.exports = {
  KINDS, MARKER, kindOf, valveName, compareVersion, toolDirs, steamRoots, detect, pickAuto, choose,
  installRoot, latest, expectedSum, install, sweep, remove, vdfTokens, mappings, setMapping, applyMapping
};

// Steam est-il ouvert ? (lecture seule de /proc, sans programme extérieur)
async function steamRunning(o) {
  const fs = (o && o.fs) || fsp;
  const root = (o && o.procDir) || '/proc';
  let names = [];
  try { names = await fs.readdir(root); } catch (e) { return false; }
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    try { if (String(await fs.readFile(P.join(root, n, 'comm'), 'utf8')).trim() === 'steam') return true; } catch (e) { /* programme fini ou illisible */ }
  }
  return false;
}
module.exports.steamRunning = steamRunning;
