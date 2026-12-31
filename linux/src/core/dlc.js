'use strict';
// 1.1.3 (demandé) : la liste des DLC d'un jeu, avec « possédé » ou « non possédé », que le jeu soit installé ou non.
//  - Steam : la fiche publique du jeu donne les numéros des DLC, « GetItems » leurs noms ; la boutique (connexion Steam) dit ceux que tu possèdes.
//  - Epic : les fichiers que Legendary garde après une synchronisation (liste des DLC du jeu + tes droits).
//  - GOG : la fiche publique du produit ; ton compte dit ceux que tu possèdes.
// Les autres launchers ne donnent pas de liste. « owned » vaut null quand on ne sait pas (pas connecté).

const fsp = require('fs/promises');
const path = require('path');

const ITEMS_URL = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
const MAX_DLC = 300;
const APP_RE = /^[A-Za-z0-9_-]{1,100}$/;
const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 160);

async function getJson(fetchImpl, url, options) {
  const res = await fetchImpl(url, options);
  if (!res.ok) { const e = new Error('réponse ' + res.status); e.status = res.status; throw e; }
  return res.json();
}

async function steam(fetchImpl, appid, lang, owned) {
  const id = String(appid);
  if (!/^\d{1,10}$/.test(id)) return [];
  const j = await getJson(fetchImpl, 'https://store.steampowered.com/api/appdetails?' + new URLSearchParams({ appids: id, l: lang === 'en' ? 'english' : 'french' }).toString());
  const data = j && j[id] && j[id].success && j[id].data;
  if (!data) throw new Error('fiche Steam introuvable');
  const ids = (Array.isArray(data.dlc) ? data.dlc : []).map(String).filter(x => /^\d{1,10}$/.test(x)).slice(0, MAX_DLC);
  const names = {};
  for (let i = 0; i < ids.length; i += 50) {
    const input = { ids: ids.slice(i, i + 50).map(a => ({ appid: Number(a) })), context: { language: lang === 'en' ? 'english' : 'french', country_code: 'FR', steam_realm: 1 }, data_request: { include_basic_info: true } };
    try {
      const body = await getJson(fetchImpl, ITEMS_URL + '?' + new URLSearchParams({ input_json: JSON.stringify(input) }).toString());
      for (const it of (body && body.response && body.response.store_items) || []) {
        if (it && it.name) names[String(it.appid !== undefined ? it.appid : it.id)] = clean(it.name);
      }
    } catch (e) { /* les noms manquants sont traités en dessous */ }
  }
  const out = [];
  for (const d of ids) {
    const has = owned ? owned.has(d) : null;
    // Un DLC retiré de la boutique n'a plus de nom : on le montre seulement si tu le possèdes.
    if (!names[d] && !has) continue;
    out.push({ id: d, name: names[d] || 'DLC ' + d, owned: has, url: 'https://store.steampowered.com/app/' + d + '/' });
  }
  return out;
}

// Renvoie null quand Legendary n'a pas encore la fiche du jeu (pas connecté / jamais synchronisé).
async function epic(configDir, appName, readFile) {
  if (!configDir || !APP_RE.test(String(appName || ''))) return null;
  const read = readFile || (f => fsp.readFile(f, 'utf8'));
  let meta;
  try { meta = JSON.parse(await read(path.join(configDir, 'metadata', appName + '.json'))); } catch (e) { return null; }
  let rights = null;
  try {
    const list = JSON.parse(await read(path.join(configDir, 'entitlements.json')));
    if (Array.isArray(list)) rights = new Set(list.map(x => String(x && x.entitlementName)));
  } catch (e) { /* droits inconnus */ }
  const items = (meta && meta.metadata && meta.metadata.dlcItemList) || [];
  const out = [];
  for (const d of Array.isArray(items) ? items.slice(0, MAX_DLC) : []) {
    const name = clean(d && d.title);
    if (!name) continue;
    const item = { id: String(d.id || name).slice(0, 80), name, owned: rights ? rights.has(String(d.entitlementName)) : null, url: 'https://store.epicgames.com/fr/browse?q=' + encodeURIComponent(name) };
    // 1.1.4 : nom du DLC pour Legendary (pour n'installer que ceux que tu choisis).
    const app = String((d.releaseInfo && d.releaseInfo[0] && d.releaseInfo[0].appId) || '');
    if (APP_RE.test(app)) item.app = app;
    out.push(item);
  }
  return out;
}

async function gog(fetchImpl, productId, token) {
  const id = String(productId);
  if (!/^\d{1,20}$/.test(id)) return [];
  const j = await getJson(fetchImpl, 'https://api.gog.com/products/' + id + '?expand=expanded_dlcs', { headers: { 'User-Agent': 'OmniGaming' } });
  const list = Array.isArray(j && j.expanded_dlcs) ? j.expanded_dlcs.slice(0, MAX_DLC) : [];
  let mine = null;
  if (token && list.length) {
    try {
      const o = await getJson(fetchImpl, 'https://embed.gog.com/user/data/games', { headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'OmniGaming' } });
      if (o && Array.isArray(o.owned)) mine = new Set(o.owned.map(String));
    } catch (e) { /* droits inconnus */ }
  }
  return list.filter(d => d && clean(d.title)).map(d => {
    const card = String((d.links && d.links.product_card) || '');
    return { id: String(d.id), name: clean(d.title), owned: mine ? mine.has(String(d.id)) : null, url: /^https:\/\/www\.gog\.com\//.test(card) ? card : 'https://www.gog.com/games?query=' + encodeURIComponent(clean(d.title)) };
  });
}

// 1.1.4 (demandé) : un DLC qui n'ajoute rien au jeu lui-même (musiques, livre d'illustrations, fonds d'écran…), reconnu à son nom.
const BONUS_RE = /sound ?tracks?|\bost\b|bande[- ]?son|bande originale|music(al)? (pack|collection)|art ?books?|livre d'art|artworks?|concept art|wallpapers?|fonds? d'[ée]cran|avatars?\b|digital (goodies|comics?|book|strategy guide|art)|comic ?books?|\bcomics\b|bande dessin[ée]e|novel(la)?\b|strategy guide|guide officiel|making[- ]of|printable|goodies/i;
const isBonus = name => BONUS_RE.test(String(name || ''));

// Possédés d'abord, puis par nom.
function sort(items) {
  const rank = x => (x.owned === true ? 0 : 1);
  return items.slice().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'fr'));
}

module.exports = { steam, epic, gog, sort, isBonus };
