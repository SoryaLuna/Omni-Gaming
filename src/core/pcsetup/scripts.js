'use strict';
// « Premier démarrage du PC » (1.4.5) : les commandes Windows, fabriquées à partir des listes fermées de catalog.js.
// Rien de ce qu'on tape à l'écran n'entre dans une commande, sauf un nom de disque nettoyé (lettres, chiffres, espace, « - » et « _ »).
// Module pur : testé par Node (et la syntaxe est vérifiée avec PowerShell quand il est là).
const C = require('./catalog');

const CU = 'HKEY_CURRENT_USER\\';
const LM = 'HKEY_LOCAL_MACHINE\\';
// Une chaîne PowerShell entre apostrophes : seule l'apostrophe est à doubler (les variantes typographiques en font aussi partie).
const q = (v) => "'" + String(v).replace(/['‘’‚‛]/g, (c) => c + c) + "'";

// Chaque ligne de résultat : PD <tab> identifiant <tab> ok|fail|skip|run <tab> détail. « res » : fichier (commande élevée) ou sortie normale.
function prelude(res) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    "try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }",
    '$Res = ' + q(res || ''),
    "function Out-Res([string]$i, [string]$s, [string]$d) { $l = 'PD' + [char]9 + $i + [char]9 + $s + [char]9 + (($d -replace '[\\r\\n\\t]+', ' ').Trim()); if ($Res) { Add-Content -LiteralPath $Res -Value $l -Encoding UTF8 } else { [Console]::Out.WriteLine($l) } }"
  ].join('\n');
}

function undoFns(undoFile) {
  return [
    '$U = ' + q(undoFile),
    'function Save-Undo([string]$l) { if ($U) { try { Add-Content -LiteralPath $U -Value $l -Encoding UTF8 } catch { } } }',
    'function Set-Val([string]$k, [string]$n, [int]$v) {',
    '  $o = [Microsoft.Win32.Registry]::GetValue($k, $n, $null)',
    "  if ($null -eq $o) { Save-Undo ('absent' + [char]9 + $k + [char]9 + $n) } elseif ($o -is [int]) { Save-Undo ('dword' + [char]9 + $k + [char]9 + $n + [char]9 + $o) }",
    '  try { [Microsoft.Win32.Registry]::SetValue($k, $n, $v, [Microsoft.Win32.RegistryValueKind]::DWord) } catch {',
    '    $m = $_.Exception.Message; $a = $ErrorActionPreference; $ErrorActionPreference = \'Continue\'',
    "    & reg.exe add ($k -replace '^HKEY_CURRENT_USER', 'HKCU' -replace '^HKEY_LOCAL_MACHINE', 'HKLM') /v $n /t REG_DWORD /d $v /f 2>&1 | Out-Null",
    '    $c = $LASTEXITCODE; $ErrorActionPreference = $a; if ($c -ne 0) { throw $m } }',
    '}'
  ].join('\n');
}

