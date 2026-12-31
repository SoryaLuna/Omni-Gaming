'use strict';
// Omni 1.2.4 (Linux) : démarrer un launcher HORS de la « bulle » de l'AppImage.
// Sous NixOS (GLF-OS…), « appimage-run » enferme Omni : tout ce qu'Omni démarre reste enfermé avec lui (Steam et ses jeux compris), ne voit pas
// le système comme d'habitude et se ferme avec Omni. « systemd-run --user » confie le programme à la session de l'utilisateur, comme un clic dans
// le menu des applications. Si ce n'est pas possible, l'appelant garde l'ancienne méthode (demande passée au système).
const fsp = require('fs').promises;
const path = require('path').posix;
const { cleanEnv } = require('./linuxapps');
const { PLAY_RE } = require('./steamquiet');

// Réglages de la session transmis au programme (rien d'autre de l'environnement de l'AppImage).
const SHARED_ENV = ['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'STEAM_EXTRA_COMPAT_TOOLS_PATHS'];
// Seulement des liens de launchers Linux, avec un jeu de caractères limité.
const LINK_RE = /^(steam|heroic|lutris):[A-Za-z0-9_\/.?=&%-]*$/;

const fileThere = async p => { try { await fsp.access(p); return true; } catch (e) { return false; } };

// Les emplacements du système (NixOS d'abord : dans la bulle, « /usr/bin » n'est pas celui de l'ordinateur), puis ceux du PATH.
function binDirs(env) {
  const dirs = ['/run/current-system/sw/bin'];
  for (const d of String((env && env.PATH) || '').split(':').concat(['/usr/bin', '/usr/local/bin', '/usr/games'])) {
    if (d.startsWith('/') && !dirs.includes(d)) dirs.push(d);
  }
  return dirs;
}

async function findBin(name, env, exists) {
  for (const d of binDirs(env)) {
    const f = path.join(d, name);
    if (await (exists || fileThere)(f)) return f;
  }
  return '';
}

function wrapArgs(env, file, args) {
  // Type=exec : un programme introuvable est signalé tout de suite. KillMode=process : ce qu'il démarre reste ouvert quand il se termine.
  const out = ['--user', '--collect', '--quiet', '--property=Type=exec', '--property=KillMode=process'];
  for (const k of SHARED_ENV) if (env && env[k]) out.push('--setenv=' + k + '=' + env[k]);
  return out.concat(['--', file], args || []);
}

// o : { env, exec, exists }. Renvoie { ok } ou { ok: false, reason } (reason vide : cas normal, rien à signaler).
async function runOutside(file, args, o) {
  const env = (o && o.env) || {};
  if (!env.APPIMAGE && !env.APPDIR && !env.OMNI_FLATPAK) return { ok: false, reason: '' };   // sans AppImage, il n'y a pas de bulle
  if (!file || !String(file).startsWith('/')) return { ok: false, reason: 'programme introuvable' };
  const run = await findBin('systemd-run', env, o.exists);
  if (!run) return { ok: false, reason: '« systemd-run » absent' };
  const r = await o.exec(run, wrapArgs(env, file, args), { env: cleanEnv(env), timeout: 15000 });
  return r && r.code === 0 ? { ok: true } : { ok: false, reason: 'code ' + (r ? r.code : '?') };
}

async function openLink(uri, o) {
  if (!LINK_RE.test(String(uri || ''))) return { ok: false, reason: '' };
  const env = (o && o.env) || {};
  if (!env.APPIMAGE && !env.APPDIR && !env.OMNI_FLATPAK) return { ok: false, reason: '' };
  let file = /^steam:/.test(uri) ? await findBin('steam', env, o.exists) : '';
  // 1.2.5 : pour jouer, Steam démarre sans sa fenêtre (« -silent » : seulement l'icône près de l'horloge). 1.4.11 : seulement s'il est fermé ; déjà ouvert,
  // il reçoit le lien seul, comme avec un raccourci créé par Steam. o.running (facultatif) : Steam est-il ouvert ?
  const play = !!file && PLAY_RE.test(uri);
  const open = play && o.running ? await Promise.resolve(o.running()).catch(() => false) : false;
  const args = play && !open ? ['-silent', uri] : [uri];
  if (!file) file = await findBin('xdg-open', env, o.exists);   // Steam en Flatpak, Heroic, Lutris : le programme associé au lien
  return runOutside(file, args, o);
}

// 1.3.1 : une page web, hors de la « bulle » de l'AppImage elle aussi. L'appelant a déjà vérifié l'adresse (http ou https, sans « $ »).
async function openWeb(url, o) {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u) || u.includes('$')) return { ok: false, reason: '' };
  const env = (o && o.env) || {};
  if (!env.APPIMAGE && !env.APPDIR) return { ok: false, reason: '' };
  return runOutside(await findBin('xdg-open', env, o.exists), [u], o);
}

