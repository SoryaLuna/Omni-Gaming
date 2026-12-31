'use strict';
// 1.1.10 (audit S3) : les fenêtres de connexion et de paiement n'ont pas de barre d'adresse. Leur titre montre donc le site réellement affiché,
// et la page ne peut pas le remplacer par le sien.

function hostOf(url) {
  try { const u = new URL(String(url)); return u.protocol === 'https:' ? u.hostname : ''; } catch (e) { return ''; }
}

const siteTitle = (url, base) => { const h = hostOf(url); return h ? h + ' — ' + base : base; };

function showSite(win, base, firstUrl) {
  if (!win || typeof win.setTitle !== 'function' || typeof win.on !== 'function') return;
  const set = url => { try { if (!(win.isDestroyed && win.isDestroyed())) win.setTitle(siteTitle(url, base)); } catch (e) { /* fenêtre fermée entre-temps */ } };
  const current = () => { try { return win.webContents.getURL(); } catch (e) { return ''; } };
  win.on('page-title-updated', e => { if (e && e.preventDefault) e.preventDefault(); set(current()); });
  if (win.webContents && typeof win.webContents.on === 'function') {
    win.webContents.on('did-navigate', (_e, url) => set(url));
    win.webContents.on('did-navigate-in-page', (_e, url, isMain) => { if (isMain) set(url); });
  }
  set(firstUrl || '');
}

module.exports = { hostOf, siteTitle, showSite };
