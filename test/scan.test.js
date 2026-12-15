'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const scan = require('../src/core/scan');

// Faux système de fichiers : { 'c:\\dossier': { dir: true }, 'c:\\fichier.txt': 'texte' | Buffer }
function fakeFs(files) {
  const map = new Map(Object.entries(files).map(([k, v]) => [path.win32.normalize(k).toLowerCase().replace(/\\+$/, ''), v]));
  const names = new Map(Object.keys(files).map(k => [path.win32.normalize(k).toLowerCase().replace(/\\+$/, ''), path.win32.basename(k)]));
  const key = p => path.win32.normalize(p).toLowerCase().replace(/\\+$/, '');
  const dirOf = p => key(path.win32.dirname(p));
  return {
    async access(p) { if (!map.has(key(p))) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); },
    async readFile(p) {
      const v = map.get(key(p));
      if (v === undefined || (v && v.dir)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8');
    },
    async readdir(p) {
      const k = key(p);
      if (!map.has(k) || !(map.get(k) && map.get(k).dir)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      const out = [];
      for (const [fk, v] of map) {
        if (fk !== k && dirOf(fk) === k) out.push({ name: names.get(fk), isDirectory: () => !!(v && v.dir) });
      }
      return out;
    }
  };
}
const D = { dir: true };
const sub = (name, values) => ({ name, values });

const REG = {
  gog: [{ path: 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', values: {}, subkeys: [
    sub('1207658730', { gameID: '1207658730', gameName: 'Duke Nukem 3D: Atomic Edition', path: 'D:\\GOG Games\\Duke Nukem 3D\\', exe: 'x' }),
    sub('1435827232', { gameName: 'Ultimate Doom', path: 'D:\\GOG Games\\Ultimate Doom' }),
    sub('999', { gameName: 'Jeu disparu', path: 'D:\\GOG Games\\Disparu' }),
    sub('abc', { gameName: 'Pas un jeu', path: 'D:\\x' })
  ] }],
  galaxy: { path: 'GalaxyClient', values: { clientExecutable: 'GalaxyClient.exe' }, subkeys: [] },
  galaxyPaths: { path: 'paths', values: { client: 'C:\\Program Files (x86)\\GOG Galaxy' }, subkeys: [] },
  ubisoft: [{ path: 'Installs', values: {}, subkeys: [
    sub('3539', { InstallDir: 'C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Far Cry 5\\' }),
    sub('8', { InstallDir: 'D:\\Ubi\\Absent' })
  ] }],
  ubisoftNames: [sub('Uplay Install 3539', { DisplayName: 'Far Cry® 5' }), sub('Uplay Install 1', { DisplayName: 'Autre' })],
  blizzard: [
    sub('World of Warcraft', { DisplayName: 'World of Warcraft', Publisher: 'Blizzard Entertainment', InstallLocation: 'C:\\Program Files (x86)\\World of Warcraft' }),
    sub('Diablo III', { DisplayName: 'Diablo III', Publisher: 'Blizzard Entertainment', InstallLocation: 'D:\\Blizzard\\Diablo III' }),
    sub('Battle.net', { DisplayName: 'Battle.net', Publisher: 'Blizzard Entertainment', InstallLocation: 'C:\\Program Files (x86)\\Battle.net' }),
    sub('Inconnu', { DisplayName: 'Jeu Blizzard futur', Publisher: 'Blizzard Entertainment', InstallLocation: 'D:\\Blizzard\\Futur' })
  ],
  // EA : un jeu dans un dossier non habituel (trouvé seulement par le registre), un doublon du dossier habituel, un sans dossier
  ea: [{ path: 'EA Games', values: {}, subkeys: [
    sub('Mass Effect', { 'Install Dir': 'E:\\Mes jeux\\Mass Effect\\', DisplayName: 'Mass Effect Legendary' }),
    sub('Battlefield 2042', { 'Install Dir': 'C:\\Program Files\\EA Games\\Battlefield 2042' }),
    sub('Sans dossier', { Version: '1' })
  ] }],
  rockstar: [{ path: 'Rockstar Games', values: {}, subkeys: [
    sub('Grand Theft Auto V', { InstallFolder: 'D:\\Rockstar\\GTAV\\' }),
    sub('Max Payne 3', { InstallFolder: 'D:\\Rockstar\\MP3' }),
    sub('Red Dead Redemption 2', { InstallFolder: 'D:\\Rockstar\\Disparu' }),
    sub('Launcher', { InstallFolder: 'C:\\Program Files\\Rockstar Games\\Launcher' }),
    sub('Social Club', { InstallFolder: 'C:\\Program Files\\Rockstar Games\\Social Club' })
  ] }]
};

