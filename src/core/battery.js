'use strict';
// Le PC a-t-il une batterie (PC portable) ? Lecture seule, rien n'est écrit ni modifié.
// Pourquoi ne pas se fier à navigator.getBattery() : sur un PC fixe, Chromium répond « 100 %, branché », exactement comme un portable chargé et branché.
//   Windows : le service WMI « Win32_Battery » (PowerShell) ; Linux : /sys/class/power_supply, une entrée de type « Battery » qui n'est pas un accessoire
//   (manette, souris sans fil : « scope » = Device).

const SCRIPT = '(@(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue)).Count';

async function linuxHasBattery(o) {
  let names = [];
  try { names = await o.readdir('/sys/class/power_supply'); } catch (e) { return false; }
  for (const n of names) {
    const base = '/sys/class/power_supply/' + n;
    let type = '', scope = '';
    try { type = String(await o.readFile(base + '/type')).trim(); } catch (e) { continue; }
    if (!/^battery$/i.test(type)) continue;
    try { scope = String(await o.readFile(base + '/scope')).trim(); } catch (e) { scope = ''; }
    if (/^device$/i.test(scope)) continue;   // batterie d'un accessoire, pas celle du PC
    return true;
  }
  return false;
}

async function windowsHasBattery(o) {
  try {
    const r = await o.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { timeout: 15000 });
    if (r && r.code === 0) return (parseInt(String(r.stdout).trim().split(/\r?\n/).pop(), 10) || 0) > 0;
  } catch (e) { /* on suppose : pas de batterie */ }
  return false;
}

// o : { platform, exec, readdir, readFile }
async function hasBattery(o) {
  try {
    if (o.platform === 'linux') return await linuxHasBattery(o);
    if (o.platform === 'win32') return await windowsHasBattery(o);
  } catch (e) { /* inconnu : pas d'indicateur */ }
  return false;
}

module.exports = { hasBattery, linuxHasBattery, windowsHasBattery, SCRIPT };
