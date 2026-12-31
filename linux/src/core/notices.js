'use strict';
// 2.1.1 (retour d'essai, GNOME) : la pastille sur l'icône d'Omni compte les avis encore rangés dans la liste du bureau, et elle s'additionnait.
// Sous Linux, Omni retire donc ses avis dès que tu reviens sur lui ; s'il est déjà devant toi, l'avis s'affiche puis se retire tout seul.
// Sous Windows, rien ne change : le centre de notifications garde ses avis comme d'habitude.
function createNotices(o) {
  const linux = o.platform === 'linux';
  const delay = o.delay || 8000;
  const later = o.setTimeout || setTimeout;
  const live = new Set();   // garder l'avis en main : sans cela il ne peut plus être retiré (ni cliqué)
  const drop = (n) => { if (!live.delete(n)) return; try { n.close(); } catch (e) { /* déjà retiré */ } };

  function show(n) {
    if (linux) {
      live.add(n);
      if (typeof n.on === 'function') n.on('close', () => live.delete(n));
      while (live.size > 40) drop(live.values().next().value);
    }
    n.show();
    if (linux && typeof o.isFocused === 'function' && o.isFocused()) {
      const timer = later(() => drop(n), delay);
      if (timer && typeof timer.unref === 'function') timer.unref();
    }
    return n;
  }
  const clear = () => { for (const n of Array.from(live)) drop(n); };
  return { show, clear, size: () => live.size };
}

module.exports = { createNotices };
