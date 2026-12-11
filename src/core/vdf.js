'use strict';
// Lecteur minimal du format texte de Valve (fichiers .vdf et .acf de Steam).

function parseVdf(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const n = src.length;
  let i = 0;

  function skip() {
    for (;;) {
      while (i < n && /\s/.test(src[i])) i++;
      if (src[i] === '/' && src[i + 1] === '/') {
        while (i < n && src[i] !== '\n') i++;
        continue;
      }
      break;
    }
  }

  function readString() {
    skip();
    if (i >= n) return null;
    const c = src[i];
    if (c === '"') {
      i++;
      let out = '';
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\' && i + 1 < n) {
          const nx = src[i + 1];
          out += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx; // \\ devient \ et \" devient "
          i += 2;
        } else {
          out += src[i++];
        }
      }
      i++; // guillemet fermant
      return out;
    }
    if (c === '{' || c === '}') return null;
    let out = '';
    while (i < n && !/[\s{}"]/.test(src[i])) out += src[i++];
    return out;
  }

  function readObject() {
    const obj = {};
    for (;;) {
      skip();
      if (i >= n) return obj;
      if (src[i] === '}') { i++; return obj; }
      const key = readString();
      if (key === null) { i++; continue; } // symbole inattendu : on l'ignore
      skip();
      if (src[i] === '{') {
        i++;
        obj[key] = readObject();
      } else {
        const v = readString();
        obj[key] = v === null ? '' : v;
      }
    }
  }

  return readObject();
}

module.exports = { parseVdf };
