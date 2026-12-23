'use strict';
// Connexion à un service (GOG, Amazon…) par une fenêtre web : la page officielle du service, comme dans un navigateur.
// À la fin, le service renvoie un code à usage unique (lu dans l'adresse) ; il est confié à l'outil libre correspondant.
// Omni Gaming ne voit jamais le mot de passe, et le code n'est jamais écrit dans le journal.
const { BrowserWindow, session } = require('electron');
const { showSite } = require('./core/sitetitle');

function isHttps(url) {
  try { return new URL(url).protocol === 'https:'; } catch (e) { return false; }
}

// opts : { title, partition, getParent, log, codeFromUrl(url) -> code | '' (facultatif),
//          poll() -> Promise<bool> (facultatif : appelé toutes les quelques secondes, vrai = connexion faite) }
function createWebLogin(opts) {
  const o = opts || {};
  const getParent = o.getParent || (() => null);
  const log = o.log || (() => {});
  const codeFromUrl = o.codeFromUrl || (() => '');
  const pollMs = o.pollMs || 3000;
  const partition = o.partition;
  const diag = o.diag === true;
  let configured = false;
  let pending = null;
  const ses = () => session.fromPartition(partition);

  function configure() {
    if (configured) return;
    configured = true;
    ses().setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    // Un site peut refuser un navigateur qui se présente comme « Electron » : on se présente comme Chrome.
    try {
      ses().setUserAgent(ses().getUserAgent().replace(/\s(?!AppleWebKit|Chrome|Safari|Mozilla|Version)[A-Za-z][\w.-]*\/\d[\w.]*(?=\s|$)/g, ''));
    } catch (e) { log('Agent utilisateur inchangé : ' + e.message); }
  }

  // Diagnostic (journal.txt) : pendant la connexion, les requêtes refusées par le site (HTTP 400 et plus, erreurs réseau) sont notées
  // sans leurs paramètres (jamais d'identifiant, de jeton ni de contenu) : c'est ce qui permet de comprendre un « erreur d'envoi ».
  function startDiagnostics() {
    if (!diag) return () => {};
    const wr = ses().webRequest;
    if (!wr || typeof wr.onCompleted !== 'function') return () => {};
    const seen = new Set();
    const note = line => {
      if (seen.has(line) || seen.size >= 30) return;
      seen.add(line);
      log('Fenêtre de connexion : ' + line);
    };
    const where = d => { try { const u = new URL(d.url); return u.hostname + u.pathname.slice(0, 80); } catch (e) { return '?'; } };
    try {
      wr.onCompleted({ urls: ['https://*/*'] }, d => {
        if (d.statusCode >= 400 && ['xhr', 'mainFrame', 'subFrame', 'script', 'other'].includes(d.resourceType)) note(d.method + ' ' + where(d) + ' → HTTP ' + d.statusCode + ' (' + d.resourceType + ')');
      });
      wr.onErrorOccurred({ urls: ['https://*/*'] }, d => {
        if (d.error && d.error !== 'net::ERR_ABORTED') note(d.method + ' ' + where(d) + ' → ' + d.error);
      });
    } catch (e) { return () => {}; }
    return () => { try { wr.onCompleted(null); wr.onErrorOccurred(null); } catch (e) { /* déjà retiré */ } };
  }

  function login(startUrl, pollFn) {
    const poll = typeof pollFn === 'function' ? pollFn : o.poll;
    if (pending) return pending;
    if (!isHttps(startUrl)) return Promise.resolve({ ok: false, message: 'Adresse de connexion invalide.' });
    configure();
    const stopDiagnostics = startDiagnostics();
    pending = new Promise(resolve => {
      const parent = getParent();
      const w = new BrowserWindow({
        width: 560, height: 820,
        parent: parent || undefined, modal: !!parent,
        show: false, autoHideMenuBar: true,
        title: o.title || 'Connexion',
        backgroundColor: '#121212',
        webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false }
      });
      let done = false;
      let timer = null;
      const finish = result => {
        if (done) return;
        done = true;
        if (timer) clearInterval(timer);
        stopDiagnostics();
        pending = null;
        try { if (!w.isDestroyed()) w.close(); } catch (e) { /* déjà fermée */ }
        resolve(result);
      };
      w.once('ready-to-show', () => w.show());
      showSite(w, o.title || 'Connexion', startUrl);
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

      const inspect = (e, url) => {
        const code = codeFromUrl(url);
        if (code) {
          if (e && e.preventDefault) e.preventDefault();
          finish({ ok: true, code });
          return;
        }
        if (!isHttps(url)) {
          if (e && e.preventDefault) e.preventDefault();
          log('Navigation refusée dans la fenêtre de connexion.');
        }
      };
      w.webContents.on('will-navigate', inspect);
      w.webContents.on('will-redirect', inspect);
      w.webContents.on('did-navigate', (_e, url) => { const c = codeFromUrl(url); if (c) finish({ ok: true, code: c }); });
      w.webContents.on('did-redirect-navigation', (_e, url) => { const c = codeFromUrl(url); if (c) finish({ ok: true, code: c }); });
      w.webContents.on('did-fail-load', (_e, errCode, desc, url, isMainFrame) => {
        if (!isMainFrame) return;
        const code = codeFromUrl(url);
        if (code) { finish({ ok: true, code }); return; }
        if (errCode !== -3) log('Page de connexion non chargée : ' + desc + ' (' + errCode + ')');
      });
      w.on('closed', () => finish({ ok: false, canceled: true }));

      if (typeof poll === 'function') {
        let ticking = false;
        timer = setInterval(async () => {
          if (ticking || done) return;
          ticking = true;
          try { if (await poll()) finish({ ok: true }); } catch (e) { /* on réessaie au prochain passage */ }
          ticking = false;
        }, pollMs);
      }

      Promise.resolve(w.loadURL(startUrl)).catch(e => {
        if (e && (e.code === 'ERR_ABORTED' || e.errno === -3)) return;
        log('Ouverture de la page de connexion : ' + (e && e.message ? e.message : e));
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

module.exports = { createWebLogin };
