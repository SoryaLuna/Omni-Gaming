'use strict';
// 1.2.17 : configuration du PC sous Linux, pour la page « Système » (core/sysinfo.js). LECTURE SEULE.
// Tout vient de fichiers du système (/etc/os-release, /sys, /proc) ; « lspci » et « nvidia-smi » ne servent que s'ils sont là.
// Volontairement absents, comme sous Windows : nom de l'ordinateur, nom d'utilisateur, numéros de série, adresses réseau.
// o : { readFile(f), readdir(d), realpath(p), exec(programme, arguments) → { code, stdout }, gpuInfo() → app.getGPUInfo d'Electron }

const { prettyName } = require('./linuxdesktop');

const VENDORS = { '0x10de': 'NVIDIA', '0x1002': 'AMD', '0x8086': 'Intel', '0x1af4': 'Virtio', '0x15ad': 'VMware', '0x80ee': 'VirtualBox', '0x1414': 'Microsoft' };
const RENDERER_OF = { '0x10de': /nvidia|geforce|quadro/i, '0x1002': /\bamd\b|radeon/i, '0x8086': /intel/i };
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software/i;
// Fabricants de cartes mères : ces textes veulent dire « rien d'écrit dans la puce ».
const EMPTY_DMI = /^(to be filled.*|default string|system product name|system manufacturer|system version|not applicable|not specified|o\.?e\.?m\.?|none|invalid|x+|\s*)$/i;

const clean = s => String(s == null ? '' : s).replace(/\((R|TM|tm|r)\)/g, '').replace(/\s+/g, ' ').trim();

// « ANGLE (AMD, AMD Radeon RX 6700 XT (radeonsi, navi22, LLVM 17), OpenGL 4.6) » → « AMD Radeon RX 6700 XT ».
function rendererName(text) {
  let s = String(text || '').trim();
  const angle = /^ANGLE \((.*)\)$/.exec(s);
  if (angle) {
    const parts = [];
    let depth = 0, cur = '';
    for (const ch of angle[1]) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
    }
    parts.push(cur.trim());
    s = parts[1] || parts[0] || '';
  }
  if (SOFTWARE.test(s)) return '';
  s = s.replace(/\s*\([^()]*(radeonsi|radv|LLVM|DRM \d)[^()]*\)\s*$/i, '').replace(/\/PCIe.*$/i, '').replace(/^Mesa\s+/i, '');
  return clean(s).slice(0, 80);
}

// Nom d'après « lspci -mm » : « 03:00.0 "VGA compatible controller" "…" "Navi 22 [Radeon RX 6700 XT]" … »
function lspciName(line, vendor) {
  const fields = String(line || '').match(/"[^"]*"/g);
  if (!fields || fields.length < 3) return '';
  const device = fields[2].slice(1, -1);
  if (!device || /^Device\b/.test(device)) return '';
  const short = /\[([^\]]+)\]\s*$/.exec(device);
  return clean((VENDORS[vendor] || '') + ' ' + (short ? short[1] : device)).slice(0, 80);
}

// Nom d'après la liste « pci.ids » du système.
function pciIdsName(text, vendor, device) {
  const v = vendor.replace(/^0x/, ''), d = device.replace(/^0x/, '');
  let inVendor = false;
  for (const line of String(text || '').split('\n')) {
    if (!line || line[0] === '#') continue;
    if (line[0] !== '\t') { if (inVendor) break; inVendor = line.startsWith(v + ' '); continue; }
    if (inVendor && line[1] !== '\t' && line.slice(1, 5) === d) {
      const name = line.slice(5).trim();
      const short = /\[([^\]]+)\]\s*$/.exec(name);
      return clean((VENDORS[vendor] || '') + ' ' + (short ? short[1] : name)).slice(0, 80);
    }
  }
  return '';
}

const PCI_IDS = ['/usr/share/hwdata/pci.ids', '/usr/share/misc/pci.ids', '/run/current-system/sw/share/hwdata/pci.ids', '/usr/share/pci.ids'];

