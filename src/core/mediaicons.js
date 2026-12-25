'use strict';
// Omni Gaming 1.3.5 (demandé) : le logo de chaque plateforme. C'est l'icône que le site publie lui-même pour « installer la page comme
// application » (ou son icône de raccourci) : Omni va la chercher sur le site, la garde sur l'ordinateur et n'en embarque aucune.
// Sans Electron : testé par Node. Rien n'est envoyé au site (ni témoin ni identifiant) et aucune adresse n'est écrite dans le journal.
// En cas d'échec, la vignette garde simplement le nom de la plateforme.
const nodefs = require('fs');
const nodePath = require('path');
const media = require('./media');

const MAX_PAGE = 1500 * 1024, MAX_ICON = 600 * 1024, TRIES = 6;
const FRESH = 30 * 24 * 3600 * 1000, RETRY = 24 * 3600 * 1000;

// Le type d'image d'après ses premiers octets (jamais d'après ce que le serveur annonce).
function imageType(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.readUInt32BE(0) === 0x00000100) return 'image/x-icon';
  if (buf.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  const head = buf.toString('utf8', 0, 600).replace(/^\uFEFF/, '').trim();
  if (/^(<\?xml|<!--|<svg|<!DOCTYPE svg)/i.test(head) && /<svg[\s>]/i.test(buf.toString('utf8', 0, 4000))) return 'image/svg+xml';
  return '';
}
// Largeur d'un PNG, et s'il n'a aucune transparence (type de couleur 0 ou 2) : alors il remplit la vignette, comme une jaquette.
function pngInfo(buf) {
  if (imageType(buf) !== 'image/png' || buf.length < 26) return null;
  return { width: buf.readUInt32BE(16), opaque: buf[25] === 0 || buf[25] === 2 };
}

const attr = (tag, name) => {
  const m = new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s"\'>]+))', 'i').exec(tag);
  return m ? String(m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]).replace(/&amp;/g, '&').trim() : '';
};
const biggest = sizes => Math.max(0, ...String(sizes || '').split(/\s+/).map(s => (/^any$/i.test(s) ? 512 : parseInt(s, 10) || 0)));

// Une adresse d'image suivie par Omni : https, ou le même serveur que le site (serveur de la maison en http).
function iconUrl(href, base, siteUrl) {
  if (!href || /^data:/i.test(href)) return '';
  let u, s;
  try { u = new URL(href, base); s = new URL(siteUrl); } catch (e) { return ''; }
  if (u.username || u.password) return '';
  if (u.protocol === 'https:') return u.href;
  return u.protocol === 'http:' && u.host === s.host ? u.href : '';
}