const FILES = {
  'c:\\': D, 'd:\\': D,
  'c:\\program files (x86)\\gog galaxy\\galaxyclient.exe': 'exe',
  'd:\\gog games': D, 'd:\\gog games\\duke nukem 3d': D, 'd:\\gog games\\ultimate doom': D,
  'd:\\gog games\\ultimate doom\\goggame-1435827232.info': JSON.stringify({ gameId: '1435827232', name: 'Ultimate Doom (info)', playTasks: [{ isPrimary: true, type: 'FileTask', path: 'DOSBOX\\DOSBox.exe', arguments: '-conf x.conf' }] }),
  'c:\\program files (x86)\\ubisoft\\ubisoft game launcher\\games\\far cry 5': D,
  'c:\\program files (x86)\\world of warcraft': D, 'd:\\blizzard\\diablo iii': D, 'd:\\blizzard\\futur': D,
  // EA
  'c:\\program files\\ea games': D, 'C:\\Program Files\\EA Games\\Battlefield 2042': D, 'c:\\program files\\ea games\\battlefield 2042\\__installer': D,
  'c:\\program files\\ea games\\battlefield 2042\\__installer\\installerdata.xml': '<DiPManifest><game><metadata><localeInfo locale="en_US"><title>Battlefield&#8482; 2042</title></localeInfo></metadata><contentIDs><contentID>1234</contentID></contentIDs><runtime><launcher><filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\BF2042\\Install Dir]BF2042.exe</filePath></launcher></runtime></game></DiPManifest>',
  'c:\\program files\\ea games\\battlefield 2042\\bf2042.exe': 'exe',
  'c:\\program files\\ea games\\vide': D,
  'e:\\mes jeux\\mass effect': D, 'e:\\mes jeux\\mass effect\\masseffect.exe': 'exe',
  // Rockstar
  'd:\\rockstar\\gtav': D, 'd:\\rockstar\\gtav\\PlayGTAV.exe': 'exe', 'd:\\rockstar\\gtav\\GTA5.exe': 'exe',
  'd:\\rockstar\\mp3': D, 'd:\\rockstar\\mp3\\MaxPayne3.exe': 'exe',
  // Xbox
  'd:\\.gamingroot': Buffer.concat([Buffer.from('RGBX'), Buffer.from([1, 0, 0, 0]), Buffer.from('\\Jeux Xbox\u0000', 'utf16le')]),
  'd:\\jeux xbox': D, 'd:\\jeux xbox\\forza': D, 'd:\\jeux xbox\\forza\\content': D,
  'd:\\jeux xbox\\forza\\content\\microsoftgame.config': '\ufeff<Game configVersion="1"><Identity Name="Microsoft.624F8B84B80" Publisher="CN=x" Version="1.0.0.0"/><ExecutableList><Executable Name="forza.exe" Id="Game"/></ExecutableList><ShellVisuals DefaultDisplayName="ms-resource:AppName"/></Game>',
  'd:\\jeux xbox\\halo': D, 'd:\\jeux xbox\\halo\\content': D,
  'd:\\jeux xbox\\halo\\content\\microsoftgame.config': '<Game><Identity Name="Microsoft.Halo"/><ExecutableList><Executable Name="halo.exe" Id="HaloApp"/></ExecutableList><ShellVisuals DefaultDisplayName="Halo Infinite"/></Game>'
};

