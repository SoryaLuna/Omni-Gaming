'use strict';
// Omni Gaming 1.3.5 : le lien entre Omni et la fenêtre d'une plateforme (protocole de commande du navigateur, famille Chromium).
// Le lien passe par un tube privé entre Omni et le navigateur qu'il vient d'ouvrir : aucun autre programme ne peut s'y brancher.
// Si ce tube ne répond pas (certains Flatpaks), un port local est utilisé le temps que la fenêtre est ouverte.
// Omni ne demande jamais le contenu des pages, les témoins (cookies) ni le trafic réseau, et n'écrit aucune adresse visitée dans le journal.
// 1.3.6 (mini lecteur) : la seule chose demandée à la page est ce qui joue (core/mediaprobe.js : titre, artiste, lecture ou pause).
const nodefs = require('fs');
const probe = require('./mediaprobe');
const { covers, onScreen } = require('./mediascreen');

const KEYS = {
  Space: { key: ' ', code: 'Space', vk: 32, text: ' ' }, Escape: { key: 'Escape', code: 'Escape', vk: 27 }, Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 }, ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 }, ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 }, ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 }, f: { key: 'f', code: 'KeyF', vk: 70, text: 'f' }
};
const MAX_PER_SECOND = 90;

// 1.3.9 : sur un site ajouté à la main, les fenêtres qui surgissent vers un autre site sont des publicités. Exception : les grandes
// pages de connexion et de paiement, qui s'ouvrent aussi de cette façon.
const POPUP_OK = ['accounts.google.com', 'appleid.apple.com', 'www.facebook.com', 'm.facebook.com', 'login.live.com', 'login.microsoftonline.com', 'accounts.spotify.com', 'id.twitch.tv', 'discord.com', 'www.paypal.com', 'paypal.com', 'checkout.stripe.com'];
const BLOCK_PAGE = /^chrome-extension:\/\/[a-p]{32}\/(?:[\w-]+\/)*strictblock\.html/;   // la page « bloqué » d'un antipub
function siteOf(url) {   // « www.exemple.co.uk » → « exemple.co.uk » ; '' si ce n'est pas une page du Web
  let u;
  try { u = new URL(String(url)); } catch (e) { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  const p = u.hostname.toLowerCase().split('.');
  if (p.length < 3 || /^\d+$/.test(p[p.length - 1])) return p.join('.');
  const n = p[p.length - 1].length === 2 && /^(co|com|net|org|gov|ac)$/.test(p[p.length - 2]) ? 3 : 2;
  return p.slice(-n).join('.');
}
// 1.3.11 : la page d'accueil qu'AdGuard ouvre après son installation (son lien, puis son site).
const WELCOME = /^https:\/\/(link\.adtidy\.org\/forward\.html|([\w-]+\.)*adguard\.(com|info|app)\/.*thankyou\.html)/i;
// La plateforme attend la fin des réglages de l'antipub, 15 secondes au plus.
const atMost = (job, ms) => new Promise(done => { const t = setTimeout(done, ms || 15000); job.then(v => { clearTimeout(t); done(v); }); });
function unwantedPopup(url, allowed) {
  if (BLOCK_PAGE.test(String(url || ''))) return true;
  const site = siteOf(url);
  if (!site) return false;   // fenêtre encore vide : on attend de voir où elle va
  if (allowed.includes(site)) return false;
  let host = '';
  try { host = new URL(String(url)).hostname.toLowerCase(); } catch (e) { return false; }
  return !POPUP_OK.includes(host);
}

const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : null);

