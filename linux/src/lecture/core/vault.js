// SPDX-License-Identifier: GPL-3.0-or-later
// Chiffrement de la copie en ligne : sans la phrase secrète, personne ne peut la lire.
// gzip, puis AES-256-GCM avec une clé tirée de la phrase par PBKDF2 (voir Vault.java).
'use strict';
const crypto = require('crypto');
const zlib = require('zlib');

const ITERATIONS = 150000;
const keys = new Map(); // le calcul de la clé est volontairement lent : une fois par fichier suffit

function keyFor(phrase, salt, iterations) {
  const id = iterations + ':' + salt.toString('base64') + ':' + phrase;
  if (!keys.has(id)) {
    if (keys.size > 8) keys.clear();
    keys.set(id, crypto.pbkdf2Sync(phrase, salt, iterations, 32, 'sha256'));
  }
  return keys.get(id);
}

const normal = phrase => String(phrase).normalize('NFC').trim();

const fail = code => Object.assign(new Error(code), { code });

/** salt : celui du fichier déjà en ligne, pour ne pas recalculer la clé à chaque envoi. */
function seal(value, phrase, salt = crypto.randomBytes(16)) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFor(normal(phrase), salt, ITERATIONS), iv);
  const data = Buffer.concat([cipher.update(zlib.gzipSync(Buffer.from(JSON.stringify(value), 'utf8'))),
    cipher.final(), cipher.getAuthTag()]);
  // « mp » reste en tête : c'est à lui qu'on reconnaît nos fichiers, même coupés
  return JSON.stringify({ mp: 1, salt: salt.toString('base64'), iter: ITERATIONS,
    iv: iv.toString('base64'), data: data.toString('base64') });
}

/**
 * Erreurs : « format » (ce n'est pas un fichier Marque-Page), « damaged » (envoi interrompu),
 * « phrase » (mauvaise phrase secrète).
 */
function open(text, phrase) {
  if (!text.startsWith('{"mp":1,')) throw fail('{"mp":1,'.startsWith(text) ? 'damaged' : 'format');
  let box, salt, iv, data;
  try {
    box = JSON.parse(text);
    salt = Buffer.from(box.salt, 'base64');
    iv = Buffer.from(box.iv, 'base64');
    data = Buffer.from(box.data, 'base64');
  } catch (e) {
    throw fail('damaged');
  }
  if (!(box.iter > 0 && box.iter <= 1000000) || salt.length < 8 || iv.length !== 12 || data.length < 17) {
    throw fail('damaged');
  }
  let plain;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyFor(normal(phrase), salt, box.iter), iv);
    decipher.setAuthTag(data.subarray(data.length - 16));
    plain = Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]);
  } catch (e) {
    throw fail('phrase');
  }
  try {
    return { value: JSON.parse(zlib.gunzipSync(plain).toString('utf8')), salt };
  } catch (e) {
    throw fail('damaged');
  }
}

module.exports = { seal, open };
