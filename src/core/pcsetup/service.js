'use strict';
// « Premier démarrage du PC » (1.4.5) : ce qui agit vraiment sous Windows. Omni ne tourne jamais en administrateur : seules les actions qui en ont
// besoin ouvrent la demande d'autorisation de Windows, au moment d'agir. Aucun mot de passe ne passe par ici (les comptes se créent dans Windows).
const nodeFs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./catalog');
const S = require('./scripts');
const R = require('./resume');
const setupFile = require('./setupfile');
const { defaultExec, hideSecrets } = require('../exec');

const WINGET_OK = [0, 3010, 1641, -1978335189, -1978335135];
const WINGET_NOT_FOUND = -1978335212;
// 1.4.6 (vu à l'essai avec AdwCleaner) : Omni lancé en administrateur, winget refuse d'installer « pour toi seul ».
const WINGET_ADMIN = -1978335107;
// 1.4.6 (demandé) : auto = emplacements habituels ; semi = dossiers choisis avant ; manual = chaque installeur s'ouvre.
const MODES = ['auto', 'semi', 'manual'];
// Ces rubriques choisissent elles-mêmes leur dossier (messageries, composants de Windows).
const FIXED_PLACE = ['com', 'run'];
// Un dossier tapé par la personne : un vrai chemin « X:\… », rien d'étrange, jamais dans le dossier de Windows.
function cleanLocation(text) {
  const p = String(text || '').trim().replace(/\//g, '\\').replace(/\\+$/, '');
  if (p.length > 200 || !/^[A-Za-z]:\\./.test(p) || /[<>:"|?*\x00-\x1f]/.test(p.slice(2))) return '';
  if (p.slice(3).split('\\').some(part => !part || /^\.+$/.test(part) || /[. ]$/.test(part))) return '';
  return /^[A-Za-z]:\\windows(\\|$)/i.test(p) ? '' : p;
}
const LONG = 60 * 60 * 1000;
const WU_LONG = 3 * LONG;   // 2.0.1 : les mises à jour de Windows peuvent être longues
// 2.0.1 : les commandes répondent par un code ; la phrase est ici (et traduite à l'écran).
const WHY = {
  'PD-OLD': 'Cette option n\'existe pas avant Windows 11 22H2.',
  'PD-NOTSAVED': 'Windows n\'a pas enregistré ce choix.',
  'PD-NOSERVICE': 'Le service Microsoft Update n\'a pas pu être ajouté.',
  'PD-EXISTS': 'Ce nom de compte existe déjà.',
  'PD-ADMIN': 'Il faut que le compte en cours soit administrateur.'
};
const why = (detail) => { const code = /PD-[A-Z]+/.exec(String(detail || '')); return (code && WHY[code[0]]) || String(detail || ''); };
const signed = (c) => (Number(c) > 0x7fffffff ? Number(c) - 0x100000000 : Number(c));
const PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];

function createPcSetup(o) {
  const fs = o.fs || nodeFs;
  const exec = o.exec || defaultExec;
  const env = o.env || process.env;
  const log = o.log || (() => {});
  const send = o.send || (() => {});
  const win = (o.platform || process.platform) === 'win32';
  const undoFile = path.join(o.userData, 'pc-annulation.txt');
  const tmp = () => path.join(o.tmpDir, 'omni-pc-' + crypto.randomBytes(8).toString('hex') + '.txt');
  let busy = '';
  let stopAsked = false;

  // Jamais de chemin personnel ni de nom d'utilisateur à l'écran ou dans le journal.
  function clean(text) {
    let t = String(text || '');
    for (const [v, to] of [[env.USERPROFILE, '~'], [env.USERNAME, '…']]) if (v && v.length > 1) t = t.split(v).join(to);
    return hideSecrets(t).slice(0, 300);
  }
  const emit = (kind, id, status, detail) => send({ kind, id, status, detail: clean(detail) });

  async function ps(script, timeout) {
    return exec('powershell.exe', PS_ARGS.concat(['-EncodedCommand', S.encode(script)]), { timeout: timeout || 120000 });
  }
  // Commande avec l'autorisation de Windows : ses résultats arrivent dans un fichier temporaire, lu au fur et à mesure.
  async function elevated(makeScript, onLine, timeout) {
    const res = tmp();
    fs.writeFileSync(res, '');
    let seen = 0;
    const read = () => {
      let text = '';
      try { text = fs.readFileSync(res, 'utf8'); } catch (e) { return; }
      const lines = S.parseResults(text.slice(0, text.lastIndexOf('\n') + 1));
      for (; seen < lines.length; seen++) if (onLine) onLine(lines[seen]);
    };
    const timer = setInterval(read, 400);
    let r;
    try {
      r = await exec('powershell.exe', PS_ARGS.concat(['-Command', S.elevateScript(makeScript(res))]), { timeout: timeout || LONG });
    } finally {
      clearInterval(timer);
      read();
      try { fs.unlinkSync(res); } catch (e) { /* le dossier temporaire sera vidé par Windows */ }
    }
    return { refused: /PD-REFUSED/.test(String(r.stdout || '')), code: r.code };
  }

  async function single(name, fn) {
    if (!win) return { ok: false, message: 'Le premier démarrage du PC est disponible sous Windows.' };
    if (busy) return { ok: false, busy: true, message: 'Une autre action est en cours : attends qu\'elle se termine.' };
    busy = name; stopAsked = false;
    try { return await fn(); } finally { busy = ''; }
  }

  function readUndo() {
    try { return S.parseUndo(fs.readFileSync(undoFile, 'utf8')); } catch (e) { return []; }
  }
  // Ce que la page doit connaître : la liste (sans les chemins), et le nombre de réglages annulables.
  function state() {
    return {
      ok: true, windows: win, busy,
      categories: C.CATEGORIES,
      software: C.SOFTWARE.map(x => ({ id: x.id, cat: x.cat, name: x.name, desc: x.desc, method: x.method, only: x.only || '' })),
      profiles: C.PROFILES,
      groups: C.SETTING_GROUPS,
      settings: C.SETTINGS.map(x => ({ id: x.id, group: x.group, name: x.name, desc: x.desc, admin: !!x.admin, danger: !!x.danger, noUndo: !!x.noUndo, hidden: !!x.hidden })),
      bloat: C.BLOAT.map(x => ({ id: x.id, name: x.name, desc: x.desc, flag: x.flag })),
      undoCount: readUndo().length
    };
  }

  function expand(p) {
    return p.replace(/%([^%]+)%/g, (m, k) => env[k] || env[k.toUpperCase()] || (k === 'ProgramFiles(x86)' ? 'C:\\Program Files (x86)' : k === 'ProgramFiles' ? 'C:\\Program Files' : m));
  }
  async function hasWinget() {
    try { const r = await exec('winget', ['--version'], { timeout: 20000 }); return r.code === 0; } catch (e) { return false; }
  }
  // La liste des identifiants installés d'après winget (« winget export »).
  async function wingetIds() {
    const file = tmp();
    try {
      await exec('winget', ['export', '-o', file, '--accept-source-agreements', '--disable-interactivity'], { timeout: 120000 });
      const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
      const out = [];
      for (const src of (j && j.Sources) || []) for (const p of src.Packages || []) if (p && p.PackageIdentifier) out.push(String(p.PackageIdentifier).toLowerCase());
      return out;
    } catch (e) {
      log('Premier démarrage : liste de winget non lue.');
      return [];
    } finally { try { fs.unlinkSync(file); } catch (e) { /* pas écrit */ } }
  }
  async function appxNames() {
    try {
      const r = await ps(S.bloatListScript(), 90000);
      const j = JSON.parse(String(r.stdout || '').trim().replace(/^﻿/, ''));
      return Array.isArray(j) ? j.map(String) : [];
    } catch (e) { return null; }
  }
  async function programs() {
    try {
      const r = await ps(S.programsScript(), 90000);
      return JSON.parse(String(r.stdout || '').trim().replace(/^\uFEFF/, ''));
    } catch (e) { log('Premier démarrage : liste des applications de Windows non lue.'); return null; }
  }
  async function hardware() {
    try {
      const r = await ps(S.hardwareScript(), 60000);
      const hw = JSON.parse(String(r.stdout || '').trim().replace(/^\uFEFF/, ''));
      const drives = [].concat(hw.drives || []).map(x => String(x).toUpperCase()).filter(x => /^[A-Z]$/.test(x)).sort();
      return { gpu: S.gpuVendors(hw.gpu), drives };
    } catch (e) { return { gpu: { nvidia: false, amd: false }, drives: [] }; }
  }

  // Ce qui est déjà là : on ne le réinstalle pas.
  async function detect() {
    if (!win) return { ok: false, message: 'Le premier démarrage du PC est disponible sous Windows.' };
    const tool = await hasWinget();
    const [ids, hw, appx, seen] = await Promise.all([tool ? wingetIds() : [], hardware(), appxNames(), programs()]);
    const have = new Set(ids);
    const known = new Set(C.present(seen));
    const installed = C.SOFTWARE.filter(x => {
      if (known.has(x.id)) return true;
      if (x.ids.length && x.ids.every(id => have.has(String(id).toLowerCase()))) return true;
      if (x.appx && appx && appx.includes(x.appx)) return true;
      return (x.exe || []).some(p => { try { return fs.existsSync(expand(p)); } catch (e) { return false; } });
    }).map(x => x.id);
    return { ok: true, winget: tool, gpu: hw.gpu, drives: hw.drives, installed, bloat: appx ? S.bloatPresent(appx) : null };
  }

  // ---------- Logiciels ----------

  function wingetMessage(code) {
    if (code === WINGET_NOT_FOUND) return 'Introuvable dans winget : installe-le depuis sa page officielle.';
    if (code === -1978335224) return 'Le téléchargement n\'a pas marché.';
    if (code === -1978335215) return 'Le fichier téléchargé n\'est pas celui attendu : rien n\'a été installé.';
    if (code === -1978335216) return 'Ce logiciel ne marche pas sur ce PC.';
    if (code === WINGET_ADMIN) return 'winget refuse ce logiciel quand Omni est lancé en administrateur.';
    return 'winget a renvoyé le code ' + code + '.';
  }
  async function installOne(x, choice) {
    if (x.method === 'page') { await o.openExternal(x.url); return { status: 'skip', detail: 'Sa page officielle est ouverte : installe-le depuis là.' }; }
    if (x.method === 'feature') {
      let line = null;
      const r = await elevated((res) => [S.prelude(res), 'try { Enable-WindowsOptionalFeature -Online -FeatureName ' + S.q(x.ids[0]) + " -All -NoRestart | Out-Null; Out-Res 'f' 'ok' '' } catch { Out-Res 'f' 'fail' $_.Exception.Message }"].join('\n'), (l) => { line = l; });
      if (r.refused) return { status: 'fail', detail: 'Autorisation refusée.' };
      return line && line.status === 'ok' ? { status: 'ok', detail: '' } : { status: 'fail', detail: (line && line.detail) || 'L\'activation n\'a pas abouti.' };
    }
    const manual = choice.mode === 'manual';
    const place = choice.mode === 'semi' && x.method === 'winget' && !FIXED_PLACE.includes(x.cat) ? choice.paths[x.id] || '' : '';
    // 2.0.1 : Battle.net demande un dossier à winget (comme l'installateur de launchers d'Omni).
    const where = place || (x.location ? path.win32.join(env['ProgramFiles(x86)'] || env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', ...x.location) : '');
    for (const id of x.ids) {
      // « Manuel » : la fenêtre d'installation du logiciel s'ouvre ; sinon tout est silencieux.
      const args = ['install', '-e', '--id', id, '--source', x.method === 'store' ? 'msstore' : 'winget']
        .concat(manual ? ['--interactive'] : ['--silent', '--disable-interactivity'], ['--accept-source-agreements', '--accept-package-agreements'], where ? ['--location', where] : []);
      let code = signed((await winget(args, downloadProgress(x.id))).code);
      log('Premier démarrage : winget, ' + id + ', code ' + code + '.');
      if (code === WINGET_ADMIN && x.method === 'winget') {
        code = signed((await winget(args.concat(['--scope', 'machine']), downloadProgress(x.id))).code);
        log('Premier démarrage : winget, ' + id + ' pour tout le PC, code ' + code + '.');
        if (!WINGET_OK.includes(code) && x.url) {
          await o.openExternal(x.url);
          return { status: 'skip', detail: 'Omni est lancé en administrateur : sa page officielle est ouverte, installe-le depuis là.' };
        }
      }
      if (!WINGET_OK.includes(code)) {
        if (code === WINGET_NOT_FOUND && x.url) await o.openExternal(x.url);
        return { status: 'fail', detail: wingetMessage(code) };
      }
    }
    if (place && !filled(place)) return { status: 'ok', detail: 'Installé à son emplacement habituel : il ignore le dossier choisi.' };
    return { status: 'ok', detail: '' };
  }
  // winget avec, quand c'est possible, ce qu'il écrit au fur et à mesure (téléchargement en cours).
  const winget = (args, onText) => (o.stream && onText ? o.stream('winget', args, onText, LONG) : exec('winget', args, { timeout: LONG }));
  function downloadProgress(id) {
    let said = '';
    return (text) => {
      const m = Array.from(String(text).matchAll(/([\d.,]+)\s*([KMG])B\s*\/\s*([\d.,]+)\s*([KMG])B/g)).pop();
      if (!m) return;
      const units = { K: 'Ko', M: 'Mo', G: 'Go' };
      const line = 'Téléchargement : ' + m[1] + ' ' + units[m[2]] + ' sur ' + m[3] + ' ' + units[m[4]];
      if (line === said) return;
      said = line;
      emit('install', id, 'run', line);
    };
  }
  const filled = (dir) => { try { return fs.readdirSync(dir).length > 0; } catch (e) { return false; } };
  function install(ids, opts) {
    return single('install', async () => {
      const list = (Array.isArray(ids) ? ids : []).map(id => C.software(String(id))).filter(Boolean);
      const choice = { mode: opts && MODES.includes(opts.mode) ? opts.mode : 'auto', paths: {} };
      if (choice.mode === 'semi') {
        for (const x of list) {
          const typed = opts.paths && opts.paths[x.id];
          if (typed === undefined || x.method !== 'winget' || FIXED_PLACE.includes(x.cat)) continue;
          choice.paths[x.id] = cleanLocation(typed);
          if (!choice.paths[x.id]) return { ok: false, message: 'Le dossier choisi n\'est pas utilisable : écris par exemple D:\\Programmes.' };
        }
      }
      if (!list.length) return { ok: true, done: 0, failed: 0 };
      if (!await hasWinget()) return { ok: false, message: 'winget n\'est pas là : mets à jour « Programme d\'installation d\'application » dans le Microsoft Store, puis recommence.' };
      let done = 0, failed = 0, left = 0;
      for (const x of list) {
        if (stopAsked) { left++; emit('install', x.id, 'wait', 'En pause'); continue; }
        emit('install', x.id, 'run', '');
        let r;
        try { r = await installOne(x, choice); } catch (e) { r = { status: 'fail', detail: e && e.message }; }
        if (r.status === 'ok') done++; else if (r.status === 'fail') failed++;
        emit('install', x.id, r.status, r.detail);
      }
      return { ok: true, done, failed, left };
    });
  }
  function stop() { stopAsked = true; return { ok: true }; }

  // ---------- Réglages ----------

  function applySettings(ids, opts) {
    return single('settings', async () => {
      const list = (Array.isArray(ids) ? ids : []).map(id => C.setting(String(id))).filter(Boolean);
      const restore = !!(opts && opts.restore);
      if (!list.length) return { ok: true, done: 0, failed: 0 };
      fs.mkdirSync(path.dirname(undoFile), { recursive: true });
      const res = new Map(list.map(s => [s.id, { user: S.hasPart(S.settingParts(s).user), admin: S.hasPart(S.settingParts(s).admin), bad: '' }]));
      let restored = null;
      const take = (side) => (l) => {
        if (l.id === 'restore') { restored = l.status === 'ok'; emit('setting', 'restore', l.status, l.detail); return; }
        const r = res.get(l.id);
        if (!r) return;
        r[side] = false;
        if (l.status !== 'ok') r.bad = r.bad || l.detail || 'Échec';
        if (!r.user && !r.admin) emit('setting', l.id, r.bad ? 'fail' : 'ok', r.bad);
      };
      for (const s of list) emit('setting', s.id, 'run', '');
      const needAdmin = list.some(s => S.hasPart(S.settingParts(s).admin)) || restore;
      let refused = false;
      // Le point de restauration d'abord : il doit précéder tous les changements.
      if (needAdmin) {
        const e = await elevated((file) => S.settingsScript(list.map(s => s.id), 'admin', { undoFile, res: file, restore }), take('admin'));
        refused = e.refused;
      }
      if (refused) for (const [id, r] of res) if (r.admin) { r.admin = false; r.bad = 'Autorisation refusée.'; if (!r.user) emit('setting', id, 'fail', r.bad); }
      if (list.some(s => S.hasPart(S.settingParts(s).user))) {
        const out = await ps(S.settingsScript(list.map(s => s.id), 'user', { undoFile }));
        for (const l of S.parseResults(out.stdout)) take('user')(l);
      }
      // Ce qui n'a pas répondu est compté comme raté, jamais comme fait.
      for (const [id, r] of res) if (r.user || r.admin) { r.bad = r.bad || 'Windows n\'a pas répondu.'; emit('setting', id, 'fail', r.bad); }
      try { await ps(S.broadcastScript(), 30000); } catch (e) { /* les réglages prendront effet à la prochaine session */ }
      const failed = Array.from(res.values()).filter(r => r.bad).length;
      log('Premier démarrage : ' + (res.size - failed) + ' réglage(s) appliqué(s), ' + failed + ' échec(s).');
      return { ok: true, done: res.size - failed, failed, refused, restored, undoCount: readUndo().length };
    });
  }

  function undo() {
    return single('undo', async () => {
      const entries = readUndo();
      if (!entries.length) return { ok: true, done: 0, failed: 0, undoCount: 0 };
      const user = entries.filter(e => !S.isAdminEntry(e));
      const admin = entries.filter(S.isAdminEntry);
      let done = 0, failed = 0, keep = [];
      const take = (l) => { if (l.id !== 'undo') return false; const [n, b] = String(l.detail).split(' ').map(Number); done += n || 0; failed += b || 0; return true; };
      if (user.length) {
        const out = await ps(S.undoScript(user, ''));
        if (!S.parseResults(out.stdout).some(take)) { failed += user.length; keep = keep.concat(user); }
      }
      if (admin.length) {
        let answered = false;
        const e = await elevated((file) => S.undoScript(admin, file), (l) => { if (take(l)) answered = true; });
        if (e.refused || !answered) { failed += admin.length; keep = keep.concat(admin); }
      }
      // Ce qui n'a pas pu être annulé reste noté, dans l'ordre d'origine.
      const line = (e) => (e.type === 'plan' ? ['plan', e.guid] : e.type === 'keycreated' ? [e.type, e.key] : e.type === 'absent' ? [e.type, e.key, e.name] : [e.type, e.key, e.name, e.value]).join('\t');
      if (keep.length) fs.writeFileSync(undoFile, entries.filter(e => keep.includes(e)).map(line).join('\r\n') + '\r\n');
      else try { fs.unlinkSync(undoFile); } catch (e) { /* déjà parti */ }
      try { await ps(S.broadcastScript(), 30000); } catch (e) { /* prochaine session */ }
      return { ok: true, done, failed, undoCount: readUndo().length };
    });
  }

  // ---------- Applications préinstallées ----------

  async function bloatList() {
    if (!win) return { ok: false, message: 'Le premier démarrage du PC est disponible sous Windows.' };
    const names = await appxNames();
    if (!names) return { ok: false, message: 'Windows n\'a pas donné la liste des applications.' };
    return { ok: true, present: S.bloatPresent(names) };
  }
  function bloatRemove(ids) {
    return single('bloat', async () => {
      const list = (Array.isArray(ids) ? ids : []).map(String).filter(id => C.bloat(id));
      if (!list.length) return { ok: true, done: 0, failed: 0 };
      const seen = new Map();
      const e = await elevated((res) => S.bloatRemoveScript(list, res), (l) => { seen.set(l.id, l.status); emit('bloat', l.id, l.status, l.detail); });
      if (e.refused) return { ok: false, message: 'Autorisation refusée : rien n\'a été retiré.' };
      const done = list.filter(id => seen.get(id) === 'ok').length;
      for (const id of list) if (!['ok', 'fail'].includes(seen.get(id))) emit('bloat', id, 'fail', 'Windows n\'a pas répondu.');
      log('Premier démarrage : ' + done + ' application(s) préinstallée(s) retirée(s).');
      return { ok: true, done, failed: list.length - done };
    });
  }

  // ---------- Disques ----------

  const keepPaths = () => (o.keepPaths ? o.keepPaths() : []).concat([env.SystemDrive, env.USERPROFILE]);
  function readDisks(line) {
    if (!line || line.status !== 'ok') return null;
    try {
      const j = JSON.parse(line.detail);
      return { info: j, disks: [].concat(j.disks || []).map(x => Object.assign({}, x, { parts: [].concat(x.parts || []) })) };
    } catch (e) { return null; }
  }
  // Toujours relus : on ne formate jamais d'après une ancienne liste. Sans autorisation d'abord ; avec, si Windows refuse.
  async function readAll(asAdmin) {
    if (asAdmin) {
      let line = null;
      const e = await elevated((res) => S.disksScript(res), (l) => { if (l.id === 'disks') line = l; });
      return { read: readDisks(line), refused: e.refused };
    }
    const out = await ps(S.disksScript(''));
    return { read: readDisks(S.parseResults(out.stdout).find(l => l.id === 'disks')), refused: false };
  }
  function view(read) {
    const letters = S.protectedLetters(read.info, keepPaths());
    return read.disks.map(d => ({
      number: d.number, name: clean(d.name), size: d.size, bus: d.bus, locked: S.diskLock(d, letters),
      parts: d.parts.map(p => ({ letter: p.letter || '', size: p.size, free: p.free, label: clean(p.label), fs: p.fs }))
    }));
  }
  async function disks(asAdmin) {
    if (!win) return { ok: false, message: 'Le premier démarrage du PC est disponible sous Windows.' };
    const r = await readAll(!!asAdmin);
    if (!r.read) return { ok: false, needAdmin: !asAdmin, message: r.refused ? 'Autorisation refusée.' : 'Windows n\'a pas donné la liste des disques.' };
    return { ok: true, disks: view(r.read) };
  }
  function format(req) {
    return single('format', async () => {
      const p = req || {};
      if (p.confirm !== 'FORMATER') return { ok: false, message: 'Écris FORMATER pour confirmer.' };
      const r = await readAll(false);
      const read = r.read || (await readAll(true)).read;
      if (!read) return { ok: false, message: 'Windows n\'a pas donné la liste des disques : rien n\'a été fait.' };
      const disk = read.disks.find(d => d.number === p.number);
      const letters = S.protectedLetters(read.info, keepPaths());
      const lock = S.diskLock(disk, letters);
      if (lock) return { ok: false, message: lock + '.' };
      if (p.size !== disk.size) return { ok: false, message: 'Le disque a changé depuis la lecture : rien n\'a été fait.' };
      let last = null;
      const e = await elevated((res) => S.formatScript(disk, { letter: p.letter, fs: p.fs, label: p.label, letters }, res), (l) => { last = l; emit('format', String(disk.number), l.status, l.status === 'fail' ? l.detail : ''); });
      if (e.refused) return { ok: false, message: 'Autorisation refusée : rien n\'a été fait.' };
      if (!last || last.status !== 'ok') return { ok: false, message: 'Le formatage n\'a pas abouti : ' + clean((last && last.detail) || 'Windows n\'a pas répondu.') };
      log('Premier démarrage : un disque a été formaté.');
      return { ok: true, letter: String(last.detail || '').slice(0, 1) };
    });
  }

  // ---------- Mises à jour et comptes ----------

  async function windowsUpdates() {
    if (!win) return { ok: false, message: 'Le premier démarrage du PC est disponible sous Windows.' };
    const out = await ps(S.windowsUpdatesScript(), 5 * 60 * 1000);
    const l = S.parseResults(out.stdout).find(x => x.id === 'wu');
    if (!l || l.status !== 'ok') return { ok: false, message: 'La recherche n\'a pas abouti : ouvre Windows Update.' };
    return { ok: true, count: Number(l.detail) || 0 };
  }
  function upgradeAll() {
    return single('upgrade', async () => {
      if (!await hasWinget()) return { ok: false, message: 'winget n\'est pas là : mets à jour « Programme d\'installation d\'application » dans le Microsoft Store, puis recommence.' };
      const args = ['upgrade', '--all', '--silent', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'];
      // 2.0.1 : winget annonce « (2/5) Trouvé Nom [identifiant] » : c'est ce qui fait avancer la barre.
      let seen = '';
      const onText = (text) => {
        const m = Array.from(String(text).matchAll(/\((\d{1,3})\/(\d{1,3})\)\s+\S+\s+(.+?)\s*\[[^\]\r\n]+\]/g)).pop();
        if (!m || m[0] === seen) return;
        seen = m[0];
        send({ kind: 'upgrade', done: Number(m[1]), total: Number(m[2]), detail: clean(m[3]) });
      };
      const r = o.stream ? await o.stream('winget', args, onText, LONG) : await exec('winget', args, { timeout: LONG });
      const code = signed(r.code);
      log('Premier démarrage : mise à jour des logiciels, code ' + code + '.');
      if (WINGET_OK.includes(code)) return { ok: true, message: 'Les logiciels sont à jour.' };
      return { ok: false, message: 'Certains logiciels n\'ont pas pu être mis à jour (code ' + code + ').' };
    });
  }
  // ---------- 2.0.1 (demandé) : mises à jour de Windows depuis Omni, compte local, Explorateur, reprise ----------
  function wuOptions(req) {
    return single('wu-options', async () => {
      const want = { fast: !!(req && req.fast), other: !!(req && req.other) };
      if (!want.fast && !want.other) return { ok: true, fast: null, other: null };
      const seen = new Map();
      const e = await elevated((res) => S.wuOptionsScript(want, res), (l) => seen.set(l.id, l));
      if (e.refused) return { ok: false, message: 'Autorisation refusée : rien n\'a été changé.' };
      const of = (id, asked) => (!asked ? null : (seen.get(id) || {}).status === 'ok');
      const fast = of('wu-fast', want.fast), other = of('wu-other', want.other);
      const said = clean(Array.from(seen.values()).filter(l => l.status !== 'ok').map(l => why(l.detail)).join(' '));
      log('Premier démarrage : options de Windows Update appliquées.');
      return { ok: fast !== false && other !== false, fast, other, message: said };
    });
  }
  function wuInstall(req) {
    return single('wu-install', async () => {
      const options = { fast: !!(req && req.fast), other: !!(req && req.other) };
      let total = 0, later = 0, done = 0, failed = 0, end = null;
      const e = await elevated((res) => S.wuInstallScript(res, options), (l) => {
        if (l.id === 'wu-total') total = Number(l.detail) || 0;
        else if (l.id === 'wu-later') later = Number(l.detail) || 0;
        else if (l.id === 'wu-end') end = l;
        else if (/^wu-\d+$/.test(l.id)) {
          if (l.status === 'ok') done++; else if (l.status === 'fail') failed++;
          send({ kind: 'wu', id: l.id, status: l.status, detail: clean(l.detail), total });
        }
      }, WU_LONG);
      if (e.refused) return { ok: false, message: 'Autorisation refusée : rien n\'a été installé.' };
      if (!end || end.status !== 'ok') return { ok: false, message: 'Windows n\'a pas terminé les mises à jour : ouvre Windows Update.', total, done, failed, later };
      log('Premier démarrage : ' + done + ' mise(s) à jour de Windows installée(s), ' + failed + ' échec(s).');
      return { ok: true, total, done, failed, later, restart: end.detail === '1' };
    });
  }
  // Seulement après confirmation à l'écran.
  async function restart() {
    if (!win) return { ok: false, message: 'Le premier démarrage du PC est disponible sous Windows.' };
    const r = await exec('shutdown.exe', ['/r', '/t', '10'], { timeout: 20000 });
    return r.code === 0 ? { ok: true } : { ok: false, message: 'Windows n\'a pas accepté le redémarrage.' };
  }
  function createAccount(req) {
    return single('account', async () => {
      const p = req || {};
      const name = String(p.name || '').trim();
      const password = typeof p.password === 'string' ? p.password : '';
      if (!S.goodAccountName(name)) return { ok: false, message: 'Ce nom ne convient pas : 20 caractères au plus, sans / \\ [ ] : ; | = , + * ? < > @ ni guillemets.' };
      if (!p.noPassword && (password.length < 1 || password.length > 127)) return { ok: false, message: 'Écris un mot de passe, ou coche « Sans mot de passe ».' };
      let blob = '';
      if (!p.noPassword) {
        const r = await exec('powershell.exe', PS_ARGS.concat(['-EncodedCommand', S.encode(S.protectScript())]), { timeout: 60000, env: Object.assign({}, env, { OMNI_PWD: password }) });
        blob = String(r.stdout || '').trim();
        if (r.code !== 0 || !/^[A-Za-z0-9+/=]{40,8000}$/.test(blob)) return { ok: false, message: 'Windows n\'a pas pu protéger le mot de passe : rien n\'a été fait.' };
      }
      let line = null;
      const e = await elevated((res) => S.accountScript({ name, blob, admin: p.admin !== false }, res), (l) => { if (l.id === 'account') line = l; });
      if (e.refused) return { ok: false, message: 'Autorisation refusée : le compte n\'a pas été créé.' };
      if (!line || line.status !== 'ok') return { ok: false, message: 'Le compte n\'a pas été créé. ' + clean(why((line && line.detail) || '')) };
      log('Premier démarrage : un compte local a été créé.');   // jamais son nom
      return { ok: true };
    });
  }
  async function explorer(action) {
    if (!win) return { ok: false, message: 'Le premier démarrage du PC est disponible sous Windows.' };
    const r = await ps(S.explorerScript(action === 'restart' ? 'restart' : 'start'), 60000);
    const said = String(r.stdout || '').trim().split(/\r?\n/).pop();
    if (r.code !== 0) return { ok: false, message: 'Windows n\'a pas répondu.' };
    return { ok: true, message: action === 'restart' ? 'L\'Explorateur a redémarré.' : said === 'running' ? 'L\'Explorateur est déjà lancé.' : 'L\'Explorateur est relancé.' };
  }

  // ---------- Reprise après un plantage (du logiciel ou du PC) ----------
  // Seuls des choix sont gardés (listes fermées) : jamais de mot de passe, ni de nom de compte, ni de disque à formater.
  const resumeFile = path.join(o.userData, 'pc-reprise.json');
  function resumeSave(state) {
    const clean_ = R.clean(state);
    if (!clean_) return { ok: false };
    try {
      fs.mkdirSync(path.dirname(resumeFile), { recursive: true });
      fs.writeFileSync(resumeFile + '.tmp', JSON.stringify(clean_));
      fs.renameSync(resumeFile + '.tmp', resumeFile);
      return { ok: true };
    } catch (e) { log('Premier démarrage : la reprise n\'a pas pu être notée.'); return { ok: false }; }
  }
  function resumeLoad() {
    try { return { ok: true, state: R.clean(JSON.parse(fs.readFileSync(resumeFile, 'utf8'))) }; } catch (e) { return { ok: true, state: null }; }
  }
  function resumeClear() {
    try { fs.unlinkSync(resumeFile); } catch (e) { /* déjà parti */ }
    return { ok: true };
  }

  // 2.0.1 : les choix du dernier premier démarrage, gardés pour le « fichier de choix » du téléphone (voir setupfile.js).
  const choicesFile = path.join(o.userData, 'pc-choix.json');
  function choicesKeep(state) {
    const premier = setupFile.premierChoices(state);
    if (!premier) return { ok: false };
    try {
      fs.mkdirSync(path.dirname(choicesFile), { recursive: true });
      fs.writeFileSync(choicesFile + '.tmp', JSON.stringify(premier));
      fs.renameSync(choicesFile + '.tmp', choicesFile);
      return { ok: true };
    } catch (e) { log('Premier démarrage : les choix n\'ont pas pu être notés.'); return { ok: false }; }
  }
  function choicesLast() {
    try { return setupFile.premierChoices(JSON.parse(fs.readFileSync(choicesFile, 'utf8'))); } catch (e) { return null; }
  }

  async function openWindows(what) {
    const uri = what === 'accounts' ? 'ms-settings:otherusers' : what === 'updates' ? 'ms-settings:windowsupdate' : '';
    if (!win || !uri) return { ok: false, message: 'Le premier démarrage du PC est disponible sous Windows.' };
    await o.openExternal(uri);
    return { ok: true };
  }

  return { state, detect, install, stop, applySettings, undo, bloatList, bloatRemove, disks, format, windowsUpdates, upgradeAll, openWindows, wuOptions, wuInstall, restart, createAccount, explorer, resumeSave, resumeLoad, resumeClear, choicesKeep, choicesLast };
}

module.exports = { createPcSetup, WINGET_OK, cleanLocation };
