'use strict';
// 1.1.3 : « Pour toi » : statistiques de jeu, liste de souhaits avec les prix Steam, jeux offerts, centre de notifications.
// Tout est gardé sur le PC (Mes Données/complements.json). Sources publiques, sans clé : boutique Steam, promotions Epic et (1.1.4) catalogue GOG.
// Amazon (Prime Gaming) ne publie pas la liste de ses jeux offerts : Omni ne peut pas la lire.
const MAX_SESSIONS = 5000;
const MAX_NOTIFS = 60;
const MAX_WISH = 100;
const FREE_TTL = 6 * 3600 * 1000;
const EPIC_FREE = 'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=fr&country=FR&allowCountries=FR';
// 1.1.4 : jeux à -100 % du catalogue GOG (un jeu payant offert un moment).
const GOG_FREE = 'https://catalog.gog.com/v1/catalog?limit=20&price=between%3A0%2C0&discounted=eq%3Atrue&productType=in%3Agame%2Cpack&countryCode=FR&locale=fr-FR&currencyCode=EUR';
const FREE_MSG = { epic: 'Jeu offert sur Epic : {}', gog: 'Jeu offert sur GOG : {}' };

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const text = (v, n) => String(v == null ? '' : v).slice(0, n);

// 1.1.4 : une image n'est gardée que si elle vient des serveurs d'images des boutiques (les mêmes que ceux autorisés par la page).
const IMG_HOSTS = /(^|\.)(steamstatic\.com|epicgames\.com|unrealengine\.com|gog-statics\.com)$/i;
function imageUrl(v) {
  try {
    const u = new URL(String(v || ''));
    return u.protocol === 'https:' && !u.username && !u.password && IMG_HOSTS.test(u.hostname) && u.href.length <= 400 ? u.href : '';
  } catch (e) { return ''; }
}

// Heure de Paris : millisecondes jusqu'à la prochaine fois qu'il sera « heure:minute » (les jeux offerts Epic changent à 17 h).
function msUntilParis(now, hour, minute) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(now));
  const get = k => num((parts.find(p => p.type === k) || {}).value);
  let s = hour * 3600 + minute * 60 - (get('hour') * 3600 + get('minute') * 60 + get('second'));
  if (s <= 0) s += 86400;
  return s * 1000;
}

// ---------- Statistiques ----------
// Les heures viennent de la bibliothèque (toutes les plateformes) ; l'historique, des parties mesurées par Omni depuis la 1.1.3.
function stats(games, sessions, now) {
  const year = new Date(now).getFullYear();
  const byLauncher = {};
  const rows = [];
  let total = 0;
  for (const g of games || []) {
    let h = 0;
    for (const s of g.sources || []) {
      const v = Math.max(num(s.hours), num(s.localHours));
      if (v > 0) { byLauncher[s.launcher] = (byLauncher[s.launcher] || 0) + v; h += v; }
    }
    if (h > 0) rows.push({ title: g.title, hours: h });
    total += h;
  }
  const months = new Array(12).fill(0);
  const inYear = new Map();
  for (const s of sessions || []) {
    const d = new Date(s.at);
    if (d.getFullYear() !== year) continue;
    months[d.getMonth()] += num(s.minutes) / 60;
    inYear.set(s.title, (inYear.get(s.title) || 0) + num(s.minutes) / 60);
  }
  const round = v => Math.round(v * 10) / 10;
  // 1.4.5 : les six derniers mois (à cheval sur deux années en janvier), pour le graphique « Heures par mois ».
  const lastMonths = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(year, new Date(now).getMonth() - i, 1);
    lastMonths.push({ year: d.getFullYear(), month: d.getMonth(), hours: 0 });
  }
  for (const s of sessions || []) {
    const d = new Date(s.at);
    const m = lastMonths.find(x => x.year === d.getFullYear() && x.month === d.getMonth());
    if (m) m.hours += num(s.minutes) / 60;
  }
  for (const m of lastMonths) m.hours = round(m.hours);
  const top = list => list.sort((a, b) => b.hours - a.hours).slice(0, 10).map(x => ({ title: x.title, hours: round(x.hours) }));
  return {
    total: round(total), played: rows.length, year,
    launchers: Object.keys(byLauncher).map(k => ({ launcher: k, hours: round(byLauncher[k]) })).sort((a, b) => b.hours - a.hours),
    top: top(rows),
    months: months.map(round),
    lastMonths,
    yearHours: round(months.reduce((a, b) => a + b, 0)),
    yearGames: inYear.size,
    yearTop: top([...inYear].map(([title, hours]) => ({ title, hours }))),
    recent: (sessions || []).slice(-15).reverse().map(s => ({ title: s.title, at: s.at, minutes: Math.round(num(s.minutes)) }))
  };
}