// Les blocs particuliers, tels qu'ils étaient dans le projet « Premier Démarrage ».
const SPECIAL = {
  ctx: () => 'foreach ($g in ' + C.CTX_KEYS.map(k => q(k.slice(k.lastIndexOf('\\') + 1))).join(', ') + ") { $ck = 'HKCU:\\Software\\Classes\\CLSID\\' + $g; if (-not (Test-Path -LiteralPath $ck)) { Save-Undo ('keycreated' + [char]9 + 'HKEY_CURRENT_USER\\Software\\Classes\\CLSID\\' + $g) }; New-Item -Path ($ck + '\\InprocServer32') -Force -Value '' | Out-Null }",
  mouse: () => [
    "$k = 'HKCU:\\Control Panel\\Mouse'",
    "foreach ($n in 'MouseSpeed', 'MouseThreshold1', 'MouseThreshold2') { $a = (Get-ItemProperty -Path $k -Name $n -ErrorAction SilentlyContinue).$n; if ($null -ne $a) { Save-Undo ('sz' + [char]9 + " + q(C.MOUSE_KEY) + " + [char]9 + $n + [char]9 + [string]$a) }; Set-ItemProperty -Path $k -Name $n -Value '0' }",
    "try { Add-Type -Namespace PD -Name Souris -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SystemParametersInfo(uint a, uint b, int[] c, uint d);'; [void][PD.Souris]::SystemParametersInfo(4, 0, [int[]](0, 0, 0), 3) } catch { }"
  ].join('\n'),
  perf: () => [
    "$g = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'",
    '$cur = (powercfg /getactivescheme | Out-String)',
    "if ($cur -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') { if ($Matches[1].ToLower() -ne $g) { Save-Undo ('plan' + [char]9 + $Matches[1]) } }",
    '$ErrorActionPreference = \'Continue\'; powercfg /setactive $g 2>$null',
    'if ($LASTEXITCODE -ne 0) { powercfg -duplicatescheme $g 2>$null | Out-Null; powercfg /setactive $g 2>$null }',
    "$c = $LASTEXITCODE; $ErrorActionPreference = 'Stop'; if ($c -ne 0) { throw 'Ce mode d''alimentation n''existe pas sur ce PC' }"
  ].join('\n'),
  netsave: () => [
    'Get-NetAdapter -Physical | ForEach-Object { try { Set-NetAdapterPowerManagement -Name $_.Name -AllowComputerToTurnOffDevice Disabled -ErrorAction Stop } catch { } }',
    "foreach ($m in '/setacvalueindex', '/setdcvalueindex') { powercfg $m SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0 }",
    'powercfg /setactive SCHEME_CURRENT'
  ].join('\n'),
  photo: () => [
    "$base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows Photo Viewer\\Capabilities'",
    "New-Item -Path ($base + '\\FileAssociations') -Force | Out-Null",
    "foreach ($e in '.jpg', '.jpeg', '.png', '.bmp', '.gif', '.tif', '.tiff') { New-ItemProperty -Path ($base + '\\FileAssociations') -Name $e -Value 'PhotoViewer.FileAssoc.Tiff' -PropertyType String -Force | Out-Null }",
    "New-ItemProperty -Path $base -Name ApplicationName -Value '@%ProgramFiles%\\Windows Photo Viewer\\photoviewer.dll,-3009' -PropertyType String -Force | Out-Null",
    "New-ItemProperty -Path $base -Name ApplicationDescription -Value '@%ProgramFiles%\\Windows Photo Viewer\\photoviewer.dll,-3069' -PropertyType String -Force | Out-Null",
    "New-ItemProperty -Path 'HKLM:\\SOFTWARE\\RegisteredApplications' -Name 'Windows Photo Viewer' -Value 'SOFTWARE\\Microsoft\\Windows Photo Viewer\\Capabilities' -PropertyType String -Force | Out-Null"
  ].join('\n')
};
// Ces blocs écrivent dans la partie « ordinateur » (ils demandent l'autorisation de Windows) ; les autres, dans la partie « utilisateur ».
const ADMIN_SPECIAL = new Set(['netsave', 'photo']);

// Ce qu'un réglage fait avec les droits de l'utilisateur, et ce qu'il fait avec ceux de l'administrateur.
function settingParts(s) {
  const user = s.ops.filter(o => o.hive !== 'HKEY_LOCAL_MACHINE');
  const admin = s.ops.filter(o => o.hive === 'HKEY_LOCAL_MACHINE');
  const sp = s.special || '';
  return {
    user: { ops: user, special: sp && !ADMIN_SPECIAL.has(sp) ? sp : '' },
    admin: { ops: admin, special: sp && ADMIN_SPECIAL.has(sp) ? sp : '' }
  };
}
const hasPart = (p) => p.ops.length > 0 || !!p.special;

