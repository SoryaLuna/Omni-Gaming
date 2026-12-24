'use strict';
// Omni Gaming 1.2.6 : voir quels launchers sont là, lesquels manquent, et les installer quand l'utilisateur clique.
//  - Windows : « winget », l'outil d'installation de Windows (il prend le fichier chez l'éditeur et en vérifie l'empreinte).
//  - Linux : le Flatpak de Flathub, pour le compte de l'utilisateur seulement (aucun mot de passe).
// Les deux méthodes viennent des outils « Premier Démarrage » de l'auteur.
// Rien ne s'installe sans un clic. La liste ci-dessous est fermée : aucune commande n'est construite à partir d'un texte reçu.
const nodePath = require('path');
const { cleanEnv } = require('./linuxapps');
const { binDirs } = require('./linuxopen');
const { prettyName } = require('./linuxdesktop');

const FLATHUB = 'https://dl.flathub.org/repo/flathub.flatpakrepo';
const STEAM_FLATPAK = 'com.valvesoftware.Steam';

// Racines Windows : PF = « Program Files », PF86 = « Program Files (x86) », LOCAL = dossier « AppData\Local » du compte.
const WINDOWS = [
  { id: 'steam', name: 'Steam', winget: 'Valve.Steam', page: 'https://store.steampowered.com/about/', reg: /^steam$/i,
    files: [['PF86', 'Steam', 'steam.exe'], ['PF', 'Steam', 'steam.exe']] },
  { id: 'epic', name: 'Epic Games', winget: 'EpicGames.EpicGamesLauncher', page: 'https://store.epicgames.com/download', reg: /^epic games launcher$/i,
    files: [['PF86', 'Epic Games', 'Launcher', 'Portal', 'Binaries', 'Win32', 'EpicGamesLauncher.exe'], ['PF86', 'Epic Games', 'Launcher', 'Portal', 'Binaries', 'Win64', 'EpicGamesLauncher.exe'], ['PF', 'Epic Games', 'Launcher', 'Portal', 'Binaries', 'Win64', 'EpicGamesLauncher.exe']] },
  { id: 'gog', name: 'GOG Galaxy', winget: 'GOG.Galaxy', page: 'https://www.gog.com/galaxy', reg: /^gog galaxy/i,
    files: [['PF86', 'GOG Galaxy', 'GalaxyClient.exe'], ['PF', 'GOG Galaxy', 'GalaxyClient.exe']] },
  { id: 'amazon', name: 'Amazon Games', winget: 'Amazon.Games', page: 'https://gaming.amazon.com/home', reg: /^amazon games$/i,
    files: [['LOCAL', 'Amazon Games', 'App', 'Amazon Games.exe']] },
  { id: 'ea', name: 'EA app', winget: 'ElectronicArts.EADesktop', page: 'https://www.ea.com/ea-app', reg: /^ea app$/i,
    files: [['PF', 'Electronic Arts', 'EA Desktop', 'EA Desktop', 'EADesktop.exe'], ['PF', 'Electronic Arts', 'EA Desktop', 'EA Desktop', 'EALauncher.exe']] },
  { id: 'ubisoft', name: 'Ubisoft Connect', winget: 'Ubisoft.Connect', page: 'https://www.ubisoft.com/ubisoft-connect', reg: /^ubisoft connect$/i,
    files: [['PF86', 'Ubisoft', 'Ubisoft Game Launcher', 'UbisoftConnect.exe'], ['PF86', 'Ubisoft', 'Ubisoft Game Launcher', 'upc.exe']] },
  { id: 'battlenet', name: 'Battle.net', winget: 'Blizzard.BattleNet', location: ['PF86', 'Battle.net'], page: 'https://download.battle.net/en-us/desktop', reg: /^battle\.net$/i,
    files: [['PF86', 'Battle.net', 'Battle.net Launcher.exe'], ['PF86', 'Battle.net', 'Battle.net.exe']] },
  { id: 'rockstar', name: 'Rockstar Games Launcher', winget: 'RockstarGames.Launcher', page: 'https://www.rockstargames.com/downloads', reg: /^rockstar games launcher$/i,
    files: [['PF', 'Rockstar Games', 'Launcher', 'Launcher.exe']] },
  { id: 'itch', name: 'itch.io', winget: 'ItchIo.Itch', page: 'https://itch.io/app', reg: /^itch$/i,
    files: [['LOCAL', 'itch', 'itch-setup.exe']] },
  // L'application Xbox vient du Microsoft Store : Omni ouvre sa fiche, l'installation se fait là.
  { id: 'xbox', name: 'Xbox', winget: '', page: 'ms-windows-store://pdp/?productid=9MV0B5HZVK9Z', appx: true, files: [] }
];

