'use strict';
// Lecture seule des programmes en cours : « tasklist » pour un nom de programme, et une petite commande PowerShell pour savoir si un
// programme tourne depuis le dossier d'un jeu (Windows). Le dossier est transmis en base64 dans la commande (jamais collé tel quel : aucune injection possible).
// 0.38.2 : Linux (lecture du dossier /proc, rien n'est modifié) et « quel jeu Steam tourne » (repère que Steam tient lui-même à jour).
const fs = require('fs');
const path = require('path');
const playsession = require('./playsession');

function buildPathScript(dir) {
  const b64 = Buffer.from(String(dir), 'utf8').toString('base64');
  return [
    "$d=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64 + "')).TrimEnd('\\')+'\\';",
    "$r=Get-CimInstance Win32_Process -Property Name,ExecutablePath | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d,[StringComparison]::OrdinalIgnoreCase) -and $_.Name -notmatch '^(unins|uninstall|setup|vcredist|dxsetup|dotnetfx|oalinst|crashreport|crashhandler|crashpad|unitycrashhandler|ue4prereq|installer|redist|beservice|easyanticheat)' } | Select-Object -First 1 -ExpandProperty Name;",
    "if($r){'1'}else{'0'}"
  ].join('\n');
}

const encode = script => Buffer.from(script, 'utf16le').toString('base64');

// exec(file, args, opts) -> { code, stdout } (voir core/exec.js)
async function pathRunning(dir, exec, platform, opts) {
  if ((platform || process.platform) === 'linux') return linuxPathRunning(dir, opts);
  if ((platform || process.platform) !== 'win32') return false;
  const d = playsession.safeDir(dir);
  if (!d) return false;
  const r = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encode(buildPathScript(d))], { timeout: 20000 });
  return r.code === 0 && String(r.stdout).trim() === '1';
}

async function exeRunning(name, exec, platform) {
  if ((platform || process.platform) !== 'win32' || !playsession.EXE_RE.test(String(name))) return false;
  const r = await exec('tasklist', ['/FI', 'IMAGENAME eq ' + name, '/FO', 'CSV', '/NH'], { timeout: 15000 });
  return r.code === 0 && r.stdout.toLowerCase().includes('"' + String(name).toLowerCase() + '"');
}

// ---------- Linux : lecture de /proc (lecture seule) ----------
// Pour chaque programme en cours : le fichier qu'il exécute (« exe ») et le début de sa ligne de commande. Un jeu Windows lancé par Wine/Proton montre son
// chemin Windows (« Z:\\home\\moi\\...\\Jeu.exe ») : on reconnaît aussi cette forme. Les programmes qui ne sont pas à toi ne sont pas lisibles : ignorés.
const LINUX_HELPER_RE = /^(unins\w*|uninstall|setup|vcredist.*|dxsetup|dotnetfx.*|oalinst|crashreport.*|crashhandler.*|crashpad.*|unitycrashhandler.*|ue4prereq.*|installer|redist.*|beservice.*|easyanticheat.*)(\.exe)?$/i;
const MAX_PIDS = 6000;

async function listPids(root, fsx) {
  let names = [];
  try { names = await fsx.promises.readdir(root); } catch (e) { return []; }
  return names.filter(n => /^\d+$/.test(n) && Number(n) !== process.pid).slice(0, MAX_PIDS);
}

async function readCapped(file, fsx, max) {
  let h;
  try {
    h = await fsx.promises.open(file, 'r');
    const buf = Buffer.alloc(max);
    const { bytesRead } = await h.read(buf, 0, max, 0);
    return buf.subarray(0, bytesRead);
  } catch (e) {
    return null;
  } finally {
    if (h) { try { await h.close(); } catch (e) { /* déjà fermé */ } }
  }
}

// Parcourt les programmes par petits groupes ; s'arrête dès que « visit » renvoie vrai.
async function scanProcs(opts, visit) {
  const o = opts || {};
  const root = o.procRoot || '/proc';
  const fsx = o.fs || fs;
  const pids = await listPids(root, fsx);
  for (let i = 0; i < pids.length; i += 32) {
    const res = await Promise.all(pids.slice(i, i + 32).map(pid => visit(path.join(root, pid), fsx).catch(() => false)));
    if (res.some(Boolean)) return true;
  }
  return false;
}

