'use strict';
// Omni 2.0 (demandé) : NixOS et GLF-OS sans Steam installé par le système (par exemple avec le Steam « Flatpak »).
// L'« umu-run » téléchargé par Omni est un script Python : sans « steam-run » (fourni avec le Steam du système), rien ne peut le démarrer
// (« env: python3 : aucun fichier »), et les jeux Epic, GOG et Amazon ne partent pas. On installe alors « umu-launcher » de nixpkgs dans le
// profil du compte : sans mot de passe, une seule fois, et retirable avec « nix profile remove umu-launcher ».
const path = require('path').posix;
const { cleanEnv } = require('./linuxapps');
const { lastLines } = require('./exec');

const NIX = ['--extra-experimental-features', 'nix-command flakes'];
const PACKAGE = 'nixpkgs#umu-launcher';
const LONG = 30 * 60 * 1000;
const UNKNOWN_VERB = /not a recogni[sz]ed command|unrecogni[sz]ed (command|argument)|unknown command/i;
const BUSY = 'Omni installe encore le programme qui lance les jeux Windows. Réessaie quand ce sera fini.';
const FAILED = 'Le programme qui lance les jeux Windows n\'a pas pu être installé (détails dans journal.txt). Vérifie Internet, puis relance le jeu.';

// Où « umu-run », « steam-run » et « nix » peuvent être rangés sur NixOS.
function nixDirs(home) {
  const dirs = ['/run/current-system/sw/bin'];
  if (home) dirs.push(path.join(home, '.nix-profile/bin'), path.join(home, '.local/state/nix/profiles/profile/bin'), path.join('/etc/profiles/per-user', path.basename(home), 'bin'));
  return dirs;
}

// o : { exec(fichier, args, opts), exists(p), env, home, sandboxed, notify(message), log }
function createNixUmu(o) {
  const env = o.env || {};
  const home = o.home || '';
  const log = o.log || (() => {});
  let job = null;

  // Dans le Flatpak, on demande à l'ordinateur : les raccourcis vers « /nix » ne sont pas toujours lisibles dans le bac à sable.
  const there = async f => (o.sandboxed ? (await o.exec('test', ['-e', f], { timeout: 15000 })).code === 0 : o.exists(f));
  async function find(name) {
    for (const d of nixDirs(home)) { const f = path.join(d, name); if (await there(f)) return f; }
    return '';
  }

  // Depuis l'AppImage, la demande est confiée à la session de l'utilisateur (comme au premier démarrage).
  async function nixRun(nix, args, unfree) {
    const list = NIX.concat(args, unfree ? ['--impure'] : []);
    const add = unfree ? { NIXPKGS_ALLOW_UNFREE: '1' } : {};
    const sd = env.APPIMAGE || env.APPDIR ? await find('systemd-run') : '';
    if (sd) return o.exec(sd, ['--user', '--pipe', '--wait', '--collect', '--quiet'].concat(Object.keys(add).map(k => '--setenv=' + k + '=' + add[k]), ['--', nix], list), { env: cleanEnv(env), timeout: LONG });
    return o.exec(nix, list, { env: Object.assign(cleanEnv(env), add), timeout: LONG });
  }

  async function install(title) {
    const nix = await find('nix');
    if (!nix) return { ok: false, message: FAILED };
    log('Jeu : ni « steam-run » ni « umu-run » sur ce système : installation de « umu-launcher » par Nix (une seule fois).');
    if (o.notify) o.notify('« ' + title + ' » : Omni installe d\'abord le programme qui lance les jeux Windows (une seule fois, quelques minutes). Le jeu démarrera ensuite.');
    let verb = 'add';
    let r = await nixRun(nix, ['profile', verb, PACKAGE]);
    if (r.code !== 0 && UNKNOWN_VERB.test(String(r.stderr))) { verb = 'install'; r = await nixRun(nix, ['profile', verb, PACKAGE]); }
    if (r.code !== 0 && /unfree/i.test(String(r.stderr))) r = await nixRun(nix, ['profile', verb, PACKAGE], true);
    const got = r.code === 0 ? await find('umu-run') : '';
    if (got) { log('Jeu : « umu-launcher » installé par Nix.'); return { ok: true, path: got }; }
    log('Jeu : « umu-launcher » non installé (code ' + r.code + ') ' + lastLines(r.stderr).split(home || '\u0000').join('~'));
    return { ok: false, message: FAILED };
  }

  // { ok, path?, message? } : « path » est l'« umu-run » du système à utiliser ; sans « path », rien à changer.
  async function ensure(title) {
    if (!(await there('/etc/NIXOS'))) return { ok: true };
    const have = await find('umu-run');
    if (have) return { ok: true, path: have };
    if (await find('steam-run')) return { ok: true };
    if (job) return { ok: false, message: BUSY };
    job = install(title);
    try { return await job; } finally { job = null; }
  }
  return { ensure };
}

module.exports = { createNixUmu, nixDirs };
