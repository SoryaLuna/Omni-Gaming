'use strict';
// Omni Gaming 1.3.8 (retour d'essai Windows) : après « Select » maintenu ou la fermeture d'une page, Omni restait derrière :
// Windows refuse qu'un programme passe devant tout seul. Un petit assistant PowerShell simule un appui sur « Alt », ce qui
// l'autorise, puis met la fenêtre d'Omni devant. Il n'agit que sur la fenêtre d'Omni et s'arrête tout seul ensuite.

const nodePath = require('path');

// Le script de l'assistant : une ligne reçue = le numéro de la fenêtre d'Omni ; il répond « ok » ou « ko ».
// 1.3.12 : « P numéro » = le navigateur qu'Omni a ouvert, resté visible sur un autre écran : sa fenêtre passe devant.
// 1.3.13 : il répond « pok » ou « pko », noté dans le journal.
const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$sig = @'",
  '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
  '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
  '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);',
  '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);',
  "'@",
  '$w = Add-Type -MemberDefinition $sig -Name Devant -Namespace Omni -PassThru',
  'while ($null -ne ($line = [Console]::In.ReadLine())) {',
  "  $page = $line.StartsWith('P ')",
  '  if ($page) {',
  '    $id = [int]$line.Substring(2)',
  '    $h = (Get-Process -Id $id -ErrorAction SilentlyContinue).MainWindowHandle',
  '    if (-not $h -or $h -eq [IntPtr]::Zero) {',   // Firefox : la fenêtre est à un second processus, lancé par le premier
  '      foreach ($c in Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" -ErrorAction SilentlyContinue) { $n = (Get-Process -Id $c.ProcessId -ErrorAction SilentlyContinue).MainWindowHandle; if ($n -and $n -ne [IntPtr]::Zero) { $h = $n; break } }',
  '    }',
  "    if (-not $h -or $h -eq [IntPtr]::Zero) { [Console]::Out.WriteLine('pko'); continue }",
  '  } else { $h = [IntPtr][int64]$line }',
  '  if ($w::IsIconic($h)) { [void]$w::ShowWindow($h, 9) }',
  '  if ($w::GetForegroundWindow() -ne $h) {',
  '    $w::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)',
  '    [void]$w::SetForegroundWindow($h)',
  '    $w::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)',
  '  }',
  '  Start-Sleep -Milliseconds 60',
  "  $done = if ($w::GetForegroundWindow() -eq $h) { 'ok' } else { 'ko' }",
  "  if ($page) { [Console]::Out.WriteLine('p' + $done) } else { [Console]::Out.WriteLine($done) }",
  '}',
  ''
].join('\r\n');

// Le numéro de fenêtre que donne Electron (BrowserWindow.getNativeWindowHandle).
function handleText(buf) {
  if (!buf || buf.length < 4) return '';
  return buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : String(buf.readUInt32LE(0));
}

// o : { spawn, fs (promises), dir, exe, handle() => Buffer, after(oui), log, later(fn, ms) }
function createWinFront(o) {
  const file = nodePath.join(o.dir, 'omni-devant.ps1');
  const log = o.log || (() => {});
  const later = o.later || ((fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; });
  let child = null, starting = null, timer = null, written = false, rest = '';

  const stop = () => {
    clearTimeout(timer);
    const c = child;
    child = null;
    if (c) { try { c.stdin.end(); } catch (e) { /* déjà arrêté */ } }
  };
  const idle = ms => { clearTimeout(timer); timer = later(stop, ms); };

  async function warm() {
    if (child) return child;
    if (starting) return starting;
    starting = (async () => {
      if (!written) { await o.fs.writeFile(file, SCRIPT, 'utf8'); written = true; }
      const c = o.spawn(o.exe || 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      const gone = () => { if (child === c) child = null; };
      c.on('error', e => { log('Fenêtre : assistant du premier plan indisponible (' + e.code + ').'); gone(); });
      c.on('exit', gone);
      if (c.stdin.on) c.stdin.on('error', gone);
      c.stdout.on('data', d => {
        rest += String(d);
        const lines = rest.split(/\r?\n/);
        rest = lines.pop();
        for (const l of lines) {
          if (l === 'pok' || l === 'pko') { log('Fenêtre : page remise devant : ' + (l === 'pok' ? 'oui' : 'non') + '.'); continue; }
          if (l !== 'ok' && l !== 'ko') continue;
          log('Fenêtre : Omni Gaming mis devant : ' + (l === 'ok' ? 'oui' : 'non') + '.');
          if (o.after) o.after(l === 'ok');
        }
      });
      child = c;
      return c;
    })();
    try { return await starting; } finally { starting = null; idle(10 * 60000); }
  }

  async function send(line) {
    try {
      if (!line) return false;
      const c = await warm();
      c.stdin.write(line + '\n');
      idle(20000);
      return true;
    } catch (e) {
      log('Fenêtre : premier plan impossible (' + (e && e.message) + ').');
      return false;
    }
  }
  const front = () => { let h = ''; try { h = handleText(o.handle()); } catch (e) { /* fenêtre fermée */ } return send(h); };
  const raise = pid => send(Number(pid) > 0 ? 'P ' + Math.trunc(Number(pid)) : '');

  return { warm: () => warm().catch(() => null), front, raise, stop, file };
}

module.exports = { createWinFront, handleText, SCRIPT };