// 1.2.4 : le dossier tel qu'Omni le connaît ET son vrai chemin (« ~/.steam/steam » est un raccourci : les programmes montrent le vrai dossier).
async function gameDirs(dir, fsx) {
  const d = playsession.safePosixDir(dir);
  if (!d) return [];
  let real = '';
  try { real = playsession.safePosixDir(await (fsx || fs).promises.realpath(d)); } catch (e) { /* dossier non lu */ }
  return real && real !== d ? [d, real] : [d];
}

function inAnyDir(dirs, v) {
  return dirs.some(d => v.startsWith(d + '/') || v.toLowerCase().startsWith(('z:' + d).replace(/\//g, '\\').toLowerCase() + '\\'));
}

async function linuxPathRunning(dir, opts) {
  const dirs = await gameDirs(dir, opts && opts.fs);
  if (!dirs.length) return false;
  const ok = (value) => {
    const v = String(value || '');
    if (!v) return false;
    if (!inAnyDir(dirs, v)) return false;
    const base = v.split(/[\\/]/).pop();
    return !LINUX_HELPER_RE.test(base);
  };
  return scanProcs(opts, async (p, fsx) => {
    let exe = '';
    try { exe = await fsx.promises.readlink(path.join(p, 'exe')); } catch (e) { /* pas à nous */ }
    if (ok(exe)) return true;
    const raw = await readCapped(path.join(p, 'cmdline'), fsx, 4096);
    if (!raw || !raw.length) return false;
    return raw.toString('utf8').split('\0').slice(0, 6).some(ok);
  });
}

// « reaper SteamLaunch AppId=<numéro> » : le programme de Steam dont descend tout le jeu.
function isReaper(line, appid) {
  if (!line || !line.length) return false;
  const args = line.toString('utf8').split('\0').slice(0, 6);
  return args.includes('SteamLaunch') && args.includes('AppId=' + appid);
}

// Un jeu lancé par Steam (natif ou Proton) garde « SteamGameId=<numéro> » dans son environnement : c'est le repère le plus sûr, il ne dépend d'aucun dossier.
async function linuxSteamRunning(appid, opts) {
  if (!/^\d+$/.test(String(appid || ''))) return false;
  const wantA = '\0SteamGameId=' + appid + '\0';
  const wantB = '\0SteamAppId=' + appid + '\0';
  return scanProcs(opts, async (p, fsx) => {
    // 1.2.4 : Steam lance chaque jeu par « reaper SteamLaunch AppId=<numéro> ». La ligne de commande reste lisible depuis la bulle de l'AppImage,
    // contrairement à l'environnement des programmes démarrés en dehors d'elle.
    if (isReaper(await readCapped(path.join(p, 'cmdline'), fsx, 4096), appid)) return true;
    const raw = await readCapped(path.join(p, 'environ'), fsx, 131072);
    if (!raw || !raw.length) return false;
    const t = '\0' + raw.toString('latin1') + '\0';
    return t.includes(wantA) || t.includes(wantB);
  });
}

// Windows : Steam note dans le registre quel jeu tourne (« RunningAppID », 0 = aucun). Lecture seule (« reg query »).
async function windowsSteamRunning(appid, exec) {
  if (!/^\d+$/.test(String(appid || ''))) return false;
  const r = await exec('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID'], { timeout: 8000 });
  if (r.code !== 0) return false;
  const m = /RunningAppID\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(String(r.stdout));
  return !!m && parseInt(m[1], 16) === Number(appid) && Number(appid) > 0;
}

// ---------- 2.0.1 (demandé : revenir plus vite dans Omni après un jeu) ----------
// Les numéros des programmes du jeu (Windows), demandés UNE fois quand il est reconnu : Omni les regarde ensuite chaque seconde sans rien lancer
// (« le programme existe-t-il encore ? »), et vérifie le jeu dès qu'ils ont disparu. Lecture seule, mêmes programmes ignorés que pour le suivi.
function buildPidScript(dir, exe) {
  const b64 = s => Buffer.from(String(s || ''), 'utf8').toString('base64');
  return [
    "$d=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(dir) + "'));",
    "if($d){$d=$d.TrimEnd('\\')+'\\'}",
    "$x=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(exe) + "'));",
    "Get-CimInstance Win32_Process -Property ProcessId,Name,ExecutablePath | Where-Object {",
    "  ($d -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d,[StringComparison]::OrdinalIgnoreCase) -and $_.Name -notmatch '^(unins|uninstall|setup|vcredist|dxsetup|dotnetfx|oalinst|crashreport|crashhandler|crashpad|unitycrashhandler|ue4prereq|installer|redist|beservice|easyanticheat)') -or",
    "  ($x -and $_.Name -ieq $x) } | Select-Object -First 30 -ExpandProperty ProcessId"
  ].join('\n');
}

async function gamePids(target, exec, platform) {
  if ((platform || process.platform) !== 'win32' || !target) return [];
  const d = playsession.safeDir(target.dir);
  const x = playsession.EXE_RE.test(String(target.exe || '')) && !playsession.isWrapper(target.exe) ? String(target.exe) : '';
  if (!d && !x) return [];
  const r = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encode(buildPidScript(d, x))], { timeout: 20000 });
  if (r.code !== 0) return [];
  return String(r.stdout).split(/\r?\n/).map(l => l.trim()).filter(l => /^\d{1,10}$/.test(l)).map(Number).filter(n => n > 4).slice(0, 30);
}

