'use strict';
// 1.1.2 (demandé) : « Écran principal ». L'écran principal du système peut suivre l'écran choisi pour le mode console, pour que les jeux s'y lancent.
// Seule la désignation de l'écran principal change : ni la résolution, ni les écrans allumés. L'écran principal d'origine est retenu pour pouvoir le remettre,
// à la demande ou quand l'écran choisi n'est plus détecté.
//  - Windows : fonctions de Windows (user32) appelées par un court script PowerShell.
//  - Linux  : kscreen-doctor (KDE Plasma, Wayland ou X11), sinon xrandr (session X11).
// Ce module ne lance rien lui-même : l'exécution (exec) est donnée par l'appelant, tout se teste sans écran réel.

const screens = require('./screens');

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

// Ce qu'on retient d'un écran : son numéro système et sa description (nom, taille, place).
function memoOf(display) {
  const sig = screens.signature(display);
  if (!sig) return null;
  return Object.assign({ id: num(display.id, 0) }, sig);
}

function cleanOne(v) {
  const s = screens.cleanSaved(v);
  if (!s) return null;
  return Object.assign({ id: num(v.id, 0) }, s);
}

// Réglage lu dans le fichier : { before, chosen } bien formés, sinon null.
function cleanMemo(v) {
  if (!v || typeof v !== 'object') return null;
  const before = cleanOne(v.before), chosen = cleanOne(v.chosen);
  return before && chosen ? { before, chosen } : null;
}

// Retrouve un écran retenu. La place ne compte pas : elle change justement quand l'écran principal change.
function findDisplay(memo, displays) {
  const s = cleanOne(memo);
  if (!s) return null;
  const list = (Array.isArray(displays) ? displays : []).filter(d => d && d.bounds).map(d => ({ d, g: memoOf(d) }));
  const sameSize = g => g.width === s.width && g.height === s.height;
  const byId = list.find(x => x.g.id === s.id && (sameSize(x.g) || (s.label && x.g.label === s.label)));
  if (byId) return byId.d;
  const byName = s.label ? list.filter(x => x.g.label === s.label && sameSize(x.g)) : [];
  if (byName.length === 1) return byName[0].d;
  if (s.label) return null;
  const bySize = list.filter(x => sameSize(x.g));
  return bySize.length === 1 ? bySize[0].d : null;
}

// ---------- Windows ----------

