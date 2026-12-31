'use strict';
// 2.1.5 (demandé) : des radios par internet, sans compte. Annuaire libre Radio Browser (radio-browser.info).
// Seul le programme principal parle à l'annuaire et aux radios. La page ne reçoit que des noms et un identifiant : elle écoute par l'adresse privée
// « omni-radio:// », qui ne sert que les radios données par l'annuaire ou gardées en favoris. Aucune information sur la personne n'est envoyée.

const SERVERS_URL = 'https://all.api.radio-browser.info/json/servers';
const FALLBACK = ['de1.api.radio-browser.info', 'fi1.api.radio-browser.info'];
const PAGE = 60;
const MAX_FAVORITES = 100;

// Pays proposés (codes à deux lettres) ; leurs noms sont écrits dans la langue d'Omni par la page.
const COUNTRIES = ['FR', 'BE', 'CH', 'CA', 'LU', 'MC', 'GB', 'IE', 'US', 'DE', 'AT', 'ES', 'PT', 'IT', 'NL', 'DK', 'NO', 'SE', 'FI', 'PL', 'RO', 'GR', 'TR',
  'MA', 'DZ', 'TN', 'SN', 'CI', 'CM', 'CD', 'MG', 'MU', 'HT', 'BR', 'MX', 'AR', 'JP', 'AU', 'NZ', 'IN'];

// Genres proposés : le mot cherché dans l'annuaire, et le nom affiché.
const GENRES = [['pop', 'Pop'], ['rock', 'Rock'], ['jazz', 'Jazz'], ['classical', 'Classique'], ['electronic', 'Électro'], ['dance', 'Dance'], ['hip hop', 'Hip-hop'],
  ['80s', 'Années 80'], ['90s', 'Années 90'], ['oldies', 'Vieux tubes'], ['chillout', 'Détente'], ['lofi', 'Lo-fi'], ['news', 'Infos'], ['talk', 'Discussions'],
  ['metal', 'Métal'], ['reggae', 'Reggae'], ['country', 'Country'], ['game', 'Musiques de jeux']];

const ID_RE = /^[0-9a-fA-F-]{8,64}$/;

// Une adresse de ce PC ou du réseau de la maison n'a rien à faire dans un annuaire public : elle est refusée.
function localHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home')) return true;
  if (h.includes(':')) return /^(::1?$|fe80:|fc|fd|::ffff:)/.test(h);
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]), b = Number(m[2]);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a >= 224;
}

function streamUrl(value) {
  try {
    const u = new URL(String(value || ''));
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password || localHost(u.hostname) || u.href.length > 500) return '';
    return u.href;
  } catch (e) { return ''; }
}

const oneLine = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// ---------- une radio tapée à la main (demandé) ----------
const isHls = u => /\.m3u8(\?|$)/i.test(String(u));
const isPlaylist = u => /\.(m3u|pls)(\?|$)/i.test(String(u));
const PLAYLIST_TYPE = /^(audio|application)\/(x-)?(mpegurl|scpls|pls\+xml|vnd\.apple\.mpegurl)$/;
const AUDIO_TYPE = /^(audio\/|application\/(ogg|octet-stream)|video\/(mp2t|ogg))/;
const PROBLEMS = {
  address: 'Cette adresse n\'est pas utilisable. Elle commence d\'habitude par http:// ou https://.',
  hls: 'Cette radio utilise un format (.m3u8) qu\'Omni ne lit pas encore.',
  page: 'C\'est la page d\'un site, pas le son de la radio. Cherche l\'adresse du flux audio.',
  silent: 'Cette adresse ne donne pas de son. Vérifie-la, ou réessaie plus tard.'
};