// ids : réglages demandés ; side : 'user' ou 'admin'. restore : créer d'abord un point de restauration (partie administrateur).
function settingsScript(ids, side, { undoFile, res, restore } = {}) {
  const out = [prelude(res), undoFns(undoFile)];
  if (restore && side === 'admin') {
    out.push("try { Enable-ComputerRestore -Drive ($env:SystemDrive + '\\'); $f = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore'; New-ItemProperty -Path $f -Name SystemRestorePointCreationFrequency -Value 0 -PropertyType DWord -Force | Out-Null; try { Checkpoint-Computer -Description 'Omni' -RestorePointType MODIFY_SETTINGS } finally { Remove-ItemProperty -Path $f -Name SystemRestorePointCreationFrequency -ErrorAction SilentlyContinue }; Out-Res 'restore' 'ok' '' } catch { Out-Res 'restore' 'fail' $_.Exception.Message }");
  }
  for (const id of ids) {
    const s = C.setting(id);
    if (!s) continue;
    const part = settingParts(s)[side];
    if (!hasPart(part)) continue;
    const body = part.ops.map(o => 'Set-Val ' + q(o.key) + ' ' + q(o.name) + ' ' + Math.trunc(o.value)).concat(part.special ? [SPECIAL[part.special]()] : []);
    out.push('try {\n' + body.join('\n') + '\nOut-Res ' + q(s.id) + " 'ok' ''\n} catch { Out-Res " + q(s.id) + " 'fail' $_.Exception.Message }");
  }
  return out.join('\n');
}

// Prévient Windows qu'un réglage a changé (l'Explorateur n'est jamais arrêté de force).
function broadcastScript() {
  return [
    "Add-Type -Namespace PD -Name Msg -MemberDefinition '[DllImport(\"user32.dll\", CharSet = CharSet.Auto)] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, UIntPtr w, string l, uint f, uint t, out UIntPtr r);'",
    '$r = [UIntPtr]::Zero',
    "foreach ($s in 'ImmersiveColorSet', 'Policy', 'TraySettings', 'Environment') { [void][PD.Msg]::SendMessageTimeout([IntPtr]65535, 26, [UIntPtr]::Zero, $s, 2, 2000, [ref]$r) }"
  ].join('\n');
}

// ---------- Annulation ----------

// Les seules lignes acceptées sont celles qu'Omni sait avoir écrites : clés et noms de la liste, valeurs numériques.
const KNOWN = new Set();
for (const s of C.SETTINGS) for (const o of s.ops) KNOWN.add((o.key + '\t' + o.name).toLowerCase());

function parseUndo(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const p = raw.replace(/^﻿/, '').trim().split('\t');
    const key = p[1] || '', name = p[2] || '';
    const known = KNOWN.has((key + '\t' + name).toLowerCase());
    if (p[0] === 'dword' && known && /^-?\d{1,10}$/.test(p[3] || '')) out.push({ type: 'dword', key, name, value: Number(p[3]) | 0 });
    else if (p[0] === 'absent' && known) out.push({ type: 'absent', key, name });
    else if (p[0] === 'sz' && key === C.MOUSE_KEY && C.MOUSE_NAMES.includes(name) && /^\d{1,4}$/.test(p[3] || '')) out.push({ type: 'sz', key, name, value: p[3] });
    else if (p[0] === 'keycreated' && C.CTX_KEYS.includes(key)) out.push({ type: 'keycreated', key });
    else if (p[0] === 'plan' && /^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/.test(key)) out.push({ type: 'plan', guid: key });
  }
  return out;
}
const isAdminEntry = (e) => !!e.key && e.key.startsWith(LM);

