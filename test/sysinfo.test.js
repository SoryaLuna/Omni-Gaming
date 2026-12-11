'use strict';
const test = require('node:test');
const assert = require('node:assert');
const sysinfo = require('../src/core/sysinfo');

const FAKE = {
  os: { Caption: 'Microsoft Windows 11 Famille', Version: '10.0.26100', BuildNumber: '26100', OSArchitecture: '64-bit' },
  cpu: [{ Name: 'AMD Ryzen(R) 7 5800X  8-Core Processor', NumberOfCores: 8, NumberOfLogicalProcessors: 16, MaxClockSpeed: 3800 }],
  gpu: [
    { Name: 'NVIDIA GeForce RTX 3070', AdapterRAM: 4293918720, DriverVersion: '31.0.15.5222', CurrentHorizontalResolution: 2560, CurrentVerticalResolution: 1440, CurrentRefreshRate: 144 },
    { Name: 'Microsoft Basic Display Adapter', AdapterRAM: 0 },
    { Name: 'Parsec Virtual Display Adapter' }
  ],
  // DDR5 : les barrettes se présentent à 4800 (JEDEC) mais tournent à 6000 grâce au profil XMP / EXPO
  mem: [{ Capacity: 17179869184, Speed: 4800, ConfiguredClockSpeed: 6000, SMBIOSMemoryType: 34 }, { Capacity: 17179869184, Speed: 4800, ConfiguredClockSpeed: 6000, SMBIOSMemoryType: 34 }],
  board: { Manufacturer: 'ASUSTeK', Product: 'TUF GAMING B550-PLUS' },
  // la vraie mémoire (8 Go) est dans le registre du pilote ; AdapterRAM est plafonné à 4 Go
  vram: [{ Name: 'NVIDIA GeForce RTX 3070', Bytes: 8589934592 }],
  smi: []
};

const encoded = (args) => Buffer.from(args[args.length - 1], 'base64').toString('utf16le');

test('Windows : lecture de la configuration, cartes virtuelles ignorées, rien de personnel', async () => {
  let script = '';
  const info = await sysinfo.collect({
    platform: 'win32',
    exec: async (file, args) => { script = encoded(args); return { code: 0, stderr: '', stdout: JSON.stringify(FAKE) }; },
    screens: [{ width: 2560, height: 1440, scale: 1.25 }],
    app: { version: '0.11.0', electron: '45.0.0', chrome: '140.0.0' },
    osModule: { totalmem: () => 34359738368, freemem: () => 1, cpus: () => [{ model: 'x', speed: 1 }], release: () => '10.0.26100', arch: () => 'x64' }
  });
  assert.ok(/Get-CimInstance Win32_Processor/.test(script));
  assert.ok(!/ComputerName|UserName|SerialNumber|MACAddress|IPAddress/i.test(script), 'aucune donnée personnelle demandée');
  assert.ok(!/Set-|Remove-|New-Item|Start-Process/i.test(script.replace(/New-Object/g, '')), 'lecture seule');
  assert.strictEqual(info.os.name, 'Microsoft Windows 11 Famille');
  assert.strictEqual(info.cpu.name, 'AMD Ryzen 7 5800X 8-Core Processor');
  assert.deepStrictEqual([info.cpu.cores, info.cpu.threads], [8, 16]);
  assert.deepStrictEqual(info.gpus.map(g => g.name), ['NVIDIA GeForce RTX 3070']);
  assert.strictEqual(info.gpus[0].vramBytes, 8589934592, 'la mémoire vidéo vient du registre, pas d\'AdapterRAM (plafonné à 4 Go)');
  assert.strictEqual(info.gpus[0].resolution, '2560×1440');
  assert.deepStrictEqual([info.memory.sticks, info.memory.installedBytes, info.memory.speed, info.memory.ratedSpeed, info.memory.type, info.memory.profile], [2, 34359738368, 6000, 4800, 'DDR5', 'actif']);
  assert.strictEqual(info.board, 'ASUSTeK TUF GAMING B550-PLUS');
  const t = sysinfo.toText(info);
  assert.ok(/Processeur : AMD Ryzen 7 5800X/.test(t) && /Mémoire : 32 Go · DDR5-6000 \(profil XMP \/ EXPO actif\)/.test(t) && /Écran 1 : 2560×1440 \(échelle 125 %\)/.test(t) && /Carte graphique : NVIDIA GeForce RTX 3070, 8,0 Go/.test(t), t);
  assert.ok(/Omni Gaming 0\.11\.0/.test(t));
});

