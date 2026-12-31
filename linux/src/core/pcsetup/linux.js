'use strict';
// « Premier démarrage » sous Linux (1.4.7) : ce qui agit sur GLF OS et les autres Linux, KDE ou GNOME. Omni ne passe jamais administrateur : les
// Flatpak et les paquets Nix s'installent pour le compte seulement, les réglages sont ceux du compte, et les disques sont seulement montrés (le
// gestionnaire de partitions du bureau fait le reste). Sur CachyOS (1.4.9), les paquets du système et ceux de l'AUR concernent tout le PC : c'est le
// système (pkexec) ou le terminal (paru) qui demande le mot de passe, jamais Omni. Mêmes méthodes que la version Windows (service.js) pour la page.
const nodeFs = require('fs');
const path = require('path').posix;
const C = require('./catalog-linux');
const { defaultExec, hideSecrets } = require('../exec');
const { createAsRoot } = require('../asroot');
const { cleanEnv } = require('../linuxapps');
const linuxopen = require('../linuxopen');
const { createStore } = require('./store');
const PB = require('./problemes-linux');
const DK = require('./disks-linux');
const ST = require('./startup-linux');
const AC = require('./account-linux');

const LONG = 60 * 60 * 1000;
const FLATHUB = 'https://dl.flathub.org/repo/flathub.flatpakrepo';
const NIX = ['--extra-experimental-features', 'nix-command flakes'];
const MODES = ['auto', 'semi', 'manual'];
const FORMATS = ['flatpak', 'nix', 'arch'];   // « arch » : paquet de CachyOS ou de l'AUR
// Une valeur de réglage que l'on accepte de réécrire, et un nom de paquet du profil Nix.
const SAFE_VALUE = /^[\w .,:'+\[\]@-]{0,200}$/;
const NAME_OK = /^[A-Za-z0-9._+-]{1,120}$/;
const APP_ID = /^[A-Za-z0-9._-]{1,200}$/;   // identifiant d'une application ou d'un composant Flatpak
const SELF = /^io\.github\.SoryaLuna\./i;       // Omni lui-même n'est jamais proposé au retrait
const KEEP = ['io.github.kolunmi.Bazaar', 'org.gnome.Software', 'com.github.tchx84.Flatseal'];   // utiles : signalées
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

  // 2.1.1 : « pkexec » est pris comme pour le pare-feu (core/asroot.js). Sur NixOS et GLF-OS, la copie de « sw/bin » ne sait pas ouvrir la fenêtre.
  const root = createAsRoot({ env: searchEnv, exists, dirs: linuxopen.binDirs(searchEnv) });
  const bin = (name) => (name === 'pkexec' ? root.bin(name) : linuxopen.findBin(name, searchEnv, exists));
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
        const r = await exec(sd, ['--user', '--pipe', '--wait', '--collect', '--quiet'].concat(set, ['--', file], args), { env: cleanEnv(env), timeout, input: x.input });
        if (!/Failed to (connect to|start transient)/i.test(String(r.stderr || ''))) return r;
      }
    }
    return exec(file, args, { env: Object.assign(cleanEnv(env), add), timeout, input: x.input });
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
  const undoCount = () => Object.keys(readRecord().settings).filter(id => C.setting(id) || ST.IDS.includes(id)).length;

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

  // La valeur d'un réglage aujourd'hui : « current » (ce qu'on affiche), « choice » (le choix qui lui correspond, s'il y en a un).
  const eff = (k, v) => (v === null || v === undefined ? (k.def === undefined ? null : k.def) : v);
  const matches = (x, values, choice) => x.keys.every((k, i) => choice.values[i] === undefined || eff(k, values[i]) === eff(k, choice.values[i]));
  async function readAll(x) {
    const values = [];
    for (const k of x.keys) {
      const v = await readKey(k);
      if (!v.ok) return null;
      values.push(v.value);
    }
    return values;
  }
  // Les extensions de GNOME : celles qui sont là et celles qui sont activées (null : GNOME ne répond pas).
  async function extensions() {
    const all = await run('gnome-extensions', ['list']);
    const on = all.code === 0 ? await run('gnome-extensions', ['list', '--enabled']) : all;
    if (all.code !== 0 || on.code !== 0) return null;
    const lines = (r) => new Set(String(r.stdout).split(/\r?\n/).map(t => t.trim()).filter(Boolean));
    return { all: lines(all), on: lines(on) };
  }
  const extState = (lu, x) => (!lu.all.has(x.uuid) ? 'absent' : lu.on.has(x.uuid) ? 'on' : 'off');
  const EXT_LABEL = { absent: 'Pas installée', on: 'Activée', off: 'Désactivée' };
  // Les navigateurs installés (parmi ceux qu'Omni propose), trouvés par leur fichier de lancement ; et celui par défaut.
  const appDirs = () => ['/usr/share/applications', '/var/lib/flatpak/exports/share/applications', '/run/current-system/sw/share/applications']
    .concat(home ? [path.join(home, '.local/share/flatpak/exports/share/applications'), path.join(home, '.local/share/applications'), path.join(home, '.nix-profile/share/applications'),
      path.join('/etc/profiles/per-user', path.basename(home), 'share/applications')] : []);
  async function browsers() {
    const found = [];
    for (const [file, name] of C.BROWSERS) {
      for (const d of appDirs()) if (await exists(path.join(d, file))) { found.push([file, name]); break; }
    }
    return found;
  }
  async function defaultBrowser() {
    const r = await run('xdg-settings', ['get', 'default-web-browser']);
    return r.code === 0 ? String(r.stdout).trim() : '';
  }
  async function settingsState() {
    const rec = readRecord();
    const out = [];
    let ext, extRead = false;
    for (const x of C.SETTINGS) {
      if (x.desktop !== desktop) continue;
      const item = { id: x.id, group: x.group, kind: x.kind, name: x.name, desc: x.desc, note: x.note, admin: false, danger: false, noUndo: false,
        choices: x.choices.map(q => ({ code: q.code, label: q.label })), choice: x.choices.length ? x.choices[0].code : '', current: '', changed: !!rec.settings[x.id] };
      if (x.kind === 'guide') { item.steps = x.steps; item.open = x.open; }
      else if (x.kind === 'extension') {
        if (!extRead) { extRead = true; ext = await extensions(); }
        if (!ext) continue;   // pas de GNOME Shell qui répond : rien à proposer
        item.current = EXT_LABEL[extState(ext, x)];
      } else if (x.kind === 'browser') {
        const list = await browsers();
        if (!list.length) continue;
        const now = await defaultBrowser();
        item.choices = list.map(([code, label]) => ({ code, label }));
        item.choice = list.some(q => q[0] === now) ? now : list[0][0];
        const known = C.BROWSERS.find(q => q[0] === now);
        item.current = known ? known[1] : now ? now.replace(/\.desktop$/, '') : '';
      } else {
        const values = await readAll(x);
        const found = values && x.choices.find(q => matches(x, values, q));
        item.current = found ? found.label : values ? 'Autre valeur' : '';
        if (x.id === 'gnomeworkspaces' && found) item.choice = found.code;
      }
      out.push(item);
    }
    return out.concat(await startupItems());
  }
  // 2.1.1 : la connexion automatique et le menu de démarrage (mot de passe administrateur, demandé par le système).
  async function startupContext() {
    const system = (await distro()).id;
    const root = o.root || '';   // essais : un faux système
    const r = await run('sh', ['-c', DK.fill(DK.scriptText('startup-read.sh'), { ROOT: DK.sq(root) })]);
    let omni = '';
    if (ST.NIXOS(system)) { try { omni = String(await readText(path.join(o.etc || '/etc/nixos', 'omni.nix')) || ''); } catch (e) { omni = ''; } }
    return { distro: system, desktop, root, etc: o.etc, saves: o.saves, read: ST.analyzeRead(r.code === 0 ? r.stdout : ''), omni, record: readRecord().settings };
  }
  async function startupItems() {
    if (!desktop) return [];
    return ST.items(await startupContext());
  }
  // choice : un choix de la page, ou « restore » (avec la valeur d'avant gardée dans le carnet).
  async function applyStartup(id, choice, old) {
    const ctx = await startupContext();
    const item = ST.items(ctx).find(q => q.id === id);
    if (!item) return { status: 'fail', detail: 'Pas encore pris en charge sur cette distribution.' };
    const restore = choice === 'restore';
    if (!restore && item.unavailable) return { status: 'fail', detail: item.unavailable };
    const wanted = restore ? choice : (item.choices.some(q => q.code === choice) ? choice : item.choice);
    if (!restore && item.now && wanted === item.now) return { status: 'ok', detail: 'C\'était déjà le cas.' };
    const plan = ST.plan(id, wanted, ctx, old);
    if (plan.same) return { status: 'ok', detail: 'C\'était déjà le cas.' };
    if (plan.error) return { status: 'fail', detail: plan.error };
    if (!(await bin('pkexec'))) return { status: 'fail', detail: 'Ce système ne sait pas demander le mot de passe administrateur (pkexec absent).' };
    const r = await run('pkexec', ['/bin/sh', '-c', plan.script], { timeout: LONG });
    const said = /OMNI:(OK|\d+)\s*$/.exec(String(r.stdout || ''));
    const code = plan.nixos ? (said ? said[1] : '') : (r.code === 0 ? 'OK' : String(r.code));
    if (code !== 'OK') {
      if (!said && noPassword(r)) return { status: 'fail', detail: NO_PASSWORD };
      log('Premier démarrage : démarrage, échec ' + (code || 'code ' + r.code) + '.');
      return { status: 'fail', detail: plan.codes[code] || 'L\'opération n\'a pas abouti.' };
    }
    if (!restore) { const before = plan.keep(String(r.stdout || '')); if (before) remember(id, before); }
    if (plan.nixos) return { status: 'ok', detail: 'Ce sera actif au prochain démarrage.' };
    if (ST.check(id, wanted, (await startupContext()).read, old) === false) {
      return { status: 'fail', detail: 'Écrit, mais la relecture ne donne pas le résultat prévu. Une copie du fichier d\'avant est restée à côté de lui.' };
    }
    return { status: 'ok', detail: plan.extra || '' };
  }

  async function state() {
    const src = await sources();
    // Seulement ce qui peut s'installer ici : une forme disponible sur ce PC, ou une page officielle.
    const here = (x) => !!((x.flatpak && src.flatpak) || (x.nix && src.nix) || (x.arch && src.arch) || x.page);
    const settings = await settingsState();
    return {
      ok: true, windows: false, linux: true, desktop, distro: await distro(), sources: src, busy,
      categories: C.CATEGORIES,
      software: C.SOFTWARE.filter(here).map(x => ({ id: x.id, cat: x.cat, name: x.name, desc: x.desc, method: 'linux', flatpak: !!x.flatpak, nix: !!x.nix, arch: !!x.arch, aur: !!(x.arch && x.arch.aur), only: '', warn: x.warn })),
      profiles: C.PROFILES,
      groups: C.SETTING_GROUPS.filter(g => settings.some(x => x.group === g.id)),
      settings,
      bloat: [],
      problems: PB.forDistro((await distro()).id),
      undoCount: undoCount()
    };
  }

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
          if (!fmt && x.page && !x.flatpak && o.openExternal) {   // 1.4.8 : pas de Flatpak et pas de Nix ici : sa page officielle (2.1.1 : ou AppImage)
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
    const args = ['--file', k.file, '--group', k.group, '--key', k.key].concat(value === null ? ['--delete'] : [value], k.notify ? ['--notify'] : []);
    return (await run('kwriteconfig6', args)).code === 0;
  }
  // Certains programmes réécrivent leurs réglages en se fermant : ils doivent être fermés avant.
  const stillOpen = async (x) => !!x.closes && (await run('pgrep', ['-x', x.closes])).code === 0;
  // Garde l'état d'avant le tout premier changement.
  function remember(id, before) {
    const rec = readRecord();
    if (!rec.settings[id]) rec.settings[id] = before;
    writeRecord(rec);
  }
  async function applyKeys(x, choice) {
    if (await stillOpen(x)) return { status: 'fail', detail: 'Ferme Dolphin d\'abord, puis recommence.' };
    const before = await readAll(x);
    if (!before) return { status: 'fail', detail: 'Ce réglage n\'a pas pu être lu : rien n\'a été changé.' };
    if (matches(x, before, choice)) return { status: 'ok', detail: 'C\'était déjà le cas.' };
    if (before.some(v => v !== null && !SAFE_VALUE.test(v))) return { status: 'fail', detail: 'La valeur actuelle est inhabituelle : Omni n\'y touche pas.' };
    for (let i = 0; i < x.keys.length; i++) {
      if (choice.values[i] === undefined || await writeKey(x.keys[i], choice.values[i])) continue;
      for (let j = 0; j < i; j++) if (choice.values[j] !== undefined) await writeKey(x.keys[j], before[j]);
      return { status: 'fail', detail: 'Le bureau a refusé le changement.' };
    }
    remember(x.id, before);
    const after = await readAll(x);
    if (!after || !matches(x, after, choice)) return { status: 'fail', detail: 'Écrit, mais le bureau ne l\'a pas gardé : essaie après avoir rouvert ta session.' };
    return { status: 'ok', detail: '' };
  }
  async function applyBrowser(x, code) {
    const list = await browsers();
    const pick = list.find(q => q[0] === code) || (code ? null : list[0]);
    if (!pick) return { status: 'fail', detail: 'Ce navigateur n\'est pas installé : rien n\'a été changé.' };
    const before = await defaultBrowser();
    if (before === pick[0]) return { status: 'ok', detail: 'C\'était déjà le cas.' };
    const r = await run('xdg-settings', ['set', 'default-web-browser', pick[0]]);
    if (r.code !== 0 || (await defaultBrowser()) !== pick[0]) return { status: 'fail', detail: 'Le bureau a refusé le changement.' };
    remember(x.id, [NAME_OK.test(before) ? before : '']);
    return { status: 'ok', detail: '' };
  }
  async function applyExtension(x, code) {
    const lu = await extensions();
    if (!lu) return { status: 'fail', detail: 'GNOME ne répond pas : ouvre Omni depuis ta session GNOME.' };
    const before = extState(lu, x);
    if (before === code) return { status: 'ok', detail: 'C\'était déjà le cas.' };
    if (code === 'off' && before === 'absent') return { status: 'ok', detail: 'Elle n\'est pas installée : rien à désactiver.' };
    // CachyOS : les composants sans lesquels l'extension ne démarre pas (un seul mot de passe, demandé par le système).
    if (code === 'on' && x.arch.length && (await sources()).arch) {
      const have = await archInstalled();
      const missing = x.arch.filter(n => PKG_OK.test(n) && !have.has(n));
      if (missing.length) {
        const r = await asRoot(['-S', '--needed', '--noconfirm'].concat(missing));
        if (r.code !== 0) return { status: 'fail', detail: noPassword(r) ? NO_PASSWORD : reason(r) };
      }
    }
    if (before === 'absent') {
      // GNOME télécharge et installe lui-même, après sa propre question à l'écran.
      const r = await run('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell.Extensions', '--object-path', '/org/gnome/Shell/Extensions',
        '--method', 'org.gnome.Shell.Extensions.InstallRemoteExtension', x.uuid], { timeout: LONG });
      if (r.code !== 0 || !/successful/.test(String(r.stdout))) {
        return { status: 'fail', detail: /cancelled/.test(String(r.stdout)) ? 'Installation refusée : rien n\'a été installé.' : 'GNOME n\'a pas pu l\'installer (vérifie ta connexion et ta version de GNOME).' };
      }
    }
    const done = await run('gnome-extensions', [code === 'on' ? 'enable' : 'disable', x.uuid]);
    remember(x.id, [before]);
    const after = await extensions();
    if (done.code !== 0 || !after || extState(after, x) !== code) return { status: 'ok', detail: 'Déconnecte-toi puis reconnecte-toi pour que GNOME la prenne en compte.' };
    return { status: 'ok', detail: '' };
  }
  function applyOne(x, code) {
    if (x.kind === 'browser') return applyBrowser(x, code);
    const choice = x.choices.find(q => q.code === code) || x.choices[0];
    return x.kind === 'extension' ? applyExtension(x, choice.code) : applyKeys(x, choice);
  }
  // opts.values : le choix fait pour chaque réglage ({ id: code }) ; sans choix, le premier.
  function applySettings(ids, opts) {
    return single('settings', async () => {
      const values = (opts && opts.values && typeof opts.values === 'object') ? opts.values : {};
      const list = (Array.isArray(ids) ? ids : []).map(id => C.setting(String(id))).filter(x => x && x.desktop === desktop && x.kind !== 'guide');
      const startup = (Array.isArray(ids) ? ids : []).filter(id => desktop && ST.IDS.includes(id));
      let done = 0, failed = 0;
      for (const x of list) {
        emit('setting', x.id, 'run', '');
        let r;
        try { r = await applyOne(x, typeof values[x.id] === 'string' ? values[x.id] : ''); } catch (e) { r = { status: 'fail', detail: e && e.message }; }
        if (r.status === 'ok') done++; else failed++;
        emit('setting', x.id, r.status, r.detail);
      }
      for (const id of startup) {
        emit('setting', id, 'run', '');
        let r;
        try { r = await applyStartup(id, typeof values[id] === 'string' ? values[id] : '', null); } catch (e) { r = { status: 'fail', detail: e && e.message }; }
        if (r.status === 'ok') done++; else failed++;
        emit('setting', id, r.status, r.detail);
      }
      log('Premier démarrage : ' + done + ' réglage(s) appliqué(s), ' + failed + ' échec(s).');
      return { ok: true, done, failed, refused: false, restored: null, undoCount: undoCount() };
    });
  }
  async function undoOne(x, before) {
    if (x.desktop !== desktop || !Array.isArray(before)) return false;
    if (x.kind === 'browser') {
      const old = String(before[0] || '');
      return !!old && NAME_OK.test(old) && (await run('xdg-settings', ['set', 'default-web-browser', old])).code === 0;
    }
    if (x.kind === 'extension') {
      if (before[0] === 'absent') {   // Omni l'avait installée : il la retire
        await run('gnome-extensions', ['disable', x.uuid]);
        return (await run('gnome-extensions', ['uninstall', x.uuid])).code === 0;
      }
      return (await run('gnome-extensions', [before[0] === 'on' ? 'enable' : 'disable', x.uuid])).code === 0;
    }
    if (before.length !== x.keys.length || (await stillOpen(x))) return false;
    let ok = true;
    for (let i = 0; i < x.keys.length; i++) if (!(await writeKey(x.keys[i], before[i]))) ok = false;
    return ok;
  }
  // « id » : un seul réglage ; sans rien : tous ceux qu'Omni a changés.
  function undo(id) {
    return single('undo', async () => {
      const rec = readRecord();
      let done = 0, failed = 0;
      const keys = Object.keys(rec.settings);
      // GLF OS et NixOS : des lignes d'Omni peuvent rester sans trace dans le carnet (Omni réinstallé) : « Remettre comme avant » les retire.
      if (ST.IDS.includes(id) && !keys.includes(id) && ST.NIXOS((await distro()).id)) keys.push(id);
      for (const key of keys) {
        if (typeof id === 'string' && id && key !== id) continue;
        if (ST.IDS.includes(key)) {
          const r = await applyStartup(key, 'restore', rec.settings[key]);
          if (r.status === 'ok') { delete rec.settings[key]; done++; } else failed++;
          continue;
        }
        const x = C.setting(key);
        if (!x) continue;
        if (await undoOne(x, rec.settings[key])) { delete rec.settings[key]; done++; } else failed++;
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
    // 2.1.1 : à part, les applications Flatpak qu'Omni n'a pas installées.
    const mine = new Set(Object.keys(record).map(id => (C.software(id) || {}).flatpak).filter(Boolean));
    const others = (await otherFlatpaks()).filter(x => !mine.has(x.app))
      .map(x => ({ id: x.id, name: x.name, desc: x.system ? 'Flatpak, pour tout le PC' : 'Flatpak, pour ton compte', flag: KEEP.includes(x.app) ? 'keep' : '' }));
    return { ok: true, present: items.map(x => x.id), items, others };
  }
  // Les applications Flatpak présentes sur le PC (jamais Omni lui-même).
  async function otherFlatpaks() {
    if (!(await sources()).flatpak) return [];
    const r = await run('flatpak', ['list', '--app', '--columns=application,name,installation'], { timeout: 60000 });
    if (r.code !== 0) return [];
    const out = [];
    for (const line of String(r.stdout).split(/\r?\n/)) {
      const [app, name, where] = line.split('\t').map(v => (v || '').trim());
      if (!app || !APP_ID.test(app) || SELF.test(app) || out.some(q => q.app === app)) continue;
      out.push({ id: 'fp:' + app, app, name: clean(name || app), system: where === 'system' });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }
  // Ce qu'Omni a installé, et les applications Flatpak choisies. Les réglages et les fichiers de chaque application sont gardés.
  function bloatRemove(ids) {
    return single('bloat', async () => {
      const rec = readRecord();
      const asked = (Array.isArray(ids) ? ids : []).map(String);
      const list = asked.filter(id => rec.installed[id] && C.software(id));
      let done = 0, failed = 0;
      // 2.1.1 : les applications Flatpak déjà là (identifiant « fp:… »), seulement si elles sont toujours dans la liste.
      const others = asked.filter(id => id.startsWith('fp:'));
      if (others.length) {
        const known = await otherFlatpaks();
        for (const id of others) {
          const x = known.find(q => q.id === id);
          if (!x) continue;
          emit('bloat', id, 'run', '');
          const r = await run('flatpak', ['uninstall', x.system ? '--system' : '--user', '-y'].concat(x.system ? [] : ['--noninteractive'], x.app), { timeout: LONG });
          if (r.code !== 0) { failed++; emit('bloat', id, 'fail', reason(r)); continue; }
          done++;
          emit('bloat', id, 'ok', '');
        }
      }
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

  // ---------- Disques (2.1.1 : voir, ajouter, formater, droits — voir disks-linux.js) ----------

  async function readDisks() {
    let r = await run('lsblk', ['-J', '-b', '-o', DK.COLUMNS], { timeout: 30000 });
    if (r.code !== 0) r = await run('lsblk', ['-J', '-b', '-o', DK.COLUMNS.replace('MOUNTPOINTS', 'MOUNTPOINT')], { timeout: 30000 });
    let data = null;
    try { data = r.code === 0 ? JSON.parse(r.stdout) : null; } catch (e) { data = null; }
    if (!data) return null;
    let fstab = '';
    try { fstab = String(await readText('/etc/fstab') || ''); } catch (e) { fstab = ''; }
    return DK.analyze(data, fstab);
  }
  const NO_LIST = 'La liste des disques n\'a pas pu être lue.';
  async function disks() {
    const found = await readDisks();
    if (!found) return { ok: false, message: NO_LIST };
    const list = found.disks.map((d, i) => ({
      number: i, name: clean(d.model || d.name), size: d.size, bus: d.bus.toUpperCase(), locked: d.system ? 'Disque du système' : '',
      parts: d.parts.filter(p => p.state !== 'technical').map(p => ({
        letter: '', mount: clean(String(p.mounts[0] || p.dir || '').replace(/(\/run\/media\/)[^/]+/, '$1\u2026')), size: p.size, label: clean(p.label), fs: p.fs, key: p.key, state: p.state, note: p.note,
        actions: DK.actionsFor(d, p), suggested: DK.proposeName(p.label, 'disque', found.taken)
      }))
    }));
    return { ok: true, disks: list };
  }
  function format() {
    return Promise.resolve({ ok: false, message: 'Sous Linux, choisis la partition à formater dans la liste.' });
  }
  // Une action sur une partition : { key, action: 'add' | 'format' | 'rights', name, word, take }.
  function diskAction(request) {
    return single('disk', async () => {
      const found = await readDisks();
      if (!found) return { ok: false, message: NO_LIST };
      if (!(await bin('pkexec'))) return { ok: false, message: 'Ce système ne sait pas demander le mot de passe administrateur (pkexec absent).' };
      const id = async (flag) => Number(String((await run('id', [flag])).stdout).trim());
      const uid = await id('-u'), gid = await id('-g');
      if (!(uid > 0) || !(gid >= 0)) return { ok: false, message: 'Le compte en cours n\'a pas pu être lu : rien n\'a été fait.' };
      const system = (await distro()).id;
      const plan = DK.plan(request, found, { uid, gid, nixos: system === 'glf' || system === 'nixos', flake: system === 'glf' ? 'GLF-OS' : '' });
      if (plan.error) return { ok: false, message: plan.error };
      const r = await run('pkexec', ['/bin/sh', '-c', plan.script], { timeout: LONG });
      const said = /OMNI:(OK|\d+)\s*$/.exec(String(r.stdout || ''));
      if (!said || said[1] !== 'OK') {
        if (!said && noPassword(r)) return { ok: false, message: NO_PASSWORD };
        log('Premier démarrage : disque, échec ' + (said ? said[1] : 'code ' + r.code) + '.');
        return { ok: false, message: (said && DK.CODES[said[1]]) || 'L\'opération n\'a pas abouti.' };
      }
      // Ce que la session peut vraiment faire sur le disque.
      const opts = String((await run('findmnt', ['-rn', '-M', plan.dir, '-o', 'OPTIONS'])).stdout).trim().split(',');
      const readOnly = opts.includes('ro');
      const writable = !readOnly && (await run('test', ['-w', plan.dir])).code === 0;
      return { ok: true, dir: plan.dir, action: request.action, readOnly, writable };
    });
  }

  // ---------- Mises à jour et fenêtres du système ----------

  const updater = async () => ((await bin('cachy-update')) ? 'cachy-update' : (await bin('arch-update')) ? 'arch-update' : '');
  async function windowsUpdates() {
    const id = (await distro()).id;
    const out = { ok: true, linux: true, distro: id };
    if (id === 'cachyos' && (await updater()) && (await terminal())) out.tool = true;   // le bouton « Ouvrir Cachy-Update »
    if (id === 'glf' && (await run('systemctl', ['cat', 'glfos-update.service'])).code === 0) out.system = true;   // 2.1.1 : « Mettre à jour GLF OS »
    return out;
  }
  // 2.1.2 (demandé) : créer un compte sur ce PC, comme sous Windows. Le mot de passe passe par l'entrée standard : il n'apparaît dans aucune liste
  // de programmes, aucun fichier, aucun journal. Le nom du compte n'est pas noté non plus.
  function createAccount(req) {
    return single('account', async () => {
      const p = req || {};
      const name = String(p.name || '').trim();
      const password = typeof p.password === 'string' ? p.password : '';
      if (!AC.goodName(name)) return { ok: false, message: 'Ce nom ne convient pas : 32 caractères au plus, avec au moins une lettre, sans « : » ni virgule.' };
      if (!password || password.length > 127 || /[\r\n\u0000]/.test(password)) return { ok: false, message: 'Écris un mot de passe.' };
      if (!(await bin('pkexec'))) return { ok: false, message: 'Ce système ne sait pas demander le mot de passe administrateur (pkexec absent).' };
      const r = await run('pkexec', ['/bin/sh', '-c', DK.scriptText('account.sh'), 'omni-compte', AC.loginOf(name), name, p.admin === false ? '0' : '1'], { timeout: LONG, input: password + '\n' });
      if (r.code === 126) return { ok: false, message: 'Mot de passe administrateur non donné : le compte n\'a pas été créé.' };
      if (r.code === 127) return { ok: false, message: 'La fenêtre de mot de passe du système n\'a pas pu s\'ouvrir : le compte n\'a pas été créé.' };
      if (r.code === 10) return { ok: false, message: 'Ce nom est déjà pris : choisis-en un autre.' };
      if (r.code !== 0 && r.code !== 14) { log('Premier démarrage : compte non créé (code ' + r.code + ').'); return { ok: false, message: 'Le compte n\'a pas été créé.' }; }
      log('Premier démarrage : un compte a été créé.');
      return r.code === 14 ? { ok: true, message: 'Le compte est créé, mais sans les droits d\'administrateur.' } : { ok: true };
    });
  }
  // 2.1.1 : la mise à jour officielle de GLF OS (son propre service), demandée tout de suite. Elle s'applique au prochain redémarrage.
  function systemUpdate() {
    return single('system', async () => {
      if ((await distro()).id !== 'glf') return { ok: false, message: 'Pas encore pris en charge sur cette distribution.' };
      const ctl = await bin('systemctl');
      if (!ctl || !(await bin('pkexec'))) return { ok: false, message: 'Ce système ne sait pas demander le mot de passe administrateur (pkexec absent).' };
      const r = await run('pkexec', [ctl, 'start', 'glfos-update.service'], { timeout: 3 * LONG });
      if (r.code === 0) return { ok: true, message: 'Mise à jour de GLF OS lancée : elle s\'applique au prochain redémarrage. En cas d\'échec, GLF OS affiche une notification.' };
      if (noPassword(r)) return { ok: false, message: NO_PASSWORD };
      log('Premier démarrage : mise à jour du système, échec code ' + r.code + '.');
      return { ok: false, message: 'La mise à jour de GLF OS n\'a pas abouti. GLF OS affiche le détail dans une notification.' };
    });
  }
  // 2.1.1 : les mises à jour disponibles (Flatpak du compte ; les paquets Nix se mettent à jour d'un bloc).
  async function upgradeList() {
    const src = await sources();
    const items = [];
    if (src.flatpak) {
      const r = await run('flatpak', ['remote-ls', '--updates', '--user', '--columns=application,name'], { timeout: 120000 });
      if (r.code !== 0) return { ok: false, message: 'La recherche des mises à jour a échoué : vérifie ta connexion.' };
      for (const line of String(r.stdout).split(/\r?\n/)) {
        const [app, name] = line.split('\t').map(v => (v || '').trim());
        if (app && APP_ID.test(app) && !items.some(q => q.id === app)) items.push({ id: app, name: clean(name || app) });
      }
    }
    if (src.nix && (await nixProfile()).length) items.push({ id: 'nix', name: 'Paquets Nix de ton compte' });
    return { ok: true, items };
  }
  // opts.only : les identifiants cochés ; sans rien, tout.
  function upgradeAll(opts) {
    return single('upgrade', async () => {
      const src = await sources();
      const only = opts && Array.isArray(opts.only) ? opts.only.map(String).filter(id => APP_ID.test(id)) : null;
      let flatpakBad = false, nixBad = false;
      const apps = only ? only.filter(id => id !== 'nix') : null;
      const wantNix = src.nix && (!only || only.includes('nix')) && (await nixProfile()).length > 0;
      const total = (src.flatpak ? (apps ? apps.length : 1) : 0) + (wantNix ? 1 : 0);
      let at = 0;
      const step = (name) => send({ kind: 'upgrade', done: at, total, detail: name });
      if (src.flatpak && !apps) {
        step('Flatpak');
        flatpakBad = (await run('flatpak', ['update', '--user', '-y', '--noninteractive'], { timeout: LONG })).code !== 0;
        at++;
      }
      // Une application à la fois : la barre avance, et un échec ne bloque pas les autres.
      for (const app of src.flatpak && apps ? apps : []) {
        step(app);
        if ((await run('flatpak', ['update', '--user', '-y', '--noninteractive', app], { timeout: LONG })).code !== 0) flatpakBad = true;
        at++;
      }
      if (wantNix) {
        step('Nix');
        nixBad = (await nixDo(['profile', 'upgrade', '--all'], true)).code !== 0;
        at++;
      }
      step('');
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
    if (w === 'keyboard') {
      const tries2 = desktop === 'gnome' ? [['gnome-control-center', ['keyboard']]] : [['systemsettings', ['kcm_keyboard']], ['kcmshell6', ['kcm_keyboard']]];
      for (const [name, args] of tries2) { const file = await bin(name); if (file) { await o.launch(file, args); return { ok: true }; } }
      return { ok: false, message: 'Les réglages du système n\'ont pas été trouvés : ouvre-les depuis le menu.' };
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

  // 2.1.1 : la reprise après un plantage et les choix gardés sur le téléphone, comme sous Windows.
  const store = createStore({ userData: o.userData, log });
  return Object.assign({ state, detect, install, stop, applySettings, undo, bloatList, bloatRemove, disks, format, diskAction, createAccount, systemUpdate, windowsUpdates, upgradeList, upgradeAll, openWindows }, store);
}

module.exports = { createLinuxSetup, desktopOf, distroOf };
