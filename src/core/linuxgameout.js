'use strict';
// Omni 1.2.8 (Linux) : démarrer un jeu Epic, GOG ou Amazon HORS de la « bulle » de l'AppImage, comme Steam depuis la 1.2.4.
// Sous NixOS (GLF-OS…), « appimage-run » enferme Omni : Proton lancé depuis l'intérieur doit créer une seconde bulle et s'arrête.
// « systemd-run --user » confie le jeu à la session de l'utilisateur. Ce que Proton écrit va dans un fichier provisoire (lisible par toi seul) :
// Omni en recopie les lignes utiles dans journal.txt, sans jeton ni nom de compte, puis efface le fichier.
// 1.2.9 : sans « umu-run » sur le système (GLF-OS), celui d'Omni part aussi hors de la bulle, avec « steam-run » (l'enveloppe fournie avec Steam
// sous NixOS, comme celle du paquet « umu-launcher »). Si ce n'est pas possible, le jeu reste dans l'AppImage, et les erreurs sont recopiées aussi.
// 1.2.10 : « steam-run » seulement sous NixOS (ailleurs, « umu-run » se lance tel quel). Dans le Flatpak (o.sandboxed), même chemin, précédé de
// « flatpak-spawn --host » pour Legendary et Nile, qui tournent dans le bac à sable.
const path = require('path').posix;
const { findBin, SHARED_ENV } = require('./linuxopen');
const { cleanEnv } = require('./linuxapps');
const { quote } = require('./linuxrun');
const { maskUser } = require('./privacy');

const GAME_ENV = ['WINEPREFIX', 'GAMEID', 'STORE', 'PROTONPATH', 'WINEDLLOVERRIDES', 'WINEDEBUG'];   // les deux derniers : 1.2.14
// Réglages que Nile prépare pour les jeux Amazon : recopiés par leur nom seulement (leur valeur n'apparaît pas dans la commande).
const AMAZON_ENV = ['FUEL_DIR', 'AMAZON_GAMES_SDK_PATH', 'AMAZON_GAMES_FUEL_ENTITLEMENT_ID', 'AMAZON_GAMES_FUEL_PRODUCT_SKU', 'AMAZON_GAMES_FUEL_DISPLAY_NAME'];
// Une ligne qui peut porter un jeton ou un nom de compte n'est jamais recopiée.
const SECRET_LINE = /auth|-epic|password|passwd|token|secret|exchange|cookie|credential|bearer|session_?id|amazon_games|fuel_|launch parameters/i;
const ERROR_LINE = /error|erreur|fail|traceback|exception|bwrap|not found|no such|permission|denied|cannot|can't|unable|missing|glibc|abort|segfault|file "/i;
const USEFUL_LINE = /srt-|pressure-vessel|steamrt|runtime|download|umu|proton|wine:|warn|exit|kill|librar|symbol/i;
// 1.2.12 : ce que l'écran doit dire (sinon « rien ne se passe »).
const RUNTIME_FAIL = /Digest mismatched|_v2-entry-point \(umu\) cannot be found/;
const RUNTIME_LOAD = /Downloading steamrt/;
// 2.0 : le programme qui lance le jeu n'a pas pu démarrer du tout (sinon Omni reste réduit, et « rien ne se passe »).
const NO_RUN = /(^|\n)\s*(\/usr\/bin\/)?env: .{0,3}python3?.{0,3}:/;
const STATE = '.local/state/omni-gaming';
const READ_AT = [20000, 60000, 150000];   // lectures après 20 s, 1 min et 2 min 30 (le premier lancement prépare Proton)
const CAPTURE = 'exec "$@" >>"$0" 2>&1';   // dans l'AppImage : « $0 » est le fichier provisoire, le reste la commande
const HOST = ['flatpak-spawn', '--host'];
// Flatpak : les réglages qu'Amazon prépare dans le bac à sable sont transmis à l'ordinateur au moment du lancement.
const hostAmazon = () => ['/bin/sh', '-c', 'exec ' + HOST.join(' ') + ' ' + AMAZON_ENV.map(k => '--env=' + k + '="$' + k + '"').join(' ') + ' "$@"', 'sh'];
function scrub(line, home) {
  let s = line.replace(/[^\s=:@]+@[^\s=:@]+\.[a-z]{2,}/gi, '<adresse>').replace(/[A-Fa-f0-9]{32,}/g, '…').replace(/[A-Za-z0-9+_=-]{48,}/g, '…');
  if (home && home.length > 1) s = s.split(home).join('~');
  return maskUser(s, home).slice(0, 220);
}