test('mémoire vidéo : nvidia-smi d\'abord, puis le registre, puis AdapterRAM seulement s\'il n\'est pas plafonné', () => {
  const W = n => ({ Name: n, AdapterRAM: 4293918720 });
  const smi = sysinfo.parseWindows({ gpu: [W('NVIDIA GeForce RTX 4090')], smi: [{ Name: 'NVIDIA GeForce RTX 4090', MiB: 24564 }], vram: [{ Name: 'NVIDIA GeForce RTX 4090', Bytes: 1 }] });
  assert.strictEqual(smi.gpus[0].vramBytes, 24564 * 1048576);
  const reg = sysinfo.parseWindows({ gpu: [W('AMD Radeon RX 7900 XTX')], vram: [{ Name: 'AMD Radeon RX 7900 XTX', Bytes: 25753026560 }] });
  assert.strictEqual(reg.gpus[0].vramBytes, 25753026560);
  const small = sysinfo.parseWindows({ gpu: [{ Name: 'Intel(R) UHD Graphics 630', AdapterRAM: 1073741824 }] });
  assert.strictEqual(small.gpus[0].vramBytes, 1073741824, 'une petite valeur non plafonnée est fiable');
  const capped = sysinfo.parseWindows({ gpu: [W('Carte inconnue')] });
  assert.strictEqual(capped.gpus[0].vramBytes, 0);
  assert.strictEqual(capped.gpus[0].vramSource, 'plafonne');
  assert.match(sysinfo.toText({ os: {}, cpu: null, memory: {}, gpus: capped.gpus, screens: [], app: {} }), /Carte inconnue, 4 Go ou plus/);
  // deux cartes : chacune garde sa mémoire
  const two = sysinfo.parseWindows({ gpu: [W('NVIDIA GeForce RTX 3070'), { Name: 'AMD Radeon(TM) Graphics', AdapterRAM: 536870912 }], vram: [{ Name: 'NVIDIA GeForce RTX 3070', Bytes: 8589934592 }] });
  assert.deepStrictEqual(two.gpus.map(g => g.vramBytes), [8589934592, 536870912]);
});