// Un ordre venu de la fenêtre : on ne garde que ce qui est prévu, avec des valeurs raisonnables.
function checkCommand(text) {
  let m;
  try { m = JSON.parse(String(text).slice(0, 300)); } catch (e) { return null; }
  if (!m || typeof m !== 'object') return null;
  if (m.t === 'click' || m.t === 'wheel' || m.t === 'hover') {
    const x = num(m.x, 0, 20000), y = num(m.y, 0, 20000);
    if (x === null || y === null) return null;
    if (m.t !== 'wheel') return { t: m.t, x, y };
    const dy = num(m.dy, -3000, 3000);
    return dy === null ? null : { t: 'wheel', x, y, dy };
  }
  if (m.t === 'key') return Object.prototype.hasOwnProperty.call(KEYS, m.k) ? { t: 'key', k: m.k } : null;
  if (m.t === 'text') return typeof m.s === 'string' && m.s.length === 1 && m.s >= ' ' ? { t: 'text', s: m.s } : null;
  if (m.t === 'pad') return typeof m.b === 'string' && /^[A-Za-z0-9]{1,8}$/.test(m.b) ? { t: 'pad', b: m.b } : null;
  // 1.3.9 : le suivi de la sélection (pour le journal) : des types d'éléments et des positions, rien d'autre.
  if (m.t === 'nav') {
    const spot = v => typeof v === 'string' && /^[A-Za-z0-9_.,\- ]{1,70}$/.test(v);
    const y = num(m.y, -100000, 10000000);
    if (!['up', 'down', 'left', 'right'].includes(m.d) || !['near', 'late', 'scroll', 'restart', 'none', 'page'].includes(m.how) || !spot(m.a) || !spot(m.b) || y === null || !/^\d{1,5}x\d{1,5}$/.test(String(m.v))) return null;
    return { t: 'nav', d: m.d, how: m.how, a: m.a, b: m.b, y, v: String(m.v) };
  }
  if (m.t === 'back' || m.t === 'exit' || m.t === 'home' || m.t === 'mine' || m.t === 'login' || m.t === 'check' || m.t === 'checking' || m.t === 'passed' || m.t === 'ready') return { t: m.t };
  return null;
}

function pipeLink(child) {
  let buf = Buffer.alloc(0), onMessage = () => {};
  const input = child.stdio && child.stdio[3], output = child.stdio && child.stdio[4];
  if (!input || !output) return null;
  input.on('error', () => {});
  output.on('error', () => {});
  output.on('data', d => {
    buf = Buffer.concat([buf, d]);
    let k;
    while ((k = buf.indexOf(0)) >= 0) {
      let m = null;
      try { m = JSON.parse(buf.slice(0, k).toString('utf8')); } catch (e) { /* message illisible : ignoré */ }
      buf = buf.slice(k + 1);
      if (m) onMessage(m);
    }
    if (buf.length > 8 * 1024 * 1024) buf = Buffer.alloc(0);
  });
  return { send: m => { try { input.write(JSON.stringify(m) + '\0'); } catch (e) { /* fermé */ } }, listen: cb => { onMessage = cb; }, close: () => { try { input.end(); } catch (e) { /* fermé */ } } };
}

