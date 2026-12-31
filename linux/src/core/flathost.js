'use strict';
// Omni 1.2.10 (Linux, Flatpak) : le « bac à sable » de Flatpak cache une partie de l'ordinateur. Tout ce qui le concerne passe par ici :
//  - « flatpak-spawn --host » pour lancer un programme (Steam, Proton, systemctl…) comme en dehors du Flatpak ;
//  - des lectures demandées à l'ordinateur pour les dossiers invisibles (/usr, /var, /etc, /proc…). Le dossier personnel et les disques se lisent directement.
// Rien n'est construit à partir d'un texte libre pour un shell : un programme + une liste d'arguments. Les seuls petits scripts « sh » sont fixes.
// Tout est injecté : les tests remplacent « flatpak-spawn » par un faux.
const nodefs = require('fs');
const path = require('path').posix;
const { spawn, execFileSync } = require('child_process');
const { defaultExec } = require('./exec');

const SPAWN = 'flatpak-spawn';
const APP_ID = 'io.github.SoryaLuna.OmniGaming';
// Ce que le bac à sable ne montre pas (ou remplace par les siens).
const HIDDEN = /^\/(app|usr|bin|sbin|lib|lib32|lib64|etc|var|run|tmp|boot|root|proc|sys|dev)(\/|$)|\/\.local\/share\/flatpak(\/|$)/;
const SHOWN = /^\/(run\/media|var\/home|var\/mnt)(\/|$)/;
const hidden = p => { const s = path.normalize(String(p)); return HIDDEN.test(s) && !SHOWN.test(s); };
// Pour un programme qu'on n'attend pas : « setsid -f » rend la main tout de suite. Sans cela, « flatpak-spawn » resterait dans le bac à sable tant que le
// programme tourne, et Omni, même fermé, resterait « ouvert » (mise à jour et désinstallation retardées).
const DETACH = ['setsid', '-f'];
// Réglages propres au bac à sable : jamais transmis à l'ordinateur.
const SKIP = /^(FLATPAK_ID|container|ZYPAK_[A-Z_]*|TMPDIR|LD_[A-Z_]*|_)$/;

function parseEnv(text) {
  const out = {};
  for (const item of String(text || '').split('\0')) {
    const i = item.indexOf('=');
    if (i > 0) out[item.slice(0, i)] = item.slice(i + 1);
  }
  return out;
}

// Ce qui décrit les programmes en cours sur l'ordinateur, en une seule demande. De l'environnement des programmes, seuls les deux repères de Steam
// sont lus (jamais le reste, qui peut contenir des informations personnelles).
const SNAPSHOT = [
  'find /proc/[0-9]*/exe -maxdepth 0 -printf \'E\\t%p\\t%l\\0\' 2>/dev/null',
  'grep -azHs \'\' /proc/[0-9]*/cmdline | sed -z \'s/^/C/\'',
  'grep -aHs \'\' /proc/[0-9]*/stat | tr \'\\n\' \'\\0\' | sed -z \'s/^/S/\'',
  'grep -azHsE \'^Steam(GameId|AppId)=[0-9]+$\' /proc/[0-9]*/environ | sed -z \'s/^/V/\'',
  'exit 0'
].join('\n');

function parseSnapshot(text) {
  const procs = new Map();
  const at = pid => {
    if (!procs.has(pid)) procs.set(pid, { exe: '', cmdline: [], stat: '', environ: [] });
    return procs.get(pid);
  };
  for (const rec of String(text || '').split('\0')) {
    if (rec.startsWith('E\t')) {
      const [, file, target] = rec.split('\t');
      const m = /^\/proc\/(\d+)\/exe$/.exec(file || '');
      if (m && target) at(m[1]).exe = target;
      continue;
    }
    const m = /^([CSV])\/proc\/(\d+)\/(?:cmdline|stat|environ):([\s\S]*)$/.exec(rec);
    if (!m) continue;
    const p = at(m[2]);
    if (m[1] === 'C') p.cmdline.push(m[3]);
    else if (m[1] === 'S') p.stat += m[3];
    else p.environ.push(m[3]);
  }
  return procs;
}

function missing(what) { return Object.assign(new Error('introuvable : ' + what), { code: 'ENOENT' }); }

