'use strict';
// Omni 1.3.5 : « Multimédia ». Ouvre une plateforme dans une fenêtre de navigateur à part, avec la manette quand c'est possible,
// gère les réglages, le minuteur, la page d'essai et la permission « manette » des navigateurs Flatpak.
// Sans Electron : testé par Node. Aucune adresse visitée n'est écrite dans le journal.
const nodefs = require('fs');
const nodePath = require('path');
const http = require('http');
const media = require('./media');
const mediaPad = require('./mediapad');
const mediaProbe = require('./mediaprobe');
const mediaScreen = require('./mediascreen');
const screens = require('./screens');
const { createPilot } = require('./mediapilot');
const { createBidiPilot, userJs, POPUP_PREFS } = require('./mediabidi');
const { testPage } = require('./mediatest');
const { createIconStore } = require('./mediaicons');
const { createAdblock, CHOICES, PREFS: AD_PREFS } = require('./antipub');

const UDEV = '/run/udev';
// La page d'attente, sombre et sans contenu, avant que la plateforme soit chargée (Chrome n'accepte pas « about:blank » pour une fenêtre d'application).
const START = 'data:text/html,' + encodeURIComponent('<meta charset=utf-8><title>Omni</title><body style="background:#07080f">');
// 1.3.11 : la même, avec un mot, le temps de régler l'antipub (la première fois seulement).
const PREP = { fr: 'Omni prépare l\'antipub : quelques secondes, une seule fois.', en: 'Omni is setting up the ad blocker: a few seconds, just once.' };
const prepPage = lang => '<!doctype html><meta charset=utf-8><title>Omni</title><body style="background:#07080f;color:#c9cee6;font:24px sans-serif;display:grid;place-items:center;height:100vh;margin:0"><p>' + PREP[lang === 'en' ? 'en' : 'fr'];
const EXISTS_SCRIPT = 'for f in "$@"; do [ -e "$f" ] && printf \'%s\\n\' "$f"; done; exit 0';
// Windows : demander aux processus lancés par « pid » de fermer leur fenêtre. Seul un nombre entre dans la commande.
const closeChildren = pid => 'Get-CimInstance Win32_Process -Filter "ParentProcessId=' + Math.trunc(Number(pid) || -1) + '" | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p) { $null = $p.CloseMainWindow() } }';