// L'adresse tapée, complétée au besoin ; '' si elle n'est pas utilisable.
function typedUrl(value) {
  let v = String(value || '').trim();
  if (v && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = 'http://' + v;
  return streamUrl(v);
}

// Les listes « .m3u » et « .pls » données par les sites des radios : la première adresse utilisable.
function fromPlaylist(text) {
  for (const line of String(text || '').split(/\r?\n/).slice(0, 200)) {
    const m = /^\s*(?:File\d+\s*=\s*)?(https?:\/\/\S+)\s*$/i.exec(line);
    const u = m ? streamUrl(m[1]) : '';
    if (u && !isHls(u)) return u;
  }
  return '';
}

// Ce qu'une adresse a répondu : { url } (c'est du son), { next } (une liste à suivre) ou { problem } (voir PROBLEMS).
function judge(url, type, text) {
  if (isHls(url)) return { problem: 'hls' };
  const t = String(type || '').split(';')[0].trim().toLowerCase();
  if (isPlaylist(url) || PLAYLIST_TYPE.test(t)) {
    const body = String(text || '');
    if (body.includes('#EXT-X-')) return { problem: 'hls' };
    const next = fromPlaylist(body);
    return next && next !== url ? { next } : { problem: 'silent' };
  }
  if (/^text\/html/.test(t)) return { problem: 'page' };
  if (t && !AUDIO_TYPE.test(t)) return { problem: 'silent' };
  return { url };
}

// Une radio de l'annuaire (ou gardée dans les réglages) → { id, name, url, tags, country, codec, bitrate } ; null si elle n'est pas utilisable.
// Les flux « HLS » (.m3u8) sont écartés : leurs morceaux ne passent pas par l'adresse privée.
function cleanStation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.stationuuid || raw.id || '');
  const name = oneLine(raw.name, 80);
  const url = streamUrl(raw.url_resolved || raw.url);
  if (!ID_RE.test(id) || !name || !url || Number(raw.hls) === 1 || /\.m3u8(\?|$)/i.test(url)) return null;
  const list = Array.isArray(raw.tags) ? raw.tags : String(raw.tags || '').split(',');
  const tags = list.map(t => oneLine(t, 30).toLowerCase()).filter(Boolean).slice(0, 6);
  const cc = String(raw.countrycode || raw.country || '').toUpperCase();
  const station = { id, name, url, tags, country: /^[A-Z]{2}$/.test(cc) ? cc : '', codec: oneLine(raw.codec, 12), bitrate: Math.max(0, Math.round(Number(raw.bitrate) || 0)) };
  if (raw.own === true) station.own = true;   // tapée à la main
  return station;
}

// Ce que la page reçoit : jamais l'adresse du flux.
const publicStation = s => (s ? Object.assign({ id: s.id, name: s.name, tags: s.tags.slice(), country: s.country }, s.own ? { own: true } : null) : null);

// Le réglage « radio » : favoris, pays, genre, volume, coupure au lancement d'un jeu, dernière radio écoutée.
function cleanSaved(v) {
  const r = v && typeof v === 'object' ? v : {};
  const seen = new Set();
  const favorites = [];
  for (const f of Array.isArray(r.favorites) ? r.favorites : []) {
    const s = cleanStation(f);
    if (s && !seen.has(s.id)) { seen.add(s.id); favorites.push(s); }
    if (favorites.length >= MAX_FAVORITES) break;
  }
  const volume = Number(r.volume);
  return {
    favorites,
    country: r.country === 'all' || COUNTRIES.includes(r.country) ? r.country : '',   // '' : le pays de la langue (voir defaultCountry)
    genre: GENRES.some(g => g[0] === r.genre) ? r.genre : '',
    volume: Number.isFinite(volume) && volume >= 0 && volume <= 1 ? volume : 0.7,
    stopOnGame: r.stopOnGame !== false,
    last: cleanStation(r.last)
  };
}

// Le pays proposé au départ : celui du système s'il est dans la liste, sinon la France en français, sinon tous.
function defaultCountry(locale, lang) {
  const region = String(locale || '').split(/[-_]/)[1];
  if (region && COUNTRIES.includes(region.toUpperCase())) return region.toUpperCase();
  return lang === 'en' ? 'all' : 'FR';
}