const LINUX = [
  { id: 'steam', name: 'Steam', flatpak: STEAM_FLATPAK, bins: ['steam'], page: 'https://store.steampowered.com/about/', about: 'Pour tes jeux Steam.', warn: 'La version Flatpak de Steam est préparée par la communauté, pas par Valve.' },
  { id: 'heroic', name: 'Heroic', flatpak: 'com.heroicgameslauncher.hgl', bins: ['heroic'], page: 'https://flathub.org/apps/com.heroicgameslauncher.hgl', about: 'Pour Epic, GOG et Amazon.' },
  { id: 'lutris', name: 'Lutris', flatpak: 'net.lutris.Lutris', bins: ['lutris'], page: 'https://flathub.org/apps/net.lutris.Lutris', about: 'Pour EA, Ubisoft, Battle.net, Rockstar et d\'autres.' },
  { id: 'faugus', name: 'Faugus Launcher', flatpak: 'io.github.Faugus.faugus-launcher', bins: ['faugus-launcher'], page: 'https://flathub.org/apps/io.github.Faugus.faugus-launcher', about: 'Pour les launchers et jeux Windows avec Proton.' }
];

// Liste des programmes installés et présence de l'application Xbox (lecture seule).
const WIN_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  "$keys = @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')",
  '$n = @(Get-ItemProperty -Path $keys | ForEach-Object { [string]$_.DisplayName } | Where-Object { $_ })',
  "$x = @(Get-AppxPackage -Name 'Microsoft.GamingApp').Count -gt 0",
  'ConvertTo-Json -InputObject @{ noms = $n; xbox = $x } -Depth 3 -Compress'
].join('\n');

// Codes de winget qui veulent dire « c'est fait » (ou déjà fait, ou à terminer par un redémarrage).
const WINGET_OK = [0, 3010, 1641, -1978335189, -1978335135];
const INSTALL_TIMEOUT = 60 * 60 * 1000;

// Windows rend des codes négatifs sous la forme de grands nombres positifs.
const signed = (c) => (c > 0x7fffffff ? c - 0x100000000 : c);

