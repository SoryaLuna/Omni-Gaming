'use strict';
// Détection des disques de l'ordinateur (nom, espace total, espace libre) et répartition de ce que prennent
// les jeux Steam et Epic. Lecture seule : rien n'est écrit, aucun fichier de jeu n'est touché.
//
// Windows : PowerShell (Win32_LogicalDisk) pour avoir le nom du disque ; à défaut, on essaie chaque lettre.
// Linux : /proc/self/mounts. macOS : la commande « df ».

const path = require('path');
const os = require('os');
const fsp = require('fs/promises');
const { execFile } = require('child_process');

const MIN_DISK_BYTES = 1024 * 1024 * 1024; // on ignore les mini-partitions (EFI, récupération...)
const LINUX_NETWORK_FS = new Set(['nfs', 'nfs4', 'cifs', 'smb3', 'smbfs']);
const LINUX_DISK_FS = new Set(['ext2', 'ext3', 'ext4', 'btrfs', 'xfs', 'f2fs', 'ntfs', 'ntfs3', 'fuseblk', 'exfat', 'vfat', 'zfs', 'bcachefs', 'jfs']);

function defaultExec(file, args, opts) {
  return new Promise(resolve => {
    execFile(file, args, { timeout: (opts && opts.timeout) || 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout: String(stdout || '') });
    });
  });
}

const num = v => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

function makeDisk(id, mount, label, total, free, kind) {
  const t = num(total);
  const f = Math.min(num(free), t);
  return { id, mount, label: String(label || '').trim(), total: t, free: f, used: t - f, kind: kind || 'fixed' };
}

// ---------- Windows ----------

function parseWindowsJson(text) {
  let data;
  try { data = JSON.parse(String(text || '').replace(/^﻿/, '').trim()); } catch (e) { return null; }
  const list = Array.isArray(data) ? data : (data && typeof data === 'object' ? [data] : null);
  if (!list) return null;
  const out = [];
  for (const d of list) {
    if (!d || !/^[A-Za-z]:$/.test(String(d.DeviceID || ''))) continue;
    const total = num(d.Size);
    if (!total) continue; // lecteur vide (lecteur de cartes...)
    const letter = d.DeviceID.toUpperCase();
    const kind = Number(d.DriveType) === 4 ? 'network' : (Number(d.DriveType) === 2 ? 'removable' : 'fixed');
    out.push(makeDisk(letter, letter + '\\', d.VolumeName, total, d.FreeSpace, kind));
  }
  return out;
}

async function listWindows(o) {
  const script = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ' +
    'Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,3,4 } | ' +
    'Select-Object DeviceID,VolumeName,Size,FreeSpace,DriveType | ConvertTo-Json -Compress';
  try {
    const r = await o.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 20000 });
    if (r.code === 0) {
      const disks = parseWindowsJson(r.stdout);
      if (disks && disks.length) return disks;
    }
  } catch (e) { /* on tente les lettres */ }
  // Secours : sans nom de disque, mais l'espace est lu directement.
  const out = [];
  await Promise.all('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(async letter => {
    try {
      const s = await o.statfs(letter + ':\\');
      const total = num(s.blocks) * num(s.bsize);
      if (total) out.push(makeDisk(letter + ':', letter + ':\\', '', total, num(s.bavail) * num(s.bsize), 'fixed'));
    } catch (e) { /* lettre inutilisée */ }
  }));
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// ---------- Linux / macOS ----------