// o : { env (celui du bac à sable), platform, existsSync, execFileSync, exec, spawn, fs (fs/promises) }. Renvoie null hors Flatpak.
function createHost(o) {
  const opt = o || {};
  const box = opt.env || process.env;
  const exists0 = opt.existsSync || nodefs.existsSync;
  if ((opt.platform || process.platform) !== 'linux' || !box.FLATPAK_ID || !exists0('/.flatpak-info')) return null;
  const id = box.FLATPAK_ID;
  const run = opt.exec || defaultExec;
  const spawnImpl = opt.spawn || spawn;
  const fsp = opt.fs || nodefs.promises;

  let listed = {};
  let problem = '';
  try {
    listed = parseEnv((opt.execFileSync || execFileSync)(SPAWN, ['--host', '--directory=/', 'env', '-0'], { timeout: 10000, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch (e) { problem = e && e.message ? String(e.message).split('\n')[0].slice(0, 160) : 'erreur'; }
  if (!listed.HOME) listed = { HOME: box.HOME || '', PATH: '/usr/local/bin:/usr/bin:/bin:/run/current-system/sw/bin' };
  const env = Object.assign({}, listed, { OMNI_FLATPAK: id });
  const home = env.HOME;

  // On transmet seulement ce qu'Omni ajoute lui-même (réglages d'un jeu, préfixe Proton…), jamais les réglages du bac à sable.
  const forward = (k, v) => v !== undefined && v !== null && !SKIP.test(k) && k !== 'OMNI_FLATPAK' && listed[k] !== v && box[k] !== v;
  function args(file, list, opts) {
    const x = opts || {};
    const out = ['--host'];
    if (x.watch) out.push('--watch-bus');
    out.push('--directory=' + (x.cwd || home || '/'));
    for (const k of Object.keys(x.env || {})) if (forward(k, x.env[k])) out.push('--env=' + k + '=' + x.env[k]);
    return out.concat(file, list || []);
  }

  const exec = (file, list, opts) => run(SPAWN, args(file, list, { env: opts && opts.env, watch: true }), { timeout: (opts && opts.timeout) || 30000, input: opts && opts.input });

  async function out(file, list) {
    const r = await exec(file, list);
    if (r.code !== 0) throw missing(list[list.length - 1]);
    return r.stdout;
  }

  async function exists(p) {
    if (hidden(p)) return (await exec('test', ['-e', String(p)])).code === 0;
    try { await fsp.access(p); return true; } catch (e) { return false; }
  }

  // Le programme continue même si Omni se ferme.
  async function spawnDetached(file, list, cwd, extra) {
    if (path.isAbsolute(String(file)) && !(await exists(file))) throw missing(file);
    await new Promise((resolve, reject) => {
      const child = spawnImpl(SPAWN, args(DETACH[0], DETACH.slice(1).concat(file, list || []), { env: extra, cwd }), { detached: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
  }

  async function statHidden(p, follow) {
    const text = await out('stat', (follow ? ['-L'] : []).concat('-c', '%F|%s|%Y', '--', String(p)));
    const [kind, size, time] = text.trim().split('|');
    return { isFile: () => /regular/.test(kind), isDirectory: () => kind === 'directory', isSymbolicLink: () => kind === 'symbolic link', size: Number(size), mtimeMs: Number(time) * 1000 };
  }

  async function readdirHidden(p, o2) {
    const items = (await out('find', [String(p).replace(/\/+$/, '') + '/', '-maxdepth', '1', '-mindepth', '1', '-printf', '%y%f\\0'])).split('\0').filter(Boolean);
    if (!(o2 && o2.withFileTypes)) return items.map(x => x.slice(1));
    return items.map(x => ({ name: x.slice(1), isDirectory: () => x[0] === 'd', isFile: () => x[0] === 'f', isSymbolicLink: () => x[0] === 'l' }));
  }

  // Comme « fs/promises », en demandant à l'ordinateur pour les dossiers cachés. Les écritures restent directes.
  const fs = Object.assign({}, fsp, {
    readFile: async (p, enc) => {
      if (!hidden(p)) return fsp.readFile(p, enc);
      const text = await out('cat', ['--', String(p)]);
      return enc ? text : Buffer.from(text, 'utf8');
    },
    readdir: (p, o2) => (hidden(p) ? readdirHidden(p, o2) : fsp.readdir(p, o2)),
    stat: p => (hidden(p) ? statHidden(p, true) : fsp.stat(p)),
    lstat: p => (hidden(p) ? statHidden(p, false) : fsp.lstat(p)),
    realpath: async p => (hidden(p) ? (await out('realpath', ['-e', '--', String(p)])).replace(/\n$/, '') : fsp.realpath(p)),
    access: async (p, mode) => {
      if (!hidden(p)) return fsp.access(p, mode);
      if (!(await exists(p))) throw missing(p);
    }
  });

  // Taille d'un disque vue par l'ordinateur (dans le bac à sable, « / » est un disque imaginaire).
  async function statfs(mount) {
    const [blocks, bsize, bavail] = (await out('stat', ['-f', '-c', '%b %S %a', '--', String(mount)])).trim().split(/\s+/).map(Number);
    return { blocks, bsize, bavail };
  }
  const mounts = () => out('cat', ['--', '/proc/self/mounts']);

  // « /proc » de l'ordinateur, pour retrouver et fermer un jeu (core/procwatch.js). Une nouvelle photo à chaque parcours.
  function procFs() {
    let snap = new Map();
    const look = file => {
      const m = /^\/proc\/(\d+)\/(exe|cmdline|stat|environ)$/.exec(file);
      const p = m && snap.get(m[1]);
      if (!p) throw missing(file);
      return [p, m[2]];
    };
    return {
      promises: {
        async readdir() {
          const r = await exec('sh', ['-c', SNAPSHOT], { timeout: 20000 });
          snap = parseSnapshot(r.code === 0 ? r.stdout : '');
          return Array.from(snap.keys());
        },
        async readlink(file) {
          const [p, name] = look(file);
          if (name !== 'exe' || !p.exe) throw missing(file);
          return p.exe;
        },
        async open(file) {
          const [p, name] = look(file);
          const text = name === 'stat' ? p.stat : name === 'cmdline' ? p.cmdline.join('\0') : name === 'environ' ? p.environ.join('\0') : '';
          const data = Buffer.from(text, 'utf8');
          return { read: async (target, offset, length) => ({ bytesRead: data.copy(target, offset, 0, length) }), close: async () => {} };
        },
        realpath: p => fs.realpath(p)
      }
    };
  }

  const running = async name => (await exec('pgrep', ['-x', name], { timeout: 10000 })).code === 0;
  const kill = (pid, signal) => { exec('kill', ['-' + String(signal || 'SIGTERM').replace(/^SIG/, ''), String(Number(pid))]); };

  // Dossiers « Bureau », « Documents », « Téléchargements » de la personne (le bac à sable ne les connaît pas toujours).
  function userDirs() {
    const config = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home || '/', '.config');
    let text = '';
    try { text = String((opt.readFileSync || nodefs.readFileSync)(path.join(config, 'user-dirs.dirs'), 'utf8')); } catch (e) { return {}; }
    const out = {};
    for (const [key, name] of [['desktop', 'DESKTOP'], ['documents', 'DOCUMENTS'], ['downloads', 'DOWNLOAD']]) {
      const m = new RegExp('^\\s*XDG_' + name + '_DIR\\s*=\\s*"([^"\\n]+)"', 'm').exec(text);
      const dir = m ? path.normalize(m[1].replace(/^\$HOME(?=\/|$)/, home)).replace(/\/+$/, '') : '';
      if (path.isAbsolute(dir) && dir !== home && exists0(dir)) out[key] = dir;
    }
    return out;
  }

  // Rouvrir Omni (remise à zéro, changement de dossier) : l'ordinateur le relance une fois l'ancien fermé.
  function relaunch(list) {
    const child = spawnImpl(SPAWN, args(DETACH[0], DETACH.slice(1).concat('sh', '-c', 'sleep 2; exec flatpak run "$@"', 'omni', id, list || [])), { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  }

  return { id, home, env, problem, args, exec, exists, spawnDetached, fs, statfs, mounts, procFs, running, kill, userDirs, relaunch, command: ['flatpak', 'run', id] };
}

module.exports = { createHost, hidden, parseEnv, parseSnapshot, SNAPSHOT, APP_ID, DETACH };
