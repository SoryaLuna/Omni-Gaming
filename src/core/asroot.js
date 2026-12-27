'use strict';
// Omni 2.0 : lancer un petit script fixe avec le mot de passe du système (« pkexec »), sous Linux. Le mot de passe est demandé par le système : il ne
// passe jamais par Omni. Sert à la réparation Wi-Fi (core/wifitdls.js) et à l'ouverture du pare-feu (core/firewall.js).
const path = require('path').posix;
const { cleanEnv } = require('./linuxapps');

// Seule la copie de « /run/wrappers/bin » peut demander le mot de passe sur NixOS et GLF-OS ; celle de « sw/bin » répond « code 127 ».
const WRAPPED_PKEXEC = '/run/wrappers/bin/pkexec';
// La fenêtre de mot de passe lance le script avec un chemin réduit : sur NixOS et GLF-OS, les outils sont rangés ailleurs.
const NIX_PATH = 'PATH="$PATH:/run/current-system/sw/bin"';

// o : { exec(fichier, args, opts) → { code, stdout, stderr }, exists(p), env, dirs (dossiers des programmes) }
function createAsRoot(o) {
  const env = o.env || {};
  const dirs = () => (o.dirs && o.dirs.length ? o.dirs : ['/usr/bin', '/usr/sbin', '/bin', '/sbin', '/run/current-system/sw/bin']);
  async function bin(name) {
    if (name === 'pkexec') {
      if (await o.exists(WRAPPED_PKEXEC)) return WRAPPED_PKEXEC;
      if (await o.exists('/etc/NIXOS')) return '';
    }
    for (const d of dirs()) { const f = path.join(d, name); if (await o.exists(f)) return f; }
    return '';
  }
  // Depuis l'AppImage ou le Flatpak, la demande est confiée à la session (« systemd-run »), comme pour les paquets de CachyOS (core/launcherinstall.js).
  async function run(script, tag, args) {
    const pkexec = await bin('pkexec'), sh = await bin('sh');
    if (!pkexec || !sh) return { code: 127, stderr: 'pkexec absent' };
    const boxed = !!(env.APPIMAGE || env.APPDIR || env.OMNI_FLATPAK);
    const systemd = boxed ? await bin('systemd-run') : '';
    const list = ['--disable-internal-agent', sh, '-c', script, tag].concat(args || []);
    const opts = { env: cleanEnv(env), timeout: 180000 };
    return systemd ? o.exec(systemd, ['--user', '--wait', '--pipe', '--collect', '--quiet', '--', pkexec].concat(list), opts) : o.exec(pkexec, list, opts);
  }
  return { bin, run };
}

module.exports = { createAsRoot, WRAPPED_PKEXEC, NIX_PATH };