// ---------- Jeux offerts par Epic ----------
const SHORT_GIFT_MS = 2 * 24 * 3600 * 1000;
function parseFree(data, now) {
  const list = data && data.data && data.data.Catalog && data.data.Catalog.searchStore && data.data.Catalog.searchStore.elements;
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    const price = e && e.price && e.price.totalPrice;
    if (!price) continue;
    const promos = e.promotions || {};
    const slug = ((e.catalogNs && e.catalogNs.mappings) || []).concat(e.offerMappings || []).map(m => m && m.pageSlug).find(Boolean) || e.productSlug || e.urlSlug || '';
    const clean = /^[a-z0-9-]{1,100}$/i.test(String(slug).split('/')[0]) ? String(slug).split('/')[0] : '';
    const windows = x => (x || []).reduce((a, p) => a.concat(p.promotionalOffers || []), []);
    // « offert » = promotion à 0 % du prix, sur un jeu qui est normalement payant.
    const find = (arr, live) => windows(arr).find(o => o.discountSetting && o.discountSetting.discountPercentage === 0 &&
      (live ? Date.parse(o.startDate) <= now && now < Date.parse(o.endDate) : Date.parse(o.startDate) > now));
    const current = find(promos.promotionalOffers, true);
    const soon = current ? null : find(promos.upcomingPromotionalOffers, false);
    if (!current && !soon) continue;
    const w = current || soon;
    // 1.2.13 : pendant les fêtes, Epic affiche son jeu offert du jour à 0 € (sans ancien prix) : il compte s'il est offert pour peu de temps.
    // Un jeu « à venir » sans prix est une surprise pas encore dévoilée : il attend.
    const brief = Date.parse(w.endDate) - Date.parse(w.startDate) <= SHORT_GIFT_MS || /mysterygame/i.test(String(e.urlSlug || ''));
    if (!(num(price.originalPrice) > 0) && !(current && brief)) continue;
    const images = Array.isArray(e.keyImages) ? e.keyImages : [];
    const pick = ['OfferImageWide', 'DieselStoreFrontWide', 'Thumbnail', 'OfferImageTall'].map(t => images.find(i => i && i.type === t)).find(i => i && imageUrl(i.url)) || images.find(i => i && imageUrl(i.url));
    out.push({ id: text(e.id || clean || e.title, 80), title: text(e.title, 120), now: !!current, from: text(w.startDate, 10), until: text(w.endDate, 10), slug: clean, store: 'epic', img: pick ? imageUrl(pick.url) : '' });
  }
  return out.sort((a, b) => Number(b.now) - Number(a.now)).slice(0, 12);
}

// ---------- Jeux offerts par GOG ----------
// Le catalogue ne dit pas jusqu'à quand : « until » reste vide.
const amount = v => { const m = /\d+(?:[.,]\d+)?/.exec(String(v == null ? '' : v).replace(/\s/g, '')); return m ? Number(m[0].replace(',', '.')) : NaN; };
function parseGogFree(data) {
  const list = data && data.products;
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    const price = e && e.price;
    if (!price || !e.title) continue;
    const base = amount((price.baseMoney && price.baseMoney.amount) || price.base);
    const final = amount((price.finalMoney && price.finalMoney.amount) || price.final);
    if (!(base > 0) || final !== 0) continue;
    const slug = /^[a-z0-9_-]{1,100}$/i.test(String(e.slug || '')) ? String(e.slug) : '';
    out.push({ id: 'gog:' + text(e.id || slug || e.title, 80), title: text(e.title, 120), now: true, from: '', until: '', slug, store: 'gog', img: imageUrl(e.coverHorizontal) });
  }
  return out.slice(0, 6);
}

