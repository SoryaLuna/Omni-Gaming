'use strict';
// Connexion à Steam par une fenêtre web : on se connecte sur le vrai site de Steam, comme dans un navigateur.
// Omni Gaming ne voit jamais le mot de passe : il garde seulement la session (cookies) dans un espace
// séparé du reste de l'application, et s'en sert pour lire la liste des jeux du compte.
const { BrowserWindow, session } = require('electron');
const { steamIdFromCookie, cookieTokenExpiry, tokenFromCookie } = require('./core/steam');

const PARTITION = 'persist:steam';
const LOGIN_URL = 'https://steamcommunity.com/login/home/?goto=' + encodeURIComponent('/my/games/?tab=all');
const { showSite } = require('./core/sitetitle');
const POLL_MS = 1000;
const STORE_WAIT_MS = 5000; // temps laissé à Steam pour poser aussi la session de sa boutique avant de fermer
const REFRESH_URL = 'https://store.steampowered.com/';
const REFRESH_SETTLE_MS = 5000; // après le chargement de la page, temps laissé au site de Steam pour renouveler la session
const REFRESH_MAX_MS = 20000;
const PAGE_MAX_MS = 20000;

// Seules les pages de Steam peuvent s'ouvrir dans la fenêtre de connexion.
function isSteamPage(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)(steamcommunity\.com|steampowered\.com)$/i.test(u.hostname);
  } catch (e) {
    return false;
  }
}

// Seules deux adresses de lecture sont permises (jamais d'adresse venant d'ailleurs).
function isReadableUrl(url) {
  return /^https:\/\/(steamcommunity\.com|store\.steampowered\.com)\//.test(String(url || ''));
}