// entries : déjà filtrées par parseUndo. Elles sont rejouées de la plus récente à la plus ancienne.
function undoScript(entries, res) {
  const out = [prelude(res), '$n = 0; $bad = 0'];
  out.push("function Split-Key([string]$k) { if ($k.StartsWith('HKEY_CURRENT_USER\\')) { return @([Microsoft.Win32.Registry]::CurrentUser, $k.Substring(18)) } else { return @([Microsoft.Win32.Registry]::LocalMachine, $k.Substring(19)) } }");
  let mouse = false;
  for (const e of entries.slice().reverse()) {
    let line = '';
    if (e.type === 'dword') line = '[Microsoft.Win32.Registry]::SetValue(' + q(e.key) + ', ' + q(e.name) + ', [int]' + (e.value | 0) + ', [Microsoft.Win32.RegistryValueKind]::DWord)';
    else if (e.type === 'sz') { mouse = true; line = '[Microsoft.Win32.Registry]::SetValue(' + q(e.key) + ', ' + q(e.name) + ', ' + q(e.value) + ', [Microsoft.Win32.RegistryValueKind]::String)'; }
    else if (e.type === 'absent') line = '$d = Split-Key ' + q(e.key) + '; $k = $d[0].OpenSubKey($d[1], $true); if ($k) { $k.DeleteValue(' + q(e.name) + ', $false); $k.Close() }';
    else if (e.type === 'keycreated') line = '$d = Split-Key ' + q(e.key) + '; $d[0].DeleteSubKeyTree($d[1], $false)';
    else if (e.type === 'plan') line = "$ErrorActionPreference = 'Continue'; powercfg /setactive " + q(e.guid) + " 2>$null; $c = $LASTEXITCODE; $ErrorActionPreference = 'Stop'; if ($c -ne 0) { throw 'powercfg' }";
    if (line) out.push('try { ' + line + '; $n++ } catch { $bad++ }');
  }
  if (mouse) out.push("try { $m = Get-ItemProperty -Path 'HKCU:\\Control Panel\\Mouse'; Add-Type -Namespace PD -Name Souris -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SystemParametersInfo(uint a, uint b, int[] c, uint d);'; [void][PD.Souris]::SystemParametersInfo(4, 0, [int[]]([int]$m.MouseThreshold1, [int]$m.MouseThreshold2, [int]$m.MouseSpeed), 3) } catch { }");
  out.push("Out-Res 'undo' 'ok' ([string]$n + ' ' + [string]$bad)");
  return out.join('\n');
}

// ---------- Applications préinstallées ----------

