'use strict';
// 1.1.3 : informations en direct sur la fiche d'un jeu (actualités Steam, compatibilité Linux). Sources publiques, sans clé :
//  - actualités : API publique de Steam (ISteamNews) ;
//  - ProtonDB (avis des joueurs Linux) et fiche « Steam Deck » de Steam : adresses non officielles, donc facultatives.
// Seul le numéro Steam du jeu est envoyé. Rien n'est écrit sur le disque ; les réponses sont gardées une heure en mémoire.
const TTL = 3600 * 1000;
const cache = new Map();
const TIERS = ['platinum', 'gold', 'silver', 'bronze', 'borked'];

async function getJson(fetchImpl, url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetchImpl(url, { signal: ctl.signal });
    return r && r.ok ? await r.json() : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}

function parseNews(data) {
  const list = data && data.appnews && Array.isArray(data.appnews.newsitems) ? data.appnews.newsitems : [];
  return list.map(n => ({ title: String(n.title || '').slice(0, 160), url: String(n.url || ''), date: Number(n.date) > 0 ? new Date(Number(n.date) * 1000).toISOString().slice(0, 10) : '', from: String(n.feedlabel || '').slice(0, 40) }))
    .filter(n => n.title && /^https:\/\//.test(n.url)).slice(0, 4);
}
const parseProton = d => (d && TIERS.includes(d.tier) ? { tier: d.tier, total: Number(d.total) || 0 } : null);
const parseDeck = d => { const c = d && d.results && d.results.resolved_category; return c === 1 || c === 2 || c === 3 ? c : 0; };

async function gameExtras(appid, fetchImpl, now) {
  const id = String(appid || '');
  if (!/^\d{1,10}$/.test(id) || !fetchImpl) return { appid: '', news: [], proton: null, deck: 0 };
  const at = now === undefined ? Date.now() : now;
  const hit = cache.get(id);
  if (hit && at - hit.at < TTL) return hit.value;
  const [news, proton, deck] = await Promise.all([
    getJson(fetchImpl, 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=' + id + '&count=4&maxlength=1&format=json'),
    getJson(fetchImpl, 'https://www.protondb.com/api/v1/reports/summaries/' + id + '.json'),
    getJson(fetchImpl, 'https://store.steampowered.com/saleaction/ajaxgetdeckappcompatibilityreport?nAppID=' + id)
  ]);
  const value = { appid: id, news: parseNews(news), proton: parseProton(proton), deck: parseDeck(deck) };
  if (news || proton || deck) cache.set(id, { at, value });   // tout a échoué (pas de réseau) : on redemandera
  return value;
}

module.exports = { gameExtras, parseNews, parseProton, parseDeck };
