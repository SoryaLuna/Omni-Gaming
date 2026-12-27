'use strict';
// Omni 1.3.9 (demandé) : la manette dans une fenêtre ordinaire (vérification « es-tu un humain ? », connexion, ou plateforme
// sans « Manette »). Omni ne peut pas commander cette fenêtre comme un programme : sous Windows, un petit assistant PowerShell déplace
// la vraie souris et tape quelques touches, et seulement quand la fenêtre devant est celle du navigateur qu'Omni vient d'ouvrir.
// Il ne lit rien à l'écran et s'arrête avec la fenêtre.

const nodePath = require('path');

// Les touches permises, et leur code Windows.
const KEYS = { left: 0x25, up: 0x26, right: 0x27, down: 0x28, space: 0x20, enter: 0x0D, back: 0xA6, f: 0x46 };

// Une ligne reçue : « T <programme> », « M dx dy », « W cran », « D », « U », « K code », « F » (devant), « H » (maintien de Select),
// « C » (fermer). Il répond « home » ou « close » seulement si la bonne fenêtre est devant.
const SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$sig = @'",
  '[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, int d, System.UIntPtr e);',
  '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);',
  '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);',
  '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
  '[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
  '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);',
  "'@",
  '$w = Add-Type -MemberDefinition $sig -Name Souris -Namespace Omni -PassThru',
  "if ($w) { [Console]::Out.WriteLine('ready') } else { [Console]::Out.WriteLine('fail') }",   // pour le journal
  '$target = 0; $seen = [IntPtr]::Zero; $mine = $false; $said = $false; $down = $false; $none = [UIntPtr]::Zero',
  'function Test-Mine {',
  '  $h = $w::GetForegroundWindow()',
  '  if ($h -ne $script:seen) {',
  '    $script:seen = $h; $id = [uint32]0',
  '    [void]$w::GetWindowThreadProcessId($h, [ref]$id)',
  '    $script:mine = ($script:target -gt 0 -and $id -eq $script:target)',
  '    if (-not $script:mine -and $script:target -gt 0) {',
  '      $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id"',
  '      $script:mine = ($null -ne $p -and $p.ParentProcessId -eq $script:target)',
  '    }',
  '  }',
  "  if ($script:mine -and -not $script:said) { $script:said = $true; [Console]::Out.WriteLine('active') }",
  '  return $script:mine',
  '}',
  'while ($null -ne ($line = [Console]::In.ReadLine())) {',
  "  $a = $line.Split(' ')",
  '  switch ($a[0]) {',
  "    'T' { $target = [int]$a[1]; $seen = [IntPtr]::Zero; $said = $false }",
  "    'M' { if (Test-Mine) { $w::mouse_event(1, [int]$a[1], [int]$a[2], 0, $none) } }",
  "    'W' { if (Test-Mine) { $w::mouse_event(0x800, 0, 0, [int]$a[1], $none) } }",
  "    'D' { if (Test-Mine) { $w::mouse_event(2, 0, 0, 0, $none); $down = $true } }",
  "    'U' { if ($down) { $w::mouse_event(4, 0, 0, 0, $none); $down = $false } }",
  "    'K' { if (Test-Mine) { $k = [byte][int]$a[1]; $w::keybd_event($k, 0, 0, $none); $w::keybd_event($k, 0, 2, $none) } }",
  "    'H' { if (Test-Mine) { [Console]::Out.WriteLine('home') } }",
  // 1.4.12 : le texte du clavier à l'écran d'Omni (en base64), tapé seulement si la bonne fenêtre est devant. SendKeys : + ^ % ~ ( ) { } [ ] sont protégés.
  "    'S' { if (Test-Mine) { Add-Type -AssemblyName System.Windows.Forms; $t = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[1])); [System.Windows.Forms.SendKeys]::SendWait([regex]::Replace($t, '[+^%~(){}\\[\\]]', '{$0}')) } }",
  "    'C' { if (Test-Mine) { [Console]::Out.WriteLine('close') } }",
  "    'F' {",
  '      $h = (Get-Process -Id $target).MainWindowHandle',
  '      if (-not $h -or $h -eq [IntPtr]::Zero) {',   // Firefox : la fenêtre est à un second processus, lancé par le premier
  '        foreach ($c in Get-CimInstance Win32_Process -Filter "ParentProcessId=$target") { $n = (Get-Process -Id $c.ProcessId).MainWindowHandle; if ($n -and $n -ne [IntPtr]::Zero) { $h = $n; break } }',
  '      }',
  '      if ($h -and $h -ne [IntPtr]::Zero) {',
  '        if ($w::IsIconic($h)) { [void]$w::ShowWindow($h, 9) }',
  '        $w::keybd_event(0x12, 0, 0, $none)',
  '        [void]$w::SetForegroundWindow($h)',
  '        $w::keybd_event(0x12, 0, 2, $none)',
  '      }',
  '    }',
  '  }',
  '}',
  "if ($down) { $w::mouse_event(4, 0, 0, 0, $none) }",
  ''
].join('\r\n');

