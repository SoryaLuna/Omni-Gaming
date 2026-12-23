'use strict';
// Détection des jeux déjà installés pour GOG, Ubisoft Connect, EA, Battle.net et Xbox (Windows seulement).
// Lecture seule : le registre Windows et quelques fichiers de description sont lus, rien n'est écrit ni modifié,
// aucun fichier de jeu n'est touché.
//
// Sources utilisées (voir LISEZ-MOI) :
//  - GOG : HKLM\SOFTWARE\WOW6432Node\GOG.com\Games\<id> (valeurs gameName et path) ; lancement par GOG Galaxy
//          (/command=runGame) ou, sans Galaxy, par le fichier goggame-<id>.info du jeu.
//  - Ubisoft Connect : HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<id> (valeur InstallDir) ; lien uplay://launch/<id>/0.
//  - EA : dossier __Installer\installerdata.xml de chaque jeu, dans les dossiers d'installation habituels.
//  - Battle.net : entrées de désinstallation Windows dont l'éditeur est Blizzard ; lien battlenet://<code>.
//  - Xbox : <disque>\XboxGames\<jeu>\Content\MicrosoftGame.config ; lancement par shell:AppsFolder.
// Les lectures « dossiers habituels » (EA, Xbox) et les entrées de désinstallation (Battle.net) sont des heuristiques :
// un jeu installé ailleurs peut passer inaperçu. Chaque détection écrit une ligne de compte rendu dans le journal.

const path = require('path');
const fsp = require('fs/promises');
const { execFile } = require('child_process');

// ---------- Lecture du registre par PowerShell (un seul appel) ----------

const REGISTRY_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  'function ReadKey($k) {',
  '  $vals = @{}',
  '  foreach ($n in $k.GetValueNames()) { if ($n) { $vals[$n] = [string]$k.GetValue($n) } }',
  '  return $vals',
  '}',
  'function Dump($p) {',
  '  $k = Get-Item -LiteralPath $p',
  '  if (-not $k) { return $null }',
  '  $subs = New-Object System.Collections.ArrayList',
  '  foreach ($s in (Get-ChildItem -LiteralPath $p)) { [void]$subs.Add([pscustomobject]@{ name = $s.PSChildName; values = (ReadKey $s) }) }',
  '  return [pscustomobject]@{ path = $p; values = (ReadKey $k); subkeys = $subs }',
  '}',
  'function Uninst($p, $pubRx, $nameLike, $acc) {',
  '  foreach ($s in (Get-ChildItem -LiteralPath $p)) {',
  "    $pub = [string]$s.GetValue('Publisher')",
  '    $hit = $false',
  '    if ($pubRx -and ($pub -match $pubRx)) { $hit = $true }',
  '    if ($nameLike -and ($s.PSChildName -like $nameLike)) { $hit = $true }',
  '    if ($hit) { [void]$acc.Add([pscustomobject]@{ name = $s.PSChildName; values = (ReadKey $s) }) }',
  '  }',
  '}',
  'function Add($acc, $item) { if ($item) { [void]$acc.Add($item) } }',
  "$u32 = 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'",
  "$u64 = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'",
  '$gog = New-Object System.Collections.ArrayList',
  "Add $gog (Dump 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games')",
  "Add $gog (Dump 'HKLM:\\SOFTWARE\\GOG.com\\Games')",
  '$ubi = New-Object System.Collections.ArrayList',
  "Add $ubi (Dump 'HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs')",
  "Add $ubi (Dump 'HKLM:\\SOFTWARE\\Ubisoft\\Launcher\\Installs')",
  '$ubiNames = New-Object System.Collections.ArrayList',
  "Uninst $u32 $null 'Uplay Install *' $ubiNames",
  "Uninst $u64 $null 'Uplay Install *' $ubiNames",
  '$blizzard = New-Object System.Collections.ArrayList',
  "Uninst $u32 'Blizzard' $null $blizzard",
  "Uninst $u64 'Blizzard' $null $blizzard",
  '$ea = New-Object System.Collections.ArrayList',
  "Add $ea (Dump 'HKLM:\\SOFTWARE\\WOW6432Node\\EA Games')",
  "Add $ea (Dump 'HKLM:\\SOFTWARE\\EA Games')",
  "Add $ea (Dump 'HKLM:\\SOFTWARE\\WOW6432Node\\Origin Games')",
  '$rockstar = New-Object System.Collections.ArrayList',
  "Add $rockstar (Dump 'HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games')",
  "Add $rockstar (Dump 'HKLM:\\SOFTWARE\\Rockstar Games')",
  '$res = [ordered]@{',
  '  gog = $gog',
  "  galaxy = (Dump 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\GalaxyClient')",
  "  galaxyPaths = (Dump 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\GalaxyClient\\paths')",
  '  ubisoft = $ubi',
  '  ubisoftNames = $ubiNames',
  '  blizzard = $blizzard',
  '  ea = $ea',
  '  rockstar = $rockstar',
  '}',
  'ConvertTo-Json -InputObject $res -Depth 8 -Compress'
].join('\n');

