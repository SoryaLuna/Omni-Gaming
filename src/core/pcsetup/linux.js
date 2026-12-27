'use strict';
// « Premier démarrage » sous Linux (1.4.7) : ce qui agit sur GLF OS et les autres Linux, KDE ou GNOME. Omni ne passe jamais administrateur : les
// Flatpak et les paquets Nix s'installent pour le compte seulement, les réglages sont ceux du compte, et les disques sont seulement montrés (le
// gestionnaire de partitions du bureau fait le reste). Sur CachyOS (1.4.9), les paquets du système et ceux de l'AUR concernent tout le PC : c'est le
// système (pkexec) ou le terminal (paru) qui demande le mot de passe, jamais Omni. Mêmes méthodes que la version Windows (service.js) pour la page.
const nodeFs = require('fs');
const path = require('path').posix;
const C = require('./catalog-linux');
const { defaultExec, hideSecrets } = require('../exec');
const { cleanEnv } = require('../linuxapps');
const linuxopen = require('../linuxopen');

const LONG = 60 * 60 * 1000;
const FLATHUB = 'https://dl.flathub.org/repo/flathub.flatpakrepo';
const NIX = ['--extra-experimental-features', 'nix-command flakes'];
const MODES = ['auto', 'semi', 'manual'];
const FORMATS = ['flatpak', 'nix', 'arch'];   // « arch » : paquet de CachyOS ou de l'AUR
// Une valeur de réglage que l'on accepte de réécrire, et un nom de paquet du profil Nix.
const SAFE_VALUE = /^[\w .,:'+\[\]@-]{0,200}$/;
const NAME_OK = /^[A-Za-z0-9._+-]{1,120}$/;
const PKG_OK = /^[a-z0-9][a-z0-9@._+-]{0,100}$/;   // un paquet de CachyOS ou de l'AUR
// Les terminaux connus : [programme, avant la commande, pour attendre sa fermeture].
const TERMINALS = [['konsole', ['-e'], ['--nofork']], ['ptyxis', ['--'], ['--standalone']], ['gnome-terminal', ['--'], ['--wait']], ['kgx', ['--'], []],
  ['alacritty', ['-e'], []], ['kitty', [], []], ['foot', [], []], ['xfce4-terminal', ['-x'], []], ['xterm', ['-e'], []]];
// L'AUR se fait dans un terminal (décision du projet d'origine) : la recette défile, on répond, on tape son mot de passe dans le terminal.
// Le script est écrit dans un fichier (« systemd-run » remplacerait les « $ » d'une commande). $1 : le repère de fin ; $2 : paru ou yay.
const quoted = (t) => "'" + String(t).replace(/'/g, "'\\''") + "'";
const aurScript = (say) => [
  '#!/usr/bin/env bash',
  'mark=$1; helper=$2; shift 2',
  ': > "$mark.debut"',
  'trap \': > "$mark"\' EXIT',
  'trap \'exit 1\' HUP INT TERM',
  'printf \'%s\\n\' ' + [say('== Omni : installation depuis l\'AUR =='), '',
    say('1. La recette de chaque paquet s\'affiche : relis-la avec la molette de la souris.'),
    say('2. Réponds aux questions : la touche Entrée veut dire oui.'),
    say('3. Tape ton mot de passe quand il est demandé (rien ne s\'affiche, c\'est normal).'),
    say('Si le texte s\'arrête sur « (END) », appuie sur la touche q.')].map(quoted).join(' '),
  'for p in "$@"; do',
  '  printf \'\\n---- %s ----\\n\\n\' "$p"',
  '  PARU_PAGER=cat BAT_PAGER=cat PAGER=cat "$helper" -S --needed -- "$p"',
  'done',
  'printf \'\\n%s \' ' + quoted(say('Appuie sur Entrée pour fermer cette fenêtre.')),
  'read -r _',
  ''
].join('\n');

function desktopOf(env) {
  const x = String((env && (env.XDG_CURRENT_DESKTOP || env.DESKTOP_SESSION)) || '').toLowerCase();
  if (/kde|plasma/.test(x)) return 'kde';
  return /gnome/.test(x) ? 'gnome' : '';
}

// La distribution, lue dans « os-release » (demandé : s'adapter tout seul à GLF OS, CachyOS et Bazzite). Rien d'autre n'en est gardé.
function distroOf(text) {
  const all = String(text || '').split(/\r?\n/).filter(l => /^(ID|ID_LIKE|NAME|PRETTY_NAME|VARIANT_ID)=/.test(l)).join(' ').toLowerCase();
  if (/\bglf/.test(all)) return { id: 'glf', name: 'GLF OS' };
  if (/bazzite/.test(all)) return { id: 'bazzite', name: 'Bazzite' };
  if (/cachyos/.test(all)) return { id: 'cachyos', name: 'CachyOS' };
  if (/\bnixos\b/.test(all)) return { id: 'nixos', name: 'NixOS' };
  return { id: 'linux', name: 'Linux' };
}

// o : { userData, env, home, exec, exists, readFile, readdir, launch(fichier, arguments), openExternal, send, log, fs }.
function createLinuxSetup(o) {
  const fs = o.fs || nodeFs;
  const exec = o.exec || defaultExec;
  const env = o.env || process.env;
  const home = o.home || env.HOME || '';
  const exists = o.exists || (async (p) => { try { await nodeFs.promises.access(p); return true; } catch (e) { return false; } });
  const readText = o.readFile || ((p) => nodeFs.promises.readFile(p, 'utf8'));
  const listDir = o.readdir || ((d) => nodeFs.promises.readdir(d));
  const log = o.log || (() => {});
  const send = o.send || (() => {});
  const record = path.join(o.userData, 'pc-linux.json');
  const userDirs = home ? [path.join(home, '.nix-profile', 'bin'), path.join('/etc/profiles/per-user', path.basename(home), 'bin'), path.join(home, '.local', 'bin')] : [];
  const searchEnv = Object.assign({}, env, { PATH: String(env.PATH || '').split(':').concat(userDirs).join(':') });
  const bubble = !env.OMNI_FLATPAK && !!(env.APPIMAGE || env.APPDIR);
  const french = /^fr/i.test(String(env.LC_ALL || env.LC_MESSAGES || env.LANG || ''));
  const sleep = (ms) => new Promise(done => setTimeout(done, ms));
  const pollMs = o.pollMs || 700, openWait = o.openWait || 60000;
  const say = o.tr || ((x) => x);   // le texte du terminal, dans la langue choisie
  const desktop = desktopOf(env);
  let busy = '';
  let stopAsked = false;

  // Jamais de chemin personnel ni de nom d'utilisateur à l'écran ou dans le journal.
  function clean(text) {
    let t = String(text || '');
    const user = home ? path.basename(home) : '';
    if (home.length > 1) t = t.split(home).join('~');
    if (user.length > 2) t = t.split(user).join('…');
    return hideSecrets(t).slice(0, 300);
  }
  const emit = (kind, id, status, detail) => send({ kind, id, status, detail: clean(detail) });

  const bin = (name) => linuxopen.findBin(name, searchEnv, exists);
  // Une commande sur l'ordinateur. Depuis l'AppImage, elle part hors de la « bulle » (systemd-run) : elle voit le système comme un terminal.
  async function run(name, args, opts) {
    const x = opts || {};
    const file = await bin(name);
    if (!file) return { code: -1, stdout: '', stderr: '', error: 'ENOENT' };
    const timeout = x.timeout || 30000;
    const add = x.env || {};
    if (bubble) {
      const sd = await bin('systemd-run');
      if (sd) {
        const set = linuxopen.SHARED_ENV.filter(k => env[k]).map(k => '--setenv=' + k + '=' + env[k]).concat(Object.keys(add).map(k => '--setenv=' + k + '=' + add[k]));
        const r = await exec(sd, ['--user', '--pipe', '--wait', '--collect', '--quiet'].concat(set, ['--', file], args), { env: cleanEnv(env), timeout });
        if (!/Failed to (connect to|start transient)/i.test(String(r.stderr || ''))) return r;
      }
    }
    return exec(file, args, { env: Object.assign(cleanEnv(env), add), timeout });
  }

  // 1.4.8 (demandé) : sur Bazzite, les logiciels s'installent en Flatpak seulement, même si Nix y a été ajouté.
  // 1.4.9 (demandé) : sur CachyOS, en Flatpak ou en paquet (dépôts de CachyOS, sinon AUR).
  async function sources() {
    const id = (await distro()).id;
    const out = { flatpak: !!(await bin('flatpak')), nix: id !== 'bazzite' && id !== 'cachyos' && !!(await bin('nix')) };
    if (id === 'cachyos' && (await bin('pacman')) && (await bin('pkexec'))) out.arch = true;
    return out;
  }
  async function archInstalled() {
    const r = await run('pacman', ['-Qq'], { timeout: 60000 });
    return new Set(r.code === 0 ? String(r.stdout).split(/\r?\n/).map(s => s.trim()).filter(Boolean) : []);
  }
  // Une seule fenêtre de mot de passe, celle du système. 126 : fenêtre fermée ; 127 : autorisation refusée.
  const asRoot = (args) => run('pkexec', ['/usr/bin/pacman'].concat(args), { timeout: LONG });
  const noPassword = (r) => !!r && (r.code === 126 || r.code === 127);
  const NO_PASSWORD = 'Mot de passe non donné : rien n\'a été fait.';
  async function terminal() {
    for (const t of TERMINALS) if (await bin(t[0])) return t;
    return null;
  }
  async function flatpakApps() {
    const r = await run('flatpak', ['list', '--app', '--columns=application'], { timeout: 60000 });
    return new Set(r.code === 0 ? String(r.stdout).split(/\r?\n/).map(s => s.trim()).filter(Boolean) : []);
  }
  // Les paquets du profil Nix du compte : { name (pour le retirer), attr (dans nixpkgs) }.
  async function nixProfile() {
    const r = await run('nix', NIX.concat('profile', 'list', '--json'), { timeout: 60000 });
    const out = [];
    if (r.code !== 0) return out;
    try {
      const els = JSON.parse(r.stdout).elements;
      const list = Array.isArray(els) ? els.map((e, i) => [String(i), e]) : Object.entries(els || {});
      for (const [name, e] of list) {
        const m = /^(?:legacyPackages|packages)\.[^.]+\.(.+)$/.exec(String((e && e.attrPath) || ''));
        if (m) out.push({ name, attr: m[1] });
      }
    } catch (e) { log('Premier démarrage : liste des paquets Nix non lue.'); }
    return out;
  }
  async function present() {
    const src = await sources();
    const [fp, nix, arch] = await Promise.all([src.flatpak ? flatpakApps() : new Set(), src.nix ? nixProfile() : [], src.arch ? archInstalled() : new Set()]);
    return { src, fp, nix, arch };
  }

  // Ce qu'Omni a fait : les logiciels qu'il a installés et les valeurs d'avant de chaque réglage qu'il a changé.
  function readRecord() {
    try {
      const j = JSON.parse(fs.readFileSync(record, 'utf8'));
      return { settings: Object.assign({}, j.settings), installed: Object.assign({}, j.installed) };
    } catch (e) { return { settings: {}, installed: {} }; }
  }
  function writeRecord(r) {
    fs.mkdirSync(path.dirname(record), { recursive: true });
    fs.writeFileSync(record, JSON.stringify(r));
  }
  const undoCount = () => Object.keys(readRecord().settings).filter(id => C.setting(id)).length;

  async function distro() {
    for (const f of ['/etc/os-release', '/usr/lib/os-release']) {
      try { const text = await readText(f); if (text) return distroOf(text); } catch (e) { /* suivant */ }
    }
    return distroOf('');
  }

  async function single(name, fn) {
    if (busy) return { ok: false, busy: true, message: 'Une autre action est en cours : attends qu\'elle se termine.' };
    busy = name; stopAsked = false;
    try { return await fn(); } finally { busy = ''; }
  }

  async function state() {
    const src = await sources();
    return {
      ok: true, windows: false, linux: true, desktop, distro: await distro(), sources: src, busy,
      categories: C.CATEGORIES,
      software: C.SOFTWARE.map(x => ({ id: x.id, cat: x.cat, name: x.name, desc: x.desc, method: 'linux', flatpak: !!x.flatpak, nix: !!x.nix, arch: !!x.arch, aur: !!(x.arch && x.arch.aur), only: '', warn: x.warn })),
      profiles: C.PROFILES,
      groups: C.SETTING_GROUPS.filter(g => g.id === desktop),
      settings: C.SETTINGS.filter(x => x.desktop === desktop).map(x => ({ id: x.id, group: x.group, name: x.name, desc: x.desc, admin: false, danger: false, noUndo: false })),
      bloat: [],
      undoCount: undoCount()
    };
  }

  // Les programmes présents : chaque dossier est lu une seule fois (dans le Flatpak, chaque question à l'ordinateur prend un moment).
  async function programs() {
    const names = new Set();
    for (const d of linuxopen.binDirs(searchEnv)) {
      try { for (const n of await listDir(d)) names.add(String(n)); } catch (e) { /* dossier absent */ }
    }
    return names;
  }
  // Ce qui est déjà là (Flatpak, profil Nix, paquet de CachyOS ou programme du système) : on ne le réinstalle pas.
  async function detect() {
    const { src, fp, nix, arch } = await present();
    const attrs = new Set(nix.map(e => e.attr));
    const have = await programs();
    const where = {};
    for (const x of C.SOFTWARE) {
      if (x.flatpak && fp.has(x.flatpak)) where[x.id] = 'flatpak';
      else if (x.nix && attrs.has(x.nix)) where[x.id] = 'nix';
      else if (x.arch && [x.arch.name].concat(x.arch.alt).some(n => arch.has(n))) where[x.id] = 'arch';
      else if (x.bins.some(b => have.has(b))) where[x.id] = 'system';
    }
    return { ok: true, winget: true, gpu: {}, drives: [], installed: Object.keys(where), where, sources: src, bloat: null };
  }

  // ---------- Logiciels ----------

  function reason(r) {
    const err = String((r && r.stderr) || '');
    if (r && r.timedOut) return 'Trop long : abandonné.';
    if (/No space left/i.test(err)) return 'Il n\'y a plus assez de place sur le disque.';
    if (/unable to download|could ?n[o']t resolve|network is unreachable|failed to connect/i.test(err)) return 'Le téléchargement n\'a pas marché : vérifie ta connexion.';
    if (/already provides the following file|conflicting package|are in conflict|exists in filesystem/i.test(err)) return 'Un paquet déjà installé fournit le même fichier.';
    if (/unable to lock database/i.test(err)) return 'Un autre programme installe déjà quelque chose : attends qu\'il ait fini, puis réessaie.';
    if (/failed retrieving file|failed to retrieve|returned error: 404/i.test(err)) return 'Le téléchargement n\'a pas marché : mets d\'abord le système à jour (Cachy-Update), puis réessaie.';
    if (/target not found/i.test(err)) return 'Ce paquet n\'est plus dans les dépôts de CachyOS.';
    if (/breaks dependency|could not satisfy dependencies/i.test(err)) return 'D\'autres programmes en ont besoin.';
    const lines = err.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const line = lines.filter(s => /^error/i.test(s)).pop() || lines.pop() || '';
    return line ? line.slice(0, 200) : 'Code ' + (r ? r.code : '?') + '.';
  }
  function pick(x, wanted, src) {
    const can = (f) => !!x[f] && !!src[f];
    return can(wanted) ? wanted : FORMATS.find(can) || '';
  }
  async function installFlatpak(x, ctx) {
    if (!ctx.remote) {
      const r = await run('flatpak', ['remote-add', '--user', '--if-not-exists', 'flathub', FLATHUB], { timeout: 120000 });
      if (r.code !== 0) return { status: 'fail', detail: reason(r) };
      ctx.remote = true;
    }
    const r = await run('flatpak', ['install', '--user', '-y', '--noninteractive', 'flathub', x.flatpak], { timeout: LONG });
    log('Premier démarrage : flatpak, ' + x.flatpak + ', code ' + r.code + '.');
    return r.code === 0 ? { status: 'ok', detail: 'Installé en Flatpak.' } : { status: 'fail', detail: reason(r) };
  }
  // Un paquet « non libre » (Chrome, Discord, Steam…) demande de le dire à Nix, pour cette commande seulement.
  const nixDo = (args, unfree) => run('nix', NIX.concat(args, unfree ? ['--impure'] : []), { timeout: LONG, env: unfree ? { NIXPKGS_ALLOW_UNFREE: '1' } : {} });
  async function installNix(x) {
    let r = await nixDo(['profile', 'add', 'nixpkgs#' + x.nix], x.unfree);
    if (r.code !== 0 && /not a recogni[sz]ed command|unrecogni[sz]ed (command|argument)|unknown command/i.test(r.stderr)) r = await nixDo(['profile', 'install', 'nixpkgs#' + x.nix], x.unfree);
    log('Premier démarrage : nix, ' + x.nix + ', code ' + r.code + '.');
    return r.code === 0 ? { status: 'ok', detail: 'Installé en paquet Nix.' } : { status: 'fail', detail: reason(r) };
  }
  // ---------- CachyOS (1.4.9) ----------

  // Le terminal de l'AUR : on attend le repère de fin, écrit à la fermeture. false : aucun terminal ne s'est ouvert.
  async function aurTerminal(helper, names) {
    const t = await terminal();
    if (!t) return false;
    const script = path.join(o.userData, 'omni-aur.sh'), mark = path.join(o.userData, 'omni-aur-fini');
    fs.mkdirSync(o.userData, { recursive: true });
    fs.writeFileSync(script, aurScript(say));
    for (const f of [mark, mark + '.debut']) fs.rmSync(f, { force: true });
    let ended = null;
    run(t[0], t[2].concat(t[1], ['bash', script, mark, helper], names), { timeout: 3 * LONG }).then(r => { ended = r; }, () => { ended = { code: -1 }; });
    const t0 = Date.now();
    let opened = true;
    for (;;) {
      if (fs.existsSync(mark)) break;
      if (!fs.existsSync(mark + '.debut') && ((ended && ended.code !== 0) || Date.now() - t0 > openWait)) { opened = false; break; }
      if (stopAsked || Date.now() - t0 > 3 * LONG) break;
      await sleep(pollMs);
    }
    for (const f of [mark, mark + '.debut']) fs.rmSync(f, { force: true });
    return opened;
  }

  // Les paquets des dépôts d'abord, d'un seul coup (un seul mot de passe), avec paru s'il manque pour l'AUR ; puis l'AUR dans un terminal.
  async function installArch(plan, finish) {
    const before = await archInstalled();
    const items = [];
    for (const p of plan) {
      const a = p.x.arch;
      const names = [a.name].concat(french && a.fr ? [a.fr] : []).filter(n => PKG_OK.test(n) && !before.has(n));
      items.push(Object.assign({ names }, p));
    }
    const repo = items.filter(p => !p.x.arch.aur), aur = items.filter(p => p.x.arch.aur);
    for (const p of repo) emit('install', p.x.id, 'run', 'Ton mot de passe est demandé par le système.');
    for (const p of aur) emit('install', p.x.id, 'run', 'La fenêtre de terminal va s\'ouvrir.');
    // Ce qui n'est plus dans les dépôts est écarté avant : un seul nom inconnu ferait tout échouer.
    const gone = new Set();
    for (const p of repo) {
      for (const n of p.names.slice()) {
        if ((await run('pacman', ['-Si', n], { timeout: 60000 })).code === 0) continue;
        p.names.splice(p.names.indexOf(n), 1);
        if (n === p.x.arch.name) gone.add(p.x.id);
      }
    }
    let helper = (await bin('paru')) ? 'paru' : (await bin('yay')) ? 'yay' : '';
    const batch = [];
    for (const p of repo) if (!gone.has(p.x.id)) batch.push(...p.names);
    if (aur.length && !before.has('base-devel')) batch.push('base-devel');
    if (aur.length && !helper) batch.push('paru');
    let r = null;
    if (batch.length) {
      r = await asRoot(['-S', '--needed', '--noconfirm'].concat(Array.from(new Set(batch))));
      log('Premier démarrage : pacman, ' + Array.from(new Set(batch)).join(' ') + ', code ' + r.code + '.');
    }
    const now = await archInstalled();
    const failure = () => (noPassword(r) ? NO_PASSWORD : r && r.code !== 0 ? reason(r) : 'L\'installation n\'a pas abouti.');
    for (const p of repo) {
      if (gone.has(p.x.id)) finish(p, { status: 'fail', detail: 'Ce paquet n\'est plus dans les dépôts de CachyOS.' });
      else if (now.has(p.x.arch.name)) finish(p, { status: 'ok', detail: 'Installé en paquet CachyOS.' }, p.names.filter(n => now.has(n)));
      else finish(p, { status: 'fail', detail: failure() });
    }
    if (!aur.length) return;
    if (!helper && now.has('paru')) helper = 'paru';
    let why = noPassword(r) ? NO_PASSWORD : !helper ? failure() : '';
    if (!why && stopAsked) { for (const p of aur) finish(p, { status: 'wait', detail: 'En pause' }); return; }
    const todo = aur.flatMap(p => p.names);
    if (!why && todo.length) {
      for (const p of aur) emit('install', p.x.id, 'run', 'Suis la fenêtre de terminal, puis ferme-la.');
      if (!(await aurTerminal(helper, todo))) why = 'Aucun terminal n\'a pu s\'ouvrir : rien n\'a été installé depuis l\'AUR.';
      log('Premier démarrage : AUR, ' + todo.join(' ') + '.');
    }
    const after = why ? now : await archInstalled();
    for (const p of aur) {
      if (after.has(p.x.arch.name)) finish(p, { status: 'ok', detail: 'Installé depuis l\'AUR.' }, p.names.filter(n => after.has(n)));
      else if (!why && stopAsked) finish(p, { status: 'wait', detail: 'En pause' });
      else finish(p, { status: 'fail', detail: why || 'Pas installé : regarde ce que disait le terminal, puis réessaie.' });
    }
  }

  // Ce qui n'existait pas sous la forme demandée.
  const otherForm = (x, fmt, wanted) => (fmt === 'nix' ? 'Pas proposé en Flatpak : installé en paquet Nix.'
    : fmt === 'arch' ? (x.arch.aur ? 'Pas proposé en Flatpak : installé depuis l\'AUR.' : 'Pas proposé en Flatpak : installé en paquet CachyOS.')
      : wanted === 'arch' ? 'Pas proposé en paquet CachyOS : installé en Flatpak.' : 'Pas proposé en paquet Nix : installé en Flatpak.');

  // opts : { mode, prefer: 'flatpak' | 'nix' | 'arch', formats: { id: 'flatpak' | 'nix' | 'arch' } }.
  function install(ids, opts) {
    return single('install', async () => {
      const list = (Array.isArray(ids) ? ids : []).map(id => C.software(String(id))).filter(Boolean);
      if (!list.length) return { ok: true, done: 0, failed: 0 };
      const src = await sources();
      if (!src.flatpak && !src.nix && !src.arch) return { ok: false, message: 'Ni Flatpak ni Nix ne sont là : rien ne peut être installé.' };
      const p = opts && typeof opts === 'object' ? opts : {};
      const mode = MODES.includes(p.mode) ? p.mode : 'auto';
      const prefer = FORMATS.includes(p.prefer) ? p.prefer : 'flatpak';
      const formats = p.formats && typeof p.formats === 'object' ? p.formats : {};
      const ctx = {};
      let done = 0, failed = 0, left = 0;
      const plan = list.map(x => {
        const wanted = mode !== 'auto' && FORMATS.includes(formats[x.id]) ? formats[x.id] : prefer;
        return { x, wanted, fmt: pick(x, wanted, src) };
      });
      // names : les paquets de CachyOS qu'Omni vient d'installer pour ce logiciel (et qu'il pourra retirer).
      const finish = (it, r, names) => {
        if (r.status === 'ok') {
          done++;
          const rec = readRecord();
          const before = rec.installed[it.x.id] || {};
          const value = it.fmt === 'arch' ? Array.from(new Set([].concat(before.arch || [], names || []))) : true;
          if (value === true || value.length) { rec.installed[it.x.id] = Object.assign({}, before, { [it.fmt]: value }); writeRecord(rec); }
          if (it.fmt !== it.wanted) r.detail = otherForm(it.x, it.fmt, it.wanted);
        } else if (r.status === 'wait') left++;
        else if (r.status !== 'skip') failed++;
        emit('install', it.x.id, r.status, r.detail);
      };
      const arch = stopAsked ? [] : plan.filter(it => it.fmt === 'arch');
      if (arch.length) {
        try { await installArch(arch, finish); } catch (e) { for (const it of arch) finish(it, { status: 'fail', detail: e && e.message }); }
      }
      for (const it of plan.filter(q => !arch.includes(q))) {
        const { x, fmt } = it;
        if (stopAsked) { left++; emit('install', x.id, 'wait', 'En pause'); continue; }
        emit('install', x.id, 'run', '');
        let r;
        try {
          if (!fmt && x.page && !x.flatpak && o.openExternal) {   // 1.4.8 : pas de Flatpak et pas de Nix ici : sa page officielle
            await o.openExternal(x.page);
            r = { status: 'skip', detail: 'Pas en Flatpak : sa page officielle est ouverte.' };
          } else if (!fmt) r = { status: 'fail', detail: 'Ce logiciel n\'est pas proposé sous cette forme sur ce PC.' };
          else r = fmt === 'flatpak' ? await installFlatpak(x, ctx) : await installNix(x);
        } catch (e) { r = { status: 'fail', detail: e && e.message }; }
        finish(it, r);
      }
      // KDE relit le menu des applications tout de suite.
      if (done && desktop === 'kde') await run('kbuildsycoca6', [], { timeout: 60000 });
      return { ok: true, done, failed, left };
    });
  }
  function stop() { stopAsked = true; return { ok: true }; }

  // ---------- Réglages du bureau ----------

  const kdeParts = (k) => (k.type === 'colors' ? ['kdeglobals', 'General', 'ColorScheme'] : [k.file, k.group, k.key]);
  async function readKey(k) {
    if (k.type === 'gs') {
      const r = await run('gsettings', ['get', k.schema, k.key]);
      return r.code === 0 ? { ok: true, value: String(r.stdout).trim() } : { ok: false };
    }
    const [file, group, key] = kdeParts(k);
    const r = await run('kreadconfig6', ['--file', file, '--group', group, '--key', key]);
    return r.code === 0 ? { ok: true, value: String(r.stdout).trim() || null } : { ok: false };
  }
  async function writeKey(k, value) {
    if (value !== null && !SAFE_VALUE.test(value)) return false;
    if (k.type === 'gs') return value !== null && (await run('gsettings', ['set', k.schema, k.key, value])).code === 0;
    if (k.type === 'colors') return (await run('plasma-apply-colorscheme', [value || 'BreezeLight'])).code === 0;
    const args = ['--file', k.file, '--group', k.group, '--key', k.key].concat(value === null ? ['--delete'] : [value]);
    return (await run('kwriteconfig6', args)).code === 0;
  }
  // Certains programmes réécrivent leurs réglages en se fermant : ils doivent être fermés avant.
  const stillOpen = async (x) => !!x.closes && (await run('pgrep', ['-x', x.closes])).code === 0;
  async function applyOne(x) {
    if (await stillOpen(x)) return { status: 'fail', detail: 'Ferme Dolphin d\'abord, puis recommence.' };
    const before = [];
    for (const k of x.keys) {
      const v = await readKey(k);
      if (!v.ok) return { status: 'fail', detail: 'Ce réglage n\'a pas pu être lu : rien n\'a été changé.' };
      before.push(v.value);
    }
    if (x.keys.every((k, i) => before[i] === k.value)) return { status: 'ok', detail: 'C\'était déjà le cas.' };
    if (before.some(v => v !== null && !SAFE_VALUE.test(v))) return { status: 'fail', detail: 'La valeur actuelle est inhabituelle : Omni n\'y touche pas.' };
    for (let i = 0; i < x.keys.length; i++) {
      if (await writeKey(x.keys[i], x.keys[i].value)) continue;
      for (let j = 0; j < i; j++) await writeKey(x.keys[j], before[j]);
      return { status: 'fail', detail: 'Le bureau a refusé le changement.' };
    }
    const rec = readRecord();
    if (!rec.settings[x.id]) rec.settings[x.id] = before;   // l'état d'avant le tout premier changement
    writeRecord(rec);
    for (const k of x.keys) {
      const v = await readKey(k);
      if (!v.ok || v.value !== k.value) return { status: 'fail', detail: 'Écrit, mais le bureau ne l\'a pas gardé : essaie après avoir rouvert ta session.' };
    }
    return { status: 'ok', detail: '' };
  }
  function applySettings(ids) {
    return single('settings', async () => {
      const list = (Array.isArray(ids) ? ids : []).map(id => C.setting(String(id))).filter(x => x && x.desktop === desktop);
      let done = 0, failed = 0;
      for (const x of list) {
        emit('setting', x.id, 'run', '');
        let r;
        try { r = await applyOne(x); } catch (e) { r = { status: 'fail', detail: e && e.message }; }
        if (r.status === 'ok') done++; else failed++;
        emit('setting', x.id, r.status, r.detail);
      }
      log('Premier démarrage : ' + done + ' réglage(s) appliqué(s), ' + failed + ' échec(s).');
      return { ok: true, done, failed, refused: false, restored: null, undoCount: undoCount() };
    });
  }
  function undo() {
    return single('undo', async () => {
      const rec = readRecord();
      let done = 0, failed = 0;
      for (const id of Object.keys(rec.settings)) {
        const x = C.setting(id);
        if (!x) continue;
        const before = rec.settings[id];
        let ok = x.desktop === desktop && Array.isArray(before) && before.length === x.keys.length && !(await stillOpen(x));
        if (ok) for (let i = 0; i < x.keys.length; i++) if (!(await writeKey(x.keys[i], before[i]))) ok = false;
        if (ok) { delete rec.settings[id]; done++; } else failed++;
      }
      writeRecord(rec);
      return { ok: true, done, failed, undoCount: undoCount() };
    });
  }

  // ---------- Logiciels installés par Omni ----------

  const here = (x, fp, nix, arch, rec) => ({
    flatpak: !!x.flatpak && fp.has(x.flatpak), nix: !!x.nix && nix.find(e => e.attr === x.nix),
    arch: [].concat((rec && Array.isArray(rec.arch) && rec.arch) || []).filter(n => typeof n === 'string' && PKG_OK.test(n) && arch.has(n))
  });
  async function bloatList() {
    const { fp, nix, arch } = await present();
    const items = [];
    const record = readRecord().installed;
    for (const id of Object.keys(record)) {
      const x = C.software(id);
      if (!x) continue;
      const h = here(x, fp, nix, arch, record[id]);
      const pkg = h.arch.length > 0, aur = !!(x.arch && x.arch.aur);
      if (!h.flatpak && !h.nix && !pkg) continue;
      const desc = h.flatpak && h.nix ? 'Flatpak et paquet Nix' : h.flatpak && pkg ? (aur ? 'Flatpak et AUR' : 'Flatpak et paquet CachyOS')
        : h.flatpak ? 'Flatpak' : h.nix ? 'Paquet Nix' : aur ? 'AUR' : 'Paquet CachyOS';
      items.push({ id, name: x.name, desc, flag: '' });
    }
    return { ok: true, present: items.map(x => x.id), items };
  }
  // Seulement ce qu'Omni a installé. Les réglages et les fichiers de chaque application sont gardés.
  function bloatRemove(ids) {
    return single('bloat', async () => {
      const rec = readRecord();
      const list = (Array.isArray(ids) ? ids : []).map(String).filter(id => rec.installed[id] && C.software(id));
      let done = 0, failed = 0;
      // CachyOS : tous les paquets d'un coup (un seul mot de passe) ; si l'un d'eux ne peut pas partir, un logiciel à la fois.
      const start = await present();
      const packages = (id) => here(C.software(id), start.fp, start.nix, start.arch, rec.installed[id]).arch;
      const all = Array.from(new Set(list.flatMap(packages)));
      const together = list.filter(id => packages(id).length).length;
      let batch = null;
      if (all.length) {
        for (const id of list) if (packages(id).length) emit('bloat', id, 'run', '');
        batch = await asRoot(['-Rns', '--noconfirm'].concat(all));
      }
      for (const id of list) {
        const x = C.software(id);
        emit('bloat', id, 'run', '');
        let why = '';
        const names = packages(id);
        if (names.length && batch.code !== 0) {
          if (noPassword(batch)) why = NO_PASSWORD;
          else if (together < 2) why = reason(batch);
          else {
            const r = await asRoot(['-Rns', '--noconfirm'].concat(names));
            if (r.code !== 0) why = noPassword(r) ? NO_PASSWORD : reason(r);
          }
        }
        const { fp, nix, arch } = await present();
        const h = here(x, fp, nix, arch, rec.installed[id]);
        if (h.flatpak && rec.installed[id].flatpak) {
          const r = await run('flatpak', ['uninstall', '--user', '-y', '--noninteractive', x.flatpak], { timeout: LONG });
          if (r.code !== 0) why = reason(r);
        }
        if (h.nix && rec.installed[id].nix) {
          const r = NAME_OK.test(h.nix.name) ? await nixDo(['profile', 'remove', h.nix.name], false) : null;
          if (!r || r.code !== 0) why = r ? reason(r) : 'Retire-le avec « nix profile remove ».';
        }
        if (why) { failed++; emit('bloat', id, 'fail', why); continue; }
        delete rec.installed[id];
        writeRecord(rec);
        done++;
        emit('bloat', id, 'ok', '');
      }
      log('Premier démarrage : ' + done + ' logiciel(s) retiré(s).');
      return { ok: true, done, failed };
    });
  }

  // ---------- Disques (seulement montrés) ----------

  async function disks() {
    const r = await run('lsblk', ['-J', '-b', '-o', 'NAME,TYPE,SIZE,FSTYPE,LABEL,MOUNTPOINTS,MODEL,TRAN'], { timeout: 30000 });
    let data = null;
    try { data = r.code === 0 ? JSON.parse(r.stdout) : null; } catch (e) { data = null; }
    if (!data) return { ok: false, message: 'La liste des disques n\'a pas pu être lue.' };
    const mounts = (n) => [].concat(n.mountpoints || n.mountpoint || []).filter(Boolean);
    const allMounts = (n) => [].concat(n.children || []).reduce((a, c) => a.concat(allMounts(c)), mounts(n));
    const part = (n) => ({ letter: '', mount: clean(mounts(n)[0] || ''), size: Number(n.size) || 0, label: clean(n.label || ''), fs: String(n.fstype || '') });
    const list = [].concat(data.blockdevices || []).filter(d => d && d.type === 'disk' && !/^(zram|loop|ram|sr|fd)/.test(String(d.name))).map((d, i) => {
      const parts = [];
      const walk = (n) => { for (const c of [].concat(n.children || [])) { if (c.children && c.children.length) walk(c); else parts.push(part(c)); } };
      walk(d);
      if (!parts.length && d.fstype) parts.push(part(d));
      const system = allMounts(d).some(m => m === '/' || m === '/nix' || m === '/nix/store' || /^\/boot(\/|$)/.test(m));
      return { number: i, name: clean(d.model || d.name), size: Number(d.size) || 0, bus: String(d.tran || '').toUpperCase(), locked: system ? 'Disque du système' : '', parts };
    });
    return { ok: true, disks: list };
  }
  function format() {
    return Promise.resolve({ ok: false, message: 'Sous Linux, Omni ne formate pas les disques : utilise le gestionnaire de partitions.' });
  }

  // ---------- Mises à jour et fenêtres du système ----------

  const updater = async () => ((await bin('cachy-update')) ? 'cachy-update' : (await bin('arch-update')) ? 'arch-update' : '');
  async function windowsUpdates() {
    const id = (await distro()).id;
    const out = { ok: true, linux: true, distro: id };
    if (id === 'cachyos' && (await updater()) && (await terminal())) out.tool = true;   // le bouton « Ouvrir Cachy-Update »
    return out;
  }
  function upgradeAll() {
    return single('upgrade', async () => {
      const src = await sources();
      let flatpakBad = false, nixBad = false;
      if (src.flatpak) flatpakBad = (await run('flatpak', ['update', '--user', '-y', '--noninteractive'], { timeout: LONG })).code !== 0;
      if (src.nix && (await nixProfile()).length) nixBad = (await nixDo(['profile', 'upgrade', '--all'], true)).code !== 0;
      log('Premier démarrage : mise à jour des logiciels' + (flatpakBad || nixBad ? ' avec des échecs.' : '.'));
      if (flatpakBad && nixBad) return { ok: false, message: 'Les mises à jour ont échoué : vérifie ta connexion.' };
      if (flatpakBad) return { ok: false, message: 'Certaines mises à jour Flatpak ont échoué.' };
      if (nixBad) return { ok: false, message: 'Certains paquets Nix n\'ont pas pu être mis à jour.' };
      if (src.arch) return { ok: true, message: 'Les Flatpak sont à jour. Le reste se met à jour avec Cachy-Update.' };
      return { ok: true, message: 'Les logiciels sont à jour.' };
    });
  }
  // « accounts », « disks », « system-update » ou « page:<id> » (la page du logiciel sur Flathub ou NixOS).
  async function openWindows(what) {
    const w = String(what || '');
    if (w === 'system-update') {
      const tool = (await distro()).id === 'cachyos' ? await updater() : '';
      const t = tool ? await terminal() : null;
      if (!t) return { ok: false, message: 'Cachy-Update n\'a pas été trouvé : ouvre-le depuis le menu.' };
      await o.launch(await bin(t[0]), t[1].concat(['bash', '-c', tool + '; printf "\\n%s " ' + quoted(say('Appuie sur Entrée pour fermer cette fenêtre.')) + '; read -r _']));
      return { ok: true };
    }
    if (w.startsWith('page:')) {
      const x = C.software(w.slice(5));
      if (!x) return { ok: false, message: 'Logiciel inconnu.' };
      const nixHere = (await sources()).nix;
      await o.openExternal(x.flatpak ? 'https://flathub.org/apps/' + x.flatpak : x.page && !nixHere ? x.page : 'https://search.nixos.org/packages?query=' + encodeURIComponent(x.nix));
      return { ok: true };
    }
    const gnomeUsers = ['gnome-control-center', ['system', 'users']];
    const tries = w === 'accounts' ? (desktop === 'gnome' ? [gnomeUsers] : [['systemsettings', ['kcm_users']], gnomeUsers])
      : w === 'disks' ? (desktop === 'gnome' ? [['gnome-disks', []], ['gparted', []]] : [['partitionmanager', []], ['gnome-disks', []], ['gparted', []]])
        : [];
    for (const [name, args] of tries) {
      const file = await bin(name);
      if (file) { await o.launch(file, args); return { ok: true }; }
    }
    return { ok: false, message: w === 'disks' ? 'Aucun gestionnaire de partitions n\'a été trouvé sur ce PC.' : 'Les réglages du système n\'ont pas été trouvés : ouvre-les depuis le menu.' };
  }

  return { state, detect, install, stop, applySettings, undo, bloatList, bloatRemove, disks, format, windowsUpdates, upgradeAll, openWindows };
}

module.exports = { createLinuxSetup, desktopOf, distroOf };
