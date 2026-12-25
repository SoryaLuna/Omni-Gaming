'use strict';
// Omni Gaming 1.3.5 (demandé : le navigateur déjà installé par la distribution, Flatpak compris) : la manette dans Firefox.
// Firefox se commande avec WebDriver BiDi, le protocole qu'il propose officiellement. Il n'a pas de tube privé : le lien passe
// par un port de l'ordinateur lui-même (127.0.0.1), ouvert tant que la fenêtre l'est. Firefox n'accepte qu'un pilote à la fois :
// une fois Omni branché, un autre programme est refusé. Comme pour les autres navigateurs, Omni ne demande ni le contenu des pages,
// ni les témoins, ni le trafic réseau, et n'écrit aucune adresse visitée dans le journal.
const nodefs = require('fs');
const { checkCommand, MAX_PER_SECOND, WELCOME, atMost } = require('./mediapilot');
const probe = require('./mediaprobe');
const { covers, onScreen } = require('./mediascreen');

// Les touches telles que le protocole les nomme.
const KEYS = { Space: ' ', Escape: '\uE00C', Enter: '\uE007', Backspace: '\uE003', ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015', f: 'f' };

// Réglages du profil Firefox QU'OMNI CRÉE (jamais celui de la personne) : pas d'écrans de bienvenue ni d'envoi de statistiques,
// et la lecture des vidéos protégées autorisée (la case « Lire le contenu protégé par des DRM » de Firefox, avec le module officiel).
const PREFS = [
  ['browser.shell.checkDefaultBrowser', false],
  ['browser.aboutwelcome.enabled', false],
  ['trailhead.firstrun.didSeeAboutWelcome', true],
  ['browser.startup.homepage_override.mstone', 'ignore'],
  ['startup.homepage_welcome_url', 'about:blank'],
  ['startup.homepage_welcome_url.additional', ''],
  ['datareporting.policy.dataSubmissionEnabled', false],
  ['toolkit.telemetry.reportingpolicy.firstRun', false],
  ['media.eme.enabled', true],
  ['media.gmp-widevinecdm.enabled', true],
  ['media.gmp-widevinecdm.visible', true],
  ['media.autoplay.default', 0],
  ['full-screen-api.warning.timeout', 0],
  // 1.3.7 : Firefox, une fois piloté, applique ses réglages d'essais automatiques : il se croit toujours devant (la page réagissait à la
  // manette même avec Omni par-dessus), coupe le bloqueur de fenêtres surgissantes et la protection contre les sites malveillants. Refusés.
  ['remote.prefs.recommended', false],
  // Ce qu'on garde de ces réglages : pas d'envoi de statistiques, ni reprise d'onglets, ni question à la fermeture.
  // Les conditions d'utilisation de Firefox, elles, restent affichées : c'est à la personne de les lire.
  ['datareporting.healthreport.uploadEnabled', false],
  ['browser.sessionstore.resume_from_crash', false],
  ['toolkit.startup.max_resumed_crashes', -1],
  ['browser.tabs.warnOnClose', false],
  ['browser.warnOnQuit', false]
];
// 1.3.14 : plus aucune nouvelle fenêtre (publicités surgissantes), même après un clic. Seulement pour la fenêtre ordinaire d'un site
// ajouté à la main (essayé avec Firefox 162 : « window.open », lien vers un nouvel onglet et clic fabriqué sont refusés).
const POPUP_PREFS = [['dom.popup_maximum', 0], ['dom.popup_allowed_events', ''], ['privacy.popups.showBrowserMessage', false]];
const userJs = extra => PREFS.concat(extra || []).map(([k, v]) => 'user_pref(' + JSON.stringify(k) + ', ' + JSON.stringify(v) + ');').join('\n') + '\n';

// Le même script que pour les autres navigateurs, rangé dans un « bac à sable » que la page du site ne voit pas.
const wrap = script => '(channel) => { globalThis.omniPad = channel;\n' + script + '\n}';

// o : { launch(extraArgs) → processus, url (page à ouvrir une fois Omni prêt), portFile (WebDriverBiDiServer.json du profil), fs, WebSocket, script, probe, tune (réglages de l'antipub, la première fois), log, onEvent(nom, valeur), portWait }
function createBidiPilot(o) {
  const fsx = o.fs || nodefs;
  const log = o.log || (() => {});
  const emit = (name, value) => { try { o.onEvent && o.onEvent(name, value); } catch (e) { log('Multimédia : ' + e.message); } };
  let child = null, ws = null, seq = 0, ended = false, closing = false, ready = false, opened = false;
  const waiting = new Map();
  const tops = new Set();   // les onglets ouverts
  let burst = 0, burstAt = 0, emptyTimer = null;
  let front = null, hidden = null, feeding = 0;
  // L'antipub ouvre parfois une page « merci de l'installation » : elle est refermée aussitôt.
  const addonPage = url => String(url || '').startsWith('moz-extension://') || WELCOME.test(String(url || ''));
  let held = false;   // 1.3.11 : l'antipub reçoit ses réglages (la première fois) avant que la plateforme s'ouvre
  // Pendant les réglages de l'antipub, Firefox montrerait ensuite l'onglet d'à côté : on lui redemande celui d'Omni.
  const drop = context => {
    tops.delete(context);
    quiet('browsingContext.close', { context }).then(() => { if (held && tops.size) quiet('browsingContext.activate', { context: tops.values().next().value }); });
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function call(method, params, timeout) {
    return new Promise((resolve, reject) => {
      if (!ws || ended) return reject(new Error('lien fermé'));
      const id = ++seq;
      const t = setTimeout(() => { waiting.delete(id); reject(new Error('pas de réponse : ' + method)); }, timeout || 8000);
      waiting.set(id, { resolve, reject, t });
      try { ws.send(JSON.stringify({ id, method, params: params || {} })); } catch (e) { clearTimeout(t); waiting.delete(id); reject(e); }
    });
  }
  const quiet = (...a) => call(...a).catch(() => null);

  function onMessage(m) {
    if (m.id) {
      const w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      clearTimeout(w.t);
      if (m.type === 'error' || m.error) w.reject(new Error(m.message || m.error || 'erreur')); else w.resolve(m.result || {});
      return;
    }
    const p = m.params || {};
    if (m.method === 'browsingContext.contextCreated' && !p.parent) { if (addonPage(p.url)) return drop(p.context); tops.add(p.context); clearTimeout(emptyTimer); openPage(); }
    else if (m.method === 'browsingContext.navigationStarted' && addonPage(p.url) && tops.has(p.context) && tops.size > 1) drop(p.context);
    else if (m.method === 'browsingContext.contextDestroyed' && tops.delete(p.context)) checkEmpty();
    else if (m.method === 'script.message' && p.channel === 'omniPad' && p.source && tops.has(p.source.context) && p.data && p.data.type === 'string') {
      command(p.data.value, p.source.context).catch(() => {});
    }
  }

  // Plus aucune page : le navigateur d'Omni est fermé aussi.
  function checkEmpty() {
    clearTimeout(emptyTimer);
    if (!tops.size && !closing) emptyTimer = setTimeout(() => { if (!tops.size) close(); }, 1500);
  }

  const actions = (context, list) => quiet('input.performActions', { context, actions: list });
  const keyPress = (context, value) => actions(context, [{ type: 'key', id: 'omni-touches', actions: [{ type: 'keyDown', value }, { type: 'keyUp', value }] }]);

  // La fenêtre s'est ouverte vide : la plateforme n'est chargée qu'une fois les scripts en place, pour qu'ils voient son lecteur dès le début.
  function openPage() {
    const context = tops.values().next().value;
    if (!o.url || opened || !ready || held || !context) return;
    opened = true;
    quiet('browsingContext.navigate', { context, url: o.url, wait: 'none' }, 15000);
  }

  // 1.3.11 (demandé) : Omni coche les cases sur la page d'accueil d'AdGuard (core/antipub.js), dans un onglet en arrière-plan, puis vérifie
  // sur une page neuve qu'AdGuard les a bien gardées. Cet onglet n'est pas une page de la personne : la manette ne le voit pas.
  async function tune() {
    const side = (await call('browsingContext.create', { type: 'tab', background: true })).context;
    tops.delete(side);
    const run = async expression => {
      const r = await quiet('script.evaluate', { expression, target: { context: side, sandbox: 'omni-reglages' }, awaitPromise: false }, 3000);
      return r && r.type === 'success' && r.result && r.result.type === 'string' ? r.result.value : '';
    };
    const visit = async () => {
      quiet('browsingContext.navigate', { context: side, url: o.tune.url, wait: 'none' }, 15000);
      let seen = '';
      for (let i = 0; i < 25 && !ended && !/[01]/.test(seen); i++) { await sleep(400); seen = await run(o.tune.read); }
      if (!/[01]/.test(seen)) return '';   // aucune de ces cases : la page a changé, ou n'a pas répondu
      // AdGuard montre ensuite ses vrais réglages : au moins une case s'allume (publicités de recherche l'est d'origine).
      for (let i = 0; i < 10 && !ended && !seen.includes('1'); i++) { await sleep(400); seen = await run(o.tune.read); }
      await sleep(600);
      return run(o.tune.read);
    };
    try {
      for (let i = 0; i < 5; i++) {
        const seen = await visit();
        if (!seen) return 'page d\'accueil d\'AdGuard introuvable';
        if (i && !seen.includes('0')) return 'ok';
        await run(o.tune.tick);
        await sleep(2500);
      }
      return 'cases refusées';
    } finally { quiet('browsingContext.close', { context: side }); }
  }

  async function command(payload, context) {
    const now = Date.now();
    if (now - burstAt > 1000) { burstAt = now; burst = 0; }
    if (++burst > MAX_PER_SECOND) return;
    const c = checkCommand(payload);
    if (!c) return;
    if (c.t === 'click') {
      await actions(context, [{ type: 'pointer', id: 'omni-souris', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: Math.round(c.x), y: Math.round(c.y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }]);
    } else if (c.t === 'hover') await actions(context, [{ type: 'pointer', id: 'omni-souris', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: Math.round(c.x), y: Math.round(c.y) }] }]);
    else if (c.t === 'wheel') await actions(context, [{ type: 'wheel', id: 'omni-molette', actions: [{ type: 'scroll', x: Math.round(c.x), y: Math.round(c.y), deltaX: 0, deltaY: Math.round(c.dy) }] }]);
    else if (c.t === 'key') await keyPress(context, KEYS[c.k]);
    else if (c.t === 'text') await keyPress(context, c.s);
    else if (c.t === 'back') await quiet('browsingContext.traverseHistory', { context, delta: -1 });
    else if (c.t === 'exit') await close();
    else if (c.t === 'home') { front = context; emit('home', ''); }
    else if (c.t === 'mine') emit('mine', '');
    else if (c.t === 'login' || c.t === 'check' || c.t === 'checking') {
      const tree = await quiet('browsingContext.getTree', { root: context, maxDepth: 0 });
      const top = tree && tree.contexts && tree.contexts[0];
      emit(c.t, top ? String(top.url) : '');
    } else if (c.t === 'nav') emit('nav', c);
    else emit(c.t, c.b || '');
  }

  function watch(proc) {
    child = proc;
    const gone = () => {
      if (child !== proc || ended) return;
      ended = true;
      for (const w of waiting.values()) { clearTimeout(w.t); w.reject(new Error('navigateur fermé')); }
      waiting.clear();
      clearTimeout(emptyTimer);
      if (ready) emit('closed');
    };
    proc.once('exit', gone);
    proc.once('error', gone);
  }

  // Firefox écrit le numéro du port dans le profil une fois qu'il est prêt.
  async function connect(wait) {
    const end = Date.now() + wait;
    while (Date.now() < end && !ended) {
      let port = 0;
      try { port = Number(JSON.parse(await fsx.promises.readFile(o.portFile, 'utf8')).ws_port); } catch (e) { /* pas encore écrit */ }
      if (Number.isInteger(port) && port > 0 && port < 65536) {
        const WS = o.WebSocket || globalThis.WebSocket;
        const socket = new WS('ws://127.0.0.1:' + port + '/session');
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('connexion au navigateur refusée')); });
        socket.onmessage = ev => { try { onMessage(JSON.parse(String(ev.data))); } catch (e) { /* message illisible : ignoré */ } };
        return socket;
      }
      await sleep(200);
    }
    throw new Error('le navigateur n\'a pas répondu');
  }

  async function start() {
    try { await fsx.promises.rm(o.portFile, { force: true }); } catch (e) { /* rien à retirer */ }
    watch(o.launch(['--remote-debugging-port=0']));
    ws = await connect(o.portWait || 25000);
    await call('session.new', { capabilities: {} });
    await call('session.subscribe', { events: ['browsingContext.contextCreated', 'browsingContext.contextDestroyed', 'browsingContext.navigationStarted', 'script.message'] });
    const run = { functionDeclaration: wrap(o.script), arguments: [{ type: 'channel', value: { channel: 'omniPad' } }] };
    await call('script.addPreloadScript', Object.assign({ sandbox: 'omni' }, run));
    // Mini lecteur : celui-ci vit avec la page (sans « bac à sable »), pour connaître le lecteur du site.
    const listen = o.probe ? { functionDeclaration: '() => {\n' + o.probe + '\n}' } : null;
    if (listen) await quiet('script.addPreloadScript', listen);
    const tree = await call('browsingContext.getTree', {});
    for (const c of tree.contexts || []) {
      if (addonPage(c.url)) { await quiet('browsingContext.close', { context: c.context }); continue; }
      tops.add(c.context);
      await quiet('script.callFunction', Object.assign({ target: { context: c.context, sandbox: 'omni' }, awaitPromise: false }, run));   // page déjà ouverte
      if (listen) await quiet('script.callFunction', Object.assign({ target: { context: c.context }, awaitPromise: false }, listen));
    }
    ready = true;
    // 1.3.12 : d'abord sur le bon écran, puis la plateforme (14 secondes au plus : une place refusée ne doit rien bloquer).
    if (o.place) emit('placed', await atMost(settle().catch(() => false), 14000) === true);
    if (o.tune) {
      held = true;
      // Firefox ouvre une page vide : on y écrit le mot d'attente (sans changer d'adresse, pour que « Retour » n'y ramène jamais).
      const first = tops.values().next().value;
      if (first && o.tune.hello) quiet('script.callFunction', { functionDeclaration: '(h) => { document.open(); document.write(h); document.close(); }', arguments: [{ type: 'string', value: o.tune.hello }], target: { context: first }, awaitPromise: false });
      atMost(tune().catch(e => e.message).then(r => { if (!ended && !closing) emit('tuned', r); })).then(() => { held = false; openPage(); });
    } else openPage();
    return { mode: 'port' };
  }

  // 1.3.12 (demandé) : la fenêtre, encore vide, est mise sur l'écran choisi (core/mediascreen.js). Renvoie faux si le bureau n'a pas obéi.
  async function settle() {
    const p = o.place, context = tops.values().next().value;
    if (!context) return false;
    if (p.how === 'kwin') {
      await quiet('script.callFunction', { functionDeclaration: '(t) => { document.title = t; }', arguments: [{ type: 'string', value: p.token }], target: { context, sandbox: 'omni' }, awaitPromise: false }, 3000);
      await sleep(400);   // le temps que KDE voie ce titre
      return p.move();
    }
    const look = async () => { const r = await quiet('browser.getClientWindows', {}, 3000); const l = (r && r.clientWindows) || []; return l.find(x => x.active) || l[0] || null; };
    const good = async () => covers(p.area, await look());
    for (let i = 0; i < 3; i++) { if (await good()) return true; await sleep(150); }   // elle finit peut-être de s'agrandir
    if (p.how !== 'window') return false;
    const w = await look();
    if (!w) return false;
    // Un « kiosque » refuse de quitter le plein écran : Firefox le tente 3 ou 4 secondes, puis pose la fenêtre. Elle a donc la taille exacte de l'écran.
    const at = { x: Math.round(p.area.x), y: Math.round(p.area.y), width: Math.round(p.area.width), height: Math.round(p.area.height) };
    await quiet('browser.setClientWindowState', Object.assign({ clientWindow: w.clientWindow, state: 'normal' }, at), 9000);
    await quiet('browser.setClientWindowState', { clientWindow: w.clientWindow, state: 'fullscreen' }, 3000);
    await sleep(300);
    return onScreen(p.area, await look());
  }

  // Mini lecteur : la page qui joue, sinon celle qui est en pause. Les commandes vont à cette page-là.
  let heard = null;
  const ask = async (context, expression, gesture) => {
    const r = await quiet('script.evaluate', { expression, target: { context }, awaitPromise: false, userActivation: !!gesture }, 3000);
    return r && r.type === 'success' && r.result && r.result.type === 'string' ? r.result.value : '';
  };
  async function media() {
    let best = null, at = null;
    for (const context of Array.from(tops).slice(-4)) {
      const now = probe.parse(await ask(context, probe.READ));
      if (now && (!best || (now.playing && !best.playing))) { best = now; at = context; }
    }
    heard = at;
    return best;
  }
  async function control(action) {
    const expression = probe.actScript(action);
    return !!expression && tops.has(heard) && (await ask(heard, expression, true)) === 'ok';
  }

  async function close() {
    if (closing) return;
    closing = true;
    clearTimeout(emptyTimer);
    const p = child;
    if (p && !ended) {
      const done = new Promise(resolve => p.once('exit', resolve));
      quiet('browser.close', {}, 2000);
      await Promise.race([done, sleep(4000)]);
      if (!ended) { try { p.kill(); } catch (e) { /* déjà fermé */ } }
    }
    if (ws) try { ws.close(); } catch (e) { /* fermé */ }
  }

  // Manette lue par Omni (PS5 en sans-fil sous Windows) : transmise au « bac à sable » que la page ne voit pas.
  function pad(state) {
    if (ended || !ready || (feeding > 8 && !(state && 'away' in state))) return;
    const run = { functionDeclaration: '(s) => { if (globalThis.__omniPadFeed) globalThis.__omniPadFeed(s); }', arguments: [{ type: 'string', value: JSON.stringify(state) }], awaitPromise: false };
    for (const context of Array.from(tops).slice(-4)) {
      feeding++;
      quiet('script.callFunction', Object.assign({ target: { context, sandbox: 'omni' } }, run), 1500).then(() => { feeding--; });
    }
  }
  let minimizing = null;
  const soon = promise => Promise.race([promise, new Promise(r => setTimeout(() => r(true), 900))]);
  // Revenir à Omni sans fermer : la fenêtre est réduite, la lecture continue.
  async function hide() {
    const r = await quiet('browser.getClientWindows', {});
    const list = (r && r.clientWindows) || [];
    const w = list.find(x => x.active) || list[0];
    if (!w) return false;
    hidden = { clientWindow: w.clientWindow, state: w.state || 'normal' };
    // Firefox réduit tout de suite, mais peut répondre plusieurs secondes après : on ne l'attend pas.
    minimizing = quiet('browser.setClientWindowState', { clientWindow: w.clientWindow, state: 'minimized' });
    return !!(await soon(minimizing));
  }
  async function show() {
    const context = tops.has(front) ? front : Array.from(tops).pop();
    if (!context) return false;
    if (hidden) {
      await minimizing;   // encore en train de se réduire : on attend, sinon elle se réduirait après être revenue
      await soon(quiet('browser.setClientWindowState', { clientWindow: hidden.clientWindow, state: hidden.state === 'minimized' ? 'normal' : hidden.state }));
      hidden = null;
    }
    // 1.3.7 : tant que la fenêtre n'a pas vraiment la main, Firefox peut garder cette demande plusieurs secondes : on ne l'attend pas.
    await soon(quiet('browsingContext.activate', { context }));
    return true;
  }

  // « _test » : réservé aux essais (lire une page depuis le test), jamais utilisé par Omni.
  return { start, close, media, control, pad, hide, show, running: () => !!child && !ended, mode: () => (ready ? 'port' : ''), pid: () => (child && !ended && child.pid) || 0, _test: { call, session: () => tops.values().next().value } };
}

module.exports = { createBidiPilot, userJs, PREFS, POPUP_PREFS, KEYS };
