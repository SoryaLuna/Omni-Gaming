'use strict';
// Zone de notification (0.34) : la croix de la fenêtre réduit Omni Gaming près de l'horloge au lieu de le fermer, pour que Discord et les
// synchronisations continuent en arrière-plan. Réglage « closeToTray » (oui par défaut, décochable dans les Options).
//
// - Windows seulement (sous Linux l'icône peut ne pas s'afficher : la fenêtre disparaîtrait sans moyen de la rouvrir, la croix ferme donc vraiment) ;
// - mode bureau seulement : le mode console se ferme vraiment, comme avant ;
// - si l'icône ne peut pas être créée, la croix ferme vraiment (jamais de fenêtre cachée sans moyen de la rouvrir) ;
// - quitter pour de bon : clic droit sur l'icône > « Quitter Omni Gaming », « Quitter » du mode console, fin d'une mise à jour, arrêt de Windows.
// Ce module ne touche pas à Electron directement : tout lui est passé (d), pour pouvoir le tester avec de fausses pièces.
function createTrayMode(d) {
  let tray = null;
  let quitting = false;
  const log = typeof d.log === 'function' ? d.log : () => {};
  const settings = () => (typeof d.getSettings === 'function' && d.getSettings()) || {};
  const win = () => { const w = typeof d.getWin === 'function' ? d.getWin() : null; return w && !(typeof w.isDestroyed === 'function' && w.isDestroyed()) ? w : null; };
  const alive = () => !!tray && !(typeof tray.isDestroyed === 'function' && tray.isDestroyed());

  function enabled() {
    return d.platform === 'win32' && d.getUiMode() !== 'console' && settings().closeToTray !== false;
  }

  function image() {
    let img = d.nativeImage.createFromPath(d.iconPath);
    if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) return img;
    try {
      const small = img.resize({ width: 16, height: 16, quality: 'best' });
      small.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: img.resize({ width: 32, height: 32, quality: 'best' }).toPNG() });   // écrans à fort affichage
      img = small;
    } catch (e) { /* l'image d'origine sera réduite par Windows */ }
    return img;
  }

  function showMainWindow() {
    const w = win();
    if (!w) return;
    if (!w.isVisible()) w.show();
    if (w.isMinimized()) w.restore();
    w.focus();
  }

  // 1.0 : le menu suit la langue choisie (d.tr traduit un texte français ; sans lui, le français).
  const tr = (x) => (typeof d.tr === 'function' ? d.tr(x) : x);
  function menu() {
    return d.Menu.buildFromTemplate([
      { label: tr('Ouvrir Omni Gaming'), click: () => showMainWindow() },
      { type: 'separator' },
      { label: tr('Quitter Omni Gaming'), click: () => d.app.quit() }
    ]);
  }
  // La langue vient de changer : le menu de l'icône est refait.
  function relabel() { try { if (alive()) tray.setContextMenu(menu()); } catch (e) { /* sans gravité */ } }

  function ensureTray() {
    if (alive()) return tray;
    try {
      tray = new d.Tray(image());
      tray.setToolTip('Omni Gaming');
      tray.setContextMenu(menu());
      tray.on('click', () => showMainWindow());
      tray.on('double-click', () => showMainWindow());
    } catch (e) {
      log('Zone de notification : icône impossible (' + (e && e.message ? e.message : e) + ').');
      tray = null;
    }
    return tray;
  }

  function destroyTray() {
    try { if (alive()) tray.destroy(); } catch (e) { /* déjà retirée */ }
    tray = null;
  }

  // Une seule fois : une petite bulle explique que l'application tourne toujours et comment la fermer pour de bon.
  function hintOnce() {
    try {
      if (settings().trayHintShown === true) return;
      if (typeof d.saveSettings === 'function') Promise.resolve(d.saveSettings({ trayHintShown: true })).catch(() => {});
      const title = tr('Omni Gaming reste actif');
      const content = tr('Il continue en arrière-plan (Discord, synchronisations). Clique sur son icône près de l\'horloge pour le rouvrir ; clic droit > Quitter pour le fermer pour de bon.');
      if (alive() && typeof tray.displayBalloon === 'function') tray.displayBalloon({ iconType: 'info', title, content });
      else if (d.Notification && d.Notification.isSupported()) new d.Notification({ title, body: content, silent: true }).show();
    } catch (e) { /* sans gravité */ }
  }

  // Appelé à chaque fermeture de la fenêtre (événement « close »). Renvoie vrai quand la fenêtre a été réduite à la place d'être fermée.
  function onWindowClose(event) {
    if (quitting || !enabled() || !win()) return false;
    if (!ensureTray()) return false;
    event.preventDefault();
    win().hide();
    hintOnce();
    return true;
  }

  // L'application a décidé de quitter (Quitter, mise à jour, arrêt de Windows…) : la croix ne réduit plus rien.
  function markQuitting() { quitting = true; }

  // Après un changement de réglage : plus d'icône inutile quand la fonction est coupée et que la fenêtre est visible.
  function onSettingsSaved(patch) {
    const w = win();
    if (patch && typeof patch === 'object' && patch.closeToTray === false && w && w.isVisible()) destroyTray();
  }

  return { enabled, showMainWindow, ensureTray, destroyTray, onWindowClose, markQuitting, onSettingsSaved, relabel, hasIcon: alive };
}

module.exports = { createTrayMode };
