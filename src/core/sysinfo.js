'use strict';
// Configuration du PC, pour la page « Système ». LECTURE SEULE : rien n'est modifié.
// Windows : un seul appel PowerShell (Get-CimInstance). Linux (1.2.17) : core/sysinfo-linux.js. Ailleurs : ce que Node sait lire.
// Volontairement absents : nom de l'ordinateur, nom d'utilisateur, numéros de série, adresses réseau.

const os = require('os');
const { runPowerShell } = require('./scan');
const linux = require('./sysinfo-linux');

const SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '$os = Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, OSArchitecture',
  '$cpu = Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed',
  '$gpu = Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM, DriverVersion, CurrentHorizontalResolution, CurrentVerticalResolution, CurrentRefreshRate',
  // Win32_PhysicalMemory.Speed = vitesse annoncée par la barrette ; ConfiguredClockSpeed = vitesse réellement utilisée (XMP / EXPO compris).
  '$mem = Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity, Speed, ConfiguredClockSpeed, SMBIOSMemoryType, MemoryType',
  '$board = Get-CimInstance Win32_BaseBoard | Select-Object Manufacturer, Product',
  // AdapterRAM est plafonné à 4 Go par Windows : on lit la vraie mémoire vidéo (64 bits) dans le registre des pilotes d'affichage,
  // et, pour NVIDIA, auprès de nvidia-smi s'il est présent (lecture seule dans les deux cas).
  "$vram = @(); $cls = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'",
  "foreach ($k in (Get-ChildItem $cls)) { if ($k.PSChildName -notmatch '^\\d{4}$') { continue }; $p = Get-ItemProperty $k.PSPath; $m = $p.'HardwareInformation.qwMemorySize'; if ($null -eq $m) { $m = $p.'HardwareInformation.MemorySize' }; if ($m -is [byte[]]) { $b = New-Object byte[] 8; [Array]::Copy($m, $b, [Math]::Min(8, $m.Length)); $m = [BitConverter]::ToUInt64($b, 0) }; if ($p.DriverDesc -and $m) { $vram += [pscustomobject]@{ Name = [string]$p.DriverDesc; Bytes = [double]$m } } }",
  '$smi = @()',
  'foreach ($c in @("$env:SystemRoot\\System32\\nvidia-smi.exe", "$env:ProgramFiles\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe")) { if (Test-Path $c) { foreach ($l in (& $c --query-gpu=name,memory.total --format=csv,noheader,nounits 2>$null)) { $f = ([string]$l) -split \',\'; if ($f.Count -ge 2) { $smi += [pscustomobject]@{ Name = $f[0].Trim(); MiB = [double]($f[1].Trim()) } } }; break } }',
  // 0.27 : modèle de l'ordinateur et type de boîtier, emplacements mémoire, disques (type et capacité, jamais le numéro de série), version de Windows,
  // planification GPU matérielle. Tout en lecture seule ; chaque ligne est indépendante (une qui échoue n'empêche pas les autres).
  '$sys = Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer, Model',
  '$enc = Get-CimInstance Win32_SystemEnclosure | Select-Object ChassisTypes',
  '$arr = Get-CimInstance Win32_PhysicalMemoryArray | Select-Object MemoryDevices',
  '$disk = Get-PhysicalDisk | Select-Object FriendlyName, MediaType, BusType, Size',
  "$wv = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' | Select-Object DisplayVersion",
  "$hags = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers').HwSchMode",
  '[ordered]@{ os = $os; cpu = @($cpu); gpu = @($gpu); mem = @($mem); board = $board; vram = @($vram); smi = @($smi); sys = $sys; enc = $enc; memArr = @($arr); disks = @($disk); winver = $wv; hags = $hags } | ConvertTo-Json -Depth 4 -Compress'
].join('\n');

const asArray = v => (Array.isArray(v) ? v : (v && typeof v === 'object' ? [v] : []));
const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const text = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

