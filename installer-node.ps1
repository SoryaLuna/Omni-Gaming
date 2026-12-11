# Omni Gaming - installe une copie portable de Node.js (derniere version LTS officielle) dans le dossier indique.
# Sans droits administrateur, rien n'est installe dans Windows : le dossier peut simplement etre supprime pour tout retirer.
# Le fichier est telecharge depuis nodejs.org et son empreinte SHA-256 est comparee a celle publiee par nodejs.org avant tout usage.
param(
  [Parameter(Mandatory = $true)][string]$Dest,
  [string]$Arch = 'x64'
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'https://nodejs.org/dist'
$id = [Guid]::NewGuid().ToString('N')
$work = Join-Path ([IO.Path]::GetTempPath()) ('omni-node-' + $id)
$stage = $Dest + '.tmp-' + $id
$code = 0
try {
  if ($Arch -ne 'x64' -and $Arch -ne 'arm64') { throw ('Architecture non prise en charge : ' + $Arch) }
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
  New-Item -ItemType Directory -Path $work -Force | Out-Null

  Write-Host '  Recherche de la derniere version LTS de Node.js...'
  $index = Invoke-RestMethod -Uri ($base + '/index.json') -TimeoutSec 60
  $flag = 'win-' + $Arch + '-zip'
  $pick = $null
  foreach ($v in $index) {
    if ($v.lts -and ($v.files -contains $flag)) { $pick = $v; break }
  }
  if (-not $pick) { throw 'Aucune version LTS trouvee.' }
  $ver = [string]$pick.version
  if ($ver -notmatch '^v\d+\.\d+\.\d+$') { throw ('Numero de version inattendu : ' + $ver) }
  $name = 'node-' + $ver + '-win-' + $Arch + '.zip'
  $zip = Join-Path $work $name

  Write-Host ('  Telechargement de Node.js ' + $ver + ' (environ 30 Mo)...')
  Invoke-WebRequest -Uri ($base + '/' + $ver + '/' + $name) -OutFile $zip -TimeoutSec 900 -UseBasicParsing

  Write-Host '  Verification de l''empreinte SHA-256...'
  $sums = (Invoke-WebRequest -Uri ($base + '/' + $ver + '/SHASUMS256.txt') -TimeoutSec 60 -UseBasicParsing).Content
  if ($sums -is [byte[]]) { $sums = [Text.Encoding]::ASCII.GetString($sums) }
  $expected = $null
  foreach ($line in ($sums -split "`n")) {
    $parts = $line.Trim() -split '\s+'
    if ($parts.Count -ge 2 -and $parts[1] -eq $name) { $expected = $parts[0].ToLower(); break }
  }
  if (-not $expected -or $expected -notmatch '^[0-9a-f]{64}$') { throw 'Empreinte officielle introuvable.' }
  $actual = (Get-FileHash -Path $zip -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $expected) { throw 'Le fichier telecharge est corrompu (empreinte differente). Rien n''a ete installe.' }

  Write-Host '  Installation (une minute environ)...'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage)
  $inner = Join-Path $stage ('node-' + $ver + '-win-' + $Arch)
  if (-not (Test-Path (Join-Path $inner 'node.exe'))) { throw 'Archive inattendue (node.exe absent).' }
  if (Test-Path $Dest) { Remove-Item -Path $Dest -Recurse -Force }
  Move-Item -Path $inner -Destination $Dest
  $shown = (& (Join-Path $Dest 'node.exe') --version) 2>&1
  if (([string]$shown) -notmatch '^v\d+\.') { throw 'Node.js ne demarre pas apres l''installation.' }
  Write-Host ('  Node.js ' + $shown + ' est pret.')
} catch {
  Write-Host ''
  Write-Host ('  Installation automatique impossible : ' + $_.Exception.Message)
  $code = 1
} finally {
  foreach ($p in @($work, $stage)) {
    try { if (Test-Path $p) { Remove-Item -Path $p -Recurse -Force -ErrorAction SilentlyContinue } } catch { }
  }
}
exit $code
