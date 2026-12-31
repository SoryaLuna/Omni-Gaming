'use strict';
// Cookies « de session » (sans date de fin) : Chromium les oublie à la fermeture du programme. Résultat : il faut se reconnecter
// à chaque démarrage (vu avec Steam et Battle.net, dont la connexion repose sur de tels cookies). Un navigateur normal les garde
// quand on lui demande de reprendre là où on s'était arrêté ; ici on leur donne une date de fin à 30 jours, pour que la connexion
// reste en place d'un démarrage à l'autre. « Se déconnecter » efface tout (clearStorageData), donc rien ne reste après.

const KEEP_DAYS = 30;

function cookieUrl(c) {
  const host = String(c.domain || '').replace(/^\./, '');
  return (c.secure ? 'https://' : 'http://') + host + (c.path || '/');
}

// Réglage à envoyer à session.cookies.set pour rendre le cookie durable (ou null s'il n'y a rien à faire).
function durableCookie(c, nowMs, days) {
  if (!c || c.session !== true || !c.domain || typeof c.name !== 'string' || !c.name) return null;
  const d = {
    url: cookieUrl(c), name: c.name, value: String(c.value == null ? '' : c.value), path: c.path || '/',
    secure: !!c.secure, httpOnly: !!c.httpOnly,
    expirationDate: Math.floor(nowMs / 1000) + Math.round((days || KEEP_DAYS) * 86400)
  };
  if (!c.hostOnly) d.domain = c.domain;   // cookie « de domaine » : on garde le point initial ; sinon il reste lié à l'hôte
  if (c.sameSite && c.sameSite !== 'unspecified') d.sameSite = c.sameSite;
  return d;
}

// Surveille une session Electron : tout cookie « de session » (déjà présent ou créé plus tard) est réenregistré durable.
// Renvoie une fonction qui arrête la surveillance.
function keepSessionCookies(ses, opts) {
  const o = opts || {};
  const now = o.now || Date.now;
  const log = o.log || (() => {});
  const days = o.days || KEEP_DAYS;
  const cookies = ses && ses.cookies;
  if (!cookies || typeof cookies.on !== 'function' || typeof cookies.set !== 'function') return () => {};
  let failures = 0;
  let timer = null;
  // Chromium écrit les cookies sur le disque de temps en temps : on demande une écriture peu après les changements,
  // pour qu'une fermeture rapide du programme ne les perde pas.
  const flushSoon = () => {
    if (typeof cookies.flushStore !== 'function' || timer) return;
    timer = setTimeout(() => { timer = null; try { Promise.resolve(cookies.flushStore()).catch(() => {}); } catch (e) { /* sans gravité */ } }, o.flushDelayMs == null ? 3000 : o.flushDelayMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  };
  const keep = c => {
    const d = durableCookie(c, now(), days);
    if (!d) return;
    Promise.resolve().then(() => cookies.set(d)).then(flushSoon, e => {
      // quelques cookies sont refusés par Chromium (préfixes, domaines publics) : sans gravité, on le note une seule fois
      if (failures++ === 0) log('Sessions : un cookie n\'a pas pu être rendu durable (' + (e && e.message ? e.message : e) + ').');
    });
  };
  const onChanged = (event, cookie, cause, removed) => { if (!removed) keep(cookie); };
  cookies.on('changed', onChanged);
  if (typeof cookies.get === 'function') {
    Promise.resolve().then(() => cookies.get({})).then(list => { for (const c of Array.isArray(list) ? list : []) keep(c); }).catch(() => {});
  }
  return () => { try { cookies.removeListener('changed', onChanged); } catch (e) { /* déjà arrêté */ } };
}

module.exports = { KEEP_DAYS, cookieUrl, durableCookie, keepSessionCookies };