// Nettoie le nom commercial d'un composant (« (R) », « (TM) », espaces en trop).
function cleanName(s) {
  return text(s).replace(/\((R|TM|tm|r)\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

// Les cartes « virtuelles » (bureau à distance, pilote d'affichage de base) ne sont pas de vraies cartes graphiques.
const VIRTUAL_GPU = /microsoft basic|remote desktop|virtual|parsec|displaylink|citrix|vnc/i;

// Windows plafonne AdapterRAM à 4 Go (32 bits) : une valeur proche de 4 294 967 295 ne veut rien dire.
const ADAPTER_RAM_CAP = 4293918720;
const norm = s => cleanName(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sameGpu = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

// Mémoire vidéo : nvidia-smi (NVIDIA) > registre du pilote (64 bits) > AdapterRAM seulement s'il n'est pas plafonné.
function gpuMemory(name, adapterRam, data) {
  const smi = asArray(data.smi).find(x => sameGpu(x.Name, name));
  if (smi && num(smi.MiB)) return { bytes: Math.round(num(smi.MiB) * 1048576), source: 'nvidia-smi' };
  const reg = asArray(data.vram).find(x => sameGpu(x.Name, name) && num(x.Bytes));
  if (reg && num(reg.Bytes)) return { bytes: Math.round(num(reg.Bytes)), source: 'registre' };
  const a = num(adapterRam);
  if (a > 0 && a < ADAPTER_RAM_CAP) return { bytes: a, source: 'adapter' };
  return { bytes: 0, source: a >= ADAPTER_RAM_CAP ? 'plafonne' : '' };
}

// DDR4 / DDR5 d'après le type SMBIOS (26 = DDR4, 34 = DDR5) ; à défaut le type WMI (24 = DDR3).
function ramType(m) {
  const t = num(m.SMBIOSMemoryType) || num(m.MemoryType);
  return { 24: 'DDR3', 26: 'DDR4', 34: 'DDR5' }[t] || '';
}

// Windows ne dit pas « XMP actif » : il donne la vitesse annoncée par la barrette (Speed) et celle réellement utilisée
// (ConfiguredClockSpeed). On compare les deux, puis, à défaut, on regarde si la vitesse dépasse celles de la norme JEDEC.
function ramProfile(type, running, rated) {
  if (!running) return '';
  if (rated && running > rated) return 'actif';
  if (rated && running < rated) return 'inactif';
  const jedecMax = { DDR3: 1866, DDR4: 3200, DDR5: 5600 }[type];
  return jedecMax && running > jedecMax ? 'probable' : '';
}

// Disques (0.27) : « SSD NVMe », « SSD » ou « disque dur » d'après le bus et le type de média (nombres ou textes selon la version de Windows).
// BusType 17 = NVMe ; MediaType 3 = disque dur, 4 = SSD, 5 = mémoire de classe stockage.
function diskKind(d) {
  const bus = String(d.BusType == null ? '' : d.BusType).toLowerCase();
  const media = String(d.MediaType == null ? '' : d.MediaType).toLowerCase();
  if (bus === '17' || bus === 'nvme') return 'SSD NVMe';
  if (media === '4' || media === 'ssd') return 'SSD';
  if (media === '3' || media === 'hdd') return 'disque dur';
  if (media === '5' || media === 'scm') return 'SSD';
  if (bus === '7' || bus === 'usb') return 'disque USB';
  return '';
}

// Boîtier : portable ou fixe, d'après les types de châssis SMBIOS.
const CHASSIS_LAPTOP = [8, 9, 10, 11, 12, 14, 18, 21, 30, 31, 32];
const CHASSIS_DESKTOP = [3, 4, 5, 6, 7, 13, 15, 16, 23, 24, 34, 35, 36];
function chassisKind(enc) {
  const raw = enc && enc.ChassisTypes;
  const types = (Array.isArray(raw) ? raw : (raw === undefined || raw === null ? [] : [raw])).map(Number).filter(Number.isFinite);
  if (types.some(t => CHASSIS_LAPTOP.includes(t))) return 'portable';
  if (types.some(t => CHASSIS_DESKTOP.includes(t))) return 'fixe';
  return '';
}

// Carte graphique intégrée au processeur (partage la mémoire de l'ordinateur) : repérée par son nom.
const INTEGRATED_GPU = /\b(uhd|iris|hd graphics|intel\(r\) graphics|intel graphics|radeon(\(tm\))? graphics|radeon (vega|[5-9]\d0m)|vega \d+ graphics)\b/i;

function parseWindows(d) {
  const data = d && typeof d === 'object' ? d : {};
  const o = data.os && typeof data.os === 'object' ? data.os : {};
  const cpus = asArray(data.cpu).map(c => ({
    name: cleanName(c.Name), cores: num(c.NumberOfCores), threads: num(c.NumberOfLogicalProcessors), maxMHz: num(c.MaxClockSpeed)
  })).filter(c => c.name);
  const gpus = asArray(data.gpu).filter(g => g && g.Name && !VIRTUAL_GPU.test(g.Name)).map(g => ({
    name: cleanName(g.Name),
    vramBytes: gpuMemory(g.Name, g.AdapterRAM, data).bytes,
    vramSource: gpuMemory(g.Name, g.AdapterRAM, data).source,
    driver: text(g.DriverVersion),
    integrated: INTEGRATED_GPU.test(String(g.Name || '')),
    resolution: num(g.CurrentHorizontalResolution) && num(g.CurrentVerticalResolution) ? num(g.CurrentHorizontalResolution) + '×' + num(g.CurrentVerticalResolution) : '',
    refreshHz: num(g.CurrentRefreshRate)
  }));
  const sticks = asArray(data.mem).map(m => ({ bytes: num(m.Capacity), rated: num(m.Speed), running: num(m.ConfiguredClockSpeed) || num(m.Speed), type: ramType(m) })).filter(m => m.bytes);
  const running = sticks.reduce((n, s) => Math.max(n, s.running), 0);
  const rated = sticks.reduce((n, s) => Math.max(n, s.rated), 0);
  const type = (sticks.find(s => s.type) || {}).type || '';
  const board = data.board && typeof data.board === 'object' ? [text(data.board.Manufacturer), text(data.board.Product)].filter(Boolean).join(' ') : '';
  const sysd = data.sys && typeof data.sys === 'object' ? data.sys : {};
  const model = [text(sysd.Manufacturer), text(sysd.Model)].filter(Boolean).join(' ');
  const slots = asArray(data.memArr).reduce((n, a) => n + num(a.MemoryDevices), 0);
  const disks = asArray(data.disks).map(k => ({ name: cleanName(k.FriendlyName), kind: diskKind(k), bytes: num(k.Size) })).filter(k => k.name && k.bytes);
  const wv = data.winver && typeof data.winver === 'object' ? text(data.winver.DisplayVersion) : '';
  const hags = data.hags === 2 || data.hags === '2' ? true : (data.hags === 1 || data.hags === '1' ? false : null);
  return {
    os: { name: text(o.Caption), version: text(o.Version), build: text(o.BuildNumber), arch: text(o.OSArchitecture), display: wv },
    machine: { model: model === 'System manufacturer System Product Name' || /^to be filled|^default string/i.test(model) ? '' : model, kind: chassisKind(data.enc) },
    disks, hags,
    cpu: cpus.length ? cpus[0] : null,
    cpuCount: cpus.length,
    gpus,
    memory: { sticks: sticks.length, slots, speed: running, ratedSpeed: rated, type, profile: ramProfile(type, running, rated), installedBytes: sticks.reduce((n, s) => n + s.bytes, 0) },
    board
  };
}

// deps : { exec, platform, osModule, screens: [{ width, height, scale }], app: { version, electron, chrome, node } }
async function collect(deps) {
  const d = deps || {};
  const platform = d.platform || process.platform;
  const sys = d.osModule || os;
  const out = {
    platform,
    os: { name: '', version: '', build: '', arch: '', display: '' },
    machine: { model: '', kind: '' }, disks: [], hags: null,
    cpu: null, cpuCount: 0, gpus: [],
    memory: { totalBytes: sys.totalmem(), freeBytes: sys.freemem(), sticks: 0, slots: 0, speed: 0, ratedSpeed: 0, type: '', profile: '', installedBytes: 0 },
    board: '',
    screens: Array.isArray(d.screens) ? d.screens : [],
    app: d.app || {},
    notes: []
  };
  const cpus = sys.cpus() || [];
  if (cpus.length) out.cpu = { name: cleanName(cpus[0].model), cores: 0, threads: cpus.length, maxMHz: num(cpus[0].speed) };
  out.os = { name: platform === 'win32' ? 'Windows' : (platform === 'darwin' ? 'macOS' : 'Linux'), version: text(sys.release()), build: '', arch: text(sys.arch ? sys.arch() : process.arch) };
  if (platform === 'win32') {
    const r = await runPowerShell(SCRIPT, d.exec, 40000);
    if (r.ok) {
      const w = parseWindows(r.data);
      if (w.os.name) out.os = w.os;
      if (w.cpu) out.cpu = Object.assign({}, out.cpu, w.cpu);
      out.cpuCount = w.cpuCount;
      out.gpus = w.gpus;
      out.machine = w.machine;
      out.disks = w.disks;
      out.hags = w.hags;
      Object.assign(out.memory, { sticks: w.memory.sticks, slots: w.memory.slots, speed: w.memory.speed, ratedSpeed: w.memory.ratedSpeed, type: w.memory.type, profile: w.memory.profile, installedBytes: w.memory.installedBytes });
      out.board = w.board;
    } else {
      out.notes.push('Les détails (carte graphique, modèle exact du processeur) n\'ont pas pu être lus : ' + r.error);
    }
  } else if (platform === 'linux' && d.linux) {
    const l = await linux.collect(d.linux, { chassisKind, integratedName: INTEGRATED_GPU });
    if (l.distro) out.os.name = l.distro;
    out.machine = { model: l.machine.model, kind: l.machine.kind };
    out.board = l.machine.board;
    out.gpus = l.gpus;
    out.disks = l.disks;
    if (out.cpu && l.cores) { out.cpu.cores = l.cores; out.cpuCount = 1; }
    if (!l.gpus.length) out.notes.push('La carte graphique n\'a pas pu être lue.');
  } else {
    out.notes.push('Sur ce système, seuls le processeur, la mémoire et l\'écran sont lus.');
  }
  return out;
}

// « DDR5-6000 · profil XMP / EXPO actif » : sert à la page Système et au texte copié.
function ramLabel(m) {
  if (!m || !m.speed) return '';
  const name = (m.type ? m.type + '-' : '') + m.speed;
  const note = m.profile === 'actif' ? ' (profil XMP / EXPO actif)'
    : m.profile === 'probable' ? ' (profil XMP / EXPO probablement actif)'
    : m.profile === 'inactif' ? ' (les barrettes sont prévues pour ' + m.ratedSpeed + ' : profil XMP / EXPO peut-être non activé dans le BIOS)'
    : '';
  return ' · ' + name + note;
}

// Texte brut à copier-coller (par exemple pour demander de l'aide) : sans aucune donnée personnelle.
function toText(info) {
  const lines = [];
  const go = b => (b ? (b / 1073741824).toFixed(b >= 10737418240 ? 0 : 1).replace('.', ',') + ' Go' : '');
  lines.push('Système : ' + [info.os.name, info.os.display && info.os.display, info.os.version && (info.platform === 'linux' ? 'noyau ' : 'version ') + info.os.version, info.os.build && 'build ' + info.os.build, info.os.arch].filter(Boolean).join(', '));
  if (info.machine && (info.machine.model || info.machine.kind)) lines.push('Ordinateur : ' + [info.machine.model, info.machine.kind && '(' + (info.machine.kind === 'portable' ? 'PC portable' : 'PC fixe') + ')'].filter(Boolean).join(' '));
  if (info.cpu) lines.push('Processeur : ' + info.cpu.name + (info.cpu.cores ? ' (' + info.cpu.cores + ' cœurs, ' + info.cpu.threads + ' threads)' : ' (' + info.cpu.threads + ' threads)'));
  lines.push('Mémoire : ' + go(info.memory.installedBytes || info.memory.totalBytes) + ramLabel(info.memory) + (info.memory.slots ? ' · ' + info.memory.sticks + ' barrette(s) sur ' + info.memory.slots + ' emplacement(s)' : ''));
  for (const g of info.gpus) lines.push('Carte graphique' + (g.integrated ? ' (intégrée)' : '') + ' : ' + g.name + (g.vramBytes ? ', ' + go(g.vramBytes) : (g.vramSource === 'plafonne' ? ', 4 Go ou plus' : '')) + (g.driver ? ', pilote ' + g.driver : ''));
  for (const k of info.disks || []) lines.push('Disque : ' + k.name + (k.kind ? ' (' + k.kind + ')' : '') + ', ' + go(k.bytes));
  if (info.hags === true || info.hags === false) lines.push('Planification GPU accélérée par le matériel : ' + (info.hags ? 'activée' : 'désactivée'));
  info.screens.forEach((s, i) => lines.push('Écran ' + (i + 1) + ' : ' + s.width + '×' + s.height + (s.scale && s.scale !== 1 ? ' (échelle ' + Math.round(s.scale * 100) + ' %)' : '') + (s.hz > 0 ? ', ' + s.hz + ' Hz' : '')));
  if (info.board) lines.push('Carte mère : ' + info.board);
  if (info.app && info.app.version) lines.push('Omni Gaming ' + info.app.version + (info.app.pack ? ' (' + info.app.pack + ')' : '') + ' — Electron ' + (info.app.electron || '?') + ', Chromium ' + (info.app.chrome || '?'));
  if (info.app && info.app.gpu) lines.push('Affichage de l\'application : ' + info.app.gpu + (info.app.vsyncOff ? ' — synchronisation verticale désactivée' : ''));
  if (info.app && info.app.windowScreen && info.app.windowScreen.index) { const w = info.app.windowScreen; lines.push('Fenêtre de l\'application : écran ' + w.index + (w.count > 1 ? ' sur ' + w.count : '') + ' (' + w.width + '×' + w.height + (w.hz ? ', ' + w.hz + ' Hz' : '') + ')'); }
  if (info.app && info.app.uiScale && info.app.uiScale.zoom) {
    const u = info.app.uiScale;
    lines.push('Échelle de l\'interface : ×' + String(u.zoom).replace('.', ',') + ' (repère ' + (u.tierLabel || u.tier) + ', ' + (u.aspectLabel || u.aspect) + (u.pref && u.pref !== 'auto' ? ', réglage « ' + u.pref + ' »' : '') + ')' + (u.virtual ? ' — page de ' + u.virtual.width + '×' + u.virtual.height : ''));
  }
  return lines.join('\n');
}

module.exports = { collect, parseWindows, toText, cleanName, ramLabel, SCRIPT };