function unescapeMount(s) {
  return String(s).replace(/\\([0-7]{3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function parseProcMounts(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const parts = line.split(' ');
    if (parts.length < 3) continue;
    const dev = unescapeMount(parts[0]);
    const mount = unescapeMount(parts[1]);
    const fs = parts[2];
    const isDev = dev.startsWith('/dev/') && !/^\/dev\/(loop|ram|zram)/.test(dev);
    const network = LINUX_NETWORK_FS.has(fs);
    if (!(isDev || network || (LINUX_DISK_FS.has(fs) && dev.startsWith('/')))) continue;
    if (/^\/(snap|boot|var\/lib\/(docker|flatpak|snapd)|sys|proc|run\/(user|snapd))(\/|$)/.test(mount)) continue;
    out.push({ dev, mount, fs, network });
  }
  return out;
}

function labelFromMount(mount) {
  if (mount === '/') return 'Système (/)';
  return path.posix.basename(mount) || mount;
}

// 1.2.3 : un même disque est souvent monté à plusieurs endroits (sous-volumes btrfs ; et dans l'AppImage sous NixOS / GLF-OS, où « / » est
// virtuel et /nix, /home, /var… sont montés séparément). On garde TOUS les points de montage pour savoir à quel disque appartient un dossier
// (la bibliothèque Steam est dans /home), et on présente le disque sous celui qui sert à la personne, jamais sous /nix s'il y a mieux.
const SYSTEM_DIRS = /^\/(nix|sysroot|etc|usr|var|boot|opt|srv|tmp|root|bin|sbin|lib|lib64)(\/|$)/;
const underMount = (dir, mount) => dir === mount || dir.startsWith(mount.replace(/\/+$/, '') + '/');
const mountsOf = d => (d && d.mounts && d.mounts.length ? d.mounts : [d && d.mount]).filter(Boolean);

function sortMounts(mounts, home) {
  const rank = m => (m === '/' ? 0 : home && underMount(home, m) ? 1 : SYSTEM_DIRS.test(m) ? 3 : 2);
  return mounts.slice().sort((a, b) => rank(a) - rank(b) || a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
}

async function listLinux(o) {
  let text;
  try { text = await o.readFile('/proc/self/mounts'); } catch (e) { return null; }
  const devices = new Map();
  for (const e of parseProcMounts(text)) {
    if (!devices.has(e.dev)) devices.set(e.dev, { network: e.network, mounts: new Set() });
    devices.get(e.dev).mounts.add(e.mount);
  }
  // 1.3.4 : sur Bazzite et les Fedora « atomiques », « /home » est un lien vers « /var/home » et le vrai disque est aussi monté, verrouillé, sur
  // « /sysroot ». Omni proposait « /sysroot » : impossible d'y créer « Omni Games », l'installation d'un jeu Epic, GOG ou Amazon échouait.
  const home = String(o.home || '');
  let realHome = home;
  if (home) { try { realHome = String(await o.realpath(home)) || home; } catch (e) { /* on garde le chemin donné */ } }
  const out = [];
  for (const dev of devices.values()) {
    const mounts = sortMounts([...dev.mounts], realHome);
    let main = '', s = null;
    for (const m of mounts) {
      try { s = await o.statfs(m); main = m; break; } catch (err) { /* montage illisible : on essaie le suivant */ }
    }
    if (!s) continue;
    const total = num(s.blocks) * num(s.bsize);
    if (total < MIN_DISK_BYTES) continue;
    const label = main !== '/' && (mounts.includes('/nix') || mounts.includes('/sysroot')) ? 'Système' : labelFromMount(main);
    const disk = makeDisk(main, main, label, total, num(s.bavail) * num(s.bsize), dev.network ? 'network' : 'fixed');
    disk.mounts = mounts;
    out.push(disk);
  }
  // Le dossier personnel écrit avec son lien (/home/…) appartient au même disque que le vrai dossier.
  if (home && realHome !== home) {
    const holder = diskFor(out, realHome, 'linux');
    if (holder) holder.mounts.push(home);
  }
  return out.sort((a, b) => a.mount.length - b.mount.length);
}

function parseDf(text) {
  const out = [];
  const lines = String(text || '').split('\n').slice(1);
  for (const line of lines) {
    const m = /^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+\S+\s+(\/.*)$/.exec(line.trim());
    if (!m || !m[1].startsWith('/dev/')) continue;
    const total = Number(m[2]) * 1024;
    if (total < MIN_DISK_BYTES) continue;
    if (/^\/System\/Volumes\/(VM|Preboot|Update|xarts|iSCPreboot|Hardware)/.test(m[5])) continue;
    out.push(makeDisk(m[5], m[5], labelFromMount(m[5]), total, Number(m[4]) * 1024, 'fixed'));
  }
  return out;
}

async function listPosixDf(o) {
  const r = await o.exec('df', ['-kP'], { timeout: 15000 });
  return r.code === 0 ? parseDf(r.stdout) : [];
}

async function listDisks(opts) {
  const o = Object.assign({
    platform: process.platform,
    home: os.homedir(),
    exec: defaultExec,
    statfs: (p) => fsp.statfs(p),
    readFile: (p) => fsp.readFile(p, 'utf8'),
    realpath: (p) => fsp.realpath(p)
  }, opts || {});
  if (o.platform === 'win32') return listWindows(o);
  if (o.platform === 'linux') {
    const l = await listLinux(o);
    if (l) return l;
  }
  return listPosixDf(o);
}

// ---------- À quel disque appartient un dossier ? ----------

function diskFor(disks, filePath, platform) {
  const p = String(filePath || '');
  if (!p) return null;
  if ((platform || process.platform) === 'win32') {
    const m = /^([A-Za-z]):/.exec(p);
    if (!m) return null;
    return disks.find(d => d.id === m[1].toUpperCase() + ':') || null;
  }
  let best = null, bestLength = -1;
  for (const d of disks) {
    for (const m of mountsOf(d)) {
      if (m.length > bestLength && underMount(p, m)) { best = d; bestLength = m.length; }
    }
  }
  return best;
}

// ---------- Vue d'ensemble : disques + ce que prennent Steam et Epic ----------
// steamLibraries : [{ path, games: [{ sizeOnDisk }] }]   epicGames : [{ installPath, installSize }]

function buildOverview(input) {
  const platform = input.platform || process.platform;
  const disks = (input.disks || []).map(d => Object.assign({}, d, {
    steam: { bytes: 0, games: 0, libraries: [] }, epic: { bytes: 0, games: 0 }
  }));
  const libraries = [];
  for (const lib of input.steamLibraries || []) {
    const d = diskFor(disks, lib.path, platform);
    const bytes = (lib.games || []).reduce((n, g) => n + num(g.sizeOnDisk), 0);
    libraries.push({ path: lib.path, diskId: d ? d.id : '', games: (lib.games || []).length, bytes });
    if (d) {
      d.steam.bytes += bytes;
      d.steam.games += (lib.games || []).length;
      d.steam.libraries.push(lib.path);
    }
  }
  for (const g of input.epicGames || []) {
    const d = diskFor(disks, g.installPath, platform);
    if (!d) continue;
    d.epic.bytes += num(g.installSize);
    d.epic.games += 1;
  }
  for (const d of disks) d.other = Math.max(0, d.used - d.steam.bytes - d.epic.bytes);
  return { disks, steamLibraries: libraries };
}

module.exports = {
  listDisks, parseWindowsJson, parseProcMounts, parseDf, diskFor, mountsOf, buildOverview, labelFromMount, makeDisk
};
