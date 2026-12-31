'use strict';
// Garde les connexions ouvertes (Connexion, boutiques, Instant Gaming, Discord…) d'un démarrage à l'autre et pendant l'utilisation.
// Trois moyens, tous des gestes d'un navigateur ordinaire :
//  - écrire régulièrement sur le disque les cookies et le stockage de chaque session (Discord garde sa connexion dans le stockage
//    de la page : une fermeture brutale du programme la perdait) ;
//  - un petit « coucou » (une requête GET de la page d'accueil, avec les cookies de la session) toutes les 20 minutes : beaucoup de
//    sites déconnectent après un temps sans activité, et le coucou renouvelle aussi les cookies que le site renvoie ;
//  - une vraie visite en arrière-plan (page chargée avec ses scripts, fenêtre invisible) au démarrage puis toutes les 6 heures pour les
//    sites qui renouvellent leur connexion par script (Steam, Battle.net, EA, Ubisoft, Rockstar, Microsoft).
// Rien ne se fait pour un site où tu ne t'es jamais connecté (aucun cookie). Les mots de passe, jetons et cookies ne sont jamais écrits au journal.
// Les dépendances sont passées en paramètre pour pouvoir tester sans Electron.

const MIN = 60 * 1000;

// deps : { targets() -> [{ partition, url, label, mode: 'ping' | 'visit' | 'flush' }], hasCookies(partition, url) -> Promise<boolean>,
//          ping(partition, url) -> Promise<{ ok, status }>, visit(partition, url, ms) -> Promise, flush(partition) -> Promise, log,
//          setTimer(fn, ms) -> handle, clearTimer(handle) }
function createSessionKeeper(deps, opts) {
  const d = deps || {};
  const o = opts || {};
  const log = d.log || (() => {});
  const setTimer = d.setTimer || ((fn, ms) => { const t = setTimeout(fn, ms); if (t && typeof t.unref === 'function') t.unref(); return t; });
  const clearTimer = d.clearTimer || (h => clearTimeout(h));
  const every = {
    flush: o.flushEveryMs || 2 * MIN,
    ping: o.pingEveryMs || 20 * MIN,
    visit: o.visitEveryMs || 6 * 60 * MIN
  };
  const firstVisitMs = o.firstVisitMs == null ? 45 * 1000 : o.firstVisitMs;
  const visitMs = o.visitMs || 8000;
  const stats = { flush: 0, ping: 0, visit: 0, failed: 0 };
  const handles = [];
  let running = false;
  let busy = Promise.resolve();   // les visites se font l'une après l'autre

  const targets = () => { try { return (d.targets && d.targets()) || []; } catch (e) { return []; } };
  const seen = async (t) => { try { return !!(await d.hasCookies(t.partition, t.url)); } catch (e) { return false; } };

  async function flushAll() {
    const parts = Array.from(new Set(targets().map(t => t.partition)));
    for (const p of parts) {
      try { await d.flush(p); stats.flush++; } catch (e) { stats.failed++; }
    }
    return parts.length;
  }

  // « Coucou » : seulement pour les sites où il y a déjà des cookies (donc une connexion possible).
  async function pingAll() {
    let n = 0;
    for (const t of targets()) {
      if (t.mode !== 'ping' && t.mode !== 'visit') continue;
      if (!(await seen(t))) continue;
      try {
        const r = await d.ping(t.partition, t.url);
        stats.ping++;
        n++;
        if (r && r.ok === false && r.status >= 500) log('Sessions : ' + (t.label || t.partition) + ' ne répond pas (code ' + r.status + ').');
      } catch (e) { stats.failed++; }
    }
    if (n) await flushAll();
    return n;
  }

  // Vraie visite en arrière-plan, une à la fois.
  function visitAll() {
    busy = busy.then(async () => {
      let n = 0;
      for (const t of targets()) {
        if (t.mode !== 'visit') continue;
        if (!(await seen(t))) continue;
        try { await d.visit(t.partition, t.url, visitMs); stats.visit++; n++; } catch (e) { stats.failed++; }
      }
      if (n) await flushAll();
      return n;
    }).catch(() => 0);
    return busy;
  }

  function every_(kind, fn, ms) {
    const loop = () => {
      handles.push(setTimer(async () => {
        if (!running) return;
        try { await fn(); } catch (e) { stats.failed++; }
        if (running) loop();
      }, ms));
    };
    loop();
  }

  function start() {
    if (running) return;
    running = true;
    every_('flush', flushAll, every.flush);
    every_('ping', pingAll, every.ping);
    every_('visit', visitAll, every.visit);
    handles.push(setTimer(() => { if (running) visitAll(); }, firstVisitMs));
  }

  function stop() {
    running = false;
    while (handles.length) { try { clearTimer(handles.pop()); } catch (e) { /* déjà arrêté */ } }
  }

  return { start, stop, flushAll, pingAll, visitAll, stats };
}

// Modes par boutique : « visit » = le site renouvelle sa connexion par script ; « ping » = un simple coucou suffit ; « flush » = rien d'autre
// que l'écriture sur disque (Discord : la connexion est dans le stockage de la page et ne se périme pas par inactivité).
const VISIT_LAUNCHERS = ['Steam', 'Battle.net', 'EA', 'Ubisoft', 'Rockstar', 'Xbox'];

function targetsFor(shopList, extra) {
  const out = [];
  for (const s of shopList) {
    const mode = s.id === 'discord' ? 'flush' : (VISIT_LAUNCHERS.includes(s.launcher) ? 'visit' : 'ping');
    out.push({ partition: 'persist:shop-' + s.id, url: s.home, label: s.label, mode });
  }
  for (const e of extra || []) out.push(e);
  return out;
}

module.exports = { createSessionKeeper, targetsFor, VISIT_LAUNCHERS };