function winRoots(env) {
  return { PF: env.ProgramFiles || env.PROGRAMFILES || 'C:\\Program Files', PF86: env['ProgramFiles(x86)'] || env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', LOCAL: env.LOCALAPPDATA || '' };
}
const winPath = (roots, parts) => (roots[parts[0]] ? nodePath.win32.join(roots[parts[0]], ...parts.slice(1)) : '');

function systemName(platform, release, osRelease) {
  if (platform === 'win32') {
    const build = Number(String(release || '').split('.')[2]) || 0;
    return build >= 22000 ? 'Windows 11' : 'Windows 10';
  }
  return prettyName(osRelease) || 'Linux';
}

// o : { platform, env, home, exists, readFile, exec, release, log }
function createLauncherInstall(o) {
  const env = o.env || {};
  const home = o.home || '';
  const log = o.log || (() => {});
  const win = o.platform === 'win32';
  const posix = nodePath.posix;
  let running = '';

  const anyExists = async (list) => { for (const f of list) if (f && await o.exists(f)) return true; return false; };

  function linuxDirs() {
    const dirs = binDirs(cleanEnv(env)).concat(['/opt/Heroic', '/opt/heroic']);
    if (home) dirs.push(posix.join(home, '.nix-profile', 'bin'), posix.join(home, '.local', 'bin'), posix.join('/etc/profiles/per-user', posix.basename(home), 'bin'));
    return dirs;
  }
  async function linuxBin(name) {
    for (const d of linuxDirs()) { const f = posix.join(d, name); if (await o.exists(f)) return f; }
    return '';
  }
  // Le dossier de l'application Flatpak (pas « ~/.var/app », qui reste après une désinstallation).
  async function flatpakInstalled(id) {
    return anyExists([posix.join('/var/lib/flatpak/app', id), home ? posix.join(home, '.local', 'share', 'flatpak', 'app', id) : '']);
  }

  async function windowsFacts() {
    try {
      const r = await o.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_SCRIPT], { timeout: 30000 });
      const j = JSON.parse(String(r.stdout || '').trim().replace(/^﻿/, ''));
      return { noms: Array.isArray(j.noms) ? j.noms.map(String) : [], xbox: j.xbox === true };
    } catch (e) {
      log('Launchers : liste des programmes Windows non lue.');
      return { noms: [], xbox: false };
    }
  }
  async function hasWinget() {
    try { const r = await o.exec('winget', ['--version'], { timeout: 20000 }); return r.code === 0; } catch (e) { return false; }
  }

  async function windowsInstalled(l, facts) {
    if (l.appx) return facts.xbox;
    const roots = winRoots(env);
    if (await anyExists(l.files.map(f => winPath(roots, f)))) return true;
    return facts.noms.some(n => l.reg.test(n.trim()));
  }
  async function linuxState(l) {
    for (const b of l.bins) if (await linuxBin(b)) return { installed: true, how: '' };
    if (await flatpakInstalled(l.flatpak)) return { installed: true, how: 'Flatpak' };
    return { installed: false, how: '' };
  }

  async function list() {
    let osRelease = '';
    if (!win && o.readFile) { try { osRelease = await o.readFile('/etc/os-release'); } catch (e) { osRelease = ''; } }
    const system = systemName(o.platform, o.release, osRelease);
    const items = [];
    let tool = false;
    if (win) {
      const [facts, winget] = await Promise.all([windowsFacts(), hasWinget()]);
      tool = winget;
      for (const l of WINDOWS) {
        const installed = await windowsInstalled(l, facts);
        items.push({ id: l.id, name: l.name, about: '', warn: '', installed, how: '', action: installed ? '' : (l.winget && winget ? 'install' : 'page') });
      }
    } else {
      tool = !!(await linuxBin('flatpak'));
      for (const l of LINUX) {
        const s = await linuxState(l);
        items.push({ id: l.id, name: l.name, about: l.about, warn: l.warn && !s.installed ? l.warn : '', installed: s.installed, how: s.how, action: s.installed ? '' : (tool ? 'install' : 'page') });
      }
    }
    return { ok: true, platform: win ? 'win32' : 'linux', system, tool, running, items };
  }

  async function installWindows(l) {
    const args = ['install', '-e', '--id', l.winget, '--source', 'winget', '--accept-source-agreements', '--disable-interactivity'];
    if (l.location) args.push('--location', winPath(winRoots(env), l.location));
    const r = await o.exec('winget', args, { timeout: INSTALL_TIMEOUT });
    const code = signed(r.code);
    log('Launchers : winget a terminé pour ' + l.name + ' (code ' + code + (r.timedOut ? ', trop long' : '') + ').');
    if (!WINGET_OK.includes(code)) return { ok: false, message: 'L\'installation de ' + l.name + ' n\'a pas abouti (code ' + code + '). Tu peux l\'installer depuis son site officiel.' };
    const installed = await windowsInstalled(l, await windowsFacts());
    if (code === 3010 || code === 1641) return { ok: true, installed, message: l.name + ' est installé. Redémarre ton PC pour terminer.' };
    return { ok: true, installed, message: installed ? l.name + ' est installé.' : 'L\'installation de ' + l.name + ' est lancée. Appuie sur « Actualiser » dans un moment.' };
  }

  async function installLinux(l) {
    const flatpak = await linuxBin('flatpak');
    if (!flatpak) return { ok: false, message: 'Flatpak n\'est pas installé sur ce système : ajoute-le avec le gestionnaire de logiciels, puis réessaie.' };
    // Depuis l'AppImage, la demande est confiée à la session de l'utilisateur (« systemd-run »), hors de la bulle.
    const boxed = !!(env.APPIMAGE || env.APPDIR || env.OMNI_FLATPAK);
    const systemd = boxed ? await linuxBin('systemd-run') : '';
    const run = (args, timeout) => (systemd
      ? o.exec(systemd, ['--user', '--wait', '--pipe', '--collect', '--quiet', '--', flatpak].concat(args), { env: cleanEnv(env), timeout })
      : o.exec(flatpak, args, { env: cleanEnv(env), timeout }));
    const steps = [
      [['remote-add', '--if-not-exists', '--user', 'flathub', FLATHUB], 120000],
      [['install', '--user', '-y', '--noninteractive', 'flathub', l.flatpak], INSTALL_TIMEOUT],
      [['info', '--user', l.flatpak], 60000]
    ];
    for (const [args, timeout] of steps) {
      const r = await run(args, timeout);
      if (r.code !== 0) {
        let detail = String(r.stderr || r.stdout || '').trim().split(/\r?\n/).slice(-2).join(' | ');
        if (home) detail = detail.split(home).join('~');
        log('Launchers : flatpak ' + args[0] + ' a échoué pour ' + l.name + ' (code ' + r.code + (r.timedOut ? ', trop long' : '') + ') ' + detail.slice(0, 200));
        return { ok: false, message: 'L\'installation de ' + l.name + ' n\'a pas abouti. Vérifie ta connexion Internet et la place libre, puis réessaie (détails dans journal.txt).' };
      }
    }
    log('Launchers : ' + l.name + ' installé (Flatpak).');
    return { ok: true, installed: true, message: l.name + ' est installé. S\'il manque dans le menu des applications, ferme puis rouvre ta session.' };
  }

  const find = (id) => (win ? WINDOWS : LINUX).find(l => l.id === id) || null;

  async function install(id) {
    const l = find(String(id));
    if (!l) return { ok: false, message: 'Launcher inconnu.' };
    if (win && !l.winget) return { ok: false, message: 'Ce launcher s\'installe depuis sa page officielle.' };
    if (running) return { ok: false, message: 'Une installation est déjà en cours : attends qu\'elle se termine.' };
    running = l.id;
    log('Launchers : installation de ' + l.name + ' demandée (' + (win ? 'winget' : 'Flatpak') + ').');
    try {
      return win ? await installWindows(l) : await installLinux(l);
    } finally {
      running = '';
    }
  }

  // Page officielle d'un launcher (adresses fixes de la liste ci-dessus).
  const page = (id) => { const l = find(String(id)); return l ? l.page : ''; };

  // Ouvre Steam sans sa fenêtre (seulement son icône) s'il n'est pas déjà ouvert.
  // start : { running(), steamDir(), run(file, args) }. Rend « deja », « ok » ou « absent ».
  async function startSteamHidden(start) {
    if (await start.running()) return 'deja';
    if (win) {
      const dir = await start.steamDir();
      const exe = dir ? nodePath.win32.join(dir, 'steam.exe') : '';
      if (!exe || !(await o.exists(exe))) return 'absent';
      await start.run(exe, ['-silent']);
      return 'ok';
    }
    const bin = await linuxBin('steam');
    if (bin) { await start.run(bin, ['-silent']); return 'ok'; }
    const flatpak = await linuxBin('flatpak');
    if (flatpak && await flatpakInstalled(STEAM_FLATPAK)) { await start.run(flatpak, ['run', STEAM_FLATPAK, '-silent']); return 'ok'; }
    return 'absent';
  }

  return { list, install, page, startSteamHidden, running: () => running };
}

module.exports = { createLauncherInstall, WINDOWS, LINUX, FLATHUB, WINGET_OK, systemName };