// o : { launch(extraArgs, usePipe) → processus, url (page à ouvrir une fois Omni prêt), portFile, fs, WebSocket, script, probe, extension (antipub à charger), tune (ses réglages, la première fois), log, onEvent(nom, valeur), pipeWait, portWait }
function createPilot(o) {
  const fsx = o.fs || nodefs;
  const log = o.log || (() => {});
  const emit = (name, value) => { try { o.onEvent && o.onEvent(name, value); } catch (e) { log('Multimédia : ' + e.message); } };
  let child = null, link = null, seq = 0, ended = false, closing = false, mode = '', opened = false;
  const waiting = new Map();
  const sessions = new Map();   // session → cible
  const attached = new Set();
  let burst = 0, burstAt = 0, emptyTimer = null;
  const contexts = new Map();   // session → le « monde à part » du haut de la page (pour lui transmettre la manette)
  let extensionId = '', front = null, hidden = null, feeding = 0, owed = [0, 0], mainTarget = '', mainSite = '';
  const ours = url => !!extensionId && (String(url || '').startsWith('chrome-extension://' + extensionId + '/') || WELCOME.test(String(url || '')));
  let tuning = null;   // 1.3.11 : l'antipub reçoit ses réglages (la première fois) avant que la plateforme s'ouvre

  function call(method, params, sessionId, timeout) {
    return new Promise((resolve, reject) => {
      if (!link || ended) return reject(new Error('lien fermé'));
      const id = ++seq;
      const t = setTimeout(() => { waiting.delete(id); reject(new Error('pas de réponse : ' + method)); }, timeout || 8000);
      waiting.set(id, { resolve, reject, t });
      link.send(sessionId ? { id, method, params: params || {}, sessionId } : { id, method, params: params || {} });
    });
  }
  const quiet = (...a) => call(...a).catch(() => null);

  function onMessage(m) {
    if (m.id) {
      const w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      clearTimeout(w.t);
      if (m.error) w.reject(new Error(m.error.message || 'erreur')); else w.resolve(m.result || {});
      return;
    }
    const p = m.params || {};
    // Publicités qui surgissent (1.3.9, sites ajoutés à la main) : la fenêtre est refermée ; la page principale, elle, revient en arrière.
    if (o.popups && (m.method === 'Target.targetCreated' || m.method === 'Target.targetInfoChanged') && p.targetInfo && p.targetInfo.type === 'page') {
      const t = p.targetInfo;
      if (!mainTarget && !t.openerId && !ours(t.url)) mainTarget = t.targetId;
      if (t.targetId === mainTarget) {
        if (BLOCK_PAGE.test(String(t.url))) { back(t.targetId); return; }
        mainSite = siteOf(t.url) || mainSite;
      } else if (t.openerId && unwantedPopup(t.url, [siteOf(o.home), mainSite].filter(Boolean))) {
        quiet('Target.closeTarget', { targetId: t.targetId });
        emit('popup', '');
        return;
      }
    }
    // L'antipub ouvre parfois une page « merci de l'installation » : elle est refermée aussitôt.
    if ((m.method === 'Target.targetCreated' || m.method === 'Target.targetInfoChanged') && p.targetInfo && p.targetInfo.type === 'page' && ours(p.targetInfo.url)) { quiet('Target.closeTarget', { targetId: p.targetInfo.targetId }); return; }
    if (m.method === 'Runtime.executionContextCreated' && p.context && p.context.name === 'omni' && p.context.auxData && p.context.auxData.frameId === sessions.get(m.sessionId)) { contexts.set(m.sessionId, p.context.id); return; }
    if (m.method === 'Target.targetCreated' && p.targetInfo) attach(p.targetInfo).catch(() => {});
    else if (m.method === 'Target.targetDestroyed') { attached.delete(p.targetId); checkEmpty(); }
    else if (m.method === 'Target.detachedFromTarget') { sessions.delete(p.sessionId); contexts.delete(p.sessionId); }
    else if (m.method === 'Runtime.bindingCalled' && p.name === 'omniPad' && sessions.has(m.sessionId)) command(p.payload, m.sessionId).catch(() => {});
  }

  async function back(targetId) {
    const s = Array.from(sessions.keys()).find(k => sessions.get(k) === targetId);
    if (s && await goBack(s)) emit('popup', '');
  }
  // 1.3.11 : la toute première entrée est la page d'attente d'Omni. « B » sur l'accueil d'une plateforme y ramenait : écran vide.
  async function goBack(s) {
    const h = await quiet('Page.getNavigationHistory', {}, s);
    const before = h && h.entries && h.entries[h.currentIndex - 1];
    if (!before || /^(data|about):/.test(String(before.url))) return false;
    await quiet('Page.navigateToHistoryEntry', { entryId: before.id }, s);
    return true;
  }

  // Plus aucune page (fenêtre fermée à la souris ou au clavier) : le navigateur d'Omni est fermé aussi.
  function checkEmpty() {
    clearTimeout(emptyTimer);
    if (!attached.size && !closing) emptyTimer = setTimeout(() => { if (!attached.size) close(); }, 1500);
  }

  async function attach(info) {
    if (info.type !== 'page' || attached.has(info.targetId) || /^(chrome|edge|brave|vivaldi|devtools|chrome-extension):/.test(String(info.url || ''))) return;
    attached.add(info.targetId);
    clearTimeout(emptyTimer);
    const r = await call('Target.attachToTarget', { targetId: info.targetId, flatten: true });
    const s = r.sessionId;
    sessions.set(s, info.targetId);
    await quiet('Page.enable', {}, s);
    await quiet('Runtime.enable', {}, s);
    await call('Runtime.addBinding', { name: 'omniPad', executionContextName: 'omni' }, s);
    await call('Page.addScriptToEvaluateOnNewDocument', { source: o.script, worldName: 'omni', runImmediately: true }, s);
    if (o.probe) await quiet('Page.addScriptToEvaluateOnNewDocument', { source: o.probe, runImmediately: true }, s);
    // La fenêtre s'est ouverte vide : la plateforme n'est chargée qu'une fois les scripts en place, pour qu'ils voient son lecteur dès le début.
    if (o.url && !opened) {
      opened = true;
      // 1.3.12 : d'abord sur le bon écran, puis la plateforme (6 secondes au plus : une place refusée ne doit rien bloquer).
      if (o.place) emit('placed', await atMost(settle(info.targetId, s).catch(() => false), 6000) === true);
      const go = () => quiet('Page.navigate', { url: o.url }, s);
      if (tuning) tuning.then(go); else await go();
    }
  }

  // 1.3.12 (demandé) : la fenêtre, encore vide, est mise sur l'écran choisi (core/mediascreen.js). Renvoie faux si le bureau n'a pas obéi.
  async function settle(targetId, s) {
    const p = o.place;
    if (p.how === 'kwin') {
      await quiet('Runtime.evaluate', { expression: 'document.title = ' + JSON.stringify(p.token) }, s);
      await sleep(300);   // le temps que KDE voie ce titre
      return p.move();
    }
    const look = () => quiet('Browser.getWindowForTarget', { targetId });
    const seen = async test => { const w = await look(); const b = (w && w.bounds) || {}; return test(p.area, { x: b.left, y: b.top, width: b.width, height: b.height }); };
    const good = () => seen(covers);
    for (let i = 0; i < 4; i++) { if (await good()) return true; await sleep(150); }   // elle finit peut-être de s'agrandir
    if (p.how !== 'window') return false;
    for (let i = 0; i < 2; i++) {
      const w = await look();
      if (!w) return false;
      const set = async (bounds, wait) => { await quiet('Browser.setWindowBounds', { windowId: w.windowId, bounds }); await sleep(wait); };
      if (w.bounds && w.bounds.windowState !== 'normal') await set({ windowState: 'normal' }, 250);
      await set({ left: p.rect.x, top: p.rect.y, width: p.rect.width, height: p.rect.height }, 250);
      await set({ windowState: 'fullscreen' }, 500);
      if (await good()) return true;
    }
    return seen(onScreen);   // sur le bon écran sans le remplir tout à fait : ce n'est pas un refus
  }

  // 1.3.11 (demandé) : les réglages d'AdGuard (core/antipub.js), envoyés depuis une page de l'extension que le navigateur garde cachée.
  // Un navigateur trop ancien pour les pages cachées en ferait un onglet : il est refermé aussitôt (voir « ours ») et rien n'est réglé.
  async function tune() {
    const t = await call('Target.createTarget', { url: 'chrome-extension://' + extensionId + '/' + o.tune.page, background: true, hidden: true });
    try {
      const s = (await call('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId;
      const run = async (expression, wait) => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s, wait); return r.result ? r.result.value : ''; };
      for (let i = 0; !(await run('typeof chrome === "object" && !!chrome.runtime && !!chrome.runtime.sendMessage', 3000).catch(() => false)); i++) {
        if (i > 25 || ended) return 'page absente';
        await sleep(200);
      }
      return String((await run(o.tune.script, 45000)) || 'sans réponse').slice(0, 40);
    } finally { quiet('Target.closeTarget', { targetId: t.targetId }); }
  }

  async function command(payload, s) {
    const now = Date.now();
    if (now - burstAt > 1000) { burstAt = now; burst = 0; }
    if (++burst > MAX_PER_SECOND) return;
    const c = checkCommand(payload);
    if (!c) return;
    if (c.t === 'click') {
      const at = { x: c.x, y: c.y, button: 'left', clickCount: 1 };
      await quiet('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y }, s);
      await quiet('Input.dispatchMouseEvent', Object.assign({ type: 'mousePressed' }, at), s);
      await quiet('Input.dispatchMouseEvent', Object.assign({ type: 'mouseReleased' }, at), s);
    } else if (c.t === 'hover') await quiet('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y }, s);
    else if (c.t === 'wheel') await quiet('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: c.dy }, s);
    else if (c.t === 'key') {
      const k = KEYS[c.k];
      const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
      await quiet('Input.dispatchKeyEvent', Object.assign({ type: k.text ? 'keyDown' : 'rawKeyDown' }, base, k.text ? { text: k.text } : {}), s);
      await quiet('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base), s);
    } else if (c.t === 'text') await quiet('Input.insertText', { text: c.s }, s);
    else if (c.t === 'back') await goBack(s);
    else if (c.t === 'exit') await close();
    else if (c.t === 'home') { front = s; emit('home', ''); }
    else if (c.t === 'mine') emit('mine', '');
    else if (c.t === 'login' || c.t === 'check' || c.t === 'checking') {
      const h = await quiet('Page.getNavigationHistory', {}, s);
      const entry = h && h.entries && h.entries[h.currentIndex];
      emit(c.t, entry ? String(entry.url) : '');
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
      if (mode) emit('closed');
    };
    proc.once('exit', gone);
    proc.once('error', gone);
  }

  const drop = () => { const p = child; child = null; if (link) link.close(); link = null; if (p) try { p.kill(); } catch (e) { /* déjà fermé */ } };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function portLink(wait) {
    const end = Date.now() + wait;
    while (Date.now() < end && !ended) {
      let text = '';
      try { text = await fsx.promises.readFile(o.portFile, 'utf8'); } catch (e) { /* pas encore écrit */ }
      const [port, path] = text.split('\n');
      if (/^\d{2,5}$/.test(port || '') && /^\/devtools\/browser\/[0-9a-f-]+$/i.test(path || '')) {
        const WS = o.WebSocket || globalThis.WebSocket;
        const ws = new WS('ws://127.0.0.1:' + port + path);
        let cb = () => {};
        await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('connexion au navigateur refusée')); });
        ws.onmessage = ev => { try { cb(JSON.parse(String(ev.data))); } catch (e) { /* ignoré */ } };
        return { send: m => { try { ws.send(JSON.stringify(m)); } catch (e) { /* fermé */ } }, listen: f => { cb = f; }, close: () => { try { ws.close(); } catch (e) { /* fermé */ } } };
      }
      await sleep(200);
    }
    throw new Error('le navigateur n\'a pas répondu');
  }

  async function start() {
    watch(o.launch(['--remote-debugging-pipe'], true));
    link = pipeLink(child);
    try {
      if (!link) throw new Error('tube absent');
      link.listen(onMessage);
      await call('Browser.getVersion', {}, null, o.pipeWait || 9000);
      mode = 'pipe';
      // Antipub : chargé avant que la plateforme soit demandée. S'il est refusé (navigateur trop ancien), la page s'ouvre quand même.
      if (o.extension) {
        try { extensionId = String((await call('Extensions.loadUnpacked', { path: o.extension }, null, 30000)).id || ''); }
        catch (e) { log('Multimédia : ce navigateur n\'a pas accepté l\'antipub (' + e.message + ').'); }
        if (extensionId && o.tune) {
          tuning = atMost(tune().catch(e => e.message).then(r => { if (!ended && !closing) emit('tuned', r); }));
        }
      }
    } catch (e) {
      drop();
      if (!o.portFile) throw e;
      log('Multimédia : le tube privé ne répond pas, essai par un port local.');
      try { await fsx.promises.rm(o.portFile, { force: true }); } catch (x) { /* rien à retirer */ }
      await sleep(400);
      ended = false;
      opened = false;
      attached.clear();
      sessions.clear();
      contexts.clear();
      watch(o.launch(['--remote-debugging-port=0'], false));
      link = await portLink(o.portWait || 15000);
      link.listen(onMessage);
      await call('Browser.getVersion');
      mode = 'port';
    }
    await call('Target.setDiscoverTargets', { discover: true });
    const t = await call('Target.getTargets');
    for (const info of t.targetInfos || []) {
      if (info.type === 'page' && ours(info.url)) await quiet('Target.closeTarget', { targetId: info.targetId });
      else await attach(info).catch(() => {});
    }
    if (o.tune && !extensionId) emit('tuned', 'antipub absent');   // refusé par ce navigateur : la page d'attente ne reviendra pas à chaque fois
    return { mode, blocking: !!extensionId };
  }

  async function close() {
    if (closing) return;
    closing = true;
    clearTimeout(emptyTimer);
    const p = child;
    if (p && !ended) {
      const done = new Promise(resolve => p.once('exit', resolve));
      quiet('Browser.close', {}, null, 2000);
      await Promise.race([done, sleep(3500)]);
      if (!ended) { try { p.kill(); } catch (e) { /* déjà fermé */ } }
    }
    if (link) link.close();
  }

  // Mini lecteur : la page qui joue, sinon celle qui est en pause. Les commandes vont à cette page-là.
  let heard = null;
  const ask = async (s, expression, gesture) => {
    const r = await quiet('Runtime.evaluate', { expression, returnByValue: true, userGesture: !!gesture }, s, 3000);
    return r && r.result ? r.result.value : '';
  };
  async function media() {
    let best = null, at = null;
    for (const s of Array.from(sessions.keys()).slice(-4)) {
      const now = probe.parse(await ask(s, probe.READ));
      if (now && (!best || (now.playing && !best.playing))) { best = now; at = s; }
    }
    heard = at;
    return best;
  }
  async function control(action) {
    const expression = probe.actScript(action);
    return !!expression && sessions.has(heard) && (await ask(heard, expression, true)) === 'ok';
  }

  // Manette lue par Omni (PS5 en sans-fil sous Windows) : transmise au « monde à part » de la page, que le site ne voit pas.
  function pad(state) {
    if (ended) return;
    // Le pavé tactile envoie des déplacements : quand la page est occupée, ils s'additionnent au lieu d'être perdus (le curseur sautait).
    if (state && state.touch) {
      owed = [owed[0] + state.touch[0], owed[1] + state.touch[1]];
      if (feeding > 8) return;
      state = { touch: owed };
      owed = [0, 0];
    } else if (feeding > 8 && !(state && 'away' in state)) return;
    const expression = 'globalThis.__omniPadFeed && globalThis.__omniPadFeed(' + JSON.stringify(JSON.stringify(state)) + ')';   // la page reçoit un texte
    for (const [s, contextId] of Array.from(contexts).slice(-4)) {
      feeding++;
      quiet('Runtime.evaluate', { expression, contextId }, s, 1500).then(() => { feeding--; });
    }
  }
  // Revenir à Omni sans fermer : la fenêtre est réduite, la lecture continue, et l'ordinateur rend la main à la fenêtre du dessous.
  const frontSession = () => (sessions.has(front) ? front : Array.from(sessions.keys()).pop());
  async function hide() {
    const s = frontSession();
    const w = s ? await quiet('Browser.getWindowForTarget', { targetId: sessions.get(s) }) : null;
    if (!w) return false;
    hidden = { windowId: w.windowId, state: (w.bounds && w.bounds.windowState) || 'normal' };
    // Chrome ne réduit pas une fenêtre en plein écran ou agrandie : elle repasse d'abord en taille normale.
    if (hidden.state !== 'normal' && hidden.state !== 'minimized') await quiet('Browser.setWindowBounds', { windowId: w.windowId, bounds: { windowState: 'normal' } });
    return !!(await quiet('Browser.setWindowBounds', { windowId: w.windowId, bounds: { windowState: 'minimized' } }));
  }
  async function show() {
    const s = frontSession();
    if (!s) return false;
    if (hidden) {
      await quiet('Browser.setWindowBounds', { windowId: hidden.windowId, bounds: { windowState: 'normal' } });
      // Le gestionnaire de fenêtres prend un instant : le plein écran est redemandé s'il n'a pas pris.
      if (hidden.state !== 'normal' && hidden.state !== 'minimized') {
        for (let i = 0; i < 3; i++) {
          await new Promise(r => setTimeout(r, 200));
          await quiet('Browser.setWindowBounds', { windowId: hidden.windowId, bounds: { windowState: hidden.state } });
          await new Promise(r => setTimeout(r, 100));
          const w = await quiet('Browser.getWindowForTarget', { targetId: sessions.get(s) });
          if (!w || !w.bounds || w.bounds.windowState === hidden.state) break;
        }
      }
      hidden = null;
    }
    await quiet('Target.activateTarget', { targetId: sessions.get(s) });
    await quiet('Page.bringToFront', {}, s);
    return true;
  }

  // « _test » : réservé aux essais (lire une page depuis le test), jamais utilisé par Omni.
  return { start, close, media, control, pad, hide, show, running: () => !!child && !ended, mode: () => mode, pid: () => (child && !ended && child.pid) || 0, _test: { call, session: () => sessions.keys().next().value } };
}

module.exports = { createPilot, checkCommand, unwantedPopup, siteOf, KEYS, MAX_PER_SECOND, WELCOME, atMost };