const int = (v, max) => Math.max(-max, Math.min(max, Math.round(Number(v) || 0)));

// Un ordre venu d'Omni (lu à la manette) → les lignes pour l'assistant. Rien d'autre que ce qui est prévu ne passe.
// « map » : les codes des touches (core/linuxmouse.js a les siens) ; sans lui, ceux de Windows.
function lines(cmd, map) {
  const codes = map || KEYS;
  const out = [];
  if (!cmd || typeof cmd !== 'object') return out;
  if (Array.isArray(cmd.m)) { const x = int(cmd.m[0], 300), y = int(cmd.m[1], 300); if (x || y) out.push('M ' + x + ' ' + y); }
  if (cmd.w) { const n = int(cmd.w, 1200); if (n) out.push('W ' + n); }
  if (cmd.down === true) out.push('D');
  if (cmd.down === false) out.push('U');
  if (typeof cmd.k === 'string' && Object.prototype.hasOwnProperty.call(codes, cmd.k)) out.push('K ' + codes[cmd.k]);
  if (cmd.home === true) out.push('H');
  if (cmd.close === true) out.push('C');
  if (typeof cmd.t === 'string' && cmd.t) out.push('S ' + Buffer.from(cmd.t.slice(0, 500), 'utf8').toString('base64'));   // 1.4.12 : clavier à l'écran
  return out;
}

// o : { spawn, fs (promises), dir, exe, log, onAsk('home' | 'close') }
function createWinMouse(o) {
  const file = nodePath.join(o.dir, 'omni-souris.ps1');
  const log = o.log || (() => {});
  let child = null, starting = null, target = 0, ask = null, rest = '';

  const write = text => { if (child) { try { child.stdin.write(text + '\n'); } catch (e) { /* arrêté */ } } };
  function stop() {
    target = 0;
    const c = child;
    child = null;
    if (c) { try { c.stdin.end(); } catch (e) { /* déjà arrêté */ } }
  }
  async function boot() {
    if (child) return;
    if (!starting) {
      starting = (async () => {
        await o.fs.writeFile(file, SCRIPT, 'utf8');
        const c = o.spawn(o.exe || 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
        const gone = () => { if (child === c) child = null; };
        c.on('error', e => { log('Manette : assistant de la souris indisponible (' + e.code + ').'); gone(); });
        c.on('exit', gone);
        if (c.stdin.on) c.stdin.on('error', gone);
        rest = '';
        c.stdout.on('data', d => {
          rest += String(d);
          const got = rest.split(/\r?\n/);
          rest = got.pop();
          for (const l of got) {
            if ((l === 'home' || l === 'close') && target && ask) ask(l);
            else if (l === 'ready') log('Manette : souris prête.');
            else if (l === 'fail') log('Manette : souris indisponible (Windows a refusé le script).');
            else if (l === 'active') log('Manette : souris active dans la fenêtre ouverte.');
          }
        });
        child = c;
      })();
    }
    try { await starting; } finally { starting = null; }
  }
  // Une fenêtre ordinaire vient de s'ouvrir : « pid » est le navigateur qu'Omni a lancé.
  async function start(pid, onAsk) {
    if (!pid) return false;
    target = Math.trunc(pid);
    ask = onAsk;
    try {
      await boot();
      if (!target) { stop(); return false; }   // la fenêtre s'est refermée entre-temps
      write('T ' + target);
      return true;
    } catch (e) {
      log('Manette : souris impossible (' + (e && e.message) + ').');
      return false;
    }
  }
  const send = cmd => { if (target) for (const l of lines(cmd)) write(l); };
  const focus = () => { if (target) write('F'); return !!(target && child); };

  return { start, send, focus, stop, file };
}

module.exports = { createWinMouse, lines, KEYS, SCRIPT };
