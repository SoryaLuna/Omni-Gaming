'use strict';
// 1.1.3 : informations en direct sur la fiche d'un jeu (actualités Steam, compatibilité Linux). Sources publiques, sans clé :
//  - actualités : flux RSS public de la boutique Steam, en français ou en anglais (2.0.1, demandé) : Steam donne chaque annonce dans la langue
//    choisie quand le studio l'a traduite, sinon en anglais. Sans réponse : le flux anglais, puis l'API publique (ISteamNews) ;
//  - ProtonDB (avis des joueurs Linux) et fiche « Steam Deck » de Steam : adresses non officielles, donc facultatives.
// Seul le numéro Steam du jeu est envoyé. Rien n'est écrit sur le disque ; les réponses sont gardées une heure en mémoire.
const TTL = 3600 * 1000;
const cache = new Map();
const TIERS = ['platinum', 'gold', 'silver', 'bronze', 'borked'];

async function get(fetchImpl, url, read) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetchImpl(url, { signal: ctl.signal });
    return r && r.ok ? await read(r) : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
const getJson = (fetchImpl, url) => get(fetchImpl, url, r => r.json());
const getText = (fetchImpl, url) => get(fetchImpl, url, r => r.text());

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] || all;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
// Le texte d'une balise, avec ou sans CDATA.
const tag = (item, name) => {
  const m = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>').exec(item);
  if (!m) return '';
  const c = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(m[1]);
  return (c ? c[1] : decode(m[1])).trim();
};
// Le flux de la boutique : quatre annonces au plus, adresse https seulement.
function parseFeed(xml) {
  const items = String(xml || '').slice(0, 2000000).match(/<item>[\s\S]*?<\/item>/g) || [];
  return items.map(i => {
    const when = new Date(tag(i, 'pubDate'));
    return { title: tag(i, 'title').slice(0, 160), url: tag(i, 'link'), date: Number.isNaN(when.getTime()) ? '' : when.toISOString().slice(0, 10), from: '' };
  }).filter(n => n.title && /^https:\/\//.test(n.url)).slice(0, 4);
}

const LANGS = { fr: 'french', en: 'english' };
const newsLang = v => (v === 'en' ? 'en' : 'fr');
async function newsFor(id, lang, fetchImpl) {
  for (const l of lang === 'en' ? ['en'] : ['fr', 'en']) {
    const list = parseFeed(await getText(fetchImpl, 'https://store.steampowered.com/feeds/news/app/' + id + '/?l=' + LANGS[l]));
    if (list.length) return { list, ok: true };
  }
  const data = await getJson(fetchImpl, 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=' + id + '&count=4&maxlength=1&format=json');
  return { list: parseNews(data), ok: !!data };
}

function parseNews(data) {
  const list = data && data.appnews && Array.isArray(data.appnews.newsitems) ? data.appnews.newsitems : [];
  return list.map(n => ({ title: String(n.title || '').slice(0, 160), url: String(n.url || ''), date: Number(n.date) > 0 ? new Date(Number(n.date) * 1000).toISOString().slice(0, 10) : '', from: String(n.feedlabel || '').slice(0, 40) }))
    .filter(n => n.title && /^https:\/\//.test(n.url)).slice(0, 4);
}
const parseProton = d => (d && TIERS.includes(d.tier) ? { tier: d.tier, total: Number(d.total) || 0 } : null);
const parseDeck = d => { const c = d && d.results && d.results.resolved_category; return c === 1 || c === 2 || c === 3 ? c : 0; };

async function gameExtras(appid, fetchImpl, now, lang) {
  const id = String(appid || '');
  if (!/^\d{1,10}$/.test(id) || !fetchImpl) return { appid: '', news: [], proton: null, deck: 0 };
  const at = now === undefined ? Date.now() : now;
  const l = newsLang(lang);
  const key = id + ':' + l;
  const hit = cache.get(key);
  if (hit && at - hit.at < TTL) return hit.value;
  const [news, proton, deck] = await Promise.all([
    newsFor(id, l, fetchImpl),
    getJson(fetchImpl, 'https://www.protondb.com/api/v1/reports/summaries/' + id + '.json'),
    getJson(fetchImpl, 'https://store.steampowered.com/saleaction/ajaxgetdeckappcompatibilityreport?nAppID=' + id)
  ]);
  const value = { appid: id, lang: l, news: news.list, proton: parseProton(proton), deck: parseDeck(deck) };
  if (news.ok || proton || deck) cache.set(key, { at, value });   // tout a échoué (pas de réseau) : on redemandera
  return value;
}

module.exports = { gameExtras, parseNews, parseFeed, newsLang, parseProton, parseDeck };