// 1.2.14 : après une préparation, Proton note chaque fichier chargé (« +loaddll ») : seuls les fichiers Direct3D sont résumés, sans chemin.
const DLL_LINE = /:loaddll:.*Loaded L?"([^"]+)"[^:]*:\s*(native|builtin)\b/i;
function d3dSummary(lines) {
  const seen = new Map();
  for (const l of lines) {
    const m = DLL_LINE.exec(l);
    if (!m) continue;
    const name = m[1].split(/[\\/]+/).pop().toLowerCase().replace(/\.dll$/, '');
    if (/^(d3d|dxgi)/.test(name)) seen.set(name, m[2].toLowerCase() === 'native' ? 'natif' : 'Proton');
  }
  const rank = n => (n.startsWith('d3dcompiler') ? 0 : n.startsWith('d3dx') ? 1 : 2);   // les plus utiles d'abord (ligne limitée en longueur)
  return seen.size ? 'Fichiers Direct3D chargés : ' + Array.from(seen.keys()).sort((a, b) => rank(a) - rank(b)).map(n => n + ' (' + seen.get(n) + ')').join(', ') : '';
}

// 1.3.12 (audit B10) : un jeu très bavard, ou une seule ligne immense, figeait Omni quelques secondes. Seule la fin du fichier est lue, en lignes courtes.
const MAX_READ = 2 * 1024 * 1024;
const MAX_LINE = 2000;

// Les lignes à recopier dans journal.txt : les erreurs d'abord (les dernières), puis un peu de contexte, dans l'ordre d'arrivée.
function gameLines(text, home) {
  const raw = String(text || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/[\r\n]+/).map(l => l.slice(0, MAX_LINE).trim()).filter(Boolean);
  const d3d = d3dSummary(raw);
  const all = raw.filter(l => !/:loaddll:/.test(l));
  const safe = Array.from(new Set(all.filter(l => !SECRET_LINE.test(l))));
  const bad = new Set(safe.filter(l => ERROR_LINE.test(l)).slice(-18));
  const context = new Set(safe.filter(l => !ERROR_LINE.test(l) && USEFUL_LINE.test(l)).slice(-8));
  let keep = safe.filter(l => bad.has(l) || context.has(l));
  if (!keep.length) keep = safe.slice(-4);
  return (d3d ? [d3d] : []).concat(keep).map(l => scrub(l, home));
}

