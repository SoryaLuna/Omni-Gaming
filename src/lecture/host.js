// SPDX-License-Identifier: GPL-3.0-or-later
// 1.4.5 (demandé) : « Lecture » (Marque-Page 2.0) dans Omni, page Multimédia. Reprend le code de Marque-Page : les écrans vivent dans une
// vue à part posée dans la fenêtre d'Omni (elle couvre toute la fenêtre pendant la lecture), le site lu dans une seconde vue sous la barre.
// Aucun site de lecture n'est nommé dans le code. La synchro Koofr ne contient que les lectures et les sites ajoutés.
'use strict';
const fs = require('fs');
const path = require('path');
const urls = require('./core/urls');
const library = require('./core/library');
const network = require('./core/network');
const { Store, SITES, READS } = require('./core/store');
const { Session } = require('./core/session');
const { Syncer } = require('./core/syncer');
const { receive } = require('./core/local');
const { Covers, MAX_BYTES } = require('./core/covers');
const codes = require('./assets/codes');
const B = require('./books/formats');
const { createBookStore, fileSource } = require('../core/books');   // 2.0.1 : les livres en fichiers (PDF, EPUB, CBZ, CBR)
const bookAssets = require('./books/assets');

const BAR = 56;        // hauteur de la barre de lecture (identique dans ui.css)
const COLUMN = 900;    // largeur de la colonne de lecture
const FOOT = 90;       // mode console : hauteur de la barre des boutons de la manette, en bas (identique dans ui.css)
const STEP = { up: -240, down: 240, lt: -760, rt: 760 };   // défilement à la manette
const TICK_MS = 700;
const PROBE_MS = [1000, 2000, 3000, 5000];
const RETRIES = 3;
const CALM_MS = 30000;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const WEB = /^https?:\/\//i;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// env : { app, WebContentsView, session, ipcMain, safeStorage, net, nativeImage, dialog, powerMonitor, dir, adblock,
//         getWindow, getZoom, toOmni(message), log }
function createLectureHost(env) {
  const { WebContentsView, ipcMain, safeStorage, net, nativeImage, dialog } = env;
  const dir = env.dir;
  const asset = name => fs.readFileSync(path.join(__dirname, 'assets', name), 'utf8');
  let store = null, syncer = null, covers = null, script = '', finder = '', blocks = null, siteSession = null;
  let relayNoted = false;   // une seule ligne dans le journal
  let ui = null, uiReady = false, attached = false, covered = false, rect = null, theme = null, pendingOpen = null;
  let opening = false;
  let reading = null;
  let turn = 0;   // chaque ouverture ou fermeture de la page : une fermeture dépassée par une nouvelle ouverture ne retire rien
  let hooked = null;   // fenêtre déjà suivie (taille, plein écran)
  let books = null, bookView = null, bookSession = null;   // 2.0.1 : bibliothèque de livres et lecteur ouvert

  const win = () => env.getWindow();
  const zoom = () => Number(env.getZoom && env.getZoom()) || 1;
  const send = (type, data) => {
    if (ui && uiReady && !ui.webContents.isDestroyed()) ui.webContents.send('ui', Object.assign({ type }, data));
  };
  const toast = message => send('toast', { message });
  const onTv = () => !!(theme && theme.console);   // mode console : la barre du haut est remplacée par les boutons de la manette, en bas
  const light = () => Math.min(100, Math.max(20, Math.round(Number(store.option('light', 100))) || 100));
  const isFull = () => { const w = win(); return !!w && (w.isFullScreen() || (reading && reading.htmlFull)); };
  // 2.0.3 : la page affichée devant garde la main. En mode console, c'est elle qui reçoit la manette et la transmet à Omni (padrelay.js),
  // qui renvoie ensuite les touches à la bonne page (voir pad plus bas). Quand un menu d'Omni passe devant, ou à la fermeture, Omni la reprend.
  function giveFocus(wc) {
    if (wc && !wc.isDestroyed()) wc.focus();
  }
  function focusOmni() {
    const w = win();
    if (onTv() && w && !w.isDestroyed()) w.webContents.focus();
  }

  /* ---------- démarrage ---------- */

  function init() {
    if (store) return;
    fs.mkdirSync(dir, { recursive: true });
    store = new Store(path.join(dir, 'lectures.json'));
    script = asset('position.js');
    finder = asset('chapter.js').replace(/^\/\/.*$/gm, '').trim();
    const listed = library.adBlock(asset('adblock.txt'));
    blocks = (request, page) => {
      if (listed(request, page)) return true;
      return !urls.sameSite(request, page) && !!env.adblock && env.adblock({ url: request, resourceType: 'script' }, {});
    };
    covers = new Covers({ dir: path.join(dir, 'couvertures'), get: request, shrink });
    prepareSiteSession();
    syncer = new Syncer({
      store, dir, secret,
      fetch: (url, options) => net.fetch(url, options),
      changed: synced,
      status: info => send('sync', { info: hideAccount(info) }),
    });
    syncer.backup(true);
    syncer.request(0);
    if (env.powerMonitor) env.powerMonitor.on('resume', () => syncer.request(5000));
    // La manette lue par la page qui a la main (livre, site ou barre de lecture) revient à Omni, en mode console.
    ipcMain.on('omni-pad', (event, pads) => {
      const from = event.sender;
      const ours = (reading && reading.view.webContents === from) || (bookView && bookView.view.webContents === from) || (ui && ui.webContents === from);
      if (!ours || !onTv() || !Array.isArray(pads) || pads.length > 4) return;
      if (!relayNoted) { relayNoted = true; env.log('Lecture : manette reçue par la page de lecture, transmise à Omni.'); }
      env.toOmni({ type: 'pad', pads });
    });
    ipcMain.handle('lecture', (event, name, ...args) => {
      // seule la page « Lecture » d'Omni peut demander quelque chose : jamais un site lu
      if (!ui || event.sender !== ui.webContents) return null;
      const f = Object.prototype.hasOwnProperty.call(handlers, name) ? handlers[name] : null;
      if (!f) return null;
      const failed = e => { env.log('Lecture : ' + name + ' : ' + (e && e.message ? e.message : e)); throw new Error('La demande a échoué.'); };
      try { return Promise.resolve(f(...args)).catch(failed); } catch (e) { return failed(e); }
    });
    // Le lecteur de livres : seule la page du lecteur ouvert peut demander quelque chose.
    ipcMain.handle('books', (event, name, ...args) => {
      if (!bookView || event.sender !== bookView.view.webContents) return null;
      const f = Object.prototype.hasOwnProperty.call(bookHandlers, name) ? bookHandlers[name] : null;
      if (!f) return null;
      const failed = e => { env.log('Livres : ' + name + ' : ' + (e && (e.code || e.message) || e)); throw new Error('La demande a échoué.'); };
      try { return Promise.resolve(f(bookView.id, ...args)).catch(failed); } catch (e) { return failed(e); }
    });
  }

  /* ---------- 2.0.1 : les livres en fichiers ---------- */

  const bookStore = () => books || (books = createBookStore({ dir: env.booksDir || path.join(dir, 'Livres') }));
  const bookLook = () => ({ tv: onTv(), keys: theme && theme.keys, vars: theme && theme.vars, lang: theme && theme.lang, font: theme && theme.font });

  // Les fichiers du lecteur viennent d'un protocole à part (liste fermée), et la page n'a aucun accès au réseau.
  function prepareBookSession() {
    if (bookSession) return;
    bookSession = env.session.fromPartition('omni-livres');
    bookSession.protocol.handle(bookAssets.SCHEME, async request => {
      const found = bookAssets.resolve(request.url);
      if (!found) return new Response('', { status: 404 });
      try { return new Response(await fs.promises.readFile(found.file), { headers: { 'content-type': found.type, 'x-content-type-options': 'nosniff' } }); }
      catch (e) { return new Response('', { status: 404 }); }
    });
    bookSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !bookAssets.allowed(details.url) }));
    bookSession.on('will-download', event => event.preventDefault());
    bookSession.setPermissionRequestHandler((wc, permission, callback) => callback(false));
    bookSession.setPermissionCheckHandler(() => false);
  }

  function openBook(id) {
    const book = bookStore().get(id);
    if (!book || reading || opening || bookView || !win()) return false;
    prepareBookSession();
    const view = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'books', 'preload.js'), session: bookSession, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    view.setBackgroundColor('#0b0b14');
    const wc = view.webContents;
    wc.on('will-navigate', event => event.preventDefault());
    wc.on('will-frame-navigate', event => { if (!/^(about|blob):/i.test(event.url)) event.preventDefault(); });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('before-input-event', shortcuts);
    wc.on('render-process-gone', () => { env.log('Livres : la page s\'est arrêtée.'); closeBook(); });
    bookView = { view, id };
    bookStore().opened(id);
    attach();
    env.toOmni({ type: 'reading', on: true });
    wc.loadURL(bookAssets.SCHEME + '://app/lecture/books/reader.html').catch(() => {});
    giveFocus(wc);
    return true;
  }

  async function closeBook() {
    const b = bookView;
    if (!b || b.closing) return;
    b.closing = true;
    const wc = b.view.webContents;
    if (!wc.isDestroyed() && wc.executeJavaScript) await Promise.race([Promise.resolve(wc.executeJavaScript('window.omniBookSave && window.omniBookSave()')).catch(() => {}), delay(500)]);
    if (bookView !== b) return;
    bookView = null;
    const w = win();
    if (w && !w.isDestroyed()) w.contentView.removeChildView(b.view);
    if (!wc.isDestroyed()) wc.close();
    env.toOmni({ type: 'reading', on: false });
    focusOmni();
    if (w && w.isFullScreen() && env.keepFullScreen && !env.keepFullScreen()) w.setFullScreen(false);
    layout();
    send('changed');
    if (ui) giveFocus(ui.webContents);
  }

  const bookHandlers = {
    open: id => {
      const b = bookStore().get(id);
      if (!b) return null;
      return Object.assign(bookLook(), { title: b.title, format: b.format, size: b.size, pos: b.pos, marks: b.marks, light: bookStore().settings().light || 100, ambiance: bookStore().settings().ambiance || '', hasCover: !!b.cover });
    },
    read: (id, offset, length) => bookStore().read(id, offset, length),
    save: (id, pos, ratio) => bookStore().savePos(id, pos, ratio),
    mark: (id, mark) => bookStore().addMark(id, mark),
    unmark: (id, markId) => bookStore().removeMark(id, String(markId)),
    cover: (id, url) => bookStore().setCover(id, url),
    light: (id, level) => bookStore().set('light', level),
    ambiance: (id, name) => bookStore().set('ambiance', name),
    close: () => closeBook(),
  };

  // La couverture d'une bande dessinée ou d'un EPUB se fait dès l'ajout ; celle d'un PDF ou d'un CBR à sa première ouverture.
  async function makeCover(book) {
    try {
      const source = fileSource(bookStore().file(book.id));
      let bytes = null;
      if (book.format === 'cbz') { const pages = B.comicPages(await B.zipList(source)); if (pages.length) bytes = await B.zipRead(source, pages[0], 40 * 1024 * 1024); }
      else if (book.format === 'epub') { const epub = await B.epubOpen(source); if (epub.cover) bytes = await epub.read(epub.cover); }
      if (!bytes) return;
      const image = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (!image.isEmpty()) bookStore().setCover(book.id, 'data:image/jpeg;base64,' + image.resize({ width: 240 }).toJPEG(78).toString('base64'));
    } catch (e) { /* le titre suffit */ }
  }

  async function addBooks() {
    const picked = await dialog.showOpenDialog(win(), { title: env.tr('Ajouter des livres'), properties: ['openFile', 'multiSelections'],
      filters: [{ name: env.tr('Livres'), extensions: B.FORMATS.slice() }] });
    if (picked.canceled) return null;
    const out = { added: 0, known: 0, failed: [] };
    for (const file of picked.filePaths.slice(0, 200)) {
      try {
        const r = await bookStore().add(file);
        if (r.duplicate) out.known++;
        else { out.added++; if (!r.book.cover) await makeCover(r.book); }
      } catch (e) {
        out.failed.push({ name: path.basename(file), code: e && e.code && typeof e.code === 'string' ? e.code : 'damaged' });
        env.log('Livres : fichier refusé (' + (e && e.code ? e.code : 'erreur') + ').');   // jamais de chemin dans le journal
      }
    }
    return out;
  }

  /** Le mot de passe d'application Koofr et la phrase secrète, chiffrés par le système. */
  const secret = {
    hide: s => (safeStorage.isEncryptionAvailable() ? 'v1:' + safeStorage.encryptString(s).toString('base64')
      : 'v0:' + Buffer.from(s, 'utf8').toString('base64')),
    show: v => (v.startsWith('v1:') ? safeStorage.decryptString(Buffer.from(v.slice(3), 'base64'))
      : Buffer.from(v.slice(3), 'base64').toString('utf8')),
  };

  /** Règle d'Omni : aucun identifiant affiché. L'adresse du compte Koofr ne repart jamais vers l'écran. */
  function hideAccount(info) {
    if (!info || typeof info !== 'object') return info;
    const out = Object.assign({}, info);
    delete out.user;
    return out;
  }
  // « coffre » : le système sait-il chiffrer ? (toujours vrai sous Windows ; sous Linux, seulement avec un trousseau)
  // 1.4.7 : sous Linux sans trousseau, Electron chiffre avec une clé connue de tous (« basic_text ») : on le dit comme « seulement brouillés ».
  const plainOnly = () => typeof safeStorage.getSelectedStorageBackend === 'function' && safeStorage.getSelectedStorageBackend() === 'basic_text';
  const syncInfo = () => Object.assign(hideAccount(syncer.info()), { vault: !!safeStorage.isEncryptionAvailable() && !plainOnly() });

  /* ---------- la page « Lecture » ---------- */

  function hookWindow() {
    const w = win();
    if (!w || hooked === w) return;
    hooked = w;
    for (const name of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
      w.on(name, () => { layout(); readerState(); });
    }
    w.on('focus', () => { if (syncer && Date.now() - (syncer.info().lastSync || 0) > 30000) syncer.request(0); });
  }

  function createUi() {
    const view = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    view.setBackgroundColor('#00000000');
    const wc = view.webContents;
    wc.on('will-navigate', event => event.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('before-input-event', shortcuts);
    wc.on('did-finish-load', () => {
      uiReady = true;
      layout();   // le zoom est à reposer une fois la page chargée (mode console)
      if (theme) send('theme', theme);
      if (pendingOpen) { send('open', pendingOpen); pendingOpen = null; }
    });
    wc.on('render-process-gone', () => { env.log('Lecture : la page s\'est arrêtée, elle sera rouverte.'); destroyUi(); });
    wc.loadFile(path.join(__dirname, 'ui', 'index.html'));
    return view;
  }

  function destroyUi() {
    const w = win();
    if (ui && attached && w && !w.isDestroyed()) w.contentView.removeChildView(ui);
    if (ui && !ui.webContents.isDestroyed()) ui.webContents.close();
    ui = null; uiReady = false; attached = false;
  }

  function uiBounds() {
    const w = win();
    if (!w) return null;
    const [cw, ch] = w.getContentSize();
    if (reading || bookView || !rect) return { x: 0, y: 0, width: cw, height: ch };
    const k = zoom();
    return { x: Math.round(rect.x * k), y: Math.round(rect.y * k), width: Math.round(rect.width * k), height: Math.round(rect.height * k) };
  }

  function layout() {
    if (!ui || !attached) return;
    const bounds = uiBounds();
    if (!bounds) return;
    ui.setBounds(bounds);
    ui.webContents.setZoomFactor(zoom());
    if (bookView) {
      bookView.view.setBounds({ x: 0, y: 0, width: bounds.width, height: bounds.height });
      if (!bookView.view.webContents.isDestroyed()) bookView.view.webContents.setZoomFactor(zoom());
    }
    if (!reading) return;
    const top = onTv() || isFull() ? 0 : Math.round(BAR * zoom());
    const foot = onTv() ? Math.round(FOOT * zoom()) : 0;
    const column = Math.round(COLUMN * zoom());
    const width = store.option('column', 0) === 1 && bounds.width > column ? column : bounds.width;
    reading.view.setBounds({ x: Math.round((bounds.width - width) / 2), y: top, width, height: Math.max(0, bounds.height - top - foot) });
  }

  function attach() {
    const w = win();
    if (!w) return;
    hookWindow();
    if (!ui) ui = createUi();
    if (!attached) { w.contentView.addChildView(ui); attached = true; }
    ui.setVisible(!covered);
    if (reading) w.contentView.addChildView(reading.view);
    if (bookView) { w.contentView.addChildView(bookView.view); bookView.view.setVisible(!covered); }
    layout();
  }

  /* ---------- lecteur ---------- */

  function readerState() {
    if (!reading) return;
    const wc = reading.view.webContents;
    send('reader', {
      title: reading.title, followed: reading.followed, filtering: reading.filtering, console: onTv(), place: placeText(),
      canGoBack: wc.navigationHistory.canGoBack(), canGoForward: wc.navigationHistory.canGoForward(),
      column: store.option('column', 0) === 1, light: light(), fullscreen: isFull(),
    });
  }

  /** Chapitre et page de la lecture en cours, s'ils sont connus (barre du bas en mode console). */
  function placeText() {
    if (!reading) return '';
    const wc = reading.view.webContents;
    if (wc.isDestroyed()) return '';
    const found = store.findRead(reading.failed ? reading.pageUrl : wc.getURL());
    if (!found || !found.updated) return '';   // pas encore de place enregistrée
    return [library.subtitle(found, where(found)), where(found)].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ');
  }

  /* ---------- la manette (mode console) ---------- */

  function scrollBy(dy) {
    if (!reading || !dy) return;
    const bounds = reading.view.getBounds();
    reading.view.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(bounds.width / 2), y: Math.round(bounds.height / 2),
      deltaX: 0, deltaY: -Math.round(dy), canScroll: true });
    reading.session.scrolled();
  }

  // LB / RB : chapitre précédent / suivant, d'après les liens de la page (voir assets/chapter.js).
  async function chapter(dir) {
    const r = reading;
    if (!r || r.hopping || r.failed) return;
    r.hopping = true;
    let found = null;
    try { found = await r.view.webContents.mainFrame.executeJavaScript('(' + finder + ')(document, location.href, ' + (dir > 0 ? 1 : -1) + ')'); }
    catch (e) { found = null; }
    r.hopping = false;
    if (reading !== r || r.closing) return;
    const missing = () => toast(dir > 0 ? 'Chapitre suivant introuvable sur cette page' : 'Chapitre précédent introuvable sur cette page');
    if (!found) return missing();
    if (found.clicked) return;
    const current = r.view.webContents.getURL();
    if (!WEB.test(found.url || '') || !urls.sameSite(found.url, current)) return missing();
    r.session.left();
    r.view.webContents.loadURL(found.url).catch(() => {});
  }

  /** Une touche de la manette (ou son équivalent au clavier), envoyée par Omni en mode console. */
  function pad(key, value, keys) {
    if (keys && theme) theme.keys = keys;
    if (bookView) {   // 2.0.1 : un livre est ouvert, tout va au lecteur
      if (!bookView.view.webContents.isDestroyed()) bookView.view.webContents.send('book-key', key, Number(value) || 0);
      return { ok: true };
    }
    // bibliothèque, fenêtre ouverte sur la lecture ou page en échec : c'est la page « Lecture » qui se déplace
    if (!reading || reading.covered || reading.failed) {
      if (key !== 'scroll') send('pad', { key, keys });
      return { ok: true };
    }
    if (keys) send('keys', { keys });
    if (key === 'scroll') scrollBy(Math.max(-900, Math.min(900, Number(value) || 0)));
    else if (Object.prototype.hasOwnProperty.call(STEP, key)) scrollBy(STEP[key]);
    else if (key === 'lb' || key === 'rb') chapter(key === 'rb' ? 1 : -1);
    else if (key === 'y') { store.setOption('column', 1 - store.option('column', 0)); layout(); readerState(); }
    else if (key === 'back') goHome();
    return { ok: true };
  }

  const veil = level => `html::after { content: "" !important; display: block !important; position: fixed !important;
    inset: 0 !important; width: auto !important; height: auto !important; margin: 0 !important; transform: none !important;
    background: #000 !important; opacity: ${(100 - level) / 100} !important; visibility: visible !important;
    pointer-events: none !important; z-index: 2147483647 !important; }`;

  async function dim(r) {
    const wc = r.view.webContents;
    if (wc.isDestroyed()) return;
    const previous = r.veil;
    r.veil = light() < 100 ? wc.insertCSS(veil(light())).catch(() => null) : null;
    const key = previous && await previous;
    if (key && !wc.isDestroyed()) wc.removeInsertedCSS(key).catch(() => {});
  }

  /* ---------- coupure internet ---------- */

  async function reachable(url) {
    try {
      await siteSession.fetch(new URL('/', url).href, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000) });
      return true;
    } catch (e) {
      return false;
    }
  }

  function suspect(r) {
    r.lost = true;
    r.session.interrupted = true;
    if (!r.probeTimer && !r.probing) r.probeTimer = setTimeout(() => probe(r), PROBE_MS[0]);
  }

  async function probe(r) {
    r.probeTimer = null;
    if (reading !== r || r.closing) return;
    r.probing = true;
    const online = await reachable(r.pageUrl);
    r.probing = false;
    if (reading !== r || r.closing) return;
    const again = ms => { if (!r.probeTimer) r.probeTimer = setTimeout(() => probe(r), ms); };
    if (!online) {
      if (!r.offline && !r.failed) toast('Connexion perdue : ta place est gardée');
      r.offline = true;
      r.probes++;
      again(PROBE_MS[Math.min(r.probes, PROBE_MS.length - 1)]);
      return;
    }
    if (r.covered) return again(1000);
    const cut = r.offline;
    r.offline = false;
    r.probes = 0;
    if (r.failed) {
      if (r.reloads < RETRIES) { r.reloads++; reload(); }
    } else if (cut && r.lost) {
      toast('Connexion revenue : retour à ta page');
      reload();
    } else retryImages(r);
  }

  function retryImages(r) {
    if (Date.now() - r.retried > CALM_MS) r.retries = 0;
    if (!r.lost || r.retries >= RETRIES) return;
    r.retries++;
    r.retried = Date.now();
    r.lost = false;
    r.session.interrupted = false;
    r.view.webContents.mainFrame.executeJavaScript('for (const img of document.images)'
      + ' if (img.complete && !img.naturalWidth && img.getAttribute("src"))'
      + ' img.setAttribute("src", img.getAttribute("src"));').catch(() => {});
  }

  function forgetLost(r) {
    r.lost = false;
    r.retries = 0;
    r.session.interrupted = r.offline;
  }

  function pageChanged(url, r = reading) {
    if (!r || reading !== r || !urls.host(url)) return;
    reading.pageUrl = url;
    reading.filtering = store.option('ads:' + urls.host(url), 0) === 0;
    readerState();
  }

  function setZoom(percent) {
    const value = Math.min(250, Math.max(50, percent));
    store.setOption('zoom', value);
    if (reading) reading.view.webContents.setZoomFactor(value / 100);
    toast('Zoom ' + value + ' %');
  }

  function guard(r, event, url) {
    if (reading !== r || !WEB.test(url)) { event.preventDefault(); return; }
    if (reading.firstLoad) return;
    const current = reading.view.webContents.getURL();
    if (urls.sameSite(url, current)) return;
    event.preventDefault();
    if (reading.filtering && blocks(url, current)) toast('Publicité bloquée');
    else {
      reading.leaving = url;
      send('confirm-leave', { host: urls.host(url) });
    }
  }

  function shortcuts(event, input) {
    if (input.type !== 'keyDown') return;
    const w = win();
    const ctrl = input.control || input.meta;
    const act = f => { event.preventDefault(); f(); };
    if (!w) return;
    if (input.key === 'F11') act(() => w.setFullScreen(!w.isFullScreen()));
    else if (input.key === 'Escape' && reading && onTv()) act(() => goHome());   // mode console : Échap ferme la lecture (la console reste en plein écran)
    else if (reading && onTv() && !ctrl && !input.alt && !reading.covered && /^Key[QEF]$/.test(input.code || '')) {
      act(() => pad(input.code === 'KeyF' ? 'y' : input.code === 'KeyQ' ? 'lb' : 'rb'));
    }
    else if (input.key === 'Escape' && reading && w.isFullScreen()) act(() => w.setFullScreen(false));
    else if (!reading) return;
    else if (input.alt && input.key === 'ArrowLeft') act(() => back());
    else if (input.alt && input.key === 'ArrowRight') act(() => forward());
    else if (input.alt && input.key === 'Home') act(() => goHome());
    else if (input.key === 'F5' || (ctrl && input.key.toLowerCase() === 'r')) act(() => reload());
    else if (ctrl && (input.key === '+' || input.key === '=')) act(() => setZoom(store.option('zoom', 100) + 10));
    else if (ctrl && input.key === '-') act(() => setZoom(store.option('zoom', 100) - 10));
    else if (ctrl && input.key === '0') act(() => setZoom(100));
  }

  function back() {
    const history = reading && reading.view.webContents.navigationHistory;
    if (history && history.canGoBack()) { reading.session.left(); history.goBack(); }
    else goHome();
  }

  function forward() {
    const history = reading && reading.view.webContents.navigationHistory;
    if (history && history.canGoForward()) { reading.session.left(); history.goForward(); }
  }

  function reload() {
    if (!reading) return;
    reading.session.reloading();
    if (reading.failed) {
      reading.failed = null;
      reading.view.setVisible(true);
      send('load-ok');
      reading.view.webContents.loadURL(reading.pageUrl).catch(() => {});
    } else reading.view.webContents.reload();
  }

  function input(event) {
    const r = reading;
    if (!r) return;
    const type = event.type;
    if (type === 'mouseWheel' || type === 'gestureScrollBegin') r.session.scrolled();
    else if (type === 'mouseDown') {
      r.firstLoad = false;
      r.click = Date.now();
      r.down = { x: event.x, y: event.y };
      r.session.pressed();
      if (event.button === 'middle') r.session.scrolled();
    } else if (type === 'mouseUp') r.down = null;
    else if (type === 'mouseMove' && r.down && (event.modifiers || []).some(m => /left.*button/i.test(m))
      && Math.abs(event.y - r.down.y) > 10) r.session.scrolled();
  }

  function choice(read) {
    if (!read || !read.other) return null;
    const spot = p => ({ page: p.page || '', where: where(p), updated: p.updated || 0 });
    return { id: read.id, title: read.title, here: spot(read),
      other: Object.assign(spot(read.other), { device: read.other.deviceName || 'l\'autre appareil' }) };
  }

  function synced() {
    send('changed');
    const r = reading;
    if (!r || r.asked || r.closing || r.session.userScrolled) return;
    const found = choice(store.findRead(r.pageUrl));
    if (found) { r.asked = true; send('choose', { choice: found }); }
  }

  async function open(target) {
    if (reading || opening || bookView) return null;
    if (!target.readId) return { opened: openReader(target) };
    opening = true;
    const slow = setTimeout(() => toast('Vérification sur tes autres appareils…'), 600);
    try {
      await syncer.refresh(3000, 0);
    } finally {
      clearTimeout(slow);
      opening = false;
    }
    const found = choice(store.byId(READS, target.readId));
    return found ? { choose: found } : { opened: openReader(target) };
  }

  function openReader(target) {
    if (reading || !win()) return false;
    const view = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'padrelay.js'), session: siteSession, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    const wc = view.webContents;
    const r = {
      view, title: '', followed: false, filtering: true, pageUrl: '', firstLoad: true, click: 0,
      down: null, htmlFull: false, leaving: null, failed: null, timer: null, veil: null, covered: false,
      asked: false, lost: false, retries: 0, retried: 0, offline: false, probes: 0, reloads: 0, probing: false, probeTimer: null,
    };
    r.session = new Session({
      store,
      script,
      page: {
        url: () => (wc.isDestroyed() ? '' : wc.getURL()),
        run: code => wc.mainFrame.executeJavaScript(code),
      },
      ui: {
        title: t => { if (r.title !== t) { r.title = t; readerState(); } },
        followed: f => { if (r.followed !== f) { r.followed = f; readerState(); } },
        toast,
        dropPicture: url => covers.drop(url),
      },
    });
    const url = r.session.open(target);
    if (!url || !WEB.test(url)) { wc.close(); return false; }
    reading = r;
    view.setBackgroundColor('#000000');
    attach();

    wc.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) { forgetLost(r); pageChanged(details.url, r); }
    });
    wc.on('did-navigate', (e, to) => { r.session.navigated(to); pageChanged(to, r); dim(r); });
    wc.on('did-navigate-in-page', (e, to, isMainFrame) => {
      if (!isMainFrame) return;
      r.session.navigated(to);
      pageChanged(to, r);
    });
    wc.on('dom-ready', () => { wc.setZoomFactor(store.option('zoom', 100) / 100); dim(r); r.session.tick(); });
    wc.on('did-finish-load', () => {
      r.firstLoad = false;
      if (!r.failed) r.reloads = 0;
      readerState();
      r.session.tick();
    });
    wc.on('did-fail-load', (e, code, description, failedUrl, isMainFrame) => {
      if (!isMainFrame || code === -3 || reading !== r) return;
      r.failed = description || String(code);
      r.pageUrl = failedUrl;
      view.setVisible(false);
      const lost = network.isLost(description);
      send('load-error', { host: urls.host(failedUrl), message: r.failed, lost });
      if (lost) suspect(r);
    });
    wc.on('will-navigate', event => guard(r, event, event.url));
    wc.on('will-redirect', event => { if (event.isMainFrame) guard(r, event, event.url); });
    wc.on('will-prevent-unload', event => event.preventDefault());
    wc.on('will-frame-navigate', event => {
      if (!event.isMainFrame && !/^(https?|about|data|blob):/i.test(event.url)) event.preventDefault();
    });
    // Aucune fenêtre publicitaire. Un lien « nouvel onglet » du même site, cliqué, s'ouvre ici.
    wc.setWindowOpenHandler(({ url: to }) => {
      const current = wc.getURL();
      if (WEB.test(to) && urls.sameSite(to, current) && Date.now() - r.click < 1500 && !(r.filtering && blocks(to, current))) {
        setImmediate(() => { if (reading === r) wc.loadURL(to).catch(() => {}); });
      }
      return { action: 'deny' };
    });
    wc.on('input-event', (e, event) => input(event));
    wc.on('before-input-event', (event, key) => {
      if (key.type === 'keyDown' && SCROLL_KEYS.has(key.key) && !key.alt && !key.control) r.session.scrolled();
      shortcuts(event, key);
    });
    wc.on('zoom-changed', (e, direction) => setZoom(store.option('zoom', 100) + (direction === 'in' ? 10 : -10)));
    wc.on('enter-html-full-screen', () => { r.htmlFull = true; layout(); readerState(); });
    wc.on('leave-html-full-screen', () => { r.htmlFull = false; layout(); readerState(); });
    wc.on('render-process-gone', () => {
      if (reading !== r) return;
      r.failed = 'la page a planté';
      view.setVisible(false);
      send('load-error', { host: urls.host(r.pageUrl), message: r.failed });
    });

    r.session.navigated(url);
    send('open-reader');
    env.toOmni({ type: 'reading', on: true });
    pageChanged(url);
    wc.loadURL(url).catch(() => {});
    giveFocus(wc);
    r.timer = setInterval(() => {
      if (r.failed) return;
      r.session.tick();
      if (!onTv()) return;
      const place = placeText();
      if (place !== r.place) { r.place = place; readerState(); }
    }, TICK_MS);
    return true;
  }

  async function leaveReader(flush = true) {
    const r = reading;
    if (!r || r.closing) return;
    r.closing = true;
    clearInterval(r.timer);
    clearTimeout(r.probeTimer);
    if (!r.failed && flush) await Promise.race([r.session.flush(), delay(800)]);
    reading = null;
    const w = win();
    if (w && !w.isDestroyed()) w.contentView.removeChildView(r.view);
    if (!r.view.webContents.isDestroyed()) r.view.webContents.close();
    env.toOmni({ type: 'reading', on: false });
    focusOmni();
    if (flush) { syncer.backup(true); syncer.request(0); }
    await siteSession.cookies.flushStore().catch(() => {});
  }

  async function goHome() {
    await closeBook();
    await leaveReader();
    const w = win();
    if (w && w.isFullScreen() && env.keepFullScreen && !env.keepFullScreen()) w.setFullScreen(false);
    layout();
    send('home');
    if (ui) giveFocus(ui.webContents);
  }

  /* ---------- la bibliothèque ---------- */

  function where(read) {
    const pos = read.pos || {};
    return pos.page > 0 ? (pos.sel === undefined ? 'Image ' : 'Page ') + pos.page : '';
  }

  function view() {
    const v = store.option('view', 0);
    return [0, 1, 2, 3].includes(v) ? v : 0;
  }

  function shelfSort() {
    const sort = store.option('shelfSort', library.TITLE);
    return library.SORT_ORDER.includes(sort) ? sort : library.TITLE;
  }

  function scanOf(r) {
    return { id: r.id, title: r.title, url: r.url || '', page: r.page || '', where: where(r),
      status: library.statusOf(r), subtitle: library.subtitle(r, where(r)), letter: library.letterOf(r.title),
      cover: pictureOf(r), elsewhere: r.other ? r.other.deviceName || 'un autre appareil' : '',
      updated: r.updated || 0, added: r.added || r.updated || 0 };
  }

  function libraryData(options) {
    const { filter: wanted, query = '' } = options || {};
    const filter = library.STATUSES.includes(wanted) ? wanted : '';
    const reads = store.all(READS);
    const sites = store.all(SITES).map(site => {
      const last = reads.find(r => r.updated > 0 && urls.sameSite(site.url, r.url));
      return { id: site.id, name: site.name, url: site.url, host: urls.host(site.url),
        last: last ? { id: last.id, title: last.title, where: where(last) } : null };
    });
    const scans = reads.filter(r => (!filter || library.statusOf(r) === filter) && library.found(r.title, query)).map(scanOf);
    const sort = shelfSort();
    library.arrange(scans, sort);
    const groups = library.bySite(scans, sites);
    for (const g of groups) for (const scan of g.scans) scan.siteName = g.name;
    return {
      view: view(), sort, sorts: library.SORT_ORDER.map(v => [v, library.SORT_LABELS[v]]), filter,
      statuses: library.STATUSES.map((id, i) => ({
        id, label: library.STATUS_LABELS[i], help: library.STATUS_HELP[i], color: library.STATUS_COLORS[i],
        count: reads.filter(r => library.statusOf(r) === id).length,
      })),
      total: reads.length, scans, resume: recent(3),
      sites: library.sort(sites.map(s => Object.assign({ title: s.name }, s)), library.TITLE),
      groups: groups.map(g => ({ name: g.name, siteId: g.site ? g.site.id : null, scans: g.scans.map(x => x.id) })),
      sync: syncInfo(),
      books: view() === 3 ? bookStore().list().filter(b => library.found(b.title, query)).map(bookCard) : [],
      bookCount: bookStore().list().length,
    };
  }

  const bookCard = b => ({ id: b.id, title: b.title, author: b.author || '', format: b.format, ratio: b.ratio || 0, cover: b.cover || '', opened: b.opened || 0 });
  // Un livre ouvert au moins une fois, sous la même forme qu'une lecture du web (accueil et « Continuer à lire »).
  const bookAsRead = b => {
    const detail = b.format.toUpperCase() + ' · ' + Math.round((b.ratio || 0) * 100) + ' %';
    return { id: 'livre:' + b.id, title: b.title, detail, chapter: detail, cover: b.cover || '', updated: Math.max(b.posAt || 0, b.opened || 0) };
  };

  /** Les lectures en cours, de la plus récente à la plus ancienne. */
  function recent(n) {
    return store.all(READS).filter(r => r.updated > 0 && library.statusOf(r) === 'reading').slice(0, n).map(scanOf);
  }

  function addSeries({ title, url }) {
    const typed = String(url || '').trim();
    const address = typed ? urls.normalizeInput(typed) : '';
    if (address === null) return { error: 'Adresse non valide' };
    let name = String(title || '').trim();
    if (!name && address) name = urls.seriesName('', address);
    if (!name) return { error: 'Indique un titre' };
    const known = (address && store.findRead(address)) || store.all(READS).find(r => library.plain(r.title) === library.plain(name));
    if (known) return { known: known.id };
    return { id: store.addSeries(name, address) };
  }

  function saveSite({ id, url, name }) {
    const address = urls.normalizeInput(url);
    if (!address) return { error: 'Adresse non valide' };
    const label = String(name || '').trim();
    let site = id ? store.byId(SITES, id) : null;
    let message = null;
    if (!site) {
      site = store.all(SITES).find(s => urls.canonical(s.url) === urls.canonical(address)) || null;
      if (site) {
        message = 'Ce site était déjà dans la liste';
        if (!label) return { message };
      } else site = {};
    }
    site.url = address;
    site.name = label || urls.host(address);
    store.putSite(site);
    return { message };
  }

  /** Une seule demande, avec les cookies du site ; les redirections sont contrôlées une à une (couvertures). */
  function request(url, referer) {
    return new Promise((resolve, reject) => {
      const req = net.request({ url, session: siteSession, useSessionCookies: true, redirect: 'manual' });
      const timer = setTimeout(() => fail(new Error('trop long')), 20000);
      let settled = false;
      const end = (done, value) => { if (settled) return; settled = true; clearTimeout(timer); done(value); };
      const fail = error => { end(reject, error); req.abort(); };
      if (referer) req.setHeader('Referer', referer);
      req.on('redirect', (status, method, to) => { end(resolve, { redirect: to }); req.abort(); });
      req.on('response', response => {
        if (response.statusCode !== 200) return fail(new Error('réponse ' + response.statusCode));
        const parts = [];
        let size = 0;
        response.on('data', part => {
          size += part.length;
          if (size > MAX_BYTES) fail(new Error('image trop lourde'));
          else parts.push(part);
        });
        response.on('end', () => end(resolve, { bytes: Buffer.concat(parts) }));
        response.on('error', fail);
      });
      req.on('error', fail);
      req.end();
    });
  }

  function shrink(bytes) {
    let image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) return bytes;
    const { width, height } = image.getSize();
    // bande toute en hauteur (webtoon) : on garde le haut, comme sur Android
    if (height > width * 2) image = image.crop({ x: 0, y: 0, width, height: Math.round(width * 1.5) });
    else if (width <= 400) return bytes;
    return image.resize({ width: Math.min(400, width) }).toJPEG(85);
  }

  // L'affiche de la série, sinon la première page du chapitre en cours.
  const pictureOf = r => r.cover || store.option('page:' + r.id, '');

  function coverImage(id) {
    const read = store.byId(READS, id);
    const image = read ? pictureOf(read) : '';
    return image ? covers.load(image, read.series || read.url) : null;
  }

  /* ---------- QR « continuer ailleurs » ---------- */

  function current() {
    if (!reading) return null;
    const wc = reading.view.webContents;
    const found = store.findRead(reading.failed ? reading.pageUrl : wc.getURL());
    const seen = reading.session.lastResult;
    if (found || !seen || !seen.pos) return found;
    return { title: urls.seriesName(seen.title, seen.url), url: urls.clean(seen.url), page: seen.title, pos: seen.pos };
  }

  function qrPlace(id) {
    const read = id ? store.byId(READS, id) : current();
    if (!read) return { error: 'La page n\'est pas encore prête' };
    const code = codes.place(read, store.deviceName());
    if (!code) return { error: 'Cette adresse est trop longue pour un QR code' };
    return { code, title: read.title, where: where(read) };
  }

  /* ---------- ce que la page Lecture peut demander ---------- */

  const handlers = {
    library: options => libraryData(options),
    setView: v => { if ([0, 1, 2, 3].includes(v)) store.setOption('view', v); },
    bookOpen: id => openBook(String(id)),
    bookAdd: () => addBooks(),
    bookRemove: id => bookStore().remove(String(id)),
    setSort: sort => { if (library.SORT_ORDER.includes(sort)) store.setOption('shelfSort', sort); },
    setStatus: (id, status) => store.setStatus(id, status),
    addSeries: series => addSeries(series || {}),
    coverImage,
    saveSite: site => saveSite(site || {}),
    rename: (id, title) => store.rename(id, title),
    remove: (kind, id) => { if (kind === SITES || kind === READS) store.remove(kind, id); },
    open: target => open(target || {}),
    choosePlace: async (id, other) => {
      const read = store.byId(READS, id);
      if (!read) return false;
      if (reading) await leaveReader(false);
      store.choosePlace(read.id, !!other);
      const opened = openReader({ readId: read.id });
      if (opened) reading.asked = true;
      return opened;
    },
    qrPlace: id => qrPlace(id),
    syncInfo: () => syncInfo(),
    syncSetup: form => syncer.setup(form || {}),
    syncNow: async () => { await syncer.run(); return syncInfo(); },
    syncDisable: () => { syncer.disable(); return syncInfo(); },
    backups: () => syncer.backups(),
    restore: index => syncer.restore(index),
    copyFolder: async choose => {
      if (!choose) { syncer.setCopyFolder(''); return syncInfo(); }
      const picked = await dialog.showOpenDialog(win(), { title: env.tr('Dossier où copier aussi les sauvegardes'), properties: ['openDirectory', 'createDirectory'] });
      if (!picked.canceled && picked.filePaths[0] && !syncer.setCopyFolder(picked.filePaths[0])) toast('Impossible d\'écrire dans ce dossier');
      return syncInfo();
    },
    home: () => goHome(),
    back: () => back(),
    forward: () => forward(),
    reload: () => reload(),
    toggleColumn: () => {
      store.setOption('column', 1 - store.option('column', 0));
      layout();
      readerState();
      if (reading) giveFocus(reading.view.webContents);
    },
    setLight: level => {
      if (!Number.isFinite(level)) return;
      store.setOption('light', Math.min(100, Math.max(20, Math.round(level))));
      if (reading) dim(reading);
    },
    focusPage: () => { if (reading && !reading.failed) giveFocus(reading.view.webContents); },
    toggleAds: () => {
      if (!reading) return;
      const on = !reading.filtering;
      store.setOption('ads:' + urls.host(reading.pageUrl), on ? 0 : 1);
      pageChanged(reading.pageUrl);
      toast(on ? 'Antipub activé sur ce site' : 'Antipub coupé sur ce site');
      reload();
      reading.view.webContents.focus();
    },
    followInfo: () => (reading ? reading.session.followInfo() : null),
    follow: (name, later) => { if (reading) reading.session.follow(name, !!later); },
    unfollow: id => { if (reading) reading.session.unfollow(id); },
    moveHere: (id, duplicate) => { if (reading) reading.session.moveHere(id, duplicate); },
    renameOpen: (id, title) => store.rename(id, title),
    leave: yes => {
      if (!reading || !reading.leaving) return;
      const to = reading.leaving;
      reading.leaving = null;
      if (yes) reading.view.webContents.loadURL(to).catch(() => {});
    },
    wheel: (deltaY, y) => {
      if (!reading) return;
      const bounds = reading.view.getBounds();
      reading.view.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(bounds.width / 2), y: Math.max(1, Math.round(y * zoom() - bounds.y)),
        deltaX: 0, deltaY: -Math.round(deltaY), canScroll: true });
      reading.session.scrolled();
    },
    // Une fenêtre de dialogue doit passer devant la page : on la remplace le temps du dialogue par sa photo.
    cover: async on => {
      if (!reading) return null;
      reading.covered = !!on;
      if (on && onTv() && ui) giveFocus(ui.webContents);
      if (reading.failed) return null;
      if (!on) {
        reading.view.setVisible(true);
        reading.view.webContents.focus();
        return null;
      }
      let picture = null;
      try {
        const image = await Promise.race([reading.view.webContents.capturePage(), delay(300)]);
        if (image && !image.isEmpty()) {
          const b = reading.view.getBounds(), k = zoom();
          picture = { src: image.toDataURL(), bounds: { x: b.x / k, y: b.y / k, width: b.width / k, height: b.height / k } };
        }
      } catch (e) { /* page pas encore dessinée : fond noir */ }
      if (reading) reading.view.setVisible(false);
      return picture;
    },
    // vers Omni : retour à Multimédia, ou le QR code commun (jeux, roues, cartes et lectures)
    goMedia: () => env.toOmni({ type: 'nav', view: 'media' }),
    keyboard: on => env.toOmni({ type: 'osk', on: on === true }),   // 1.4.12 : clavier à l'écran ouvert : LB / RB restent pour lui
    phoneQr: () => env.toOmni({ type: 'phone' }),
  };

  function prepareSiteSession() {
    siteSession = env.session.fromPartition('persist:omni-lecture');
    siteSession.setSpellCheckerEnabled(false);
    siteSession.webRequest.onBeforeRequest((details, callback) => {
      if (!reading || !reading.filtering || details.resourceType === 'mainFrame') return callback({});
      callback({ cancel: blocks(details.url, reading.pageUrl) });
    });
    siteSession.webRequest.onErrorOccurred(details => {
      const r = reading;
      if (!r || !['image', 'xhr'].includes(details.resourceType) || r.view.webContents.isDestroyed()
        || details.webContentsId !== r.view.webContents.id) return;
      if (network.isLost(details.error)) suspect(r);
    });
    // Aucun téléchargement : une publicité ne doit pas pouvoir déposer un fichier sur le PC.
    siteSession.on('will-download', event => { event.preventDefault(); toast('Téléchargement bloqué'); });
    siteSession.setPermissionRequestHandler((wc, permission, callback) => callback(permission === 'fullscreen'));
    siteSession.setPermissionCheckHandler((wc, permission) => permission === 'fullscreen');
  }

  return {
    init,
    show(r, look) {
      init();
      turn++;
      if (r) rect = r;
      if (look) {
        theme = look;
        send('theme', look);
        if (bookView && !bookView.view.webContents.isDestroyed()) { bookView.view.webContents.send('book-look', bookLook()); if (onTv()) giveFocus(bookView.view.webContents); }
      }
      attach();
      send('changed');
      return { ok: true };
    },
    bounds(r) { rect = r; layout(); return { ok: true }; },
    pad(key, value, keys) {
      if (!store) return { ok: false };
      return pad(String(key || ''), value, keys);
    },
    async hide() {
      const mine = ++turn;
      if (bookView) await closeBook();
      if (reading) await leaveReader();
      if (mine !== turn) return { ok: true };
      const w = win();
      if (ui && attached && w && !w.isDestroyed()) w.contentView.removeChildView(ui);
      attached = false;
      return { ok: true };
    },
    cover(on) {
      covered = !!on;
      if (ui) ui.setVisible(!covered);
      if (reading && !reading.failed) reading.view.setVisible(!covered);
      if (bookView) bookView.view.setVisible(!covered);
      // un menu d'Omni passe devant : il reçoit la manette ; il se ferme : la lecture la reprend
      if (covered) focusOmni();
      else if (onTv()) giveFocus(bookView ? bookView.view.webContents : reading && !reading.failed ? reading.view.webContents : ui && ui.webContents);
      return { ok: true };
    },
    openFromHome(id) {
      init();
      if (String(id).startsWith('livre:')) return { ok: openBook(String(id).slice(6)) };
      const read = store.byId(READS, String(id));
      if (!read) return { ok: false };
      if (uiReady && attached) send('open', { id: read.id });
      else pendingOpen = { id: read.id };
      return { ok: true };
    },
    // Accueil et Multimédia : les trois dernières lectures en cours (avec leur couverture si elle vient vite) et les totaux.
    async latest() {
      init();
      const reads = store.all(READS);
      const count = status => reads.filter(r => library.statusOf(r) === status).length;
      // Les lectures en cours ; à défaut (rien n'a encore été ouvert), les premières séries ajoutées, pour leurs couvertures.
      const started = recent(3);
      const books = await Promise.all((started.length ? started : reads.filter(r => library.statusOf(r) !== 'done').slice(0, 3).map(scanOf)).map(async r => {
        let cover = '';
        try { cover = (await Promise.race([Promise.resolve(coverImage(r.id)), delay(1500)])) || ''; } catch (e) { cover = ''; }
        const detail = [r.subtitle, r.where].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ');
        return { id: r.id, title: r.title, detail, chapter: r.subtitle || r.where, cover };
      }));
      // 2.0.1 : les livres en fichiers ouverts comptent aussi : la lecture la plus récente des deux passe devant.
      const files = bookStore().list().filter(b => b.opened && (b.ratio || 0) < 0.995).map(bookAsRead);
      const startedAt = id => { const r = started.find(x => x.id === id); return r ? r.updated : 0; };
      const all = [...(started.length ? books.map(b => Object.assign({ updated: startedAt(b.id) }, b)) : []), ...files]
        .sort((a, b) => b.updated - a.updated).slice(0, 3);
      const list = all.length ? all : books;
      return { ok: true, total: reads.length + bookStore().list().length, counts: { reading: count('reading'), todo: count('todo'), done: count('done') }, books: list, last: all.length ? list[0] : null };
    },
    // Synchronisation par le QR code d'Omni (ou par fichier) : les lectures du téléphone rejoignent celles du PC.
    mergePhone(data) {
      init();
      if (!data || typeof data !== 'object') return null;
      const result = receive(store, data);
      if (result.changed) { syncer.request(0); send('changed'); }
      return result;
    },
    snapshot() { init(); return store.snapshot(); },
    books: () => { init(); return bookStore(); },
    notice: kind => send('notice', { kind }),
    qrPlace: id => { init(); return qrPlace(id); },
    async flush() {
      if (!store) return;
      await closeBook();
      await leaveReader();
      syncer.backup(true);
      await Promise.race([syncer.run(), delay(3000)]);
      syncer.stop();
    },
    isReading: () => !!reading,
    _handlers: handlers,
  };
}

module.exports = { createLectureHost, BAR };