// view : 'top' (les plus écoutées) ou 'all' (toutes, par ordre alphabétique).
function searchPath(o) {
  const q = new URLSearchParams();
  const name = oneLine(o && o.q, 60);
  if (name) q.set('name', name);
  if (o && COUNTRIES.includes(o.country)) q.set('countrycode', o.country);
  if (o && GENRES.some(g => g[0] === o.genre)) q.set('tag', o.genre);
  const all = !!(o && o.view === 'all');
  q.set('order', all ? 'name' : 'clickcount');
  q.set('reverse', all ? 'false' : 'true');
  q.set('hidebroken', 'true');
  q.set('limit', String(PAGE));
  q.set('offset', String(Math.min(100000, Math.max(0, Math.round(Number(o && o.offset) || 0)))));
  return '/json/stations/search?' + q.toString();
}

// La réponse de l'annuaire → les radios utilisables, sans doublons (aussi utilisé par l'application Android).
function stationsFrom(rows, view) {
  const seen = new Set();
  const stations = [];
  for (const raw of rows) {
    const s = cleanStation(raw);
    if (!s) continue;
    if (view === 'all' && !/^[\p{L}\p{N}]/u.test(s.name)) continue;   // les noms en « *** » ou « - » viendraient tous en tête
    const key = s.name.toLowerCase() + '|' + s.country;
    if (seen.has(key) || seen.has(s.url)) continue;
    seen.add(key); seen.add(s.url);
    stations.push(s);
  }
  return stations;
}

const startsWith = (bytes, text) => bytes && bytes.length >= text.length && Buffer.from(bytes.subarray(0, text.length)).toString('latin1') === text;

class Radio {
  // o : { fetch(url, init), streamFetch(url, init), userAgent, log(message), random() }
  constructor(o) {
    this.o = o;
    this.hosts = null;
    this.map = new Map();   // identifiant → radio : les seules que « omni-radio:// » peut servir
  }

  log(m) { if (this.o.log) this.o.log(m); }

  remember(list) {
    for (const s of list) {
      if (!s) continue;
      this.map.delete(s.id);
      this.map.set(s.id, s);
    }
    while (this.map.size > 3000) this.map.delete(this.map.keys().next().value);
  }

  known(id) { return this.map.get(String(id || '')) || null; }