// o : { platform, flat (core/flathost ou null), userData, home, env, exists, exec, spawn, store (JsonFile), keys (core/mediakeys),
//       installer (core/launcherinstall), binDirs: [], steamRunning(), emit(évènement), log, lang(), fs, WebSocket, createPilot, createBidiPilot, iconFetch, adFetch, powershell, watchEvery,
//       mouse (core/winmouse ou core/linuxmouse : la manette dans une fenêtre ordinaire), screens() (1.3.12 : les écrans branchés), kde (core/kdefront), raise(pid) (Windows), mouseAccess (2.0, Linux : core/mouseaccess) }
function createMediaService(o) {
  const log = o.log || (() => {});
  const fsp = (o.fs || nodefs).promises;
  const win = o.platform === 'win32';
  const makePilot = o.createPilot || createPilot;
  const makeBidi = o.createBidiPilot || createBidiPilot;
  const paths = win ? nodePath.win32 : nodePath.posix;
  let loaded = null, found = null, foundAt = 0;
  let pilot = null, plain = null, opening = false, switching = false, away = false, settling = null, current = '';
  let timer = null, timerEnd = 0, timerMinutes = 0;
  let server = null, testButtons = new Set(), lastTest = null;
  const emit = ev => { try { o.emit && o.emit(ev); } catch (e) { log('Multimédia : ' + e.message); } };

  async function config() {
    if (!loaded) loaded = o.store.load().then(d => { o.store.data = media.normalize(d); });
    await loaded;
    return o.store.data;
  }
  async function keep(next) {
    o.store.data = media.normalize(next);
    await o.store.save();
    return o.store.data;
  }

  // ---------- antipub (1.3.7) ----------
  const adblock = o.adFetch ? createAdblock({ dir: nodePath.join(o.userData, 'multimedia', 'antipub'), fetch: o.adFetch, fs: o.fs, log, onReady: name => emit({ type: 'adblock', name }) }) : null;
  // Prépare (télécharge au besoin) l'antipub pour les navigateurs des plateformes affichées, sans faire attendre.
  async function blocker(c, list) {
    if (!adblock || c.adblock === 'none') return { choice: c.adblock, status: 'off' };
    if (!c.setup) return { choice: c.adblock, status: 'off' };   // rien n'est téléchargé avant que les plateformes soient choisies
    const used = new Map();
    for (const s of media.siteList(c, false, o.platform)) { const b = opensWith(c, s, list); if (b && b.pilot) used.set(b.id, b); }
    const all = [];
    let tuned = c.adblock === 'adguard' && used.size > 0;   // 1.3.11 : ses réglages sont allumés dans tous ces navigateurs
    for (const b of used.values()) {
      all.push(await adblock.prepare(c.adblock, b).catch(() => 'error'));
      if (tuned) tuned = await adblock.isTuned(media.profileDir(b, o.userData, o.home));
    }
    return {
      choice: c.adblock, status: all.includes('loading') ? 'loading' : all.includes('error') ? 'error' : all.length ? 'ready' : 'off',
      tuned, safe: Array.from(used.values()).some(b => b.engine === 'gecko')   // « sites malicieux » : AdGuard ne l'a que sous Firefox
    };
  }

  // Flatpak : une seule demande à l'ordinateur pour tous les emplacements (petit script fixe, les chemins sont passés en arguments).
  async function existsMany(files) {
    try {
      const r = await o.exec('sh', ['-c', EXISTS_SCRIPT, 'sh'].concat(files), { timeout: 15000 });
      return r.code === 0 ? new Set(String(r.stdout || '').split('\n').filter(Boolean)) : null;
    } catch (e) { return null; }
  }
  async function browsers(refresh) {
    if (!found || refresh || Date.now() - foundAt > 60000) {
      found = await media.detect({ platform: o.platform, env: o.env, home: o.home, exists: o.exists, existsMany: o.flat ? existsMany : null, binDirs: o.binDirs || [] });
      // Flatpak : le navigateur a-t-il le droit de voir les manettes ?
      for (const b of found) b.pad = b.flatpak && b.pilot ? await hasUdev(b.flatpak) : null;
      foundAt = Date.now();
    }
    return found;
  }
  async function hasUdev(id) {
    for (const args of [['info', '--show-permissions', id], ['override', '--user', '--show', id], ['override', '--show', id]]) {
      try {
        const r = await o.exec('flatpak', args, { timeout: 8000 });
        const line = String(r.stdout || '').split('\n').find(l => /^filesystems=/.test(l)) || '';
        if (line.includes(UDEV)) return true;
      } catch (e) { /* commande absente */ }
    }
    return false;
  }

  async function state(refresh) {
    const c = await config();
    const list = await browsers(!!refresh);
    const installable = media.BROWSERS.filter(b => (win ? !!b.winget : !!b.flatpak && ['chrome', 'edge', 'firefox'].includes(b.id)) && !list.some(x => x.id === b.id));
    return {
      ok: true, platform: win ? 'win32' : 'linux', setup: c.setup, browser: c.browser, last: c.last, ranked: c.order.length > 0,
      browsers: list.map(b => ({ id: b.id, name: b.name, pilot: b.pilot, drm: b.drm, flatpak: !!b.flatpak, pad: b.pad })),
      installable: installable.map(b => ({ id: b.id, name: b.name })),
      padMouse: !!o.mouse && (!o.mouse.available || await o.mouse.available()),   // la manette peut servir de souris dans une fenêtre ordinaire
      sites: media.siteList(c, true, o.platform), open: current, piloted: !!pilot, playing, adblock: await blocker(c, list),
      timer: { minutes: timer ? timerMinutes : 0, left: timer ? Math.max(0, timerEnd - Date.now()) : 0 },
      test: lastTest
    };
  }

  // ---------- les logos (ceux que les sites publient eux-mêmes) ----------
  const iconStore = o.iconFetch ? createIconStore({ dir: nodePath.join(o.userData, 'multimedia', 'icons'), fetch: o.iconFetch, fs: o.fs }) : null;
  async function icons(all) {
    const c = await config();
    // Rien n'est demandé aux sites tant que les plateformes n'ont pas été choisies, ni à ceux des plateformes masquées tant qu'on ne les affiche pas.
    if (!iconStore || !c.setup) return { ok: true, icons: {} };
    return { ok: true, icons: await iconStore.all(media.siteList(c, all === true)) };
  }

  // ---------- réglages ----------
  async function save(patch) {
    const c = await config();
    const p = patch && typeof patch === 'object' ? patch : {};
    const next = Object.assign({}, c);
    if (typeof p.setup === 'boolean') next.setup = p.setup;
    if (typeof p.browser === 'string') next.browser = p.browser;
    if (Array.isArray(p.hidden)) next.hidden = p.hidden.slice(0, 20);
    if (Array.isArray(p.order)) next.order = p.order.slice(0, 80).map(String);   // 1.3.8 : écran « Ranger » et glisser-déposer
    if (CHOICES.includes(p.adblock)) next.adblock = p.adblock;
    await keep(next);
    return state();
  }
  async function setSite(id, patch) {
    const c = await config();
    if (!media.siteList(c, true).some(s => s.id === id)) return { ok: false, message: 'Plateforme inconnue.' };
    const p = patch && typeof patch === 'object' ? patch : {};
    const per = Object.assign({}, c.per);
    const one = Object.assign({}, per[id]);
    if (typeof p.browser === 'string') { if (media.browser(p.browser)) one.browser = p.browser; else delete one.browser; }
    if (typeof p.pilot === 'boolean') { one.pilot = p.pilot; if (p.pilot) delete one.check; }   // « Utiliser la manette » rallumé : on réessaie
    per[id] = one;
    let fav = c.fav, hidden = c.hidden;
    if (typeof p.fav === 'boolean') fav = c.fav.filter(x => x !== id).concat(p.fav ? [id] : []);
    if (typeof p.hidden === 'boolean') hidden = c.hidden.filter(x => x !== id).concat(p.hidden ? [id] : []);
    let order = c.order, nohome = c.nohome;
    if (typeof p.home === 'boolean') nohome = c.nohome.filter(x => x !== id).concat(p.home ? [] : [id]);
    if (p.fav === true && order.length) order = [id].concat(order.filter(x => x !== id));   // un nouveau favori passe en tête, même après un rangement
    await keep(Object.assign({}, c, { per, fav, hidden, order, nohome }));
    return state();
  }
  async function addSite(name, url) {
    const c = await config();
    const n = media.cleanName(name), u = media.cleanUrl(url);
    if (!n) return { ok: false, message: 'Donne un nom à ce site.' };
    if (!u) return { ok: false, message: 'Cette adresse n\'est pas acceptée : elle doit commencer par https:// (sauf un serveur de la maison).' };
    if (c.custom.length >= media.MAX_CUSTOM) return { ok: false, message: 'Tu as déjà le nombre maximum de sites ajoutés.' };
    const id = 'c' + Date.now().toString(36).slice(-10);
    await keep(Object.assign({}, c, { custom: c.custom.concat({ id, name: n, url: u }) }));
    return state();
  }
  async function removeSite(id) {
    const c = await config();
    await keep(Object.assign({}, c, { custom: c.custom.filter(s => s.id !== id) }));
    return state();
  }

  // ---------- ouvrir une page ----------
  function command(b, args, piped, place) {
    const run = ['run'].concat((place && place.flatpak) || [], b.flatpak);
    if (o.flat) {   // Omni en Flatpak : c'est l'ordinateur qui ouvre le navigateur ; les deux bouts du tube privé lui sont transmis
      const inner = b.flatpak ? ['flatpak'].concat(run) : [b.file];
      const list = o.flat.args(inner[0], inner.slice(1).concat(args), { watch: true, env: (place && place.env) || {} });
      if (piped) list.splice(1, 0, '--forward-fd=3', '--forward-fd=4');
      return ['flatpak-spawn', list];
    }
    return b.flatpak ? ['flatpak', run.concat(args)] : [b.file, args];
  }
  function start(b, args, piped, place) {
    const [file, argv] = command(b, ((place && place.args) || []).concat(args), piped, place);
    const env = Object.assign({}, o.flat ? process.env : o.env, (place && place.env) || {});
    delete env.CHROME_DESKTOP;
    const child = o.spawn(file, argv, { stdio: piped ? ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] : 'ignore', env, windowsHide: false });
    child.on('error', e => log('Multimédia : ' + b.name + ' n\'a pas pu démarrer (' + e.code + ').'));
    return child;
  }

  // ---------- sur quel écran ? (1.3.12, demandé) ----------
  const displays = () => { try { return (o.screens && o.screens()) || []; } catch (e) { log('Multimédia : écrans illisibles (' + e.message + ').'); return []; } };
  // Ce qu'il faut pour poser la fenêtre sur cet écran ; null : comme avant (un seul écran, ou aucun choix).
  async function placeOn(b, on, profile) {
    if (!on) return null;
    const p = mediaScreen.plan(b, on, { platform: o.platform, env: o.env, kde: !!(o.kde && o.kde.available()) });
    if (p.how === 'kwin') { p.token = 'omni-' + Date.now().toString(36) + '-' + on.number; p.move = () => o.kde.toScreen(p.token, p.number); }
    if (b.engine === 'gecko' && win) {
      const file = paths.join(profile, 'xulstore.json');
      let text = '';
      try { text = await fsp.readFile(file, 'utf8'); } catch (e) { /* premier lancement */ }
      await fsp.writeFile(file, mediaScreen.firefoxPlace(text, p)).catch(() => {});
    }
    return p;
  }
  // 1.3.14 : un site ajouté ouvert sans la manette (Cloudflare, ou manette éteinte) s'ouvre avec Firefox, s'il est là : sa fenêtre ordinaire sait refuser les nouvelles
  // fenêtres (les publicités surgissantes). Chrome et les autres n'ont aucun réglage pour cela.
  const foxFor = (list, site) => (site.custom ? list.find(x => x.engine === 'gecko') || null : null);
  // Le navigateur qui ouvrira ce site. 1.4.0 (audit) : « Se connecter » suit la même règle, sinon la connexion se faisait dans un autre navigateur.
  const opensWith = (c, site, list) => { const b = media.browserFor(c, site.id, list); return (b && site.pilot === false && foxFor(list, site)) || b; };
  async function geckoPrefs(profile, c, block) {
    if (!block) {   // Firefox a recopié ces réglages dans « prefs.js » : retirés, les siens reviennent (connexion, manette)
      const file = paths.join(profile, 'prefs.js');
      try {
        const text = String(await fsp.readFile(file, 'utf8'));
        const kept = text.split('\n').filter(l => !POPUP_PREFS.some(p => l.startsWith('user_pref("' + p[0] + '",'))).join('\n');
        if (kept !== text) await fsp.writeFile(file, kept);
      } catch (e) { /* Firefox n'a pas encore servi avec ce profil */ }
    }
    await fsp.writeFile(paths.join(profile, 'user.js'), userJs((adblock && c.adblock !== 'none' ? AD_PREFS : []).concat(block ? POPUP_PREFS : [])));
    if (block) log('Multimédia : nouvelles fenêtres (publicités) bloquées dans Firefox pour ce site.');
  }
  // Une fenêtre ordinaire de Firefox : l'antipub et ses réglages, et, pour un site ajouté (« block »), plus aucune nouvelle fenêtre.
  async function dressFox(fox, c, block, screen) {
    const dir = media.profileDir(fox, o.userData, o.home);
    await fsp.mkdir(dir, { recursive: true });
    let waiting = false;
    if (adblock) {
      const kind = c.adblock === 'none' ? '' : c.adblock;
      if (kind) waiting = (await adblock.prepare(kind, fox).catch(() => 'error')) !== 'ready';
      const there = await adblock.install(kind, fox, dir, false).catch(e => { log('Multimédia : antipub : ' + e.message); return ''; });
      const tune = there ? await adblock.tuning(kind, fox, dir).catch(() => null) : null;
      if (tune) await settleAdblock(fox, dir, c, tune, screen);
    }
    await geckoPrefs(dir, c, block);
    return { dir, waiting };
  }
  // 1.4.0 (audit) : Omni ne pilote pas une fenêtre ordinaire : AdGuard n'y recevait jamais ses réglages, et sa page d'accueil s'ouvrait par-dessus
  // le site. La première fois, Firefox s'ouvre donc un court instant relié à Omni, le temps de les poser, puis se ferme.
  async function settleAdblock(fox, dir, c, tune, screen) {
    tune.hello = prepPage(o.lang ? o.lang() : 'fr');
    await geckoPrefs(dir, c, false);
    const place = await placeOn(fox, screen, dir);
    let tell = () => {}, limit = null;
    const answer = new Promise(r => { tell = r; limit = setTimeout(() => r('trop long'), o.tuneWait || 30000); });
    const p = makeBidi({
      script: '', url: '', tune, place, portFile: paths.join(dir, 'WebDriverBiDiServer.json'), fs: o.fs, WebSocket: o.WebSocket, log,
      onEvent: (name, value) => { if (name === 'tuned') tell(value); else if (name === 'closed') tell('fenêtre fermée'); },
      launch: (extra, piped) => start(fox, extra.concat(media.launchArgs(fox, { url: START, profile: dir, win })), !!piped, place)
    });
    settling = p;   // Omni quitté pendant ce temps : ce Firefox se ferme aussi
    let r = '';
    try { await p.start(); r = await answer; } catch (e) { r = e.message; } finally { clearTimeout(limit); await p.close().catch(() => {}); settling = null; }
    await adblock.tuned(dir, r === 'ok').catch(() => {});
    log(r === 'ok' ? 'Multimédia : réglages d\'AdGuard activés.' : 'Multimédia : les réglages d\'AdGuard n\'ont pas pu être activés (' + r + ').');
  }
  // La page est-elle sur un autre écran qu'Omni ? Alors, « Select » maintenu la laisse visible.
  const apart = on => { const here = on ? displays().find(s => s.here) : null; return !!here && here.id !== on.id; };

  function openPlain(b, url, profile, opts) {
    const child = start(b, media.launchArgs(b, { url, profile, win, plain: !!opts.login }), false, opts.place);
    const mine = { child, site: opts.site, name: opts.name || '', login: !!opts.login, gecko: b.engine === 'gecko', at: Date.now() };
    plain = mine;
    // 1.3.9 (Windows, 1.4.10 : Linux aussi) : la manette déplace la souris dans cette fenêtre. « Select » maintenu ramène Omni, Select + Start la ferme.
    if (o.mouse && child.pid) {
      startMouse(mine);
      emit({ type: 'plain', on: true, pad: true });
    }
    const gone = () => {
      if (plain !== mine) return;
      plain = null;
      if (o.mouse) { o.mouse.stop(); emit({ type: 'plain', on: false }); }
      if (current === mine.site) current = '';
      if (!mine.replaced) emit({ type: 'closed', site: mine.site, login: mine.login, quick: Date.now() - mine.at < 2500 });
    };
    child.once('exit', gone);
    child.once('error', gone);
  }
  function startMouse(mine) {
    o.mouse.start(mine.child.pid, ask => {
      if (plain !== mine) return;
      if (ask === 'home') emit({ type: 'home', site: mine.site, name: mine.name, plain: true });
      else if (ask === 'skip') emit({ type: 'skipped' });   // 1.4.12 : un caractère que le clavier de ce PC ne sait pas taper
      else if (ask === 'fail') emit({ type: 'nomouse' });   // Linux : le système ne laisse pas créer de souris virtuelle
      else closePlain().catch(() => {});
    });
  }
  // 2.0 (demandé) : Linux, le droit de créer la souris manque (GLF-OS…) : proposé à la demande (core/mouseaccess.js), puis la souris repart sur la
  // fenêtre restée ouverte.
  async function mouseCan() {
    let can = false;
    try { can = !!o.mouseAccess && await o.mouseAccess.can(); } catch (e) { can = false; }
    return { ok: true, can };
  }
  async function mouseAllow() {
    if (!o.mouseAccess) return { ok: false, message: 'Réglage prévu pour Linux seulement.' };
    const r = await o.mouseAccess.allow();
    if (!r.ok) return r;
    const mine = plain;
    if (mine && o.mouse && mine.child.pid) { o.mouse.stop(); startMouse(mine); return { ok: true, message: 'La manette peut maintenant servir de souris, jusqu\'au redémarrage du PC.' }; }
    return { ok: true, message: 'La manette peut maintenant servir de souris, jusqu\'au redémarrage du PC. Rouvre le site.' };
  }
  async function closePlain() {
    const p = plain;
    if (!p) return;
    try {
      // Windows : « taskkill » sans /F demande au navigateur de se fermer proprement (il garde la connexion). Avec Firefox, la
      // fenêtre appartient à un second processus, lancé par celui qu'Omni connaît : c'est à lui qu'il faut le demander.
      if (!win) p.child.kill('SIGTERM');
      else if (p.gecko) await o.exec(o.powershell || 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', closeChildren(p.child.pid)], { timeout: 12000 });
      else await o.exec('taskkill.exe', ['/PID', String(p.child.pid)], { timeout: 8000 });
    } catch (e) { /* déjà fermé */ }
  }
  // 1.4.0 (audit) : une page sans la manette encore ouverte laisse la place à la suivante, comme une page pilotée (il fallait la fermer soi-même).
  // Une fenêtre de connexion, elle, n'est jamais fermée : on y tape peut-être un mot de passe. Renvoie faux si elle est encore là.
  async function leavePlain() {
    const p = plain;
    if (!p) return true;
    if (p.login) return false;
    p.replaced = true;   // Omni ne passe pas devant la page qui arrive
    await closePlain();
    for (const end = Date.now() + (o.leaveWait || 6000); plain === p && Date.now() < end;) await new Promise(r => setTimeout(r, 100));
    if (plain === p) p.replaced = false;
    return plain !== p;
  }

  // ---------- mini lecteur global (1.3.6) ----------
  // Tant qu'une page pilotée par Omni est ouverte, Omni lui demande ce qui joue. Rien d'autre sur l'ordinateur n'est regardé.
  let watch = null, playing = null, told = 'null', look = null;
  function publish(now) {
    const s = JSON.stringify(now);
    if (s === told) return;
    told = s;
    playing = now;
    emit({ type: 'playing', now });
  }
  function stopWatch() {
    clearInterval(watch);
    watch = null;
    look = null;
    publish(null);
  }
  function startWatch(p, site) {
    stopWatch();
    if (!p || typeof p.media !== 'function') return;
    let heard = false, silent = 0, asking = false;   // le mini lecteur n'apparaît qu'une fois que quelque chose a vraiment joué
    let lastAt = 0, same = 0, stalls = 0;   // 1.3.8 : une vidéo qui cesse d'avancer dans les premières minutes est notée au journal (sans titre ni adresse)
    look = async () => {
      if (asking || pilot !== p) return;
      asking = true;
      try {
        const m = await p.media();
        if (pilot !== p) return;
        if (m && m.at && m.at === lastAt) {
          if (++same === 4 && m.at < 180 && stalls < 3) { stalls++; log('Multimédia : la vidéo n\'avance plus à ' + m.at + ' s (en pause : ' + (m.held ? 'oui' : 'non') + ', données : ' + m.rs + ', réseau : ' + m.ns + ', erreur : ' + m.err + ').'); }
        } else same = 0;
        if (m) { silent = 0; lastAt = m.at || 0; } else if (++silent < 3) return;   // entre deux morceaux, le lecteur d'un site se vide un instant
        heard = !!m && (heard || m.playing);
        publish(heard ? { site: site.id, name: site.name, custom: !!site.custom, title: m.title, artist: m.artist, playing: m.playing, next: m.next, prev: m.prev } : null);
      } catch (e) { /* fenêtre en train de se fermer */ } finally { asking = false; }
    };
    watch = setInterval(look, o.watchEvery || 1500);
    if (watch.unref) watch.unref();
  }
  async function control(action) {
    const p = pilot;
    if (!mediaProbe.ACTIONS.includes(action) || !p || !playing) return { ok: false };
    const ok = await p.control(action).catch(() => false);
    const again = look;
    if (again) setTimeout(again, 250);
    return { ok, message: ok ? '' : 'La page n\'a pas obéi : utilise ses propres boutons.' };
  }

  async function closePilot() {
    const p = pilot;
    pilot = null;
    stopWatch();
    if (p) { emit({ type: 'pilot', on: false }); await p.close(); }
    if (p && current === 'test') { current = ''; finishTest(); }
  }
  // Fin de l'essai de la manette : Omni dit quels boutons il a reçus.
  function finishTest() {
    lastTest = [...testButtons];
    closeServer();
    emit({ type: 'test', buttons: lastTest });
  }

  // 1.3.13 (demandé) : Omni retient qu'un site demande la vérification, et l'ouvre ensuite directement en fenêtre ordinaire.
  async function remember(id) {
    const c = await config();
    const per = Object.assign({}, c.per);
    per[id] = Object.assign({}, per[id], { check: true });
    await keep(Object.assign({}, c, { per }));
  }
  // La vérification qui revient à la page suivante (elle « tourne en boucle ») n'a pas à attendre : on change de fenêtre tout de suite.
  function looping(mine, what) {
    const t = (o.clock || Date.now)();
    if (what === 'ready') {   // nouvelle page : si la précédente n'avait pas de vérification, on oublie
      if (!mine.sawCheck) mine.checkAt = 0;
      mine.sawCheck = false;
    } else if (what === 'passed') { mine.checkAt = 0; mine.sawCheck = false; }
    else {
      mine.sawCheck = true;
      if (mine.checkAt && t - mine.checkAt >= 3000) return true;
      if (!mine.checkAt) mine.checkAt = t;
    }
    return false;
  }
  // L'adresse de la page sans les codes à usage unique de la vérification.
  const withoutCheck = raw => {
    try {
      const u = new URL(raw);
      for (const k of Array.from(u.searchParams.keys())) if (k.startsWith('__cf_')) u.searchParams.delete(k);
      return u.href;
    } catch (e) { return ''; }
  };
  // La page pilotée est fermée et rouverte dans une fenêtre ordinaire (connexion, ou vérification Cloudflare).
  async function toOrdinary(mine, site, b, profile, name, value) {
    stopWatch();
    emit({ type: 'pilot', on: false });
    await mine.pilot.close();
    const url = media.cleanUrl(name === 'check' ? withoutCheck(value) : value) || site.url;
    if (name === 'check') await remember(site.id).catch(e => log('Multimédia : ' + e.message));
    // Vérification : la fenêtre ordinaire est en plein écran, on peut y rester. Connexion : fenêtre simple, à fermer ensuite.
    let to = b, dir = profile, popups = '';
    if (name === 'check' && site.custom) {   // 1.3.14 : Firefox, qui refuse les fenêtres de publicité
      try {
        const fox = foxFor(await browsers(), site);
        if (fox) { dir = (await dressFox(fox, await config(), true, mine.screen)).dir; to = fox; }
      } catch (e) { log('Multimédia : ' + e.message); }
      popups = to.engine === 'gecko' ? 'blocked' : 'nofox';
    }
    openPlain(to, url, dir, { site: site.id, name: site.name, login: name === 'login', place: await placeOn(to, mine.screen, dir) });
    current = site.id;
    if (name === 'check') log('Multimédia : vérification « es-tu un humain ? » : la page est rouverte dans une fenêtre ordinaire, et ce site s\'ouvrira désormais ainsi.');
    emit(Object.assign({ type: name, site: site.id, name: site.name }, popups ? { popups } : {}));
  }
  function onPilot(mine, site, b, profile) {
    return async (name, value) => {
      if (name === 'pad') { if (site.id === 'test') testButtons.add(value); return; }
      if (name === 'ready' || name === 'passed') {
        looping(mine, name);
        if (name === 'ready' && away && pilot === mine.pilot && pilot.pad) pilot.pad({ away: true });   // 1.4.0 (audit) : page rechargée pendant qu'Omni garde la manette
        return;
      }
      if (name === 'checking') { if (pilot === mine.pilot && looping(mine, name)) name = 'check'; else return; }
      if (name === 'mine') { if (pilot === mine.pilot) emit({ type: 'mine' }); return; }   // 1.3.13 : clic à la souris dans la page
      if (name === 'placed') {   // 1.3.12
        log(value ? 'Multimédia : page affichée sur l\'écran ' + mine.screen.number + '.' : 'Multimédia : le bureau n\'a pas laissé Omni mettre la page sur l\'écran ' + mine.screen.number + '.');
        if (!value) emit({ type: 'screen', name: site.name });
        return;
      }
      if (name === 'tuned') {   // 1.3.11 : les réglages d'AdGuard
        await adblock.tuned(profile, value === 'ok').catch(() => {});
        log(value === 'ok' ? 'Multimédia : réglages d\'AdGuard activés.' : 'Multimédia : les réglages d\'AdGuard n\'ont pas pu être activés (' + value + ').');
        return;
      }
      if (pilot !== mine.pilot) return;
      if (name === 'nav') {   // 1.3.9 : le suivi de la sélection (150 lignes au plus par page ouverte)
        mine.nav = (mine.nav || 0) + 1;
        if (mine.nav <= 150) log('Sélection ' + ({ up: 'haut', down: 'bas', left: 'gauche', right: 'droite' })[value.d] + ' (' + value.how + ') : ' + value.a + ' → ' + value.b + ' [page ' + value.y + ', ' + value.v + ']');
        return;
      }
      if (name === 'popup') {
        mine.popups = (mine.popups || 0) + 1;
        if (mine.popups <= 5) log('Multimédia : une fenêtre publicitaire surgissante a été fermée.');
        return;
      }
      // Un champ « mot de passe », ou la vérification Cloudflare (1.3.8) : on coupe le lien et on rouvre une fenêtre ordinaire.
      if (name === 'login' || name === 'check') {
        pilot = null;
        switching = true;   // 1.4.0 (audit) : pas d'autre page pendant la bascule, sinon deux fenêtres s'ouvraient
        try { await toOrdinary(mine, site, b, profile, name, value); } finally { switching = false; }
      } else if (name === 'home') {   // « Select » maintenu : la fenêtre est réduite, Omni repasse devant
        if (o.platform !== 'linux' && !apart(mine.screen)) await mine.pilot.hide().catch(() => false);   // Linux : la page reste là, Omni passe devant (core/mediafront.js)
        emit({ type: 'home', site: site.id, name: site.name });
      } else if (name === 'closed') {
        pilot = null;
        stopWatch();
        current = '';
        emit({ type: 'pilot', on: false });
        if (site.id === 'test') finishTest();
        emit({ type: 'closed', site: site.id });
      }
    };
  }

  async function launch(site, opts) {
    if (opening || switching) return { ok: false, message: 'Une page est déjà en train de s\'ouvrir.' };
    opening = true;
    try {
      const c = await config();
      const list = await browsers();
      const b = opensWith(c, site, list);
      if (!b) return { ok: false, noBrowser: true, message: 'Aucun navigateur trouvé sur cet ordinateur.' };
      if (!(await leavePlain())) return { ok: false, message: plain && plain.login ? 'Une fenêtre de connexion est encore ouverte : termine, ferme-la, puis réessaie.' : 'Une fenêtre Multimédia est encore ouverte : ferme-la, puis réessaie.' };
      await closePilot();
      const profile = media.profileDir(b, o.userData, o.home);
      await fsp.mkdir(profile, { recursive: true });
      const piloted = !opts.login && b.pilot && site.pilot !== false;
      const gecko = b.engine === 'gecko';
      // Antipub : Firefox le lit dans le profil d'Omni (toutes les fenêtres) ; Chrome et les autres, seulement quand Omni pilote la page.
      let extension = '', adWaiting = false, tune = null;
      const ordinary = !piloted && !opts.login;
      if (ordinary && gecko && site.id !== 'test') adWaiting = (await dressFox(b, c, site.custom, opts.screen)).waiting;
      else if (adblock && site.id !== 'test' && (gecko || piloted)) {
        const kind = c.adblock === 'none' ? '' : c.adblock;
        if (kind) adWaiting = (await adblock.prepare(kind, b).catch(() => 'error')) !== 'ready';
        // 1.3.11 : dans Firefox, AdGuard n'arrive pas pendant une connexion : sa page d'accueil s'ouvrirait par-dessus, et Omni ne pilote pas cette fenêtre.
        extension = await adblock.install(kind, b, profile, !!opts.login && kind === 'adguard').catch(e => { log('Multimédia : antipub : ' + e.message); return ''; });
        if (extension && piloted) tune = await adblock.tuning(kind, b, profile).catch(() => null);
        if (tune) tune.hello = prepPage(o.lang ? o.lang() : 'fr');
      }
      if (gecko && !ordinary) await geckoPrefs(profile, c, false);
      if (site.id === 'test' && !piloted) return { ok: false, message: 'L\'essai de la manette demande Chrome, Edge, Brave, Vivaldi, Chromium ou Firefox.' };
      const steam = piloted && o.steamRunning ? await o.steamRunning().catch(() => false) : false;
      const place = await placeOn(b, opts.screen, profile);
      if (!piloted) {
        openPlain(b, site.url, profile, { site: site.id, name: site.name, login: !!opts.login, place });
      } else {
        // Renvoie null, ou l'erreur si le navigateur n'a pas répondu.
        const drive = async (at, on) => {
          const mine = { pilot: null, screen: on };
          mine.pilot = (gecko ? makeBidi : makePilot)({
            script: mediaPad.source({ lang: o.lang ? o.lang() : 'fr' }),
            probe: site.id === 'test' ? '' : mediaProbe.source(), url: site.id === 'test' ? '' : site.url,
            extension: gecko ? '' : extension, tune, place: at,
            popups: site.custom ? 'block' : '', home: site.url,
            portFile: paths.join(profile, gecko ? 'WebDriverBiDiServer.json' : 'DevToolsActivePort'),
            fs: o.fs, WebSocket: o.WebSocket, log, onEvent: onPilot(mine, site, b, profile),
            launch: (extra, piped) => start(b, extra.concat(extension && !gecko && piped ? ['--enable-unsafe-extension-debugging'] : [], media.launchArgs(b, { url: site.id === 'test' ? site.url : tune ? 'data:text/html,' + encodeURIComponent(tune.hello).replace(/'/g, '%27') : START, profile, win })), !!piped, at)
          });
          pilot = mine.pilot;
          try {
            const r = await mine.pilot.start();
            log('Multimédia : manette branchée à ' + b.name + (b.flatpak ? ' (Flatpak)' : '') + ', lien ' + (r.mode === 'pipe' ? 'privé' : 'par port local') + '.');
            if (site.id !== 'test' && pilot === mine.pilot) startWatch(mine.pilot, site);
            if (pilot === mine.pilot) emit({ type: 'pilot', on: true });
          } catch (e) {
            if (pilot === mine.pilot) pilot = null;
            await mine.pilot.close().catch(() => {});
            log('Multimédia : la manette n\'a pas pu être branchée à ' + b.name + (b.flatpak ? ' (Flatpak)' : '') + ' : ' + e.message);
            return e;
          }
          return null;
        };
        let bad = await drive(place, opts.screen || null);
        if (bad && place && place.x11) {   // 1.3.12 : pas de mode X11 sur ce bureau : la page s'ouvre quand même, là où il le décide
          log('Multimédia : navigateur rouvert sans choisir l\'écran.');
          bad = await drive(null, null);
          if (!bad) emit({ type: 'screen', name: site.name });
        }
        if (bad) return { ok: false, message: 'La manette n\'a pas pu être branchée à ' + b.name + '. Essaie un autre navigateur, ou désactive « Manette » pour cette plateforme.' };
      }
      current = site.id;
      // 1.4.0 (audit) : relu maintenant : un réglage changé pendant l'ouverture (quelques secondes) était oublié.
      if (site.id !== 'test' && !opts.login) await keep(Object.assign({}, await config(), { last: site.id }, opts.screen ? { screen: screens.signature(opts.screen.display) } : {}));
      return { ok: true, piloted, browser: b.name, login: !!opts.login, steam, pad: b.pad, browserId: b.id, noPad: !opts.login && !piloted, adWaiting, check: !opts.login && !!site.check, cuts: ordinary && !!site.strict,
        popups: !ordinary || !site.custom ? '' : gecko ? 'blocked' : site.pilot === false ? 'nofox' : '',
        byDesk: ordinary && !!place && place.how !== 'window' };   // 1.4.0 (audit) : une fenêtre ordinaire ne peut pas être déplacée par Omni sous KDE
    } finally {
      opening = false;
    }
  }

  async function open(id, opts) {
    const c = await config();
    const site = media.siteList(c, true, o.platform).find(s => s.id === id);
    if (!site) return { ok: false, message: 'Plateforme inconnue.' };
    // La page de cette plateforme est déjà ouverte (on est revenu à Omni) : on y retourne, sans la recharger.
    if (pilot && current === id && !(opts && opts.login) && pilot.running && pilot.running()) {
      const r = await show();
      if (r.ok) return { ok: true, piloted: true, resumed: true };
    }
    const login = !!(opts && opts.login);
    // 1.3.9 : sa fenêtre ordinaire est encore ouverte : on la remet devant (1.4.0, audit : sous Linux aussi).
    if (plain && plain.site === id && !(login && !plain.login)) {
      if (o.mouse && o.mouse.focus()) { emit({ type: 'show' }); return { ok: true, piloted: false, resumed: true }; }
      if (!plain.login && (await show()).ok) return { ok: true, piloted: false, resumed: true };   // une connexion en cours : le message dit de la finir
    }
    const list = displays();
    if (list.length < 2) return launch(site, { login });
    // 1.3.12 (demandé) : plusieurs écrans. Pour se connecter, la fenêtre s'ouvre là où est Omni ; sinon la personne choisit, à chaque lancement.
    if (login) return launch(site, { login, screen: list.find(s => s.here) || null });
    if (!opts || opts.screen === undefined) {
      if (opening || switching || (plain && plain.login) || !media.browserFor(c, id, await browsers())) return launch(site, {});   // rien à choisir : la page ne s'ouvrira pas, et le message dit pourquoi
      const before = screens.match(c.screen, list.map(s => s.display));
      return { ok: false, pick: true, name: site.name, last: before ? before.id : 0, screens: list.map(s => ({ id: s.id, number: s.number, label: s.label, width: s.width, height: s.height, hz: s.hz, primary: s.primary, internal: s.internal, here: s.here })) };
    }
    const on = list.find(s => s.id === Number(opts.screen));
    return on ? launch(site, { screen: on }) : { ok: false, message: 'Cet écran n\'est plus branché.' };
  }
  // La manette lue par Omni, pour la fenêtre ordinaire.
  function mouse(cmd) {
    if (!plain || !o.mouse) return { ok: true };
    // 1.4.12 : Y sur la manette : Omni passe devant avec son clavier à l'écran (voir type()). La manette n'envoie jamais de texte elle-même.
    if (cmd && cmd.kb) { emit({ type: 'home', site: plain.site, name: plain.name, plain: true, keyboard: true }); return { ok: true }; }
    const rest = Object.assign({}, cmd);
    delete rest.t;
    o.mouse.send(rest);
    return { ok: true };
  }
  // 1.4.12 : le texte du clavier à l'écran : Omni s'efface, la fenêtre revient devant, puis l'assistant y tape le texte. Rien n'est gardé ni écrit dans le
  // journal (le texte peut être un mot de passe). Texte vide : on retourne seulement à la fenêtre.
  async function type(text, enter) {
    const mine = plain;
    if (!mine || !o.mouse) return { ok: false, message: 'La fenêtre est fermée.' };
    emit({ type: 'show' });
    o.mouse.focus();
    const t = String(text == null ? '' : text).slice(0, 500);
    if (!t && enter !== true) return { ok: true };
    await new Promise(r => setTimeout(r, o.typeDelay === undefined ? 900 : o.typeDelay));
    if (plain !== mine) return { ok: false, message: 'La fenêtre est fermée.' };
    if (t) o.mouse.send({ t });
    if (enter === true) o.mouse.send({ k: 'enter' });
    return { ok: true };
  }

  // ---------- revenir à la page, et manette transmise ----------
  async function show() {
    const p = pilot;
    if (!p && plain) {   // 1.3.13 : la fenêtre ordinaire aussi se retrouve (« A » du bandeau en mode bureau)
      emit({ type: 'show' });
      if (o.raise && plain.child.pid) o.raise(plain.child.pid);
      return { ok: true };
    }
    if (!p || !p.show) return { ok: false, message: 'Aucune page à retrouver.' };
    if (o.platform === 'linux') {   // Omni s'efface d'abord : la page ne peut prendre la main qu'ensuite (core/mediafront.js)
      emit({ type: 'show' });
      p.show().catch(() => false);
      return { ok: true };
    }
    const ok = await p.show().catch(() => false);
    if (ok) emit({ type: 'show' });
    if (ok && o.raise && p.pid && displays().length > 1) o.raise(p.pid());   // 1.3.12 : restée visible sur l'autre écran, elle ne reprend pas la main toute seule
    return { ok };
  }
  // 1.3.13 : tant que la manette est à Omni (core/padhold.js), la page restée visible ne l'écoute plus.
  function hold(on) { away = !!on; if (pilot && pilot.pad) pilot.pad({ away }); }
  function pad(state) {
    if (pilot && pilot.pad && state && Array.isArray(state.touch)) {   // 1.3.8 : déplacement du doigt sur le pavé tactile
      const n = v => Math.max(-800, Math.min(800, Number(v) || 0));
      pilot.pad({ touch: [n(state.touch[0]), n(state.touch[1])] });
    } else if (pilot && pilot.pad && state && Array.isArray(state.b) && Array.isArray(state.a)) {
      pilot.pad({ b: Array.from({ length: 18 }, (_, i) => !!state.b[i]), a: [0, 1, 2, 3].map(i => Math.max(-1, Math.min(1, Number(state.a[i]) || 0))) });
    }
    return { ok: true };
  }

  // ---------- page d'essai de la manette ----------
  const closeServer = () => { if (server) { server.close(); server = null; } };
  async function test() {
    await closePilot();   // un essai encore ouvert est fermé d'abord (sinon sa fermeture emporterait la nouvelle page)
    closeServer();
    testButtons = new Set();
    lastTest = null;
    const lang = o.lang ? o.lang() : 'fr';
    server = http.createServer((q, r) => {
      r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      r.end(testPage(lang));
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const r = await launch({ id: 'test', name: 'Essai', url: 'http://127.0.0.1:' + server.address().port + '/', pilot: true }, {});
    if (!r.ok) closeServer();
    return r;
  }

  async function close() {
    if (settling) await settling.close().catch(() => {});
    await closePilot();
    await closePlain();
    if (current && !plain) current = '';
    closeServer();
    return { ok: true };
  }

  // ---------- confort ----------
  async function keys(action) {
    const ok = await o.keys.send(String(action));
    return { ok, message: ok ? '' : 'Rien à commander : lance d\'abord une musique ou une vidéo.' };
  }
  const now = async () => ({ ok: true, now: await o.keys.now() });

  async function sleepNow() {
    timer = null;
    log('Multimédia : minuteur terminé, lecture mise en pause.');
    try { await o.keys.send('pause'); } catch (e) { /* rien ne joue */ }
    await closePilot();
    if (plain && !plain.login) await closePlain();
    current = plain ? plain.site : '';
    closeServer();
    emit({ type: 'timer' });
  }
  async function setTimer(minutes) {
    const m = Number(minutes);
    if (!media.TIMERS.includes(m)) return { ok: false, message: 'Durée inconnue.' };
    clearTimeout(timer);
    timer = null;
    timerMinutes = m;
    if (m) { timerEnd = Date.now() + m * 60000; timer = setTimeout(() => sleepNow().catch(e => log('Multimédia : ' + e.message)), m * 60000); if (timer.unref) timer.unref(); }
    return state();
  }

  async function allowPad(id) {
    const b = (await browsers(true)).find(x => x.id === id && x.flatpak);
    if (!b) return { ok: false, message: 'Ce navigateur n\'est pas un Flatpak.' };
    const r = await o.exec('flatpak', ['override', '--user', '--filesystem=' + UDEV + ':ro', b.flatpak], { timeout: 15000 });
    if (r.code !== 0) return { ok: false, message: 'La permission n\'a pas pu être ajoutée.' };
    log('Multimédia : permission « manette » ajoutée à ' + b.name + ' (Flatpak).');
    await browsers(true);
    return { ok: true, message: 'C\'est fait. Ferme puis rouvre la page pour que la manette soit vue.' };
  }

  async function install(id) {
    const b = media.browser(id);
    if (!b) return { ok: false, message: 'Navigateur inconnu.' };
    const r = await o.installer.installBrowser(b);
    await browsers(true);
    return r;
  }

  return { state, icons, save, setSite, addSite, removeSite, open, show, pad, hold, mouse, mouseCan, mouseAllow, type, test, close, keys, now, control, setTimer, allowPad, install, sleepNow, _plain: () => plain, _pilot: () => pilot, _adblock: () => adblock };
}

module.exports = { createMediaService };