// Les balises <link> d'une page → la liste des icônes à essayer, la meilleure d'abord, et l'adresse du « manifeste » d'application.
function parsePage(html, base, siteUrl) {
  const out = [];
  let manifest = '';
  for (const tag of String(html || '').match(/<link\b[^>]*>/gi) || []) {
    const rel = attr(tag, 'rel').toLowerCase().split(/\s+/);
    const url = iconUrl(attr(tag, 'href'), base, siteUrl);
    if (!url) continue;
    if (rel.includes('manifest')) manifest = manifest || url;
    else if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) out.push({ url, size: biggest(attr(tag, 'sizes')) || 180, fill: true });
    else if (rel.includes('icon')) out.push({ url, size: biggest(attr(tag, 'sizes')) || (/\.svg(\?|$)/i.test(url) ? 512 : 32), fill: false });
  }
  return { icons: out, manifest };
}
function parseManifest(text, base, siteUrl) {
  let m;
  try { m = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (e) { return []; }
  const out = [];
  for (const i of Array.isArray(m && m.icons) ? m.icons : []) {
    const url = iconUrl(i && typeof i.src === 'string' ? i.src : '', base, siteUrl);
    const purpose = String((i && i.purpose) || 'any').split(/\s+/);
    if (!url || (purpose.length === 1 && purpose[0] === 'monochrome')) continue;
    out.push({ url, size: biggest(i.sizes) || 96, fill: purpose.includes('maskable') && !purpose.includes('any'), app: true });
  }
  return out;
}
// Ordre : d'abord les grandes icônes d'application (≈ 192 à 512 points), puis les autres grandes, puis les petites.
function rank(list) {
  const score = i => (i.size >= 128 ? 2000 : i.size >= 64 ? 1000 : 0) + (i.app ? 300 : 0) + (i.fill ? 200 : 0) + Math.min(i.size, 512) / 10 - (i.size > 1024 ? 500 : 0);
  return list.slice().sort((a, b) => score(b) - score(a)).filter((x, k, all) => all.findIndex(y => y.url === x.url) === k);
}

// o : { dir, fetch(url, { headers, signal }) → réponse (Electron session.fetch), fs, now(), timeout }
function createIconStore(o) {
  const fsp = (o.fs || nodefs).promises;
  const now = o.now || (() => Date.now());
  const memory = new Map(), pending = new Map();
  const file = id => nodePath.join(o.dir, String(id).replace(/[^a-z0-9]/gi, '') + '.json');

  async function body(res, max) {
    if (!res || !res.ok) return null;
    if (Number(res.headers && res.headers.get && res.headers.get('content-length')) > max * 4) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf;
  }
  async function get(url, max, accept) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), o.timeout || 9000) : null;
    try {
      const res = await o.fetch(url, { headers: { accept }, credentials: 'omit', redirect: 'follow', signal: ctl ? ctl.signal : undefined });
      const buf = await body(res, max);
      return buf ? { buf, url: (res && res.url) || url } : null;
    } catch (e) { return null; } finally { if (t) clearTimeout(t); }
  }

  // Cherche l'icône d'un site. Rend { src: 'data:…', fill } ou null.
  async function find(siteUrl) {
    const home = await get(siteUrl, MAX_PAGE, 'text/html,application/xhtml+xml');
    let list = [];
    if (home) {
      const page = parsePage(home.buf.toString('utf8', 0, MAX_PAGE), home.url, siteUrl);
      list = page.icons;
      if (page.manifest) {
        const m = await get(page.manifest, MAX_PAGE, 'application/manifest+json,application/json');
        if (m) list = list.concat(parseManifest(m.buf.toString('utf8'), m.url, siteUrl));
      }
    }
    list = rank(list).slice(0, TRIES);
    for (const [path, size, fill] of [['/apple-touch-icon.png', 180, true], ['/favicon.ico', 32, false]]) {
      const url = iconUrl(path, siteUrl, siteUrl);
      if (url && !list.some(x => x.url === url)) list.push({ url, size, fill });
    }
    for (const c of list) {
      const r = await get(c.url, MAX_ICON, 'image/avif,image/webp,image/png,image/*');
      if (!r || r.buf.length > MAX_ICON) continue;
      const type = imageType(r.buf);
      if (!type) continue;
      const png = pngInfo(r.buf);
      const fill = c.fill ? (c.size >= 96) : !!(png && png.opaque && png.width >= 128) || (type === 'image/jpeg' && c.size >= 128);
      return { src: 'data:' + type + ';base64,' + r.buf.toString('base64'), fill };
    }
    return null;
  }

  async function read(id) {
    if (memory.has(id)) return memory.get(id);
    let saved = null;
    try { saved = JSON.parse(await fsp.readFile(file(id), 'utf8')); } catch (e) { /* jamais cherchée */ }
    if (saved && typeof saved === 'object') memory.set(id, saved);
    return saved;
  }

  // L'icône d'une plateforme : celle gardée si elle est récente, sinon on retourne la chercher. Rend { src, fill } ou null.
  async function icon(site) {
    const url = media.cleanUrl(site && site.url);
    if (!url) return null;
    const old = await read(site.id);
    const same = old && old.url === url;
    if (same && now() - old.at < (old.src ? FRESH : RETRY)) return old.src ? { src: old.src, fill: !!old.fill } : null;
    if (pending.has(site.id)) return pending.get(site.id);
    const job = (async () => {
      const found = await find(url);
      // Échec : on garde l'ancienne icône s'il y en avait une.
      const next = found || (same && old.src ? { src: old.src, fill: !!old.fill } : null);
      const saved = { url, at: now(), src: next ? next.src : '', fill: !!(next && next.fill) };
      memory.set(site.id, saved);
      try { await fsp.mkdir(o.dir, { recursive: true }); await fsp.writeFile(file(site.id), JSON.stringify(saved)); } catch (e) { /* disque plein : on recommencera */ }
      return next;
    })().finally(() => pending.delete(site.id));
    pending.set(site.id, job);
    return job;
  }

  // Toutes les icônes d'une liste de plateformes : { id: { src, fill } }.
  async function all(sites) {
    const out = {};
    await Promise.all((sites || []).map(async s => { const i = await icon(s); if (i) out[s.id] = i; }));
    return out;
  }

  return { icon, all, find };
}

module.exports = { createIconStore, imageType, pngInfo, parsePage, parseManifest, rank, iconUrl };