// px, py : un point (en pixels réels) situé sur l'écran visé. Réponse du script : ok, already, notfound ou error <code>.
function windowsScript(px, py) {
  const x = Math.round(num(px, NaN)), y = Math.round(num(py, NaN));
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 100000 || Math.abs(y) > 100000) return null;
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class OmniScreen {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DISPLAY_DEVICE {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
    public int StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra;
    public int dmFields, dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels;
    public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency, dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplayDevices(string device, int i, ref DISPLAY_DEVICE dd, int flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "ChangeDisplaySettingsExW")] static extern int Apply(string device, IntPtr dm, IntPtr hwnd, int flags, IntPtr param);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  public static string SetPrimary(int px, int py) {
    SetProcessDPIAware();
    var names = new List<string>();
    var modes = new List<DEVMODE>();
    int target = -1;
    for (int i = 0; ; i++) {
      var dd = new DISPLAY_DEVICE();
      dd.cb = Marshal.SizeOf(dd);
      if (!EnumDisplayDevices(null, i, ref dd, 0)) break;
      if ((dd.StateFlags & 1) == 0) continue;
      var dm = new DEVMODE();
      dm.dmSize = (short)Marshal.SizeOf(dm);
      if (!EnumDisplaySettings(dd.DeviceName, -1, ref dm)) continue;
      names.Add(dd.DeviceName);
      modes.Add(dm);
      if (px >= dm.dmPositionX && px < dm.dmPositionX + dm.dmPelsWidth && py >= dm.dmPositionY && py < dm.dmPositionY + dm.dmPelsHeight) target = names.Count - 1;
    }
    if (target < 0) return "notfound";
    int ox = modes[target].dmPositionX, oy = modes[target].dmPositionY;
    if (ox == 0 && oy == 0) return "already";
    var order = new List<int>();
    order.Add(target);
    for (int k = 0; k < names.Count; k++) if (k != target) order.Add(k);
    foreach (int i in order) {
      var dm = modes[i];
      dm.dmPositionX -= ox;
      dm.dmPositionY -= oy;
      dm.dmFields = 0x20;
      int flags = 0x1 | 0x10000000;
      if (i == target) flags |= 0x10;
      int r = ChangeDisplaySettingsEx(names[i], ref dm, IntPtr.Zero, flags, IntPtr.Zero);
      if (r != 0) return "error " + r;
    }
    int a = Apply(null, IntPtr.Zero, IntPtr.Zero, 0, IntPtr.Zero);
    return a == 0 ? "ok" : "error " + a;
  }
}
'@
[OmniScreen]::SetPrimary(${x}, ${y})`;
}

// ---------- Linux ----------

const SAFE_OUTPUT = /^[A-Za-z0-9][A-Za-z0-9 _.:-]{0,40}$/;   // nom de sortie (HDMI-A-1, DP-2, eDP-1…)

// Sortie de « kscreen-doctor -j » (KDE Plasma 5 : champ « primary » ; Plasma 6 : champ « priority », 1 = principal).
function parseKscreen(text) {
  let data;
  try { data = JSON.parse(String(text || '')); } catch (e) { return []; }
  const list = data && Array.isArray(data.outputs) ? data.outputs : [];
  return list.filter(o => o && o.enabled !== false && o.connected !== false && SAFE_OUTPUT.test(String(o.name || ''))).map(o => {
    const pos = o.pos || {}, size = o.size || {};
    return { name: String(o.name), x: num(pos.x, 0), y: num(pos.y, 0), width: num(size.width, 0), height: num(size.height, 0), primary: o.primary === true || Number(o.priority) === 1, priority: o.priority !== undefined };
  });
}

// Sortie de « xrandr --query » : « HDMI-1 connected primary 1920x1080+0+0 … ».
function parseXrandr(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^(\S+) connected (primary )?(\d+)x(\d+)\+(-?\d+)\+(-?\d+)/.exec(line);
    if (m && SAFE_OUTPUT.test(m[1])) out.push({ name: m[1], primary: !!m[2], width: Number(m[3]), height: Number(m[4]), x: Number(m[5]), y: Number(m[6]) });
  }
  return out;
}

// La sortie qui correspond à un écran d'Electron : même place, sinon seule de cette taille.
function matchOutput(outputs, display) {
  if (!display || !display.bounds) return null;
  const list = Array.isArray(outputs) ? outputs : [];
  const spot = list.filter(o => Math.abs(o.x - display.bounds.x) <= 1 && Math.abs(o.y - display.bounds.y) <= 1);
  if (spot.length === 1) return spot[0];
  const g = screens.signature(display);
  const size = list.filter(o => o.width === g.width && o.height === g.height);
  return size.length === 1 ? size[0] : null;
}

// L'inverse : l'écran d'Electron qui correspond à une sortie du système (Linux).
function displayOfOutput(output, displays) {
  if (!output) return null;
  const list = (Array.isArray(displays) ? displays : []).filter(d => d && d.bounds);
  const spot = list.filter(d => Math.abs(output.x - d.bounds.x) <= 1 && Math.abs(output.y - d.bounds.y) <= 1);
  if (spot.length === 1) return spot[0];
  const size = list.filter(d => { const g = screens.signature(d); return g.width === output.width && g.height === output.height; });
  return size.length === 1 ? size[0] : null;
}

const isWayland = env => String((env && env.XDG_SESSION_TYPE) || '').toLowerCase() === 'wayland' || !!(env && env.WAYLAND_DISPLAY);
const isKde = env => /kde|plasma/i.test(String((env && (env.XDG_CURRENT_DESKTOP || env.DESKTOP_SESSION)) || ''));

// Peut-on proposer l'option sur ce système ?
function supported(platform, env) {
  if (platform === 'win32') return true;
  if (platform !== 'linux') return false;
  return isKde(env) || !isWayland(env);
}

async function setLinux(o) {
  const { exec, env, display } = o;
  const run = (file, args) => exec(file, args, { env, timeout: 15000 });
  if (isKde(env)) {
    const r = await run('kscreen-doctor', ['-j']);
    if (r.code === 0) {
      const hit = matchOutput(parseKscreen(r.stdout), display);
      if (!hit) return { ok: false, reason: 'notfound' };
      if (hit.primary) return { ok: true, already: true };
      const previous = parseKscreen(r.stdout).find(x => x.primary) || null;
      const set = await run('kscreen-doctor', ['output.' + hit.name + (hit.priority ? '.priority.1' : '.primary')]);
      return set.code === 0 ? { ok: true, previous } : { ok: false, reason: 'failed' };
    }
  }
  if (!isWayland(env)) {
    const r = await run('xrandr', ['--query']);
    if (r.code === 0) {
      const hit = matchOutput(parseXrandr(r.stdout), display);
      if (!hit) return { ok: false, reason: 'notfound' };
      if (hit.primary) return { ok: true, already: true };
      const previous = parseXrandr(r.stdout).find(x => x.primary) || null;
      const set = await run('xrandr', ['--output', hit.name, '--primary']);
      return set.code === 0 ? { ok: true, previous } : { ok: false, reason: 'failed' };
    }
  }
  return { ok: false, reason: 'unsupported' };
}

// Fait de « display » l'écran principal. point : un point de cet écran en pixels réels (Windows).
// Rend { ok, already?, previous? (Linux : la sortie qui était principale) } ou { ok: false, reason: 'notfound' | 'failed' | 'unsupported', detail? }.
async function setPrimary(o) {
  if (o.platform === 'linux') return setLinux(o);
  if (o.platform !== 'win32') return { ok: false, reason: 'unsupported' };
  const script = o.point ? windowsScript(o.point.x, o.point.y) : null;
  if (!script) return { ok: false, reason: 'notfound' };
  const r = await o.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { timeout: 40000 });
  const said = String(r.stdout || '').trim().split(/\r?\n/).pop() || '';
  if (r.code === 0 && said === 'ok') return { ok: true };
  if (r.code === 0 && said === 'already') return { ok: true, already: true };
  return { ok: false, reason: said === 'notfound' ? 'notfound' : 'failed', detail: said.slice(0, 40) || ('code ' + r.code) };
}

module.exports = { memoOf, cleanMemo, findDisplay, windowsScript, parseKscreen, parseXrandr, matchOutput, displayOfOutput, supported, setPrimary };