function execFake(opts) {
  const o = opts || {};
  const calls = [];
  const exec = async (file, args) => {
    calls.push([file, args]);
    const script = Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
    if (/Get-AppxPackage/.test(script)) {
      if (o.appxFail) return { code: 1, stdout: '', stderr: 'boom' };
      return { code: 0, stdout: JSON.stringify([{ Name: 'Microsoft.Halo', PackageFamilyName: 'Microsoft.Halo_8wekyb3d8bbwe', InstallLocation: 'D:\\Jeux Xbox\\Halo\\Content' }]), stderr: '' };
    }
    if (o.regFail) return { code: 1, stdout: '', stderr: 'Access denied' };
    return { code: 0, stdout: '\ufeff' + JSON.stringify(REG), stderr: '' };
  };
  return { exec, calls };
}

const baseDeps = (extra) => Object.assign({ platform: 'win32', fs: fakeFs(FILES), env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' }, drives: ['C:\\', 'D:\\'], log: () => {} }, extra || {});

test('scan : le script PowerShell est sain (une seule ligne de commande, pas de guillemets doubles)', () => {
  for (const s of [scan.REGISTRY_SCRIPT, scan.APPX_SCRIPT]) {
    assert.ok(!s.includes('"'), 'pas de guillemets doubles dans le script');
    assert.strictEqual((s.match(/\{/g) || []).length, (s.match(/\}/g) || []).length, 'accolades équilibrées');
    assert.strictEqual((s.match(/\(/g) || []).length, (s.match(/\)/g) || []).length, 'parenthèses équilibrées');
    assert.strictEqual((s.match(/'/g) || []).length % 2, 0, 'apostrophes équilibrées');
  }
  const b = scan.encodePowerShell('Get-Date');
  assert.strictEqual(Buffer.from(b, 'base64').toString('utf16le'), 'Get-Date');
});

test('scan : lectures de base (GOG, Ubisoft, Battle.net, EA, Xbox)', () => {
  assert.deepStrictEqual(scan.parseGogGames(REG.gog).map(g => g.id), ['1207658730', '1435827232', '999']);
  assert.strictEqual(scan.parseGogGames(REG.gog)[0].installPath, 'D:\\GOG Games\\Duke Nukem 3D');
  assert.deepStrictEqual(scan.parseGogInfo('{"name":"X","playTasks":[{"type":"URLTask","path":"u"},{"isPrimary":true,"type":"FileTask","path":"a.exe","arguments":"-x"}]}'), { name: 'X', exe: 'a.exe', args: '-x' });
  assert.strictEqual(scan.parseGogInfo('pas du json'), null);
  assert.strictEqual(scan.battlenetCode('Diablo III'), 'D3');
  assert.strictEqual(scan.battlenetCode('Diablo IV'), 'Fen');
  assert.strictEqual(scan.battlenetCode('Diablo II: Resurrected'), 'OSI');
  assert.strictEqual(scan.battlenetCode('StarCraft II'), 'S2');
  assert.strictEqual(scan.battlenetCode('StarCraft'), 'S1');
  assert.strictEqual(scan.battlenetCode('Autre'), '');
  assert.strictEqual(scan.parseGamingRoot(FILES['d:\\.gamingroot']), 'Jeux Xbox');
  assert.strictEqual(scan.parseGamingRoot(Buffer.from('xx')), '');
  const cfg = scan.parseMicrosoftGameConfig('<Identity Name="A.B"/><Executable Name="x.exe" Id="MonApp"/><ShellVisuals DefaultDisplayName="Mon &amp; jeu™"/>');
  assert.deepStrictEqual(cfg, { identity: 'A.B', title: 'Mon & jeu', appId: 'MonApp', exeName: 'x.exe' });   // 0.39.0 : + le programme du jeu
  assert.strictEqual(scan.resolveEaExecutable('[HKEY_LOCAL_MACHINE\\X\\Install Dir]run.exe', 'C:\\Jeux\\A'), 'C:\\Jeux\\A\\run.exe');
  assert.strictEqual(scan.resolveEaExecutable('D:\\Jeux\\A\\run.exe', 'C:\\x'), 'D:\\Jeux\\A\\run.exe');
  assert.strictEqual(scan.resolveEaExecutable('readme.txt', 'C:\\x'), '');
  assert.strictEqual(scan.decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('é<a>', 'utf16le')])), 'é<a>');
  assert.strictEqual(scan.decodeText(Buffer.from('\ufeffabc', 'utf8')), 'abc');
});

test('scan complet Windows : tous les launchers, lancements et comptes rendus', async () => {
  const { exec, calls } = execFake();
  const r = await scan.scanLaunchers(baseDeps({ exec }));
  assert.strictEqual(r.platform, 'win32');
  assert.deepStrictEqual(r.warnings, []);
  assert.strictEqual(r.report.length, 6);

  const gog = r.launchers.GOG.games;
  assert.deepStrictEqual(gog.map(g => g.title).sort(), ['Duke Nukem 3D: Atomic Edition', 'Ultimate Doom']);
  const duke = gog.find(g => g.externalId === '1207658730');
  assert.strictEqual(duke.exe, 'C:\\Program Files (x86)\\GOG Galaxy\\GalaxyClient.exe');
  assert.strictEqual(duke.args, '/command=runGame /gameId=1207658730 "/path=D:\\GOG Games\\Duke Nukem 3D"');
  assert.strictEqual(duke.installed, true);

  const ubi = r.launchers.Ubisoft.games;
  assert.deepStrictEqual(ubi.map(g => [g.title, g.launchUri]), [['Far Cry® 5', 'uplay://launch/3539/0']]);

  const bn = r.launchers['Battle.net'].games;
  assert.deepStrictEqual(bn.map(g => g.title).sort(), ['Diablo III', 'Jeu Blizzard futur', 'World of Warcraft']);
  assert.strictEqual(bn.find(g => g.title === 'Diablo III').launchUri, 'battlenet://D3');
  assert.strictEqual(bn.find(g => g.title === 'Jeu Blizzard futur').launchUri, undefined, 'code inconnu : listé, pas lançable');
  assert.ok(!bn.some(g => /Battle\.net$/.test(g.title)));

  const ea = r.launchers.EA.games;
  assert.deepStrictEqual(ea.map(g => [g.title, g.externalId, g.exe]), [
    ['Battlefield 2042', '1234', 'C:\\Program Files\\EA Games\\Battlefield 2042\\BF2042.exe'],
    ['Mass Effect Legendary', 'Mass Effect', undefined]
  ], 'un doublon du dossier habituel n\'est pas compté deux fois ; le jeu hors dossier habituel est trouvé par le registre');
  assert.ok(r.report.some(l => /dont 1 trouvé\(s\) par le registre/.test(l)));

  const rs = r.launchers.Rockstar.games;
  assert.deepStrictEqual(rs.map(g => [g.title, g.exe]), [
    ['Grand Theft Auto V', 'D:\\Rockstar\\GTAV\\PlayGTAV.exe'],
    ['Max Payne 3', 'D:\\Rockstar\\MP3\\MaxPayne3.exe']
  ], 'launcher et Social Club ignorés, dossier absent ignoré, lancement par le fichier connu');

  const xb = r.launchers.Xbox.games;
  assert.deepStrictEqual(xb.map(g => g.title).sort(), ['Halo Infinite', 'forza']);
  const halo = xb.find(g => g.externalId === 'Microsoft.Halo');
  assert.strictEqual(halo.exe, 'C:\\Windows\\explorer.exe');
  assert.strictEqual(halo.args, 'shell:AppsFolder\\Microsoft.Halo_8wekyb3d8bbwe!HaloApp');
  assert.strictEqual(xb.find(g => /624F/.test(g.externalId)).exe, undefined, 'sans paquet Windows : listé mais pas lançable');

  // PowerShell appelé sans passer par un shell, avec un script encodé ; une seule lecture de paquets Xbox
  assert.ok(calls.every(c => c[0] === 'powershell.exe' && c[1].includes('-EncodedCommand')));
  assert.strictEqual(calls.length, 2);
});

test('scan : registre illisible = avertissement, EA et Xbox (fichiers) continuent', async () => {
  const lines = [];
  const { exec } = execFake({ regFail: true });
  const r = await scan.scanLaunchers(baseDeps({ exec, log: m => lines.push(m) }));
  assert.ok(r.warnings.some(w => /registre Windows impossible/.test(w)), r.warnings.join('|'));
  assert.ok(!r.launchers.GOG && !r.launchers.Ubisoft && !r.launchers['Battle.net']);
  assert.strictEqual(r.launchers.EA.games.length, 1);
  assert.strictEqual(r.launchers.Xbox.games.length, 2);
  assert.ok(lines.some(l => /Access denied/.test(l)));
});

test('scan : paquets Xbox illisibles = jeux listés sans lancement', async () => {
  const { exec } = execFake({ appxFail: true });
  const r = await scan.scanLaunchers(baseDeps({ exec }));
  assert.strictEqual(r.launchers.Xbox.games.length, 2);
  assert.ok(r.launchers.Xbox.games.every(g => !g.exe));
  assert.ok(r.warnings.some(w => /Xbox/.test(w)));
});

test('scan : hors Windows, rien n\'est lu', async () => {
  let called = false;
  const r = await scan.scanLaunchers({ platform: 'linux', exec: async () => { called = true; return { code: 0, stdout: '{}' }; } });
  assert.strictEqual(r.skipped, true);
  assert.strictEqual(called, false);
});

test('scan : sans GOG Galaxy, lancement par le fichier .info du jeu', async () => {
  const reg = JSON.parse(JSON.stringify(REG));
  reg.galaxyPaths = null;
  const exec = async (f, a) => (Buffer.from(a[a.length - 1], 'base64').toString('utf16le').includes('Appx') ? { code: 0, stdout: '[]' } : { code: 0, stdout: JSON.stringify(reg) });
  const r = await scan.scanLaunchers(baseDeps({ exec }));
  const doom = r.launchers.GOG.games.find(g => g.externalId === '1435827232');
  assert.strictEqual(doom.exe, 'D:\\GOG Games\\Ultimate Doom\\DOSBOX\\DOSBox.exe');
  assert.strictEqual(doom.args, '-conf x.conf');
  assert.strictEqual(r.launchers.GOG.games.find(g => g.externalId === '1207658730').exe, undefined);
});

test('scan : jeu Xbox installé hors du dossier XboxGames, trouvé par les paquets Windows', async () => {
  const files = Object.assign({}, FILES, {
    'e:\\autre\\forza\\content': D,
    'e:\\autre\\forza\\content\\microsoftgame.config': '<Game><Identity Name="Microsoft.Forza"/><ExecutableList><Executable Name="forza.exe" Id="Game"/></ExecutableList><ShellVisuals DefaultDisplayName="Forza Horizon"/></Game>',
    'c:\\program files\\windowsapps\\x': D
  });
  const base = execFake().exec;
  const exec = async (file, args) => {
    const script = Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
    if (/Get-AppxPackage/.test(script)) {
      return { code: 0, stderr: '', stdout: JSON.stringify([
        { Name: 'Microsoft.Halo', PackageFamilyName: 'Microsoft.Halo_8wekyb3d8bbwe', InstallLocation: 'D:\\Jeux Xbox\\Halo\\Content' },
        { Name: 'Microsoft.Forza', PackageFamilyName: 'Microsoft.Forza_8wekyb3d8bbwe', InstallLocation: 'E:\\Autre\\Forza\\Content\\' },
        { Name: 'Microsoft.Calculatrice', PackageFamilyName: 'Microsoft.Calc_8wekyb3d8bbwe', InstallLocation: 'C:\\Program Files\\WindowsApps\\X' }
      ]) };
    }
    return base(file, args);
  };
  const r = await scan.scanLaunchers(baseDeps({ fs: fakeFs(files), exec }));
  const xb = r.launchers.Xbox.games;
  const forza = xb.find(g => g.externalId === 'Microsoft.Forza');
  assert.ok(forza, xb.map(g => g.externalId).join(','));
  assert.strictEqual(forza.title, 'Forza Horizon');
  assert.strictEqual(forza.installPath, 'E:\\Autre\\Forza');
  assert.strictEqual(forza.args, 'shell:AppsFolder\\Microsoft.Forza_8wekyb3d8bbwe!Game');
  assert.ok(!xb.some(g => /Calculatrice/.test(g.externalId)), 'les applications ordinaires sont ignorées');
  assert.strictEqual(xb.filter(g => g.externalId === 'Microsoft.Halo').length, 1, 'pas de doublon');
  assert.ok(r.report.some(l => /1 trouvé\(s\) par les paquets Windows/.test(l)), r.report.join('|'));
});