const APPX_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  '$p = @(Get-AppxPackage | Select-Object Name, PackageFamilyName, InstallLocation)',
  'ConvertTo-Json -InputObject $p -Compress'
].join('\n');

function encodePowerShell(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function defaultExec(file, args, opts) {
  return new Promise(resolve => {
    execFile(file, args, { timeout: (opts && opts.timeout) || 30000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function parseJsonLoose(text) {
  const t = String(text || '').replace(/^﻿/, '').trim();
  if (!t) return null;
  try { return JSON.parse(t); } catch (e) { return null; }
}

async function runPowerShell(script, exec, timeout) {
  const r = await (exec || defaultExec)('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePowerShell(script)], { timeout: timeout || 40000 });
  if (r.code !== 0) return { ok: false, error: 'PowerShell a répondu avec le code ' + r.code + (r.stderr ? ' : ' + String(r.stderr).slice(0, 200).replace(/\s+/g, ' ') : '') };
  const data = parseJsonLoose(r.stdout);
  if (data === null) return { ok: false, error: 'réponse de PowerShell illisible' };
  return { ok: true, data };
}

// ---------- Outils de lecture ----------

const asArray = v => (Array.isArray(v) ? v : (v && typeof v === 'object' ? [v] : []));

// Valeur d'une clé de registre, sans tenir compte des majuscules.
function val(values, ...names) {
  if (!values || typeof values !== 'object') return '';
  const wanted = names.map(n => n.toLowerCase());
  for (const k of Object.keys(values)) {
    if (wanted.includes(k.toLowerCase())) return String(values[k] == null ? '' : values[k]).trim();
  }
  return '';
}

function trimSlashes(p) {
  return String(p || '').trim().replace(/[\\/]+$/, '');
}

function baseName(p) {
  const parts = trimSlashes(p).split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

// Texte d'un fichier lu en octets : UTF-8 (avec ou sans BOM) ou UTF-16.
function decodeText(buf) {
  if (!buf || !buf.length) return '';
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le', 2);
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    const sw = Buffer.from(buf.subarray(2));
    sw.swap16();
    return sw.toString('utf16le');
  }
  const s = buf.toString('utf8');
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

function unescapeXml(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function cleanTitle(s) {
  return unescapeXml(s).replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
}

// ---------- GOG ----------

function parseGogGames(dumps) {
  const out = new Map();
  for (const d of asArray(dumps)) {
    for (const sub of asArray(d && d.subkeys)) {
      const id = String(sub.name || '').trim();
      if (!/^\d+$/.test(id) || out.has(id)) continue;
      const p = trimSlashes(val(sub.values, 'path'));
      if (!p) continue;
      const dependsOn = String(val(sub.values, 'dependsOn') || '').trim();   // 1.1.5 : présent pour un DLC
      out.set(id, Object.assign({ id, title: val(sub.values, 'gameName'), installPath: p }, dependsOn ? { dependsOn } : {}));
    }
  }
  return Array.from(out.values());
}

// Le fichier goggame-<id>.info du jeu : titre et tâche de lancement principale.
function parseGogInfo(text) {
  let j;
  try { j = JSON.parse(String(text || '').replace(/^﻿/, '')); } catch (e) { return null; }
  if (!j || typeof j !== 'object') return null;
  const tasks = asArray(j.playTasks).filter(t => t && (!t.type || /file/i.test(t.type)) && t.path);
  const main = tasks.find(t => t.isPrimary) || tasks[0] || null;
  const dlc = !!(j.rootGameId && j.gameId && String(j.rootGameId) !== String(j.gameId));   // 1.1.5
  return Object.assign({ name: typeof j.name === 'string' ? j.name.trim() : '', exe: main ? String(main.path) : '', args: main && main.arguments ? String(main.arguments) : '' }, dlc ? { dlc: true } : {});
}

// ---------- Ubisoft Connect ----------

function parseUbisoft(dumps, names) {
  const nameById = new Map();
  for (const n of asArray(names)) {
    const m = /^Uplay Install (\d+)$/i.exec(String(n.name || '').trim());
    const dn = val(n.values, 'DisplayName');
    if (m && dn) nameById.set(m[1], dn);
  }
  const out = new Map();
  for (const d of asArray(dumps)) {
    for (const sub of asArray(d && d.subkeys)) {
      const id = String(sub.name || '').trim();
      if (!/^\d+$/.test(id) || out.has(id)) continue;
      const dir = trimSlashes(val(sub.values, 'InstallDir'));
      if (!dir) continue;
      out.set(id, { id, title: nameById.get(id) || baseName(dir), installPath: dir });
    }
  }
  return Array.from(out.values());
}

// ---------- Battle.net ----------

// Codes de lancement connus (battlenet://<code>). Les autres jeux Blizzard sont listés mais pas lançables d'ici.
const BATTLENET_CODES = [
  [/world of warcraft/i, 'WoW'], [/diablo\s*(iv|4)\b/i, 'Fen'], [/diablo\s*(ii|2)\b.*resurrected/i, 'OSI'],
  [/diablo\s*(iii|3)\b/i, 'D3'], [/overwatch/i, 'Pro'], [/starcraft\s*(ii|2)\b/i, 'S2'], [/starcraft/i, 'S1'],
  [/hearthstone/i, 'WTCG'], [/heroes of the storm/i, 'Hero'], [/warcraft\s*(iii|3)\b/i, 'W3']
];

function battlenetCode(title) {
  const hit = BATTLENET_CODES.find(([re]) => re.test(title));
  return hit ? hit[1] : '';
}

function parseBlizzard(entries) {
  const out = new Map();
  for (const e of asArray(entries)) {
    const title = val(e.values, 'DisplayName');
    const dir = trimSlashes(val(e.values, 'InstallLocation'));
    if (!title || !dir || /battle\.net/i.test(title)) continue;
    if (/uninstall|agent|crash/i.test(title)) continue;
    if (!out.has(title.toLowerCase())) out.set(title.toLowerCase(), { id: battlenetCode(title) || title, title, installPath: dir, code: battlenetCode(title) });
  }
  return Array.from(out.values());
}

// ---------- EA ----------

function parseInstallerData(text) {
  const t = String(text || '');
  const pick = re => { const m = re.exec(t); return m ? cleanTitle(m[1]) : ''; };
  const title = pick(/<localeInfo[^>]*locale="en_US"[^>]*>\s*<title>([^<]*)<\/title>/i) ||
    pick(/<gameTitle[^>]*locale="en_US"[^>]*>([^<]*)<\/gameTitle>/i) ||
    pick(/<gameTitle[^>]*>([^<]*)<\/gameTitle>/i) || pick(/<title>([^<]*)<\/title>/i);
  const id = pick(/<contentID>([^<]*)<\/contentID>/i);
  let file = '';
  const l = /<launcher>[\s\S]*?<filePath>([^<]*)<\/filePath>/i.exec(t) || /<filePath>([^<]*)<\/filePath>/i.exec(t);
  if (l) file = unescapeXml(l[1]).trim();
  return { title, id, file };
}

// « [HKEY_LOCAL_MACHINE\SOFTWARE\...\Install Dir]jeu.exe » : la partie entre crochets est le dossier du jeu.
function resolveEaExecutable(file, gameDir) {
  if (!file) return '';
  const rest = file.replace(/^\[[^\]]*\]/, '');
  const abs = /^[A-Za-z]:[\\/]/.test(file);
  const p = abs ? file : path.win32.join(gameDir, rest.replace(/^[\\/]+/, ''));
  return /\.exe$/i.test(p) ? p : '';
}

// ---------- Xbox ----------

// .GamingRoot : « RGBX », 4 octets, puis le dossier en UTF-16 (par exemple « \XboxGames »).
function parseGamingRoot(buf) {
  if (!buf || buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RGBX') return '';
  const s = buf.toString('utf16le', 8).split('\u0000')[0].trim();
  return s.replace(/^[\\/]+/, '').replace(/[\\/]+$/, '');
}

function parseMicrosoftGameConfig(text) {
  const t = String(text || '');
  const name = (/<Identity\b[^>]*\bName="([^"]+)"/i.exec(t) || [])[1] || '';
  let display = (/<ShellVisuals\b[^>]*\bDefaultDisplayName="([^"]*)"/i.exec(t) || [])[1] || '';
  display = cleanTitle(display);
  if (/^ms-resource:/i.test(display)) display = '';
  const appId = (/<Executable\b[^>]*\bId="([^"]+)"/i.exec(t) || [])[1] || 'Game';
  // 0.39.0 : le programme du jeu (« ForzaHorizon5.exe ») : c'est lui qu'Omni surveille pour savoir quand la partie se termine
  // (le lancement passe par « explorer.exe », qui tourne toujours et ne prouve rien).
  const exeFile = String((/<Executable\b[^>]*\bName="([^"]+)"/i.exec(t) || [])[1] || '').split(/[\\/]/).pop();
  return { identity: name, title: display, appId, exeName: /^[A-Za-z0-9_. -]+\.exe$/i.test(exeFile) ? exeFile : '' };
}

// ---------- EA et Rockstar : entrées du registre ----------

// EA / Origin : HKLM\SOFTWARE\WOW6432Node\EA Games\<jeu> (valeur « Install Dir »). Heuristique : tous les jeux n'y sont pas.
function parseEaRegistry(dumps) {
  const out = [];
  for (const dump of asArray(dumps)) {
    for (const sub of asArray(dump && dump.subkeys)) {
      const dir = trimSlashes(val(sub.values, 'Install Dir', 'InstallDir', 'Installed Dir'));
      if (!dir || !sub.name) continue;
      out.push({ id: String(sub.name), title: val(sub.values, 'DisplayName', 'Name') || String(sub.name), installPath: dir });
    }
  }
  return out;
}

// Rockstar : HKLM\SOFTWARE\WOW6432Node\Rockstar Games\<jeu> (valeur « InstallFolder »). Le launcher et le Social Club ne sont pas des jeux.
const ROCKSTAR_NOT_GAMES = /launcher|social ?club|installer|redist|crash|support/i;
function parseRockstar(dumps) {
  const out = [];
  for (const dump of asArray(dumps)) {
    for (const sub of asArray(dump && dump.subkeys)) {
      const name = String(sub && sub.name || '');
      if (!name || ROCKSTAR_NOT_GAMES.test(name)) continue;
      const dir = trimSlashes(val(sub.values, 'InstallFolder', 'InstallDir', 'Install Dir', 'InstallPath'));
      if (!dir) continue;
      out.push({ id: name, title: val(sub.values, 'DisplayName', 'Name') || name, installPath: dir });
    }
  }
  return out;
}

// Fichiers de lancement connus des jeux Rockstar ; à défaut, le seul .exe « de jeu » du dossier.
const ROCKSTAR_EXES = [
  [/grand theft auto v/i, ['PlayGTAV.exe', 'GTA5.exe']], [/red dead redemption 2/i, ['RDR2.exe']],
  [/max payne 3/i, ['MaxPayne3.exe']], [/l\.?a\.? noire/i, ['LANoire.exe']], [/bully/i, ['Bully.exe', 'BullyScholarshipEdition.exe']]
];
const EXE_NOISE = /unins|setup|crash|redist|launcher|bootstrap|helper|vc_?redist|dxsetup|config|updater/i;


// ---------- XIVLauncher (lanceur communautaire de Final Fantasy XIV) ----------
// On cherche seulement son programme dans les dossiers où il s'installe ; Omni Gaming le lance tel quel, sans rien modifier.

function xivLauncherCandidates(env) {
  const e = env || {};
  const out = [];
  const add = (base, ...rest) => { if (base) out.push(path.win32.join(base, ...rest)); };
  add(e.LOCALAPPDATA, 'XIVLauncher', 'XIVLauncher.exe');
  add(e.LOCALAPPDATA, 'XIVLauncher', 'current', 'XIVLauncher.exe');
  add(e.LOCALAPPDATA, 'Programs', 'XIVLauncher', 'XIVLauncher.exe');
  add(e.ProgramFiles, 'XIVLauncher', 'XIVLauncher.exe');
  add(e['ProgramFiles(x86)'], 'XIVLauncher', 'XIVLauncher.exe');
  return out;
}

async function findXivLauncher(env, exists) {
  for (const c of xivLauncherCandidates(env)) if (await exists(c)) return c;
  return null;
}

// ---------- Scan complet ----------

async function scanWindows(deps) {
  const d = deps || {};
  const exec = d.exec || defaultExec;
  const fs = d.fs || fsp;
  const env = d.env || process.env;
  const log = d.log || (() => {});
  const drives = (Array.isArray(d.drives) ? d.drives : []).map(m => String(m)).filter(Boolean);
  const exists = async p => { try { await fs.access(p); return true; } catch (e) { return false; } };
  const readText = async p => { try { return decodeText(await fs.readFile(p)); } catch (e) { return ''; } };
  const listDirs = async p => {
    try {
      return (await fs.readdir(p, { withFileTypes: true })).filter(x => x.isDirectory()).map(x => x.name);
    } catch (e) { return []; }
  };
  const join = (...a) => path.win32.join(...a);
  const out = { platform: 'win32', launchers: {}, warnings: [], report: [] };
  const note = (k, line) => { out.report.push(line); log('Détection ' + k + ' : ' + line); };

  // --- Registre (GOG, Ubisoft, Battle.net) ---
  const reg = await runPowerShell(REGISTRY_SCRIPT, exec, 40000);
  if (!reg.ok) {
    out.warnings.push('Lecture du registre Windows impossible (' + reg.error + ') : GOG, Ubisoft et Battle.net n\'ont pas été détectés.');
    log('Détection : ' + reg.error);
  }
  const rd = reg.ok ? reg.data : {};

  // GOG
  if (reg.ok) {
    const games = [];
    const galaxyDir = trimSlashes(val(rd.galaxyPaths && rd.galaxyPaths.values, 'client'));
    const galaxyExeName = val(rd.galaxy && rd.galaxy.values, 'clientExecutable') || 'GalaxyClient.exe';
    let galaxyExe = galaxyDir ? join(galaxyDir, galaxyExeName) : '';
    if (galaxyExe && !(await exists(galaxyExe))) galaxyExe = '';
    const found = parseGogGames(rd.gog);
    let missing = 0;
    const dlcIds = [];
    for (const g of found) {
      if (g.dependsOn) { dlcIds.push(g.id); continue; }   // 1.1.5 : un DLC n'est pas un jeu
      if (!(await exists(g.installPath))) { missing++; continue; }
      const info = parseGogInfo(await readText(join(g.installPath, 'goggame-' + g.id + '.info')));
      if (info && info.dlc) { dlcIds.push(g.id); continue; }
      const title = g.title || (info && info.name) || '';
      if (!title) continue;
      const game = { launcher: 'GOG', externalId: g.id, title, installed: true, installPath: g.installPath };
      if (galaxyExe) {
        game.exe = galaxyExe;
        game.args = '/command=runGame /gameId=' + g.id + ' "/path=' + g.installPath + '"';
      } else if (info && info.exe) {
        game.exe = join(g.installPath, info.exe);
        game.args = info.args || '';
      }
      games.push(game);
    }
    out.launchers.GOG = { ok: true, games, launcherFound: !!galaxyExe, dlcIds };
    note('GOG', games.length + ' jeu(x) installé(s)' + (missing ? ', ' + missing + ' entrée(s) du registre sans dossier ignorée(s)' : '') + (galaxyExe ? ', GOG Galaxy trouvé' : ', GOG Galaxy introuvable (lancement direct de l\'exécutable)') + '.');
  }

  // Ubisoft Connect
  if (reg.ok) {
    const games = [];
    let missing = 0;
    for (const g of parseUbisoft(rd.ubisoft, rd.ubisoftNames)) {
      if (!(await exists(g.installPath))) { missing++; continue; }
      games.push({ launcher: 'Ubisoft', externalId: g.id, title: g.title, installed: true, installPath: g.installPath, launchUri: 'uplay://launch/' + g.id + '/0' });
    }
    out.launchers.Ubisoft = { ok: true, games };
    note('Ubisoft', games.length + ' jeu(x) installé(s)' + (missing ? ', ' + missing + ' dossier(s) absent(s) ignoré(s)' : '') + '.');
  }

  // Battle.net
  if (reg.ok) {
    const games = [];
    let missing = 0;
    for (const g of parseBlizzard(rd.blizzard)) {
      if (!(await exists(g.installPath))) { missing++; continue; }
      const game = { launcher: 'Battle.net', externalId: g.id, title: g.title, installed: true, installPath: g.installPath };
      if (g.code) game.launchUri = 'battlenet://' + g.code;
      games.push(game);
    }
    out.launchers['Battle.net'] = { ok: true, games };
    note('Battle.net', games.length + ' jeu(x) installé(s)' + (missing ? ', ' + missing + ' dossier(s) absent(s) ignoré(s)' : '') + ' (jeux Blizzard connus de Windows ; les autres jeux du launcher ne sont pas vus).');
  }

  // --- EA : dossiers d'installation habituels ---
  {
    const roots = new Set();
    for (const k of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432']) {
      if (env[k]) { roots.add(join(env[k], 'EA Games')); roots.add(join(env[k], 'Origin Games')); roots.add(join(env[k], 'Electronic Arts')); }
    }
    for (const m of drives) {
      for (const sub of ['EA Games', 'Origin Games', 'Games\\EA Games', 'Games\\Origin Games', 'Program Files\\EA Games', 'Program Files (x86)\\Origin Games']) roots.add(join(m, sub));
    }
    const games = [];
    const seen = new Set();
    let scanned = 0;
    for (const root of roots) {
      const dirs = await listDirs(root);
      if (!dirs.length) continue;
      scanned++;
      for (const name of dirs) {
        const dir = join(root, name);
        const xml = await readText(join(dir, '__Installer', 'installerdata.xml'));
        if (!xml || seen.has(dir.toLowerCase())) continue;
        seen.add(dir.toLowerCase());
        const info = parseInstallerData(xml);
        const exe = resolveEaExecutable(info.file, dir);
        const game = { launcher: 'EA', externalId: info.id || name, title: info.title || name, installed: true, installPath: dir };
        if (exe && await exists(exe)) game.exe = exe;
        games.push(game);
      }
    }
    // Jeux enregistrés dans le registre par EA / Origin, installés dans un dossier non habituel
    let viaRegistry = 0;
    if (reg.ok) {
      for (const g of parseEaRegistry(rd.ea)) {
        const key = trimSlashes(g.installPath).toLowerCase();
        if (seen.has(key) || !(await exists(g.installPath))) continue;
        seen.add(key);
        const info = parseInstallerData(await readText(join(g.installPath, '__Installer', 'installerdata.xml')));
        const exe = resolveEaExecutable(info.file, g.installPath);
        const game = { launcher: 'EA', externalId: info.id || g.id, title: info.title || g.title, installed: true, installPath: g.installPath };
        if (exe && await exists(exe)) game.exe = exe;
        games.push(game);
        viaRegistry++;
      }
    }
    out.launchers.EA = { ok: true, games };
    note('EA', games.length + ' jeu(x) installé(s) (' + scanned + ' dossier(s) habituel(s) examiné(s)' + (viaRegistry ? ', dont ' + viaRegistry + ' trouvé(s) par le registre' : '') + ' ; un jeu installé ailleurs n\'est pas vu).');
  }

  // --- Rockstar : registre « Rockstar Games » ---
  if (reg.ok) {
    const games = [];
    let missing = 0;
    let launchable = 0;
    for (const g of parseRockstar(rd.rockstar)) {
      if (!(await exists(g.installPath))) { missing++; continue; }
      const game = { launcher: 'Rockstar', externalId: g.id, title: g.title, installed: true, installPath: g.installPath };
      let exe = '';
      const known = ROCKSTAR_EXES.find(([rx]) => rx.test(g.title) || rx.test(g.id));
      if (known) for (const name of known[1]) { if (!exe && await exists(join(g.installPath, name))) exe = join(g.installPath, name); }
      if (!exe) {
        let files = [];
        try { files = (await fs.readdir(g.installPath, { withFileTypes: true })).filter(x => x.isFile() && /\.exe$/i.test(x.name) && !EXE_NOISE.test(x.name)).map(x => x.name); } catch (e) { files = []; }
        if (files.length === 1) exe = join(g.installPath, files[0]);
      }
      if (exe) { game.exe = exe; launchable++; }
      games.push(game);
    }
    out.launchers.Rockstar = { ok: true, games };
    note('Rockstar', games.length + ' jeu(x) installé(s), ' + launchable + ' lançable(s)' + (missing ? ', ' + missing + ' dossier(s) absent(s) ignoré(s)' : '') + ' (jeux inscrits dans le registre par le Rockstar Games Launcher).');
  }

  // --- Xbox : <disque>\XboxGames\<jeu>\Content\MicrosoftGame.config ---
  {
    const found = [];
    const seen = new Set();
    for (const m of drives) {
      let folder = 'XboxGames';
      try { folder = parseGamingRoot(await fs.readFile(join(m, '.GamingRoot'))) || 'XboxGames'; } catch (e) { /* pas de fichier : dossier habituel */ }
      const root = join(m, folder);
      for (const name of await listDirs(root)) {
        const dir = join(root, name);
        if (seen.has(dir.toLowerCase())) continue;
        const cfg = await readText(join(dir, 'Content', 'MicrosoftGame.config'));
        if (!cfg) continue;
        seen.add(dir.toLowerCase());
        const info = parseMicrosoftGameConfig(cfg);
        if (!info.identity) continue;
        found.push({ info, dir, name });
      }
    }
    let packages = [];
    const ap = await runPowerShell(APPX_SCRIPT, exec, 60000);
    if (ap.ok) packages = asArray(ap.data);
    else {
      if (found.length) out.warnings.push('Xbox : les jeux ont été trouvés mais leur lancement n\'a pas pu être préparé (' + ap.error + ').');
      log('Détection Xbox : ' + ap.error);
    }
    // Jeux Xbox installés hors des dossiers « XboxGames » : les paquets Windows dont le dossier contient un MicrosoftGame.config.
    const knownIds = new Set(found.map(f => f.info.identity.toLowerCase()));
    let viaPackages = 0;
    for (const p of packages) {
      const id = p && p.Name ? String(p.Name).toLowerCase() : '';
      if (!id || !p.InstallLocation || knownIds.has(id)) continue;
      const cfg = await readText(join(String(p.InstallLocation), 'MicrosoftGame.config'));
      if (!cfg) continue;
      const info = parseMicrosoftGameConfig(cfg);
      if (!info.identity || knownIds.has(info.identity.toLowerCase())) continue;
      knownIds.add(info.identity.toLowerCase());
      const dir = String(p.InstallLocation).replace(/[\\/]+$/, '').replace(/[\\/]Content$/i, '');
      found.push({ info, dir, name: baseName(dir) || String(p.Name) });
      viaPackages++;
    }
    const games = [];
    let launchable = 0;
    for (const f of found) {
      const pkg = packages.find(p => p && String(p.Name || '').toLowerCase() === f.info.identity.toLowerCase());
      const game = { launcher: 'Xbox', externalId: f.info.identity, title: f.info.title || f.name, installed: true, installPath: f.dir };
      if (pkg && pkg.PackageFamilyName) {
        game.exe = join(env.SystemRoot || env.windir || 'C:\\Windows', 'explorer.exe');
        game.args = 'shell:AppsFolder\\' + pkg.PackageFamilyName + '!' + f.info.appId;
        launchable++;
      }
      if (f.info.exeName) game.watchExe = f.info.exeName;
      games.push(game);
    }
    out.launchers.Xbox = { ok: true, games };
    note('Xbox', games.length + ' jeu(x) installé(s), ' + launchable + ' lançable(s) (dossiers « XboxGames »' + (viaPackages ? ' + ' + viaPackages + ' trouvé(s) par les paquets Windows' : '') + ' ; les jeux du dossier protégé WindowsApps ne sont pas vus).');
  }

  // --- XIVLauncher ---
  const xiv = await findXivLauncher(env, exists);
  if (xiv) {
    out.launchers.XIVLauncher = { ok: true, games: [{ title: 'Final Fantasy XIV (XIVLauncher)', externalId: 'xivlauncher', installPath: path.win32.dirname(xiv), exe: xiv, args: '' }] };
    note('XIVLauncher', 'trouvé : ' + xiv);
  }

  return out;
}

async function scanLaunchers(deps) {
  const d = deps || {};
  if ((d.platform || process.platform) !== 'win32') return { platform: d.platform || process.platform, launchers: {}, warnings: [], report: [], skipped: true };
  try {
    return await scanWindows(d);
  } catch (e) {
    (d.log || (() => {}))('Détection des launchers : ' + (e && e.message ? e.message : e));
    return { platform: 'win32', launchers: {}, warnings: ['La détection des autres launchers a échoué (détails dans journal.txt).'], report: [], error: true };
  }
}

module.exports = {
  scanLaunchers, scanWindows, runPowerShell, encodePowerShell, REGISTRY_SCRIPT, APPX_SCRIPT,
  parseGogGames, parseGogInfo, parseUbisoft, parseBlizzard, battlenetCode, parseInstallerData, resolveEaExecutable,
  parseGamingRoot, parseMicrosoftGameConfig, decodeText, val, parseEaRegistry, parseRockstar, xivLauncherCandidates, findXivLauncher
};
