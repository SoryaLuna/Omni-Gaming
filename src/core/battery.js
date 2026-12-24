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

// 1.2.13 (Linux) : sur batterie ou non, lu directement dans /sys (l'information de Chromium n'arrive pas partout, en Flatpak notamment).
// Rend { charging, level (0 à 1) } ; null : pas de batterie ou rien de lisible.
async function linuxState(o) {
  let names = [];
  try { names = await o.readdir('/sys/class/power_supply'); } catch (e) { return null; }
  const read = async file => { try { return String(await o.readFile(file)).trim(); } catch (e) { return ''; } };
  let plugged = null, discharging = false, total = 0, count = 0;
  for (const n of names) {
    const base = '/sys/class/power_supply/' + n + '/';
    const type = (await read(base + 'type')).toLowerCase();
    if (/^device$/i.test(await read(base + 'scope'))) continue;   // manette, souris…
    if (type === 'mains' || /^usb/.test(type)) {
      const online = await read(base + 'online');
      if (online === '1') plugged = true; else if (online === '0' && plugged === null && type === 'mains') plugged = false;
    } else if (type === 'battery') {
      const level = parseInt(await read(base + 'capacity'), 10);
      if (!(level >= 0)) continue;
      total += Math.min(100, level); count++;
      if ((await read(base + 'status')).toLowerCase() === 'discharging') discharging = true;
    }
  }
  if (!count) return null;
  return { charging: plugged === true ? true : plugged === false ? false : !discharging, level: total / count / 100 };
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

module.exports = { hasBattery, linuxHasBattery, linuxState, windowsHasBattery, SCRIPT };