test('RAM : vitesse réellement utilisée (XMP / EXPO) comparée à celle annoncée par les barrettes', () => {
  const m = (type, rated, running) => sysinfo.parseWindows({ mem: [{ Capacity: 8589934592, Speed: rated, ConfiguredClockSpeed: running, SMBIOSMemoryType: type }] }).memory;
  assert.deepStrictEqual([m(34, 4800, 6000).speed, m(34, 4800, 6000).profile, m(34, 4800, 6000).type], [6000, 'actif', 'DDR5']);
  assert.strictEqual(m(34, 6000, 4800).profile, 'inactif');
  assert.strictEqual(m(34, 4800, 4800).profile, '', 'vitesse de base : rien à signaler');
  assert.strictEqual(m(26, 3600, 3600).profile, 'probable', 'DDR4-3600 dépasse la norme JEDEC (3200) : profil probablement actif');
  assert.strictEqual(m(26, 3200, 3200).profile, '');
  assert.strictEqual(sysinfo.parseWindows({ mem: [{ Capacity: 8589934592, Speed: 2666 }] }).memory.speed, 2666, 'sans ConfiguredClockSpeed : on garde Speed');
  assert.match(sysinfo.ramLabel(m(34, 6000, 4800)), /DDR5-4800 \(les barrettes sont prévues pour 6000/);
  assert.strictEqual(sysinfo.ramLabel({}), '');
});

test('PowerShell en échec ou ailleurs que Windows : on affiche ce qu\'on sait et on le dit', async () => {
  const sys = { totalmem: () => 8589934592, freemem: () => 1, cpus: () => [{ model: 'Intel(R) Core(TM) i5', speed: 2400 }, { model: 'Intel(R) Core(TM) i5', speed: 2400 }], release: () => '6.5.0', arch: () => 'x64' };
  const bad = await sysinfo.collect({ platform: 'win32', exec: async () => ({ code: 1, stderr: 'refusé', stdout: '' }), osModule: sys });
  assert.strictEqual(bad.cpu.name, 'Intel Core i5');
  assert.strictEqual(bad.cpu.threads, 2);
  assert.strictEqual(bad.memory.totalBytes, 8589934592);
  assert.ok(bad.notes.length === 1 && /n'ont pas pu être lus/.test(bad.notes[0]));
  const lin = await sysinfo.collect({ platform: 'linux', osModule: sys });
  assert.strictEqual(lin.os.name, 'Linux');
  assert.ok(/seuls le processeur/.test(lin.notes[0]));
  assert.ok(/Mémoire : 8,0 Go/.test(sysinfo.toText(lin)));
});

test('la copie de la configuration indique l\'écran de la fenêtre et la synchronisation verticale', () => {
  const t = sysinfo.toText({ os: {}, cpu: null, memory: {}, gpus: [], screens: [], app: { gpu: 'composition matérielle', vsyncOff: true, windowScreen: { index: 2, count: 3, width: 1920, height: 1080, hz: 240 } } });
  assert.match(t, /synchronisation verticale désactivée/);
  assert.match(t, /écran 2 sur 3 \(1920×1080, 240 Hz\)/);
});

test('texte copié : échelle de l\'interface (repère, proportions, page virtuelle)', () => {
  const base = { os: { name: 'Windows 11' }, cpu: null, memory: { totalBytes: 1, installedBytes: 1 }, gpus: [], screens: [], board: null, app: { version: '0.19.0', electron: '45', chrome: '140', uiScale: { zoom: 1.33, tier: '1440p', tierLabel: '1440p (QHD)', aspect: '21/9', aspectLabel: '21/9', pref: 'auto', virtual: { width: 2586, height: 1083 } } } };
  const txt = sysinfo.toText(base);
  assert.match(txt, /Échelle de l'interface : ×1,33 \(repère 1440p \(QHD\), 21\/9\) — page de 2586×1083/);
  base.app.uiScale.pref = 'large';
  assert.match(sysinfo.toText(base), /réglage « large »/);
  delete base.app.uiScale;
  assert.doesNotMatch(sysinfo.toText(base), /Échelle de l'interface/);
});

// ---------- 0.27.0 : détection plus complète ----------

test('0.27 : modèle de l\'ordinateur, boîtier, emplacements mémoire, disques (type), version de Windows, planification GPU — sans numéro de série', async () => {
  const data = Object.assign({}, FAKE, {
    os: Object.assign({}, FAKE.os), winver: { DisplayVersion: '24H2' },
    sys: { Manufacturer: 'ASUSTeK COMPUTER INC.', Model: 'ROG Strix G16' },
    enc: { ChassisTypes: [10] },
    memArr: [{ MemoryDevices: 4 }],
    disks: [
      { FriendlyName: 'Samsung SSD 990 PRO 1TB', MediaType: 4, BusType: 17, Size: 1000204886016 },
      { FriendlyName: 'WDC WD20EZAZ', MediaType: 'HDD', BusType: 11, Size: 2000398934016 },
      { FriendlyName: 'Clé USB', MediaType: 'Unspecified', BusType: 7, Size: 32000000000 },
      { FriendlyName: 'Sans taille', MediaType: 4, Size: 0 }
    ],
    hags: 2,
    gpu: FAKE.gpu.concat([{ Name: 'Intel(R) UHD Graphics 770', AdapterRAM: 1073741824 }])
  });
  let script = '';
  const info = await sysinfo.collect({
    platform: 'win32', exec: async (f, a) => { script = encoded(a); return { code: 0, stderr: '', stdout: JSON.stringify(data) }; },
    screens: [], app: {}, osModule: { totalmem: () => 1, freemem: () => 1, cpus: () => [{ model: 'x', speed: 1 }], release: () => '10', arch: () => 'x64' }
  });
  assert.ok(/Get-PhysicalDisk/.test(script) && /Win32_ComputerSystem/.test(script) && /HwSchMode/.test(script));
  assert.ok(!/SerialNumber|UniqueId|ComputerName|UserName|MACAddress|IPAddress/i.test(script), 'aucune donnée personnelle demandée');
  assert.ok(!/Set-|Remove-|New-Item|Start-Process/i.test(script.replace(/New-Object/g, '')), 'lecture seule');
  assert.deepStrictEqual(info.machine, { model: 'ASUSTeK COMPUTER INC. ROG Strix G16', kind: 'portable' });
  assert.strictEqual(info.os.display, '24H2');
  assert.strictEqual(info.memory.slots, 4);
  assert.deepStrictEqual(info.disks.map(d => [d.name, d.kind]), [['Samsung SSD 990 PRO 1TB', 'SSD NVMe'], ['WDC WD20EZAZ', 'disque dur'], ['Clé USB', 'disque USB']]);
  assert.strictEqual(info.hags, true);
  assert.deepStrictEqual(info.gpus.map(g => [g.name, g.integrated]), [['NVIDIA GeForce RTX 3070', false], ['Intel UHD Graphics 770', true]]);
  const t = sysinfo.toText(info);
  for (const re of [/Ordinateur : ASUSTeK COMPUTER INC\. ROG Strix G16 \(PC portable\)/, /Disque : Samsung SSD 990 PRO 1TB \(SSD NVMe\)/, /2 barrette\(s\) sur 4 emplacement\(s\)/, /Carte graphique \(intégrée\) : Intel UHD Graphics 770/, /Planification GPU accélérée par le matériel : activée/, /24H2/]) assert.match(t, re);
});

test('0.27 : boîtier fixe, valeurs absentes ou étranges, modèle générique du BIOS ignoré', () => {
  const w = sysinfo.parseWindows({ enc: { ChassisTypes: 3 }, sys: { Manufacturer: 'To be filled by O.E.M.', Model: 'To be filled by O.E.M.' }, hags: 1, disks: null, memArr: null, winver: null });
  assert.strictEqual(w.machine.kind, 'fixe');
  assert.strictEqual(w.machine.model, '', 'le texte par défaut de certaines cartes mères n\'est pas un modèle');
  assert.strictEqual(w.hags, false);
  assert.deepStrictEqual(w.disks, []);
  assert.strictEqual(w.memory.slots, 0);
  const none = sysinfo.parseWindows({});
  assert.deepStrictEqual([none.machine.kind, none.hags, none.os.display], ['', null, '']);
});