// Ce programme existe-t-il encore ? (signal 0 : rien n'est envoyé au programme ; « accès refusé » veut dire qu'il est là)
function isPidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; }
}

// Ce jeu Steam tourne-t-il ? (Windows : registre de Steam ; Linux : environnement des programmes lancés par Steam.)
async function steamAppRunning(appid, exec, platform, opts) {
  const pf = platform || process.platform;
  if (pf === 'win32') return windowsSteamRunning(appid, exec);
  if (pf === 'linux') return linuxSteamRunning(appid, opts);
  return false;
}


// ---------- Forcer la fermeture d'un jeu (0.39.0) ----------
// Seulement à la demande de la personne (bouton « Forcer la fermeture », avec confirmation). On ne touche QU'aux programmes du jeu : ceux qui tournent depuis
// son dossier d'installation (jamais un dossier trop large : voir playsession.safeDir / safePosixDir), son programme connu (Windows) ou ceux que Steam a lancés
// pour ce jeu (Linux). Jamais Omni lui-même, jamais un launcher ni l'explorateur (playsession.isWrapper).

function buildKillScript(dir, exe) {
  const b64 = s => Buffer.from(String(s || ''), 'utf8').toString('base64');
  return [
    "$d=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(dir) + "'));",
    "if($d){$d=$d.TrimEnd('\\')+'\\'}",
    "$x=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(exe) + "'));",
    "$w=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(playsession.WRAPPER_RE.source) + "'));",
    "$me=$PID;",
    "Get-CimInstance Win32_Process -Property ProcessId,Name,ExecutablePath | Where-Object {",
    "  $_.ProcessId -ne $me -and $_.Name -notmatch $w -and (",
    "    ($d -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d,[StringComparison]::OrdinalIgnoreCase)) -or",
    "    ($x -and $_.Name -ieq $x) ) } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.Name } catch { } }"
  ].join('\n');
}

