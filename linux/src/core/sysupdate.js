'use strict';
// 1.2.13 (demandé) : mises à jour du système — un redémarrage est-il attendu ? Des mises à jour sont-elles prêtes ?
// Lecture seule : rien n'est téléchargé, installé ni redémarré ici, et aucun droit administrateur n'est demandé.
// « exec(fichier, arguments, { timeout }) » : sous Flatpak, les commandes partent sur l'ordinateur (core/flathost.js).

const NONE = (system) => ({ system, restart: false, available: 0, id: '' });

async function linux(exec) {
  const run = (file, args, timeout) => exec(file, args, { timeout: timeout || 15000 });
  const has = async p => (await run('test', ['-e', p])).code === 0;
  const real = async p => { const r = await run('readlink', ['-f', p]); return r.code === 0 ? String(r.stdout).trim() : ''; };
  const lines = text => String(text || '').split('\n').filter(l => l.trim()).length;

  if (await has('/run/booted-system')) {   // NixOS (GLF-OS) : les mises à jour se font en arrière-plan
    const profile = await real('/nix/var/nix/profiles/system');
    const booted = await real('/run/booted-system');
    if (!profile || !booted || profile === booted) return NONE('nixos');
    if (profile === await real('/run/current-system')) {
      // déjà en service : redémarrer n'est utile que si le noyau ou ses modules ont changé
      let changed = false;
      for (const part of ['kernel', 'initrd', 'kernel-modules']) if (await real(profile + '/' + part) !== await real(booted + '/' + part)) changed = true;
      if (!changed) return NONE('nixos');
    }
    return { system: 'nixos', restart: true, available: 0, id: profile.slice(-60) };
  }

  if (await has('/run/ostree-booted')) {   // Bazzite et autres systèmes « atomiques »
    const r = await run('rpm-ostree', ['status', '--json'], 30000);
    let list = [];
    try { list = JSON.parse(r.stdout).deployments || []; } catch (e) { return NONE('ostree'); }
    const booted = list.findIndex(x => x && x.booted);
    // le premier déploiement de la liste est celui du prochain démarrage
    return booted > 0 ? { system: 'ostree', restart: true, available: 0, id: String((list[0] && list[0].checksum) || '').slice(0, 16) } : NONE('ostree');
  }

  if (await has('/var/run/reboot-required')) return { system: 'debian', restart: true, available: 0, id: '' };

  const pacman = await has('/usr/bin/pacman');   // CachyOS, Arch
  if (pacman) {
    const kernel = String((await run('uname', ['-r'])).stdout).trim();
    if (kernel && /^[\w.+-]+$/.test(kernel) && !(await has('/usr/lib/modules/' + kernel))) return { system: 'arch', restart: true, available: 0, id: kernel };
    const r = await run('checkupdates', [], 120000);   // paquet « pacman-contrib » ; absent : rien n'est annoncé
    return { system: 'arch', restart: false, available: r.code === 0 ? lines(r.stdout) : 0, id: '' };
  }
  return NONE('');
}

const WIN_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired';
// Les définitions de l'antivirus (KB2267602) s'installent seules plusieurs fois par jour : elles ne sont pas annoncées.
const WIN_SEARCH = '$s=New-Object -ComObject Microsoft.Update.Session;$r=$s.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0 and IsAssigned=1 and Type=\'Software\'");@($r.Updates|Where-Object{$_.Title -notmatch \'KB2267602\'}).Count';

async function windows(exec) {
  if ((await exec('reg.exe', ['query', WIN_KEY], { timeout: 15000 })).code === 0) return { system: 'windows', restart: true, available: 0, id: '' };
  const r = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_SEARCH], { timeout: 180000 });
  const n = r.code === 0 ? parseInt(String(r.stdout).trim().split(/\s+/).pop(), 10) : 0;
  return { system: 'windows', restart: false, available: n > 0 ? n : 0, id: '' };
}

async function check(o) {
  try {
    if (o.platform === 'linux') return await linux(o.exec);
    if (o.platform === 'win32') return await windows(o.exec);
  } catch (e) { /* lecture impossible : on n'annonce rien */ }
  return NONE('');
}

module.exports = { check, WIN_KEY, WIN_SEARCH };
