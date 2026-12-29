// SPDX-License-Identifier: GPL-3.0-or-later
// Les images de couverture, gardées sur ce PC (voir Covers.java). L'adresse vient d'une page web :
// on n'accepte qu'une image, de taille raisonnable, et jamais d'un appareil du réseau de la maison.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns');
const urls = require('./urls');

const MAX_BYTES = 5 * 1024 * 1024;
const RETRY_MS = 120000;
const WEB = /^https?:\/\//i;

/** Le type d'après les premiers octets ; "" si ce n'est pas une image. */
function kind(b) {
  if (!b || b.length < 12) return '';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === '\x89PNG') return 'image/png';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 4, 8) === 'ftyp' && /^avi[fs]$/.test(b.toString('latin1', 8, 12))) return 'image/avif';
  return '';
}

/** Une adresse de ce PC ou du réseau de la maison (box, imprimante…). */
function isPrivate(ip) {
  const a = String(ip).toLowerCase().replace(/^\[|\]$/g, '').replace(/^::ffff:(?=\d+\.)/, '');
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(a);
  if (v4) {
    const [first, second] = [Number(v4[1]), Number(v4[2])];
    return first === 0 || first === 10 || first === 127 || (first === 169 && second === 254)
        || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
  }
  return a === '::' || a === '::1' || /^f[cd]|^fe[89ab]|^::ffff:/.test(a);
}

class Covers {
  /**
   * « get(url, referer) » fait une seule demande : { bytes } ou { redirect }.
   * « shrink(bytes) » réduit l'image avant de la garder.
   */
  constructor({ dir, get, shrink, lookup }) {
    this.dir = dir;
    this.get = get;
    this.shrink = shrink || (bytes => bytes);
    this.lookup = lookup || (host => dns.promises.lookup(host, { all: true }));
    this.waiting = new Map();
    this.failed = new Map();
  }

  /** L'image en « data: », ou null (hors ligne, adresse refusée, pas une image). */
  load(url, page) {
    if (!WEB.test(url || '')) return Promise.resolve(null);
    const file = this.fileOf(url);
    try {
      const kept = fs.readFileSync(file);
      if (kind(kept)) return Promise.resolve(asData(kept));
    } catch (e) { /* pas encore là */ }
    if (Date.now() - (this.failed.get(url) || 0) < RETRY_MS) return Promise.resolve(null);
    let pending = this.waiting.get(url);
    if (!pending) {
      pending = this.fetch(url, page || '', file).catch(() => {
        this.failed.set(url, Date.now());
        return null;
      }).finally(() => this.waiting.delete(url));
      this.waiting.set(url, pending);
    }
    return pending;
  }

  fileOf(url) {
    return path.join(this.dir, crypto.createHash('sha256').update(url).digest('hex').slice(0, 32));
  }

  /** Retire du disque une image gardée qui ne sert plus. */
  drop(url) {
    try { fs.unlinkSync(this.fileOf(url)); } catch (e) { /* déjà absente */ }
  }

  async check(url, page) {
    if (!WEB.test(url)) throw new Error('adresse refusée');
    const host = new URL(url).hostname.toLowerCase();
    const home = urls.host(page);
    if (home && (host === home || host === 'www.' + home)) return;
    const bare = host.replace(/^\[|\]$/g, '');
    const found = /^[\d.]+$/.test(bare) || bare.includes(':') ? [{ address: bare }] : await this.lookup(bare);
    if (found.some(a => isPrivate(a.address))) throw new Error('adresse locale refusée');
  }

  async fetch(url, page, file) {
    // comme le navigateur : certains sites ne donnent leurs images qu'à leurs propres pages
    const referer = WEB.test(page) ? new URL(page).origin + '/' : '';
    let address = url;
    for (let hop = 0; hop < 4; hop++) {
      await this.check(address, page);
      const answer = await this.get(address, referer);
      if (answer.redirect) {
        address = new URL(answer.redirect, address).href;
        continue;
      }
      if (answer.bytes.length > MAX_BYTES || !kind(answer.bytes)) throw new Error('pas une image utilisable');
      const small = this.shrink(answer.bytes);
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(file + '.part', small);
      fs.renameSync(file + '.part', file);
      return asData(small);
    }
    throw new Error('trop de redirections');
  }
}

const asData = bytes => 'data:' + kind(bytes) + ';base64,' + bytes.toString('base64');

module.exports = { Covers, kind, isPrivate, MAX_BYTES };