function bloatListScript() {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }",
    '$n = @(Get-AppxPackage | ForEach-Object { $_.Name } | Select-Object -Unique)',
    "if ((Test-Path (Join-Path $env:LOCALAPPDATA 'Microsoft\\OneDrive\\OneDrive.exe')) -or (Test-Path (Join-Path $env:ProgramFiles 'Microsoft OneDrive\\OneDrive.exe'))) { $n += '@onedrive' }",
    'ConvertTo-Json -InputObject @($n) -Compress'
  ].join('\n');
}
// Les applications de la liste présentes d'après les noms de paquets (jokers « * » acceptés).
function bloatPresent(names) {
  const list = (Array.isArray(names) ? names : []).map(String);
  const match = (pat) => {
    if (pat === '@onedrive') return list.includes('@onedrive');
    const re = new RegExp('^' + pat.split('*').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
    return list.some(n => re.test(n));
  };
  return C.BLOAT.filter(x => x.pkgs.some(match)).map(x => x.id);
}

const ONEDRIVE = [
  "function Remove-OneDrive { Get-Process -Name OneDrive -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1",
  "  $s = Join-Path $env:SystemRoot 'SysWOW64\\OneDriveSetup.exe'; if (-not (Test-Path $s)) { $s = Join-Path $env:SystemRoot 'System32\\OneDriveSetup.exe' }",
  "  if (Test-Path $s) { Start-Process -FilePath $s -ArgumentList '/uninstall' -Wait -WindowStyle Hidden }",
  "  foreach ($e in @(Get-ChildItem -Path (Join-Path $env:ProgramFiles 'Microsoft OneDrive') -Filter OneDriveSetup.exe -Recurse -ErrorAction SilentlyContinue)) { Start-Process -FilePath $e.FullName -ArgumentList '/uninstall /allusers' -Wait -WindowStyle Hidden }",
  "  for ($i = 0; $i -lt 30; $i++) { if (-not (Get-Process -Name OneDriveSetup -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Seconds 2 }",
  "  if ((Test-Path (Join-Path $env:LOCALAPPDATA 'Microsoft\\OneDrive\\OneDrive.exe')) -or (Test-Path (Join-Path $env:ProgramFiles 'Microsoft OneDrive\\OneDrive.exe'))) { throw 'OneDrive est toujours là après la désinstallation' } }"
].join('\n');

function bloatRemoveScript(ids, res) {
  const items = ids.map(id => C.bloat(id)).filter(Boolean);
  const out = [prelude(res)];
  if (items.some(x => x.pkgs.includes('@onedrive'))) out.push(ONEDRIVE);
  out.push([
    'function Remove-App([string]$n) {',
    "  $err = ''",
    '  foreach ($p in @(Get-AppxPackage -AllUsers -Name $n)) { if (-not $p.NonRemovable) { try { Remove-AppxPackage -Package $p.PackageFullName -AllUsers } catch { $err = $_.Exception.Message } } }',
    '  foreach ($v in @(Get-AppxProvisionedPackage -Online | Where-Object { $_.DisplayName -like $n })) { try { Remove-AppxProvisionedPackage -Online -PackageName $v.PackageName | Out-Null } catch { } }',
    "  if (@(Get-AppxPackage -AllUsers -Name $n | Where-Object { -not $_.NonRemovable }).Count -gt 0) { throw ('encore présente. ' + $err) }",
    '}'
  ].join('\n'));
  for (const x of items) {
    const calls = x.pkgs.map(p => (p === '@onedrive' ? 'Remove-OneDrive' : 'Remove-App ' + q(p))).join('; ');
    out.push('Out-Res ' + q(x.id) + " 'run' ''; try { " + calls + '; Out-Res ' + q(x.id) + " 'ok' '' } catch { Out-Res " + q(x.id) + " 'fail' $_.Exception.Message }");
  }
  return out.join('\n');
}

// ---------- Disques ----------

function disksScript(res) {
  return [
    prelude(res),
    '$vols = @{}; try { Get-Volume | Where-Object { $_.DriveLetter } | ForEach-Object { $vols[[string]$_.DriveLetter] = $_ } } catch { }',
    "$pf = @(Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.Name })",
    '$list = @(Get-Disk | Sort-Object Number | ForEach-Object {',
    '  $d = $_',
    "  $parts = @(Get-Partition -DiskNumber $d.Number -ErrorAction SilentlyContinue | Where-Object { $_.Type -ne 'Reserved' } | ForEach-Object {",
    "    $l = ''; if ($_.DriveLetter -and [int][char]$_.DriveLetter -ne 0) { $l = [string]$_.DriveLetter }",
    '    $v = $null; if ($l) { $v = $vols[$l] }',
    "    [ordered]@{ letter = $l; size = [long]$_.Size; label = $(if ($v) { [string]$v.FileSystemLabel } else { '' }); fs = $(if ($v) { [string]$v.FileSystem } else { '' }); free = $(if ($v) { [long]$v.SizeRemaining } else { 0 }) } })",
    '  [ordered]@{ number = [int]$d.Number; name = [string]$d.FriendlyName; id = [string]$d.UniqueId; size = [long]$d.Size; bus = [string]$d.BusType; offline = [bool]$d.IsOffline; readOnly = [bool]$d.IsReadOnly; system = [bool]($d.IsSystem -or $d.IsBoot); parts = $parts } })',
    "Out-Res 'disks' 'ok' (ConvertTo-Json -InputObject ([ordered]@{ disks = $list; systemDrive = [string]$env:SystemDrive; pageFiles = $pf }) -Depth 6 -Compress)"
  ].join('\n');
}

// Les lettres de disque à ne jamais toucher : celle de Windows, du fichier d'échange, et les dossiers d'Omni (passés par « keep »).
function protectedLetters(info, keep) {
  const out = new Set();
  const add = (p) => { const m = /^([A-Za-z]):/.exec(String(p || '')); if (m) out.add(m[1].toUpperCase()); };
  add(info && info.systemDrive);
  for (const p of (info && info.pageFiles) || []) add(p);
  for (const p of keep || []) add(p);
  out.add('C');
  return out;
}
// Pourquoi ce disque est verrouillé ('' : il peut être formaté).
function diskLock(disk, letters) {
  if (!disk) return 'Disque introuvable';
  if (disk.system) return 'C\'est le disque de Windows : il n\'est jamais touché';
  if ((disk.parts || []).some(p => p.letter && letters.has(String(p.letter).toUpperCase()))) return 'Windows ou Omni utilisent ce disque : il n\'est pas touché';
  if (!disk.id || !/^[\x20-\x7e]{1,200}$/.test(disk.id)) return 'Ce disque n\'a pas d\'identifiant sûr : il n\'est pas touché';
  return '';
}
const cleanLabel = (s) => String(s || '').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 32).trim();