  async servers() {
    if (this.hosts) return this.hosts;
    let names = [];
    try {
      const r = await this.o.fetch(SERVERS_URL, { headers: { 'user-agent': this.o.userAgent }, signal: AbortSignal.timeout(8000) });
      if (r.ok) names = (await r.json()).map(x => String((x && x.name) || '')).filter(n => /^[a-z0-9-]+\.api\.radio-browser\.info$/.test(n));
    } catch (e) { /* liste de secours */ }
    names = Array.from(new Set(names));
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor((this.o.random || Math.random)() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    this.hosts = names.length ? names : FALLBACK.slice();
    return this.hosts;
  }

  async get(path) {
    let last = null;
    for (const host of (await this.servers()).slice(0, 3)) {
      try {
        const r = await this.o.fetch('https://' + host + path, { headers: { 'user-agent': this.o.userAgent }, signal: AbortSignal.timeout(12000) });
        if (!r.ok) { last = new Error('HTTP ' + r.status); continue; }
        return await r.json();
      } catch (e) { last = e; }
    }
    this.hosts = null;   // la prochaine fois, la liste des serveurs est redemandée
    throw last || new Error('annuaire injoignable');
  }

  async search(o) {
    let rows;
    try { rows = await this.get(searchPath(o)); } catch (e) {
      this.log('Radio : annuaire injoignable (' + (e && e.message ? e.message : e) + ').');
      return { ok: false, message: 'L\'annuaire des radios ne répond pas. Vérifie ta connexion, puis réessaie.' };
    }
    if (!Array.isArray(rows)) return { ok: false, message: 'L\'annuaire des radios ne répond pas. Vérifie ta connexion, puis réessaie.' };
    const stations = stationsFrom(rows, o && o.view);
    this.remember(stations);
    const offset = Math.max(0, Math.round(Number(o && o.offset) || 0));
    return { ok: true, stations: stations.map(publicStation), next: rows.length >= PAGE ? offset + PAGE : 0 };
  }

  // Se branche sur une adresse : { reader, first (le premier morceau), type }.
  async open(url, signal) {
    const up = await this.o.streamFetch(url, { headers: { 'user-agent': this.o.userAgent, 'icy-metadata': '0' }, signal });
    if (!up.ok || !up.body) throw new Error('HTTP ' + up.status);
    const reader = up.body.getReader();
    let first = (await reader.read()).value;
    let type = String(up.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    // Vieux serveurs « Shoutcast » : leur réponse commence par « ICY 200 OK » au milieu du flux ; on retire cet en-tête.
    if (!type && startsWith(first, 'ICY ')) {
      let head = Buffer.from(first);
      while (head.indexOf('\r\n\r\n') < 0 && head.length < 16384) {
        const n = await reader.read();
        if (n.done) break;
        head = Buffer.concat([head, Buffer.from(n.value)]);
      }
      const end = head.indexOf('\r\n\r\n');
      const text = head.subarray(0, Math.max(0, end)).toString('latin1');
      if (end < 0 || !/^ICY 200/.test(text)) throw new Error('réponse refusée');
      type = ((/content-type:\s*([^\r\n;]+)/i.exec(text) || [])[1] || 'audio/mpeg').trim().toLowerCase();
      first = head.subarray(end + 4);
    }
    return { reader, first, type };
  }

  // Une radio tapée à la main : l'adresse doit donner du son. Rend { url } ou { problem }.
  async probe(address) {
    let url = typedUrl(address);
    if (!url) return { problem: 'address' };
    const stop = new AbortController();
    const slow = setTimeout(() => stop.abort(), 15000);
    try {
      for (let hop = 0; hop < 3; hop++) {
        if (isHls(url)) return { problem: 'hls' };
        const { reader, first, type } = await this.open(url, stop.signal);
        let text = '';
        if (isPlaylist(url) || PLAYLIST_TYPE.test(type)) {   // une liste : quelques lignes à lire
          const parts = [Buffer.from(first || [])];
          let size = parts[0].length;
          while (size < 65536) {
            const n = await reader.read();
            if (n.done) break;
            parts.push(Buffer.from(n.value));
            size += n.value.length;
          }
          text = Buffer.concat(parts).toString('latin1').slice(0, 65536);
        }
        reader.cancel().catch(() => { /* déjà fermé */ });
        const got = judge(url, type, text);
        if (!got.next) return got;
        url = got.next;
      }
      return { problem: 'silent' };
    } catch (e) {
      this.log('Radio : adresse tapée à la main sans réponse (' + (e && e.message ? e.message : e) + ').');
      return { problem: 'silent' };
    } finally {
      clearTimeout(slow);
      stop.abort();
    }
  }

  // Le flux d'une radio pour la page. Il est coupé dès que la page n'écoute plus.
  async stream(id, request) {
    const station = this.known(id);
    const fail = status => new Response(null, { status });
    if (!station) return fail(404);
    const stop = new AbortController();
    if (request && request.signal) request.signal.addEventListener('abort', () => stop.abort());
    const slow = setTimeout(() => stop.abort(), 15000);   // une radio qui ne répond pas est abandonnée
    let reader, first, type;
    try {
      ({ reader, first, type } = await this.open(station.url, stop.signal));
      if (type && !AUDIO_TYPE.test(type)) throw new Error('ce n\'est pas un flux audio');
    } catch (e) {
      clearTimeout(slow);
      stop.abort();
      this.log('Radio : « ' + station.name + ' » ne répond pas (' + (e && e.message ? e.message : e) + ').');
      return fail(502);
    }
    clearTimeout(slow);
    const body = new ReadableStream({
      start(c) { if (first && first.length) c.enqueue(new Uint8Array(first)); },
      async pull(c) {
        try {
          const { done, value } = await reader.read();
          if (done) c.close(); else c.enqueue(value);
        } catch (e) { try { c.close(); } catch (err) { /* déjà fermé */ } }
      },
      cancel() { stop.abort(); }
    });
    return new Response(body, { status: 200, headers: { 'content-type': type || 'audio/mpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }
}

module.exports = { Radio, COUNTRIES, GENRES, PAGE, MAX_FAVORITES, cleanStation, cleanSaved, publicStation, defaultCountry, searchPath, stationsFrom, streamUrl, localHost, typedUrl, fromPlaylist, judge, oneLine, PROBLEMS, SERVERS_URL, FALLBACK };
