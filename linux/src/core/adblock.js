'use strict';
// Bloqueur de publicités et de traqueurs intégré aux pages des boutiques (Boutiques, Instant Gaming).
// uBlock Origin Lite ne peut pas être utilisé : Electron ne prend pas en charge l'API « declarativeNetRequest » dont il dépend.
// Ici : une liste de régies publicitaires et de traqueurs connus, refusés au niveau du réseau (comme le fait un bloqueur), plus un
// masquage des emplacements publicitaires vides. Ne touche jamais la page principale d'un site, ni Discord, ni les domaines des boutiques
// elles-mêmes, ni les services de connexion ou de paiement (aucun n'est dans la liste). Rien n'est envoyé nulle part.
// Les dépendances (session Electron) sont passées en paramètre pour pouvoir tester sans Electron.

// Domaines (et leurs sous-domaines) de régies publicitaires et de traqueurs. Liste volontairement prudente : pas de domaine
// qui sert aussi à autre chose (cdn, captcha, connexion, paiement).
const AD_HOSTS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com', 'google-analytics.com', 'googletagservices.com',
  'adnxs.com', 'adsrvr.org', 'adform.net', 'adition.com', 'adsafeprotected.com', 'advertising.com', 'amazon-adsystem.com',
  'bidswitch.net', 'casalemedia.com', 'contextweb.com', 'criteo.com', 'criteo.net', 'demdex.net', 'everesttech.net',
  'gumgum.com', 'indexww.com', 'lijit.com', 'media.net', 'mathtag.com', 'moatads.com', 'openx.net', 'outbrain.com',
  'pubmatic.com', 'quantserve.com', 'quantcount.com', 'rubiconproject.com', 'scorecardresearch.com', 'serving-sys.com',
  'smartadserver.com', 'sharethrough.com', 'taboola.com', 'teads.tv', 'tapad.com', 'turn.com', 'yieldlab.net', 'zedo.com',
  '33across.com', 'adroll.com', 'bluekai.com', 'exelator.com', 'krxd.net', 'rlcdn.com', 'sitescout.com', 'yieldmo.com',
  'hotjar.com', 'mouseflow.com', 'fullstory.com', 'crazyegg.com', 'mxpnl.com', 'segment.io', 'ads-twitter.com', 'ads.linkedin.com',
  'analytics.tiktok.com', 'ads.yahoo.com', 'adtech.com', 'popads.net', 'propellerads.com', 'exoclick.com', 'trafficjunky.net', 'revcontent.com'
];

// Masquage des cases publicitaires restées vides une fois les requêtes refusées.
const HIDE_CSS = [
  'ins.adsbygoogle', '.adsbygoogle', '[id^="google_ads_"]', '[id^="div-gpt-ad"]',
  'iframe[src*="doubleclick.net"]', 'iframe[src*="googlesyndication.com"]', 'iframe[src*="adnxs.com"]',
  'div[id^="taboola-"]', 'div[id^="outbrain_"]', '.OUTBRAIN', '[data-ad-slot]'
].join(',\n') + ' { display: none !important; }';

function hostOf(url) {
  try { return new URL(String(url)).hostname.toLowerCase(); } catch (e) { return ''; }
}

function hostMatches(host, list) {
  if (!host) return false;
  for (const d of list) if (host === d || host.endsWith('.' + d)) return true;
  return false;
}

const isAdHost = host => hostMatches(host, AD_HOSTS);

// Une requête est refusée si : son hôte est une régie connue, elle n'est pas la page principale, et elle ne vient pas d'un domaine « ami »
// (les domaines des boutiques elles-mêmes, passés dans opts.ownHosts).
function shouldBlock(details, opts) {
  const o = opts || {};
  if (!details || !details.url) return false;
  if (details.resourceType === 'mainFrame') return false;
  const host = hostOf(details.url);
  if (!isAdHost(host)) return false;
  if (o.ownHosts && hostMatches(host, o.ownHosts)) return false;
  return true;
}

// Branche le blocage sur une session Electron. opts : { enabled() -> bool, isTarget(webContentsId) -> bool, ownHosts, onBlock(host) }
// Renvoie { stats, detach }.
function attach(ses, opts) {
  const o = opts || {};
  const stats = { blocked: 0, hosts: {} };
  const wr = ses && ses.webRequest;
  if (!wr || typeof wr.onBeforeRequest !== 'function') return { stats, detach() {}, attached: false };
  const enabled = o.enabled || (() => true);
  wr.onBeforeRequest({ urls: ['https://*/*'] }, (details, cb) => {
    let cancel = false;
    try {
      const target = !o.isTarget || o.isTarget(details.webContentsId);
      // Réécriture d'une page principale (ex. lien partenaire) : seulement la page elle-même, jamais les images ni les scripts.
      if (target && o.rewrite && details.resourceType === 'mainFrame' && (!details.method || details.method === 'GET')) {
        const to = o.rewrite(details.url);
        if (to && to !== details.url) { cb({ redirectURL: to }); return; }
      }
      if (target && enabled() && shouldBlock(details, o)) {
        cancel = true;
        const h = hostOf(details.url);
        stats.blocked++;
        stats.hosts[h] = (stats.hosts[h] || 0) + 1;
        if (o.onBlock) o.onBlock(h);
      }
    } catch (e) { cancel = false; }   // en cas de doute on laisse passer : une page cassée est pire qu'une pub affichée
    cb({ cancel });
  });
  return { stats, attached: true, detach() { try { wr.onBeforeRequest(null); } catch (e) { /* déjà retiré */ } } };
}

// Masquage des cases vides : à appeler quand une page a fini de charger.
async function hideSlots(wc, enabled) {
  if (!wc || typeof wc.insertCSS !== 'function' || (enabled && !enabled())) return false;
  try { await wc.insertCSS(HIDE_CSS, { cssOrigin: 'user' }); return true; } catch (e) { return false; }
}

module.exports = { AD_HOSTS, HIDE_CSS, hostOf, hostMatches, isAdHost, shouldBlock, attach, hideSlots };