// disk : la ligne lue par disksScript (numéro, identifiant et taille sont revérifiés au moment d'agir).
function formatScript(disk, { letter, fs, label, letters }, res) {
  const n = Math.trunc(Number(disk.number));
  const size = Math.trunc(Number(disk.size));
  if (!(n >= 0 && n < 1000) || !(size > 0)) throw new Error('Disque invalide.');
  const l = /^[D-Zd-z]$/.test(letter || '') ? letter.toUpperCase() : '';
  if (l && letters.has(l)) throw new Error('Lettre réservée.');
  const sys = fs === 'exFAT' ? 'exFAT' : 'NTFS';
  const keep = Array.from(letters).map(x => q(x)).join(', ');
  return [
    prelude(res),
    'try {',
    '  $d = Get-Disk -Number ' + n,
    "  if ($d.IsSystem -or $d.IsBoot) { throw 'Disque de Windows : refusé' }",
    '  if ([string]$d.UniqueId -cne ' + q(disk.id) + ' -or [long]$d.Size -ne ' + size + ") { throw 'Le disque a changé depuis la lecture : rien n''a été fait' }",
    '  $keep = @(' + keep + ')',
    "  foreach ($p in @(Get-Partition -DiskNumber " + n + " -ErrorAction SilentlyContinue)) { if ($p.DriveLetter -and [int][char]$p.DriveLetter -ne 0 -and $keep -contains ([string]$p.DriveLetter).ToUpper()) { throw 'Disque utilisé par Windows ou Omni : refusé' } }",
    "  Out-Res 'format' 'run' ''",
    '  if ($d.IsOffline) { Set-Disk -Number ' + n + ' -IsOffline $false }',
    '  if ($d.IsReadOnly) { Set-Disk -Number ' + n + ' -IsReadOnly $false }',
    "  if ($d.PartitionStyle -ne 'RAW') { Clear-Disk -Number " + n + ' -RemoveData -RemoveOEM -Confirm:$false }',
    '  $d = Get-Disk -Number ' + n,
    "  if ($d.PartitionStyle -eq 'RAW') { Initialize-Disk -Number " + n + " -PartitionStyle GPT } elseif ($d.PartitionStyle -ne 'GPT') { Set-Disk -Number " + n + ' -PartitionStyle GPT }',
    '  $p = New-Partition -DiskNumber ' + n + ' -UseMaximumSize ' + (l ? '-DriveLetter ' + l : '-AssignDriveLetter'),
    '  $v = Format-Volume -Partition $p -FileSystem ' + sys + ' -NewFileSystemLabel ' + q(cleanLabel(label)) + ' -Confirm:$false',
    "  Out-Res 'format' 'ok' ([string](Get-Partition -DiskNumber " + n + " -PartitionNumber $p.PartitionNumber).DriveLetter)",
    "} catch { Out-Res 'format' 'fail' $_.Exception.Message }"
  ].join('\n');
}

// ---------- Matériel et mises à jour de Windows ----------

// Ce que Windows montre comme installé : les noms du menu Démarrer (applications classiques et du Microsoft Store), ceux de la liste
// « Applications installées » et les jeux Riot. Sert seulement à écrire « Déjà installé » (1.4.6).
function programsScript() {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }",
    '$s = @(Get-StartApps | ForEach-Object { [string]$_.Name })',
    "$k = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
    '$u = @(Get-ItemProperty -Path $k | ForEach-Object { [string]$_.DisplayName } | Where-Object { $_ })',
    "$r = @(Get-ChildItem -LiteralPath (Join-Path $env:ProgramData 'Riot Games\\Metadata') -Directory | ForEach-Object { [string]$_.Name })",
    'ConvertTo-Json -InputObject ([ordered]@{ apps = @($s + $u); riot = $r }) -Compress'
  ].join('\n');
}
function hardwareScript() {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }",
    '$g = @(Get-CimInstance Win32_VideoController | ForEach-Object { [string]$_.Name })',
    // 1.4.6 : les disques fixes, pour choisir où installer (mode « Semi auto »).
    "$d = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' } | ForEach-Object { [string]$_.Name.Substring(0, 1) })",
    'ConvertTo-Json -InputObject ([ordered]@{ gpu = $g; drives = $d }) -Compress'
  ].join('\n');
}
const gpuVendors = (names) => {
  const t = (Array.isArray(names) ? names : []).join(' | ');
  return { nvidia: /nvidia|geforce|quadro/i.test(t), amd: /\b(amd|radeon)\b/i.test(t) };
};
function windowsUpdatesScript() {
  return [
    prelude(''),
    "try { $r = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher().Search('IsInstalled=0 and IsHidden=0'); Out-Res 'wu' 'ok' ([string]$r.Updates.Count) } catch { Out-Res 'wu' 'fail' $_.Exception.Message }"
  ].join('\n');
}

