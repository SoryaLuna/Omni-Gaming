'use strict';
// Lecture seule des programmes en cours (Windows) : « tasklist » pour un nom de programme, et une petite commande PowerShell pour savoir si un
// programme tourne depuis le dossier d'un jeu. Le dossier est transmis en base64 dans la commande (jamais collé tel quel : aucune injection possible).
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
async function pathRunning(dir, exec, platform) {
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

module.exports = { buildPathScript, pathRunning, exeRunning };
