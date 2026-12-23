'use strict';
// Connexion à Epic Games par une fenêtre web : la page officielle d'Epic, comme dans un navigateur.
// À la fin, Epic renvoie un code à usage unique ; on le donne à Legendary, qui ouvre la session.
// Omni Gaming ne voit jamais le mot de passe, et le code n'est jamais écrit dans le journal.
const { BrowserWindow, session } = require('electron');
const { LOGIN_URL, LOGIN_USER_AGENT, codeFromUrl, codeFromRedirectPage } = require('./core/epic');
const { showSite } = require('./core/sitetitle');

const PARTITION = 'persist:epic';

// Pages permises : https uniquement (Epic propose aussi de se connecter avec Google, Xbox, PlayStation...).
// L'adresse « localhost » de fin n'est jamais ouverte : on y lit seulement le code.
function isAllowedPage(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname !== 'localhost';
  } catch (e) {
    return false;
  }
}

function isRedirectPage(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)epicgames\.com$/i.test(u.hostname) && u.pathname === '/id/api/redirect';
  } catch (e) {
    return false;
  }
}

function createEpicLogin(opts) {
  const o = opts || {};
  const getParent = o.getParent || (() => null);
  const log = o.log || (() => {});
  let configured = false;
  let pending = null;
  const ses = () => session.fromPartition(PARTITION);

  function configure() {
    if (configured) return;
    configured = true;
    ses().setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  }

  function login() {
    if (pending) return pending;
    configure();
    pending = new Promise(resolve => {
      const parent = getParent();
      const w = new BrowserWindow({
        width: 560, height: 820,
        parent: parent || undefined, modal: !!parent,
        show: false, autoHideMenuBar: true,
        title: 'Connexion à Epic Games',
        backgroundColor: '#121212',
        webPreferences: {
          partition: PARTITION,
          contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false
        }
      });
      let done = false;
      const finish = result => {
        if (done) return;
        done = true;
        pending = null;
        try { if (!w.isDestroyed()) w.close(); } catch (e) { /* déjà fermée */ }
        resolve(result);
      };

      w.once('ready-to-show', () => w.show());
      showSite(w, 'Connexion à Epic Games', LOGIN_URL);
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

      const inspect = (e, url) => {
        const code = codeFromUrl(url);
        if (code) {
          if (e && e.preventDefault) e.preventDefault();
          finish({ ok: true, code });
          return;
        }
        if (!isAllowedPage(url)) {
          if (e && e.preventDefault) e.preventDefault();
          log('Navigation refusée dans la fenêtre Epic.');
        }
      };
      w.webContents.on('will-navigate', inspect);
      w.webContents.on('will-redirect', inspect);
      w.webContents.on('did-fail-load', (_e, errCode, desc, url, isMainFrame) => {
        if (!isMainFrame) return;
        const code = codeFromUrl(url);
        if (code) { finish({ ok: true, code }); return; }
        if (errCode !== -3) log('Page de connexion Epic non chargée : ' + desc + ' (' + errCode + ')');
      });
      // Autre fin possible : une page JSON qui contient « authorizationCode ».
      w.webContents.on('did-finish-load', async () => {
        if (done) return;
        let url = '';
        try { url = w.webContents.getURL(); } catch (e) { return; }
        const code = codeFromUrl(url);
        if (code) { finish({ ok: true, code }); return; }
        if (!isRedirectPage(url)) return;
        try {
          const text = await w.webContents.executeJavaScript('document.body ? document.body.innerText : ""', false);
          const c = codeFromRedirectPage(text);
          if (c) finish({ ok: true, code: c });
        } catch (e) { log('Lecture de la page de fin Epic : ' + e.message); }
      });
      w.on('closed', () => finish({ ok: false, canceled: true }));

      w.webContents.setUserAgent(LOGIN_USER_AGENT);
      Promise.resolve(w.loadURL(LOGIN_URL)).catch(e => {
        if (e && (e.code === 'ERR_ABORTED' || e.errno === -3)) return;
        log('Ouverture de la page de connexion Epic : ' + (e && e.message ? e.message : e));
      });
    });
    return pending;
  }

  async function clear() {
    configure();
    await ses().clearStorageData();
    return { ok: true };
  }

  return { login, clear };
}

module.exports = { createEpicLogin, isAllowedPage, isRedirectPage, PARTITION };