// ---------- 2.0.1 (demandé) : mises à jour de Windows, compte local, Explorateur ----------

// Les deux options de Windows Update du premier démarrage (comme dans le projet « Premier Démarrage »). Écrites puis relues.
function wuOptionsScript({ fast, other }, res) {
  const out = [prelude(res)];
  if (fast) out.push("try { $b = [int](Get-CimInstance Win32_OperatingSystem).BuildNumber; if ($b -lt 22621) { throw 'PD-OLD' }; $p = 'HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings'; New-ItemProperty -Path $p -Name 'IsContinuousInnovationOptedIn' -Value 1 -PropertyType DWord -Force | Out-Null; if ((Get-ItemProperty -Path $p).IsContinuousInnovationOptedIn -ne 1) { throw 'PD-NOTSAVED' }; Out-Res 'wu-fast' 'ok' '' } catch { Out-Res 'wu-fast' 'fail' $_.Exception.Message }");
  if (other) out.push("try { $m = New-Object -ComObject Microsoft.Update.ServiceManager; $m.ClientApplicationID = 'Omni'; $id = '7971f918-a847-4430-9279-4a52d1efe18d'; $null = $m.AddService2($id, 7, ''); if (-not ($m.Services | Where-Object { $_.ServiceID -eq $id })) { throw 'PD-NOSERVICE' }; try { New-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings' -Name 'AllowMUUpdateService' -Value 1 -PropertyType DWord -Force | Out-Null } catch { }; Out-Res 'wu-other' 'ok' '' } catch { Out-Res 'wu-other' 'fail' $_.Exception.Message }");
  return out.join('\n');
}

// Télécharge puis installe les mises à jour proposées par Windows, une par une (pour la barre de progression). Celles qui demandent une réponse
// à l'écran sont laissées à Windows Update. Le clic de la personne vaut acceptation des conditions de Microsoft (dit à l'écran).
function wuInstallScript(res, options) {
  // Les deux options choisies d'abord, dans la même demande d'autorisation : Windows cherche ensuite avec elles.
  const first = options && (options.fast || options.other) ? wuOptionsScript(options, res).slice(prelude(res).length + 1) : '';
  return [
    prelude(res),
    first,
    "try {",
    "$s = New-Object -ComObject Microsoft.Update.Session; $s.ClientApplicationID = 'Omni'",
    "$f = $s.CreateUpdateSearcher().Search('IsInstalled=0 and IsHidden=0')",
    "$all = @($f.Updates); $todo = @($all | Where-Object { -not $_.InstallationBehavior.CanRequestUserInput })",
    "Out-Res 'wu-total' 'ok' ([string]$todo.Count); Out-Res 'wu-later' 'ok' ([string]($all.Count - $todo.Count))",
    "$i = 0; $restart = $false",
    "foreach ($u in $todo) {",
    "  $i++; $t = [string]$u.Title; $k = 'wu-' + $i",
    "  try {",
    "    if (-not $u.EulaAccepted) { $u.AcceptEula() }",
    "    $c = New-Object -ComObject Microsoft.Update.UpdateColl; [void]$c.Add($u)",
    "    Out-Res $k 'run' $t",
    "    $d = $s.CreateUpdateDownloader(); $d.Updates = $c; [void]$d.Download()",
    "    if (-not $u.IsDownloaded) { Out-Res $k 'fail' $t; continue }",
    "    Out-Res $k 'install' $t",
    "    $n = $s.CreateUpdateInstaller(); $n.Updates = $c; $r = $n.Install()",
    "    if ($r.RebootRequired) { $restart = $true }",
    "    if ($r.ResultCode -eq 2 -or $r.ResultCode -eq 3) { Out-Res $k 'ok' $t } else { Out-Res $k 'fail' $t }",
    "  } catch { Out-Res $k 'fail' $t }",
    "}",
    "Out-Res 'wu-end' 'ok' $(if ($restart) { '1' } else { '0' })",
    "} catch { Out-Res 'wu-end' 'fail' $_.Exception.Message }"
  ].join('\n');
}

