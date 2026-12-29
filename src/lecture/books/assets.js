// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 : les seuls fichiers que le lecteur de livres peut charger (protocole « omni-livre »).
'use strict';
const path = require('path');

const SCHEME = 'omni-livre';
const SRC = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };

function resolve(url) {
  let u, rel;
  try { u = new URL(url); rel = decodeURIComponent(u.pathname).replace(/^\/+/, ''); } catch (e) { return null; }
  if (u.protocol !== SCHEME + ':' || u.host !== 'app') return null;
  if (!rel || rel.includes('\\') || rel.includes('\0') || rel.split('/').some(p => p === '' || p === '.' || p === '..')) return null;
  if (!(rel.startsWith('lecture/books/') || rel === 'shared/i18n.js' || rel === 'shared/lang-en.js')) return null;
  return { file: path.join(SRC, ...rel.split('/')), type: TYPES[path.extname(rel)] || 'application/octet-stream' };
}
// Aucune demande vers l'extérieur : uniquement les fichiers du lecteur et les images fabriquées sur place.
const allowed = url => /^(blob|data):/i.test(url) || !!resolve(url);

module.exports = { SCHEME, resolve, allowed };