// Ce qu'Omni voit du dossier de Steam, pour comprendre un jeu qui ne part pas (« ~ » : aucun nom d'utilisateur dans le journal).
async function steamFacts(o) {
  const fs = (o && o.fs) || fsp;
  const home = (o && o.home) || '';
  if (!home) return '';
  const there = async p => { try { await fs.stat(p); return true; } catch (e) { return false; } };
  const out = [];
  for (const rel of ['.steam/steam', '.local/share/Steam', '.var/app/' + STEAM_APP + '/data/Steam']) {
    const dir = path.join(home, rel);
    if (!(await there(dir))) { if (!rel.startsWith('.var/')) out.push('~/' + rel + ' : absent'); continue; }   // 2.0 : Flatpak : dit seulement s'il existe
    let link = false;
    try { link = (await fs.lstat(dir)).isSymbolicLink(); } catch (e) { /* non lu */ }
    const has = [];
    for (const n of ['steamapps', 'appcache', 'config']) has.push(n + (await there(path.join(dir, n)) ? ' oui' : ' non'));
    out.push('~/' + rel + ' : ' + (link ? 'raccourci, ' : '') + has.join(', '));
  }
  return out.join(' ; ');
}

const STEAM_APP = 'com.valvesoftware.Steam';

// 1.2.12 : Steam ne lit la liste des jeux installés qu'à son démarrage. On lui demande de se fermer (« steam -shutdown », option officielle) ;
// l'appelant le rouvre en lançant le jeu. o : { env, exec, exists, running(), direct(programme, arguments), sleep(ms) }.
// Renvoie « closed » (fermé ou déjà fermé), « busy » (un jeu Steam tourne : on ne touche à rien) ou « failed ».
async function closeSteam(o) {
  const env = (o && o.env) || {};
  if (!(await o.running())) return 'closed';
  const pgrep = await findBin('pgrep', env, o.exists);
  if (!pgrep) return 'failed';
  // « SteamLaunc[h] » : la recherche ne doit pas se trouver elle-même (le « [h] » ne correspond qu'à la lettre h).
  const game = await o.exec(pgrep, ['-f', 'SteamLaunc[h] AppId='], { timeout: 10000 });
  if (game && game.code === 0) return 'busy';
  if (!game || game.code !== 1) return 'failed';   // 1 : aucun programme trouvé ; autre chose : on ne sait pas
  // 2.0 : Steam en Flatpak (le seul sur certaines installations GNOME) n'a pas de commande « steam » : on le lui demande par « flatpak run ».
  const flatpak = await findBin('flatpak', env, o.exists);
  const ps = flatpak ? await o.exec(flatpak, ['ps', '--columns=application'], { timeout: 10000 }) : null;
  const boxed = !!ps && ps.code === 0 && String(ps.stdout || '').split(/\r?\n/).some(l => l.trim() === STEAM_APP);
  const steam = boxed ? flatpak : await findBin('steam', env, o.exists);
  if (!steam) return 'failed';
  const args = boxed ? ['run', STEAM_APP, '-shutdown'] : ['-shutdown'];
  const outside = await runOutside(steam, args, o);
  if (!outside.ok) { try { await o.direct(steam, args); } catch (e) { return 'failed'; } }
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  for (let i = 0; i < 45; i++) {
    await sleep(1000);
    if (!(await o.running())) return 'closed';
  }
  return 'failed';
}

module.exports = { openLink, openWeb, runOutside, closeSteam, wrapArgs, binDirs, findBin, steamFacts, LINK_RE, SHARED_ENV };
