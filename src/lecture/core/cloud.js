// SPDX-License-Identifier: GPL-3.0-or-later
// L'espace en ligne (WebDAV : Koofr, Nextcloud…) et un passage de synchronisation (voir Cloud.java).
'use strict';
const merge = require('./merge');
const vault = require('./vault');

const FILE = 'marque-page.sync';
const SLOTS = 5;
const backupFile = slot => 'marque-page-sauvegarde-' + slot + '.sync';

const fail = code => Object.assign(new Error(code), { code });

/** HTTPS obligatoire : le mot de passe ne circule jamais en clair. */
function address(url) {
  let u;
  try {
    u = new URL(String(url).trim());
  } catch (e) {
    throw fail('address');
  }
  const here = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(here && u.protocol === 'http:')) throw fail('address');
  return u.href.replace(/\/*$/, '/');
}

class Dav {
  constructor({ url, user, password, fetch, timeout = 60000 }) {
    this.base = address(url);
    this.auth = 'Basic ' + Buffer.from(user + ':' + password, 'utf8').toString('base64');
    this.fetch = fetch;
    this.timeout = timeout; // généreux : la connexion peut être très lente
  }

  async send(method, name, body) {
    let response, text = '';
    try {
      response = await this.fetch(this.base + name, {
        method, body, cache: 'no-store', credentials: 'omit',
        headers: Object.assign({ Authorization: this.auth },
            body === undefined ? {} : { 'Content-Type': 'application/octet-stream' }),
        signal: AbortSignal.timeout(this.timeout),
      });
      text = await response.text();
    } catch (e) {
      throw fail('offline');
    }
    if (response.status === 401 || response.status === 403) throw fail('auth');
    return { status: response.status, text };
  }

  /** Le contenu du fichier, ou null s'il n'existe pas. */
  async get(name) {
    const r = await this.send('GET', name);
    if (r.status === 404) return null;
    if (r.status !== 200) throw fail('server');
    return r.text;
  }

  async put(name, text) {
    const r = await this.send('PUT', name, text);
    if (r.status === 404 || r.status === 409) throw fail('address'); // dossier inexistant
    if (r.status < 200 || r.status > 299) throw fail('server');
  }
}

/** Forme comparable : mêmes données, quel que soit l'ordre des champs ou des listes, vides ignorés. */
function shape(value) {
  if (Array.isArray(value)) return '[' + value.map(shape).sort().join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).filter(k => ![null, undefined, '', 0].includes(value[k]) && k !== 'backup').sort()
        .map(k => JSON.stringify(k) + ':' + shape(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

/** La copie en ligne : {value, salt}, value valant null s'il n'y en a pas d'utilisable. */
async function download(dav, phrase, name = FILE) {
  const text = await dav.get(name);
  if (text === null || text === '') return { value: null };
  try {
    return vault.open(text, phrase);
  } catch (e) {
    if (e.code === 'damaged') return { value: null }; // envoi coupé : on le refera
    throw e;
  }
}

/**
 * Un passage complet. local : { read() → {sites, reads, gone}, write(data, renamed) } ;
 * backups : sauvegardes à mettre en ligne. replace : ignorer la copie en ligne (phrase oubliée).
 * Lève une erreur « offline », « auth », « phrase », « format », « address » ou « server ».
 */
async function sync({ dav, phrase, device, local, backups = [], replace = false, now = Date.now() }) {
  const online = replace ? { value: null } : await download(dav, phrase);
  // tout ce qui suit jusqu'à l'envoi se fait d'un trait : rien ne peut s'intercaler
  const before = local.read();
  const result = merge.merge(before, online.value, device, now);
  const changed = shape(before) !== shape(result.local);
  if (changed) local.write(result.local, result.renamed);
  let count = (online.value && online.value.backup) || 0;
  let send = !online.value || shape(online.value) !== shape(result.cloud);
  for (const backup of backups.slice(-SLOTS)) {
    await dav.put(backupFile(count % SLOTS + 1), vault.seal(backup, phrase, online.salt));
    count++;
    send = true;
  }
  if (send) {
    if (count) result.cloud.backup = count;
    await dav.put(FILE, vault.seal(result.cloud, phrase, online.salt));
  }
  return { changed, sent: send };
}

/** Les sauvegardes en ligne, de la plus récente à la plus ancienne. */
async function onlineBackups(dav, phrase) {
  const found = [];
  for (let slot = 1; slot <= SLOTS; slot++) {
    try {
      const { value } = await download(dav, phrase, backupFile(slot));
      if (value) found.push(value);
    } catch (e) {
      if (e.code !== 'phrase' && e.code !== 'format') throw e; // ancienne phrase : ignorée
    }
  }
  return found.sort((a, b) => b.time - a.time);
}

module.exports = { Dav, sync, onlineBackups, address, shape, FILE, SLOTS };