// o : { env, home, fs, exists, exec, spawn, python, now, later }. prepare() renvoie null quand il faut garder l'ancienne méthode
// (pas d'AppImage, Wine) ; sinon { outside, wrapper, start, watch } : « outside » dit si le jeu part hors de la bulle.
function createGameOut(o) {
  const env = o.env || {};
  const home = o.home || '';
  const fs = o.fs;
  const later = o.later || ((fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); });

  // Les emplacements de l'ordinateur d'abord : dans la bulle, « /usr/bin » n'est pas le sien.
  async function host(name) {
    const first = ['/run/current-system/sw/bin'];
    if (home) first.push(path.join(home, '.nix-profile/bin'), path.join('/etc/profiles/per-user', path.basename(home), 'bin'));
    for (const d of first) { const f = path.join(d, name); if (await o.exists(f)) return f; }
    return findBin(name, env, o.exists);
  }

  async function newLog() {
    const dir = path.join(home, STATE);
    const file = path.join(dir, 'jeu-' + (o.now ? o.now() : Date.now()) + '.log');
    await fs.mkdir(dir, { recursive: true });
    for (const n of await fs.readdir(dir)) if (/^jeu-\d+\.log$/.test(n)) await fs.unlink(path.join(dir, n)).catch(() => {});
    await fs.writeFile(file, '', { mode: 0o600 });
    return file;
  }

  // La fin du fichier : { buf, start (octets sautés avant) }.
  async function readEnd(file) {
    if (!fs.open) return { buf: Buffer.from(String(await fs.readFile(file, 'utf8'))), start: 0 };
    const f = await fs.open(file, 'r');
    try {
      const { size } = await f.stat();
      const len = Math.min(size, MAX_READ);
      const { buffer, bytesRead } = await f.read(Buffer.alloc(len), 0, len, size - len);
      return { buf: buffer.subarray(0, bytesRead), start: size - len };
    } finally { await f.close(); }
  }

  function watcher(file, say) {
    return title => {
      let seen = 0;   // en octets
      let told = false;
      if (o.notify) later(async () => {
        let text = '';
        try { text = (await readEnd(file)).buf.toString('utf8'); } catch (e) { return; }
        if (RUNTIME_LOAD.test(text) && !RUNTIME_FAIL.test(text)) o.notify('« ' + title + ' » : premier lancement, le moteur des jeux se télécharge. Ça peut prendre quelques minutes.', false);
      }, 8000);
      READ_AT.forEach((ms, i) => later(async () => {
        let end = null;
        try { end = await readEnd(file); } catch (e) { return; }
        const text = end.buf.toString('utf8');
        if (o.notify && !told && RUNTIME_FAIL.test(text)) {
          told = true;
          o.notify('« ' + title + ' » n\'a pas démarré : le moteur des jeux n\'a pas pu être téléchargé. Réessaie dans un moment.', true);
        }
        if (o.notify && !told && NO_RUN.test(text)) {
          told = true;
          o.notify('« ' + title + ' » n\'a pas démarré : il manque un programme pour lancer les jeux Windows (détails dans journal.txt).', true);
        }
        const lines = gameLines(end.buf.subarray(Math.max(0, seen - end.start)).toString('utf8'), home);
        seen = end.start + end.buf.length;
        if (lines.length) { say('Jeu : ce que Proton a écrit pour « ' + title + ' » :'); for (const l of lines) say('Jeu :   ' + l); }
        else if (i === 0 && !text.trim()) say('Jeu : Proton n\'a encore rien écrit pour « ' + title + ' ».');
        if (i === READ_AT.length - 1) await fs.unlink(file).catch(() => {});
      }, ms));
    };
  }

  // Hors de la bulle ; null (avec la raison dans journal.txt) quand ce n'est pas possible.
  async function outside(runner, file, say) {
    const inside = why => { say((o.sandboxed ? 'Jeu : démarré directement (' : 'Jeu : démarré à l\'intérieur de l\'AppImage (') + why + ').'); return null; };
    const run = await host('systemd-run');
    const yes = await host('true');
    if (!run || !yes) return inside('« ' + (!run ? 'systemd-run' : 'true') + ' » introuvable');
    const out = ['--property=StandardOutput=append:' + file, '--property=StandardError=append:' + file];
    // « --expand-environment=no » : un « $ » dans les arguments du jeu reste tel quel (option absente des anciens systemd : essai sans).
    let keep = ['--expand-environment=no'];
    const attempt = cmd => o.exec(run, ['--user', '--collect', '--quiet', '--wait'].concat(keep, out, ['--'], cmd), { env: cleanEnv(env), timeout: 60000 });
    const fine = r => !!r && r.code === 0;
    // Essai à blanc : si la session refuse, on garde l'ancienne méthode au lieu de ne rien lancer.
    let test = await attempt([yes]);
    if (!fine(test)) { keep = []; test = await attempt([yes]); }
    if (!fine(test)) return inside('« systemd-run » a refusé, code ' + (test ? test.code : '?'));

    let launcher;
    if (!runner.own) {
      const umu = runner.nix ? runner.path : await host('umu-run');   // 2.0 : celui que Nix vient d'installer (core/nixumu.js)
      if (!umu) return inside('« umu-run » introuvable');
      launcher = [umu];
    } else {
      // L'« umu-run » téléchargé par Omni est un script Python. Sous NixOS il lui faut « steam-run » ; ailleurs il se lance tel quel.
      // Essai tel quel, puis avec le Python d'Omni.
      let wrap = [];
      if (await o.exists('/run/current-system/sw/bin/env')) {   // NixOS / GLF-OS
        const steam = await host('steam-run');
        if (!steam) return inside('« umu-run » est celui d\'Omni et « steam-run » est introuvable');
        wrap = [steam];
      }
      const script = runner.path.replace(/\.sh$/, '');
      launcher = wrap.concat(script);
      if (!fine(await attempt(launcher.concat('--version')))) {
        let python = null;
        try { python = o.python ? await o.python() : null; } catch (e) { say('Jeu : Python impossible à préparer (' + (e && e.message ? e.message : e) + ').'); }
        launcher = python && python.path ? wrap.concat(python.path, script) : null;
        if (!launcher || !fine(await attempt(launcher.concat('--version')))) {
          for (const l of await linesOf(file)) say('Jeu :   ' + l);
          await fs.writeFile(file, '', { mode: 0o600 }).catch(() => {});
          return inside(wrap.length ? '« steam-run » ne démarre pas l\'« umu-run » d\'Omni' : 'l\'« umu-run » d\'Omni ne démarre pas');
        }
      }
    }
    await fs.writeFile(file, '', { mode: 0o600 }).catch(() => {});   // les essais ne comptent pas dans ce que Proton a écrit
    const envBin = await host('env');

    // « --description » : sans lui, la commande entière (avec le jeton du jeu) serait recopiée dans le journal du système.
    const args = (gameEnv, keys, extra) => {
      const a = ['--user', '--collect', '--quiet', '--description=Omni : jeu', '--property=Type=exec', '--property=KillMode=process'].concat(keep, out, extra);
      for (const k of new Set(SHARED_ENV.concat(GAME_ENV, keys || []))) if (gameEnv[k] !== undefined && gameEnv[k] !== '') a.push('--setenv=' + k + '=' + gameEnv[k]);
      return a;
    };

    return {
      outside: true,
      // Legendary et Nile : valeur de « --wrapper » (découpée comme une ligne de commande, d'où les apostrophes).
      wrapper(gameEnv, keys, store) {
        const amazon = store === 'Amazon' ? AMAZON_ENV : [];
        let before = envBin ? [envBin, '-u', 'LD_LIBRARY_PATH', '-u', 'LD_PRELOAD', '-u', 'PYTHONHOME', '-u', 'PYTHONPATH'] : [];
        if (o.sandboxed) before = amazon.length ? hostAmazon() : HOST;
        const extra = ['--same-dir'].concat(amazon.map(k => '--setenv=' + k));
        return before.concat(run, args(gameEnv, keys, extra), '--', launcher).map(quote).join(' ');
      },
      // Fichier .exe (GOG) : Omni appelle « systemd-run » lui-même.
      async start(gameEnv, keys, cwd, exe, exeArgs) {
        const r = await o.exec(run, args(gameEnv, keys, ['--property=WorkingDirectory=' + cwd]).concat('--', launcher, exe, exeArgs || []), { env: cleanEnv(env), timeout: 15000 });
        if (fine(r)) return true;
        say('Jeu : « systemd-run » n\'a pas pu le démarrer (code ' + (r ? r.code : '?') + ').');
        return false;
      },
      // 1.2.13 : préparation d'un jeu (core/linuxprep.js) : on attend la fin ; ce qui est écrit va dans le même fichier provisoire.
      wait: (gameEnv, keys, list, timeout) => o.exec(run, args(gameEnv, keys, ['--wait']).concat('--', launcher, list), { env: cleanEnv(env), timeout }),
      lines: () => linesOf(file),
      reset: () => fs.writeFile(file, '', { mode: 0o600 }).catch(() => {}),
      watch: watcher(file, say)
    };
  }

  async function linesOf(file) {
    try { return gameLines((await readEnd(file)).buf.toString('utf8'), home); } catch (e) { return []; }
  }

  // Dans la bulle : ancienne méthode, mais ce que Proton écrit est gardé pour journal.txt.
  function insideRun(runner, file, say) {
    const command = ['/bin/sh', '-c', CAPTURE, file, runner.path];
    return {
      outside: false,
      wrapper(gameEnv, keys, store) {
        if (!o.sandboxed) return command.map(quote).join(' ');
        const set = Array.from(new Set(GAME_ENV.concat(keys || []))).filter(k => gameEnv && gameEnv[k]).map(k => '--env=' + k + '=' + gameEnv[k]);
        return (store === 'Amazon' ? hostAmazon() : HOST).concat(set, 'setsid', '-f', command).map(quote).join(' ');
      },
      async start(gameEnv, keys, cwd, exe, exeArgs) {
        await o.spawn(command[0], command.slice(1).concat(exe, exeArgs || []), cwd, gameEnv);
        return true;
      },
      wait: (gameEnv, keys, list, timeout) => o.exec(runner.path, list, { env: gameEnv, timeout }),
      lines: () => linesOf(file),
      reset: () => fs.writeFile(file, '', { mode: 0o600 }).catch(() => {}),
      watch: watcher(file, say)
    };
  }

  async function prepare(runner, log) {
    const say = log || (() => {});
    if (!env.APPIMAGE && !env.APPDIR && !o.sandboxed) return null;   // sans AppImage ni Flatpak, il n'y a pas de bulle
    // Flatpak : avec Wine aussi, le jeu doit partir sur l'ordinateur (l'ancienne méthode chercherait Wine dans le bac à sable).
    if (!runner || (runner.kind !== 'umu' && !o.sandboxed)) return null;
    let file;
    try { file = await newLog(); }
    catch (e) { say('Jeu : fichier provisoire impossible à créer : ce que Proton écrit ne sera pas recopié.'); return null; }
    const made = (runner.kind === 'umu' && await outside(runner, file, say)) || insideRun(runner, file, say);
    return Object.assign(made, { flatpak: !!o.sandboxed });
  }

  return { prepare };
}

module.exports = { createGameOut, gameLines, AMAZON_ENV, READ_AT, CAPTURE };
