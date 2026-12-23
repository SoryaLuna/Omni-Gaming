'use strict';
// 1.1.4 (demandé) : l'icône d'un raccourci de jeu est sa jaquette, sinon le logo d'Omni Gaming (jamais celui d'Electron).
// Partie pure : se teste sans Electron. main.js décode et redimensionne les images, puis écrit le fichier.

const SIZE = 256;

// Place une image (pixels sur 4 octets, w × h ≤ taille) au centre d'un carré transparent.
function squareBitmap(bitmap, w, h, size) {
  const s = size || SIZE;
  if (!bitmap || !(w > 0 && h > 0) || w > s || h > s || bitmap.length < w * h * 4) return null;
  const out = Buffer.alloc(s * s * 4);
  const left = Math.floor((s - w) / 2);
  const top = Math.floor((s - h) / 2);
  for (let y = 0; y < h; y++) Buffer.from(bitmap.buffer, bitmap.byteOffset + y * w * 4, w * 4).copy(out, ((top + y) * s + left) * 4);
  return out;
}

// Dimensions qui tiennent dans un carré sans déformer l'image.
function fit(width, height, size) {
  const s = size || SIZE;
  if (!(width > 0 && height > 0)) return { width: s, height: s };
  return width >= height
    ? { width: s, height: Math.max(1, Math.round(height * s / width)) }
    : { width: Math.max(1, Math.round(width * s / height)), height: s };
}

// Fichier .ico de Windows contenant une seule image PNG carrée (accepté depuis Windows Vista).
function icoFromPng(png, size) {
  const s = size || SIZE;
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);   // en-tête : icône, une image
  head.writeUInt8(s >= 256 ? 0 : s, 6); head.writeUInt8(s >= 256 ? 0 : s, 7);
  head.writeUInt8(0, 8); head.writeUInt8(0, 9);
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

// Nom du fichier d'icône d'un jeu (sans caractère dangereux).
const fileName = (id, platform) => (String(id == null ? '' : id).replace(/[^\w-]/g, '').slice(0, 64) || 'omni') + (platform === 'win32' ? '.ico' : '.png');

module.exports = { squareBitmap, fit, icoFromPng, fileName, SIZE };