// ---------- Liste de souhaits ----------
const wishId = v => { const m = /(?:\/app\/|^\s*)(\d{1,10})(?=\D|$)/.exec(String(v || '')); return m ? m[1] : ''; };

function parsePrice(entry) {
  const p = entry && entry.success && entry.data && entry.data.price_overview;
  return p ? { price: text(p.final_formatted, 20), was: num(p.discount_percent) > 0 ? text(p.initial_formatted, 20) : '', off: num(p.discount_percent) } : null;
}

class Extras {
  constructor(opts) {
    this.file = opts.file;                 // JsonFile
    this.fetchImpl = opts.fetchImpl;
    this.log = opts.log || (() => {});
    this.now = opts.now || (() => Date.now());
    this.notify = opts.notify || null;     // (modèle, nom) => notification du système
    this.freeAt = 0;
  }

  async load() {
    await this.file.load();
    const d = this.file.data && typeof this.file.data === 'object' ? this.file.data : {};
    this.data = this.file.data = {
      sessions: Array.isArray(d.sessions) ? d.sessions : [], wish: Array.isArray(d.wish) ? d.wish : [], notifs: Array.isArray(d.notifs) ? d.notifs : [],
      free: Array.isArray(d.free) ? d.free : [], freeSeen: Array.isArray(d.freeSeen) ? d.freeSeen : []
    };
  }

  save() { return this.file.save().catch(e => this.log('Compléments non enregistrés : ' + (e && e.message ? e.message : e))); }

  addSession(s) {
    if (!(num(s.minutes) >= 1)) return Promise.resolve();
    this.data.sessions.push({ at: new Date(this.now()).toISOString(), title: text(s.title, 160), launcher: text(s.launcher, 30), minutes: Math.round(num(s.minutes) * 10) / 10 });
    if (this.data.sessions.length > MAX_SESSIONS) this.data.sessions.splice(0, this.data.sessions.length - MAX_SESSIONS);
    return this.save();
  }

  stats(games) { return stats(games, this.data.sessions, this.now()); }

  // ----- notifications -----
  addNotif(kind, title, name) {
    this.data.notifs.unshift({ at: new Date(this.now()).toISOString(), kind: text(kind, 20), title: text(title, 200), name: text(name, 160), read: false });
    this.data.notifs.length = Math.min(this.data.notifs.length, MAX_NOTIFS);
    return this.save();
  }

  notifs() { return { list: this.data.notifs, unread: this.data.notifs.filter(n => !n.read).length }; }
  async readNotifs(clear) {
    if (clear) this.data.notifs = []; else for (const n of this.data.notifs) n.read = true;
    await this.save();
    return this.notifs();
  }