// Le mot de passe d'un nouveau compte ne voyage jamais en clair : il est chiffré par Windows pour le compte en cours (DPAPI) par un PowerShell
// ordinaire qui le lit dans une variable d'environnement, et seul ce texte chiffré entre dans la commande élevée. Rien n'est écrit sur le disque.
function protectScript() {
  return [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Security',
    "[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($env:OMNI_PWD), $null, 'CurrentUser')))"
  ].join('\n');
}
function accountScript({ name, blob, admin }, res) {
  const out = [prelude(res), 'try {', '$n = ' + q(name),
    "if (Get-LocalUser -Name $n -ErrorAction SilentlyContinue) { throw 'PD-EXISTS' }"];
  if (blob) {
    out.push('Add-Type -AssemblyName System.Security',
      "try { $p = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String(" + q(blob) + "), $null, 'CurrentUser')) } catch { throw 'PD-ADMIN' }",
      'New-LocalUser -Name $n -Password (ConvertTo-SecureString $p -AsPlainText -Force) -PasswordNeverExpires -AccountNeverExpires | Out-Null', '$p = $null');
  } else out.push('New-LocalUser -Name $n -NoPassword -AccountNeverExpires | Out-Null', 'Set-LocalUser -Name $n -PasswordNeverExpires $true');
  out.push("Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $n -ErrorAction SilentlyContinue");
  if (admin) out.push("Add-LocalGroupMember -SID 'S-1-5-32-544' -Member $n");
  out.push("Out-Res 'account' 'ok' ''", "} catch { Out-Res 'account' 'fail' $_.Exception.Message }");
  return out.join('\n');
}
// Nom d'un compte Windows : 20 caractères au plus, sans les signes refusés par Windows.
const goodAccountName = (name) => { const n = String(name || '').trim(); return !!n && n.length <= 20 && !/["\/\\[\]:;|=,+*?<>@\x00-\x1f]/.test(n) && !/\.$/.test(n) && !/^[. ]+$/.test(n); };

// L'Explorateur : seulement à la demande (bouton). Redémarrer : arrêt puis, si Windows ne le relance pas seul, relance.
function explorerScript(action) {
  return action === 'restart'
    ? "Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 6; if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe }; 'ok'"
    : "if (Get-Process explorer -ErrorAction SilentlyContinue) { 'running' } else { Start-Process explorer.exe; 'ok' }";
}

// ---------- Lancement ----------

const encode = (script) => Buffer.from(String(script), 'utf16le').toString('base64');
// La commande qui ouvre la demande d'autorisation de Windows et attend la fin. Le script élevé voyage dans la ligne de commande
// (jamais dans un fichier que n'importe quel programme pourrait modifier avant qu'il soit lancé).
function elevateScript(inner) {
  const b64 = encode(inner);
  if (b64.length > 30000) throw new Error('Commande trop longue.');
  return "$ErrorActionPreference = 'Stop'; try { $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe') -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand " + b64 + "'; exit $p.ExitCode } catch { [Console]::Out.WriteLine('PD-REFUSED'); exit 1 }";
}

function parseResults(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const p = raw.replace(/^﻿/, '').split('\t');
    if (p[0] === 'PD' && p[1] && p[2]) out.push({ id: p[1], status: p[2], detail: p.slice(3).join(' ') });
  }
  return out;
}

module.exports = {
  q, prelude, settingsScript, settingParts, hasPart, broadcastScript, parseUndo, isAdminEntry, undoScript,
  bloatListScript, bloatPresent, bloatRemoveScript, disksScript, protectedLetters, diskLock, cleanLabel, formatScript,
  programsScript, hardwareScript, gpuVendors, windowsUpdatesScript, wuOptionsScript, wuInstallScript, protectScript, accountScript, goodAccountName, explorerScript, encode, elevateScript, parseResults, CU, LM
};