async function readGpus(o, read, readdir, integratedName) {
  const cards = (await readdir('/sys/class/drm')).filter(n => /^card\d+$/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const found = [];
  for (const c of cards.slice(0, 8)) {
    const dir = '/sys/class/drm/' + c + '/device/';
    const vendor = (await read(dir + 'vendor')).toLowerCase();
    if (!/^0x[0-9a-f]{4}$/.test(vendor)) continue;                  // écran virtuel, affichage de secours…
    const uevent = await read(dir + 'uevent');
    found.push({
      vendor, device: (await read(dir + 'device')).toLowerCase(),
      driver: (/^DRIVER=(.+)$/m.exec(uevent) || [])[1] || '',
      slot: (/^PCI_SLOT_NAME=([0-9a-fA-F:.]+)$/m.exec(uevent) || [])[1] || '',
      vram: Number(await read(dir + 'mem_info_vram_total')) || 0
    });
  }
  if (!found.length) return [];

  let renderer = '';
  try {
    // Quatre secondes au plus : la page ne doit pas rester vide si l'affichage ne répond pas.
    let timer = null;
    const info = o.gpuInfo ? await Promise.race([o.gpuInfo(), new Promise(resolve => { timer = setTimeout(() => resolve(null), 4000); })]) : null;
    clearTimeout(timer);
    renderer = String((info && info.auxAttributes && info.auxAttributes.glRenderer) || '');
  } catch (e) { renderer = ''; }

  let smi = [], nvidiaDriver = '';
  if (found.some(g => g.vendor === '0x10de')) {
    try {
      const r = await o.exec('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
      if (r && r.code === 0) smi = r.stdout.split('\n').map(l => l.split(',')).filter(f => f.length >= 2).map(f => ({ name: clean(f[0]), bytes: Math.round((Number(f[1].trim()) || 0) * 1048576) }));
    } catch (e) { smi = []; }
    nvidiaDriver = (/Kernel Module[^0-9]*([0-9]+\.[0-9.]+)/.exec(await read('/proc/driver/nvidia/version')) || [])[1] || '';
  }

  let ids = null;
  const out = [];
  let nvidiaSeen = 0;
  for (const g of found) {
    let name = '';
    if (g.vendor === '0x10de' && g.slot) name = clean((/^Model:\s*(.+)$/m.exec(await read('/proc/driver/nvidia/gpus/' + g.slot + '/information')) || [])[1] || '');
    // Le nom donné par l'affichage d'Omni est le plus parlant, quand une seule carte de ce fabricant existe.
    if (!name && RENDERER_OF[g.vendor] && RENDERER_OF[g.vendor].test(renderer) && found.filter(x => x.vendor === g.vendor).length === 1) name = rendererName(renderer);
    const card = g.vendor === '0x10de' ? smi[nvidiaSeen++] : null;
    if (!name && card) name = card.name;
    if (!name && g.slot) {
      try { const r = await o.exec('lspci', ['-mm', '-s', g.slot]); if (r && r.code === 0) name = lspciName(r.stdout.split('\n')[0], g.vendor); } catch (e) { /* lspci absent */ }
    }
    if (!name) {
      if (ids === null) { ids = ''; for (const f of PCI_IDS) { ids = await read(f); if (ids) break; } }
      name = pciIdsName(ids, g.vendor, g.device);
    }
    if (!name) name = (VENDORS[g.vendor] || g.vendor) + ' (' + g.device + ')';
    const integrated = integratedName.test(name) || (g.vendor === '0x8086' && !/\barc\b/i.test(name));
    const bytes = integrated ? 0 : (card && card.bytes) || g.vram;
    const driver = g.driver === 'nvidia' && nvidiaDriver ? 'nvidia ' + nvidiaDriver : g.driver;
    out.push({ name, vramBytes: bytes, vramSource: bytes ? 'linux' : '', driver, integrated, resolution: '', refreshHz: 0 });
  }
  return out;
}

async function readDisks(o, read, readdir) {
  const names = (await readdir('/sys/block')).filter(n => !/^(loop|ram|zram|dm-|md|sr|fd|zd|nbd)/.test(n)).sort();
  const out = [];
  for (const n of names.slice(0, 24)) {
    const dir = '/sys/block/' + n + '/';
    const bytes = (Number(await read(dir + 'size')) || 0) * 512;
    if (bytes < 1024 * 1024 * 1024) continue;
    const model = clean((await read(dir + 'device/model')) || (await read(dir + 'device/name')));
    let real = '';
    try { real = String(await o.realpath('/sys/block/' + n)); } catch (e) { real = ''; }
    let kind = '';
    if (/\/usb\d/.test(real)) kind = 'disque USB';
    else if (n.startsWith('nvme')) kind = 'SSD NVMe';
    else if (!n.startsWith('mmcblk')) {
      const spin = await read(dir + 'queue/rotational');
      kind = spin === '1' ? 'disque dur' : spin === '0' ? 'SSD' : '';
    }
    out.push({ name: model || n, kind, bytes });
  }
  return out;
}

// Modèle de l'ordinateur et carte mère, tels que le fabricant les a écrits.
async function readMachine(read, chassisKind) {
  const dmi = async k => { const v = clean(await read('/sys/class/dmi/id/' + k)); return EMPTY_DMI.test(v) ? '' : v; };
  const vendor = await dmi('sys_vendor');
  // Lenovo met le nom commercial dans « version » et un code dans « name ».
  const named = /lenovo/i.test(vendor) ? await dmi('product_version') : '';
  const product = named || await dmi('product_name');
  const chassis = Number(await read('/sys/class/dmi/id/chassis_type'));
  return {
    model: product ? [vendor, product].filter(Boolean).join(' ') : '',
    kind: chassisKind({ ChassisTypes: chassis ? [chassis] : [] }),
    board: [await dmi('board_vendor'), await dmi('board_name')].filter(Boolean).join(' ')
  };
}

// Nombre de cœurs réels, d'après /proc/cpuinfo (0 si le système ne le dit pas).
function coreCount(text) {
  const seen = new Set();
  for (const block of String(text || '').split(/\n\s*\n/)) {
    const p = /^physical id\s*:\s*(\d+)/m.exec(block), c = /^core id\s*:\s*(\d+)/m.exec(block);
    if (p && c) seen.add(p[1] + ':' + c[1]);
  }
  return seen.size;
}

// helpers : { chassisKind, integratedName } (repris de core/sysinfo.js, pour juger pareil sous Windows et Linux)
async function collect(o, helpers) {
  const read = async f => { try { return String(await o.readFile(f)).trim(); } catch (e) { return ''; } };
  const readdir = async d => { try { return (await o.readdir(d)).map(String); } catch (e) { return []; } };
  const safe = async (fn, fallback) => { try { return await fn(); } catch (e) { return fallback; } };

  let distro = '';
  for (const f of ['/etc/os-release', '/usr/lib/os-release']) {
    distro = prettyName(await read(f));
    if (distro) break;
  }
  return {
    distro,
    machine: await safe(() => readMachine(read, helpers.chassisKind), { model: '', kind: '', board: '' }),
    cores: coreCount(await read('/proc/cpuinfo')),
    gpus: await safe(() => readGpus(o, read, readdir, helpers.integratedName), []),
    disks: await safe(() => readDisks(o, read, readdir), [])
  };
}

module.exports = { collect, rendererName, lspciName, pciIdsName, coreCount };