  async getJson(url) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 10000);
    try {
      const r = await this.fetchImpl(url, { signal: ctl.signal });
      return r && r.ok ? await r.json() : null;
    } catch (e) { return null; } finally { clearTimeout(t); }
  }

  // ----- jeux offerts -----
  async free(force, alert) {
    if (!force && this.now() - this.freeAt < FREE_TTL) return { ok: true, games: this.data.free };
    const [epicData, gogData] = await Promise.all([this.getJson(EPIC_FREE), this.getJson(GOG_FREE)]);
    if (!epicData && !gogData) return { ok: false, games: this.data.free, message: 'Les boutiques n\'ont pas répondu (pas de connexion ?).' };
    // Une boutique qui ne répond pas garde sa liste d'avant.
    const before = store => this.data.free.filter(g => (g.store || 'epic') === store);
    if (epicData) this.freeAt = this.now();
    this.data.free = (epicData ? parseFree(epicData, this.now()) : before('epic')).concat(gogData ? parseGogFree(gogData) : before('gog'))
      .sort((a, b) => Number(b.now) - Number(a.now));
    const fresh = this.data.free.filter(g => g.now && !this.data.freeSeen.includes(g.id));
    this.data.freeSeen = this.data.freeSeen.concat(fresh.map(g => g.id)).slice(-200);
    if (alert !== false) {
      for (const g of fresh) {
        const msg = FREE_MSG[g.store] || FREE_MSG.epic;
        await this.addNotif('free', msg, g.title);
        if (this.notify) { try { this.notify(msg, g.title, 'free'); } catch (e) { /* facultatif */ } }
      }
    }
    await this.save();
    return { ok: true, games: this.data.free, fresh: alert !== false ? fresh : [] };
  }

  // ----- liste de souhaits -----
  wishlist() { return this.data.wish; }

  async basicOf(appid) {
    const d = await this.getJson('https://store.steampowered.com/api/appdetails?appids=' + appid + '&filters=basic&l=french');
    const e = d && d[appid];
    return e && e.success && e.data ? { name: text(e.data.name, 160), img: imageUrl(e.data.header_image) } : { name: '', img: '' };
  }

  async wishAdd(value) {
    const appid = wishId(value);
    if (!appid) return { ok: false, message: 'Colle le numéro Steam du jeu ou le lien de sa page Steam.' };
    if (this.data.wish.some(w => w.appid === appid)) return { ok: true, message: 'Ce jeu est déjà dans ta liste.' };
    if (this.data.wish.length >= MAX_WISH) return { ok: false, message: 'La liste est pleine (100 jeux).' };
    const { name, img } = await this.basicOf(appid);
    if (!name) return { ok: false, message: 'Steam ne connaît pas ce numéro (ou ne répond pas).' };
    this.data.wish.unshift({ appid, name, price: '', was: '', off: 0, img });
    await this.wishPrices();
    return { ok: true, message: 'Ajouté à la liste de souhaits.' };
  }

  async wishRemove(appid) {
    this.data.wish = this.data.wish.filter(w => w.appid !== String(appid));
    await this.save();
    return { ok: true };
  }

  // Liste de souhaits publique du compte Steam (profil et « détails du jeu » publics).
  async wishImport(steamId) {
    if (!/^\d{17}$/.test(String(steamId || ''))) return { ok: false, message: 'Connecte d\'abord Steam (page « Connexion »).' };
    const d = await this.getJson('https://api.steampowered.com/IWishlistService/GetWishlist/v1/?steamid=' + steamId);
    const items = d && d.response && d.response.items;
    if (!Array.isArray(items) || !items.length) return { ok: false, message: 'Liste vide ou privée : sur Steam, le profil et la liste doivent être publics.' };
    let added = 0;
    let failed = 0;
    for (const it of items) {
      const appid = String(it && it.appid);
      if (this.data.wish.length >= MAX_WISH || failed >= 3) break;
      if (!/^\d{1,10}$/.test(appid) || this.data.wish.some(w => w.appid === appid)) continue;
      const { name, img } = await this.basicOf(appid);
      if (!name) { failed++; continue; }
      failed = 0;
      this.data.wish.push({ appid, name, price: '', was: '', off: 0, img });
      added++;
    }
    await this.wishPrices();
    return { ok: true, message: 'Jeux ajoutés depuis Steam : ' + added };
  }

  async wishPrices(alert) {
    // 1.1.4 : les jeux ajoutés avant n'ont pas encore leur image (20 à la fois ; on s'arrête si Steam ne répond plus).
    let failed = 0;
    for (const w of this.data.wish.filter(x => x.img === undefined).slice(0, 20)) {
      const { name, img } = await this.basicOf(w.appid);
      if (name) { w.img = img; failed = 0; } else if (++failed >= 3) break;
    }
    const ids = this.data.wish.map(w => w.appid);
    for (let i = 0; i < ids.length; i += 50) {
      const d = await this.getJson('https://store.steampowered.com/api/appdetails?appids=' + ids.slice(i, i + 50).join(',') + '&filters=price_overview&cc=fr');
      if (!d) continue;
      for (const w of this.data.wish) {
        const p = parsePrice(d[w.appid]);
        if (!p) continue;
        if (alert && p.off > 0 && !(w.off > 0)) {
          await this.addNotif('sale', 'En solde sur Steam : {}', w.name);
          if (this.notify) { try { this.notify('En solde sur Steam : {}', w.name); } catch (e) { /* facultatif */ } }
        }
        Object.assign(w, p);
      }
    }
    await this.save();
    return { ok: true, list: this.data.wish };
  }
}

module.exports = { Extras, stats, parseFree, parseGogFree, parsePrice, wishId, msUntilParis, imageUrl };