function createSteamSession(opts) {
  const o = opts || {};
  const getParent = o.getParent || (() => null);
  const log = o.log || (() => {});
  const pollMs = o.pollMs || POLL_MS;
  const storeWaitMs = o.storeWaitMs === undefined ? STORE_WAIT_MS : o.storeWaitMs;
  let configured = false;
  let pending = null;

  const ses = () => session.fromPartition(PARTITION);

  function configure() {
    if (configured) return;
    configured = true;
    const s = ses();
    s.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    // Un site peut refuser un navigateur qui se présente comme « Electron » : on se présente comme Chrome.
    try {
      const ua = s.getUserAgent().replace(/\s(?!AppleWebKit|Chrome|Safari|Mozilla|Version)[A-Za-z][\w.-]*\/\d[\w.]*(?=\s|$)/g, '');
      s.setUserAgent(ua);
    } catch (e) { log('Agent utilisateur Steam inchangé : ' + e.message); }
  }

  async function status() {
    configure();
    const cookies = await ses().cookies.get({ name: 'steamLoginSecure' });
    for (const c of cookies) {
      const id = steamIdFromCookie(c.value);
      if (id) return { loggedIn: true, steamId: id };
    }
    return { loggedIn: false, steamId: '' };
  }

  function login() {
    if (pending) return pending;
    configure();
    pending = new Promise(resolve => {
      const parent = getParent();
      const w = new BrowserWindow({
        width: 560, height: 800,
        parent: parent || undefined, modal: !!parent,
        show: false, autoHideMenuBar: true,
        title: 'Connexion à Steam',
        backgroundColor: '#171a21',
        webPreferences: {
          partition: PARTITION,
          contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false
        }
      });
      let done = false;
      let timer = null;
      const finish = result => {
        if (done) return;
        done = true;
        clearInterval(timer);
        pending = null;
        try { if (!w.isDestroyed()) w.close(); } catch (e) { /* déjà fermée */ }
        resolve(result);
      };

      w.once('ready-to-show', () => w.show());
      showSite(w, 'Connexion à Steam', LOGIN_URL);
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      const guard = (e, url) => { if (!isSteamPage(url)) { e.preventDefault(); log('Navigation refusée dans la fenêtre Steam.'); } };
      w.webContents.on('will-navigate', guard);
      w.webContents.on('will-redirect', guard);
      w.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
        if (isMainFrame && code !== -3) log('Page de connexion Steam non chargée : ' + desc + ' (' + code + ')');
      });
      w.on('closed', () => finish({ ok: false, canceled: true }));

      // Dès que le cookie de connexion apparaît, c'est presque fini : on laisse quelques secondes à Steam pour
      // poser aussi la session de sa boutique, puis la fenêtre se ferme toute seule.
      let seenAt = 0;
      let ticking = false;
      timer = setInterval(async () => {
        if (ticking || done) return;
        ticking = true;
        try {
          const cookies = await ses().cookies.get({ name: 'steamLoginSecure' });
          let id = '';
          let store = false;
          for (const c of cookies) {
            const cid = steamIdFromCookie(c.value);
            if (!cid) continue;
            id = id || cid;
            if (/(^|\.)steampowered\.com$/i.test(String(c.domain || ''))) store = true;
          }
          if (id) {
            if (!seenAt) seenAt = Date.now();
            if (store || Date.now() - seenAt >= storeWaitMs) {
              if (typeof ses().cookies.flushStore === 'function') await ses().cookies.flushStore();
              finish({ ok: true, steamId: id });
            }
          }
        } catch (e) { log('Lecture de la session Steam : ' + e.message); }
        ticking = false;
      }, pollMs);

      Promise.resolve(w.loadURL(LOGIN_URL)).catch(e => {
        if (e && (e.code === 'ERR_ABORTED' || e.errno === -3)) return; // redirection normale
        log('Ouverture de la page de connexion : ' + (e && e.message ? e.message : e));
      });
    });
    return pending;
  }

  // Faits sans donnée personnelle sur la session, pour le journal : pour chaque site de Steam, dans combien d'heures le jeton de
  // connexion expire (négatif = déjà expiré), et si le jeton de renouvellement est là. Jamais la valeur d'un cookie.
  async function diagnose() {
    configure();
    const all = await ses().cookies.get({});
    const now = Date.now() / 1000;
    const parts = [];
    for (const c of all) {
      if (c.name === 'steamLoginSecure') {
        const exp = cookieTokenExpiry(c.value);
        const host = String(c.domain || '?').replace(/^\./, '');
        parts.push(host + ' : ' + (exp ? (exp > now ? 'valide encore ' + Math.round((exp - now) / 360) / 10 + ' h' : 'expiré depuis ' + Math.round((now - exp) / 360) / 10 + ' h') : 'durée illisible'));
      }
    }
    const refresh = all.some(c => /^steamRefresh/i.test(c.name));
    return (parts.length ? parts.join(' ; ') : 'aucun cookie de connexion') + ' · jeton de renouvellement ' + (refresh ? 'présent' : 'absent');
  }

  // Les jetons web encore valides de la session (cookies « steamLoginSecure » de la boutique et de la communauté), le plus durable d'abord.
  // Sert à interroger l'API officielle de Steam, en son nom et jamais ailleurs. Aucune requête ici ; les valeurs ne sont jamais écrites dans le journal.
  async function cookieTokens() {
    configure();
    const now = Date.now() / 1000;
    const found = [];
    for (const c of await ses().cookies.get({ name: 'steamLoginSecure' })) {
      if (c.name !== 'steamLoginSecure' || !/(^|\.)(steampowered\.com|steamcommunity\.com)$/i.test(String(c.domain || ''))) continue;
      const token = tokenFromCookie(c.value);
      if (!token) continue;
      const exp = cookieTokenExpiry(c.value);
      if (exp && exp <= now + 30) continue;   // déjà expiré : l'API le refuserait
      found.push({ token, exp: exp || 0 });
    }
    found.sort((a, b) => b.exp - a.exp);
    return Array.from(new Set(found.map(f => f.token)));
  }

  // Plus grande fin de validité (en secondes) des jetons de la boutique, 0 si aucun.
  async function storeExpiry() {
    let best = 0;
    for (const c of await ses().cookies.get({ name: 'steamLoginSecure' })) {
      if (c.name === 'steamLoginSecure' && /(^|\.)steampowered\.com$/i.test(String(c.domain || ''))) best = Math.max(best, cookieTokenExpiry(c.value));
    }
    return best;
  }

  // Le jeton de connexion dure environ 24 h ; le site de Steam le renouvelle tout seul quand une vraie page s'ouvre.
  // On ouvre donc la boutique dans une fenêtre cachée (même session, mêmes protections que la fenêtre de connexion), on attend
  // que le jeton soit renouvelé (ou quelques secondes après le chargement), puis on la ferme. Aucun mot de passe n'intervient.
  let refreshing = null;
  function refresh() {
    if (refreshing) return refreshing;
    configure();
    refreshing = new Promise(async resolve => {
      let before = 0;
      try { before = await storeExpiry(); } catch (e) { /* illisible */ }
      let w;
      try {
        w = new BrowserWindow({
          width: 900, height: 700, show: false, autoHideMenuBar: true, title: 'Steam',
          webPreferences: {
            partition: PARTITION,
            contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, backgroundThrottling: false
          }
        });
      } catch (e) {
        refreshing = null;
        resolve({ ok: false, reason: e && e.message ? e.message : 'fenêtre impossible' });
        return;
      }
      let done = false;
      let timer = null;
      let settle = null;
      let killer = null;
      const finish = async result => {
        if (done) return;
        done = true;
        clearInterval(timer); clearTimeout(settle); clearTimeout(killer);
        try { if (typeof ses().cookies.flushStore === 'function') await ses().cookies.flushStore(); } catch (e) { /* tant pis */ }
        try { if (!w.isDestroyed()) w.close(); } catch (e) { /* déjà fermée */ }
        refreshing = null;
        resolve(result);
      };
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      const guard = (e, url) => { if (!isSteamPage(url)) { e.preventDefault(); log('Navigation refusée dans la fenêtre Steam.'); } };
      w.webContents.on('will-navigate', guard);
      w.webContents.on('will-redirect', guard);
      w.webContents.on('did-finish-load', () => {
        if (done || settle) return;
        settle = setTimeout(async () => {
          let after = 0;
          try { after = await storeExpiry(); } catch (e) { /* illisible */ }
          finish({ ok: true, renewed: after > before });
        }, o.refreshSettleMs === undefined ? REFRESH_SETTLE_MS : o.refreshSettleMs);
      });
      w.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
        if (isMainFrame && code !== -3) log('Page Steam non chargée : ' + desc + ' (' + code + ')');
      });
      w.on('closed', () => finish({ ok: false, reason: 'fenêtre fermée' }));
      // dès que le jeton est renouvelé, inutile d'attendre davantage
      timer = setInterval(async () => {
        try {
          const now = await storeExpiry();
          if (now > before && now > Date.now() / 1000) finish({ ok: true, renewed: true });
        } catch (e) { /* on réessaie au prochain tour */ }
      }, o.pollMs || POLL_MS);
      killer = setTimeout(() => finish({ ok: false, reason: 'délai dépassé' }), o.refreshMaxMs || REFRESH_MAX_MS);
      Promise.resolve(w.loadURL(REFRESH_URL)).catch(e => {
        if (e && (e.code === 'ERR_ABORTED' || e.errno === -3)) return;
        log('Ouverture de la boutique Steam : ' + (e && e.message ? e.message : e));
      });
    });
    return refreshing;
  }

  // Lit une page de Steam dans une vraie fenêtre (cachée) : toute la session est envoyée comme dans un navigateur, et le site peut
  // exécuter ses propres scripts. Sert quand une requête directe n'est pas reconnue. Une page à la fois ; texte = contenu affiché.
  let pageQueue = Promise.resolve();
  function fetchTextInPage(url) {
    const job = pageQueue.then(() => readPage(url), () => readPage(url));
    pageQueue = job.catch(() => {});
    return job;
  }
  // Ouvre une page légère du même site (par défaut son robots.txt), puis y fait la requête interne vers « url ».
  function fetchTextFromPage(url, pageUrl) {
    let base = pageUrl;
    try { if (!base) base = new URL(url).origin + '/robots.txt'; } catch (e) { return Promise.reject(new Error('Adresse non autorisée.')); }
    const job = pageQueue.then(() => readPage(base, url), () => readPage(base, url));
    pageQueue = job.catch(() => {});
    return job;
  }

  // pageUrl = page à ouvrir ; si « inner » est donné, on y exécute une requête interne du site (comme le fait Steam lui-même) vers cette adresse.
  function readPage(url, inner) {
    if (!isReadableUrl(url)) return Promise.reject(new Error('Adresse non autorisée.'));
    if (inner && (!isReadableUrl(inner) || new URL(inner).origin !== new URL(url).origin)) return Promise.reject(new Error('Adresse non autorisée.'));
    configure();
    return new Promise((resolve, reject) => {
      let w;
      try {
        w = new BrowserWindow({
          width: 900, height: 700, show: false, autoHideMenuBar: true, title: 'Steam',
          webPreferences: {
            partition: PARTITION,
            contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, backgroundThrottling: false
          }
        });
      } catch (e) { reject(new Error('fenêtre impossible : ' + (e && e.message ? e.message : e))); return; }
      let done = false;
      let killer = null;
      const end = (err, value) => {
        if (done) return;
        done = true;
        clearTimeout(killer);
        try { if (!w.isDestroyed()) w.close(); } catch (e) { /* déjà fermée */ }
        if (err) reject(err); else resolve(value);
      };
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      const guard = (e, target) => { if (!isSteamPage(target)) { e.preventDefault(); log('Navigation refusée dans la fenêtre Steam.'); } };
      w.webContents.on('will-navigate', guard);
      w.webContents.on('will-redirect', guard);
      w.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
        if (isMainFrame && code !== -3) end(new Error('page non chargée : ' + desc + ' (' + code + ')'));
      });
      w.webContents.on('did-finish-load', () => {
        // petit délai : les scripts de la page ont le temps de renouveler la session ou d'afficher leur contenu
        setTimeout(async () => {
          if (done) return;
          try {
            let finalUrl = '';
            try { finalUrl = w.webContents.getURL(); } catch (e) { /* inconnue */ }
            if (inner) {
              // requête du site vers lui-même : mêmes cookies, mêmes en-têtes qu'un script de Steam (origine identique)
              const code = '(async()=>{const r=await fetch(' + JSON.stringify(inner) + ',{credentials:"include",cache:"no-store",headers:{"Accept":"application/json, text/plain, */*","X-Requested-With":"XMLHttpRequest"}});' +
                'return {status:r.status,text:await r.text()};})()';
              const r = await w.webContents.executeJavaScript(code);
              end(null, { ok: !!(r && r.status < 400), status: r && r.status || 0, url: inner, text: String(r && r.text || '') });
              return;
            }
            const text = await w.webContents.executeJavaScript('document.body ? document.body.innerText : ""');
            let title = '';
            try { title = typeof w.webContents.getTitle === 'function' ? w.webContents.getTitle() : ''; } catch (e) { /* inconnu */ }
            end(null, { ok: true, status: 200, url: finalUrl, text: String(text || ''), title: String(title || '') });
          } catch (e) { end(new Error('page illisible : ' + (e && e.message ? e.message : e))); }
        }, o.pageSettleMs === undefined ? 800 : o.pageSettleMs);
      });
      w.on('closed', () => end(new Error('fenêtre fermée')));
      killer = setTimeout(() => end(new Error('délai dépassé')), o.pageMaxMs || PAGE_MAX_MS);
      Promise.resolve(w.loadURL(url, { extraHeaders: 'Cache-Control: no-cache\nPragma: no-cache' })).catch(e => {
        if (e && (e.code === 'ERR_ABORTED' || e.errno === -3)) return;
        end(new Error('ouverture impossible : ' + (e && e.message ? e.message : e)));
      });
    });
  }

  async function logout() {
    configure();
    await ses().clearStorageData();
    return { ok: true };
  }

  // Steam choisit la langue des pages avec le cookie « Steam_Language » (qui peut passer avant « &l=french » de l'adresse) :
  // quand une langue est demandée, on l'écrit dans la session propre à Omni (jamais ailleurs).
  async function setSiteLanguage(url, language) {
    if (!/^[a-z]{3,12}$/.test(String(language || ''))) return;
    try {
      const u = new URL(url);
      if (!/(^|\.)(steamcommunity\.com|steampowered\.com)$/.test(u.hostname)) return;
      await ses().cookies.set({ url: 'https://' + u.hostname + '/', name: 'Steam_Language', value: language, path: '/', secure: true, sameSite: 'no_restriction' });
    } catch (e) { log('Langue de la session Steam : ' + (e && e.message ? e.message : e)); }
  }

  async function fetchText(url, opts) {
    if (!isReadableUrl(url)) throw new Error('Adresse non autorisée.');
    configure();
    if (opts && opts.language) await setSiteLanguage(url, opts.language);
    // 0.37 : « no-store » : jamais de réponse gardée en mémoire par le navigateur intégré. Sans cela, une ancienne liste de jeux ou d'anciens
    // succès pouvaient ressortir tels quels, d'où des heures de jeu et des succès qui ne bougeaient plus.
    const res = await ses().fetch(url, {
      redirect: 'follow',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Accept-Language': opts && opts.language === 'english' ? 'en-US,en;q=0.9' : 'fr-FR,fr;q=0.9,en;q=0.8', 'Cache-Control': 'no-cache', Pragma: 'no-cache' }
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, url: res.url, text };
  }

  return { status, login, logout, fetchText, fetchTextInPage, fetchTextFromPage, refresh, diagnose, cookieTokens };
}

module.exports = { createSteamSession, isSteamPage, isReadableUrl, PARTITION, LOGIN_URL };
