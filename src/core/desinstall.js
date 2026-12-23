'use strict';
// 1.1.3 (demandé) : désinstaller un jeu depuis Omni quand son launcher n'est pas là (Windows).
//   1. le désinstalleur que le jeu a lui-même enregistré dans Windows (liste « Applications installées ») ;
//   2. sinon, le dossier du jeu part à la Corbeille (récupérable), après confirmation et avec des garde-fous.
// Fonctions pures (testées) + une lecture du registre par PowerShell. Rien n'est lancé à travers un interpréteur de commandes.
const path = require('path');

const P = path.win32;

const UNINST_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  "$keys = @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')",
  '$r = @(Get-ItemProperty -Path $keys | Where-Object { $_.UninstallString } | Select-Object DisplayName, InstallLocation, UninstallString)',
  'ConvertTo-Json -InputObject $r -Depth 3 -Compress'
].join('\n');

const normDir = p => {
  const s = String(p || '').trim().replace(/^"+|"+$/g, '');
  if (!s) return '';
  return P.normalize(s).replace(/\\+$/, '').toLowerCase();
};
const normName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// Programmes qu'on ne lance jamais comme « désinstalleur » : interpréteurs de commandes et de scripts.
const SHELLS = new Set(['cmd.exe', 'powershell.exe', 'pwsh.exe', 'wscript.exe', 'cscript.exe', 'mshta.exe', 'rundll32.exe', 'bash.exe', 'conhost.exe']);

// Ligne « UninstallString » du registre → { file, rest } (rest = les arguments, gardés tels quels) ; null si on ne sait pas la lire sans risque.
function parseUninstall(line) {
  const s = String(line || '').trim();
  if (!s || /[\r\n\0]/.test(s)) return null;
  let file, rest;
  if (s[0] === '"') {
    const end = s.indexOf('"', 1);
    if (end < 0) return null;
    file = s.slice(1, end); rest = s.slice(end + 1).trim();
  } else {
    const m = /^(.*?\.exe)(?=\s|$)/i.exec(s);
    if (!m) return null;
    file = m[1]; rest = s.slice(m[0].length).trim();
  }
  const base = P.basename(file).toLowerCase();
  if (base === 'msiexec.exe' || base === 'msiexec') {
    const guid = /\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}/i.exec(rest);
    return guid ? { file: 'msiexec.exe', rest: '/x ' + guid[0] } : null;
  }
  if (!/\.exe$/i.test(base) || SHELLS.has(base) || !/^[A-Za-z]:[\\/]/.test(file)) return null;
  return { file, rest };
}

// Trouve l'entrée « Applications installées » du jeu : même dossier d'installation, ou désinstalleur rangé dans ce dossier.
// On ne se fie jamais au seul nom : deux programmes peuvent porter le même.
function matchEntry(entries, game) {
  const dir = normDir(game && game.installPath);
  if (!dir || dir.split('\\').length < 2) return null;
  const list = (Array.isArray(entries) ? entries : (entries ? [entries] : [])).filter(e => e && parseUninstall(e.UninstallString));
  const title = normName(game.title);
  const pick = found => {
    if (found.length === 1) return found[0];
    const named = found.filter(e => normName(e.DisplayName) === title);
    return named.length === 1 ? named[0] : null;
  };
  const same = list.filter(e => normDir(e.InstallLocation) === dir);
  if (same.length) return pick(same);
  return pick(list.filter(e => normDir(parseUninstall(e.UninstallString).file).startsWith(dir + '\\')));
}

// Dossiers qu'on ne met jamais à la Corbeille d'un bloc : ceux qui contiennent d'autres choses qu'un seul jeu.
const SHARED = new Set(['windows', 'program files', 'program files (x86)', 'programdata', 'users', 'appdata', 'local', 'locallow', 'roaming', 'desktop', 'documents', 'downloads',
  'bureau', 'games', 'jeux', 'steam', 'steamlibrary', 'steamapps', 'common', 'epic games', 'gog games', 'gog galaxy', 'origin games', 'ea games', 'ea', 'ea desktop', 'ubisoft',
  'ubisoft game launcher', 'xboxgames', 'windowsapps', 'omni games', 'epic', 'gog', 'amazon', 'amazon games', 'library', 'itch', 'apps', 'rockstar games', 'battle.net', 'blizzard',
  'launcher', 'onedrive', 'pictures', 'videos', 'music']);

// Peut-on mettre ce dossier à la Corbeille ? { ok, reason }. o : { title, otherPaths, env }
function safeTrashFolder(dir, o) {
  const opts = o || {};
  const raw = String(dir || '').trim();
  const no = reason => ({ ok: false, reason });
  if (!/^[A-Za-z]:[\\/]/.test(raw) || /(^|[\\/])\.\.([\\/]|$)/.test(raw)) return no('chemin');
  const d = normDir(raw);
  const parts = d.split('\\').filter(Boolean);
  const name = parts[parts.length - 1] || '';
  if (parts.length < 2) return no('racine');
  if (parts.length < 3 && normName(name) !== normName(opts.title)) return no('racine');
  if (SHARED.has(name)) return no('partagé');
  if (parts[1] === 'windows' || parts.includes('windowsapps') || parts.includes('$recycle.bin')) return no('système');
  const env = opts.env || {};
  for (const k of ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'SystemRoot', 'OneDrive', 'PUBLIC']) {
    const v = normDir(env[k]);
    if (v && (v === d || v.startsWith(d + '\\'))) return no('système');
  }
  for (const other of opts.otherPaths || []) {
    const v = normDir(other);
    if (v && (v === d || v.startsWith(d + '\\') || d.startsWith(v + '\\'))) return no('autre jeu');
  }
  return { ok: true, reason: '' };
}

// Commande PowerShell qui lance le désinstalleur comme un double-clic (Windows demande l'autorisation s'il en a besoin).
const psText = s => "'" + String(s).replace(/['‘’‚‛]/g, '$&$&') + "'";
function startScript(cmd) {
  return "$ErrorActionPreference = 'Stop'\nStart-Process -FilePath " + psText(cmd.file) + (cmd.rest ? ' -ArgumentList ' + psText(cmd.rest) : '');
}

module.exports = { UNINST_SCRIPT, parseUninstall, matchEntry, safeTrashFolder, startScript, normDir };