// Linux : les numéros de programmes (pid) qui appartiennent au jeu.
async function linuxGamePids(target, opts) {
  const found = new Set();
  const dirs = await gameDirs(target && target.posixDir, opts && opts.fs);
  const d = dirs[0] || '';
  const appid = /^\d+$/.test(String(target && target.appid || '')) ? String(target.appid) : '';
  const wantA = '\0SteamGameId=' + appid + '\0';
  const wantB = '\0SteamAppId=' + appid + '\0';
  const inside = v => {
    const x = String(v || '');
    if (!x || !d) return false;
    if (!inAnyDir(dirs, x)) return false;
    return !LINUX_HELPER_RE.test(x.split(/[\\/]/).pop());
  };
  // 1.2.5 : depuis la bulle de l'AppImage, un jeu Proton ne montre ni son dossier (chemins Windows) ni son environnement. Tout ce que Steam
  // lance pour lui descend du « reaper » : on le retrouve par le parent de chaque programme (« /proc/<pid>/stat », toujours lisible).
  const parents = new Map();
  const reapers = new Set();
  await scanProcs(opts, async (p, fsx) => {
    const pid = Number(path.basename(p));
    if (!(pid > 1) || pid === process.pid) return false;
    if (appid) {
      if (isReaper(await readCapped(path.join(p, 'cmdline'), fsx, 4096), appid)) reapers.add(pid);
      const stat = await readCapped(path.join(p, 'stat'), fsx, 1024);
      const s = stat ? stat.toString('latin1') : '';
      const m = /^\s*\S\s+(\d+)/.exec(s.slice(s.lastIndexOf(')') + 1));
      if (m && s.includes(')')) parents.set(pid, Number(m[1]));
    }
    let hit = false;
    if (d) {
      let exe = '';
      try { exe = await fsx.promises.readlink(path.join(p, 'exe')); } catch (e) { /* pas à nous */ }
      if (inside(exe)) hit = true;
      else {
        const raw = await readCapped(path.join(p, 'cmdline'), fsx, 4096);
        if (raw && raw.length && raw.toString('utf8').split('\0').slice(0, 6).some(inside)) hit = true;
      }
    }
    if (!hit && appid) {
      const raw = await readCapped(path.join(p, 'environ'), fsx, 131072);
      if (raw && raw.length) { const t = '\0' + raw.toString('latin1') + '\0'; hit = t.includes(wantA) || t.includes(wantB); }
    }
    if (hit) found.add(pid);
    return false;   // on les parcourt tous
  });
  // Les descendants du « reaper » (pas lui-même : il s'arrête tout seul quand le jeu est fermé ; Steam reste ouvert).
  const tree = new Set(reapers);
  for (let grew = tree.size > 0; grew;) {
    grew = false;
    for (const [pid, parent] of parents) if (!tree.has(pid) && tree.has(parent)) { tree.add(pid); found.add(pid); grew = true; }
  }
  return Array.from(found);
}

// target : { exe, dir, appid, posixDir } (voir playsession.watchTarget). Renvoie { ok, killed, message }.
// opts (tests) : { kill(pid, signal), sleep(ms), procRoot, fs, graceMs, platform }.
async function killGame(target, exec, platform, opts) {
  const o = opts || {};
  const pf = platform || process.platform;
  if (!target) return { ok: false, killed: 0, message: 'Omni ne sait pas quel programme ferme ce jeu.' };
  if (pf === 'win32') {
    const exe = target.exe && playsession.EXE_RE.test(target.exe) && !playsession.isWrapper(target.exe) ? target.exe : '';
    const dir = playsession.safeDir(target.dir);
    if (!exe && !dir) return { ok: false, killed: 0, message: 'Omni ne connaît ni le programme ni le dossier de ce jeu : il ne peut pas le fermer sans risque.' };
    const r = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encode(buildKillScript(dir, exe))], { timeout: 25000 });
    const killed = String(r.stdout || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).length;
    return { ok: r.code === 0, killed, message: r.code === 0 ? '' : 'La fermeture a échoué (code ' + r.code + ').' };
  }
  if (pf === 'linux') {
    const kill = o.kill || ((pid, sig) => process.kill(pid, sig));
    const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    if (!playsession.safePosixDir(target.posixDir) && !/^\d+$/.test(String(target.appid || ''))) return { ok: false, killed: 0, message: 'Omni ne connaît pas le dossier de ce jeu : il ne peut pas le fermer sans risque.' };
    const pids = await linuxGamePids(target, o);
    if (!pids.length) return { ok: true, killed: 0, message: '' };
    for (const pid of pids) { try { kill(pid, 'SIGTERM'); } catch (e) { /* déjà fermé ou pas à nous */ } }
    await sleep(Number.isFinite(o.graceMs) ? o.graceMs : 3000);
    const left = await linuxGamePids(target, o);
    for (const pid of left) { try { kill(pid, 'SIGKILL'); } catch (e) { /* déjà fermé */ } }
    return { ok: true, killed: pids.length, forced: left.length, message: '' };
  }
  return { ok: false, killed: 0, message: 'Fermeture forcée non disponible sur ce système.' };
}

module.exports = { buildPidScript, gamePids, isPidAlive, buildKillScript, linuxGamePids, killGame, buildPathScript, pathRunning, exeRunning, steamAppRunning, linuxPathRunning, linuxSteamRunning, windowsSteamRunning, LINUX_HELPER_RE };
